/* ui-paper.js - 자동 가상매매(1단계: 실전 검증) 화면 · 실행 연결. 계산은 paper-auto.js(SM.paStep) */
(function () {
  'use strict';
  const SM = window.SM, A = SM.app;
  const { esc, toast } = A;
  const fmt = (v) => Math.round(Number(v) || 0).toLocaleString('en-US');
  const pc = (v, d = 1) => (v == null || !isFinite(v) ? '-' : (v >= 0 ? '+' : '') + (v * 100).toFixed(d) + '%');
  const cls = (v) => (v == null || v === 0 ? '' : v >= 0 ? 'upc' : 'downc');
  const shortNm = (s) => String(s || '').replace(/ : .*$/, '').replace(/^예시 · /, '');
  // ── 가상 계좌 별도 저장(최대 SM.PA_MAX개) ──
  // 이 기기: stockmgr.paper(목록·기준) + stockmgr.pa.<id>(계좌마다). 서버: users/{uid}/app/paper + app/pa_<id>
  // 본 자료(stock 문서)에는 넣지 않아 1MB 한도·동기화 속도에 영향 없음. 예전 state.paperAuto 는 처음 한 번 옮김
  const PK = 'stockmgr.paper', AK = (id) => 'stockmgr.pa.' + id, DEL_KEEP = 90 * 864e5;
  const P = { accts: [], crit: undefined, critAt: 0, del: {}, loaded: false, dirty: new Set(), idxDirty: false, delDone: new Set(), more: {} }; /* more: 한도를 넘어 이 기기에 못 담은 서버 계좌 {id: 진행 표시} — 목록을 다시 쓸 때 빠뜨리지 않게 남겨 둠 */
  const lsGet = (k) => { try { const t = localStorage.getItem(k); return t ? JSON.parse(t) : null; } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const lsDel = (k) => { try { localStorage.removeItem(k); } catch (e) { /* 무시 */ } };
  const norm1 = (x) => (x && SM.paNormalize({ accts: [x] }).accts[0]) || null;
  const better = (r, l) => (r.last || '') > (l.last || '') || ((r.last || '') === (l.last || '') && (r.upd || 0) > (l.upd || 0));
  function pLoad() {
    if (P.loaded) return; P.loaded = true;
    const ix = lsGet(PK) || {}; P.crit = ix.crit; P.critAt = ix.critAt || 0; P.del = ix.del && typeof ix.del === 'object' ? ix.del : {};
    P.accts = (Array.isArray(ix.ids) ? ix.ids : []).map((id) => norm1(lsGet(AK(id)))).filter(Boolean).slice(0, SM.PA_MAX);
  }
  function pIndex() {
    const now = Date.now(); for (const [id, t] of Object.entries(P.del)) if (now - t > DEL_KEEP) delete P.del[id];
    const meta = {}; for (const a of P.accts) meta[a.id] = [a.last || '', a.upd || 0];
    const more = Object.keys(P.more).filter((id) => !P.del[id] && !meta[id]); for (const id of more) if (P.more[id]) meta[id] = P.more[id];
    return { v: 1, ids: P.accts.map((a) => a.id).concat(more), meta, crit: P.crit, critAt: P.critAt, del: P.del, at: now };
  }
  let quotaWarned = false;
  function pSave(ids) { /* ids: 바뀐 계좌 id 목록(목록·기준만 바뀌었으면 빈 배열) */
    const now = Date.now(); let ok = true;
    for (const id of ids || []) { const a = P.accts.find((x) => x.id === id); if (!a) continue; a.upd = now; ok = lsSet(AK(id), a) && ok; P.dirty.add(id); }
    ok = lsSet(PK, pIndex()) && ok; P.idxDirty = true;
    if (!ok && !quotaWarned) { quotaWarned = true; toast('이 기기 저장 공간이 부족해 가상 계좌 일부를 기기에 저장하지 못했습니다(로그인돼 있으면 서버에는 저장됩니다)', true); }
    pSyncSoon(); return ok;
  }
  function pMigrate() { /* 예전 버전(본 자료 안 paperAuto) → 별도 저장. 기기에 다 써졌을 때만 본 자료에서 지움 */
    const S = A.getState(), pa = S.paperAuto, leg = pa && Array.isArray(pa.accts) ? pa.accts : [];
    if (!leg.length && !(pa && pa.crit)) return;
    const ch = [];
    for (const x of leg) {
      if (!x || P.del[x.id]) continue; const a = norm1(JSON.parse(JSON.stringify(x))); if (!a) continue;
      const i = P.accts.findIndex((y) => y.id === a.id);
      if (i < 0) { if (P.accts.length < SM.PA_MAX) { P.accts.push(a); ch.push(a.id); } } else if ((a.last || '') > (P.accts[i].last || '')) { P.accts[i] = a; ch.push(a.id); }
    }
    if (pa.crit && P.crit === undefined) { P.crit = pa.crit; P.critAt = Date.now(); }
    if (pSave(ch)) { S.paperAuto = { accts: [] }; setTimeout(() => A.save(), 0); }
  }
  const accts = () => { pLoad(); const S = A.getState(); if (S.paperAuto && ((S.paperAuto.accts || []).length || S.paperAuto.crit)) pMigrate(); return P.accts; };
  A.paAccts = accts;
  A.paCrit = () => { accts(); return P.crit; };
  // 서버 문서와 합치기: 계좌마다 더 멀리 처리된 쪽(같으면 나중에 고친 쪽). 지운 계좌는 지운 표시(del)로 양쪽에서 지움
  const RS = () => (SM.sync && SM.sync.S && SM.sync.S.user && SM.sync.writeDocJson ? SM.sync : null);
  let syncP = null, syncAt = 0, syncT = null;
  function pSyncSoon() { if (!RS()) return; clearTimeout(syncT); syncT = setTimeout(() => pSync(true).catch(() => {}), 1500); }
  function pSync(force) {
    if (!RS()) return Promise.resolve(0);
    if (syncP) return syncP;
    if (!force && !P.dirty.size && !P.idxDirty && Date.now() - syncAt < 60000) return Promise.resolve(0);
    syncP = pSyncRun().then((r) => { syncP = null; syncAt = Date.now(); if (P.dirty.size || P.idxDirty) pSyncSoon(); return r; }, (e) => { syncP = null; syncAt = Date.now(); throw e; });
    return syncP;
  }
  async function pSyncRun() {
    const sy = RS(); if (!sy) return 0; accts();
    const ix = await sy.readDocJson('paper'); let n = 0;
    if (ix) {
      P.more = {};
      for (const [id, t] of Object.entries(ix.del || {})) { if (!P.del[id]) P.del[id] = t; const i = P.accts.findIndex((a) => a.id === id); if (i >= 0) { P.accts.splice(i, 1); lsDel(AK(id)); P.dirty.delete(id); n++; } }
      if ((ix.critAt || 0) > (P.critAt || 0)) { P.crit = ix.crit; P.critAt = ix.critAt; n++; }
      for (const id of Array.isArray(ix.ids) ? ix.ids : []) {
        if (P.del[id]) continue; const m = ix.meta && ix.meta[id], l = P.accts.find((a) => a.id === id);
        if (l && m && !better({ last: m[0], upd: m[1] }, l)) continue;
        const r = norm1(await sy.readDocJson('pa_' + id)); if (!r || r.id !== id) continue;
        const i = P.accts.findIndex((a) => a.id === id);
        if (i < 0) { if (P.accts.length >= SM.PA_MAX) { P.more[id] = m || null; continue; } P.accts.push(r); } else if (better(r, P.accts[i])) P.accts[i] = r; else continue;
        lsSet(AK(id), r); P.dirty.delete(id); n++;
      }
      if (n) lsSet(PK, pIndex());
    }
    for (const a of P.accts) { const m = ix && ix.meta && ix.meta[a.id]; if (!m || !(ix.ids || []).includes(a.id) || better(a, { last: m[0], upd: m[1] })) P.dirty.add(a.id); } /* 서버에 없거나 뒤처진 계좌는 올림(올리기 전에 앱을 닫았어도) */
    const ids = [...P.dirty]; P.dirty.clear();
    try {
      for (const id of ids) { const a = P.accts.find((x) => x.id === id); if (a) await sy.writeDocJson('pa_' + id, a); }
      if (ids.length || P.idxDirty || (!ix && P.accts.length) || n) { P.idxDirty = false; await sy.writeDocJson('paper', pIndex()); }
    } catch (e) { ids.forEach((id) => P.dirty.add(id)); P.idxDirty = true; throw e; }
    for (const id of Object.keys(P.del)) if (!P.delDone.has(id)) { P.delDone.add(id); await sy.deleteDocJson('pa_' + id).catch(() => {}); }
    return n;
  }
  A.paSync = pSync;
  A.paOnLogin = () => { pSync(true).then((n) => { if (n) paint(); }).catch(() => {}); };
  A.paStoreReset = () => { P.loaded = false; P.accts = []; P.more = {}; P.crit = undefined; P.critAt = 0; P.del = {}; P.dirty.clear(); P.delDone.clear(); }; /* 시험용 */
  let busy = false, lastU = null, lastEnd = '', err = '';
  const cmp = {}; // 계좌별 ‘같은 기간 백테스트’ 비교(화면용, 저장 안 함)

  // 대상 종목 = 자동 수집 종목(저장소 목록). 안내창·화면 다시 그리기 없이 조용히 읽음
  async function univLoad() {
    await A.btRepoInit(); await A.btMarketLoad();
    const univ = new Map(), names = new Map();
    for (const w of A.btRepoList ? A.btRepoList() : []) { const c = await A.btRepoLoad(w.code, false, true).catch(() => null); if (c && c.data && c.data.o && c.data.c) { univ.set(w.code, c.data); names.set(w.code, w.name); } }
    const st = SM.data && SM.data.status ? await SM.data.status().catch(() => null) : null; /* 마지막 전체 수집 시각: 그날 수급이 들어오기 전 수집분은 그날을 확정하지 않음 */
    return { univ, names, at: (st && (st.fullAt || st.updatedAt)) || '' };
  }
  // 서버 문서(2단계 알림이 남긴 users/{uid}/app/server). 로그인 안 했거나 없으면 null
  let srvDoc = null, srvAt = 0;
  async function readSrv(force) {
    if (!force && srvAt && Date.now() - srvAt < 60000) return srvDoc;
    const r = SM.sync && SM.sync.readServer ? await SM.sync.readServer().catch(() => null) : null; srvAt = Date.now(); if (r) srvDoc = r; return srvDoc;
  }
  function mergeServer(list, srv) {
    let n = 0; if (!srv || !srv.paper) return 0;
    for (let k = 0; k < list.length; k++) { const a = list[k], p = srv.paper[a.id]; if (p && p.cfg && p.ver === a.ver && (p.last || '') > (a.last || '')) { list[k] = JSON.parse(JSON.stringify(p)); n++; } }
    return n;
  }
  A.paMergeServer = mergeServer;
  A.paRun = async () => {
    if (busy || !accts().length) return; busy = true; err = ''; paint();
    try {
      await pSync(false).catch(() => 0); /* 서버·다른 기기가 더 처리한 계좌를 먼저 받음(1분에 한 번) */
      const srv = await readSrv(); /* 넓은 종목 계좌(wide)는 서버만 처리하므로 여기서는 받아 오기만 함 */
      const U = await univLoad(); lastU = U; if (!U.univ.size) { err = '자동 수집 데이터를 읽지 못했습니다'; return; }
      const S = A.getState(), list = accts(), end = SM.paSettled(U.univ, U.at), mark = (a) => (a.last || '') + '|' + (a.upd || 0); lastEnd = end || lastEnd; const before = new Map(list.map((a) => [a.id, mark(a)]));
      mergeServer(list, srv); /* 예전 방식 서버 기록(server 문서의 paper)도 더 멀리 처리됐으면 받아 이어 감 */
      if (end) for (const a of list) if (!a.wide) SM.paStep(a, U.univ, S.settings, { end, names: U.names });
      const ch = list.filter((a) => before.get(a.id) !== mark(a)).map((a) => a.id); if (ch.length) pSave(ch);
    } catch (e) { err = e.message || String(e); } finally { busy = false; paint(); }
  };
  function spark(a) {
    const eq = a.eq || []; if (eq.length < 2) return '';
    const vs = eq.map((x) => x[1]).concat([a.cash0]), lo = Math.min(...vs), hi = Math.max(...vs), W = 220, H = 44, sx = (i) => (i / (eq.length - 1)) * W, sy = (v) => (hi === lo ? H / 2 : H - 3 - ((v - lo) / (hi - lo)) * (H - 6));
    const last = eq[eq.length - 1][1];
    return `<svg class="paspark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${W}" y1="${sy(a.cash0)}" y2="${sy(a.cash0)}" class="base"/><polyline points="${eq.map((x, i) => `${sx(i).toFixed(1)},${sy(x[1]).toFixed(1)}`).join(' ')}" class="${last >= a.cash0 ? 'up' : 'down'}"/></svg>`;
  }
  /* 계좌마다 지금 새로 사지 않는 이유 한 줄(쉬는 중 · 멈춤 구분) */
  const waitOf = (a) => SM.paWait(a, { end: [lastEnd, (A.todo && A.todo.res && A.todo.res.date) || ''].sort()[1], cal: (kospi() || {}).d || [] });
  const ixNm = (k) => (k === 'KOSDAQ' ? '코스닥' : '코스피'), md = (d) => String(d || '').slice(5).replace('-', '.');
  const gateTxt = (g) => (g.shut || []).slice(0, 2).map((x) => { const ln = x.type === 'mktDd' ? `${x.n}일 고점 대비 하락 기준` : `${x.n}일 평균선`, up = x.dir === 'above', p = Math.max(0.1, Math.abs(x.need)).toFixed(1); return `${ixNm(x.idx)} <b>${fmt(x.last)}</b> · ${ln} <b>${fmt(x.line)}</b>. 지수가 약 ${p}% ${up ? '올라야' : '내려야'} 다시 삽니다.`; }).join(' ');
  function waitHtml(a) {
    const w = waitOf(a), held = Object.keys(a.pos || {}).length, box = (ic, t, s, bad) => `<div class="pawait ${bad ? 'bad' : ''}" data-wait="${w.k}"><b>${ic} ${t}</b><small>${s}</small></div>`;
    const fix = a.wide ? '서버 계산이 멈췄을 수 있습니다. 설정 › 자동 수집에서 신호 알림의 마지막 실행을 확인하세요.' : '위의 처리 상태를 확인하고 앱을 다시 열어 보세요.';
    if (!kospi() && w.k !== 'new') return ''; /* 지수를 읽기 전에는 이유를 단정하지 않음 */
    if (w.bad) return box('⚠️', `처리가 ${w.n}거래일 밀렸습니다`, fix, true);
    if (w.k === 'new') return box('🕘', '첫날 처리 대기', (a.wide ? '다음 자료 수집이 끝나면 서버가 첫날을 처리합니다. 앱을 열어 두지 않아도 됩니다.' : '자료를 읽는 대로 첫날을 처리합니다.') + (w.gate && !w.gate.ok ? ` 지금은 시장 조건이 맞지 않아, 처리한 뒤에도 사지 않고 기다립니다. ${gateTxt(w.gate)}` : ''));
    if (w.k === 'late') return box('🕘', '새 거래일 처리 대기', a.wide ? '자료 수집 뒤 서버가 처리합니다. 보통 몇 분 안에 끝납니다.' : '곧 이어서 처리합니다.');
    if (w.k === 'order') return box('🛒', `다음 거래일에 살 주문 ${w.b}건`, `${md(a.last)} 종가로 만든 주문이고, 다음 거래일 시가로 삽니다.`);
    if (w.k === 'mkt') return box('⏸', '시장 조건 대기 · 고장이 아닙니다', `${gateTxt(w.gate)}${held ? ' 가진 종목은 규칙대로 팝니다.' : ''} <span class="muted">(${md(w.gate.date)} 종가)</span>`);
    if (w.k === 'full') return box('📦', '빈 칸이 없어 쉬는 중', '가진 종목을 팔면 그 칸으로 다시 삽니다.');
    if (w.k === 'cash') return box('📦', '남은 현금이 적어 쉬는 중', '가진 종목을 팔면 그 돈으로 다시 삽니다.');
    return box('🔎', '조건에 맞는 종목 없음 · 정상', `${md(a.last)} 종가까지 확인했고 새로 살 종목이 없었습니다.${w.gate ? (w.gate.part ? (a.mix && w.gate.on < w.gate.of ? ` 섞은 전략 ${w.gate.of}개 중 ${w.gate.on}개가 지금 살 수 있습니다.` : ' 지금은 시장 조건이 없는 매수 규칙만 움직입니다.') : ' 시장 조건은 맞습니다.') : ''}`);
  }
  const WAIT_NM = { mkt: '시장 조건 대기', none: '맞는 종목 없음', full: '빈 칸 없음', cash: '현금 부족', order: '살 주문 있음' };
  const waitSum = (list) => { const m = new Map(); let bad = 0; if (kospi()) for (const a of list) { const w = waitOf(a); if (w.bad) { bad++; continue; } const k = w.k === 'new' && w.gate && !w.gate.ok ? 'mkt' : w.k; if (WAIT_NM[k]) m.set(k, (m.get(k) || 0) + 1); } return { bad, m, n: list.length }; };
  A.paWaitSum = () => waitSum(accts());
  let openPa = ''; /* 계좌가 2개 이상이면 비교표에서 누른 계좌 하나만 펼침 */
  /* 계좌 전체 요약: 마지막 처리일 · 밀린 계좌 · 그날 체결 · 다음 주문(결과가 똑같은 중복 계좌는 한 번만 셈) */
  const paAll = () => {
    const list = accts(); if (!list.length) return null; const seen = new Set(), uniq = list.filter((a) => { const k = dupKey(a); if (seen.has(k)) return false; seen.add(k); return true; });
    const last = list.reduce((m, a) => ((a.last || '') > m ? a.last : m), ''), end = (A.todo && A.todo.res && A.todo.res.date) || last, S = uniq.map((a) => ({ a, r: SM.paSummary(a, null).ret })).sort((x, y) => y.r - x.r);
    return { n: list.length, last, late: list.filter((a) => (a.last || '') < end).length, fills: last ? uniq.reduce((t, a) => t + (a.fills || []).filter((f) => f.d === last && f.st === 'ok').length, 0) : 0, pend: uniq.reduce((t, a) => t + (a.pend || []).length, 0), top: S[0] };
  };
  A.paAll = paAll;
  A.paHomeHtml = () => {
    const x = paAll(); if (!x) return '';
    const md = x.last ? x.last.slice(5).replace('-', '.') : '';
    return `<button type="button" class="evline paline" id="paLine" data-act="goPaper"><span class="evk">가상 계좌</span><span class="evt"><b>${esc(nick(x.top.a.name))}</b> <span class="${cls(x.top.r)}">${pc(x.top.r)}</span><br><small class="muted">${x.n > 1 ? `${x.n}개 중 1위 · ` : ''}${x.last ? `${md} 처리 · 체결 ${x.fills}건 · 다음 주문 ${x.pend}건` : '아직 처리한 날이 없습니다'}${(() => { const w = waitSum(accts()), k = w.m.get('mkt') || 0; return k ? ` · 시장 조건 대기 ${k === w.n ? '' : k + '개'}`.trimEnd() : ''; })()}</small></span>${x.late ? `<small class="palate">${x.late}개 처리 대기</small>` : ''}<span class="muted">›</span></button>`;
  };
  A.handlers.goPaper = () => A.pnlGo('paper');
  /* 섞은 계좌: 어느 전략이 벌고 있는지(남아 있는 체결 기록 기준) */
  function mixHtml(a, sm) {
    if (!a.mix) return ''; const rows = a.mix.map((m) => { const F = (a.fills || []).filter((f) => f.st === 'ok' && f.sid === m.sid), S = F.filter((f) => f.side === 'S' && Number.isFinite(f.pnl)), pnl = S.reduce((t, f) => t + f.pnl, 0), g = kospi() ? SM.marketGate(m.cfg) : null; return { m, b: F.length - F.filter((f) => f.side === 'S').length, s: S.length, w: S.filter((f) => f.pnl > 0).length, pnl, h: Object.values(a.pos || {}).filter((p) => p.sid === m.sid).length, off: !!(g && !g.ok) }; });
    return `<div class="tablewrap"><table class="cytab patab mixtab"><thead><tr><th>섞은 전략</th><th>보유</th><th>매도</th><th>승률</th><th>실현 손익</th></tr></thead><tbody>${rows.map((x) => `<tr><td title="${esc(shortNm(x.m.name))}">${esc(nick(x.m.name))}${x.off ? '<br><small class="muted">⏸ 시장 조건 대기</small>' : ''}</td><td>${x.h}</td><td>${x.s}</td><td>${x.s ? Math.round((x.w / x.s) * 100) + '%' : '-'}</td><td class="${cls(x.pnl)}">${x.s ? fmt(Math.round(x.pnl)) : '-'}</td></tr>`).join('')}</tbody></table></div>${a.bal ? `<p class="hint keep balinfo">균형형: 상승장 전략은 <b>코스피·코스닥이 둘 다 120일 평균 위</b>일 때만 새로 사고, 하락장에서도 사는 전략은 <b>${rows.filter((x) => !x.m.flt).reduce((t, x) => t + x.h, 0)}/${a.bal.cap}칸</b>까지만 삽니다.</p>` : ''}`;
  }
  /* 거래가 끊긴 보유 종목 안내 */
  function idleHtml(sm) {
    const l = sm.pos.filter((p) => p.idle); if (!l.length) return '';
    return `<p class="hint keep warn idlebox">⚠️ <b>거래 끊김 ${l.length}종목</b> — ${l.map((p) => `${esc(p.name)}(${p.idle.n}거래일째)`).join(', ')}. 거래정지나 상장폐지로 지금은 팔 수 없어 마지막 가격으로 평가합니다. ${SM.IDLE_OUT}거래일을 넘기면 마지막 가격으로 정리하고 자리를 비웁니다. 그 전에 거래가 다시 시작되면 원래 규칙대로 매매합니다.</p>`;
  }
  function acctHtml(a) {
    const S = A.getState(), sm = SM.paSummary(a, lastU && lastU.univ), changed = (a.mix || [a]).some((m) => { const sv = (S.strategies || []).find((x) => x.id === m.sid); return sv && sv.cfg && SM.cfgVer(sv.cfg) !== (m.src || m.ver); }), c = cmp[a.id] || (a.wide && a.bt) || null;
    const warn = c && c.ret != null && sm.days >= 20 && sm.ret < c.ret - 0.05;
    const fills = (a.fills || []).slice(-15).reverse();
    return `<div class="paacct ${accts().length < 2 || openPa === a.id ? 'open' : ''}" data-pa="${esc(a.id)}">
      <div class="s1"><b>${esc(shortNm(a.name))}</b><span class="amt ${cls(sm.ret)}">${fmt(sm.equity)}원 <small>${pc(sm.ret, 2)}</small></span></div>
      <div class="s2 chips">${a.wide ? `<span class="chip neu">넓은 종목${a.un ? ' ' + a.un + '개' : ''} · 서버 계산</span>` : `<span class="chip off">자동 수집 종목${(a.rule || 1) < 2 ? ' · 이전 기준' : ''}</span>`}<span class="chip ${sm.slots ? 'neu' : 'off'}">${sm.slots ? `자금 배분 ${sm.slots}칸 · 한 칸 ${fmt(sm.slotAmt)}원 · 빈 칸 ${Math.max(0, sm.slots - sm.pos.length)}` : a.per > 0 ? `종목당 최대 ${fmt(a.per)}원` : '종목당 한도 없음'}</span><span class="chip off">${esc(a.start)} 시작 · ${sm.days}일 처리${a.last ? ` (마지막 ${esc(a.last)})` : ''}</span><span class="chip off">최대 낙폭 ${pc(sm.mdd)}</span><span class="chip neu">매도 ${sm.sells}회 · 승률 ${sm.winRate == null ? '-' : Math.round(sm.winRate * 100) + '%'}</span><span class="chip off">보유 ${sm.pos.length}종목</span><span class="chip ${sm.pend.length ? 'warnc' : 'off'}">다음 거래일 주문 ${sm.pend.length}건</span>${sm.cancels ? `<span class="chip off" title="상한가 시작·거래정지·자금 부족 등">못 한 주문 ${sm.cancels}건</span>` : ''}${a.skipped > 0 ? `<span class="chip off">${sm.slots ? '빈 칸이나 돈이 없어' : '돈이 모자라'} 못 넣은 신호 ${fmt(a.skipped)}건</span>` : ''}${a.capped > 0 ? `<span class="chip off">하락 매수 칸이 차서 뺀 신호 ${fmt(a.capped)}건</span>` : ''}${a.dear > 0 ? `<span class="chip off">1주가 한 칸보다 비싸 뺀 신호 ${fmt(a.dear)}건</span>` : ''}</div>
      ${mixHtml(a, sm)}${waitHtml(a)}${idleHtml(sm)}
      ${spark(a)}
      ${changed ? '<p class="hint keep">전략 설정이 바뀌었습니다. 이 계좌는 <b>시작할 때 설정 그대로</b> 검증합니다(새 설정은 새 계좌로).</p>' : ''}
      ${c ? `<p class="hint keep ${warn ? 'warn' : ''}">같은 기간 백테스트(같은 자금·${sm.slots ? '칸 수' : '종목당 한도'}): <b class="${cls(c.ret)}">${pc(c.ret, 2)}</b> · 가상 계좌 <b class="${cls(sm.ret)}">${pc(sm.ret, 2)}</b>${warn ? ' — <b>백테스트보다 5%p 넘게 나쁨: 과최적화를 의심해 보세요</b>' : sm.days < 20 ? ' (20일 이상 쌓여야 비교가 의미 있음)' : ''}</p>` : ''}
      ${goHtml(a)}
      <details class="perfbox"><summary>보유·주문·체결 기록</summary>
        ${sm.pos.length ? `<div class="tablewrap"><table class="cytab patab"><thead><tr><th>보유</th><th>수량</th><th>평단</th><th>종가</th><th>수익</th><th>매수일</th></tr></thead><tbody>${sm.pos.map((p) => `<tr><td>${esc(p.name)}${p.idle ? `<br><small class="down">거래 끊김 · 마지막 ${esc(String(p.idle.d).slice(2))}</small>` : ''}</td><td>${fmt(p.qty)}</td><td>${fmt(p.avg)}</td><td>${p.close ? fmt(p.close) : '-'}</td><td class="${cls(p.ret)}">${pc(p.ret)}</td><td>${esc(p.since || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">보유 없음</p>'}
        ${sm.pend.length ? `<p><b>다음 거래일 시가 주문</b> ${sm.pend.map((o) => `<span class="chip ${o.side === 'B' ? 'up' : 'down'}">${o.side === 'B' ? '매수' : '매도'} ${esc(o.name || o.code)} ${fmt(o.qty)}주</span>`).join(' ')}</p>` : ''}
        ${fills.length ? `<div class="tablewrap"><table class="cytab patab"><thead><tr><th>날짜</th><th>종목</th><th>구분</th><th>수량</th><th>체결가</th><th>손익</th><th>사유</th></tr></thead><tbody>${fills.map((f) => `<tr class="${f.st === 'cancel' ? 'muted' : ''}"><td>${esc(String(f.d).slice(2))}</td><td>${esc(f.name || f.code)}${a.mix && f.sid ? `<br><small class="muted">${esc(nick((a.mix.find((m) => m.sid === f.sid) || {}).name || ''))}</small>` : ''}</td><td>${f.st === 'split' ? '분할' : f.side === 'B' ? '매수' : '매도'}${f.st === 'cancel' ? ' ✕' : ''}</td><td>${fmt(f.qty)}</td><td>${f.px ? fmt(f.px) : '-'}</td><td class="${cls(f.pnl)}">${f.pnl != null ? fmt(f.pnl) + ` <small>${pc(f.ret)}</small>` : ''}</td><td><small>${esc(f.st !== 'ok' ? f.note : (f.why || '') + (f.note ? ' · ' + f.note : ''))}</small></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">아직 체결이 없습니다. 시작일 종가로 만든 주문은 다음 거래일 시세가 수집된 뒤 체결됩니다.</p>'}
      </details>
      <div class="btns">${a.wide ? '' : `<button type="button" class="btn sm" data-act="paCompare" data-id="${esc(a.id)}">같은 기간 백테스트와 비교</button>`}<button type="button" class="btn sm danger" data-act="paDel" data-id="${esc(a.id)}">계좌 삭제</button></div></div>`;
  }
  // ── 실전 전환 점검표 ──
  const crit = () => { accts(); return SM.goCrit(P.crit); };
  const kospi = () => (SM.market && SM.market.KOSPI) || null;
  // ── 운일 가능성(참고용): 버는 힘이 없는 전략이 우연히 이만큼 벌 확률 ──
  const luckPct = (p) => (p < 0.01 ? '1% 미만' : p > 0.99 ? '99% 초과' : Math.round(p * 100) + '%'), LUCK_NM = { low: '낮음', mid: '아직 모름', high: '높음' };
  const luckTip = '버는 힘이 전혀 없는 전략이 <b>우연히</b> 이만큼 넘게 벌 확률입니다. 5% 이하면 운만으로 보기 어렵습니다. 같은 달에 판 종목은 함께 오르내리므로 달끼리 묶어 조심스럽게 계산합니다. 그래서 좋은 전략도 1년으로는 5% 아래로 잘 내려가지 않습니다. 시장이 다 같이 오른 덕은 따로 빼지 않으니 ‘코스피 대비’도 같이 보세요. 점검표 통과 수에는 넣지 않습니다.';
  function luckHtml(l) {
    const m = SM.LUCK_MIN, body = l.p == null ? `<b>아직 판단 불가</b><br><small>매도 ${m.n}회 이상, 서로 다른 달 ${m.g}개 이상이 필요합니다(지금 ${l.n}회 · ${l.g}개 달).</small>`
      : `<b class="lk${l.lv}">${luckPct(l.p)}</b> <span class="chip ${l.lv === 'low' ? 'neu' : l.lv === 'mid' ? 'off' : 'warnc'}">${LUCK_NM[l.lv]}</span><br><small>매도 ${l.n}회 · ${l.g}개 달 기준. ${l.lv === 'low' ? '운만으로 보기 어려운 성적입니다.' : l.more == null ? '지금까지는 버는 힘이 보이지 않습니다.' : l.more > 1000 ? '지금 성적으로는 5% 아래로 내려가기 어렵습니다(1,000회 넘게 필요).' : `지금 성적이 이어지면 약 ${l.more}회 더 팔아야 5% 아래로 내려갑니다.`}</small>`;
    return `<div class="luckbox"><div class="row gap"><b>🎲 운일 가능성</b> <small class="muted">참고용</small> ${A.qtip(luckTip, '', '운일 가능성 설명')}</div><div>${body}</div></div>`;
  }
  /* 여러 계좌 중 제일 좋은 하나를 고르면 운이 섞임 → 결과가 다른 계좌 수만큼 곱해 봄 */
  function luckAll(list) {
    const u = [...new Map(list.map((a) => [dupKey(a), a])).values()].map((a) => ({ a, l: SM.luckOf(a.fills) })), ok = u.filter((x) => x.l.p != null).sort((x, y) => x.l.p - y.l.p); if (u.length < 2) return '';
    if (!ok.length) return `<br><small>🎲 운일 가능성: 아직 판단 불가 · 매도가 가장 많은 계좌 ${Math.max(...u.map((x) => x.l.n))}회 (${SM.LUCK_MIN.n}회부터 계산)</small>`;
    return `<br><small>🎲 운일 가능성이 가장 낮은 계좌: ${esc(nick(ok[0].a.name))} ${luckPct(ok[0].l.p)} · ${u.length}개 중에서 골랐으니 <b>최대 ${luckPct(Math.min(1, ok[0].l.p * u.length))}</b>로 보세요</small>`;
  }
  function goHtml(a) {
    const g = SM.paCheck(a, { univ: lastU && lastU.univ, kospi: kospi(), crit: crit() }), mark = (ok) => (ok === true ? '<span class="gok">✓</span>' : ok === false ? '<span class="gno">✗</span>' : '<span class="gna">–</span>');
    const verdict = g.pass ? '<p class="hint keep gopass">✅ <b>모든 기준 통과</b> — 실전으로 간다면 <b>소액·승인형</b>으로 시작하고, 가상 계좌는 계속 같이 돌려 차이를 보세요. 가상 체결은 실제보다 유리합니다.</p>'
      : `<p class="hint keep">아직 실전 전환 전입니다(${g.n}/${g.total}). ✗·– 항목이 채워질 때까지 가상 계좌로 기록을 쌓으세요. – 는 아직 판단할 자료가 없는 항목입니다.</p>`;
    const dead = g.sm.dead ? `<p class="hint keep warn deadbox">⚠️ 거래가 끊겨 <b>마지막 가격으로 정리한 매매 ${g.sm.dead}건</b>이 들어 있습니다. 상장폐지였다면 실제 손실은 더 클 수 있습니다.</p>` : '';
    return `<details class="perfbox gocheck" ${g.pass ? 'open' : ''}><summary>🧭 실전 전환 점검표 <b class="${g.pass ? "gok" : ""}">${g.n}/${g.total} 통과</b></summary>
      <div class="tablewrap"><table class="cytab gotab"><thead><tr><th></th><th>항목</th><th>지금</th><th>기준</th></tr></thead><tbody>${g.items.map((x) => `<tr title="${esc(x.tip)}"><td>${mark(x.ok)}</td><td>${esc(x.label)}<br><small class="muted">${esc(x.tip)}</small></td><td>${esc(x.val)}${x.extra ? `<br><small class="muted">${esc(x.extra)}</small>` : ''}${x.act && x.ok == null ? `<br><button type="button" class="btn sm" data-act="${x.act}" data-id="${esc(a.id)}">지금 비교</button>` : ''}</td><td><small>${esc(x.goal)}</small></td></tr>`).join('')}</tbody></table></div>
      ${luckHtml(g.luck)}${dead}${verdict}${g.pass && g.luck.lv !== 'low' ? `<p class="hint warn keep">⚠️ 기준은 모두 통과했지만 ${g.luck.p == null ? '운인지 실력인지 아직 가릴 수 없습니다' : `운일 가능성이 ${luckPct(g.luck.p)}입니다`}. 금액을 늘리지 말고 기록을 더 쌓으세요.</p>` : ''}<div class="btns"><button type="button" class="btn sm ghost" data-act="goCritEdit">기준 바꾸기</button></div></details>`;
  }
  A.paGoCheck = (a) => SM.paCheck(a, { univ: lastU && lastU.univ, kospi: kospi(), crit: crit() });
  A.handlers.goCritEdit = () => {
    const c = crit();
    A.openModal(`<h3>실전 전환 기준</h3><p class="hint keep">모든 가상 계좌에 같은 기준이 적용됩니다. 기준을 느슨하게 하면 운 좋은 결과를 실력으로 착각하기 쉽습니다.</p>
      <div class="grid2"><label>검증 기간(거래일) <small class="muted">60 ≈ 3개월</small><input name="days" value="${c.days}" inputmode="numeric"></label><label>매도 완료 횟수<input name="trades" value="${c.trades}" inputmode="numeric"></label>
      <label>최대 낙폭 한도(%) <small class="muted">비우면 자동(60일 ${SM.ddRange(60)}% · 1년 ${SM.ddRange(250)}%)</small><input name="mdd" value="${c.mdd || ''}" placeholder="자동" inputmode="decimal"></label><label>승률·손익비 우위(%p)<input name="edge" value="${c.edge}" inputmode="decimal"></label>
      <label>백테스트보다 나빠도 되는 폭(%p)<input name="btGap" value="${c.btGap}" inputmode="decimal"></label></div>
      <div class="btns"><button class="btn primary" type="submit">저장</button><button class="btn" type="button" data-act="goCritReset">기본값</button><button class="btn" type="button" data-act="closeModal">취소</button></div>`, (fd) => {
      const o = {}; for (const k of Object.keys(SM.GO_DEF)) o[k] = Number(String(fd.get(k) || '').replace(/,/g, '')); o.v = 2;
      accts(); P.crit = SM.goCrit(o); P.critAt = Date.now(); pSave([]); A.closeModal(); paint(); toast('실전 전환 기준을 저장했습니다');
    });
  };
  A.handlers.goCritReset = () => { accts(); P.crit = undefined; P.critAt = Date.now(); pSave([]); A.closeModal(); paint(); toast('기본 기준으로 되돌렸습니다'); };
  // ── 계좌 비교표(2개 이상): 한눈에 순위 · 줄을 누르면 그 계좌로 이동 ──
  const CMP_COLS = [['name', '계좌'], ['ret', '수익률'], ['go', '점검표'], ['mdd', '최대 낙폭'], ['sells', '매도'], ['win', '승률'], ['days', '기간']];
  let cmpSort = { k: 'ret', d: -1 };
  const nick = (n) => { const t = shortNm(n).split(' → ')[0].split(' — ')[0].replace(/\s*\(.*$/, '').trim(); return t.length > 24 ? t.slice(0, 23) + '…' : t; }; /* 표에는 짧은 이름(전체 이름은 길게 누르기·마우스) */
  /* 결과가 똑같이 나오는 계좌 = 같은 전략·같은 전략 설정(ver)·같은 시작일·자금·한도·슬리피지 */
  const dupKey = (a) => [a.sid, a.ver || '', a.start, a.cash0, a.slots ? 's' + a.slots : a.per, a.slip, SM.paRuleOf(a) === 2 ? 3 : SM.paRuleOf(a), a.wide ? 'w' : ''].join('|');
  A.paDupKey = dupKey;
  function cmpTable(list) {
    if (list.length < 2) return '';
    const univ = lastU && lastU.univ, rows = list.map((a) => ({ a, sm: SM.paSummary(a, univ), g: A.paGoCheck(a) }));
    const val = { name: (r) => shortNm(r.a.name), ret: (r) => r.sm.ret, mdd: (r) => r.sm.mdd, sells: (r) => r.sm.sells, win: (r) => (r.sm.winRate == null ? -1 : r.sm.winRate), days: (r) => r.sm.days, go: (r) => r.g.n + r.sm.ret / 1000 };
    const f = val[cmpSort.k] || val.ret;
    rows.sort((x, y) => { const p = f(x), q = f(y); return (typeof p === 'string' ? p.localeCompare(q, 'ko') : p - q) * cmpSort.d; });
    const rets = rows.map((r) => r.sm.ret), hi = Math.max(...rets), lo = Math.min(...rets), starts = new Set(list.map((a) => a.start)), dn = new Map(); for (const a of list) dn.set(dupKey(a), (dn.get(dupKey(a)) || 0) + 1);
    const th = CMP_COLS.map(([k, t]) => `<th><button type="button" class="pcsort${cmpSort.k === k ? ' on' : ''}" data-act="paCmpSort" data-k="${k}" aria-label="${t} 기준 정렬">${t}${cmpSort.k === k ? (cmpSort.d < 0 ? ' ▼' : ' ▲') : ''}</button></th>`).join('');
    const tr = rows.map((r, i) => { const sm = r.sm, tag = rows.length > 2 && sm.days > 1 ? (sm.ret === hi ? ' pcbest' : sm.ret === lo ? ' pcworst' : '') : '';
      return `<tr class="pcrow${tag}${openPa === r.a.id ? ' pcsel' : ''}" aria-expanded="${openPa === r.a.id}" data-act="paJump" data-id="${esc(r.a.id)}"><td class="pcname" title="${esc(r.a.name)}"><span class="pcn"><b>${i + 1}</b><span class="pcnm">${esc(nick(r.a.name))}</span>${r.a.wide ? '<small class="pcwide" title="넓은 종목 약 350개로 서버가 계산하는 계좌">넓은</small>' : ''}${r.a.slots ? `<small class="pcslot" title="총 자산을 ${r.a.slots}칸으로 나눠 사는 계좌">${r.a.slots}칸</small>` : ''}${dn.get(dupKey(r.a)) > 1 ? '<small class="pcdup" title="같은 전략·같은 설정·같은 시작일의 계좌가 또 있어 결과가 똑같이 나옵니다">⧉중복</small>' : ''}</span>${starts.size > 1 ? `<br><small class="muted">${esc(String(r.a.start).slice(2))}~</small>` : ''}</td>
        <td class="${cls(sm.ret)}"><b>${pc(sm.ret, 1)}</b></td><td data-l="점검표"><span class="${r.g.pass ? 'gok' : ''}">${r.g.n}/${r.g.total}</span></td><td data-l="낙폭">${pc(sm.mdd)}</td><td data-l="매도">${sm.sells}회</td><td data-l="승률">${sm.winRate == null ? '-' : Math.round(sm.winRate * 100) + '%'}</td><td data-l="기간">${sm.days}일</td></tr>`; }).join('');
    const why = '수익률만 보지 말고 <b>매도 횟수</b>(표본)와 <b>최대 낙폭</b>을 같이 보세요. 매도 10~20회의 좋은 성적은 운일 수 있습니다. 점검표 = 실전 전환 기준 통과 수(계좌 아래 🧭). 줄을 누르면 그 계좌가 아래에 펼쳐지고, 다시 누르면 접힙니다.' + (starts.size > 1 ? ' <b>시작일이 다른 계좌</b>는 겪은 장세가 달라 수익률을 그대로 비교하기 어렵습니다.' : '') + (list.some((a) => a.wide) && list.some((a) => !a.wide) ? ' <b>‘넓은’</b> = 넓은 종목 약 350개로 계산하는 계좌입니다. 자동 수집 종목 계좌와는 대상 종목이 달라, 같은 전략끼리 비교해 종목 선택 덕을 봤는지 보세요.' : '') + (list.some((a) => a.slots) ? ' <b>‘20칸’</b> 같은 표시 = 총 자산을 그 수만큼 나눠 한 종목에 한 칸씩 사는 계좌입니다. 표시가 없으면 전략에 적힌 금액으로 삽니다.' : '') + ([...dn.values()].some((v) => v > 1) ? ' <b>‘중복’</b> = 전략·설정·시작일·자금이 모두 같아 결과가 똑같이 나오는 계좌입니다. 하나만 있어도 같은 정보입니다.' : '');
    return `<div class="pacmp"><div class="row gap"><b>계좌 비교</b> <small class="muted">${list.length}개 · 제목을 누르면 정렬</small> ${A.qtip(why, '', '비교표 보는 법')}</div>
      <div class="tablewrap"><table class="cytab pctab pc2"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>${(() => { const x = paAll(); return `<p class="paallsum"><small class="muted">${x.last ? `${esc(x.last)}까지 처리 · 그날 체결 ${x.fills}건 · 다음 거래일 주문 ${x.pend}건` : '아직 처리한 날이 없습니다'}</small>${x.late ? ` <small class="palate">${x.late}개 처리 대기</small>` : ''}${(() => { const w = waitSum(list), l = [...w.m].sort((p, q) => q[1] - p[1]); return (w.bad ? `<br><small class="palate">⚠️ ${w.bad}개 계좌가 2거래일 넘게 처리되지 않았습니다</small>` : '') + (l.length ? `<br><small class="pawsum">${l.length === 1 && l[0][0] === 'mkt' && l[0][1] === w.n ? `⏸ ${w.n}개 모두 <b>시장 조건 대기</b> · 고장이 아닙니다` : l.map(([k, n]) => `${WAIT_NM[k]} ${n}개`).join(' · ')}</small>` : ''); })()}${luckAll(list)}${openPa && list.some((a) => a.id === openPa) ? '' : '<br><small>계좌 줄을 누르면 보유·주문·점검표가 펼쳐집니다.</small>'}</p>`; })()}</div>`;
  }
  A.handlers.paCmpSort = (el) => { const k = el.dataset.k; cmpSort = cmpSort.k === k ? { k, d: -cmpSort.d } : { k, d: k === 'name' ? 1 : -1 }; paint(); };
  A.handlers.paJump = (el) => {
    const id = el.dataset.id, inTab = !!(el.classList && el.classList.contains('pcrow'));
    if (inTab && openPa === id && accts().length > 1) { openPa = ''; paint(); return; } /* 펼친 계좌의 줄을 다시 누르면 접음 */
    openPa = id; paint();
    const c = [...document.querySelectorAll('#paCard .paacct')].find((x) => x.dataset.pa === id); if (!c) return;
    c.scrollIntoView({ behavior: 'smooth', block: 'start' }); c.classList.remove('paflash'); void c.offsetWidth; c.classList.add('paflash');
  };
  /* ---------- 가상 매매 하나로: 종목 화면에서는 자동 가상 계좌의 이 종목 기록을 보여 줌 ---------- */
  A.manualPaperOn = () => !!(A.getState().settings || {}).manualPaper;
  A.hasManualPaper = (st) => !!(st && st.paper && ((st.paper.lots || []).length || (st.paper.sales || []).length));
  A.paForCode = (code) => {
    code = String(code || '').trim(); if (!code) return [];
    return accts().map((a) => { const p = a.pos && a.pos[code], fills = (a.fills || []).filter((f) => f.code === code && f.st === 'ok'); if (!p && !fills.length) return null;
      const q = p ? (p.lots || []).reduce((s, l) => s + l.qty, 0) : 0, cost = p ? (p.lots || []).reduce((s, l) => s + l.qty * l.price + (l.fee || 0), 0) : 0, real = fills.reduce((s, f) => s + (f.pnl || 0), 0);
      return { a, q, cost, avg: q ? cost / q : 0, real, fills }; }).filter(Boolean);
  };
  A.paStockHtml = (st) => {
    if (!st || st.market !== 'KR') return '';
    const L = A.paForCode(st.code), n = accts().length; if (!L.length) return n ? '' : '';
    const px = Number(st.price) || 0;
    const rows = L.map((x) => { const ur = x.q && px ? (x.q * px) / x.cost - 1 : null; return `<tr class="pcrow" data-act="paGoAcct" data-id="${esc(x.a.id)}"><td class="pcname" data-label="계좌" title="${esc(x.a.name)}">${esc(nick(x.a.name))}</td><td data-label="보유">${x.q ? `${fmt(x.q)}주<br><small class="muted">평단 ${fmt(x.avg)}</small>` : '<span class="muted">청산</span>'}</td><td data-label="평가" class="${cls(ur)}">${ur == null ? '-' : pc(ur)}</td><td data-label="실현" class="${cls(x.real || null)}">${x.real ? (x.real > 0 ? '+' : '') + fmt(x.real) : '-'}</td></tr>`; }).join('');
    const fl = [].concat(...L.map((x) => x.fills.map((f) => ({ f, a: x.a })))).sort((p, q) => (p.f.d < q.f.d ? 1 : -1)).slice(0, 6);
    return `<section class="card pastock" id="paStock"><h2>🤖 가상 계좌 기록 <small class="muted">자동 가상매매가 이 종목에서 한 매매</small></h2>
      <div class="pstw"><div class="tablewrap"><table class="pctab"><thead><tr><th>계좌</th><th>보유</th><th>평가</th><th>실현</th></tr></thead><tbody>${rows}</tbody></table></div></div>
      ${fl.length ? `<div class="pafl">${fl.map(({ f, a }) => `<div class="pafr"><span class="muted">${esc(String(f.d).slice(2).replace(/-/g, '.'))}</span><b class="${f.side === 'B' ? 'upc' : 'downc'}">${f.side === 'B' ? '매수' : '매도'}</b><span>${fmt(f.qty)}주 @${fmt(f.px)}</span>${f.side === 'S' && f.pnl != null ? `<span class="${cls(f.pnl)}">${f.pnl > 0 ? '+' : ''}${fmt(f.pnl)}</span>` : '<span></span>'}<small class="muted">${esc(nick(a.name))}</small></div>`).join('')}</div>` : ''}
      <p class="hint keep">줄을 누르면 손익 › 가상 계좌의 그 계좌로 갑니다. 평가는 이 종목 현재가 기준(수수료 포함 평단 대비).</p></section>`;
  };
  A.handlers.paGoAcct = (el) => { const id = el.dataset.id; A.pnlGo('paper'); setTimeout(() => A.handlers.paJump({ dataset: { id } }), 60); };
  A.changeHandlers.manualPaperTog = (el) => { const S = A.getState(); S.settings.manualPaper = !!el.checked; A.save(); toast(el.checked ? '종목 화면에 수동 가상 매매를 보입니다' : '수동 가상 매매를 숨겼습니다(기록은 그대로)'); };
  const manualBox = () => {
    const S = A.getState(), ms = S.stocks.filter(A.hasManualPaper), on = A.manualPaperOn(); if (!ms.length && !on) return ''; /* 예전 기록이 없으면 보이지 않음 */
    return `<details class="perfbox manualpa"><summary>수동 가상 매매 <small class="muted">예전 방식 · ${ms.length ? ms.length + '종목 기록' : '기록 없음'}</small></summary>
      <p class="hint keep">가상 매매는 위 <b>자동 가상 계좌</b>로 하나로 모았습니다(사람 손 없이 매일 같은 규칙 → 실전 점검표 근거). 직접 입력하던 종목별 가상 매수·매도는 결과를 알고 넣을 수 있어 검증 근거로 약해서 기본으로 숨겼습니다. 기록은 지우지 않았고, 기록이 있는 종목에서는 그대로 보입니다.</p>
      <label class="chk"><input type="checkbox" data-change="manualPaperTog" ${on ? 'checked' : ''}> 모든 종목 화면에 수동 ‘가상 매수’ 버튼 보이기</label>
      ${ms.length && A.paperOverview ? A.paperOverview() : ''}</details>`;
  };
  A.paHtml = () => {
    const list = accts(), head = `<div class="row between"><h2>🤖 자동 가상매매 <small class="muted">1단계 · 실전 검증 · 설정 고정 · 고치지 않는 기록</small></h2>${list.length < SM.PA_MAX ? '<button type="button" class="btn sm" data-act="paNewOpen">+ 가상 계좌</button>' : ''}</div>${list.length >= SM.PA_MAX ? `<p class="hint keep">계좌 ${SM.PA_MAX}칸이 모두 찼습니다. 새 계좌를 만들려면 빈 칸이 있어야 합니다.</p>` : ''}`;
    const left = PA_NEW.filter((id) => !list.some((a) => a.sid === id)), nb = left.length && list.length < SM.PA_MAX ? `<div class="paempty panew"><button type="button" class="btn" data-act="paNewOpen" data-preset="new">${left.length === PA_NEW.length ? `새 전략 ${PA_NEW.length}개로 시작` : `새 전략 나머지 ${left.length}개 시작`}</button><small class="muted">1년 강한 종목 · 60일 신고가 · 거래량 마름 · 급한 눌림. 누르면 확인하는 창이 열립니다.${SM.PA_MAX - list.length < left.length ? ` 빈 칸이 ${SM.PA_MAX - list.length}개라 앞에서부터 ${SM.PA_MAX - list.length}개만 체크됩니다.` : ''}</small></div>` : ''; /* 다 만들었거나 칸이 없으면 숨김 */
    const mb = list.length && list.length < SM.PA_MAX && !list.some((a) => a.mix) ? '<div class="paempty panew"><button type="button" class="btn" data-act="paNewOpen" data-preset="mix">섞은 계좌 만들기</button><small class="muted">상승장 전략 3개(급한 눌림 · 60일 신고가 · 1년 강한 종목)와 하락장에서도 사는 60일선 이격이 한 자금을 나눠 씁니다. 누르면 확인하는 창이 열립니다.</small></div>' : '';
    const bb = list.length && list.length < SM.PA_MAX && !list.some((a) => a.bal) ? '<div class="paempty panew"><button type="button" class="btn" data-act="paNewOpen" data-preset="bal">균형형 계좌 만들기</button><small class="muted">섞은 계좌와 같은 전략 4개를 쓰되, 시장이 꺾이면 상승장 전략의 매수를 쉬고 하락 매수는 전체 칸의 30%까지만 합니다. 수익은 줄지만 낙폭도 줄이는 구성입니다.</small></div>' : '';
    const st = busy ? '<p class="muted">수집된 시세로 이어서 처리하는 중…</p>' : err ? `<p class="hint warn keep">${esc(err)}</p>` : '';
    const body = list.length ? cmpTable(list) + list.map(acctHtml).join('') : '<div class="paempty"><button type="button" class="btn primary" data-act="paNewOpen" data-preset="mix">섞은 계좌로 시작</button><small class="muted">핵심 전략 3개(급한 눌림 · 60일 신고가 · 1년 강한 종목)와 하락장에서도 사는 60일선 이격이 한 자금을 나눠 씁니다. 과거 계산에서 하나만 쓸 때보다 수익이 높았지만 최대 낙폭도 40% 안팎이었습니다. 누르면 시작 자금·한도를 확인하는 창이 열립니다. 전략마다 따로 비교하려면 위의 ‘새 전략’ 버튼을 쓰세요.</small></div><p class="muted">전략을 고르면 <b>지금부터</b> 사람 손 없이 매일 신호대로 가상 매수·매도를 기록합니다. 종가로 신호 → 다음 거래일 시가 체결(슬리피지·수수료·세금, 상한가 시작·거래정지는 못 함, 거래량 1%까지). 결과는 다시 계산하지 않아 백테스트처럼 과거에 맞출 수 없습니다.</p>';
    return `<section class="card" id="paCard">${head}${st}${list.length ? '' : nb}${body}${list.length ? mb + bb + nb : ''}<p class="hint keep">앱을 열거나 추천 신호를 계산할 때 처리 못 한 날을 순서대로 따라잡습니다. <b>넓은 종목</b> 계좌는 자료 수집이 끝날 때마다 서버가 처리합니다. 액면분할은 보유 수량·평단을 자동으로 환산합니다. 아직 반영 안 됨: 장중 돌파(당일 체결) 규칙.</p>${manualBox()}</section>`;
  };
  const paint = () => { const el = document.getElementById('paCard'); if (el) { el.outerHTML = A.paHtml(); } const h = document.getElementById('paLineBox'); if (h) h.innerHTML = A.paHomeHtml(); };
  A.paPaint = paint;
  A.afterRender.pnl = ((o) => function () { if (o) o(); if (!document.getElementById('paCard')) return; if (accts().length) A.paRun(); else pSync(false).then((n) => { if (n) { paint(); A.paRun(); } }).catch(() => {}); })(A.afterRender.pnl);

  // ── 2단계: 신호 알림 카드(설정 › 자동 수집) ──
  let nPrev = null, nBusy = false;
  const ago = (iso) => { const t = Date.parse(iso || ''); if (!t) return '-'; const m = Math.round((Date.now() - t) / 60000); return m < 60 ? m + '분 전' : m < 1440 ? Math.round(m / 60) + '시간 전' : Math.round(m / 1440) + '일 전'; };
  function planList(pl) {
    if (!pl) return '';
    const sells = pl.sells || [], buys = pl.buys || [];
    return `<div class="nplan"><p><b>${esc(pl.date || '-')}</b> 종가 기준</p>
      <p><b>🔻 매도</b> ${sells.length ? sells.map((x) => `<span class="chip down" title="${esc(x.why)}">${esc(x.name)} ${fmt(x.qty)}주 · ${esc(x.sname)}</span>`).join(' ') : '<span class="muted">없음</span>'}</p>
      <p><b>🔺 매수 후보</b> ${buys.length ? buys.slice(0, 8).map((x) => `<span class="chip up" title="${esc((x.strats || []).join(', '))}">${esc(x.name)} · 전략 ${x.n}개</span>`).join(' ') + (buys.length > 8 ? ` <small class="muted">외 ${buys.length - 8}종목</small>` : '') : '<span class="muted">없음</span>'}</p>
      ${(pl.stale || []).length ? `<p class="hint warn keep">보유 종목 ${pl.stale.length}개는 그날 시세가 없어 계산하지 못했습니다(자동 수집 대상이 아니면 서버에서도 계산할 수 없음).</p>` : ''}</div>`;
  }
  function notifyInner() {
    const S = A.getState(), sy = SM.sync && SM.sync.S, user = sy && sy.user, d = srvDoc;
    const stTxt = !user ? '<p class="hint keep">Firebase 로그인(설정 › 동기화)을 해야 서버가 내 보유·전략을 읽을 수 있습니다.</p>'
      : !d ? '<p class="muted">아직 서버 실행 기록이 없습니다. 아래 설정을 마친 뒤 Actions에서 한 번 실행해 보세요.</p>'
      : `<div class="chips"><span class="chip ${d.status === 'ok' ? 'neu' : d.status === 'error' ? 'down' : 'warnc'}">${d.status === 'ok' ? '정상' : d.status === 'error' ? '실패' : '주의'}</span><span class="chip off">마지막 실행 ${esc(ago(d.runAt))}</span><span class="chip off">기준일 ${esc(d.date || '-')}</span><span class="chip ${d.sent && d.sent.ok ? 'neu' : 'off'}">알림 ${d.sent ? (d.sent.ok ? esc(d.sent.date) + ' 보냄' : '전송 실패') : '보낸 적 없음'}</span>${d.paper ? `<span class="chip off">가상 계좌 ${Object.keys(d.paper).length}개 처리</span>` : ''}</div>${d.msg ? `<p class="hint warn keep">${esc(d.msg)}</p>` : ''}${planList(d)}`;
    const uid = user ? user.uid : '';
    return `<h2>📣 신호 알림 <small class="muted">2단계 · 매일 저녁 수집 후 텔레그램</small></h2>
      <p class="hint keep">자료 수집이 끝나면 GitHub Actions가 <b>내 보유 종목의 매도 신호</b>와 <b>내 전략의 매수 후보</b>를 계산해 텔레그램으로 보내고, 자동 가상 계좌도 앱을 열지 않아도 이어서 처리합니다. 서버는 내 자료를 <b>읽기만</b> 하고 결과는 따로 저장합니다.</p>
      ${stTxt}
      <div class="btns"><button type="button" class="btn sm" data-act="notifyRefresh" ${user ? '' : 'disabled'}>서버 기록 다시 읽기</button><button type="button" class="btn sm" data-act="notifyPreview" ${nBusy ? 'disabled' : ''}>${nBusy ? '계산 중…' : '이 기기에서 미리 계산'}</button></div>
      ${nPrev ? `<details class="perfbox" open><summary>미리보기(이 기기 계산 · 알림 내용과 같은 방식)</summary>${planList(nPrev)}</details>` : ''}
      <details class="perfbox"><summary>설정 방법 (처음 한 번 · 약 10분)</summary><ol class="nsteps">
        <li><b>텔레그램 봇 만들기</b>: 텔레그램에서 <b>@BotFather</b> → <code>/newbot</code> → 이름 정하기 → 받은 <b>토큰</b>을 아래 <code>TG_TOKEN</code>에. 만든 봇과의 대화창을 열고 <b>시작(/start)</b>을 꼭 누르세요(안 누르면 봇이 보낼 수 없음).</li>
        <li><b>내 채팅 id</b>: 텔레그램에서 <b>@userinfobot</b>에게 아무 말 → 나오는 숫자 <b>Id</b>를 <code>TG_CHAT</code>에.</li>
        <li><b>Firebase 서비스 계정 키</b>: Firebase 콘솔 → ⚙ 프로젝트 설정 → <b>서비스 계정</b> → <b>새 비공개 키 생성</b> → 내려받은 JSON 파일 <b>내용 전체</b>를 <code>FIREBASE_SA</code>에. <b>이 키는 프로젝트 전체 권한</b>이라 GitHub Secrets 말고는 어디에도(채팅·메모·코드) 붙여 넣지 마세요. 새어 나가면 같은 화면(또는 Google Cloud › IAM › 서비스 계정 › 키)에서 삭제하면 바로 무효가 됩니다.</li>
        <li><b>내 uid</b>: ${uid ? `<code class="uid">${esc(uid)}</code> <button type="button" class="btn sm" data-act="notifyCopyUid">복사</button>` : '<span class="muted">로그인하면 여기에 보입니다</span>'} → <code>FB_UID</code>에.</li>
        <li>GitHub 저장소 → <b>Settings › Secrets and variables › Actions › New repository secret</b>에서 위 4개(<code>TG_TOKEN</code> <code>TG_CHAT</code> <code>FIREBASE_SA</code> <code>FB_UID</code>)를 만듭니다.</li>
        <li>시험: 저장소 <b>Actions › 매수 신호 알림 › Run workflow</b> → 1~2분 뒤 텔레그램 확인 → 여기서 <b>서버 기록 다시 읽기</b>.</li>
      </ol><p class="hint keep">같은 기준일은 한 번만 보냅니다(아침 보완 수집 때 중복 없음). 수집이 실패하면 “수집 실패” 알림이 갑니다. 저장소가 공개라 Actions 기록에는 종목·금액을 쓰지 않습니다. 알림은 <b>참고용</b>이고 주문은 직접 넣습니다(자동 주문은 4단계).</p></details>`;
  }
  A.notifyCard = () => `<section class="card" id="notifyCard">${notifyInner()}</section>`;
  const nPaint = () => { const el = document.getElementById('notifyCard'); if (el) el.innerHTML = notifyInner(); };
  A.handlers.notifyRefresh = async () => { await readSrv(true); nPaint(); toast(srvDoc ? '서버 기록을 읽었습니다' : '서버 기록이 아직 없습니다'); };
  A.handlers.notifyPreview = async () => {
    if (nBusy) return; nBusy = true; nPaint();
    try { const U = lastU || await univLoad(); lastU = U; nPrev = SM.myPlan(A.getState(), U.univ, { names: U.names, top: 30 }); } catch (e) { toast('계산하지 못했습니다: ' + (e.message || e), true); }
    nBusy = false; nPaint();
  };
  A.handlers.notifyCopyUid = () => { const sy = SM.sync && SM.sync.S, uid = sy && sy.user && sy.user.uid; if (uid && navigator.clipboard) navigator.clipboard.writeText(uid).then(() => toast('uid를 복사했습니다'), () => toast('복사하지 못했습니다', true)); };
  A.afterRender.settings = ((o) => function () { if (o) o(); if (document.getElementById('notifyCard') && !srvAt && SM.sync && SM.sync.S && SM.sync.S.user) readSrv().then(nPaint); })(A.afterRender.settings);

  const PA_NEW = ['seed-nw-lead', 'seed-nw-brk', 'seed-nw-dry', 'seed-nw-dip']; // v1.207 새 전략 중 주도주 4개(시장보다 더 번 몫이 큰 순). 수급 강도(nw-flow)는 시장보다 못해 v1.232에서 뺌
  const PA_MIX = ['seed-nw-dip', 'seed-nw-brk', 'seed-nw-lead', 'seed-k-ma60']; // v1.228 섞은 계좌 기본: 상승장 전략 3개 + 하락장에서도 사는 60일선 이격
  /* 살 금액: 자금 배분(추천 화면과 같은 규칙) / 예전 방식(전략에 적힌 금액 + 종목당 한도) */
  const paSizeIn = (el) => {
    if (!el || (el.dataset.input !== 'paSizeIn' && el.dataset.change !== 'paSizeIn')) return; const f = document.getElementById('mform'), pv = document.getElementById('paSizePv'); if (!f || !pv || !f.elements.slots) return;
    const on = f.elements.paSize.value === 'slots', cash = Number(String(f.elements.cash.value).replace(/,/g, '')) || 0, n = Number(f.elements.slots.value);
    f.elements.slots.closest('label').hidden = !on; f.elements.per.closest('label').hidden = on; pv.innerHTML = sizePv(on, cash, n);
  };
  const sizePv = (on, cash, n) => (on ? `${cash > 0 ? `처음에는 한 종목에 <b>${fmt(Math.floor(cash / n))}원</b>씩 최대 ${n}종목. 1주가 그보다 비싼 종목은 빠집니다. ` : ''}추가 매수가 있는 전략도 한 종목은 한 번만 삽니다.` : '전략에 적힌 금액으로 사고, 추가 매수도 합니다. 추천 화면의 자동 배분과는 다른 방식입니다.');
  /* 새 계좌 창: 전략마다 지금 살 수 있는지(시장 조건)와 최근 신호 수 */
  const gateOf = (cfg) => { const g = SM.marketGate(cfg); return !g ? { k: 'on' } : g.ok ? { k: g.part ? 'part' : 'on', g } : { k: 'wait', g }; };
  const gateChip = (x) => (x.k === 'wait' ? `<small class="chip warnc">⏸ 시장 조건 대기</small>${x.g.shut[0] ? ` <small class="muted">${ixNm(x.g.shut[0].idx)} ${x.g.shut[0].need > 0 ? '+' : '−'}${Math.max(0.1, Math.abs(x.g.shut[0].need)).toFixed(1)}% 필요</small>` : ''}` : `<small class="chip hit">${x.k === 'part' ? '일부 규칙만 매매함' : '지금 매매함'}</small>`);
  /* 신호 수는 기본 제공 설정 그대로인 전략만(설정을 고쳤으면 기록과 다른 전략) */
  const sigOf = (sv, rc) => { const id = String(sv.id).replace(/^seed-/, ''), e = rc && sv.id !== id && SM.EXAMPLES.find((x) => x.id === id); if (!e) return null; const v = (c) => { c = JSON.parse(JSON.stringify(c)); delete c.from; delete c.to; if (A.addTrendOk) A.addTrendOk(c); return SM.cfgVer(c); }; return v(e.mk()) === v(sv.cfg) ? rc.n[id] || 0 : null; };
  const pickSum = () => {
    const el = document.getElementById('paPickSum'); if (!el) return; const on = [...document.querySelectorAll('#mform [name=paSid]:checked')], w = on.filter((b) => b.dataset.g === 'wait').length;
    const mx = document.querySelector('#mform [name=paMode]:checked'), mix = !!(mx && mx.value !== 'each'), per = document.querySelector('#mform [name=paSize][value=per]'); if (per) { if (mix && per.checked) { document.querySelector('#mform [name=paSize][value=slots]').checked = true; paSizeIn(per); } per.disabled = mix; }
    if (mix && (on.length < 2 || on.length > SM.MIX_MAX)) { el.className = 'hint keep warn'; el.innerHTML = `한 계좌에 섞으려면 전략을 2~${SM.MIX_MAX}개 고르세요(지금 ${on.length}개).`; return; }
    if (mx && mx.value === 'bal' && !on.some((b) => { const s = (A.getState().strategies || []).find((x) => x.id === b.value); return s && SM.balGated(s.cfg); })) { el.className = 'hint keep warn'; el.innerHTML = '균형형에는 시장 조건이 있는 상승장 전략이 하나 이상 필요합니다.'; return; }
    el.className = 'hint keep' + (w && w === on.length ? ' warn' : ''); el.innerHTML = !on.length ? '전략을 하나 이상 고르세요.' : w === on.length ? `⏸ 고른 <b>${w}개 모두 시장 조건 대기</b>입니다. 지수가 회복할 때까지 매매 기록이 쌓이지 않습니다.` : w ? `고른 ${on.length}개 중 <b>${w}개는 시장 조건 대기</b>, ${on.length - w}개는 지금 매매합니다.` : `고른 ${on.length}개 모두 지금 매매합니다. 조건에 맞는 종목이 나온 날에만 삽니다.`;
  };
  A.changeHandlers.paPick = pickSum;
  A.inputHandlers.paSizeIn = paSizeIn; A.changeHandlers.paSizeIn = paSizeIn;
  A.handlers.paNewOpen = async (el) => {
    if (A.seedStrategies) A.seedStrategies(); // 기본 전략이 아직 안 깔린 새 기기에서도 고를 수 있게
    if (A.edgeLoad) await A.edgeLoad().catch(() => null);
    const S = A.getState(), list = accts(), room = SM.PA_MAX - list.length; if (room <= 0) return toast(`가상 계좌는 ${SM.PA_MAX}개까지입니다`, true);
    const svs = (S.strategies || []).filter((x) => x.cfg && x.folder !== SM.CAUTION_FOLDER), use = new Map();
    for (const st of S.stocks) for (const l of st.lots || []) { const m = SM.lotMain(l); if (m && m.id) use.set(m.id, (use.get(m.id) || 0) + 1); }
    const pk0 = (el && el.dataset && el.dataset.preset) || '', pk = pk0 === 'bal' ? 'mix' : pk0, preset = !!pk, PS = pk === 'mix' ? PA_MIX : pk === 'new' ? PA_NEW : [], pset = new Set(PS), core = new Set(SM.CORE_IDS.map((x) => 'seed-' + x)), fresh = new Set(PA_NEW), byUse = svs.slice().sort((a, b) => (use.get(b.id) || 0) - (use.get(a.id) || 0)), taken = new Set(list.map((a) => a.sid)), pre = new Set(preset ? PS.filter((id) => svs.some((x) => x.id === id) && (pk === 'mix' || !taken.has(id))).slice(0, pk === 'mix' ? SM.MIX_MAX : room) : A.edgeSort(byUse).filter((x) => !/\[시험\]/.test(x.name) || use.get(x.id)).sort((a, b) => (use.get(b.id) || 0) - (use.get(a.id) || 0)).slice(0, Math.min(2, room)).map((x) => x.id));
    if (!svs.length) return toast('저장된 전략이 없습니다', true);
    /* 순서: 미리 고른 것 → 등급 높은 순. 숨긴 전략은 아래에 접어 둠 */
    const sorted = A.edgeSort(svs).sort((a, b) => (preset ? pset.has(b.id) - pset.has(a.id) : 0) || pre.has(b.id) - pre.has(a.id)), hidS = (x) => A.isHiddenStrat && A.isHiddenStrat(x) && !pre.has(x.id) && !(preset && pset.has(x.id));
    const sd = await readSrv(), srvOk = !!(sd && RS() && Date.now() - Date.parse(sd.runAt || '') < 7 * 864e5); /* 서버 계산(텔레그램 알림 설정)이 최근에 돌았는지 */
    if (!kospi() && A.btMarketLoad) await A.btMarketLoad().catch(() => null);
    const sc = SM.data && SM.data.scorecard ? await SM.data.scorecard(false).catch(() => null) : null, rc = sc && sc.recent && sc.recent.n ? sc.recent : null, mk = !!kospi(), GT = new Map(svs.map((x) => [x.id, mk ? gateOf(x.cfg) : null]));
    const al = SM.allocOf(S), cash0 = al && al.pool > 0 ? al.pool : 10000000, sl0 = al ? al.slots : 20, slo = [...new Set([10, 15, 20, 30, sl0])].sort((x, y) => x - y);
    A.openModal(`<h3>자동 가상 계좌 만들기</h3>
      <p class="hint keep">고른 전략마다 계좌가 하나씩 생깁니다(지금 <b>${room}개</b> 더 만들 수 있음 · 전체 ${SM.PA_MAX}개까지). 넘게 고르면 위에서부터 ${room}개만 만들고 나머지는 알려 드립니다. 시작일 = 가장 최근 수집일 종가부터 신호를 봅니다. 시작하면 그때의 전략 설정이 고정됩니다.</p>
      ${pk0 === 'bal' ? '<p class="hint keep warn">과거 9년 계산(종목 절반을 무작위로 뽑은 중간값): 균형형 연 33% · 최대 낙폭 31%, 섞은 계좌 연 43% · 42%. 살아남은 종목으로만 계산해 실제는 더 나쁠 수 있고, 시장 조건의 효과는 주로 2023년 이후에 나왔습니다. 검증용으로만 쓰세요.</p>' : pk === 'mix' ? '<p class="hint keep warn">과거 9년 계산에서 수익은 가장 높았지만 최대 낙폭이 40% 안팎이었습니다. 살아남은 종목으로만 계산한 값이라 실제는 더 나쁠 수 있습니다. 검증용으로만 쓰세요.</p>' : ''}${pk === 'new' ? '<p class="hint keep">새 전략은 코스피가 120일선(1년 강한 종목·급한 눌림은 200일선) 위일 때만 삽니다. 그 아래인 동안은 계좌를 만들어도 매매 없이 기다립니다. 1,000만 원을 20칸으로 나누면 한 종목에 약 50만 원으로, 시험한 조건과 비슷합니다.</p>' : ''}
      ${mk ? `<p class="hint keep">시장 조건은 ${md(kospi().d[kospi().d.length - 1])} 종가 기준입니다${rc ? `. ‘신호’는 최근 ${rc.days}거래일에 나온 매수 신호 수입니다` : ''}.${A.qtip('<b>지금 매매함</b>: 코스피·코스닥 때문에 막히지 않은 전략입니다. 좋은 전략이라는 뜻이 아닙니다.<br><b>일부 규칙만 매매함</b>: 기본 매수 규칙은 시장 조건에 막혔지만, 시장 조건이 없는 추가 규칙은 움직입니다.<br><b>시장 조건 대기</b>: 지수가 기준선을 넘을 때까지 사지 않습니다.<br><b>신호</b>: 넓은 종목 약 350개에서 나온 매수 신호입니다. 같은 종목은 10일 안에 한 번만 셉니다. 실제로는 빈 칸만큼만 사므로 매수는 더 적습니다. 설정을 고친 전략에는 나오지 않습니다.', '', '시장 조건과 신호 설명')}</p>` : '<p class="hint keep">지수 자료를 읽지 못해 시장 조건을 표시하지 못했습니다.</p>'}
      <div class="stratlist palist">${[sorted.filter((x) => !hidS(x)), sorted.filter(hidS)].map((L, hi) => (hi && L.length ? `<details class="pahid"><summary>숨긴 전략 ${L.length}개 <small class="muted">시장보다 못하거나 다른 전략과 거의 같음</small></summary>` : '') + L.map((x) => `<label class="chk"><input type="checkbox" name="paSid" value="${esc(x.id)}" data-change="paPick" data-g="${GT.get(x.id) ? GT.get(x.id).k : ''}" ${pre.has(x.id) && (pk === 'mix' || !taken.has(x.id)) ? 'checked' : ''}> <span>${esc(shortNm(x.name))}${core.has(x.id) ? ' <small class="chip neu">핵심 전략</small>' : fresh.has(x.id) ? ' <small class="chip neu">새 전략</small>' : ''}${use.get(x.id) ? ` <small class="muted">내 매수 ${use.get(x.id)}건</small>` : ''}${taken.has(x.id) ? ` <small class="chip warnc">이미 계좌 ${list.filter((a) => a.sid === x.id).length}개</small>` : ''}${A.edgeMark ? A.edgeMark(x.id, true) : ''}${(() => { const g = GT.get(x.id), n = sigOf(x, rc); return g ? `<br>${gateChip(g)}${n == null ? '' : `<small class="muted"> · 신호 ${n}건</small>`}` : ''; })()}</span></label>`).join('') + (hi && L.length ? '</details>' : '')).join('')}</div>
      ${mk ? '<p class="hint keep" id="paPickSum"></p>' : ''}
      <div class="pauniv"><b>계좌 나누기</b>
        <label class="chk"><input type="radio" name="paMode" value="each" data-change="paPick" ${pk === 'mix' ? '' : 'checked'}> <span>전략마다 계좌 하나씩<br><small class="muted">어느 전략이 좋은지 비교할 때.</small></span></label>
        <label class="chk"><input type="radio" name="paMode" value="mix" data-change="paPick" ${pk0 === 'mix' ? 'checked' : ''}> <span>한 계좌에 섞기(2~${SM.MIX_MAX}개)<br><small class="muted">고른 전략이 같은 자금과 칸을 나눠 씁니다. 한 전략이 쉬는 동안 다른 전략이 돈을 씁니다. 전략별 성적은 계좌 안에 따로 나옵니다.</small></span></label>
        <label class="chk"><input type="radio" name="paMode" value="bal" data-change="paPick" ${pk0 === 'bal' ? 'checked' : ''}> <span>균형형으로 섞기 <small class="chip neu">손실 줄이기</small><br><small class="muted">섞기와 같지만, 코스피·코스닥이 둘 다 120일 평균 위일 때만 상승장 전략을 새로 사고, 하락장에서도 사는 전략은 전체 칸의 30%까지만 씁니다.</small></span></label></div>
      <div class="pauniv"><b>대상 종목</b>
        <label class="chk"><input type="radio" name="paWide" value="1" ${srvOk ? 'checked' : 'disabled'}> <span>넓은 종목 약 350개 <small class="chip neu">권장</small><br><small class="muted">${srvOk ? '매매가 많아 검증이 빠르고, 직접 고른 종목 덕을 본 결과를 걸러 냅니다. 저녁 수집 뒤 서버가 계산합니다.' : '서버 계산이 최근 7일 안에 돌지 않아 고를 수 없습니다(로그인·설정 › 자동 수집의 신호 알림 확인).'}</small></span></label>
        <label class="chk"><input type="radio" name="paWide" value="0" ${srvOk ? '' : 'checked'}> <span>자동 수집 종목만<br><small class="muted">내가 고른 종목으로만 매매합니다. 이 기기에서도 바로 계산합니다.</small></span></label></div>
      <div class="pauniv"><b>한 종목에 살 금액</b>
        <label class="chk"><input type="radio" name="paSize" value="slots" checked data-change="paSizeIn"> <span>자금 자동 배분 <small class="chip neu">권장</small><br><small class="muted">총 자산을 같은 크기의 칸으로 나눕니다. 추천 화면의 ‘살 금액 자동으로 정하기’와 같은 규칙입니다.${al ? ' 지금 쓰는 금액과 칸 수를 채워 뒀습니다.' : ''}</small></span></label>
        <label class="chk"><input type="radio" name="paSize" value="per" data-change="paSizeIn"> <span>전략에 적힌 금액<br><small class="muted">이전에 만든 계좌와 같은 방식입니다.</small></span></label></div>
      <p class="hint keep">살 돈이 모자란 날은 정해진 추첨 순서로 삽니다(목록 순서나 종목 크기에 치우치지 않고, 다시 계산해도 같음).</p>
      <div class="grid2"><label>시작 자금(원)<input name="cash" value="${fmt(cash0)}" inputmode="numeric" data-input="paSizeIn"></label><label>몇 칸으로 나눌까요<select class="inp" name="slots" data-change="paSizeIn">${slo.map((n) => `<option value="${n}" ${n === sl0 ? 'selected' : ''}>${n}칸${n === 20 ? ' (추천)' : ''}</option>`).join('')}</select></label><label hidden>종목당 한도(원)<input name="per" value="2,000,000" inputmode="numeric"></label><label>슬리피지(%) <small class="muted">신호 기록의 실제 체결 차이로 조정</small><input name="slip" value="0.2" inputmode="decimal"></label></div>
      <p class="allocpv" id="paSizePv">${sizePv(true, cash0, sl0)}</p>
      <div class="btns"><button class="btn primary" type="submit">시작</button><button class="btn" type="button" data-act="closeModal">취소</button></div>`, async (fd) => {
      const all = fd.getAll('paSid').map(String), nn = (k, d) => { const v = Number(String(fd.get(k) || '').replace(/,/g, '')); return Number.isFinite(v) && v >= 0 ? v : d; };
      if (!all.length) return toast('전략을 하나 이상 고르세요', true);
      const wide = fd.get('paWide') === '1' && srvOk, cash = nn('cash', 10000000), per = nn('per', 2000000), slip = Math.min(5, nn('slip', 0.2)), slots = fd.get('paSize') === 'slots' ? nn('slots', 20) : 0; if (!(cash > 0)) return toast('시작 자금을 입력하세요', true);
      const bal = fd.get('paMode') === 'bal', mixOn = bal || fd.get('paMode') === 'mix', mixOf = (S0) => all.map((id) => (S0.strategies || []).find((x) => x.id === id)).filter((x) => x && x.cfg).map((x) => ({ sid: x.id, name: x.name, cfg: x.cfg })).sort((x, y) => (PA_MIX.indexOf(x.sid) + 99) % 99 - (PA_MIX.indexOf(y.sid) + 99) % 99); /* 같은 날 같은 종목이면 앞 전략으로 삼: 기본 조합은 시험한 순서대로 */
      if (mixOn) {
        if (all.length < 2 || all.length > SM.MIX_MAX) return toast(`한 계좌에 섞으려면 전략을 2~${SM.MIX_MAX}개 고르세요`, true); if (!slots) return toast('섞은 계좌는 자금 자동 배분으로만 만들 수 있습니다', true);
        const t = SM.paNew({ mix: mixOf(A.getState()), bal, start: '2026-01-01', cash, slots, slip, wide }); if (bal && !t.bal) return toast('균형형에는 시장 조건이 있는 상승장 전략이 하나 이상 필요합니다', true); if (accts().some((a) => a.sid === t.sid && a.ver === t.ver && !!a.wide === wide) && !confirm('같은 전략을 섞은 계좌가 이미 있습니다.\n시작일이나 자금만 다르면 거의 같은 결과가 나옵니다. 그래도 만들까요?')) return;
      } else
      { /* 중복 경고: 같은 전략(설정이 그대로)인 계좌가 이미 있으면 확인. 자금·한도까지 같으면 결과가 똑같음 */
        const S1 = A.getState(), cur = accts(), same = [], twin = [];
        for (const id of all) { const sv = (S1.strategies || []).find((x) => x.id === id); if (!sv || !sv.cfg) continue; const c = JSON.parse(JSON.stringify(sv.cfg)); delete c.from; delete c.to; const ver = SM.cfgVer ? SM.cfgVer(c) : ''; const hit = cur.filter((a) => a.sid === id && (a.ver || '') === ver && !!a.wide === wide && (a.rule || 1) >= 2 && !a.slots === !slots); /* 살 금액 정하는 방식이 다르면 비교할 가치가 있어 경고하지 않음 */ if (!hit.length) continue; (hit.some((a) => a.cash0 === cash && (slots ? a.slots === slots : a.per === per) && a.slip === slip) ? twin : same).push(shortNm(sv.name)); }
        if ((twin.length || same.length) && !confirm('같은 전략의 가상 계좌가 이미 있습니다.\n' + (twin.length ? `\n· 자금·${slots ? '칸 수' : '한도'}·슬리피지까지 같음(시작일만 다름 — 거의 같은 결과): ` + twin.join(', ') : '') + (same.length ? `\n· 전략 설정이 같음(자금·${slots ? '칸 수' : '한도'}만 다름): ` + same.join(', ') : '') + '\n\n같은 전략을 두 번 돌리면 비교 정보가 거의 늘지 않고 ' + SM.PA_MAX + '칸 중 자리만 차지합니다. 그래도 만들까요?')) return;
      }
      A.closeModal(); toast('시작일을 정하는 중…');
      const U = await univLoad().catch(() => null), start = U && SM.paSettled(U.univ, U.at); if (!start) return toast('자동 수집 데이터를 읽지 못해 시작하지 못했습니다', true);
      const S2 = A.getState(), list2 = accts(), made = [];
      const lost = [];
      if (mixOn) { const mix = mixOf(S2); if (mix.length < 2) return toast('고른 전략을 찾지 못했습니다', true); if (SM.cfgVerKeep) for (const m of mix) SM.cfgVerKeep(S2, m.cfg); const a = SM.paNew({ mix, bal, name: `${bal ? '균형형' : '섞은'} 계좌 · 전략 ${mix.length}개`, start, cash, slots, slip, wide }); list2.push(a); made.push(a.id); }
      else for (const id of all) { const sv = (S2.strategies || []).find((x) => x.id === id); if (!sv || !sv.cfg) continue; if (list2.length >= SM.PA_MAX) { lost.push(id); continue; } if (SM.cfgVerKeep) SM.cfgVerKeep(S2, sv.cfg); const a = SM.paNew({ sid: sv.id, name: sv.name, cfg: sv.cfg, start, cash, per, slots, slip, wide }); list2.push(a); made.push(a.id); }
      lastU = U; pSave(made); A.save(); A.render();
      const dn = lost.map((id) => { const sv = (S2.strategies || []).find((x) => x.id === id); return sv ? shortNm(sv.name) : ''; }).filter(Boolean);
      toast(`가상 계좌 ${made.length}개를 시작했습니다(${start} 종가부터${wide ? ' · 다음 자료 수집 뒤 서버가 처리' : ''})` + (dn.length ? ` · 자리가 없어 못 만든 전략 ${dn.length}개: ${dn.join(', ')}` : ''), dn.length > 0); A.paRun();
    });
    pickSum();
  };
  /* 백업에서 되살리기. 지운 표시(del)가 다른 기기에도 퍼져 있으므로, 지웠던 계좌와 되돌리는 계좌는 새 번호로 넣음. over = 지금 있는 계좌도 그 상태로 바꿈 */
  A.paRestore = (list, over) => {
    const cur = accts(), ch = []; let full = 0;
    for (const x of list || []) {
      const a = norm1(JSON.parse(JSON.stringify(x))); if (!a) continue; const i = cur.findIndex((y) => y.id === a.id); if (i >= 0 && !over) continue; if (i < 0 && cur.length >= SM.PA_MAX) { full++; continue; }
      const old = a.id; if (i >= 0 || P.del[old]) a.id = 'pa' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      if (i >= 0) { cur.splice(i, 1, a); P.del[old] = Date.now(); P.dirty.delete(old); lsDel(AK(old)); delete cmp[old]; } else cur.push(a); ch.push(a.id);
    }
    if (ch.length) { pSave(ch); paint(); } return { add: ch.length, full };
  };
  A.handlers.paDel = (el) => {
    const list = accts(), k = list.findIndex((a) => a.id === el.dataset.id); if (k < 0) return;
    if (!confirm(`‘${shortNm(list[k].name)}’ 가상 계좌와 기록을 삭제할까요? 자동 백업이 없으면 되돌릴 수 없습니다.`)) return;
    const id = list[k].id; list.splice(k, 1); delete cmp[id]; P.del[id] = Date.now(); P.dirty.delete(id); lsDel(AK(id)); pSave([]); paint();
  };
  A.handlers.paCompare = async (el) => {
    const a = accts().find((x) => x.id === el.dataset.id); if (!a) return; el.disabled = true; el.textContent = '계산 중…';
    try {
      const U = lastU || await univLoad(), S = A.getState(), items = [];
      for (const [code, data] of U.univ) { items.push(...SM.paBtItems(a, code, data, U.names.get(code), S.settings)); await new Promise((r) => setTimeout(r, 0)); }
      const ret = SM.paBtSum(a, items, S.settings); cmp[a.id] = { ret, at: Date.now() };
      if (ret != null) { const bt = { ret, last: a.last || '', at: Date.now() }, a2 = accts().find((x) => x.id === a.id); if (a2) { a2.bt = bt; pSave([a2.id]); } } /* 비교하는 동안 서버 기록과 합쳐져 계좌 객체가 바뀌었을 수 있어 다시 찾음 */ /* 실전 전환 점검표가 다시 열어도 쓰도록 저장 */
    } catch (e) { toast('비교하지 못했습니다: ' + (e.message || e), true); }
    paint();
  };
})();
