#!/usr/bin/env node
/* tools/research.js — 전략 검증 도구(언제든 같은 방식으로 다시 돌릴 수 있게 저장소에 둠, 외부 패키지 없음)
 *
 *  eval       전략별 연환산 수익률(투입한 돈 × 묶여 있던 기간 기준)·앞 70%/뒤 30%·이익 종목 비율 + 신뢰 범위(종목 단위 부트스트랩)
 *  walk       워크포워드: 해마다 ‘직전 N년 성적이 가장 좋았던 전략’을 골라 다음 1년에 써 봄 → 과거 1등 고르기가 실제로 통하는지
 *  portfolio  포트폴리오 단위: 총 자금·동시 보유 종목 수·종목당 한도를 지키며 여러 종목 신호를 한 계좌로 굴림(현금 부족으로 못 산 신호 포함)
 *
 * 사용 예:
 *   node tools/research.js eval all                         # 앱 자동 수집 37종목(data/)
 *   node tools/research.js eval k-bb,bb-sq --data research-data --new-only   # 검증용 350종목 중 37종목을 뺀 처음 보는 종목
 *   node tools/research.js walk all --data research-data --train 3
 *   node tools/research.js portfolio k-bb --data research-data --capital 10000000 --max 10 --per 3000000 --qty 1000000   (--qty: 1회 매수 금액)
 *   공통: --slip 0.2(체결 불리 %, 기본 0.2) --json 결과.json --min-years 9
 * 검증용 자료 받기: node tools/universe.js fetch research-data
 * 주의: 과거 값이며 앞으로를 보장하지 않습니다. 검증용 종목도 지금 상장 종목만이라 생존 편향이 남습니다.
 */
'use strict';
const fs = require('fs'), path = require('path');
const SM = require('../core.js'); require('../backtest.js');
const ROOT = path.join(__dirname, '..'), DAY = 86400000;

/* ---------- 자료 ---------- */
function loadIndex(root) {
  require('./earn.js').loadInto(SM, path.join(root || ROOT, 'data'));
  for (const sym of ['KOSPI', 'KOSDAQ']) {
    const f = path.join(root || ROOT, 'data/index', sym + '.csv'); if (!fs.existsSync(f)) continue;
    const t = SM.splitTable(fs.readFileSync(f, 'utf8')); if (t.error) continue; const r = SM.buildDataset(t, SM.analyzeTable(t).cols, { unit: 'shares', useAdj: false }); if (!r.error) SM.market[sym] = { d: r.data.d, c: r.data.c };
  }
}
// 시세 CSV + 수급 CSV → 앱과 같은 데이터(분할 보정 포함)
function buildData(pxText, flowText) {
  const pl = String(pxText || '').trim().split('\n'); if (pl.length < 3) return null;
  const fm = {}; for (const l of String(flowText || '').trim().split('\n').slice(1)) { const x = l.split(','); if (x.length >= 4) fm[x[0]] = x.slice(1, 4); }
  const rows = [pl[0] + ',외국인,기관,개인'].concat(pl.slice(1).map((l) => l + ',' + (fm[l.split(',')[0]] || ['', '', '']).join(',')));
  const t = SM.splitTable(rows.join('\n')); if (t.error) return null; const r = SM.buildDataset(t, SM.analyzeTable(t).cols, { unit: 'shares', useAdj: false }); return r.error ? null : SM.adjustSplits(r.data).data;
}
const yearsOf = (d) => (Date.parse(d.d[d.d.length - 1]) - Date.parse(d.d[0])) / DAY / 365.25;
// opt: { data: 'data'|'research-data'|경로, newOnly, minYears }
function loadStocks(opt = {}) {
  const dir = path.resolve(ROOT, opt.data || 'data'), research = !fs.existsSync(path.join(dir, 'watchlist.json')) || path.basename(dir) !== 'data';
  const own = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/watchlist.json'), 'utf8')).stocks.map((s) => s.code));
  let list = research && fs.existsSync(path.join(ROOT, 'data/universe.json')) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'data/universe.json'), 'utf8')).stocks : JSON.parse(fs.readFileSync(path.join(ROOT, 'data/watchlist.json'), 'utf8')).stocks;
  if (opt.newOnly) list = list.filter((s) => !own.has(s.code));
  const out = [];
  for (const s of list) {
    const pf = path.join(dir, 'prices', s.code + '.csv'); if (!fs.existsSync(pf)) continue;
    const ff = path.join(dir, 'flow', s.code + '.csv'), data = buildData(fs.readFileSync(pf, 'utf8'), fs.existsSync(ff) ? fs.readFileSync(ff, 'utf8') : '');
    if (!data || data.d.length < 250 || (opt.minYears && yearsOf(data) < opt.minYears)) continue;
    out.push({ code: s.code, name: s.name, market: s.market || 'KR', data: SM.withEarn(data, s.code) });
  }
  return out;
}

