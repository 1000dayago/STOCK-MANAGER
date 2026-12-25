/* 예행연습: 서버가 하는 일(새 날의 시세가 들어오면 가상 계좌를 하루씩 처리)을 만든 시세로 끝까지 해 봄.
   실제 시세 뒤에 가짜 사흘을 붙여 주문 → 체결 → 평가금 → 저장·다시 읽기까지 확인. 첫날에는 상한가로 시작하는 종목과 시세가 없는 종목을 넣음 */
const assert = require('assert'), path = require('path'), R = path.join(__dirname, '..'); let ok = 0; const t = (n, f) => { try { f(); ok++; console.log('✓ ' + n); } catch (e) { console.log('✗ ' + n + '\n   ' + e.message); process.exitCode = 1; } };
const SM = require('../core.js'); require('../backtest.js'); require('../paper-auto.js'); const N = require('../tools/notify.js');
const { univ, names } = N.loadWide(R, N.loadUniverse(R)), S = SM.DEFAULT_SETTINGS(), K = SM.market.KOSPI.d, L0 = K[K.length - 1], rt = SM.ratesOf(S, 'KR');
const U = new Map([...univ].filter(([, d]) => d.d[d.d.length - 1] === L0).map(([c, d]) => { const n = d.d.length, o = {}; for (const k in d) o[k] = Array.isArray(d[k]) && d[k].length === n ? d[k].slice(-420) : d[k]; return [c, o]; }));
const ex = (i) => { const e = SM.EXAMPLES.find((x) => x.id === i); return { sid: 'seed-' + i, name: e.name, cfg: e.mk() }; }, mk = (o) => SM.paNew(Object.assign({ start: L0, cash: 1e7, slots: 20, slip: 0.2, wide: true }, o));
/* 장이 어느 쪽이든 주문이 나오도록 단순한 전략 하나를 더함: 거래량 0 이상이면 삼, 하루 들고 있으면 팖 */
const L = (ty, o) => Object.assign(Object.fromEntries([['type', ty], ...SM.COND_DEFS[ty].params.map((q) => [q.k, q.def])]), o), any = Object.assign(SM.blankCfg(), { entries: { mode: 'AND', conds: [L('vol', { n: 1 })], expr: { op: 'AND', items: [L('vol', { n: 1 })] } }, exits: { mode: 'OR', conds: [L('holdDays', { n: 1, up: 0 })], expr: { op: 'OR', items: [L('holdDays', { n: 1, up: 0 })] } }, qtyMode: 'amount', qty: 500000 });
let A = [mk({ sid: 'any', name: '아무거나', cfg: any }), mk(ex('k-ma60')), mk(ex('k-bb')), mk(ex('nw-lead')), mk({ mix: ['nw-dip', 'nw-brk', 'nw-lead', 'k-ma60'].map(ex), name: '섞음' })];
for (const a of A) SM.paStep(a, U, S, { names }); const pend0 = A[0].pend.map((o) => o.code), up = pend0[0], halt = pend0[1], days = [1, 2, 3].map((i) => new Date(Date.parse(L0) + i * 864e5).toISOString().slice(0, 10)), snap = [];
t('첫날: 빈 계좌가 주문을 만들고, 주문 금액은 한 칸을 넘지 않음', () => { assert.equal(pend0.length, 20); for (const o of A[0].pend) assert.ok(o.side === 'B' && o.qty > 0 && o.qty * o.px <= 1e7 / 20 + 1, o.code); });
days.forEach((D, di) => {
  let i = 0; for (const [c, d] of U) { i++; if (di === 0 && c === halt) continue; const n = d.d.length, p = d.c[n - 1], r = ((i * 37) % 60 - 30) / 1000, o = Math.round(di === 0 && c === up ? p * 1.3 : p * (1 + r / 3)), cl = Math.round(p * (1 + r)) || 1; const v = { d: D, o, h: Math.max(o, cl), l: Math.min(o, cl), c: cl }; for (const q in d) if (Array.isArray(d[q]) && d[q].length === n) d[q].push(q in v ? v[q] : d[q][n - 1]); }
  for (const s of ['KOSPI', 'KOSDAQ']) { const m = SM.market[s]; m.d.push(D); m.c.push(m.c[m.c.length - 1] * 1.002); }
  A = A.map((a) => { const b = SM.paNormalize ? JSON.parse(JSON.stringify(a)) : a; snap.push([D, JSON.parse(JSON.stringify(b))]); assert.equal(SM.paStep(b, U, S, { names }), 1); return b; }); /* 날마다 저장했다가 다시 읽은 것처럼 */
});
const F = (a, D) => a.fills.filter((f) => f.d === D);
t('상한가로 시작한 종목과 시세가 없는 종목은 못 산 것으로 남고, 나머지는 다음 날 시가에 체결', () => {
  const f = F(A[0], days[0]), g = (c) => f.find((x) => x.code === c); assert.ok(g(up).st === 'cancel' && /상한가/.test(g(up).note)); assert.ok(g(halt).st === 'cancel' && /시세 없음/.test(g(halt).note)); assert.equal(f.filter((x) => x.st === 'ok').length, 18);
  for (const a of A) for (const x of a.fills.filter((q) => q.st === 'ok')) { const d = U.get(x.code), o = d.o[d.d.indexOf(x.d)]; assert.ok(Math.abs(x.px / (o * (x.side === 'B' ? 1.002 : 0.998)) - 1) < 1e-9, x.code); assert.ok(x.sd < x.d, '신호 다음 날 체결'); }
});
t('현금: 체결 기록(수수료·세금 포함)으로 다시 계산한 값과 같고 0 아래로 내려가지 않음', () => { for (const a of A) { let c = a.cash0; for (const x of a.fills.filter((q) => q.st === 'ok')) c += x.side === 'B' ? -(x.qty * x.px * (1 + rt.buyFee / 100)) : x.qty * x.px * (1 - rt.sellFee / 100 - rt.sellTax / 100); assert.ok(Math.abs(c - a.cash) < 1, `${a.name} ${c} ${a.cash}`); assert.ok(a.cash >= 0); } });
t('평가금: 현금 + 보유 수량 × 종가(직접 계산)와 같고, 보유는 칸 수를 넘지 않음', () => { for (const a of A) { const mv = Object.entries(a.pos).reduce((s, [c, p]) => { const d = U.get(c); return s + p.lots.reduce((q, l) => q + l.qty, 0) * d.c[d.c.length - 1]; }, 0); assert.ok(Math.abs(a.cash + mv - a.eq[a.eq.length - 1][1]) < 2, a.name); assert.ok(Object.keys(a.pos).length <= 20); assert.deepEqual(a.eq.slice(-3).map((x) => x[0]), days); } });
t('매도: 규칙대로 하루 뒤 신호, 다음 날 시가에 전량 팔고, 팔기로 한 종목을 같은 날 다시 사지 않음', () => { const s = A[0].fills.filter((x) => x.side === 'S' && x.st === 'ok'); assert.equal(s.length, 18); for (const x of s) { const b = A[0].fills.find((q) => q.code === x.code && q.side === 'B' && q.st === 'ok'); assert.equal(x.qty, b.qty); assert.equal(x.d, days[2]); assert.ok(!A[0].fills.some((q) => q.code === x.code && q.side === 'B' && q.d === x.d)); } });
t('이미 처리한 날은 다시 처리해도 바뀌지 않음', () => { for (const a of A) { const b = JSON.stringify(a); assert.equal(SM.paStep(a, U, S, { names }), 0); assert.equal(JSON.stringify(a), b); } });
t('사흘을 하루씩 처리한 결과 = 사흘이 밀렸다가 한꺼번에 처리한 결과', () => { const f = snap.filter((x) => x[0] === days[0]).map((x) => x[1]); f.forEach((b, i) => { assert.equal(SM.paStep(b, U, S, { names }), 3); assert.deepEqual([b.cash, b.eq, b.fills, b.pend], [A[i].cash, A[i].eq, A[i].fills, A[i].pend]); }); });
console.log(ok + ' passed');
