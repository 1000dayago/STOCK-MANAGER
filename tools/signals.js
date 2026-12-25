#!/usr/bin/env node
/* tools/signals.js - 수집이 끝난 뒤 기본 제공 전략으로 “가장 최근 거래일의 매수 신호”를 계산해
   data/signals.json 과 알림 본문(signals-body.md)을 만듭니다. 내 보유 내역은 저장소에 없으므로 매도 신호는 앱에서만 계산합니다.
   환경 변수: MIN_HITS(알림 최소 겹침 전략 수, 기본 2), TOP(알림에 싣는 종목 수, 기본 10) */
'use strict';
const fs = require('fs'), path = require('path');
const SM = require('../core.js'); require('../backtest.js');

// stocks: [{code, name, csv}], 반환 { date, hits:[{code,name,close,qty,strategies:[이름...]}] } (겹친 전략 수 많은 순)
function computeSignals(stocks, opt = {}) {
  const ex = (opt.examples || SM.EXAMPLES.filter((e) => !SM.CAUTION_IDS.includes(e.id) && !SM.TEST_IDS.includes(e.id))).map((e) => ({ id: e.id, name: e.name, cfg: e.mk() })).filter((e) => (e.cfg.market || 'KR') === 'KR'); // 수급 조건 전략은 수급이 합쳐진 자료에서만 신호가 나고, 없으면 건너뜀(entrySignalsAt 오류 → continue)
  const hits = []; let date = '';
  for (const s of stocks) {
    let data;
    try { const t = SM.splitTable(s.csv); if (t.error) continue; const an = SM.analyzeTable(t); const r = SM.buildDataset(t, an.cols, { unit: 'shares', useAdj: false }); if (r.error) continue; data = SM.withEarn(r.data, s.code); } catch (e) { continue; }
    const idx = data.c.length - 1; if (idx < 1) continue;
    if (data.d[idx] > date) date = data.d[idx];
    const names = []; let qty = 0;
    for (const e of ex) {
      let sig; try { sig = SM.entrySignalsAt(data, e.cfg, idx); } catch (err) { continue; }
      if (!sig.length) continue;
      names.push(e.name); const q = e.cfg.qtyMode === 'amount' ? Math.floor(Math.max(...sig.map((x) => x.qty)) / data.c[idx]) : Math.max(...sig.map((x) => x.qty)); qty = Math.max(qty, q);
    }
    if (names.length) hits.push({ code: s.code, name: s.name, date: data.d[idx], close: data.c[idx], qty, strategies: names });
  }
  hits.sort((a, b) => b.strategies.length - a.strategies.length || (a.name < b.name ? -1 : 1));
  return { date, hits };
}
// 시세 표 뒤에 외국인·기관·개인 순매수 열을 날짜로 붙임(앱의 자동 수집 시세·수급 합치기와 같은 모양). 수급 파일이 없으면 시세만
function withFlow(pxCsv, flowFile) {
  let fl; try { fl = fs.readFileSync(flowFile, 'utf8'); } catch (e) { return pxCsv; }
  const m = new Map(); for (const l of fl.trim().split('\n').slice(1)) { const x = l.split(','); if (x.length >= 4) m.set(x[0], x.slice(1, 4)); }
  if (!m.size) return pxCsv;
  const lines = pxCsv.trim().split('\n'); return [lines[0] + ',외국인,기관,개인'].concat(lines.slice(1).map((l) => l + ',' + (m.get(l.split(',')[0]) || ['', '', '']).join(','))).join('\n') + '\n';
}
function bodyOf(res, minHits, top) {
  const list = res.hits.filter((h) => h.strategies.length >= minHits).slice(0, top);
  if (!list.length) return { count: 0, text: '' };
  const rows = list.map((h) => `| ${h.name} (${h.code}) | ${h.close.toLocaleString('en-US')} | ${h.strategies.length}개 | ${h.strategies.slice(0, 4).join(', ')}${h.strategies.length > 4 ? ' 외' : ''} |`);
  const text = `**${res.date} 종가 기준 매수 신호** (기본 제공 전략 중 ${minHits}개 이상 겹친 종목, 상위 ${list.length}개)\n\n| 종목 | 종가 | 겹친 전략 | 전략 |\n|---|---:|---:|---|\n${rows.join('\n')}\n\n- 체결은 다음 거래일 시가를 가정합니다. 겹치는 전략이 많아도 같은 지표를 중복해서 쓰는 경우가 많아 수익을 보장하지 않습니다.\n- 내 보유 종목의 **매도 신호는 앱 홈의 “오늘 할 일”**에서 확인하세요(보유 내역은 저장소에 올리지 않습니다).\n- 분할매수 같은 보유 상태 조건은 제외하고 계산했습니다.\n`;
  return { count: list.length, text };
}
module.exports = { computeSignals, bodyOf, withFlow };

if (require.main === module) {
  const root = process.env.SIGNALS_ROOT || path.join(__dirname, '..'), wl = JSON.parse(fs.readFileSync(path.join(root, 'data/watchlist.json'), 'utf8')).stocks || [];
  for (const sym of ['KOSPI', 'KOSDAQ']) { // 시장 국면 조건용 지수(수집돼 있으면)
    const f = path.join(root, 'data/index', sym + '.csv'); if (!fs.existsSync(f)) continue;
    const t = SM.splitTable(fs.readFileSync(f, 'utf8')); if (t.error) continue; const r = SM.buildDataset(t, SM.analyzeTable(t).cols, { unit: 'shares', useAdj: false }); if (!r.error) SM.market[sym] = { d: r.data.d, c: r.data.c };
  }
  require('./verify.js').loadInto(SM, path.join(root, 'data')); // 검산에서 걸린 종목은 매수 신호에서 뺌
  const stocks = [];
  for (const w of wl) { const f = path.join(root, 'data/prices', w.code + '.csv'); if (fs.existsSync(f)) stocks.push({ code: w.code, name: w.name, csv: withFlow(fs.readFileSync(f, 'utf8'), path.join(root, 'data/flow', w.code + '.csv')) }); }
  let prevDate = ''; try { prevDate = JSON.parse(fs.readFileSync(path.join(root, 'data/signals.json'), 'utf8')).date || ''; } catch (e) { /* 처음 */ }
  const res = computeSignals(stocks), minHits = Math.max(1, +process.env.MIN_HITS || 2), top = Math.max(1, +process.env.TOP || 10), b = bodyOf(res, minHits, top);
  fs.writeFileSync(path.join(root, 'data/signals.json'), JSON.stringify({ date: res.date, updatedAt: new Date().toISOString(), hits: res.hits.map((h) => ({ code: h.code, name: h.name, close: h.close, qty: h.qty, n: h.strategies.length, strategies: h.strategies })) }, null, 1) + '\n');
  fs.writeFileSync(path.join(root, 'signals-body.md'), b.text);
  console.log(`기준일 ${res.date} · 신호 종목 ${res.hits.length}개 · 알림 대상 ${b.count}개`);
  const dup = !!prevDate && prevDate === res.date && !process.env.FORCE_NOTIFY; // 이미 알린 날짜(아침 보완 실행 등)는 다시 알리지 않음
  if (dup) console.log('같은 기준일(' + res.date + ')은 이미 알렸으므로 알림을 건너뜁니다.');
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `count=${dup ? 0 : b.count}\ndate=${res.date}\n`);
}
