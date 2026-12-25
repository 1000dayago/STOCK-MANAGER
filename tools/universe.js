#!/usr/bin/env node
/* tools/universe.js — 검증용 넓은 종목군(코스피 시가총액 상위 200 + 코스닥 상위 150) 만들기와 시세·수급 받기
 *
 * 왜: 앱의 자동 수집 37종목은 직접 고른(대부분 크게 오른) 종목이라, 그 종목들로만 전략을 고르면 과거에 끼워 맞추기 쉽습니다.
 *     처음 보는 300여 종목에서도 통하는지 확인하려고 따로 받습니다. 앱의 수집 목록(data/watchlist.json)은 바꾸지 않습니다.
 * 한계: 지금 상장된 종목만 고르므로(상장폐지 종목 없음) 생존 편향은 남습니다. 지수 구성 종목과 정확히 같지는 않습니다(시가총액 순 근사).
 *
 * 사용:
 *   node tools/universe.js list                 → data/universe.json (종목 목록만, 작음)
 *   node tools/universe.js fetch <폴더> [년수]    → <폴더>/prices, <폴더>/flow 에 CSV (기본 research-data, 10년). 저장소에는 올리지 않습니다(.gitignore)
 *   node tools/universe.js update [data 폴더]   → data/uni/prices·flow 이어받기(앱 자동 수집에 없는 종목만, GitHub Actions ‘자료 수집’에서 매일 실행)
 *   node tools/universe.js fin [data 폴더]      → data/uni/fin 영업이익(DART 3년, 하루 최대 UNI_FIN_MAX=100종목, 종목당 14일에 한 번)
 *   node tools/universe.js fin10 [data 폴더]    → data/uni/finh 과거 실적(2016년~, 한 번만 받음). GitHub Actions ‘10년 실적 수집’에서 실행
 *   환경 변수 UNIVERSE_CURL=1 이면 Node fetch 대신 curl 로 받습니다(프록시 환경용). UNIVERSE_CONC=동시 종목 수(기본 6)
 */
'use strict';
const fs = require('fs'), path = require('path');
const C = require('./collect.js');
const ROOT = path.join(__dirname, '..');

