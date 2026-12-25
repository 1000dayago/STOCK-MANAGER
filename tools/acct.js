/* 기본 전략을 계좌 하나로 굴린 과거 성적(SM.EX_BOOK) 계산. 전략 고르기 화면의 ‘연 N%’와 낙폭에 쓰임.
   넓은 종목(지금 상장된 종목만)·1,000만 원·최대 20종목 같은 비중·이익 재투자·슬리피지 0.2%·수수료·세금, 가상 계좌와 같은 규칙. 같은 날 후보는 무작위 순서 RUNS번의 중간값.
   쓰는 법: node tools/acct.js out.json [전략id…] → 여러 개로 나눠 돌린 뒤 node tools/acct.js write a.json b.json … (backtest.js 의 BOOK 줄을 갈아 끼움)
   값: [전체 연 %, 최대 낙폭 %, ~2022 연 %, 2023~ 연 %, 운 나쁠 때 연 %, 운 좋을 때 연 %, 전략 설정 버전] */
'use strict';
const fs = require('fs'), path = require('path'), R = path.join(__dirname, '..');
const SM = require('../core.js'); require('../backtest.js'); require('../paper-auto.js');
const FROM = '2017-12-01', MID = '2022-12-30', TO = '2026-12-24', RUNS = 8, CASH = 1e7;
const yr = (a, b, x, y) => (Math.pow(y / x, 365.25 / ((Date.parse(b) - Date.parse(a)) / 864e5)) - 1) * 100, med = (a) => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2; };
/* 날짜별 총액 [[날짜, 총액]] → 전체·앞·뒤 연 %와 최대 낙폭 */
function curve(eq, base) { let pk = base, dd = 0, mid = base; for (const [d, v] of eq) { pk = Math.max(pk, v); dd = Math.min(dd, v / pk - 1); if (d <= MID) mid = v; } const end = eq.length ? eq[eq.length - 1][1] : base; return { all: yr(FROM, TO, base, end), dd: dd * 100, a: yr(FROM, MID, base, mid), b: yr(MID, TO, mid, end) }; }
function book(cfg, univ, S) {
  const a = SM.paNew({ sid: 'x', cfg, start: FROM, cash: CASH, slots: 20, slip: 0.2 }), it = []; a.last = TO;
  for (const [c, d] of univ) { const x = SM.paBtItem(a, c, d, c, S); if (x) it.push(x); }
  const r = []; for (let k = 0; k < RUNS; k++) { const p = SM.portfolioReplay(it, { capital: CASH, perStock: 0, slots: 20, rank: (q, D) => SM.drawOf(D + '#' + k, q.code) }, S); r.push(curve((p.equity || []).map((e) => [e.d, CASH + e.v]), CASH)); }
  const g = (k) => med(r.map((x) => x[k])), al = r.map((x) => x.all); return [g('all'), g('dd'), g('a'), g('b'), Math.min(...al), Math.max(...al)].map(Math.round);
}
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
  if (cmd === 'write') { const o = {}; rest.forEach((f) => Object.assign(o, JSON.parse(fs.readFileSync(f, 'utf8')))); const keys = SM.EXAMPLES.map((e) => e.id).filter((k) => o[k] || (SM.EX_BOOK || {})[k]), b = o._hold || (SM.EX_BOOK || {})._hold, f = path.join(R, 'backtest.js'), s = fs.readFileSync(f, 'utf8'), re = /const BOOK = .*;/; if (!re.test(s)) throw new Error('BOOK 줄이 없음');
    const v = Object.assign({ _hold: b }, Object.fromEntries(keys.map((k) => [k, o[k] || SM.EX_BOOK[k]]))); fs.writeFileSync(f, s.replace(re, () => `const BOOK = ${JSON.stringify(v)};`)); console.log(keys.length + '개 저장'); return; }
  const N = require('./notify.js'), { univ } = N.loadWide(R, N.loadUniverse(R)), S = SM.DEFAULT_SETTINGS(), o = {}, h = hold(univ); o._hold = [h.all, h.dd, h.a, h.b].map(Math.round);
  for (const e of SM.EXAMPLES) { if (rest.length && !rest.includes(e.id)) continue; const t = Date.now(), cfg = e.mk(); o[e.id] = [...book(cfg, univ, S), SM.cfgVer(cfg)]; fs.writeFileSync(cmd, JSON.stringify(o)); console.log(e.id, JSON.stringify(o[e.id]), ((Date.now() - t) / 1000).toFixed(1) + '초'); }
}
module.exports = { curve, hold, book, FROM, MID, TO };
if (require.main === module) main();
