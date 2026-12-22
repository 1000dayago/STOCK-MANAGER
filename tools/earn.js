#!/usr/bin/env node
/* tools/earn.js — 전략 조건 ‘영업이익 증가율’(opGrow)이 쓰는 작은 표 data/earn.json 을 만듭니다.
   자동 수집 종목(data/fin)과 넓은 종목(data/uni/fin + 과거분 data/uni/finh)의 분기 실적을 합쳐
   { v:1, stocks: { 코드: [[공시일, 전년 같은 분기 대비 증가율 %], …공시일 순] } } 로 둡니다.
   증가율: 이번이 적자(0 이하) = -999 · 작년 적자에서 흑자로 = 999 · 전년 자료 없음 = null. 공시일을 모르는 분기는 뺍니다(미래를 보지 않게).
   사용: node tools/earn.js [data 폴더] (자료 수집 끝에 실행) */
'use strict';
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..');
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
function growthOf(quarters) {
  const by = new Map(); for (const q of quarters || []) if (q && q.ym && q.op != null) by.set(q.ym, q); // 같은 분기는 뒤에 온 것(최근에 받은 것)
  const out = [];
  for (const q of by.values()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(q.filed || '')) continue;
    const p = by.get((+q.ym.slice(0, 4) - 1) + q.ym.slice(4)); let g = null;
    if (q.op <= 0) g = -999; else if (p) g = p.op <= 0 ? 999 : Math.max(-998, Math.min(998, Math.round((q.op / p.op - 1) * 1000) / 10));
    out.push([q.filed, g, q.ym]);
  }
  return out.sort((a, b) => (a[0] === b[0] ? (a[2] < b[2] ? -1 : 1) : a[0] < b[0] ? -1 : 1)).map((x) => [x[0], x[1]]);
}
function build(dir) {
  const dirs = ['uni/finh', 'uni/fin', 'fin'].map((d) => path.join(dir, d)), codes = new Set(), stocks = {}; // 뒤쪽 폴더가 우선
  for (const d of dirs) if (fs.existsSync(d)) for (const f of fs.readdirSync(d)) { const m = /^([0-9A-Z]{6})\.json$/.exec(f); if (m) codes.add(m[1]); }
  for (const c of [...codes].sort()) { const g = growthOf([].concat(...dirs.map((d) => (read(path.join(d, c + '.json')) || {}).quarters || []))); if (g.length) stocks[c] = g; }
  return { v: 1, stocks };
}
function save(dir) {
  const r = build(dir), n = Object.keys(r.stocks).length; if (!n) return 0; // 읽은 것이 없으면 예전 표를 지우지 않음
  fs.writeFileSync(path.join(dir, 'earn.json'), '{"v":1,"stocks":{\n' + Object.entries(r.stocks).map(([c, a]) => `${JSON.stringify(c)}:${JSON.stringify(a)}`).join(',\n') + '\n}}\n'); return n;
}
// 도구(신호·후보·알림)용: 저장소의 표를 SM.earn 에 올림
function loadInto(SM, dir) { const j = read(path.join(dir, 'earn.json')); SM.earn = (j && j.stocks) || null; return SM.earn; }
module.exports = { growthOf, build, save, loadInto };
if (require.main === module) { const n = save(path.resolve(process.argv[2] || path.join(ROOT, 'data'))); console.log(`영업이익 증가율 표: ${n}종목`); }