// 시가총액 순 전체 목록(data/stocks.json)에서 우선주·스팩·리츠·ETF를 빼고 시장별 상위 N개
function buildUniverse(stocksJson, opt = {}) {
  const kospi = opt.kospi || 200, kosdaq = opt.kosdaq || 150;
  const ok = (x) => x[3] === 's' && /^\d{5}0$/.test(x[0]) && !/우[A-Z]?$|우\(|스팩|리츠|REIT|^\d+호/.test(x[1]);
  const list = (stocksJson && stocksJson.stocks) || [];
  const p = list.filter((x) => x[2] === 'P' && ok(x)).slice(0, kospi), q = list.filter((x) => x[2] === 'Q' && ok(x)).slice(0, kosdaq);
  return { v: 1, basis: '시가총액 순 근사(data/stocks.json ' + ((stocksJson && stocksJson.updatedAt) || '') + ')', counts: { kospi: p.length, kosdaq: q.length }, stocks: p.map((x) => ({ code: x[0], name: x[1], market: 'KOSPI' })).concat(q.map((x) => ({ code: x[0], name: x[1], market: 'KOSDAQ' }))) };
}

// curl 로 받는 fetch 대용(Node 의 fetch 가 프록시를 쓰지 않는 환경에서)
function curlFetch(url, init) {
  const { execFile } = require('child_process');
  const args = ['-s', '-m', '20', '-w', '\n%{http_code}'];
  for (const [k, v] of Object.entries((init && init.headers) || {})) args.push('-H', `${k}: ${v}`);
  args.push(url);
  return new Promise((ok, no) => execFile('curl', args, { maxBuffer: 20 * 1024 * 1024 }, (err, out) => {
    if (err) return no(err); const i = out.lastIndexOf('\n'), body = out.slice(0, i), status = Number(out.slice(i + 1)) || 0;
    ok({ status, ok: status >= 200 && status < 300, text: async () => body });
  }));
}

async function fetchAll(outDir, years = 10, opt = {}) {
  const uni = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/universe.json'), 'utf8')).stocks;
  const fetchFn = opt.fetch || (process.env.UNIVERSE_CURL ? curlFetch : fetch), conc = opt.conc || Number(process.env.UNIVERSE_CONC) || 6;
  const start = new Date(Date.now() - years * 365.25 * 86400000).toISOString().slice(0, 10), log = opt.log || ((m) => console.log(m));
  fs.mkdirSync(path.join(outDir, 'prices'), { recursive: true }); fs.mkdirSync(path.join(outDir, 'flow'), { recursive: true });
  let k = 0, done = 0, fail = 0; const t0 = Date.now();
  const one = async (s) => {
    const pf = path.join(outDir, 'prices', s.code + '.csv'), ff = path.join(outDir, 'flow', s.code + '.csv');
    try {
      if (!fs.existsSync(pf)) { const rows = (await C.fetchDailyPrices(s.code, fetchFn, { stopDate: start, delayMs: 150 })).filter((r) => r.d >= start); fs.writeFileSync(pf, C.mergePrices('', rows).text); }
      if (!fs.existsSync(ff)) { const rows = (await C.fetchFlow(s.code, fetchFn, { stopDate: start, delayMs: 150 })).filter((r) => r.d >= start); fs.writeFileSync(ff, C.mergeFlowRows('', rows).text); }
      done++;
    } catch (e) { fail++; log(`  실패 ${s.name}(${s.code}): ${e.message}`); }
    if ((done + fail) % 20 === 0) log(`${done + fail}/${uni.length} (실패 ${fail}) ${Math.round((Date.now() - t0) / 1000)}초`);
  };
  await Promise.all(Array.from({ length: conc }, async () => { while (k < uni.length) await one(uni[k++]); }));
  log(`완료: ${done}종목, 실패 ${fail}, ${Math.round((Date.now() - t0) / 1000)}초`);
  return { done, fail };
}

/* 넓은 종목 자동 수집(data/uni): 검증용 350종목 중 앱의 수집 대상(watchlist)에 없는 종목의 일봉 시세·수급만 받아 둡니다(뉴스·공시·재무는 받지 않음).
   처음이면 10년치, 이미 있으면 마지막 날짜 1주일 전부터 다시 받아 이어 붙입니다. 결과는 data/uni/status.json 에 기록합니다. */
async function update(dataDir, opt = {}) {
  const dir = dataDir || path.join(ROOT, 'data'), out = path.join(dir, 'uni'), log = opt.log || ((m) => console.log(m));
  const fetchFn = opt.fetch || (process.env.UNIVERSE_CURL ? curlFetch : fetch), conc = opt.conc || Number(process.env.UNIVERSE_CONC) || 4, years = opt.years || 10;
  const wl = new Set(((JSON.parse(fs.readFileSync(path.join(dir, 'watchlist.json'), 'utf8')) || {}).stocks || []).map((s) => String(s.code)));
  const uni = JSON.parse(fs.readFileSync(path.join(dir, 'universe.json'), 'utf8')).stocks.filter((s) => !wl.has(s.code));
  const today = opt.today || new Date(Date.now() + 9 * 3600000), todayYmd = today.toISOString().slice(0, 10), skipDate = today.getUTCHours() < 16 ? todayYmd : null; // 장 마감 전이면 오늘 줄은 받지 않음
  const start = new Date(today.getTime() - years * 365.25 * 86400000).toISOString().slice(0, 10), back7 = (d) => new Date(Date.parse(d) - 7 * 86400000).toISOString().slice(0, 10);
  fs.mkdirSync(path.join(out, 'prices'), { recursive: true }); fs.mkdirSync(path.join(out, 'flow'), { recursive: true });
  const prev = (() => { try { return JSON.parse(fs.readFileSync(path.join(out, 'status.json'), 'utf8')).stocks || {}; } catch (e) { return {}; } })();
  const st = {}; let k = 0, ok = 0, fail = 0, changed = 0; const t0 = Date.now();
  const one = async (s) => {
    const pf = path.join(out, 'prices', s.code + '.csv'), ff = path.join(out, 'flow', s.code + '.csv'), rd = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } };
    try {
      const oldP = rd(pf), rowsP = C.parseCsvRows(oldP), pxNew = (await C.fetchDailyPrices(s.code, fetchFn, { stopDate: rowsP.length ? back7(rowsP[rowsP.length - 1].d) : start, skipDate, delayMs: 120 })).filter((r) => r.d >= start);
      const mp = C.mergePrices(oldP, pxNew); if (!mp.rows.length) throw new Error('받은 시세가 없습니다'); if (mp.text !== oldP) { fs.writeFileSync(pf, mp.text); changed++; }
      let flowLast = null;
      try { const oldF = rd(ff), rowsF = C.parseFlowCsv(oldF), flNew = (await C.fetchFlow(s.code, fetchFn, { stopDate: rowsF.length ? back7(rowsF[rowsF.length - 1].d) : start, delayMs: 120 })).filter((r) => r.d >= start); const mf = C.mergeFlowRows(oldF, flNew); if (mf.text !== oldF) { fs.writeFileSync(ff, mf.text); changed++; } flowLast = mf.rows.length ? mf.rows[mf.rows.length - 1].d : null; } catch (e) { flowLast = (prev[s.code] || {}).flow || null; }
      const pv = prev[s.code] || {}; st[s.code] = Object.assign({ name: s.name, market: s.market, last: mp.rows[mp.rows.length - 1].d, close: mp.rows[mp.rows.length - 1].c, flow: flowLast, chk: C.chkRows(pxNew) }, pv.finAt ? { fin: pv.fin || null, finAt: pv.finAt } : {}, pv.finErr ? { finErr: pv.finErr } : {}); ok++;
    } catch (e) { fail++; if (prev[s.code]) st[s.code] = Object.assign({}, prev[s.code], { err: String(e.message || e).slice(0, 120) }); log(`  실패 ${s.name}(${s.code}): ${e.message}`); }
    if ((ok + fail) % 50 === 0) log(`${ok + fail}/${uni.length} (실패 ${fail}) ${Math.round((Date.now() - t0) / 1000)}초`);
  };
  await Promise.all(Array.from({ length: conc }, async () => { while (k < uni.length) await one(uni[k++]); }));
  const keep = {}; for (const s of uni) if (st[s.code]) keep[s.code] = st[s.code];
  fs.writeFileSync(path.join(out, 'status.json'), JSON.stringify({ v: 1, updatedAt: new Date().toISOString(), count: Object.keys(keep).length, stocks: keep }) + '\n');
  log(`넓은 종목 수집 완료: ${ok}종목, 실패 ${fail}, 바뀐 파일 ${changed}개, ${Math.round((Date.now() - t0) / 1000)}초`);
  return { ok, fail, changed };
}

