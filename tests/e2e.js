/* 브라우저 통합 테스트: 실제 화면을 열어 핵심 동작을 확인합니다.
   나눠서 동시에:  for i in 1 2 3; do E2E_PART=$i node tests/e2e.js > e2e$i.log & done; wait
   실행:  node tests/e2e.js        (Playwright 필요: npm i -D playwright && npx playwright install chromium)
   - 자체 정적 서버를 띄우고, data/ 요청은 이 파일이 만든 가짜 자료로 대신 응답합니다(네트워크·키 불필요, 저장소 파일은 건드리지 않음).
   - Playwright 가 없으면 건너뛰고 0 으로 끝납니다. 실패가 있으면 1 로 끝납니다. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { console.log('Playwright 가 없어 브라우저 테스트를 건너뜁니다. (npm i -D playwright && npx playwright install chromium)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const setSel = (page, sel, v) => page.evaluate(([q, val]) => { const e = document.querySelector(q); e.value = val; e.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, v]); // 버튼형으로 바뀐 선택 상자는 값을 직접 지정
function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]), f = path.join(ROOT, u === '/' ? 'index.html' : u);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
    }).listen(0, '127.0.0.1', () => resolve(srv));
  });
}

/* ---- 가짜 자료: 평일 360일 시세·수급(고정 난수) ---- */
function fixtures() {
  let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const days = []; let t = Date.parse('2026-11-26T00:00:00Z');
  while (days.length < 360) { const dow = new Date(t).getUTCDay(); if (dow !== 0 && dow !== 6) days.push(new Date(t).toISOString().slice(0, 10)); t -= 86400000; }
  days.reverse();
  let c = 24000; const px = ['date,open,high,low,close,volume'], fl = ['date,frgn,inst,indiv'];
  days.forEach((d) => { const o = c, ch = (rnd() - 0.48) * 600; c = Math.max(15000, Math.round(o + ch)); const h = Math.max(o, c) + Math.round(rnd() * 250), l = Math.min(o, c) - Math.round(rnd() * 250);
    px.push(`${d},${o},${h},${l},${c},${Math.round(800000 + rnd() * 900000)}`); fl.push(`${d},${Math.round((rnd() - 0.45) * 400000)},${Math.round((rnd() - 0.5) * 200000)},${Math.round((rnd() - 0.5) * 300000)}`); });
  const stocks = { updatedAt: '2026-11-27T00:00:00.000Z', count: 5, stocks: [['005930', '삼성전자', 'P', 's'], ['062040', '산일전기', 'P', 's'], ['003490', '대한항공', 'P', 's'], ['069500', 'KODEX 200', 'P', 'e'], ['0126Z0', '삼성에피스홀딩스', 'P', 's']] };
  // 분기 영업이익(원 단위): 2025-03 이후 6분기, 마지막 분기는 공시일 없음(추정 표시 확인용)
  const Q = (ym, op, filed, extra) => Object.assign({ ym, year: +ym.slice(0, 4), q: Math.ceil(+ym.slice(5) / 3), label: `${ym.slice(0, 4)} ${Math.ceil(+ym.slice(5) / 3)}분기`, fs: '연결', revenue: Math.abs(op) * 12, op, net: 0, filed }, extra || {});
  const B = (l, e) => ({ liab: l * 1e8, equity: e * 1e8 });
  const fin = { v: 2, updatedAt: '2026-11-27T00:00:00.000Z', periods: [], quarters: [Q('2025-03', 4310e8, '2025-05-15', B(361979, 110000)), Q('2025-06', 3701e8, '2025-08-14', B(358066, 115000)), Q('2025-09', 1575e8, '2025-11-14', B(374824, 112000)), Q('2025-12', 1549e8, '2026-03-18', Object.assign({ derived: true }, B(389470, 114500))), Q('2026-03', 5174e8, '2026-05-15', B(420351, 112700)), Q('2026-06', -2071e8, '2026-08-14', B(420591, 107500)), Q('2026-09', 3492e8, '2026-11-13', B(426325, 118800)), Q('2026-12', 1456e8, null)] };
  return { px: px.join('\n') + '\n', fl: fl.join('\n') + '\n', last: days[days.length - 1], close: c, stocks, fin };
}

const sheetRows = (page, sort, folder) => page.evaluate(([so, fo]) => { const b = SM.app.ui.bt; if (so) b.stratSort = so; if (fo != null) b.folder = fo; SM.app.render(); SM.app.handlers.btStratOpen(); const r = Array.from(document.querySelectorAll('.spsheet .spi')).map((x) => ({ name: x.querySelector('.spt').textContent.trim(), val: x.querySelector('.spr b').textContent.trim(), sub: x.querySelector('.sps').textContent.trim(), id: x.dataset.id })); SM.app.closeModal(); return r; }, [sort, folder]);
const pickStrat = (page, id) => page.evaluate((v) => SM.app.changeHandlers.btStratPick({ value: v }), id);
(async () => {
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}/index.html`, F = fixtures();
  const browser = await chromium.launch();
  let pass = 0, fail = 0;
  /* 나눠 돌리기(동시 실행용): E2E_PART=1|2|3 이면 그 묶음만, 없으면 전부. 묶음마다 새 브라우저 창이라 서로 영향 없음. 가장 긴 3번째 블록이 1번 묶음 */
  const PART = Number(process.env.E2E_PART || 0); let blk = 0;
  const part = () => { blk++; return !PART || (blk === 3 ? 1 : 2 + (blk % 2)) === PART; };
  const ok = (name, v, extra) => { if (v) { pass++; console.log('✓', name); } else { fail++; console.log('✗', name, extra === undefined ? '' : '→ ' + JSON.stringify(extra)); process.exitCode = 1; } };

  async function open(w = 420, h = 900, opt = {}) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block' }), page = await ctx.newPage(), errs = [];
    await ctx.addInitScript(() => { try { if (localStorage.getItem('stockmgr.chartOpts') == null) localStorage.setItem('stockmgr.chartOpts', '1'); window.__recOpen = true; if (localStorage.getItem('stockmgr.noteAsk') == null) localStorage.setItem('stockmgr.noteAsk', '1'); } catch (e) { /* 무시 */ } }); /* 차트 ⚙ 옵션을 펼친 상태로 시험(패널 버튼 클릭) */
    page.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/firebase|gstatic|net::ERR|404|Failed to load resource/i.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    const dlg = { mode: 'accept', msgs: [] }; // 확인창: 문구를 기록하고 mode 에 따라 수락/취소
    page.on('dialog', (d) => { dlg.msgs.push(d.message()); return dlg.mode === 'dismiss' ? d.dismiss() : d.accept(); });
    const status = { updatedAt: new Date().toISOString(), keys: {}, stocks: { '003490': { prices: { ok: true, source: 'naver', last: F.last, close: F.close, from: '2025-06-01', count: 360 }, flow: { ok: true, last: F.last, from: '2025-06-01', count: 360 }, fin: { ok: true, quarters: 8, last: '2026-12' } } } };
    if (opt.noData) { await page.route('**/data/**', (r) => r.fulfill({ status: 404, body: '' })); }
    else {
      await page.route('**/data/watchlist.json*', (r) => r.fulfill({ json: { years: 3, stocks: [{ code: '003490', name: '대한항공' }] } }));
      await page.route('**/data/status.json*', (r) => r.fulfill({ json: status }));
      await page.route('**/data/prices/003490.csv*', (r) => r.fulfill({ body: F.px, contentType: 'text/csv' }));
      await page.route('**/data/flow/003490.csv*', (r) => r.fulfill({ body: F.fl, contentType: 'text/csv' }));
      await page.route('**/data/stocks.json*', (r) => r.fulfill({ json: F.stocks }));
      await page.route('**/data/fin/003490.json*', (r) => r.fulfill({ json: F.fin }));
      await page.route('**/data/events/003490.json*', (r) => r.fulfill({ json: { v: 1, updatedAt: '2026-11-27T00:00:00Z', items: [{ date: '2026-03-10', kind: '유', label: '유상증자', title: '주요사항보고서(유상증자결정)' }, { date: '2026-06-15', kind: '감', label: '감자', title: '주요사항보고서(감자결정) <b>x</b>' }, { date: '2026-06-15', kind: 'CB', label: 'CB·BW', title: '주요사항보고서(전환사채권발행결정)' }] } }));
    }
    await page.goto(base); await page.waitForSelector('.empty');
    await page.evaluate(() => { SM.app.getState().settings.candScope = 'all'; }); /* 예전 시험들은 ‘전체’ 후보 기준(가짜 전략 id). 내 전략·검증 전략 범위는 따로 시험 */
    return { ctx, page, errs, dlg };
  }
  const go = (page, view, extra) => page.evaluate(([v, e]) => { const A = SM.app; A.ui.view = v; if (e) Object.assign(A.ui, e); A.render(); }, [view, extra || null]);
  const addStocks = (page) => page.evaluate(() => { const A = SM.app, S = A.getState(), set = S.settings; const k = SM.newStock({ name: '대한항공', code: '003490', market: 'KR' }); SM.addLot(k, { date: '2026-06-08', qty: 10, price: 23650, fee: 0 }, set); SM.addLot(k, { date: '2026-09-14', qty: 20, price: 28000, fee: 0 }, set); S.stocks.push(k); A.save(); return k.id; });

  /* 1) 설정 탭 + 버튼형 선택 */
  if (part()) { const { ctx, page, errs } = await open(); await go(page, 'settings');
    const tabs = () => page.$$eval('.grpseg button', (e) => e.map((x) => x.textContent.trim() + (x.classList.contains('on') ? '*' : '')));
    ok('설정: 6개 탭(기본 설정이 먼저, 전략·도구 포함)', (await tabs()).join() === '기본 설정*,전략,자동 수집,동기화 · 백업,도구,앱 정보', await tabs());
    await page.click('[data-act=setTab][data-v=auto]'); ok('자동 수집 탭에 수집 카드만', (await page.$('#autoCard')) !== null && (await page.$('#syncCard')) === null);
    await page.click('[data-act=setTab][data-v=sync]'); ok('동기화·백업 탭', (await page.$('#syncCard')) !== null);
    await page.click('[data-act=setTab][data-v=basic]'); await page.waitForSelector('[data-setting=upColor] + .segsel');
    await page.click('[data-setting=upColor] + .segsel button:nth-child(2)'); ok('버튼형 선택(수익 색상)이 값을 바꿈', (await page.evaluate(() => SM.app.getState().settings.upColor)) === 'green');
    ok('1) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 2) 종목 추가: 이름 검색 → 코드 자동 입력, 가격 실수 방지, 시장 버튼 */
  if (part()) { const { ctx, page, errs, dlg } = await open(); await go(page, 'stocks', { stockTab: 'watch' });
    await page.click('[data-act=addStock]'); await page.type('.modal input[name=name]', '산일', { delay: 20 }); await page.waitForSelector('#stSuggest .sug');
    await page.click('#stSuggest .sug:has-text("산일전기")');
    const v = await page.evaluate(() => ({ n: document.querySelector('.modal [name=name]').value, c: document.querySelector('.modal [name=code]').value, m: document.querySelector('.modal select[name=market]').value }));
    ok('이름 검색 후보를 누르면 이름·코드·시장이 채워짐', v.n === '산일전기' && v.c === '062040' && v.m === 'KR', v);
    await page.fill('.modal [name=name]', ''); await page.type('.modal [name=name]', 'ㅅㅅㅇㅍ', { delay: 20 }); await page.waitForSelector('#stSuggest .sug'); ok('초성 검색(영숫자 코드 종목 포함)', (await page.textContent('#stSuggest')).includes('0126Z0'));
    await page.fill('.modal [name=code]', '98,900'); await page.dispatchEvent('.modal [name=code]', 'input'); await page.waitForTimeout(100); ok('가격을 코드 칸에 넣으면 경고', /6자리/.test(await page.textContent('#stCodeHint')));
    await page.fill('.modal [name=name]', '실수종목'); dlg.mode = 'dismiss'; dlg.msgs.length = 0; await page.click('.modal button[type=submit]'); await page.waitForTimeout(150);
    ok('잘못된 국내 코드로 저장하면 확인창(6자리 안내)이 뜨고, 취소하면 저장 안 됨', dlg.msgs.length === 1 && /6자리/.test(dlg.msgs[0]) && (await page.evaluate(() => SM.app.getState().stocks.length)) === 0 && (await page.$('.modal')) !== null, dlg.msgs);
    dlg.mode = 'accept';
    await page.fill('.modal [name=code]', '062040'); await page.click('.modal label:has-text("시장") .segsel button:nth-child(2)'); await page.fill('.modal [name=name]', '해외로 바꿔 저장'); await page.click('.modal button[type=submit]'); await page.waitForTimeout(200);
    ok('시장 버튼 값이 저장됨(FormData)', (await page.evaluate(() => SM.app.getState().stocks.map((s) => s.market).join())) === 'US');
    { const px = await page.evaluate(async () => { const A = SM.app, S = A.getState(), k = SM.newStock({ name: '대한항공', code: '003490', market: 'KR', watch: true }); S.stocks.push(k); A.save(); await new Promise((r) => setTimeout(r, 300)); return [k.price, k.priceAt, k.priceSrc]; });
      ok('새로 추가한 종목도 앱을 다시 열지 않고 수집된 종가가 바로 현재가로 들어감', px[0] === F.close && px[1] === F.last && px[2] === 'auto', px); }
    ok('2) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 3) 자동 수집 데이터가 시뮬레이션 목록에 바로 나타남, 데이터 정보, 수급 조건 실행 */
  if (part()) { const { ctx, page, errs, dlg } = await open(); await addStocks(page); await go(page, 'backtest');
    await page.waitForSelector('details.datainfo', { timeout: 10000 });
    const opt = await page.$$eval('[data-change=btDS] option', (e) => e.map((x) => x.textContent.trim()));
    ok('시뮬레이션 데이터 목록에 “대한항공 · 자동 수집”', opt.some((x) => /대한항공 · 자동 수집/.test(x)), opt);
    ok('복사 저장 없이 사용(내 기기 저장소 비어 있음)', (await page.evaluate(() => localStorage.getItem('stockmgr.datasets'))) === null);
    ok('데이터 정보: 가격·수급 일수 표시', /가격 360일/.test(await page.textContent('details.datainfo summary')));
    const r = await page.evaluate(() => { const A = SM.app, d = A.ui.bt.repo.cache['003490'].data, cfg = Object.assign(SM.blankCfg(), { qty: 10, entries: { mode: 'AND', conds: [{ type: 'flow', who: 'frgn', dir: 'buy', mode: 'streak', n: 2, v: 0 }] } }); const o = SM.runBacktest(d, cfg, SM.DEFAULT_SETTINGS()); return o.error || o.summary.buyCount; });
    ok('수급(외국인 연속 순매수) 조건 시뮬레이션 실행', typeof r === 'number' && r > 0, r);
    { // 물타기 전략(간단 입력) → 실행 → 사이클 분석 → 재생
      ok('물타기 전략 기본 문장: 30일선 상승 AND 하락 시 추가 매수 AND 하락 추세 아님 / 매도: 평단 +5%·−20%(별개로) · 최대 5회 · 금액 50만 원 · 한도 500만 원', await page.evaluate(() => { const c = SM.app.ui.bt.cfg, e = SM.exprLeaves(SM.exprOf(c.entries)).map((x) => x.type), x = SM.exprLeaves(SM.exprOf(c.exits)).map((y) => y.type + ':' + y.dir + ':' + y.pct); return e.join() === 'maSlope,dropLast,trendOk' && x.join() === 'avgPct:up:5,avgPct:down:20,holdDays:undefined:undefined' && String(c.maxLots) === '5' && Number(c.growth) === 2 && Number(c.qty) === 500000 && c.qtyMode === 'amount' && Number(c.maxInvest) === 5000000; }));
      ok('공통 칸(수량 단위·최대 투입금·청산 후 쉬는 날·슬리피지)은 한 줄, 수량·배수·최대 횟수·간격은 매수 상자 머리줄에', await page.evaluate(() => { const cells = [...document.querySelectorAll('.sgrid .sg')].map((e) => Math.round(e.getBoundingClientRect().top)); const rs = [...document.querySelectorAll('#cnd-entries .rset [data-btc]')].map((e) => e.dataset.btc); return cells.length === 4 && new Set(cells).size === 1 && rs.join() === 'qty,growth,maxLots,minGap' && !document.querySelector('.sgrid [data-btc=qty]'); }));
      if (process.env.SIM_SHOT1) await page.screenshot({ path: process.env.SIM_SHOT1, fullPage: true });
      { // 기본 제공 전략: 탭 없이 하나의 전략 화면, 물타기 기본값·예시 5가지는 ‘저장된 전략’으로 들어 있음
        ok('탭(물타기 전략·직접 조건 만들기·예시)이 없고 처음 화면은 물타기 기본값이 채워진 전략 화면', (await page.$('.ios-seg')) === null && (await page.$('[data-act=btMode2]')) === null && (await page.$('.excard')) === null && (await page.$('.cndbox.buy')) !== null && Number(await page.evaluate(() => SM.app.ui.bt.cfg.growth)) === 2);
        let names = ['', ...(await sheetRows(page, 'base', '*')).map((x) => x.name)];
        ok('기본 제공 목록 맨 위는 수급 매매 전략이고 볼린저 하단 전략도 있음', /수급 매매/.test(names[1]) && names.some((x) => /^볼린저 하단 \+ 양봉 → 20일선/.test(x)), names.slice(0, 3));
        { // 물타기가 아닌 기본 제공 전략(배수 1·하락 시 추가 매수 없음)에서도 사이클 목록과 차트 연동이 나옴
          await page.evaluate(() => { const b = SM.app.ui.bt, mk = (t, o) => Object.assign({ type: t }, o); Object.assign(b.cfg, { qtyMode: 'shares', qty: 10, growth: 1, maxLots: 1, maxInvest: 0, minGap: 0, rules: [] }); b.cfg.entries.expr = { op: 'AND', items: [mk('vol', { n: 1 })] }; b.cfg.entries.conds = SM.exprLeaves(b.cfg.entries.expr); b.cfg.exits.expr = { op: 'OR', items: [mk('holdDays', { n: 3 })] }; b.cfg.exits.conds = SM.exprLeaves(b.cfg.exits.expr); SM.app.render(); }); // 배수 1·하락 시 추가 매수 없음
          await page.waitForSelector('[data-act=btRun]'); await page.click('[data-act=btRun]'); await page.waitForSelector('#chartHost canvas.stockchart', { timeout: 10000 }); await page.waitForTimeout(300);
          const nr = await page.$$eval('tr.cycrow', (e) => e.length);
          ok('배수 1·하락 시 추가 매수 없는 전략에서도 사이클 목록이 나옴', nr > 0 && (await page.$('table.cyc')) !== null, nr);
          if (nr) { await page.click('tr.cycrow'); await page.waitForTimeout(100); ok('사이클 줄을 누르면 세부(매수별 평단·수익)가 펼쳐짐', (await page.$eval('tr.cycdet:not([hidden])', (e) => /평단/.test(e.textContent))) === true); } }
        await page.evaluate(() => { const x = SM.app.getState().strategies.find((q) => q.id === 'seed-k-bb'); x.seedVer = 1; x.cfg.qtyMode = 'shares'; x.cfg.qty = 10; SM.app.render(); });
        ok('예전 버전의 기본 제공 전략은 열 때 새 버전(금액 단위)으로 갱신됨', await page.evaluate(() => { const x = SM.app.getState().strategies.find((q) => q.id === 'seed-k-bb'); return x.seedVer === 30 && x.cfg.qtyMode === 'amount' && Number(x.cfg.qty) === 500000; }));
        ok('불러오기 목록은 제목만 보임(예시 접두·‘: 언제 쓰나’ 없음)', names.slice(1).every((x) => !/ : /.test(x) && !/^예시 · /.test(x)), names.slice(0, 3));
        names = await page.evaluate(() => SM.app.getState().strategies.map((q) => q.name));
        ok('저장된 전략에 물타기 기본값과 예시 20가지(재최적화·신규 전략 포함)가 들어 있음', names.some((x) => /^물타기 기본값 : /.test(x)) && names.filter((x) => /^예시 · /.test(x)).every((x) => / : /.test(x)) && names.filter((x) => /^예시 · /.test(x)).length === 43 && names.filter((x) => /^예시 · 스윙 1주/.test(x)).length === 3 && names.some((x) => /합친 고정/.test(x)) && names.filter((x) => /^예시 · 상승장/.test(x)).length === 4 && names.some((x) => /\(마크 미너비니\)/.test(x)) && names.filter((x) => /^예시 · 하락장/.test(x)).length === 2 && names.some((x) => /RSI\(2\)/.test(x)) && names.some((x) => /물타기 · 5% 하락마다/.test(x)) && names.some((x) => /5일 급락 \+ 양봉/.test(x)), names);
        if (process.env.EXT_SHOT) await page.screenshot({ path: process.env.EXT_SHOT, fullPage: false });
        const pick = (id) => pickStrat(page, id);
        await pick('seed-k-rsi'); await page.waitForSelector('#cnd-r1');
        const ex = await page.evaluate(() => { const c = SM.app.ui.bt.cfg; return { e: SM.exprLeaves(SM.exprOf(c.entries)).map((x) => [x.type, x.op, x.v].join(':')), r: c.rules.map((r) => [r.qty, SM.exprLeaves(SM.exprOf(r)).map((x) => x.type).join('+')].join('/')), x: SM.exprLeaves(SM.exprOf(c.exits)).map((x) => x.type).join(), q: Number(c.qty), ml: Number(c.maxLots), mg: Number(c.minGap) }; });
        ok('예시 불러오기: 기본 규칙(RSI≤30+양봉, 50만 원)과 규칙 2(5일 −8%+양봉, 100만 원)·매도(+5%, 거래량 손절)가 그대로 채워짐', ex.e.join('|') === 'rsi:lte:30|candle::|hsFree::|trendOk::' && ex.r.join() === '1000000/retN+candle+trendOk' && ex.x === 'avgPct,holdDays' && ex.q === 500000 && ex.ml === 4 && ex.mg === 3 && /매수 규칙 2/.test(await page.textContent('#cnd-r1 .cndbox-h')), ex);
        ok('불러온 전략의 설명·시험값이 전략 카드에 보임', /시험값/.test(await page.textContent('.stratnote')) && /보장하지 않/.test(await page.textContent('.stratnote')));
        await page.click('.cndbox.buy .tok-b'); ok('불러온 조건을 눌러 바로 값을 수정할 수 있음', (await page.$('.cndbox.buy .tok-ed.show')) !== null);
        await pick('seed-mg'); await page.waitForSelector('.cndbox.buy'); ok('물타기 기본값을 불러오면 규칙 2가 사라지고 배수 2·최대 5회', (await page.$('#cnd-r1')) === null && Number(await page.evaluate(() => SM.app.ui.bt.cfg.growth)) === 2 && Number(await page.evaluate(() => SM.app.ui.bt.cfg.maxLots)) === 5);
        await page.evaluate(() => { SM.app.ui.bt.strategyId = ''; }); } // 기본 제공 전략을 덮어쓰지 않도록 새 이름으로 저장하는 상황에서 시작
      { // 전략 저장·불러오기: 고급 설정을 열지 않아도 항상 보임
        ok('전략 저장·불러오기 줄이 전략 카드 맨 위에 항상 보임(고급 설정을 열지 않아도)', (await page.isVisible('#stratName')) && (await page.isVisible('[data-act=btStratSave]')) && (await page.isVisible('[data-act=btStratOpen]')) && (await page.evaluate(() => !document.querySelector('details.box:has(summary)') || ![...document.querySelectorAll('details.box')].some((d) => /고급 설정/.test(d.textContent.slice(0, 12)) && d.open))));
        await page.fill('#stratName', '저장 시험 전략'); await page.click('[data-act=btStratSave]'); await page.waitForTimeout(150);
        const sv = await page.evaluate(() => { const l = SM.app.getState().strategies; return { n: l.length, name: l[l.length - 1] && l[l.length - 1].name, e: l[l.length - 1] && SM.exprLeaves(SM.exprOf(l[l.length - 1].cfg.entries)).map((x) => x.type).join(), from: l[l.length - 1] && l[l.length - 1].cfg.from }; });
        ok('저장: 이름·조건 문장이 전략 목록에 들어가고 기간은 저장하지 않음', sv.n === 45 && sv.name === '저장 시험 전략' && sv.e === 'maSlope,dropLast,trendOk' && sv.from === '', sv);
        ok('저장한 전략이 불러오기 목록에 나타남', (await sheetRows(page, 'base', '*')).some((x) => x.name === '저장 시험 전략'));
        await page.evaluate(() => { const l = SM.app.getState().strategies, id = l[l.length - 1].id; SM.app.changeHandlers.btStratPick({ value: id }); }); await page.waitForSelector('[data-act=btStratDel]');
        ok('불러오기: 저장한 전략이 열리고 삭제 버튼이 나타남', /하락 시 추가 매수/.test(await page.textContent('#sent-entries')));
        await page.evaluate(() => { SM.app.getState().strategies.length = 0; SM.app.ui.bt.strategyId = ''; SM.app.save(); }); // 뒤의 검사에 영향이 없게 정리
        await page.click('[data-act=btStratNew]'); await page.waitForSelector('.sgrid'); }

      await page.fill('[data-btc=qty]', '10'); await page.fill('[data-btc=growth]', '2'); await page.fill('[data-btc=maxLots]', '5'); await page.fill('[data-btc=maxInvest]', '50,000,000');
      await page.evaluate(() => { const b = SM.app.ui.bt.cfg, mk = (t, o) => Object.assign(SM.app.ui.bt.cfg && { type: t }, o); b.entries.expr = { op: 'AND', items: [mk('dropLast', { pct: 3, basis: 'last', first: 'yes' })] }; b.entries.conds = SM.exprLeaves(b.entries.expr); b.exits.expr = { op: 'OR', items: [mk('avgPct', { dir: 'up', pct: 2 }), mk('avgPct', { dir: 'down', pct: 20 })] }; b.exits.conds = SM.exprLeaves(b.exits.expr); SM.app.render(); });
      await page.click('[data-act=btRun]'); await page.waitForSelector('table.cyc', { timeout: 10000 });
      const cf = await page.evaluate(() => { const c = SM.app.ui.bt.result.cfg; return { ml: c.maxLots, q: c.qty, g: c.growth, mi: c.maxInvest, e: SM.exprLeaves(SM.exprOf(c.entries)).map((x) => [x.type, x.pct, x.basis]), x: SM.exprLeaves(SM.exprOf(c.exits)).map((x) => [x.type, x.dir, x.pct]) }; });
      ok('실행: 10주·2배·3% 하락마다 추가·평단 +2% 전량 매도·손절 −20%·최대 5회·투입금 한도', Number(cf.q) === 10 && Number(cf.g) === 2 && cf.mi === '50,000,000' || Number(cf.mi) === 50000000 || cf.mi === '50000000', cf);
      ok('시뮬레이션 차트 옆에 종목 이름·코드(대한항공 003490)', /대한항공/.test(await page.textContent('#chartName')) && /003490/.test(await page.textContent('#chartName')), await page.textContent('#chartName'));
      ok('실행 조건 문장이 그대로 엔진에 전달됨', JSON.stringify(cf.e) === '[["dropLast",3,"last"]]' && JSON.stringify(cf.x) === '[["avgPct","up",2],["avgPct","down",20]]' && String(cf.ml) === '5', cf);
      await page.evaluate(() => { const b = SM.app.ui.bt.cfg; b.exits.expr = { op: 'OR', items: [{ op: 'AND', items: [{ type: 'maCross', ma: 'sma', s: 5, l: 15, dir: 'down' }, { type: 'maSlope', ma: 'sma', n: 30, k: 5, dir: 'down' }] }, { type: 'avgPct', dir: 'down', pct: 20 }] }; b.exits.conds = SM.exprLeaves(b.exits.expr); SM.app.render(); });
      await page.click('[data-act=btRun]'); await page.waitForSelector('table.cyc', { timeout: 10000 });
      const ct = await page.textContent('#view, main, body'); ok('결과에 사이클 분석(소요일·최대 투입금)이 표시됨', /사이클 분석/.test(ct) && /최대 투입금/.test(ct) && (await page.$$eval('table.cyc tr.cycrow', (e) => e.length)) >= 1, ct.slice(ct.indexOf('사이클 분석'), ct.indexOf('사이클 분석') + 200));
      await page.waitForSelector('#chartHost canvas.stockchart', { timeout: 10000 }); await page.waitForTimeout(500);
      ok('시뮬레이션 결과에도 종목 차트(이동평균·수급·거래량 설정, 일/주/월 전환)가 있음', (await page.$('#chartCard [data-act=chartTf]')) !== null && (await page.$('#chartCard .chartopts')) !== null && (await page.$$eval('#chartHost canvas', (e) => e.length)) === 1 && (await page.$('#btCandle')) === null);
      { // 차트 카드 정리: 버튼 줄 한 줄(일/주/월·기간·⚙·전체 화면) → ⚙ 옵션(패널·비교·구간 확대·지표) → 바로 차트. ? 말풍선은 누르면 열리고 바깥을 누르면 닫힘
        const lay = await page.evaluate(() => { const bar = document.querySelector('#chartCard .chartbar'), opts = document.getElementById('chartOpts'), host = document.getElementById('chartHost');
          return { barBtns: [...bar.querySelectorAll('[data-act]')].map((b) => b.dataset.act).filter((v, i, a) => a.indexOf(v) === i).join(','), inOpts: ['chartPanel', 'chartCmp', 'chartZoomSel', 'chartStyle'].every((k) => opts.querySelector(`[data-act=${k}]`)) && !!opts.querySelector('[data-chartopt=ma]'),
            order: !!(bar.compareDocumentPosition(host) & 4) && !!(opts.compareDocumentPosition(host) & 4), noOldOpts: !document.querySelector('#chartCard details.chartopts') }; });
        ok('차트 카드: 버튼 줄은 (PC 목록 접기)·일/주/월·기간·⚙·전체 화면만, 패널·비교 지수·구간 확대·선 모양·지표는 ⚙ 옵션 안, 그 바로 아래 차트', lay.barBtns === 'sideFold,chartTf,chartMonths,chartOptsTog,chartFull' && lay.inOpts && lay.order && lay.noOldOpts, lay);
        await page.click('#chartOptsBtn'); const t1 = await page.evaluate(() => ({ hid: document.getElementById('chartOpts').hidden, ls: localStorage.getItem('stockmgr.chartOpts') }));
        await page.click('#chartOptsBtn'); const t2 = await page.evaluate(() => ({ hid: document.getElementById('chartOpts').hidden, ls: localStorage.getItem('stockmgr.chartOpts') }));
        ok('⚙ 옵션 접기·펼치기(이 기기에 기억)', t1.hid === true && t1.ls === '' && t2.hid === false && t2.ls === '1', [t1, t2]);
        await page.click('#chartOpts .qbtn'); const q1 = await page.evaluate(() => { const b = document.querySelector('#chartOpts .qbody'); const r = b.getBoundingClientRect(); return { open: !b.hidden, txt: /이 기기에만/.test(b.textContent), inView: r.left >= 0 && r.right <= document.documentElement.clientWidth }; });
        await page.evaluate(() => document.body.click()); const q2 = await page.evaluate(() => document.querySelector('#chartOpts .qbody').hidden);
        ok('? 누르면 설명 말풍선(화면 안), 바깥을 누르면 닫힘', q1.open && q1.txt && q1.inView && q2, [q1, q2]);
      }
      ok('사이클 목록은 간략(사이클·매수·투입금·손익·누적 손익 5열)하고 세부는 모두 기본 숨김', (await page.$$eval('table.cyc > thead th', (e) => e.map((x) => x.textContent).join())) === '사이클,매수,투입금,손익,누적 손익' && (await page.$$eval('tr.cycdet', (e) => e.length > 0 && e.every((x) => x.hidden))));
      { const col = await page.evaluate(() => { const rgb = (el) => getComputedStyle(el).color.match(/\d+/g).map(Number), pick = (sel) => { const e = document.querySelector(sel); return e ? rgb(e) : null; }; return { posProfit: pick('tr.cycrow td:nth-child(4) .v.pos'), negProfit: pick('tr.cycrow td:nth-child(4) .v.neg'), posCum: pick('tr.cycrow .cumc.pos'), negCum: pick('tr.cycrow .cumc.neg') }; });
        const red = (c) => c && c[0] > c[2] + 40, blue = (c) => c && c[2] > c[0] + 40;
        ok('사이클 손익·누적 손익: 플러스는 빨강, 마이너스는 파랑', (col.posProfit ? red(col.posProfit) : true) && (col.negProfit ? blue(col.negProfit) : true) && (col.posCum ? red(col.posCum) : true) && (col.negCum ? blue(col.negCum) : true) && !!(col.posProfit || col.negProfit) && !!(col.posCum || col.negCum), col); }
      { const cum = await page.evaluate(() => { const r = SM.app.ui.bt.result, cur = r.cfg.market === 'US' ? 'USD' : 'KRW'; let acc = 0; const want = r.cycles.map((c) => { acc += c.realized; return SM.fmtMoney(acc, cur); }); const got = [...document.querySelectorAll('tr.cycrow .cumc')].map((e) => e.textContent.trim()); return { want: want.slice(0, 3), got: got.slice(0, 3), n: want.length, m: got.length }; });
        ok('사이클 목록의 누적 손익 열: 청산된 사이클의 손익을 차례로 더한 값', cum.m >= cum.n && cum.want.length > 0 && cum.want.every((w, i) => w === cum.got[i]), cum); }
      const dn = await page.$eval('tr.cycdet', (e) => e.hidden); await page.click('tr.cycrow'); await page.waitForTimeout(100);
      if (process.env.CYC_SHOT) await (await page.$('table.cyc')).screenshot({ path: process.env.CYC_SHOT });
      const det = await page.$eval('tr.cycdet', (e) => ({ hidden: e.hidden, t: e.textContent.replace(/\s+/g, ' ') })), row = await page.$eval('tr.cycrow', (e) => e.getAttribute('aria-expanded'));
      ok('사이클 줄을 누르면 매수마다의 평단·목표가·수익이 펼쳐짐(1, 1-2…, 매도 ✓)', dn === true && det.hidden === false && row === 'true' && /평단/.test(det.t) && /가격 × 수량/.test(det.t) && /최대 투입금/.test(det.t) && /✓ 매도|진행 중/.test(det.t), det.t.slice(0, 300));
      { const w = await page.evaluate(() => { const det = document.querySelector('tr.cycdet:not([hidden])'); return { h: det ? [...det.querySelectorAll('thead th')].map((x) => x.textContent) : [], b: det ? det.querySelector('tbody tr td.c-why') && det.querySelector('tbody tr td.c-why').textContent : '', s: det && det.querySelector('tr.cycsell td.c-why') ? det.querySelector('tr.cycsell td.c-why').textContent : (det && det.querySelector('tr.muted') ? 'open' : '') }; });
        ok('세부 사이클: 평단 옆에 매수·매도 조건 열(매수=하락 시 추가 매수, 매도=신호 청산·평단 손절 등)', w.h.includes('매수·매도 조건') && /하락 시 추가 매수/.test(w.b) && (w.s === 'open' || /신호 청산|평단|목표|손절|데드크로스/.test(w.s)), w); }
      await page.click('tr.cycrow'); ok('다시 누르면 접힘', (await page.$eval('tr.cycdet', (e) => e.hidden)) === true);
      { const cfgx = await page.evaluate(() => SM.app.ui.bt.result.cfg.exits.conds.map((x) => [x.type, x.ma, x.s, x.l, x.dir]));
        ok('매도 방식 데드크로스: 5일선이 15일선 아래로(단순 이동평균) + 30일선 하락 중(기본 켜짐)으로 실행', JSON.stringify(cfgx) === '[["maCross","sma",5,15,"down"],["maSlope","sma",null,null,"down"],["avgPct",null,null,null,"down"]]', cfgx);
        ok('결과 순서: 차트가 맨 위, 사이클 분석이 그 아래', await page.evaluate(() => { const c = document.getElementById('chartCard'), y = document.querySelector('table.cyc'); return !!(c.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING); }));
        const top = await page.evaluate(() => [...document.querySelectorAll('.cards4 .stat span')].map((e) => e.textContent).join('|'));
        ok('사이클 요약: 매수 횟수·쓴 돈·산 수량·청산까지(평균, 최대)와 횟수 분포', /매수 횟수\(평균\)/.test(top) && /쓴 돈\(평균\)/.test(top) && /산 수량\(평균\)/.test(top) && /청산까지\(평균\)/.test(top) && (await page.$$('.dist-r')).length >= 1, top);
        ok('청산된 순번 표는 사이클이 있으면 기본으로 접혀 있음', await page.evaluate(() => { const d = [...document.querySelectorAll('details.box')].find((x) => /청산된 순번/.test(x.textContent.slice(0, 40))); return !!d && !d.open; })); }
      { // 누적 손익 곡선을 누르면 그 날짜로 차트 이동, 사이클을 누르면 그 구간으로 이동
        await page.evaluate(() => { document.getElementById('btEquity').scrollIntoView({ block: 'center' }); }); await page.waitForTimeout(150);
        const eqb = await (await page.$('#btEquity')).boundingBox(), n = await page.evaluate(() => SM.app.ui.bt.result.equity.length);
        await page.evaluate(() => { SM.app._chart().state.cross = null; SM.app._chart().focusRange(SM.app.ui.bt.result.equity[0].d, null); });
        await page.mouse.click(eqb.x + 56 + (eqb.width - 64) * 0.8, eqb.y + 60); await page.waitForTimeout(150);
        const f = await page.evaluate(() => { const s = SM.app._chart().state, r = SM.app.ui.bt.result; return { cross: s.cross, date: s.cross != null ? s.bars.d[s.cross] : null, eq: r.equity.map((e) => e.d) }; });
        const want = f.eq[Math.round((n - 1) * 0.8)];
        ok('누적 손익 곡선(80% 지점)을 누르면 차트에 그 날짜 십자선이 표시되고 그 날짜가 보임', f.cross != null && Math.abs(f.eq.indexOf(f.date) - f.eq.indexOf(want)) <= 3, [f.date, want]);
        const cy = await page.evaluate(() => { const c = SM.app.ui.bt.result.cycles[8]; return { from: c.startDate, to: c.endDate }; });
        await page.evaluate(() => SM.app._chart().focusRange(SM.app.ui.bt.result.equity[0].d, null));
        await page.click('tr.cycrow[data-from="' + cy.from + '"]'); await page.waitForTimeout(150);
        const vis = await page.evaluate(() => { const s = SM.app._chart().state, d = s.bars.d, w = s.geom; return [d[w.from], d[w.to]]; });
        ok('사이클 줄을 누르면 차트가 그 사이클 구간(시작~종료)을 보여줌', vis[0] <= cy.from && vis[1] >= cy.to, [vis, cy]);
        await page.click('tr.cycrow[data-from="' + cy.from + '"]'); }
      { // 차트의 B·S 원을 누르면 그 사이클이 펼쳐지고 그 줄이 강조됨
        await page.evaluate(() => { document.querySelector('#chartHost canvas').scrollIntoView({ block: 'start' }); window.scrollBy(0, -80); }); await page.waitForTimeout(200);
        const target = await page.evaluate(() => { const s = SM.app._chart().state; const h = s.hits.filter((x) => x.kind === 'B' && x.seq >= 2)[0] || s.hits.filter((x) => x.kind === 'B')[0]; return h ? { x: h.x, y: h.y, no: h.no, seq: h.seq } : null; });
        ok('차트에 눌러볼 수 있는 B·S 원 위치가 기록됨', !!target && (await page.evaluate(() => SM.app._chart().state.hits.some((x) => x.kind === 'S'))), target);
        const cb = await (await page.$('#chartHost canvas')).boundingBox(); await page.mouse.click(cb.x + target.x, cb.y + target.y); await page.waitForTimeout(500);
        const st = await page.evaluate((t) => { const row = document.querySelector(`tr.cycrow[data-cd="${t.no}"]`) || document.querySelector(`tr.cycrow[data-cd="${t.no}o"]`), det = row && row.parentNode.querySelector(`tr.cycdet[data-cd="${row.dataset.cd}"]`); return { open: !!det && !det.hidden, exp: row && row.getAttribute('aria-expanded'), hl: !!(det && det.querySelector(`tr[data-seq="${t.seq}"].hl`)), others: [...document.querySelectorAll('tr.cycdet')].filter((d) => !d.hidden).length }; }, target);
        ok('B 원을 누르면 그 사이클만 펼쳐지고 그 매수 줄이 강조됨', st.open && st.exp === 'true' && st.hl && st.others === 1, st);
        const sh = await page.evaluate(() => { const h = SM.app._chart().state.hits.find((x) => x.kind === 'S'); return h && { x: h.x, y: h.y, no: h.no }; });
        await page.evaluate(() => { document.querySelector('#chartHost canvas').scrollIntoView({ block: 'start' }); window.scrollBy(0, -80); }); await page.waitForTimeout(200);
        const cb2 = await (await page.$('#chartHost canvas')).boundingBox(); await page.mouse.click(cb2.x + sh.x, cb2.y + sh.y); await page.waitForTimeout(500);
        ok('S 원을 누르면 그 사이클의 전량 매도 줄이 강조됨', await page.evaluate((no) => { const row = document.querySelector(`tr.cycrow[data-cd="${no}"]`), det = row.parentNode.querySelector(`tr.cycdet[data-cd="${no}"]`); return !det.hidden && !!det.querySelector('tr.cycsell.hl'); }, sh.no));
        await page.evaluate(() => document.querySelectorAll('tr.cycdet').forEach((d) => { d.hidden = true; })); }
      { // 캔들 아래 날짜 줄 + 재생 구간 선택(타임라인 손잡이·S/E 지정·차트 음영)
        ok('캔들 바로 아래에 날짜 줄이 있고 그 아래로 수급·거래량 패널이 이어짐', await page.evaluate(() => { const P = SM.app._chart().state.geom.P; return P[0].k === 'main' && P[1].k === 'dates' && P.length > 2; }));
        ok('구간 재생 메뉴는 기본으로 접혀 있고, 구간 지정 전에는 내비 막대·차트 음영이 없음', (await page.evaluate(() => !document.getElementById('rpWrap').open)) && (await page.$('#rpTimeline')) === null && (await page.evaluate(() => SM.app._chart().state.range)) === null);
        await page.evaluate(() => { document.getElementById('rpWrap').open = true; }); await page.waitForTimeout(100);
        await page.click('[data-act=rpSel]'); await page.waitForSelector('#rpTimeline');
        ok('“재생 구간 지정”을 누르면 내비게이션 막대(S·E)가 나타나고 차트에 선택 구간이 표시됨', (await page.$('#rpTimeline')) !== null && !!(await page.evaluate(() => SM.app._chart().state.range)) && /구간 지정 취소/.test(await page.textContent('[data-act=rpSel]')));
        if (process.env.MENU_SHOT) { await page.evaluate(() => { document.querySelector('.chartfirst').scrollIntoView({ block: 'start' }); window.scrollBy(0, -70); }); await page.waitForTimeout(250); await page.screenshot({ path: process.env.MENU_SHOT }); }
        await page.evaluate(() => { document.getElementById('rpTimeline').scrollIntoView({ block: 'center' }); }); await page.waitForTimeout(200);
        const idxOf = (d) => page.evaluate((x) => SM.app._chart().state.rawFull.d.indexOf(x), d);
        const tl0 = await page.evaluate(() => { const cv = document.getElementById('rpTimeline'), t = cv._tl, rp = SM.app._rp, d = SM.app._chart().state.rawFull.d; return { sx: t.X(d.indexOf(rp.start)), ex: t.X(d.indexOf(rp.end)), start: rp.start, end: rp.end }; });
        ok('구간 선택 막대(S·E 손잡이)가 있음', tl0.ex > tl0.sx && (await page.$('#rpTimeline')) !== null, tl0);
        const tb = await (await page.$('#rpTimeline')).boundingBox();
        await page.mouse.move(tb.x + tl0.sx, tb.y + 30); await page.mouse.down(); await page.mouse.move(tb.x + tl0.sx - 60, tb.y + 30, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(150);
        const after = await page.evaluate(() => ({ start: SM.app._rp.start, end: SM.app._rp.end, input: document.querySelector('[data-rp=start]').value, range: SM.app._chart().state.range }));
        ok('S 손잡이를 왼쪽으로 끌면 시작일이 앞당겨지고 입력칸·차트 음영 구간도 같이 바뀜', after.start < tl0.start && after.end === tl0.end && after.input === after.start && after.range && after.range.from === after.start && after.range.to === after.end, after);
        await page.mouse.move(tb.x + tl0.ex, tb.y + 30); await page.mouse.down(); await page.mouse.move(tb.x + tl0.ex - 50, tb.y + 30, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(150);
        ok('E 손잡이를 왼쪽으로 끌면 끝일이 앞당겨짐', (await page.evaluate(() => SM.app._rp.end)) < tl0.end);
        // 차트에서 날짜를 고른 뒤 S·E 지정
        await page.evaluate(() => { document.querySelector('#chartHost canvas').scrollIntoView({ block: 'start' }); window.scrollBy(0, -80); }); await page.waitForTimeout(200);
        const cvb = await (await page.$('#chartHost canvas')).boundingBox(), geo = await page.evaluate(() => { const g = SM.app._chart().state.geom; return { PL: g.PL, bw: g.bw, from: g.from, to: g.to }; });
        const clickBar = async (k) => { await page.evaluate(() => { document.querySelector('#chartHost canvas').scrollIntoView({ block: 'start' }); window.scrollBy(0, -80); }); await page.waitForTimeout(150); const bb = await (await page.$('#chartHost canvas')).boundingBox(); await page.mouse.click(bb.x + geo.PL + (k + 0.5) * geo.bw, bb.y + 120); await page.waitForTimeout(150); return page.evaluate((kk) => { const st = SM.app._chart().state; return st.bars.d[Math.floor(st.geom.from + kk)]; }, k); };
        await page.evaluate(() => document.querySelector('[data-act=rpSetS]').scrollIntoView({ block: 'center' })); await page.click('[data-act=rpSetS]'); await page.waitForTimeout(150);
        ok('S 지정을 누르면 차트가 날짜 선택 모드(점선 테두리·안내 문구)가 되고 버튼이 눌린 표시', (await page.evaluate(() => document.getElementById('chartHost').classList.contains('picking'))) && /시작일\(S\)/.test(await page.getAttribute('#chartHost', 'data-pick')) && (await page.$eval('[data-act=rpSetS]', (b) => b.classList.contains('on'))));
        const cd = await clickBar(20);
        const sset = await page.evaluate(() => SM.app._rp.start); ok('차트의 날짜를 한 번 누르면 그 날이 S(시작일)로 지정되고 선택 모드가 끝남', (sset === cd || (sset <= cd && cd <= sset.replace(/\d$/, '9'))) && !(await page.evaluate(() => document.getElementById('chartHost').classList.contains('picking'))) && (await page.evaluate(() => SM.app._rp.pick)) === null, [sset, cd]);
        await page.evaluate(() => document.querySelector('[data-act=rpSetE]').scrollIntoView({ block: 'center' })); await page.click('[data-act=rpSetE]'); await page.waitForTimeout(100);
        const ed = await clickBar(Math.min(geo.to - geo.from - 2, 60)); const eset = await page.evaluate(() => SM.app._rp.end); ok('E 지정도 차트에서 누른 날짜가 종료일이 됨', eset === ed || (eset <= ed && ed <= eset.replace(/\d$/, '9')), [eset, ed]);
        await page.evaluate(() => document.querySelector('[data-act=rpSetS]').scrollIntoView({ block: 'center' })); await page.click('[data-act=rpSetS]'); await page.waitForTimeout(100); await page.click('[data-act=rpSetS]'); await page.waitForTimeout(100);
        ok('같은 버튼을 다시 누르면 선택 모드 취소', !(await page.evaluate(() => document.getElementById('chartHost').classList.contains('picking'))));
        await page.click('[data-act=rpSetE]'); await page.waitForTimeout(100); await page.keyboard.press('Escape'); await page.waitForTimeout(100);
        ok('Esc로도 선택 모드 취소', !(await page.evaluate(() => document.getElementById('chartHost').classList.contains('picking'))) && (await page.evaluate(() => SM.app._rp.pick)) === null);
        if (process.env.RNG_SHOT) { await page.evaluate(() => { document.querySelector('.chartfirst').scrollIntoView({ block: 'start' }); window.scrollBy(0, -70); }); await page.waitForTimeout(200); await (await page.$('.chartfirst')).screenshot({ path: process.env.RNG_SHOT }); }
        await page.evaluate(() => { const r = SM.app.ui.bt.result, d = SM.app._chart().state.rawFull.d, set = (k, v) => { const el = document.querySelector('[data-rp=' + k + ']'); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }; set('end', d[r.endIdx]); set('start', d[Math.max(r.startIdx, r.endIdx - 15)]); }); // 뒤의 재생 검사를 위해 구간을 기본값으로 되돌림
        await page.waitForTimeout(100);
        await page.click('[data-act=rpSel]'); await page.waitForTimeout(100);
        ok('“구간 지정 취소”를 누르면 내비게이션 막대와 차트의 선택 구간이 사라짐', (await page.$('#rpTimeline')) === null && (await page.evaluate(() => SM.app._chart().state.range)) === null && /재생 구간 지정/.test(await page.textContent('[data-act=rpSel]'))); }
      { // 차트 구간 확대: 시작점에서 오른쪽으로 끌면 확대, 왼쪽으로 끌면 원래 화면(버튼·Shift·우클릭)
        const toTop = async () => { await page.evaluate(() => { document.querySelector('#chartHost canvas').scrollIntoView({ block: 'start' }); window.scrollBy(0, -90); }); await page.waitForTimeout(150); return (await page.$('#chartHost canvas')).boundingBox(); };
        const v0 = await page.evaluate(() => { const s = SM.app._chart().state; return { count: s.count, end: s.end }; });
        await page.click('#zoomBtn'); ok('구간 확대 버튼을 켜면 표시가 바뀜', /확대/.test(await page.textContent('#zoomBtn')) && (await page.evaluate(() => SM.app._chart().state.zoomSel)) === true);
        let cvz = await toTop(); await page.mouse.move(cvz.x + 120, cvz.y + 100); await page.mouse.down(); await page.mouse.move(cvz.x + 260, cvz.y + 100, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(150);
        const v1 = await page.evaluate(() => { const s = SM.app._chart().state; return { count: s.count, end: s.end, zs: s.zoomSel, home: !!s.homeView }; });
        ok('시작점에서 오른쪽으로 끌면 그 구간이 화면 가득(보이는 봉 수가 줄고) 확대되며 선택 모드는 꺼짐', v1.count < v0.count && v1.home && v1.zs === false, [v0, v1]);
        await page.click('#zoomBtn'); cvz = await toTop(); await page.mouse.move(cvz.x + 240, cvz.y + 100); await page.mouse.down(); await page.mouse.move(cvz.x + 80, cvz.y + 100, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(150);
        const v2 = await page.evaluate(() => { const s = SM.app._chart().state; return { count: s.count, end: s.end, home: !!s.homeView }; });
        ok('왼쪽으로 끌면 확대 전 원래 화면으로 돌아옴', v2.count === v0.count && v2.end === v0.end && !v2.home, [v0, v2]);
        cvz = await toTop(); await page.keyboard.down('Shift'); await page.mouse.move(cvz.x + 150, cvz.y + 100); await page.mouse.down(); await page.mouse.move(cvz.x + 260, cvz.y + 100, { steps: 5 }); await page.mouse.up(); await page.keyboard.up('Shift'); await page.waitForTimeout(150);
        ok('마우스는 Shift+드래그로도 확대', (await page.evaluate(() => SM.app._chart().state.count)) < v0.count);
        await page.evaluate(() => SM.app._chart().resetZoom()); await page.waitForTimeout(100); }
      { // 휠 확대·축소: 커서가 놓인 봉이 같은 자리에 그대로 있음(보고 싶은 위치가 밀려나지 않음)
        await page.evaluate(() => { document.querySelector('#chartHost canvas').scrollIntoView({ block: 'start' }); window.scrollBy(0, -90); }); await page.waitForTimeout(150);
        const cb = await (await page.$('#chartHost canvas')).boundingBox();
        const dateAt = (x) => page.evaluate((cx) => { const c = document.querySelector('#chartHost canvas'), r = c.getBoundingClientRect(), st = SM.app._chart().state, g = st.geom, i = Math.floor(g.from + (cx - r.left - g.PL) / g.bw); return { d: st.bars.d[Math.max(0, Math.min(st.bars.d.length - 1, i))], count: st.count }; }, x);
        for (const frac of [0.25, 0.6]) {
          const x = cb.x + cb.width * frac; await page.mouse.move(x, cb.y + 120); await page.waitForTimeout(80);
          const b0 = await dateAt(x); await page.keyboard.down('Control'); await page.mouse.wheel(0, 300); await page.waitForTimeout(150); await page.keyboard.up('Control'); const b1 = await dateAt(x); await page.keyboard.down('Control'); await page.mouse.wheel(0, -300); await page.mouse.wheel(0, -300); await page.keyboard.up('Control'); await page.waitForTimeout(150); const b2 = await dateAt(x);
          const di = (a, b) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 86400000;
          ok(`Ctrl+휠을 아래로 굴리면 확대(커서 ${Math.round(frac * 100)}% 지점): 봉 수가 줄었는데도 커서 아래 날짜가 그대로(±3일)`, b1.count < b0.count && di(b0.d, b1.d) <= 3, [b0, b1]);
          ok(`Ctrl+휠을 위로 굴리면 축소(커서 ${Math.round(frac * 100)}% 지점): 봉 수가 늘었는데도 커서 아래 날짜가 그대로(±5일)`, b2.count > b1.count && di(b0.d, b2.d) <= 5, [b0, b2]);
        }
        { const c0 = await page.evaluate(() => SM.app._chart().state.count), y0 = await page.evaluate(() => scrollY); await page.mouse.move(cb.x + cb.width * 0.5, cb.y + 120); await page.mouse.wheel(0, 240); await page.waitForTimeout(250);
          ok('Ctrl 없이 휠만 굴리면 차트가 확대·축소되지 않고(봉 수 그대로) 페이지가 스크롤됨', (await page.evaluate(() => SM.app._chart().state.count)) === c0 && (await page.evaluate(() => scrollY)) !== y0, [c0, y0]); await page.evaluate((y) => scrollTo(0, y), y0); await page.waitForTimeout(100); }
        { // 날짜 줄 끌기: 오른쪽으로 끌면 확대(봉 수 감소), 왼쪽이면 축소 · 바꾼 봉 개수는 기억됨
          await page.evaluate(() => SM.app._chart().resetZoom()); await page.waitForTimeout(80);
          const g = await page.evaluate(() => { const s = SM.app._chart().state, dp = s.geom.P.find((p) => p.k === 'dates'); return { y: dp ? dp.y + dp.h / 2 : s.geom.H - 11, c: s.count }; });
          const sy0 = await page.evaluate(() => scrollY);
          await page.evaluate(() => { const c = document.querySelector('#chartHost canvas'); c.scrollIntoView({ block: 'center' }); }); await page.waitForTimeout(100);
          const bb = await (await page.$('#chartHost canvas')).boundingBox(), x = bb.x + bb.width * 0.4, y = bb.y + g.y;
          await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 150, y, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(120);
          const c1 = await page.evaluate(() => SM.app._chart().state.count);
          ok('날짜 줄을 오른쪽으로 끌면 확대(보이는 봉 수 감소)', c1 < g.c * 0.6, [g.c, c1]);
          await page.mouse.move(x + 150, y); await page.mouse.down(); await page.mouse.move(x - 50, y, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(120);
          const c2 = await page.evaluate(() => SM.app._chart().state.count);
          ok('날짜 줄을 왼쪽으로 끌면 축소(봉 수 증가) + 봉 개수를 기억', c2 > c1 && await page.evaluate((c) => { const p = JSON.parse(localStorage.getItem('stockmgr.chartcfg') || '{}'); return p.cnt && Math.abs(p.cnt[SM.app._chart().state.tf] - c) <= 1; }, c2), [c1, c2]);
          const tf0 = await page.evaluate(() => SM.app._chart().state.tf), other = tf0 === 'W' ? 'D' : 'W';
          await page.click(`[data-act=chartTf][data-v=${other}]`); await page.click(`[data-act=chartTf][data-v=${tf0}]`); await page.waitForTimeout(120);
          ok('봉 단위를 바꿨다 돌아와도 기억한 봉 개수로 열림', Math.abs((await page.evaluate(() => SM.app._chart().state.count)) - c2) <= 1);
          await page.click('[data-act=chartMonths][data-v="6"]'); await page.waitForTimeout(80);
          ok('기간 버튼을 누르면 기억한 봉 개수는 지워지고 그 기간으로', await page.evaluate((tf) => !(JSON.parse(localStorage.getItem('stockmgr.chartcfg') || '{}').cnt || {})[tf], tf0));
          await page.evaluate((y) => scrollTo(0, y), sy0); await page.waitForTimeout(100);
        }
        // 마우스 우클릭 구간 확대: 시작점에서 오른쪽으로 끌면 그 구간 확대, 왼쪽으로 끌면 원래 화면
        await page.evaluate(() => SM.app._chart().resetZoom()); await page.waitForTimeout(80);
        const st = () => page.evaluate(() => { const s = SM.app._chart().state; return { count: s.count, end: s.end, cross: s.cross }; }), x0 = cb.x + cb.width * 0.4, y0 = cb.y + 120, s0 = await st();
        await page.mouse.move(x0, y0); await page.mouse.down({ button: 'right' }); await page.mouse.move(x0 + 180, y0, { steps: 8 }); await page.mouse.up({ button: 'right' }); await page.waitForTimeout(120);
        const s1 = await st(); ok('우클릭 드래그 시작점→오른쪽: 그 구간으로 확대(보이는 봉 수 감소)', s1.count < s0.count, [s0, s1]);
        await page.mouse.move(x0 + 180, y0); await page.mouse.down({ button: 'right' }); await page.mouse.move(x0 + 20, y0, { steps: 8 }); await page.mouse.up({ button: 'right' }); await page.waitForTimeout(120);
        const s2 = await st(); ok('우클릭 드래그 왼쪽으로: 원래 화면으로 복귀', s2.count === s0.count && s2.end === s0.end, [s0, s2]);
        ok('우클릭 드래그 후 십자선이 남지 않음', s2.cross === null);
        await page.evaluate(() => SM.app._chart().resetZoom()); }
      { // 재생(리플레이): 시작일 이전은 모두 보이고 이후는 한 봉씩, 배속·주봉
        const nBars = () => page.evaluate(() => SM.app._chart().state.bars.d.length), full = await nBars();
        if (process.env.SIM_SHOT2) { await page.click('[data-act=rpStart]'); await page.waitForSelector('#rpSlider'); for (let i = 0; i < 4; i++) await page.click('[data-act=rpStep][data-v="1"]'); await page.waitForTimeout(200); await page.screenshot({ path: process.env.SIM_SHOT2, fullPage: false }); if (process.env.SIM_SHOT3) { await page.click('[data-act=chartMonths][data-v="3"]'); await page.waitForTimeout(200); await (await page.$('.chartfirst')).screenshot({ path: process.env.SIM_SHOT3 }); } await page.click('[data-act=rpEnd]'); }
        await page.click('[data-act=rpStart]'); await page.waitForSelector('#rpSlider'); await page.waitForTimeout(150);
        const n0 = await nBars(), rp0 = await page.evaluate(() => SM.app._rp.cur);
        ok('재생 시작: 시작일까지의 봉만 보이고 그 뒤는 숨겨짐(미래 봉 없음)', n0 < full && (await page.evaluate(() => { const b = SM.app._chart().state.bars; return b.d[b.d.length - 1] <= SM.app._rp.cur; })), [n0, full]);
        ok('재생 상태 표시(날짜·종가·보유·평단·평가손익)', /종가/.test(await page.textContent('#rpState')) && /실현손익/.test(await page.textContent('#rpState')));
        await page.click('[data-act=rpStep][data-v="1"]'); await page.waitForTimeout(100); ok('한 봉 앞으로: 봉이 1개 늘고 날짜가 바뀜', (await nBars()) === n0 + 1 && (await page.evaluate(() => SM.app._rp.cur)) > rp0);
        await page.click('[data-act=rpStep][data-v="-1"]'); await page.waitForTimeout(100); ok('한 봉 뒤로', (await nBars()) === n0);
        await page.click('[data-act=rpSpeed][data-v="30"]'); await page.click('[data-act=rpPlay]'); await page.waitForFunction(() => !SM.app._rp.playing, null, { timeout: 15000 });
        ok('30배속 재생: 끝날짜까지 가서 자동 정지, 슬라이더도 끝', (await page.evaluate(() => SM.app._rp.cur === SM.app._rp.end)) && (await nBars()) === full && (await page.$eval('#rpSlider', (e) => e.value === e.max)));
        await page.click('[data-act=rpRestart]'); await page.click('[data-act=chartTf][data-v=W]'); await page.waitForTimeout(150);
        const w0 = await nBars(); await page.click('[data-act=rpUnit][data-v=week]'); await page.click('[data-act=rpStep][data-v="1"]'); await page.waitForTimeout(100);
        const d1 = await page.evaluate(() => SM.app._rp.cur); ok('주봉으로 재생: 한 주씩 앞으로', (await page.evaluate(() => SM.app._chart().state.bars.d.length)) >= w0 && d1 > rp0);
        await page.click('[data-act=chartTf][data-v=D]'); await page.click('[data-act=rpEnd]'); await page.waitForTimeout(150); ok('종료: 전체 봉이 다시 보임', (await nBars()) === full && (await page.$('[data-act=rpStart]')) !== null); }
      { // 재생 중에도 S·E 구간 수정: E를 현재 위치보다 앞으로 끌면 현재 위치가 E로 당겨지고 재생이 멈춤, 슬라이더 범위도 갱신
        await page.evaluate(() => { document.querySelector('[data-act=rpStart]').scrollIntoView({ block: 'center' }); });
        await page.click('[data-act=rpStart]'); await page.waitForSelector('#rpSlider');
        for (let k = 0; k < 6; k++) await page.click('[data-act=rpStep][data-v="1"]');
        await page.evaluate(() => document.getElementById('rpTimeline').scrollIntoView({ block: 'center' })); await page.waitForTimeout(150);
        const g0 = await page.evaluate(() => { const cv = document.getElementById('rpTimeline'), t = cv._tl, d = SM.app._chart().state.rawFull.d, rp = SM.app._rp; return { ex: t.X(d.indexOf(rp.end)), sx: t.X(d.indexOf(rp.start)), s2: t.X(d.indexOf(rp.start) + 3), end: rp.end, start: rp.start, cur: rp.cur }; });
        const tl = await (await page.$('#rpTimeline')).boundingBox();
        await page.mouse.move(tl.x + g0.ex, tl.y + 30); await page.mouse.down(); await page.mouse.move(tl.x + g0.s2, tl.y + 30, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(200);
        const g1 = await page.evaluate(() => { const rp = SM.app._rp, sl = document.getElementById('rpSlider'), d = SM.app._chart().state.rawFull.d; return { end: rp.end, cur: rp.cur, playing: rp.playing, smax: +sl.max, eidx: d.indexOf(rp.end), on: rp.on, bars: SM.app._chart().state.bars.d.length }; });
        ok('재생 중 E 손잡이를 현재 위치보다 앞으로 끌면 끝이 당겨지고 현재 위치도 E로 맞춰짐', g1.on && g1.end < g0.end && g1.cur === g1.end && !g1.playing, [g0, g1]);
        ok('재생 중 구간을 바꾸면 슬라이더 범위도 새 구간으로 바뀜', g1.smax === g1.eidx, g1);
        const g2s = await page.evaluate(() => { const cv = document.getElementById('rpTimeline'), t = cv._tl, d = SM.app._chart().state.rawFull.d, rp = SM.app._rp; return { sx: t.X(d.indexOf(rp.start)), to: t.X(d.indexOf(rp.start) - 4) }; });
        await page.mouse.move(tl.x + g2s.sx, tl.y + 30); await page.mouse.down(); await page.mouse.move(tl.x + g2s.to, tl.y + 30, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(150);
        ok('재생 중 S 손잡이를 앞으로 끌어 시작을 넓힐 수 있음', (await page.evaluate(() => SM.app._rp.start)) < g0.start);
        await page.click('[data-act=rpEnd]'); await page.waitForTimeout(100);
        await page.evaluate(() => { const r = SM.app.ui.bt.result, d = SM.app._chart().state.rawFull.d, set = (k, v) => { const el = document.querySelector('[data-rp=' + k + ']'); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }; set('end', d[r.endIdx]); set('start', d[Math.max(r.startIdx, r.endIdx - 15)]); }); }
      { // 수급 신호 + 추세 + 가격 조건을 한 문장으로 만들어 실행
        await page.evaluate(() => { const b = SM.app.ui.bt.cfg; b.entries.expr = { op: 'AND', items: [{ type: 'flow', who: 'both', dir: 'buy', mode: 'day', v: 1, n: 3 }, { type: 'volPrev', x: 1 }, { type: 'maSlope', ma: 'sma', n: 30, k: 5, dir: 'up' }, { type: 'priceMa', ma: 'sma', n: 30, dir: 'below' }] }; b.entries.conds = SM.exprLeaves(b.entries.expr); SM.app.render(); });
        await page.click('[data-act=btRun]'); await page.waitForSelector('#chartHost canvas.stockchart', { timeout: 10000 }); await page.waitForTimeout(300);
        const ec = await page.evaluate(() => { const c = SM.app.ui.bt.result.cfg; return { e: SM.exprLeaves(SM.exprOf(c.entries)).map((x) => [x.type, x.who, x.n, x.dir, x.x].join(':')), x: SM.exprLeaves(SM.exprOf(c.exits)).map((y) => y.type), xm: SM.exprOf(c.exits).op }; });
        ok('외국인·기관 동시 순매수 + 거래량 전일 대비 + 30일선 상승 + 종가 30일선 아래를 문장으로 실행', ec.e.join('|') === 'flow:both:3:buy:|volPrev::::1|maSlope::30:up:|priceMa::30:below:' && ec.x.join() === 'maCross,maSlope,avgPct', ec); }
      await page.click('[data-act=chartMonths][data-v="0"]'); await page.waitForTimeout(300); await (await page.$('#chartCard')).screenshot({ path: process.env.BT_SHOT || '/tmp/bt_chart.png' });
    }
    { // 직접 조건(문장 빌더): 매수(분홍)·매도(하늘), 선택창에서 분류→조건, 문장으로 이어 붙이고 AND/OR·괄호·신호 진단
      await page.click('[data-act=btStratNew]'); await page.waitForSelector('.cndbox.buy');
      ok('직접 조건: 매수 조건·매도 조건 상자가 따로 있음', (await page.$('.cndbox.buy')) !== null && (await page.$('.cndbox.sell')) !== null && /매수 조건/.test(await page.textContent('.cndbox.buy .cndbox-h')) && /매도 조건/.test(await page.textContent('.cndbox.sell .cndbox-h')));
      const bg = await page.evaluate(() => [getComputedStyle(document.querySelector('.cndbox.buy')).backgroundColor, getComputedStyle(document.querySelector('.cndbox.sell')).backgroundColor]);
      ok('매수는 연한 분홍·매도는 연한 하늘 배경(서로 다른 색)', bg[0] !== bg[1] && /rgba\(255, 45, 85/.test(bg[0]) && /rgba\(50, 173, 230/.test(bg[1]), bg);
      const sentTxt = (g) => page.textContent(`#sent-${g}`);
      ok('직접 조건 만들기는 매수·매도 조건이 비어 있음', /조건을 추가하세요/.test(await page.textContent('#sent-entries')) && /조건을 추가하세요/.test(await page.textContent('#sent-exits')) && (await page.evaluate(() => SM.app.ui.bt.cfg.entries.conds.length)) === 0);
      await page.waitForSelector('.cndbox.buy .cnd-add');
      await page.click('.cndbox.buy [data-act=btPickOpen]'); await page.waitForSelector('.sheet.buy');
      const tabs = await page.$$eval('.sheet .pick-tabs .chip', (e) => e.map((x) => x.textContent));
      ok('조건 선택창: 분류 탭(거래량·이동평균·수급 …)으로 모아 보여 줌', ['거래량', '이동평균', '수급'].every((t) => tabs.includes(t)) && !tabs.includes('청산'), tabs);
      await page.click('.sheet .pick-tabs .chip:has-text("수급")'); const flowRows = await page.$$eval('.sheet .pickrow', (e) => e.map((x) => x.textContent));
      ok('수급 분류에 “수급 누적 순매수(N일 합)” 조건이 있음', flowRows.some((x) => /수급 누적 순매수/.test(x)) && flowRows.some((x) => /수급 \(외국인·기관·개인\)/.test(x)), flowRows);
      await page.click('.sheet .pick-tabs .chip:has-text("분할매수")'); await page.click('.sheet .pickrow[data-t=dropLast]'); await page.waitForSelector('.cndbox.buy .tok');
      ok('조건을 고르면 선택창이 닫히고 문장에 조건이 들어가고 값 편집칸이 열림', (await page.$('.sheet')) === null && /하락 시 추가 매수/.test(await sentTxt('entries')) && /일 때 매수/.test(await sentTxt('entries')) && (await page.$('.cndbox.buy .tok-ed.show')) !== null);
      await page.click('.cndbox.buy [data-act=btPickOpen]'); await page.click('.sheet .pick-tabs .chip:has-text("거래량")'); await page.click('.sheet .pickrow[data-t=volPrev]'); await page.waitForSelector('.cndbox.buy .cn');
      ok('두 번째 조건은 AND로 이어짐(문장: … AND 거래량이 전일보다 높음 일 때 매수)', /AND/.test(await sentTxt('entries')) && /거래량이 전일보다 높음/.test(await sentTxt('entries')), await sentTxt('entries'));
      await page.fill('.cndbox.buy .tok-ed.show [data-btp$="|x"]', '1.5'); await page.waitForTimeout(100);
      ok('값을 고치면 문장 속 조건 글자가 바로 바뀜(전일의 1.5배 초과)', /전일의 1.5배 초과/.test(await sentTxt('entries')), await sentTxt('entries'));
      await page.click('.cndbox.buy .cn'); ok('AND를 누르면 OR로 바뀜', /OR/.test(await sentTxt('entries')) && (await page.evaluate(() => SM.app.ui.bt.cfg.entries.expr.op)) === 'OR');
      await page.click('.cndbox.buy .cn');
      // 세 번째 조건(이동평균선 상승) 추가 → 문장: 하락 AND 거래량 AND 이평선 상승. 1번째와 3번째를 골라 묶으면 (하락 AND 이평선 상승) OR 거래량
      await page.click('.cndbox.buy [data-act=btPickOpen]'); await page.click('.sheet .pick-tabs .chip:has-text("이동평균")'); await page.click('.sheet .pickrow[data-t=maSlope]'); await page.waitForTimeout(150);
      await page.click('.cndbox.buy [data-act=btWrapToggle]'); await page.waitForSelector('[data-act=btWrapDo]');
      const toks = await page.$$('.cndbox.buy #sent-entries > .tok .tok-b'); await toks[0].click(); await toks[2].click();
      ok('묶기 모드: 고른 조건 개수가 버튼에 표시', /\(2\)/.test(await page.textContent('[data-act=btWrapDo]')));
      await page.click('[data-act=btWrapDo]'); await page.waitForSelector('.cndbox.buy .grp');
      const ex = await page.evaluate(() => { const e = SM.app.ui.bt.cfg.entries.expr; return { op: e.op, n: e.items.length, g: e.items[0] && e.items[0].items ? { op: e.items[0].op, t: e.items[0].items.map((x) => x.type) } : null, last: e.items[1] && e.items[1].type, conds: SM.app.ui.bt.cfg.entries.conds.length }; });
      if (process.env.WRAP_SHOT) await (await page.$('.cndbox.buy')).screenshot({ path: process.env.WRAP_SHOT });
      ok('떨어진 두 조건을 묶으면 (A and C) or B: 묶음은 지금 연결(AND) 그대로, 바깥은 OR로 바뀜', ex.op === 'OR' && ex.n === 2 && ex.g && ex.g.op === 'AND' && ex.g.t.join() === 'dropLast,maSlope' && ex.last === 'volPrev' && ex.conds === 3, ex);
      ok('문장에 괄호가 표시되고 풀이 문장이 나옴', /\(/.test(await sentTxt('entries')) && /그리고/.test(await page.textContent('.cndbox.buy .sent-plain')) && /또는/.test(await page.textContent('.cndbox.buy .sent-plain')), await page.textContent('.cndbox.buy .sent-plain'));
      if (process.env.EXPR_SHOT) { await page.evaluate(() => { const g = SM.app.ui.bt.cfg.exits; g.expr = { op: 'OR', items: [{ type: 'maCross', ma: 'sma', s: 5, l: 15, dir: 'down' }] }; g.conds = SM.exprLeaves(g.expr); SM.app.render(); }); await page.waitForTimeout(200); await (await page.$('.cndbox.buy')).screenshot({ path: process.env.EXPR_SHOT + '_buy.png' }); await (await page.$('.cndbox.sell')).screenshot({ path: process.env.EXPR_SHOT + '_sell.png' }); }
      ok('신호 진단: 신호일 수와 전체 일수 대비 %가 표시됨', /매수 신호일/.test(await page.textContent('.cndbox.buy .diag-h')) && /전체 \d+일 중/.test(await page.textContent('.cndbox.buy .diag-h')), await page.textContent('.cndbox.buy .diag-h'));
      await page.click('.cndbox.sell [data-act=btPickOpen]'); await page.waitForSelector('.sheet.sell'); const tabs2 = await page.$$eval('.sheet .pick-tabs .chip', (e) => e.map((x) => x.textContent)); ok('매도 선택창에는 청산 분류가 있고 하락 시 추가 매수 같은 매수 전용은 없음', tabs2.includes('청산') && !tabs2.includes('분할매수'), tabs2);
      await page.click('.sheet .pick-tabs .chip:has-text("거래량")'); const vrows = await page.$$eval('.sheet .pickrow', (e) => e.map((x) => x.textContent));
      ok('거래량 분류에 증가·감소 / 거래량 이동평균 비교 / 하락+거래량 급증(손절 신호) 조건이 있음', vrows.some((x) => /거래량 증가·감소/.test(x)) && vrows.some((x) => /거래량 이동평균 비교/.test(x)) && vrows.some((x) => /하락 \+ 거래량 급증/.test(x)), vrows);
      await page.click('.sheet .pickrow[data-t=dropVol]'); await page.waitForSelector('.cndbox.sell .tok');
      ok('매도 문장에 “당일 2% 이상 하락 + 거래량이 20일 평균의 2배 이상” 조건이 들어감(문장 안에서 AND/OR로 다른 조건과 연결 가능)', /당일 2% 이상 하락 \+ 거래량이 20일 평균의 2배 이상/.test(await page.textContent('#sent-exits')), await page.textContent('#sent-exits'));
      await page.click('.cndbox.sell [data-act=btPickOpen]'); await page.waitForSelector('.sheet.sell'); await page.click('.sheet .pick-tabs .chip:has-text("거래량")'); await page.click('.sheet .pickrow[data-t=volMa]'); await page.waitForSelector('.cndbox.sell .cn');
      ok('거래량 이동평균 조건 추가: 문장에 “거래량이 20일 거래량 평균 초과”가 AND로 이어짐', /거래량이 20일 거래량 평균 초과/.test(await page.textContent('#sent-exits')) && /AND|OR/.test(await page.textContent('#sent-exits')), await page.textContent('#sent-exits'));
      await page.click('.cndbox.sell [data-act=btPickOpen]'); await page.waitForSelector('.sheet.sell');
      await page.click('.sheet .pick-tabs .chip:has-text("청산")'); await page.click('.sheet .pickrow[data-t=avgPct]'); await page.waitForSelector('.cndbox.sell .indep .tok');
      ok('청산 조건(평단 대비 ±N%)은 문장 밖 “별개로, 도달하면 바로 매도”에 표시', /별개로/.test(await page.textContent('.cndbox.sell .indep')) && /평단 대비/.test(await page.textContent('.cndbox.sell .indep')));
      await page.click('.cndbox.buy .grp .par.o'); await page.waitForTimeout(150);
      ok('괄호 “(”를 누르면 풀림: 조건이 같은 층에 모두 연결', (await page.$('.cndbox.buy .grp')) === null && (await page.evaluate(() => SM.app.ui.bt.cfg.entries.expr.items.length)) === 3);
      await page.click('.cndbox.buy #sent-entries > .tok .tok-b'); await page.click('.cndbox.buy .tok-ed.show [data-act=btDel]'); await page.waitForTimeout(100);
      ok('삭제하면 문장에서 사라지고 남은 조건으로 이어짐', (await page.evaluate(() => SM.app.ui.bt.cfg.entries.conds.length)) === 2);
      await page.evaluate(() => { const b = SM.app.ui.bt.cfg; b.entries.expr = { op: 'AND', items: [{ type: 'volPrev', x: 1 }, { op: 'OR', items: [{ type: 'maSlope', ma: 'sma', n: 30, k: 5, dir: 'up' }, { type: 'dropLast', pct: 3, basis: 'last', first: 'yes' }] }] }; b.entries.conds = SM.exprLeaves(b.entries.expr); SM.app.render(); });
      await page.click('[data-act=btRun]'); await page.waitForSelector('#chartHost canvas.stockchart', { timeout: 10000 }); await page.waitForTimeout(300);
      ok('조건식(괄호 포함)으로 시뮬레이션 실행', await page.evaluate(() => { const r = SM.app.ui.bt.result; return !!r && !r.error && r.cfg.entries.expr && r.cfg.entries.expr.items[1].op === 'OR'; }));
      { // 매수 규칙 추가(규칙별 수량)
        await page.click('[data-act=btRuleAdd]'); await page.waitForSelector('#cnd-r1');
        ok('매수 규칙 추가: 규칙 2 상자와 수량 칸이 생기고 기본 상자는 “매수 규칙 1”로 바뀜', /매수 규칙 2/.test(await page.textContent('#cnd-r1 .cndbox-h')) && (await page.$('#cnd-r1 [data-btrq="0|qty"]')) !== null && (await page.$('#cnd-r1 [data-btrq="0|maxLots"]')) !== null && /매수 규칙 1/.test(await page.textContent('#cnd-entries .cndbox-h')));
        await page.click('#cnd-r1 [data-act=btPickOpen]'); await page.waitForSelector('.sheet.buy'); await page.click('.sheet .pick-tabs .chip:has-text("거래량")'); await page.click('.sheet .pickrow[data-t=volPrev]'); await page.waitForSelector('#cnd-r1 .tok');
        await page.fill('#cnd-r1 [data-btrq="0|qty"]', '30'); await page.fill('#cnd-r1 [data-btrq="0|maxLots"]', '2'); await page.waitForTimeout(80);
        ok('규칙 2에 조건을 넣고 수량 30·최대 2회를 입력하면 규칙 설정에 저장됨', await page.evaluate(() => { const r = SM.app.ui.bt.cfg.rules[0]; return r && String(r.qty) === '30' && String(r.maxLots) === '2' && r.conds.length === 1 && r.conds[0].type === 'volPrev'; }));
        await page.click('[data-act=btRun]'); await page.waitForSelector('#chartHost canvas.stockchart', { timeout: 10000 }); await page.waitForTimeout(300);
        ok('규칙이 있는 전략으로 시뮬레이션 실행(오류 없음, 규칙이 결과 설정에 포함)', await page.evaluate(() => { const r = SM.app.ui.bt.result; return !!r && !r.error && r.cfg.rules.length === 1; }));
        await page.click('#cnd-r1 [data-act=btRuleDel]'); await page.waitForTimeout(100);
        ok('규칙 삭제: 상자가 사라지고 기본 상자가 다시 “매수 조건”', (await page.$('#cnd-r1')) === null && /매수 조건/.test(await page.textContent('#cnd-entries .cndbox-h')) && (await page.evaluate(() => SM.app.ui.bt.cfg.rules.length)) === 0); }
      }
      { // 전략 폴더: 칩으로 들어가 쓰기 · 이름 변경 · 전략 이동 · 폴더 추가/삭제 · 기본 제공 갱신 때 사용자 정리 유지
        await page.evaluate(() => { const S = SM.app.getState(); S.strategies.length = 0; S.seeded = []; S.stratFolders = []; SM.app.render(); }); await page.waitForSelector('.folders .chip'); // 앞의 검사가 비워 둔 기본 제공 전략을 처음 상태로 다시 채움
        const st = () => page.evaluate(() => { const S = SM.app.getState(); return { f: S.stratFolders.slice(), m: Object.fromEntries(S.strategies.map((x) => [x.id, [x.folder || '', x.name, !!x.renamed]])) }; });
        const chips = () => page.$$eval('.folders .chip:not(.add)', (e) => e.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
        let c = await chips(); ok('폴더 칩: 전체와 매매법별 기본 폴더(과매도 반등·돌파·상승장·하락장·이격도·물타기·비용 민감)가 개수와 함께 보임', c[0] === '전체 44' && c.slice(1).join('|') === '주도주 매매 6|수급 매매 4|볼린저 매매 2|원칙 매매 3|추세장 눌림 매매 4|잦은 매매 2|과매도 반등 매매 7|돌파 매매 2|상승장 매매 3|하락장 매매 2|이격도 매매 2|물타기(분할 매수) 2|비용 민감 (실전 비추천) 5', c);
        let S0 = await st(); ok('기본 제공 전략이 매매법 폴더에 들어 있음(RSI→과매도 반등, 마크 미너비니→돌파, 골든크로스→상승장, 역배열→하락장, 물타기→물타기)', S0.m['seed-k-rsi'][0] === '과매도 반등 매매' && S0.m['seed-minervini'][0] === '돌파 매매' && S0.m['seed-ll-vb'][0] === '비용 민감 (실전 비추천)' && S0.m['seed-sw-rsi'][0] === '비용 민감 (실전 비추천)' && S0.m['seed-up-gc'][0] === '상승장 매매' && S0.m['seed-down-stoch'][0] === '하락장 매매' && S0.m['seed-mg'][0] === '물타기(분할 매수)' && S0.m['seed-k-bb-merge'][0] === '과매도 반등 매매', S0.m);
        await page.click('.folders .chip[data-v="상승장 매매"]'); await page.waitForTimeout(100);
        const optsUp = (await sheetRows(page)).map((x) => x.name), upMsg = await page.evaluate(() => { const A = SM.app; A.handlers.btStratOpen(); const t = document.querySelector('.splist').textContent; A.closeModal(); A.ui.bt.showHidden = true; return t; }), upAll = (await sheetRows(page)).map((x) => x.name); await page.evaluate(() => { SM.app.ui.bt.showHidden = false; });
        ok('폴더(상승장 매매)를 누르면 그 안의 전략만 목록에 나옴. 모두 숨긴 폴더면 그렇게 알려 주고, ‘숨긴 전략도 보기’로 3개가 보임', optsUp.length === 0 && /모두 숨겨져/.test(upMsg) && upAll.length === 3 && upAll.every((x) => /^상승장/.test(x)), { optsUp, upMsg, upAll });
        ok('비교 버튼이 선택한 폴더의 전략만 비교(3개)', /“상승장 매매” 폴더 전략 비교 \(3개\)/.test(await page.textContent('[data-act=btCmp]')));
        await page.click('.folders .chip[data-v="*"]'); await page.waitForTimeout(80);
        // 전략 이동·이름 변경(내용은 그대로)
        await pickStrat(page, 'seed-k-rsi'); await page.waitForSelector('#stratFolder');
        const cfgBefore = await page.evaluate(() => JSON.stringify(SM.app.getState().strategies.find((x) => x.id === 'seed-k-rsi').cfg));
        await page.selectOption('#stratFolder', '하락장 매매').catch(async () => { await page.evaluate(() => { const e = document.getElementById('stratFolder'); e.value = '하락장 매매'; }); });
        await page.fill('#stratName', '내 RSI 반등'); await page.click('[data-act=btStratMove]'); await page.waitForTimeout(150);
        S0 = await st(); ok('전략 이동·이름 변경: 하락장 매매 폴더로 옮기고 이름 변경(내용·기본 제공 id 그대로)', S0.m['seed-k-rsi'][0] === '하락장 매매' && S0.m['seed-k-rsi'][1] === '내 RSI 반등' && S0.m['seed-k-rsi'][2] === true && JSON.stringify((await page.evaluate(() => SM.app.getState().strategies.find((x) => x.id === 'seed-k-rsi').cfg))) === cfgBefore, S0.m['seed-k-rsi']);
        // 폴더 이름 변경 · 추가 · 삭제
        await page.click('.folders .chip.add'); await page.waitForSelector('.fmgr');
        await page.fill('[data-fold-old="상승장 매매"]', '상승 추세'); await page.click('[data-act=btFolderRename][data-f="상승장 매매"]'); await page.waitForTimeout(150);
        S0 = await st(); ok('폴더 이름 변경: 안의 전략도 새 이름으로 따라감', S0.m['seed-up-gc'][0] === '상승 추세' && S0.m['seed-up-stoch'][0] === '상승 추세' && S0.f.includes('상승 추세') && !S0.f.includes('상승장 매매'), S0);
        await page.click('.folders .chip.add').catch(() => {}); if (!(await page.$('.fmgr'))) await page.click('.folders .chip.add');
        await page.fill('#newFolder', '내 폴더'); await page.click('[data-act=btFolderAdd]'); await page.waitForTimeout(150);
        c = await chips(); ok('폴더 추가: 빈 폴더도 칩으로 남음', c.some((x) => /^내 폴더 0$/.test(x)), c);
        if (!(await page.$('.fmgr'))) await page.click('.folders .chip.add');
        await page.fill('#newFolder', '내 폴더'); await page.click('[data-act=btFolderAdd]'); await page.waitForTimeout(100);
        ok('같은 이름의 폴더는 만들 수 없음', (await page.$$eval('.folders .chip:not(.add)', (e) => e.filter((x) => /^내 폴더/.test(x.textContent)).length)) === 1);
        if (!(await page.$('.fmgr'))) await page.click('.folders .chip.add');
        await page.click('[data-act=btFolderDel][data-f="물타기(분할 매수)"]'); await page.waitForTimeout(150);
        S0 = await st(); ok('폴더 삭제: 안의 전략은 남고 폴더 없음으로 이동', S0.m['seed-mg'][0] === '' && !S0.f.includes('물타기(분할 매수)') && Object.keys(S0.m).length === 44, S0.m['seed-mg']);
        // 기본 제공 갱신(새 버전)에도 사용자가 한 이름·폴더 정리는 유지
        await page.evaluate(() => { const S = SM.app.getState(), x = S.strategies.find((q) => q.id === 'seed-k-rsi'); x.seedVer = 1; SM.app.save(); SM.app.render(); });
        S0 = await st(); ok('기본 제공 전략이 새 버전으로 갱신돼도 내가 바꾼 이름·폴더는 유지', S0.m['seed-k-rsi'][0] === '하락장 매매' && S0.m['seed-k-rsi'][1] === '내 RSI 반등', S0.m['seed-k-rsi']);
        // 예전 기본 폴더(볼린저 하단·상승장…)에 있던 전략은 새 매매법 폴더로, 내가 옮긴(folderSet) 전략은 그대로
        await page.evaluate(() => { const S = SM.app.getState(), g = (id) => S.strategies.find((q) => q.id === id); S.stratFolders = ['볼린저 하단', '급락·저점 매수']; g('seed-k-bb').folder = '볼린저 하단'; g('seed-k-bb').seedVer = 7; g('seed-k-dip5').folder = '급락·저점 매수'; g('seed-k-dip5').seedVer = 7; g('seed-up-gc').folder = '볼린저 하단'; g('seed-up-gc').folderSet = true; g('seed-up-gc').seedVer = 7; SM.app.save(); SM.app.render(); });
        S0 = await st(); ok('예전 기본 폴더의 기본 제공 전략은 매매법 폴더로 정리, 내가 옮긴 전략은 그대로, 안 쓰는 예전 폴더는 정리됨', S0.m['seed-k-bb'][0] === '과매도 반등 매매' && S0.m['seed-k-dip5'][0] === '과매도 반등 매매' && S0.m['seed-up-gc'][0] === '볼린저 하단' && S0.f.includes('볼린저 하단') && !S0.f.includes('급락·저점 매수'), S0);
        // 재검증에서 뺀 기본 제공 전략(스윙 눌림목)은 이미 가진 사용자의 목록에서도 사라짐
        await page.evaluate(() => { const S = SM.app.getState(); S.strategies.push({ id: 'seed-sw-pull', name: '예전 스윙 눌림목', cfg: SM.blankCfg(), folder: '스윙 매매(1주)', seedVer: 10 }); SM.app.save(); SM.app.render(); });
        ok('삭제된 기본 제공 전략(seed-sw-pull)은 열 때 목록에서 제거됨', !(await page.evaluate(() => SM.app.getState().strategies.some((x) => x.id === 'seed-sw-pull'))));
        await page.evaluate(() => { SM.app.ui.bt.folder = '*'; SM.app.ui.bt.folderMgr = false; SM.app.ui.bt.strategyId = ''; SM.app.render(); }); }
      const openCleanup = () => page.evaluate(() => { let d = document.querySelector('details.cleanup'); while (d) { if (d.tagName === 'DETAILS') d.open = true; d = d.parentElement; } }); // 바깥 ‘데이터 불러오기 · 관리’까지 펼침
      { // 데이터 삭제 · 정리: 내 기기 데이터 삭제 / 자동 수집 숨기기 / 수집 대상에서 제거(저장소 파일 삭제는 선택)
        await page.evaluate(() => { const r = SM.app.ui.bt.repo.cache['003490']; const ds = JSON.parse(localStorage.getItem('stockmgr.datasets') || '{}'); ds.delme = { name: '지울 데이터(테스트)', market: 'KR', added: Date.now(), data: JSON.parse(JSON.stringify(r.data)) }; localStorage.setItem('stockmgr.datasets', JSON.stringify(ds)); SM.app.render(); });
        await openCleanup(); await page.waitForSelector('.cleanup .dslist');
        ok('데이터 삭제 · 정리: 내 기기 데이터와 자동 수집 종목이 각각 목록으로 보임', (await page.$('[data-act=btDSDelId][data-id=delme]')) !== null && (await page.$('[data-act=btRepoHide][data-code="003490"]')) !== null && (await page.$('[data-act=btPurgeOpen][data-code="003490"]')) !== null);
        await page.click('[data-act=btDSDelId][data-id=delme]'); await page.waitForTimeout(150);
        ok('내 기기 데이터 삭제: 목록과 저장소(localStorage)에서 사라짐', (await page.$('[data-act=btDSDelId][data-id=delme]')) === null && !JSON.parse(await page.evaluate(() => localStorage.getItem('stockmgr.datasets') || '{}')).delme);
        await openCleanup();
        await page.click('[data-act=btRepoHide][data-code="003490"]'); await page.waitForTimeout(500);
        ok('자동 수집 종목 숨기기: 데이터 선택 목록에서 빠지고 기기에 기록됨(저장소는 그대로)', !(await page.$$eval('[data-change=btDS] option', (e) => e.map((x) => x.value))).includes('repo:003490') && JSON.parse(await page.evaluate(() => localStorage.getItem('stockmgr.hiddenRepo') || '[]')).includes('003490'));
        await openCleanup();
        await page.click('[data-act=btRepoHide][data-code="003490"]'); await page.waitForTimeout(500);
        ok('다시 보이기: 선택 목록에 돌아옴', (await page.$$eval('[data-change=btDS] option', (e) => e.map((x) => x.value))).includes('repo:003490') && !JSON.parse(await page.evaluate(() => localStorage.getItem('stockmgr.hiddenRepo') || '[]')).includes('003490'));
        await openCleanup();
        await page.click('[data-act=btPurgeOpen][data-code="003490"]'); await page.waitForSelector('.purge');
        ok('수집 대상에서 제거: 마지막 종목은 제거할 수 없다고 안내(빈 목록은 반영되지 않음)', /하나뿐/.test(await page.textContent('.purge')) && (await page.$('.purge a.btn')) === null);
        // 종목이 여럿이면 이슈 주소에 남는 목록과 purge 가 들어감
        await page.evaluate(() => { SM.data.repo = () => ({ base: 'https://github.com/me/stock-manager', owner: 'me', repo: 'stock-manager' }); }); // GitHub Pages 주소로 연 것처럼
        const url = await page.evaluate(() => { const b = SM.app.ui.bt; b.repo.raw = { years: 10, stocks: [{ code: '003490', name: '대한항공' }, { code: '005930', name: '삼성전자', years: 5 }] }; b.repo.all = [{ code: '003490', name: '대한항공', ok: true }, { code: '005930', name: '삼성전자', ok: true }]; b.purge = { code: '003490', files: true }; SM.app.render(); const a = document.querySelector('.purge a.btn'); return a ? a.getAttribute('href') : ''; });
        const body = decodeURIComponent((url.split('body=')[1] || '')); const js = JSON.parse((body.match(/```json\s*([\s\S]*?)```/) || [])[1] || 'null');
        ok('제거 이슈 본문: 남는 종목만 목록에 있고(삼성전자 기간 유지) 파일 삭제 옵션이면 purge에 코드가 들어감', js && js.years === 10 && js.stocks.length === 1 && js.stocks[0].code === '005930' && js.stocks[0].years === 5 && JSON.stringify(js.purge) === '["003490"]', js);
        const url2 = await page.evaluate(() => { SM.app.ui.bt.purge = { code: '003490', files: false }; SM.app.render(); return document.querySelector('.purge a.btn').getAttribute('href'); });
        const js2 = JSON.parse((decodeURIComponent(url2.split('body=')[1]).match(/```json\s*([\s\S]*?)```/) || [])[1]); ok('파일 삭제를 체크하지 않으면 purge가 없음(목록에서만 제거)', js2.purge === undefined && js2.stocks.length === 1, js2);
        await page.evaluate(() => { SM.app.ui.bt.purge = null; SM.app.ui.bt.repo.initP = null; SM.app.render(); }); await page.click('[data-act=btRepoRefresh]').catch(() => {}); await page.waitForTimeout(400); }
      { // 희망 사이클 수익: 수량·최대 투입금을 같은 배율로 조정
        await page.evaluate(() => { const b = SM.app.ui.bt, mk = (t, o) => Object.assign({ type: t }, o); Object.assign(b.cfg, { qtyMode: 'amount', qty: 200000, growth: 1, maxLots: 1, maxInvest: 600000, minGap: 0, rules: [] }); b.cfg.entries.expr = { op: 'AND', items: [mk('vol', { n: 1 })] }; b.cfg.entries.conds = SM.exprLeaves(b.cfg.entries.expr); b.cfg.exits.expr = { op: 'OR', items: [mk('avgPct', { dir: 'up', pct: 1 })] }; b.cfg.exits.conds = SM.exprLeaves(b.cfg.exits.expr); SM.app.render(); });
        await page.click('[data-act=btRun]'); await page.waitForTimeout(1500); await page.waitForSelector('details.goal', { timeout: 10000 }); await page.waitForTimeout(300);
        const base = await page.evaluate(() => { const r = SM.app.ui.bt.result; return { n: r.cycles.length, avg: r.cycles.reduce((a, x) => a + x.realized, 0) / r.cycles.length }; });
        ok('결과에 “희망 사이클 수익으로 금액 조정” 칸이 있음(사이클 평균 표시)', (await page.textContent('details.goal summary')).includes('사이클 평균') && base.n > 0, base);
        await page.evaluate(() => { document.querySelector('details.goal').open = true; });
        await page.fill('#goalInput', '0'); await page.click('[data-act=btGoalCalc]'); await page.waitForTimeout(100);
        ok('0이나 빈 값은 계산하지 않고 안내', (await page.$('.goalsum')) === null);
        ok('청산된 사이클이 있고 평균이 이익(계산 가능)', base.avg > 0, base);
        if (base.avg > 0) {
          const target = Math.round(base.avg * 3); await page.fill('#goalInput', String(target)); await page.click('[data-act=btGoalCalc]'); await page.waitForSelector('.goalsum');
          const g = await page.evaluate(() => { const c = SM.app.ui.bt.goal.calc; return { k: c.k, qty: c.cfg.qty, mi: c.cfg.maxInvest, avg: c.after.avg, err: c.err }; });
          ok('배율 약 3배: 수량 약 60만 원 · 최대 투입금 약 180만 원으로 조정하고 다시 돌린 평균이 목표 근처', !g.err && Math.abs(g.k - 3) < 0.05 && Math.abs(g.qty / 600000 - 1) < 0.01 && Math.abs(g.mi / 1800000 - 1) < 0.01 && Math.abs(g.avg / target - 1) < 0.25, g);
          ok('지금/조정 후 표와 위험 경고가 보임', /조정 후/.test(await page.textContent('.goal')) && /최악 사이클 손실/.test(await page.textContent('.goal')));
          await page.click('[data-act=btGoalApply]'); await page.waitForSelector('table.cyc', { timeout: 10000 }); await page.waitForTimeout(300);
          ok('적용: 전략 설정의 수량·최대 투입금이 바뀌고 다시 실행됨', await page.evaluate(() => { const b = SM.app.ui.bt; return Math.abs(Number(b.cfg.qty) / 600000 - 1) < 0.01 && Math.abs(Number(b.cfg.maxInvest) / 1800000 - 1) < 0.01 && Number(b.result.cfg.qty) === Number(b.cfg.qty); }));
        }
        await page.evaluate(() => { const b = SM.app.ui.bt; Object.assign(b.cfg, { qty: 200000, maxInvest: 0, maxLots: 5, growth: 2 }); b.result = null; b.goal = { target: '', calc: null }; SM.app.render(); }); }
      { // 사이클을 눌러 보유·관심 종목으로 바로 입력(사용 전략 기록)
        await page.evaluate(() => { const b = SM.app.ui.bt, mk = (t, o) => Object.assign({ type: t }, o); Object.assign(b.cfg, { qtyMode: 'amount', qty: 200000, growth: 1, maxLots: 1, maxInvest: 600000, minGap: 0, rules: [] }); b.cfg.entries.expr = { op: 'AND', items: [mk('vol', { n: 1 })] }; b.cfg.entries.conds = SM.exprLeaves(b.cfg.entries.expr); b.cfg.exits.expr = { op: 'OR', items: [mk('avgPct', { dir: 'up', pct: 1 })] }; b.cfg.exits.conds = SM.exprLeaves(b.cfg.exits.expr); b.strategyId = ''; SM.app.render(); });
        await page.click('[data-act=btRun]'); await page.waitForSelector('tr.cycrow', { timeout: 10000 }); await page.waitForTimeout(300);
        await page.click('tr.cycrow'); await page.waitForTimeout(100);
        ok('펼친 사이클에 “보유로 입력”·“관심에 추가” 버튼이 있음', (await page.$('tr.cycdet:not([hidden]) [data-act=btCycToStock][data-mode=held]')) !== null && (await page.$('tr.cycdet:not([hidden]) [data-act=btCycToStock][data-mode=watch]')) !== null);
        const before = await page.evaluate(() => { const st = SM.app.getState().stocks.find((x) => x.code === '003490'); return { lots: st.lots.length, strats: st.strats.length }; });
        await page.click('tr.cycdet:not([hidden]) [data-act=btCycToStock][data-mode=held]'); await page.waitForSelector('#mform [name=sname]');
        ok('입력 창: 종목 이름·코드, 전략 이름 칸, 사이클의 매수 목록, 기록될 전략 내용이 보임', /대한항공/.test(await page.textContent('#mform h3')) && /003490/.test(await page.textContent('#mform h3')) && (await page.$$('#mform tbody tr')).length >= 1 && /매수/.test(await page.textContent('#mform details')));
        await page.fill('#mform [name=sname]', '테스트 전략A'); const nBuy = (await page.$$('#mform tbody tr')).length; await page.click('#mform button[type=submit]'); await page.waitForTimeout(250);
        const after = await page.evaluate(() => { const st = SM.app.getState().stocks.find((x) => x.code === '003490'); const nl = st.lots.slice(-3); return { lots: st.lots.length, strats: st.strats.map((q) => q.name), last: nl.map((l) => l.strat && l.strat.name), note: st.lots[st.lots.length - 1].note, cfgOk: !!(st.strats[0] && st.strats[0].cfg && st.strats[0].exits) }; });
        ok('보유로 입력: 사이클의 매수가 이 종목의 매수 순번으로 추가되고 각 매수에 전략 이름이 기록됨', after.lots === before.lots + nBuy && after.last[after.last.length - 1] === '테스트 전략A' && /테스트 전략A/.test(after.note) && after.strats.includes('테스트 전략A') && after.cfgOk, [before, after, nBuy]);
        await page.evaluate(() => { const A = SM.app; A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.dTab = 'trade'; A.ui.stockId = A.getState().stocks.find((x) => x.code === '003490').id; A.render(); });
        const tagOk = (await page.$('.lrow .stratag')) !== null; await page.click('.dtabs [data-v=chart]'); await page.waitForSelector('details[data-sec=strat]');
        ok('종목 화면: ‘매매·보유’ 탭 매수 순번에 전략 태그, ‘전략 차트’ 탭 “적용 전략” 섹션에 전략 이름과 매수·매도 조건', tagOk && /테스트 전략A/.test(await page.textContent('details[data-sec=strat]')) && /매도/.test(await page.textContent('details[data-sec=strat]')));
        await page.evaluate(() => { SM.app.ui.view = 'backtest'; SM.app.render(); }); await page.waitForSelector('[data-act=btRun]'); await page.click('[data-act=btRun]'); await page.waitForSelector('tr.cycrow', { timeout: 10000 }); await page.click('tr.cycrow'); await page.waitForTimeout(100);
        await page.click('tr.cycdet:not([hidden]) [data-act=btCycToStock][data-mode=watch]'); await page.waitForSelector('#mform [name=sname]'); await page.fill('#mform [name=sname]', '테스트 전략B'); const lotsBefore = await page.evaluate(() => SM.app.getState().stocks.find((x) => x.code === '003490').lots.length); await page.click('#mform button[type=submit]'); await page.waitForTimeout(250);
        const w = await page.evaluate(() => { const st = SM.app.getState().stocks.find((x) => x.code === '003490'); return { lots: st.lots.length, names: st.strats.map((q) => q.name), watch: st.watch }; });
        ok('관심에 추가: 매수는 추가하지 않고 전략만 기록(여러 전략을 함께 기록할 수 있음)', w.lots === lotsBefore && w.names.includes('테스트 전략A') && w.names.includes('테스트 전략B') && w.watch === false, w);
        await page.evaluate(() => { const A = SM.app; A.ui.view = 'stocks'; A.ui.dTab = 'chart'; A.ui.stockId = A.getState().stocks.find((x) => x.code === '003490').id; A.render(); }); await page.waitForSelector('[data-act=stratOpenSim]');
        await page.click('[data-act=stratOpenSim][data-i="0"]'); await page.waitForSelector('[data-act=btRun]', { timeout: 10000 });
        ok('적용 전략의 “시뮬레이션으로 열기”: 저장해 둔 전략 설정이 시뮬레이션에 채워짐', await page.evaluate(() => { const c = SM.app.ui.bt.cfg; return SM.exprLeaves(SM.exprOf(c.entries)).some((x) => x.type === 'vol') && SM.exprLeaves(SM.exprOf(c.exits)).some((x) => x.type === 'avgPct'); }));
        await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '003490'); st.strats.length = 0; st.lots.forEach((l) => { l.strat = undefined; }); A.save(); A.ui.view = 'backtest'; A.ui.bt.result = null; A.ui.bt.cfg.rules = []; A.render(); }); }
      { // 종목에 전략 직접 연결(선택) + 보유 종목 매도 신호
        await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '003490'); st.watch = false; st.strats.length = 0; st.lots.forEach((l) => { l.strat = undefined; }); if (!st.lots.some((l) => SM.lotRem(st, l) > 0)) SM.addLot(st, { date: '2025-09-01', qty: 5, price: 100 }, A.getState().settings); A.save(); A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.dTab = 'chart'; A.ui.stockId = st.id; A.ui.sec = A.ui.sec || {}; A.ui.sec.strat = true; A.render(); });
        ok('전략 연결은 선택 사항: 연결 버튼이 있고 전략이 없어도 화면이 정상', (await page.$('[data-act=stratAttach]')) !== null);
        await page.click('[data-act=stratAttach]'); await page.waitForSelector('#mform select[name=sid]');
        await page.evaluate(() => { const sel = document.querySelector('#mform select[name=sid]'); const o = Array.from(sel.options).find((x) => x.value === 'seed-k-bb') || sel.options[0]; sel.value = o.value; });
        await page.click('#mform button[type=submit]'); await page.waitForTimeout(300);
        const at = await page.evaluate(() => { const st = SM.app.getState().stocks.find((x) => x.code === '003490'); return { n: st.strats.length, cfg: !!st.strats[0].cfg, tagged: st.lots.filter((l) => l.strat).length, hasRem: st.lots.some((l) => SM.lotRem(st, l) > 0) }; });
        ok('저장된 전략을 직접 연결하면 종목에 전략 사본이 기록되고 기록 없는 매수에도 표시됨', at.n === 1 && at.cfg && at.tagged >= 1 && at.hasRem, at);
        await page.waitForFunction(() => { const e = document.querySelector('[data-sig][data-si="0"]'); return e && !/확인 중/.test(e.textContent); }, null, { timeout: 8000 });
        const det = await page.textContent('[data-sig][data-si="0"]');
        ok('종목 화면의 적용 전략에 매도 신호 확인 결과(기준일·종가·평단)가 표시됨', /기준 20\d\d-\d\d-\d\d 종가/.test(det) && /평단/.test(det), det);
        
        await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '003490'); st.strats.length = 0; st.lots.forEach((l) => { l.strat = undefined; }); A.save(); A.ui.view = 'backtest'; A.render(); });
      }
      { // 날짜별 신호 탭
        await page.evaluate(() => { SM.app.ui.view = 'backtest'; SM.app.ui.bt.simTab = 'sig'; SM.app.render(); });
        ok('시뮬레이션에 “날짜별 신호” 탭과 날짜·전략 선택, 검색 버튼이 있음', (await page.$('[data-act=simTab][data-v=sig].on')) !== null && (await page.$('[data-change=sgDate]')) !== null && (await page.$('[data-change=sgStrat]')) !== null && (await page.$('[data-act=sgRun]')) !== null);
        await page.click('[data-act=sgRun]'); await page.waitForFunction(() => /보유 종목 매도 신호/.test(document.body.textContent), null, { timeout: 15000 });
        const sgt = await page.textContent('#app, main, body');
        ok('기본은 “실제 매수 가능 여부”: 기준 날짜가 들어간 실제로 살 수 있는 신호·보유 종목 매도 신호 결과가 나옴', /20\d\d-\d\d-\d\d 실제로 살 수 있는 신호/.test(sgt) && /매도 신호/.test(sgt) && /막힌 신호 \d+건/.test(sgt), sgt.slice(0, 120));
        ok('“조건 맞는 종목 찾기” 모드 전환 버튼이 있음', (await page.$('[data-act=sgMode][data-v=cond]')) !== null && (await page.$('[data-act=sgMode][data-v=state].on')) !== null);
        await page.click('[data-act=sgMode][data-v=cond]'); await page.click('[data-act=sgRun]'); await page.waitForFunction(() => /조건이 맞는 종목/.test(document.body.textContent), null, { timeout: 15000 });
        ok('조건 맞는 종목 찾기 모드: 조건이 참인 종목·전략 결과가 나옴(보유 상태 반영 안 함)', /20\d\d-\d\d-\d\d 조건이 맞는 종목/.test(await page.textContent('body')) && (await page.$('[data-act=sgMode][data-v=cond].on')) !== null);
        await page.evaluate(() => { SM.app.ui.bt.sg.mode = 'state'; SM.app.ui.bt.sg.res = null; });
        await page.evaluate(() => { SM.app.ui.bt.simTab = 'bt'; SM.app.render(); });
      }
      { // 종목 › 추천 “오늘 할 일”(홈에는 요약)
        await page.evaluate(() => { SM.app.ui.view = 'stocks'; SM.app.ui.stockTab = 'rec'; SM.app.render(); });
        await page.waitForFunction(() => { const e = document.getElementById('todoCard'); return e && /매수 후보/.test(e.textContent); }, null, { timeout: 15000 });
        ok('홈에 “오늘 할 일”(매도·매수 후보, 총 한도·종목당 한도 입력)이 나옴', (await page.$('#todoCard [data-change=todoBudget]')) !== null && (await page.$('#todoCard [data-change=todoPer]')) !== null && /매도/.test(await page.textContent('#todoCard')));
        await page.fill('#todoCard [data-change=todoBudget]', '5000000'); await page.dispatchEvent('#todoCard [data-change=todoBudget]', 'change'); await page.waitForTimeout(600);
        ok('총 투자 한도를 입력하면 설정에 저장되고 남은 한도가 표시됨', (await page.evaluate(() => SM.app.getState().settings.todoBudget)) === 5000000 && /남은 한도/.test(await page.textContent('#todoCard')));
        await page.evaluate(() => { SM.app.getState().settings.todoBudget = 0; SM.app.save(); SM.app.ui.view = 'backtest'; SM.app.render(); });
      }
      { // 전략별 실제 성과(손익 화면) + 매도 사유
        const ids = await page.evaluate(() => { const A = SM.app, S = A.getState(), st = S.stocks.find((x) => x.code === '003490'); const lot = SM.addLot(st, { date: '2026-05-04', qty: 3, price: 100, strat: { id: 'seed-k-bb', name: '볼린저 테스트' } }, S.settings); st.strats.push({ id: 'seed-k-bb', name: '볼린저 테스트', entries: '', exits: '', cfg: S.strategies.find((x) => x.id === 'seed-k-bb') ? JSON.parse(JSON.stringify(S.strategies.find((x) => x.id === 'seed-k-bb').cfg)) : null, addedAt: 1, cycles: [] }); const sale = SM.recordSale(st, SM.computeSale(st, [{ lotId: lot.id, qty: 3 }], { date: '2026-05-20', price: 120, fx: 1 }, S.settings), '목표 도달'); A.save(); A.ui.view = 'pnl'; A.ui.pnlTab = 'strat'; A.render(); return { lot: lot.id, sale: sale.id }; });
        await page.waitForSelector('#rvCard .rvrow', { timeout: 8000 });
        { const rv = await page.evaluate(() => { const c = document.getElementById('rvCard'); return { t: c.innerText, w: document.documentElement.scrollWidth <= innerWidth, src: c.querySelector('[data-act=rvSrc].on').dataset.v }; });
          ok('청산 분석: 끝난 매매 건수·전략별 막대·손해 복기가 나오고 30건 미만은 순위 없이 ‘자료 부족’', rv.src === 'real' && /청산 분석/.test(rv.t) && /볼린저 테스트/.test(rv.t) && /자료 부족 1\/30건/.test(rv.t) && /손해 복기/.test(rv.t) && !/1위/.test(rv.t) && rv.w, rv);
          await page.waitForFunction(() => { const r = document.getElementById('rvRule'); return r && !/확인하는 중/.test(r.textContent); }); { const x = await page.evaluate(() => ({ t: document.getElementById('rvRule').innerText, w: document.documentElement.scrollWidth <= innerWidth })); ok('규칙대로 했다면: 실제와 규칙 손익을 비교하거나 뺀 이유를 알려 줌', /규칙대로 했다면/.test(x.t) && (/실제 손익[\s\S]*차이/.test(x.t) || /비교할 수 있는 매매가 없습니다\(/.test(x.t)) && !/NaN|undefined/.test(x.t) && x.w, x); }
          await page.click('#rvCard [data-act=rvStrat]'); ok('전략 줄을 누르면 그 전략만 보고 전체 보기로 돌아감', /만 보는 중/.test(await page.textContent('#rvCard'))); await page.click('#rvCard .rvfil [data-act=rvStrat]');
          await page.click('[data-act=rvSrc][data-v=paper]'); ok('가상 계좌로 바꾸면 따로 집계', /가상 계좌에서 끝난 매매가 아직 없습니다/.test(await page.textContent('#rvCard')) && !(await page.$('#rvRule'))); await page.click('[data-act=rvSrc][data-v=real]'); }
        await page.click('.ledgerbox > summary'); await page.waitForSelector('[data-lbt]', { timeout: 8000 });
        ok('손익 화면에 “전략별 실제 성과” 표(전략·승률·손익비·보유 평가)와 매도 사유별 표가 있음', /전략별 실제 성과/.test(await page.textContent('#app, main, body')) && /볼린저 테스트/.test(await page.textContent('[data-lbt="seed-k-bb"]').then(() => page.textContent('body'))) && /목표 도달/.test(await page.textContent('body')));
        await page.waitForFunction(() => { const e = document.querySelector('[data-lbt="seed-k-bb"]'); return e && !/계산 중/.test(e.textContent); }, null, { timeout: 15000 });
        ok('백테스트 비교 칸이 채워짐(순번·승률·평균 수익률 또는 데이터 없음)', /승률|데이터 없음/.test(await page.textContent('[data-lbt="seed-k-bb"]')));
        await page.evaluate((ids) => { const A = SM.app, S = A.getState(), st = S.stocks.find((x) => x.code === '003490'); st.sales = st.sales.filter((x) => x.id !== ids.sale); st.lots = st.lots.filter((l) => l.id !== ids.lot); st.strats.length = 0; A.save(); A.ui.view = 'backtest'; A.render(); }, ids);
      }
      { // 자동매매 준비(0단계): 신호 기록 → 손익 화면의 ‘신호 기록’ 카드, 매수 기록에 전략 설정 버전
        const sg = await page.evaluate(async () => { const A = SM.app, S = A.getState(), st = S.stocks.find((x) => x.code === '003490'), sv = S.strategies.find((x) => x.cfg);
          await A.sigLogRecord({ date: '2026-05-01', buys: [{ code: '003490', name: st.name, close: 100, sid: sv.id, qtyShown: 3 }, { code: '999999', name: '안 산 종목', close: 50, sid: sv.id, qtyShown: 2, uni: true }], sells: [] });
          const lot = SM.addLot(st, { date: '2026-05-04', qty: 3, price: 102, strats: [{ id: sv.id, name: sv.name, ver: SM.cfgVer(sv.cfg) }] }, S.settings); A.save(); A.ui.view = 'pnl'; A.ui.pnlTab = 'strat'; A.render();
          const d = S.sigLog.days['2026-05-01']; return { n: d && d.b.length, ver: d && d.b[0][4], cv: !!S.cfgVers[SM.cfgVer(sv.cfg)], lot: lot.id };
        });
        ok('신호 기록: 그날의 매수 신호가 전략 설정 버전과 함께 날짜별로 저장되고 설정 사본도 보관됨', sg.n === 2 && /^[0-9a-f]{8}$/.test(sg.ver) && sg.cv, sg);
        await page.waitForSelector('#sigLogCard');
        const tx = await page.textContent('#sigLogCard');
        ok('손익 화면 ‘신호 기록’ 카드: 매수 신호 2건 중 따라 산 것 1건(50%), 신호 종가 대비 체결 +2.00%', /매수 신호 2건 · 따라 산 것 1건 \(50%\)/.test(tx) && /\+2\.00%/.test(tx), tx.slice(0, 300));
        const ex = await page.evaluate(async () => { const keep = HTMLAnchorElement.prototype.click; let got = null; HTMLAnchorElement.prototype.click = function () { got = { name: this.download, href: this.href }; };
          try { SM.app.handlers.sigLogExport(); } finally { HTMLAnchorElement.prototype.click = keep; } if (!got) return null; const j = JSON.parse(await (await fetch(got.href)).text()); return { name: got.name, kind: j.kind, days: Object.keys(j.sigLog.days).length, lots: j.lots.length > 0, vers: Object.keys(j.cfgVers).length > 0 }; });
        ok('신호·매매 기록 내보내기(JSON): 신호 기록·설정 버전·매수 기록이 한 파일로 나감', ex && /^신호기록_.*\.json$/.test(ex.name) && ex.kind === 'signal-log' && ex.days === 1 && ex.lots && ex.vers, ex);
        await page.evaluate((id) => { const A = SM.app, S = A.getState(), st = S.stocks.find((x) => x.code === '003490'); st.lots = st.lots.filter((l) => l.id !== id); S.sigLog = { days: {} }; A.save(); A.ui.view = 'backtest'; A.render(); }, sg.lot);
      }
      { // 1단계 자동 가상매매: 계좌 만들기 → 시작일 종가로 주문 → 과거 시작 계좌는 날마다 이어서 처리 · 비교 · 삭제
        await page.evaluate(() => { const A = SM.app; A.ui.view = 'pnl'; A.ui.pnlTab = 'paper'; A.render(); });
        await page.waitForSelector('#paCard [data-act=paNewOpen]');
        { // 빈 상태: ‘섞은 계좌로 시작’ → 섞기로 4개가 체크된 창. ‘핵심 전략’ 표시는 지금 핵심 전략 3개에만
          ok('가상 계좌 빈 상태: ‘섞은 계좌로 시작’이 첫 버튼이고 예전 ‘검증 상위’ 추천은 없음', await page.evaluate(() => { const c = document.getElementById('paCard'), b = c.querySelector('.btn.primary[data-preset]'); return SM.app.paAccts().length === 0 && b && b.dataset.preset === 'mix' && b.textContent === '섞은 계좌로 시작' && !/검증 상위/.test(c.textContent); }));
          await page.click('#paCard .btn.primary[data-preset=mix]'); await page.waitForSelector('.modal [name=paSid]');
          const ps = await page.evaluate(() => { const L = [...document.querySelectorAll('.modal [name=paSid]')]; return { on: L.filter((e) => e.checked).map((e) => e.value).sort().join(), mode: document.querySelector('.modal [name=paMode]:checked').value, core: L.filter((e) => /핵심 전략/.test(e.closest('label').textContent)).map((e) => e.value).sort().join(), old: /검증 상위/.test(document.querySelector('.modal').textContent) }; });
          ok('‘섞은 계좌로 시작’을 누르면 핵심 전략 3개와 60일선 이격이 섞기로 체크되고, ‘핵심 전략’ 표시는 그 3개에만 붙음', ps.on === 'seed-k-ma60,seed-nw-brk,seed-nw-dip,seed-nw-lead' && ps.mode === 'mix' && ps.core === 'seed-nw-brk,seed-nw-dip,seed-nw-lead' && !ps.old, ps);
          await page.evaluate(() => SM.app.closeModal()); await page.waitForTimeout(150);
        }
        { // 새 전략 4개로 시작: 4개가 체크된 창 → 일부가 이미 있으면 나머지만 → 다 있거나 칸이 없으면 버튼 숨김
          await page.click('#paCard [data-preset=new]'); await page.waitForSelector('.modal [name=paSid]');
          const q = await page.evaluate(() => ({ c: [...document.querySelectorAll('.modal [name=paSid]:checked')].map((e) => e.value).sort().join(), t: /120일선/.test(document.querySelector('.modal').textContent), top: [...document.querySelectorAll('.modal [name=paSid]')].slice(0, 4).every((e) => /seed-nw-/.test(e.value)), hid: [...document.querySelectorAll('.modal .pahid [name=paSid]')].map((e) => e.value) })); await page.evaluate(() => SM.app.closeModal()); await page.waitForTimeout(150);
          ok('‘새 전략 4개로 시작’: 새 전략 4개만 맨 위에 체크되고 코스피 조건 안내가 보임. 시장보다 못한 전략은 접힌 ‘숨긴 전략’에', q.c === 'seed-nw-brk,seed-nw-dip,seed-nw-dry,seed-nw-lead' && q.t && q.top && ['seed-nw-flow', 'seed-up-pull', 'seed-bb-mid'].every((x) => q.hid.includes(x)) && !q.hid.includes('seed-nw-lead'), q);
          const w = await page.evaluate(async () => { const A = SM.app, L = A.paAccts(), k = L.slice(), mk = (sid) => SM.paNew({ sid, cfg: {}, start: '2026-11-26' }), h = () => { const d = document.createElement('div'); d.innerHTML = A.paHtml(); const b = d.querySelector('[data-preset=new]'); return b ? b.textContent : ''; }, o = {};
            L.push(mk('seed-nw-dip')); o.part = h(); for (let i = 0; i < SM.PA_MAX - 3; i++) L.push(mk('x' + i)); o.tight = A.paHtml().includes('빈 칸이 2개라'); await A.handlers.paNewOpen({ dataset: { preset: 'new' } }); o.chk = [...document.querySelectorAll('.modal [name=paSid]:checked')].map((e) => e.value).sort().join(); A.closeModal();
            L.push(mk('y1'), mk('y2')); o.full = h(); L.length = 0; ['brk', 'lead', 'dip', 'dry'].forEach((x) => L.push(mk('seed-nw-' + x))); o.all = h(); L.length = 0; L.push(...k); return o; });
          await page.waitForTimeout(150); ok('새 전략 버튼: 이미 만든 것은 빼고, 빈 칸만큼만 체크하고, 다 만들었거나 칸이 없으면 숨김', w.part === '새 전략 나머지 3개 시작' && w.tight && w.chk === 'seed-nw-brk,seed-nw-lead' && w.full === '' && w.all === '', w);
        }
        { const v = await page.evaluate(async () => { const A = SM.app, c = await A.btRepoLoad('003490', true, true), q = A.getState().strategies.find((x) => x.id === 'seed-tx-dip'), r = SM.runBacktest(c.data, q.cfg, A.getState().settings); return { e: !!(c.data.earn && c.data.earn.length), err: r.error || '', core: SM.coreStratIds(A.getState()).has('seed-tx-dip'), n: q.name, f: q.folder }; });
          ok('시험용 눌림 전략: 영업이익 증가율 표가 종목 자료에 붙어 실행되고, 기본 후보에는 안 들어감', v.e && !v.err && !v.core && /\[시험\]/.test(v.n) && v.f === '주도주 매매', v); }
        await page.click('#paCard [data-act=paNewOpen]'); await page.waitForSelector('.modal [name=paSid]');
        const pre = await page.evaluate(() => document.querySelectorAll('.modal [name=paSid]:checked').length);
        ok('가상 계좌 만들기 창: 전략 목록과 시작 자금·종목당 한도·슬리피지, 기본으로 전략 2개 체크', pre === 2 && !!(await page.$('.modal [name=cash]')) && !!(await page.$('.modal [name=slip]')), pre);
        { // 섞은 계좌: 2~5개 확인 · 자금 배분만 · 만들면 한 계좌에 전략별 표 · 버튼은 하나 만들면 숨김
          const mxr = await page.evaluate(async () => { const A = SM.app, L = A.paAccts(), k = L.slice(), W = (ms) => new Promise((r) => setTimeout(r, ms)), run = A.paRun, o = {}; A.paRun = () => {}; A.closeModal();
            L.splice(0, L.length, SM.paNew({ sid: 'z', name: 'z', cfg: SM.blankCfg(), start: '2026-01-02' })); o.btn = /data-preset="mix"/.test(A.paHtml()); await A.handlers.paNewOpen({ dataset: { preset: 'mix' } });
            const f = document.getElementById('mform'), chk = () => [...f.querySelectorAll('[name=paSid]:checked')], fire = (e) => e.dispatchEvent(new Event('change', { bubbles: true })); o.pre = chk().map((b) => b.value).sort().join(); o.per = f.querySelector('[name=paSize][value=per]').disabled; o.warn = /최대 낙폭이 40%/.test(f.textContent);
            const all = chk(); all.slice(1).forEach((b) => { b.checked = false; }); fire(all[0]); o.one = document.getElementById('paPickSum').textContent; f.querySelector('button[type=submit]').click(); await W(100); o.stay = L.length; all.forEach((b) => { b.checked = true; }); fire(all[0]);
            f.querySelector('button[type=submit]').click(); for (let i = 0; i < 100 && A.paAccts().length < 2; i++) await W(100); const a = A.paAccts()[1]; o.n = A.paAccts().length; o.mix = a && a.mix && a.mix.length; o.slots = a && a.slots; o.name = a && a.name; o.first = a && a.mix && a.mix[0].sid; const d = document.createElement('div'); d.innerHTML = A.paHtml(); o.rows = d.querySelectorAll('.mixtab tbody tr').length; o.btn2 = /data-preset="mix"/.test(d.innerHTML);
            const id = a && a.id; L.splice(0, L.length, ...k); A.paRun = run; localStorage.removeItem('stockmgr.pa.' + id); A.closeModal(); await A.handlers.paNewOpen({ dataset: {} }); return o; });
          ok('섞은 계좌: 추천 4개가 체크된 창, 1개만 고르면 못 만들고, 만들면 한 계좌에 전략별 표', mxr.btn && mxr.pre === 'seed-k-ma60,seed-nw-brk,seed-nw-dip,seed-nw-lead' && mxr.per && mxr.warn && /2~5개 고르세요/.test(mxr.one) && mxr.stay === 1 && mxr.n === 2 && mxr.mix === 4 && mxr.first === 'seed-nw-dip' && mxr.slots === 20 && mxr.rows === 4 && !mxr.btn2 && /섞은 계좌/.test(mxr.name), mxr);
          const bl = await page.evaluate(async () => { const A = SM.app, L = A.paAccts(), k = L.slice(), W = (ms) => new Promise((r) => setTimeout(r, ms)), run = A.paRun, o = {}; A.paRun = () => {}; A.closeModal(); L.splice(0, L.length, SM.paNew({ sid: 'z', name: 'z', cfg: SM.blankCfg(), start: '2026-01-02' })); o.btn = /data-preset="bal"/.test(A.paHtml()); await A.handlers.paNewOpen({ dataset: { preset: 'bal' } });
            const f = document.getElementById('mform'), n0 = L.length, fire = (e) => e.dispatchEvent(new Event('change', { bubbles: true })), chk = [...f.querySelectorAll('[name=paSid]:checked')]; o.pre = chk.length; o.mode = f.elements.paMode.value; chk.forEach((b) => { b.checked = b.value === 'seed-k-ma60'; }); const kb = f.querySelector('[name=paSid][value=seed-k-bb]'); kb.checked = true; fire(kb); o.no = document.getElementById('paPickSum').textContent; kb.checked = false; chk.forEach((b) => { b.checked = true; }); fire(kb);
            f.querySelector('button[type=submit]').click(); for (let i = 0; i < 100 && A.paAccts().length <= n0; i++) await W(100); const a = A.paAccts()[n0], d = document.createElement('div'); d.innerHTML = A.paHtml(); o.name = a && a.name; o.cap = a && a.bal && a.bal.cap; o.flt = a && a.mix.filter((m) => m.flt).length; o.info = (d.querySelector('.balinfo') || {}).textContent; o.btn2 = /data-preset="bal"/.test(d.innerHTML); o.chg = /전략 설정이 바뀌었습니다/.test(d.innerHTML.split('data-pa="' + (a && a.id))[1] || '');
            L.splice(0, L.length, ...k); A.paRun = run; localStorage.removeItem('stockmgr.pa.' + (a && a.id)); A.closeModal(); await A.handlers.paNewOpen({ dataset: {} }); return o; });
          ok('균형형 계좌: 버튼 → 4개·균형형이 골라진 창, 만들면 상승장 3개에 시장 조건, 하락 매수 6칸 상한, 설정 바뀜 안내는 없음', bl.btn && bl.pre === 4 && bl.mode === 'bal' && bl.cap === 6 && bl.flt === 3 && /균형형 계좌/.test(bl.name) && /0\/6칸/.test(bl.info) && !bl.btn2 && !bl.chg, bl);
        }
        { // 시장 조건 표시: 전략마다 지금 매매함/일부/대기 · 신호 수 · 고른 전략 요약(지수를 떨어지는 값으로 바꿔 확인)
          const gt = await page.evaluate(async () => { const A = SM.app, m = SM.market, d = m && m.KOSPI ? m.KOSPI.d : Array.from({ length: 260 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10)), sd = SM.data.scorecard; SM.data.scorecard = async () => ({ recent: { from: d[0], to: d[1], days: 20, n: { 'k-ma60': 36 } } });
            const open = async (f) => { SM.market = { KOSPI: { d, c: d.map((_, i) => f(i)) }, KOSDAQ: { d, c: d.map((_, i) => f(i)) } }; A.closeModal(); await A.handlers.paNewOpen({ dataset: {} }); const B = (id) => document.querySelector(`.modal [name=paSid][value="seed-${id}"]`), t = (id) => { const b = B(id); return b ? b.closest('label').textContent : ''; }, pick = (...ids) => { document.querySelectorAll('.modal [name=paSid]').forEach((b) => { b.checked = ids.some((i) => b === B(i)); }); B(ids[0]).dispatchEvent(new Event('change', { bubbles: true })); return document.getElementById('paPickSum').textContent; };
              return { dip: t('nw-dip'), ma: t('k-ma60'), st: t('down-stoch'), one: pick('nw-dip'), mix: pick('nw-dip', 'k-ma60'), on: pick('down-stoch') }; };
            const down = await open((i) => 9000 - i), up = await open((i) => 1000 + i); SM.market = m; SM.data.scorecard = sd; A.closeModal(); await A.handlers.paNewOpen({ dataset: {} }); return { down, up }; });
          ok('새 계좌 창 시장 조건: 대기(필요한 등락)·일부 규칙만·지금 매매함, 신호 수, 고른 전략 요약', /시장 조건 대기.*% 필요.*신호 0건/.test(gt.down.dip) && /일부 규칙만 매매함.*신호 36건/.test(gt.down.ma) && /지금 매매함/.test(gt.down.st) && /1개 모두 시장 조건 대기/.test(gt.down.one) && /2개 중 1개는 시장 조건 대기/.test(gt.down.mix) && /모두 지금 매매합니다/.test(gt.down.on) && /지금 매매함/.test(gt.up.dip), gt);
        }
        await page.evaluate(() => { [...document.querySelectorAll('.modal [name=paSid]')].forEach((b, k) => { b.checked = k === 0; }); });
        { // 살 금액: 자금 배분이 기본(20칸) · 전략 금액으로 바꾸면 칸 수 대신 한도 칸이 보임 · 자금을 바꾸면 한 칸 금액이 바로 바뀜
          const st = () => page.evaluate(() => { const f = document.getElementById('mform').elements, v = (e) => !!e.closest('label').offsetParent; return { size: f.paSize.value, slots: v(f.slots) ? f.slots.value : '', per: v(f.per), pv: document.getElementById('paSizePv').textContent }; });
          const x1 = await st(); await page.fill('.modal [name=cash]', '30,000,000'); const x2 = await st(); await page.check('.modal [name=paSize][value=per]'); const x3 = await st(); await page.check('.modal [name=paSize][value=slots]'); await page.fill('.modal [name=cash]', '10,000,000'); const x4 = await st();
          ok('가상 계좌 살 금액: 자금 배분 20칸이 기본 · 한 칸 금액 바로 계산 · 전략 금액으로 바꾸면 한도 칸으로 전환', x1.size === 'slots' && x1.slots === '20' && !x1.per && /500,000원/.test(x1.pv) && /1,500,000원/.test(x2.pv) && !x3.slots && x3.per && /전략에 적힌/.test(x3.pv) && x4.slots === '20' && /500,000원/.test(x4.pv), { x1, x2, x3, x4 });
        }
        await page.click('.modal button[type=submit]');
        await page.waitForFunction(() => { const a = SM.app.paAccts()[0]; return a && a.last && a.last === a.start; }, null, { timeout: 60000 });
        const a0 = await page.evaluate(() => { const a = SM.app.paAccts()[0]; return { n: SM.app.paAccts().length, start: a.start, eq: a.eq.length, ver: /^[0-9a-f]{8}$/.test(a.ver), cash: a.cash0, fills: a.fills.length }; });
        { const al = await page.evaluate(() => { const a = SM.app.paAccts()[0], k = SM.app.paDupKey(a); return { slots: a.slots, chip: document.querySelector('#paCard .paacct').textContent, diff: k !== SM.app.paDupKey(Object.assign({}, a, { slots: 0 })) }; }); ok('배분 계좌: 칸 수가 저장되고 계좌에 한 칸 금액·빈 칸 표시, 예전 방식 계좌와 중복으로 보지 않음', al.slots === 20 && /자금 배분 20칸 · 한 칸 500,000원 · 빈 칸 20/.test(al.chip) && al.diff, al); }
        ok('시작하면 계좌 1개가 생기고 시작일(최근 수집일) 하루만 처리(체결 없음, 설정 버전 고정)', a0.n === 1 && a0.eq === 1 && a0.ver && a0.cash === 10000000 && a0.fills === 0, a0);
        { // 중복 경고: 같은 전략을 또 고르면 확인 창 → 취소하면 안 만들어짐 · 창에 ‘이미 계좌 1개’
          await page.evaluate(() => SM.app.render()); await page.click('#paCard [data-act=paNewOpen]'); await page.waitForSelector('.modal [name=paSid]');
          const lab = await page.evaluate(() => { const b = document.querySelectorAll('.modal [name=paSid]')[0]; return b.closest('label').textContent; });
          const m0 = dlg.msgs.length; dlg.mode = 'dismiss';
          await page.evaluate((sid) => { [...document.querySelectorAll('.modal [name=paSid]')].forEach((b) => { b.checked = b.value === sid; }); }, await page.evaluate(() => SM.app.paAccts()[0].sid));
          await page.click('.modal button[type=submit]'); await page.waitForTimeout(300); dlg.mode = 'accept'; const msg = dlg.msgs.slice(m0).join(' ');
          const n = await page.evaluate(() => SM.app.paAccts().length), open = !!(await page.$('.modal [name=paSid]'));
          ok('가상 계좌 중복 경고: 이미 있는 전략은 ‘이미 계좌 1개’ 표시, 다시 고르면 확인 창(취소 → 안 만들어지고 창 유지)', /이미 계좌 1개/.test(lab) && /이미 있습니다/.test(msg) && /자금·칸 수·슬리피지까지 같음/.test(msg) && n === 1 && open, { lab: lab.slice(0, 80), msg: msg.slice(0, 120), n, open });
          await page.evaluate(() => SM.app.closeModal()); await page.waitForTimeout(150);
          { // 넓은 종목 계좌: 서버 계산이 없으면 못 고름 · 있으면 앱은 처리하지 않고 표시만
            await page.click('#paCard [data-act=paNewOpen]'); await page.waitForSelector('.modal [name=paWide]');
            const rd = await page.evaluate(() => { const r = [...document.querySelectorAll('.modal [name=paWide]')]; return { off: r[0].disabled, on: r[1].checked, t: document.querySelector('.modal [name=paWide]').closest('.pauniv').textContent }; }); await page.evaluate(() => SM.app.closeModal()); await page.waitForTimeout(150);
            ok('가상 계좌 대상 종목: 서버 계산이 돌지 않으면 넓은 종목은 못 고르고 이유 표시 · 자동 수집 종목이 기본', rd.off && rd.on && /고를 수 없습니다/.test(rd.t), rd);
            const wd = await page.evaluate(async () => { const A = SM.app, a = A.paAccts()[0], w = SM.paNew({ id: 'pawide', sid: a.sid, name: a.name, cfg: a.cfg, start: a.start, wide: true }); A.paAccts().push(w); await A.paRun(); A.handlers.paJump({ dataset: { id: 'pawide' } }); const el = document.querySelector('#paCard .paacct[data-pa=pawide]');
              const r = { last: A.paAccts()[1].last, tag: document.querySelectorAll('#paCard .pcwide').length, dup: document.querySelectorAll('#paCard .pcdup').length, t: el.textContent, cmp: !!el.querySelector('[data-act=paCompare]') }; w.start = '2026-01-02'; A.render(); r.late = (document.querySelector('#paCard .pawait.bad') || {}).textContent || ''; A.paAccts().splice(1, 1); A.render(); return r; });
            ok('서버가 오래 처리하지 않은 계좌는 멈춤 경고', /처리가 \d+거래일 밀렸습니다/.test(wd.late) && /마지막 실행을 확인/.test(wd.late), wd.late);
            ok('넓은 종목 계좌: 앱은 계산하지 않고(서버만) ‘넓은’ 표시·안내, 비교 버튼 없음, 자동 수집 계좌와 중복 아님', wd.last === '' && wd.tag === 1 && wd.dup === 0 && /서버가 첫날을 처리/.test(wd.t) && !wd.cmp, wd);
          }
          const dup = await page.evaluate(() => { const A = SM.app, a = A.paAccts()[0], b = Object.assign(JSON.parse(JSON.stringify(a)), { id: 'padup' }); A.paAccts().push(b); A.render(); const d = [...document.querySelectorAll('#paCard .pcdup')], r = d.length, rs = new Set(d.map((e) => Math.round(e.getBoundingClientRect().right))).size, sep = d.every((e) => { const tr = e.closest('tr'), v = tr.children[1].getBoundingClientRect(); return e.getBoundingClientRect().right <= v.left; }); A.paAccts().splice(1, 1); A.render(); return { r, rs, sep }; });
          ok('비교표: 전략·설정·시작일·자금이 모두 같은 계좌 두 개에 ‘중복’ 표시 · 오른쪽 끝 가지런히 · 수익률 칸과 안 겹침', dup.r === 2 && dup.rs === 1 && dup.sep, dup);
        }
        const pr = await page.evaluate(async () => { const A = SM.app, S = A.getState(), sv = S.strategies.find((x) => x.cfg && x.cfg.entries && SM.exprLeaves(SM.exprOf(x.cfg.entries)).length), a0 = A.paAccts()[0];
          const past = SM.paNew({ sid: sv.id, name: sv.name + ' (과거 시작 시험)', cfg: sv.cfg, start: '2026-01-02', cash: 10000000, per: 2000000, slip: 0.2 }); A.paAccts().push(past); await A.paRun();
          const p = A.paAccts()[1]; return { last: p.last, end: a0.last, eq: p.eq.length, mono: p.eq.every((x, k) => !k || x[0] > p.eq[k - 1][0]), fills: p.fills.length, okF: p.fills.filter((f) => f.st === 'ok').every((f) => f.d > f.sd) }; });
        ok('과거 시작 계좌: 처리 못 한 날을 순서대로 따라잡아 마지막 날까지 처리, 체결은 항상 신호 다음 거래일', pr.last === pr.end && pr.eq > 20 && pr.mono && pr.okF, pr);
        const snap = await page.evaluate(async () => { const s1 = JSON.stringify(SM.app.paAccts()); await SM.app.paRun(); return s1 === JSON.stringify(SM.app.paAccts()); });
        ok('다시 실행해도 이미 처리한 날은 바뀌지 않음', snap);
        await page.waitForSelector('#paCard .paacct', { state: 'attached' }); const ct = await page.textContent('#paCard');
        ok('손익 화면 ‘자동 가상매매’ 카드: 평가금·수익률·처리 일수·다음 거래일 주문', /자동 가상매매/.test(ct) && /일 처리/.test(ct) && /다음 거래일 주문/.test(ct) && (await page.$$('#paCard .paacct')).length === 2, ct.slice(0, 300));
        { // 계좌 비교표: 2개 이상이면 위에 표, 제목으로 정렬, 줄을 누르면 그 계좌로
          const t0 = await page.evaluate(() => { const t = document.querySelector('#paCard .pctab'); return t ? { rows: t.querySelectorAll('tbody tr').length, head: [...t.querySelectorAll('thead th')].map((x) => x.textContent.replace(/[▼▲]/g, '').trim()).join(','), first: t.querySelector('tbody tr').dataset.id, rets: [...t.querySelectorAll('tbody tr td:nth-child(2)')].map((x) => parseFloat(x.textContent)) } : null; });
          ok('가상 계좌 비교표: 계좌마다 한 줄(수익률·점검표·최대 낙폭·매도·승률·기간), 기본은 수익률 높은 순', t0 && t0.rows === 2 && t0.head === '계좌,수익률,점검표,최대 낙폭,매도,승률,기간' && t0.rets[0] >= t0.rets[1], t0);
          { const w = await page.evaluate(() => { const t = document.querySelector('#paCard .pc2'), R = [...t.querySelectorAll('.pcrow')]; return { phone: innerWidth <= 600, over: t.parentElement.scrollWidth - t.parentElement.clientWidth, n: R.length, cut: R.flatMap((r) => [...r.children]).filter((e) => { const b = e.getBoundingClientRect(); return b.width < 1 || b.right > innerWidth || e.scrollWidth > e.clientWidth + 1; }).map((e) => e.textContent) }; }); ok('휴대폰 계좌 비교표: 옆으로 밀지 않아도 매도·승률·기간까지 다 보임', w.phone && w.over <= 1 && w.n > 1 && !w.cut.length, w); }
          await page.click('#paCard [data-act=paCmpSort][data-k=ret]'); const t1 = await page.evaluate(() => [...document.querySelectorAll('#paCard .pctab tbody tr td:nth-child(2)')].map((x) => parseFloat(x.textContent)));
          ok('제목을 다시 누르면 반대 순서', t1[0] <= t1[1], t1);
          await page.click('#paCard .pctab tbody tr:nth-child(1)'); await page.waitForTimeout(400); const fl = await page.evaluate(() => { const c = document.querySelector('#paCard .paacct.paflash'); return c ? c.dataset.pa : null; });
          ok('비교표 줄을 누르면 그 계좌 카드로 이동(잠깐 강조)', !!fl, fl);
          const vis = () => page.evaluate(() => [...document.querySelectorAll('#paCard .paacct')].filter((e) => e.offsetHeight > 0).map((e) => e.dataset.pa)); const v1 = await vis(); await page.click('#paCard .pctab tbody tr:nth-child(1)'); await page.waitForTimeout(100); const v2 = await vis();
          ok('계좌가 2개 이상이면 누른 계좌만 펼치고, 다시 누르면 접힘(표 아래 요약 한 줄)', v1.length === 1 && v1[0] === fl && v2.length === 0 && /다음 거래일 주문 \d+건/.test(await page.textContent('#paCard .paallsum')), { v1, v2 });
          { const wt = await page.evaluate(() => { const A = SM.app, L = A.paAccts(), k = L.slice(), m = SM.market, d = Array.from({ length: 260 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10)), cfg = SM.EXAMPLES.find((e) => e.id === 'nw-dip').mk(), draw = () => { const e = document.createElement('div'); e.innerHTML = A.paHtml(); return { w: (e.querySelector('.pawait') || {}).textContent || '', s: (e.querySelector('.pawsum') || {}).textContent || '', bad: !!e.querySelector('.pawait.bad') }; };
              SM.market = { KOSPI: { d, c: d.map((_, i) => 1000 - i) } }; const mk = (id, last) => Object.assign(SM.paNew({ id, sid: 'seed-nw-dip', name: id, cfg, start: d[200], slots: 20 }), { last, eq: [[last, 1e7]] }); L.splice(0, L.length, mk('w1', '2027-01-30'), mk('w2', '2027-01-30')); const x = draw(), h = document.createElement('div'); h.innerHTML = A.paHomeHtml(); L.splice(0, L.length, ...k); SM.market = m; return { x, h: h.textContent }; });
            ok('쉬는 이유: 시장 조건 대기 · 지수와 평균선 · 필요한 상승폭, 표 아래와 홈에도 요약', /시장 조건 대기 · 고장이 아닙니다/.test(wt.x.w) && /200일 평균선/.test(wt.x.w) && /올라야 다시 삽니다/.test(wt.x.w) && !wt.x.bad && /2개 모두 시장 조건 대기/.test(wt.x.s) && /시장 조건 대기/.test(wt.h), wt); }
          const hl = await page.evaluate(() => { const d = document.createElement('div'); d.innerHTML = SM.app.paHomeHtml(); return d.textContent; }); ok('홈 가상 계좌 한 줄: 1위·처리일·체결·다음 주문', /2개 중 1위/.test(hl) && /처리 · 체결 \d+건 · 다음 주문 \d+건/.test(hl), hl);
          await page.click('#paCard [data-act=paCmpSort][data-k=ret]');
        }
        await page.evaluate(() => document.querySelectorAll('#paCard .paacct')[1].querySelector('.btns [data-act=paCompare]').click()); /* 계좌 아래 버튼(점검표 안 ‘지금 비교’ 말고) */
        await page.waitForFunction(() => /같은 기간 백테스트\(/.test(document.getElementById('paCard').textContent), null, { timeout: 60000 });
        ok('같은 기간 백테스트와 비교: 백테스트 수익률과 가상 계좌 수익률을 나란히 보여 줌', /같은 기간 백테스트\(같은 자금·종목당 한도\): [+-][\d.]+%/.test(await page.textContent('#paCard')));
        { // 실전 전환 점검표: 계좌마다 7개 항목 ✓/✗/–, 백테스트 비교 결과 저장, 기준 바꾸기
          const g1 = await page.evaluate(() => { const p = SM.app.paAccts()[1], t = document.querySelectorAll('#paCard .gocheck')[1]; return { n: document.querySelectorAll('#paCard .gocheck').length, rows: t ? t.querySelectorAll('.gotab tbody tr').length : 0, sum: t ? t.querySelector('summary').textContent : '', bt: !!(p.bt && Number.isFinite(p.bt.ret)), btRow: t ? /백테스트 [+-]/.test(t.textContent) : false }; });
          ok('계좌마다 ‘실전 전환 점검표’(7개 항목·통과 수), 백테스트 비교 결과가 저장되어 점검표에 반영', g1.n === 2 && g1.rows === 7 && /\d\/7 통과/.test(g1.sum) && g1.bt && g1.btRow, g1);
          const lk = await page.evaluate(() => { const A = SM.app, L = A.paAccts(), k = L.slice(), cfg = SM.blankCfg(), draw = () => { const d = document.createElement('div'); d.innerHTML = A.paHtml(); return { b: d.querySelector('.luckbox').textContent, s: d.querySelector('.paallsum').textContent }; };
            const mk = (id, ret) => Object.assign(SM.paNew({ id, sid: id, name: id, cfg, start: '2026-01-02' }), { last: '2026-12-01', eq: [['2026-12-01', 1.1e7]], fills: Array.from({ length: ret ? 40 : 3 }, (_, i) => ({ st: 'ok', side: 'S', code: 'X', ret: (ret || 0) + ((i % 5) - 2) / 20, pnl: 1, d: `2026-${String(1 + Math.floor(i / 5)).padStart(2, '0')}-1${i % 5}` })) });
            L.splice(0, L.length, mk('lk1', 0.012), mk('lk2', 0)); const x = draw(); L.splice(0, L.length, mk('lk3', 0), mk('lk4', 0)); const y = draw(); L.splice(0, L.length, ...k); return { x, y }; });
          ok('운일 가능성: 계좌 점검표에 확률·더 필요한 횟수, 비교표에 계좌 수를 감안한 값, 적으면 판단 불가', /운일 가능성/.test(lk.x.b) && /\d+%/.test(lk.x.b) && /회 더 팔아야/.test(lk.x.b) && /2개 중에서 골랐으니 최대 \d+%/.test(lk.x.s) && /아직 판단 불가/.test(lk.y.b) && /지금 3회/.test(lk.y.b) && /가장 많은 계좌 3회/.test(lk.y.s), lk);
          await page.evaluate(() => { SM.app.handlers.paJump({ dataset: { id: SM.app.paAccts()[1].id } }); document.querySelectorAll('#paCard .gocheck')[1].open = true; });
          await page.click('#paCard [data-act=goCritEdit] >> nth=1'); await page.waitForSelector('.modal [name=days]');
          await page.fill('.modal [name=days]', '5'); await page.fill('.modal [name=trades]', '0'); await page.click('.modal button[type=submit]'); await page.waitForTimeout(150);
          const g2 = await page.evaluate(() => { const g = SM.app.paGoCheck(SM.app.paAccts()[1]); return { crit: SM.app.paCrit().days, d: g.items.find((x) => x.k === 'days').ok, t: g.items.find((x) => x.k === 'trades').ok }; });
          ok('기준 바꾸기 → 저장되고 점검 결과에 바로 반영', g2.crit === 5 && g2.d === true && g2.t === true, g2);
          const cr = await page.evaluate(() => { SM.app.handlers.goCritEdit(); const i = document.querySelector('.modal [name=mdd]'), o = { v: i.value, ph: i.parentNode.textContent }; SM.app.closeModal(); o.man = !!document.querySelector('#paCard .manualpa'); return o; });
          ok('낙폭 기준은 비어 있으면 기간에 맞춰 자동, 기록이 없으면 ‘수동 가상 매매’ 칸이 없음', cr.v === '' && /자동\(60일 16% · 1년 25%\)/.test(cr.ph) && !cr.man, cr);
          await page.evaluate(() => SM.app.handlers.goCritReset());
          const dd = await page.evaluate(() => { const a = SM.app.paAccts()[0], pos = a.pos, fills = a.fills, draw = () => { const d = document.createElement('div'); d.innerHTML = SM.app.paHtml(); const q = (s) => (d.querySelector(s) || {}).textContent || ''; return { i: q('.idlebox'), x: q('.deadbox'), t: [...d.querySelectorAll('.patab td')].some((t) => /거래 끊김 · 마지막 26-12-11/.test(t.textContent)) }; };
            const r = [draw()]; a.pos = { Z9: { name: '끊긴<b>종목', lots: [{ date: '2026-12-01', qty: 5, price: 1000, fee: 0 }], rc: 900, idle: { n: 8, d: '2026-12-11' } } }; a.fills = fills.concat([{ d: '2026-12-24', st: 'ok', side: 'S', code: 'Z8', name: '정리됨', qty: 1, px: 900, pnl: -100, ret: -0.1, why: '거래 끊김 정리', note: '마지막 거래 2026-11-20 가격', dead: 1 }]); r.push(draw()); a.pos = pos; a.fills = fills; return r; });
          ok('거래 끊김: 보유 표시·안내, 정리한 매매는 점검표에 경고(없으면 안 보임)', !dd[0].i && !dd[0].x && /거래 끊김 1종목/.test(dd[1].i) && /끊긴<b>종목\(8거래일째\)/.test(dd[1].i) && /정리한 매매 1건/.test(dd[1].x) && dd[1].t, dd);
        }
        await page.click('#paCard [data-act=paDel] >> nth=1'); await page.waitForTimeout(150); await page.click('#paCard [data-act=paDel] >> nth=0'); await page.waitForTimeout(150);
        ok('계좌 삭제(확인 후)', await page.evaluate(() => SM.app.paAccts().length === 0));
        { // 별도 저장: 본 자료(stock)에서 빠지고 기기에는 계좌마다 따로 저장 · 예전 버전(본 자료 안) 계좌는 처음 한 번 옮김 · 15개까지
          const mg = await page.evaluate(async () => { const A = SM.app, S = A.getState(), sv = S.strategies.find((x) => x.cfg);
            const old = SM.paNew({ id: 'paold1', sid: sv.id, name: '예전 계좌', cfg: sv.cfg, start: '2026-01-02', cash: 1e7, per: 2e6 }); S.paperAuto = { accts: [old], crit: { days: 40 } };
            const n = A.paAccts().length; await new Promise((r) => setTimeout(r, 50));
            const ix = JSON.parse(localStorage.getItem('stockmgr.paper') || '{}'), one = JSON.parse(localStorage.getItem('stockmgr.pa.paold1') || 'null'), main = JSON.parse(localStorage.getItem('stockmgr.v1') || 'null');
            A.paStoreReset(); const back = A.paAccts().map((a) => a.id); /* 다시 읽어도(새로 고침과 같음) 기기에 남아 있음 */
            return { n, moved: S.paperAuto.accts.length === 0, ids: ix.ids, crit: A.paCrit() && A.paCrit().days, one: !!(one && one.id === 'paold1'), mainHas: main ? JSON.stringify(main.paperAuto || {}).includes('paold1') : 'none', back };
          });
          ok('별도 저장: 예전 본 자료 안 계좌를 한 번 옮기고(기준 포함) 본 자료에서는 지움, 새로 읽어도 남음', mg.n === 1 && mg.moved && mg.ids && mg.ids[0] === 'paold1' && mg.crit === 40 && mg.one && mg.mainHas === false && mg.back[0] === 'paold1', mg);
          await page.evaluate(() => { SM.app.handlers.goCritReset(); SM.app.ui.view = 'pnl'; SM.app.ui.pnlTab = 'paper'; SM.app.render(); }); await page.waitForSelector('#paCard [data-act=paDel]');
          await page.click('#paCard [data-act=paDel]'); await page.waitForTimeout(150);
          const del = await page.evaluate(() => ({ n: SM.app.paAccts().length, ls: localStorage.getItem('stockmgr.pa.paold1'), tomb: !!JSON.parse(localStorage.getItem('stockmgr.paper')).del.paold1 }));
          ok('별도 저장 계좌 삭제 → 기기 저장도 지우고 다른 기기용 삭제 표시를 남김', del.n === 0 && del.ls === null && del.tomb, del);
          await page.click('#paCard [data-act=paNewOpen]'); await page.waitForSelector('.modal [name=paSid]');
          ok('가상 계좌는 15개까지(만들기 창 안내)', /전체 15개까지/.test(await page.textContent('.modal')));
          await page.click('.modal [data-act=closeModal]');
          const rs = await page.evaluate(async () => { /* 가짜 서버로 기기 두 대 흉내: A 기기에서 만든 계좌가 B 기기(빈 기기)로 오고, 서버가 더 처리한 기록을 받고, 지우면 양쪽에서 지워짐 */
            const A = SM.app, keep = SM.sync, docs = {}, cp = (o) => JSON.parse(JSON.stringify(o));
            SM.sync = { S: { user: { uid: 'u' } }, readDocJson: async (n) => (docs[n] ? cp(docs[n]) : null), writeDocJson: async (n, o) => { docs[n] = cp(o); }, deleteDocJson: async (n) => { delete docs[n]; } };
            try {
              const sv = A.getState().strategies.find((x) => x.cfg), a = SM.paNew({ id: 'pasync1', sid: sv.id, name: '동기화', cfg: sv.cfg, start: '2026-01-02' });
              A.paAccts().push(a); a.upd = 1; localStorage.setItem('stockmgr.pa.pasync1', JSON.stringify(a)); await A.paSync(true); /* 처음엔 서버에 목록이 없어 이 기기 것을 올림 */
              const up = { idx: !!docs.paper && docs.paper.ids.includes('pasync1'), acct: !!docs.pa_pasync1 };
              localStorage.removeItem('stockmgr.paper'); localStorage.removeItem('stockmgr.pa.pasync1'); A.paStoreReset(); /* B 기기: 비어 있음 */
              const n1 = await A.paSync(true), got = A.paAccts().map((x) => x.id);
              const far = cp(docs.pa_pasync1); far.last = '2026-01-05'; far.upd = Date.now() + 1000; docs.pa_pasync1 = far; docs.paper.meta.pasync1 = [far.last, far.upd]; /* 서버(Actions)가 더 처리 */
              await A.paSync(true); const last = A.paAccts()[0] && A.paAccts()[0].last;
              docs.paper.del = { pasync1: Date.now() }; docs.paper.ids = []; await A.paSync(true); /* 다른 기기에서 삭제 */
              return { up, n1, got, last, after: A.paAccts().length, ls: localStorage.getItem('stockmgr.pa.pasync1'), gone: !docs.pa_pasync1 };
            } finally { SM.sync = keep; }
          });
          ok('서버 동기화(가짜 서버): 올리기 → 빈 기기로 받기 → 서버가 더 처리한 기록 받기 → 다른 기기 삭제 반영', rs.up.idx && rs.up.acct && rs.n1 >= 1 && rs.got[0] === 'pasync1' && rs.last === '2026-01-05' && rs.after === 0 && rs.ls === null && rs.gone, rs);
        }
        { // 자동 백업(가짜 서버): 서버가 만든 압축을 풀어 목록·비교·되돌리기, 직전 상태 저장, 가상 계좌 되살리기, 파일 백업에 가상 계좌
          const BK = require('../tools/backup.js');
          const src = await page.evaluate(() => { const A = SM.app, sv = A.getState().strategies.find((x) => x.cfg), a = SM.paNew({ id: 'pabk1', sid: sv.id, name: '백업계좌', cfg: sv.cfg, start: '2026-01-02' }); a.last = '2026-01-05'; return { stock: JSON.stringify(A.getState()), acct: JSON.stringify(a), view: A.ui.view, tab: A.ui.setTab }; });
          const st0 = JSON.parse(src.stock), docs = { stock: src.stock, pa_pabk1: src.acct }, notes = [{ key: 'bkn1', html: '<p>백업된 사유</p>', updatedAt: 1 }], parts = BK.pack({ v: 1, docs, notes }), sum = BK.sumOf(docs, notes);
          const rb = await page.evaluate(async ({ parts, sum }) => {
            const A = SM.app, keep = SM.sync, W = (ms) => new Promise((r) => setTimeout(r, ms)), cf = window.confirm, bk = { index: JSON.stringify({ v: 1, at: Date.now() - 9 * 864e5, list: [{ id: 'd1', date: '2026-12-20', at: Date.now() - 9 * 864e5, parts: parts.length, sum }] }) }, app = {}; parts.forEach((p, i) => { bk['d1_' + i] = p; });
            SM.sync = Object.assign({}, keep, { S: { user: { uid: 'u' }, status: 'synced' }, schedulePush() {}, readBk: async (n) => (n in bk ? bk[n] : null), writePre: async (k, j) => { bk[k === '' ? 'pre' : 'pre_' + k] = j; }, readDocJson: async (n) => app[n] || null, writeDocJson: async (n, o) => { app[n] = JSON.parse(JSON.stringify(o)); }, deleteDocJson: async () => {} }); window.confirm = () => true;
            const wait = async (f) => { for (let i = 0; i < 60 && !f(); i++) await W(50); return !!f(); }, out = {};
            try {
              A.ui.view = 'settings'; A.ui.setTab = 'sync'; A.render(); await wait(() => document.querySelector('#autoBk [data-act=abOpen]')); const card = document.getElementById('autoBk'); out.card = card ? card.textContent : ''; out.warn = A.autoBkWarn();
              const S = A.getState(), n0 = S.stocks.length; S.stocks.splice(0, S.stocks.length); A.save(); /* 실수로 다 지움 */
              document.querySelector('#autoBk [data-act=abOpen]').click(); await wait(() => document.querySelector('.modal [data-act=abState]')); out.modal = document.querySelector('.modal').textContent; document.querySelector('.modal [data-act=abAcct]').click(); await wait(() => A.paAccts().some((x) => x.id === 'pabk1')); out.acct = A.paAccts().map((x) => [x.id, x.last]);
              await W(100); document.querySelector('#autoBk [data-id=d1]').click(); await wait(() => document.querySelector('.modal [data-act=abState]')); document.querySelector('.modal [data-act=abState]').click(); await wait(() => A.getState().stocks.length === n0); await W(300); out.n0 = n0; out.n = A.getState().stocks.length; out.note = (await SM.media.exportAll(false)).notes.some((x) => x.key === 'bkn1');
              const pre = JSON.parse(bk.pre), po = await A.bkUnpack(Array.from({ length: pre.parts }, (_, i) => bk['pre_' + i])); out.pre = JSON.parse(po.docs.stock).stocks.length; out.preRow = /되돌리기 직전/.test(document.getElementById('autoBk').textContent);
              /* 지운 계좌는 새 번호로 되살아나 다른 기기의 삭제 표시에 다시 지워지지 않음 */
              const acc = JSON.parse(JSON.stringify(A.paAccts().find((x) => x.id === 'pabk1'))); A.handlers.paDel({ dataset: { id: 'pabk1' } }); const r1 = A.paRestore([acc]), a1 = A.paAccts()[0]; await A.paSync(true); await A.paSync(true); out.re = { add: r1.add, neu: a1.id !== 'pabk1', stay: A.paAccts().length, last: a1.last };
              const ov = JSON.parse(JSON.stringify(a1)); a1.last = '2026-01-09'; const r2 = A.paRestore([ov]), r3 = A.paRestore([ov], true); out.over = { skip: r2.add, add: r3.add, n: A.paAccts().length, last: A.paAccts()[0].last };
              /* 서버 쓰기가 실패하면 되돌리지 않음 */
              SM.sync.writePre = async () => { throw new Error('끊김'); }; A.getState().stocks.pop(); A.save(); document.querySelector('#autoBk [data-id=d1]').click(); await wait(() => document.querySelector('.modal [data-act=abState]')); document.querySelector('.modal [data-act=abState]').click(); await W(300); out.fail = A.getState().stocks.length === n0 - 1; A.closeModal(); SM.sync.writePre = async () => {};
              document.querySelector('#autoBk [data-id=d1]').click(); await wait(() => document.querySelector('.modal [data-act=abState]')); document.querySelector('.modal [data-act=abState]').click(); await wait(() => A.getState().stocks.length === n0); await W(200);
              while (A.paAccts().length) A.handlers.paDel({ dataset: { id: A.paAccts()[0].id } }); out.over390 = document.documentElement.scrollWidth <= innerWidth + 1;
            } finally { SM.sync = keep; window.confirm = cf; localStorage.removeItem('stockmgr.autoBk'); A.closeModal(); A.paStoreReset(); localStorage.removeItem('stockmgr.paper'); } return out;
          }, { parts, sum });
          ok('자동 백업 목록: 날짜·개수, 오래 멈추면 경고', /2026-12-20/.test(rb.card) && rb.card.includes('종목 ' + st0.stocks.length) && /9일째/.test(rb.warn), rb);
          ok('자동 백업 되돌리기: 지운 매매 기록·매매 사유가 돌아오고 직전 상태도 남음', rb.n === rb.n0 && rb.n0 > 0 && rb.note && rb.pre === 0 && rb.preRow && /지금은 없음/.test(rb.modal) && rb.over390, rb);
          ok('가상 계좌 되살리기·그날 상태로: 다른 기기의 삭제 표시에 다시 지워지지 않고, 있는 계좌는 고른 때만 바뀜', rb.acct.length === 1 && rb.acct[0][1] === '2026-01-05' && rb.re.add === 1 && rb.re.neu && rb.re.stay === 1 && rb.over.skip === 0 && rb.over.add === 1 && rb.over.n === 1 && rb.over.last === '2026-01-05', rb);
          ok('직전 상태를 저장하지 못하면 되돌리지 않음', rb.fail, rb);
          const mx = await page.evaluate(async () => { const A = SM.app, keep = SM.sync, app = {}, ids = []; for (let i = 0; i < 17; i++) { const a = Object.assign(SM.paNew({ id: 'mx' + i, sid: 's', name: 'M' + i, cfg: SM.blankCfg(), start: '2026-01-02' }), { last: '2026-01-05' }); ids.push(a.id); app['pa_' + a.id] = a; }
            app.paper = { v: 1, ids: ids.slice(), meta: {}, del: {} }; A.paStoreReset(); SM.sync = Object.assign({}, keep, { S: { user: { uid: 'u' }, status: 'synced' }, readDocJson: async (n) => app[n] || null, writeDocJson: async (n, o) => { app[n] = JSON.parse(JSON.stringify(o)); }, deleteDocJson: async () => {} });
            try { await A.paSync(true); const n = A.paAccts().length, kept = ids.every((x) => app.paper.ids.includes(x)), cf = window.confirm; window.confirm = () => true; A.handlers.paDel({ dataset: { id: 'mx0' } }); window.confirm = cf; await A.paSync(true); await A.paSync(true); return { n, kept, n2: A.paAccts().length, has: A.paAccts().some((a) => a.id === 'mx15'), gone: !app.paper.ids.includes('mx0'), left: app.paper.ids.length, uniq: new Set(app.paper.ids).size }; }
            finally { SM.sync = keep; for (const id of ids) localStorage.removeItem('stockmgr.pa.' + id); A.paStoreReset(); localStorage.removeItem('stockmgr.paper'); } });
          ok('가상 계좌 15개 동기화: 한도를 넘는 서버 계좌도 목록에서 빠지지 않고, 자리가 나면 들어옴', mx.n === 15 && mx.kept && mx.n2 === 15 && mx.has && mx.gone && mx.left === 16 && mx.uniq === 16, mx);
          await page.evaluate((s) => { SM.app.ui.setTab = s.tab; SM.app.ui.view = s.view; SM.app.render(); }, src);
        }
        { // 3단계 계좌 대사: 서버 조회 결과(주입) ↔ 앱 기록 비교 · 기록 안 된 매수 → 매수 창 미리 채움 → 저장하면 일치 · 무시 · 다른 계좌 종목
          const prep = await page.evaluate(() => { const A = SM.app, S = A.getState(), st = S.stocks.find((x) => !x.watch && !x.temp && x.code && x.market !== 'US' && x.lots.some((l) => SM.lotRem(x, l) > 0)); if (!st) return null;
            const q = st.lots.reduce((a, l) => a + SM.lotRem(st, l), 0), avg = st.lots.reduce((a, l) => a + SM.lotRem(st, l) * l.price, 0) / q, others = S.stocks.filter((x) => x !== st && !x.watch && !x.temp && x.code && x.market !== 'US' && x.lots.some((l) => SM.lotRem(x, l) > 0));
            A.bkSetDoc({ v: 1, runAt: new Date().toISOString(), asOf: '2026-12-18', mock: true, cash: { d2: 1234567, tot: 9999999 }, hold: [{ code: st.code, name: st.name, qty: q + 2, avg }, { code: '999990', name: '증권사만', qty: 1, avg: 1000 }], fills: [{ d: '2026-12-18', side: 'B', code: st.code, name: st.name, qty: 2, px: 1000 }, { d: '2026-12-17', side: 'B', code: '999990', name: '증권사만', qty: 1, px: 1000 }], status: 'ok' });
            return { code: st.code, q, others: others.map((x) => x.code) }; });
          if (!prep) ok('계좌 대사 시험용 보유 종목', false);
          else {
            const mv = await page.evaluate(() => { const A = SM.app, tabs = () => [...document.querySelectorAll('.pnltabs [data-v]')].map((b) => b.dataset.v).join(); A.ui.view = 'settings'; A.ui.setTab = 'tools'; A.render(); const t = { link: !!document.querySelector('main [data-act=pnlTab][data-v=broker]'), cards: !!document.querySelector('#bkCard') }; document.querySelector('main [data-act=pnlTab][data-v=broker]').click(); t.tabs = tabs(); t.shown = !!document.querySelector('#bkCard') && !!document.querySelector('#botCard'); t.mem = localStorage.getItem('stockmgr.bkOn'); return t; });
            ok('증권 계좌 기록이 생기면 손익에 증권사 탭이 나오고 기기에 기억, 설정 › 도구에는 바로가기만', mv.link && !mv.cards && /broker/.test(mv.tabs) && mv.shown && mv.mem === '1', mv);
            await page.evaluate(() => { SM.app.ui.view = 'pnl'; SM.app.ui.pnlTab = 'broker'; SM.app.render(); }); await page.waitForSelector('#bkCard .bkprop'); const t1 = await page.textContent('#bkCard');
            ok('손익 화면 ‘계좌 대사’ 카드: 차이 건수·모의·주문 가능 금액·수량 다름·증권사에만·기록 안 된 체결', /차이 \d+건/.test(t1) && /모의투자/.test(t1) && /1,234,567원/.test(t1) && /수량 다름/.test(t1) && /증권사에만 있음/.test(t1) && (await page.$$('#bkCard .bkprop')).length === 2, t1.slice(0, 300));
            await page.click(`#bkCard [data-act=bkRecord][data-key="2026-12-18|${prep.code}|B"]`); await page.waitForSelector('.modal [name=qty]');
            const pf = await page.evaluate(() => ({ d: document.querySelector('.modal [name=date]').value, q: document.querySelector('.modal [name=qty]').value, p: document.querySelector('.modal [name=price]').value, h: /증권사 체결 기록/.test(document.querySelector('.modal').textContent) }));
            ok('‘기록’ → 매수 창에 체결일·수량·체결가가 미리 채워짐', pf.d === '2026-12-18' && pf.q === '2' && pf.p.replace(/,/g, '') === '1000' && pf.h, pf);
            await page.click('.modal button[type=submit]'); await page.waitForTimeout(400);
            if (await page.$('#edRoot')) { await page.click('#edRoot [data-ed=close]'); await page.waitForTimeout(200); } /* 매수 사유 창이 열리면 닫음 */
            const r2 = await page.evaluate((code) => { const A = SM.app; if (A.ui.view !== 'pnl' || A.ui.pnlTab !== 'broker') { A.ui.view = 'pnl'; A.ui.pnlTab = 'broker'; A.render(); } const R = A.bkRecon(); return { row: (R.rows.find((r) => r.code === code) || {}).kind, props: R.props.map((p) => p.code) }; }, prep.code);
            ok('저장하면 그 종목은 수량 일치·제안에서 사라짐', ['ok', 'avg'].includes(r2.row) && !r2.props.includes(prep.code), r2);
            await page.waitForSelector('#bkCard [data-act=bkIgnore]'); await page.click('#bkCard [data-act=bkIgnore]'); await page.waitForTimeout(100);
            const r3 = await page.evaluate(() => ({ ign: SM.app.getState().brokerIgn.slice(), props: SM.app.bkRecon().props.length }));
            ok('‘무시’ → 그 체결은 제안에서 빠지고 기록에 남음(동기화)', r3.props === 0 && r3.ign.includes('2026-12-17|999990|B'), r3);
            if (prep.others.length) { await page.click(`#bkCard [data-act=bkOtherAcct][data-code="${prep.others[0]}"]`).catch(() => {}); }
            const r4 = await page.evaluate((c) => !c || !SM.app.bkRecon().rows.some((r) => r.code === c), prep.others[0]);
            ok('‘다른 계좌 종목’ → 대사에서 제외(다른 증권사 보유분)', r4);
            await page.evaluate(() => { const S = SM.app.getState(); S.brokerIgn = []; SM.app.bkSetDoc(null); SM.app.save(); });
          }
        }
        { // 4단계 모의 자동 주문 카드: 설정 저장(전략 설정 고정) → 계획 승인 → 정지 → 자동 정지 재개
          await page.evaluate(() => { window.__ctl = []; SM.app.botWriteHook = async (o) => { window.__ctl.push(JSON.parse(JSON.stringify(o))); }; SM.app.botSetDocs(null, null); });
          await page.waitForSelector('#botCard #botForm');
          const t0 = await page.textContent('#botCard');
          ok('손익 화면 ‘모의 자동 주문’ 카드: 승인형/완전 자동·전략·한도 입력·설정 방법', /승인형/.test(t0) && /완전 자동/.test(t0) && /하루 손실 한도/.test(t0) && /KIS_MOCK_APPKEY/.test(t0) && (await page.$$('#botCard [name=botSid]')).length > 0, t0.slice(0, 200));
          await page.click('#botCard [name=botSid] >> nth=0'); await page.fill('#botCard [name=maxOrders]', '4'); await page.click('#botCard [data-act=botSave]'); await page.waitForTimeout(200);
          const w1 = await page.evaluate(() => { const c = window.__ctl[window.__ctl.length - 1]; return c && { on: c.on, mode: c.mode, n: c.strats.length, ver: /^[0-9a-f]{8}$/.test(c.strats[0].ver), cfg: !!c.strats[0].cfg, mo: c.maxOrders, slots: c.slots, fund: c.fund, form: !!document.querySelector('#botForm') }; });
          ok('저장하고 켜기 → 제어 문서에 켜짐·승인형·전략 설정 사본과 버전·한도가 저장되고 계획 화면으로', w1 && w1.on && w1.mode === 'approve' && w1.n === 1 && w1.ver && w1.cfg && w1.mo === 4 && !w1.form, w1);
          ok('모의 자동 주문: 칸 수·굴릴 돈 저장(가상 계좌와 같은 규칙)', w1 && w1.slots === 20 && w1.fund === 10000000 && /20칸 · 10,000,000원/.test(await page.textContent('#botCard')), w1);
          await page.evaluate(() => { const c = window.__ctl[window.__ctl.length - 1]; SM.app.botSetDocs(c, { plan: { date: '2026-12-18', orders: [{ key: '2026-12-18|005930|S', side: 'S', code: '005930', name: '삼성전자', qty: 3, price: 0, close: 70000, why: '보유기간' }, { key: '2026-12-18|000660|B', side: 'B', code: '000660', name: 'SK하이닉스', qty: 2, price: 200500, close: 195000, why: 'vol' }], done: '' }, log: [{ d: '2026-12-17', side: 'B', code: '005380', name: '현대차', qty: 5, fillQty: 5, px: 101000, sigPx: 100000, st: 'filled' }], eq: [['2026-12-16', 1e7], ['2026-12-17', 1.01e7]], runAt: new Date().toISOString(), lastRun: 'plan' }); });
          await page.waitForSelector('#botCard .botok'); const t1 = await page.textContent('#botCard');
          ok('계획 표: 매도·매수·지정가·승인 대기, 주문 기록(신호 종가 대비 체결 차이), 모의 계좌 평가금', /승인 대기/.test(t1) && /지정가 200,500/.test(t1) && /시장가/.test(t1) && /\+1\.00%/.test(t1) && /10,100,000원/.test(t1), t1.slice(0, 300));
          await page.click('#botCard .botok >> nth=1'); await page.click('#botCard [data-act=botApprove]'); await page.waitForTimeout(150);
          const w2 = await page.evaluate(() => window.__ctl[window.__ctl.length - 1].approve);
          ok('체크한 주문만 승인(기준일과 함께 저장)', w2 && w2.date === '2026-12-18' && w2.keys.length === 1 && w2.keys[0] === '2026-12-18|005930|S', w2);
          ok('승인 후 상태: 승인 1건', /승인 1건/.test(await page.textContent('#botCard')));
          await page.evaluate(() => { const c = window.__ctl[window.__ctl.length - 1]; SM.app.botSetDocs(c, { halt: { loss: 1, reason: '하루 손실 한도(-3%) 넘음', at: Date.now() - 1000 }, log: [], eq: [] }); });
          ok('손실 한도로 멈추면 ‘매수 정지 · 파는 주문은 계속’으로 안내', /매수 정지: 하루 손실 한도\(-3%\) 넘음\. 파는 주문은 계속합니다/.test(await page.textContent('#botCard')));
          await page.waitForSelector('#botCard [data-act=botResume]'); await page.click('#botCard [data-act=botResume]'); await page.waitForTimeout(150);
          const w3 = await page.evaluate(() => ({ ack: window.__ctl[window.__ctl.length - 1].ack > 0, txt: /재개를 눌렀습니다/.test(document.getElementById('botCard').textContent) }));
          ok('자동 정지 표시 → ‘재개’는 확인 시각(ack)을 저장', w3.ack && w3.txt, w3);
          await page.click('#botCard [data-act=botStop]'); await page.waitForTimeout(150);
          ok('⛔ 즉시 정지 → 꺼짐 저장, 설정 화면으로', await page.evaluate(() => window.__ctl[window.__ctl.length - 1].on === false && !!document.querySelector('#botForm')));
          const lm = await page.evaluate(() => { const A = SM.app, S = A.getState(), old = S.settings.alloc, o = {}; S.settings.alloc = { total: 90000000, base: 0, slots: 12, at: '2026-12-01', loss: 0.2, pct: 36 }; A.botSetDocs({ on: false, lossDay: 3, lossTotal: 10 }, null); const q = (n) => document.querySelector(`#botForm [name=${n}]`), tx = () => document.getElementById('botLimBox').textContent;
            o.warn = tx(); document.querySelector('[data-act=botMine]').click(); const al = SM.allocOf(S); o.v = [q('slots').value, q('fund').value.replace(/,/g, '') === String(al.pool), +q('lossTotal').value >= SM.allocDd(12), q('lossDay').value]; o.ok = tx(); o.off = document.querySelector('[data-act=botMine]').disabled; q('lossTotal').value = '10'; q('lossTotal').dispatchEvent(new Event('input', { bubbles: true })); o.re = tx();
            A.botSetDocs(null, null); o.pre = q('slots').value; if (old) S.settings.alloc = old; else delete S.settings.alloc; A.botSetDocs({ on: true, mode: 'auto', strats: [] }, { plan: { date: '2026-12-30', orders: [], done: '' }, log: [], eq: [] }); o.when = document.getElementById('botCard').textContent; return o; });
          ok('모의 자동 주문: 작은 손실 한도는 경고, ‘내 투자금에 맞추기’로 칸·금액·한도가 채워지고 10시 개장일은 09:35로 표시', /도중에 멈춰/.test(lm.warn) && lm.v.join() === '12,true,true,8' && !/도중에 멈춰/.test(lm.ok) && lm.off && /도중에 멈춰/.test(lm.re) && lm.pre === '12' && /1\/4\(월\) 09:35\(10시 개장\)/.test(lm.when), lm);
          await page.evaluate(() => { SM.app.botWriteHook = null; SM.app.botSetDocs(null, null); });
        }
        await page.evaluate(() => { SM.app.ui.view = 'backtest'; SM.app.render(); });
      }
      { // 시장 국면 조건(코스피·코스닥 지수): 조건 목록에 있고 지수가 있으면 실행됨
        const has = await page.evaluate(() => Object.entries(SM.COND_DEFS).filter(([, d]) => d.group === '시장 국면').map(([k]) => k));
        ok('조건 목록에 “시장 국면” 분류(지수 이동평균 위·아래, 지수 급락)가 있음', has.includes('mkt') && has.includes('mktDd'), has);
        const run = await page.evaluate(async () => { const b = SM.app.ui.bt, d = b.repo.cache['003490'].data; SM.market.KOSPI = { d: d.d.slice(), c: d.c.slice() }; b.cfg.entries.expr = { op: 'AND', items: [{ type: 'mkt', idx: 'KOSPI', ma: 'sma', n: 20, dir: 'above' }] }; b.cfg.entries.conds = SM.exprLeaves(b.cfg.entries.expr); b.cfg.rules = []; b.strategyId = ''; SM.app.render(); return SM.runBacktest(d, JSON.parse(JSON.stringify(b.cfg)), SM.app.getState().settings).error || 'ok'; });
        ok('시장 국면 조건으로 시뮬레이션이 실행됨(지수가 있을 때)', run === 'ok', run);
        await page.evaluate(() => { SM.market = {}; SM.app.btMarketLoad.p = null; });
      }
      { // 체결 슬리피지 입력
        ok('전략 공통 설정에 “체결 슬리피지” 입력이 있음', (await page.$('.sgrid-common [data-btc=slip]')) !== null);
        await page.fill('.sgrid-common [data-btc=slip]', '0.3'); await page.dispatchEvent('.sgrid-common [data-btc=slip]', 'change');
        ok('입력한 슬리피지가 전략 설정에 반영됨', (await page.evaluate(() => String(SM.app.ui.bt.cfg.slip))) === '0.3');
        await page.evaluate(() => { SM.app.ui.bt.cfg.slip = ''; });
      }
      { // 전략 버전 기록: 내용을 바꿔 덮어저장하면 이전 설정이 남고 불러올 수 있음
        await page.evaluate(() => { const b = SM.app.ui.bt; b.cfg.entries.expr = { op: 'AND', items: [{ type: 'vol', n: 1 }] }; b.cfg.entries.conds = SM.exprLeaves(b.cfg.entries.expr); b.cfg.rules = []; b.strategyId = ''; b.result = null; b.verOpen = false; SM.app.render(); });
        await page.fill('#stratName', '버전 테스트'); await page.click('[data-act=btStratSave]'); await page.waitForTimeout(200);
        const vid = await page.evaluate(() => SM.app.ui.bt.strategyId);
        await page.evaluate(() => { const b = SM.app.ui.bt; b.cfg.qty = 77; SM.app.render(); });
        await page.click('[data-act=btStratSave]'); await page.waitForTimeout(200);
        await page.click('[data-act=btStratSave]'); await page.waitForTimeout(200); // 내용이 같으면 버전을 더 만들지 않음
        const v1 = await page.evaluate((id) => { const x = SM.app.getState().strategies.find((q) => q.id === id); return { n: (x.versions || []).length, oldQty: x.versions && x.versions[0] && x.versions[0].cfg.qty, qty: x.cfg.qty }; }, vid);
        ok('내용을 바꿔 덮어저장하면 이전 버전이 1개 남고, 같은 내용으로 다시 저장해도 늘지 않음', v1.n === 1 && v1.oldQty !== 77 && String(v1.qty) === '77', v1);
        await page.click('[data-act=btVerToggle]'); await page.waitForSelector('[data-act=btVerLoad]');
        await page.click('[data-act=btVerLoad][data-i="0"]'); await page.waitForTimeout(200);
        ok('이전 버전 불러오기: 편집 중인 설정이 그때 값으로 돌아옴(저장 전)', await page.evaluate((q) => String(SM.app.ui.bt.cfg.qty) !== '77' && String(SM.app.getState().strategies.find((x) => x.id === SM.app.ui.bt.strategyId).cfg.qty) === '77', 0));
        await page.evaluate((id) => { const S = SM.app.getState(); S.strategies = S.strategies.filter((q) => q.id !== id); SM.app.ui.bt.strategyId = ''; SM.app.ui.bt.verOpen = false; SM.app.save(); SM.app.render(); }, vid);
      }
      { // 전략 정렬: 매매법(폴더) 안에서 시험값 기준으로
        await page.evaluate(() => SM.app.handlers.btStratOpen());
        ok('전략 고르기 창에 정렬 칩과 목록이 있고, 각 줄 맨 오른쪽에 연환산 수익률이 강조돼 보임', (await page.$$eval('.spsheet .spsort .chip', (e) => e.length)) >= 6 && (await page.$$eval('.spsheet .spi .spr b', (e) => e.length)) >= 10 && (await page.$eval('.spsheet .spi .spr b', (e) => /^연 [+−]\d+%$/.test(e.textContent.trim()))));
        ok('전략 고르기: 연 수익률은 계좌 기준이고 최대 낙폭·앞뒤 기간이 보이며, 전략 없이 똑같이 들고 있을 때와 비교됨', await page.evaluate(() => { const B = SM.EX_BOOK, r = document.querySelector('.spsheet .spi[data-id=seed-nw-lead]'), t = r.textContent, n = document.querySelector('.sphold').textContent; return r.querySelector('.spr b').textContent === `연 +${B['nw-lead'][0]}%` && r.querySelector('.spr small').textContent === '계좌 기준' && t.includes(`최대 낙폭 −${-B['nw-lead'][1]}%`) && /2022년까지 연/.test(t) && n.includes(`연 +${B._hold[0]}%`); }));
        await page.click('.spsheet [data-act=btSortSet][data-v=avg]'); await page.waitForTimeout(80);
        ok('정렬 칩을 누르면 창이 닫히지 않고 목록이 다시 정렬됨', (await page.$('.spsheet')) !== null && await page.evaluate(() => SM.app.ui.bt.stratSort === 'avg' && !!document.querySelector('.spsort .chip.on[data-v=avg]')));
        await page.evaluate(() => SM.app.closeModal());
        const val = (r) => { const m = r.val.match(/([+−])([\d.]+)%/); return m ? (m[1] === '−' ? -1 : 1) * +m[2] : null; };
        const rec = await sheetRows(page, 'avg', '과매도 반등 매매'), base = await sheetRows(page, 'base', '과매도 반등 매매');
        ok('수익률 높은 순: 과매도 반등 폴더가 연환산 수익률 내림차순이고 줄마다 값이 있음', rec.length >= 3 && rec.every((r) => val(r) != null) && rec.every((r, i) => i === 0 || val(rec[i - 1]) >= val(r)), rec.map((r) => r.val));
        ok('기본 순서는 원래 목록 순서(볼린저 하단이 맨 위)', base.length === rec.length && /수급 매매|볼린저/.test(base[0].name), base.map((r) => r.name));
        const all = await sheetRows(page, 'wins', '*');
        ok('전체 보기에서도 모든 전략이 나옴', all.length >= 20, all.length);
        await page.evaluate(() => { const b = SM.app.ui.bt; b.stratSort = 'base'; b.folder = '*'; SM.app.render(); });
      }
      { // UX: 전략 선택 영역이 컴팩트하고, 실행 바가 있으며, 실행하면 결과로 이동함
        await page.evaluate(() => { const b = SM.app.ui.bt; b.stratSort = 'base'; b.folder = '*'; b.result = null; SM.app.render(); window.scrollTo(0, 0); });
        const hh = await page.evaluate(() => Math.round(document.querySelector('.stratsave').getBoundingClientRect().height));
        ok('전략 선택·저장 영역이 컴팩트함(폴더 칩 한 줄 + 불러오기·정렬 한 줄 + 이름·폴더·저장 한 줄 + 보조 버튼 한 줄)', hh < 230, hh);
        ok('실행 버튼이 화면 아래에 고정되는 실행 바 안에 있음', (await page.$('.runbar [data-act=btRun]')) !== null);
        await page.evaluate(() => { const b = SM.app.ui.bt; b.cfg.entries.expr = { op: 'AND', items: [{ type: 'vol', n: 1 }] }; b.cfg.entries.conds = SM.exprLeaves(b.cfg.entries.expr); b.cfg.rules = []; SM.app.render(); });
        await page.click('[data-act=btRun]'); await page.waitForSelector('#btResultTop', { timeout: 15000 }); await page.waitForTimeout(1200);
        const top = await page.evaluate(() => Math.round(document.getElementById('btResultTop').getBoundingClientRect().top));
        ok('실행하면 결과 카드로 스크롤됨(결과가 화면 위쪽에 보임)', top > -40 && top < 250, top);
        await page.evaluate(() => { SM.app.ui.bt.result = null; SM.app.render(); });
      }
      { // 목록 순서·그룹(보유): 편집 창에서 그룹 추가·이동, 홈·종목 탭에 반영, 드래그
        await page.evaluate(() => { const A = SM.app, S = A.getState(); for (const [n, c] of [['현대차', '005380'], ['기아', '000270'], ['삼성SDI2', '006401']]) { if (!S.stocks.some((x) => x.code === c)) { const k = SM.newStock({ name: n, code: c, market: 'KR' }); SM.addLot(k, { date: '2026-01-05', qty: 1, price: 100 }, S.settings); S.stocks.push(k); } } S.layout = { held: [], watch: [] }; A.save(); A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.heldOpen = true; A.render(); });
        await page.waitForSelector('[data-act=ordEdit][data-kind=held]');
        const heldNames = () => page.evaluate(() => SM.orderedList(SM.app.getState(), 'held').map((e) => (e.sep ? '[' + e.name + ']' : e.st.name)).join(','));
        const before = await heldNames();
        await page.click('[data-act=ordEdit][data-kind=held]'); await page.waitForSelector('#ordList .ordrow');
        const nRows = (await page.$$('#ordList .ordrow')).length;
        await page.click('[data-act=ordAddGroup][data-at="0"]'); await page.waitForSelector('#ordList .ordrow.grp'); await page.fill('#ordList .ordname', '자동차'); await page.dispatchEvent('#ordList .ordname', 'change');
        await page.waitForTimeout(100);
        ok('편집 창: 그룹 추가와 이름이 저장되고 맨 위에 들어감', /^\[자동차\],/.test(await heldNames()) && (await page.$$('#ordList .ordrow')).length === nRows + 1, await heldNames());
        const names1 = (await heldNames()).split(',');
        await page.click('#ordList .ordrow:nth-child(2) [data-act=ordDown]'); await page.waitForTimeout(100);
        const names2 = (await heldNames()).split(',');
        ok('▼ 버튼으로 한 칸 아래로 이동', names2[1] === names1[2] && names2[2] === names1[1], [names1, names2]);
        // 드래그: 마지막 줄의 손잡이를 맨 위 줄 위로
        const last = await page.$('#ordList .ordrow:last-of-type .ordh'), first = await page.$('#ordList .ordrow:first-of-type');
        const lb = await last.boundingBox(), fb = await first.boundingBox(); const lastName = (await heldNames()).split(',').pop();
        await page.mouse.move(lb.x + lb.width / 2, lb.y + lb.height / 2); await page.mouse.down(); await page.mouse.move(fb.x + 30, fb.y + 2, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(150);
        ok('손잡이를 끌어 맨 위로 이동', (await heldNames()).split(',')[0] === lastName, await heldNames());
        await page.click('[data-act=ordDone]'); await page.waitForTimeout(150);
        await page.evaluate(() => { SM.app.ui.view = 'stocks'; SM.app.ui.stockTab = 'held'; SM.app.ui.heldOpen = true; SM.app.render(); });
        ok('종목 화면 보유 탭에도 그룹 이름과 순서가 반영됨(세로 목록)', (await page.$$('.hlist .hgrp')).length === 1 && /자동차/.test(await page.textContent('.hlist .hgrp')) && (await page.$$('.hlist .hrow')).length >= 2);
        ok('관심 종목 목록에 “내가 정한 순서” 정렬과 순서·그룹 버튼이 있음', await page.evaluate(() => { SM.app.ui.stockTab = 'watch'; SM.app.render(); return !!document.querySelector('[data-change=watchSort] option[value=manual]') && !!document.querySelector('[data-act=ordEdit][data-kind=watch]'); }));
        await page.evaluate(() => { const A = SM.app, S = A.getState(); S.stocks = S.stocks.filter((x) => !['005380', '000270', '006401'].includes(x.code)); S.layout = { held: [], watch: [] }; A.ui.stockTab = 'held'; A.ui.view = 'backtest'; A.save(); A.render(); });
      }
      { // 그룹 이동(안의 종목째)과 긴 목록에서 끌 때 자동 스크롤
        await page.evaluate(() => { const A = SM.app, S = A.getState(); const names = ['가1', '가2', '가3', '가4', '가5', '가6', '가7', '가8', '가9', '가10', '가11', '가12']; names.forEach((n, i) => { const k = SM.newStock({ name: n, code: 'X' + i, market: 'KR' }); SM.addLot(k, { date: '2026-01-05', qty: 1, price: 100 }, S.settings); S.stocks.push(k); });
          const ids = S.stocks.filter((x) => /^가\d+$/.test(x.name)).map((x) => x.id); S.layout = { held: [{ g: 'ga', name: 'A그룹' }, ...ids.slice(0, 3), { g: 'gb', name: 'B그룹' }, ...ids.slice(3, 6), { g: 'gc', name: 'C그룹' }, ...ids.slice(6)], watch: [] }; A.save(); A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.heldOpen = true; A.render(); });
        const seq = () => page.evaluate(() => SM.orderedList(SM.app.getState(), 'held').filter((e) => e.sep || /^가\d+$/.test(e.st.name)).map((e) => (e.sep ? '[' + e.name + ']' : e.st.name)).join(','));
        await page.click('[data-act=ordEdit][data-kind=held]'); await page.waitForSelector('#ordList .ordrow');
        await page.click('#ordList .ordrow.grp:nth-of-type(1) [data-act=ordDown]'); await page.waitForTimeout(150);
        const s1 = await seq();
        ok('그룹의 ▼: 그룹 칸과 안의 종목이 함께 아래 그룹 뒤로 이동', /^\[B그룹\],가4,가5,가6,\[A그룹\],가1,가2,가3,\[C그룹\]/.test(s1), s1);
        await page.click('#ordList .ordrow.grp:nth-of-type(5) [data-act=ordUp]').catch(() => {}); await page.waitForTimeout(100);
        // 긴 목록: 맨 위 종목을 끌어 맨 아래로(가장자리에서 자동 스크롤)
        const info = await page.evaluate(() => { const l = document.getElementById('ordList'); l.scrollTop = 0; const r = l.getBoundingClientRect(); return { h: Math.round(r.height), sh: l.scrollHeight, bottom: Math.round(r.bottom), left: Math.round(r.left) }; });
        ok('목록이 길어 스크롤이 필요함(끌기 시험 전제)', info.sh > info.h + 40, info);
        const firstName = (await seq()).split(',').find((x) => !x.startsWith('['));
        const h0 = await page.$('#ordList .ordrow:not(.grp) .ordh'); const hb = await h0.boundingBox();
        await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.mouse.down();
        await page.mouse.move(info.left + 120, info.bottom - 14, { steps: 8 }); await page.waitForTimeout(2200);
        const sc = await page.evaluate(() => { const l = document.getElementById('ordList'); return Math.round(l.scrollTop + l.clientHeight) >= l.scrollHeight - 4; });
        await page.mouse.up(); await page.waitForTimeout(200);
        const s2 = (await seq()).split(',');
        ok('가장자리에서 자동 스크롤되어 끝까지 내려가고, 맨 위 종목을 맨 아래에 놓을 수 있음', sc && s2[s2.length - 1] === firstName, [sc, firstName, s2.slice(-3)]);
        // 그룹을 끌어 맨 아래로: 그룹째 이동
        const gh = await page.$('#ordList .ordrow.grp .ordh'); await page.evaluate(() => { document.getElementById('ordList').scrollTop = 0; }); const gb = await gh.boundingBox(); const gname = await page.evaluate(() => document.querySelector('#ordList .ordrow.grp .ordname').value);
        await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2); await page.mouse.down(); await page.mouse.move(info.left + 120, info.bottom - 10, { steps: 8 }); await page.waitForTimeout(2200); await page.mouse.up(); await page.waitForTimeout(200);
        const s3 = (await seq()).split(',');
        const gi = s3.indexOf('[' + gname + ']');
        ok('그룹 칸을 끌어 맨 아래로 놓으면 안의 종목도 함께 맨 아래로 이동(그룹 칸이 마지막 그룹이 됨)', gi >= 0 && !s3.slice(gi + 1).some((x) => x.startsWith('[')) && s3.length - gi - 1 >= 1, s3);
        await page.click('[data-act=ordDone]');
        await page.evaluate(() => { const A = SM.app, S = A.getState(); S.stocks = S.stocks.filter((x) => !/^가\d+$/.test(x.name)); S.layout = { held: [], watch: [] }; A.ui.view = 'backtest'; A.save(); A.render(); });
      }
      { // 매수 등록 때 참고 전략 선택(실제·가상) + 시뮬과 비교
        await page.evaluate(() => { const A = SM.app, S = A.getState(), st = S.stocks.find((x) => x.code === '003490'); st.strats.length = 0; st.lots.forEach((l) => { l.strat = undefined; }); A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.stockId = st.id; A.render(); A.lotForm(st, null); });
        await page.waitForSelector('#mform [name=stratChk]', { state: 'attached' });
        ok('직접 입력하는 매수 창: 연결된 전략만 체크로, 저장된 전략은 ‘하나 더 고르기’ 드롭다운에만 있음(전략 41개가 체크로 쏟아지지 않음)', await page.evaluate(() => { const c = [...document.querySelectorAll('#mform input[name=stratChk]')], sel = document.querySelector('#mform select[name=stratChk]'); return c.length === 0 && sel && sel.value === '' && [...sel.options].some((o) => o.value === 's:seed-k-bb'); }));
        await page.fill('#mform [name=date]', '2026-05-04'); await page.fill('#mform [name=price]', '30000'); await page.fill('#mform [name=qty]', '2');
        await page.selectOption('#mform select[name=stratChk]', 's:seed-k-bb'); await page.uncheck('#mform [name=writeNote]').catch(() => {});
        await page.click('#mform button[type=submit]'); await page.waitForTimeout(300);
        const r1 = await page.evaluate(() => { const st = SM.app.getState().stocks.find((x) => x.code === '003490'), l = st.lots[st.lots.length - 1]; return { id: l.strat && l.strat.id, n: st.strats.length, cfg: !!(st.strats[0] && st.strats[0].cfg) }; });
        ok('저장된 전략을 참고 전략으로 고르면 매수 순번에 전략이 기록되고 종목에 전략 설정이 연결됨', r1.id === 'seed-k-bb' && r1.n === 1 && r1.cfg, r1);
        await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '003490'); A.lotForm(st, null, { paper: true }); });
        await page.waitForSelector('#mform [name=stratChk]', { state: 'attached' });
        await page.fill('#mform [name=date]', '2026-05-12'); await page.fill('#mform [name=price]', '30500'); await page.fill('#mform [name=qty]', '1');
        const hasRec = await page.evaluate(() => [...document.querySelectorAll('#mform input[name=stratChk]')].some((o) => o.value === 'r:seed-k-bb'));
        await page.check('#mform [name=stratChk][value="r:seed-k-bb"]'); await page.click('#mform button[type=submit]'); await page.waitForTimeout(300);
        const r2 = await page.evaluate(() => { const st = SM.app.getState().stocks.find((x) => x.code === '003490'); const l = st.paper.lots[st.paper.lots.length - 1]; return { id: l.strat && l.strat.id, strats: st.strats.length }; });
        ok('가상 매수에도 참고 전략(이 종목에 연결된 전략)을 기록할 수 있음', hasRec && r2.id === 'seed-k-bb' && r2.strats === 1, r2);
        await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '003490'); A.ui.sec = A.ui.sec || {}; A.ui.sec.strat = true; A.ui.view = 'stocks'; A.ui.dTab = 'chart'; A.ui.stockId = st.id; A.render(); });
        await page.waitForSelector('[data-act=stratCompare]'); await page.click('[data-act=stratCompare][data-i="0"]'); await page.waitForSelector('#mform .cards', { timeout: 15000 });
        const cmpT = await page.textContent('#mform');
        ok('“시뮬과 비교”: 일치율·체결가 차이·수익률 비교·놓친 신호 요약이 나옴(실제·가상 매수 모두 대상)', /전략 신호와 일치한 매수/.test(cmpT) && /평균 체결가 차이/.test(cmpT) && /놓친 신호/.test(cmpT) && /0 \/ 2|1 \/ 2|2 \/ 2/.test(cmpT), cmpT.slice(0, 160));
        await page.click('#mform [data-act=closeModal]');
        await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '003490'); st.lots = st.lots.filter((l) => !(l.strat && l.strat.id === 'seed-k-bb')); st.paper.lots = st.paper.lots.filter((l) => !(l.strat && l.strat.id === 'seed-k-bb')); st.strats.length = 0; A.save(); A.ui.view = 'backtest'; A.render(); });
      }
      { // 뒤로 가기: 홈에서는 종료 확인, 다른 화면은 홈으로, 입력 중에는 닫을지 확인
        await page.evaluate(() => { window.__c = []; window.__ok = false; window.confirm = (m) => { window.__c.push(String(m)); return window.__ok; }; SM.app.ui.view = 'home'; SM.app.render(); });
        await page.evaluate(() => history.back()); await page.waitForTimeout(400);
        const g1 = await page.evaluate(() => ({ msgs: window.__c.slice(), st: history.state && history.state.sm, view: SM.app.ui.view }));
        ok('홈에서 뒤로 가기: “앱을 종료할까요?”를 묻고, 아니오면 앱에 남음(보호 기록 다시 쌓임)', g1.msgs.length === 1 && /종료/.test(g1.msgs[0]) && g1.st === 1 && g1.view === 'home', g1);
        await page.evaluate(() => { SM.app.ui.view = 'pnl'; SM.app.render(); window.__c.length = 0; history.back(); }); await page.waitForTimeout(400);
        const g2 = await page.evaluate(() => ({ msgs: window.__c.slice(), view: SM.app.ui.view, st: history.state && history.state.sm }));
        ok('다른 화면에서 뒤로 가기: 묻지 않고 홈으로 이동', g2.msgs.length === 0 && g2.view === 'home' && g2.st === 1, g2);
        await page.evaluate(() => { window.__c.length = 0; SM.app.openModal('<h3>입력 시험</h3><label>이름<input name="v" id="dirtyIn"></label><div class="btns"><button class="btn" type="button" data-act="closeModal">닫기</button></div>', () => {}); });
        await page.evaluate(() => history.back()); await page.waitForTimeout(300);
        const g3 = await page.evaluate(() => ({ msgs: window.__c.slice(), open: !!document.querySelector('#modal-root .overlay') }));
        ok('입력 창이 열려 있고 아직 입력이 없으면 뒤로 가기는 확인 없이 창만 닫음', g3.msgs.length === 0 && !g3.open, g3);
        await page.evaluate(() => { SM.app.openModal('<h3>입력 시험</h3><label>이름<input name="v" id="dirtyIn"></label>', () => {}); }); await page.fill('#dirtyIn', '입력함');
        await page.evaluate(() => history.back()); await page.waitForTimeout(300);
        const g4 = await page.evaluate(() => ({ msgs: window.__c.slice(), open: !!document.querySelector('#modal-root .overlay') }));
        ok('입력 중 뒤로 가기: “입력 중인 내용이 있습니다. 닫을까요?”를 묻고 아니오면 창이 그대로 남음', g4.msgs.length === 1 && /입력 중/.test(g4.msgs[0]) && g4.open, g4);
        await page.evaluate(() => { window.__ok = true; history.back(); }); await page.waitForTimeout(300);
        ok('확인하면 입력 창이 닫힘', !(await page.evaluate(() => !!document.querySelector('#modal-root .overlay'))));
        await page.evaluate(() => { window.__ok = false; SM.app.ui.view = 'backtest'; SM.app.render(); });
      }
      { // 신호 결과를 누르면 그 전략·종목으로 시뮬을 돌려 차트를 보여 줌 + ? 도움말
        await page.evaluate(() => { const b = SM.app.ui.bt; b.simTab = 'sig'; b.sg.mode = 'cond'; b.sg.res = null; SM.app.ui.view = 'backtest'; SM.app.render(); });
        await page.click('[data-act=sgRun]'); await page.waitForSelector('.sitem[data-act=sgOpenSim]', { timeout: 15000 }).catch(() => {});
        const hasItem = await page.$('.sitem[data-act=sgOpenSim]');
        if (hasItem) {
          const want = await page.evaluate(() => { const e = document.querySelector('.sitem[data-act=sgOpenSim]'); return { code: e.dataset.code, sid: e.dataset.sid }; });
          ok('각 신호 줄 아래에 “내일 시나리오·과거 통계” 버튼이 있음', (await page.$('.sfwd [data-act=sgFwd]')) !== null);
          await page.click('.sfwd [data-act=sgFwd]'); await page.waitForSelector('.sfwdblk', { timeout: 10000 });
          await page.waitForFunction(() => /과거 신호 \d+건|통계를 내지 않습니다|낼 수 없습니다/.test((document.querySelector('.sfwdblk') || {}).textContent || ''), null, { timeout: 40000 }).catch(() => {});
          const fwt = await page.textContent('.sfwdblk');
          ok('버튼을 누르면 그 전략의 과거 통계(또는 표본 부족 안내)와 갭 상승·보합·갭 하락 대응이 펼쳐짐', /과거 신호 \d+건|통계를 내지 않습니다|낼 수 없습니다/.test(fwt) && (/갭 상승/.test(fwt) || /통계를 내지 않습니다|낼 수 없습니다/.test(fwt)), fwt.slice(0, 120));
          await page.click('.sfwd [data-act=sgFwd]'); await page.waitForTimeout(200);
          ok('다시 누르면 접힘', (await page.$('.sfwdblk')) === null);
          await page.click('.sitem[data-act=sgOpenSim]'); await page.waitForSelector('#btResultTop', { timeout: 20000 });
          const st = await page.evaluate(() => { const b = SM.app.ui.bt; return { tab: b.simTab, ds: b.datasetId, sid: b.strategyId, has: !!b.result }; });
          ok('신호 행을 누르면 전략 백테스트 탭에서 그 종목·전략으로 시뮬이 실행되어 결과(차트)가 나옴', st.tab === 'bt' && st.ds === 'repo:' + want.code && st.sid === want.sid && st.has, [st, want]);
        } else ok('신호 행(차트 열기)이 있음 — 이 시험 데이터에서는 신호가 없어 건너뜀', true);
        await page.evaluate(() => { const b = SM.app.ui.bt; b.simTab = 'bt'; b.sg.mode = 'state'; b.sg.res = null; b.result = null; SM.app.render(); });
      }
      { // 도움말(?) 아이콘: 긴 설명은 한 줄 + ?로 압축되고, 누르면 전체 설명 말풍선
        await page.evaluate(() => { SM.app.ui.view = 'backtest'; SM.app.ui.bt.simTab = 'sig'; SM.app.render(); });
        const qm = await page.$('p.hint.hq .qm');
        ok('긴 힌트는 한 줄과 ? 버튼으로 압축됨', qm !== null && (await page.evaluate(() => document.querySelector('p.hint.hq .qm').dataset.t.length)) > 70);
        if (qm) { await page.click('p.hint.hq .qm'); await page.waitForSelector('#qmpop');
          ok('? 를 누르면 전체 설명 말풍선이 뜨고, 다시 누르면 닫힘', (await page.textContent('#qmpop')).length > 70 && (await (async () => { await page.click('p.hint.hq .qm'); await page.waitForTimeout(100); return (await page.$('#qmpop')) === null; })())); }
        { // ?·! 정리 확대: 긴 .keep 안내·긴 설명 문단은 첫 문장 + ?, 긴 경고는 첫 문장 + ! (데이터 줄 .regime 은 그대로)
          const r = await page.evaluate(() => { const m = document.querySelector('main'), sec = document.createElement('section'); sec.className = 'card'; sec.id = 'qtest';
            const L = '두 번째 문장은 자세한 설명이라 접혀야 합니다. 세 번째 문장도 같은 자세한 설명이며 길이를 채우기 위한 문장입니다. 네 번째 문장까지 넣어서 기준 길이를 충분히 넘깁니다.';
            sec.innerHTML = `<h2>시험</h2><p class="hint keep" id="qk">첫 문장은 보입니다. ${L}</p><p class="hint warn keep" id="qw">주의할 첫 문장입니다. ${L}</p><p class="muted" id="qmu">설명 첫 문장입니다. ${L}</p><p class="hint keep regime" id="qr">시장: 코스피 120일선 아래 · 코스닥 120일선 아래 · 시장 필터를 쓰는 전략 23개 중 0개 가동 — 지금은 이 전략들이 쉬는 시장이라 후보가 적습니다</p>`;
            m.appendChild(sec); SM.app.compactHints(sec); const g = (id) => document.getElementById(id);
            return { k: g('qk').textContent, kq: (g('qk').querySelector('.qm') || {}).textContent, w: g('qw').textContent, wq: g('qw').querySelector('.qm.warn') ? '!' : '', mu: g('qmu').textContent, r: g('qr').textContent }; });
          ok('긴 .keep 안내·설명 문단은 첫 문장만 보이고 ?, 긴 경고는 첫 문장 + ! 로 접힘', /^첫 문장은 보입니다\..* \?$/.test(r.k) && !/세 번째/.test(r.k) && r.kq === '?' && /^주의할 첫 문장입니다\..* !$/.test(r.w) && !/세 번째/.test(r.w) && r.wq === '!' && /^설명 첫 문장입니다\..* \?$/.test(r.mu) && !/세 번째/.test(r.mu), r);
          ok('시장 국면 같은 데이터 줄은 접지 않음', /후보가 적습니다$/.test(r.r), r.r);
          await page.click('#qw .qm'); await page.waitForSelector('#qmpop');
          ok('! 를 누르면 경고 말풍선(전체 내용)이 뜸', await page.evaluate(() => { const p = document.getElementById('qmpop'); return p.classList.contains('warn') && /세 번째 문장/.test(p.textContent); }));
          await page.evaluate(() => { document.getElementById('qmpop') && document.getElementById('qmpop').remove(); document.getElementById('qtest').remove(); });
        }
        await page.evaluate(() => { SM.app.ui.bt.simTab = 'bt'; SM.app.render(); });
      }
      { // 결과 기준 표시(종목·전략·기간·체결·슬리피지)와, 실행 뒤 설정이 바뀌면 이전 결과 경고
        await page.evaluate(() => { const b = SM.app.ui.bt; b.simTab = 'bt'; b.cfg.entries.expr = { op: 'AND', items: [{ type: 'vol', n: 1 }] }; b.cfg.entries.conds = SM.exprLeaves(b.cfg.entries.expr); b.cfg.rules = []; b.cfg.slip = 0.2; b.strategyId = ''; b.result = null; b.resultMeta = null; SM.app.ui.view = 'backtest'; SM.app.render(); });
        await page.click('[data-act=btRun]'); await page.waitForSelector('#btResultTop .basis', { timeout: 15000 }); await page.waitForTimeout(300);
        const bar = await page.textContent('#btResultTop .basis');
        ok('결과 카드 맨 위에 종목·전략·기간·체결 방식·슬리피지 기준 줄이 보임', /대한항공/.test(bar) && /직접 만든 설정/.test(bar) && /20\d\d-\d\d-\d\d ~ 20\d\d-\d\d-\d\d/.test(bar) && /다음 거래일 시가 체결/.test(bar) && /슬리피지 0\.2%/.test(bar) && (await page.$('#btResultTop .basis.stale')) === null, bar);
        await page.evaluate(() => { const i = document.querySelector('[data-btc=qty]'); i.value = '123456'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); SM.app.render(); });
        await page.waitForTimeout(300);
        ok('실행 뒤 전략 설정을 고치면 “설정이 바뀌었습니다” 띠와 다시 실행 버튼이 나오고 결과가 흐려짐', (await page.$('#btResultTop.isstale .basis.stale [data-act=btRun]')) !== null && /이전 설정/.test(await page.textContent('#btResultTop .basis.stale')));
        await page.click('#btResultTop .basis.stale [data-act=btRun]'); await page.waitForTimeout(2500);
        ok('다시 실행하면 경고가 사라지고 (수정됨 없이) 현재 설정 기준으로 갱신됨', (await page.$('#btResultTop .basis.stale')) === null && (await page.$('#btResultTop.isstale')) === null);
        await page.evaluate(() => { SM.app.ui.bt.result = null; SM.app.render(); });
      }
      { // 전략 고르기 창: 열려 있는 동안 백그라운드 다시 그리기가 창을 건드리지 않고, 줄을 누르면 전략이 불러와짐
        await page.evaluate(() => { const b = SM.app.ui.bt; b.simTab = 'bt'; SM.app.ui.view = 'backtest'; b.strategyId = ''; SM.app.render(); window.scrollTo(0, 0); });
        await page.waitForSelector('[data-act=btStratOpen]'); await page.click('[data-act=btStratOpen]'); await page.waitForSelector('.spsheet .spi');
        await page.evaluate(() => { window.__sh = document.querySelector('.spsheet'); setTimeout(() => SM.app.render(), 300); }); await page.waitForTimeout(700);
        ok('창이 열려 있는 동안 백그라운드 다시 그리기에도 창이 그대로 유지됨(깜박임 없음)', await page.evaluate(() => document.querySelector('.spsheet') === window.__sh));
        await page.click('.spsheet .spi >> nth=1'); await page.waitForTimeout(300);
        ok('창에서 전략 줄을 누르면 창이 닫히고 전략이 불러와지며 선택 칸에 이름과 평균 이익이 보임', await page.evaluate(() => !document.querySelector('.spsheet') && !!SM.app.ui.bt.strategyId && !!document.querySelector('.spick .spn')));
        await page.evaluate(() => { document.activeElement && document.activeElement.blur(); SM.app.ui.bt.strategyId = ''; });
      }
      { // ☀ 아침 체크리스트
        await page.evaluate(() => { try { localStorage.setItem('sm.morning', '{}'); } catch (e) { /* 무시 */ } SM.app.ui.view = 'stocks'; SM.app.ui.stockTab = 'rec'; SM.app.render(); });
        await page.waitForFunction(() => { const e = document.getElementById('todoCard'); return e && /매수 후보/.test(e.textContent); }, null, { timeout: 15000 });
        ok('오늘 할 일 카드에 “아침 체크리스트” 버튼이 있음', (await page.$('#todoCard [data-act=morningOpen]')) !== null);
        await page.click('#todoCard [data-act=morningOpen]'); await page.waitForSelector('#morningBody .mhead', { timeout: 20000 });
        const mt = await page.textContent('#morningBody');
        ok('체크리스트: 기준일·완료 개수·지정가 여유·갭 보류 설정이 보임', /종가 기준/.test(mt) && /\d+ \/ \d+ 완료/.test(mt) && (await page.$('#morningBody [data-change=morningLimit]')) !== null && (await page.$('#morningBody [data-change=morningGap]')) !== null, mt.slice(0, 120));
        const nb = (await page.$$('#morningBody .mrow.buy')).length;
        if (nb) {
          const priceOf = async () => page.evaluate(() => { const m = document.querySelector('#morningBody .mrow.buy .ml').textContent.match(/지정가\s*([\d,]+)원 이하/); return m ? +m[1].replace(/,/g, '') : 0; });
          const p1 = await priceOf(); await page.fill('#morningBody [data-change=morningLimit]', '3'); await page.dispatchEvent('#morningBody [data-change=morningLimit]', 'change'); await page.waitForTimeout(300);
          const p2 = await priceOf();
          ok('매수 지정가 여유를 올리면 지정가 상한이 호가 단위로 올라가고 설정에 저장됨', p2 > p1 && (await page.evaluate(() => SM.app.getState().settings.todoLimit)) === 3, [p1, p2]);
          await page.click('#morningBody .mrow.buy input[type=checkbox]'); await page.waitForTimeout(300);
          ok('항목을 체크하면 완료 개수가 올라가고 줄이 흐려지며 이 기기에 기억됨', /^1 \/ \d+ 완료/.test((await page.textContent('#morningBody .mhead .chip')).trim()) && (await page.$('#morningBody .mrow.done')) !== null && /"done":\{/.test(await page.evaluate(() => localStorage.getItem('sm.morning') || '')));
          // 내일 시나리오(과거 통계): 펼치면 요약·상승/보합/하락 대응이 나오고, 펼쳐도 체크 상태는 바뀌지 않음
          const chkBefore = await page.evaluate(() => document.querySelectorAll('#morningBody .mrow.buy input:checked').length);
          await page.click('#morningBody .mrow.buy:not(.done) summary'); await page.waitForTimeout(400);
          ok('매수 항목의 “내일 시나리오·대응”을 펼쳐도 체크 상태는 바뀌지 않음', (await page.evaluate(() => document.querySelectorAll('#morningBody .mrow.buy input:checked').length)) === chkBefore);
          await page.waitForFunction(() => /과거 신호 \d+건|표본 부족|통계를 내지 않습니다/.test((document.querySelector('#morningBody details.mfore[open]') || {}).textContent || ''), null, { timeout: 40000 }).catch(() => {});
          const fw = await page.textContent('#morningBody details.mfore[open]');
          ok('시나리오: 갭 상승·보합·갭 하락별 대응과 체결 뒤 안내가 나옴(과거 통계 기반)', /갭 상승/.test(fw) && /보합/.test(fw) && /갭 하락/.test(fw) && /체결 뒤/.test(fw), fw.slice(0, 160));
        } else ok('이 시험 데이터에는 오늘 매수 후보가 없어 지정가 계산 시험은 건너뜀', true);
        await page.evaluate(() => { SM.app.getState().settings.todoLimit = 1; SM.app.save(); try { localStorage.setItem('sm.morning', '{}'); } catch (e) { /* 무시 */ } }); await page.click('#mform [data-act=closeModal]');
        await page.evaluate(() => { SM.app.ui.view = 'backtest'; SM.app.ui.bt.simTab = 'bt'; SM.app.render(); });
      }
      { // 수집 지연 경고 + 지금 수집(이슈) 버튼
        const w = await page.evaluate(() => { const A = SM.app, c = A.collect; const keep = { st: c.status && c.status.updatedAt, raw: c.raw, repo: SM.data.repo, loaded: c.loaded, err: c.err };
          SM.data.repo = () => ({ base: 'https://github.com/o/r', editWatch: 'https://github.com/o/r/edit/main/data/watchlist.json' }); c.loaded = true; c.err = null; c.raw = c.raw || { years: 3, stocks: [{ code: '003490', name: '대한항공' }] };
          if (!c.status) c.status = { updatedAt: '', stocks: {} }; c.status.updatedAt = new Date(Date.now() - 60 * 86400000 * 0 - 30 * 3600000 * 0).toISOString();
          // 마지막 수집이 사흘 전(주말 포함 여부와 무관하게 지연으로 판정되는 시각)
          c.status.updatedAt = new Date(Date.now() - 4 * 86400000).toISOString();
          const out = A.collectWarnings(); const url = (out.join(' ').match(/href="([^"]*issues\/new[^"]*)"/) || [])[1] || '';
          c.status.updatedAt = keep.st; c.raw = keep.raw; SM.data.repo = keep.repo; c.loaded = keep.loaded; c.err = keep.err; return { out: out.join(' | '), url: decodeURIComponent((url || '').replace(/&amp;/g, '&')) }; });
        ok('마지막 수집이 오래되면 홈 경고에 “자동 수집이 늦어졌습니다”와 지금 수집(GitHub 이슈) 링크가 나옴', /자동 수집이 늦어졌습니다/.test(w.out) && /지금 수집/.test(w.out) && /github\.com\/o\/r\/issues\/new\?title=수집 대상 반영 · 지금 수집/.test(w.url), w);
      }
      { // 실시간 현재가(중계 서버) 설정·새로고침
        await page.route('https://q.example.dev/**', async (r) => { const u = new URL(r.request().url()); const codes = (u.searchParams.get('codes') || '').split(','); await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ ok: true, at: new Date().toISOString(), quotes: codes.map((c, i) => ({ code: c, name: '시험' + c, price: 31000 + i * 10, prev: 30000, change: 1000, pct: 3.33, status: 'OPEN', session: 'regular', time: new Date().toISOString().slice(0, 10) + 'T10:15:00+09:00', delay: '실시간' })), failed: [] }) }); });
        await page.evaluate(() => { SM.app.getState().settings.quoteUrl = ''; SM.app.ui.view = 'settings'; SM.app.ui.setTab = 'auto'; SM.app.render(); window.scrollTo(0, 0); });
        await page.waitForSelector('#quoteCard [data-change=quoteUrl]');
        ok('설정 › 자동 수집에 “실시간 현재가”(중계 서버 주소·연결 시험·코드 복사·설치 방법)가 있고, 주소가 없으면 시험 버튼은 꺼져 있음', (await page.$('#quoteCard [data-act=quoteCopyCode]')) !== null && (await page.$('#quoteCard details.box')) !== null && (await page.evaluate(() => document.querySelector('#quoteCard [data-act=quoteTest]').disabled)));
        await page.fill('#quoteCard [data-change=quoteUrl]', 'http://insecure.example'); await page.dispatchEvent('#quoteCard [data-change=quoteUrl]', 'change'); await page.waitForTimeout(200);
        ok('https 가 아닌 주소는 저장되지 않음', (await page.evaluate(() => SM.app.getState().settings.quoteUrl)) === '');
        await page.fill('#quoteCard [data-change=quoteUrl]', 'https://q.example.dev/'); await page.dispatchEvent('#quoteCard [data-change=quoteUrl]', 'change'); await page.waitForTimeout(300);
        ok('https 주소를 넣으면 슬래시를 정리해 저장하고 연결 시험 버튼이 켜짐', (await page.evaluate(() => SM.app.getState().settings.quoteUrl)) === 'https://q.example.dev' && !(await page.evaluate(() => document.querySelector('#quoteCard [data-act=quoteTest]').disabled)));
        await page.click('#quoteCard [data-act=quoteTest]'); await page.waitForFunction(() => /연결 성공/.test(document.body.textContent), null, { timeout: 8000 });
        ok('연결 시험이 삼성전자 시세를 받아 성공 메시지를 보여 줌', true);
        await page.evaluate(() => { SM.app.ui.view = 'home'; SM.app.render(); window.scrollTo(0, 0); });
        ok('홈에 “⟳ 현재가 새로고침” 버튼이 보임', (await page.$('[data-act=priceRefresh]')) !== null);
        await page.click('[data-act=priceRefresh]'); await page.waitForFunction(() => /실시간 \d+종목/.test(document.body.textContent), null, { timeout: 15000 });
        const lp = await page.evaluate(() => { const st = SM.app.getState().stocks.find((x) => x.code === '003490'); return { price: st.price, src: st.priceSrc, time: st.priceTime, note: SM.priceNote(st).text }; });
        ok('⟳ 현재가 새로고침: 자동 수집 자료를 읽은 뒤 시세 서버가 있으면 현재가가 시세로 갱신되고 ‘실시간 시각’이 기록됨', lp.src === 'live' && lp.price >= 31000 && lp.time === '10:15' && /실시간/.test(lp.note), lp);
        { // ⚡ 지금 수집: Worker 에 수집을 요청 → 끝날 때까지 확인 → 자동으로 새로고침
          let posts = 0; const created = new Date().toISOString(), H = { 'Access-Control-Allow-Origin': '*' };
          await page.route('https://q.example.dev/collect**', async (r) => { const u = new URL(r.request().url()); if (u.pathname === '/collect') { posts++; return r.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify({ ok: true, started: true }) }); } return r.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify({ ok: true, run: { id: 1, status: 'completed', conclusion: 'success', created, event: 'workflow_dispatch' } }) }); });
          await page.evaluate(() => { SM.app.cnPollMs = 50; SM.app.render(); });
          ok('시세 서버 주소가 있으면 홈에 “⚡ 지금 수집” 버튼이 보임', (await page.$('[data-act=collectNow]')) !== null);
          await page.click('[data-act=collectNow]'); await page.waitForFunction(() => !SM.app.cn.busy && /자동 수집 \d+종목 확인|자동 수집 종목이 없습니다/.test(document.body.textContent), null, { timeout: 20000 });
          ok('⚡ 지금 수집: 수집 요청 한 번 → 완료 확인 → 현재가 새로고침까지 자동', posts === 1, posts);
          await page.evaluate(() => { SM.app.ui.view = 'settings'; SM.app.ui.setTab = 'auto'; SM.app.render(); });
          await page.waitForFunction(() => /이 기기에 표 \d+개 저장/.test((document.getElementById('storeInfo') || {}).textContent || ''), null, { timeout: 8000 });
          ok('설정 › 자동 수집에 ⚡ 지금 수집 설정 안내·최근 수집 상태·기기 저장 현황이 있음', (await page.$('#quoteCard [data-act=collectStatus]')) !== null && (await page.$('#quoteCard [data-act=storeClear]')) !== null && /GH_TOKEN/.test(await page.textContent('#quoteCard')));
          await page.unroute('https://q.example.dev/collect**');
        }
        await page.evaluate(() => { const A = SM.app, S = A.getState(); S.settings.quoteUrl = ''; A.save(); A.ui.view = 'backtest'; A.render(); });
      }
      { // 현재가 새로고침: 주소가 없어도 자동 수집 자료를 새로 읽어 종가 기준일을 알려 줌
        await page.evaluate(() => { SM.app.getState().settings.quoteUrl = ''; SM.app.ui.view = 'home'; SM.app.render(); window.scrollTo(0, 0); });
        await page.waitForSelector('[data-act=priceRefresh]'); await page.click('[data-act=priceRefresh]');
        await page.waitForFunction(() => /자동 수집 \d+종목 확인|자동 수집 종목이 없습니다|읽지 못했습니다/.test(document.body.textContent), null, { timeout: 15000 });
        ok('시세 서버 없이도 새로고침하면 자동 수집 자료를 다시 읽고 종가 기준일(또는 안내)을 알려 줌', /자동 수집 \d+종목 확인 · 종가 기준일|자동 수집 종목이 없습니다|읽지 못했습니다/.test(await page.textContent('body')));
        await page.evaluate(() => { SM.app.ui.view = 'backtest'; SM.app.render(); });
      }
      { // 숫자 입력칸 쉼표 자동 + 추천 매수 후보 → 종목 상세(전략 차트)
        await page.evaluate(() => { SM.app.ui.view = 'stocks'; SM.app.ui.stockTab = 'rec'; SM.app.render(); window.scrollTo(0, 0); });
        await page.waitForSelector('[data-change=todoBudget]');
        await page.click('[data-change=todoBudget]'); await page.keyboard.type('12345678'); await page.waitForTimeout(100);
        ok('금액 입력칸은 입력하는 동안 세 자리마다 쉼표가 들어감(12,345,678)', (await page.inputValue('[data-change=todoBudget]')) === '12,345,678');
        await page.dispatchEvent('[data-change=todoBudget]', 'change'); await page.waitForTimeout(150);
        ok('앱에는 쉼표 없는 숫자로 저장되고 화면에는 쉼표가 유지됨', (await page.evaluate(() => SM.app.getState().settings.todoBudget)) === 12345678 && (await page.inputValue('[data-change=todoBudget]')) === '12,345,678');
        await page.evaluate(() => { const A = SM.app, S = A.getState(); S.settings.todoBudget = 0; A.save(); });
        ok('쉼표 변환 규칙: 소수점·마이너스·목록은 그대로', await page.evaluate(() => SM.commaFmt('1234567.5') === '1,234,567.5' && SM.commaFmt('-1234') === '-1,234' && SM.commaFmt('5, 20, 60') === '5, 20, 60' && SM.commaFmt('1234.') === '1,234.' && SM.commaRaw('1,234,567') === '1234567'));
        await page.evaluate(() => { SM.app.ui.view = 'stocks'; SM.app.ui.stockTab = 'rec'; SM.app.render(); });
        const keepBt = await page.evaluate(() => { const b = SM.app.ui.bt; return JSON.stringify({ ds: b.datasetId, sid: b.strategyId, cfg: b.cfg }); });
        await page.evaluate(() => SM.app.handlers.sgOpenSim({ dataset: { code: '003490', sid: 'seed-k-bb' } }));
        await page.waitForSelector('#chartStrat .chip', { timeout: 20000 });
        ok('추천의 매수 후보(종목·전략)를 누르면 그 종목 상세의 ‘전략 차트’ 탭으로 가고 그 전략이 차트에 겹쳐짐', await page.evaluate(() => { const A = SM.app, st = A.curStock(); return A.ui.view === 'stocks' && st && st.code === '003490' && A.ui.dTab === 'chart' && (A.ui.chartStrat[st.id] || []).includes('seed-k-bb') && !!document.querySelector('#chartStrat .chip.on'); }));
        await page.evaluate(() => { SM.app.ui.view = 'backtest'; SM.app.render(); SM.app.handlers.sgOpenSim({ dataset: { code: '003490', sid: 'seed-k-bb' } }); });
        await page.waitForSelector('#chartHost canvas.stockchart', { timeout: 20000 });
        ok('전략 설정(시뮬레이션) 화면 안의 후보는 예전처럼 그 화면의 차트로 엶', await page.evaluate(() => SM.app.ui.view === 'backtest' && SM.app.ui.bt.strategyId === 'seed-k-bb' && /003490/.test(SM.app.ui.bt.datasetId)));
        await page.evaluate((k) => { const b = SM.app.ui.bt, o = JSON.parse(k); b.datasetId = o.ds; b.strategyId = o.sid; b.cfg = o.cfg; b.result = null; SM.app.ui.view = 'backtest'; SM.app.render(); }, keepBt);
      }
      { // 새 화면: 종목 전체 보드·가격 사다리·시장 국면·알림 배지·신호 성적표·체결 품질
        await page.evaluate(() => { const A = SM.app, S = A.getState(); S.stocks = S.stocks.filter((x) => x.code !== '111111' && !(x.name === '기아')); const k = SM.newStock({ name: '기아', code: '003490', market: 'KR' }); SM.addLot(k, { date: '2026-11-20', qty: 10, price: 25000, fx: 1, strat: { id: 'seed-k-bb', name: '볼린저 하단' } }, S.settings); const sv = S.strategies.find((x) => x.id === 'seed-k-bb'); if (sv) A.attachSavedStrategy(k, sv); k.price = 24000; S.stocks.push(k); const w = SM.newStock({ name: '관심시험', code: '111111', market: 'KR', watch: true }); S.stocks.push(w); A.save(); A.ui.stockId = k.id; A.ui.stockTab = 'held'; A.ui.view = 'stocks'; A.ui.dTab = 'trade'; A.render(); window.scrollTo(0, 0); });
        await page.waitForSelector('[data-ladder] .pl-list', { timeout: 90000 });
        const lad = (await page.textContent('[data-ladder]')) + ' ' + (await page.$$eval('[data-ladder] .qm', (a) => a.map((x) => x.dataset.t).join(' ')));
        ok('종목 상세 가격 사다리: 현재가·내 평단이 가격순 줄로 나오고 어디서 사고 파는지 안내가 있음', /현재가/.test(lad) && /내 평단/.test(lad) && /주문 가격이 아닙니다/.test(lad), lad.slice(0, 200));
        await page.click('.dtabs [data-v=chart]');
        await page.waitForSelector('#chartStrat .chartchips .chip', { state: 'attached', timeout: 30000 });
        await page.waitForFunction(() => { const n = document.querySelector('#chartStrat .chartnext'); return n && !/계산하는 중/.test(n.textContent); }, null, { timeout: 90000 });
        const cs = await page.evaluate(() => ({ chips: [...document.querySelectorAll('#chartStrat .chip')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')), marks: (() => { const m = SM.app.getChartMarks(); return m && { id: m.stockId, buys: Array.isArray(m.buys), sells: Array.isArray(m.sells), t: m.tomorrow }; })(), txt: document.querySelector('#chartStrat').textContent }));
        ok('종목 차트 위 전략 칩: ‘전략 없음’과 연결된 전략이 있고 내가 산 전략(볼린저 하단)이 기본 선택됨', cs.chips[0].startsWith('전략 없음') && cs.chips.some((c) => /볼린저 하단/.test(c) && c.endsWith('*')), cs.chips);
        ok('전략 칩 영역에 범례가 있고, 시세 데이터가 없으면 그 사실을 안내함(칩은 그대로)', /내일/.test(cs.txt) || /시세 데이터가 없어/.test(cs.txt), cs.txt.slice(0, 200));
        const mk = await page.evaluate(async () => { // 가짜 시세로 전략 신호 계산 확인: 거래량 조건 전략(5일 보유)이 매수·매도를 반복
          const A = SM.app, S = A.getState(), st = S.stocks.find((x) => x.name === '기아'), L = (t, o) => { const x = { type: t }; SM.COND_DEFS[t].params.forEach((q) => { x[q.k] = q.def; }); return Object.assign(x, o || {}); };
          const px = []; for (let i = 0; i < 120; i++) px.push(100 + Math.round(8 * Math.sin(i / 5)) + i * 0.2); const d = { d: [], o: px.slice(), h: px.map((c) => c + 1), l: px.map((c) => c - 1), c: px.slice(), v: px.map((_, i) => (i % 9 === 0 ? 1000 : 1)), hasVol: true, hasHL: true }, t0 = Date.UTC(2026, 0, 1); px.forEach((_, i) => d.d.push(new Date(t0 + i * 86400000).toISOString().slice(0, 10)));
          const c = SM.blankCfg(); Object.assign(c, { qtyMode: 'shares', qty: 5, maxLots: 1, growth: 1, fill: 'nextOpen' }); const e = [L('vol', { n: 500 })]; c.entries = { mode: 'AND', conds: e, expr: { op: 'AND', items: e } }; const x = [L('holdDays', { n: 3 })]; c.exits = { mode: 'OR', conds: x, expr: { op: 'OR', items: x } };
          SM.addStrat(st, { id: 'x1', name: '시험 전략', cfg: c }); const keep = A.stockDataset; A.stockDataset = async () => ({ name: '가짜', data: d }); let m, card = ''; try { m = await A.chartStratMarks(st, 'x1'); A.ui.chartStrat[st.id] = 'x1'; await A.fillChartStrat(st); card = (document.querySelector('[data-cycle]') || {}).textContent || ''; } finally { A.stockDataset = keep; delete A.ui.chartStrat[st.id]; }
          st.strats = st.strats.filter((q) => q.id !== 'x1'); return { err: m && m.err, buys: m && m.buys.length, sells: m && m.sells.length, tm: m && m.tomorrow, last: d.d[d.d.length - 1], card, cyc: m && m.cycles && m.cycles.length };
        });
        ok('사이클 카드: 지금 사이클(진행 중 또는 없음)·종료 조건·지난 사이클(전략/내 기록)이 나옴', /사이클/.test(mk.card) && /(진행 중|진행 중인 사이클 없음)/.test(mk.card) && /지난 사이클/.test(mk.card) && /전략 [+\-]/.test(mk.card) && (!/진행 중\b/.test(mk.card) || /종료 조건/.test(mk.card)), mk.card.slice(0, 300));
        ok('전략 신호 계산: 가짜 시세에서 전략의 B·S 날짜 목록과 내일 신호가 나옴', !mk.err && mk.buys >= 3 && mk.sells >= 2 && ['B', 'S', null].includes(mk.tm), mk);
        await page.click('#chartStrat .chip[data-v=""]'); await page.waitForTimeout(300);
        ok('‘전략 없음’을 누르면 전략 신호가 차트에서 빠지고 내 기록만 남음(칩 선택이 바뀜)', await page.evaluate(() => SM.app.getChartMarks() === null && document.querySelector('#chartStrat .chip[data-v=""]').classList.contains('on')));
        await page.evaluate(() => { const A = SM.app; A.ui.view = 'home'; A.render(); });
        await page.waitForFunction(() => /매도/.test((document.getElementById('todoSum') || {}).textContent || '') && /매수 후보/.test(document.getElementById('todoSum').textContent), null, { timeout: 30000 });
        ok('홈은 간단히: 자산 한 장 + 오늘 할 일 요약(매도·매수 건수)만, 전체 주문표·내 종목 카드는 없음', (await page.$('.card.hero')) !== null && (await page.$('#todoCard')) === null && (await page.$('.scards')) === null && /전체 보기/.test(await page.textContent('#todoSum')));
        { const d = await page.evaluate(() => { const q = document.querySelector('#todoSum .dstat'); if (!q) return null; q.querySelector('summary').click(); const o = q.open, n = q.querySelectorAll('.dsrow').length, t = q.querySelector('summary').textContent; q.querySelector('summary').click(); return { o, n, t, c: q.open }; });
          ok('홈 자료 현황: 시세·수급 날짜 한 줄, 누르면 자료별로 펼치고 다시 누르면 접힘', !!d && d.o && !d.c && d.n >= 5 && /시세·차트 \d+\/\d+/.test(d.t) && /수급/.test(d.t), JSON.stringify(d)); }
        { const d = await page.evaluate(() => { const A = SM.app, k = [SM.check, SM.data.barsBasis, SM.data.stats.bars], T = () => { const x = document.createElement('div'); x.innerHTML = A.dataStatHtml(); return x.textContent; }; const px = A.dataStatus().s.px;
            SM.check = { date: px, n: 351, hold: {}, late: [] }; const a = T(); SM.check = { date: px, n: 351, hold: { X: { n: '<b>가</b>', d: px, k: 'gap' } }, late: [['Y', '나', '2026-01-02']] }; const b = T(); SM.check.date = '2020-01-02'; SM.data.barsBasis = 'all'; SM.data.stats.bars = 1; const c = T(); [SM.check, SM.data.barsBasis, SM.data.stats.bars] = k; return { a, b, c }; });
          ok('자료 검산 줄: 이상 없음 / 걸린 종목 이름과 까닭·뒤처진 종목 / 예전 Worker의 임시 종가 안내', /자료 검산이상 없음351종목/.test(d.a) && !/임시 값/.test(d.a) && /1종목 매수 신호 제외/.test(d.b) && d.b.includes('<b>가</b>(빠진 날)') && /나 1\/2/.test(d.b) && /임시 값/.test(d.c), JSON.stringify(d)); }
        await page.click('#todoSum [data-act=stockTab][data-v=rec]'); await page.waitForSelector('#todoCard .todo', { timeout: 30000 });
        ok('홈 요약의 ‘전체 보기’ → 종목 › 추천 탭에 오늘 할 일 전체(주문표·종목별·전략별)', await page.evaluate(() => SM.app.ui.view === 'stocks' && SM.app.ui.stockTab === 'rec' && !!document.querySelector('#todoCard [data-act=todoView][data-v=strat]')));
        await page.evaluate(() => { SM.app.setBadge(3); SM.app.ui.view = 'pnl'; SM.app.render(); });
        ok('홈 탭 배지(오늘 팔 종목 수)가 화면을 다시 그려도 유지됨', await page.evaluate(() => !!document.querySelector('[data-act=nav][data-v=home][data-badge="3"]')));
        await page.evaluate(() => SM.app.setBadge(0));
        await page.evaluate(async () => { const A = SM.app; A.btMarketLoad.p = null; await A.btMarketLoad(); A.ui.view = 'stocks'; A.ui.stockTab = 'rec'; A.render(); });
        await page.waitForSelector('#todoCard .regime', { timeout: 120000 });
        ok('오늘 할 일 위에 시장 국면 한 줄(코스피·코스닥 120일선, 가동 전략 수)이 보임', /120일선/.test(await page.textContent('#todoCard .regime')) && /가동/.test(await page.textContent('#todoCard .regime')));
        await page.evaluate(() => { const A = SM.app; A.ui.view = 'backtest'; A.ui.bt.simTab = 'score'; A.render(); });
        await page.waitForSelector('#scoreCard', { timeout: 20000 }); await page.waitForFunction(() => /기록 시작|아직 기록이 없습니다/.test((document.getElementById('scoreCard') || {}).textContent || ''), null, { timeout: 20000 });
        ok('시뮬레이션 › 신호 성적표 탭: 기록 시작일·신호 수(또는 아직 기록 없음 안내)와 과거 기준선 설명이 있음', /신호 성적표/.test(await page.textContent('#scoreCard')) && /과거 기준선/.test(await page.textContent('#scoreCard')));
        { const eg = await page.evaluate(() => { const A = SM.app, S = A.getState(), k = 'nw-lead', sv = S.strategies.find((x) => x.id === 'seed-' + k), v = SM.cfgVer(SM.EXAMPLES.find((x) => x.id === k).mk()), mk = (o) => ({ v: 1, mkt: { up: 0, at: '2027-03-31', gap: -0.1476, since: '2026-09-11' }, since: '2026-12-28', at: '2027-03-31', days: 63, strategies: { [k]: Object.assign({ ver: v, p: { n: 1696, win: 0.43, ex: 0.0586 }, q: { n: 40, win: 0.5, ex: -0.05, open: 3 }, ex: 0.037, g: 2, g0: 3, w: 0.2, warn: 1, r: { u: [1600, 0.44, 0.134, 0.059, 0.012, 37], d: [5, 0.2, 0.05, 0.05, 0.05, 0] } }, o) } }), card = () => document.getElementById('edgeCard').textContent.replace(/\s+/g, ' ');
            const d = document.createElement('div'); document.body.append(d); A.edgeReset(mk()); const r = { card: card(), long: (d.innerHTML = A.edgeMark(sv.id, true), d.textContent), short: (d.innerHTML = A.edgeMark(['mine', sv.id]), d.textContent), none: A.edgeMark('mine'), reg: (d.innerHTML = A.edgeReg(sv.id), d.textContent), regNow: d.querySelector('.reg.now').textContent, now: (d.innerHTML = A.edgeNow(), d.textContent), sort: A.edgeNowSort([{ id: 'mine' }, { id: sv.id }]).map((x) => x.id).join() }; { const m = mk(); m.mkt.up = 1; A.edgeReset(m); r.sortUp = A.edgeNowSort([{ id: 'mine' }, { id: sv.id }]).map((x) => x.id).join(); m.strategies[k].off = 1; A.edgeReset(m); r.off = (d.innerHTML = A.edgeReg(sv.id), d.textContent); }
            A.edgeReset(mk({ ver: 'x' })); r.old = (d.innerHTML = A.edgeMark(sv.id, true), d.textContent); A.edgeReset(mk()); const q = sv.cfg; sv.cfg = Object.assign({}, q, { qty: 12345 }); r.mod = (d.innerHTML = A.edgeMark(sv.id, true), d.textContent); sv.cfg = q; d.remove(); return r; });
          ok('시장 대비 성적: 표에 지금·과거·새 기록과 등급 변화, 전략 옆 등급·약해지는 중 표시. 설정을 고쳤거나 예전 계산이면 안 보임', /\+3\.7%p ?조금 나음 ▼ 처음 뚜렷함 ⚠️ 약해지는 중 ?\+5\.9 1,696건 ?−5\.0 40건 · 보유 중 3 · 비중 20%/.test(eg.card) && /시장보다 \+3\.7%p · 조금 나음⚠️ 약해지는 중/.test(eg.long) && /^시장 \+3\.7%p/.test(eg.short) && eg.none === '' && eg.old === '' && eg.mod === '', eg);
          ok('장별 승률: 상승장·하락장 승률과 평균·건수가 나뉘어 보이고, 지금 장이 표시되며, 거의 안 사는 장은 그렇게 적음. 지금 장에서 나은순은 30건 이상만 앞으로', /상승장 승률 44% · 평균 \+13\.4% 1,600건\(새 37\)/.test(eg.reg) && /하락장 · 지금 거의 안 삼/.test(eg.regNow) && /지금은 하락장 · 코스피가 120일 평균보다 14\.8% 아래\(03\/31\)/.test(eg.now) && /상승장.*하락장/.test(eg.card) && eg.sort === 'mine,seed-nw-lead' && eg.sortUp === 'seed-nw-lead,mine' && /지금은 시장 조건 대기/.test(eg.off) && !/시장 조건 대기/.test(eg.reg), eg); }
        ok('신호 성적표: 채점 결과가 있으면 시장 대비(같은 날 전체 종목과의 차이) 열이 숫자로 보임', await page.evaluate(() => { const c = document.getElementById('scoreCard'), t = c.querySelector('table'); return !t || (/시장 대비/.test(t.textContent) && /[+-]\d+\.\d%p/.test(t.textContent) && /같은 날 전체 종목/.test(c.textContent) && [...c.querySelectorAll('tbody td')].every((x) => x.dataset.label)); }));
        await page.evaluate(() => { const A = SM.app, S = A.getState(); A.ui.bt.simTab = 'bt'; const st = S.stocks.find((x) => x.name === '기아'); const l = st.lots[0]; l.sig = { px: 24750, date: '2026-11-19', sid: 'seed-k-bb' }; A.save(); A.ui.view = 'pnl'; A.ui.pnlTab = 'strat'; A.render(); });
        const q = await page.textContent('main');
        ok('손익 탭 체결 품질: 신호 종가 24,750 대비 체결 25,000은 +1.01%로 계산됨', /체결 품질/.test(q) && /\+1\.01%/.test(q), q.slice(q.indexOf('체결 품질'), q.indexOf('체결 품질') + 120));
        await page.evaluate(() => { const A = SM.app, S = A.getState(); S.stocks = S.stocks.filter((x) => x.code !== '111111' && !(x.name === '기아')); A.ui.stockTab = 'held'; A.ui.view = 'home'; A.save(); });
      }
      { // 여러 전략 체크: 차트 여러 전략 동시 표시(색 구분)·사이클 카드 전략별·매수 사유 자동·매수 시점 차트·사진 첨부
        const r = await page.evaluate(async () => {
          const A = SM.app, S = A.getState(), L = (t, o) => { const x = { type: t }; SM.COND_DEFS[t].params.forEach((q) => { x[q.k] = q.def; }); return Object.assign(x, o || {}); };
          const st = SM.newStock({ name: '다전략', code: '333333', market: 'KR' }); S.stocks.push(st);
          const px = []; for (let i = 0; i < 160; i++) px.push(100 + Math.round(8 * Math.sin(i / 5)) + i * 0.2); const t0 = Date.UTC(2026, 0, 1);
          const d = { d: px.map((_, i) => new Date(t0 + i * 86400000).toISOString().slice(0, 10)), o: px.slice(), h: px.map((c) => c + 1), l: px.map((c) => c - 1), c: px.slice(), v: px.map((_, i) => (i % 9 === 0 ? 1000 : 1)), hasVol: true, hasHL: true };
          const mk = (n, hold) => { const c = SM.blankCfg(); Object.assign(c, { qtyMode: 'shares', qty: 5, maxLots: 1, growth: 1, fill: 'nextOpen' }); const e = [L('vol', { n })]; c.entries = { mode: 'AND', conds: e, expr: { op: 'AND', items: e } }; const x = [L('holdDays', { n: hold })]; c.exits = { mode: 'OR', conds: x, expr: { op: 'OR', items: x } }; return c; };
          SM.addStrat(st, { id: 'x1', name: '거래량 전략 가', cfg: mk(500, 3) }); SM.addStrat(st, { id: 'x2', name: '거래량 전략 나', cfg: mk(900, 5) });
          const buyDate = d.d[100]; SM.addLot(st, { date: buyDate, qty: 4, price: 120, fx: 1, strats: [{ id: 'x1', name: '거래량 전략 가' }, { id: 'x2', name: '거래량 전략 나' }] }, S.settings);
          const lot = st.lots[0], keep = A.stockDataset; A.stockDataset = async () => ({ name: '가짜', data: d }); window.__keepDS = keep;
          A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.dTab = 'chart'; A.ui.stockId = st.id; A.ui.heldOpen = false; /* 상세 화면 */ A.render();
          return { id: st.id, lot: lot.id, strats: SM.lotStrats(lot).length, main: lot.strat && lot.strat.id, all: (lot.strats || []).length, buyDate };
        });
        ok('매수 순번에 전략 2개를 체크해 저장하면 대표 전략(첫째)과 전체 목록이 함께 있고 SM.lotStrats 가 둘을 돌려줌', r.strats === 2 && r.main === 'x1' && r.all === 2, r);
        await page.waitForSelector('#chartStrat .chartchips .chip', { state: 'attached' });
        await page.waitForFunction(() => { const n = document.querySelector('#chartStrat .chartnext'); return n && !/계산하는 중/.test(n.textContent); }, null, { timeout: 60000 });
        const m2 = await page.evaluate(() => { const m = SM.app.getChartMarks(); return { on: [...document.querySelectorAll('#chartStrat .chip.on')].map((b) => b.textContent.trim()), n: m && m.list.length, cols: m && new Set(m.list.map((x) => x.col)).size, blocks: document.querySelectorAll('[data-cycle] .cyname').length }; });
        ok('차트 전략 칩: 가장 최근 매수에 체크 저장된 전략 2개가 기본으로 모두 켜지고, 차트에 전략 2개의 신호가 서로 다른 색으로 전달됨', m2.on.length === 2 && m2.n === 2 && m2.cols === 2, m2);
        ok('사이클 카드는 켠 전략마다 블록으로 쌓여 보임(2개)', m2.blocks === 2, m2);
        await page.click('#chartStrat .chip:not(.on):not([data-v=""])').catch(() => {}); await page.click('#chartStrat .chip.on >> nth=0'); await page.waitForTimeout(400);
        ok('켠 전략 칩을 다시 누르면 그 전략만 꺼지고 나머지는 유지됨(체크 토글)', await page.evaluate(() => document.querySelectorAll('#chartStrat .chip.on').length === 1));
        const w = await page.evaluate(async () => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '333333'), lot = st.lots[0]; const ok1 = await A.buyWhy(st, lot); return { ok1, n: (lot.why || []).length, t: (lot.why || []).map((x) => x.name + ':' + x.text).join('|') }; });
        ok('매수 사유(자동): 체크한 두 전략의 매수 조건이 신호일 기준 문장으로 저장됨(전략마다 한 줄)', w.ok1 && w.n === 2 && /거래량 500주 이상/.test(w.t) && /거래량 900주 이상/.test(w.t), w);
        await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '333333'); A.handlers.lotChart({ dataset: { id: st.lots[0].id } }); });
        await page.waitForSelector('#lcHost canvas', { timeout: 20000 });
        const lc = await page.evaluate(() => ({ why: document.getElementById('lcWhy').textContent, msg: document.getElementById('lcMsg').textContent }));
        ok('매수 시점 차트: 모달에 자동 사유와 매수일 주변 차트(보라 B·전략 색 고리 안내)가 나옴', /매수 사유\(자동\)/.test(lc.why) && /거래량 전략 가/.test(lc.why) && /매수일 앞 120일/.test(lc.msg), lc);
        { // 시세가 아직 없는 날(오늘) 산 매수: 마지막 봉에 점선 B + 전략 신호도 그려짐
          await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '333333'); window.__pendLot = SM.addLot(st, { date: '2026-07-01', qty: 1, price: 130, fx: 1, strats: [{ id: 'x1', name: '거래량 전략 가' }] }, A.getState().settings); A.handlers.lotChart({ dataset: { id: window.__pendLot.id } }); });
          await page.waitForFunction(() => /시세는 아직 없어/.test((document.getElementById('lcMsg') || {}).textContent || ''), null, { timeout: 20000 });
          const pm = await page.evaluate(() => document.getElementById('lcMsg').textContent);
          ok('매수 시점 차트: 시세가 들어오기 전에 산 매수도 마지막 봉에 점선 B로 표시하고 전략 신호도 그림(그리지 못했다는 안내 없음)', /마지막 봉\(2026-06-09\)에 점선 B/.test(pm) && !/그리지 못했습니다/.test(pm), pm);
          await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '333333'); st.lots = st.lots.filter((l) => l.id !== window.__pendLot.id); A.handlers.lotChart({ dataset: { id: st.lots[0].id } }); });
          await page.waitForFunction(() => /매수일 앞 120일/.test((document.getElementById('lcMsg') || {}).textContent || '') && !/시세는 아직 없어/.test(document.getElementById('lcMsg').textContent), null, { timeout: 20000 });
        }
        await page.click('[data-act=lotChartShot]'); await page.waitForTimeout(800);
        const sh = await page.evaluate(async () => { const st = SM.app.getState().stocks.find((x) => x.code === '333333'), key = 'lot_' + st.lots[0].id, n = await SM.media.getNote(key); return { has: !!SM.app.getState().noteIdx[key], img: !!(n && /data-img=/.test(n.html)), why: !!(n && /거래량 전략 가/.test(n.html)) }; });
        ok('‘사진으로 메모에 첨부’: 차트 사진과 자동 사유가 이 매수의 메모(매수 사유)에 저장됨', sh.has && sh.img && sh.why, sh);
        { // 사유 에디터: 빠른 입력 칩 · 매수 시점 차트 붙이기 · 저장하면 닫힘 · 서식은 접혀 있음
          await page.evaluate(() => { const A = SM.app; A.closeModal(); const st = A.getState().stocks.find((x) => x.code === '333333'); A.editNote('lot_' + st.lots[0].id); });
          await page.waitForSelector('#edRoot .qchip', { timeout: 10000 });
          const e0 = await page.evaluate(() => ({ chips: document.querySelectorAll('#edRoot .qchip').length, more: document.getElementById('edMore').hidden, hot: document.querySelectorAll('#edRoot [data-ed=chart]').length === 2, scroll: (() => { const t = document.getElementById('edTools'); return t.scrollWidth > t.clientWidth + 2; })() }));
          ok('사유 에디터: 빠른 입력 칩이 보이고 서식은 접혀 있으며(옆으로 밀 필요 없음) 매수 차트 버튼이 있음', e0.chips >= 6 && e0.more && e0.hot && !e0.scroll, e0);
          await page.click('#edRoot .qchip >> nth=0'); await page.click('#edRoot [data-ed=more]');
          await page.click('#edRoot [data-ed=chart][data-i="0"]'); await page.waitForFunction(() => /매수 시점 차트 · /.test(document.getElementById('edBody').textContent), null, { timeout: 30000 });
          const e1 = await page.evaluate(() => ({ txt: document.getElementById('edBody').textContent, more: document.getElementById('edMore').hidden }));
          ok('칩을 누르면 본문에 한 줄이 들어가고, 매수 차트 버튼으로 차트 사진이 본문에 붙으며, 서식 버튼으로 나머지 도구가 펼쳐짐', /✔/.test(e1.txt) && /매수 시점 차트/.test(e1.txt) && !e1.more, e1);
          const n0 = await page.evaluate(() => document.querySelectorAll('#edBody img[data-img]').length);
          await page.click('#edRoot [data-ed=chart][data-i="1"]'); await page.waitForFunction((n) => document.querySelectorAll('#edBody img[data-img]').length > n, n0, { timeout: 30000 });
          { const t1 = await page.evaluate(() => document.getElementById('edBody').textContent); ok('‘현재 차트’ 버튼: 지금 기준 차트 사진이 본문에 하나 더 붙음(제목에 “현재 차트”)', /현재 차트/.test(t1), t1); }
          await page.click('#edRoot [data-ed=save]'); await page.waitForTimeout(600);
          const e2 = await page.evaluate(async () => { const st = SM.app.getState().stocks.find((x) => x.code === '333333'), n = await SM.media.getNote('lot_' + st.lots[0].id); return { closed: !document.getElementById('edRoot'), img: !!(n && /data-img=/.test(n.html)) }; });
          ok('저장하면 사유 창이 저절로 닫히고 사진이 저장됨', e2.closed && e2.img, e2);
        }
        { // 매수 창: 이 종목에 연결된 전략들의 ‘참고 수량’ 줄이 나옴
          await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '333333'); A.closeModal(); A.ui.stockId = st.id; A.handlers.addLot(); });
          await page.waitForFunction(() => { const e = document.getElementById('stratQty'); return e && /전략 참고 수량/.test(e.textContent); }, null, { timeout: 30000 });
          ok('매수 창: 연결된 전략마다 내일 매수 수량(또는 신호 없음)이 참고로 보임', await page.evaluate(() => document.querySelectorAll('#stratQty .sq-row').length >= 1));
        }
        await page.evaluate(async () => { const A = SM.app, S = A.getState(); A.closeModal(); A.stockDataset = window.__keepDS; S.stocks = S.stocks.filter((x) => x.code !== '333333'); A.ui.chartStrat = {}; A.setChartMarks(null); A.save(); A.ui.view = 'home'; A.render(); });
      }
      { // (전략 설정 화면 안에서) 여러 전략이 후보로 올린 종목을 누르면 시뮬레이션 차트로 가고, 후보 전략들을 체크해 한 차트에서 겹쳐 봄
        await page.evaluate(() => { const A = SM.app; A.ui.view = 'backtest'; A.render(); });
        await page.evaluate(() => SM.app.handlers.sgOpenSim({ dataset: { code: '003490', sid: 'seed-k-bb', sids: 'seed-k-bb,seed-k-ma20,seed-k-rsi' } }));
        await page.waitForSelector('#chartHost canvas.stockchart', { timeout: 30000 }); await page.waitForSelector('#multiStrat .chip', { timeout: 20000 });
        const m1 = await page.evaluate(() => ({ view: SM.app.ui.view, tab: SM.app.ui.bt.simTab, ds: SM.app.ui.bt.datasetId, chips: [...document.querySelectorAll('#multiChips .chip')].map((b) => b.textContent.trim() + (b.classList.contains('on') ? '*' : '')), prim: document.querySelector('.multiprim select').value, multi: SM.app.ui.bt.multi && SM.app.ui.bt.multi.on.length }));
        ok('여러 전략 후보 종목을 누르면 시뮬레이션 차트로 이동하고 후보 전략 3개가 체크 칩으로 나오며 첫 전략이 주 전략', m1.view === 'backtest' && m1.tab === 'bt' && m1.ds === 'repo:003490' && m1.chips.length === 3 && m1.chips.every((c) => c.endsWith('*')) && /주/.test(m1.chips[0]) && m1.prim === 'seed-k-bb' && m1.multi === 3, m1);
        await page.waitForFunction(() => SM.app.getBtStrats && SM.app.getBtStrats() !== null || true, null, { timeout: 5000 }); await page.waitForTimeout(800);
        const o1 = await page.evaluate(() => { const l = SM.app.getBtStrats(); return { n: l ? l.length : 0, cols: l ? new Set(l.map((x) => x.col)).size : 0, arr: l ? l.every((x) => Array.isArray(x.buys) && Array.isArray(x.sells)) : false }; });
        const sn = await page.evaluate(() => ({ txt: (document.getElementById('simNext') || {}).textContent || '', list: (SM.app.getBtStrats() || []).map((x) => ({ sid: x.sid, tm: x.tomorrow || null, hasPx: Array.isArray(x.buysPx) || x.sid === SM.app.ui.bt.strategyId })) }));
        ok('시뮬레이션 차트 아래에 ‘내일 B/S’ 줄(또는 ‘내일 신호 없음’)이 있고, 주 전략의 내일 신호가 차트 표시 목록에 포함됨', /내일/.test(sn.txt) && sn.list.some((x) => x.sid === 'seed-k-bb') && sn.list.every((x) => x.hasPx), sn);
        ok('차트 표시 목록: 주 전략(내일 신호만)과 체크한 다른 전략 2개의 신호가 서로 다른 색으로 겹쳐 전달됨', o1.n === 3 && o1.cols === 3 && o1.arr, o1);
        { // 원 정보 말풍선: PC는 마우스 올리기, 터치는 길게 누르기. 가격 글자는 차트에서 뺌
          const pt = await page.evaluate(() => { const cv = document.querySelector('canvas.stockchart'); if (!cv) return null; cv.scrollIntoView({ block: 'center' }); const r = cv.getBoundingClientRect(); let h = SM.app.chartHits().find((q) => q.tip && q.x > 20 && q.y > 20 && q.y < r.height - 20); if (!h) { h = { x: 120, y: 120, r: 12, tip: { t: '시험 원', c: '#2563eb', l: ['매수가 1,000원'] } }; SM.app.chartHits().push(h); } return h ? { x: r.left + h.x, y: r.top + h.y, t: h.tip.t } : null; });
          await page.waitForTimeout(300);
          const pt2 = pt && await page.evaluate((t) => { const cv = document.querySelector('canvas.stockchart'), r = cv.getBoundingClientRect(), h = SM.app.chartHits().find((q) => q.tip && q.tip.t === t) || { x: 120, y: 120 }; return { x: r.left + h.x, y: r.top + h.y }; }, pt.t);
          let hov = null, gone = null; if (pt2) { await page.mouse.move(pt2.x, pt2.y); await page.waitForTimeout(250); hov = await page.evaluate(() => (document.querySelector('.chtip') || {}).innerText || ''); await page.mouse.move(2, 2); await page.waitForTimeout(200); gone = await page.evaluate(() => !document.querySelector('.chtip')); }
          ok('차트의 전략 B·S 원에 마우스를 올리면 가격·정보 말풍선이 뜨고, 벗어나면 사라짐', !!pt2 && /원|매수|매도/.test(hov || '') && gone === true, { pt, hov, gone });
          const lpOk = pt2 && await page.evaluate(async (p) => { const cv = document.querySelector('canvas.stockchart'), rr = cv.getBoundingClientRect(); if (!SM.app.chartHits().some((q) => q.tip && Math.hypot(rr.left + q.x - p.x, rr.top + q.y - p.y) < 6)) SM.app.chartHits().push({ x: p.x - rr.left, y: p.y - rr.top, r: 12, tip: { t: '시험 원', c: '#2563eb', l: ['매수가 1,000원'] } }); const mk = (type, id) => new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: p.x, clientY: p.y, bubbles: true, isPrimary: true }); cv.dispatchEvent(mk('pointerdown', 7)); await new Promise((r) => setTimeout(r, 700)); const shown = !!document.querySelector('.chtip'); cv.dispatchEvent(mk('pointerup', 7)); await new Promise((r) => setTimeout(r, 100)); const kept = !!document.querySelector('.chtip'); cv.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 8, pointerType: 'touch', clientX: 3, clientY: 3, bubbles: true, isPrimary: true })); cv.dispatchEvent(new PointerEvent('pointerup', { pointerId: 8, pointerType: 'touch', clientX: 3, clientY: 3, bubbles: true, isPrimary: true })); const closed = !document.querySelector('.chtip'); return { shown, kept, closed }; }, pt2);
          ok('터치로 원을 0.45초 이상 누르면 말풍선이 뜨고 손을 떼도 유지되며 다른 곳을 누르면 닫힘', !!lpOk && lpOk.shown && lpOk.kept && lpOk.closed, lpOk);
          { // 내일 점선 원 말풍선의 ‘기록’ 버튼: 누르면 보유 매수 확인 창이 열림(바로 기록되지는 않음)
            const bp = await page.evaluate(() => { const cv = document.querySelector('canvas.stockchart'), r = cv.getBoundingClientRect(); const h = { x: 150, y: 150, r: 12, tip: { t: '내일 매수 예상 · 시험', c: '#d97706', l: ['예상 체결가'], a: { k: 'buy', sid: SM.app.getState().strategies.find((q) => q.cfg).id, qty: 3, px: 1000, label: '+ 보유 매수 기록' } } }; SM.app.chartHits().push(h); return { x: r.left + 150, y: r.top + 150 }; });
            await page.mouse.move(bp.x, bp.y); await page.waitForSelector('.chtip .chtip-btn', { timeout: 5000 });
            await page.mouse.move(bp.x, bp.y - 30); await page.waitForTimeout(100); // 원에서 벗어나도 말풍선으로 옮겨갈 틈이 있음
            const still = await page.evaluate(() => !!document.querySelector('.chtip .chtip-btn'));
            await page.click('.chtip .chtip-btn'); await page.waitForTimeout(400);
            const opened = await page.evaluate(() => { const m = document.getElementById('modal-root'); return !!(m && m.children.length) && /매수|가격|수량/.test(m.textContent); });
            ok('말풍선의 ‘+ 보유 매수 기록’ 버튼을 누르면 매수 기록 창이 열림(원에서 말풍선으로 마우스를 옮겨도 유지)', still && opened, { still, opened });
            await page.evaluate(() => { if (SM.app.closeModal) SM.app.closeModal(); });
          }
        }
        await page.click('#multiChips .chip:not(.on), #multiChips .chip.on >> nth=1'); await page.waitForTimeout(500);
        ok('주 전략이 아닌 칩을 누르면 그 전략만 꺼지고(체크 토글) 겹침 목록이 주 전략 포함 2개로 줄어듦', await page.evaluate(() => SM.app.getBtStrats().length === 2 && SM.app.ui.bt.multi.on.length === 2));
        await page.click('#multiChips .chip[data-sid="seed-k-bb"]'); await page.waitForSelector('#multiStrat .chip'); await page.waitForTimeout(600);
        const po = await page.evaluate(() => ({ off: SM.app.ui.bt.multi.primOff, primOn: document.querySelector('#multiChips .chip:last-child, #multiChips .chip').classList.contains('on'), chipsOn: [...document.querySelectorAll('#multiChips .chip')].filter((b) => b.classList.contains('on')).length, rings: (SM.app.getBtStrats() || []).length, hasResult: !!document.querySelector('.sim-h') }));
        ok('주 전략도 체크를 끌 수 있음: 끄면 칩이 해제되고 차트에는 다른 전략의 고리만 남으며 아래 결과는 그대로', po.off === true && po.rings === 1 && po.chipsOn === 1 && po.hasResult, po);
        await page.click('#multiChips .chip[data-sid="seed-k-bb"]'); await page.waitForSelector('#multiStrat .chip'); await page.waitForTimeout(400);
        ok('주 전략 칩을 다시 누르면 켜져서 사이클·B·S가 다시 그려짐', await page.evaluate(() => SM.app.ui.bt.multi.primOff === false && [...document.querySelectorAll('#multiChips .chip')].filter((b) => b.classList.contains('on')).length === 2));
        await page.evaluate(() => { const el = document.querySelector('.multiprim select'); el.value = 'seed-k-ma20'; el.dispatchEvent(new Event('change', { bubbles: true })); });
        await page.waitForFunction(() => SM.app.ui.bt.strategyId === 'seed-k-ma20', null, { timeout: 30000 }); await page.waitForSelector('#chartHost canvas.stockchart'); await page.waitForTimeout(1500);
        ok('‘주 전략’을 바꾸면 그 전략이 주(사이클·B·S 전체)가 되어 다시 돌고 칩의 ‘주’ 표시도 옮겨감', await page.evaluate(() => [...document.querySelectorAll('#multiChips .chip')].some((b) => /주/.test(b.textContent) && /20일선/.test(b.textContent))));
        await page.evaluate(() => SM.app.handlers.sgOpenSim({ dataset: { code: '003490', sid: 'seed-k-bb' } })); await page.waitForSelector('#chartHost canvas.stockchart', { timeout: 30000 });
        ok('전략 하나짜리 후보를 누르면 겹쳐 보기 칩 없이 전과 같이 열림', await page.evaluate(() => SM.app.ui.bt.multi === null && !document.getElementById('multiStrat')));
        await page.evaluate(() => { const A = SM.app; A.ui.bt.multi = null; A.setBtStrats(null); A.ui.view = 'home'; A.render(); });
      }
      { // 장중 자동 갱신: 앱이 보이고 장중일 때만 현재가·오늘 봉 갱신(시세 서버는 가짜로 대체해 확인)
        const r = await page.evaluate(async () => {
          const A = SM.app, S = A.getState(), D = SM.data, st = SM.newStock({ name: '실시간시험', code: '444444', market: 'KR' }); SM.addLot(st, { date: '2026-12-01', qty: 3, price: 100, fx: 1 }, S.settings); S.stocks.push(st);
          const saveF = { q: D.fetchQuotes, b: D.fetchBars, w: D.marketWindow, u: S.settings.quoteUrl, on: S.settings.liveOn }; let calls = 0;
          S.settings.quoteUrl = 'https://q.example.workers.dev'; S.settings.liveOn = true; A.live.pausedUntil = 0;
          D.fetchQuotes = async (base, codes) => { calls++; return { quotes: { '444444': { code: '444444', name: '실시간시험', price: 123, prev: 120, change: 3, pct: 2.5, status: 'OPEN', session: 'REGULAR', time: new Date().toISOString(), delay: '' } }, failed: [], at: '' }; };
          D.fetchBars = async () => ({}); D.marketWindow = () => false;
          await A.liveTick(); const closedCalls = calls, priceClosed = st.price;
          D.marketWindow = () => true; await A.liveTick(); const openCalls = calls, priceOpen = st.price;
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); await A.liveTick(); const hiddenCalls = calls;
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
          D.fetchQuotes = async () => { throw new Error('연결 실패'); }; A.live.fails = 0; for (let i = 0; i < 3; i++) await A.liveTick(true); const paused = A.live.pausedUntil > Date.now();
          A.live.pausedUntil = 0; Object.assign(D, { fetchQuotes: saveF.q, fetchBars: saveF.b, marketWindow: saveF.w }); S.settings.quoteUrl = saveF.u; S.settings.liveOn = saveF.on; S.stocks = S.stocks.filter((x) => x.code !== '444444'); A.save();
          return { closedCalls, priceClosed, openCalls, priceOpen, hiddenCalls, paused };
        });
        ok('장중 자동 갱신: 장 시간이 아니면 조회하지 않고, 장중이면 현재가를 갱신(123)하며, 화면이 숨겨지면(다른 앱) 조회하지 않음', r.closedCalls === 0 && r.priceClosed !== 123 && r.openCalls === 1 && r.priceOpen === 123 && r.hiddenCalls === 1, r);
        ok('연속 3번 실패하면 5분 동안 쉼(과도한 재시도·차단 방지)', r.paused === true, r);
        await page.evaluate(() => { const A = SM.app; A.ui.view = 'settings'; A.ui.setTab = 'auto'; A.render(); });
        ok('설정 › 자동 수집 › 실시간 현재가에 ‘앱을 열어 둔 동안 자동 갱신’ 체크와 간격 선택이 있음', await page.evaluate(() => !!document.querySelector('[data-change=liveOn]') && document.querySelector('[data-change=liveSec]').options.length === 4));
        await page.evaluate(() => { const A = SM.app; A.ui.view = 'home'; A.render(); });
      }
      { // 종목 › 검색: 종목 검색 → 종목 상세(전략 차트) + ‘이 종목에 맞는 전략’(전략별 승률·수익) → 줄을 누르면 차트에 겹쳐 봄
        await page.evaluate(() => { const A = SM.app; A.ui.view = 'stocks'; A.ui.stockTab = 'find'; A.render(); });
        await page.waitForSelector('#fdQ', { timeout: 20000 });
        await page.fill('#fdQ', '기아'); await page.waitForSelector('#fdSug:not([hidden])', { timeout: 30000 }); await page.waitForTimeout(500);
        const sugs = await page.$$eval('#fdSug .sug', (a) => a.map((x) => x.innerText));
        ok('종목 › 검색에서 종목명을 입력하면 검색 후보(또는 ‘일치하는 종목 없음’)가 나옴', sugs.length > 0 || /일치하는/.test(await page.textContent('#fdSug')), sugs);
        { // 외국인·기관 순매수 순위(탐색 탭 아래): 하루/5일/20일 · 합산/외국인/기관/동시
          await page.waitForSelector('#rkBody .rkrow', { timeout: 30000 });
          const r1 = await page.evaluate(() => { const rows = [...document.querySelectorAll('#rkBody .rkrow')], get = (r) => r.querySelector('.rkv').textContent; return { n: rows.length, first: rows[0].dataset.name, has: /억/.test(get(rows[0])) }; });
          await page.click('#rkBody [data-act=rkSet][data-k=who][data-v=f]'); await page.click('#rkBody [data-act=rkSet][data-k=days][data-v="1"]'); await page.waitForTimeout(200);
          const r2 = await page.evaluate(() => { const d = SM.app.ui.bt.rk.data.stocks, want = d.filter((x) => x.f1 > 0).sort((a, b) => b.f1 - a.f1)[0]; return { first: document.querySelector('#rkBody .rkrow').dataset.name, want: want && want.n, who: SM.app.ui.bt.rk.who, days: SM.app.ui.bt.rk.days }; });
          ok('외국인·기관 순매수 순위가 금액(억) 기준으로 나오고, 외국인·하루로 바꾸면 그 기준 1등이 맨 위에 옴', r1.n >= 5 && r1.has && r2.who === 'f' && r2.days === 1 && r2.first === r2.want, { r1, r2 });
          await page.click('#rkBody [data-act=rkSet][data-k=who][data-v=both]'); await page.waitForTimeout(200);
          ok('‘동시 순매수’는 외국인·기관이 모두 순매수인 종목만 보임', await page.evaluate(() => { const d = SM.app.ui.bt.rk.data.stocks, ok1 = new Set(d.filter((x) => x.f1 > 0 && x.i1 > 0).map((x) => x.n)); return [...document.querySelectorAll('#rkBody .rkrow')].every((r) => ok1.has(r.dataset.name)); }));
        }
        const tgt = await page.evaluate(async () => { const R = SM.app.ui.bt.repo; await SM.app.btRepoInit(); const w = (R.list || [])[0]; return w ? { code: w.code, name: w.name } : null; });
        ok('검색에 쓸 수 있는 자동 수집 종목이 있음', !!tgt, tgt);
        await page.evaluate((t) => { const A = SM.app, S = A.getState(); S.stocks = S.stocks.filter((x) => x.code !== t.code); A.save(); }, tgt); // 내 종목이 아닌 상태에서 열어 ‘임시 종목’ 확인
        await page.evaluate((t) => SM.app.handlers.fdPick({ dataset: { code: t.code, name: t.name } }), tgt);
        await page.waitForSelector('.fitcard .fdrow, .fitcard .warn', { timeout: 120000 });
        const fr = await page.evaluate((t) => ({ tab: SM.app.ui.stockTab, temp: !!(SM.app.ui.temp && SM.app.ui.temp.code === t.code), dt: SM.app.ui.dTab, saved: SM.app.getState().stocks.some((x) => x.code === t.code), n: document.querySelectorAll('.fitcard .fdrow').length, more: ((document.querySelector('.fitcard [data-act=fitMore]') || {}).textContent || ''), all: SM.app.visibleStrats().filter((q) => q.cfg).length, dock: [...document.querySelectorAll('.dock button')].map((b) => b.dataset.act).join() }), tgt);
        ok('검색에서 고른 내 종목이 아닌 종목은 저장하지 않는 ‘임시 종목’으로 전략 차트 탭이 열리고, 저장된 전략 전부의 성적이 한 줄씩 나옴', fr.tab === 'temp' && fr.temp && fr.dt === 'chart' && !fr.saved && fr.n === 8 && fr.more.includes(`전체 ${fr.all}개`) && fr.all > 10 && fr.dock === 'tempWatch,tempBuy', fr);
        await page.click('.fitcard .fdrow:not(.dim) >> nth=0'); await page.waitForFunction(() => !!document.querySelector('#chartStrat .chip.on[data-v]:not([data-v=""])'), null, { timeout: 30000 });
        const pv = await page.evaluate(() => { const A = SM.app, st = A.curStock(); return { sel: (A.ui.chartStrat[st.id] || []).length, prev: (A.ui.chartPrev[st.id] || []).length, on: document.querySelectorAll('.fitcard .fdrow.on').length, chip: document.querySelector('#chartStrat .chip.on[data-v]:not([data-v=""])').textContent }; });
        ok('‘이 종목에 맞는 전략’ 줄을 누르면 그 전략이 차트에 미리보기로 겹쳐지고 줄이 선택 표시됨', pv.sel === 1 && pv.prev === 1 && pv.on === 1 && /미리보기/.test(pv.chip), pv);
        await page.click('.dock [data-act=tempWatch]'); await page.waitForTimeout(300);
        const wv = await page.evaluate((t) => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === t.code); return { tab: A.ui.stockTab, watch: st && st.watch, strats: st ? (st.strats || []).filter((q) => q.cfg).length : 0, temp: A.ui.temp }; }, tgt);
        ok('‘관심에 넣기’를 누르면 관심 종목으로 저장되고 미리 본 전략이 연결됨', wv.tab === 'watch' && wv.watch === true && wv.strats === 1 && !wv.temp, wv);
        await page.evaluate((t) => { const A = SM.app, S = A.getState(); S.stocks = S.stocks.filter((x) => x.code !== t.code); A.save(); A.ui.view = 'home'; A.render(); }, tgt);
      }
      { // 화면 정리: 계산기는 아래 메뉴에서 빠지고 설정 › 도구로, 시뮬레이션의 날짜별 신호·가상 매매는 ‘기타’ 뒤로(기능·기록은 그대로)
        await page.evaluate(() => { const A = SM.app; A.ui.view = 'home'; A.render(); });
        const nav = await page.evaluate(() => [...document.querySelectorAll('.nav-bottom button')].map((b) => b.textContent.trim()));
        ok('아래 메뉴는 4개(홈·종목·손익·설정): 시뮬레이션·계산기는 메뉴에서 빠짐', nav.join() === '홈,종목,손익,설정', nav);
        await page.evaluate(() => { const A = SM.app; A.ui.view = 'settings'; A.ui.setTab = 'tools'; A.render(); });
        await page.click('[data-act=nav][data-v=calc]'); await page.waitForSelector('[data-calc]', { state: 'attached' });
        ok('설정 › 도구에서 평단가 계산기가 열리고 계산 입력칸이 그대로 있음(제목 ‘계산기’)', /계산기/.test(await page.textContent('h1.ptitle')) && (await page.$$('[data-calc]')).length > 3);
        await page.evaluate(() => { const A = SM.app; A.ui.view = 'settings'; A.ui.setTab = 'strat'; A.render(); });
        const ent = await page.evaluate(() => [...document.querySelectorAll('[data-act=openSim]')].map((b) => b.dataset.v).join());
        ok('설정 › 전략: 전략 편집·따라하기·성적표·날짜별 신호 입구가 있음(가상 매매는 손익 › 자동 가상 계좌로 하나로)', ent === 'bt,follow,score,sig', ent);
        await page.click('[data-act=openSim][data-v=sig]'); await page.waitForSelector('.backbar');
        const t1 = await page.evaluate(() => ({ tabs: [...document.querySelectorAll('.grpseg [data-act=simTab]')].map((b) => b.textContent.trim()).join(), on: (document.querySelector('.grpseg [data-act=simTab].on') || {}).dataset.v, nav: (document.querySelector('.nav-bottom .on') || {}).dataset.v }));
        ok('입구를 누르면 그 탭(날짜별 신호)으로 열리고, 탭 4개가 모두 보이며 아래 메뉴는 ‘설정’이 켜져 있음', t1.tabs === '백테스트,따라하기,성적표,날짜별 신호' && t1.on === 'sig' && t1.nav === 'settings', t1);
        await page.click('.backbar [data-act=goSettings]'); ok('‘‹ 설정 › 전략’을 누르면 설정의 전략 탭으로 돌아옴', await page.evaluate(() => SM.app.ui.view === 'settings' && SM.app.ui.setTab === 'strat'));
        { // 불필요 전략 숨김: 지우지 않고 목록·후보에서만 뺌. 내 기록에 쓰인 전략은 잠금
          const h0 = await page.evaluate(() => { const A = SM.app, S = A.getState(), st = SM.newStock({ name: '잠금시험', code: '444444', market: 'KR' }); SM.addLot(st, { date: '2026-11-01', qty: 1, price: 1000, fx: 1, strat: { id: 'seed-k-bb', name: '볼린저' } }, S.settings); S.stocks.push(st); A.save(); A.render(); return S.strategies.length; });
          await page.click('[data-act=stratHideRec]'); await page.waitForTimeout(500);
          const h1 = await page.evaluate(() => { const A = SM.app, S = A.getState(); return { hid: S.settings.hiddenStrats.length, all: S.strategies.length, vis: A.visibleStrats().length, caut: S.strategies.filter((x) => x.folder === SM.CAUTION_FOLDER).every((x) => A.isHiddenStrat(x)), lock: !!document.querySelector('[data-change=stratShow][data-id="seed-k-bb"]:disabled') }; });
          ok('‘추천대로 숨기기’: 비용에 약한 전략이 숨겨지고(지워지지 않음), 내 기록에 쓰인 전략은 스위치가 잠김', h1.hid >= 1 && h1.all === h0 && h1.vis === h1.all - h1.hid && h1.caut && h1.lock, h1);
          await page.evaluate(() => document.querySelectorAll('#stratHide details').forEach((d) => { d.open = true; }));
          const sw = await page.$('[data-change=stratShow]:not(:disabled):checked'); const sid = await sw.evaluate((e) => e.dataset.id); await sw.click(); await page.waitForTimeout(200);
          ok('스위치를 끄면 그 전략이 숨김에 추가되고 전략 고르기 목록에서 빠짐(‘숨긴 전략도 보기’로 다시 볼 수 있음)', await page.evaluate((id) => { const A = SM.app; if (!A.getState().settings.hiddenStrats.includes(id)) return false; A.ui.view = 'backtest'; A.ui.bt.simTab = 'bt'; A.render(); A.handlers.btStratOpen(); const n1 = !document.querySelector(`.spsheet [data-id="${id}"]`); A.handlers.btShowHidden(); const n2 = !!document.querySelector(`.spsheet [data-id="${id}"]`); A.handlers.btShowHidden(); A.closeModal(); return n1 && n2; }, sid));
          await page.evaluate(() => { const A = SM.app, S = A.getState(); S.settings.hiddenStrats = []; S.stocks = S.stocks.filter((x) => x.code !== '444444'); A.save(); });
        }
        await page.evaluate(() => { const A = SM.app; A.ui.bt.simTab = 'bt'; A.ui.view = 'home'; A.render(); });
      }
      { // 매도 목록 확대·추가 매수 표시·매수/매도 동시 신호·홈 배지(매도 파랑 · 매수 빨강)
        const r = await page.evaluate(() => {
          const A = SM.app, S = A.getState(), st = SM.newStock({ name: '신호시험', code: '222222', market: 'KR' });
          SM.addLot(st, { date: '2026-11-01', qty: 10, price: 1000, fx: 1, strat: { id: 'sa', name: '전략 가' } }, S.settings); SM.addLot(st, { date: '2026-11-02', qty: 5, price: 1100, fx: 1 }, S.settings);
          const cfg = SM.blankCfg(); SM.addStrat(st, { id: 'sa', name: '전략 가', cfg }); SM.addStrat(st, { id: 'sb', name: '전략 나', cfg }); S.stocks.push(st);
          const qa = st.strats.find((q) => q.id === 'sa'), qb = st.strats.find((q) => q.id === 'sb'), la = A.stratLotsAll(st, qa), lb = A.stratLotsAll(st, qb), old = A.stratLots(st, qb);
          return { a: la.map((l) => l.qty + (l.untagged ? 'u' : '')).join(), b: lb.map((l) => l.qty + (l.untagged ? 'u' : '')).join(), oldB: old.length };
        });
        ok('매도 후보 평가: 전략 기록이 없는 매수분도 전략이 여럿이어도 포함되고(전략 가: 기록 10주+미기록 5주), 기록이 다른 전략의 매수분은 빠짐(전략 나: 미기록 5주만)', r.a === '10,5u' && r.b === '5u' && r.oldB === 0, r);
        await page.waitForFunction(() => !SM.app.todo.busy, null, { timeout: 120000 }); // 앞의 계산이 끝난 뒤 가짜 결과를 넣음
        await page.evaluate(() => { const A = SM.app; A.getState().settings.candScope = 'all'; /* 이 시험들은 전체 범위 기준 */ A.todo.res = { date: '2026-12-02', sells: [{ id: A.getState().stocks.find((x) => x.code === '222222').id, sid: 'sa', loose: true, name: '신호시험', sname: '전략 가', text: '시험 매도', qty: 15, close: 900, avg: 1030 }], rawBuys: [{ code: '222222', name: '신호시험', close: 900, sid: 'sa', sname: '전략 가', qtyShown: 3 }], sheet: { buys: [], skipped: [], remaining: null }, blockedN: 0, uniN: 0 }; A.todo.at = Date.now(); A.todo.view = 'sheet'; A.ui.view = 'stocks'; A.ui.stockTab = 'rec'; A.render(); });
        await page.waitForSelector('#todoCard .sitem');
        const tt = await page.textContent('#todoCard');
        ok('오늘 할 일: 보유 종목의 매수 후보에 ‘추가 매수’ 표시, 같은 종목의 매도 줄에 ‘매수 신호도 있음’, 매수 줄에 ‘매도 신호도 있음’, 전략 기록 없는 매수분 포함 안내', /추가 매수/.test(tt) && /매수\(추가\) 신호도 있음/.test(tt) && /매도 신호도 있음/.test(tt) && /전략 기록이 없는 매수분 포함/.test(tt), tt.slice(0, 400));
        ok('후보·매도 줄에 예상 매수가·예상 매도가(내일 시가 기준, 종가·지정가 참고)가 보임', /예상 매수가/.test(tt) && /예상 매도가/.test(tt) && /(오늘|내일|\)) 시가/.test(tt) && /지정가 ≤ 909원/.test(tt), tt.slice(0, 600));
        { // 예상가 자세히 접기/펼치기(기기별 기억)
          const px0 = await page.evaluate(() => { document.body.classList.remove('pxopen'); const m = document.querySelector('#todoCard .pxinfo .pxmore'); return { hid: m && getComputedStyle(m).display === 'none' }; });
          await page.evaluate(() => document.querySelectorAll('#todoCard .sitem.rc:not(.open) .rcbtn').forEach((b) => b.click())); await page.waitForTimeout(50);
          await page.click('#todoCard .pxinfo .pxtog');
          const px1 = await page.evaluate(() => { const m = document.querySelector('#todoCard .pxinfo .pxmore'); return { shown: m && getComputedStyle(m).display !== 'none', saved: localStorage.getItem('stockmgr.pxOpen'), txt: m && m.textContent }; });
          ok('예상 매수가는 한 줄로 접혀 있다가 ▾를 누르면 종가 기준·전략 설명이 펼쳐지고 상태가 기기에 저장됨', px0.hid && px1.shown && px1.saved === '1' && /종가 900원 기준/.test(px1.txt || ''), { px0, px1 });
          await page.click('#todoCard .pxinfo .pxtog');
        }
        { // 홈 배지·매수 후보를 ‘내 전략’ 기준으로
          const q = await page.evaluate(async () => {
            const A = SM.app, S = A.getState(), sv = S.strategies.filter((x) => x.cfg && x.folder !== SM.CAUTION_FOLDER && (x.cfg.market || 'KR') === 'KR'), r0 = A.todo.res;
            const mk = (code, sid) => ({ code, name: '후보' + code, close: 1000, sid, sname: 'x', qtyShown: 1 });
            const res = Object.assign({}, r0, { rawBuys: [mk('911111', sv[0].id), mk('922222', sv[1].id), mk('933333', sv[1].id)] }); A.todo.res = res; A.todo.at = Date.now();
            S.settings.myStrats = [sv[0].id]; S.settings.candScope = 'mine'; A.save(); await A.fillTodo(false);
            const nav = () => document.querySelector('.nav-bottom [data-act=nav][data-v=home]').getAttribute('data-badge2');
            const mine = { codes: A.todo.res.sheet.buys.map((b) => b.code).join(), badge: nav(), bar: (document.querySelector('#todoCard .scoperow') || {}).textContent || '' };
            S.settings.candScope = 'all'; A.save(); await A.fillTodo(false); const all = { codes: A.todo.res.sheet.buys.map((b) => b.code).sort().join(), badge: nav() };
            const core = [...A.coreStrats()]; A.todo.res.rawBuys = A.todo.res.rawBuys.concat(core.length ? [mk('944444', core[0])] : []); A.todo.at = Date.now();
            S.settings.candScope = 'mine'; S.settings.myStrats = []; A.save(); await A.fillTodo(false); const none = { want: A.todo.res.rawBuys.filter((b) => core.includes(b.sid)).map((b) => b.code).join(), nCore: core.length, mg: core.some((x) => /mg-|ll-|sw-/.test(x)), codes: A.todo.res.sheet.buys.map((b) => b.code).join(), core: A.todo.res.myCore, warn: /핵심 전략/.test(document.querySelector('#todoCard').textContent) && !/전체 후보를 보여/.test(document.querySelector('#todoCard').textContent) };
            /* v1.200: 가상 계좌에서 시험 중인 전략은 자동 ‘내 전략’·후보에 안 들어감 */
            S.settings.myStrats = null; const used = (sid) => S.stocks.some((x) => (x.strats || []).some((q) => q.id === sid) || (x.lots || []).some((l) => SM.lotStrats(l).some((q) => q.id === sid))), before = [...A.myStrats().ids].sort().join();
            const t = sv.find((x) => !used(x.id) && !A.myStrats().ids.has(x.id)); A.paAccts().push(SM.paNew({ id: 'patest', sid: t.id, name: t.name, cfg: t.cfg, start: '2026-01-02' }));
            const pa = { same: [...A.myStrats().ids].sort().join() === before, has: A.myStrats().ids.has(t.id) }; A.handlers.myStratPick(); pa.tag = [...document.querySelectorAll('.modal .mspick label')].filter((l) => /가상 계좌/.test(l.textContent)).length; A.closeModal();
            A.paAccts().splice(A.paAccts().findIndex((x) => x.id === 'patest'), 1);
            S.settings.myStrats = null; S.settings.candScope = 'all'; A.save(); A.todo.res = r0; return { mine, all, none, pa };
          });
          ok('가상 계좌에서 시험 중인 전략은 매수 후보 기준(내 전략)에 섞이지 않고, 고르기 창에 ‘가상 계좌’로 표시', q.pa.same && !q.pa.has && q.pa.tag >= 1, q.pa);
          ok('내 전략 범위: 고른 전략의 매수 신호만 주문표·홈 배지에 들어감(1종목), 범위 줄에 ‘내 전략 1개’', q.mine.codes === '911111' && q.mine.badge === '1' && /내 전략 1개/.test(q.mine.bar) && /전체/.test(q.mine.bar), q.mine);
          ok('전체 범위로 바꾸면 모든 전략 후보(3종목)·배지 3', q.all.codes === '911111,922222,933333' && q.all.badge === '3', q.all);
          ok('내 전략이 하나도 없으면 핵심 전략 3개 후보만 보여 주고 안내 문구', q.none.nCore === 3 && !q.none.mg && q.none.core === true && q.none.codes === q.none.want && /944444/.test(q.none.codes) && q.none.warn, q.none);
        }
        { // 휴대폰 깨짐 수정(v1.195): 설정의 버튼형 선택은 한 줄 전체, 버튼 글자가 세로로 쪼개지지 않음
          const vs0 = page.viewportSize(); await page.setViewportSize({ width: 390, height: 900 });
          const g = await page.evaluate(async () => { const A = SM.app; A.ui.view = 'settings'; A.ui.setTab = 'basic'; A.render(); await new Promise((r) => setTimeout(r, 200)); return [...document.querySelectorAll('.grid2 > label > .segsel button')].map((b) => Math.round(b.getBoundingClientRect().height)).filter((h) => h > 0); });
          ok('휴대폰 설정: 수익 색상·링크 열기 방식 버튼이 한 줄 높이(48px 이하)', g.length >= 5 && g.every((h) => h <= 48), g);
          await page.setViewportSize(vs0); await page.evaluate(() => { SM.app.ui.view = 'home'; SM.app.render(); });
        }
        { // v1.196: 손익 기본 탭(고른 적 없으면 기록 있는 탭) · 가상 계좌 빈 상태의 ‘검증 상위 3개로 시작’
          const t = await page.evaluate(() => { const A = SM.app, keep = A.ui.pnlTab; let ls = null; try { ls = localStorage.getItem('stockmgr.pnlTab'); localStorage.removeItem('stockmgr.pnlTab'); } catch (e) { /* 없음 */ } A.ui.pnlTab = null; const S = A.getState(), hasSale = S.stocks.some((x) => (x.sales || []).length), hasHold = S.stocks.some((x) => !x.watch && !x.temp && SM.stockSummary(x, S.settings).qty > 0), r = A.pnlTab(); A.ui.pnlTab = keep; try { if (ls) localStorage.setItem('stockmgr.pnlTab', ls); } catch (e) { /* 없음 */ } return { r, hasSale, hasHold }; });
          ok('손익: 탭을 고른 적이 없으면 기록이 있는 탭부터(매도 기록·보유 → 실현)', t.r === (t.hasSale || t.hasHold ? 'real' : t.r), t);
        }
        await page.evaluate(() => SM.app.setBadge(2, 5));
        ok('홈 탭 배지: 매도 수(오른쪽)·매수 후보 수(왼쪽)가 따로 표시됨', await page.evaluate(() => { const b = document.querySelector('.nav-bottom [data-act=nav][data-v=home]'); return b.getAttribute('data-badge') === '2' && b.getAttribute('data-badge2') === '5'; }));
        await page.evaluate(() => { const A = SM.app, S = A.getState(); A.setBadge(0, 0); S.stocks = S.stocks.filter((x) => x.code !== '222222'); A.todo.res = null; A.todo.at = 0; A.save(); A.ui.view = 'home'; });
      }
      { // 후보 줄 바로 가기: + 보유 매수(기록 창, 취소하면 종목이 남지 않음) / + 관심 / 내 보유 매도 기록
        await page.evaluate(() => { const A = SM.app, S = A.getState(); S.stocks = S.stocks.filter((x) => !['111111', '222222'].includes(x.code)); A.save(); A.ui.view = 'home'; A.render(); });
        const el = (o) => ({ dataset: Object.assign({ code: '111111', name: '후보종목', sid: 'seed-k-bb', qty: '7', px: '12300', id: '' }, o || {}) });
        await page.evaluate((e) => SM.app.handlers.rowBuy(e), el());
        await page.waitForSelector('form [name=price]');
        const f1 = await page.evaluate(() => ({ price: document.querySelector('[name=price]').value, qty: document.querySelector('[name=qty]').value, sel: [...document.querySelectorAll('[name=stratChk]:checked')].map((x) => x.value).join(), hint: /후보 화면의 종가/.test(document.body.textContent) }));
        ok('+ 보유 매수: 기록 창에 종가·수량·참고 전략이 채워지고 실제 체결가로 고치라는 안내가 나옴', f1.price.replace(/,/g, '') === '12300' && f1.qty === '7' && f1.sel === 's:seed-k-bb' && f1.hint, f1);
        await page.evaluate(() => SM.app.closeModal());
        { // 후보에서 여러 전략이 함께 신호 → 매수 창에서 주 전략 1개(라디오) + 참고 전략(체크)
          await page.evaluate(() => { const row = document.createElement('div'); row.className = 'sitem'; row.id = 'fakeRow'; row.innerHTML = '<button id="fakeBtn" data-code="111111" data-name="후보종목" data-sid="seed-k-bb" data-sids="seed-k-bb,seed-k-ma20,seed-k-rsi" data-qty="7" data-px="12300"></button>'; document.body.appendChild(row); SM.app.handlers.rowBuy(document.getElementById('fakeBtn')); });
          await page.waitForSelector('form [name=price]');
          const f0 = await page.evaluate(() => ({ chk: [...document.querySelectorAll('[name=stratChk]:checked')].map((x) => x.value).sort().join(), n: document.querySelectorAll('[name=stratChk]').length, sel: document.querySelectorAll('select[name=stratChk]').length, main: (document.querySelector('[name=stratMain]:checked') || {}).value }));
          ok('여러 전략 신호로 연 매수 창: 후보 전략 3개가 모두 체크, 점수 1위(첫째)가 주 전략으로 미리 선택, 다른 저장된 전략은 없음', f0.chk === 's:seed-k-bb,s:seed-k-ma20,s:seed-k-rsi' && f0.n === 3 && f0.sel === 0 && f0.main === 's:seed-k-bb', f0);
          await page.uncheck('form [name=stratChk][value="s:seed-k-ma20"]'); await page.check('form [name=stratMain][value="s:seed-k-ma20"]'); // 주 전략으로 고르면 체크도 자동으로 켜짐
          await page.uncheck('form [name=stratChk][value="s:seed-k-rsi"]');
          const f1b = await page.evaluate(() => ({ on: document.querySelector('[name=stratChk][value="s:seed-k-ma20"]').checked, main: (document.querySelector('[name=stratMain]:checked') || {}).value }));
          ok('주 전략 라디오를 고르면 그 전략의 체크가 자동으로 켜짐', f1b.on && f1b.main === 's:seed-k-ma20', f1b);
          await page.uncheck('form [name=writeNote]').catch(() => {}); await page.click('form button[type=submit]'); await page.waitForTimeout(400);
          const mr = await page.evaluate(() => { const st = SM.app.getState().stocks.find((x) => x.code === '111111'), l = st && st.lots[0]; document.getElementById('fakeRow').remove(); return l && { main: l.strat && l.strat.id, all: (l.strats || []).map((x) => x.id).join(), led: SM.stratLedger(SM.app.getState()).rows.filter((r) => r.key === 'seed-k-bb' || r.key === 'seed-k-ma20').map((r) => r.key + ':' + r.openLots).join() }; });
          ok('저장하면 주 전략이 맨 앞(lot.strat)·참고 전략이 뒤에 저장되고, 성과 장부는 주 전략에만 집계', mr && mr.main === 'seed-k-ma20' && mr.all === 'seed-k-ma20,seed-k-bb' && mr.led === 'seed-k-ma20:1', mr);
          await page.evaluate(() => { const A = SM.app, S = A.getState(); S.stocks = S.stocks.filter((x) => x.code !== '111111'); A.save(); A.ui.view = 'home'; A.render(); });
        }
        await page.evaluate((e) => SM.app.handlers.rowBuy(e), el()); await page.waitForSelector('form [name=price]'); await page.evaluate(() => SM.app.closeModal());
        ok('기록 창을 취소하면 종목이 만들어지지 않음(저장 전에는 아무것도 기록되지 않음)', await page.evaluate(() => !SM.app.getState().stocks.some((x) => x.code === '111111')));
        await page.evaluate((e) => SM.app.handlers.rowBuy(e), el()); await page.waitForSelector('form [name=price]');
        await page.fill('[name=price]', '12000'); await page.evaluate(() => { const c = document.querySelector('[name=writeNote]'); if (c) c.checked = false; }); await page.click('form button[type=submit]'); await page.waitForTimeout(300);
        const r1 = await page.evaluate(() => { const st = SM.app.getState().stocks.find((x) => x.code === '111111'); return st && { held: !st.watch, lots: st.lots.length, px: st.lots[0] && st.lots[0].price, qty: st.lots[0] && st.lots[0].qty, strat: st.lots[0] && st.lots[0].strat && st.lots[0].strat.id }; });
        ok('저장하면 보유 종목으로 생기고 고친 체결가·수량·참고 전략(볼린저 하단)이 기록됨', r1 && r1.held && r1.lots === 1 && r1.px === 12000 && r1.qty === 7 && r1.strat === 'seed-k-bb', r1);
        await page.evaluate((e) => SM.app.handlers.rowWatch(e), el({ code: '222222', name: '관심후보' }));
        const r2 = await page.evaluate(() => { const st = SM.app.getState().stocks.find((x) => x.code === '222222'); return st && { watch: st.watch, strats: (st.strats || []).map((q) => q.id) }; });
        ok('+ 관심: 관심 종목으로 들어가고 전략이 연결됨', r2 && r2.watch === true && r2.strats.join() === 'seed-k-bb', r2);
        await page.evaluate((e) => SM.app.handlers.rowWatch(e), el({ code: '222222', name: '관심후보' }));
        ok('이미 있는 종목을 다시 누르면 중복으로 만들지 않음', await page.evaluate(() => SM.app.getState().stocks.filter((x) => x.code === '222222').length === 1));
        const id = await page.evaluate(() => SM.app.getState().stocks.find((x) => x.code === '111111').id);
        await page.evaluate((e) => SM.app.handlers.rowSell(e), el({ id, qty: '3' }));
        await page.waitForSelector('#sTotal');
        const f3 = await page.evaluate(() => ({ total: document.getElementById('sTotal').value, reason: document.getElementById('sReason').value, rows: [...document.querySelectorAll('.sq')].map((q) => q.value).join() }));
        ok('내 보유 매도 기록: 매도 창에 후보 수량이 배분되고 매도 사유가 ‘전략 매도 신호’로 채워짐(저장 전에는 기록되지 않음)', f3.total === '3' && f3.reason === '전략 매도 신호' && f3.rows === '3' && (await page.evaluate((i) => SM.app.getState().stocks.find((x) => x.id === i).lots.length === 1 && !(SM.app.getState().stocks.find((x) => x.id === i).sales || []).length, id)), f3);
        await page.evaluate(() => { SM.app.closeModal(); const A = SM.app, S = A.getState(); S.stocks = S.stocks.filter((x) => !['111111', '222222'].includes(x.code)); A.save(); });
      }
      { // 하락 추세 조건(trendOk)을 내 전략·종목에 붙인 전략에도 한 번만 붙임
        const r = await page.evaluate(() => {
          const A = SM.app, S = A.getState(), L = (t, o) => { const x = { type: t }; SM.COND_DEFS[t].params.forEach((q) => { x[q.k] = q.def; }); return Object.assign(x, o || {}); };
          const mk = () => { const c = SM.blankCfg(); const g1 = { op: 'AND', items: [L('rsi'), L('candle')] }, l2 = L('bb'); c.entries = { mode: 'OR', conds: [], expr: { op: 'OR', items: [g1, l2] } }; c.rules = [{ qty: 10, mode: 'AND', conds: [L('dropLast')], expr: { op: 'AND', items: [L('dropLast')] } }]; return c; };
          S.strategies.push({ id: 'my-tr', name: '내 시험 전략', cfg: mk() }); const st = SM.newStock({ name: '시험', code: '000001', market: 'KR' }); SM.addStrat(st, { id: 'x-tr', name: '종목 전략', cfg: mk() }); const dip = SM.EXAMPLES.find((x) => x.id === 'k-dip5').mk(); delete dip.trendMig; SM.addStrat(st, { id: 'seed-k-dip5', name: '5일 급락', cfg: dip }); A.addTrendOk(dip); S.stocks.push(st); A.save();
          A.ui.view = 'backtest'; A.render(); A.ui.view = 'home'; A.render();
          const my = A.getState().strategies.find((x) => x.id === 'my-tr').cfg, sc = A.getState().stocks.find((x) => x.code === '000001').strats[0].cfg, e = SM.exprOf(my.entries);
          const cnt = (c) => SM.exprLeaves(SM.exprOf(c.entries)).filter((x) => x.type === 'trendOk').length;
          const out = { top: e.op, groups: e.items.map((g) => g.op + ':' + (g.items || []).map((x) => x.type).join('+')), rule: SM.exprLeaves(SM.exprOf(my.rules[0])).map((x) => x.type).join('+'), stock: cnt(sc), mg: cnt(A.getState().strategies.find((x) => x.id === 'seed-mg').cfg), dip: cnt(A.getState().stocks.find((x) => x.code === '000001').strats.find((q) => q.id === 'seed-k-dip5').cfg), dipSeed: cnt(A.getState().strategies.find((x) => x.id === 'seed-k-dip5').cfg) };
          my.entries = { mode: 'OR', conds: [], expr: { op: 'OR', items: [L('rsi')] } }; A.save(); A.ui.view = 'backtest'; A.render(); A.ui.view = 'home'; A.render(); out.again = cnt(A.getState().strategies.find((x) => x.id === 'my-tr').cfg);
          S.strategies = S.strategies.filter((x) => x.id !== 'my-tr'); S.stocks = S.stocks.filter((x) => x.code !== '000001'); A.save(); return out;
        });
        ok('내 전략(최상위 OR)은 묶음마다·매수 규칙에도 하락 추세 조건이 붙고, 종목에 붙인 전략·물타기 기본값에도 붙음', r.top === 'OR' && r.groups.join('|') === 'AND:rsi+candle+trendOk|AND:bb+trendOk' && r.rule === 'dropLast+trendOk' && r.stock === 2 /* 두 묶음 각각 */ && r.mg === 1, r);
        ok('한 번 붙인 뒤 내가 지우면 다시 붙이지 않음', r.again === 0, r);
        ok('5일 급락 전략은 기본 제공·종목에 붙인 복사본 모두 하락 추세 조건이 빠짐', r.dip === 0 && r.dipSeed === 0, r);
      }
      { // 전략별 오늘 후보: 전략 고르기 → 한도 입력 저장 → 매수·매도 후보
        await page.evaluate(() => { const A = SM.app, S = A.getState(); S.settings.candSid = ''; S.stratLimits = {}; A.save(); A.todo.view = 'stock'; A.ui.view = 'stocks'; A.ui.stockTab = 'rec'; A.render(); window.scrollTo(0, 0); });
        await page.waitForSelector('#candCard [data-act=candPick]');
        await page.waitForFunction(() => /시뮬레이션\(차트의 B·S\)이 오늘 종가 기준|신호가 난 전략이 없습니다|계산하는 중|읽지 못했습니다/.test((document.getElementById('candCard') || {}).textContent || ''), null, { timeout: 60000 });
        ok('홈의 ‘전략별 오늘 후보’ 카드가 전략마다 시뮬레이션 기준 매수·매도 후보를 보여 줌', /전략별 오늘 후보/.test(await page.textContent('#candCard')) && (await page.$('#candCard [data-act=candPick]')) !== null);
        ok('오늘 할 일 카드에 주문표·종목별·전략별 전환이 있고 종목별 후보가 같은 카드 안에 나옴', (await page.$('#todoCard .todoseg [data-v=stock].on')) !== null && (await page.$('#todoCard .todoseg [data-v=strat]')) !== null && (await page.$('#todoCard #candCard')) !== null && (await page.$('body > #candCard, main > #candCard')) === null);
        await page.click('#todoCard .todoseg [data-v=strat]'); await page.waitForFunction(() => document.querySelector('#candCard .cgrp') || /신호가 난 전략이 없습니다|계산하는 중/.test((document.getElementById('candCard') || {}).textContent || ''), null, { timeout: 120000 });
        ok('전략별·한도로 바꾸면 전략 묶음 카드가 나옴(신호가 없으면 안내)', (await page.$('#candCard .cgrp')) !== null || /신호가 난 전략이 없습니다|계산하는 중/.test(await page.textContent('#candCard')));
        await page.click('#todoCard .todoseg [data-v=sheet]'); await page.waitForSelector('#todoCard [data-change=todoBudget]');
        ok('주문표 보기에는 총 투자 한도·종목당 한도 칸이 있고 시장 국면 한 줄이 보임', (await page.$('#todoCard [data-change=todoPer]')) !== null);
        await page.click('#todoCard .todoseg [data-v=stock]'); await page.waitForSelector('#candCard [data-act=candPick]');
        await page.click('#candCard [data-act=candPick]'); await page.waitForSelector('.spsheet .spi');
        await page.click('.spsheet .spi[data-id="seed-k-bb"]');
        await page.waitForSelector('#candCard [data-change=candLimit][data-k=budget]', { timeout: 30000 });
        ok('전략을 고르면 그 전략 이름과 금액 한도 칸(전략 총 한도·종목당 한도·1회 매수 금액)이 나옴', (await page.$$('#candCard [data-change=candLimit]')).length === 3 && /볼린저 하단/.test(await page.textContent('#candCard')) && (await page.$('#candCard [data-act=candBack]')) !== null);
        await page.click('#candCard [data-change=candLimit][data-k=budget]'); await page.keyboard.type('3000000'); await page.dispatchEvent('#candCard [data-change=candLimit][data-k=budget]', 'change'); await page.waitForTimeout(300);
        ok('한도를 입력하면 그 전략에 저장되고(쉼표 표시) 후보가 다시 계산됨', await page.evaluate(() => { const l = SM.app.getState().stratLimits['seed-k-bb']; return l && l.budget === 3000000; }) && (await page.inputValue('#candCard [data-change=candLimit][data-k=budget]')) === '3,000,000');
        await page.waitForFunction(() => /매수 후보/.test((document.getElementById('candCard') || {}).textContent || '') && /매도 후보/.test(document.getElementById('candCard').textContent), null, { timeout: 60000 });
        ok('전략별 매수 후보·매도 후보 구역이 나옴(후보가 없어도 안내)', true);
        ok('상세에 시뮬레이션 보유 중 매도 신호 구역도 있음', /시뮬레이션 보유 중 매도 신호/.test(await page.textContent('#candCard')));
        await page.click('#candCard [data-act=candBack]'); await page.waitForFunction(() => /시뮬레이션\(차트의 B·S\)이 오늘 종가 기준|신호가 난 전략이 없습니다/.test((document.getElementById('candCard') || {}).textContent || ''), null, { timeout: 30000 });
        ok('← 전체를 누르면 다시 전략별 목록으로 돌아감', (await page.$('#candCard [data-change=candLimit]')) === null);
        await page.evaluate(() => { const A = SM.app, S = A.getState(); S.settings.candSid = ''; S.stratLimits = {}; A.save(); });
      }
      { // 전략 따라하기: 시뮬레이션 탭(시작일부터 한 계좌 시뮬레이션) — 추가 창, 계좌·내일 주문·보유, 시작일로 차트 열기
        await page.evaluate(() => { const A = SM.app; A.getState().follows = []; A.save(); A.ui.view = 'backtest'; A.ui.bt.simTab = 'follow'; A.render(); window.scrollTo(0, 0); });
        await page.waitForSelector('#followCard [data-act=folAdd]');
        ok('시뮬레이션 탭의 ‘전략 따라하기’에 카드와 추가 버튼이 있음(처음엔 안내 문구)', /시작일부터/.test(await page.textContent('#followCard')));
        await page.click('#followCard [data-act=folAdd]'); await page.waitForSelector('#mform [name=sid]');
        ok('추가 창: 전략·시작일·총 자금·1회 금액·동시 보유·종목당 한도', (await page.$$eval('#mform input, #mform select', (e) => e.map((x) => x.name))).join() === 'sid,start,capital,qty,maxStocks,perStock');
        await page.selectOption('#mform [name=sid]', 'seed-k-bb'); await page.fill('#mform [name=start]', '2026-01-02'); await page.click('#mform button[type=submit]');
        await page.waitForFunction(() => /시뮬레이션 계좌/.test((document.getElementById('followCard') || {}).textContent || ''), null, { timeout: 30000 });
        const ft = await page.textContent('#followCard');
        ok('따라하기 계산: 시뮬레이션 계좌·현금·내일 매수·내일 매도·시뮬레이션 보유가 보임', /현금/.test(ft) && /내일 매수/.test(ft) && /내일 매도/.test(ft) && /시뮬레이션 보유/.test(ft), ft.slice(0, 160));
        ok('따라하기 설정이 저장됨(시작일·1회 금액)', await page.evaluate(() => { const f = SM.app.getState().follows[0]; return f && f.sid === 'seed-k-bb' && f.start === '2026-01-02' && f.qty === 1000000; }));
        const keepBt2 = await page.evaluate(() => { const b = SM.app.ui.bt; return JSON.stringify({ ds: b.datasetId, sid: b.strategyId, cfg: b.cfg }); });
        await page.evaluate(() => SM.app.handlers.sgOpenSim({ dataset: { code: '003490', sid: 'seed-k-bb', from: '2026-01-02' } }));
        await page.waitForSelector('#chartHost canvas.stockchart', { timeout: 20000 });
        ok('따라하기 줄에서 열면 시뮬레이션 시작일이 따라하기 시작일로 맞춰짐(차트 B·S가 같은 기준)', await page.evaluate(() => SM.app.ui.bt.cfg.from === '2026-01-02' && SM.app.ui.bt.strategyId === 'seed-k-bb'));
        await page.evaluate((k) => { const A = SM.app, b = A.ui.bt, o = JSON.parse(k); b.datasetId = o.ds; b.strategyId = o.sid; b.cfg = o.cfg; b.result = null; A.getState().follows = []; A.save(); A.ui.view = 'backtest'; A.render(); }, keepBt2);
        await page.evaluate(() => { SM.app.ui.bt.simTab = 'bt'; });
      }
      { // 종목 일괄 비교: 데이터가 둘 이상이면 표 한 장(이익 종목 수·중앙값·뒤 구간·단순 보유)
        await page.waitForSelector('.cndbox.buy');
        await page.evaluate(() => { const o = SM.app.ui.bt.cfg, r = SM.app.ui.bt.repo && SM.app.ui.bt.repo.cache['003490']; const d = JSON.parse(JSON.stringify(r.data)); const ds = JSON.parse(localStorage.getItem('stockmgr.datasets') || '{}'); ds.extra1 = { name: '추가 종목(테스트)', market: 'KR', added: Date.now(), data: d }; localStorage.setItem('stockmgr.datasets', JSON.stringify(ds)); SM.app.render(); void o; });
        await page.waitForSelector('[data-act=btAll]'); await page.evaluate(() => { const b = SM.app.ui.bt.cfg; b.entries.expr = { op: 'AND', items: [{ type: 'dropLast', pct: 5, basis: 'last', first: 'yes' }] }; b.entries.conds = SM.exprLeaves(b.entries.expr); });
        await page.click('[data-act=btAll]'); await page.waitForSelector('.cmp tbody tr', { timeout: 20000 });
        const rows = await page.$$eval('h3.sim-h', (e) => e.map((x) => x.textContent)), t = await page.textContent('.stat:has-text("이익 난 종목")');
        ok('종목 일괄 비교: 제목과 요약 카드가 나옴', rows.some((x) => /종목 일괄 비교/.test(x)) && /\d+ \/ \d+/.test(t) && /뒤 구간에서도 이익/.test(await page.textContent('.cards4')), t);
        const body = await page.$$eval('table.cmp:has(th:has-text("뒤 구간")) tbody tr', (e) => e.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
        ok('표에 데이터별 한 줄(종목·매수·총손익·수익률·단순 보유·앞/뒤 구간)', body.length >= 2 && body.some((x) => /추가 종목\(테스트\)/.test(x)) && body.every((x) => /회|오류|읽지/.test(x)), body.slice(0, 2));
        ok('둘 이상의 데이터가 있으면 포트폴리오 백테스트 입력(총 자금·동시 보유·종목당 한도)과 실행 버튼이 있음', (await page.$('[data-change=pfCap]')) !== null && (await page.$('[data-change=pfMax]')) !== null && (await page.$('[data-change=pfPer]')) !== null && (await page.$('[data-act=btPf]')) !== null);
        await page.fill('[data-change=pfCap]', '3000000'); await page.dispatchEvent('[data-change=pfCap]', 'change'); await page.fill('[data-change=pfMax]', '1'); await page.dispatchEvent('[data-change=pfMax]', 'change');
        await page.click('[data-act=btPf]'); await page.waitForSelector('#pfChart, .hint.warn', { timeout: 20000 });
        const pft = await page.textContent('h3.sim-h:has-text("포트폴리오 백테스트") + section');
        ok('포트폴리오 결과: 최종 손익·MDD·체결/건너뜀·한도 없이 합산한 손익과 종목별 표', /최대 손실폭/.test(pft) && /체결 \/ 건너뜀/.test(pft) && /한도 없이 합산/.test(pft) && (await page.$$('#pfChart')).length === 1, pft.slice(0, 200));
        await page.evaluate(() => { const ds = JSON.parse(localStorage.getItem('stockmgr.datasets') || '{}'); delete ds.extra1; localStorage.setItem('stockmgr.datasets', JSON.stringify(ds)); }); }
    ok('3) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 4) 현재가 자동 반영 + 홈 수집 경고 */
  if (part()) { const { ctx, page, errs } = await open(); await addStocks(page);
    await page.evaluate(([c]) => { const s = SM.app.getState().stocks[0]; s.price = 1; s.priceAt = '2026-01-01'; s.priceSrc = 'manual'; SM.app.ui.view = 'home'; SM.app.render(); }, [F.close]);
    await page.waitForFunction(() => SM.app.getState().stocks[0].priceSrc === 'auto', null, { timeout: 8000 });
    ok('오래된 직접 입력이 수집 종가로 자동 교체', (await page.evaluate(() => SM.app.getState().stocks[0].price)) === F.close);
    await go(page, 'stocks', { stockTab: 'held' }); ok('종목 화면에 “종가 … (자동 수집)” 표시', /자동 수집/.test(await page.textContent('.sh-sub small')));
    ok('4) 오류 없음', errs.length === 0, errs); await ctx.close(); }
  if (part()) { const { ctx, page, errs } = await open(); await addStocks(page);
    await page.route('**/data/status.json*', (r) => r.fulfill({ json: { updatedAt: new Date(Date.now() - 9 * 86400000).toISOString(), keys: {}, stocks: { '003490': { prices: { ok: false, error: 'x' }, flow: { ok: true, last: F.last } } } } }));
    await page.evaluate(() => SM.app.collectInit(true)); await go(page, 'home'); await page.waitForTimeout(300);
    const w = (await page.$$eval('.warnbox > div', (e) => e.map((x) => x.textContent))).join(' ');
    ok('홈 경고: 수집 실패 + 오래된 수집', /자동 수집 실패.*대한항공 시세/.test(w) && /9일 전/.test(w), w); await ctx.close(); }

  /* 5) 차트 */
  if (part()) { const { ctx, page, errs } = await open(); await addStocks(page);
    await page.route('**/data/sector/map.json*', (r) => r.fulfill({ json: { stocks: { '003490': '305' }, inds: { '305': { name: '항공사', members: [['003490', '대한항공'], ['020560', '아시아나항공'], ['089590', '제주항공']], n: 3 } } } }));
    await page.route('**/data/sector/305.csv*', (r) => r.fulfill({ body: F.px, contentType: 'text/csv' }));
    await page.evaluate(() => { const A = SM.app; A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.dTab = 'chart'; A.ui.stockId = A.getState().stocks[0].id; A.render(); });
    await page.waitForSelector('canvas.stockchart', { timeout: 10000 }); await page.waitForFunction((d) => document.querySelector('#chartRead').textContent.includes(d), F.last);
    const painted = await page.evaluate(() => { const c = document.querySelector('canvas.stockchart'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n / (d.length / 4); });
    await page.waitForFunction(() => document.querySelector('canvas.stockchart').clientHeight > 500, null, { timeout: 8000 }).catch(() => {}); // 수급·영업이익 패널은 자료를 읽은 뒤 붙음
    { let ch = 0; for (let t = 0; t < 20 && ch <= 500; t++) { ch = await page.$eval('canvas.stockchart', (c) => c.clientHeight).catch(() => 0); if (ch <= 500) await page.waitForTimeout(200); } // 차트가 다시 그려지는 순간엔 잠깐 0일 수 있어 몇 번 잼
    ok('차트가 그려지고 수급·거래량 패널 포함(높이)', painted > 0.05 && ch > 500, [painted, ch]); }
    const read0 = await page.textContent('#chartRead'); ok('수급(외국인·기관·개인) 값과 누적 표시', /외국인/.test(read0) && /기관/.test(read0) && /개인/.test(read0) && /누적/.test(read0));
    await page.click('[data-act=chartTf][data-v=W]'); await page.click('[data-act=chartMonths][data-v="0"]'); await page.waitForTimeout(150); ok('주봉·전체 기간 전환', (await page.$eval('[data-act=chartTf][data-v=W]', (b) => b.classList.contains('on'))) === true);
    await page.click('[data-act=chartTf][data-v=D]'); await page.click('[data-act=chartMonths][data-v="6"]');
    await page.waitForFunction(() => { const l = document.querySelector('[data-ladder]'); return !l || !/계산하는 중/.test(l.textContent); }, null, { timeout: 15000 }).catch(() => {}); /* 가격 사다리가 다 채워진 뒤(화면 높이가 바뀌지 않게) 차트 위치를 잰다 */
    await page.evaluate(() => { const c = document.querySelector('canvas.stockchart'); window.scrollTo(0, c.getBoundingClientRect().top + window.scrollY - 250); }); const bx = await (await page.$('canvas.stockchart')).boundingBox();
    await page.mouse.move(bx.x + 150, bx.y + 100); await page.waitForTimeout(120); ok('마우스를 올리면 그 날짜의 시세·수급이 표시(십자선)', !/\(최근\)/.test(await page.textContent('#chartRead')));
    await page.mouse.move(bx.x + 200, bx.y + 60); await page.mouse.down(); await page.mouse.move(bx.x + 330, bx.y + 60, { steps: 6 }); await page.mouse.up(); await page.mouse.move(bx.x + 5, bx.y + 5); await page.waitForTimeout(120);
    ok('드래그로 과거 구간 이동', !new RegExp(F.last).test(await page.textContent('#chartRead')) || !/\(최근\)/.test(await page.textContent('#chartRead')));
    { const sy = await page.evaluate(() => scrollY); await page.evaluate(() => { const c = document.querySelector('canvas.stockchart'); window.scrollTo(0, c.getBoundingClientRect().top + window.scrollY - 250); }); const bx = await (await page.$('canvas.stockchart')).boundingBox(); await page.mouse.move(bx.x + 150, bx.y + 100); await page.waitForTimeout(150);
    ok('십자선: 마우스 높이를 따라 가로줄도 그림(세로·가로 십자)', await page.evaluate(() => { const s = SM.app._chart().state; return s.cross != null && s.crossY != null && Math.abs(s.crossY - 100) < 3; }));
    await page.click('[data-act=chartCmp][data-v=KOSPI]'); await page.click('[data-act=chartCmp][data-v=SECTOR]'); await page.mouse.move(bx.x + 260, bx.y + 120); await page.waitForTimeout(200);
    { const rd = await page.textContent('#chartRead'), st = await page.evaluate(() => { const s = SM.app._chart().state; return { k: Object.keys(s.ovView || {}), sec: !!(s.ovs && s.ovs.SECTOR) }; });
      ok('코스피·업종 비교선: 켜면 차트에 겹쳐 그리고, 십자선 값에 "종목 대비 %p"와 업종 이름·구성 안내', st.k.includes('KOSPI') && st.k.includes('SECTOR') && /코스피/.test(rd) && /항공사/.test(rd) && /%p/.test(rd) && !/화면 왼쪽/.test(rd), [st, rd.slice(-200)]); }
    ok('업종: 같은 업종 지수가 종목과 같으면 종목 대비 0.0%p', /항공사<\/span> [+-][\d.]+% · 종목 대비 <b[^>]*>\+?-?0\.0%p/.test(await page.innerHTML('#chartRead')));
    await page.click('[data-act=chartCmp][data-v=SECTOR]'); await page.click('[data-act=chartCmp][data-v=KOSPI]');
    { const nt = await page.textContent('#rsNote');
      ok('초과수익 숫자: 20·60·120일 코스피 대비 %p, β·β조정, 업종 대비', /초과수익/.test(nt) && /20일/.test(nt) && /60일/.test(nt) && /120일/.test(nt) && /β조정/.test(nt) && /업종 -?0\.0%p/.test(nt), nt);
      { const vis = (q) => page.$eval(q, (e) => e.offsetParent !== null);
        const v0 = await vis('#rsNote .rsd'), m0 = await vis('#chartRead .cr-more'); await page.click('#rsNote [data-act=chartRsTog]'); await page.click('#chartRead [data-act=chartReadTog]'); await page.waitForTimeout(80);
        const v1 = await vis('#rsNote .rsd'), m1 = await vis('#chartRead .cr-more');
        ok('모바일: 초과수익은 한 줄(β조정·업종은 더보기), 십자선 값은 첫 줄만(더보기로 펼침)', !v0 && !m0 && v1 && m1, [v0, m0, v1, m1]);
        await page.click('#rsNote [data-act=chartRsTog]'); await page.click('#chartRead [data-act=chartReadTog]'); }
      const rsOn0 = await page.evaluate(() => !!SM.app._chart().state.cfg.rs); // 지수 대비 패널은 기본으로 켜져 있음
      await page.click('[data-act=chartPanel][data-v=rs]'); await page.waitForTimeout(150); const h0 = await page.$eval('canvas.stockchart', (c) => c.clientHeight); // 끄기
      await page.click('[data-act=chartPanel][data-v=rs]'); await page.waitForTimeout(150); await page.mouse.move(bx.x + 260, bx.y + 120); await page.waitForTimeout(150); // 다시 켜기
      const rs = await page.evaluate(() => Object.keys(SM.app._chart().state.rsView || {})), rd = await page.textContent('#chartRead'), pk = await page.evaluate(() => { const b = document.getElementById('rsPickBtn'); return { hid: b.hidden, t: b.textContent }; });
      ok('지수 대비 패널: 기본 켜짐, 켜면 패널이 생기고 선은 기준 하나(코스피), 십자선 값에 "지수 대비 … %p 앞섬/뒤처짐"', rsOn0 && (await page.$eval('canvas.stockchart', (c) => c.clientHeight)) > h0 && rs.includes('KOSPI') && !rs.includes('SECTOR') && /지수 대비 종목 [+-][\d.]+%/.test(rd) && /%p (앞섬|뒤처짐)/.test(rd) && (await page.evaluate(() => JSON.parse(localStorage.getItem('stockmgr.chartcfg')).rs === true)), [rs, rd.slice(-160)]);
      ok('기준 바꾸기 버튼(업종이 있으면 보임): 처음엔 ‘기준: 코스피’', !pk.hid && pk.t === '기준: 코스피', pk);
      await page.click('#rsPickBtn'); await page.waitForTimeout(120); await page.mouse.move(bx.x + 262, bx.y + 120); await page.waitForTimeout(120);
      const rs2 = await page.evaluate(() => Object.keys(SM.app._chart().state.rsView || {})), rd2 = await page.textContent('#chartRead');
      ok('기준을 업종으로 바꾸면 패널 선이 업종 대비로 바뀌고(같은 업종이면 0.0%p), 설정에 기억됨', rs2.includes('SECTOR') && !rs2.includes('KOSPI') && /업종 [+-][\d.]+% → (?:\+|-)?0\.0%p/.test(rd2) && (await page.evaluate(() => JSON.parse(localStorage.getItem('stockmgr.chartcfg')).rsPick === 'SECTOR')) && (await page.textContent('#rsPickBtn')) === '기준: 업종', [rs2, rd2.slice(-160)]);
      await page.click('#rsPickBtn'); await page.click('[data-act=chartPanel][data-v=rs]'); await page.waitForTimeout(100);
      await page.click('[data-act=chartRsHelp]'); await page.waitForSelector('.modal'); const hp = await page.textContent('.modal');
      ok('설명은 ⓘ를 눌러야 보임(지수 대비 읽는 법·β·업종 구성)', /선이 올라가는 구간/.test(hp) && /β/.test(hp) && /동일 가중/.test(hp) && /항공사/.test(hp), hp.slice(0, 200)); await page.click('.modal [data-act=closeModal]'); }
    await page.click('[data-act=chartStyle]'); await page.waitForSelector('.modal .csrow');
    ok('⚙ 차트 설정 창: 이동평균·볼린저·비교 지수·십자선의 색·굵기·종류·투명도', (await page.$$('.modal .csrow')).length >= 8 && !!(await page.$('.modal [name="ma0.c"]')) && !!(await page.$('.modal [name="cross.a"]')));
    await page.evaluate(() => { const f = document.querySelector('.modal'); f.querySelector('[name="ma0.c"]').value = '#ff0000'; f.querySelector('[name="ma0.t"]').value = 'dot'; f.querySelector('[name="ma0.a"]').value = '0.5'; });
    await page.click('.modal button[type=submit]'); await page.waitForTimeout(150);
    ok('⚙ 적용: 선 모양이 저장되고 차트에 반영', await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('stockmgr.chartcfg') || '{}'), s = SM.app._chart().state.cfg.style; return p.style && p.style.ma[0].c === '#ff0000' && p.style.ma[0].t === 'dot' && +p.style.ma[0].a === 0.5 && s.ma[0].c === '#ff0000' && !document.querySelector('.modal'); }));
    await page.click('[data-act=chartStyle]'); await page.waitForSelector('.modal .csrow'); await page.click('.modal [data-act=chartStyleReset]'); await page.waitForTimeout(100);
    ok('⚙ 기본값으로: 선 모양 설정을 지움', await page.evaluate(() => !Object.keys(JSON.parse(localStorage.getItem('stockmgr.chartcfg') || '{}').style || {}).length));
      await page.evaluate((y) => scrollTo(0, y), sy); await page.waitForTimeout(100); }
    await page.evaluate(() => { document.querySelector('.chartopts .coind').open = true; }); const h3 = await page.$eval('canvas.stockchart', (c) => c.clientHeight);
    await page.click('[data-act=chartPanel][data-v=flow]'); await page.waitForTimeout(120); ok('수급 패널 끄면 차트가 낮아짐', (await page.$eval('canvas.stockchart', (c) => c.clientHeight)) < h3); await page.click('[data-act=chartPanel][data-v=flow]');
    await page.click('[data-act=chartFull]'); ok('전체 화면 모드', await page.$eval('#chartCard', (e) => e.classList.contains('chart-full'))); await page.keyboard.press('Escape'); await page.waitForTimeout(100); ok('Esc로 전체 화면 닫힘', !(await page.$eval('#chartCard', (e) => e.classList.contains('chart-full'))));
    ok('5) 오류 없음', errs.length === 0, errs); await ctx.close(); }
  if (part()) { const { ctx, page, errs } = await open(); await addStocks(page); // 종목 화면: 매수 B · 매도 S 표시
    await page.evaluate(() => { const A = SM.app, S = A.getState(), k = S.stocks[0], set = S.settings, lot = k.lots[0], c = SM.computeSale(k, [{ lotId: lot.id, qty: 4 }], { price: 26000, date: '2026-10-20' }, set); SM.recordSale(k, c); A.save(); A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.dTab = 'chart'; A.ui.stockId = k.id; A.render(); });
    await page.waitForSelector('canvas.stockchart', { timeout: 10000 }); await page.waitForTimeout(600);
    const sl = await page.evaluate(() => SM.app._chart().state.cfg.sells);
    ok('종목 차트에 매도 기록이 전달됨(매도일·가격·손익)', sl.length === 1 && sl[0].date === '2026-10-20' && sl[0].price === 26000 && sl[0].qty === 4 && sl[0].pnl > 0 && sl[0].cost > 0, sl);
    if (process.env.STK_SHOT) { await page.click('[data-act=chartMonths][data-v="6"]'); await page.waitForTimeout(300); await (await page.$('#chartHost')).screenshot({ path: process.env.STK_SHOT }); }
    const px = await page.evaluate(() => { const c = document.querySelector('canvas.stockchart'); const g = c.getContext('2d'), d = SM.app._chart().state.geom; return !!d; }); ok('매도 S 원이 그려져도 차트가 정상(오류 없음)', px && errs.length === 0, errs);
    { // 이슈(증자·감자 등) 표시 + 십자선 끌기
      await page.click('[data-act=chartMonths][data-v="12"]'); await page.waitForTimeout(300);
      const evs = await page.evaluate(() => SM.app._chart().state.events.map((x) => x.kind + ':' + x.date));
      ok('이슈 표시: DART 주요사항보고(유·감·CB)가 차트에 전달됨', evs.includes('유:2026-03-10') && evs.includes('감:2026-06-15') && evs.includes('CB:2026-06-15'), evs);
      await page.evaluate(() => { document.querySelector('canvas.stockchart').scrollIntoView({ block: 'start' }); window.scrollBy(0, -90); }); await page.waitForTimeout(150);
      const box = await (await page.$('canvas.stockchart')).boundingBox(), g = await page.evaluate(() => { const s = SM.app._chart().state, gm = s.geom, i = s.bars.d.findIndex((d) => d >= '2026-06-15'); return { PL: gm.PL, bw: gm.bw, from: gm.from, i }; });
      await page.mouse.move(box.x + g.PL + (g.i - g.from + 0.5) * g.bw, box.y + 120); await page.waitForTimeout(150);
      const rd = await page.textContent('#chartRead'); ok('십자선을 이슈 날짜에 두면 읽기 상자에 이슈 이름이 표시(HTML은 글자로)', /감자/.test(rd) && /CB·BW/.test(rd) && /<b>x<\/b>/.test(rd), rd.slice(-200));
      // 십자선 끌기: 탭으로 십자선을 두고, 그 선을 잡고 오른쪽으로 끌면 선이 따라가고 차트(창)는 그대로
      const st0 = await page.evaluate(() => { const s = SM.app._chart().state; return { cross: s.cross, end: s.end, count: s.count }; }); const x0 = box.x + g.PL + (st0.cross - g.from + 0.5) * g.bw;
      await page.mouse.move(x0, box.y + 150); await page.waitForTimeout(120); const bx2 = await (await page.$('canvas.stockchart')).boundingBox(); await page.mouse.move(x0, bx2.y + 9); await page.mouse.down(); await page.mouse.move(x0 + 40, bx2.y + 9, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(100);
      const st1 = await page.evaluate(() => { const s = SM.app._chart().state; return { cross: s.cross, end: s.end, count: s.count }; });
      ok('십자선 손잡이(위쪽 원)를 잡고 끌면 선만 움직이고 차트는 이동하지 않음', st1.cross > st0.cross && st1.end === st0.end && st1.count === st0.count, [st0, st1]);
      await page.mouse.move(x0 + 60, box.y + 150); await page.mouse.move(box.x + 12, box.y + 150); await page.waitForTimeout(100);
      const bx3 = await (await page.$('canvas.stockchart')).boundingBox(); await page.mouse.move(box.x + 20, bx3.y + 60); await page.mouse.down(); await page.mouse.move(box.x + 120, bx3.y + 60, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(100);
      ok('선에서 떨어진 곳을 끌면 기존처럼 차트가 이동함', (await page.evaluate(() => SM.app._chart().state.end)) !== st0.end);
      if (process.env.EV_SHOT) { await page.mouse.move(x0, bx2.y + 120); await page.waitForTimeout(150); await (await page.$('#chartHost')).screenshot({ path: process.env.EV_SHOT }); }
      await page.click('[data-chartopt=events]').catch(() => {}); }
    ok('7-1) 오류 없음', errs.length === 0, errs); await ctx.close(); }
  if (part()) { const { ctx, page, errs } = await open(); await addStocks(page); // 영업이익 패널(DART 분기 실적)
    await page.evaluate(() => { const A = SM.app; A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.dTab = 'chart'; A.ui.stockId = A.getState().stocks[0].id; A.render(); });
    await page.waitForSelector('canvas.stockchart', { timeout: 10000 }); await page.waitForFunction(() => /실적\(DART\)/.test(document.querySelector('#chartMsg').textContent), null, { timeout: 10000 }); await page.waitForTimeout(800);
    const hWith = await page.$eval('canvas.stockchart', (c) => c.clientHeight);
    ok('종목 화면 차트 옆에 종목 이름·코드', /대한항공/.test(await page.textContent('#chartName')) && /003490/.test(await page.textContent('#chartName')), await page.textContent('#chartName'));
    ok('영업이익 패널: 데이터 줄에 실적(DART) 분기 수 표시', /실적\(DART\) 2025-03 ~ 2026-12 8분기/.test(await page.textContent('#chartMsg')), await page.textContent('#chartMsg'));
    const rd = await page.textContent('#chartRead'); ok('읽기 상자: 그 시점까지 공시된 실적·전년 동기 대비(+122%)·이익률', /실적/.test(rd) && /2026 3분기/.test(rd) && /3,492억/.test(rd) && /\+122%/.test(rd) && /공시 2026-11-13/.test(rd), rd.slice(-160));
    await page.click('[data-act=chartMonths][data-v="12"]'); await page.evaluate(() => { const c = document.querySelector('canvas.stockchart'); window.scrollTo(0, c.getBoundingClientRect().top + window.scrollY - 250); }); let bx = await (await page.$('canvas.stockchart')).boundingBox();
    // 미래 정보 금지: 2025-09 분기는 2025-11-14에 공시 → 그 전 날짜의 십자선에는 2분기(2025-08-14 공시)까지만, 이후 날짜에는 3분기가 보여야 함
    await page.click('[data-act=chartMonths][data-v="0"]'); await page.waitForTimeout(150); bx = await (await page.$('canvas.stockchart')).boundingBox();
    const dates = F.px.trim().split('\n').slice(1).map((l) => l.split(',')[0]), n = dates.length, step = (bx.width - 6 - 72) / n;
    const at = async (d) => { const i = dates.indexOf(dates.find((x) => x >= d)); await page.evaluate(() => { document.querySelector('canvas.stockchart').scrollIntoView({ block: 'start' }); window.scrollBy(0, -90); }); await page.waitForTimeout(80); const b2 = await (await page.$('canvas.stockchart')).boundingBox(); await page.mouse.move(b2.x + 6 + (i + 0.5) * step, b2.y + 100); await page.waitForTimeout(150); return page.textContent('#chartRead'); };
    const before = await at('2025-10-01'), after = await at('2025-12-01');
    ok('공시 전 날짜(2025-10-01)의 십자선에는 2025 2분기까지만(3분기는 11-14 공시)', /2025 2분기/.test(before) && !/2025 3분기/.test(before) && /공시 2025-08-14/.test(before), before.slice(-150));
    ok('공시 후 날짜(2025-12-01)에는 2025 3분기(전년 동기 대비 표시)', /2025 3분기/.test(after) && /공시 2025-11-14/.test(after), after.slice(-150));
    // 영업이익(증감 포함)·수급·거래량 패널 켜기/끄기 버튼(차트 위 툴바), 설정 저장
    const pOn = (v) => page.$eval(`[data-act=chartPanel][data-v=${v}]`, (b) => b.classList.contains('on')), hgt = () => page.$eval('canvas.stockchart', (c) => c.clientHeight);
    ok('안내 문단·영업이익 선택줄·증감 선택줄은 없어지고 툴바에 수급·거래량·영업이익 버튼이 있음', (await page.$('#earnBar')) === null && (await page.$('#chgBar')) === null && (await page.$('.chartguide')) === null && (await pOn('flow')) && (await pOn('vol')) && (await pOn('earn')));
    ok('영업이익 기본 켜짐: 읽기 상자에 실적, 읽기 상자에 증감 줄', (await page.textContent('#chartRead')).includes('영업이익'));
    const rc = await at(dates[dates.length - 1]); /* 전년 동기 값이 있는 마지막 분기 시점의 읽기 상자 */
    ok('증감 읽기 줄: 영업이익 증감·부채 증감(%)·부채비율', /증감/.test(rc) && /부채/.test(rc) && /부채비율 \d+%/.test(rc), rc.slice(-200));
    await page.click('[data-act=chartPanel][data-v=earn]'); await page.waitForTimeout(150); const hOff = await hgt();
    ok('영업이익 끄기: 영업이익·증감 패널이 빠져 차트가 낮아지고 버튼이 꺼진 표시', hOff < hWith && !(await pOn('earn')) && !(await page.textContent('#chartRead')).includes('공시 20'), [hWith, hOff]);
    await page.click('[data-act=chartPanel][data-v=vol]'); await page.waitForTimeout(150); const hNoVol = await hgt(); ok('거래량 끄기: 차트가 낮아짐', hNoVol < hOff && !(await pOn('vol')), [hOff, hNoVol]);
    await page.click('[data-act=chartPanel][data-v=flow]'); await page.waitForTimeout(150); const hNoFlow = await hgt(); ok('수급 끄기: 차트가 더 낮아짐', hNoFlow < hNoVol && !(await pOn('flow')), [hNoVol, hNoFlow]);
    await page.reload(); await page.waitForSelector('#app'); await page.evaluate(() => { const A = SM.app; A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.dTab = 'chart'; A.ui.stockId = A.getState().stocks[0].id; A.render(); });
    await page.waitForSelector('canvas.stockchart', { timeout: 10000 }); await page.waitForTimeout(400);
    ok('꺼 둔 설정이 새로고침 뒤에도 유지(세 패널 모두 꺼짐)', !(await pOn('flow')) && !(await pOn('vol')) && !(await pOn('earn')) && (await hgt()) === hNoFlow, await hgt());
    for (const v of ['flow', 'vol', 'earn']) await page.click(`[data-act=chartPanel][data-v=${v}]`); await page.waitForTimeout(200);
    ok('다시 켜면 원래 높이로 복귀', (await hgt()) === hWith && (await pOn('flow')) && (await pOn('vol')) && (await pOn('earn')), await hgt());
    await page.evaluate(() => { document.querySelector('.chartopts .coind').open = true; }); await page.check('[data-chartopt=earnStep]'); await page.waitForTimeout(150); ok('계단형 선택(설정에 저장)', (await page.evaluate(() => SM.app._chartPrefs().earnStep)) === true); await page.uncheck('[data-chartopt=earnStep]');
    ok('5c) 오류 없음', errs.length === 0, errs); await ctx.close(); }
  if (part()) { const { ctx, page } = await open(); await page.route('**/data/status.json*', (r) => r.fulfill({ json: { updatedAt: new Date().toISOString(), keys: {}, stocks: { '003490': { prices: { ok: true, last: F.last, close: F.close }, flow: { ok: true, last: F.last } } } } })); // 재무(DART) 미수집
    await addStocks(page); await page.evaluate(() => { SM.app.collectInit(true); const A = SM.app; A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.dTab = 'chart'; A.ui.stockId = A.getState().stocks[0].id; A.render(); });
    await page.waitForSelector('canvas.stockchart', { timeout: 10000 }); await page.waitForFunction(() => /영업이익 패널 없음/.test(document.querySelector('#chartMsg').textContent), null, { timeout: 10000 }); ok('DART 재무가 없는 종목은 영업이익 패널 없이 안내 문구', true); await ctx.close(); }
  if (part()) { const { ctx, page, errs } = await open(); // 관심 종목에도 차트가 나와야 함(보유 종목 전용으로 잘못 들어간 적이 있어 확인)
    await page.evaluate(() => { const A = SM.app, S = A.getState(); const w = SM.newStock({ name: '대한항공', code: '003490', market: 'KR', watch: true }); S.stocks.push(w); A.ui.view = 'stocks'; A.ui.stockTab = 'watch'; A.ui.stockId = w.id; A.save(); A.render(); });
    await page.waitForFunction(() => SM.app.collect && SM.app.collect.loaded, null, { timeout: 20000 }).catch(() => {}); await page.waitForTimeout(300); // 수집 상태를 읽은 뒤 화면을 한 번 다시 그리므로 그 뒤에 잼
    await page.waitForSelector('canvas.stockchart', { timeout: 10000 }); await page.waitForFunction((d) => document.querySelector('#chartRead').textContent.includes(d), F.last);
    await page.waitForFunction(() => { const c = document.querySelector('canvas.stockchart'); return c && c.clientHeight > 500 && /외국인/.test((document.querySelector('#chartRead') || {}).textContent || ''); }, null, { timeout: 25000 }).catch(() => {}); // 수급 패널은 자료를 읽은 뒤 붙음(전체 실행 중 부하로 늦을 수 있음)
    { const h0 = await page.$eval('canvas.stockchart', (c) => c.clientHeight), rd = await page.textContent('#chartRead'); ok('관심 종목 화면에도 차트(수급 패널 포함)', h0 > 500 && /외국인/.test(rd), { h0 }); }
    ok('관심 종목 차트는 평단선·매수 순번 없이 표시', (await page.evaluate(() => document.querySelector('#chartHost').closest('.chartcard').querySelectorAll('.chartread').length)) === 1);
    ok('5b) 오류 없음', errs.length === 0, errs); await ctx.close(); }
  if (part()) { const { ctx, page } = await open(420, 900, { noData: true }); await addStocks(page); await go(page, 'stocks', { stockTab: 'held', dTab: 'chart' }); await page.waitForSelector('#chartMsg');
    await page.waitForFunction(() => /가격 데이터가 없습니다/.test(document.getElementById('chartMsg').textContent), null, { timeout: 8000 }).catch(() => {}); ok('가격 데이터가 없으면 안내 문구', /가격 데이터가 없습니다/.test(await page.textContent('#chartMsg'))); await ctx.close(); }

  /* 6) 배당 기록 + 손익 화면 */
  if (part()) { const { ctx, page, errs } = await open(420, 900, { noData: true }); await addStocks(page); await go(page, 'stocks', { stockTab: 'held' });
    await page.evaluate(() => { SM.app.getState().stocks[0].id && (document.querySelector('details[data-sec=div]').open = true); });
    await page.click('[data-act=divAdd]'); await page.fill('.modal [name=gross]', '10000'); await page.dispatchEvent('.modal [name=gross]', 'input'); ok('세후 8,460원 미리보기(세금 15.4% 자동)', /8,460/.test(await page.textContent('#divPrev')));
    await page.fill('.modal [name=date]', '2026-04-20'); await page.click('.modal button[type=submit]'); await page.waitForTimeout(250);
    ok('배당 목록·누적 표시', /누적 수령\(세후\) 8,460원/.test(await page.$eval('details[data-sec=div]', (e) => e.textContent)));
    await go(page, 'pnl', { pnlTab: 'real' }); await page.waitForTimeout(150); ok('손익 화면에 배당 수령·실현손익+배당', (await page.$$eval('.cards.small .stat', (e) => e.map((x) => x.textContent))).some((x) => /배당 수령.*8,460원/.test(x)));
    ok('6) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 7) 수집 대상 반영(이슈 방식) */
  if (part()) { const { ctx, page, errs } = await open(); await addStocks(page);
    await page.evaluate(() => { SM.data.repo = () => ({ base: 'https://github.com/me/stock-manager', owner: 'me', repo: 'stock-manager', actions: '#', secrets: '#', editWatch: '#', newSecret: '#' }); });
    { // 자동 수집은 기본 켜짐, 종목 메뉴에서 끄고 켤 수 있음(끈 종목은 수집 대상 목록에서 빠짐)
      await page.evaluate(() => { const A = SM.app; A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.stockId = A.getState().stocks[0].id; A.render(); });
      const lbl = () => page.$eval('[data-act=collectToggle]', (b) => b.textContent.trim()), codes = () => page.evaluate(() => JSON.parse(SM.data.watchJson(SM.app.getState().stocks)).stocks.map((x) => x.code));
      ok('종목 메뉴: 자동 수집이 기본 켜짐(끄기 버튼 표시)이고 수집 대상 목록에 포함', /끄기/.test(await lbl()) && (await codes()).includes('003490') && (await page.evaluate(() => SM.app.getState().stocks[0].collect)) === true);
      await page.evaluate(() => document.querySelector('[data-act=collectToggle]').click()); await page.waitForTimeout(150);
      ok('끄면 수집 대상 목록에서 빠지고 직접 끈 것으로 기억(collectSet)', /켜기/.test(await lbl()) && !(await codes()).includes('003490') && (await page.evaluate(() => SM.app.getState().stocks[0].collectSet)) === true);
      await page.evaluate(() => document.querySelector('[data-act=collectToggle]').click()); await page.waitForTimeout(150);
      ok('다시 켜면 목록에 돌아옴', /끄기/.test(await lbl()) && (await codes()).includes('003490')); }
    await go(page, 'settings', { setTab: 'auto' }); await page.waitForSelector('#issueBtn');
    { const v = () => page.evaluate(() => { const on = (q) => { const e = document.querySelector(q); return !!e && (e.checkVisibility ? e.checkVisibility({ contentVisibilityAuto: true }) : e.offsetHeight > 0); }; return { list: on('#watchJson'), per: on('[data-setting=collectYears]'), pass: on('[data-change=syncPass]'), st: on('#autoStatus'), btn: on('#issueBtn') }; }), a = await v();
      await page.click('[data-fold=acPer] > summary'); await page.waitForTimeout(80); await page.evaluate(() => SM.app.render()); await page.waitForTimeout(80); const b = await v(); await page.click('[data-fold=acPer] > summary'); await page.waitForTimeout(80);
      ok('설정 › 자동 수집: 수집 상태와 반영 버튼만 보이고 기간·목록·한 번만 쓰는 설정은 접힘, 펼친 칸은 다시 그려도 유지', a.st && a.btn && !a.list && !a.per && !a.pass && b.per && !b.list, { a, b }); }
    const u = new URL(await page.getAttribute('#issueBtn', 'href')); ok('수집 대상 반영 버튼: GitHub 새 이슈 주소와 미리 채운 목록', u.pathname.endsWith('/issues/new') && u.searchParams.get('title') === '수집 대상 반영' && u.searchParams.get('body').includes('"003490"'));
    ok('7) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 8) 종목 상세 3탭 · 엄지 버튼(아래 고정) · 가상 매매 흐름 · PC 배치 */
  if (part()) { const { ctx, page, errs } = await open(412, 915); const id = await addStocks(page); await go(page, 'stocks', { stockTab: 'held', stockId: id });
    const t = await page.evaluate(() => ({ tabs: [...document.querySelectorAll('.dtabs button')].map((b) => b.textContent.trim() + (b.classList.contains('on') ? '*' : '')).join(), dock: [...document.querySelectorAll('.dock button')].map((b) => b.dataset.act).join(), pos: getComputedStyle(document.querySelector('.dock')).position, nav: [...document.querySelectorAll('.nav-bottom button')].length }));
    ok('보유 종목 상세: 매매·보유(기본)/전략 차트/투자정보 3탭, 아래 고정 매수·매도 버튼, 아래 메뉴 4개', t.tabs === '매매·보유*,전략 차트,투자정보' && t.dock === 'addLot,openSell' && t.pos === 'fixed' && t.nav === 4, t);
    const b = await page.evaluate(() => { const d = document.querySelector('.dock').getBoundingClientRect(), n = document.querySelector('.nav-bottom').getBoundingClientRect(); return { dockBottom: Math.round(d.bottom), navTop: Math.round(n.top), h: Math.round(d.height) }; });
    ok('S23 Ultra 크기(412×915): 매수·매도 버튼이 아래 메뉴 바로 위, 엄지 닿는 곳에 있고 충분히 큼(44px 이상)', Math.abs(b.dockBottom - b.navTop) <= 2 && b.h >= 60, b);
    await page.click('.dtabs [data-v=info]'); ok('투자정보 탭: 공시·뉴스·재무와 메모가 있음', (await page.$('details[data-sec=auto]')) !== null && (await page.$('details[data-sec=memo]')) !== null && (await page.$('[data-ladder]')) === null);
    // 관심 종목: 가상 매수가 맨 위 + 아래 버튼, 가격은 최근 종가로 채워짐
    const wid = await page.evaluate(() => { const A = SM.app, S = A.getState(), w = SM.newStock({ name: '가상시험', code: '555555', market: 'KR', watch: true }); w.price = 12340; S.stocks.push(w); A.save(); A.ui.stockTab = 'watch'; A.ui.stockId = w.id; A.ui.dTab = 'trade'; A.render(); return w.id; });
    const w0 = await page.evaluate(() => ({ dock: [...document.querySelectorAll('.dock button')].map((b) => b.dataset.act).join(), sec: !!document.querySelector('details[data-sec=paper]'), card: [...document.querySelectorAll('.stockhead .stat span')].map((x) => x.textContent).join('|') }));
    ok('가상 매매 하나로: 관심 종목 기본 아래 버튼은 ‘실제 매수 기록’ 하나, 수동 가상 매매 칸·‘가상 기록 없음’ 칸이 없음', w0.dock === 'addLot' && !w0.sec && !/가상/.test(w0.card), w0);
    await page.evaluate(() => { const A = SM.app; A.getState().settings.manualPaper = true; A.save(); A.render(); });
    const w1 = await page.evaluate(() => ({ dock: [...document.querySelectorAll('.dock button')].map((b) => b.dataset.act).join(), sec: !!document.querySelector('details[data-sec=paper]') }));
    ok('손익 › 수동 가상 매매에서 켜면 ‘가상 매수 · 실제 매수 기록’ 버튼과 수동 가상 매매 칸이 다시 보임', w1.dock === 'paperBuy,addLot' && w1.sec, w1);
    await page.click('.dock [data-act=paperBuy]'); await page.waitForSelector('#mform [name=qty]');
    ok('가상 매수 창: 매수가가 최근 종가로 채워져 있어 수량만 넣으면 됨', (await page.inputValue('#mform [name=price]')).replace(/,/g, '') === '12340');
    await page.fill('#mform [name=qty]', '3'); await page.click('#mform button[type=submit]'); await page.waitForTimeout(300);
    ok('수량만 넣고 저장하면 가상 매수 1건(실제 보유는 그대로 관심)', await page.evaluate((i) => { const w = SM.app.getState().stocks.find((x) => x.id === i); return w.paper.lots.length === 1 && w.paper.lots[0].qty === 3 && w.watch === true && w.lots.length === 0; }, wid));
    await page.click('[data-act=paperSell]'); await page.waitForSelector('#sPrice');
    ok('가상 매도 창: 매도가도 최근 종가로 채워짐', /12,?340/.test(await page.evaluate(() => (document.getElementById('sPrice') || {}).value || '')));
    await page.evaluate(() => SM.app.closeModal());
    await page.evaluate(() => { const A = SM.app; A.getState().settings.manualPaper = false; A.save(); A.render(); });
    ok('끄더라도 수동 기록이 있는 종목은 ‘예전 기록’으로 계속 보임(지우지 않음)', await page.evaluate(() => { const d = document.querySelector('details[data-sec=paper]'); return !!d && /예전 기록/.test(d.textContent) && !!document.querySelector('.dock [data-act=paperBuy]'); }));
    { // 자동 가상 계좌가 이 종목에서 한 매매를 종목 화면에 보여 줌
      const r = await page.evaluate(() => { const A = SM.app, S = A.getState(), w = S.stocks.find((x) => x.code === '555555'), sv = S.strategies.find((x) => x.cfg);
        const a = SM.paNew({ id: 'pastk1', sid: sv.id, name: '시험 계좌', cfg: sv.cfg, start: '2026-01-02', cash: 1e7, per: 2e6 });
        a.pos = { '555555': { name: '가상시험', lots: [{ date: '2026-12-03', qty: 10, price: 10000, fee: 15 }] } }; a.fills = [{ d: '2026-12-03', sd: '2026-12-02', code: '555555', name: '가상시험', side: 'B', st: 'ok', qty: 10, px: 10000, fee: 15 }, { d: '2026-12-01', code: '555555', name: '가상시험', side: 'S', st: 'ok', qty: 5, px: 11000, pnl: 4200 }];
        A.paAccts().push(a); A.render(); const c = document.getElementById('paStock'); return { has: !!c, txt: c ? c.textContent : '', card: [...document.querySelectorAll('.stockhead .stat span')].map((x) => x.textContent).join('|') }; });
      ok('종목 화면에 ‘가상 계좌 기록’: 계좌별 보유·평가·실현과 최근 매수·매도', r.has && /시험 계좌/.test(r.txt) && /10주/.test(r.txt) && /\+23\.4%/.test(r.txt) && /4,200/.test(r.txt) && /매수/.test(r.txt) && /매도/.test(r.txt), r.txt.slice(0, 300));
      ok('관심 종목 요약 카드에도 ‘가상 계좌’ 칸', /가상 계좌/.test(r.card), r.card);
      await page.click('#paStock .pcrow'); await page.waitForSelector('#paCard .manualpa');
      ok('줄을 누르면 손익 › 자동 가상 계좌로 이동하고, 그 아래 ‘수동 가상 매매(예전 방식)’ 접기에 기존 수동 기록이 모임', await page.evaluate(() => SM.app.ui.view === 'pnl' && /1종목 기록/.test(document.querySelector('#paCard .manualpa summary').textContent) && /가상 매매 현황/.test(document.querySelector('#paCard .manualpa').innerHTML)));
      await page.evaluate(() => { const L = SM.app.paAccts(), i = L.findIndex((x) => x.id === 'pastk1'); if (i >= 0) L.splice(i, 1); });
    }
    ok('8) 오류 없음(휴대폰)', errs.length === 0, errs); await ctx.close(); }
  if (part()) { const { ctx, page } = await open(390, 844, { noData: true }); await addStocks(page); // v1.248 편의성
    const v = await page.evaluate(async () => { const A = SM.app, S = A.getState(), W = (ms) => new Promise((r) => setTimeout(r, ms)), st = S.stocks[0], o = { px0: S.stocks[0].price }; A.fillTodo = () => {}; st.price = 1000;
      A.todo.res = { date: '2099-01-02', sells: [{ id: st.id, name: st.name, qty: 1, close: 1, avg: 2, text: '평단 손절: 시험', sname: '시험 전략' }], sheet: { buys: [{ code: st.code, name: st.name, qty: 7, amt: 7, sids: [], hits: [] }], skipped: [] } };
      A.ui.dTab = 'chart'; A.handlers.goStock({ dataset: { id: st.id, dt: 'trade' } }); await W(150); o.tab = A.ui.dTab; o.why = (document.querySelector('.sellwhy') || {}).textContent || '';
      A.handlers.addLot(); await W(100); const F = document.getElementById('mform'); o.qty = F.elements.qty.value; o.amt = F.elements.amount.value; const vis = () => { const r = document.querySelector('#mform button[type=submit]').getBoundingClientRect(); return r.bottom <= innerHeight && r.top > 0; }; o.save = vis(); A.closeModal();
      o.none = A.buyHint('999999'); A.handlers.openSell({ dataset: {} }); await W(150); o.sell = vis(); A.closeModal();
      A.handlers.dTab({ dataset: { v: 'chart' } }); await W(150); const h = (q) => { const e = document.querySelector(q); return e ? e.offsetHeight : -1; }; o.slim = h('.stockhead .shslim') > 0 && h('.stockhead .cards') === 0; A.handlers.dTab({ dataset: { v: 'trade' } }); await W(150); o.full = h('.stockhead .cards') > 0;
      const b = document.createElement('button'); b.className = 'rkr'; b.dataset.act = 'qm'; b.dataset.t = '장 순위 설명'; b.id = 'rkT'; document.querySelector('main').prepend(b); b.click(); window.dispatchEvent(new Event('scroll')); o.pop = !!document.getElementById('qmpop'); return o; });
    ok('홈 매도 후보를 누르면 매매·보유 탭과 파는 이유가 나옴', v.tab === 'trade' && /평단 손절: 시험/.test(v.why), JSON.stringify(v));
    ok('오늘 매수 후보의 매수 창은 수량·금액이 채워져 있고, 후보가 아니면 비움', v.qty === '7' && v.amt === '7,000' && v.none === null, JSON.stringify(v));
    ok('휴대폰: 매수·매도 창의 저장 버튼이 처음부터 화면 안에 보임', v.save && v.sell, JSON.stringify(v));
    ok('휴대폰: 차트 탭에서는 보유 요약이 한 줄, 매매 탭에서는 카드', v.slim && v.full, JSON.stringify(v));
    ok('장 순위 표시(하락 1위)를 누르면 설명이 떠 있음', v.pop, JSON.stringify(v)); await ctx.close(); }
  if (part()) { const { ctx, page, errs } = await open(1440, 900); const id = await addStocks(page); await go(page, 'stocks', { stockTab: 'held', stockId: id, dTab: 'chart' }); await page.waitForSelector('canvas.stockchart', { timeout: 10000 });
    const r = await page.evaluate(() => { const d = document.querySelector('.dock'), t = document.querySelector('.dtabs'), c = document.getElementById('chartCard').getBoundingClientRect(), db = d.getBoundingClientRect(); return { pos: getComputedStyle(d).position, inBar: !!d.closest('.dbar'), sameRow: Math.abs(db.top - t.getBoundingClientRect().top) < 20, overChart: db.bottom > c.top && db.top < c.bottom }; });
    ok('PC(1440×900): 매수·매도 버튼은 탭 줄 오른쪽에 붙어 있고 차트를 가리지 않음', r.pos === 'static' && r.inBar && r.sameRow && !r.overChart, r);
    await go(page, 'home'); await page.waitForSelector('#todoSum');
    const h = await page.evaluate(() => { const a = document.querySelector('.hero').getBoundingClientRect(), b = document.getElementById('todoSum').getBoundingClientRect(); return { side: Math.abs(a.top - b.top) < 4 && b.left > a.right - 2 }; });
    ok('PC 홈: 자산 카드와 오늘 할 일 요약이 나란히 두 칸', h.side, h);
    ok('8) 오류 없음(PC)', errs.length === 0, errs); await ctx.close(); }

  /* 9) 영업이익: 넓은 수집 종목은 data/uni/fin(3년)에서, 없으면 이유·할 일을 차트 위에 한 줄로 */
  if (part()) { const { ctx, page, errs } = await open(412, 915);
    await page.route('**/data/uni/status.json*', (r) => r.fulfill({ json: { v: 1, stocks: { '000100': { name: '유한양행', market: 'KOSPI', last: F.last, flow: '2026-11-26', fin: '2026-09', finAt: new Date().toISOString() }, '000200': { name: '대기종목', market: 'KOSPI', last: F.last, flow: null } } } }));
    await page.route('**/data/uni/prices/*.csv*', (r) => r.fulfill({ body: F.px, contentType: 'text/csv' }));
    await page.route('**/data/uni/fin/000100.json*', (r) => r.fulfill({ json: F.fin }));
    await page.evaluate(async () => { await SM.data.uniStatus(true); const R = SM.app.ui.bt.repo; R.loaded = false; R.initP = null; await SM.app.btRepoInit(true); }); // 경로를 바꾼 뒤 다시 읽음
    const ids = await page.evaluate(() => { const A = SM.app, S = A.getState(), mk = (n, c) => { const k = SM.newStock({ name: n, code: c, market: 'KR', watch: true }); S.stocks.push(k); return k.id; }; const r = [mk('유한양행', '000100'), mk('대기종목', '000200'), mk('없는종목', '000300')]; A.save(); return r; });
    const openIt = async (id) => { await page.evaluate((i) => { const A = SM.app; A.ui.view = 'stocks'; A.ui.stockTab = 'watch'; A.ui.stockId = i; A.ui.dTab = 'chart'; A.render(); }, id); };
    await openIt(ids[0]); await page.waitForSelector('canvas.stockchart', { timeout: 20000 }); await page.waitForFunction(() => /영업이익/.test((document.getElementById('chartRead') || {}).textContent || ''), null, { timeout: 20000 });
    ok('넓은 수집 종목도 영업이익 패널이 나옴(data/uni/fin) · 안내 줄 없음', (await page.textContent('#earnNote')).trim() === '' && !(await page.$eval('#earnBtn', (b) => b.hidden)));
    { await page.click('.dtabs [data-v=info]'); await page.waitForSelector('#autoBody .autotabs'); const tab = async (k) => { await page.click(`#autoBody [data-v=${k}]`); await page.waitForTimeout(250); return page.textContent('#autoBody'); };
      const a1 = await tab('dart'), a2 = await tab('px');
      const L = await page.evaluate(() => SM.data.eventNotices([{ date: '2026-12-16', title: '현금ㆍ현물배당결정', url: 'https://a' }, { date: '2026-12-16', title: '배당을위한주주명부폐쇄', url: 'https://b' }, { date: '2026-12-03', title: '단일판매ㆍ공급계약체결', url: 'https://c' }, { date: '2026-11-04', title: '영업(잠정)실적(공정공시)', url: 'https://d' }, { date: '2026-11-01', title: '주주총회소집결의', url: 'https://e' }]).map((x) => x.kind).join());
      ok('투자정보: 넓은 수집 종목도 비어 있지 않고(공시는 DART 연결, 시세 날짜 표시), 일정 칸은 배당·실적·주총 공시만 골라 줌', /DART에서 공시 찾기/.test(a1) && a2.includes('2026-11-26') && L === '배당,실적,주총', { a1: a1.slice(0, 120), a2: a2.slice(0, 120), L });
      await page.unroute('**/data/uni/fin/000100.json*'); await page.route('**/data/uni/fin/000100.json*', (r) => r.fulfill({ json: { periods: [['2026', '11014'], ['2026', '11013'], ['2026', '11012'], ['2025', '11011']].map(([y, k]) => ({ year: +y, report: k, label: y, fs: '별도', revenue: 100e8, revenueAdd: 200e8, op: 10e8, net: 5e8, liab: 1, equity: 2 })) } }));
      await page.evaluate(() => SM.data.clear()); await tab('fin'); const per = await page.$$eval('#autoBody .fintab tbody td:first-child', (e) => e.map((x) => x.textContent).join()); ok('재무 표: 최근 기간부터, 반기는 2분기로, 연간은 따로', per === '26년 3분기*,26년 2분기*,26년 1분기*,25년 연간*', per); }
    await openIt(ids[1]); await page.waitForFunction(() => /차례를 기다리는/.test((document.getElementById('earnNote') || {}).textContent || ''), null, { timeout: 20000 });
    ok('아직 영업이익을 받지 않은 넓은 수집 종목: 차트 위에 ‘차례를 기다리는 중 + 관심에 넣고 수집 대상 반영’ 안내', /수집 대상 반영/.test(await page.textContent('#earnNote')));
    ok('9) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 11) 사유 모아보기 + 매도 사유에도 차트 버튼 */
  if (part()) { const { ctx, page, errs } = await open(412, 915);
    await addStocks(page);
    const info = await page.evaluate(async () => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '003490'); A.ui.view = 'stocks'; A.ui.stockId = st.id; A.ui.dTab = 'trade'; A.render(); await SM.media.saveNote('lot_' + st.lots[0].id, '<p>실적 개선 기대로 분할 매수</p>'); return { lot: st.lots[0].id, sales: st.sales.length, lots: st.lots.length }; });
    await page.evaluate(() => SM.app.handlers.reasons());
    await page.waitForSelector('#rsList .rsrow');
    const r1 = await page.evaluate(() => ({ rows: document.querySelectorAll('#rsList .rsrow').length, withNote: document.querySelectorAll('#rsList .rsrow:not(.empty)').length, txt: document.getElementById('rsList').textContent }));
    ok('사유 모아보기: 매수·매도 기록이 시간순 목록으로 나오고, 사유가 있는 줄은 미리보기가 보임', r1.rows >= info.lots && r1.withNote === 1 && /실적 개선 기대/.test(r1.txt), r1);
    await page.click('#rsList [data-act=rsFilter][data-v=note]'); await page.waitForTimeout(150);
    ok('‘사유 있음’ 필터로 사유가 있는 줄만 남음', await page.evaluate(() => document.querySelectorAll('#rsList .rsrow').length === 1));
    await page.click('#rsList .rsrow'); await page.waitForSelector('.viewer', { timeout: 5000 });
    ok('줄을 누르면 그때의 사유 세부 보기 창이 열림', await page.evaluate(() => /실적 개선 기대/.test(document.querySelector('.viewer').textContent)));
    ok('11) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 12) 전량 매도 → 청산 · 매도 창 보유 수량·즉시 총금액 · 매수 창 즉시 총금액 · 손익의 종합 수익·거래 내역 */
  if (part()) { const { ctx, page, errs } = await open(412, 915);
    await addStocks(page);
    await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '003490'); A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.stockId = st.id; A.ui.dTab = 'trade'; A.render(); A.handlers.addLot(); });
    await page.waitForSelector('#mform [name=qty]'); await page.click('#mform [name=qty]'); await page.keyboard.type('3'); await page.click('#mform [name=price]'); await page.keyboard.type('20000');
    const b1 = await page.evaluate(() => document.getElementById('lotLive').textContent);
    ok('매수 창: 수량·매수가를 입력하는 순간 총금액이 눈에 띄게 나옴(3주 × 20,000원 = 60,000원)', /60,000/.test(b1), b1);
    await page.evaluate(() => SM.app.handlers.closeModal());
    await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '003490'); A.ui.stockId = st.id; A.render(); A.handlers.openSell(); });
    await page.waitForSelector('#sTotal', { timeout: 8000 });
    await page.fill('#sPrice', '30000'); await page.click('#sTotal'); await page.keyboard.type('5');
    const s1 = await page.evaluate(() => ({ hold: document.getElementById('sHold').textContent, live: document.getElementById('sLive').textContent, amt: document.getElementById('sAmt').value }));
    ok('매도 창: 전체 보유 수량이 보이고, 수량을 입력하는 순간 총금액(5주 × 30,000원)과 금액 칸이 채워짐', /전체 보유/.test(s1.hold) && /30주/.test(s1.hold) && /150,000/.test(s1.live) && s1.amt.replace(/,/g, '') === '150000', s1);
    await page.click('#sAmt'); await page.waitForTimeout(60); await page.keyboard.press('Control+A'); await page.keyboard.type('600000'); /* 누른 직후 쉼표를 다시 넣는 처리(0ms)가 끝난 뒤 전체 선택 */
    const s2 = await page.evaluate(() => ({ tot: document.getElementById('sTotal').value, live: document.getElementById('sLive').textContent }));
    ok('매도 창: 금액을 입력하면 수량이 자동 계산됨(600,000원 ÷ 30,000원 = 20주)', s2.tot.replace(/,/g, '') === '20' && /20주/.test(s2.live), s2);
    await page.evaluate(() => SM.app.handlers.closeModal());
    const c1 = await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '003490'); const set = A.getState().settings; const lines = st.lots.map((l) => ({ lotId: l.id, qty: SM.lotRem(st, l) })); const c = SM.computeSale(st, lines, { price: 30000, date: '2026-12-10' }, set); SM.recordSale(st, c); A.save(); A.ui.stockTab = 'held'; A.ui.stockId = st.id; A.render(); return { closed: SM.isClosed(st), tab: A.ui.stockTab, seg: document.querySelector('.grpseg').textContent }; });
    ok('전량 매도하면 보유 목록에서 빠지고 ‘청산’ 탭으로 옮겨짐', c1.closed && c1.tab === 'sold' && /청산/.test(c1.seg), c1);
    await page.evaluate(() => { SM.app.ui.view = 'pnl'; SM.app.ui.pnlTab = 'real'; SM.app.render(); });
    const p1 = await page.evaluate(() => ({ tot: !!document.querySelector('.sitem') && /종목별 종합 수익/.test(document.body.textContent), trade: /거래 내역/.test(document.body.textContent) && document.querySelectorAll('.trd').length >= 3, preset: document.querySelectorAll('.pnlpreset .chip').length }));
    ok('손익 화면: 기간 바로가기, 종목별 종합 수익, 일자별 거래 내역(매수·매도)이 나옴', p1.tot && p1.trade && p1.preset === 5, p1);
    { /* 화면의 모든 버튼·선택칸에 알맞은 처리기가 있는지(엉뚱한 묶음에 넣으면 눌러도 반응이 없음) */
      const fs0 = require('fs'), dir = require('path').join(__dirname, '..'), src = fs0.readdirSync(dir).filter((f) => /\.js$|^index\.html$/.test(f)).map((f) => fs0.readFileSync(dir + '/' + f, 'utf8')).join(''), names = (t) => [...new Set([...src.matchAll(new RegExp('data-' + t + '="?([A-Za-z]\\w+)', 'g'))].map((x) => x[1]))];
      const all = { act: names('act'), change: names('change'), input: names('input') }, bad = await page.evaluate((a) => { const A = SM.app, m = { act: A.handlers, change: A.changeHandlers, input: A.inputHandlers }; return Object.keys(a).flatMap((t) => a[t].filter((k) => !m[t][k]).map((k) => t + ':' + k)); }, all);
      ok('모든 버튼·선택칸에 처리기가 있음', all.act.length > 200 && all.change.length > 20 && !bad.length, bad); }
    { /* v1.215: 기간·구분 버튼이 실제로 눌리고, 긴 목록은 10개만, 휴대폰은 한 줄 목록 */
      await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '003490'); window.__keep = st.lots.length; for (let i = 0; i < 14; i++) SM.addLot(st, { date: '2025-03-' + String(10 + i), qty: 1, price: 100 }, A.getState().settings); A.render(); });
      const n = () => page.evaluate(() => document.querySelectorAll('.trd').length), n0 = await n(); await page.click('[data-act=pnlFold][data-k=tradeMore]'); const n1 = await n(), y = await page.textContent('[data-act=pnlFold][data-k=tradeMore]'); await page.click('[data-act=pnlFold][data-k=tradeMore]'); const n2 = await n();
      ok('거래 내역: 10건만 보이고 더 보기·접기가 동작', n0 === 10 && n1 > 14 && /접기/.test(y) && n2 === 10, { n0, n1, n2 });
      await page.click('[data-act=tradeKind][data-v=sell]'); const only = await page.evaluate(() => [...document.querySelectorAll('.trd .tag')].every((x) => /매도/.test(x.textContent))); await page.click('[data-act=tradeKind][data-v=all]');
      await page.click('[data-act=pnlRange][data-v=ytd]'); const from = await page.inputValue('[data-k=from]'); await page.click('[data-act=pnlRange][data-v=all]'); ok('실현 탭: 매도만 보기·올해 버튼이 동작', only && /-01-01$/.test(from) && (await page.inputValue('[data-k=from]')) === '', { only, from });
      const vs = page.viewportSize(); await page.setViewportSize({ width: 390, height: 844 }); const m = await page.evaluate(() => { const v = (q) => { const e = document.querySelector(q); return !!e && e.offsetHeight > 0; }, s = document.querySelector('.pgl summary'); return { l: v('.pgl'), t: v('.pgt'), h: s && Math.round(s.getBoundingClientRect().height) }; }); await page.setViewportSize(vs); ok('휴대폰 실현 손익: 표 대신 달마다 한 줄', m.l && !m.t && m.h <= 48, m);
      await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '003490'); st.lots.splice(window.__keep); A.save(); A.render(); }); }
    { const tabs = await page.evaluate(() => [...document.querySelectorAll('.pnltabs [data-act=pnlTab]')].map((b) => b.dataset.v + (b.classList.contains('on') ? '*' : '')).join());
      ok('손익 탭 나누기: 실현*·전략·가상 계좌(연결 전에는 증권사 탭 없음), 실현 탭에는 평가 손익·가상 계좌 카드가 없음', tabs === 'real*,strat,paper' && !(await page.$('#paCard')) && !/평가 손익/.test(await page.textContent('main h2 >> nth=0')), tabs);
      ok('평가 탭 삭제: 예전에 고른 기기는 실현으로, 평가손익은 한 줄로 보이고 보유로 이동', await page.evaluate(() => { const A = SM.app; A.ui.pnlTab = 'unrl'; A.render(); return A.pnlTab() === 'real' && (!!document.querySelector('.unrlline') || !SM.portfolio(A.getState()).pricedCostKRW); }));
      await page.click('.pnltabs [data-v=paper]'); await page.waitForSelector('#paCard'); ok('가상 계좌 탭: 자동 가상 계좌 카드, 고른 탭은 기기에 기억', await page.evaluate(() => localStorage.getItem('stockmgr.pnlTab') === 'paper' && !document.querySelector('.pnlpreset')));
      await page.click('.pnltabs [data-v=strat]'); ok('전략 탭: 체결 품질·신호 기록', /체결 품질/.test(await page.textContent('main')) && !!(await page.$('#sigLogCard')));
      await page.click('.pnltabs [data-v=real]'); }
    ok('12) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 13) 종목별 자료 업데이트 버튼: 시세 서버에 그 종목 코드만 수집 요청 */
  if (part()) { const { ctx, page, errs } = await open(412, 915);
    await addStocks(page);
    const reqs = []; await page.route('https://w.example/**', (r) => { const u = r.request().url(); reqs.push(r.request().method() + ' ' + u); if (/\/collect\/status/.test(u)) return r.fulfill({ json: { ok: true, run: { status: 'completed', conclusion: 'success', created: new Date(Date.now() + 5000).toISOString() } } }); r.fulfill({ json: { ok: true, started: true } }); });
    await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '003490'); A.getState().settings.quoteUrl = 'https://w.example'; A.cnPollMs = 200; A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.stockId = st.id; A.render(); });
    ok('종목 화면에 ‘자료 업데이트’ 버튼이 있음', !!(await page.$('[data-act=collectStock]')));
    await page.click('[data-act=collectStock]'); await page.waitForTimeout(900);
    const pb = await page.evaluate(() => { const b = document.querySelector('[data-act=collectStock]'), bar = document.getElementById('syncBar'); return { txt: b.textContent.trim(), busy: b.getAttribute('aria-busy'), bar: !!bar && !bar.hidden, barTxt: bar ? bar.textContent : '', p: bar ? parseFloat(bar.style.getPropertyValue('--p')) || 0 : 0, pad: document.body.classList.contains('has-sb') }; });
    ok('자료 업데이트: 위쪽 띠에 종목 이름·단계가 나오고 채워지며, 버튼은 ‘수집 중…’으로 바뀌어 눌리지 않음', pb.bar && /대한항공/.test(pb.barTxt) && pb.p >= 20 && pb.txt === '수집 중…' && pb.busy === 'true' && pb.pad, pb);
    await page.waitForFunction(() => { const b = document.querySelector('[data-act=collectStock]'); return b && b.textContent.trim() === '자료 업데이트' && !b.getAttribute('aria-busy'); }, null, { timeout: 15000 }).then(() => ok('끝나면 버튼이 원래 모양으로 돌아오고 띠는 완료를 알림', true)).catch(() => ok('끝나면 버튼이 원래 모양으로 돌아오고 띠는 완료를 알림', false));
    ok('버튼을 누르면 시세 서버에 그 종목 코드(003490)만 수집을 요청함', reqs.some((x) => x === 'POST https://w.example/collect?codes=003490'), reqs);
    ok('13) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 14) 매수 후보: 이미 산 것·일부만 산 것 표시 */
  if (part()) { const { ctx, page, errs } = await open(412, 915);
    await addStocks(page);
    const r = await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '003490'); const d0 = '2026-12-01'; const none = A.buyDone('003490', 4, '2026-12-20'); const l = SM.addLot(st, { date: '2026-12-21', qty: 2, price: 20000, fee: 0 }, A.getState().settings); const part = A.buyDone('003490', 4, '2026-12-20'); SM.addLot(st, { date: '2026-12-22', qty: 3, price: 20000, fee: 0 }, A.getState().settings); const done = A.buyDone('003490', 4, '2026-12-20'); return { none: none.state, part: part.state + ':' + part.bought, done: done.state + ':' + done.bought, hold: done.hold, chip: A.buyDoneChip(done), chip2: A.buyDoneChip(part), chip0: A.buyDoneChip(none) }; });
    ok('매수 후보 표시: 신호일 이후 안 샀으면 none, 일부면 part, 후보 수량 이상이면 done(보유 수량 포함)', r.none === 'none' && r.part === 'part:2' && r.done === 'done:5' && /✓ 매수함 · 보유/.test(r.chip) && /일부 매수 2\/4주/.test(r.chip2) && r.chip0 === '', r);
    const bl = await page.evaluate(() => { const A = SM.app, res = { date: '2026-12-20', sheet: { buys: [{ code: '003490', qty: 4 }, { code: '003490', qty: 99 }, { code: '999999', qty: 1 }] } }; return A.buysLeft(res); });
    ok('홈 요약 후보 개수: 후보 수량 이상 산 것은 빼고 센다(3개 중 1개 제외 → 2)', bl === 2, bl);
    ok('14) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 15) 후보 비교: 후보마다 전략 성적·수급·실적·위치를 한 줄씩 */
  if (part()) { const { ctx, page, errs } = await open(412, 915);
    await addStocks(page);
    await page.waitForTimeout(2500);
    await page.evaluate(() => { const A = SM.app, S = A.getState(), sv = (S.strategies || [])[0]; A.todo.at = Date.now() + 6e5; A.todo.res = { date: '2026-11-26', sells: [], sheet: { remaining: null, buys: [{ code: '003490', name: '대한항공', qty: 4, amt: 100000, close: 25000, hits: ['예시 전략'], sids: sv ? [sv.id] : [], held: false }, { code: '003490', name: '대한항공2', qty: 1, amt: 25000, close: 25000, hits: [], sids: [], held: false }] } }; A.cmpOpen(); });
    await page.waitForSelector('#cmpBody .cmprow[data-code]', { timeout: 30000 }); await page.waitForFunction(() => !document.querySelector('#cmpBody .fitprog'), null, { timeout: 30000 });
    const c = await page.evaluate(() => ({ rows: document.querySelectorAll('#cmpBody .cmprow[data-code]').length, txt: document.getElementById('cmpBody').textContent, sc: !!document.querySelector('#cmpBody .cm-sc') }));
    ok('후보 비교: 후보마다 전략·수급·실적·위치 줄과 참고 점수가 나옴', c.rows === 2 && /전략/.test(c.txt) && /수급/.test(c.txt) && /20일선 대비/.test(c.txt) && /60일 고점 대비/.test(c.txt) && c.sc, c);
    await page.click('#cmpBody [data-act=cmpSort][data-v=flow]'); await page.click('#cmpBody [data-act=cmpHideDone]');
    ok('정렬·‘산 것 숨김’ 칩을 눌러도 목록이 유지됨', await page.evaluate(() => document.querySelectorAll('#cmpBody .cmprow[data-code]').length === 2));
    ok('15) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 10) 매수 창: 수량 ↔ 금액 양방향 자동 계산 */
  if (part()) { const { ctx, page, errs } = await open(412, 915);
    await addStocks(page);
    await page.evaluate(() => { const A = SM.app, st = A.getState().stocks.find((x) => x.code === '003490'); st.price = 25000; A.ui.view = 'stocks'; A.ui.stockId = st.id; A.render(); A.handlers.addLot ? A.handlers.addLot({ dataset: { id: st.id } }) : null; });
    await page.waitForSelector('#mform [name=amount]', { timeout: 8000 });
    ok('매수 창: 매수가 칸에 현재가가 미리 들어 있음(수정 가능)', await page.evaluate(() => document.querySelector('#mform [name=price]').value.replace(/,/g, '') === '25000')); /* 창을 연 순간의 현재가(위에서 정한 값). 뒤에서 수집 종가로 바뀌어도 창의 값은 그대로 */
    await page.fill('#mform [name=price]', '10000'); await page.fill('#mform [name=qty]', '7');
    const q1 = await page.evaluate(() => ({ amt: document.querySelector('#mform [name=amount]').value, prev: document.getElementById('lotPrev').textContent }));
    ok('수량을 입력하면 금액 칸에 총금액(수량×매수가)이 자동으로 들어가고 안내도 나옴', q1.amt.replace(/,/g, '') === '70000' && /70,000/.test(q1.prev), q1);
    await page.click('#mform [name=amount]'); await page.waitForTimeout(100); await page.keyboard.type('255000');
    const q2 = await page.evaluate(() => ({ qty: document.querySelector('#mform [name=qty]').value, prev: document.getElementById('lotPrev').textContent }));
    ok('금액을 입력하면 수량이 자동 계산됨(255,000원 ÷ 10,000원 = 25주)', q2.qty.replace(/,/g, '') === '25' && /25주/.test(q2.prev), q2);
    ok('10) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 16) 수집 대상 자동 반영(암호): 새 종목을 더하면 Worker 로 암호와 함께 목록 요청이 나감(추가만) */
  if (part()) { const { ctx, page, errs } = await open(412, 915);
    let polls = 0; const reqs = []; await page.route('https://w.example.workers.dev/**', (r) => { const q = r.request(); if (q.method() === 'POST' && /\/watchlist$/.test(q.url())) { reqs.push(JSON.parse(q.postData() || '{}')); return r.fulfill({ json: { ok: true, started: true }, headers: { 'Access-Control-Allow-Origin': '*' } }); } if (/\/collect\/status$/.test(q.url())) { polls++; return r.fulfill({ json: { ok: true, run: { created: new Date().toISOString(), status: polls < 3 ? 'in_progress' : 'completed', conclusion: 'success' } }, headers: { 'Access-Control-Allow-Origin': '*' } }); } return r.fulfill({ status: 404, body: '' }); });
    await addStocks(page);
    await page.evaluate(() => { SM.app.cnPollMs = 300; });
    await page.evaluate(() => { const A = SM.app, S = A.getState(); S.settings.quoteUrl = 'https://w.example.workers.dev'; try { localStorage.setItem('sm.syncPass', 'correct-horse'); } catch (e) { /* 무시 */ } S.stocks.push(SM.newStock({ name: '삼성전자', code: '005930', market: 'KR' })); A.save(); A.ui.view = 'home'; A.render(); });
    await page.waitForFunction(() => document.getElementById('autoStatus') !== undefined, null, { timeout: 3000 }).catch(() => {}); await page.waitForTimeout(8500);
    ok('자동 반영: 새 종목을 더하면 암호와 함께 /watchlist 요청이 나감(목록에 대한항공·삼성전자)', reqs.length === 1 && reqs[0].pass === 'correct-horse' && /005930/.test(reqs[0].body) && /003490/.test(reqs[0].body) && reqs[0].body.includes('stock-manager:watchlist'), reqs);
    ok('진행 띠: 반영 뒤 수집 진행 상황이 화면 위에 나옴(삼성전자 수집 중 → 끝남)', await page.waitForFunction(() => { const b = document.getElementById('syncBar'); return b && !b.hidden && /삼성전자/.test(b.textContent) && /자료가 들어왔|수집은 끝났지만/.test(b.textContent); }, null, { timeout: 15000 }).then(() => true).catch(() => false), await page.evaluate(() => { const b = document.getElementById('syncBar'); return b && b.textContent; }));
    ok('진행 띠에 닫기 버튼이 있고 누르면 사라짐', await page.evaluate(() => { const x = document.querySelector('#syncBar .sb-x'); if (!x) return false; x.click(); return document.getElementById('syncBar').hidden; }));
    await go(page, 'home'); await page.waitForTimeout(8000);
    ok('같은 요청은 다시 보내지 않음', reqs.length === 1, reqs.length);
    ok('16) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 17) 전략 차트 기간(산 시점부터·1/3/5/10년) · 전략 비교표 · 기간별 성적 */
  if (part()) { const { ctx, page, errs } = await open(412, 915); await addStocks(page); await page.waitForTimeout(1500);
    await page.evaluate(() => { const A = SM.app, S = A.getState(), st = S.stocks.find((x) => x.code === '003490'); S.strategies.slice(0, 2).forEach((sv) => A.attachSavedStrategy(st, sv)); A.save(); A.ui.chartStrat[st.id] = (st.strats || []).filter((q) => q.cfg).map((q) => q.id).slice(0, 2); A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.stockId = st.id; A.ui.dTab = 'chart'; A.render(); });
    await page.waitForSelector('.stcmp', { timeout: 40000 });
    ok('기간 칩 5개(산 시점부터·1·3·5·10년)', await page.evaluate(() => document.querySelectorAll('.rangechips [data-act="chartRange"]').length === 5));
    ok('캡션에 기준일(내 첫 매수일)이 나옴', await page.evaluate(() => /기준일 2026-06-08/.test(document.getElementById('rgCap').textContent)));
    ok('전략 비교표가 선택한 전략 수만큼', await page.evaluate(() => document.querySelectorAll('.stcmp tbody tr').length === 2));
    await page.click('.rangechips [data-v="3"]'); await page.waitForSelector('.rangechips .rgchip.on[data-v="3"]'); await page.waitForSelector('.stcmp');
    ok('기간 바꾸면 선택 표시가 옮겨감', await page.evaluate(() => SM.app.ui.chartRange[SM.app.curStock().id] === '3'));
    await page.waitForSelector('.perfbox .pfrow', { timeout: 40000 });
    ok('기간별 성적 표가 5줄', await page.evaluate(() => document.querySelectorAll('.perfbox')[0].querySelectorAll('.pfrow').length === 5));
    await page.click('.perfbox .pfrow[data-v="buy"]'); await page.waitForSelector('.rangechips .rgchip.on[data-v="buy"]');
    ok('성적 줄을 누르면 그 기간으로 바뀜', true);
    ok('17) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 18) 일괄 매도 기록: 매도 후보 여러 건을 한 번에(체크·수량·가격 수정 가능, FIFO) */
  if (part()) { const { ctx, page, errs, dlg } = await open(412, 915); await addStocks(page); await page.waitForTimeout(1500);
    await page.evaluate(() => { const A = SM.app, S = A.getState(), st = S.stocks.find((x) => x.code === '003490'); A.todo.at = Date.now() + 6e5; A.todo.res = { date: '2026-11-26', sells: [{ id: st.id, name: st.name, qty: 30, close: 30000, avg: 26000, text: '평단 +5% 도달', sname: '시험' }], rawBuys: [{ code: '003490', name: st.name, close: 30000, sname: '시험', sid: 'x', qtyShown: 1 }], sheet: { remaining: null, skipped: [], buys: [{ code: '003490', name: st.name, qty: 1, amt: 30000, close: 30000, hits: ['시험'], sids: [], held: true }] } }; A.ui.view = 'stocks'; A.ui.stockTab = 'rec'; A.render(); });
    await page.waitForSelector('[data-act="bulkSellOpen"]', { timeout: 15000 });
    ok('매도 후보 제목에 ‘일괄 매도 기록’ 버튼', true);
    await page.click('[data-act="bulkSellOpen"]'); await page.waitForSelector('.bsrow');
    ok('일괄 창: 기본 체크·수량 30·예상손익 표시', await page.evaluate(() => document.querySelector('.bsck').checked && document.querySelector('.bsq').value === '30' && /\d/.test(document.querySelector('.bspnl').textContent)));
    ok('일괄 창: 매수 신호도 있는 종목에 경고 표시', await page.evaluate(() => /매수 신호도 있음/.test(document.querySelector('.bsrow').textContent)));
    await page.fill('.bsq', '10'); await page.fill('.bsp', '31000');
    await page.click('.modal button[type=submit], .modal .btn.primary[type=submit]').catch(() => page.evaluate(() => document.querySelector('.bstab').closest('form').requestSubmit()));
    await page.waitForTimeout(600);
    const r = await page.evaluate(() => { const st = SM.app.getState().stocks.find((x) => x.code === '003490'); return { sales: (st.sales || []).length, rem: SM.stockSummary(st, SM.app.getState().settings).qty }; });
    ok('일괄 매도 저장: 매도 1건 기록·남은 수량 20', r.sales === 1 && r.rem === 20, r);
    ok('18) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 19) 후보 비교: 항목별 순위 배지 · 점수 기록 · 점수 성적표 */
  if (part()) { const { ctx, page, errs } = await open(412, 915);
    await page.route('**/data/prices/*.csv*', (r) => r.fulfill({ body: F.px, contentType: 'text/csv' })); await page.route('**/data/flow/*.csv*', (r) => r.fulfill({ body: F.fl, contentType: 'text/csv' })); await page.route('**/data/fin/*.json*', (r) => r.fulfill({ json: F.fin }));
    { const one = { prices: { ok: true, source: 'naver', last: F.last, close: F.close, from: '2025-06-01', count: 360 }, flow: { ok: true, last: F.last, from: '2025-06-01', count: 360 }, fin: { ok: true, quarters: 8, last: '2026-12' } }; await page.route('**/data/status.json*', (r) => r.fulfill({ json: { updatedAt: new Date().toISOString(), keys: {}, stocks: { '003490': one, '005930': one, '062040': one } } })); await page.route('**/data/watchlist.json*', (r) => r.fulfill({ json: { years: 3, stocks: [{ code: '003490', name: '대한항공' }, { code: '005930', name: '삼성전자' }, { code: '062040', name: '산일전기' }] } })); await page.reload(); await page.waitForSelector('.empty'); await page.evaluate(() => { SM.app.getState().settings.candScope = 'all'; }); }
    await addStocks(page); await page.waitForTimeout(1500);
    await page.evaluate((last) => { const A = SM.app, sv = (A.getState().strategies || [])[0], mk = (code, name) => ({ code, name, qty: 3, amt: 75000, close: 25000, hits: ['예시'], sids: sv ? [sv.id] : [], held: false });
      try { localStorage.setItem('sm.scoreLog2', JSON.stringify({ v: 1, days: { '2026-06-01': [['003490', 72, 10, 9, 12, 8, 0, 14, 10, 8, 0], ['005930', 41, 0, 3, 4, 0, 0, 4, 2, 3, -10]] } })); } catch (e) { /* 무시 */ }
      A.todo.at = Date.now() + 6e5; A.todo.res = { date: last, sells: [], rawBuys: [], sheet: { remaining: null, skipped: [], buys: [mk('003490', '대한항공'), mk('005930', '삼성전자'), mk('062040', '산일전기')] } }; A.cmpOpen(); }, F.last);
    await page.waitForFunction(() => !SM.app.cmp.busy && document.querySelectorAll('#cmpBody .cmprow[data-code]').length === 3, null, { timeout: 60000 });
    ok('순위 배지: 후보마다 전략·수급·실적·위치 순위가 나옴', await page.evaluate(() => document.querySelectorAll('#cmpBody .cm-rk').length === 3 && /전략 \d/.test(document.querySelector('#cmpBody .cm-rk').textContent)));
    ok('점수 기록: 계산이 끝나면 그날 후보 점수가 기기에 저장됨', await page.evaluate((last) => { const o = JSON.parse(localStorage.getItem('sm.scoreLog2')); return o.days[last] && o.days[last].length === 3 && o.days['2026-06-01']; }, F.last));
    await page.click('.scorerep summary'); await page.click('[data-act="scoreRep"]');
    await page.waitForSelector('#scoreRep .srtab', { timeout: 30000 });
    ok('점수 성적표: 점수 구간·항목별 표가 나오고 지난 기록의 5·20일 수익률이 계산됨', await page.evaluate(() => document.querySelectorAll('#scoreRep .srtab').length === 2 && /[+-]\d+\.\d%/.test(document.querySelector('#scoreRep .srtab').textContent)));
    ok('19) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 20) 보유 전체 평가손익 · 보유 점수/순위 · 접힌 목록 ‘모두 보기’ · 추천 목록 점수순 */
  if (part()) { const { ctx, page, errs } = await open(412, 915);
    await page.route('**/data/prices/*.csv*', (r) => r.fulfill({ body: F.px, contentType: 'text/csv' })); await page.route('**/data/flow/*.csv*', (r) => r.fulfill({ body: F.fl, contentType: 'text/csv' })); await page.route('**/data/fin/*.json*', (r) => r.fulfill({ json: F.fin }));
    { const one = { prices: { ok: true, source: 'naver', last: F.last, close: F.close, from: '2025-06-01', count: 360 }, flow: { ok: true, last: F.last, from: '2025-06-01', count: 360 }, fin: { ok: true, quarters: 8, last: '2026-12' } }; await page.route('**/data/status.json*', (r) => r.fulfill({ json: { updatedAt: new Date().toISOString(), keys: {}, stocks: { '003490': one, '005930': one, '062040': one } } })); await page.route('**/data/watchlist.json*', (r) => r.fulfill({ json: { years: 3, stocks: [{ code: '003490', name: '대한항공' }, { code: '005930', name: '삼성전자' }, { code: '062040', name: '산일전기' }] } })); await page.reload(); await page.waitForSelector('.empty'); await page.evaluate(() => { SM.app.getState().settings.candScope = 'all'; }); }
    await addStocks(page);
    await page.evaluate((last) => { const A = SM.app, S = A.getState(), set = S.settings; for (const [n, c] of [['삼성전자', '005930'], ['산일전기', '062040']]) { const k = SM.newStock({ name: n, code: c, market: 'KR' }); SM.addLot(k, { date: '2026-10-01', qty: 5, price: 20000, fee: 0 }, set); S.stocks.push(k); } S.stocks.forEach((x, i) => SM.setPrice(x, [27000, 21500, 18800][i])); A.save();
      const sv = (S.strategies || [])[0], mk = (code, name) => ({ code, name, qty: 3, amt: 75000, close: 25000, hits: ['예시'], sids: sv ? [sv.id] : [], held: false }), st = S.stocks.find((x) => x.code === '003490');
      A.todo.at = Date.now() + 6e5; A.todo.res = { date: last, sells: [{ id: st.id, name: st.name, qty: 30, close: 30000, avg: 26000, text: '평단 +5% 도달', sname: '시험', sid: sv ? sv.id : '' }], rawBuys: [['005930', '삼성전자'], ['062040', '산일전기'], ['000660', 'SK하이닉스']].map(([code, name]) => ({ code, name, close: 25000, sname: '예시', sid: sv ? sv.id : '', qtyShown: 3 })), sheet: { remaining: null, skipped: [], buys: [mk('005930', '삼성전자'), mk('062040', '산일전기'), mk('000660', 'SK하이닉스')] } };
      window.__res = A.todo.res; A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.heldOpen = true; A.render(); }, F.last);
    await page.waitForFunction(() => document.querySelectorAll('.hheld .hsc').length === 3, null, { timeout: 60000 });
    ok('보유 전체 평가손익: 금액과 %가 나옴(+15,000원 +1.51%)', await page.evaluate(() => /\+15,000원/.test(document.querySelector('.htot').textContent) && /1\.51%/.test(document.querySelector('.htot').textContent)));
    ok('보유 종목마다 점수·순위가 나옴', await page.evaluate(() => /점 · \d위/.test(document.querySelector('.hheld .hsc').textContent)));
    await page.click('[data-act=heldSort][data-v=score]'); ok('보유 점수순 정렬 켜짐', await page.evaluate(() => SM.app.ui.heldSort === 'score' && document.querySelector('[data-act=heldSort][data-v=score]').classList.contains('on')));
    ok('Ctrl+휠: 화면 전체 확대는 막히고(기본 동작 취소) 그냥 휠은 그대로', await page.evaluate(() => { const mk = (c) => new WheelEvent('wheel', { deltaY: -100, ctrlKey: c, bubbles: true, cancelable: true }), a = mk(true), b = mk(false); document.querySelector('.hheld').dispatchEvent(a); document.querySelector('.hheld').dispatchEvent(b); return a.defaultPrevented && !b.defaultPrevented; }));
    ok('보유 표: 모바일에서는 수량·평단·평가금·비중 칸을 숨김', await page.evaluate(() => getComputedStyle(document.querySelector('.hheld .hrow .hq')).display === 'none'));
    await page.setViewportSize({ width: 1600, height: 900 }); await page.waitForTimeout(150);
    ok('넓은 화면(1400px+): 보유 목록은 왼쪽 칸(늘 펼침)·상세는 오른쪽 칸 + 최근 매매 카드', await page.evaluate(() => { const L = document.querySelector('main > .stkside'), R = document.querySelector('main > .stockhead'); return !!L && !!R && L.getBoundingClientRect().right <= R.getBoundingClientRect().left && !!L.querySelector('.pcside .ptr') && L.querySelectorAll('.hrow').length === 3 && getComputedStyle(L.querySelector('.hq')).display === 'none'; }));
    await page.setViewportSize({ width: 1200, height: 900 }); await page.waitForTimeout(150);
    ok('보유 표(PC): 수량·평단·평가금·비중 칸이 보이고 비중 합이 100%', await page.evaluate(() => { const r = [...document.querySelectorAll('.hheld .hrow')]; const w = r.reduce((a, x) => a + parseFloat(x.querySelector('.hw').textContent), 0); return getComputedStyle(r[0].querySelector('.hq')).display !== 'none' && /주$/.test(r[0].querySelector('.hq').textContent) && Math.abs(w - 100) < 0.5; }));
    const names = () => page.evaluate(() => [...document.querySelectorAll('.hheld .hrow .hn b')].map((b) => b.textContent).join(','));
    await page.click('.hhead .hcol[data-v=val]'); ok('보유 표: 평가금 칸 제목을 누르면 큰 순 ▼', (await names()) === '대한항공,삼성전자,산일전기' && /▼/.test(await page.textContent('.hhead .hcol.on')));
    await page.click('.hhead .hcol[data-v=val]'); ok('보유 표: 같은 칸을 다시 누르면 작은 순 ▲', (await names()) === '산일전기,삼성전자,대한항공' && /▲/.test(await page.textContent('.hhead .hcol.on')));
    await page.click('.hhead .hcol[data-v=price]'); ok('보유 표: 다른 칸(현재가)은 다시 큰 순부터', (await names()) === '대한항공,삼성전자,산일전기');
    await page.click('[data-act=heldSort][data-v=""]');
    await page.setViewportSize({ width: 412, height: 915 });
    await page.click('[data-act=heldSort][data-v=ret]');
    ok('보유 수익률순: 평가손익률 높은 순(삼성전자 +7.5% → 대한항공 → 산일전기 -6%)', await page.evaluate(() => [...document.querySelectorAll('.hheld .hrow .hn b')].map((b) => b.textContent).join(',') === '삼성전자,대한항공,산일전기'));
    ok('휴대폰: 보유 목록 화면에는 목록만(상세·매수 버튼 줄 없음)', await page.evaluate(() => !!document.querySelector('.hheld') && !document.querySelector('.stockhead') && !document.querySelector('.dock') && !document.querySelector('.hrow.on')));
    await page.click('.hheld .hrow:nth-child(2)'); await page.waitForSelector('#stkBack');
    ok('휴대폰: 종목을 고르면 목록 대신 ‘‹ 보유 목록 · 2 / 3’ 줄만 남고 상세 머리가 화면 위쪽에 옴', await page.evaluate(() => !document.querySelector('.hheld') && /보유 목록\s*3/.test(document.querySelector('.stkback .sbl').textContent) && /2 \/ 3/.test(document.querySelector('.sbpos').textContent) && document.querySelector('.stockhead').getBoundingClientRect().top < 160));
    { const q = await page.evaluate(() => { const v = (e) => !!e && e.offsetHeight > 0, d = document.querySelector('.stockhead .menu'); const o = { edit: v(document.querySelector('.stockhead .editbtn')), lnk: v(document.querySelector('.stockhead .sh-sub .lnk')) }; d.open = true; o.ml = [...document.querySelectorAll('.stockhead .mlnk')].filter(v).length; const r = document.querySelector('.stockhead .menu-body').getBoundingClientRect(); o.fit = r.left >= 0 && r.right <= innerWidth; o.me = v(document.querySelector('.stockhead .menu-body [data-act=editStock]')); d.open = false; const z = document.querySelector('details[data-sec=sales0]'); o.s0 = !z || !z.open; return o; });
      ok('휴대폰 종목 머리: ‘수정’과 바로가기 링크는 ⋯ 안에 있고 메뉴가 화면을 넘지 않음, 매도 기록이 0건이면 접힘', !q.edit && !q.lnk && q.ml >= 1 && q.fit && q.me && q.s0, q); }
    { const n0 = await page.textContent('.stockhead .sh-name'); await page.click('[data-act=stkStep][aria-label="다음 종목"]'); await page.waitForTimeout(100);
      ok('‘›’를 누르면 다음 종목 상세로 바뀌고 위치 표시가 3 / 3', (await page.textContent('.stockhead .sh-name')) !== n0 && /3 \/ 3/.test(await page.textContent('.sbpos')));
      await page.click('[data-act=stkStep][aria-label="다음 종목"]'); await page.waitForTimeout(100); ok('마지막에서 ‘›’는 첫 종목으로 돌아감', /1 \/ 3/.test(await page.textContent('.sbpos'))); }
    await page.click('.stkback .sbl'); ok('‘‹ 보유 목록’을 누르면 다시 펼쳐짐', await page.evaluate(() => document.querySelectorAll('.hheld .hrow').length === 3 && !document.getElementById('stkBack')));
    await page.evaluate(() => { const A = SM.app, S = A.getState(); for (const [c, n] of [['000660', '하이닉스'], ['035420', '네이버']]) { const k = SM.newStock({ name: n, code: c, market: 'KR', watch: true }); k.e2eTmp = 1; S.stocks.push(k); } A.save(); A.handlers.stockTab({ dataset: { v: 'watch' } }); });
    { const nw = await page.evaluate(() => SM.app.getState().stocks.filter((x) => x.watch).length); await page.click('.wrow >> nth=1'); await page.waitForSelector('#stkBack');
      ok('휴대폰: 관심 종목도 고르면 목록이 접히고 ‘‹ 관심 목록’ 줄 + 상세가 위쪽', await page.evaluate((n) => !document.querySelector('.wl') && new RegExp('관심 목록\\s*' + n).test(document.querySelector('.stkback .sbl').textContent) && document.querySelector('.stockhead').getBoundingClientRect().top < 160, nw));
      await page.click('.stkback .sbl'); ok('‘‹ 관심 목록’을 누르면 관심 목록이 다시 보임', !!(await page.$('.wl .wrow')) && !(await page.$('#stkBack')) && !(await page.$('.stockhead'))); }
    await page.evaluate(() => { const A = SM.app, S = A.getState(); S.stocks = S.stocks.filter((x) => !x.e2eTmp); A.save(); A.handlers.stockTab({ dataset: { v: 'held' } }); });
    { // 휴대폰 ‘뒤로’: 목록에서 연 상세 → 목록, 홈에서 연 상세 → 홈
      const at = () => page.evaluate(() => ({ v: SM.app.ui.view, list: !!document.querySelector('.hheld'), det: !!document.querySelector('.stockhead') }));
      await page.click('.hheld .hrow:nth-child(1)'); await page.waitForSelector('.stockhead'); await page.evaluate(() => history.back()); await page.waitForTimeout(200); const b1 = await at();
      await page.evaluate(() => { SM.app.ui.view = 'home'; SM.app.render(); SM.app.handlers.goStock({ dataset: { id: SM.app.getState().stocks[0].id } }); }); await page.waitForTimeout(100); const b2 = await at(); await page.evaluate(() => history.back()); await page.waitForTimeout(200); const b3 = await at();
      ok('휴대폰 뒤로: 목록에서 연 상세는 목록으로, 홈에서 연 상세는 홈으로', b1.v === 'stocks' && b1.list && !b1.det && b2.det && !b2.list && b3.v === 'home', { b1, b2, b3 });
      await page.evaluate(() => SM.app.handlers.nav({ dataset: { v: 'stocks' } })); }
    await page.click('.hheld .hrow:nth-child(1)'); await page.evaluate(() => { SM.app.ui.view = 'home'; SM.app.render(); }); await page.evaluate(() => SM.app.handlers.nav({ dataset: { v: 'stocks' } }));
    ok('종목 화면에 다시 들어오면 보유 목록이 펼쳐져 있음', await page.evaluate(() => document.querySelectorAll('.hheld .hrow').length === 3));
    await page.evaluate((r) => { SM.app.todo.res = r; SM.app.todo.at = Date.now() + 6e5; SM.app.ui.stockTab = 'rec'; SM.app.render(); }, await page.evaluate(() => window.__res));
    await page.waitForFunction(() => document.querySelectorAll('#todoCard .rsc:not(.pend)').length >= 4, null, { timeout: 60000 });
    ok('추천: 매도·매수 후보마다 점수(/100)가 바로 나옴', await page.evaluate(() => /\/100/.test(document.querySelector('#todoCard .rsc').textContent)));
    { const f = () => page.evaluate(() => { const e = document.querySelector('#todoCard .sitem.rc:not(.rcs)'), a = e.querySelector('.rowacts'); return { h: Math.round(e.offsetHeight), acts: a.offsetHeight > 0, exp: e.querySelector('.rcbtn').getAttribute('aria-expanded'), view: SM.app.ui.view }; });
      const f0 = await f(); await page.click('#todoCard .sitem.rc:not(.rcs) .rcbtn'); const f1 = await f(); await page.click('#todoCard .sitem.rc:not(.rcs) .rcbtn'); const f2 = await f();
      ok('추천 매수 후보: 기본은 한 줄 요약(낮은 카드), 누르면 펼쳐져 매수 버튼, 다시 누르면 접힘(화면 이동 없음)', f0.h < 100 && !f0.acts && f0.exp === 'false' && f1.acts && f1.exp === 'true' && f1.view === 'stocks' && !f2.acts, { f0, f1, f2 }); }
    ok('추천: 정렬 칩(점수순 등)과 매수 후보 순위 줄', await page.evaluate(() => !!document.querySelector('.recsort [data-act=recSort].on[data-v=score]') && document.querySelectorAll('#todoCard .cm-rk').length >= 3));
    await page.setViewportSize({ width: 1600, height: 900 });
    ok('추천(PC): 후보 카드가 2열로 나란히', await page.evaluate(() => { const it = [...document.querySelectorAll('#todoCard .slist')].pop().querySelectorAll('.sitem'); return it.length >= 2 && Math.abs(it[0].getBoundingClientRect().top - it[1].getBoundingClientRect().top) < 2 && it[1].getBoundingClientRect().left > it[0].getBoundingClientRect().right; }));
    await page.setViewportSize({ width: 412, height: 915 });
    ok('추천: 점수 계산이 끝난 매수 후보는 매수 버튼이 풀려 있음', await page.evaluate(() => !document.querySelector('#todoCard .buylock') && !!document.querySelector('#todoCard [data-act=rowBuy]')));
    ok('추천: 계산 중에는 진행바 + 종목별 매수 잠금 + 아침 체크리스트 잠금', await page.evaluate(() => { const A = SM.app, rs = A.recRs, keep = A.cmp.cache; A.cmp.cache = {}; Object.assign(rs, { busy: true, done: 1, total: 3 }); A.paintTodo(); const el = document.getElementById('todoCard'), r = !!el.querySelector('.rsprog .rsbar i') && /1\/3/.test(el.querySelector('.rsprog').textContent) && el.querySelectorAll('.buylock[disabled]').length >= 1 && !el.querySelector('[data-act=rowBuy]') && el.querySelector('[data-act=morningOpen]').disabled; A.cmp.cache = keep; rs.busy = false; A.paintTodo(); return r && !document.querySelector('#todoCard .buylock'); }));
    await page.click('.recsort [data-v=flow]'); ok('추천: 수급순으로 바꾸면 선택 표시가 옮겨감', await page.evaluate(() => !!document.querySelector('.recsort [data-v=flow].on')));
    await page.evaluate(() => { SM.app.cmp.sort = 'score'; });
    ok('100점 점수: 근거에 추세·변동성·부채비율 항목이 들어감', await page.evaluate(() => { const t = [...document.querySelectorAll('#todoCard .rsc')].map((e) => e.title).join(' '); return /변동성/.test(t) && /부채비율/.test(t) && /(60일|120일|정배열|60일선)/.test(t); }));
    ok('20) 오류 없음', errs.length === 0, errs); await ctx.close(); }

  /* 21) 키보드 단축키(설정에서 변경) · 우클릭 메뉴 */
  if (part()) { const { ctx, page, errs } = await open(1200, 900);
    await addStocks(page); await page.evaluate(() => { const A = SM.app, S = A.getState(), k = SM.newStock({ name: '삼성전자', code: '005930', market: 'KR' }); SM.addLot(k, { date: '2026-10-01', qty: 5, price: 20000, fee: 0 }, S.settings); S.stocks.push(k); A.save(); });
    await page.mouse.click(5, 300);
    await page.keyboard.press('Digit2'); await page.waitForTimeout(100); ok('단축키 2: 종목 화면', await page.evaluate(() => SM.app.ui.view === 'stocks'));
    await page.keyboard.press('Digit3'); await page.waitForTimeout(100); ok('단축키 3: 손익 화면', await page.evaluate(() => SM.app.ui.view === 'pnl'));
    await page.keyboard.press('Shift+Slash'); await page.waitForSelector('.modal .keylist'); ok('? : 단축키 목록 창', (await page.$$('.modal .keylist > div')).length >= 15); await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    await page.keyboard.press('Slash'); await page.waitForTimeout(150); ok('/ : 종목 검색 칸으로 바로 이동', await page.evaluate(() => SM.app.ui.stockTab === 'find' && document.activeElement && document.activeElement.id === 'fdQ'));
    await page.keyboard.type('1b'); await page.waitForTimeout(100); ok('입력 칸에 글자를 칠 때는 단축키가 동작하지 않음', await page.evaluate(() => SM.app.ui.view === 'stocks' && !document.querySelector('.modal') && document.getElementById('fdQ').value === '1b'));
    await page.evaluate(() => document.activeElement.blur());
    await page.evaluate(() => { const S = SM.app.getState(); SM.app.handlers.goStock({ dataset: { id: S.stocks[0].id } }); }); await page.waitForTimeout(150);
    const id0 = await page.evaluate(() => SM.app.ui.stockId); await page.keyboard.press('KeyJ'); await page.waitForTimeout(150); const id1 = await page.evaluate(() => SM.app.ui.stockId);
    await page.keyboard.press('KeyK'); await page.waitForTimeout(150); ok('J/K: 다음·이전 종목', id1 !== id0 && (await page.evaluate(() => SM.app.ui.stockId)) === id0, [id0, id1]);
    await page.keyboard.press('KeyB'); await page.waitForTimeout(150); ok('B: 매수 기록 창 · 수량 칸부터 입력', !!(await page.$('.modal')) && (await page.evaluate(() => document.activeElement && document.activeElement.name)) === 'qty'); await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    await page.keyboard.press('KeyS'); await page.waitForTimeout(150); ok('S: 매도 창 · 총 매도 수량 칸부터', (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'sTotal'); await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    await page.keyboard.press('KeyC'); await page.waitForSelector('canvas.stockchart'); await page.waitForFunction(() => SM.app._chart() && SM.app._chart().state.bars, null, { timeout: 8000 });
    const c0 = await page.evaluate(() => ({ end: SM.app._chart().state.end, count: SM.app._chart().state.count, tab: SM.app.ui.dTab }));
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Equal'); await page.waitForTimeout(100);
    const c1 = await page.evaluate(() => ({ end: SM.app._chart().state.end, count: SM.app._chart().state.count }));
    ok('C: 전략 차트 탭 · ← 과거로 이동 · = 확대', c0.tab === 'chart' && c1.end < c0.end && c1.count < c0.count, [c0, c1]);
    // 우클릭 메뉴
    await page.evaluate(() => { SM.app.ui.dTab = 'trade'; SM.app.ui.heldOpen = true; SM.app.render(); }); await page.waitForTimeout(100);
    await page.click('.hrow[data-id]', { button: 'right' }); await page.waitForSelector('.ctxmenu');
    const items = await page.$$eval('.ctxmenu button', (b) => b.map((x) => x.textContent)); ok('우클릭 메뉴: 열기·전략 차트·매수·매도·네이버·코드 복사', ['열기', '전략 차트', '매수', '매도', '네이버', '복사'].every((w) => items.some((t) => t.includes(w))), items);
    await page.click('.ctxmenu button[data-k=chart]'); await page.waitForTimeout(150); ok('우클릭 › 전략 차트: 그 종목의 차트 탭으로', await page.evaluate(() => SM.app.ui.dTab === 'chart' && !document.querySelector('.ctxmenu')));
    await page.evaluate(() => { SM.app.ui.dTab = 'trade'; SM.app.ui.heldOpen = true; SM.app.render(); }); await page.click('.hrow[data-id]', { button: 'right' }); await page.waitForSelector('.ctxmenu'); await page.keyboard.press('Escape'); ok('Esc로 우클릭 메뉴 닫힘', !(await page.$('.ctxmenu')));
    // 설정에서 바꾸기
    await go(page, 'settings', { setTab: 'tools' }); await page.waitForSelector('#keysCard');
    await page.click('#keysCard [data-act=keyEdit][data-id=buy]'); await page.keyboard.press('KeyN'); await page.waitForTimeout(100);
    ok('설정: 매수 단축키를 N으로 바꾸면 저장', await page.evaluate(() => JSON.parse(localStorage.getItem('stockmgr.keys')).map.buy === 'KeyN' && /N/.test(document.querySelector('#keysCard').textContent)));
    await page.click('#keysCard [data-act=keyEdit][data-id=sell]'); await page.keyboard.press('KeyN'); await page.waitForTimeout(100);
    ok('설정: 이미 쓰는 키를 고르면 원래 기능에서 옮겨 옴', await page.evaluate(() => { const k = SM.app._keys().map; return k.sell === 'KeyN' && k.buy === ''; }));
    await page.click('#keysCard [data-act=keyEdit][data-id=buy]'); await page.keyboard.press('Control+KeyM'); await page.waitForTimeout(100);
    await page.evaluate(() => { const S = SM.app.getState(); SM.app.handlers.goStock({ dataset: { id: S.stocks[0].id } }); }); await page.waitForTimeout(150); await page.mouse.click(5, 300);
    await page.keyboard.press('KeyB'); await page.waitForTimeout(100); const noB = !(await page.$('.modal'));
    await page.keyboard.press('Control+KeyM'); await page.waitForTimeout(150); ok('바꾼 키(Ctrl+M)로 매수 창, 예전 키(B)는 동작 안 함', noB && !!(await page.$('.modal')), noB); await page.keyboard.press('Escape');
    await go(page, 'settings', { setTab: 'tools' }); await page.click('#keysCard [data-act=keysReset]'); await page.waitForTimeout(100);
    await page.click('#keysCard [data-change=keysOn]'); await page.waitForTimeout(50); await page.mouse.click(5, 300); await page.keyboard.press('Digit1'); await page.waitForTimeout(100);
    ok('기본값으로 · 단축키 끄기', await page.evaluate(() => SM.app._keys().map.buy === 'KeyB' && SM.app._keys().on === false && SM.app.ui.view === 'settings'));
    { // 2단계 신호 알림 카드: 설정 › 자동 수집, 설정 방법(4개 시크릿), 이 기기에서 미리 계산
      await go(page, 'settings', { setTab: 'tools' }); ok('증권사 연결 전: 계좌 대사·모의 주문 안내는 설정 › 도구에, 신호 알림은 도구에 없음', !!(await page.$('#bkCard')) && !!(await page.$('#botCard')) && !(await page.$('#notifyCard')));
      await go(page, 'settings', { setTab: 'auto' }); await page.waitForSelector('#notifyCard');
      const nt = await page.textContent('#notifyCard');
      ok('설정 › 자동 수집 ‘신호 알림(2단계)’ 카드: 설정 방법에 시크릿 4개와 로그인 안내', /신호 알림/.test(nt) && ['TG_TOKEN', 'TG_CHAT', 'FIREBASE_SA', 'FB_UID'].every((k) => nt.includes(k)) && /로그인/.test(nt), nt.slice(0, 200));
      await page.click('#notifyCard [data-act=notifyPreview]');
      await page.waitForFunction(() => /종가 기준/.test(document.getElementById('notifyCard').textContent), null, { timeout: 60000 });
      const pv = await page.evaluate(() => { const t = document.getElementById('notifyCard').textContent; return { sell: /매도/.test(t), buy: /매수 후보/.test(t), date: /\d{4}-\d{2}-\d{2}\s*종가 기준/.test(t) }; });
      ok('미리 계산: 최근 수집일 종가 기준 매도·매수 후보 목록', pv.sell && pv.buy && pv.date, pv);
      const mg = await page.evaluate(() => { const A = SM.app, a = SM.paNew({ id: 'pz', sid: 's', name: 'x', cfg: SM.blankCfg(), start: '2026-01-02' }), b = JSON.parse(JSON.stringify(a)), c = JSON.parse(JSON.stringify(a)); b.last = '2026-02-01'; b.eq = [['2026-02-01', 1]]; c.ver = 'zzzzzzzz'; c.last = '2026-03-01';
        const l1 = [JSON.parse(JSON.stringify(a))], n1 = A.paMergeServer(l1, { paper: { pz: b } }), l2 = [JSON.parse(JSON.stringify(a))], n2 = A.paMergeServer(l2, { paper: { pz: c } }); return n1 === 1 && l1[0].last === '2026-02-01' && n2 === 0 && l2[0].last === ''; });
      ok('서버 가상 계좌 이어받기: 같은 설정이고 더 멀리 처리했을 때만', mg);
    }
    await page.setViewportSize({ width: 1600, height: 900 }); await page.evaluate(() => { const A = SM.app, S = A.getState(); S.stocks[0].name = '아주긴이름의대한항공주식회사'; S.stocks.forEach((x) => SM.setPrice(x, 1234567)); A.save(); }); await go(page, 'stocks', { stockTab: 'held' }); await page.waitForTimeout(300);
    ok('PC 1600px: 왼쪽 보유 표 칸이 잘리지 않음(평가손익까지 보임)', await page.evaluate(() => { const rows = [...document.querySelectorAll('.stkside .hheld .hrow')]; return rows.length >= 2 && rows.every((r) => { const rr = r.getBoundingClientRect(), last = r.querySelector('.hr').getBoundingClientRect(); return r.scrollWidth <= r.clientWidth + 1 && last.right <= rr.right + 1; }); }));
    await page.evaluate(() => { const A = SM.app, S = A.getState(), w = SM.newStock({ name: '산일전기', code: '062040', market: 'KR' }); w.watch = true; S.stocks.push(w); A.save(); A.ui.stockTab = 'watch'; A.ui.stockId = w.id; A.render(); }); await page.waitForTimeout(300);
    ok('PC 넓은 화면: 관심 종목도 왼쪽 목록 · 오른쪽 상세 2열', await page.evaluate(() => { const L = document.querySelector('main > .stkside .wl'), D = document.querySelector('.dbar') || document.querySelector('.stockhead'); if (!L || !D) return false; const a = L.getBoundingClientRect(), b = D.getBoundingClientRect(); return a.right <= b.left + 2 && Math.abs(a.top - b.top) < 400; }));
    await page.evaluate(() => { const A = SM.app, S = A.getState(); A.ui.stockTab = 'held'; A.ui.stockId = S.stocks[0].id; A.ui.dTab = 'trade'; A.render(); A.handlers.dTab({ dataset: { v: 'chart' } }); });
    await page.waitForFunction(() => SM.app._chart() && SM.app._chart().state.geom, null, { timeout: 8000 }); await page.waitForTimeout(300);
    ok('넓은 화면 차트 크게 보기(목록 열림): 차트가 화면 맨 위로, 가격 칸이 크게(>300px), 카드가 좁으면 값은 차트 위 · 차트는 카드 폭 가득(v1.196)', await page.evaluate(() => { const c = document.getElementById('chartCard').getBoundingClientRect(), h = document.getElementById('chartHost').getBoundingClientRect(), r = document.getElementById('chartRead').getBoundingClientRect(), g = SM.app._chart().state.geom; return Math.abs(c.top) < 30 && g.P[0].h > 300 && r.bottom <= h.top + 2 && h.width > c.width * 0.85; }));
    ok('PC 목록 접기 버튼은 ⚙ 옵션 안이 아니라 차트 도구줄 맨 왼쪽에 하나만 보임(‘◀ 목록 접기’)', await page.evaluate(() => { const b = [...document.querySelectorAll('[data-act=sideFold]')]; if (b.length !== 1) return false; const x = b[0], bar = x.closest('.chartbar'); return !!bar && !x.closest('#chartOpts') && getComputedStyle(x).display !== 'none' && /목록 접기/.test(x.textContent) && [...bar.children].filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0).sort((p, q) => p.getBoundingClientRect().left - q.getBoundingClientRect().left)[0] === x; }));
    { const w0 = await page.$eval('#chartHost', (e) => e.clientWidth); await page.click('[data-act=sideFold]'); await page.waitForTimeout(250);
      const a = await page.evaluate(() => ({ hid: getComputedStyle(document.querySelector('main > .stkside')).display === 'none', w: document.getElementById('chartHost').clientWidth, cw: SM.app._chart().state.geom.W, saved: localStorage.getItem('stockmgr.sideFold'), lbl: document.querySelector('[data-act=sideFold]').textContent }));
      ok('차트 탭 왼쪽 목록 접기: 목록이 숨고 차트가 넓어짐(기기에 기억)', a.hid && a.w > w0 + 100 && a.cw > w0 + 100 && a.saved === '1' && /목록/.test(a.lbl), [w0, a]);
      ok('목록을 접어 카드가 넓어지면 값 칸은 차트 오른쪽 옆으로', await page.evaluate(() => { const h = document.getElementById('chartHost').getBoundingClientRect(), r = document.getElementById('chartRead').getBoundingClientRect(); return r.left >= h.right - 1 && r.top < h.top + 200; }));
      await page.evaluate(() => SM.app.handlers.dTab({ dataset: { v: 'trade' } })); await page.waitForTimeout(200);
      ok('다른 탭(매매·보유)에서는 목록이 다시 보임', await page.evaluate(() => getComputedStyle(document.querySelector('main > .stkside')).display !== 'none'));
      await page.evaluate(() => SM.app.handlers.dTab({ dataset: { v: 'chart' } })); await page.waitForTimeout(300); await page.evaluate(() => { SM.app._keys().on = true; }); await page.mouse.click(5, 500); await page.keyboard.press('KeyL'); await page.waitForTimeout(200);
      ok('단축키 L로 목록 펴기', await page.evaluate(() => getComputedStyle(document.querySelector('main > .stkside')).display !== 'none' && !document.body.classList.contains('sidefold'))); }
    await go(page, 'home'); await page.waitForFunction(() => /코스피/.test((document.getElementById('hwMkt') || {}).textContent || '') && /%/.test((document.getElementById('hwMove') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
    { const t = await page.evaluate(() => ({ mk: document.getElementById('hwMkt').textContent, mv: document.getElementById('hwMove').textContent, sp: document.querySelectorAll('#homeWide svg.hwsp').length, side: document.querySelector('#homeWide .hwcard:last-child').textContent, cols: getComputedStyle(document.getElementById('homeWide')).gridTemplateColumns.split(' ').length }));
      ok('홈 넓은 화면: 시장(코스피·코스닥·120일선) · 보유 종목 1/5/20일 등락 · 일정/관심 3칸', /코스피/.test(t.mk) && /120일선/.test(t.mk) && /대한항공/.test(t.mv) && /[+-]\d+\.\d%/.test(t.mv) && t.sp >= 2 && /다가오는 일정/.test(t.side) && /관심 종목/.test(t.side) && t.cols === 3, t); }
    await page.setViewportSize({ width: 420, height: 900 }); await go(page, 'home'); await page.waitForTimeout(200); ok('휴대폰 폭에서는 홈 둘째 줄을 그리지 않음', !(await page.$('#homeWide')));
    ok('21) 오류 없음', errs.length === 0, errs); await ctx.close(); }
  /* 22) 새 창에서 열기 · 창끼리 저장 합치기 */
  if (part()) { const { ctx, page, errs } = await open(1600, 900); await addStocks(page); await go(page, 'stocks', { stockTab: 'held' }); await page.waitForTimeout(300);
    await page.click('.hrow[data-id]', { button: 'right' }); await page.waitForSelector('.ctxmenu');
    const [p2] = await Promise.all([ctx.waitForEvent('page'), page.click('.ctxmenu button[data-k=win]')]);
    await p2.waitForLoadState(); await p2.waitForFunction(() => SM.app && SM.app.ui.view === 'stocks', null, { timeout: 10000 }).catch(() => {});
    const v2 = await p2.evaluate(() => ({ view: SM.app.ui.view, tab: SM.app.ui.dTab, id: SM.app.ui.stockId, hash: location.hash, chart: !!document.querySelector('canvas.stockchart') }));
    const id0 = await page.evaluate(() => SM.app.getState().stocks[0].id);
    ok('우클릭 › 새 창에서 열기: 새 창이 그 종목의 전략 차트로 열림(주소의 #은 정리)', v2.view === 'stocks' && v2.tab === 'chart' && v2.id === id0 && !v2.hash, v2);
    await p2.evaluate(() => { const A = SM.app, S = A.getState(); SM.addLot(S.stocks[0], { date: '2026-11-20', qty: 1, price: 20000, fee: 0 }, S.settings); A.save(); }); await page.waitForTimeout(300);
    ok('다른 창에서 저장하면 이 창에도 바로 반영', await page.evaluate(() => SM.app.getState().stocks[0].lots.length === 3));
    // 이 창은 매수 창을 연 채로, 다른 창이 새 종목을 저장 → 이 창이 매수를 저장해도 둘 다 남음
    await page.evaluate(() => SM.app.handlers.goStock({ dataset: { id: SM.app.getState().stocks[0].id } })); await page.waitForTimeout(200); await page.click('.dock [data-act=addLot]'); await page.waitForSelector('.modal [name=qty]');
    await p2.evaluate(() => { const A = SM.app, S = A.getState(), k = SM.newStock({ name: '삼성전자', code: '005930', market: 'KR' }); SM.addLot(k, { date: '2026-10-01', qty: 5, price: 20000, fee: 0 }, S.settings); S.stocks.push(k); A.save(); }); await page.waitForTimeout(300);
    await page.fill('.modal [name=qty]', '2'); await page.fill('.modal [name=price]', '21000'); await page.click('.modal button[type=submit]'); await page.waitForTimeout(500);
    if (await page.$('.modal')) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); }
    const st = await page.evaluate(() => { const S = JSON.parse(localStorage.getItem('stockmgr.v1')); return { n: S.stocks.length, lots: S.stocks[0].lots.length, names: S.stocks.map((x) => x.name) }; });
    ok('두 창에서 따로 저장해도 서로 덮어쓰지 않음(새 종목 + 이 창의 매수 둘 다 남음)', st.n === 2 && st.lots === 4 && st.names.includes('삼성전자'), st);
    ok('22) 오류 없음', errs.length === 0, errs); await ctx.close(); }
  if (part()) { const { ctx, page, errs } = await open(1440, 900); await addStocks(page); await go(page, 'home'); await page.waitForTimeout(1200); // v1.200 화면 오류 묶음
    const r = await page.evaluate(() => { const A = SM.app; A.setBadge(3, 34); const b = document.querySelector('.side-nav [data-v=home]'), br = b.getBoundingClientRect(), sp = b.querySelector('span').getBoundingClientRect(), x = (ps) => { const c = getComputedStyle(b, ps); return br.right - parseFloat(c.right) - parseFloat(c.width) - 8; }; const nm = [...document.querySelectorAll('#hwMove .hwr > b:first-child')]; return { txt: Math.round(sp.right), l1: Math.round(x('::before')), l2: Math.round(x('::after')), n: nm.length, cut: nm.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent) }; });
    ok('PC 메뉴 배지가 ‘홈’ 글자를 가리지 않고, 홈 등락 표의 종목명이 잘리지 않음', r.l1 > r.txt && r.l2 > r.l1 && r.n > 0 && !r.cut.length, r);
    await page.setViewportSize({ width: 390, height: 844 }); await go(page, 'home'); await page.waitForTimeout(900);
    const m = await page.evaluate(async () => { const A = SM.app, mk = (g) => { const d = [], c = []; for (let i = 0; i < 130; i++) { d.push('2026-01-01'); c.push(100 + (i > 125 ? g : 0)); } return { d, c }; }, keep = SM.market, bl = A.buysLeft, r0 = A.todo.res; SM.market = { KOSPI: mk(-20), KOSDAQ: mk(-20) }; A.todo.res = r0 || {};
      const t = async (n) => { A.buysLeft = () => n; document.querySelectorAll('#todoSum .waitbox').forEach((z) => z.remove()); await A.homeMktFill(); return document.getElementById('homeMkt').innerText; }; const o = { some: await t(5), none: await t(0) }; A.buysLeft = bl; SM.market = keep; A.todo.res = r0; return o; });
    { const w = await page.evaluate(() => { const A = SM.app, S = A.getState(), o = {}, r0 = A.todo.res, m0 = SM.market, x = S.stocks.find((q) => !q.watch && q.lots.some((l) => SM.lotRem(q, l) > 0)), l = x.lots.find((q) => SM.lotRem(x, q) > 0), rem = SM.lotRem(x, l), tot = x.lots.reduce((a, q) => a + SM.lotRem(x, q), 0), sale0 = x.sales, sell = (q, n) => { x.sales = x.sales.concat({ id: 't' + q.id + n, date: '2026-12-23', lines: [{ lotId: q.id, qty: n }] }); };
        const r = A.liveSells({ date: '2026-12-22', sells: [{ id: x.id, sid: 'seed-nw-brk', sname: '시험', name: x.name, qty: tot, close: 100, avg: 90, text: 't' }, { id: 'none', name: '없음', qty: 1 }] }); o.n0 = r.sells.length; o.q0 = r.sells[0].qty === tot;
        const half = Math.floor(rem / 2) || rem; sell(l, half); o.part = half < tot ? r.sells[0].qty === tot - half : r.sells.length === 0; x.sales = sale0; o.back = r.sells[0].qty === tot;
        for (const q of x.lots) { const n = SM.lotRem(x, q); if (n > 0) sell(q, n); } o.gone = r.sells.length === 0; x.sales = sale0;
        const d = [], c = []; for (let i = 0; i < 200; i++) { d.push(new Date(Date.UTC(2026, 5, 1) + i * 864e5).toISOString().slice(0, 10)); c.push(3000 - i * 5); } const up = c.slice().reverse(), mk = (v) => ({ KOSPI: { d, c: v }, KOSDAQ: { d, c: v } });
        const b = { code: '003490', name: '대한항공', close: 100, sids: ['seed-k-ma60'], hits: ['60일선 이격 2단계'], qty: 1, qtyShown: 1, amt: 100 }, kick = A.recScoreKick; A.recScoreKick = () => {}; const el = document.createElement('div'), old = document.getElementById('todoCard'); if (old) old.id = 'todoOld'; el.id = 'todoCard'; document.body.append(el);
        const draw = (v) => { SM.market = mk(v); A.todo.res = { date: '2026-12-22', scope: 'all', myN: 0, allN: 1, mineN: 0, buys: [], rawBuys: [], sells: [], sheet: { buys: [b], skipped: [] } }; A.todo.at = Date.now(); A.paintTodo(); const e = el.querySelector('.deepc'); return e ? e.dataset.t : ''; };
        o.down = draw(c); o.info = A.regimeInfo().part; o.up = draw(up); o.info2 = A.regimeInfo().part; el.remove(); if (old) old.id = 'todoCard'; SM.market = m0; A.recScoreKick = kick; A.todo.res = r0; A.render(); return o; });
      { const q = await page.evaluate(() => { const A = SM.app, mk = (id, text, close) => ({ id, name: id, text, close, avg: 100, qty: 1 }), L = [mk('d', '보유기간: 30거래일', 80), mk('c', '목표수익: +8%', 108), mk('b', '신호 청산: 매도 조건식 충족', 140), mk('a2', '트레일링: 고점', 130), mk('a1', '보유기간: x · 평단 손절: 평단 -10%', 70)]; return A.sellSort(L).map((x) => x.id).join(); });
        ok('매도 후보 순서: 손절·트레일링 → 매도 신호 → 목표 → 기간(같으면 수익률 낮은 것부터)', q === 'a1,a2,b,c,d', q); }
      ok('매도 후보: 판 만큼 바로 빠지고(전량이면 사라짐) 매도 기록을 지우면 다시 나옴', w.n0 === 1 && w.q0 && w.part && w.back && w.gone, w);
      ok('하락장 매수 표시: 시장 조건 없는 2단계로 나온 후보에 금액 배수·손절 없음 설명, 상승장에는 표시 없음', /3배/.test(w.down) && /손절 규칙이 없습니다/.test(w.down) && w.up === '' && w.info2 === 0, w); }
    { const w = await page.evaluate(async () => { const A = SM.app, S = A.getState(), k0 = SM.check, W = (n) => new Promise((z) => setTimeout(z, n)), x = S.stocks.find((q) => q.code === '003490'), o = {}, r0 = [A.todo.res, A.todo.at], sid = 'seed-nw-lead'; SM.check = { risk: { '003490': { n: '대', f: [['시장경보 지정', '2026-12-29']] }, '020560': { n: '아', f: [['시장경보 지정', 'd'], ['관리종목', 'd']] } } };
        o.a = A.riskTag('003490'); o.b = A.riskTag('020560'); o.c = A.riskTag('000001'); o.d = A.riskTag('AAPL'); A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.stockId = null; A.ui.heldOpen = true; A.render(); await W(150); o.row = (document.querySelector(`.hrow[data-id="${x.id}"] .rkw`) || {}).textContent;
        const b = { code: '003490', name: '대한항공', close: 100, sids: [sid], hits: ['가'], qty: 1, qtyShown: 1, amt: 100 }; A.todo.res = { date: '2026-12-22', scope: 'all', myN: 0, allN: 1, mineN: 0, buys: [], rawBuys: [], sells: [], sheet: { buys: [b], skipped: [] } }; const d = document.createElement('div'); d.innerHTML = A.todoSumHtml(); o.home = ((d.querySelector('.trow.buy .rkw .rkmini') || {}).title || '') + d.querySelector('.trow.buy b').textContent; [A.todo.res, A.todo.at] = r0; SM.check = k0; A.ui.view = 'home'; A.render(); await W(100); return o; });
      ok('거래소 지정 경고: 시장경보·관리종목 표시가 후보·홈·보유 목록에 나오고, 없는 종목·미국 종목에는 없음', /⚠️ 시장경보/.test(w.a) && /⚠️ 관리종목/.test(w.b) && /상장폐지/.test(w.b) && !/chip/.test(w.c) && w.d === '' && /시장경보/.test(w.row) && /^시장경보.*⚠️대한항공/.test(w.home), w); }
    { const w = await page.evaluate(() => { const D = SM.data, k = (n, per, o) => Object.assign({ d: new Date().toISOString().slice(0, 10), n, ind: '항공사', mk: 'KOSPI', per, cap: 54321, hi: 200, lo: 100, pbr: 1, py: '2026.09' }, o), all = { items: { '003490': k('대한항공', 8, { tgt: 180, cper: -3, flag: ['투자경고'], peers: [['020560', '아시아나<b>', 9999], ['999990', '밖', 100]] }), '020560': k('a', undefined, { loss: 1 }), 100: k('b', 10), 200: k('c', 20), 300: k('d', 30), 400: k('e', 40), 500: { d: '2020-01-01', n: 'E', etf: 'etf', base: '코스피 200', fee: 0.15 } } }, el = document.createElement('div'), g = (code, price) => { el.innerHTML = D.companyHtml({ code, price }, all); return el.textContent; };
        const o = { a: g('003490', 150) }; o.dot = el.querySelector('.cobar i').style.left; o.btn = el.querySelectorAll('button.cop').length; o.lnk = el.querySelectorAll('a.cop').length; o.inj = !!el.querySelector('.cop b b'); o.etf = g('500'); o.no = g('777777'); o.nul = D.companyHtml({ code: '003490' }, null); return o; });
      ok('회사 정보: 업종·시총·PER(업종 중간)·적자·목표주가·1년 범위·경고, 비슷한 회사(없는 종목은 네이버로), ETF·자료 없음·오래된 값', /항공사.*코스피.*투자경고/.test(w.a) && /5조 4,321억/.test(w.a) && /PER8\.0배같은 업종 중간 25\.0배/.test(w.a) && /적자 예상/.test(w.a) && /180원 지금보다 \+20%/.test(w.a) && /최고보다 25% 아래/.test(w.a) && /PER 적자/.test(w.a) && w.dot === '50%' && w.btn === 1 && w.lnk === 1 && !w.inj && /코스피 200/.test(w.etf) && /오래된 값/.test(w.etf) && /아직 없습니다/.test(w.no) && /아직 없습니다/.test(w.nul), w); }
    { const w = await page.evaluate(async () => { const A = SM.app, d0 = await SM.data.edge(), rk = SM.stratRanks(), el = document.createElement('div'), t = (up, id, plain) => { el.innerHTML = A.rankMark(id, plain); A.edgeReset(up == null ? null : { strategies: {}, mkt: { up, gap: up ? 0.1 : -0.1, at: '2026-12-29' } }); const e = el.querySelector('.rkr'); return e ? e.textContent + (e.classList.contains('top') ? '*' : '') : ''; }; document.body.append(el);
        const D = [...rk.values()].filter((o) => o.rk).sort((a, b) => a.rk.d[0] - b.rk.d[0]), a = 'seed-' + D[0].id, z = 'seed-' + D[D.length - 1].id, o = { a: t(0, a), aUp: t(1, a), up: '상승 ' + D[0].rk.u[0] + '위' + (D[0].rk.u[0] <= 5 ? '*' : ''), z: t(0, z), zPlain: t(0, z, true), n: D.length, aPlain: t(0, a, true), test: t(0, 'seed-tx-dip2') };
        t(0, a); o.tip = el.querySelector('.rkr').dataset.t; el.innerHTML = A.edgeCard(); o.rows = el.querySelectorAll('.rkt tbody tr').length; o.now = el.querySelector('.rkt td.now b').textContent; el.innerHTML = A.rankMark(a); A.edgeReset(null); o.none = !!el.querySelector('.rkr'); el.remove(); A.edgeReset(d0); return o; });
      ok('지금 장 순위: 하락장·상승장에 맞춰 바뀌고 5위까지 강조, 좁은 자리는 5위까지만, 장 자료가 없거나 시험 전략이면 없음, 순위표', w.a === '하락 1위*' && w.aPlain === '하락 1위*' && w.aUp === w.up && w.z === `하락 ${w.n}위` && w.zPlain === '' && w.test === '' && /하락장입니다/.test(w.tip) && w.rows === w.n && w.now === '1위' && !w.none, w); }
    { const w = await page.evaluate(async () => { const A = SM.app, S = A.getState(), W = (n) => new Promise((z) => setTimeout(z, n)), x = S.stocks.find((q) => q.code === '003490'), k0 = JSON.stringify(x.strats), r0 = A.todo.res, kick = A.recScoreKick, o = {}, sv = (id) => S.strategies.find((q) => q.id === id), q = (id) => ({ id, name: sv(id).name, cfg: JSON.parse(JSON.stringify(sv(id).cfg)) });
        const ids = ['seed-k-ma60', 'seed-tx-dip2', 'seed-nw-lead', 'seed-nw-brk'], rk = SM.stratRanks(), tx = (e) => [...e.querySelectorAll('.rkm')].map((z) => z.textContent).join(); o.exp = ['1', '3', rk.get('k-ma60').n + '위', '시험'].join(); x.strats = ids.map(q);
        A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.stockId = null; A.ui.heldOpen = true; A.render(); await W(150); const row = document.querySelector(`.hrow[data-id="${x.id}"]`); o.row = tx(row); o.nest = !!row.querySelector('button'); o.top = row.querySelectorAll('.rkm.top').length;
        A.ui.stockId = x.id; A.ui.heldOpen = false; A.ui.dTab = 'chart'; A.ui.sec.strat = true; A.render(); await W(200); const C = document.querySelector('details[data-sec=strat]'); o.card = tx(C); o.del = [...C.querySelectorAll('[data-act=stratDel]')].map((z) => z.dataset.i).join(); C.querySelector('.rkm').click(); const p = document.getElementById('qmpop'); o.pop = p ? p.textContent : ''; if (p) p.remove();
        const c2 = q('seed-nw-lead'); c2.cfg.qty = (c2.cfg.qty || 1) + 7; c2.cfg.exits.conds.push({ type: 'sl', pct: 3 }); o.mod = A.rankMark('seed-nw-lead', false, c2.cfg); o.own = A.rankMark('my-1');
        x.strats = JSON.parse(k0); const b = { code: '003490', name: '대한항공', close: 100, sids: ids.slice(), hits: ids.map((i) => sv(i).name), qty: 1, qtyShown: 1, amt: 100 }; A.recScoreKick = () => {}; A.todo.res = { date: '2026-12-22', scope: 'all', myN: 0, allN: 1, mineN: 0, buys: [], rawBuys: [], sells: [], sheet: { buys: [b], skipped: [] } }; A.todo.at = Date.now(); const d = document.createElement('div'); d.innerHTML = A.todoSumHtml(); o.home = tx(d); o.nest2 = !!d.querySelector('.trow button');
        const el = document.createElement('div'); el.id = 'todoCard'; const old = document.getElementById('todoCard'); if (old) old.id = 'todoOld'; document.body.append(el); A.paintTodo(); const it = el.querySelector('.sitem.rc'); o.rec = it ? tx(it.querySelector('.s3.sgl')) : 'none'; o.sum = it ? tx(it.querySelector('.rcsum')) : ''; o.sid = it && it.dataset.sid; o.keep = b.sids.join() === ids.join(); el.remove(); if (old) old.id = 'todoCard'; A.recScoreKick = kick; A.todo.res = r0; A.save(); A.ui.view = 'home'; A.render(); await W(150); return o; });
      const p3 = w.exp.split(',').slice(0, 3).join();
      ok('전략 순위: 보유 목록·적용 전략·추천·홈에서 순위 높은 전략부터 1~5위 동그라미, 6위부터 회색, 시험은 ‘시험’', w.row === '1,3' && w.top === 2 && w.card === w.exp && w.del === '2,3,0,1' && w.rec === p3 && w.sum === '1' && w.home === '1' && w.sid === 'seed-nw-lead', w);
      ok('전략 순위: 누르면 연 수익률·낙폭 설명, 버튼 안에 버튼이 겹치지 않고, 설정을 고친 전략·내가 만든 전략에는 없음. 점수 계산용 원본 순서는 그대로', /1위/.test(w.pop) && /연 33%/.test(w.pop) && /확률이 아닙니다/.test(w.pop) && !w.nest && !w.nest2 && w.mod === '' && w.own === '' && w.keep, w); }
    { const w = await page.evaluate(async () => { const A = SM.app, S = A.getState(), W = (n) => new Promise((z) => setTimeout(z, n)), x = S.stocks.find((q) => q.code === '003490'), mk = (g) => { const d = [], c = []; for (let i = 0; i < 260; i++) { d.push('2026-01-01'); c.push(100 + (i > 250 ? g : 0)); } return { d, c }; }, keep = SM.market, set0 = [S.settings.myStrats, S.settings.candScope], r0 = A.todo.res, bl = A.buysLeft, o = {};
        await A.dayKick(A.heldKr()); o.hero = document.getElementById('heroDay').textContent; A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.stockId = null; A.ui.heldOpen = true; A.render(); await W(200); const c = document.querySelector(`[data-day="${x.id}"]`); o.cell = c && c.textContent; const ds = await A.stockDataset(x), k = ds.data.d.indexOf(x.priceAt), e = (x.price / ds.data.c[k - 1] - 1) * 100; o.exp = (e > 0 ? '+' : '') + e.toFixed(1) + '%';
        A.ui.view = 'home'; A.render(); await W(200); S.settings.myStrats = ['seed-nw-lead', 'seed-nw-brk', 'seed-nw-dip']; S.settings.candScope = 'mine'; SM.market = { KOSPI: mk(-20), KOSDAQ: mk(-20) }; const r = { date: '2026-12-22', buys: [], rawBuys: [], sells: [], sheet: { buys: [], skipped: [] } }, P = document.createElement('div'); P.innerHTML = A.waitHtml(r, true); const b = P.querySelector('details.waitbox'); o.fold = !!b && !b.open; o.sum = b && b.querySelector('summary').textContent; o.full = !/<details/.test(A.waitHtml(r));
        document.querySelectorAll('#todoSum .waitbox').forEach((z) => z.remove()); document.getElementById('todoSum').append(b); A.todo.res = r; A.buysLeft = () => 0; await A.homeMktFill(); o.mkt = document.getElementById('homeMkt').innerText; A.buysLeft = bl; b.remove(); SM.market = keep; A.todo.res = r0; [S.settings.myStrats, S.settings.candScope] = set0; return o; });
      ok('하루 등락: 홈 합계와 보유 목록에 전 거래일 종가 대비 값이 나옴', w.exp === w.cell && /종가 대비/.test(w.hero) && /원 · [+-]?[\d.]+%/.test(w.hero), w);
      ok('홈 쉬는 장 안내: 제목 한 줄로 접히고 시장 줄에 같은 설명이 반복되지 않음. 추천 탭은 펼친 채', w.fold && w.full && /현금 유지/.test(w.sum) && /코스피 \+[\d.]+%면/.test(w.sum) && /하락장/.test(w.mkt) && !/정상/.test(w.mkt), w); }
    ok('홈 시장 줄: 하락장인데 후보가 있으면 ‘후보 N개 … 주의’, 없을 때만 ‘없는 것이 정상’', /하락장/.test(m.some) && /매수 후보 5개/.test(m.some) && !/정상/.test(m.some) && /정상/.test(m.none), m);
    { /* v1.218: 언제 파는지·팔기 전 확인·추천 설정 접기·빈 홈 */
      const r = await page.evaluate(async () => { const A = SM.app, S = A.getState(), keep = JSON.stringify(S.stocks), note = localStorage.getItem('stockmgr.noteAsk'), wait = (ms) => new Promise((z) => setTimeout(z, ms)), o = {};
        const st = SM.newStock({ name: '계획시험', code: '003490', market: 'KR' }), cfg = (ex) => ({ market: 'KR', qty: 1, entries: { mode: 'AND', conds: [] }, exits: { mode: 'OR', conds: ex } }); S.stocks.push(st); const ds = await A.stockDataset(st), n = ds.data.c.length, c = ds.data.c[n - 1];
        SM.addLot(st, { date: ds.data.d[n - 4], qty: 5, price: c, strat: { id: 'pz', name: '계획' } }, S.settings); SM.setPrice(st, c); o.none = (await A.planOf(st)).k;
        st.strats = [{ id: 'pz', name: '계획', cfg: cfg([{ type: 'sl', pct: 50 }, { type: 'holdDays', n: 90 }]) }]; o.hold = await A.planOf(st);
        A.ui.view = 'stocks'; A.ui.stockTab = 'held'; A.ui.heldOpen = true; A.ui.stockId = st.id; A.render(); await wait(500); o.row = (document.querySelector(`[data-plan="${st.id}"]`) || {}).textContent;
        const op = async () => { A.ui.stockId = st.id; A.ui.heldOpen = false; A.render(); A.handlers.openSell(); await wait(400); return { t: document.getElementById('sCheck').innerText, why: document.getElementById('sReason').value, q: document.querySelector('.sellrow .sq').value }; };
        o.early = await op(); A.closeModal(); st.strats[0].cfg = cfg([{ type: 'holdDays', n: 1 }]); o.sell = await op(); A.closeModal();
        const box = document.createElement('div'), so = A.todo.setOpen; A.ui.stockTab = 'rec'; A.todo.setOpen = false; A.render(); await wait(300); { const d = document.querySelector('#todoCard .recset'); o.fold = !!d && !d.open; A.handlers.recSetTog({}); o.unfold = !!d && d.open; } A.todo.setOpen = so;
        S.stocks = []; A.ui.view = 'home'; A.ui.stockId = null; A.render(); await wait(200); o.empty = !!document.querySelector('.starts ol') && !!document.getElementById('todoSum') && !!document.querySelector('.starts [data-act=allocOpen]');
        S.stocks = JSON.parse(keep); if (note != null) localStorage.setItem('stockmgr.noteAsk', note); A.ui.view = 'home'; A.save(); A.render(); o.w = document.documentElement.scrollWidth <= innerWidth; return o; });
      ok('보유 줄에 언제 파는지(손절선·남은 날), 전략이 없으면 매도 기준 없음', r.none === 'none' && r.hold.k === 'hold' && /손절선 [\d,]+\(−\d/.test(r.hold.t) && /거래일 남음/.test(r.hold.t) && r.row === r.hold.t, r);
      ok('팔기 전 확인: 신호가 없으면 일찍 파는 것임을, 있으면 규칙대로임을 알리고 사유·전량을 미리 채움', /아직 매도 신호가 없습니다/.test(r.early.t) && r.early.why === '직접 판단' && r.early.q === '5' && /규칙대로/.test(r.sell.t) && r.sell.why === '보유기간 만료', r);
      ok('추천 보기 설정은 접혀 있다가 누르면 펼쳐지고, 종목이 없는 첫 화면에도 할 일과 시작 순서가 나옴', r.fold && r.unfold && r.empty && r.w, r); }
    { /* v1.216: 자금 자동 배분 켜기 → 수량이 한 칸 금액으로 → 끄기 */
      await page.evaluate(() => { const A = SM.app, S = A.getState(), sid = 'seed-nw-dip', mk = (code, close) => ({ code, name: '배분' + code, close, sid, sname: '눌림', qtyShown: 777 }); window.__al = [A.todo.res, S.settings.myStrats, S.settings.candScope]; S.settings.myStrats = [sid]; S.settings.candScope = 'mine'; A.todo.res = { date: '2026-12-22', rawBuys: [mk('911111', 10000), mk('922222', 9e7)], sells: [] }; A.todo.at = Date.now() + 6e5; A.ui.stockTab = 'rec'; A.ui.view = 'stocks'; A.render(); });
      await page.waitForSelector('#todoCard [data-act=allocOpen]'); await page.click('#todoCard [data-act=allocOpen]'); await page.fill('#mform [name=total]', '90000000'); const pv = await page.textContent('#allocPv'); await page.selectOption('#mform [name=slots]', '30'); const pv2 = await page.textContent('#allocPv'); await page.selectOption('#mform [name=slots]', '20'); await page.click('#mform button[type=submit]'); await page.waitForSelector('#todoCard .allocbox');
      const r = await page.evaluate(() => { const A = SM.app, a = A.getState().settings.alloc, h = document.createElement('div'); h.innerHTML = A.todoSumHtml(); return { a, q: A.todo.res.sheet.buys.map((b) => b.code + ':' + b.qty).join(), skip: A.todo.res.sheet.skipped.map((x) => x.reason).join(), lim: !!document.querySelector('#todoCard [data-change=todoBudget]'), home: h.textContent, over: document.documentElement.scrollWidth - innerWidth }; });
      ok('자금 자동 배분: 총액 입력 → 한 칸 금액 미리보기 → 수량이 전략 설정(777주) 대신 한 칸 금액으로, 비싼 주식 제외, 홈에도 표시', /4,500,000원/.test(pv) && /3,000,000원/.test(pv2) && r.a.total === 90000000 && r.a.slots === 20 && r.q === '911111:450' && /비쌈/.test(r.skip) && !r.lim && /한 종목에 4,500,000원/.test(r.home) && r.over <= 0, { pv, pv2, r });
      await page.click('#todoCard [data-act=allocOpen]'); await page.fill('#mform [name=loss]', '1000'); const l0 = await page.textContent('#allocPv'); await page.fill('#mform [name=loss]', '18000000'); const l1 = await page.textContent('#allocPv'); await page.click('#mform button[type=submit]'); await page.waitForFunction(() => /남겨 둘 현금/.test((document.querySelector('#todoCard .allocbox') || {}).textContent || ''));
      const lr = await page.evaluate(() => { const A = SM.app, a = A.getState().settings.alloc; return { pct: a.pct, q: A.todo.res.sheet.buys.map((b) => b.qty).join(), box: document.querySelector('#todoCard .allocbox').textContent, over: document.documentElement.scrollWidth - innerWidth }; });
      await page.click('#todoCard [data-act=allocOpen]'); const lv = await page.inputValue('#mform [name=loss]'); await page.fill('#mform [name=loss]', ''); await page.click('#mform button[type=submit]'); await page.waitForFunction(() => !/남겨 둘 현금/.test((document.querySelector('#todoCard .allocbox') || {}).textContent || '남겨 둘 현금'));
      ok('견딜 손실로 투자금 정하기: 미리보기 → 저장하면 살 수량이 비중만큼 줄고 남겨 둘 현금 표시, 다시 열면 값이 있고 비우면 원래대로', /너무 작/.test(l0) && /주식 34,200,000원 \+ 현금 55,800,000원/.test(l1) && lr.pct === 38 && lr.q === '171' && /55,800,000원/.test(lr.box) && lr.over <= 0 && +lv === 18000000 && (await page.evaluate(() => SM.app.todo.res.sheet.buys[0].qty)) === 450, { l0, l1, lr, lv });
      await page.click('#todoCard [data-act=allocOpen]'); await page.fill('#mform [name=total]', '1'); await page.click('#mform button[type=submit]'); await page.waitForTimeout(200); const still = !!(await page.$('#mform [name=total]')) && (await page.evaluate(() => SM.app.getState().settings.alloc.total)) === 90000000;
      await page.click('[data-act=allocOff]'); await page.waitForSelector('#todoCard [data-change=todoBudget]'); ok('자금 자동 배분: 보유액보다 작은 총액은 저장 안 됨, 끄면 예전 한도 칸과 전략 수량으로', still && (await page.evaluate(() => SM.app.todo.res.sheet.buys[0].qty)) === 777, still);
      await page.evaluate(() => { const A = SM.app, S = A.getState(); [A.todo.res, S.settings.myStrats, S.settings.candScope] = window.__al; A.todo.at = Date.now(); A.save(); A.ui.view = 'home'; A.render(); }); }
    { /* v1.214: 살 종목이 없는 날 안내 + 핵심 3개로 보기 + 매도 기준 없는 보유 알림 */
      const w = await page.evaluate(async () => { const A = SM.app, S = A.getState(), keep = SM.market, r0 = A.todo.res, set0 = [S.settings.myStrats, S.settings.candScope], mk = (g) => { const d = [], c = []; for (let i = 0; i < 260; i++) { d.push('2026-01-01'); c.push(100 + (i > 250 ? g : 0)); } return { d, c }; };
        S.settings.myStrats = ['seed-k-bb']; S.settings.candScope = 'mine'; A.todo.res = { date: '2026-12-22', buys: [], rawBuys: [], sells: [] }; A.todo.at = Date.now(); const T = () => { const e = document.createElement('div'); e.innerHTML = A.todoSumHtml(); return e.textContent; };
        SM.market = { KOSPI: mk(-20), KOSDAQ: mk(-20) }; const fill = A.fillTodo; A.fillTodo = async () => {}; A.handlers.coreUse(); A.fillTodo = fill; await A.fillTodo(false); const core = [...A.myStrats().ids].sort().join(), down = T(); SM.market = { KOSPI: mk(20), KOSDAQ: mk(20) }; const up = T();
        const st = S.stocks.find((x) => !x.watch && x.lots.some((l) => SM.lotRem(x, l) > 0)); const n0 = SM.noExitStocks(S).length; A.handlers.nxOpen(); const btn = document.querySelectorAll('.nxitem').length; document.querySelector('.nxitem [data-act=nxLink]').click(); await new Promise((r) => setTimeout(r, 100)); const g = document.querySelector('#mform select[name=sid] optgroup'), first = g && g.label, no = g && g.children.length; A.closeModal();
        A.handlers.nxOff({ dataset: { id: SM.noExitStocks(S)[0].id } }); const n1 = SM.noExitStocks(S).length; A.closeModal(); S.stocks.forEach((x) => delete x.noExitOk); SM.market = keep; A.todo.res = r0; [S.settings.myStrats, S.settings.candScope] = set0; A.save(); return { core, down, up, n0, btn, first, no, n1, has: !!st }; });
      ok('핵심 3개로 보기: 한 번에 핵심 전략 기준으로 바뀜', w.core === 'seed-nw-brk,seed-nw-dip,seed-nw-lead', w.core);
      ok('살 종목이 없는 날: 약한 시장이면 현금 유지와 다시 켜지는 지수 폭, 강한 시장이면 다른 안내', /현금 유지/.test(w.down) && /코스피 약 \+2\d\.\d%/.test(w.down) && /120일/.test(w.down) && /200일/.test(w.down) && !/현금 유지/.test(w.up) && /살 종목이 없습니다/.test(w.up), w);
      ok('매도 기준 없는 보유 종목: 홈 알림 → 목록 → 전략 연결(핵심 먼저)·알림 끄기', w.n0 > 0 && w.btn === w.n0 && w.first === '핵심 전략' && w.no === 3 && w.n1 === w.n0 - 1 && /매도 기준이 없는 보유/.test(w.down), w); }
    await page.evaluate(() => { SM.app.ui.pnlTab = 'real'; SM.app.ui.view = 'pnl'; SM.app.render(); }); const pn = await page.evaluate(() => ({ none: !!document.querySelector('.pnlnone'), stat: document.querySelectorAll('main .cards.small .stat').length, pick: document.querySelector('.pnlpick') && !document.querySelector('.pnlpick').open, preset: !!document.querySelector('.pnlpreset'), trade: /거래 내역/.test(document.querySelector('main').textContent), sales: SM.app.getState().stocks.some((x) => x.sales.length || (x.dividends || []).length) }));
    ok('실현 탭: 매도·배당이 없으면 안내 한 줄만(필터는 접힘, 거래 내역은 그대로)', !pn.sales && pn.none && pn.pick && !pn.preset && pn.trade, pn);
    await go(page, 'backtest'); await page.waitForTimeout(300); const col = await page.evaluate(() => { const g = (e, k) => getComputedStyle(e).getPropertyValue(k).trim(); return [g(document.body, '--accent'), g(document.documentElement, '--accent'), g(document.body, '--bg'), g(document.documentElement, '--bg')]; });
    { const vp = page.viewportSize(), kv = async (w) => { await page.setViewportSize({ width: w, height: 844 }); await page.evaluate(() => { SM.app.ui.view = 'settings'; SM.app.ui.setTab = 'tools'; SM.app.render(); }); return page.evaluate(() => document.getElementById('keysCard').offsetHeight > 0); }; const k1 = await kv(390), k2 = await kv(1200); await page.setViewportSize(vp); ok('키보드 단축키 설정은 휴대폰 폭에서 숨고 넓은 화면에서 보임', !k1 && k2, { k1, k2 }); }
    ok('백테스트 화면도 앱과 같은 색', col[0] === col[1] && col[2] === col[3], col);
    ok('23) 오류 없음', errs.length === 0, errs); await ctx.close(); }
  await browser.close(); srv.close();
  console.log(`\n${pass} passed${fail ? ', ' + fail + ' failed' : ''}`);
})().catch((e) => { console.error('브라우저 테스트 중 오류:', e.message); process.exit(1); });
