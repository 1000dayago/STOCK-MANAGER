/* ui-bt.js - 백테스트 화면 (전략 자유 설정 · 수급 데이터 · 기간 분할 검증) */
(function (root) {
  'use strict';
  const SM = root.SM, A = SM.app;
  const { fmtNum, fmtMoney, fmtPct, num, todayStr } = SM;
  const { esc, opts, money, pct, toast } = A;
  const ic = SM.ic;
  const DS_KEY = 'stockmgr.datasets';
  const clone = (o) => JSON.parse(JSON.stringify(o));

  function loadDS() { try { return JSON.parse(localStorage.getItem(DS_KEY) || '{}'); } catch (e) { return {}; } }
  function saveDS(ds) {
    try { localStorage.setItem(DS_KEY, JSON.stringify(ds)); return true; }
    catch (e) { toast('가격 데이터를 저장할 공간이 부족합니다. 안 쓰는 데이터를 삭제하세요.', true); return false; }
  }
  const newImp = () => ({ stockId: '', autoNote: '', text: '', headerLine: '', an: null, fileNames: [], dest: 'new', destId: '', name: '', market: 'KR', useAdj: true, unit: '' });
  const bt = (A.ui.bt = { datasetId: null, cfg: presetCfg(), result: null, val: null, cmp: null, warn: [], validate: false, splitPct: 70, strategyId: '', goal: { target: '', calc: null }, folder: '*', folderMgr: false, open: {}, simTab: 'bt', picker: null, pickGroup: '', all: null, allBusy: false, wrap: null, condOpen: '', stockId: '', imp: newImp() });
  const MAP_KEY = 'stockmgr.colmaps';
  const loadMaps = () => { try { return JSON.parse(localStorage.getItem(MAP_KEY) || '{}'); } catch (e) { return {}; } };
  function rememberCols(an) { try { const m = loadMaps(); m[an.signature] = an.cols; localStorage.setItem(MAP_KEY, JSON.stringify(m)); } catch (e) { /* ignore */ } }
  function startImport(table, names) {
    const imp = bt.imp;
    imp.an = SM.analyzeTable(table, loadMaps());
    imp.fileNames = names;
    const kind = SM.kindOf(imp.an.cols);
    const ds = loadDS();
    if (!imp.destId || !ds[imp.destId]) imp.destId = bt.datasetId && ds[bt.datasetId] ? bt.datasetId : Object.keys(ds)[0] || '';
    imp.dest = kind === 'flow' ? 'merge' : 'new';
    imp.autoNote = '';
    if (kind === 'price' || kind === 'both') {
      const r = SM.buildDataset(imp.an.table, imp.an.cols, { useAdj: imp.useAdj });
      if (r.data) {
        for (const id of Object.keys(ds)) {
          const sc = SM.sameStockScore(ds[id].data, r.data);
          if (sc.overlap >= 5 && sc.ratio >= 0.8) {
            imp.dest = 'merge'; imp.destId = id;
            imp.autoNote = `“${ds[id].name}”와 같은 종목으로 보여(겹치는 ${sc.overlap}일 중 ${sc.match}일의 종가가 일치) 기본값을 “기존 데이터에 이어붙이기”로 정했습니다. 다른 종목이면 “새 데이터로 저장”을 선택하세요.`;
            break;
          }
        }
      }
    }
    if (!imp.stockId) imp.stockId = bt.stockId || '';
    bt.warn = [];
    A.render();
    toast(kind === 'unknown' ? '열을 자동으로 찾지 못했습니다. 열을 직접 지정하세요.' : '읽었습니다. 아래 내용을 확인하고 저장하세요.', kind === 'unknown');
  }
  const strategies = () => A.getState().strategies;
  // 불필요 전략 숨김: 지우지 않고 목록·후보·‘이 종목에 맞는 전략’에서만 뺌. 내 기록(보유·관심 종목 연결, 매수 기록)에 쓰인 전략은 숨길 수 없음
  const hiddenSet = () => SM.hiddenIds(A.getState());
  const usedStratIds = () => SM.usedStratIds(A.getState());
  const isHidden = (x) => { if (!x) return false; const h = hiddenSet(); return h.has(x.id) && !usedStratIds().has(x.id); };
  A.isHiddenStrat = isHidden; A.visibleStrats = () => strategies().filter((x) => !isHidden(x));
  /* 내 전략: 직접 고른 목록이 있으면 그것, 없으면 자동(내 종목에 연결 · 매수 기록에 쓰인 전략). 홈 배지·오늘 할 일 매수 후보의 기준.
     가상 계좌에서 시험 중인 전략은 넣지 않음(v1.200): 시험용 전략의 신호가 실제로 살 후보에 섞이지 않게 */
  const okStrat = (q) => q && q.cfg && q.folder !== SM.CAUTION_FOLDER && (q.cfg.market || 'KR') === 'KR';
  /* 계산은 paper-auto.js(SM.myStratScope) — 서버 텔레그램 알림과 같은 기준을 쓰기 위해 공용 */
  A.coreStrats = () => SM.coreStratIds(A.getState());
  A.myStrats = () => SM.myStratScope(A.getState());
  A.candScope = () => (A.getState().settings.candScope === 'all' ? 'all' : 'mine');

  /* ---------- 저장소 자동 수집 데이터: 내 기기에 복사하지 않고 목록에서 바로 선택(항상 최신) ---------- */
  const repo = (bt.repo = { loaded: false, loading: false, initP: null, list: [], cache: {}, inflight: {}, updatedAt: '', err: '' });
  const repoId = (code) => 'repo:' + code;
  const isRepoId = (id) => typeof id === 'string' && id.indexOf('repo:') === 0;
  const ownStockByCode = (code) => A.getState().stocks.find((x) => x.market === 'KR' && String(x.code || '').trim() === code);
  function repoEntries() { // 불러오기 전에도 목록에는 보입니다(pending). 고르면 읽어 옵니다.
    const out = {};
    for (const w of repo.list) {
      const c = repo.cache[w.code], own = ownStockByCode(w.code);
      out[repoId(w.code)] = Object.assign({ name: w.name + ' · 자동 수집', market: 'KR', added: Date.now(), repo: true, code: w.code, info: w, stockId: own ? own.id : null, pending: !c }, c ? { data: c.data, loadedAt: c.loadedAt } : {});
    }
    for (const w of repo.uni || []) { const c = repo.cache[w.code]; if (!c || out[repoId(w.code)]) continue; const own = ownStockByCode(w.code); out[repoId(w.code)] = { name: w.name + ' · 넓은 수집', market: 'KR', added: Date.now(), repo: true, code: w.code, info: w, stockId: own ? own.id : null, data: c.data, loadedAt: c.loadedAt }; } // 넓은 종목은 후보를 눌러 불러온 것만
    return out;
  }
  // 데이터 목록(내 기기 저장 + 자동 수집). 액면분할·병합이 감지되면 그 이전 가격·거래량·수급을 현재 기준으로 보정해서 돌려줌
  const allDS = () => {
    const o = Object.assign({}, loadDS(), repoEntries());
    for (const k of Object.keys(o)) { const e = o[k]; if (e && e.data && !e.data.splitAdjusted) { const r = SM.adjustSplits(e.data); if (r.events.length) o[k] = Object.assign({}, e, { data: r.data }); } }
    return o;
  };
  // 내 기기에서만 숨긴 자동 수집 종목(저장소 파일은 그대로)
  const HID_KEY = 'stockmgr.hiddenRepo';
  const PX_KEY = 'stockmgr.pxOpen'; // 후보 카드의 예상가 자세히(기기별 기억, 기본: PC 펼침·모바일 접힘)
  try { const v = localStorage.getItem(PX_KEY); const on = v == null ? !!(window.matchMedia && matchMedia('(hover: hover) and (min-width: 900px)').matches) : v === '1'; if (document.body) document.body.classList.toggle('pxopen', on); } catch (e) { /* 저장 불가 */ }
  const hiddenRepo = () => { try { const a = JSON.parse(localStorage.getItem(HID_KEY) || '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []; } catch (e) { return []; } };
  const setHiddenRepo = (a) => { try { localStorage.setItem(HID_KEY, JSON.stringify([...new Set(a)])); } catch (e) { /* 저장 못 해도 이번 화면에서는 숨김 */ } };
  A.btRepoInit = (force) => {
    if (repo.initP && !force) return repo.initP;
    repo.loading = true;
    A.btMarketLoad();
    repo.initP = (async () => {
      try {
        const wl = await SM.data.watchlist(force);
        try { repo.raw = await SM.data.watchRaw(force); } catch (e) { repo.raw = null; }
        const st = wl.length ? await SM.data.status(force) : null, hid = hiddenRepo();
        repo.all = wl.map((w) => ({ code: w.code, name: w.name, hidden: hid.includes(w.code), ok: !!(st && st.stocks && st.stocks[w.code] && st.stocks[w.code].prices && st.stocks[w.code].prices.ok) }));
        repo.list = wl.filter((w) => !hid.includes(w.code) && st && st.stocks && st.stocks[w.code] && st.stocks[w.code].prices && st.stocks[w.code].prices.ok)
          .map((w) => ({ code: w.code, name: w.name, prices: st.stocks[w.code].prices, flow: st.stocks[w.code].flow && st.stocks[w.code].flow.ok ? st.stocks[w.code].flow : null }));
        repo.updatedAt = st ? st.updatedAt : ''; repo.err = '';
        try { const us = await SM.data.uniStatus(force), own = new Set(wl.map((w) => w.code)); repo.uni = Object.entries((us && us.stocks) || {}).filter(([c]) => !own.has(c)).map(([c, v]) => ({ code: c, name: v.name, market: v.market, last: v.last, flow: !!v.flow, uni: true })); } catch (e) { repo.uni = []; }
      } catch (e) { repo.err = '저장소의 수집 목록을 읽지 못했습니다.'; }
      repo.loading = false; repo.loaded = true;
      if (A.ui.view === 'backtest') A.renderSoon();
    })();
    return repo.initP;
  };
  // 시장 지수(코스피·코스닥) 일봉을 읽어 SM.market에 둠(시장 국면 조건용). 수집 전이면 비어 있음
  A.btMarketLoad = async () => {
    if (A.btMarketLoad.p) return A.btMarketLoad.p;
    A.btMarketLoad.p = (async () => {
      for (const sym of ['KOSPI', 'KOSDAQ']) {
        try {
          const csv = await SM.data.indexCsv(sym); if (!csv) continue;
          const t = SM.splitTable(csv); if (t.error) continue; const an = SM.analyzeTable(t), r = SM.buildDataset(t, an.cols, { unit: 'shares', useAdj: false });
          if (!r.error) SM.market[sym] = { d: r.data.d, c: r.data.c };
        } catch (e) { /* 지수가 없으면 시장 국면 조건만 쓸 수 없음 */ }
      }
    })();
    return A.btMarketLoad.p;
  };
  // 영업이익 증가율 표(전략 조건 opGrow용). 못 읽으면 그 조건을 쓰는 전략만 쉼
  /* 거래소 지정 경고(관리종목·시장경보, data/verify.json 의 risk): 자료를 읽기 전에 그린 줄은 읽은 뒤 채움 */
  const riskIn = (code, mini) => { const x = SM.check && SM.check.risk && SM.check.risk[code]; if (!x) return ''; const adm = x.f.some((q) => q[0] === '관리종목'); return `<span class="${mini ? 'rkmini' : 'chip warnc'}" title="${esc(x.f.map((q) => q[0]).join(', '))}: ${adm ? '상장폐지 위험이 있어 새로 사지 않습니다' : '주가나 거래가 이상하게 움직여 거래소가 주의를 준 종목입니다'}"${mini ? ` role="img" aria-label="${adm ? '관리종목' : '시장경보'}"` : ''}>⚠️${mini ? '' : adm ? ' 관리종목' : ' 시장경보'}</span>`; };
  A.riskTag = (code, mini) => { code = String(code || '').trim(); return /^[0-9A-Z]{6}$/.test(code) ? `<span class="rkw" data-rw="${code}" data-m="${mini ? 1 : ''}">${riskIn(code, mini)}</span>` : ''; };
  const riskPaint = () => document.querySelectorAll('.rkw[data-rw]').forEach((el) => { el.innerHTML = riskIn(el.dataset.rw, !!el.dataset.m); });
  A.btEarnLoad = (force) => {
    if (A.btEarnLoad.p && !(force && !SM.earn)) return A.btEarnLoad.p;
    return (A.btEarnLoad.p = Promise.all([SM.data.earn(!!force), SM.data.verify(!!force).catch(() => null)]).then(([j, v]) => { SM.earn = (j && j.stocks) || SM.earn || null; SM.check = v || SM.check || null; SM.hold = (SM.check && SM.check.hold) || null; riskPaint(); }).catch(() => { A.btEarnLoad.p = null; }));
  };
  A.changeHandlers.btStratSort = (el) => { bt.stratSort = el.value; A.render(); };
  A.btRepoList = () => repo.list.slice();
  A.btRepoLoad = (code, force, quiet) => { // quiet: 안내창·화면 다시 그리기 없이(자동 가상매매 등 뒤에서 읽을 때)
    if (!force && repo.cache[code]) return Promise.resolve(repo.cache[code]);
    if (repo.inflight[code]) return repo.inflight[code];
    const p = (async () => {
      try {
        const rt = await repoText(code, force);
        if (rt.error) throw new Error(rt.error);
        if (rt.flowOnly) throw new Error('이 종목은 시세 없이 수급만 수집되어 시뮬레이션 데이터로 쓸 수 없습니다.');
        const t = SM.splitTable(rt.text);
        if (t.error) throw new Error(t.error);
        const an = SM.analyzeTable(t);
        const r = SM.buildDataset(t, an.cols, { unit: 'shares', useAdj: false });
        if (r.error) throw new Error(r.error);
        await A.btEarnLoad(force); SM.withEarn(r.data, code);
        repo.cache[code] = { data: r.data, loadedAt: Date.now(), names: rt.names };
      } catch (e) { if (!quiet) toast(`자동 수집 데이터(${code})를 읽지 못했습니다: ${e.message}`, true); }
      delete repo.inflight[code];
      if (!quiet && A.ui.view === 'backtest') A.renderSoon();
      return repo.cache[code] || null;
    })();
    repo.inflight[code] = p;
    return p;
  };
  // 종목에 연결된 가격 데이터(자동 수집 → 내 CSV 순). 차트 등에서 사용
  A.stockDataset = async (st) => {
    try { await A.btRepoEnsureFor(st); } catch (e) { /* 저장소를 못 읽어도 내 데이터는 사용 */ }
    const l = linkedDatasets(st.id).filter(([, d]) => d.data);
    if (l.length) return { id: l[0][0], name: l[0][1].name, data: l[0][1].data };
    const code = String(st.code || '').trim().toUpperCase(); // 내 종목에 연결되지 않은 자동 수집·넓은 수집 종목(검색에서 연 임시 종목 등)
    if (st.market !== 'KR' || !/^[0-9A-Z]{6}$/.test(code)) return null;
    try { await A.btRepoInit(); if (!fdCollected().has(code)) return null; const c = await A.btRepoLoad(code); if (c && c.data) { let d = c.data; if (!d.splitAdjusted) { const sp = SM.adjustSplits(d); if (sp.events.length) d = sp.data; } return { id: repoId(code), name: st.name + ((repo.list || []).some((w) => w.code === code) ? ' · 자동 수집' : ' · 넓은 수집(시세·수급)'), data: d }; } } catch (e) { /* 데이터 없음 */ }
    return null;
  };
  A.btRepoEnsureFor = async (st) => { // 이 종목이 자동 수집 대상이면 데이터를 읽어 둡니다(종가 채우기·비교용)
    const code = String(st.code || '').trim();
    if (st.market !== 'KR' || !/^[0-9A-Z]{6}$/.test(code)) return;
    await A.btRepoInit();
    if (repo.list.some((w) => w.code === code)) await A.btRepoLoad(code);
  };
  function curDS() {
    const ds = allDS();
    if (!bt.datasetId || !ds[bt.datasetId]) bt.datasetId = Object.keys(ds)[0] || null;
    const d = bt.datasetId ? ds[bt.datasetId] : null;
    if (d && d.repo && d.pending) { A.btRepoLoad(d.code); return null; } // 불러오는 중
    return d;
  }
  function newCond(type) { const c = { type }; SM.COND_DEFS[type].params.forEach((p) => (c[p.k] = p.def)); return c; }
  // 하락 추세면 반등 확인 뒤에만 사기(모든 전략 공통, v1.123~): 60일선 하락 + 종가가 그 아래면 20일 저점 대비 +5% 반등한 양봉에서만
  const TREND_OFF_IDS = ['seed-k-dip5']; // 하락 추세 조건을 쓰지 않는 기본 제공 전략
  /* ---------- 후보 줄 보조 정보: 내 보유(평단·손익·보유 일수), 거래대금 대비 매수 금액, 최근 이벤트, 시장 국면 ---------- */
  // 내 보유 요약(후보 카드 머리에 눈에 띄게): 수량·평가손익률. 보유가 아니면 null
  const mineOf = (o) => { const st = ownFind(o); if (!st || st.watch) return null; const sm = SM.stockSummary(st, A.getState().settings); if (!(sm.qty > 0)) return null; const open = st.lots.filter((l) => SM.lotRem(st, l) > 0).map((l) => l.date).sort()[0]; return { qty: sm.qty, avg: sm.avg, ret: sm.unrlRetKRW, unrl: sm.unrlKRW, days: open ? SM.daysBetween(open, todayStr()) : null }; };
  const mineBadge = (m) => { if (!m) return ''; const c = m.ret == null ? '' : m.ret >= 0 ? 'rise' : 'fall', sg = (v) => (v >= 0 ? '+' : '') + fmtNum(v, 0); return `<div class="minebox"><span class="minebadge">내 보유</span><span class="mq">${fmtNum(m.qty, m.qty % 1 ? 4 : 0)}주</span><span class="mp">평단 <b>${fmtNum(m.avg, 0)}</b></span>${m.ret != null ? `<span class="mr ${c}"><b>${(m.ret >= 0 ? '+' : '') + (m.ret * 100).toFixed(1)}%</b>${m.unrl != null ? ` <small>(${sg(m.unrl)}원)</small>` : ''}</span>` : ''}${m.days != null ? `<span class="md">${m.days}일째</span>` : ''}</div>`; };
  const ownFind = (o) => { const S = A.getState(); return S.stocks.find((x) => (o.id ? x.id === o.id : x.market === 'KR' && String(x.code || '').trim() === o.code)) || null; };
  const ownInfo = (o) => {
    const st = ownFind(o); if (!st || st.watch) return ''; const S = A.getState(), sm = SM.stockSummary(st, S.settings); if (!(sm.qty > 0)) return '';
    const open = st.lots.filter((l) => SM.lotRem(st, l) > 0).map((l) => l.date).sort()[0], days = open ? SM.daysBetween(open, todayStr()) : null, ret = sm.unrlRetKRW;
    return `<div class="s4 own"><span class="chip neu">내 보유</span> ${fmtNum(sm.qty, sm.qty % 1 ? 4 : 0)}주 · 평단 ${fmtNum(sm.avg, 0)}${ret != null ? ` · <b class="${ret >= 0 ? 'rise' : 'fall'}">${ret >= 0 ? '+' : ''}${(ret * 100).toFixed(1)}%</b>` : ''}${days != null ? ` · ${days}일째` : ''}</div>`;
  };
  A.evMap = A.evMap || {};
  const warnChips = (o) => {
    let h = ''; const ev = A.evMap[o.code];
    if (o.av && o.amt) { const r = o.amt / o.av; if (r >= 0.01) h += `<span class="chip ${r >= 0.03 ? 'warnc' : 'off'}" title="최근 20거래일 평균 거래대금 ${fmtNum(o.av / 1e8, 1)}억 원 대비 이 매수 금액의 비율. 3%가 넘으면 원하는 가격에 사기 어려울 수 있습니다">거래대금의 ${(r * 100).toFixed(1)}%</span>`; }
    if (ev) h += `<span class="chip warnc" title="최근 90일 안의 공시(주주 가치에 영향이 큰 일)">⚠ ${esc(ev)}</span>`;
    return h ? `<div class="s4 warns">${h}</div>` : '';
  };
  /* 시장 상태 + 지금 후보 기준(핵심·내 전략·전체) 전략의 시장 조건: 전략마다 쓰는 이동평균(120·200일)대로 계산. gates = 쉬는 이유별 {l: [{label, n, need: 켜지려면 더 올라야 하는 %}], k: 전략 수} */
  A.regimeInfo = () => {
    const idx = [], maLast = (c, n, t) => { if (!c || c.length < n) return null; const m = t === 'ema' && SM.ema ? SM.ema(c, n) : SM.sma(c, n); return m[m.length - 1]; };
    for (const [sym, label] of [['KOSPI', '코스피'], ['KOSDAQ', '코스닥']]) { const m = SM.market[sym], ma = m && maLast(m.c, 120); if (ma == null) continue; const last = m.c[m.c.length - 1]; idx.push({ sym, label, above: last >= ma, gap: (last / ma - 1) * 100 }); }
    const my = A.myStrats(), mine = A.candScope() === 'mine' && my.ids.size > 0, list = strategies().filter((q) => okStrat(q) && (mine ? my.ids.has(q.id) : !isHidden(q))), gates = new Map(); let tot = 0, on = 0, part = 0;
    for (const sv of list) {
      const lv = SM.exprLeaves(SM.exprOf(sv.cfg.entries)).filter((x) => x.type === 'mkt' && x.dir !== 'below'); if (!lv.length) continue; tot++; let ok = true;
      const shut = new Map(); /* 지수마다 가장 먼 조건만(가까운 조건은 그 전에 맞음) */
      for (const x of lv) { const sym = x.idx || 'KOSPI', n = Number(x.n) || 120, m = SM.market[sym], ma = m && maLast(m.c, n, x.ma || 'sma'); if (ma == null) continue; const last = m.c[m.c.length - 1], need = (ma / last - 1) * 100; if (last > ma) continue; ok = false; const p = shut.get(sym); if (!p || need > p.need) shut.set(sym, { label: sym === 'KOSDAQ' ? '코스닥' : '코스피', n, need }); }
      if (!ok && deepOf(sv.id)) { part++; continue; }
      if (!ok) { const l = [...shut.values()].sort((x, y) => y.need - x.need), k = l.map((x) => x.label + x.n).join('+'), g = gates.get(k) || { l, k: 0 }; g.k++; gates.set(k, g); }
      if (ok) on++;
    }
    return { idx, tot, on, part, all: list.length, name: mine ? (my.core ? '핵심 전략' : '내 전략') : '전체 전략', gates: [...gates.values()].sort((x, y) => x.l[0].need - y.l[0].need) };
  };
  const regimeHtml = () => { const g = A.regimeInfo(); if (!g.idx.length) return ''; return `<p class="regime hint keep">시장: ${g.idx.map((o) => `${o.label} 120일선 <b class="${o.above ? 'rise' : 'fall'}">${o.above ? '위' : '아래'}</b>(${o.gap >= 0 ? '+' : ''}${o.gap.toFixed(1)}%)`).join(' · ')}${g.tot ? ` · ${g.name} ${g.all}개 중 시장 조건을 쓰는 ${g.tot}개, 그중 <b>${g.on}개</b> 가동${g.part ? ` · ${g.part}개는 크게 빠진 종목만 삼` : ''}` : ''}</p>`; };
  /* 살 종목이 없는 날: 왜 없는지, 언제 다시 살 수 있는지 */
  A.waitHtml = (r, fold) => { /* fold: 홈에서는 제목 한 줄만 보이고 누르면 펼침 */
    if (!r || !r.sheet || r.sheet.buys.length) return '';
    if (r.sheet.alloc && (r.sheet.skipped || []).length) { const m = new Map(); r.sheet.skipped.forEach((x) => m.set(x.reason, (m.get(x.reason) || 0) + 1)); return `<div class="waitbox"><b>오늘은 새로 살 종목이 없습니다</b><p>신호가 난 종목이 있지만 자금 배분 기준에 맞지 않습니다: ${[...m].map(([k, n]) => `${esc(k)} ${n}종목`).join(', ')}.</p></div>`; }
    if ((r.sheet.skipped || []).length) return '<div class="waitbox"><b>신호는 있지만 한도가 부족합니다</b><p>총 투자 한도나 종목당 한도 안에서 살 수 있는 종목이 없습니다.</p></div>';
    const g = A.regimeInfo(), off = g.tot - g.on - g.part, all = off > 0 && off === g.all;
    const li = g.gates.map((x) => `<li><b>${x.l.map((o) => `${o.label} 약 +${Math.max(0.1, o.need).toFixed(1)}%`).join(', ')}</b> → 전략 ${x.k}개가 다시 살 수 있음 <small class="muted">${x.l.map((o) => `${o.label} ${o.n}일 평균선`).join(' · ')}</small></li>`).join('');
    const t = all ? ['지금 할 일은 현금 유지입니다', `${g.name} ${g.all}개가 모두 시장이 강할 때만 사는 전략이라 쉬고 있습니다. 고장이 아닙니다.`]
      : off > 0 ? ['오늘은 살 종목이 없습니다', `${g.name} ${g.all}개 중 ${off}개는 시장이 약해 쉬고, ${g.all - off}개는 조건에 맞는 종목이 없습니다.`]
        : ['오늘은 살 종목이 없습니다', `${g.name} ${g.all}개의 매수 조건에 맞는 종목이 없습니다. 기다리는 것도 전략의 일부입니다.`];
    const near = g.gates[0], hd = near ? `${near.l.map((o) => `${o.label} +${Math.max(0.1, o.need).toFixed(1)}%`).join(', ')}면 ${near.k}개 다시 켜짐` : '';
    const box = (b) => (fold ? `<details class="waitbox fold" ${A.foldAttr('wait')}><summary><b>${t[0]}</b>${hd ? `<small class="muted">${hd}</small>` : ''}</summary>${b}</details>` : `<div class="waitbox"><b>${t[0]}</b>${b}</div>`);
    return box(`<p>${t[1]}</p>${li ? `<p>다시 켜지려면 지수가 이만큼 올라야 합니다.</p><ul>${li}</ul><small class="muted">평균선도 날마다 움직여 숫자는 대략입니다. 조건이 맞아도 종목이 나와야 매수 후보가 됩니다.</small>` : ''}`);
  };
  /* 자금 자동 배분: 요약 줄과 설정 창(계산은 core.js allocOf) */
  const won0 = (v) => `${fmtNum(Math.round(v), 0)}원`;
  const allocBar = (al) => `<div class="allocbox"><button type="button" class="btn sm" data-act="allocOpen">바꾸기</button>
    <div class="allocn"><span>한 종목에 <b>${won0(al.per)}</b></span><span>빈 칸 <b>${al.free}</b>/${al.slots}</span><span>${al.pct < 100 ? '더 살 돈' : '현금'} <b>${won0(al.cash)}</b></span>${al.pct < 100 ? `<span>남겨 둘 현금 <b>${won0(al.keep)}</b></span>` : ''}</div>
    ${al.full ? `<p class="hint keep">주식이 정한 비중(${al.pct}%)을 채워 새로 사지 않습니다. 가진 주식을 팔라는 뜻은 아닙니다.</p>${al.loss && al.value * SM.allocDd(al.slots) * 0.013 > al.loss * 1.1 ? `<p class="hint warn keep">지금 가진 주식은 같은 하락에 약 ${won0(al.value * SM.allocDd(al.slots) * 0.013)}을 잃을 수 있어 정한 손실을 넘습니다.</p>` : ''}` : ''}
    ${al.over > 0 ? `<p class="hint warn keep">보유 주식이 총 자산보다 ${won0(al.over)} 많습니다. ‘바꾸기’에서 총액을 다시 맞추세요.</p>` : ''}${al.big.length ? `<p class="hint warn keep">한 칸의 두 배가 넘는 종목: ${al.big.slice(0, 3).map(esc).join(', ')}${al.big.length > 3 ? ' 외' : ''}. 한 종목에 몰려 있으면 손실도 커집니다.</p>` : ''}</div>`;
  const allocPrev = (total, slots, loss) => { const sh = SM.allocShare(total, loss || 0, slots), v = Math.floor(sh.stock / slots); if (total > 0 && loss > 0 && sh.pct < 5) return '견딜 수 있는 손실이 너무 작습니다. 금액을 늘리거나 칸을 비워 두세요.';
    const pre = total > 0 && loss > 0 ? `<span class="allocs"><b>주식 ${won0(sh.stock)}</b> + 현금 ${won0(sh.keep)} <small class="muted">주식 ${sh.pct}%</small></span><i class="allocm"><i style="width:${sh.pct}%"></i></i><small class="muted">과거 최대 하락 ${Math.round(sh.dd)}%보다 더 나쁜 ${Math.round(sh.bad * 100)}% 하락에도 약 ${won0(sh.stock * sh.bad)} 손실</small><br>` : ''; return pre + (total > 0 ? `한 종목에 <b>${won0(v)}</b>씩 최대 ${slots}종목. 1주가 ${won0(v)}보다 비싼 종목은 후보에서 빠집니다.` : '금액을 넣으면 한 종목에 살 금액이 나옵니다.'); };
  A.handlers.allocOpen = () => {
    const S = A.getState(), al = SM.allocOf(S), sl = al ? al.slots : 20;
    A.openModal(`<h3>자금 자동 배분</h3><p class="hint keep">주식 계좌에 있는 <b>주식과 현금을 더한 금액</b>을 넣으세요. 앞으로 생기는 손익은 자동으로 더해집니다. 입금하거나 출금했을 때만 다시 맞추면 됩니다.</p>
      <label>총 투자금(주식 + 현금)<input class="inp" type="number" min="0" step="100000" inputmode="numeric" name="total" data-input="allocIn" value="${al ? Math.round(al.equity) : ''}" placeholder="예: 10000000"></label>
      <label>몇 종목으로 나눌까요<select class="inp" name="slots" data-change="allocIn">${[10, 15, 20, 30].concat([10, 15, 20, 30].includes(sl) ? [] : [sl]).sort((x, y) => x - y).map((n) => `<option value="${n}" ${n === sl ? 'selected' : ''}>${n}종목${n === 20 ? ' (추천)' : ''}</option>`).join('')}</select></label>
      <label>얼마까지 줄어도 견딜 수 있나요 <small class="muted">선택 · 비우면 전부 주식에 씀</small><input class="inp" type="number" min="0" step="100000" inputmode="numeric" name="loss" data-input="allocIn" value="${al && al.loss ? al.loss : ''}" placeholder="예: 2000000"></label>
      <div class="allocpv" id="allocPv">${allocPrev(al ? al.equity : 0, sl, al ? al.loss : 0)}</div>
      <p class="hint keep">핵심 전략 3개를 과거 9년으로 시험한 최대 하락은 평균 10종목 −42%, 20종목 −40%, 30종목 −37%였습니다. 실제로는 더 크게 떨어질 수 있어 정한 손실을 보장하지 않습니다. 현금을 남기면 수익도 그만큼 줄어듭니다.</p>
      <div class="btns"><button type="submit" class="btn primary">저장</button>${al ? '<button type="button" class="btn" data-act="allocOff">배분 끄기</button>' : ''}<button type="button" class="btn" data-act="closeModal">취소</button></div>`, (fd) => {
      const r = SM.allocSet(A.getState(), SM.num(fd.get('total'), 0), Number(fd.get('slots')), '', SM.num(fd.get('loss'), 0)); if (r.err) return toast(r.err, true);
      A.save(); A.closeModal(); A.fillTodo(false); toast('자금 자동 배분을 저장했습니다');
    });
  };
  const allocIn = (el) => { if (!el || (el.dataset.input !== 'allocIn' && el.dataset.change !== 'allocIn')) return; const f = document.getElementById('mform'), p = document.getElementById('allocPv'); if (f && p) p.innerHTML = allocPrev(SM.num(f.elements.total.value, 0), Number(f.elements.slots.value), SM.num(f.elements.loss.value, 0)); };
  A.inputHandlers.allocIn = allocIn; A.changeHandlers.allocIn = allocIn;
  A.handlers.allocOff = () => { A.getState().settings.alloc = null; A.save(); A.closeModal(); A.fillTodo(false); toast('자금 자동 배분을 껐습니다. 수량은 전략 설정대로 계산합니다'); };
  /* 매도 기준 없는 보유 종목 알림(홈·추천) */
  A.noExitHtml = () => { const L = SM.noExitStocks(A.getState()); return L.length ? `<button type="button" class="nxrow" data-act="nxOpen"><span><b>매도 기준이 없는 보유 ${L.length}종목</b><small>${L.slice(0, 3).map((x) => esc(x.name)).join(', ')}${L.length > 3 ? ' 외' : ''} · 팔 때가 돼도 알려 드리지 못합니다</small></span><em>정하기 ›</em></button>` : ''; };
  /* ---------- 보유 종목마다 ‘언제 파는지’: 연결한 전략의 매도 조건을 최신 종가로 확인(목록·매도 창에서 같이 씀) ---------- */
  const plans = new Map(); let planRun = 0;
  const planKey = (st) => [st.id, SM.data.closedDay ? SM.data.closedDay() : '', (st.strats || []).map((q) => q.id + (q.cfg ? SM.cfgVer(q.cfg) : '')).join(), st.lots.map((l) => l.id + SM.lotRem(st, l) + l.price + l.date + ((SM.lotMain(l) || {}).id || '')).join()].join('|');
  A.planOf = async (st) => {
    const key = planKey(st), h = plans.get(st.id); if (h && h.key === key) return h; let best = null, tried = false, sid = '';
    const qs = (st.strats || []).filter((q) => q.cfg && SM.exprLeaves(SM.exprOf(q.cfg.exits)).length);
    if (qs.length) { let ds = null; try { await A.btMarketLoad(); } catch (e) { /* 지수 없음 */ } try { ds = await A.stockDataset(st); } catch (e) { ds = null; }
      for (const q of qs) { const lots = A.stratLotsAll(st, q); if (!lots.length || !ds || !ds.data) continue; let p = null; try { p = SM.exitPlan(SM.exitSignalsAt(ds.data, q.cfg, lots)); } catch (e) { p = null; } tried = true; if (p && (!best || p.k === 'sell' && best.k !== 'sell' || p.k === 'near' && best.k === 'hold')) { best = p; sid = q.id; } }
      if (best) best = Object.assign({ asOf: ds.data.d[ds.data.d.length - 1], sname: ((qs.find((q) => q.id === sid) || {}).name || '').replace(/ : .*$/, '') }, best); }
    const r = Object.assign({ key }, best || (qs.length ? { k: 'na', t: tried ? '매도 신호 없음' : '시세 자료가 없어 확인 못 함' } : { k: 'none', t: st.noExitOk ? '매도 알림 끔' : '매도 기준 없음' })); plans.set(st.id, r); return r;
  };
  A.planLine = (st) => { const h = plans.get(st.id), ok = h && h.key === planKey(st), none = !(st.strats || []).some((q) => q.cfg); return `<small class="hplan ${ok ? h.k : none ? 'none' : 'wait'}" data-plan="${esc(st.id)}">${ok ? esc(h.t) : none ? (st.noExitOk ? '매도 알림 끔' : '매도 기준 없음') : '매도 기준 확인 중…'}</small>`; };
  A.planKick = async (list) => { const my = ++planRun; for (const st of list) { if (my !== planRun) return; const r = await A.planOf(st); document.querySelectorAll(`[data-plan="${st.id}"]`).forEach((el) => { el.className = 'hplan ' + r.k; el.textContent = r.t; }); await new Promise((z) => setTimeout(z, 0)); } };
  // 팔기 전 확인: 매도 신호가 났는지, 안 났으면 일찍 파는 것임을 알림(막지는 않음)
  A.sellCheckFill = async (st) => {
    const el0 = document.getElementById('sCheck'); if (!el0) return; const r = await A.planOf(st), el = document.getElementById('sCheck'); if (!el || !A.sell || A.sell.stockId !== st.id) return;
    const M = { sell: ['ok', `<b>${esc(r.t)}</b><span>전략 규칙대로 파는 것입니다.</span>`], none: ['', `<b>${esc(r.t)}</b><span>연결된 전략이 없어 팔 때인지 알려 드릴 수 없습니다.</span>`], na: ['', `<b>${esc(r.t)}</b>`] };
    const [c, t] = M[r.k] || ['warn', `<b>아직 매도 신호가 없습니다</b><span>${esc(r.t)}</span><span>지금 팔면 규칙보다 일찍 파는 것입니다. 과거 시험(핵심 전략 3개, 2017~2022년)에서 +10%에 일찍 판 쪽은 연 수익이 19.6%에서 14.4%로 줄었습니다.</span>`];
    el.className = 'scheck ' + c; el.hidden = false; el.innerHTML = t; const s = document.getElementById('sReason'); if (s && !s.value) { const v = r.k === 'sell' ? (/손절/.test(r.why) ? '손절' : /기간/.test(r.why) ? '보유기간 만료' : /목표|익절/.test(r.why) ? '목표 도달' : '전략 매도 신호') : r.k === 'hold' || r.k === 'near' ? '직접 판단' : ''; if (v) s.value = v; }
  };
  A.handlers.nxOpen = () => {
    const L = SM.noExitStocks(A.getState()); if (!L.length) return A.closeModal();
    A.openModal(`<h3>매도 기준 정하기</h3><p class="hint keep">살 때 따른 전략을 연결하면 그 전략의 매도 조건으로 날마다 확인합니다. 오래 들고 갈 종목은 ‘알림 끄기’를 누르세요.</p>
      <div class="nxlist">${L.map((x) => `<div class="nxitem"><span><b>${esc(x.name)}</b><small class="muted">${fmtNum(x.qty, 0)}주</small></span><button type="button" class="btn sm primary" data-act="nxLink" data-id="${esc(x.id)}">전략 연결</button><button type="button" class="btn sm" data-act="nxOff" data-id="${esc(x.id)}">알림 끄기</button></div>`).join('')}</div>
      <div class="btns"><button type="button" class="btn" data-act="closeModal">닫기</button></div>`);
  };
  A.handlers.nxLink = (el) => { const st = A.getState().stocks.find((x) => x.id === el.dataset.id); if (st) attachOpen(st, true); };
  A.handlers.nxOff = (el) => { const st = A.getState().stocks.find((x) => x.id === el.dataset.id); if (!st) return; st.noExitOk = true; A.save(); A.render(); toast(`${st.name}: 매도 기준 알림을 껐습니다. 전략을 연결하면 다시 매도 신호를 확인합니다`); A.handlers.nxOpen(); };
  /* ---------- 자료 현황 한 줄: 시세·수급이 며칠 것까지 들어왔는지(누르면 자료별로 펼침) ---------- */
  const dsOf = () => { const univ = new Map(); for (const w of repo.list) { const c = repo.cache[w.code]; if (c && c.data) univ.set(w.code, c.data); } const st = (A.collect && A.collect.status) || {}, at = st.fullAt || st.updatedAt || ''; return { univ, at, upd: st.updatedAt || '', s: SM.dataStatus(univ, SM.data.closedDay(), at) }; };
  A.dataStatus = dsOf;
  const kstOf = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? new Date(t + 9 * 3600000).toISOString() : ''; }, md = (d) => (d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : '-');
  const flowStratN = () => { const my = A.myStrats(), mine = A.candScope() === 'mine' && my.ids.size; return strategies().filter((q) => okStrat(q) && (mine ? my.ids.has(q.id) : !isHidden(q)) && SM.needsFlow(q.cfg)).length; };
  let dsOpen = false;
  /* 자료 검산(data/verify.json): 이상이 있는 종목은 새 매수 신호에서 빠져 있음. 저녁 수집 전에 시세 서버가 준 오늘 종가가 예전 방식(통합)이면 따로 알림 */
  const HOLD_TXT = { rng: '값 오류', lim: '제한폭 초과', adj: '기준가 조정', gap: '빠진 날', halt: '거래정지', adm: '관리종목' };
  const chkRow = (row, px) => {
    const k = SM.check; let h = ''; if (k && k.date) {
      const H = Object.values(k.hold || {}), t = H.length ? `${H.length}종목 매수 신호 제외` : '이상 없음';
      h = row('자료 검산', t, k.date >= px, `${k.n}종목 · ${md(k.date)} 기준`) + (H.length || (k.late || []).length ? `<p class="dsnote chkn">${H.slice(0, 12).map((x) => `${esc(x.n)}(${HOLD_TXT[x.k] || '이상'})`).join(' · ')}${H.length > 12 ? ` 외 ${H.length - 12}` : ''}${(k.late || []).length ? `${H.length ? '<br>' : ''}날짜가 뒤처진 종목: ${k.late.slice(0, 6).map((x) => `${esc(x[1])} ${md(x[2])}`).join(' · ')}${k.late.length > 6 ? ` 외 ${k.late.length - 6}` : ''}` : ''}</p>` : '');
    }
    if (SM.data.barsBasis === 'all' && SM.data.stats.bars && k && px > k.date) h += '<p class="dsnote chkn">오늘 종가는 장 마감 뒤 거래까지 섞인 임시 값입니다. 저녁 수집 뒤 정규장 종가로 바뀝니다(설정 › 자료에서 Worker 코드를 새로 붙여 넣으면 바로 정규장 종가).</p>';
    return h;
  };
  A.dataStatHtml = () => {
    const { univ, at, upd, s } = dsOf(); if (s.state === 'none') return '';
    const today = kstOf(new Date().toISOString()).slice(0, 10), tried = s.px === today && Date.parse(at) >= Date.parse(today + 'T20:40:00+09:00'), when = s.px === today ? (tried ? '아직 안 올라옴' : '밤 9시쯤 들어옴') : '못 받음', nF = s.state === 'flow' ? flowStratN() : 0;
    const head = s.state === 'ok' ? '자료 완료' : s.state === 'flow' ? '수급 대기' : '새 종가 전', ok = (b) => (b ? '<i class="y">✓</i>' : '<i class="n">…</i>');
    const note = s.state === 'flow' ? `${md(s.px)} 외국인·기관 수급은 ${s.px !== today ? '받지 못했습니다' : tried ? '아직 올라오지 않았습니다' : '밤 9시쯤 들어옵니다'}. ${nF ? `수급을 쓰는 전략 ${nF}개는 그 뒤에 판단하세요(지금은 신호가 빠지거나 바뀔 수 있음). ` : ''}시세만 쓰는 전략은 지금 봐도 됩니다.` : s.state === 'old' ? '가장 최근 거래일의 종가가 아직 없습니다. 새 자료 읽기를 눌러 보세요.' : `${md(s.px)} 종가와 수급이 모두 들어와 신호가 더 바뀌지 않습니다.`;
    const live = A.live && A.live.at ? kstOf(A.live.at) : '', mk = SM.market.KOSPI, mD = mk && mk.d && mk.d[mk.d.length - 1], cD = cAll.cand && cAll.cand.date, fix = SM.paSettled(univ, at), row = (n, v, good, sub) => `<div class="dsrow">${ok(good)}<span>${n}</span><b>${v}</b><small class="muted">${sub || ''}</small></div>`;
    return `<details class="dstat ${s.state}" ${dsOpen ? 'open' : ''}><summary data-act="dsToggle"><b>${head}</b><span>시세·차트 ${md(s.px)} ${ok(s.state !== 'old')}</span><span>수급 ${s.flow ? md(s.flow) : '없음'} ${ok(s.flow && s.flow >= s.px && s.state !== 'old')}</span></summary>
      <p class="dsnote">${note}</p>
      ${row('현재가', live.slice(0, 10) === today ? `오늘 ${live.slice(11, 16)}` : `${md(s.px)} 종가`, true, live.slice(0, 10) === today ? '실시간 조회' : '장중에는 자동으로 바뀜')}
      ${row('시세·차트', md(s.px), s.state !== 'old', s.late ? `${s.late}종목은 이전 날짜까지` : `${s.n}종목`)}
      ${row('외국인·기관 수급', s.flow ? md(s.flow) : '없음', s.flow >= s.px, s.flow >= s.px ? '' : when)}
      ${mD ? row('코스피·코스닥 지수', md(mD), mD >= s.px, '') : ''}
      ${cD ? row('넓은 종목 후보', md(cD), cD >= s.px, cD < s.px ? '저녁 수집 뒤 계산' : '') : ''}
      ${chkRow(row, s.px)}
      ${row('가상 계좌·텔레그램 확정', fix ? md(fix) : '-', fix >= s.px, fix < s.px ? '수급까지 들어온 뒤 확정' : '')}
      ${row('공시·뉴스·실적', upd ? `${md(kstOf(upd))} ${kstOf(upd).slice(11, 16)}` : '-', !!upd, '마지막 수집')}
      <div class="btns"><button type="button" class="btn sm" data-act="dsReload" ${todo.busy ? 'disabled' : ''}>새 자료 읽기</button></div></details>`;
  };
  A.handlers.dsToggle = (el, ev) => { if (ev && ev.preventDefault) ev.preventDefault(); dsOpen = !dsOpen; document.querySelectorAll('details.dstat').forEach((d) => { d.open = dsOpen; }); };
  A.handlers.dsReload = async () => { /* 앱을 켜 둔 채 저녁 수집이 끝난 경우: 저장해 둔 표를 버리고 다시 읽어 신호까지 새로 계산 */
    if (todo.busy) return; toast('새 자료를 읽는 중…'); SM.data.clear(); repo.cache = {}; repo.initP = null; A.btMarketLoad.p = null; A.btEarnLoad.p = null;
    if (A.collectInit) await A.collectInit(true); await A.btRepoInit(true); await A.btMarketLoad(); await A.fillTodo(true);
    const s = dsOf().s; toast(s.px ? `시세 ${md(s.px)} · 수급 ${s.flow ? md(s.flow) : '없음'}까지 읽었습니다` : '자료를 읽지 못했습니다', !s.px);
  };
  /* 매수 후보의 전략 표시: 물타기(내릴수록 크게 사고 손절 없음)는 빨간 !, 수급이 아직 안 들어온 날의 수급 전략은 ‘수급 대기’ */
  const RISK_TXT = '내릴수록 금액을 늘려 사는데 손절이 없는 전략입니다.\n\n· 자주 조금 벌다가 한 번에 크게 잃을 수 있습니다.\n· 거의 모든 종목에 신호가 나서, 후보로 떴다고 좋은 종목을 골라낸 것은 아닙니다.\n· 사기 전에 더 살 돈과 어디서 포기할지를 먼저 정하세요.';
  const cfgOf = (id) => { const sv = strategies().find((x) => x.id === id); return sv && sv.cfg; };
  const stratRisk = (ids) => [].concat(ids || []).some((id) => SM.riskyAvgDown(cfgOf(id)));
  /* 1단계(시장이 강할 때만)는 쉬고 시장 조건이 없는 추가 규칙만 열려 있는 전략 */
  const deepOf = (id) => { const c = cfgOf(id), g = c && SM.marketGate ? SM.marketGate(c) : null; return g && g.part ? c : null; };
  const deepMark = (ids) => { const c = [].concat(ids || []).map(deepOf).find(Boolean); if (!c) return '';
    const q0 = num(c.qty, 0), q1 = Math.max(0, ...(c.rules || []).map((x) => num(x.qty, 0))), x = q0 > 0 && q1 > q0 ? Math.round(q1 / q0 * 10) / 10 : 0, stop = SM.exprLeaves(SM.exprOf(c.exits)).some((e) => ['sl', 'trail', 'atrStop', 'atrTrail'].includes(e.type) || (e.type === 'avgPct' && e.dir === 'down'));
    const t = `하락장 매수: 이 전략의 1단계는 코스피가 강할 때만 사서 지금 쉬고 있습니다. 더 크게 빠진 종목을 사는 2단계에는 시장 조건이 없어 이 후보가 나왔습니다.\n\n${x ? `· 1회 금액이 1단계의 ${x}배입니다.\n` : ''}${stop ? '' : '· 손절 규칙이 없습니다. 더 빠지면 오래 묶일 수 있습니다.\n'}· 과거 하락장 성적은 몇 번의 급락에 몰려 있어 건수만큼 믿을 수 없습니다.`;
    return `<button type="button" class="chip warnc deepc" data-act="qm" aria-label="하락장 매수: 이유 보기" data-t="${esc(t)}">하락장 매수</button>`; };
  const riskMark = (ids) => deepMark(ids) + (stratRisk(ids) ? `<button type="button" class="qm warn rmark" data-act="qm" aria-label="위험한 전략: 이유 보기" data-t="${esc(RISK_TXT)}">!</button>` : '');
  let flowWait = false; /* todoHtml·후보 카드를 그리기 직전에 갱신 */
  const waitMark = (ids) => (flowWait && [].concat(ids || []).some((id) => { const c = cfgOf(id); return c && SM.needsFlow(c); }) ? '<span class="chip warnc">수급 대기</span>' : '') + (A.edgeMark ? A.edgeMark(ids) : ''); /* 뒤에 시장 대비 등급(ui-edge.js) */
  A.applyBadge = () => paintBadge(A.badgeN || 0, A.badgeB || 0); A.setBadge = (n, b) => paintBadge(n, b || 0);
  const paintBadge = (n, b) => { A.badgeN = n; A.badgeB = b || 0; document.querySelectorAll('[data-act=nav][data-v=home]').forEach((el) => { if (n > 0) el.setAttribute('data-badge', String(n)); else el.removeAttribute('data-badge'); if (b > 0) el.setAttribute('data-badge2', String(b)); else el.removeAttribute('data-badge2'); }); try { const t = document.title.replace(/^\(.*?\) /, ''); document.title = n + (b || 0) > 0 ? `(매도 ${n}·매수 ${b || 0}) ${t}` : t; } catch (e) { /* 제목은 선택 */ } };
  // 후보 줄의 바로 가기 버튼: 매수 후보는 ‘+ 보유 매수’(기록 창)·‘+ 관심’, 매도 후보는 내 보유면 ‘내 보유 매도 기록’, 아니면 ‘+ 관심’. 누르면 곧바로 기록되지 않고 확인 창을 거침
  // 전략 한 줄 요약: 언제 사고(조건) 어떻게 파는지(종료 조건). 길면 줄임, 전체는 마우스를 올리면(title) 보임
  const stratBrief = (sid, only) => { const sv = strategies().find((x) => x.id === sid); if (!sv || !sv.cfg) return ''; let t; try { t = cfgTexts(sv.cfg); } catch (e) { return ''; } const cut = (v, n) => (String(v).length > n ? String(v).slice(0, n) + '…' : String(v)); return { short: only === 'exit' ? `판다: ${cut(t.exits, 80)}` : `산다: ${cut(t.entries, 70)} · 판다: ${cut(t.exits, 70)}`, full: `산다: ${t.entries}\n판다: ${t.exits}` }; };
  // 매수 후보를 이미 샀는지: 신호 날짜(그 종가 기준일) 이후에 같은 종목을 산 수량과 지금 보유 수량
  A.buyDone = (code, qty, asOf) => {
    code = String(code || '').trim().toUpperCase(); const q = Number(qty) || 0; if (!code || !asOf) return { state: 'none', bought: 0, hold: 0 };
    let bought = 0, hold = 0; for (const st of A.getState().stocks) { if (st.market !== 'KR' || st.watch || String(st.code || '').trim().toUpperCase() !== code) continue; for (const l of st.lots || []) { if (l.date >= asOf && (!l.sig || !l.sig.date || l.sig.date >= asOf)) bought += l.qty; hold += SM.lotRem(st, l); } }
    return { state: bought <= 0 ? 'none' : (q > 0 && bought >= q ? 'done' : 'part'), bought, hold, qty: q };
  };
  A.buyDoneChip = (bd) => bd.state === 'done' ? `<span class="chip done" title="신호가 난 날 이후에 이미 후보 수량 이상 샀습니다">✓ 매수함 · 보유 ${fmtNum(bd.hold, 0)}주</span>` : bd.state === 'part' ? `<span class="chip partial" title="신호가 난 날 이후에 후보 수량 일부를 샀습니다">일부 매수 ${fmtNum(bd.bought, 0)}/${fmtNum(bd.qty, 0)}주 · 보유 ${fmtNum(bd.hold, 0)}주</span>` : '';
  // 후보 중 아직 못 산 것(전량 매수한 후보는 제외)만 센 개수
  A.buysLeft = (res) => { const bs = (res && res.sheet && res.sheet.buys) || []; return bs.filter((b) => A.buyDone(b.code, b.qty, res.date).state !== 'done').length; };
  /* 다음 장: 자료 기준일과 ‘장이 끝난 마지막 날’ 가운데 늦은 날의 다음 거래일 */
  const baseDay = (date) => { const c = SM.data.closedDay ? SM.data.closedDay() : ''; return c > String(date || '') ? c : String(date || '') || todayStr(); };
  A.nextOpenTxt = () => { const n = SM.nextOpen(baseDay()), d = SM.daysBetween(todayStr(), n); return (d === 0 ? '오늘' : d === 1 ? '내일' : SM.mdw(n)) + ' 시가'; };
  A.holidayHtml = () => { const t = SM.holidayNote(baseDay()); return t ? `<p class="holi">🗓 ${esc(t)}</p>` : ''; };
  const rowBtns = (kind, o) => {
    const a = (act, label, extra) => `<button type="button" class="btn sm ${extra || ''}" data-act="${act}" data-code="${esc(o.code || '')}" data-name="${esc(o.name || '')}" data-sid="${esc(o.sid || '')}" data-qty="${esc(o.qty || '')}" data-px="${esc(o.px || '')}" data-id="${esc(o.id || '')}"${o.sids && o.sids.length > 1 ? ` data-sids="${esc(o.sids.join(','))}"` : ''}>${label}</button>`;
    const both = (() => { const r = todo.res; if (!r) return ''; if (kind === 'buy') { const st = ownFind({ code: o.code }); return st && (r.sells || []).some((x) => x.id === st.id) ? '<div class="s4 warns"><span class="chip down">이 종목에 매도 신호도 있음 — 어느 쪽을 따를지 직접 고르세요</span></div>' : ''; } const st = ownFind({ id: o.id }), code = st ? String(st.code || '').trim() : ''; return code && ((r.sheet && r.sheet.buys) || []).some((b) => b.code === code) ? '<div class="s4 warns"><span class="chip up">이 종목에 매수(추가) 신호도 있음 — 어느 쪽을 따를지 직접 고르세요</span></div>' : ''; })();
    const pre = (o.noOwn ? '' : ownInfo(o.id ? { id: o.id } : { code: o.code })) + both + warnChips(o);
    const sids = [...new Set((o.sids && o.sids.length ? o.sids : [o.sid]).filter(Boolean))], chk = ''; // 전략 고르기는 매수 창(주 전략 1개 + 참고 전략)에서
    const br = stratBrief(sids[0] || o.sid, kind === 'buy' ? '' : 'exit'), lim = Number(A.getState().settings.todoLimit) || 0, px = Number(o.px) || 0;
    const tog = '<button type="button" class="pxtog" data-act="pxTog" aria-label="예상가 자세히 보기/접기" title="자세히 보기/접기">▾</button>';
    const info = px ? (kind === 'buy' ? `<div class="s4 pxinfo" ${br ? `title="${esc(br.full)}"` : ''}><b>예상 매수가</b> ≈ ${A.nextOpenTxt()}${lim ? ` · 지정가 ≤ <b>${fmtNum(Math.round(px * (1 + lim / 100)), 0)}</b>원` : ''}${sids.length > 1 ? ` · <span class="chip">전략 ${sids.length}개 신호</span>` : ''} ${tog}<div class="pxmore"><small class="muted">종가 ${fmtNum(px, 0)}원 기준${lim ? ` · 지정가 참고 = 종가 +${lim}%` : ''}</small>${br ? `<br><small class="muted">${esc(br.short)}${sids.length > 1 ? ` 외 전략 ${sids.length - 1}개` : ''}</small>` : ''}</div></div>` : `<div class="s4 pxinfo" ${br ? `title="${esc(br.full)}"` : ''}><b>예상 매도가</b> ≈ ${A.nextOpenTxt()} ${tog}<div class="pxmore"><small class="muted">종가 ${fmtNum(px, 0)}원 기준</small>${br ? `<br><small class="muted">${esc(br.short)}</small>` : ''}</div></div>`) : (br ? `<div class="s4 pxinfo" title="${esc(br.full)}"><small class="muted">${esc(br.short)}</small></div>` : '');
    if (kind === 'buy') return `${pre}${info}${chk}<div class="s4 rowacts">${o.lock ? '<button type="button" class="btn sm primary buylock" disabled title="점수 계산이 끝나면 눌러집니다. 계산 전에는 순서가 바뀔 수 있어 잘못된 종목을 살 수 있습니다">⏳ 점수 계산 중…</button>' : a('rowBuy', '+ 보유 매수', 'primary')}${a('rowWatch', '+ 관심')}</div>`;
    return `${pre}${info}<div class="s4 rowacts">${o.id ? a('rowSell', '내 보유 매도 기록', 'primary') : ''}${a('rowWatch', '+ 관심')}</div>`;
  };
  function trendLeaf() { return Object.assign(newCond('trendOk'), { n: 60, k: 5, reb: 'low', m: 20, pct: 5 }); }
  const withTrend = (x) => { // 조건 묶음(entries 또는 매수 규칙)에 trendOk를 AND로 붙임. 최상위가 OR이면 묶음마다
    const e = SM.exprOf(x); if (!e) return; if (SM.exprLeaves(e).some((c) => c.type === 'trendOk')) return;
    let ne; if (e.op === 'OR') ne = { op: 'OR', items: (e.items || []).map((it) => (it.items && it.op === 'AND' ? Object.assign({}, it, { items: it.items.concat([trendLeaf()]) }) : { op: 'AND', items: [it, trendLeaf()] })) };
    else ne = { op: 'AND', items: (e.items || []).concat([trendLeaf()]) };
    x.expr = ne; x.conds = SM.exprLeaves(ne); x.mode = ne.op;
  };
  A.addTrendOk = (cfg) => { // 한 번만(사용자가 나중에 지우면 다시 넣지 않음)
    if (!cfg || cfg.trendMig) return false; if (!cfg.entries) cfg.entries = { mode: 'AND', conds: [] };
    withTrend(cfg.entries); (cfg.rules || []).forEach(withTrend); cfg.trendMig = 1; return true;
  };

  /* ---------- 화면 조각 ---------- */
  /* ---------- 조건 UI: 선택한 조건은 한 줄 요약으로 모아 보이고, 눌러서 펼쳐 값을 고침 · 추가는 아래에서 올라오는 선택창 ---------- */
  const COND_SHORT = { rs: '상대강도 (지수 대비)', rsLine: '상대강도 선 (추세·신고가)', atrStop: '변동성(ATR) 손절', atrTrail: '변동성(ATR) 트레일링', atrTarget: '변동성(ATR) 목표', tpPart: '분할 익절', hsFree: '헤드앤숄더 천장형 아님', vol: '거래량 N주 이상', volChange: '거래량 증가·감소 (전일 대비)', volMa: '거래량 이동평균 비교 (넘음·낮음)', dropVol: '하락 + 거래량 급증 (손절 신호)', volPrev: '거래량이 전일보다 높음', volDry: '거래량이 마름 (평소보다 적음)', opGrow: '영업이익 증가율 (전년 대비)', flowPct: '수급 강도 (거래량 대비 %)', volRatio: '거래량이 평균 대비 급증', maCross: '이동평균 교차 (골든·데드)', maState: '단기·장기선 위치', maSlope: '이동평균선 방향 (상승·하락 중)', priceMa: '종가와 이동평균선 위치', bb: '볼린저밴드 터치', rsi: 'RSI', macd: 'MACD 시그널 교차', breakout: '신고가·신저가', change: '전일 대비 등락률', flow: '수급 (외국인·기관·개인)', flowSum: '수급 누적 순매수 (N일 합)', riseLast: '상승 시 추가 매수 (불타기)', maGap: '이동평균 이격도', maAlign: '이동평균 정배열·역배열', retN: 'N일 전 대비 등락률', streakDays: 'N일 연속 상승·하락', gapOpen: '갭 상승·하락', volBreak: '변동성 돌파 (K배)', oops: 'Oops 패턴', weekday: '요일', nextDay: '다음 날 청산', nearHigh: 'N일 고점 근처 (고점 대비 X% 이내)', mkt: '시장 지수가 이동평균 위·아래', mktDd: '시장 지수 급락(고점 대비 하락)', fromHigh: '고점 대비 낙폭', fromLow: '저점 대비 반등', candle: '양봉·음봉', stoch: '스토캐스틱', bbWidth: '볼린저 밴드폭', dropLast: '하락 시 추가 매수', tp: '목표수익 도달 (순번별)', sl: '손절 (순번별)', trail: '고점 대비 하락 (순번별)', holdDays: 'N일 보유 후 (순번별)', avgPct: '평단 대비 ±N% (전량)' };
  const WHO_TXT = { frgn: '외국인', inst: '기관', indiv: '개인', both: '외국인·기관 동시', combo: '외국인+기관 합산' };
  function condSummary(c) {
    const dynC = !!(SM.COND_DEFS[c.type] || {}).dyn, base = condSummaryCore(c), w = Math.floor(Number(c.within)), a = Math.floor(Number(c.ago));
    return base + (w > 1 && !dynC ? ` · 최근 ${w}일 이내` : '') + (a > 0 && !dynC ? ` · ${a}일 전 기준` : '');
  }
  function condSummaryCore(c) {
    const n = (v) => esc(String(v == null ? '' : v)), ma = c.ma === 'ema' ? 'EMA' : '', up = c.dir !== 'down';
    switch (c.type) {
      case 'vol': return `거래량 ${n(c.n)}주 이상`;
      case 'volPrev': return Number(c.x) > 1 ? `거래량이 전일의 ${n(c.x)}배 초과` : '거래량이 전일보다 높음';
      case 'volChange': { const k = Math.max(1, Math.floor(Number(c.k) || 1)), base = k === 1 ? '전일' : `${k}일 전`, down = c.dir === 'down'; return c.mode === 'ratio' ? `거래량이 ${base}의 ${n(c.x)}배 ${down ? '이하로 감소' : '이상으로 증가'}` : `거래량이 ${base}보다 ${down ? '감소' : '증가'}`; }
      case 'volMa': return `거래량이 ${n(c.n)}일 거래량 평균${Number(c.x) === 1 ? '' : '의 ' + n(c.x) + '배'}${c.dir === 'below' ? ' 미만' : ' 초과'}`;
      case 'dropVol': return `당일 ${n(c.pct)}% 이상 하락 + 거래량이 ${n(c.n)}일 평균의 ${n(c.x)}배 이상`;
      case 'volRatio': return `거래량이 ${n(c.n)}일 평균의 ${n(c.x)}배 이상`;
      case 'maCross': return `${ma}${n(c.s)}일선이 ${n(c.l)}일선을 ${up ? '위로 (골든크로스)' : '아래로 (데드크로스)'}`;
      case 'maState': return `${ma}${n(c.s)}일선이 ${n(c.l)}일선 ${c.dir === 'below' ? '아래' : '위'}`;
      case 'maSlope': return `${ma}${n(c.n)}일선이 ${n(c.k)}일 전보다 ${up ? '높음 (상승 중)' : '낮음 (하락 중)'}`;
      case 'priceMa': return `종가가 ${ma}${n(c.n)}일선 ${c.dir === 'below' ? '아래' : '위'}`;
      case 'bb': return `볼린저 ${c.band === 'upper' ? '상단' : '하단'} 터치 (${n(c.n)}일·${n(c.k)}배, ${c.basis === 'extreme' ? '장중' : '종가'})`;
      case 'rsi': return `RSI(${n(c.n)}) ${n(c.v)} ${c.op === 'gte' ? '이상' : '이하'}`;
      case 'macd': return `MACD(${n(c.s)},${n(c.l)},${n(c.sig)}) ${up ? '상향 돌파' : '하향 이탈'}`;
      case 'breakout': return `${n(c.n)}일 ${c.dir === 'low' ? '신저가 이탈' : '신고가 돌파'}`;
      case 'change': return `전일 대비 ${n(c.v)}% ${c.op === 'gte' ? '이상' : '이하'}`;
      case 'flow': { const who = WHO_TXT[c.who] || '외국인', dir = c.dir === 'sell' ? '순매도' : '순매수', md = c.mode === 'streak' ? `${n(c.n)}일 연속` : c.mode === 'sum' ? `최근 ${n(c.n)}일 합 ${n(c.v)} 이상` : c.mode === 'ratio' ? `당일 거래량의 ${n(c.v)}% 이상` : `당일 ${n(c.v)} 이상`; return `${who} ${dir} · ${md}`; }
      case 'volDry': return `최근 ${n(c.s)}일 평균 거래량이 ${n(c.l)}일 평균의 ${n(c.x)}배 이하 (거래량 마름)`;
      case 'opGrow': return `최근 공시된 분기 영업이익이 흑자이고 전년보다 ${n(c.v)}% 이상 증가`;
      case 'flowPct': return `${c.who === 'both' ? '외국인·기관 각각' : (WHO_TXT[c.who] || '외국인')} 최근 ${n(c.n)}일 누적 ${c.dir === 'sell' ? '순매도' : '순매수'}가 거래량의 ${n(c.v)}% 이상`;
      case 'flowSum': { const who = c.who === 'both' ? '외국인·기관 각각' : (WHO_TXT[c.who] || '외국인'), dir = c.dir === 'sell' ? '순매도' : '순매수'; return `${who} 최근 ${n(c.n)}일 누적 ${dir} ${n(c.v)} 이상${c.who === 'both' ? ' (누적 동시)' : ''}`; }
      case 'dropLast': return `${c.basis === 'avg' ? '전체 평단' : c.basis === 'low' ? '가장 낮은 매수가' : '직전 매수가'} 대비 ${n(c.pct)}% 하락 시 추가 매수`;
      case 'tp': return `순번 수익률 +${n(c.pct)}% 도달 시 그 순번 매도`;
      case 'sl': return `순번 손실 -${n(c.pct)}% 도달 시 그 순번 매도`;
      case 'trail': return `고점 대비 ${n(c.pct)}% 하락 시 그 순번 매도`;
      case 'atrStop': return `매수가 − ATR(${n(c.n)})×${n(c.k)} 아래로 내리면 손절 (변동성 손절)`;
      case 'atrTrail': return `보유 중 고점 − ATR(${n(c.n)})×${n(c.k)} 아래로 내리면 매도 (변동성 트레일링)`;
      case 'atrTarget': return `매수가 + ATR(${n(c.n)})×${n(c.k)} 도달 시 매도 (변동성 목표)`;
      case 'tpPart': return `+${n(c.pct)}% 도달 시 ${n(c.part)}%만 먼저 매도 (분할 익절)`;
      case 'rsLine': return `상대강도 선(종목÷${c.idx === 'KOSDAQ' ? '코스닥' : '코스피'})이 ${c.mode === 'high' ? `${n(c.n)}일 신고가` : `${n(c.n)}일 평균 ${c.mode === 'below' ? '아래 (약해지는 중)' : '위 (강해지는 중)'}`}`;
      case 'rs': return `${n(c.n)}일 수익률이 ${c.idx === 'KOSDAQ' ? '코스닥' : '코스피'}보다 ${n(c.v)}%p ${c.op === 'lte' ? '이하 (약함)' : '이상 (강함)'}`;
      case 'holdDays': return `${n(c.n)}일 보유 후 그 순번 매도`;
      case 'riseLast': return `${c.basis === 'avg' ? '전체 평단' : c.basis === 'low' ? '가장 낮은 매수가' : '직전 매수가'} 대비 ${n(c.pct)}% 상승 시 추가 매수`;
      case 'maGap': return `종가가 ${ma}${n(c.n)}일선보다 ${n(c.pct)}% 이상 ${c.dir === 'above' ? '위' : '아래'}`;
      case 'maAlign': return `${ma}${n(c.s)}·${n(c.m)}·${n(c.l)}일선 ${c.dir === 'down' ? '역배열' : '정배열'}`;
      case 'retN': return `${n(c.n)}일 전 대비 종가 ${n(c.v)}% ${c.op === 'gte' ? '이상' : '이하'}`;
      case 'streakDays': return `${n(c.n)}일 연속 ${c.dir === 'up' ? '상승' : '하락'}`;
      case 'gapOpen': return `시가가 전일 종가보다 ${n(c.pct)}% 이상 ${c.dir === 'up' ? '갭 상승' : '갭 하락'}`;
      case 'volBreak': return `변동성 돌파: 시가 + 전일 변동폭 × ${n(c.k)} 돌파 가격에 매수`;
      case 'oops': return 'Oops: 전일 저가보다 낮게 시작 후 전일 저가 회복 시 그 가격에 매수';
      case 'weekday': return `${['', '월', '화', '수', '목', '금'][Number(c.day) || 1]}요일`;
      case 'nextDay': return c.at === 'close' ? '돌파 매수 당일 종가에 청산' : '돌파 매수 다음 날 시가에 청산';
      case 'mkt': return `${c.idx === 'KOSDAQ' ? '코스닥' : '코스피'} 지수가 ${n(c.n)}일 ${c.ma === 'ema' ? '지수이평' : '이평'}선 ${c.dir === 'below' ? '아래 (약세장)' : '위 (상승장)'}`;
      case 'mktDd': return `${c.idx === 'KOSDAQ' ? '코스닥' : '코스피'} 지수가 ${n(c.n)}일 고점 대비 ${n(c.pct)}% 이상 하락`;
      case 'hsFree': return `헤드앤숄더(머리어깨형 천장) 아님 (최근 ${n(c.n)}일)`;
      case 'nearHigh': return `${n(c.n)}일 고점의 ${n(c.pct)}% 이내 (고점 근처)`;
      case 'fromHigh': return `${n(c.n)}일 고점 대비 ${n(c.pct)}% 이상 하락`;
      case 'fromLow': return `${n(c.n)}일 저점 대비 ${n(c.pct)}% 이상 반등`;
      case 'trendOk': return `하락 추세가 아님(${n(c.n)}일선이 ${n(c.k)}일 전보다 낮고 종가가 그 아래면 ${c.reb === 'turn' ? '5일선이 오르고 종가가 5일선 위일 때' : c.reb === 'low' ? `${n(c.m)}일 저점 대비 ${n(c.pct)}% 반등한 양봉일 때` : `종가가 ${n(c.m)}일선 위로 회복할 때`}만)`;
      case 'candle': return `${c.dir === 'down' ? '음봉' : '양봉'} (몸통 ${n(c.pct)}% 이상)`;
      case 'stoch': return `스토캐스틱 %K(${n(c.n)}) ${n(c.v)} ${c.op === 'gte' ? '이상' : '이하'}`;
      case 'bbWidth': return `볼린저 밴드폭(${n(c.n)}일·${n(c.k)}배) ${n(c.v)}% ${c.op === 'gte' ? '이상 (확대)' : '이하 (수축)'}`;
      case 'avgPct': return `평단 대비 ${c.dir === 'down' ? '-' : '+'}${n(c.pct)}% 도달 시 전량 매도`;
      default: return esc((SM.COND_DEFS[c.type] || {}).label || c.type);
    }
  }
  /* ---------- 조건식 빌더: 문장처럼 이어 붙임. 한 층에서는 AND/OR 하나, 섞으려면 괄호(묶기) ---------- */
  const isLeaf = (n) => !!(n && n.type);
  const isDynC = (c) => !!(SM.COND_DEFS[c.type] && SM.COND_DEFS[c.type].dyn);
  const hiddenInTree = (g, it) => g === 'exits' && isLeaf(it) && isDynC(it); // 매도의 순번별·평단 조건(손절·목표 등)은 식 밖에서 도달하면 바로 매도 → 따로 표시
  function dropUnknown(node) { // 지워진 조건(예: 렌코)이 저장된 전략에 남아 있으면 문장에서 뺌
    node.items = node.items.filter((it) => (isLeaf(it) ? !!SM.COND_DEFS[it.type] : true)); node.items.forEach((it) => { if (!isLeaf(it)) dropUnknown(it); }); return node;
  }
  const isRuleG = (g) => /^r\d+$/.test(g), ruleIdx = (g) => Number(g.slice(1)) - 1; // 'r1','r2'… = 추가 매수 규칙(bt.cfg.rules[0], [1]…)
  const rulesOf = () => { const rs = Array.isArray(bt.cfg.rules) ? bt.cfg.rules : (bt.cfg.rules = []); for (const r of rs) for (const k of ['growth', 'maxLots', 'minGap']) if (r[k] == null || r[k] === '') r[k] = k === 'growth' ? 1 : (bt.cfg[k] != null ? bt.cfg[k] : 0); return rs; }; // 예전 규칙(배수·최대·간격 없음)은 보이는 값으로 채움
  const sideOf = (g) => (isRuleG(g) ? rulesOf()[ruleIdx(g)] : bt.cfg[g]);
  function getSide(g) { const s0 = sideOf(g); if (!s0.expr || !Array.isArray(s0.expr.items)) s0.expr = { op: s0.mode === 'OR' ? 'OR' : 'AND', items: (s0.conds || []).slice() }; dropUnknown(s0.expr); s0.conds = SM.exprLeaves(s0.expr); return s0; }
  function syncSide(g) { const s0 = sideOf(g); s0.conds = SM.exprLeaves(s0.expr); s0.mode = s0.expr.op; }
  const keysOf = (path) => (path === '' || path == null ? [] : String(path).split('.').map(Number));
  function nodeAt(g, path) { let n = getSide(g).expr; for (const k of keysOf(path)) n = n && n.items ? n.items[k] : null; return n; }
  function parentAt(g, path) { const ks = keysOf(path), idx = ks.pop(); return { parent: nodeAt(g, ks.join('.')), idx, ppath: ks.join('.') }; }
  function tidy(node) { // 빈 묶음 제거, 조건이 하나뿐인 묶음은 괄호를 없앰
    node.items = node.items.map((it) => (isLeaf(it) ? it : tidy(it))).filter((it) => isLeaf(it) || it.items.length);
    node.items = node.items.map((it) => (!isLeaf(it) && it.items.length === 1 ? it.items[0] : it));
    return node;
  }
  function leafAtPath(g, path) { const n = nodeAt(g, path); return isLeaf(n) ? n : null; }
  const OPS = { AND: 'AND', OR: 'OR' };
  const pthOf = (path, k) => (path === '' ? String(k) : `${path}.${k}`);
  function leafChip(g, leaf, path) {
    const w = bt.wrap && bt.wrap.g === g, picked = w && bt.wrap.sel.includes(path), open = bt.condOpen === `${g}:${path}`;
    return `<span class="tok ${open ? 'open' : ''} ${picked ? 'picked' : ''}" data-g="${g}" data-path="${path}"><button type="button" class="tok-b" data-act="${w ? 'btSel' : 'btCondOpen'}" data-g="${g}" data-path="${path}" aria-pressed="${open || picked}">${condSummary(leaf)}</button></span>`;
  }
  function renderNode(g, node, path, depth) {
    const kids = node.items.map((it, k) => ({ it, k })).filter(({ it }) => !hiddenInTree(g, it));
    const w = bt.wrap && bt.wrap.g === g;
    const parts = kids.map(({ it, k }, j) => {
      const p = pthOf(path, k), body = isLeaf(it) ? leafChip(g, it, p) : renderNode(g, it, p, depth + 1);
      return (j ? `<button type="button" class="cn ${node.op}" data-act="btOp" data-g="${g}" data-path="${path}" title="눌러서 AND ↔ OR 바꾸기 (이 층의 모든 연결이 같이 바뀝니다)">${OPS[node.op]}</button>` : '') + body;
    }).join('');
    const add = `<button type="button" class="gadd" data-act="btPickOpen" data-g="${g}" data-path="${path}" aria-label="조건 추가">＋</button>`;
    if (path === '') return parts + add;
    const w2 = w && bt.wrap.sel.includes(path);
    return `<span class="grp d${depth % 3} ${w2 ? 'picked' : ''}"><button type="button" class="par o" data-act="${w ? 'btSel' : 'btUngroup'}" data-g="${g}" data-path="${path}" title="${w ? '이 묶음 선택' : '괄호 풀기'}">(</button>${parts}${add}<span class="par c">)</span></span>`;
  }
  function exprPlain(g, node) { // 문장으로 읽는 한 줄: (A and B) or C
    const kids = node.items.filter((it) => !hiddenInTree(g, it)).map((it) => (isLeaf(it) ? condSummary(it) : `( ${exprPlain(g, it)} )`)).filter(Boolean);
    return kids.join(` <b>${node.op === 'OR' ? '또는' : '그리고'}</b> `);
  }
  function editorsHtml(g) { // 값 편집칸: 눌러 둔 조건 하나만 보임(나머지는 숨김)
    const out = [];
    (function walk(node, path) { node.items.forEach((it, k) => { const p = pthOf(path, k); if (isLeaf(it)) { const def = SM.COND_DEFS[it.type]; if (!def) return;
      const fields = def.params.map((q) => q.opts ? `<label class="mini">${q.label}<select class="inp" data-change="btParam" data-g="${g}" data-path="${p}" data-k="${q.k}" data-seg>${opts(q.opts, it[q.k] != null ? it[q.k] : q.def)}</select></label>` : `<label class="mini">${q.label}<input class="inp" data-btp="${g}|${p}|${q.k}" value="${esc(it[q.k] != null ? it[q.k] : q.def)}" inputmode="decimal"></label>`).join('');
      const within = def.dyn ? '' : `<label class="mini">N일 이내<input class="inp" data-btp="${g}|${p}|within" value="${esc(it.within != null ? it.within : 1)}" inputmode="numeric" placeholder="1"><small>1 = 당일만 · 3 = 최근 3일 중 하루라도</small></label><label class="mini">며칠 전 기준<input class="inp" data-btp="${g}|${p}|ago" value="${esc(it.ago != null ? it.ago : 0)}" inputmode="numeric" placeholder="0"><small>0 = 오늘 · 1 = 어제 (예: 어제는 밴드 아래, 오늘은 위)</small></label>`;
      out.push(`<div class="tok-ed ${bt.condOpen === `${g}:${p}` ? 'show' : ''}" data-g="${g}" data-path="${p}"><div class="tok-edh"><b>${esc(COND_SHORT[it.type] || def.label)}</b><button type="button" class="btn sm danger" data-act="btDel" data-g="${g}" data-path="${p}">삭제</button></div><div class="tok-edb">${fields}${within}</div></div>`); } else walk(it, p); }); })(getSide(g).expr, '');
    return out.join('');
  }
  function indepHtml(g) { // 매도의 독립 조건 목록
    if (g !== 'exits') return '';
    const root = getSide(g).expr, list = root.items.map((it, k) => ({ it, k })).filter(({ it }) => hiddenInTree(g, it));
    if (!list.length) return '';
    return `<div class="indep"><span class="indep-t">그리고 별개로, 도달하면 바로 매도</span>${list.map(({ it, k }) => leafChip(g, it, String(k))).join('')}</div>`;
  }
  function diagHtml(g) { // 신호 진단: 이 조건식이 참인 날 수
    const ds = curDS(); if (!ds) return '';
    const exprSide = getSide(g), st = SM.signalStats(ds.data, exprSide, { use: g === 'exits' ? 'exit' : 'entry', from: bt.cfg.from, to: bt.cfg.to });
    const lab = g !== 'exits' ? '매수' : '매도';
    if (st.error) return `<p class="diag warn">${ic('alert')} ${esc(st.error)}</p>`;
    if (st.empty) return '';
    if (!st.leaves.some((x) => !x.dyn)) return g !== 'exits' ? `<p class="diag">${ic('info')} 보유 상태에 따라 달라지는 조건만 있어 신호일을 미리 셀 수 없습니다.</p>` : ''; // 하락 시 추가 매수·손절 같은 조건만 있을 때
    const pc = st.days ? ((st.signalDays / st.days) * 100).toFixed(1) : '0';
    const warn = [];
    if (st.signalDays === 0) warn.push(`${lab} 조건식이 이 기간에 한 번도 참이 아닙니다.`);
    else if (st.signalDays < 8) warn.push(`${lab} 신호가 ${st.signalDays}일뿐이라 결과가 우연일 수 있습니다.`);
    for (const gp of st.groups) warn.push(`${gp === '' ? '맨 바깥' : '괄호 안'} AND 조건들이 같은 날 한 번도 겹치지 않습니다. OR로 바꾸거나 값을 느슨하게 하세요.`);
    const lines = st.leaves.map((x) => `<span class="dg">${condSummary(x.leaf)} <b>${x.dyn ? '상태 의존' : x.days + '일'}</b></span>`).join('');
    return `<div class="diag ${warn.length ? 'bad' : ''}"><div class="diag-h">${lab} 신호일 <b>${st.signalDays}일</b> <small>(전체 ${st.days}일 중 ${pc}%${st.first ? ' · 첫 신호 ' + st.first : ''})</small></div>${warn.map((w) => `<p class="diag-w">${ic('alert')} ${esc(w)}</p>`).join('')}<details class="diag-d"><summary>조건별 참인 날</summary><div class="dgs">${lines}${st.hasDyn ? '<small class="muted">상태 의존 조건(하락 시 추가 매수 등)은 보유 상태에 따라 달라져 일수에서 제외했습니다.</small>' : ''}</div></details></div>`;
  }
  function condBox(g) {
    const buy = g !== 'exits', side = getSide(g), w = bt.wrap && bt.wrap.g === g;
    const root = side.expr, empty = !root.items.filter((it) => !hiddenInTree(g, it)).length;
    const nRules = rulesOf().length, rule = isRuleG(g), head = rule ? `매수 규칙 ${ruleIdx(g) + 2}` : (buy ? (nRules ? '매수 규칙 1' : '매수 조건') : '매도 조건');
    return `<div class="cndbox ${buy ? 'buy' : 'sell'}" id="cnd-${g}"><div class="cndbox-h"><b>${head}</b>
        <span class="cndbox-tools">${rule ? `<button type="button" class="btn sm danger" data-act="btRuleDel" data-v="${ruleIdx(g)}">규칙 삭제</button>` : ''}${w ? `<button type="button" class="btn sm primary" data-act="btWrapDo" data-g="${g}">선택 묶기 (${bt.wrap.sel.length})</button><button type="button" class="btn sm" data-act="btWrapToggle" data-g="${g}">취소</button>` : `<button type="button" class="btn sm" data-act="btWrapToggle" data-g="${g}" title="조건 둘 이상을 골라 괄호로 묶음">( ) 묶기</button>`}</span></div>
      ${buy ? rsetHtml(g) : ''}
      <div class="sent" id="sent-${g}">${empty ? `<span class="cnd-empty">${buy ? '조건을 추가하세요 (없으면 매수하지 않음)' : '조건을 추가하세요 (없으면 기간 끝까지 보유)'}</span><button type="button" class="cnd-add" data-act="btPickOpen" data-g="${g}" data-path="">＋ 조건 추가</button>` : renderNode(g, root, '', 0)}<span class="sent-sfx">일 때 ${buy ? '매수' : '매도'}</span></div>
      ${w ? '<p class="cnd-help">묶을 조건(또는 괄호)을 같은 층에서 둘 이상 고른 뒤 “선택 묶기”를 누르세요.</p>' : ''}
      ${indepHtml(g)}
      ${root.items.some((it) => !isLeaf(it)) ? `<p class="sent-plain">${exprPlain(g, root)} 일 때 ${buy ? '매수' : '매도'}</p>` : ''}
      <div class="eds">${editorsHtml(g)}</div>${diagHtml(g)}</div>`;
  }
  function rulesHint() { // 규칙별 수량: 규칙 추가 버튼과 설명
    const n = rulesOf().length;
    return `<div class="ruleadd"><button type="button" class="btn sm" data-act="btRuleAdd">＋ 매수 규칙 추가 (조건마다 수량 다르게)</button>${n ? '<small class="muted">같은 날 겹치면 큰 수량 하나만 · 배수·최대·간격은 규칙마다, 투입금 한도는 공통</small>' : ''}</div>`;
  }
  function pickerHtml() {
    const pk = bt.picker; if (!pk) return '';
    const g = pk.g, want = g !== 'exits' ? (d) => d.use !== 'exit' : (d) => d.use !== 'entry', groups = {};
    Object.entries(SM.COND_DEFS).filter(([, d]) => want(d)).forEach(([k, d]) => { (groups[d.group] = groups[d.group] || []).push(k); });
    const names = Object.keys(groups), cur = names.includes(bt.pickGroup) ? bt.pickGroup : names[0];
    return `<div class="sheet-bg" data-act="btPickClose"></div><div class="sheet ${g !== 'exits' ? 'buy' : 'sell'}" role="dialog" aria-label="조건 고르기"><div class="sheet-h"><b>${g !== 'exits' ? '매수' : '매도'} 조건 고르기</b><button type="button" class="btn sm" data-act="btPickClose">닫기</button></div>
      <div class="chips pick-tabs" role="tablist">${names.map((n) => `<button type="button" class="chip ${n === cur ? 'on' : ''}" data-act="btPickTab" data-v="${esc(n)}">${esc(n)}</button>`).join('')}</div>
      <div class="pick-list">${groups[cur].map((k) => `<button type="button" class="pickrow" data-act="btPick" data-t="${k}"><b>${esc(COND_SHORT[k] || SM.COND_DEFS[k].label)}</b><small>${esc(SM.COND_DEFS[k].label)}</small></button>`).join('')}</div></div>`;
  }
  function condRefreshPath(g, path) { // 값을 고치면 문장 속 그 조건의 글자를 바로 갱신
    const c = leafAtPath(g, path); if (!c) return;
    document.querySelectorAll(`.tok[data-g="${g}"][data-path="${path}"] .tok-b`).forEach((el) => { el.innerHTML = condSummary(c); });
    const pl = document.querySelector(`#sent-${g}`); void pl;
    const pe = document.querySelector(`#cnd-${g} .sent-plain`); if (pe) pe.innerHTML = `${exprPlain(g, getSide(g).expr)} 일 때 ${g !== 'exits' ? '매수' : '매도'}`;
  }

  /* ---------- 데이터 삭제 · 정리: 내 기기 데이터 삭제 / 자동 수집 종목 숨기기 · 수집 대상에서 제거(저장소 파일 삭제 선택) ---------- */
  function purgeJson(code, files) {
    const raw = repo.raw && !Array.isArray(repo.raw) ? repo.raw : { stocks: repo.raw || [] }, out = {};
    for (const k of ['years', 'from', 'to']) if (raw[k]) out[k] = raw[k];
    out.stocks = (raw.stocks || []).filter((x) => x && String(x.code) !== code).map((x) => { const o = { code: String(x.code), name: x.name || String(x.code) }; for (const k of ['years', 'from', 'to']) if (x[k]) o[k] = x[k]; return o; });
    if (files) out.purge = [code];
    return out;
  }
  function purgePanel() {
    const pg = bt.purge; if (!pg) return '';
    const w = (repo.all || []).find((x) => x.code === pg.code), nm = w ? w.name : pg.code, json = purgeJson(pg.code, pg.files);
    const last = !json.stocks.length, u = last ? null : SM.data.issueUrl(JSON.stringify(json));
    return `<div class="purge"><b>${esc(nm)} <small>${esc(pg.code)}</small> 수집 대상에서 제거</b>
      <p class="hint">GitHub 이슈 화면이 열리고 <b>초록색 Create</b>만 누르면 목록에서 빠져 더 수집하지 않습니다. 이미 받은 데이터 파일은 그대로 남습니다(저장소 용량만 차지).</p>
      <label class="chk"><input type="checkbox" data-act="btPurgeFiles" ${pg.files ? 'checked' : ''}> 저장소의 이 종목 데이터 파일(시세·수급·재무·공시·뉴스)도 삭제 <small class="muted">— 복구가 어렵고, 다시 받으려면 수집 기간만큼 오래 걸립니다</small></label>
      ${last ? '<p class="hint warn">수집 대상이 이 종목 하나뿐이라 이 방식으로는 제거할 수 없습니다(빈 목록은 반영되지 않음). 다른 종목을 먼저 추가하세요.</p>' : !u ? '<p class="hint warn">GitHub Pages 주소로 열었을 때만 쓸 수 있습니다.</p>' : u.tooLong ? '<p class="hint warn">목록이 너무 길어 이슈로 보낼 수 없습니다.</p>' : `<div class="row gap wrap"><a class="btn primary" href="${esc(u)}" target="_blank" rel="noopener noreferrer">GitHub에서 Create 한 번 (${esc(nm)} 제거${pg.files ? ' + 파일 삭제' : ''})${ic('ext')}</a><button type="button" class="btn sm" data-act="btPurgeClose">닫기</button></div>`}
      ${last || !u || u.tooLong ? '<div class="row gap wrap"><button type="button" class="btn sm" data-act="btPurgeClose">닫기</button></div>' : ''}</div>`;
  }
  function cleanupHtml(ds, keys) {
    const loc = keys.filter((k) => !isRepoId(k)), all = repo.all || [], hid = all.filter((x) => x.hidden);
    if (!loc.length && !all.length) return '';
    const locRows = loc.map((k) => `<li><span class="grow">${esc(dsLabel(k, ds[k]))}${ds[k].data ? ` <small class="muted">${ds[k].data.d.length}일</small>` : ''}</span><button type="button" class="btn sm danger" data-act="btDSDelId" data-id="${esc(k)}">삭제</button></li>`).join('');
    const rpRows = all.map((x) => `<li><span class="grow">${esc(x.name)} <small class="muted">${esc(x.code)}</small>${x.hidden ? ' <small class="muted">(숨김)</small>' : ''}${x.ok ? '' : ' <small class="muted">(시세 없음)</small>'}</span><button type="button" class="btn sm" data-act="btRepoHide" data-code="${esc(x.code)}">${x.hidden ? '다시 보이기' : '숨기기'}</button><button type="button" class="btn sm danger" data-act="btPurgeOpen" data-code="${esc(x.code)}">수집 대상에서 제거…</button></li>`).join('');
    return `<details class="box cleanup" data-bt-open="cleanup" ${bt.open.cleanup ? 'open' : ''}><summary>데이터 삭제 · 정리 <small class="muted">${loc.length ? `내 기기 ${loc.length}개` : ''}${loc.length && all.length ? ' · ' : ''}${all.length ? `자동 수집 ${all.length}개${hid.length ? ` (숨김 ${hid.length})` : ''}` : ''}</small></summary>
      ${loc.length ? `<h4>내 기기에 저장된 데이터</h4><p class="hint">이 기기의 브라우저에만 있는 데이터(CSV·복사해 둔 자동 수집)입니다. 삭제하면 이 기기에서 지워지고 되돌릴 수 없습니다.</p><ul class="dslist">${locRows}</ul>` : ''}
      ${all.length ? `<h4>자동 수집 데이터(저장소)</h4><p class="hint"><b>숨기기</b>는 이 기기의 목록에서만 감춥니다(저장소·다른 기기는 그대로). <b>수집 대상에서 제거</b>는 저장소의 수집 목록에서 뺍니다.</p><ul class="dslist">${rpRows}</ul>${purgePanel()}` : ''}
    </details>`;
  }
  function dsSelectOptions(ds, keys) {
    const o = (k) => `<option value="${esc(k)}" ${k === bt.datasetId ? 'selected' : ''}>${esc(dsLabel(k, ds[k]))}${ds[k].pending ? ' (선택하면 불러옴)' : ''}</option>`;
    const loc = keys.filter((k) => !isRepoId(k)), rp = keys.filter(isRepoId);
    return (loc.length ? `<optgroup label="내 기기에 저장">${loc.map(o).join('')}</optgroup>` : '') + (rp.length ? `<optgroup label="자동 수집(저장소) · 항상 최신">${rp.map(o).join('')}</optgroup>` : '');
  }
  function repoNote(d) {
    const i = d.info || {}, when = (iso) => { const x = new Date(iso); return Number.isFinite(+x) ? x.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; };
    const last = d.data ? d.data.d[d.data.d.length - 1] : (i.prices && i.prices.last) || '';
    return `저장소 자동 수집 데이터입니다. 마지막 거래일 <b>${esc(last)}</b>${repo.updatedAt ? ` · 마지막 수집 ${esc(when(repo.updatedAt))}` : ''} · 새 날짜는 수집이 돌 때마다(평일 저녁) 자동으로 늘어납니다.`;
  }
  const WHO3 = [['frgn', '외국인'], ['inst', '기관'], ['indiv', '개인']];
  function flowStatus(ds) {
    if (!ds) return '';
    const inf = SM.dataInfo(ds.data, { from: bt.cfg.from, to: bt.cfg.to });
    const chips = WHO3.map(([k, l]) => { const f = inf.flow[k]; return f ? `<span class="okm">${ic('check')}</span> ${l} <b>${f.count}일</b>` : `<span class="nom">${ic('xmark')}</span> ${l} 없음`; }).join(' · ');
    return `수급: ${chips}${inf.anyFlow ? ` · ${inf.flowFrom} ~ ${inf.flowTo} · ${inf.unit === 'krw' ? '금액(원)' : '수량(주)'}` : ''}`;
  }
  const fmtFlow = (v, unit) => (v == null ? '<span class="muted">-</span>' : (v > 0 ? '+' : '') + fmtNum(unit === 'krw' ? Math.round(v / 1e6) : v, 0) + (unit === 'krw' ? '<small class="muted">백만</small>' : ''));
  function dataInfoCard(ds) {
    if (!ds) return '';
    const inf = SM.dataInfo(ds.data, { from: bt.cfg.from, to: bt.cfg.to });
    const eff = bt.cfg, usesFlow = [].concat(SM.exprLeaves(SM.exprOf(eff.entries)), ...(eff.rules || []).map((r) => SM.exprLeaves(SM.exprOf(r))), SM.exprLeaves(SM.exprOf(eff.exits))).some((c) => c.type === 'flow' || c.type === 'flowSum' || c.type === 'flowPct');
    const warn = [];
    if (!inf.anyFlow) warn.push(usesFlow ? '이 데이터에는 수급이 없는데 전략에 수급 조건이 있습니다. 시뮬레이션을 실행하면 오류가 납니다. 위 “자동 수집 시세·수급 불러오기”나 수급 파일로 먼저 합치세요.' : '수급이 없습니다. 외국인·기관 조건을 쓰려면 수급을 합쳐야 합니다.');
    else {
      const head = ds.data.d.filter((d) => d < inf.flowFrom).length, tail = ds.data.d.filter((d) => d > inf.flowTo).length;
      if (head) warn.push(`수급은 ${inf.flowFrom}부터 있습니다. 그 전 ${head}거래일에는 수급이 없어 수급 조건이 거짓으로 처리됩니다.`);
      if (tail) warn.push(`수급은 ${inf.flowTo}까지만 있습니다. 그 뒤 ${tail}거래일은 수급 조건이 거짓으로 처리됩니다.${tail <= 2 ? ' (당일 수급은 장 마감 후 반영되므로 마지막 날이 비는 것은 흔합니다)' : ''}`);
      if (inf.gapDays) warn.push(`수급 구간 안에서도 ${inf.gapDays}거래일은 수급 값이 비어 있습니다(수집을 쉬었거나 파일에 없는 날).`);
      if (usesFlow && inf.range.flowDays < inf.range.days && (head || tail)) warn.push(`시뮬레이션 기간 ${inf.range.days}거래일 중 수급이 있는 날은 ${inf.range.flowDays}일입니다. 기간을 ${inf.range.from > inf.flowFrom ? inf.range.from : inf.flowFrom} ~ ${inf.range.to < inf.flowTo ? inf.range.to : inf.flowTo}로 맞추면 모든 날에 수급 조건이 적용됩니다.`);
      if (inf.unit === 'krw') warn.push('수급 단위가 금액(원)입니다. 수급 조건의 기준값도 원으로 입력하세요. (주 단위로 바꾸려면 파일을 다시 불러올 때 “수량(주)으로 환산”을 고르세요)');
    }
    const flowRows = WHO3.map(([k, l]) => { const f = inf.flow[k]; return `<tr><td>${l}</td><td>${f ? f.count + '일' : '<span class="muted">없음</span>'}</td><td>${f ? f.from + ' ~ ' + f.to : '-'}</td></tr>`; }).join('');
    const rec = inf.recent.slice().reverse();
    const sh = (inf.anyFlow ? `<th>외국인</th><th>기관</th><th>개인</th>` : '');
    return `<details class="box datainfo" ${warn.length ? 'open' : ''}><summary><b>데이터 정보</b> <small class="muted">· 가격 ${inf.days}일${ds.data.splits && ds.data.splits.length ? ` · 분할 보정 ${ds.data.splits.length}건` : ''}${inf.anyFlow ? ` · 수급 ${inf.flowFrom} ~ ${inf.flowTo}` : ' · 수급 없음'}${warn.length ? ` · 확인할 점 ${warn.length}건` : ''}</small></summary>
      ${warn.map((w) => `<p class="hint warn">${ic('alert')} ${esc(w)}</p>`).join('')}
      ${ds.data.splits && ds.data.splits.length ? `<p class="hint">${ic('info')} 액면분할·병합 보정: ${ds.data.splits.map((e) => `${e.date} (${e.factor >= 1 ? e.factor + '분할' : Math.round(1 / e.factor) + '병합'})`).join(', ')} — 그 이전 가격·거래량·수급(주)을 현재 기준으로 맞췄습니다.</p>` : ''}
      <div class="stats-line"><b>가격</b> ${inf.from} ~ ${inf.to} (${inf.days}일) · 시가 ${inf.hasOpen ? '✓' : '✕(종가로 대체)'} · 고가/저가 ${inf.hasHL ? '✓' : '✕(종가로 대체)'} · 거래량 ${inf.hasVol ? '✓' : '✕'}</div>
      <div class="tablewrap"><table class="mini"><thead><tr><th>수급</th><th>값이 있는 날</th><th>구간</th></tr></thead><tbody>${flowRows}</tbody></table></div>
      ${inf.anyFlow ? `<div class="stats-line"><b>단위</b> ${inf.unit === 'krw' ? '금액(원) — 표는 백만 원 단위로 줄여 표시' : '수량(주)'}</div>` : ''}
      <div class="stats-line"><b>최근 ${rec.length}일</b> <small class="muted">(순매수: + 매수, − 매도)</small></div>
      <div class="tablewrap"><table class="mini"><thead><tr><th>날짜</th><th>종가</th><th>거래량</th>${sh}</tr></thead><tbody>${rec.map((r) => `<tr><td>${r.d}</td><td>${fmtNum(r.c, r.c < 100 ? 2 : 0)}</td><td>${r.v == null ? '<span class="muted">-</span>' : fmtNum(r.v, 0)}</td>${inf.anyFlow ? `<td>${fmtFlow(r.frgn, inf.unit)}</td><td>${fmtFlow(r.inst, inf.unit)}</td><td>${fmtFlow(r.indiv, inf.unit)}</td>` : ''}</tr>`).join('')}</tbody></table></div></details>`;
  }

  // 달력 계산(재생·기간 버튼용)
  const addMonthsStr = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCMonth(t.getUTCMonth() + n); return t.toISOString().slice(0, 10); };
  function rangeChips(cur) {
    const d = cur.data.d, last = d[d.length - 1], c = bt.cfg;
    const act = (m) => (m === 0 ? !c.from && !c.to : c.from && !c.to && (c.from === addMonthsStr(last, -m) || (c.from === d[0] && addMonthsStr(last, -m) < d[0])));
    return `<div class="chips" role="group" aria-label="기간">${[[3, '3개월'], [6, '6개월'], [12, '1년'], [36, '3년'], [0, '전체']].map(([m, l]) => `<button type="button" class="chip ${act(m) ? 'on' : ''}" data-act="btRange" data-v="${m}">${l}</button>`).join('')}</div>`;
  }
  // 물타기 기본 전략: 매수 = 30일선 상승 중 AND 직전 매수가 대비 10% 하락 시 추가 매수, 매도 = 평단 +5% 또는 −20%(별개로 도달하면 바로)
  function presetCfg() {
    const c = SM.blankCfg(); c.qtyMode = 'amount'; c.qty = 500000; c.growth = 2; c.maxLots = 5; c.maxInvest = 5000000; c.cooldown = 0; c.minGap = 0; c.fill = 'nextOpen';
    const tr = newCond('maSlope'); tr.ma = 'sma'; tr.n = 30; tr.k = 5; tr.dir = 'up';
    const dl = newCond('dropLast'); dl.pct = 10; dl.basis = 'last'; dl.first = 'yes';
    const tp = newCond('avgPct'); tp.dir = 'up'; tp.pct = 5; const sl = newCond('avgPct'); sl.dir = 'down'; sl.pct = 20; const hd = newCond('holdDays'); hd.n = 30; // 보유 기간 상한 30거래일(약 1.4달)
    const tk = trendLeaf(); c.entries = { mode: 'AND', conds: [tr, dl, tk], expr: { op: 'AND', items: [tr, dl, tk] } }; c.exits = { mode: 'OR', conds: [tp, sl, hd], expr: { op: 'OR', items: [tp, sl, hd] } }; c.trendMig = 1;
    return c;
  }
  /* ---------- 전략 버전 기록: 내용을 바꿔 덮어저장하면 이전 설정과 그때 시험값을 남김 ---------- */
  function lastResFor(body) { // 지금 결과가 이 설정으로 돌린 것이면 요약을 같이 저장
    const r = bt.result; if (!r || !r.summary || !r.cfg) return null;
    const a = clone(r.cfg); a.from = ''; a.to = ''; if (JSON.stringify(a) !== JSON.stringify(body)) return null;
    const ds = curDS(), s = r.summary, d = ds && ds.data ? ds.data.d : null;
    return { at: Date.now(), data: ds ? String(ds.name || '').replace(/\s*·\s*자동 수집\s*$/, '') : '', range: d ? `${d[r.startIdx]} ~ ${d[r.endIdx]}` : '', total: Math.round(s.total), buys: s.buyCount, closed: s.closed, ret: s.retOnPeak, cur: (r.cfg.market || 'KR') === 'US' ? 'USD' : 'KRW' };
  }
  function versionsHtml(st) {
    const sv = st.find((x) => x.id === bt.strategyId); if (!sv || !(sv.versions || []).length) return '';
    const rs = (r) => (r ? `${esc(r.data || '데이터')} ${esc(r.range)} · 총 손익 ${fmtNum(r.total, 0)} · 매수 ${r.buys}회${r.ret != null ? ` · 최대 투입금 대비 ${(r.ret * 100).toFixed(1)}%` : ''}` : '시험값 없음');
    return `<div class="stratbar"><button class="btn sm" data-act="btVerToggle">이전 버전 ${sv.versions.length}개 ${bt.verOpen ? '접기' : '보기'}</button></div>${bt.verOpen ? `<div class="box verbox"><p class="hint">내용을 바꿔 다시 저장할 때마다 바뀌기 전 설정이 남습니다(최대 10개). 시험값은 그 버전을 저장할 때 같은 화면의 결과가 있을 때만 기록됩니다. 불러오기는 지금 편집 중인 설정만 바꾸며, 저장해야 반영됩니다.</p>
      <div class="tablewrap"><table class="mini"><thead><tr><th>저장 전 시각</th><th>이름</th><th>그때의 시험값</th><th></th></tr></thead><tbody>
      <tr><td>현재</td><td>${esc(sv.name)}</td><td><small>${rs(sv.lastRes)}</small></td><td></td></tr>
      ${sv.versions.map((v, i) => ({ v, i })).reverse().map(({ v, i }) => `<tr><td>${new Date(v.at).toLocaleString('ko-KR')}</td><td>${esc(v.name)}</td><td><small>${rs(v.res)}</small></td><td><button class="btn sm" data-act="btVerLoad" data-i="${i}">불러오기</button></td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
  }
  // 수량·한도: 촘촘한 격자(한 줄에 여러 칸)
  function sgrid(c) { // 전략 전체 공통: 수량 단위 · 최대 투입금 · 청산 후 쉬는 날 (수량·배수·최대 횟수·간격은 매수 규칙마다)
    const f = (k, label, unit) => `<label class="sg"><span>${label}</span><span class="sgi"><input class="inp" data-btc="${k}" value="${esc(c[k] == null ? '' : c[k])}" inputmode="decimal">${unit ? `<i>${unit}</i>` : ''}</span></label>`;
    const all = [c].concat(rulesOf()), unlimited = !(Number(c.maxInvest) > 0) && all.some((r) => Number(r.growth) > 1 && !(Number(r.maxLots) > 0));
    return `<div class="sgrid sgrid-common">
      <label class="sg"><span>수량 단위</span><span class="sgi"><select class="inp sg-u" data-change="btTop" data-k="qtyMode" aria-label="수량 단위"><option value="shares" ${c.qtyMode !== 'amount' ? 'selected' : ''}>주</option><option value="amount" ${c.qtyMode === 'amount' ? 'selected' : ''}>금액</option></select></span></label>
      ${f('maxInvest', '최대 투입금', '원')}${f('cooldown', '청산 후 쉼', '일')}${f('slip', '슬리피지', '%')}
    </div>${unlimited ? '<p class="hint warn">배수가 1보다 큰 규칙에 최대 횟수가 없고 최대 투입금도 0입니다. 하락이 이어지면 투입금이 끝없이 커집니다.</p>' : ''}`;
  }
  // 매수 규칙 머리줄의 설정: 수량 · 배수 · 최대 횟수 · 매수 간격 (기본 규칙은 전략 값, 추가 규칙은 규칙 값)
  function rsetHtml(g) {
    const rule = isRuleG(g), o = rule ? rulesOf()[ruleIdx(g)] : bt.cfg, u = bt.cfg.qtyMode === 'amount' ? '원' : '주';
    const at = (k) => (rule ? `data-btrq="${ruleIdx(g)}|${k}"` : `data-btc="${k}"`);
    const f = (k, label, unit, w) => `<label class="rf"><span>${label}</span><input class="inp" ${at(k)} value="${esc(o[k] == null ? '' : o[k])}" inputmode="decimal" style="width:${w}px"><i>${unit}</i></label>`;
    return `<div class="rset">${f('qty', '수량', u, 96)}${f('growth', '배수', '배', 46)}${f('maxLots', '최대', '회', 46)}${f('minGap', '간격', '일', 46)}</div>`;
  }
  /* ---------- 기본 제공 전략: 물타기 기본값과 한국전력 탐색 예시 5가지를 ‘저장된 전략’에 한 번만 넣어 둠(지워도 다시 들어오지 않음) ---------- */
  const SEED_FOLDER_OLD = { 'k-bb': '볼린저 하단', 'k-bb-merge': '볼린저 하단', 'up-stoch': '상승장', 'up-gc': '상승장', minervini: '상승장', 'down-stoch': '하락장', 'down-streak': '하락장', 'k-dip5': '급락·저점 매수', 'k-rsi': '급락·저점 매수', 'k-ma20': '급락·저점 매수', 'k-ma60': '급락·저점 매수', mg: '물타기' }; // 예전 기본 폴더(사용자가 옮기지 않았다면 새 폴더로 정리)
  const SEED_FOLDER = { 'tx-dip2': '주도주 매매', 'tx-dip': '주도주 매매', 'nw-brk': '주도주 매매', 'nw-lead': '주도주 매매', 'nw-dip': '주도주 매매', 'nw-dry': '주도주 매매', 'nw-flow': '수급 매매', 'k-bb': '과매도 반등 매매', 'k-bb-merge': '과매도 반등 매매', 'k-dip5': '과매도 반등 매매', 'k-rsi': '과매도 반등 매매', 'rsi2-a': '과매도 반등 매매', 'rsi2-b': '과매도 반등 매매', 'down-streak': '과매도 반등 매매', 'll-oops': SM.CAUTION_FOLDER, 'sw-rsi': SM.CAUTION_FOLDER, 'sw-stoch': SM.CAUTION_FOLDER, 'sw-low10': SM.CAUTION_FOLDER, minervini: '돌파 매매', 'bo-20': '돌파 매매', 'tr-ens': '추세장 눌림 매매', 'fl-knee': '수급 매매', 'fl-trend': '수급 매매', 'fl-pure': '수급 매매', 'bb-mid': '볼린저 매매', 'bb-sq': '볼린저 매매', 'wp-ret2': '원칙 매매', 'wp-rsi2': '원칙 매매', 'wp-bb10': '원칙 매매', 'fq-rsi3': '잦은 매매', 'fq-ret2': '잦은 매매', 'tr-rsi4': '추세장 눌림 매매', 'tr-bb10': '추세장 눌림 매매', 'tr-ret7': '추세장 눌림 매매', 'll-vb': SM.CAUTION_FOLDER, 'up-stoch': '상승장 매매', 'up-pull': '상승장 매매', 'up-gc': '상승장 매매', 'down-stoch': '하락장 매매', 'down-ret': '하락장 매매', 'k-ma20': '이격도 매매', 'k-ma60': '이격도 매매', mg: '물타기(분할 매수)', 'mg-hi': '물타기(분할 매수)' }; // 매매법별 폴더
  const REMOVED_SEEDS = ['sw-pull']; // 재검증에서 뒤 구간 이익 조합이 6%뿐이라 뺀 기본 제공 전략(이미 가진 사용자는 목록에서 사라짐)
  const SEED_FOLDER_PREV = { 'down-streak': ['하락장 매매'], 'll-oops': ['과매도 반등 매매'], 'sw-rsi': ['스윙 매매(1주)'], 'sw-stoch': ['스윙 매매(1주)'], 'sw-low10': ['스윙 매매(1주)'], 'll-vb': ['돌파 매매'] }; // 폴더가 바뀐 전략의 예전 기본 폴더(사용자가 옮기지 않았다면 새 폴더로)
  const SEED_VER = 30; // 2: 수량을 금액(원) 단위로 바꾸고 볼린저 ‘합친 고정’ 추가 · 3: 규칙마다 배수·최대 횟수·간격 · 4: 이름 뒤에 ‘: 언제 쓰면 좋은지’ · 5: 상승장·하락장 전략 4개 추가, 시험값을 자동 수집 6종목으로 · 6: 폴더(상승장·하락장·볼린저 하단·급락·저점 매수·물타기) · 7: 마크 미너비니 전략 추가 · 8: 래리 윌리엄스 전략 2개, 매매법별 폴더 · 9: 스윙(1주) 전략 3개 · 10: 전 종목 재최적화, 새 전략 4개 · 11: 14종목 재검증(전략 값 개선, 새 전략 2개, 스윙 눌림목 삭제) · 12: 슬리피지 민감도 주의 문구 · 13: 37종목 재순위, 비용 민감 전략 5개를 별도 폴더로 · 14: 2026-11 전 종목 재탐색(시장 국면 필터 도입, 추세장 눌림·돌파 전략 5개 추가, 기존 10개에 필터 적용, 연환산 수익률 표기) · 15: 모든 전략 보유 기간 상한(최대 약 2달, 10~40거래일) · 16: 잦은 매매 전략 2개(종목당 연 4회 이상) · 17: 투자 원칙(헤드앤숄더 제외·싼 자리·수급) 필터와 원칙 매매 전략 3개 · 18: 볼린저 매매 전략 2개 · 19: 볼린저 수축 돌파 재최적화(과최적화 검증 후 코스닥·저점 반등 조건만 추가) · 20: 수급 매매 전략 2개(외국인·기관 동반 / 한쪽 + 개인 순매도) · 21: 수급 매매 무릎(싼 자리 + 반등) · 22: 종목당 사용 금액 500만 원, 익절 목표 상향 9개 전략 · 23: 모든 전략 하락 추세면 반등 확인 후에만 매수 · 24: 물타기 기본값·내 전략·종목에 붙인 전략에도 같은 조건 · 25: 5일 급락 전략은 하락 추세 조건 뺌 · 26: 주도주 매매 4개·수급 강도 1개 추가 · 27: 시험용 눌림 + 영업이익 증가 1개 추가  · 28: 손해 복기판(tx-dip2) 1개 추가
  A.seedStrategies = () => seedStrategies();
  function seedStrategies() {
    const stt = A.getState(); if (!stt || !Array.isArray(stt.strategies)) return;
    if (!Array.isArray(stt.seeded)) stt.seeded = [];
    const defs = [{ id: 'mg', name: '물타기 기본값 : 상승 추세(30일선 상승) 종목이 잠깐 빠질 때 나눠 살 때', note: '안전형: 30일선 상승 중일 때 직전 매수가보다 10% 하락하면 2배씩 추가 매수(20만 → 40만 → 80만 원…, 최대 5회, 최대 투입금 200만 원). 평단 +5%에서 전량 매도, −20%면 손절, 매수한 지 30거래일(약 1.4달)이 지나면 매도(2026-11 보유 기간 상한: 37종목 재시험에서 가장 오래 보유 882일 → 79일, 연환산 17% → 20%). 손절과 추세 필터 때문에 6종목 앞 70% 구간은 거의 0%, 뒤 30% 구간은 +32%로 구간에 따라 결과가 크게 달랐음. 수익을 더 높인 “물타기 · 5% 하락마다 2배(손절 없음)” 전략은 위험이 큼', cfg: presetCfg() }]
      .concat(SM.EXAMPLES.map((e) => ({ id: e.id, name: '예시 · ' + e.name + (e.when ? ' : ' + e.when : ''), note: e.note + (e.res ? ' ｜ 시험값(최대 투입금 대비): ' + e.res : '') + ' ｜ 과거 시험값이며 앞으로를 보장하지 않습니다.', cfg: e.mk() })));
    let changed = false;
    for (const id of REMOVED_SEEDS) { const i = stt.strategies.findIndex((x) => x.id === 'seed-' + id); if (i >= 0) { if (bt.strategyId === 'seed-' + id) bt.strategyId = ''; stt.strategies.splice(i, 1); changed = true; } }
    for (const d of defs) {
      const sid = 'seed-' + d.id, cur = stt.strategies.find((x) => x.id === sid), body = { name: d.name, note: d.note, cfg: Object.assign(d.cfg, { from: '', to: '' }), seedVer: SEED_VER };
      if (SEED_FOLDER[d.id] && !(stt.stratFolders || (stt.stratFolders = [])).includes(SEED_FOLDER[d.id]) && !cur) { stt.stratFolders.push(SEED_FOLDER[d.id]); changed = true; }
      if (cur) { if (cur.seedVer !== SEED_VER) { const keepName = cur.renamed ? cur.name : body.name, mine = cur.folderSet || !(cur.folder == null || cur.folder === '' || cur.folder === SEED_FOLDER_OLD[d.id] || (SEED_FOLDER_PREV[d.id] || []).includes(cur.folder)); Object.assign(cur, body, { name: keepName }); cur.folder = mine ? (cur.folder || '') : (SEED_FOLDER[d.id] || ''); if (cur.folder && !stt.stratFolders.includes(cur.folder)) stt.stratFolders.push(cur.folder); changed = true; } else if (cur.note !== body.note && String(cur.note || '').includes('일 때만 사는 시장 국면 필터') && body.note.includes('1단계는 종목 종가와')) { cur.note = body.note; changed = true; /* v1.241 설명만 바로잡음(설정은 그대로) */ } continue; } // 내가 옮긴 폴더는 유지, 예전 기본 폴더에 있던 것만 새 매매법 폴더로 // 이름을 고쳤거나 폴더를 옮겼다면 그대로 둠 // 기본 제공 전략은 덮어쓰기 대상이 아니므로 새 버전이 나오면 그대로 갱신
      if (stt.seeded.includes(d.id)) continue; // 사용자가 지운 전략은 다시 넣지 않음
      stt.seeded.push(d.id); changed = true; stt.strategies.push(Object.assign({ id: sid, folder: SEED_FOLDER[d.id] || '' }, body));
    }
    { const used = new Set(stt.strategies.map((x) => x.folder).filter(Boolean)), oldNames = new Set(Object.values(SEED_FOLDER_OLD)); const keep = stt.stratFolders.filter((f) => used.has(f) || (!oldNames.has(f) && f !== '스윙 매매(1주)')); if (keep.length !== stt.stratFolders.length) { stt.stratFolders = keep; changed = true; } } // 더 이상 안 쓰는 예전 기본 폴더 정리
    const noTrend = (q) => { if (!q || !q.cfg || q.cfg.trendOff || !TREND_OFF_IDS.includes(String(q.id || ''))) return false; const strip = (x) => { const e = SM.exprOf(x); if (!e) return; const f = (n) => (n.items ? Object.assign({}, n, { items: n.items.filter((c) => c.type !== 'trendOk').map(f) }) : n), ne = f(e); x.expr = ne; x.conds = SM.exprLeaves(ne); }; if (q.cfg.entries) strip(q.cfg.entries); (q.cfg.rules || []).forEach(strip); q.cfg.trendOff = 1; q.cfg.trendMig = 1; return true; };
    for (const x of stt.strategies) if (noTrend(x)) changed = true; for (const st of stt.stocks || []) for (const q of st.strats || []) if (noTrend(q)) changed = true; // 하락 추세 조건을 뺀 기본 제공 전략(5일 급락)은 종목에 붙인 복사본에서도 뺌
    for (const x of stt.strategies) if (x.cfg && A.addTrendOk(x.cfg)) changed = true; // 내가 만든 전략도 모두
    for (const st of stt.stocks || []) for (const q of st.strats || []) if (q.cfg && A.addTrendOk(q.cfg)) changed = true; // 종목에 붙여 둔 전략(복사본)도
    if (changed) A.save();
  }
  const SEED_ORDER = ['seed-fl-knee', 'seed-fl-trend', 'seed-fl-pure', 'seed-bb-mid', 'seed-bb-sq', 'seed-wp-ret2', 'seed-wp-rsi2', 'seed-wp-bb10', 'seed-tr-ens', 'seed-fq-rsi3', 'seed-fq-ret2', 'seed-tr-rsi4', 'seed-tr-bb10', 'seed-tr-ret7', 'seed-bo-20', 'seed-k-bb', 'seed-k-bb-merge', 'seed-k-dip5', 'seed-k-rsi', 'seed-rsi2-a', 'seed-rsi2-b', 'seed-down-streak', 'seed-ll-oops', 'seed-sw-rsi', 'seed-sw-stoch', 'seed-sw-low10', 'seed-minervini', 'seed-ll-vb', 'seed-up-stoch', 'seed-up-pull', 'seed-up-gc', 'seed-down-stoch', 'seed-down-ret', 'seed-k-ma20', 'seed-k-ma60', 'seed-mg', 'seed-mg-hi']; // 기본 제공 전략의 목록 순서(볼린저 하단이 맨 위)
  /* 정렬: 기본 제공 전략의 37종목(슬리피지 0.2%) 시험값 기준. [전체 평균 이익, 이익 종목 수, 뒤 30% 평균 이익, 뒤 30% 이익 종목 수, 평균 최대 손실폭] — 시험값이 없는 전략(내 전략 등)은 맨 뒤 */
  const SORTS_ST = [['grade', '등급순'], ['now', '지금 장에서 나은순'], ['base', '기본순'], ['avg', '수익률순'], ['recent', '2023년 이후순'], ['wins', '이익 종목순'], ['mdd', '낙폭 작은순'], ['name', '이름순']];
  const oosOf = (x) => (SM.EX_OOS && SM.EX_OOS[String(x.id).replace(/^seed-/, '')]) || null;
  const bookOf = (x) => (SM.EX_BOOK && SM.EX_BOOK[String(x && x.id || x || '').replace(/^seed-/, '')]) || null; /* 계좌 하나로 굴린 과거 성적(backtest.js BOOK) */
  const headOf = (x) => { const k = bookOf(x); return k ? k[0] : null; }; // 맨 오른쪽 숫자: 계좌 기준 연 수익률(시험값이 없으면 표시 안 함)
  const sortKey = { recent: (k) => k[3], avg: (k) => k[0], wins: (k, x) => (oosOf(x) ? oosOf(x)[1] : -1), mdd: (k) => k[1] };
  const orderedStrats = (list) => {
    const rank = (x) => { const i = SEED_ORDER.indexOf(x.id); return i < 0 ? 1e6 : i; }, base = list.map((x, i) => [x, i]).sort((a, b) => (rank(a[0]) - rank(b[0])) || (a[1] - b[1])).map((q) => q[0]), m = bt.stratSort || 'grade';
    if (m === 'grade') return A.edgeSort ? A.edgeSort(base) : base;
    if (m === 'now') return A.edgeNowSort ? A.edgeNowSort(base) : base;
    if (m === 'base') return base; if (m === 'name') return base.slice().sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return base.map((x, i) => [x, i]).sort((a, b) => { const sa = bookOf(a[0]), sb = bookOf(b[0]); if (!sa !== !sb) return sa ? -1 : 1; if (!sa) return a[1] - b[1]; return (sortKey[m](sb, b[0]) - sortKey[m](sa, a[0])) || (a[1] - b[1]); }).map((q) => q[0]);
  };
  /* ---------- 전략 폴더(한 단계): 전략의 folder 필드, 빈 폴더는 state.stratFolders 에 보관. bt.folder: '*' 전체 · '' 폴더 없음 · 이름 ---------- */
  const cleanFolder = (v) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
  const FOLDER_ORDER = ['주도주 매매', '수급 매매', '볼린저 매매', '원칙 매매', '추세장 눌림 매매', '잦은 매매', '과매도 반등 매매', '스윙 매매(1주)', '돌파 매매', '상승장 매매', '하락장 매매', '이격도 매매', '물타기(분할 매수)', SM.CAUTION_FOLDER]; // 기본 폴더의 표시 순서(내가 만든 폴더는 그 뒤에 만든 순서대로)
  const foldersOf = () => { const stt = A.getState(), all = [...new Set([].concat(stt.stratFolders || [], stt.strategies.map((x) => x.folder).filter(Boolean)))], rk = (f) => { const i = FOLDER_ORDER.indexOf(f); return i < 0 ? 1e6 : i; }; return all.map((f, i) => [f, i]).sort((a, b) => (rk(a[0]) - rk(b[0])) || (a[1] - b[1])).map((q) => q[0]); };
  const inFolder = (x) => bt.folder === '*' || (x.folder || '') === bt.folder;
  const folderChips = (list) => {
    const fs = foldersOf(), cnt = (f) => list.filter((x) => (x.folder || '') === f).length, none = list.filter((x) => !x.folder).length;
    const chip = (v, label, n) => `<button type="button" class="chip ${bt.folder === v ? 'on' : ''}" data-act="btFolderSel" data-v="${esc(v)}">${esc(label)} <small>${n}</small></button>`;
    return `<div class="folders"><div class="chips">${chip('*', '전체', list.length)}${fs.map((f) => chip(f, f, cnt(f))).join('')}${none && fs.length ? chip('', '폴더 없음', none) : ''}<button type="button" class="chip add" data-act="btFolderMgr" aria-expanded="${!!bt.folderMgr}">${bt.folderMgr ? '폴더 관리 닫기' : '폴더 관리'}</button></div>${bt.folderMgr ? folderMgr(list) : ''}</div>`;
  };
  const folderMgr = (list) => `<div class="fmgr"><p class="hint">폴더는 한 단계입니다. 이름을 고치거나 지울 수 있고, 지워도 안의 전략은 남아 “폴더 없음”으로 갑니다. 전략을 다른 폴더로 옮기려면 전략을 불러온 뒤 아래 “이동·이름 변경”을 쓰세요.</p>
    <ul class="dslist">${foldersOf().map((f) => `<li><input class="inp" data-fold-old="${esc(f)}" value="${esc(f)}" maxlength="20" aria-label="폴더 이름"><small class="muted">${list.filter((x) => (x.folder || '') === f).length}개</small><button type="button" class="btn sm" data-act="btFolderRename" data-f="${esc(f)}">이름 변경</button><button type="button" class="btn sm danger" data-act="btFolderDel" data-f="${esc(f)}">삭제</button></li>`).join('') || '<li class="muted">폴더가 아직 없습니다.</li>'}</ul>
    <div class="row gap wrap"><input id="newFolder" class="inp" placeholder="새 폴더 이름" maxlength="20"><button type="button" class="btn sm primary" data-act="btFolderAdd">폴더 추가</button></div></div>`;
  /* ---------- 전략 고르기 창: 이름(굵게)·부제(작게)·맨 오른쪽에 평균 수익 강조 ---------- */
  const shortName = (x) => String(x.name).replace(/ : .*$/, '').replace(/^예시 · /, '');
  const fmtAvg = (v) => '연 ' + (v >= 0 ? '+' : '−') + Math.abs(Math.round(v)) + '%';
  const pickBtn = (list) => {
    const x = list.find((q) => q.id === bt.strategyId), s = x && bookOf(x);
    return `<button type="button" class="spick" data-act="btStratOpen" aria-haspopup="dialog" aria-label="전략 고르기"><span class="spn">${x ? esc(shortName(x)) : '전략 불러오기…'}</span>${s ? `<span class="spa ${headOf(x) >= 0 ? 'up' : 'dn'}">${fmtAvg(headOf(x))}</span>` : ''}<span class="spc" aria-hidden="true">▾</span></button>`;
  };
  const sheetHtml = () => {
    const list = strategies(), nHid = list.filter(isHidden).length, ord = orderedStrats(list.filter(inFolder).filter((x) => bt.showHidden || !isHidden(x) || x.id === bt.strategyId));
    const row = (x) => {
      const s = bookOf(x), on = bt.strategyId === x.id;
      const o = oosOf(x), f = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v))}%`, sub = s ? `최대 낙폭 <b>${f(s[1])}</b> · 2022년까지 연 ${f(s[2])} · 2023년부터 연 ${f(s[3])}${bt.stratSort === 'wins' && o ? ` · 이익 난 종목 ${o[1]}%` : ''}` : '계좌로 굴린 시험값 없음';
      return `<li><button type="button" class="spi ${on ? 'on' : ''}" data-act="btStratChoose" data-id="${esc(x.id)}"><span class="spl"><span class="spt">${esc(shortName(x))}</span>${A.edgeMark ? A.edgeMark(x.id, true) : ''}<span class="sps">${x.folder && bt.folder === '*' ? esc(x.folder) + ' · ' : ''}${sub}</span>${A.edgeReg ? A.edgeReg(x.id) : ''}</span><span class="spr ${s ? (headOf(x) >= 0 ? 'up' : 'dn') : 'na'}"><b>${s ? fmtAvg(headOf(x)) : '—'}</b><small>${s ? '계좌 기준' : ''}</small></span></button></li>`;
    };
    return `<div class="spsheet"><div class="sphead"><h3>전략 고르기</h3><button type="button" class="btn sm" data-act="closeModal">닫기</button></div>
      <div class="spsort" role="group" aria-label="정렬">${SORTS_ST.map(([v, l]) => `<button type="button" class="chip ${(bt.stratSort || 'grade') === v ? 'on' : ''}" data-act="btSortSet" data-v="${v}">${l}</button>`).join('')}</div>
      ${foldersOf().length ? `<div class="spsort fold" role="group" aria-label="폴더">${[['*', '전체'], ...foldersOf().map((f) => [f, f])].map(([v, l]) => `<button type="button" class="chip ${bt.folder === v ? 'on' : ''}" data-act="btSheetFolder" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>` : ''}
      ${SM.EX_BOOK && SM.EX_BOOK._hold ? `<p class="hint spnote">오른쪽 숫자는 <b>1,000만 원 계좌 하나로 굴렸을 때</b>의 연 수익률입니다(2017-12~2026-12, 20종목 같은 비중, 비용 포함). 가상 계좌와 같은 방식이라, 칸이 없어 못 산 종목은 다음 날 신호가 또 있으면 다시 후보가 됩니다. 추첨 운에 따라 몇 %p씩 달라질 수 있습니다. 비교 기준은 같은 종목을 똑같은 금액씩 사서 들고 해마다 비중만 다시 맞춘 것입니다. 지금까지 살아남은 종목만 써서 모두 실제보다 좋게 나온 값이고, 앞으로를 보장하지 않습니다.</p><p class="hint keep sphold">비교: 전략 없이 똑같이 나눠 들고만 있어도 <b>연 +${SM.EX_BOOK._hold[0]}%</b> · 낙폭 −${Math.abs(SM.EX_BOOK._hold[1])}%${A.edgeNow && A.edgeNow() ? `<br><span class="regnow">${A.edgeNow()}</span>` : ''}</p>` : ''}
      <ul class="splist">${ord.map(row).join('') || `<li class="muted">${list.some(inFolder) ? '이 폴더의 전략은 모두 숨겨져 있습니다. 아래 버튼을 누르면 볼 수 있습니다.' : '이 폴더에는 전략이 없습니다.'}</li>`}</ul>${nHid ? `<div class="btns"><button type="button" class="btn sm" data-act="btShowHidden">${bt.showHidden ? '숨긴 전략 감추기' : `숨긴 전략 ${nHid}개도 보기`}</button></div>` : ''}</div>`;
  };
  const sheetRefresh = () => { const b = document.querySelector('.spsheet'); if (b) { const top = b.querySelector('.splist') ? b.querySelector('.splist').scrollTop : 0; b.outerHTML = sheetHtml(); const l = document.querySelector('.spsheet .splist'); if (l) l.scrollTop = top; } };
  A.sheetRefresh = sheetRefresh; /* 등급을 읽은 뒤 다시 정렬(ui-edge.js) */
  A.changeHandlers.btFolderPick = (el) => { if (el.value !== '__new') return; const nm = cleanFolder(prompt('새 폴더 이름')); if (!nm) { A.render(); return; } const stt = A.getState(); if (!foldersOf().includes(nm)) { stt.stratFolders.push(nm); A.save(); } A.render(); const sel = document.getElementById('stratFolder'); if (sel) sel.value = nm; };
  const folderSelect = (cur) => `<select id="stratFolder" class="inp" data-change="btFolderPick" aria-label="저장할 폴더"><option value="" ${!cur ? 'selected' : ''}>폴더 없음</option>${foldersOf().map((f) => `<option value="${esc(f)}" ${cur === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}<option value="__new">＋ 새 폴더…</option></select>`;
  const stratNote = (list) => { const x = list.find((q) => q.id === bt.strategyId); return x && x.note ? `<details class="stratnote"><summary>전략 설명 · 시험값</summary><p class="hint">${esc(x.note)}</p></details>` : ''; }; // 길어서 기본은 접어 둠
  A.renderers.btMain = function () {
    seedStrategies();
    if (!repo.loaded && !repo.loading) setTimeout(() => A.btRepoInit(), 0);
    const ds = allDS(), keys = Object.keys(ds), cur = curDS(), c = bt.cfg;
    const rangeTxt = cur ? `${cur.data.d[0]} ~ ${cur.data.d[cur.data.d.length - 1]} (${cur.data.d.length}일)` : '';
    const st = strategies();
    const imp = bt.imp;
    const importBlock = `<p class="hint">일봉 CSV 파일이나 복사한 표를 읽습니다. 데이터는 이 기기에만 저장됩니다.</p>
      <div class="row gap wrap"><label class="btn file">${ic('download')}파일 선택 (여러 개 가능)<input type="file" multiple accept=".csv,.txt,.tsv,text/csv,text/plain" data-change="btFiles" hidden></label><button class="btn" type="button" data-act="btRepo">${ic('stocks')}자동 수집 데이터를 내 기기에 복사</button>
        <label class="mini">제목 줄 번호<input class="inp" data-btimp="headerLine" value="${esc(imp.headerLine)}" inputmode="numeric" placeholder="자동" style="width:90px"></label></div>
      <label>또는 여기에 붙여 넣기<textarea data-btimp="text" rows="4" placeholder="날짜,시가,고가,저가,종가,거래량&#10;2025-01-02,...">${esc(imp.text)}</textarea></label>
      <div class="btns"><button class="btn primary" data-act="btAnalyze">읽기</button>${imp.an ? '<button class="btn" data-act="btImpCancel">취소</button>' : ''}</div>
      ${imp.an ? impPanel() : ''}
      <div id="dsWarn">${bt.warn.map((w) => `<p class="hint warn">${ic('alert')} ${esc(w)}</p>`).join('')}</div>`;
    const seg = (k, items, v) => `<select data-change="btTop" data-k="${k}" data-seg>${opts(items, v)}</select>`;
    return `<div class="sim">
    <h3 class="sim-h">① 종목과 기간</h3>
    <section class="card">
      ${keys.length ? `<div class="ios-list">
        <label class="ios-row"><span>데이터</span><span class="rowr"><select class="inp" data-change="btDS">${dsSelectOptions(ds, keys)}</select></span></label>
        ${cur ? `<div class="ios-row"><span>기간</span><span class="rowr muted">${rangeTxt}</span></div>` : ''}
      </div>
      ${cur ? rangeChips(cur) : ''}
      <div class="grid2"><label>시작일<input type="date" data-btc="from" value="${c.from}"></label><label>종료일<input type="date" data-btc="to" value="${c.to}"></label></div>
      ${bt.datasetId && !cur && isRepoId(bt.datasetId) ? '<p class="hint">저장소에서 불러오는 중…</p>' : ''}${cur && cur.repo ? `<p class="hint">${ic('info')} ${repoNote(cur)}</p>` : ''}${dataInfoCard(cur)}` : '<p class="muted">불러온 데이터가 없습니다. 아래 “데이터 불러오기”에서 자동 수집 시세를 복사하거나 CSV 파일을 읽으세요.</p>'}
      <details class="box" data-bt-open="mgr" ${(bt.open.mgr != null ? bt.open.mgr : !keys.length) ? 'open' : ''}><summary>데이터 불러오기 · 관리 <small class="muted">(CSV·붙여 넣기·자동 수집)</small></summary>
        ${importBlock}
        ${A.getState().stocks.length ? `<h4>내 종목에 데이터 연결</h4>${stockPickHtml()}` : ''}
        ${repo.list.length ? `<div class="row gap wrap"><button class="btn sm" type="button" data-act="btRepoRefresh">${ic('download')}저장소 새로고침</button></div>` : ''}
        ${cleanupHtml(ds, keys)}
      </details>
    </section>
    <h3 class="sim-h">② 전략 <small>저장된 전략을 불러오거나 조건을 직접 조합</small></h3>
    <section class="card">
      <div class="stratsave" aria-label="전략 저장·불러오기">
        ${folderChips(st)}
        <div class="stratbar stratpick">${pickBtn(st)}</div>
        <div class="stratbar stratname"><input id="stratName" class="inp" placeholder="전략 이름" aria-label="전략 이름" value="${esc((st.find((x) => x.id === bt.strategyId) || {}).name || '')}">${folderSelect(((st.find((x) => x.id === bt.strategyId) || {}).folder) != null ? (st.find((x) => x.id === bt.strategyId) || {}).folder : (bt.folder === '*' ? '' : bt.folder))}<button class="btn sm primary" data-act="btStratSave">저장</button></div>
        <div class="stratbar stratmore"><button class="btn sm" data-act="btStratNew">＋ 새로 만들기</button>${bt.strategyId ? '<button class="btn sm" data-act="btStratMove" title="전략 내용은 그대로 두고 이름과 폴더만 바꿉니다">이동·이름 변경</button><button class="btn sm danger" data-act="btStratDel">삭제</button>' : ''}</div>
      </div>
      ${stratNote(st)}
      ${versionsHtml(st)}
      ${sgrid(c)}
      ${condBox('entries')}${rulesOf().map((_, k) => condBox('r' + (k + 1))).join('')}${rulesHint()}${condBox('exits')}
      <details class="box"><summary>고급 설정 <small class="muted">(체결 방식 · 수수료 · 기간 분할 검증)</small></summary>
        <div class="ios-list">
          <div class="ios-row stack"><span>체결 방식</span><span class="rowr">${seg('fill', [['nextOpen', '다음 날 시가'], ['close', '당일 종가']], c.fill)}</span></div>
          <div class="ios-row stack"><span>수수료·세금 기준</span><span class="rowr">${seg('market', [['KR', '국내'], ['US', '해외']], c.market)}</span></div>
        </div>
        

      <div class="box2"><label class="chk"><input type="checkbox" data-change="btValidate" ${bt.validate ? 'checked' : ''}> <b>기간 분할 검증</b> — 앞 구간에서 만든 전략이 뒤 구간에서도 통하는지 확인</label>
        ${bt.validate ? `<div class="row gap wrap"><label class="mini">앞 구간 비율 %<input class="inp" data-btsplit="1" value="${bt.splitPct}" inputmode="numeric" style="width:90px"></label><span class="hint">전체 기간의 앞 ${bt.splitPct}%를 “설정용”, 나머지를 “검증용”으로 나눠 각각 돌립니다.</span></div>` : '<p class="hint">조건과 숫자를 마음껏 바꾸다 보면 과거에만 딱 맞는 설정이 만들어지기 쉽습니다. 이 옵션을 켜면 설정하지 않은 구간에서의 결과를 함께 보여줍니다.</p>'}</div>
      </details>
    </section>
    <div class="runbar"><button class="btn primary runbtn" data-act="btRun" ${cur ? '' : 'disabled'}>▶ 시뮬레이션 실행</button></div>
    <div class="btns runrow">${st.filter(inFolder).length ? `<button class="btn" data-act="btCmp" ${cur ? '' : 'disabled'}>${bt.folder === '*' ? '저장된 전략 모두 비교' : `“${esc(bt.folder || '폴더 없음')}” 폴더 전략 비교`} (${st.filter(inFolder).length}개)</button>` : ''}${Object.keys(ds).length > 1 ? `<button class="btn" data-act="btAll" ${bt.allBusy ? 'disabled' : ''}>${bt.allBusy ? '돌리는 중…' : `모든 데이터에 같은 전략 비교 (${Object.keys(ds).length}개)`}</button>` : ''}</div>
    ${bt.result ? `<div id="btResultTop" class="${isStale(bt.resultMeta) ? 'isstale' : ''}">${basisBar(bt.resultMeta, 'btRun')}${resultHtml()}</div>` : ''}${bt.val ? `<div id="btValTop" class="${isStale(bt.resultMeta) ? 'isstale' : ''}">${valHtml()}</div>` : ''}${bt.cmp ? `<div id="btCmpTop" class="${isStale(bt.cmpMeta) ? 'isstale' : ''}">${basisBar(bt.cmpMeta, 'btCmp', '', '저장된 전략 비교')}${cmpHtml()}</div>` : ''}${bt.all ? `<div id="btAllTop" class="${isStale(bt.allMeta) ? 'isstale' : ''}">${basisBar(bt.allMeta, 'btAll', '', '모든 데이터에 같은 전략')}${allHtml()}</div>` : ''}${Object.keys(ds).length > 1 ? `<div id="btPfTop" class="${pf.res && isStale(pf.meta, pfExtra()) ? 'isstale' : ''}">${pf.res ? basisBar(pf.meta, 'btPf', pfExtra(), '포트폴리오') : ''}${pfHtml()}</div>` : ''}${pickerHtml()}</div>`;
  };

  /* ---------- 불러오기 패널(열 지정 · 미리보기 · 저장 위치) ---------- */
  const COL_LABELS = [['date', '날짜'], ['close', '종가'], ['open', '시가'], ['high', '고가'], ['low', '저가'], ['volume', '거래량'], ['adj', '수정종가(선택)'], ['frgn', '외국인 순매수'], ['inst', '기관 순매수'], ['indiv', '개인 순매수']];
  const KIND_TXT = { price: '가격 데이터', flow: '수급 데이터(외국인·기관·개인)', both: '가격 + 수급 데이터', unknown: '형식을 알 수 없음 — 아래에서 열을 지정하세요' };
  function impPreview(imp) {
    const an = imp.an, kind = SM.kindOf(an.cols);
    if (kind === 'price' || kind === 'both') return { kind, build: SM.buildDataset(an.table, an.cols, { useAdj: imp.useAdj, unit: imp.unit }) };
    if (kind === 'flow') {
      const dsAll = loadDS(), tgt = dsAll[imp.destId];
      if (!tgt) return { kind, note: '수급은 기존 가격 데이터에 합칩니다. 먼저 가격 데이터를 저장하거나 아래에서 합칠 데이터를 고르세요.' };
      const m = SM.mergeFlow(tgt.data, an.table, an.cols, { unit: imp.unit });
      return { kind, flow: m, tgt };
    }
    return { kind };
  }
  function impPanel() {
    const imp = bt.imp, an = imp.an, hdr = an.table.header, ds = loadDS(), keys = Object.keys(ds);
    const pv = impPreview(imp), kind = pv.kind;
    const sumTxt = (SM.kindOf(an.cols) !== 'unknown' && Array.isArray(an.cols.instSum) && an.cols.instSum.length) ? `(합산: ${an.cols.instSum.map((j) => hdr[j]).join('+')})` : '(없음)';
    const sel = (k, label) => `<label class="mini">${label}<select class="inp" data-change="btImpCol" data-k="${k}"><option value="-1">${k === 'inst' ? esc(sumTxt) : '(없음)'}</option>${hdr.map((h, i) => `<option value="${i}" ${an.cols[k] === i ? 'selected' : ''}>${i + 1}. ${esc(h || '(빈 칸)')}</option>`).join('')}</select></label>`;
    let summary = '';
    if (pv.build) {
      if (pv.build.error) summary = `<p class="hint warn">${ic('alert')} ${esc(pv.build.error)}</p>`;
      else {
        const d = pv.build.data, mn = Math.min(...d.c), mx = Math.max(...d.c);
        const last = d.d.length - 1, pick = [0, 1, 2, last - 2, last - 1, last].filter((i, j, a2) => i >= 0 && i <= last && a2.indexOf(i) === j);
        const f = (v) => (v == null ? '' : fmtNum(v, Math.abs(v) < 100 ? 2 : 0));
        summary = `<div class="stats-line"><b>${pv.build.count}일</b> · ${d.d[0]} ~ ${d.d[last]} · 종가 ${fmtNum(mn, mn < 100 ? 2 : 0)} ~ ${fmtNum(mx, mx < 100 ? 2 : 0)}${d.frgn || d.inst || d.indiv ? ' · 수급 포함' : ''}</div>
          ${pv.build.warnings.map((w) => `<p class="hint warn">${ic('alert')} ${esc(w)}</p>`).join('')}
          <div class="tablewrap"><table class="mini"><thead><tr><th>날짜</th><th>시가</th><th>고가</th><th>저가</th><th>종가</th><th>거래량</th>${d.frgn ? '<th>외국인</th>' : ''}${d.inst ? '<th>기관</th>' : ''}${d.indiv ? '<th>개인</th>' : ''}</tr></thead><tbody>${pick.map((i) => `<tr><td>${d.d[i]}</td><td>${f(d.o[i])}</td><td>${f(d.h[i])}</td><td>${f(d.l[i])}</td><td>${f(d.c[i])}</td><td>${f(d.v[i])}</td>${d.frgn ? `<td>${f(d.frgn[i])}</td>` : ''}${d.inst ? `<td>${f(d.inst[i])}</td>` : ''}${d.indiv ? `<td>${f(d.indiv[i])}</td>` : ''}</tr>`).join('')}</tbody></table></div><p class="hint">처음 3일과 마지막 3일입니다. 증권사 화면과 같은 날짜의 값이 맞는지 한두 개는 직접 대조하세요.</p>`;
      }
    } else if (pv.flow) {
      summary = pv.flow.error ? `<p class="hint warn">${ic('alert')} ${esc(pv.flow.error)}</p>` : `<div class="stats-line"><b>${pv.flow.matched}일</b>이 가격 데이터와 맞았습니다${pv.flow.unmatched ? ` · 가격 데이터에 없는 날짜 ${pv.flow.unmatched}일은 제외` : ''}${pv.flow.missing ? ` · 수급이 비는 거래일 ${pv.flow.missing}일` : ''}</div>`;
    } else if (pv.note) summary = `<p class="hint warn">${ic('alert')} ${esc(pv.note)}</p>`;
    const canNew = kind === 'price' || kind === 'both';
    const dest = canNew ? imp.dest : 'merge';
    const mergeSel = keys.length ? `<select class="inp" data-change="btImpDest" data-k="destId" style="max-width:260px">${opts(keys.map((k) => [k, dsLabel(k, ds[k])]), imp.destId)}</select>` : '<span class="muted">(저장된 데이터 없음)</span>';
    return `<div class="box"><b>읽은 결과: ${KIND_TXT[kind]}</b> <small class="muted">· ${an.table.rows.length}행${imp.fileNames.length > 1 ? ` · 파일 ${imp.fileNames.length}개` : ''}${an.fromSaved ? ' · 이전에 지정한 열 설정을 불러왔습니다' : ''}</small>
      <div class="colgrid">${COL_LABELS.map(([k, l]) => sel(k, l)).join('')}</div>
      ${(an.cols.frgn >= 0 || an.cols.inst >= 0 || an.cols.indiv >= 0 || (an.cols.instSum && an.cols.instSum.length)) ? (() => { const det = imp.unit === 'krwToShares' ? 'shares' : (pv.build && pv.build.data && pv.build.data.flowUnit) || (pv.flow && pv.flow.unit) || 'shares'; return `<label class="mini">수급 값의 단위<select class="inp" data-change="btImpUnit" style="max-width:260px"><option value="" ${imp.unit === '' ? 'selected' : ''}>자동 판단 (지금: ${det === 'krw' ? '금액(원)' : '수량(주)'})</option><option value="shares" ${imp.unit === 'shares' ? 'selected' : ''}>수량(주)</option><option value="krw" ${imp.unit === 'krw' ? 'selected' : ''}>금액(원) 그대로</option><option value="krwToShares" ${imp.unit === 'krwToShares' ? 'selected' : ''}>금액(원) → 수량(주)으로 환산해 저장 (종가 기준)</option></select></label>${det === 'krw' ? '<p class="hint">금액 단위 수급은 시뮬레이션 조건의 기준값도 <b>원</b>으로 입력해야 합니다. (예: 10억 원 = 1000000000) 자동 수집(네이버, 주 단위)과 한 데이터에 이어 쓰려면 위에서 “수량(주)으로 환산”을 고르세요.</p>' : imp.unit === 'krwToShares' ? '<p class="hint">금액을 그날 종가로 나눠 주 수로 바꿉니다. 실제 체결가와 종가가 달라 대략 1% 이내의 오차가 있습니다.</p>' : ''}`; })() : ''}
      ${an.cols.adj >= 0 ? `<label class="chk"><input type="checkbox" data-change="btImpAdj" ${imp.useAdj ? 'checked' : ''}> 수정종가 기준으로 시/고/저/종가 보정</label>` : ''}
      ${summary}
      ${kind !== 'unknown' ? `<h4>저장 위치</h4>
        ${imp.autoNote ? `<p class="hint">${ic('bulb')} ${esc(imp.autoNote)}</p>` : '<p class="hint">같은 종목의 다른 기간 데이터라면 “기존 데이터에 이어붙이기”를 선택하세요.</p>'}
        ${canNew ? `<label class="chk"><input type="radio" name="impDest" value="new" data-change="btImpDest" data-k="dest" ${dest === 'new' ? 'checked' : ''}> 새 데이터로 저장</label>
        ${dest === 'new' ? `<div class="grid2"><label>데이터 이름<input class="inp" data-btimp="name" value="${esc(imp.name)}" placeholder="예: 한국전력"></label><label>시장 (수수료율 기준)<select class="inp" data-change="btImpDest" data-k="market" data-seg>${opts([['KR', '국내'], ['US', '해외']], imp.market)}</select></label><label>연결할 종목 <small class="muted">(선택)</small><select class="inp" data-change="btImpDest" data-k="stockId">${stockOptions(imp.stockId)}</select></label></div>` : ''}` : ''}
        <label class="chk"><input type="radio" name="impDest" value="merge" data-change="btImpDest" data-k="dest" ${dest === 'merge' ? 'checked' : ''} ${keys.length ? '' : 'disabled'}> 기존 데이터에 ${kind === 'flow' ? '수급 합치기' : '이어붙이기(같은 날짜는 새 값으로 덮어씀)'}</label>
        ${dest === 'merge' ? `<div class="row gap wrap">${mergeSel}</div>` : ''}
        <div class="btns"><button class="btn primary" data-act="btImpSave">저장</button></div>` : ''}</div>`;
  }

  function valCard(name, r, cur, kind) { // 기간 분할 검증의 구간 카드
    if (r.error) return `<div class="valcard ${kind}"><div class="vh"><span class="vtag">${name}</span></div><p class="muted">${esc(r.error)}</p></div>`;
    const s = r.summary, rc = (v) => (v == null ? 'off' : v >= 0 ? 'up' : 'down');
    return `<div class="valcard ${kind}"><div class="vh"><span class="vtag">${name}</span><small class="muted">${esc(r.cfg.from)} ~ ${esc(r.cfg.to)}</small></div>
      <div class="vbig ${s.total >= 0 ? 'upc' : 'downc'}">${money(s.total, cur)}</div>
      <div class="s2"><span class="chip ${rc(s.retOnPeak)}">수익률 ${pct(s.retOnPeak)}</span><span class="chip ${s.bh ? rc(s.bh.ret) : 'off'}">단순 보유 ${s.bh ? pct(s.bh.ret) : '-'}</span><span class="chip off">매수 ${s.buyCount} / 청산 ${s.closed}</span><span class="chip off">최대 낙폭 ${fmtMoney(s.mdd, cur)}</span></div></div>`;
  }
  function valHtml() {
    const v = bt.val, cur = bt.cfg.market === 'US' ? 'USD' : 'KRW';
    const a = v.a, b = v.b;
    let msg = '';
    if (!a.error && !b.error && a.summary.retOnPeak != null && b.summary.retOnPeak != null) {
      const ba = a.summary.bh ? a.summary.bh.ret : null, bb = b.summary.bh ? b.summary.bh.ret : null;
      msg = `설정 구간 수익률 ${fmtPct(a.summary.retOnPeak)}${ba != null ? ` (단순 보유 ${fmtPct(ba)})` : ''} → 검증 구간 ${fmtPct(b.summary.retOnPeak)}${bb != null ? ` (단순 보유 ${fmtPct(bb)})` : ''}. `;
      msg += (a.summary.retOnPeak > 0 && b.summary.retOnPeak <= 0) ? '설정 구간에서는 이익이었지만 검증 구간에서는 이익이 나지 않았습니다. 과거에 맞춘 설정일 수 있습니다.' : (b.summary.retOnPeak > 0 && (bb == null || b.summary.retOnPeak > bb)) ? '검증 구간에서도 이익이고 단순 보유보다 높았습니다. 그래도 구간이 한 번뿐이라 다른 종목·기간에서도 확인하세요.' : '두 구간의 결과를 단순 보유와 함께 비교해서 판단하세요.';
    }
    const good = !a.error && !b.error && b.summary.retOnPeak != null && b.summary.retOnPeak > 0, bad = !a.error && !b.error && a.summary.retOnPeak > 0 && b.summary.retOnPeak <= 0;
    return `<section class="card" data-tone="emerald"><h2>기간 분할 검증</h2><div class="valgrid">${valCard('설정용 (앞)', a, cur, 'train')}<div class="valarrow" aria-hidden="true">→</div>${valCard('검증용 (뒤)', b, cur, 'test')}</div><p class="verdict ${good ? 'good' : bad ? 'bad' : ''}">${msg}</p></section>`;
  }
  // 모든 데이터(종목)에 지금 전략을 돌려 한 표로: 총손익·최대 투입금·수익률·단순 보유·앞/뒤 기간 분할
  /* ---------- 포트폴리오 백테스트: 같은 전략을 여러 종목에 돌리되 하나의 자금·동시 보유 한도로 ---------- */
  /* ---------- 결과가 어떤 종목·전략·설정으로 만든 것인지 표시하고, 실행 뒤 설정이 바뀌면 알림 ---------- */
  const cfgSig = () => JSON.stringify(bt.cfg) + '|' + bt.datasetId + '|' + (bt.validate ? bt.splitPct : '');
  function metaNow(extra) { // 지금 선택된 종목·전략·기간·체결 설정의 요약(실행 시점에 저장)
    const ds = (allDS()[bt.datasetId]) || {}, c = bt.cfg, sv = strategies().find((x) => x.id === bt.strategyId);
    const clean = (o) => { const k = clone(o); k.from = ''; k.to = ''; return JSON.stringify(k); };
    let stratName = sv ? String(sv.name).replace(/ : .*$/, '').replace(/^예시 · /, '') : '직접 만든 설정';
    if (sv && clean(sv.cfg) !== clean(c)) stratName += ' (수정됨)';
    const d = ds.data ? ds.data.d : null, from = c.from || (d ? d[0] : ''), to = c.to || (d ? d[d.length - 1] : '');
    return { sig: cfgSig() + (extra || ''), ds: String(ds.name || '').replace(/\s*·\s*자동 수집\s*$/, ''), strat: stratName, range: from && to ? `${from} ~ ${to}` : '', fill: c.fill === 'close' ? '당일 종가 체결' : '다음 거래일 시가 체결', slip: num(c.slip, 0) };
  }
  const isStale = (m, extra) => !!m && m.sig !== cfgSig() + (extra || '');
  function basisBar(m, act, extra, label) { // 카드 맨 위 한 줄 + (설정이 바뀌었으면) 다시 실행 띠
    if (!m) return '';
    const st = isStale(m, extra);
    return `<div class="basis ${st ? 'stale' : ''}"><div class="bl"><b>${esc(m.ds || '종목')}</b> · ${esc(m.strat)}<small class="muted"> · ${esc(m.range)} · ${esc(m.fill)}${m.slip ? ` · 슬리피지 ${m.slip}%` : ''}${label ? ' · ' + esc(label) : ''}</small></div>${st ? `<div class="bw"><span>설정이 바뀌었습니다. 아래 결과는 <b>이전 설정</b> 기준입니다.</span><button type="button" class="btn sm primary" data-act="${act}">다시 실행</button></div>` : ''}</div>`;
  }
  const scrollToCard = (id) => setTimeout(() => { const e = document.getElementById(id); if (e) { const y = e.getBoundingClientRect().top + window.scrollY - 56; window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' }); } }, 60); // 눌러서 만든 결과 카드로 바로 이동(고정 머리줄만큼 위 여백)
  const pfExtra = () => '|' + pf.capital + '|' + pf.maxStocks + '|' + pf.perStock;
  const pf = (bt.pf = { capital: 10000000, maxStocks: 3, perStock: 0, busy: false, res: null, n: 0 });
  function pfHtml() {
    const r = pf.res, won = (v) => fmtNum(v, 0) + '원', sgn = (v) => (v >= 0 ? '+' : '') + fmtNum(v, 0) + '원', pc = (v) => (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%';
    let h = `<h3 class="sim-h">포트폴리오 백테스트 <small>지금 전략을 여러 종목에 하나의 자금으로</small></h3><section class="card"><p class="hint">종목마다 따로 돌린 결과를 <b>하나의 자금</b>으로 다시 맞춰 봅니다. 매수일에 현금이 모자라거나 동시 보유 종목 수·종목당 한도를 넘으면 그 순번(매수~매도)을 건너뜁니다. 종목별 합계보다 현실에 가까운 숫자입니다.</p>
      <div class="sgrid sgrid3"><label class="sg"><span>총 자금</span><span class="sgi"><input class="inp" type="number" min="0" step="1000000" inputmode="numeric" data-change="pfCap" value="${pf.capital}"><i>원</i></span></label><label class="sg"><span>동시 보유 종목</span><span class="sgi"><input class="inp" type="number" min="0" step="1" inputmode="numeric" data-change="pfMax" value="${pf.maxStocks}" title="0이면 제한 없음"><i>개</i></span></label><label class="sg"><span>종목당 한도</span><span class="sgi"><input class="inp" type="number" min="0" step="100000" inputmode="numeric" data-change="pfPer" value="${pf.perStock || ''}" placeholder="없음"><i>원</i></span></label></div>
      <div class="btns"><button class="btn primary" data-act="btPf" ${pf.busy ? 'disabled' : ''}>${pf.busy ? '계산 중…' : '포트폴리오로 돌리기'}</button></div>`;
    if (r) {
      if (r.error) return h + `<p class="hint warn">${esc(r.error)}</p></section>`;
      h += `<div class="cards small"><div class="stat"><span>최종 손익 (${esc(r.first)} ~ ${esc(r.last)})</span><b class="${r.total >= 0 ? 'pos' : 'neg'}">${sgn(r.total)}</b><small>총 자금 대비 ${pc(r.ret)}</small></div>
        <div class="stat"><span>최대 손실폭(MDD)</span><b class="neg">${sgn(r.mdd)}</b><small>총 자금 대비 ${pc(r.mddPct)}</small></div>
        <div class="stat"><span>평균 / 최대 투입</span><b>${won(r.avgUse)}</b><small>최대 ${won(r.peakUse)} · 동시 보유 최대 ${r.maxHeld}종목</small></div>
        <div class="stat"><span>체결 / 건너뜀(순번)</span><b>${r.accepted} / ${r.rejected.count}</b><small>현금 부족 ${r.rejected.cash} · 종목 수 한도 ${r.rejected.slots} · 종목당 한도 ${r.rejected.per}</small></div>
        <div class="stat"><span>한도 없이 합산한 손익</span><b>${sgn(r.alone)}</b><small>종목별로 따로 돌린 합계</small></div></div>
        <canvas id="pfChart" class="chart"></canvas>
        <div class="tablewrap"><table class="mini"><thead><tr><th>종목</th><th>순번</th><th>실현</th><th>평가(보유 중)</th><th>합계</th><th>한도 없이 단독</th></tr></thead><tbody>${r.stocks.map((s) => `<tr><td>${esc(s.name)}</td><td>${s.n}</td><td>${sgn(s.pnl)}</td><td>${sgn(s.unrl)}</td><td class="${s.total >= 0 ? 'pos' : 'neg'}">${sgn(s.total)}</td><td>${s.alone == null ? '-' : sgn(s.alone)}</td></tr>`).join('')}</tbody></table></div>
        <p class="hint">각 종목의 순번은 그 종목을 단독으로 돌렸을 때의 매수·매도 시점 그대로이고, 건너뛴 순번은 통째로 빠집니다(건너뛴 뒤 그 종목의 다음 순번 흐름은 다시 계산하지 않음). 평가는 마지막 종가 기준이고 같은 날 여러 종목이 겹치면 목록 순서가 우선입니다. 한 종목의 최대 투입금은 전략 자체 설정을 그대로 따릅니다. 종목 수가 14개 안팎이고 대형주 위주라 결과는 낙관적일 수 있습니다.</p>`;
    }
    return h + '</section>';
  }
  Object.assign(A.changeHandlers, { pfCap: (el) => { pf.capital = Math.max(0, Number(el.value) || 0); }, pfMax: (el) => { pf.maxStocks = Math.max(0, Math.floor(Number(el.value) || 0)); }, pfPer: (el) => { pf.perStock = Math.max(0, Number(el.value) || 0); } });
  A.handlers.btPf = async () => {
    if (pf.busy) return; const settings = A.getState().settings, base = clone(bt.cfg); pf.busy = true; A.render();
    try {
      for (const [, e] of Object.entries(allDS())) if (e.repo && !e.data) { try { await A.btRepoLoad(e.code); } catch (x) { /* 못 읽은 데이터는 제외 */ } }
      const items = [];
      for (const [id, e] of Object.entries(allDS())) {
        if (!e.data || (e.market || 'KR') !== (base.market || 'KR')) continue;
        const cfg = clone(base); cfg.from = bt.cfg.from || ''; cfg.to = bt.cfg.to || '';
        const res = SM.runBacktest(e.data, cfg, settings); if (res.error) continue;
        items.push({ code: e.code || id, name: String(e.name || id).replace(/\s*·\s*자동 수집\s*$/, ''), data: e.data, res, market: e.market || 'KR' });
      }
      pf.meta = metaNow(pfExtra()); pf.res = items.length ? SM.portfolioReplay(items, pf, settings) : { error: '이 전략으로 돌릴 수 있는 데이터가 없습니다(조건·시장 확인).' };
    } catch (e) { pf.res = { error: e.message }; }
    pf.busy = false; A.render(); scrollToCard('btPfTop');
  };
  function allHtml() {
    const a = bt.all, sm = SM.summarizeMulti(a.rows), cur = a.cur, pc = (v) => (v == null ? '-' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`), cl = (v) => (v == null ? '' : v >= 0 ? 'pos' : 'neg');
    const rows = a.rows.map((r) => r.error ? `<tr><td data-label="종목"><span class="v">${esc(r.name)}</span></td><td colspan="8" class="muted">${esc(r.error)}</td></tr>`
      : `<tr><td data-label="종목"><span class="v">${esc(r.name)}</span><small class="muted">${esc(r.range)}</small></td><td data-label="매수"><span class="v">${r.buys}회</span></td><td data-label="사이클"><span class="v">${r.cycles}${r.loss ? ` <small class="neg">손실 ${r.loss}</small>` : ''}</span></td><td data-label="총손익"><span class="v ${cl(r.total)}">${fmtMoney(r.total, cur)}</span></td><td data-label="최대 투입금"><span class="v">${fmtMoney(r.peak, cur)}</span></td><td data-label="수익률"><span class="v ${cl(r.ret)}">${pc(r.ret)}</span></td><td data-label="단순 보유"><span class="v">${pc(r.bh)}</span></td><td data-label="앞 구간"><span class="v ${cl(r.ret1)}">${pc(r.ret1)}</span></td><td data-label="뒤 구간"><span class="v ${cl(r.ret2)}">${pc(r.ret2)}</span></td></tr>`).join('');
    return `<h3 class="sim-h">종목 일괄 비교 <small>지금 전략을 모든 데이터에 같은 조건으로</small></h3><section class="card">
      <div class="cards cards4"><div class="stat"><span>이익 난 종목</span><b>${sm.win} / ${sm.ran}</b><small>총손익 기준</small></div><div class="stat"><span>수익률 중앙값</span><b>${pc(sm.medRet)}</b><small>최대 투입금 대비</small></div><div class="stat"><span>뒤 구간에서도 이익</span><b>${sm.lateWin} / ${sm.tested}</b><small>앞 70%·뒤 30% 분할</small></div><div class="stat"><span>단순 보유보다 나음</span><b>${sm.beatBh} / ${sm.withBh}</b><small>수익률 비교</small></div></div>
      <div class="tablewrap"><table class="cmp"><thead><tr><th>종목</th><th>매수</th><th>사이클</th><th>총손익</th><th>최대 투입금</th><th>수익률</th><th>단순 보유</th><th>앞 구간</th><th>뒤 구간</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="hint warn">설정을 바꿔 가며 여러 번 비교해 가장 좋은 것을 고르면 과거에만 맞춘 설정이 되기 쉽습니다. 종목 수가 적으면 결과가 우연일 수 있습니다.</p></section>`;
  }
  function cmpHtml() {
    const cur = bt.cmpCur || 'KRW';
    return `<section class="card"><h2>전략 비교 <small class="muted">(같은 데이터·기간·체결 방식)</small></h2><div class="tablewrap"><table class="cmp cmps"><thead><tr><th>전략</th><th>매수</th><th>청산/보유</th><th>총 손익</th><th>수익률(최대 투입 대비)</th><th>최대 낙폭</th><th>수수료·세금</th><th>단순 보유</th></tr></thead><tbody>
      ${bt.cmp.map((r) => r.res.error ? `<tr><td>${esc(r.name)}</td><td colspan="7" class="muted">${esc(r.res.error)}</td></tr>` : `<tr><td data-label="전략"><span class="v" title="${esc(r.name)}">${esc(String(r.name).replace(/ : .*$/, '').replace(/^예시 · /, ''))}</span></td><td data-label="매수"><span class="v">${r.res.summary.buyCount}</span></td><td data-label="청산/보유"><span class="v">${r.res.summary.closed}/${r.res.summary.open}</span></td><td data-label="총 손익"><span class="v">${money(r.res.summary.total, cur)}</span></td><td data-label="수익률"><span class="v">${pct(r.res.summary.retOnPeak)}</span></td><td data-label="최대 낙폭"><span class="v">${fmtMoney(r.res.summary.mdd, cur)}</span></td><td data-label="수수료"><span class="v">${fmtMoney(r.res.summary.fees, cur)}</span></td><td data-label="단순 보유"><span class="v">${r.res.summary.bh ? pct(r.res.summary.bh.ret) : '-'}</span></td></tr>`).join('')}
      </tbody></table></div><p class="hint">단순 보유: 전략의 최대 투입금과 같은 금액을 첫 매수일에 한 번에 사서 끝까지 보유했을 때의 수익률입니다. 전략이 이 수치보다 낮다면 그냥 보유하는 편이 나았다는 뜻입니다.</p></section>`;
  }
  function resultHtml() {
    const r = bt.result, s = r.summary, cur = r.cfg.market === 'US' ? 'USD' : 'KRW';
    const data = (allDS()[bt.datasetId] || {}).data;
    if (!data) return '';
    const bh = s.bh, cs = r.cycleStats, hasCyc = cs.count > 0 || !!r.openCycle;
    const verdict = bh ? (s.retOnPeak > bh.ret ? `이 기간에는 전략(${fmtPct(s.retOnPeak)})이 단순 보유(${fmtPct(bh.ret)})보다 높았습니다.` : `이 기간에는 단순 보유(${fmtPct(bh.ret)})가 전략(${fmtPct(s.retOnPeak)})보다 같거나 높았습니다.`) : '매수 신호가 없어 비교할 수 없습니다.';
    const stat = (label, val, sub, cls) => `<div class="stat"><span>${label}</span><b class="${cls || ''}">${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
    return `<h3 class="sim-h">③ 결과 <small>${data.d[r.startIdx]} ~ ${data.d[r.endIdx]}</small></h3>
    <section class="card chartfirst">
      ${rpHtml()}
      ${multiHtml()}
      ${A.chartSection ? A.chartSection(null, `<div id="rpState" class="rp rp-statebox" ${rp.on ? '' : 'hidden'}>${rp.on ? rpStateHtml() : ''}</div><div id="simNext" class="simnext"></div>`) : '<canvas id="btCandle" class="chart"></canvas>'}
      <p class="hint"><b>B</b> 매수 (아래 숫자 = 사이클-순서) · <b>S</b> 전량 매도 (수익률) · <span style="color:#5b21b6;font-weight:700">진보라 점선</span> 평단 · <span style="color:#16a34a;font-weight:700">초록 점선</span> 목표가</p>
    </section>
    <section class="card">
      <div class="cards cards4">
        ${stat('총 손익', money(s.total, cur), `실현 ${s.realized > 0 ? '+' : ''}${fmtMoney(s.realized, cur)} · 평가 ${s.unrealized > 0 ? '+' : ''}${fmtMoney(s.unrealized, cur)}`)}
        ${stat('수익률', pct(s.retOnPeak), '최대 투입금 대비')}
        ${stat('최대 투입금', fmtMoney(s.peakInvested, cur), s.skipped ? `한도로 건너뛴 매수 ${s.skipped}회` : '')}
        ${stat('최대 낙폭', fmtMoney(s.mdd, cur), `최저 누적손익 ${fmtMoney(s.minEq, cur)}`)}
      </div>
      <p class="verdict">${verdict}</p>
      <details class="box"><summary>그 밖의 지표</summary><div class="cards">
        ${stat('단순 보유 수익률', bh ? pct(bh.ret) : '-', bh ? bh.startDate + ' 매수 가정' : '')}
        ${stat('매수 / 청산 / 보유중', `${s.buyCount} / ${s.closed} / ${s.open}`, `${s.winRate != null ? `청산 건 승률 ${(s.winRate * 100).toFixed(0)}%` : ''}${s.avgDays != null ? ` · 평균 보유 ${s.avgDays.toFixed(0)}일` : ''}`)}
        ${stat('수수료·세금 합계', fmtMoney(s.fees, cur), '')}
      </div></details>
      ${goalHtml(r, cur)}
      ${cycleSection(r, cur)}
      <p class="hint warn">과거 결과일 뿐입니다. 다른 종목·기간에서도 확인하세요.</p>
    </section>
    <section class="card"><h4>누적 손익 곡선 <small class="muted">(실현 + 평가)</small></h4><canvas id="btEquity" class="chart"></canvas></section>
    <section class="card"><details class="box" ${hasCyc ? '' : 'open'}><summary><b>청산된 순번</b> <small class="muted">${r.trades.length}건 · 순번(매수 한 건)별 매도 결과</small></summary>${r.trades.length ? `<div class="tablewrap"><table><thead><tr><th>순번</th><th>매수일</th><th>매수가</th><th>매도일</th><th>매도가</th><th>수량</th><th>손익</th><th>수익률</th><th>보유일</th><th>사유</th></tr></thead><tbody>
      ${r.trades.map((t) => `<tr><td data-label="순번"><span class="v">${t.no}번</span></td><td data-label="매수일"><span class="v">${t.buyDate}</span></td><td data-label="매수가"><span class="v">${fmtNum(t.buyPrice, 2)}</span></td><td data-label="매도일"><span class="v">${t.sellDate}</span></td><td data-label="매도가"><span class="v">${fmtNum(t.sellPrice, 2)}</span></td><td data-label="수량"><span class="v">${fmtNum(t.qty, t.qty % 1 ? 2 : 0)}</span></td><td data-label="손익"><span class="v ${t.pnl >= 0 ? 'pos' : 'neg'}">${fmtMoney(t.pnl, cur)}</span></td><td data-label="수익률"><span class="v">${pct(t.ret)}</span></td><td data-label="보유일"><span class="v">${t.days}일</span></td><td data-label="사유"><span class="v">${esc(t.reason || '')}</span></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">청산된 순번이 없습니다 (매도 조건이 없거나 아직 충족되지 않음).</p>'}</details></section>`;
  }
  /* ---------- 재생(리플레이): 고른 구간을 실제 차트처럼 하루씩(또는 한 주씩) 움직여 봅니다 ---------- */
  const rp = bt.rp || (bt.rp = { on: false, sel: false, open: false, playing: false, start: '', end: '', cur: '', speed: 2, unit: 'day', timer: null });
  const rpMonday = (d) => { const t = new Date(d + 'T00:00:00Z'), k = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - k); return t.toISOString().slice(0, 10); };
  function rpData() { const r = bt.result, ds = allDS()[bt.datasetId]; return r && ds && ds.data ? { r, data: ds.data } : null; }
  function rpIdx(date) { const x = rpData(); if (!x) return -1; let t = -1; for (let i = 0; i < x.data.d.length && x.data.d[i] <= date; i++) t = i; return t; }
  function rpInit() { // 결과가 바뀌면 기본 구간: 결과 끝에서 약 3주 전 ~ 끝
    const x = rpData(); if (!x) return; const { r, data } = x, lo = data.d[r.startIdx], hi = data.d[r.endIdx];
    if (!rp.start || rp.start < lo || rp.start > hi) rp.start = data.d[Math.max(r.startIdx, r.endIdx - 15)];
    if (!rp.end || rp.end <= rp.start || rp.end > hi) rp.end = hi;
    if (rp.cur < rp.start || rp.cur > rp.end) rp.cur = rp.start;
  }
  function rpStateHtml() {
    const x = rpData(); if (!x) return ''; const { r, data } = x, st = SM.replayState(r, data, rp.cur), cur = r.cfg.market === 'US' ? 'USD' : 'KRW';
    if (!st) return '<p class="muted">이 날짜 이전 데이터가 없습니다.</p>';
    const ev = st.today.map((e) => (e.t === 'buy' ? `<span class="ev buy">B ${e.label} 매수 ${fmtNum(e.price, 2)} × ${fmtNum(e.qty, 0)}주</span>` : `<span class="ev sell">S 매도 ${fmtNum(e.price, 2)} × ${fmtNum(e.qty, 0)}주 (${fmtMoney(e.pnl, cur)})</span>`)).join('');
    return `<div class="rp-date"><b>${st.date}</b><span>종가 ${fmtNum(st.close, 2)}</span>${st.cyc ? `<span>${st.cyc}사이클 · ${st.buyCount}번째 매수까지</span>` : '<span class="muted">보유 없음</span>'}</div>
      <div class="rp-grid"><div><small>보유</small><b>${st.qty ? fmtNum(st.qty, 0) + '주' : '-'}</b></div><div><small>평단</small><b>${st.avg ? fmtNum(st.avg, 2) : '-'}</b></div><div><small>투입금</small><b>${st.qty ? fmtMoney(st.cost, cur) : '-'}</b></div>
        <div><small>평가손익</small><b class="${st.unrealized >= 0 ? 'pos' : 'neg'}">${st.qty ? fmtMoney(st.unrealized, cur) + (st.avg ? ` (${(((st.close / st.avg) - 1) * 100).toFixed(1)}%)` : '') : '-'}</b></div><div><small>실현손익</small><b class="${st.realized >= 0 ? 'pos' : 'neg'}">${fmtMoney(st.realized, cur)}</b></div><div><small>완료 사이클</small><b>${st.cyclesDone}번</b></div></div>
      ${ev ? `<div class="rp-ev">${ev}</div>` : ''}`;
  }
  function rpInner() {
    const x = rpData(); if (!x) return '';
    const { data } = x, si = rpIdx(rp.start), ei = rpIdx(rp.end), ci = rpIdx(rp.cur);
    if (!rp.on) return `<div class="rp-off">
      <div class="rp-row"><button type="button" class="btn selbtn ${rp.sel ? 'cancel' : ''}" data-act="rpSel" aria-pressed="${rp.sel}">${rp.sel ? '구간 지정 취소' : '<span class="se-ico"><i class="s">S</i><i class="ar">⟷</i><i class="e">E</i></span> 재생 구간 지정'}</button>
        <button type="button" class="btn primary" data-act="rpStart">▶ 재생</button></div>
      <div class="rp-row"><span class="rp-rng"><input type="date" data-rp="start" value="${rp.start}" aria-label="재생 시작일"><i>~</i><input type="date" data-rp="end" value="${rp.end}" aria-label="재생 종료일"></span>
        ${rp.sel ? `<span class="rp-se"><button type="button" class="se s ${rp.pick === 's' ? 'on' : ''}" data-act="rpSetS" aria-pressed="${rp.pick === 's'}" title="누른 뒤 차트에서 시작일을 누르세요">S 지정</button><button type="button" class="se e ${rp.pick === 'e' ? 'on' : ''}" data-act="rpSetE" aria-pressed="${rp.pick === 'e'}" title="누른 뒤 차트에서 종료일을 누르세요">E 지정</button></span>` : ''}</div>
      ${rp.sel ? `<canvas id="rpTimeline" class="rp-tl" aria-label="재생 구간 선택 막대"></canvas><span class="rp-hint">막대의 <b>S</b>·<b>E</b>를 끌거나, <b>S 지정</b>·<b>E 지정</b>을 누른 뒤 차트에서 날짜를 누르세요.</span>` : '<span class="rp-hint">날짜를 넣어 바로 재생하거나, “재생 구간 지정”으로 전체 막대에서 시작·끝을 고르세요.</span>'}</div>`;
    return `<div class="rp-bar">
        <button type="button" class="rpb" data-act="rpRestart" title="처음으로" aria-label="처음으로">⏮</button><button type="button" class="rpb" data-act="rpStep" data-v="-1" title="뒤로" aria-label="한 봉 뒤로">◀</button>
        <button type="button" class="rpb play" data-act="rpPlay" id="rpPlayBtn" aria-label="${rp.playing ? '일시정지' : '재생'}">${rp.playing ? '⏸' : '▶'}</button><button type="button" class="rpb" data-act="rpStep" data-v="1" title="앞으로" aria-label="한 봉 앞으로">▶❘</button>
        <button type="button" class="rpb stop" data-act="rpEnd" title="재생 끝내고 전체 보기">■ 종료</button></div>
      <div class="rp-opts"><span class="rp-se"><button type="button" class="se s ${rp.pick === 's' ? 'on' : ''}" data-act="rpSetS" aria-pressed="${rp.pick === 's'}" title="누른 뒤 차트에서 시작일을 누르세요">S 지정</button><button type="button" class="se e ${rp.pick === 'e' ? 'on' : ''}" data-act="rpSetE" aria-pressed="${rp.pick === 'e'}" title="누른 뒤 차트에서 종료일을 누르세요">E 지정</button></span><span class="chips" aria-label="배속">${[1, 2, 5, 10, 30].map((v) => `<button type="button" class="chip ${rp.speed === v ? 'on' : ''}" data-act="rpSpeed" data-v="${v}">${v}×</button>`).join('')}</span>
        <span class="chips" aria-label="한 번에 움직이는 단위">${[['day', '하루씩'], ['week', '한 주씩']].map(([k, l]) => `<button type="button" class="chip ${rp.unit === k ? 'on' : ''}" data-act="rpUnit" data-v="${k}">${l}</button>`).join('')}</span></div>
      <canvas id="rpTimeline" class="rp-tl" aria-label="재생 구간과 진행 위치(S·E 손잡이를 끌어 구간 수정)"></canvas>
      <input type="range" class="rp-slider" id="rpSlider" data-rp="slider" min="${si}" max="${ei}" value="${ci}" aria-label="재생 위치"><div class="rp-lbl"><span>${data.d[si]}</span><span>${data.d[ei]}</span></div>`;
  }
  /* ---- 구간 선택 타임라인(영상 편집기처럼): 전체 기간의 종가 선 위에 S·E 손잡이를 끌어 재생 구간을 정함 ---- */
  const TL = { L: 12, R: 12, H: 58 };
  function rpDrawTL() {
    const cv = document.getElementById('rpTimeline'), x = rpData(); if (!cv || !x) return;
    const { r, data } = x, s0 = r.startIdx, e0 = r.endIdx, n = e0 - s0 + 1, dpr = window.devicePixelRatio || 1, w = Math.max(200, cv.clientWidth || 300), h = TL.H;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + 'px';
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const css = getComputedStyle(document.body), col = (k, d) => (css.getPropertyValue(k) || d).trim() || d, accent = col('--accent', '#007aff'), muted = col('--muted', '#888');
    const X = (i) => TL.L + ((i - s0) / Math.max(1, n - 1)) * (w - TL.L - TL.R);
    let lo = Infinity, hi = -Infinity; for (let i = s0; i <= e0; i++) { lo = Math.min(lo, data.c[i]); hi = Math.max(hi, data.c[i]); }
    const Y = (v) => 10 + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * (h - 26);
    const iS = Math.max(s0, rpIdx(rp.start)), iE = Math.min(e0, rpIdx(rp.end));
    g.fillStyle = 'rgba(120,120,128,0.10)'; g.beginPath(); if (g.roundRect) g.roundRect(0, 0, w, h, 10); else g.rect(0, 0, w, h); g.fill();
    g.strokeStyle = muted; g.globalAlpha = 0.55; g.lineWidth = 1.2; g.beginPath(); for (let i = s0; i <= e0; i++) { const px = X(i), py = Y(data.c[i]); if (i === s0) g.moveTo(px, py); else g.lineTo(px, py); } g.stroke(); g.globalAlpha = 1;
    // 선택 구간: 음영 + 위아래 굵은 테두리(영상 편집의 트림 막대처럼)
    g.fillStyle = accent; g.globalAlpha = 0.18; g.fillRect(X(iS), 0, Math.max(2, X(iE) - X(iS)), h); g.globalAlpha = 1;
    g.fillStyle = accent; g.fillRect(X(iS), 0, X(iE) - X(iS), 3); g.fillRect(X(iS), h - 3, X(iE) - X(iS), 3);
    g.strokeStyle = accent; g.lineWidth = 1.6; g.beginPath(); for (let i = iS; i <= iE; i++) { const px = X(i), py = Y(data.c[i]); if (i === iS) g.moveTo(px, py); else g.lineTo(px, py); } g.stroke();
    const handle = (xx, label, c) => { g.fillStyle = c; g.beginPath(); if (g.roundRect) g.roundRect(xx - 9, 0, 18, h, 6); else g.rect(xx - 9, 0, 18, h); g.fill(); g.fillStyle = '#fff'; g.font = 'bold 11px -apple-system, "Noto Sans KR", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, xx, h / 2); g.fillRect(xx - 1, 8, 2, 6); g.fillRect(xx - 1, h - 14, 2, 6); };
    handle(X(iS), 'S', '#16a34a'); handle(X(iE), 'E', '#ea580c');
    if (rp.on) { const ic = Math.min(iE, Math.max(iS, rpIdx(rp.cur))); g.strokeStyle = '#ff3b30'; g.lineWidth = 2; g.beginPath(); g.moveTo(X(ic), 0); g.lineTo(X(ic), h); g.stroke(); g.fillStyle = '#ff3b30'; g.beginPath(); g.arc(X(ic), 4, 4, 0, Math.PI * 2); g.fill(); }
    g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillStyle = muted; g.font = '10px -apple-system, "Noto Sans KR", sans-serif';
    g.fillText(data.d[iS].slice(2).replace(/-/g, '.'), Math.min(w - 120, X(iS) + 12), h - 5); g.textAlign = 'right'; g.fillText(data.d[iE].slice(2).replace(/-/g, '.'), Math.max(120, X(iE) - 12), h - 5);
    cv._tl = { s0, e0, n, X }; if (!cv._bound) { cv._bound = true; rpBindTL(cv); }
  }
  function rpBindTL(cv) {
    let drag = null;
    const idxAt = (e) => { const t = cv._tl, rect = cv.getBoundingClientRect(), w = rect.width; return Math.max(t.s0, Math.min(t.e0, t.s0 + Math.round(((e.clientX - rect.left - TL.L) / Math.max(1, w - TL.L - TL.R)) * (t.n - 1)))); };
    cv.addEventListener('pointerdown', (e) => {
      if (!cv._tl) return;
      const t = cv._tl, rect = cv.getBoundingClientRect(), px = e.clientX - rect.left, xs = t.X(rpIdx(rp.start)), xe = t.X(rpIdx(rp.end));
      const ds = Math.abs(px - xs), de = Math.abs(px - xe); drag = ds <= de ? 's' : 'e'; // 가까운 손잡이를 잡음(막대 아무 곳이나 눌러도 가까운 쪽이 이동)
      try { cv.setPointerCapture(e.pointerId); } catch (x) { /* 무시 */ } cv.dispatchEvent(new PointerEvent('pointermove', { clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId }));
    });
    cv.addEventListener('pointermove', (e) => {
      if (!drag) return; const x = rpData(); if (!x) return; const i = idxAt(e), d = x.data.d, gap = 2;
      if (drag === 's') rp.start = d[Math.min(i, rpIdx(rp.end) - gap)]; else rp.end = d[Math.max(i, rpIdx(rp.start) + gap)];
      rpRangeChanged();
    });
    const end = () => { drag = null; }; cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  }
  function rpApplyRange() { if (A.chartRange) { if (rp.sel || rp.on) A.chartRange(rp.start, rp.end); else A.chartRange(null, null); } } // 필요할 때만(구간 지정·재생 중) 차트에 선택 구간 표시
  function rpRangeChanged() { // 구간이 바뀌면 입력칸·타임라인·슬라이더·차트 음영을 맞춤(재생 중에도 가능)
    const a = document.querySelector('[data-rp=start]'), b = document.querySelector('[data-rp=end]'); if (a) a.value = rp.start; if (b) b.value = rp.end;
    const x = rpData();
    if (rp.on && x) { // 재생 위치가 구간 밖으로 나가면 가장자리로 당김(끝 밖이면 거기서 멈춤)
      const ci = rpIdx(rp.cur), si = rpIdx(rp.start), ei = rpIdx(rp.end);
      if (ci > ei) { rp.cur = rp.end; rpStop(); } else if (ci < si) rp.cur = rp.start;
      const sl = document.getElementById('rpSlider'); if (sl) { sl.min = String(si); sl.max = String(ei); }
      const lb = document.querySelector('.rp-lbl'); if (lb) lb.innerHTML = `<span>${x.data.d[si]}</span><span>${x.data.d[ei]}</span>`;
      rpSync();
    } else if (!rp.on) rp.cur = rp.start;
    rpDrawTL(); rpApplyRange();
  }
  function rpPickCancel() { if (rp.pick) { rp.pick = null; if (A.chartPick) A.chartPick(null); rpRefresh(); } }
  function rpPickStart(which) { // S 지정 / E 지정: 누르면 차트가 선택 모드가 되고, 차트에서 누른 날짜가 시작·끝이 됨(같은 버튼을 다시 누르면 취소)
    if (rp.pick === which) return rpPickCancel();
    if (!A.chartPick) return;
    const msg = which === 's' ? '차트에서 시작일(S)을 누르세요' : '차트에서 종료일(E)을 누르세요';
    if (!A.chartPick(which, (d, w) => { rp.pick = null; rpSetFromChart(w, d); }, msg)) return toast('차트가 아직 준비되지 않았습니다', true);
    rp.pick = which; rpRefresh(); toast(msg);
    const c = document.getElementById('chartHost'); if (c && c.scrollIntoView) { const r = c.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) c.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && rp.pick) rpPickCancel(); });
  function rpSetFromChart(which, picked) {
    const x = rpData(); if (!x) return; const date = picked || (A.chartCrossDate && A.chartCrossDate());
    if (!date) return toast('차트에서 날짜를 누르세요', true);
    const { r, data } = x, i = Math.max(r.startIdx, Math.min(r.endIdx, rpIdx(date))), d = data.d;
    if (which === 's') { rp.start = d[i]; if (rpIdx(rp.end) <= i + 1) rp.end = d[r.endIdx]; } else { rp.end = d[i]; if (rpIdx(rp.start) >= i - 1) rp.start = d[r.startIdx]; }
    if (rpIdx(rp.end) - rpIdx(rp.start) < 2) { toast('구간이 너무 짧습니다', true); rp.start = d[Math.max(r.startIdx, rpIdx(rp.end) - 5)]; }
    rpRangeChanged();
  }
  function rpHtml() { rpInit(); return `<details class="rpmenu" id="rpWrap" ${rp.open || rp.on || rp.sel ? 'open' : ''}><summary><b>구간 재생</b> <small>원하는 구간을 골라 실제 차트처럼 재생</small></summary><div class="rp ${rp.on ? 'on' : ''}" id="rpPanel">${rpInner()}</div></details>`; }
  document.addEventListener('toggle', (e) => { if (e.target && e.target.id === 'rpWrap') rp.open = e.target.open; }, true);
  function rpRefresh() { const el = document.getElementById('rpPanel'); if (!el) return; el.classList.toggle('on', rp.on); el.innerHTML = rpInner(); const st = document.getElementById('rpState'); if (st) { st.hidden = !rp.on; st.innerHTML = rp.on ? rpStateHtml() : ''; } rpDrawTL(); }
  function rpSync() { // 재생 중 한 칸: 차트·상태·슬라이더만 갱신(패널 전체를 다시 그리지 않음)
    if (A.chartReveal) A.chartReveal(rp.on ? rp.cur : null);
    const stEl = document.getElementById('rpState'); if (stEl) stEl.innerHTML = rpStateHtml();
    const sl = document.getElementById('rpSlider'); if (sl) sl.value = String(rpIdx(rp.cur));
    rpDrawTL();
  }
  function rpStop() { if (rp.timer) clearInterval(rp.timer); rp.timer = null; rp.playing = false; const b = document.getElementById('rpPlayBtn'); if (b) { b.textContent = '▶'; b.setAttribute('aria-label', '재생'); } }
  function rpNext(dir) { // 다음(또는 이전) 위치의 인덱스
    const x = rpData(); if (!x) return -1; const { data } = x, si = rpIdx(rp.start), ei = rpIdx(rp.end), ci = rpIdx(rp.cur);
    let ni = ci + dir;
    if (rp.unit === 'week') { if (dir > 0) { while (ni < ei && rpMonday(data.d[ni + 1]) === rpMonday(data.d[ni])) ni++; } else { while (ni > si && rpMonday(data.d[ni - 1]) === rpMonday(data.d[ni])) ni--; } }
    return Math.max(si, Math.min(ei, ni));
  }
  function rpTick() {
    const x = rpData(); if (!x || !document.getElementById('rpPanel') || !rp.on) return rpStop();
    const ei = rpIdx(rp.end), ci = rpIdx(rp.cur); if (ci >= ei) { rpStop(); return; }
    rp.cur = x.data.d[rpNext(1)]; rpSync(); if (rpIdx(rp.cur) >= ei) rpStop();
  }
  function rpPlay() { rpStop(); if (rpIdx(rp.cur) >= rpIdx(rp.end)) rp.cur = rp.start; rp.playing = true; rp.timer = setInterval(rpTick, Math.max(25, 900 / rp.speed)); const b = document.getElementById('rpPlayBtn'); if (b) { b.textContent = '⏸'; b.setAttribute('aria-label', '일시정지'); } }
  // 차트의 B·S 원을 누르면: 그 사이클만 펼치고(다른 것은 접음) 그 매수(또는 전량 매도) 줄을 강조하며 화면 가운데로 스크롤
  A.btOpenCycle = (h) => {
    const row = document.querySelector(`tr.cycrow[data-cd="${h.no}"]`) || document.querySelector(`tr.cycrow[data-cd="${h.no}o"]`); if (!row) return;
    const tb = row.parentNode;
    tb.querySelectorAll('tr.cycdet').forEach((d) => { d.hidden = d.dataset.cd !== row.dataset.cd; });
    tb.querySelectorAll('tr.cycrow').forEach((r) => { const on = r === row; r.setAttribute('aria-expanded', String(on)); const ar = r.querySelector('.cycar'); if (ar) ar.textContent = on ? '▾' : '▸'; });
    const det = tb.querySelector(`tr.cycdet[data-cd="${row.dataset.cd}"]`), tr = det && (h.kind === 'S' ? det.querySelector('tr.cycsell, tr.muted') : det.querySelector(`tr[data-seq="${h.seq}"]`));
    tb.querySelectorAll('.hl').forEach((x) => x.classList.remove('hl')); row.classList.add('hl'); if (tr) tr.classList.add('hl');
    setTimeout(() => { row.classList.remove('hl'); if (tr) tr.classList.remove('hl'); }, 2600);
    (tr || row).scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  A.rpReset = () => { rpStop(); rp.on = false; rp.sel = false; }; // 새 결과가 나오면 재생 상태 초기화
  A._rp = rp; // 테스트용
  Object.assign(A.handlers, {
    rpSetS: () => rpPickStart('s'), rpSetE: () => rpPickStart('e'),
    rpSel: () => { rpPickCancel(); rpInit(); rp.sel = !rp.sel; rp.open = true; rpRefresh(); rpApplyRange(); }, // 구간 지정 켜기(전체 막대 표시) / 취소(막대와 차트의 선택 구간이 사라짐)
    rpStart: () => { rpInit(); rp.on = true; rp.cur = rp.start; rpRefresh(); rpApplyRange(); rpSync(); },
    rpEnd: () => { rpPickCancel(); rpStop(); rp.on = false; if (A.chartReveal) A.chartReveal(null); rpRefresh(); rpApplyRange(); },
    rpPlay: () => { if (rp.playing) rpStop(); else rpPlay(); },
    rpRestart: () => { rpStop(); rp.cur = rp.start; rpSync(); },
    rpStep: (el) => { rpStop(); const x = rpData(); if (!x) return; rp.cur = x.data.d[rpNext(+el.dataset.v)]; rpSync(); },
    rpSpeed: (el) => { rp.speed = +el.dataset.v; const was = rp.playing; rpRefresh(); if (was) rpPlay(); },
    rpUnit: (el) => { rp.unit = el.dataset.v === 'week' ? 'week' : 'day'; rpRefresh(); },
  });
  function rpInput(el) {
    const k = el.dataset.rp, x = rpData(); if (!x) return;
    if (k === 'slider') { rpStop(); rp.cur = x.data.d[Math.max(0, Math.min(x.data.d.length - 1, +el.value))]; rpSync(); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(el.value)) return;
    if (k === 'start') rp.start = el.value; else rp.end = el.value;
    const { r, data } = x; if (rp.start < data.d[r.startIdx]) rp.start = data.d[r.startIdx]; if (rp.end > data.d[r.endIdx]) rp.end = data.d[r.endIdx]; if (rp.end <= rp.start) rp.end = data.d[r.endIdx];
    rpRangeChanged();
  }

  /* ---------- 희망 사이클 수익: 한 사이클(첫 매수 → 전량 매도)의 평균 손익이 입력한 금액 근처가 되도록 수량·금액·한도를 같은 배율로 조정 ----------
     금액 단위에서는 매수 금액이 k배면 사이클 손익도 거의 k배(조건·시점은 그대로)이므로, 지금 설정의 사이클 평균 손익으로 배율을 구하고 다시 돌려 실제 값을 확인합니다. */
  const medianOf = (a) => { if (!a.length) return null; const x = a.slice().sort((p, q) => p - q), k = x.length; return k % 2 ? x[k >> 1] : (x[k / 2 - 1] + x[k / 2]) / 2; };
  function cycleNums(res) {
    const cs = res.cycles.map((x) => x.realized), n = cs.length;
    return { n, avg: n ? cs.reduce((a, b) => a + b, 0) / n : null, med: medianOf(cs), worst: n ? Math.min(...cs) : null, peak: res.summary.peakInvested, mdd: res.summary.mdd, buys: res.summary.buyCount, skipped: res.summary.skipped };
  }
  function scaleCfg(cfg, k) { // 수량(기본·추가 규칙)과 최대 투입금을 k배. 주 단위는 정수로 반올림(최소 1주)
    const c = clone(cfg), q = (v) => (c.qtyMode === 'amount' ? Math.round(num(v, 0) * k) : Math.max(1, Math.round(num(v, 1) * k)));
    c.qty = q(c.qty); (c.rules || []).forEach((r) => { r.qty = q(r.qty != null ? r.qty : cfg.qty); });
    if (num(c.maxInvest, 0) > 0) c.maxInvest = Math.round(num(c.maxInvest, 0) * k);
    return c;
  }
  function goalHtml(r, cur) {
    const closed = r.cycles.length; if (!closed) return '';
    const base = cycleNums(r), g = bt.goal, calc = g.calc && g.calc.forResult === r ? g.calc : null;
    const row = (lab, f) => `<tr><td>${lab}</td><td>${f(base)}</td>${calc ? `<td>${f(calc.after)}</td>` : ''}</tr>`;
    const m = (v) => (v == null ? '-' : money(v, cur)), mm = (v) => (v == null ? '-' : fmtMoney(v, cur));
    return `<details class="box goal" data-bt-open="goal" ${bt.open.goal ? 'open' : ''}><summary><b>희망 사이클 수익으로 금액 조정</b> <small class="muted">사이클 평균 ${base.avg == null ? '-' : fmtMoney(base.avg, cur)} (청산 ${closed}개)</small></summary>
      <p class="hint">한 사이클(첫 매수 → 전량 매도)에서 벌고 싶은 대략의 금액을 넣으면, 지금 전략의 사이클 평균 손익을 기준으로 <b>수량·최대 투입금을 같은 배율로</b> 키우거나 줄여 줍니다(조건·매수 시점은 그대로). 정확히 맞지는 않고 과거 평균 기준입니다. 손실도 같은 배율로 커집니다.</p>
      <div class="row gap wrap"><label class="mini">희망 사이클 수익<input id="goalInput" class="inp" inputmode="numeric" value="${esc(g.target)}" placeholder="예: 100000" style="width:130px"><small>${cur === 'USD' ? '달러' : '원'}</small></label><button type="button" class="btn primary" data-act="btGoalCalc">계산</button></div>
      ${calc ? `<p class="goalsum">${calc.err ? `<span class="neg">${esc(calc.err)}</span>` : `배율 <b>×${calc.k.toFixed(2)}</b> → 기본 수량 ${fmtNum(calc.cfg.qty, 0)}${calc.cfg.qtyMode === 'amount' ? '원' : '주'}${(calc.cfg.rules || []).length ? ` · 규칙 수량 ${(calc.cfg.rules || []).map((x) => fmtNum(x.qty, 0)).join(' · ')}` : ''}${num(calc.cfg.maxInvest, 0) > 0 ? ` · 최대 투입금 ${fmtMoney(num(calc.cfg.maxInvest, 0), cur)}` : ''}`}</p>
      ${calc.err ? '' : `<div class="tablewrap"><table class="mini"><thead><tr><th></th><th>지금</th><th>조정 후(다시 돌린 결과)</th></tr></thead><tbody>
        ${row('사이클 평균 손익', (x) => m(x.avg))}${row('사이클 중앙값', (x) => m(x.med))}${row('최악 사이클', (x) => m(x.worst))}${row('최대 투입금', (x) => mm(x.peak))}${row('최대 낙폭', (x) => m(x.mdd))}${row('매수 횟수', (x) => String(x.buys))}
      </tbody></table></div>
      ${calc.after.skipped ? `<p class="hint warn">한도에 막혀 건너뛴 매수가 ${calc.after.skipped}회 있어 목표와 차이가 날 수 있습니다.</p>` : ''}${calc.cfg.qtyMode !== 'amount' ? '<p class="hint">주 단위는 정수로 반올림하고 주가가 달라 오차가 커질 수 있습니다. 금액 단위에서 더 잘 맞습니다.</p>' : ''}
      <p class="hint warn">최악 사이클 손실과 최대 낙폭도 같이 커집니다. 감당 가능한 금액인지 확인하세요.</p>
      <div class="row gap wrap"><button type="button" class="btn primary" data-act="btGoalApply">이 금액으로 적용하고 다시 실행</button></div>`}` : ''}
    </details>`;
  }
  /* ---------- 사이클을 클릭해 보유·관심 종목으로 바로 입력(사용 전략을 함께 기록) ---------- */
  const plainTxt = (h) => String(h == null ? '' : h).replace(/<[^>]+>/g, '');
  function sideText(side, dynOnly) { // 조건식을 한 줄 문장으로(저장용 사본)
    const ex = SM.exprOf(side), walk = (node) => node.items.map((it) => (isLeaf(it) ? plainTxt(condSummary(it)) : `( ${walk(it)} )`)).filter(Boolean).join(node.op === 'OR' ? ' 또는 ' : ' 그리고 ');
    return walk(ex);
  }
  function cfgTexts(cfg) {
    const mainE = sideText(cfg.entries), rules = (cfg.rules || []).map((r, k) => `규칙 ${k + 2}(${fmtNum(num(r.qty, 0), 0)}${cfg.qtyMode === 'amount' ? '원' : '주'}): ${sideText(r)}`);
    return { entries: [mainE ? (rules.length ? `규칙 1(${fmtNum(num(cfg.qty, 0), 0)}${cfg.qtyMode === 'amount' ? '원' : '주'}): ` : '') + mainE : ''].concat(rules).filter(Boolean).join(' / '), exits: sideText(cfg.exits) };
  }
  /* ---------- 보유 종목 매도 신호(기록된 전략의 매도 조건을 수집된 시세로 확인) + 수동 전략 연결 ---------- */
  const sameStrat = (q, s) => !!s && (q.id ? s.id === q.id : s.name === q.name);
  const lotHas = (l, q) => sameStrat(q, SM.lotMain(l)); // 주 전략(첫째)만 — 참고 전략은 매도 신호에 쓰지 않음
  A.stratLots = (st, q) => { // 이 전략에 속한 남은 보유분: 전략이 기록된 매수 + (전략이 하나뿐이면) 기록 없는 매수
    const one = (st.strats || []).length === 1;
    return st.lots.map((l) => ({ l, rem: SM.lotRem(st, l) })).filter((x) => x.rem > 0 && (SM.lotStrats(x.l).length ? lotHas(x.l, q) : one)).map((x) => ({ date: x.l.date, qty: x.rem, price: x.l.price, partDone: x.rem < x.l.qty - 1e-9 }));
  };
  // 매도 후보용: 이 전략으로 기록한 매수 + 전략 기록이 없는 매수(전략이 여럿이어도 포함, untagged 표시). 같은 보유분이 여러 전략의 매도 신호에 같이 뜰 수 있어 문구로 알림
  A.stratLotsAll = (st, q) => st.lots.map((l) => ({ l, rem: SM.lotRem(st, l) })).filter((x) => x.rem > 0 && (SM.lotStrats(x.l).length ? lotHas(x.l, q) : true)).map((x) => ({ date: x.l.date, qty: x.rem, price: x.l.price, untagged: !x.l.strat, partDone: x.rem < x.l.qty - 1e-9 }));
  A.stratSignal = async (st, q) => {
    if (!q.cfg) return { err: '저장된 전략 설정이 없습니다' };
    const lots = A.stratLots(st, q); if (!lots.length) return { none: true };
    const ds = await A.stockDataset(st); if (!ds || !ds.data) return { err: '시세 데이터가 없습니다(자동 수집 대상이거나 연결된 데이터가 필요)' };
    const r = SM.exitSignalsAt(ds.data, q.cfg, lots); return r ? { r, cur: st.market === 'US' ? 'USD' : 'KRW' } : { none: true };
  };
  const sigText = (x) => { // 한 전략의 신호를 문장으로
    if (x.err) return { cls: 'muted', html: esc(x.err) };
    if (x.none) return { cls: 'muted', html: '이 전략으로 보유 중인 매수가 없습니다' };
    const r = x.r, lv = r.levels, f = (v) => fmtNum(v, x.cur === 'USD' ? 2 : 0);
    const parts = [`기준 ${r.asOf} 종가 ${f(r.close)} · 평단 ${f(r.avg)} (${r.close >= r.avg ? '+' : ''}${((r.close / r.avg - 1) * 100).toFixed(1)}%)`];
    if (lv.target != null) parts.push(`목표가 ${f(lv.target)}`); if (lv.stop != null) parts.push(`손절가 ${f(lv.stop)}`); if (lv.trail != null) parts.push(`트레일링 ${f(lv.trail)}`); if (lv.holdLeft != null) parts.push(`보유기간 ${lv.holdLeft > 0 ? lv.holdLeft + '거래일 남음' : '초과'}`);
    if (r.signals.length) return { cls: 'sell', html: `<b>매도 신호</b> ${[...new Set(r.signals.map((s) => esc(s.why + ': ' + s.text)))].join(' · ')}<br><small>${parts.join(' · ')}</small>` };
    return { cls: r.near.length ? 'near' : 'muted', html: `${r.near.length ? '<b>신호 임박</b> ' + r.near.map((n) => esc(n.why) + (n.gap != null ? ` ${n.gap.toFixed(1)}%` : ` ${n.left}거래일`)).join(', ') + '<br>' : '매도 신호 없음 · '}<small>${parts.join(' · ')}</small>` };
  };
  A.fillSignals = async () => { // 홈 카드(한 줄 요약)와 종목 화면(전략별 상세) 자리를 채움
    const st0 = A.getState().stocks;
    for (const el of Array.from(document.querySelectorAll('[data-sig]'))) {
      const st = st0.find((x) => x.id === el.dataset.sig); if (!st) continue;
      const detail = el.dataset.si != null, list = detail ? [(st.strats || [])[Number(el.dataset.si)]].filter(Boolean) : (st.strats || []);
      const res = []; for (const q of list) { let x; try { x = await A.stratSignal(st, q); } catch (e) { x = { err: '시세를 읽지 못했습니다' }; } res.push([q, x]); }
      if (!el.isConnected) continue;
      if (detail) { const t = res[0] && sigText(res[0][1]); el.className = 'sigdet ' + (t ? t.cls : ''); el.innerHTML = t ? t.html : ''; }
      else {
        const hit = res.filter(([, x]) => x.r && x.r.signals.length), nr = res.filter(([, x]) => x.r && !x.r.signals.length && x.r.near.length);
        el.className = 'sline sigline ' + (hit.length ? 'sell' : nr.length ? 'near' : 'muted');
        el.innerHTML = hit.length ? hit.map(([q, x]) => `<b>매도 신호</b> ${esc(q.name)} — ${[...new Set(x.r.signals.map((s) => esc(s.why)))].join(', ')}`).join('<br>') : nr.length ? nr.map(([q, x]) => `<b>신호 임박</b> ${esc(q.name)} — ${x.r.near.map((n) => esc(n.why)).join(', ')}`).join('<br>') : (res.some(([, x]) => x.r) ? '매도 신호 없음' : '');
      }
    }
  };
  /* ---------- 홈 “오늘 할 일”: 매도할 것 + 살 것(한도 반영 주문표) ---------- */
  const todo = (A.todo = { res: null, at: 0, busy: false, view: 'sheet', setOpen: !!window.__recOpen /* 시험에서만 펼친 채 시작 */ }); // view: sheet(합산 주문표) · stock(종목별) · strat(전략별·한도)
  /* ---------- 추천 목록에 점수·순위를 바로: 후보 비교와 같은 계산을 뒤에서 돌려 채움 ---------- */
  const recB = (x) => { if (x.code) return x; const st = A.getState().stocks.find((q) => q.id === x.id); return { code: st ? String(st.code || '').trim() : '', name: x.name, sids: [x.sid].filter(Boolean), hits: [x.sname].filter(Boolean), qty: x.qty, close: x.close }; }; // 매도 후보도 같은 모양으로
  const recItem = (b, date) => { const m = cmp.cache[b.code + '|' + date + '|' + (b.sids || []).join(',')]; return { b, m, sc: m && !m.err ? cmpScore(b, m) : { sc: -1, why: [], parts: null } }; };
  /* 매도 후보의 급한 순서: 손절·트레일링 → 전략의 매도 신호 → 목표·익절 → 보유 기간. 같으면 수익률이 낮은 것부터 */
  const SELL_U = [['손절', 'down', /손절|트레일링/], ['매도 신호', 'neu', /신호 청산|다음 날 시가/], ['목표 도달', 'up', /목표|익절/], ['기간 만료', 'off', /보유기간/]];
  const sellU = (x) => { const w = String(x.text || '').split(' · ').map((q) => q.split(':')[0]).join(' '), i = SELL_U.findIndex((q) => q[2].test(w)); return i < 0 ? 1 : i; };
  A.sellSort = (list) => list.map((x, i) => ({ x, i, u: sellU(x), r: x.avg > 0 ? x.close / x.avg : 1 })).sort((a, b) => a.u - b.u || a.r - b.r || a.i - b.i).map((q) => q.x);
  const recSorted = (list, date) => { const xs = list.map((o) => Object.assign(recItem(recB(o), date), { o })); const RK = cmpRanks(xs); xs.sort((a, c) => cmpVal(cmp.sort, c) - cmpVal(cmp.sort, a)); return { xs, RK }; };
  const recScoreChip = (x) => (x.m && !x.m.err ? `<span class="cm-sc rsc" title="${esc(x.sc.why.join(' · '))}">${fmtSc(x.sc.sc)}<small>/${CMP_MAX}</small></span>` : x.m ? `<span class="cm-sc rsc pend" title="${esc(x.m.err || '')}">점수 없음</span>` : '<span class="cm-sc rsc pend">…</span>');
  const AREA = [['tr', '추세', 20], ['po', '타이밍', 15], ['fl', '수급', 15], ['ea', '실적', 15], ['st', '전략', 10], ['fi', '재무', 10], ['rk', '안정', 10], ['lq', '거래대금', 5], ['ev', '공시', 0]];
  const recWhy = (x) => (x.m && !x.m.err && x.sc.parts ? `<details class="scwhy" data-act="rowNoop"><summary data-act="rowNoop">점수 근거 <small class="muted">${AREA.filter(([k]) => k !== 'ev' || x.sc.parts.ev).map(([k, t, mx]) => `${t} ${fmtSc(x.sc.parts[k])}${mx ? '/' + mx : ''}`).join(' · ')}</small></summary><div>${esc(x.sc.why.join(' · ') || '가점 없음')}</div></details>` : '');
  const recSortBar = () => { const key = cmp.sort, chip = (v, t) => `<button type="button" class="chip ${key === v ? 'on' : 'off'}" data-act="recSort" data-v="${v}">${t}</button>`; return `<div class="chips recsort" role="group" aria-label="정렬">${chip('score', '점수순')}${chip('strat', '전략 성적순')}${chip('flow', '수급순')}${chip('earn', '실적순')}${chip('dd', '낙폭 적은 순')}<button type="button" class="chip ${cmp.hideDone ? 'on' : 'off'}" data-act="recHideDone">산 것 숨김</button></div>`; };
  const recProg = () => `${rs.busy ? `<div class="rsprog" role="progressbar" aria-valuemin="0" aria-valuemax="${rs.total}" aria-valuenow="${rs.done}"><div class="rsbar"><i style="width:${rs.total ? Math.round((rs.done / rs.total) * 100) : 0}%"></i></div><small class="muted">점수 계산 중 ${rs.done}/${rs.total} · 끝난 종목부터 매수 버튼이 풀립니다</small></div>` : ''}`;
  const rs = (A.recRs = { busy: false, done: 0, total: 0, run: 0 }), REC_TIMEOUT = 20000; // 한 종목이 20초 넘게 걸리면 '점수 없음'으로 두고 매수 잠금을 풂
  A.recScoreKick = () => {
    const r = todo.res; if (!r || rs.busy) return; const date = r.date, list = ((r.sheet && r.sheet.buys) || []).concat(r.sells || []).map(recB).filter((b) => b.code);
    const miss = list.filter((b) => !cmp.cache[b.code + '|' + date + '|' + (b.sids || []).join(',')]).slice(0, 80); if (!miss.length) return;
    rs.busy = true; rs.done = 0; rs.total = miss.length; const run = ++rs.run;
    (async () => { let k = 0; for (const b of miss) { if (rs.run !== run) break; const key = b.code + '|' + date + '|' + (b.sids || []).join(','), fail = (t) => { if (!cmp.cache[key]) cmp.cache[key] = { code: b.code, err: t, strat: null, stratAll: [], flow: null, earn: null, pos: null }; };
        try { await Promise.race([cmpOne(b, date), new Promise((ok, no) => setTimeout(() => no(new Error('timeout')), REC_TIMEOUT))]); } catch (e) { fail(e && e.message === 'timeout' ? '시간 초과' : '계산 실패'); } fail('계산 실패'); rs.done++; if (++k % 3 === 0) recRepaint(); }
      rs.busy = false; recRepaint();
      A.scoreLogSave(date, ((r.sheet && r.sheet.buys) || []).map((b) => recItem(b, date)).filter((x) => x.m && !x.m.err)); })();
  };
  const rcOpen = new Set(); /* 추천 매수 후보: 기본은 한 줄 요약, 누르면 펼침(이번 실행 동안 기억) */
  A.handlers.recFold = (el) => { const it = el.closest('.sitem'), c = el.dataset.code; if (!it || !c) return; const on = !rcOpen.has(c); if (on) rcOpen.add(c); else rcOpen.delete(c); it.classList.toggle('open', on); const b = it.querySelector('.rcbtn'); if (b) b.setAttribute('aria-expanded', String(on)); };
  const recRepaint = () => { const el = document.getElementById('todoCard'), a = document.activeElement; if (!el) return; if (a && el.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) { setTimeout(recRepaint, 800); return; } const y = window.scrollY; paintTodo(); window.scrollTo(0, y); };
  const todoHtml = () => {
    const S = A.getState(), set = S.settings, r = todo.res, pf = SM.portfolio(S); flowWait = dsOf().s.state === 'flow';
    const seg = `<div class="seg2 grpseg todoseg" role="tablist" aria-label="보기">${[['sheet', '주문표'], ['stock', '종목별'], ['strat', '전략별·한도']].map(([v, t]) => `<button type="button" class="${todo.view === v ? 'on' : ''}" data-act="todoView" data-v="${v}">${t}</button>`).join('')}</div>`;
    let h = `<section class="card todo"><div class="row between wrap"><h2>오늘 할 일 <small class="muted">${r ? esc(r.date) + ' 종가 기준' : ''}</small></h2><span class="row gap"><button class="btn sm primary" data-act="morningOpen" ${r && !rs.busy ? '' : 'disabled'} title="${rs.busy ? '점수 계산이 끝나면 눌러집니다' : '내일 아침 증권사 앱에 넣을 주문을 가격과 함께 정리'}">☀ 아침 체크리스트${rs.busy ? ' ⏳' : ''}</button></span></div>${r ? A.dataStatHtml() : ''}${A.holidayHtml()}`;
    /* 자주 안 바꾸는 것(보기 전환·후보 범위·정렬·한도·다시 계산)은 한 줄로 접고, 후보를 바로 보이게 */
    const setBox = (inner) => { const open = todo.setOpen || todo.view !== 'sheet', st0 = [todo.view === 'sheet' ? '' : todo.view === 'stock' ? '종목별' : '전략별', r ? (r.scope === 'mine' ? `${r.myCore ? '핵심' : '내'} 전략 ${r.myN}개` : '전체 전략') : '', { score: '점수순', strat: '전략 성적순', flow: '수급순', earn: '실적순', dd: '낙폭 적은 순' }[cmp.sort] || '', cmp.hideDone ? '산 것 숨김' : ''].filter(Boolean).join(' · ');
      return `<details class="recset nofold" ${open ? 'open' : ''}><summary data-act="recSetTog"><b>보기 설정</b> <small class="muted">${esc(st0)}</small></summary>${seg}${inner}<div class="btns"><button class="btn sm" type="button" data-act="todoRefresh" ${todo.busy ? 'disabled' : ''}>${todo.busy ? '계산 중…' : '다시 계산'}</button></div>${regimeHtml()}</details>`; };
    if (todo.view !== 'sheet') return h + setBox('') + `<div id="candCard"></div></section>`; // 종목별·전략별 후보는 같은 카드 안(전략별 후보 계산)
    const al = SM.allocOf(S);
    let low = ''; if (al) h += allocBar(al); else low = `<div class="allocoff"><span><b>살 금액 자동으로 정하기</b><small class="muted">총 투자금만 넣으면 됩니다</small></span><button type="button" class="btn sm primary" data-act="allocOpen">켜기</button></div>`;
    let lim = ''; if (!al) lim = `<div class="sgrid sgrid2"><label class="sg"><span>총 투자 한도</span><span class="sgi"><input class="inp" type="number" min="0" step="100000" inputmode="numeric" data-change="todoBudget" value="${set.todoBudget || ''}" placeholder="제한 없음"><i>원</i></span></label><label class="sg"><span>종목당 한도</span><span class="sgi"><input class="inp" type="number" min="0" step="100000" inputmode="numeric" data-change="todoPer" value="${set.todoPer || ''}" placeholder="제한 없음"><i>원</i></span></label></div>
      <p class="hint keep">보유 매입금 ${fmtNum(pf.costKRW, 0)}원${set.todoBudget ? ` · 남은 한도 ${fmtNum(Math.max(0, set.todoBudget - pf.costKRW), 0)}원` : ''}</p>`;
    if (!r) return h + low + setBox(lim) + `<p class="muted">${todo.busy ? '수집된 시세로 신호를 계산하는 중…' : '자동 수집 데이터가 없거나 아직 읽지 못했습니다.'}</p></section>`;
    const age = r.date ? SM.daysBetween(r.date, todayStr()) : 0;
    if (age > 4) h += `<p class="hint warn">${ic('alert')} 시세가 ${age}일 전(${esc(r.date)})까지만 수집되어 있습니다. 오래된 신호일 수 있습니다.</p>`;
    low = setBox(scopeBar(r) + (r.sells.length || (r.sheet && r.sheet.buys.length) ? recSortBar() : '') + lim) + low; h += recProg(); /* 설정은 후보 아래로 */
    const nxLate = r.sells.length ? '' : A.noExitHtml();
    h += `<h4 class="tsub sell">매도 후보 <small class="muted">${r.sells.length ? r.sells.length + '건' : '해당 없음'}</small> ${r.sells.length ? '<button type="button" class="btn sm" data-act="bulkSellOpen">일괄 매도 기록</button>' : ''}</h4>${nxLate ? '' : A.noExitHtml()}${r.sells.length > 1 ? '<p class="hint keep selhint">급한 순서: 손절 → 매도 신호 → 목표 도달 → 기간 만료</p>' : ''}`;
    const SS = recSorted(r.sells, r.date); { const od = A.sellSort(r.sells); SS.xs.sort((a, b) => od.indexOf(a.o) - od.indexOf(b.o)); } /* 점수순이 아니라 급한 순서 */
    if (r.sells.length) h += `<div class="slist">${SS.xs.map((y) => { const x = y.o; const k = 's:' + x.id + ':' + (x.sid || x.sname), op = rcOpen.has(k), u = SELL_U[sellU(x)], g = (x.close / x.avg - 1) * 100; return `<div class="sitem clk rc rcs mine ${op ? 'open' : ''}" data-act="goStock" data-dt="trade" data-id="${esc(x.id)}"><div class="s1" data-act="recFold" data-code="${esc(k)}"><b>${esc(x.name)}</b><span class="rcret ${g >= 0 ? 'rise' : 'fall'}">${g > 0 ? '+' : ''}${g.toFixed(1)}%</span><button type="button" class="rcbtn" data-act="recFold" data-code="${esc(k)}" aria-expanded="${op}" aria-label="${esc(x.name)} 자세히 보기·접기">▾</button></div><div class="rcsum" data-act="recFold" data-code="${esc(k)}"><span class="rcu ${u[1]}">${u[0]}</span><span class="rcn">${A.rankMark(x.sid)}${esc(String(x.sname || '').replace(/ : .*$/, '').replace(/^예시 · /, '').split(' → ')[0])}</span><span class="rcq">${fmtNum(x.qty, 0)}주</span></div>${mineBadge(mineOf({ id: x.id }))}${cmpRkHtml(SS.RK, y.b.code)}${recWhy(y)}<div class="s2"><span class="chip off">${fmtNum(x.qty, 0)}주</span><span class="chip off">종가 ${fmtNum(x.close, 0)}</span><span class="selsc" title="높을수록 좋은 종목이라는 뜻입니다. 파는 순서가 아닙니다">종목 점수 ${recScoreChip(y)}</span></div><div class="s3">${esc(x.text)} · ${A.rankMark(x.sid)}${esc(x.sname)}${x.loose ? ' · <small class="muted">전략 기록이 없는 매수분 포함</small>' : ''}</div>${rowBtns('sell', { id: x.id, name: x.name, sid: x.sid || '', qty: x.qty, px: x.close, noOwn: 1 })}</div>`; }).join('')}</div>`;
    const sheet = r.sheet;
    h += `<h4 class="tsub buy">매수 후보 <small class="muted">${sheet.buys.length ? (A.buysLeft(todo.res) < sheet.buys.length ? `${A.buysLeft(todo.res)}종목 (이미 산 ${sheet.buys.length - A.buysLeft(todo.res)}종목 제외)` : sheet.buys.length + '종목') : '해당 없음'}</small> </h4>${A.waitHtml(r)}`;
    const BS = recSorted(sheet.buys, r.date), bxs = BS.xs.map((y) => Object.assign(y, { bd: A.buyDone(y.b.code, y.b.qty, r.date) })).filter((y) => !(cmp.hideDone && y.bd.state === 'done')).sort((x, y) => (x.bd.state === 'done') - (y.bd.state === 'done'));
    if (bxs.length < sheet.buys.length && !bxs.length) h += `<p class="muted">후보를 모두 샀습니다(‘산 것 숨김’을 끄면 보입니다).</p>`;
    if (bxs.length) h += `<div class="slist">${bxs.slice(0, todo.more ? 1e9 : 10).map(({ b: b0, bd, m, sc }) => ({ b: byRank(b0), bd, m, sc })).map(({ b, bd, m, sc }) => `<div class="sitem clk rc ${rcOpen.has(b.code) ? 'open' : ''} ${bd.state === 'done' ? 'done' : ''} ${mineOf({ code: b.code }) ? 'mine' : ''}" data-act="sgOpenSim" data-code="${esc(b.code)}" data-sid="${esc((b.sids || [])[0] || '')}" data-sids="${esc((b.sids || []).join(','))}" title="누르면 이 종목의 시뮬레이션 차트로 이동합니다(전략이 여럿이면 체크해서 한 차트에서 겹쳐 볼 수 있습니다)"><div class="s1" data-act="recFold" data-code="${esc(b.code)}"><b>${esc(b.name)}</b>${uniTag(b.code)}${b.held ? ' <span class="chip neu" title="내가 이미 보유한 종목이라 새로 사는 것이 아니라 추가 매수입니다">추가 매수</span>' : ''}<span class="amt">${fmtNum(b.qty, 0)}주 · ${fmtNum(b.amt, 0)}원</span>${recScoreChip({ m, sc })}<button type="button" class="rcbtn" data-act="recFold" data-code="${esc(b.code)}" aria-expanded="${rcOpen.has(b.code)}" aria-label="${esc(b.name)} 자세히 보기·접기">▾</button></div><div class="rcsum" data-act="recFold" data-code="${esc(b.code)}">${bd.state === 'done' || bd.state === 'part' ? A.buyDoneChip(bd) : ''}${A.riskTag(b.code)}${A.evMap[b.code] ? `<span class="chip warnc">⚠ ${esc(A.evMap[b.code])}</span>` : ''}<span>${(b.sids || []).length === b.hits.length ? A.rankMark(b.sids[0]) : ''}${esc(String(b.hits[0] || '').split(' → ')[0])}${b.hits.length > 1 ? ` 외 ${b.hits.length - 1}` : ''}</span>${riskMark(b.sids)}${waitMark(b.sids)}<span class="rcamt">${fmtNum(b.qty, 0)}주 · ${fmtNum(b.amt, 0)}원</span></div>${mineBadge(mineOf({ code: b.code }))}${cmpRkHtml(BS.RK, b.code)}${recWhy({ m, sc })}<div class="s2">${A.buyDoneChip(bd)}${A.riskTag(b.code)}<span class="chip off">종가 ${fmtNum(b.close, 0)}</span><span class="chip neu">전략 ${b.hits.length}개</span>${b.cut ? `<span class="chip warnc">${b.cut}으로 줄임</span>` : ''}</div><div class="s3 sgl">${b.hits.slice(0, 3).map((n, k) => (b.sids || [])[k] && (b.sids || []).length === b.hits.length ? `<button type="button" class="chip neu lnk" data-act="sgOpenSim" data-code="${esc(b.code)}" data-sid="${esc(b.sids[k])}" title="이 전략으로 시뮬레이션 보기">${A.rankMark(b.sids[k], true)}${esc(n)}</button>${riskMark(b.sids[k])}${waitMark(b.sids[k])}` : `<span>${esc(n)}</span>`).join(' ')}${b.hits.length > 3 ? ' 외' + riskMark((b.sids || []).slice(3)) : ''}</div>${rowBtns('buy', { code: b.code, name: b.name, sid: (b.sids || [])[0] || '', sids: b.sids, qty: b.qty, px: b.close, amt: b.amt, av: b.av, noOwn: 1, lock: !m })}</div>`).join('')}</div>`;
    if (bxs.length > 10) h += `<button class="btn sm" data-act="todoMore">${todo.more ? '접기(10종목만)' : `더 보기(${bxs.length - 10}종목 더)`}</button>`;
    h += nxLate + low;
    if (r.uniN) h += `<p class="hint keep">‘넓은 수집’은 시가총액 상위 종목 중 자동 수집에 없는 종목으로, 기본 제공 전략의 후보만 들어 있습니다(${r.uniN}건).</p>`; else if (r.uniOld) h += `<p class="hint keep">넓은 종목 후보는 기준일(${esc(cAll.cand.date)})이 달라 이번에는 넣지 않았습니다.</p>`;
    if (r.blockedN) h += `<p class="hint keep">전략 자체의 보유 한도에 막혀 살 수 없는 신호 ${r.blockedN}건은 제외했습니다.</p>`;
    if (sheet.skipped.length) h += `<p class="hint keep">제외 ${sheet.skipped.length}종목: ${sheet.skipped.slice(0, 8).map((x) => esc(x.name) + '(' + esc(x.reason) + ')').join(', ')}${sheet.skipped.length > 8 ? ' 외' : ''}</p>`;
    h += `<details class="perfbox scorerep"><summary><b>📊 점수 성적표</b> <small class="muted">점수가 실제로 맞았는지 · 기록 ${Object.keys(slogGet().days).length}일</small></summary><div id="scoreRep"><button type="button" class="btn sm" data-act="scoreRep">성적표 계산</button></div></details>`;
    h += `<p class="hint">합계 ${fmtNum(sheet.buys.reduce((a, b) => a + b.amt, 0), 0)}원${sheet.remaining != null ? ` · 주문 후 남는 ${sheet.alloc ? '현금' : '한도'} ${fmtNum(sheet.remaining, 0)}원` : ''}. 체결은 다음 거래일입니다. ${sheet.alloc ? '빈 칸이나 현금이' : '한도가'} 모자라면 날짜와 종목코드로 정한 추첨 순서로 채웁니다(가상 계좌와 같은 방식, 겹친 전략 수는 수익과 관계가 없었습니다). 매도로 생기는 자금은 한도에 더하지 않으며 주문 전 호가를 꼭 확인하세요. 자세한 조건은 시뮬레이션 › 날짜별 신호.</p></section>`;
    return h;
  };
  // 오늘 할 일 카드를 다시 그림(종목별·전략별 보기에서는 안쪽 #candCard 를 채움)
  const paintTodo = () => {
    const el = document.getElementById('todoCard'); if (!el) return; el.innerHTML = todoHtml(); if (A.compactHints) A.compactHints(el); if (todo.view === 'sheet' && todo.res) setTimeout(A.recScoreKick, 0);
    if (todo.view !== 'sheet' && A.paintCand) { cnd.view = todo.view === 'strat' ? 'strat' : 'stock'; A.paintCand(); if (!candSv() && A.fillCandAll) A.fillCandAll(false); else if (candSv() && A.fillCand) A.fillCand(false); }
  };
  A.paintTodo = paintTodo;
  // 홈의 ‘오늘 할 일’ 요약: 매도·매수 건수와 위 3개만. 누르면 종목 상세(전략 차트), 전체는 종목 › 추천
  A.todoSumHtml = () => {
    const r = todo.res, go = '<button type="button" class="btn sm" data-act="stockTab" data-v="rec" data-go="1">전체 보기 ›</button>';
    const head = (t) => `<div class="row between"><h2>오늘 할 일 <small class="muted" data-q="1">${t}</small></h2>${go}</div>`;
    if (!r) return head('') + `<p class="muted">${todo.busy ? '수집된 시세로 신호를 계산하는 중…' : '자동 수집 데이터가 없거나 아직 읽지 못했습니다.'}</p>`;
    const sells = r.sells || [], buys = (r.sheet && r.sheet.buys) || [];
    const age = r.date ? SM.daysBetween(r.date, todayStr()) : 0;
    let h = head(esc(r.date) + ' 종가 기준' + (r.scope === 'mine' ? ` · ${r.myCore ? '핵심 전략' : '내 전략'} ${r.myN}개` : ' · 전체 전략')) + `<div class="tsum"><button type="button" class="tnum sell" data-act="stockTab" data-v="rec" data-go="1"><span>매도 후보</span><b>${sells.length}</b></button><button type="button" class="tnum buy" data-act="stockTab" data-v="rec" data-go="1"><span>매수 후보</span><b>${A.buysLeft(r)}</b>${A.buysLeft(r) < buys.length ? `<small>산 것 ${buys.length - A.buysLeft(r)} 제외</small>` : ''}</button></div>${(() => { const al = SM.allocOf(A.getState()); return al ? `<p class="allocl">한 종목에 <b>${won0(al.per)}</b> · 빈 칸 <b>${al.free}</b>/${al.slots}</p>` : ''; })()}${A.dataStatHtml()}${A.holidayHtml()}`;
    if (age > 4) h += `<p class="hint warn keep">${ic('alert')} 시세가 ${age}일 전(${esc(r.date)})까지만 수집되어 있습니다.</p>`;
    const ns = Math.min(sells.length, buys.length ? 2 : 3), nb = Math.min(buys.length, 3 - ns);
    const rows = sells.slice(0, ns).map((x) => `<button type="button" class="trow sell" data-act="goStock" data-dt="trade" data-id="${esc(x.id)}"><i>매도</i><b>${esc(x.name)}${A.rankMark(x.sid, true)}</b><span>${fmtNum(x.qty, 0)}주</span><em class="${x.close >= x.avg ? 'rise' : 'fall'}">${x.close > x.avg ? '+' : ''}${((x.close / x.avg - 1) * 100).toFixed(1)}%</em></button>`)
      .concat(buys.map((b) => ({ b, bd: A.buyDone(b.code, b.qty, r.date) })).sort((x, y) => (x.bd.state === 'done') - (y.bd.state === 'done')).slice(0, nb).map(({ b, bd }) => `<button type="button" class="trow buy ${bd.state === 'done' ? 'done' : ''}" data-act="sgOpenSim" data-code="${esc(b.code)}" data-name="${esc(b.name)}" data-sid="${esc((b.sids || [])[0] || '')}" data-sids="${esc((b.sids || []).join(','))}"><i>매수</i><b>${stratRisk(b.sids) ? '<span class="rdot" title="내릴수록 크게 사고 손절이 없는 전략">!</span>' : ''}${A.riskTag(b.code, true)}${esc(b.name)}${A.rankMark(A.rankBest(b.sids), true)}</b><span>${fmtNum(b.qty, 0)}주</span><em>${bd.state === 'done' ? '✓ 매수함' : bd.state === 'part' ? `일부 ${fmtNum(bd.bought, 0)}/${fmtNum(b.qty, 0)}` : '≈' + fmtNum(Math.round(b.amt / 1e4), 0) + '만'}</em></button>`));
    if (rows.length) h += `<div class="tlist">${rows.join('')}</div>`; h += A.waitHtml(r, true) + A.noExitHtml(); if (!rows.length && !A.waitHtml(r)) h += '<p class="muted">오늘은 할 일이 없습니다.</p>';
    return h;
  };
  /* 화면에 보일 때만 전략을 순위 순으로(원본 순서는 점수 계산의 이름표라 그대로 둠) */
  const byRank = (b) => { const s = b.sids || []; if (s.length < 2 || s.length !== b.hits.length) return b; const ix = A.rankSort(s.map((id, i) => ({ id, i })), (o) => o.id); return Object.assign({}, b, { sids: ix.map((o) => o.id), hits: ix.map((o) => b.hits[o.i]) }); };
  const paintSum = () => { const el = document.getElementById('todoSum'); if (el) el.innerHTML = A.todoSumHtml(); };
  const loadEvents = async () => {
    const r = todo.res; if (!r) return; const st = await SM.data.status().catch(() => null); if (!st || !st.stocks) return;
    const codes = [...new Set((r.sheet ? r.sheet.buys : []).map((b) => b.code))].slice(0, 40), cut = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10); let changed = false;
    for (const c of codes) { if (c in A.evMap) continue; const ss = st.stocks[c]; if (!ss || !ss.events || !ss.events.ok) { A.evMap[c] = ''; continue; } const j = await SM.data.events(c).catch(() => null), it = ((j && j.items) || []).filter((x) => x.date >= cut).sort((x, y) => (x.date < y.date ? 1 : -1))[0]; A.evMap[c] = it ? `${it.label} ${it.date.slice(5)}` : ''; if (A.evMap[c]) changed = true; }
    if (changed) paintTodo();
  };
  // 자동매매 준비(0단계): 오늘 계산된 매수·매도 신호를 산 것과 상관없이 날마다 기록(전략 설정 버전 포함, 기기 간 동기화)
  A.sigLogRecord = async (r) => {
    const S = A.getState(), verOf = (sid) => { const sv = strategies().find((x) => x.id === sid); return sv && sv.cfg ? SM.cfgVerKeep(S, sv.cfg) : ''; };
    const buys = (r.buys || []).slice().sort((a, b) => !!a.uni - !!b.uni).map((b) => ({ code: b.code, sid: b.sid, px: b.close, qty: b.qty || b.qtyShown, ver: verOf(b.sid) }));
    const sells = (r.sells || []).map((x) => { const st = S.stocks.find((q) => q.id === x.id); return { code: x.code || (st && st.code), sid: x.sid, px: x.close, qty: x.qty, ver: verOf(x.sid) }; });
    try { // 20일 상대강도(소속 시장 지수 대비 %p): 나중에 ‘지수보다 강한 종목만 샀다면?’을 검증하는 재료
      await A.btMarketLoad(); let list = null; try { list = await SM.data.stockList(); } catch (e) { list = null; }
      const mkOf = (code) => { const row = (list || []).find((q) => q && q[0] === code); return row && row[2] === 'Q' ? 'KOSDAQ' : 'KOSPI'; }, memo = new Map();
      for (const x of buys.slice(0, 60).concat(sells)) { const c = String(x.code || '').trim(); if (!c) continue; if (!memo.has(c)) { let v = null; try { const d = repo.cache[c]; v = d && d.data ? SM.rsNow(d.data, mkOf(c), 20) : null; } catch (e) { v = null; } /* 신호 계산 때 이미 읽은 자료만(새로 받지 않음: 안내창·화면 다시 그리기 없음) */ memo.set(c, v); } const v = memo.get(c); if (v != null) x.rs = v; }
    } catch (e) { /* 상대강도 없이 기록 */ }
    if (SM.sigLogAdd(S, r.date, buys, sells)) A.save();
  };
  A.sigLogHtml = () => {
    const S = A.getState(), R = SM.sigLogReport(S), pc = (v) => (v == null ? '-' : (v >= 0 ? '+' : '') + (v * 100).toFixed(2) + '%'), rate = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '-');
    const nm = (k) => { const sv = strategies().find((x) => x.id === k); return sv ? shortName(sv).split(' → ')[0] : (k || '(전략 없음)'); };
    const head = `<h2>📒 신호 기록 <small class="muted">자동매매 준비 · 산 것과 상관없이 날마다</small></h2>`;
    if (!R.days) return `<section class="card" id="sigLogCard">${head}<p class="muted">아직 기록이 없습니다. 종목 › 추천의 신호 계산이 돌 때마다 그날의 매수·매도 신호와 전략 설정 버전이 자동으로 쌓입니다.</p></section>`;
    return `<section class="card" id="sigLogCard">${head}
      <div class="s2 chips"><span class="chip off">${esc(R.first)} ~ ${esc(R.last)} · ${R.days}일</span><span class="chip neu">매수 신호 ${R.buys}건 · 따라 산 것 ${R.followed}건 (${rate(R.followed, R.buys)})</span><span class="chip neu">매도 신호 ${R.sells}건 · 따라 판 것 ${R.sold}건 (${rate(R.sold, R.sells)})</span><span class="chip ${R.slip != null && R.slip > 0.002 ? 'warnc' : 'off'}">신호 종가 대비 체결 ${pc(R.slip)}${R.slipN ? ` (${R.slipN}건)` : ''}</span><span class="chip off">신호 없이 산 매수 ${R.manual.length}건</span></div>
      <div class="sigwrap"><div class="tablewrap"><table class="cytab sigtab"><thead><tr><th>전략</th><th>매수 신호</th><th>따름</th><th>주 전략 일치</th><th>체결 차이</th><th>매도 신호</th><th>따름</th></tr></thead><tbody>${R.bySid.slice(0, 15).map((r) => `<tr><td>${esc(nm(r.sid))}</td><td data-label="매수 신호">${r.buys}</td><td data-label="따라 산 것">${r.followed} <small class="muted">${rate(r.followed, r.buys)}</small></td><td data-label="주 전략 일치">${r.same}</td><td data-label="체결 차이">${pc(r.slipAvg)}</td><td data-label="매도 신호">${r.sells}</td><td data-label="따라 판 것">${r.sold}</td></tr>`).join('')}</tbody></table></div></div>
      ${R.manual.length ? `<details class="perfbox"><summary>신호 없이 산 매수 ${R.manual.length}건</summary><div class="muted">${R.manual.slice(0, 30).map((x) => `${esc(x.name)} ${x.no}번 (${esc(x.date)})`).join(' · ')}</div></details>` : ''}
      <p class="hint keep">‘따름’은 신호 다음 날부터 7일 안에 같은 종목을 실제로 샀거나(팔았거나) 기록한 경우입니다. 따른 비율이 낮은 전략은 자동으로 맡겼을 때 지금 내 성과와 달라질 수 있습니다. 매수 기록에는 그때의 전략 설정 버전(v…)이 함께 남습니다.</p>
      <div class="btns"><button type="button" class="btn sm" data-act="sigLogExport">${ic('download')}신호·매매 기록 내보내기(JSON)</button></div></section>`;
  };
  A.handlers.sigLogExport = () => {
    const S = A.getState(), lots = [], sales = [];
    for (const st of S.stocks) { for (const l of st.lots || []) lots.push({ code: st.code, name: st.name, no: l.no, date: l.date, price: l.price, qty: l.qty, strats: SM.lotStrats(l).map((x) => ({ id: x.id, name: x.name, ver: x.ver || '' })), sig: l.sig || null }); for (const x of st.sales || []) sales.push({ code: st.code, name: st.name, date: x.date, price: x.price, qty: x.qty, pnl: x.pnlKRW, reason: x.reason || '', lots: (x.lines || []).map((ln) => ln.lotNo) }); }
    const data = { app: 'stock-manager', kind: 'signal-log', v: 1, exportedAt: new Date().toISOString(), sigLog: S.sigLog, cfgVers: S.cfgVers, strategies: S.strategies.map((x) => ({ id: x.id, name: x.name, ver: x.cfg ? SM.cfgVer(x.cfg) : '' })), lots, sales };
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' })); a.download = `신호기록_${todayStr()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    toast('신호·매매 기록을 내보냈습니다');
  };
  /* 주문표: ‘내 전략’ 범위면 내 전략 신호만(넓은 종목 후보 포함), 내 전략이 하나도 없으면 전체로 */
  const sheetOf = (S, r) => {
    const held = new Set(S.stocks.filter((x) => !x.watch && SM.stockSummary(x, S.settings).qty > 0).map((x) => String(x.code || '').trim())), my = A.myStrats(), raw = r.rawBuys || [];
    r.scope = A.candScope() === 'mine' && my.ids.size ? 'mine' : 'all'; r.myN = my.ids.size; r.myManual = my.manual; r.myCore = !!my.core; r.allN = new Set(raw.map((b) => b.code)).size;
    const src = r.scope === 'mine' ? raw.filter((b) => my.ids.has(b.sid)) : raw; r.mineN = new Set(raw.filter((b) => my.ids.has(b.sid)).map((b) => b.code)).size;
    const al = SM.allocOf(S); if (al) { al.bought = new Map(); for (const b of src) if (!al.bought.has(b.code)) al.bought.set(b.code, A.buyDone(b.code, 1, r.date).bought); return SM.buildOrderSheet(src, { date: r.date, held, alloc: al }); }
    return SM.buildOrderSheet(src, { date: r.date, budget: S.settings.todoBudget, per: S.settings.todoPer, invested: SM.portfolio(S).costKRW, held });
  };
  const scopeBar = (r) => {
    const sc = A.candScope(), core = !!r.myCore, chip = (v, t) => `<button type="button" class="chip ${sc === v ? 'on' : 'off'}" data-act="candScope" data-v="${v}">${t}</button>`;
    const tip = A.qtip ? A.qtip(`<b>${core ? '핵심 전략' : '내 전략'}</b>: ${core ? '한 계좌로 굴린 시험에서 수익과 낙폭이 가장 고르게 좋았던 주도주 전략(급한 눌림 · 60일 신고가 · 1년 강세)' : r.myManual ? '직접 고른 전략' : '내 종목에 연결·매수 기록에 쓰인 전략(자동, 가상 계좌에서 시험 중인 전략은 제외)'} ${r.myN}개의 매수 신호만 셉니다. 홈 탭 배지 숫자도 이 기준입니다.<br><b>전체</b>: 기본 제공 전략 모두 + 넓은 종목(시가총액 상위) 후보.<br>매도 후보는 범위와 관계없이 내 보유 종목만 나옵니다.`, 'q', '후보 범위 안내') : '';
    return `<div class="scoperow"><div class="chips" role="group" aria-label="매수 후보 범위">${chip('mine', `${core ? '핵심 전략' : '내 전략'} ${r.myN}개 <b>${r.mineN}</b>`)}${chip('all', `전체 <b>${r.allN}</b>`)}</div><button type="button" class="btn sm" data-act="myStratPick">내 전략 고르기</button>${core && sc === 'mine' ? '' : '<button type="button" class="btn sm" data-act="coreUse">핵심 3개로 보기</button>'}${tip}</div>${sc === 'mine' && core ? '<p class="hint keep"><b>핵심 전략</b> 후보만 보여 줍니다. 나머지 전략은 참고용이며, 쓰려면 ‘내 전략 고르기’에서 고르세요.</p>' : ''}`;
  };
  /* 매도 후보는 계산 뒤에 판 수량을 바로 뺌(다시 계산할 때까지 기다리지 않음). 매도 기록을 지우면 다시 나옴 */
  const remOf = (id) => { const st = A.getState().stocks.find((q) => q.id === id); return st && !st.watch ? (st.lots || []).reduce((a, l) => a + SM.lotRem(st, l), 0) : 0; };
  const liveSells = (r) => { const src = A.sellSort(r.sells || []).map((x) => ({ x, rem: remOf(x.id) }));
    Object.defineProperty(r, 'sells', { configurable: true, enumerable: true, get: () => src.map(({ x, rem }) => { const now = remOf(x.id), q = Math.min(now, x.qty - Math.max(0, rem - now)); return q > 1e-9 ? (q === x.qty ? x : Object.assign({}, x, { qty: q })) : null; }).filter(Boolean) }); return r; };
  A.liveSells = liveSells;
  A.fillTodo = async (force) => {
    const el = document.getElementById('todoCard'); // 홈이 아닌 화면(종목 보드)에서도 계산만 하도록 요소가 없어도 진행
    if (!todo.res || force || Date.now() - todo.at > 300000) {
      if (todo.busy) { paintTodo(); return; }
      todo.busy = true; paintTodo(); paintSum();
      try {
        const S = A.getState(), r = await A.planData('', '*', { skipCaution: true, state: true }); r.blockedN = r.buys.filter((b) => b.state === 'blocked').length; r.buys = r.buys.filter((b) => b.state === 'ok');
        try { cAll.cand = await SM.data.cand(!!force); } catch (e) { cAll.cand = null; } // 넓은 종목(서버가 미리 계산한 기본 제공 전략 후보)
        r.uniN = 0; for (const sv of strategies().filter((q) => q.cfg && q.folder !== SM.CAUTION_FOLDER && !isHidden(q))) { const u = uniFor(sv, r.date, true); r.buys = r.buys.concat(u.buys); r.uniN += u.buys.length; }
        r.uniOld = !!(cAll.cand && cAll.cand.date && r.date && cAll.cand.date !== r.date);
        r.rawBuys = r.buys; r.sheet = sheetOf(S, r); liveSells(r); todo.res = r.date ? r : null; todo.at = Date.now();
        if (todo.res) try { A.sigLogRecord(todo.res); } catch (e) { /* 기록 실패는 화면에 영향 없음 */ }
        if (A.paRun) setTimeout(() => A.paRun(), 0); // 자동 가상매매: 처리 못 한 날 이어서
      } catch (e) { todo.res = null; }
      todo.busy = false;
    } else {
      todo.res.sheet = sheetOf(A.getState(), todo.res);
    }
    paintTodo(); paintSum(); if (A.homeMktFill) A.homeMktFill(); /* 시장 줄의 설명을 실제 후보 수에 맞춤 */
    if (todo.res) paintBadge((todo.res.sells || []).length, todo.res.sheet ? A.buysLeft(todo.res) : 0);
    if (!el && A.ui.view === 'stocks' && A.ui.stockTab === 'rec') A.render(); // 종목 보드는 계산이 끝나면 상태 배지를 채워 다시 그림
    loadEvents().catch(() => {}); // 후보 종목의 최근 공시(유상증자 등)를 읽어 경고 칩에 반영 // 전략별 후보 전체 보기도 같은 계산 결과로 다시 그림(시뮬레이션 보유 매도·넓은 종목 후보는 이어서 계산)
  };
  // 전략별 실제 성과 표의 “백테스트” 칸: 같은 전략을 같은 종목에서 첫 매수일~오늘 돌려 비교
  A.fillLedgerBt = async () => {
    const cells = Array.from(document.querySelectorAll('[data-lbt]')).filter((e) => e.dataset.lbt); if (!cells.length) return;
    const S = A.getState(), L = SM.stratLedger(S), agg = {};
    for (const r of L.rows) {
      if (!r.key) continue;
      for (const st of S.stocks) {
        const lots = st.lots.filter((l) => { const x = SM.lotMain(l); return x && (x.id || x.name) === r.key; }); if (!lots.length) continue;
        const q = (st.strats || []).find((x) => (x.id || x.name) === r.key), sv = S.strategies.find((x) => x.id === r.key), cfg0 = (q && q.cfg) || (sv && sv.cfg); if (!cfg0) continue;
        let ds = null; try { ds = await A.stockDataset(st); } catch (e) { ds = null; } if (!ds || !ds.data) continue;
        const cfg = clone(cfg0); cfg.from = lots.map((l) => l.date).sort()[0]; cfg.to = '';
        let res; try { res = SM.runBacktest(ds.data, cfg, S.settings); } catch (e) { continue; } if (!res || res.error || !res.trades.length) continue;
        const a = agg[r.key] || (agg[r.key] = { n: 0, w: 0, ret: 0, days: 0 }); for (const t of res.trades) { a.n++; if (t.pnl > 0) a.w++; a.ret += t.ret; a.days += t.days; }
      }
    }
    for (const el of cells) { const a = agg[el.dataset.lbt]; if (el.isConnected) el.innerHTML = a ? `백테스트(같은 종목·기간) ${a.n}순번 · 승률 ${(a.w / a.n * 100).toFixed(0)}% · 평균 ${(a.ret / a.n * 100).toFixed(1)}% · ${(a.days / a.n).toFixed(0)}일` : '백테스트 비교: 데이터 없음'; }
  };
  /* ---------- ☀ 아침 체크리스트: 다음 거래일 장 시작 전에 증권사 앱에 넣을 주문(가격·갭 보류 기준·미리 걸 목표가/손절가) ---------- */
  const MK = 'sm.morning'; // 체크 표시는 날짜별로 이 기기에만 기억
  const mDone = (date) => { try { const o = JSON.parse(localStorage.getItem(MK) || '{}'); return o.date === date ? (o.done || {}) : {}; } catch (e) { return {}; } };
  const mSet = (date, done) => { try { localStorage.setItem(MK, JSON.stringify({ date, done })); } catch (e) { /* 저장 불가여도 이번 화면에서는 동작 */ } };
  let mData = null; const mOpenSet = new Set(); // 펼쳐 둔 시나리오(다시 그려도 유지)
  /* ---- 신호 다음 날 과거 통계 + 상승·하락 시나리오별 대응(규칙 기반 문장) ---- */
  const fwdCache = {}, fwdBusy = {};
  A.forwardStats = async (sv, date) => { // 수집된 모든 종목에서 이 전략 신호가 났던 날의 결과를 모아 요약(전략·기준일별로 한 번만 계산)
    const key = sv.id + '|' + date; if (fwdCache[key]) return fwdCache[key];
    const all = [];
    for (const w of repo.list || []) {
      const c = await A.btRepoLoad(w.code); if (!c || !c.data) continue;
      try { all.push(...SM.forwardEvents(SM.adjustSplits(c.data).data, sv.cfg).filter((ev) => !date || ev.date < date)); } catch (e) { /* 이 종목은 건너뜀 */ }
      await new Promise((r2) => setTimeout(r2, 0));
    }
    return (fwdCache[key] = SM.summarizeForward(all, { edge: 0.02 }));
  };
  const fpc = (v) => (v == null ? '-' : (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%');
  function scenarios(sm, sv) { // [{k:'up|flat|down', title, text}]
    const MIN = 15, b = sm.buckets, base = sm.r5, line = (x) => `5거래일 뒤 평균 ${fpc(x.r5.mean)} · 상승 ${x.r5.up == null ? '-' : Math.round(x.r5.up * 100)}% · ${x.n.toLocaleString('en-US')}건`;
    const worse = (x) => x.r5.mean != null && base.mean != null && (x.r5.mean < base.mean - 0.005 || (x.r5.up != null && base.up != null && x.r5.up < base.up - 0.05)), better = (x) => x.r5.mean != null && base.mean != null && x.r5.mean > base.mean + 0.005;
    const out = [];
    out.push({ k: 'up', title: '▲ 갭 상승 (시초가가 종가보다 +2% 이상)', text: b.up.n < MIN ? `표본 부족(${b.up.n}건) — 기본 원칙대로 지정가를 넘게 시작하면 오늘은 사지 않습니다.` : worse(b.up) ? `${line(b.up)} — 전체(${fpc(base.mean)})보다 나빴음 → <b>오늘은 보류(추격 금지)</b>, 다음 신호를 기다립니다.` : better(b.up) ? `${line(b.up)} — 전체(${fpc(base.mean)})보다 좋았음. 다만 갭으로 이미 오른 가격에서 산 결과라 체결이 어렵습니다 → 지정가 안이면 매수하고 <b>넘으면 쫓아가지 않고 보류</b>합니다.` : `${line(b.up)} — 전체와 비슷 → 지정가 안에서만 매수하고 넘으면 보류합니다.` });
    out.push({ k: 'flat', title: '● 보합 (−2% ~ +2%)', text: `${line(b.flat)} — <b>계획대로</b> 지정가 이하로 체결되면 매수합니다.` });
    out.push({ k: 'down', title: '▼ 갭 하락 (시초가가 종가보다 −2% 이하)', text: b.down.n < MIN ? `표본 부족(${b.down.n}건) — 악재(공시·뉴스) 확인 후 <b>절반만</b> 매수하거나 보류합니다.` : better(b.down) ? `${line(b.down)} — 전체보다 좋았음 → 지정가대로 매수(더 싸게 체결됩니다).` : worse(b.down) ? `${line(b.down)} — 전체보다 나빴음 → 악재를 확인한 뒤 <b>절반만 매수하거나 보류</b>합니다.` : `${line(b.down)} — 전체와 비슷 → 계획대로 지정가 매수합니다.` });
    const leaves = SM.exprLeaves(SM.exprOf(sv.cfg.exits)), hasStop = leaves.some((c) => c.type === 'sl' || (c.type === 'avgPct' && c.dir === 'down')), ex = cfgTexts(sv.cfg).exits;
    out.push({ k: 'after', title: '체결 뒤', text: `${esc(ex || '매도 조건 없음')}${hasStop ? '' : ' — <b>손절 규칙이 없습니다</b>: 하락해도 자동으로 팔지 않으니 투입 한도와 비중을 꼭 지키세요.'}` });
    return out;
  }
  function fwdBlock(sid, date) {
    const sv = strategies().find((x) => x.id === sid); if (!sv) return '';
    const e = fwdCache[sid + '|' + date];
    const nm = String(sv.name).replace(/ : .*$/, '').replace(/^예시 · /, '');
    if (!e) return `<div class="mfwd"><b>${esc(nm)}</b> <small class="muted">과거 통계 계산 중…</small></div>`;
    const intraday = SM.exprLeaves(SM.exprOf(sv.cfg.entries)).concat(...(sv.cfg.rules || []).map((q) => SM.exprLeaves(SM.exprOf(q)))).some((c) => c.type === 'volBreak' || c.type === 'oops');
    if (e.n < 5) return `<div class="mfwd"><b>${esc(nm)}</b> <small class="muted">${intraday ? '장중에 가격이 닿으면 바로 사는 전략이라 ‘다음 날 시가’ 기준 통계를 낼 수 없습니다.' : `과거 신호가 ${e.n}건뿐이라 통계를 내지 않습니다.`}</small></div>`;
    return `<div class="mfwd"><b>${esc(nm)}</b><div class="msum">과거 신호 ${e.n.toLocaleString('en-US')}건 · 다음 날 시가→종가 평균 <b>${fpc(e.r1.mean)}</b> (상승 ${Math.round((e.r1.up || 0) * 100)}%, 하위 10% ${fpc(e.r1.p10)} ~ 상위 10% ${fpc(e.r1.p90)}) · 5거래일 뒤 평균 <b>${fpc(e.r5.mean)}</b> (상승 ${Math.round((e.r5.up || 0) * 100)}%)</div>${scenarios(e, sv).map((x) => `<div class="msc ${x.k}"><span class="mt">${x.title}</span><div>${x.text}</div></div>`).join('')}<small class="muted">예측이 아니라 같은 전략 신호가 났던 과거 모든 날의 결과입니다. 종목별 편차가 커서 하루 방향은 맞히기 어렵고, 표본 15건 미만 구간은 참고만 하세요.</small></div>`;
  }
  document.addEventListener('toggle', (e) => { const d = e.target; if (d && d.matches && d.matches('details.mfore[data-fk]')) { if (d.open) mOpenSet.add(d.dataset.fk); else mOpenSet.delete(d.dataset.fk); } }, true);
  async function fwdLoad() { // 오늘 매수 후보에 걸린 전략들의 통계를 순서대로 계산하고 끝날 때마다 다시 그림
    if (!mData) return; const date = mData.date; const sids = [...new Set(mData.buys.flatMap((b) => (b.sids || []).slice(0, 2)))];
    for (const sid of sids) { const key = sid + '|' + date; if (fwdCache[key] || fwdBusy[key]) continue; const sv = strategies().find((x) => x.id === sid); if (!sv || !sv.cfg) continue; fwdBusy[key] = 1; try { await A.forwardStats(sv, date); } catch (e) { /* 통계 없이 표시 */ } delete fwdBusy[key]; if (mData && mData.date === date) morningRender(); }
  }
  async function morningCompute() {
    if (!todo.res) await A.fillTodo(true); const r = todo.res; if (!r) return null;
    const S = A.getState(), stand = [];
    for (const st of S.stocks) {
      if (st.watch || !(st.strats || []).length || SM.stockSummary(st, S.settings).qty <= 0 || st.market === 'US') continue;
      for (const q of st.strats) { let x; try { x = await A.stratSignal(st, q); } catch (e) { x = null; } if (!x || !x.r) continue; const lv = x.r.levels; if (lv.target == null && lv.stop == null) continue; stand.push({ id: st.id, name: st.name, sname: q.name, qty: x.r.qty, avg: x.r.avg, close: x.r.close, target: lv.target, stop: lv.stop, hasSignal: x.r.signals.length > 0 }); }
    }
    return { date: r.date, sells: r.sells, buys: r.sheet.buys, blockedN: r.blockedN || 0, remaining: r.sheet.remaining, stand };
  }
  function morningHtml() {
    const S = A.getState(), set = S.settings, d = mData; if (!d) return '<p class="muted">계산할 신호가 없습니다. 자동 수집 데이터가 필요합니다.</p>';
    const mOpen = mOpenSet, lim = num(set.todoLimit, 1) / 100, gap = num(set.todoGap, 3) / 100, done = mDone(d.date), px = (v) => fmtNum(v, 0);
    const rows = [], keys = new Set();
    const row = (key, head, qtyTxt, lines, tone) => keys.add(key) && `<label class="mrow ${done[key] ? 'done' : ''} ${tone}"><input type="checkbox" data-change="morningCheck" data-k="${esc(key)}" ${done[key] ? 'checked' : ''}><div class="mb"><div class="s1"><b>${head}</b><span class="amt">${qtyTxt}</span></div>${lines.map((l) => `<div class="ml">${l}</div>`).join('')}</div></label>`;
    const qLine = (b, cap, skip) => { const q = A.quotes && A.quotes.map && A.quotes.map[b.code]; if (!q) return ''; const g = q.price / b.close - 1, ses = q.status === 'OPEN' ? '장중' : q.session === 'preMarket' ? '장전' : '장마감 후', st = q.price <= cap ? '<span class="chip hit">지정가 이내 ✔</span>' : q.price >= skip ? '<span class="chip warnc">갭 보류 기준 초과 ⚠</span>' : '<span class="chip off">지정가 초과(기다리기)</span>'; return `<span class="k livek">지금</span> <b>${px(q.price)}원</b> <small class="muted">(종가 대비 ${g >= 0 ? '+' : ''}${(g * 100).toFixed(1)}% · ${ses} ${esc(String(q.time).slice(11, 16))})</small> ${st}`; };
    d.buys.forEach((b) => { const cap = SM.roundTick(b.close * (1 + lim), 'down'), skip = SM.roundTick(b.close * (1 + gap), 'up'); rows.push(['b', row('b:' + b.code, esc(b.name), `${fmtNum(b.qty, 0)}주`, [qLine(b, cap, skip), `<span class="k">매수</span> 지정가 <b>${px(cap)}원 이하</b> <small class="muted">(종가 ${px(b.close)} +${(lim * 100).toFixed(1)}%)</small>`, `<span class="k warnk">보류</span> 시초가가 <b>${px(skip)}원 이상</b>이면 오늘은 사지 않기 <small class="muted">(갭 +${(gap * 100).toFixed(1)}%)</small>`, `<small class="muted">예상 ${px(b.qty * Math.min(cap, b.close))}원 · 전략 ${b.hits.length}개</small>${stratRisk(b.sids) ? ' <span class="chip warnc">! 손절 없는 물타기</span>' : ''}`, `<details class="mfore" data-fk="${esc(b.code)}"${mOpen.has(b.code) ? ' open' : ''}><summary>내일 시나리오·대응 <small class="muted">(과거 통계)</small></summary>${(b.sids || []).slice(0, 2).map((x) => fwdBlock(x, d.date)).join('') || '<small class="muted">이 신호의 전략 정보를 찾지 못했습니다.</small>'}</details>`], 'buy')]); });
    d.sells.forEach((x) => { const floor = SM.roundTick(x.close * (1 - lim), 'up'); rows.push(['s', row('s:' + x.id + ':' + x.sname, esc(x.name), `${fmtNum(x.qty, 0)}주`, [`<span class="k sellk">매도</span> 지정가 <b>${px(floor)}원 이상</b> <small class="muted">(종가 ${px(x.close)} −${(lim * 100).toFixed(1)}%) 시장가 대신 지정가</small>`, `<small class="muted">${esc(x.text)} · ${esc(x.sname)}</small>`, `<details class="mfore"><summary>내일 시나리오·대응</summary><div class="mfwd"><div class="msc up"><span class="mt">▲ 상승해서 시작</span><div>지정가 하한보다 높게 시작하면 그대로 체결됩니다. 이익 실현이면 더 오를 여지는 포기하는 선택임을 감안하세요.</div></div><div class="msc down"><span class="mt">▼ 하락해서 시작</span><div>하한보다 낮게 시작하면 체결되지 않습니다. 손절·위험 회피 목적이면 <b>시장가로 전환</b>하는 것을 검토하고, 이익 실현 목적이면 그날은 두고 다음 날 다시 주문합니다.</div></div></div></details>`], 'sell')]); });
    d.stand.forEach((x) => rows.push(['t', row('t:' + x.id + ':' + x.sname, esc(x.name), `${fmtNum(x.qty, 0)}주`, [x.target != null ? `<span class="k sellk">목표가</span> 지정가 매도 <b>${px(SM.roundTick(x.target, 'up'))}원</b> <small class="muted">(평단 ${px(x.avg)} 대비 +${((x.target / x.avg - 1) * 100).toFixed(1)}%)</small>` : '', x.stop != null ? `<span class="k stopk">손절가</span> <b>${px(SM.roundTick(x.stop, 'down'))}원</b> 이하 <small class="muted">(평단 대비 ${((x.stop / x.avg - 1) * 100).toFixed(1)}%) 자동 손절·스톱 주문</small>` : '', `<small class="muted">${esc(x.sname)}${x.hasSignal ? ' · 이미 매도 신호 있음' : ''}</small>`, `<details class="mfore"><summary>내일 시나리오·대응</summary><div class="mfwd"><div class="msc up"><span class="mt">▲ 상승할 때</span><div>${x.target != null ? `목표가까지 ${((x.target / x.close - 1) * 100).toFixed(1)}% 남음 — 지정가 매도를 걸어 두면 장중에 도달해도 자동 체결되니 <b>장중에 계속 볼 필요가 없습니다</b>.${x.target / x.close < 1.03 ? ' 목표가가 가까우니 호가 단위 차이로 놓치지 않게 확인하세요.' : ''}` : '목표가 규칙이 없습니다. 상승 시 이익을 어디서 거둘지 미리 정해 두세요.'}</div></div><div class="msc down"><span class="mt">▼ 하락할 때</span><div>${x.stop != null ? `손절가까지 ${((1 - x.stop / x.close) * 100).toFixed(1)}% 여유 — 이탈하면 <b>전략대로 정리</b>합니다(종가 기준 전략은 종가 확인 후 다음 날 시가, 장중 급락 대응은 증권사 자동 손절 주문).` : '<b>손절 규칙이 없습니다</b>: 하락해도 자동으로 팔리지 않습니다. 추가 매수는 한도 안에서만, 비중이 커졌다면 일부 정리를 직접 판단하세요.'}</div></div></div></details>`].filter(Boolean), 'stand')]));
    const grp = (k, title, tone) => { const list = rows.filter((r) => r[0] === k); return list.length ? `<h4 class="tsub ${tone}">${title} <small class="muted">${list.length}건</small></h4><div class="mlist">${list.map((r) => r[1]).join('')}</div>` : ''; };
    const total = keys.size, nDone = [...keys].filter((k) => done[k]).length;
    return `<div class="mhead"><div><b>${esc(d.date)} 종가 기준</b> <small class="muted">· 체결은 다음 거래일 시가</small>${A.holidayHtml()}</div><span class="chip ${nDone === total && total ? 'hit' : 'neu'}">${nDone} / ${total} 완료</span></div>
      ${set.quoteUrl ? `<div class="row gap wrap"><button type="button" class="btn sm primary" data-act="morningQuote">⟳ 현재가로 갭 확인</button>${A.quotes && A.quotes.at ? `<small class="muted">${esc(new Date(A.quotes.at).toTimeString().slice(0, 5))} 기준</small>` : ''}</div>` : '<p class="hint keep">설정 › 자동 수집에서 실시간 현재가 주소를 등록하면 여기서 지금 시세로 갭을 바로 확인할 수 있습니다.</p>'}
      <div class="sgrid sgrid2"><label class="sg"><span>매수 지정가 여유 (종가 +%)</span><span class="sgi"><input class="inp" type="number" min="0" max="10" step="0.1" inputmode="decimal" data-change="morningLimit" value="${set.todoLimit}"><i>%</i></span></label><label class="sg"><span>갭 상승 보류 (시초가 +%)</span><span class="sgi"><input class="inp" type="number" min="0" max="30" step="0.5" inputmode="decimal" data-change="morningGap" value="${set.todoGap}"><i>%</i></span></label></div>
      ${total ? '' : '<p class="muted">오늘은 새로 낼 주문이 없습니다.</p>'}${grp('b', '매수 (장 시작 전 예약·시간외 주문)', 'buy')}${grp('s', '매도 신호 (지정가 매도)', 'sell')}${grp('t', '미리 걸어 둘 주문 (목표가·손절가)', 'sell')}
      ${d.blockedN ? `<p class="hint keep">한도에 막힌 신호 ${d.blockedN}건은 제외했습니다.${d.remaining != null ? ` 주문 후 남는 ${S.settings.alloc ? '현금' : '한도'} ${px(d.remaining)}원.` : ''}</p>` : ''}
      <p class="hint">지정가보다 비싸게 시작하면 체결되지 않을 수 있고, 그날은 놓치는 대신 비싼 추격 매수를 피합니다. 호가 단위에 맞춰 반올림했습니다. 시초가는 실제 개장 후에만 알 수 있어서 ‘보류’ 기준은 장 시작 직전 예상체결가(8시 30분~9시)와 비교해 보세요. 신호는 과거 데이터 기반이며 수익을 보장하지 않습니다.</p>`;
  }
  function morningRender() { const el = document.getElementById('morningBody'); if (el) { el.innerHTML = morningHtml(); if (A.compactHints) A.compactHints(el); } }
  A.handlers.morningQuote = async () => { await A.refreshQuotes(); morningRender(); };
  A.handlers.morningOpen = async () => {
    A.openModal(`<h3>☀ 아침 체크리스트</h3><div id="morningBody"><p class="muted">주문을 정리하는 중…</p></div><div class="btns"><button class="btn primary" type="button" data-act="closeModal">닫기</button></div>`, () => A.closeModal(), true);
    try { mData = await morningCompute(); } catch (e) { mData = null; }
    morningRender(); fwdLoad();
  };
  Object.assign(A.changeHandlers, {
    morningCheck: (el) => { const d = mData && mData.date; if (!d) return; const done = mDone(d); if (el.checked) done[el.dataset.k] = 1; else delete done[el.dataset.k]; mSet(d, done); morningRender(); },
    morningLimit: (el) => { A.getState().settings.todoLimit = Math.max(0, Math.min(10, Number(el.value) || 0)); A.save(); setTimeout(morningRender, 0); },
    morningGap: (el) => { A.getState().settings.todoGap = Math.max(0, Math.min(30, Number(el.value) || 0)); A.save(); setTimeout(morningRender, 0); },
  });
  Object.assign(A.handlers, { todoRefresh: () => A.fillTodo(true), todoView: (el) => { todo.view = ['stock', 'strat'].includes(el.dataset.v) ? el.dataset.v : 'sheet'; paintTodo(); } });
  /* ---------- 후보 줄에서 바로 ‘보유 매수 기록 / 관심 추가 / 내 보유 매도 기록’ (확인 창을 거침, 실제 주문이 아님) ---------- */
  const ownByCode = (code) => A.getState().stocks.find((x) => x.market === 'KR' && String(x.code || '').trim() === code);
  const ownId = (code) => { const st = ownByCode(code); return st && !st.watch && SM.stockSummary(st, A.getState().settings).qty > 0 ? st.id : ''; };
  Object.assign(A.handlers, {
    rowBuy: (el) => {
      const code = el.dataset.code, sv = strategies().find((x) => x.id === el.dataset.sid); let st = ownByCode(code);
      if (st && (st.lots || []).some((l) => l.date === todayStr() && SM.lotStrats(l).some((x) => x.id && x.id === el.dataset.sid)) && !confirm('오늘 이 전략으로 이미 매수를 기록했습니다. 한 번 더 기록할까요?')) return;
      let fresh = false; if (!st) { st = SM.newStock({ name: el.dataset.name || code, code, market: 'KR', watch: false }); fresh = true; }
      const ids = [...new Set([el.dataset.sid].concat(el.dataset.sids ? String(el.dataset.sids).split(',') : []).filter(Boolean))]; // 첫째(점수 1위 전략) = 주 전략 기본값
      const valOf = (id) => ((st.strats || []).some((q) => q.id === id) ? 'r:' : 's:') + id, okId = (id) => strategies().some((x) => x.id === id);
      const sels = ids.filter(okId).map(valOf), cands = sels.slice();
      A.lotForm(st, null, { newStock: fresh, stratSels: sels, stratCands: cands.length ? cands : null, sig: el.dataset.px ? { px: el.dataset.px, date: todayStr(), sid: ids[0] || '', sids: ids } : null, prefill: { qty: el.dataset.qty || '', price: el.dataset.px || '' }, hint: el.dataset.px ? `후보 화면의 종가(${fmtNum(Number(el.dataset.px), 0)}원)로 채웠습니다. 실제 체결가와 수량으로 고쳐서 저장하세요. 저장하기 전에는 아무것도 기록되지 않습니다.` : '실제 체결가와 수량을 입력해 저장하세요. 저장하기 전에는 아무것도 기록되지 않습니다.' });
    },
    bulkSellOpen: () => {
      const S = A.getState(), r = todo.res; if (!r) return;
      const rows = (r.sells || []).map((x) => { const st = S.stocks.find((q) => q.id === x.id); if (!st || st.watch) return null; const rem = SM.stockSummary(st, S.settings).qty; return rem > 0 ? { st, x, qty: Math.min(Number(x.qty) || rem, rem) } : null; }).filter(Boolean);
      const buyCodes = new Set(((r.sheet && r.sheet.buys) || []).map((b) => String(b.code || '').trim())), bothBuy = (st) => buyCodes.has(String(st.code || '').trim());
      if (!rows.length) return toast('기록할 내 보유 매도 후보가 없습니다', true);
      A.openModal(`<h3>일괄 매도 기록</h3>${rows.some(({ st }) => bothBuy(st)) ? '<p class="hint keep warns"><span class="chip up">매수 신호도 있음</span> 표시된 종목은 매수(추가) 신호도 같이 났습니다. 어느 쪽을 따를지 정한 뒤 팔 종목만 체크하세요.</p>' : ''}<p class="hint keep">체크한 종목만, 아래 수량·가격으로 <b>먼저 산 순서(FIFO)</b>로 매도를 기록합니다. 가격은 종가 기준 예상값이니 <b>실제 체결가</b>로 고치세요. 저장 전에는 아무것도 기록되지 않습니다.</p>
        <label>매도일 <input id="bsDate" class="inp" type="date" value="${todayStr()}"></label>
        <div class="tablewrap"><table class="cytab bstab"><thead><tr><th></th><th>종목</th><th>수량</th><th>매도가</th><th>예상손익</th></tr></thead><tbody>${rows.map(({ st, x, qty }) => `<tr class="bsrow" data-id="${esc(st.id)}"><td><input type="checkbox" class="bsck" checked></td><td><b>${esc(st.name)}</b>${bothBuy(st) ? ' <span class="chip up" title="이 종목에 매수(추가) 신호도 있습니다. 어느 쪽을 따를지 직접 고르세요">매수 신호도 있음</span>' : ''}<br><small class="muted">${esc(x.sname || '')}</small></td><td><input class="inp bsq" inputmode="decimal" value="${qty}"></td><td><input class="inp bsp" inputmode="decimal" value="${Number(x.close) || ''}"></td><td class="bspnl">-</td></tr>`).join('')}</tbody></table></div>
        <p class="hint keep" id="bsSum"></p>
        <div class="mstick btns"><button class="btn primary" type="submit">체크한 종목 매도 기록</button><button class="btn" type="button" data-act="closeModal">닫기</button></div>`, () => A.bulkSellSave(), true);
      const calc = () => { let tot = 0, n = 0; document.querySelectorAll('.bsrow').forEach((tr) => { const st = S.stocks.find((q) => q.id === tr.dataset.id), on = tr.querySelector('.bsck').checked, q = Number(tr.querySelector('.bsq').value), px = Number(tr.querySelector('.bsp').value), c = tr.querySelector('.bspnl'); if (!st || !(q > 0) || !(px > 0)) { c.textContent = '-'; return; } try { const lines = Object.entries(SM.allocate(st, q, 'fifo')).map(([lotId, qq]) => ({ lotId, qty: qq })), cs = SM.computeSale(st, lines, { price: px }, S.settings); c.innerHTML = `<b class="${cs.pnlKRW >= 0 ? 'rise' : 'fall'}">${fmtNum(cs.pnlKRW, 0)}</b>`; if (on) { tot += cs.pnlKRW; n++; } } catch (e) { c.textContent = '-'; } }); const sm = document.getElementById('bsSum'); if (sm) sm.innerHTML = `선택 ${n}종목 · 예상 실현손익 합계 <b>${fmtNum(tot, 0)}원</b> (수수료·세금 반영)`; };
      const box = document.querySelector('.bstab'); if (box) { box.addEventListener('input', calc); box.addEventListener('change', calc); } calc();
    },
    pxTog: () => { const on = !document.body.classList.contains('pxopen'); document.body.classList.toggle('pxopen', on); try { localStorage.setItem(PX_KEY, on ? '1' : '0'); } catch (e) { /* 저장 불가 */ } },
    rowNoop: () => { /* 체크박스 클릭이 줄 전체(차트 열기)로 번지지 않게 */ },
    rowWatch: (el) => {
      const S = A.getState(), code = el.dataset.code, sv = strategies().find((x) => x.id === el.dataset.sid); let st = ownByCode(code);
      if (st) { if (sv && !(st.strats || []).some((q) => q.id === sv.id)) { A.attachSavedStrategy(st, sv); A.save(); return toast(`${st.name}: 전략을 연결했습니다 (이미 ${st.watch ? '관심' : '보유'} 종목)`); } return toast(`${st.name}은(는) 이미 ${st.watch ? '관심' : '보유'} 종목입니다`); }
      st = SM.newStock({ name: el.dataset.name || code, code, market: 'KR', watch: true }); if (sv) A.attachSavedStrategy(st, sv); S.stocks.push(st); A.save();
      toast(`${st.name}을(를) 관심 종목에 넣었습니다${sv ? ' (전략 연결됨)' : ''}. 시세·수급은 설정 › 자동 수집에서 ‘수집 대상 반영’ 뒤 수집됩니다`);
    },
    rowSell: (el) => {
      const st = A.getState().stocks.find((x) => x.id === el.dataset.id); if (!st) return toast('보유 종목을 찾을 수 없습니다', true);
      A.openSell(st); const q = Number(el.dataset.qty);
      if (q > 0) { const t = document.getElementById('sTotal'); if (t) { t.value = q; if (A.handlers.sellFill) A.handlers.sellFill(); } }
      const rs = document.getElementById('sReason'); if (rs) rs.value = '전략 매도 신호';
    },
  });

  A.bulkSellSave = () => {
    const S = A.getState(), plan = [], bad = [];
    document.querySelectorAll('.bsrow').forEach((tr) => {
      if (!tr.querySelector('.bsck').checked) return;
      const st = S.stocks.find((q) => q.id === tr.dataset.id), q = Number(tr.querySelector('.bsq').value), px = Number(tr.querySelector('.bsp').value); if (!st) return;
      const rem = SM.stockSummary(st, S.settings).qty;
      if (!(q > 0) || !(px > 0) || q > rem + 1e-9) { bad.push(st.name); return; }
      plan.push({ st, q, px });
    });
    if (bad.length) return toast(`수량·가격을 확인하세요: ${bad.join(', ')}`, true);
    if (!plan.length) return toast('매도할 종목을 체크하세요', true);
    const date = (document.getElementById('bsDate') || {}).value || todayStr();
    if (!confirm(`${plan.length}종목 매도를 기록합니다.\n${plan.map((x) => `${x.st.name} ${fmtNum(x.q, 0)}주 @${fmtNum(x.px, 0)}`).join('\n')}\n\n기록할까요?`)) return;
    let closed = 0;
    for (const { st, q, px } of plan) {
      const lines = Object.entries(SM.allocate(st, q, 'fifo')).map(([lotId, qq]) => ({ lotId, qty: qq })), c = SM.computeSale(st, lines, { price: px, date }, S.settings);
      SM.recordSale(st, c, '전략 매도 신호'); if (!st.price) SM.setPrice(st, c.price); if (SM.isClosed(st)) closed++;
    }
    A.save(); A.closeModal(); A.render(); toast(`${plan.length}종목 매도를 기록했습니다${closed ? ` (전량 매도 ${closed}종목은 ‘청산’ 탭으로 이동)` : ''}`);
  };
  const setNum = (k) => (el) => { const S = A.getState(), v = Math.max(0, Math.round(Number(el.value) || 0)); S.settings[k] = v; A.save(); setTimeout(() => A.fillTodo(false), 0); }; // 입력 칸이 포커스를 잃는 중에 다시 그리면 오류가 나므로 한 박자 늦춤
  Object.assign(A.changeHandlers, { todoBudget: setNum('todoBudget'), todoPer: setNum('todoPer') });
  A.afterRender.home = () => { A.fillSignals(); A.fillTodo(false); if (A.dayKick) A.dayKick(A.heldKr()); if (A.homeWideFill) A.homeWideFill(); if (A.homeMktFill) A.homeMktFill(); };
  /* ---------- 전략별 후보: 전략 하나를 골라 그 전략의 오늘 매수 후보(내가 정한 금액 한도 적용)와 내 보유의 매도 후보를 보여 줌 ---------- */
  const cnd = { res: null, key: '', at: 0, busy: false, view: 'stock', more: false };
  const limOf = (sid) => Object.assign({ budget: 0, per: 0, qty: 0 }, (A.getState().stratLimits || {})[sid] || {});
  const candSv = () => { const sid = A.getState().settings.candSid; return sid ? strategies().find((x) => x.id === sid) || null : null; };
  // 전체 보기: 전략마다 시뮬레이션 결과대로의 오늘 매수 후보(빨강)·매도 후보(파랑). ‘오늘 할 일’과 같은 모양
  const cAll = { sells: {}, at: 0, busy: false, done: 0, total: 0 };
  const simSellOf = (sv, d, S) => { // 이 전략을 10년 전부터 그대로 따랐다면 지금 들고 있을 종목 중 오늘 팔 신호가 난 것
    const lim = limOf(sv.id), cfg = lim.qty > 0 ? SM.withBuyAmount(sv.cfg, lim.qty) : sv.cfg;
    const rs = SM.runBacktest(d, Object.assign(clone(cfg), { from: '', to: '' }), S.settings); if (rs.error || !(rs.openLots || []).length) return null;
    const lots = rs.openLots.map((l) => ({ date: l.date, qty: l.qty, price: l.price, partDone: l.partDone })), sg = SM.exitSignalsAt(d, cfg, lots, d.c.length - 1); if (!sg || !sg.signals.length) return null;
    return { qty: SM.sellQtyOf(sg, lots).qty, close: sg.close, avg: sg.avg, text: [...new Set(sg.signals.map((x) => x.why + ': ' + x.text))].join(' · ') };
  };
  A.fillCandAll = async (force) => {
    if (cAll.busy || (!force && cAll.at && Date.now() - cAll.at < 300000)) return;
    cAll.busy = true; cAll.sells = {}; cAll.done = 0; try { cAll.cand = await SM.data.cand(!!force); } catch (e) { cAll.cand = null; } const S = A.getState(), list = strategies().filter((q) => q.cfg && q.folder !== SM.CAUTION_FOLDER && !isHidden(q)); cAll.total = list.length;
    try {
      await A.btMarketLoad(); const stocks = (repo.list || []).slice();
      for (const sv of list) {
        const out = [];
        for (const w of stocks) { const c = await A.btRepoLoad(w.code).catch(() => null); if (!c || !c.data) continue; let x = null; try { x = simSellOf(sv, c.data, S); } catch (e) { x = null; } if (x) out.push(Object.assign({ code: w.code, name: w.name }, x)); }
        cAll.sells[sv.id] = out; cAll.done++; if (!candSv() && A.paintCand) A.paintCand(); await new Promise((r2) => setTimeout(r2, 0));
      }
      cAll.at = Date.now();
    } catch (e) { /* 일부만 표시 */ }
    cAll.busy = false; if (!candSv() && A.paintCand) A.paintCand();
  };
  // 넓은 종목(data/cand.json)의 이 전략 후보. 기본 제공 전략만(서버는 내 전략을 모름), 1회 매수 금액을 바꿨으면 같은 비율로
  const exBaseQty = {};
  const uniFor = (sv, date, raw) => { // raw: 1회 매수 금액 조정 없이(오늘 할 일)
    const cj = cAll.cand, out = { buys: [], sells: [] }; if (!cj || !cj.strategies || !date || cj.date !== date || !/^seed-/.test(sv.id)) return out;
    const exId = sv.id.slice(5), g = cj.strategies[exId]; if (!g) return out;
    if (exBaseQty[exId] == null) { const e = SM.EXAMPLES.find((x) => x.id === exId); exBaseQty[exId] = e ? Number(e.mk().qty) || 0 : 0; }
    const lim = limOf(sv.id), k = !raw && lim.qty > 0 && sv.cfg.qtyMode === 'amount' && exBaseQty[exId] > 0 ? lim.qty / exBaseQty[exId] : 1, mine = new Set((repo.list || []).map((w) => w.code)), sname = shortName(sv);
    for (const [code, q] of g.b || []) { const info = cj.stocks[code]; if (!info || mine.has(code)) continue; out.buys.push({ code, name: info[0], close: info[1], av: info[3] || null, sid: sv.id, sname, qtyShown: Math.floor(q * k), uni: true }); }
    for (const [code, q, avg, text] of g.s || []) { const info = cj.stocks[code]; if (!info || mine.has(code)) continue; out.sells.push({ code, name: info[0], close: info[1], qty: Math.floor(q * k) || q, avg, text, uni: true }); }
    return out;
  };
  const uniTag = (code) => (cAll.cand && cAll.cand.stocks && cAll.cand.stocks[code] && !(repo.list || []).some((w) => w.code === code) ? ' <small class="muted">넓은 수집</small>' : '');
  function candAllHtml() {
    const t = todo.res, S = A.getState(), busy = todo.busy || cnd.busy || cAll.busy;
    let h = `<section class="card cand" data-tone="indigo"><div class="row between wrap"><h2>전략별 오늘 후보 <small class="muted">${t && t.date ? esc(t.date) + ' 종가 기준' : ''}</small></h2><span class="row gap"><button class="btn sm primary" data-act="candPick">전략 고르기</button><button class="btn sm" data-act="candRefresh" ${busy ? 'disabled' : ''}>${busy ? '계산 중…' : '다시 계산'}</button></span></div>`;
    if (!t) return h + `<p class="muted">${busy ? '모든 전략의 오늘 신호를 계산하는 중…' : '자동 수집 데이터가 없거나 아직 읽지 못했습니다.'}</p></section>`;
    const open = (code, sid, inner) => `<div class="sitem clk" data-act="sgOpenSim" data-code="${esc(code)}" data-sid="${esc(sid)}" title="이 전략으로 시뮬레이션 차트 보기">${inner}</div>`;
    const groups = strategies().filter((q) => q.cfg && q.folder !== SM.CAUTION_FOLDER).map((sv) => {
      const lim = limOf(sv.id), u = uniFor(sv, t.date), raw = (t.rawBuys || []).filter((b) => b.sid === sv.id).concat(u.buys), sheet = SM.buildOrderSheet(raw, { date: t.date, budget: lim.budget, per: lim.per, invested: 0, held: new Set() });
      return { sv, sheet, sells: (cAll.sells[sv.id] || []).concat(u.sells), lim };
    }).filter((g) => g.sheet.buys.length || g.sells.length).sort((a, b) => (b.sheet.buys.length + b.sells.length) - (a.sheet.buys.length + a.sells.length) || (headOf(b.sv) == null ? -1e9 : headOf(b.sv)) - (headOf(a.sv) == null ? -1e9 : headOf(a.sv)));
    const prog = cAll.busy ? ` <small class="muted">매도 계산 ${cAll.done}/${cAll.total}</small>` : '';
    h += `<p class="hint keep">전략마다 <b>시뮬레이션(차트의 B·S)이 오늘 종가 기준으로 내리는 결론</b>입니다. <b>매수</b>는 내일 산다고 보는 종목, <b>매도</b>는 그 전략을 10년 전부터 따랐다면 지금 들고 있을 종목 중 팔 신호가 난 종목입니다(내 실제 보유와는 무관). 금액 한도는 ‘전략별(한도)’에서 정합니다.${prog}</p>`;
    if (!groups.length) return h + `<p class="muted">${cAll.busy ? '계산하는 중…' : '오늘 신호가 난 전략이 없습니다.'}</p></section>`;
    if (cnd.view === 'stock') { // 종목 하나에 걸린 전략들을 한 줄로 합침(빨강=매수·파랑=매도)
      const by = new Map(), get = (code, name) => { if (!by.has(code)) by.set(code, { code, name, buys: [], sells: [], close: 0 }); return by.get(code); };
      for (const g of groups) { for (const b of g.sheet.buys) { const e = get(b.code, b.name); e.buys.push({ sv: g.sv, b }); e.close = b.close; } for (const y of g.sells) { const e = get(y.code, y.name); e.sells.push({ sv: g.sv, y }); e.close = y.close; } }
      const ent = [...by.values()], chip = (sv, cls, extra) => `<button type="button" class="chip ${cls} lnk" data-act="sgOpenSim" data-code="CODE" data-sid="${esc(sv.id)}" title="이 전략으로 시뮬레이션 보기">${A.rankMark(sv.id, true)}${esc(shortName(sv))}${extra || ''}</button>${cls === 'up' ? riskMark(sv.id) + waitMark(sv.id) : ''}`;
      const side = (e, k) => A.rankSort(e[k], (x) => x.sv.id).map((x) => chip(x.sv, k === 'buys' ? 'up' : 'down', headOf(x.sv) != null ? ' · ' + esc(fmtAvg(headOf(x.sv))) : '').replace('CODE', esc(e.code))).join(' ');
      const buyE = ent.filter((e) => e.buys.length).sort((a, b) => b.buys.length - a.buys.length), sellE = ent.filter((e) => e.sells.length).sort((a, b) => b.sells.length - a.sells.length);
      h += `<h4 class="tsub buy">매수 후보 <small class="muted">${buyE.length ? buyE.length + '종목' : '해당 없음'}</small></h4>`;
      if (buyE.length) h += `<div class="slist">${buyE.slice(0, cnd.more ? 1e9 : 10).map((e) => { const top = e.buys.slice().sort((a, b) => b.b.amt - a.b.amt)[0].b; return `<div class="sitem clk" data-act="sgOpenSim" data-code="${esc(e.code)}" data-sid="${esc(e.buys[0].sv.id)}" data-sids="${esc(e.buys.map((x) => x.sv.id).join(','))}" title="누르면 이 종목의 시뮬레이션 차트로 이동합니다(전략이 여럿이면 체크해서 한 차트에서 겹쳐 볼 수 있습니다)"><div class="s1"><b>${esc(e.name)}</b>${uniTag(e.code)}<span class="amt">${fmtNum(top.qty, 0)}주 · ${fmtNum(top.amt, 0)}원</span></div><div class="s2"><span class="chip off">종가 ${fmtNum(top.close, 0)}</span><span class="chip up">전략 ${e.buys.length}개 매수</span>${e.sells.length ? `<span class="chip warnc">매도 신호 ${e.sells.length}개 겹침</span>` : ''}</div><div class="s3 sgl">${side(e, 'buys')}</div>${rowBtns('buy', { code: e.code, name: e.name, sid: e.buys[0].sv.id, sids: e.buys.map((x) => x.sv.id), qty: top.qty, px: top.close, amt: top.amt, av: top.av })}</div>`; }).join('')}</div><p class="hint keep">금액은 겹친 전략 중 가장 큰 1회 매수액 기준(전략마다 더하지 않음)입니다.</p>`;
      h += `<h4 class="tsub sell">매도 후보 <small class="muted">${sellE.length ? sellE.length + '종목' : '해당 없음'}</small></h4>`;
      if (sellE.length) h += `<div class="slist">${sellE.slice(0, cnd.more ? 1e9 : 10).map((e) => { const y = e.sells[0].y; return `<div class="sitem clk" data-act="sgOpenSim" data-code="${esc(e.code)}" data-sid="${esc(e.sells[0].sv.id)}"><div class="s1"><b>${esc(e.name)}</b>${uniTag(e.code)}<span class="chip ${y.close >= y.avg ? 'up' : 'down'}">${((y.close / y.avg - 1) * 100).toFixed(1)}%</span></div><div class="s2"><span class="chip off">종가 ${fmtNum(y.close, 0)}</span><span class="chip down">전략 ${e.sells.length}개 매도</span>${e.buys.length ? `<span class="chip warnc">매수 신호 ${e.buys.length}개 겹침</span>` : ''}</div><div class="s3 sgl">${side(e, 'sells')}</div><div class="s3">${esc(y.text)}</div>${rowBtns('sell', { code: e.code, name: e.name, sid: e.sells[0].sv.id, id: ownId(e.code), px: e.sells[0].y.close })}</div>`; }).join('')}</div>`;
      if (buyE.length > 10 || sellE.length > 10) h += `<button class="btn sm" data-act="candMore">${cnd.more ? '접기(매수·매도 10종목씩)' : `더 보기(매수 ${Math.max(0, buyE.length - 10)} · 매도 ${Math.max(0, sellE.length - 10)}종목 더)`}</button>`;
      if (!buyE.length && !sellE.length) h += `<p class="muted">${cAll.busy ? '계산하는 중…' : '오늘 신호가 난 종목이 없습니다.'}</p>`;
      return h + `<p class="hint keep">전략 칩을 누르면 그 전략·종목의 시뮬레이션 차트가 열립니다. 같은 종목에 매수·매도 신호가 겹치면 ‘겹침’ 표시가 붙으니 차트로 확인하세요. 한도는 ‘전략별(한도)’에서 정합니다.</p></section>`;
    }
    h += groups.map((g) => {
      const sv = g.sv, hd = headOf(sv), lm = g.lim.budget || g.lim.per || g.lim.qty;
      let x = `<div class="cgrp"><div class="row between cgh"><b>${A.rankMark(sv.id)}${esc(shortName(sv))}${g.sheet.buys.length ? ' ' + riskMark(sv.id) + waitMark(sv.id) : ''}</b><span class="row gap">${hd != null ? `<span class="chip off">${esc(fmtAvg(hd))}</span>` : ''}<button class="btn sm" data-act="candOpen" data-id="${esc(sv.id)}">한도${lm ? ' ✓' : ''}</button></span></div>`;
      x += `<h4 class="tsub buy">매수 후보 <small class="muted">${g.sheet.buys.length ? g.sheet.buys.length + '종목' : '해당 없음'}</small></h4>`;
      if (g.sheet.buys.length) x += `<div class="slist">${g.sheet.buys.slice(0, cnd.more ? 1e9 : 5).map((b) => open(b.code, sv.id, `<div class="s1"><b>${esc(b.name)}</b>${uniTag(b.code)}<span class="amt">${fmtNum(b.qty, 0)}주 · ${fmtNum(b.amt, 0)}원</span></div><div class="s2"><span class="chip off">종가 ${fmtNum(b.close, 0)}</span>${b.cut ? `<span class="chip warnc">${esc(b.cut)}으로 줄임</span>` : ''}</div>${rowBtns('buy', { code: b.code, name: b.name, sid: sv.id, qty: b.qty, px: b.close, amt: b.amt, av: b.av })}`)).join('')}</div>`;
      x += `<h4 class="tsub sell">매도 후보 <small class="muted">${g.sells.length ? g.sells.length + '종목' : '해당 없음'}</small></h4>`;
      if (g.sells.length) x += `<div class="slist">${g.sells.slice(0, cnd.more ? 1e9 : 5).map((y) => open(y.code, sv.id, `<div class="s1"><b>${esc(y.name)}</b>${uniTag(y.code)}<span class="chip ${y.close >= y.avg ? 'up' : 'down'}">${((y.close / y.avg - 1) * 100).toFixed(1)}%</span></div><div class="s2"><span class="chip off">${fmtNum(y.qty, 0)}주</span><span class="chip off">종가 ${fmtNum(y.close, 0)}</span></div><div class="s3">${esc(y.text)}</div>${rowBtns('sell', { code: y.code, name: y.name, sid: sv.id, id: ownId(y.code), px: y.close })}`)).join('')}</div>`;
      if (!cnd.more && (g.sheet.buys.length > 5 || g.sells.length > 5)) x += `<p class="hint keep">${g.sheet.buys.length > 5 ? `매수 ${g.sheet.buys.length - 5}종목` : ''}${g.sheet.buys.length > 5 && g.sells.length > 5 ? ' · ' : ''}${g.sells.length > 5 ? `매도 ${g.sells.length - 5}종목` : ''} 더 있음</p>`;
      return x + '</div>';
    }).join('') + (groups.some((g) => g.sheet.buys.length > 5 || g.sells.length > 5) ? `<button class="btn sm" data-act="candMore">${cnd.more ? '접기' : '모두 펼치기'}</button>` : '');
    return h + `<p class="hint keep">비용 민감 폴더 전략은 제외했습니다. 오늘 신호가 없는 전략은 숨겼습니다. 시작일이 10년 전이라 실제 계좌와는 다를 수 있습니다.</p></section>`;
  }
  function candHtml() {
    const sv = candSv(), S = A.getState();
    if (!sv) return candAllHtml();
    let h = `<section class="card cand" data-tone="indigo"><div class="row between wrap"><h2>전략별 오늘 후보 <small class="muted">${cnd.res && cnd.res.date ? esc(cnd.res.date) + ' 종가 기준' : ''}</small></h2><span class="row gap"><button class="btn sm" data-act="candBack">← 전체</button><button class="btn sm primary" data-act="candPick">전략 바꾸기</button><button class="btn sm" data-act="candRefresh" ${cnd.busy ? 'disabled' : ''}>${cnd.busy ? '계산 중…' : '다시 계산'}</button></span></div>`;
    const lim = limOf(sv.id), r = cnd.res;
    h += `<p class="candname"><b>${esc(shortName(sv))}</b>${headOf(sv) != null ? ` <span class="chip off">${esc(fmtAvg(headOf(sv)))}</span>` : ''}</p>
      <div class="sgrid sgrid3"><label class="sg"><span>전략 총 한도</span><span class="sgi"><input class="inp" inputmode="numeric" data-change="candLimit" data-k="budget" value="${lim.budget || ''}" placeholder="제한 없음"><i>원</i></span></label><label class="sg"><span>종목당 한도</span><span class="sgi"><input class="inp" inputmode="numeric" data-change="candLimit" data-k="per" value="${lim.per || ''}" placeholder="제한 없음"><i>원</i></span></label><label class="sg"><span>1회 매수 금액</span><span class="sgi"><input class="inp" inputmode="numeric" data-change="candLimit" data-k="qty" value="${lim.qty || ''}" placeholder="전략 기본값"><i>원</i></span></label></div>
      <p class="hint keep">한도는 이 전략에만 적용되고 저장됩니다. 총 한도에서는 이 전략으로 기록한 내 보유 매입금(${fmtNum(r ? r.invested : 0, 0)}원)을 뺍니다.</p>`;
    if (!r) return h + `<p class="muted">${cnd.busy ? '이 전략의 신호를 계산하는 중…' : '아직 계산하지 않았습니다.'}</p></section>`;
    if (r.err) return h + `<p class="hint warn">${esc(r.err)}</p></section>`;
    const open = (code, inner) => `<div class="sitem clk" data-act="sgOpenSim" data-code="${esc(code)}" data-sid="${esc(sv.id)}" title="이 전략으로 시뮬레이션 차트 보기">${inner}</div>`;
    const age = r.date ? SM.daysBetween(r.date, todayStr()) : 0;
    if (age > 4) h += `<p class="hint warn">${ic('alert')} 시세가 ${age}일 전(${esc(r.date)})까지만 수집되어 있습니다. 오래된 신호일 수 있습니다.</p>`;
    h += `<h4 class="tsub buy">매수 후보 <small class="muted">${r.sheet.buys.length ? r.sheet.buys.length + '종목' : '해당 없음'}</small></h4>`;
    if (r.sheet.buys.length) h += `<div class="slist">${r.sheet.buys.map((b) => open(b.code, `<div class="s1"><b>${esc(b.name)}</b>${uniTag(b.code)}${b.held ? ' <span class="chip neu" title="내가 이미 보유한 종목이라 새로 사는 것이 아니라 추가 매수입니다">추가 매수</span>' : ''}<span class="amt">${fmtNum(b.qty, 0)}주 · ${fmtNum(b.amt, 0)}원</span></div><div class="s2"><span class="chip off">종가 ${fmtNum(b.close, 0)}</span>${b.cut ? `<span class="chip warnc">${esc(b.cut)}으로 줄임</span>` : ''}</div>${rowBtns('buy', { code: b.code, name: b.name, sid: sv.id, qty: b.qty, px: b.close, amt: b.amt, av: b.av })}`)).join('')}</div>`;
    if (r.blockedN) h += `<p class="hint keep">시뮬레이션상 이미 보유 중이거나 매수 횟수·쉬는 날에 걸려 오늘은 못 사는 신호 ${r.blockedN}건은 뺐습니다.</p>`;
    if (r.sheet.skipped.length) h += `<p class="hint keep">한도로 제외: ${r.sheet.skipped.map((x) => esc(x.name) + '(' + esc(x.reason) + ')').join(', ')}</p>`;
    if (r.sheet.buys.length) h += `<p class="hint keep">합계 ${fmtNum(r.sheet.buys.reduce((a, b) => a + b.amt, 0), 0)}원${r.sheet.remaining != null ? ` · 주문 후 남는 한도 ${fmtNum(r.sheet.remaining, 0)}원` : ''}. 체결은 다음 거래일입니다.</p>`;
    h += `<h4 class="tsub sell">매도 후보 <small class="muted">${r.sells.length ? r.sells.length + '건' : '해당 없음'}</small></h4>`;
    if (r.sells.length) h += `<div class="slist">${r.sells.map((x) => `<div class="sitem clk" data-act="goStock" data-id="${esc(x.id)}"><div class="s1"><b>${esc(x.name)}</b><span class="chip ${x.close >= x.avg ? 'up' : 'down'}">${((x.close / x.avg - 1) * 100).toFixed(1)}%</span></div><div class="s2"><span class="chip off">${fmtNum(x.qty, 0)}주</span><span class="chip off">종가 ${fmtNum(x.close, 0)}</span></div><div class="s3">${esc(x.text)}</div>${rowBtns('sell', { id: x.id, name: x.name, sid: sv.id, qty: x.qty, px: x.close })}</div>`).join('')}</div>`;
    else h += `<p class="hint keep">${r.linked ? `이 전략으로 기록한 보유 ${r.linked}종목 중 오늘 팔 신호는 없습니다.` : '이 전략으로 기록한 내 보유가 없습니다. 매수 등록 때 ‘참고 전략’으로 이 전략을 고르면 여기서 내 매도 후보를 볼 수 있습니다.'}${r.holdUp ? ` 상승 추세라 기간이 지나도 계속 보유하는 종목 ${r.holdUp}개.` : ''}</p>`;
    h += `<h4 class="tsub sell">시뮬레이션 보유 중 매도 신호 <small class="muted">${r.simSells.length ? r.simSells.length + '종목' : '해당 없음'}</small></h4><p class="hint keep">이 전략을 10년 전부터 그대로 따랐다면 지금 들고 있을 종목 중 오늘 팔 신호가 난 종목입니다(내 보유와 무관한 전략 신호).</p>`;
    if (r.simSells.length) h += `<div class="slist">${r.simSells.map((x) => open(x.code, `<div class="s1"><b>${esc(x.name)}</b>${uniTag(x.code)}<span class="chip ${x.close >= x.avg ? 'up' : 'down'}">${((x.close / x.avg - 1) * 100).toFixed(1)}%</span></div><div class="s2"><span class="chip off">${fmtNum(x.qty, 0)}주</span><span class="chip off">종가 ${fmtNum(x.close, 0)}</span></div><div class="s3">${esc(x.text)}</div>${rowBtns('sell', { code: x.code, name: x.name, sid: sv.id, id: ownId(x.code), px: x.close })}`)).join('')}</div>`;
    return h + `<p class="hint">시뮬레이션이 마지막 봉에서 ‘내일 산다’고 본 종목만 보여 줍니다(차트의 B와 같은 기준이지만 시작일이 10년 전이라, 내가 따라하기 시작한 날부터 보려면 ‘전략 따라하기’를 쓰세요). 과거 시험값이 앞으로를 보장하지 않습니다.</p></section>`;
  }
  A.paintCand = () => { const e2 = document.getElementById('candCard'); if (e2) { e2.innerHTML = candHtml(); if (A.compactHints) A.compactHints(e2); } };
  A.fillCand = async (force) => {
    const el = document.getElementById('candCard'); if (!el) return;
    const paint = A.paintCand;
    const S = A.getState(), sv = candSv();
    if (!sv) { // 전체 보기: 오늘 할 일과 같은 계산(모든 전략)을 재사용
      cnd.res = null; if (todo.busy) return paint(); if (!todo.res || force) { cnd.busy = true; paint(); try { await A.fillTodo(!!force); } catch (e) { /* 아래에서 안내 */ } cnd.busy = false; } paint(); return A.fillCandAll(!!force); }
    const lim = limOf(sv.id), key = JSON.stringify([sv.id, lim, (S.stocks || []).map((x) => [x.id, (x.lots || []).length, (x.strats || []).length])]);
    if (!force && cnd.key === key && Date.now() - cnd.at < 300000) return paint();
    if (cnd.busy) return paint(); cnd.busy = true; paint();
    try {
      await A.btMarketLoad();
      const r = await A.planData('', sv.id, { state: true, qty: lim.qty }); r.blockedN = r.buys.filter((b) => b.state === 'blocked').length; r.buys = r.buys.filter((b) => b.state === 'ok');
      const held = new Set(S.stocks.filter((x) => !x.watch && SM.stockSummary(x, S.settings).qty > 0).map((x) => String(x.code || '').trim()));
      let invested = 0, linked = 0, holdUp = 0; const sells = [], cfgNow = sv.cfg;
      for (const st of S.stocks) {
        const q = (st.strats || []).find((x) => x.id === sv.id); if (!q || st.watch) continue;
        const lots = A.stratLotsAll(st, q); if (!lots.length) continue; linked++; invested += lots.reduce((a, l) => a + l.qty * l.price, 0);
        const ds = await A.stockDataset(st); if (!ds || !ds.data) continue; const d = ds.data, idx = d.c.length - 1, sg = SM.exitSignalsAt(d, cfgNow, lots, idx); if (!sg) continue;
        if (sg.levels && sg.levels.upHold) holdUp++;
        if (!sg.signals.length) continue;
        sells.push({ id: st.id, name: st.name, qty: SM.sellQtyOf(sg, lots).qty, close: sg.close, avg: sg.avg, text: [...new Set(sg.signals.map((x) => x.why + ': ' + x.text))].join(' · ') });
      }
      r.simSells = []; // 시뮬레이션이 마지막 봉까지 들고 있는 매수분(전체 기간) 중 오늘 팔 신호가 난 종목
      const cfgSim = lim.qty > 0 ? SM.withBuyAmount(cfgNow, lim.qty) : cfgNow;
      for (const w of repo.list || []) { const c = await A.btRepoLoad(w.code); if (!c || !c.data) continue; const d = c.data; let rs; try { rs = SM.runBacktest(d, Object.assign(clone(cfgSim), { from: '', to: '' }), S.settings); } catch (e) { continue; } if (rs.error || !(rs.openLots || []).length) continue;
        const lots = rs.openLots.map((l) => ({ date: l.date, qty: l.qty, price: l.price, partDone: l.partDone })), sg = SM.exitSignalsAt(d, cfgSim, lots, d.c.length - 1); if (!sg || !sg.signals.length) continue;
        r.simSells.push({ code: w.code, name: w.name, qty: SM.sellQtyOf(sg, lots).qty, close: sg.close, avg: sg.avg, text: [...new Set(sg.signals.map((x) => x.why + ': ' + x.text))].join(' · ') });
        await new Promise((r2) => setTimeout(r2, 0)); }
      r.invested = invested; r.linked = linked; r.holdUp = holdUp; r.sells = sells;
      if (!cAll.cand) { try { cAll.cand = await SM.data.cand(); } catch (e) { cAll.cand = null; } }
      { const u = uniFor(sv, r.date); r.buys = r.buys.concat(u.buys); r.simSells = r.simSells.concat(u.sells); } // 넓은 종목(서버가 미리 계산)
      r.sheet = SM.buildOrderSheet(r.buys, { date: r.date, budget: lim.budget, per: lim.per, invested, held });
      cnd.res = r.date ? r : null; cnd.key = key; cnd.at = Date.now();
    } catch (e) { cnd.res = { err: '계산하지 못했습니다: ' + (e.message || e) }; }
    cnd.busy = false; paint();
  };
  Object.assign(A.handlers, {
    candPick: () => { bt.pickMode = 'cand'; A.openModal(sheetHtml(), () => A.closeModal(), true); },
    candRefresh: () => A.fillCand(true),
    candOpen: (el) => { const S = A.getState(); S.settings.candSid = el.dataset.id; A.save(); A.fillCand(true); },
    recSetTog: (el, e) => { if (e) e.preventDefault(); if (todo.view !== 'sheet') { todo.view = 'sheet'; todo.setOpen = false; return A.fillTodo(false); } todo.setOpen = !todo.setOpen; const d = document.querySelector('#todoCard .recset'); if (d) d.open = todo.setOpen; },
    todoMore: () => { todo.more = !todo.more; paintTodo(); },
    candScope: (el) => { const S = A.getState(); S.settings.candScope = el.dataset.v === 'all' ? 'all' : 'mine'; A.save(); A.fillTodo(false); },
    myStratPick: () => {
      const S = A.getState(), my = A.myStrats(), auto = (() => { const man = S.settings.myStrats; S.settings.myStrats = null; const x = A.myStrats(); S.settings.myStrats = man; return x.ids; })();
      const pa = new Set((A.paAccts ? A.paAccts() : []).flatMap((a) => (a.mix ? a.mix.map((m) => m.sid) : [a.sid]))), core = A.coreStrats();
      const list = strategies().filter((q) => okStrat(q) && !isHidden(q)).sort((a, b) => (my.ids.has(b.id) - my.ids.has(a.id)) || (core.has(b.id) - core.has(a.id)) || (auto.has(b.id) - auto.has(a.id)));
      A.openModal(`<h3>내 전략 고르기 <small class="muted">홈 배지·매수 후보 기준</small></h3><p class="hint keep">지금: ${my.manual ? '직접 고른 목록' : my.core ? '핵심 전략(내 전략이 아직 없음)' : '자동(내 종목 연결·매수 기록)'}. ‘자동’은 자동으로 잡히는 전략, ‘가상 계좌’는 시험 중이라 직접 체크해야 후보에 들어가는 전략입니다. ‘핵심’ 3개가 기본 추천이고 나머지는 참고용입니다.</p>
        <div class="stratlist palist mspick">${list.map((q) => `<label class="chk"><input type="checkbox" name="myStrat" value="${esc(q.id)}" ${my.ids.has(q.id) ? 'checked' : ''}> <span>${esc(shortName(q))}${core.has(q.id) ? ' <small class="coretag">핵심</small>' : ''}${!my.core && auto.has(q.id) ? ' <small class="muted">자동</small>' : ''}${pa.has(q.id) ? ' <small class="muted">가상 계좌</small>' : ''}</span></label>`).join('') || '<p class="muted">저장된 전략이 없습니다.</p>'}</div>
        <div class="btns"><button type="button" class="btn primary" data-act="myStratSave">저장</button><button type="button" class="btn" data-act="myStratAuto">자동으로 되돌리기</button><button type="button" class="btn" data-act="closeModal">취소</button></div>`);
    },
    myStratSave: () => { const S = A.getState(), ids = [...document.querySelectorAll('input[name=myStrat]:checked')].map((x) => x.value); S.settings.myStrats = ids; A.save(); A.closeModal(); A.fillTodo(false); toast(ids.length ? `내 전략 ${ids.length}개로 정했습니다` : '내 전략을 비웠습니다(핵심 전략 후보를 보여 줍니다)'); },
    coreUse: () => { const S = A.getState(), want = SM.CORE_IDS.map((x) => 'seed-' + x); S.settings.hiddenStrats = (S.settings.hiddenStrats || []).filter((x) => !want.includes(x)); const ids = [...A.coreStrats()]; if (!ids.length) return toast('핵심 전략이 목록에 없습니다', true); S.settings.myStrats = ids; S.settings.candScope = 'mine'; A.save(); A.fillTodo(true); toast(`매수 후보를 핵심 전략 ${ids.length}개 기준으로 바꿨습니다`); },
    myStratAuto: () => { const S = A.getState(); S.settings.myStrats = null; A.save(); A.closeModal(); A.fillTodo(false); toast('내 전략을 자동으로 잡습니다'); },
    candMore: () => { cnd.more = !cnd.more; A.paintCand(); },
    candView: (el) => { cnd.view = el.dataset.v === 'strat' ? 'strat' : 'stock'; A.paintCand(); },
    candBack: () => { const S = A.getState(); S.settings.candSid = ''; A.save(); cAll.at = 0; A.fillCand(false); },
  });
  Object.assign(A.changeHandlers, { candLimit: (el) => { const S = A.getState(), sv = candSv(); if (!sv) return; const v = Math.max(0, Math.round(Number(String(el.value).replace(/,/g, '')) || 0)); S.stratLimits = S.stratLimits || {}; S.stratLimits[sv.id] = Object.assign(limOf(sv.id), { [el.dataset.k]: v }); A.save(); setTimeout(() => A.fillCand(true), 0); } });
  /* ---------- 전략 따라하기: 시작일부터 한 계좌(총 자금·동시 보유·종목당 한도)로 시뮬레이션해 차트의 B·S와 같은 ‘내일 주문’을 보여 줌 ---------- */
  const fol = { res: {}, at: 0, busy: false, key: '' };
  const folName = (f) => { const sv = strategies().find((x) => x.id === f.sid); return sv ? shortName(sv) : '(지운 전략)'; };
  const won = (v) => fmtNum(Math.round(v), 0);
  const myQty = (code) => { const S = A.getState(), st = S.stocks.find((x) => !x.watch && String(x.code || '').trim() === code); return st ? SM.stockSummary(st, S.settings).qty : 0; };
  function folHtml() {
    const S = A.getState(), list = S.follows || [];
    let h = `<section class="card follow" data-tone="violet"><div class="row between wrap"><h2>전략 따라하기 <small class="muted">시작일부터 한 계좌로 시뮬레이션</small></h2><span class="row gap">${list.length ? `<button class="btn sm" data-act="folRefresh" ${fol.busy ? 'disabled' : ''}>${fol.busy ? '계산 중…' : '다시 계산'}</button>` : ''}${list.length < 3 ? '<button class="btn sm primary" data-act="folAdd">＋ 따라하기</button>' : ''}</span></div>`;
    if (!list.length) return h + `<p class="hint">전략 하나를 골라 오늘부터 ‘그 전략대로만’ 사고팔면, 앱이 같은 시작일·같은 자금으로 시뮬레이션해서 차트의 매수(B)·매도(S)와 똑같은 <b>내일 할 주문</b>(살 종목·수량, 팔 종목·이유)과 시뮬레이션 계좌의 보유를 보여 줍니다. 오늘 할 일과 달리 시뮬레이션이 10년 전부터가 아니라 내가 시작한 날부터 돌아서 ‘이미 보유 중’ 같은 엇갈림이 없습니다. 최대 3개.</p></section>`;
    for (const f of list) {
      const r = fol.res[f.id], tag = `<b>${esc(folName(f))}</b>`;
      h += `<div class="fol"><div class="folh"><div>${tag}<small class="muted"> · ${esc(f.start)}부터 · 자금 ${won(f.capital)}원 · 1회 ${won(f.qty)}원 · 최대 ${f.maxStocks || '제한 없음'}종목</small></div><button class="btn sm danger" data-act="folDel" data-id="${esc(f.id)}" aria-label="따라하기 삭제">삭제</button></div>`;
      if (!r) { h += `<p class="muted">${fol.busy ? '계산 중…' : '아직 계산하지 않았습니다.'}</p></div>`; continue; }
      if (r.error) { h += `<p class="hint warn">${esc(r.error)}</p></div>`; continue; }
      const open = (code, inner, cls) => `<div class="sitem clk ${cls || ''}" data-act="sgOpenSim" data-code="${esc(code)}" data-sid="${esc(f.sid)}" data-from="${esc(f.start)}" title="같은 시작일로 시뮬레이션 차트 보기">${inner}</div>`;
      h += `<div class="cards small"><div class="stat"><span>시뮬레이션 계좌</span><b class="${r.ret >= 0 ? 'up' : 'down'}">${won(r.value)}원</b><small>${r.ret >= 0 ? '+' : ''}${(r.ret * 100).toFixed(1)}% · ${esc(r.last)} 종가 기준</small></div><div class="stat"><span>현금</span><b>${won(r.cash)}원</b><small>보유 ${r.holdings.length}종목 · 끝난 매매 ${r.closedN}건(이익 ${r.wins})</small></div></div>`;
      h += `<h4 class="tsub buy">내일 매수 <small class="muted">${r.buys.length ? r.buys.filter((b) => !b.blocked.length).length + '건' : '없음'}</small></h4>`;
      if (r.buys.length) h += `<div class="slist">${r.buys.map((b) => open(b.code, `<div class="s1"><b>${esc(b.name)}</b><span class="amt">${fmtNum(b.qty, 0)}주 · 약 ${won(b.amt)}원</span></div><div class="s2"><span class="chip off">종가 ${fmtNum(b.close, 0)}</span>${b.held ? '<span class="chip neu">추가 매수</span>' : ''}${b.blocked.length ? `<span class="chip warnc">못 삼: ${esc(b.blocked.join(', '))}</span>` : ''}</div>`, b.blocked.length ? 'dim' : '')).join('')}</div>`;
      h += `<h4 class="tsub sell">내일 매도 <small class="muted">${r.sells.length ? r.sells.length + '건' : '없음'}</small></h4>`;
      if (r.sells.length) h += `<div class="slist">${r.sells.map((x) => open(x.code, `<div class="s1"><b>${esc(x.name)}</b><span class="amt">${fmtNum(x.qty, 0)}주</span></div><div class="s2"><span class="chip off">종가 ${fmtNum(x.close, 0)}</span>${myQty(x.code) ? `<span class="chip neu">내 보유 ${fmtNum(myQty(x.code), 0)}주</span>` : '<span class="chip warnc">내 계좌엔 없음</span>'}</div><div class="s3">${esc(x.why)} — ${esc(x.text)}</div>`)).join('')}</div>`;
      h += `<h4 class="tsub">시뮬레이션 보유 <small class="muted">${r.holdings.length ? r.holdings.length + '종목' : '없음'}</small></h4>`;
      if (r.holdings.length) h += `<div class="slist">${r.holdings.map((x) => open(x.code, `<div class="s1"><b>${esc(x.name)}</b><span class="chip ${x.ret >= 0 ? 'up' : 'down'}">${(x.ret * 100).toFixed(1)}%</span></div><div class="s2"><span class="chip off">${fmtNum(x.qty, 0)}주 · 평단 ${fmtNum(Math.round(x.avg), 0)}</span><span class="chip off">${esc(x.first)} 매수${x.lots > 1 ? ` 외 ${x.lots - 1}회` : ''}</span>${myQty(x.code) ? `<span class="chip neu">내 보유 ${fmtNum(myQty(x.code), 0)}주</span>` : '<span class="chip warnc">내 계좌엔 없음</span>'}</div>`)).join('')}</div>`;
      h += `</div>`;
    }
    return h + `<p class="hint">체결은 신호 다음 날 시가 가정이라 실제 가격과 조금 다릅니다. 줄을 누르면 같은 시작일의 시뮬레이션 차트(B·S)를 엽니다. 주문을 빠뜨리면 시뮬레이션 계좌와 내 계좌가 벌어지니 ‘내 계좌엔 없음’ 표시를 확인하세요. 과거 시험값이 앞으로를 보장하지 않습니다.</p></section>`;
  }
  A.fillFollow = async (force) => {
    const el = document.getElementById('followCard'); if (!el) return;
    const S = A.getState(), list = S.follows || [], key = JSON.stringify(list);
    const paint = () => { const e2 = document.getElementById('followCard'); if (e2) { e2.innerHTML = folHtml(); if (A.compactHints) A.compactHints(e2); } };
    if (!list.length) { fol.res = {}; return paint(); }
    if (!force && fol.key === key && Date.now() - fol.at < 300000) return paint();
    if (fol.busy) return paint(); fol.busy = true; paint();
    try {
      seedStrategies(); await A.btRepoInit(); await A.btMarketLoad(); const items = [];
      for (const w of repo.list || []) { const c = await A.btRepoLoad(w.code); if (c && c.data) items.push({ code: w.code, name: w.name, data: c.data }); await new Promise((r) => setTimeout(r, 0)); }
      const res = {};
      for (const f of list) { const sv = strategies().find((x) => x.id === f.sid); res[f.id] = !sv || !sv.cfg ? { error: '전략을 찾을 수 없습니다(지웠거나 이름이 바뀜). 삭제 후 다시 추가하세요.' } : SM.followPlan(items, sv.cfg, f, S.settings); await new Promise((r) => setTimeout(r, 0)); }
      fol.res = res; fol.key = key; fol.at = Date.now();
    } catch (e) { fol.res = {}; list.forEach((f) => { fol.res[f.id] = { error: '계산하지 못했습니다: ' + (e.message || e) }; }); }
    fol.busy = false; paint();
  };
  Object.assign(A.handlers, {
    folRefresh: () => A.fillFollow(true),
    folAdd: () => {
      const S = A.getState(), list = strategies().filter((x) => x.cfg && x.folder !== SM.CAUTION_FOLDER && (x.cfg.market || 'KR') === 'KR'), today = (repo.list && repo.list.length && (A.collect && A.collect.status && A.collect.status.updatedAt || '').slice(0, 10)) || todayStr();
      const ord = list.slice().sort((a, b) => (headOf(b) == null ? -1e9 : headOf(b)) - (headOf(a) == null ? -1e9 : headOf(a)));
      A.openModal(`<h3>전략 따라하기 추가</h3><p class="hint">고른 전략을 시작일부터 한 계좌로 시뮬레이션합니다. 시작일은 보통 오늘(앞으로 이 전략대로만 사고팔 날)로 두세요. 지난 날짜로 하면 그날부터 따랐다면 어땠을지 볼 수 있습니다.</p>
        <label>전략<select name="sid">${ord.map((x) => `<option value="${esc(x.id)}">${esc(shortName(x))}${headOf(x) != null ? ` · ${fmtAvg(headOf(x))}` : ''}</option>`).join('')}</select></label>
        <label>시작일<input name="start" type="date" value="${esc(today)}" required></label>
        <label>총 자금(원)<input name="capital" inputmode="numeric" value="10000000"></label>
        <label>1회 매수 금액(원)<input name="qty" inputmode="numeric" value="1000000"><small class="muted">전략의 추가 매수 규칙도 같은 비율로 바뀝니다</small></label>
        <label>동시 보유 최대 종목 수<input name="maxStocks" inputmode="numeric" value="10"></label>
        <label>종목당 한도(원, 0 = 없음)<input name="perStock" inputmode="numeric" value="3000000"></label>
        <div class="btns"><button class="btn primary" type="submit">추가</button><button class="btn" type="button" data-act="closeModal">취소</button></div>`, (fd) => {
        const n = (k, d) => { const v = Number(String(fd.get(k) || '').replace(/,/g, '')); return Number.isFinite(v) && v >= 0 ? v : d; }, start = String(fd.get('start') || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return toast('시작일을 확인하세요', true);
        S.follows = (S.follows || []).concat([{ id: SM.uid(), sid: String(fd.get('sid')), start, capital: n('capital', 10000000) || 10000000, qty: n('qty', 1000000) || 1000000, maxStocks: Math.floor(n('maxStocks', 10)), perStock: n('perStock', 0), created: Date.now() }]).slice(0, 3);
        A.save(); A.closeModal(); toast('따라하기를 추가했습니다. 계산 중…'); A.fillFollow(true);
      });
    },
    folDel: (el) => { const S = A.getState(), f = (S.follows || []).find((x) => x.id === el.dataset.id); if (!f || !confirm(`“${folName(f)}” 따라하기를 지울까요?`)) return; S.follows = S.follows.filter((x) => x.id !== f.id); A.save(); delete fol.res[f.id]; A.fillFollow(true); },
  });
  /* ---------- 종목 차트의 전략 칩: 이 종목에 연결된 전략 하나를 골라 그 전략의 B·S(속 빈 파란 고리)와 ‘내일 B/S’를 내 기록(보라 B·자두 S) 위에 겹쳐 봄 ---------- */
  A.ui.chartStrat = A.ui.chartStrat || {};
  const defaultSels = (st) => { const ids = (st.strats || []).filter((q) => q.cfg).map((q) => q.id || ''), lots = (st.lots || []).filter((l) => SM.lotStrats(l).some((x) => ids.includes(x.id || ''))).sort((a, b) => (a.date < b.date ? 1 : -1)); return lots.length ? SM.lotStrats(lots[0]).map((x) => x.id || '').filter((x) => ids.includes(x)).slice(0, 4) : (ids[0] !== undefined ? [ids[0]] : []); };
  const defaultStrat = (st) => { const ids = (st.strats || []).filter((q) => q.cfg).map((q) => q.id || ''), lots = (st.lots || []).filter((l) => l.strat && ids.includes(l.strat.id || '')).sort((a, b) => (a.date < b.date ? 1 : -1)); return lots.length ? lots[0].strat.id || '' : (ids[0] || ''); };
  const addDaysStr = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
  // 전략 신호 계산: 시작은 내가 이 전략으로 처음 산 날의 1주 전(없으면 최근 약 1년)이라 내 기록과 같은 출발선에서 맞춰짐
  // 이 종목 차트에 쓸 전략 = 연결된 전략 + (연결 안 된) 미리보기 전략
  const stratsFor = (st) => { if (!st) return []; const own = (st.strats || []).filter((q) => q.cfg), have = new Set(own.map((q) => q.id || '')); const pv = ((A.ui.chartPrev || {})[st.id] || []).filter((id) => !have.has(id)).map((id) => { const sv = strategies().find((x) => x.id === id); return sv && sv.cfg ? { id, name: shortName(sv).split(' → ')[0], cfg: clone(sv.cfg), preview: true } : null; }).filter(Boolean); return own.concat(pv); };
  A.stratsFor = stratsFor; A.ui.chartPrev = A.ui.chartPrev || {};
  const addYearsStr = (d, n) => { const t = new Date(Date.parse(d)); t.setUTCFullYear(t.getUTCFullYear() + n); return t.toISOString().slice(0, 10); };
  const RANGES = [['buy', '산 시점부터'], ['1', '1년'], ['3', '3년'], ['5', '5년'], ['10', '10년']]; // 기준일(내 첫 매수일) 몇 년 전부터 전략을 적용할지
  A.ui.chartRange = A.ui.chartRange || {};
  const rangeOf = (st) => (A.ui.chartRange || {})[st.id] || '1';
  A.chartStratMarks = async (st, sid, opt) => {
    const q = stratsFor(st).find((x) => (x.id || '') === sid); if (!q) return null;
    const ds = await A.stockDataset(st); if (!ds || !ds.data) return { err: '시세 데이터가 없어 전략 신호를 그릴 수 없습니다' };
    await A.btMarketLoad(); const S = A.getState(), d = ds.data, last = d.c.length - 1;
    const mine = (st.lots || []).filter((l) => ((SM.lotMain(l) || {}).id || '') === sid).map((l) => l.date).sort(), ro = opt && opt.range != null ? String(opt.range) : null;
    // 기준일: 이 전략으로 산 첫 날 → 없으면 이 종목을 처음 산 날 → 없으면 오늘. ro 가 없으면 예전 방식(내 첫 매수 1주 전 / 최근 1년)
    const anyBuy = (st.lots || []).map((l) => l.date).sort(), ref = mine[0] || anyBuy[0] || d.d[last], wide = ro != null && ro !== 'buy';
    let from = ro == null ? (mine.length ? addDaysStr(mine[0], -7) : d.d[Math.max(0, last - 250)]) : ro === 'buy' ? (mine.length || anyBuy.length ? addDaysStr(ref, -7) : d.d[Math.max(0, last - 250)]) : addYearsStr(ref, -Number(ro));
    if (opt && opt.from) from = String(opt.from); // 매수 시점 차트: 보여 주는 구간 처음부터 신호 계산
    const short = from < d.d[0]; if (short) from = d.d[0]; // 자료가 그만큼 길지 않으면 있는 데까지
    const cfg = Object.assign(clone(q.cfg), { from, to: '' }); let r; try { r = SM.runBacktest(d, cfg, S.settings); } catch (e) { return { err: '전략 신호를 계산하지 못했습니다' }; } if (r.error) return { err: r.error };
    const buys = [], sells = [], buysPx = [], sellsPx = [], sellsRet = []; for (const cy of r.cycles || []) { for (const b of cy.buys || []) { buys.push(b.date); buysPx.push(b.price); } if (!cy.open && cy.endDate) { sells.push(cy.endDate); sellsPx.push(cy.sellPrice); sellsRet.push(cy.ret); } }
    let tomorrow = null, buy = null, sell = null, lv = null;
    try { const stt = SM.entryStatusAt(d, cfg, last, S.settings); if (stt && !stt.sellAll && !stt.rest) { const ok = (stt.rules || []).filter((sr) => !sr.why.length && !(sr.trig && stt.filled) && sr.qty > 0); if (ok.length) { tomorrow = 'B'; buy = { qty: Math.max(...ok.map((x) => x.qty)), px: d.c[last] }; } } } catch (e) { /* 매수 신호 없음으로 */ }
    try { const my = A.stratLots(st, q), lots = my.length ? my : (r.openLots || []).map((l) => ({ date: l.date, qty: l.qty, price: l.price, partDone: l.partDone })), sg = lots.length ? SM.exitSignalsAt(d, my.length ? q.cfg : cfg, lots, last) : null; if (sg) lv = Object.assign({}, sg.levels, { avg: sg.avg });
      if (sg && sg.signals.length) { tomorrow = tomorrow || 'S'; sell = { mine: my.length > 0, qty: SM.sellQtyOf(sg, lots).qty, text: [...new Set(sg.signals.map((x) => x.why + ': ' + x.text))].join(' · ') }; if (sell.mine && tomorrow === 'B') tomorrow = 'S'; } } catch (e) { /* 매도 신호 없음으로 */ }
    const cycles = (r.cycles || []).map((cy) => ({ no: cy.no, start: cy.startDate, end: cy.endDate || null, open: !!cy.open, ret: cy.ret, buys: (cy.buys || []).map((b) => ({ date: b.date, price: b.price, qty: b.qty, seq: b.seq })) }));
    const sm = r.summary || {}; return { buys, sells, buysPx, sellsPx, sellsRet, tomorrow, buy, sell, from, wide, range: ro, ref, short, dataFrom: d.d[0], hasMine: mine.length > 0, asOf: d.d[last], close: d.c[last], cycles, lv, stat: { n: sm.closed, win: sm.winRate, ret: sm.retOnPeak, mdd: sm.peakInvested ? Math.abs(sm.mdd || 0) / sm.peakInvested : null, bh: sm.bh, buyCount: sm.buyCount, open: sm.open } };
  };
  /* ---------- 사이클 카드: 선택한 전략의 지금 사이클(시작·추가 매수·종료 조건)을 전략과 내 기록으로 나란히, 지난 사이클은 한 줄씩 ---------- */
  const cycleHtml = (st, sid, m) => {
    const q = (st.strats || []).find((x) => (x.id || '') === sid && x.cfg), f0 = (v) => fmtNum(v, 0), pct = (v) => (v == null ? '-' : (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%');
    if (!q) return '';
    const nm = shortName({ name: q.name }).split(' → ')[0];
    if (!m || m.err) return `<h4 class="tsub cyname">${esc(nm)}</h4><p class="hint warn">${esc(m ? m.err : '계산하지 못했습니다')}</p>`;
    const mine = (st.lots || []).filter((l) => ((SM.lotMain(l) || {}).id || '') === sid), open = (m.cycles || []).find((c) => c.open), done = (m.cycles || []).filter((c) => !c.open).slice(-3).reverse();
    const near = (c, l) => l.date >= addDaysStr(c.start, -7) && (!c.end || l.date <= addDaysStr(c.end, 7));
    let h = `<h4 class="tsub cyname">${esc(nm)} <small class="muted">· ${esc(m.asOf)} 종가 기준</small></h4>`;
    if (open) {
      const days = SM.daysBetween(open.start, m.asOf), last = open.buys[open.buys.length - 1], sAvg = (() => { let c = 0, t = 0; open.buys.forEach((b) => { c += b.price * b.qty; t += b.qty; }); return t ? c / t : null; })(), sRet = sAvg ? m.close / sAvg - 1 : null;
      const ml = mine.filter((l) => SM.lotRem(st, l) > 0 && near(open, l)), mq = ml.reduce((a, l) => a + SM.lotRem(st, l), 0), mAvg = mq ? ml.reduce((a, l) => a + SM.lotRem(st, l) * l.price, 0) / mq : null, mRet = mAvg ? m.close / mAvg - 1 : null;
      h += `<p class="cyhead"><span class="chip neu">${open.no}사이클 진행 중</span> <b>${days}일째</b> · 매수 ${open.buys.length}회</p><div class="tablewrap"><table class="cytab"><thead><tr><th></th><th>전략</th><th>내 기록</th></tr></thead><tbody>
        ${open.buys.map((b) => { const ln = ml.concat(mine.filter((l) => SM.lotRem(st, l) <= 0 && near(open, l))).filter((l) => Math.abs(Date.parse(l.date) - Date.parse(b.date)) <= 7 * 86400000)[0]; return `<tr><td>${b.seq === 1 ? '시작 B1' : '추가 B' + b.seq}</td><td>${esc(b.date.slice(5))} · ${f0(b.price)}원 · ${f0(b.qty)}주</td><td>${ln ? `${esc(ln.date.slice(5))} · ${f0(ln.price)}원 · ${f0(ln.qty)}주` : '<span class="muted">내 매수 없음</span>'}</td></tr>`; }).join('')}
        <tr><td>평단 · 지금</td><td>${sAvg ? f0(sAvg) + '원 · <b class="' + (sRet >= 0 ? 'rise' : 'fall') + '">' + pct(sRet) + '</b>' : '-'}</td><td>${mAvg ? f0(mAvg) + '원 · <b class="' + (mRet >= 0 ? 'rise' : 'fall') + '">' + pct(mRet) + '</b> · ' + f0(mq) + '주' : '<span class="muted">보유 없음</span>'}</td></tr></tbody></table></div>`;
      const lv = m.lv || {}, parts = []; if (lv.target != null) parts.push(`목표가 ${f0(lv.target)}원`); if (lv.stop != null) parts.push(`손절가 ${f0(lv.stop)}원`); if (lv.trail != null) parts.push(`트레일링 ${f0(lv.trail)}원`); if (lv.holdLeft != null) parts.push(lv.holdLeft > 0 ? `보유 기간 ${lv.holdLeft}거래일 남음` : (lv.upHold ? '보유 기간 지남(상승 추세라 계속 보유)' : '보유 기간 지남'));
      h += `<p class="hint keep"><b>종료 조건</b> ${esc(cfgTexts(q.cfg).exits)}${parts.length ? '<br>지금 기준: ' + parts.join(' · ') : ''}</p>`;
      h += m.tomorrow === 'S' ? `<p class="hint keep"><b class="tmS">내일 S 신호</b> — 이 사이클을 끝내라는 신호입니다.</p>` : m.tomorrow === 'B' ? `<p class="hint keep"><b class="tmB">내일 B 신호</b> — 이 사이클에 추가로 사라는 신호입니다.</p>` : '';
    } else {
      const ml = mine.filter((l) => SM.lotRem(st, l) > 0), mq = ml.reduce((a, l) => a + SM.lotRem(st, l), 0), mAvg = mq ? ml.reduce((a, l) => a + SM.lotRem(st, l) * l.price, 0) / mq : null, mRet = mAvg ? m.close / mAvg - 1 : null;
      h += `<p class="cyhead"><span class="chip off">전략 기준 진행 중인 사이클 없음</span></p>`;
      if (mq > 0) { const lv = m.lv || {}, parts = []; if (lv.target != null) parts.push(`목표가 ${f0(lv.target)}원`); if (lv.stop != null) parts.push(`손절가 ${f0(lv.stop)}원`); if (lv.trail != null) parts.push(`트레일링 ${f0(lv.trail)}원`); if (lv.holdLeft != null) parts.push(lv.holdLeft > 0 ? `보유 기간 ${lv.holdLeft}거래일 남음` : (lv.upHold ? '보유 기간 지남(상승 추세라 계속 보유)' : '보유 기간 지남'));
        h += `<div class="tablewrap"><table class="cytab"><tbody><tr><td>내 보유</td><td>${f0(mq)}주 · 평단 ${f0(mAvg)}원 · <b class="${mRet >= 0 ? 'rise' : 'fall'}">${pct(mRet)}</b> · ${ml.length}회 매수</td></tr></tbody></table></div><p class="hint keep">이 전략으로 기록한 내 보유가 있는데, 전략 시뮬레이션에는 이 기간의 매수 신호가 없었습니다(전략 신호와 다른 날 샀거나, 시뮬레이션의 매수 횟수·쉬는 날 제한에 걸렸을 수 있습니다).<br><b>종료 조건</b> ${esc(cfgTexts(q.cfg).exits)}${parts.length ? '<br>지금 기준: ' + parts.join(' · ') : ''}</p>${m.tomorrow === 'S' ? `<p class="hint keep"><b class="tmS">내일 S 신호</b> — 내 보유를 정리하라는 신호입니다.</p>` : ''}`; }
      else h += `<p class="hint keep">전략 기준으로 지금 보유가 없는 상태입니다. 다음 사이클은 전략이 시작(B1) 신호를 낼 때 시작됩니다.${m.tomorrow === 'B' ? ' <b class="tmB">내일 B1 신호가 있습니다.</b>' : ''}</p>`;
    }
    if (done.length) h += `<h4 class="tsub">지난 사이클</h4><div class="slist">${done.map((c) => { const ml = mine.filter((l) => near(c, l)), ids = new Set(ml.map((l) => l.id)); let pnl = 0, cost = 0; for (const sale of st.sales || []) for (const ln of sale.lines || []) if (ids.has(ln.lotId)) { pnl += ln.pnlKRW; cost += ln.costKRW; } const mr = cost > 0 ? pnl / cost : null;
      return `<div class="sitem"><div class="s1"><b>${c.no}사이클</b> <small class="muted">${esc(c.start.slice(5))} ~ ${esc((c.end || '').slice(5))} · ${SM.daysBetween(c.start, c.end || m.asOf)}일 · B${c.buys.length}</small><span class="chip ${c.ret >= 0 ? 'up' : 'down'}">전략 ${pct(c.ret)}</span></div><div class="s2">${mr != null ? `<span class="chip ${mr >= 0 ? 'up' : 'down'}">내 기록 ${pct(mr)}</span>` : (ml.length ? '<span class="chip off">내 매수 있음 · 아직 매도 기록 없음</span>' : '<span class="chip off">내 기록 없음</span>')}</div></div>`; }).join('')}</div>`;
    return h;
  };
  // 체크한 전략마다 사이클 블록을 쌓아 한 카드에 보여 줌(전략이 없으면 안내)
  A.fillCycles = (st, items) => {
    const el = document.querySelector(`[data-cycle="${st.id}"]`); if (!el) return;
    const hasStrat = stratsFor(st).length > 0; el.hidden = !hasStrat; if (!hasStrat) return;
    const blocks = (items || []).map((it) => cycleHtml(st, it.sid, it.m)).filter(Boolean);
    el.innerHTML = `<h2>사이클 <small class="muted">전략이 시작해서 끝내는 한 덩어리</small></h2>` + (blocks.length ? blocks.join('') + `<p class="hint keep">사이클 = 보유 0에서 첫 매수(B1)로 시작해, 전량 매도(S)로 끝나는 한 덩어리입니다. 전략 칸은 시뮬레이션(내 첫 매수일 1주 전부터)이고, 내 기록 칸은 그 전략으로 기록한 내 매수·매도입니다. 여러 전략을 체크했으면 전략마다 따로 보여 줍니다.</p>` : `<p class="muted">위 차트에서 전략 칩을 고르면 그 전략의 사이클을 보여 줍니다.</p>`);
  };
  const STRAT_COLS = ['#2563eb', '#0d9488', '#9333ea', '#be185d'];
  const selOf = (st) => { const v = A.ui.chartStrat[st.id]; const ids = Array.isArray(v) ? v : (v == null ? defaultSels(st) : (v ? [v] : [])); const have = new Set(stratsFor(st).map((q) => q.id || '')); return ids.filter((x) => have.has(x)).slice(0, 4); };
  A.fillChartStrat = async (st) => {
    const el = document.getElementById('chartStrat'); if (!el || !st || el.dataset.cs !== st.id) return;
    const list = stratsFor(st);
    if (!list.length) { A.setChartMarks && A.setChartMarks(null); A.fillCycles(st, []); el.innerHTML = `<p class="hint keep">아래 <b>‘이 종목에 맞는 전략’</b>에서 전략 줄을 누르면 그 전략의 B·S와 내일 신호가 이 차트에 겹쳐집니다.</p>`; return; }
    const sel = selOf(st), key = sel.join('|');
    const chip = (v, t, on, col, no) => `<button type="button" class="chip ${on ? 'on' : 'off'}" data-act="chartStratPick" data-v="${esc(v)}" ${on && col ? `style="--sc:${col}"` : ''}>${on && col ? '<i class="scdot"></i>' : ''}${esc(t)}</button>`, legend = `<p class="chartleg">${A.qtip('● 보라 B·자두 S = 내 매수·매도<br>○ 색 고리 = 전략 신호(칩의 색과 같음)<br>S 옆 +%/−% = 그 매도의 손익<br>점선 = 내일<br><b>원에 마우스를 올리거나 길게 누르면 가격·정보</b>', '', '차트 표시 보는 법')} <small class="muted">표시 보는 법</small></p>`;
    const head = `<div class="chips chartchips" role="group" aria-label="전략(여러 개 체크 가능, 최대 4개)">${chip('', '전략 없음', !sel.length)}${list.map((q) => { const i = sel.indexOf(q.id || ''); return chip(q.id || '', shortName({ name: q.name }).split(' → ')[0] + (q.preview ? ' · 미리보기' : ''), i >= 0, STRAT_COLS[i], i >= 0 ? i + 1 : 0); }).join('')}</div>`;
    const rgNow = rangeOf(st), rangeChips = sel.length ? `<div class="rangebox"><div class="rangechips" role="group" aria-label="전략을 적용할 기간(내 첫 매수일 기준)"><span class="rglab">기간</span>${RANGES.map(([v, t]) => `<button type="button" class="rgchip ${rgNow === v ? 'on' : ''}" data-act="chartRange" data-v="${v}">${v === 'buy' ? t : '산 시점 ' + t + ' 전'}</button>`).join('')}${A.qtip('<span class="rgcap" id="rgCap">전략을 적용할 기간입니다(내 첫 매수일 기준).</span>', '', '기간 설명')}</div></div>` : '';
    el.innerHTML = head + rangeChips + `<div class="chartnext muted">${sel.length ? '전략 신호를 계산하는 중…' : legend}</div>`;
    if (!sel.length) { A.setChartMarks(null); A.fillCycles(st, []); return; }
    const rg = rangeOf(st), ms = await Promise.all(sel.map((sid) => A.chartStratMarks(st, sid, { range: rg }))); const el2 = document.getElementById('chartStrat'); if (!el2 || el2.dataset.cs !== st.id || selOf(st).join('|') !== key) return;
    const nx = el2.querySelector('.chartnext'); A.fillCycles(st, sel.map((sid, i) => ({ sid, m: ms[i] })));
    { const m0 = ms.find((x) => x && !x.err), cap = document.getElementById('rgCap'); if (m0 && cap) cap.textContent = `기준일 ${m0.ref}${st.lots && st.lots.length ? '(내 첫 매수일)' : '(오늘 · 아직 산 기록 없음)'} 의 ${m0.range === 'buy' ? '1주 전' : m0.range + '년 전'}부터 지금까지 전략을 적용합니다 (${m0.from} ~ ${m0.asOf})${m0.short ? ' · 자료가 이보다 짧아 있는 데까지만' : ''}`; }
    const okList = sel.map((sid, i) => ({ sid, m: ms[i], col: STRAT_COLS[i] })).filter((x) => x.m && !x.m.err);
    A.setChartMarks(okList.length ? { stockId: st.id, list: okList.map((x) => ({ act: x.m.tomorrow === 'B' && x.m.buy ? { k: 'buy', sid: x.sid, qty: x.m.buy.qty, px: x.m.buy.px || x.m.close, label: '+ 보유 매수 기록' } : (x.m.tomorrow === 'S' && x.m.sell && x.m.sell.mine ? { k: 'sell', sid: x.sid, qty: x.m.sell.qty, label: '내 보유 매도 기록' } : null), bf: ((stratBrief(x.sid, x.m.tomorrow === 'S' ? 'exit' : '') || {}).short) || '', tmQty: x.m.buy ? x.m.buy.qty : 0, tmText: x.m.sell ? x.m.sell.text : '', no: sel.indexOf(x.sid) + 1, sid: x.sid, name: shortName({ name: (list.find((q) => (q.id || '') === x.sid) || {}).name || '' }), col: x.col, buys: x.m.buys, sells: x.m.sells, buysPx: x.m.buysPx, sellsPx: x.m.sellsPx, sellsRet: x.m.sellsRet, tomorrow: x.m.tomorrow, tmPx: x.m.tomorrow ? x.m.close : null })) } : null);
    const code = esc(String(st.code || '').trim()), nm = esc(st.name), nmOf = (sid) => esc(shortName({ name: (list.find((q) => (q.id || '') === sid) || {}).name || '' }).split(' → ')[0]);
    let h = '<div class="chartnext-col">'; /* 내일 신호를 맨 위에(차트 바로 아래), 오류는 계속 보이게, 설명은 ? 안에 */
    const errs = sel.map((sid, i) => ({ sid, m: ms[i] })).filter((x) => !x.m || x.m.err);
    const buyers = okList.filter((x) => x.m.tomorrow === 'B' && x.m.buy), sellers = okList.filter((x) => x.m.tomorrow === 'S' && x.m.sell);
    for (const x of sellers) h += `<div class="chartnext-row"><span><b class="tmS">내일 S</b> ${nmOf(x.sid)}${x.m.sell.qty ? ` · ${fmtNum(x.m.sell.qty, 0)}주` : ''} <small class="muted">${esc(x.m.sell.text)}</small>${(() => { const b = stratBrief(x.sid, 'exit'); return b ? `<br><small class="muted" title="${esc(b.full)}">${esc(b.short)}</small>` : ''; })()}</span>${x.m.sell.mine ? `<button type="button" class="btn sm primary" data-act="rowSell" data-id="${esc(st.id)}" data-qty="${esc(x.m.sell.qty)}" data-sid="${esc(x.sid)}">내 보유 매도 기록</button>` : '<small class="muted">(내가 이 전략으로 산 보유분이 없어 시뮬레이션 기준)</small>'}</div>`;
    if (buyers.length) { const q = Math.max(...buyers.map((x) => x.m.buy.qty)), px = buyers[0].m.buy.px; const bdc = A.buyDoneChip(A.buyDone(code, q, buyers[0].m.asOf)); h += `<div class="chartnext-row"><span><b class="tmB">내일 B</b> ${bdc} ${buyers.map((x) => nmOf(x.sid)).join(' · ')} · 후보 <b>${fmtNum(q, 0)}주 · 약 ${fmtNum(Math.round(q * px), 0)}원</b> <small class="muted">(예상 매수가 ≈ ${A.nextOpenTxt()} · 종가 ${fmtNum(px, 0)} 기준${buyers.length > 1 ? ' · 전략 ' + buyers.length + '개가 함께 신호' : ''})</small>${(() => { const b = stratBrief(buyers[0].sid); return b ? `<br><small class="muted" title="${esc(b.full)}">${esc(b.short)}</small>` : ''; })()}</span><button type="button" class="btn sm primary" data-act="rowBuy" data-code="${code}" data-name="${nm}" data-sid="${esc(buyers[0].sid)}" data-sids="${esc(buyers.map((x) => x.sid).join(','))}" data-qty="${esc(q)}" data-px="${esc(px)}">+ 보유 매수</button></div>`; }
    if (!sellers.length && !buyers.length && !errs.length) h += `<div class="muted">내일 신호 없음 · ${esc(okList[0].m.asOf)} 종가 기준</div>`;
    for (const x of errs) h += `<div class="warn">${nmOf(x.sid)}: ${esc(x.m ? x.m.err : '계산하지 못했습니다')}</div>`;
    { // 차트에 고리가 하나도 안 보일 때 이유를 알려 줌(시뮬레이션 시작일 · 전체 기간으로 다시 계산)
      const quiet = okList.filter((x) => !(x.m.buys || []).length && !(x.m.sells || []).length);
      if (quiet.length) { const m0 = quiet[0].m; h += `<div class="noqs">${A.qtip(`계산한 기간(${esc(m0.from)} ~ ${esc(m0.asOf)})에는 이 전략의 과거 매수·매도 신호가 없어 차트에 고리가 없습니다${m0.range === 'buy' ? ' — ‘산 시점부터’는 내 첫 매수 1주 전부터만 계산합니다' : ''}. ${m0.range === '10' ? '' : '<b>기간</b>에서 더 긴 기간을 골라 보세요.'}`, 'warn')} <small>${quiet.map((x) => nmOf(x.sid)).join(' · ')}: 이 기간엔 과거 신호 없음</small></div>`; }
    }
    nx.innerHTML = h + '</div>' + legend + stratCmpHtml(st, sel, ms, list) + '<div id="chartPerf"></div>';
    fillPerf(st, sel, key);
  };
  /* ---------- 전략 비교(지금 기간) · 기간별 성적: 여러 전략을 살펴보며 투자할 때 한눈에 ---------- */
  const pctS = (v) => (v == null ? '-' : (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%');
  const statCells = (x) => !x ? '<td colspan="4" class="muted">계산 못함</td>' : `<td>${x.n == null ? '-' : x.n + '회'}${x.open ? `<small class="muted"> +보유${x.open}</small>` : ''}</td><td>${x.win == null ? '-' : Math.round(x.win * 100) + '%'}</td><td class="${x.ret == null ? '' : x.ret >= 0 ? 'rise' : 'fall'}"><b>${pctS(x.ret)}</b></td><td class="fall">${x.mdd == null ? '-' : pctS(-Math.abs(x.mdd))}</td>`;
  function stratCmpHtml(st, sel, ms, list) {
    const rows = sel.map((sid, i) => ({ sid, m: ms[i], col: STRAT_COLS[i] })).filter((x) => x.m && !x.m.err); if (!rows.length) return '';
    const nm = (sid) => esc(shortName({ name: (list.find((q) => (q.id || '') === sid) || {}).name || '' }).split(' → ')[0]);
    return `<div class="tablewrap stcmp"><table class="cytab"><thead><tr><th>전략 (이 기간)</th><th>거래</th><th>승률</th><th>수익</th><th>낙폭</th><th>내일</th></tr></thead><tbody>${rows.map((x) => `<tr><td><i class="scdot" style="background:${x.col}"></i>${nm(x.sid)}</td>${statCells(x.m.stat)}<td>${x.m.tomorrow === 'B' ? '<b class="tmB">B</b>' : x.m.tomorrow === 'S' ? '<b class="tmS">S</b>' : '<span class="muted">-</span>'}</td></tr>`).join('')}</tbody></table></div><p class="hint keep"><small>수익 = 투입 최대금 대비 전략 수익률 · 낙폭 = 최대 낙폭 · 표본이 적으면(거래 10회 미만) 참고만 하세요. 과거 성적이 미래를 보장하지 않습니다.</small></p>`;
  }
  async function fillPerf(st, sel, key) {
    const box = document.getElementById('chartPerf'); if (!box || !sel.length) return;
    const list = stratsFor(st), nmOf = (sid) => esc(shortName({ name: (list.find((q) => (q.id || '') === sid) || {}).name || '' }).split(' → ')[0]);
    box.innerHTML = '<p class="muted">기간별 성적을 계산하는 중…</p>';
    const out = [];
    for (const [k, sid] of sel.entries()) {
      const cells = [];
      for (const [v, t] of RANGES) { const m = await A.chartStratMarks(st, sid, { range: v }).catch(() => null); cells.push({ v, t, m }); await new Promise((r) => setTimeout(r, 0)); const b2 = document.getElementById('chartPerf'); if (!b2 || selOf(st).join('|') !== key) return; }
      out.push(`<details class="perfbox" ${k === 0 ? 'open' : ''}><summary><i class="scdot" style="background:${STRAT_COLS[k]}"></i><b>${nmOf(sid)}</b> 기간별 성적</summary><div class="tablewrap"><table class="cytab"><thead><tr><th>기간</th><th>거래</th><th>승률</th><th>수익</th><th>낙폭</th></tr></thead><tbody>${cells.map((c) => `<tr class="pfrow ${rangeOf(st) === c.v ? 'on' : ''}" data-act="chartRange" data-v="${c.v}" role="button" tabindex="0"><td>${c.v === 'buy' ? '산 시점부터' : c.t + ' 전'}${c.m && c.m.short ? '<small class="muted"> 자료짧음</small>' : ''}</td>${statCells(c.m && !c.m.err ? c.m.stat : null)}</tr>`).join('')}</tbody></table></div></details>`);
    }
    const b3 = document.getElementById('chartPerf'); if (b3 && selOf(st).join('|') === key) b3.innerHTML = out.join('') + '<p class="hint keep"><small>줄을 누르면 그 기간으로 차트를 바꿉니다. 같은 전략이라도 어느 기간을 보느냐에 따라 성적이 크게 달라질 수 있으니 여러 기간을 함께 보세요.</small></p>';
  }
  Object.assign(A.handlers, { chartSimAll: () => { const st = A.curStock && A.curStock(); if (!st) return; A.ui.chartRange = Object.assign(A.ui.chartRange || {}, { [st.id]: '1' }); A.fillChartStrat(st); }, chartRange: (el) => { const st = A.curStock && A.curStock(); if (!st) return; A.ui.chartRange = Object.assign(A.ui.chartRange || {}, { [st.id]: el.dataset.v || '1' }); A.fillChartStrat(st); }, chartStratPick: (el) => { // 칩 = 체크 토글(최대 4개, 넘으면 가장 먼저 켠 것부터 끔), ‘전략 없음’은 모두 끔
    const st = A.curStock && A.curStock(); if (!st) return; const v = el.dataset.v || ''; let sel = selOf(st);
    if (!v) sel = []; else if (sel.includes(v)) sel = sel.filter((x) => x !== v); else { sel.push(v); if (sel.length > 4) sel.shift(); }
    A.ui.chartStrat[st.id] = sel; A.fillChartStrat(st); } });
  /* ---------- 후보에서 연 시뮬레이션 차트: 그 종목을 후보로 올린 전략들을 체크해 한 차트에서 겹쳐 봄(주 전략은 사이클·B·S 전체, 나머지는 색 고리) ---------- */
  const multiOk = () => { const m = bt.multi; return !!m && String(bt.datasetId || '') === repoId(m.code) && m.cand.length > 1; };
  const multiChips = (cols) => {
    const m = bt.multi, prim = bt.strategyId; if (!m) return '';
    return m.cand.map((sid) => { const sv = strategies().find((x) => x.id === sid); if (!sv) return ''; const isP = sid === prim, on = isP ? !m.primOff : m.on.includes(sid), col = isP ? '#2563eb' : (cols && cols[sid]) || '';
      return `<button type="button" class="chip ${on ? 'on' : 'off'}" data-act="multiToggle" data-sid="${esc(sid)}" ${on && col ? `style="--sc:${col}"` : ''}>${on && col ? '<i class="scdot"></i>' : ''}${esc(shortName(sv).split(' → ')[0])}${isP ? ' · 주' : ''}</button>`; }).join('');
  };
  function multiHtml() {
    if (!multiOk()) return '';
    const m = bt.multi, opts = m.cand.map((sid) => { const sv = strategies().find((x) => x.id === sid); return sv ? `<option value="${esc(sid)}" ${sid === bt.strategyId ? 'selected' : ''}>${esc(shortName(sv).split(' → ')[0])}</option>` : ''; }).join('');
    return `<div class="multistrat" id="multiStrat"><div class="lbl">이 종목을 후보로 올린 전략 <small class="muted">· 체크하면 한 차트에 겹쳐 보입니다</small></div><div class="chips chartchips" id="multiChips">${multiChips({})}</div><label class="multiprim"><span class="muted">주 전략(아래 결과의 기준 · 차트에 사이클·B·S 전체로 그릴 전략)</span><select class="inp" data-change="multiPrimary">${opts}</select></label><p class="hint keep">체크한 주 전략은 파란 원 B·S와 사이클 띠로, 나머지 체크한 전략은 <b>색 고리</b> B·S로 겹쳐 그립니다. <b>주 전략도 체크를 끌 수 있습니다</b>(차트에서만 숨고 아래 결과는 그대로이니, 다른 전략끼리 비교할 때 끄면 됩니다). 전략마다 색·높이가 다릅니다.</p></div>`;
  }
  // 전략 하나의 B·S 날짜 목록(겹쳐 그리기용)
  A.simMarksFor = (d, cfg, settings) => {
    let r; try { r = SM.runBacktest(d, cfg, settings); } catch (e) { return null; } if (!r || r.error) return null;
    const buys = [], sells = [], buysPx = [], sellsPx = [], sellsRet = [], last = d.c.length - 1;
    for (const cy of (r.cycles || []).concat(r.openCycle ? [r.openCycle] : [])) { for (const b of cy.buys || []) { buys.push(b.date); buysPx.push(b.price); } if (!cy.open && cy.endDate) { sells.push(cy.endDate); sellsPx.push(cy.sellPrice); sellsRet.push(cy.ret); } }
    let tomorrow = null, buy = null, sell = null; // 마지막 봉 종가 기준 ‘내일’ 신호(시뮬레이션 상태 기준)
    try { const stt = SM.entryStatusAt(d, cfg, last, settings); if (stt && !stt.sellAll && !stt.rest) { const ok = (stt.rules || []).filter((sr) => !sr.why.length && !(sr.trig && stt.filled) && sr.qty > 0); if (ok.length) { tomorrow = 'B'; buy = { qty: Math.max(...ok.map((x) => x.qty)) }; } } } catch (e) { /* 매수 신호 없음 */ }
    try { const lots = (r.openLots || []).map((l) => ({ date: l.date, qty: l.qty, price: l.price, partDone: l.partDone })), sg = lots.length ? SM.exitSignalsAt(d, cfg, lots, last) : null; if (sg && sg.signals.length) { tomorrow = 'S'; sell = { text: [...new Set(sg.signals.map((x) => x.why + ': ' + x.text))].join(' · ') }; } } catch (e) { /* 매도 신호 없음 */ }
    return { buys, sells, buysPx, sellsPx, sellsRet, tomorrow, buy, sell, close: d.c[last], asOf: d.d[last] };
  };
  A.fillMulti = async () => {
    const stored = allDS()[bt.datasetId], r0 = bt.result; if (!stored || !stored.data || !r0) { A.setBtStrats && A.setBtStrats(null); return; }
    await A.btMarketLoad(); const S = A.getState(), data = stored.data, prim = bt.strategyId, multi = multiOk(), m = bt.multi, list = [], cols = {}; let k = 1;
    const psv = strategies().find((x) => x.id === prim), pname = psv ? shortName(psv).split(' → ')[0] : '선택한 전략';
    const pm = A.simMarksFor(data, Object.assign(clone(r0.cfg || bt.cfg), { from: (bt.cfg && bt.cfg.from) || '', to: (bt.cfg && bt.cfg.to) || '' }), S.settings), hidePrim = multi && m.primOff;
    if (pm && !hidePrim) list.push({ act: pm.tomorrow === 'B' && pm.buy ? { k: 'buy', sid: prim, qty: pm.buy.qty, px: pm.close, label: '+ 보유 매수 기록' } : null, bf: ((stratBrief(prim, pm.tomorrow === 'S' ? 'exit' : '') || {}).short) || '', tmQty: pm.buy ? pm.buy.qty : 0, tmText: pm.sell ? pm.sell.text : '', no: 1, sid: prim, name: pname, col: '#2563eb', buys: [], sells: [], tomorrow: pm.tomorrow, tmPx: pm.tomorrow ? pm.close : null }); // 주 전략의 B·S는 사이클로 이미 그려짐 → 내일 신호만
    if (multi) for (const sid of m.cand) { if (sid === prim || !m.on.includes(sid)) continue; const sv = strategies().find((x) => x.id === sid); if (!sv || !sv.cfg) continue; const cfg = Object.assign(clone(sv.cfg), { from: (bt.cfg && bt.cfg.from) || '', to: (bt.cfg && bt.cfg.to) || '' }), mk = A.simMarksFor(data, cfg, S.settings); if (!mk) continue; const col = STRAT_COLS[Math.min(k, STRAT_COLS.length - 1)]; const no = k + 1; k++; cols[sid] = col; list.push({ act: mk.tomorrow === 'B' && mk.buy ? { k: 'buy', sid, qty: mk.buy.qty, px: mk.close, label: '+ 보유 매수 기록' } : null, bf: ((stratBrief(sid, mk.tomorrow === 'S' ? 'exit' : '') || {}).short) || '', tmQty: mk.buy ? mk.buy.qty : 0, tmText: mk.sell ? mk.sell.text : '', no, sid, name: shortName(sv).split(' → ')[0], col, buys: mk.buys, sells: mk.sells, buysPx: mk.buysPx, sellsPx: mk.sellsPx, sellsRet: mk.sellsRet, tomorrow: mk.tomorrow, tmPx: mk.tomorrow ? mk.close : null, brief: mk }); }
    A.setBtStrats(list); const el = document.getElementById('multiChips'); if (el) el.innerHTML = multiChips(cols);
    const nx = document.getElementById('simNext'); if (nx) { // 차트 아래 ‘내일 B/S’ 한 줄(전략 요약 포함)
      const rows = []; const add = (nm, mk, sid) => { if (!mk || !mk.tomorrow) return; const br = stratBrief(sid, mk.tomorrow === 'S' ? 'exit' : ''); rows.push(`<div class="chartnext-row"><span><b class="${mk.tomorrow === 'S' ? 'tmS' : 'tmB'}">내일 ${mk.tomorrow}</b> ${esc(nm)}${mk.tomorrow === 'B' && mk.buy ? ` · 후보 <b>${fmtNum(mk.buy.qty, 0)}주 · 약 ${fmtNum(Math.round(mk.buy.qty * mk.close), 0)}원</b>` : ''} <small class="muted">(예상 ${mk.tomorrow === 'B' ? '매수가' : '매도가'} ≈ ${A.nextOpenTxt()} · 종가 ${fmtNum(mk.close, 0)}원 기준)</small>${mk.tomorrow === 'S' && mk.sell ? ` <small class="muted">${esc(mk.sell.text)}</small>` : ''}${br ? `<br><small class="muted" title="${esc(br.full)}">${esc(br.short)}</small>` : ''}</span></div>`); };
      if (!hidePrim) add(pname, pm, prim); if (multi) for (const x of list) if (x.sid !== prim) add(x.name, x.brief, x.sid);
      nx.innerHTML = rows.length ? `<div class="chartnext-col">${rows.join('')}</div>` : `<small class="muted">${pm ? `내일 신호 없음 · ${esc(pm.asOf)} 종가 기준(시뮬레이션 상태 기준)` : ''}</small>`;
    }
  };
  Object.assign(A.handlers, {
    multiToggle: (el) => { const m = bt.multi; if (!m) return; const sid = el.dataset.sid; if (sid === bt.strategyId) { m.primOff = !m.primOff; A.render(); return; } m.on = m.on.includes(sid) ? m.on.filter((x) => x !== sid) : m.on.concat(sid); A.fillMulti(); }, // 주 전략도 체크를 끌 수 있음: 차트의 사이클·B·S만 숨기고 아래 결과(수익률 등)는 그대로
  });
  Object.assign(A.changeHandlers, {
    multiPrimary: async (el) => { const sv = strategies().find((x) => x.id === el.value); if (!sv || !sv.cfg || !bt.multi) return; if (!bt.multi.on.includes(el.value)) bt.multi.on.push(el.value); bt.multi.primOff = false; bt.strategyId = sv.id; bt.cfg = Object.assign(clone(sv.cfg), { from: (bt.cfg && bt.cfg.from) || '', to: '' }); bt.result = null; bt.val = null; bt.cmp = null; A.render(); await A.handlers.btRun(); },
  });
  /* ---------- 매수 사유(자동): 체크한 전략들의 매수 조건이 신호일(매수일 직전 거래일)에 어떻게 참이었는지 문장으로 ---------- */
  A.buyWhy = async (st, lot) => {
    const list = SM.lotStrats(lot); if (!list.length) return false;
    let ds = null; try { ds = await A.stockDataset(st); } catch (e) { ds = null; } if (!ds || !ds.data) return false;
    await A.btMarketLoad(); const d = ds.data; let idx = -1; for (let i = d.d.length - 1; i >= 0; i--) if (d.d[i] < lot.date) { idx = i; break; } if (idx < 0) return false;
    const out = [];
    for (const sx of list) {
      const q = (st.strats || []).find((x) => (sx.id ? x.id === sx.id : x.name === sx.name) && x.cfg); if (!q) continue; let sig = []; try { sig = SM.entrySignalsAt(d, q.cfg, idx); } catch (e) { sig = []; }
      const e = sig[0]; out.push({ sid: sx.id || '', name: shortName({ name: sx.name }).split(' → ')[0], asOf: d.d[idx], text: e && e.why && e.why.length ? e.why.map((c) => plainTxt(condSummary(c))).join(' 그리고 ') : (e ? '매수 조건 충족' : '그날 이 전략의 매수 신호는 없었습니다(직접 판단으로 산 매수)') });
    }
    if (!out.length) return false; lot.why = out; A.save(); if (A.ui.view === 'stocks') A.render(); return true;
  };
  /* ---------- 매수 시점 차트: 그 매수일 앞뒤 구간에 내 매수(보라 B)와 체크한 전략의 신호(색 고리)를 보여 주고, 사진으로 메모에 첨부할 수 있음 ---------- */
  let lotChartObj = null;
  // 매수 시점 차트용 전략 표시: 구간 처음부터 계산, 이름·체결가 말풍선, 구간이 오늘까지면 ‘내일 매수 예상’(점선 고리)도
  const lotMarks = async (st, strats, from, toLast) => { const marks = []; for (const [k, sx] of (strats || []).slice(0, 4).entries()) { const m = sx.id ? await A.chartStratMarks(st, sx.id, { from }).catch(() => null) : null; if (m && !m.err) marks.push({ col: STRAT_COLS[k], no: k + 1, name: (k === 0 && strats.length > 1 ? '주 · ' : '') + shortName({ name: sx.name }).split(' → ')[0], buys: m.buys, sells: m.sells, buysPx: m.buysPx, sellsPx: m.sellsPx, sellsRet: m.sellsRet, tomorrow: toLast ? m.tomorrow : null, tmPx: m.buy ? m.buy.px : null }); } return marks; };
  const sliceData = (d, i0, i1) => { const o = {}; for (const k of Object.keys(d)) { const v = d[k]; o[k] = Array.isArray(v) && v.length === d.d.length ? v.slice(i0, i1 + 1) : v; } return o; };
  A.handlers.lotChart = async (el) => {
    const st = A.curStock && A.curStock(); const lot = st && st.lots.find((l) => l.id === el.dataset.id); if (!lot) return;
    A.openModal(`<h3>매수 시점 차트 · ${esc(st.name)} ${lot.no}번 · ${esc(lot.date)}</h3><div id="lcWhy" class="lwhy"><span class="muted">매수 사유를 계산하는 중…</span></div><div class="chartread" id="lcRead"></div><div class="chartwrap" id="lcHost" style="min-height:300px"></div><p class="hint keep" id="lcMsg"></p><div class="btns"><button type="button" class="btn" data-act="lotChartShot" data-id="${esc(lot.id)}">사진으로 이 매수의 메모(매수 사유)에 첨부</button><button type="button" class="btn primary" data-act="closeModal">닫기</button></div>`, null, true);
    const ds = await A.stockDataset(st).catch(() => null), msg = document.getElementById('lcMsg');
    if (!ds || !ds.data) { if (msg) msg.innerHTML = '이 종목의 가격 데이터가 없어 차트를 그릴 수 없습니다(자동 수집 대상이거나 연결된 데이터가 필요).'; const w0 = document.getElementById('lcWhy'); if (w0) w0.innerHTML = (lot.why || []).map((w) => `<div>· <b>${esc(w.name)}</b>: ${esc(w.text)}</div>`).join('') || '<span class="muted">저장된 자동 사유가 없습니다.</span>'; return; }
    if (!(lot.why || []).length && SM.lotStrats(lot).length) await A.buyWhy(st, lot);
    const w = document.getElementById('lcWhy'); if (w) w.innerHTML = (lot.why || []).length ? `<b>매수 사유(자동)</b>${lot.why.map((x) => `<div>· <b>${esc(x.name)}</b>: ${esc(x.text)} <small class="muted">(${esc(x.asOf)} 종가 기준)</small></div>`).join('')}` : '<span class="muted">이 매수에는 참고 전략이 기록되지 않아 자동 사유가 없습니다(매수 기록 수정에서 전략을 체크하면 생깁니다).</span>';
    const d = ds.data, i1x = (() => { let j = d.d.length - 1; const end = addDaysStr(lot.date, 60); while (j > 0 && d.d[j] > end) j--; return j; })(), i0 = Math.max(0, (() => { const from = addDaysStr(lot.date, -120); let j = 0; while (j < d.d.length && d.d[j] < from) j++; return j; })());
    const last = d.d.length - 1, pend = lot.date > d.d[last], marks = await lotMarks(st, SM.lotStrats(lot), d.d[i0], i1x === last);
    if (!document.getElementById('lcHost')) return; if (lotChartObj) { try { lotChartObj.destroy(); } catch (e) { /* 이전 차트 정리 */ } }
    lotChartObj = A.mountMiniChart(document.getElementById('lcHost'), document.getElementById('lcRead'), sliceData(d, i0, i1x), { lots: [{ date: lot.date, no: lot.no, price: lot.price, qty: lot.qty }], strats: marks.length ? marks : null });
    const noM = SM.lotStrats(lot).length && !marks.length ? ' <b>전략 신호를 그리지 못했습니다</b>(이 종목에 전략 설정이 없거나 시세가 부족).' : '';
    if (msg) msg.innerHTML = `매수일 앞 120일 ~ 뒤 60일 구간입니다. 보라 B = 내 매수, 색 고리 = 전략의 매수(B)·매도(S) 신호${marks.length > 1 ? '(전략마다 색이 다름, 첫째가 주 전략)' : ''}${marks.some((m) => m.tomorrow) ? ', 주황 점선 고리 = 마지막 종가 기준 내일 신호' : ''}.${pend ? ` <b>${esc(lot.date)} 시세는 아직 없어</b> 내 매수를 마지막 봉(${esc(d.d[last])})에 점선 B로 표시했습니다. 시세가 들어오면 제자리에 그려집니다.` : ''}${noM}`;
  };
  // 사유 에디터에서 쓰는 차트 사진: 화면 밖에서 차트를 그려 PNG로 돌려줌(모달을 열 필요 없음)
  // o: { center 기준일, before/after 앞뒤 일수, lots:[{date,no}], sells:[...], strats:[{id,name}], title, why:[문장] }
  A.eventChartBlob = async (st, o) => {
    const ds = await A.stockDataset(st).catch(() => null); if (!ds || !ds.data) return { err: '이 종목의 가격 데이터가 없어 차트를 만들 수 없습니다(자동 수집 대상이거나 연결된 데이터가 필요).' };
    const d = ds.data, end = addDaysStr(o.center, o.after || 0), from = addDaysStr(o.center, -(o.before || 120)); let i1 = d.d.length - 1; while (i1 > 0 && d.d[i1] > end) i1--; let i0 = 0; while (i0 < d.d.length && d.d[i0] < from) i0++; i0 = Math.max(0, Math.min(i0, i1 - 5));
    const marks = await lotMarks(st, o.strats || [], d.d[i0], i1 === d.d.length - 1);
    const host = document.createElement('div'), rd = document.createElement('div'); host.className = 'chartwrap'; host.style.cssText = 'position:fixed;left:-9999px;top:0;width:760px;height:440px;'; document.body.appendChild(host); document.body.appendChild(rd); rd.style.display = 'none';
    let ch = null; try {
      ch = A.mountMiniChart(host, rd, sliceData(d, i0, i1), { lots: o.lots || [], sells: o.sells || [], strats: marks.length ? marks : null });
      await new Promise((r) => setTimeout(r, 450)); const cv = host.querySelector('canvas'); if (!cv) return { err: '차트를 그리지 못했습니다' };
      const blob = await new Promise((r) => cv.toBlob(r, 'image/png')); if (!blob) return { err: '차트를 사진으로 만들지 못했습니다' };
      return { blob, title: o.title, why: o.why || [] };
    } finally { if (ch) { try { ch.destroy(); } catch (e) { /* 정리 */ } } host.remove(); rd.remove(); }
  };
  const sellMarks = (st) => (st.sales || []).map((x) => ({ date: x.date, price: x.price, qty: x.qty, pnl: x.pnlLocal, cost: (x.lines || []).reduce((a, l) => a + (l.costLocal || 0), 0), lots: (x.lines || []).map((l) => l.lotNo) })).filter((x) => x.date);
  A.lotChartBlob = async (st, lot) => {
    if (!(lot.why || []).length && SM.lotStrats(lot).length) await A.buyWhy(st, lot).catch(() => false);
    return A.eventChartBlob(st, { center: lot.date, before: 120, after: 60, lots: [{ date: lot.date, no: lot.no, price: lot.price, qty: lot.qty }], strats: SM.lotStrats(lot), title: `매수 시점 차트 · ${st.name} ${lot.no}번 (${lot.date}, 앞 120일~뒤 60일 · 보라 B = 내 매수)`, why: (lot.why || []).map((x) => `${x.name}: ${x.text}`) });
  };
  A.saleChartBlob = (st, sale) => A.eventChartBlob(st, { center: sale.date, before: 120, after: 30, lots: (st.lots || []).map((l) => ({ date: l.date, no: l.no })), sells: sellMarks(st), strats: [], title: `매도 시점 차트 · ${st.name} (${sale.date}, 앞 120일~뒤 30일 · 보라 B = 내 매수, 자두 S = 내 매도)` });
  // 지금 보고 있는 차트: 오늘 기준 최근 약 6개월 + 내 매수·매도 + 지금 종목 화면에서 켠 전략 신호
  A.nowChartBlob = async (st) => {
    const ds = await A.stockDataset(st).catch(() => null), last = ds && ds.data ? ds.data.d[ds.data.d.length - 1] : todayStr();
    const sel = selOf(st), sx = sel.map((id) => { const q = stratsFor(st).find((x) => (x.id || '') === id); return q ? { id, name: q.name } : null; }).filter(Boolean);
    return A.eventChartBlob(st, { center: last, before: 180, after: 0, lots: (st.lots || []).map((l) => ({ date: l.date, no: l.no })), sells: sellMarks(st), strats: sx, title: `현재 차트 · ${st.name} (${last} 기준, 최근 6개월${sx.length ? ' · 켠 전략 ' + sx.map((x) => shortName({ name: x.name }).split(' → ')[0]).join(', ') : ''})` });
  };
  // 매수 창 참고용: 이 종목에 연결된 전략들이 ‘내일 사라’고 하는 수량·금액
  A.fillStratQty = async (st) => {
    const host = document.getElementById('stratQty'); if (!host || !st) return;
    const list = stratsFor(st).slice(0, 4); if (!list.length) { host.innerHTML = ''; return; }
    host.innerHTML = '<small class="muted">전략 참고 수량을 계산하는 중…</small>';
    const res = await Promise.all(list.map((q) => A.chartStratMarks(st, q.id || '').catch(() => null))); const h2 = document.getElementById('stratQty'); if (!h2 || h2.dataset.done) return;
    const rows = list.map((q, i) => { const m = res[i], nm = esc(shortName({ name: q.name }).split(' → ')[0]); if (!m || m.err) return `<div class="sq-row"><b>${nm}</b> <small class="muted">${esc(m ? m.err : '계산 못 함')}</small></div>`;
      return m.tomorrow === 'B' && m.buy ? `<button type="button" class="sq-row on" data-act="fillQty" data-qty="${esc(m.buy.qty)}" data-px="${esc(m.close || '')}"><b>${nm}</b><span>내일 매수 <b>${fmtNum(m.buy.qty, 0)}주</b> · 약 ${fmtNum(Math.round(m.buy.qty * m.close), 0)}원</span><em>수량 넣기</em></button>` : `<div class="sq-row"><b>${nm}</b> <small class="muted">${m.tomorrow === 'S' ? '지금은 매도 신호' : '내일 매수 신호 없음'}</small></div>`; });
    h2.innerHTML = `<div class="lbl">전략 참고 수량 <small class="muted">(${esc(res.find((m) => m && !m.err) ? res.find((m) => m && !m.err).asOf : '')} 종가 기준 · 눌러서 수량 넣기)</small></div>${rows.join('')}`;
  };
  A.handlers.lotChartShot = async (el) => {
    const st = A.curStock && A.curStock(), lot = st && st.lots.find((l) => l.id === el.dataset.id), cv = document.querySelector('#lcHost canvas'); if (!lot || !cv) return toast('차트가 아직 그려지지 않았습니다', true);
    try {
      const blob = await new Promise((r) => cv.toBlob(r, 'image/png')); const { id } = await SM.media.putImage(new File([blob], 'buy-chart.png', { type: 'image/png' }));
      const key = 'lot_' + lot.id, cur = await SM.media.getNote(key), why = (lot.why || []).map((x) => `<br>· ${esc(x.name)}: ${esc(x.text)}`).join('');
      await SM.media.saveNote(key, (cur ? cur.html : '') + `<p><b>매수 시점 차트 (${esc(lot.date)})</b>${why}</p><img data-img="${id}" style="width:100%"><br>`);
      toast('차트를 이 매수의 메모(매수 사유)에 사진으로 첨부했습니다'); A.render();
    } catch (e) { toast('첨부하지 못했습니다: ' + (e.message || e), true); }
  };
  /* ---------- 종목 탭 ‘전체 보드’: 보유·관심을 한 화면에 — 팔 것 / 살 것 / 손익 / 전략을 한눈에 ---------- */
  A.ui.boardFilter = A.ui.boardFilter || 'all';
  A.stockBoard = (seg) => {
    const S = A.getState(), set = S.settings, r = todo.res, f = A.ui.boardFilter, sells = new Map(((r && r.sells) || []).map((x) => [x.id, x])), buys = new Map(((r && r.sheet && r.sheet.buys) || []).map((b) => [b.code, b]));
    const held = S.stocks.filter((x) => !x.watch), watch = S.stocks.filter((x) => x.watch);
    let tot = 0, cost = 0; const rows = held.map((st) => {
      const sm = SM.stockSummary(st, set); if (sm.qty > 0 && sm.value != null) { tot += sm.value * (st.market === 'US' ? set.fxNow : 1); cost += sm.costKRW; }
      const code = String(st.code || '').trim(), sell = sells.get(st.id) || null, buy = buys.get(code) || null, open = st.lots.filter((l) => SM.lotRem(st, l) > 0).map((l) => l.date).sort()[0];
      return { st, sm, sell, buy, days: open ? SM.daysBetween(open, todayStr()) : null, pri: sell ? 0 : buy ? 1 : 2 };
    }).filter((x) => x.sm.qty > 0);
    const nSell = rows.filter((x) => x.sell).length, nBuy = (r && r.sheet ? r.sheet.buys.length : 0), unrl = tot - cost;
    const pass = (x) => f === 'sell' ? !!x.sell : f === 'loss' ? (x.sm.unrlRetKRW != null && x.sm.unrlRetKRW < 0) : f === 'gain' ? (x.sm.unrlRetKRW != null && x.sm.unrlRetKRW >= 0) : f === 'buy' ? !!x.buy : true;
    const chip = (v, t, n) => `<button type="button" class="chip ${f === v ? 'on' : 'off'}" data-act="boardFilter" data-v="${v}">${t}${n != null ? ' ' + n : ''}</button>`;
    let h = seg + `<section class="card board"><div class="cards boardsum"><div class="stat"><span>총 평가</span><b>${fmtNum(tot, 0)}원</b></div><div class="stat"><span>평가손익</span><b class="${unrl >= 0 ? 'rise' : 'fall'}">${unrl >= 0 ? '+' : ''}${fmtNum(unrl, 0)}원${cost > 0 ? ` <small>${(unrl / cost * 100).toFixed(1)}%</small>` : ''}</b></div><div class="stat"><span>오늘 팔 종목</span><b class="${nSell ? 'fall' : ''}">${r ? nSell + '개' : '…'}</b></div><div class="stat"><span>오늘 살 후보</span><b class="${nBuy ? 'rise' : ''}">${r ? nBuy + '종목' : '…'}</b></div></div>
      <div class="chips boardfilter" role="group" aria-label="보기">${chip('all', '전체')}${chip('sell', '매도 신호', r ? nSell : null)}${chip('loss', '손실 중')}${chip('gain', '이익 중')}${chip('buy', '추가 매수 후보')}</div>`;
    const list = rows.filter(pass).sort((a, b) => (a.pri - b.pri) || ((b.sm.unrlRetKRW == null ? -9 : b.sm.unrlRetKRW) - (a.sm.unrlRetKRW == null ? -9 : a.sm.unrlRetKRW)));
    h += `<h4 class="tsub">보유 종목 <small class="muted">${list.length}개 · 매도 신호가 있는 종목이 맨 위</small></h4>`;
    if (!held.length) h += `<p class="muted">보유 종목이 없습니다. <button class="btn sm primary" data-act="addStock">종목 추가</button></p>`;
    else if (!list.length) h += `<p class="muted">조건에 맞는 보유 종목이 없습니다.</p>`;
    else h += `<div class="blist">${list.map((x) => { const st = x.st, sm = x.sm, ret = sm.unrlRetKRW, tags = (st.strats || []).slice(0, 2).map((q) => `<span class="tag stratag">${esc(shortName({ name: q.name }))}</span>`).join(' ');
      return `<article class="brow ${x.sell ? 'sellrow2' : ''}" data-act="goStock" data-id="${esc(st.id)}" tabindex="0"><div class="b1"><b>${esc(st.name)}</b> <small class="muted">${esc(st.code)}</small>${x.sell ? '<span class="chip down">매도 신호</span>' : ''}${x.buy ? '<span class="chip up">추가 매수 후보</span>' : ''}<span class="bret ${ret == null ? '' : ret >= 0 ? 'rise' : 'fall'}">${ret == null ? '-' : (ret >= 0 ? '+' : '') + (ret * 100).toFixed(1) + '%'}</span></div>
        <div class="b2">${fmtNum(sm.qty, sm.qty % 1 ? 4 : 0)}주 · 평단 ${fmtNum(sm.avg, 0)}${st.price ? ` → 현재 ${fmtNum(st.price, 0)}` : ''}${sm.unrlKRW != null ? ` · <b class="${sm.unrlKRW >= 0 ? 'rise' : 'fall'}">${sm.unrlKRW >= 0 ? '+' : ''}${fmtNum(sm.unrlKRW, 0)}원</b>` : ''}${x.days != null ? ` · ${x.days}일째` : ''}</div>
        ${x.sell ? `<div class="b3"><b>${esc(x.sell.sname || '')}</b> ${esc(x.sell.text)}</div>` : (st.strats || []).length ? `<div class="b3 sline sigline muted" data-sig="${esc(st.id)}"></div>` : ''}
        <div class="b4">${tags}${x.sell ? `<button type="button" class="btn sm primary" data-act="rowSell" data-id="${esc(st.id)}" data-qty="${esc(x.sell.qty)}">매도 기록</button>` : ''}${x.buy ? `<button type="button" class="btn sm" data-act="rowBuy" data-code="${esc(st.code)}" data-name="${esc(st.name)}" data-sid="${esc((x.buy.sids || [])[0] || '')}" data-qty="${esc(x.buy.qty)}" data-px="${esc(x.buy.close)}">+ 추가 매수</button>` : ''}</div></article>`; }).join('')}</div>`;
    if (f === 'all' || f === 'buy') {
      const wl = watch.filter((st) => f !== 'buy' || buys.has(String(st.code || '').trim()));
      h += `<h4 class="tsub">관심 종목 <small class="muted">${wl.length}개 · 매수 후보가 있으면 맨 위</small></h4>`;
      if (!wl.length) h += `<p class="muted">${watch.length ? '조건에 맞는 관심 종목이 없습니다.' : '관심 종목이 없습니다. 홈의 후보 줄 ‘+ 관심’으로 넣을 수 있습니다.'}</p>`;
      else h += `<div class="blist">${wl.map((st) => ({ st, buy: buys.get(String(st.code || '').trim()) || null })).sort((a, b) => (a.buy ? 0 : 1) - (b.buy ? 0 : 1)).map(({ st, buy }) => { const g = SM.watchGap ? SM.watchGap(st) : null;
        return `<article class="brow" data-act="goStock" data-id="${esc(st.id)}" tabindex="0"><div class="b1"><b>${esc(st.name)}</b> <small class="muted">${esc(st.code)}</small>${buy ? '<span class="chip up">매수 후보</span>' : ''}</div><div class="b2">${st.price ? `현재 ${fmtNum(st.price, 0)}` : '현재가 없음'}${st.target ? ` · 목표 ${fmtNum(st.target, 0)}${g && g.gap != null ? ` (${g.gap >= 0 ? '+' : ''}${(g.gap * 100).toFixed(1)}%)` : ''}` : ''}</div>
          <div class="b4">${(st.strats || []).slice(0, 2).map((q) => `<span class="tag stratag">${esc(shortName({ name: q.name }))}</span>`).join(' ')}${buy ? `<button type="button" class="btn sm primary" data-act="rowBuy" data-code="${esc(st.code)}" data-name="${esc(st.name)}" data-sid="${esc((buy.sids || [])[0] || '')}" data-qty="${esc(buy.qty)}" data-px="${esc(buy.close)}">+ 보유 매수</button>` : ''}</div></article>`; }).join('')}</div>`;
    }
    return h + `<p class="hint keep">신호는 ${r ? esc(r.date) + ' 종가 기준 ‘오늘 할 일’ 계산' : '계산하는 중…'}과 같은 결과입니다. 종목을 누르면 상세(가격 사다리·차트·매수 순번)로 들어갑니다.</p></section>`;
  };
  Object.assign(A.handlers, { boardFilter: (el) => { A.ui.boardFilter = el.dataset.v || 'all'; A.render(); } });
  /* ---------- 종목 상세의 가격 사다리: 지금가·내 평단·전략별 목표·손절·트레일링·다음 매수 지점을 가격순으로 ---------- */
  A.fillLadder = async () => {
    for (const el of Array.from(document.querySelectorAll('[data-ladder]'))) {
      const S = A.getState(), st = S.stocks.find((x) => x.id === el.dataset.ladder); if (!st) continue;
      const rows = [], f = (v) => fmtNum(v, st.market === 'US' ? 2 : 0); let now = st.price || null, avg = null;
      const sm = SM.stockSummary(st, S.settings); if (sm.qty > 0) avg = sm.avg;
      for (const q of st.strats || []) {
        const nm = shortName({ name: q.name }); let x = null; try { x = await A.stratSignal(st, q); } catch (e) { x = null; }
        if (x && x.r) { const lv = x.r.levels || {}; if (x.r.close) now = now || x.r.close;
          if (lv.target != null) rows.push({ p: lv.target, k: 'sell', t: '목표가', s: nm }); if (lv.stop != null) rows.push({ p: lv.stop, k: 'stop', t: '손절가', s: nm }); if (lv.trail != null) rows.push({ p: lv.trail, k: 'stop', t: '트레일링', s: nm });
          if (lv.holdLeft != null) rows.push({ p: null, k: 'note', t: lv.holdLeft > 0 ? `보유 기간 ${lv.holdLeft}거래일 남음` : (lv.upHold ? '보유 기간 지남 — 상승 추세라 계속 보유' : '보유 기간 지남'), s: nm }); }
        if (q.cfg) { const dl = SM.exprLeaves(SM.exprOf(q.cfg.entries)).concat(...(q.cfg.rules || []).map((r) => SM.exprLeaves(SM.exprOf(r)))).find((c) => c.type === 'dropLast');
          const lots = A.stratLots(st, q).sort((a, b) => (a.date < b.date ? 1 : -1)); if (dl && lots.length) rows.push({ p: lots[0].price * (1 - Number(dl.pct) / 100), k: 'buy', t: `다음 매수(직전 매수가 −${dl.pct}%)`, s: nm }); }
      }
      const priced = rows.filter((r) => r.p != null); if (avg) priced.push({ p: avg, k: 'avg', t: '내 평단', s: '' }); if (now) priced.push({ p: now, k: 'now', t: '현재가', s: '' });
      priced.sort((a, b) => b.p - a.p); const notes = rows.filter((r) => r.p == null);
      const lab = { sell: '매도(목표)', stop: '매도(손절·이탈)', buy: '매수', avg: '평단', now: '현재' };
      if (!el.isConnected) continue;
      el.innerHTML = `<h2>가격 사다리 <small class="muted">어디서 사고 어디서 팔지</small></h2>` + (priced.length || notes.length ? `${priced.length <= (avg ? 1 : 0) + (now ? 1 : 0) && !notes.length ? '<p class="hint keep">이 종목에 연결된 전략이 계산한 목표·손절·다음 매수 지점이 아직 없습니다(‘적용 전략’에서 전략을 연결하고 그 전략으로 매수를 기록하면 가격순으로 채워집니다).</p>' : ''}<div class="pl-list">${priced.map((r) => `<div class="plrow ${r.k}"><span class="plp">${f(r.p)}</span><span class="pld">${now && r.k !== 'now' ? `${r.p >= now ? '+' : ''}${((r.p / now - 1) * 100).toFixed(1)}%` : ''}</span><span class="plt"><b>${esc(r.t)}</b>${r.s ? ` <small class="muted">${esc(r.s)}</small>` : ''}</span></div>`).join('')}</div>${notes.map((r) => `<p class="hint keep">${esc(r.s)}: ${esc(r.t)}</p>`).join('')}<p class="hint keep">전략이 계산한 조건 충족 지점이며 주문 가격이 아닙니다. 목표·손절은 종가 기준으로 판단되고 체결은 다음 거래일입니다. 지금가는 ${now ? '입력·수집된 값' : '없음'}입니다.</p>` : `<p class="muted">이 종목에 연결된 전략의 목표·손절·다음 매수 지점이 여기에 가격순으로 표시됩니다. ‘적용 전략’에서 전략을 연결하고 이 전략으로 매수를 기록해 보세요.</p>`);
    }
  };
  A.afterRender.stocks = ((o) => function () { if (o) o(); A.fillSignals(); if (A.fillLadder) A.fillLadder();
    const tab = A.ui.stockTab; if (tab === 'rec') A.fillTodo(false); if (tab === 'find') { A.fillRank(false); const q = document.getElementById('fdQ'); if (q && fd.q) fdSearch(fd.q); }
    const st = A.curStock && A.curStock(); if (st && document.querySelector(`[data-fit="${st.id}"]`)) A.fillFit(st, false); })(A.afterRender.stocks);
  A.recHtml = () => '<div id="todoCard" class="todobox"></div>';
  A.cfgTexts = cfgTexts;
  // 저장된 전략(sv)을 종목에 기록(설정 사본 + 조건 문장)하고 {id, name} 반환 — 매수 등록 때 ‘참고 전략’ 선택과 ‘＋ 전략 연결’이 같이 씀
  A.attachSavedStrategy = (st, sv) => {
    const cfg = clone(sv.cfg); cfg.from = ''; cfg.to = ''; const txt = cfgTexts(cfg), nm = sv.name.replace(/ : .*$/, '').replace(/^예시 · /, '');
    SM.addStrat(st, { id: sv.id, name: nm, entries: txt.entries, exits: txt.exits, cfg }); return { id: sv.id, name: nm };
  };
  /* ---------- 실제 매매 vs 시뮬레이션 비교(종목 화면 ‘적용 전략’의 비교 버튼) ---------- */
  const actualLotsOf = (stk, kind, strat, now) => { // 이 전략으로 기록된 매수의 실제(또는 가상) 성과
    const same = (x) => x && (strat.id ? x.id === strat.id : x.name === strat.name), out = [];
    for (const l of stk.lots) {
      if (!same(SM.lotMain(l))) continue; const rem = SM.lotRem(stk, l); let pnl = 0, got = false;
      for (const s of stk.sales || []) for (const ln of s.lines || []) if (ln.lotId === l.id) { pnl += ln.pnlLocal; got = true; }
      if (rem > 0 && now) { pnl += rem * (now - l.price); got = true; }
      const cost = l.qty * l.price + (l.fee || 0);
      out.push({ id: l.id, date: l.date, price: l.price, qty: l.qty, kind, ret: got && cost > 0 ? pnl / cost : null, pnl: got ? pnl : null });
    }
    return out;
  };
  A.handlers.stratCompare = async (el) => {
    const st = A.curStock(), q = st && (st.strats || [])[Number(el.dataset.i)]; if (!q) return;
    if (!q.cfg) return toast('저장된 전략 설정이 없어 비교할 수 없습니다', true);
    const lots = actualLotsOf(st, 'real', q, st.price || null).concat(st.paper ? actualLotsOf(SM.paperStock(st), 'paper', q, st.price || null) : []);
    if (!lots.length) return toast('이 전략으로 기록된 매수가 없습니다. 매수 등록 때 ‘참고 전략’을 고르면 비교할 수 있습니다.', true);
    const ds = await A.stockDataset(st); if (!ds || !ds.data) return toast('시세 데이터가 없어 비교할 수 없습니다(자동 수집 대상이거나 연결된 데이터가 필요)', true);
    await A.btMarketLoad();
    const r = SM.compareToSim(ds.data, q.cfg, lots, A.getState().settings, { tol: 3 }); if (r.error) return toast(r.error, true);
    const f = (v, d) => (v == null ? '-' : (v >= 0 ? '+' : '') + (v * 100).toFixed(d == null ? 1 : d) + '%'), px = (v) => fmtNum(v, st.market === 'US' ? 2 : 0), kindTag = (k) => (k === 'paper' ? '<span class="tag paper">가상</span>' : '<span class="tag real">실제</span>');
    const rowM = (m) => `<tr><td>${kindTag(m.lot.kind)} ${esc(m.lot.date)}</td><td>${px(m.lot.price)}</td><td>${esc(m.buy.date)} ${m.dd ? `<small class="muted">(${m.dd > 0 ? '+' : ''}${m.dd}일)</small>` : ''}</td><td>${px(m.buy.price)}</td><td>${f(m.pxDiff)}</td><td>${f(m.lot.ret)}</td><td>${f(m.buy.ret)}${m.buy.closed ? '' : ' <small class="muted">보유중</small>'}</td></tr>`;
    A.openModal(`<h3>${esc(st.name)} · ${esc(q.name)} <small class="muted">실제 vs 시뮬레이션</small></h3>
      <p class="hint">${esc(r.from)}부터 ${esc(r.lastDate)}까지 같은 전략을 시뮬레이션으로 돌리고, 내 매수와 거래일 ${r.tol}일 안에서 짝지었습니다. 시뮬은 전략 설정(체결 방식·슬리피지 포함) 그대로입니다.</p>
      <div class="cards small"><div class="stat"><span>전략 신호와 일치한 매수</span><b>${r.matched.length} / ${r.actualN}</b><small>일치율 ${(r.matchRate * 100).toFixed(0)}% · 시뮬 매수 ${r.simBuys}회</small></div>
      <div class="stat"><span>평균 체결가 차이(실제 ÷ 시뮬)</span><b>${f(r.avgPxDiff)}</b><small>+이면 시뮬보다 비싸게 산 것</small></div>
      <div class="stat"><span>일치한 매수의 평균 수익률</span><b>${f(r.retActual)} <small>vs 시뮬 ${f(r.retSim)}</small></b><small>실제 vs 시뮬</small></div>
      <div class="stat"><span>전략 없이 한 매수 / 놓친 신호</span><b>${r.actualOnly.length} / ${r.simOnly.length}</b><small>평균 수익률 ${f(r.retActualOnly)} / 놓친 쪽 ${f(r.retSimOnly)}</small></div></div>
      ${r.matched.length ? `<h4>일치한 매수</h4><div class="tablewrap"><table class="mini"><thead><tr><th>내 매수</th><th>내 가격</th><th>시뮬 매수(차이)</th><th>시뮬 가격</th><th>가격차</th><th>내 수익률</th><th>시뮬 수익률</th></tr></thead><tbody>${r.matched.map(rowM).join('')}</tbody></table></div>` : ''}
      ${r.actualOnly.length ? `<h4>전략 신호 없이 한 매수 <small class="muted">(재량·다른 이유로 산 것)</small></h4><div class="tablewrap"><table class="mini"><thead><tr><th>내 매수</th><th>가격</th><th>수량</th><th>수익률</th></tr></thead><tbody>${r.actualOnly.map((l) => `<tr><td>${kindTag(l.kind)} ${esc(l.date)}</td><td>${px(l.price)}</td><td>${fmtNum(l.qty, 0)}주</td><td>${f(l.ret)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${r.simOnly.length ? `<h4>놓친 신호 <small class="muted">(전략은 샀지만 내 기록에 없는 날, 최근 ${Math.min(10, r.simOnly.length)}건)</small></h4><div class="tablewrap"><table class="mini"><thead><tr><th>시뮬 매수일</th><th>가격</th><th>시뮬 수익률</th></tr></thead><tbody>${r.simOnly.slice(-10).reverse().map((s) => `<tr><td>${esc(s.date)}</td><td>${px(s.price)}</td><td>${f(s.ret)}${s.closed ? '' : ' <small class="muted">보유중</small>'}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <p class="hint">해석 팁: 일치율이 낮으면 전략을 안 따른 것이고, 일치해도 가격차가 +로 크면 체결이 불리했던 것입니다(슬리피지 설정을 올려 다시 시험). 수익률 차이는 매도 시점 차이도 포함합니다. 표본이 몇 건 안 되면 우연일 수 있습니다.</p>
      <div class="btns"><button class="btn primary" type="button" data-act="closeModal">닫기</button></div>`, () => A.closeModal(), true);
  };
  A.handlers.stratAttach = () => { const st = A.curStock && A.curStock(); if (st) attachOpen(st); };
  const attachOpen = (st, fromNx) => { // 저장된 전략을 이 종목에 직접 연결(선택 사항). fromNx: 매도 기준 정하기 창에서 옴
    const all = strategies(), core = A.coreStrats(), folders = [...new Set(all.map((s) => s.folder || ''))];
    const opt = (s) => `<option value="${esc(s.id)}">${esc(s.name.replace(/ : .*$/, ''))}</option>`;
    A.openModal(`<h3>${esc(st.name)} · 전략 연결</h3>
      <p class="hint">필수가 아닙니다. 연결하면 이 종목의 매도 신호를 그 전략의 매도 조건으로 확인합니다. 전략은 연결한 시점의 설정이 사본으로 저장됩니다.</p>
      ${all.length ? `<label>저장된 전략<select name="sid" class="inp">${core.size ? `<optgroup label="핵심 전략">${all.filter((s) => core.has(s.id)).map(opt).join('')}</optgroup>` : ''}${folders.map((f) => `<optgroup label="${esc(f || '폴더 없음')}">${all.filter((s) => (s.folder || '') === f && !core.has(s.id)).map(opt).join('')}</optgroup>`).join('')}</select></label>
      ${st.watch ? '' : '<label class="chk"><input type="checkbox" name="tagLots" checked> 전략이 기록되지 않은 보유 매수 순번에도 이 전략을 표시</label>'}` : '<p class="muted">저장된 전략이 없습니다. 시뮬레이션에서 전략을 만들고 저장하세요.</p>'}
      <div class="btns">${all.length ? '<button class="btn primary" type="submit">연결</button>' : ''}<button class="btn" type="button" data-act="closeModal">취소</button></div>`, (fd) => {
      const s = all.find((x) => x.id === fd.get('sid')); if (!s) return;
      const cfg = clone(s.cfg); cfg.from = ''; cfg.to = ''; const txt = cfgTexts(cfg), nm = s.name.replace(/ : .*$/, '').replace(/^예시 · /, '');
      SM.addStrat(st, { id: s.id, name: nm, entries: txt.entries, exits: txt.exits, cfg });
      if (fd.get('tagLots')) for (const l of st.lots) if (!SM.lotStrats(l).length && SM.lotRem(st, l) > 0) l.strat = { id: s.id, name: nm, cycle: '' };
      todo.at = 0; /* 매도 신호 다시 계산 */ A.save(); A.closeModal(); A.render(); toast(`${st.name}: 전략 “${nm}”을 연결했습니다`); if (fromNx) A.handlers.nxOpen();
    });
  };
  function simStockInfo() { // 지금 시뮬레이션 데이터가 가리키는 종목(코드·이름)과 앱에 이미 있는 종목
    const id = String(bt.datasetId || ''), ds = allDS()[id] || {}; let code = '', name = '';
    if (isRepoId(id)) { code = id.slice(5); const w = (repo.all || repo.list || []).find((x) => x.code === code); name = (w && w.name) || String(ds.name || '').replace(/\s*·\s*자동 수집\s*$/, ''); }
    const stt = A.getState().stocks;
    let own = (code && stt.find((x) => String(x.code || '').trim() === code)) || (ds.stockId && stt.find((x) => x.id === ds.stockId)) || (bt.stockId && !code ? stt.find((x) => x.id === bt.stockId) : null) || null;
    if (own && !code) { code = String(own.code || '').trim(); name = name || own.name; }
    return { code, name: name || (own ? own.name : String(ds.name || '')), own, market: own ? own.market : (ds.market || 'KR') };
  }
  function cycToStock(cd, mode) {
    const r = bt.result; if (!r) return;
    const cy = r.cycles.concat(r.openCycle ? [r.openCycle] : []).find((x) => `${x.no}${x.open ? 'o' : ''}` === cd); if (!cy) return;
    const info = simStockInfo(); if (!info.name) return toast('종목을 알 수 없는 데이터입니다. 종목에 연결된 데이터나 자동 수집 데이터를 선택하세요.', true);
    const stg = strategies().find((x) => x.id === bt.strategyId), defName = (stg ? stg.name : '직접 만든 전략').replace(/ : .*$/, '').replace(/^예시 · /, '');
    const txt = cfgTexts(r.cfg), cur = r.cfg.market === 'US' ? 'USD' : 'KRW', label = (b) => SM.cycleLabel(cy.no, b.seq);
    const state = info.own ? (info.own.watch ? '관심 종목' : '보유 종목') : '새 종목';
    A.openModal(`<h3>${esc(info.name)}${info.code ? ` <small class="muted">${esc(info.code)}</small>` : ''} · 사이클 ${cy.no}${cy.open ? ' (진행 중)' : ''}</h3>
      <p class="hint">앱에 <b>${state}</b>으로 있습니다. 사용한 전략을 같이 기록하면 나중에 매도 신호가 나왔을 때 어떤 전략의 어떤 조건인지 바로 확인할 수 있습니다.</p>
      <label>사용 전략 이름<input name="sname" class="inp" value="${esc(defName)}" maxlength="80"></label>
      <div class="seg2 modeseg" role="group"><label class="chk"><input type="radio" name="mode" value="held" ${mode === 'held' ? 'checked' : ''}> 보유 종목으로 입력(매수 기록)</label><label class="chk"><input type="radio" name="mode" value="watch" ${mode === 'watch' ? 'checked' : ''}> 관심 종목에 추가(전략만 기록)</label></div>
      <div class="tablewrap"><table class="mini"><thead><tr><th></th><th>매수</th><th>날짜</th><th>가격</th><th>수량</th></tr></thead><tbody>${cy.buys.map((b, i) => `<tr><td><input type="checkbox" name="b${i}" checked aria-label="${label(b)} 포함"></td><td>${label(b)}</td><td>${b.date}</td><td>${fmtNum(b.price, 2)}</td><td>${fmtNum(b.qty, 0)}주</td></tr>`).join('')}</tbody></table></div>
      <p class="hint">보유로 입력하면 체크한 매수가 이 종목의 매수 순번으로 기록됩니다(수수료는 자동 계산). 실제로 산 내용과 다르면 종목 화면에서 수정하세요. ${cur === 'USD' ? '' : ''}</p>
      <details class="box"><summary>기록될 전략 내용</summary><p class="hint"><b>매수</b> ${esc(txt.entries) || '-'}<br><b>매도</b> ${esc(txt.exits) || '-'}</p></details>
      <div class="btns"><button class="btn primary" type="submit">입력</button><button class="btn" type="button" data-act="closeModal">취소</button></div>`, (fd) => {
      const sname = String(fd.get('sname') || '').trim(); if (!sname) return toast('전략 이름을 입력하세요', true);
      const md2 = fd.get('mode') === 'watch' ? 'watch' : 'held', picked = cy.buys.filter((b, i) => fd.get('b' + i));
      if (md2 === 'held' && !picked.length) return toast('입력할 매수를 하나 이상 체크하세요', true);
      const stt = A.getState(); let st = info.own, created = false;
      if (!st) { st = SM.newStock({ name: info.name, code: info.code, market: info.market === 'US' ? 'US' : 'KR', watch: md2 === 'watch' }); stt.stocks.push(st); created = true; }
      const body = clone(r.cfg); body.from = ''; body.to = '';
      SM.addStrat(st, { id: stg ? stg.id : '', name: sname, entries: txt.entries, exits: txt.exits, cfg: body, cycle: String(cy.no) });
      let n = 0;
      if (md2 === 'held') {
        if (st.watch) { st.watch = false; }
        for (const b of picked) { try { SM.addLot(st, { date: b.date, qty: b.qty, price: b.price, note: `전략: ${sname} · 사이클 ${label(b)}`, strat: { id: stg ? stg.id : '', name: sname, cycle: label(b) } }, stt.settings); n++; } catch (e) { toast(e.message, true); } }
      }
      A.save(); A.closeModal(); A.render();
      toast(md2 === 'held' ? `${st.name}: 매수 ${n}건을 보유 종목으로 입력하고 전략 “${sname}”을 기록했습니다${created ? '(새 종목)' : ''}` : `${st.name}: 전략 “${sname}”을 기록했습니다${st.watch ? '(관심 종목)' : '(보유 종목)'}${created ? '(새 종목)' : ''}`);
    });
  }
  // 사이클(첫 매수 → 보유 순번 전부 매도) 요약: 청산까지 몇 번·얼마·몇 주를 샀는지(평균·최대)와 사이클별 목록(눌러서 펼침)
  function cycleSection(r, cur) {
    const cs = r.cycleStats, oc = r.openCycle, cfg = r.cfg;
    if (!r.cycles.length && !oc) return ''; // 물타기가 아닌 전략(배수 1·하락 시 추가 매수 없음)에서도 사이클 목록·차트 연동을 보여 줌
    const tgt = (SM.exprLeaves(SM.exprOf(cfg.exits)).find((c) => c.type === 'avgPct' && c.dir !== 'down') || {}).pct, tp = tgt != null ? Number(tgt) : null;
    const d = (v) => (v == null ? '-' : Math.round(v).toLocaleString('ko-KR') + '일'), n1 = (v) => (v == null ? '-' : (Math.round(v * 10) / 10).toLocaleString('ko-KR')), md = (dt) => dt.slice(2);
    const sgn = (v) => (v > 0 ? '+' : '') + v.toFixed(1) + '%', pc = (v) => (v == null ? '-' : sgn(v * 100)), cls = (v) => (v >= 0 ? 'pos' : 'neg');
    const done = cs.count;
    const card = (label, avg, max) => `<div class="stat"><span>${label}</span><b>${avg}</b><small>최대 ${max}</small></div>`;
    const dist = Object.keys(cs.dist).map(Number).sort((a, b) => a - b), dmax = Math.max(1, ...dist.map((k) => cs.dist[k]));
    const summary = done ? `<div class="cards cards4">
        ${card('매수 횟수(평균)', n1(cs.avgLots) + '회', cs.maxLotsDone + '회')}
        ${card('쓴 돈(평균)', fmtMoney(cs.avgInvest, cur), fmtMoney(cs.maxInvestDone, cur))}
        ${card('산 수량(평균)', n1(cs.avgQty) + '주', fmtNum(cs.maxQty, 0) + '주')}
        ${card('청산까지(평균)', d(cs.avgDays), d(cs.maxDays))}
      </div>
      <div class="dist" aria-label="몇 번 매수하고 청산됐는지"><span class="dist-t">매수 횟수별 사이클 수 (총 ${done}번 청산)</span>${dist.map((k) => `<span class="dist-r"><i>${k}회</i><u style="width:${Math.max(4, Math.round((cs.dist[k] / dmax) * 100))}%"></u><b>${cs.dist[k]}</b></span>`).join('')}</div>` : '<p class="hint">이 기간에는 이익으로 전부 판 사이클이 없습니다.</p>';
    const prog = oc ? `<p class="hint prog">진행 중 1건(평균·최대 제외): ${md(oc.startDate)} 시작, ${oc.lots}회 매수·${fmtNum(oc.qty, 0)}주, 투입금 ${fmtMoney(oc.peakInv, cur)}, 평가손익 ${fmtMoney(oc.realized + oc.unrealized, cur)}.</p>` : '';
    const opt = bt.cycOpt || (bt.cycOpt = { target: false, pnl: false });
    const whyHtml = (list) => ((list || []).length ? (list || []).map((cd) => condSummary(cd)).join(' <b>·</b> ') : '<span class="muted">-</span>'); // 이 매수가 나온 날 참이었던 매수 조건
    const sellWhyHtml = (w) => (w && (w.text || (w.conds || []).length) ? `<b>${esc(w.text || '')}</b>${(w.conds || []).length ? ' · ' + w.conds.map((cd) => condSummary(cd)).join(' <b>·</b> ') : ''}` : '<span class="muted">-</span>');
    const trOf = (lot) => r.trades.find((t) => t.no === lot);
    const detail = (x) => {
      const rows = x.buys.map((bu) => { const t = trOf(bu.lot), tprice = tp != null ? bu.avg * (1 + tp / 100) : null;
        return `<tr data-seq="${bu.seq}"><td>${SM.cycleLabel(x.no, bu.seq)}</td><td>${md(bu.date)}</td><td>${fmtNum(bu.price, 2)} × ${fmtNum(bu.qty, 0)}</td><td>${fmtNum(bu.cumQty, 0)}주</td><td>${fmtMoney(bu.cost, cur)}</td><td><b>${fmtNum(bu.avg, 2)}</b></td><td class="c-why">${whyHtml(bu.why)}</td><td class="c-target">${tprice != null ? fmtNum(tprice, 2) : '-'}</td><td class="c-pnl ${t ? cls(t.pnl) : ''}">${t ? `${fmtNum(t.sellPrice, 2)} · ${pc(t.ret)}` : '-'}</td></tr>`; }).join('');
      const last = x.buys[x.buys.length - 1];
      const end = x.open ? `<tr class="muted"><td colspan="9">진행 중 · ${md(x.endDate)} 종가 ${fmtNum(x.lastPrice, 2)} · 평가손익 ${fmtMoney(x.realized + x.unrealized, cur)} (${pc(x.ret)})</td></tr>`
        : `<tr class="cycsell"><td>${x.no}✓ 매도</td><td>${md(x.endDate)}</td><td>${fmtNum(x.sellPrice, 2)} × ${fmtNum(x.sellQty, 0)}</td><td></td><td></td><td>평단 ${fmtNum(last.avg, 2)}</td><td class="c-why">${sellWhyHtml(x.sellWhy)}</td><td class="c-target">${tp != null ? '+' + tp + '%' : ''}</td><td class="${cls(x.realized)}"><b>${fmtMoney(x.realized, cur)}</b> (${pc(x.ret)})</td></tr>`;
      return `<tr class="cycdet" data-cd="${x.no}${x.open ? 'o' : ''}" hidden><td colspan="5"><p class="cycsum"><button type="button" class="btn sm" data-act="btCycChart" data-from="${x.startDate}" data-to="${x.endDate}">차트에서 보기</button> <button type="button" class="btn sm primary" data-act="btCycToStock" data-cd="${x.no}${x.open ? 'o' : ''}" data-mode="held" title="이 사이클의 매수를 보유 종목으로 입력하고 사용 전략을 기록">보유로 입력</button> <button type="button" class="btn sm" data-act="btCycToStock" data-cd="${x.no}${x.open ? 'o' : ''}" data-mode="watch" title="관심 종목에 추가하고 사용 전략을 기록">관심에 추가</button> 최저 평가손익 ${fmtMoney(x.worst, cur)} · 최대 투입금 ${fmtMoney(x.peakInv, cur)} (수수료 포함)</p><div class="tablewrap"><table class="mini cycmini"><thead><tr><th>매수</th><th>날짜</th><th>가격 × 수량</th><th>누적</th><th>누적 투입금</th><th>평단</th><th class="c-why">매수·매도 조건</th><th class="c-target">목표가</th><th class="c-pnl">이 순번 매도·손익</th></tr></thead><tbody>${rows}${end}</tbody></table></div></td></tr>`;
    };
    const cumOf = new Map(); { let acc = 0; for (const x of r.cycles) { acc += x.realized; cumOf.set(x, acc); } if (oc) cumOf.set(oc, acc + oc.realized + oc.unrealized); } // 누적 손익: 청산된 사이클의 실현손익을 차례로 더함(진행 중 사이클은 평가손익까지 포함)
    const row = (x, k) => `<tr class="cycrow ${x.open ? 'muted' : ''}" data-act="btCycToggle" data-cd="${x.no}${x.open ? 'o' : ''}" data-from="${x.startDate}" data-to="${x.endDate}" tabindex="0" role="button" aria-expanded="false" title="눌러서 매수별 내역 보기"><td data-label="사이클"><span class="v"><i class="cycar">▸</i> ${x.no}${x.open ? ' (진행 중)' : ''}<small class="muted">${md(x.startDate)}~${x.open ? '…' : md(x.endDate)} · ${d(x.days)}</small></span></td><td data-label="매수"><span class="v">${x.lots}회 · ${fmtNum(x.qty, 0)}주</span></td><td data-label="투입금"><span class="v">${fmtMoney(x.peakInv, cur)}</span></td><td data-label="손익"><span class="v ${cls(x.open ? x.realized + x.unrealized : x.realized)}">${fmtMoney(x.open ? x.realized + x.unrealized : x.realized, cur)} <small>(${pc(x.ret)})</small></span></td><td data-label="누적 손익"><span class="v cumc ${cls(cumOf.get(x))}">${fmtMoney(cumOf.get(x), cur)}</span></td></tr>${detail(x)}`;
    return `<h4>사이클 분석 <small class="muted">(첫 매수 → 보유 순번 전부 매도)</small></h4>${summary}${prog}
      <div class="cycopt"><span class="muted">펼쳤을 때 추가로 보기</span><button type="button" class="chip ${opt.target ? 'on' : ''}" data-act="btCycOpt" data-k="target">목표가</button><button type="button" class="chip ${opt.pnl ? 'on' : ''}" data-act="btCycOpt" data-k="pnl">순번별 매도·손익</button></div>
      <div class="cycwrap ${opt.target ? 'show-target' : ''} ${opt.pnl ? 'show-pnl' : ''}"><div class="tablewrap"><table class="cyc cmp"><thead><tr><th>사이클</th><th>매수</th><th>투입금</th><th>손익</th><th>누적 손익</th></tr></thead><tbody>${r.cycles.map((x, k) => row(x, k + 1)).join('')}${oc ? row(oc, 0) : ''}</tbody></table></div></div>
      <p class="hint">줄을 누르면 매수별 내역이 펼쳐집니다. 평균·최대는 청산이 끝난 사이클만 계산합니다.</p>`;
  }

  A.afterRender.backtest = function () {
    const r = bt.result;
    if (!r) return;
    const stored = allDS()[bt.datasetId];
    if (!stored || !stored.data) return;
    const data = stored.data, cfg = r.cfg;
    const vc = SM.exprLeaves(SM.exprOf(cfg.entries)).concat(SM.exprLeaves(SM.exprOf(cfg.exits))).find((c) => c.type === 'vol');
    const targetPct = (SM.exprLeaves(SM.exprOf(cfg.exits)).find((c) => c.type === 'avgPct' && c.dir !== 'down') || {}).pct;
    if (A.mountChart && document.getElementById('chartHost')) {
      const dsId = String(bt.datasetId || ''), code = dsId.startsWith('repo:') ? dsId.slice(5) : '';
      const mounted = A.mountChart({ ds: { name: stored.name || '시뮬레이션 데이터', data }, code, onMarker: (h) => A.btOpenCycle(h), cycles: multiOk() && bt.multi.primOff ? [] : r.cycles.concat(r.openCycle ? [r.openCycle] : []), target: multiOk() && bt.multi.primOff ? 0 : (targetPct != null ? Number(targetPct) : 0) });
      if (mounted && mounted.then) mounted.then(() => { if (rp.on && A.chartReveal) A.chartReveal(rp.cur); rpApplyRange(); rpDrawTL(); }); // 다시 그려져도 재생 위치·구간 유지
    }
    if (A.fillMulti) A.fillMulti();
    const canvas = document.getElementById('btCandle');
    if (canvas) SM.drawCandles(canvas, data, { from: r.startIdx, to: r.endIdx, lines: SM.overlayLines(data, cfg), buys: r.buys, sells: r.sells, volLine: vc ? num(vc.n) : 0, tip: document.getElementById('candleTip'), height: 360 });
    const eq = document.getElementById('btEquity');
    if (eq) {
      const xs = r.equity.map((e) => e.d), ys = r.equity.map((e) => e.v), draw = (mark) => SM.drawLine(eq, xs, ys, 160, { mark });
      draw(null);
      let down = false; // 누적 손익 곡선을 누르거나 끌면 그 날짜로 차트가 이동(십자선 표시)
      const at = (e) => { const i = SM.lineIndexAt(eq, e.clientX, xs.length); draw(i); if (A.chartFocus) A.chartFocus(xs[i], null); };
      eq.style.cursor = 'pointer';
      eq.addEventListener('pointerdown', (e) => { down = true; try { eq.setPointerCapture(e.pointerId); } catch (x) { /* 무시 */ } at(e); });
      eq.addEventListener('pointermove', (e) => { if (down) at(e); });
      const end = () => { down = false; }; eq.addEventListener('pointerup', end); eq.addEventListener('pointercancel', end);
    }
  };

  /* ---------- 데이터 저장 ---------- */
  // 저장소(data/)의 시세·수급을 하나의 표 텍스트로 합칩니다. 시세가 없으면 수급만, 수급이 없으면 시세만.
  async function repoText(code, force) {
    const st = await SM.data.status(!!force);
    const sst = (st && st.stocks && st.stocks[code]) || {};
    let [pxCsv, flCsv] = await Promise.all([sst.prices && sst.prices.ok ? SM.data.pricesCsv(code, !!force) : null, sst.flow && sst.flow.ok ? SM.data.flowCsv(code, !!force) : null]);
    if (!pxCsv && !flCsv) { const us = await SM.data.uniStatus().catch(() => null), u = us && us.stocks && us.stocks[code]; if (u) [pxCsv, flCsv] = await Promise.all([SM.data.uniPricesCsv(code, !!force), u.flow ? SM.data.uniFlowCsv(code, !!force) : null]); } // 넓은 종목(시세·수급만)
    if (!pxCsv && !flCsv) return { error: '저장소에서 시세·수급 파일을 읽지 못했습니다.' };
    const names = [];
    if (pxCsv) {
      const px = SM.splitTable(pxCsv);
      if (px.error) return { error: px.error };
      names.push(`저장소 ${code} 시세`);
      const flow = new Map();
      if (flCsv) {
        const ft = SM.splitTable(flCsv);
        if (!ft.error) { for (const r of ft.rows) flow.set(r[0], r.slice(1)); names.push(`수급 ${flow.size}일`); }
      }
      const head = px.header.concat(flow.size ? ['외국인', '기관', '개인'] : []);
      return { text: [head.join(',')].concat(px.rows.map((r) => r.concat(flow.size ? (flow.get(r[0]) || ['', '', '']) : []).join(','))).join('\n'), names };
    }
    return { text: flCsv.replace(/^date,frgn,inst,indiv/, '날짜,외국인,기관,개인'), names: [`저장소 ${code} 수급`], flowOnly: true };
  }
  // 종목 화면의 “시뮬레이션으로 불러오기”: 저장소 자동 수집 데이터를 복사 없이 바로 선택
  A.btUseRepo = async (code) => {
    await A.btRepoInit(true);
    if (!repo.list.some((w) => w.code === code)) return A.btLoadRepo(code); // 시세가 없는 종목은 예전 방식(미리보기 후 저장)
    bt.datasetId = repoId(code); bt.result = null; bt.val = null; bt.cmp = null; bt.cfg.from = ''; bt.cfg.to = '';
    const own = ownStockByCode(code); if (own) bt.stockId = own.id;
    A.btRepoLoad(code, true); A.render();
  };
  // 내 기기에 복사해 저장하려는 경우(미리보기·이어붙이기 선택)
  A.btLoadRepo = async (code) => {
    const rt = await repoText(code, true);
    if (rt.error) return toast(rt.error, true);
    const wl = await SM.data.watchlist();
    const t = SM.splitTable(rt.text);
    if (t.error) return toast(t.error, true);
    bt.imp.text = ''; bt.imp.name = ((wl.find((w) => w.code === code) || {}).name || code); bt.imp.unit = '';
    const own = A.getState().stocks.find((x) => String(x.code || '').trim() === code);
    bt.imp.stockId = own ? own.id : bt.stockId || '';
    startImport(t, rt.names);
  };
  function decode(buf) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch (e) { try { return new TextDecoder('euc-kr').decode(buf); } catch (e2) { return new TextDecoder('utf-8').decode(buf); } }
  }
  /* ---------- 실행 ---------- */
  function cfgForRun() {
    const c = clone(bt.cfg);
    const ds = curDS();
    if (!c.from) c.from = ds.data.d[0];
    if (!c.to) c.to = ds.data.d[ds.data.d.length - 1];
    return c;
  }
  const H = A.handlers, C = A.changeHandlers;
  Object.assign(H, {
    btRepoRefresh: async () => { SM.data.clear(); repo.cache = {}; repo.initP = null; await A.btRepoInit(true); toast('저장소의 최신 목록을 읽었습니다'); },
    btDSDelId: (el) => { const id = el.dataset.id, ds = loadDS(); if (!ds[id] || !confirm(`“${dsLabel(id, ds[id])}” 데이터를 이 기기에서 삭제할까요? 되돌릴 수 없습니다.`)) return; delete ds[id]; saveDS(ds); if (bt.datasetId === id) { bt.datasetId = null; bt.result = null; bt.val = null; bt.cmp = null; } A.render(); toast('삭제했습니다'); },
    btRepoHide: (el) => { const code = el.dataset.code, h = hiddenRepo(), on = h.includes(code); setHiddenRepo(on ? h.filter((x) => x !== code) : h.concat(code)); if (!on && bt.datasetId === 'repo:' + code) { bt.datasetId = null; bt.result = null; bt.val = null; bt.cmp = null; } repo.initP = null; A.btRepoInit(true); toast(on ? '다시 보이게 했습니다' : '이 기기의 목록에서 숨겼습니다(저장소 데이터는 그대로)'); },
    btPurgeOpen: (el) => { bt.purge = { code: el.dataset.code, files: false }; A.render(); },
    btPurgeClose: () => { bt.purge = null; A.render(); },
    btPurgeFiles: (el) => { if (bt.purge) { bt.purge.files = !!el.checked; if (el.checked && !confirm('저장소의 이 종목 데이터 파일(시세·수급·재무·공시·뉴스)을 지웁니다. 복구가 어렵고 다시 받으려면 오래 걸립니다. 체크할까요?')) { el.checked = false; bt.purge.files = false; } A.render(); } },
    btDSDel: () => { if (isRepoId(bt.datasetId)) return toast('자동 수집 데이터는 삭제하지 않습니다. 수집 대상에서 빼면 목록에서 사라집니다.', true); if (!confirm('이 가격 데이터를 삭제할까요?')) return; const ds = loadDS(); delete ds[bt.datasetId]; saveDS(ds); bt.datasetId = null; bt.result = null; bt.val = null; bt.cmp = null; A.render(); },
    btGoalCalc: () => {
      const r = bt.result, ds = curDS(); if (!r || !ds) return;
      const raw = String((document.getElementById('goalInput') || {}).value || '').replace(/[^0-9.]/g, ''), target = Number(raw); bt.goal.target = raw;
      const base = cycleNums(r), set = (o) => { bt.goal.calc = Object.assign({ forResult: r }, o); A.render(); };
      if (!(target > 0)) { bt.goal.calc = null; return toast('희망 사이클 수익을 숫자로 입력하세요', true); }
      if (!(base.avg > 0)) return set({ err: '지금 전략의 사이클 평균 손익이 0 이하라서 배율을 계산할 수 없습니다. 먼저 평균이 이익인 전략으로 만든 뒤 시도하세요.' });
      let k = target / base.avg; const cap = 50; if (k > cap) k = cap; if (k < 0.02) k = 0.02;
      const cfg = scaleCfg(r.cfg, k), res = SM.runBacktest(ds.data, cfg, A.getState().settings);
      if (res.error) return set({ err: res.error });
      set({ k, cfg, after: cycleNums(res) });
    },
    btGoalApply: () => {
      const calc = bt.goal.calc; if (!calc || calc.err || !calc.cfg) return;
      bt.cfg.qty = calc.cfg.qty; (bt.cfg.rules || []).forEach((x, i) => { if (calc.cfg.rules[i]) x.qty = calc.cfg.rules[i].qty; }); if (num(bt.cfg.maxInvest, 0) > 0) bt.cfg.maxInvest = calc.cfg.maxInvest;
      bt.goal.calc = null; toast('수량과 최대 투입금을 바꾸고 다시 실행합니다'); if (A.handlers.btRun) A.handlers.btRun();
    },
    btRuleAdd: () => { const rs = rulesOf(), q = Number(bt.cfg.qty) > 0 ? Number(bt.cfg.qty) * 2 : 20; rs.push({ qty: q, growth: 1, maxLots: Number(bt.cfg.maxLots) > 0 ? 1 : 0, minGap: bt.cfg.minGap != null ? bt.cfg.minGap : 0, mode: 'AND', conds: [], expr: { op: 'AND', items: [] } }); bt.condOpen = ''; bt.wrap = null; A.render(); },
    btRuleDel: (el) => { const rs = rulesOf(); rs.splice(Number(el.dataset.v), 1); bt.condOpen = ''; bt.wrap = null; bt.result = null; A.render(); },
    btDel: (el) => {
      const g = el.dataset.g, { parent, idx } = parentAt(g, el.dataset.path); if (!parent) return;
      parent.items.splice(idx, 1); tidy(getSide(g).expr); syncSide(g); bt.condOpen = ''; A.render();
    },
    btCondOpen: (el) => { // 문장 속 조건을 누르면 그 조건의 값 편집칸이 열림(다시 누르면 닫힘). 화면 전체를 다시 그리지 않음
      const key = `${el.dataset.g}:${el.dataset.path}`, was = bt.condOpen === key;
      document.querySelectorAll('.tok.open').forEach((x) => x.classList.remove('open')); document.querySelectorAll('.tok-ed.show').forEach((x) => x.classList.remove('show'));
      if (!was) { const tk = el.closest('.tok'); if (tk) tk.classList.add('open'); const ed = document.querySelector(`.tok-ed[data-g="${el.dataset.g}"][data-path="${el.dataset.path}"]`); if (ed) { ed.classList.add('show'); if (ed.scrollIntoView) ed.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }
      bt.condOpen = was ? '' : key;
    },
    btOp: (el) => { const n = nodeAt(el.dataset.g, el.dataset.path); if (!n) return; n.op = n.op === 'OR' ? 'AND' : 'OR'; syncSide(el.dataset.g); A.render(); },
    btPickOpen: (el) => { bt.picker = { g: el.dataset.g, path: el.dataset.path || '' }; A.render(); },
    btPickClose: () => { bt.picker = null; A.render(); },
    btPickTab: (el) => { bt.pickGroup = el.dataset.v; A.render(); },
    btPick: (el) => {
      const pk = bt.picker; if (!pk || !SM.COND_DEFS[el.dataset.t]) return; const g = pk.g;
      let path = pk.path, node = nodeAt(g, path); if (!node || isLeaf(node)) { path = ''; node = nodeAt(g, ''); }
      const leaf = newCond(el.dataset.t); if (g === 'exits' && isDynC(leaf)) { path = ''; node = getSide(g).expr; } // 독립 조건은 맨 바깥에
      node.items.push(leaf); syncSide(g); bt.condOpen = `${g}:${pthOf(path, node.items.length - 1)}`; bt.picker = null; A.render();
    },
    btWrapToggle: (el) => { bt.wrap = bt.wrap && bt.wrap.g === el.dataset.g ? null : { g: el.dataset.g, sel: [] }; A.render(); },
    btSel: (el) => { // 묶기 모드에서 조건·괄호 선택(화면은 다시 그리지 않고 표시만 바꿈)
      if (!bt.wrap) return; const p = el.dataset.path, i = bt.wrap.sel.indexOf(p); if (i >= 0) bt.wrap.sel.splice(i, 1); else bt.wrap.sel.push(p);
      const box = el.closest('.tok') || el.closest('.grp'); if (box) box.classList.toggle('picked', i < 0);
      const b = document.querySelector('[data-act=btWrapDo]'); if (b) b.textContent = `선택 묶기 (${bt.wrap.sel.length})`;
    },
    btWrapDo: () => {
      const wr = bt.wrap; if (!wr) return; const g = wr.g, paths = wr.sel.slice();
      if (paths.length < 2) return toast('묶을 조건을 둘 이상 고르세요', true);
      const pp = paths.map((p) => parentAt(g, p)); if (!pp.every((x) => x.ppath === pp[0].ppath)) return toast('같은 층(같은 괄호 안)의 조건만 함께 묶을 수 있습니다', true);
      const parent = pp[0].parent, idxs = pp.map((x) => x.idx).sort((a, b2) => a - b2), picked = idxs.map((k) => parent.items[k]);
      if (idxs.length === parent.items.length) return toast('모든 조건을 묶을 필요는 없습니다. 일부만 고르세요', true);
      const grp = { op: parent.op, items: picked }; parent.op = parent.op === 'AND' ? 'OR' : 'AND'; // (고른 조건끼리는 지금 연결 그대로) 그리고 나머지와는 반대 연결 → 예: (A and C) or B
      parent.items = parent.items.filter((_, k) => !idxs.includes(k)); parent.items.splice(idxs[0], 0, grp);
      tidy(getSide(g).expr); syncSide(g); bt.wrap = null; bt.condOpen = ''; A.render();
    },
    btUngroup: (el) => {
      const g = el.dataset.g, { parent, idx } = parentAt(g, el.dataset.path); const node = nodeAt(g, el.dataset.path); if (!parent || !node || isLeaf(node)) return;
      parent.items.splice(idx, 1, ...node.items); syncSide(g); bt.condOpen = ''; A.render(); toast(`괄호를 풀었습니다. 이제 같은 층의 조건이 모두 ${parent.op}로 연결됩니다`);
    },
    btRepo: async () => {
      const [wl, st] = await Promise.all([SM.data.watchlist(true), SM.data.status(true)]);
      const okOf = (w, k) => st && st.stocks && st.stocks[w.code] && st.stocks[w.code][k] && st.stocks[w.code][k].ok;
      const have = wl.filter((w) => okOf(w, 'prices') || okOf(w, 'flow'));
      if (!have.length) return toast(st ? '수집된 시세·수급이 있는 종목이 없습니다. 설정 > 자동 수집을 확인하세요.' : '아직 자동 수집이 설정되지 않았습니다. 설정 > 자동 수집을 확인하세요.', true);
      A.openModal(`<h3>자동 수집 데이터를 내 기기에 복사</h3><label>종목<select name="code">${have.map((w) => { const p = st.stocks[w.code].prices, f = st.stocks[w.code].flow; return `<option value="${w.code}">${esc(w.name)} (${w.code}) · ${p && p.ok ? '시세 ' + p.count + '일 · 마지막 ' + p.last : '시세 없음'}${f && f.ok ? ' · 수급 ' + f.count + '일' : ''}</option>`; }).join('')}</select></label><p class="hint">시세는 공공데이터포털 일봉(수정주가 아님), 수급은 네이버 순매수(주)입니다. 읽은 뒤 미리보기에서 확인하고 저장하세요.</p><div class="btns"><button class="btn primary" type="submit">불러오기</button><button class="btn" type="button" data-act="closeModal">취소</button></div>`, (fd) => { A.closeModal(); A.btLoadRepo(fd.get('code')); });
    },
    btAnalyze: () => {
      const imp = bt.imp;
      if (!imp.text.trim()) return toast('붙여 넣을 내용이 없거나 파일을 먼저 선택하세요', true);
      const t = SM.splitTable(imp.text, imp.headerLine);
      if (t.error) return toast(t.error, true);
      startImport(t, ['붙여넣기']);
    },
    btImpCancel: () => { bt.imp.an = null; bt.imp.fileNames = []; A.render(); },
    btImpSave: () => {
      const imp = bt.imp, an = imp.an;
      if (!an) return;
      const kind = SM.kindOf(an.cols), ds = loadDS();
      const msgs = [];
      let targetId = null;
      if (kind === 'flow') {
        const tgt = ds[imp.destId];
        if (!tgt) return toast('수급을 합칠 가격 데이터를 고르세요', true);
        const m = SM.mergeFlow(tgt.data, an.table, an.cols, { unit: imp.unit });
        if (m.error) return toast(m.error, true);
        if (['frgn', 'inst', 'indiv'].some((k) => tgt.data[k]) && tgt.data.flowUnit && tgt.data.flowUnit !== m.unit) return toast(`기존 수급은 ${tgt.data.flowUnit === 'krw' ? '금액(원)' : '수량(주)'} 단위인데 이 표는 ${m.unit === 'krw' ? '금액(원)' : '수량(주)'} 단위입니다. 섞어 쓸 수 없으니 단위를 확인하거나 기존 수급을 지우고 다시 불러오세요.`, true);
        tgt.data.flowUnit = m.unit;
        ['frgn', 'inst', 'indiv'].forEach((k) => {
          if (!m.arrs[k]) return;
          tgt.data[k] = tgt.data[k] ? tgt.data[k].map((v, i) => (m.arrs[k][i] != null ? m.arrs[k][i] : v)) : m.arrs[k]; // 기존 수급은 유지하고 새 값만 덮어씀
        });
        msgs.push(`수급 데이터를 합쳤습니다: ${m.matched}일 매칭` + (m.unmatched ? `, 가격 데이터에 없는 날짜 ${m.unmatched}일은 제외` : '') + (m.missing ? `, 수급이 비는 거래일 ${m.missing}일(해당 날은 수급 조건이 거짓으로 처리됩니다)` : '') + '.');
        targetId = imp.destId;
      } else if (kind === 'price' || kind === 'both') {
        const r = SM.buildDataset(an.table, an.cols, { useAdj: imp.useAdj, unit: imp.unit });
        if (r.error) return toast(r.error, true);
        if (imp.dest === 'merge' && imp.destId && ds[imp.destId]) {
          const tgt = ds[imp.destId];
          const mg = SM.mergeDatasets(tgt.data, r.data);
          if (mg.unitMismatch) return toast('기존 수급과 새 표의 단위(주/원)가 달라 합칠 수 없습니다. 단위를 확인하세요.', true);
          tgt.data = mg.data;
          if (imp.stockId && !tgt.stockId) tgt.stockId = imp.stockId;
          msgs.push(`“${tgt.name}”에 합쳤습니다: 새 날짜 ${mg.added}일 추가, 겹치는 ${mg.overlap}일은 새 값으로 덮어썼습니다. (전체 ${mg.data.d.length}일, ${mg.data.d[0]} ~ ${mg.data.d[mg.data.d.length - 1]})`);
          if (mg.keptOHLC) msgs.push('이 표에는 시가·고가·저가(또는 일부)가 없어, 겹치는 날짜의 기존 시가·고가·저가는 그대로 두고 종가·거래량·수급만 갱신했습니다.');
          if (mg.mismatch) msgs.push(`겹치는 날짜 중 ${mg.mismatch}일은 종가가 1% 넘게 달랐습니다. 한쪽이 수정주가가 아니거나 액면분할이 반영 안 됐을 수 있으니 확인하세요.`);
          targetId = imp.destId;
        } else {
          const id = SM.uid();
          const name = (imp.name || '').trim() || '데이터 ' + new Date().toLocaleDateString('ko-KR');
          ds[id] = { name, market: imp.market, added: Date.now(), data: r.data, stockId: imp.stockId || null };
          bt.cfg.market = imp.market; targetId = id;
          msgs.push(`${name}: ${r.count}일치 (${r.data.d[0]} ~ ${r.data.d[r.data.d.length - 1]}) 저장했습니다.`);
        }
        msgs.push(...r.warnings);
      } else return toast('날짜와 종가(또는 수급) 열을 지정하세요', true);
      if (!saveDS(ds)) return;
      rememberCols(an);
      bt.datasetId = targetId; bt.result = null; bt.val = null; bt.cmp = null;
      if (imp.stockId) bt.stockId = imp.stockId;
      bt.imp = newImp(); bt.warn = msgs;
      A.render(); toast('저장했습니다');
    },
    btVerToggle: () => { bt.verOpen = !bt.verOpen; A.render(); },
    btVerLoad: (el) => { const sv = strategies().find((x) => x.id === bt.strategyId), v = sv && (sv.versions || [])[Number(el.dataset.i)]; if (!v) return; bt.cfg = Object.assign(clone(v.cfg), { from: bt.cfg.from, to: bt.cfg.to }); bt.result = null; bt.val = null; bt.cmp = null; bt.condOpen = ''; bt.wrap = null; A.render(); toast('이전 버전을 불러왔습니다. 저장하면 지금 버전이 이전 버전으로 남습니다.'); },
    btStratSave: () => {
      const name = (document.getElementById('stratName').value || '').trim();
      if (!name) return toast('전략 이름을 입력하세요', true);
      const body = clone(bt.cfg); body.from = ''; body.to = '';
      const list = strategies();
      const mine = (x) => x && !String(x.id).startsWith('seed-'); // 기본 제공 전략은 덮어쓰지 않고 새 전략으로 저장
      const sel = list.find((x) => x.id === bt.strategyId), ex = mine(sel) ? sel : list.find((x) => mine(x) && x.name === name);
      const fsel = document.getElementById('stratFolder'), folder = fsel && fsel.value !== '__new' ? cleanFolder(fsel.value) : '';
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), res = lastResFor(body);
      if (ex) {
        if (!same(ex.cfg, body)) { ex.versions = (ex.versions || []).concat([{ at: Date.now(), name: ex.name, cfg: ex.cfg, res: ex.lastRes || null }]).slice(-10); ex.lastRes = res; } // 내용이 바뀐 저장만 이전 버전으로 남김(최대 10개)
        else if (res) ex.lastRes = res;
        ex.name = name; ex.cfg = body; ex.folder = folder; bt.strategyId = ex.id;
      } else { const n = { id: SM.uid(), name: list.some((x) => x.name === name) ? name + ' (내 전략)' : name, cfg: body, folder, lastRes: res }; list.push(n); bt.strategyId = n.id; }
      A.save(); A.render(); toast(folder ? `전략을 “${folder}” 폴더에 저장했습니다` : '전략을 저장했습니다');
    },
    btFolderSel: (el) => { bt.folder = el.dataset.v; A.render(); },
    btFolderMgr: () => { bt.folderMgr = !bt.folderMgr; A.render(); },
    btFolderAdd: () => { const el = document.getElementById('newFolder'), nm = cleanFolder(el && el.value); if (!nm) return toast('폴더 이름을 입력하세요', true); if (foldersOf().includes(nm)) return toast('같은 이름의 폴더가 이미 있습니다', true); A.getState().stratFolders.push(nm); A.save(); A.render(); toast(`“${nm}” 폴더를 만들었습니다`); },
    btFolderRename: (el) => {
      const old = el.dataset.f, inp = [...document.querySelectorAll('[data-fold-old]')].find((x) => x.dataset.foldOld === old), nm = cleanFolder(inp && inp.value);
      if (!nm) return toast('폴더 이름을 입력하세요', true); if (nm === old) return toast('이름이 같습니다', true); if (foldersOf().includes(nm)) return toast('같은 이름의 폴더가 이미 있습니다', true);
      const stt = A.getState(); stt.stratFolders = stt.stratFolders.map((f) => (f === old ? nm : f)); if (!stt.stratFolders.includes(nm)) stt.stratFolders.push(nm); for (const x of stt.strategies) if (x.folder === old) x.folder = nm;
      if (bt.folder === old) bt.folder = nm; A.save(); A.render(); toast(`폴더 이름을 “${nm}”로 바꿨습니다`);
    },
    btFolderDel: (el) => {
      const f = el.dataset.f, stt = A.getState(), n = stt.strategies.filter((x) => x.folder === f).length;
      if (!confirm(`“${f}” 폴더를 삭제할까요? ${n ? `안의 전략 ${n}개는 지워지지 않고 “폴더 없음”으로 옮겨집니다.` : '비어 있는 폴더입니다.'}`)) return;
      stt.stratFolders = stt.stratFolders.filter((x) => x !== f); for (const x of stt.strategies) if (x.folder === f) x.folder = ''; if (bt.folder === f) bt.folder = '*'; A.save(); A.render();
    },
    btStratMove: () => { // 전략 내용은 그대로, 이름·폴더만 바꿈(기본 제공 전략도 가능)
      const x = strategies().find((q) => q.id === bt.strategyId); if (!x) return;
      const name = (document.getElementById('stratName').value || '').trim(), fsel = document.getElementById('stratFolder'), folder = fsel && fsel.value !== '__new' ? cleanFolder(fsel.value) : (x.folder || '');
      if (!name) return toast('전략 이름을 입력하세요', true);
      if (name !== x.name) { x.name = name; x.renamed = true; } if (folder !== (x.folder || '')) x.folderSet = true; x.folder = folder; if (folder && !foldersOf().includes(folder)) A.getState().stratFolders.push(folder);
      A.save(); A.render(); toast(folder ? `“${folder}” 폴더로 옮겼습니다` : '폴더 없음으로 옮겼습니다');
    },
    btStratDel: () => {
      const list = strategies(), i = list.findIndex((x) => x.id === bt.strategyId);
      if (i < 0 || !confirm(`“${list[i].name}” 전략을 삭제할까요?`)) return;
      list.splice(i, 1); bt.strategyId = ''; A.save(); A.render();
    },
    btStratNew: () => { const keep = { from: bt.cfg.from, to: bt.cfg.to, market: bt.cfg.market }; bt.cfg = Object.assign(SM.blankCfg(), keep); bt.strategyId = ''; bt.result = null; bt.val = null; A.render(); },
    btCycToStock: (el) => cycToStock(el.dataset.cd, el.dataset.mode === 'watch' ? 'watch' : 'held'),
    btCycChart: (el) => { if (A.chartFocus) A.chartFocus(el.dataset.from, el.dataset.to, { scroll: true }); },
    btCycOpt: (el) => { const o = bt.cycOpt || (bt.cycOpt = { target: false, pnl: false }), k = el.dataset.k; o[k] = !o[k]; el.classList.toggle('on', o[k]); const w = el.closest('section, .card') && el.closest('section, .card').querySelector('.cycwrap'); if (w) w.classList.toggle('show-' + k, o[k]); },
    btCycToggle: (el) => {
      const row = el.closest('tr'); if (!row) return;
      if (row.dataset.from && A.chartFocus) A.chartFocus(row.dataset.from, row.dataset.to); // 눌러서 펼칠 때 차트도 그 사이클 구간으로 이동
      const det = row.parentNode.querySelector(`tr.cycdet[data-cd="${row.dataset.cd}"]`); if (!det) return;
      const open = det.hidden; det.hidden = !open; row.setAttribute('aria-expanded', String(open)); const ar = row.querySelector('.cycar'); if (ar) ar.textContent = open ? '▾' : '▸';
    },
    btRange: (el) => {
      const ds = curDS(); if (!ds) return; const d = ds.data.d, last = d[d.length - 1], m = +el.dataset.v;
      bt.cfg.from = m ? (addMonthsStr(last, -m) < d[0] ? d[0] : addMonthsStr(last, -m)) : ''; bt.cfg.to = ''; bt.result = null; bt.val = null; A.render();
    },
    btRun: async () => {
      await A.btMarketLoad();
      const ds = curDS();
      if (!ds) return toast('먼저 가격 데이터를 불러오세요', true);
      const cfg = cfgForRun();
      const res = SM.runBacktest(ds.data, cfg, A.getState().settings);
      if (res.error) return toast(res.error, true);
      if (A.rpReset) A.rpReset(); bt.result = res; bt.val = null; bt.resultMeta = metaNow();
      if (bt.validate) {
        const i0 = ds.data.d.findIndex((d) => d >= cfg.from), i1 = ds.data.d.length - 1 - [...ds.data.d].reverse().findIndex((d) => d <= cfg.to);
        const k = i0 + Math.max(1, Math.floor(((i1 - i0 + 1) * Math.min(95, Math.max(5, num(bt.splitPct, 70)))) / 100)) - 1;
        bt.val = SM.runSplitValidation(ds.data, cfg, A.getState().settings, ds.data.d[Math.min(k, i1 - 1)]);
        [bt.val.a, bt.val.b].forEach((x) => { if (x.cfg) { /* 기간 표시용 */ } });
      }
      A.render();
      scrollToCard('btResultTop');
    },
    btAll: async () => {
      if (bt.allBusy) return; const settings = A.getState().settings, base = clone(bt.cfg);
      bt.allBusy = true; A.render();
      try {
        for (const [id, e] of Object.entries(allDS())) if (e.repo && !e.data) { try { await A.btRepoLoad(e.code); } catch (x) { /* 못 읽은 데이터는 표에 오류로 */ } } // 자동 수집 데이터는 필요할 때 읽어 옴
        const rows = [];
        for (const [id, e] of Object.entries(allDS())) {
          if (!e.data) { rows.push({ name: e.name, error: '데이터를 읽지 못했습니다' }); continue; }
          const cfg = clone(base); cfg.from = bt.cfg.from || ''; cfg.to = bt.cfg.to || '';
          const r = SM.runBacktest(e.data, cfg, settings); if (r.error) { rows.push({ name: e.name, error: r.error }); continue; }
          const s = r.summary, d = e.data.d, sp = r.startIdx + Math.floor((r.endIdx - r.startIdx) * 0.7), v = SM.runSplitValidation(e.data, cfg, settings, d[sp]);
          rows.push({ name: e.name, range: `${d[r.startIdx]} ~ ${d[r.endIdx]}`, buys: s.buyCount, cycles: r.cycles.length, loss: r.cycles.filter((c) => c.realized < 0).length, total: s.total, peak: s.peakInvested, ret: s.retOnPeak, bh: s.bh ? s.bh.ret : null, ret1: v.a && !v.a.error ? v.a.summary.retOnPeak : null, ret2: v.b && !v.b.error ? v.b.summary.retOnPeak : null });
        }
        bt.allMeta = metaNow(); bt.all = { rows, cur: base.market === 'US' ? 'USD' : 'KRW' };
      } finally { bt.allBusy = false; A.render(); scrollToCard('btAllTop'); }
    },
    btCmp: () => {
      const ds = curDS();
      if (!ds) return toast('먼저 가격 데이터를 불러오세요', true);
      const base = cfgForRun();
      bt.cmpMeta = metaNow(); bt.cmp = strategies().filter(inFolder).map((s) => ({ name: s.name, res: SM.runBacktest(ds.data, Object.assign(clone(s.cfg), { from: base.from, to: base.to }), A.getState().settings) }));
      bt.cmpCur = base.market === 'US' ? 'USD' : 'KRW';
      A.render(); scrollToCard('btCmpTop');
    },
  });
  Object.assign(C, {
    btFiles: async (el) => {
      const files = Array.from(el.files || []);
      el.value = '';
      if (!files.length) return;
      const tables = [];
      for (const f of files) {
        const buf = await new Promise((res, rej) => { const rd = new FileReader(); rd.onload = () => res(rd.result); rd.onerror = () => rej(rd.error); rd.readAsArrayBuffer(f); });
        const t = SM.splitTable(decode(buf), bt.imp.headerLine);
        if (t.error) return toast(`${f.name}: ${t.error}`, true);
        tables.push({ name: f.name, t });
      }
      const sig = (t) => t.header.map((h) => String(h).trim().toLowerCase().replace(/[\s.]+/g, '')).join('|');
      const first = tables[0].t;
      for (const x of tables.slice(1)) if (sig(x.t) !== sig(first)) return toast(`“${x.name}”의 열 구성이 첫 파일과 달라 함께 합칠 수 없습니다. 파일을 하나씩 불러오세요.`, true);
      const merged = { header: first.header, rows: [].concat(...tables.map((x) => x.t.rows)), delim: first.delim, headerLine: first.headerLine };
      bt.imp.text = '';
      startImport(merged, tables.map((x) => x.name));
    },
    btImpCol: (el) => { const c = bt.imp.an.cols; c[el.dataset.k] = +el.value; if (el.dataset.k === 'inst' && +el.value >= 0) delete c.instSum; bt.imp.an.fromSaved = false; A.render(); },
    btImpUnit: (el) => { bt.imp.unit = el.value; A.render(); },
    btImpAdj: (el) => { bt.imp.useAdj = el.checked; A.render(); },
    btImpDest: (el) => { bt.imp[el.dataset.k] = el.type === 'radio' ? el.value : el.value; A.render(); },
    btDS: (el) => { bt.datasetId = el.value; bt.result = null; bt.val = null; bt.cmp = null; bt.cfg.from = ''; bt.cfg.to = ''; if (isRepoId(el.value)) A.btRepoLoad(el.value.slice(5)); A.render(); },
    btParam: (el) => { const c = leafAtPath(el.dataset.g, el.dataset.path); if (c) { c[el.dataset.k] = el.value; condRefreshPath(el.dataset.g, el.dataset.path); } },
    btTop: (el) => { bt.cfg[el.dataset.k] = el.value; if (el.dataset.k === 'qtyMode') A.render(); },
    btValidate: (el) => { bt.validate = el.checked; A.render(); },
    btStratPick: (el) => {
      const s = strategies().find((x) => x.id === el.value);
      if (!s) { bt.strategyId = ''; return A.render(); }
      const keep = { from: bt.cfg.from, to: bt.cfg.to };
      bt.cfg = Object.assign(clone(s.cfg), keep); bt.condOpen = ''; bt.wrap = null; bt.strategyId = s.id; bt.result = null; bt.val = null;
      A.render(); toast(`“${shortName(s)}” 전략을 불러왔습니다`);
    },
  });
  /* ---------- 시뮬레이션 메뉴: 종목 선택 · 데이터 연결 · 가상 매매 현황 · 비교 ---------- */
  const stockName = (id) => { const x = A.getState().stocks.find((q) => q.id === id); return x ? x.name : ''; };
  const dsLabel = (id, d) => d.repo ? d.name : d.name + (d.stockId && stockName(d.stockId) ? ' · ' + stockName(d.stockId) : '');
  function stockOptions(sel) {
    const all = A.getState().stocks;
    const grp = (label, list) => (list.length ? `<optgroup label="${label}">${list.map((x) => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${esc(x.name)}${x.code ? ' (' + esc(x.code) + ')' : ''}</option>`).join('')}</optgroup>` : '');
    return `<option value="">연결 안 함</option>${grp('보유 종목', all.filter((x) => !x.watch))}${grp('관심 종목', all.filter((x) => x.watch))}`;
  }
  function linkedDatasets(stockId) { return Object.entries(allDS()).filter(([, d]) => d.stockId === stockId).sort((a, b) => (b[1].added || 0) - (a[1].added || 0)); }
  function stockPickHtml() {
    const stocks = A.getState().stocks;
    if (!stocks.length) return '';
    const st = stocks.find((x) => x.id === bt.stockId);
    const linked = st ? linkedDatasets(st.id) : [];
    return `<div class="stockpick">
      <div class="row gap wrap"><select class="inp" data-change="btStock" style="max-width:300px" aria-label="내 종목">${stockOptions(bt.stockId).replace('연결 안 함', '종목 선택')}</select>
      ${st ? (linked.length ? `<span class="muted">연결됨: ${esc(linked.map(([, d]) => d.name).join(', '))}</span>` : `<span class="stale">연결된 데이터 없음</span>`) : ''}</div>
      ${st && !linked.length ? `<div class="btns"><button class="btn sm" data-act="btStockRepo">${ic('stocks')}자동 수집 시세로 불러오기</button><button class="btn sm" data-act="btStockFile">${ic('download')}파일로 불러오기</button></div>` : ''}</div>`;
  }
  A.btPickStock = (id) => {
    bt.stockId = id || '';
    const l = id ? linkedDatasets(id) : [];
    if (l.length) { bt.datasetId = l[0][0]; if (isRepoId(l[0][0])) A.btRepoLoad(l[0][0].slice(5)); }
    const stk = A.getState().stocks.find((x) => x.id === id);
    if (stk && l.length) bt.cfg.market = stk.market;
    bt.result = null; bt.val = null; bt.cmp = null; bt.imp.stockId = id || '';
  };
  // 날짜의 종가: 종목에 연결된 가격 데이터 → 자동 수집 시세 순
  A.closeOn = async (st, date) => {
    try { await A.btRepoEnsureFor(st); } catch (e) { /* 저장소를 못 읽어도 다른 방법으로 */ }
    for (const [, d] of linkedDatasets(st.id).filter(([, x]) => x.data)) { const r = SM.closeOn(d.data, date); if (r) return Object.assign(r, { src: `가격 데이터 “${d.name}”` }); }
    const code = String(st.code || '').trim();
    if (st.market === 'KR' && /^[0-9A-Z]{6}$/.test(code)) {
      try {
        const wl = await SM.data.watchlist();
        if (wl.some((w) => w.code === code)) {
          const csv = await SM.data.pricesCsv(code);
          const p = csv ? SM.parseOHLCV(csv) : null;
          const r = p && p.data ? SM.closeOn(p.data, date) : null;
          if (r) return Object.assign(r, { src: '자동 수집 시세' });
        }
      } catch (e) { /* 없음 */ }
    }
    return null;
  };

  A.renderers.backtest = function () {
    if (bt.simTab === 'paper') bt.simTab = 'bt'; // 가상 매매는 손익 › 자동 가상 계좌로 하나로(예전 수동 기록은 그 안 ‘수동 가상 매매’)
    const tb = (v, t) => `<button class="${(bt.simTab || 'bt') === v ? 'on' : ''}" data-act="simTab" data-v="${v}">${t}</button>`;
    const more = !!bt.simMore || ['sig', 'paper'].includes(bt.simTab); // 자주 쓰지 않는 ‘날짜별 신호·가상 매매’는 ‘기타’ 뒤에 접어 둠(기능·기록은 그대로)
    const tabs = `<div class="grpseg-wrap"><div class="seg2 grpseg">${tb('bt', '백테스트')}${tb('follow', '따라하기')}${tb('score', '성적표')}${tb('sig', '날짜별 신호')}</div></div>`; void more;
    return tabs + (bt.simTab === 'paper' ? A.paperOverview() : bt.simTab === 'sig' ? sgView() : bt.simTab === 'follow' ? '<div id="followCard"></div>' : bt.simTab === 'score' ? '<div id="scoreCard">' + scoreHtml() + '</div>' + (A.edgeCard ? A.edgeCard() : '') : A.renderers.btMain());
  };
  /* ---------- 신호 성적표: 기록을 시작한 날부터 ‘전략이 내일 사라고 한 종목’을 5·10·20거래일 뒤 채점한 결과(GitHub Actions가 매일 갱신)와 과거 기준선 비교 ---------- */
  const sc = { res: null, busy: false, loaded: false };
  function scoreHtml() {
    const r = sc.res, pc = (v) => (v == null ? '-' : (v * 100).toFixed(1) + '%'), sp = (v) => (v == null ? '-' : (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%');
    let h = `<section class="card"><div class="row between wrap"><h2>신호 성적표 <small class="muted">새 데이터 검증</small></h2><button class="btn sm" data-act="scoreRefresh" ${sc.busy ? 'disabled' : ''}>${sc.busy ? '읽는 중…' : '새로 읽기'}</button></div>
      <p class="hint keep">백테스트는 ‘지금 상장된 종목’만 쓰는 데다 같은 종목으로 전략을 여러 번 골라 실제보다 좋게 나올 수 있습니다. 그래서 <b>기록을 시작한 날부터</b> 매일 저녁 각 전략이 낸 매수 신호를 모아 두고, 시간이 지난 뒤 <b>다음 거래일 시가(슬리피지 0.2% 불리)에 사서 5·10·20거래일 뒤 종가</b>로 채점합니다. 전략의 매도 규칙은 쓰지 않는 고정 기간 보유라 백테스트 수익률과는 다릅니다(같은 방식의 과거 기준선과 비교).</p>`;
    const exc = (x) => (x.ex == null ? '-' : `<b class="${x.ex > 0 ? 'pos' : x.ex < 0 ? 'neg' : ''}">${sp(x.ex)}p</b>`);
    if (!r) return h + `<p class="muted">${sc.busy ? '기록을 읽는 중…' : sc.loaded ? '아직 기록이 없습니다. 저장소의 ‘매수 신호 알림’ 작업이 한 번 돈 뒤부터 쌓입니다.' : ''}</p></section>`;
    const t = r.total || {};
    h += `<p class="hint keep">기록 시작 <b>${esc(r.since || '-')}</b> · 지금까지 기록한 신호 <b>${fmtNum(r.signals, 0)}건</b> · 채점 대기 ${fmtNum(r.pending || 0, 0)}건 · 갱신 ${esc(String(r.updatedAt || '').slice(0, 10))}</p>`;
    if (!t.h5) return h + `<p class="muted">아직 5거래일이 지난 신호가 없어 채점 결과가 없습니다. 기록이 쌓이면 자동으로 채워집니다.</p></section>`;
    h += `<div class="tablewrap"><table class="cmp"><thead><tr><th>보유 기간</th><th>채점 건수</th><th>시장 대비</th><th>평균 수익</th><th>같은 날 전체</th><th>승률</th></tr></thead><tbody>${[5, 10, 20].map((k) => t['h' + k] ? `<tr><td data-label="보유 기간"><span class="v">${k}거래일 뒤</span></td><td data-label="채점 건수">${fmtNum(t['h' + k].n, 0)}</td><td data-label="시장 대비">${exc(t['h' + k])}</td><td data-label="평균 수익">${sp(t['h' + k].avg)}</td><td data-label="같은 날 전체">${sp(t['h' + k].mkt)}</td><td data-label="승률">${pc(t['h' + k].win)}</td></tr>` : '').join('')}</tbody></table></div><p class="hint keep"><b>시장 대비</b> = 신호 종목의 평균 수익 − <b>같은 날 전체 종목(약 350개)을 똑같이 샀을 때</b>의 평균 수익. 플러스면 시장이 올라서가 아니라 종목을 잘 골라 번 것입니다. 매도 규칙과 자금 한도는 반영하지 않습니다.</p>`;
    const rows = strategies().map((sv) => { const id = String(sv.id).replace(/^seed-/, ''), x = (r.strategies || {})[id], base = (SM.EX_FWD || {})[id]; return x && x.h10 ? { sv, x: x.h10, base: base ? base.h10 : null } : null; }).filter(Boolean).sort((a, b) => b.x.n - a.x.n);
    if (rows.length) h += `<h4 class="tsub">전략별 10거래일 보유 <small class="muted">시장 대비 · 과거 기준선 대비</small></h4><div class="tablewrap"><table class="cmp scf"><thead><tr><th>전략</th><th>건수</th><th>시장 대비</th><th>평균(새)</th><th>같은 날 전체</th><th>승률(새)</th><th>승률(과거)</th><th>평균(과거)</th><th></th></tr></thead><tbody>${rows.map(({ sv, x, base }) => { const bw = base ? base[1] : null, flag = x.n >= 30 && bw != null ? (x.win < bw - 0.1 ? '<span class="chip warnc" title="새 데이터 승률이 과거 기준선보다 10%p 넘게 낮습니다">⚠ 낮음</span>' : x.win >= bw - 0.03 ? '<span class="chip up">유지</span>' : '') : '<span class="muted">표본 적음</span>'; return `<tr data-act="scFold" tabindex="0"><td data-label="전략" style="white-space:normal;min-width:150px"><span class="v">${esc(shortName(sv))}</span></td><td data-label="건수" style="white-space:nowrap">${fmtNum(x.n, 0)}${x.days ? ` <small class="muted">${x.days}일</small>` : ''}</td><td data-label="시장 대비">${exc(x)}</td><td data-label="평균(새)">${sp(x.avg)}</td><td data-label="같은 날 전체">${sp(x.mkt)}</td><td data-label="승률(새)">${pc(x.win)}</td><td data-label="승률(과거)">${pc(bw)}</td><td data-label="평균(과거)">${base ? sp(base[2]) : '-'}</td><td data-label="판단">${flag || '-'}</td></tr>`; }).join('')}</tbody></table></div><p class="hint keep">건수 옆 날짜 수는 신호가 난 날 수입니다. 30건 미만이거나 며칠에 몰려 있으면 우연일 수 있어 판단을 보류합니다. ‘낮음’이 계속 이어지면 그 전략이 예전만큼 통하지 않는다는 신호입니다.</p>`;
    return h + '</section>';
  }
  A.fillScore = async (force) => {
    sc.busy = true; const el0 = document.getElementById('scoreCard'); if (el0) el0.innerHTML = scoreHtml();
    try { sc.res = await SM.data.scorecard(!!force); } catch (e) { sc.res = null; }
    sc.busy = false; sc.loaded = true; const el = document.getElementById('scoreCard'); if (el) el.innerHTML = scoreHtml();
  };
  Object.assign(A.handlers, { scFold: (el) => { el.classList.toggle('open'); }, scoreRefresh: () => { if (A.edgeLoad) A.edgeLoad(true); return A.fillScore(true); }, simMore: () => { bt.simMore = !bt.simMore; A.render(); } });
  A.afterRender.backtest = ((orig) => function () { if (bt.simTab === 'follow' && A.fillFollow) A.fillFollow(false); if (bt.simTab === 'score') A.fillScore(false);  if ((bt.simTab || 'bt') === 'bt' && orig) orig(); const c = document.getElementById('pfChart'); if (c && pf.res && pf.res.equity) SM.drawLine(c, pf.res.equity.map((e) => e.d), pf.res.equity.map((e) => e.v), 160, {}); })(A.afterRender.backtest);

  /* ---------- 외국인·기관 순매수 순위(수집한 종목 안에서): data/rank.json 을 받아 정렬. 종목을 누르면 위 검색처럼 전략별 성적을 계산 ---------- */
  const rk = (bt.rk = { data: null, loaded: false, busy: false, who: 'sum', days: 5, mkt: '', more: false });
  const eok = (v) => { const a = Math.abs(v) / 1e8, t = a >= 100 ? Math.round(a).toLocaleString('en-US') : a.toFixed(1); return (v >= 0 ? '+' : '−') + t + '억'; };
  function rkHtml() {
    const d = rk.data, dayBtn = (k) => `<button type="button" class="chip ${rk.days === k ? 'on' : 'off'}" data-act="rkSet" data-k="days" data-v="${k}">${k === 1 ? '하루' : k + '일'}</button>`, whoBtn = (k, t) => `<button type="button" class="chip ${rk.who === k ? 'on' : 'off'}" data-act="rkSet" data-k="who" data-v="${k}">${t}</button>`, mkBtn = (k, t) => `<button type="button" class="chip ${rk.mkt === k ? 'on' : 'off'}" data-act="rkSet" data-k="mkt" data-v="${k}">${t}</button>`;
    let h = `<section class="card" data-tone="rose"><h2>외국인·기관 순매수 순위 <small class="muted">수집한 종목 안에서 · 금액 기준</small></h2>
      <div class="chips">${whoBtn('sum', '합산')}${whoBtn('f', '외국인')}${whoBtn('i', '기관')}${whoBtn('both', '동시 순매수')}<span class="chipgap"></span>${dayBtn(1)}${dayBtn(5)}${dayBtn(20)}</div>
      <div class="chips">${mkBtn('', '전체')}${mkBtn('KOSPI', '코스피')}${mkBtn('KOSDAQ', '코스닥')}</div>`;
    if (rk.busy) return h + '<p class="muted">순위를 읽는 중…</p></section>';
    if (!d || !d.stocks || !d.stocks.length) return h + `<p class="muted">${rk.loaded ? '순위 자료(data/rank.json)가 아직 없습니다. 저장소의 ‘매수 신호 알림’ 작업이 한 번 돈 뒤부터 생깁니다.' : ''}</p></section>`;
    const k = rk.days, fk = 'f' + k, ik = 'i' + k;
    let rows = d.stocks.filter((x) => (!rk.mkt || String(x.m).toUpperCase() === rk.mkt) && x[fk] != null && x[ik] != null);
    if (rk.who === 'both') rows = rows.filter((x) => x[fk] > 0 && x[ik] > 0);
    const val = (x) => (rk.who === 'f' ? x[fk] : rk.who === 'i' ? x[ik] : x[fk] + x[ik]); rows = rows.filter((x) => val(x) > 0).sort((a, b) => val(b) - val(a));
    const top = rows.slice(0, rk.more ? 50 : 15);
    h += `<p class="muted">기준일 ${esc(d.date || '')} · ${rk.who === 'both' ? '외국인·기관이 함께 순매수한' : '순매수 금액이 큰'} 종목 ${rows.length}개 중 ${top.length}개</p>`;
    h += `<div class="rklist">${top.map((x, n) => `<div class="rkrow" data-act="fdPick" data-code="${esc(x.c)}" data-name="${esc(x.n)}" title="누르면 이 종목의 전략 차트를 엽니다"><span class="rkn">${n + 1}</span><span class="rkname"><b>${esc(x.n)}</b><small class="muted"> ${esc(x.c)}</small></span><span class="rkv"><span class="${x[fk] >= 0 ? 'rise' : 'fall'}">외 ${eok(x[fk])}</span><span class="${x[ik] >= 0 ? 'rise' : 'fall'}">기 ${eok(x[ik])}</span></span></div>`).join('')}</div>`;
    if (rows.length > top.length || rk.more) h += `<div class="btns"><button type="button" class="btn sm" data-act="rkMore">${rk.more ? '접기' : '더 보기'}</button></div>`;
    return h + '<p class="hint">수집한 종목(약 350개) 안에서의 순위라 증권사의 전체 종목 순위와 다를 수 있습니다. 수급은 참고 정보이고, 앞선 검증에서 외국인·기관 필터가 계좌 수익률을 높이지는 못했습니다. 줄을 누르면 그 종목의 전략 차트로 갑니다.</p></section>';
  }
  A.fillRank = async (force) => {
    if (rk.data && !force) return; rk.busy = true; const el0 = document.getElementById('rkBody'); if (el0) el0.innerHTML = rkHtml();
    try { rk.data = await SM.data.rank(!!force); } catch (e) { rk.data = null; }
    rk.busy = false; rk.loaded = true; const el = document.getElementById('rkBody'); if (el) el.innerHTML = rkHtml();
  };
  Object.assign(A.handlers, {
    rkSet: (el) => { rk[el.dataset.k] = el.dataset.k === 'days' ? +el.dataset.v : el.dataset.v; rk.more = false; const e = document.getElementById('rkBody'); if (e) e.innerHTML = rkHtml(); },
    rkMore: () => { rk.more = !rk.more; const e = document.getElementById('rkBody'); if (e) e.innerHTML = rkHtml(); },
  });

  /* ---------- 종목 › 검색: 이름·초성·코드로 찾아 고르면 종목 상세(전략 차트)로. 내 종목이 아니면 저장하지 않는 ‘임시 종목’으로 열어 미리 봄 ---------- */
  const fd = (bt.fd = { q: '', sugs: [], list: null });
  const RECENT_KEY = 'sm.recentCodes';
  const recentGet = () => { try { const a = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(a) ? a.filter((x) => x && x.code).slice(0, 8) : []; } catch (e) { return []; } };
  const recentAdd = (code, name) => { try { const a = recentGet().filter((x) => x.code !== code); a.unshift({ code, name }); localStorage.setItem(RECENT_KEY, JSON.stringify(a.slice(0, 8))); } catch (e) { /* 기억 못 해도 동작 */ } };
  const fdPct = (v) => (v == null ? '-' : (v * 100).toFixed(0) + '%'), fdSp = (v) => (v == null ? '-' : (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%');
  const fdCollected = () => new Set([...(repo.list || []).map((w) => w.code), ...(repo.uni || []).map((w) => w.code)]);
  const codeName = (code) => { const w = [...(repo.list || []), ...(repo.uni || [])].find((x) => x.code === code); if (w) return w.name; const own = ownStockByCode(code); if (own) return own.name; const c = cAll.cand && cAll.cand.stocks && cAll.cand.stocks[code]; return c ? c[0] : code; };
  function fdSugHtml() {
    const have = fdCollected();
    return fd.sugs.map((x) => `<button type="button" class="sug" data-act="fdPick" data-code="${esc(x.code)}" data-name="${esc(x.name)}"><span class="sug-name">${esc(x.name)}</span><span class="sug-meta">${esc(x.code)} · ${esc(x.market)}${have.has(x.code) ? '' : ' · <b class="fall">수집 안 됨</b>'}</span></button>`).join('');
  }
  A.findHtml = () => {
    const rec = recentGet();
    return `<section class="card findcard" data-tone="violet"><h2>탐색 <small class="muted">종목 검색 · 외국인·기관 순매수 순위</small></h2>
      <div class="fdsearch"><span class="fdic">${ic('search') || '⌕'}</span><input id="fdQ" class="inp big" type="search" inputmode="search" enterkeyhint="search" autocomplete="off" placeholder="종목명 · 초성(ㅅㅅㅈㅈ) · 코드" value="${esc(fd.q)}"><div id="fdSug" class="suggest" ${fd.sugs.length ? '' : 'hidden'}>${fdSugHtml()}</div></div>
      ${rec.length ? `<div class="recent"><small class="muted">최근 본 종목</small><div class="chips">${rec.map((x) => `<button type="button" class="chip off" data-act="fdPick" data-code="${esc(x.code)}" data-name="${esc(x.name)}">${esc(x.name)}</button>`).join('')}</div></div>` : ''}
      <p class="hint">종목을 고르면 그 종목의 차트와 ‘이 종목에 맞는 전략’(저장된 전략 전부를 돌린 승률·수익)이 나옵니다. 내 종목이 아니면 저장하지 않고 미리 보며, 마음에 들면 아래 버튼으로 관심·보유에 넣습니다. 자동 수집된 종목만 차트가 나옵니다.</p></section>
      <div id="rkBody">${rkHtml()}</div>`;
  };
  async function fdSearch(q) {
    fd.q = q; const v = String(q || '').trim(); const box = document.getElementById('fdSug');
    if (!v) { fd.sugs = []; if (box) { box.hidden = true; box.innerHTML = ''; } return; }
    try { await A.btRepoInit(); } catch (e) { /* 목록 없이도 검색은 */ }
    if (!fd.list) { try { fd.list = await SM.data.stockList(); } catch (e) { fd.list = null; } }
    const rows = fd.list && fd.list.stocks;
    fd.sugs = rows ? SM.data.searchStocks(rows, v, 8) : [];
    if (!rows) { const nq = v.toLowerCase(); const all = [...(repo.list || []), ...(repo.uni || [])]; fd.sugs = all.filter((w) => String(w.name).toLowerCase().includes(nq) || w.code.toLowerCase().startsWith(nq)).slice(0, 8).map((w) => ({ code: w.code, name: w.name, market: 'KR' })); }
    const b = document.getElementById('fdSug'); if (b && String(document.getElementById('fdQ') && document.getElementById('fdQ').value).trim() === v) { b.innerHTML = fd.sugs.length ? fdSugHtml() : '<div class="sug-none">일치하는 종목이 없습니다.</div>'; b.hidden = false; }
  }
  // 종목 열기: 내 종목이면 그 종목, 아니면 임시 종목. sids가 있으면 그 전략들을 차트에 겹쳐(내 종목에 연결되지 않은 전략은 ‘미리보기’)
  /* 오늘 매수 후보면 아직 덜 산 수량(매수 창에 미리 채움). 후보가 아니거나 다 샀으면 null */
  A.buyHint = (code) => { const res = todo.res, b = res && res.sheet && res.sheet.buys.find((x) => x.code === String(code || '').trim()); if (!b) return null; const bd = A.buyDone(b.code, b.qty, res.date), q = b.qty - (bd.state === 'part' ? bd.bought : 0); return bd.state === 'done' || !(q > 0) ? null : { qty: q }; };
  /* 오늘 매도 후보면 파는 이유 한 줄(매매·보유 탭 맨 위) */
  A.sellWhy = (id) => { const xs = ((todo.res && todo.res.sells) || []).filter((x) => x.id === id); return xs.length ? `<section class="card sellwhy nofold"><b>매도 후보</b>${xs.map((x) => `<p>${esc(x.text)} <small class="muted">${esc(String(x.sname || '').replace(/ : .*$/, '').replace(/^예시 · /, '').split(' → ')[0])} · ${fmtNum(x.qty, 0)}주 · ${esc(todo.res.date)} 종가 기준</small></p>`).join('')}</section>` : ''; };
  A.openCode = async (code, name, opt) => {
    const o = opt || {}, S = A.getState(), ui = A.ui; code = String(code || '').trim().toUpperCase(); if (!code) return;
    try { await A.btRepoInit(); } catch (e) { /* 이름만 없음 */ }
    const nm = name || codeName(code); recentAdd(code, nm);
    let st = S.stocks.find((x) => x.market === 'KR' && String(x.code || '').trim() === code);
    if (st) { ui.temp = null; ui.stockTab = st.watch ? 'watch' : 'held'; ui.stockId = st.id; }
    else { st = SM.newStock({ name: nm, code, market: 'KR', watch: true }); st.temp = true; ui.temp = st; ui.stockId = st.id; ui.stockTab = 'temp'; const c = repo.cache[code]; if (c && c.data) { st.price = c.data.c[c.data.c.length - 1]; st.priceDate = c.data.d[c.data.d.length - 1]; } }
    ui.dTab = 'chart'; ui.heldOpen = false; ui.watchOpen = false; ui.selected && ui.selected.clear && ui.selected.clear();
    const sids = (o.sids || []).filter((x) => strategies().some((q) => q.id === x && q.cfg));
    if (sids.length) { const own = new Set((st.strats || []).filter((q) => q.cfg).map((q) => q.id)); ui.chartPrev = ui.chartPrev || {}; ui.chartPrev[st.id] = [...new Set([...(ui.chartPrev[st.id] || []), ...sids.filter((x) => !own.has(x))])].slice(-4); A.ui.chartStrat[st.id] = sids.slice(0, 4); }
    ui.view = 'stocks'; A.render(); A.focusDetail();
    if (st.temp && !st.price) { try { const ds = await A.stockDataset(st); if (ds && ds.data && ui.temp === st) { st.price = ds.data.c[ds.data.c.length - 1]; st.priceDate = ds.data.d[ds.data.d.length - 1]; const p = document.querySelector('.stockhead.temp .tprice'); if (p) p.innerHTML = `<b>${fmtNum(st.price, 0)}</b><small class="muted"> 원 · ${esc(st.priceDate)} 종가</small>`; } else if (ui.temp === st) { const p = document.querySelector('.stockhead.temp .tprice'); if (p) p.innerHTML = '<small class="fall">수집되지 않은 종목이라 차트·전략 계산이 안 됩니다</small>'; } } catch (e) { /* 머리 가격 없이 */ } }
  };

  /* ---------- 이 종목에 맞는 전략(전략 차트 탭): 저장된 모든 전략을 이 종목 전체 기간에 돌려 비교. 줄을 누르면 차트에 겹쳐 봄(미리보기) ---------- */
  const fit = (bt.fit = { cache: {}, sort: 'oos', more: false }); // 기본 = 검증 순(처음 보는 310종목 성적) — 한 종목 수익 1등은 과거에만 맞았을 수 있음
  async function fitRun(code, onProg) {
    const S = A.getState(), list = (A.visibleStrats ? A.visibleStrats() : strategies()).filter((q) => q.cfg);
    let c = repo.cache[code]; if (!c) { await A.btRepoInit(); if (!fdCollected().has(code)) throw new Error('자동 수집 대상이 아닌 종목이라 계산할 수 없습니다. 관심에 넣고 설정 › 자동 수집에서 ‘수집 대상 반영’을 하면 다음 수집부터 됩니다.'); c = await A.btRepoLoad(code); }
    if (!c || !c.data) throw new Error('가격 데이터를 읽지 못했습니다.');
    let d = c.data; if (!d.splitAdjusted) { const sp = SM.adjustSplits(d); if (sp.events.length) d = sp.data; }
    await A.btMarketLoad(); const rows = []; let k = 0;
    for (const sv of list) {
      const cfg = Object.assign(clone(sv.cfg), { from: '', to: '' }); let r = null; try { r = SM.runBacktest(d, cfg, S.settings); } catch (e) { r = null; }
      if (r && !r.error) { const sm = r.summary, pk = sm.peakInvested || 0; rows.push({ sid: sv.id, name: shortName(sv).split(' → ')[0], n: sm.closed, win: sm.winRate, ret: sm.retOnPeak, mdd: pk > 0 && sm.mdd != null ? sm.mdd / pk : null, tm: fdTomorrow(d, cfg, r, S) }); }
      if (++k % 4 === 0) { if (onProg) onProg(k, list.length); await new Promise((res) => setTimeout(res, 0)); }
    }
    return { rows, asOf: d.d[d.d.length - 1] };
  }
  const fdTomorrow = (d, cfg, r, S) => {
    let tm = null; const last = d.c.length - 1;
    try { const stt = SM.entryStatusAt(d, cfg, last, S.settings); if (stt && !stt.sellAll && !stt.rest && (stt.rules || []).some((sr) => !sr.why.length && !(sr.trig && stt.filled) && sr.qty > 0)) tm = 'B'; } catch (e) { /* 매수 신호 없음 */ }
    try { const lots = (r.openLots || []).map((l) => ({ date: l.date, qty: l.qty, price: l.price, partDone: l.partDone })), sg2 = lots.length ? SM.exitSignalsAt(d, cfg, lots, last) : null; if (sg2 && sg2.signals.length) tm = 'S'; } catch (e) { /* 매도 신호 없음 */ }
    return tm;
  };
  const fitCode = (st) => (st && st.market === 'KR' ? String(st.code || '').trim().toUpperCase() : '');
  function fitBody(st) {
    const code = fitCode(st), c = fit.cache[code];
    if (!/^[0-9A-Z]{6}$/.test(code)) return '<p class="muted">국내 종목(종목코드 6자리)만 계산합니다.</p>';
    if (!c) return `<button type="button" class="btn primary" data-act="fitRun">전략별 성적 계산</button>`;
    if (c.busy) return `<div class="fitprog"><i style="width:${c.total ? Math.round((c.prog / c.total) * 100) : 5}%"></i></div><p class="muted">전략 ${c.prog || 0}/${c.total || '…'}개 계산 중…</p>`;
    if (c.err) return `<p class="hint warn keep">${esc(c.err)}</p>`;
    const sel = new Set(selOf(st)), linked = new Set((st.strats || []).filter((q) => q.cfg).map((q) => q.id || ''));
    const key = fit.sort, val = (r) => { if (r.n < 1) return -1e9; if (key === 'oos') { const o = bookOf(r.sid); return o ? (/\[시험\]/.test(r.name) ? 5e5 : 1e6) + o[0] - ((A.rankOf(r.sid) || {}).n || 0) / 1000 : /* [시험] 전략은 순위가 있는 전략 뒤 */ (r.ret == null ? -1e8 : r.ret); } return key === 'win' ? (r.win == null ? -1e9 : r.win) : key === 'n' ? r.n : (r.ret == null ? -1e9 : r.ret); };
    const rows = c.rows.slice().sort((x, y) => val(y) - val(x)), shown = fit.more ? rows : rows.slice(0, 8);
    const sb = (k, t) => `<button type="button" class="chip ${key === k ? 'on' : 'off'}" data-act="fitSort" data-v="${k}">${t}</button>`;
    return `<div class="chips fdsort">${sb('oos', '검증 순')}${sb('ret', '이 종목 수익 순')}${sb('win', '승률 순')}${sb('n', '거래 많은 순')}</div>
      <div class="fdlist">${shown.map((r) => { const on = sel.has(r.sid), col = on ? STRAT_COLS[[...sel].indexOf(r.sid)] : ''; return `<div class="fdrow ${r.n < 1 ? 'dim' : ''} ${on ? 'on' : ''}" data-act="fitPrev" data-sid="${esc(r.sid)}" ${col ? `style="--sc:${col}"` : ''} title="누르면 차트에 겹쳐 봄(다시 누르면 끔)">
        <div class="fdn">${on ? '<i class="scdot"></i>' : ''}${A.rankMark(r.sid)}<b>${esc(r.name)}</b>${linked.has(r.sid) ? ' <span class="chip neu">연결됨</span>' : ''}${r.n > 0 && r.n < 10 ? ' <span class="chip warnc" title="거래가 10번 미만이라 우연일 수 있습니다">표본 적음</span>' : ''}${(() => { const o = bookOf(r.sid); return o ? ` <span class="chip neu fdoos" title="계좌 하나로 굴린 과거 시험: 연 ${o[0]}% · 최대 낙폭 ${o[1]}% · 2022년까지 연 ${o[2]}% · 2023년부터 연 ${o[3]}%">계좌 연 ${o[0]}%</span>` : ''; })()}${r.tm ? ` <b class="chip ${r.tm === 'S' ? 'tmS' : 'tmB'}">내일 ${r.tm === 'S' ? '매도' : '매수'}</b>` : ''}</div>
        <div class="fds">${r.n ? `거래 <b>${r.n}</b> · 승률 <b>${fdPct(r.win)}</b> · 수익 <b class="${r.ret != null ? (r.ret >= 0 ? 'rise' : 'fall') : ''}">${fdSp(r.ret)}</b>${r.mdd != null ? ` · 낙폭 ${fdPct(r.mdd)}` : ''}` : '<span class="muted">이 종목에서는 거래 없음</span>'}${!linked.has(r.sid) ? ` <button type="button" class="btn sm" data-act="fitLink" data-sid="${esc(r.sid)}">${st.temp ? '＋ 관심(연결)' : '연결'}</button>` : ''}</div></div>`; }).join('')}</div>
      ${rows.length > 8 ? `<div class="btns"><button type="button" class="btn sm" data-act="fitMore">${fit.more ? '접기' : `전체 ${rows.length}개 보기`}</button></div>` : ''}
      <p class="hint">${esc(c.asOf || '')} 종가까지 · 수익은 전략별 최대 투입금 대비 이 종목 전체 기간 손익(계좌 수익률 아님), 낙폭은 최대 하락폭. 기본 정렬은 <b>검증 순</b>(약 350종목을 계좌 하나로 굴린 과거 성적, ‘계좌 연 N%’ 표시)이고 [시험] 전략은 순위가 있는 전략 뒤에, 검증 기록이 없는 내 전략은 그 뒤에 이 종목 수익 순으로 옵니다. 한 종목에서 1등인 전략은 과거에만 맞았을 수 있으니 거래 수(10번 미만 ‘표본 적음’)를 함께 보세요. 줄을 누르면 위 차트에 그 전략의 B·S가 겹쳐집니다(최대 4개).</p>`;
  }
  A.fitHtml = (st) => `<section class="card fitcard" data-fit="${esc(st.id)}" data-tone="violet"><h2>이 종목에 맞는 전략 <small class="muted">저장된 전략을 이 종목에 돌린 결과</small></h2><div class="fitbody">${fitBody(st)}</div></section>`;
  const paintFit = (st) => { const el = document.querySelector(`[data-fit="${st.id}"] .fitbody`); if (el) el.innerHTML = fitBody(st); };
  A.fillFit = async (st, force) => {
    const code = fitCode(st); if (!/^[0-9A-Z]{6}$/.test(code)) return; const c0 = fit.cache[code];
    if (c0 && (c0.busy || (!force && !c0.err))) { paintFit(st); return; }
    const c = (fit.cache[code] = { busy: true, prog: 0, total: 0 }); paintFit(st);
    try { const r = await fitRun(code, (k, n) => { c.prog = k; c.total = n; paintFit(st); }); Object.assign(c, r, { busy: false }); } catch (e) { Object.assign(c, { busy: false, err: e.message || '계산하지 못했습니다' }); }
    const cur = A.curStock && A.curStock(); if (cur) paintFit(cur);
  };
  Object.assign(A.handlers, {
    fdPick: (el) => { const b = document.getElementById('fdSug'); if (b) b.hidden = true; fd.sugs = []; A.openCode(el.dataset.code, el.dataset.name); },
    fitRun: () => { const st = A.curStock && A.curStock(); if (st) A.fillFit(st, true); },
    fitSort: (el) => { fit.sort = el.dataset.v; const st = A.curStock && A.curStock(); if (st) paintFit(st); },
    fitMore: () => { fit.more = !fit.more; const st = A.curStock && A.curStock(); if (st) paintFit(st); },
    fitPrev: (el) => { // 줄 = 차트에 겹쳐 보기 토글(연결된 전략이면 칩 선택만, 아니면 미리보기로 추가)
      const st = A.curStock && A.curStock(), sid = el.dataset.sid; if (!st || !sid) return;
      const linked = (st.strats || []).some((q) => q.cfg && q.id === sid); let sel = selOf(st);
      if (sel.includes(sid)) { sel = sel.filter((x) => x !== sid); if (!linked) A.ui.chartPrev[st.id] = (A.ui.chartPrev[st.id] || []).filter((x) => x !== sid); }
      else { if (!linked) { A.ui.chartPrev = A.ui.chartPrev || {}; A.ui.chartPrev[st.id] = [...new Set([...(A.ui.chartPrev[st.id] || []), sid])]; } sel.push(sid); if (sel.length > 4) { const out = sel.shift(); if (!(st.strats || []).some((q) => q.id === out)) A.ui.chartPrev[st.id] = (A.ui.chartPrev[st.id] || []).filter((x) => x !== out); } }
      A.ui.chartStrat[st.id] = sel; A.fillChartStrat(st); paintFit(st);
      const cc = document.getElementById('chartCard'); if (cc && !sel.includes(sid) === false) { const r = cc.getBoundingClientRect(); if (r.top < 0 || r.top > window.innerHeight * 0.6) cc.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    },
    fitLink: (el) => { const st = A.curStock && A.curStock(), sv = strategies().find((x) => x.id === el.dataset.sid); if (!st || !sv) return;
      if (st.temp) return A.handlers.tempWatch({ dataset: { sid: sv.id } });
      A.attachSavedStrategy(st, sv); if (A.ui.chartPrev && A.ui.chartPrev[st.id]) A.ui.chartPrev[st.id] = A.ui.chartPrev[st.id].filter((x) => x !== sv.id); A.save(); toast(`${st.name}에 ‘${shortName(sv).split(' → ')[0]}’ 전략을 연결했습니다`); A.render(); },
    tempWatch: (el) => { // 임시 종목을 관심에 넣기(미리 본 전략들도 함께 연결)
      const st = A.curStock && A.curStock(); if (!st || !st.temp) return; const S = A.getState(), extra = el && el.dataset && el.dataset.sid ? [el.dataset.sid] : [];
      const sids = [...new Set([...(A.ui.chartPrev[st.id] || []), ...extra])]; const nw = SM.newStock({ name: st.name, code: st.code, market: 'KR', watch: true }); nw.price = st.price || null;
      for (const sid of sids) { const sv = strategies().find((x) => x.id === sid); if (sv && sv.cfg) A.attachSavedStrategy(nw, sv); }
      S.stocks.push(nw); A.ui.chartStrat[nw.id] = selOf(st).filter((x) => sids.includes(x)).concat(extra).slice(0, 4); A.ui.temp = null; A.ui.stockTab = 'watch'; A.ui.stockId = nw.id; A.ui.dTab = 'chart'; A.save(); A.render();
      toast(`${nw.name}을(를) 관심 종목에 넣었습니다${sids.length ? ` (전략 ${sids.length}개 연결)` : ''}`);
    },
    tempBuy: () => { const st = A.curStock && A.curStock(); if (!st || !st.temp) return; const sids = selOf(st), bh = A.buyHint(st.code); A.handlers.rowBuy({ dataset: { code: st.code, name: st.name, sid: sids[0] || '', sids: sids.join(','), qty: bh ? bh.qty : '', px: st.price || '' } }); },
  });
  document.addEventListener('input', (e) => { if (e.target && e.target.id === 'fdQ') fdSearch(e.target.value); });
  document.addEventListener('keydown', (e) => { if (e.target && e.target.id === 'fdQ' && e.key === 'Enter' && fd.sugs.length) { e.preventDefault(); A.openCode(fd.sugs[0].code, fd.sugs[0].name); } });

  /* ---------- 날짜별 신호: 고른 날짜에 자동 수집 종목 × 저장된 전략의 매수·매도 신호 ---------- */
  const sg = (bt.sg = { date: '', strat: '*', busy: false, res: null, mode: 'state', fwd: {} }); // mode: 'state' 실제 매수 가능 여부(보유 상태 반영) · 'cond' 조건 맞는 종목 찾기
  function sgView() {
    const all = strategies(), folders = [...new Set(all.map((x) => x.folder || ''))], r = sg.res, st = sg.mode === 'state';
    const fillTxt = (b) => (b.trig && b.fill !== 'close' ? '당일 돌파가' : b.fill === 'close' ? '당일 종가' : (b.nextDate ? `${b.nextDate} 시가` : '다음 거래일 시가'));
    let h = `<section class="card"><h2>날짜별 신호</h2>
      <div class="chips" role="group" aria-label="검색 방식"><button type="button" class="chip ${st ? 'on' : ''}" data-act="sgMode" data-v="state">실제 매수 가능 여부</button><button type="button" class="chip ${st ? '' : 'on'}" data-act="sgMode" data-v="cond">조건 맞는 종목 찾기</button></div>
      <p class="hint">${st
        ? '고른 날짜까지 전략을 돌려 <b>보유 순번과 한도(최대 매수 횟수·투입금·간격·청산 후 쉬는 날)를 반영</b>해서, 신호가 난 종목이 <b>실제로 살 수 있는지</b> 알려 줍니다. 한도에 막힌 신호는 이유와 함께 따로 모읍니다. 전략마다 시뮬레이션을 돌리므로 몇 초 걸립니다.'
        : '고른 날짜에 자동 수집 종목마다 저장된 전략의 <b>매수 조건이 참인지</b>만 빠르게 찾습니다. 이미 보유 중인지·한도에 걸리는지는 보지 않아서, 시뮬레이션에서는 사지 못하는 신호도 나올 수 있습니다(분할매수·물타기 같은 보유 상태 조건은 제외).'} 과거 날짜도 되고, 비워 두면 수집된 가장 최근 날짜입니다. 신호는 종가 기준이고 체결은 전략 설정(기본: 다음 거래일 시가)을 따릅니다. 내가 전략을 연결한 보유 종목의 <b>매도 신호</b>도 함께 보여 줍니다.</p>
      <div class="sgform"><label class="sg"><span>날짜 (비우면 최신)</span><input type="date" class="inp" data-change="sgDate" value="${esc(sg.date)}"></label>
      <label class="sg"><span>전략</span><select class="inp" data-change="sgStrat"><option value="*" ${sg.strat === '*' ? 'selected' : ''}>저장된 모든 전략 (${all.length})</option>${folders.map((f) => `<optgroup label="${esc(f || '폴더 없음')}">${all.filter((x) => (x.folder || '') === f).map((x) => `<option value="${esc(x.id)}" ${sg.strat === x.id ? 'selected' : ''}>${esc(x.name.replace(/ : .*$/, ''))}</option>`).join('')}</optgroup>`).join('')}</select></label>
      <button class="btn primary sgbtn" data-act="sgRun" ${sg.busy ? 'disabled' : ''}>${sg.busy ? '검색 중…' : '신호 검색'}</button></div></section>`;
    if (!r) return h;
    const byStock = (rows) => { const m = new Map(); rows.forEach((b) => { if (!m.has(b.code)) m.set(b.code, []); m.get(b.code).push(b); }); return [...m.entries()].sort((a, b) => b[1].length - a[1].length); };
    const fwdRow = (b) => { const key = b.code + '|' + b.sid, on = !!sg.fwd[key]; return `<div class="sfwd"><button type="button" class="btn sm ${on ? 'on' : ''}" data-act="sgFwd" data-sid="${esc(b.sid)}" data-key="${esc(key)}" aria-expanded="${on}">📊 내일 시나리오·과거 통계 ${on ? '접기' : '보기'}</button></div>${on ? `<div class="sfwdblk">${fwdBlock(b.sid, r.date)}</div>` : ''}`; };
    const open = (b, inner, withFwd) => `<div class="sitem clk" data-act="sgOpenSim" data-code="${esc(b.code)}" data-sid="${esc(b.sid)}" title="이 전략으로 시뮬레이션을 돌려 차트 보기">${inner}</div>${withFwd ? fwdRow(b) : ''}`;
    const qtyChip = (b) => `<span class="chip neu">${fmtNum(b.qtyShown, 0)}주${b.amt ? ` · ${fmtNum(b.qtyShown * b.close, 0)}원` : ''}</span>`;
    if (r.mode === 'state') {
      const okR = r.buys.filter((b) => b.state !== 'blocked'), blk = r.buys.filter((b) => b.state === 'blocked'), stT = (b) => (b.state === 'filled' ? '<span class="chip hit">당일 돌파가 체결</span>' : b.held > 0 ? `<span class="chip warnc">추가 매수 · 보유 ${b.held}순번</span>` : '<span class="chip up">신규 매수</span>');
      h += `<section class="card"><h3>${esc(r.date)} 실제로 살 수 있는 신호</h3><div class="row gap wrap sumline"><span class="chip hit">${new Set(okR.map((b) => b.code)).size}종목 · ${okR.length}건</span><span class="chip off">막힌 신호 ${blk.length}건</span>${r.missing ? `<span class="chip off">데이터 없는 종목 ${r.missing}</span>` : ''}</div>`;
      h += okR.length ? byStock(okR).map(([code, list]) => `<details class="box" open><summary><b>${esc(list[0].name)}</b> <small class="muted">${esc(code)} · 종가 ${fmtNum(list[0].close, 0)} · 전략 ${new Set(list.map((x) => x.sid)).size}개</small></summary>
        <div class="slist">${list.map((b) => open(b, `<div class="s1"><b>${esc(b.sname)}</b><span class="go">차트 ›</span></div><div class="s2"><span class="chip off">규칙 ${b.rule + 1}</span>${qtyChip(b)}${stT(b)}<span class="chip off">${esc(fillTxt(b))}</span></div><div class="s3">${esc(b.why)}</div>`, true)).join('')}</div></details>`).join('') : '<p class="muted">이 날짜에 실제로 살 수 있는 신호가 없습니다.</p>';
      if (blk.length) h += `<details class="box"><summary><b>신호는 났지만 지금은 못 사는 경우</b> <small class="muted">${blk.length}건</small></summary><div class="slist">${blk.map((b) => open(b, `<div class="s1"><b>${esc(b.name)}</b> <small class="muted">${esc(b.sname)}</small><span class="go">차트 ›</span></div><div class="s2"><span class="chip down">${esc(b.blocked.join(' · '))}</span><span class="chip off">보유 ${b.held}순번</span></div>`)).join('')}</div></details>`;
    } else {
      h += `<section class="card"><h3>${esc(r.date)} 조건이 맞는 종목</h3><div class="row gap wrap sumline"><span class="chip hit">${r.buys.length}건</span>${r.missing ? `<span class="chip off">데이터 없는 종목 ${r.missing}</span>` : ''}</div>`;
      if (!r.buys.length) h += '<p class="muted">이 날짜에 매수 조건이 참인 종목·전략이 없습니다.</p>';
      else h += byStock(r.buys).map(([code, list]) => `<details class="box" open><summary><b>${esc(list[0].name)}</b> <small class="muted">${esc(code)} · 종가 ${fmtNum(list[0].close, 0)} · 전략 ${new Set(list.map((x) => x.sid)).size}개</small></summary>
        <div class="slist">${list.map((b) => open(b, `<div class="s1"><b>${esc(b.sname)}</b><span class="go">차트 ›</span></div><div class="s2"><span class="chip off">규칙 ${b.rule + 1}</span>${qtyChip(b)}<span class="chip off">${esc(fillTxt(b))}</span>${b.dyn ? '<span class="chip off">보유 상태 조건 제외</span>' : ''}</div><div class="s3">${esc(b.why)}</div>`, true)).join('')}</div></details>`).join('');
    }
    h += `</section><section class="card"><h3>${esc(r.date)} 보유 종목 매도 신호 <small class="muted">${r.sells.length}건</small></h3>`;
    h += r.sells.length ? `<ul class="evlist">${r.sells.map((x) => `<li><b>${esc(x.name)}</b> · ${esc(x.sname)} — ${esc(x.text)}</li>`).join('')}</ul>` : '<p class="muted">전략을 연결한 보유 종목 중 이 날짜에 매도 신호가 있는 것이 없습니다. (종목 화면 › 적용 전략에서 전략을 연결하면 여기에 나옵니다.)</p>';
    return h + '</section>';
  }
  // 고른 날짜(비우면 최신)의 매수·매도 신호를 모아 돌려줌. 날짜별 신호 탭과 홈의 “오늘 할 일”이 같이 씀
  // 최근 20거래일 평균 거래대금(원). 거래량이 없으면 null — 후보의 매수 금액이 하루 거래대금의 몇 %인지 경고하는 데 씀
  const avgValueOf = (d) => { if (!d || !d.v) return null; const n = d.c.length; let t = 0, k = 0; for (let i = Math.max(0, n - 20); i < n; i++) { if (d.v[i] != null) { t += d.c[i] * d.v[i]; k++; } } return k ? Math.round(t / k) : null; };
  /* ---------- 설정 › 전략: 전략 설정 화면(옛 시뮬레이션)으로 가는 입구 + 전략 목록 정리(숨김) ---------- */
  const SIM_ENTRIES = [['bt', 'lab', '전략 편집 · 백테스트', '조건을 바꿔 과거 성과를 보고 전략으로 저장'], ['follow', 'stocks', '따라하기', '전략대로 했다면 지금 무엇을 들고 있을지'], ['score', 'check', '신호 성적표', '저장된 신호를 시간이 지난 뒤 채점'], ['sig', 'calendar', '날짜별 신호', '특정 날짜에 어떤 신호가 났는지']];
  const recommendHide = () => { // 추천: 비용에 약한 전략(주의 폴더) + 새 데이터에서 과거보다 승률이 10%p 넘게 낮은 전략(30건 이상)
    const out = new Set(), r = sc.res; for (const sv of strategies()) { if (sv.folder === SM.CAUTION_FOLDER) out.add(sv.id); const id = String(sv.id).replace(/^seed-/, ''), x = r && r.strategies && r.strategies[id] && r.strategies[id].h10, base = (SM.EX_FWD || {})[id]; if (!SM.CORE_IDS.includes(id) && x && x.n >= 30 && base && base.h10 && x.win < base.h10[1] - 0.1) out.add(sv.id); }
    return out;
  };
  A.stratSettingsHtml = () => {
    seedStrategies();
    const list = strategies(), used = usedStratIds(), hid = hiddenSet(), nHid = list.filter(isHidden).length;
    const groups = {}; for (const sv of list) (groups[sv.folder || '폴더 없음'] = groups[sv.folder || '폴더 없음'] || []).push(sv);
    const dupNm = (sv) => { const k = SM.DUP_OF[String(sv.id).replace(/^seed-/, '')], q = k && list.find((x) => x.id === 'seed-' + k); return q ? shortName(q).split(' → ')[0] : ''; };
    const row = (sv) => { const lock = used.has(sv.id), off = hid.has(sv.id) && !lock; return `<label class="hrow2 ${off ? 'off' : ''}"><span class="hn">${esc(shortName(sv))}${lock ? ' <span class="chip neu" title="보유·관심 종목이나 매수 기록에 쓰여 숨길 수 없습니다">내 기록에 사용</span>' : ''}${dupNm(sv) ? `<small class="muted dupnm">‘${esc(dupNm(sv))}’와 거의 같이 움직임</small>` : SM.LOW_IDS.includes(String(sv.id).replace(/^seed-/, '')) ? '<small class="muted dupnm">과거 9년 성적이 시장 평균보다 못함</small>' : SM.CAUTION_IDS.includes(String(sv.id).replace(/^seed-/, '')) ? '<small class="muted dupnm">자주 사고팔아 수수료·체결 차이에 약함</small>' : ''}</span><input type="checkbox" class="sw" data-change="stratShow" data-id="${esc(sv.id)}" ${off ? '' : 'checked'} ${lock ? 'disabled' : ''} aria-label="${esc(shortName(sv))} 보이기"></label>`; };
    return `<section class="card simgo nofold"><h2>전략 설정</h2><div class="simgrid">${SIM_ENTRIES.map(([v, icn, t, d]) => `<button type="button" class="simbtn" data-act="openSim" data-v="${v}"><i>${ic(icn) || ''}</i><b>${t}</b><small>${d}</small></button>`).join('')}</div></section>
      <section class="card" id="stratHide"><div class="row between wrap"><h2>전략 목록 정리 <small class="muted">보이는 ${list.length - nHid} · 숨김 ${nHid}</small></h2><span class="row gap"><button type="button" class="btn sm primary" data-act="stratHideRec">추천대로 숨기기</button><button type="button" class="btn sm" data-act="stratShowAll" ${nHid ? '' : 'disabled'}>모두 보이기</button></span></div>
      <p class="hint">숨긴 전략은 지워지지 않고 ‘오늘 할 일’·추천 후보·‘이 종목에 맞는 전략’·전략 고르기 목록에서만 빠집니다. <b>거의 같이 움직이는 전략 9개</b>는 성적이 나은 쪽만 남기고, <b>과거 성적이 시장 평균보다 못한 전략 ${SM.LOW_IDS.length}개</b>, <b>비용에 약한 전략 ${SM.CAUTION_IDS.length}개</b>와 함께 처음부터 숨겨 두었습니다(스위치로 다시 켤 수 있음). ‘추천대로 숨기기’는 여기에 더해, 새 데이터 채점에서 과거보다 승률이 10%p 넘게 떨어진 전략(30건 이상)입니다. 내 기록에 쓰인 전략은 숨길 수 없습니다.</p>
      ${Object.keys(groups).map((g) => `<details class="hgrp2" ${Object.keys(groups).length <= 2 ? 'open' : ''}><summary><b>${esc(g)}</b> <small class="muted">${groups[g].filter((x) => !isHidden(x)).length}/${groups[g].length}</small></summary><div class="hlist2">${groups[g].map(row).join('')}</div></details>`).join('')}</section>`;
  };
  const setHidden = (ids) => { const S = A.getState(), used = usedStratIds(); const on = new Set(ids); S.settings.hiddenStrats = [...on].filter((x) => !used.has(x)); S.settings.showStrats = SM.AUTO_HIDE.map((x) => 'seed-' + x).filter((x) => !on.has(x) && !used.has(x)); A.save(); todo.at = 0; cAll.at = 0; fit.cache = {}; };
  Object.assign(A.handlers, {
    openSim: (el) => { bt.simTab = el.dataset.v || 'bt'; A.ui.view = 'backtest'; A.render(); window.scrollTo(0, 0); },
    stratHideRec: async () => { if (!sc.res && !sc.loaded) { try { sc.res = await SM.data.scorecard(false); } catch (e) { sc.res = null; } sc.loaded = true; } const rec = recommendHide(); setHidden([...hiddenSet(), ...rec]); A.render(); toast(`추천대로 ${[...rec].filter((x) => !usedStratIds().has(x)).length}개를 숨겼습니다(지우지 않음)`); },
    stratShowAll: () => { setHidden([]); A.render(); toast('모든 전략을 보이게 했습니다'); },
  });
  Object.assign(A.changeHandlers, { stratShow: (el) => { const h = hiddenSet(); if (el.checked) h.delete(el.dataset.id); else h.add(el.dataset.id); setHidden([...h]); const r = el.closest('.hrow2'); if (r) r.classList.toggle('off', !el.checked); const t = document.querySelector('#stratHide h2 small'); if (t) { const l = strategies(), n = l.filter(isHidden).length; t.textContent = `보이는 ${l.length - n} · 숨김 ${n}`; } } });
  A.planData = async (dateIn, stratId, opt) => {
    seedStrategies(); // 시뮬레이션 화면을 열어 본 적이 없어도 기본 제공 전략이 있도록(처음 쓰는 사람의 오늘 할 일)
    await A.btRepoInit(); const list = repo.list || [], all = strategies().filter((x) => (!stratId || stratId === '*' || x.id === stratId) && !(opt && opt.skipCaution && (x.folder === SM.CAUTION_FOLDER || isHidden(x)))).map((x) => (opt && opt.qty > 0 && x.cfg ? Object.assign({}, x, { cfg: SM.withBuyAmount(x.cfg, opt.qty) }) : x)), stocks = A.getState().stocks;
    const data = {}; for (const w of list) { const c = await A.btRepoLoad(w.code); if (c && c.data) data[w.code] = c.data; }
    const date = dateIn || Object.values(data).map((d) => d.d[d.d.length - 1]).sort().pop() || '';
    const res = { date, buys: [], sells: [], missing: 0, stocks: list.length, mode: opt && opt.state ? 'state' : 'cond' };
    for (const w of list) {
      const d = data[w.code]; if (!d) continue;
      let idx = -1; for (let j = d.d.length - 1; j >= 0; j--) if (d.d[j] <= date) { idx = j; break; }
      if (idx < 0 || d.d[idx] !== date) { res.missing++; continue; }
      if (opt && opt.state) await new Promise((r2) => setTimeout(r2, 0)); // 계산이 길어도 화면이 멈추지 않게 종목마다 한 박자 양보
      const nextDate = idx + 1 < d.d.length ? d.d[idx + 1] : '';
      for (const sv of all) {
        if (!sv.cfg || (sv.cfg.market || 'KR') !== 'KR') continue;
        const px = d.c[idx], sname = sv.name.replace(/ : .*$/, '').replace(/^예시 · /, ''), stat = SM.entrySignalsAt(d, sv.cfg, idx);
        const dynEntry = [].concat(SM.exprLeaves(SM.exprOf(sv.cfg.entries)), ...(sv.cfg.rules || []).map((q) => SM.exprLeaves(SM.exprOf(q)))).some((c) => SM.COND_DEFS[c.type] && SM.COND_DEFS[c.type].dyn);
        if (!(opt && opt.state)) { // 조건만 확인
          for (const e of stat) { const amt = sv.cfg.qtyMode === 'amount' ? e.qty : 0; res.buys.push({ code: w.code, name: w.name, close: px, sid: sv.id, sname, rule: e.rule, qtyShown: amt ? Math.floor(amt / px) : e.qty, amt, trig: e.trig, fill: sv.cfg.fill, dyn: e.dynSkipped, why: e.why.map((c) => plainTxt(condSummary(c))).join(' 그리고 ') }); }
          continue;
        }
        if (!stat.length && !dynEntry) continue;
        const stt = SM.entryStatusAt(d, sv.cfg, idx, A.getState().settings); if (!stt) continue;
        for (const sr of stt.rules) { // 시뮬레이션이 마지막 봉에서 참으로 본 규칙(분할매수 조건 포함)만
          const e = stat.find((x) => x.rule === sr.k), blocked = sr.why.slice(); if (stt.sellAll) blocked.push('같은 날 전량 매도 신호'); if (stt.rest) blocked.push('청산 후 쉬는 날');
          res.buys.push({ code: w.code, name: w.name, av: avgValueOf(d), close: px, sid: sv.id, sname, rule: sr.k, qtyShown: sr.qty, amt: sv.cfg.qtyMode === 'amount' ? sr.qty * px : 0, trig: sr.trig, fill: sv.cfg.fill, nextDate, held: stt.held, blocked, state: blocked.length ? 'blocked' : (sr.trig && stt.filled ? 'filled' : 'ok'), why: e ? e.why.map((c) => plainTxt(condSummary(c))).join(' 그리고 ') : '분할매수(보유 상태) 조건' });
        }
      }
      const own = stocks.find((x) => String(x.code || '').trim() === w.code && (x.strats || []).length);
      if (own) for (const q of own.strats) {
        if (!q.cfg) continue; const lots = A.stratLotsAll(own, q); if (!lots.length) continue;
        const r = SM.exitSignalsAt(d, q.cfg, lots, idx); if (!r || !r.signals.length) continue;
        const qty = SM.sellQtyOf(r, lots).qty;
        res.sells.push({ id: own.id, sid: q.id || '', loose: lots.some((l) => l.untagged) && (own.strats || []).length > 1, name: own.name, sname: q.name, text: [...new Set(r.signals.map((x) => x.why + ': ' + x.text))].join(' · '), qty, close: r.close, avg: r.avg });
      }
    }
    return res;
  };
  async function sgRun() {
    sg.busy = true; A.render();
    try { sg.res = await A.planData(sg.date, sg.strat, { state: sg.mode === 'state' }); sg.fwd = {}; } catch (e) { toast('신호 검색에 실패했습니다: ' + e.message, true); }
    sg.busy = false; A.render();
  }
  Object.assign(A.changeHandlers, { sgDate: (el) => { sg.date = el.value; sg.res = null; A.render(); }, sgStrat: (el) => { sg.strat = el.value; sg.res = null; A.render(); } });
  A.handlers.sgRun = sgRun;
  // 신호 행을 누르면: 전략 백테스트 탭 → 그 자동 수집 종목 선택 → 그 전략 불러와 시뮬 실행 → 차트로 이동
  A.handlers.sgOpenSim = async (el) => {
    const code = el.dataset.code, sv = strategies().find((x) => x.id === el.dataset.sid);
    if (!sv || !sv.cfg) return toast('저장된 전략을 찾을 수 없습니다', true);
    if (!(repo.list || []).some((w) => w.code === code)) { try { await A.btRepoInit(); await A.btRepoLoad(code); } catch (e) { /* 아래에서 안내 */ } } // 넓은 종목은 먼저 불러와야 데이터 목록에 보임
    { const sids = String(el.dataset.sids || '').split(',').filter((x) => strategies().some((q) => q.id === x)); bt.multi = sids.length > 1 ? { code, cand: [sv.id].concat(sids.filter((x) => x !== sv.id)).slice(0, 4), on: [sv.id].concat(sids.filter((x) => x !== sv.id)).slice(0, 4) } : null; } // 후보 전략이 여럿이면 시뮬레이션 차트에서 체크해 겹쳐 봄
    A.ui.view = 'backtest'; bt.simTab = 'bt'; bt.datasetId = repoId(code); bt.cfg = Object.assign(clone(sv.cfg), { from: el.dataset.from || '', to: '' }); /* 따라하기에서 열면 시작일부터 */ bt.strategyId = sv.id; bt.result = null; bt.val = null; bt.cmp = null; bt.condOpen = ''; bt.wrap = null;
    A.render(); window.scrollTo(0, 0);
    try { await A.btRepoLoad(code); } catch (e) { /* 아래에서 데이터 없음으로 안내 */ }
    A.render(); await A.handlers.btRun();
  };
  A.chartTipAction = (a) => { /* 차트 말풍선의 ‘기록’ 버튼: 홈 후보 줄의 버튼과 같은 확인 창(수량·가격 미리 채움)을 엽니다. 바로 기록되지는 않습니다 */
    const cur = A.ui.view === 'stocks' && A.curStock ? A.curStock() : null, code = cur ? String(cur.code || '').trim() : String(bt.datasetId || '').replace(/^repo:/, ''), ds = cur ? null : allDS()[bt.datasetId], name = cur ? cur.name : String((ds && ds.name) || code).replace(/ · .*$/, '');
    if (!a || !code) return;
    if (a.k === 'buy') A.handlers.rowBuy({ dataset: { code, name, sid: a.sid, sids: a.sid, qty: a.qty, px: a.px } });
    else if (a.k === 'sell' && cur) A.handlers.rowSell({ dataset: { id: cur.id, qty: a.qty, sid: a.sid } });
  };
  { const simOpen = A.handlers.sgOpenSim; A.handlers.sgOpenSimBt = simOpen; // 전략 설정(시뮬레이션) 화면 안에서는 예전처럼, 그 밖(추천·검색·순위)에서는 종목 상세의 전략 차트로
    A.handlers.sgOpenSim = (el) => { if (A.ui.view === 'backtest') return simOpen(el); const sids = String(el.dataset.sids || '').split(',').filter(Boolean); if (el.dataset.sid && !sids.includes(el.dataset.sid)) sids.unshift(el.dataset.sid); return A.openCode(el.dataset.code, el.dataset.name || '', { sids }); }; }
  A.handlers.sgFwd = async (el) => {
    const sid = el.dataset.sid, key = el.dataset.key, sv = strategies().find((x) => x.id === sid); if (!sv || !sg.res) return;
    sg.fwd[key] = !sg.fwd[key]; A.render(); if (!sg.fwd[key]) return;
    const date = sg.res.date; try { await A.forwardStats(sv, date); } catch (e) { /* 통계 없이 표시 */ }
    if (sg.res && sg.res.date === date && sg.fwd[key]) A.render();
  };
  A.handlers.sgMode = (el) => { sg.mode = el.dataset.v === 'cond' ? 'cond' : 'state'; sg.res = null; A.render(); };

  // 가상 매매 vs 백테스트 비교
  Object.assign(A.handlers, {
    btStratOpen: () => { bt.pickMode = ''; A.openModal(sheetHtml(), () => A.closeModal(), true); },
    btShowHidden: () => { bt.showHidden = !bt.showHidden; sheetRefresh(); },
    btStratChoose: (el) => { A.closeModal(); if (bt.pickMode === 'cand') { bt.pickMode = ''; const S = A.getState(); S.settings.candSid = el.dataset.id; A.save(); A.fillCand(true); return; } C.btStratPick({ value: el.dataset.id }); },
    btSortSet: (el) => { bt.stratSort = el.dataset.v; sheetRefresh(); },
    btSheetFolder: (el) => { bt.folder = el.dataset.v; sheetRefresh(); A.render(); },
    simTab: (el) => { bt.simTab = el.dataset.v; A.render(); window.scrollTo(0, 0); },
    btStockRepo: async () => {
      const st = A.getState().stocks.find((x) => x.id === bt.stockId);
      const code = st ? String(st.code || '').trim() : '';
      const wl = await SM.data.watchlist(true);
      if (!/^[0-9A-Z]{6}$/.test(code) || !wl.some((w) => w.code === code)) return toast('이 종목은 자동 수집 대상이 아닙니다. 설정 > 자동 수집에서 대상에 추가하거나 파일로 불러오세요.', true);
      A.btLoadRepo(code);
    },
    btStockFile: () => { bt.imp.stockId = bt.stockId; const inp = document.querySelector('input[data-change=btFiles]'); if (inp) inp.click(); },
    paperCompare: async (el) => {
      const st = A.getState().stocks.find((x) => x.id === el.dataset.id);
      const stt = A.getState();
      const stats = SM.paperStats(st, stt.settings);
      if (stats.empty) return toast('가상 매매 기록이 없습니다', true);
      try { await A.btRepoEnsureFor(st); } catch (e) { /* 무시 */ }
      const ds = allDS();
      const cand = Object.entries(ds).filter(([, x]) => x.data).sort((a, b) => ((b[1].stockId === st.id) - (a[1].stockId === st.id)) || ((b[1].added || 0) - (a[1].added || 0)));
      if (!cand.length) return toast('비교하려면 먼저 시뮬레이션에서 이 종목의 가격 데이터를 불러오세요.', true);
      if (!stt.strategies.length) return toast('비교하려면 먼저 시뮬레이션에서 전략을 만들어 이름을 붙여 저장하세요.', true);
      A.openModal(`<h3>가상 매매 vs 백테스트 · ${esc(st.name)}</h3>
        <label>가격 데이터<select name="ds">${cand.map(([id, d]) => `<option value="${id}">${esc(dsLabel(id, d))} (${d.data.d[0]} ~ ${d.data.d[d.data.d.length - 1]})</option>`).join('')}</select></label>
        <label>전략<select name="strat">${stt.strategies.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>
        <p class="hint">비교 기간은 첫 가상 매매일(${stats.firstDate})부터 가격 데이터의 마지막 날까지입니다.</p>
        <div id="cmpOut"></div>
        <div class="btns"><button class="btn primary" type="submit">비교 실행</button><button class="btn" type="button" data-act="closeModal">닫기</button></div>`, (fd) => {
        const d = ds[fd.get('ds')], sObj = stt.strategies.find((x) => x.id === fd.get('strat'));
        const out = document.getElementById('cmpOut');
        const last = d.data.d[d.data.d.length - 1], from = stats.firstDate;
        if (from > last) { out.innerHTML = `<p class="hint warn">${ic('alert')} 가격 데이터가 첫 가상 매매일보다 앞에서 끝납니다.</p>`; return; }
        const cfg = Object.assign(clone(sObj.cfg), { from, to: last, market: st.market });
        const res = SM.runBacktest(d.data, cfg, stt.settings);
        const bh = SM.buyHoldFrom(d.data, from, stats.peak, stt.settings, st.market);
        const cur = SM.curOf(st), na = '<span class="muted">-</span>';
        if (res.error) { out.innerHTML = `<p class="hint warn">${ic('alert')} ${esc(res.error)}</p>`; return; }
        const sm = res.summary;
        out.innerHTML = `<div class="tablewrap"><table class="cmpx"><thead><tr><th></th><th>가상 매매</th><th>전략 “${esc(sObj.name)}”</th><th>단순 보유</th></tr></thead><tbody>
          <tr><td>기간</td><td>${from} ~ 현재</td><td>${from} ~ ${last}</td><td>${bh ? bh.startDate + ' ~ ' + bh.endDate : na}</td></tr>
          <tr><td>최대 투입금</td><td>${fmtMoney(stats.peak, cur)}</td><td>${fmtMoney(sm.peakInvested, cur)}</td><td>${fmtMoney(stats.peak, cur)}</td></tr>
          <tr><td>총 손익</td><td>${money(stats.total, cur)}</td><td>${money(sm.total, cur)}</td><td>${bh ? money(bh.pnl, cur) : na}</td></tr>
          <tr><td>수익률</td><td>${stats.ret != null ? pct(stats.ret) : na}</td><td>${sm.retOnPeak != null ? pct(sm.retOnPeak) : na}</td><td>${bh ? pct(bh.ret) : na}</td></tr>
          <tr><td>매수 / 청산</td><td>${stats.buys} / ${stats.closed}</td><td>${sm.buyCount} / ${sm.closed}</td><td>1 / -</td></tr>
          <tr><td>최대 낙폭</td><td>${na}</td><td>${fmtMoney(sm.mdd, cur)}</td><td>${na}</td></tr></tbody></table></div>
          <p class="hint">공정한 비교가 아닐 수 있습니다. 가상 매매는 직접 입력한 가격·날짜(평가는 입력한 현재가 ${stats.priced ? '' : '— 현재가 미입력'} 기준)이고, 전략과 단순 보유는 일봉 데이터(다음 날 시가 체결 가정, 마지막 종가 평가)입니다. 사후 입력한 가상 매매는 결과를 알고 넣은 값이라 특히 조심해서 보세요.</p>`;
      }, true);
    },
  });
  Object.assign(A.changeHandlers, { btStock: (el) => { A.btPickStock(el.value); A.render(); } });

  document.addEventListener('toggle', (e) => { const el = e.target, k = el && el.dataset && el.dataset.btOpen; if (k) bt.open[k] = el.open; }, true); // 다시 그려도 펼친 칸이 접히지 않게 기억
  A.inputHandlers.bt = (el) => {
    if (el.dataset.btp) { const [g, path, k] = el.dataset.btp.split('|'); const c = leafAtPath(g, path); if (c) { c[k] = el.value; condRefreshPath(g, path); } }
    else if (el.dataset.btc) bt.cfg[el.dataset.btc] = el.value;
    else if (el.dataset.btrq != null) { const [ri, k] = el.dataset.btrq.split('|'), r = rulesOf()[Number(ri)]; if (r) r[k || 'qty'] = el.value; }
    else if (el.dataset.btsplit) bt.splitPct = el.value;
    else if (el.dataset.rp) rpInput(el);
    else if (el.dataset.btimp) bt.imp[el.dataset.btimp] = el.value;
  };

  /* ---------- 후보 비교: 매수 후보를 한 화면에서 — 전략 성적(표본)·수급·실적·위치를 한 줄씩 비교, 참고 점수로 정렬 ---------- */
  const cmp = (A.cmp = { cache: {}, sort: 'score', hideDone: true, run: 0, items: [], busy: false, prog: 0 });
  const sumLast = (arr, n) => { if (!arr) return null; let t = 0, any = false; for (let i = arr.length - 1, k = 0; i >= 0 && k < n; i--, k++) if (arr[i] != null) { t += arr[i]; any = true; } return any ? t : null; };
  async function cmpOne(b, asOf) {
    const key = b.code + '|' + asOf + '|' + (b.sids || []).join(','); if (cmp.cache[key] && cmp.cache[key].v === 3) return cmp.cache[key];
    const out = { v: 3, code: b.code, strat: null, stratAll: [], flow: null, earn: null, pos: null, err: '' };
    const ds = await A.stockDataset({ id: 'cmp_' + b.code, market: 'KR', code: b.code, name: b.name, lots: [] }).catch(() => null);
    if (!ds || !ds.data) { out.err = '가격 데이터 없음'; return (cmp.cache[key] = out); }
    const d = ds.data, n = d.c.length, S = A.getState();
    // 위치: 20일선 대비·60일 고점 대비·5일 등락
    const ma = (k) => (n >= k ? d.c.slice(n - k).reduce((a, x) => a + x, 0) / k : null), hi60 = Math.max(...d.c.slice(Math.max(0, n - 60)));
    out.pos = { ma20: ma(20) ? d.c[n - 1] / ma(20) - 1 : null, dd60: hi60 > 0 ? d.c[n - 1] / hi60 - 1 : null, r5: n > 5 ? d.c[n - 1] / d.c[n - 6] - 1 : null, vol: d.v ? d.v[n - 1] * d.c[n - 1] : null, vol20: d.v && n >= 20 ? d.c.slice(n - 20).reduce((a, x, i) => a + x * (d.v[n - 20 + i] || 0), 0) / 20 : null };
    if (d.frgn || d.inst) { let streak = 0; for (let i = n - 1; i >= 0; i--) { const v2 = ((d.frgn && d.frgn[i]) || 0) + ((d.inst && d.inst[i]) || 0); if (v2 > 0) streak++; else break; } const ind = d.indiv ? sumLast(d.indiv, 20) : null; out.flowX = { streak, ind }; }
    if (d.frgn || d.inst) { const tv = d.v ? sumLast(d.v, 20) : null; out.flow = { f5: sumLast(d.frgn, 5), f20: sumLast(d.frgn, 20), i5: sumLast(d.inst, 5), i20: sumLast(d.inst, 20), rf: tv > 0 && sumLast(d.frgn, 20) != null ? sumLast(d.frgn, 20) / tv : null, ri: tv > 0 && sumLast(d.inst, 20) != null ? sumLast(d.inst, 20) / tv : null }; } // rf·ri = 20일 순매수 ÷ 20일 총 거래량(규모)
    if (out.flow && out.flowX) { out.flow.streak = out.flowX.streak; out.flow.retail = out.flowX.ind != null && out.flowX.ind > 0 && (out.flow.f20 || 0) < 0 && (out.flow.i20 || 0) < 0; }
    await A.btMarketLoad().catch(() => {});
    for (const sid of (b.sids || []).slice(0, 4)) {
      const sv = strategies().find((x) => x.id === sid); if (!sv || !sv.cfg) continue; let r = null;
      try { r = SM.runBacktest(d, Object.assign(clone(sv.cfg), { from: '', to: '' }), S.settings); } catch (e) { r = null; }
      if (r && !r.error) { const sm = r.summary; out.stratAll.push({ sid, name: shortName(sv).split(' → ')[0], n: sm.closed, win: sm.winRate, ret: sm.retOnPeak }); }
      await new Promise((res) => setTimeout(res, 0));
    }
    out.strat = out.stratAll.slice().sort((x, y) => ((y.n >= 10) - (x.n >= 10)) || ((y.ret == null ? -9 : y.ret) - (x.ret == null ? -9 : x.ret)))[0] || null; // 표본 10번 이상 중 수익이 가장 좋은 전략
    try { let q = null; try { const f = await SM.data.fin(b.code); if (f && Array.isArray(f.quarters) && f.quarters.length) q = f.quarters; } catch (e) { /* 넓은 수집에서 */ } if (!q) { const f = await SM.data.uniFin(b.code); if (f && Array.isArray(f.quarters) && f.quarters.length) q = f.quarters; }
      if (q) out.qs = q.slice(-8).map((x) => ({ year: x.year, q: x.q, op: x.op, rev: x.revenue, liab: x.liab, equity: x.equity }));
      if (q) { const l = q[q.length - 1], p = q.find((x) => x.year === l.year - 1 && x.q === l.q); out.earn = { label: l.label, op: l.op, yoy: p && p.op > 0 && l.op != null ? l.op / p.op - 1 : null, turn: p && p.op <= 0 && l.op > 0 }; } } catch (e) { /* 실적 자료 없음 */ }
    // 추세: 60·120일 수익률, 이동평균 정배열, 1년 고점 근접, 코스피 대비 60일 상대강도
    { const c = d.c, L = n - 1, ret = (k) => (n > k ? c[L] / c[L - k] - 1 : null), hi = Math.max(...c.slice(Math.max(0, n - 250))), km = SM.market && SM.market.KOSPI;
      let rs = null; if (km && km.c && km.c.length > 61 && n > 60) { const kd = km.d, i0 = kd.lastIndexOf(d.d[L - 60]) >= 0 ? kd.lastIndexOf(d.d[L - 60]) : -1, i1 = kd.lastIndexOf(d.d[L]); if (i0 >= 0 && i1 > i0) rs = ret(60) - (km.c[i1] / km.c[i0] - 1); }
      out.trend = { r60: ret(60), r120: ret(120), ma20: ma(20), ma60: ma(60), ma120: ma(120), close: c[L], hi250: hi, rs }; }
    // 위험: 60일 일간 변동성(표준편차), 60일 최대 낙폭, 하루 -10% 이상 급락 횟수
    if (n > 20) { const k = Math.min(60, n - 1), rr = []; for (let i = n - k; i < n; i++) rr.push(d.c[i] / d.c[i - 1] - 1); const mu = rr.reduce((a, x) => a + x, 0) / rr.length, sd = Math.sqrt(rr.reduce((a, x) => a + (x - mu) ** 2, 0) / rr.length);
      let pk = 0, mdd = 0; for (let i = n - k - 1; i < n; i++) { pk = Math.max(pk, d.c[i]); mdd = Math.min(mdd, d.c[i] / pk - 1); } out.risk = { vol: sd, mdd, crash: rr.filter((x) => x <= -0.1).length }; }
    // 이벤트: 최근 90일 유상증자·CB·BW·감자 공시
    try { const ev = await SM.data.events(b.code), cut = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10); out.events = ((ev && ev.items) || []).filter((x) => x.date >= cut).map((x) => ({ kind: x.kind, label: x.label, date: x.date })); } catch (e) { out.events = null; }
    return (cmp.cache[key] = out);
  }
  // 참고 점수(100점): 전략 10 · 추세 20 · 타이밍 15(추세가 살아 있을 때만 다 줌) · 수급 15 · 실적 15 · 재무 10 · 위험 10 · 유동성 5, 최근 공시 감점 최대 -15. 순서를 정하는 참고용입니다.
  const CMP_MAX = 100, fmtSc = (v) => String(Math.round(v));
  const cmpScore = (b, m) => {
    const why = [], parts = { st: 0, tr: 0, po: 0, fl: 0, ea: 0, fi: 0, rk: 0, lq: 0, ev: 0 }; let cat = 'st';
    const add = (pt, t) => { pt = Math.round(pt * 10) / 10; if (!pt) return; parts[cat] += pt; why.push(`${pt > 0 ? '+' : ''}${fmtSc(pt)} ${t}`); };
    if (m.strat) { if (m.strat.n >= 10 && m.strat.ret > 0 && m.strat.win >= 0.5) add(10, '전략 성적 양호'); else if (m.strat.n >= 10 && m.strat.ret > 0) add(6, '전략 수익 있음(승률 낮음)'); else if (m.strat.n < 10 && m.strat.ret > 0) add(3, '전략 수익(표본 적음)'); }
    cat = 'tr'; const T = m.trend; let alive = false;
    if (T) { if (T.r120 != null && T.r120 > 0) add(4, `120일 +${(T.r120 * 100).toFixed(0)}%`); if (T.r60 != null && T.r60 > 0) add(4, `60일 +${(T.r60 * 100).toFixed(0)}%`);
      if (T.ma20 && T.ma60 && T.ma120 && T.close > T.ma20 && T.ma20 > T.ma60 && T.ma60 > T.ma120) add(5, '이동평균 정배열'); else if (T.ma60 && T.close > T.ma60) add(2, '60일선 위');
      if (T.hi250 > 0) { const g = T.close / T.hi250; if (g >= 0.85) add(4, '1년 고점 근처'); else if (g >= 0.7) add(2, '1년 고점의 70% 이상'); }
      if (T.rs != null && T.rs > 0) add(3, `코스피보다 60일 ${(T.rs * 100).toFixed(0)}%p 강함`);
      alive = (T.ma120 ? T.close > T.ma120 : false) || (T.r120 != null && T.r120 > 0); }
    cat = 'po'; if (m.pos) { const p = m.pos, f = alive ? 1 : 0.3, tag = alive ? '' : '(추세 약해 30%만)';
      if (p.ma20 != null && p.ma20 >= -0.08 && p.ma20 <= 0.05) add(8 * f, '20일선 근처 눌림' + tag); if (p.dd60 != null && p.dd60 >= -0.30 && p.dd60 <= -0.05) add(7 * f, '고점 대비 조정 구간' + tag); }
    cat = 'fl'; if (m.flow) { for (const [nm, v, r] of [['외국인', m.flow.f20, m.flow.rf], ['기관', m.flow.i20, m.flow.ri]]) { if (v == null || !(v > 0)) continue; if (r != null && r >= 0.02) add(6, `${nm} 순매수 큼(${(r * 100).toFixed(1)}%)`); else add(3, `${nm} 순매수`); }
      if (m.flow.streak >= 3) add(3, `외국인·기관 ${m.flow.streak}일 연속 순매수`); if (m.flow.retail) add(-3, '개인만 순매수(외국인·기관은 순매도)'); }
    cat = 'ea'; if (m.earn) { if (m.earn.op > 0) add(4, '영업이익 흑자'); if ((m.earn.yoy != null && m.earn.yoy > 0) || m.earn.turn) add(4, m.earn.turn ? '흑자전환' : '영업이익 증가'); }
    const Q = m.qs || [], yoyOf = (x) => Q.find((y) => y.year === x.year - 1 && y.q === x.q);
    if (Q.length) { const l = Q[Q.length - 1], l2 = Q[Q.length - 2], p1 = yoyOf(l), p2 = l2 && yoyOf(l2);
      if (l2 && p1 && p2 && l.op > p1.op && l2.op > p2.op) add(3, '2분기 연속 영업이익 증가'); if (p1 && l.rev > 0 && p1.rev > 0 && l.rev > p1.rev) add(2, '매출 증가');
      if (p1 && l.rev > 0 && p1.rev > 0 && l.op / l.rev > p1.op / p1.rev) add(2, '영업이익률 개선');
      cat = 'fi'; const lb = [...Q].reverse().find((x) => x.liab != null && x.equity != null);
      if (lb) { if (!(lb.equity > 0)) add(0, ''), why.push('0 자본잠식'); else { const dr = lb.liab / lb.equity; if (dr < 1) add(10, `부채비율 ${(dr * 100).toFixed(0)}%`); else if (dr < 2) add(6, `부채비율 ${(dr * 100).toFixed(0)}%`); else if (dr < 3) add(2, `부채비율 ${(dr * 100).toFixed(0)}%`); else why.push(`0 부채비율 ${(dr * 100).toFixed(0)}%(높음)`); } }
      if (l2 && l.op < 0 && l2.op < 0) add(-3, '2분기 연속 적자'); }
    cat = 'rk'; if (m.risk) { const R = m.risk; if (R.vol < 0.02) add(5, `변동성 낮음(하루 ${(R.vol * 100).toFixed(1)}%)`); else if (R.vol < 0.03) add(3, `변동성 보통(${(R.vol * 100).toFixed(1)}%)`); else if (R.vol < 0.045) add(1, `변동성 큼(${(R.vol * 100).toFixed(1)}%)`); else why.push(`0 변동성 매우 큼(${(R.vol * 100).toFixed(1)}%)`);
      if (R.mdd > -0.15) add(3, '60일 낙폭 15% 이내'); else if (R.mdd > -0.25) add(1, '60일 낙폭 25% 이내'); if (!R.crash) add(2, '하루 -10% 급락 없음'); else why.push(`0 하루 -10% 급락 ${R.crash}번`); }
    cat = 'lq'; if (m.pos && m.pos.vol20 != null) { const v = m.pos.vol20; if (v >= 50e8) add(5, '거래대금 충분(50억+)'); else if (v >= 10e8) add(3, '거래대금 10억+'); else if (v >= 5e8) add(1, '거래대금 5억+'); else why.push('0 거래대금 적음(5억 미만)'); }
    cat = 'ev'; if (m.events && m.events.length) { let pen = 0; for (const e of m.events) { const k = String(e.kind || '') + String(e.label || ''); pen += /유상|감자/.test(k) ? 10 : /CB|BW|전환|신주인수/.test(k) ? 7 : 0; } if (pen) add(-Math.min(15, pen), '최근 90일 공시: ' + m.events.map((e) => e.label).join(', ')); }
    if ((b.hits || []).length >= 2) why.push(`참고: 전략 ${b.hits.length}개 신호`);
    const sc = Object.values(parts).reduce((a, x) => a + x, 0);
    return { sc: Math.max(0, Math.min(100, Math.round(sc))), why, parts };
  };
  // 항목별 순위(후보 전체 중): 같은 점수 안에서도 원래 값으로 줄 세움. 한 항목만 튀는 종목을 알아보기 위한 정보(정렬은 바꾸지 않음)
  const RK_KEYS = [['tr', '추세'], ['st', '전략'], ['fl', '수급'], ['ea', '실적'], ['rk', '안정'], ['po', '위치']];
  const rkVal = (k, x) => { const m = x.m; if (!m || m.err) return null;
    if (k === 'st') return m.strat ? (m.strat.n >= 10 ? 1e3 : 0) + (m.strat.ret || 0) : null;
    if (k === 'fl') return m.flow ? (m.flow.rf || 0) + (m.flow.ri || 0) : null;
    if (k === 'ea') return m.earn ? (m.earn.turn ? 100 : m.earn.yoy != null ? m.earn.yoy : m.earn.op > 0 ? -50 : -100) : null;
    if (k === 'tr') return x.sc.parts ? x.sc.parts.tr * 100 + ((m.trend && m.trend.r120) || 0) : null;
    if (k === 'rk') return m.risk ? -m.risk.vol : null;
    if (k === 'po') return m.pos ? (x.sc.parts ? x.sc.parts.po : 0) * 10 - Math.abs(m.pos.ma20 || 0) : null;
    return null; };
  function cmpRanks(rows) {
    const out = { n: rows.filter((x) => x.m && !x.m.err).length, by: {} };
    for (const [k] of RK_KEYS) { const vs = rows.map((x) => ({ c: x.b.code, v: rkVal(k, x) })).filter((y) => y.v != null).sort((p, q) => q.v - p.v); const mp = {}; vs.forEach((y, i) => { mp[y.c] = i > 0 && y.v === vs[i - 1].v ? mp[vs[i - 1].c] : i + 1; }); out.by[k] = { mp, n: vs.length }; }
    return out;
  }
  const cmpRkHtml = (RK, code) => { if (!RK || RK.n < 3) return ''; return `<div class="cm-rk"><span>순위</span>${RK_KEYS.map(([k, t]) => { const g = RK.by[k], v = g && g.mp[code]; if (!v) return `<i class="rk none">${t} -</i>`; const cl = v <= Math.ceil(g.n / 3) ? 'top' : v > Math.floor(g.n * 2 / 3) ? 'low' : 'mid'; return `<i class="rk ${cl}" title="${t}: 후보 ${g.n}개 중 ${v}위">${t} <b>${v}</b></i>`; }).join('')}<small class="muted">/ ${RK.n}</small></div>`; };
  const cmpVal = (key, x) => (!x.m ? -1e9 : key === 'strat' ? (x.m.strat && x.m.strat.n >= 10 ? (x.m.strat.ret || 0) : -1e8) : key === 'flow' ? ((x.m.flow && ((x.m.flow.f20 || 0) > 0) + ((x.m.flow.i20 || 0) > 0)) || 0) * 1e6 + (x.m.flow && x.m.flow.f20 != null ? 1 : 0) : key === 'earn' ? (x.m.earn ? (x.m.earn.yoy != null ? x.m.earn.yoy : (x.m.earn.turn ? 9 : -5)) : -1e8) : key === 'dd' ? (x.m.pos && x.m.pos.dd60 != null ? x.m.pos.dd60 : -1e8) : x.sc.sc * 1000 + (x.m.trend && x.m.trend.r120 ? x.m.trend.r120 : 0)); // 정렬 값(후보 비교 창·추천 목록 공용)
  const cmpBoxHtml = () => {
    const r = todo.res, all = (r && r.sheet && r.sheet.buys) || [], key = cmp.sort;
    const allRows = all.map((b) => { const m = cmp.cache[b.code + '|' + r.date + '|' + (b.sids || []).join(',')], bd = A.buyDone(b.code, b.qty, r.date); return { b, m, bd, sc: m ? cmpScore(b, m) : { sc: -1, why: [] } }; });
    const RK = cmpRanks(allRows), rows = allRows.filter((x) => !(cmp.hideDone && x.bd.state === 'done'));
    const val = (x) => cmpVal(key, x);
    rows.sort((a, c) => val(c) - val(a));
    const chip = (v, t) => `<button type="button" class="chip ${key === v ? 'on' : 'off'}" data-act="cmpSort" data-v="${v}">${t}</button>`, sg = (v) => (v == null ? '-' : (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%'), cl = (v) => (v == null ? '' : v >= 0 ? 'rise' : 'fall'), k = (v) => (v == null ? '-' : (v >= 0 ? '+' : '') + (Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : Math.abs(v) >= 1e3 ? Math.round(v / 1e3) + 'K' : Math.round(v)));
    const done = all.length - rows.length;
    let h = `<p class="hint keep">${esc(r ? r.date : '')} 종가 기준 후보 ${all.length}종목${done ? ` (이미 산 ${done}종목 숨김)` : ''}. 점수는 순서를 정하는 <b>참고용</b>(100점)입니다 — 전략 10 · 추세 20 · 타이밍 15(추세가 살아 있을 때만 다 줌) · 수급 15 · 실적 15 · 재무(부채비율) 10 · 안정(변동성·낙폭) 10 · 거래대금 5, 최근 90일 유상증자·CB·감자 공시는 최대 -15. 근거는 점수를 길게 누르거나 카드 아래 줄에서 봅니다.</p>
      <div class="chips" role="group" aria-label="정렬">${chip('score', '점수순')}${chip('strat', '전략 성적순')}${chip('flow', '수급순')}${chip('earn', '실적순')}${chip('dd', '낙폭 적은 순')}<button type="button" class="chip ${cmp.hideDone ? 'on' : 'off'}" data-act="cmpHideDone">산 것 숨김</button></div>`;
    if (cmp.busy) h += `<div class="fitprog"><i style="width:${all.length ? Math.round(cmp.prog / all.length * 100) : 5}%"></i></div><p class="muted">후보 ${cmp.prog}/${all.length}개 계산 중… (먼저 끝난 순서로 아래에 나옵니다)</p>`;
    h += `<div class="cmplist">${rows.map((x) => { const { b, m, bd, sc } = x; if (!m) return `<div class="cmprow dim"><b>${esc(b.name)}</b> <small class="muted">계산 대기…</small></div>`;
      const s = m.strat, f = m.flow, e = m.earn, p = m.pos;
      return `<button type="button" class="cmprow ${bd.state === 'done' ? 'done' : ''}" data-act="cmpGo" data-code="${esc(b.code)}" data-name="${esc(b.name)}" data-sid="${esc((b.sids || [])[0] || '')}" data-sids="${esc((b.sids || []).join(','))}">
        <div class="cm-h"><b>${esc(b.name)}</b><small class="muted"> ${esc(b.code)}</small>${b.held ? ' <span class="chip neu">보유중</span>' : ''}${A.buyDoneChip(bd)}<span class="cm-sc" title="${esc(sc.why.join(' · '))}">${fmtSc(sc.sc)}<small>/${CMP_MAX}</small></span></div>
        ${cmpRkHtml(RK, b.code)}<div class="cm-l"><span>전략</span>${s ? `<b>${esc(s.name)}</b> 거래 ${s.n} · 승률 ${s.win == null ? '-' : Math.round(s.win * 100) + '%'} · <b class="${cl(s.ret)}">${sg(s.ret)}</b>${s.n < 10 ? ' <span class="chip warnc">표본 적음</span>' : ''}` : '<span class="muted">계산 못 함</span>'}</div>
        <div class="cm-l"><span>수급</span>${f ? `외국인 5일 <b class="${cl(f.f5)}">${k(f.f5)}</b> · 20일 <b class="${cl(f.f20)}">${k(f.f20)}</b> / 기관 5일 <b class="${cl(f.i5)}">${k(f.i5)}</b> · 20일 <b class="${cl(f.i20)}">${k(f.i20)}</b>` : '<span class="muted">수급 자료 없음</span>'}</div>
        <div class="cm-l"><span>실적</span>${e ? `${esc(e.label)} 영업이익 <b class="${cl(e.op)}">${e.op == null ? '-' : fmtNum(Math.round(e.op / 1e8), 0) + '억'}</b>${e.turn ? ' <span class="chip up">흑자전환</span>' : e.yoy != null ? ` · 전년 동기 <b class="${cl(e.yoy)}">${sg(e.yoy)}</b>` : ''}` : '<span class="muted">영업이익 자료 없음</span>'}</div>
        <div class="cm-l"><span>위치</span>${p ? `20일선 대비 <b class="${cl(p.ma20)}">${sg(p.ma20)}</b> · 60일 고점 대비 <b class="${cl(p.dd60)}">${sg(p.dd60)}</b> · 5일 <b class="${cl(p.r5)}">${sg(p.r5)}</b>${p.vol ? ` · 거래대금 ${fmtNum(Math.round(p.vol / 1e8), 0)}억` : ''}` : '-'}</div>
        <div class="cm-f">후보 ${fmtNum(b.qty, 0)}주 · 약 ${fmtNum(b.amt, 0)}원 · 신호 전략 ${(b.hits || []).length}개 ${esc((b.hits || []).slice(0, 2).join(', '))}${m.err ? ' · ' + esc(m.err) : ''} <em>눌러서 차트 ›</em></div><div class="cm-w">${esc(sc.why.join(' · ') || '가점 없음')}</div></button>`; }).join('') || '<p class="muted">비교할 후보가 없습니다.</p>'}</div>`;
    return h;
  };
  const cmpPaint = () => { const el = document.getElementById('cmpBody'); if (el) el.innerHTML = cmpBoxHtml(); };
  /* ---------- 점수 성적표: 후보 비교 점수를 날마다 기록 → 5·20거래일 뒤 실제 수익으로 점수가 맞는지 검증 ---------- */
  const SLOG = 'sm.scoreLog2'; // 100점 체계(예전 0~9점 기록과 섞지 않음)
  const slogGet = () => { try { const o = JSON.parse(localStorage.getItem(SLOG) || 'null'); return o && o.days ? o : { v: 1, days: {} }; } catch (e) { return { v: 1, days: {} }; } };
  A.scoreLogGet = slogGet;
  A.scoreLogSave = (date, list) => { // 계산된 후보만 — 같은 날은 덮어씀, 최근 300일만. [코드, 점수, 전략, 수급, 실적, 위치, 종가]
    if (!date) return; const items = list.filter((x) => x.m && !x.m.err && x.sc).map((x) => [x.b.code, x.sc.sc, x.sc.parts.st, x.sc.parts.fl, x.sc.parts.ea, x.sc.parts.po, Number(x.b.close) || 0, x.sc.parts.tr, x.sc.parts.fi, x.sc.parts.rk, x.sc.parts.ev]); if (!items.length) return;
    const o = slogGet(); o.days[date] = items; const ks = Object.keys(o.days).sort(); while (ks.length > 300) delete o.days[ks.shift()];
    try { localStorage.setItem(SLOG, JSON.stringify(o)); } catch (e) { /* 저장 공간 부족 등 — 기록만 건너뜀 */ }
  };
  const avgOf = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null);
  A.scoreReport = async (onProg) => {
    const o = slogGet(), dates = Object.keys(o.days).sort(), px = new Map(), recs = [];
    const codes = [...new Set(dates.flatMap((d) => o.days[d].map((x) => x[0])))];
    let k = 0; for (const c of codes) { const ds = await A.stockDataset({ id: 'cmp_' + c, market: 'KR', code: c, name: c, lots: [] }).catch(() => null); if (ds && ds.data) px.set(c, ds.data); if (onProg) onProg(++k, codes.length); await new Promise((r) => setTimeout(r, 0)); }
    for (const d of dates) for (const [c, sc, st, fl, ea, po, close, tr, fi, rk, ev] of o.days[d]) {
      const D = px.get(c); if (!D) continue; let i = -1; for (let j = D.d.length - 1; j >= 0; j--) if (D.d[j] <= d) { i = j; break; } if (i < 0) continue;
      const base = D.c[i] || close; if (!(base > 0)) continue;
      recs.push({ d, c, sc, st, fl, ea, po, tr, fi, rk, ev, r5: i + 5 < D.c.length ? D.c[i + 5] / base - 1 : null, r20: i + 20 < D.c.length ? D.c[i + 20] / base - 1 : null });
    }
    const grp = (f) => { const g = recs.filter(f), a5 = g.filter((x) => x.r5 != null).map((x) => x.r5), a20 = g.filter((x) => x.r20 != null).map((x) => x.r20); return { n: g.length, n5: a5.length, n20: a20.length, r5: avgOf(a5), r20: avgOf(a20), w5: a5.length ? a5.filter((v) => v > 0).length / a5.length : null, w20: a20.length ? a20.filter((v) => v > 0).length / a20.length : null }; };
    return { days: dates.length, first: dates[0] || '', last: dates[dates.length - 1] || '', recs: recs.length,
      all: grp(() => true), buckets: [['70점 이상', (x) => x.sc >= 70], ['50~69점', (x) => x.sc >= 50 && x.sc < 70], ['50점 미만', (x) => x.sc < 50]].map(([t, f]) => ({ t, g: grp(f) })),
      factors: [['tr', '추세', 10], ['st', '전략 성적', 1], ['fl', '수급', 1], ['ea', '실적', 1], ['fi', '재무(부채)', 6], ['rk', '안정(변동성)', 6], ['po', '위치', 1], ['ev', '공시 감점', 0]].map(([kk, t, th]) => ({ t, yes: grp((x) => (kk === 'ev' ? x[kk] < 0 : x[kk] >= th)), no: grp((x) => !(kk === 'ev' ? x[kk] < 0 : x[kk] >= th)) })) };
  };
  const pc1 = (v) => (v == null ? '-' : (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%'), cl1 = (v) => (v == null ? '' : v >= 0 ? 'rise' : 'fall');
  A.scoreRepHtml = (R) => {
    if (!R.days) return '<p class="muted">아직 기록이 없습니다. 후보 비교 계산이 끝날 때마다 그날 점수가 이 기기에 기록됩니다.</p>';
    const few = (g) => (g.n5 < 30 ? ' <small class="chip warnc">표본 적음</small>' : '');
    const row = (t, g) => `<tr><td>${t}${few(g)}</td><td>${g.n}</td><td class="${cl1(g.r5)}">${pc1(g.r5)}</td><td>${g.w5 == null ? '-' : Math.round(g.w5 * 100) + '%'}</td><td class="${cl1(g.r20)}">${pc1(g.r20)}</td><td>${g.w20 == null ? '-' : Math.round(g.w20 * 100) + '%'}</td></tr>`;
    const diff = (a, b) => (a == null || b == null ? '-' : `<b class="${cl1(a - b)}">${(a - b >= 0 ? '+' : '') + ((a - b) * 100).toFixed(1)}%p</b>`);
    return `<p class="hint keep">기록 ${R.days}일 (${esc(R.first)} ~ ${esc(R.last)}) · 후보 ${R.recs}건. 기록일 종가에 샀다고 보고 <b>5거래일·20거래일 뒤</b> 종가까지의 수익률입니다(수수료 제외). 아직 그만큼 지나지 않은 기록은 빠집니다.</p>
      <div class="tablewrap"><table class="cytab srtab"><thead><tr><th>점수 구간</th><th>건수</th><th>5일</th><th>오른 비율</th><th>20일</th><th>오른 비율</th></tr></thead><tbody>${R.buckets.map((x) => row(x.t, x.g)).join('')}${row('<b>후보 전체</b>', R.all)}</tbody></table></div>
      <h4 class="srh">항목별: 점수가 높은(공시는 감점된) 후보 − 나머지</h4>
      <div class="tablewrap"><table class="cytab srtab"><thead><tr><th>항목</th><th>해당 / 나머지</th><th>5일 차이</th><th>20일 차이</th></tr></thead><tbody>${R.factors.map((f) => `<tr><td>${f.t}${few(f.yes)}</td><td>${f.yes.n} / ${f.no.n}</td><td>${diff(f.yes.r5, f.no.r5)}</td><td>${diff(f.yes.r20, f.no.r20)}</td></tr>`).join('')}</tbody></table></div>
      <p class="hint keep"><small>점수가 높을수록 수익이 좋고, 항목 차이가 꾸준히 +이면 그 항목이 쓸모 있다는 뜻입니다. 같은 종목이 여러 날 후보에 오르면 겹쳐 세므로 실제 표본은 건수보다 적고, 한 시장 국면(상승장 등)만 보면 틀릴 수 있습니다. 기록은 이 기기에만 저장됩니다.</small></p>`;
  };
  /* ---------- 보유 종목 점수·순위: 후보 비교와 같은 참고 점수를 보유 종목에도(연결된 전략 기준) ---------- */
  const hs = { busy: false, map: {}, date: '' };
  const heldB = (st) => { const ids = [...new Set((st.strats || []).filter((q) => q.cfg && q.id).map((q) => q.id).concat((st.lots || []).map((l) => (SM.lotMain(l) || {}).id).filter(Boolean)))].filter((id) => strategies().some((x) => x.id === id)); return { code: String(st.code || '').trim(), name: st.name, sids: ids.slice(0, 4), hits: [] }; };
  // 점수가 나오면 보유 목록의 점수 칸만 고쳐 씀(화면 전체를 다시 그리면 차트가 새로 만들어져 보던 위치를 잃음). 점수순 정렬 중일 때만 다시 그림
  const paintHeldScores = () => {
    if (A.ui.view !== 'stocks' || A.ui.stockTab !== 'held') return; if (A.ui.heldSort === 'score') { A.render(); return; }
    document.querySelectorAll('.hheld .hrow[data-id]').forEach((row) => { const q = hs.map[row.dataset.id], hn = row.querySelector('.hn'); if (!hn) return; let el = hn.querySelector('.hsc'); if (!q) { if (el) el.remove(); return; } if (!el) { el = document.createElement('small'); el.className = 'hsc'; hn.appendChild(el); } el.title = `추천과 같은 참고 점수(100점) · 보유 ${q.n}종목 중 ${q.rank}위`; el.textContent = `${Math.round(q.sc)}점 · ${q.rank}위`; });
    const m = document.querySelector('.hsort small'); if (m) m.textContent = '점수는 추천과 같은 참고용(100점)';
  };
  A.heldScoreBusy = () => hs.busy;
  A.heldScoreOf = (st) => hs.map[st.id] || null;
  A.heldScoreKick = (G) => {
    if (hs.busy) return; const date = (todo.res && todo.res.date) || todayStr(), list = (G || []).filter((st) => st.market === 'KR' && String(st.code || '').trim());
    const need = list.filter((st) => { const b = heldB(st); return !cmp.cache[b.code + '|' + date + '|' + b.sids.join(',')]; });
    const rank = () => { const xs = list.map((st) => { const b = heldB(st), m = cmp.cache[b.code + '|' + date + '|' + b.sids.join(',')]; return { st, sc: m && !m.err ? cmpScore(b, m).sc : null }; }).filter((x) => x.sc != null).sort((a, c) => c.sc - a.sc); const mp = {}; xs.forEach((x, i) => { mp[x.st.id] = { sc: x.sc, rank: i > 0 && x.sc === xs[i - 1].sc ? mp[xs[i - 1].st.id].rank : i + 1, n: xs.length }; }); const ch = JSON.stringify(mp) !== JSON.stringify(hs.map); hs.map = mp; return ch; };
    if (!need.length) { if (rank()) paintHeldScores(); return; }
    hs.busy = true;
    (async () => { for (const st of need) { const b = heldB(st); try { await cmpOne(b, date); } catch (e) { cmp.cache[b.code + '|' + date + '|' + b.sids.join(',')] = { code: b.code, err: '계산 실패' }; } } hs.busy = false; rank(); paintHeldScores(); })();
  };
  A.cmpOpen = async () => {
    const r = todo.res, all = (r && r.sheet && r.sheet.buys) || []; if (!all.length) return A.toast('비교할 매수 후보가 없습니다', true);
    A.openModal(`<h3>매수 후보 비교 <small class="muted">${all.length}종목</small></h3><div id="cmpBody"></div><details class="perfbox scorerep"><summary><b>📊 점수 성적표</b> <small class="muted">점수가 실제로 맞았는지 · 기록 ${Object.keys(slogGet().days).length}일</small></summary><div id="scoreRep"><button type="button" class="btn sm" data-act="scoreRep">성적표 계산</button></div></details><div class="btns"><button type="button" class="btn primary" data-act="closeModal">닫기</button></div>`, null, true);
    const run = ++cmp.run; cmp.busy = true; cmp.prog = 0; cmpPaint();
    const todoList = all.slice().sort((x, y) => (A.buyDone(x.code, x.qty, r.date).state === 'done') - (A.buyDone(y.code, y.qty, r.date).state === 'done')).slice(0, 60);
    for (const b of todoList) { if (cmp.run !== run) return; try { await cmpOne(b, r.date); } catch (e) { cmp.cache[b.code + '|' + r.date + '|' + (b.sids || []).join(',')] = { code: b.code, err: '계산 실패', strat: null, stratAll: [], flow: null, earn: null, pos: null }; } cmp.prog++; cmpPaint(); }
    cmp.busy = false; cmpPaint();
    A.scoreLogSave(r.date, all.map((b) => { const m = cmp.cache[b.code + '|' + r.date + '|' + (b.sids || []).join(',')]; return { b, m, sc: m && !m.err ? cmpScore(b, m) : null }; }));
  };
  Object.assign(A.handlers, {
    cmpOpen: () => A.cmpOpen(),
    cmpSort: (el) => { cmp.sort = el.dataset.v; cmpPaint(); },
    recSort: (el) => { cmp.sort = el.dataset.v; recRepaint(); },
    recHideDone: () => { cmp.hideDone = !cmp.hideDone; recRepaint(); },
    scoreRep: async () => { const put = (h) => { const e = document.getElementById('scoreRep'); if (e) e.innerHTML = h; }; put('<p class="muted">계산 중…</p>'); try { const R = await A.scoreReport((k, n) => put(`<p class="muted">시세 읽는 중… ${k}/${n}</p>`)); put(A.scoreRepHtml(R) + '<button type="button" class="btn sm" data-act="scoreRep">다시 계산</button>'); } catch (e) { put('<p class="muted">계산하지 못했습니다.</p>'); } },
    cmpHideDone: () => { cmp.hideDone = !cmp.hideDone; cmpPaint(); },
    cmpGo: (el) => { cmp.run++; A.closeModal(); A.handlers.sgOpenSim(el); },
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset && el.dataset.btc) bt.cfg[el.dataset.btc] = el.value;
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