/* 넓은 종목 영업이익(DART 분기 실적, 3년): 하루에 최대 UNI_FIN_MAX(기본 100)종목씩, 안 받은 종목·오래된 종목부터 차례로.
   한 종목은 14일에 한 번만 다시 받습니다(분기 실적은 석 달에 한 번 바뀜). 결과는 data/uni/fin/<코드>.json, 상태는 data/uni/status.json 의 fin(마지막 분기)·finAt. */
async function finUpdate(dataDir, opt = {}) {
  const dir = dataDir || path.join(ROOT, 'data'), out = path.join(dir, 'uni'), log = opt.log || ((m) => console.log(m));
  const key = opt.key || process.env.DART_API_KEY; if (!key) { log('DART 키(DART_API_KEY)가 없어 넓은 종목 영업이익은 건너뜁니다'); return { ok: 0, fail: 0, skipped: true }; }
  const fetchFn = opt.fetch || (process.env.UNIVERSE_CURL ? curlFetch : fetch), max = opt.max || Number(process.env.UNI_FIN_MAX) || 100, years = opt.years || 3, now = opt.now || Date.now();
  const sf = path.join(out, 'status.json'); let stj; try { stj = JSON.parse(fs.readFileSync(sf, 'utf8')); } catch (e) { log('data/uni/status.json 이 없어 건너뜁니다(먼저 update)'); return { ok: 0, fail: 0, skipped: true }; }
  const S = stj.stocks || {}, AGE = 14 * 86400000;
  const forced = (opt.codes || String(process.env.UNI_FIN_CODES || '').split(',')).map((x) => String(x).trim().toUpperCase()).filter((c) => /^[0-9A-Z]{6}$/.test(c) && S[c]); // 종목별 자료 업데이트: 고른 종목은 14일 규칙 없이 바로 받음
  const due = forced.length ? forced : Object.keys(S).filter((c) => !S[c].finAt || now - Date.parse(S[c].finAt) > AGE).sort((a, b) => (S[a].finAt ? Date.parse(S[a].finAt) : 0) - (S[b].finAt ? Date.parse(S[b].finAt) : 0)).slice(0, max);
  if (!due.length) { log('넓은 종목 영업이익: 모두 최근에 받음'); return { ok: 0, fail: 0 }; }
  let corp = {}; try { corp = await C.loadCorpMap(dir, due, key, fetchFn); } catch (e) { log('DART 고유번호 오류: ' + String(e.message).replace(key, '***')); return { ok: 0, fail: due.length }; }
  fs.mkdirSync(path.join(out, 'fin'), { recursive: true });
  const today = new Date(now + 9 * 3600000), y = today.getUTCFullYear(); let k = 0, ok = 0, fail = 0; const t0 = Date.now();
  const one = async (code) => {
    const at = new Date(now).toISOString();
    try {
      if (!corp[code]) throw new Error('DART 고유번호 없음');
      const periods = await C.fetchFinancials(corp[code], Array.from({ length: years }, (_, i) => y - i), key, fetchFn);
      let filings = {}; try { filings = C.filingDates(await C.fetchFilings(corp[code], y - years, key, fetchFn, today)); } catch (e) { /* 공시일 없이 저장(추정 표시) */ }
      const ann = Object.keys(filings).filter((x) => filings[x].type === '사업보고서').sort().pop(), quarters = C.buildQuarters(periods, filings, ann ? +ann.slice(5) : 12);
      if (!quarters.length) throw new Error('분기 실적 없음');
      let prevQ = []; try { prevQ = JSON.parse(fs.readFileSync(path.join(out, 'fin', code + '.json'), 'utf8')).quarters || []; } catch (e) { /* 처음 받는 종목 */ }
      const all = prevQ.filter((q) => q.ym < quarters[0].ym).concat(quarters); // 해가 바뀌어 3년 범위에서 밀려난 분기도 지우지 않음
      fs.writeFileSync(path.join(out, 'fin', code + '.json'), JSON.stringify({ v: 2, updatedAt: at, periods, quarters: all }) + '\n');
      S[code].fin = quarters[quarters.length - 1].ym; S[code].finAt = at; delete S[code].finErr; ok++;
    } catch (e) { S[code].finAt = at; S[code].finErr = String(e.message || e).replace(key, '***').slice(0, 100); if (!fs.existsSync(path.join(out, 'fin', code + '.json'))) S[code].fin = null; fail++; }
    if ((ok + fail) % 20 === 0) log(`영업이익 ${ok + fail}/${due.length} (실패 ${fail}) ${Math.round((Date.now() - t0) / 1000)}초`);
  };
  const conc = opt.conc || 2; await Promise.all(Array.from({ length: conc }, async () => { while (k < due.length) await one(due[k++]); }));
  stj.finUpdatedAt = new Date(now).toISOString(); fs.writeFileSync(sf, JSON.stringify(stj) + '\n');
  const have = Object.values(S).filter((x) => x.fin).length;
  log(`넓은 종목 영업이익: 이번 ${ok}종목 받음, 실패 ${fail} · 전체 ${have}/${Object.keys(S).length}종목 보유`);
  return { ok, fail, have };
}

