#!/usr/bin/env node
/* 회사 정보(업종·시가총액·PER·PBR·배당·외국인 비율·52주 범위·목표주가 평균·비슷한 회사·관리종목 표시)를 네이버 증권에서 받아 저장. 키 불필요.
   - data/company.json            { v, updatedAt, items: { 코드: {...} } } — 투자정보 탭의 ‘회사 정보’가 읽음. 받기에 실패한 종목은 전에 받은 값을 그대로 둠(d = 받은 날)
   - data/company-hist/YYYY-MM.csv 날짜별 값(date,code,cap,per,pbr,div,fr,tgt). 저녁에만 쌓음. 나중에 조건으로 시험해 보기 위한 기록이며 지금은 신호·점수에 쓰지 않음
   대상: 자동 수집 종목 + 넓은 종목. COLLECT_CODES 가 있으면 그 종목만. */
'use strict';
const fs = require('fs'), path = require('path');
const M = 'https://m.stock.naver.com/api/stock/', P = 'https://stock.naver.com/api/stockSecurity/items/v2/domestic/';
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const num = (v) => { const s = String(v == null ? '' : v).replace(/[,%배원+\s]/g, ''); return /^-?\d+(\.\d+)?$/.test(s) ? +s : null; };
/* '1,054조 6,687억' → 10546687(억 원) */
const eok = (v) => { const s = String(v || '').replace(/,/g, ''), j = /(\d+)\s*조/.exec(s), e = /(\d+)\s*억/.exec(s); return j || e ? (j ? +j[1] * 10000 : 0) + (e ? +e[1] : 0) : null; };
const clean = (o) => { for (const k of Object.keys(o)) if (o[k] == null || o[k] === '' || (Array.isArray(o[k]) && !o[k].length)) delete o[k]; return o; };

function parse(code, j, p, day) {
  if (!j || !j.stockName || !Array.isArray(j.totalInfos)) return null;
  p = p || {}; const T = new Map(j.totalInfos.map((x) => [x.code, x])), v = (k) => num((T.get(k) || {}).value), per = (T.get('per') || {}).valueDesc || '', etf = j.stockEndType && j.stockEndType !== 'stock', pref = !/0$/.test(code);
  const flag = [p.isAdministrativeIssue === true && '관리종목', p.marketAlertType && p.marketAlertType !== 'normal' && '시장경보 지정' /* 투자주의·경고·위험 중 무엇인지는 확인하지 못해 단계는 적지 않음(예: marketAlertWarning) */, p.tradeStopType && p.tradeStopType !== 'trading' && '거래정지'].filter(Boolean);
  const o = { d: day, n: j.stockName, mk: p.marketType, ind: p.industryName, hi: v('highPriceOf52Weeks'), lo: v('lowPriceOf52Weeks'), flag };
  if (etf) return clean(Object.assign(o, { etf: String(j.stockEndType), ind: null, base: (T.get('etfBaseIdx') || {}).value, by: (T.get('issueName') || {}).value, fee: v('fundPay') }));
  const c = j.consensusInfo || {}, eps = v('eps');
  return clean(Object.assign(o, { cap: eok((T.get('marketValue') || {}).value), per: v('per'), eps, loss: eps != null && eps < 0 ? 1 : null, py: per.replace(/\.$/, ''), cper: v('cnsPer'), pbr: v('pbr'), div: v('dividendYieldRatio'), dy: ((T.get('dividendYieldRatio') || {}).valueDesc || '').slice(0, 4), fr: v('foreignRate'),
    tgt: pref ? null : num(c.priceTargetMean), /* 우선주에는 보통주 목표주가가 그대로 와서 뺌 */ td: pref || num(c.priceTargetMean) == null ? null : String(c.createDate || '').slice(0, 10),
    peers: (j.industryCompareInfo || []).filter((x) => x && x.itemCode && x.itemCode !== code && /^[0-9A-Z]{6}$/.test(x.itemCode)).slice(0, 5).map((x) => [x.itemCode, x.stockName, Math.round((num(x.marketValue) || 0) / 100)]) }));
}

