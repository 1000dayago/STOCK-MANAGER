/* 기본 전략을 계좌 하나로 굴린 과거 성적(SM.EX_BOOK) 계산. 전략 고르기 화면의 ‘연 N%’와 낙폭에 쓰임.
   넓은 종목(지금 상장된 종목만)·1,000만 원·최대 20종목 같은 비중·이익 재투자·슬리피지 0.2%·수수료·세금, 가상 계좌와 같은 규칙(칸이 없어 못 산 종목은 다음 날 신호가 또 있으면 다시 후보). 같은 날 후보는 무작위 순서 RUNS번의 중간값.
   쓰는 법: node tools/acct.js out.json [전략id…] → 여러 개로 나눠 돌린 뒤 node tools/acct.js write a.json b.json … (backtest.js 의 BOOK 줄을 갈아 끼움)
   값: [전체 연 %, 최대 낙폭 %, ~2022 연 %, 2023~ 연 %, 운 나쁠 때 연 %, 운 좋을 때 연 %, 전략 설정 버전] */
'use strict';
const fs = require('fs'), path = require('path'), R = path.join(__dirname, '..');
const SM = require('../core.js'); require('../backtest.js'); require('../paper-auto.js');
const FROM = '2017-12-01', MID = '2022-12-30', TO = '2026-12-24', RUNS = 8, CASH = 1e7;
const yr = (a, b, x, y) => (Math.pow(y / x, 365.25 / ((Date.parse(b) - Date.parse(a)) / 864e5)) - 1) * 100, med = (a) => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2; };
/* 날짜별 총액 [[날짜, 총액]] → 전체·앞·뒤 연 %와 최대 낙폭 */
function curve(eq, base) { let pk = base, dd = 0, mid = base; for (const [d, v] of eq) { pk = Math.max(pk, v); dd = Math.min(dd, v / pk - 1); if (d <= MID) mid = v; } const end = eq.length ? eq[eq.length - 1][1] : base; return { all: yr(FROM, TO, base, end), dd: dd * 100, a: yr(FROM, MID, base, mid), b: yr(MID, TO, mid, end) }; }
const J = (x) => JSON.parse(JSON.stringify(x)), BIG = { qtyMode: 'amount', qty: 1e9, growth: 1, maxLots: 1, maxInvest: 0, oneSlot: 1 }, SELF = (c) => c.type === 'dropLast' || c.type === 'riseLast';
const intraday = (cfg) => [cfg.entries, ...(cfg.rules || [])].some((r) => SM.exprLeaves(SM.exprOf(r)).some((c) => c.type === 'volBreak' || c.type === 'oops'));
/* 전략의 재료: by = 날짜 → 그날 종가에 매수 신호가 난 종목, exit(종목, 산 날 번호) = [[판 날, 체결가(체결 오차 포함), 비율]]. 앱의 백테스트 엔진을 그대로 씀 */
function prep(cfg, univ, S, slip) {
  const by = new Map(), mem = new Map(), D = new Map(), drop = (x) => { const e = SM.exprOf(x), g = (n) => (n.items ? Object.assign({}, n, { items: n.items.filter((c) => !(SELF(c) && c.first !== 'no')).map(g) }) : n), ne = g(e); return { mode: x.mode, conds: SM.exprLeaves(ne), expr: ne }; }; /* 직전 매수가 조건은 빈손일 때 늘 참이라 뺌 */
  const one = { qtyMode: 'shares', qty: 1, growth: 1, maxLots: 0, minGap: 0, cooldown: 0, maxInvest: 0, exits: { mode: 'OR', conds: [], expr: { op: 'OR', items: [] } }, from: '', to: '' }, all = Object.assign(J(cfg), one, { entries: drop(cfg.entries), rules: (cfg.rules || []).map((r) => Object.assign({ qty: 1, growth: 1, maxLots: 0, minGap: 0 }, drop(r))) }), solo = Object.assign(J(cfg), BIG, { slip: slip == null ? 0.2 : slip, rules: (cfg.rules || []).map((x) => Object.assign(J(x), BIG)) });
  for (const [c, d] of univ) { const a = SM.adjustSplits(d).data; let r = null; try { r = SM.runBacktest(a, all, S); } catch (e) { r = null; } if (!r || r.error) continue; D.set(c, { a, ix: new Map(a.d.map((x, i) => [x, i])) }); for (const b of new Set(r.buys.map((x) => x.i))) { const s = a.d[b - 1]; if (!by.has(s)) by.set(s, []); by.get(s).push(c); } }
  const exit = (c, b) => { const k = c + b; if (!mem.has(k)) { const { a } = D.get(c), bd = a.d[b], n = a.d.length; let x = []; for (const len of [250, n]) { const r = SM.runBacktest(a, Object.assign(J(solo), { from: a.d[b - 1], to: a.d[Math.min(n - 1, b + len)] }), S), q = (r.buys && r.buys[0] && r.buys[0].qty) || 1; x = (r.trades || []).filter((t) => t.buyDate === bd).map((t) => [t.sellDate, t.sellPrice, t.qty / q]); if (b + len >= n - 1 || x.reduce((s, t) => s + t[2], 0) > 1 - 1e-6) break; } mem.set(k, x); } return mem.get(k); };
  return { by, exit, D };
}
/* 가상 계좌(paStep·paPlan)와 같은 순서의 빠른 계산: 아침에 어제 주문 체결 → 저녁에 신호 난 종목을 추첨 순으로 빈 칸만큼 주문. 못 산 종목은 다음 날 신호가 또 있으면 다시 후보.
   seed 없음 = 앱과 같은 추첨. 반환 {eq:[[날짜, 총액]], buys:[종목+날짜]} */
