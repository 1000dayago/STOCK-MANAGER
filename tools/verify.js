#!/usr/bin/env node
/* tools/verify.js — 매일 자료 검산. 수집이 끝난 뒤 저장된 시세(data/prices, data/uni/prices)를 훑어 data/verify.json 을 만듭니다.
   이상이 있는 종목은 hold 에 적고, 앱·알림·가상 계좌는 그 종목의 ‘새 매수 신호’를 내지 않습니다(매도 신호는 그대로 — 보유분을 못 팔게 막지 않음).
   보는 것(최근 KEEP 거래일)
   - rng : 종가·시가가 그날 고가~저가 밖이거나 0 이하
   - lim : 기준가 대비 ±30%(가격제한폭)를 넘는 종가 — 상장 첫날·정리매매도 여기에 걸림
   - adj : 기준가가 전날 종가와 5% 넘게 다른데(권리락·감자 등) 액면분할 보정이 처리하지 않는 날 → 지표가 끊겨 있음
   - gap : 지수에는 있는 거래일이 빠짐
   - halt: 마지막 거래일에 거래가 없음(거래정지)
   - adm : 관리종목(data/company.json 의 표시). 처음 본 날부터 매수 신호 제외. 시장경보는 빼지 않고 risk 에만 적어 앱·알림이 경고를 붙임
   마지막 날짜가 뒤처진 종목은 late 로 알림(그날 신호 계산에서는 원래 빠짐).
   사용: node tools/verify.js [data 폴더] */
'use strict';
const fs = require('fs'), path = require('path');
const SM = require('../core.js'); require('../backtest.js');
const C = require('./collect.js');
const KEEP = 20, ADJ_MIN = 0.05;
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } }, readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) || {}; } catch (e) { return {}; } };

// 한 종목 검산. rows: [{d,o,h,l,c,v}] 과거→최신, cal: 거래일 목록(과거→최신), chk: 수집 때 기준가로 본 결과 [[날짜, 'lim'|'adj', 값1, 값2]]
function checkStock(rows, cal, chk) {
  if (!rows.length) return null; const last = rows[rows.length - 1], days = cal.filter((d) => d <= last.d).slice(-KEEP), from = days[0] || last.d, out = [], w = (v) => Number(v).toLocaleString('en-US');
  for (const r of rows.slice(-KEEP)) {
    if (!(r.c > 0)) { out.push([r.d, 'rng', '종가가 0 이하']); continue; }
    if (r.v > 0 && (r.h < r.l || r.c > r.h || r.c < r.l || r.o > r.h || r.o < r.l)) out.push([r.d, 'rng', '시가·종가가 고가·저가 밖']);
  }
  const have = new Set(rows.slice(-KEEP * 3).map((r) => r.d)), miss = days.filter((d) => d > rows[0].d && !have.has(d)); if (miss.length) out.push([miss[0], 'gap', `거래일 ${miss.length}일 빠짐`]);
  const near = (chk || []).filter((x) => x[0] >= from);
  for (const x of near) if (x[1] === 'lim') out.push([x[0], 'lim', `기준가 ${w(x[2])} → 종가 ${w(x[3])}`]);
  const adj = near.filter((x) => x[1] === 'adj' && Math.abs(x[3] / x[2] - 1) >= ADJ_MIN);
  if (adj.length) { const tail = rows.slice(-KEEP * 3), sp = new Set(SM.detectSplits({ d: tail.map((r) => r.d), c: tail.map((r) => r.c), v: tail.map((r) => r.v) }).map((e) => e.date)); for (const x of adj) if (!sp.has(x[0])) out.push([x[0], 'adj', `기준가 조정 ${w(x[2])} → ${w(x[3])}`]); }
  if (!(last.v > 0)) out.push([last.d, 'halt', '거래 없음(거래정지)']);
  if (!out.length) return null; out.sort((a, b) => (a[0] < b[0] ? -1 : 1)); const p = out.find((x) => x[1] !== 'halt') || out[0];
  return { d: out[0][0], k: p[1], t: p[2] };
}

