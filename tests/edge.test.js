/* 시장 대비 성적·등급: 합치는 규칙, 등급을 올리고 내리는 조건, 기준 파일이 지금 전략 설정과 맞는지 */
const assert = require('assert'), fs = require('fs'), path = require('path'), R = path.join(__dirname, '..');
const E = require('../tools/edge.js'), SM = require('../core.js'); let ok = 0; const t = (n, f) => { try { f(); ok++; console.log('✓', n); } catch (e) { console.log('✗', n, e.message); process.exitCode = 1; } };
const P = (ex, se, a, b) => ({ n: 1000, win: 0.4, ex, se, a: a == null ? ex : a, b: b == null ? ex : b }), Q = (n, m, ex, se, g) => ({ n, m, ex, se, g: g || 12 });
t('과거 = 12개월치: 3개월 20%, 12개월 50%, 24개월 67%', () => {
  const p = P(0.059, 0.017), v = (m, ex) => E.gradeOf(p, Q(m * 10, m, ex, 0.01)); assert.deepEqual([v(3, 0.1).ex, v(12, 0.1).ex, v(3, -0.05).ex, v(12, -0.05).ex], [0.0672, 0.0795, 0.0372, 0.0045]); assert.deepEqual([v(3, 0.1).w, v(12, 0.1).w, v(24, 0.1).w], [0.2, 0.5, 0.6667]); assert.equal(E.gradeOf(p, null).ex, 0.059);
});
t('등급: 뚜렷함·조금 나음·비슷함·못함, 한 구간에서만 좋았으면 뚜렷함이 아님', () => { const g = (...a) => E.gradeOf(P(...a), null).g; assert.deepEqual([g(0.02, 0.005), g(0.02, 0.015), g(0.02, 0.005, -0.01, 0.04), g(0.001, 0.0001), g(-0.01, 0.002)], [3, 2, 2, 1, 0]); });
t('올릴 때는 30건·3개월부터, 내릴 때는 10건부터', () => {
  const p = P(0.004, 0.002); assert.equal(E.gradeOf(p, Q(29, 2.9, 0.1, 0.01)).g, 1); assert.ok(E.gradeOf(p, Q(40, 4, 0.1, 0.01)).g >= 2); const h = P(0.006, 0.002);
  assert.equal(E.gradeOf(h, Q(9, 0.9, -0.2, 0.01)).g, 3); assert.equal(E.gradeOf(h, Q(10, 1, -0.2, 0.01)).g, 0);
});
t('약해지는 중: 10건·4주 이상이고 새 성적이 뚜렷하게 나쁠 때만', () => { const p = P(0.05, 0.01), w = (...a) => E.gradeOf(p, Q(...a)).warn; assert.deepEqual([w(20, 2, -0.05, 0.02, 5), w(20, 2, -0.05, 0.05, 5), w(9, 0.9, -0.05, 0.02, 5), w(20, 2, -0.05, 0.02, 3), w(20, 2, 0.05, 0.02, 5)], [1, 0, 0, 0, 0]); });
t('새 기록 개월 수: 매매 10건당 1개월을 넘지 못하고, 지난 날 수도 넘지 못함', () => { const T = (n) => Array.from({ length: n }, (_, i) => [`2027-0${1 + (i % 4)}-1${i % 9}`, 0.01, 0, 0]); assert.equal(E.liveOf(T(8), 80).m, 0.8); assert.equal(E.liveOf(T(80), 63).m, 3); assert.equal(E.liveOf(T(80), 210).m, 4); });
t('시장과 매매 계산: 시가에 산 날의 밤사이 상승은 시장 몫에서 빠지고, 안 판 매매도 마지막 종가로 들어감. 시작 전에 산 것은 세지 않음', () => {
  const days = Array.from({ length: 90 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10)), mk = (sig, up) => { const d = { d: days.slice(), o: [], h: [], l: [], c: [], v: [], hasVol: true }; let c = 10000; days.forEach((_, i) => { const o = c * 1.01; c = o * (i > sig && up ? 1.01 : 1); d.o.push(o); d.h.push(c); d.l.push(o); d.c.push(c); d.v.push(i === sig ? 2e6 : 9e5); }); return d; };
  const L = (ty, o) => Object.assign(Object.fromEntries([['type', ty], ...SM.COND_DEFS[ty].params.map((q) => [q.k, q.def])]), o), e = [L('vol', { n: 1500000 })], x = [L('sl', { pct: 10 })], cfg = Object.assign(SM.blankCfg(), { qtyMode: 'amount', qty: 1e6, maxLots: 1, fill: 'nextOpen', entries: { mode: 'AND', conds: e, expr: { op: 'AND', items: e } }, exits: { mode: 'OR', conds: x, expr: { op: 'OR', items: x } } });
  const U = new Map([['A', mk(70, true)], ['B', mk(200, false)], ['C', mk(30, false)]]), M = E.marketOf(U), T = E.tradesOf(cfg, U, M, days[60], '', SM.DEFAULT_SETTINGS(), 420); assert.equal(T.length, 1); const [b, r, m, open] = T[0]; assert.deepEqual([b, open], [days[71], 1]);
  assert.ok(Math.abs(r - (U.get('A').c[89] / U.get('A').o[71] - 1 - 0.006)) < 1e-9); let l = 1; for (let i = 71; i < 90; i++) l *= (i > 71 ? 1.01 : 1) * (1 + 0.01 / 3); assert.ok(Math.abs(m - (l - 1)) < 1e-9, m + ' ' + (l - 1));
});
t('기준 파일(data/edge-base.json)이 지금 기본 전략 설정과 모두 맞음(안 맞으면 node tools/edge.js base <전략id>)', () => { const b = JSON.parse(fs.readFileSync(path.join(R, 'data/edge-base.json'), 'utf8')); assert.deepEqual(E.listOf().filter((e) => !b.strategies[e.id] || b.strategies[e.id].ver !== e.ver).map((e) => e.id), []); });
t('기본으로 숨긴 ‘시장보다 못한 전략’ 목록(SM.LOW_IDS)이 과거 등급과 맞고, 추천·핵심 전략은 들어 있지 않음', () => {
  const b = JSON.parse(fs.readFileSync(path.join(R, 'data/edge-base.json'), 'utf8')).strategies, low = Object.keys(b).filter((k) => E.gradeOf(b[k], null).g === 0 && !SM.DUP_OF[k]).sort(); assert.deepEqual([...SM.LOW_IDS].sort(), low); assert.ok(!SM.LOW_IDS.some((k) => SM.CORE_IDS.includes(k)));
  const u = fs.readFileSync(path.join(R, 'ui-paper.js'), 'utf8'), pre = [...u.matchAll(/const PA_(?:NEW|MIX) = \[([^\]]+)\]/g)].flatMap((m) => m[1].match(/seed-[\w-]+/g)).map((x) => x.slice(5)); assert.equal(pre.length, 8); assert.deepEqual(pre.filter((k) => E.gradeOf(b[k], null).g < 2), []);
});
t('계좌 기준 성적(SM.EX_BOOK)이 모든 기본 전략의 지금 설정과 맞음(안 맞으면 tools/acct.js 로 다시 계산), 앞뒤 기간을 이으면 전체와 같음', () => {
  const B = SM.EX_BOOK, y = (n) => Math.pow(1 + n / 100, 1), old = SM.EXAMPLES.filter((e) => !B[e.id] || B[e.id][6] !== SM.cfgVer(e.mk())).map((e) => e.id); assert.deepEqual(old, []); assert.equal(B._hold.length, 4);
  for (const [k, v] of Object.entries(B)) { assert.ok(v.slice(0, 4).every(Number.isInteger) && v[1] < 0 && v[1] > -100, k); if (k !== '_hold') assert.ok(v[4] <= v[0] && v[0] <= v[5], k); const j = (Math.pow(y(v[2]), 5.08 / 9.06) * Math.pow(y(v[3]), 3.98 / 9.06) - 1) * 100; assert.ok(Math.abs(j - v[0]) < 2.5, `${k} ${j}`); }
});
t('계좌 곡선 계산: 연 수익률·최대 낙폭·기간 나누기, 똑같이 나눠 들고 있기는 해마다 비중을 다시 맞춤', () => {
  const C = require('../tools/acct.js'), c = C.curve([['2018-01-02', 120], ['2020-03-02', 60], [C.MID, 150], [C.TO, 300]], 100), yrs = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5 / 365.25; assert.ok(Math.abs(c.dd + 50) < 1e-9); assert.ok(Math.abs(c.all - (Math.pow(3, 1 / yrs(C.FROM, C.TO)) - 1) * 100) < 1e-9); assert.ok(Math.abs(c.b - (Math.pow(2, 1 / yrs(C.MID, C.TO)) - 1) * 100) < 1e-9);
  const d = ['2017-12-01', '2017-12-28', '2018-01-02', C.TO], h = C.hold(new Map([['A', { d, c: [10, 20, 20, 20] }], ['B', { d, c: [10, 10, 10, 20] }]])); assert.ok(Math.abs(h.all - (Math.pow(1.5 * 1.5, 1 / yrs(C.FROM, C.TO)) - 1) * 100) < 1e-9);
});
t('상승장·하락장: 산 날 전날 종가와 120일 평균(전날 포함)으로만 나누고 그날 값은 안 씀. 과거 건수 합이 전체와 맞음', () => {
  const d = Array.from({ length: 123 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10)), c = d.map(() => 100); c[120] = 130; c[121] = 50; c[122] = 200; const g = E.regimeOf({ d, c });
  assert.deepEqual([g.by.has(d[119]), g.by.get(d[120]), g.by.get(d[121]), g.by.get(d[122]), g.next, g.turn], [false, false, true, false, true, d[122]]); assert.equal(E.regimeOf(null).next, null); assert.equal(E.regimeOf({ d: d.slice(0, 119), c: c.slice(0, 119) }).next, null);
  const b = JSON.parse(fs.readFileSync(path.join(R, 'data/edge-base.json'), 'utf8')).strategies; for (const [k, p] of Object.entries(b)) { assert.equal(p.r.u[0] + p.r.d[0], p.n, k); const w = (p.r.u[0] * (p.r.u[3] || 0) + p.r.d[0] * (p.r.d[3] || 0)) / p.n; assert.ok(Math.abs(w - p.ex) < 2e-4, k); }
});
t('장별 섞기: 새 기록 없으면 과거 그대로, 과거 12개월치와 섞고, 과거가 30건 미만이면 건수대로', () => {
  assert.deepEqual(E.regMix([100, 0.4, 0.02, 0.01, 0.005], null), [100, 0.4, 0.02, 0.01, 0.005, 0]); const q = { n: 40, win: 0.8, avg: 0.06, ex: 0.05, se: 0.01, m: 4 }, x = E.regMix([100, 0.4, 0.02, 0.01, 0.005], q); assert.deepEqual([x[0], x[1], x[2], x[3], x[5]], [140, 0.5, 0.03, 0.02, 40]);
  assert.deepEqual(E.regMix([10, 0.4, 0.02, 0, 0.01], q).slice(0, 4), [50, 0.72, 0.052, 0.04]); assert.deepEqual(E.regMix([0, null, null, null, null], q), [40, 0.8, 0.06, 0.05, 0.01, 40]);
});
t('앱이 추천하는 전략(핵심 전략·‘새 전략’·섞은 계좌)은 지금 성적과 맞음: 등급 ‘뚜렷함’, 그냥 똑같이 보유보다 계좌 수익이 높고, 숨긴 전략이 아님. 하락장 담당(60일선 이격)은 하락장에서 시장보다 나아야 함', () => {
  const b = JSON.parse(fs.readFileSync(path.join(R, 'data/edge-base.json'), 'utf8')).strategies, u = fs.readFileSync(path.join(R, 'ui-paper.js'), 'utf8'), get = (n) => u.match(new RegExp(`const ${n} = \\[([^\\]]+)\\]`))[1].match(/seed-[\w-]+/g).map((x) => x.slice(5)), DOWN = ['k-ma60'], rec = [...new Set([...SM.CORE_IDS, ...get('PA_NEW'), ...get('PA_MIX')])];
  assert.ok(rec.length >= 5); const bad = rec.filter((k) => SM.AUTO_HIDE.includes(k) || E.gradeOf(b[k], null).g < 3 || (DOWN.includes(k) ? !(b[k].r.d[3] - b[k].r.d[4] > 0) : !(SM.EX_BOOK[k][0] > SM.EX_BOOK._hold[0]))); assert.deepEqual(bad, []);
});
t('장별 순위(SM.EX_REG): 순위가 있는 전략은 모두 지금 설정과 맞고, 하락장·상승장 순위가 1위부터 빠짐없이 성적순, [시험]은 없음', () => {
  const L = [...SM.stratRanks().values()], R = L.filter((o) => o.n); assert.equal(SM.EX_REG._mkt.length, 4); R.forEach((o) => { assert.ok(o.rk, o.id + ': tools/acct.js reg 로 다시 계산'); assert.equal(SM.EX_REG[o.id][2], SM.cfgVer(SM.EXAMPLES.find((e) => e.id === o.id).mk())); }); assert.ok(L.filter((o) => o.test).every((o) => !o.rk));
  for (const k of ['d', 'u']) { const q = R.slice().sort((a, b) => a.rk[k][0] - b.rk[k][0]); q.forEach((o, i) => { assert.equal(o.rk[k][0], i + 1); if (i) assert.ok(q[i - 1].rk[k][1] >= o.rk[k][1]); }); }
});
t('하루 수익을 장별로 나누기(acct.byReg): 하락장 날과 상승장 날의 수익이 섞이지 않음', () => {
  const q = require('../tools/acct.js').byReg([['a', 110], ['b', 99], ['c', 108.9]], 100, new Map([['a', true], ['b', false], ['c', true]])); assert.equal(q.nd, 1); assert.equal(q.nu, 2); assert.ok(q.d < 0 && q.u > 0 && Math.abs(q.u - (Math.pow(1.1, 245) - 1) * 100) / q.u < 1e-6);
});
t('전략 순위(SM.stratRanks): 계좌 연 수익률 높은 순, 숨긴·비용 민감 전략은 없고 [시험]은 순위 없이 표시만', () => {
  const m = SM.stratRanks(), L = [...m.values()].filter((o) => o.n).sort((a, b) => a.n - b.n); assert.ok(L.length > 10); L.forEach((o, i) => { assert.equal(o.n, i + 1); assert.equal(o.y, SM.EX_BOOK[o.id][0]); if (i) assert.ok(L[i - 1].y >= o.y); });
  assert.ok([...SM.AUTO_HIDE, ...SM.CAUTION_IDS].every((k) => !m.has(k))); const T = [...m.values()].filter((o) => o.test).map((o) => o.id).sort(); assert.deepEqual(T, SM.EXAMPLES.filter((e) => /\[시험\]/.test(e.name) && SM.EX_BOOK[e.id]).map((e) => e.id).sort()); assert.ok(T.every((k) => !m.get(k).n));
});
console.log(ok + ' passed');