function run(P, days, seed, o, S) {
  const { cash: C0, slots, slip } = Object.assign({ cash: CASH, slots: 20, slip: 0.2 }, o), rt = SM.ratesOf(S, 'KR'), sl = slip / 100, bf = 1 + rt.buyFee / 100, sf = 1 - (rt.sellFee + rt.sellTax) / 100, pos = new Map(), eq = [], buys = []; let cash = C0, pend = [];
  days.forEach((D, di) => {
    for (const [c, p] of [...pos]) { for (const s of p.x) if (s[0] === D) { cash += p.q * s[2] * s[1] * sf; p.left -= s[2]; } if (p.left < 1e-6) pos.delete(c); }
    for (const [c, want] of pend) { const g = P.D.get(c), i = g.ix.get(D); if (i == null || pos.has(c) || pos.size >= slots) continue; const px = g.a.o[i]; if (!(px > 0) || px >= g.a.c[i - 1] * 1.295) continue; const u = px * (1 + sl) * bf, q = Math.min(want, Math.floor(cash / u), g.a.v && g.a.v[i] > 0 ? Math.floor(g.a.v[i] * 0.01) : Infinity); if (q < 1) continue; cash -= q * u; pos.set(c, { q, left: 1, i, x: P.exit(c, i) }); buys.push(c + D); }
    let e = cash; for (const [c, p] of pos) { const g = P.D.get(c), i = g.ix.get(D); if (i != null) p.i = i; e += p.q * p.left * g.a.c[p.i]; } eq.push([D, e]);
    const nx = days[di + 1], amt = Math.floor(Math.round(e) / slots); let free = slots - pos.size, bud = cash; pend = []; if (!nx) return;
    for (const [c, p] of pos) { const v = p.x.filter((s) => s[0] === nx).reduce((a, s) => a + s[2], 0); if (v > 0) { bud += p.q * v * P.D.get(c).a.c[p.i] * (1 - sl) * sf; if (p.left - v < 1e-6) free++; } }
    for (const [, c] of (P.by.get(D) || []).filter((c) => !pos.has(c)).map((c) => [SM.drawOf(seed == null ? D : D + '#' + seed, c), c]).sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : 1))) { if (free < 1) break; const g = P.D.get(c), px = g.a.c[g.ix.get(D)], w = Math.floor(amt / px); if (w < 1) continue; const u = px * (1 + sl) * bf, q = Math.min(w, Math.floor(bud / u)); if (q < 1 || (q < w && q * px < amt / 2)) continue; pend.push([c, q]); bud -= q * u; free--; }
  });
  return { eq, buys };
}
const daysOf = (univ, a, b) => [...new Set([...univ.values()].flatMap((d) => d.d.filter((x) => x >= a && x <= b)))].sort();
function book(cfg, univ, S) {
  const r = [];
  if (intraday(cfg)) { /* 장중 돌파 전략은 가상 계좌가 지원하지 않아 예전 방식(종목별 매매를 계좌 하나로 합치기) */
    const a = SM.paNew({ sid: 'x', cfg, start: FROM, cash: CASH, slots: 20, slip: 0.2 }), it = []; a.last = TO; for (const [c, d] of univ) { const x = SM.paBtItem(a, c, d, c, S); if (x) it.push(x); }
    for (let k = 0; k < RUNS; k++) r.push(curve((SM.portfolioReplay(it, { capital: CASH, perStock: 0, slots: 20, rank: (q, D) => SM.drawOf(D + '#' + k, q.code) }, S).equity || []).map((e) => [e.d, CASH + e.v]), CASH));
  } else { const P = prep(cfg, univ, S), days = daysOf(univ, FROM, TO); for (let k = 0; k < RUNS; k++) r.push(curve(run(P, days, k, {}, S).eq, CASH)); }
  const g = (k) => med(r.map((x) => x[k])), al = r.map((x) => x.all); return [g('all'), g('dd'), g('a'), g('b'), Math.min(...al), Math.max(...al)].map(Math.round);
}
/* 장별 성적(EX_REG): 하루 수익을 그날이 하락장이었는지 상승장이었는지로 나눠 각각 연 %로. 장 구분은 앱과 같음(코스피 전날 종가가 120일 평균 위면 상승장, tools/edge.js regimeOf) */
function byReg(eq, base, reg) { const o = { u: [0, 0], d: [0, 0] }; let p = base; for (const [D, v] of eq) { const g = Math.log(v / p), k = reg.get(D); p = v; if (k == null) continue; const q = k ? o.u : o.d; q[0] += g; q[1]++; } const y = (q) => (q[1] ? (Math.exp((q[0] / q[1]) * 245) - 1) * 100 : 0); return { d: y(o.d), u: y(o.u), nd: o.d[1], nu: o.u[1] }; }
function regBook(cfg, univ, S, reg) { if (intraday(cfg)) return null; const P = prep(cfg, univ, S), days = daysOf(univ, FROM, TO), r = []; for (let k = 0; k < RUNS; k++) r.push(byReg(run(P, days, k, {}, S).eq, CASH, reg)); return [med(r.map((x) => x.d)), med(r.map((x) => x.u))].map(Math.round); }
/* 비교 기준: 그때 시세가 있는 종목을 모두 같은 금액씩 사서 들고 있다가 해마다 첫 거래일에 다시 같은 금액으로 맞춤(비용은 뺌, 새로 상장된 종목도 그때 들어옴) */
function hold(univ) {
  const Q = [...univ.values()].map((d) => ({ d, m: new Map(d.d.map((x, i) => [x, i])) })), days = [...new Set(Q.flatMap((q) => q.d.d.filter((x) => x >= FROM && x <= TO)))].sort(), out = []; let eq = 1, base = 1, H = null, key = '';
  for (const D of days) {
    if (H) { let s = 0; for (const h of H) { const i = h.q.m.get(D); if (i != null) h.p = h.q.d.c[i]; s += h.p / h.b; } eq = base * s / H.length; }
    if (D.slice(0, 4) !== key) { key = D.slice(0, 4); base = eq; H = Q.filter((q) => q.m.has(D)).map((q) => { const p = q.d.c[q.m.get(D)]; return { q, b: p, p }; }); }
    out.push([D, eq]);
  }
  return curve(out, 1);
}
function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'reg' || cmd === 'reg-write') { /* node tools/acct.js reg out.json [전략id…] → reg-write a.json b.json … (backtest.js 의 REGB 줄) */
    if (cmd === 'reg-write') { const o = {}; rest.forEach((f) => Object.assign(o, JSON.parse(fs.readFileSync(f, 'utf8')))); const f = path.join(R, 'backtest.js'), s = fs.readFileSync(f, 'utf8'), re = /const REGB = .*;/; if (!re.test(s)) throw new Error('REGB 줄이 없음'); const v = Object.assign({}, SM.EX_REG, o), keys = ['_mkt', ...SM.EXAMPLES.map((e) => e.id)].filter((k) => v[k]); fs.writeFileSync(f, s.replace(re, () => `const REGB = ${JSON.stringify(Object.fromEntries(keys.map((k) => [k, v[k]])))};`)); console.log(keys.length + '개 저장'); return; }
    const E = require('./edge.js'), N = require('./notify.js'), { univ } = N.loadWide(R, N.loadUniverse(R)), S = SM.DEFAULT_SETTINGS(), [out, ...ids] = rest, o = {}, L = fs.readFileSync(path.join(R, 'data/index/KOSPI.csv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split(',')), reg = E.regimeOf({ d: L.map((q) => q[0]), c: L.map((q) => +q[4]) }).by;
    if (!ids.length || ids.includes('_mkt')) { const m = E.marketOf(univ), q = byReg(m.days.filter((d) => d >= FROM && d <= TO).map((d) => [d, Math.exp(m.c.get(d))]), Math.exp(m.c.get(m.days.filter((d) => d < FROM).pop())), reg); o._mkt = [q.d, q.u, q.nd, q.nu].map(Math.round); }
    for (const e of SM.EXAMPLES) { if (ids.length && !ids.includes(e.id)) continue; const cfg = e.mk(), v = regBook(cfg, univ, S, reg); if (v) o[e.id] = [...v, SM.cfgVer(cfg)]; fs.writeFileSync(out, JSON.stringify(o)); console.log(e.id, JSON.stringify(o[e.id])); } fs.writeFileSync(out, JSON.stringify(o)); return;
  }
  if (cmd === 'write') { const o = {}; rest.forEach((f) => Object.assign(o, JSON.parse(fs.readFileSync(f, 'utf8')))); const keys = SM.EXAMPLES.map((e) => e.id).filter((k) => o[k] || (SM.EX_BOOK || {})[k]), b = o._hold || (SM.EX_BOOK || {})._hold, f = path.join(R, 'backtest.js'), s = fs.readFileSync(f, 'utf8'), re = /const BOOK = .*;/; if (!re.test(s)) throw new Error('BOOK 줄이 없음');
    const v = Object.assign({ _hold: b }, Object.fromEntries(keys.map((k) => [k, o[k] || SM.EX_BOOK[k]]))); fs.writeFileSync(f, s.replace(re, () => `const BOOK = ${JSON.stringify(v)};`)); console.log(keys.length + '개 저장'); return; }
  const N = require('./notify.js'), { univ } = N.loadWide(R, N.loadUniverse(R)), S = SM.DEFAULT_SETTINGS(), o = {}, h = hold(univ); o._hold = [h.all, h.dd, h.a, h.b].map(Math.round);
  for (const e of SM.EXAMPLES) { if (rest.length && !rest.includes(e.id)) continue; const t = Date.now(), cfg = e.mk(); o[e.id] = [...book(cfg, univ, S), SM.cfgVer(cfg)]; fs.writeFileSync(cmd, JSON.stringify(o)); console.log(e.id, JSON.stringify(o[e.id]), ((Date.now() - t) / 1000).toFixed(1) + '초'); }
}
module.exports = { byReg, regBook, curve, hold, book, prep, run, daysOf, FROM, MID, TO };
if (require.main === module) main();