/* ---------- 채점 ---------- */
const dd = (a, b) => Math.max(1, (Date.parse(b) - Date.parse(a)) / DAY);
// 투입한 돈 × 묶여 있던 기간(년): 끝까지 못 판 매수도 마지막 날까지 포함
function capitalYears(r) { let d = 0; for (const t of r.trades) d += t.qty * t.buyPrice * Math.max(1, t.days) / 365; for (const l of r.openLots || []) d += l.qty * l.price * dd(l.date, r.lastDate) / 365; return d; }
function withSlip(cfg, slip, qty) { const c = JSON.parse(JSON.stringify(cfg)); c.slip = slip != null ? slip : c.slip != null ? c.slip : 0.2; /* 따로 정하지 않으면 슬리피지 0.2% */ if (qty > 0 && c.qtyMode === 'amount') { const k = qty / (Number(c.qty) || qty); c.qty = qty; if (Number(c.maxInvest) > 0) c.maxInvest = Number(c.maxInvest) * k; (c.rules || []).forEach((r) => { if (Number(r.qty) > 0) r.qty = Number(r.qty) * k; }); } return c; } // qty: 1회 매수 금액을 바꿔 시험(규칙·한도도 같은 비율)
// 한 전략을 여러 종목에: 종목별 손익·투입기간·매수 수를 모아 전체 연환산(Σ손익/Σ투입기간)
function evaluate(cfg, stocks, opt = {}, settings = SM.DEFAULT_SETTINGS()) {
  const per = []; let t = 0, den = 0, n = 0, cl = 0, w = 0, pos = 0, act = 0, yrs = 0, errors = 0;
  for (const s of stocks) {
    const c = withSlip(cfg, opt.slip); if (opt.from) c.from = opt.from; if (opt.to) c.to = opt.to;
    if (opt.split) { const sp = s.data.d[Math.floor(s.data.d.length * 0.7) - 1]; if (opt.split === 'a') c.to = sp; else c.from = s.data.d[s.data.d.indexOf(sp) + 1] || sp; }
    let r; try { r = SM.runBacktest(s.data, c, settings); } catch (e) { r = { error: e.message }; }
    if (r.error) { errors++; continue; }
    const dn = capitalYears(r); per.push({ code: s.code, t: r.summary.total, den: dn, n: r.summary.buyCount });
    t += r.summary.total; den += dn; n += r.summary.buyCount; cl += r.trades.length; w += r.trades.filter((x) => x.pnl > 0).length; yrs += yearsOf(s.data);
    if (r.summary.buyCount >= 3) { act++; if (r.summary.total > 0) pos++; }
  }
  return { y: den ? t / den : 0, pnl: t, n, freq: yrs ? n / yrs : 0, win: cl ? w / cl : 0, pos, act, per, errors };
}
// 종목 단위 부트스트랩: 종목을 복원 추출해 연환산을 다시 계산 → 5%·50%·95% 값(종목에 따라 결과가 얼마나 흔들리는지)
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function bootstrap(per, opt = {}) {
  const P = per.filter((x) => x.den > 0); if (P.length < 3) return null; const it = opt.iters || 2000, r = rng(opt.seed || 12345), v = [];
  for (let k = 0; k < it; k++) { let t = 0, d = 0; for (let j = 0; j < P.length; j++) { const x = P[Math.floor(r() * P.length)]; t += x.t; d += x.den; } v.push(d ? t / d : 0); }
  v.sort((a, b) => a - b); const q = (p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
  return { lo: q(0.05), mid: q(0.5), hi: q(0.95), share: v.filter((x) => x > 0).length / v.length };
}
// 워크포워드: 해마다 직전 train년 성적(연환산)이 가장 좋은 전략(매수 minTrades회 이상)을 골라 그해에 씀
function walkForward(cands, stocks, opt = {}) {
  const train = opt.train || 3, minTrades = opt.minTrades || 30, settings = opt.settings || SM.DEFAULT_SETTINGS();
  const y0 = Math.min(...stocks.map((s) => +s.data.d[0].slice(0, 4))), y1 = Math.max(...stocks.map((s) => +s.data.d[s.data.d.length - 1].slice(0, 4)));
  const cache = new Map(), ev = (c, from, to) => { const k = c.id + from + to; if (!cache.has(k)) cache.set(k, evaluate(c.cfg, stocks, { from, to, slip: opt.slip }, settings)); return cache.get(k); };
  const rows = [];
  for (let Y = y0 + train; Y <= y1; Y++) {
    const trFrom = `${Y - train}-01-01`, trTo = `${Y - 1}-12-31`, teFrom = `${Y}-01-01`, teTo = `${Y}-12-31`;
    const ranked = cands.map((c) => ({ c, tr: ev(c, trFrom, trTo) })).filter((x) => x.tr.n >= minTrades).sort((a, b) => b.tr.y - a.tr.y);
    if (!ranked.length) continue;
    const pick = ranked[0], te = ev(pick.c, teFrom, teTo), all = cands.map((c) => ev(c, teFrom, teTo)), avg = all.reduce((a, x) => a + x.pnl, 0) / Math.max(1e-9, all.reduce((a, x) => a + x.per.reduce((b, p) => b + p.den, 0), 0));
    const best = cands.map((c, k) => ({ id: c.id, y: all[k].y })).sort((a, b) => b.y - a.y)[0];
    rows.push({ year: Y, pick: pick.c.id, trainY: pick.tr.y, testY: te.y, testN: te.n, avgAll: avg, bestThatYear: best.id, bestY: best.y });
  }
  const tot = (k) => { let t = 0, d = 0; for (const r of rows) { const e = k === 'pick' ? ev(cands.find((c) => c.id === r.pick), `${r.year}-01-01`, `${r.year}-12-31`) : null; if (e) { t += e.pnl; d += e.per.reduce((a, p) => a + p.den, 0); } } return d ? t / d : 0; };
  return { rows, pickY: tot('pick') };
}
// 포트폴리오: 각 종목 결과를 날짜순으로 한 계좌에 넣음(총 자금·동시 보유·종목당 한도)
function portfolio(cfg, stocks, opt = {}, settings = SM.DEFAULT_SETTINGS()) {
  const items = []; for (const s of stocks) { const c = withSlip(cfg, opt.slip, opt.qty); let r; try { r = SM.runBacktest(s.data, c, settings); } catch (e) { continue; } if (!r.error) items.push({ code: s.code, name: s.name, market: 'KR', data: s.data, res: r }); }
  const p = SM.portfolioReplay(items, { capital: opt.capital || 10000000, maxStocks: opt.max || 0, perStock: opt.per || 0 }, settings); if (p.error) return p;
  const yrs = Math.max(0.1, (Date.parse(p.last) - Date.parse(p.first)) / DAY / 365.25), end = 1 + p.ret;
  let pk = p.capital, ddPct = 0, eqSum = 0; for (const e of p.equity) { const v = p.capital + e.v; pk = Math.max(pk, v); ddPct = Math.min(ddPct, v / pk - 1); eqSum += v; } // 최대 손실폭은 계좌 고점 대비 %(처음 자금 대비가 아님)
  return Object.assign({ years: yrs, cagr: end > 0 ? Math.pow(end, 1 / yrs) - 1 : -1, exposure: p.avgUse / (eqSum / Math.max(1, p.equity.length)) }, p, { mddPct: ddPct, equity: undefined, stocks: undefined });
}

/* ---------- 명령 ---------- */
function stratList(arg) { const all = SM.EXAMPLES.map((e) => ({ id: e.id, name: e.name, cfg: e.mk() })); if (!arg || arg === 'all') return all.filter((x) => !SM.CAUTION_IDS.includes(x.id)); const ids = arg.split(','); return all.filter((x) => ids.includes(x.id)); }
const pc = (v) => (v == null || !isFinite(v) ? '   -' : (v * 100).toFixed(0).padStart(4) + '%');
function cli(argv) {
  const [cmd, which] = argv; const o = {}; for (let i = 2; i < argv.length; i++) if (argv[i].startsWith('--')) { const k = argv[i].slice(2); o[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; }
  if (!['eval', 'walk', 'portfolio'].includes(cmd)) { console.log('사용: node tools/research.js eval|walk|portfolio <전략id,…|all> [--data research-data] [--new-only] [--slip 0.2] [--json 파일]'); return; }
  loadIndex(); const stocks = loadStocks({ data: o.data, newOnly: !!o['new-only'], minYears: o['min-years'] ? +o['min-years'] : 0 }), slip = o.slip != null ? +o.slip : 0.2, strats = stratList(which);
  console.log(`종목 ${stocks.length}개 · 전략 ${strats.length}개 · 슬리피지 ${slip}%`); const out = [];
  if (cmd === 'eval') {
    console.log('전략'.padEnd(12), '연환산  앞70%  뒤30% | 90% 범위(종목 부트스트랩)   이익 종목  승률  종목당 연');
    for (const s of strats) {
      const f = evaluate(s.cfg, stocks, { slip }), a = evaluate(s.cfg, stocks, { slip, split: 'a' }), b = evaluate(s.cfg, stocks, { slip, split: 'b' }), bs = bootstrap(f.per, { seed: 7 });
      console.log(s.id.padEnd(12), pc(f.y), pc(a.y), pc(b.y), '|', bs ? `${pc(bs.lo)} ~ ${pc(bs.hi)} (이익 확률 ${(bs.share * 100).toFixed(0)}%)` : '-', `${f.pos}/${f.act}`.padStart(9), pc(f.win), f.freq.toFixed(1).padStart(6));
      out.push({ id: s.id, y: f.y, a: a.y, b: b.y, ci: bs, pos: f.pos, act: f.act, win: f.win, freq: f.freq });
    }
  } else if (cmd === 'walk') {
    const w = walkForward(strats, stocks, { train: +(o.train || 3), slip }); out.push(w);
    console.log('시험 연도  고른 전략(직전 성적)          그해 결과  | 전체 평균  그해 실제 1등');
    for (const r of w.rows) console.log(String(r.year).padEnd(8), `${r.pick} (${pc(r.trainY).trim()})`.padEnd(26), pc(r.testY), `(${r.testN}회) |`, pc(r.avgAll), `${r.bestThatYear} ${pc(r.bestY).trim()}`);
    console.log(`‘직전 1등을 고르는’ 방식의 시험 기간 전체 연환산: ${pc(w.pickY).trim()}`);
  } else {
    for (const s of strats) {
      const p = portfolio(s.cfg, stocks, { capital: +(o.capital || 10000000), max: +(o.max || 0), per: +(o.per || 0), qty: +(o.qty || 0), slip });
      if (p.error) { console.log(s.id, p.error); continue; }
      console.log(`${s.id}: ${p.first}~${p.last} 총 수익 ${pc(p.ret).trim()} · 연복리 ${pc(p.cagr).trim()} · 최대 손실폭 ${pc(p.mddPct).trim()} · 평균 투자 비중 ${pc(p.exposure).trim()} · 체결 ${p.accepted}건 · 못 산 신호 ${p.rejected.count}건(현금 ${p.rejected.cash}·종목 수 ${p.rejected.slots}·종목 한도 ${p.rejected.per})`);
      out.push(Object.assign({ id: s.id }, p));
    }
  }
  if (o.json) fs.writeFileSync(o.json, JSON.stringify(out, null, 1));
}
if (require.main === module) cli(process.argv.slice(2));
module.exports = { loadIndex, loadStocks, buildData, evaluate, bootstrap, walkForward, portfolio, capitalYears };
