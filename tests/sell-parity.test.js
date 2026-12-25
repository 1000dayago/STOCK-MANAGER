/* 매도까지 대조: 가상 계좌(paStep: 신호 → 주문 → 다음 날 시가 체결)를 실제 시세로 하루씩 굴려, 산 날·판 날·체결가가 같은 전략의 백테스트와 모두 같은지 봄.
   칸과 돈이 모자라지 않게 해 규칙만 비교. 상한가 시작처럼 가상 계좌만 못 사는 경우는 그 종목을 그날부터 뺌(실제로 못 사는 것이 맞음).
   SELL_BARS=굴릴 거래일 수, SELL_STEP=종목 간격(1 = 전체), SELL_PART=0~2 로 나눠 돌릴 수 있음 */
const assert = require('assert'), path = require('path'), R = path.join(__dirname, '..');
const SM = require('../core.js'); require('../backtest.js'); require('../paper-auto.js'); const N = require('../tools/notify.js');
const { univ } = N.loadWide(R, N.loadUniverse(R)), S = SM.DEFAULT_SETTINGS(), K = SM.market.KOSPI.d, BARS = +(process.env.SELL_BARS || 250), STEP = +(process.env.SELL_STEP || 14), PART = process.env.SELL_PART, WARM = 420;
const START = K[K.length - BARS], END = K[K.length - 1], from = K[Math.max(0, K.length - BARS - WARM)];
const cut = (d) => { const j = d.d.findIndex((x) => x >= from); if (j < 0) return null; const o = {}; for (const k in d) o[k] = Array.isArray(d[k]) && d[k].length === d.d.length ? d[k].slice(j) : d[k]; return o; };
const U = new Map([...univ].filter((_, i) => i % STEP === 0).map(([c, d]) => [c, cut(d)]).filter((x) => x[1])), bad = [], live = {}; let nb = 0, ns = 0, n = 0, no = 0; assert.ok(U.size <= 50, '칸은 50개까지');
SM.EXAMPLES.forEach((e, i) => {
  if (PART != null && i % 3 !== +PART) return; const cfg = e.mk(), rules = [cfg.entries].concat(cfg.rules || []); if (rules.some((r) => SM.exprLeaves(SM.exprOf(r)).some((c) => c.type === 'volBreak' || c.type === 'oops'))) return; n++;
  const a = SM.paNew({ sid: 'x', cfg, start: START, cash: 1e11, slots: 50, slip: 0 }); a.fills = []; SM.paStep(a, U, S, { end: END });
  const F = new Map(), stop = new Map(); for (const f of a.fills) { if (f.st !== 'ok') { if (!stop.has(f.code)) stop.set(f.code, f.d); no++; continue; } const k = `${f.code} ${f.side} ${f.d}`; F.set(k, f.px); }
  const B = new Map(); for (const [c, d] of U) { const it = SM.paBtItem(Object.assign({}, a, { last: END }), c, d, c, S); if (!it) continue; for (const t of it.res.trades) { B.set(`${c} B ${t.buyDate}`, t.buyPrice); B.set(`${c} S ${t.sellDate}`, t.sellPrice); } for (const l of it.res.openLots || []) B.set(`${c} B ${l.date}`, l.price); }
  const skip = (k) => { const [c, , d] = k.split(' '); return stop.has(c) && d >= stop.get(c); }, df = [];
  for (const [k, p] of B) if (!skip(k)) { k.includes(' S ') ? ns++ : nb++; if (!F.has(k)) df.push('백테스트만 ' + k); else if (Math.abs(F.get(k) / p - 1) > 1e-6) df.push(`체결가 ${k} ${p}/${F.get(k)}`); } for (const k of F.keys()) if (!B.has(k) && !skip(k)) df.push('가상만 ' + k);
  if (df.length) bad.push(`${e.id} ${df.length}건 예: ${df.slice(0, 3).join(' · ')}`);
});
/* 계좌 성적의 빠른 계산(tools/acct.js run)이 가상 계좌와 같은지: 칸을 5개로 줄여 신호가 넘칠 때의 추첨·다시 사기까지 비교 */
const AC = require('../tools/acct.js'), book = [];
[['nw-brk', 'k-ma60', 'fl-pure'], ['tr-ens', 'k-bb'], ['mg-hi', 'k-ma20']].forEach((ids, k) => { if (PART != null && k !== +PART) return; for (const id of ids) { const cfg = SM.EXAMPLES.find((x) => x.id === id).mk(), o = { cash: 1e7, slots: 5, slip: 0.2 }, a = SM.paNew(Object.assign({ sid: 'x', cfg, start: START }, o)); SM.paStep(a, U, S, { end: END }); const r = AC.run(AC.prep(cfg, U, S), AC.daysOf(U, START, END), null, o, S), A = a.fills.filter((f) => f.side === 'B' && f.st === 'ok').map((f) => f.code + f.d).sort().join(), B = r.buys.sort().join(), x = r.eq[r.eq.length - 1][1], y = a.eq[a.eq.length - 1][1]; book.push(`${id} ${A.split(',').length}건 ${((y / 1e7 - 1) * 100).toFixed(1)}%`); if (A !== B || Math.abs(x / y - 1) > 0.002) bad.push(`계좌 계산 ${id}: 가상 ${Math.round(y)} 빠른 계산 ${Math.round(x)} 매수 ${A === B ? '같음' : '다름'}`); } });
try { assert.deepEqual(bad, []); assert.ok(ns > 100, `매도가 너무 적음 ${ns}`); console.log(`✓ 매도까지 대조: 전략 ${n}개 · ${BARS}거래일 · ${U.size}종목 · 매수 ${nb}건 · 매도 ${ns}건의 날짜와 체결가가 모두 일치(실제로 못 사거나 못 판 ${no}건은 뺌)\n✓ 계좌 성적 계산도 가상 계좌와 같음(5칸): ${book.join(' · ')}\n1 passed`); } catch (err) { console.log('✗ 매도까지 대조', bad.slice(0, 20).join('\n  ') || err.message, `(매수 ${nb} 매도 ${ns})`); process.exitCode = 1; }
