#!/usr/bin/env node
/* tools/edge.js — 시장 대비 성적과 자동 등급: 전략이 산 종목이 같은 기간 ‘전체 종목(약 350개)을 똑같이 샀을 때’보다 얼마나 더 벌었는지(매매 1회당 %p).
   - data/edge-base.json : 과거 성적(2017-12-01 ~ BASE_TO). 한 번 계산해 고정. 전략 설정이 바뀌면 그 전략만 다시: node tools/edge.js base [전략id…]
   - data/edge.json      : 과거 + 새 기록(BASE_TO 다음 거래일부터) + 합친 값·등급. 매일 저녁 서버가 새로 계산: node tools/edge.js
   매매는 전략 규칙 그대로(다음 거래일 시가에 사고 전략의 매도 규칙으로 팖, 한 종목은 한 번에 하나). 아직 안 판 매매는 마지막 종가로 넣음(빼면 빨리 손절한 것만 세어져 나쁘게 치우침).
   한계: 지금 상장된 종목만 씀(생존 편향), 과거 성적은 전략을 고를 때 본 기간과 겹침.
   합치는 규칙(처음에 정하고 고정, 결과를 보고 바꾸지 않음): 과거 = 12개월치로 치고, 새 기록 m개월(매매 10건당 1개월을 넘지 못함)과 가중 평균. */
'use strict';
const fs = require('fs'), path = require('path');
const SM = require('../core.js'); require('../backtest.js'); require('../paper-auto.js');
const BASE_FROM = '2017-12-01', BASE_TO = '2026-12-24', HALF = '2023', COST = 0.006, PRIOR = 12, UP = { n: 30, m: 3 }, DOWN = 10, JUMP = 0.31, MIN = 0.005, WARM = 420, RUN = 400, REG = 120;
const r4 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 1e4) / 1e4);

