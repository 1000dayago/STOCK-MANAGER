/* ui-review.js - 손익 › 전략의 ‘청산 분석’ 카드. 계산은 review.js(SM.rv…), 여기서는 그리기와 일봉 읽기만 */
(function () {
  'use strict';
  const A = SM.app, H = A.handlers;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const won = (v) => (v == null ? '-' : Math.round(v).toLocaleString('ko-KR') + '원');
  const sw = (v) => (v > 0 ? '+' : '') + won(v);
  const man = (v) => { const a = Math.abs(v), s = v < 0 ? '-' : ''; return a >= 1e8 ? `${s}${(a / 1e8).toFixed(1)}억` : a >= 1e4 ? `${s}${Math.round(a / 1e4).toLocaleString('ko-KR')}만` : `${s}${Math.round(a).toLocaleString('ko-KR')}`; };
  const pc = (v, d = 1) => (v == null || !isFinite(v) ? '-' : (v > 0 ? '+' : '') + (v * 100).toFixed(d) + '%');
  const cl = (v) => (v > 0 ? 'gain' : v < 0 ? 'loss' : '');
  const fd = (d) => String(d || '').slice(2).replace(/-/g, '.');
  const nick = (n) => String(n || '').replace(/ : .*$/, '').replace(/^예시 · /, '').split(' → ')[0].split(' — ')[0].replace(/\s*\(.*$/, '').trim(); /* 짧은 이름(칸이 좁으면 CSS가 …로 줄임) */
  const rv = (A.rv = { src: '', per: 'all', sid: '*', more: 0 }), causeOf = new Map(); let seq = 0;
  const keyOf = (t) => [t.code, t.no, t.buy, t.sell, t.sid, Math.round(t.pnl)].join('|');

  const real = () => SM.rvReal(A.getState()), paper = () => SM.rvPaper(A.paAccts ? A.paAccts() : [], A.paDupKey);
  const fromOf = () => { const n = new Date(), z = (x) => String(x).padStart(2, '0'); if (rv.per === 'y') return `${n.getFullYear()}-01-01`; if (rv.per === 'm3') { const d = new Date(n.getFullYear(), n.getMonth() - 3, n.getDate()); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; } return ''; };
  function pick() {
    const R = real(), P = paper(), src = rv.src || (R.trades.length || !P.trades.length ? 'real' : 'paper'), D0 = src === 'real' ? R : P, f = fromOf();
    return { src, nR: R.trades.length, nP: P.trades.length, trades: D0.trades.filter((t) => t.sell >= f), sales: D0.sales.filter((s) => s.d >= f) };
  }
  const chips = (act, cur, list) => list.map(([v, t]) => `<button type="button" class="chip ${cur === v ? 'on' : 'off'}" aria-pressed="${cur === v}" data-act="${act}" data-v="${esc(v)}">${t}</button>`).join('');

  /* ---- 누적 실현손익 선 ---- */
  let W = 340, HH = 170, cur = null; const PL = 52, PR = 12, PT = 12, PB = 22;
  function nice(lo, hi) { const r = hi - lo || 1, p = Math.pow(10, Math.floor(Math.log10(r / 3))), s = [1, 2, 5, 10].map((k) => k * p).find((x) => r / x <= 4) || p * 10, out = []; for (let v = Math.ceil(lo / s) * s; v <= hi + 1e-9; v += s) out.push(Math.abs(v) < s / 1e6 ? 0 : v); return out; }
  function curveSvg(C) {
    if (C.length < 2) return '<p class="muted rvempty">매도한 날이 이틀 이상 쌓이면 누적 손익 선이 나옵니다.</p>';
    const el0 = document.getElementById('rvCard'); W = Math.max(280, (el0 ? el0.clientWidth : 360) - 24); HH = W > 700 ? 230 : 170; /* 글자가 커지거나 작아지지 않게 실제 너비로 그림 */
    const lo = Math.min(0, ...C.map((x) => x.cum)), hi = Math.max(0, ...C.map((x) => x.cum)), t0 = Date.parse(C[0].d), t1 = Date.parse(C[C.length - 1].d);
    const sx = (d) => PL + ((Date.parse(d) - t0) / (t1 - t0 || 1)) * (W - PL - PR), sy = (v) => PT + ((hi - v) / (hi - lo || 1)) * (HH - PT - PB);
    let p = ''; C.forEach((x, i) => { p += i ? `H${sx(x.d).toFixed(1)}V${sy(x.cum).toFixed(1)}` : `M${sx(x.d).toFixed(1)},${sy(x.cum).toFixed(1)}`; });
    const e = C[C.length - 1]; cur = { C, sx, sy };
    return `<div class="rvcurve" id="rvCurve"><svg width="${W}" height="${HH}" viewBox="0 0 ${W} ${HH}" role="img" aria-label="누적 실현손익: ${esc(C[0].d)}부터 ${esc(e.d)}까지 ${esc(sw(e.cum))}">
      ${nice(lo, hi).map((v) => `<line class="g${v === 0 ? ' z' : ''}" x1="${PL}" x2="${W - PR}" y1="${sy(v).toFixed(1)}" y2="${sy(v).toFixed(1)}"/><text class="ax" x="${PL - 6}" y="${(sy(v) + 4).toFixed(1)}" text-anchor="end">${man(v)}</text>`).join('')}
      <text class="ax" x="${PL}" y="${HH - 5}">${fd(C[0].d)}</text><text class="ax" x="${W - PR}" y="${HH - 5}" text-anchor="end">${fd(e.d)}</text>
      <path class="ln" d="${p}"/><circle class="dot" cx="${sx(e.d).toFixed(1)}" cy="${sy(e.cum).toFixed(1)}" r="4.5"/><line class="cross" y1="${PT}" y2="${HH - PB}" x1="-9" x2="-9"/></svg><div class="rvtip" hidden></div></div>`;
  }
  function bindCurve() {
    const el = document.getElementById('rvCurve'); if (!el || !cur) return; const svg = el.querySelector('svg'), tip = el.querySelector('.rvtip'), cr = el.querySelector('.cross');
    const mv = (ev) => { const b = svg.getBoundingClientRect(), x = ((ev.clientX - b.left) / b.width) * W; let k = 0, bd = 1e9; cur.C.forEach((c, i) => { const q = Math.abs(cur.sx(c.d) - x); if (q < bd) { bd = q; k = i; } });
      const c = cur.C[k], px = cur.sx(c.d); cr.setAttribute('x1', px); cr.setAttribute('x2', px); tip.hidden = false; tip.innerHTML = `<b>${fd(c.d)}</b> 누적 ${sw(c.cum)}<br><small>그날 ${sw(c.v)}</small>`; const w = tip.offsetWidth, lx = (px / W) * b.width; tip.style.left = Math.max(0, Math.min(b.width - w, lx - w / 2)) + 'px'; };
    const out = () => { tip.hidden = true; cr.setAttribute('x1', -9); cr.setAttribute('x2', -9); };
    svg.addEventListener('pointermove', mv); svg.addEventListener('pointerdown', mv); svg.addEventListener('pointerleave', out);
  }

  /* ---- 전략별 막대: 왼쪽 잃은 돈 · 오른쪽 번 돈 ---- */
  const LV = { few: (n) => `<span class="chip off" title="${SM.RV_FEW}건 미만은 운일 수 있어 순위를 매기지 않습니다">자료 부족 ${n}/${SM.RV_FEW}건</span>`, some: (n) => `<span class="chip neu">조금 쌓임 ${n}건</span>`, ok: (n) => `<span class="chip up2">참고 가능 ${n}건</span>` };
  function stratBars(rows) {
    const mx = Math.max(1, ...rows.map((r) => Math.max(r.gain, r.loss)));
    return `<div class="rvleg" aria-hidden="true"><span><i class="l"></i>잃은 돈</span><span><i class="g"></i>번 돈</span></div><div class="rvrows">${rows.map((r) => `<button type="button" class="rvrow${rv.sid === r.sid ? ' on' : ''}" data-act="rvStrat" data-v="${esc(r.sid)}" aria-pressed="${rv.sid === r.sid}" title="${esc(r.name)} · 번 돈 ${won(r.gain)} · 잃은 돈 ${won(r.loss)}">
      <span class="rvn">${r.rank ? `<b class="rk">${r.rank}위</b>` : ''}<b class="nm">${esc(r.sid ? nick(r.name) : '전략 미기록')}</b><span class="net ${cl(r.pnl)}">${sw(r.pnl)}</span></span>
      <span class="rvb"><span class="hl"><i style="width:${(r.loss / mx * 100).toFixed(1)}%"></i></span><span class="hr"><i style="width:${(r.gain / mx * 100).toFixed(1)}%"></i></span></span>
      <span class="rvm">${LV[r.level](r.n)}<span>승률 <b>${Math.round(r.winRate * 100)}%</b></span><span>건당 <b>${pc(r.avgRet)}</b></span><span>손익비 <b>${r.pf == null ? '-' : r.pf === Infinity ? '손해 없음' : r.pf.toFixed(2)}</b></span></span></button>`).join('')}</div>`;
  }

  /* ---- 손해 복기 ---- */
  function lossHtml(list) {
    const L = list.filter((t) => t.pnl < 0).sort((a, b) => a.pnl - b.pnl); if (!L.length) return '<p class="muted">손해로 끝난 매매가 없습니다.</p>';
    const wait = L.some((t) => !causeOf.has(keyOf(t))), m = new Map(L.map((t) => [t, causeOf.get(keyOf(t))]).filter((x) => x[1])), S = SM.rvCauseSum(L, m);
    const why = new Map(); for (const t of L) { const k = t.why || '사유 미기록'; const g = why.get(k) || { n: 0, s: 0 }; g.n++; g.s -= t.pnl; why.set(k, g); }
    let h = `<div class="rvsum"><b class="loss">${won(-S.total)}</b> <span class="muted">손해 ${L.length}건 · 평균 ${won(-S.total / L.length)}</span></div>`;
    if (wait) h += '<p class="muted" id="rvWait">일봉을 읽어 원인을 나누는 중…</p>';
    else {
      const K = S.rows.filter((r) => r.k !== 'none'), top = K.slice().sort((a, b) => b.sum - a.sum)[0], mx = Math.max(...S.rows.map((r) => r.sum), 1);
      h += `<div class="rvcause">${S.rows.map((r) => `<div class="rvc" title="${esc(r.tip)}"><span class="cn">${r.name} <small class="muted">${r.n}건</small></span><span class="cb"><i style="width:${(r.sum / mx * 100).toFixed(1)}%"></i></span><span class="cv">${Math.round(r.share * 100)}%</span></div>`).join('')}</div>`;
      const say = []; if (top) say.push({ fast: `손해의 ${Math.round(top.share * 100)}%가 <b>사자마자 떨어진 매매</b>입니다. 과거 시험에서 이 손해를 뚜렷하게 줄인 것은 <b>시장이 약할 때 사지 않기</b>였고, 손절 폭을 바꾸는 것은 효과가 작았습니다.`, mid: `손해의 ${Math.round(top.share * 100)}%가 <b>조금 올랐다가 내려온 매매</b>입니다. 흔한 모양이라 이것만으로 매도 규칙을 바꾸지는 마세요.`, give: `손해의 ${Math.round(top.share * 100)}%가 <b>10% 넘게 벌다 돌려준 매매</b>입니다. 전략의 매도 신호를 제때 따랐는지 확인해 보세요.` }[top.k]);
      if (S.mkt) say.push(`${L.length}건 중 ${S.mkt}건은 들고 있는 동안 <b>시장(코스피)도 3% 넘게 떨어졌습니다</b>.`);
      if (S.rebound) say.push(`${S.rebound}건은 판 뒤 20거래일 안에 10% 넘게 다시 올랐습니다. 손절이 틀렸다는 뜻은 아니며, 더 떨어진 종목과 함께 보세요.`);
      if (L.length < 10) say.push('손해 건수가 적어 아직은 경향으로 보기 어렵습니다.');
      h += `<ul class="rvsay">${say.map((x) => `<li>${x}</li>`).join('')}</ul>`;
    }
    h += `<details class="perfbox"><summary>매도 사유별 손해</summary><div class="rvcause">${[...why].sort((a, b) => b[1].s - a[1].s).slice(0, 8).map(([k, g]) => `<div class="rvc"><span class="cn">${esc(k)} <small class="muted">${g.n}건</small></span><span class="cb"><i style="width:${(g.s / Math.max(...[...why.values()].map((x) => x.s)) * 100).toFixed(1)}%"></i></span><span class="cv">${Math.round(g.s / S.total * 100)}%</span></div>`).join('')}</div></details>`;
    const N = 5 + rv.more * 10, nm = new Map(SM.RV_CAUSES.map((x) => [x[0], x[1]]));
    h += `<h4>손해 큰 매매 <small class="muted">${Math.min(N, L.length)} / ${L.length}건</small></h4><div class="slist">${L.slice(0, N).map((t) => { const c = m.get(t); return `<div class="sitem rvloss"><div class="s1"><b>${esc(t.name)}${t.no ? ` <small class="muted">${t.no}번</small>` : ''}</b><span class="amt downc">${won(t.pnl)} <small>${pc(t.ret)}</small></span></div>
      <div class="s3">${fd(t.buy)} → ${fd(t.sell)} · ${t.days == null ? '-' : t.days}일 · ${esc(t.sid ? nick(t.strat) : '전략 미기록')}${t.why ? ` · ${esc(t.why)}` : ''}</div>
      ${c && c.k !== 'none' ? `<div class="s2"><span class="chip neu">${nm.get(c.k)}</span><span class="chip off">최고 ${pc(c.peak)}</span>${c.mkt != null ? `<span class="chip off">같은 기간 코스피 ${pc(c.mkt)}</span>` : ''}${c.after != null ? `<span class="chip off">판 뒤 ${c.aft}거래일 ${pc(c.after)}</span>` : ''}</div>` : ''}</div>`; }).join('')}</div>${L.length > N ? '<button type="button" class="btn sm" data-act="rvMore">10건 더 보기</button>' : ''}`;
    return h;
  }
  async function fillCauses(list, my) {
    const L = list.filter((t) => t.pnl < 0 && !causeOf.has(keyOf(t))); if (!L.length) return;
    try { await A.btMarketLoad(); } catch (e) { /* 지수가 없으면 시장 비교만 빠짐 */ }
    const by = new Map(); for (const t of L) { const k = t.stId || t.code; if (!by.has(k)) by.set(k, []); by.get(k).push(t); }
    const st = A.getState().stocks;
    for (const l of by.values()) {
      const t = l[0]; let ds = null; try { ds = await A.stockDataset(st.find((x) => x.id === t.stId) || { id: 'rv', code: t.code, name: t.name, market: 'KR' }); } catch (e) { ds = null; }
      for (const x of l) causeOf.set(keyOf(x), SM.rvCause(x, ds && ds.data, x.market === 'US' ? null : SM.market && SM.market.KOSPI));
      if (my !== seq) return;
    }
    if (my === seq) paint();
  }

  const listOf = (T) => (rv.sid === '*' ? T : T.filter((t) => t.sid === rv.sid));
  function body() {
    const P = pick(), rows = SM.rvByStrat(P.trades); if (rv.sid !== '*' && !rows.some((r) => r.sid === rv.sid)) rv.sid = '*';
    const T = listOf(P.trades), a = SM.rvAgg(T); cur = null;
    let h = `<h2>청산 분석 ${A.help('【한 건 세는 법】\n내 매매는 매수 순번 하나를 다 팔았을 때, 가상 계좌는 한 종목을 처음 사서 다 팔았을 때를 1건으로 셉니다. 나눠 판 것을 여러 건으로 세면 승률이 부풀기 때문입니다.\n\n【순위】\n건당 평균 수익률 순입니다. 승률 순으로 하지 않는 이유는, 과거 매매 약 21만 건으로 시험했을 때 승률이 높던 전략이 다음 석 달에는 오히려 못했기 때문입니다(자주 조금 이기고 가끔 크게 잃는 전략이 위로 올라옴).\n30건 미만은 순위를 매기지 않습니다. 10건씩만 보면 나쁜 전략이 앞서 보일 확률이 약 40%입니다.\n\n순위는 보여 주기만 하고 전략을 자동으로 켜거나 끄지 않습니다.\n\n【손해 원인】\n들고 있는 동안 종가 기준으로 가장 많이 올랐던 폭으로 나눕니다.\n\n내 매매와 가상 계좌는 섞지 않습니다.')}</h2>
      <div class="rvctl"><div class="chips" role="group" aria-label="기록 종류">${chips('rvSrc', P.src, [['real', `내 매매 <small>${P.nR}</small>`], ['paper', `가상 계좌 <small>${P.nP}</small>`]])}</div><div class="chips" role="group" aria-label="기간">${chips('rvPer', rv.per, [['all', '전체'], ['y', '올해'], ['m3', '최근 3개월']])}</div></div>`;
    if (!P.trades.length) return h + `<p class="muted rvempty">${P.src === 'real' ? '다 팔고 끝난 매매가 아직 없습니다. 매도를 기록하면 여기서 전략별로 정리합니다.' : '가상 계좌에서 끝난 매매가 아직 없습니다. 사고 다 판 종목이 생기면 채워집니다.'}</p>`;
    h += `<div class="cards small rvcards"><div class="stat"><span>끝난 매매</span><b>${a.n}건</b><small>평균 ${Math.round(a.avgDays)}일 보유</small></div><div class="stat"><span>승률</span><b>${Math.round(a.winRate * 100)}%</b><small>이익 ${a.wins} · 손해 ${a.n - a.wins}</small></div><div class="stat"><span>건당 평균</span><b class="${cl(a.avgRet)}">${pc(a.avgRet)}</b><small>${sw(a.avgPnl)}</small></div><div class="stat"><span>벌 때 / 잃을 때</span><b>${man(a.avgWin)} / ${man(a.avgLoss)}</b><small>손익비 ${a.pf == null ? '-' : a.pf === Infinity ? '손해 없음' : a.pf.toFixed(2)}</small></div></div>`;
    if (rv.sid !== '*') h += `<p class="rvfil"><span class="chip on">${esc(nick((rows.find((r) => r.sid === rv.sid) || {}).name || ''))}</span> 만 보는 중 <button type="button" class="btn sm" data-act="rvStrat" data-v="*">전체 보기</button></p>`;
    const C = SM.rvCurve(rv.sid === '*' ? P.sales : T.map((t) => ({ d: t.sell, pnl: t.pnl })));
    h += `<h3 class="rvh">누적 실현손익</h3>${curveSvg(C)}<h3 class="rvh">전략별 번 돈 · 잃은 돈 <small class="muted">누르면 그 전략만</small></h3>${stratBars(rows)}${rows.every((r) => !r.rank) ? `<p class="hint keep">순위는 ${SM.RV_FEW}건 넘게 쌓인 전략이 두 개 이상일 때부터 매깁니다.</p>` : ''}<h3 class="rvh">손해 복기</h3>${lossHtml(T)}`;
    return h;
  }
  function paint() { const el = document.getElementById('rvCard'); if (!el) return; el.innerHTML = body(); bindCurve(); if (A.uiPolish) A.uiPolish(el); }
  function go() { paint(); const el = document.getElementById('rvCard'); if (el) fillCauses(listOf(pick().trades), ++seq); }
  A.reviewHtml = () => '<section class="card rvcard" id="rvCard" data-tone="indigo"></section>';
  A.reviewGo = go;
  H.rvSrc = (el) => { rv.src = el.dataset.v; rv.sid = '*'; rv.more = 0; go(); };
  H.rvPer = (el) => { rv.per = el.dataset.v; rv.more = 0; go(); };
  H.rvStrat = (el) => { rv.sid = rv.sid === el.dataset.v ? '*' : el.dataset.v; rv.more = 0; go(); };
  H.rvMore = () => { rv.more++; paint(); };
  H.goReview = () => { rv.src = 'real'; rv.sid = '*'; A.pnlGo('strat'); };
})();
