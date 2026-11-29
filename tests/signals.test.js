const assert = require('assert');
const { computeSignals, bodyOf } = require('../tools/signals.js');
let ok = 0; const t = (n, f) => { try { f(); ok++; console.log('✓', n); } catch (e) { console.log('✗', n, e.message); process.exitCode = 1; } };
// 거래량 1주 이상이면 매수하는 단순 전략 2개로 계산 경로와 알림 본문을 확인
const mkCsv = (closes) => 'date,open,high,low,close,volume\n' + closes.map((c, i) => `2025-01-${String(i + 1).padStart(2, '0')},${c},${c},${c},${c},${i === closes.length - 1 ? 1000 : 1}`).join('\n') + '\n';
const mkEx = (id, n) => ({ id, name: id, mk: () => { const SM = require('../core.js'); const c = SM.blankCfg(); c.qtyMode = 'amount'; c.qty = 1000000; c.entries = { mode: 'AND', conds: [{ type: 'vol', n }] }; c.exits = { mode: 'OR', conds: [{ type: 'avgPct', dir: 'up', pct: 5 }] }; return c; } });
t('신호 계산: 마지막 날 조건이 참인 종목만, 겹친 전략 수 순, 수량은 금액÷종가', () => {
  const stocks = [{ code: 'A', name: 'A사', csv: mkCsv([100, 100, 100, 100, 100]) }, { code: 'B', name: 'B사', csv: mkCsv([100, 100, 100, 100, 100]).replace(/,1\n/g, ',1\n') }];
  const r = computeSignals(stocks, { examples: [mkEx('s1', 500), mkEx('s2', 900), mkEx('s3', 5000)] });
  assert.equal(r.date, '2025-01-05'); assert.equal(r.hits.length, 2); assert.deepEqual(r.hits[0].strategies, ['s1', 's2']); assert.equal(r.hits[0].qty, 10000);
  assert.equal(bodyOf(r, 3, 10).count, 0); const b = bodyOf(r, 2, 1); assert.equal(b.count, 1); assert.ok(/A사/.test(b.text) && /매도 신호는 앱/.test(b.text));
});
console.log(ok + ' passed');