// 전체 종목 똑같이 산 시장: 날마다 시가까지(밤사이)·종가까지(장중) 누적 로그 수익
function marketOf(univ) {
  const sum = new Map();
  for (const d of univ.values()) { const a = SM.adjustSplits(d).data; for (let i = 1; i < a.d.length; i++) { if (!(a.o[i] > 0) || Math.abs(a.c[i] / a.c[i - 1] - 1) > JUMP) continue; const x = sum.get(a.d[i]) || [0, 0, 0]; x[0] += a.o[i] / a.c[i - 1] - 1; x[1] += a.c[i] / a.o[i] - 1; x[2]++; sum.set(a.d[i], x); } }
  const days = [...sum.keys()].sort(), o = new Map(), c = new Map(); let l = 0; for (const D of days) { const x = sum.get(D); l += Math.log(1 + x[0] / x[2]); o.set(D, l); l += Math.log(1 + x[1] / x[2]); c.set(D, l); }
  return { days, o, c };
}
// 전략 하나의 매매: [[매수일, 수익률(비용 뺌), 같은 기간 시장, 아직 보유 중 1/0]]
function tradesOf(cfg, univ, mk, from, to, settings, warm) {
  /* warm: 새 기록용. RUN 거래일 전부터 돌려 그때 이미 들고 있던 종목을 이어받고(빈손으로 시작하면 매수가 부풀려짐), from 뒤에 산 매매만 셈. 그 앞 WARM 봉은 지표 준비용 */
  const T = [], start = warm ? mk.days[Math.max(0, mk.days.findIndex((x) => x >= from) - RUN)] : from, end = to || mk.days[mk.days.length - 1];
  for (const [code, full] of univ) {
    let d = full; if (warm) { const j = d.d.findIndex((x) => x >= start); if (j < 0) continue; const k = Math.max(0, j - warm), n = d.d.length; d = {}; for (const q in full) d[q] = Array.isArray(full[q]) && full[q].length === n ? full[q].slice(k) : full[q]; }
    const a = SM.paNew({ sid: 'x', cfg, start, cash: 1e9, slots: 20, slip: 0 }); a.last = end; const it = SM.paBtItem(a, code, d, code, settings); if (!it) continue;
    const A = it.data, at = new Map(A.d.map((x, i) => [x, i])), g = new Map(), get = (b, px) => { let q = g.get(b); if (!q) g.set(b, (q = { px, n: 0, v: 0, m: 0, e: b, open: 0 })); return q; };
    const lv = (D, px) => (at.has(D) && Math.abs(px / A.o[at.get(D)] - 1) < 1e-6 ? mk.o : mk.c).get(D);
    for (const t of it.res.trades) { const q = get(t.buyDate, t.buyPrice); q.n += t.qty; q.v += t.qty * t.sellPrice; q.m += t.qty * Math.exp(lv(t.sellDate, t.sellPrice) - lv(t.buyDate, t.buyPrice)); if (t.sellDate > q.e) q.e = t.sellDate; }
    const li = A.d.reduce((m, x, i) => (x <= end ? i : m), -1);
    for (const l of it.res.openLots || []) { const q = get(l.date, l.price); q.n += l.qty; q.v += l.qty * A.c[li]; q.m += l.qty * Math.exp(mk.c.get(A.d[li]) - lv(l.date, l.price)); q.e = A.d[li]; q.open = 1; }
    for (const [b, q] of g) {
      if (b < from) continue;
      let bad = false; for (let i = at.get(b); i <= at.get(q.e); i++) if (i > at.get(b) && Math.abs(A.c[i] / A.c[i - 1] - 1) > JUMP) bad = true; /* 하루 ±30%를 넘는 변화 = 분할·감자 등 자료로 가릴 수 없는 일 → 뺌 */
      const r = q.v / q.n / q.px - 1 - COST, m = q.m / q.n - 1; if (!bad && isFinite(r) && isFinite(m)) T.push([b, r, m, q.open]);
    }
  }
  return T;
}
/* 상승장·하락장: 산 날 전날의 코스피 종가가 최근 120일 평균(전날 포함)보다 위면 상승장. 그날 아침에 이미 알 수 있던 값만 씀. next = 다음 거래일의 장 */
function regimeOf(m) {
  const by = new Map(), out = { by, next: null }; if (!m || !m.d || m.d.length < REG) return out; let s = 0, turn = '';
  for (let i = 0; i < m.d.length; i++) { s += m.c[i]; if (i >= REG) s -= m.c[i - REG]; if (i < REG - 1) continue; const up = m.c[i] > s / REG; if (out.next !== up) turn = m.d[i]; out.next = up; out.gap = r4(m.c[i] / (s / REG) - 1); if (i + 1 < m.d.length) by.set(m.d[i + 1], up); }
  out.at = m.d[m.d.length - 1]; out.turn = turn; return out;
}
const splitReg = (T, by) => ({ u: T.filter((x) => by.get(x[0]) === true), d: T.filter((x) => by.get(x[0]) === false) });
const regBase = (T, by) => { const s = splitReg(T, by), f = (L) => { const q = sumOf(L, (x) => x.slice(0, 7)); return [q.n, q.win, q.avg, q.ex, q.se]; }; return { u: f(s.u), d: f(s.d) }; };
/* 장별 과거 + 새 기록: 등급과 같은 규칙(과거 12개월치, 새 기록 10건당 1개월까지). 과거가 30건 미만이면 건수대로 섞음. [건수, 승률, 평균, 시장보다 더 번 몫, 오차, 그중 새 기록 건수] */
function regMix(p, q) {
  if (!q || !q.n) return [...p, 0]; if (!p[0]) return [q.n, q.win, q.avg, q.ex, q.se, q.n];
  const a = p[0] < 30 ? p[0] : PRIOR, b = p[0] < 30 ? q.n : q.m || 0, w = (x, y) => r4((a * x + b * y) / (a + b)), sq = q.se || (p[4] || 0) * Math.sqrt(p[0] / q.n); return [p[0] + q.n, w(p[1], q.win), w(p[2], q.avg), w(p[3], q.ex), p[4] == null ? null : r4(Math.sqrt((a * p[4]) ** 2 + (b * sq) ** 2) / (a + b)), q.n];
}
const week = (x) => Math.floor((Date.parse(x) / 864e5 + 3) / 7);
// 요약. 같은 달(새 기록은 같은 주)에 산 종목은 함께 오르내리므로 묶어서 오차를 잡음
function sumOf(T, key) {
  const n = T.length; if (!n) return { n: 0, win: null, avg: null, ex: null, se: null, g: 0 }; const e = T.map((x) => x[1] - x[2]), ex = e.reduce((a, b) => a + b, 0) / n, m = new Map(); T.forEach((x, i) => { const k = key(x[0]); m.set(k, (m.get(k) || 0) + e[i] - ex); });
  let c = 0; for (const v of m.values()) c += v * v; const g = m.size; return { n, win: r4(T.filter((x) => x[1] > 0).length / n), avg: r4(T.reduce((a, x) => a + x[1], 0) / n), ex: r4(ex), se: g > 1 ? r4(Math.sqrt((c * g) / (g - 1)) / n) : null, g };
}
const baseOf = (T) => { const p = sumOf(T, (x) => x.slice(0, 7)); p.a = sumOf(T.filter((x) => x[0] < HALF), (x) => x.slice(0, 7)).ex; p.b = sumOf(T.filter((x) => x[0] >= HALF), (x) => x.slice(0, 7)).ex; return p; };
const liveOf = (T, tdays) => { const q = sumOf(T, week); q.open = T.filter((x) => x[3]).length; q.m = r4(Math.min(new Set(T.map((x) => x[0].slice(0, 7))).size, q.n / 10, tdays / 21)); return q; };
// 등급 3 뚜렷함(오차의 2배 넘게, 기간을 나눠도 두 구간 이상 플러스) · 2 조금 나음 · 1 비슷함(±0.5%p) · 0 못함
const level = (ex, se, pos) => (ex >= MIN ? (se > 0 && ex / se >= 2 && pos >= 2 ? 3 : 2) : ex > -MIN ? 1 : 0);
function gradeOf(p, q) {
  const pos0 = (p.a > 0) + (p.b > 0), g0 = level(p.ex, p.se, pos0), out = { ex: p.ex, g: g0, g0, w: 0, warn: 0 }; if (!q || !q.n) return out;
  const m = q.m || 0, ex = (PRIOR * p.ex + m * q.ex) / (PRIOR + m), sq = q.se || p.se * Math.sqrt(p.n / q.n), se = Math.sqrt((PRIOR * p.se) ** 2 + (m * sq) ** 2) / (PRIOR + m), ripe = q.n >= UP.n && m >= UP.m;
  let g = level(ex, se, pos0 + (ripe && q.ex > 0 ? 1 : 0)); if (g > g0 && !ripe) g = g0; if (g < g0 && q.n < DOWN) g = g0; /* 올릴 때는 느리게(30건·3개월), 내릴 때는 빠르게(10건) */
  return { ex: r4(ex), g, g0, w: r4(m / (PRIOR + m)), warn: q.n >= DOWN && q.g >= 4 && q.ex < 0 && q.se > 0 && q.ex / q.se <= -1.5 ? 1 : 0 };
}
const listOf = () => SM.EXAMPLES.filter((e) => !SM.CAUTION_IDS.includes(e.id)).map((e) => ({ id: e.id, cfg: e.mk() })).filter((e) => (e.cfg.market || 'KR') === 'KR').map((e) => Object.assign(e, { ver: SM.cfgVer(e.cfg) }));
// 지금 전략 자체의 시장 조건(지수)에 막혀 사지 않는 전략인지
const shut = (cfg, at) => { if (!at) return false; const g = SM.paGate(SM.paNew({ sid: 'x', cfg, start: at }), at); return !!(g && !g.ok); };
// 새 기록까지 합친 결과
function build(base, univ, opt) {
  opt = opt || {}; const mk = marketOf(univ), since = mk.days.find((x) => x > base.to) || '', td = mk.days.filter((x) => x > base.to).length, S = SM.DEFAULT_SETTINGS(), rg = regimeOf((SM.market || {}).KOSPI), out = { v: 1, from: base.from, to: base.to, since, at: mk.days[mk.days.length - 1], days: td, mkt: rg.next == null ? null : { up: rg.next ? 1 : 0, at: rg.at, gap: rg.gap, since: rg.turn }, strategies: {} };
  for (const e of opt.list || listOf()) { const p = base.strategies[e.id]; if (!p || p.ver !== e.ver) continue; const T = since ? tradesOf(e.cfg, univ, mk, since, '', S, WARM) : null, q = T ? liveOf(T, td) : null, L = T && p.r ? splitReg(T, rg.by) : null, r = p.r ? { u: regMix(p.r.u, L && liveOf(L.u, td)), d: regMix(p.r.d, L && liveOf(L.d, td)) } : null; out.strategies[e.id] = Object.assign({ ver: e.ver, p: { n: p.n, win: p.win, ex: p.ex, a: p.a, b: p.b }, q: q && q.n ? { n: q.n, win: q.win, ex: q.ex, open: q.open, m: q.m } : null, r }, gradeOf(p, q), shut(e.cfg, rg.at) ? { off: 1 } : null); }
  return out;
}
module.exports = { regimeOf, regBase, regMix, marketOf, tradesOf, sumOf, baseOf, liveOf, gradeOf, build, listOf, BASE_FROM, BASE_TO, PRIOR };