async function run(opt) {
  const { dir, fetchFn = fetch, codes = null, now = new Date(), limitMs = 120000, par = 5, log = console.log } = opt, k = new Date(now.getTime() + 9 * 36e5), day = k.toISOString().slice(0, 10), f = path.join(dir, 'data/company.json');
  const old = readJSON(f, { items: {} }), items = Object.assign({}, old.items), w = readJSON(path.join(dir, 'data/watchlist.json'), []), u = readJSON(path.join(dir, 'data/universe.json'), {});
  const all = [...new Set([...(Array.isArray(w) ? w : w.stocks || []), ...(u.stocks || [])].map((s) => String(s.code)))].filter((c) => /^[0-9A-Z]{6}$/.test(c)), todo = codes && codes.length ? codes.filter((c) => /^[0-9A-Z]{6}$/.test(c)) : all;
  const t0 = Date.now(), get = async (url) => { for (let i = 0; ; i++) { try { const r = await fetchFn(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(10000) }); if (r.status !== 200) throw new Error('HTTP ' + r.status); return JSON.parse(await r.text()); } catch (e) { if (i >= 1) throw e; await new Promise((z) => setTimeout(z, 500)); } } };
  let ok = 0, bad = 0, at = 0; const fresh = [];
  await Promise.all(Array.from({ length: par }, async () => { while (at < todo.length && Date.now() - t0 < limitMs) { const c = todo[at++]; try {
    const [j, p] = await Promise.all([get(M + c + '/integration'), get(P + c + '/profile').catch(() => null)]), o = parse(c, j, p, day); if (!o) throw new Error('빈 응답');
    if (!p && items[c]) for (const q of ['ind', 'mk', 'flag']) if (items[c][q]) o[q] = items[c][q]; /* 업종 쪽만 실패하면 전 값 유지 */
    items[c] = o; fresh.push(c); ok++; } catch (e) { bad++; } } }));
  bad += todo.length - at;
  if (ok) {
    if (!codes || !codes.length) for (const c of Object.keys(items)) if (!all.includes(c) && Date.parse(day) - Date.parse(items[c].d) > 90 * 864e5) delete items[c]; /* 대상에서 빠지고 석 달 지난 종목 */
    fs.writeFileSync(f, '{"v":1,"updatedAt":' + JSON.stringify(now.toISOString()) + ',"items":{\n' + Object.keys(items).sort().map((c) => JSON.stringify(c) + ':' + JSON.stringify(items[c])).join(',\n') + '\n}}\n');
    const wd = k.getUTCDay();
    if ((!codes || !codes.length) && k.getUTCHours() >= 16 && wd > 0 && wd < 6) { /* 장이 끝난 저녁 값만 기록 */
      const h = path.join(dir, 'data/company-hist', day.slice(0, 7) + '.csv'), HEAD = 'date,code,cap,per,pbr,div,fr,tgt'; fs.mkdirSync(path.dirname(h), { recursive: true }); let L = []; try { L = fs.readFileSync(h, 'utf8').trim().split('\n').slice(1); } catch (e) { /* 새 달 */ }
      const x = (n) => (n == null ? '' : n); L = L.filter((l) => l && !l.startsWith(day)).concat(fresh.sort().filter((c) => !items[c].etf).map((c) => { const i = items[c]; return [day, c, x(i.cap), x(i.per), x(i.pbr), x(i.div), x(i.fr), x(i.tgt)].join(); })); fs.writeFileSync(h, HEAD + '\n' + L.join('\n') + '\n');
    }
  }
  log(`회사 정보: 성공 ${ok}개 · 실패 ${bad}개`); return { ok, bad };
}
module.exports = { parse, run, eok, num };
if (require.main === module) run({ dir: path.join(__dirname, '..'), codes: String(process.env.COLLECT_CODES || '').split(',').map((x) => x.trim()).filter(Boolean) }).then((r) => { if (!r.ok) process.exit(1); });
