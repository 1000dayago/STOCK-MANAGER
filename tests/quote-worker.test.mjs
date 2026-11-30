import assert from 'assert';
import worker, { parseNaverBasic, cleanCodes } from '../tools/quote-worker.mjs';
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
console.log(ok + ' passed');