/* 과거 실적(10년 시험용): finUpdate가 받는 최근 3년보다 앞선 분기를 종목마다 한 번만 받아 data/uni/finh/<코드>.json 에 둡니다.
   지난 실적은 바뀌지 않으므로 파일이 있으면 다시 받지 않습니다(그때 상장 전이라 실적이 없으면 빈 목록으로 저장). 매일 도는 수집과 같은 파일을 쓰지 않아 동시에 돌아도 충돌하지 않습니다.
   하루 요청 한도(DART 020)를 넘으면 그 자리에서 멈추고, 실패한 종목은 파일을 만들지 않아 다음 실행에서 이어받습니다. */
const FIN10_FROM = 2016; // 2017년 실적을 전년과 비교하려면 2016년부터 필요
async function finHistory(dataDir, opt = {}) {
  const dir = dataDir || path.join(ROOT, 'data'), out = path.join(dir, 'uni', 'finh'), log = opt.log || ((m) => console.log(m));
  const key = opt.key || process.env.DART_API_KEY; if (!key) { log('DART 키(DART_API_KEY)가 없어 건너뜁니다'); return { ok: 0, fail: 0, left: 0, skipped: true }; }
  const fetchFn = opt.fetch || (process.env.UNIVERSE_CURL ? curlFetch : fetch), max = opt.max || Number(process.env.FIN10_MAX) || 300, budget = opt.budgetMs || 40 * 60000, now = opt.now || Date.now(), t0 = Date.now();
  const mask = (m) => String(m).split(key).join('***').slice(0, 100), read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
  const st = read(path.join(dir, 'uni', 'status.json')); if (!st) { log('data/uni/status.json 이 없어 건너뜁니다(먼저 update)'); return { ok: 0, fail: 0, left: 0, skipped: true }; }
  const today = new Date(now + 9 * 3600000), y = today.getUTCFullYear(), years = []; for (let k = y - 3; k >= FIN10_FROM; k--) years.push(k);
  const ownLong = (c) => { const f = read(path.join(dir, 'fin', c + '.json')), q = f && f.quarters; return !!(q && q.length && q[0].ym < `${FIN10_FROM + 2}-01`); }; // 자동 수집 종목은 이미 10년치가 있음
  const all = Object.keys(st.stocks || {}).filter((c) => !ownLong(c)).sort(), miss = all.filter((c) => !fs.existsSync(path.join(out, c + '.json'))), due = miss.slice(0, max);
  if (!due.length) { log(`과거 실적: ${all.length}종목 모두 받음`); return { ok: 0, fail: 0, left: 0 }; }
  let corp = {}; try { corp = await C.loadCorpMap(dir, due, key, fetchFn); } catch (e) { log('DART 고유번호 오류: ' + mask(e.message)); return { ok: 0, fail: due.length, left: miss.length }; }
  fs.mkdirSync(out, { recursive: true }); let k = 0, ok = 0, fail = 0, stop = ''; const why = {};
  const one = async (code) => {
    try {
      if (!corp[code]) throw new Error('DART 고유번호 없음');
      const periods = await C.fetchFinancials(corp[code], years, key, fetchFn), filings = C.filingDates(await C.fetchFilings(corp[code], FIN10_FROM, key, fetchFn, today)); // 공시일은 시험에 꼭 필요해 못 받으면 저장하지 않음
      const ann = Object.keys(filings).filter((x) => filings[x].type === '사업보고서').sort().pop();
      fs.writeFileSync(path.join(out, code + '.json'), JSON.stringify({ v: 1, at: new Date(now).toISOString(), from: FIN10_FROM, to: y - 3, quarters: C.buildQuarters(periods, filings, ann ? +ann.slice(5) : 12) }) + '\n'); ok++;
    } catch (e) { const m = mask(e.message || e); if (/DART 오류 (020|010|011|012|901)/.test(m)) stop = stop || m; else { fail++; why[m] = (why[m] || 0) + 1; } }
    if ((ok + fail) % 20 === 0 && ok + fail) log(`과거 실적 ${ok + fail}/${due.length} (실패 ${fail}) ${Math.round((Date.now() - t0) / 1000)}초`);
  };
  await Promise.all(Array.from({ length: opt.conc || 3 }, async () => { while (k < due.length && !stop && Date.now() - t0 < budget) await one(due[k++]); }));
  const left = miss.length - ok; for (const [m, n] of Object.entries(why)) log(`실패 이유: ${m} (${n}종목)`);
  log(`과거 실적: 이번 ${ok}종목, 실패 ${fail} · 전체 ${all.length - left}/${all.length}종목 · 남음 ${left}${stop ? ' · 중단: ' + stop : ''}`);
  return { ok, fail, left, stop };
}

