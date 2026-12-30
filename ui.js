/* ui.js - 화면(종목/매도/손익/계산기/설정) */
(function (root) {
  'use strict';
  const SM = root.SM;
  const { fmtNum, fmtMoney, fmtPct, num, todayStr } = SM;
  const ic = SM.ic;
  const KEY = 'stockmgr.v1';
  const A = (SM.app = { renderers: {}, handlers: {}, changeHandlers: {}, inputHandlers: {}, afterRender: {} });

  let state = SM.newState();
  const ui = (A.ui = {
    view: 'home', stockId: null, showSold: false, journalOnly: false, lotSort: 'no', stockTab: 'held', watchSort: 'gap', paperSel: new Set(), openLots: new Set(), sideRail: (() => { try { return localStorage.getItem('stockmgr.sideRail') === '1'; } catch (e) { return false; } })(), sec: { sales: true, auto: true, events: false, memo: true, journal: true }, selected: new Set(),
    pnl: { group: 'month', stockId: 'all', from: '', to: '' },
    calc: { market: 'KR', baseQty: '', baseAvg: '', feeOn: true, buys: [{ qty: '', price: '' }, { qty: '', price: '' }], target: '', tprice: '', beAvg: '' },
  });
  A.getState = () => state;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cls = (v) => (v > 0 ? 'gain' : v < 0 ? 'loss' : '');
  const money = (v, cur) => `<span class="${cls(v)}">${v > 0 ? '+' : ''}${fmtMoney(v, cur)}</span>`; /* 손익 금액용: 이익이면 + */
  const pct = (v) => `<span class="${cls(v)}">${fmtPct(v)}</span>`;
  const opts = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(sel) ? 'selected' : ''}>${esc(l)}</option>`).join('');
  Object.assign(A, { esc, cls, money, pct, opts });

  /* ---------- 저장/불러오기 ---------- */
  /* 창 여러 개(새 창에서 열기): 다른 창이 저장하면 'storage' 이벤트로 받아 반영. 이 창에서 입력 중이면 미뤄 두었다가
     저장할 때 종목 단위로 합침(이 창에서 바꾼 종목·설정은 이 창 것, 나머지는 다른 창 것) → 서로 덮어써 기록이 사라지지 않게 */
  let base = null, pendingRemote = null;
  const snap = (s) => ({ stocks: Object.fromEntries(s.stocks.map((x) => [x.id, JSON.stringify(x)])), rest: Object.fromEntries(Object.keys(s).filter((k) => k !== 'stocks' && k !== 'updatedAt').map((k) => [k, JSON.stringify(s[k])])) });
  function mergeRemote(remote) {
    if (!base) return remote;
    const out = Object.assign({}, remote), mine = new Map(state.stocks.map((x) => [x.id, x]));
    let list = remote.stocks.slice();
    for (const x of state.stocks) if (JSON.stringify(x) !== base.stocks[x.id]) { const i = list.findIndex((y) => y.id === x.id); if (i >= 0) list[i] = x; else list.push(x); } // 이 창에서 바꾸거나 새로 만든 종목
    list = list.filter((y) => !(base.stocks[y.id] && !mine.has(y.id))); // 이 창에서 지운 종목
    out.stocks = list;
    for (const k of Object.keys(state)) if (k !== 'stocks' && k !== 'updatedAt' && JSON.stringify(state[k]) !== base.rest[k]) out[k] = state[k];
    return SM.normalizeState(out);
  }
  function applyRemote(remote) { state = SM.normalizeState(remote); base = snap(state); pendingRemote = null; if (!state.stocks.find((s) => s.id === ui.stockId) && !(ui.temp && ui.temp.id === ui.stockId)) ui.stockId = state.stocks[0] ? state.stocks[0].id : null; }
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return; let remote; try { remote = JSON.parse(e.newValue); } catch (x) { return; }
    if (document.querySelector('#modal-root .overlay') || A.sell) { pendingRemote = remote; return; } // 입력 중: 저장할 때 합침
    applyRemote(remote); render();
  });
  function load() {
    try { state = SM.normalizeState(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (e) { state = SM.newState(); }
    base = snap(state);
    if (!ui.stockId && state.stocks[0]) ui.stockId = state.stocks[0].id;
  }
  function save() {
    if (pendingRemote) { state = mergeRemote(pendingRemote); pendingRemote = null; }
    else { try { const cur = JSON.parse(localStorage.getItem(KEY) || 'null'); if (cur && base && cur.updatedAt && cur.updatedAt > (state.updatedAt || 0)) state = mergeRemote(cur); } catch (e) { /* 그대로 저장 */ } } // 이벤트를 놓쳤어도 저장 직전에 한 번 더 확인
    state.updatedAt = Date.now();
    base = snap(state);
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { toast('이 기기에 저장하지 못했습니다 (저장 공간 부족/차단). 백업을 내려받아 주세요.', true); }
    SM.sync.schedulePush();
    if (A.autoPriceHook) A.autoPriceHook(); /* 새로 추가한 종목도 수집된 종가를 바로 현재가로 */
  }
  A.save = save;
  /* 백업으로 통째로 바꿀 때: 지금 시각으로 올려 두어 옛 자료라고 다시 합쳐지지 않게 함 */
  A.restoreState = (o) => { const bk = state.lastBackupAt; pendingRemote = null; state = SM.normalizeState(o); state.lastBackupAt = Math.max(bk || 0, state.lastBackupAt || 0); state.updatedAt = Date.now(); ui.stockId = state.stocks[0] ? state.stocks[0].id : null; ui.selected.clear(); save(); };
  const curStock = () => (ui.temp && ui.temp.id === ui.stockId ? ui.temp : state.stocks.find((s) => s.id === ui.stockId) || null); // 임시 종목(검색에서 연 저장 안 된 종목)도 포함
  A.curStock = curStock;

  /* ---------- 토스트/모달 ---------- */
  let toastTimer;
  function toast(msg, err) {
    const el = document.getElementById('toast');
    el.textContent = msg; el.className = 'show' + (err ? ' err' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (el.className = ''), err ? 5000 : 2600);
  }
  let modalSubmit = null;
  let modalDirty = false; // 입력 창에 뭔가 입력했는지(뒤로 가기로 닫을 때 확인)
  function openModal(html, onSubmit, wide) {
    const r = document.getElementById('modal-root');
    modalDirty = false;
    r.innerHTML = `<div class="overlay"><div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true"><form id="mform" autocomplete="off">${html}</form></div></div>`;
    modalSubmit = onSubmit;
    if (A.compactHints) A.compactHints(r);
    const af = r.querySelector('[data-autofocus]'), f = af || r.querySelector('input:not([type=hidden]):not([type=checkbox]),select');
    if (f && (!wide || (af && typeof matchMedia !== 'undefined' && matchMedia('(hover: hover)').matches))) { f.focus(); if (af && af.select) af.select(); } // 매수·매도 창은 수량 칸부터(날짜는 보통 오늘)
  }
  function closeModal() { document.getElementById('modal-root').innerHTML = ''; modalSubmit = null; A.sell = null; A.lotPrev = null; if (pendingRemote) { const r = pendingRemote; setTimeout(() => { if (pendingRemote === r && !document.querySelector('#modal-root .overlay')) { applyRemote(r); render(); } }, 0); } } // 입력 창을 닫으면 미뤄 둔 다른 창 변경 반영
  Object.assign(A, { toast, openModal, closeModal });
  // ? / ! 아이콘: 누르면 설명이 말풍선으로 뜸(다시 누르거나 바깥을 누르면 닫힘). kind 'warn' → ! (주의). html 은 호출하는 쪽에서 이스케이프
  A.qtip = (html, kind, label) => `<span class="qtip${kind === 'warn' ? ' qwarn' : ''}"><button type="button" class="qbtn" data-act="qtip" aria-expanded="false" aria-label="${esc(label || (kind === 'warn' ? '주의 보기' : '설명 보기'))}">${kind === 'warn' ? '!' : '?'}</button><span class="qbody" role="tooltip" hidden>${html}</span></span>`;
  function qtipCloseAll(except) { document.querySelectorAll('.qtip .qbody:not([hidden])').forEach((b) => { if (b.parentNode !== except) { b.hidden = true; const q = b.parentNode.querySelector('.qbtn'); if (q) q.setAttribute('aria-expanded', 'false'); } }); }
  A.qtipCloseAll = qtipCloseAll;
  function ask(title, label, def, cb) {
    openModal(`<h3>${esc(title)}</h3><label>${esc(label)}<input name="v" value="${esc(def)}" inputmode="decimal"></label><div class="btns"><button class="btn primary" type="submit">확인</button><button class="btn" type="button" data-act="closeModal">취소</button></div>`, (fd) => cb(fd.get('v')));
  }

  /* ---------- 헤더/내비 ---------- */
  const VIEWS = [['home', '홈', 'home'], ['stocks', '종목', 'stocks'], ['pnl', '손익', 'bars'], ['settings', '설정', 'sliders']]; // 시뮬레이션(전략 설정)은 설정 › 전략에서 엶
  const navOn = (k) => ui.view === k || (k === 'settings' && ui.view === 'backtest');
  function syncBadge() {
    const s = SM.sync.S;
    const map = { off: ['이 기기에만 저장', 'off'], connecting: ['연결 중', 'warn'], signedout: ['로그인 필요', 'warn'], syncing: ['동기화 중', 'warn'], synced: ['동기화됨', 'ok'], error: ['동기화 오류', 'err'] };
    const [t, c] = map[s.status] || map.off;
    return `<button class="badge ${c}" data-act="goSettings" data-tab="sync" title="${esc(s.msg)}">${t}</button>`;
  }
  const APPV = () => ((root.SM_APP || {}).version || '');
  A.sideVerHtml = () => `v${esc(APPV())}${SM.update && SM.update.available ? '<i class="udot" title="새 버전이 있습니다"></i>' : ''}`;
  function renderChrome(body) {
    const banner = A.banner ? A.banner() : '';
    const vtag = A.versionTag ? A.versionTag() : '';
    const cur = VIEWS.find((v) => v[0] === ui.view) || (ui.view === 'calc' ? ['calc', '계산기', 'calc'] : ui.view === 'backtest' ? ['backtest', '전략 설정', 'lab'] : VIEWS[0]);
    const navBtns = VIEWS.map(([k, l, nm]) => `<button class="${navOn(k) ? 'on' : ''}" data-act="nav" data-v="${k}" title="${l}" ${navOn(k) ? 'aria-current="page"' : ''}><i>${ic(nm)}</i><span>${l}</span></button>`).join('');
    return `<div class="shell ${ui.sideRail ? 'rail' : ''}">
      <aside class="side"><div class="side-brand"><span class="logo">${ic('logo')}</span><b>주식 관리</b></div>
        <nav class="side-nav" aria-label="주 메뉴">${navBtns}</nav>
        <div class="side-foot"><span class="syncbox">${syncBadge()}</span>
          <button class="side-ver" data-act="goSettings" data-tab="about" title="설정 · 업데이트 확인">${A.sideVerHtml()}</button>
          <button class="side-toggle" data-act="sideToggle" title="${ui.sideRail ? '사이드바 펼치기' : '사이드바 접기'}" aria-label="사이드바 접기/펼치기">${ic(ui.sideRail ? 'chevR' : 'chevL')}<span>접기</span></button></div></aside>
      <div class="mainwrap">
        <header class="top"><div class="brand"><span class="logo">${ic('logo')}</span>주식 관리</div><span class="syncbox">${syncBadge()}</span></header>
        ${banner}<main>${ui.view === 'backtest' ? `<div class="backbar"><button type="button" class="backbtn" data-act="goSettings" data-tab="strat">‹ 설정 › 전략</button><b>전략 설정</b></div>` : `<h1 class="ptitle">${cur[1]}</h1>`}${body}${ui.view === 'home' || ui.view === 'settings' ? vtag : ''}</main>
      </div></div>
    <nav class="nav-bottom">${VIEWS.map(([k, l, nm]) => `<button class="${navOn(k) ? 'on' : ''}" data-act="nav" data-v="${k}"><i>${ic(nm)}</i><span>${l}</span></button>`).join('')}</nav>`;
  }

  /* ---------- 버튼형 선택: data-seg 가 붙은 <select> 를 터치하기 쉬운 버튼 묶음으로 보여 줍니다 ----------
     선택지가 2~5개이고 짧을 때만 바꾸며(길면 드롭다운 그대로), 실제 <select>는 숨겨 두고 값을 대신 바꿔 'change' 를 보내므로
     기존 처리 코드와 폼 전송(FormData)이 그대로 동작합니다. */
  function segOk(sel) {
    const o = Array.from(sel.options), n = o.length;
    if (n < 2 || n > 5 || sel.multiple) return false;
    const lens = o.map((x) => x.textContent.trim().length), sum = lens.reduce((a, b) => a + b, 0), mx = Math.max.apply(null, lens);
    return n <= 2 ? mx <= 24 && sum <= 48 : mx <= 18 && sum <= 36;
  }
  function enhanceSelects(root) {
    (root || document).querySelectorAll('select[data-seg]:not(.segsel-src)').forEach((sel) => {
      if (!segOk(sel)) { sel.removeAttribute('data-seg'); return; }
      const wrap = document.createElement('div');
      wrap.className = 'segsel' + (sel.disabled ? ' disabled' : '');
      wrap.setAttribute('role', 'radiogroup');
      const lab = sel.getAttribute('aria-label') || (sel.closest('label') ? sel.closest('label').firstChild.textContent.trim() : '');
      if (lab) wrap.setAttribute('aria-label', lab);
      Array.from(sel.options).forEach((op) => {
        const b = document.createElement('button');
        b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.sv = op.value; b.textContent = op.textContent;
        b.setAttribute('aria-checked', String(op.value === sel.value));
        wrap.appendChild(b);
      });
      sel.classList.add('segsel-src');
      sel.insertAdjacentElement('afterend', wrap);
    });
  }
  A.enhanceSelects = enhanceSelects;
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('.segsel button') : null;
    if (!b) return;
    e.preventDefault(); // 감싸는 <label>이 숨은 select 를 건드리지 않게
    const wrap = b.parentNode, sel = wrap.previousElementSibling;
    if (!sel || !sel.classList.contains('segsel-src') || wrap.classList.contains('disabled') || sel.disabled) return;
    if (sel.value === b.dataset.sv) return;
    sel.value = b.dataset.sv;
    wrap.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  let segTimer = 0;
  new MutationObserver(() => { if (!segTimer) segTimer = requestAnimationFrame(() => { segTimer = 0; enhanceSelects(document); }); }).observe(document.body, { childList: true, subtree: true });

  /* ---------- 깜박임 방지: 사용자가 선택 메뉴·입력칸을 만지는 중에는 백그라운드 다시 그리기를 미룸 ----------
     저장소 목록·시세 읽기, 동기화 같은 비동기 작업이 끝나면 화면을 통째로 다시 그리는데, 그때 열려 있던 선택창이 닫히며 깜박였음.
     사용자 동작(클릭·변경·입력)으로 일어난 그리기는 바로 하고, 그 외(백그라운드)는 선택창이 닫히거나 입력이 끝난 뒤로 미룸. */
  let evUntil = 0, deferTimer = 0, deferSince = 0;
  ['click', 'change', 'input', 'keydown', 'submit'].forEach((t) => document.addEventListener(t, () => { evUntil = Date.now() + 120; }, true));
  const userBusy = () => { const a = document.activeElement; if (!a || !a.tagName || !document.getElementById('app') || !document.getElementById('app').contains(a)) return false; return a.tagName === 'SELECT' || a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range|color)$/.test(a.type)); };
  function flushDeferred() { deferTimer = 0; if (userBusy() && Date.now() - deferSince < 8000) { deferTimer = setTimeout(flushDeferred, 300); return; } deferSince = 0; render(); }
  document.addEventListener('focusout', () => { if (deferSince && !deferTimer) deferTimer = setTimeout(flushDeferred, 250); });
  /* PC 넓은 화면(1400px 이상): 종목 화면은 왼쪽에 보유 목록을 늘 펼쳐 두고 오른쪽에 상세 */
  // Ctrl(⌘)+휠로 브라우저가 화면 전체를 확대·축소하지 않게(차트 위에서는 차트 자체의 확대·축소로 쓰임). 키보드 Ctrl +/− 확대는 그대로 둠(접근성)
  if (typeof window !== 'undefined') window.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); }, { passive: false });
  A.wideLayout = () => typeof matchMedia !== 'undefined' && matchMedia('(min-width: 1400px)').matches;
  if (typeof matchMedia !== 'undefined') { const mq = matchMedia('(min-width: 1400px)'), on = () => { if (ui.view === 'stocks' || ui.view === 'home') render(); }; if (mq.addEventListener) mq.addEventListener('change', on); }
  // 최근 매매(매수·매도) n건 — PC 옆 칸·홈에 표시
  const recentTrades = (n) => { const out = []; for (const x of state.stocks) { if (x.temp) continue; for (const l of x.lots || []) out.push({ date: l.date, st: x, kind: 'buy', qty: l.qty, price: l.price, no: l.no }); for (const q of x.sales || []) out.push({ date: q.date, st: x, kind: 'sell', qty: q.qty, price: q.price, pnl: q.pnlKRW }); } return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, n); };
  const tradeRows = (list, act) => list.map((t) => `<button type="button" class="ptr" data-act="${act}" data-id="${esc(t.st.id)}"><span class="ptd">${esc(String(t.date).slice(2).replace(/-/g, '.'))}</span><span class="tag ${t.kind}">${t.kind === 'buy' ? '매수' + (t.no ? ' ' + t.no + '번' : '') : '매도'}</span><b>${esc(t.st.name)}</b><span class="ptq">${fmtNum(t.qty, t.qty % 1 ? 4 : 0)}주 @${fmtNum(t.price, t.st.market === 'US' ? 2 : 0)}</span>${t.kind === 'sell' && t.pnl != null ? `<span class="${cls(t.pnl)}">${t.pnl > 0 ? '+' : ''}${fmtMoney(t.pnl, 'KRW')}</span>` : ''}</button>`).join('');
  function render() {
    if (Date.now() > evUntil && userBusy() && !(deferSince && Date.now() - deferSince >= 8000)) { // 백그라운드 그리기: 만지는 중이면 미룸(최대 8초)
      if (!deferSince) deferSince = Date.now(); if (!deferTimer) deferTimer = setTimeout(flushDeferred, 300); return;
    }
    if (deferTimer) { clearTimeout(deferTimer); deferTimer = 0; } deferSince = 0;
    document.body.classList.toggle('up-green', state.settings.upColor === 'green');
    const fn = A.renderers[ui.view] || A.renderers.home;
    const keepScroll = window.scrollY;
    document.body.classList.toggle('ios-sim', ui.view === 'backtest'); document.body.dataset.view = ui.view; // PC 넓은 화면 레이아웃(CSS)이 화면별로 단을 나눔 // 시뮬레이션 화면은 아이폰 느낌의 색·모양
    document.getElementById('app').innerHTML = renderChrome(fn());
    enhanceSelects(document.getElementById('app'));
    { const on = document.querySelector('.dtabs [data-act=dTab].on'); document.body.dataset.dtab = ui.view === 'stocks' && on ? on.dataset.v : ''; } // 차트 탭에서만 왼쪽 목록 접기(CSS)
    if (ui.view === 'stocks' && A.mountChart) A.mountChart();
    if (A.afterRender[ui.view]) A.afterRender[ui.view]();
    if (A.applyBadge) A.applyBadge(); // 홈 탭의 ‘오늘 팔 종목 수’ 배지는 화면을 다시 그려도 유지
    if (A.compactHints) A.compactHints(document.querySelector('main') || document);
    { const hd = document.querySelector('header.top'); if (hd) document.documentElement.style.setProperty('--hdrH', hd.offsetHeight + 'px'); } // 붙는 탭이 머리 아래에 오도록
    window.scrollTo(0, keepScroll);
    if (A.rsRefresh && document.getElementById('rsList')) A.rsRefresh();
  }
  A.render = render;
  // 넓은 화면 차트 탭: 왼쪽 목록 접기(이 기기에 기억). 다시 그리지 않고 body 클래스만 바꿔 차트는 크기만 따라감
  const sideFoldGet = () => { try { return localStorage.getItem('stockmgr.sideFold') === '1'; } catch (e) { return false; } };
  document.body.classList.toggle('sidefold', sideFoldGet());
  A.sideFoldLabel = (on) => (on ? '▶<span class="cbl"> 목록 펴기</span>' : '◀<span class="cbl"> 목록 접기</span>'); /* 차트 도구줄 맨 왼쪽(PC 넓은 화면 · 차트 탭에서만 보임) */
  A.sideFoldToggle = () => { const on = !document.body.classList.contains('sidefold'); document.body.classList.toggle('sidefold', on); try { localStorage.setItem('stockmgr.sideFold', on ? '1' : ''); } catch (e) { /* 저장 불가 */ } document.querySelectorAll('[data-act=sideFold]').forEach((b) => { b.innerHTML = A.sideFoldLabel(on); b.setAttribute('aria-pressed', String(on)); }); if (A._chart && A._chart()) setTimeout(() => A._chart() && A._chart().redraw(), 30); return true; };
  let soonT = 0; A.renderSoon = () => { clearTimeout(soonT); soonT = setTimeout(render, 150); }; // 비동기 작업이 연달아 끝날 때 한 번만 그림

  /* ---------- 매매 사유(노트) 연결 ---------- */
  const EVENT_KINDS = ['실적 발표', '배당', '주총', '공시', '기타'];
  function findByKey(key) {
    const [type, id] = [key.slice(0, key.indexOf('_')), key.slice(key.indexOf('_') + 1)];
    for (const st of state.stocks) {
      if (type === 'stock' && st.id === id) return { st, type };
      if (type === 'lot') { const l = st.lots.find((x) => x.id === id); if (l) return { st, type, lot: l }; }
      if (type === 'sale') { const s = st.sales.find((x) => x.id === id); if (s) return { st, type, sale: s }; }
    }
    return null;
  }
  function noteInfo(key) {
    const f = findByKey(key);
    if (!f) return { title: '매매 사유', kind: 'buy', header: '' };
    const cur = SM.curOf(f.st);
    if (f.type === 'lot') {
      const v = SM.lotView(f.st, f.lot, state.settings);
      return { title: `${f.st.name} ${f.lot.no}번 매수 사유`, kind: 'buy', header: `${f.lot.date} 매수 · ${fmtNum(f.lot.qty, f.lot.qty % 1 ? 4 : 0)}주 @ ${fmtMoney(f.lot.price, cur)}${v.ret != null ? ' · 현재 ' + fmtPct(v.ret) : ''}` };
    }
    if (f.type === 'sale') {
      const s = f.sale;
      return { title: `${f.st.name} ${s.date} 매도 사유`, kind: 'sell', header: `${s.date} 매도 · ${fmtNum(s.qty, s.qty % 1 ? 4 : 0)}주 @ ${fmtMoney(s.price, cur)} · ${s.lines.map((l) => l.lotNo + '번').join(',')} · 실현손익 ${fmtMoney(s.pnlKRW, 'KRW')} (${fmtPct(s.costKRW > 0 ? s.pnlKRW / s.costKRW : null)})` };
    }
    return { title: `${f.st.name} 종목 메모`, kind: 'stock', header: `${f.st.name} ${f.st.code || ''}` };
  }
  /* ‘저장 후 사유 쓰기’는 고른 상태를 기기에 기억(처음엔 꺼 둠: 기록할 때마다 글쓰기 창이 화면을 덮어서) */
  const noteAsk = (v) => { try { if (v !== undefined) localStorage.setItem('stockmgr.noteAsk', v ? '1' : '0'); return localStorage.getItem('stockmgr.noteAsk') === '1'; } catch (e) { return false; } };
  function editNote(key) {
    const i = noteInfo(key);
    const f = findByKey(key), charts = [];
    if (f && A.nowChartBlob && f.type !== 'stock') {
      if (f.type === 'lot') charts.push({ label: '매수 차트', tip: '이 매수일 앞뒤 차트를 사진으로 붙이기', fn: () => A.lotChartBlob(f.st, f.lot) });
      else if (f.type === 'sale') charts.push({ label: '매도 차트', tip: '이 매도일 앞뒤 차트를 사진으로 붙이기', fn: () => A.saleChartBlob(f.st, f.sale) });
      charts.push({ label: '현재 차트', tip: '지금 시점(오늘 기준) 차트를 사진으로 붙이기', fn: () => A.nowChartBlob(f.st) });
    }
    SM.editor.open({ key, title: i.title, kind: i.kind, charts, onSaved: () => render(), onClose: () => render() });
  }
  function openNote(key) {
    if (state.noteIdx[key]) { const i = noteInfo(key); SM.editor.view(key, { title: i.title, header: esc(i.header), onEdit: () => editNote(key) }); }
    else editNote(key);
  }
  A.editNote = editNote; A.openNote = openNote;
  const noteBtn = (key, short) => {
    const e = state.noteIdx[key];
    return `<button class="btn sm ${e ? 'has' : ''}" data-act="note" data-key="${key}" title="${e ? esc(e.t) : '작성'}">${ic('note')}${e ? (short ? '보기' : '사유 보기') : (short ? '쓰기' : '사유 쓰기')}${e && e.n ? ` <span class="imgc">${ic('image')}${e.n}</span>` : ''}</button>`;
  };

  /* ---------- 사유 모아보기: 한 종목의 매수·매도 사유를 시간순 목록으로, 눌러서 세부 내용(서식·사진) 보기 ---------- */
  function reasonsHtml(st) {
    const us = st.market === 'US', cur = SM.curOf(st), f = ui.rsFilter || 'all';
    const rows = [];
    st.lots.forEach((l) => rows.push({ type: 'lot', date: l.date, lot: l, key: 'lot_' + l.id }));
    st.sales.forEach((x) => rows.push({ type: 'sale', date: x.date, sale: x, key: 'sale_' + x.id }));
    rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const has = (r) => !!state.noteIdx[r.key], nNote = rows.filter(has).length, nBuy = rows.filter((r) => r.type === 'lot').length, nSell = rows.length - nBuy;
    const shown = rows.filter((r) => f === 'buy' ? r.type === 'lot' : f === 'sell' ? r.type === 'sale' : f === 'note' ? has(r) : true);
    const chip = (v, t, n) => `<button type="button" class="chip ${f === v ? 'on' : 'off'}" data-act="rsFilter" data-v="${v}">${t} ${n}</button>`;
    const body = shown.map((r) => {
      const e = state.noteIdx[r.key];
      let head, res = '', sub = '';
      if (r.type === 'lot') {
        const l = r.lot, v = SM.lotView(st, l, state.settings), sts = SM.lotStrats(l);
        head = `<span class="tag buy">매수 ${l.no}번</span> ${qn(l.qty)}주 @${fmtNum(l.price, us ? 2 : 0)}`;
        res = v.ret != null ? `<span class="chip ${v.ret >= 0 ? 'up' : 'down'}">${v.rem > 0 ? '현재 ' : ''}${fmtPct(v.ret)}</span>` : '';
        sub = (sts.length ? `<div class="rs-s">전략 ${sts.map((x) => esc(x.name.length > 14 ? x.name.slice(0, 14) + '…' : x.name)).join(', ')}</div>` : '') + ((l.why || [])[0] ? `<div class="rs-s">자동 사유: ${esc(l.why[0].text)}</div>` : '');
      } else {
        const x = r.sale, ret = x.costKRW > 0 ? x.pnlKRW / x.costKRW : null;
        head = `<span class="tag sell">매도</span> ${qn(x.qty)}주 @${fmtNum(x.price, us ? 2 : 0)} <small class="muted">(${x.lines.map((q) => q.lotNo + '번').join(',')})</small>`;
        res = (ret != null ? `<span class="chip ${ret >= 0 ? 'up' : 'down'}">${fmtPct(ret)}</span>` : '') + (x.reason ? ` <span class="chip off">${esc(x.reason)}</span>` : '');
      }
      return `<button type="button" class="rsrow ${e ? '' : 'empty'}" data-act="note" data-key="${r.key}"><div class="rs-h"><span class="tl-d">${fd(r.date)}</span> ${head} ${res}</div>${e ? `<div class="rs-t">${esc(e.t)}</div>` : '<div class="rs-t muted">사유 없음 · 눌러서 쓰기</div>'}${sub}<div class="rs-f">${e ? `${e.n ? `${ic('image')} 사진 ${e.n}장 · ` : ''}눌러서 전체 보기 ›` : '쓰기 ›'}</div></button>`;
    }).join('');
    return `<p class="hint keep">매수 ${nBuy}건 · 매도 ${nSell}건 · 사유 기록 ${nNote}건 — 줄을 누르면 그때 적은 사유와 사진·차트를 자세히 볼 수 있습니다.</p><div class="chips" role="group" aria-label="보기">${chip('all', '전체', rows.length)}${chip('buy', '매수', nBuy)}${chip('sell', '매도', nSell)}${chip('note', '사유 있음', nNote)}</div><div class="rslist">${body || '<p class="muted">표시할 기록이 없습니다.</p>'}</div>`;
  }
  A.rsRefresh = () => { const el = document.getElementById('rsList'), st = A.curStock && A.curStock(); if (el && st) el.innerHTML = reasonsHtml(st); };
  A.reasonsOpen = (st) => openModal(`<h3>${esc(st.name)} 매매 사유 모아보기</h3><div id="rsList">${reasonsHtml(st)}</div><div class="btns"><button type="button" class="btn primary" data-act="closeModal">닫기</button></div>`, null, true);
  const noteLine = (key) => (state.noteIdx[key] ? `<div class="nprev">${esc(state.noteIdx[key].t)}</div>` : '');
  SM.media.hooks.index = (key, entry, remote) => {
    if (entry) state.noteIdx[key] = entry; else delete state.noteIdx[key];
    if (remote) { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } } else save();
  };
  SM.media.hooks.refresh = () => render();
  async function mergeNotes(parts, merged) {
    const chunks = [];
    for (const p of parts) { const rec = await SM.media.getNote('lot_' + p.id); if (rec) chunks.push(`<h3>${p.no}번 매수 사유 (${p.date})</h3>` + rec.html); }
    if (chunks.length) { await SM.media.saveNote('lot_' + merged.id, chunks.join('<hr>')); render(); }
  }
  const delNotes = (keys) => keys.forEach((k) => { if (state.noteIdx[k]) SM.media.deleteNote(k); });

  /* ---------- 홈 ---------- */
  const PALETTE = ['#0f766e', '#2563eb', '#d97706', '#9333ea', '#be185d', '#65a30d', '#0891b2', '#dc2626'];
  A.renderers.home = function () {
    if (!state.stocks.length) { if (A.fillTodo) setTimeout(() => { if (document.getElementById('todoSum')) A.fillTodo(false); }, 0); return `<section class="card todosum nofold" id="todoSum">${A.todoSumHtml ? A.todoSumHtml() : ''}</section><section class="card empty starts"><h2>시작하기</h2><ol><li><b>투자금 정하기</b> 총 투자금을 넣으면 한 종목에 살 금액과 수량이 정해집니다. <button class="btn sm primary" data-act="allocOpen">투자금 넣기</button></li><li><b>오늘 후보 보기</b> 위의 매수 후보를 누르면 이유와 차트가 나옵니다. 후보가 없는 날은 쉬는 날입니다.</li><li><b>산 것 기록하기</b> 후보에서 ‘보유 매수 기록’을 누르면 언제 팔지까지 알려 드립니다. 이미 가진 종목은 직접 추가하세요. <button class="btn sm" data-act="addStock">첫 종목 추가</button></li></ol><p class="muted">여러 기기에서 쓰려면 <a href="#" data-act="goSettings" data-tab="sync">설정</a>에서 Firebase 동기화를 연결하세요. 연결 전에는 이 기기에만 저장됩니다.</p></section>${A.homeMktHtml ? A.homeMktHtml() : ''}`; }
    const pf = SM.portfolio(state);
    const today = todayStr();
    // 1) 자산 한 장: 평가금액 크게, 평가손익·실현손익은 한 줄
    const up = pf.unrlKRW >= 0;
    let h = `<div class="homegrid"><section class="card hero nofold ${pf.pricedCostKRW ? (up ? 'pos' : 'neg') : ''}">
      <div class="hero-top"><span class="hero-l">총 평가금액</span><span class="hero-acts"><button class="ibtn" data-act="priceRefresh" title="자동 수집 자료를 새로 읽어 최신 종가를 반영하고, 시세 서버가 있으면 지금 시세까지 갱신" aria-label="현재가 새로고침">⟳</button><button class="ibtn" data-act="priceAll" title="현재가 한 번에 입력" aria-label="현재가 한 번에 입력">✎</button>${A.collectBtn ? A.collectBtn() : ''}</span></div>
      <div class="hero-v">${pf.pricedCostKRW ? fmtMoney(pf.valueKRW, 'KRW') : '<span class="muted">현재가 입력</span>'}</div>
      <div class="hero-p">${pf.pricedCostKRW ? `<b class="${up ? 'rise' : 'fall'}">${money(pf.unrlKRW, 'KRW')} · ${pct(pf.unrlRet)}</b>` : ''}</div>
      <div class="hero-d" id="heroDay">${A.dayHeroIn ? A.dayHeroIn() : ''}</div>
      <div class="hero-row"><span>매입 <b>${fmtMoney(pf.costKRW, 'KRW')}</b></span><span>실현(올해) <b>${money(pf.realizedYear, 'KRW')}</b></span><span>누적 <b>${money(pf.realizedAll, 'KRW')}</b></span><button class="lnkbtn" data-act="stockTab" data-v="held" data-go="1">보유 ${pf.holdings}종목 ›</button></div>`;
    if (pf.weights.length > 1) {
      const tot = pf.weights.reduce((a, w) => a + w.valueKRW, 0);
      h += `<div class="wbar" title="종목 비중(평가금액 기준)">${pf.weights.map((w, i) => `<span style="width:${(w.valueKRW / tot) * 100}%;background:${PALETTE[i % PALETTE.length]}" title="${esc(w.name)} ${(w.valueKRW / tot * 100).toFixed(1)}%"></span>`).join('')}</div>
        <div class="wleg">${pf.weights.slice(0, 6).map((w, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(w.name)} ${(w.valueKRW / tot * 100).toFixed(0)}%</span>`).join('')}${pf.weights.length > 6 ? `<span>외 ${pf.weights.length - 6}</span>` : ''}</div>`;
    }
    h += `</section>`;
    h += `<section class="card todosum nofold" id="todoSum">${A.todoSumHtml ? A.todoSumHtml() : ''}</section>`; // 오늘 할 일(건수 + 위 3개)을 자산 바로 아래에. 전체는 종목 › 추천
    // 2) 경고는 한 줄(눌러서 펼침)
    const warn = [];
    if (pf.missing.length) warn.push(`현재가가 없는 종목: ${pf.missing.map((s) => esc(s.name)).join(', ')} (평가금액에서 빠져 있습니다)`);
    if (pf.stale.length) warn.push(`현재가가 3일 넘게 갱신되지 않은 종목: ${pf.stale.map((s) => esc(s.name) + '(' + (SM.priceAge(s) > 365 ? '입력일 불명' : SM.priceAge(s) + '일 전') + ')').join(', ')}`);
    const bk = state.lastBackupAt ? SM.daysBetween(new Date(state.lastBackupAt).toISOString().slice(0, 10), today) : null;
    if (A.autoBkAt && A.autoBkAt()) { const w = A.autoBkWarn(); if (w) warn.push(w + ' <a href="#" data-act="goSettings" data-tab="sync">설정 › 동기화·백업</a>'); } // 자동 백업이 돌고 있으면 파일 백업을 재촉하지 않음
    else if (bk === null) warn.push('아직 백업한 적이 없습니다. <a href="#" data-act="goSettings" data-tab="sync">설정 › 동기화·백업</a>에서 백업을 내려받아 두세요.');
    else if (bk > 30) warn.push(`마지막 백업이 ${bk}일 전입니다.`);
    if (A.collectWarnings) warn.push(...A.collectWarnings());
    if (warn.length) h += `<details class="warnline"><summary>${ic('alert')}<span>확인할 것 <b>${warn.length}</b>건</span><small class="muted">${warn[0].replace(/<[^>]+>/g, '').slice(0, 26)}…</small></summary><div class="warnbox">${warn.map((w) => `<div>${ic('alert')}<span>${w}</span></div>`).join('')}</div></details>`;
    if (A.homeMktHtml) h += A.homeMktHtml(); // 휴대폰: 시장 국면 한 줄
    { // PC 넓은 화면 셋째 칸: 보유 현황(비중 큰 순) + 최근 매매
      const rows = state.stocks.filter((x) => !x.temp).map((x) => ({ x, q: SM.stockSummary(x, state.settings) })).filter((o) => o.q.qty > 0).sort((a, b) => (b.q.valueKRW || 0) - (a.q.valueKRW || 0)), tv = rows.reduce((a, o) => a + (o.q.valueKRW || 0), 0), tr = recentTrades(4);
      if (rows.length) h += `<section class="card homeside nofold"><div class="row between"><h3>보유 현황</h3><small class="muted">비중 큰 순</small></div><div class="hsrows">${rows.slice(0, 8).map(({ x, q }) => `<button type="button" class="hsr" data-act="goStock" data-id="${esc(x.id)}"><b>${esc(x.name)}</b><span class="hsw"><i style="width:${tv && q.valueKRW ? Math.max(2, (q.valueKRW / tv) * 100) : 0}%"></i></span><span class="muted">${tv && q.valueKRW ? ((q.valueKRW / tv) * 100).toFixed(0) + '%' : '-'}</span><span class="${q.unrlRetKRW == null ? 'muted' : cls(q.unrlRetKRW)}">${q.unrlRetKRW == null ? '-' : fmtPct(q.unrlRetKRW)}</span></button>`).join('')}</div>${rows.length > 8 ? `<small class="muted">외 ${rows.length - 8}종목</small>` : ''}${tr.length ? `<h3>최근 매매</h3><div class="ptrs">${tradeRows(tr, 'goStock')}</div>` : ''}</section>`;
    }
    h += `</div>`;
    h += `<div id="paLineBox">${A.paHomeHtml ? A.paHomeHtml() : ''}</div>`; // 가상 계좌 한 줄: 1위·마지막 처리·다음 주문
    if (A.homeWideHtml) h += A.homeWideHtml(state, today); // 넓은 화면: 시장 · 보유 등락 · 일정/관심
    // 4) 다가오는 일정 한 줄
    const evs = SM.upcomingEvents(state, today, 45, 3);
    if (evs.length) { const e = evs[0]; h += `<button type="button" class="evline" data-act="goStock" data-id="${esc(e.stock.id)}"><span class="evk">${esc(e.ev.kind)}</span><span class="evt"><b>${esc(e.stock.name)}</b> ${esc(e.ev.title)}</span><small class="muted">${e.days === 0 ? '오늘' : e.days > 0 ? e.days + '일 후' : -e.days + '일 지남'}${evs.length > 1 ? ` · 외 ${evs.length - 1}건` : ''}</small></button>`; }
    return h;
  };

  /* ---------- 종목 화면 ---------- */
  const fd = (d) => String(d).slice(2).replace(/-/g, '.');   // 2026-10-01 → 26.10.01
  const qn = (x) => fmtNum(x, x % 1 ? 4 : 0);
  const SORTS = [['no', '번호순'], ['retDesc', '수익률 높은순'], ['retAsc', '수익률 낮은순'], ['priceAsc', '단가 낮은순'], ['priceDesc', '단가 높은순'], ['dateDesc', '최근 매수순']];
  const abtn = (act, icon, label, extra = '', attrs = '') => `<button type="button" class="ab ${extra}" data-act="${act}" ${attrs} title="${label}"><i>${ic(icon)}</i><span>${label}</span></button>`;
  A.foldAttr = (id, def) => `data-fold="${id}" ${(ui.folds && ui.folds[id] !== undefined ? ui.folds[id] : def) ? 'open' : ''}`; /* 접은 칸: 다시 그려도 펼친 상태 유지 */
  const section = (id, title, count, body, defOpen) => `<details class="card sec" data-sec="${id}" ${(ui.sec[id] !== undefined ? ui.sec[id] : defOpen !== false) ? 'open' : ''}><summary><span class="st">${title}</span>${count != null ? `<span class="count">${count}</span>` : ''}<span class="chev"></span></summary><div class="sec-b">${body}</div></details>`;

  // 배당 섹션 본문: 누적 요약 + 목록 + 기록 버튼
  function divBody(st, cur, us) {
    const list = st.dividends || [], tot = SM.dividendTotals([st]);
    const rows = list.slice().reverse().map((d) => {
      const net = d.gross - d.tax;
      const main = us ? `${fmtMoney(net, 'USD')} <small class="muted">(≈ ${fmtMoney(net * d.fx, 'KRW')})</small>` : `<b>${fmtMoney(net, 'KRW')}</b>`;
      const sub = `세전 ${fmtMoney(d.gross, cur)} · 세금 ${fmtMoney(d.tax, cur)}${us ? ' · 환율 ' + fmtNum(d.fx, 0) : ''}`;
      return `<div class="divrow"><span class="dd">${d.date}</span><span class="da">${us ? main : main} <small class="muted">${sub}</small>${d.note ? `<small class="dnote">${esc(d.note)}</small>` : ''}</span><button class="btn sm ghost" type="button" data-act="divDel" data-id="${d.id}" aria-label="배당 기록 삭제">${ic('x')}</button></div>`;
    }).join('');
    const years = Object.keys(tot.byYear).sort().reverse().map((y) => `<span class="chip">${y} ${fmtMoney(tot.byYear[y], 'KRW')}</span>`).join(' ');
    return `<div class="row between wrap"><div>${list.length ? `누적 수령(세후) <b>${fmtMoney(tot.netKRW, 'KRW')}</b> <small class="muted">· 세전 ${fmtMoney(tot.grossKRW, 'KRW')} · 세금 ${fmtMoney(tot.taxKRW, 'KRW')}</small>` : '<span class="muted">아직 배당 기록이 없습니다.</span>'}</div><button class="btn primary sm" type="button" data-act="divAdd">${ic('plus')}배당 기록</button></div>
      ${years ? `<div class="toolbar">${years}</div>` : ''}${rows ? `<div class="divlist">${rows}</div>` : ''}
      <p class="hint">배당금은 실현손익(매도 손익)에 섞지 않고 따로 집계합니다. 손익 화면에서 “실현손익 + 배당”으로 함께 볼 수 있습니다. 세금은 비워 두면 ${us ? '해외 15%' : '국내 15.4%'}로 계산하며 실제와 다르면 직접 입력하세요.</p>`;
  }

  // 종목 화면 위쪽 전환: 전체 보드 · 보유 종목 · 관심 종목
  const segHtml = (group) => { const nWatch = state.stocks.filter((x) => x.watch).length, nSold = state.stocks.filter(SM.isClosed).length, nHeld = state.stocks.length - nWatch - nSold, bd = (A.badgeN || 0) + (A.badgeB || 0); const b = (v, t, extra) => `<button class="${group === v ? 'on' : ''}" data-act="stockTab" data-v="${v}">${t}${extra || ''}</button>`; return `<div class="grpseg-wrap stopseg"><div class="seg2 grpseg">${b('held', '보유', ` <span class="count">${nHeld}</span>`)}${b('watch', '관심', ` <span class="count">${nWatch}</span>`)}${nSold || group === 'sold' ? b('sold', '청산', ` <span class="count">${nSold}</span>`) : ''}${b('rec', '추천', bd ? ` <span class="count hot">${bd}</span>` : '')}${b('find', '탐색')}</div></div>`; };
  /* 종목 상세로 이동한 뒤: 좁은 화면이면 ‘‹ 목록’ 줄이 위 고정 머리줄 바로 아래 오게, 아니면 맨 위로 */
  /* 상세로 들어가기 직전에 온 곳을 기억: 목록이면 스크롤 위치까지. 휴대폰 ‘뒤로’와 ‘‹ 목록’이 씀 */
  A.stkEnter = () => {
    if (document.getElementById('stkBack')) return; // 상세에서 다른 종목으로: 온 곳은 그대로
    const inList = ui.view === 'stocks' && ['held', 'watch', 'sold'].includes(ui.stockTab);
    ui.stkFrom = inList ? 'list' : ui.view === 'stocks' && ui.stockTab === 'rec' ? 'rec' : 'out'; ui.listY = inList || ui.stkFrom === 'rec' ? window.scrollY : 0;
  };
  A.focusDetail = () => { const b = !A.wideLayout() && document.getElementById('stkBack'); if (!b) { window.scrollTo(0, 0); return; } const hd = document.querySelector('header.top'), off = hd && getComputedStyle(hd).position === 'sticky' && hd.offsetParent ? hd.offsetHeight : 0; window.scrollTo(0, Math.max(0, b.getBoundingClientRect().top + window.scrollY - off - 6)); };
  A.renderers.stocks = function () {
    if (ui.stockTab === 'all') ui.stockTab = 'rec'; // 예전 ‘전체 보드’는 ‘추천’으로
    if (ui.stockTab === 'rec') return segHtml('rec') + (A.recHtml ? A.recHtml() : '<div id="todoCard" class="todobox"></div>');
    if (ui.stockTab === 'find') return segHtml('find') + (A.findHtml ? A.findHtml() : '');
    if (ui.stockTab === 'temp' && ui.temp) { const real = state.stocks.find((x) => x.market === 'KR' && String(x.code || '').trim() === String(ui.temp.code)); if (real) { ui.stockTab = real.watch ? 'watch' : 'held'; ui.stockId = real.id; ui.temp = null; } } // 임시 종목을 관심·보유로 넣었으면 그 종목으로
    const isTemp = ui.stockTab === 'temp' && !!ui.temp && ui.stockId === ui.temp.id;
    if (ui.stockTab === 'sold' && !state.stocks.some(SM.isClosed)) ui.stockTab = 'held';
    { const cs = curStock(); if (cs && ui.stockTab === 'sold' && !SM.isClosed(cs) && !cs.watch) ui.stockTab = 'held'; else if (cs && ui.stockTab === 'held' && SM.isClosed(cs) && ui.keepClosed !== cs.id) ui.stockTab = 'sold'; }
    const group = isTemp ? 'temp' : ui.stockTab === 'watch' ? 'watch' : ui.stockTab === 'sold' ? 'sold' : 'held';
    const G = isTemp ? [] : state.stocks.filter((x) => group === 'watch' ? !!x.watch : group === 'sold' ? SM.isClosed(x) : (!x.watch && !SM.isClosed(x)));
    let st = curStock();
    if (!isTemp && (!st || !G.includes(st))) { st = G[0] || null; ui.stockId = st ? st.id : null; }
    let h = segHtml(isTemp ? 'find' : group);
    /* 휴대폰·좁은 화면(1400px 미만)은 목록 화면과 상세 화면을 따로: 메뉴·탭·‘‹ 목록’으로 들어오면 목록만, 종목을 고르면 ‘‹ 목록 · 이전/다음’ 줄 + 상세만 */
    const narrow = !isTemp && !!st && !A.wideLayout(), listOnly = narrow && (group === 'watch' ? ui.watchOpen : ui.heldOpen) === true, fold = narrow && !listOnly;
    const backBar = (label, order) => { const n = order.length; let i = order.findIndex((x) => x.id === st.id); if (i < 0) i = 0; return `<div class="stkback" id="stkBack"><button type="button" class="btn sm sbl" data-act="stkList">‹ ${label} <span class="count">${n}</span></button>${n > 1 ? `<span class="sbnav"><button type="button" class="btn sm" data-act="stkStep" data-id="${order[(i - 1 + n) % n].id}" aria-label="이전 종목">‹</button><span class="sbpos">${i + 1} / ${n}</span><button type="button" class="btn sm" data-act="stkStep" data-id="${order[(i + 1) % n].id}" aria-label="다음 종목">›</button></span>` : ''}</div>`; };
    if (isTemp) h += `<div class="tempbar"><button class="btn sm" data-act="stockTab" data-v="find">‹ 검색</button><span class="muted">미리보기 · 아직 내 종목이 아닙니다(저장 안 됨)</span></div>`;
    else if (group === 'watch') h += fold ? backBar('관심 목록', A.watchOrder ? A.watchOrder(G) : G) : `<div class="stkside">${A.watchList(G)}</div>`; // 넓은 화면: 왼쪽 목록 · 오른쪽 상세(보유와 같은 배치)
    else if (group === 'sold' && fold) h += backBar('청산 목록', G);
    else if (group === 'sold') {
      const rows = G.map((st2) => { const tot = (st2.sales || []).reduce((a, x) => ({ p: a.p + (x.pnlKRW || 0), c: a.c + (x.costKRW || 0) }), { p: 0, c: 0 }), r = tot.c > 0 ? tot.p / tot.c : null, last = (st2.sales || []).map((x) => x.date).sort().pop() || ''; return `<button type="button" class="hrow ${st2.id === ui.stockId ? 'on' : ''}" data-act="tab" data-id="${st2.id}"><span class="hn"><b>${esc(st2.name)}</b><small class="muted"> ${esc(String(st2.code || ''))} · ${esc(fd(last))} 청산</small></span><span class="hp ${cls(tot.p)}">${fmtMoney(tot.p, 'KRW')}</span><span class="hr ${cls(r)}">${r != null ? fmtPct(r) : '-'}</span></button>`; });
      h += `<section class="card hlist"><div class="sec-h"><h2>청산한 종목 <span class="count">${G.length}</span></h2></div><p class="hint keep">전량 매도한 종목입니다. 기록은 그대로 남아 있고 손익 화면의 수익률에 계속 반영됩니다. 다시 사면 보유로 돌아갑니다.</p><button type="button" class="btn sm rvlink" data-act="goReview">청산 분석 보기 ›</button><div class="hhead"><span>종목</span><span>실현손익</span><span>수익률</span></div><div class="hrows">${rows.join('')}</div></section>`;
    } else {
      /* 보유 종목: 가로로 넘기는 칩 대신 세로 목록(종목 · 현재가 · 평가손익). 고르면 목록은 접혀 선택한 줄만 남고, ‘종목 바꾸기’로 다시 펼침 */
      const ent = SM.orderedList(state, 'held');
      let tVw = 0; for (const x of G) { const q = SM.stockSummary(x, state.settings); if (q.valueKRW != null) tVw += q.valueKRW; } // 비중 계산용(현재가 있는 종목 평가금 합)
      const nfmt = (v, us2) => (v == null ? '-' : (us2 ? '$' : '') + (+v).toLocaleString('en-US', { maximumFractionDigits: us2 ? 2 : 0 }));
      const row = (st2) => { const sm2 = SM.stockSummary(st2, state.settings), us2 = st2.market === 'US', r2 = sm2.unrlRetKRW, pr = st2.price; return `<button type="button" class="hrow ${st2.id === ui.stockId ? 'on' : ''}" data-act="tab" data-id="${st2.id}"><span class="hn"><b>${esc(st2.name)}</b>${us2 ? ' <small>US</small>' : ''}<small class="muted"> ${esc(String(st2.code || ''))}</small>${(() => { const q = A.heldScoreOf && A.heldScoreOf(st2); return q ? `<small class="hsc" title="후보 비교와 같은 참고 점수(100점) · 보유 ${q.n}종목 중 ${q.rank}위">${Math.round(q.sc)}점 · ${q.rank}위</small>` : ''; })()}</span><span class="hx hq">${fmtNum(sm2.qty, 0)}주</span><span class="hx ha">${nfmt(sm2.avg, us2)}</span><span class="hp">${pr ? nfmt(pr, us2) : '-'}${A.dayCell ? A.dayCell(st2) : ''}</span><span class="hx hv">${sm2.valueKRW != null ? fmtMoney(sm2.valueKRW, 'KRW') : '-'}</span><span class="hx hw">${sm2.valueKRW != null && tVw > 0 ? ((sm2.valueKRW / tVw) * 100).toFixed(1) + '%' : '-'}</span><span class="hr ${cls(r2)}">${r2 != null ? fmtPct(r2) : '-'}${sm2.unrlKRW != null && sm2.value != null ? `<small class="hamt">${(sm2.unrlKRW > 0 ? '+' : '') + fmtMoney(sm2.unrlKRW, 'KRW')}</small>` : ''}</span>${A.riskTag && !us2 ? A.riskTag(st2.code) : ''}${A.rankLine ? A.rankLine(st2) : ''}${A.planLine ? A.planLine(st2) : ''}</button>`; };
      const hs0 = ui.heldSort || '', bySc = hs0 === 'score' && A.heldScoreOf, dir = ui.heldDir === 'asc' ? -1 : 1, colOf = { // 보유 표 칸 제목 정렬: 값이 없으면 방향과 관계없이 맨 아래
        qty: (x) => SM.stockSummary(x, state.settings).qty, avg: (x) => SM.stockSummary(x, state.settings).avgKRW, price: (x) => (x.price ? +x.price : null),
        val: (x) => SM.stockSummary(x, state.settings).valueKRW, w: (x) => SM.stockSummary(x, state.settings).valueKRW, ret: (x) => SM.stockSummary(x, state.settings).unrlRetKRW, pnl: (x) => SM.stockSummary(x, state.settings).unrlKRW,
        score: (x) => (A.heldScoreOf ? (A.heldScoreOf(x) || { sc: null }).sc : null) }[hs0],
      ent2 = hs0 === 'name' ? ent.filter((e) => !e.sep).sort((x, y) => dir * String(y.st.name).localeCompare(String(x.st.name), 'ko'))
        : colOf && (hs0 !== 'score' || bySc) ? ent.filter((e) => !e.sep).map((e) => ({ e, v: colOf(e.st) })).sort((a, b) => (a.v == null) - (b.v == null) || dir * (b.v - a.v)).map((q) => q.e) : ent;
      const body = ent2.map((e) => (e.sep ? `<div class="hgrp">${esc(e.name || '그룹')}</div>` : row(e.st))).join('');
      // 보유 전체 평가손익(현재가가 있는 종목, 원화) — 매도 수수료·세금 전
      let tU = 0, tC = 0, tV = 0, miss = 0; for (const x of G) { const q = SM.stockSummary(x, state.settings); if (q.unrlKRW != null && q.valueKRW != null) { tU += q.unrlKRW; tC += q.costKRW; tV += q.valueKRW; } else miss++; }
      const tot = tC > 0 ? `<div class="htot"><span>보유 전체 평가손익</span><b class="${cls(tU)}">${(tU > 0 ? '+' : '') + fmtMoney(tU, 'KRW')}</b><b class="${cls(tU)}">${fmtPct(tU / tC)}</b><small class="muted">매입 ${fmtMoney(tC, 'KRW')} → 평가 ${fmtMoney(tV, 'KRW')}${miss ? ` · 현재가 없는 ${miss}종목 제외` : ''} · 매도 수수료·세금 전</small></div>` : '';
      if (fold) h += backBar('보유 목록', ent2.filter((e) => !e.sep).map((e) => e.st));
      else if (G.length) h += `<section class="card hlist hheld"><div class="sec-h"><h2>보유 종목 <span class="count">${G.length}</span></h2><div class="sec-tools"><button class="btn sm" data-act="addStock">${ic('plus')}종목</button><button class="btn sm" data-act="ordEdit" data-kind="held" title="순서·그룹 편집">⇅</button></div></div>${tot}<div class="hsort"><button type="button" class="chip ${!hs0 ? 'on' : 'off'}" data-act="heldSort" data-v="">내 순서</button><button type="button" class="chip ${hs0 === 'ret' ? 'on' : 'off'}" data-act="heldSort" data-v="ret">수익률순</button>${A.heldScoreOf ? `<button type="button" class="chip ${bySc ? 'on' : 'off'}" data-act="heldSort" data-v="score">점수순</button>` : ''}<small class="muted">${A.heldScoreBusy && A.heldScoreBusy() ? '점수 계산 중…' : '점수는 추천과 같은 참고용(100점)'}</small></div><div class="hhead">${[['name', '종목', ''], ['qty', '수량', 'hx'], ['avg', '평단', 'hx'], ['price', '현재가', ''], ['val', '평가금', 'hx'], ['w', '비중', 'hx'], ['ret', '평가손익', '']].map(([k, t, c]) => `<span class="${c}"><button type="button" class="hcol ${hs0 === k ? 'on' : ''}" data-act="heldSort" data-col="1" data-v="${k}" title="눌러서 정렬 · 다시 누르면 반대로">${t}${hs0 === k ? (ui.heldDir === 'asc' ? ' ▲' : ' ▼') : ''}</button></span>`).join('')}</div><div class="hrows">${body}</div></section>`;
      if (G.length && !fold) { // PC 옆 칸: 최근 매매 · 다가오는 일정(넓은 화면에서만 보임)
        const tr = recentTrades(6), evs = SM.upcomingEvents(state, todayStr(), 45, 0).slice(0, 4);
        h += `<section class="card pcside"><h3>최근 매매</h3>${tr.length ? `<div class="ptrs">${tradeRows(tr, 'tab')}</div>` : '<p class="muted">기록이 없습니다.</p>'}${evs.length ? `<h3>다가오는 일정</h3><div class="ptrs">${evs.map((e) => `<button type="button" class="ptr" data-act="tab" data-id="${esc(e.stock.id)}"><span class="ptd">${esc(String(e.ev.date).slice(2).replace(/-/g, '.'))}</span><span class="tag">${esc(e.ev.kind)}</span><b>${esc(e.stock.name)}</b><span class="ptq">${esc(e.ev.title || '')}</span></button>`).join('')}</div>` : ''}</section></div>`;
        h = h.replace('<section class="card hlist hheld">', '<div class="stkside"><section class="card hlist hheld">');
      }
      if (A.heldScoreKick) setTimeout(() => A.heldScoreKick(G), 0);
      if (A.planKick && !fold) setTimeout(() => A.planKick(G), 0);
      if (A.dayKick) setTimeout(() => A.dayKick(G), 0);
    }
    if (listOnly) return h.replace(/(<(?:button|div)[^>]*class="(?:hrow|wrow)) on"/g, '$1"'); // 상세가 없는 화면이라 ‘선택됨’ 색을 빼서 헷갈리지 않게
    if (!st) return h + (group === 'watch' || group === 'sold' ? '' : `<section class="card empty"><h2>보유 종목이 없습니다</h2><p><button class="btn primary" data-act="addStock">첫 종목 추가</button></p></section>`);
    const cur = SM.curOf(st), us = st.market === 'US';
    const sm = SM.stockSummary(st, state.settings);
    const realized = st.sales.reduce((a, s) => a + s.pnlKRW, 0);
    const age = SM.priceAge(st), pn = SM.priceNote(st);
    const links = SM.linksFor(state, st);
    const menuItems = ['<button data-act="editStock">종목 수정</button>', '<button data-act="splitAdj">액면분할 조정</button>', '<button data-act="simForStock">백테스트 해보기</button>',
      `<button data-act="collectToggle">${st.collect !== false ? '자동 수집 끄기 (현재 켜짐)' : '자동 수집 켜기 (공개 저장소)'}</button>`, st.watch ? '<button data-act="toHeld">보유 종목으로 이동</button>' : (!st.lots.length ? '<button data-act="toWatch">관심 종목으로 이동</button>' : ''),
      '<button class="danger" data-act="delStock">종목 삭제</button>'].join('') + (links.length ? `<div class="mlinks">${links.map((l) => A.linkA(SM.fillLink(l.url, st), esc(l.label) + ic('ext'), { cls: 'mlnk', lid: l.id, title: `${l.label} · ${st.name}` })).join('')}</div>` : ''); /* 휴대폰: 바로가기 링크는 ⋯ 안에 */
    const T = { trade: '', chart: '', info: '' };
    if (st.temp) h += `<section class="card stockhead temp"><div class="sh-top"><div class="sh-title"><b class="sh-name">${esc(st.name)}</b> <small class="muted">${esc(st.code)} · 국내</small></div><div class="sh-right"><span class="tprice">${st.price ? `<b>${fmtNum(st.price, 0)}</b><small class="muted"> 원 · ${esc(st.priceDate || '')} 종가</small>` : '<small class="muted">시세 읽는 중…</small>'}</span></div></div>
      <div class="sh-sub">${links.map((l) => A.linkA(SM.fillLink(l.url, st), esc(l.label) + ic('ext'), { cls: 'lnk', lid: l.id, title: `${l.label} · ${st.name}` })).join('')}</div></section>`;
    else h += `<section class="card stockhead${!st.watch && ui.dTab === 'chart' ? ' slim' : ''}"><div class="sh-top"><div class="sh-title"><b class="sh-name">${esc(st.name)}</b> <small class="muted">${esc(st.code)} · ${us ? '해외 USD' : '국내 KRW'}</small></div>
      <div class="sh-right"><label class="px">현재가<input class="inp" data-change="price" value="${st.price == null ? '' : st.price}" inputmode="decimal" placeholder="입력"></label>${st.market === 'KR' ? `<button type="button" class="btn sm" data-act="priceRefresh" data-id="${st.id}" title="이 종목의 현재가 새로고침(자동 수집 종가 + 시세 서버)" aria-label="현재가 새로고침">⟳</button>${(() => { const cv = A.cnView ? A.cnView(String(st.code || '').trim()) : { on: false }; return `<button type="button" class="btn sm upd" data-act="collectStock" data-id="${st.id}" data-code="${esc(String(st.code || '').trim())}" data-label="자료 업데이트" title="이 종목의 시세·수급·영업이익·공시를 지금 새로 받습니다(다른 종목은 받지 않음)" ${A.cn && A.cn.busy ? 'aria-busy="true"' : ''}>${cv.on ? esc(cv.short) : '자료 업데이트'}</button>`; })()}` : ''}
      ${us ? `<label class="px">환율<input class="inp" data-change="fxNow" value="${state.settings.fxNow}" inputmode="decimal"></label>` : ''}
      <button class="btn sm editbtn" type="button" data-act="editStock" aria-label="종목 수정 (이름·종목코드·시장)">${ic('edit')}수정</button>
      <details class="menu"><summary aria-label="더보기">${ic('more')}</summary><div class="menu-body">${menuItems}</div></details></div></div>
      <div class="sh-sub"><small class="${pn.stale ? 'stale' : 'muted'}">${st.price ? '현재가 ' + pn.text : pn.text}</small>${A.dayHead && !st.watch ? A.dayHead(st) : ''}
        ${links.map((l) => A.linkA(SM.fillLink(l.url, st), esc(l.label) + ic('ext'), { cls: 'lnk', lid: l.id, title: `${l.label} · ${st.name}` })).join('')}</div>
      ${st.watch ? A.watchCards(st) : `<div class="shslim"><span><b>${qn(sm.qty)}</b>주</span><span>평단 <b>${fmtMoney(sm.avg, cur)}</b></span>${sm.value != null ? `<span>${money(sm.unrlKRW, 'KRW')} <small>${pct(sm.unrlRetKRW)}</small></span>` : ''}</div><div class="cards">
        <div class="stat"><span>보유 수량</span><b>${qn(sm.qty)}주</b></div>
        <div class="stat"><span>전체 평단가</span><b>${fmtMoney(sm.avg, cur)}</b><small>수수료 포함 ${fmtMoney(sm.avgInclFee, cur)}${us && sm.avgKRW ? ` · 원화 ${fmtMoney(sm.avgKRW, 'KRW')}` : ''}</small></div>
        <div class="stat"><span>총 매입금</span><b>${fmtMoney(sm.cost, cur)}</b>${us ? `<small>${fmtMoney(sm.costKRW, 'KRW')}</small>` : ''}</div>
        <div class="stat wide2"><span>평가손익${us ? ' (원화)' : ''}</span><b>${sm.value != null ? money(sm.unrlKRW, 'KRW') + ' <small>' + pct(sm.unrlRetKRW) + '</small>' : '<span class="muted">-</span>'}</b>${us && sm.value != null ? `<small>달러 ${money(sm.unrl, 'USD')} ${pct(sm.unrlRet)}</small>` : ''}</div>
        <div class="stat"><span>누적 실현손익</span><b>${money(realized, 'KRW')}</b><small>${st.sales.length}건</small></div>
      </div>`}</section>`;
    /* 종목 상세 3탭: 매매·보유 / 전략 차트 / 투자정보(임시 종목은 전략 차트·투자정보만) */
    const DT = st.temp ? [['chart', '전략 차트'], ['info', '투자정보']] : [['trade', st.watch ? '매매 계획' : '매매·보유'], ['chart', '전략 차트'], ['info', '투자정보']];
    let dt = ui.dTab; if (!DT.some((x) => x[0] === dt)) dt = st.temp || st.watch ? 'chart' : 'trade';
    const sm0 = st.temp ? null : SM.stockSummary(st, state.settings);
    const dockH = `<div class="dock" role="toolbar" aria-label="빠른 기록">${st.temp ? `<button class="btn" data-act="tempWatch">${ic('plus')}관심에 넣기</button><button class="btn primary" data-act="tempBuy">${ic('plus')}보유 매수 기록</button>` : st.watch ? `${A.manualPaperOn() || A.hasManualPaper(st) ? `<button class="btn paperbtn" data-act="paperBuy">${ic('plus')}가상 매수</button>` : ''}<button class="btn primary" data-act="addLot">${ic('plus')}실제 매수 기록</button>` : `<button class="btn primary buy" data-act="addLot">${ic('plus')}매수</button><button class="btn sell" data-act="openSell" ${sm0 && sm0.qty > 0 ? '' : 'disabled'}>매도</button>`}</div>`;
    h += `<div class="dbar"><div class="dtabs" role="tablist" aria-label="종목 보기">${DT.map(([k, l]) => `<button type="button" role="tab" class="${dt === k ? 'on' : ''}" aria-selected="${dt === k}" data-act="dTab" data-v="${k}">${l}</button>`).join('')}</div>${dockH}</div>`; // PC에서는 탭 옆에 매수·매도 버튼, 휴대폰에서는 아래 고정
    if (!st.temp && !st.watch && A.sellWhy) T.trade += A.sellWhy(st.id);
    if (!st.temp) T.trade += `<section class="card ladder" data-ladder="${st.id}"><h2>가격 사다리 <small class="muted">어디서 사고 어디서 팔지</small></h2><p class="muted">계산하는 중…</p></section>`;
    const cycleCard = `<section class="card cyclecard" data-cycle="${st.id}" ${(A.stratsFor ? A.stratsFor(st) : (st.strats || []).filter((q) => q.cfg)).length ? '' : 'hidden'}><h2>사이클 <small class="muted">전략이 시작해서 끝내는 한 덩어리</small></h2><p class="muted">계산하는 중…</p></section>`;
    const fitCard = A.fitHtml && st.market === 'KR' ? A.fitHtml(st) : '';

    if (st.watch) {
      T.trade += `<section class="card promo"><div class="row between wrap"><div><b>관심 종목입니다</b><div class="hint keep">실제로 사면 아래 <b>실제 매수 기록</b>을 누르세요(보유 종목으로 이동). 전략 연습·검증은 <b>손익 › 자동 가상 계좌</b>가 매일 대신 합니다(이 종목에서 거래하면 여기 기록이 보임).</div></div></div></section>`;
      T.chart += (A.chartSection ? A.chartSection(st) : '') + fitCard + cycleCard; // 관심 종목: 차트 + 전략 찾기
    } else {
    /* 매수 순번 목록 (작은 리스트) */
    const all = st.lots.slice();
    const heldN = all.filter((l) => SM.lotRem(st, l) > 0).length;
    let rows = all.filter((l) => ui.showSold || SM.lotRem(st, l) > 0).map((l) => ({ l, v: SM.lotView(st, l, state.settings) }));
    const retKey = (x) => (x.v.retKRW == null ? null : x.v.retKRW);
    const cmpNull = (fn) => (a, b) => { const x = fn(a), y = fn(b); return x == null ? (y == null ? 0 : 1) : y == null ? -1 : x - y; };
    const sorters = {
      no: (a, b) => a.l.no - b.l.no, retDesc: cmpNull((x) => (retKey(x) == null ? null : -retKey(x))), retAsc: cmpNull(retKey),
      priceAsc: (a, b) => a.l.price * (a.l.fx || 1) - b.l.price * (b.l.fx || 1), priceDesc: (a, b) => b.l.price * (b.l.fx || 1) - a.l.price * (a.l.fx || 1),
      dateDesc: (a, b) => (a.l.date < b.l.date ? 1 : a.l.date > b.l.date ? -1 : b.l.no - a.l.no),
    };
    rows.sort(sorters[ui.lotSort] || sorters.no);
    const selLots = all.filter((l) => ui.selected.has(l.id) && SM.lotRem(st, l) > 0);
    let selBar = '';
    if (selLots.length) {
      const q = selLots.reduce((a, l) => a + SM.lotRem(st, l), 0);
      const amt = selLots.reduce((a, l) => a + SM.lotRem(st, l) * l.price, 0);
      const amtF = selLots.reduce((a, l) => a + SM.lotRem(st, l) * (l.price + SM.lotFeePerShare(l)), 0);
      const avg = amt / q, avgF = amtF / q;
      selBar = `<div class="selbar">선택 ${selLots.map((l) => l.no + '번').join('·')} · <b>${qn(q)}주</b> · 평단 <b>${fmtMoney(avg, cur)}</b> <small>(수수료 포함 ${fmtMoney(avgF, cur)})</small>${st.price ? ` · 현재가 대비 ${pct((st.price - avgF) / avgF)}` : ''}</div>`;
    }
    T.trade += `<section class="card"><div class="sec-h"><h2>매수 순번 <span class="count">${heldN}</span></h2>
      <div class="sec-tools"><div class="seg2"><button class="${!ui.showSold ? 'on' : ''}" data-act="lotFilter" data-v="held">보유</button><button class="${ui.showSold ? 'on' : ''}" data-act="lotFilter" data-v="all">전체</button></div>
      <select class="inp sm" data-change="lotSort" aria-label="정렬">${opts(SORTS, ui.lotSort)}</select></div></div>
      <div class="toolbar"><button class="btn primary sm" data-act="addLot">${ic('plus')}매수</button><button class="btn sm" data-act="mergeSel" ${selLots.length < 2 ? 'disabled' : ''}>병합</button><button class="btn sm accent" data-act="openSell" ${sm.qty > 0 ? '' : 'disabled'}>매도·시뮬레이션</button><span class="grow"></span>${rows.some((r) => r.v.rem > 0) ? `<button class="btn sm ghost" data-act="selAll">${selLots.length ? '선택 해제' : '전체 선택'}</button>` : ''}</div>
      ${selBar}
      <div class="lots" role="list">
        <div class="lhead"><span></span><span>순번</span><span>매수일</span><span>수량 · 단가</span><span>수익률</span><span>평가손익</span><span></span></div>
        ${rows.length ? rows.map((r) => lotRow(st, r.l, r.v, cur, us)).join('') : `<div class="lempty">매수 기록이 없습니다. “매수” 버튼을 눌러 첫 순번을 기록하세요.</div>`}
      </div>
      <p class="hint">줄을 누르면 수수료·메모·수정/삭제가 펼쳐집니다. 수익률은 매수 수수료 포함 원가 기준이고 매도 비용은 매도/시뮬레이션에서 반영됩니다.${us ? ' 해외주식은 원화(환율 반영) 기준입니다.' : ''}${(st.splits || []).length ? ` 액면분할 조정: ${st.splits.map((x) => x.date + ' ×' + +x.ratio.toFixed(6)).join(', ')}` : ''}</p></section>`;

    /* 차트: 가격·지표·수급 */
    T.chart += (A.chartSection ? A.chartSection(st) : '') + fitCard + cycleCard;

    /* 매도 기록 */
    T.trade += section(st.sales.length ? 'sales' : 'sales0', '매도 기록', st.sales.length, st.sales.length
      ? `<div class="slist">${st.sales.slice().reverse().map((s) => saleRow(st, s, cur, us)).join('')}</div><p class="hint">삭제하면 해당 순번의 잔여 수량이 원래대로 돌아옵니다.</p>`
      : '<p class="muted">아직 매도 기록이 없습니다.</p>', !!st.sales.length);
    }

    /* 가상 매매 / 분할 매수 계획 */
    /* 배당 */
    if (!st.temp && !(st.watch && !(st.dividends || []).length)) T.trade += section('div', '배당 <small class="muted">수령 기록</small>', (st.dividends || []).length, divBody(st, cur, us), false);

    if (!st.temp) { const pa = A.paStockHtml ? A.paStockHtml(st) : ''; if (st.watch) T.trade = pa + T.trade; else T.trade += pa; } // 가상 매매는 자동 가상 계좌 하나로: 이 종목 기록
    if (!st.temp && (A.manualPaperOn() || A.hasManualPaper(st))) { const ps = section('paper', `수동 가상 매매 <small class="muted">${A.manualPaperOn() ? '직접 입력하는 시험' : '예전 기록'}</small>`, st.paper.lots.length + st.paper.sales.length, A.paperBody ? A.paperBody(st) : '', A.manualPaperOn() && !!st.watch); if (st.watch && A.manualPaperOn()) T.trade = ps + T.trade; else T.trade += ps; }
    if (!st.temp) T.trade += section('plan', '분할 매수 계획 <small class="muted">가격별 단계</small>', (st.plan || []).filter((p) => !p.done).length, A.planBody ? A.planBody(st) : '', !!st.watch);

    /* 이 종목에 적용한 전략: 어떤 전략으로 샀는지(매도 신호가 나왔을 때 확인) */
    if (!st.temp) T.chart += section('strat', '적용 전략 <small class="muted">이 종목을 공략한 전략과 매수·매도 조건</small>', (st.strats || []).length, `<div class="row"><button type="button" class="btn sm" data-act="stratAttach">＋ 전략 연결 (선택)</button></div>${(st.strats || []).length ? A.rankSort((st.strats || []).map((q, i) => ({ q, i })), (o) => o.q.id, (o) => o.q.cfg).map(({ q, i }) => `<div class="stratcard"><div class="row between wrap"><b>${A.rankMark(q.id, false, q.cfg)}${esc(q.name)}</b><span class="row gap"><button type="button" class="btn sm" data-act="stratCompare" data-i="${i}" title="이 전략으로 기록한 내 매수(실제·가상)를 시뮬레이션과 비교">시뮬과 비교</button><button type="button" class="btn sm" data-act="stratOpenSim" data-i="${i}" title="이 전략을 시뮬레이션에서 열기">시뮬레이션으로 열기</button><button type="button" class="btn sm danger" data-act="stratDel" data-i="${i}">연결 해제</button></span></div><div class="sigdet muted" data-sig="${st.id}" data-si="${i}">매도 신호 확인 중…</div><p class="hint"><b>매수</b> ${esc(q.entries || '-')}<br><b>매도</b> ${esc(q.exits || '-')}</p><small class="muted">${new Date(q.addedAt || Date.now()).toLocaleDateString('ko-KR')} 기록${(q.cycles || []).length ? ' · 사이클 ' + q.cycles.map(esc).join(', ') : ''} · 이 종목 매수 ${st.lots.filter((l) => l.strat && (q.id ? l.strat.id === q.id : l.strat.name === q.name)).length}건에 연결</small></div>`).join('') : '<p class="muted">아직 연결된 전략이 없습니다(꼭 필요하지는 않습니다). 위 버튼으로 저장된 전략을 직접 연결하거나, 시뮬레이션에서 사이클을 펼쳐 “보유로 입력” 또는 “관심에 추가”를 누르면 전략이 함께 기록됩니다.</p>'}`, (st.strats || []).length > 0);

    /* 자동 수집 자료 (공시·뉴스·재무·시세) */
    if (st.market === 'KR') T.info += section('co', '회사 정보 <small class="muted">업종·크기·가격 수준</small>', null, '<div id="coBody"><p class="muted">불러오는 중…</p></div>');
    T.info += section('auto', '공시 · 뉴스 · 재무 <small class="muted">자동 수집</small>', null, A.autoBody ? A.autoBody(st) : '');

    /* 일정 */
    const evs = (st.events || []).slice();
    if (!st.temp) T.info += section('events', '일정 <small class="muted">실적·배당·주총</small>', evs.length, `
      ${evs.length ? `<ul class="evlist">${evs.map((e) => { const d = SM.daysBetween(todayStr(), e.date); return `<li class="${d < 0 ? 'past' : d <= 3 ? 'soon' : ''}"><span class="evd">${e.date}</span><span class="evk">${esc(e.kind)}</span><span class="grow">${esc(e.title)} <small class="muted">${d === 0 ? '오늘' : d > 0 ? d + '일 후' : -d + '일 지남'}</small></span><button class="ab danger" data-act="delEvent" data-id="${e.id}" title="삭제"><i>${ic('trash')}</i></button></li>`; }).join('')}</ul>` : '<p class="muted">직접 등록한 일정이 없습니다.</p>'}
      <div id="evAuto"></div>
      <div class="evform"><input type="date" id="evDate" class="inp" value="${todayStr()}"><select id="evKind" class="inp">${EVENT_KINDS.map((k) => `<option>${k}</option>`).join('')}</select><input id="evTitle" class="inp" placeholder="예: 3분기 실적 발표"><button class="btn primary sm" data-act="addEvent">추가</button></div>`);

    /* 종목 메모 */
    const mkey = 'stock_' + st.id;
    if (!st.temp) T.info += section('memo', '종목 메모', null, `<div class="row between wrap"><div class="grow">${noteLine(mkey) || '<span class="muted">투자 아이디어, 체크할 것 등을 적어 두세요 (서식·표·사진 가능).</span>'}</div><div class="row gap">${noteBtn(mkey, true)} ${state.noteIdx[mkey] ? `<button class="btn sm" data-act="noteEdit" data-key="${mkey}">수정</button>` : ''}</div></div>`);

    /* 매매 일지 */
    const tl = [];
    st.lots.forEach((l) => tl.push({ type: 'lot', date: l.date, lot: l }));
    st.sales.forEach((s) => tl.push({ type: 'sale', date: s.date, sale: s }));
    tl.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const shown = ui.journalOnly ? tl.filter((r) => state.noteIdx[(r.type === 'lot' ? 'lot_' + r.lot.id : 'sale_' + r.sale.id)]) : tl;
    if (!st.temp && st.lots.length + st.sales.length) T.trade += section('journal', '매매 일지 <small class="muted">복기</small>', tl.length, `<div class="row between wrap"><button type="button" class="btn sm primary" data-act="reasons">${ic('note')}사유 모아보기</button><label class="chk"><input type="checkbox" data-change="journalOnly" ${ui.journalOnly ? 'checked' : ''}> 사유가 있는 것만</label></div>
      ${shown.length ? shown.map((r) => {
        const key = r.type === 'lot' ? 'lot_' + r.lot.id : 'sale_' + r.sale.id;
        return `<div class="tl"><div class="tl-h"><span class="tl-d">${fd(r.date)}</span> ${r.type === 'lot' ? `<span class="tag buy">매수 ${r.lot.no}번</span> ${qn(r.lot.qty)}주 @${fmtNum(r.lot.price, us ? 2 : 0)}` : `<span class="tag sell">매도</span> ${qn(r.sale.qty)}주 @${fmtNum(r.sale.price, us ? 2 : 0)} · ${money(r.sale.pnlKRW, 'KRW')} ${pct(r.sale.costKRW > 0 ? r.sale.pnlKRW / r.sale.costKRW : null)}`}</div>${noteLine(key)}<div class="tl-b">${noteBtn(key, true)} ${state.noteIdx[key] ? `<button class="btn sm" data-act="noteEdit" data-key="${key}">수정</button>` : ''}</div></div>`;
      }).join('') : '<p class="muted">표시할 기록이 없습니다.</p>'}`);
    h += `<div class="dpane" data-pane="${dt}">${T[dt]}</div>`;
    /* 엄지로 누르기 쉬운 아래 고정 버튼 */
    return h;
  };

  function lotRow(st, l, v, cur, us) {
    const done = v.rem <= 0;
    const days = SM.daysBetween(l.date, todayStr());
    const sold = SM.lotSold(st, l.id) > 0;
    const key = 'lot_' + l.id, has = !!state.noteIdx[key];
    const open = ui.openLots.has(l.id);
    const retV = us ? v.retKRW : v.ret;
    const chip = done ? '<span class="chip off">완료</span>' : retV != null ? `<span class="chip ${retV >= 0 ? 'up' : 'down'}">${fmtPct(retV)}</span>` : '<span class="muted">-</span>';
    const pnl = done || v.unrl == null ? '<span class="muted">-</span>' : money(us ? v.unrlKRW : v.unrl, 'KRW');
    const acts = [
      abtn('note', 'note', has ? '사유 보기' : '사유 쓰기', has ? 'on' : '', `data-key="${key}"`),
      abtn('lotChart', 'bars', '매수 시점 차트', '', `data-id="${l.id}"`),
      abtn('editLot', 'edit', '수정', '', `data-id="${l.id}"`),
      !sold && l.qty > 1 ? abtn('splitLot', 'scissors', '분할', '', `data-id="${l.id}"`) : '',
      l.parts && !sold ? abtn('unmerge', 'undo', '병합취소', '', `data-id="${l.id}"`) : '',
      !sold ? abtn('delLot', 'trash', '삭제', 'danger', `data-id="${l.id}"`) : '',
    ].join('');
    return `<div class="lrow ${done ? 'done' : ''} ${open ? 'open' : ''}" role="listitem" data-act="lotToggle" data-id="${l.id}">
      <label class="lchk">${done ? '' : `<input type="checkbox" data-change="selLot" data-id="${l.id}" ${ui.selected.has(l.id) ? 'checked' : ''} aria-label="${l.no}번 선택">`}</label>
      <b class="lno">${l.no}번${l.parts ? ' <small class="tag">병합</small>' : ''}${SM.lotStrats(l).slice(0, 2).map((x) => ` <small class="tag stratag" title="사용 전략: ${esc(x.name)}${x.cycle ? ' · 사이클 ' + esc(x.cycle) : ''}">${esc(x.name.length > 10 ? x.name.slice(0, 10) + '…' : x.name)}</small>`).join('')}${SM.lotStrats(l).length > 2 ? ` <small class="tag stratag" title="${esc(SM.lotStrats(l).map((x) => x.name).join(' · '))}">+${SM.lotStrats(l).length - 2}</small>` : ''}${has ? ` <button type="button" class="nmark" data-act="note" data-key="${key}" title="사유 보기" aria-label="${l.no}번 사유 보기">${ic('note')}</button>` : ''}</b>
      <span class="ldate">${fd(l.date)}<small class="muted"> · ${days}일</small></span>
      <span class="lqty">${done ? '<span class="muted">매도완료</span>' : `<b>${qn(v.rem)}주</b>${v.rem !== l.qty ? `<small class="muted">/${qn(l.qty)}</small>` : ''}`} <span class="muted">@${fmtNum(l.price, us ? 2 : 0)}</span></span>
      <span class="lret">${chip}</span><span class="lpnl">${pnl}</span>
      <span class="acts">${acts}</span>
      <div class="ldet">${SM.lotStrats(l).length ? `${SM.lotStrats(l).length > 1 ? '주 전략' : '전략'} ${SM.lotStrats(l).map((x, k) => `${k === 1 ? ' · 참고 ' : k > 1 ? ', ' : ''}<b>${esc(x.name)}</b>${x.cycle ? ' (사이클 ' + esc(x.cycle) + ')' : ''}${x.ver ? (() => { const q = (st.strats || []).find((s2) => (x.id ? s2.id === x.id : s2.name === x.name)), now = q && q.cfg ? SM.cfgVer(q.cfg) : ''; return ` <small class="muted" title="살 때의 전략 설정 버전(지문). 설정을 고치면 달라집니다">v${esc(x.ver.slice(0, 6))}${now && now !== x.ver ? ' · 지금 설정과 다름' : ''}</small>`; })() : ''}`).join('')} · ` : ''}수수료 ${fmtMoney(l.fee, cur)} · 수수료 포함 단가 ${fmtMoney(l.price + SM.lotFeePerShare(l), cur)}${us ? ` · 매수환율 ${fmtNum(l.fx, 2)}${!done && v.ret != null ? ` · 달러 기준 ${fmtPct(v.ret)}` : ''}` : ''}${l.note ? ` · ${esc(l.note)}` : ''}${(l.why || []).length ? `<div class="lwhy"><b>매수 사유(자동)</b>${l.why.map((w) => `<div>· <b>${esc(w.name)}</b>: ${esc(w.text)}${w.asOf ? ` <small class="muted">(${esc(w.asOf)} 종가 기준)</small>` : ''}</div>`).join('')}</div>` : ''}${has ? `<div class="nprev">${esc(state.noteIdx[key].t)}</div>` : ''}</div>
    </div>`;
  }

  function saleRow(st, s, cur, us) {
    const key = 'sale_' + s.id, has = !!state.noteIdx[key];
    const r = s.costKRW > 0 ? s.pnlKRW / s.costKRW : null;
    return `<div class="srow"><span class="sd">${fd(s.date)}</span><span class="sq"><b>${qn(s.qty)}주</b> <span class="muted">@${fmtNum(s.price, us ? 2 : 0)}${us ? ` (환율 ${fmtNum(s.fx, 0)})` : ''}</span></span>
      <span class="sl muted">${s.lines.map((l) => `${l.lotNo}번×${qn(l.qty)}`).join(', ')}</span>
      <span class="sr"><span class="chip ${r >= 0 ? 'up' : 'down'}">${fmtPct(r)}</span> ${money(s.pnlKRW, 'KRW')}</span>
      <span class="acts inline">${abtn('note', 'note', has ? '사유 보기' : '사유 쓰기', has ? 'on' : '', `data-key="${key}"`)}${abtn('delSale', 'trash', '삭제', 'danger', `data-id="${s.id}"`)}</span></div>`;
  }

  /* ---------- 종목/순번 폼 ---------- */
  function stockForm(st) {
    const watch = st ? !!st.watch : ui.stockTab === 'watch';
    openModal(`<h3>${st ? (watch ? '관심 종목 수정' : '종목 수정') : (watch ? '관심 종목 추가' : '종목 추가')}</h3>
      <label>종목명 <small class="muted">(국내 종목은 이름·초성으로 검색)</small><input name="name" value="${esc(st ? st.name : '')}" required placeholder="예: 한국전력, 산일, ㅅㅇㅈㄱ" data-suggest="name" autocomplete="off"></label>
      <div class="suggest" id="stSuggest" hidden></div>
      <label>종목코드/티커 (선택)<input name="code" value="${esc(st ? st.code : '')}" placeholder="국내 6자리 코드(예: 015760) / 해외 티커(예: AAPL)" data-suggest="code" autocomplete="off" autocapitalize="characters"></label>
      <div class="codehint" id="stCodeHint" aria-live="polite"></div>
      <label>시장<select name="market" data-seg ${st && st.lots.length ? 'disabled' : ''}>${opts([['KR', '국내 (원화)'], ['US', '해외 (달러, 환율 기록)']], st ? st.market : 'KR')}</select></label>
      ${watch ? `<label>목표 매수가 (선택)<input name="target" value="${st && st.target ? st.target : ''}" inputmode="decimal" placeholder="이 가격 이하면 사고 싶다"></label>` : ''}
      ${st && st.lots.length ? '<p class="hint">매수 기록이 있는 종목은 시장을 바꿀 수 없습니다.</p>' : ''}
      <div class="btns"><button class="btn primary" type="submit">저장</button><button class="btn" type="button" data-act="closeModal">취소</button></div>`, (fd) => {
      const name = String(fd.get('name') || '').trim();
      if (!name) return toast('종목명을 입력하세요', true);
      let code = String(fd.get('code') || '').trim();
      if (fd.get('market') === 'KR' && code) code = code.toUpperCase(); // 국내 코드는 대문자(예: 0126Z0)
      if (fd.get('market') === 'KR' && code && !/^[0-9A-Z]{6}$/.test(code) && !confirm(`국내 종목코드는 6자리(숫자·영문 대문자)입니다. “${code}”는 가격이 아닌가요?\n이대로 저장하면 자동 수집 대상에서 빠집니다. 그래도 저장할까요?`)) return;
      const target = fd.has('target') && String(fd.get('target')).trim() !== '' ? num(fd.get('target')) : null;
      if (st) { st.name = name; st.code = code; if (!st.lots.length) st.market = fd.get('market'); if (fd.has('target')) st.target = target; }
      else { const ns = SM.newStock({ name, code, market: fd.get('market'), watch }); if (watch) ns.target = target; state.stocks.push(ns); ui.stockId = ns.id; ui.heldOpen = false; ui.watchOpen = false; if (ns.market === 'KR' && /^[0-9A-Z]{6}$/.test(code)) setTimeout(() => toast('자동 수집이 기본으로 켜져 있습니다. 설정 › 자동 수집에서 “수집 대상 반영”을 누르면 시세·수급이 수집됩니다(종목 ⋯ 메뉴에서 끌 수 있음).'), 300); }
      save(); closeModal(); render();
    });
  }

  /* 매수 입력 미리보기: 저장 전에 평단·총액·손익분기·하락 시나리오를 보여줍니다 */
  function lotPrevHtml(st, res, qtyNote) {
    const cur = SM.curOf(st), us = st.market === 'US';
    const edit = res.editing;
    let h = `<div class="prev-h">${ic('info')}<b>저장 전 미리보기</b><small>${edit ? '수정 전 → 수정 후' : '이번 매수를 반영하면'}</small></div>`;
    if (qtyNote) h += `<p class="prev-note">${esc(qtyNote)}</p>`;
    if (!res.ok) return h + `<p class="muted prev-empty">${esc(res.msg)}</p>`;
    const b = res.before, a = res.after, ch = res.change;
    const row = (label, before, after, sub, cls) => `<div class="prow ${cls || ''}"><span class="pl">${label}</span><span class="b">${before}</span><span class="ar">${ic('chevR')}</span><span class="a">${after}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
    const dash = '<span class="muted">-</span>';
    const chip = (v) => (v == null ? '' : `<span class="chip neu">${fmtPct(v)}</span>`);
    h += `<div class="prow head"><span></span><span class="b">${edit ? '수정 전' : '현재'}</span><span></span><span class="a">${edit ? '수정 후' : '매수 후'}</span></div>`;
    h += row('보유 수량', b.qty > 0 ? qn(b.qty) + '주' : dash, qn(a.qty) + '주', ch.qty ? `${ch.qty > 0 ? '+' : ''}${qn(ch.qty)}주` : '');
    h += row('평단가', b.avg != null ? fmtMoney(b.avg, cur) : dash, `${fmtMoney(a.avg, cur)} ${chip(ch.avg)}`);
    h += row('수수료 포함', b.avgInclFee != null ? fmtMoney(b.avgInclFee, cur) : dash, fmtMoney(a.avgInclFee, cur));
    if (us) h += row('원화 평단', b.avgKRW != null ? fmtMoney(b.avgKRW, 'KRW') : dash, fmtMoney(a.avgKRW, 'KRW'), `매수 환율 ${fmtNum(res.buy.fx, 2)} 반영`);
    h += row('총 매입금', b.qty > 0 ? fmtMoney(b.cost, cur) : dash, fmtMoney(a.cost, cur), `${edit ? '변화' : '이번 매수'} ${ch.cost >= 0 ? '+' : ''}${fmtMoney(ch.cost, cur)}`);
    h += `<div class="prow sum"><span class="pl">이번 매수 금액</span><span class="a wide">${fmtMoney(res.buy.total, cur)}</span><small>${fmtMoney(res.buy.gross, cur)} + 수수료 ${fmtMoney(res.buy.fee, cur)} (${res.feeAuto ? '설정 요율로 자동' : '직접 입력'})${us ? ` · 약 ${fmtMoney(res.buy.totalKRW, 'KRW')}` : ''}</small></div>`;
    const be = res.breakEven;
    h += row('손익분기 매도가', be.before && b.qty > 0 ? fmtMoney(be.before, cur) : dash, fmtMoney(be.after, cur), `매도 수수료·세금 반영${res.riseNeeded != null ? (res.riseNeeded > 0 ? ` · 현재가에서 <b>${fmtPct(res.riseNeeded)}</b> 올라야 본전` : ` · 현재가가 손익분기보다 <b>${(Math.abs(res.riseNeeded) * 100).toFixed(1)}%</b> 높음`) : ''}${us ? ' · 환율 변동 제외' : ''}`);
    const refTxt = res.refIsBuy ? `이번 매수가 ${fmtNum(res.refPrice, us ? 2 : 0)}` : `현재가 ${fmtNum(res.refPrice, us ? 2 : 0)}`;
    h += row('평가손익', b.qty > 0 ? money(res.unrl.before, 'KRW') : dash, money(res.unrl.after, 'KRW'), `${refTxt} 기준${res.refIsBuy ? ' (현재가 미입력)' : ''}`);
    const lossB = res.unrl.before - res.down10.before, lossA = res.unrl.after - res.down10.after;
    h += row('10% 하락 시', b.qty > 0 ? money(res.down10.before, 'KRW') : dash, money(res.down10.after, 'KRW'), `${fmtNum(res.down10.price, us ? 2 : 0)}로 하락 · 줄어드는 금액 ${b.qty > 0 ? fmtMoney(lossB, 'KRW') + ' → ' : ''}<b>${fmtMoney(lossA, 'KRW')}</b>${b.qty > 0 && lossA > lossB ? ` (+${fmtMoney(lossA - lossB, 'KRW')})` : ''}`);
    h += `<p class="hint prev-foot">평단이 낮아져도 이미 난 손실이 줄어드는 것은 아니고, 투입금이 늘어난 만큼 이후 가격 변동의 영향도 커집니다.${us ? ' 평가손익은 현재 환율 ' + fmtNum(state.settings.fxNow, 0) + '원 기준 원화입니다.' : ''}</p>`;
    h += res.errors.map((e) => `<p class="prev-err">${ic('alert')} ${esc(e)}</p>`).join('') + res.warnings.map((w) => `<p class="prev-warn">${ic('alert')} ${esc(w)}</p>`).join('');
    return h;
  }
  function lotPrevRefresh() {
    const ctx = A.lotPrev;
    const form = document.getElementById('mform');
    const host = document.getElementById('lotPrev');
    if (!ctx || !form || !host) return;
    const st = state.stocks.find((x) => x.id === ctx.stockId) || ctx.st; /* 아직 저장 전인 새 종목도 총액·평단을 보여 줌 */
    if (!st) return;
    const tg = ctx.paper ? SM.paperStock(st) : st;
    const pset = ctx.paper ? SM.paperSettings(state.settings, st.paper.fee) : state.settings;
    const g = (n) => (form.elements[n] ? form.elements[n].value : '');
    const cur = SM.curOf(st);
    // 수량 ↔ 금액 양방향: 마지막에 직접 입력한 칸이 기준(수량을 쓰면 총금액이, 금액을 쓰면 수량이 자동 계산)
    const byAmt = form.dataset.drv === 'amt';
    let qtyNote = '';
    if (byAmt) {
      const r = SM.qtyForAmount(st, g('amount'), g('price'), pset, g('fee'));
      form.elements.qty.value = r.qty > 0 ? String(r.qty) : '';
      qtyNote = r.qty > 0 ? `금액 ${fmtMoney(num(g('amount')), cur)} → ${qn(r.qty)}주 (사용 ${fmtMoney(r.used, cur)}, 남는 금액 ${fmtMoney(r.rest, cur)})` : (num(g('amount')) > 0 && num(g('price')) > 0 ? '입력한 금액으로는 1주도 살 수 없습니다.' : '금액과 매수가를 입력하면 수량이 자동 계산됩니다.');
    } else if (form.elements.amount) {
      const q = num(g('qty')), px = num(g('price')); form.elements.amount.value = q > 0 && px > 0 ? String(Math.round(q * px * 100) / 100) : '';
      if (q > 0 && px > 0) qtyNote = `${qn(q)}주 × ${fmtMoney(px, cur)} = 총 ${fmtMoney(q * px, cur)}`;
    }
    { const live = document.getElementById('lotLive'), q0 = num(g('qty')), px0 = num(g('price')); if (live) live.innerHTML = q0 > 0 && px0 > 0 ? `<b>${qn(q0)}주</b> × ${fmtMoney(px0, cur)} = <b class="big">총 ${fmtMoney(q0 * px0, cur)}</b>${st.market === 'US' && num(g('fx')) > 0 ? ` <small>(${fmtMoney(q0 * px0 * num(g('fx')), 'KRW')})</small>` : ''}` : '<small class="muted">수량(또는 금액)과 매수가를 입력하면 총금액이 바로 보입니다</small>'; }
    const res = SM.lotPreview(tg, { price: g('price'), qty: g('qty'), fee: g('fee'), fx: g('fx'), date: g('date') }, pset, ctx.lotId);
    if (ctx.paper && g('date') && g('date') < todayStr()) res.warnings.push('과거 날짜로 입력하면 “사후 입력”으로 표시됩니다. 결과를 알고 입력하는 매매라서 앞으로의 판단을 검증하는 용도로는 의미가 약합니다.');
    host.innerHTML = lotPrevHtml(st, res, qtyNote);
    const bar = document.getElementById('lotPrevBar');
    if (bar) bar.innerHTML = lotPrevBarHtml(st, res);
  }
  function lotPrevBarHtml(st, res) {
    if (!res.ok) return `<span class="muted">${ic('info')} 매수가와 수량을 입력하면 평단가가 여기에 표시됩니다.</span>`;
    const cur = SM.curOf(st), b = res.before, a = res.after, ch = res.change;
    return `<span class="pb-l">${res.editing ? '수정 후' : '매수 후'} 평단</span><span class="pb-v">${b.avg != null ? `<s>${fmtMoney(b.avg, cur)}</s> ${ic('chevR')}` : ''}<b>${fmtMoney(a.avg, cur)}</b>${ch.avg != null ? ` <span class="chip neu">${fmtPct(ch.avg)}</span>` : ''}</span><span class="pb-s">${qn(a.qty)}주 · 총 ${fmtMoney(a.cost, cur)}</span>`;
  }
  A.lotPrevRefresh = lotPrevRefresh;

  const ymdLocal = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  // opt: { paper: 가상 매수, prefill: {date, price, qty}, planId: 계획 단계에서 열었을 때, fromPaper: 가상 매수를 실제로 전환할 때 }
  function lotForm(st, lot, opt) {
    opt = opt || {};
    const paper = !!opt.paper, pf = opt.prefill || {};
    const us = st.market === 'US', cur = SM.curOf(st);
    A.lotPrev = { stockId: st.id, st, lotId: lot ? lot.id : null, paper };
    openModal(`<h3>${paper ? (lot ? lot.no + '번 가상 매수 수정' : '가상 매수 추가') : (lot ? lot.no + '번 수정' : '매수 추가')} · ${esc(st.name)}${paper ? ' <span class="tag paper">가상</span>' : ''}</h3>
      ${paper ? '<p class="hint">실제 계좌와 무관한 가상 기록입니다. 가상 손익에만 반영됩니다.</p>' : ''}
      ${opt.hint ? `<p class="hint warn">${esc(opt.hint)}</p>` : ''}
      <div class="grid2"><label>매수일<input type="date" name="date" value="${lot ? lot.date : (pf.date || todayStr())}" required></label>
      <label>매수가 (${cur})${!lot && !pf.price && st.price ? ' <small class="muted">현재가 자동 입력 · 수정 가능</small>' : ''}<input name="price" value="${lot ? lot.price : (pf.price || st.price || '')}" inputmode="decimal" required></label>
      <label>수량(주) <small class="muted">입력하면 총금액 계산</small><input name="qty" value="${lot ? lot.qty : (pf.qty || '')}" inputmode="decimal" required data-autofocus></label>
      <label class="amtrow">금액 (${cur}) <small class="muted">입력하면 수량 자동 계산</small><input name="amount" inputmode="decimal" placeholder="예: ${us ? '1000' : '1000000'}"></label>
      ${us ? `<label>매수 환율 (원/$)<input name="fx" value="${lot ? lot.fx : state.settings.fxNow}" inputmode="decimal"></label>` : ''}
      <label>매수 수수료 (${cur})<input name="fee" value="${lot ? lot.fee : ''}" inputmode="decimal" placeholder="비우면 설정 요율로 자동"></label>
      <label>메모<input name="note" value="${esc(lot ? lot.note : '')}" placeholder="선택"></label></div>
      ${(() => { // 참고 전략(선택): 어떤 전략을 보고 샀는지 기록 → 나중에 시뮬레이션과 비교
        const rec = st.strats || [], savedAll = state.strategies || [], nmOf = (x) => esc(String(x.name).replace(/ : .*$/, '').replace(/^예시 · /, '')), valOf = (id) => (rec.some((q) => q.id === id) ? 'r:' : 's:') + id;
        const chosen = new Set(lot ? SM.lotStrats(lot).map((x) => (x.id ? valOf(x.id) : 'n:' + x.name)) : (opt.stratSels || (opt.stratSel ? [opt.stratSel] : [])));
        const lm = lot ? SM.lotMain(lot) : null, main0 = lot ? (lm ? (lm.id ? valOf(lm.id) : 'n:' + lm.name) : '') : ([...chosen][0] || '');
        const box = (v, label, on) => `<div class="stratrow"><label class="chk stratchk"><input type="checkbox" name="stratChk" value="${esc(v)}" ${on ? 'checked' : ''}> <span>${label}</span></label><label class="stratmain" title="주 전략: 성과 집계와 매도 신호의 기준(1개)"><input type="radio" name="stratMain" value="${esc(v)}" ${on && v === main0 ? 'checked' : ''}> 주</label></div>`;
        const lbl = '전략 <small class="muted">(체크 = 참고로 함께 기록 · <b>주</b> 1개 = 성과 집계·매도 신호 기준)</small>';
        if (opt.stratCands && !lot) { // 후보에서 연 매수: 그 종목을 후보로 올린 전략들만 체크 목록으로(다른 전략은 나오지 않음)
          const rows = opt.stratCands.map((v) => { const id = String(v).slice(2), x = rec.find((q) => q.id === id) || savedAll.find((q) => q.id === id); return x ? box(v, nmOf(x), chosen.has(v)) : ''; }).join('');
          return `<div class="stratsel"><div class="lbl">${lbl}</div><div class="stratlist"><small class="muted">이 종목을 후보로 올린 전략</small>${rows}</div></div>`;
        }
        // 직접 입력·수정: 이 종목에 연결된 전략(체크) + 저장된 전략 중 하나를 더 고르기(선택)
        const have = new Set(rec.map((q) => (q.id ? 'r:' + q.id : 'n:' + q.name))), extraChosen = [...chosen].filter((v) => v.startsWith('s:') && !have.has(v));
        const rows = rec.map((q) => { const v = q.id ? 'r:' + q.id : 'n:' + q.name; return box(v, esc(q.name), chosen.has(v)); }).join(''), saved = savedAll.filter((x) => !(rec.some((q) => q.id === x.id)));
        return `<div class="stratsel"><div class="lbl">${lbl}</div>${rows ? `<div class="stratlist"><small class="muted">이 종목에 연결된 전략</small>${rows}</div>` : ''}${saved.length ? `<label class="stratextra"><span class="muted">저장된 전략 중 하나 더 고르기(선택)</span><select name="stratChk" class="inp"><option value="">고르지 않음</option>${saved.map((x) => `<option value="s:${esc(x.id)}" ${extraChosen.includes('s:' + x.id) ? 'selected' : ''}>${nmOf(x)}</option>`).join('')}</select></label>` : ''}</div>`;
      })()}
      <div class="stratqty" id="stratQty"></div>
      ${paper ? `<div class="row gap wrap closerow"><button type="button" class="btn sm" data-act="paperClose">${ic('download')}이 날짜의 종가 채우기</button><small class="muted" id="closeMsg">연결된 가격 데이터나 자동 수집 시세가 있는 종목에서 쓸 수 있습니다.</small></div>` : ''}
      <div class="livetot" id="lotLive" aria-live="polite"></div>
      <div id="lotPrev" class="prev" aria-live="polite"></div>
      ${lot && lot.parts ? '<p class="hint warn">병합된 순번을 수정하면 “병합 취소”로 되돌릴 수 없게 됩니다.</p>' : ''}
      ${paper ? '' : `<label class="chk"><input type="checkbox" name="writeNote" ${!lot && noteAsk() ? 'checked' : ''}> 저장 후 매수 사유 작성하기 (서식·표·사진 가능)</label>`}
      <div class="mstick"><div id="lotPrevBar" class="prev-bar" aria-hidden="true"></div><div class="btns"><button class="btn primary" type="submit">저장</button><button class="btn" type="button" data-act="closeModal">취소</button></div></div>`, (fd) => {
      const f = Object.fromEntries(fd.entries());
      const tg = paper ? SM.paperStock(st) : st;
      const pset = paper ? SM.paperSettings(state.settings, st.paper.fee) : state.settings;
      let saved;
      try { saved = lot ? SM.updateLot(tg, lot.id, f, pset) : SM.addLot(tg, f, pset); }
      catch (e) { return toast(e.message, true); }
      { // 참고 전략 기록(선택): 종목에 연결된 전략이면 그대로, 저장된 전략이면 설정 사본을 종목에 기록
        const vals0 = fd.getAll('stratChk').map(String).filter(Boolean), mv = String(fd.get('stratMain') || ''), vals = mv && vals0.includes(mv) ? [mv].concat(vals0.filter((v) => v !== mv)) : vals0, list = []; // 주 전략을 맨 앞(=lot.strat)
        for (const v of vals) { let sr = null;
          if (v.startsWith('r:')) { const q = (st.strats || []).find((x) => x.id === v.slice(2)); if (q) sr = { id: q.id, name: q.name }; }
          else if (v.startsWith('n:')) { const q = (st.strats || []).find((x) => !x.id && x.name === v.slice(2)); if (q) sr = { id: '', name: q.name }; }
          else if (v.startsWith('s:')) { const sv = (state.strategies || []).find((x) => x.id === v.slice(2)); if (sv && A.attachSavedStrategy) sr = A.attachSavedStrategy(st, sv); }
          if (sr) { // 그때의 전략 설정 버전(지문) — 수정할 때는 처음 기록한 버전을 유지
            const prev = lot ? SM.lotStrats(lot).find((x) => (sr.id ? x.id === sr.id : !x.id && x.name === sr.name)) : null, qc = (st.strats || []).find((x) => (sr.id ? x.id === sr.id : !x.id && x.name === sr.name));
            const ver = prev && prev.ver ? prev.ver : (qc && qc.cfg ? SM.cfgVerKeep(state, qc.cfg) : '');
            list.push(Object.assign({ id: sr.id || '', name: sr.name, cycle: '' }, ver ? { ver } : {})); } }
        if (list.length) { saved.strat = list[0]; if (list.length > 1) saved.strats = list; else delete saved.strats; } else if (lot) { delete saved.strat; delete saved.strats; } // 체크한 전략 전체를 저장(첫째 = 주 전략, 나머지 = 참고)
      }
      if (opt.sig && !lot && !paper) saved.sig = { px: Number(opt.sig.px) || 0, date: String(opt.sig.date || ''), sid: String(opt.sig.sid || ''), sids: Array.isArray(opt.sig.sids) ? opt.sig.sids.map(String) : undefined }; // 신호 종가·날짜·전략(체결 품질 비교용)
      if (opt.newStock && !paper && !state.stocks.includes(st)) state.stocks.push(st); // 후보에서 처음 사는 종목은 저장할 때 목록에 넣음(취소하면 남지 않음)
      const step = opt.planId ? (st.plan || []).find((p) => p.id === opt.planId) : null;
      if (paper) {
        if (lot) saved.pre = SM.isPre(saved.date, ymdLocal(saved.at || Date.now())); else SM.tagPaper(saved);
        if (step) step.paperLot = saved.id;
        save(); closeModal(); render(); return toast(lot ? '수정했습니다' : '가상 매수를 기록했습니다');
      }
      let moved = false;
      if (!lot && st.watch) { st.watch = false; ui.stockTab = 'held'; ui.stockId = st.id; moved = true; }
      if (!lot) ui.heldOpen = false; // 좁은 화면: 매수 직후에는 방금 기록한 종목 상세에 머무름
      if (step) { step.done = true; step.realLot = saved.id; }
      if (!lot && SM.lotStrats(saved).length && A.buyWhy) setTimeout(() => A.buyWhy(st, saved), 0); // 체크한 전략들의 매수 조건이 그날 어떻게 참이었는지 자동 문장으로 남김
      if (opt.fromPaper) { const pl = st.paper.lots.find((x) => x.id === opt.fromPaper); if (pl) pl.realLot = saved.id; }
      save(); closeModal(); render(); toast(moved ? '매수를 기록했고 보유 종목으로 이동했습니다' : (lot ? '수정했습니다' : '매수를 기록했습니다'));
      if (!lot) noteAsk(!!f.writeNote);
      if (f.writeNote) editNote('lot_' + saved.id);
    });
    lotPrevRefresh();
    { const fm = document.getElementById('mform'); if (fm) fm.addEventListener('change', (e) => { // 주 전략 라디오 ↔ 체크 맞추기
      const t = e.target; if (!t || (t.name !== 'stratMain' && t.name !== 'stratChk')) return;
      const radios = [...fm.querySelectorAll('input[name=stratMain]')], boxOf = (v) => fm.querySelector(`input[type=checkbox][name=stratChk][value="${CSS.escape(v)}"]`);
      if (t.name === 'stratMain') { const b = boxOf(t.value); if (b) b.checked = true; return; }
      const cur = radios.find((r) => r.checked);
      if (cur && !(boxOf(cur.value) || {}).checked) cur.checked = false;
      if (!radios.some((r) => r.checked)) { const r = radios.find((x) => (boxOf(x.value) || {}).checked); if (r) r.checked = true; }
    }); }
    if (!lot && A.fillStratQty) A.fillStratQty(st);
  }

  /* ---------- 매도 / 시뮬레이션 ---------- */
  const sellCtx = () => {
    const real = state.stocks.find((x) => x.id === (A.sell || {}).stockId);
    if (!real) return null;
    return A.sell.paper ? { real, tg: SM.paperStock(real), set: SM.paperSettings(state.settings, real.paper.fee), paper: true } : { real, tg: real, set: state.settings, paper: false };
  };
  function openSell(realSt, opt) {
    opt = opt || {};
    const paper = !!opt.paper, spf = opt.prefill || {};
    const st = paper ? SM.paperStock(realSt) : realSt;
    const sel = paper ? ui.paperSel : ui.selected;
    const us = st.market === 'US', cur = SM.curOf(st);
    const lots = st.lots.filter((l) => SM.lotRem(st, l) > 0).sort((a, b) => a.no - b.no);
    A.sell = { stockId: realSt.id, paper };
    openModal(`<h3>${paper ? '가상 매도' : '매도 계산'} · ${esc(st.name)}${paper ? ' <span class="tag paper">가상</span>' : ''}</h3>
      <p class="hint">${paper ? '실제 계좌와 무관한 가상 매도입니다. 저장하면 가상 손익에 기록됩니다.' : '“매도 기록 저장”을 누르기 전까지는 아무것도 기록되지 않는 계산입니다.'}</p>${opt.hint ? `<p class="hint warn">${esc(opt.hint)}</p>` : ''}${paper ? '' : '<div id="sCheck" class="scheck" hidden></div>'}
      <div class="grid2">
        <label>매도일<input type="date" id="sDate" value="${spf.date || todayStr()}"></label>
        <label>매도가 (${cur})<input id="sPrice" value="${spf.price || st.price || ''}" inputmode="decimal" placeholder="예상 매도가"></label>
        ${us ? `<label>매도 환율 (원/$)<input id="sFx" value="${state.settings.fxNow}" inputmode="decimal"></label>` : ''}
        </div><details class="sfee"><summary>수수료·세금 직접 입력 <small class="muted">비우면 자동 계산</small></summary><div class="grid2"><label>매도 수수료<input id="sFee" inputmode="decimal" placeholder="비우면 자동"></label>
        <label>세금(거래세)<input id="sTax" inputmode="decimal" placeholder="비우면 자동"></label></div></details>
      <div class="holdline" id="sHold"></div>
      <div class="box"><b>N주를 한 번에 배분</b> <span class="muted">(그 뒤 개별 수량을 직접 고칠 수 있습니다)</span>
        <div class="row gap wrap"><input id="sTotal" class="inp" inputmode="decimal" placeholder="총 매도 수량" data-autofocus style="max-width:130px" value="${spf.qty || ''}"><input id="sAmt" class="inp" inputmode="decimal" placeholder="또는 금액(원/달러)" style="max-width:150px">
        <select id="sStrat" class="inp"><option value="fifo">먼저 산 순번부터</option><option value="high">매수가 높은 순번부터</option><option value="low">매수가 낮은 순번부터</option><option value="pro">평단 비례(모든 순번에서 고르게)</option></select>
        <button class="btn" type="button" data-act="sellFill">자동 배분</button><button class="btn" type="button" data-act="sellAll">전량</button></div></div>
      <div class="tablewrap"><table class="sell"><thead><tr><th></th><th>순번</th><th>매수가</th><th>잔여</th><th>매도 수량</th><th>손익(원)</th><th>수익률</th></tr></thead><tbody>
      ${lots.map((l) => `<tr class="sellrow" data-lot="${l.id}"><td><input type="checkbox" class="schk" ${sel.has(l.id) ? 'checked' : ''}></td><td><b>${l.no}번</b></td><td>${fmtMoney(l.price, cur)}</td><td>${fmtNum(SM.lotRem(st, l), 4).replace(/\.?0+$/, '')}</td>
      <td><input class="sq inp" inputmode="decimal" value="${sel.has(l.id) ? SM.lotRem(st, l) : ''}" style="width:90px"></td><td class="spnl">-</td><td class="sret">-</td></tr>`).join('')}
      </tbody></table></div>
      <div class="livetot" id="sLive" aria-live="polite"></div>
      <div id="sellOut"></div>
      ${paper ? '' : `<label>매도 사유 <small class="muted">(전략별 성과 분석용)</small><select id="sReason" class="inp"><option value="">선택 안 함</option>${SM.SALE_REASONS.map((x) => `<option>${x}</option>`).join('')}</select></label>`}
      ${paper ? '' : `<label class="chk"><input type="checkbox" id="sNote" ${noteAsk() ? 'checked' : ''}> 저장 후 매도 사유 작성하기 (서식·표·사진 가능)</label>`}
      <div class="mstick btns"><button class="btn primary" type="submit">${paper ? '가상 매도 저장' : '매도 기록 저장'}</button><button class="btn" type="button" data-act="closeModal">닫기</button></div>`,
      () => saveSale(realSt, paper), true);
    sellRefresh();
    if (!paper && A.sellCheckFill) A.sellCheckFill(realSt);
    if (!spf.qty && !sel.size && lots.length === 1) A.handlers.sellAll(); /* 순번이 하나뿐이면 전량을 미리 채움(고칠 수 있음, 저장 전 확인 창) */
    if (spf.qty && A.handlers.sellFill) A.handlers.sellFill(); /* 증권사 체결에서 가져온 수량은 먼저 산 순번부터 바로 배분 */
  }
  function sellRead(st) {
    const q = (id) => { const e = document.getElementById(id); return e ? e.value : ''; };
    const lines = [];
    document.querySelectorAll('.sellrow').forEach((tr) => {
      const lot = st.lots.find((l) => l.id === tr.dataset.lot);
      let v = num(tr.querySelector('.sq').value);
      const rem = SM.lotRem(st, lot);
      const bad = v > rem + 1e-9;
      tr.querySelector('.sq').classList.toggle('bad', bad);
      if (bad) v = rem;
      if (v > 0) lines.push({ lotId: lot.id, qty: v });
    });
    return { lines, p: { price: q('sPrice'), date: q('sDate') || todayStr(), fx: q('sFx'), sellFee: q('sFee'), tax: q('sTax') } };
  }
  function sellRefresh() {
    const ctx = sellCtx();
    if (!ctx) return;
    const st = ctx.tg, sset = ctx.set;
    const cur = SM.curOf(st), us = st.market === 'US';
    const { lines, p } = sellRead(st);
    const out = document.getElementById('sellOut');
    { // 전체 보유 수량·평단과, 입력 즉시 보이는 총금액
      const sm0 = SM.stockSummary(st, sset), hold = document.getElementById('sHold'), live = document.getElementById('sLive'), q0 = lines.reduce((a, l) => a + l.qty, 0), px0 = num(p.price);
      if (hold) hold.innerHTML = `<span>전체 보유 <b>${fmtNum(sm0.qty, sm0.qty % 1 ? 4 : 0)}주</b></span><span>평단 <b>${sm0.avg != null ? fmtMoney(sm0.avg, cur) : '-'}</b></span>${st.price ? `<span>현재가 <b>${fmtMoney(st.price, cur)}</b></span>` : ''}<span>매수 총액 <b>${fmtMoney(sm0.cost, cur)}</b></span>`;
      if (live) live.innerHTML = q0 > 0 ? `<b>${fmtNum(q0, q0 % 1 ? 4 : 0)}주</b>${px0 > 0 ? ` × ${fmtMoney(px0, cur)} = <b class="big">총 ${fmtMoney(q0 * px0, cur)}</b>${us && num(p.fx) > 0 ? ` <small>(${fmtMoney(q0 * px0 * num(p.fx), 'KRW')})</small>` : ''}` : ' <small class="muted">매도가를 넣으면 총금액이 나옵니다</small>'}${q0 >= sm0.qty - 1e-9 && sm0.qty > 0 ? ' <span class="chip neu">전량 매도</span>' : sm0.qty > 0 ? ` <small class="muted">· 보유의 ${(q0 / sm0.qty * 100).toFixed(0)}%</small>` : ''}` : '<small class="muted">수량(또는 금액)을 입력하면 총금액이 바로 보입니다</small>';
    }
    document.querySelectorAll('.sellrow').forEach((tr) => { tr.querySelector('.spnl').textContent = '-'; tr.querySelector('.sret').textContent = '-'; });
    if (!(num(p.price) > 0)) { out.innerHTML = '<p class="muted">매도가를 입력하면 순번별 손익이 계산됩니다.</p>'; return; }
    if (!lines.length) { out.innerHTML = '<p class="muted">매도할 순번의 수량을 입력하거나 체크하세요.</p>'; return; }
    const c = SM.computeSale(st, lines, p, sset);
    c.lines.forEach((l) => {
      const tr = document.querySelector(`.sellrow[data-lot="${l.lotId}"]`);
      tr.querySelector('.spnl').innerHTML = money(l.pnlKRW, 'KRW') + `<small class="sretm"><br>${pct(l.retKRW)}</small>`; /* 좁은 화면은 수익률 열을 숨기고 손익 아래에 */
      tr.querySelector('.sret').innerHTML = pct(l.retKRW);
    });
    const rem = SM.remainingAfter(st, lines);
    const avgBase = c.costLocal / c.totalQty;
    const compare = ['fifo', 'high', 'low', 'pro'].map((k) => ({ k, name: { fifo: '먼저 산 순서', high: '비싸게 산 것부터', low: '싸게 산 것부터', pro: '평단 비례' }[k], lines: Object.entries(SM.allocate(st, c.totalQty, k)).map(([lotId, qty]) => ({ lotId, qty })) }));
    compare.unshift({ k: 'cur', name: '지금 선택한 구성', lines });
    const rows = compare.map((x) => {
      const r = SM.computeSale(st, x.lines, p, sset);
      const re = SM.remainingAfter(st, x.lines);
      return { x, r, re };
    });
    const best = Math.max(...rows.map((o) => o.r.pnlKRW));
    out.innerHTML = `<div class="result"><h4>이번 매도 결과</h4>
      <div class="cards small">
        <div class="stat"><span>매도 수량</span><b>${fmtNum(c.totalQty, c.totalQty % 1 ? 4 : 0)}주</b></div>
        <div class="stat"><span>매도 금액</span><b>${fmtMoney(c.proceeds, cur)}</b>${us ? `<small>${fmtMoney(c.proceeds * c.fx, 'KRW')}</small>` : ''}</div>
        <div class="stat"><span>수수료·세금</span><b>${fmtMoney(c.sellFee + c.tax, cur)}</b><small>매도 시</small></div>
        <div class="stat"><span>실현손익 (원)</span><b>${money(c.pnlKRW, 'KRW')} ${pct(c.retKRW)}</b>${us ? `<small>달러 ${money(c.pnlLocal, 'USD')} ${pct(c.retLocal)}</small>` : ''}</div>
        <div class="stat"><span>선택 순번 합산 평단</span><b>${fmtMoney(avgBase, cur)}</b><small>수수료 포함 원가 기준</small></div>
        <div class="stat"><span>매도 후 남는 수량</span><b>${fmtNum(rem.qty, rem.qty % 1 ? 4 : 0)}주</b><small>${rem.qty > 0 ? '평단 ' + fmtMoney(rem.avg, cur) : ''}</small></div>
      </div>
      <h4>배분 방식 비교 <small class="muted">(같은 수량·같은 매도가)</small></h4>
      <div class="tablewrap"><table class="cmp"><thead><tr><th>방식</th><th>사용 순번</th><th>실현손익(원)</th><th>수익률</th><th>남는 수량</th><th>남는 평단</th></tr></thead><tbody>
      ${rows.map(({ x, r, re }) => `<tr class="${Math.abs(r.pnlKRW - best) < 0.5 ? 'best' : ''}"><td>${x.name}</td><td>${x.lines.map((l) => st.lots.find((q) => q.id === l.lotId).no + '번×' + fmtNum(l.qty, l.qty % 1 ? 2 : 0)).join(', ')}</td><td>${money(r.pnlKRW, 'KRW')}</td><td>${pct(r.retKRW)}</td><td>${fmtNum(re.qty, re.qty % 1 ? 2 : 0)}주</td><td>${re.avg ? fmtMoney(re.avg, cur) : '-'}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="hint">이번 매도로 실현되는 손익이 큰 방식이 곧 유리한 선택은 아닙니다. 어느 순번을 팔아도 전체를 모두 매도했을 때의 총손익은 같고, 방식에 따라 <b>지금 확정되는 손익과 남는 물량의 평단·손익이 달라질 뿐</b>입니다. 세금 규정은 별도로 확인하세요.${us ? ' 해외주식 양도세는 연간 합산으로 계산되므로 여기서는 매도 건별 세금을 0으로 두었습니다(손익 화면에서 연간 추정).' : ''}</p></div>`;
  }
  function saveSale(realSt, paper) {
    const st = paper ? SM.paperStock(realSt) : realSt;
    const sset = paper ? SM.paperSettings(state.settings, realSt.paper.fee) : state.settings;
    const { lines, p } = sellRead(st);
    if (!(num(p.price) > 0)) return toast('매도가를 입력하세요', true);
    if (!lines.length) return toast('매도할 수량을 입력하세요', true);
    if (us(st) && !(num(p.fx) > 0)) return toast('매도 환율을 입력하세요', true);
    const c = SM.computeSale(st, lines, p, sset);
    if (!confirm(`${paper ? '[가상] ' : ''}${c.lines.map((l) => l.lotNo + '번×' + l.qty).join(', ')}\n${fmtMoney(c.price, SM.curOf(st))} 에 매도, 실현손익 ${fmtMoney(c.pnlKRW, 'KRW')}\n\n기록할까요?`)) return;
    const sale = SM.recordSale(st, c, paper ? '' : ((document.getElementById('sReason') || {}).value || ''));
    if (paper) { SM.tagPaper(sale); ui.paperSel.clear(); save(); closeModal(); render(); return toast('가상 매도를 기록했습니다'); }
    if (!st.price) SM.setPrice(st, c.price);
    ui.selected.clear();
    const writeNote = document.getElementById('sNote') && document.getElementById('sNote').checked;
    const closedNow = SM.isClosed(st); if (closedNow) { ui.stockTab = 'sold'; ui.stockId = st.id; }
    save(); closeModal(); render(); toast(closedNow ? '전량 매도했습니다 — 보유에서 빠지고 ‘청산’ 탭에 기록이 남습니다' : '매도를 기록했습니다');
    noteAsk(!!writeNote); if (writeNote) editNote('sale_' + sale.id);
  }
  const us = (st) => st.market === 'US';

  /* ---------- 손익 화면 ---------- */
  // 체결 품질: 후보에서 바로 기록한 매수의 ‘신호 종가 대비 실제 체결가’ — 시험에서 가정한 슬리피지(0.2%)가 맞는지 확인
  function qualityHtml() {
    const rows = []; for (const st of state.stocks) for (const l of st.lots || []) if (l.sig && l.sig.px > 0 && !l.paper) rows.push({ st, l, d: (l.price / l.sig.px - 1) * 100 });
    if (!rows.length) return `<section class="card"><h2>체결 품질 <small class="muted">후보에서 기록한 매수</small></h2><p class="hint keep">홈 후보 줄의 ‘+ 보유 매수’로 기록한 매수가 쌓이면, 신호가 난 날 종가 대비 실제로 얼마에 샀는지 평균이 여기 나옵니다. 시험(백테스트)은 다음 날 시가 + 슬리피지 0.2%로 체결된다고 가정합니다.</p></section>`;
    const avg = rows.reduce((a, r) => a + r.d, 0) / rows.length, worse = rows.filter((r) => r.d > 0.5).length;
    return `<section class="card"><h2>체결 품질 <small class="muted">후보에서 기록한 매수 ${rows.length}건</small></h2>
      <div class="cards"><div class="stat"><span>신호 종가 대비 평균 체결가</span><b class="${avg > 0.2 ? 'fall' : ''}">${avg >= 0 ? '+' : ''}${avg.toFixed(2)}%</b><small>가정한 슬리피지 +0.2%${avg > 0.2 ? ' — 가정보다 불리하게 체결됨' : ' 이내'}</small></div><div class="stat"><span>0.5% 넘게 불리한 매수</span><b>${worse}건</b><small>전체의 ${Math.round(worse / rows.length * 100)}%</small></div></div>
      <div class="slist">${rows.sort((a, b) => (a.l.date < b.l.date ? 1 : -1)).slice(0, 8).map((r) => `<div class="sitem"><div class="s1"><b>${esc(r.st.name)}</b><span class="chip ${r.d > 0.2 ? 'warnc' : 'off'}">${r.d >= 0 ? '+' : ''}${r.d.toFixed(2)}%</span></div><div class="s2"><span class="chip off">신호 종가 ${fmtNum(r.l.sig.px, 0)}</span><span class="chip off">체결 ${fmtNum(r.l.price, 0)}</span><span class="chip off">${esc(r.l.date)}</span></div></div>`).join('')}</div>
      <p class="hint keep">종가보다 시가가 높게 열리는 날이 많으면 평균이 +로 나옵니다. 가정(+0.2%)보다 계속 크면 시험 성과가 실제보다 좋게 나온 것입니다.</p></section>`;
  }
  function ledgerHtml() { // 전략별 실제 성과 + 매도 사유별 손익
    const L = SM.stratLedger(state), f1 = (v) => (v == null ? '-' : (v * 100).toFixed(1) + '%');
    if (!L.rows.some((r) => r.lines || r.openLots)) return '';
    return `<section class="card"><details class="perfbox ledgerbox"><summary><b>전략별 실제 성과</b> <small class="muted">보유 중 평가 · 백테스트 비교 · 매도 사유</small></summary>
      <div class="slist">${L.rows.map((r) => `<div class="sitem"><div class="s1"><b>${esc(r.name)}</b><span class="amt ${r.pnl >= 0 ? 'upc' : 'downc'}">${money(r.pnl, 'KRW')}</span></div>
        <div class="s2"><span class="chip off">매도 ${r.lines}순번</span><span class="chip neu">승률 ${f1(r.winRate)}</span><span class="chip ${r.ret != null && r.ret >= 0 ? 'up' : 'down'}">수익률 ${f1(r.ret)}</span><span class="chip off">${r.avgDays == null ? '-' : r.avgDays.toFixed(0) + '일'} 보유</span><span class="chip off">손익비 ${r.pf == null ? '-' : r.pf === Infinity ? '∞' : r.pf.toFixed(2)}</span></div>
        ${r.openLots ? `<div class="s3">보유 중 ${r.openLots}순번 · ${r.unrl == null ? '현재가 없음' : money(r.unrl, 'KRW') + ' (' + f1(r.unrlRet) + ')'}</div>` : ''}
        <div class="s3" data-lbt="${esc(r.key)}">${r.key ? '백테스트 비교 계산 중…' : ''}</div></div>`).join('')}</div>
      ${L.reasons.length ? `<h4>매도 사유별 <small class="muted">(매도 창에서 사유를 고르면 쌓입니다)</small></h4><div class="slist">${L.reasons.map((x) => `<div class="sitem"><div class="s1"><b>${esc(x.name)}</b><span class="amt ${x.pnl >= 0 ? 'upc' : 'downc'}">${money(x.pnl, 'KRW')}</span></div><div class="s2"><span class="chip off">매도 ${x.count}건</span><span class="chip neu">이익 ${x.wins}건</span></div></div>`).join('')}</div>` : ''}
      <p class="hint">손익은 수수료·세금 반영 값이고, 매수 순번에 전략이 기록된 매매만 전략별로 잡힙니다(기록 없는 매매는 “전략 미기록”). 승률·손익비는 매도 <b>순번</b> 단위입니다. 표본이 작으면(수십 건 미만) 숫자에 큰 의미를 두지 마세요. 백테스트 칸은 같은 전략을 같은 종목에서 첫 매수일부터 오늘까지 돌려 본 청산 순번의 승률·평균 수익률이며, 실제와 차이가 크면 체결가·타이밍·전략 불이행을 의심해 보세요.</p></details></section>`;
  }
  /* 긴 목록은 10개만 먼저 보이고 더 보기·접기 */
  const moreBtn = (k, n) => (n > 10 ? `<button type="button" class="btn sm" data-act="pnlFold" data-k="${k}" aria-expanded="${!!ui[k]}">${ui[k] ? '접기(10개만)' : `${n - 10}개 더 보기`}</button>` : '');
  // 종목별 종합 수익: 실현 + 평가 + 배당 (기간을 고르면 그 기간의 매수·매도·배당, 평가손익은 종료일이 비었을 때만)
  function stockTotalsHtml(f) {
    const inR = (d) => (!f.from || d >= f.from) && (!f.to || d <= f.to), fxOf = (st, x) => (st.market === 'US' ? (x.fx || state.settings.fxNow || 1) : 1);
    const rows = [];
    for (const st of state.stocks) {
      if (f.stockId && f.stockId !== 'all' && st.id !== f.stockId) continue; if (st.watch) continue;
      const lots = st.lots.filter((l) => inR(l.date)), sales = st.sales.filter((x) => inR(x.date)); if (!lots.length && !sales.length) continue;
      const buyKRW = lots.reduce((a, l) => a + l.qty * (l.price + SM.lotFeePerShare(l)) * fxOf(st, l), 0), real = sales.reduce((a, x) => a + (x.pnlKRW || 0), 0), realCost = sales.reduce((a, x) => a + (x.costKRW || 0), 0);
      const sm = SM.stockSummary(st, state.settings), unrl = !f.to && sm.qty > 0 && sm.unrlKRW != null ? sm.unrlKRW : 0, dv = SM.dividendTotals([st], { from: f.from, to: f.to }).netKRW || 0;
      const base = buyKRW > 0 ? buyKRW : realCost, tot = real + unrl + dv;
      rows.push({ st, buyKRW, real, unrl, dv, tot, ret: base > 0 ? tot / base : null, closed: SM.isClosed(st) });
    }
    if (!rows.length) return '';
    rows.sort((a, b) => b.tot - a.tot);
    const T = rows.reduce((a, r) => ({ buy: a.buy + r.buyKRW, real: a.real + r.real, unrl: a.unrl + r.unrl, dv: a.dv + r.dv, tot: a.tot + r.tot }), { buy: 0, real: 0, unrl: 0, dv: 0, tot: 0 });
    return `<section class="card"><h2>종목별 종합 수익 <small class="muted">실현 + 평가 + 배당 · 원화</small></h2>
      <div class="slist">${rows.slice(0, ui.totMore ? 1e9 : 10).map((r) => `<div class="sitem"><div class="s1"><b>${esc(r.st.name)}</b>${r.closed ? ' <span class="chip off">청산</span>' : ''}<span class="amt ${r.tot >= 0 ? 'upc' : 'downc'}">${r.tot > 0 ? '+' : ''}${fmtMoney(r.tot, 'KRW')} ${pct(r.ret)}</span></div><div class="s2"><span class="chip off">매수 ${fmtMoney(r.buyKRW, 'KRW')}</span><span class="chip ${r.real >= 0 ? 'up' : 'down'}">실현 ${r.real > 0 ? '+' : ''}${fmtMoney(r.real, 'KRW')}</span>${r.unrl ? `<span class="chip ${r.unrl >= 0 ? 'up' : 'down'}">평가 ${r.unrl > 0 ? '+' : ''}${fmtMoney(r.unrl, 'KRW')}</span>` : ''}${r.dv ? `<span class="chip neu">배당 ${fmtMoney(r.dv, 'KRW')}</span>` : ''}</div></div>`).join('')}</div>
      ${moreBtn('totMore', rows.length)}
      <div class="totline"><span>전체 합계 <small class="muted">매수 ${fmtMoney(T.buy, 'KRW')}</small></span><b>${money(T.tot, 'KRW')} ${pct(T.buy > 0 ? T.tot / T.buy : null)}</b></div>
      <p class="hint">총수익률 = (실현손익 + 평가손익 + 배당) ÷ 기간 중 매수 총액입니다. 기간을 정하면 그 기간에 산 것·판 것·받은 배당만 셉니다(평가손익은 종료일을 비워 둘 때만 포함). 청산한 종목도 기록이 남아 계속 반영됩니다.</p></section>`;
  }
  // 일자별 거래 내역: 산 것·판 것을 날짜 순으로
  function tradeListHtml(f) {
    const inR = (d) => (!f.from || d >= f.from) && (!f.to || d <= f.to), kind = f.kind || 'all', rows = [];
    for (const st of state.stocks) {
      if (f.stockId && f.stockId !== 'all' && st.id !== f.stockId) continue; const fx = (x) => (st.market === 'US' ? (x.fx || state.settings.fxNow || 1) : 1);
      if (kind !== 'sell') for (const l of st.lots) if (inR(l.date)) rows.push({ date: l.date, t: 'buy', st, qty: l.qty, price: l.price, krw: l.qty * l.price * fx(l), no: l.no, key: 'lot_' + l.id });
      if (kind !== 'buy') for (const x of st.sales) if (inR(x.date)) rows.push({ date: x.date, t: 'sell', st, qty: x.qty, price: x.price, krw: x.qty * x.price * fx(x), pnl: x.pnlKRW, ret: x.costKRW > 0 ? x.pnlKRW / x.costKRW : null, key: 'sale_' + x.id, reason: x.reason });
    }
    rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (a.t === b.t ? 0 : a.t === 'sell' ? -1 : 1)));
    const nB = rows.filter((r) => r.t === 'buy'), nS = rows.filter((r) => r.t === 'sell'), sum = (a) => a.reduce((t, r) => t + r.krw, 0), lim = ui.tradeMore ? 1e9 : 10;
    const chip = (v, t) => `<button type="button" class="chip ${kind === v ? 'on' : 'off'}" data-act="tradeKind" data-v="${v}">${t}</button>`;
    let last = '', body = '';
    for (const r of rows.slice(0, lim)) {
      if (r.date !== last) { last = r.date; body += `<div class="trd-d">${esc(r.date)}</div>`; }
      body += `<button type="button" class="trd" data-act="note" data-key="${r.key}"><span class="tag ${r.t === 'buy' ? 'buy' : 'sell'}">${r.t === 'buy' ? '매수' + (r.no ? ' ' + r.no + '번' : '') : '매도'}</span><b>${esc(r.st.name)}</b><span class="trd-q">${qn(r.qty)}주 @${fmtNum(r.price, r.st.market === 'US' ? 2 : 0)}</span><span class="trd-a">${fmtMoney(r.krw, 'KRW')}</span>${r.t === 'sell' ? `<span class="${cls(r.pnl)}">${r.pnl > 0 ? '+' : ''}${fmtMoney(r.pnl, 'KRW')} ${r.ret != null ? fmtPct(r.ret) : ''}</span>` : ''}${r.reason ? `<small class="muted">${esc(r.reason)}</small>` : ''}${state.noteIdx[r.key] ? `<span class="nmark">${ic('note')}</span>` : ''}</button>`;
    }
    return `<section class="card"><h2>거래 내역 <small class="muted">일자별로 산 것·판 것</small></h2>
      <div class="chips" role="group" aria-label="구분">${chip('all', `전체 ${rows.length}`)}${chip('buy', `매수 ${nB.length}`)}${chip('sell', `매도 ${nS.length}`)}</div>
      <div class="cards small"><div class="stat"><span>산 금액</span><b>${fmtMoney(sum(nB), 'KRW')}</b><small>${nB.length}건</small></div><div class="stat"><span>판 금액</span><b>${fmtMoney(sum(nS), 'KRW')}</b><small>${nS.length}건</small></div></div>
      <div class="trdlist">${body || '<p class="muted">조건에 맞는 거래가 없습니다.</p>'}</div>${moreBtn('tradeMore', rows.length)}
      <p class="hint keep">위의 종목·기간 선택이 그대로 적용됩니다. 줄을 누르면 그 거래의 사유를 봅니다(없으면 쓰기).</p></section>`;
  }
  A.renderers.pnl = function () {
    const f = ui.pnl;
    const rep = SM.pnlReport(state, f);
    const stockOpts = [['all', '전체 종목']].concat(state.stocks.map((s) => [s.id, s.name]));
    const pu = SM.portfolio(state), unrlLine = pu.pricedCostKRW ? `<button type="button" class="unrlline" data-act="stockTab" data-v="held" data-go="1"><span>보유 중 평가손익 <b class="${cls(pu.unrlKRW)}">${(pu.unrlKRW > 0 ? '+' : '') + fmtMoney(pu.unrlKRW, 'KRW')} (${fmtPct(pu.unrlRet)})</b></span><em>보유 보기 ›</em></button>` : '';
    const gl = { month: '월별', year: '연도별', stock: '종목별', all: '기간 합계' }[f.group];
    const pt = A.pnlTab();
    if (pt === 'strat') return `${A.reviewHtml ? A.reviewHtml() : ''}${ledgerHtml()}${qualityHtml()}${A.sigLogHtml ? A.sigLogHtml() : ''}`;
    if (pt === 'paper') return A.paHtml ? A.paHtml() : '';
    if (pt === 'broker') return `${bkCards()}`;
    const noSale = !state.stocks.some((s) => (s.sales || []).length || (s.dividends || []).length), filt = f.stockId !== 'all' || f.from || f.to;
    const phoneG = f.group === 'stock' ? rep.groups.slice().sort((a, b) => b.pnlKRW - a.pnlKRW) : rep.groups.slice().reverse(); /* 휴대폰: 최근 달부터 한 줄씩(누르면 자세히) */
    if (noSale) return unrlLine + `<section class="card"><h2>실현 손익</h2><p class="muted pnlnone">아직 매도 기록이 없습니다. 종목에서 <b>매도</b>를 기록하면 월별·종목별 손익이 여기 나옵니다.</p>
      <details class="perfbox pnlpick" ${filt ? 'open' : ''}><summary>아래 목록의 종목·기간 고르기</summary><div class="filters pnlfilters"><label>종목<select data-change="pnlf" data-k="stockId">${opts(stockOpts, f.stockId)}</select></label><label>시작일<input type="date" data-change="pnlf" data-k="from" value="${f.from}"></label><label>종료일<input type="date" data-change="pnlf" data-k="to" value="${f.to}"></label></div></details></section>${stockTotalsHtml(f)}${tradeListHtml(f)}`;
    return unrlLine + `<section class="card"><h2>실현 손익</h2>
      <div class="filters pnlfilters"><label>보기<select data-change="pnlf" data-k="group" data-seg>${opts([['month', '월별'], ['year', '연도별'], ['stock', '종목별'], ['all', '기간 합계']], f.group)}</select></label>
      <label>종목<select data-change="pnlf" data-k="stockId">${opts(stockOpts, f.stockId)}</select></label>
      <label>시작일<input type="date" data-change="pnlf" data-k="from" value="${f.from}"></label>
      <label>종료일<input type="date" data-change="pnlf" data-k="to" value="${f.to}"></label></div>
      <div class="chips pnlpreset" role="group" aria-label="기간 바로 고르기">${[['all', '전체'], ['ytd', '올해'], ['ly', '작년'], ['y1', '최근 1년'], ['m3', '최근 3개월']].map(([v, t]) => `<button type="button" class="chip off" data-act="pnlRange" data-v="${v}">${t}</button>`).join('')}</div>
      <div class="cards small"><div class="stat"><span>실현손익 (수수료·세금 반영, 원화)</span><b>${money(rep.total.pnlKRW, 'KRW')}</b></div>
      <div class="stat"><span>수익률 (매입 원가 대비)</span><b>${pct(rep.total.ret)}</b></div>
      <div class="stat"><span>매도 건수 / 이익 건수</span><b>${rep.total.count} / ${rep.total.wins}</b></div>
      <div class="stat"><span>수수료·세금 합계</span><b>${fmtMoney(rep.total.feesKRW, 'KRW')}</b></div>
      <div class="stat"><span>배당 수령 (세후, ${rep.div.count}건)</span><b>${money(rep.div.netKRW, 'KRW')}</b></div>
      <div class="stat"><span>실현손익 + 배당</span><b>${money(rep.total.pnlKRW + rep.div.netKRW, 'KRW')}</b></div></div>
      ${rep.groups.length ? `<canvas id="pnlChart" class="chart"></canvas>
      <div class="pgl" aria-label="${gl} 실현손익">${phoneG.slice(0, ui.grpMore ? 1e9 : 10).map((g) => `<details class="nofold"><summary><span>${esc(g.key)} <small class="muted">${g.count}건</small></span><b>${money(g.pnlKRW, 'KRW')}</b><em>${pct(g.ret)}</em></summary><p>매도 ${fmtMoney(g.proceedsKRW, 'KRW')} · 원가 ${fmtMoney(g.costKRW, 'KRW')} · 수수료·세금 ${fmtMoney(g.feesKRW, 'KRW')}</p></details>`).join('')}${moreBtn('grpMore', phoneG.length)}</div>
      <div class="tablewrap pgt"><table><thead><tr><th>${gl}</th><th>매도 건수</th><th>매도 금액(순)</th><th>매입 원가</th><th>수수료·세금</th><th>실현손익</th><th>수익률</th></tr></thead><tbody>
      ${rep.groups.map((g) => `<tr><td data-label="${gl}"><span class="v">${esc(g.key)}</span></td><td data-label="건수"><span class="v">${g.count}</span></td><td data-label="매도 금액"><span class="v">${fmtMoney(g.proceedsKRW, 'KRW')}</span></td><td data-label="매입 원가"><span class="v">${fmtMoney(g.costKRW, 'KRW')}</span></td><td data-label="수수료·세금"><span class="v">${fmtMoney(g.feesKRW, 'KRW')}</span></td><td data-label="실현손익"><span class="v">${money(g.pnlKRW, 'KRW')}</span></td><td data-label="수익률"><span class="v">${pct(g.ret)}</span></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">조건에 맞는 매도 기록이 없습니다.</p>'}
      <p class="hint">“매도 금액(순)”은 매도 수수료·세금을 뺀 금액이고, 매입 원가에는 매수 수수료가 포함됩니다. 해외주식은 매수·매도 시점의 환율이 반영된 원화 기준입니다.</p></section>
      ${rep.usTax.length ? `<section class="card"><h2>해외주식 양도소득세 추정</h2><div class="tablewrap"><table><thead><tr><th>연도</th><th>해외 실현손익(원)</th><th>기본공제 후 과세표준</th><th>추정 세액</th><th>공제 여유</th></tr></thead><tbody>
      ${rep.usTax.map((t) => `<tr><td>${t.year}</td><td>${money(t.pnlKRW, 'KRW')}</td><td>${fmtMoney(t.taxable, 'KRW')}</td><td>${fmtMoney(t.tax, 'KRW')}</td><td>${fmtMoney(t.remainDeduction, 'KRW')}</td></tr>`).join('')}</tbody></table></div>
      <p class="hint warn">단순 추정입니다 (연간 해외주식 실현손익 합계 − 공제 ${fmtMoney(state.settings.us.deduction, 'KRW')}, 세율 ${state.settings.us.taxRate}%). 실제 신고는 증권사 자료와 세법 기준을 따르세요.</p></section>` : ''}
      ${stockTotalsHtml(f)}${tradeListHtml(f)}`;
  };
  A.afterRender.pnl = function () {
    if (A.fillLedgerBt) A.fillLedgerBt();
    if (A.reviewGo) A.reviewGo();
    const c = document.getElementById('pnlChart');
    if (!c) return;
    const rep = SM.pnlReport(state, ui.pnl);
    SM.drawBars(c, rep.groups.map((g) => g.key), rep.groups.map((g) => g.pnlKRW));
  };

  /* ---------- 계산기 ---------- */
  A.renderers.calc = function () {
    const c = ui.calc;
    return `<section class="card"><h2>평단가 계산기</h2>
      <p class="hint">“이 종목을 몇 주 더 사면 평단이 얼마가 되는지” 계산합니다. 저장되는 값이 아니라 계산용입니다.</p>
      <div class="grid2"><label>종목에서 불러오기<select data-change="calcLoad"><option value="">직접 입력</option>${state.stocks.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
      <label>시장 (수수료율)<select data-calc="market" data-seg>${opts([['KR', '국내'], ['US', '해외']], c.market)}</select></label>
      <label>현재 보유 수량<input data-calc="baseQty" value="${esc(c.baseQty)}" inputmode="decimal"></label>
      <label>현재 평단가<input data-calc="baseAvg" value="${esc(c.baseAvg)}" inputmode="decimal"></label></div>
      <h4>추가 매수 계획</h4>
      ${c.buys.map((b, i) => `<div class="row gap buyrow"><span class="idx">${i + 1}</span><input class="inp" data-calcbuy="${i}.qty" value="${esc(b.qty)}" inputmode="decimal" placeholder="수량"><input class="inp" data-calcbuy="${i}.price" value="${esc(b.price)}" inputmode="decimal" placeholder="매수가"><button class="btn sm danger" type="button" data-act="calcDel" data-i="${i}" aria-label="삭제">${ic('x')}</button></div>`).join('')}
      <div class="row gap"><button class="btn" data-act="calcAdd">${ic('plus')}매수 추가</button><label class="chk"><input type="checkbox" data-calc="feeOn" ${c.feeOn ? 'checked' : ''}> 매수 수수료 포함</label></div>
      <div id="calcOut" class="result"></div></section>
      <section class="card"><h2>목표 평단가 역산</h2><p class="hint">목표 평단가에 도달하려면 특정 가격에 몇 주를 더 사야 하는지 계산합니다. (위의 현재 보유 수량/평단 사용)</p>
      <div class="grid2"><label>목표 평단가<input data-calc="target" value="${esc(c.target)}" inputmode="decimal"></label><label>매수 가격<input data-calc="tprice" value="${esc(c.tprice)}" inputmode="decimal"></label></div><div id="targetOut" class="result"></div></section>
      <section class="card"><h2>손익분기 매도가</h2><p class="hint">평단을 넣으면 매도 수수료·세금까지 감안해 본전이 되는 가격을 계산합니다.</p>
      <div class="grid2"><label>평단가(수수료 포함 원가)<input data-calc="beAvg" value="${esc(c.beAvg)}" inputmode="decimal"></label></div><div id="beOut" class="result"></div></section>`;
  };
  A.afterRender.calc = calcOut;
  function calcOut() {
    const c = ui.calc, rates = SM.ratesOf(state.settings, c.market);
    const r = SM.avgCalc({ baseQty: c.baseQty, baseAvg: c.baseAvg, buys: c.buys, feeRate: c.feeOn ? rates.buyFee : 0 });
    const el = document.getElementById('calcOut');
    if (!el) return;
    const base = num(c.baseQty) * num(c.baseAvg);
    el.innerHTML = r.qty > 0 ? `<div class="cards small"><div class="stat"><span>총 수량</span><b>${fmtNum(r.qty, r.qty % 1 ? 4 : 0)}주</b></div><div class="stat"><span>새 평단가</span><b>${fmtNum(r.avg, 2)}</b>${num(c.baseAvg) > 0 ? `<small>기존 대비 ${pct(r.avg / num(c.baseAvg) - 1)}</small>` : ''}</div><div class="stat"><span>총 투입금</span><b>${fmtNum(r.cost)}</b><small>추가 투입 ${fmtNum(r.cost - base)}</small></div></div>` : '<p class="muted">수량과 가격을 입력하세요.</p>';
    const t = SM.qtyForTarget({ baseQty: c.baseQty, baseAvg: c.baseAvg, target: c.target, price: c.tprice });
    const te = document.getElementById('targetOut');
    if (te) te.innerHTML = !(num(c.target) > 0 && num(c.tprice) > 0) ? '<p class="muted">목표 평단가와 매수 가격을 입력하세요.</p>' : t.ok ? `<div class="cards small"><div class="stat"><span>필요 수량</span><b>${fmtNum(t.qty)}주</b></div><div class="stat"><span>추가 투입금</span><b>${fmtNum(t.qty * num(c.tprice))}</b></div></div>` : `<p class="hint warn">${t.msg}</p>`;
    const be = document.getElementById('beOut');
    if (be) { const v = SM.breakEvenPrice({ avg: c.beAvg, sellFeePct: rates.sellFee, taxPct: rates.sellTax }); be.innerHTML = num(c.beAvg) > 0 ? `<div class="stat"><span>손익분기 매도가</span><b>${fmtNum(v, 2)}</b><small>매도 수수료 ${rates.sellFee}% + 세금 ${rates.sellTax}% 반영</small></div>` : '<p class="muted">평단가를 입력하세요.</p>'; }
  }

  /* ---------- 설정 ---------- */
  function syncCard() {
    const S = SM.sync.S, sy = SM.sync;
    if (!S.cfg) {
      return `<h3>기기 간 동기화 (Firebase)</h3><p class="hint">PC와 휴대폰에서 같은 데이터를 쓰려면 Firebase 설정값을 붙여 넣으세요. 설정값은 <b>이 기기의 브라우저에만</b> 저장되며 기기마다 한 번씩 붙여 넣으면 됩니다. 만드는 방법은 아래 “Firebase 준비 방법”을 보세요.</p>
        <textarea id="fbCfg" rows="7" placeholder='const firebaseConfig = {\n  apiKey: "...",\n  authDomain: "...firebaseapp.com",\n  projectId: "...",\n  appId: "..."\n};'></textarea>
        <div class="btns"><button class="btn primary" data-act="fbSave">설정값 저장</button></div>`;
    }
    const email = S.user ? esc(S.user.email || S.user.displayName || S.user.uid) : '';
    return `<h3>기기 간 동기화 (Firebase)</h3>
      <p class="syncmsg ${S.status}">${esc(S.msg || '')}${S.status === 'connecting' ? '' : ''}</p>
      ${S.user ? `<p>로그인: <b>${email}</b></p><div class="btns"><button class="btn" data-act="fbPush">지금 서버에 저장</button><button class="btn" data-act="fbOut">로그아웃</button></div>`
        : (S.fb ? `<div class="btns"><button class="btn primary" data-act="fbGoogle">Google로 로그인</button></div>
        <div class="grid2"><label>이메일<input id="fbEmail" type="email" autocomplete="username"></label><label>비밀번호 (6자 이상)<input id="fbPw" type="password" autocomplete="current-password"></label></div>
        <div class="btns"><button class="btn" data-act="fbLogin">이메일 로그인</button><button class="btn" data-act="fbSignup">이메일 가입</button></div>` : '')}
      <div class="btns"><button class="btn danger sm" data-act="fbClear">설정값 지우기</button></div>`;
  }
  A.syncCard = syncCard;
  const RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}`;
  /* 손익 화면 탭: 실현 · 평가 · 전략 · 가상 계좌 · 증권사(계좌 대사·모의 주문). 마지막 탭은 기기에 기억 */
  /* 증권사 탭: 서버 조회 기록·모의 주문이 한 번이라도 있었던 기기에서만. 그 전에는 설정 › 도구에 설정 안내가 있음 */
  const bkOn = () => !!(A.bkSeen && A.bkSeen()), bkCards = () => `${A.bkHtml ? A.bkHtml() : ''}${A.botHtml ? A.botHtml() : ''}`;
  const pnlTabs = () => PNL_TABS.filter((x) => x[0] !== 'broker' || bkOn());
  const PNL_TABS = [['real', '실현'], ['strat', '전략'], ['paper', '가상 계좌'], ['broker', '증권사']];
  A.pnlTab = () => { let t = ui.pnlTab; if (!t) { try { t = localStorage.getItem('stockmgr.pnlTab'); } catch (e) { t = null; } } if (!pnlTabs().some((x) => x[0] === t)) { /* 고른 적이 없으면 기록이 있는 탭부터: 매도 기록 → 가상 계좌 → 실현(평가 손익은 종목 › 보유와 겹쳐 뺌) */ const hasSale = state.stocks.some((x) => (x.sales || []).length), hasHold = state.stocks.some((x) => !x.watch && !x.temp && SM.stockSummary(x, state.settings).qty > 0), hasPa = A.paAccts ? A.paAccts().length > 0 : false; t = hasSale || hasHold ? 'real' : hasPa ? 'paper' : 'real'; } ui.pnlTab = t; return t; };
  A.pnlGo = (tab) => { ui.pnlTab = tab; try { localStorage.setItem('stockmgr.pnlTab', tab); } catch (e) { /* 기억은 선택 */ } ui.view = 'pnl'; render(); window.scrollTo(0, 0); };
  Object.assign(A.handlers, { /* 실현 탭의 버튼들. 예전에는 입력칸 처리기(changeHandlers)에 잘못 들어 있어 눌러도 반응이 없었음 */
    pnlRange: (el) => { const t = todayStr(), y = +t.slice(0, 4), ago = (m) => { const d = new Date(); d.setMonth(d.getMonth() - m); return ymdLocal(d.getTime()); }, v = el.dataset.v; Object.assign(ui.pnl, v === 'ytd' ? { from: y + '-01-01', to: '' } : v === 'ly' ? { from: (y - 1) + '-01-01', to: (y - 1) + '-12-31' } : v === 'y1' ? { from: ago(12), to: '' } : v === 'm3' ? { from: ago(3), to: '' } : { from: '', to: '' }); render(); },
    tradeKind: (el) => { ui.pnl.kind = el.dataset.v; render(); },
    pnlFold: (el) => { const k = el.dataset.k, y = window.scrollY; if (!['totMore', 'tradeMore', 'grpMore'].includes(k)) return; ui[k] = !ui[k]; render(); if (ui[k]) window.scrollTo(0, y); else { const b = document.querySelector(`[data-act=pnlFold][data-k=${k}]`); if (b) b.scrollIntoView({ block: 'center' }); } },
  });
  A.handlers.pnlTab = (el) => A.pnlGo(el.dataset.v);
  { const P = A.renderers.pnl; A.renderers.pnl = function () { const t = A.pnlTab(), n = A.paAccts ? A.paAccts().length : 0; return `<div class="grpseg-wrap pnltabs"><div class="seg2 grpseg" role="tablist" aria-label="손익 보기">${pnlTabs().map(([v, l]) => `<button type="button" role="tab" class="${t === v ? 'on' : ''}" aria-selected="${t === v}" data-act="pnlTab" data-v="${v}">${l}${v === 'paper' && n ? ` <span class="count">${n}</span>` : ''}</button>`).join('')}</div></div><div class="pcols">${P.apply(this, arguments)}</div>`; }; } // PC 넓은 화면은 카드를 2단으로
  A.renderers.settings = function () {
    const s = state.settings;
    const f = (path, label, step) => `<label>${label}<input class="inp" data-setting="${path}" value="${path.split('.').reduce((o, k) => o[k], s)}" inputmode="decimal"></label>`;
    const T = {};
    T.basic = `<section class="card"><h2>수수료 · 세금 (%)</h2><p class="hint warn fold">아래 기본값은 예시입니다. 실제 요율은 증권사·시기에 따라 다르므로 직접 확인해서 고쳐 주세요. 이미 기록된 매도 건은 <b>매도 당시의 금액이 그대로 보존</b>되고, 바꾼 요율은 이후 계산에만 적용됩니다.</p>
      <div class="cols"><div><h4>국내</h4><div class="grid2">${f('kr.buyFee', '매수 수수료')}${f('kr.sellFee', '매도 수수료')}${f('kr.sellTax', '매도 거래세 등')}</div></div>
      <div><details class="perfbox usfee" ${state.stocks.some((x) => x.market === 'US') ? 'open' : ''}><summary>해외 <small class="muted">미국 주식이 있을 때만</small></summary><div class="grid2">${f('us.buyFee', '매수 수수료')}${f('us.sellFee', '매도 수수료')}${f('us.sellTax', '매도 시 기타 세금')}${f('us.taxRate', '양도세율')}${f('us.deduction', '연 기본공제(원)')}</div></details></div></div>
      <div class="grid2">${f('fxNow', '현재 환율 (원/$)')}<label>수익 색상<select data-setting="upColor" data-seg>${opts([['red', '빨강 수익 (한국식)'], ['green', '초록 수익 (해외식)']], s.upColor)}</select><small class="muted">한국식: 수익 빨강·손실 파랑 / 해외식: 수익 초록·손실 빨강</small></label></div></section>
      <section class="card"><h2>종목 바로가기 링크</h2>
      <div class="grid2"><label>링크 열기 방식 <small class="muted">(공시·뉴스 링크 포함)</small><select data-setting="linkMode" data-seg>${opts([['tab', '새 창'], ['browser', '기본 브라우저'], ['app', '앱 안에서 보기']], s.linkMode)}</select><small class="muted">새 창: 브라우저 새 탭 · 기본 브라우저: 안드로이드에서 앱 안 임시 탭을 피함 · 앱 안에서 보기: 이 앱의 보기 창(막는 사이트는 안 열림)</small></label></div>
      <details class="perfbox linkfold"><summary>링크 목록 고치기 <small class="muted">${s.links.length}개</small></summary>
      <p class="hint"><b>홈 화면에 설치한 앱</b>에서는 ‘새 창’이 앱 안의 인앱 탭(위에 X·제목·⋮가 있는 창)으로 열립니다. 이건 휴대폰(안드로이드)이 정하는 동작이라 앱 설정으로 막을 수 없습니다. 안드로이드에서 브라우저 쪽으로 보내려면 <b>기본 브라우저로 열기</b>를 고르세요. 기기에 따라 브라우저 선택 창이 뜰 수도 있고, 안 되는 기기에서는 원래 주소로 열립니다. (PC나 일반 브라우저에서는 새 창과 같습니다.)</p>
      <p class="hint">앱 안에서 보기는 사이트를 이 앱 화면 위에 띄웁니다. <b>네이버·구글 등 많은 사이트가 이 방식을 막아 두어서</b> 화면이 비거나 “연결을 거부했습니다”로 나올 수 있습니다. 그럴 때는 보기 창의 <b>새 창으로 열기</b>를 쓰거나 “이 사이트는 항상 새 창으로”를 눌러 두세요. 링크마다 따로 정하려면 아래 목록의 열기 방식을 바꾸세요.</p>
      ${(s.linkTabHosts || []).length ? `<div class="pinhosts"><small class="muted">새 창으로 고정한 사이트:</small> ${s.linkTabHosts.map((h) => `<span class="pinhost">${esc(h)}<button type="button" data-act="hostUnpin" data-host="${esc(h)}" aria-label="${esc(h)} 고정 해제">${ic('x')}</button></span>`).join('')}</div>` : ''}
      <p class="hint">종목 화면에 보이는 링크입니다. 주소에 <code>{code}</code>(종목코드/티커)와 <code>{name}</code>(종목명)을 넣으면 종목마다 자동으로 바뀝니다. 사이트 주소 형식이 바뀌면 여기서 직접 고치세요.</p>
      ${s.links.map((l, i) => `<div class="linkrow"><input class="inp" data-link="${i}.label" value="${esc(l.label)}" placeholder="이름"><input class="inp wide" data-link="${i}.url" value="${esc(l.url)}" placeholder="https://..."><select class="inp" data-link="${i}.market" aria-label="시장">${opts([['ALL', '전체'], ['KR', '국내'], ['US', '해외']], l.market || 'ALL')}</select><select class="inp" data-link="${i}.open" aria-label="열기 방식">${opts([['default', '기본 방식'], ['tab', '새 창'], ['browser', '브라우저로'], ['app', '앱 안에서']], l.open || 'default')}</select><button class="btn sm danger" data-act="linkDel" data-i="${i}" aria-label="삭제">${ic('x')}</button></div>`).join('')}
      <div class="btns"><button class="btn" data-act="linkAdd">${ic('plus')}링크 추가</button><button class="btn sm" data-act="linkReset">기본값으로</button></div></details></section>`;
    T.auto = (A.autoCard ? A.autoCard() : '') + (A.notifyCard ? A.notifyCard() : '') + (A.quoteCard ? A.quoteCard() : ''); // 신호 알림은 수집이 끝나면 돌기 때문에 자동 수집 옆에
    if (A.storeLine) setTimeout(A.storeLine, 0);
    T.sync = `<section class="card" id="syncCard">${syncCard()}</section>${A.autoBkCard ? A.autoBkCard() : ''}
      <section class="card"><h2>백업 / 복원 <small class="muted">파일</small></h2><p class="hint">동기화를 쓰더라도 정기적으로 백업 파일을 받아두세요. (브라우저 데이터 삭제, 로그인 문제에 대비)</p>
      <label class="chk"><input type="checkbox" id="expImg" checked> 매매 사유의 사진도 백업에 포함 (파일이 커질 수 있습니다)</label>
      <div class="btns"><button class="btn primary" data-act="export">백업 내려받기 (JSON)</button><label class="btn file">백업 불러오기<input type="file" accept=".json,application/json" data-change="import" hidden></label></div>
      <div class="btns"><button class="btn" data-act="gcImages">사용하지 않는 사진 정리</button><button class="btn danger" data-act="wipe">이 기기의 모든 데이터 삭제</button></div>
      <p class="hint">${state.lastBackupAt ? '마지막 백업: ' + new Date(state.lastBackupAt).toLocaleString('ko-KR') : '아직 백업한 적이 없습니다.'}</p></section>
      <section class="card"><details><summary><b>Firebase 준비 방법 (처음 한 번)</b></summary>
      <ol class="steps"><li><a href="https://console.firebase.google.com" target="_blank" rel="noopener">Firebase 콘솔</a>에서 프로젝트를 만듭니다 (Google Analytics는 꺼도 됩니다).</li>
      <li><b>Authentication → 시작하기 → Sign-in method</b>에서 <b>Google</b>과 <b>이메일/비밀번호</b>를 사용 설정합니다.</li>
      <li>Authentication → <b>Settings → Authorized domains</b>에 이 앱 주소의 도메인(예: <code>${esc(location.hostname || '아이디.github.io')}</code>)을 추가합니다.</li>
      <li><b>Firestore Database → 데이터베이스 만들기</b> (프로덕션 모드, 지역은 가까운 곳).</li>
      <li>Firestore <b>규칙(Rules)</b> 탭에 아래 내용을 붙여 넣고 <b>게시</b>합니다. 이 규칙이 “내 계정만 내 데이터 접근”을 보장하는 유일한 장치입니다.<pre id="rulesTxt">${esc(RULES)}</pre><button class="btn sm" data-act="copyRules">규칙 복사</button></li>
      <li>프로젝트 설정(톱니바퀴) → <b>일반 → 내 앱 → 웹 앱(&lt;/&gt;) 추가</b> 후 나오는 <code>firebaseConfig</code> 블록을 위 칸에 붙여 넣습니다.</li></ol></details></section>`;
    T.about = `${A.updateCard ? A.updateCard() : ''}
      <section class="card"><h2>이 앱에 대하여</h2><p class="hint">휴대폰에서는 브라우저 메뉴의 “홈 화면에 추가”로 앱처럼 설치할 수 있습니다. 백테스트용 가격 데이터는 용량 때문에 동기화되지 않고 기기별로 저장됩니다. 이 앱의 계산 결과는 참고용이며 투자 판단과 세금 신고의 책임은 사용자에게 있습니다.</p></section>`;
    T.tools = `<section class="card"><h2>도구</h2><p class="hint">자주 쓰지 않는 계산 도구는 아래 메뉴에서 열립니다(데이터에는 영향이 없습니다).</p><div class="row gap wrap"><button class="btn primary" data-act="nav" data-v="calc">${ic('calc')}평단가 계산기 · 목표 평단 역산 · 손익분기 매도가</button></div></section>${A.keysCard ? A.keysCard() : ''}${bkOn() ? '<section class="card"><div class="row between wrap"><h2>증권사</h2><button type="button" class="btn sm" data-act="pnlTab" data-v="broker">손익 › 증권사 열기</button></div><p class="muted">연결되어 손익 화면에 탭으로 나옵니다.</p></section>' : bkCards()}`;
    T.strat = A.stratSettingsHtml ? A.stratSettingsHtml() : '';
    const tabs = [['basic', '기본 설정'], ['strat', '전략'], ['auto', '자동 수집'], ['sync', '동기화 · 백업'], ['tools', '도구'], ['about', '앱 정보']];
    const cur = T[ui.setTab] !== undefined ? ui.setTab : 'basic';
    return `<div class="grpseg-wrap setseg"><div class="seg2 grpseg" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${cur === k}" class="${cur === k ? 'on' : ''}" data-act="setTab" data-v="${k}">${l}</button>`).join('')}</div></div>${T[cur]}`;
  };

  /* ---------- 이벤트 ---------- */
  const H = A.handlers;
  Object.assign(H, {
    qtip: (el, e) => { /* ? / ! 말풍선 열고 닫기. 화면 밖으로 나가면 안쪽으로 밀어 넣음 */
      if (e) { e.preventDefault(); e.stopPropagation(); }
      const q = el.parentNode, b = q && q.querySelector('.qbody'); if (!b) return;
      const on = b.hidden; qtipCloseAll(q); b.hidden = !on; el.setAttribute('aria-expanded', String(on)); b.style.marginLeft = '';
      if (on) { const r = b.getBoundingClientRect(), W = document.documentElement.clientWidth, pad = 8; if (r.right > W - pad) b.style.marginLeft = (W - pad - r.right) + 'px'; else if (r.left < pad) b.style.marginLeft = (pad - r.left) + 'px'; }
    },
    nav: (el) => { ui.view = el.dataset.v; if (ui.view === 'stocks') { ui.heldOpen = true; ui.watchOpen = true; } render(); window.scrollTo(0, 0); }, // 종목 화면에 들어오면 보유 목록은 펼친 채로
    sideToggle: () => { ui.sideRail = !ui.sideRail; try { localStorage.setItem('stockmgr.sideRail', ui.sideRail ? '1' : '0'); } catch (e) { /* ignore */ } render(); },
    goSettings: (el) => { ui.view = 'settings'; if (el && el.dataset && el.dataset.tab) ui.setTab = el.dataset.tab; render(); window.scrollTo(0, 0); },
    setTab: (el) => { ui.setTab = el.dataset.v; render(); window.scrollTo(0, 0); },
    tab: (el) => { A.stkEnter(); ui.stockId = el.dataset.id; ui.selected.clear(); ui.heldOpen = false; ui.watchOpen = false; render(); A.focusDetail(); },
    stkList: () => { if (ui.stockTab === 'watch') ui.watchOpen = true; else ui.heldOpen = true; render(); window.scrollTo(0, ui.listY || 0); }, // 목록 화면으로(보던 위치로)
    stkStep: (el) => { ui.stockId = el.dataset.id; ui.selected.clear(); render(); A.focusDetail(); }, // 이전·다음 종목
    heldSort: (el) => { const v = el.dataset.v || ''; if (el.dataset.col && ui.heldSort === v) ui.heldDir = ui.heldDir === 'asc' ? 'desc' : 'asc'; else ui.heldDir = el.dataset.col && v === 'name' ? 'asc' : 'desc'; ui.heldSort = v; render(); }, // 칸 제목을 다시 누르면 오름/내림 전환
    addStock: () => stockForm(null),
    editStock: () => stockForm(curStock()),
    delStock: () => {
      const st = curStock();
      if (!confirm(`“${st.name}” 종목을 삭제할까요?\n\n매수 ${st.lots.length}건과 매도 기록 ${st.sales.length}건, 이 종목의 실현손익 기록이 모두 삭제됩니다. 되돌릴 수 없습니다.`)) return;
      delNotes(SM.noteKeysOfStock(st));
      state.stocks = state.stocks.filter((s) => s.id !== st.id);
      ui.stockId = state.stocks[0] ? state.stocks[0].id : null; ui.selected.clear(); ui.heldOpen = true; ui.watchOpen = true; // 지운 뒤에는 목록으로
      save(); render();
    },
    addLot: () => { const st = curStock(), bh = st && st.market === 'KR' && A.buyHint ? A.buyHint(st.code) : null; lotForm(st, null, bh ? { prefill: { qty: bh.qty }, hint: `오늘 매수 후보의 수량(${fmtNum(bh.qty, 0)}주)으로 채웠습니다. 실제 체결가와 수량으로 고쳐서 저장하세요.` } : undefined); },
    editLot: (el) => { const st = curStock(); lotForm(st, st.lots.find((l) => l.id === el.dataset.id)); },
    delLot: (el) => {
      const st = curStock(), l = st.lots.find((x) => x.id === el.dataset.id);
      if (!confirm(`${l.no}번 순번을 삭제할까요?`)) return;
      try { SM.deleteLot(st, l.id); } catch (e) { return toast(e.message, true); }
      delNotes(['lot_' + l.id]);
      ui.selected.delete(l.id); save(); render();
    },
    splitLot: (el) => {
      const st = curStock(), l = st.lots.find((x) => x.id === el.dataset.id);
      ask(`${l.no}번 분할`, `분리해서 새 순번으로 만들 수량 (현재 ${l.qty}주)`, '', (v) => {
        try { const nl = SM.splitLot(st, l.id, v); toast(`${nl.no}번으로 ${nl.qty}주를 분리했습니다`); } catch (e) { return toast(e.message, true); }
        save(); closeModal(); render();
      });
    },
    unmerge: (el) => {
      const st = curStock();
      try { SM.unmergeLot(st, el.dataset.id); } catch (e) { return toast(e.message, true); }
      delNotes(['lot_' + el.dataset.id]); // 병합 때 합쳐 만든 사유는 정리 (원래 순번의 사유는 그대로)
      ui.selected.clear(); save(); render(); toast('병합을 취소하고 원래 순번으로 되돌렸습니다');
    },
    mergeSel: () => {
      const st = curStock();
      const ids = [...ui.selected];
      const nums = ids.map((id) => (st.lots.find((l) => l.id === id) || {}).no).filter(Boolean).sort((a, b) => a - b);
      if (!confirm(`${nums.join('번, ')}번을 하나의 순번(평단가 기준)으로 병합할까요?\n병합 후에도 “병합취소”로 원래 순번으로 되돌릴 수 있습니다.`)) return;
      let merged;
      try { merged = SM.mergeLots(st, ids); } catch (e) { return toast(e.message, true); }
      mergeNotes(merged.parts, merged);
      ui.selected.clear(); save(); render(); toast('병합했습니다');
    },
    openSell: () => openSell(curStock()),
    delSale: (el) => {
      const st = curStock(), s = st.sales.find((x) => x.id === el.dataset.id);
      if (!confirm(`${s.date} 매도 기록(${s.qty}주)을 삭제할까요?\n해당 순번의 잔여 수량이 원래대로 돌아옵니다.`)) return;
      delNotes(['sale_' + s.id]);
      st.sales = st.sales.filter((x) => x.id !== s.id); save(); render();
    },
    closeModal: () => closeModal(),
    lotToggle: (el, e) => {
      if (e && e.target.closest('input,button,a,label,select')) return;
      const id = el.dataset.id;
      if (ui.openLots.has(id)) ui.openLots.delete(id); else ui.openLots.add(id);
      el.classList.toggle('open');
    },
    lotFilter: (el) => { ui.showSold = el.dataset.v === 'all'; render(); },
    selAll: () => {
      const st = curStock();
      const held = st.lots.filter((l) => SM.lotRem(st, l) > 0);
      if (held.some((l) => ui.selected.has(l.id))) ui.selected.clear(); else held.forEach((l) => ui.selected.add(l.id));
      render();
    },
    goStock: (el) => { A.stkEnter(); ui.temp = null; ui.stockId = el.dataset.id; const t = state.stocks.find((x) => x.id === ui.stockId); ui.stockTab = t && t.watch ? 'watch' : (t && SM.isClosed(t) ? 'sold' : 'held'); ui.selected.clear(); ui.heldOpen = false; ui.watchOpen = false; ui.view = 'stocks'; if (el.dataset.dt) ui.dTab = el.dataset.dt; render(); A.focusDetail(); },
    stockTab: (el) => { if (el.dataset.go) ui.view = 'stocks'; ui.temp = null; ui.stockTab = el.dataset.v; const first = ['held', 'watch', 'sold'].includes(ui.stockTab) ? state.stocks.find((x) => ui.stockTab === 'watch' ? !!x.watch : ui.stockTab === 'sold' ? SM.isClosed(x) : (!x.watch && !SM.isClosed(x))) : null; ui.stockId = first ? first.id : null; ui.selected.clear(); ui.heldOpen = true; ui.watchOpen = true; render(); window.scrollTo(0, 0); },
    dTab: (el) => { ui.dTab = el.dataset.v; render(); if (ui.dTab === 'chart' && A.wideLayout()) { const c = document.getElementById('chartCard'); if (c) { window.scrollTo(0, c.getBoundingClientRect().top + window.scrollY - 8); return; } } const t = document.querySelector('.dtabs'); if (t) { const y = t.getBoundingClientRect().top + window.scrollY - 8; if (window.scrollY > y) window.scrollTo(0, y); } }, // 넓은 화면의 차트 탭은 차트가 화면 맨 위에 오게
    toWatch: () => { const st = curStock(); if (st.lots.length) return toast('매수 기록이 있는 종목은 관심 종목으로 옮길 수 없습니다', true); st.watch = true; st.watchAt = Date.now(); ui.stockTab = 'watch'; ui.watchOpen = false; save(); render(); toast('관심 종목으로 옮겼습니다'); },
    toHeld: () => { const st = curStock(); st.watch = false; ui.stockTab = 'held'; ui.heldOpen = false; save(); render(); toast('보유 종목으로 옮겼습니다 (실제 매수 기록을 추가하세요)'); },
    collectToggle: () => { const st = curStock(); st.collect = st.collect === false; st.collectSet = true; save(); render(); // 사용자가 직접 켜고 끈 것은 기억(꺼 둔 종목은 다시 켜지지 않음)
      const code = String(st.code || '').trim();
      if (st.collect && st.market !== 'KR') return toast('해외 종목은 자동 수집을 지원하지 않아 수집 대상 목록에 들어가지 않습니다.', true);
      if (st.collect && !/^[0-9A-Z]{6}$/.test(code)) return toast(`종목코드가 ${code ? '“' + code + '”로 6자리(숫자·영문 대문자) 코드가 아니라' : '비어 있어'} 목록에 들어가지 않습니다. ⋯ 메뉴 › 종목 수정에서 6자리 코드를 입력하세요.`, true);
      toast(st.collect ? '자동 수집 대상에 포함했습니다. 공개 저장소의 목록에 이 종목이 보입니다.' : '자동 수집 대상에서 뺐습니다'); },
    stratDel: (el) => { const st = curStock(), q = (st.strats || [])[Number(el.dataset.i)]; if (!q || !confirm(`“${q.name}” 전략 연결을 해제할까요? (매수 순번에 남은 전략 표시는 그대로입니다)`)) return; st.strats.splice(Number(el.dataset.i), 1); save(); render(); },
    stratOpenSim: (el) => { const st = curStock(), q = (st.strats || [])[Number(el.dataset.i)]; if (!q || !q.cfg || !A.ui.bt) return toast('저장된 전략 설정이 없습니다', true); const bt = A.ui.bt; bt.cfg = JSON.parse(JSON.stringify(q.cfg)); bt.strategyId = (q.id && state.strategies.some((x) => x.id === q.id)) ? q.id : ''; bt.result = null; bt.val = null; bt.condOpen = ''; bt.wrap = null; A.handlers.simForStock(); },
    simForStock: () => { const st = curStock(); if (A.ui.bt) { A.ui.bt.stockId = st.id; A.ui.bt.simTab = 'bt'; if (A.btPickStock) A.btPickStock(st.id); } ui.view = 'backtest'; render(); window.scrollTo(0, 0); },
    note: (el) => openNote(el.dataset.key),
    fillQty: (el) => { const fm = document.getElementById('mform'); if (!fm || !fm.elements.qty) return; fm.elements.qty.value = el.dataset.qty; fm.dataset.drv = 'qty'; if (fm.elements.price && !num(fm.elements.price.value) && num(el.dataset.px) > 0) fm.elements.price.value = el.dataset.px; lotPrevRefresh(); },
    reasons: () => { const st = curStock(); if (st) A.reasonsOpen(st); },
    rsFilter: (el) => { ui.rsFilter = el.dataset.v; A.rsRefresh(); },
    noteEdit: (el) => editNote(el.dataset.key),
    divAdd: () => {
      const st = curStock(); if (!st) return;
      const us = st.market === 'US', cur = SM.curOf(st);
      openModal(`<h3>배당 기록 · ${esc(st.name)}</h3>
        <label>수령일<input type="date" name="date" value="${todayStr()}" required></label>
        <label>배당금 (세전, ${us ? '달러' : '원'}) <small class="muted">총액 기준</small><input name="gross" inputmode="decimal" data-divcalc placeholder="${us ? '예: 12.5' : '예: 85000'}" required></label>
        <label>세금 <small class="muted">(비우면 ${us ? '해외 15%' : '국내 15.4%'} 자동)</small><input name="tax" inputmode="decimal" data-divcalc placeholder="자동 계산"></label>
        ${us ? `<label>환율 (원/$) <small class="muted">비우면 현재 환율 ${fmtNum(state.settings.fxNow, 0)}</small><input name="fx" inputmode="decimal" data-divcalc placeholder="${state.settings.fxNow}"></label>` : ''}
        <label>메모 (선택)<input name="note" maxlength="100" placeholder="예: 2025 결산배당"></label>
        <div class="box" id="divPrev"><span class="muted">배당금을 입력하면 세후 수령액이 계산됩니다.</span></div>
        <div class="btns"><button class="btn primary" type="submit">저장</button><button class="btn" type="button" data-act="closeModal">취소</button></div>`, (fd) => {
        try { SM.addDividend(st, { date: fd.get('date'), gross: fd.get('gross'), tax: fd.get('tax'), fx: fd.get('fx'), note: fd.get('note') }, state.settings); }
        catch (e) { return toast(e.message, true); }
        ui.sec.div = true; save(); closeModal(); render(); toast('배당을 기록했습니다');
      });
    },
    divDel: (el) => { const st = curStock(); if (!st || !confirm('이 배당 기록을 삭제할까요?')) return; SM.removeDividend(st, el.dataset.id); save(); render(); },
    addEvent: () => {
      const st = curStock();
      try { SM.addEvent(st, { date: document.getElementById('evDate').value, kind: document.getElementById('evKind').value, title: document.getElementById('evTitle').value }); }
      catch (e) { return toast(e.message, true); }
      save(); render(); toast('일정을 추가했습니다');
    },
    delEvent: (el) => { SM.removeEvent(curStock(), el.dataset.id); save(); render(); },
    splitAdj: () => {
      const st = curStock();
      openModal(`<h3>액면분할 · 병합 조정 · ${esc(st.name)}</h3>
        <p class="hint">주식 수와 단가를 한 번에 조정합니다. <b>투자 금액과 손익은 그대로</b>이고 모든 순번·매도 기록의 수량과 단가가 같은 비율로 바뀝니다. 분할일 이전에 입력해 둔 기록을 분할 후 기준에 맞출 때 사용하세요.</p>
        <label>기존 1주가 몇 주가 되나요?<input name="ratio" inputmode="decimal" placeholder="1:5 분할이면 5 · 10주→1주 병합이면 0.1" required></label>
        <label>분할/병합일<input type="date" name="date" value="${todayStr()}"></label>
        <p class="hint warn">되돌리려면 반대 비율(예: 5 → 0.2)로 다시 조정하세요. 백테스트용 가격 데이터는 자동으로 바뀌지 않습니다. 조정 전에 백업을 권합니다.</p>
        <div class="btns"><button class="btn primary" type="submit">조정하기</button><button class="btn" type="button" data-act="closeModal">취소</button></div>`, (fd) => {
        const r = num(fd.get('ratio'));
        const before = SM.stockSummary(st, state.settings);
        if (!confirm(`현재 보유 ${fmtNum(before.qty, 4)}주 → ${fmtNum(before.qty * r, 4)}주 (평단 ${fmtMoney(before.avg, SM.curOf(st))} → ${fmtMoney(before.avg / r, SM.curOf(st))})\n모든 순번과 매도 기록에 적용합니다. 진행할까요?`)) return;
        try { SM.splitAdjust(st, r, fd.get('date')); } catch (e) { return toast(e.message, true); }
        save(); closeModal(); render(); toast('조정했습니다');
      });
    },
    priceAll: () => {
      const hold = state.stocks.filter((st) => st.watch || SM.stockSummary(st, state.settings).qty > 0);
      if (!hold.length) return toast('보유 중인 종목이 없습니다', true);
      const hasUS = hold.some((s) => s.market === 'US');
      openModal(`<h3>현재가 한 번에 입력</h3><p class="hint">바뀐 값만 저장되고, 입력한 날짜가 함께 기록됩니다.</p>
        ${hold.map((st) => { const age = SM.priceAge(st); return `<label>${esc(st.name)} (${SM.curOf(st)}) <small class="${age > 3 ? 'stale' : 'muted'}">${st.price ? (age > 365 ? '입력일 불명' : age === 0 ? '오늘 입력' : age + '일 전 입력') : '미입력'}</small><input name="p_${st.id}" value="${st.price == null ? '' : st.price}" inputmode="decimal"></label>`; }).join('')}
        ${hasUS ? `<label>현재 환율 (원/$)<input name="fx" value="${state.settings.fxNow}" inputmode="decimal"></label>` : ''}
        <div class="btns"><button class="btn primary" type="submit">저장</button><button class="btn" type="button" data-act="closeModal">취소</button></div>`, (fd) => {
        let n = 0;
        for (const st of hold) {
          const v = fd.get('p_' + st.id);
          if (String(v).trim() === String(st.price == null ? '' : st.price)) continue;
          SM.setPrice(st, String(v).trim() === '' ? null : num(v)); n++;
        }
        if (hasUS && num(fd.get('fx')) > 0) state.settings.fxNow = num(fd.get('fx'));
        save(); closeModal(); render(); toast(n ? `${n}개 종목의 현재가를 저장했습니다` : '바뀐 값이 없습니다');
      });
    },
    linkAdd: () => { state.settings.links.push({ id: SM.uid(), label: '새 링크', url: 'https://example.com/?q={name}', market: 'ALL' }); save(); render(); },
    linkDel: (el) => { state.settings.links.splice(+el.dataset.i, 1); save(); render(); },
    linkReset: () => { if (!confirm('링크 목록을 기본값으로 되돌릴까요?')) return; state.settings.links = SM.DEFAULT_SETTINGS().links; save(); render(); },
    gcImages: async () => { const n = await SM.media.gcImages(); toast(n ? `사용하지 않는 사진 ${n}장을 정리했습니다` : '정리할 사진이 없습니다'); },
    sellFill: () => {
      const st = sellCtx().tg;
      const total = num(document.getElementById('sTotal').value);
      if (!(total > 0)) return toast('총 매도 수량을 입력하세요', true);
      const alloc = SM.allocate(st, total, document.getElementById('sStrat').value);
      document.querySelectorAll('.sellrow').forEach((tr) => {
        const q = alloc[tr.dataset.lot] || 0;
        tr.querySelector('.sq').value = q || '';
        tr.querySelector('.schk').checked = q > 0;
      });
      sellRefresh();
    },
    sellAll: () => {
      const st = sellCtx().tg;
      document.querySelectorAll('.sellrow').forEach((tr) => {
        tr.querySelector('.sq').value = SM.lotRem(st, st.lots.find((l) => l.id === tr.dataset.lot));
        tr.querySelector('.schk').checked = true;
      });
      sellRefresh();
    },
    calcAdd: () => { ui.calc.buys.push({ qty: '', price: '' }); render(); },
    calcDel: (el) => { ui.calc.buys.splice(+el.dataset.i, 1); if (!ui.calc.buys.length) ui.calc.buys.push({ qty: '', price: '' }); render(); },
    export: async () => {
      const withImages = !document.getElementById('expImg') || document.getElementById('expImg').checked;
      let media = { notes: [], images: [] };
      try { media = await SM.media.exportAll(withImages); } catch (e) { toast('매매 사유를 읽지 못했습니다: ' + e.message, true); }
      state.lastBackupAt = Date.now(); save();
      const data = { app: 'stock-manager', exportedAt: new Date().toISOString(), state, media, paper: A.paAccts ? A.paAccts() : [] };
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `주식관리백업_${todayStr()}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      toast(`백업했습니다 (매매 사유 ${media.notes.length}개${withImages ? ', 사진 ' + media.images.length + '장' : ''})`);
    },
    wipe: async () => {
      if (!confirm('이 기기의 모든 데이터를 삭제합니다.\n(동기화가 켜져 있으면 다른 기기와 서버의 데이터는 그대로입니다. 하지만 이후 이 기기에서 저장하면 서버도 빈 데이터로 덮어써질 수 있습니다.)\n\n계속할까요?')) return;
      if (!confirm('정말 삭제할까요? 먼저 백업을 내려받았는지 확인하세요.')) return;
      state = SM.newState(); ui.stockId = null; await SM.media.wipeLocal(); save(); render();
    },
    copyRules: () => { try { navigator.clipboard.writeText(RULES); toast('규칙을 복사했습니다'); } catch (e) { toast('복사하지 못했습니다. 직접 선택해 복사하세요', true); } },
    fbSave: () => {
      try { SM.sync.saveCfg(SM.sync.parseConfigText(document.getElementById('fbCfg').value)); } catch (e) { return toast(e.message, true); }
      toast('저장했습니다. 연결합니다…');
      SM.sync.init(syncHooks);
    },
    fbClear: () => { if (!confirm('Firebase 설정값을 이 기기에서 지울까요? (서버의 데이터는 그대로입니다)')) return; SM.sync.signOut().catch(() => {}); SM.sync.clearCfg(); location.reload(); },
    fbGoogle: () => SM.sync.signInGoogle().catch((e) => toast(e.message, true)),
    fbLogin: () => SM.sync.emailAuth(document.getElementById('fbEmail').value.trim(), document.getElementById('fbPw').value, false).catch((e) => toast(e.message, true)),
    fbSignup: () => SM.sync.emailAuth(document.getElementById('fbEmail').value.trim(), document.getElementById('fbPw').value, true).catch((e) => toast(e.message, true)),
    fbOut: () => SM.sync.signOut(),
    fbPush: () => SM.sync.push(),
  });

  const C = A.changeHandlers;
  Object.assign(C, {
    target: (el) => { const st = curStock(); st.target = el.value.trim() === '' ? null : num(el.value); save(); render(); },
    watchSort: (el) => { ui.watchSort = el.value; render(); },
    price: (el) => { const st = curStock(); SM.setPrice(st, el.value.trim() === '' ? null : num(el.value)); save(); render(); },
    lotSort: (el) => { ui.lotSort = el.value; render(); },
    journalOnly: (el) => { ui.journalOnly = el.checked; render(); },
    fxNow: (el) => { state.settings.fxNow = num(el.value, 1400); save(); render(); },
    showSold: (el) => { ui.showSold = el.checked; render(); },
    selLot: (el) => { if (el.checked) ui.selected.add(el.dataset.id); else ui.selected.delete(el.dataset.id); render(); },
    pnlf: (el) => { ui.pnl[el.dataset.k] = el.value; render(); },
    calcLoad: (el) => {
      const st = state.stocks.find((s) => s.id === el.value);
      if (!st) return;
      const sm = SM.stockSummary(st, state.settings);
      Object.assign(ui.calc, { market: st.market, baseQty: sm.qty ? String(sm.qty) : '', baseAvg: sm.avg ? String(Math.round(sm.avg * 100) / 100) : '', beAvg: sm.avgInclFee ? String(Math.round(sm.avgInclFee * 100) / 100) : '' });
      render();
    },
    import: (el) => {
      const file = el.files[0];
      if (!file) return;
      const rd = new FileReader();
      rd.onload = async () => {
        try {
          const o = JSON.parse(rd.result);
          const incoming = SM.normalizeState(o.state || o);
          const nn = o.media && o.media.notes ? o.media.notes.length : 0, ni = o.media && o.media.images ? o.media.images.length : 0;
          if (!incoming.stocks.length && !confirm('불러올 종목이 없습니다. 그래도 현재 데이터를 비울까요?')) return;
          if (!confirm(`백업 파일: 종목 ${incoming.stocks.length}개, 매매 사유 ${nn}개, 사진 ${ni}장\n현재 이 기기의 데이터를 이 파일로 교체할까요?`)) return;
          A.restoreState(incoming); if (o.media) await SM.media.importAll(o.media);
          const pr = Array.isArray(o.paper) && A.paRestore ? A.paRestore(o.paper) : { add: 0 }; /* 가상 계좌는 지금 없는 것만 되살림 */
          render(); toast('복원했습니다' + (pr.add ? ` · 가상 계좌 ${pr.add}개 되살림` : ''));
        } catch (e) { toast('백업 파일을 읽지 못했습니다: ' + e.message, true); }
        el.value = '';
      };
      rd.readAsText(file);
    },
  });

  // 배당 입력 창: 세후 수령액 미리보기
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el || !el.dataset || el.dataset.divcalc === undefined) return;
    const m = el.closest('.modal'), prev = m && m.querySelector('#divPrev'), st = curStock();
    if (!prev || !st) return;
    const us = st.market === 'US', g = num(m.querySelector('[name=gross]').value), tv = m.querySelector('[name=tax]').value, fxEl = m.querySelector('[name=fx]');
    if (!(g > 0)) { prev.innerHTML = '<span class="muted">배당금을 입력하면 세후 수령액이 계산됩니다.</span>'; return; }
    const auto = String(tv).trim() === '', tax = auto ? Math.round(g * SM.DIV_TAX[us ? 'US' : 'KR']) / 100 : num(tv);
    if (!(tax >= 0) || tax > g) { prev.innerHTML = '<span class="warn">세금은 0 이상, 배당금 이하여야 합니다.</span>'; return; }
    const fx = us ? (num(fxEl && fxEl.value) > 0 ? num(fxEl.value) : state.settings.fxNow) : 1, cur = SM.curOf(st);
    prev.innerHTML = `세후 수령 <b>${fmtMoney(g - tax, cur)}</b>${us ? ` <small class="muted">(≈ ${fmtMoney((g - tax) * fx, 'KRW')})</small>` : ''}<br><small class="muted">세금 ${fmtMoney(tax, cur)}${auto ? ' (자동 ' + SM.DIV_TAX[us ? 'US' : 'KR'] + '%)' : ''}</small>`;
  });
  document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (d && d.matches && d.matches('details[data-fold]')) (ui.folds = ui.folds || {})[d.dataset.fold] = d.open;
    if (d && d.matches && d.matches('details.sec[data-sec]')) ui.sec[d.dataset.sec] = d.open;
  }, true);
  document.addEventListener('click', (e) => {
    document.querySelectorAll('details.menu[open]').forEach((d) => { if (!d.contains(e.target) || e.target.closest('.menu-body button')) d.open = false; });
    if (!(e.target.closest && e.target.closest('.qtip'))) qtipCloseAll(null);
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (el.tagName === 'A') e.preventDefault();
    const h = H[el.dataset.act];
    if (h) h(el, e);
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (A.lotPrev && el.closest && el.closest('#mform')) { lotPrevRefresh(); return; }
    if (el.dataset && el.dataset.change && C[el.dataset.change]) return C[el.dataset.change](el, e);
    if (el.dataset && el.dataset.link) {
      const [i, k] = el.dataset.link.split('.');
      const lk = state.settings.links[+i];
      if (lk) { lk[k] = el.value.trim(); save(); toast('저장했습니다'); }
      return;
    }
    if (el.dataset && el.dataset.setting) {
      const path = el.dataset.setting.split('.'); let o = state.settings;
      for (let i = 0; i < path.length - 1; i++) o = o[path[i]];
      const k = path[path.length - 1];
      if (k === 'collectFrom' || k === 'collectTo') {
        const v = String(el.value || '').trim(), other = k === 'collectFrom' ? o.collectTo : o.collectFrom;
        const bad = v && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v)));
        const order = v && other && (k === 'collectFrom' ? v > other : other > v);
        if (bad || order) { toast(bad ? '날짜 형식이 올바르지 않습니다' : '시작일이 종료일보다 늦을 수 없습니다', true); render(); return; }
        o[k] = v; save(); render(); return;
      }
      o[k] = ['upColor', 'linkMode'].includes(k) ? el.value : k === 'collectYears' ? Math.min(15, Math.max(1, Math.round(num(el.value, o[k])))) : num(el.value, o[k]);
      save();
      if (k === 'upColor' || k === 'collectYears') render(); else toast('저장했습니다');
    }
    if (el.closest && el.closest('.sellrow') && el.classList.contains('schk')) {
      const tr = el.closest('.sellrow'), st = curStock();
      const rem = SM.lotRem(st, st.lots.find((l) => l.id === tr.dataset.lot));
      tr.querySelector('.sq').value = el.checked ? rem : '';
      sellRefresh();
    }
  });
  document.addEventListener('focusin', (e) => { const el = e.target; if (el && el.name === 'amount' && el.closest && el.closest('#mform') && A.lotPrev) setTimeout(() => { try { el.select(); } catch (x) { /* 무시 */ } }, 0); }); // 수량으로 채워진 금액 칸을 누르면 전체 선택 → 바로 새 금액을 입력
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (A.lotPrev && el.closest && el.closest('#mform')) { const fm = document.getElementById('mform'); if (fm && (el.name === 'amount' || el.name === 'qty')) fm.dataset.drv = el.name === 'amount' ? 'amt' : 'qty'; lotPrevRefresh(); return; }
    if (A.sell && el.closest && el.closest('#mform')) {
      if (el.id === 'sTotal' || el.id === 'sAmt') { // 수량 ↔ 금액 연동 + 순번에 자동 배분
        const ctx0 = sellCtx(), px = num((document.getElementById('sPrice') || {}).value), tot = document.getElementById('sTotal'), amt = document.getElementById('sAmt');
        if (ctx0 && px > 0) {
          const hold = SM.stockSummary(ctx0.tg, ctx0.set).qty;
          if (el.id === 'sAmt') { let q = ctx0.tg.market === 'US' ? Math.floor(num(amt.value) / px * 1e4) / 1e4 : Math.floor(num(amt.value) / px); q = Math.max(0, Math.min(q, hold)); tot.value = q > 0 ? String(q) : ''; } else amt.value = num(tot.value) > 0 ? String(Math.round(num(tot.value) * px * 100) / 100) : '';
          const total = Math.min(num(tot.value), hold);
          if (total > 0) { const alloc = SM.allocate(ctx0.tg, total, document.getElementById('sStrat').value); document.querySelectorAll('.sellrow').forEach((tr) => { const q = alloc[tr.dataset.lot] || 0; tr.querySelector('.sq').value = q || ''; tr.querySelector('.schk').checked = q > 0; }); }
          else document.querySelectorAll('.sellrow').forEach((tr) => { tr.querySelector('.sq').value = ''; tr.querySelector('.schk').checked = false; });
        }
      }
      sellRefresh(); return;
    }
    if (el.dataset && el.dataset.calc) {
      const k = el.dataset.calc;
      ui.calc[k] = el.type === 'checkbox' ? el.checked : el.value;
      if (k === 'market' || el.type === 'checkbox') return calcOut();
      return calcOut();
    }
    if (el.dataset && el.dataset.calcbuy) {
      const [i, k] = el.dataset.calcbuy.split('.');
      ui.calc.buys[+i][k] = el.value; calcOut();
    }
    for (const fn of Object.values(A.inputHandlers)) fn(el, e);
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id === 'mform') {
      e.preventDefault();
      if (modalSubmit) modalSubmit(new FormData(e.target));
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modalSubmit) closeModal(); });

  /* ---------- 부팅 ---------- */
  const syncHooks = {
    getState: () => state,
    setState: (remote) => {
      state = SM.normalizeState(remote); base = snap(state);
      if (!state.stocks.find((s) => s.id === ui.stockId)) ui.stockId = state.stocks[0] ? state.stocks[0].id : null;
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
      if (!A.sell && !modalSubmit) render();
    },
    onChange: () => {
      document.querySelectorAll('.syncbox').forEach((b) => { b.innerHTML = syncBadge(); });
      const c = document.getElementById('syncCard');
      if (c && !document.activeElement.closest('#syncCard')) c.innerHTML = syncCard();
      else if (c && SM.sync.S.status !== 'connecting') c.innerHTML = syncCard();
    },
  };
  /* ---------- 뒤로 가기: 입력 중이거나 홈에서 뒤로 가면 바로 꺼지지 않고 물어봄 ----------
     기본 기록(sm:0) 위에 보호 기록(sm:1)을 하나 쌓아 두고, 뒤로 가기로 sm:0에 닿으면(= 앱이 꺼질 상황) 상황에 맞게 처리한 뒤 다시 쌓음.
     차트 전체화면·링크 보기 등이 쌓는 기록은 그 위에 있으므로 영향 없음. */
  (function guardBack() {
    const arm = () => { try { history.pushState({ sm: 1 }, ''); } catch (e) { /* 무시 */ } };
    try { history.replaceState({ sm: 0 }, ''); } catch (e) { /* 무시 */ }
    arm();
    document.addEventListener('input', (e) => { if (e.target && e.target.closest && e.target.closest('#modal-root')) modalDirty = true; });
    window.addEventListener('popstate', (e) => {
      if (!e.state || e.state.sm !== 0) return;
      const open = !!document.querySelector('#modal-root .overlay');
      if (open) { if (modalDirty && !confirm('입력 중인 내용이 있습니다. 닫을까요?')) { arm(); return; } closeModal(); arm(); return; }
      if (ui.view === 'stocks' && ui.stkFrom !== 'out' && document.getElementById('stkBack')) { // 상세 → 목록(추천에서 왔으면 추천)
        if (ui.stkFrom === 'rec') { ui.stockTab = 'rec'; render(); window.scrollTo(0, ui.listY || 0); } else H.stkList();
        arm(); return;
      }
      if (ui.view !== 'home') { ui.view = 'home'; render(); window.scrollTo(0, 0); arm(); return; }
      if (confirm('앱을 종료할까요?')) { try { history.back(); } catch (x) { /* 무시 */ } } else arm();
    });
    window.addEventListener('beforeunload', (e) => { if (modalDirty && document.querySelector('#modal-root .overlay')) { e.preventDefault(); e.returnValue = ''; } });
  })();
  Object.assign(A, { qn, fd, abtn, section, lotForm, openSell, noteLine, ymdLocal });
  // 주소 뒤 #stock=<id>&tab=chart 또는 #code=005930 으로 열면 그 종목(새 창에서 열기)
  function openFromHash() {
    const h = new URLSearchParams(String(location.hash || '').replace(/^#/, '')); if (!h.get('stock') && !h.get('code')) return null;
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { /* 무시 */ }
    const s = h.get('stock') && state.stocks.find((x) => x.id === h.get('stock')), tab = h.get('tab');
    if (s) { ui.view = 'stocks'; ui.stockId = s.id; ui.stockTab = s.watch ? 'watch' : SM.isClosed(s) ? 'sold' : 'held'; if (tab) ui.dTab = tab; return null; }
    return h.get('code') ? { code: h.get('code'), name: h.get('name') || h.get('code') } : null;
  }
  A.newWindowUrl = (o) => location.pathname + location.search + '#' + new URLSearchParams(o).toString();
  A.openNewWindow = (o) => { const url = A.newWindowUrl(o), pc = typeof matchMedia !== 'undefined' && matchMedia('(hover: hover)').matches; const w = window.open(url, '_blank', pc ? `popup,width=${Math.min(1400, screen.availWidth || 1400)},height=${Math.min(950, screen.availHeight || 950)}` : ''); if (!w && !pc) location.href = url; return w; }; // PC·덱스: 새 창, 휴대폰: 새 탭
  A.boot = function () {
    load();
    const fromCode = openFromHash();
    render();
    if (fromCode && A.openCode) setTimeout(() => A.openCode(fromCode.code, fromCode.name), 0);
    SM.sync.init(syncHooks);
    if (SM.update) SM.update.boot();
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
