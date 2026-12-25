#!/usr/bin/env node
/* tools/cand.js — 넓은 종목(data/uni, 앱 자동 수집에 없는 300여 종목)의 ‘전략별 오늘 후보’를 미리 계산해 data/cand.json 에 저장합니다.
   휴대폰이 300여 종목 × 전략 전부를 시뮬레이션하면 몇 분이 걸리므로, GitHub Actions(매수 신호 알림)에서 수집 직후 한 번 계산해 둡니다.
   - 매수: 앱의 ‘오늘 할 일’과 같은 기준(시뮬레이션이 마지막 봉에서 실제로 사는 규칙만 — 이미 최대 보유·매수 간격·쉬는 날·같은 날 전량 매도에 걸린 것은 뺌)
   - 매도: 그 전략을 10년 전부터 그대로 따랐다면 지금 들고 있을 매수분 중 오늘 팔 신호가 난 것(차트의 S와 같은 계산)
   기본 제공 전략(비용 민감 폴더 제외)만 계산합니다. 앱에서 내가 만든 전략·바꾼 금액은 앱이 따로 맞춥니다.
   사용: node tools/cand.js [저장소 폴더] */
'use strict';
const fs = require('fs'), path = require('path');
const SM = require('../core.js'); require('../backtest.js');
const { withFlowText } = (() => ({ withFlowText: (px, fl) => { if (!fl) return px; const m = new Map(); for (const l of fl.trim().split('\n').slice(1)) { const x = l.split(','); if (x.length >= 4) m.set(x[0], x.slice(1, 4)); } if (!m.size) return px; const L = px.trim().split('\n'); return [L[0] + ',외국인,기관,개인'].concat(L.slice(1).map((l) => l + ',' + (m.get(l.split(',')[0]) || ['', '', '']).join(','))).join('\n') + '\n'; } }))();

function loadData(pxCsv, flCsv) {
  const t = SM.splitTable(withFlowText(pxCsv, flCsv)); if (t.error) return null;
  const r = SM.buildDataset(t, SM.analyzeTable(t).cols, { unit: 'shares', useAdj: false }); if (r.error) return null;
  return SM.adjustSplits(r.data).data; // 앱과 같이 액면분할·병합 보정
}
// 한 종목·한 전략의 오늘 매수(시뮬레이션 상태 기준)와 시뮬레이션 보유분 매도 신호
function candOf(d, cfg, settings) {
  const idx = d.c.length - 1, out = { buy: null, sell: null }; if (idx < 1) return out;
  const stat = SM.entrySignalsAt(d, cfg, idx);
  const dyn = [].concat(SM.exprLeaves(SM.exprOf(cfg.entries)), ...(cfg.rules || []).map((q) => SM.exprLeaves(SM.exprOf(q)))).some((c) => SM.COND_DEFS[c.type] && SM.COND_DEFS[c.type].dyn);
  if (stat.length || dyn) {
    const stt = SM.entryStatusAt(d, cfg, idx, settings);
    if (stt && !stt.sellAll && !stt.rest) for (const sr of stt.rules) { if (sr.why.length || (sr.trig && stt.filled) || !(sr.qty > 0)) continue; if (!out.buy || sr.qty > out.buy.qty) out.buy = { qty: sr.qty, held: stt.held }; }
  }
  const rs = SM.runBacktest(d, Object.assign(JSON.parse(JSON.stringify(cfg)), { from: '', to: '' }), settings);
  if (!rs.error && (rs.openLots || []).length) {
    const lots = rs.openLots.map((l) => ({ date: l.date, qty: l.qty, price: l.price })), sg = SM.exitSignalsAt(d, cfg, lots, idx);
    if (sg && sg.signals.length) {
      const dates = new Set(); let allQ = false; sg.signals.forEach((x) => { if (x.lots === 'all') allQ = true; else x.lots.forEach((k) => dates.add(k)); });
      out.sell = { qty: lots.filter((l) => allQ || dates.has(l.date)).reduce((a, l) => a + l.qty, 0), avg: sg.avg, text: [...new Set(sg.signals.map((x) => x.why + ': ' + x.text))].join(' · ') };
    }
  }
  return out;
}
// 최근 20거래일 평균 거래대금(원): 종가 × 거래량의 평균. 거래량이 없으면 null
function avgValue(d) { if (!d.v) return null; const n = d.c.length; let s = 0, k = 0; for (let i = Math.max(0, n - 20); i < n; i++) { if (d.v[i] != null) { s += d.c[i] * d.v[i]; k++; } } return k ? Math.round(s / k) : null; }
// stocks: [{code, name, data}] → { date, strategies: { 전략id: { b: [[code, qty]], s: [[code, qty, avg, text]] } }, stocks: { code: [name, close, date] } }
function computeCand(stocks, opt = {}) {
  const settings = opt.settings || SM.DEFAULT_SETTINGS();
  const ex = (opt.examples || SM.EXAMPLES.filter((e) => !SM.CAUTION_IDS.includes(e.id))).map((e) => ({ id: e.id, cfg: e.mk() })).filter((e) => (e.cfg.market || 'KR') === 'KR');
  const date = stocks.reduce((a, s) => (s.data.d[s.data.d.length - 1] > a ? s.data.d[s.data.d.length - 1] : a), '');
  const res = { v: 1, date, updatedAt: new Date().toISOString(), strategies: {}, stocks: {} };
  for (const s of stocks) {
    const d = s.data, last = d.d[d.d.length - 1]; if (last !== date) continue; // 그날 거래가 없던 종목(거래정지 등)은 뺌
    for (const e of ex) {
      if (SM.needsFlow(e.cfg) && !(d.frgn && d.frgn.some((v) => v != null))) continue;
      let c; try { c = candOf(d, e.cfg, settings); } catch (err) { continue; }
      if (!c.buy && !c.sell) continue;
      const g = (res.strategies[e.id] = res.strategies[e.id] || { b: [], s: [] }); res.stocks[s.code] = [s.name, d.c[d.c.length - 1], last, avgValue(d)];
      if (c.buy) g.b.push([s.code, c.buy.qty]);
      if (c.sell) g.s.push([s.code, c.sell.qty, Math.round(c.sell.avg * 100) / 100, c.sell.text]);
    }
  }
  return res;
}
module.exports = { computeCand, candOf, loadData };