if (require.main === module) {
  const R = path.join(__dirname, '..'), dir = path.join(R, 'data'), N = require('./notify.js'), t0 = Date.now(), fb = path.join(dir, 'edge-base.json'), { univ } = N.loadWide(R, N.loadUniverse(R)), args = process.argv.slice(2);
  if (args[0] === 'base') { // 고정 과거 성적 만들기(전략 하나에 약 30초). EDGE_OUT 으로 다른 곳에 저장 가능
    const f = process.env.EDGE_OUT || fb, o = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { v: 1, from: BASE_FROM, to: BASE_TO, strategies: {} }, mk = marketOf(univ), S = SM.DEFAULT_SETTINGS();
    for (const e of listOf()) { if (args.length > 1 && !args.includes(e.id)) continue; const T = tradesOf(e.cfg, univ, mk, BASE_FROM, BASE_TO, S); o.strategies[e.id] = Object.assign({ ver: e.ver }, baseOf(T), { r: regBase(T, regimeOf(SM.market.KOSPI).by) }); fs.writeFileSync(f, JSON.stringify(o, null, 1) + '\n'); if (process.env.EDGE_DUMP) fs.writeFileSync(path.join(process.env.EDGE_DUMP, e.id + '.json'), JSON.stringify(T)); console.log(e.id, JSON.stringify(o.strategies[e.id])); }
  } else { const r = build(JSON.parse(fs.readFileSync(fb, 'utf8')), univ); fs.writeFileSync(path.join(dir, 'edge.json'), JSON.stringify(r) + '\n'); console.log(`시장 대비 성적: 기준일 ${r.at} · 새 기록 ${r.days}거래일 · 전략 ${Object.keys(r.strategies).length}개 · ${Math.round((Date.now() - t0) / 1000)}초`); }
}
