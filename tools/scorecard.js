#!/usr/bin/env node
/* tools/scorecard.js — 신호 성적표: 매일 ‘전략이 내일 사라고 한 종목’을 기록해 두고, 시간이 지난 뒤 실제로 어떻게 됐는지(5·10·20거래일 뒤) 채점합니다.
   목적: 백테스트는 생존 편향·같은 종목 재사용으로 실제보다 좋게 나오므로, 앞으로 쌓이는 새 데이터에서 전략이 계속 통하는지 확인합니다. 과거로 채워 넣지 않고 기록을 시작한 날부터만 셉니다.
   - data/scorecard.json   : 기록(신호가 처음 난 날만 — 같은 전략·종목은 10일 안에 다시 나도 한 번만)
   - data/scorecard-summary.json : 전략별 채점 요약(앱이 읽음, 작음)
   채점: 신호 다음 거래일 시가(슬리피지 0.2% 불리하게)에 산 뒤 h거래일 뒤 종가의 수익률. 매도 전략은 반영하지 않은 ‘고정 기간 보유’ 기준이라 백테스트 수익률과 다릅니다(같은 조건에서 신호만 따로 확인하려는 것).
   시장 비교(v1.211): 같은 날 전체 종목(약 350개)을 똑같이 산 평균(mkt)과의 차이(ex), 그 평균보다 나은 신호의 비율(beat), 신호가 난 날 수(days)도 함께 냄 — 시장이 올라서 번 것인지 가리려는 것.
   cand.js 가 호출합니다(node tools/cand.js). */
'use strict';
const fs = require('fs'), path = require('path');
const HORIZONS = [5, 10, 20], SLIP = 0.002, DEDUP_DAYS = 10;

function load(dir) { try { const j = JSON.parse(fs.readFileSync(path.join(dir, 'scorecard.json'), 'utf8')); if (j && Array.isArray(j.signals)) return j; } catch (e) { /* 처음 */ } return { v: 1, since: '', signals: [] }; }
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

// 오늘 신호를 기록에 더함. all: computeCand 결과(전체), 반환: 새로 기록한 건수
function record(sc, all) {
  const date = all.date; if (!date) return 0; if (!sc.since) sc.since = date;
  const last = new Map(); for (const x of sc.signals) { const k = x[1] + '|' + x[2]; if (!last.has(k) || x[0] > last.get(k)) last.set(k, x[0]); }
  let n = 0;
  for (const [id, g] of Object.entries(all.strategies)) for (const [code, qty] of g.b) {
    const k = id + '|' + code, prev = last.get(k); if (prev && prev >= date) continue; if (prev && dayDiff(prev, date) < DEDUP_DAYS) continue;
    const info = all.stocks[code]; if (!info) continue; sc.signals.push([date, id, code, info[1]]); n++;
  }
  return n;
}
// stocks: [{code, data}] 로 채점해 전략별 요약
function summarize(sc, stocks) {
  const by = new Map(stocks.map((s) => [s.code, s.data])), per = {}, tot = {};
  const add = (o, h, r, m, date) => { const k = 'h' + h, x = (o[k] = o[k] || { n: 0, w: 0, sum: 0, mk: 0, bt: 0, ds: new Set() }); x.n++; if (r > 0) x.w++; x.sum += r; x.mk += m; if (r > m) x.bt++; x.ds.add(date); };
  const retOf = (d, i, h) => { const e = d.o[i + 1] * (1 + SLIP); return i + h < d.d.length && e > 0 && d.c[i + h] > 0 ? d.c[i + h] / e - 1 : null; };
  const pos = new Map(), mc = new Map(), idx = (d, date) => { let m = pos.get(d); if (!m) pos.set(d, m = new Map(d.d.map((x, i) => [x, i]))); return m.has(date) ? m.get(date) : -1; };
  const mktOf = (date, h) => { const k = date + h; if (!mc.has(k)) { let s = 0, n = 0; for (const { data } of stocks) { const i = idx(data, date), r = i < 0 ? null : retOf(data, i, h); if (r != null) { s += r; n++; } } mc.set(k, n ? s / n : null); } return mc.get(k); };
  let pending = 0;
  for (const [date, id, code] of sc.signals) {
    const d = by.get(code); if (!d) continue; const i = idx(d, date); if (i < 0 || i + 1 >= d.d.length) { pending++; continue; }
    for (const h of HORIZONS) { const r = retOf(d, i, h); if (r == null) continue; const m = mktOf(date, h); add(per[id] = per[id] || {}, h, r, m, date); add(tot, h, r, m, date); }
  }
  const fin = (o) => { const out = {}; for (const k of Object.keys(o)) out[k] = { n: o[k].n, win: +(o[k].w / o[k].n).toFixed(4), avg: +(o[k].sum / o[k].n).toFixed(4), mkt: +(o[k].mk / o[k].n).toFixed(4), ex: +((o[k].sum - o[k].mk) / o[k].n).toFixed(4), beat: +(o[k].bt / o[k].n).toFixed(4), days: o[k].ds.size }; return out; };
  const strategies = {}; for (const id of Object.keys(per)) strategies[id] = fin(per[id]);
  return { v: 1, since: sc.since, updatedAt: new Date().toISOString(), signals: sc.signals.length, pending, total: fin(tot), strategies };
}
// 최근 거래일 n일 동안 전략마다 나온 신호 수(앱의 ‘가상 계좌 만들기’가 읽음). cal: 거래일 목록(오름차순)
const RECENT = 20;
function recentOf(sc, cal, n) {
  const ds = (cal || []).filter((d) => sc.since && d >= sc.since).slice(-(n || RECENT)); if (!ds.length) return null; const from = ds[0], to = ds[ds.length - 1], c = {};
  for (const x of sc.signals) if (x[0] >= from && x[0] <= to) c[x[1]] = (c[x[1]] || 0) + 1; return { from, to, days: ds.length, n: c };
}
function update(dir, all, stocks) {
  const sc = load(dir), added = record(sc, all), sum = summarize(sc, stocks), cal = [...new Set([].concat(...stocks.map((s) => s.data.d.slice(-RECENT * 2))))].sort(); sum.recent = recentOf(sc, cal);
  fs.writeFileSync(path.join(dir, 'scorecard.json'), JSON.stringify(sc) + '\n'); fs.writeFileSync(path.join(dir, 'scorecard-summary.json'), JSON.stringify(sum) + '\n');
  console.log(`신호 성적표: 오늘 새로 기록 ${added}건 · 누적 ${sc.signals.length}건 (기록 시작 ${sc.since}) · 채점 완료 ${sum.total.h5 ? sum.total.h5.n : 0}건(5일)`);
  return { added, sum };
}
module.exports = { recentOf, record, summarize, update, load, HORIZONS };