if (require.main === module) {
  const root = path.resolve(process.argv[2] || path.join(__dirname, '..')), dir = path.join(root, 'data'), t0 = Date.now();
  for (const sym of ['KOSPI', 'KOSDAQ']) { const f = path.join(dir, 'index', sym + '.csv'); if (!fs.existsSync(f)) continue; const t = SM.splitTable(fs.readFileSync(f, 'utf8')); if (t.error) continue; const r = SM.buildDataset(t, SM.analyzeTable(t).cols, { unit: 'shares', useAdj: false }); if (!r.error) SM.market[sym] = { d: r.data.d, c: r.data.c }; }
  require('./earn.js').loadInto(SM, dir); require('./verify.js').loadInto(SM, dir);
  let st = {}; try { st = JSON.parse(fs.readFileSync(path.join(dir, 'uni/status.json'), 'utf8')).stocks || {}; } catch (e) { console.log('넓은 종목 수집 결과(data/uni/status.json)가 없습니다'); }
  const wl = new Set(((JSON.parse(fs.readFileSync(path.join(dir, 'watchlist.json'), 'utf8')) || {}).stocks || []).map((s) => String(s.code)));
  const stocks = [], loadOne = (code, name, pf, ff) => { const data = loadData(fs.readFileSync(pf, 'utf8'), fs.existsSync(ff) ? fs.readFileSync(ff, 'utf8') : ''); if (data && data.c.length > 60) stocks.push({ code, name, data: SM.withEarn(data, code), own: wl.has(code) }); };
  for (const [code, info] of Object.entries(st)) { if (wl.has(code)) continue; const pf = path.join(dir, 'uni/prices', code + '.csv'); if (fs.existsSync(pf)) loadOne(code, info.name, pf, path.join(dir, 'uni/flow', code + '.csv')); }
  const wlList = ((JSON.parse(fs.readFileSync(path.join(dir, 'watchlist.json'), 'utf8')) || {}).stocks || []);
  for (const w of wlList) { const pf = path.join(dir, 'prices', w.code + '.csv'); if (fs.existsSync(pf)) loadOne(w.code, w.name, pf, path.join(dir, 'flow', w.code + '.csv')); }
  const all = computeCand(stocks), uniCodes = new Set(stocks.filter((x) => !x.own).map((x) => x.code));
  const res = { v: 1, date: all.date, updatedAt: all.updatedAt, strategies: {}, stocks: {} }; // 앱 후보용: 넓은 종목만(수집 종목은 앱이 직접 계산)
  for (const [id, g] of Object.entries(all.strategies)) { const b = g.b.filter((x) => uniCodes.has(x[0])), sl = g.s.filter((x) => uniCodes.has(x[0])); if (b.length || sl.length) res.strategies[id] = { b, s: sl }; }
  for (const [code, v] of Object.entries(all.stocks)) if (uniCodes.has(code)) res.stocks[code] = v;
  fs.writeFileSync(path.join(dir, 'cand.json'), JSON.stringify(res) + '\n');
  try { require('./scorecard.js').update(dir, all, stocks); } catch (e) { console.log('신호 성적표 갱신 실패:', e.message); }
  const nb = Object.values(res.strategies).reduce((a, g) => a + g.b.length, 0), ns = Object.values(res.strategies).reduce((a, g) => a + g.s.length, 0);
  console.log(`넓은 종목 후보: 기준일 ${res.date} · ${stocks.length}종목(수집 종목 포함) · 매수 ${nb}건 · 매도 ${ns}건 · ${Math.round((Date.now() - t0) / 1000)}초`);
}
