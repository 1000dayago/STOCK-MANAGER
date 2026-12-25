/* ui-chart.js - 종목 화면의 차트 섹션(조작 버튼·지표 설정·전체 화면)과 차트 연결 */
(function (root) {
  'use strict';
  const SM = root.SM, A = SM.app;
  const { esc } = A;
  const ic = SM.ic;
  const ui = A.ui;
  const KEY = 'stockmgr.chartcfg';
  const DEF = { tf: 'D', months: 6, ma: [5, 20, 60, 120], bbOn: true, bbN: 20, bbK: 2, flow: true, vol: true, earnView: 'line', earnStep: false, chg: true, chgScale: 'zero', events: true, rs: true, rsPick: 'IDX' }; // rs: 지수 대비 패널(기본 켬) · rsPick: 'IDX'(소속 시장) | 'SECTOR'(업종) // chg: 증감 패널 · chgScale: 'zero'(0 맞춘 분리) | 'same'(같은 눈금) // earnView: 'line'(선그래프) | 'table'(표) | 'off'
  const MONTHS = [[3, '3개월'], [6, '6개월'], [12, '1년'], [36, '3년'], [0, '전체']];

  // 보기 설정은 이 기기에만 기억합니다(편의 기능)
  function loadPrefs() {
    try {
      const o = JSON.parse(localStorage.getItem(KEY) || 'null'), p = Object.assign({}, DEF, o && typeof o === 'object' ? o : {});
      if (o && o.earn === false && !o.earnView) p.earnView = 'off'; // 예전 설정(영업이익 패널 끔) 이어받기
      if (!['line', 'off'].includes(p.earnView)) p.earnView = 'line'; // 표 보기는 없앰
      if (!['zero', 'same'].includes(p.chgScale)) p.chgScale = 'zero';
      p.chg = p.chg !== false; p.events = p.events !== false;
      return p;
    } catch (e) { return Object.assign({}, DEF); }
  }
  let prefs = loadPrefs();
  // 확대·축소로 바꾼 '보이는 봉 개수'를 봉 단위(일·주·월)별로 기억 → 다른 종목 차트도 같은 폭으로 열림(위치는 항상 최신 봉)
  function saveCount(count, tf) { prefs.cnt = Object.assign({}, prefs.cnt, { [tf || 'D']: Math.round(count) }); savePrefs(); const g = document.querySelector('[data-act=chartMonths].on'); if (g) g.classList.remove('on'); }
  function applyCount() { const n = chart && prefs.cnt && prefs.cnt[chart.state.tf]; if (n) { chart.setCount(n); document.querySelectorAll('[data-act=chartMonths].on').forEach((b) => b.classList.remove('on')); } }
  function savePrefs() { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { /* 무시 */ } }
  function parseMa(txt) { // "5, 20, 60" → [5,20,60] (2~300, 최대 6개, 중복 제거, 정렬)
    const out = [...new Set(String(txt || '').split(/[\s,]+/).map((x) => Math.round(+x)).filter((x) => Number.isFinite(x) && x >= 2 && x <= 300))].sort((a, b) => a - b);
    return out.slice(0, 6);
  }
  A.chartParseMa = parseMa;

  let chart = null, mountedFor = null, loadSeq = 0;
  const OPTS_KEY = 'stockmgr.chartOpts';
  const optsOpen = () => { try { return localStorage.getItem(OPTS_KEY) === '1'; } catch (e) { return false; } };

  A.chartSection = (st, afterCanvas) => {
    const open = ui.sec.chart !== undefined ? ui.sec.chart : true;
    const seg = (attr, items, cur) => `<div class="seg2 chartseg" role="group">${items.map(([v, l]) => `<button type="button" class="${String(cur) === String(v) ? 'on' : ''}" data-act="${attr}" data-v="${v}">${l}</button>`).join('')}</div>`;
    return `<details class="card sec chartcard" id="chartCard" data-sec="chart" ${open ? 'open' : ''}><summary><span class="st">차트 <small class="muted">가격 · 수급</small></span><span class="chev"></span></summary><div class="sec-b">
      <div class="chartbar">
        <button type="button" class="btn sm sidefoldbtn" data-act="sideFold" aria-pressed="${document.body.classList.contains('sidefold')}" title="왼쪽 종목 목록을 접어 차트를 넓게(넓은 화면 · 단축키 L)">${A.sideFoldLabel(document.body.classList.contains('sidefold'))}</button>
        <small class="livetag muted" id="liveTag"></small>
        <span class="chartname" id="chartName">${st && st.name ? `<b>${esc(st.name)}</b>${st.code ? `<small>${esc(st.code)}</small>` : ''}` : ''}</span>
        ${seg('chartTf', [['D', '일'], ['W', '주'], ['M', '월']], prefs.tf)}
        ${seg('chartMonths', MONTHS, prefs.months)}
        <button type="button" class="btn sm ibtn2${optsOpen() ? ' on' : ''}" data-act="chartOptsTog" id="chartOptsBtn" aria-expanded="${optsOpen()}" aria-controls="chartOpts" title="차트 옵션: 패널·비교 지수·구간 확대·지표·선 모양">⚙<span class="cbl"> 옵션</span></button>
        <button type="button" class="btn sm" data-act="chartFull" aria-label="전체 화면" title="전체 화면(F)">${ic('expand') || '⤢'}<span class="cbl">전체 화면</span></button>
      </div>
      <div class="chartopts" id="chartOpts" ${optsOpen() ? '' : 'hidden'}>
        <div class="corow"><span class="colab">패널</span><span class="panelbtns" role="group" aria-label="패널 켜기·끄기">
          <button type="button" class="btn sm${prefs.flow ? ' on' : ''}" data-act="chartPanel" data-v="flow" aria-pressed="${prefs.flow}" title="외국인·기관·개인 수급 패널 켜기/끄기">수급</button>
          <button type="button" class="btn sm${prefs.vol ? ' on' : ''}" data-act="chartPanel" data-v="vol" aria-pressed="${prefs.vol}" title="거래량 패널 켜기/끄기">거래량</button>
          <button type="button" class="btn sm${prefs.rs ? ' on' : ''}" data-act="chartPanel" data-v="rs" id="rsBtn" aria-pressed="${!!prefs.rs}" title="지수 대비 패널: 종목 수익률 − 지수 수익률(%p). 0 위 빨강 = 지수보다 좋음, 아래 파랑 = 나쁨">지수 대비</button><button type="button" class="btn sm" data-act="chartRsPick" id="rsPickBtn" hidden title="지수 대비 패널의 비교 기준: 소속 시장 지수 ↔ 업종">기준: 지수</button>
          <button type="button" class="btn sm${prefs.earnView !== 'off' ? ' on' : ''}" data-act="chartPanel" data-v="earn" id="earnBtn" aria-pressed="${prefs.earnView !== 'off'}" title="영업이익·증감 패널 켜기/끄기(DART로 수집된 종목만)" hidden>영업이익</button>
        </span></div>
        <div class="corow"><span class="colab">비교</span><span class="panelbtns cmpbtns" id="cmpBtns" role="group" aria-label="비교 지수 겹쳐 보기">${CMP.map(([k, t, tip]) => `<button type="button" class="btn sm${prefs.cmp && prefs.cmp[k] ? ' on' : ''}" data-act="chartCmp" data-v="${k}" aria-pressed="${!!(prefs.cmp && prefs.cmp[k])}" title="${tip}">${t}</button>`).join('')}</span></div>
        <div class="corow"><span class="colab">보기</span><button type="button" class="btn sm" data-act="chartZoomSel" id="zoomBtn" title="켠 뒤 차트를 드래그: 시작점에서 오른쪽으로 = 그 구간 확대, 왼쪽으로 = 원래 화면 (마우스는 우클릭 드래그·Shift+드래그도 가능)">구간 확대</button>
        <button type="button" class="btn sm" data-act="chartStyle" title="차트 설정: 선 색·굵기·종류·투명도">선 색·굵기</button></div>
        <details class="coind"><summary>지표 (볼린저·이동평균·이슈 표시)</summary><div class="chartopts-b">
          <label class="chk"><input type="checkbox" data-chartopt="bbOn" ${prefs.bbOn ? 'checked' : ''}> 볼린저밴드</label>
          <div class="grid2"><label>볼린저 기간<input class="inp" data-chartopt="bbN" value="${prefs.bbN}" inputmode="numeric"></label><label>볼린저 배수<input class="inp" data-chartopt="bbK" value="${prefs.bbK}" inputmode="decimal"></label></div>
          <label>이동평균 기간 <small class="muted">(쉼표로 구분, 최대 6개)</small><input class="inp" data-nocomma data-chartopt="ma" value="${esc(prefs.ma.join(', '))}" inputmode="numeric" placeholder="예: 5, 20, 60, 120, 200"></label>
          <div class="row gap wrap"><label class="chk"><input type="checkbox" data-chartopt="events" ${prefs.events ? 'checked' : ''}> 이슈 표시(증자·감자 등)</label><label class="chk"><input type="checkbox" data-chartopt="earnStep" ${prefs.earnStep ? 'checked' : ''}> 영업이익 선을 계단형으로(다음 공시 전까지 직전 값 유지)</label></div>
        </div></details>
        <p class="corow comuted">${A.qtip('설정은 이 기기에만 저장됩니다. 주·월봉에서는 이동평균·볼린저가 주·월 단위로 계산됩니다. 구간 확대: 켠 뒤 차트를 드래그해 시작점에서 오른쪽으로 = 그 구간 확대, 왼쪽으로 = 원래 화면.')} <small class="muted">설정 안내</small></p>
      </div>
      <div class="chartgrid">
        <aside class="chartside" aria-label="차트 값">
      <div class="chartread${(() => { try { return localStorage.getItem('stockmgr.readOpen') ? ' open' : ''; } catch (e) { return ''; } })()}" id="chartRead" aria-live="polite"><span class="muted">차트를 불러오는 중…</span></div>
      <div id="earnNote"></div>
      <div class="rsnote" id="rsNote"></div>
        </aside>
        <div class="chartmain"><div class="chartwrap" id="chartHost"></div>
      ${st && st.id ? `<div class="chartstrat" id="chartStrat" data-cs="${esc(st.id)}"></div>` : ''}
      ${afterCanvas || ''}</div>
      </div>
      <div class="chartmsg" id="chartMsg"></div>
    </div></details>`;
  };

  function zoomBtnOff() { const b = document.getElementById('zoomBtn'); if (b) { b.classList.remove('on'); b.textContent = '구간 확대'; } }
  function stockOf() { return A.curStock && A.curStock(); }
  let chartMarks = null; // { stockId, list:[{ sid, name, col, buys:[날짜], sells:[날짜], tomorrow:'B'|'S'|null }] } — 종목 화면에서 체크한 전략들(최대 4개)의 신호
  A.setChartMarks = (m) => { chartMarks = m; if (chart && chartMarks) chart.setConfig(curOpts() || {}); else if (chart) chart.setConfig(Object.assign(curOpts() || {}, { strats: null })); };
  A.getChartMarks = () => chartMarks;
  // 매수 시점 차트(모달용 작은 차트): data 는 보여 줄 구간만 잘라 넘김. lots=[{date,no}] 내 매수, strats=[{col,buys,sells}] 전략 신호
  A.mountMiniChart = (host, readEl, ds, opt) => {
    const o = opt || {}; const c = SM.mountStockChart(host, readEl, { ma: prefs.ma, bb: { on: prefs.bbOn, n: Math.max(2, Math.min(200, Math.round(+prefs.bbN) || 20)), k: Math.max(0.5, Math.min(5, +prefs.bbK || 2)) }, flow: false, vol: true, earn: false, chg: false, lots: o.lots || [], sells: o.sells || [], strats: o.strats || null, showEvents: false });
    c.state.tf = 'D'; c.setData(ds); c.setMonths(0); return c;
  };
  let btStrats = null; // 시뮬레이션 차트에서 체크한 다른 후보 전략들의 신호 [{ col, buys, sells }]
  A.setBtStrats = (l) => { btStrats = l && l.length ? l : null; if (chart && btCtx) chart.setConfig(Object.assign(curOpts() || {}, { strats: btStrats })); };
  A.getBtStrats = () => btStrats;
  // 장중 오늘 봉: 열려 있는 차트(종목 상세·시뮬레이션)의 종목 오늘 일봉(시가·고가·저가·현재가·거래량)을 시세 서버에서 받아 마지막 봉에 반영(저장하지 않음). 사용자가 과거를 보고 있으면(마지막 봉이 화면 끝이 아니면) 건드리지 않음
  A.chartLiveUpdate = async (base) => {
    if (!chart || !chart.state || !chart.state.rawFull) return false;
    const code = btCtx ? String(btCtx.code || '') : (() => { const st = stockOf(); return st && st.market === 'KR' ? String(st.code || '').trim() : ''; })(); if (!/^[0-9A-Z]{6}$/.test(code)) return false;
    const m = await SM.data.fetchBars(base, [code], { n: 3 }).catch(() => ({})), b = m && m[code]; const row = b && (b.p || []).slice(-1)[0]; if (!row || !row.line) return false;
    const raw = chart.state.rawFull, nd = SM.data.withLiveBar(raw, row.line); if (nd === raw) return false;
    const bars = chart.state.bars; if (bars && chart.state.end < bars.d.length - 1) return false;
    chart.setData(nd); A.liveBarAt = row.d; return true;
  };
  A.chartHits = () => (chart && chart.state ? chart.state.hits || [] : []); // 화면의 원(B·S·내일) 위치와 말풍선 내용(시험용)
  A.chartLastBar = () => (chart && chart.state && chart.state.bars ? { d: chart.state.bars.d[chart.state.bars.d.length - 1], c: chart.state.bars.c[chart.state.bars.c.length - 1] } : null);
  let btCtx = null; // 시뮬레이션 결과 화면에서 쓸 때: { ds:{name,data}, code, cycles, target }
  function btOpts(c) { return { ma: prefs.ma, bb: { on: prefs.bbOn, n: Math.max(2, Math.min(200, Math.round(+prefs.bbN) || 20)), k: Math.max(0.5, Math.min(5, +prefs.bbK || 2)) }, flow: prefs.flow, vol: prefs.vol, earn: prefs.earnView === 'line', chg: prefs.chg, chgScale: prefs.chgScale, earnStep: !!prefs.earnStep, showEvents: prefs.events, onMarkerClick: c.onMarker || null, onTipAction: (a) => A.chartTipAction && A.chartTipAction(a), avg: null, lots: [], cycles: c.cycles || [], cycleTarget: c.target || 0, strats: btStrats }; }
  const lookOpts = () => ({ big: !!(A.wideLayout && A.wideLayout()), cmp: Object.assign({}, prefs.cmp), style: prefs.style || {}, ovNote: cmpNote, rs: !!prefs.rs && !rsOff, rsBase, rsPick: prefs.rsPick }); // 비교 지수 켜기·선 모양(⚙)
  function curOpts() { const o = btCtx ? btOpts(btCtx) : stockOf() ? optsFor(stockOf()) : null; return o ? Object.assign(o, lookOpts()) : null; }
  function optsFor(st) {
    const sm = SM.stockSummary(st, A.getState().settings);
    const avg = st.market === 'US' ? (sm && sm.avgLocal) : sm && sm.avg;
    const lots = st.lots.filter((l) => SM.lotRem(st, l) > 0).map((l) => ({ date: l.date, no: l.no, price: l.price, qty: SM.lotRem(st, l) }));
    // 매도 기록: 날짜별로 합쳐 S 원으로 표시(손익률 = 손익 ÷ 원가, 현지 통화 기준)
    const sells = (st.sales || []).map((x) => ({ date: x.date, price: x.price, qty: x.qty, pnl: x.pnlLocal, cost: (x.lines || []).reduce((a, l) => a + (l.costLocal || 0), 0), lots: (x.lines || []).map((l) => l.lotNo) })).filter((x) => x.date);
    return { onZoomDone: zoomBtnOff, onTipAction: (a) => A.chartTipAction && A.chartTipAction(a), showEvents: prefs.events, sells, strats: chartMarks && chartMarks.stockId === st.id ? chartMarks.list : null, ma: prefs.ma, bb: { on: prefs.bbOn, n: Math.max(2, Math.min(200, Math.round(+prefs.bbN) || 20)), k: Math.max(0.5, Math.min(5, +prefs.bbK || 2)) }, flow: prefs.flow, vol: prefs.vol, earn: prefs.earnView === 'line', chg: prefs.chg, chgScale: prefs.chgScale, earnStep: !!prefs.earnStep, avg: sm && sm.qty > 0 && avg ? avg : null, lots };
  }

  let curQuarters = null, earnWhy = null;
  // 영업이익이 없을 때 이유와 할 일을 차트 바로 위에 한 줄로(눈에 띄게)
  const earnNoteHtml = () => {
    if (curQuarters || !earnWhy || prefs.earnView === 'off') return '';
    const k = earnWhy.kind, add = ' 관심·보유 종목으로 두고 <b>설정 › 자동 수집 › 수집 대상 반영</b>을 하면 다음 수집부터 10년치를 받습니다.';
    const t = k === 'kr' ? '영업이익은 국내 상장 종목(DART)만 제공합니다.'
      : k === 'uniWait' ? '영업이익: 넓은 수집 종목이라 차례를 기다리는 중입니다(하루 100종목씩, 3년치). 며칠 안에 나옵니다. 급하면 종목 위쪽 ‘자료 업데이트’ 버튼으로 지금 받을 수 있습니다.' + add
      : k === 'uniErr' ? `영업이익: DART에서 받지 못했습니다(${esc(earnWhy.err || '')}). ETF·리츠·금융지주 일부는 분기 영업이익이 없습니다.`
      : k === 'fail' ? `영업이익: 아직 받지 않았거나 수집에 실패했습니다${earnWhy.err ? `(${esc(earnWhy.err)})` : ''}. 재무는 6일에 한 번 받습니다.`
      : '영업이익: 자동 수집 대상이 아닌 종목이라 자료가 없습니다.' + add;
    const short = k === 'kr' ? '영업이익: 국내 종목만' : k === 'uniWait' ? '영업이익 수집 대기 중' : k === 'uniErr' ? '영업이익을 받지 못함' : k === 'fail' ? '영업이익 아직 없음' : '영업이익 자료 없음';
    return `<p class="earnnote">${A.qtip(t, 'warn', '영업이익 안내 보기')} <small>${short}</small></p>`; /* 긴 안내는 ! 안에 */
  };
  function renderEarnUi() { // 영업이익(증감 포함) 버튼 표시와 차트 패널을 켜기/끄기 상태에 맞춤
    const eb = document.getElementById('earnBtn'), on = prefs.earnView !== 'off';
    if (eb) { eb.hidden = !curQuarters; eb.classList.toggle('on', on); eb.setAttribute('aria-pressed', String(on)); }
    if (chart) chart.setConfig(Object.assign(curOpts() || {}, { earn: on, chg: on && !!curQuarters }));
    const en = document.getElementById('earnNote'); if (en) en.innerHTML = earnNoteHtml();
  }
  // 분기 실적(DART): 수집된 종목만. 없으면 null
  async function loadQuarters(st) {
    const code = String(st.code || '').trim();
    earnWhy = { kind: 'kr' };
    if (st.market !== 'KR' || !/^[0-9A-Z]{6}$/.test(code)) return null;
    const c = A.collect, info = c && c.status && c.status.stocks && c.status.stocks[code];
    const mine = !!(info && info.fin && (info.fin.ok || /최근에 수집/.test(info.fin.skipped || '')));
    if (mine || !(c && c.loaded && c.status)) { // 자동 수집 종목(또는 상태를 아직 못 읽음): data/fin (10년)
      try { const d = await SM.data.fin(code); if (d && Array.isArray(d.quarters) && d.quarters.length) { earnWhy = null; return d.quarters; } } catch (e) { /* 넓은 수집에서 찾음 */ }
    }
    earnWhy = { kind: info ? 'fail' : 'none', err: info && info.fin && info.fin.error };
    if (info) return null; // 자동 수집 대상인데 재무가 없음
    try { const us = await SM.data.uniStatus(), u = us && us.stocks && us.stocks[code]; // 넓은 수집 종목: data/uni/fin (최근 3년) + data/uni/finh (그 전, 있으면)
      if (u) { earnWhy = { kind: u.fin ? 'uni' : u.finErr ? 'uniErr' : 'uniWait', err: u.finErr };
        if (u.fin) { const d = await SM.data.uniFin(code); if (d && Array.isArray(d.quarters) && d.quarters.length) { earnWhy = null; let old = null; try { old = await SM.data.uniFinOld(code); } catch (e) { /* 과거 실적이 아직 없음 */ } return SM.data.joinQuarters(old && old.quarters, d.quarters); } } } } catch (e) { /* 안내만 */ }
    return null;
  }
  // 이슈(유상증자·무상증자·감자·분할/병합·합병/분할·CB): 수집된 DART 주요사항보고 + 가격에서 감지한 액면분할(보정) 내역
  async function loadEvents(st, ds) {
    const out = [], code = String(st.code || '').trim();
    if (st.market === 'KR' && /^[0-9A-Z]{6}$/.test(code)) { try { const d = await SM.data.events(code); if (d && Array.isArray(d.items)) for (const x of d.items) if (x && x.date && x.kind) out.push({ date: x.date, kind: String(x.kind), label: x.label || x.kind, title: x.title || '' }); } catch (e) { /* 없음 */ } }
    for (const sp of (ds && ds.data && ds.data.splits) || []) out.push({ date: sp.date, kind: '분', label: sp.factor >= 1 ? `액면분할 ${sp.factor}:1` : `액면병합 1:${Math.round(1 / sp.factor)}`, title: '가격 흐름에서 감지(이전 가격·거래량 보정)' });
    return out;
  }
  // 종목 화면이 그려진 뒤 호출: 차트 영역이 있으면 데이터를 읽어 그립니다
  A.mountChart = async (bt) => {
    const host = document.getElementById('chartHost'), card = document.getElementById('chartCard');
    if (!host || !card) { if (chart) { chart.destroy(); chart = null; mountedFor = null; } return; }
    btCtx = bt || null;
    const st = bt ? { market: bt.code ? 'KR' : '', code: bt.code || '', lots: [] } : stockOf();
    if (!st) return;
    const read = document.getElementById('chartRead'), msg = document.getElementById('chartMsg');
    const my = ++loadSeq;
    if (chart) { chart.destroy(); chart = null; }
    msg.innerHTML = '';
    if (!bt && A.fillChartStrat) A.fillChartStrat(st); // 전략 칩·전략 신호(데이터가 없으면 안내만) — 차트와 따로 계산되어 먼저 그려도 됨
    const ds = bt ? bt.ds : A.stockDataset ? await A.stockDataset(st) : null;
    if (my !== loadSeq || !document.getElementById('chartHost')) return; // 그 사이 다른 화면으로 바뀜
    if (!ds) {
      read.innerHTML = '';
      msg.innerHTML = `<p class="hint warn">${ic('alert')} 이 종목의 가격 데이터가 없습니다. ${st.market === 'KR' ? '국내 종목이면 설정 › 자동 수집에서 <b>수집 대상 반영</b>을 하거나, ' : ''}시뮬레이션에서 CSV 파일을 불러와 이 종목에 연결하세요.</p><div class="btns"><button class="btn sm" data-act="simForStock">${ic('lab')}시뮬레이션으로 이동</button></div>`;
      return;
    }
    { const el = document.getElementById('chartName'), nm = bt ? String(ds.name || '').replace(/\s*·\s*자동 수집\s*$/, '') : st.name, cd = bt ? bt.code : st.code; // 차트 옆 종목 이름·코드
      if (el) el.innerHTML = nm ? `<b>${esc(nm)}</b>${cd ? `<small>${esc(cd)}</small>` : ''}` : ''; }
    const target = document.getElementById('chartHost');
    chart = SM.mountStockChart(target, read, Object.assign({ onChange: null, onZoom: saveCount }, bt ? btOpts(bt) : optsFor(st), lookOpts()));
    mountedFor = st.id;
    chart.state.tf = prefs.tf;
    chart.setData(ds.data);
    chart.setMonths(prefs.months); applyCount();
    loadCmp(st, my); // 코스피·코스닥·업종 비교선(데이터는 뒤에서 읽어 붙임)
    earnWhy = null; const quarters = await loadQuarters(st);
    if (my !== loadSeq || !chart) return;
    curQuarters = quarters || null;
    chart.setEarnings(curQuarters || []);
    try { const ev = await loadEvents(st, ds); if (my === loadSeq && chart) chart.setEvents(ev); } catch (e) { /* 이슈 없이 표시 */ }
    if (my !== loadSeq || !chart) return; /* 이슈를 읽는 사이 다른 화면으로 바뀌면 그만둠 */
    renderEarnUi(); if (A.liveKick) A.liveKick(); else if (A.liveTag) A.liveTag();
    const info = chart.state.bars, unit = ds.data.flowUnit === 'krw' ? '금액(원) 단위' : '수량(주) 단위';
    const hasFlow = ['frgn', 'inst', 'indiv'].some((k) => ds.data[k]);
    msg.innerHTML = `<small class="muted">데이터: ${esc(ds.name)} · ${ds.data.d[0]} ~ ${ds.data.d[ds.data.d.length - 1]} (${ds.data.d.length}일)${hasFlow ? ' · 수급 ' + unit : ' · 수급 없음(수급 패널은 숨겨집니다)'}${ds.data.splits && ds.data.splits.length ? ' · 액면분할 보정: ' + ds.data.splits.map((e) => e.date + ' ' + (e.factor >= 1 ? e.factor + '분할' : Math.round(1 / e.factor) + '병합')).join(', ') : ''}${quarters ? ` · 실적(DART) ${quarters[0].ym} ~ ${quarters[quarters.length - 1].ym} ${quarters.length}분기` : ' · 영업이익 패널 없음(차트 위 안내 참고)'}</small>`;
  };

  /* ---------- 비교 지수(코스피·코스닥·업종) ---------- */
  const CMP = [['KOSPI', '코스피', '코스피를 화면 왼쪽 끝에서 종목 가격과 같은 높이로 맞춰 점선으로 겹쳐 봅니다. 캔들이 선 위면 코스피보다 강함'], ['KOSDAQ', '코스닥', '코스닥 지수를 같은 방식으로 겹쳐 봅니다'], ['SECTOR', '업종', '같은 세부 업종(네이버 분류) 시가총액 상위 종목들의 동일 가중 평균을 겹쳐 봅니다']];
  let cmpNote = '', rsBase = 'KOSPI', rsOff = false, hasSec = false;
  const rsPickSync = () => { const b = document.getElementById('rsPickBtn'); if (!b) return; const sec = prefs.rsPick === 'SECTOR' && hasSec; b.hidden = !prefs.rs || rsOff || !hasSec; b.textContent = `기준: ${sec ? '업종' : rsBase === 'KOSDAQ' ? '코스닥' : '코스피'}`; b.setAttribute('aria-label', '지수 대비 패널의 비교 기준 바꾸기 (지금 ' + (sec ? '업종' : '지수') + ')'); };
  async function loadCmp(st, my) {
    const ovs = {}; cmpNote = ''; rsBase = 'KOSPI'; rsOff = !!(st && st.market === 'US');
    const note = document.getElementById('rsNote'); if (note) note.innerHTML = '';
    try { if (A.btMarketLoad) await A.btMarketLoad(); for (const k of ['KOSPI', 'KOSDAQ']) if (SM.market && SM.market[k]) ovs[k] = { d: SM.market[k].d, c: SM.market[k].c }; } catch (e) { /* 지수 없음 */ }
    const code = String((st && st.code) || '').trim(); let sec = null;
    if (/^[0-9A-Z]{6}$/.test(code) && st.market !== 'US') {
      try { const list = await SM.data.stockList(), row = (list || []).find((r) => r && r[0] === code); if (row && row[2] === 'Q') rsBase = 'KOSDAQ'; } catch (e) { /* 목록 없음: 코스피 기준 */ }
      try {
        const mp = await SM.data.sectorMap(), ind = mp && mp.stocks && mp.stocks[code], info = ind && mp.inds && mp.inds[ind];
        if (info) { const csv = await SM.data.sectorCsv(ind), t = csv && SM.splitTable(csv); if (t && !t.error) { const an = SM.analyzeTable(t), r = SM.buildDataset(t, an.cols, { unit: 'shares', useAdj: false }); if (!r.error) { sec = info; ovs.SECTOR = { d: r.data.d, c: r.data.c, name: info.name }; } } }
      } catch (e) { /* 업종 자료 없음 */ }
    }
    if (my !== loadSeq || !chart) return;
    if (sec) cmpNote = `<small class="muted">업종 = ${esc(sec.name)} 시가총액 상위 ${sec.n}종목 동일 가중 평균${sec.members.some(([c]) => c === code) ? '(이 종목 포함)' : ''}</small>`;
    hasSec = !!ovs.SECTOR; chart.setConfig({ ovNote: cmpNote, rs: !!prefs.rs && !rsOff, rsBase, rsPick: prefs.rsPick }); chart.setOverlays(ovs); renderExcess(); rsPickSync();
    const wrap = document.getElementById('cmpBtns'); if (wrap) { const us = st && st.market === 'US'; wrap.hidden = !!us; const sb = wrap.querySelector('[data-v=SECTOR]'); if (sb) { sb.disabled = !ovs.SECTOR; sb.title = ovs.SECTOR ? `업종: ${sec.name} (상위 ${sec.n}종목 평균)` : '이 종목은 아직 업종 지수가 없습니다(다음 자동 수집 뒤 생김)'; } }
  }
  let rsInfo = null;
  function rsHelpOpen() {
    const bn = (rsInfo && rsInfo.bn) || (rsBase === 'KOSDAQ' ? '코스닥' : '코스피'), beta = rsInfo && rsInfo.beta;
    A.openModal(`<h3>지수 대비 · 비교선 · 초과수익</h3>
      <h4 class="cs-h">지수 대비 패널(상대강도)</h4>
      <p>화면 왼쪽 첫 봉에서 종목과 지수가 <b>같이 출발</b>했다고 보고, <b>종목 수익률 − 지수 수익률(%p)</b>을 선 하나로 그립니다. 확대·축소·이동하면 그 화면의 왼쪽 끝이 다시 0이 됩니다.</p>
      <ul class="helpul"><li><b>빨강(0 위)</b> = 지수보다 <b>좋음</b>, <b>파랑(0 아래)</b> = 지수보다 나쁨.</li>
      <li><b>선이 올라가는 구간</b> = 지수를 이기는 중, <b>내려가는 구간</b> = 지는 중.</li>
      <li>패널 위 한 줄 = 보이는 구간 결론(예: 종목 +12% · 코스피 +3% → 9%p 앞섬).</li>
      <li>기준은 소속 시장(코스닥 종목은 코스닥, 나머지 코스피). <b>기준: …</b> 버튼으로 업종과 바꿀 수 있습니다.</li>
      <li>앞서도 종목 자체는 손실일 수 있습니다(지수가 더 많이 빠진 경우) — 패널 위 ‘종목 ±x%’로 확인하세요.</li>
      <li>전략 조건으로도 쓸 수 있습니다: 시장 국면 › ‘상대강도: N일 수익률이 지수보다 X%p’, ‘상대강도 선이 N일 평균 위·아래 / N일 신고가’.</li></ul>
      <h4 class="cs-h">비교선(코스피·코스닥·업종 버튼)</h4>
      <p>지수를 화면 왼쪽 첫 봉에서 종목 가격과 같은 높이로 맞춰 겹쳐 그립니다. 캔들이 선 위면 지수보다 강함. 십자선 값의 %p = 종목 수익률 − 지수 수익률.</p>
      <h4 class="cs-h">초과수익 숫자</h4>
      <ul class="helpul"><li><b>20·60·120일</b>(거래일) 동안 종목 수익률 − ${esc(bn)} 수익률(%p). 화면 범위와 상관없이 최근 기준.</li>
      <li><b>β조정</b> = 종목 수익률 − β × 지수 수익률. 시장이 오를 때 원래 더 많이 오르는 종목의 몫을 빼고 남은 "진짜 초과분".</li>
      <li><b>β</b>${beta != null ? ` = <b>${beta.toFixed(2)}</b>` : ''}: 최근 1년 일간 수익률로 계산. 지수가 1% 움직일 때 이 종목이 평균 몇 % 움직였나(1보다 크면 시장보다 크게 출렁임). 추정값이라 참고용.</li>
      <li><b>업종</b> = 업종 지수 대비 초과수익.</li></ul>
      ${cmpNote ? `<h4 class="cs-h">업종 지수</h4><p>${cmpNote.replace(/<\/?small[^>]*>/g, '')}. 네이버 업종 분류, 매일 자동 수집. 이 종목이 포함되어 있으면 업종 대비 차이가 실제보다 작게 나옵니다.</p>` : ''}
      ${rsInfo && rsInfo.asOf ? `<p class="muted"><small>${esc(rsInfo.asOf)} 종가 기준</small></p>` : ''}
      <div class="btns"><button type="button" class="btn primary" data-act="closeModal">닫기</button></div>`, () => A.closeModal(), true);
  }
  // 초과수익 숫자(20·60·120거래일): 종목 수익률 − 지수 수익률(%p), β 조정 값, 업종 대비
  function renderExcess() {
    const el = document.getElementById('rsNote'); if (!el) return;
    const x = !rsOff && chart && chart.excess ? chart.excess([20, 60, 120]) : null;
    if (!x || !x.rows.length || !x.rows.some((r) => r.mkt)) { el.innerHTML = ''; return; }
    const bn = rsBase === 'KOSDAQ' ? '코스닥' : '코스피', pp = (v) => (v == null ? '-' : `<b class="${v > 0 ? 'upc2' : v < 0 ? 'downc2' : ''}">${v > 0 ? '+' : ''}${v.toFixed(1)}%p</b>`);
    const cells = x.rows.map((r) => `<span class="rsx" title="${r.n}거래일(${esc(r.from)}~${esc(x.asOf)}): 종목 ${(r.sr * 100).toFixed(1)}% · ${bn} ${r.mkt ? (r.mkt.ir * 100).toFixed(1) + '%' : '-'}${r.sec ? ' · 업종 ' + (r.sec.ir * 100).toFixed(1) + '%' : ''}"><small>${r.n}일</small> ${pp(r.mkt && r.mkt.ex)}${r.mkt && r.mkt.exB != null ? ` <small class="muted rsd">β조정 ${pp(r.mkt.exB)}</small>` : ''}${r.sec ? ` <small class="muted rsd">업종 ${pp(r.sec.ex)}</small>` : ''}</span>`).join('');
    rsInfo = { bn, beta: x.beta, asOf: x.asOf };
    el.innerHTML = `<span class="rsh">초과<span class="rsl">수익</span></span>${cells}<button type="button" class="rstog" data-act="chartRsTog" aria-label="β조정·업종 대비 펼치기" title="β조정·업종 대비">${el.classList.contains('open') ? '▴' : '▾'}</button><button type="button" class="rsq" data-act="chartRsHelp" aria-label="상대강도·초과수익 설명" title="설명 보기">ⓘ</button>`;
  }
  /* ---------- 차트 설정(⚙): 선 색·굵기·종류·투명도 ---------- */
  const LINE_T = [['solid', '실선'], ['dash', '점선'], ['dot', '짧은 점선']], LINE_W = [1, 1.5, 2, 2.5, 3];
  const DEF_MA = ['#f59e0b', '#ec4899', '#65a30d', '#0d9488', '#0ea5e9', '#8b5cf6'], DEF_OV = { KOSPI: '#475569', KOSDAQ: '#7c3aed', SECTOR: '#0891b2' };
  function styleRow(key, label, v, opts = {}) {
    const sel = (n, items, cur) => `<select class="inp" name="${key}.${n}">${items.map(([a, b]) => `<option value="${a}" ${String(cur) === String(a) ? 'selected' : ''}>${b}</option>`).join('')}</select>`;
    return `<div class="csrow"><b>${label}</b><input type="color" name="${key}.c" value="${esc(v.c)}" aria-label="${label} 색">${opts.noW ? '<span></span>' : sel('w', LINE_W.map((x) => [x, x + 'px']), v.w)}${sel('t', LINE_T, v.t)}<label class="csa" title="오른쪽일수록 진하게(불투명), 왼쪽일수록 옅게(투명)"><span>진하기</span><input type="range" name="${key}.a" min="0.15" max="1" step="0.05" value="${v.a}"></label>${opts.fill ? `<label class="chk"><input type="checkbox" name="${key}.fill" ${v.fill !== false ? 'checked' : ''}> 안쪽 색</label>` : ''}</div>`;
  }
  function chartStyleOpen() {
    const st = prefs.style || {}, ma = prefs.ma || [];
    const maV = (k) => Object.assign({ c: DEF_MA[k % DEF_MA.length], w: ma[k] >= 20 ? 1.5 : 1, t: 'solid', a: 1 }, (st.ma || [])[k] || {});
    const bbV = Object.assign({ c: '#94a3b8', w: 1.5, t: 'solid', a: 0.9, fill: true }, st.bb || {}), crV = Object.assign({ c: '#334155', t: 'dash', a: 0.55 }, st.cross || {});
    const ovV = (k) => Object.assign({ c: DEF_OV[k], w: 1.5, t: 'dash', a: 0.9 }, (st.ov || {})[k] || {});
    A.openModal(`<h3>⚙ 차트 설정</h3><p class="hint keep">선의 색·굵기·종류·진하기(투명도)를 바꿉니다. 이 기기에 저장되고 모든 종목 차트에 같이 적용됩니다.</p>
      <h4 class="cs-h">이동평균선</h4>${ma.map((p, k) => styleRow('ma' + k, p + '일', maV(k))).join('') || '<p class="muted">켜진 이동평균선이 없습니다(지표 · 패널 설정).</p>'}
      <h4 class="cs-h">볼린저 밴드</h4>${styleRow('bb', '밴드', bbV, { fill: true })}
      <h4 class="cs-h">비교 지수</h4>${CMP.map(([k, t]) => styleRow('ov' + k, t, ovV(k))).join('')}
      <h4 class="cs-h">십자선</h4>${styleRow('cross', '십자선', crV, { noW: true })}
      <div class="btns"><button type="button" class="btn" data-act="chartStyleReset">기본값으로</button><button type="button" class="btn" data-act="closeModal">취소</button><button class="btn primary" type="submit">적용</button></div>`, (fd) => {
      const g = (key, def) => { const o = { c: fd.get(key + '.c') || def.c, t: fd.get(key + '.t') || def.t, a: +fd.get(key + '.a') || def.a }; if (fd.get(key + '.w') != null) o.w = +fd.get(key + '.w') || def.w; if (key === 'bb') o.fill = fd.get('bb.fill') === 'on'; return o; };
      prefs.style = { ma: ma.map((p, k) => g('ma' + k, maV(k))), bb: g('bb', bbV), ov: Object.fromEntries(CMP.map(([k]) => [k, g('ov' + k, ovV(k))])), cross: g('cross', crV) };
      savePrefs(); A.closeModal(); const o = curOpts(); if (chart && o) chart.setConfig(o); A.toast && A.toast('차트 설정을 적용했습니다');
    }, true);
  }
  const setOn = (btn) => { btn.parentNode.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === btn)); };
  Object.assign(A.handlers, {
    chartCmp: (el) => { const k = el.dataset.v; prefs.cmp = Object.assign({}, prefs.cmp, { [k]: !(prefs.cmp && prefs.cmp[k]) }); savePrefs(); el.classList.toggle('on', prefs.cmp[k]); el.setAttribute('aria-pressed', String(prefs.cmp[k])); const o = curOpts(); if (chart && o) chart.setConfig(o); },
    chartStyle: () => chartStyleOpen(),
    chartOptsTog: () => { /* ⚙ 옵션 펼치기(이 기기에 기억) */
      const box = document.getElementById('chartOpts'), b = document.getElementById('chartOptsBtn'); if (!box) return;
      const on = box.hidden; box.hidden = !on; if (b) { b.classList.toggle('on', on); b.setAttribute('aria-expanded', String(on)); }
      try { localStorage.setItem(OPTS_KEY, on ? '1' : ''); } catch (e) { /* 저장 불가 */ }
    },
    sideFold: () => A.sideFoldToggle(),
    chartRsHelp: () => rsHelpOpen(),
    chartRsPick: () => { prefs.rsPick = prefs.rsPick === 'SECTOR' ? 'IDX' : 'SECTOR'; savePrefs(); if (chart) chart.setConfig({ rsPick: prefs.rsPick }); rsPickSync(); },
    chartRsTog: (el) => { const n = document.getElementById('rsNote'); if (!n) return; const o = n.classList.toggle('open'); el.textContent = o ? '▴' : '▾'; }, // 모바일: β조정·업종 대비 펼치기
    chartReadTog: (el) => { const r = document.getElementById('chartRead'); if (!r) return; const o = r.classList.toggle('open'); el.textContent = o ? '접기 ▴' : '더보기 ▾'; try { localStorage.setItem('stockmgr.readOpen', o ? '1' : ''); } catch (e) { /* 저장 불가 */ } }, // 모바일: 십자선 값 두 번째 줄부터
    chartStyleReset: () => { prefs.style = {}; savePrefs(); A.closeModal(); const o = curOpts(); if (chart && o) chart.setConfig(o); A.toast && A.toast('차트 선 모양을 기본값으로 되돌렸습니다'); },
    chartPanel: (el) => { // 수급·거래량·영업이익 패널 켜기/끄기(설정에 저장)
      const k = el.dataset.v;
      if (k === 'earn') { const on = prefs.earnView === 'off'; prefs.earnView = on ? 'line' : 'off'; prefs.chg = on; savePrefs(); renderEarnUi(); return; }
      if (k !== 'flow' && k !== 'vol' && k !== 'rs') return;
      prefs[k] = !prefs[k]; savePrefs(); el.classList.toggle('on', prefs[k]); el.setAttribute('aria-pressed', String(prefs[k]));
      const o = curOpts(); if (chart && o) chart.setConfig(o); if (k === 'rs') rsPickSync();
    },
    chartZoomSel: () => { // 켜 두고 차트를 드래그: 오른쪽→왼쪽 확대, 왼쪽→오른쪽 원래 화면(한 번 쓰면 꺼짐)
      if (!chart) return; const b = document.getElementById('zoomBtn'), on = !chart.state.zoomSel; chart.setZoomMode(on);
      if (b) { b.classList.toggle('on', on); b.textContent = on ? '→ 확대 · ← 원래대로' : '구간 확대'; }
    },
    chartTf: (el) => { if (!chart) return; prefs.tf = el.dataset.v; savePrefs(); setOn(el); chart.setTf(prefs.tf); applyCount(); },
    chartMonths: (el) => { if (!chart) return; prefs.months = +el.dataset.v; if (prefs.cnt) delete prefs.cnt[chart.state.tf]; savePrefs(); setOn(el); chart.setMonths(prefs.months); }, // 기간 버튼을 누르면 그 기간이 새 기본(기억한 봉 개수는 지움)
    chartFull: () => {
      const card = document.getElementById('chartCard');
      if (!card || !chart) return;
      const on = !card.classList.contains('chart-full');
      card.classList.toggle('chart-full', on); document.body.classList.toggle('chart-fullbody', on);
      const b = card.querySelector('[data-act=chartFull]'); if (b) b.lastChild.textContent = on ? '닫기' : '전체 화면';
      chart.setConfig({ full: on });
      if (on) { try { history.pushState({ chartFull: 1 }, ''); } catch (e) { /* 무시 */ } }
    },
  });
  // 전체 화면에서 뒤로가기·Esc로 닫기
  function closeFull() { const card = document.getElementById('chartCard'); if (card && card.classList.contains('chart-full')) A.handlers.chartFull(); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeFull(); });
  window.addEventListener('popstate', closeFull);
  window.addEventListener('resize', () => { if (chart) chart.redraw(); });

  // 지표·패널 설정 입력
  document.addEventListener('change', (e) => {
    const el = e.target, k = el && el.dataset && el.dataset.chartopt;
    if (!k) return;
    if (k === 'bbOn' || k === 'earnStep' || k === 'events') prefs[k] = el.checked;
    else if (k === 'ma') { const v = parseMa(el.value); prefs.ma = v.length ? v : DEF.ma; el.value = prefs.ma.join(', '); }
    else if (k === 'bbN') { prefs.bbN = Math.max(2, Math.min(200, Math.round(+el.value) || DEF.bbN)); el.value = prefs.bbN; }
    else if (k === 'bbK') { prefs.bbK = Math.max(0.5, Math.min(5, +el.value || DEF.bbK)); el.value = prefs.bbK; }
    savePrefs();
    const o = curOpts();
    if (chart && o) chart.setConfig(o);
  });
  // 시뮬레이션 결과 등에서 차트를 특정 날짜(구간)로 옮김. scroll이면 차트가 화면에 보이게 스크롤
  A.chartFocus = (from, to, opt) => { if (!chart) return false; const ok = chart.focusRange(from, to, opt); if (ok && opt && opt.scroll) { const c = document.getElementById('chartCard'); if (c && c.scrollIntoView) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); } return ok; };
  A.chartRange = (from, to) => { if (chart) chart.setRange(from, to); }; // 재생 구간(S~E) 음영
  // S·E 지정 등: which('s'|'e'|null)를 주면 다음 한 번 누른 봉의 날짜를 cb(date, which)로 돌려줌. null이면 취소
  A.chartPick = (which, cb, msg) => {
    const host = document.getElementById('chartHost'); if (!chart) return false;
    const clear = () => { const h = document.getElementById('chartHost'); if (h) { h.classList.remove('picking'); h.removeAttribute('data-pick'); } };
    if (!which) { chart.setPickMode(null); clear(); return true; }
    chart.setPickMode(which, (d, w) => { clear(); cb && cb(d, w); });
    if (host) { host.classList.add('picking'); host.setAttribute('data-pick', msg || '차트에서 날짜를 누르세요'); }
    return true;
  };
  A.chartCrossDate = () => { if (!chart) return null; const st = chart.state; return st.cross != null && st.bars ? st.bars.d[st.cross] : st.lastCrossDate || null; }; // 십자선(없으면 마지막으로 가리킨 날짜)
  A.chartReveal = (date) => { if (chart) chart.setReveal(date); }; // 시뮬레이션 재생: date까지만 표시(null이면 전체)
  A.chartSetTf = (tf) => { if (!chart) return; prefs.tf = tf; savePrefs(); chart.setTf(tf); };
  A._chart = () => chart; // 테스트용
  A._chartPrefs = () => prefs; // 테스트용
})(typeof globalThis !== 'undefined' ? globalThis : this);