// 거래소 지정(관리종목·시장경보): 회사 정보에서 읽음. d = 처음 본 거래일(전날 결과에서 이어받아 지난 날의 신호가 바뀌지 않게). 받은 지 열흘 넘은 값은 쓰지 않음
const RISK = ['관리종목', '시장경보 지정'];
function riskOf(items, prev, date) {
  const out = {}; for (const c of Object.keys(items || {})) { const x = items[c], f = (x.flag || []).filter((q) => RISK.includes(q)); if (!f.length || !date || Date.parse(date) - Date.parse(x.d) > 10 * 864e5) continue; const p = (prev || {})[c]; out[c] = { n: x.n, f: f.map((q) => { const o = p && (p.f || []).find((z) => z[0] === q); return [q, o ? o[1] : date]; }) }; }
  return out;
}

function verify(dir) {
  const st = readJ(path.join(dir, 'status.json')).stocks || {}, us = readJ(path.join(dir, 'uni/status.json')).stocks || {}, wl = (readJ(path.join(dir, 'watchlist.json')).stocks || []).map((s) => ({ code: String(s.code), name: s.name || String(s.code), f: `prices/${s.code}.csv`, chk: ((st[s.code] || {}).prices || {}).chk })), own = new Set(wl.map((x) => x.code));
  const list = wl.concat(Object.keys(us).filter((c) => !own.has(c)).map((c) => ({ code: c, name: us[c].name || c, f: `uni/prices/${c}.csv`, chk: us[c].chk })));
  const items = []; for (const s of list) { const rows = C.parseCsvRows(read(path.join(dir, s.f))); if (rows.length) items.push(Object.assign({}, s, { rows })); }
  const idx = C.parseCsvRows(read(path.join(dir, 'index/KOSPI.csv'))).map((r) => r.d), date = items.reduce((a, s) => (s.rows[s.rows.length - 1].d > a ? s.rows[s.rows.length - 1].d : a), '');
  const cal = idx.length ? idx : [...new Set(items.flatMap((s) => s.rows.slice(-KEEP * 3).map((r) => r.d)))].sort(), hold = {}, late = [];
  for (const s of items) { const h = checkStock(s.rows, cal, s.chk); if (h) hold[s.code] = Object.assign({ n: s.name }, h); const l = s.rows[s.rows.length - 1].d; if (l < date) late.push([s.code, s.name, l]); }
  const risk = riskOf(readJ(path.join(dir, 'company.json')).items, readJ(path.join(dir, 'verify.json')).risk, date);
  for (const c of Object.keys(risk)) { const a = risk[c].f.find((q) => q[0] === '관리종목'); if (a) hold[c] = { n: risk[c].n, d: hold[c] && hold[c].d < a[1] ? hold[c].d : a[1], k: 'adm', t: '관리종목 지정' }; }
  /* 멈춤 감시(Worker)가 이 파일만 읽어도 되도록 수집 결과를 함께 적음: 받지 못한 종목 수, 마지막 날짜의 수급이 없는 종목 수, 전체·넓은 종목 수집 시각 */
  const S = readJ(path.join(dir, 'status.json')), U = readJ(path.join(dir, 'uni/status.json')), bad = (k) => wl.filter((s) => { const x = (st[s.code] || {})[k]; return x && x.ok === false; }).length;
  const flow = wl.map((s) => ((st[s.code] || {}).flow || {}).last || '').concat(Object.keys(us).filter((c) => !own.has(c)).map((c) => us[c].flow || ''));
  const run = { fullAt: S.fullAt || '', uniAt: U.updatedAt || '', px: bad('prices'), fl: bad('flow'), uni: Object.values(us).filter((x) => x.err).length, idx: Object.values(S.index || {}).filter((x) => x && x.ok === false).length, noFlow: flow.filter((d) => d < date).length };
  return { v: 1, at: new Date().toISOString(), date, n: items.length, hold, risk, late, run };
}
// 앱·서버 공용: SM.hold = { 코드: {d, k, t, n} }. withEarn 이 자료마다 data.hold 로 붙임
function loadInto(SM2, dir) { const j = readJ(path.join(dir, 'verify.json')); SM2.hold = j.hold || null; return j; }
module.exports = { riskOf, checkStock, verify, loadInto, KEEP };

if (require.main === module) {
  const dir = path.resolve(process.argv[2] || path.join(__dirname, '../data')), r = verify(dir); fs.writeFileSync(path.join(dir, 'verify.json'), JSON.stringify(r) + '\n');
  const k = {}; for (const h of Object.values(r.hold)) k[h.k] = (k[h.k] || 0) + 1;
  console.log(`자료 검산(${r.date}): ${r.n}종목, 매수 신호 제외 ${Object.keys(r.hold).length}종목 ${JSON.stringify(k)}, 날짜 뒤처짐 ${r.late.length}종목`);
}
