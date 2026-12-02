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
      if (!fs.existsSync(pf)) { const rows = (await C.fetchNaverPrices(s.code, fetchFn, { stopDate: start, delayMs: 150 })).filter((r) => r.d >= start); fs.writeFileSync(pf, C.mergePrices('', rows).text); }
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
      const oldP = rd(pf), rowsP = C.parseCsvRows(oldP), pxNew = (await C.fetchNaverPrices(s.code, fetchFn, { stopDate: rowsP.length ? back7(rowsP[rowsP.length - 1].d) : start, skipDate, delayMs: 120 })).filter((r) => r.d >= start);
      const mp = C.mergePrices(oldP, pxNew); if (!mp.rows.length) throw new Error('받은 시세가 없습니다'); if (mp.text !== oldP) { fs.writeFileSync(pf, mp.text); changed++; }
      let flowLast = null;
      try { const oldF = rd(ff), rowsF = C.parseFlowCsv(oldF), flNew = (await C.fetchFlow(s.code, fetchFn, { stopDate: rowsF.length ? back7(rowsF[rowsF.length - 1].d) : start, delayMs: 120 })).filter((r) => r.d >= start); const mf = C.mergeFlowRows(oldF, flNew); if (mf.text !== oldF) { fs.writeFileSync(ff, mf.text); changed++; } flowLast = mf.rows.length ? mf.rows[mf.rows.length - 1].d : null; } catch (e) { flowLast = (prev[s.code] || {}).flow || null; }
      st[s.code] = { name: s.name, market: s.market, last: mp.rows[mp.rows.length - 1].d, close: mp.rows[mp.rows.length - 1].c, flow: flowLast }; ok++;
    } catch (e) { fail++; if (prev[s.code]) st[s.code] = Object.assign({}, prev[s.code], { err: String(e.message || e).slice(0, 120) }); log(`  실패 ${s.name}(${s.code}): ${e.message}`); }
    if ((ok + fail) % 50 === 0) log(`${ok + fail}/${uni.length} (실패 ${fail}) ${Math.round((Date.now() - t0) / 1000)}초`);
  };
  await Promise.all(Array.from({ length: conc }, async () => { while (k < uni.length) await one(uni[k++]); }));
  const keep = {}; for (const s of uni) if (st[s.code]) keep[s.code] = st[s.code];
  fs.writeFileSync(path.join(out, 'status.json'), JSON.stringify({ v: 1, updatedAt: new Date().toISOString(), count: Object.keys(keep).length, stocks: keep }) + '\n');
  log(`넓은 종목 수집 완료: ${ok}종목, 실패 ${fail}, 바뀐 파일 ${changed}개, ${Math.round((Date.now() - t0) / 1000)}초`);
  return { ok, fail, changed };
}

if (require.main === module) {
  const [cmd, dir, yrs] = process.argv.slice(2);
  if (cmd === 'list') {
    const u = buildUniverse(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/stocks.json'), 'utf8')));
    fs.writeFileSync(path.join(ROOT, 'data/universe.json'), JSON.stringify(u, null, 1) + '\n');
    console.log(`코스피 ${u.counts.kospi} + 코스닥 ${u.counts.kosdaq} = ${u.stocks.length}종목 → data/universe.json`);
  } else if (cmd === 'fetch') fetchAll(path.resolve(dir || path.join(ROOT, 'research-data')), Number(yrs) || 10).catch((e) => { console.error(e.message); process.exitCode = 1; });
  else if (cmd === 'update') update(dir ? path.resolve(dir) : null).then((r) => { if (r.ok === 0 && r.fail > 0) process.exitCode = 2; }).catch((e) => { console.error(e.message); process.exitCode = 1; });
  else console.log('사용: node tools/universe.js list | fetch <폴더> [년수] | update [data 폴더]');
}
module.exports = { buildUniverse, fetchAll, curlFetch, update };
