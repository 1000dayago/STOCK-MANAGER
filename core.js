/* core.js - 계산 로직 (DOM 없음). 브라우저/Node 양쪽에서 동작 */
(function (root) {
  'use strict';
  const SM = (root.SM = root.SM || {});

  const DEFAULT_SETTINGS = () => ({
    // 요율은 % 단위. 기본값은 예시일 뿐이며 증권사/시기에 따라 다릅니다. 설정에서 직접 확인·수정하세요.
    kr: { buyFee: 0.015, sellFee: 0.015, sellTax: 0.2 },
    us: { buyFee: 0.25, sellFee: 0.25, sellTax: 0, taxRate: 22, deduction: 2500000 },
    fxNow: 1400,
    todoBudget: 0, // 오늘 할 일: 총 투자 한도(원, 0이면 제한 없음)
    todoPer: 0, // 종목당 최대 투입금(원, 0이면 제한 없음)
    alloc: null, // 자금 자동 배분 {total: 맞춘 때의 총 자산(주식+현금), base: 그때까지의 손익 합계, slots: 칸 수, at: 맞춘 날}. null이면 끔
    quoteUrl: '', // 실시간 현재가 중계(Cloudflare Worker) 주소. 비밀이 아님(키 없음)
    liveOn: true, // 앱을 열어 둔 동안(화면이 보일 때만) 장중에 현재가·오늘 봉 자동 갱신(중계 서버 주소가 있을 때)
    liveSec: 30, // 자동 갱신 간격(초): 15·30·60·120
    todoLimit: 1, // 아침 체크리스트: 매수 지정가 여유 %(종가 대비)
    todoGap: 3, // 아침 체크리스트: 시초가가 종가보다 이 % 이상 높게 시작하면 매수 보류
    upColor: 'red',
    collectYears: 3, // 자동 수집: 시세·수급을 몇 년치 받을지(1~15)
    collectFrom: '', // 자동 수집 시작일(YYYY-MM-DD). 비우면 최근 collectYears년
    collectTo: '', // 자동 수집 종료일. 비우면 오늘까지
    linkMode: 'tab', // 링크 열기: 'tab'(새 창) | 'browser'(기본 브라우저, 안드로이드) | 'app'(앱 안에서 보기)
    linkTabHosts: [], // 앱 안에서 열리지 않아 새 창으로 고정한 사이트
    // {code}, {name} 자리표시자는 종목 정보로 바뀝니다. 설정에서 수정/추가할 수 있습니다.
    links: [
      { id: 'naver', label: '네이버 금융', url: 'https://finance.naver.com/item/main.naver?code={code}', market: 'KR' },
      { id: 'news', label: '뉴스 검색', url: 'https://search.naver.com/search.naver?where=news&query={name}', market: 'ALL' },
      { id: 'dart', label: '전자공시(DART)', url: 'https://dart.fss.or.kr/dsab007/main.do?textCrpNm={name}', market: 'KR' },
      { id: 'yahoo', label: '야후 파이낸스', url: 'https://finance.yahoo.com/quote/{code}', market: 'US' },
      { id: 'google', label: '구글 검색(실적)', url: 'https://www.google.com/search?q={name}+실적+발표', market: 'ALL' },
    ],
  });

  const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
  const todayStr = () => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  const num = (v, d = 0) => {
    if (v === null || v === undefined || v === '') return d;
    const x = parseFloat(String(v).replace(/,/g, ''));
    return isFinite(x) ? x : d;
  };
  const isBlank = (v) => v === null || v === undefined || String(v).trim() === '';
  const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
  const r6 = (v) => Math.round(v * 1e6) / 1e6;

  function fmtNum(v, dp = 0) {
    if (v === null || v === undefined || !isFinite(v)) return '-';
    return Number(v).toLocaleString('ko-KR', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  }
  function fmtMoney(v, cur) {
    if (v === null || v === undefined || !isFinite(v)) return '-';
    if (cur === 'USD') return (v < 0 ? '-' : '') + '$' + fmtNum(Math.abs(v), 2);
    return fmtNum(Math.round(v)) + '원';
  }
  function fmtPct(v) {
    if (v === null || v === undefined || !isFinite(v)) return '-';
    return (v > 0 ? '+' : '') + (v * 100).toFixed(2) + '%';
  }
  const curOf = (stock) => (stock.market === 'US' ? 'USD' : 'KRW');
  const ratesOf = (settings, market) => settings[market === 'US' ? 'us' : 'kr'];

  /* ---------- 상태 ---------- */
  function newState() {
    return { v: 2, updatedAt: 0, settings: DEFAULT_SETTINGS(), stocks: [], layout: { held: [], watch: [] }, strategies: [], seeded: [], stratFolders: [], follows: [], stratLimits: {}, noteIdx: {}, lastBackupAt: 0 };
  }
  /* ---------- 거래소 휴장일(주말 말고 쉬는 평일). 12/31·1/1은 해마다, 나머지는 그 해 달력을 넣어야 함(해마다 12월에 다음 해 추가). 달력이 없는 해는 주말만 뺌 ---------- */
  const KRX_OFF = { 2027: '02-08 02-09 03-01 05-03 05-05 05-13 07-19 08-16 09-14 09-15 09-16 10-04 10-11 12-27' };
  const ymdAdd = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10), dowOf = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
  const isHoliday = (d) => /-(12-31|01-01)$/.test(d) || (KRX_OFF[d.slice(0, 4)] || '').split(' ').includes(d.slice(5));
  const isOpenDay = (d) => dowOf(d) % 6 !== 0 && !isHoliday(d);
  const nextOpen = (d) => { let x = ymdAdd(d, 1); while (!isOpenDay(x)) x = ymdAdd(x, 1); return x; };
  /* 1시간 늦게 여는 날(오전 10시 개장): 해마다 첫 거래일 + 수능일(그 해 달력을 넣을 때 함께 추가, 3월 시행계획에서 다시 확인) */
  const KRX_LATE = { 2027: '11-18' };
  const lateOpen = (d) => isOpenDay(d) && ((KRX_LATE[d.slice(0, 4)] || '').split(' ').includes(d.slice(5)) || nextOpen(`${+d.slice(0, 4) - 1}-12-31`) === d);
  const mdw = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}(${'일월화수목금토'[dowOf(d)]})`;
  /* base = 장이 끝난 마지막 날. 다음 장까지, 또는 그다음 장까지 사이에 쉬는 평일이 있으면 알림 문장 */
  function holidayNote(base) {
    const offs = (a, b) => { const L = []; for (let x = ymdAdd(a, 1); x < b; x = ymdAdd(x, 1)) if (dowOf(x) % 6 !== 0) L.push(mdw(x)); return L; }, n1 = nextOpen(base), n2 = nextOpen(n1), o1 = offs(base, n1), L = o1.length ? o1 : offs(n1, n2), n = o1.length ? n1 : n2;
    return L.length ? `${L.join('·')} 휴장 · ${o1.length ? '다음 장은' : `${mdw(n1)} 다음 장은`} ${mdw(n)}${lateOpen(n) ? ' 오전 10시' : ''}` : lateOpen(n1) ? `${mdw(n1)} 장은 오전 10시에 엽니다` : '';
  }
  function normalizeState(obj) {
    const s = newState();
    if (!obj || typeof obj !== 'object') return s;
    s.updatedAt = obj.updatedAt || 0;
    const d = DEFAULT_SETTINGS();
    const o = obj.settings || {};
    s.settings = {
      kr: Object.assign(d.kr, o.kr || {}, !o.taxV && o.kr && +o.kr.sellTax === 0.18 ? { sellTax: 0.2 } : null), /* 예전 기본 거래세(0.18%)는 2026년 세율 0.20%로 한 번만 바꿈(taxV). 직접 고친 값과 이미 기록한 매도는 그대로 */
      taxV: 2026,
      us: Object.assign(d.us, o.us || {}),
      fxNow: o.fxNow || d.fxNow,
      todoBudget: Number.isFinite(+o.todoBudget) && +o.todoBudget > 0 ? Math.round(+o.todoBudget) : 0,
      alloc: o.alloc && +o.alloc.total > 0 && Number.isFinite(+o.alloc.base) ? { total: Math.round(+o.alloc.total), base: Math.round(+o.alloc.base), slots: Math.min(50, Math.max(3, Math.round(+o.alloc.slots) || 20)), at: String(o.alloc.at || '').slice(0, 10), ...(+o.alloc.pct >= 5 && +o.alloc.pct <= 100 && +o.alloc.loss > 0 ? { loss: Math.min(1, +o.alloc.loss), pct: Math.round(+o.alloc.pct) } : {}) } : null,
      todoPer: Number.isFinite(+o.todoPer) && +o.todoPer > 0 ? Math.round(+o.todoPer) : 0,
      quoteUrl: cleanQuoteUrl(o.quoteUrl),
      liveOn: o.liveOn === false ? false : true,
      liveSec: [15, 30, 60, 120].includes(+o.liveSec) ? +o.liveSec : 30,
      todoLimit: Number.isFinite(+o.todoLimit) && +o.todoLimit >= 0 ? Math.min(10, +o.todoLimit) : 1,
      todoGap: Number.isFinite(+o.todoGap) && +o.todoGap >= 0 ? Math.min(30, +o.todoGap) : 3,
      showStrats: Array.isArray(o.showStrats) ? o.showStrats.filter((x) => typeof x === 'string').slice(0, 500) : [], // 닮은 전략(자동 숨김) 중 직접 켠 것
      hiddenStrats: Array.isArray(o.hiddenStrats) ? o.hiddenStrats.filter((x) => typeof x === 'string').slice(0, 500) : [], // 설정 › 전략에서 숨긴 전략(지우지 않음)
      candSid: typeof o.candSid === 'string' ? o.candSid.slice(0, 80) : '', // 전략별 후보 카드에서 고른 전략
      candScope: o.candScope === 'all' ? 'all' : 'mine', // 홈 매수 후보 범위(내 전략·핵심 전략 / 전체)
      myStrats: Array.isArray(o.myStrats) ? o.myStrats.filter((x) => typeof x === 'string').slice(0, 200) : null, // 직접 고른 내 전략(null = 자동)
      manualPaper: o.manualPaper === true, // 종목 화면의 수동 가상 매매 보이기
      upColor: o.upColor || d.upColor,
      collectFrom: /^\d{4}-\d{2}-\d{2}$/.test(o.collectFrom || '') && Number.isFinite(Date.parse(o.collectFrom)) ? o.collectFrom : '',
      collectTo: /^\d{4}-\d{2}-\d{2}$/.test(o.collectTo || '') && Number.isFinite(Date.parse(o.collectTo)) ? o.collectTo : '',
      collectYears: Number.isFinite(+o.collectYears) && +o.collectYears >= 1 ? Math.min(15, Math.round(+o.collectYears)) : d.collectYears,
      linkMode: ['app', 'browser'].includes(o.linkMode) ? o.linkMode : 'tab',
      linkTabHosts: Array.isArray(o.linkTabHosts) ? o.linkTabHosts.filter((h) => typeof h === 'string') : [],
      links: Array.isArray(o.links) ? o.links : d.links,
    };
    const lay = (a) => (Array.isArray(a) ? a : []).filter((e) => typeof e === 'string' || (e && typeof e === 'object' && typeof e.g === 'string')).map((e) => (typeof e === 'string' ? e : { g: e.g, name: String(e.name == null ? '' : e.name).slice(0, 30) }));
    s.layout = { held: lay(obj.layout && obj.layout.held), watch: lay(obj.layout && obj.layout.watch) }; // 목록 순서와 그룹 이름(구분 칸): 종목 id 또는 {g: 그룹 id, name}
    s.strategies = Array.isArray(obj.strategies) ? obj.strategies : [];
    s.stratFolders = Array.isArray(obj.stratFolders) ? [...new Set(obj.stratFolders.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 20)))] : [];
    s.seeded = Array.isArray(obj.seeded) ? obj.seeded.filter((x) => typeof x === 'string') : [];
    s.stratLimits = {}; // 전략마다 내가 정한 금액 한도: { budget: 전략 총 한도, per: 종목당 한도, qty: 1회 매수 금액 } (0 = 제한 없음·전략 기본값)
    if (obj.stratLimits && typeof obj.stratLimits === 'object') for (const [k, v] of Object.entries(obj.stratLimits)) { if (!v || typeof v !== 'object') continue; const n = (x) => (Number.isFinite(+x) && +x > 0 ? Math.round(+x) : 0); s.stratLimits[String(k).slice(0, 80)] = { budget: n(v.budget), per: n(v.per), qty: n(v.qty) }; }
    const pos = (v, d) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : d; }; // 전략 따라하기(시작일부터 한 계좌로 시뮬레이션해 내일 주문을 만듦), 최대 3개
    s.follows = (Array.isArray(obj.follows) ? obj.follows : []).filter((f) => f && typeof f === 'object' && typeof f.sid === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(String(f.start || ''))).slice(0, 3).map((f) => ({ id: String(f.id || uid()), sid: f.sid, start: f.start, capital: pos(f.capital, 10000000), maxStocks: Math.floor(pos(f.maxStocks, 10)), perStock: pos(f.perStock, 3000000), qty: pos(f.qty, 1000000), created: f.created || 0 }));
    s.noteIdx = obj.noteIdx && typeof obj.noteIdx === 'object' ? obj.noteIdx : {};
    s.cfgVers = {}; if (obj.cfgVers && typeof obj.cfgVers === 'object') for (const [k, v] of Object.entries(obj.cfgVers)) if (/^[0-9a-f]{8}$/.test(k) && v && typeof v === 'object' && v.cfg && typeof v.cfg === 'object') s.cfgVers[k] = { at: String(v.at || ''), cfg: v.cfg }; // 전략 설정 버전 사본
    s.brokerIgn = Array.isArray(obj.brokerIgn) ? obj.brokerIgn.filter((x) => typeof x === 'string' && x.length < 60).slice(-1000) : []; // 3단계 계좌 대사에서 ‘무시’·‘다른 계좌 종목’으로 고른 항목
    s.paperAuto = SM.paNormalize ? SM.paNormalize(obj.paperAuto) : (obj.paperAuto && Array.isArray(obj.paperAuto.accts) ? obj.paperAuto : { accts: [] }); // 자동 가상매매(1단계) 계좌
    s.sigLog = { days: {} }; if (obj.sigLog && obj.sigLog.days && typeof obj.sigLog.days === 'object') for (const [d, v] of Object.entries(obj.sigLog.days)) if (/^\d{4}-\d{2}-\d{2}$/.test(d) && v && typeof v === 'object') s.sigLog.days[d] = { at: Number(v.at) || 0, b: Array.isArray(v.b) ? v.b.filter(Array.isArray) : [], s: Array.isArray(v.s) ? v.s.filter(Array.isArray) : [] }; // 날마다의 신호 기록
    s.lastBackupAt = obj.lastBackupAt || 0;
    s.stocks = (obj.stocks || []).map((st) =>
      Object.assign({ id: uid(), name: '', code: '', market: 'KR', price: null, priceAt: null, priceSrc: '', lots: [], sales: [], nextNo: 1, events: [], splits: [], dividends: [], watch: false, target: null, watchAt: 0, collect: true, collectSet: false, strats: [], paper: null, plan: [] }, st)
    ).map((o) => { if (!o.collectSet) o.collect = true; if (!Array.isArray(o.strats)) o.strats = []; return o; }); // 자동 수집은 기본 켜짐. 예전에 기본값(꺼짐)으로 저장된 종목도 켬(사용자가 직접 끈 종목(collectSet)만 유지)
    s.stocks.forEach((st) => {
      const maxNo = st.lots.reduce((m, l) => Math.max(m, l.no || 0), 0);
      if (st.nextNo <= maxNo) st.nextNo = maxNo + 1;
      st.paper = Object.assign({ lots: [], sales: [], nextNo: 1, fee: true }, st.paper && typeof st.paper === 'object' ? st.paper : {});
      const pmax = st.paper.lots.reduce((m, l) => Math.max(m, l.no || 0), 0);
      if (st.paper.nextNo <= pmax) st.paper.nextNo = pmax + 1;
      if (!Array.isArray(st.plan)) st.plan = [];
      st.dividends = (Array.isArray(st.dividends) ? st.dividends : []).filter((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(String(d.date || '')) && Number(d.gross) > 0)
        .map((d) => ({ id: d.id || uid(), date: d.date, gross: Number(d.gross), tax: Math.min(Number(d.gross), Math.max(0, Number(d.tax) || 0)), fx: Number(d.fx) > 0 ? Number(d.fx) : 1, note: String(d.note || '').slice(0, 100) }))
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    });
    return s;
  }
  function newStock({ name, code, market, watch }) {
    return { id: uid(), name: name || '', code: code || '', market: market === 'US' ? 'US' : 'KR', price: null, priceAt: null, priceSrc: '', lots: [], sales: [], nextNo: 1, events: [], splits: [], dividends: [], watch: !!watch, target: null, watchAt: watch ? Date.now() : 0, collect: true, collectSet: false, strats: [], paper: { lots: [], sales: [], nextNo: 1, fee: true }, plan: [] };
  }

  /* ---------- 순번(lot) ---------- */
  function lotSold(stock, lotId) {
    let q = 0;
    for (const s of stock.sales) for (const ln of s.lines) if (ln.lotId === lotId) q += ln.qty;
    return r6(q);
  }
  const lotRem = (stock, lot) => r6(lot.qty - lotSold(stock, lot.id));
  const lotFeePerShare = (lot) => (lot.qty > 0 ? lot.fee / lot.qty : 0);

  function autoBuyFee(settings, market, qty, price) {
    return qty * price * (ratesOf(settings, market).buyFee / 100);
  }

  function addLot(stock, f, settings) {
    const qty = num(f.qty), price = num(f.price);
    if (!(qty > 0) || !(price > 0)) throw new Error('수량과 매수가는 0보다 커야 합니다.');
    const fee = isBlank(f.fee) ? autoBuyFee(settings, stock.market, qty, price) : num(f.fee);
    const lot = {
      id: uid(), no: stock.nextNo++, date: f.date || todayStr(), qty, price,
      fx: stock.market === 'US' ? num(f.fx, settings.fxNow) : 1, fee, note: f.note || '',
    };
    { const arr = (Array.isArray(f.strats) ? f.strats : f.strat ? [f.strat] : []).filter((x) => x && x.name).map((x) => Object.assign({ id: String(x.id || ''), name: String(x.name).slice(0, 80), cycle: String(x.cycle || '') }, /^[0-9a-f]{8}$/.test(String(x.ver || '')) ? { ver: String(x.ver) } : {})); if (arr.length) { lot.strat = arr[0]; if (arr.length > 1) lot.strats = arr; } } // 이 매수를 어떤 전략(들)으로 했는지: strat=대표(첫째), strats=체크한 전체(둘 이상일 때)
    stock.lots.push(lot);
    return lot;
  }
  // 종목에 ‘이 전략으로 공략’ 기록(같은 전략이면 갱신). 전략을 나중에 고치거나 지워도 기록은 남도록 조건 문장과 설정 사본을 함께 저장
  function addStrat(stock, s) {
    if (!Array.isArray(stock.strats)) stock.strats = [];
    const name = String(s.name || '').trim().slice(0, 80); if (!name) throw new Error('전략 이름이 필요합니다.');
    const key = (x) => (s.id ? x.id === s.id : x.name === name), cur = stock.strats.find(key), rec = { id: String(s.id || ''), name, entries: String(s.entries || ''), exits: String(s.exits || ''), cfg: s.cfg || null, addedAt: cur ? cur.addedAt : Date.now(), cycles: cur && Array.isArray(cur.cycles) ? cur.cycles.slice() : [] };
    if (s.cycle && !rec.cycles.includes(s.cycle)) rec.cycles.push(String(s.cycle));
    if (cur) Object.assign(cur, rec); else stock.strats.push(rec);
    return rec;
  }

  function updateLot(stock, lotId, f, settings) {
    const lot = stock.lots.find((l) => l.id === lotId);
    if (!lot) throw new Error('순번을 찾을 수 없습니다.');
    const qty = num(f.qty), price = num(f.price);
    if (!(qty > 0) || !(price > 0)) throw new Error('수량과 매수가는 0보다 커야 합니다.');
    const sold = lotSold(stock, lotId);
    if (qty < sold) throw new Error(`이미 ${sold}주가 매도되어 수량을 그보다 적게 할 수 없습니다.`);
    lot.date = f.date || lot.date;
    lot.qty = qty;
    lot.price = price;
    lot.fx = stock.market === 'US' ? num(f.fx, lot.fx) : 1;
    lot.fee = isBlank(f.fee) ? autoBuyFee(settings, stock.market, qty, price) : num(f.fee);
    lot.note = f.note || '';
    if (lot.parts) delete lot.parts; // 수정하면 병합 해제(복원) 불가
    return lot;
  }

  function deleteLot(stock, lotId) {
    if (lotSold(stock, lotId) > 0) throw new Error('매도 기록이 있는 순번입니다. 먼저 해당 매도 기록을 삭제하세요.');
    stock.lots = stock.lots.filter((l) => l.id !== lotId);
  }

  function mergeLots(stock, ids) {
    const lots = ids.map((id) => stock.lots.find((l) => l.id === id)).filter(Boolean);
    if (lots.length < 2) throw new Error('병합하려면 순번을 2개 이상 선택하세요.');
    for (const l of lots) if (lotSold(stock, l.id) > 0) throw new Error(`${l.no}번은 일부 매도된 순번이라 병합할 수 없습니다.`);
    const qty = lots.reduce((a, l) => a + l.qty, 0);
    const amt = lots.reduce((a, l) => a + l.qty * l.price, 0);
    const price = amt / qty;
    const amtFx = lots.reduce((a, l) => a + l.qty * l.price * (l.fx || 1), 0);
    const fx = stock.market === 'US' ? amtFx / amt : 1;
    const merged = {
      id: uid(), no: stock.nextNo++, date: lots.map((l) => l.date).sort()[0], qty, price, fx,
      fee: lots.reduce((a, l) => a + l.fee, 0), note: '병합: ' + lots.map((l) => l.no + '번').join('+'),
      parts: lots.map((l) => JSON.parse(JSON.stringify(l))),
    };
    stock.lots = stock.lots.filter((l) => !ids.includes(l.id));
    stock.lots.push(merged);
    return merged;
  }

  function unmergeLot(stock, lotId) {
    const lot = stock.lots.find((l) => l.id === lotId);
    if (!lot || !lot.parts) throw new Error('병합을 되돌릴 수 없는 순번입니다.');
    if (lotSold(stock, lotId) > 0) throw new Error('매도 기록이 있어 되돌릴 수 없습니다.');
    stock.lots = stock.lots.filter((l) => l.id !== lotId);
    for (const p of lot.parts) stock.lots.push(p);
    stock.lots.sort((a, b) => a.no - b.no);
  }

  function splitLot(stock, lotId, splitQty) {
    const lot = stock.lots.find((l) => l.id === lotId);
    if (!lot) throw new Error('순번을 찾을 수 없습니다.');
    if (lotSold(stock, lotId) > 0) throw new Error('일부 매도된 순번은 분할할 수 없습니다.');
    const q = num(splitQty);
    if (!(q > 0) || q >= lot.qty) throw new Error('분할 수량은 0보다 크고 전체 수량보다 작아야 합니다.');
    const feePart = lot.fee * (q / lot.qty);
    lot.fee -= feePart;
    lot.qty = r6(lot.qty - q);
    delete lot.parts;
    const nl = { id: uid(), no: stock.nextNo++, date: lot.date, qty: q, price: lot.price, fx: lot.fx, fee: feePart, note: `분할: ${lot.no}번에서` };
    stock.lots.push(nl);
    return nl;
  }

  /* ---------- 요약/평단 ---------- */
  function stockSummary(stock, settings) {
    let qty = 0, cost = 0, costNoFee = 0, costKRW = 0;
    for (const lot of stock.lots) {
      const rem = lotRem(stock, lot);
      if (rem <= 0) continue;
      const perShare = lot.price + lotFeePerShare(lot);
      qty += rem;
      costNoFee += rem * lot.price;
      cost += rem * perShare;
      costKRW += rem * perShare * (lot.fx || 1);
    }
    const out = { qty, cost, costKRW, costNoFee };
    out.avg = qty > 0 ? costNoFee / qty : null; // 수수료 제외 평단
    out.avgInclFee = qty > 0 ? cost / qty : null;
    out.avgKRW = qty > 0 ? costKRW / qty : null;
    const price = stock.price;
    if (price && qty > 0) {
      out.value = price * qty;
      out.unrl = out.value - cost;
      out.unrlRet = cost > 0 ? out.unrl / cost : null;
      const fx = stock.market === 'US' ? settings.fxNow : 1;
      out.valueKRW = out.value * fx;
      out.unrlKRW = out.valueKRW - costKRW;
      out.unrlRetKRW = costKRW > 0 ? out.unrlKRW / costKRW : null;
    }
    return out;
  }

  function lotView(stock, lot, settings) {
    const rem = lotRem(stock, lot);
    const perShare = lot.price + lotFeePerShare(lot);
    const v = { rem, sold: r6(lot.qty - rem), perShare };
    const price = stock.price;
    if (price && rem > 0) {
      v.ret = (price - perShare) / perShare;
      v.unrl = (price - perShare) * rem;
      if (stock.market === 'US') {
        const costK = perShare * (lot.fx || 1);
        v.retKRW = (price * settings.fxNow - costK) / costK;
        v.unrlKRW = (price * settings.fxNow - costK) * rem;
      } else {
        v.retKRW = v.ret;
        v.unrlKRW = v.unrl;
      }
    }
    return v;
  }

  /* ---------- 매도 계산 ---------- */
  function computeSale(stock, lines, p, settings) {
    const m = stock.market;
    const rates = ratesOf(settings, m);
    const fx = m === 'US' ? num(p.fx, settings.fxNow) : 1;
    const price = num(p.price);
    const items = [];
    let totalQty = 0;
    for (const ln of lines) {
      const lot = stock.lots.find((l) => l.id === ln.lotId);
      const q = num(ln.qty);
      if (!lot || !(q > 0)) continue;
      items.push({ lot, q });
      totalQty += q;
    }
    const proceeds = totalQty * price;
    const sellFee = isBlank(p.sellFee) ? proceeds * (rates.sellFee / 100) : num(p.sellFee);
    const tax = isBlank(p.tax) ? proceeds * (rates.sellTax / 100) : num(p.tax);
    const out = { lines: [], fx, price, date: p.date || todayStr(), totalQty, proceeds, sellFee, tax };
    let costLocal = 0, pnlLocal = 0, costKRW = 0, pnlKRW = 0, feesKRW = 0, buyFeeKRW = 0;
    for (const { lot, q } of items) {
      const share = totalQty > 0 ? q / totalQty : 0;
      const sf = sellFee * share, tx = tax * share;
      const buyFee = q * lotFeePerShare(lot);
      const cL = q * lot.price + buyFee;
      const netL = q * price - sf - tx;
      const pL = netL - cL;
      const cK = cL * (lot.fx || 1);
      const pK = netL * fx - cK;
      costLocal += cL; pnlLocal += pL; costKRW += cK; pnlKRW += pK;
      feesKRW += (sf + tx) * fx + buyFee * (lot.fx || 1);
      buyFeeKRW += buyFee * (lot.fx || 1);
      out.lines.push({
        lotId: lot.id, lotNo: lot.no, qty: q, lotPrice: lot.price, lotFx: lot.fx || 1, buyFee,
        sellFee: sf, tax: tx, costLocal: cL, pnlLocal: pL, costKRW: cK, pnlKRW: pK,
        retLocal: cL > 0 ? pL / cL : null, retKRW: cK > 0 ? pK / cK : null,
        days: daysBetween(lot.date, out.date),
      });
    }
    out.costLocal = costLocal; out.pnlLocal = pnlLocal; out.costKRW = costKRW; out.pnlKRW = pnlKRW;
    out.feesKRW = feesKRW; out.buyFeeKRW = buyFeeKRW;
    out.proceedsKRW = (proceeds - sellFee - tax) * fx;
    out.retLocal = costLocal > 0 ? pnlLocal / costLocal : null;
    out.retKRW = costKRW > 0 ? pnlKRW / costKRW : null;
    return out;
  }

  // N주를 어떤 방식으로 나눠 팔지 (lotId -> qty)
  function allocate(stock, total, strat) {
    const lots = stock.lots.map((l) => ({ l, rem: lotRem(stock, l) })).filter((x) => x.rem > 0);
    const sumRem = lots.reduce((a, x) => a + x.rem, 0);
    let left = Math.min(num(total), sumRem);
    const res = {};
    if (strat === 'pro') {
      const raw = lots.map((x) => ({ x, v: (left * x.rem) / sumRem }));
      raw.forEach((r) => { r.f = Math.floor(r.v); r.frac = r.v - r.f; });
      let rest = left - raw.reduce((a, r) => a + r.f, 0);
      [...raw].sort((a, b) => b.frac - a.frac).forEach((r) => {
        if (rest >= 1 && r.f < r.x.rem) { r.f += 1; rest -= 1; }
      });
      raw.forEach((r) => { if (r.f > 0) res[r.x.l.id] = r.f; });
      return res;
    }
    const sorters = {
      fifo: (a, b) => (a.l.date < b.l.date ? -1 : a.l.date > b.l.date ? 1 : a.l.no - b.l.no),
      high: (a, b) => b.l.price * (b.l.fx || 1) - a.l.price * (a.l.fx || 1),
      low: (a, b) => a.l.price * (a.l.fx || 1) - b.l.price * (b.l.fx || 1),
    };
    lots.sort(sorters[strat] || sorters.fifo);
    for (const x of lots) {
      if (left <= 0) break;
      const q = Math.min(x.rem, left);
      res[x.l.id] = q;
      left -= q;
    }
    return res;
  }

  function remainingAfter(stock, lines) {
    const sel = {};
    lines.forEach((l) => (sel[l.lotId] = (sel[l.lotId] || 0) + num(l.qty)));
    let qty = 0, amt = 0, amtFee = 0;
    for (const lot of stock.lots) {
      const rem = lotRem(stock, lot) - (sel[lot.id] || 0);
      if (rem <= 0) continue;
      qty += rem; amt += rem * lot.price; amtFee += rem * (lot.price + lotFeePerShare(lot));
    }
    return { qty, avg: qty > 0 ? amt / qty : null, avgInclFee: qty > 0 ? amtFee / qty : null };
  }

  /* ---------- 목록 순서·그룹 ----------
     kind: 'held'(보유) | 'watch'(관심). state.layout[kind] = [종목 id | {g, name}] — 그룹 칸 아래에 오는 종목이 그 그룹.
     layout에 없는 종목은 맨 뒤에, 없어진 종목·다른 목록으로 간 종목은 건너뜀. 반환: [{sep: false, st} | {sep: true, g, name}] */
  // 청산 종목: 매수 기록이 있고 남은 수량이 모두 0인 보유 종목(기록은 그대로, 보유 목록에서만 빠짐)
  const isClosed = (st) => !!st && !st.watch && !st.temp && (st.lots || []).length > 0 && st.lots.every((l) => lotRem(st, l) <= 0);
  function orderedList(state, kind) {
    const pool = state.stocks.filter((x) => (kind === 'watch' ? !!x.watch : kind === 'sold' ? isClosed(x) : (!x.watch && !isClosed(x)))), byId = new Map(pool.map((x) => [x.id, x])), seen = new Set(), out = [];
    for (const e of (state.layout && state.layout[kind]) || []) {
      if (typeof e === 'string') { const st = byId.get(e); if (st && !seen.has(e)) { seen.add(e); out.push({ sep: false, st }); } }
      else if (e && e.g) out.push({ sep: true, g: e.g, name: e.name || '' });
    }
    for (const st of pool) if (!seen.has(st.id)) out.push({ sep: false, st });
    return out;
  }
  const layoutRaw = (state, kind) => orderedList(state, kind).map((e) => (e.sep ? { g: e.g, name: e.name } : e.st.id));
  function layoutStore(state, kind, raw) { if (!state.layout) state.layout = { held: [], watch: [] }; state.layout[kind] = raw; }
  function layoutMove(state, kind, from, to) { const raw = layoutRaw(state, kind); if (from < 0 || from >= raw.length) return false; to = Math.max(0, Math.min(raw.length - 1, to)); if (to === from) return false; const [x] = raw.splice(from, 1); raw.splice(to, 0, x); layoutStore(state, kind, raw); return true; }
  // 그룹을 옮기면 그 그룹 칸과 아래 종목(다음 그룹 칸 전까지)이 한 덩어리로 같이 움직임
  const isGrp = (x) => !!x && typeof x === 'object';
  function layoutBlock(raw, i) { if (!isGrp(raw[i])) return null; let e = i + 1; while (e < raw.length && !isGrp(raw[e])) e++; return [i, e]; }
  function layoutBounds(raw) { const b = [0]; raw.forEach((x, k) => { if (isGrp(x) && k > 0) b.push(k); }); b.push(raw.length); return b; } // 덩어리를 끼워 넣을 수 있는 경계(맨 위·각 그룹 칸 앞·맨 끝)
  function layoutMoveBlock(state, kind, i, to) { // to: 놓을 위치(행 사이의 번호). 다른 그룹 한가운데는 못 놓으므로 가장 가까운 경계로
    const raw = layoutRaw(state, kind), rg = layoutBlock(raw, i); if (!rg) return false; const [s, e] = rg, len = e - s;
    const cand = layoutBounds(raw).filter((b) => b <= s || b >= e); let best = cand[0]; for (const c of cand) if (Math.abs(c - to) < Math.abs(best - to)) best = c;
    if (best === s || best === e) return false;
    const blk = raw.splice(s, len); raw.splice(best > s ? best - len : best, 0, ...blk); layoutStore(state, kind, raw); return true;
  }
  function layoutMoveGroupStep(state, kind, i, dir) { // dir -1: 앞 덩어리 위로, 1: 다음 덩어리 아래로
    const raw = layoutRaw(state, kind), rg = layoutBlock(raw, i); if (!rg) return false; const [s, e] = rg, b = layoutBounds(raw);
    const to = dir < 0 ? [...b].reverse().find((x) => x < s) : b.find((x) => x > e);
    return to == null ? false : layoutMoveBlock(state, kind, i, to);
  }
  function layoutGroupSpan(state, kind, i) { const raw = layoutRaw(state, kind), rg = layoutBlock(raw, i); return rg ? { start: rg[0], end: rg[1], total: raw.length } : null; }
  function layoutAddGroup(state, kind, name, at) { const raw = layoutRaw(state, kind), g = { g: uid(), name: String(name == null ? '' : name).trim().slice(0, 30) }; raw.splice(Math.max(0, Math.min(raw.length, at == null ? raw.length : at)), 0, g); layoutStore(state, kind, raw); return g; }
  function layoutRename(state, kind, g, name) { const raw = layoutRaw(state, kind), e = raw.find((x) => typeof x === 'object' && x.g === g); if (!e) return false; e.name = String(name == null ? '' : name).trim().slice(0, 30); layoutStore(state, kind, raw); return true; }
  function layoutRemoveGroup(state, kind, g) { const raw = layoutRaw(state, kind), n = raw.filter((x) => !(typeof x === 'object' && x.g === g)); if (n.length === raw.length) return false; layoutStore(state, kind, n); return true; }

  // 국내 주식 호가 단위(코스피·코스닥 공통). dir: 'down' 내림(매수 상한 등), 'up' 올림(매도 하한 등), 'near' 가까운 쪽
  function krTick(p) { return p < 2000 ? 1 : p < 5000 ? 5 : p < 20000 ? 10 : p < 50000 ? 50 : p < 200000 ? 100 : p < 500000 ? 500 : 1000; }
  function roundTick(p, dir) { if (!(p > 0)) return p; const t = krTick(p), q = p / t; return (dir === 'up' ? Math.ceil(q - 1e-9) : dir === 'near' ? Math.round(q) : Math.floor(q + 1e-9)) * t; }
  const SALE_REASONS = ['전략 매도 신호', '목표 도달', '손절', '보유기간 만료', '직접 판단', '자금 필요', '기타'];
  function recordSale(stock, calc, reason) {
    const sale = {
      id: uid(), date: calc.date, price: calc.price, fx: calc.fx, qty: calc.totalQty,
      sellFee: calc.sellFee, tax: calc.tax, lines: calc.lines,
      proceedsLocal: calc.proceeds, proceedsKRW: calc.proceedsKRW, costKRW: calc.costKRW,
      feesKRW: calc.feesKRW, pnlLocal: calc.pnlLocal, pnlKRW: calc.pnlKRW,
    };
    if (reason) sale.reason = String(reason).slice(0, 30); // 매도 사유(전략별 성과·사유별 손익 집계용)
    stock.sales.push(sale);
    stock.sales.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    return sale;
  }

  // 매수 순번에 기록된 전략 목록(여러 개 체크 저장 = lot.strats, 예전 기록 = lot.strat 하나)
  const lotStrats = (lot) => (lot && Array.isArray(lot.strats) && lot.strats.length ? lot.strats : lot && lot.strat ? [lot.strat] : []);
  const lotMain = (lot) => lotStrats(lot)[0] || null; // 주 전략(첫째) = 성과 집계·매도 신호 기준. 나머지는 참고 전략
  /* ---------- 자동매매 준비(0단계): 전략 설정 버전 · 날마다의 신호 기록 ---------- */
  const stableStr = (v) => (Array.isArray(v) ? '[' + v.map(stableStr).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + stableStr(v[k])).join(',') + '}' : JSON.stringify(v === undefined ? null : v));
  const cfgBody = (cfg) => { const c = JSON.parse(JSON.stringify(cfg)); delete c.from; delete c.to; return c; }; // 시험 기간(from·to)은 버전에 넣지 않음
  // 설정의 지문(8자리): 조건·수량·매도 규칙 중 하나라도 바뀌면 달라짐
  function cfgVer(cfg) { if (!cfg || typeof cfg !== 'object') return ''; const s = stableStr(cfgBody(cfg)); let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); }
  // 지문을 돌려주고, 처음 보는 버전이면 설정 사본을 state.cfgVers 에 보관(나중에 “그때 어떤 설정이었는지” 복원용)
  function cfgVerKeep(state, cfg) { const v = cfgVer(cfg); if (!v) return ''; if (!state.cfgVers || typeof state.cfgVers !== 'object') state.cfgVers = {}; if (!state.cfgVers[v]) state.cfgVers[v] = { at: todayStr(), cfg: cfgBody(cfg) }; return v; }
  const SIG_DAYS = 250, SIG_MAX = 60; // 최근 250거래일, 하루 매수·매도 각 60건까지(동기화 문서 크기 보호)
  // 하루치 신호 기록(같은 날은 마지막 계산으로 덮어씀). buys/sells: [{code, sid, px, qty, ver}]. 바뀌었으면 true
  function sigLogAdd(state, date, buys, sells) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return false;
    if (!state.sigLog || typeof state.sigLog !== 'object' || !state.sigLog.days) state.sigLog = { days: {} };
    const row = (x) => { const r = [String(x.code || '').trim(), String(x.sid || ''), Number(x.px) || 0, Number(x.qty) || 0, String(x.ver || '')]; if (Number.isFinite(x.rs)) r.push(Math.round(x.rs * 10) / 10); return r; }; // [코드, 전략, 신호 종가, 수량, 설정 버전, 20일 상대강도 %p(있으면)]
    const b = (buys || []).filter((x) => x && x.code).slice(0, SIG_MAX).map(row), s = (sells || []).filter((x) => x && x.code).slice(0, SIG_MAX).map(row);
    const days = state.sigLog.days, old = days[date];
    if (!b.length && !s.length && !old) return false;
    if (old && JSON.stringify(old.b) === JSON.stringify(b) && JSON.stringify(old.s) === JSON.stringify(s)) return false;
    days[date] = { at: Date.now(), b, s };
    const ks = Object.keys(days).sort(); while (ks.length > SIG_DAYS) delete days[ks.shift()];
    return true;
  }
  // 신호 기록 ↔ 실제 매매 맞춰 보기: 신호 다음 날~win일 안에 같은 종목을 샀으면(팔았으면) ‘따름’
  function sigLogReport(state, opt) {
    const win = (opt && opt.win) || 7, days = (state.sigLog && state.sigLog.days) || {}, dates = Object.keys(days).sort();
    const byCode = new Map(); for (const st of state.stocks || []) { const c = String(st.code || '').trim(); if (c) { if (!byCode.has(c)) byCode.set(c, []); byCode.get(c).push(st); } }
    const inWin = (d0, d) => { const k = daysBetween(d0, d); return k > 0 && k <= win; };
    const sid = new Map(), get = (k) => { if (!sid.has(k)) sid.set(k, { sid: k, buys: 0, followed: 0, same: 0, slip: 0, slipN: 0, sells: 0, sold: 0 }); return sid.get(k); };
    const used = new Set(); let nb = 0, fb = 0, ns = 0, fs = 0, slip = 0, slipN = 0;
    for (const d of dates) {
      for (const [code, k, px] of days[d].b || []) {
        const r = get(k); r.buys++; nb++;
        const lots = (byCode.get(code) || []).flatMap((st) => st.lots || []).filter((l) => inWin(d, l.date)).sort((a, b) => (a.date < b.date ? -1 : 1));
        if (!lots.length) continue; r.followed++; fb++; lots.forEach((l) => used.add(l.id));
        const l = lots[0], m = lotMain(l); if (m && m.id === k) r.same++;
        if (px > 0 && l.price > 0) { const sl = l.price / px - 1; r.slip += sl; r.slipN++; slip += sl; slipN++; }
      }
      for (const [code, k] of days[d].s || []) {
        const r = get(k); r.sells++; ns++;
        if ((byCode.get(code) || []).some((st) => (st.sales || []).some((x) => inWin(d, x.date)))) { r.sold++; fs++; }
      }
    }
    const first = dates[0] || '', last = dates[dates.length - 1] || '', manual = [];
    if (first) for (const st of state.stocks || []) for (const l of st.lots || []) if (l.date > first && daysBetween(last, l.date) <= win && !used.has(l.id)) manual.push({ name: st.name, code: st.code, date: l.date, no: l.no });
    return { days: dates.length, first, last, buys: nb, followed: fb, sells: ns, sold: fs, slip: slipN ? slip / slipN : null, slipN, bySid: [...sid.values()].map((r) => Object.assign(r, { slipAvg: r.slipN ? r.slip / r.slipN : null })).sort((a, b) => b.buys - a.buys), manual };
  }

  /* ---------- 전략별 실제 성과: 매수 순번에 기록된 전략(lot.strat·lot.strats) 기준으로 실현·보유 손익 집계 ---------- */
  function stratLedger(state) {
    const rows = new Map(), reasons = new Map(), fxNow = state.settings.fxNow || 1;
    const rowOf = (s) => { const k = s ? (s.id || s.name) : '', nm = s ? s.name : '(전략 미기록)'; if (!rows.has(k)) rows.set(k, { key: k, name: nm, lines: 0, wins: 0, pnl: 0, cost: 0, gain: 0, loss: 0, days: 0, openCost: 0, openValue: 0, openPriced: 0, openLots: 0, stocks: new Set(), first: '' }); return rows.get(k); };
    for (const st of state.stocks) {
      for (const sale of st.sales || []) {
        const rk = sale.reason || '(미기록)'; if (!reasons.has(rk)) reasons.set(rk, { name: rk, count: 0, pnl: 0, wins: 0 }); const rr = reasons.get(rk); rr.count++; rr.pnl += sale.pnlKRW || 0; if ((sale.pnlKRW || 0) > 0) rr.wins++;
        for (const ln of sale.lines || []) {
          const ss = lotStrats(st.lots.find((l) => l.id === ln.lotId));
          for (const sv of [ss[0] || null]) { const r = rowOf(sv); r.lines++; r.pnl += ln.pnlKRW; r.cost += ln.costKRW; r.days += ln.days || 0; r.stocks.add(st.id); // 주 전략(첫째)에만 집계 — 참고 전략은 성과에 넣지 않아 합계가 실제와 같음
            if (ln.pnlKRW > 0) { r.wins++; r.gain += ln.pnlKRW; } else r.loss += -ln.pnlKRW; }
        }
      }
      for (const l of st.lots) {
        const rem = lotRem(st, l); if (!(rem > 0)) continue;
        const ssl = lotStrats(l), c = rem * l.price * (l.fx || 1);
        for (const sv of [ssl[0] || null]) { const r = rowOf(sv); r.openCost += c; r.openLots++; r.stocks.add(st.id);
          if (st.price) { r.openValue += rem * st.price * (st.market === 'US' ? fxNow : 1); r.openPriced += c; }
          if (!r.first || l.date < r.first) r.first = l.date; }
      }
    }
    const list = [...rows.values()].map((r) => Object.assign(r, { ret: r.cost > 0 ? r.pnl / r.cost : null, winRate: r.lines ? r.wins / r.lines : null, avgDays: r.lines ? r.days / r.lines : null, pf: r.loss > 0 ? r.gain / r.loss : (r.gain > 0 ? Infinity : null), unrl: r.openPriced > 0 ? r.openValue - r.openPriced : null, unrlRet: r.openPriced > 0 ? r.openValue / r.openPriced - 1 : null })).sort((a, b) => b.pnl - a.pnl);
    return { rows: list, reasons: [...reasons.values()].sort((a, b) => b.pnl - a.pnl), shared: false };
  }

  /* ---------- 손익 리포트 ---------- */
  function pnlReport(state, opt) {
    const { from, to, stockId, group } = opt;
    const map = new Map();
    const rows = [];
    for (const st of state.stocks) {
      if (stockId && stockId !== 'all' && st.id !== stockId) continue;
      for (const sale of st.sales) {
        if (from && sale.date < from) continue;
        if (to && sale.date > to) continue;
        rows.push({ st, sale });
        let key;
        if (group === 'month') key = sale.date.slice(0, 7);
        else if (group === 'year') key = sale.date.slice(0, 4);
        else if (group === 'stock') key = st.name;
        else key = '전체 기간';
        if (!map.has(key)) map.set(key, { key, count: 0, proceedsKRW: 0, costKRW: 0, feesKRW: 0, pnlKRW: 0, wins: 0 });
        const g = map.get(key);
        g.count += 1; g.proceedsKRW += sale.proceedsKRW; g.costKRW += sale.costKRW;
        g.feesKRW += sale.feesKRW; g.pnlKRW += sale.pnlKRW; if (sale.pnlKRW > 0) g.wins += 1;
      }
    }
    const groups = [...map.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
    groups.forEach((g) => (g.ret = g.costKRW > 0 ? g.pnlKRW / g.costKRW : null));
    const total = groups.reduce((t, g) => {
      t.count += g.count; t.proceedsKRW += g.proceedsKRW; t.costKRW += g.costKRW; t.feesKRW += g.feesKRW; t.pnlKRW += g.pnlKRW; t.wins += g.wins;
      return t;
    }, { count: 0, proceedsKRW: 0, costKRW: 0, feesKRW: 0, pnlKRW: 0, wins: 0 });
    total.ret = total.costKRW > 0 ? total.pnlKRW / total.costKRW : null;
    // 해외주식 연도별 양도세 추정 (단순 추정: 연간 해외 실현손익 - 공제)
    const usYear = {};
    for (const st of state.stocks) {
      if (st.market !== 'US') continue;
      if (stockId && stockId !== 'all' && st.id !== stockId) continue;
      for (const sale of st.sales) {
        if (from && sale.date < from) continue;
        if (to && sale.date > to) continue;
        const y = sale.date.slice(0, 4);
        usYear[y] = (usYear[y] || 0) + sale.pnlKRW;
      }
    }
    const us = state.settings.us;
    const usTax = Object.keys(usYear).sort().map((y) => {
      const taxable = Math.max(0, usYear[y] - us.deduction);
      return { year: y, pnlKRW: usYear[y], taxable, tax: taxable * (us.taxRate / 100), remainDeduction: Math.max(0, us.deduction - Math.max(0, usYear[y])) };
    });
    const div = dividendTotals(state.stocks.filter((st) => !stockId || stockId === 'all' || st.id === stockId), { from, to });
    return { groups, total, rows, usTax, div };
  }

  /* ---------- 배당 ---------- */
  // 기본 원천징수율(%): 국내 배당소득세 15.4%, 해외(미국) 15%. 실제와 다르면 직접 입력합니다.
  const DIV_TAX = { KR: 15.4, US: 15 };
  const round2 = (x) => Math.round(x * 100) / 100;
  function addDividend(stock, { date, gross, tax, fx, note }, settings) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) throw new Error('날짜를 입력하세요.');
    const g = num(gross);
    if (!(g > 0)) throw new Error('배당금(세전)을 입력하세요.');
    const us = stock.market === 'US';
    const t = tax === '' || tax == null ? round2((g * DIV_TAX[us ? 'US' : 'KR']) / 100) : num(tax);
    if (!(t >= 0) || t > g) throw new Error('세금은 0 이상, 배당금 이하로 입력하세요.');
    const rate = us ? (num(fx) > 0 ? num(fx) : (settings && settings.fxNow) || 1) : 1;
    const d = { id: uid(), date, gross: g, tax: t, fx: rate, note: String(note || '').trim().slice(0, 100) };
    stock.dividends = (stock.dividends || []).concat([d]).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    return d;
  }
  function removeDividend(stock, id) { stock.dividends = (stock.dividends || []).filter((d) => d.id !== id); }
  // 여러 종목의 배당 합계(원화). from/to 는 수령일 기준. 해외는 입력한 환율로 환산
  function dividendTotals(stocks, opt = {}) {
    const out = { grossKRW: 0, taxKRW: 0, netKRW: 0, count: 0, byYear: {} };
    for (const st of stocks) {
      for (const d of st.dividends || []) {
        if (opt.from && d.date < opt.from) continue;
        if (opt.to && d.date > opt.to) continue;
        const fx = d.fx || 1, gk = d.gross * fx, tk = d.tax * fx;
        out.grossKRW += gk; out.taxKRW += tk; out.netKRW += gk - tk; out.count += 1;
        const y = d.date.slice(0, 4); out.byYear[y] = (out.byYear[y] || 0) + gk - tk;
      }
    }
    return out;
  }


  /* ---------- 매수 입력 미리보기 (저장 전) ---------- */
  // 금액으로 입력했을 때 살 수 있는 수량 (국내: 정수 주 내림, 해외: 소수 4자리 내림)
  function qtyForAmount(stock, amount, price, settings, feeInput) {
    const a = num(amount), p = num(price);
    if (!(a > 0) || !(p > 0)) return { qty: 0, used: 0, rest: a > 0 ? a : 0 };
    const rate = ratesOf(settings, stock.market).buyFee / 100;
    let q = isBlank(feeInput) ? a / (p * (1 + rate)) : (a - num(feeInput)) / p;
    q = stock.market === 'US' ? Math.floor(q * 1e4 + 1e-9) / 1e4 : Math.floor(q + 1e-9);
    q = Math.max(0, q);
    const fee = isBlank(feeInput) ? q * p * rate : num(feeInput);
    const used = q * p + (q > 0 ? fee : 0);
    return { qty: q, used, rest: a - used };
  }
  // f: {price, qty, fee, fx, date}. editLotId 가 있으면 그 순번을 f 값으로 바꾼 경우와 비교합니다.
  function lotPreview(stock, f, settings, editLotId, today) {
    const out = { ok: false, warnings: [], errors: [] };
    const us = stock.market === 'US';
    const price = num(f.price), qty = num(f.qty);
    if (!(price > 0) || !(qty > 0)) { out.msg = '매수가와 수량을 입력하면 평단가 미리보기가 나타납니다.'; return out; }
    const rates = ratesOf(settings, stock.market);
    const fx = us ? num(f.fx, settings.fxNow) : 1;
    const fee = isBlank(f.fee) ? autoBuyFee(settings, stock.market, qty, price) : num(f.fee);
    out.feeAuto = isBlank(f.fee);
    const before = [], after = [];
    for (const lot of stock.lots) {
      const rem = lotRem(stock, lot);
      const old = { rem, price: lot.price, feePS: lotFeePerShare(lot), fx: lot.fx || 1 };
      if (editLotId && lot.id === editLotId) {
        const sold = lotSold(stock, lot.id);
        before.push(old);
        if (qty < sold - 1e-9) out.errors.push(`이미 ${sold}주가 매도되어 수량을 그보다 적게 할 수 없습니다.`);
        after.push({ rem: Math.max(0, r6(qty - sold)), price, feePS: fee / qty, fx });
      } else { before.push(old); after.push(old); }
    }
    if (!editLotId) after.push({ rem: qty, price, feePS: fee / qty, fx });
    const agg = (arr) => {
      let q = 0, noFee = 0, cost = 0, costKRW = 0;
      for (const l of arr) { if (l.rem <= 0) continue; q += l.rem; noFee += l.rem * l.price; cost += l.rem * (l.price + l.feePS); costKRW += l.rem * (l.price + l.feePS) * l.fx; }
      return { qty: q, cost, costKRW, avg: q > 0 ? noFee / q : null, avgInclFee: q > 0 ? cost / q : null, avgKRW: q > 0 ? costKRW / q : null };
    };
    const b = agg(before), a = agg(after);
    out.before = b; out.after = a; out.editing = !!editLotId;
    out.buy = { gross: qty * price, fee, total: qty * price + fee, fx, totalKRW: (qty * price + fee) * fx };
    out.change = {
      qty: a.qty - b.qty,
      avg: b.avg && a.avg ? a.avg / b.avg - 1 : null,
      avgInclFee: b.avgInclFee && a.avgInclFee ? a.avgInclFee / b.avgInclFee - 1 : null,
      cost: a.cost - b.cost,
    };
    // 손익분기 매도가 (매도 수수료·세금 반영, 현지통화 기준)
    const d = 1 - (rates.sellFee + rates.sellTax) / 100;
    const be = (x) => (x.avgInclFee && d > 0 ? x.avgInclFee / d : null);
    out.breakEven = { before: be(b), after: be(a) };
    // 현재가 기준 평가손익과 -10% 시나리오 (원화)
    const cur = stock.price > 0 ? stock.price : null;
    const ref = cur || price;
    const fxNow = us ? settings.fxNow : 1;
    const unrl = (x, p) => (x.qty > 0 ? x.qty * p * fxNow - x.costKRW : 0);
    out.refIsBuy = !cur;
    out.refPrice = ref;
    out.riseNeeded = cur && out.breakEven.after ? out.breakEven.after / cur - 1 : null;
    out.unrl = { before: unrl(b, ref), after: unrl(a, ref) };
    out.down10 = { price: ref * 0.9, before: unrl(b, ref * 0.9), after: unrl(a, ref * 0.9) };
    out.down10.extra = out.down10.after - out.down10.before - (out.unrl.after - out.unrl.before); // 가격이 10% 더 빠질 때 늘어나는 손실
    // 경고
    if (cur && Math.abs(price / cur - 1) > 0.3) out.warnings.push(`매수가가 현재가(${num(cur)})와 ${(Math.abs(price / cur - 1) * 100).toFixed(0)}% 차이 납니다. 가격을 다시 확인하세요.`);
    if (f.date && f.date > (today || todayStr())) out.warnings.push('매수일이 오늘보다 미래입니다.');
    if (!us && Math.abs(qty - Math.round(qty)) > 1e-9) out.warnings.push('국내 주식은 보통 정수 주 단위입니다. 수량을 확인하세요.');
    if (fee > out.buy.gross * 0.05) out.warnings.push('수수료가 매수금액의 5%를 넘습니다. 직접 입력한 값이 맞는지 확인하세요.');
    if (us && !(fx > 0)) out.errors.push('매수 환율을 입력하세요.');
    out.ok = true;
    return out;
  }


  /* ---------- 관심 종목 / 가상 매매 / 분할 매수 계획 ---------- */
  // 가상 매매 장부를 실제 장부처럼 다루기 위한 뷰 (addLot/computeSale/stockSummary 등을 그대로 재사용)
  function paperStock(stock) {
    const p = stock.paper;
    const v = {};
    const def = (k, get, set) => Object.defineProperty(v, k, { get, set: set || (() => {}), enumerable: true });
    def('lots', () => p.lots, (x) => { p.lots = x; });
    def('sales', () => p.sales, (x) => { p.sales = x; });
    def('nextNo', () => p.nextNo, (x) => { p.nextNo = x; });
    def('price', () => stock.price); def('market', () => stock.market);
    def('id', () => stock.id); def('name', () => stock.name); def('code', () => stock.code);
    Object.defineProperty(v, '_real', { value: stock, enumerable: false });
    return v;
  }
  function paperSettings(settings, feeOn) {
    if (feeOn !== false) return settings;
    const z = { buyFee: 0, sellFee: 0, sellTax: 0 };
    return Object.assign({}, settings, { kr: Object.assign({}, settings.kr, z), us: Object.assign({}, settings.us, z) });
  }
  // 사전 기록: 거래일이 입력한 날(오늘)과 같거나 이후. 사후 입력: 과거 날짜로 입력(결과를 알고 하는 매매)
  const isPre = (date, today) => String(date) >= (today || todayStr());
  function tagPaper(rec, today) { rec.at = Date.now(); rec.pre = isPre(rec.date, today); return rec; }
  function paperStats(stock, settings) {
    const pv = paperStock(stock), ps = paperSettings(settings, stock.paper.fee);
    const sm = stockSummary(pv, ps);
    const sales = pv.sales, lots = pv.lots;
    const realized = sales.reduce((a, x) => a + x.pnlLocal, 0), realizedKRW = sales.reduce((a, x) => a + x.pnlKRW, 0);
    const priced = sm.value != null;
    const unrealized = priced ? sm.unrl : 0, unrealizedKRW = priced ? sm.unrlKRW : 0;
    const ev = [];
    lots.forEach((l) => ev.push({ d: l.date, k: 0, amt: l.qty * l.price + l.fee }));
    sales.forEach((x) => x.lines.forEach((ln) => ev.push({ d: x.date, k: 1, amt: ln.costLocal })));
    ev.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.k - b.k));
    let run = 0, peak = 0;
    for (const e of ev) { run += e.k === 0 ? e.amt : -e.amt; peak = Math.max(peak, run); }
    const lines = sales.flatMap((x) => x.lines);
    const wins = lines.filter((l) => l.pnlLocal > 0).length;
    const grp = (flag) => ({ lots: lots.filter((l) => !!l.pre === flag).length, sales: sales.filter((x) => !!x.pre === flag).length, realized: sales.filter((x) => !!x.pre === flag).reduce((a, x) => a + x.pnlLocal, 0) });
    const total = realized + unrealized;
    return {
      qty: sm.qty, realized, realizedKRW, unrealized, unrealizedKRW, total, totalKRW: realizedKRW + unrealizedKRW,
      peak, ret: peak > 0 ? total / peak : null, buys: lots.length, sells: sales.length, closed: lines.length, wins,
      winRate: lines.length ? wins / lines.length : null, priced, empty: !lots.length && !sales.length,
      pre: grp(true), post: grp(false), firstDate: ev.length ? ev[0].d : null, avg: sm.avg, avgInclFee: sm.avgInclFee,
    };
  }
  function watchGap(stock) {
    const t = num(stock.target), p = num(stock.price);
    if (!(t > 0)) return null;
    if (!(p > 0)) return { target: t, price: null, gap: null, reached: false };
    return { target: t, price: p, gap: p / t - 1, reached: p <= t };
  }
  function addPlan(stock, { price, qty, note }) {
    const p = num(price), q = num(qty);
    if (!(p > 0) || !(q > 0)) throw new Error('계획 가격과 수량은 0보다 커야 합니다.');
    const step = { id: uid(), price: p, qty: q, note: String(note || '').trim(), done: false, paperLot: null };
    stock.plan = (stock.plan || []).concat([step]);
    return step;
  }
  function removePlan(stock, id) { stock.plan = (stock.plan || []).filter((p) => p.id !== id); }
  // 아직 실행하지 않은 계획을 가격이 높은 순으로 샀을 때의 누적 평단 (실제 보유 순번이 있으면 함께 계산)
  function planPreview(stock, settings) {
    const us = stock.market === 'US', rates = ratesOf(settings, stock.market), fxNow = us ? settings.fxNow : 1;
    const pend = (stock.plan || []).filter((p) => !p.done).slice().sort((a, b) => b.price - a.price);
    let qty = 0, noFee = 0, cost = 0;
    for (const lot of stock.lots) {
      const rem = lotRem(stock, lot);
      if (rem <= 0) continue;
      qty += rem; noFee += rem * lot.price; cost += rem * (lot.price + lotFeePerShare(lot));
    }
    const base = { qty, avg: qty > 0 ? noFee / qty : null, avgInclFee: qty > 0 ? cost / qty : null, cost };
    let planned = 0, plannedQty = 0;
    const steps = pend.map((p) => {
      const fee = autoBuyFee(settings, stock.market, p.qty, p.price);
      qty += p.qty; noFee += p.qty * p.price; cost += p.qty * p.price + fee; planned += p.qty * p.price + fee; plannedQty += p.qty;
      return { id: p.id, price: p.price, qty: p.qty, note: p.note, paperLot: p.paperLot, fee, total: p.qty * p.price + fee, cumQty: qty, cumAvg: noFee / qty, cumAvgIncl: cost / qty, cumCost: cost };
    });
    const final = { qty, avg: qty > 0 ? noFee / qty : null, avgInclFee: qty > 0 ? cost / qty : null, cost };
    const d = 1 - (rates.sellFee + rates.sellTax) / 100;
    const breakEven = final.avgInclFee && d > 0 ? final.avgInclFee / d : null;
    const cur = num(stock.price) > 0 ? num(stock.price) : null;
    return { base, steps, final, planned, plannedQty, breakEven, riseNeeded: cur && breakEven ? breakEven / cur - 1 : null, avgChange: base.avg && final.avg ? final.avg / base.avg - 1 : null, fxNow };
  }

  /* ---------- 평단가 계산기 ---------- */
  function avgCalc({ baseQty, baseAvg, buys, feeRate }) {
    let qty = num(baseQty), cost = num(baseQty) * num(baseAvg);
    for (const b of buys || []) {
      const q = num(b.qty), p = num(b.price);
      if (q > 0 && p > 0) { qty += q; cost += q * p * (1 + (feeRate || 0) / 100); }
    }
    return { qty, cost, avg: qty > 0 ? cost / qty : null };
  }
  // 목표 평단가에 도달하려면 가격 P에 몇 주를 더 사야 하는가
  function qtyForTarget({ baseQty, baseAvg, target, price }) {
    const q0 = num(baseQty), a0 = num(baseAvg), T = num(target), P = num(price);
    const cost = q0 * a0;
    if (!(T > 0) || !(P > 0)) return { ok: false, msg: '목표 평단가와 매수 가격을 입력하세요.' };
    if (a0 === T) return { ok: true, qty: 0 };
    if ((a0 > T && P >= T) || (a0 < T && P <= T)) return { ok: false, msg: '이 가격으로는 목표 평단가에 도달할 수 없습니다. (매수 가격이 목표보다 낮아야 평단이 내려갑니다)' };
    const q = (T * q0 - cost) / (P - T);
    return { ok: true, qty: Math.ceil(q - 1e-9) };
  }
  function breakEvenPrice({ avg, sellFeePct, taxPct }) {
    const d = 1 - (num(sellFeePct) + num(taxPct)) / 100;
    return d > 0 ? num(avg) / d : null;
  }


  // 'a.b.c' 형식 버전 비교: a>b 이면 1, 같으면 0, 작으면 -1
  function compareVersions(a, b) {
    const pa = String(a).split('.').map((x) => parseInt(x, 10) || 0), pb = String(b).split('.').map((x) => parseInt(x, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0 ? 1 : -1; }
    return 0;
  }

  /* ---------- 현재가 / 액면분할 / 일정 / 홈 요약 ---------- */
  function setPrice(stock, price) {
    stock.price = price === null || price === '' || price === undefined ? null : num(price);
    stock.priceAt = stock.price ? todayStr() : null;
    stock.priceSrc = stock.price ? 'manual' : '';
    stock.priceTime = '';
  }
  // 실시간 현재가 중계 주소 정리: https 주소만, 끝의 / 제거. 아니면 ''
  function cleanQuoteUrl(u) {
    const t = String(u == null ? '' : u).trim(); if (!t) return '';
    try { const x = new URL(t); if (x.protocol !== 'https:' || x.username || x.password) return ''; x.hash = ''; return x.href.replace(/\/+$/, ''); } catch (e) { return ''; }
  }
  // 실시간 현재가(중계 서버 응답 한 건 {price, time:'2026-11-30T14:32:10+09:00'})를 현재가로 반영. 더 최신 값이 이미 있으면 그대로. 바뀌었으면 true.
  function applyLivePrice(stock, q) {
    const p = Number(q && q.price); if (!(p > 0)) return false;
    const m = String((q && q.time) || '').match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/), date = m ? m[1] : todayStr(), hm = m ? m[2] : '';
    if (stock.price && stock.priceAt && stock.priceAt > date) return false;
    if (stock.price === p && stock.priceAt === date && stock.priceSrc === 'live' && stock.priceTime === hm) return false;
    stock.price = p; stock.priceAt = date; stock.priceSrc = 'live'; stock.priceTime = hm; return true;
  }
  /* 하루 등락: 현재가를 그 전 거래일 종가와 비교. bars = { d, c }(수집된 일봉). 직접 입력한 값·해외·자료가 오래된 종목·가격제한폭을 넘는 값(액면분할 등)은 null.
     krw = 지금 남은 수량 기준 손익. 현재가 날짜에 새로 산 몫은 산 값부터 계산. 반환 { date, base, prev, pct, krw } */
  function dayChange(stock, bars) {
    const p = Number(stock.price), at = stock.priceAt; if (!(p > 0) || !at || stock.market === 'US' || !['auto', 'live'].includes(stock.priceSrc) || !bars || !bars.d) return null;
    let i = bars.d.length - 1; while (i >= 0 && bars.d[i] >= at) i--;
    const prev = i >= 0 ? Number(bars.c[i]) : 0; if (!(prev > 0) || daysBetween(bars.d[i], at) > 10) return null;
    const pct = p / prev - 1; if (Math.abs(pct) > 0.31) return null;
    let krw = 0; for (const l of stock.lots || []) krw += lotRem(stock, l) * (p - (l.date >= at ? l.price : prev));
    return { date: at, base: bars.d[i], prev, pct, krw };
  }
  // 자동 수집한 종가를 현재가로 반영합니다. 직접 입력한 값이 더 최신(종가 날짜보다 뒤)이면 그대로 둡니다. 바뀌었으면 true.
  function applyAutoPrice(stock, close, date) {
    const c = Number(close);
    if (!Number.isFinite(c) || c <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return false;
    if (stock.price && stock.priceAt && stock.priceAt > date) return false;
    if (stock.price === c && stock.priceAt === date && stock.priceSrc === 'auto') return false;
    stock.price = c; stock.priceAt = date; stock.priceSrc = 'auto';
    return true;
  }
  // 현재가 옆에 보여 줄 문구와 오래됨 여부
  function priceNote(stock, today) {
    if (!stock.price) return { text: '현재가를 입력하면 평가손익이 계산됩니다', stale: false, empty: true };
    const age = priceAge(stock, today);
    if (stock.priceSrc === 'live' && stock.priceAt) return { text: `실시간 ${stock.priceAt.slice(5)}${stock.priceTime ? ' ' + stock.priceTime : ''}`, stale: age > 2, live: true };
    if (stock.priceSrc === 'auto' && stock.priceAt) return { text: `종가 ${stock.priceAt.slice(5)} (자동 수집)`, stale: age > 4, auto: true };
    return { text: age > 365 ? '입력일 불명' : age === 0 ? '오늘 입력' : age + '일 전 입력', stale: age > 3 };
  }
  function priceAge(stock, today) {
    if (!stock.price) return null;
    if (!stock.priceAt) return 999;
    return daysBetween(stock.priceAt, today || todayStr());
  }
  // ratio: 기존 1주 → 새 주식 수 (1:5 분할 = 5, 10:1 병합 = 0.1). 금액(손익)은 그대로 유지됩니다.
  function splitAdjust(stock, ratio, date) {
    const r = num(ratio);
    if (!(r > 0) || r === 1) throw new Error('비율은 0보다 크고 1이 아니어야 합니다. (예: 1주가 5주로 분할되면 5)');
    const fix = (l) => { l.qty = r6(l.qty * r); l.price = l.price / r; };
    stock.lots.forEach((l) => { fix(l); (l.parts || []).forEach(fix); });
    stock.sales.forEach((s) => {
      s.qty = r6(s.qty * r); s.price = s.price / r;
      s.lines.forEach((ln) => { ln.qty = r6(ln.qty * r); ln.lotPrice = ln.lotPrice / r; });
    });
    const pp = stock.paper;
    if (pp) {
      pp.lots.forEach(fix);
      pp.sales.forEach((x) => { x.qty = r6(x.qty * r); x.price = x.price / r; x.lines.forEach((ln) => { ln.qty = r6(ln.qty * r); ln.lotPrice = ln.lotPrice / r; }); });
    }
    (stock.plan || []).forEach((p) => { p.qty = r6(p.qty * r); p.price = p.price / r; });
    if (stock.target) stock.target = stock.target / r;
    if (stock.price) stock.price = stock.price / r;
    stock.splits = (stock.splits || []).concat([{ date: date || todayStr(), ratio: r }]);
  }
  function addEvent(stock, { date, title, kind }) {
    if (!date || !String(title || '').trim()) throw new Error('날짜와 제목을 입력하세요.');
    const ev = { id: uid(), date, title: String(title).trim(), kind: kind || '기타' };
    stock.events = (stock.events || []).concat([ev]).sort((a, b) => (a.date < b.date ? -1 : 1));
    return ev;
  }
  function removeEvent(stock, id) { stock.events = (stock.events || []).filter((e) => e.id !== id); }
  function upcomingEvents(state, today, daysAhead, daysBack) {
    const t = today || todayStr();
    const out = [];
    for (const st of state.stocks) {
      for (const ev of st.events || []) {
        const d = daysBetween(t, ev.date);
        if (d >= -(daysBack == null ? 3 : daysBack) && d <= (daysAhead == null ? 45 : daysAhead)) out.push({ stock: st, ev, days: d });
      }
    }
    return out.sort((a, b) => (a.ev.date < b.ev.date ? -1 : a.ev.date > b.ev.date ? 1 : 0));
  }
  function fillLink(tpl, stock) {
    return String(tpl).replace(/\{code\}/g, encodeURIComponent(stock.code || stock.name)).replace(/\{name\}/g, encodeURIComponent(stock.name));
  }
  function linksFor(state, stock) {
    return (state.settings.links || []).filter((l) => !l.market || l.market === 'ALL' || l.market === stock.market);
  }
  function portfolio(state, today) {
    const t = today || todayStr();
    const o = { costKRW: 0, pricedCostKRW: 0, valueKRW: 0, realizedAll: 0, realizedYear: 0, realizedMonth: 0, missing: [], stale: [], weights: [], holdings: 0 };
    for (const st of state.stocks) {
      const sm = stockSummary(st, state.settings);
      for (const s of st.sales) {
        o.realizedAll += s.pnlKRW;
        if (s.date.slice(0, 4) === t.slice(0, 4)) o.realizedYear += s.pnlKRW;
        if (s.date.slice(0, 7) === t.slice(0, 7)) o.realizedMonth += s.pnlKRW;
      }
      if (sm.qty > 0) {
        o.holdings++;
        o.costKRW += sm.costKRW;
        if (sm.valueKRW != null) {
          o.pricedCostKRW += sm.costKRW; o.valueKRW += sm.valueKRW;
          o.weights.push({ id: st.id, name: st.name, valueKRW: sm.valueKRW });
          if (priceNote(st, t).stale) o.stale.push(st); // 자동 수집 종가는 주말·휴일을 감안해 4일까지 허용
        } else o.missing.push(st);
      }
    }
    o.unrlKRW = o.valueKRW - o.pricedCostKRW;
    o.unrlRet = o.pricedCostKRW > 0 ? o.unrlKRW / o.pricedCostKRW : null;
    return o;
  }
  /* 자금 자동 배분: 총 자산을 같은 크기의 칸으로 나눔(한 종목 = 한 칸). 총 자산 = 맞춘 금액 + 그 뒤에 생긴 손익(실현+평가+배당)이라 자산이 바뀌면 한 칸 금액도 바뀜 */
  const allocProfit = (state, pf) => pf.realizedAll + pf.unrlKRW + (dividendTotals(state.stocks, {}).netKRW || 0);
  const heldValue = (pf) => pf.valueKRW + (pf.costKRW - pf.pricedCostKRW); /* 현재가 없는 종목은 산 값으로 */
  /* 견딜 손실로 주식 비중 정하기(v1.245): 핵심 전략 3개를 칸 수만 바꿔 9년 굴린 최대 낙폭 평균(%)에 1.3배 여유를 두고, 그만큼 떨어져도 손실이 loss 안이 되는 비중 */
  const ALLOC_DD = [[5, 46], [10, 42], [15, 41], [20, 40], [30, 37], [50, 34]], ALLOC_PAD = 1.3;
  function allocDd(slots) { const L = ALLOC_DD, n = Math.min(50, Math.max(5, +slots || 20)); for (let i = 1; i < L.length; i++) if (n <= L[i][0]) { const [a, x] = L[i - 1], [b, y] = L[i]; return x + ((n - a) / (b - a)) * (y - x); } return 34; }
  function allocShare(total, loss, slots) { const bad = (allocDd(slots) * ALLOC_PAD) / 100, pct = total > 0 && loss > 0 ? Math.min(100, Math.floor((loss / total / bad) * 100 + 1e-9)) : 100, stock = Math.floor((total * pct) / 100); return { pct, stock, keep: Math.max(0, total - stock), dd: allocDd(slots), bad }; }
  function allocSet(state, total, slots, today, loss) {
    total = Math.round(+total) || 0; const pf = portfolio(state), v = heldValue(pf); if (!(total > 0)) return { err: '총 투자금을 입력하세요' };
    if (total < Math.floor(v)) return { err: `보유 주식 평가액(${fmtNum(Math.round(v), 0)}원)보다 작습니다. 주식과 현금을 더한 금액을 넣으세요` };
    slots = Math.min(50, Math.max(3, Math.round(+slots) || 20)); loss = Math.round(+loss) || 0; const sh = allocShare(total, loss, slots);
    if (loss < 0 || (loss > 0 && sh.pct < 5)) return { err: '견딜 수 있는 손실이 너무 작습니다. 금액을 늘리거나 칸을 비워 두세요' };
    state.settings.alloc = Object.assign({ total, base: Math.round(allocProfit(state, pf)), slots, at: today || todayStr() }, loss > 0 ? { loss: Math.min(1, Math.round((loss / total) * 1e6) / 1e6), pct: sh.pct } : null); return { ok: true };
  }
  function allocOf(state) {
    const a = state && state.settings && state.settings.alloc; if (!a) return null;
    const pf = portfolio(state), value = heldValue(pf), equity = Math.max(0, Math.round(a.total + allocProfit(state, pf) - a.base)), pct = a.pct > 0 ? a.pct : 100, pool = Math.floor((equity * pct) / 100), per = Math.floor(pool / a.slots); /* pool: 주식에 쓸 돈. 나머지(keep)는 현금으로 남김 */
    return { equity, value, pct, pool, keep: equity - pool, loss: a.loss > 0 ? Math.round(equity * a.loss) : 0, full: pct < 100 && value >= pool, cash: Math.max(0, pool - value), over: Math.max(0, value - equity), per, slots: a.slots, used: pf.holdings, free: Math.max(0, a.slots - pf.holdings), at: a.at, big: pf.weights.filter((w) => per > 0 && w.valueKRW > per * 2).map((w) => w.name) };
  }
  /* 자동 주문을 멈출 손실(%). 누적: 견딜 손실을 정했으면 그 금액 ÷ 주식에 쓸 돈, 아니면 과거 최대 낙폭 × 1.3.
     하루: 핵심 전략 6개를 9년 굴렸을 때 -3%는 1년에 5~9번이라 자주 멈추고, -8%는 2~3년에 한 번쯤(가장 나쁜 날 -10~-17%) */
  const BOT_DAY = 8;
  function botLimits(slots, al) { return { lossDay: BOT_DAY, lossTotal: Math.min(90, Math.ceil(al && al.loss > 0 && al.pool > 0 ? (al.loss / al.pool) * 100 - 1e-6 : allocDd(slots) * ALLOC_PAD)) }; }
  const noteKey = (type, id) => type + '_' + id;
  function noteKeysOfStock(stock) {
    const keys = ['stock_' + stock.id];
    stock.lots.forEach((l) => { keys.push('lot_' + l.id); (l.parts || []).forEach((p) => keys.push('lot_' + p.id)); });
    stock.sales.forEach((s) => keys.push('sale_' + s.id));
    return keys;
  }

  Object.assign(SM, {
    paperStock, paperSettings, paperStats, tagPaper, isPre, watchGap, addPlan, removePlan, planPreview,
    qtyForAmount, lotPreview, compareVersions, setPrice, applyAutoPrice, applyLivePrice, cleanQuoteUrl, priceNote, addDividend, removeDividend, dividendTotals, DIV_TAX, priceAge, splitAdjust, addEvent, removeEvent, upcomingEvents, fillLink, linksFor, portfolio, allocSet, allocOf, allocShare, allocDd, botLimits, noteKey, noteKeysOfStock,
    DEFAULT_SETTINGS, uid, todayStr, num, isBlank, daysBetween, fmtNum, fmtMoney, fmtPct, curOf, ratesOf,
    isOpenDay, nextOpen, lateOpen, holidayNote, mdw, newState, normalizeState, newStock, dayChange, lotSold, lotRem, lotFeePerShare, addLot, addStrat, updateLot, deleteLot,
    mergeLots, unmergeLot, splitLot, stockSummary, lotView, computeSale, allocate, remainingAfter,
    recordSale, isClosed, lotStrats, lotMain, cfgVer, cfgVerKeep, sigLogAdd, sigLogReport, krTick, roundTick, SALE_REASONS, stratLedger, pnlReport, orderedList, layoutMove, layoutMoveBlock, layoutMoveGroupStep, layoutGroupSpan, layoutAddGroup, layoutRename, layoutRemoveGroup, avgCalc, qtyForTarget, breakEvenPrice, autoBuyFee,
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = SM;
})(typeof globalThis !== 'undefined' ? globalThis : this);
