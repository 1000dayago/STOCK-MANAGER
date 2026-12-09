#!/usr/bin/env node
/* tools/rank.js — 수집한 모든 종목(자동 수집 + 넓은 종목)의 외국인·기관 순매수 금액 순위 재료를 data/rank.json 에 저장합니다.
   휴대폰이 300여 종목의 10년치 수급 파일을 전부 받으면 느리므로, GitHub Actions(매수 신호 알림)에서 수집 직후 한 번 계산해 둡니다.
   금액 = 그날 순매수 수량 × 그날 종가(원). 최근 1·5·20거래일 합계를 외국인·기관 따로 저장합니다.
   사용: node tools/rank.js [저장소 폴더] */
'use strict';
const fs = require('fs'), path = require('path');

const parseCsv = (t) => String(t || '').trim().split('\n').slice(1).map((l) => l.split(','));
// px: [[date, open, high, low, close, volume]], fl: [[date, frgn, inst, indiv]] → { date, cl, f1, i1, f5, i5, f20, i20 } (원) 또는 null
function rankOf(px, fl, days = [1, 5, 20]) {
  if (!px.length || !fl.length) return null;
  const close = new Map(px.map((r) => [r[0], Number(r[4])]));
  const rows = fl.filter((r) => close.has(r[0]) && close.get(r[0]) > 0 && Number.isFinite(+r[1]) && Number.isFinite(+r[2]));
  if (!rows.length) return null;
  const last = rows[rows.length - 1][0], out = { date: last, cl: close.get(last) };
  for (const k of days) {
    const part = rows.slice(-k); let f = 0, i = 0;
    for (const r of part) { const c = close.get(r[0]); f += (+r[1]) * c; i += (+r[2]) * c; }
    out['f' + k] = Math.round(f); out['i' + k] = Math.round(i);
  }
  return out;
}
// items: [{ code, name, market, px, fl }] → { v, at, date, stocks: [{ c, n, m, date, cl, f1, i1, f5, i5, f20, i20 }] }
function computeRank(items, now) {
  const stocks = []; let date = '';
  for (const it of items) {
    const r = rankOf(it.px, it.fl); if (!r) continue;
    stocks.push(Object.assign({ c: it.code, n: it.name || it.code, m: it.market || '' }, r)); if (r.date > date) date = r.date;
  }
  return { v: 1, at: (now || new Date()).toISOString(), date, stocks };
}
function readItems(root) {
  const items = [], seen = new Set(), read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
  let names = {}; try { const st = JSON.parse(read(path.join(root, 'data/status.json'))); for (const [c, v] of Object.entries(st.stocks || {})) names[c] = { name: v.name, market: v.market }; } catch (e) { /* 이름 없이 */ }
  try { const wl = JSON.parse(read(path.join(root, 'data/watchlist.json'))); for (const w of (Array.isArray(wl) ? wl : (wl && wl.stocks) || [])) if (w && w.code) names[w.code] = Object.assign({}, names[w.code], { name: w.name || (names[w.code] || {}).name }); } catch (e) { /* 이름 없이 */ }
  try { const us = JSON.parse(read(path.join(root, 'data/uni/status.json'))); for (const [c, v] of Object.entries(us.stocks || {})) names[c] = { name: v.name, market: v.market }; } catch (e) { /* 이름 없이 */ }
  for (const base of ['data', 'data/uni']) {
    const dir = path.join(root, base, 'prices'); if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      const code = f.replace(/\.csv$/, ''); if (!/^[0-9A-Z]{6}$/.test(code) || seen.has(code)) continue;
      const px = parseCsv(read(path.join(dir, f))), fl = parseCsv(read(path.join(root, base, 'flow', f)));
      seen.add(code); items.push({ code, name: (names[code] || {}).name, market: (names[code] || {}).market, px, fl });
    }
  }
  return items;
}
if (require.main === module) {
  const root = path.resolve(process.argv[2] || path.join(__dirname, '..')), res = computeRank(readItems(root));
  fs.writeFileSync(path.join(root, 'data/rank.json'), JSON.stringify(res));
  console.log(`순위 재료 ${res.stocks.length}종목 · 기준일 ${res.date}`);
}
module.exports = { rankOf, computeRank, readItems };
