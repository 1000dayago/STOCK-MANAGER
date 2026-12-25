/* ui-backup.js - 자동 백업 목록·되돌리기 화면. 백업은 서버(tools/backup.js)가 만들고, 앱은 users/{uid}/backup 을 읽음.
   앱이 쓰는 것은 되돌리기 직전 상태(backup/pre, backup/pre_<번호>)뿐 */
(function () {
  'use strict';
  const SM = window.SM, A = SM.app, { esc, toast } = A;
  const K = 'stockmgr.autoBk', LATE = 5, PART = 900000;
  const B = { ix: null, pre: null, st: '', busy: false }, me = () => { const s = SM.sync && SM.sync.S; return s && s.user && SM.sync.readBk ? SM.sync : null; };
  const dt = (t) => new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const sumTxt = (s) => `종목 ${s.st} · 매수 ${s.lots} · 매도 ${s.sales} · 전략 ${s.strat} · 가상 계좌 ${s.pa}${s.notes ? ` · 매매 사유 ${s.notes}` : ''}`;
  const bytes = async (stream) => new Uint8Array(await new Response(stream).arrayBuffer());
  async function unpack(parts) { const s = atob(parts.join('')), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return JSON.parse(new TextDecoder().decode(await bytes(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))))); }
  async function pack(o) { const u = await bytes(new Blob([JSON.stringify(o)]).stream().pipeThrough(new CompressionStream('gzip'))); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); const z = btoa(s), out = []; for (let i = 0; i < z.length; i += PART) out.push(z.slice(i, i + PART)); return out; }
  A.bkPack = pack; A.bkUnpack = unpack; /* 시험용 */
  async function load() {
    const sy = me(); if (!sy) return; B.st = 'load'; paint();
    try { const [ix, pre] = await Promise.all([sy.readBk('index'), sy.readBk('pre')]); B.ix = ix ? JSON.parse(ix) : null; B.pre = pre ? JSON.parse(pre) : null; B.st = 'ok'; if (B.ix) try { localStorage.setItem(K, String(B.ix.at)); } catch (e) { /* 무시 */ } } catch (e) { B.st = 'err'; }
    paint();
  }
  A.autoBkOnLogin = () => { load().then(() => { if (A.autoBkWarn() && A.ui.view === 'home') A.render(); }); };
  const lastAt = () => Number(localStorage.getItem(K)) || 0;
  A.autoBkAt = lastAt;
  A.autoBkWarn = () => { const t = lastAt(), d = t ? Math.floor((Date.now() - t) / 864e5) : 0; return d >= LATE ? `자동 백업이 ${d}일째 갱신되지 않았습니다.` : ''; };
  async function read(id) { const sy = me(), e = id === 'pre' ? B.pre : ((B.ix && B.ix.list) || []).find((x) => x.id === id); if (!sy || !e) throw new Error('백업을 찾지 못했습니다'); const p = await Promise.all(Array.from({ length: e.parts }, (_, i) => sy.readBk(`${id}_${i}`))); if (p.some((x) => !x)) throw new Error('백업 일부를 읽지 못했습니다. 잠시 뒤 다시 해 보세요'); return unpack(p); }
  const parse = (o) => ({ state: JSON.parse(o.docs.stock || '{}'), accts: Object.keys(o.docs).filter((k) => /^pa_/.test(k)).map((k) => SM.paNormalize({ accts: [JSON.parse(o.docs[k])] }).accts[0]).filter(Boolean), notes: o.notes || [] });
  const sumNow = (s, accts, notes) => ({ st: s.stocks.length, lots: s.stocks.reduce((a, x) => a + x.lots.length, 0), sales: s.stocks.reduce((a, x) => a + x.sales.length, 0), strat: s.strategies.length, pa: accts.length, notes });

  function inner() {
    const head = '<h2>자동 백업 <small class="muted">매일 저녁 수집 뒤</small></h2>';
    if (!me()) return head + '<p class="muted">Firebase에 로그인하면 자동 백업 목록이 보입니다.</p>';
    if (B.st === 'load' && !B.ix) return head + '<p class="muted">읽는 중…</p>';
    if (B.st === 'err') return head + '<p class="hint warn">자동 백업 목록을 읽지 못했습니다. <button type="button" class="btn sm" data-act="abLoad">다시 읽기</button></p>';
    const list = ((B.ix && B.ix.list) || []).slice().sort((a, b) => b.at - a.at); if (!list.length) return head + '<p class="muted">아직 자동 백업이 없습니다. 다음 저녁 수집이 끝나면 첫 백업이 생깁니다.</p>';
    const row = (e, name, tag) => `<li><div><b>${name}</b>${tag}<br><small class="muted">${sumTxt(e.sum)}</small></div><button type="button" class="btn sm" data-act="abOpen" data-id="${esc(e.id)}">보기·되돌리기</button></li>`, w = A.autoBkWarn();
    return `${head}<p class="hint ${w ? 'warn' : 'keep'}">${w ? esc(w) + ' ' : ''}마지막 확인 ${esc(dt(B.ix.at))} · 내용이 바뀐 날만 새로 저장합니다.</p>
      <ul class="ablist">${B.pre ? row(Object.assign({}, B.pre, { id: 'pre' }), '되돌리기 직전', ` <small class="muted">${esc(dt(B.pre.at))}</small>`) : ''}${list.map((e, i) => row(e, esc(e.date), (i === 0 ? ' <span class="chip neu">최근</span>' : '') + (e.pin ? ' <span class="chip warnc">기록이 줄기 전</span>' : ''))).join('')}</ul>
      <details class="perfbox"><summary>무엇이 저장되나요</summary><p class="hint keep">매매 기록·전략·설정, 가상 계좌, 매매 사유 글을 내 Firebase 안에 복사합니다. 최근 7개와 매월 첫 백업(12개월)을 남깁니다. <b>사진은 들어가지 않습니다.</b> Firebase 계정 자체를 잃으면 함께 사라지므로 가끔 아래 ‘백업 내려받기’로 파일도 받아 두세요.</p></details>`;
  }
  A.autoBkCard = () => { if (me() && !B.st) setTimeout(load, 0); return `<section class="card" id="autoBk">${inner()}</section>`; };
  const paint = () => { const el = document.getElementById('autoBk'); if (el) el.innerHTML = inner(); };

  let cur = null;
  function modal() {
    const { id, d, sum, name, now } = cur, acc = A.paAccts(), same = (a, b) => a.last === b.last && (a.fills || []).length === (b.fills || []).length;
    const rows = d.accts.map((a) => { const x = acc.find((y) => y.id === a.id), nm = esc(String(a.name).replace(/ : .*$/, '').replace(/^예시 · /, '')); return `<li><div>${nm}<br><small class="muted">${esc(a.last || '시작 전')}까지 · 체결 ${(a.fills || []).length}건${x ? ` (지금 ${esc(x.last || '시작 전')}까지 · ${(x.fills || []).length}건)` : ' · 지금은 없음'}</small></div>${x && same(x, a) ? '<small class="muted">지금과 같음</small>' : `<button type="button" class="btn sm" data-act="abAcct" data-id="${esc(a.id)}">${x ? '그날 상태로' : '되살리기'}</button>`}</li>`; }).join('');
    const L = [['종목', 'st'], ['매수 기록', 'lots'], ['매도 기록', 'sales'], ['전략', 'strat'], ['매매 사유', 'notes']];
    A.openModal(`<h3>${esc(name)} 백업</h3>
      <div class="tablewrap"><table class="cytab"><thead><tr><th></th><th>백업</th><th>지금</th></tr></thead><tbody>${L.map(([t, k]) => `<tr><td>${t}</td><td>${sum[k]}</td><td>${now[k]}</td></tr>`).join('')}</tbody></table></div>
      <div class="btns"><button type="button" class="btn primary" data-act="abState">매매 기록 되돌리기</button><button type="button" class="btn" data-act="abFile">파일로 받기</button></div>
      <p class="hint keep">매매 기록·전략·설정·매매 사유 글이 그날 것으로 바뀌고 다른 기기에도 반영됩니다. 바꾸기 직전 상태를 먼저 저장해 두므로 다시 돌아올 수 있습니다. 가상 계좌는 아래에서 따로 고릅니다.</p>
      ${rows ? `<h4>가상 계좌</h4><ul class="ablist">${rows}</ul><p class="hint keep">되돌린 계좌는 그날부터 다시 이어서 계산합니다.</p>` : ''}
      <div class="btns"><button type="button" class="btn" data-act="closeModal">닫기</button></div>`, null, true); cur.id = id;
  }
  const media = async () => (SM.media && SM.media.exportAll ? SM.media.exportAll(false) : { notes: [], images: [] });
  async function savePre() { // 되돌리기 직전 상태를 서버에 보관(실패하면 되돌리지 않음)
    const sy = me(), S = A.getState(), acc = A.paAccts(), m = await media(), docs = { stock: JSON.stringify(S) }; acc.forEach((a) => { docs['pa_' + a.id] = JSON.stringify(a); });
    const parts = await pack({ v: 1, at: Date.now(), docs, notes: m.notes }); for (let i = 0; i < parts.length; i++) await sy.writePre(i, parts[i]);
    const e = { at: Date.now(), date: '', parts: parts.length, sum: sumNow(S, acc, m.notes.length) }; await sy.writePre('', JSON.stringify(e)); B.pre = e;
  }
  const run = async (fn) => { if (B.busy) return; B.busy = true; try { await fn(); } catch (e) { toast('하지 못했습니다: ' + (e.message || e), true); } B.busy = false; };
  Object.assign(A.handlers, {
    abLoad: () => load(),
    abOpen: (el) => run(async () => { const id = el.dataset.id, e = id === 'pre' ? B.pre : B.ix.list.find((x) => x.id === id); toast('백업을 읽는 중…'); const d = parse(await read(id)), m = await media(); cur = { id, d, sum: e.sum, name: id === 'pre' ? '되돌리기 직전' : e.date, now: sumNow(A.getState(), A.paAccts(), m.notes.length), cn: m.notes }; modal(); }),
    abState: () => run(async () => {
      if (!cur || !confirm(`지금의 매매 기록·전략·설정을 ‘${cur.name}’ 백업으로 바꿀까요?\n그 뒤에 적은 기록은 사라집니다(직전 상태는 목록의 ‘되돌리기 직전’에 남습니다).`)) return;
      const c = cur; await savePre(); A.restoreState(c.d.state); const have = new Map(c.cn.map((n) => [n.key, n.html])), nt = c.d.notes.filter((n) => have.get(n.key) !== n.html); if (nt.length) await SM.media.importAll({ notes: nt, images: [] });
      A.closeModal(); A.render(); toast('되돌렸습니다');
    }),
    abAcct: (el) => run(async () => {
      const a = cur && cur.d.accts.find((x) => x.id === el.dataset.id); if (!a) return; const ex = A.paAccts().some((x) => x.id === a.id);
      if (!confirm(ex ? '이 가상 계좌를 그날 상태로 바꿀까요? 그 뒤 체결 기록은 다시 계산됩니다.' : '이 가상 계좌를 되살릴까요?')) return;
      await savePre(); const r = A.paRestore([a], true); if (!r.add) return toast('가상 계좌가 최대 개수라 되살리지 못했습니다. 하나를 지운 뒤 다시 해 보세요', true); A.closeModal(); A.render(); toast(ex ? '그날 상태로 바꿨습니다' : '되살렸습니다');
    }),
    abFile: () => run(async () => { const o = { app: 'stock-manager', exportedAt: new Date().toISOString(), state: cur.d.state, media: { notes: cur.d.notes, images: [] }, paper: cur.d.accts }, u = document.createElement('a'); u.href = URL.createObjectURL(new Blob([JSON.stringify(o)], { type: 'application/json' })); u.download = `주식관리_자동백업_${cur.id === 'pre' ? '직전' : cur.name}.json`; u.click(); setTimeout(() => URL.revokeObjectURL(u.href), 3000); }),
  });
})();
