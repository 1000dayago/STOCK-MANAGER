/* 기준 대조: 같은 전략·같은 날이면 백테스트, 가상 계좌(=모의 자동 주문), 텔레그램 후보가 같은 종목을 새로 사야 함.
   저장소에 수집된 실제 시세로 기본 제공 전략 전부를 돌립니다. 장중 가격에 체결하는 전략(돌파·Oops)은 가상 계좌가 지원하지 않아 뺍니다. */
const assert = require('assert'), path = require('path'), R = path.join(__dirname, '..');
const SM = require('../core.js'); require('../backtest.js'); require('../paper-auto.js'); const N = require('../tools/notify.js');
const { univ } = N.loadWide(R, N.loadUniverse(R)), S = SM.DEFAULT_SETTINGS(), K = SM.market.KOSPI.d, STEP = +(process.env.PARITY_STEP || 2); // 종목을 하나씩 건너뛰어 빠르게(1 = 전체)
const BARS = 420, cut = (d, D1) => { const j = d.d.indexOf(D1); if (j < 0) return null; const o = {}; for (const k in d) o[k] = Array.isArray(d[k]) && d[k].length === d.d.length ? d[k].slice(Math.max(0, j - BARS), j + 1) : d[k]; return o; }; // 그날까지 최근 420봉만(속도)
const pick = [...univ].filter((_, i) => i % STEP === 0), days = ['2025-07-10', '2026-04-15', '2026-12-03', K[K.length - 2]], bad = []; let total = 0, extra = 0, n = 0;
const sets = days.map((D) => { const D1 = K[K.indexOf(D) + 1]; return [D, D1, pick.map(([c, d]) => [c, d.d.includes(D) ? cut(d, D1) : null]).filter((x) => x[1])]; });
for (const e of SM.EXAMPLES) {
  const cfg = e.mk(), rules = [cfg.entries].concat(cfg.rules || []); if (rules.some((r) => SM.exprLeaves(SM.exprOf(r)).some((c) => c.type === 'volBreak' || c.type === 'oops'))) continue; n++;
  for (const [D, D1, all] of sets) {
    const a = SM.paNew({ sid: 'x', cfg, start: D, cash: 1e12, slots: 50, slip: 0 }), P = new Set(), B = new Set();
    for (let i = 0; i < all.length; i += 50) for (const o of SM.paPlan(a, new Map(all.slice(i, i + 50)), D, S, {}).orders) P.add(o.code); /* 칸은 50개까지라 50종목씩 */
    for (const [c, d] of all) { const it = SM.paBtItem(Object.assign({}, a, { last: D1 }), c, d, c, S); if (it && (it.res.openLots || []).map((l) => l.date).concat(it.res.trades.map((t) => t.buyDate)).includes(D1)) B.add(c); }
    const st = SM.normalizeState({ strategies: [{ id: 'x', name: 'x', cfg, folder: '' }], settings: { myStrats: ['x'] } }), T = new Set(SM.myPlan(st, new Map(all), { top: 0, date: D }).buys.map((x) => x.code));
    total += B.size; if ((cfg.rules || []).length) extra += B.size;
    const diff = (x, y) => [...x].filter((c) => !y.has(c)), df = [diff(B, P), diff(P, B), diff(B, T), diff(T, B)]; if (df.some((x) => x.length)) bad.push(`${e.id} ${D} 백테스트만/가상만 ${df[0].length}/${df[1].length} · 백테스트만/텔레그램만 ${df[2].length}/${df[3].length} 예: ${df.flat()[0]}`);
  }
}
try { assert.deepEqual(bad, []); assert.ok(total > 200 && extra > 10, `신호가 너무 적음 ${total}/${extra}`); console.log(`✓ 기준 대조: 전략 ${n}개 · ${days.length}일 · ${pick.length}종목 · 신호 ${total}건(추가 규칙 전략 ${extra}건) 모두 일치\n1 passed`); } catch (err) { console.log('✗ 기준 대조', bad.slice(0, 20).join('\n  ') || err.message); process.exitCode = 1; }