if (require.main === module) {
  const [cmd, dir, yrs] = process.argv.slice(2);
  if (cmd === 'list') {
    const u = buildUniverse(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/stocks.json'), 'utf8')));
    fs.writeFileSync(path.join(ROOT, 'data/universe.json'), JSON.stringify(u, null, 1) + '\n');
    console.log(`코스피 ${u.counts.kospi} + 코스닥 ${u.counts.kosdaq} = ${u.stocks.length}종목 → data/universe.json`);
  } else if (cmd === 'fetch') fetchAll(path.resolve(dir || path.join(ROOT, 'research-data')), Number(yrs) || 10).catch((e) => { console.error(e.message); process.exitCode = 1; });
  else if (cmd === 'fin') finUpdate(dir ? path.resolve(dir) : null).catch((e) => { console.error(e.message); process.exitCode = 1; });
  else if (cmd === 'fin10') finHistory(dir ? path.resolve(dir) : null).then((r) => { if (!r.ok && (r.fail || r.stop)) process.exitCode = 1; }).catch((e) => { console.error(e.message); process.exitCode = 1; });
  else if (cmd === 'update') update(dir ? path.resolve(dir) : null).then((r) => { if (r.ok === 0 && r.fail > 0) process.exitCode = 2; }).catch((e) => { console.error(e.message); process.exitCode = 1; });
  else console.log('사용: node tools/universe.js list | fetch <폴더> [년수] | update [data 폴더] | fin [data 폴더] | fin10 [data 폴더]');
}
module.exports = { buildUniverse, fetchAll, curlFetch, update, finUpdate, finHistory };
