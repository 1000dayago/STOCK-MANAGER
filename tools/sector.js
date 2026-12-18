#!/usr/bin/env node
/* 업종 지수 만들기: 수집 대상 종목마다 네이버 세부 업종(예: 반도체와반도체장비)을 찾고,
   그 업종의 시가총액 상위 종목(최대 10개) 일봉으로 '동일 가중 업종 지수'(처음 = 1000)를 계산해 data/sector/에 저장합니다.
   - 종목 → 업종: data/sector/map.json  { updatedAt, stocks: { 코드: 업종번호 }, inds: { 업종번호: { name, members: [[코드, 이름]], n, from, last } } }
   - 업종 지수:   data/sector/업종번호.csv (date,open,high,low,close,volume — 시가·고가·저가는 종가와 같음, 거래량 0)
   구성 종목 시세는 이미 수집된 data/prices · data/uni/prices 를 먼저 쓰고, 없는 것만 네이버에서 받아 data/sector/px/ 에 쌓습니다.
   키 불필요. 거래소(KRX) 업종 지수는 로그인이 필요해져서 쓰지 않습니다.
   주의: 동일 가중 평균이라 실제 거래소 업종 지수와 값이 다르고, 비교 대상 종목 자신도 구성 종목에 들어갈 수 있습니다. */
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('./collect.js');

const NAVER = 'https://m.stock.naver.com/api';
const TOP_N = 10, MIN_N = 3, MAX_MOVE = 0.3, HEAD = 'date,open,high,low,close,volume';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } };
const num = (v) => { const x = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return Number.isFinite(x) ? x : null; };
function writeIfChanged(f, text) { fs.mkdirSync(path.dirname(f), { recursive: true }); if (readText(f) === text) return false; fs.writeFileSync(f, text); return true; }

async function getJson(fetchFn, url) {
  const r = await fetchFn(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } });
  if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
  return JSON.parse(await r.text());
}

// 여러 종목 종가 → 동일 가중 지수. 날짜마다 '전날과 오늘 값이 다 있는 종목'의 수익률 평균으로 이어 붙임
function buildIndex(series, base = 1000) {
  const dates = [...new Set(series.flatMap((s) => s.rows.map((r) => r.d)))].sort();
  const maps = series.map((s) => new Map(s.rows.map((r) => [r.d, r.c])));
  const out = []; let v = base, prev = null;
  for (const d of dates) {
    if (prev) {
      let sum = 0, k = 0;
      for (const m of maps) { const a = m.get(prev), b = m.get(d); if (a > 0 && b > 0) { const r = b / a - 1; if (Math.abs(r) > MAX_MOVE) continue; sum += r; k++; } } // 하루 ±30%(가격제한폭) 넘는 변화는 액면분할·감자·병합 등이라 그날 그 종목은 뺌
      if (!k) continue; // 아무 종목도 이어지지 않는 날은 건너뜀(휴장 차이 등)
      v *= 1 + sum / k;
    }
    // 첫 날은 MIN_N 종목 이상 값이 있을 때부터 시작
    if (!prev) { const have = maps.filter((m) => m.get(d) > 0).length; if (have < Math.min(MIN_N, maps.length)) continue; }
    out.push({ d, c: Math.round(v * 100) / 100 }); prev = d;
  }
  return out;
}

