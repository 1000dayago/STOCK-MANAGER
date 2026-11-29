/* backtest.js - 데이터 불러오기(CSV/수급), 지표, 백테스트 엔진 (DOM 없음) */
(function (root) {
  'use strict';
  const SM = (root.SM = root.SM || {});
  const num = (v, d = 0) => SM.num(v, d);

  /* ---------- 표 / CSV 읽기 ---------- */
  // 증권사·거래소·포털마다 제각각인 표를 최대한 자동 인식하고, 틀리면 열을 직접 지정할 수 있게 합니다.
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const normH = (s) => String(s == null ? '' : s).replace(/^﻿/, '').trim().toLowerCase().replace(/[\s.]+/g, '');

  function splitLine(line, delim) {
    if (delim === ' ') return line.trim().split(/\s+/);
    const out = [];
    let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (ch === delim && !q) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  }
  function detectDelim(line) {
    if (line.includes('\t')) return '\t';
    const sc = line.split(';').length, cm = line.split(',').length;
    if (cm > 2 || sc > 2) return sc > cm ? ';' : ',';
    if (cm === 2 && !/\s{1,}/.test(line.trim())) return ',';
    return ' ';
  }

  function parseDate(s) {
    s = String(s || '').trim().replace(/"/g, '');
    let m = s.match(/^(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = s.match(/^(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일?/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = s.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/); // Jan 02, 2025
    if (m && MONTHS[m[1].toLowerCase()]) return `${m[3]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    m = s.match(/^(\d{1,2})[- ]([A-Za-z]{3})[a-z]*[- ,]+(\d{4})/); // 02-Jan-2025
    if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); // 미국식 MM/DD/YYYY
    if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    m = s.match(/^(\d{2})[.](\d{1,2})[.](\d{1,2})$/); // YY.MM.DD
    if (m) return `20${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    return null;
  }
  const toNum = (s) => {
    s = String(s === undefined ? '' : s).trim();
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    s = s.replace(/[",\s%원$▲△+]/g, '');
    if (/[▼▽]/.test(s)) { neg = true; s = s.replace(/[▼▽]/g, ''); }
    if (s === '' || s === '-') return NaN;
    const v = parseFloat(s);
    return neg ? -Math.abs(v) : v;
  };
  const toVol = (s) => { // 1.2M, 350K, 1,234 모두 지원
    const m = String(s == null ? '' : s).trim().match(/^([\d.,]+)\s*([KkMmBb])$/);
    if (!m) return toNum(s);
    return parseFloat(m[1].replace(/,/g, '')) * { k: 1e3, m: 1e6, b: 1e9 }[m[2].toLowerCase()];
  };

  const DATE_ALIAS = ['date', '날짜', '일자', '일시', '거래일', '기준일', 'time', 'datetime', 'tradedate', 'tradingdate', '년월일'];
  function guessCols(header) {
    const h = header.map(normH), used = new Set(), cols = {};
    const pick = (key, exact, fuzzy) => {
      let i = h.findIndex((x, j) => !used.has(j) && exact.includes(x));
      if (i < 0 && fuzzy) i = h.findIndex((x, j) => !used.has(j) && fuzzy(x));
      cols[key] = i; if (i >= 0) used.add(i);
    };
    pick('date', DATE_ALIAS, (x) => x.includes('날짜') || x.includes('일자'));
    pick('adj', ['adjclose', 'adj_close', 'adjustedclose', '수정종가', '수정주가'], (x) => x.includes('adj') || x.includes('수정'));
    pick('close', ['close', '종가', 'close/last', '현재가', 'price', 'last', '종가(원)', 'closeprice'], (x) => x.includes('종가') && !x.includes('전일') && !x.includes('대비'));
    pick('open', ['open', '시가', '오픈', 'opening', 'openprice'], (x) => x.includes('시가') && !x.includes('총액'));
    pick('high', ['high', '고가'], (x) => x.includes('고가') || x.includes('high'));
    pick('low', ['low', '저가'], (x) => x.includes('저가') || x === 'low');
    pick('volume', ['volume', '거래량', 'vol', '거래량(주)'], (x) => x.includes('거래량') || x.startsWith('vol'));
    pick('frgn', [], (x) => (x.includes('외국인') || x.includes('foreign')) && !/보유|지분|비율|한도|소진/.test(x));
    pick('inst', [], (x) => (x.includes('기관') || x.includes('institution')) && !/보유|비율/.test(x));
    pick('indiv', [], (x) => x.includes('개인') || x.includes('individual') || x.includes('retail'));
    // KRX 투자자별 표처럼 '기관합계'가 없고 금융투자·보험·투신·사모·은행·기타금융·연기금으로 쪼개져 있으면 합산 대상으로 잡습니다.
    if (cols.inst < 0) {
      const parts = [];
      h.forEach((x, j) => { if (!used.has(j) && INST_PARTS.some((q) => x.includes(q))) parts.push(j); });
      if (parts.length >= 2) cols.instSum = parts;
    }
    return cols;
  }
  const INST_PARTS = ['금융투자', '보험', '투신', '사모', '은행', '기타금융', '연기금'];
  const hasInstSum = (c) => Array.isArray(c.instSum) && c.instSum.length > 0;
  const hasFlowCol = (c) => c.frgn >= 0 || c.inst >= 0 || c.indiv >= 0 || hasInstSum(c);
  const flowColOn = (c, k) => c[k] >= 0 || (k === 'inst' && hasInstSum(c));
  function flowCell(c, row, k) { // 한 행에서 수급 값을 읽습니다(기관은 합산 열이면 합계, 모두 비면 null)
    if (c[k] >= 0) { const x = toNum(row[c[k]]); return isFinite(x) ? x : null; }
    if (k === 'inst' && hasInstSum(c)) {
      let sum = 0, any = false;
      for (const j of c.instSum) { const x = toNum(row[j]); if (isFinite(x)) { sum += x; any = true; } }
      return any ? sum : null;
    }
    return null;
  }
  // 수급 단위 추정: 순매수 수량(주)은 그날 거래량을 넘을 수 없으므로, 값이 거래량보다 훨씬 크면 금액(원)으로 봅니다.
  function detectFlowUnit(seriesList, vols) {
    const med = (arr) => { const b = arr.filter((x) => isFinite(x) && x > 0).sort((p, q) => p - q); return b.length ? b[Math.floor(b.length / 2)] : 0; };
    const mv = med(vols);
    if (!mv) return 'shares';
    return seriesList.some((ser) => med(ser.map((x) => (x == null ? NaN : Math.abs(x)))) > mv * 5) ? 'krw' : 'shares';
  }
  function kindOf(c) {
    const p = c.date >= 0 && c.close >= 0, f = hasFlowCol(c);
    return p && f ? 'both' : p ? 'price' : c.date >= 0 && f ? 'flow' : 'unknown';
  }

  // 제목 줄이 몇 번째 줄이든 자동으로 찾습니다(앞에 설명 줄이 있어도 됨). headerLine(1부터)을 주면 그 줄을 제목으로 씁니다.
  function splitTable(text, headerLine) {
    const lines = String(text).replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '');
    if (lines.length < 2) return { error: '데이터가 비어 있습니다.' };
    let hi = -1;
    const hl = Math.floor(num(headerLine, 0));
    if (hl > 0) hi = hl - 1;
    else {
      for (let i = 0; i < Math.min(lines.length, 40); i++) {
        const c = guessCols(splitLine(lines[i], detectDelim(lines[i])));
        if (c.date >= 0 && (c.close >= 0 || hasFlowCol(c))) { hi = i; break; }
      }
      if (hi < 0) hi = 0;
    }
    if (hi >= lines.length - 1) return { error: '제목 줄 번호가 너무 큽니다.' };
    const delim = detectDelim(lines[hi]);
    const strip = (l) => (delim === ' ' ? l.replace(/(상승|하락|보합|상한가|하한가)/g, ' ') : l); // 네이버 등에서 복사한 "상승 100" 같은 방향 단어 제거
    const header = splitLine(lines[hi], delim).map((x) => String(x).trim());
    const rows = lines.slice(hi + 1).map((l) => splitLine(strip(l), delim));
    return { header, rows, delim, headerLine: hi + 1 };
  }
  const tableSig = (t) => t.header.map(normH).join('|');
  // saved: { 서명: cols } (이전에 사용자가 지정한 열 설정)
  function analyzeTable(t, saved) {
    let cols = guessCols(t.header), fromSaved = false;
    const sv = saved && saved[tableSig(t)];
    if (sv && Object.values(sv).every((i) => (Array.isArray(i) ? i.every((j) => j < t.header.length) : i < t.header.length))) { cols = Object.assign({}, sv); fromSaved = true; }
    return { table: t, cols, kind: kindOf(cols), signature: tableSig(t), fromSaved };
  }

  function buildDataset(t, cols, opt = {}) {
    const warnings = [];
    if (cols.date < 0 || cols.close < 0) return { error: '날짜와 종가 열을 지정하세요.' };
    const useAdj = opt.useAdj !== false && cols.adj >= 0;
    const rows = [];
    let bad = 0;
    for (const c of t.rows) {
      const d = parseDate(c[cols.date]);
      const close = toNum(c[cols.close]);
      if (!d || !isFinite(close)) { bad++; continue; }
      const o = cols.open >= 0 ? toNum(c[cols.open]) : close;
      const h = cols.high >= 0 ? toNum(c[cols.high]) : close;
      const l = cols.low >= 0 ? toNum(c[cols.low]) : close;
      const v = cols.volume >= 0 ? toVol(c[cols.volume]) : NaN;
      let r = { d, o: isFinite(o) ? o : close, h: isFinite(h) ? h : close, l: isFinite(l) ? l : close, c: close, v: isFinite(v) ? v : 0 };
      if (useAdj) {
        const a = toNum(c[cols.adj]);
        if (isFinite(a) && a > 0 && close > 0) { const f = a / close; r = { d, o: r.o * f, h: r.h * f, l: r.l * f, c: a, v: r.v }; }
      }
      for (const k of ['frgn', 'inst', 'indiv']) { if (flowColOn(cols, k)) r[k] = flowCell(cols, c, k); }
      rows.push(r);
    }
    rows.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
    const uniq = [];
    let dup = 0;
    for (const r of rows) { if (uniq.length && uniq[uniq.length - 1].d === r.d) { dup++; uniq[uniq.length - 1] = r; } else uniq.push(r); }
    if (uniq.length < 5) return { error: '유효한 데이터가 너무 적습니다 (' + uniq.length + '행). 날짜·종가 열 지정을 확인하세요.' };
    if (bad) warnings.push(`${bad}행은 날짜/가격을 읽지 못해 건너뛰었습니다. (제목 줄이나 합계 줄이면 정상입니다)`);
    if (dup) warnings.push(`중복 날짜 ${dup}건은 마지막 값만 사용했습니다.`);
    if (cols.high < 0 || cols.low < 0) warnings.push('고가/저가 열이 없어 종가로 대체했습니다. (볼린저 "장중 저가/고가" 기준은 종가 기준으로 계산됩니다)');
    if (cols.open < 0) warnings.push('시가 열이 없어 종가로 대체했습니다. ("다음날 시가 체결"은 종가로 계산됩니다)');
    if (cols.volume < 0) warnings.push('거래량 열이 없습니다. 거래량 조건은 사용할 수 없습니다.');
    else if (uniq.every((r) => r.v === 0)) warnings.push('거래량이 모두 0입니다. 거래량 열을 확인하세요.');
    if (useAdj) warnings.push('수정종가(Adj Close) 열이 있어 시/고/저/종가를 수정주가 기준으로 보정했습니다.');
    else if (cols.adj < 0) warnings.push('수정종가 열이 없습니다. 액면분할·배당이 있었다면 가격이 왜곡될 수 있습니다.');
    for (let i = 1; i < uniq.length; i++) {
      const ch = uniq[i].c / uniq[i - 1].c - 1;
      if (Math.abs(ch) > 0.4) { warnings.push(`${uniq[i].d} 종가가 전일 대비 ${(ch * 100).toFixed(0)}% 변동했습니다. 액면분할 등으로 수정되지 않은 가격인지 확인하세요.`); break; }
    }
    const data = {
      d: uniq.map((r) => r.d), o: uniq.map((r) => r.o), h: uniq.map((r) => r.h),
      l: uniq.map((r) => r.l), c: uniq.map((r) => r.c), v: uniq.map((r) => r.v),
      hasVol: cols.volume >= 0, hasHL: cols.high >= 0 && cols.low >= 0, hasOpen: cols.open >= 0,
    };
    const fl = [];
    for (const k of ['frgn', 'inst', 'indiv']) {
      if (!flowColOn(cols, k)) continue;
      const arr = uniq.map((r) => (r[k] == null ? null : r[k]));
      if (arr.some((x) => x != null)) { data[k] = arr; fl.push({ frgn: '외국인', inst: '기관', indiv: '개인' }[k]); }
    }
    if (fl.length) {
      data.flowUnit = opt.unit === 'shares' || opt.unit === 'krw' ? opt.unit : detectFlowUnit(['frgn', 'inst', 'indiv'].filter((k) => data[k]).map((k) => data[k]), cols.volume >= 0 ? data.v : []);
      if (opt.unit === 'krwToShares') { // 금액(원) → 수량(주) 근사 환산: 그날 종가로 나눔
        for (const k of ['frgn', 'inst', 'indiv']) if (data[k]) data[k] = data[k].map((v, i) => (v == null ? null : Math.round(v / data.c[i])));
        data.flowUnit = 'shares';
        warnings.push('수급 금액(원)을 그날 종가로 나눠 수량(주)으로 환산했습니다. 실제 체결가가 종가와 달라 약간의 오차(대략 1% 이내)가 있습니다.');
      }
      warnings.push(`수급 열(${fl.join('·')})도 함께 불러왔습니다. 단위는 ${data.flowUnit === 'krw' ? '금액(원)' : '수량(주)'}으로 판단했습니다. 틀리면 단위를 바꾸세요.`);
      if (hasInstSum(cols) && cols.inst < 0) warnings.push(`기관 = ${cols.instSum.map((j) => t.header[j]).join('+')} 열의 합계입니다.`);
    }
    return { data, warnings, count: uniq.length };
  }

  // 예전 호환: 텍스트를 바로 가격 데이터로
  function parseOHLCV(text, opt = {}) {
    const t = splitTable(text);
    if (t.error) return t;
    const cols = guessCols(t.header);
    if (cols.date < 0 || cols.close < 0) return { error: '날짜/종가 열을 찾지 못했습니다. 첫 줄에 "날짜,시가,고가,저가,종가,거래량" 같은 제목이 있어야 합니다. (인식한 제목: ' + t.header.join(' | ') + ')' };
    return buildDataset(t, cols, opt);
  }

  // 기존 데이터(a)에 새 데이터(b)를 날짜 기준으로 합칩니다. 같은 날짜는 b가 우선이지만,
  // b에 시가·고가·저가·거래량 열이 없으면(예: 수급 표) 기존 값은 그대로 두고 있는 값만 갱신합니다.
  function mergeDatasets(a, b) {
    const map = new Map();
    const FK = ['frgn', 'inst', 'indiv'];
    let overlap = 0, mismatch = 0;
    const put = (src, isNew) => {
      for (let i = 0; i < src.d.length; i++) {
        const d = src.d[i];
        let r = map.get(d);
        const existed = !!r;
        if (!r) { r = { frgn: null, inst: null, indiv: null }; map.set(d, r); }
        else if (isNew) { overlap++; if (Math.abs(r.c / src.c[i] - 1) > 0.01) mismatch++; }
        if (!existed || !isNew) Object.assign(r, { d, o: src.o[i], h: src.h[i], l: src.l[i], c: src.c[i], v: src.v[i] });
        else {
          r.c = src.c[i];
          if (src.hasOpen !== false) r.o = src.o[i];
          if (src.hasHL !== false) { r.h = src.h[i]; r.l = src.l[i]; }
          if (src.hasVol !== false) r.v = src.v[i];
        }
        for (const k of FK) if (src[k] && src[k][i] != null) r[k] = src[k][i];
      }
    };
    put(a, false); put(b, true);
    const rows = [...map.values()].sort((x, y) => (x.d < y.d ? -1 : 1));
    const data = { d: rows.map((r) => r.d), o: rows.map((r) => r.o), h: rows.map((r) => r.h), l: rows.map((r) => r.l), c: rows.map((r) => r.c), v: rows.map((r) => r.v), hasVol: !!(a.hasVol || b.hasVol), hasHL: !!(a.hasHL && b.hasHL), hasOpen: a.hasOpen !== false && b.hasOpen !== false };
    for (const k of FK) { const arr = rows.map((r) => r[k]); if (arr.some((x) => x != null)) data[k] = arr; }
    const bHas = FK.some((k) => b[k]), aHas = FK.some((k) => a[k]);
    const unitMismatch = !!(bHas && aHas && a.flowUnit && b.flowUnit && a.flowUnit !== b.flowUnit);
    if (bHas || aHas) data.flowUnit = (bHas && b.flowUnit) || a.flowUnit || 'shares';
    return { unitMismatch, data, added: rows.length - a.d.length, overlap, mismatch, keptOHLC: b.hasHL === false || b.hasOpen === false };
  }
  // 두 데이터가 같은 종목일 가능성: 겹치는 날짜에서 종가가 1% 이내로 같은 비율
  function sameStockScore(a, b) {
    const idx = new Map(a.d.map((d, i) => [d, i]));
    let overlap = 0, match = 0;
    for (let j = 0; j < b.d.length; j++) {
      const i = idx.get(b.d[j]);
      if (i === undefined) continue;
      overlap++;
      if (Math.abs(a.c[i] / b.c[j] - 1) <= 0.01) match++;
    }
    return { overlap, match, ratio: overlap ? match / overlap : 0 };
  }

  /* ---------- 수급만 있는 표를 기존 가격 데이터에 합치기 ---------- */
  function mergeFlow(data, table, cols, opt = {}) {
    const n = data.d.length;
    const idxOfDate = new Map(data.d.map((d, i) => [d, i]));
    const arrs = { frgn: flowColOn(cols, 'frgn') ? new Array(n).fill(null) : null, inst: flowColOn(cols, 'inst') ? new Array(n).fill(null) : null, indiv: flowColOn(cols, 'indiv') ? new Array(n).fill(null) : null };
    let matched = 0, unmatched = 0;
    const seen = new Set();
    for (const r of table.rows) {
      const d = parseDate(r[cols.date]);
      if (!d) continue;
      const i = idxOfDate.get(d);
      if (i === undefined) { unmatched++; continue; }
      let ok = false;
      for (const k of ['frgn', 'inst', 'indiv']) {
        if (!arrs[k]) continue;
        const v = flowCell(cols, r, k);
        if (v != null) { arrs[k][i] = v; ok = true; }
      }
      if (ok && !seen.has(i)) { seen.add(i); matched++; }
    }
    if (!matched) return { error: '가격 데이터와 날짜가 하나도 맞지 않습니다. 날짜 열과 기간을 확인하세요.' };
    if (opt.unit === 'krwToShares') {
      for (const k of ['frgn', 'inst', 'indiv']) if (arrs[k]) arrs[k] = arrs[k].map((v, i) => (v == null ? null : Math.round(v / data.c[i])));
      return { arrs, matched, unmatched, missing: n - matched, unit: 'shares', converted: true };
    }
    const unit = opt.unit === 'shares' || opt.unit === 'krw' ? opt.unit : detectFlowUnit(['frgn', 'inst', 'indiv'].filter((k) => arrs[k]).map((k) => arrs[k]), data.v);
    return { arrs, matched, unmatched, missing: n - matched, unit };
  }
  // 예전 호환
  const parseTable = (text, headerLine) => splitTable(text, headerLine);
  const guessFlowCols = (header) => { const c = guessCols(header); return { date: c.date, frgn: c.frgn, inst: c.inst, indiv: c.indiv }; };

  /* ---------- 저장된 데이터 요약(화면의 데이터 정보 카드용) ---------- */
  function dataInfo(data, range) {
    const n = data.d.length;
    const info = { days: n, from: data.d[0], to: data.d[n - 1], hasVol: !!data.hasVol, hasHL: !!data.hasHL, hasOpen: !!data.hasOpen, unit: data.flowUnit || 'shares', flow: {}, anyFlow: false };
    let ff = null, fl = null;
    for (const k of ['frgn', 'inst', 'indiv']) {
      const arr = data[k];
      if (!arr) { info.flow[k] = null; continue; }
      let cnt = 0, from = null, to = null;
      for (let i = 0; i < n; i++) if (arr[i] != null) { cnt++; if (!from) from = data.d[i]; to = data.d[i]; }
      info.flow[k] = cnt ? { count: cnt, from, to } : null;
      if (cnt) { info.anyFlow = true; if (!ff || from < ff) ff = from; if (!fl || to > fl) fl = to; }
    }
    info.flowFrom = ff; info.flowTo = fl;
    if (ff) { // 수급 구간 안인데 값이 빈 거래일, 수급 구간 밖의 거래일
      let inside = 0, empty = 0;
      for (let i = 0; i < n; i++) if (data.d[i] >= ff && data.d[i] <= fl) { inside++; if (!['frgn', 'inst', 'indiv'].some((k) => data[k] && data[k][i] != null)) empty++; }
      info.gapDays = empty; info.insideDays = inside; info.outsideDays = n - inside;
    }
    // 시뮬레이션 기간 안에서 수급이 있는 거래일
    const rf = (range && range.from) || data.d[0], rt = (range && range.to) || data.d[n - 1];
    let inR = 0, inRFlow = 0;
    for (let i = 0; i < n; i++) if (data.d[i] >= rf && data.d[i] <= rt) { inR++; if (['frgn', 'inst', 'indiv'].some((k) => data[k] && data[k][i] != null)) inRFlow++; }
    info.range = { from: rf, to: rt, days: inR, flowDays: inRFlow };
    info.recent = [];
    for (let i = Math.max(0, n - 8); i < n; i++) info.recent.push({ d: data.d[i], c: data.c[i], v: data.hasVol ? data.v[i] : null, frgn: data.frgn ? data.frgn[i] : null, inst: data.inst ? data.inst[i] : null, indiv: data.indiv ? data.indiv[i] : null });
    return info;
  }

  /* ---------- 지표 ---------- */
  function sma(arr, n) {
    const out = new Array(arr.length).fill(null);
    let sum = 0;
    for (let i = 0; i < arr.length; i++) {
      sum += arr[i];
      if (i >= n) sum -= arr[i - n];
      if (i >= n - 1) out[i] = sum / n;
    }
    return out;
  }
  function ema(arr, n) {
    const out = new Array(arr.length).fill(null);
    if (arr.length < n) return out;
    const k = 2 / (n + 1);
    let prev = 0;
    for (let i = 0; i < n; i++) prev += arr[i];
    prev /= n; out[n - 1] = prev;
    for (let i = n; i < arr.length; i++) { prev = arr[i] * k + prev * (1 - k); out[i] = prev; }
    return out;
  }
  const maOf = (type, arr, n) => (type === 'ema' ? ema(arr, n) : sma(arr, n));
  function rsi(arr, n) {
    const out = new Array(arr.length).fill(null);
    if (arr.length <= n) return out;
    let g = 0, l = 0;
    for (let i = 1; i <= n; i++) { const d = arr[i] - arr[i - 1]; if (d >= 0) g += d; else l -= d; }
    g /= n; l /= n;
    out[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    for (let i = n + 1; i < arr.length; i++) {
      const d = arr[i] - arr[i - 1];
      g = (g * (n - 1) + (d > 0 ? d : 0)) / n;
      l = (l * (n - 1) + (d < 0 ? -d : 0)) / n;
      out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    }
    return out;
  }
  function macd(arr, s, l, sig) {
    const es = ema(arr, s), el = ema(arr, l);
    const line = arr.map((_, i) => (es[i] != null && el[i] != null ? es[i] - el[i] : null));
    const start = line.findIndex((v) => v != null);
    const signal = new Array(arr.length).fill(null);
    if (start >= 0) {
      const sub = ema(line.slice(start), sig);
      sub.forEach((v, i) => { signal[start + i] = v; });
    }
    return { line, signal };
  }
  function bollinger(arr, n, k) {
    const mid = sma(arr, n);
    const up = new Array(arr.length).fill(null), lo = new Array(arr.length).fill(null);
    for (let i = n - 1; i < arr.length; i++) {
      let s = 0;
      for (let j = i - n + 1; j <= i; j++) s += (arr[j] - mid[i]) ** 2;
      const sd = Math.sqrt(s / n); // 모집단 표준편차
      up[i] = mid[i] + k * sd; lo[i] = mid[i] - k * sd;
    }
    return { mid, up, lo };
  }
  function atrValue(data, period) {
    let s = 0, cnt = 0;
    for (let i = 1; i < data.c.length && cnt < period; i++, cnt++) {
      s += Math.max(data.h[i] - data.l[i], Math.abs(data.h[i] - data.c[i - 1]), Math.abs(data.l[i] - data.c[i - 1]));
    }
    return cnt ? s / cnt : 0;
  }

  /* ---------- 조건 정의 ---------- */
  // use: 'both' = 매수/매도 모두, 'entry' = 매수 전용, 'exit' = 매도 전용
  // 매도 목록에 넣은 일반 조건은 "보유 순번 전량 매도" 신호가 됩니다.
  const MA_OPTS = [['sma', '단순(SMA)'], ['ema', '지수(EMA)']];
  const FLOW_WHO = [['frgn', '외국인'], ['inst', '기관'], ['indiv', '개인'], ['both', '외국인+기관 모두']];
  const COND_DEFS = {
    vol: { use: 'both', group: '거래량', label: '거래량 N주 이상', params: [{ k: 'n', label: '거래량(주)', def: 1000000 }] },
    volPrev: { use: 'both', group: '거래량', label: '거래량이 전일보다 높음(x배 초과)', params: [{ k: 'x', label: '배수 (1 = 어제보다 높음)', def: 1 }] },
    volChange: { use: 'both', group: '거래량', label: '거래량 증가·감소 (전일 등과 비교, 단순 또는 배수)', params: [
      { k: 'dir', label: '방향', def: 'up', opts: [['up', '증가 (상승)'], ['down', '감소 (하락)']] },
      { k: 'mode', label: '기준', def: 'simple', opts: [['simple', '단순 (늘기만/줄기만 하면)'], ['ratio', '배수 (N배 이상 늘 때 · N배 이하로 줄 때)']] },
      { k: 'x', label: '배수 (배수 기준일 때: 증가는 N배 이상, 감소는 N배 이하 예: 0.5)', def: 2 }, { k: 'k', label: '비교 일수 (1 = 전일)', def: 1 }] },
    volMa: { use: 'both', group: '거래량', label: '거래량이 거래량 이동평균(N일)보다 높음·낮음 (몇 배)', params: [
      { k: 'n', label: '이동평균 기간(일)', def: 20 }, { k: 'dir', label: '방향', def: 'above', opts: [['above', '넘을 때 (초과)'], ['below', '낮을 때 (미만)']] },
      { k: 'x', label: '배수 (1 = 평균 그대로, 2 = 평균의 2배)', def: 1 }] },
    dropVol: { use: 'both', group: '거래량', label: '당일 하락 + 거래량 급증 (거래량 동반 하락, 손절 신호)', params: [
      { k: 'pct', label: '당일 하락률 % (전일 종가 대비)', def: 2 }, { k: 'n', label: '거래량 평균 기간(일)', def: 20 }, { k: 'x', label: '거래량이 평균의 몇 배 이상', def: 2 }] },
    volRatio: { use: 'both', group: '거래량', label: '거래량이 최근 평균의 x배 이상', params: [{ k: 'n', label: '평균 기간(일)', def: 20 }, { k: 'x', label: '배수', def: 2 }] },
    maCross: { use: 'both', group: '이동평균', label: '이동평균 교차', params: [{ k: 'ma', label: '종류', def: 'sma', opts: MA_OPTS }, { k: 's', label: '단기', def: 5 }, { k: 'l', label: '장기', def: 20 }, { k: 'dir', label: '방향', def: 'up', opts: [['up', '골든크로스(상향 돌파)'], ['down', '데드크로스(하향 이탈)']] }] },
    maState: { use: 'both', group: '이동평균', label: '이동평균 단기선·장기선 위치(상태)', params: [{ k: 'ma', label: '종류', def: 'sma', opts: MA_OPTS }, { k: 's', label: '단기', def: 5 }, { k: 'l', label: '장기', def: 20 }, { k: 'dir', label: '조건', def: 'above', opts: [['above', '단기선이 위'], ['below', '단기선이 아래']] }] },
    maSlope: { use: 'both', group: '이동평균', label: '이동평균선 방향(상승/하락 중)', params: [{ k: 'ma', label: '종류', def: 'sma', opts: MA_OPTS }, { k: 'n', label: '기간(일)', def: 30 }, { k: 'k', label: '비교 일수(며칠 전과)', def: 5 }, { k: 'dir', label: '방향', def: 'up', opts: [['up', '상승 중(오늘 값이 더 높음)'], ['down', '하락 중']] }] },
    priceMa: { use: 'both', group: '이동평균', label: '종가와 이동평균 위치', params: [{ k: 'ma', label: '종류', def: 'sma', opts: MA_OPTS }, { k: 'n', label: '기간', def: 20 }, { k: 'dir', label: '조건', def: 'above', opts: [['above', '종가가 위'], ['below', '종가가 아래']] }] },
    bb: { use: 'both', group: '지표', label: '볼린저밴드 터치', params: [{ k: 'n', label: '기간', def: 20 }, { k: 'k', label: '배수', def: 2 }, { k: 'band', label: '밴드', def: 'lower', opts: [['lower', '하단'], ['upper', '상단']] }, { k: 'basis', label: '기준', def: 'close', opts: [['close', '종가'], ['extreme', '장중 저가/고가']] }] },
    rsi: { use: 'both', group: '지표', label: 'RSI', params: [{ k: 'n', label: '기간', def: 14 }, { k: 'op', label: '조건', def: 'lte', opts: [['lte', '이하'], ['gte', '이상']] }, { k: 'v', label: '값', def: 30 }] },
    macd: { use: 'both', group: '지표', label: 'MACD 시그널 교차', params: [{ k: 's', label: '단기', def: 12 }, { k: 'l', label: '장기', def: 26 }, { k: 'sig', label: '시그널', def: 9 }, { k: 'dir', label: '방향', def: 'up', opts: [['up', '상향 돌파'], ['down', '하향 이탈']] }] },
    breakout: { use: 'both', group: '지표', label: 'N일 신고가/신저가', params: [{ k: 'n', label: '기간(일)', def: 20 }, { k: 'dir', label: '방향', def: 'high', opts: [['high', '신고가 돌파'], ['low', '신저가 이탈']] }] },
    change: { use: 'both', group: '지표', label: '전일 대비 등락률', params: [{ k: 'op', label: '조건', def: 'lte', opts: [['lte', '이하'], ['gte', '이상']] }, { k: 'v', label: '등락률 %', def: -3 }] },
    flowSum: { use: 'both', group: '수급', label: '수급 누적 순매수 (최근 N일 합)', params: [
      { k: 'who', label: '투자자', def: 'combo', opts: [['frgn', '외국인'], ['inst', '기관'], ['indiv', '개인'], ['both', '외국인·기관 각각 모두 (누적 동시)'], ['combo', '외국인+기관 합산']] },
      { k: 'dir', label: '방향', def: 'buy', opts: [['buy', '순매수'], ['sell', '순매도']] },
      { k: 'n', label: '누적 일수', def: 5 }, { k: 'v', label: '누적 기준값 (수급 데이터 단위: 주 또는 원)', def: 1 }] },
    flow: { use: 'both', group: '수급', label: '투자자 수급(순매수/순매도)', params: [
      { k: 'who', label: '투자자', def: 'frgn', opts: FLOW_WHO },
      { k: 'dir', label: '방향', def: 'buy', opts: [['buy', '순매수'], ['sell', '순매도']] },
      { k: 'mode', label: '방식', def: 'day', opts: [['day', '당일 N주 이상'], ['streak', 'N일 연속'], ['sum', '최근 N일 누적 합이 값 이상'], ['ratio', '당일 순매수/거래량 %']] },
      { k: 'n', label: '일수(연속·누적)', def: 3 }, { k: 'v', label: '기준값(수급 데이터 단위: 주 또는 원, 비율은 %)', def: 100000 }] },
    dropLast: { use: 'entry', group: '분할매수', dyn: true, label: '보유 매수가 대비 N% 하락 시 추가 매수', params: [{ k: 'pct', label: '하락률 %', def: 10 }, { k: 'basis', label: '기준', def: 'last', opts: [['last', '직전 매수가'], ['avg', '전체 평단'], ['low', '가장 낮은 매수가']] }, { k: 'first', label: '보유 순번이 없으면', def: 'yes', opts: [['yes', '첫 매수로 진입'], ['no', '진입 안 함']] }] },
    riseLast: { use: 'entry', group: '분할매수', dyn: true, label: '보유 매수가 대비 N% 상승 시 추가 매수 (불타기)', params: [{ k: 'pct', label: '상승률 %', def: 5 }, { k: 'basis', label: '기준', def: 'last', opts: [['last', '직전 매수가'], ['avg', '전체 평단'], ['low', '가장 낮은 매수가']] }, { k: 'first', label: '보유 순번이 없으면', def: 'yes', opts: [['yes', '첫 매수로 진입'], ['no', '진입 안 함']] }] },
    maGap: { use: 'both', group: '이동평균', label: '종가가 이동평균선에서 N% 이상 벗어남 (이격도)', params: [{ k: 'ma', label: '종류', def: 'sma', opts: MA_OPTS }, { k: 'n', label: '기간(일)', def: 20 }, { k: 'dir', label: '방향', def: 'below', opts: [['below', '아래로 벗어남'], ['above', '위로 벗어남']] }, { k: 'pct', label: '이격 %', def: 5 }] },
    maAlign: { use: 'both', group: '이동평균', label: '이동평균 정배열·역배열 (단기>중기>장기)', params: [{ k: 'ma', label: '종류', def: 'sma', opts: MA_OPTS }, { k: 's', label: '단기', def: 5 }, { k: 'm', label: '중기', def: 20 }, { k: 'l', label: '장기', def: 60 }, { k: 'dir', label: '배열', def: 'up', opts: [['up', '정배열 (단기가 가장 위)'], ['down', '역배열']] }] },
    retN: { use: 'both', group: '가격 흐름', label: 'N일 전 대비 종가 등락률', params: [{ k: 'n', label: '며칠 전과(일)', def: 5 }, { k: 'op', label: '조건', def: 'lte', opts: [['lte', '이하'], ['gte', '이상']] }, { k: 'v', label: '등락률 %', def: -5 }] },
    streakDays: { use: 'both', group: '가격 흐름', label: 'N일 연속 상승·하락 (종가)', params: [{ k: 'n', label: '연속 일수', def: 3 }, { k: 'dir', label: '방향', def: 'down', opts: [['up', '상승'], ['down', '하락']] }] },
    gapOpen: { use: 'both', group: '가격 흐름', label: '갭 (시가가 전일 종가 대비 N% 이상 벌어짐)', params: [{ k: 'dir', label: '방향', def: 'down', opts: [['up', '갭 상승'], ['down', '갭 하락']] }, { k: 'pct', label: '갭 %', def: 2 }] },
    volBreak: { use: 'entry', group: '가격 흐름', label: '변동성 돌파: 시가 + 전일 변동폭 × K 에 닿으면 그 가격에 매수 (래리 윌리엄스)', params: [{ k: 'k', label: 'K (전일 고가−저가의 몇 배)', def: 0.5 }] },
    oops: { use: 'entry', group: '가격 흐름', label: 'Oops 패턴: 전일 저가보다 낮게 시작했다가 전일 저가로 회복하면 그 가격에 매수 (래리 윌리엄스)', params: [] },
    weekday: { use: 'both', group: '가격 흐름', label: '요일 (월~금 중 하루)', params: [{ k: 'day', label: '요일', def: '1', opts: [['1', '월요일'], ['2', '화요일'], ['3', '수요일'], ['4', '목요일'], ['5', '금요일']] }] },
    nearHigh: { use: 'both', group: '가격 흐름', label: 'N일 고점 근처 (고점 대비 X% 이내)', params: [{ k: 'n', label: '기간(일, 250 = 52주)', def: 250 }, { k: 'pct', label: '고점 대비 % 이내', def: 25 }] },
    fromHigh: { use: 'both', group: '가격 흐름', label: 'N일 고점 대비 X% 이상 하락 (낙폭)', params: [{ k: 'n', label: '기간(일)', def: 60 }, { k: 'pct', label: '하락 %', def: 15 }] },
    fromLow: { use: 'both', group: '가격 흐름', label: 'N일 저점 대비 X% 이상 반등', params: [{ k: 'n', label: '기간(일)', def: 20 }, { k: 'pct', label: '반등 %', def: 10 }] },
    candle: { use: 'both', group: '가격 흐름', label: '양봉·음봉 (몸통 X% 이상)', params: [{ k: 'dir', label: '봉', def: 'up', opts: [['up', '양봉'], ['down', '음봉']] }, { k: 'pct', label: '몸통 %', def: 1 }] },
    stoch: { use: 'both', group: '지표', label: '스토캐스틱 %K', params: [{ k: 'n', label: '기간(일)', def: 14 }, { k: 'op', label: '조건', def: 'lte', opts: [['lte', '이하'], ['gte', '이상']] }, { k: 'v', label: '값', def: 20 }] },
    bbWidth: { use: 'both', group: '지표', label: '볼린저 밴드폭(변동성) 수축·확대', params: [{ k: 'n', label: '기간', def: 20 }, { k: 'k', label: '배수', def: 2 }, { k: 'op', label: '조건', def: 'lte', opts: [['lte', '좁음 (수축)'], ['gte', '넓음 (확대)']] }, { k: 'v', label: '밴드폭 %', def: 5 }] },
    tp: { use: 'exit', group: '청산', dyn: true, label: '순번별 목표수익 % 도달 시 그 순번 매도', params: [{ k: 'pct', label: '수익률 %', def: 10 }] },
    sl: { use: 'exit', group: '청산', dyn: true, label: '순번별 손절 % 도달 시 그 순번 매도', params: [{ k: 'pct', label: '손실률 %', def: 10 }] },
    trail: { use: 'exit', group: '청산', dyn: true, label: '순번별 고점 대비 N% 하락(트레일링 스탑)', params: [{ k: 'pct', label: '하락률 %', def: 8 }] },
    nextDay: { use: 'exit', group: '청산', dyn: true, label: '돌파·Oops 매수 다음 날 청산 (다음 날 시가 또는 당일 종가)', params: [{ k: 'at', label: '청산 시점', def: 'open', opts: [['open', '다음 날 시가'], ['close', '당일 종가']] }] },
    holdDays: { use: 'exit', group: '청산', dyn: true, label: '순번별 N일 보유 후 매도', params: [{ k: 'n', label: '보유일(거래일)', def: 20 }] },
    avgPct: { use: 'exit', group: '청산', dyn: true, label: '전체 평단 대비 ±N% 도달 시 전량 매도', params: [{ k: 'dir', label: '방향', def: 'up', opts: [['up', '수익(+)'], ['down', '손절(-)']] }, { k: 'pct', label: '%', def: 10 }] },
  };
  const isDyn = (c) => !!(COND_DEFS[c.type] && COND_DEFS[c.type].dyn);

  function lookback(arr, i, n, fn) { // arr[i-n..i-1] 에 대해 fn 적용
    if (i < n) return null;
    let r = arr[i - n];
    for (let j = i - n + 1; j < i; j++) r = fn(r, arr[j]);
    return r;
  }

  function evalCond(data, cond, ctx) {
    const n = data.c.length;
    const out = new Array(n).fill(false);
    const p = cond;
    switch (cond.type) {
      case 'vol': { const t = num(p.n); for (let i = 0; i < n; i++) out[i] = data.v[i] >= t; break; }
      case 'volPrev': { const x = num(p.x, 1); for (let i = 1; i < n; i++) out[i] = data.v[i - 1] > 0 && data.v[i] > x * data.v[i - 1]; break; } // 어제 거래량보다 x배를 넘음
      case 'volChange': { const k = Math.max(1, Math.floor(num(p.k, 1))), x = num(p.x, 2); for (let i = k; i < n; i++) { const pv = data.v[i - k]; if (!(pv > 0)) continue; out[i] = p.dir === 'down' ? (p.mode === 'ratio' ? data.v[i] <= x * pv : data.v[i] < pv) : (p.mode === 'ratio' ? data.v[i] >= x * pv : data.v[i] > pv); } break; }
      case 'volMa': { const avg = sma(data.v, Math.max(2, Math.floor(num(p.n, 20)))), x = num(p.x, 1); for (let i = 0; i < n; i++) { if (avg[i] == null) continue; out[i] = p.dir === 'below' ? data.v[i] < x * avg[i] : data.v[i] > x * avg[i]; } break; } // 당일 포함 평균(차트의 거래량 이동평균선과 같음)
      case 'dropVol': { const avg = sma(data.v, Math.max(2, Math.floor(num(p.n, 20)))), t = num(p.pct, 2), x = num(p.x, 2); for (let i = 1; i < n; i++) { if (avg[i] == null) continue; const ch = (data.c[i] / data.c[i - 1] - 1) * 100; out[i] = ch <= -t && data.v[i] >= x * avg[i]; } break; }
      case 'volRatio': {
        const k = Math.max(1, Math.floor(num(p.n, 20))), x = num(p.x, 2);
        const avg = sma(data.v, k);
        for (let i = k; i < n; i++) out[i] = avg[i - 1] > 0 && data.v[i] >= x * avg[i - 1];
        break;
      }
      case 'maCross': {
        const s = maOf(p.ma, data.c, num(p.s, 5)), l = maOf(p.ma, data.c, num(p.l, 20));
        for (let i = 1; i < n; i++) {
          if (s[i] == null || l[i] == null || s[i - 1] == null || l[i - 1] == null) continue;
          out[i] = p.dir === 'down' ? s[i] < l[i] && s[i - 1] >= l[i - 1] : s[i] > l[i] && s[i - 1] <= l[i - 1];
        }
        break;
      }
      case 'maSlope': { // 이동평균선이 k일 전보다 높으면(낮으면) 상승(하락) 중
        const m = maOf(p.ma, data.c, Math.max(2, Math.floor(num(p.n, 30)))), k = Math.max(1, Math.floor(num(p.k, 5)));
        for (let i = k; i < n; i++) out[i] = m[i] != null && m[i - k] != null && (p.dir === 'down' ? m[i] < m[i - k] : m[i] > m[i - k]);
        break;
      }
      case 'maGap': { const m = maOf(p.ma, data.c, Math.max(2, Math.floor(num(p.n, 20)))), t = num(p.pct, 5) / 100; for (let i = 0; i < n; i++) out[i] = m[i] != null && (p.dir === 'above' ? data.c[i] >= m[i] * (1 + t) : data.c[i] <= m[i] * (1 - t)); break; }
      case 'maAlign': { const a = maOf(p.ma, data.c, Math.max(2, num(p.s, 5))), b = maOf(p.ma, data.c, Math.max(2, num(p.m, 20))), c2 = maOf(p.ma, data.c, Math.max(2, num(p.l, 60))); for (let i = 0; i < n; i++) out[i] = a[i] != null && b[i] != null && c2[i] != null && (p.dir === 'down' ? a[i] < b[i] && b[i] < c2[i] : a[i] > b[i] && b[i] > c2[i]); break; }
      case 'retN': { const k = Math.max(1, Math.floor(num(p.n, 5))), v = num(p.v, -5); for (let i = k; i < n; i++) { const r = (data.c[i] / data.c[i - k] - 1) * 100; out[i] = p.op === 'gte' ? r >= v : r <= v; } break; }
      case 'streakDays': { const k = Math.max(1, Math.floor(num(p.n, 3))); let run = 0; for (let i = 1; i < n; i++) { run = (p.dir === 'up' ? data.c[i] > data.c[i - 1] : data.c[i] < data.c[i - 1]) ? run + 1 : 0; out[i] = run >= k; } break; }
      case 'gapOpen': { const t = num(p.pct, 2); for (let i = 1; i < n; i++) { const g = (data.o[i] / data.c[i - 1] - 1) * 100; out[i] = p.dir === 'up' ? g >= t : g <= -t; } break; }
      case 'volBreak': { const k = num(p.k, 0.5); for (let i = 1; i < n; i++) { const rng = data.h[i - 1] - data.l[i - 1]; out[i] = rng > 0 && data.h[i] >= data.o[i] + k * rng; } break; } // 당일 고가가 시가 + K×전일 변동폭에 닿음(그 가격에 체결 가정)
      case 'oops': { for (let i = 1; i < n; i++) out[i] = data.o[i] < data.l[i - 1] && data.h[i] >= data.l[i - 1]; break; } // 전일 저가보다 낮게 시작했다가 전일 저가를 회복
      case 'weekday': { const w = Number(p.day) || 1; for (let i = 0; i < n; i++) out[i] = new Date(data.d[i] + 'T00:00:00Z').getUTCDay() === w; break; }
      case 'nearHigh': { const k = Math.max(2, Math.floor(num(p.n, 250))), t = num(p.pct, 25) / 100; for (let i = k - 1; i < n; i++) { let hi = -Infinity; for (let j = i - k + 1; j <= i; j++) if (data.h[j] > hi) hi = data.h[j]; out[i] = data.c[i] >= hi * (1 - t); } break; } // 52주 고점 근처(미너비니 추세 템플릿 7번)
      case 'fromHigh': { const k = Math.max(2, Math.floor(num(p.n, 60))), t = num(p.pct, 15) / 100; for (let i = k - 1; i < n; i++) { let hi = -Infinity; for (let j = i - k + 1; j <= i; j++) if (data.h[j] > hi) hi = data.h[j]; out[i] = data.c[i] <= hi * (1 - t); } break; }
      case 'fromLow': { const k = Math.max(2, Math.floor(num(p.n, 20))), t = num(p.pct, 10) / 100; for (let i = k - 1; i < n; i++) { let lo = Infinity; for (let j = i - k + 1; j <= i; j++) if (data.l[j] < lo) lo = data.l[j]; out[i] = data.c[i] >= lo * (1 + t); } break; }
      case 'candle': { const t = num(p.pct, 1); for (let i = 0; i < n; i++) { const body = data.o[i] > 0 ? (data.c[i] / data.o[i] - 1) * 100 : 0; out[i] = p.dir === 'down' ? body <= -t : body >= t; } break; }
      case 'stoch': { const k = Math.max(2, Math.floor(num(p.n, 14))), v = num(p.v, 20); for (let i = k - 1; i < n; i++) { let hi = -Infinity, lo = Infinity; for (let j = i - k + 1; j <= i; j++) { if (data.h[j] > hi) hi = data.h[j]; if (data.l[j] < lo) lo = data.l[j]; } if (hi > lo) { const K = ((data.c[i] - lo) / (hi - lo)) * 100; out[i] = p.op === 'gte' ? K >= v : K <= v; } } break; }
      case 'bbWidth': { const b = bollinger(data.c, Math.max(2, Math.floor(num(p.n, 20))), num(p.k, 2)), v = num(p.v, 5); for (let i = 0; i < n; i++) { if (b.up[i] == null || b.lo[i] == null || !(b.mid[i] > 0)) continue; const w = ((b.up[i] - b.lo[i]) / b.mid[i]) * 100; out[i] = p.op === 'gte' ? w >= v : w <= v; } break; }
      case 'maState': {
        const s = maOf(p.ma, data.c, num(p.s, 5)), l = maOf(p.ma, data.c, num(p.l, 20));
        for (let i = 0; i < n; i++) out[i] = s[i] != null && l[i] != null && (p.dir === 'below' ? s[i] < l[i] : s[i] > l[i]);
        break;
      }
      case 'priceMa': {
        const m = maOf(p.ma, data.c, num(p.n, 20));
        for (let i = 0; i < n; i++) out[i] = m[i] != null && (p.dir === 'below' ? data.c[i] < m[i] : data.c[i] > m[i]);
        break;
      }
      case 'bb': {
        const b = bollinger(data.c, num(p.n, 20), num(p.k, 2));
        if (p.band === 'upper') { const src = p.basis === 'extreme' ? data.h : data.c; for (let i = 0; i < n; i++) out[i] = b.up[i] != null && src[i] >= b.up[i]; }
        else { const src = p.basis === 'extreme' ? data.l : data.c; for (let i = 0; i < n; i++) out[i] = b.lo[i] != null && src[i] <= b.lo[i]; }
        break;
      }
      case 'rsi': {
        const r = rsi(data.c, Math.max(2, Math.floor(num(p.n, 14)))), v = num(p.v, 30);
        for (let i = 0; i < n; i++) out[i] = r[i] != null && (p.op === 'gte' ? r[i] >= v : r[i] <= v);
        break;
      }
      case 'macd': {
        const m = macd(data.c, num(p.s, 12), num(p.l, 26), num(p.sig, 9));
        for (let i = 1; i < n; i++) {
          if (m.line[i] == null || m.signal[i] == null || m.line[i - 1] == null || m.signal[i - 1] == null) continue;
          out[i] = p.dir === 'down' ? m.line[i] < m.signal[i] && m.line[i - 1] >= m.signal[i - 1] : m.line[i] > m.signal[i] && m.line[i - 1] <= m.signal[i - 1];
        }
        break;
      }
      case 'breakout': {
        const k = Math.max(2, Math.floor(num(p.n, 20)));
        for (let i = k; i < n; i++) {
          if (p.dir === 'low') out[i] = data.c[i] < lookback(data.l, i, k, Math.min);
          else out[i] = data.c[i] > lookback(data.h, i, k, Math.max);
        }
        break;
      }
      case 'change': {
        const v = num(p.v, -3);
        for (let i = 1; i < n; i++) { const ch = (data.c[i] / data.c[i - 1] - 1) * 100; out[i] = p.op === 'gte' ? ch >= v : ch <= v; }
        break;
      }
      case 'flowSum': { // 최근 N일 누적 순매수(매도)가 기준값 이상. who: 외국인·기관·개인 / both=외국인과 기관이 각각(동시에) / combo=둘을 합산
        const sell = p.dir === 'sell', k = Math.max(1, Math.floor(num(p.n, 5))), v = num(p.v, 0);
        const whoList = p.who === 'combo' ? ['combo'] : p.who === 'both' ? ['frgn', 'inst'] : [p.who];
        const arrOf = (w) => (w === 'combo' ? (data.frgn && data.inst ? data.frgn.map((x, i) => (x == null || data.inst[i] == null ? null : x + data.inst[i])) : null) : data[w]);
        const per = whoList.map((w) => { const x = arrOf(w), o = new Array(n).fill(false); if (!x) return o;
          for (let i = k - 1; i < n; i++) { let sum = 0, ok = true; for (let j = i - k + 1; j <= i; j++) { if (x[j] == null) { ok = false; break; } sum += x[j]; } o[i] = ok && (sell ? sum <= -v : sum >= v); }
          return o; });
        for (let i = 0; i < n; i++) out[i] = per.every((a) => a[i]);
        break;
      }
      case 'flow': {
        const who = p.who === 'both' ? ['frgn', 'inst'] : [p.who];
        const sell = p.dir === 'sell';
        const k = Math.max(1, Math.floor(num(p.n, 3))), v = num(p.v, 0);
        const per = who.map((w) => {
          const x = data[w];
          const o = new Array(n).fill(false);
          if (!x) return o;
          for (let i = 0; i < n; i++) {
            if (x[i] == null) continue;
            if (p.mode === 'day') o[i] = sell ? x[i] <= -v : x[i] >= v;
            else if (p.mode === 'ratio') { const base = data.flowUnit === 'krw' ? data.v[i] * data.c[i] : data.v[i]; o[i] = base > 0 && (sell ? (x[i] / base) * 100 <= -v : (x[i] / base) * 100 >= v); }
            else if (p.mode === 'streak') {
              if (i < k - 1) continue;
              let ok = true;
              for (let j = i - k + 1; j <= i; j++) if (x[j] == null || (sell ? x[j] >= 0 : x[j] <= 0)) { ok = false; break; }
              o[i] = ok;
            } else if (p.mode === 'sum') {
              if (i < k - 1) continue;
              let s = 0, ok = true;
              for (let j = i - k + 1; j <= i; j++) { if (x[j] == null) { ok = false; break; } s += x[j]; }
              o[i] = ok && (sell ? s <= -v : s >= v);
            }
          }
          return o;
        });
        for (let i = 0; i < n; i++) out[i] = per.every((a) => a[i]);
        break;
      }
      default: break;
    }
    return out;
  }
  function combine(sigs, mode, n) {
    const out = new Array(n).fill(false);
    if (!sigs.length) return out;
    for (let i = 0; i < n; i++) out[i] = mode === 'OR' ? sigs.some((s) => s[i]) : sigs.every((s) => s[i]);
    return out;
  }

  /* ---------- 조건식(트리): 한 층은 AND 또는 OR 하나, 섞으려면 괄호(묶음)로 ----------
     side = { mode, conds }(예전 형식) 또는 { expr: { op, items: [조건 | 묶음] } }. 비어 있는 묶음은 무시합니다. */
  const isLeaf = (n) => !!(n && n.type);
  function exprOf(side) { const s = side || {}; if (s.expr && Array.isArray(s.expr.items)) return s.expr; return { op: s.mode === 'OR' ? 'OR' : 'AND', items: (s.conds || []).slice() }; }
  function exprLeaves(node, out) { out = out || []; if (!node) return out; if (isLeaf(node)) out.push(node); else for (const it of node.items || []) exprLeaves(it, out); return out; }
  // f(조건) → 참/거짓, ok: 계산 대상 조건 집합. 대상 밖 조건·빈 묶음은 null(무시)
  function evalExpr(node, f, ok) {
    if (!node) return null;
    if (isLeaf(node)) return ok.has(node) ? !!f(node) : null;
    const vals = (node.items || []).map((it) => evalExpr(it, f, ok)).filter((v) => v !== null);
    if (!vals.length) return null;
    return node.op === 'OR' ? vals.some(Boolean) : vals.every(Boolean);
  }
  // N일 이내: 오늘 포함 최근 N일 중 하루라도 참이면 참(사건형 조건을 AND로 묶을 때 필요). N이 1이하면 그대로
  function applyWithin(arr, w) {
    const k = Math.floor(Number(w)); if (!(k > 1)) return arr;
    const out = new Array(arr.length).fill(false); let last = -1e9;
    for (let i = 0; i < arr.length; i++) { if (arr[i]) last = i; out[i] = i - last < k; }
    return out;
  }
  const condArr = (data, c, ctx) => applyWithin(evalCond(data, c, ctx), c.within);
  // 수급 조건이 필요로 하는 투자자 열(외국인·기관·개인). ‘외국인·기관 각각 동시(both)’와 ‘합산(combo)’은 둘 다 필요
  const isFlowType = (c) => !!c && (c.type === 'flow' || c.type === 'flowSum');
  const flowWho = (c) => (c.who === 'both' || c.who === 'combo' ? ['frgn', 'inst'] : [c.who]);
  function needsFlow(cfg) { return [].concat(exprLeaves(exprOf(cfg.entries)), ...(cfg.rules || []).map((r) => exprLeaves(exprOf(r))), exprLeaves(exprOf(cfg.exits))).some(isFlowType); }

  /* ---------- 엔진 ---------- */
  function runBacktest(data, cfg, settings) {
    const n = data.c.length;
    const rates = SM.ratesOf(settings, cfg.market || 'KR');
    const ctx = {};
    const eExpr = exprOf(cfg.entries), xExpr = exprOf(cfg.exits);
    // 매수 규칙: 기본 규칙(cfg.entries · cfg.qty) + 추가 규칙(cfg.rules: 조건식과 수량). 여러 규칙이 같은 날 참이면 수량이 큰 쪽 하나만 매수
    // 규칙마다 수량·수량 배수·최대 횟수·매수 간격을 따로 가짐(추가 규칙에 값이 없으면 기본 규칙 값을 이어받음). 최대 투입금·청산 후 쉬는 날은 전략 전체 공통
    const rset = (o, d) => ({ qty: num(o.qty, d.qty), growth: num(o.growth, d.growth) > 0 ? num(o.growth, d.growth) : 1, maxLots: Math.floor(num(o.maxLots, d.maxLots)), minGap: Math.max(0, Math.floor(num(o.minGap, d.minGap))) });
    const base0 = rset(cfg, { qty: 1, growth: 1, maxLots: 0, minGap: 0 });
    const rules = [Object.assign({ expr: eExpr }, base0)].concat((Array.isArray(cfg.rules) ? cfg.rules : []).map((r) => Object.assign({ expr: exprOf(r) }, rset(r, base0))));
    rules.forEach((r, k) => { r.k = k; r.last = -1e9; }); 
    rules.forEach((r) => { r.leaves = exprLeaves(r.expr).filter((c) => COND_DEFS[c.type] && COND_DEFS[c.type].use !== 'exit'); r.trigLeaf = r.leaves.find((c) => c.type === 'volBreak' || c.type === 'oops') || null; }); // 돌파·Oops 규칙: 장중 가격(돌파 가격)에 체결, 나머지 조건은 전일 기준
    const entryConds = [...new Set([].concat(...rules.map((r) => r.leaves)))];
    const exitConds = exprLeaves(xExpr).filter((c) => COND_DEFS[c.type] && COND_DEFS[c.type].use !== 'entry');
    const errors = [];
    const allConds = entryConds.concat(exitConds);
    if (!data.hasHL && entryConds.some((c) => c.type === 'volBreak' || c.type === 'oops')) errors.push('시가·고가·저가가 있는 데이터가 필요합니다(변동성 돌파·Oops 조건).');
    if (!data.hasVol && allConds.some((c) => ['vol', 'volRatio', 'volPrev', 'volChange', 'volMa', 'dropVol'].includes(c.type) || (c.type === 'flow' && ['ratio'].includes(c.mode)))) errors.push('거래량 데이터가 없어 거래량 조건을 쓸 수 없습니다.');
    for (const c of allConds) {
      if (isFlowType(c)) {
        const who = flowWho(c);
        for (const w of who) if (!data[w]) errors.push(`${{ frgn: '외국인', inst: '기관', indiv: '개인' }[w]} 수급 데이터가 없습니다. 선택한 데이터에 수급이 합쳐져 있지 않습니다. 시뮬레이션 › 1. 데이터 불러오기에서 “자동 수집 시세·수급 불러오기” 또는 수급 파일로 먼저 합치세요.`);
      }
    }
    if (!entryConds.length) errors.push('매수 조건을 1개 이상 추가하세요.');
    if (errors.length) return { error: [...new Set(errors)].join(' ') };

    const entrySet = new Set(entryConds), entryArr = new Map();
    for (const c of entryConds) if (!isDyn(c)) entryArr.set(c, condArr(data, c, ctx));
    const exitStaticConds = exitConds.filter((c) => !isDyn(c)), exitStaticSet = new Set(exitStaticConds), exitArr = new Map(); // 순번별·평단 조건(손절·목표 등)은 식 밖에서 따로 도달하면 매도
    for (const c of exitStaticConds) exitArr.set(c, condArr(data, c, ctx));
    const exitSig = Array.from({ length: n }, (_, i) => !!evalExpr(xExpr, (c) => exitArr.get(c)[i], exitStaticSet));
    const dyn = (t) => exitConds.filter((c) => c.type === t), ndC = dyn('nextDay')[0] || null;
    const tpC = dyn('tp'), slC = dyn('sl'), trC = dyn('trail'), hdC = dyn('holdDays'), apC = dyn('avgPct');

    const from = cfg.from || data.d[0], to = cfg.to || data.d[n - 1];
    const fillClose = cfg.fill === 'close';
    const qtyCfg = num(cfg.qty, 1);
    const maxInvest = num(cfg.maxInvest, 0);

    const open = [], trades = [], buys = [], sells = [], equity = [];
    let pending = [], lotNo = 0, realized = 0, feesTotal = 0, peakInvested = 0, firstBuyIdx = -1, skipped = 0;
    let startIdx = -1, endIdx = -1, lastBuyIdx = -1e9, lastCloseIdx = -1e9;
    const cooldown = Math.max(0, Math.floor(num(cfg.cooldown, 0))); // 청산 뒤 쉬는 거래일(공통). 매수 간격·최대 횟수·배수는 규칙마다(rules)
    const cycles = []; let cyc = null; // 사이클 = 첫 매수 ~ 보유 순번이 모두 팔릴 때까지(물타기 전략이 ‘언제 본전·이익이 되는지’ 보기 위함)

    const invested = () => open.reduce((a, l) => a + l.qty * l.price + l.fee, 0);
    function buyQty(price, base, rk) {
      const r = rules[rk || 0], g = Math.pow(r.growth, open.filter((l) => (l.rule || 0) === r.k).length), q0 = base != null ? base : qtyCfg; // 배수는 그 규칙으로 산(보유 중인) 횟수 기준
      if (cfg.qtyMode === 'amount') return Math.floor((q0 * g) / price);
      return Math.max(1, Math.round(q0 * g));
    }
    function execBuy(i, price, wc, base, rk) {
      const qty = buyQty(price, base, rk);
      if (!(qty > 0)) return;
      const fee = qty * price * (rates.buyFee / 100);
      if (maxInvest > 0 && invested() + qty * price + fee > maxInvest) { skipped++; return; }
      open.push({ no: ++lotNo, idx: i, date: data.d[i], price, qty, fee, peak: price, rule: rk || 0 }); rules[rk || 0].last = i;
      feesTotal += fee;
      const seq = (cyc ? cyc.lots : 0) + 1;
      buys.push({ i, price, qty, cyc: cycles.length + 1, seq }); // cyc: 사이클 번호, seq: 그 사이클의 몇 번째 매수
      if (firstBuyIdx < 0) firstBuyIdx = i;
      lastBuyIdx = i;
      peakInvested = Math.max(peakInvested, invested());
      if (!cyc) cyc = { no: cycles.length + 1, buys: [], startIdx: i, startDate: data.d[i], lots: 0, maxLots: 0, peakInv: 0, qty: 0, realized: 0, worst: 0, firstPrice: price, lowPrice: price };
      cyc.lots++; cyc.qty += qty; cyc.maxLots = Math.max(cyc.maxLots, open.length); cyc.peakInv = Math.max(cyc.peakInv, invested()); cyc.lowPrice = Math.min(cyc.lowPrice, price);
      { const q = open.reduce((a, l) => a + l.qty, 0), cost = open.reduce((a, l) => a + l.qty * l.price, 0); // 이 매수 직후의 보유 수량·평단(수수료 제외)
        cyc.buys.push({ lot: lotNo, i, date: data.d[i], seq, price, qty, cumQty: q, cost: invested(), avg: cost / q, close: data.c[i], why: wc || [] }); } // why: 이 매수가 나온 날 참이었던 매수 조건들
    }
    function execSell(lot, i, price, reason, wc) {
      const k = open.indexOf(lot);
      if (k < 0) return;
      open.splice(k, 1);
      const proceeds = lot.qty * price;
      const sf = proceeds * (rates.sellFee / 100), tx = proceeds * (rates.sellTax / 100);
      const pnl = proceeds - sf - tx - lot.qty * lot.price - lot.fee;
      feesTotal += sf + tx;
      realized += pnl;
      trades.push({ no: lot.no, buyDate: lot.date, buyPrice: lot.price, sellDate: data.d[i], sellPrice: price, qty: lot.qty, fee: lot.fee + sf + tx, pnl, ret: pnl / (lot.qty * lot.price + lot.fee), days: SM.daysBetween(lot.date, data.d[i]), reason });
      sells.push({ i, price, qty: lot.qty });
      if (!open.length) lastCloseIdx = i;
      if (cyc) {
        cyc.realized += pnl;
        if (!open.length) { cyc.sellWhy = { text: reason || '', conds: wc || [] }; cyc.endIdx = i; cyc.endDate = data.d[i]; cyc.days = SM.daysBetween(cyc.startDate, data.d[i]); cyc.sellPrice = price; cyc.sellQty = cyc.qty; cyc.ret = cyc.peakInv > 0 ? cyc.realized / cyc.peakInv : null; cycles.push(cyc); cyc = null; }
      }
    }
    function entryDyn(c, i) {
      const cl = data.c[i];
      if (!open.length) return c.first !== 'no';
      let ref;
      if (c.basis === 'avg') { const q = open.reduce((a, l) => a + l.qty, 0); ref = open.reduce((a, l) => a + l.qty * l.price, 0) / q; }
      else if (c.basis === 'low') ref = Math.min(...open.map((l) => l.price));
      else ref = open[open.length - 1].price;
      if (c.type === 'riseLast') return cl >= ref * (1 + num(c.pct, 5) / 100);
      return cl <= ref * (1 - num(c.pct, 10) / 100);
    }

    for (let i = 0; i < n; i++) {
      const d = data.d[i];
      const inP = d >= from && d <= to;
      if (d > to) break;
      if (pending.length) { // (당일 종가 체결 방식에서는 돌파 매수 뒤 ‘다음 날 시가 청산’ 예약만 들어 있음)
        const orders = pending; pending = [];
        for (const o of orders) { if (o.t === 'buy') execBuy(i, data.o[i], o.wc, o.qty, o.rule); else execSell(o.lot, i, data.o[i], o.why, o.wc); }
      }
      if (!inP) continue;
      if (startIdx < 0) startIdx = i;
      endIdx = i;
      const c = data.c[i];
      for (const l of open) if (c > l.peak) l.peak = c;
      const sellOrders = [];
      let sellAll = false, allWhy = '신호 청산', allWc = [];
      if (open.length) {
        if (exitSig[i] && exitStaticConds.length) { sellAll = true; allWc = exitStaticConds.filter((c) => exitArr.get(c)[i]).map((c) => Object.assign({}, c)); }
        if (!sellAll && apC.length) {
          const q = open.reduce((a, l) => a + l.qty, 0), avg = open.reduce((a, l) => a + l.qty * l.price, 0) / q;
          for (const a of apC) {
            const pc = num(a.pct, 10) / 100;
            if (a.dir === 'down' ? c <= avg * (1 - pc) : c >= avg * (1 + pc)) { sellAll = true; allWhy = a.dir === 'down' ? '평단 손절' : '평단 목표'; allWc = [Object.assign({}, a)]; break; }
          }
        }
        if (sellAll) open.forEach((l) => sellOrders.push({ t: 'sell', lot: l, why: allWhy, wc: allWc }));
        else {
          for (const l of open) {
            const ret = c / l.price - 1;
            let why = null, wcond = null;
            if ((wcond = tpC.find((x) => ret >= num(x.pct) / 100))) why = '목표수익';
            else if ((wcond = slC.find((x) => ret <= -num(x.pct) / 100))) why = '손절';
            else if ((wcond = trC.find((x) => l.idx < i && c <= l.peak * (1 - num(x.pct) / 100)))) why = '트레일링';
            else if ((wcond = hdC.find((x) => i - l.idx >= num(x.n)))) why = '보유기간';
            if (why) sellOrders.push({ t: 'sell', lot: l, why, wc: [Object.assign({}, wcond)] });
          }
        }
      }
      const pendBuys = pending.filter((o) => o.t === 'buy').length;
      const leafOn = (cd) => (entryArr.has(cd) ? entryArr.get(cd)[i] : entryDyn(cd, i));
      const holdNow = open.length - sellOrders.length + pendBuys > 0; // 쉬는 날 규칙: 보유가 없을 때는 마지막 청산 뒤 cooldown일(공통), 보유 중에는 그 규칙의 마지막 매수 뒤 minGap일이 지나야 매수
      const alive = (k) => open.filter((l) => (l.rule || 0) === k && !sellOrders.some((o) => o.lot === l)).length + pending.filter((o) => o.t === 'buy' && (o.rule || 0) === k).length;
      const okRule = (r) => !(r.minGap > 0 && holdNow && i - r.last < r.minGap) && (r.maxLots <= 0 || alive(r.k) < r.maxLots);
      const leafFor = (r) => (!r.trigLeaf ? leafOn : (cd) => (cd.type === 'volBreak' || cd.type === 'oops' ? entryArr.get(cd)[i] : entryArr.has(cd) ? (i > 0 ? entryArr.get(cd)[i - 1] : false) : entryDyn(cd, i))); // 돌파 규칙: 돌파 조건만 오늘 값, 나머지 정적 조건은 전일 값(미래 정보 방지)
      const hit = rules.filter((r) => !!evalExpr(r.expr, leafFor(r), entrySet) && okRule(r)), sig = hit.length > 0, ruleQty = sig ? Math.max(...hit.map((r) => r.qty)) : 0, winners = hit.filter((r) => r.qty === ruleQty);
      const rest = cooldown > 0 && !holdNow && i - lastCloseIdx < cooldown;
      const canBuy = sig && !sellAll && !rest;
      const orders = sellOrders.slice(); let trigBuy = null;
      if (canBuy) {
        const w0 = winners[0], bo = { t: 'buy', qty: ruleQty, rule: w0.k, wc: [...new Set([].concat(...winners.map((r) => r.leaves)))].filter(leafFor(w0)).map((cd) => Object.assign({}, cd)) };
        if (w0.trigLeaf && entryArr.get(w0.trigLeaf)[i]) trigBuy = bo; else orders.push(bo); // 돌파 조건이 참이면 장중 돌파 가격에 바로 체결, 그렇지 않으면(다른 가지로 참) 기존 방식
      }
      if (fillClose) { for (const o of orders) { if (o.t === 'buy') execBuy(i, c, o.wc, o.qty, o.rule); else execSell(o.lot, i, c, o.why, o.wc); } }
      else if (i < n - 1 && data.d[i + 1] <= to) pending.push(...orders);
      if (trigBuy) { // 돌파 가격 체결(낙관적 가정: 슬리피지 없음). 다음 날 청산 옵션이 있으면 바로 예약
        const lf = rules[trigBuy.rule].trigLeaf, px = lf.type === 'oops' ? data.l[i - 1] : data.o[i] + num(lf.k, 0.5) * (data.h[i - 1] - data.l[i - 1]), before = open.length;
        execBuy(i, px, trigBuy.wc, trigBuy.qty, trigBuy.rule);
        if (open.length > before && ndC) { const lot = open[open.length - 1]; if (ndC.at === 'close') execSell(lot, i, c, '당일 종가 청산', [Object.assign({}, ndC)]); else if (i < n - 1 && data.d[i + 1] <= to) pending.push({ t: 'sell', lot, why: '다음 날 시가 청산', wc: [Object.assign({}, ndC)] }); }
      }
      let unrl = 0;
      for (const l of open) unrl += (c - l.price) * l.qty - l.fee;
      equity.push({ i, d, v: realized + unrl });
      if (cyc) cyc.worst = Math.min(cyc.worst, cyc.realized + unrl);
    }
    if (startIdx < 0) return { error: '선택한 기간에 데이터가 없습니다.' };
    const lastC = data.c[endIdx];
    let unrl = 0, openQty = 0;
    for (const l of open) { unrl += (lastC - l.price) * l.qty - l.fee; openQty += l.qty; }
    const total = realized + unrl;
    let peak = -Infinity, mdd = 0, minEq = 0;
    for (const e of equity) { peak = Math.max(peak, e.v); mdd = Math.min(mdd, e.v - peak); minEq = Math.min(minEq, e.v); }
    let bh = null;
    if (peakInvested > 0) {
      const bi = firstBuyIdx >= 0 ? firstBuyIdx : startIdx;
      const p0 = fillClose ? data.c[bi] : data.o[bi];
      const sh = peakInvested / (p0 * (1 + rates.buyFee / 100));
      const pnl = sh * (lastC * (1 - (rates.sellFee + rates.sellTax) / 100) - p0 * (1 + rates.buyFee / 100));
      bh = { pnl, ret: pnl / peakInvested, startDate: data.d[bi] };
    }
    const wins = trades.filter((t) => t.pnl > 0).length;
    let openCycle = null;
    if (cyc) openCycle = Object.assign({}, cyc, { open: true, endDate: data.d[endIdx], days: SM.daysBetween(cyc.startDate, data.d[endIdx]), unrealized: unrl, lastPrice: lastC, ret: cyc.peakInv > 0 ? (cyc.realized + unrl) / cyc.peakInv : null });
    const cd = cycles.map((x) => x.days), avg = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null), mx = (a) => (a.length ? Math.max(...a) : null);
    const dist = {}; for (const x of cycles) dist[x.lots] = (dist[x.lots] || 0) + 1; // 몇 번 매수하고 청산됐는지의 분포
    const cycleStats = { count: cycles.length, avgDays: cd.length ? cd.reduce((a, b) => a + b, 0) / cd.length : null, maxDays: cd.length ? Math.max(...cd) : null, minDays: cd.length ? Math.min(...cd) : null, maxLots: Math.max(0, ...cycles.map((x) => x.maxLots), openCycle ? openCycle.maxLots : 0), maxInvest: Math.max(0, ...cycles.map((x) => x.peakInv), openCycle ? openCycle.peakInv : 0), worst: Math.min(0, ...cycles.map((x) => x.worst), openCycle ? openCycle.worst : 0), wins: cycles.filter((x) => x.realized > 0).length, avgLots: avg(cycles.map((x) => x.lots)), avgInvest: avg(cycles.map((x) => x.peakInv)), avgQty: avg(cycles.map((x) => x.qty)), maxQty: mx(cycles.map((x) => x.qty)), maxLotsDone: mx(cycles.map((x) => x.lots)), maxInvestDone: mx(cycles.map((x) => x.peakInv)), dist };
    return {
      cycles, openCycle, cycleStats, cfg, trades, buys, sells, equity, startIdx, endIdx,
      summary: {
        buyCount: buys.length, closed: trades.length, open: open.length, openQty, wins,
        winRate: trades.length ? wins / trades.length : null,
        realized, unrealized: unrl, total, peakInvested, retOnPeak: peakInvested > 0 ? total / peakInvested : null,
        mdd, minEq, fees: feesTotal, bh, skipped,
        avgDays: trades.length ? trades.reduce((a, t) => a + t.days, 0) / trades.length : null,
      },
    };
  }

  // 기간 분할 검증: 앞 기간(설정용)과 뒤 기간(검증용)을 각각 돌립니다.
  function runSplitValidation(data, cfg, settings, splitDate) {
    const from = cfg.from || data.d[0], to = cfg.to || data.d[data.d.length - 1];
    const a = runBacktest(data, Object.assign({}, cfg, { from, to: splitDate }), settings);
    const next = data.d.find((d) => d > splitDate);
    const b = next ? runBacktest(data, Object.assign({}, cfg, { from: next, to }), settings) : { error: '분할일 이후 데이터가 없습니다.' };
    return { a, b, splitDate };
  }

  // 차트에 겹쳐 그릴 선 목록
  function overlayLines(data, cfg) {
    const palette = ['#2563eb', '#d97706', '#9333ea', '#0891b2', '#be185d', '#65a30d'];
    const lines = [], seen = new Set();
    let pi = 0;
    for (const c of [].concat(exprLeaves(exprOf(cfg.entries)), ...(cfg.rules || []).map((r) => exprLeaves(exprOf(r))), exprLeaves(exprOf(cfg.exits)))) {
      if (c.type === 'maCross' || c.type === 'maState') {
        for (const k of [num(c.s, 5), num(c.l, 20)]) { const key = (c.ma || 'sma') + k; if (seen.has(key)) continue; seen.add(key); lines.push({ name: (c.ma === 'ema' ? 'EMA' : 'MA') + k, arr: maOf(c.ma, data.c, k), color: palette[pi++ % palette.length] }); }
      } else if (c.type === 'priceMa') {
        const k = num(c.n, 20), key = (c.ma || 'sma') + k;
        if (!seen.has(key)) { seen.add(key); lines.push({ name: (c.ma === 'ema' ? 'EMA' : 'MA') + k, arr: maOf(c.ma, data.c, k), color: palette[pi++ % palette.length] }); }
      } else if (c.type === 'bb') {
        const key = `bb${c.n}_${c.k}`; if (seen.has(key)) continue; seen.add(key);
        const b = bollinger(data.c, num(c.n, 20), num(c.k, 2));
        lines.push({ name: 'BB상단', arr: b.up, color: '#64748b', dash: [4, 3] }, { name: '', arr: b.mid, color: '#94a3b8', dash: [2, 3] }, { name: 'BB하단', arr: b.lo, color: '#64748b', dash: [4, 3] });
      }
    }
    return lines;
  }

  // 날짜의 종가(그 날이 휴장이면 직전 거래일, 7일 넘게 비면 null)
  function closeOn(data, date, maxGapDays) {
    let lo = 0, hi = data.d.length - 1, idx = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (data.d[mid] <= date) { idx = mid; lo = mid + 1; } else hi = mid - 1; }
    if (idx < 0) return null;
    if (SM.daysBetween(data.d[idx], date) > (maxGapDays == null ? 7 : maxGapDays)) return null;
    return { price: data.c[idx], date: data.d[idx], exact: data.d[idx] === date, idx };
  }
  // 같은 투입금을 fromDate 다음 거래일 시가(없으면 종가)에 한 번에 사서 끝까지 보유했을 때
  function buyHoldFrom(data, fromDate, invest, settings, market, toDate) {
    const rates = SM.ratesOf(settings, market || 'KR');
    const i0 = data.d.findIndex((d) => d >= fromDate);
    if (i0 < 0 || !(invest > 0)) return null;
    let i1 = data.d.length - 1;
    if (toDate) { const k = data.d.findIndex((d) => d > toDate); if (k >= 0) i1 = k - 1; }
    if (i1 < i0) return null;
    const p0 = data.o[i0] || data.c[i0], last = data.c[i1];
    const sh = invest / (p0 * (1 + rates.buyFee / 100));
    const pnl = sh * (last * (1 - (rates.sellFee + rates.sellTax) / 100) - p0 * (1 + rates.buyFee / 100));
    return { pnl, ret: pnl / invest, startDate: data.d[i0], endDate: data.d[i1], p0, last };
  }

  function blankCfg() {
    return { market: 'KR', qty: 10, qtyMode: 'shares', growth: 1, maxInvest: 0, maxLots: 0, cooldown: 0, minGap: 0, fill: 'nextOpen', from: '', to: '', entries: { mode: 'AND', conds: [] }, rules: [], exits: { mode: 'OR', conds: [] } };
  }

  // 재생용: 기준 날짜(date)까지 일어난 일만 보이도록 사이클을 잘라 줍니다(그 뒤의 매수·매도는 숨김, 아직 안 끝난 사이클은 진행 중으로)
  function cyclesAsOf(cycles, date) {
    return (cycles || []).filter((c) => c.startDate <= date).map((c) => (c.endDate && !c.open && c.endDate <= date ? c : Object.assign({}, c, { buys: (c.buys || []).filter((b) => b.date <= date), open: true, endDate: date, ret: null, sellPrice: null })));
  }
  // 재생용: 기준 날짜 시점의 보유 상태(보유 수량·평단·투입금·평가손익·실현손익·오늘 일어난 매수/매도)
  function replayState(r, data, date) {
    let t = -1; for (let i = 0; i < data.d.length && data.d[i] <= date; i++) t = i;
    if (t < 0) return null;
    const lots = r.buys.map((b, k) => ({ no: k + 1, date: data.d[b.i], price: b.price, qty: b.qty, cyc: b.cyc, seq: b.seq })).filter((l) => l.date <= date);
    const done = new Set(r.trades.filter((x) => x.sellDate <= date).map((x) => x.no)), open = lots.filter((l) => !done.has(l.no));
    const qty = open.reduce((a, l) => a + l.qty, 0), cost = open.reduce((a, l) => a + l.qty * l.price, 0), close = data.c[t], avg = qty ? cost / qty : null;
    const realized = r.trades.filter((x) => x.sellDate <= date).reduce((a, x) => a + x.pnl, 0), unrealized = qty ? (close - avg) * qty : 0;
    const today = [].concat(lots.filter((l) => l.date === data.d[t]).map((l) => ({ t: 'buy', label: SM.cycleLabel ? SM.cycleLabel(l.cyc, l.seq) : `${l.cyc}-${l.seq}`, price: l.price, qty: l.qty })), r.trades.filter((x) => x.sellDate === data.d[t]).map((x) => ({ t: 'sell', no: x.no, price: x.sellPrice, qty: x.qty, pnl: x.pnl })));
    return { date: data.d[t], idx: t, close, qty, cost, avg, buyCount: open.length, cyc: open.length ? open[open.length - 1].cyc : null, unrealized, realized, total: realized + unrealized, today, cyclesDone: (r.cycles || []).filter((c) => c.endDate <= date).length };
  }
  Object.assign(SM, { cyclesAsOf, replayState });
  // 신호 진단: 매수(또는 매도) 조건식이 참인 날과 조건별 참인 날 수. ‘하락 시 추가 매수’처럼 보유 상태에 따라 달라지는 조건은 일수에서 제외(무시)
  function signalStats(data, side, opt) {
    opt = opt || {}; const n = data.c.length, ex = exprOf(side);
    const leaves = exprLeaves(ex).filter((c) => COND_DEFS[c.type] && (opt.use === 'exit' ? COND_DEFS[c.type].use !== 'entry' : COND_DEFS[c.type].use !== 'exit'));
    const errors = [];
    for (const c of leaves) if (isFlowType(c)) for (const w of flowWho(c)) if (!data[w]) errors.push('수급 데이터가 없습니다.');
    if (!data.hasVol && leaves.some((c) => ['vol', 'volRatio', 'volPrev', 'volChange', 'volMa', 'dropVol'].includes(c.type))) errors.push('거래량 데이터가 없습니다.');
    if (errors.length) return { error: [...new Set(errors)].join(' ') };
    if (!leaves.length) return { empty: true, days: 0, signalDays: 0, leaves: [], groups: [] };
    const ctx = {};
    const stat = leaves.filter((c) => !isDyn(c)), statSet = new Set(stat), arr = new Map(stat.map((c) => [c, condArr(data, c, ctx)]));
    const from = opt.from || data.d[0], to = opt.to || data.d[n - 1], idx = []; for (let i = 0; i < n; i++) if (data.d[i] >= from && data.d[i] <= to) idx.push(i);
    const count = (node) => { let k = 0, first = null; for (const i of idx) { const v = evalExpr(node, (c) => arr.get(c)[i], statSet); if (v) { k++; if (first == null) first = data.d[i]; } } return { k, first }; };
    const total = count(ex), perLeaf = leaves.map((c) => (isDyn(c) ? { leaf: c, dyn: true } : { leaf: c, days: idx.filter((i) => arr.get(c)[i]).length }));
    // 같은 날 한 번도 겹치지 않는 AND 묶음(각 조건은 따로는 참인 날이 있는데 함께는 0일)
    const groups = []; (function walk(node, path) { if (isLeaf(node)) return; const kids = node.items || []; kids.forEach((it, k) => walk(it, path.concat(k))); if (node.op !== 'OR' && kids.length >= 2) { const sub = exprLeaves(node).filter((c) => statSet.has(c)); if (sub.length >= 2 && count(node).k === 0 && sub.every((c) => idx.some((i) => arr.get(c)[i]))) groups.push(path.join('.')); } })(ex, []);
    return { days: idx.length, signalDays: total.k, first: total.first, leaves: perLeaf, groups, hasDyn: leaves.some(isDyn) };
  }

  /* ---------- 예시 전략: 탐색·시험해 본 전략을 문장 그대로 보관(시뮬레이션의 ‘예시’ 탭에서 불러와 수정) ---------- */
  const mkLeaf = (type, o) => { const c = { type }; COND_DEFS[type].params.forEach((q) => { c[q.k] = q.def; }); return Object.assign(c, o || {}); };
  function exampleCfg(spec) {
    const c = blankCfg(); Object.assign(c, { qtyMode: 'amount', qty: 200000, growth: 1, maxLots: 4, maxInvest: 2000000, cooldown: 0, minGap: 3, fill: 'nextOpen' }, spec.set || {}); // 수량은 금액(원) 단위: 주가가 다른 종목에서도 투입이 균일
    const side = (op, list) => { const items = list.map((x) => mkLeaf(x[0], x[1])); return { mode: op, conds: items.slice(), expr: { op, items } }; };
    c.entries = side(spec.eop || 'AND', spec.entries || []); c.exits = side('OR', spec.exits);
    if (spec.orGroups) { const items = spec.orGroups.map((g) => ({ op: 'AND', items: g.map((x) => mkLeaf(x[0], x[1])) })); c.entries = { mode: 'OR', conds: exprLeaves({ items }), expr: { op: 'OR', items } }; } // 조건 묶음 여러 개를 OR로(어느 한 묶음이라도 참이면 매수)
    c.rules = (spec.rules || []).map((r) => Object.assign({ qty: r.qty, growth: r.growth != null ? r.growth : 1, maxLots: r.maxLots != null ? r.maxLots : c.maxLots, minGap: r.minGap != null ? r.minGap : c.minGap }, side('AND', r.conds))); // 규칙마다 배수·최대 횟수·간격(지정 없으면 기본 규칙과 같게)
    return c;
  }
  /* 한국전력(2016-11~2026-11) 5,184개 조합 탐색(앞 2016~2022 / 뒤 2023~2026 분할) 뒤, 두 구간 모두 이익이고 값을 조금 바꿔도 크게 무너지지 않는 것 중심으로 고른 5개 + 볼린저 하단의 ‘합친 고정’ 버전.
     수량은 금액 단위(기본 20만 원, 깊은 하락 규칙 60만 원, 최대 투입금 200만 원). 앞 구간 순위와 뒤 구간 순위의 상관은 −0.38이라 과거 1등이 앞으로도 1등일 근거는 없음 */
  const UPC = ['candle', { dir: 'up', pct: 1, within: 3 }], VUP = ['volPrev', { x: 1 }];
  const gapB = (n, pct) => ['maGap', { ma: 'sma', n, dir: 'below', pct }];
  const BBL = ['bb', { n: 20, k: 2, band: 'lower', basis: 'close' }];
  const UPC05 = ['candle', { dir: 'up', pct: 0.5, within: 3 }], BBL15 = ['bb', { n: 20, k: 1.5, band: 'lower', basis: 'close' }], R60 = ['priceMa', { n: 60, dir: 'above' }];
  const SWX = (sl, tp) => [['avgPct', { dir: 'down', pct: sl }], ['avgPct', { dir: 'up', pct: tp }], ['holdDays', { n: 5 }]];
  const OPT = '자동 수집 전 종목에서 앞 70% 구간으로 값을 고른 뒤 뒤 30% 구간으로 확인한 최적화 결과(뒤 구간 결과도 보고 고른 것이라 완전한 검증은 아님).';
  const EXAMPLES = [
    { id: 'k-bb', when: '횡보·완만한 하락장에서 짧은 반등을 노릴 때', name: '볼린저 하단 + 양봉 → 20일선 +8%', note: '종가가 볼린저 하단(1.5배) 아래 + 3일 안 0.5% 이상 양봉이면 20만 원, 60일선보다 25% 이상 아래면 60만 원. 20일선보다 8% 위로 올라오면 매도, 최대 투입금 200만 원. ' + OPT + ' 이전(볼린저 2배·+6%)보다 앞·뒤 구간 모두 수익이 높았음. 손실폭은 커진 편',
      spec: { entries: [BBL15, UPC05], rules: [{ qty: 600000, conds: [gapB(60, 25), UPC05] }], exits: [['maGap', { ma: 'sma', n: 20, dir: 'above', pct: 8 }]] } },
    { id: 'k-bb-merge', when: '위와 같은 장세에서 투입금을 일정하게 유지하고 싶을 때', name: '볼린저 하단 + 양봉 (합친 고정) → 20일선 +8%', note: '위 전략의 두 조건(볼린저 하단+양봉 / 60일선 −25%+양봉) 중 하나라도 맞으면 항상 20만 원. 수량을 키우지 않아 손익은 작고 손실폭도 작음. 최대 투입금 200만 원',
      spec: { orGroups: [[BBL15, UPC05], [gapB(60, 25), UPC05]], exits: [['maGap', { ma: 'sma', n: 20, dir: 'above', pct: 8 }]] } },
    { id: 'k-dip5', when: '급락 직후 양봉으로 반등 신호가 나온 우량주(손절 없음)', name: '5일 급락 + 양봉 → 평단 +10%', note: '5일간 6% 이상 빠지고 3일 안에 1% 이상 양봉이 나오면 20만 원, RSI 20 이하로 더 깊으면 40만 원. 평단 +10%에 전량 매도(이전 +5%에서 상향). ' + OPT + ' 손절이 없어 계속 빠지는 종목에는 약함',
      spec: { entries: [['retN', { n: 5, op: 'lte', v: -6 }], UPC], rules: [{ qty: 400000, conds: [['rsi', { n: 14, op: 'lte', v: 20 }], UPC] }], exits: [['avgPct', { dir: 'up', pct: 10 }]] } },
    { id: 'k-rsi', when: '과매도 반등을 노리되 거래량 실린 급락은 손절로 끊고 싶을 때', name: 'RSI 과매도 + 양봉 → +5% · 거래량 손절', note: 'RSI 33 이하 + 3일 안 양봉이면 20만 원, 5일 −12% 급락이면 60만 원(이전 RSI 30, 5일 −10%에서 조정). 평단 +5% 매도, 당일 3% 하락 + 거래량 2배면 손절. ' + OPT + ' 앞·뒤 구간 모두 이전 값보다 수익이 높았음',
      spec: { entries: [['rsi', { n: 14, op: 'lte', v: 33 }], UPC], rules: [{ qty: 600000, conds: [['retN', { n: 5, op: 'lte', v: -12 }], UPC] }], exits: [['avgPct', { dir: 'up', pct: 5 }], ['dropVol', { pct: 3, n: 20, x: 2 }]] } },
    { id: 'rsi2-a', when: '상승 추세(120일선 위) 종목의 아주 짧은 과매도 되돌림', name: '반등 · RSI(2) 15 이하 + 120일선 위 → 평단 +4% (래리 코너스)', note: '래리 코너스식 RSI(2) 되돌림: 종가가 120일선 위이고 2일 RSI가 15 이하이면 20만 원(한 번에 1회), 평단 +4%에 전량 매도. 새로 찾은 전략으로 탐색한 120개 조합 중 뒤 구간에서 이익인 조합이 98%. 거래가 연 수회로 적어 비용 부담이 작음. ' + OPT,
      spec: { set: { maxLots: 1, minGap: 0 }, entries: [['priceMa', { n: 120, dir: 'above' }], ['rsi', { n: 2, op: 'lte', v: 15 }]], exits: [['avgPct', { dir: 'up', pct: 4 }]] } },
    { id: 'rsi2-b', when: '추세와 상관없이 아주 짧은 과매도 반등을 노릴 때(수익 높고 손실 위험도 큼)', name: '반등 · RSI(2) 10 이하 → 평단 +4% (래리 코너스, 추세 필터 없음)', note: 'RSI(2)가 10 이하이면 20만 원(한 번에 1회), 평단 +4%에 전량 매도. 추세 필터가 없어 앞 구간 수익이 가장 높았지만 하락 추세에서도 사기 때문에 손실 종목이 생길 수 있음. 손절 없음. ' + OPT,
      spec: { set: { maxLots: 1, minGap: 0 }, entries: [['rsi', { n: 2, op: 'lte', v: 10 }]], exits: [['avgPct', { dir: 'up', pct: 4 }]] } },
    { id: 'down-streak', when: '며칠 연속 내린 뒤의 기술적 반등(추세 필터 없음)', name: '반등 · 3일 연속 하락 → 평단 +8% · 20일 보유 제한', note: '3일 연속 하락하면 20만 원씩(최대 3회), 평단 +8% 또는 20일 보유하면 매도. 이전에는 120일선 하락 중일 때만 4일 연속 하락에 샀는데, 탐색 결과 추세 필터를 빼고 3일 연속으로 하는 편이 앞·뒤 구간 모두 수익이 두 배 이상 높아 바꿈. ' + OPT,
      spec: { set: { maxLots: 3 }, entries: [['streakDays', { n: 3, dir: 'down' }]], exits: [['avgPct', { dir: 'up', pct: 8 }], ['holdDays', { n: 20 }]] } },
    { id: 'll-oops', when: '갭하락 뒤 전일 저가를 되찾는 반전을 노릴 때(근거 약함, 참고용)', name: '반등 · Oops 패턴 → 평단 +3% 또는 3일 보유 (래리 윌리엄스)', note: '래리 윌리엄스의 Oops 패턴: 전일 저가보다 낮게 시작했다가 전일 저가를 되찾으면 그 가격에 20만 원 매수, 평단 +3% 또는 3일 보유 후 매도. ※ 근거가 약함: 한국전력·대한항공은 큰 손실이고 거래 횟수가 많아 비용 영향이 큼. 다음 날 시가 청산·당일 종가 청산은 모두 손실이었음. 돌파 가격 체결은 낙관적 가정',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['oops', {}]], exits: [['avgPct', { dir: 'up', pct: 3 }], ['holdDays', { n: 3 }]] } },
    { id: 'sw-pull', when: '오르는 종목이 4일 연속 밀렸을 때 1주 안에 반등을 노릴 때', name: '스윙 1주 · 상승 추세 4일 연속 하락 → 손절 −5% · 목표 +12% · 5거래일', note: '스윙(1주 보유) 기본틀: 손절 −5%, 5거래일이 지나면 정리(다음 날 시가). 종가가 60일선 위이고 60일선이 오르는 중에 4일 연속 하락하면 20만 원 매수(한 번에 1회). 목표를 +6%에서 +12%로 올려 앞·뒤 구간 모두 수익이 소폭 높아짐. 거래가 연 1~2회로 적고 신호가 드묾. ' + OPT,
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [R60, ['maSlope', { n: 60, k: 5, dir: 'up' }], ['streakDays', { n: 4, dir: 'down' }]], exits: SWX(5, 12) } },
    { id: 'sw-rsi', when: 'RSI가 35 이하로 내려간 종목의 1주 안 짧은 반등', name: '스윙 1주 · RSI 35 이하 → 손절 −7% · 목표 +5% · 5거래일', note: '스윙(1주 보유): RSI(14)가 35 이하이면 20만 원 매수, 손절 −7%, 목표 +5%, 5거래일 뒤 정리. 이전(RSI 30·−5%·+6%)보다 앞 구간 +22%→+31%, 뒤 구간 +8%→+19%로 높아짐. 추세 필터가 없어 하락 추세에서도 사며 거래가 늘어남. ' + OPT,
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['rsi', { n: 14, op: 'lte', v: 35 }]], exits: SWX(7, 5) } },
    { id: 'sw-stoch', when: '상승 추세 종목의 짧은 과매도(눌림)를 1주 단위로 노릴 때', name: '스윙 1주 · 상승 추세 스토캐스틱 20 이하 → 손절 −10% · 목표 +12% · 5거래일', note: '스윙(1주 보유): 종가가 60일선 위·60일선 상승 중일 때 스토캐스틱 20 이하이면 20만 원 매수, 손절 −10%, 목표 +12%, 5거래일 뒤 정리(이전 −5%/+6%에서 넓힘). 손절이 넓어 한 번 손실이 커질 수 있음. ' + OPT,
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [R60, ['maSlope', { n: 60, k: 5, dir: 'up' }], ['stoch', { op: 'lte', v: 20 }]], exits: SWX(10, 12) } },
    { id: 'sw-low10', when: '10일 신저가까지 밀린 종목의 1주 안 되돌림을 노릴 때', name: '스윙 1주 · 10일 신저가 → 손절 −8% · 목표 +6% · 5거래일', note: '스윙(1주 보유): 종가가 10일 신저가를 갱신하면 20만 원 매수, 손절 −8%, 목표 +6%, 5거래일 뒤 정리. 새로 찾은 전략으로 앞 구간 5/6종목, 뒤 구간 5/6종목 이익. 거래가 연 8회 안팎이라 비용 영향이 있음. ' + OPT,
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['breakout', { n: 10, dir: 'low' }]], exits: SWX(8, 6) } },
    { id: 'minervini', when: '이미 강하다고 판단한 상승 종목에서 신고가 돌파를 노릴 때', name: '상승장 · 추세 템플릿 + 120일 신고가 돌파 (마크 미너비니)', note: '마크 미너비니(SEPA) 추세 템플릿을 앱 조건으로 옮긴 것: 종가가 200일선·50일선 위, 50>150>200일선 정배열, 200일선 22일간 상승, 52주 저점 +30% 이상, 52주 고점의 25% 이내에서 120일 신고가를 거래량 50일 평균의 1.6배로 돌파하면 50만 원씩(최대 3회, 한도 200만 원). 손절은 평단 −8%, 종가가 50일선 아래로 내려가거나 고점 대비 15% 하락(트레일링)하면 매도. 이전(60일 신고가·거래량 1.4배·50일선 이탈만)보다 앞·뒤 구간 모두 수익이 높고 거래가 적음. 원래 전략의 상대강도(RS) 순위·VCP 패턴·실적 필터는 없음. ' + OPT,
      spec: { set: { qty: 500000, maxLots: 3 }, entries: [['priceMa', { n: 200, dir: 'above' }], ['maAlign', { s: 50, m: 150, l: 200, dir: 'up' }], ['priceMa', { n: 50, dir: 'above' }], ['maSlope', { n: 200, k: 22, dir: 'up' }], ['fromLow', { n: 250, pct: 30 }], ['nearHigh', { n: 250, pct: 25 }], ['breakout', { n: 120, dir: 'high' }], ['volMa', { n: 50, dir: 'above', x: 1.6 }]], exits: [['avgPct', { dir: 'down', pct: 8 }], ['priceMa', { n: 50, dir: 'below' }], ['trail', { pct: 15 }]] } },
    { id: 'll-vb', when: '변동성이 큰 종목을 하루~이틀 단기로 노릴 때(비용·체결 가정에 민감)', name: '돌파 · 변동성 돌파 K 0.9 (래리 윌리엄스)', note: '래리 윌리엄스의 변동성 돌파: 당일 가격이 시가 + 전일 변동폭(고가−저가) × 0.9에 닿으면 그 가격에 20만 원 매수하고 다음 날 시가에 청산(돌파 조건 외 조건은 없음). 한 번에 1회. K를 0.7에서 0.9로 올리고 20일선 필터를 뺐더니 앞 구간 +45%→+73%, 뒤 구간 +9.5%→+18.8%로 높아짐. ※ 돌파 가격에 슬리피지 없이 체결된다는 낙관적 가정이고 수수료·세금은 반영됨. 거래가 많아 비용에 매우 민감하며 실제로는 장중 자동 매매가 필요',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['volBreak', { k: 0.9 }]], exits: [['nextDay', { at: 'open' }]] } },
    { id: 'up-stoch', when: '60일선 위 종목이 잠깐 과매도일 때', name: '상승장 · 눌림목(스토캐스틱 20 이하) → RSI 70 매도', note: '종가가 60일선 위일 때 스토캐스틱 20 이하로 내려오면 20만 원씩(최대 3회), RSI 70 이상이면 전량 매도. 60일선이 오르는 중이어야 한다는 조건을 빼고 최대 횟수를 4→3으로 줄였더니 앞 구간 +39.5%→+45.3%, 뒤 구간 +38.4%→+40.6%로 높아지고 손실폭은 줄었음. 강한 상승장에서는 그냥 보유하는 것보다 수익이 훨씬 적음. ' + OPT,
      spec: { set: { maxLots: 3 }, entries: [R60, ['stoch', { op: 'lte', v: 20 }]], exits: [['rsi', { n: 14, op: 'gte', v: 70 }]] } },
    { id: 'up-gc', when: '60일선 위 종목에서 단기 반등이 막 시작될 때', name: '상승장 · 골든크로스(5/20일선) → RSI 80 매도', note: '종가가 60일선 위일 때 5일선이 20일선을 위로 뚫으면 20만 원씩(최대 3회), RSI 80 이상이면 전량 매도. 매도 RSI를 70에서 80으로 올리고 60일선 상승 조건을 뺐더니 앞 구간 +21.9%→+46.6%, 뒤 구간 +23.5%→+47.7%로 두 배가량 높아짐. RSI 80이 드물게 나와 오래 보유하므로 중간 하락을 견뎌야 함. ' + OPT,
      spec: { set: { maxLots: 3 }, entries: [R60, ['maCross', { s: 5, l: 20, dir: 'up' }]], exits: [['rsi', { n: 14, op: 'gte', v: 80 }]] } },
    { id: 'down-stoch', when: '역배열(20일선 < 60일선 < 120일선)로 빠지는 종목의 짧은 반등', name: '하락장 · 역배열 과매도(스토캐스틱 10 이하 + 양봉) → 평단 +6%', note: '이동평균이 역배열일 때 스토캐스틱 10 이하 + 3일 안 양봉이면 20만 원씩(최대 3회), 평단 +6%에 전량 매도(이전 +5%·최대 4회에서 조정). 손절을 넣으면 오히려 나빠짐. 하락장 전략은 앞 구간 상위 조합이 뒤 구간에서 약해지는 경우가 많아 보수적으로 조정함. ' + OPT,
      spec: { set: { maxLots: 3 }, entries: [['maAlign', { s: 20, m: 60, l: 120, dir: 'down' }], ['stoch', { op: 'lte', v: 10 }], UPC], exits: [['avgPct', { dir: 'up', pct: 6 }]] } },
    { id: 'k-ma20', when: '20일선 아래로 크게 벌어진 단기 낙폭을 자주 노릴 때(효율 낮음)', name: '20일선 −8% + 거래량 → 20일선 +6%', note: '20일선보다 8% 이상 아래 + 거래량 전일보다 증가면 20만 원, 60일선보다 20% 아래면 60만 원. 20일선 +6% 위에서 매도. 재검토 결과 앞 구간 상위 조합이 뒤 구간에서 오히려 약해(순위 상관 −0.24) 값을 바꾸지 않음. 뒤 구간 수익은 작고 손실폭이 커서 효율이 낮은 편',
      spec: { entries: [gapB(20, 8), VUP], rules: [{ qty: 600000, conds: [gapB(60, 20), VUP] }], exits: [['maGap', { ma: 'sma', n: 20, dir: 'above', pct: 6 }]] } },
    { id: 'k-ma60', when: '크게 빠진 종목을 2단계로 나눠 살 때(결과 불안정)', name: '60일선 이격 2단계 → 평단 +4% · 손절 −15%', note: '60일선보다 10% 아래면 20만 원, 20% 아래면 60만 원. 평단 +4% 매도, 손절 평단 −15%. 이전 설정(−15%·+5%·손절 없음)은 뒤 구간이 −5.9%로 손실이었고, 손절을 넣고 기준을 조정해 뒤 구간 +6.6%로 개선됨. 그래도 뒤 구간 수익은 작고 손실폭이 큼. ' + OPT,
      spec: { entries: [gapB(60, 10)], rules: [{ qty: 600000, conds: [gapB(60, 20)] }], exits: [['avgPct', { dir: 'up', pct: 4 }], ['avgPct', { dir: 'down', pct: 15 }]] } },
    { id: 'mg-hi', when: '크게 빠져도 결국 회복하는 대형주를 5%씩 나눠 살 때(손실 위험 큼)', name: '물타기 · 5% 하락마다 2배 → 평단 +8% (손절 없음)', note: '직전 매수가보다 5% 하락할 때마다 20만 → 40만 → 80만 원(최대 3회, 한도 200만 원), 평단 +8%에 전량 매도. 손절과 추세 필터가 없음. 탐색한 360개 조합 중 앞 구간 +52.9%·뒤 구간 +51.2%로 가장 높았고 뒤 구간 6/6종목이 이익. 단 최대 손실폭이 손익의 70~90%에 달하고, 6종목이 모두 큰 종목이라 “결국 회복했다”는 생존 편향이 크게 작용했을 수 있음. 상장폐지·장기 하락 종목에는 위험. ' + OPT,
      spec: { set: { growth: 2, maxLots: 3, minGap: 0 }, entries: [['dropLast', { pct: 5, basis: 'last', first: 'yes' }]], exits: [['avgPct', { dir: 'up', pct: 8 }]] } },
  ].map((e) => Object.assign(e, { mk: () => exampleCfg(e.spec) }));
  // 측정값(최대 투입금 대비 수익률, 자동 수집 전 종목, 괄호는 매수 횟수): 한국전력 앞(2016~2022)·뒤(2023~2026) 구간과 4개 종목 전체 기간. 과거 시험값이며 미래를 보장하지 않음
  const EX_RES = {
    'k-bb': '6종목 앞 70% +26.6% (이익 5/6종목) · 뒤 30% +16.2% (이익 5/6종목) | 전체 기간 대한항공 +46.1% (62회) · 산일전기 +0.3% (20회) · 한국전력 +6.4% (50회) · 삼성전자 +42.7% (42회) · 셀트리온 +109.6% (49회) · 에코프로비엠 +68.9% (65회) | 6종목 손익 합 336만 · 최대 손실폭 합 -260만',
    'k-bb-merge': '6종목 앞 70% +24.6% (이익 5/6종목) · 뒤 30% +25.0% (이익 5/6종목) | 전체 기간 대한항공 +89.8% (60회) · 산일전기 −4.2% (17회) · 한국전력 −16.5% (48회) · 삼성전자 +47.2% (41회) · 셀트리온 +109.6% (49회) · 에코프로비엠 +73.7% (56회) | 6종목 손익 합 225만 · 최대 손실폭 합 -178만',
    'k-dip5': '6종목 앞 70% +41.2% (이익 6/6종목) · 뒤 30% +21.5% (이익 5/6종목) | 전체 기간 대한항공 +69.6% (34회) · 산일전기 +18.3% (23회) · 한국전력 +29.1% (22회) · 삼성전자 +62.8% (23회) · 셀트리온 +94.8% (28회) · 에코프로비엠 +97.9% (46회) | 6종목 손익 합 305만 · 최대 손실폭 합 -168만',
    'k-rsi': '6종목 앞 70% +39.3% (이익 6/6종목) · 뒤 30% +17.0% (이익 6/6종목) | 전체 기간 대한항공 +52.8% (37회) · 산일전기 +16.2% (21회) · 한국전력 +26.4% (35회) · 삼성전자 +45.1% (27회) · 셀트리온 +75.2% (30회) · 에코프로비엠 +84.6% (55회) | 6종목 손익 합 401만 · 최대 손실폭 합 -172만',
    'rsi2-a': '6종목 앞 70% +36.7% (이익 4/4종목) · 뒤 30% +31.0% (이익 5/6종목) | 전체 기간 대한항공 −19.7% (1회) · 산일전기 +80.5% (16회) · 한국전력 −25.0% (4회) · 삼성전자 +81.5% (17회) · 셀트리온 +93.9% (13회) · 에코프로비엠 +149.9% (30회) | 6종목 손익 합 72만 · 최대 손실폭 합 -56만',
    'rsi2-b': '6종목 앞 70% +60.7% (이익 5/6종목) · 뒤 30% +31.2% (이익 4/6종목) | 전체 기간 대한항공 +24.7% (9회) · 산일전기 +79.2% (21회) · 한국전력 −18.5% (4회) · 삼성전자 +125.4% (28회) · 셀트리온 +190.0% (32회) · 에코프로비엠 +116.1% (28회) | 6종목 손익 합 103만 · 최대 손실폭 합 -60만',
    'down-streak': '6종목 앞 70% +27.7% (이익 5/6종목) · 뒤 30% +28.4% (이익 5/6종목) | 전체 기간 대한항공 +68.7% (140회) · 산일전기 +52.4% (32회) · 한국전력 +33.9% (152회) · 삼성전자 +65.3% (128회) · 셀트리온 +78.7% (110회) · 에코프로비엠 +19.8% (90회) | 6종목 손익 합 185만 · 최대 손실폭 합 -143만',
    'll-oops': '6종목 앞 70% −3.2% (이익 4/6종목) · 뒤 30% +11.8% (이익 5/6종목) | 전체 기간 대한항공 −52.4% (178회) · 산일전기 +27.1% (35회) · 한국전력 −37.7% (143회) · 삼성전자 +8.2% (219회) · 셀트리온 +13.5% (107회) · 에코프로비엠 +86.8% (134회) | 6종목 손익 합 15만 · 최대 손실폭 합 -73만',
    'sw-pull': '6종목 앞 70% +18.6% (이익 5/6종목) · 뒤 30% +13.8% (이익 4/5종목) | 전체 기간 대한항공 +14.7% (11회) · 산일전기 +17.7% (6회) · 한국전력 +39.0% (16회) · 삼성전자 +42.4% (19회) · 셀트리온 +16.2% (15회) · 에코프로비엠 +44.3% (9회) | 6종목 손익 합 34만 · 최대 손실폭 합 -14만',
    'sw-rsi': '6종목 앞 70% +31.4% (이익 5/6종목) · 뒤 30% +19.2% (이익 5/6종목) | 전체 기간 대한항공 +32.0% (71회) · 산일전기 +34.4% (18회) · 한국전력 +48.4% (82회) · 삼성전자 +44.6% (52회) · 셀트리온 +54.8% (44회) · 에코프로비엠 +87.1% (46회) | 6종목 손익 합 60만 · 최대 손실폭 합 -30만',
    'sw-stoch': '6종목 앞 70% +25.7% (이익 5/6종목) · 뒤 30% +9.3% (이익 4/5종목) | 전체 기간 대한항공 +42.1% (32회) · 산일전기 +49.0% (9회) · 한국전력 +14.7% (40회) · 삼성전자 +43.4% (42회) · 셀트리온 +12.3% (22회) · 에코프로비엠 +43.6% (23회) | 6종목 손익 합 41만 · 최대 손실폭 합 -23만',
    'sw-low10': '6종목 앞 70% +38.0% (이익 5/6종목) · 뒤 30% +20.7% (이익 5/6종목) | 전체 기간 대한항공 +70.3% (118회) · 산일전기 +15.1% (22회) · 한국전력 −4.4% (118회) · 삼성전자 +67.1% (98회) · 셀트리온 +65.1% (78회) · 에코프로비엠 +137.1% (77회) | 6종목 손익 합 70만 · 최대 손실폭 합 -44만',
    'minervini': '6종목 앞 70% +33.0% (이익 3/4종목) · 뒤 30% +34.9% (이익 3/6종목) | 전체 기간 대한항공 −58.5% (6회) · 산일전기 +11.8% (4회) · 한국전력 +34.8% (7회) · 삼성전자 +113.2% (14회) · 셀트리온 +5.6% (7회) · 에코프로비엠 +108.9% (13회) | 6종목 손익 합 357만 · 최대 손실폭 합 -223만',
    'll-vb': '6종목 앞 70% +73.4% (이익 6/6종목) · 뒤 30% +18.8% (이익 5/6종목) | 전체 기간 대한항공 +76.2% (462회) · 산일전기 +73.7% (97회) · 한국전력 +26.8% (491회) · 삼성전자 +50.3% (449회) · 셀트리온 +132.4% (294회) · 에코프로비엠 +190.4% (321회) | 6종목 손익 합 110만 · 최대 손실폭 합 -27만',
    'up-stoch': '6종목 앞 70% +45.3% (이익 5/6종목) · 뒤 30% +40.6% (이익 5/5종목) | 전체 기간 대한항공 +73.0% (39회) · 산일전기 +82.3% (10회) · 한국전력 +82.6% (40회) · 삼성전자 +113.8% (42회) · 셀트리온 +80.9% (26회) · 에코프로비엠 +65.2% (28회) | 6종목 손익 합 284만 · 최대 손실폭 합 -114만',
    'up-gc': '6종목 앞 70% +46.6% (이익 4/6종목) · 뒤 30% +47.7% (이익 6/6종목) | 전체 기간 대한항공 +2.2% (10회) · 산일전기 +222.3% (6회) · 한국전력 +42.8% (13회) · 삼성전자 +116.8% (11회) · 셀트리온 +121.9% (17회) · 에코프로비엠 +66.0% (14회) | 6종목 손익 합 322만 · 최대 손실폭 합 -190만',
    'down-stoch': '6종목 앞 70% +26.9% (이익 5/5종목) · 뒤 30% +18.1% (이익 5/5종목) | 전체 기간 대한항공 +30.3% (14회) · 산일전기 +8.8% (3회) · 한국전력 +51.2% (21회) · 삼성전자 +30.9% (13회) · 셀트리온 +38.5% (11회) · 에코프로비엠 +43.9% (18회) | 6종목 손익 합 104만 · 최대 손실폭 합 -52만',
    'k-ma20': '6종목 앞 70% +33.3% (이익 6/6종목) · 뒤 30% +4.1% (이익 4/6종목) | 전체 기간 대한항공 +20.0% (29회) · 산일전기 +3.1% (24회) · 한국전력 +29.0% (32회) · 삼성전자 +16.1% (23회) · 셀트리온 +59.2% (36회) · 에코프로비엠 +78.1% (73회) | 6종목 손익 합 388만 · 최대 손실폭 합 -280만',
    'k-ma60': '6종목 앞 70% +30.9% (이익 6/6종목) · 뒤 30% +6.6% (이익 5/6종목) | 전체 기간 대한항공 +17.0% (61회) · 산일전기 +13.4% (36회) · 한국전력 +23.2% (72회) · 삼성전자 +8.4% (35회) · 셀트리온 +37.7% (52회) · 에코프로비엠 +96.0% (134회) | 6종목 손익 합 373만 · 최대 손실폭 합 -197만',
    'mg-hi': '6종목 앞 70% +52.9% (이익 5/6종목) · 뒤 30% +51.2% (이익 6/6종목) | 전체 기간 대한항공 +28.1% (18회) · 산일전기 +100.6% (64회) · 한국전력 −0.6% (17회) · 삼성전자 +87.8% (43회) · 셀트리온 +165.6% (54회) · 에코프로비엠 +152.4% (74회) | 6종목 손익 합 719만 · 최대 손실폭 합 -410만' };
  EXAMPLES.forEach((e) => { e.res = EX_RES[e.id] || ''; });
  Object.assign(SM, { EXAMPLES });

  /* ---------- 액면분할·병합 보정(수정주가) ----------
     한국 주식은 하루 가격제한폭이 ±30%라서, 전일 대비 가격이 그 범위를 크게 벗어나면 정상 등락이 아니라 액면분할(병합)입니다.
     분할 비율(2·3·4·5·10·20·25·50·100배, 병합은 그 역수) 중 가장 가까운 것을 골라 그 전의 가격·거래량·수급(주 단위)을 현재 기준으로 맞춥니다. */
  const SPLIT_KS = [2, 3, 4, 5, 6, 8, 10, 20, 25, 50, 100];
  function detectSplits(data) {
    const ev = [], n = (data && data.d ? data.d.length : 0);
    for (let i = 1; i < n; i++) {
      const p = data.c[i - 1], c = data.c[i]; if (!(p > 0 && c > 0)) continue;
      const r = c / p; if (r > 0.7 && r < 1.43) continue; // 제한폭(±30%) 안의 움직임은 정상
      let best = null;
      for (const k of SPLIT_KS) for (const f of [k, 1 / k]) { const dev = Math.abs(Math.log(r * f)); if (dev < 0.3 && (!best || dev < best.dev)) best = { f, dev }; }
      if (!best) continue;
      const v0 = data.v && data.v[i - 1], v1 = data.v && data.v[i];
      if (v0 > 0 && v1 > 0) { const vr = v1 / v0; if (best.f > 1 ? vr < best.f * 0.3 : vr > best.f * 3) continue; } // 분할이면 거래량이 늘고 병합이면 줄어야 함
      ev.push({ i, date: data.d[i], factor: best.f });
    }
    return ev;
  }
  function adjustSplits(data) {
    if (!data || !data.d || data.splitAdjusted) return { data, events: (data && data.splits) || [] };
    const ev = detectSplits(data); if (!ev.length) return { data, events: [] };
    const n = data.d.length, m = new Array(n).fill(1);
    for (const e of ev) for (let i = 0; i < e.i; i++) m[i] *= e.factor; // 이 날짜 이전 값에 적용할 누적 비율
    const out = Object.assign({}, data), div = (a) => a.map((x, i) => (x == null ? x : x / m[i])), mul = (a) => a.map((x, i) => (x == null ? x : x * m[i]));
    for (const k of ['o', 'h', 'l', 'c']) out[k] = div(data[k]);
    if (data.v) out.v = mul(data.v);
    if (data.flowUnit !== 'krw') for (const k of ['frgn', 'inst', 'indiv']) if (data[k]) out[k] = mul(data[k]);
    out.splits = ev.map((e) => ({ date: e.date, factor: e.factor })); out.splitAdjusted = true;
    return { data: out, events: out.splits };
  }
  // 여러 종목 일괄 결과 요약: rows = [{ ret(최대 투입금 대비 수익률), total, ret1(앞 구간), ret2(뒤 구간), bh(단순 보유) ...}]
  function summarizeMulti(rows) {
    const ok = (rows || []).filter((r) => r && !r.error && r.ret != null), med = (a) => { const x = a.filter(Number.isFinite).sort((p, q) => p - q); if (!x.length) return null; const m = x.length >> 1; return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2; };
    const win = ok.filter((r) => r.total > 0), tested = ok.filter((r) => r.ret2 != null), late = tested.filter((r) => r.ret2 > 0);
    return { n: (rows || []).length, ran: ok.length, win: win.length, medRet: med(ok.map((r) => r.ret)), tested: tested.length, lateWin: late.length, beatBh: ok.filter((r) => r.bh != null && r.ret > r.bh).length, withBh: ok.filter((r) => r.bh != null).length };
  }
  Object.assign(SM, { summarizeMulti });
  Object.assign(SM, { detectSplits, adjustSplits, exprOf, exprLeaves, evalExpr, signalStats, applyWithin });
  Object.assign(SM, { dataInfo, detectFlowUnit, parseOHLCV, parseTable, guessFlowCols, mergeFlow, parseDate, splitTable, guessCols, kindOf, analyzeTable, buildDataset, mergeDatasets, sameStockScore, sma, ema, rsi, macd, bollinger, COND_DEFS, runBacktest, runSplitValidation, overlayLines, blankCfg, closeOn, buyHoldFrom, needsFlow });
  if (typeof module !== 'undefined' && module.exports) module.exports = SM;
})(typeof globalThis !== 'undefined' ? globalThis : this);
