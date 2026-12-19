/* 키보드 단축키(설정에서 바꿈) + 종목 우클릭 메뉴. 단축키는 기기별 저장(localStorage) */
(function () {
  'use strict';
  const A = SM.app, esc = SM.esc || ((s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const KEY_LS = 'stockmgr.keys';
  const ui = () => A.ui, st = () => A.getState();
  const vis = (el) => !!(el && el.offsetParent !== null && !el.disabled);
  const clickFirst = (sel) => { const el = [...document.querySelectorAll(sel)].find(vis); if (el) { el.click(); return true; } return false; };
  const toast = (m, bad) => A.toast && A.toast(m, bad);
  const curChart = () => (A._chart && document.querySelector('canvas.stockchart') ? A._chart() : null);
  const go = (v) => A.handlers.nav({ dataset: { v } });
  const tabOf = (v) => () => { if (ui().view !== 'stocks' || !document.querySelector('.dtabs')) return false; return clickFirst(`.dtabs [data-act=dTab][data-v=${v}]`); };
  function stepStock(d) { // 보유 목록(펼침) 또는 현재 탭 종목 순서에서 이전·다음
    if (ui().view !== 'stocks') return false;
    const rows = [...document.querySelectorAll('.hrow[data-id]')].filter(vis);
    if (rows.length > 1) { let i = rows.findIndex((r) => r.dataset.id === ui().stockId); i = i < 0 ? 0 : (i + d + rows.length) % rows.length; rows[i].click(); return true; }
    const S = st(), cur = S.stocks.find((x) => x.id === ui().stockId); if (!cur) return false; // 목록이 접혀 있으면 같은 묶음(보유·관심·청산) 순서로
    const grp = (x) => (x.watch ? 'w' : SM.isClosed(x) ? 's' : 'h'), list = S.stocks.filter((x) => grp(x) === grp(cur)); if (list.length < 2) return false;
    const i = (list.indexOf(cur) + d + list.length) % list.length; A.handlers.goStock({ dataset: { id: list[i].id } }); return true;
  }
  // [id, 설명, 기본 키(e.code 기준, 한/영 상태와 무관), 실행]
  const ACTIONS = [
    ['help', '단축키 목록 보기', 'Shift+Slash', () => helpOpen()],
    ['search', '종목 검색', 'Slash', () => { A.handlers.stockTab({ dataset: { v: 'find', go: '1' } }); setTimeout(() => { const q = document.getElementById('fdQ'); if (q) q.focus(); }, 30); }],
    ['home', '홈 화면', 'Digit1', () => go('home')],
    ['stocks', '종목 화면', 'Digit2', () => go('stocks')],
    ['pnl', '손익 화면', 'Digit3', () => go('pnl')],
    ['settings', '설정 화면', 'Digit4', () => go('settings')],
    ['buy', '매수 기록', 'KeyB', () => clickFirst('.dock [data-act=addLot], .dock [data-act=tempBuy]') || toast('종목 화면에서 쓸 수 있습니다')],
    ['sell', '매도', 'KeyS', () => clickFirst('.dock [data-act=openSell]') || toast('보유 수량이 있는 종목 화면에서 쓸 수 있습니다')],
    ['tabTrade', '종목: 매매·보유 탭', 'KeyT', tabOf('trade')],
    ['tabChart', '종목: 전략 차트 탭', 'KeyC', tabOf('chart')],
    ['tabInfo', '종목: 투자정보 탭', 'KeyI', tabOf('info')],
    ['prev', '이전 종목', 'KeyK', () => stepStock(-1)],
    ['next', '다음 종목', 'KeyJ', () => stepStock(1)],
    ['left', '차트: 과거로 이동', 'ArrowLeft', () => { const c = curChart(); if (!c) return false; c.pan(-Math.max(1, Math.round(c.state.count / 8))); }],
    ['right', '차트: 최근으로 이동', 'ArrowRight', () => { const c = curChart(); if (!c) return false; c.pan(Math.max(1, Math.round(c.state.count / 8))); }],
    ['zin', '차트: 확대(봉 적게)', 'Equal', () => { const c = curChart(); if (!c) return false; c.zoomBy(1 / 1.25); }],
    ['zout', '차트: 축소(봉 많이)', 'Minus', () => { const c = curChart(); if (!c) return false; c.zoomBy(1.25); }],
    ['full', '차트: 전체 화면', 'KeyF', () => clickFirst('[data-act=chartFull]')],
    ['sideFold', '차트 탭: 왼쪽 목록 접기·펴기', 'KeyL', () => (document.body.dataset.dtab === 'chart' && A.wideLayout && A.wideLayout() ? A.sideFoldToggle() : false)],
  ];
  const DEF = Object.fromEntries(ACTIONS.map((a) => [a[0], a[2]]));
  function loadKeys() { let o = {}; try { o = JSON.parse(localStorage.getItem(KEY_LS) || '{}') || {}; } catch (e) { o = {}; } return { on: o.on !== false, map: Object.assign({}, DEF, o.map || {}) }; }
  let K = loadKeys();
  function saveKeys() { const diff = {}; for (const [k, v] of Object.entries(K.map)) if (v !== DEF[k]) diff[k] = v; try { localStorage.setItem(KEY_LS, JSON.stringify({ on: K.on, map: diff })); } catch (e) { /* 저장 불가: 이번 실행만 */ } }
  const MOD_CODES = /^(Shift|Control|Alt|Meta|OS)(Left|Right)?$/;
  const comboOf = (e) => (MOD_CODES.test(e.code) ? null : [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.metaKey && 'Meta', e.shiftKey && 'Shift', e.code].filter(Boolean).join('+'));
  const NAMES = { Slash: '/', Equal: '=', Minus: '-', Comma: ',', Period: '.', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Backquote: '`', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: 'Space', Enter: 'Enter', Escape: 'Esc', PageUp: 'PgUp', PageDown: 'PgDn' };
  const keyName = (c) => (!c ? '없음' : c.split('+').map((p) => (/^Key[A-Z]$/.test(p) ? p.slice(3) : /^Digit\d$/.test(p) ? p.slice(5) : /^Numpad/.test(p) ? 'Num' + p.slice(6) : NAMES[p] || p)).join(' + ').replace('Shift + /', '?'));
  A.keyName = keyName;

  const typing = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  let capture = null; // 설정에서 키를 바꾸는 중이면 { id }
  document.addEventListener('keydown', (e) => {
    if (capture) { // 다음 키를 그 기능의 단축키로
      if (MOD_CODES.test(e.code)) return; e.preventDefault(); e.stopPropagation();
      const id = capture.id; capture = null;
      if (e.code === 'Escape') { renderKeysCard(); return; }
      if (e.code === 'Backspace' || e.code === 'Delete') { K.map[id] = ''; saveKeys(); renderKeysCard(); toast('단축키를 지웠습니다'); return; }
      const c = comboOf(e), other = Object.keys(K.map).find((k) => k !== id && K.map[k] === c);
      if (other) K.map[other] = ''; K.map[id] = c; saveKeys(); renderKeysCard();
      toast(other ? `${keyName(c)}: ‘${ACTIONS.find((a) => a[0] === other)[1]}’에서 옮겨 왔습니다` : `${keyName(c)}로 바꿨습니다`); return;
    }
    if (!K.on || e.defaultPrevented || e.isComposing || e.repeat && !/Arrow|Equal|Minus/.test(e.code) || typing(e.target)) return;
    if (document.querySelector('.modal') || document.querySelector('.ctxmenu')) return; // 창이 떠 있으면 쓰지 않음(Esc는 각 창이 처리)
    const c = comboOf(e); if (!c) return;
    const act = ACTIONS.find((a) => K.map[a[0]] && K.map[a[0]] === c); if (!act) return;
    if (act[3]() === false) return; // 지금 화면에서 해당 없음 → 브라우저 기본 동작(스크롤 등) 그대로
    e.preventDefault();
  });

  function helpOpen() {
    A.openModal(`<h3>⌨ 키보드 단축키</h3><p class="hint keep">글자 입력 칸 밖에서 누릅니다. 한/영 상태와 관계없이 같은 자리 키로 동작합니다. 바꾸기: 설정 › 도구 › 키보드 단축키.</p>
      <div class="keylist">${ACTIONS.map(([id, label]) => `<div><kbd>${esc(keyName(K.map[id]))}</kbd><span>${esc(label)}</span></div>`).join('')}<div><kbd>우클릭</kbd><span>종목 줄: 열기·차트·매수·매도 메뉴</span></div><div><kbd>Esc</kbd><span>창·메뉴 닫기</span></div></div>
      <div class="btns"><button type="button" class="btn" data-act="goSettings" data-tab="tools">단축키 바꾸기</button><button type="button" class="btn primary" data-act="closeModal">닫기</button></div>`, () => A.closeModal(), true); // onSubmit이 있어야 Esc로 닫힘
  }
  A.keysHelp = helpOpen;

  // 설정 › 도구 카드
  A.keysCard = () => `<section class="card" id="keysCard">${keysInner()}</section>`;
  function keysInner() {
    return `<h2>⌨ 키보드 단축키 <small class="muted">PC·덱스용 · 이 기기에 저장</small></h2>
      <label class="chk"><input type="checkbox" data-change="keysOn" ${K.on ? 'checked' : ''}> 단축키 사용</label>
      <p class="hint">‘변경’을 누른 뒤 원하는 키를 누르세요(Shift·Ctrl·Alt 조합 가능). <b>Esc</b> 취소 · <b>Backspace</b> 지우기. 이미 쓰는 키면 그 기능에서 옮겨 옵니다.</p>
      <div class="keyset">${ACTIONS.map(([id, label]) => `<div class="keyrow${capture && capture.id === id ? ' cap' : ''}"><span>${esc(label)}</span><kbd>${capture && capture.id === id ? '키를 누르세요…' : esc(keyName(K.map[id]))}</kbd><button type="button" class="btn sm" data-act="keyEdit" data-id="${id}">변경</button></div>`).join('')}</div>
      <div class="btns"><button type="button" class="btn sm" data-act="keysHelp">목록 보기</button><button type="button" class="btn sm" data-act="keysReset">기본값으로</button></div>`;
  }
  function renderKeysCard() { const c = document.getElementById('keysCard'); if (c) c.innerHTML = keysInner(); }
  Object.assign(A.handlers, {
    keyEdit: (el) => { capture = { id: el.dataset.id }; renderKeysCard(); },
    keysReset: () => { K.map = Object.assign({}, DEF); capture = null; saveKeys(); renderKeysCard(); toast('단축키를 기본값으로 되돌렸습니다'); },
    keysHelp: () => helpOpen(),
  });
  A.changeHandlers = A.changeHandlers || {};
  A.changeHandlers.keysOn = (el) => { K.on = !!el.checked; saveKeys(); toast(K.on ? '단축키를 켰습니다' : '단축키를 껐습니다'); };

  /* ---------- 우클릭 메뉴(마우스만: 터치 길게 누르기는 건드리지 않음) ---------- */
  let lastPtr = 'mouse';
  document.addEventListener('pointerdown', (e) => { lastPtr = e.pointerType || 'mouse'; }, true);
  const closeCtx = () => { const m = document.querySelector('.ctxmenu'); if (m) m.remove(); };
  function targetOf(el) {
    const idEl = el.closest('[data-act=tab][data-id], [data-act=goStock][data-id], [data-act=goWatch][data-id]');
    if (idEl) { const s = st().stocks.find((x) => x.id === idEl.dataset.id); if (s) return { stock: s }; }
    let cEl = el.closest('[data-code]'); if (!cEl) { const box = el.closest('article, .wrow, .fdsug, li, tr, .sitem'); cEl = box && box.querySelector('[data-code]'); }
    const code = cEl && String(cEl.dataset.code || '').trim(); if (!code || code === 'CODE') return null;
    const s = st().stocks.find((x) => String(x.code || '').trim() === code);
    return s ? { stock: s } : { code, name: cEl.dataset.name || (el.closest('[data-name]') || {}).dataset?.name || code, buyBtn: cEl.closest('article, .chartnext-row, li') ? cEl.closest('article, .chartnext-row, li').querySelector('[data-act=rowBuy]') : null };
  }
  function openStock(s, dt) { A.handlers.goStock({ dataset: { id: s.id } }); if (dt) { A.ui.dTab = dt; A.render(); } }
  document.addEventListener('contextmenu', (e) => {
    if (lastPtr === 'touch' || e.target.closest('canvas, input, textarea, .modal')) return;
    const t = targetOf(e.target); if (!t) { closeCtx(); return; }
    e.preventDefault(); closeCtx();
    const s = t.stock, kr = s ? s.market !== 'US' && /^[0-9A-Z]{6}$/.test(String(s.code || '')) : /^[0-9A-Z]{6}$/.test(t.code), code = s ? String(s.code || '').trim() : t.code, name = s ? s.name : t.name;
    const qty = s ? (SM.stockSummary(s, st().settings).qty || 0) : 0, items = [];
    if (s) {
      items.push(['open', '열기 (매매·보유)'], ['chart', '전략 차트'], ['info', '투자정보']);
      if (!s.watch) items.push(['buy', `매수 기록 <kbd>${esc(keyName(K.map.buy))}</kbd>`]); else items.push(['buy', '실제 매수 기록']);
      if (qty > 0) items.push(['sell', `매도 <kbd>${esc(keyName(K.map.sell))}</kbd>`]);
    } else {
      items.push(['preview', '미리보기(차트·투자정보)']); if (t.buyBtn) items.push(['rowbuy', '+ 보유 매수']);
    }
    items.push(['win', '새 창에서 열기 ⧉']);
    if (kr) items.push(['naver', '네이버 금융 열기 ↗']);
    if (code) items.push(['copy', `종목코드 복사 <small class="muted">${esc(code)}</small>`]);
    const m = document.createElement('div'); m.className = 'ctxmenu'; m.setAttribute('role', 'menu');
    m.innerHTML = `<div class="ctxh">${esc(name)}</div>` + items.map(([k, l]) => `<button type="button" role="menuitem" data-k="${k}">${l}</button>`).join('');
    document.body.appendChild(m);
    const r = m.getBoundingClientRect(), x = Math.min(e.clientX, innerWidth - r.width - 6), y = Math.min(e.clientY, innerHeight - r.height - 6);
    m.style.left = Math.max(4, x) + 'px'; m.style.top = Math.max(4, y) + 'px';
    const f = m.querySelector('button'); if (f) f.focus();
    m.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-k]'); if (!b) return; const k = b.dataset.k; closeCtx();
      if (k === 'open') openStock(s, 'trade'); else if (k === 'chart') openStock(s, 'chart'); else if (k === 'info') openStock(s, 'info');
      else if (k === 'buy' || k === 'sell') { openStock(s, 'trade'); setTimeout(() => clickFirst(k === 'buy' ? '.dock [data-act=addLot]' : '.dock [data-act=openSell]'), 30); }
      else if (k === 'preview') A.openCode && A.openCode(code, name);
      else if (k === 'rowbuy') { if (t.buyBtn && document.contains(t.buyBtn)) t.buyBtn.click(); }
      else if (k === 'win') A.openNewWindow(s ? { stock: s.id, tab: 'chart' } : { code, name });
      else if (k === 'naver') window.open(`https://finance.naver.com/item/main.naver?code=${encodeURIComponent(code)}`, '_blank', 'noopener');
      else if (k === 'copy') { const done = () => toast(`${code} 복사했습니다`); if (navigator.clipboard) navigator.clipboard.writeText(code).then(done, () => toast('복사하지 못했습니다', true)); }
    });
  });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.ctxmenu')) closeCtx(); });
  // 마우스 가운데 버튼(휠 클릭)·Ctrl+클릭으로 종목 줄을 누르면 새 창(브라우저 링크와 같은 습관)
  const winOpen = (e) => { const t = targetOf(e.target); if (!t) return false; e.preventDefault(); e.stopPropagation(); A.openNewWindow(t.stock ? { stock: t.stock.id, tab: 'chart' } : { code: t.code, name: t.name }); return true; };
  document.addEventListener('auxclick', (e) => { if (e.button === 1 && !e.target.closest('a, input, textarea, .modal')) winOpen(e); });
  document.addEventListener('mousedown', (e) => { if (e.button === 1 && targetOf(e.target)) e.preventDefault(); }); // 가운데 버튼 자동 스크롤 막기
  document.addEventListener('click', (e) => { if ((e.ctrlKey || e.metaKey) && e.button === 0 && !e.target.closest('a, input, textarea, .modal, .ctxmenu') && e.target.closest('[data-act=tab][data-id], [data-act=goStock][data-id], [data-act=goWatch][data-id]')) winOpen(e); }, true);
  document.addEventListener('keydown', (e) => {
    const m = document.querySelector('.ctxmenu'); if (!m) return;
    if (e.key === 'Escape') { e.preventDefault(); closeCtx(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const bs = [...m.querySelectorAll('button')], i = bs.indexOf(document.activeElement); bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length].focus(); }
  }, true);
  window.addEventListener('scroll', closeCtx, { passive: true }); window.addEventListener('resize', closeCtx);
  A._keys = () => K; // 테스트용
})();
