const assert = require('assert');
const SM = require('../core.js'); require('../backtest.js'); require('../paper-auto.js'); require('../review.js'); require('../data.js'); require('../chart-stock.js');
const S = SM.DEFAULT_SETTINGS();
let ok = 0; const t = (name, fn) => { try { fn(); ok++; console.log('✓', name); } catch (e) { console.log('✗', name, e.message); process.exitCode = 1; } };
const approx = (a, b, e = 1e-6) => assert(Math.abs(a - b) < e, `${a} != ${b}`);

t('초과수익(20·60일, β 조정·업종)과 상대강도', () => {
  const d = [], c = [], ic = [], sc = [];
  for (let i = 0; i < 300; i++) { d.push(`2025-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`); const m = 1000 * (1 + 0.001 * i + 0.01 * Math.sin(i)); ic.push(m); c.push(100 * Math.pow(m / 1000, 1.5)); sc.push(50 + i * 0.1); }
  const x = SM.chartExcess({ d, c }, { d, c: ic }, { d, c: sc }, [20, 60, 999]);
  assert.equal(x.rows.length, 2); approx(x.beta, 1.5, 0.02);
  const r = x.rows[0]; approx(r.sr, c[299] / c[279] - 1); approx(r.mkt.ex, (r.sr - (ic[299] / ic[279] - 1)) * 100); approx(r.mkt.exB, (r.sr - x.beta * r.mkt.ir) * 100); approx(r.sec.ex, (r.sr - (sc[299] / sc[279] - 1)) * 100);
  assert.equal(SM.chartExcess({ d, c }, null, null).rows[0].mkt, null);
  const rs = SM.chartRelStrength([10, 11, 12], [100, 100, 120], 0, 2); approx(rs[0], 0); approx(rs[1], 10); approx(rs[2], 0);
});
t('삼성 예시: 1번 10주@60000, 2번 20주@40000, 평단', () => {
  const st = SM.newStock({ name: '삼성', market: 'KR' });
  SM.addLot(st, { date: '2026-10-01', qty: 10, price: 60000, fee: 0 }, S);
  SM.addLot(st, { date: '2026-10-20', qty: 20, price: 40000, fee: 0 }, S);
  const sm = SM.stockSummary(st, S);
  assert.equal(sm.qty, 30); approx(sm.avg, 46666.6667, 1e-3);
  // 10주를 100000원에 팔기 - 1번 / 2번 / 평단
  const mk = (lotId, q) => SM.computeSale(st, [{ lotId, qty: q }], { price: 100000, date: '2026-11-01', sellFee: 0, tax: 0 }, S);
  approx(mk(st.lots[0].id, 10).pnlKRW, 400000); approx(mk(st.lots[0].id, 10).retKRW, 0.6667, 1e-3);
  approx(mk(st.lots[1].id, 10).pnlKRW, 600000); approx(mk(st.lots[1].id, 10).retKRW, 1.5, 1e-9);
  const pro = SM.allocate(st, 10, 'pro');
  const lines = Object.entries(pro).map(([lotId, qty]) => ({ lotId, qty }));
  assert.equal(lines.reduce((a, l) => a + l.qty, 0), 10); // 3주(1번)+7주(2번): 정수 주 단위 배분
  assert.deepEqual(lines.map((l) => l.qty).sort(), [3, 7]);
  approx(SM.computeSale(st, lines, { price: 100000, sellFee: 0, tax: 0 }, S).pnlKRW, 3 * 40000 + 7 * 60000);
});
t('수수료/세금 자동 계산 및 부분매도 후 잔여', () => {
  const st = SM.newStock({ name: 'A', market: 'KR' });
  const lot = SM.addLot(st, { qty: 100, price: 10000 }, S); // 수수료 자동 = 150
  approx(lot.fee, 150);
  const c = SM.computeSale(st, [{ lotId: lot.id, qty: 40 }], { price: 12000, date: '2026-11-01' }, S);
  approx(c.sellFee, 40 * 12000 * 0.00015); approx(c.tax, 40 * 12000 * 0.002);
  approx(c.pnlLocal, 40 * 12000 - c.sellFee - c.tax - (40 * 10000 + 60));
  SM.recordSale(st, c);
  approx(SM.lotRem(st, lot), 60);
  assert.throws(() => SM.updateLot(st, lot.id, { qty: 30, price: 10000 }, S));
  assert.throws(() => SM.deleteLot(st, lot.id));
  assert.throws(() => SM.splitLot(st, lot.id, 10));
});
t('병합/분리/복원', () => {
  const st = SM.newStock({ name: 'B', market: 'KR' });
  const a = SM.addLot(st, { qty: 10, price: 60000, fee: 0 }, S), b = SM.addLot(st, { qty: 20, price: 40000, fee: 0 }, S);
  const m = SM.mergeLots(st, [a.id, b.id]);
  assert.equal(m.qty, 30); approx(m.price, 46666.6667, 1e-3); assert.equal(st.lots.length, 1);
  SM.unmergeLot(st, m.id); assert.equal(st.lots.length, 2);
  const m2 = SM.mergeLots(st, st.lots.map((l) => l.id));
  const nl = SM.splitLot(st, m2.id, 12);
  assert.equal(nl.qty, 12); assert.equal(st.lots.find((l) => l.id === m2.id).qty, 18);
});
t('해외주식 환율 손익', () => {
  const st = SM.newStock({ name: 'AAPL', market: 'US' });
  const lot = SM.addLot(st, { qty: 10, price: 100, fx: 1300, fee: 0 }, S);
  const c = SM.computeSale(st, [{ lotId: lot.id, qty: 10 }], { price: 110, fx: 1400, sellFee: 0, tax: 0 }, S);
  approx(c.pnlLocal, 100); approx(c.pnlKRW, 10 * 110 * 1400 - 10 * 100 * 1300);
});
t('손익 리포트 + 해외 세금 추정', () => {
  const state = SM.newState(); const st = SM.newStock({ name: 'AAPL', market: 'US' }); state.stocks.push(st);
  const lot = SM.addLot(st, { qty: 100, price: 100, fx: 1300, fee: 0 }, S);
  SM.recordSale(st, SM.computeSale(st, [{ lotId: lot.id, qty: 100 }], { price: 200, fx: 1400, date: '2026-05-10', sellFee: 0, tax: 0 }, S));
  const r = SM.pnlReport(state, { group: 'month' });
  assert.equal(r.groups.length, 1); approx(r.total.pnlKRW, 100 * 200 * 1400 - 100 * 100 * 1300);
  approx(r.usTax[0].tax, (r.usTax[0].pnlKRW - 2500000) * 0.22);
});
t('계산기', () => {
  approx(SM.avgCalc({ baseQty: 10, baseAvg: 60000, buys: [{ qty: 20, price: 40000 }] }).avg, 46666.6667, 1e-3);
  assert.equal(SM.qtyForTarget({ baseQty: 10, baseAvg: 60000, target: 50000, price: 40000 }).qty, 10 * 10000 / 10000);
  assert(!SM.qtyForTarget({ baseQty: 10, baseAvg: 60000, target: 50000, price: 55000 }).ok);
});
t('CSV 파싱 (한글/영문/내림차순/쉼표 숫자)', () => {
  const csv = '날짜,시가,고가,저가,종가,거래량\n2025.01.07,"1,100","1,200","1,000","1,150","1,200,000"\n2025.01.06,1000,1100,900,1050,800000\n2025.01.03,1000,1000,1000,1000,1\n2025.01.02,1,1,1,1,1\n2025.01.01,1,1,1,1,1';
  const r = SM.parseOHLCV(csv); assert(r.data, r.error);
  assert.equal(r.data.d[0], '2025-01-01'); assert.equal(r.data.c[4], 1150); assert.equal(r.data.v[4], 1200000);
  const y = SM.parseOHLCV('Date,Open,High,Low,Close,Adj Close,Volume\n2024-01-02,10,12,9,11,5.5,100\n2024-01-03,10,12,9,11,5.5,100\n2024-01-04,10,12,9,11,5.5,100\n2024-01-05,10,12,9,11,5.5,100\n2024-01-08,10,12,9,11,5.5,100');
  approx(y.data.c[0], 5.5); approx(y.data.o[0], 5);
  assert(SM.parseOHLCV('a,b\n1,2').error);
});
function synth(n, seed = 1) {
  let x = seed, p = 10000; const d = { d: [], o: [], h: [], l: [], c: [], v: [], hasVol: true, hasHL: true };
  const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
  const dt = new Date('2024-01-01');
  for (let i = 0; i < n; i++) {
    const o = p; p = Math.max(100, p * (1 + (rnd() - 0.48) * 0.04)); const c = p;
    dt.setDate(dt.getDate() + 1);
    d.d.push(dt.toISOString().slice(0, 10)); d.o.push(o); d.c.push(c); d.h.push(Math.max(o, c) * 1.01); d.l.push(Math.min(o, c) * 0.99); d.v.push(Math.floor(rnd() * 2000000));
  }
  return d;
}
const mk = (entries, exits, extra = {}) => Object.assign(SM.blankCfg(), { entries: { mode: 'AND', conds: entries }, exits: { mode: 'OR', conds: exits } }, extra);
const check = (name, r) => {
  assert(!r.error, name + ' ' + r.error);
  const s = r.summary;
  approx(s.total, s.realized + s.unrealized, 1e-6);
  approx(r.trades.reduce((a, x) => a + x.pnl, 0), s.realized, 1e-6);
  assert.equal(s.buyCount, s.closed + s.open);
  console.log('   ', name, 'buys', s.buyCount, 'closed', s.closed, 'total', Math.round(s.total), 'bh', s.bh && Math.round(s.bh.pnl));
};
t('백테스트: 여러 조건 실행 / 정합성', () => {
  const data = synth(400);
  data.frgn = data.d.map((_, i) => (i % 7 < 3 ? 200000 : -150000)); data.inst = data.d.map((_, i) => (i % 5 < 2 ? 50000 : -20000));
  const cases = {
    거래량: mk([{ type: 'vol', n: 1000000 }], []),
    이평교차: mk([{ type: 'maCross', ma: 'sma', s: 5, l: 20, dir: 'up' }], [{ type: 'maCross', ma: 'sma', s: 5, l: 20, dir: 'down' }]),
    EMA교차: mk([{ type: 'maCross', ma: 'ema', s: 12, l: 26, dir: 'up' }], [{ type: 'maCross', ma: 'ema', s: 12, l: 26, dir: 'down' }]),
    볼린저: mk([{ type: 'bb', n: 20, k: 2, band: 'lower', basis: 'close' }], [{ type: 'bb', n: 20, k: 2, band: 'upper', basis: 'close' }]),
    RSI: mk([{ type: 'rsi', n: 14, op: 'lte', v: 35 }], [{ type: 'rsi', n: 14, op: 'gte', v: 65 }]),
    MACD: mk([{ type: 'macd', s: 12, l: 26, sig: 9, dir: 'up' }], [{ type: 'macd', s: 12, l: 26, sig: 9, dir: 'down' }]),
    신고가: mk([{ type: 'breakout', n: 20, dir: 'high' }], [{ type: 'trail', pct: 8 }]),
    분할매수: mk([{ type: 'dropLast', pct: 5, basis: 'last', first: 'yes' }], [{ type: 'avgPct', dir: 'up', pct: 4 }]),
    수급: mk([{ type: 'flow', who: 'frgn', dir: 'buy', mode: 'streak', n: 3 }], [{ type: 'tp', pct: 5 }, { type: 'sl', pct: 5 }]),
    수급AND: mk([{ type: 'flow', who: 'both', dir: 'buy', mode: 'day', v: 10000 }, { type: 'maState', ma: 'sma', s: 5, l: 20, dir: 'above' }], [{ type: 'holdDays', n: 10 }]),
  };
  for (const [k, c] of Object.entries(cases)) check(k, SM.runBacktest(data, c, S));
});
t('백테스트: 수급 데이터 없으면 안내 / 거래량 없으면 안내', () => {
  const data = synth(100);
  assert(/수급 데이터/.test(SM.runBacktest(data, mk([{ type: 'flow', who: 'frgn', dir: 'buy', mode: 'day', v: 1 }], []), S).error));
  assert(/매수 조건/.test(SM.runBacktest(data, mk([], []), S).error));
});
t('매수 신호: 외국인·기관 동시 순매수 + 거래량이 전일보다 높을 때', () => {
  const d = { d: [], o: [], h: [], l: [], c: [], v: [], frgn: [], inst: [], hasVol: true, hasHL: true, flowUnit: 'shares' };
  const rows = [[100, 100, 5, 5], [100, 150, 5, 5], [100, 120, 5, -5], [100, 200, -5, 5], [100, 210, 5, 5], [100, 210, 5, 5]]; // 종가, 거래량, 외국인, 기관
  const dt = new Date('2024-02-01'); rows.forEach(([c, v, f, i]) => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); d.o.push(c); d.h.push(c); d.l.push(c); d.c.push(c); d.v.push(v); d.frgn.push(f); d.inst.push(i); });
  const cfg = mk([{ type: 'flow', who: 'both', dir: 'buy', mode: 'day', v: 1, n: 3 }, { type: 'volPrev', x: 1 }], [], { fill: 'close', qty: 10, growth: 1 });
  const r = SM.runBacktest(d, cfg, S);
  assert.deepEqual(r.buys.map((b) => d.d[b.i]), [d.d[1], d.d[4]]); // 2일째(거래량 100→150, 둘 다 순매수), 5일째(200→210). 3일째는 기관 순매도, 4일째는 외국인 순매도, 6일째는 거래량 같음(210→210)
  const r2 = SM.runBacktest(d, mk([{ type: 'volPrev', x: 1.3 }], [], { fill: 'close', qty: 1, growth: 1 }), S); assert.deepEqual(r2.buys.map((b) => d.d[b.i]), [d.d[1], d.d[3]]); // 150/100=1.5배, 200/120=1.67배(1.3배 초과)
});
t('이동평균선 방향(상승 중) 조건', () => {
  const px = [10, 10, 10, 10, 10, 11, 12, 13, 14, 15, 14, 13, 12, 11, 10, 9, 8]; // 오르다가 내림
  const d = { d: [], o: px.slice(), h: px.slice(), l: px.slice(), c: px.slice(), v: px.map(() => 1000), hasVol: true, hasHL: true }, dt = new Date('2024-03-01'); px.forEach(() => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); });
  const up = SM.runBacktest(d, mk([{ type: 'maSlope', ma: 'sma', n: 3, k: 1, dir: 'up' }], [], { fill: 'close', qty: 1, growth: 1 }), S), down = SM.runBacktest(d, mk([{ type: 'maSlope', ma: 'sma', n: 3, k: 1, dir: 'down' }], [], { fill: 'close', qty: 1, growth: 1 }), S);
  const upDays = up.buys.map((b) => b.i), dnDays = down.buys.map((b) => b.i), sma3 = SM.sma(px, 3);
  assert(upDays.length > 0 && dnDays.length > 0); assert(upDays.every((i) => sma3[i] > sma3[i - 1])); assert(dnDays.every((i) => sma3[i] < sma3[i - 1])); assert(upDays.every((i) => !dnDays.includes(i)));
  assert(upDays.includes(5) && !upDays.includes(2) && !dnDays.includes(5)); assert(Math.max(...upDays) <= 10 && Math.min(...dnDays) >= 11); // 3일 평균은 10일째까지 올라가고 11일째부터 내려감
});
t('매도: 데드크로스(5·15일)이면서 30일선이 하락 중일 때만(AND)', () => {
  const px = []; for (let i = 0; i < 80; i++) px.push(100 + 12 * Math.sin(i / 5) + (i < 40 ? i * 0.5 : 20 - (i - 40) * 0.5)); // 오르다가 내림(진동 포함)
  const d = { d: [], o: px.slice(), h: px.slice(), l: px.slice(), c: px.slice(), v: px.map(() => 1000), hasVol: true, hasHL: true }, dt = new Date('2024-05-01'); px.forEach(() => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); });
  const cross = { type: 'maCross', ma: 'sma', s: 5, l: 15, dir: 'down' }, slope = { type: 'maSlope', ma: 'sma', n: 30, k: 5, dir: 'down' };
  const buy = [{ type: 'dropLast', pct: 2, basis: 'last', first: 'yes' }];
  const a = SM.runBacktest(d, Object.assign(mk(buy, [cross], { fill: 'close', qty: 1, growth: 1 })), S);
  const both = Object.assign(mk(buy, [cross, slope], { fill: 'close', qty: 1, growth: 1 })); both.exits.mode = 'AND';
  const b = SM.runBacktest(d, both, S);
  const m30 = SM.sma(px, 30), s5 = SM.sma(px, 5), l15 = SM.sma(px, 15);
  assert(a.cycles.length > 0 && b.cycles.length > 0); assert(a.cycles.length >= b.cycles.length, '조건이 더 붙으면 청산이 같거나 줄어듦');
  for (const cy of b.cycles) { const i = cy.endIdx; assert(s5[i - 1] >= l15[i - 1] && s5[i] < l15[i], '데드크로스 날'); assert(m30[i] < m30[i - 5], '30일선이 5일 전보다 낮음'); }
});
t('액면분할·병합 보정: 감지·가격/거래량/수급(주) 보정, 정상 등락은 건드리지 않음', () => {
  // 가격 100(1/2 분할 아님) → 3일째에 50:1 분할 → 1/50 가격, 거래량 50배
  const mkd = (rows, unit) => { const d = { d: [], o: [], h: [], l: [], c: [], v: [], frgn: [], hasVol: true, hasHL: true, flowUnit: unit || 'shares' }, dt = new Date('2024-06-01'); rows.forEach(([c, v, f]) => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); d.o.push(c); d.h.push(c); d.l.push(c); d.c.push(c); d.v.push(v); d.frgn.push(f); }); return d; };
  const d = mkd([[2500000, 100, 10], [2600000, 110, 20], [52000, 5500, 1000], [53000, 5000, 900]]);
  const ev = SM.detectSplits(d); assert.deepEqual(ev.map((e) => [e.i, e.factor]), [[2, 50]]);
  const r = SM.adjustSplits(d); assert.deepEqual(r.events, [{ date: d.d[2], factor: 50 }]);
  assert.deepEqual(r.data.c.map((x) => Math.round(x)), [50000, 52000, 52000, 53000]); assert.deepEqual(r.data.v.map((x) => Math.round(x)), [5000, 5500, 5500, 5000]); assert.deepEqual(r.data.frgn, [500, 1000, 1000, 900]); // 분할 전 수급(주)은 50배
  assert.equal(d.c[0], 2500000); assert.equal(r.data.splitAdjusted, true); assert.equal(SM.adjustSplits(r.data).data, r.data); // 원본 그대로, 이미 보정한 것은 다시 보정하지 않음
  // 수급이 금액(원) 단위면 그대로, 병합(2:1 병합 = 가격 2배)도 감지, 정상 급등락(+29%)은 무시
  const k2 = SM.adjustSplits(mkd([[10000, 100, 5], [1000, 1100, 5]], 'krw')); assert.equal(k2.events.length, 1); assert.deepEqual(k2.data.frgn, [5, 5]); assert.deepEqual(k2.data.c, [1000, 1000]); // 10배 분할: 가격은 보정, 수급이 금액(원) 단위면 그대로
  const mg = SM.detectSplits(mkd([[1000, 1000, 1], [2050, 450, 1], [2100, 500, 1]])); assert.deepEqual(mg.map((e) => [e.i, +e.factor.toFixed(2)]), [[1, 0.5]]);
  assert.equal(SM.detectSplits(mkd([[1000, 100, 1], [1290, 300, 1], [1000, 100, 1]])).length, 0); // 상한가(+29%)·하한가는 정상
  assert.equal(SM.detectSplits(mkd([[1000, 100, 1], [100, 90, 1], [101, 95, 1]])).length, 0); // 거래량이 늘지 않은 90% 폭락은 분할이 아니라 이상 데이터로 보고 건드리지 않음
});
t('안전장치: 손절(평단 −N%)은 사이클을 손실로 청산하고 최대 매수 횟수가 매수를 막음', () => {
  const px = [100, 100, 90, 80, 70, 60, 50, 50, 50]; // 계속 하락
  const d = { d: [], o: px.slice(), h: px.slice(), l: px.slice(), c: px.slice(), v: px.map(() => 1000), hasVol: true, hasHL: true }, dt = new Date('2024-07-01'); px.forEach(() => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); });
  const base = (x) => mk([{ type: 'dropLast', pct: 5, basis: 'last', first: 'yes' }], [{ type: 'avgPct', dir: 'up', pct: 5 }].concat(x), { fill: 'close', qty: 10, growth: 2 });
  const free = SM.runBacktest(d, base([]), S), sl = SM.runBacktest(d, base([{ type: 'avgPct', dir: 'down', pct: 20 }]), S), lim = SM.runBacktest(d, Object.assign(base([]), { maxLots: 3 }), S);
  assert(free.openCycle && free.openCycle.lots >= 5, '손절·한도 없이 하락장에서는 계속 사 들어감'); assert(sl.cycles.length >= 1 && sl.cycles[0].realized < 0, '손절로 손실 청산'); assert(sl.cycles[0].ret < 0);
  assert(sl.cycleStats.maxInvest < free.cycleStats.maxInvest + free.openCycle.peakInv, '손절하면 투입이 더 커지기 전에 끊김'); assert(lim.cycleStats.maxLots <= 3 && (lim.openCycle ? lim.openCycle.lots : 0) <= 3, '최대 3회');
});
t('조건식(트리): AND/OR 묶음·빈 묶음 무시·엔진 평가·신호 진단', () => {
  const L = (type, extra) => Object.assign({ type }, extra || {});
  const a = L('vol', { n: 1500 }), b = L('change', { op: 'gte', v: 2 }), c = L('volPrev', { x: 1 });
  const ok = new Set([a, b, c]), val = { a: true, b: false, c: true }, f = (x) => (x === a ? val.a : x === b ? val.b : val.c);
  assert.equal(SM.evalExpr({ op: 'AND', items: [a, b] }, f, ok), false); assert.equal(SM.evalExpr({ op: 'OR', items: [a, b] }, f, ok), true);
  assert.equal(SM.evalExpr({ op: 'OR', items: [{ op: 'AND', items: [a, b] }, c] }, f, ok), true); // (a and b) or c
  assert.equal(SM.evalExpr({ op: 'AND', items: [{ op: 'OR', items: [b, c] }, b] }, f, ok), false); // (b or c) and b
  assert.equal(SM.evalExpr({ op: 'AND', items: [a, { op: 'OR', items: [] }] }, f, ok), true); assert.equal(SM.evalExpr({ op: 'AND', items: [] }, f, ok), null); // 빈 묶음은 무시
  assert.equal(SM.evalExpr({ op: 'AND', items: [a, L('rsi')] }, f, ok), true); // 대상 밖 조건 무시
  assert.deepEqual(SM.exprLeaves({ op: 'AND', items: [a, { op: 'OR', items: [b, c] }] }), [a, b, c]);
  assert.deepEqual(SM.exprOf({ mode: 'OR', conds: [a, b] }), { op: 'OR', items: [a, b] }); assert.equal(SM.exprOf({ expr: { op: 'AND', items: [a] }, mode: 'OR', conds: [b] }).items[0], a); // expr가 있으면 expr 우선
  // 엔진: (거래량 큼 AND 등락 큼) OR 전일보다 거래량 큼 — 날짜별 참/거짓을 직접 설계
  const rows = [[100, 1000], [101, 1600], [105, 2000], [104, 1900], [104, 1800], [104, 1000]]; // 종가, 거래량
  const d = { d: [], o: [], h: [], l: [], c: [], v: [], hasVol: true, hasHL: true }, dt = new Date('2024-08-01'); rows.forEach(([cl, v]) => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); d.o.push(cl); d.h.push(cl); d.l.push(cl); d.c.push(cl); d.v.push(v); });
  const mkE = (expr) => Object.assign(SM.blankCfg(), { fill: 'close', qty: 1, growth: 1, entries: { mode: 'AND', conds: SM.exprLeaves(expr), expr }, exits: { mode: 'OR', conds: [] } });
  const A = L('vol', { n: 1500 }), B = L('change', { op: 'gte', v: 2 }), C = L('volPrev', { x: 1 });
  const r1 = SM.runBacktest(d, mkE({ op: 'AND', items: [A, B] }), S); assert.deepEqual(r1.buys.map((x) => x.i), [2]); // 거래량≥1500 이면서 +2% 이상: 3번째 날(105/101=+3.96%)
  const r2 = SM.runBacktest(d, mkE({ op: 'OR', items: [{ op: 'AND', items: [A, B] }, C] }), S); assert.deepEqual(r2.buys.map((x) => x.i), [1, 2]); // 또는 전일보다 거래량 큼: 2번째(1000→1600), 3번째(1600→2000)
  const r3 = SM.runBacktest(d, mkE({ op: 'AND', items: [A, { op: 'OR', items: [B, C] }] }), S); assert.deepEqual(r3.buys.map((x) => x.i), [1, 2]); // 거래량≥1500 이면서 (등락 큼 또는 거래량 증가): 2번째 날 포함
  // 예전 형식과 같은 결과
  const old = SM.runBacktest(d, Object.assign(SM.blankCfg(), { fill: 'close', qty: 1, growth: 1, entries: { mode: 'AND', conds: [A, B] }, exits: { mode: 'OR', conds: [] } }), S); assert.deepEqual(old.buys.map((x) => x.i), r1.buys.map((x) => x.i));
  // 신호 진단
  const g1 = SM.signalStats(d, { expr: { op: 'AND', items: [A, B] } }); assert.equal(g1.signalDays, 1); assert.equal(g1.first, d.d[2]); assert.equal(g1.days, 6); assert.deepEqual(g1.leaves.map((x) => x.days), [4, 1]);
  const g2 = SM.signalStats(d, { expr: { op: 'AND', items: [L('volPrev', { x: 1 }), L('change', { op: 'lte', v: -0.9 })] } }); assert.equal(g2.signalDays, 0); assert.deepEqual(g2.groups, ['']); // 전일보다 거래량이 큰 날(2·3번째)과 −0.9% 이하 하락한 날(4번째)은 각자는 있는데 함께는 0일
  const g3 = SM.signalStats(d, { expr: { op: 'AND', items: [L('vol', { n: 99999 }), B] } }); assert.deepEqual(g3.groups, []); // 한쪽이 원래 한 번도 안 참이면 ‘겹치지 않음’ 경고 대상이 아님
  assert(SM.signalStats(d, { expr: { op: 'AND', items: [L('flow', { who: 'frgn', mode: 'day', dir: 'buy', v: 1, n: 3 })] } }).error);
  const g4 = SM.signalStats(d, { expr: { op: 'AND', items: [B, L('dropLast', { pct: 5, basis: 'last', first: 'yes' })] } }); assert.equal(g4.hasDyn, true); assert.equal(g4.leaves[1].dyn, true);
});
t('N일 이내 옵션과 재매수 쿨다운·최소 간격', () => {
  assert.deepEqual(SM.applyWithin([false, true, false, false, false, true, false], 3), [false, true, true, true, false, true, true]); assert.deepEqual(SM.applyWithin([true, false], 1), [true, false]); assert.deepEqual(SM.applyWithin([true, false], undefined), [true, false]);
  // 사건형 두 개(서로 다른 날)를 AND로 묶어도 N일 이내면 겹침: 2일째 거래량 급증, 4일째 +3% 상승
  const px = [100, 100, 100, 103, 103, 103, 103, 103], vol = [1000, 1000, 3000, 1000, 1000, 1000, 1000, 1000];
  const d = { d: [], o: px.slice(), h: px.slice(), l: px.slice(), c: px.slice(), v: vol, hasVol: true, hasHL: true }, dt = new Date('2024-09-01'); px.forEach(() => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); });
  const A = { type: 'vol', n: 2500 }, B = { type: 'change', op: 'gte', v: 2 }, run = (a, b) => SM.runBacktest(d, Object.assign(SM.blankCfg(), { fill: 'close', qty: 1, growth: 1, entries: { mode: 'AND', conds: [a, b] }, exits: { mode: 'OR', conds: [] } }), S);
  assert.equal(run(A, B).buys.length, 0); assert.deepEqual(run(Object.assign({}, A, { within: 3 }), B).buys.map((x) => x.i), [3]); // 3일 이내 → 4번째 날에 신호
  assert.equal(SM.signalStats(d, { expr: { op: 'AND', items: [Object.assign({}, A, { within: 3 }), B] } }).signalDays, 1);
  // 쿨다운: 매일 매수 신호 + 평단 +1% 청산. 쿨다운 0이면 청산 다음 날 바로 재매수, 3이면 3거래일 쉼. 최소 간격 2이면 보유 중 매수가 하루 걸러
  const p2 = [100, 100, 102, 100, 100, 102, 100, 100, 102, 100, 100, 102], d2 = { d: [], o: p2.slice(), h: p2.slice(), l: p2.slice(), c: p2.slice(), v: p2.map(() => 1000), hasVol: true, hasHL: true }, dt2 = new Date('2024-10-01'); p2.forEach(() => { d2.d.push(dt2.toISOString().slice(0, 10)); dt2.setDate(dt2.getDate() + 1); });
  const base = (x) => Object.assign(SM.blankCfg(), { fill: 'close', qty: 1, growth: 1, entries: { mode: 'AND', conds: [{ type: 'vol', n: 1 }] }, exits: { mode: 'OR', conds: [{ type: 'avgPct', dir: 'up', pct: 1 }] } }, x);
  const r0 = SM.runBacktest(d2, base({}), S), r3 = SM.runBacktest(d2, base({ cooldown: 3 }), S), g2 = SM.runBacktest(d2, base({ minGap: 2 }), S);
  const all = (r) => r.cycles.concat(r.openCycle ? [r.openCycle] : []);
  assert(all(r0).length >= 2 && all(r0)[1].startIdx === all(r0)[0].endIdx + 1, '쿨다운 없으면 청산 다음 날 재진입');
  assert(all(r3).length >= 2 && all(r3)[1].startIdx - all(r3)[0].endIdx >= 3, '쿨다운 3일: 청산 뒤 3거래일 이후 재진입 ' + all(r3).map((c) => [c.startIdx, c.endIdx]));
  assert(g2.buys.every((b, k) => k === 0 || b.cyc !== g2.buys[k - 1].cyc || b.i - g2.buys[k - 1].i >= 2), '같은 사이클 안 매수는 2거래일 이상 간격');
  assert(r0.buys.length >= g2.buys.length);
});
t('종목 일괄 비교 요약: 이익 종목 수·수익률 중앙값·뒤 구간·단순 보유 비교', () => {
  const r = SM.summarizeMulti([{ total: 100, ret: 0.1, ret1: 0.2, ret2: 0.05, bh: 0.02 }, { total: -50, ret: -0.05, ret1: 0.1, ret2: -0.1, bh: 0.1 }, { total: 30, ret: 0.03, ret1: null, ret2: null, bh: null }, { error: 'x' }, { total: 10, ret: 0.2, ret1: 0.1, ret2: 0.3, bh: 0.3 }]);
  assert.equal(r.n, 5); assert.equal(r.ran, 4); assert.equal(r.win, 3); assert(Math.abs(r.medRet - 0.065) < 1e-9); assert.equal(r.tested, 3); assert.equal(r.lateWin, 2); assert.equal(r.withBh, 3); assert.equal(r.beatBh, 1);
  assert.deepEqual(SM.summarizeMulti([]), { n: 0, ran: 0, win: 0, medRet: null, tested: 0, lateWin: 0, beatBh: 0, withBh: 0 });
});
t('새 조건 11종: 등락률·연속·갭·낙폭·반등·봉·이격도·정배열·스토캐스틱·밴드폭·불타기', () => {
  const mkd = (c, o) => { const d = { d: [], o: o || c.slice(), h: [], l: [], c: c.slice(), v: c.map(() => 1000), hasVol: true, hasHL: true }, dt = new Date('2024-11-01'); c.forEach((x, i) => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); d.h.push(Math.max(d.o[i], x)); d.l.push(Math.min(d.o[i], x)); }); return d; };
  const A = mkd([100, 102, 104, 103, 101, 99, 100, 105, 110, 108], [100, 100, 102, 104, 103, 101, 99, 96, 105, 110]);
  const days = (d, cond) => { const st = SM.signalStats(d, { expr: { op: 'AND', items: [cond] } }); return st.leaves[0].days; }, daysAt = (d, cond) => { const idx = []; const st = SM.signalStats(d, { expr: { op: 'AND', items: [cond] } }); void st; return idx; }; void daysAt;
  assert.equal(days(A, { type: 'retN', n: 2, op: 'gte', v: 5 }), 2); // 7번째(105/99), 8번째(110/100)
  assert.equal(days(A, { type: 'streakDays', n: 2, dir: 'up' }), 3);
  assert.equal(days(A, { type: 'gapOpen', dir: 'down', pct: 2 }), 1); assert.equal(days(A, { type: 'gapOpen', dir: 'up', pct: 2 }), 0);
  assert.equal(days(A, { type: 'candle', dir: 'up', pct: 1 }), 5); assert.equal(days(A, { type: 'candle', dir: 'down', pct: 1 }), 3);
  assert.equal(days(A, { type: 'fromHigh', n: 3, pct: 3 }), 1); assert.equal(days(A, { type: 'fromLow', n: 3, pct: 5 }), 3);
  assert.equal(days(A, { type: 'stoch', n: 3, op: 'lte', v: 20 }), 2); assert.equal(days(A, { type: 'maGap', ma: 'sma', n: 3, dir: 'below', pct: 1 }), 2);
  const D = mkd([20, 19, 18, 17, 16, 15, 14, 13, 12, 11]); assert.equal(days(D, { type: 'maAlign', ma: 'sma', s: 2, m: 3, l: 4, dir: 'down' }), 7); assert.equal(days(D, { type: 'maAlign', ma: 'sma', s: 2, m: 3, l: 4, dir: 'up' }), 0);
  const F = mkd([100, 100, 100, 100, 100, 100, 100, 100, 100, 100]); assert.equal(days(F, { type: 'bbWidth', n: 3, k: 2, op: 'lte', v: 1 }), 8); assert.equal(days(F, { type: 'bbWidth', n: 3, k: 2, op: 'gte', v: 1 }), 0);
  // 불타기: 직전 매수가보다 5% 오를 때마다 추가 매수(첫 매수는 바로)
  const U = mkd([100, 100, 106, 112, 119, 119]);
  const r = SM.runBacktest(U, mk([{ type: 'riseLast', pct: 5, basis: 'last', first: 'yes' }], [], { fill: 'close', qty: 1, growth: 1 }), S); assert.deepEqual(r.buys.map((b) => b.i), [0, 2, 3, 4]);
  for (const k of ['retN', 'streakDays', 'gapOpen', 'fromHigh', 'fromLow', 'candle', 'stoch', 'bbWidth', 'maGap', 'maAlign', 'riseLast']) assert(SM.COND_DEFS[k] && SM.COND_DEFS[k].params.length, k);
});
t('수급 누적 순매수 조건(외국인·기관·합산·누적 동시)과 매수·매도 이유 기록', () => {
  const px = [100, 101, 102, 103, 104, 105, 106, 107], d = { d: [], o: px.slice(), h: px.slice(), l: px.slice(), c: px.slice(), v: px.map(() => 1000), hasVol: true, hasHL: true, flowUnit: 'shares', frgn: [5, 5, 5, -20, 5, 5, 5, 5], inst: [-3, 2, 4, 20, 1, 1, 1, 1], indiv: px.map(() => 0) }, dt = new Date('2025-01-02'); px.forEach(() => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); });
  const days = (cond) => SM.signalStats(d, { expr: { op: 'AND', items: [cond] } }).leaves[0].days;
  // 외국인 3일 누적 ≥ 10: [5,5,5]=15(2번째 인덱스), [5,5,-20]=-10, [5,-20,5]=-10, [-20,5,5]=-10, [5,5,5]=15, 15, 15 → 인덱스 2,6,7 +? (4,5,6,7: [-20,5,5]=-10(4)? 인덱스4=[−20,5? ] 계산은 아래 기대값으로 검증
  const sumN = (a, i, k) => { let s = 0; for (let j = i - k + 1; j <= i; j++) s += a[j]; return s; }, cnt = (arr, k, v) => { let c = 0; for (let i = k - 1; i < arr.length; i++) if (sumN(arr, i, k) >= v) c++; return c; };
  const comb = d.frgn.map((x, i) => x + d.inst[i]);
  assert.equal(days({ type: 'flowSum', who: 'frgn', dir: 'buy', n: 3, v: 10 }), cnt(d.frgn, 3, 10));
  assert.equal(days({ type: 'flowSum', who: 'inst', dir: 'buy', n: 3, v: 5 }), cnt(d.inst, 3, 5));
  assert.equal(days({ type: 'flowSum', who: 'combo', dir: 'buy', n: 3, v: 15 }), cnt(comb, 3, 15)); // 합산
  const both = []; for (let i = 2; i < d.d.length; i++) if (sumN(d.frgn, i, 3) >= 10 && sumN(d.inst, i, 3) >= 5) both.push(i);
  assert.equal(days({ type: 'flowSum', who: 'both', dir: 'buy', n: 3, v: 5 }), d.d.map((_, i) => (i >= 2 && sumN(d.frgn, i, 3) >= 5 && sumN(d.inst, i, 3) >= 5 ? 1 : 0)).reduce((a, b) => a + b, 0)); // 각각 모두(동시)
  assert(days({ type: 'flowSum', who: 'both', dir: 'buy', n: 3, v: 5 }) <= Math.min(days({ type: 'flowSum', who: 'frgn', dir: 'buy', n: 3, v: 5 }), days({ type: 'flowSum', who: 'inst', dir: 'buy', n: 3, v: 5 })));
  assert.equal(days({ type: 'flowSum', who: 'frgn', dir: 'sell', n: 1, v: 20 }), 1); // 순매도 20 이상은 4번째 날 하루
  assert(SM.signalStats({ d: ['2025-01-01', '2025-01-02'], c: [1, 1], o: [1, 1], h: [1, 1], l: [1, 1], v: [1, 1], hasVol: true }, { expr: { op: 'AND', items: [{ type: 'flowSum', who: 'combo', n: 3, v: 1 }] } }).error); // 수급 없는 데이터
  // 매수·매도 이유: 그 신호가 나온 날 참이었던 조건이 기록됨
  const cfg = Object.assign(SM.blankCfg(), { fill: 'close', qty: 1, growth: 1, entries: { mode: 'AND', conds: [{ type: 'flowSum', who: 'frgn', dir: 'buy', n: 2, v: 10 }, { type: 'volPrev', x: 0.5 }] }, exits: { mode: 'OR', conds: [{ type: 'avgPct', dir: 'up', pct: 1 }] } });
  const r = SM.runBacktest(d, cfg, S), cy = r.cycles.concat(r.openCycle ? [r.openCycle] : [])[0];
  assert(cy.buys[0].why.length === 2 && cy.buys[0].why.map((x) => x.type).join() === 'flowSum,volPrev', JSON.stringify(cy.buys[0].why));
  assert(r.cycles.length >= 1 && r.cycles[0].sellWhy.text === '평단 목표' && r.cycles[0].sellWhy.conds[0].type === 'avgPct' && r.cycles[0].sellWhy.conds[0].dir === 'up');
});
t('삭제된 조건(렌코)이 옛 전략에 남아 있어도 무시되고 오류 없이 실행됨', () => {
  const px = [100, 102, 101, 105, 104, 108], d = { d: [], o: px.slice(), h: px.slice(), l: px.slice(), c: px.slice(), v: px.map(() => 1000), hasVol: true, hasHL: true }, dt = new Date('2025-02-03'); px.forEach(() => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); });
  const r = SM.runBacktest(d, mk([{ type: 'renkoFlip', dir: 'up' }, { type: 'change', op: 'gte', v: 1 }], []), Object.assign({}, S)); assert(!r.error && r.buys.length > 0); assert(!SM.COND_DEFS.renkoFlip && !SM.COND_DEFS.renkoRun && !SM.buildRenko);
  assert(/매수 조건/.test(SM.runBacktest(d, mk([{ type: 'renkoFlip', dir: 'up' }], []), S).error)); // 렌코만 남은 전략은 ‘조건 없음’
});
t('거래량 조건 3종: 증가·감소(단순·배수), 거래량 이동평균 넘음·낮음, 하락+거래량 급증(손절)', () => {
  const v = [100, 120, 100, 300, 90, 90, 500, 80, 80, 80], c = [100, 101, 99, 95, 96, 94, 90, 91, 92, 93];
  const d = { d: [], o: c.slice(), h: c.slice(), l: c.slice(), c: c.slice(), v, hasVol: true, hasHL: true }, dt = new Date('2025-03-03'); c.forEach(() => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); });
  const days = (cond) => SM.signalStats(d, { expr: { op: 'AND', items: [cond] } }).leaves[0].days;
  assert.equal(days({ type: 'volChange', dir: 'up', mode: 'simple' }), 3); assert.equal(days({ type: 'volChange', dir: 'up', mode: 'ratio', x: 2 }), 2);
  assert.equal(days({ type: 'volChange', dir: 'down', mode: 'simple' }), 3); assert.equal(days({ type: 'volChange', dir: 'down', mode: 'ratio', x: 0.5 }), 2);
  assert.equal(days({ type: 'volChange', dir: 'up', mode: 'simple', k: 2 }), SM.signalStats(d, { expr: { op: 'AND', items: [{ type: 'volChange', dir: 'up', mode: 'simple', k: 2 }] } }).leaves[0].days); // 2일 전과 비교도 동작
  assert.equal(days({ type: 'volMa', n: 3, dir: 'above', x: 1 }), 2); assert.equal(days({ type: 'volMa', n: 3, dir: 'above', x: 2 }), 1); assert.equal(days({ type: 'volMa', n: 3, dir: 'below', x: 1 }), 5);
  assert.equal(days({ type: 'dropVol', pct: 3, n: 3, x: 1.5 }), 2); assert.equal(days({ type: 'dropVol', pct: 5, n: 3, x: 1.5 }), 0);
  // ‘당일 하락 AND 거래량 평균 배수’를 직접 문장으로 만들어도 같은 결과
  const combo = SM.signalStats(d, { expr: { op: 'AND', items: [{ type: 'change', op: 'lte', v: -3 }, { type: 'volMa', n: 3, dir: 'above', x: 1.5 }] } }); assert.equal(combo.signalDays, 2);
  // 손절: 매수 후 하락+거래량 급증이 나오면 그 신호로 전량 매도(체결: 당일 종가 기준 설정)
  const cfg = Object.assign(SM.blankCfg(), { fill: 'close', qty: 1, growth: 1, maxLots: 1, entries: { mode: 'AND', conds: [{ type: 'vol', n: 1 }] }, exits: { mode: 'OR', conds: [{ type: 'dropVol', pct: 3, n: 3, x: 1.5 }] } });
  const r = SM.runBacktest(d, cfg, S); assert(r.cycles.length >= 1 && r.cycles[0].endIdx === 3 && r.cycles[0].sellWhy.conds[0].type === 'dropVol' && r.cycles[0].realized < 0, JSON.stringify(r.cycles.map((x) => [x.startIdx, x.endIdx])));
  assert(SM.runBacktest(Object.assign({}, d, { hasVol: false }), cfg, S).error); // 거래량 없는 데이터는 사전 오류
});
t('규칙별 수량: 규칙마다 수량이 다르고, 같은 날 여러 규칙이 참이면 수량이 큰 쪽 하나만 매수', () => {
  const c = [100, 98, 90, 91, 80, 81, 82, 83], d = { d: [], o: c.slice(), h: c.slice(), l: c.slice(), c: c.slice(), v: c.map(() => 100), hasVol: true, hasHL: true }, dt = new Date('2025-03-03'); c.forEach(() => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); });
  const base = { fill: 'close', qty: 5, growth: 1, maxLots: 5, minGap: 0, exits: { mode: 'OR', conds: [{ type: 'holdDays', n: 99 }] } };
  const cfg = Object.assign(SM.blankCfg(), base, { entries: { mode: 'AND', conds: [{ type: 'change', op: 'lte', v: -1 }] }, rules: [{ qty: 20, mode: 'AND', conds: [{ type: 'change', op: 'lte', v: -8 }] }] });
  const r = SM.runBacktest(d, cfg, S);
  // 98(−2%): 기본 5주 · 90(−8.2%): 두 규칙 모두 참 → 20주 하나만 · 80(−12%): 둘 다 참 → 20주
  assert.deepEqual(r.buys.map((b) => b.qty), [5, 20, 20], JSON.stringify(r.buys));
  assert.equal(r.cycles.length + (r.openCycle ? 1 : 0), 1);
  const w = (r.openCycle || r.cycles[0]).buys[1].why.map((x) => x.v); assert(w.includes(-8), '큰 쪽 규칙의 조건이 매수 사유에 남음: ' + JSON.stringify(w));
  // 규칙이 없으면 기본 수량만, 기본 조건이 비어 있어도 추가 규칙만으로 매수 가능
  assert.deepEqual(SM.runBacktest(d, Object.assign({}, cfg, { rules: [] }), S).buys.map((b) => b.qty), [5, 5, 5]);
  const only = SM.runBacktest(d, Object.assign({}, cfg, { entries: { mode: 'AND', conds: [] } }), S); assert.deepEqual(only.buys.map((b) => b.qty), [20, 20]);
  // 배수는 규칙마다: 규칙 2가 상속(값 없음)하면 기본 규칙의 배수 2를 쓰되, 그 규칙으로 산 횟수 기준으로 곱함(5 → 20 → 40)
  assert.deepEqual(SM.runBacktest(d, Object.assign({}, cfg, { growth: 2 }), S).buys.map((b) => b.qty), [5, 20, 40]);
  // 규칙 2만 배수 3 · 기본 규칙은 배수 1
  assert.deepEqual(SM.runBacktest(d, Object.assign({}, cfg, { rules: [Object.assign({}, cfg.rules[0], { growth: 3 })] }), S).buys.map((b) => b.qty), [5, 20, 60]);
  // 규칙 2 최대 1회: 두 번째 깊은 하락(80)에서는 규칙 2를 못 쓰고 기본 규칙(5)으로 삼
  assert.deepEqual(SM.runBacktest(d, Object.assign({}, cfg, { rules: [Object.assign({}, cfg.rules[0], { maxLots: 1 })] }), S).buys.map((b) => b.qty), [5, 20, 5]);
  // 기본 규칙 최대 1회 · 규칙 2 제한 없음: 98에서 기본 1회, 이후 깊은 하락은 규칙 2
  assert.deepEqual(SM.runBacktest(d, Object.assign({}, cfg, { maxLots: 1, rules: [Object.assign({}, cfg.rules[0], { maxLots: 0 })] }), S).buys.map((b) => b.qty), [5, 20, 20]);
  // 매수 간격은 규칙마다: 규칙 2 간격 5일이면 90(규칙 2) 뒤 80은 규칙 2 불가 → 기본 규칙 5
  assert.deepEqual(SM.runBacktest(d, Object.assign({}, cfg, { rules: [Object.assign({}, cfg.rules[0], { minGap: 5 })] }), S).buys.map((b) => b.qty), [5, 20, 5]);
});
t('기본 제공 예시: 금액 단위·한도 500만, 볼린저 합친 고정은 두 묶음 OR, 모두 실행 가능', () => {
  assert.equal(SM.EXAMPLES.length, 43);
  for (const e of SM.EXAMPLES) { const c = e.mk(); assert.equal(c.qtyMode, 'amount'); assert.equal(c.qty, e.id === 'minervini' ? 1250000 : 500000); assert.equal(c.maxInvest, 5000000); assert(e.res && /한국전력/.test(e.res), e.id); }
  const m = SM.EXAMPLES.find((e) => e.id === 'k-bb-merge').mk(), ex = SM.exprOf(m.entries);
  assert.equal(ex.op, 'OR'); assert.equal(ex.items.length, 2); assert(ex.items.every((g) => g.op === 'AND' && g.items.length === 7)); assert.equal(m.rules.length, 0); // 두 묶음 모두 (조건 2개 + 종목·코스피 120일선 + 헤드앤숄더 제외 + 싼 자리) 포함
  assert.equal(SM.EXAMPLES.find((e) => e.id === 'k-bb').mk().rules[0].qty, 1500000);
  const c = [100, 98, 90, 91, 80, 81, 82, 83, 84, 85, 86], d = { d: [], o: c.slice(), h: c.slice(), l: c.slice(), c: c.slice(), v: c.map(() => 100), hasVol: true, hasHL: true }, dt = new Date('2025-03-03'); c.forEach(() => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); });
  const keepMkt = SM.market.KOSPI, keepKq = SM.market.KOSDAQ; SM.market.KOSPI = { d: d.d.slice(), c: c.slice() }; SM.market.KOSDAQ = { d: d.d.slice(), c: c.slice() }; // 시장 국면 필터가 있는 전략은 지수 자료가 필요
  assert(/영업이익 자료/.test(SM.runBacktest(d, SM.EXAMPLES.find((e) => e.id === 'tx-dip').mk(), S).error || '')); d.earn = [['2025-01-02', 30]];
  for (const e of SM.EXAMPLES) { const cfg = e.mk(); if (SM.needsFlow(cfg)) { assert(/수급/.test(SM.runBacktest(d, cfg, S).error || ''), e.id + ' 수급 자료 없음 안내'); continue; } assert(!SM.runBacktest(d, cfg, S).error, e.id); } // 수급 조건이 있는 전략은 수급 자료가 있어야 실행됨
  SM.market.KOSPI = keepMkt; SM.market.KOSDAQ = keepKq;
});
t('희망 사이클 수익: 금액 단위에서는 수량·한도를 k배 하면 사이클 평균 손익도 거의 k배(조건·매수 시점 그대로)', () => {
  const c = [], dt = new Date('2025-01-02'); let v = 100; const d = { d: [], o: [], h: [], l: [], c: [], v: [], hasVol: true, hasHL: true };
  for (let i = 0; i < 160; i++) { v = 100 + 12 * Math.sin(i / 6) + (i % 7) * 0.4; d.c.push(v); d.o.push(v); d.h.push(v); d.l.push(v); d.v.push(1000); d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); void c; }
  const cfg = Object.assign(SM.blankCfg(), { qtyMode: 'amount', qty: 100000, growth: 1, maxLots: 2, minGap: 0, maxInvest: 400000, fill: 'close', entries: { mode: 'AND', conds: [{ type: 'retN', n: 3, op: 'lte', v: -3 }] }, exits: { mode: 'OR', conds: [{ type: 'avgPct', dir: 'up', pct: 4 }] } });
  const avg = (r) => r.cycles.reduce((a, x) => a + x.realized, 0) / r.cycles.length;
  const r1 = SM.runBacktest(d, cfg, S); assert(r1.cycles.length >= 3 && avg(r1) > 0, 'cycles ' + r1.cycles.length);
  const k = 3, c3 = JSON.parse(JSON.stringify(cfg)); c3.qty = cfg.qty * k; c3.maxInvest = cfg.maxInvest * k;
  const r3 = SM.runBacktest(d, c3, S); assert.equal(r3.cycles.length, r1.cycles.length);
  const ratio = avg(r3) / avg(r1); assert(Math.abs(ratio - k) < 0.2, '비율 ' + ratio.toFixed(2));
});
t('고점 근처(nearHigh): N일 고점 대비 X% 이내일 때 참, 마크 미너비니 전략은 이름에 표시', () => {
  const px = [100, 110, 120, 130, 125, 100, 90, 129, 135], d = { d: [], o: px.slice(), h: px.slice(), l: px.slice(), c: px.slice(), v: px.map(() => 1), hasVol: true, hasHL: true }, dt = new Date('2025-01-01'); px.forEach(() => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); });
  assert.equal(SM.signalStats(d, { expr: { op: 'AND', items: [{ type: 'nearHigh', n: 5, pct: 10 }] } }).leaves[0].days, 3);
  const m = SM.EXAMPLES.find((e) => e.id === 'minervini'); assert(m && /\(마크 미너비니\)/.test(m.name));
  const c = m.mk(), types = SM.exprLeaves(SM.exprOf(c.entries)).map((x) => x.type); assert(['priceMa', 'maAlign', 'maSlope', 'fromLow', 'nearHigh', 'breakout', 'volMa'].every((t) => types.includes(t)), types.join());
  assert.deepEqual(SM.exprLeaves(SM.exprOf(c.exits)).map((x) => x.type), ['avgPct', 'priceMa', 'trail', 'holdDays', 'atrStop']); assert(!SM.runBacktest(d, c, S).error || /기간|데이터/.test(SM.runBacktest(d, c, S).error));
});
t('래리 윌리엄스 조건: 변동성 돌파는 돌파 가격에 체결·다음 날 시가 청산, Oops는 전일 저가에 체결, 요일 조건', () => {
  const rows = [ // 날짜, 시가, 고가, 저가, 종가
    ['2025-03-03', 100, 110, 90, 105], ['2025-03-04', 106, 120, 104, 118], ['2025-03-05', 119, 125, 115, 120], ['2025-03-06', 110, 118, 108, 112], ['2025-03-07', 112, 113, 100, 101], ['2025-03-10', 98, 108, 97, 107], ['2025-03-11', 108, 109, 106, 108]];
  const d = { d: rows.map((r) => r[0]), o: rows.map((r) => r[1]), h: rows.map((r) => r[2]), l: rows.map((r) => r[3]), c: rows.map((r) => r[4]), v: rows.map(() => 1000), hasVol: true, hasHL: true };
  const mk = (e, x) => Object.assign(SM.blankCfg(), { fill: 'nextOpen', qty: 1, growth: 1, maxLots: 1, minGap: 0, rates: undefined, entries: { mode: 'AND', conds: e }, exits: { mode: 'OR', conds: x } });
  const S0 = Object.assign({}, S, { fees: undefined });
  // 변동성 돌파 K=0.5: 3/4 — 시가 106 + 0.5×(110−90)=116 ≤ 고가 120 → 116에 체결(그 날 종가 118이 아님), 다음 날(3/5) 시가 119에 청산
  let r = SM.runBacktest(d, mk([{ type: 'volBreak', k: 0.5 }], [{ type: 'nextDay', at: 'open' }]), S0);
  const b = r.buys.find((x) => x.i === 1); assert(b && Math.abs(b.price - 116) < 1e-9, JSON.stringify(r.buys));
  const t0 = r.trades.find((x) => x.buyDate === '2025-03-04'); assert(t0 && t0.sellDate === '2025-03-05' && Math.abs(t0.sellPrice - 119) < 1e-9, JSON.stringify(r.trades.slice(0, 2)));
  // 체결 방식이 ‘당일 종가’여도 돌파 매수는 돌파 가격, 다음 날 시가 청산 예약은 동작
  r = SM.runBacktest(d, Object.assign(mk([{ type: 'volBreak', k: 0.5 }], [{ type: 'nextDay', at: 'open' }]), { fill: 'close' }), S0); const t2 = r.trades.find((x) => x.buyDate === '2025-03-04'); assert(t2 && t2.sellDate === '2025-03-05' && Math.abs(t2.sellPrice - 119) < 1e-9 && Math.abs(r.buys.find((x) => x.i === 1).price - 116) < 1e-9, JSON.stringify(r.trades.slice(0, 2)));
  // 당일 종가 청산
  r = SM.runBacktest(d, mk([{ type: 'volBreak', k: 0.5 }], [{ type: 'nextDay', at: 'close' }]), S0); const t1 = r.trades.find((x) => x.buyDate === '2025-03-04'); assert(t1 && t1.sellDate === '2025-03-04' && Math.abs(t1.sellPrice - 118) < 1e-9, JSON.stringify(r.trades.slice(0, 2)));
  // 돌파 규칙의 다른 조건은 전일 기준: ‘전일 종가가 100 초과’는 3/4에 전일(3/3) 종가 105로 참, ‘전일 종가가 110 초과’는 거짓
  assert(SM.runBacktest(d, mk([{ type: 'volBreak', k: 0.5 }, { type: 'candle', dir: 'up', pct: 1 }], [{ type: 'nextDay', at: 'open' }]), S0).buys.some((x) => x.i === 1), '전일(3/3)이 양봉이면 3/4 돌파 매수');
  assert(!SM.runBacktest(d, mk([{ type: 'volBreak', k: 0.5 }, { type: 'candle', dir: 'down', pct: 1 }], [{ type: 'nextDay', at: 'open' }]), S0).buys.some((x) => x.i === 1), '전일이 음봉이 아니면 매수 안 함');
  // Oops: 3/10 시가 98 < 전일(3/7) 저가 100 이고 고가 108 ≥ 100 → 100에 체결
  r = SM.runBacktest(d, mk([{ type: 'oops' }], [{ type: 'nextDay', at: 'close' }]), S0); const ob = r.buys.find((x) => x.i === 5); assert(ob && Math.abs(ob.price - 100) < 1e-9, JSON.stringify(r.buys));
  // 요일(월=1): 3/3, 3/10 이 월요일
  assert.deepEqual(SM.signalStats(d, { expr: { op: 'AND', items: [{ type: 'weekday', day: '1' }] } }).leaves[0].days, 2);
  // 고가·저가가 없는 데이터는 사전 오류
  assert(SM.runBacktest(Object.assign({}, d, { hasHL: false }), mk([{ type: 'volBreak', k: 0.5 }], [{ type: 'nextDay', at: 'open' }]), S0).error);
});
t('영업이익 증가율(opGrow): 공시 다음 거래일부터, 적자·모름·오래된 공시는 거짓, 흑자 전환은 통과, 자료 없는 종목은 오류', () => {
  const E = require('../tools/earn.js'), q = (ym, op, filed) => ({ ym, op, filed });
  assert.deepEqual(E.growthOf([q('2025-03', 100, '2025-05-15'), q('2026-03', 119, null), q('2026-03', 125, '2026-05-15'), q('2025-06', -5, '2025-08-14'), q('2026-06', 3, '2026-08-14'), q('2025-09', 10, '2025-11-14'), q('2026-09', 0, '2026-11-14'), q('2025-12', 7, null)]), [['2025-05-15', null], ['2025-08-14', -999], ['2025-11-14', null], ['2026-05-15', 25], ['2026-08-14', 999], ['2026-11-14', -999]]);
  const days = []; for (let t = Date.UTC(2026, 4, 1); days.length < 400; t += 864e5) { const d = new Date(t), w = d.getUTCDay(); if (w && w < 6) days.push(d.toISOString().slice(0, 10)); }
  const c = days.map((_, i) => 1000 + i), D = { d: days, o: c.slice(), h: c.slice(), l: c.slice(), c, v: c.map(() => 1000), hasHL: true, hasVol: true }, cfg = SM.blankCfg(); cfg.entries = { mode: 'AND', conds: [{ type: 'opGrow', v: 20 }] }; cfg.exits = { mode: 'OR', conds: [{ type: 'holdDays', n: 1 }] };
  assert(/영업이익 자료가 없는/.test(SM.runBacktest(D, cfg, SM.DEFAULT_SETTINGS()).error || ''));
  SM.earn = { X: [['2026-05-15', 25], ['2026-08-14', 999], ['2026-11-13', -999], ['2027-01-04', 19.9], ['2027-02-15', null], ['2027-03-15', 20]] }; assert.equal(SM.withEarn(Object.assign({}, D), 'Y').earn, undefined); const X = SM.withEarn(Object.assign({}, D), 'X'); SM.earn = null;
  const on = (date) => SM.entrySignalsAt(X, cfg, days.indexOf(date)).length > 0;
  assert.equal(on('2026-05-15'), false, '공시한 날은 아직 모름'); assert.equal(on('2026-05-18'), true); assert.equal(on('2026-08-17'), true, '흑자 전환'); assert.equal(on('2026-11-13'), true, '새 공시 당일은 이전 실적 기준'); assert.equal(on('2026-11-16'), false, '적자');
  assert.equal(on('2027-01-05'), false, '19.9%'); assert.equal(on('2027-02-16'), false, '전년 자료 모름'); assert.equal(on('2027-03-16'), true); assert.equal(on('2027-09-30'), true, '199일'); assert.equal(on('2027-10-04'), false, '200일 넘게 새 공시 없음');
  const sp = SM.adjustSplits(Object.assign({}, X, { c: X.c.map((v, i) => (i < 50 ? v * 5 : v)), o: X.o.map((v, i) => (i < 50 ? v * 5 : v)), h: X.h.map((v, i) => (i < 50 ? v * 5 : v)), l: X.l.map((v, i) => (i < 50 ? v * 5 : v)), v: X.v.map((v, i) => (i < 50 ? v : v * 5)) })); assert(sp.events.length === 1 && sp.data.earn === X.earn, '분할 보정 뒤에도 실적이 남음');
});
t('손해 복기판(tx-dip2): tx-dip에서 시장 조건만 코스피·코스닥 120일선으로 바뀜(두 지수가 모두 위일 때만), 기본 후보에서 빠지고 성적표가 있음', () => {
  const g = (id) => SM.EXAMPLES.find((e) => e.id === id), L = (x) => SM.exprLeaves(SM.exprOf(x)), a = g('tx-dip').mk(), b = g('tx-dip2').mk(), rest = (c) => L(c.entries).filter((x) => x.type !== 'mkt').map((x) => JSON.stringify(x)).sort();
  assert.deepEqual(rest(b), rest(a)); assert.deepEqual(L(b.exits), L(a.exits)); assert.deepEqual(L(b.entries).filter((x) => x.type === 'mkt').map((x) => [x.idx, x.n, x.dir]), [['KOSPI', 120, 'above'], ['KOSDAQ', 120, 'above']]); assert.equal(SM.exprOf(b.entries).op, 'AND'); for (const k of ['qty', 'maxLots', 'minGap', 'maxInvest', 'growth', 'cooldown']) assert.equal(b[k], a[k]);
  const st = { strategies: [{ id: 'seed-tx-dip2', cfg: b }], settings: {}, stocks: [] }; assert(!SM.coreStratIds(st).has('seed-tx-dip2')); assert(SM.EX_OOS['tx-dip2'] && SM.EX_FWD['tx-dip2'] && SM.EX_ACC['tx-dip2'] && SM.EX_STATS['tx-dip2']); assert(/시험용/.test(g('tx-dip2').note) && !/@@/.test(g('tx-dip2').note));
});
t('시험용 전략(tx-dip): 눌림 전략 + 영업이익 조건 하나만 다름, 기본 후보에서 빠짐', () => {
  const g = (id) => SM.EXAMPLES.find((e) => e.id === id).mk(), en = (id) => SM.exprLeaves(SM.exprOf(g(id).entries)).filter((x) => x.type !== 'opGrow').map((x) => JSON.stringify(x)).sort(), a = g('nw-dip'), b = g('tx-dip');
  assert.deepEqual(en('tx-dip'), en('nw-dip')); assert.deepEqual(SM.exprLeaves(SM.exprOf(b.exits)), SM.exprLeaves(SM.exprOf(a.exits))); assert.equal(SM.exprLeaves(SM.exprOf(b.entries)).filter((x) => x.type === 'opGrow').length, 1); for (const k of ['qty', 'maxLots', 'minGap', 'maxInvest', 'growth']) assert.equal(b[k], a[k]);
  assert.deepEqual(SM.TEST_IDS, ['tx-dip', 'tx-dip2']); const st = { strategies: ['nw-dip', 'tx-dip', 'k-bb'].map((id) => ({ id: 'seed-' + id, cfg: g(id) })), settings: {}, stocks: [] }, core = SM.coreStratIds(st); assert(core.has('seed-nw-dip') && !core.has('seed-k-bb') && !core.has('seed-tx-dip'));
  assert(SM.EX_OOS['tx-dip'] && SM.EX_FWD['tx-dip'] && SM.EX_ACC['tx-dip']); assert(/시험용/.test(SM.EXAMPLES.find((e) => e.id === 'tx-dip').note));
  assert(require('fs').readFileSync(require('path').join(__dirname, '..', 'ui-bt.js'), 'utf8').includes("case 'opGrow': return"));
});
t('새 조건: 거래량 마름(volDry)·수급 강도(flowPct) — 값, 자료 없는 날, 한 줄 설명', () => {
  const N = 12, v = [100, 100, 100, 100, 100, 100, 100, 100, 40, 40, 40, 40], fr = v.map((x, i) => (i < 8 ? 0 : 4)), ins = v.map((x, i) => (i === 10 ? null : i < 8 ? 0 : 2)), p = v.map(() => 100);
  const d = { d: v.map((_, i) => '2025-01-' + String(i + 1).padStart(2, '0')), o: p, h: p, l: p, c: p, v, frgn: fr, inst: ins, indiv: v.map(() => -6), hasVol: true, hasHL: true };
  const at = (c, i) => SM.entrySignalsAt(d, { entries: { mode: 'AND', conds: [c] }, exits: { mode: 'OR', conds: [] }, rules: [] }, i).length > 0;
  const dry = { type: 'volDry', s: 2, l: 6, x: 0.7 }; assert.equal(at(dry, 8), false, '2일 평균 70 ÷ 6일 평균 90 = 0.78'); assert.equal(at(dry, 9), true, '40 ÷ 80 = 0.5'); assert.equal(at(dry, 3), false, '6일치가 없으면 거짓');
  const f = (who, i, o) => at(Object.assign({ type: 'flowPct', who, dir: 'buy', n: 2, v: 10 }, o || {}), i);
  assert.equal(f('frgn', 9), true, '8주 ÷ 80주 = 10%'); assert.equal(f('frgn', 8), false, '4 ÷ 140'); assert.equal(f('inst', 9), false, '5%'); assert.equal(f('inst', 9, { v: 5 }), true); assert.equal(f('combo', 9, { v: 15 }), true);
  assert.equal(f('inst', 11, { v: 1 }), false, '수급이 빈 날이 끼면 사지 않음'); assert.equal(f('both', 9, { v: 5 }), true); assert.equal(f('both', 9), false); assert.equal(f('indiv', 9, { dir: 'sell', v: 15 }), true); assert.equal(f('indiv', 9, { v: 1 }), false);
  assert(SM.needsFlow({ entries: { mode: 'AND', conds: [{ type: 'flowPct' }] }, exits: { mode: 'OR', conds: [] } }));
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'ui-bt.js'), 'utf8'); for (const k of ['volDry', 'flowPct']) assert(src.includes(`case '${k}': return`), k + ' 설명');
});
t('새 전략 5개: 손절이 모두 있고 물타기 없이 한 번만 사며, 코스피 필터·계좌 시험값·비교 기준이 설명에 있음', () => {
  for (const id of ['nw-brk', 'nw-lead', 'nw-dip', 'nw-dry', 'nw-flow']) { const e = SM.EXAMPLES.find((x) => x.id === id), c = e.mk(), en = SM.exprLeaves(SM.exprOf(c.entries)), ex = SM.exprLeaves(SM.exprOf(c.exits));
    assert(ex.some((x) => x.type === 'avgPct' && x.dir === 'down'), id); assert.equal(c.maxLots, 1); assert(!SM.riskyAvgDown(c)); assert(en.some((x) => x.type === 'mkt' && x.dir === 'above'), id);
    assert(SM.EX_OOS[id] && SM.EX_STATS[id] && SM.EX_FWD[id] && SM.EX_ACC[id]); assert(/계좌로 굴린 시험/.test(e.note) && /똑같이 사서 들고/.test(e.note) && !/낙폭 -/.test(e.note), e.note); }
});
t('기본 제공 전략 폴더: 매매법별 폴더 매핑이 모든 예시를 덮음(미분류 없음)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'ui-bt.js'), 'utf8').replace(/SM\.CAUTION_FOLDER/g, "'" + SM.CAUTION_FOLDER + "'"), m = src.match(/const SEED_FOLDER = \{([^}]*)\}/); assert(m);
  const map = Object.fromEntries([...m[1].matchAll(/'?([\w-]+)'?:\s*'([^']+)'/g)].map((x) => [x[1], x[2]]));
  for (const e of SM.EXAMPLES) assert(map[e.id], e.id + ' 폴더 없음'); assert(map.mg);
  assert.deepEqual([...new Set(Object.values(map))].sort(), ['과매도 반등 매매', '돌파 매매', '물타기(분할 매수)', '볼린저 매매', '비용 민감 (실전 비추천)', '상승장 매매', '수급 매매', '원칙 매매', '이격도 매매', '잦은 매매', '주도주 매매', '추세장 눌림 매매', '하락장 매매']);
  assert.equal(map.minervini, '돌파 매매'); assert(SM.CAUTION_IDS.every((id) => map[id] === SM.CAUTION_FOLDER)); assert.equal(SM.CAUTION_IDS.length, 5);
});
t('스윙 1주 전략: 손절 −5%·목표 +6%·5거래일 보유 청산, 한 번에 1회', () => {
  for (const id of ['sw-rsi', 'sw-stoch', 'sw-low10']) { const e = SM.EXAMPLES.find((x) => x.id === id), c = e.mk(), x = SM.exprLeaves(SM.exprOf(c.exits)).map((q) => [q.type, q.dir, q.n].join(':')); // 손절·목표 값은 전략마다 다르고 5거래일 청산은 공통
    assert.deepEqual(x, ['avgPct:down:', 'avgPct:up:', 'holdDays::5'], id); assert.equal(c.maxLots, 1); assert(/^스윙 1주/.test(e.name) && e.when && e.res); }
  // 5거래일 지나면 청산: 계속 오르지도 내리지도 않는 데이터에서 매수 후 정확히 5거래일 뒤 신호 → 다음 날 시가 매도
  const c = [100, 99, 98, 97, 96, 96, 96, 96, 96, 96, 96, 96, 96], d = { d: [], o: c.slice(), h: c.slice(), l: c.slice(), c: c.slice(), v: c.map(() => 1), hasVol: true, hasHL: true }, dt = new Date('2025-03-03'); c.forEach(() => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); });
  const cfg = Object.assign(SM.blankCfg(), { fill: 'nextOpen', qty: 1, growth: 1, maxLots: 1, minGap: 0, entries: { mode: 'AND', conds: [{ type: 'streakDays', n: 4, dir: 'down' }] }, exits: { mode: 'OR', conds: [{ type: 'avgPct', dir: 'down', pct: 5 }, { type: 'avgPct', dir: 'up', pct: 6 }, { type: 'holdDays', n: 5 }] } });
  const r = SM.runBacktest(d, cfg, S), t0 = r.trades[0]; assert(t0, JSON.stringify(r.summary)); const bi = d.d.indexOf(t0.buyDate), si = d.d.indexOf(t0.sellDate); assert.equal(si - bi, 6, `${t0.buyDate}→${t0.sellDate}`); // 5거래일 보유 신호 다음 날 시가
});
t('재최적화 전략: 값이 바뀐 전략의 핵심 설정이 반영됨(RSI 33·볼린저 1.5배·K 0.9·골든크로스 RSI 80 등)', () => {
  const g = (id) => SM.EXAMPLES.find((e) => e.id === id).mk(), lv = (c) => SM.exprLeaves(SM.exprOf(c.entries)), lx = (c) => SM.exprLeaves(SM.exprOf(c.exits));
  assert.equal(lv(g('k-rsi')).find((x) => x.type === 'rsi').v, 30); assert.equal(lv(g('k-bb')).find((x) => x.type === 'bb').k, 1.5);
  assert.equal(lv(g('ll-vb')).find((x) => x.type === 'volBreak').k, 0.9); assert(!lv(g('ll-vb')).some((x) => x.type === 'priceMa'));
  assert.equal(lx(g('up-gc')).find((x) => x.type === 'rsi').v, 80); assert.equal(g('up-gc').maxLots, 3); assert.equal(lv(g('down-streak')).length, 6); /* 연속 하락 + 종목·코스피 120일선 + 헤드앤숄더 제외 + 싼 자리 + 하락 추세 아님 */
  assert.equal(lx(g('k-dip5')).find((x) => x.type === 'avgPct').pct, 20); assert.equal(g('mg-hi').growth, 2); assert(!lx(g('mg-hi')).some((x) => x.dir === 'down'));
  assert.equal(lv(g('rsi2-a')).find((x) => x.type === 'rsi').n, 2);
  for (const e of SM.EXAMPLES) assert(e.res && /종목 앞 70%/.test(e.res) && /뒤 30%/.test(e.res), e.id + ' 시험값');
});
t('거래정지일(시가·고가·저가 0, 종가는 전일 값)은 데이터에서 건너뜀', () => {
  const t = SM.splitTable('date,open,high,low,close,volume\n2025-03-03,100,110,90,105,10\n2025-03-04,0,0,0,105,0\n2025-03-05,106,112,100,108,12\n2025-03-06,108,111,104,109,11\n2025-03-07,109,115,107,114,15\n2025-03-10,114,118,112,117,9\n'), an = SM.analyzeTable(t);
  const r = SM.buildDataset(t, an.cols, { unit: 'shares', useAdj: false }); assert.deepEqual(r.data.d, ['2025-03-03', '2025-03-05', '2025-03-06', '2025-03-07', '2025-03-10']);
  assert(r.warnings.some((w) => /거래정지/.test(w))); assert(r.data.o.every((x) => x > 0) && r.data.l.every((x) => x > 0));
  const cfg = Object.assign(SM.blankCfg(), { fill: 'close', qty: 1, growth: 1, maxLots: 1, entries: { mode: 'AND', conds: [{ type: 'vol', n: 1 }] }, exits: { mode: 'OR', conds: [] } }), res = SM.runBacktest(r.data, cfg, S); assert(Number.isFinite(res.summary.total), '손익이 유한한 수');
});
t('보유 종목 매도 신호: 평단 ±%·순번별 목표/손절/보유기간·트레일링, 신호 임박', () => {
  const d = Array.from({ length: 10 }, (_, i) => `2025-01-${String(i + 1).padStart(2, '0')}`), c = [100, 100, 100, 100, 100, 100, 100, 100, 109, 111], data = { d, o: c, h: c, l: c, c, v: c.map(() => 1), hasVol: true, hasHL: true };
  const cfg = (ex) => Object.assign(SM.blankCfg(), { entries: { mode: 'AND', conds: [{ type: 'vol', n: 1 }] }, exits: { mode: 'OR', conds: ex } });
  const lots = [{ date: '2025-01-02', qty: 2, price: 100 }];
  let r = SM.exitSignalsAt(data, cfg([{ type: 'avgPct', dir: 'up', pct: 10 }]), lots);
  assert.equal(r.asOf, '2025-01-10'); assert.equal(r.avg, 100); assert.equal(r.signals.length, 1); assert.equal(r.signals[0].why, '평단 목표'); assert.equal(Math.round(r.levels.target), 110);
  r = SM.exitSignalsAt(data, cfg([{ type: 'avgPct', dir: 'up', pct: 12 }]), lots); assert.equal(r.signals.length, 0); assert.ok(r.near.length === 1 && r.near[0].gap > 0);
  r = SM.exitSignalsAt(data, cfg([{ type: 'tp', pct: 5 }, { type: 'sl', pct: 5 }]), lots); assert.deepEqual(r.signals.map((x) => x.why), ['목표수익']);
  r = SM.exitSignalsAt(data, cfg([{ type: 'holdDays', n: 5 }]), lots); assert.equal(r.signals[0].why, '보유기간'); assert.ok(r.levels.holdLeft <= 0);
  r = SM.exitSignalsAt(data, cfg([{ type: 'holdDays', n: 20 }]), lots); assert.equal(r.signals.length, 0); assert.equal(r.levels.holdLeft, 12);
  r = SM.exitSignalsAt(data, cfg([{ type: 'trail', pct: 3 }]), lots); assert.equal(r.signals.length, 0); assert.equal(Math.round(r.levels.trail * 10) / 10, 107.7);
  assert.equal(SM.exitSignalsAt(data, cfg([{ type: 'tp', pct: 5 }]), []), null);
});
t('날짜별 신호: 매수 조건 평가·보유 상태 조건 제외·과거 날짜 매도 신호', () => {
  const d = Array.from({ length: 10 }, (_, i) => `2025-01-${String(i + 1).padStart(2, '0')}`), c = [100, 100, 100, 100, 100, 100, 100, 100, 109, 111], v = [1, 1, 1, 5, 1, 1, 1, 1, 1, 1], data = { d, o: c, h: c, l: c, c, v, hasVol: true, hasHL: true };
  const cfg = Object.assign(SM.blankCfg(), { qty: 3, entries: { mode: 'AND', conds: [{ type: 'vol', n: 4 }] }, exits: { mode: 'OR', conds: [{ type: 'avgPct', dir: 'up', pct: 10 }] } });
  assert.equal(SM.entrySignalsAt(data, cfg, 3).length, 1); assert.equal(SM.entrySignalsAt(data, cfg, 3)[0].qty, 3); assert.equal(SM.entrySignalsAt(data, cfg, 4).length, 0);
  const c2 = Object.assign({}, cfg, { entries: { mode: 'AND', conds: [{ type: 'vol', n: 4 }, { type: 'dropLast', pct: 10, basis: 'last' }] } });
  const e = SM.entrySignalsAt(data, c2, 3); assert.equal(e.length, 1); assert.equal(e[0].dynSkipped, true);
  const lots = [{ date: '2025-01-02', qty: 2, price: 100 }];
  assert.equal(SM.exitSignalsAt(data, cfg, lots, 7).signals.length, 0); assert.equal(SM.exitSignalsAt(data, cfg, lots, 8).signals.length, 0); assert.equal(SM.exitSignalsAt(data, cfg, lots, 9).signals.length, 1);
});
t('오늘 할 일 주문표: 날짜별 추첨 순서(겹친 전략 수·이름과 무관), 총 한도·종목당 한도 반영, 소진 시 제외', () => {
  const b = (code, name, close, sname, q) => ({ code, name, close, sname, qtyShown: q });
  const buys = [b('A', 'A사', 10000, 's1', 30), b('A', 'A사', 10000, 's2', 20), b('B', 'B사', 50000, 's1', 10), b('C', 'C사', 20000, 's3', 10)];
  const real = SM.drawOf, order = (date) => SM.buildOrderSheet(buys, { date }).buys.map((x) => x.code), want = (date) => ['A', 'B', 'C'].sort((x, y) => real(date, y) - real(date, x)), ds = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28'];
  ds.forEach((d) => assert.deepEqual(order(d), want(d))); assert.ok(new Set(ds.map((d) => order(d).join())).size > 1); // 날마다 순서가 바뀌고 다시 계산해도 같음
  SM.drawOf = (d, c) => ({ A: 0.9, B: 0.5, C: 0.1 }[c]); /* 아래는 순서를 고정하고 한도만 시험 */
  let r = SM.buildOrderSheet(buys, { budget: 0, per: 0, invested: 0, held: new Set(['B']) });
  assert.deepEqual(r.buys.map((x) => x.code), ['A', 'B', 'C']); assert.equal(r.buys[0].hits.length, 2); assert.equal(r.buys[0].qty, 30); assert.equal(r.remaining, null); assert.equal(r.buys[1].held, true);
  r = SM.buildOrderSheet(buys, { budget: 1000000, per: 200000, invested: 400000, held: new Set() }); // 남은 60만 원, 종목당 20만 원
  assert.equal(r.buys[0].qty, 20); assert.equal(r.buys[0].cut, '종목당 한도'); assert.equal(r.buys[1].qty, 4); assert.equal(r.buys[2].qty, 10); assert.equal(r.remaining, 600000 - 200000 - 200000 - 200000 + 0 === 0 ? 0 : r.remaining);
  r = SM.buildOrderSheet(buys, { budget: 450000, per: 0, invested: 400000 }); assert.equal(r.buys.length, 1); assert.equal(r.buys[0].qty, 5); assert.equal(r.skipped.length, 2); SM.drawOf = real;
  { const n = SM.normalizeState({ settings: { candScope: 'all', myStrats: ['a', 3, 'b'], manualPaper: true } }).settings, d = SM.normalizeState({}).settings; // 후보 범위·내 전략·수동 가상 매매가 다시 불러와도 남음(v1.195)
    assert.equal(n.candScope, 'all'); assert.deepEqual(n.myStrats, ['a', 'b']); assert.equal(n.manualPaper, true); assert.equal(d.candScope, 'mine'); assert.equal(d.myStrats, null); assert.equal(d.manualPaper, false); }
  assert.equal(SM.normalizeState({ settings: { todoBudget: '3000000', todoPer: -5 } }).settings.todoBudget, 3000000); assert.equal(SM.normalizeState({}).settings.todoPer, 0);
});
t('전략별 실제 성과 장부: 순번의 전략 기준 집계, 승률·손익비, 매도 사유, 보유 중 평가', () => {
  const stt = SM.newState(); const st = SM.newStock({ name: 'A', code: '005930', market: 'KR' }); stt.stocks.push(st);
  const a = SM.addLot(st, { date: '2025-03-03', qty: 10, price: 100, strat: { id: 's1', name: '전략A' } }, stt.settings), b = SM.addLot(st, { date: '2025-03-03', qty: 10, price: 100, strat: { id: 's1', name: '전략A' } }, stt.settings), c = SM.addLot(st, { date: '2025-03-03', qty: 10, price: 100 }, stt.settings), d = SM.addLot(st, { date: '2025-03-03', qty: 10, price: 100, strat: { id: 's2', name: '전략B' } }, stt.settings);
  const sell = (lot, price, reason) => SM.recordSale(st, SM.computeSale(st, [{ lotId: lot.id, qty: 10 }], { date: '2025-03-13', price, fx: 1 }, stt.settings), reason);
  sell(a, 120, '목표 도달'); sell(b, 90, '손절'); sell(c, 110);
  st.price = 130;
  const L = SM.stratLedger(stt), A1 = L.rows.find((r) => r.key === 's1'), B1 = L.rows.find((r) => r.key === 's2'), N = L.rows.find((r) => r.name === '(전략 미기록)');
  assert.equal(A1.lines, 2); assert.equal(A1.wins, 1); assert.equal(A1.winRate, 0.5); assert.ok(A1.pf > 1 && A1.pf < 3); assert.equal(Math.round(A1.avgDays), 10);
  assert.equal(N.lines, 1); assert.equal(B1.lines, 0); assert.equal(B1.openLots, 1); assert.equal(Math.round(B1.unrl), 300); assert.ok(Math.abs(B1.unrlRet - 0.3) < 1e-9);
  assert.deepEqual(L.reasons.map((x) => x.name).sort(), ['(미기록)', '목표 도달', '손절'].sort()); assert.ok(SM.SALE_REASONS.includes('손절'));
});
t('주 전략: 여러 전략으로 산 순번은 첫째(주 전략)에만 성과 집계, 참고 전략은 집계 안 함', () => {
  const stt = SM.newState(); const st = SM.newStock({ name: 'A', code: '005930', market: 'KR' }); stt.stocks.push(st);
  const a = SM.addLot(st, { date: '2025-03-03', qty: 10, price: 100, strats: [{ id: 'm', name: '주' }, { id: 'r', name: '참고' }] }, stt.settings);
  assert.equal(SM.lotMain(a).id, 'm'); assert.equal(SM.lotStrats(a).length, 2); assert.equal(SM.lotMain({}), null);
  SM.recordSale(st, SM.computeSale(st, [{ lotId: a.id, qty: 5 }], { date: '2025-03-13', price: 120, fx: 1 }, stt.settings));
  const L = SM.stratLedger(stt), M = L.rows.find((r) => r.key === 'm');
  assert.equal(M.lines, 1); assert.equal(M.openLots, 1); assert.ok(!L.rows.some((r) => r.key === 'r')); assert.equal(L.shared, false);
});
t('청산 분석: 순번·종목 단위로 합쳐 세기, 전략별 순위(30건 이상 2개부터), 손해 원인', () => {
  const stt = SM.newState(), st = SM.newStock({ name: 'A', code: '005930', market: 'KR' }); stt.stocks.push(st);
  const mk = (q, id) => SM.addLot(st, { date: '2025-03-03', qty: q, price: 100, strat: id ? { id, name: '전략' + id } : null }, stt.settings), sell = (l, q, price, date, why) => SM.recordSale(st, SM.computeSale(st, [{ lotId: l.id, qty: q }], { date, price, fx: 1 }, stt.settings), why);
  const a = mk(10, 'x'), b = mk(10, 'x'), c = mk(10, ''); sell(a, 5, 130, '2025-03-10'); sell(a, 5, 120, '2025-03-20', '목표 도달'); sell(b, 5, 150, '2025-03-10'); sell(c, 10, 80, '2025-03-12', '손절');
  const R = SM.rvReal(stt); assert.equal(R.trades.length, 2); assert.equal(R.sales.length, 4); // 나눠 판 a = 1건, 다 안 판 b 는 건수에서 빠지고 누적에만
  const A1 = R.trades.find((t) => t.sid === 'x'); assert.equal(A1.sell, '2025-03-20'); assert.equal(A1.why, '목표 도달'); assert.equal(A1.sp, 125); assert.ok(A1.pnl > 0 && A1.ret > 0.2);
  const cv = SM.rvCurve(R.sales); assert.equal(cv.length, 3); approx(cv[2].cum, R.sales.reduce((s, x) => s + x.pnl, 0), 1e-6);
  const F = (d, side, qty, px, pnl) => ({ d, code: 'P', name: '피', side, st: 'ok', qty, px, fee: 0, tax: 0, pnl });
  const acc = { id: '1', sid: 's', name: '전략 S', fills: [F('2025-01-02', 'B', 10, 100), F('2025-01-05', 'B', 10, 80), F('2025-01-10', 'S', 10, 120, 300), F('2025-01-20', 'S', 10, 70, -200), F('2025-02-01', 'B', 1, 100)] };
  const P = SM.rvPaper([acc, Object.assign({}, acc, { id: '2' })], (x) => x.sid); assert.equal(P.trades.length, 1); assert.equal(P.trades[0].pnl, 100); assert.equal(P.trades[0].cost, 1800); assert.equal(P.trades[0].buy, '2025-01-02'); // 같은 설정 계좌는 한 번만
  const T = (sid, n, ret) => Array.from({ length: n }, (_, i) => ({ sid, strat: sid, pnl: ret * 1000 * (i % 2 ? 3 : -1), ret, days: 1 }));
  const one = SM.rvByStrat(T('a', 30, 0.1).concat(T('b', 29, 0.5))); assert.ok(one.every((r) => r.rank === null)); assert.equal(one[0].level, 'some');
  const two = SM.rvByStrat(T('a', 30, 0.1).concat(T('b', 100, 0.2), T('', 200, 1), T('c', 5, 9))); assert.deepEqual(two.map((r) => [r.sid, r.rank]), [['b', 1], ['a', 2], ['c', null], ['', null]]); assert.equal(two[0].level, 'ok');
  const d = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)), px = (f) => ({ d, c: d.map((_, i) => f(i)) }), t0 = { buy: d[2], sell: d[10], bp: 100, sp: 90 };
  assert.equal(SM.rvCause(t0, px((i) => (i < 10 ? 100 - i / 2 : 90))).k, 'fast'); const g = SM.rvCause(t0, px((i) => (i === 5 ? 112 : i > 20 ? 99 : 90)), px((i) => 100 - i)); assert.equal(g.k, 'give'); approx(g.peak, 0.12); approx(g.afterHi, 0.1); assert.equal(g.aft, 20); assert.ok(g.mkt < -0.03);
  assert.equal(SM.rvCause(Object.assign({}, t0, { bp: 5000, sp: 4500 }), px((i) => (i === 5 ? 105 : 100 - i))).k, 'mid'); assert.equal(SM.rvCause(t0, null).k, 'none'); // 분할 전 매수가로 적혀 있어도 일봉 안에서 비교
});
t('자동매매 준비: 전략 설정 버전(지문)·신호 기록·따름/체결 차이/신호 없는 매수 집계', () => {
  const c1 = { qty: 5, entries: { mode: 'AND', conds: [{ type: 'vol', n: 3 }] }, from: '2025-01-01', to: '' }, c2 = { entries: { conds: [{ n: 3, type: 'vol' }], mode: 'AND' }, qty: 5, from: '', to: '2025-12-31' };
  assert.equal(SM.cfgVer(c1), SM.cfgVer(c2)); assert.match(SM.cfgVer(c1), /^[0-9a-f]{8}$/); assert.notEqual(SM.cfgVer(c1), SM.cfgVer(Object.assign({}, c1, { qty: 6 }))); assert.equal(SM.cfgVer(null), '');
  const stt = SM.newState(); const v = SM.cfgVerKeep(stt, c1); assert.equal(v, SM.cfgVer(c1)); assert.equal(stt.cfgVers[v].cfg.qty, 5); assert.ok(!('from' in stt.cfgVers[v].cfg));
  const st = SM.newStock({ name: 'A', code: '005930', market: 'KR' }); stt.stocks.push(st);
  assert.equal(SM.sigLogAdd(stt, '2025-03-03', [{ code: '005930', sid: 's1', px: 100, qty: 3, ver: v }, { code: '000660', sid: 's1', px: 50, qty: 1 }], [{ code: '005930', sid: 's2', px: 100, qty: 3 }]), true);
  assert.equal(SM.sigLogAdd(stt, '2025-03-03', [{ code: '005930', sid: 's1', px: 100, qty: 3, ver: v }, { code: '000660', sid: 's1', px: 50, qty: 1 }], [{ code: '005930', sid: 's2', px: 100, qty: 3 }]), false); // 같은 내용은 다시 저장 안 함
  assert.equal(SM.sigLogAdd(stt, 'bad', [{ code: 'x' }], []), false);
  SM.addLot(st, { date: '2025-03-04', qty: 3, price: 101, strats: [{ id: 's1', name: '전략1', ver: v }] }, stt.settings); // 신호 따라 산 매수(+1%)
  SM.addLot(st, { date: '2025-02-01', qty: 1, price: 90 }, stt.settings); // 기록 시작 전 매수: 집계 안 함
  SM.addLot(st, { date: '2025-03-05', qty: 1, price: 95 }, stt.settings); // 신호 창 안이라 ‘따름’에 묶임
  SM.sigLogAdd(stt, '2025-03-20', [], [{ code: '005930', sid: 's2', px: 110, qty: 1 }]);
  SM.addLot(st, { date: '2025-03-25', qty: 1, price: 99 }, stt.settings); // 신호 없이 산 매수
  const R = SM.sigLogReport(stt);
  assert.equal(R.days, 2); assert.equal(R.buys, 2); assert.equal(R.followed, 1); assert.ok(Math.abs(R.slip - 0.01) < 1e-9); assert.equal(R.sells, 2); assert.equal(R.sold, 0);
  assert.equal(R.manual.length, 1); assert.equal(R.manual[0].date, '2025-03-25');
  const s1 = R.bySid.find((r) => r.sid === 's1'); assert.equal(s1.buys, 2); assert.equal(s1.followed, 1); assert.equal(s1.same, 1);
  const n = SM.normalizeState(JSON.parse(JSON.stringify(stt))); assert.equal(Object.keys(n.sigLog.days).length, 2); assert.ok(n.cfgVers[v]); assert.equal(n.stocks[0].lots[0].strat.ver, v);
  for (let i = 0; i < 260; i++) SM.sigLogAdd(stt, `2030-01-${String(i).padStart(3, '0')}`.replace(/-(\d{3})$/, (m, d) => '-' + String(1 + (i % 28)).padStart(2, '0')) , [{ code: 'Z' + i, sid: 's', px: 1, qty: 1 }], []);
});
t('자동 가상매매 엔진: 신호 다음 날 시가 체결·보유일 매도·상한가/거래정지 취소·다시 돌려도 같은 날은 고치지 않음', () => {
  const L = (t, o) => { const x = { type: t }; SM.COND_DEFS[t].params.forEach((q) => { x[q.k] = q.def; }); return Object.assign(x, o || {}); };
  const days = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10));
  const mk = (f) => { const d = { d: days.slice(), o: [], h: [], l: [], c: [], v: [] }; days.forEach((_, i) => { const c = 100 + i; d.o.push(c); d.h.push(c + 1); d.l.push(c - 1); d.c.push(c); d.v.push(i === 20 ? 2000000 : 900000); }); if (f) f(d); return d; }; // 거래량 1% 한도(9천 주)가 매수 수량보다 큼
  const A1 = mk(), B1 = mk((d) => { d.o[21] = Math.round(d.c[20] * 1.3); }), C1 = mk((d) => { for (const k of ['d', 'o', 'h', 'l', 'c', 'v']) d[k].splice(21, 1); });
  const univ = new Map([['A', A1], ['B', B1], ['C', C1]]);
  const cfg = SM.blankCfg(); Object.assign(cfg, { qtyMode: 'amount', qty: 1000000, maxLots: 1, growth: 1, fill: 'nextOpen' }); const e = [L('vol', { n: 1500000 })]; cfg.entries = { mode: 'AND', conds: e, expr: { op: 'AND', items: e } }; const x = [L('holdDays', { n: 3 })]; cfg.exits = { mode: 'OR', conds: x, expr: { op: 'OR', items: x } };
  const S0 = Object.assign(SM.DEFAULT_SETTINGS(), { kr: { buyFee: 0, sellFee: 0, sellTax: 0 } });
  const a = SM.paNew({ sid: 's', name: '시험', cfg, start: days[15], cash: 10000000, per: 2000000, slip: 0 });
  assert.equal(SM.paStep(a, univ, S0, { end: days[30] }), 16); assert.equal(a.last, days[30]);
  const ok = a.fills.filter((f) => f.st === 'ok'), buyA = ok.find((f) => f.code === 'A' && f.side === 'B'), sellA = ok.find((f) => f.code === 'A' && f.side === 'S');
  assert.equal(buyA.d, days[21]); assert.equal(buyA.px, A1.o[21]); assert.equal(buyA.qty, Math.floor(1000000 / A1.c[20])); assert.equal(buyA.sd, days[20]);
  assert.ok(sellA && sellA.d > buyA.d && sellA.pnl > 0, JSON.stringify(sellA));
  assert.ok(a.fills.some((f) => f.code === 'B' && f.st === 'cancel' && /상한가/.test(f.note))); assert.ok(a.fills.some((f) => f.code === 'C' && f.st === 'cancel' && /시세 없음/.test(f.note)));
  const snap = JSON.stringify(a); assert.equal(SM.paStep(a, univ, S0, { end: days[30] }), 0); assert.equal(JSON.stringify(a), snap); // 같은 날은 다시 계산하지 않음
  assert.equal(SM.paStep(a, univ, S0, { end: days[35] }), 5); assert.equal(a.eq.length, 21);
  const sm = SM.paSummary(a, univ); assert.equal(sm.sells, 1); assert.equal(sm.winRate, 1); assert.ok(sm.ret > 0); assert.ok(Math.abs(sm.equity - a.cash) < 1); // 다 팔아 현금만
  assert.equal(SM.paEndDate(new Map([['x', { d: ['2026-01-01', '2026-01-02'] }], ['y', { d: ['2026-01-01'] }], ['z', { d: ['2026-01-01', '2026-01-02'] }], ['w', { d: ['2026-01-01', '2026-01-02'] }], ['v', { d: ['2026-01-01', '2026-01-02'] }]])), '2026-01-01');
  const N = SM.paNormalize({ accts: [a, { id: 'bad' }] }); assert.equal(N.accts.length, 1);
});
t('언제 파는지 한 줄(exitPlan)·코스피에 넣었다면(rvBench)', () => {
  const mk = (signals, levels, near) => ({ close: 100, signals, near: near || [], levels: Object.assign({ target: null, stop: null, trail: null, holdLeft: null }, levels) });
  assert.equal(SM.exitPlan(null), null); assert.equal(SM.exitPlan(mk([], {})).k, 'hold');
  { const p = SM.exitPlan(mk([], { stop: 80, trail: 90, target: 120, holdLeft: 3 })); assert.equal(p.t, '손절선 90(−10.0%) · 목표 120(+20.0%) · 3거래일 남음'); } // 더 가까운 손절선
  assert.equal(SM.exitPlan(mk([], { upHold: true, holdLeft: -2 })).t, '상승 추세가 꺾이면 매도'); assert.equal(SM.exitPlan(mk([], { stop: 98 }, [{ why: '손절' }])).k, 'near');
  assert.deepEqual([SM.exitPlan(mk([{ why: '손절' }], {})).k, SM.exitPlan(mk([{ why: '분할 익절' }], {})).t], ['sell', '매도 신호 · 분할 익절(일부만)']);
  const idx = { d: ['2025-01-01', '2025-01-02', '2025-01-03'], c: [100, 110, 121] }, T = (buy, sell, cost, pnl, market) => ({ buy, sell, cost, pnl, market }); const b = SM.rvBench([T('2025-01-01', '2025-01-03', 1000, 100), T('2025-01-02', '2025-01-03', 1000, -50), T('2025-01-01', '2025-01-03', 9999, 1, 'US'), T('2024-01-01', '2025-01-03', 5, 5)], idx);
  assert.equal(b.n, 2); assert.equal(b.mine, 50); approx(b.idx, 210 + 100, 1e-9); assert.equal(SM.rvBench([], idx), null); assert.equal(SM.rvBench([T('a', 'b', 1, 1)], null), null);
});
t('규칙대로 했다면: 신호 다음 날 시가, 일찍·늦게·규칙대로·신호 전, 분할 익절, 분할 전 가격, 합계', () => {
  const d = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)), c = d.map((_, i) => 100 + i), data = { d, c, o: c.map((x) => x + 0.5) }, cfg = (...conds) => ({ entries: { mode: 'AND', conds: [] }, exits: { mode: 'OR', conds } }), L = (id, i, price) => ({ id, date: d[i], price: price || c[i], qty: 10 });
  const hd = SM.rvRuleExits([L('a', 2), L('b', 5)], data, cfg({ type: 'holdDays', n: 5 })); assert.deepEqual([hd.get('a').date, hd.get('a').px, hd.get('a').open], [d[8], 108.5, false]); assert.equal(hd.get('b').date, d[11]); // 5거래일 채운 날 신호 → 다음 날 시가, 순번마다 따로
  const av = SM.rvRuleExits([L('a', 0), L('b', 10)], data, cfg({ type: 'avgPct', dir: 'up', pct: 8.5 })); assert.equal(av.get('a').date, d[10]); assert.equal(av.get('b').date, d[21]); // a가 +8.5%로 먼저 팔린 다음에는 b만의 평단
  const op = SM.rvRuleExits([L('a', 2)], data, cfg({ type: 'tp', pct: 90 })).get('a'); assert.ok(op.open); assert.equal(op.px, c[29]);
  const pt = SM.rvRuleExits([L('a', 0)], data, cfg({ type: 'tpPart', pct: 9.5, part: 50 }, { type: 'tp', pct: 19.5 })).get('a'); approx(pt.px, 0.5 * 111.5 + 0.5 * 121.5, 1e-9); assert.equal(pt.date, d[21]);
  const sp = SM.rvRuleExits([L('a', 2, 5100)], data, cfg({ type: 'holdDays', n: 5 })).get('a'); assert.equal(sp.near, false); assert.equal(sp.px, 108.5); assert.equal(SM.rvRuleExits([{ id: 'z', date: '2024-01-01', price: 1, qty: 1 }], data, cfg({ type: 'holdDays', n: 5 })).get('z').err, 'data');
  const T = (j, sp0) => ({ sell: d[j], sp: sp0 || c[j], cost: 1000, pnl: 0 }), A0 = hd.get('a'), e = SM.rvRuleCmp(T(5), A0, data), l = SM.rvRuleCmp(T(20), A0, data), s = SM.rvRuleCmp(T(7), A0, data); assert.deepEqual([e.k, l.k, s.k, s.diff], ['early', 'late', 'same', 0]); approx(e.diff, 1000 * (108.5 / 105 - 1), 1e-9); assert.ok(l.diff < 0);
  assert.equal(SM.rvRuleCmp(T(5), op, data).k, 'early'); assert.equal(SM.rvRuleCmp({ sell: '2025-03-01', cost: 1, pnl: 0 }, A0, data).k, 'none');
  const R = SM.rvRuleSum([[T(5), e], [T(20), l], [T(7), s], [T(7), { k: 'none', err: 'sid' }]].map(([t, x]) => ({ t, c: x }))); assert.deepEqual([R.n, R.early.n, R.late.n, R.same.n, R.none.sid], [3, 1, 1, 1, 1]); approx(R.rule, e.diff + l.diff, 1e-9);
  assert.equal(SM.rvRuleHasExit(cfg()), false); assert.equal(SM.rvRuleHasExit(cfg({ type: 'tp', pct: 5 })), true);
  const stt = { cfgVers: { v1: { cfg: { a: 1 } } }, strategies: [{ id: 'x', cfg: { a: 3 } }] }; assert.deepEqual([SM.rvRuleCfg(stt, { strats: [{ id: 'x', cfg: { a: 2 } }] }, { strat: { id: 'x', ver: 'v1' } }).cfg.a, SM.rvRuleCfg(stt, { strats: [{ id: 'x', cfg: { a: 2 } }] }, { strat: { id: 'x' } }).cfg.a, SM.rvRuleCfg(stt, {}, { strat: { id: 'x' } }).cfg.a, SM.rvRuleCfg(stt, {}, {})], [1, 2, 3, null]); // 살 때 기록된 설정이 먼저
});
t('견딜 손실로 투자금 정하기: 비중 = 손실 ÷ (과거 낙폭 × 1.3), 한 칸·살 돈은 비중 안에서, 비우면 전과 같음, 채우면 살 돈 0', () => {
  const s = SM.allocShare(1e7, 2e6, 20); assert.deepEqual([s.pct, s.stock, s.keep], [38, 3800000, 6200000]); assert.ok(s.stock * s.bad <= 2e6); assert.equal(SM.allocShare(1e7, 0, 20).pct, 100); assert.equal(SM.allocShare(1e7, 9e6, 20).pct, 100); assert.ok(SM.allocDd(5) > SM.allocDd(20) && SM.allocDd(20) > SM.allocDd(25) && SM.allocDd(25) > SM.allocDd(50));
  const st = SM.newState(), k = SM.newStock({ name: 'x', code: 'H' }); SM.addLot(k, { date: '2026-12-01', qty: 10, price: 50000, fee: 0 }, st.settings); SM.setPrice(k, 50000); st.stocks.push(k);
  assert.ok(SM.allocSet(st, 1e7, 20, '2026-12-30', 100000).err); assert.ok(SM.allocSet(st, 1e7, 20, '2026-12-30', -5).err); assert.equal(st.settings.alloc, null); assert.ok(SM.allocSet(st, 1e7, 20, '2026-12-30', 2e6).ok);
  let a = SM.allocOf(st); assert.deepEqual([a.equity, a.pool, a.keep, a.per, a.cash, a.loss, a.full], [10000000, 3800000, 6200000, 190000, 3300000, 2000000, false]);
  const n = SM.normalizeState(JSON.parse(JSON.stringify(st))); assert.deepEqual(n.settings.alloc, st.settings.alloc);
  SM.setPrice(k, 1000000); a = SM.allocOf(st); assert.deepEqual([a.cash, a.full, a.over], [0, true, 0]); assert.ok(SM.allocSet(st, 1e8, 20, '2026-12-30').ok); assert.ok(!('pct' in st.settings.alloc)); assert.equal(SM.allocOf(st).pct, 100);
});
t('자금 자동 배분: 총 자산 ÷ 칸, 손익 따라 변함, 보유·빈 칸·현금·비싼 주식·이미 산 후보', () => {
  const st = SM.newState(), k = SM.newStock({ name: '보유', code: 'H' }); SM.addLot(k, { date: '2026-12-01', qty: 10, price: 50000, fee: 0 }, st.settings); SM.setPrice(k, 60000); st.stocks.push(k);
  assert.ok(SM.allocSet(st, 100000, 20).err); assert.equal(SM.allocOf(st), null); assert.ok(SM.allocSet(st, 10000000, 20, '2026-12-25').ok);
  let a = SM.allocOf(st); assert.deepEqual([a.equity, a.value, a.cash, a.per, a.used, a.free], [10000000, 600000, 9400000, 500000, 1, 19]);
  SM.setPrice(k, 70000); a = SM.allocOf(st); assert.deepEqual([a.equity, a.cash, a.per], [10100000, 9400000, 505000]); // 평가이익 10만 원만큼 커지고 현금은 그대로
  const c = SM.computeSale(k, [{ lotId: k.lots[0].id, qty: 10 }], { price: 70000, date: '2026-12-26' }, st.settings); SM.recordSale(k, c); a = SM.allocOf(st);
  assert.equal(a.used, 0); assert.equal(a.value, 0); assert.ok(Math.abs(a.equity - a.cash) < 1 && a.equity < 10100000 && a.equity > 10090000); // 팔면 세금·수수료만큼 줄고 모두 현금
  const n = SM.normalizeState(JSON.parse(JSON.stringify(st))); assert.deepEqual(n.settings.alloc, st.settings.alloc); assert.equal(SM.normalizeState({ settings: { alloc: { total: 'x' } } }).settings.alloc, null);
  const real = SM.drawOf; SM.drawOf = (d, x) => 1 - 'ABCDEFG'.indexOf(x) / 10; const b = (code, close) => ({ code, name: code, close, sname: 's', qtyShown: 999 }), run = (al, held) => SM.buildOrderSheet([b('A', 30000), b('B', 600000), b('C', 100000), b('D', 100000), b('E', 100000), b('F', 100000)], { date: 'd', held: new Set(held || []), alloc: Object.assign({ per: 500000, cash: 5000000, free: 10 }, al) }), show = (r) => [r.buys.map((x) => x.code + x.qty).join(), r.skipped.map((x) => x.name).join(), r.remaining];
  assert.deepEqual(show(run({}, ['C'])), ['A16,D5,E5,F5', 'B,C', 5000000 - 480000 - 1500000]); // 전략 수량(999) 대신 한 칸 금액
  assert.deepEqual(show(run({ free: 1 })), ['A16', 'B,C,D,E,F', 4520000]);
  { const r = run({ cash: 1300000 }); assert.deepEqual(show(r), ['A16,C5,D3', 'B,E,F', 20000]); assert.equal(r.buys[2].cut, '남은 현금만큼'); }
  { const r = run({ free: 1, bought: new Map([['A', 15], ['C', 2]]) }, ['A', 'C']); assert.deepEqual(show(r), ['A15,C5,D5', 'B,E,F', 4500000]); } // 산 후보는 남고 칸·현금은 다시 쓰지 않음
  SM.drawOf = real;
});
t('닮은 전략·시장보다 못한 전략 자동 숨김: 직접 켠 것·직접 고른 내 전략은 보이고, 남긴 전략·핵심 전략은 숨기지 않음', () => {
  const ids = SM.EXAMPLES.map((e) => e.id), st = SM.newState(), dup = Object.keys(SM.DUP_OF), low = SM.LOW_IDS;
  dup.forEach((k) => assert.ok(ids.includes(k) && ids.includes(SM.DUP_OF[k]) && !SM.DUP_OF[SM.DUP_OF[k]] && !SM.CORE_IDS.includes(k), k));
  assert.ok(low.every((k) => ids.includes(k) && !dup.includes(k))); const cau = SM.CAUTION_IDS; assert.ok(cau.every((k) => SM.hiddenIds(st).has('seed-' + k) && !dup.includes(k) && !low.includes(k))); assert.equal(SM.hiddenIds(st).size, dup.length + low.length + cau.length); st.settings.showStrats = ['seed-up-gc']; st.settings.myStrats = ['seed-mg-hi']; st.settings.hiddenStrats = ['x'];
  const h = SM.hiddenIds(SM.normalizeState(JSON.parse(JSON.stringify(st)))); assert.ok(h.has('x') && !h.has('seed-up-gc') && !h.has('seed-mg-hi') && h.has('seed-wp-bb10')); assert.equal(h.size, dup.length + low.length + cau.length - 1); assert.ok(h.has('seed-nw-flow'));
});
t('매도 기준 없는 보유 종목: 전략 연결·매도 조건·알림 끔·관심·미국 주식 구분', () => {
  const x = { type: 'holdDays', n: 3 }, cfg = Object.assign(SM.blankCfg(), { exits: { mode: 'OR', conds: [x], expr: { op: 'OR', items: [x] } } }), none = Object.assign(SM.blankCfg(), { exits: { mode: 'OR', conds: [], expr: { op: 'OR', items: [] } } });
  const mk = (name, o, lot) => { const s = Object.assign(SM.newStock({ name, code: name }), o); s.lots = [Object.assign({ id: name, date: '2026-12-01', qty: 5, price: 10 }, lot)]; return s; }, q = { id: 's1', name: '가', cfg };
  const st = SM.newState(); st.stocks = [mk('없음'), mk('연결', { strats: [q] }), mk('기록일치', { strats: [q] }, { strat: { id: 's1', name: '가' } }), mk('기록다름', { strats: [q] }, { strat: { id: 's9', name: '나' } }), mk('매도조건없음', { strats: [{ id: 's2', name: '다', cfg: none }] }), mk('끔', { noExitOk: true }), mk('관심', { watch: true }), mk('미국', { market: 'US' })];
  assert.deepEqual(SM.noExitStocks(st).map((s) => [s.name, s.qty]), [['없음', 5], ['기록다름', 5], ['매도조건없음', 5]]);
  assert.equal(SM.normalizeState(JSON.parse(JSON.stringify(st))).stocks.find((s) => s.name === '끔').noExitOk, true);
});
t('2단계 내 신호(myPlan)·알림 본문·서버 계좌 이어받기·서비스 계정 JWT 서명', () => {
  const L = (t, o) => { const x = { type: t }; SM.COND_DEFS[t].params.forEach((q) => { x[q.k] = q.def; }); return Object.assign(x, o || {}); };
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10));
  const mk = (vol) => { const d = { d: days.slice(), o: [], h: [], l: [], c: [], v: [] }; days.forEach((_, i) => { const c = 100 + i; d.o.push(c); d.h.push(c + 1); d.l.push(c - 1); d.c.push(c); d.v.push(i === 29 ? vol : 1000); }); return d; };
  const univ = new Map([['A', mk(5000)], ['B', mk(10)], ['H', mk(5000)]]), names = new Map([['A', '에이'], ['B', '비'], ['H', '보유주']]);
  const cfgOf = (n) => { const c = SM.blankCfg(); Object.assign(c, { qtyMode: 'amount', qty: 1000000, maxLots: 1 }); const e = [L('vol', { n })]; c.entries = { mode: 'AND', conds: e, expr: { op: 'AND', items: e } }; const x = [L('holdDays', { n: 3 })]; c.exits = { mode: 'OR', conds: x, expr: { op: 'OR', items: x } }; return c; };
  const st = SM.newState();
  st.strategies = [{ id: 's1', name: '거래량 전략 : 설명', cfg: cfgOf(2000) }, { id: 's2', name: '예시 · 둘째', cfg: cfgOf(3000) }, { id: 's3', name: '숨긴 전략', cfg: cfgOf(1) }, { id: 's4', name: '주의 전략', cfg: cfgOf(1), folder: SM.CAUTION_FOLDER }];
  st.settings.hiddenStrats = ['s3'];
  const h = SM.newStock({ name: '보유주', code: 'H' }); h.strats = [{ id: 's1', name: '거래량 전략', cfg: cfgOf(2000) }]; h.lots = [{ id: 'l1', date: days[10], qty: 7, price: 105, strat: { id: 's1', name: '거래량 전략' } }]; st.stocks.push(h);
  const x = SM.newStock({ name: '다른 시장', code: 'X' }); x.strats = h.strats; x.lots = [{ id: 'l2', date: days[10], qty: 1, price: 1 }]; st.stocks.push(x);
  { // v1.201 앱과 같은 후보 기준: 기본 = 내 종목에 쓰인 전략(s1)만, 직접 고르면 그것, ‘전체’면 모두. 시험 중인 가상 계좌 전략은 안 섞임
    const c = JSON.parse(JSON.stringify(st)), N0 = require('../tools/notify.js'); c.paperAuto = { accts: [SM.paNew({ sid: 's2', name: '둘째', cfg: cfgOf(3000), start: days[20] })] };
    let p = SM.myPlan(c, univ, { names }); assert.deepEqual([p.scope, p.stratN, p.buys.map((b) => b.strats)], ['mine', 1, [['거래량 전략']]]); assert.ok(/내 전략 1개 기준/.test(N0.messageOf(p)), N0.messageOf(p));
    c.settings.myStrats = ['s2']; p = SM.myPlan(c, univ, { names }); assert.deepEqual([p.scope, p.buys[0].strats], ['mine', ['둘째']]);
    const e = SM.newState(); e.strategies = SM.EXAMPLES.map((x) => ({ id: 'seed-' + x.id, name: x.name, cfg: x.mk() })); const sc = SM.myStratScope(e); assert.ok(sc.core && [...sc.ids].sort().join() === 'seed-nw-brk,seed-nw-dip,seed-nw-lead'); e.settings.myStrats = [...sc.ids]; assert.ok(SM.myStratScope(e).core && SM.myStratScope(e).manual); e.settings.myStrats = [...sc.ids, 'seed-k-bb']; assert.ok(!SM.myStratScope(e).core); e.settings.myStrats = null;
    p = SM.myPlan(e, univ, { names }); assert.deepEqual([p.scope, p.stratN], ['core', sc.ids.size]);
  }
  st.settings.candScope = 'all'; // 아래는 ‘전체’ 범위
  const P = SM.myPlan(st, univ, { names });
  assert.equal(P.date, days[29]);
  assert.deepEqual(P.sells.map((s) => [s.code, s.qty, s.sname]), [['H', 7, '거래량 전략']]); // 보유일 3일 넘음 → 매도
  assert.deepEqual(P.buys.map((b) => [b.code, b.n]), [['A', 2]]); // 보유 종목 제외 · 숨김·주의 폴더 전략 제외 · 거래량 부족 B 제외
  assert.deepEqual(P.buys[0].strats, ['거래량 전략', '둘째']); assert.deepEqual(P.stale, ['X']);
  const N = require('../tools/notify.js'), msg = N.messageOf(P, [{ name: '계좌<1>', sum: { ret: 0.05, pos: [1], pend: [] } }]);
  assert.ok(/매도<\/b> 1건/.test(msg) && /보유주 7주/.test(msg) && /에이 129원 — 전략 2개/.test(msg) && /계좌&lt;1&gt;: \+5\.0%/.test(msg) && msg.length < 4096, msg);
  { // 자료 검산: 걸린 종목은 매수 후보·가상 계좌 매수에서 빠지고 매도 신호는 그대로, 텔레그램에 한 줄
    const u2 = new Map([...univ].map(([k, d]) => [k, Object.assign({}, d)])); SM.hold = { A: { d: days[29], k: 'rng', n: '에이' }, H: { d: days[29], k: 'gap', n: '보유주' } }; for (const [k, d] of u2) SM.withEarn(d, k); SM.hold = null;
    const p2 = SM.myPlan(st, u2, { names }); assert.deepEqual(p2.buys, []); assert.equal(p2.sells.length, 1);
    const pa = (u) => { const a = SM.paNew({ sid: 's1', name: '검산', cfg: cfgOf(2000), start: days[25], cash: 1e7, per: 2e6, slip: 0 }); SM.paStep(a, u, st.settings, { names }); return a.pend.map((o) => o.code).sort(); }; assert.deepEqual(pa(univ), ['A', 'H']); assert.deepEqual(pa(u2), []);
    const ck = { date: days[29], n: 351, hold: {} }, m = (c) => N.messageOf(P, [], { check: c }); if (P.buys.length) { const z = P.buys[0]; assert.ok(z.code); assert.ok(m(Object.assign({}, ck, { risk: { [z.code]: { f: [['시장경보 지정', 'd']] } } })).includes(`⚠️${z.name}(시장경보)`)); assert.ok(!/시장경보/.test(m(ck))); } else assert.fail('매수 후보 없음'); assert.ok(/351종목 이상 없음/.test(m(ck))); assert.ok(/1종목은 자료 이상·거래정지·관리종목이라 매수 신호에서 뺐습니다\(에이\)/.test(m(Object.assign({}, ck, { hold: { A: { n: '에이' } } })))); assert.ok(/검산이 이날 것까지 되지 않았/.test(m(Object.assign({}, ck, { date: days[0] })))); assert.ok(!/검산/.test(msg)); }
  { const p = N.paperState, H = require('../tools/health.js').healthOf; assert.deepEqual([p([], days[5]), p([{ start: days[1], last: days[5] }], days[5]), p([{ start: days[9], last: '' }], days[5]), p([{ start: days[1], last: days[4] }], days[5]), p([{ start: days[1], last: '' }], days[5])], ['ok', 'ok', 'ok', 'late', 'late']);
    const h = H({ H_CALC: 'success', H_CAND: 'failure', H_NOTIFY: 'skipped', H_PAPER: 'late' }, days[5], 0); assert.deepEqual([h.calc, h.cand, h.save, h.notify, h.paper, h.date], ['ok', 'fail', 'skip', 'skip', 'late', days[5]]); }
  // 서버가 더 멀리 처리한 가상 계좌를 이어받음(같은 설정일 때만)
  st.paperAuto = { accts: [SM.paNew({ id: 'pa1', sid: 's1', name: '계좌', cfg: cfgOf(2000), start: days[20], cash: 1e7, per: 2e6, slip: 0 })] };
  const r1 = N.runOnce(JSON.parse(JSON.stringify(st)), null, univ, names, {});
  assert.equal(r1.doc.paper.pa1.last, days[29]); assert.ok(r1.doSend); assert.equal(st.paperAuto.accts[0].last, '');
  const r2 = N.runOnce(JSON.parse(JSON.stringify(st)), Object.assign({}, r1.doc, { sent: { date: days[29], ok: true } }), univ, names, {});
  assert.equal(r2.doSend, false); assert.equal(r2.doc.paper.pa1.eq.length, r1.doc.paper.pa1.eq.length); // 같은 날은 다시 안 보냄 · 이어받아 다시 계산 안 함
  assert.equal(N.runOnce(JSON.parse(JSON.stringify(st)), Object.assign({}, r1.doc, { sent: { date: days[29], ok: true } }), univ, names, { force: true }).doSend, true);
  // 앱 쪽 이어받기 규칙(ui-paper.js mergeServer와 같은 조건): 같은 id·같은 ver·더 멀리 처리
  const srvA = r1.doc.paper.pa1, loc = st.paperAuto.accts[0]; assert.ok(srvA.ver === loc.ver && srvA.last > loc.last);
  // 별도 저장(app/pa_<id>) 계좌: 그 문서를 이어서 처리해 paOut으로 돌려주고 server 문서(paper)에는 넣지 않음. 옮겨진 예전 계좌는 다시 처리 안 함
  const pa2 = SM.paNew({ id: 'pa2', sid: 's1', name: '별도', cfg: cfgOf(2000), start: days[20], cash: 1e7, per: 2e6, slip: 0 });
  const r3 = N.runOnce(JSON.parse(JSON.stringify(st)), null, univ, names, { paper: [pa2], paperIds: new Set(['pa1', 'pa2']) });
  assert.deepEqual(r3.paOut.map((a) => [a.id, a.last]), [['pa2', days[29]]]); assert.ok(r3.paOut[0].upd > 0); assert.deepEqual(Object.keys(r3.doc.paper), []); assert.equal(pa2.last, '');
  const r4 = N.runOnce(JSON.parse(JSON.stringify(st)), null, univ, names, { paper: r3.paOut }); assert.equal(r4.paOut.length, 0); assert.deepEqual(Object.keys(r4.doc.paper), ['pa1']); // 더 처리할 날 없음 → 안 씀
  // JWT: RS256 서명이 공개키로 검증됨
  const { generateKeyPairSync, createVerify } = require('crypto'), kp = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwt = N.jwtOf({ client_email: 'x@y.iam.gserviceaccount.com', private_key: kp.privateKey.export({ type: 'pkcs8', format: 'pem' }) }, 1700000000000), [hd, bd, sg] = jwt.split('.');
  assert.ok(createVerify('RSA-SHA256').update(hd + '.' + bd).verify(kp.publicKey, Buffer.from(sg, 'base64url')));
  const body = JSON.parse(Buffer.from(bd, 'base64url').toString()); assert.equal(body.scope, 'https://www.googleapis.com/auth/datastore'); assert.equal(body.exp - body.iat, 3600);
});
t('3단계 계좌 대사(brokerRecon): 수량 차이·앱에만·증권사에만·평단 차이·기록 안 된 체결·무시 목록', () => {
  const st = SM.newState();
  const a = SM.newStock({ name: '에이', code: 'A' }); a.lots = [{ id: 'a1', no: 1, date: '2026-12-01', qty: 10, price: 100 }]; a.sales = [];
  const b = SM.newStock({ name: '비', code: 'B' }); b.lots = [{ id: 'b1', no: 1, date: '2026-12-01', qty: 5, price: 200 }, { id: 'b2', no: 2, date: '2026-12-10', qty: 3, price: 210 }]; b.sales = [];
  const c = SM.newStock({ name: '씨', code: 'C' }); c.lots = [{ id: 'c1', no: 1, date: '2026-11-01', qty: 2, price: 50 }]; c.sales = [];
  const w = SM.newStock({ name: '관심', code: 'W', watch: true }); w.lots = [];
  st.stocks.push(a, b, c, w);
  const bk = { hold: [{ code: 'A', name: '에이', qty: 10, avg: 103 }, { code: 'B', name: '비', qty: 10, avg: 205 }, { code: 'D', name: '디', qty: 1, avg: 9 }],
    fills: [{ d: '2026-12-10', side: 'B', code: 'B', name: '비', qty: 3, px: 210 }, { d: '2026-12-11', side: 'B', code: 'B', name: '비', qty: 1, px: 199 }, { d: '2026-12-11', side: 'B', code: 'B', name: '비', qty: 1, px: 201 }, { d: '2026-12-12', side: 'S', code: 'C', name: '씨', qty: 2, px: 60 }, { d: '2026-11-01', side: 'B', code: 'C', name: '씨', qty: 2, px: 50 }] };
  let R = SM.brokerRecon(st, bk, { since: '2026-12-05' });
  const k = Object.fromEntries(R.rows.map((r) => [r.code, r.kind]));
  assert.deepEqual(k, { A: 'avg', B: 'qty', C: 'onlyApp', D: 'onlyBk' });
  assert.deepEqual(R.props.map((p) => [p.d, p.side, p.code, p.qty, p.px]), [['2026-12-12', 'S', 'C', 2, 60], ['2026-12-11', 'B', 'B', 2, 200]]); // 같은 날 체결은 합쳐 평균가, 이미 기록된 12-10 매수·since 이전은 제외
  assert.equal(R.ok, false); assert.equal(R.n, 5);
  st.brokerIgn = ['acct|C', '2026-12-11|B|B']; R = SM.brokerRecon(st, bk, { since: '2026-12-05' });
  assert.ok(!R.rows.some((r) => r.code === 'C') && !R.props.length);
  SM.addLot(b, { date: '2026-12-11', qty: 2, price: 200 }, SM.DEFAULT_SETTINGS()); st.brokerIgn = ['acct|C']; R = SM.brokerRecon(st, Object.assign({}, bk, { hold: bk.hold.filter((h) => h.code !== 'D') }), { since: '2026-12-05' });
  assert.ok(['ok', 'avg'].includes(R.rows.find((r) => r.code === 'B').kind)); assert.ok(R.ok, JSON.stringify(R)); // 5+3+2 = 10주로 맞춰지면 일치
  assert.equal(SM.normalizeState(JSON.parse(JSON.stringify(st))).brokerIgn.length, 1);
});
t('가상 계좌 정확도: 액면분할 환산(보유·주문·신호)·돈이 모자랄 때 추첨 순서·예전 계좌는 그대로·넓은 종목은 서버만', () => {
  const L = (t, o) => { const x = { type: t }; SM.COND_DEFS[t].params.forEach((q) => { x[q.k] = q.def; }); return Object.assign(x, o || {}); };
  const days = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10));
  const mk = (sig, split, f) => { const d = { d: days.slice(), o: [], h: [], l: [], c: [], v: [], hasVol: true }; days.forEach((_, i) => { const m = split != null && i >= split ? 1 / f : 1, c = 10000 * m; d.o.push(c); d.h.push(c * 1.01); d.l.push(c * 0.99); d.c.push(c); d.v.push((i === sig ? 2000000 : 900000) / m); }); return d; };
  const cfg = SM.blankCfg(); Object.assign(cfg, { qtyMode: 'amount', qty: 1000000, maxLots: 1, growth: 1, fill: 'nextOpen' }); const e = [L('vol', { n: 1500000 })]; cfg.entries = { mode: 'AND', conds: e, expr: { op: 'AND', items: e } };
  const x = [L('sl', { pct: 10 })]; cfg.exits = { mode: 'OR', conds: x, expr: { op: 'OR', items: x } };
  const S0 = Object.assign(SM.DEFAULT_SETTINGS(), { kr: { buyFee: 0, sellFee: 0, sellTax: 0 } });
  const run = (univ, o, end) => { const a = SM.paNew(Object.assign({ sid: 's', name: '시험', cfg, start: days[15], cash: 1e7, per: 2e6, slip: 0 }, o)); SM.paStep(a, univ, S0, { end: end || days[30] }); return a; };
  // 1:5 분할(25일째): 거래량 조건이 분할로 늘어난 거래량에 속지 않고, 보유 100주 → 500주, 손절 신호·가짜 손실 없음
  const U = new Map([['A', mk(20, 25, 5)]]), a = run(U), p = a.pos.A;
  assert.equal(p.lots.reduce((s, l) => s + l.qty, 0), 500); assert.ok(Math.abs(p.lots[0].price - 2000) < 1e-6); assert.ok(a.eq.every((q) => Math.abs(q[1] - 1e7) < 2)); assert.equal(a.fills.filter((f) => f.side === 'S').length, 0);
  assert.equal(a.fills.filter((f) => f.st === 'split').length, 1); assert.ok(/100주 → 500주/.test(a.fills.find((f) => f.st === 'split').note)); assert.equal(SM.paSummary(a, U).cancels, 0);
  { // 자금 배분(slots): 한 칸 = 평가금 ÷ 칸 수, 한 종목 한 칸, 칸 수까지만, 추천 화면(buildOrderSheet)과 같은 종목·수량
    const M = new Map(['A', 'B', 'C', 'D', 'E'].map((k) => [k, mk(20)])), z = run(M, { slots: 3, cash: 9e6 }, days[20]), al = SM.buildOrderSheet([...M.keys()].map((code) => ({ code, name: code, close: 10000, sname: 's', sid: 's', qtyShown: 1 })), { date: days[20], held: new Set(), alloc: { per: 3e6, cash: 9e6, free: 3 } });
    assert.equal(z.per, 3e6); assert.deepEqual(z.pend.map((o) => [o.code, o.qty]), al.buys.map((b) => [b.code, b.qty])); assert.equal(z.pend.length, 3); assert.equal(z.pend[0].qty, 300); assert.equal(z.skipped, 2);
    SM.paStep(z, M, S0, { end: days[30] }); assert.equal(Object.keys(z.pos).length, 3); assert.ok(z.cash >= 0); assert.equal(SM.paSummary(z, M).slots, 3);
    const it = [...M].map(([k, d]) => SM.paBtItem(z, k, d, k, S0)); assert.ok(Math.abs(SM.paBtSum(z, it, S0) - SM.paSummary(z, M).ret) < 1e-9); /* 같은 기간 백테스트도 같은 규칙 */
    const c2 = Object.assign({}, cfg, { maxLots: 5 }), M2 = new Map([['A', mk(20)]]); M2.get('A').v[22] = 2000000; const h = SM.paNew({ sid: 's', cfg: c2, start: days[15], cash: 9e6, slots: 3, slip: 0 }); SM.paStep(h, M2, S0, { end: days[30] }); assert.equal(h.pos.A.lots.length, 1);
    const dear = run(M, { slots: 50, cash: 4e5 }); assert.equal(dear.dear, 5); assert.equal(Object.keys(dear.pos).length, 0); /* 1주(1만 원)가 한 칸(8천 원)보다 비쌈 */
    assert.equal(SM.paNew({ cfg, start: days[0], per: 2e6 }).slots, 0); assert.equal(SM.paNormalize({ accts: [{ id: 'q', cfg, start: days[0] }] }).accts[0].slots, 0); /* 예전 계좌는 그대로 */
  }
  { // 섞은 계좌: 두 전략이 칸을 나눠 쓰고, 산 전략의 매도 규칙으로 팔고, 한 종목은 한 칸 · 추가 규칙만으로 새로 사기(기준 3)
    const never = [L('mkt', { idx: 'KOSPI', ma: 'sma', n: 10, dir: 'above' })], mk0 = SM.market; SM.market = { KOSPI: { d: days.slice(), c: days.map((_, i) => 200 - i) } };
    const shut = Object.assign({}, cfg, { entries: { mode: 'AND', conds: [e[0], never[0]], expr: { op: 'AND', items: [e[0], never[0]] } } }), M = new Map(['A', 'B', 'C', 'D'].map((k) => [k, mk(20)])), go = (o, end) => { const a = SM.paNew(Object.assign({ start: days[15], cash: 9e6, slots: 3, slip: 0 }, o)); SM.paStep(a, M, S0, { end: end || days[30] }); return a; };
    const mix = [{ sid: 's1', name: '하나', cfg: shut }, { sid: 's2', name: '둘', cfg }], a = go({ mix, name: '섞음' });
    assert.equal(a.sid, 'mix:s1+s2'); assert.equal(Object.keys(a.pos).length, 3); assert.ok(Object.values(a.pos).every((p) => p.sid === 's2')); assert.ok(a.fills.filter((f) => f.side === 'B').every((f) => f.sid === 's2')); assert.notEqual(a.ver, go({ mix: [mix[1], mix[0]] }).ver);
    const w = SM.paGate(a, days[30]); assert.deepEqual([w.ok, w.part, w.on, w.of], [true, true, 1, 2]); const its = [].concat(...[...M].map(([k, d]) => SM.paBtItems(a, k, d, k, S0))); assert.equal(its.length, 8); assert.ok(Math.abs(SM.paBtSum(a, its, S0) - SM.paSummary(a, M).ret) < 1e-9);
    assert.equal(SM.paNew({ mix, start: days[0] }).mix, undefined, '칸 없는 계좌는 섞지 않음'); assert.equal(SM.paNew({ mix: Array.from({ length: 7 }, () => mix[0]), slots: 5, start: days[0] }).mix.length, 5); const nz = SM.paNormalize(JSON.parse(JSON.stringify({ accts: [a] }))).accts[0]; assert.equal(nz.mix.length, 2);
    { /* 균형형: 시장 조건이 있는 전략은 두 지수 120일선 조건을 덧붙이고, 없는 전략은 칸 상한. 같은 기간 백테스트도 같은 결과 */
      const up = Object.assign({}, cfg, { entries: { mode: 'AND', conds: [e[0], L('mkt', { idx: 'KOSPI', ma: 'sma', n: 10, dir: 'above' })] } }), bm = [{ sid: 's2', name: '하락', cfg }, { sid: 's1', name: '상승', cfg: up }], q = go({ mix: bm, bal: 1, slots: 4 });
      assert.deepEqual(q.mix.map((m) => [m.sid, !!m.flt]), [['s1', true], ['s2', false]]); assert.deepEqual(SM.exprLeaves(SM.exprOf(q.mix[0].cfg.entries)).filter((c) => c.type === 'mkt').map((c) => c.idx + c.n), ['KOSPI10', 'KOSPI120', 'KOSDAQ120']); assert.equal(q.mix[0].src, SM.cfgVer(up)); assert.notEqual(q.mix[0].ver, q.mix[0].src); assert.equal(up.entries.conds.length, 2);
      assert.equal(q.bal.cap, 1); assert.equal(Object.keys(q.pos).length, 1); assert.ok(q.capped >= 3); assert.equal(Object.keys(go({ mix: bm, slots: 4 }).pos).length, 4); assert.deepEqual([10, 20, 30].map(SM.balCap), [3, 6, 9]);
      const qi = [].concat(...[...M].map(([k, d]) => SM.paBtItems(q, k, d, k, S0))); assert.ok(Math.abs(SM.paBtSum(q, qi, S0) - SM.paSummary(q, M).ret) < 1e-9); assert.deepEqual(SM.paNormalize(JSON.parse(JSON.stringify({ accts: [q] }))).accts[0].bal, { cap: 1 });
      assert.equal(SM.paNew({ mix: [bm[0], Object.assign({}, bm[0], { sid: 'z' })], bal: 1, slots: 20, start: days[0] }).bal, undefined); /* 상승장 전략이 없으면 균형형이 아님 */
      /* 실제 기본 조합: 상승장 3개만 조건이 붙고 60일선 이격은 상한 */
      const rl = SM.paNew({ mix: ['nw-dip', 'nw-brk', 'nw-lead', 'k-ma60'].map((k) => ({ sid: 'seed-' + k, name: k, cfg: SM.EXAMPLES.find((x) => x.id === k).mk() })), bal: 1, slots: 20, start: days[0] }); assert.deepEqual(rl.mix.map((m) => !!m.flt), [true, true, true, false]); assert.deepEqual([rl.bal.cap, [...SM.balSids(rl)][0]], [6, 'seed-k-ma60']); }
    /* 두 전략 다 신호 → 앞 전략 이름으로 한 칸만, 매도는 산 전략 규칙으로 */
    const both = go({ mix: [{ sid: 'x', name: 'x', cfg }, { sid: 'y', name: 'y', cfg }] }); assert.ok(Object.values(both.pos).every((p) => p.sid === 'x')); { const q = Object.keys(both.pos)[0]; both.mix[0].cfg.exits = { mode: 'OR', conds: [L('holdDays', { n: 1 })], expr: { op: 'OR', items: [L('holdDays', { n: 1 })] } }; const pl = SM.paPlan(both, M, days[30], S0, {}); assert.ok(pl.orders.some((o) => o.side === 'S' && o.code === q && o.sid === 'x')); both.pos[q].sid = 'y'; assert.ok(!SM.paPlan(both, M, days[30], S0, {}).orders.some((o) => o.side === 'S' && o.code === q)); }
    const rv = SM.rvPaper([Object.assign({}, a, { fills: [{ d: days[1], code: 'A', side: 'B', st: 'ok', qty: 1, px: 10, sid: 's2' }, { d: days[2], code: 'A', side: 'S', st: 'ok', qty: 1, px: 12, pnl: 2, sid: 's2' }] })]); assert.deepEqual([rv.trades[0].sid, rv.trades[0].strat], ['s2', '둘']);
    /* 추가 규칙: 기본 규칙은 시장 조건에 막혀도 추가 규칙으로 새로 삼. 예전(기준 2) 계좌는 산 적이 없으면 새 기준, 산 적이 있으면 그대로 */
    const ex = Object.assign({}, shut, { rules: [Object.assign({ qty: cfg.qty, maxLots: 1 }, cfg.entries)] }), n3 = go({ sid: 's', cfg: ex }), n2 = go({ sid: 's', cfg: ex, rule: 2 }); assert.equal(Object.keys(n3.pos).length, 3); assert.equal(n2.rule, 3); assert.deepEqual(n2.eq, n3.eq);
    { const d1 = SM.paNew({ sid: 's', cfg: ex, rule: 2, start: days[20], cash: 9e6, slots: 3, slip: 0 }); d1.last = days[20]; d1.eq = [[days[20], 9e6]]; assert.equal(SM.paStep(d1, M, S0, { end: days[20] }), 1); assert.deepEqual([d1.rule, d1.last, d1.eq.length, d1.pend.length], [3, days[20], 1, 3]); assert.equal(SM.paStep(d1, M, S0, { end: days[20] }), 0); } /* 첫날만 처리한 계좌는 첫날 주문도 다시 만듦 */
    const used = SM.paNew({ sid: 's', cfg: ex, rule: 2, start: days[15], cash: 9e6, slots: 3, slip: 0 }); used.fills.push({ d: days[15], st: 'cancel', side: 'B', code: 'A' }); SM.paStep(used, M, S0, { end: days[30] }); assert.equal(used.rule, 2); assert.equal(Object.keys(used.pos).length, 0); assert.equal(SM.paGate(used, days[30]).ok, false); assert.equal(SM.paGate(n3, days[30]).ok, true);
    const ib = [...M].map(([k, d]) => SM.paBtItem(n3, k, d, k, S0)); assert.ok(Math.abs(SM.paBtSum(n3, ib, S0) - SM.paSummary(n3, M).ret) < 1e-9); SM.market = mk0;
  }
  { // 거래 끊김: 5거래일 넘게 거래가 없으면 표시, 20거래일 넘으면 마지막 가격으로 정리하고 칸을 비움. 다시 거래되면 표시를 지움
    const dn = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10)), pr = (skip) => { const d = { d: [], o: [], h: [], l: [], c: [], v: [], hasVol: true }; dn.forEach((x, i) => { if (skip(i)) return; const c = i < 21 ? 10000 : 9500; d.d.push(x); d.o.push(c); d.h.push(c); d.l.push(c); d.c.push(c); d.v.push(i === 20 ? 2000000 : 900000); }); return d; };
    const M = () => new Map([['Z', pr(() => false)], ['A', pr((i) => i > 25)], ['B', pr((i) => i > 25 && i < 36)]]), mkA = () => SM.paNew({ sid: 's', cfg, start: dn[15], cash: 9e6, slots: 3, slip: 0 }), a = mkA(), u = M();
    SM.paStep(a, u, S0, { end: dn[30] }); assert.equal(Object.keys(a.pos).length, 3); assert.equal(a.pos.A.idle, undefined);
    SM.paStep(a, u, S0, { end: dn[31] }); assert.deepEqual([a.pos.A.idle, a.pos.B.idle, a.pos.Z.idle], [{ n: 6, d: dn[25] }, { n: 6, d: dn[25] }, undefined]); assert.deepEqual(SM.paSummary(a, u).pos.find((p) => p.code === 'A').idle, { n: 6, d: dn[25] });
    SM.paStep(a, u, S0, { end: dn[45] }); assert.ok(a.pos.A && a.pos.A.idle.n === 20); assert.equal(a.pos.B.idle, undefined); const eq0 = a.eq[a.eq.length - 1][1];
    SM.paStep(a, u, S0, { end: dn[46] }); assert.ok(!a.pos.A && a.pos.B); const f = a.fills[a.fills.length - 1]; assert.deepEqual([f.code, f.side, f.st, f.px, f.dead, f.d], ['A', 'S', 'ok', 9500, 1, dn[46]]); assert.ok(Math.abs(f.ret + 0) < 1e-9 || f.ret < 0); assert.equal(a.eq[a.eq.length - 1][1], eq0); /* 이미 마지막 가격으로 평가하고 있었으므로 평가금은 그대로 */
    assert.equal(SM.paSummary(a, u).dead, 1); assert.equal(SM.paCheck(a, {}).sm.dead, 1);
    const one = mkA(); for (let i = 15; i <= 46; i++) SM.paStep(one, u, S0, { end: dn[i] }); assert.deepEqual([one.cash, one.fills.length, one.eq], [a.cash, a.fills.length, a.eq]); /* 매일 처리해도, 몰아서 처리해도 같음 */
    const g = mkA(), u2 = M(); SM.paStep(g, u2, S0, { end: dn[25] }); u2.delete('A'); SM.paStep(g, u2, S0, { end: dn[55] }); assert.ok(g.pos.A && g.pos.A.idle.n === 30, '시세 자료가 아예 없으면 표시만'); assert.equal(SM.paSummary(g, u2).dead, 0);
  }
  { // 쉬는 이유(paWait): 시장 조건 대기 · 밀림(멈춤) · 빈 칸 없음 · 맞는 종목 없음
    const mk0 = SM.market, set = (f) => { SM.market = { KOSPI: { d: days.slice(), c: days.map((_, i) => f(i)) } }; }, m = L('mkt', { idx: 'KOSPI', ma: 'sma', n: 10, dir: 'above' }), its = [e[0], m], cm = Object.assign({}, cfg, { entries: { mode: 'AND', conds: its, expr: { op: 'AND', items: its } } });
    const M = new Map([['A', mk(20)], ['B', mk(20)], ['C', mk(20)], ['D', mk(20)]]), go = (c, end) => { const a = SM.paNew({ sid: 's', cfg: c, start: days[15], cash: 9e6, slots: 3, slip: 0 }); if (end) SM.paStep(a, M, S0, { end }); return a; }, w = (a, i) => SM.paWait(a, { end: days[i], cal: days });
    set((i) => 200 - i); const g = SM.marketGate(cm, days[30]); assert.equal(g.ok, false); assert.equal(g.shut[0].last, 170); assert.ok(Math.abs(g.shut[0].need - (174.5 / 170 - 1) * 100) < 1e-9); assert.equal(SM.marketGate(cfg, days[30]), null);
    let a = go(cm, days[30]); assert.equal(Object.keys(a.pos).length, 0); assert.equal(w(a, 30).k, 'mkt'); assert.deepEqual([w(a, 31).k, w(a, 31).bad, w(a, 32).bad], ['late', false, true]);
    assert.deepEqual([w(go(cm), 15).k, w(go(cm), 15).bad, w(go(cm), 16).bad, w(go(cm), 15).gate.ok], ['new', false, true, false]);
    set((i) => 100 + i); assert.equal(SM.marketGate(cm, days[30]).ok, true); assert.equal(w(go(cm, days[19]), 19).k, 'none'); a = go(cm, days[20]); assert.deepEqual([w(a, 20).k, w(a, 20).b], ['order', 3]); a = go(cm, days[30]); assert.equal(w(a, 30).k, 'full');
    const or = { op: 'OR', items: [e[0], m] }; set((i) => 200 - i); assert.equal(SM.marketGate(Object.assign({}, cfg, { entries: { expr: or, conds: or.items, mode: 'OR' } }), days[30]).ok, true); /* 다른 조건만으로 살 수 있으면 막힌 게 아님 */
    { const two = Object.assign({}, cm, { rules: [{ expr: { op: 'AND', items: [e[0]] }, conds: [e[0]], mode: 'AND', qty: 1 }] }), g2 = SM.marketGate(two, days[30]); assert.deepEqual([g2.ok, g2.part, g2.shut.length], [true, true, 1]); /* 시장 조건 없는 추가 규칙이 있으면 일부만 막힘 */
      const both = Object.assign({}, cm, { rules: [{ expr: { op: 'AND', items: [e[0], m] }, conds: [e[0], m], mode: 'AND', qty: 1 }] }); assert.equal(SM.marketGate(both, days[30]).ok, false); }
    SM.market = mk0;
  }
  // 하루씩 나눠 처리해도(분할을 모르는 자료로 먼저 처리한 뒤 이어서) 결과가 같음
  const cut = (d, n) => { const o = {}; for (const k in d) o[k] = Array.isArray(d[k]) ? d[k].slice(0, n) : d[k]; return o; }, b = SM.paNew({ sid: 's', name: '시험', cfg, start: days[15], cash: 1e7, per: 2e6, slip: 0 });
  for (let n = 17; n <= 31; n++) SM.paStep(b, new Map([['A', cut(U.get('A'), n)]]), S0, {});
  assert.deepEqual(b.eq, a.eq); assert.deepEqual(b.fills, a.fills);
  // 이전 기준(rule 1) 계좌도 분할 환산은 받음 · 주문한 다음 날이 분할일이면 주문 수량도 환산
  assert.equal(run(U, { rule: 1 }).pos.A.lots[0].qty, 500);
  const c = run(new Map([['A', mk(20, 21, 5)]])); assert.equal(c.fills.find((f) => f.st === 'ok').qty, 500);
  // 10:1 병합에서 남는 1주 미만은 현금으로: 평가금 그대로
  const rv = run(new Map([['A', mk(20, 25, 0.1)]]), { cash: 1e7, per: 250000 }); assert.equal(rv.pos.A.lots[0].qty, 2); assert.ok(Math.abs(rv.eq[rv.eq.length - 1][1] - 1e7) < 2, rv.eq[rv.eq.length - 1][1]);
  // 수집 자료가 나중에 통째로 수정주가로 바뀌어도 맞춤
  const h = run(new Map([['A', cut(U.get('A'), 25)]]), {}, days[24]), adj = SM.adjustSplits(U.get('A')).data, plain = {}; for (const k of ['d', 'o', 'h', 'l', 'c', 'v']) plain[k] = adj[k]; SM.paStep(h, new Map([['A', plain]]), S0, { end: days[30] });
  assert.equal(h.pos.A.lots[0].qty, 500); assert.ok(Math.abs(h.eq[h.eq.length - 1][1] - 1e7) < 2);
  // 돈이 모자랄 때: 12종목이 같은 날 신호, 자금 300만 → 3종목. 목록 순서를 뒤집어도 같은 종목, 예전 계좌는 목록 순서
  const codes = 'ABCDEFGHIJKL'.split(''), W = new Map(codes.map((k) => [k, mk(20)])), Wr = new Map([...W].reverse()), buys = (z) => z.fills.filter((f) => f.st === 'ok' && f.side === 'B').map((f) => f.code).sort().join('');
  const w1 = run(W, { cash: 3e6, per: 1e6 }), w2 = run(Wr, { cash: 3e6, per: 1e6 }); assert.equal(buys(w1).length, 3); assert.equal(buys(w1), buys(w2)); assert.equal(w1.skipped, 9); assert.equal(w1.fills.filter((f) => f.st === 'cancel').length, 0);
  assert.equal(buys(run(W, { cash: 3e6, per: 1e6, rule: 1 })), 'ABC'); assert.equal(buys(run(Wr, { cash: 3e6, per: 1e6, rule: 1 })), 'JKL');
  const old = SM.paNormalize({ accts: [{ id: 'o', cfg: {}, start: days[0] }, w1] }).accts; assert.equal(old[0].rule, 1); assert.equal(old[1].rule, 3);
  // 백테스트 비교도 같은 추첨 순서 → 같은 종목을 사 결과가 같음
  const items = [...Wr].map(([k, d]) => SM.paBtItem(w1, k, d, k, S0)).filter(Boolean); assert.equal(items.length, 12); assert.ok(Number.isFinite(SM.paBtSum(w1, items, S0)));
  { const mv = new Map([...Wr].map(([k, d], j) => [k, Object.assign({}, d, { c: d.c.map((q, i) => (i > 22 ? q * (1 + j / 100) : q)), h: d.h.map((q) => q * 1.2) })])), z = run(mv, { cash: 3e6, per: 1e6 }), it = [...mv].map(([k, d]) => SM.paBtItem(z, k, d, k, S0)), rt = SM.paSummary(z, mv).ret; assert.ok(rt > 0 && Math.abs(SM.paBtSum(z, it, S0) - rt) < 1e-6, rt); }
  assert.ok(Math.abs(SM.paBtSum(w1, items, S0) - SM.paSummary(w1, W).ret) < 1e-3);
  // 서버: wide 계좌는 넓은 자료로만 처리하고 비교도 저장. 자료가 덜 읽혔으면 처리하지 않음
  const N = require('../tools/notify.js'), st = SM.newState(), wa = SM.paNew({ id: 'w', sid: 's', name: '넓은', cfg, start: days[15], cash: 3e6, per: 1e6, slip: 0, wide: true }), one = new Map([['A', mk(20)]]);
  const r1 = N.runOnce(st, null, one, new Map(), { paper: [wa], wide: () => ({ univ: W, names: new Map() }), wideMin: 5 }); assert.equal(r1.paOut.length, 1); assert.equal(r1.paOut[0].un, 12); assert.ok(Number.isFinite(r1.paOut[0].bt.ret)); assert.ok(/넓은 \(넓은 종목\)/.test(r1.text));
  assert.equal(N.runOnce(st, null, one, new Map(), { paper: [wa], wide: () => ({ univ: W, names: new Map() }) }).paOut.length, 0); assert.equal(N.runOnce(st, null, one, new Map(), { paper: [wa] }).paOut.length, 0);
  // 텔레그램: 분할 뒤 앱에서 아직 조정 안 한 보유분에 가짜 손절 신호를 보내지 않음. 조정한 뒤에도 같음
  const s2 = SM.newState(), h2 = SM.newStock({ name: '분할주', code: 'A' }); h2.strats = [{ id: 's', name: '손절', cfg }]; h2.lots = [{ id: 'l', no: 1, date: days[10], qty: 10, price: 10000 }]; h2.sales = []; s2.stocks.push(h2); s2.strategies = [{ id: 's', name: '손절', cfg }];
  const nS = SM.normalizeState(s2); assert.equal(SM.myPlan(nS, U, { date: days[30] }).sells.length, 0); SM.splitAdjust(nS.stocks[0], 5, days[27]); assert.equal(SM.myPlan(nS, U, { date: days[30] }).sells.length, 0);
  nS.stocks[0].lots[0].price = 2500; const sl = SM.myPlan(nS, U, { date: days[30] }).sells; assert.equal(sl.length, 1); assert.equal(sl[0].qty, 50); assert.equal(sl[0].close, 2000);
});
t('수집 확정 시각: 18:00 전 수집분은 그날을 확정하지 않음(가상 계좌·텔레그램·주문 계획), 전체 수집만 인정', () => {
  const N = require('../tools/notify.js'), days = ['2026-12-14', '2026-12-15', '2026-12-16'], d = () => ({ d: days.slice(), o: [1, 1, 1], h: [1, 1, 1], l: [1, 1, 1], c: [100, 100, 100], v: [9, 9, 9], hasVol: true }), U = new Map([['A', d()], ['B', d()]]);
  assert.equal(SM.paSettled(U, ''), '2026-12-16'); assert.equal(SM.paSettled(U, '2026-12-16T09:00:00Z'), '2026-12-16'); assert.equal(SM.paSettled(U, '2026-12-16T07:26:57Z'), '2026-12-15'); assert.equal(SM.paSettled(U, '2026-12-15T10:05:00Z'), '2026-12-15'); assert.equal(SM.paSettled(U, '2026-12-01T10:00:00Z'), '');
  const st = SM.newState(), a = SM.paNew({ id: 'p', sid: 's', cfg: SM.blankCfg(), start: days[0] }), w = SM.paNew({ id: 'w', sid: 's', cfg: SM.blankCfg(), start: days[0], wide: true }), o = (at) => ({ paper: [a, w], wide: () => ({ univ: U, names: new Map() }), wideMin: 1, at });
  const r1 = N.runOnce(st, null, U, new Map(), o('2026-12-16T07:30:00Z')); assert.equal(r1.plan.date, days[1]); assert.deepEqual(r1.paOut.map((x) => x.last), [days[1], days[1]]);
  const r2 = N.runOnce(st, Object.assign({}, r1.doc, { sent: { date: days[1], ok: true } }), U, new Map(), Object.assign(o('2026-12-16T10:05:00Z'), { paper: r1.paOut })); assert.ok(r2.doSend); assert.deepEqual(r2.paOut.map((x) => [x.last, x.eq.length]), [[days[2], 3], [days[2], 3]]);
  const B = require('../tools/bot.js'), ctl = B.ctlOf({ strats: [{ sid: 's', cfg: SM.blankCfg() }] }); assert.equal(B.makePlan(B.newBot(), ctl, U, new Map(), 0, {}, '2026-12-16T07:30:00Z').date, days[1]);
  const none = N.runOnce(st, null, U, new Map(), o('2026-12-01T10:00:00Z')); assert.equal(none.doSend === true && !none.plan.date, false);
});
t('수급 확정: 그날 수급이 들어오기 전에는 확정하지 않음, 80% 기준, 다음 날 아침엔 그대로 확정, 지난 날짜를 다시 알리지 않음', () => {
  const N = require('../tools/notify.js'), B = require('../tools/bot.js'), days = ['2026-12-18', '2026-12-21', '2026-12-22'], mk = (last) => ({ d: days.slice(), o: [1, 1, 1], h: [1, 1, 1], l: [1, 1, 1], c: [100, 100, 100], v: [9, 9, 9], hasVol: true, frgn: [1, 1, last], inst: [1, 1, last], indiv: [1, 1, last] });
  const uni = (k) => new Map(Array.from({ length: 10 }, (_, i) => ['S' + i, mk(i < k ? 5 : null)])), E = '2026-12-22T10:06:15Z', L = '2026-12-22T12:06:00Z';
  assert.equal(SM.paSettled(uni(0), E), days[1]); assert.equal(SM.paSettled(uni(10), L), days[2]); assert.equal(SM.paSettled(uni(7), L), days[1]); assert.equal(SM.paSettled(uni(8), L), days[2]);
  assert.equal(SM.paSettled(uni(0), '2026-12-22T20:59:00Z'), days[1]); assert.equal(SM.paSettled(uni(0), '2026-12-22T23:05:00Z'), days[2]); // 다음 날 06:00 뒤
  assert.equal(SM.paSettled(uni(10), '2026-12-22T07:00:00Z'), days[1]); // 순매수 0도 값으로 봄
  const z = uni(10); for (const d of z.values()) d.frgn[2] = 0; assert.equal(SM.paSettled(z, L), days[2]);
  const st = SM.newState(), a = SM.paNew({ id: 'p', sid: 's', cfg: SM.blankCfg(), start: days[0] }), r1 = N.runOnce(st, { sent: { date: days[0], ok: true } }, uni(0), new Map(), { paper: [a], at: E });
  assert.equal(r1.plan.date, days[1]); assert.equal(r1.paOut[0].last, days[1]); const r2 = N.runOnce(st, { sent: { date: days[1], ok: true } }, uni(10), new Map(), { paper: r1.paOut, at: L }); assert.ok(r2.doSend); assert.equal(r2.paOut[0].last, days[2]);
  assert.equal(N.runOnce(st, { sent: { date: days[2], ok: true } }, uni(0), new Map(), { at: E }).doSend, false); assert.equal(N.runOnce(st, null, uni(0), new Map(), { paper: r2.paOut, at: E }).paOut.length, 0);
  const ctl = B.ctlOf({ strats: [{ sid: 's', cfg: SM.blankCfg() }] }); assert.equal(B.makePlan(B.newBot(), ctl, uni(0), new Map(), 0, {}, E).date, days[1]);
});
t('자료 현황(dataStatus)과 위험 전략 판별(riskyAvgDown)', () => {
  const mk = (days, last) => ({ d: days, c: days.map(() => 1), frgn: days.map((_, i) => (i === days.length - 1 ? last : 1)) }), D = ['2026-12-18', '2026-12-21', '2026-12-22'], u = (last, days) => new Map([['A', mk(days || D, last)], ['B', mk(days || D, last)]]), f = (a, b, c) => { const s = SM.dataStatus(a, b, c); return [s.state, s.px, s.flow]; };
  assert.deepEqual(f(u(null), D[2], '2026-12-22T10:06:00Z'), ['flow', D[2], D[1]]); assert.deepEqual(f(u(5), D[2], '2026-12-22T12:06:00Z'), ['ok', D[2], D[2]]);
  assert.deepEqual(f(u(5, D.slice(0, 2)), D[2], '2026-12-21T12:06:00Z'), ['old', D[1], D[1]]); assert.equal(f(u(5, D.slice(0, 2)), D[2], '2026-12-22T12:06:00Z')[0], 'ok'); // 그날 저녁에 수집했는데 시세가 없으면 휴장
  assert.equal(SM.dataStatus(new Map(), D[2], '').state, 'none'); assert.equal(SM.dataStatus(new Map([['A', { d: D, c: [1, 1, 1] }]]), D[2], '').state, 'ok');
  assert.deepEqual(SM.EXAMPLES.filter((e) => SM.riskyAvgDown(e.mk())).map((e) => e.id), ['mg-hi']);
  const c = SM.EXAMPLES.find((e) => e.id === 'mg-hi').mk(), sl = { type: 'avgPct', dir: 'down', pct: 10 }; c.exits.conds.push(sl); c.exits.expr.items.push(sl); assert.equal(SM.riskyAvgDown(c), false);
});
t('실전 전환 점검표(paCheck): 기간·횟수·기대값·승률·손익비 우위·MDD·백테스트 차이·코스피 대비, 기준 바꾸기', () => {
  const days = Array.from({ length: 70 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10));
  const a = SM.paNew({ sid: 's', name: '시험', cfg: SM.blankCfg(), start: days[0], cash: 1e7, per: 2e6, slip: 0 });
  a.last = days[69]; a.eq = days.map((d, i) => [d, 1e7 + i * 10000 - (i === 30 ? 500000 : 0)]);
  const f = (pnl) => ({ st: 'ok', side: 'S', pnl, d: days[5], code: 'X' });
  a.fills = [].concat(Array.from({ length: 24 }, () => f(100000)), Array.from({ length: 8 }, () => f(-100000)));
  const K = { d: days, c: days.map((_, i) => 100 + i * 0.05) };
  let g = SM.paCheck(a, { kospi: K });
  const ok = Object.fromEntries(g.items.map((x) => [x.k, x.ok]));
  assert.deepEqual(ok, { days: true, trades: true, exp: true, edge: true, mdd: true, bt: null, mkt: true }); assert.equal(g.n, 6); assert.equal(g.pass, false);
  /* 낙폭 기준: 기간에 맞춰 자동(직접 정하면 그 값), 15%를 넘으면 통과해도 주의 */
  assert.deepEqual([20, 60, 120, 250, 500, 900].map((n) => SM.ddRange(n, 20)), [8, 16, 20, 25, 28, 30]); assert.ok(SM.ddRange(60, 10) === 19 && SM.ddRange(60, 30) === 14 && SM.ddRange(60, 0) === 16 && SM.ddRange(5) === 8 && SM.ddRange(90, 15) > SM.ddRange(90, 20));
  assert.deepEqual([SM.goCrit({ mdd: 15, trades: 40 }).mdd, SM.goCrit({ mdd: 15, v: 2 }).mdd, SM.goCrit({ mdd: 20 }).mdd, SM.goCrit(SM.goCrit({ mdd: 15, v: 2 })).mdd], [0, 15, 20, 15]);
  { const L = Array.from({ length: 250 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10)), m = (dd, n, c) => { const q = SM.paNew({ sid: 's', cfg: {}, start: L[0], cash: 1e7, slots: 20 }); q.eq = L.slice(0, n).map((d, i) => [d, i === n - 2 ? 1e7 * (1 - dd) : 1e7]); q.last = L[n - 1]; return SM.paCheck(q, { crit: c }).items.find((x) => x.k === 'mdd'); };
    assert.equal(m(0.2, 60).ok, false); assert.equal(m(0.2, 250).ok, true); assert.ok(/주의: 15%/.test(m(0.2, 250).extra) && !m(0.1, 250).extra && /250거래일/.test(m(0.2, 250).goal)); assert.equal(m(0.3, 250).ok, false); assert.equal(m(0.2, 250, { mdd: 15, v: 2 }).ok, false); }
  a.bt = { ret: 0.2, last: a.last }; g = SM.paCheck(a, { kospi: K }); assert.equal(g.items.find((x) => x.k === 'bt').ok, false); // 가상 +6.9% vs 백테스트 +20% → 5%p 넘게 나쁨
  a.bt.ret = 0.09; g = SM.paCheck(a, { kospi: K }); assert.ok(g.pass, JSON.stringify(g.items));
  // 승률이 높아도 손익비가 나쁘면 우위·기대값 불통과(9번 조금 벌고 1번 크게 잃음)
  const b = Object.assign({}, a, { fills: [].concat(Array.from({ length: 27 }, () => f(10000)), Array.from({ length: 3 }, () => f(-120000))) });
  g = SM.paCheck(b, { kospi: K }); const ib = Object.fromEntries(g.items.map((x) => [x.k, x.ok])); assert.equal(ib.exp, false); assert.equal(ib.edge, false); assert.ok(/승률 90%/.test(g.items.find((x) => x.k === 'edge').val));
  // 짧고 적으면 기간·횟수 불통과, 기준을 바꾸면 반영
  const c = Object.assign({}, a, { eq: a.eq.slice(0, 20), fills: a.fills.slice(0, 5) });
  g = SM.paCheck(c, {}); assert.equal(g.items.find((x) => x.k === 'days').ok, false); assert.equal(g.items.find((x) => x.k === 'trades').ok, false); assert.equal(g.items.find((x) => x.k === 'mkt').ok, null);
  g = SM.paCheck(c, { crit: { days: 10, trades: 5 } }); assert.equal(g.items.find((x) => x.k === 'days').ok, true); assert.equal(g.items.find((x) => x.k === 'trades').ok, true);
  assert.deepEqual(SM.goCrit({ days: -1, mdd: 'x', trades: 40 }), Object.assign({}, SM.GO_DEF, { trades: 40 }));
  assert.equal(SM.paNormalize({ accts: [], crit: { days: 90 } }).crit.days, 90);
  // 오래된 체결을 지워도(agg 누적) 요약·점검표 성적은 그대로
  const full = SM.paSummary(b), cb = SM.paCheck(b, { kospi: K }), trim = JSON.parse(JSON.stringify(b)), cut = trim.fills.splice(0, 20);
  trim.agg = { nw: 0, nl: 0, ws: 0, ls: 0, b: 0, c: 0 }; for (const x of cut) { if (x.pnl > 0) { trim.agg.nw++; trim.agg.ws += x.pnl; } else { trim.agg.nl++; trim.agg.ls += x.pnl; } }
  const ts = SM.paSummary(trim), tc = SM.paCheck(trim, { kospi: K });
  assert.deepEqual([ts.sells, ts.wins, ts.realized, ts.winRate], [full.sells, full.wins, full.realized, full.winRate]);
  assert.deepEqual(tc.items.map((x) => [x.k, x.val, x.ok]), cb.items.map((x) => [x.k, x.val, x.ok]));
  assert.equal(SM.PA_MAX, 15); assert.equal(SM.paNormalize({ accts: Array.from({ length: 17 }, (_, i) => SM.paNew({ id: 'p' + i, sid: 's', cfg: {}, start: days[0] })) }).accts.length, 15);
  assert.equal(SM.paCheck(SM.paNew({ sid: 's', cfg: {}, start: days[0] }), {}).items.find((x) => x.k === 'exp').ok, null);
});
t('운일 가능성(luckOf): t 분포, 판단 불가, 같은 달 묶음, 필요한 횟수, 통과 수와 별개', () => {
  approx(SM.tTail(1.812, 10), 0.05, 2e-4); approx(SM.tTail(2.92, 2), 0.05, 2e-4); approx(SM.tTail(0, 7), 0.5, 1e-9); approx(SM.tTail(-1.812, 10), 0.95, 2e-4); approx(SM.tTail(1.66, 99), 0.05, 5e-4);
  const S = (ret, i, per) => ({ st: 'ok', side: 'S', ret, pnl: ret * 1e6, d: `2026-${String(1 + Math.floor(i / per)).padStart(2, '0')}-10` }), mk = (n, per, fn) => Array.from({ length: n }, (_, i) => S(fn(i), i, per));
  assert.deepEqual(SM.luckOf([]), { n: 0, g: 0, p: null, lv: 'na', more: null }); assert.equal(SM.luckOf(mk(9, 2, () => 0.1)).p, null); assert.equal(SM.luckOf(mk(30, 15, (i) => i % 3 / 10)).p, null, '두 달뿐이면 판단 안 함');
  const good = SM.luckOf(mk(40, 4, (i) => 0.05 + (i % 4 - 1.5) / 50)); assert.ok(good.p < 0.01 && good.lv === 'low' && good.more === null);
  const bad = SM.luckOf(mk(40, 4, (i) => -0.02 + (i % 4 - 1.5) / 50)); assert.ok(bad.p > 0.9 && bad.lv === 'high' && bad.more === null);
  /* 같은 매매라도 달마다 함께 오르내리면 가능성이 더 높게 나옴: 좋은 달 +12%, 나쁜 달 -6% */
  const same = SM.luckOf(mk(40, 5, (i) => (Math.floor(i / 5) % 2 ? -0.06 : 0.12) + (i % 5 - 2) / 500)), mix = SM.luckOf(mk(40, 5, (i) => (i % 2 ? -0.06 : 0.12) + (i % 5 - 2) / 500)); assert.ok(same.p > mix.p * 5 && same.p > 0.05 && mix.p < 0.05 && same.more > 0, JSON.stringify([same, mix]));
  assert.equal(SM.luckOf([{ st: 'cancel', side: 'S', ret: 1 }, { st: 'ok', side: 'B' }]).n, 0); assert.equal(SM.luckOf(mk(12, 3, () => 0.01)).lv, 'low');
  const a = SM.paNew({ sid: 's', cfg: {}, start: '2026-01-01' }), g = SM.paCheck(a, {}); assert.equal(g.total, 7); assert.equal(g.luck.lv, 'na');
});
t('포트폴리오 백테스트: 자금·동시 보유 종목 수·종목당 한도로 순번을 건너뜀, 손익·MDD 계산', () => {
  const d = Array.from({ length: 10 }, (_, i) => `2025-01-${String(i + 1).padStart(2, '0')}`);
  const mkData = (c) => ({ d, o: c, h: c, l: c, c, v: c.map(() => 1) });
  const A1 = mkData([100, 100, 100, 100, 120, 120, 120, 120, 120, 120]), B1 = mkData([50, 50, 50, 50, 50, 50, 55, 55, 55, 55]), C1 = mkData([10, 10, 10, 10, 10, 10, 10, 10, 10, 10]);
  const tr = (buyDate, price, qty, sellDate, sp) => { const gross = qty * price; return { buyDate, buyPrice: price, qty, sellDate, sellPrice: sp, pnl: qty * (sp - price) - 0 }; };
  const res = (trades, openLots) => ({ trades, openLots: openLots || [], cfg: { from: '' }, startIdx: 0, endIdx: 9, summary: { total: trades.reduce((a, x) => a + x.pnl, 0) } });
  const S0 = Object.assign(SM.DEFAULT_SETTINGS(), { kr: { buyFee: 0, sellFee: 0, sellTax: 0 } });
  const items = [{ code: 'A', name: 'A', data: A1, res: res([tr('2025-01-02', 100, 10, '2025-01-05', 120)]), market: 'KR' }, { code: 'B', name: 'B', data: B1, res: res([], [{ date: '2025-01-03', price: 50, qty: 10, fee: 0 }]), market: 'KR' }, { code: 'C', name: 'C', data: C1, res: res([tr('2025-01-04', 10, 50, '2025-01-08', 10)]), market: 'KR' }];
  let r = SM.portfolioReplay(items, { capital: 10000 }, S0);
  assert.equal(r.accepted, 3); assert.equal(Math.round(r.realized), 200); assert.equal(Math.round(r.unrealized), 50); assert.equal(Math.round(r.total), 250); assert.equal(r.maxHeld, 3);
  r = SM.portfolioReplay(items, { capital: 10000, maxStocks: 1 }, S0); assert.equal(r.accepted, 1); assert.equal(r.rejected.slots, 2); assert.equal(Math.round(r.total), 200);
  r = SM.portfolioReplay(items, { capital: 1600 }, S0); assert.equal(r.accepted, 2); assert.equal(r.rejected.cash, 1); // A 1000, B 500, C 500은 현금 100이라 건너뜀
  r = SM.portfolioReplay(items, { capital: 10000, perStock: 800 }, S0); assert.equal(r.rejected.per, 1);
  assert.ok(r.mdd <= 0); assert.ok(SM.portfolioReplay(items, { capital: 0 }, S0).error);
});
t('시장 국면 조건: 지수 없으면 오류, 있으면 종목 날짜에 맞춰 이평 위·아래·고점 대비 하락 판정', () => {
  const d = Array.from({ length: 10 }, (_, i) => `2025-01-${String(i + 1).padStart(2, '0')}`), c = d.map(() => 100), data = { d, o: c, h: c, l: c, c, v: c.map(() => 1), hasVol: true, hasHL: true };
  const cfg = (leaf) => Object.assign(SM.blankCfg(), { qty: 1, maxLots: 1, entries: { mode: 'AND', conds: [leaf] }, exits: { mode: 'OR', conds: [{ type: 'avgPct', dir: 'up', pct: 1000 }] } });
  SM.market = {}; assert.ok(/시장 지수/.test(SM.runBacktest(data, cfg({ type: 'mkt', idx: 'KOSPI', ma: 'sma', n: 3, dir: 'above' }), S).error));
  SM.market.KOSPI = { d: d.slice(), c: [10, 10, 10, 10, 9, 9, 9, 12, 12, 12] };
  let r = SM.runBacktest(data, cfg({ type: 'mkt', idx: 'KOSPI', ma: 'sma', n: 3, dir: 'above' }), S); assert.ok(!r.error); assert.equal(r.buys[0].i, 8); // 7번째 날 신호 → 다음 날 시가
  r = SM.runBacktest(data, cfg({ type: 'mkt', idx: 'KOSPI', ma: 'sma', n: 3, dir: 'below' }), S); assert.equal(r.buys[0].i, 5); // 4번째 날(10→9로 평균 아래) 신호
  r = SM.runBacktest(data, cfg({ type: 'mktDd', idx: 'KOSPI', n: 5, pct: 10 }), S); assert.equal(r.buys[0].i, 5); // 5일 고점 10 대비 9는 -10%
  SM.market = {};
});
t('체결 슬리피지: 매수가는 높게·매도가는 낮게 체결되어 같은 신호의 손익이 줄어듦', () => {
  const d = Array.from({ length: 6 }, (_, i) => `2025-01-0${i + 1}`), c = [100, 100, 100, 110, 110, 110], data = { d, o: c, h: c, l: c, c, v: [1, 5, 1, 1, 1, 1], hasVol: true, hasHL: true };
  const cfg = (slip) => Object.assign(SM.blankCfg(), { qty: 10, maxLots: 1, slip, entries: { mode: 'AND', conds: [{ type: 'vol', n: 5 }] }, exits: { mode: 'OR', conds: [{ type: 'avgPct', dir: 'up', pct: 5 }] } });
  const a = SM.runBacktest(data, cfg(0), S), b = SM.runBacktest(data, cfg(1), S);
  assert.equal(a.buys[0].price, 100); assert.ok(Math.abs(b.buys[0].price - 101) < 1e-9); assert.ok(Math.abs(b.trades[0].sellPrice - 108.9) < 1e-9);
  assert.ok(b.summary.total < a.summary.total);
});
t('목록 순서·그룹: 기본은 추가 순서, 이동·그룹 추가·이름·삭제, 다른 목록·없는 종목은 건너뜀, 새 종목은 맨 뒤, 정규화', () => {
  const st = SM.newState(), mkS = (n, w) => { const x = SM.newStock({ name: n, code: '', market: 'KR', watch: !!w }); st.stocks.push(x); return x; };
  const a = mkS('A'), b = mkS('B'), c = mkS('C'), w1 = mkS('W1', true);
  const names = (k) => SM.orderedList(st, k).map((e) => (e.sep ? '[' + e.name + ']' : e.st.name)).join(',');
  assert.equal(names('held'), 'A,B,C'); assert.equal(names('watch'), 'W1');
  assert.ok(SM.layoutMove(st, 'held', 2, 0)); assert.equal(names('held'), 'C,A,B'); assert.ok(!SM.layoutMove(st, 'held', 1, 1));
  const g = SM.layoutAddGroup(st, 'held', '자동차', 0); assert.equal(names('held'), '[자동차],C,A,B');
  SM.layoutAddGroup(st, 'held', '반도체', 3); assert.equal(names('held'), '[자동차],C,A,[반도체],B');
  assert.ok(SM.layoutRename(st, 'held', g.g, '자동차·부품')); assert.equal(names('held').split(',')[0], '[자동차·부품]');
  const d = mkS('D'); assert.equal(names('held'), '[자동차·부품],C,A,[반도체],B,D'); // 새 종목은 맨 뒤
  a.watch = true; assert.equal(names('held'), '[자동차·부품],C,[반도체],B,D'); assert.ok(/A/.test(names('watch'))); // 다른 목록으로 가면 그 목록의 뒤에 붙음
  assert.ok(SM.layoutRemoveGroup(st, 'held', g.g)); assert.equal(names('held'), 'C,[반도체],B,D');
  st.stocks = st.stocks.filter((x) => x !== c); assert.equal(names('held'), '[반도체],B,D'); // 지운 종목은 건너뜀
  const n = SM.normalizeState({ stocks: [], layout: { held: ['x', { g: 'g1', name: '가' }, 5, null, { nope: 1 }], watch: 'bad' } }); assert.deepEqual(n.layout, { held: ['x', { g: 'g1', name: '가' }], watch: [] });
  assert.deepEqual(SM.normalizeState({}).layout, { held: [], watch: [] });
});
t('그룹 이동: 그룹 칸을 옮기면 아래 종목이 함께 움직임, 그룹 한가운데는 못 놓고 가까운 경계로, 처음·끝에서는 이동 없음', () => {
  const st = SM.newState(), mk = (n) => { const x = SM.newStock({ name: n, code: '', market: 'KR' }); st.stocks.push(x); return x; };
  const [a, b, c, d, e] = ['A', 'B', 'C', 'D', 'E'].map(mk);
  const g1 = SM.layoutAddGroup(st, 'held', '자동차', 1), g2 = SM.layoutAddGroup(st, 'held', '전지', 4); // A [자동차] B C [전지] D E
  const nm = () => SM.orderedList(st, 'held').map((x) => (x.sep ? '[' + x.name + ']' : x.st.name)).join(',');
  assert.equal(nm(), 'A,[자동차],B,C,[전지],D,E');
  assert.ok(SM.layoutMoveGroupStep(st, 'held', 1, 1)); assert.equal(nm(), 'A,[전지],D,E,[자동차],B,C'); // 자동차 덩어리가 전지 덩어리 아래로
  assert.ok(!SM.layoutMoveGroupStep(st, 'held', 4, 1)); // 맨 아래 덩어리는 더 못 내려감
  assert.ok(SM.layoutMoveGroupStep(st, 'held', 4, -1)); assert.equal(nm(), 'A,[자동차],B,C,[전지],D,E');
  assert.ok(SM.layoutMoveGroupStep(st, 'held', 1, -1)); assert.equal(nm(), '[자동차],B,C,A,[전지],D,E'); // 맨 위로 가면 그 아래에 있던 종목(A)도 그 그룹 소속이 됨(그룹 칸 아래 = 그 그룹)
  assert.ok(SM.layoutMoveBlock(st, 'held', 0, 7)); assert.equal(nm(), '[전지],D,E,[자동차],B,C,A'); // 끝까지 끌면 맨 아래
  assert.ok(SM.layoutMoveBlock(st, 'held', 3, 1)); assert.equal(nm(), '[자동차],B,C,A,[전지],D,E'); // 다른 그룹 한가운데(1)로 끌면 가까운 경계(맨 위)로
  assert.ok(!SM.layoutMoveBlock(st, 'held', 0, 5)); // 가까운 경계가 제자리면 변화 없음
  assert.deepEqual(SM.layoutGroupSpan(st, 'held', 4), { start: 4, end: 7, total: 7 });
  assert.equal(SM.layoutGroupSpan(st, 'held', 1), null); // 종목 줄은 덩어리가 아님
});
t('실제 vs 시뮬레이션 비교: 거래일 허용 범위 안에서 짝짓기(일치·실제만·시뮬만), 체결가 차이·일치율', () => {
  const d = Array.from({ length: 10 }, (_, i) => `2025-01-${String(i + 1).padStart(2, '0')}`), c = [100, 100, 100, 100, 100, 100, 100, 100, 100, 100], v = [1, 5, 1, 1, 5, 1, 1, 1, 1, 1], data = { d, o: c, h: c, l: c, c, v, hasVol: true, hasHL: true };
  const cfg = Object.assign(SM.blankCfg(), { qty: 10, entries: { mode: 'AND', conds: [{ type: 'vol', n: 5 }] }, exits: { mode: 'OR', conds: [{ type: 'avgPct', dir: 'up', pct: 500 }] } });
  const lots = [{ id: 'a', date: '2025-01-03', price: 101, qty: 10, kind: 'real', ret: 0.02, pnl: 20 }, { id: 'b', date: '2025-01-09', price: 100, qty: 5, kind: 'paper', ret: -0.01, pnl: -5 }];
  const r = SM.compareToSim(data, cfg, lots, S, { tol: 1 });
  assert.ok(!r.error, r.error); assert.equal(r.matched.length, 1); assert.equal(r.matched[0].lot.id, 'a'); assert.equal(r.matched[0].dd, 0); assert.ok(Math.abs(r.matched[0].pxDiff - 0.01) < 1e-9);
  assert.deepEqual(r.actualOnly.map((l) => l.id), ['b']); assert.equal(r.simOnly.length, 1); assert.equal(r.simOnly[0].date, '2025-01-06'); assert.equal(r.matchRate, 0.5); assert.equal(r.actualN, 2);
  assert.ok(SM.compareToSim(data, cfg, [], S).error);
  const r3 = SM.compareToSim(data, cfg, lots, S, { tol: 3 }); assert.equal(r3.matched.length, 2); // 허용 범위를 넓히면 둘 다 짝지어짐
});
t('실제 매수 가능 판정: 신호가 나도 보유 순번·한도(최대 횟수·투입금·간격)에 막히면 이유와 함께 불가', () => {
  const d = Array.from({ length: 10 }, (_, i) => `2025-01-${String(i + 1).padStart(2, '0')}`), c = d.map(() => 100), v = [1, 5, 1, 1, 5, 1, 1, 1, 1, 5], data = { d, o: c, h: c, l: c, c, v, hasVol: true, hasHL: true };
  const cfg = (extra) => Object.assign(SM.blankCfg(), { qty: 10, entries: { mode: 'AND', conds: [{ type: 'vol', n: 5 }] }, exits: { mode: 'OR', conds: [{ type: 'avgPct', dir: 'up', pct: 500 }] } }, extra);
  // 신호일 1,4,9(인덱스). 9일째(마지막) 시점
  let r = SM.entryStatusAt(data, cfg({ maxLots: 0 }), 9, S); assert.ok(r); assert.equal(r.held, 2); assert.equal(r.rules.length, 1); assert.deepEqual(r.rules[0].why, []); // 제한 없으면 가능(이미 2순번 보유 = 추가 매수)
  r = SM.entryStatusAt(data, cfg({ maxLots: 2 }), 9, S); assert.deepEqual(r.rules[0].why, ['최대 매수 횟수']);
  r = SM.entryStatusAt(data, cfg({ maxInvest: 2500 }), 9, S); assert.deepEqual(r.rules[0].why, ['최대 투입금']); // 이미 2000 투입, 1000 더하면 3000 > 2500
  r = SM.entryStatusAt(data, cfg({ minGap: 8 }), 9, S); assert.deepEqual(r.rules[0].why, ['매수 간격']); // 첫 매수(2일) 뒤 7일밖에 안 지나 간격 8일에 막힘
  assert.equal(SM.entryStatusAt(data, cfg({}), 8, S).rules.length, 0); // 8일째는 신호 없음
  r = SM.entryStatusAt(data, cfg({ maxLots: 0 }), 4, S); assert.equal(r.held, 1); // 과거 날짜 기준
});
t('호가 단위 반올림: 가격대별 단위, 내림(매수 상한)·올림(매도 하한)·가까운 쪽, 설정 정규화', () => {
  assert.deepEqual([1500, 3000, 15000, 30000, 120000, 300000, 700000].map(SM.krTick), [1, 5, 10, 50, 100, 500, 1000]);
  assert.equal(SM.roundTick(100999, 'down'), 100900); assert.equal(SM.roundTick(100001, 'up'), 100100); assert.equal(SM.roundTick(100050, 'near'), 100100); assert.equal(SM.roundTick(100000, 'down'), 100000); assert.equal(SM.roundTick(100000, 'up'), 100000);
  assert.equal(SM.roundTick(1234.5, 'down'), 1234); assert.equal(SM.roundTick(5003, 'up'), 5010);
  const n = SM.normalizeState({ settings: { todoLimit: 50, todoGap: -3 } }).settings; assert.equal(n.todoLimit, 10); assert.equal(n.todoGap, 3);
  assert.equal(SM.normalizeState({}).settings.todoLimit, 1); assert.equal(SM.normalizeState({}).settings.todoGap, 3);
});
t('신호 다음 날 과거 통계: 신호일마다 갭·다음 날 시가→종가·5일 뒤 수익, 요약(평균·분위·상승 비율)과 갭 구간별 분리', () => {
  const d = Array.from({ length: 12 }, (_, i) => `2025-01-${String(i + 1).padStart(2, '0')}`);
  const o = [100, 100, 103, 100, 100, 99, 100, 100, 100, 100, 100, 100], c = [100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 110, 100], v = [1, 5, 1, 1, 5, 1, 1, 1, 1, 1, 1, 1];
  const data = { d, o, h: o, l: o, c, v, hasVol: true, hasHL: true };
  const cfg = Object.assign(SM.blankCfg(), { entries: { mode: 'AND', conds: [{ type: 'vol', n: 5 }] }, exits: { mode: 'OR', conds: [{ type: 'avgPct', dir: 'up', pct: 50 }] } });
  const ev = SM.forwardEvents(data, cfg); assert.equal(ev.length, 2); assert.deepEqual(ev.map((e) => e.i), [1, 4]);
  assert.ok(Math.abs(ev[0].gap - 0.03) < 1e-9); assert.ok(Math.abs(ev[0].r1 - (100 / 103 - 1)) < 1e-9); assert.ok(Math.abs(ev[1].gap - (-0.01)) < 1e-9);
  assert.ok(Math.abs(ev[0].r5 - (c[6] / 103 - 1)) < 1e-9); // 1일 신호: 시가(2일)→5거래일 뒤(6일) 종가
  const sm = SM.summarizeForward(ev); assert.equal(sm.n, 2); assert.equal(sm.buckets.up.n, 1); assert.equal(sm.buckets.flat.n, 1); assert.equal(sm.buckets.down.n, 0);
  assert.ok(sm.r1.p10 != null && sm.r1.up >= 0 && sm.r1.up <= 1); assert.equal(SM.summarizeForward([]).n, 0);
  const trig = Object.assign({}, cfg, { entries: { mode: 'AND', conds: [{ type: 'volBreak', k: 0.5 }] } }); assert.deepEqual(SM.forwardEvents(data, trig), []); // 장중 돌파 규칙은 제외
});
t('수집 지연 판정: 평일 21:00 수집이 22:30까지 안 됐으면 지연, 휴일은 실행 시각만 갱신되면 정상, 주말·마감 전은 기대하지 않음, 지금 수집 이슈 주소', () => {
  const kst = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - 9 * 3600000; // KST 시각 → 실제 시각(ms)
  const iso = (ms) => new Date(ms).toISOString();
  // 2026-11-26(목) 밤 9시에 수집됨 → 2026-11-27(금) 낮에는 정상, 금요일 밤 22:30 이후에도 금요일 수집이 없으면 지연
  assert.equal(SM.data.collectLate(iso(kst(2026, 11, 26, 21, 5)), kst(2026, 11, 27, 12, 0)).late, false);
  assert.equal(SM.data.collectLate(iso(kst(2026, 11, 26, 21, 5)), kst(2026, 11, 27, 22, 0)).late, false); // 마감(22:30) 전
  const l = SM.data.collectLate(iso(kst(2026, 11, 26, 21, 5)), kst(2026, 11, 27, 23, 0)); assert.equal(l.late, true); assert.ok(l.hours >= 25);
  assert.equal(SM.data.collectLate(iso(kst(2026, 11, 27, 21, 10)), kst(2026, 11, 27, 23, 0)).late, false); // 제때 수집됨
  assert.equal(SM.data.collectLate(iso(kst(2026, 11, 27, 21, 10)), kst(2026, 11, 28, 15, 0)).late, false); // 토요일: 기대 없음(금요일 수집이면 정상)
  assert.equal(SM.data.collectLate(iso(kst(2026, 11, 27, 21, 10)), kst(2026, 11, 30, 12, 0)).late, false); // 월요일 낮: 금요일 수집이면 정상
  assert.equal(SM.data.collectLate(iso(kst(2026, 11, 27, 21, 10)), kst(2026, 11, 30, 23, 0)).late, true); // 월요일 저녁 수집이 없으면 지연
  assert.equal(SM.data.collectLate('x', Date.now()).late, false);
  SM.data.repo = () => ({ base: 'https://github.com/o/r', editWatch: 'x' }); // 저장소 주소 지정
  const u = SM.data.issueUrl('{"stocks":[]}', { now: true }), u2 = SM.data.issueUrl('{"stocks":[]}');
  assert.ok(u.length < 1500, String(u.length)); assert.ok(decodeURIComponent(u).includes('<!-- stock-manager:collect-now -->')); assert.ok(!decodeURIComponent(u).includes('```json')); // 목록 없이 짧게
  assert.ok(/title=.*%EC%A7%80%EA%B8%88/.test(u)); assert.ok(decodeURIComponent(u.split('title=')[1].split('&')[0]).startsWith('수집 대상 반영')); assert.equal(decodeURIComponent(u2.split('title=')[1].split('&')[0]), '수집 대상 반영');
});
t('실시간 현재가: 주소 정리(https만), 응답 한 건 반영·더 최신 값 유지·표시 문구', () => {
  assert.equal(SM.cleanQuoteUrl(' https://q.example.workers.dev/ '), 'https://q.example.workers.dev'); assert.equal(SM.cleanQuoteUrl('http://q.example.dev'), ''); assert.equal(SM.cleanQuoteUrl('https://u:p@q.example.dev'), ''); assert.equal(SM.cleanQuoteUrl('abc'), ''); assert.equal(SM.cleanQuoteUrl(''), '');
  assert.equal(SM.normalizeState({ settings: { quoteUrl: 'https://a.b/c/' } }).settings.quoteUrl, 'https://a.b/c'); assert.equal(SM.normalizeState({ settings: { quoteUrl: 'ftp://x' } }).settings.quoteUrl, ''); assert.equal(SM.normalizeState({}).settings.quoteUrl, '');
  const st = SM.newStock({ name: 'A', code: '005930', market: 'KR' });
  assert.ok(SM.applyLivePrice(st, { price: 191100, time: '2026-11-30T14:32:10+09:00' })); assert.equal(st.price, 191100); assert.equal(st.priceAt, '2026-11-30'); assert.equal(st.priceSrc, 'live'); assert.equal(st.priceTime, '14:32');
  assert.ok(!SM.applyLivePrice(st, { price: 191100, time: '2026-11-30T14:32:50+09:00' })); // 같은 분은 변화 없음
  assert.ok(SM.applyLivePrice(st, { price: 190500, time: '2026-11-30T14:35:00+09:00' })); assert.equal(st.price, 190500);
  assert.match(SM.priceNote(st, '2026-11-30').text, /실시간 11-30 14:35/);
  assert.ok(!SM.applyLivePrice(st, { price: 100, time: '2026-11-27T15:30:00+09:00' })); // 더 오래된 시세는 무시
  assert.ok(!SM.applyLivePrice(st, { price: 0, time: '2026-11-30T14:35:00+09:00' })); assert.ok(!SM.applyLivePrice(st, null));
  assert.ok(SM.applyAutoPrice(st, 191100, '2026-11-30')); assert.equal(st.priceSrc, 'auto'); // 같은 날 공식 종가가 오면 실시간 값을 대체
  SM.setPrice(st, 123); assert.equal(st.priceSrc, 'manual'); assert.equal(st.priceTime, '');
});
t('오늘 종가가 저장소에 있어야 하는 날짜: 평일 22:30 이후면 그날, 이전·주말은 직전 평일', () => {
  const kst = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - 9 * 3600000;
  assert.equal(SM.data.expectedClose(kst(2026, 11, 30, 23, 0)), '2026-11-30'); // 월 저녁
  assert.equal(SM.data.expectedClose(kst(2026, 11, 30, 22, 0)), '2026-11-27'); // 월 22:30 전 → 직전 금
  assert.equal(SM.data.expectedClose(kst(2026, 11, 30, 9, 0)), '2026-11-27');
  assert.equal(SM.data.expectedClose(kst(2026, 11, 28, 15, 0)), '2026-11-27'); // 토
  assert.equal(SM.data.expectedClose(kst(2026, 11, 29, 23, 0)), '2026-11-27'); // 일
});
t('종목에 전략 기록: 새 종목은 strats 빈 배열, 매수에 strat 저장, addStrat는 같은 전략이면 갱신·사이클 누적', () => {
  const st = SM.newStock({ name: 'A', code: '005930', market: 'KR' }); assert.deepEqual(st.strats, []);
  const lot = SM.addLot(st, { date: '2025-03-03', qty: 3, price: 100, strat: { id: 's1', name: '전략A', cycle: '2-1' } }, S); assert.deepEqual(lot.strat, { id: 's1', name: '전략A', cycle: '2-1' });
  assert.equal(SM.addLot(st, { date: '2025-03-04', qty: 1, price: 100 }, S).strat, undefined);
  SM.addStrat(st, { id: 's1', name: '전략A', entries: 'E', exits: 'X', cfg: { a: 1 }, cycle: '2' }); SM.addStrat(st, { id: 's1', name: '전략A(이름변경)', entries: 'E2', exits: 'X2', cfg: { a: 2 }, cycle: '3' });
  assert.equal(st.strats.length, 1); assert.deepEqual(st.strats[0].cycles, ['2', '3']); assert.equal(st.strats[0].name, '전략A(이름변경)'); assert.equal(st.strats[0].exits, 'X2');
  SM.addStrat(st, { id: '', name: '직접 만든', entries: '', exits: '' }); assert.equal(st.strats.length, 2); assert.throws(() => SM.addStrat(st, { name: '  ' }));
  const n = SM.normalizeState({ stocks: [{ name: 'B', code: '000660', market: 'KR' }, { name: 'C', code: '035420', market: 'KR', strats: 'x' }] }).stocks; assert.deepEqual(n.map((x) => x.strats), [[], []]);
});
t('재생: cutRaw는 모든 배열을 같은 길이로 자름', () => {
  const raw = { d: ['2025-01-01', '2025-01-02', '2025-01-03'], o: [1, 2, 3], h: [1, 2, 3], l: [1, 2, 3], c: [1, 2, 3], v: [1, 1, 1], frgn: [5, null, 7], hasVol: true, flowUnit: 'shares' };
  const a = SM.cutRaw(raw, '2025-01-02'); assert.deepEqual(a.d, ['2025-01-01', '2025-01-02']); assert.deepEqual(a.frgn, [5, null]); assert.equal(a.hasVol, true); assert.equal(a.flowUnit, 'shares');
  assert.equal(SM.cutRaw(raw, '2025-01-10').d.length, 3); assert.equal(SM.cutRaw(raw, '2024-12-31').d.length, 0); assert.equal(raw.d.length, 3); // 원본은 그대로
  assert.equal(SM.cutRaw(raw, '2025-01-02').c.length, 2);
});
t('배수 분할매수(물타기) 사이클: 10주→20주→40주, 평단 +5% 전량 매도 후 재시작', () => {
  const cl = [100, 100, 89, 79, 85, 90, 90, 90], d = { d: [], o: cl.slice(), h: cl.slice(), l: cl.slice(), c: cl.slice(), v: cl.map(() => 1000), hasVol: true, hasHL: true };
  const dt = new Date('2024-01-01'); cl.forEach(() => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); });
  const cfg = mk([{ type: 'dropLast', pct: 10, basis: 'last', first: 'yes' }], [{ type: 'avgPct', dir: 'up', pct: 5 }], { fill: 'close', qty: 10, growth: 2 });
  const r = SM.runBacktest(d, cfg, S);
  assert.deepEqual(r.buys.slice(0, 3).map((b) => [b.price, b.qty]), [[100, 10], [89, 20], [79, 40]]); // 10 → 20 → 40
  assert.equal(r.cycles.length, 1); const c = r.cycles[0];
  assert.equal(c.lots, 3); assert.equal(c.maxLots, 3); assert.equal(c.qty, 70); assert.equal(c.startDate, d.d[0]); assert.equal(c.endDate, d.d[5]); assert.equal(c.days, 5); // 평단 84.86 → 목표 89.1 → 종가 90에서 청산
  assert(Math.abs(c.peakInv - 5940) < 60, 'peakInv ' + c.peakInv); assert(c.realized > 0 && c.ret > 0); assert(c.worst < 0, '중간에는 평가손실'); assert.equal(c.lowPrice, 79); assert.equal(c.firstPrice, 100);
  assert(r.openCycle && r.openCycle.open && r.openCycle.lots === 1 && r.openCycle.startDate === d.d[6]); // 청산 다음 날 다시 시작
  assert.equal(r.cycleStats.count, 1); assert.equal(r.cycleStats.maxLots, 3); assert.equal(r.cycleStats.avgDays, 5); assert.equal(r.cycleStats.wins, 1); assert(r.cycleStats.worst < 0);
  // 사이클 번호·순서·매수별 평단(차트 표시와 펼침 표의 재료)
  assert.deepEqual(r.buys.map((b) => [b.cyc, b.seq]), [[1, 1], [1, 2], [1, 3], [2, 1]]); assert.deepEqual(r.buys.map((b) => SM.cycleLabel(b.cyc, b.seq)), ['1', '1-2', '1-3', '2']);
  assert.deepEqual(c.buys.map((b) => [b.seq, b.price, b.qty, b.cumQty]), [[1, 100, 10, 10], [2, 89, 20, 30], [3, 79, 40, 70]]);
  assert(Math.abs(c.buys[1].avg - (1000 + 1780) / 30) < 1e-9 && Math.abs(c.buys[2].avg - 5940 / 70) < 1e-9); assert.equal(c.buys[2].close, 79); assert.equal(c.no, 1); assert.equal(r.openCycle.no, 2); assert.equal(c.sellQty, 70);
  { // 매도: 이동평균 5일선이 15일선 아래로 데드크로스 → 보유 순번 전량 매도(손실일 수도 있음)
    const px = []; for (let i = 0; i < 40; i++) px.push(100 + 10 * Math.sin(i / 4) - i * 0.3); // 오르내리는 하락 추세
    const dd = { d: [], o: px.slice(), h: px.slice(), l: px.slice(), c: px.slice(), v: px.map(() => 1000), hasVol: true, hasHL: true }, d0 = new Date('2024-01-01'); px.forEach(() => { dd.d.push(d0.toISOString().slice(0, 10)); d0.setDate(d0.getDate() + 1); });
    const cc = mk([{ type: 'dropLast', pct: 3, basis: 'last', first: 'yes' }], [{ type: 'maCross', ma: 'sma', s: 5, l: 15, dir: 'down' }], { fill: 'close', qty: 10, growth: 2 });
    const rr = SM.runBacktest(dd, cc, S); assert(rr.cycles.length >= 1, '데드크로스로 청산된 사이클 있음'); assert(rr.trades.every((t) => t.reason === '신호 청산' || t.reason == null || typeof t.reason === 'string'));
    const sma5 = SM.sma(px, 5), sma15 = SM.sma(px, 15), crossIdx = []; for (let i = 15; i < px.length; i++) if (sma5[i - 1] >= sma15[i - 1] && sma5[i] < sma15[i]) crossIdx.push(i);
    assert(rr.cycles.every((x) => crossIdx.includes(x.endIdx)), '모든 사이클 종료일은 데드크로스 날짜'); assert(rr.cycles[0].buys.length >= 1);
  }
  // 사이클 통계(평균·최대·분포)와 재생용 도우미
  assert.equal(r.cycleStats.avgLots, 3); assert.equal(r.cycleStats.maxLotsDone, 3); assert.equal(r.cycleStats.maxQty, 70); assert.equal(r.cycleStats.avgQty, 70); assert.deepEqual(r.cycleStats.dist, { 3: 1 }); assert(Math.abs(r.cycleStats.maxInvestDone - c.peakInv) < 1e-9);
  assert.deepEqual(c.buys.map((b) => b.lot), [1, 2, 3]);
  { const a = SM.cyclesAsOf(r.cycles.concat([r.openCycle]), d.d[3]); // 4번째 날(79에서 3번째 매수) 시점: 1사이클은 아직 진행 중
    assert.equal(a.length, 1); assert.equal(a[0].open, true); assert.equal(a[0].buys.length, 3); assert.equal(a[0].endDate, d.d[3]); const a2 = SM.cyclesAsOf(r.cycles, d.d[2]); assert.equal(a2[0].buys.length, 2); // 3번째 매수는 d[3] 종가에 체결되므로 d[2] 시점에는 없음
    const b = SM.cyclesAsOf(r.cycles.concat([r.openCycle]), d.d[7]); assert.equal(b.length, 2); assert.equal(b[0].open, undefined); assert.equal(b[1].open, true); }
  { const st = SM.replayState(r, d, d.d[3]); assert.equal(st.buyCount, 3); assert.equal(st.qty, 70); assert(Math.abs(st.avg - 5940 / 70) < 1e-9); assert.equal(st.cyc, 1); assert.equal(st.close, 79); assert(st.unrealized < 0); assert.equal(st.realized, 0); assert.deepEqual(st.today.map((x) => x.label), ['1-3']);
    const sd = SM.replayState(r, d, d.d[5]); assert.equal(sd.qty, 0); assert(sd.realized > 0); assert.equal(sd.buyCount, 0); assert.equal(sd.cyclesDone, 1); assert.equal(sd.today[0].t, 'sell'); assert.equal(SM.replayState(r, d, '2000-01-01'), null); }
  const lim = SM.runBacktest(d, Object.assign({}, cfg, { maxLots: 2 }), S); assert.equal(lim.cycleStats.maxLots, 2); // 최대 순번 제한
});
t('분할매수 조건/최대투입금/수량증가', () => {
  const n = 120, d = { d: [], o: [], h: [], l: [], c: [], v: [], hasVol: true, hasHL: true };
  const dt = new Date('2024-01-01'); let p = 10000;
  for (let i = 0; i < n; i++) { const o = p; p *= 0.985; dt.setDate(dt.getDate() + 1); d.d.push(dt.toISOString().slice(0, 10)); d.o.push(o); d.c.push(p); d.h.push(o); d.l.push(p); d.v.push(1000); }
  const base = mk([{ type: 'dropLast', pct: 3, basis: 'last', first: 'yes' }], []);
  const r1 = SM.runBacktest(d, base, S), r2 = SM.runBacktest(d, Object.assign({}, base, { maxInvest: 500000 }), S), r3 = SM.runBacktest(d, Object.assign({}, base, { growth: 1.5 }), S);
  assert(r1.summary.buyCount > 3);
  assert(r2.summary.peakInvested <= 500000 + 1e-6, 'peak ' + r2.summary.peakInvested);
  assert(r2.summary.skipped > 0);
  assert(r3.buys[2].qty > r3.buys[0].qty);
  // 매수 간격이 항상 직전 매수가 대비 3% 이상 하락인지
  for (let i = 1; i < r1.buys.length; i++) assert(r1.buys[i].price <= r1.buys[i - 1].price * 0.97 + 1e-9);
});
t('기간 분할 검증', () => {
  const data = synth(400);
  const v = SM.runSplitValidation(data, mk([{ type: 'maCross', ma: 'sma', s: 5, l: 20, dir: 'up' }], [{ type: 'maCross', ma: 'sma', s: 5, l: 20, dir: 'down' }]), S, data.d[250]);
  assert(!v.a.error && !v.b.error);
  assert(v.a.endIdx < v.b.startIdx);
});
t('수급 표 불러오기(열 추정/병합)', () => {
  const data = { d: ['2025-01-02', '2025-01-03', '2025-01-06'], o: [1, 1, 1], h: [1, 1, 1], l: [1, 1, 1], c: [1, 1, 1], v: [1, 1, 1] };
  const tb = SM.parseTable('날짜\t종가\t기관\t외국인\t외국인보유율\n2025.01.06\t10\t-1,200\t+3,400\t50.1%\n2025.01.03\t10\t(500)\t▼700\t50.0%\n2025.01.02\t10\t0\t10\t49.9%\n2024.12.30\t10\t1\t1\t1');
  const cols = SM.guessFlowCols(tb.header);
  assert.deepEqual([cols.date, cols.inst, cols.frgn, cols.indiv], [0, 2, 3, -1]);
  const m = SM.mergeFlow(data, tb, cols);
  assert.equal(m.matched, 3); assert.equal(m.unmatched, 1);
  assert.deepEqual(m.arrs.frgn, [10, -700, 3400]); assert.deepEqual(m.arrs.inst, [0, -500, -1200]);
});
t('백테스트: 손으로 만든 예 (체결가=다음날 시가, TP)', () => {
  const data = { d: ['2025-01-01','2025-01-02','2025-01-03','2025-01-04','2025-01-05','2025-01-06'], o: [10,10,20,20,22,22], h: [10,10,20,20,22,22], l: [10,10,20,20,22,22], c: [10,10,20,20,22,22], v: [0,5,5,0,0,0], hasVol: true, hasHL: true };
  const cfg = mk([{ type: 'vol', n: 5 }], [{ type: 'tp', pct: 5 }], { qty: 1, fill: 'nextOpen' });
  const z = SM.DEFAULT_SETTINGS(); z.kr = { buyFee: 0, sellFee: 0, sellTax: 0 };
  const r = SM.runBacktest(data, cfg, z);
  // 01-02 신호 → 01-03 시가 20에 매수(1번), 01-03 신호 → 01-04 시가 20에 매수(2번). 01-03 종가20 → 수익0 이라 TP 없음. 01-05 종가22(+10%) → 01-06 시가 22 매도
  assert.equal(r.buys.length, 2); assert.equal(r.trades.length, 2);
  approx(r.summary.realized, 4);
});

const rowsN = (n, f) => Array.from({ length: n }, (_, i) => f(i));
t('불러오기: 앞에 설명 줄이 있어도 제목 줄 자동 인식', () => {
  const txt = '한국전력 일별 시세\n조회기간: 2025-01-01 ~ 2025-01-10\n\n일자,종가,대비,등락률,시가,고가,저가,거래량,거래대금,시가총액,상장주식수\n' + rowsN(6, (i) => `2025/01/0${i + 2},"${20000 + i * 100}",100,0.5%,"${19900 + i * 100}","${20100 + i * 100}","${19800 + i * 100}","${1000000 + i}",1,2,3`).join('\n');
  const r = SM.parseOHLCV(txt); assert(r.data, r.error);
  assert.equal(r.count, 6); assert.equal(r.data.o[0], 19900); assert.equal(r.data.v[0], 1000000); assert.equal(r.data.c[5], 20500);
  assert(!r.data.frgn);
});
t('불러오기: investing.com 영문 (Jan 02, 2025 / Vol. 1.2M / Price)', () => {
  const days = ['Jan 06, 2025', 'Jan 03, 2025', 'Jan 02, 2025', 'Dec 31, 2024', 'Dec 30, 2024'];
  const txt = '"Date","Price","Open","High","Low","Vol.","Change %"\n' + days.map((d, i) => `"${d}","1,${200 - i}.50","1,190.00","1,210.00","1,180.00","${(1.2 + i / 10).toFixed(1)}M","0.5%"`).join('\n');
  const r = SM.parseOHLCV(txt); assert(r.data, r.error);
  assert.equal(r.data.d[0], '2024-12-30'); assert.equal(r.data.d[4], '2025-01-06'); approx(r.data.v[4], 1200000); approx(r.data.v[0], 1600000); approx(r.data.c[4], 1200.5);
});
t('불러오기: 한글 investing / 2025년 1월 2일 / K 단위', () => {
  const txt = '날짜,종가,오픈,고가,저가,거래량,변동 %\n' + rowsN(5, (i) => `"2025년 1월 ${2 + i}일","${3000 + i}","2,990","3,100","2,950","${350 + i}K","1%"`).join('\n');
  const r = SM.parseOHLCV(txt); assert(r.data, r.error);
  assert.equal(r.data.d[0], '2025-01-02'); assert.equal(r.data.v[0], 350000); assert.equal(r.data.o[0], 2990);
});
t('불러오기: 네이버식 공백 구분 붙여넣기("상승 100" 제거)', () => {
  const txt = '날짜 종가 전일비 등락률 시가 고가 저가 거래량\n' + rowsN(6, (i) => `2025.01.${String(10 - i).padStart(2, '0')} 10,${i}00 ${i % 2 ? '하락' : '상승'} 100 +1.00% 9,900 10,100 9,800 123,456`).join('\n');
  const r = SM.parseOHLCV(txt); assert(r.data, r.error);
  assert.equal(r.count, 6); assert.equal(r.data.d[0], '2025-01-05'); assert.equal(r.data.v[0], 123456); assert.equal(r.data.o[0], 9900); assert.equal(r.data.h[0], 10100);
});
t('불러오기: 가격+수급이 한 파일에 있으면 함께 읽음', () => {
  const txt = '날짜\t시가\t고가\t저가\t종가\t거래량\t기관 순매수\t외국인 순매수\t외국인 보유율\n' + rowsN(6, (i) => `2025-01-0${i + 1}\t100\t110\t90\t105\t1,000\t${i * 10 - 20}\t▼${i * 5}\t50.1%`).join('\n');
  const r = SM.parseOHLCV(txt); assert(r.data, r.error);
  assert.deepEqual(r.data.inst.slice(0, 3), [-20, -10, 0]); assert.equal(r.data.frgn[1], -5); assert.equal(r.data.frgn[0], 0);
  assert(r.warnings.some((w) => /수급 열/.test(w)));
});
t('열 자동 추정/종류 판별/저장된 열 설정', () => {
  const tFlow = SM.splitTable('날짜\t기관\t외국인\n2025.01.02\t1\t2\n2025.01.03\t3\t4');
  const an = SM.analyzeTable(tFlow); assert.equal(an.kind, 'flow');
  const tPrice = SM.splitTable('Date,Open,High,Low,Close,Volume\n2025-01-02,1,2,0,1,5\n2025-01-03,1,2,0,1,5');
  assert.equal(SM.analyzeTable(tPrice).kind, 'price');
  const odd = SM.splitTable('가,나,다\n2025-01-02,1,2');
  assert.equal(SM.analyzeTable(odd).kind, 'unknown');
  const sig = SM.analyzeTable(odd).signature;
  const saved = { [sig]: { date: 0, close: 1, open: -1, high: -1, low: -1, volume: 2, adj: -1, frgn: -1, inst: -1, indiv: -1 } };
  const an2 = SM.analyzeTable(odd, saved); assert(an2.fromSaved); assert.equal(an2.kind, 'price');
});
t('데이터 이어붙이기(겹침/추가/수급 보존/가격 불일치 감지)', () => {
  const mk2 = (days, base, flow) => ({ d: days, o: days.map(() => base), h: days.map(() => base), l: days.map(() => base), c: days.map(() => base), v: days.map(() => 1), hasVol: true, hasHL: true, frgn: flow ? days.map((_, i) => i) : undefined });
  const a = mk2(['2025-01-02', '2025-01-03', '2025-01-06'], 100, true);
  const b = mk2(['2025-01-06', '2025-01-07'], 100.2);
  const m = SM.mergeDatasets(a, b);
  assert.equal(m.data.d.length, 4); assert.equal(m.added, 1); assert.equal(m.overlap, 1); assert.equal(m.mismatch, 0);
  assert.deepEqual(m.data.frgn, [0, 1, 2, null]);  // 기존 수급 유지
  const c = SM.mergeDatasets(a, mk2(['2025-01-06'], 50)); assert.equal(c.mismatch, 1);
});


t('이어붙이기: 수급 표(시가·고가·저가 없음)는 기존 OHLC를 보존 + 같은 종목 판별', () => {
  const days = ['2025-01-02', '2025-01-03', '2025-01-06', '2025-01-07', '2025-01-08'];
  const a = { d: days, o: [10, 11, 12, 13, 14], h: [11, 12, 13, 14, 15], l: [9, 10, 11, 12, 13], c: [10.5, 11.5, 12.5, 13.5, 14.5], v: [100, 100, 100, 100, 100], hasVol: true, hasHL: true, hasOpen: true };
  const tb = SM.splitTable('날짜\t종가\t거래량\t기관\t외국인\n' + days.map((d, i) => `${d.replace(/-/g, '.')}\t${10.5 + i}\t${200 + i}\t${i}\t${-i}`).join('\n'));
  const an = SM.analyzeTable(tb); assert.equal(an.kind, 'both');
  const b = SM.buildDataset(tb, an.cols).data;
  assert.equal(b.hasOpen, false); assert.equal(b.hasHL, false);
  const m = SM.mergeDatasets(a, b);
  assert.deepEqual(m.data.o, a.o); assert.deepEqual(m.data.h, a.h); assert.deepEqual(m.data.l, a.l);   // 보존
  assert.deepEqual(m.data.v, [200, 201, 202, 203, 204]);                                                // 거래량·수급은 갱신
  assert.deepEqual(m.data.inst, [0, 1, 2, 3, 4]); assert.deepEqual(m.data.frgn, [0, -1, -2, -3, -4]);
  assert(m.keptOHLC);
  const sc = SM.sameStockScore(a, b); assert.equal(sc.overlap, 5); assert.equal(sc.ratio, 1);
  const other = Object.assign({}, b, { c: b.c.map((x) => x * 3) }); assert.equal(SM.sameStockScore(a, other).ratio, 0);
});


t('매수 미리보기: 평단 변화/총액/손익분기/시나리오', () => {
  const st = SM.newStock({ name: '삼성', market: 'KR' });
  SM.addLot(st, { qty: 10, price: 60000, fee: 0 }, S); SM.addLot(st, { qty: 20, price: 40000, fee: 0 }, S); st.price = 50000;
  const p = SM.lotPreview(st, { price: 50000, qty: 10, fee: 0 }, S, null, '2026-11-27');
  assert(p.ok); approx(p.before.avg, 46666.6667, 1e-3); approx(p.after.avg, 47500); assert.equal(p.after.qty, 40);
  approx(p.change.avg, 47500 / 46666.6667 - 1, 1e-6); approx(p.buy.total, 500000); approx(p.change.cost, 500000);
  const d = 1 - (S.kr.sellFee + S.kr.sellTax) / 100; approx(p.breakEven.after, 47500 / d, 1e-6);
  approx(p.riseNeeded, 47500 / d / 50000 - 1, 1e-6);
  // 현재가 50000 기준: 평가손익 before = 30*...  (30주 × 50000 − 1,400,000 = 100,000), after = 40주 × 50000 − 1,900,000 = 100,000
  approx(p.unrl.before, 100000); approx(p.unrl.after, 100000);
  // -10%: before = 30*45000 − 1,400,000 = −50,000 / after = 40*45000 − 1,900,000 = −100,000
  approx(p.down10.before, -50000); approx(p.down10.after, -100000); approx(p.down10.extra, -50000);
  assert.deepEqual(p.warnings, []);
});
t('매수 미리보기: 입력 부족/경고/수수료 자동·직접', () => {
  const st = SM.newStock({ name: 'A', market: 'KR' }); st.price = 10000;
  assert(!SM.lotPreview(st, { price: 100, qty: '' }, S).ok);
  const p = SM.lotPreview(st, { price: 20000, qty: 10.5, date: '2099-01-01', fee: '' }, S, null, '2026-11-27');
  assert(p.ok && p.feeAuto); assert.equal(p.before.qty, 0); assert.equal(p.change.avg, null);
  assert.equal(p.warnings.length, 3, p.warnings.join('|'));  // 현재가와 100% 차이, 미래 날짜, 소수 수량
  approx(p.buy.fee, 10.5 * 20000 * 0.00015);
  const p2 = SM.lotPreview(st, { price: 10000, qty: 10, fee: 20000 }, S); assert(!p2.feeAuto); assert(p2.warnings.some((w) => /수수료/.test(w)));
});
t('매수 미리보기: 수정 모드(수정 전→후), 매도된 수량 보호, 해외 원화', () => {
  const st = SM.newStock({ name: 'AAPL', market: 'US' });
  const l1 = SM.addLot(st, { qty: 10, price: 100, fx: 1300, fee: 0 }, S), l2 = SM.addLot(st, { qty: 10, price: 200, fx: 1400, fee: 0 }, S);
  const p = SM.lotPreview(st, { price: 150, qty: 10, fx: 1300, fee: 0 }, S, l2.id);
  assert(p.editing); approx(p.before.avg, 150); approx(p.after.avg, 125); approx(p.before.avgKRW, (10 * 100 * 1300 + 10 * 200 * 1400) / 20); approx(p.after.avgKRW, (10 * 100 * 1300 + 10 * 150 * 1300) / 20);
  SM.recordSale(st, SM.computeSale(st, [{ lotId: l1.id, qty: 6 }], { price: 120, fx: 1350, sellFee: 0, tax: 0 }, S));
  const q = SM.lotPreview(st, { price: 100, qty: 4, fx: 1300, fee: 0 }, S, l1.id);
  assert(q.errors.some((e) => /매도되어/.test(e)));
  assert(SM.lotPreview(st, { price: 100, qty: 10, fx: 0, fee: 0 }, S).errors.length === 1);
});
t('금액으로 수량 계산', () => {
  const kr = SM.newStock({ name: 'K', market: 'KR' });
  let r = SM.qtyForAmount(kr, 1000000, 70000, S, ''); assert.equal(r.qty, 14); assert(r.used <= 1000000 && r.rest >= 0);
  r = SM.qtyForAmount(kr, 70000, 70000, S, ''); assert.equal(r.qty, 0);          // 수수료 때문에 1주도 못 삼
  r = SM.qtyForAmount(kr, 1000000, 70000, S, 5000); assert.equal(r.qty, 14); approx(r.used, 14 * 70000 + 5000);
  const us = SM.newStock({ name: 'U', market: 'US' }); r = SM.qtyForAmount(us, 1000, 333, S, ''); assert(r.qty > 2.9 && r.qty < 3 && Math.abs(r.qty * 1e4 - Math.round(r.qty * 1e4)) < 1e-6);
  assert.equal(SM.qtyForAmount(kr, '', 100, S, '').qty, 0);
});


const Z = SM.paperSettings(S, false);
t('관심/가상 장부 기본값, 기존 데이터 호환', () => {
  const st = SM.normalizeState({ stocks: [{ name: 'old', market: 'KR', lots: [], sales: [] }] }).stocks[0];
  assert.equal(st.watch, false); assert.deepEqual(st.paper.lots, []); assert.equal(st.paper.nextNo, 1); assert.equal(st.paper.fee, true); assert.deepEqual(st.plan, []);
  const w = SM.newStock({ name: 'W', market: 'KR', watch: true }); assert(w.watch && w.watchAt > 0 && w.paper.lots.length === 0);
});
t('가상 장부: 실제 함수 재사용(순번/매도/삭제/병합), 실제 장부와 분리', () => {
  const st = SM.newStock({ name: 'W', market: 'KR', watch: true }); st.price = 100000;
  const pv = SM.paperStock(st);
  const a = SM.addLot(pv, { date: '2026-10-01', qty: 10, price: 60000, fee: 0 }, Z), b = SM.addLot(pv, { date: '2026-10-20', qty: 20, price: 40000, fee: 0 }, Z);
  assert.equal(a.no, 1); assert.equal(b.no, 2); assert.equal(st.paper.nextNo, 3); assert.equal(st.lots.length, 0); assert.equal(st.paper.lots.length, 2);
  SM.tagPaper(a, '2026-11-27'); SM.tagPaper(b, '2026-10-01'); assert.equal(a.pre, false); assert.equal(b.pre, true);
  const c = SM.computeSale(pv, [{ lotId: b.id, qty: 10 }], { price: 100000, date: '2026-11-01', sellFee: 0, tax: 0 }, Z);
  approx(c.pnlLocal, 600000); const sale = SM.recordSale(pv, c); SM.tagPaper(sale, '2026-11-27');
  assert.equal(st.paper.sales.length, 1); assert.equal(st.sales.length, 0); assert.equal(SM.lotRem(pv, b), 10);
  const c1 = SM.addLot(pv, { date: '2026-11-02', qty: 5, price: 50000, fee: 0 }, Z), d1 = SM.addLot(pv, { date: '2026-11-03', qty: 5, price: 70000, fee: 0 }, Z);
  const mg = SM.mergeLots(pv, [c1.id, d1.id]); assert.equal(mg.qty, 10); approx(mg.price, 60000); assert.equal(st.paper.lots.length, 3); assert.equal(st.lots.length, 0);
  SM.unmergeLot(pv, mg.id); assert.equal(st.paper.lots.length, 4);
  SM.deleteLot(pv, c1.id); assert.equal(st.paper.lots.length, 3);
  assert.throws(() => SM.deleteLot(pv, b.id));              // 매도 기록이 있는 순번은 삭제 불가
});
t('가상 손익 통계: 실현/평가/투입 최대/승률/사전·사후', () => {
  const st = SM.newStock({ name: 'W', market: 'KR', watch: true }); st.price = 100000;
  const pv = SM.paperStock(st);
  const a = SM.addLot(pv, { date: '2026-10-01', qty: 10, price: 60000, fee: 0 }, Z), b = SM.addLot(pv, { date: '2026-10-20', qty: 20, price: 40000, fee: 0 }, Z);
  SM.tagPaper(a, '2026-12-01'); SM.tagPaper(b, '2026-10-01');   // a: 사후 입력, b: 사전 기록
  const sale = SM.recordSale(pv, SM.computeSale(pv, [{ lotId: b.id, qty: 10 }], { price: 100000, date: '2026-11-01', sellFee: 0, tax: 0 }, Z)); SM.tagPaper(sale, '2026-12-01');
  st.paper.fee = false;
  const p = SM.paperStats(st, S);
  approx(p.realized, 600000);                                 // 10주 × (100000−40000)
  approx(p.unrealized, 10 * (100000 - 60000) + 10 * (100000 - 40000)); // 남은 a 10주 + b 10주
  approx(p.total, 600000 + 400000 + 600000);
  approx(p.peak, 10 * 60000 + 20 * 40000);                     // 매도 전 최대 투입 1,400,000
  approx(p.ret, 1600000 / 1400000, 1e-9); assert.equal(p.closed, 1); assert.equal(p.winRate, 1);
  assert.equal(p.pre.lots, 1); assert.equal(p.post.lots, 1); assert.equal(p.post.sales, 1); approx(p.post.realized, 600000);
  // 수수료·세금은 입력하는 시점의 금액이 저장됩니다(실제 매매와 동일). 켠 상태로 새로 입력하면 수수료가 붙음
  const withFee = SM.addLot(SM.paperStock(st), { date: '2026-11-05', qty: 10, price: 50000 }, SM.paperSettings(S, true)); assert(withFee.fee > 0);
  const noFee = SM.addLot(SM.paperStock(st), { date: '2026-11-05', qty: 10, price: 50000 }, SM.paperSettings(S, false)); assert.equal(noFee.fee, 0);
});
t('관심 종목 목표가 거리', () => {
  const st = SM.newStock({ name: 'W', market: 'KR', watch: true });
  assert.equal(SM.watchGap(st), null);
  st.target = 20000; assert.equal(SM.watchGap(st).gap, null);
  st.price = 22000; approx(SM.watchGap(st).gap, 0.1); assert(!SM.watchGap(st).reached);
  st.price = 19000; assert(SM.watchGap(st).reached);
});
t('분할 매수 계획: 누적 평단/실제 보유 합산/완료 제외', () => {
  const st = SM.newStock({ name: 'W', market: 'KR', watch: true }); st.price = 21000;
  SM.addPlan(st, { price: 18000, qty: 20 }); const first = SM.addPlan(st, { price: 20000, qty: 10 });
  assert.throws(() => SM.addPlan(st, { price: 0, qty: 1 }));
  const zero = Object.assign({}, S, { kr: { buyFee: 0, sellFee: 0, sellTax: 0 } });
  let p = SM.planPreview(st, zero);
  assert.deepEqual(p.steps.map((x) => x.price), [20000, 18000]);                // 가격 높은 순
  approx(p.steps[0].cumAvg, 20000); approx(p.steps[1].cumAvg, (200000 + 360000) / 30); approx(p.final.avg, 560000 / 30);
  approx(p.planned, 560000); assert.equal(p.final.qty, 30); approx(p.riseNeeded, 560000 / 30 / 21000 - 1, 1e-9);
  first.done = true; p = SM.planPreview(st, zero); assert.equal(p.steps.length, 1); approx(p.final.avg, 18000);
  SM.addLot(st, { date: '2026-10-01', qty: 10, price: 25000, fee: 0 }, zero);     // 실제 보유가 생기면 함께 계산
  p = SM.planPreview(st, zero); approx(p.base.avg, 25000); approx(p.final.avg, (250000 + 360000) / 30); assert(p.avgChange < 0);
  SM.removePlan(st, st.plan[0].id); assert.equal(st.plan.length, 1);
});
t('액면분할이 가상 장부·계획·목표가에도 적용', () => {
  const st = SM.newStock({ name: 'W', market: 'KR', watch: true }); st.price = 100000; st.target = 90000;
  const pv = SM.paperStock(st); SM.addLot(pv, { date: '2026-10-01', qty: 10, price: 60000, fee: 0 }, Z); SM.addPlan(st, { price: 50000, qty: 4 });
  const before = SM.paperStats(st, S);
  SM.splitAdjust(st, 5);
  assert.equal(st.paper.lots[0].qty, 50); approx(st.paper.lots[0].price, 12000); assert.equal(st.plan[0].qty, 20); approx(st.plan[0].price, 10000); approx(st.target, 18000); approx(st.price, 20000);
  approx(SM.paperStats(st, S).total, before.total);
});
t('가격 데이터: 날짜의 종가 찾기, 같은 투입금 단순 보유', () => {
  const data = { d: ['2026-01-02', '2026-01-05', '2026-01-06'], o: [10, 11, 12], h: [10, 11, 12], l: [10, 11, 12], c: [10, 11, 12], v: [1, 1, 1] };
  assert.deepEqual([SM.closeOn(data, '2026-01-05').price, SM.closeOn(data, '2026-01-05').exact], [11, true]);
  const g = SM.closeOn(data, '2026-01-04'); assert.equal(g.price, 10); assert.equal(g.exact, false);   // 휴장 → 직전 거래일
  assert.equal(SM.closeOn(data, '2025-12-31'), null); assert.equal(SM.closeOn(data, '2026-02-20'), null);
  const bh = SM.buyHoldFrom(data, '2026-01-02', 1000, Zs(), 'KR'); approx(bh.ret, 12 / 10 - 1, 1e-9); assert.equal(bh.startDate, '2026-01-02');
  function Zs() { return Object.assign({}, S, { kr: { buyFee: 0, sellFee: 0, sellTax: 0 } }); }
});
t('자동 수집 대상 목록: 기본 켜짐, 사용자가 끈 종목만 제외', () => {
  require('../data.js');
  const list = [{ market: 'KR', code: '015760', name: 'A', watch: false }, { market: 'KR', code: '005930', name: 'B', watch: true, collect: false, collectSet: true }, { market: 'KR', code: '000660', name: 'C', watch: true, collect: true }, { market: 'US', code: 'AAPL', name: 'D' }, { market: 'KR', code: '12', name: 'E' }];
  assert.deepEqual(JSON.parse(SM.data.watchJson(list)).stocks.map((x) => x.code), ['015760', '000660']);
});


t('자동 수집 기본 켜짐: 새 종목은 켜짐, 예전에 기본(꺼짐)으로 저장된 종목도 켬, 사용자가 직접 끈 종목만 유지', () => {
  assert.equal(SM.newStock({ name: 'A', code: '005930', market: 'KR', watch: true }).collect, true); assert.equal(SM.newStock({ name: 'B', code: '000660', market: 'KR' }).collect, true);
  const st = SM.normalizeState({ stocks: [{ name: '옛 관심', code: '068270', market: 'KR', watch: true, collect: false }, { name: '직접 끔', code: '015760', market: 'KR', watch: true, collect: false, collectSet: true }, { name: '옛 보유', code: '005930', market: 'KR' }] }).stocks;
  assert.deepEqual(st.map((x) => x.collect), [true, false, true]);
  require('../data.js'); assert.deepEqual(JSON.parse(SM.data.watchJson(st)).stocks.map((x) => x.code), ['068270', '005930']);
  assert(SM.data.watchExcluded(st).some((x) => x.name === '직접 끔' && /꺼 두었/.test(x.reason)) && SM.data.watchExcluded(st).length === 1);
});
t('링크 열기 설정 기본값/정규화', () => {
  const d = SM.normalizeState({});
  assert.equal(d.settings.linkMode, 'tab'); assert.deepEqual(d.settings.linkTabHosts, []);
  const e = SM.normalizeState({ settings: { linkMode: 'app', linkTabHosts: ['a.com', 5, 'b.com'] } });
  assert.equal(e.settings.linkMode, 'app'); assert.deepEqual(e.settings.linkTabHosts, ['a.com', 'b.com']);
  assert.equal(SM.normalizeState({ settings: { linkMode: 'weird' } }).settings.linkMode, 'tab');
  assert.equal(SM.normalizeState({ settings: { linkMode: 'browser' } }).settings.linkMode, 'browser');
});


t('수급: KRX식 표 — 기관합계가 없으면 7개 열 합산, 빈 칸은 0 취급, 모두 비면 비움, 금액 단위 판정', () => {
  const px = 'date,open,high,low,close,volume\n' + [1, 2, 3, 4, 5, 6].map((d) => `2026-01-0${d},100,110,90,100,1000000`).join('\n');
  const data = SM.parseOHLCV(px).data;
  const flow = '일자,금융투자,보험,투신,사모,은행,기타금융,연기금 등,기타법인,개인,외국인,기타외국인,전체\n'
    + '"2026/01/06","100000000","200000000",,"300000000",,"-50000000","10","-5","-9","-30000000000","7","0"\n'
    + '"2026/01/05",,,,,,,,"1","2","3","4","0"\n'
    + '"2026/01/04","1","1","1","1","1","1","1","0","-9","8","0","0"';
  const tb = SM.splitTable(flow), an = SM.analyzeTable(tb);
  assert.deepEqual(an.cols.instSum, [1, 2, 3, 4, 5, 6, 7]); assert.equal(an.cols.inst, -1); assert.equal(an.cols.frgn, 10); assert.equal(an.cols.indiv, 9);
  assert.equal(SM.kindOf(an.cols), 'flow');
  const m = SM.mergeFlow(data, tb, an.cols);
  const i6 = data.d.indexOf('2026-01-06'), i5 = data.d.indexOf('2026-01-05'), i4 = data.d.indexOf('2026-01-04');
  approx(m.arrs.inst[i6], 100000000 + 200000000 + 300000000 - 50000000 + 10); // 투신·은행 빈 칸은 0
  assert.equal(m.arrs.inst[i5], null, '합산 대상이 모두 비면 수급 없음'); assert.equal(m.arrs.inst[i4], 7);
  assert.equal(m.arrs.frgn[i6], -30000000000); assert.equal(m.unit, 'krw'); // 값이 거래량보다 훨씬 큼
  assert.equal(SM.mergeFlow(data, tb, an.cols, { unit: 'shares' }).unit, 'shares'); // 수동 지정 우선
  // 사용자가 기관 열을 직접 지정하면 그 열만 사용
  const m2 = SM.mergeFlow(data, tb, Object.assign({}, an.cols, { inst: 1, instSum: undefined }));
  assert.equal(m2.arrs.inst[i6], 100000000);
  // 저장된 열 설정(배열 포함) 복원
  assert.deepEqual(SM.analyzeTable(tb, { [an.signature]: an.cols }).cols.instSum, [1, 2, 3, 4, 5, 6, 7]);
});
t('수급: 주 단위 판정, 단위 불일치 병합 표시, 금액 단위 비율 조건, 합친 뒤 조건 동작', () => {
  const px = 'date,open,high,low,close,volume\n' + [1, 2, 3, 4, 5, 6, 7].map((d) => `2026-01-0${d},100,110,90,${100 + d},1000000`).join('\n');
  const base = SM.parseOHLCV(px).data;
  const withFlow = (txt) => { const tb = SM.splitTable(txt), an = SM.analyzeTable(tb); const m = SM.mergeFlow(base, tb, an.cols); const d = Object.assign({}, base); ['frgn', 'inst', 'indiv'].forEach((k) => { if (m.arrs[k]) d[k] = m.arrs[k]; }); d.flowUnit = m.unit; return d; };
  const shares = withFlow('날짜,외국인,기관,개인\n2026-01-05,200000,1,1\n2026-01-06,300000,1,1\n2026-01-07,-400000,1,1');
  assert.equal(shares.flowUnit, 'shares');
  const krw = withFlow('날짜,외국인,기관,개인\n2026-01-05,20000000000,1,1\n2026-01-06,30000000000,1,1\n2026-01-07,-40000000000,1,1');
  assert.equal(krw.flowUnit, 'krw');
  assert.equal(SM.mergeDatasets(shares, krw).unitMismatch, true); assert.equal(SM.mergeDatasets(shares, shares).unitMismatch, false);
  const run = (data, cond) => SM.runBacktest(data, Object.assign(SM.blankCfg(), { qty: 1, from: '2026-01-01', to: '2026-01-07', entries: { mode: 'AND', conds: [cond] } }), S);
  assert.equal(run(shares, { type: 'flow', who: 'frgn', dir: 'buy', mode: 'day', v: 250000 }).summary.buyCount, 1); // 1/06만
  // 비율: 주 단위는 순매수/거래량, 금액 단위는 순매수/(거래량×종가)
  assert.equal(run(shares, { type: 'flow', who: 'frgn', dir: 'buy', mode: 'ratio', v: 25 }).summary.buyCount, 1);
  // 금액 단위: 2e10/(1e6×105)=19,048%, 3e10/(1e6×106)=28,302% → 기준 25,000%면 1/06만. (거래량으로만 나누면 두 날 다 참이 되어 2건)
  assert.equal(run(krw, { type: 'flow', who: 'frgn', dir: 'buy', mode: 'ratio', v: 25000 }).summary.buyCount, 1);
});
t('하루 등락(dayChange): 전 거래일 종가 대비, 그날 산 몫은 산 값부터, 직접 입력·해외·오래된 자료·분할 같은 급변은 표시 안 함', () => {
  const S = SM.DEFAULT_SETTINGS ? SM.newState().settings : {}, b = { d: ['2026-12-22', '2026-12-23', '2026-12-24'], c: [90, 100, 110] }, mk = (p, at, src, m) => { const x = SM.newStock({ name: 'a', code: '000001', market: m || 'KR' }); SM.addLot(x, { date: '2026-12-01', qty: 10, price: 50, fx: 1 }, S); SM.addLot(x, { date: '2026-12-24', qty: 5, price: 105, fx: 1 }, S); Object.assign(x, { price: p, priceAt: at, priceSrc: src }); return x; };
  const r = SM.dayChange(mk(110, '2026-12-24', 'auto'), b); assert.equal(r.base, '2026-12-23'); assert.ok(Math.abs(r.pct - 0.1) < 1e-9); assert.equal(r.krw, 10 * 10 + 5 * 5);
  const l = SM.dayChange(mk(121, '2026-12-28', 'live'), b); assert.equal(l.base, '2026-12-24'); assert.ok(Math.abs(l.pct - 0.1) < 1e-9); assert.equal(l.krw, 15 * 11);
  for (const x of [mk(110, '2026-12-24', 'manual'), mk(110, '2026-12-24', 'auto', 'US'), mk(110, '2027-01-20', 'live'), mk(20, '2026-12-28', 'live'), mk(90, '2026-12-22', 'auto')]) assert.equal(SM.dayChange(x, b), null);
});
t('앱 아이콘: 설정 파일·index.html·style.css·오프라인 목록이 가리키는 그림이 모두 있음', () => {
  const fs = require('fs'), path = require('path'), R = path.join(__dirname, '..'), rd = (f) => fs.readFileSync(path.join(R, f), 'utf8'), m = JSON.parse(rd('manifest.webmanifest')), sw = rd('sw.js');
  const L = [...m.icons.map((x) => x.src), ...[rd('index.html'), rd('style.css')].flatMap((s) => s.match(/icons\/[\w.-]+/g) || [])].map((x) => x.split('?')[0]);
  assert.ok(L.length >= 6); for (const x of L) { assert.ok(fs.existsSync(path.join(R, x)), x); assert.ok(sw.includes(`'${x}'`), 'sw ' + x); }
  for (const x of m.icons) { const b = fs.readFileSync(path.join(R, x.src.split('?')[0])); assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, x.sizes); }
  assert.ok(m.icons.some((x) => x.purpose === 'maskable'));
});
t('휴장일: 연말·대체공휴일을 건너뛴 다음 장, 안내 문장, 거래세 기본값은 예전 값만 한 번 바꿈', () => {
  assert.equal(SM.nextOpen('2026-12-29'), '2026-12-30'); assert.equal(SM.nextOpen('2026-12-30'), '2027-01-04'); assert.equal(SM.nextOpen('2027-02-05'), '2027-02-10'); assert.equal(SM.nextOpen('2027-04-30'), '2027-05-04');
  assert.ok(!SM.isOpenDay('2028-12-31') && !SM.isOpenDay('2027-07-19') && SM.isOpenDay('2027-07-20'));
  assert.equal(SM.holidayNote('2026-12-30'), '12/31(목)·1/1(금) 휴장 · 다음 장은 1/4(월) 오전 10시'); assert.equal(SM.holidayNote('2026-12-29'), '12/31(목)·1/1(금) 휴장 · 12/30(수) 다음 장은 1/4(월) 오전 10시'); assert.equal(SM.holidayNote('2026-12-28'), ''); assert.equal(SM.holidayNote('2027-05-04'), '5/5(수) 휴장 · 다음 장은 5/6(목)');
  const a = SM.normalizeState({ settings: { kr: { sellTax: 0.18, buyFee: 0.01 } } }); assert.equal(a.settings.kr.sellTax, 0.2); assert.equal(a.settings.kr.buyFee, 0.01); assert.equal(SM.normalizeState({ settings: { kr: { sellTax: 0.15 } } }).settings.kr.sellTax, 0.15);
  a.settings.kr.sellTax = 0.18; assert.equal(SM.normalizeState(JSON.parse(JSON.stringify(a))).settings.kr.sellTax, 0.18, '다시 직접 고치면 유지'); assert.equal(SM.newState().settings.kr.sellTax, 0.2);
});
console.log(ok + ' passed');
t('수급: 금액(원)→수량(주) 환산 저장', () => {
  const px = 'date,open,high,low,close,volume\n' + [1, 2, 3, 4, 5, 6].map((d) => `2026-01-0${d},100,110,90,${100 * d},1000000`).join('\n');
  const data = SM.parseOHLCV(px).data;
  const tb = SM.splitTable('날짜,외국인,기관,개인\n2026-01-03,30000000000,-6000000000,1\n2026-01-04,,40000000000,2');
  const an = SM.analyzeTable(tb);
  const m = SM.mergeFlow(data, tb, an.cols, { unit: 'krwToShares' });
  assert.equal(m.unit, 'shares'); assert.equal(m.arrs.frgn[2], 100000000); assert.equal(m.arrs.inst[2], -20000000); assert.equal(m.arrs.frgn[3], null);
  const t2 = SM.splitTable('날짜,종가,외국인\n' + [1, 2, 3, 4, 5].map((d) => `2026-02-0${d},${1000 * d},${d * 5000000}`).join('\n'));
  const r = SM.buildDataset(t2, SM.analyzeTable(t2).cols, { unit: 'krwToShares' });
  assert.equal(r.data.flowUnit, 'shares'); assert.equal(r.data.frgn[1], 5000); // 1e7 / 2000
});
t('데이터 정보: 가격만/수급 일부 구간/기간 안 수급 일수/최근 표', () => {
  const px = 'date,open,high,low,close,volume\n' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => `2026-01-0${d},100,110,90,${100 + d},1000`).join('\n');
  const data = SM.parseOHLCV(px).data;
  let inf = SM.dataInfo(data);
  assert.equal(inf.days, 9); assert.equal(inf.anyFlow, false); assert.equal(inf.flow.frgn, null); assert.equal(inf.recent.length, 8); assert.equal(inf.recent[7].d, '2026-01-09');
  const tb = SM.splitTable('날짜,외국인,기관,개인\n2026-01-04,10,1,1\n2026-01-05,20,,1\n2026-01-07,30,3,1');
  const an = SM.analyzeTable(tb); const m = SM.mergeFlow(data, tb, an.cols);
  ['frgn', 'inst', 'indiv'].forEach((k) => { data[k] = m.arrs[k]; }); data.flowUnit = m.unit;
  inf = SM.dataInfo(data, { from: '2026-01-01', to: '2026-01-09' });
  assert.deepEqual(inf.flow.frgn, { count: 3, from: '2026-01-04', to: '2026-01-07' }); assert.equal(inf.flow.inst.count, 2);
  assert.equal(inf.flowFrom, '2026-01-04'); assert.equal(inf.flowTo, '2026-01-07');
  assert.equal(inf.insideDays, 4); assert.equal(inf.gapDays, 1); assert.equal(inf.outsideDays, 5); // 1/06은 구간 안이지만 빈 날
  assert.equal(inf.range.days, 9); assert.equal(inf.range.flowDays, 3);
  assert.equal(SM.dataInfo(data, { from: '2026-01-04', to: '2026-01-05' }).range.flowDays, 2);
});
t('자동 수집 기간 설정: 기본 3년, 1~15년로 보정, 날짜 지정, 목록 JSON에 포함', () => {
  assert.equal(SM.DEFAULT_SETTINGS().collectYears, 3); assert.equal(SM.DEFAULT_SETTINGS().collectFrom, '');
  const n = (v) => SM.normalizeState({ settings: { collectYears: v } }).settings.collectYears;
  assert.equal(n(undefined), 3); assert.equal(n(5), 5); assert.equal(n('7'), 7); assert.equal(n(99), 15); assert.equal(n(0), 3); assert.equal(n('x'), 3); assert.equal(n(2.6), 3);
  const dt = (o) => SM.normalizeState({ settings: o }).settings;
  assert.equal(dt({ collectFrom: '2017-01-02', collectTo: '2017-12-29' }).collectFrom, '2017-01-02'); assert.equal(dt({ collectFrom: '2017-1-2' }).collectFrom, ''); assert.equal(dt({ collectTo: 'abc' }).collectTo, ''); assert.equal(dt({ collectFrom: '2017-13-45' }).collectFrom, '');
  const stocks = [SM.newStock({ name: '대한항공', code: '003490', market: 'KR' })];
  assert.deepEqual(JSON.parse(SM.data.watchJson(stocks, 5)), { years: 5, stocks: [{ code: '003490', name: '대한항공' }] }); // 숫자만 줘도 동작(예전 호출)
  assert.deepEqual(JSON.parse(SM.data.watchJson(stocks, { years: 10, from: '2017-01-02', to: '2017-12-29' })), { years: 10, from: '2017-01-02', to: '2017-12-29', stocks: [{ code: '003490', name: '대한항공' }] });
  assert.deepEqual(JSON.parse(SM.data.watchJson(stocks, { years: 3, from: '', to: '' })), { years: 3, stocks: [{ code: '003490', name: '대한항공' }] });
  assert.deepEqual(Object.keys(JSON.parse(SM.data.watchJson(stocks))), ['stocks']);
});
t('수집 대상 반영: 이슈 주소 생성·저장소 목록과의 차이·이슈 처리기와 호환', () => {
  const W = require('../tools/watchlist-issue.js'), D = SM.data;
  const stocks = [SM.newStock({ name: '대한항공', code: '003490', market: 'KR' }), SM.newStock({ name: '한국전력', code: '015760', market: 'KR' })];
  const cur = D.watchJson(stocks, { years: 10 });
  const real = D.repo; D.repo = () => ({ base: 'https://github.com/me/stock-manager' });
  try {
    const u = D.issueUrl(cur); const q = new URL(u);
    assert.equal(q.origin + q.pathname, 'https://github.com/me/stock-manager/issues/new'); assert.equal(q.searchParams.get('title'), '수집 대상 반영');
    const body = q.searchParams.get('body'); assert(body.includes(D.MARKER)); assert.equal(D.MARKER, W.MARKER);
    const r = W.applyWatchlist(body, { stocks: [{ code: '003490', name: '대한항공' }] }); // 앱이 만든 본문을 처리기가 그대로 받아들임
    assert.equal(r.ok, true); assert.deepEqual(r.added, ['한국전력']); assert.equal(JSON.parse(r.json).years, 10);
    const many = D.watchJson(Array.from({ length: 150 }, (_, i) => SM.newStock({ name: '종목' + i, code: String(100000 + i), market: 'KR' })), { years: 3 });
    assert.equal(D.issueUrl(many).tooLong, true);
  } finally { D.repo = real; }
  D.repo = () => null; assert.equal(D.issueUrl(cur), null); D.repo = real;
  const diff = (raw) => D.watchDiff(raw, cur);
  assert.equal(diff({ years: 10, stocks: [{ code: '003490' }, { code: '015760' }] }).same, true);
  let d = diff({ years: 10, stocks: [{ code: '003490', name: '대한항공' }, { code: '005930', name: '삼성전자' }] });
  assert.equal(d.same, false); assert.deepEqual(d.added, ['한국전력']); assert.deepEqual(d.removed, ['삼성전자']);
  assert.equal(diff({ years: 3, stocks: [{ code: '003490' }, { code: '015760' }] }).optsChanged, true);
  assert.equal(diff(null).none, true); assert.equal(diff([{ code: '003490' }, { code: '015760' }]).optsChanged, true); // 예전 배열 형식 + 기간 없음
});
t('수집 대상 자동 반영: 추가만 더하고(제외 없음) 이슈 처리기와 호환', () => {
  const W = require('../tools/watchlist-issue.js'), D = SM.data;
  const mk = (n, c) => SM.newStock({ name: n, code: c, market: 'KR' });
  const cur = D.watchJson([mk('대한항공', '003490'), mk('한국전력', '015760')], { years: 3 });
  const raw = { years: 10, stocks: [{ code: '003490', name: '대한항공' }, { code: '005930', name: '삼성전자' }] };
  const r = D.watchAddOnly(raw, cur); const o = JSON.parse(r.json);
  assert.deepEqual(o.stocks.map((x) => x.code), ['003490', '005930', '015760']); assert.equal(o.years, 10); assert.deepEqual(r.added, ['한국전력']); // 삼성전자는 앱에 없어도 남김
  assert.equal(D.watchAddOnly(raw, D.watchJson([mk('대한항공', '003490')], { years: 3 })), null);
  assert.equal(JSON.parse(D.watchAddOnly(null, cur).json).years, 3); // 저장소 목록이 없으면 앱 기간 사용
  const ap = W.applyWatchlist(D.watchBody(r.json), raw); assert.equal(ap.ok, true); assert.deepEqual(ap.added, ['한국전력']); assert.deepEqual(ap.removed, []);
});
t('수집 대상에서 빠진 종목과 이유', () => {
  const D = SM.data, mk = (o) => SM.newStock(Object.assign({ name: 'x', code: '', market: 'KR' }, o));
  const stocks = [mk({ name: '보유A', code: '003490' }), mk({ name: '관심켬', code: '015760', watch: true }), mk({ name: '관심꺼짐', code: '005930', watch: true }), mk({ name: '코드없음', code: '', watch: true }), mk({ name: '코드이상', code: '12345' }), mk({ name: '애플', code: 'AAPL', market: 'US' })];
  stocks[2].collect = false; stocks[2].collectSet = true; // 사용자가 직접 끈 종목
  const inc = JSON.parse(D.watchJson(stocks)).stocks.map((s) => s.name), ex = D.watchExcluded(stocks);
  assert.deepEqual(inc, ['보유A', '관심켬']); assert.deepEqual(ex.map((e) => e.name), ['관심꺼짐', '코드없음', '코드이상', '애플']);
  assert(/꺼 두었/.test(ex[0].reason) && /비어/.test(ex[1].reason) && /6자리/.test(ex[2].reason) && /해외/.test(ex[3].reason));
  assert.equal(inc.length + ex.length, stocks.length); // 포함 + 제외 = 전체(빠짐없이 설명)
  assert.deepEqual(D.watchExcluded([mk({ name: '공백코드', code: ' 003490 ' })]), []);
});
t('종목 검색: 이름 앞부분·포함·초성·코드, 순위, 개수 제한, 영숫자 코드', () => {
  const D = SM.data;
  const rows = [['005930', '삼성전자', 'P', 's'], ['000660', 'SK하이닉스', 'P', 's'], ['005935', '삼성전자우', 'P', 's'], ['062040', '산일전기', 'P', 's'], ['003490', '대한항공', 'P', 's'], ['0126Z0', '삼성에피스홀딩스', 'P', 's'],
    ['069500', 'KODEX 200', 'P', 'e'], ['0043B0', 'TIGER 머니마켓액티브', 'P', 'e'], ['196170', '알테오젠', 'Q', 's'], ['000270', '기아', 'P', 's'], ['200670', '휴메딕스', 'Q', 's']];
  const names = (q, n) => D.searchStocks(rows, q, n).map((x) => x.name);
  assert.deepEqual(names('삼성'), ['삼성전자', '삼성전자우', '삼성에피스홀딩스']); // 시가총액 순(목록 순서) 유지
  assert.deepEqual(names('전자'), ['삼성전자', '삼성전자우']); // 포함
  assert.deepEqual(names('  삼성 전자 '), ['삼성전자', '삼성전자우']); // 공백 무시
  assert.deepEqual(names('산일'), ['산일전기']); assert.deepEqual(names('ㅅㅇㅈㄱ'), ['산일전기']); assert.deepEqual(names('ㅇㅌㅇㅈ'), ['알테오젠']); // 초성
  assert.deepEqual(names('ㅅㅅ'), ['삼성전자', '삼성전자우', '삼성에피스홀딩스']);
  assert.deepEqual(names('0626'), []); assert.deepEqual(names('0620'), ['산일전기']); // 코드 앞부분
  assert.deepEqual(names('0126z'), ['삼성에피스홀딩스']); assert.deepEqual(names('0043b0'), ['TIGER 머니마켓액티브']); // 영숫자 코드, 대소문자 무시
  assert.deepEqual(names('kodex'), ['KODEX 200']); assert.deepEqual(names('kodex 200'), ['KODEX 200']); assert.deepEqual(names('sk'), ['SK하이닉스']);
  assert.equal(names('삼성', 2).length, 2); assert.deepEqual(names(''), []); assert.deepEqual(names('   '), []); assert.deepEqual(names('없는종목'), []);
  assert.deepEqual(D.searchStocks(null, '삼성'), []); assert.deepEqual(D.searchStocks(rows, '삼성')[0], { code: '005930', name: '삼성전자', market: '코스피', type: '주식' });
  assert.equal(D.searchStocks(rows, 'kodex')[0].type, 'ETF'); assert.equal(D.searchStocks(rows, '알테')[0].market, '코스닥');
  assert.equal(D.stockByCode(rows, ' 062040 ').name, '산일전기'); assert.equal(D.stockByCode(rows, '0126z0').name, '삼성에피스홀딩스'); assert.equal(D.stockByCode(rows, '999999'), null); assert.equal(D.stockByCode(null, '062040'), null);
  // 목록이 커도 같은 목록으로 반복 검색할 때 색인을 다시 만들지 않음(숨은 속성), JSON 직렬화에는 영향 없음
  D.searchStocks(rows, '삼성'); assert.equal(JSON.stringify(rows).includes('_idx'), false);
});
t('현재가 자동 반영: 직접 입력이 더 최신이면 유지, 종가가 같거나 더 최신이면 갱신, 출처 표시', () => {
  const st = SM.newStock({ name: 'x', code: '003490', market: 'KR' });
  assert.equal(SM.applyAutoPrice(st, 29750, '2026-11-26'), true); assert.deepEqual([st.price, st.priceAt, st.priceSrc], [29750, '2026-11-26', 'auto']);
  assert.equal(SM.applyAutoPrice(st, 29750, '2026-11-26'), false); // 같은 값 → 변경 없음
  assert.equal(SM.applyAutoPrice(st, 30100, '2026-11-27'), true); assert.equal(st.price, 30100); // 더 최신 종가
  assert.equal(SM.applyAutoPrice(st, 29000, '2026-11-20'), false); assert.equal(st.price, 30100); // 더 옛날 종가는 무시
  SM.setPrice(st, 31000); assert.equal(st.priceSrc, 'manual'); assert.equal(st.priceAt, SM.todayStr()); // 직접 입력은 오늘 날짜
  assert.equal(SM.applyAutoPrice(st, 30500, '2026-11-27'), SM.todayStr() <= '2026-11-27'); // 오늘 입력값이 종가 날짜보다 뒤면 유지
  const st2 = SM.newStock({ name: 'y', code: '015760', market: 'KR' }); st2.price = 100; st2.priceAt = '2026-11-20'; st2.priceSrc = 'manual';
  assert.equal(SM.applyAutoPrice(st2, 200, '2026-11-26'), true); assert.equal(st2.priceSrc, 'auto'); // 오래된 직접 입력은 자동 종가가 대체
  assert.equal(SM.applyAutoPrice(st2, 0, '2026-11-26'), false); assert.equal(SM.applyAutoPrice(st2, 'abc', '2026-11-26'), false); assert.equal(SM.applyAutoPrice(st2, 300, '잘못'), false);
  const n = SM.priceNote(st2, '2026-11-27'); assert.equal(n.auto, true); assert(/종가 11-26 \(자동 수집\)/.test(n.text)); assert.equal(n.stale, false);
  assert.equal(SM.priceNote(st2, '2026-12-05').stale, true); // 4일 넘으면 오래됨
  assert.equal(SM.priceNote(SM.newStock({ name: 'z' })).empty, true);
  assert.equal(SM.normalizeState({ stocks: [{ id: 'a', name: 'n', price: 5, priceAt: '2026-01-01' }] }).stocks[0].priceSrc, ''); // 예전 데이터는 출처 없음(직접 입력 취급)
});
t('차트 계산: 주·월봉 묶기, 이동평균·볼린저, 구간, 누적, 눈금, 표기', () => {
  // 2026-01-05(월)~01-16(금) 2주 + 02-02, 02-03
  const days = ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09', '2026-01-12', '2026-01-13', '2026-01-14', '2026-01-15', '2026-01-16', '2026-02-02', '2026-02-03'];
  const data = { d: days, o: days.map((_, i) => 100 + i), h: days.map((_, i) => 110 + i), l: days.map((_, i) => 90 + i), c: days.map((_, i) => 105 + i), v: days.map(() => 1000), hasVol: true, flowUnit: 'shares',
    frgn: days.map((_, i) => (i === 0 ? null : 10 * i)), inst: days.map((_, i) => (i < 5 ? null : 1)), indiv: null };
  const w = SM.aggregateBars(data, 'W');
  assert.deepEqual(w.d, ['2026-01-09', '2026-01-16', '2026-02-03']); // 주의 마지막 거래일, 02-02·03은 같은 주
  assert.deepEqual([w.o[0], w.h[0], w.l[0], w.c[0], w.v[0]], [100, 114, 90, 109, 5000]); // 시가=첫날, 고가=최고, 저가=최저, 종가=마지막, 거래량 합
  assert.deepEqual(w.frgn, [10 + 20 + 30 + 40, 50 + 60 + 70 + 80 + 90, 100 + 110]); // 합계 (첫날 null은 건너뜀)
  assert.deepEqual(w.inst, [null, 5, 2]); // 전부 비면 null
  assert.deepEqual(w.hd, ['2026-01-09', '2026-01-16', '2026-02-03']); // 주봉 최고가가 나온 실제 날짜(고가가 날마다 +1이라 주의 마지막 날)
  const d2 = { d: ['2026-03-02', '2026-03-03', '2026-03-04'], o: [1, 1, 1], h: [5, 9, 6], l: [1, 0.5, 2], c: [2, 3, 4], v: [1, 1, 1], hasVol: true }; const w2 = SM.aggregateBars(d2, 'W');
  assert.deepEqual([w2.h[0], w2.hd[0], w2.l[0], w2.ld[0], w2.d[0]], [9, '2026-03-03', 0.5, '2026-03-03', '2026-03-04']); // 봉 날짜는 마지막 거래일, 최고·최저는 실제 날짜
  assert.equal(w.indiv, null); assert.equal(w.flowUnit, 'shares');
  const m = SM.aggregateBars(data, 'M'); assert.deepEqual(m.d, ['2026-01-16', '2026-02-03']); assert.equal(m.v[0], 10000); assert.equal(m.c[1], 116);
  assert.equal(SM.aggregateBars(data, 'D'), data); // 일봉은 그대로
  // 이동평균·볼린저
  const ma = SM.chartSma([1, 2, 3, 4, 5], 3); assert.deepEqual(ma, [null, null, 2, 3, 4]);
  const bb = SM.chartBollinger([2, 4, 4, 4, 5, 5, 7, 9], 8, 2); assert.equal(bb.mid[7], 5); assert(Math.abs(bb.up[7] - 9) < 1e-9 && Math.abs(bb.lo[7] - 1) < 1e-9); // 평균 5, 모집단 표준편차 2
  assert.equal(bb.up[6], null);
  // 보이는 구간
  assert.deepEqual(SM.chartWindow(100, 30, 99), { from: 70, to: 99, count: 30 });
  assert.deepEqual(SM.chartWindow(100, 30, 10), { from: 0, to: 29, count: 30 }); // 왼쪽 끝 보정
  assert.deepEqual(SM.chartWindow(100, 500, 99), { from: 0, to: 99, count: 100 }); // 데이터보다 크게 못 늘림
  assert.equal(SM.chartWindow(100, 1, 99).count, 5); assert.deepEqual(SM.chartWindow(3, 10, 2), { from: 0, to: 2, count: 3 }); assert.equal(SM.chartWindow(100, 30, null).to, 99);
  assert.equal(SM.chartBarsForMonths('D', 6, 1000), 126); assert.equal(SM.chartBarsForMonths('W', 12, 1000), 52); assert.equal(SM.chartBarsForMonths('M', 36, 1000), 36); assert.equal(SM.chartBarsForMonths('D', 0, 777), 777); assert.equal(SM.chartBarsForMonths('M', 36, 10), 10);
  // 누적: 구간 시작부터, 빈 값은 0
  const cu = SM.chartCumulative([5, null, -2, 4, null, 1], 1, 5); assert.deepEqual(cu.cum, [0, -2, 2, 2, 3]); assert.equal(cu.any, true);
  assert.equal(SM.chartCumulative([null, null, 1], 0, 1).any, false); assert.equal(SM.chartCumulative(null, 0, 2).any, false);
  assert.deepEqual(SM.chartExtremes([5, 9, 7, 8], [1, 3, 0, 2], 0, 3), { hiIdx: 1, loIdx: 2 }); assert.deepEqual(SM.chartExtremes([5, 9, 7, 8], [1, 3, 0, 2], 2, 3), { hiIdx: 3, loIdx: 2 });
  // 눈금
  assert.deepEqual(SM.chartNiceTicks(0, 100, 4), [0, 20, 40, 60, 80, 100]); assert.deepEqual(SM.chartNiceTicks(0, 100, 2), [0, 50, 100]); assert.deepEqual(SM.chartNiceTicks(24000, 33000, 5), [24000, 26000, 28000, 30000, 32000]);
  assert(SM.chartNiceTicks(-50, 120, 2).includes(0)); assert(SM.chartNiceTicks(5, 5, 3).length >= 1);
  // 표기
  const fc = SM.chartFmtCompact; assert.equal(fc(58759000, 'shares'), '58.8M'); assert.equal(fc(-970498, 'shares'), '-970K'); assert.equal(fc(1234, 'shares'), '1K'); assert.equal(fc(999, 'shares'), '999'); assert.equal(fc(0, 'shares'), '0');
  assert.equal(fc(14215322375, 'krw'), '142억'); assert.equal(fc(-3.2e8, 'krw'), '-3.2억'); assert.equal(fc(5e7, 'krw'), '5,000만');
  // 실제 데이터 형식과 호환: 데이터셋 → 주봉·월봉에서 값이 보존됨
  const big = SM.parseOHLCV('date,open,high,low,close,volume\n' + Array.from({ length: 300 }, (_, i) => { const d = new Date(Date.UTC(2026, 0, 1 + i)); if (d.getUTCDay() % 6 === 0) return null; return `${d.toISOString().slice(0, 10)},100,${110 + (i % 7)},90,${100 + (i % 5)},1000`; }).filter(Boolean).join('\n')).data;
  const wk = SM.aggregateBars(big, 'W'), mo = SM.aggregateBars(big, 'M');
  assert.equal(wk.v.reduce((a, b) => a + b, 0), big.v.reduce((a, b) => a + b, 0)); assert.equal(mo.v.reduce((a, b) => a + b, 0), big.v.reduce((a, b) => a + b, 0)); // 거래량 합 보존
  assert.equal(Math.max(...wk.h), Math.max(...big.h)); assert.equal(Math.min(...mo.l), Math.min(...big.l)); assert(wk.d.length < big.d.length / 4 && mo.d.length <= 11);
});
t('배당 기록: 세금 자동 제안, 검증, 환율 환산, 기간·종목 합계, 정규화, 손익 보고서 연동', () => {
  const kr = SM.newStock({ name: '대한항공', code: '003490', market: 'KR' }), us = SM.newStock({ name: '애플', code: 'AAPL', market: 'US' });
  const st = SM.DEFAULT_SETTINGS(); st.fxNow = 1400;
  const d1 = SM.addDividend(kr, { date: '2026-04-20', gross: 10000 }, st); // 세금 비우면 국내 15.4% 자동
  assert.equal(d1.tax, 1540); assert.equal(d1.fx, 1);
  const d2 = SM.addDividend(kr, { date: '2025-12-20', gross: '20,000', tax: 0, note: '  결산배당  ' }, st); // 세금 직접 0
  assert.equal(d2.tax, 0); assert.equal(d2.note, '결산배당'); assert.deepEqual(kr.dividends.map((x) => x.date), ['2025-12-20', '2026-04-20']); // 날짜순
  const d3 = SM.addDividend(us, { date: '2026-05-15', gross: 10, fx: 1300 }, st); // 해외 15%, 입력 환율
  assert.equal(d3.tax, 1.5); assert.equal(d3.fx, 1300);
  assert.equal(SM.addDividend(us, { date: '2026-06-01', gross: 4 }, st).fx, 1400); // 환율 비우면 현재 환율
  // 검증
  assert.throws(() => SM.addDividend(kr, { date: '', gross: 1 }, st), /날짜/); assert.throws(() => SM.addDividend(kr, { date: '2026-01-01', gross: 0 }, st), /배당금/);
  assert.throws(() => SM.addDividend(kr, { date: '2026-01-01', gross: 100, tax: 101 }, st), /세금/); assert.throws(() => SM.addDividend(kr, { date: '2026-01-01', gross: 100, tax: -1 }, st), /세금/);
  assert.equal(kr.dividends.length, 2); // 잘못된 입력은 저장되지 않음
  // 합계(원화)
  const all = SM.dividendTotals([kr, us]);
  assert.equal(all.count, 4); assert.equal(Math.round(all.grossKRW), 10000 + 20000 + 10 * 1300 + 4 * 1400); assert.equal(Math.round(all.taxKRW), 1540 + 0 + 1.5 * 1300 + 0.6 * 1400);
  assert.equal(Math.round(all.netKRW), Math.round(all.grossKRW - all.taxKRW)); assert.equal(Math.round(all.byYear['2025']), 20000); assert.equal(Math.round(all.byYear['2026'] + all.byYear['2025']), Math.round(all.netKRW));
  assert.equal(SM.dividendTotals([kr, us], { from: '2026-01-01', to: '2026-04-30' }).count, 1); assert.equal(SM.dividendTotals([kr], { from: '2027-01-01' }).count, 0); assert.equal(SM.dividendTotals([]).netKRW, 0);
  // 삭제
  SM.removeDividend(kr, d1.id); assert.deepEqual(kr.dividends.map((x) => x.id), [d2.id]);
  // 정규화: 잘못된 항목 제거, 값 보정, 예전 데이터(배당 없음)는 빈 배열
  const ns = SM.normalizeState({ stocks: [{ id: 'a', name: 'n', dividends: [{ date: '2026-01-01', gross: 100, tax: 500 }, { date: 'x', gross: 5 }, { date: '2026-01-02', gross: -1 }, null, { date: '2025-01-01', gross: 50, tax: 5, fx: 0 }] }, { id: 'b', name: 'm' }] });
  assert.deepEqual(ns.stocks[0].dividends.map((d) => [d.date, d.gross, d.tax, d.fx]), [['2025-01-01', 50, 5, 1], ['2026-01-01', 100, 100, 1]]); assert.deepEqual(ns.stocks[1].dividends, []);
  // 손익 보고서: 종목·기간 필터를 따라감
  const state = SM.newState(); state.stocks.push(kr, us); SM.addDividend(kr, { date: '2026-04-20', gross: 10000 }, st);
  assert.equal(Math.round(SM.pnlReport(state, { group: 'all', stockId: 'all' }).div.netKRW), Math.round(SM.dividendTotals([kr, us]).netKRW));
  assert.equal(SM.pnlReport(state, { group: 'all', stockId: kr.id, from: '2026-01-01', to: '2026-12-31' }).div.count, 1);
  assert.equal(SM.pnlReport(state, { group: 'all', stockId: us.id, from: '2027-01-01' }).div.count, 0);
});
t('차트 실적: 전년 동기 대비·흑전/적전·공시일 추정·기준일까지 공시된 실적', () => {
  const Q = (ym, op, filed, extra) => Object.assign({ ym, op: op * 1e8, revenue: Math.abs(op) * 10e8, net: 0, filed }, extra || {});
  const q = [Q('2025-03', 43, '2025-05-15'), Q('2025-06', 37, '2025-08-14'), Q('2025-09', 15.75, '2025-11-14'), Q('2025-12', 15.5, '2026-03-20', { derived: true }), Q('2026-03', 51.74, '2026-05-15'), Q('2026-06', -20.71, null), Q('2026-09', 34.92, '2026-11-13'), Q('2027-03', -5, '2027-05-14'), Q('2026-12', -8, '2027-03-30')];
  const s = SM.earningsSeries(q), by = Object.fromEntries(s.map((e) => [e.ym, e]));
  assert.deepEqual(s.map((e) => e.ym), ['2025-03', '2025-06', '2025-09', '2025-12', '2026-03', '2026-06', '2026-09', '2026-12', '2027-03']); // 공시(또는 추정) 날짜순
  assert.equal(by['2025-03'].yoy.kind, 'na'); // 전년 동기 없음
  assert(Math.abs(by['2026-03'].yoy.pct - (51.74 / 43 - 1) * 100) < 1e-9);
  assert.equal(by['2026-06'].yoy.kind, 'turn_loss'); // 37 → -20.71: 흑자에서 적자로 assert(Math.abs(by['2026-09'].yoy.pct - (34.92 / 15.75 - 1) * 100) < 1e-9 && by['2026-09'].yoy.pct > 120 && by['2026-09'].yoy.pct < 123); // +122%(기저효과)
  assert.equal(by['2026-12'].yoy.kind, 'turn_loss'); assert.equal(by['2027-03'].yoy.kind, 'turn_loss'); // 15.5 → -8, 51.74 → -5
  assert.deepEqual(SM.yoyOf(10, -5), { kind: 'turn_profit' }); assert.deepEqual(SM.yoyOf(-3, -5), { kind: 'loss', better: true }); assert.deepEqual(SM.yoyOf(-8, -5), { kind: 'loss', better: false }); assert.equal(SM.yoyOf(5, 0).kind, 'na'); assert.equal(SM.yoyOf(null, 5).kind, 'na'); assert.equal(SM.yoyOf(0, 5).kind, 'pct');
  assert.equal(SM.yoyOf(0, 5).pct, -100);
  // 억원·이익률·공시일 추정
  assert.equal(Math.round(by['2026-03'].opEok * 100) / 100, 51.74); assert(Math.abs(by['2026-03'].margin - 10) < 1e-9);
  assert.equal(by['2026-06'].filedEst, true); assert.equal(by['2026-06'].at, '2026-08-14'); // 6월 말 + 45일
  assert.equal(SM.estimateFiled('2025-12'), '2026-03-31'); assert.equal(SM.estimateFiled('2026-03'), '2026-05-15'); assert.equal(SM.estimateFiled('2024-12'), '2025-03-31'); // 연간은 +90일, 윤년 2월 처리
  assert.equal(by['2025-12'].derived, true); assert.equal(by['2026-09'].filedEst, false);
  // 기준일까지 공시된 최근 실적(미래 정보 금지)
  assert.equal(SM.earningsAsOf(s, '2025-05-14'), null); assert.equal(SM.earningsAsOf(s, '2025-05-15').ym, '2025-03'); assert.equal(SM.earningsAsOf(s, '2026-11-12').ym, '2026-06'); assert.equal(SM.earningsAsOf(s, '2026-11-13').ym, '2026-09'); assert.equal(SM.earningsAsOf(s, '2030-01-01').ym, '2027-03'); assert.equal(SM.earningsAsOf([], '2026-01-01'), null); assert.equal(SM.earningsAsOf(null, '2026-01-01'), null);
  // 표기
  assert.equal(SM.chartFmtEok(3492), '3,492억'); assert.equal(SM.chartFmtEok(12345), '1.2조'); assert.equal(SM.chartFmtEok(-2071), '-2,071억'); assert.equal(SM.chartFmtEok(123456), '12조'); assert.equal(SM.chartYoyText({ kind: 'pct', pct: 121.7 }), '+122%'); assert.equal(SM.chartYoyText({ kind: 'pct', pct: -6.04 }), '-6.0%'); assert.equal(SM.chartYoyText({ kind: 'turn_profit' }), '흑자전환'); assert.equal(SM.chartYoyText({ kind: 'loss', better: false }), '적자 확대');
  // 증감(억원)·부채: 전년이 적자·0이어도 증감액은 항상 계산, 부채비율 = 부채 ÷ 자본
  { const B = (ym, op, liab, equity) => ({ ym, op: op * 1e8, revenue: 1e10, net: 0, filed: ym + '-28', liab: liab == null ? undefined : liab * 1e8, equity: equity == null ? undefined : equity * 1e8 });
    const e = SM.earningsSeries([B('2025-03', -10, 1000, 500), B('2026-03', 30, 1500, 500), B('2025-06', 0, 800, 400), B('2026-06', 20, null, null)]), m = Object.fromEntries(e.map((x) => [x.ym, x]));
    assert.equal(m['2025-03'].dOpEok, null); assert.equal(m['2026-03'].dOpEok, 40); assert.equal(m['2026-03'].yoy.kind, 'turn_profit'); // 증가율은 못 쓰는 경우에도 증감액은 있음
    assert.equal(m['2026-06'].dOpEok, 20); assert.equal(m['2026-06'].yoy.kind, 'na');
    assert.equal(m['2026-03'].dLiabEok, 500); assert.equal(Math.round(m['2026-03'].liabPct), 50); assert.equal(m['2026-03'].debtRatio, 300); assert.equal(m['2026-06'].liabEok, null); assert.equal(m['2026-06'].dLiabEok, null); assert.equal(m['2026-06'].debtRatio, null);
    // 0 맞춘 분리: 두 계열이 같은 0 높이를 공유하고 값이 패널 안(0~1)에 들어감 / 같은 눈금: 눈금 하나
    const A = [1916, -5772, 863], L = [163427, -46483, 5200], pos = (v, z, sc) => z - v / sc;
    const zr = SM.chgScale([A, L], 'zero'); assert.equal(zr.scale.length, 2); assert(zr.z >= 0.15 && zr.z <= 0.85);
    for (const [arr, k] of [[A, 0], [L, 1]]) for (const v of arr) { const y = pos(v, zr.z, zr.scale[k]); assert(y > 0 && y < 1, `${v} → ${y}`); }
    assert.notEqual(zr.scale[0], zr.scale[1]); // 각자의 눈금
    const sm = SM.chgScale([A, L], 'same'); assert.equal(sm.scale[0], sm.scale[1]); for (const v of A.concat(L)) { const y = pos(v, sm.z, sm.scale[0]); assert(y > 0 && y < 1); }
    assert.deepEqual(SM.chgScale([], 'zero').scale, []); assert.deepEqual(SM.chgScale([[], [NaN]], 'zero').scale, []); const one = SM.chgScale([[5, 3]], 'zero'); assert(one.z === 0.85 && one.scale.length === 1); // 전부 양수여도 0이 아래 끝에 붙지 않음
  }
  // 잘못된 입력은 무시
  assert.deepEqual(SM.earningsSeries([null, { ym: 'x', op: 1 }, { ym: '2026-03' }, { ym: '2026-03', op: NaN }]), []); assert.deepEqual(SM.earningsSeries(null), []);
  // 날짜 위치 찾기
  const ds = ['2026-01-02', '2026-01-05', '2026-01-06']; assert.equal(SM.chartFirstIdx(ds, '2026-01-03'), 1); assert.equal(SM.chartFirstIdx(ds, '2026-01-02'), 0); assert.equal(SM.chartFirstIdx(ds, '2026-02-01'), -1); assert.equal(SM.chartFirstIdx(ds, '2025-12-01'), 0);
});
t('주문 수량 맞추기: 백테스트 = 가상 계좌 = 모의 주문(분할 익절·칸 배분·한도)', () => {
  const BT = require('../tools/bot.js'), S0 = SM.DEFAULT_SETTINGS(), R = SM.ratesOf(S0, 'KR'), days = Array.from({ length: 160 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
  const L = (ty, o) => { const x = { type: ty }; SM.COND_DEFS[ty].params.forEach((q) => { x[q.k] = q.def; }); return Object.assign(x, o || {}); };
  const mkCfg = (exits, o) => { const c = SM.blankCfg(), e = [L('vol', { n: 5000000 })], x = exits.map(([ty, p]) => L(ty, p)); Object.assign(c, { qtyMode: 'shares', qty: 11, maxLots: 1, growth: 1, fill: 'nextOpen' }, o); c.entries = { mode: 'AND', conds: e, expr: { op: 'AND', items: e } }; c.exits = { mode: 'OR', conds: x, expr: { op: 'OR', items: x } }; return c; };
  const wave = (k) => { const d = { d: days.slice(), o: [], h: [], l: [], c: [], v: [], hasVol: true, hasHL: true }; days.forEach((_, i) => { const c = Math.round(9000 + k * 700 + 1800 * Math.sin((i + k * 7) / 9) + 13 * ((i * 7 + k) % 5)), o = Math.round(c * (1 + (((i * 3 + k) % 7) - 3) / 400)); d.c.push(c); d.o.push(o); d.h.push(Math.max(o, c)); d.l.push(Math.min(o, c)); d.v.push((i + k * 5) % 37 === 3 ? 6000000 : 2000000); }); return d; };
  const U = new Map(Array.from({ length: 12 }, (_, k) => [String(100000 + k), wave(k)])), EX = [['tpPart', { pct: 8, part: 30 }], ['trail', { pct: 9 }]], cfg = mkCfg(EX);
  /* ① 순번 하나: 신호의 수량 = 엔진 수량, 한 번 판 뒤·1주뿐일 때·전부 파는 신호가 있을 때는 없음 */
  const up = { d: days.slice(0, 5), c: [100, 104, 108, 109, 110] }, sg = (lot, ex) => { const lots = [Object.assign({ date: days[0], qty: 11, price: 100 }, lot)]; return SM.sellQtyOf(SM.exitSignalsAt(up, mkCfg(ex || EX), lots), lots); };
  assert.deepEqual(sg({}), { qty: 3, take: [[days[0], 3, 1]] }); assert.equal(sg({ partDone: true }).qty, 0); assert.equal(sg({ qty: 1 }).qty, 0); assert.deepEqual(sg({}, EX.concat([['tp', { pct: 9 }]])), { qty: 11, take: [[days[0], 11]] });
  /* ② 종목마다: 백테스트 매매 = 가상 계좌 체결(날짜·수량·이유) */
  let parts = 0; const only = (code) => new Map([[code, U.get(code)]]);
  for (const [code, d] of U) {
    const r = SM.runBacktest(d, Object.assign({}, cfg, { from: '', to: '' }), S0), a = SM.paNew({ cfg, start: days[0], cash: 1e9, per: 0, slip: 0 }); SM.paStep(a, only(code), S0, { end: days[159] });
    const bt = r.trades.map((x) => [x.buyDate, x.sellDate, x.qty, x.reason]).sort(), last = {}, pa = []; a.fills.filter((f) => f.st === 'ok').forEach((f) => { if (f.side === 'B') last.b = f.d; else pa.push([last.b, f.d, f.qty, f.why]); });
    assert.ok(bt.length > 1); assert.deepEqual(pa.sort(), bt, code); parts += bt.filter((x) => x[3] === '분할 익절').length;
    assert.deepEqual((a.pos[code] ? a.pos[code].lots : []).map((l) => [l.date, l.qty, !!l.partDone]), r.openLots.map((l) => [l.date, l.qty, !!l.partDone]));
  }
  assert.ok(parts > 10, String(parts));
  /* ③ 한 자금·5칸: 날마다 가상 계좌 주문 = 모의 주문(코드·방향·수량). 모의 계좌에는 5억 원이 있고 그중 1,000만 원만 굴림 */
  const names = new Map(), pa = SM.paNew({ sid: 's1', cfg, start: days[0], cash: 1e7, slots: 5 }), bot = BT.newBot(), ctl = BT.ctlOf({ strats: [{ sid: 's1', cfg }], slots: 5, fund: 1e7, maxOrders: 30, maxDayAmt: 1e8, buyCap: 29 }), k0 = (o) => o.code + '|' + o.side + '|' + o.qty; let cash = 5e8, n = 0, pn = 0;
  const cutTo = (i) => new Map([...U].map(([c, d]) => [c, Object.assign({}, d, { d: d.d.slice(0, i + 1), o: d.o.slice(0, i + 1), h: d.h.slice(0, i + 1), l: d.l.slice(0, i + 1), c: d.c.slice(0, i + 1), v: d.v.slice(0, i + 1) })]));
  for (let i = 0; i < 160; i++) {
    const u = cutTo(i), rows = [], prev = bot.plan ? bot.plan.orders : [];
    SM.paStep(pa, u, S0, { end: days[i] });
    /* 체결은 가상 계좌의 그날 체결 수량을 따름(돈을 거의 다 쓴 날 시가가 뛰면 가상 계좌는 현금만큼 줄여 삼 — 계획 수량은 같음) */
    prev.slice().sort((x, y) => (x.side === y.side ? 0 : x.side === 'S' ? -1 : 1)).forEach((o, j) => { const no = i + '-' + j, fq = pa.fills.filter((f) => f.d === days[i] && f.code === o.code && f.side === o.side && f.st === 'ok').reduce((t0, f) => t0 + f.qty, 0), px = U.get(o.code).o[i] * (o.side === 'B' ? 1.002 : 0.998); bot.log.push({ d: days[i], side: o.side, code: o.code, name: o.name, qty: o.qty, sid: o.sid, take: o.take, odno: no, st: 'sent', fillQty: 0 }); cash += o.side === 'B' ? -fq * px * (1 + R.buyFee / 100) : fq * px * (1 - (R.sellFee + R.sellTax) / 100); const h = Math.floor(fq / 2); if (h) BT.applyOrders(bot, [{ d: days[i], odno: no, qty: h, px }]); if (fq) rows.push({ d: days[i], odno: no, qty: fq, px }); }); BT.applyOrders(bot, rows); // 절반씩 나눠 체결돼도 같은 결과
    const mv = SM.valueOn({ pos: bot.pos }, u, days[i]), eq = BT.equityOf(bot, ctl, { cash: { tot: cash + mv } }), pl = BT.makePlan(bot, ctl, u, names, 5e8, S0, '', eq); bot.plan = pl;
    assert.deepEqual(pl.orders.map(k0), pa.pend.map(k0), days[i]); assert.equal(pl.cuts.length, 0); n += pl.orders.length; pn += pl.orders.filter((o) => o.take).length;
  }
  assert.ok(n > 40 && pn > 5, n + '/' + pn); assert.ok(bot.base.fund === 1e7 && bot.base.tot === 5e8);
  /* ④ 안전 한도는 줄이기만 하고, 줄였다고 알림. 굴릴 돈을 바꾸면 그날부터 다시 셈 */
  const day = days.findIndex((_, i) => i > 0 && [...U.values()].filter((d) => d.v[i] > 5000000).length >= 1), u = cutTo(day), b0 = BT.newBot(), full = BT.makePlan(b0, ctl, u, names, 5e8, S0, '', 1e7), lim = BT.makePlan(b0, Object.assign({}, ctl, { maxDayAmt: 5e5, buyCap: 3 }), u, names, 5e8, S0, '', 1e7);
  assert.equal(full.orders[0].qty, Math.floor(2e6 / full.orders[0].close)); assert.ok(lim.orders[0].qty < full.orders[0].qty && /하루 총액 한도/.test(lim.orders[0].cut) && lim.cuts.length >= 1); assert.equal(BT.makePlan(b0, Object.assign({}, ctl, { maxOrders: 0 }), u, names, 5e8, S0, '', 1e7).orders.length, 0);
  const b1 = BT.newBot(); assert.equal(BT.equityOf(b1, ctl, { cash: { tot: 5e8 } }), 1e7); assert.equal(BT.equityOf(b1, ctl, { cash: { tot: 4.99e8 } }), 9e6); assert.equal(BT.equityOf(b1, Object.assign({}, ctl, { fund: 2e7 }), { cash: { tot: 4.99e8 } }), 2e7); assert.equal(BT.equityOf(b1, Object.assign({}, ctl, { fund: 0 }), { cash: { tot: 4.99e8 } }), 4.99e8); assert.equal(BT.equityOf(b1, ctl, {}), 0);
  const b2 = BT.newBot(); BT.safety(b2, ctl, { hold: [], cash: { tot: 5e8 } }, '2026-02-03'); assert.ok(/하루 손실/.test(BT.safety(b2, ctl, { hold: [], cash: { tot: 5e8 - 9e5 } }, '2026-02-04').reason)); // 손실 한도도 굴리는 돈 기준(5억 기준이면 -0.18%라 안 걸림)
  /* 내 매매 기록: 일부 판 순번은 분할 익절 신호를 다시 내지 않음 */
  assert.equal(sg({ qty: 8, partDone: true }).qty, 0);
});
t('새 조건: N일 전 기준(ago), 상대강도(rs), ATR 손절·목표·트레일링, 분할 익절(tpPart)', () => {
  const px = []; for (let i = 0; i < 80; i++) px.push(100 + i * 1.5 + (i % 5) * 2); for (let i = 0; i < 30; i++) px.push(px[px.length - 1] * 0.97);
  const d = { d: [], o: px.slice(), h: px.map((x) => x * 1.01), l: px.map((x) => x * 0.99), c: px.slice(), v: px.map(() => 1000), hasVol: true, hasHL: true }, dt = new Date('2025-01-01'); px.forEach(() => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); });
  const L = (t, o) => { const x = { type: t }; SM.COND_DEFS[t].params.forEach((q) => { x[q.k] = q.def; }); return Object.assign(x, o || {}); };
  const mk = (exits) => { const c = SM.blankCfg(); Object.assign(c, { qtyMode: 'shares', qty: 10, maxLots: 1, growth: 1, fill: 'nextOpen' }); const e = [L('vol', { n: 1 })]; c.entries = { mode: 'AND', conds: e, expr: { op: 'AND', items: e } }; const x = exits.map(([t, o]) => L(t, o)); c.exits = { mode: 'OR', conds: x, expr: { op: 'OR', items: x } }; return c; };
  // 분할 익절: 첫 매도는 절반(5주)·이유 ‘분할 익절’, 나머지 5주는 트레일링으로
  let r = SM.runBacktest(d, mk([['tpPart', { pct: 10, part: 50 }], ['trail', { pct: 8 }]]), S);
  assert.equal(r.trades[0].reason, '분할 익절'); assert.equal(r.trades[0].qty, 5); assert.equal(r.trades[1].qty, 5); assert.equal(r.trades[1].buyDate, r.trades[0].buyDate);
  // ATR 목표·손절·트레일링
  assert.equal(SM.runBacktest(d, mk([['atrTarget', { n: 14, k: 3 }]]), S).trades[0].reason, '변동성 목표');
  assert.equal(SM.runBacktest(d, mk([['atrStop', { n: 14, k: 2 }]]), S).trades[0].reason, '변동성 손절');
  assert.equal(SM.runBacktest(d, mk([['atrTrail', { n: 14, k: 3 }]]), S).trades[0].reason, '변동성 트레일링');
  // N일 전: 어제 조건 = 오늘 조건을 하루 민 것
  const today = SM.signalStats(d, { expr: { op: 'AND', items: [{ type: 'change', op: 'lte', v: -2 }] } }).leaves[0].days, yday = SM.signalStats(d, { expr: { op: 'AND', items: [{ type: 'change', op: 'lte', v: -2, ago: 1 }] } }).leaves[0].days;
  assert(Math.abs(today - yday) <= 1, today + ' vs ' + yday);
  // 상대강도: 지수보다 많이 오르면 참, 지수 자료가 없으면 실행 오류 안내
  const keep = SM.market.KOSPI; SM.market.KOSPI = { d: d.d.slice(), c: px.map((_, i) => 100 + i * 0.2) };
  assert(SM.signalStats(d, { expr: { op: 'AND', items: [{ type: 'rs', idx: 'KOSPI', n: 20, op: 'gte', v: 10 }] } }).leaves[0].days > 20);
  { // 상대강도 선(종목÷지수): 지수는 그대로·종목은 오르면 ‘평균 위’·‘신고가’가 많고 ‘평균 아래’는 적음 · 지금 상대강도(%p)
    const flat = { d: d.d.slice(), c: px.map(() => 100) }; SM.market.KOSPI = flat;
    const days = (mode) => SM.signalStats(d, { expr: { op: 'AND', items: [{ type: 'rsLine', idx: 'KOSPI', mode, n: 20 }] } }).leaves[0].days;
    const up = px.filter((c, i) => i > 0 && c > px[i - 1]).length > px.length / 2; // 시험 자료가 대체로 오르는지
    if (up) assert(days('above') > days('below')); assert(days('high') > 0 && days('high') <= days('above') + days('below') + 1);
    const n = d.c.length - 1, exp = (d.c[n] / d.c[n - 20] - 1) * 100; assert(Math.abs(SM.rsNow(d, 'KOSPI', 20) - exp) < 1e-9); SM.market.KOSPI = undefined; assert.equal(SM.rsNow(d, 'KOSPI', 20), null);
  }
  SM.market.KOSPI = undefined; const c2 = mk([['holdDays', { n: 5 }]]); c2.entries.expr.items.push(L('rs')); c2.entries.conds = SM.exprLeaves(c2.entries.expr);
  assert(/시장 지수 데이터가 없습니다/.test(SM.runBacktest(d, c2, S).error || '')); SM.market.KOSPI = keep;
});
t('검증용 종목군: 우선주·스팩·리츠·ETF 제외, 시장별 상위 N', () => {
  const U = require('../tools/universe.js'), st = { updatedAt: 'x', stocks: [['005930', '삼성전자', 'P', 's'], ['005935', '삼성전자우', 'P', 's'], ['069500', 'KODEX 200', 'P', 'e'], ['123450', '하나스팩10호', 'Q', 's'], ['330590', '롯데리츠', 'P', 's'], ['000660', 'SK하이닉스', 'P', 's'], ['196170', '알테오젠', 'Q', 's']] };
  const u = U.buildUniverse(st, { kospi: 1, kosdaq: 5 }); assert.deepEqual(u.stocks.map((x) => x.code), ['005930', '196170']); assert.deepEqual(u.counts, { kospi: 1, kosdaq: 1 });
});
t('검증 도구: 채점·부트스트랩(같은 씨앗이면 같은 값)·워크포워드·포트폴리오', () => {
  const RS = require('../tools/research.js');
  const mkData = (seed) => { let x = 100, r = seed; const d = { d: [], o: [], h: [], l: [], c: [], v: [], hasVol: true, hasHL: true }, dt = new Date('2019-01-02'); for (let i = 0; i < 900; i++) { r = (r * 1103515245 + 12345) % 2147483648; x *= 1 + ((r / 2147483648) - 0.48) * 0.04; d.d.push(dt.toISOString().slice(0, 10)); d.o.push(x); d.h.push(x * 1.01); d.l.push(x * 0.99); d.c.push(x); d.v.push(1000); dt.setDate(dt.getDate() + (dt.getDay() === 5 ? 3 : 1)); } return d; };
  const stocks = [1, 2, 3, 4, 5].map((k) => ({ code: '00000' + k, name: 'T' + k, data: mkData(k * 7) }));
  const L = (t, o) => { const x = { type: t }; SM.COND_DEFS[t].params.forEach((q) => { x[q.k] = q.def; }); return Object.assign(x, o || {}); };
  const mk = (pct) => { const c = SM.blankCfg(); Object.assign(c, { qtyMode: 'amount', qty: 200000, maxLots: 1, growth: 1, fill: 'nextOpen', maxInvest: 2000000 }); const e = [L('change', { op: 'lte', v: -pct })]; c.entries = { mode: 'AND', conds: e, expr: { op: 'AND', items: e } }; const x = [L('holdDays', { n: 5 })]; c.exits = { mode: 'OR', conds: x, expr: { op: 'OR', items: x } }; return c; };
  const ev = RS.evaluate(mk(1), stocks); assert(ev.n > 20 && ev.per.length === 5 && isFinite(ev.y));
  const b1 = RS.bootstrap(ev.per, { seed: 3, iters: 300 }), b2 = RS.bootstrap(ev.per, { seed: 3, iters: 300 }); assert.deepEqual(b1, b2); assert(b1.lo <= b1.mid && b1.mid <= b1.hi);
  const w = RS.walkForward([{ id: 'a', cfg: mk(1) }, { id: 'b', cfg: mk(2) }], stocks, { train: 1, minTrades: 1 }); assert(w.rows.length >= 1 && w.rows.every((r) => ['a', 'b'].includes(r.pick) && r.year >= 2020));
  const pf = RS.portfolio(mk(1), stocks, { capital: 1000000, max: 2, qty: 300000 }); assert(!pf.error && pf.accepted > 0 && pf.mddPct <= 0 && pf.rejected.count >= 0);
  // 데이터 만들기: 시세 + 수급 열 합치기
  const px = ['date,open,high,low,close,volume'].concat(Array.from({ length: 12 }, (_, i) => `2025-01-${String(i + 2).padStart(2, '0')},${10 + i},${11 + i},${9 + i},${10 + i},100`)).join('\n'), d = RS.buildData(px, 'date,frgn,inst,indiv\n2025-01-03,5,-3,-2'); assert(d && d.frgn && d.frgn[1] === 5, '수급 열');
});
t('전략 따라하기: 시작일부터 한 계좌로 시뮬레이션 → 보유·내일 매도·내일 매수(한도 적용)', () => {
  const mkData = (seed) => { let x = 100, r = seed; const d = { d: [], o: [], h: [], l: [], c: [], v: [], hasVol: true, hasHL: true }, dt = new Date('2025-01-02'); for (let i = 0; i < 300; i++) { r = (r * 1103515245 + 12345) % 2147483648; x *= 1 + ((r / 2147483648) - 0.48) * 0.04; d.d.push(dt.toISOString().slice(0, 10)); d.o.push(x); d.h.push(x * 1.01); d.l.push(x * 0.99); d.c.push(x); d.v.push(1000); dt.setDate(dt.getDate() + (dt.getDay() === 5 ? 3 : 1)); } return d; };
  const items = [1, 2, 3, 4].map((k) => ({ code: '00000' + k, name: 'T' + k, data: mkData(k * 11) })), start = items[0].data.d[150];
  const L = (t, o) => { const x = { type: t }; SM.COND_DEFS[t].params.forEach((q) => { x[q.k] = q.def; }); return Object.assign(x, o || {}); };
  const c = SM.blankCfg(); Object.assign(c, { qtyMode: 'amount', qty: 200000, maxLots: 1, growth: 1, fill: 'nextOpen', maxInvest: 2000000 }); const e = [L('vol', { n: 1 })]; c.entries = { mode: 'AND', conds: e, expr: { op: 'AND', items: e } }; const x = [L('holdDays', { n: 7 })]; c.exits = { mode: 'OR', conds: x, expr: { op: 'OR', items: x } };
  const r = SM.followPlan(items, c, { start, capital: 2500000, maxStocks: 2, perStock: 0, qty: 1000000 }, S);
  assert(!r.error, r.error); assert(r.positions.every((p) => p.buyDate >= start), '시작일 이전 매수 없음'); assert(r.holdings.length <= 2, '동시 보유 2종목');
  assert(Math.abs(r.value - (r.cash + r.positions.filter((p) => p.open).reduce((a, p) => a + p.cost, 0) + r.holdings.reduce((a, h) => a + h.value - h.cost, 0))) < 1, '평가 = 현금 + 보유 평가');
  assert(r.positions[0].qty * r.positions[0].price <= 1000000 * 1.01, '1회 매수 금액 적용');
  assert(r.buys.every((b) => Array.isArray(b.blocked)) && r.sells.every((s2) => s2.qty > 0 && s2.why));
  assert.equal(SM.followPlan(items, c, { start: '2099-01-01' }, S).error.includes('자료가 없습니다'), true);
});
t('상승 추세면 기간이 지나도 계속 보유(holdDays.up), 하락 추세면 기간대로 매도 + 1회 매수 금액 바꾸기', () => {
  const px = []; for (let i = 0; i < 60; i++) px.push(100 + i * 1.2); for (let i = 0; i < 60; i++) px.push(px[px.length - 1] - i * 0.8 - 1);
  const d = { d: [], o: px.slice(), h: px.map((x) => x * 1.01), l: px.map((x) => x * 0.99), c: px.slice(), v: px.map(() => 1000), hasVol: true, hasHL: true }, dt = new Date('2025-01-01'); px.forEach(() => { d.d.push(dt.toISOString().slice(0, 10)); dt.setDate(dt.getDate() + 1); });
  const L = (t, o) => { const x = { type: t }; SM.COND_DEFS[t].params.forEach((q) => { x[q.k] = q.def; }); return Object.assign(x, o || {}); };
  const mk = (up) => { const c = SM.blankCfg(); Object.assign(c, { qtyMode: 'shares', qty: 10, maxLots: 1, growth: 1, fill: 'nextOpen', from: d.d[25] }); const e = [L('vol', { n: 1 })]; c.entries = { mode: 'AND', conds: e, expr: { op: 'AND', items: e } }; const x = [L('holdDays', { n: 10, up })]; c.exits = { mode: 'OR', conds: x, expr: { op: 'OR', items: x } }; return c; };
  const a = SM.runBacktest(d, mk(0), S).trades, b = SM.runBacktest(d, mk(20), S).trades;
  assert.equal(a[0].days, 11); assert(b[0].days > 25, '상승 추세에서는 기간이 지나도 보유: ' + b[0].days); assert.equal(b[1].days, 11, '하락 추세가 되면 기간대로 매도');
  const e1 = SM.EXAMPLES.find((x2) => x2.id === 'wp-rsi2').mk(), hd = SM.exprLeaves(SM.exprOf(e1.exits)).find((x2) => x2.type === 'holdDays'); assert(hd.up > 0, '기본 전략에 상승 추세 보유가 적용됨');
  const amt = SM.withBuyAmount({ qtyMode: 'amount', qty: 200000, maxInvest: 2000000, rules: [{ qty: 600000 }] }, 1000000); assert.equal(amt.qty, 1000000); assert.equal(amt.maxInvest, 10000000); assert.equal(amt.rules[0].qty, 3000000);
  assert.equal(SM.withBuyAmount({ qtyMode: 'shares', qty: 10 }, 1000000).qty, 10);
  const st = SM.normalizeState({ stratLimits: { 'seed-k-bb': { budget: '3000000', per: -5, qty: 'x' }, bad: 3 }, settings: { candSid: 'seed-k-bb' } }); assert.deepEqual(st.stratLimits, { 'seed-k-bb': { budget: 3000000, per: 0, qty: 0 } }); assert.equal(st.settings.candSid, 'seed-k-bb');
});
t('하락 추세 아님(trendOk): 60일선이 내려가고 종가가 아래면 거짓, 20일 저점 대비 +5% 반등한 양봉이면 참, 상승 추세면 참', () => {
  const px = []; for (let i = 0; i < 100; i++) px.push(200 - i); px.push(103, 108); // 100일 하락 뒤 이틀 반등(저점 101 → 108, +7%)
  const d = { d: px.map((_, i) => new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString().slice(0, 10)), o: px.map((c, i) => (i >= 100 ? c - 2 : c + 1)), h: px.map((c) => c + 2), l: px.map((c) => c - 1), c: px.slice(), v: px.map(() => 1000), hasVol: true, hasHL: true };
  const L = { type: 'trendOk', n: 60, k: 5, reb: 'low', m: 20, pct: 5 };
  const cfg = SM.blankCfg(); Object.assign(cfg, { qtyMode: 'shares', qty: 1, maxLots: 1 }); cfg.entries = { mode: 'AND', conds: [L], expr: { op: 'AND', items: [L] } };
  const at = (i) => SM.entrySignalsAt(d, cfg, i).length > 0;
  assert.equal(at(95), false, '하락 추세 중'); assert.equal(at(100), false, '반등 +2%로는 부족'); assert.equal(at(101), true, '저점 대비 +7% 양봉');
  const up = { d: d.d, o: d.d.map((_, i) => 100 + i), h: d.d.map((_, i) => 102 + i), l: d.d.map((_, i) => 99 + i), c: d.d.map((_, i) => 101 + i), v: d.v, hasVol: true, hasHL: true };
  assert.equal(SM.entrySignalsAt(up, cfg, 90).length > 0, true, '상승 추세는 그대로 삼');
  for (const e of SM.EXAMPLES) { const c = e.mk(); assert.equal(c.trendMig, 1); if (e.id === 'k-dip5') { assert(!SM.exprLeaves(SM.exprOf(c.entries)).some((x) => x.type === 'trendOk'), '5일 급락은 하락 추세 조건 없음'); continue; } assert(SM.exprLeaves(SM.exprOf(c.entries)).some((x) => x.type === 'trendOk'), e.id); (c.rules || []).forEach((r) => assert(SM.exprLeaves(SM.exprOf(r)).some((x) => x.type === 'trendOk'), e.id + ' 규칙')); }
});
t('장중 자동 갱신: 장 시간(한국시간 평일 08:55~15:45) 판별, 오늘 봉 병합은 원본을 바꾸지 않고 마지막 봉 교체·새 봉 추가', () => {
  const D = SM.data, kst = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h - 9, mi); // 한국시간 → UTC ms
  assert.equal(D.marketWindow(kst(2026, 12, 7, 9, 0)), true, '월요일 09:00'); assert.equal(D.marketWindow(kst(2026, 12, 7, 15, 40)), true); assert.equal(D.marketWindow(kst(2026, 12, 7, 15, 50)), false, '마감 뒤');
  assert.equal(D.marketWindow(kst(2026, 12, 7, 8, 30)), false, '개장 전'); assert.equal(D.marketWindow(kst(2026, 12, 5, 10, 0)), false, '토요일'); assert.equal(D.marketWindow(kst(2026, 12, 6, 10, 0)), false, '일요일');
  const data = { d: ['2026-12-03', '2026-12-04'], o: [100, 101], h: [102, 103], l: [99, 100], c: [101, 102], v: [10, 20], frgn: [1, 2] };
  const same = D.withLiveBar(data, '2026-12-04,101,110,100,108,35'); assert.equal(same.c[1], 108); assert.equal(same.h[1], 110); assert.equal(same.v[1], 35); assert.equal(same.d.length, 2); assert.equal(data.c[1], 102, '원본은 그대로'); assert.equal(same.live, '2026-12-04');
  const add = D.withLiveBar(data, '2026-12-07,102,105,101,104,7'); assert.equal(add.d.length, 3); assert.equal(add.d[2], '2026-12-07'); assert.equal(add.c[2], 104); assert.equal(add.frgn.length, 3); assert.equal(add.frgn[2], null, '수급은 비어 있음'); assert.equal(data.d.length, 2);
  assert.equal(D.withLiveBar(data, '2026-12-02,1,1,1,1,1'), data, '과거 날짜는 무시'); assert.equal(D.withLiveBar(data, '2026-12-07,0,0,0,0,0'), data, '값이 없으면 무시');
  assert.equal(SM.DEFAULT_SETTINGS().liveOn, true); assert.equal(SM.normalizeState({ settings: { liveOn: false, liveSec: 7 } }).settings.liveOn, false); assert.equal(SM.normalizeState({ settings: { liveSec: 7 } }).settings.liveSec, 30, '허용 값이 아니면 30초'); assert.equal(SM.normalizeState({ settings: { liveSec: 60 } }).settings.liveSec, 60);
});
t('버전 비교', () => {
  assert.equal(SM.compareVersions('1.10.0', '1.9.9'), 1);
  assert.equal(SM.compareVersions('1.2.0', '1.2.0'), 0);
  assert.equal(SM.compareVersions('1.2.0', '1.2.1'), -1);
  assert.equal(SM.compareVersions('2.0', '1.9.9'), 1);
});

// 비동기 시험(중계 서버 호출)
(async () => {
  try {
    const mock = (body, ok = true, status = 200) => async () => ({ ok, status, json: async () => body });
    const r = await SM.data.fetchQuotes('https://q.dev/', ['005930', 'bad', '000660'], { fetch: mock({ ok: true, at: 'x', quotes: [{ code: '005930', price: 191100 }, { code: '000660', price: 0 }], failed: ['000660'] }) });
    assert.deepEqual(Object.keys(r.quotes), ['005930']); assert.deepEqual(r.failed, ['000660']);
    await assert.rejects(SM.data.fetchQuotes('https://q.dev', ['005930'], { fetch: mock({ ok: false, error: '허용되지 않은 주소입니다' }, false, 403) }), /허용되지 않은/);
    await assert.rejects(SM.data.fetchQuotes('https://q.dev', ['005930'], { fetch: async () => { throw new Error('net'); } }), /연결하지 못했/);
    let url = ''; await SM.data.fetchQuotes('https://q.dev/', ['005930', '000660'], { fetch: async (u) => { url = u; return { ok: true, status: 200, json: async () => ({ ok: true, quotes: [], failed: [] }) }; } });
    assert.equal(url, 'https://q.dev/?codes=005930%2C000660');
    console.log('✓ 실시간 현재가: 중계 서버 응답 정리·오류 메시지·요청 주소');
  } catch (e) { console.log('✗ 실시간 현재가 서버 호출', e.message); process.exitCode = 1; }
  try {
    const D = SM.data, C = require('../tools/collect.js');
    const head = 'date,open,high,low,close,volume', mk = (n, start = 1) => Array.from({ length: n }, (_, i) => `2026-10-${String(start + i).padStart(2, '0')},${100 + i},${110 + i},${90 + i},${105 + i},${1000 + i}`);
    const repoText = head + '\n' + mk(25).join('\n') + '\n';
    // 수집기와 앱의 지문이 같아야 함
    assert.equal(D.fnv('2026-10-01,1,2'), C.fnv('2026-10-01,1,2'));
    const part = C.recentPart(repoText, 10); assert.equal(part.from, '2026-10-16'); assert.equal(part.n, 15); assert.equal(part.rows.length, 10);
    // 저장본(앞부분 같음, 끝 2일 옛값·하루 모자람) + 최근분 → 저장소와 똑같은 표
    const local = head + '\n' + mk(22).map((l, i) => (i >= 20 ? l.replace(/,1\d{3}$/, ',1') : l)).join('\n') + '\n';
    assert.equal(D.applyRecent(local, part), repoText);
    // 과거 값이 바뀌었으면(분할·수정) null → 전체 다시 받기
    assert.equal(D.applyRecent(local.replace('2026-10-03,102', '2026-10-03,51'), part), null);
    assert.equal(D.applyRecent(head + '\n' + mk(5).join('\n'), part), null); // 너무 짧음
    // 내려받기 흐름: 처음 전체 → 저장 → 다음엔 recent.json 만
    const calls = []; const files = { 'data/recent.json': { v: 1, at: 'x', files: { 'prices/005930.csv': part } }, 'data/prices/005930.csv': repoText };
    const of = global.fetch; global.fetch = async (u) => { const p = String(u).split('?')[0]; calls.push(p); const b = files[p]; return b == null ? { ok: false, status: 404 } : { ok: true, status: 200, json: async () => b, text: async () => b }; };
    try {
      D.clear(); D.store._mem.clear();
      assert.equal(await D.pricesCsv('005930'), repoText); assert.deepEqual(calls, ['data/recent.json', 'data/prices/005930.csv']);
      D.clear(); calls.length = 0; assert.equal(await D.pricesCsv('005930'), repoText); assert.deepEqual(calls, ['data/recent.json'], '두 번째는 최근분만');
      // 저장소가 하루 늘어남
      const repo2 = head + '\n' + mk(26).join('\n') + '\n'; files['data/recent.json'] = { v: 1, at: 'y', files: { 'prices/005930.csv': C.recentPart(repo2, 10) } };
      D.clear(); calls.length = 0; assert.equal(await D.pricesCsv('005930'), repo2); assert.deepEqual(calls, ['data/recent.json']);
      // 인터넷 끊김 → 저장본으로
      delete files['data/recent.json']; D.clear(); calls.length = 0; assert.equal(await D.pricesCsv('005930'), repo2);
    } finally { global.fetch = of; D.clear(); }
    // 장 마감이 지난 가장 최근 평일, 시세 서버 일봉 덧붙이기(확정만, 마지막 날짜 이후만)
    const kst = (y, m, d, h, mi) => Date.UTC(y, m - 1, d, h - 9, mi);
    assert.equal(D.closedDay(kst(2026, 11, 30, 15, 0)), '2026-11-27'); assert.equal(D.closedDay(kst(2026, 11, 30, 15, 45)), '2026-11-30'); assert.equal(D.closedDay(kst(2026, 11, 29, 12, 0)), '2026-11-27');
    const t2 = D.appendBars('h\n2026-11-27,1\n', [{ d: '2026-11-27', line: '2026-11-27,9', final: true }, { d: '2026-11-30', line: '2026-11-30,2', final: true }, { d: '2026-12-01', line: '2026-12-01,3', final: false }, { d: '2026-12-02', line: 'bad', final: true }]);
    assert.equal(t2, 'h\n2026-11-27,1\n2026-11-30,2\n');
    let bu = []; const bars = await D.fetchBars('https://q.dev/', Array.from({ length: 25 }, (_, i) => String(100000 + i)), { fetch: async (u) => { bu.push(u); return { ok: true, json: async () => ({ bars: [{ code: u.includes('100000') ? '100000' : '100020', p: [] }] }) }; } });
    assert.equal(bu.length, 2); assert(bu[0].startsWith('https://q.dev/bars?codes=100000,') && bu[0].includes('&idx=KOSPI,KOSDAQ')); assert(!bu[1].includes('idx=')); assert.deepEqual(Object.keys(bars).sort(), ['100000', '100020']);
    console.log('✓ 기기 저장 + 최근 10일만 받기(지문 확인·전체 다시 받기·오프라인), 오늘 일봉 덧붙이기');
  } catch (e) { console.log('✗ 기기 저장·최근분', e.stack); process.exitCode = 1; }
})();
(async () => { const NAME = '3단계 KIS 조회 클라이언트: 토큰 → 잔고·체결 조회(쪽 넘김), 조회 외 호출 거부, 오류 메시지, 대사 알림 본문'; try {
  const B = require('../tools/broker.js'), calls = [];
  const res = (j, h) => ({ ok: true, status: 200, json: async () => j, headers: { get: (k) => (h || {})[k] || '' } });
  const fake = async (url, o) => {
    calls.push({ url, tr: o.headers && o.headers.tr_id, cont: o.headers && o.headers.tr_cont, method: o.method || 'GET' });
    if (/tokenP$/.test(url)) return res({ access_token: 'T' });
    if (/inquire-balance/.test(url)) return /CTX_AREA_NK100=K2/.test(url) ? res({ rt_cd: '0', output1: [{ pdno: '000002', prdt_name: '둘', hldg_qty: '3', pchs_avg_pric: '1500.5', prpr: '1600' }], output2: [{ dnca_tot_amt: '1000', prvs_rcdl_excc_amt: '900', tot_evlu_amt: '99,000' }] }) : res({ rt_cd: '0', ctx_area_nk100: 'K2', output1: [{ pdno: '000001', prdt_name: '하나', hldg_qty: '10', pchs_avg_pric: '100', prpr: '110' }, { pdno: '000009', hldg_qty: '0' }], output2: [{}] }, { tr_cont: 'M' });
    if (/inquire-daily-ccld/.test(url)) return res({ rt_cd: '0', output1: [{ ord_dt: '20261218', ord_tmd: '090001', odno: '1', sll_buy_dvsn_cd: '02', pdno: '000001', prdt_name: '하나', tot_ccld_qty: '4', avg_prvs: '101' }, { ord_dt: '20261217', ord_tmd: '100000', sll_buy_dvsn_cd: '01', pdno: '000002', tot_ccld_qty: '0' }] });
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const k = B.kisClient({ appkey: 'k', appsecret: 's', account: '12345678-01', mock: true }, fake);
  const bal = await k.balance();
  assert.deepEqual(bal.hold, [{ code: '000001', name: '하나', qty: 10, avg: 100, px: 110 }, { code: '000002', name: '둘', qty: 3, avg: 1500.5, px: 1600 }]);
  assert.equal(bal.cash.d2, 900); assert.equal(bal.cash.tot, 99000);
  assert.ok(calls.filter((c) => /inquire-balance/.test(c.url)).every((c) => c.tr === 'VTTC8434R')); assert.equal(calls.filter((c) => /inquire-balance/.test(c.url))[1].cont, 'N');
  assert.ok(calls[0].url.startsWith('https://openapivts.koreainvestment.com:29443/oauth2/tokenP') && /CANO=12345678&ACNT_PRDT_CD=01/.test(calls[1].url));
  const fl = await k.fills('2026-12-05', '2026-12-18'); assert.deepEqual(fl.map((f) => [f.d, f.side, f.code, f.qty, f.px]), [['2026-12-18', 'B', '000001', 4, 101]]);
  assert.ok(/INQR_STRT_DT=20261205&INQR_END_DT=20261218/.test(calls[calls.length - 1].url) && calls[calls.length - 1].tr === 'VTTC8001R');
  assert.equal(calls.filter((c) => c.method === 'POST').length, 1); // 토큰 발급 말고는 POST(주문 등) 없음
  await assert.rejects(() => k.get('/uapi/domestic-stock/v1/trading/order-cash', 'VTTC0802U', {}), /허용되지 않은/);
  await assert.rejects(() => k.get('/uapi/domestic-stock/v1/trading/inquire-balance', 'TTTC0802U', {}), /허용되지 않은/);
  assert.ok(Object.values(B.ALLOW).flat().every((tr) => /R$/.test(tr))); // 조회(…R) 거래 ID만
  const kr = B.kisClient({ appkey: 'k', appsecret: 's', account: '1234567801' }, async (url) => (/tokenP/.test(url) ? res({ access_token: 'T' }) : res({ rt_cd: '1', msg_cd: 'EGW00201', msg1: '초당 거래건수를 초과하였습니다.' })));
  await assert.rejects(() => kr.balance(), /EGW00201.*초당/);
  assert.throws(() => B.acctOf('123'), /계좌번호/);
  const rc = { n: 2, rows: [{ kind: 'qty', code: 'A', name: '에<이>', app: { qty: 1 }, bk: { qty: 2 } }, { kind: 'ok', code: 'Z', name: 'z', app: { qty: 1 }, bk: { qty: 1 } }], props: [{ key: 'k', d: '2026-12-18', side: 'B', code: 'A', name: '에<이>', qty: 1, px: 100 }] };
  const m1 = B.reconMessage(rc, '2026-12-18', true), m2 = B.reconMessage(rc, '2026-12-18', true);
  assert.ok(/차이 2건/.test(m1.text) && /에&lt;이&gt;: 앱 1주 \/ 증권사 2주/.test(m1.text) && /기록 안 된 매수/.test(m1.text) && /모의/.test(m1.text)); assert.equal(m1.sig, m2.sig);
  console.log('✓', NAME); } catch (e) { console.log('✗', NAME, e.stack); process.exitCode = 1; } })();
(async () => { const NAME = '4단계 모의 자동 주문: 계획(매도 먼저·한도)·체결 반영·안전 정지·실행(시간·승인·중복)·모의 전용'; try {
  const BT = require('../tools/bot.js'), BR = require('../tools/broker.js');
  const L = (t, o) => { const x = { type: t }; SM.COND_DEFS[t].params.forEach((q) => { x[q.k] = q.def; }); return Object.assign(x, o || {}); };
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10)), D = days[29];
  const mk = (vol, base) => { const d = { d: days.slice(), o: [], h: [], l: [], c: [], v: [] }; days.forEach((_, i) => { const c = (base || 10000) + i * 10; d.o.push(c); d.h.push(c); d.l.push(c); d.c.push(c); d.v.push(i === 29 ? vol : 1000000); }); return d; };
  const univ = new Map([['A', mk(5000000)], ['B', mk(5000000, 20000)], ['C', mk(5000000, 30000)], ['H', mk(10)]]), names = new Map([['A', '에이'], ['B', '비'], ['C', '씨'], ['H', '보유']]);
  const cfg = SM.blankCfg(); Object.assign(cfg, { qtyMode: 'amount', qty: 1000000, maxLots: 1 }); const e = [L('vol', { n: 2000000 })]; cfg.entries = { mode: 'AND', conds: e, expr: { op: 'AND', items: e } }; const x = [L('holdDays', { n: 3 })]; cfg.exits = { mode: 'OR', conds: x, expr: { op: 'OR', items: x } };
  const ctl = BT.ctlOf({ on: true, mode: 'approve', strats: [{ sid: 's1', name: '전략', cfg }], slots: 0, per: 2000000, maxOrders: 3, maxDayAmt: 2500000, buyCap: 3, lossDay: 3, lossTotal: 10 });
  const bot = BT.newBot(); bot.pos.H = { name: '보유', sid: 's1', lots: [{ date: days[10], qty: 5, price: 10000 }] };
  const pl = BT.makePlan(bot, ctl, univ, names, 10000000, {});
  assert.equal(pl.date, D); assert.equal(pl.orders[0].side, 'S'); assert.equal(pl.orders[0].code, 'H'); assert.equal(pl.orders[0].price, 0);
  const buys = pl.orders.filter((o) => o.side === 'B'); assert.equal(pl.orders.length, 3); // 건수 한도 3
  const a = buys[0], ac = univ.get(a.code).c[29]; assert.ok(SM.drawOf(D, buys[0].code) > SM.drawOf(D, buys[1].code)); /* 가상 계좌와 같은 추첨 순서 */ assert.equal(a.qty, Math.floor(1000000 / ac)); assert.equal(a.price, SM.roundTick(ac * 1.03, 'down')); assert.equal(a.key, D + '|' + a.code + '|B');
  assert.ok(buys.reduce((s, o) => s + o.qty * o.price, 0) <= 2500000); // 하루 총액 한도
  assert.equal(BT.makePlan(bot, ctl, univ, names, 500000, {}).orders.filter((o) => o.side === 'B').reduce((s, o) => s + o.qty * o.price, 0) <= 500000, true); // 예수금 한도
  // 체결 반영(여러 번 돌려도 같은 결과)
  const b2 = BT.newBot(); b2.log.push({ d: '2026-02-02', key: 'k', side: 'B', code: 'A', name: '에이', qty: 10, price: 100, odno: '9', st: 'sent', fillQty: 0, sid: 's1' });
  BT.applyOrders(b2, [{ d: '2026-02-02', odno: '9', qty: 4, px: 99 }]); BT.applyOrders(b2, [{ d: '2026-02-02', odno: '9', qty: 4, px: 99 }]);
  assert.equal(b2.pos.A.lots.reduce((s, l) => s + l.qty, 0), 4); assert.equal(b2.log[0].st, 'partial');
  BT.applyOrders(b2, [{ d: '2026-02-02', odno: '9', qty: 10, px: 99.5 }]); assert.equal(b2.pos.A.lots.reduce((s, l) => s + l.qty, 0), 10); assert.equal(b2.log[0].st, 'filled');
  // 안전 점검: 잔고 다름 · 하루 손실 · 누적 낙폭
  assert.ok(/잔고가 다름/.test(BT.safety(b2, ctl, { hold: [{ code: 'A', qty: 9 }], cash: { tot: 1e7 } }, '2026-02-03').reason));
  const b3 = BT.newBot(); assert.equal(BT.safety(b3, ctl, { hold: [], cash: { tot: 1e7 } }, '2026-02-03'), null);
  assert.ok(/하루 손실/.test(BT.safety(b3, ctl, { hold: [], cash: { tot: 9.6e6 } }, '2026-02-04').reason));
  const b4 = BT.newBot(); b4.eq = [['2026-01-01', 1e7], ['2026-01-02', 9.3e6], ['2026-01-03', 9.1e6]]; assert.ok(/누적 낙폭/.test(BT.safety(b4, ctl, { hold: [], cash: { tot: 8.9e6 } }, '2026-01-04').reason));
  // 실행: 가짜 모의 서버
  const calls = [], res = (j) => ({ ok: true, status: 200, json: async () => j, headers: { get: () => '' } });
  let exist = [];
  const fake = async (url, o) => { calls.push({ url, tr: o.headers && o.headers.tr_id, body: o.body, method: o.method || 'GET' }); if (/tokenP/.test(url)) return res({ access_token: 'T' }); if (/inquire-daily-ccld/.test(url)) return res({ rt_cd: '0', output1: exist }); if (/order-cash/.test(url)) return res({ rt_cd: '0', output: { ODNO: String(calls.length) } }); return res({ rt_cd: '0', output1: [], output2: [{}] }); };
  const kis = BR.kisClient({ appkey: 'k', appsecret: 's', account: '12345678-01', mock: true }, fake);
  const at = (hm) => Date.UTC(2026, 1, 2, Math.floor(hm / 100) - 9, hm % 100); // 2026-02-02 월요일 KST
  assert.ok(BT.timeOk(at(835)) && !BT.timeOk(at(901)) && !BT.timeOk(at(829)) && !BT.timeOk(Date.UTC(2026, 1, 1, -1, 35)));
  /* 10시에 여는 날: 새해 첫 거래일·수능일은 09:30~09:58, 일찍 시작하면 09:31까지 기다림 */
  const kt = (d, hm) => Date.parse(`${d}T${hm}:00+09:00`); assert.ok(SM.lateOpen('2027-01-04') && SM.lateOpen('2027-11-18') && !SM.lateOpen('2027-01-05') && !SM.lateOpen('2027-01-01') && SM.lateOpen('2026-01-02'));
  assert.ok(!BT.timeOk(kt('2027-01-04', '08:35')) && BT.timeOk(kt('2027-01-04', '09:35')) && !BT.timeOk(kt('2027-01-04', '09:59')) && !BT.timeOk(kt('2027-01-05', '09:35')));
  assert.equal(BT.waitMs(kt('2027-01-04', '08:31')), 60 * 60000); assert.equal(BT.waitMs(kt('2027-01-05', '08:31')), 0); assert.equal(BT.waitMs(kt('2027-01-04', '09:35')), 0); assert.equal(BT.waitMs(kt('2027-01-01', '08:31')), 0);
  assert.ok(/1\/4\(월\) 09:35 실행/.test(BT.planText({ date: '2026-12-30', orders: [] }, 'auto')) && /1\/5\(화\) 08:35 실행/.test(BT.planText({ date: '2027-01-04', orders: [] }, 'auto'))); assert.equal(SM.holidayNote('2027-11-17'), '11/18(목) 장은 오전 10시에 엽니다');
  /* 손실 한도: 견딜 손실과 연결, 재개하면 그날부터 다시 셈 */
  assert.deepEqual(SM.botLimits(20), { lossDay: 8, lossTotal: 52 }); { const sh = SM.allocShare(1e7, 2e6, 20); assert.equal(SM.botLimits(20, { loss: 2e6, pool: sh.stock }).lossTotal, 53); assert.ok(sh.stock * 0.53 <= 2.05e6); }
  { const b = BT.newBot(), low = { hold: [], cash: { tot: 4e6, d2: 4e6 } }, k0 = { fills: async () => [], balance: async () => low }, c = Object.assign({}, ctl, { lossTotal: 52, lossDay: 90 }); b.eq = [['2026-01-28', 1e7], ['2026-01-29', 4.1e6]];
    const go = (now, ack) => BT.runPlan({ ctl: Object.assign({}, c, { ack }), bot: b, kis: k0, univ, names, settings: {}, now }); await go(at(2130)); assert.ok(b.halt && /누적/.test(b.halt.reason)); await go(at(2130) + 864e5, Date.now() + 1000); assert.equal(b.halt, null); assert.equal(b.pkFrom, '2026-02-03'); low.cash.tot = 1.8e6; await go(at(2130) + 2 * 864e5, 1); assert.ok(b.halt); }
  /* 손실 한도: 매수만 멈추고 매도는 계속. 장부가 어긋나면 모두 멈춤 */
  { const b = BT.newBot(), hold = [{ code: 'H', qty: 5 }], bal = { hold, cash: { tot: 9e6, d2: 9e6 } }, sent = [], k0 = { mock: true, base: BR.BASE.mock, acct: { cano: '1', prdt: '01' }, headers: async () => ({}), fetch: async (u, o) => { sent.push(JSON.parse(o.body).PDNO); return { ok: true, json: async () => ({ rt_cd: '0', output: { ODNO: '5' } }) }; }, fills: async () => [], orders: async () => [], balance: async () => bal }, c = Object.assign({}, ctl, { mode: 'auto' });
    b.pos = JSON.parse(JSON.stringify(bot.pos)); b.eq = [['2026-01-28', 1e7]]; const go = () => BT.runPlan({ ctl: c, bot: b, kis: k0, univ, names, settings: {}, now: Date.parse(D + 'T21:30:00+09:00') });
    const o1 = await go(); assert.ok(o1.halted && o1.newPlan && b.halt.loss && b.status === 'halt'); assert.equal(b.plan.orders.map((o) => o.side + o.code).join(), 'SH'); assert.ok(/매도만 계속/.test(BT.planText(b.plan, 'auto')));
    b.plan.orders.push(JSON.parse(JSON.stringify(buys[0]))); const o2 = await BT.runExec({ ctl: c, bot: b, kis: k0, univ, now: at(835), wait: 0 }); assert.equal(sent.join(), 'H'); assert.equal(o2.sent + '/' + o2.skipped, '1/1'); /* 멈추기 전에 만든 계획의 매수도 막음 */
    b.plan = null; hold[0].qty = 4; const o3 = await go(); assert.ok(o3.halted && !b.halt.loss && !b.plan); b.plan = { date: D, orders: clone(pl.orders), done: '' }; sent.length = 0; await BT.runExec({ ctl: c, bot: b, kis: k0, univ, now: at(835), wait: 0 }); assert.equal(sent.length, 0); assert.ok(/정지 상태/.test(b.msg)); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  const mkBot = () => { const b = BT.newBot(); b.plan = { date: D, orders: clone(pl.orders), done: '' }; return b; };
  let bb = mkBot(); let r = await BT.runExec({ ctl, bot: bb, kis, univ, now: at(905), wait: 0 }); assert.equal(r.sent, 0); assert.ok(/주문 시간/.test(bb.msg)); assert.equal(bb.plan.done, '');
  r = await BT.runExec({ ctl, bot: bb, kis, univ, now: at(835), wait: 0 }); assert.equal(r.sent, 0); assert.equal(r.skipped, 3); // 승인형인데 승인 없음
  bb = mkBot(); const ctlA = Object.assign({}, ctl, { approve: { date: D, keys: [pl.orders[0].key, buys[0].key] } }); calls.length = 0;
  r = await BT.runExec({ ctl: ctlA, bot: bb, kis, univ, now: at(835), wait: 0 }); assert.equal(r.sent, 2); assert.equal(bb.plan.done, '2026-02-02');
  const ords = calls.filter((c) => /order-cash/.test(c.url)); assert.equal(ords[0].tr, 'VTTC0011U'); assert.equal(JSON.parse(ords[0].body).ORD_DVSN, '01'); assert.equal(ords[1].tr, 'VTTC0012U'); assert.equal(JSON.parse(ords[1].body).ORD_UNPR, String(buys[0].price));
  assert.ok(ords.every((c) => c.url.startsWith('https://openapivts.koreainvestment.com:29443/')));
  r = await BT.runExec({ ctl: ctlA, bot: bb, kis, univ, now: at(840), wait: 0 }); assert.equal(r.sent, 0); assert.ok(/^주문 \d+건/.test(bb.msg), bb.msg) /* 같은 날 다시 돌아도 아침 결과 문구 유지 */; // 같은 계획 두 번 실행 안 함
  bb = mkBot(); exist = [{ ord_dt: '20260202', odno: '77', sll_buy_dvsn_cd: '01', pdno: 'H', ord_qty: '5', tot_ccld_qty: '0' }]; calls.length = 0;
  r = await BT.runExec({ ctl: Object.assign({}, ctl, { mode: 'auto' }), bot: bb, kis, univ, now: at(835), wait: 0 }); assert.equal(r.sent, 2); assert.ok(!calls.some((c) => /order-cash/.test(c.url) && JSON.parse(c.body).PDNO === 'H')); // 이미 낸 매도는 다시 안 냄
  exist = [];
  // 실전 계좌·허용 밖 거래 ID로는 주문 불가
  const real = BR.kisClient({ appkey: 'k', appsecret: 's', account: '12345678-01' }, fake);
  await assert.rejects(() => BT.sendOrder(real, buys[0]), /모의투자 주소/);
  assert.ok(BT.ORDER_ALLOW.every((t) => /^VTTC/.test(t)));
  const old = BT.ORDER_TR.B; BT.ORDER_TR.B = 'TTTC0012U'; await assert.rejects(() => BT.sendOrder(kis, buys[0]), /허용되지 않은/); BT.ORDER_TR.B = old;
  // 계획: 같은 기준일 계획은 유지(승인 상태 보존), 정지 중엔 계획 안 만듦, 재개(ack) 후 다시 점검
  const b5 = BT.newBot(); b5.plan = { date: D, orders: [], done: '', keep: 1 };
  await BT.runPlan({ ctl, bot: b5, kis, univ, names, settings: {}, now: at(1930) }); assert.equal(b5.plan.keep, 1);
  const b6 = BT.newBot(); b6.pos.Z = { name: 'z', sid: 's1', lots: [{ date: D, qty: 1, price: 1 }] };
  const o6 = await BT.runPlan({ ctl, bot: b6, kis, univ, names, settings: {}, now: at(1930) }); assert.ok(o6.halted && b6.halt && !b6.plan);
  delete b6.pos.Z; await BT.runPlan({ ctl, bot: b6, kis, univ, names, settings: {}, now: at(1931) }); assert.ok(b6.halt, '재개 전엔 정지 유지');
  await BT.runPlan({ ctl: Object.assign({}, ctl, { ack: Date.now() + 1 }), bot: b6, kis, univ, names, settings: {}, now: at(1932) }); assert.ok(!b6.halt && b6.plan && b6.plan.date === D);
  assert.equal(BT.credsOf({ KIS_APPKEY: 'x', KIS_ACCOUNT: '1' }), null); assert.ok(BT.credsOf({ KIS_APPKEY: 'x', KIS_ACCOUNT: '1', KIS_MOCK: '1' }).mock);
  assert.ok(/승인형/.test(BT.planText(pl, 'approve')));
  console.log('✓', NAME); } catch (e) { console.log('✗', NAME, e.stack); process.exitCode = 1; } })();
