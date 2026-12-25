import assert from 'assert';
import worker, { parseNaverBasic, cleanCodes, priceRows, flowRows, startCollect, syncWatchlist } from '../tools/quote-worker.mjs';
let ok = 0; const t = async (n, f) => { try { await f(); ok++; console.log('✓', n); } catch (e) { console.log('✗', n, e.message); process.exitCode = 1; } };
const basic = (o) => Object.assign({ itemCode: '005930', stockName: '삼성전자', closePrice: '191,100', compareToPreviousClosePrice: '12,000', compareToPreviousPrice: { code: '2' }, fluctuationsRatio: '6.70', marketStatus: 'CLOSE', marketSessionType: 'afterMarket', localTradedAt: '2026-11-30T20:20:23+09:00', delayTimeName: '실시간' }, o);
await t('네이버 basic 응답 변환: 상승·하락·보합 부호, 전일 종가, 쉼표 숫자', () => {
  const up = parseNaverBasic(basic()); assert.equal(up.price, 191100); assert.equal(up.change, 12000); assert.equal(up.prev, 179100); assert.equal(up.pct, 6.7); assert.equal(up.time, '2026-11-30T20:20:23+09:00');
  const dn = parseNaverBasic(basic({ compareToPreviousPrice: { code: '5' }, fluctuationsRatio: '-6.28' })); assert.equal(dn.change, -12000); assert.equal(dn.prev, 203100); assert.equal(dn.pct, -6.28);
  const fl = parseNaverBasic(basic({ compareToPreviousClosePrice: '0', compareToPreviousPrice: { code: '3' }, fluctuationsRatio: '0.00' })); assert.equal(fl.change, 0); assert.equal(fl.prev, 191100);
  assert.equal(parseNaverBasic(basic({ closePrice: '' })), null); assert.equal(parseNaverBasic(null), null); assert.equal(parseNaverBasic({}), null);
});
await t('종목코드 정리: 6자리 영숫자만, 중복 제거, 최대 40개', () => {
  assert.deepEqual(cleanCodes('005930, 000660,abc,0126Z0,005930,12345'), ['005930', '000660', '0126Z0']);
  assert.equal(cleanCodes(Array.from({ length: 60 }, (_, i) => String(100000 + i)).join(',')).length, 40);
});
await t('Worker: CORS 헤더, 코드 없으면 400, 일부 실패는 failed에, 응답은 JSON', async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = async (u) => { const c = String(u).match(/stock\/(\w+)\/basic/)[1]; if (c === '000660') return { ok: false, status: 500, json: async () => ({}) }; return { ok: true, status: 200, json: async () => basic({ itemCode: c }) }; };
  try {
    const req = (q, h) => new Request('https://w.dev/' + q, { headers: h || {} });
    let r = await worker.fetch(req('?codes=005930,000660'), {}); assert.equal(r.status, 200); assert.equal(r.headers.get('Access-Control-Allow-Origin'), '*');
    let j = await r.json(); assert.equal(j.ok, true); assert.equal(j.quotes.length, 1); assert.deepEqual(j.failed, ['000660']); assert.equal(j.quotes[0].code, '005930');
    r = await worker.fetch(req(''), {}); assert.equal(r.status, 400); assert.equal((await r.json()).ok, false);
    r = await worker.fetch(new Request('https://w.dev/', { method: 'OPTIONS' }), {}); assert.equal(r.status, 204);
    r = await worker.fetch(req('?codes=005930', { Origin: 'https://evil.example' }), { ALLOW_ORIGIN: 'https://me.github.io' }); assert.equal(r.status, 403);
    r = await worker.fetch(req('?codes=005930', { Origin: 'https://me.github.io' }), { ALLOW_ORIGIN: 'https://me.github.io' }); assert.equal(r.status, 200); assert.equal(r.headers.get('Access-Control-Allow-Origin'), 'https://me.github.io');
  } finally { globalThis.fetch = orig; }
});
await t('수집 대상 자동 반영: 암호가 맞을 때만 GitHub 작업을 시작, 형식·크기·연타 검사', async () => {
  const orig = globalThis.fetch, calls = [];
  const env = { GH_TOKEN: 't', GH_REPO: 'me/repo', SYNC_PASS: 'correct-horse' }, body = '<!-- stock-manager:watchlist -->\n```json\n{"stocks":[{"code":"005930","name":"삼성전자"}]}\n```';
  let runs = [];
  globalThis.fetch = async (u, o) => { calls.push([String(u), o && o.method]); if (String(u).includes('/runs')) return { ok: true, status: 200, json: async () => ({ workflow_runs: runs }) }; return { status: 204 }; };
  try {
    let r = await syncWatchlist({}, { pass: 'x', body }, 0, { delay: 0 }); assert.equal(r.status, 503); assert.equal(r.setup, true);
    r = await syncWatchlist({ ...env, SYNC_PASS: 'short' }, { pass: 'short', body }, 0, { delay: 0 }); assert.equal(r.status, 503);
    r = await syncWatchlist(env, { pass: 'wrong', body }, 0, { delay: 0 }); assert.equal(r.status, 401); assert.equal(calls.filter((c) => c[1] === 'POST').length, 0);
    r = await syncWatchlist(env, { body }, 0, { delay: 0 }); assert.equal(r.status, 401);
    r = await syncWatchlist(env, { pass: 'correct-horse', body: '아무 글' }, 0, { delay: 0 }); assert.equal(r.status, 400);
    r = await syncWatchlist(env, { pass: 'correct-horse', body: body + 'x'.repeat(60001) }, 0, { delay: 0 }); assert.equal(r.status, 400);
    r = await syncWatchlist(env, { pass: 'correct-horse', body }, Date.parse('2026-12-10T00:00:00Z'), { delay: 0 }); assert.equal(r.status, 200); assert.equal(r.started, true);
    const post = calls.find((c) => c[1] === 'POST'); assert.ok(post[0].endsWith('/actions/workflows/watchlist-sync.yml/dispatches'));
    runs = [{ created_at: '2026-12-10T00:00:00Z' }]; r = await syncWatchlist(env, { pass: 'correct-horse', body }, Date.parse('2026-12-10T00:00:10Z'), { delay: 0 }); assert.equal(r.started, false);
    const w = await worker.fetch(new Request('https://w.dev/watchlist', { method: 'POST', body: JSON.stringify({ pass: 'nope', body }) }), { ...env }); assert.equal(w.status, 401);
    const g = await worker.fetch(new Request('https://w.dev/watchlist'), env); assert.equal(g.status, 405);
  } finally { globalThis.fetch = orig; }
});
const kst = (y, m, d, h, mi) => Date.UTC(y, m - 1, d, h - 9, mi);
await t('일봉 변환: 저장소 CSV 줄과 같은 모양, 오늘 값은 마감 뒤에만 확정', () => {
  const list = [{ localTradedAt: '2026-11-30', openPrice: '182,600', highPrice: '191,700', lowPrice: '181,000', closePrice: '191,100', accumulatedTradingVolume: '34290920' }, { localTradedAt: '2026-11-27T00:00:00', closePrice: '179,500' }];
  let r = priceRows(list, kst(2026, 11, 30, 14, 0)); assert.equal(r[0].line, '2026-11-27,179500,179500,179500,179500,0'); assert.equal(r[0].final, true); assert.equal(r[1].line, '2026-11-30,182600,191700,181000,191100,34290920'); assert.equal(r[1].final, false);
  assert.equal(priceRows(list, kst(2026, 11, 30, 15, 40))[1].final, true);
  const fl = [{ bizdate: '20261130', foreignerPureBuyQuant: '+5,140,224', organPureBuyQuant: '-1,067,230', individualPureBuyQuant: '-4,001,612' }, { bizdate: 'x' }];
  assert.deepEqual(flowRows(fl, kst(2026, 11, 30, 16, 0)), [{ d: '2026-11-30', line: '2026-11-30,5140224,-1067230,-4001612', final: false }]);
  assert.equal(flowRows(fl, kst(2026, 11, 30, 18, 0))[0].final, true);
});
const ghMock = (runs, log) => async (u, init) => { const m = (init && init.method) || 'GET'; log.push(m + ' ' + String(u).replace('https://api.github.com/repos/', '')); if (/dispatches$/.test(u)) return { status: 204, ok: true, json: async () => ({}) }; return { ok: true, status: 200, json: async () => ({ workflow_runs: runs }) }; };
await t('지금 수집: 설정 없으면 안내, 진행 중·10분 안이면 건너뜀, 아니면 GitHub 실행', async () => {
  const orig = globalThis.fetch, env = { GH_TOKEN: 't', GH_REPO: 'o/r' }, now = kst(2026, 11, 30, 19, 5), log = [];
  try {
    assert.equal((await startCollect({}, now)).setup, true);
    globalThis.fetch = ghMock([{ id: 1, status: 'in_progress', created_at: new Date(now - 3600000).toISOString() }], log); let r = await startCollect(env, now); assert.equal(r.started, false); assert(/진행 중/.test(r.reason));
    globalThis.fetch = ghMock([{ id: 1, status: 'completed', conclusion: 'success', created_at: new Date(now - 5 * 60000).toISOString() }], log); r = await startCollect(env, now); assert.equal(r.started, false);
    log.length = 0; globalThis.fetch = ghMock([{ id: 1, status: 'completed', conclusion: 'success', created_at: new Date(kst(2026, 11, 30, 16, 0)).toISOString() }], log);
    r = await startCollect(env, now); assert.equal(r.started, true); assert.deepEqual(log, ['GET o/r/actions/workflows/collect.yml/runs?per_page=1', 'POST o/r/actions/workflows/collect.yml/dispatches']);
    globalThis.fetch = ghMock([{ id: 1, status: 'completed', conclusion: 'success', created_at: new Date(kst(2026, 11, 30, 20, 50)).toISOString() }], log); r = await startCollect(env, kst(2026, 11, 30, 22, 5), { cron: true }); assert.equal(r.started, false, '예약: 오늘 20:40 뒤 성공했으면 건너뜀');
    globalThis.fetch = ghMock([{ id: 1, status: 'completed', conclusion: 'success', created_at: new Date(kst(2026, 11, 27, 19, 0)).toISOString() }], log); assert.equal((await startCollect(env, now, { cron: true })).started, true);
    { const bodies = []; globalThis.fetch = async (u, init) => { if (/dispatches$/.test(u)) { bodies.push(init.body); return { status: 204, ok: true, json: async () => ({}) }; } return { ok: true, status: 200, json: async () => ({ workflow_runs: [{ id: 1, status: 'completed', conclusion: 'success', created_at: new Date(now - 5 * 60000).toISOString() }] }) }; };
      r = await startCollect(env, now, { codes: ['005930'] }); assert.equal(r.started, true, '종목별은 5분 전 수집이 있어도 시작(2분 간격)'); assert.deepEqual(JSON.parse(bodies[0]), { ref: 'main', inputs: { codes: '005930' } });
      const res = await worker.fetch(new Request('https://w.example/collect?codes=005930,bad,000660', { method: 'POST' }), env); assert.equal((await res.json()).started, true); assert.deepEqual(JSON.parse(bodies[1]).inputs, { codes: '005930,000660' }); }
    globalThis.fetch = async () => ({ ok: false, status: 401, json: async () => ({}) }); await assert.rejects(startCollect(env, now), /GH_TOKEN/);
  } finally { globalThis.fetch = orig; }
});
await t('Worker 경로: /bars, /collect(POST만), /collect/status, 예약 실행', async () => {
  const orig = globalThis.fetch, log = [];
  try {
    globalThis.fetch = async (u) => { u = String(u); log.push(u); if (u.includes('/daily-prices/')) return { ok: true, status: 200, json: async () => ({ items: [{ tradingDateKst: '2026-11-27', closingPrice: '999', regularMarketClosingPrice: '100' }, { tradingDateKst: '2026-11-26', closingPrice: '999', regularMarketClosingPrice: null }] }) }; if (u.includes('/price')) return { ok: true, status: 200, json: async () => [{ localTradedAt: '2026-11-27', closePrice: '100' }] }; if (u.includes('/trend')) return { ok: true, status: 200, json: async () => [{ bizdate: '20261127', foreignerPureBuyQuant: '1', organPureBuyQuant: '2', individualPureBuyQuant: '-3' }] }; return ghMock([{ id: 9, status: 'completed', conclusion: 'success', created_at: '2026-11-27T10:00:00Z', html_url: 'h' }], [])(u); };
    let r = await worker.fetch(new Request('https://w.dev/bars?codes=005930&idx=KOSPI,EVIL&n=3'), {}); let j = await r.json();
    assert.equal(j.ok, true); assert.equal(j.bars.length, 2); const s = j.bars.find((b) => b.code === '005930'); assert.equal(s.p.length, 1); assert.equal(j.basis, 'krx'); assert.equal(s.p[0].line, '2026-11-27,100,100,100,100,0'); assert.equal(s.f[0].line, '2026-11-27,1,2,-3');
    assert(log.some((u) => u.endsWith('/api/index/KOSPI/price?pageSize=3&page=1'))); assert(!log.some((u) => u.includes('EVIL')));
    assert.equal((await worker.fetch(new Request('https://w.dev/bars'), {})).status, 400);
    assert.equal((await worker.fetch(new Request('https://w.dev/collect'), { GH_TOKEN: 't', GH_REPO: 'o/r' })).status, 405);
    j = await (await worker.fetch(new Request('https://w.dev/collect', { method: 'POST' }), {})).json(); assert.equal(j.setup, true);
    j = await (await worker.fetch(new Request('https://w.dev/collect/status'), { GH_TOKEN: 't', GH_REPO: 'o/r' })).json(); assert.equal(j.run.id, 9); assert.equal(j.run.url, 'h');
    const r2 = await worker.fetch(new Request('https://w.dev/collect', { method: 'POST' }), { GH_TOKEN: 't', GH_REPO: 'o/r' }); assert.equal(r2.headers.get('Access-Control-Allow-Methods'), 'GET, POST, OPTIONS'); assert.equal((await r2.json()).started, true);
    let waited = null; await worker.scheduled({}, { GH_TOKEN: 't', GH_REPO: 'o/r' }, { waitUntil: (p) => { waited = p; } }); assert.equal((await waited).ok, true);
  } finally { globalThis.fetch = orig; }
});
console.log(ok + ' passed');