async function run(opt = {}) {
  const dir = opt.dataDir || path.join(__dirname, '..', 'data'), fetchFn = opt.fetch || (process.env.UNIVERSE_CURL ? require('./universe.js').curlFetch : fetch), log = opt.log || ((m) => console.log(m)), delay = opt.delayMs == null ? 200 : opt.delayMs;
  const wl = C.readWatchlist(dir), sdir = path.join(dir, 'sector');
  const prev = readJSON(path.join(sdir, 'map.json'), { stocks: {}, inds: {} });
  const map = { updatedAt: new Date().toISOString(), stocks: Object.assign({}, prev.stocks), inds: {} };
  let fail = 0;
  // 1) 종목 → 업종 번호
  for (const s of wl.stocks) {
    try { const j = await getJson(fetchFn, `${NAVER}/stock/${s.code}/integration`); if (j && j.industryCode) map.stocks[s.code] = String(j.industryCode); }
    catch (e) { fail++; log(`업종 찾기 실패 ${s.name}(${s.code}): ${e.message}`); }
    if (delay) await sleep(delay);
  }
  // 2) 업종마다 시가총액 상위 종목 → 지수
  const inds = [...new Set(Object.values(map.stocks))];
  const years = Math.max(3, wl.years || 0), start = new Date(Date.now() - years * 365.25 * 86400000).toISOString().slice(0, 10);
  const kst = new Date(Date.now() + 9 * 3600 * 1000), todayOpen = kst.getUTCHours() < 16 ? kst.toISOString().slice(0, 10) : null; // 장 마감 전의 오늘 값은 확정이 아니라 제외
  for (const ind of inds) {
    try {
      const j = await getJson(fetchFn, `${NAVER}/stocks/industry/${ind}?page=1&pageSize=100`);
      const name = (j.groupInfo && j.groupInfo.name) || (prev.inds[ind] && prev.inds[ind].name) || `업종 ${ind}`;
      const top = (j.stocks || []).filter((x) => x && /^[0-9]{5}0$/.test(x.itemCode) && x.stockEndType === 'stock') /* 보통주만(우선주는 끝자리가 0이 아님) */.map((x) => ({ code: x.itemCode, name: x.stockName, cap: num(x.marketValue) || 0 })).sort((a, b) => b.cap - a.cap).slice(0, TOP_N);
      const series = [];
      for (const m of top) {
        let text = readText(path.join(dir, 'prices', m.code + '.csv')) || readText(path.join(dir, 'uni', 'prices', m.code + '.csv'));
        const own = path.join(sdir, 'px', m.code + '.csv');
        if (!text) { // 수집에 없는 종목만 직접 받음(처음엔 몇 년치, 다음부터는 최근분만)
          const old = readText(own), oldRows = C.parseCsvRows(old), last = oldRows.length ? oldRows[oldRows.length - 1].d : null;
          try { const rows = (await C.fetchNaverPrices(m.code, fetchFn, { stopDate: last || start, delayMs: delay, skipDate: todayOpen })).filter((r) => r.d >= start); text = C.mergePrices(old, rows).text; writeIfChanged(own, text); }
          catch (e) { text = old; log(`  ${name}: ${m.name} 시세 실패 ${e.message}`); }
        }
        const rows = C.parseCsvRows(text).filter((r) => r.d >= start && r.c > 0 && r.d !== todayOpen);
        if (rows.length > 20) series.push({ code: m.code, name: m.name, rows });
      }
      if (series.length < MIN_N) throw new Error(`시세가 있는 구성 종목이 ${series.length}개뿐`);
      const idx = buildIndex(series);
      writeIfChanged(path.join(sdir, ind + '.csv'), HEAD + '\n' + idx.map((r) => `${r.d},${r.c},${r.c},${r.c},${r.c},0`).join('\n') + '\n');
      map.inds[ind] = { name, members: series.map((x) => [x.code, x.name]), n: series.length, from: idx[0].d, last: idx[idx.length - 1].d };
      log(`업종 ${name}(${ind}): ${series.length}종목 평균, ${idx.length}일`);
    } catch (e) { fail++; if (prev.inds[ind]) map.inds[ind] = prev.inds[ind]; log(`업종 ${ind}: 실패 ${e.message}`); }
    writeIfChanged(path.join(sdir, 'map.json'), JSON.stringify(map, null, 1) + '\n'); // 중간에 멈춰도 여기까지는 남김
    if (delay) await sleep(delay);
  }
  writeIfChanged(path.join(sdir, 'map.json'), JSON.stringify(map, null, 1) + '\n');
  return { map, fail };
}

module.exports = { run, buildIndex };
if (require.main === module) run().then((r) => { console.log(`업종 지수: ${Object.keys(r.map.inds).length}개 업종, 실패 ${r.fail}건`); }).catch((e) => { console.error('업종 지수 오류:', e.message); process.exitCode = 1; });
