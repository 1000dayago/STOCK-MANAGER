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
t('같은 기준일 신호는 알림을 다시 만들지 않음(아침 보완 수집 때 중복 방지), 강제 알림은 예외', () => {
  const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sig-')); fs.mkdirSync(path.join(root, 'data/prices'), { recursive: true });
  const rows = ['date,open,high,low,close,volume'].concat(Array.from({ length: 60 }, (_, i) => `2025-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')},100,101,99,100,1000`)).join('\n') + '\n';
  fs.writeFileSync(path.join(root, 'data/watchlist.json'), JSON.stringify({ stocks: [{ code: 'A00001', name: 'A' }] })); fs.writeFileSync(path.join(root, 'data/prices/A00001.csv'), rows);
  const run = (extra) => cp.execFileSync('node', [path.join(__dirname, '..', 'tools/signals.js')], { env: Object.assign({}, process.env, { SIGNALS_ROOT: root, MIN_HITS: '1' }, extra), encoding: 'utf8' });
  const o1 = run({}); assert.ok(!/이미 알렸으므로/.test(o1), o1); // 처음: 이전 기준일 없음
  const o2 = run({}); assert.ok(/이미 알렸으므로/.test(o2), o2); // 같은 기준일 → 알림 건너뜀
  const o3 = run({ FORCE_NOTIFY: '1' }); assert.ok(!/이미 알렸으므로/.test(o3), o3); // 강제(수동 실행)는 다시 알림
});
t('넓은 종목 후보(tools/cand.js): 마지막 날 매수 규칙이 참이면 매수, 시뮬레이션 보유분은 보유 기간이 지나면 매도 후보', () => {
  const { computeCand, loadData } = require('../tools/cand.js'), SM = require('../core.js');
  const csv = (n, vol) => 'date,open,high,low,close,volume\n' + Array.from({ length: n }, (_, i) => { const d = new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString().slice(0, 10); return `${d},100,101,99,100,${vol(i)}`; }).join('\n') + '\n';
  const L = (t, o) => Object.assign({ type: t }, o);
  const ex = { id: 'x', mk: () => { const c = SM.blankCfg(); Object.assign(c, { qtyMode: 'amount', qty: 100000, maxLots: 1 }); const e = [L('vol', { n: 1 })]; c.entries = { mode: 'AND', conds: e, expr: { op: 'AND', items: e } }; const x = [L('holdDays', { n: 5 })]; c.exits = { mode: 'OR', conds: x, expr: { op: 'OR', items: x } }; return c; } };
  const a = loadData(csv(80, (i) => (i === 79 ? 1000 : 0)), ''), b = loadData(csv(80, (i) => (i === 73 ? 1000 : 0)), '');
  const r = computeCand([{ code: 'A00001', name: 'A', data: a }, { code: 'B00001', name: 'B', data: b }], { examples: [ex] });
  assert.equal(r.date, a.d[79]); assert.deepEqual(r.strategies.x.b, [['A00001', 1000]]); // 10만 원 ÷ 100원
  assert.equal(r.strategies.x.s.length, 1); assert.equal(r.strategies.x.s[0][0], 'B00001'); assert.ok(/보유/.test(r.strategies.x.s[0][3])); assert.equal(r.stocks.A00001[0], 'A');
});
t('신호 성적표: 같은 전략·종목은 10일 안에 한 번만 기록, 다음 거래일 시가(슬리피지 포함)로 5·10·20거래일 뒤 채점', () => {
  const sc = require('../tools/scorecard.js'), d = []; let dt = Date.UTC(2025, 0, 1); for (let i = 0; i < 40; i++) { d.push(new Date(dt).toISOString().slice(0, 10)); dt += 86400000; }
  const data = { d, o: d.map((_, i) => 100 + i), c: d.map((_, i) => 100 + i), h: d.map((_, i) => 101 + i), l: d.map((_, i) => 99 + i) };
  const rec = { v: 1, since: '', signals: [] }, all = (date, ids) => ({ date, strategies: Object.fromEntries(ids.map((id) => [id, { b: [['A', 1]], s: [] }])), stocks: { A: ['A사', 100, date] } });
  assert.equal(sc.record(rec, all(d[0], ['x', 'y'])), 2); assert.equal(sc.record(rec, all(d[3], ['x'])), 0, '10일 안 중복 없음'); assert.equal(sc.record(rec, all(d[12], ['x'])), 1);
  sc.record(rec, all(d[30], ['z']));
  const sum = sc.summarize(rec, [{ code: 'A', data }]), r0 = data.c[5] / (data.o[1] * 1.002) - 1;
  assert.equal(sum.strategies.x.h5.n, 2); assert.equal(sum.strategies.x.h20.n, 2);
  assert.ok(Math.abs(sum.strategies.y.h5.avg - +r0.toFixed(4)) < 1e-9, '다음 거래일 시가 + 슬리피지 기준'); assert.equal(sum.strategies.y.h5.win, 1);
  assert.equal(sum.strategies.z.h5.n, 1); assert.ok(!sum.strategies.z.h10, '10거래일이 아직 지나지 않은 신호는 채점하지 않음');
  assert.equal(sum.strategies.x.h5.ex, 0, '종목이 하나뿐이면 시장과 같음'); assert.equal(sum.strategies.x.h5.beat, 0);
});
t('신호 성적표 시장 비교: 같은 날 전체 종목을 똑같이 산 평균과의 차이, 그날 거래가 없거나 기간이 안 찬 종목은 평균에서 뺌', () => {
  { const { recentOf } = require('../tools/scorecard.js'), cal = Array.from({ length: 30 }, (_, i) => `2026-01-${String(i + 1).padStart(2, '0')}`), s = { since: cal[2], signals: [[cal[2], 'a', 'X', 1], [cal[12], 'a', 'Y', 1], [cal[29], 'b', 'X', 1]] };
    assert.deepEqual(recentOf(s, cal), { from: cal[10], to: cal[29], days: 20, n: { a: 1, b: 1 } }); assert.equal(recentOf(s, cal.slice(0, 5)).days, 3); assert.equal(recentOf({ since: '', signals: [] }, cal), null); }
  const sc = require('../tools/scorecard.js'), d = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)), mk = (r, a = 0, b = 12) => ({ d: d.slice(a, b), o: d.slice(a, b).map(() => 100), c: d.slice(a, b).map(() => 100 * (1 + r)) });
  const st = [{ code: 'A', data: mk(0.1) }, { code: 'B', data: mk(-0.02) }, { code: 'C', data: mk(5, 3) }, { code: 'D', data: mk(5, 0, 4) }];
  const q = sc.summarize({ since: d[0], signals: [[d[0], 'x', 'A', 1], [d[1], 'x', 'B', 1], [d[1], 'y', 'A', 1]] }, st), v = (r) => (1 + r) / 1.002 - 1, m = (v(0.1) + v(-0.02)) / 2, x = q.strategies.x.h5;
  assert.equal(x.n, 2); assert.equal(x.days, 2); assert.equal(x.beat, 0.5); assert.equal(x.mkt, +m.toFixed(4)); assert.equal(x.ex, 0); assert.equal(q.strategies.y.h5.ex, +(v(0.1) - m).toFixed(4)); assert.equal(q.total.h5.n, 3); assert(!x.h20);
});
console.log(ok + ' passed');
t('외국인·기관 순매수 순위 재료(tools/rank.js): 순매수 수량 × 그날 종가를 1·5·20거래일로 합산, 종가 없는 날은 제외', () => {
  const { rankOf, computeRank } = require('../tools/rank.js');
  const px = [['2026-12-01', 0, 0, 0, 100, 1], ['2026-12-02', 0, 0, 0, 110, 1], ['2026-12-03', 0, 0, 0, 120, 1]];
  const fl = [['2026-12-01', '10', '-5', '0'], ['2026-12-02', '20', '5', '0'], ['2026-12-03', '-10', '30', '0'], ['2026-12-04', '99', '99', '0']];
  const r = rankOf(px, fl); assert.equal(r.date, '2026-12-03'); assert.equal(r.f1, -1200); assert.equal(r.i1, 3600); assert.equal(r.f5, 10 * 100 + 20 * 110 - 10 * 120); assert.equal(r.i5, -500 + 550 + 3600, '종가가 없는 12-04는 제외');
  assert.equal(rankOf([], fl), null); assert.equal(rankOf(px, []), null);
  const all = computeRank([{ code: '000001', name: 'A', market: 'KOSPI', px, fl }, { code: '000002', px: [], fl: [] }], new Date('2026-12-09T00:00:00Z'));
  assert.equal(all.stocks.length, 1); assert.equal(all.stocks[0].n, 'A'); assert.equal(all.date, '2026-12-03');
});
