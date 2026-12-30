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
    let bad = 0, halted = 0;
    for (const c of t.rows) {
      const d = parseDate(c[cols.date]);
      const close = toNum(c[cols.close]);
      if (!d || !isFinite(close)) { bad++; continue; }
      const o = cols.open >= 0 ? toNum(c[cols.open]) : close;
      const h = cols.high >= 0 ? toNum(c[cols.high]) : close;
      const l = cols.low >= 0 ? toNum(c[cols.low]) : close;
      const v = cols.volume >= 0 ? toVol(c[cols.volume]) : NaN;
      if (close > 0 && ((cols.open >= 0 && o <= 0) || (cols.high >= 0 && h <= 0) || (cols.low >= 0 && l <= 0))) { halted++; continue; } // 거래정지일(시가·고가·저가가 0, 종가만 전일 값): 거래가 없으므로 건너뜀(0 가격이 지표·수익률 계산을 망가뜨림)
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
    if (halted) warnings.push(`거래정지로 보이는 ${halted}일(시가·고가·저가가 0)은 건너뛰었습니다.`);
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
    volDry: { use: 'both', group: '거래량', label: '거래량이 마름 (최근 평균이 긴 평균의 X배 이하 — 팔 사람이 줄어든 자리)', params: [{ k: 's', label: '최근 평균 기간(일)', def: 10 }, { k: 'l', label: '비교할 긴 평균 기간(일)', def: 60 }, { k: 'x', label: '배수 이하 (0.7 = 평소의 70%)', def: 0.7 }] },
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
    opGrow: { use: 'entry', group: '실적', label: '영업이익 증가율 (최근 공시된 분기가 흑자이고 전년 같은 분기보다 X% 이상 증가)', params: [{ k: 'v', label: '증가율 % 이상 (적자 → 흑자 전환은 통과)', def: 20 }] },
    flowPct: { use: 'both', group: '수급', label: '수급 강도 (N일 누적 순매수가 같은 기간 거래량의 X% 이상)', params: [
      { k: 'who', label: '투자자', def: 'inst', opts: [['frgn', '외국인'], ['inst', '기관'], ['indiv', '개인'], ['both', '외국인·기관 각각 모두'], ['combo', '외국인+기관 합산']] },
      { k: 'dir', label: '방향', def: 'buy', opts: [['buy', '순매수'], ['sell', '순매도']] },
      { k: 'n', label: '누적 일수', def: 20 }, { k: 'v', label: '거래량 대비 % 이상', def: 3 }] },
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
    rs: { use: 'both', group: '시장 국면', label: '상대강도: N일 수익률이 지수보다 X%p 이상 높음(낮음)', params: [{ k: 'idx', label: '비교 지수', def: 'KOSPI', opts: [['KOSPI', '코스피'], ['KOSDAQ', '코스닥']] }, { k: 'n', label: '기간(일)', def: 60 }, { k: 'op', label: '비교', def: 'gte', opts: [['gte', '이상(강함)'], ['lte', '이하(약함)']] }, { k: 'v', label: '차이 %p', def: 0 }] },
    rsLine: { use: 'both', group: '시장 국면', label: '상대강도 선(종목 ÷ 지수)이 N일 평균 위·아래 / N일 신고가', params: [{ k: 'idx', label: '비교 지수', def: 'KOSPI', opts: [['KOSPI', '코스피'], ['KOSDAQ', '코스닥']] }, { k: 'mode', label: '상태', def: 'above', opts: [['above', 'N일 평균 위(지수보다 강해지는 중)'], ['below', 'N일 평균 아래(약해지는 중)'], ['high', 'N일 신고가(지수 대비 가장 강함)']] }, { k: 'n', label: '기간(일)', def: 50 }] },
    mkt: { use: 'both', group: '시장 국면', label: '시장 지수(코스피·코스닥)가 이동평균 위·아래', params: [{ k: 'idx', label: '지수', def: 'KOSPI', opts: [['KOSPI', '코스피'], ['KOSDAQ', '코스닥']] }, { k: 'ma', label: '종류', def: 'sma', opts: MA_OPTS }, { k: 'n', label: '기간(일)', def: 120 }, { k: 'dir', label: '조건', def: 'above', opts: [['above', '위 (상승장)'], ['below', '아래 (약세장)']] }] },
    mktDd: { use: 'both', group: '시장 국면', label: '시장 지수가 최근 N일 고점 대비 X% 이상 하락(조정·급락장)', params: [{ k: 'idx', label: '지수', def: 'KOSPI', opts: [['KOSPI', '코스피'], ['KOSDAQ', '코스닥']] }, { k: 'n', label: '고점 기준 기간(일)', def: 60 }, { k: 'pct', label: '하락률 % 이상', def: 10 }] },
    hsFree: { use: 'both', group: '가격 흐름', label: '헤드앤숄더(머리어깨형 천장)가 아님', params: [{ k: 'n', label: '살펴볼 기간(일)', def: 120 }] },
    nearHigh: { use: 'both', group: '가격 흐름', label: 'N일 고점 근처 (고점 대비 X% 이내)', params: [{ k: 'n', label: '기간(일, 250 = 52주)', def: 250 }, { k: 'pct', label: '고점 대비 % 이내', def: 25 }] },
    fromHigh: { use: 'both', group: '가격 흐름', label: 'N일 고점 대비 X% 이상 하락 (낙폭)', params: [{ k: 'n', label: '기간(일)', def: 60 }, { k: 'pct', label: '하락 %', def: 15 }] },
    trendOk: { use: 'entry', group: '가격 흐름', label: '하락 추세가 아님 (하락 추세면 반등 확인 뒤에만)', params: [{ k: 'n', label: '추세 이동평균(일)', def: 60 }, { k: 'k', label: '비교 일수(며칠 전과)', def: 5 }, { k: 'reb', label: '반등 확인', def: 'ma', opts: [['ma', '종가가 M일선 위로 회복'], ['low', 'M일 저점 대비 X% 반등 + 양봉'], ['turn', '5일선이 오르고 종가가 5일선 위']] }, { k: 'm', label: 'M(일)', def: 20 }, { k: 'pct', label: 'X(%)', def: 5 }] },
    fromLow: { use: 'both', group: '가격 흐름', label: 'N일 저점 대비 X% 이상 반등', params: [{ k: 'n', label: '기간(일)', def: 20 }, { k: 'pct', label: '반등 %', def: 10 }] },
    candle: { use: 'both', group: '가격 흐름', label: '양봉·음봉 (몸통 X% 이상)', params: [{ k: 'dir', label: '봉', def: 'up', opts: [['up', '양봉'], ['down', '음봉']] }, { k: 'pct', label: '몸통 %', def: 1 }] },
    stoch: { use: 'both', group: '지표', label: '스토캐스틱 %K', params: [{ k: 'n', label: '기간(일)', def: 14 }, { k: 'op', label: '조건', def: 'lte', opts: [['lte', '이하'], ['gte', '이상']] }, { k: 'v', label: '값', def: 20 }] },
    bbWidth: { use: 'both', group: '지표', label: '볼린저 밴드폭(변동성) 수축·확대', params: [{ k: 'n', label: '기간', def: 20 }, { k: 'k', label: '배수', def: 2 }, { k: 'op', label: '조건', def: 'lte', opts: [['lte', '좁음 (수축)'], ['gte', '넓음 (확대)']] }, { k: 'v', label: '밴드폭 %', def: 5 }] },
    tp: { use: 'exit', group: '청산', dyn: true, label: '순번별 목표수익 % 도달 시 그 순번 매도', params: [{ k: 'pct', label: '수익률 %', def: 10 }] },
    sl: { use: 'exit', group: '청산', dyn: true, label: '순번별 손절 % 도달 시 그 순번 매도', params: [{ k: 'pct', label: '손실률 %', def: 10 }] },
    trail: { use: 'exit', group: '청산', dyn: true, label: '순번별 고점 대비 N% 하락(트레일링 스탑)', params: [{ k: 'pct', label: '하락률 %', def: 8 }] },
    atrStop: { use: 'exit', group: '청산', dyn: true, label: '순번별 매수가 − ATR×K 손절 (종목 변동성에 맞춘 손절)', params: [{ k: 'n', label: 'ATR 기간', def: 14 }, { k: 'k', label: '배수 K', def: 2 }] },
    atrTrail: { use: 'exit', group: '청산', dyn: true, label: '순번별 보유 중 고점 − ATR×K 이탈 시 매도 (변동성 트레일링)', params: [{ k: 'n', label: 'ATR 기간', def: 14 }, { k: 'k', label: '배수 K', def: 3 }] },
    atrTarget: { use: 'exit', group: '청산', dyn: true, label: '순번별 매수가 + ATR×K 도달 시 매도 (변동성 목표)', params: [{ k: 'n', label: 'ATR 기간', def: 14 }, { k: 'k', label: '배수 K', def: 3 }] },
    tpPart: { use: 'exit', group: '청산', dyn: true, label: '순번별 +N% 도달 시 일부만 먼저 매도 (분할 익절, 순번마다 한 번)', params: [{ k: 'pct', label: '수익률 %', def: 10 }, { k: 'part', label: '먼저 팔 비율 %', def: 50 }] },
    nextDay: { use: 'exit', group: '청산', dyn: true, label: '돌파·Oops 매수 다음 날 청산 (다음 날 시가 또는 당일 종가)', params: [{ k: 'at', label: '청산 시점', def: 'open', opts: [['open', '다음 날 시가'], ['close', '당일 종가']] }] },
    holdDays: { use: 'exit', group: '청산', dyn: true, label: '순번별 N일 보유 후 매도 (상승 추세면 계속 보유)', params: [{ k: 'n', label: '보유일(거래일)', def: 20 }, { k: 'up', label: '상승 추세 기준: 종가가 N일선 위·그 선이 오르는 중이면 기간이 지나도 계속 보유 (0 = 끔)', def: 0 }] },
    avgPct: { use: 'exit', group: '청산', dyn: true, label: '전체 평단 대비 ±N% 도달 시 전량 매도', params: [{ k: 'dir', label: '방향', def: 'up', opts: [['up', '수익(+)'], ['down', '손절(-)']] }, { k: 'pct', label: '%', def: 10 }] },
  };
  const isDyn = (c) => !!(COND_DEFS[c.type] && COND_DEFS[c.type].dyn);

  function lookback(arr, i, n, fn) { // arr[i-n..i-1] 에 대해 fn 적용
    if (i < n) return null;
    let r = arr[i - n];
    for (let j = i - n + 1; j < i; j++) r = fn(r, arr[j]);
    return r;
  }

  // 시장 지수 일봉: SM.market = { KOSPI: { d: [...], c: [...] }, ... } (앱·도구가 불러와 채움). 종목의 날짜에 맞춰 직전 값으로 정렬
  const mktAligned = (data, sym) => {
    const mk = SM.market && SM.market[sym]; if (!mk || !mk.d || !mk.d.length) return null;
    const out = new Array(data.d.length).fill(null); let j = -1;
    for (let i = 0; i < data.d.length; i++) { while (j + 1 < mk.d.length && mk.d[j + 1] <= data.d[i]) j++; out[i] = j >= 0 ? mk.c[j] : null; }
    return out;
  };
  // 영업이익 증가율 표(data/earn.json → SM.earn, tools/earn.js)를 종목 자료에 붙임. 표에 없는 종목은 그대로 둠
  function withEarn(data, code) { const e = SM.earn && SM.earn[code]; if (data && e) data.earn = e; const h = SM.hold && SM.hold[code]; if (data) { if (h) data.hold = h; else delete data.hold; } return data; }
  /* 자료 검산(tools/verify.js)에서 걸린 종목: 이상이 있던 날부터는 새 매수 신호를 내지 않음(매도·과거 시뮬레이션은 그대로) */
  const heldAt = (data, idx) => !!(data.hold && data.d && data.d[idx] >= data.hold.d);
  /* 시장 조건 때문에 새로 살 수 없는 날인지: 매수식(기본 + 추가 규칙)에서 지수 조건(이동평균·고점 대비 하락)만 실제 값, 나머지는 모두 참으로 보고도 거짓이면 막힘
     null = 지수 조건 없음(또는 지수 자료 없음). shut = 막은 조건(지수·이동평균마다 하나) [{idx, n, dir, type, last, line, need: 넘기까지 필요한 지수 등락 %}] */
  function marketGate(cfg, date) {
    const buyLeaf = (ex) => exprLeaves(ex).filter((c) => COND_DEFS[c.type] && COND_DEFS[c.type].use !== 'exit'), exs = [(cfg || {}).entries].concat(Array.isArray((cfg || {}).rules) ? cfg.rules : []).map((x) => exprOf(x)).filter((ex) => ex && buyLeaf(ex).length);
    const all = [].concat(...exs.map(buyLeaf)), mk = all.filter((c) => c.type === 'mkt' || c.type === 'mktDd'); if (!mk.length) return null;
    const ctxs = {}, val = new Map(), shut = new Map(); let D = '';
    for (const c of mk) {
      const sym = c.idx || 'KOSPI', m = SM.market && SM.market[sym]; if (!m || !m.d || !m.d.length) return null;
      let i = m.d.length - 1; while (i >= 0 && date && m.d[i] > date) i--; if (i < 0) return null; if (m.d[i] > D) D = m.d[i];
      const q = ctxs[sym] || (ctxs[sym] = { data: { d: m.d, o: m.c, h: m.c, l: m.c, c: m.c, v: m.c.map(() => 0) }, ctx: {} }), v = !!condArr(q.data, c, q.ctx)[i]; val.set(c, v); if (v) continue;
      const n = num(c.n, c.type === 'mkt' ? 120 : 60), last = m.c[i], ma = c.type === 'mkt' ? maOf(c.ma, m.c, n)[i] : Math.max(...m.c.slice(Math.max(0, i - n + 1), i + 1)) * (1 - num(c.pct, 10) / 100);
      if (ma > 0) shut.set([sym, c.type, c.ma, n, c.dir].join(), { idx: sym, type: c.type, n, dir: c.type === 'mktDd' || c.dir === 'below' ? 'below' : 'above', last, line: ma, need: (ma / last - 1) * 100 });
    }
    const open = exs.filter((ex) => evalExpr(ex, (c) => (val.has(c) ? val.get(c) : true), new Set(buyLeaf(ex))) !== false).length, ok = open > 0, part = ok && open < exs.length; /* 추가 매수 규칙 중 하나라도 열려 있으면 살 수 있음(part = 일부 규칙만) */
    return { ok, part, date: D, shut: ok && !part ? [] : [...shut.values()].sort((a, b) => Math.abs(b.need) - Math.abs(a.need)) };
  }
  const isMktType = (c) => !!c && (c.type === 'mkt' || c.type === 'mktDd' || c.type === 'rs' || c.type === 'rsLine');
  // 지금(마지막 봉) 상대강도: 종목 N일 수익률 − 지수 N일 수익률(%p). 지수·자료가 없으면 null
  const rsNow = (data, sym, n) => { const mk = mktAligned(data, sym || 'KOSPI'), i = data.c.length - 1, k = Math.max(1, Math.floor(n || 20)); if (!mk || i - k < 0 || !(data.c[i - k] > 0) || !(mk[i] > 0) || !(mk[i - k] > 0)) return null; return ((data.c[i] / data.c[i - k]) - (mk[i] / mk[i - k])) * 100; };
  function evalCond(data, cond, ctx) {
    const n = data.c.length;
    const out = new Array(n).fill(false);
    const p = cond;
    switch (cond.type) {
      case 'vol': { const t = num(p.n); for (let i = 0; i < n; i++) out[i] = data.v[i] >= t; break; }
      case 'volPrev': { const x = num(p.x, 1); for (let i = 1; i < n; i++) out[i] = data.v[i - 1] > 0 && data.v[i] > x * data.v[i - 1]; break; } // 어제 거래량보다 x배를 넘음
      case 'volChange': { const k = Math.max(1, Math.floor(num(p.k, 1))), x = num(p.x, 2); for (let i = k; i < n; i++) { const pv = data.v[i - k]; if (!(pv > 0)) continue; out[i] = p.dir === 'down' ? (p.mode === 'ratio' ? data.v[i] <= x * pv : data.v[i] < pv) : (p.mode === 'ratio' ? data.v[i] >= x * pv : data.v[i] > pv); } break; }
      case 'volMa': { const avg = sma(data.v, Math.max(2, Math.floor(num(p.n, 20)))), x = num(p.x, 1); for (let i = 0; i < n; i++) { if (avg[i] == null) continue; out[i] = p.dir === 'below' ? data.v[i] < x * avg[i] : data.v[i] > x * avg[i]; } break; } // 당일 포함 평균(차트의 거래량 이동평균선과 같음)
      case 'volDry': { const a = sma(data.v, Math.max(1, Math.floor(num(p.s, 10)))), b = sma(data.v, Math.max(2, Math.floor(num(p.l, 60)))), x = num(p.x, 0.7); for (let i = 0; i < n; i++) out[i] = a[i] != null && b[i] != null && b[i] > 0 && a[i] <= x * b[i]; break; } // 거래량이 마름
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
      case 'mkt': { const m = mktAligned(data, p.idx); if (!m) break; const ma = maOf(p.ma, m, num(p.n, 120)); for (let i = 0; i < n; i++) out[i] = ma[i] != null && m[i] != null && (p.dir === 'below' ? m[i] < ma[i] : m[i] > ma[i]); break; } // 시장 국면: 종목 날짜에 맞춘 지수 종가 기준
      case 'mktDd': { const m = mktAligned(data, p.idx); if (!m) break; const k = Math.max(2, Math.floor(num(p.n, 60))), t = num(p.pct, 10) / 100; for (let i = k - 1; i < n; i++) { let hi = -Infinity; for (let j = i - k + 1; j <= i; j++) if (m[j] > hi) hi = m[j]; out[i] = m[i] != null && hi > 0 && m[i] <= hi * (1 - t); } break; }
      case 'rs': { // 상대강도: 종목 N일 수익률 − 지수 N일 수익률(%p)
        const mk = mktAligned(data, p.idx || 'KOSPI'); if (!mk) break; const k = Math.max(1, Math.floor(num(p.n, 60))), v = num(p.v, 0) / 100, lte = p.op === 'lte';
        for (let i = k; i < n; i++) { if (!(data.c[i - k] > 0) || !(mk[i] > 0) || !(mk[i - k] > 0)) continue; const d = (data.c[i] / data.c[i - k] - 1) - (mk[i] / mk[i - k] - 1); out[i] = lte ? d <= v : d >= v; }
        break; }
      case 'rsLine': { // 상대강도 선 = 종가 ÷ 지수. 평균 위·아래 또는 N일 신고가
        const mk = mktAligned(data, p.idx || 'KOSPI'); if (!mk) break; const k = Math.max(2, Math.floor(num(p.n, 50))), rl = data.c.map((c, i) => (c > 0 && mk[i] > 0 ? c / mk[i] : null));
        for (let i = k - 1; i < n; i++) { if (rl[i] == null) continue; let s = 0, mx = -Infinity, ok = true; for (let j = i - k + 1; j <= i; j++) { if (rl[j] == null) { ok = false; break; } s += rl[j]; if (rl[j] > mx) mx = rl[j]; } if (!ok) continue;
          out[i] = p.mode === 'high' ? rl[i] >= mx * (1 - 1e-9) : p.mode === 'below' ? rl[i] < s / k : rl[i] > s / k; }
        break; }
      case 'hsFree': { // 헤드앤숄더 천장형이 아님: 최근 n일 안에 ‘왼쪽 어깨 < 머리 > 오른쪽 어깨’(어깨 높이 차 10% 이내, 머리가 각각 3% 이상 높음)가 만들어졌고 종가가 목선(두 골의 저점) 근처·아래면 거짓
        const L = Math.max(30, Math.floor(num(p.n, 120))), W = 5, piv = [];
        for (let j = W; j < n - W; j++) { let ok = true; for (let q = j - W; q <= j + W; q++) if (q !== j && data.h[q] > data.h[j]) { ok = false; break; } if (ok) piv.push(j); } // 좌우 5일보다 높은 고점(오른쪽 5일이 지나야 확정)
        let pi = 0; const minLow = (a, b) => { let m = Infinity; for (let q = a; q <= b; q++) if (data.l[q] < m) m = data.l[q]; return m; };
        for (let i = 0; i < n; i++) {
          while (pi < piv.length && piv[pi] + W <= i) pi++; // 확정된 고점만(미래 값 사용 방지)
          let active = false;
          for (let k = pi - 1; k >= 2 && !active; k--) { const c = piv[k], b = piv[k - 1], a = piv[k - 2]; if (i - a > L) break; if (i - c > 40) continue;
            const hb = data.h[b], ha = data.h[a], hc = data.h[c]; if (!(hb > ha * 1.03 && hb > hc * 1.03 && Math.abs(ha - hc) / Math.max(ha, hc) <= 0.1)) continue;
            const neck = (minLow(a, b) + minLow(b, c)) / 2; if (data.c[i] <= neck * 1.03) active = true; }
          out[i] = !active; }
        break; }
      case 'nearHigh': { const k = Math.max(2, Math.floor(num(p.n, 250))), t = num(p.pct, 25) / 100; for (let i = k - 1; i < n; i++) { let hi = -Infinity; for (let j = i - k + 1; j <= i; j++) if (data.h[j] > hi) hi = data.h[j]; out[i] = data.c[i] >= hi * (1 - t); } break; } // 52주 고점 근처(미너비니 추세 템플릿 7번)
      case 'fromHigh': { const k = Math.max(2, Math.floor(num(p.n, 60))), t = num(p.pct, 15) / 100; for (let i = k - 1; i < n; i++) { let hi = -Infinity; for (let j = i - k + 1; j <= i; j++) if (data.h[j] > hi) hi = data.h[j]; out[i] = data.c[i] <= hi * (1 - t); } break; }
      case 'trendOk': { // 하락 추세 = N일선이 k일 전보다 낮고 종가가 그 아래. 하락 추세가 아니면 참, 하락 추세면 반등이 확인될 때만 참
        const N = Math.max(2, Math.floor(num(p.n, 60))), k = Math.max(1, Math.floor(num(p.k, 5))), M = Math.max(2, Math.floor(num(p.m, 20))), t = num(p.pct, 5) / 100, mN = sma(data.c, N), mM = sma(data.c, M), m5 = sma(data.c, 5);
        for (let i = 0; i < n; i++) {
          const down = i >= k && mN[i] != null && mN[i - k] != null && mN[i] < mN[i - k] && data.c[i] < mN[i]; if (!down) { out[i] = mN[i] != null; continue; }
          if (p.reb === 'low') { let lo = Infinity; for (let j = Math.max(0, i - M + 1); j <= i; j++) if (data.l[j] < lo) lo = data.l[j]; out[i] = data.c[i] >= lo * (1 + t) && data.c[i] > data.o[i]; }
          else if (p.reb === 'turn') out[i] = i > 0 && m5[i] != null && m5[i - 1] != null && m5[i] > m5[i - 1] && data.c[i] > m5[i];
          else out[i] = mM[i] != null && data.c[i] > mM[i];
        }
        break;
      }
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
      case 'opGrow': { // data.earn = [[공시일, 증가율], …]: 공시한 다음 거래일부터 앎. 자료가 없거나 200일 넘게 새 공시가 없으면 거짓
        const E = data.earn || [], v = num(p.v, 20); let j = -1;
        for (let i = 0; i < n; i++) { while (j + 1 < E.length && E[j + 1][0] < data.d[i]) j++; if (j < 0) continue; const g = E[j][1]; out[i] = g != null && g > -999 && g >= v && Date.parse(data.d[i]) - Date.parse(E[j][0]) <= 200 * 86400000; }
        break;
      }
      case 'flowPct': { // N일 누적 순매수(매도) ÷ 같은 기간 거래량(금액 단위 수급이면 거래대금) × 100
        const sell = p.dir === 'sell', k = Math.max(1, Math.floor(num(p.n, 20))), v = num(p.v, 3), ws = p.who === 'combo' ? ['combo'] : p.who === 'both' ? ['frgn', 'inst'] : [p.who];
        const at = (w, j) => { if (w !== 'combo') return data[w] ? data[w][j] : null; const a = data.frgn && data.frgn[j], b = data.inst && data.inst[j]; return a == null || b == null ? null : a + b; };
        const per = ws.map((w) => { const o = new Array(n).fill(false); let sum = 0, base = 0, bad = 0;
          for (let i = 0; i < n; i++) { const add = (j, s) => { const y = at(w, j); if (y == null) bad += s; else sum += s * y; base += s * (data.flowUnit === 'krw' ? data.v[j] * data.c[j] : data.v[j]); }; add(i, 1); if (i >= k) add(i - k, -1); if (i >= k - 1 && !bad && base > 0) { const r = sum / base * 100; o[i] = sell ? r <= -v : r >= v; } }
          return o; });
        for (let i = 0; i < n; i++) out[i] = per.every((a) => a[i]);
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
  // ago: 조건을 N거래일 전 값으로(예: 어제 밴드 아래 → ago 1). within 과 함께 쓰면 ‘N일 전 기준으로 최근 W일 안에’
  // 상승 추세: 종가가 N일 이동평균선 위이고 그 선이 5일 전보다 높음(오르는 중). 보유 기간이 지나도 이때는 안 팔고, 추세가 꺾이면(그리고 기간이 지났으면) 매도
  function upTrendAt(data, n, i, ctx) { const k = Math.max(2, Math.floor(Number(n)) || 0), key = 'upt' + k; if (!ctx[key]) { const m = sma(data.c, k); ctx[key] = m; } const m = ctx[key]; return m[i] != null && i >= 5 && m[i - 5] != null && data.c[i] > m[i] && m[i] > m[i - 5]; }
  function applyAgo(arr, a) { const k = Math.floor(Number(a)); if (!(k > 0)) return arr; const out = new Array(arr.length).fill(false); for (let i = k; i < arr.length; i++) out[i] = arr[i - k]; return out; }
  const condArr = (data, c, ctx) => applyAgo(applyWithin(evalCond(data, c, ctx), c.within), c.ago);
  // ATR(평균 실제 변동폭, 단순 이동평균) — 변동성 손절·목표용. 같은 자료·기간은 한 번만 계산
  function atrOf(data, n, ctx) { const key = 'atr' + n; if (ctx && ctx[key]) return ctx[key]; const len = data.c.length, tr = new Array(len).fill(0), out = new Array(len).fill(null);
    for (let i = 0; i < len; i++) { const h = data.h[i], l = data.l[i], pc = i > 0 ? data.c[i - 1] : data.c[i]; tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)); }
    let s = 0; for (let i = 0; i < len; i++) { s += tr[i]; if (i >= n) s -= tr[i - n]; if (i >= n - 1) out[i] = s / n; }
    if (ctx) ctx[key] = out; return out; }
  // 수급 조건이 필요로 하는 투자자 열(외국인·기관·개인). ‘외국인·기관 각각 동시(both)’와 ‘합산(combo)’은 둘 다 필요
  const isFlowType = (c) => !!c && (c.type === 'flow' || c.type === 'flowSum' || c.type === 'flowPct');
  const flowWho = (c) => (c.who === 'both' || c.who === 'combo' ? ['frgn', 'inst'] : [c.who]);
  function needsFlow(cfg) { return [].concat(exprLeaves(exprOf(cfg.entries)), ...(cfg.rules || []).map((r) => exprLeaves(exprOf(r))), exprLeaves(exprOf(cfg.exits))).some(isFlowType); }

  /* ---------- 보유 종목 매도 신호: 마지막 봉 기준으로 전략의 매도 조건을 평가 ----------
     lots: [{date, qty, price}] 현재 보유분. 반환: {asOf, close, avg, qty, signals:[{why,text,lots}], levels, near:[...]} */
  const truncData = (data, m) => { const n = data.c.length, o = {}; for (const k of Object.keys(data)) o[k] = Array.isArray(data[k]) && data[k].length === n ? data[k].slice(0, m) : data[k]; return o; };
  // 날짜별 매수 신호: idx일 기준으로 각 매수 규칙의 조건식이 참인지(보유 상태에 따르는 분할매수 조건은 제외하고 평가)
  function entrySignalsAt(data, cfg, idx) {
    const n = data && data.c ? data.c.length : 0; if (!n || !(idx >= 0 && idx < n) || heldAt(data, idx)) return [];
    const ctx = {}, base = { qty: num(cfg.qty, 1) };
    const rules = [Object.assign({ expr: exprOf(cfg.entries) }, base)].concat((Array.isArray(cfg.rules) ? cfg.rules : []).map((r) => ({ expr: exprOf(r), qty: num(r.qty, base.qty) })));
    const out = [];
    rules.forEach((r, k) => {
      const leaves = exprLeaves(r.expr).filter((c) => COND_DEFS[c.type] && COND_DEFS[c.type].use !== 'exit'), stat = leaves.filter((c) => !isDyn(c));
      if (!stat.length) return;
      const trig = stat.find((c) => c.type === 'volBreak' || c.type === 'oops') || null, arr = new Map(); for (const c of stat) arr.set(c, condArr(data, c, ctx));
      const set = new Set(stat), val = (c) => (trig && c !== trig && !(c.type === 'volBreak' || c.type === 'oops') ? (idx > 0 ? arr.get(c)[idx - 1] : false) : arr.get(c)[idx]);
      if (evalExpr(r.expr, val, set)) out.push({ rule: k, qty: r.qty, trig: !!trig, dynSkipped: leaves.length > stat.length, why: stat.filter((c) => val(c)).map((c) => Object.assign({}, c)) });
    });
    return out;
  }
  /* ---------- 신호 다음 날의 과거 통계(‘예측’이 아니라 같은 전략 신호가 났던 모든 날의 결과) ----------
     한 종목 데이터에서 전략의 매수 조건(보유 상태 조건 제외, 장중 돌파 규칙 제외)이 참이었던 날마다
     gap(다음 날 시가 ÷ 신호 종가 −1), r1(다음 날 시가→종가), r5(다음 날 시가→5거래일 뒤 종가)를 모음 */
  function forwardEvents(data, cfg) {
    const n = data && data.c ? data.c.length : 0; if (n < 8) return [];
    const ctx = {}, rules = [exprOf(cfg.entries)].concat((Array.isArray(cfg.rules) ? cfg.rules : []).map((r) => exprOf(r))), hit = new Array(n).fill(false);
    for (const expr of rules) {
      const leaves = exprLeaves(expr).filter((c) => COND_DEFS[c.type] && COND_DEFS[c.type].use !== 'exit'), stat = leaves.filter((c) => !isDyn(c));
      if (!stat.length || stat.some((c) => c.type === 'volBreak' || c.type === 'oops')) continue;
      const arr = new Map(), set = new Set(stat); for (const c of stat) arr.set(c, condArr(data, c, ctx));
      for (let i = 0; i < n; i++) if (!hit[i] && evalExpr(expr, (c) => arr.get(c)[i], set)) hit[i] = true;
    }
    const out = [];
    for (let i = 1; i < n - 1; i++) {
      if (!hit[i]) continue; const o1 = data.o[i + 1], c0 = data.c[i];
      if (!(o1 > 0) || !(c0 > 0)) continue;
      out.push({ i, date: data.d[i], gap: o1 / c0 - 1, r1: data.c[i + 1] / o1 - 1, r5: i + 5 < n ? data.c[i + 5] / o1 - 1 : null });
    }
    return out;
  }
  function summarizeForward(events, opt) {
    opt = opt || {}; const E = events || [], edge = opt.edge == null ? 0.02 : opt.edge, q = (a, p) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), k = (s.length - 1) * p, f = Math.floor(k), r = k - f; return s[f] + (s[Math.min(f + 1, s.length - 1)] - s[f]) * r; };
    const stat = (a) => (a.length ? { n: a.length, mean: a.reduce((x, y) => x + y, 0) / a.length, median: q(a, 0.5), p10: q(a, 0.1), p90: q(a, 0.9), up: a.filter((v) => v > 0).length / a.length } : { n: 0, mean: null, median: null, p10: null, p90: null, up: null });
    const col = (rows, k) => rows.map((e) => e[k]).filter((v) => v != null);
    const bucket = (rows) => ({ n: rows.length, r1: stat(col(rows, 'r1')), r5: stat(col(rows, 'r5')) });
    return { n: E.length, gap: stat(col(E, 'gap')), r1: stat(col(E, 'r1')), r5: stat(col(E, 'r5')), edge,
      buckets: { up: bucket(E.filter((e) => e.gap >= edge)), flat: bucket(E.filter((e) => e.gap < edge && e.gap > -edge)), down: bucket(E.filter((e) => e.gap <= -edge)) } };
  }
  /* ---------- 포트폴리오 백테스트: 종목별로 돌린 결과(순번 단위)를 하나의 자금으로 다시 맞춰 봄 ----------
     items: [{code, name, data, res(runBacktest 결과), market}], opt: {capital, maxStocks(0=제한 없음), perStock(0=제한 없음)}
     매수일에 현금·동시 보유 종목 수·종목당 한도가 모자라면 그 순번(매수~매도)을 통째로 건너뜀. 같은 날 여러 종목이면 items 순서가 우선 */
  function portfolioReplay(items, opt, settings) {
    const capital = num(opt.capital, 0), maxStocks = Math.max(0, Math.floor(num(opt.maxStocks, 0))), perStock = num(opt.perStock, 0);
    if (!(capital > 0)) return { error: '총 자금을 입력하세요.' };
    const pos = []; let order = 0;
    for (const it of items) {
      const r = it.res; if (!r || r.error) continue; const rates = SM.ratesOf(settings, it.market || 'KR'), ix = new Map(it.data.d.map((d, k) => [d, k]));
      const mk = (buyDate, price, qty, sellDate, sellPrice, pnl) => { const gross = qty * price, cost = gross + gross * rates.buyFee / 100; pos.push({ code: it.code, src: it.src || '', name: it.name, data: it.data, ix, buyDate, qty, cost, sellDate, pnlRealized: pnl, ord: order++, price }); };
      for (const t of r.trades) mk(t.buyDate, t.buyPrice, t.qty, t.sellDate, t.sellPrice, t.pnl);
      for (const l of r.openLots || []) mk(l.date, l.price, l.qty, null, null, null);
    }
    if (typeof opt.rank === 'function') for (const p of pos) p.rk = opt.rank(p, p.buyDate); // 같은 날 살 순서(큰 값 먼저) — 자동 가상매매와 같은 기준
    pos.sort((a, b) => (a.buyDate < b.buyDate ? -1 : a.buyDate > b.buyDate ? 1 : (b.rk || 0) - (a.rk || 0) || a.ord - b.ord));
    const dates = [...new Set(items.flatMap((it) => (it.res && !it.res.error ? it.data.d.filter((d) => d >= (it.res.cfg.from || it.data.d[it.res.startIdx]) && d <= it.data.d[it.res.endIdx]) : [])))].sort();
    if (!dates.length) return { error: '계산할 데이터가 없습니다.' };
    let cash = capital, accepted = [], rejected = { cash: 0, count: 0, per: 0, slots: 0 }, nextBuy = 0, peakUse = 0, maxHeld = 0, useSum = 0;
    const open = [], held = new Map(), eq = [], per = new Map(), sellsAt = new Map();
    /* 자금 배분(opt.slots): 한 종목 한 칸, 한 칸 = 전날 평가금 ÷ 칸 수. 신호의 수량 대신 칸 금액에 맞춰 비례로 줄이거나 늘림(나눠 판 매수는 한 묶음으로) */
    const slots = Math.max(0, Math.floor(num(opt.slots, 0))), lotQ = new Map(), fit = new Map(), lk = (p) => p.code + '|' + p.src + '|' + p.buyDate;
    if (slots) for (const p of pos) lotQ.set(lk(p), (lotQ.get(lk(p)) || 0) + p.qty);
    const closeAt = (p, d) => { let k = p.ix.get(d); if (k == null) { k = -1; for (let j = p.data.d.length - 1; j >= 0; j--) if (p.data.d[j] <= d) { k = j; break; } } return k < 0 ? p.price : p.data.c[k]; };
    for (const d of dates) {
      for (const p of open.slice()) if (p.sellDate && p.sellDate <= d) { cash += p.cost + p.pnlRealized; open.splice(open.indexOf(p), 1); held.set(p.code, held.get(p.code) - p.cost); if (held.get(p.code) < 1e-6) held.delete(p.code); const q = per.get(p.code) || { pnl: 0, n: 0 }; q.pnl += p.pnlRealized; q.n++; per.set(p.code, q); }
      while (nextBuy < pos.length && pos[nextBuy].buyDate <= d) {
        const p = pos[nextBuy++], cur = held.get(p.code) || 0;
        if (slots) {
          let f = fit.get(lk(p));
          if (f === undefined) {
            f = 0; const i = p.ix.get(d), pc = i > 0 ? p.data.c[i - 1] : p.price, amt = ((eq.length ? eq[eq.length - 1].v : 0) + capital) / slots, tq = lotQ.get(lk(p)), unit = p.cost / p.qty, want = Math.floor(amt / pc), q = Math.min(want, Math.floor(cash / unit));
            if (cur || held.size >= slots || (opt.cap && opt.cap.src.has(p.src) && new Set(open.filter((x) => opt.cap.src.has(x.src)).map((x) => x.code)).size >= opt.cap.n)) rejected.slots++; /* cap: 정한 전략들이 합쳐 쓸 수 있는 칸(균형형) */ else if (want < 1) rejected.per++; else if (q < 1 || (q < want && q * pc < amt / 2)) rejected.cash++; else f = q / tq;
            fit.set(lk(p), f); if (!f) rejected.count++;
          }
          if (!f) continue; p.qty *= f; p.cost *= f; if (p.pnlRealized != null) p.pnlRealized *= f;
          cash -= p.cost; held.set(p.code, cur + p.cost); open.push(p); accepted.push(p); continue;
        }
        if (p.cost > cash) { rejected.cash++; rejected.count++; continue; }
        if ((!cur && maxStocks > 0 && held.size >= maxStocks)) { rejected.count++; rejected.slots++; continue; }
        if (perStock > 0 && cur + p.cost > perStock) { rejected.per++; rejected.count++; continue; }
        cash -= p.cost; held.set(p.code, cur + p.cost); open.push(p); accepted.push(p);
      }
      let mv = 0, inv = 0; for (const p of open) { mv += p.qty * closeAt(p, d); inv += p.cost; }
      eq.push({ d, v: cash + mv - capital }); peakUse = Math.max(peakUse, inv); useSum += inv; maxHeld = Math.max(maxHeld, held.size);
    }
    const last = dates[dates.length - 1]; let unrl = 0; const unrlBy = new Map();
    for (const p of open) { const v = p.qty * closeAt(p, last) - p.cost; unrl += v; unrlBy.set(p.code, (unrlBy.get(p.code) || 0) + v); }
    let realized = 0; for (const q of per.values()) realized += q.pnl;
    let pk = -Infinity, mdd = 0; for (const e of eq) { pk = Math.max(pk, e.v); mdd = Math.min(mdd, e.v - pk); }
    const stocks = items.filter((it) => it.res && !it.res.error).map((it) => { const q = per.get(it.code) || { pnl: 0, n: 0 }, u = unrlBy.get(it.code) || 0; return { code: it.code, name: it.name, n: q.n + open.filter((p) => p.code === it.code).length, pnl: q.pnl, unrl: u, total: q.pnl + u, alone: it.res.summary ? it.res.summary.total : null }; }).sort((a, b) => b.total - a.total);
    const alone = stocks.reduce((a, s) => a + (s.alone || 0), 0);
    const positions = accepted.map((p) => ({ code: p.code, name: p.name, buyDate: p.buyDate, qty: p.qty, cost: p.cost, price: p.price, sellDate: p.sellDate, pnl: p.pnlRealized, open: open.includes(p) })); // 계좌가 실제로 산 매수(전략 따라하기용)
    return { positions, cash, capital, equity: eq, total: realized + unrl, realized, unrealized: unrl, ret: (realized + unrl) / capital, mdd, mddPct: mdd / capital, peakUse, avgUse: useSum / dates.length, maxHeld, accepted: accepted.length, rejected, stocks, alone, first: dates[0], last };
  }
  /* ---------- 실제 매매 vs 시뮬레이션 비교 ----------
     lots: 실제(또는 가상) 매수 [{id, date, price, qty, kind, ret(실제 수익률, 없으면 null), pnl(손익, 현지 통화)}]. 같은 전략을 첫 매수일부터 돌려
     시뮬 매수와 거래일 tol일 안에서 짝지음: 일치(체결가 차이·타이밍 차이) / 실제만(전략 신호 없이 한 매수) / 시뮬만(놓친 신호) */
  function compareToSim(data, cfg, lots, settings, opt) {
    opt = opt || {}; const tol = opt.tol == null ? 3 : opt.tol, L = (lots || []).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    if (!L.length) return { error: '비교할 매수 기록이 없습니다.' };
    const idxOf = (d) => { let k = -1; for (let j = data.d.length - 1; j >= 0; j--) if (data.d[j] <= d) { k = j; break; } return k; };
    const li0 = Math.max(0, idxOf(L[0].date)), c = JSON.parse(JSON.stringify(cfg)); c.from = data.d[Math.max(0, li0 - tol - 3)]; c.to = ''; // 신호는 체결 며칠 전이라 조금 앞에서 시작
    const res = runBacktest(data, c, settings); if (res.error) return { error: res.error };
    const lastC = res.lastClose, retByDate = new Map();
    for (const t of res.trades) { const k = t.buyDate + '|' + t.buyPrice; if (!retByDate.has(k)) retByDate.set(k, []); retByDate.get(k).push(t.ret); }
    const simOf = (b) => { const d = data.d[b.i], k = d + '|' + b.price, a = retByDate.get(k); if (a && a.length) return { ret: a.shift(), closed: true }; return { ret: b.price > 0 ? lastC / b.price - 1 : null, closed: false }; };
    const sims = res.buys.map((b) => Object.assign({ date: data.d[b.i], i: b.i, price: b.price, qty: b.qty }, simOf(b))).filter((x) => x.i >= li0 - tol), used = new Set(), matched = [], actualOnly = [];
    for (const l of L) {
      const li = idxOf(l.date); let best = -1, bd = 1e9;
      sims.forEach((s, k) => { if (used.has(k)) return; const dd = Math.abs(s.i - li); if (dd <= tol && dd < bd) { bd = dd; best = k; } });
      if (best < 0) { actualOnly.push(l); continue; }
      used.add(best); const s = sims[best]; matched.push({ lot: l, buy: s, dd: s.i - li, pxDiff: s.price > 0 ? l.price / s.price - 1 : null });
    }
    const simOnly = sims.filter((s, k) => !used.has(k)), avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    const mRetA = matched.map((m) => m.lot.ret).filter((v) => v != null), mRetS = matched.map((m) => m.buy.ret).filter((v) => v != null);
    return { from: L[0].date, lastDate: res.lastDate, tol, matched, actualOnly, simOnly, simBuys: sims.length, actualN: L.length, matchRate: matched.length / L.length, avgPxDiff: avg(matched.map((m) => m.pxDiff).filter((v) => v != null)), avgDd: avg(matched.map((m) => m.dd)),
      retActual: avg(mRetA), retSim: avg(mRetS), retActualOnly: avg(actualOnly.map((l) => l.ret).filter((v) => v != null)), retSimOnly: avg(simOnly.map((s) => s.ret).filter((v) => v != null)), simTotal: res.summary.total, simBuyCount: res.summary.buyCount, simWinRate: res.summary.winRate, cur: (cfg.market || 'KR') === 'US' ? 'USD' : 'KRW' };
  }
  // 날짜별 신호의 ‘실제 매수 가능’ 판정: 그 날짜까지 전략을 돌려 보유 순번·한도(최대 횟수·간격·투입금·쉬는 날)를 반영.
  // 반환: null(신호 없음·오류) 또는 {held, filled(돌파가 당일 체결), sellAll, rest, rules:[{k, qty, trig, why:[막힌 이유]}]}
  function entryStatusAt(data, cfg, idx, settings) {
    if (!data || !data.c || !(idx >= 0 && idx < data.c.length) || heldAt(data, idx)) return null;
    const d2 = idx < data.c.length - 1 ? truncData(data, idx + 1) : data, c = JSON.parse(JSON.stringify(cfg)); c.from = ''; c.to = '';
    const r = runBacktest(d2, c, settings); if (r.error || !r.lastSignal) return null;
    const ls = r.lastSignal; return { held: ls.held, filled: r.buys.some((b) => b.i === idx), sellAll: ls.sellAll, rest: ls.rest, invested: ls.invested, maxInvest: ls.maxInvest, rules: ls.rules };
  }
  // 전략의 1회 매수 금액을 바꿈(금액 단위 전략만): 추가 매수 규칙·전략 최대 투입금도 같은 비율로
  function withBuyAmount(cfg, qty) {
    const c = JSON.parse(JSON.stringify(cfg)), q = num(qty, 0); if (!(q > 0) || c.qtyMode !== 'amount') return c;
    const k = q / (num(c.qty, q) || q); c.qty = q; if (num(c.maxInvest, 0) > 0) c.maxInvest = num(c.maxInvest) * k; (c.rules || []).forEach((r) => { if (num(r.qty, 0) > 0) r.qty = num(r.qty) * k; }); return c;
  }
  /* ---------- 전략 따라하기: 시작일부터 한 계좌로 시뮬레이션해 ‘내일 할 주문’(매수·매도)과 보유 현황을 만듦 ----------
     items: [{code, name, data}]  cfg: 전략 설정  opt: {start, capital, maxStocks, perStock, qty(1회 매수 금액)}
     차트(같은 전략·같은 시작일)의 B·S와 맞도록, 매수는 각 종목 시뮬레이션이 마지막 봉에서 ‘내일 산다’고 본 것, 매도는 계좌 보유분에 전략의 매도 조건을 적용한 것 */
  function followPlan(items, cfg, opt, settings) {
    opt = opt || {}; const capital = num(opt.capital, 10000000), maxStocks = Math.max(0, Math.floor(num(opt.maxStocks, 10))), perStock = num(opt.perStock, 0), start = opt.start || '';
    const c0 = JSON.parse(JSON.stringify(cfg)); c0.from = start; c0.to = '';
    if (num(opt.qty, 0) > 0 && c0.qtyMode === 'amount') { const k = num(opt.qty) / (num(c0.qty, opt.qty) || opt.qty); c0.qty = num(opt.qty); if (num(c0.maxInvest, 0) > 0) c0.maxInvest = num(c0.maxInvest) * k; (c0.rules || []).forEach((r) => { if (num(r.qty, 0) > 0) r.qty = num(r.qty) * k; }); }
    const runs = []; let last = '';
    for (const it of items || []) { if (!it || !it.data || !it.data.d || !it.data.d.length || it.data.d[it.data.d.length - 1] < start) continue; let r; try { r = runBacktest(it.data, c0, settings); } catch (e) { r = { error: e.message }; } if (r.error) continue; runs.push({ code: it.code, name: it.name, market: 'KR', data: it.data, res: r }); const ld = it.data.d[it.data.d.length - 1]; if (ld > last) last = ld; }
    if (!runs.length) return { error: '시작일 이후 계산할 자료가 없습니다(자동 수집 종목·전략 조건 확인).' };
    const pf = portfolioReplay(runs, { capital, maxStocks, perStock }, settings);
    const base = { start, last, capital, cfg: c0 };
    if (pf.error) { if (!/데이터가 없습니다/.test(pf.error)) return { error: pf.error }; Object.assign(base, { cash: capital, total: 0, ret: 0, value: capital, positions: [] }); } else Object.assign(base, { cash: pf.cash, total: pf.total, ret: pf.ret, value: capital + pf.total, positions: pf.positions });
    const byCode = new Map(runs.map((x) => [x.code, x])), held = new Map();
    for (const p of base.positions) if (p.open) { if (!held.has(p.code)) held.set(p.code, []); held.get(p.code).push(p); }
    const holdings = [], sells = [];
    for (const [code, ps] of held) {
      const it = byCode.get(code), d = it.data, li = d.c.length - 1, close = d.c[li], qty = ps.reduce((a, p) => a + p.qty, 0), cost = ps.reduce((a, p) => a + p.cost, 0);
      holdings.push({ code, name: it.name, qty, avg: cost / qty, cost, close, value: qty * close, ret: qty * close / cost - 1, first: ps[0].buyDate, lots: ps.length });
      const lots = ps.map((p) => ({ date: p.buyDate, qty: p.qty, price: p.price, partDone: base.positions.some((o) => !o.open && o.code === code && o.buyDate === p.buyDate) }));
      let sig = null; try { sig = exitSignalsAt(d, c0, lots, li); } catch (e) { sig = null; }
      if (sig && sig.signals.length) { const q = sellQtyOf(sig, lots).qty; sells.push({ code, name: it.name, qty: q, close, why: [...new Set(sig.signals.map((x) => x.why))].join(' · '), text: [...new Set(sig.signals.map((x) => x.text))].join(' · ') }); }
    }
    // 내일 매수: 마지막 봉에 각 종목 시뮬레이션이 산다고 본 규칙 → 계좌 현금·동시 보유 수·종목당 한도 순서대로 적용
    let cash = base.cash, slots = maxStocks > 0 ? maxStocks - held.size : Infinity; const buys = [];
    for (const it of runs) {
      const ls = it.res.lastSignal, li = it.data.c.length - 1; if (!ls || ls.i !== li || it.data.d[li] !== last) continue;
      const ok = (ls.rules || []).filter((r) => !r.why.length && r.qty > 0); if (!ok.length || ls.sellAll || ls.rest) continue;
      const r = ok.sort((a, b) => b.qty - a.qty)[0], close = it.data.c[li], amt = r.qty * close, cur = held.has(it.code) ? held.get(it.code).reduce((a, p) => a + p.cost, 0) : 0, why = [];
      if (!held.has(it.code) && slots <= 0) why.push('동시 보유 종목 수'); if (perStock > 0 && cur + amt > perStock) why.push('종목당 한도'); if (amt > cash) why.push('현금 부족');
      buys.push({ code: it.code, name: it.name, qty: r.qty, amt, close, held: held.has(it.code), blocked: why });
      if (!why.length) { cash -= amt; if (!held.has(it.code)) slots--; }
    }
    const closed = base.positions.filter((p) => !p.open);
    return Object.assign(base, { holdings, sells, buys, closedN: closed.length, wins: closed.filter((p) => p.pnl > 0).length, buysTotal: base.positions.length });
  }
  // 종목별로 신호를 묶고(날짜+종목코드 추첨 순: 겹친 전략 수는 이후 수익과 관계가 없었음) 총 투자 한도·종목당 한도 안에서 수량을 정해 주문표를 만듦
  // opt.alloc {per, cash, free, bought:Map(코드→이번 신호 뒤 산 수량)}: 자금 자동 배분. 전략이 정한 수량 대신 한 칸 금액으로, 빈 칸 수만큼 새 종목만 담음(보유 종목은 한 종목 한 칸)
  // opt: {date, budget, per, invested, held:Set(코드)}  budget 0이면 한도 없음. 반환 {buys:[{code,name,close,hits,qty,amt,held,cut}], skipped:[{name,reason}], remaining}
  function buildOrderSheet(buys, opt) {
    opt = opt || {}; const by = new Map();
    for (const b of buys || []) { if (!by.has(b.code)) by.set(b.code, []); by.get(b.code).push(b); }
    const groups = [...by.values()].map((l) => ({ code: l[0].code, name: l[0].name, close: l[0].close, hits: [...new Set(l.map((x) => x.sname))], sids: [...new Set(l.map((x) => x.sid).filter(Boolean))], qty0: Math.max(...l.map((x) => x.qtyShown)), held: !!(opt.held && opt.held.has(l[0].code)), av: (l.find((x) => x.av) || {}).av || null }))
      .map((g) => Object.assign(g, { draw: SM.drawOf ? SM.drawOf(opt.date || '', g.code) : 0 })).sort((a, b) => b.draw - a.draw || (a.code < b.code ? -1 : 1));
    if (opt.alloc) {
      const al = opt.alloc, buys2 = [], skip = []; let cash = al.cash, free = al.free;
      for (const g of groups) {
        const full = Math.floor(al.per / g.close), got = (al.bought && al.bought.get(g.code)) || 0; let qty = full, cut = '';
        const put = () => buys2.push({ code: g.code, name: g.name, close: g.close, hits: g.hits, sids: g.sids, qty, amt: qty * g.close, held: g.held, cut, av: g.av });
        if (got > 0) { if (got >= full * 0.9) qty = got; put(); continue; } /* 이미 산 후보: 목록에 남겨 ‘매수함’으로 보임(칸·현금은 보유분에서 이미 빠짐) */
        if (g.held) { skip.push({ name: g.name, reason: '이미 보유(한 종목 한 칸)' }); continue; }
        if (full < 1) { skip.push({ name: g.name, reason: '1주가 한 칸 금액보다 비쌈' }); continue; }
        if (free < 1) { skip.push({ name: g.name, reason: '빈 칸 없음' }); continue; }
        if (qty * g.close > cash) { qty = Math.floor(cash / g.close); cut = '남은 현금만큼'; if (qty < 1 || qty * g.close < al.per / 2) { skip.push({ name: g.name, reason: '남은 현금 부족' }); continue; } }
        free--; cash -= qty * g.close; put();
      }
      return { buys: buys2, skipped: skip, remaining: Math.round(cash), alloc: true, free };
    }
    let remaining = opt.budget > 0 ? Math.max(0, opt.budget - (opt.invested || 0)) : Infinity; const out = [], skipped = [];
    for (const g of groups) {
      let qty = g.qty0, cut = '';
      if (opt.per > 0 && qty * g.close > opt.per) { qty = Math.floor(opt.per / g.close); cut = '종목당 한도'; }
      if (qty * g.close > remaining) { qty = Math.floor(remaining / g.close); cut = '총 한도'; }
      if (qty < 1) { skipped.push({ name: g.name, reason: remaining < g.close ? '총 투자 한도 소진' : '한도 안에서 1주도 살 수 없음' }); continue; }
      remaining -= qty * g.close; out.push({ code: g.code, name: g.name, close: g.close, hits: g.hits, sids: g.sids, qty, amt: qty * g.close, held: g.held, cut, av: g.av });
    }
    return { buys: out, skipped, remaining: remaining === Infinity ? null : remaining };
  }
  const partQty = (qty, part) => { const q = Math.floor(qty * Math.min(100, Math.max(1, num(part, 50))) / 100); return q >= 1 && q < qty ? q : 0; };
  /* 매도 신호 → 실제로 팔 수량(백테스트·가상 계좌·모의 주문·화면이 모두 이것을 씀). take: 순번마다 [매수일, 팔 수량, 일부만이면 1] */
  function sellQtyOf(sg, lots) {
    const take = []; let qty = 0;
    for (const l of lots || []) { const h = ((sg && sg.signals) || []).filter((x) => x.lots === 'all' || (x.ref ? x.ref === l : (x.lots || []).includes(l.date))); if (!h.length) continue; const part = h.every((x) => x.part > 0), q = part ? h[0].part : l.qty; if (!(q > 0)) continue; qty += q; take.push(part ? [l.date, q, 1] : [l.date, q]); }
    return { qty: Math.round(qty * 1e6) / 1e6, take };
  }
  function exitSignalsAt(data, cfg, lots, asOfIdx) {
    if (data && data.c && asOfIdx != null && asOfIdx >= 0 && asOfIdx < data.c.length - 1) { data = truncData(data, asOfIdx + 1); lots = (lots || []).filter((l) => l.date <= data.d[asOfIdx]); }
    const n = data && data.c ? data.c.length : 0; if (!n || !lots || !lots.length) return null;
    const i = n - 1, c = data.c[i], ctx = {}, xExpr = exprOf(cfg.exits);
    const exitConds = exprLeaves(xExpr).filter((x) => COND_DEFS[x.type] && COND_DEFS[x.type].use !== 'entry');
    const stat = exitConds.filter((x) => !isDyn(x)), set = new Set(stat), dyn = (t) => exitConds.filter((x) => x.type === t);
    const qty = lots.reduce((a, l) => a + l.qty, 0), avg = lots.reduce((a, l) => a + l.qty * l.price, 0) / qty;
    const idxOf = (d) => { let k = 0; for (let j = 0; j < n; j++) { if (data.d[j] <= d) k = j; else break; } return k; };
    const signals = [], near = [], levels = { target: null, stop: null, trail: null, holdLeft: null, daysHeld: null };
    const lbl = (x) => (COND_DEFS[x.type] ? COND_DEFS[x.type].label : x.type);
    if (stat.length) {
      const arr = new Map(); for (const x of stat) arr.set(x, condArr(data, x, ctx));
      if (evalExpr(xExpr, (x) => arr.get(x)[i], set)) signals.push({ why: '신호 청산', text: '매도 조건식 충족', lots: 'all' });
    }
    for (const a of dyn('avgPct')) {
      const pc = num(a.pct, 10) / 100, lv = a.dir === 'down' ? avg * (1 - pc) : avg * (1 + pc);
      if (a.dir === 'down') { levels.stop = levels.stop == null ? lv : Math.max(levels.stop, lv); } else levels.target = levels.target == null ? lv : Math.min(levels.target, lv);
      if (a.dir === 'down' ? c <= lv : c >= lv) signals.push({ why: a.dir === 'down' ? '평단 손절' : '평단 목표', text: `평단 ${a.dir === 'down' ? '-' : '+'}${num(a.pct, 10)}% (${Math.round(lv).toLocaleString('en-US')}) 도달`, lots: 'all' });
      else if (Math.abs(c / lv - 1) < 0.03) near.push({ why: a.dir === 'down' ? '평단 손절' : '평단 목표', gap: (lv / c - 1) * 100 });
    }
    for (const l of lots) {
      const li = idxOf(l.date), ret = c / l.price - 1; let peak = l.price; for (let j = li; j <= i; j++) if (data.c[j] > peak) peak = data.c[j];
      const held = i - li; levels.daysHeld = Math.max(levels.daysHeld == null ? 0 : levels.daysHeld, held);
      const sg0 = signals.length, hit = (why, text) => signals.push({ why, text, lots: [l.date], ref: l });
      for (const x of dyn('tp')) { const lv = l.price * (1 + num(x.pct) / 100); levels.target = levels.target == null ? lv : Math.min(levels.target, lv); if (ret >= num(x.pct) / 100) hit('목표수익', `${l.date} 매수분 +${num(x.pct)}% 도달`); else if (Math.abs(c / lv - 1) < 0.03) near.push({ why: '목표수익', gap: (lv / c - 1) * 100 }); }
      for (const x of dyn('sl')) { const lv = l.price * (1 - num(x.pct) / 100); levels.stop = levels.stop == null ? lv : Math.max(levels.stop, lv); if (ret <= -num(x.pct) / 100) hit('손절', `${l.date} 매수분 -${num(x.pct)}% 도달`); else if (Math.abs(c / lv - 1) < 0.03) near.push({ why: '손절', gap: (lv / c - 1) * 100 }); }
      for (const x of dyn('trail')) { const lv = peak * (1 - num(x.pct) / 100); levels.trail = levels.trail == null ? lv : Math.max(levels.trail, lv); if (held > 0 && c <= lv) hit('트레일링', `${l.date} 매수분 고점 대비 -${num(x.pct)}% 이탈`); else if (Math.abs(c / lv - 1) < 0.03) near.push({ why: '트레일링', gap: (lv / c - 1) * 100 }); }
      for (const x of dyn('atrStop')) { const a = atrOf(data, Math.max(1, Math.floor(num(x.n, 14))), ctx), av = a[li] != null ? a[li] : a[i]; if (av == null) continue; const lv = l.price - num(x.k, 2) * av; levels.stop = levels.stop == null ? lv : Math.max(levels.stop, lv); if (c <= lv) hit('변동성 손절', `${l.date} 매수분 ATR×${num(x.k, 2)} 손절선 이탈`); else if (Math.abs(c / lv - 1) < 0.03) near.push({ why: '변동성 손절', gap: (lv / c - 1) * 100 }); }
      for (const x of dyn('atrTarget')) { const a = atrOf(data, Math.max(1, Math.floor(num(x.n, 14))), ctx), av = a[li] != null ? a[li] : a[i]; if (av == null) continue; const lv = l.price + num(x.k, 3) * av; levels.target = levels.target == null ? lv : Math.min(levels.target, lv); if (c >= lv) hit('변동성 목표', `${l.date} 매수분 ATR×${num(x.k, 3)} 목표 도달`); else if (Math.abs(c / lv - 1) < 0.03) near.push({ why: '변동성 목표', gap: (lv / c - 1) * 100 }); }
      for (const x of dyn('atrTrail')) { const av = atrOf(data, Math.max(1, Math.floor(num(x.n, 14))), ctx)[i]; if (av == null) continue; const lv = peak - num(x.k, 3) * av; levels.trail = levels.trail == null ? lv : Math.max(levels.trail, lv); if (held > 0 && c <= lv) hit('변동성 트레일링', `${l.date} 매수분 고점 − ATR×${num(x.k, 3)} 이탈`); else if (Math.abs(c / lv - 1) < 0.03) near.push({ why: '변동성 트레일링', gap: (lv / c - 1) * 100 }); }
      for (const x of dyn('holdDays')) { const left = num(x.n) - held, upNow = num(x.up, 0) > 0 && upTrendAt(data, x.up, i, ctx); levels.holdLeft = levels.holdLeft == null ? left : Math.min(levels.holdLeft, left); if (left <= 0 && upNow) { levels.upHold = true; } else if (left <= 0) hit('보유기간', `${l.date} 매수분 ${num(x.n)}거래일 보유 초과${num(x.up, 0) > 0 ? ' · 상승 추세 아님' : ''}`); else if (left <= 2) near.push({ why: '보유기간', left }); }
      /* 분할 익절은 엔진과 같게: 그 순번을 다 파는 신호가 없을 때만, 순번마다 한 번, 정한 비율의 주식 수만(1주 미만이거나 전부면 안 팖) */
      if (!l.partDone && signals.length === sg0 && !signals.some((x) => x.lots === 'all')) { const x = dyn('tpPart').find((y) => ret >= num(y.pct, 10) / 100), q = x ? partQty(l.qty, x.part) : 0; if (q) { hit('분할 익절', `${l.date} 매수분 +${num(x.pct, 10)}% 도달 — ${num(x.part, 50)}%만 먼저 매도`); signals[signals.length - 1].part = q; } }
    }
    return { asOf: data.d[i], close: c, avg, qty, signals, levels, near };
  }

  // 보유 종목의 ‘언제 파는지’ 한 줄: exitSignalsAt 결과 → {k: sell|near|hold, t}
  function exitPlan(r) {
    if (!r) return null; const c = r.close, lv = r.levels, w = (v) => Math.round(v).toLocaleString('en-US'), gap = (v) => { const g = (v / c - 1) * 100; return (g >= 0 ? '+' : '−') + Math.abs(g).toFixed(1) + '%'; };
    if (r.signals.length) { const part = r.signals.every((x) => x.why === '분할 익절'); return { k: 'sell', t: `매도 신호 · ${[...new Set(r.signals.map((x) => (x.why === '신호 청산' ? '전략 조건 충족' : x.why)))].join('·')}${part ? '(일부만)' : ''}`, why: r.signals[0].why }; }
    const out = [], st = [lv.stop, lv.trail].filter((v) => v != null && v < c), s = st.length ? Math.max(...st) : null;
    if (s != null) out.push(`손절선 ${w(s)}(${gap(s)})`); if (lv.target != null && lv.target > c) out.push(`목표 ${w(lv.target)}(${gap(lv.target)})`);
    if (lv.upHold) out.push('상승 추세가 꺾이면 매도'); else if (lv.holdLeft != null && lv.holdLeft > 0) out.push(`${lv.holdLeft}거래일 남음`);
    return { k: r.near.length ? 'near' : 'hold', t: out.join(' · ') || '매도 신호 없음 · 계속 보유' };
  }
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
    if (!data.hasVol && allConds.some((c) => ['vol', 'volRatio', 'volPrev', 'volChange', 'volMa', 'dropVol', 'volDry', 'flowPct'].includes(c.type) || (c.type === 'flow' && ['ratio'].includes(c.mode)))) errors.push('거래량 데이터가 없어 거래량 조건을 쓸 수 없습니다.');
    for (const c of allConds) {
      if (isFlowType(c)) {
        const who = flowWho(c);
        for (const w of who) if (!data[w]) errors.push(`${{ frgn: '외국인', inst: '기관', indiv: '개인' }[w]} 수급 데이터가 없습니다. 선택한 데이터에 수급이 합쳐져 있지 않습니다. 시뮬레이션 › 1. 데이터 불러오기에서 “자동 수집 시세·수급 불러오기” 또는 수급 파일로 먼저 합치세요.`);
      }
    }
    if (!data.earn && allConds.some((c) => c.type === 'opGrow')) errors.push('영업이익 자료가 없는 종목입니다(ETF·펀드, 자동 수집이 아닌 데이터 등). 영업이익 증가율 조건은 분기 실적이 수집된 종목에서만 쓸 수 있습니다.');
    if (allConds.some((c) => isMktType(c) && !mktAligned(data, c.idx))) errors.push('시장 지수 데이터가 없습니다. 자동 수집(수집 대상 반영 후 자료 수집)에서 코스피·코스닥 지수를 받은 뒤 쓸 수 있습니다.');
    if (!entryConds.length) errors.push('매수 조건을 1개 이상 추가하세요.');
    if (errors.length) return { error: [...new Set(errors)].join(' ') };

    const entrySet = new Set(entryConds), entryArr = new Map();
    for (const c of entryConds) if (!isDyn(c)) entryArr.set(c, condArr(data, c, ctx));
    const exitStaticConds = exitConds.filter((c) => !isDyn(c)), exitStaticSet = new Set(exitStaticConds), exitArr = new Map(); // 순번별·평단 조건(손절·목표 등)은 식 밖에서 따로 도달하면 매도
    for (const c of exitStaticConds) exitArr.set(c, condArr(data, c, ctx));
    const exitSig = Array.from({ length: n }, (_, i) => !!evalExpr(xExpr, (c) => exitArr.get(c)[i], exitStaticSet));
    const dyn = (t) => exitConds.filter((c) => c.type === t), ndC = dyn('nextDay')[0] || null;
    const tpC = dyn('tp'), slC = dyn('sl'), trC = dyn('trail'), hdC = dyn('holdDays'), apC = dyn('avgPct'), asC = dyn('atrStop'), atC = dyn('atrTrail'), agC = dyn('atrTarget'), tppC = dyn('tpPart');
    const atrAt = (x, i) => { const a = atrOf(data, Math.max(1, Math.floor(num(x.n, 14))), ctx)[i]; return a == null ? null : a; };

    const from = cfg.from || data.d[0], to = cfg.to || data.d[n - 1];
    const fillClose = cfg.fill === 'close';
    const qtyCfg = num(cfg.qty, 1);
    const maxInvest = num(cfg.maxInvest, 0);

    const open = [], trades = [], buys = [], sells = [], equity = [];
    let lastSignal = null; // 마지막 봉에서 매수 조건이 참인 규칙과 막힌 이유(보유 상태·한도 반영) — 날짜별 신호 ‘실제 매수 가능’ 판정용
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
    const slip = Math.max(0, num(cfg.slip, 0)) / 100; // 체결 슬리피지: 매수는 불리하게 높게, 매도는 낮게 체결된다고 가정(%)
    function execBuy(i, price, wc, base, rk) {
      price = price * (1 + slip);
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
    function execSell(lot, i, price, reason, wc, part) {
      if (part > 0 && part < lot.qty && open.includes(lot)) { const piece = Object.assign({}, lot, { qty: part, fee: lot.fee * part / lot.qty }); lot.fee -= piece.fee; lot.qty -= part; open.splice(open.indexOf(lot), 0, piece); lot = piece; } // 분할 매도: 그 순번의 일부만 떼어 팔고 나머지는 계속 보유
      price = price * (1 - slip);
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
        for (const o of orders) { if (o.t === 'buy') execBuy(i, data.o[i], o.wc, o.qty, o.rule); else execSell(o.lot, i, data.o[i], o.why, o.wc, o.part); }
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
            else if ((wcond = asC.find((x) => { const a = atrAt(x, l.idx) != null ? atrAt(x, l.idx) : atrAt(x, i); /* 매수일 ATR(자료가 짧아 없으면 오늘 ATR) */ return a != null && c <= l.price - num(x.k, 2) * a; }))) why = '변동성 손절';
            else if ((wcond = agC.find((x) => { const a = atrAt(x, l.idx) != null ? atrAt(x, l.idx) : atrAt(x, i); /* 매수일 ATR(자료가 짧아 없으면 오늘 ATR) */ return a != null && c >= l.price + num(x.k, 3) * a; }))) why = '변동성 목표';
            else if ((wcond = atC.find((x) => { const a = atrAt(x, i); return l.idx < i && a != null && c <= l.peak - num(x.k, 3) * a; }))) why = '변동성 트레일링';
            else if ((wcond = hdC.find((x) => i - l.idx >= num(x.n) && !(num(x.up, 0) > 0 && upTrendAt(data, x.up, i, ctx))))) why = '보유기간';
            if (why) sellOrders.push({ t: 'sell', lot: l, why, wc: [Object.assign({}, wcond)] });
            else if (!l.partDone && (wcond = tppC.find((x) => ret >= num(x.pct, 10) / 100))) { const q = partQty(l.qty, wcond.part); if (q) { l.partDone = true; l.partAt = i; sellOrders.push({ t: 'sell', lot: l, why: '분할 익절', part: q, wc: [Object.assign({}, wcond)] }); } }
          }
        }
      }
      const pendBuys = pending.filter((o) => o.t === 'buy').length;
      const leafOn = (cd) => (entryArr.has(cd) ? entryArr.get(cd)[i] : entryDyn(cd, i));
      const holdNow = open.length - sellOrders.filter((o) => !o.part).length + pendBuys > 0; // 쉬는 날 규칙: 보유가 없을 때는 마지막 청산 뒤 cooldown일(공통), 보유 중에는 그 규칙의 마지막 매수 뒤 minGap일이 지나야 매수
      const alive = (k) => open.filter((l) => (l.rule || 0) === k && !sellOrders.some((o) => o.lot === l && !o.part)).length + pending.filter((o) => o.t === 'buy' && (o.rule || 0) === k).length;
      const okRule = (r) => !(cfg.oneSlot && open.length + pendBuys > 0) /* 한 종목 한 칸(가상 계좌 대조용): 종가에 들고 있으면 내일 팔 종목이라도 새로 사지 않음 */ && !(r.minGap > 0 && holdNow && i - r.last < r.minGap) && (r.maxLots <= 0 || alive(r.k) < r.maxLots);
      const leafFor = (r) => (!r.trigLeaf ? leafOn : (cd) => (cd.type === 'volBreak' || cd.type === 'oops' ? entryArr.get(cd)[i] : entryArr.has(cd) ? (i > 0 ? entryArr.get(cd)[i - 1] : false) : entryDyn(cd, i))); // 돌파 규칙: 돌파 조건만 오늘 값, 나머지 정적 조건은 전일 값(미래 정보 방지)
      const hit = rules.filter((r) => !!evalExpr(r.expr, leafFor(r), entrySet) && okRule(r)), sig = hit.length > 0, ruleQty = sig ? Math.max(...hit.map((r) => r.qty)) : 0, winners = hit.filter((r) => r.qty === ruleQty);
      const rest = cooldown > 0 && !holdNow && i - lastCloseIdx < cooldown;
      const canBuy = sig && !sellAll && !rest;
      if (i === n - 1 || data.d[i + 1] > to) { // 마지막 봉: 다음 거래일에 실제로 살 수 있는지
        lastSignal = { i, date: data.d[i], held: open.length, sellAll, rest: !!rest, invested: invested(), maxInvest, rules: rules.filter((r) => !!evalExpr(r.expr, leafFor(r), entrySet)).map((r) => {
          const why = [], q = buyQty(c, r.qty, r.k);
          if (r.minGap > 0 && holdNow && i - r.last < r.minGap) why.push('매수 간격');
          if (r.maxLots > 0 && alive(r.k) >= r.maxLots) why.push('최대 매수 횟수');
          if (!(q > 0)) why.push('수량 0'); else if (maxInvest > 0 && invested() + q * c * (1 + rates.buyFee / 100) > maxInvest) why.push('최대 투입금');
          return { k: r.k, qty: q, trig: !!(r.trigLeaf && entryArr.get(r.trigLeaf)[i]), why };
        }) };
      }
      const orders = sellOrders.slice(); let trigBuy = null;
      if (canBuy) {
        const w0 = winners[0], bo = { t: 'buy', qty: ruleQty, rule: w0.k, wc: [...new Set([].concat(...winners.map((r) => r.leaves)))].filter(leafFor(w0)).map((cd) => Object.assign({}, cd)) };
        if (w0.trigLeaf && entryArr.get(w0.trigLeaf)[i]) trigBuy = bo; else orders.push(bo); // 돌파 조건이 참이면 장중 돌파 가격에 바로 체결, 그렇지 않으면(다른 가지로 참) 기존 방식
      }
      if (fillClose) { for (const o of orders) { if (o.t === 'buy') execBuy(i, c, o.wc, o.qty, o.rule); else execSell(o.lot, i, c, o.why, o.wc, o.part); } }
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
      cycles, openCycle, cycleStats, cfg, trades, buys, sells, equity, startIdx, endIdx, lastSignal, openLots: open.map((l) => Object.assign({ date: l.date, price: l.price, qty: l.qty, fee: l.fee }, l.partDone && (fillClose || l.partAt < endIdx) ? { partDone: true } : {})), lastClose: lastC, lastDate: data.d[endIdx],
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
    if (!data.hasVol && leaves.some((c) => ['vol', 'volRatio', 'volPrev', 'volChange', 'volMa', 'dropVol', 'volDry', 'flowPct'].includes(c.type))) errors.push('거래량 데이터가 없습니다.');
    if (!data.earn && leaves.some((c) => c.type === 'opGrow')) errors.push('영업이익 자료가 없는 종목입니다.');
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
    const c = blankCfg(); Object.assign(c, { qtyMode: 'amount', qty: 200000, growth: 1, maxLots: 4, maxInvest: 2000000, cooldown: 0, minGap: 3, fill: 'nextOpen' }, spec.set || {}); c.qty = Math.round(c.qty * BUDGET_K); c.maxInvest = Math.round(c.maxInvest * BUDGET_K); // 수량은 금액(원) 단위: 주가가 다른 종목에서도 투입이 균일 · 종목당 사용 가능 금액 500만 원(예전 200만 원의 2.5배)
    const side = (op, list) => { const items = list.map((x) => mkLeaf(x[0], x[1])); return { mode: op, conds: items.slice(), expr: { op, items } }; };
    c.entries = side(spec.eop || 'AND', spec.entries || []); c.exits = side('OR', spec.exits);
    if (spec.orGroups) { const items = spec.orGroups.map((g) => ({ op: 'AND', items: g.map((x) => mkLeaf(x[0], x[1])) })); c.entries = { mode: 'OR', conds: exprLeaves({ items }), expr: { op: 'OR', items } }; } // 조건 묶음 여러 개를 OR로(어느 한 묶음이라도 참이면 매수)
    c.rules = (spec.rules || []).map((r) => Object.assign({ qty: Math.round(r.qty * BUDGET_K), growth: r.growth != null ? r.growth : 1, maxLots: r.maxLots != null ? r.maxLots : c.maxLots, minGap: r.minGap != null ? r.minGap : c.minGap }, side('AND', r.conds))); // 규칙마다 배수·최대 횟수·간격(지정 없으면 기본 규칙과 같게)
    return c;
  }
  /* 한국전력(2016-11~2026-11) 5,184개 조합 탐색(앞 2016~2022 / 뒤 2023~2026 분할) 뒤, 두 구간 모두 이익이고 값을 조금 바꿔도 크게 무너지지 않는 것 중심으로 고른 5개 + 볼린저 하단의 ‘합친 고정’ 버전.
     수량은 금액 단위(기본 20만 원, 깊은 하락 규칙 60만 원, 최대 투입금 200만 원). 앞 구간 순위와 뒤 구간 순위의 상관은 −0.38이라 과거 1등이 앞으로도 1등일 근거는 없음 */
  const BUDGET_K = 2.5; // 종목당 총 사용 가능 금액 500만 원 = 예전 기준(200만 원)의 2.5배
  const UPC = ['candle', { dir: 'up', pct: 1, within: 3 }], VUP = ['volPrev', { x: 1 }];
  const gapB = (n, pct) => ['maGap', { ma: 'sma', n, dir: 'below', pct }];
  const BBL = ['bb', { n: 20, k: 2, band: 'lower', basis: 'close' }];
  const MKT = ['mkt', { idx: 'KOSPI', ma: 'sma', n: 120, dir: 'above' }], P120 = ['priceMa', { n: 120, dir: 'above' }]; // 시장 국면 필터: 코스피·종목이 120일선 위
  const UPC05 = ['candle', { dir: 'up', pct: 0.5, within: 3 }], BBL15 = ['bb', { n: 20, k: 1.5, band: 'lower', basis: 'close' }], R60 = ['priceMa', { n: 60, dir: 'above' }];
  const SWX = (sl, tp) => [['avgPct', { dir: 'down', pct: sl }], ['avgPct', { dir: 'up', pct: tp }], ['holdDays', { n: 5 }]];
  const OPT = '자동 수집 14종목에서 앞 70% 구간으로 값을 고른 뒤 뒤 30% 구간으로 확인한 최적화 결과(뒤 구간 결과도 보고 고른 것이라 완전한 검증은 아님).';
  const EXAMPLES = [
    { id: 'fl-trend', when: '외국인·기관이 함께 사거나, 한쪽이 사고 개인이 팔 때(상승장에서만)', name: '수급 매매 · 외국인·기관 동반 순매수 또는 한쪽 순매수 + 개인 순매도 (추세장) → ATR 트레일링·최대 40거래일', note: '내 수급 규칙: 최근 10거래일 ① 외국인과 기관 순매수 합이 모두 양수이면 산다, ② 외국인이나 기관 한쪽만 양수이면 개인 순매수 합이 음수(개인이 팔 때)일 때만 산다. 여기에 종목 종가와 코스피가 120일선 위일 때만(상승장) 20만 원 매수(한 번에 1회), 보유 중 고점에서 ATR(14일)×3 내려오면 매도, 최대 40거래일. 수급 기간 5·10·20·60일 × 필터 3가지 × 청산 7가지 = 84개 조합을 37종목(앞/뒤 구간·홀/짝 종목 네 시험 최저값)으로만 고른 뒤, 처음 보는 310종목으로 한 번 채점했습니다(슬리피지 0.2%): 37종목 30% → 310종목 36%(앞 70% 26%·뒤 30% 54%, 90% 범위 32~41%), 이익 종목 78%, 종목당 연 3.1회, 승률 38%(작게 여러 번 지고 크게 몇 번 이기는 구조). 필터 없이 규칙만 쓰면 아래 ‘규칙 그대로’ 전략입니다.',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, orGroups: [[['flowSum', { who: 'frgn', dir: 'buy', n: 10, v: 1 }], ['flowSum', { who: 'inst', dir: 'buy', n: 10, v: 1 }], P120, MKT], [['flowSum', { who: 'frgn', dir: 'buy', n: 10, v: 1 }], ['flowSum', { who: 'indiv', dir: 'sell', n: 10, v: 1 }], P120, MKT], [['flowSum', { who: 'inst', dir: 'buy', n: 10, v: 1 }], ['flowSum', { who: 'indiv', dir: 'sell', n: 10, v: 1 }], P120, MKT]], exits: [['atrTrail', { n: 14, k: 3 }], ['holdDays', { n: 40 }]] } },
    { id: 'fl-knee', when: '수급이 들어오는 종목을 무릎(고점에서 충분히 빠진 뒤 바닥에서 막 올라선 자리)에서 살 때', name: '수급 매매 · 무릎 — 수급 규칙 + 60일 고점 −10% + 20일 저점 +10% (추세장) → ATR 트레일링·최대 40거래일', note: '수급 규칙(최근 10거래일 외국인·기관 모두 순매수, 또는 한쪽 순매수 + 개인 순매도)에 ‘무릎’ 조건을 더했습니다: 종가가 60일 고점보다 10% 이상 낮고(싼 자리), 20일 저점보다 10% 이상 올라와 있을 때(바닥에서 반등 시작). 종목 종가·코스피가 120일선 위일 때만 20만 원 매수(한 번에 1회), 고점에서 ATR(14일)×3 내려오면 매도, 최대 40거래일. 처음 보는 310종목을 반으로 나눠 한쪽(155종목)에서 900개 조합을 빔 탐색해 고르고, 다른 쪽 155종목으로 한 번 확인했습니다(슬리피지 0.2%): 기본 수급 매매 36% → 55%(90% 범위 43~68%, 앞 70% 41%·뒤 30% 74%), 내 37종목에서도 30% → 55%. 종목당 연 1.4회, 승률 38%. 탐색 1위 조합(20일 신고가 돌파 등을 더한 것)은 확인 쪽에서 95%였지만 종목당 연 0.2회로 너무 드물고 범위(46~145%)가 넓어 넣지 않았고, 조건을 4개 넘게 쌓은 조합은 확인 쪽에서 무너졌습니다(87% → 46%).',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, orGroups: [[['flowSum', { who: 'frgn', dir: 'buy', n: 10, v: 1 }], ['flowSum', { who: 'inst', dir: 'buy', n: 10, v: 1 }], P120, MKT, ['fromHigh', { n: 60, pct: 10 }], ['fromLow', { n: 20, pct: 10 }]], [['flowSum', { who: 'frgn', dir: 'buy', n: 10, v: 1 }], ['flowSum', { who: 'indiv', dir: 'sell', n: 10, v: 1 }], P120, MKT, ['fromHigh', { n: 60, pct: 10 }], ['fromLow', { n: 20, pct: 10 }]], [['flowSum', { who: 'inst', dir: 'buy', n: 10, v: 1 }], ['flowSum', { who: 'indiv', dir: 'sell', n: 10, v: 1 }], P120, MKT, ['fromHigh', { n: 60, pct: 10 }], ['fromLow', { n: 20, pct: 10 }]]], exits: [['atrTrail', { n: 14, k: 3 }], ['holdDays', { n: 40 }]] } },
    { id: 'fl-pure', when: '시장 상황과 상관없이 내 수급 규칙만으로(매매가 더 잦음)', name: '수급 매매 · 규칙 그대로(외국인·기관 동반 또는 한쪽 + 개인 순매도) → ATR 트레일링·최대 40거래일', note: '내 수급 규칙을 필터 없이 그대로 쓴 것: 최근 10거래일 외국인·기관 순매수 합이 모두 양수이거나, 한쪽만 양수이고 개인 순매수 합이 음수이면 20만 원 매수(한 번에 1회), 보유 중 고점에서 ATR(14일)×3 내려오면 매도, 최대 40거래일. 처음 보는 310종목(슬리피지 0.2%): 연환산 26%(앞 70% 19%·뒤 30% 41%, 90% 범위 23~28%), 이익 종목 82%로 넓게 통했고 종목당 연 6.6회로 매매가 잦습니다(37종목에서는 18%). 하락장에서도 사므로 위 ‘추세장’ 전략보다 수익률은 낮습니다.',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, orGroups: [[['flowSum', { who: 'frgn', dir: 'buy', n: 10, v: 1 }], ['flowSum', { who: 'inst', dir: 'buy', n: 10, v: 1 }]], [['flowSum', { who: 'frgn', dir: 'buy', n: 10, v: 1 }], ['flowSum', { who: 'indiv', dir: 'sell', n: 10, v: 1 }]], [['flowSum', { who: 'inst', dir: 'buy', n: 10, v: 1 }], ['flowSum', { who: 'indiv', dir: 'sell', n: 10, v: 1 }]]], exits: [['atrTrail', { n: 14, k: 3 }], ['holdDays', { n: 40 }]] } },
    { id: 'bb-mid', when: '상승장에서 밴드 아래로 잠깐 눌린 뒤 평균(20일선)으로 되돌아오는 흐름을 노릴 때, 이익을 짧게 챙기고 싶을 때', name: '볼린저(10일 1배) 하단 + 양봉 (추세장) → 20일선 회귀 시 매도', note: '종목 종가가 200일선 위, 코스피가 120일선 위일 때 종가가 10일 볼린저 하단(1배) 아래이고 0.5% 이상 양봉이면 20만 원 매수(3거래일 간격으로 최대 3회). 종가가 20일선 위로 올라오면(평균 회귀) 매도하고, 안 오르면 40거래일 뒤 매도합니다(손절 없음). 2026-11 볼린저 4,424개 조합(밴드 길이 10~30일·폭 1~2.5배·필터·청산) 탐색에서, 이웃 값(15·20일 밴드)도 비슷하게 나온 영역의 중심값입니다. 앞 37%·뒤 71%·홀수 94%·짝수 48%(연환산, 슬리피지 0.2%), 승률 69%로 높고 종목당 연 1.1회 매수, 이익 종목 25/30, 가장 오래 보유 60일. 약점: 앞 구간(2016~2023)은 37%로 낮고 뒤 구간이 높아 최근 장세에 유리했으며, 밴드를 2배 이상 넓히면 매수가 거의 없고 수익도 약해집니다(볼린저 2.5배 이상은 손실).',
      spec: { set: { qty: 200000, maxLots: 3, minGap: 3 }, entries: [['priceMa', { n: 200, dir: 'above' }], MKT, ['bb', { n: 10, k: 1, band: 'lower', basis: 'close' }], ['candle', { dir: 'up', pct: 0.5 }]], exits: [['maGap', { ma: 'sma', n: 20, dir: 'above', pct: 0 }], ['holdDays', { n: 40 }]] } },
    { id: 'bb-sq', when: '코스피·코스닥이 모두 상승장이고, 바닥에서 이미 올라온 종목의 밴드가 좁아졌다가 20일 신고가로 올라설 때(추세 추종, 손절 있음)', name: '볼린저 수축(밴드폭 12% 이하) + 20일 신고가 돌파 (코스피·코스닥 상승장) → ATR 트레일링·손절 −8%·최대 40거래일', note: '종목 종가가 200일선 위, 코스피와 코스닥이 모두 120일선 위, 종가가 60일 저점보다 15% 이상 올라와 있고(바닥 매수 아님), 볼린저(10일·1.5배) 밴드폭이 12% 이하로 좁아진 상태에서 20일 신고가를 넘으면 20만 원 매수(한 번에 1회). 평단 −8% 손절, 보유 중 고점에서 ATR(14일)×3 만큼 내려오면 매도(변동성 트레일링), 최대 40거래일. 처음 보는 310종목 검증(2026-12)에서 ‘20거래일 고정 청산’을 이 방식으로 바꾸면 25%→34%(앞 구간 15%→26%)로 좋아져 바꿨습니다(37종목에서는 52%→46%로 낮아짐 — 더 넓은 자료를 믿었습니다). 2026-11 재최적화: 34종목(10년치가 있는 종목) 중 10종목을 떼어 두고 24종목의 앞 70% 기간에서만 조건을 1,867개 조합으로 빔 탐색했습니다. 조건을 7개까지 쌓은 ‘최적’ 조합은 학습 구간에서 최저 2%→67%로 좋아졌지만 떼어 둔 10종목에서는 40%→5%, 뒤 30% 기간은 72%→36%로 무너져(과최적화) 버렸고, 한 단계 변경 48개 중 학습·떼어 둔 종목·뒤 30% 모두에서 좋아진 두 가지(코스닥 120일선 위, 60일 저점 +15%)만 넣었습니다. 결과(연환산, 슬리피지 0.2%): 떼어 둔 10종목 40%→54%, 34종목 뒤 30% 72%→79%, 34종목 전체 39%→46%, 학습 구간 최저 2%→10%. 종목당 연 0.9회, 승률 44%, 가장 오래 보유 41일. 주의: 두 가지를 고를 때 떼어 둔 자료도 봤으므로 완전한 검증은 아니며, 2016~2019년 구간은 여전히 약합니다(10%).',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['priceMa', { n: 200, dir: 'above' }], MKT, ['mkt', { idx: 'KOSDAQ', ma: 'sma', n: 120, dir: 'above' }], ['fromLow', { n: 60, pct: 15 }], ['bbWidth', { n: 10, k: 1.5, op: 'lte', v: 12 }], ['breakout', { n: 20, dir: 'high' }]], exits: [['atrTrail', { n: 14, k: 3 }], ['avgPct', { dir: 'down', pct: 8 }], ['holdDays', { n: 40 }]] } },
    { id: 'wp-ret2', when: '내 원칙대로 — 싸게 사서(무릎) 어깨에서 팔고, 외국인 수급이 받쳐 주는 종목만', name: '원칙 매매 · 2일 −3% + 싼 자리 + 외국인 순매수 → 60일 고점 근처(어깨) 또는 20거래일', note: '네 가지 원칙을 모두 건 전략: ① 싸게 — 2일 전보다 3% 이상 내리고 60일 고점 대비 10% 이상 빠진 자리(무릎) ② 외국인 누적 순매수가 상승곡선 — 최근 20일 외국인 순매수 합이 양수 ③ 헤드앤숄더 천장형이 아님 ④ 불타기 없음(내릴 때만 매수, 종목·코스피 120일선 위의 상승장에서만) → 20만 원씩 최대 3회, 60일 고점의 5% 안까지 오르면(어깨) 또는 20거래일 뒤 매도(손절 없음). 같은 계열 20개 조합 모두 앞·뒤·홀수·짝수 종목 네 시험에서 이익이었고 이 값은 앞 53%·뒤 59%·홀수 60%·짝수 58%(연환산, 슬리피지 0.2%), 종목당 연 1.2회 매수, 승률 63%, 이익 종목 25/29, 가장 오래 보유 36일. 약점: 조건이 많아 매수가 적습니다(종목 14개면 월 1~2회).',
      spec: { set: { qty: 200000, maxLots: 3, minGap: 3 }, entries: [P120, MKT, ['retN', { n: 2, op: 'lte', v: -3 }], ['fromHigh', { n: 60, pct: 10 }], ['flowSum', { who: 'frgn', dir: 'buy', n: 20, v: 1 }], ['hsFree', { n: 120 }]], exits: [['nearHigh', { n: 60, pct: 5 }], ['holdDays', { n: 20 }]] } },
    { id: 'wp-rsi2', when: '내 원칙대로 — 과매도 눌림을 사되 싼 자리·수급·헤드앤숄더를 확인할 때', name: '원칙 매매 · RSI(2) 30 이하 + 당일 −1% + 싼 자리 + 수급 → 20거래일 보유', note: '① 싸게 — RSI(2) 30 이하이고 그날 1% 이상 하락, 60일 고점 대비 10% 이상 빠진 자리 ② 수급 — 최근 60일 외국인+기관 순매수 합이 양수 ③ 헤드앤숄더 천장형이 아님 ④ 불타기 없음(종목 150일선·코스피 120일선 위 상승장에서 눌림만 매수) → 20만 원씩 최대 3회, 20거래일 뒤 매도(손절·목표 없음). 앞 48%·뒤 51%·홀수 52%·짝수 50%(연환산, 슬리피지 0.2%)로 네 시험이 가장 고르고 종목당 연 1.7회 매수, 승률 54%, 이익 종목 24/29, 가장 오래 보유 약 58일(거래정지·연휴 포함).',
      spec: { set: { qty: 200000, maxLots: 3, minGap: 3 }, entries: [['priceMa', { n: 150, dir: 'above' }], MKT, ['rsi', { n: 2, op: 'lte', v: 30 }], ['change', { op: 'lte', v: -1 }], ['fromHigh', { n: 60, pct: 10 }], ['flowSum', { who: 'combo', dir: 'buy', n: 60, v: 1 }], ['hsFree', { n: 120 }]], exits: [['holdDays', { n: 20 }]] } },
    { id: 'wp-bb10', when: '내 원칙대로 — 단기 낙폭(볼린저 하단)을 싼 자리·수급 확인 후 살 때(거래 적음)', name: '원칙 매매 · 볼린저(10일 1.5배) 하단 + 싼 자리 + 수급 → 20거래일 보유', note: '① 싸게 — 10일 볼린저 하단(1.5배) 아래이고 60일 고점 대비 10% 이상 빠진 자리 ② 수급 — 최근 60일 외국인+기관 순매수 합이 양수 ③ 헤드앤숄더 천장형이 아님 ④ 불타기 없음(종목·코스피 120일선 위) → 20만 원씩 최대 2회, 20거래일 뒤 매도. 앞 44%·뒤 70%·홀수 55%·짝수 84%(연환산, 슬리피지 0.2%), 종목당 연 0.9회 매수, 승률 54%, 이익 종목 25/28. 매수가 가장 적어 표본이 작으니 다른 원칙 전략과 함께 쓰세요.',
      spec: { set: { qty: 200000, maxLots: 2, minGap: 3 }, entries: [P120, MKT, ['bb', { n: 10, k: 1.5, band: 'lower', basis: 'close' }], ['fromHigh', { n: 60, pct: 10 }], ['flowSum', { who: 'combo', dir: 'buy', n: 60, v: 1 }], ['hsFree', { n: 120 }]], exits: [['holdDays', { n: 20 }]] } },
    { id: 'tr-ens', when: '추세가 살아 있는 장에서 볼린저 하단 이탈이나 급락 눌림이 나올 때(종합형)', name: '추세장 눌림 종합 · 볼린저(10일 1.5배) 하단 또는 10일 −8% → 10거래일 보유', note: '종목 종가와 코스피가 모두 120일선 위일 때, ① 10일 볼린저 하단(1.5배) 이탈 또는 ② 10일간 8% 이상 하락 중 하나가 나오면 20만 원 매수(한 번에 1회)하고 10거래일 뒤 청산합니다(손절·목표 없음, 시간으로만 정리). 2026-11 전 종목 7,000여 개 조합 탐색에서 앞·뒤 구간, 홀수·짝수 종목 모두 이익인 조합들이 몰려 있는 영역(필터 + 눌림 + 10~15거래일 보유)의 중심값입니다. 시험값(연환산=투입한 돈이 묶인 기간 기준, 슬리피지 0.2%): 앞 70% 45%·뒤 30% 56%, 홀수 종목 72%·짝수 종목 40%, 슬리피지를 0.4%로 올려도 40%. 약점: 2020~21년·2025~26년 상승장에 이익이 몰려 있고(2018·2019·2022년은 거의 0), 코스피가 120일선 아래인 하락장에서는 사지 않아 쉬는 기간이 깁니다.',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, orGroups: [[P120, MKT, ['bb', { n: 10, k: 1.5, band: 'lower', basis: 'close' }]], [P120, MKT, ['retN', { n: 10, op: 'lte', v: -8 }]]], exits: [['holdDays', { n: 10 }]] } },
    { id: 'fq-rsi3', when: '여러 종목에 걸어 두고 자주(14종목이면 월 5회 안팎) 매매하고 싶을 때, 상승장 위주', name: '잦은 매매 · RSI(3) 35 이하 + 당일 −1% (추세장) → 15거래일 보유', note: '종목 종가가 200일선 위, 코스피가 120일선 위일 때 RSI(3)가 35 이하이고 그날 1% 이상 하락하면 20만 원 매수(3거래일 간격으로 최대 3회), 매수분마다 15거래일 뒤 매도(손절·목표 없음). 2026-11 잦은 매매 탐색(종목당 연 4회 이상 + 보유 2달 이내, 약 1만 6천 개 조합)에서 고른 것으로, 이웃 값 432개 조합이 모두 앞 70%·뒤 30%·홀수·짝수 종목 네 시험에서 이익이었습니다. 이 값: 앞 41%·뒤 41%·홀수 42%·짝수 41%(연환산, 슬리피지 0.2%), 종목당 연 4.5회 매수, 승률 52%, 이익 종목 28/32, 가장 오래 보유 32일, 슬리피지 0.4%에서도 34%. 연도별로 2022년만 소폭 손실(−4만 원)이고, 코스피가 120일선 아래인 기간에는 사지 않아 매수가 없는 달이 약 3분의 1입니다. 아래 ‘2일 −3%’ 전략과 같은 날 같은 종목 매수가 30% 겹칩니다.',
      spec: { set: { qty: 200000, maxLots: 3, minGap: 3 }, entries: [['priceMa', { n: 200, dir: 'above' }], MKT, ['rsi', { n: 3, op: 'lte', v: 35 }], ['change', { op: 'lte', v: -1 }]], exits: [['holdDays', { n: 15 }]] } },
    { id: 'fq-ret2', when: '여러 종목에 걸어 두고 자주 매매하되, 반등이 크면 일찍 이익을 챙기고 싶을 때', name: '잦은 매매 · 2일 −3% 하락 (추세장) → 목표 +12% 또는 20거래일', note: '종목 종가와 코스피가 모두 120일선 위일 때 2일 전보다 3% 이상 내려 있으면 20만 원 매수(3거래일 간격으로 최대 3회), 평단 +12%에 닿거나 매수분마다 20거래일이 지나면 매도(손절 없음). 이웃 값 1,080개 조합이 모두 네 시험에서 이익이었고, 이 값은 앞 40%·뒤 40%·홀수 40%·짝수 40%(연환산, 슬리피지 0.2%)로 가장 고르게 나왔습니다. 종목당 연 4.1회 매수, 승률 54%, 이익 종목 28/33, 가장 오래 보유 39일, 슬리피지 0.4%에서도 34%. 2022년만 소폭 손실(−9만 원), 매수가 없는 달 약 3분의 1. 비교: 종목당 월 5회(연 60회) 수준으로 자주 사고파는 조합은 792개 모두 비용 때문에 손실이었습니다(연환산 −40~−50%).',
      spec: { set: { qty: 200000, maxLots: 3, minGap: 3 }, entries: [P120, MKT, ['retN', { n: 2, op: 'lte', v: -3 }]], exits: [['avgPct', { dir: 'up', pct: 12 }], ['holdDays', { n: 20 }]] } },
    { id: 'tr-rsi4', when: '추세가 살아 있는 장에서 짧은 과매도 되돌림을 노릴 때', name: '추세장 눌림 · RSI(4) 30 이하 → 10거래일 보유', note: '종목 종가와 코스피가 모두 120일선 위일 때 RSI(4)가 30 이하이면 20만 원 매수(한 번에 1회), 10거래일 뒤 청산(손절·목표 없음). 전 종목 탐색(1,920개 조합 중 95%가 앞·뒤 구간 모두 이익)에서 RSI 기간 2~4·기준 25~30, 보유 10~20일, 코스피 120·200일선 필터 영역이 고르게 좋았고 그 중심값입니다. 시험값(연환산, 슬리피지 0.2%): 앞 70% 40%·뒤 30% 48%, 홀수 54%·짝수 42%, 이익 종목 25/31, 슬리피지 0.4%에서도 34%. 필터를 코스피 60일선으로 짧게 하면 효과가 사라집니다.',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [P120, MKT, ['rsi', { n: 4, op: 'lte', v: 30 }]], exits: [['holdDays', { n: 10 }]] } },
    { id: 'tr-bb10', when: '추세가 살아 있는 장에서 단기 낙폭(볼린저 하단)을 노릴 때', name: '추세장 눌림 · 볼린저(10일 1.5배) 하단 → 15거래일 보유', note: '종목 종가와 코스피가 모두 120일선 위일 때 종가가 10일 볼린저 하단(1.5배) 아래이면 20만 원 매수(한 번에 1회), 15거래일 뒤 청산(손절·목표 없음). 앞 70% 41%·뒤 30% 41%, 홀수 40%·짝수 41%로 구간·종목 어느 쪽으로 나눠도 같은 크기(연환산, 슬리피지 0.2%)였던 가장 고른 조합입니다. 이익 종목 24/31, 슬리피지 0.4%에서 35%.',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [P120, MKT, ['bb', { n: 10, k: 1.5, band: 'lower', basis: 'close' }]], exits: [['holdDays', { n: 15 }]] } },
    { id: 'tr-ret7', when: '추세가 살아 있는 종목이 일주일 안에 크게 빠졌을 때(거래가 적음)', name: '추세장 급락 · 7일 −8% → 10거래일 보유', note: '종목 종가가 200일선 위, 코스피가 120일선 위일 때 7일 전보다 8% 이상 하락하면 20만 원 매수(한 번에 1회), 10거래일 뒤 청산(손절·목표 없음). 연환산 수익률이 가장 높게(앞 70% 54%·뒤 30% 63%, 홀수 58%·짝수 69%) 나왔지만 거래가 연 30회 안팎(37종목 합)이라 표본이 적고 이익 종목은 19/29입니다. 이웃 값(−5%, −10%, 5·10일)에서는 효과가 줄어드는 편이라 다른 눌림 전략과 나눠 쓰길 권합니다.',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['priceMa', { n: 200, dir: 'above' }], MKT, ['retN', { n: 7, op: 'lte', v: -8 }]], exits: [['holdDays', { n: 10 }]] } },
    { id: 'bo-20', when: '코스피가 강한 장에서 이미 오르는 종목의 신고가 돌파를 노릴 때', name: '추세장 돌파 · 20일 신고가 + 거래량 1.5배 → 20거래일 보유 · 손절 −15%', note: '종목 종가와 코스피가 모두 120일선 위일 때 20일 신고가를 거래량이 20일 평균의 1.5배 이상으로 돌파하면 20만 원 매수(한 번에 1회), 평단 −15% 손절 또는 20거래일 보유 뒤 청산(처음 40거래일에서 2달 상한에 맞춰 20으로 줄임). 눌림 전략과 반대 성격(추세 추종)이라 함께 쓰면 분산이 됩니다. 시험값(연환산, 슬리피지 0.2%): 앞 70% 43%·뒤 30% 38%, 홀수 46%·짝수 30%. 손절 폭이 넓어 최대 손실폭이 큰 편(37종목 합 −218만 원, 눌림 전략의 약 2배)입니다.',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [P120, MKT, ['breakout', { n: 20, dir: 'high' }], ['volRatio', { n: 20, x: 1.5 }]], exits: [['holdDays', { n: 40 }], ['avgPct', { dir: 'down', pct: 15 }]] } },
    { id: 'k-bb', when: '횡보·완만한 하락장에서 짧은 반등을 노릴 때', name: '볼린저 하단 + 양봉 → 20일선 +8% · 추세장', note: '종가가 볼린저 하단(1.5배) 아래 + 3일 안 0.5% 이상 양봉이면 20만 원, 60일선보다 25% 이상 아래면 60만 원. 20일선보다 8% 위로 올라오면 매도, 최대 투입금 200만 원. 1단계는 종목 종가와 코스피가 모두 120일선 위일 때만 삽니다(하락장에서 못 팔고 묶이는 매수를 줄임). 더 크게 빠졌을 때 사는 2단계에는 이 조건이 없어, 하락장에서도 사고 첫 매수가 2단계일 수도 있습니다(시험 성적에 포함). 2026-11 재시험(37종목·슬리피지 0.2%·연환산 수익률=투입한 돈이 묶여 있던 기간 기준): 앞 70% 18%→53%, 뒤 30% 39%→59%, 최대 손실폭(37종목 합) -788만→-572만, 끝까지 못 판 매수 77→21건(뒤 30% 구간)' + ' 이전(볼린저 2배·+6%)보다 앞·뒤 구간 모두 수익이 높았음. 손실폭은 커진 편',
      spec: { entries: [BBL15, UPC05, P120, MKT], rules: [{ qty: 600000, conds: [gapB(60, 25), UPC05] }], exits: [['maGap', { ma: 'sma', n: 20, dir: 'above', pct: 8 }]] } },
    { id: 'k-bb-merge', when: '위와 같은 장세에서 투입금을 일정하게 유지하고 싶을 때', name: '볼린저 하단 + 양봉 (합친 고정) → 20일선 +8% · 추세장', note: '위 전략의 두 조건(볼린저 하단+양봉 / 60일선 −25%+양봉) 중 하나라도 맞으면 항상 20만 원. 수량을 키우지 않아 손익은 작고 손실폭도 작음. 최대 투입금 200만 원. 종목 종가와 코스피가 모두 120일선 위일 때만 사는 시장 국면 필터를 더했습니다(하락장에서 못 팔고 묶이는 매수를 줄임). 2026-11 재시험(37종목·슬리피지 0.2%·연환산 수익률=투입한 돈이 묶여 있던 기간 기준): 앞 70% 6%→4%, 뒤 30% 33%→41%, 최대 손실폭(37종목 합) -484만→-171만, 끝까지 못 판 매수 65→0건(뒤 30% 구간)',
      spec: { orGroups: [[BBL15, UPC05, P120, MKT], [gapB(60, 25), UPC05, P120, MKT]], exits: [['maGap', { ma: 'sma', n: 20, dir: 'above', pct: 8 }]] } },
    { id: 'k-dip5', when: '급락 직후 양봉으로 반등 신호가 나온 우량주(손절 없음)', name: '5일 급락 + 양봉 → 평단 +10% · 추세장', note: '5일간 6% 이상 빠지고 3일 안에 1% 이상 양봉이 나오면 20만 원, RSI 20 이하로 더 깊으면 40만 원. 평단 +10%에 전량 매도(손절 없음). 1단계는 종목 종가와 코스피가 모두 120일선 위일 때만 삽니다(하락장에서 못 팔고 묶이는 매수를 줄임). 더 크게 빠졌을 때 사는 2단계에는 이 조건이 없어, 하락장에서도 사고 첫 매수가 2단계일 수도 있습니다(시험 성적에 포함). 2026-11 재시험(37종목·슬리피지 0.2%·연환산 수익률=투입한 돈이 묶여 있던 기간 기준): 앞 70% 22%→29%, 뒤 30% 24%→38%, 최대 손실폭(37종목 합) -544만→-202만, 끝까지 못 판 매수 75→16건(뒤 30% 구간)' + ' 손절이 없어 계속 빠지는 종목에는 약함',
      spec: { entries: [['retN', { n: 5, op: 'lte', v: -6 }], UPC, P120, MKT], rules: [{ qty: 400000, conds: [['rsi', { n: 14, op: 'lte', v: 20 }], UPC] }], exits: [['avgPct', { dir: 'up', pct: 10 }]] } },
    { id: 'k-rsi', when: '과매도 반등을 노릴 때(손절 없음, 수익이 높고 손실폭도 큼)', name: 'RSI 과매도 + 양봉 → 평단 +5%', note: 'RSI 30 이하 + 3일 안 양봉이면 20만 원, 5일 −8% 급락이면 40만 원. 평단 +5%에 전량 매도. 이전(RSI 33·5일 −12%·+5%·거래량 손절)보다 14종목 앞·뒤 구간 모두 수익이 높고 뒤 구간 12/13종목이 이익이라 거래량 손절을 뺌. 손절이 없어 계속 빠지는 종목에는 약함. ' + OPT,
      spec: { entries: [['rsi', { n: 14, op: 'lte', v: 30 }], UPC], rules: [{ qty: 400000, conds: [['retN', { n: 5, op: 'lte', v: -8 }], UPC] }], exits: [['avgPct', { dir: 'up', pct: 5 }]] } },
    { id: 'rsi2-a', when: '상승 추세(120일선 위) 종목의 아주 짧은 과매도 되돌림', name: '반등 · RSI(2) 15 이하 + 120일선 위 → RSI 65 매도 (래리 코너스) · 코스피 필터', note: '래리 코너스식 RSI(2) 되돌림: 종가가 120일선 위이고 2일 RSI가 15 이하이면 20만 원(한 번에 1회), 14일 RSI가 65 이상이 되면 전량 매도. 코스피가 120일선 위일 때만 사는 시장 국면 필터를 더했습니다. 2026-11 재시험(37종목·슬리피지 0.2%·연환산 수익률=투입한 돈이 묶여 있던 기간 기준): 앞 70% 13%→23%, 뒤 30% 27%→28%, 최대 손실폭(37종목 합) -215만→-198만, 끝까지 못 판 매수 10→6건(뒤 30% 구간)',
      spec: { set: { maxLots: 1, minGap: 0 }, entries: [['priceMa', { n: 120, dir: 'above' }], MKT, ['rsi', { n: 2, op: 'lte', v: 15 }]], exits: [['rsi', { n: 14, op: 'gte', v: 65 }]] } },
    { id: 'rsi2-b', when: '추세와 상관없이 아주 짧은 과매도 반등을 노릴 때(수익 높고 손실 위험도 큼)', name: '반등 · RSI(2) 10 이하 → RSI 65 매도 (래리 코너스) · 추세장', note: 'RSI(2)가 10 이하이면 20만 원(한 번에 1회), 14일 RSI가 65 이상이 되면 전량 매도. 예전에는 추세 필터가 없어 하락 추세에서도 사고 손절이 없었는데, 종목 종가와 코스피가 모두 120일선 위일 때만 사는 시장 국면 필터를 더했습니다(하락장에서 못 팔고 묶이는 매수를 줄임). 2026-11 재시험(37종목·슬리피지 0.2%·연환산 수익률=투입한 돈이 묶여 있던 기간 기준): 앞 70% 15%→21%, 뒤 30% 22%→27%, 최대 손실폭(37종목 합) -237만→-184만, 끝까지 못 판 매수 24→6건(뒤 30% 구간)',
      spec: { set: { maxLots: 1, minGap: 0 }, entries: [P120, MKT, ['rsi', { n: 2, op: 'lte', v: 10 }]], exits: [['rsi', { n: 14, op: 'gte', v: 65 }]] } },
    { id: 'down-streak', when: '며칠 연속 내린 뒤의 기술적 반등(추세 필터 없음)', name: '반등 · 3일 연속 하락 → 평단 +5% · 30일 보유 제한 · 추세장', note: '3일 연속 하락하면 20만 원씩(최대 3회), 평단 +5% 또는 30일 보유하면 매도. 거래가 많은 편이라 비용에 약했는데, 종목 종가와 코스피가 모두 120일선 위일 때만 사는 시장 국면 필터를 더했습니다(하락장에서 못 팔고 묶이는 매수를 줄임). 2026-11 재시험(37종목·슬리피지 0.2%·연환산 수익률=투입한 돈이 묶여 있던 기간 기준): 앞 70% 10%→21%, 뒤 30% 25%→34%, 최대 손실폭(37종목 합) -402만→-210만, 끝까지 못 판 매수 27→0건(뒤 30% 구간)',
      spec: { set: { maxLots: 3 }, entries: [['streakDays', { n: 3, dir: 'down' }], P120, MKT], exits: [['avgPct', { dir: 'up', pct: 5 }], ['holdDays', { n: 30 }]] } },
    { id: 'll-oops', when: '갭하락 뒤 전일 저가를 되찾는 반전을 노릴 때(근거 약함, 참고용)', name: '반등 · Oops 패턴 → 평단 +3% 또는 3일 보유 (래리 윌리엄스)', note: '래리 윌리엄스의 Oops 패턴: 전일 저가보다 낮게 시작했다가 전일 저가를 되찾으면 그 가격에 20만 원 매수, 평단 +3% 또는 3일 보유 후 매도. ※ 근거가 약함: 한국전력·대한항공은 큰 손실이고 거래 횟수가 많아 비용 영향이 큼. 다음 날 시가 청산·당일 종가 청산은 모두 손실이었음. 돌파 가격 체결은 낙관적 가정',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['oops', {}]], exits: [['avgPct', { dir: 'up', pct: 3 }], ['holdDays', { n: 3 }]] } },
    { id: 'sw-rsi', when: 'RSI가 35 이하로 내려간 종목의 1주 안 짧은 반등', name: '스윙 1주 · RSI 35 이하 → 손절 −7% · 목표 +10% · 5거래일', note: '스윙(1주 보유): RSI(14)가 35 이하이면 20만 원 매수, 손절 −7%, 목표 +10%, 5거래일 뒤 정리(목표를 +5%에서 +10%로 상향). 추세 필터가 없어 하락 추세에서도 사며 거래가 많음. 14종목 뒤 구간은 8/13종목 이익으로 이전과 비슷하거나 소폭 높음. ' + OPT,
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['rsi', { n: 14, op: 'lte', v: 35 }]], exits: SWX(7, 10) } },
    { id: 'sw-stoch', when: '상승 추세 종목의 짧은 과매도(눌림)를 1주 단위로 노릴 때', name: '스윙 1주 · 상승 추세 스토캐스틱 20 이하 → 손절 −10% · 목표 +12% · 5거래일', note: '스윙(1주 보유): 종가가 60일선 위·60일선 상승 중일 때 스토캐스틱 20 이하이면 20만 원 매수, 손절 −10%, 목표 +12%, 5거래일 뒤 정리(이전 −5%/+6%에서 넓힘). 손절이 넓어 한 번 손실이 커질 수 있음. ' + OPT,
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [R60, ['maSlope', { n: 60, k: 5, dir: 'up' }], ['stoch', { op: 'lte', v: 20 }]], exits: SWX(10, 12) } },
    { id: 'sw-low10', when: '10일 신저가까지 밀린 종목의 1주 안 되돌림을 노릴 때', name: '스윙 1주 · 10일 신저가 → 손절 −8% · 목표 +8% · 5거래일 · 코스피 필터', note: '스윙(1주 보유): 종가가 10일 신저가를 갱신하면 20만 원 매수, 손절 −8%, 목표 +8%, 5거래일 뒤 정리. 코스피가 120일선 위일 때만 사는 시장 국면 필터를 더했습니다. 거래가 많아 비용 영향이 있어 여전히 “비용 민감” 폴더에 둡니다. 2026-11 재시험(37종목·슬리피지 0.2%·연환산 수익률=투입한 돈이 묶여 있던 기간 기준): 앞 70% -6%→11%, 뒤 30% 23%→27%, 최대 손실폭(37종목 합) -191만→-126만, 끝까지 못 판 매수 11→0건(뒤 30% 구간)',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['breakout', { n: 10, dir: 'low' }], MKT], exits: SWX(8, 8) } },
    { id: 'minervini', when: '이미 강하다고 판단한 상승 종목에서 신고가 돌파를 노릴 때', name: '상승장 · 추세 템플릿 + 120일 신고가 돌파 (마크 미너비니) · 코스피 필터', note: '마크 미너비니(SEPA) 추세 템플릿을 앱 조건으로 옮긴 것: 종가가 200일선·50일선 위, 50>150>200일선 정배열, 200일선 22일간 상승, 52주 저점 +30% 이상, 52주 고점의 25% 이내에서 120일 신고가를 거래량 50일 평균의 1.6배로 돌파하면 50만 원씩(최대 3회, 한도 200만 원). 손절은 평단 −8%, 종가가 50일선 아래로 내려가거나 고점 대비 15% 하락(트레일링)하면 매도. 상대강도(RS) 순위·VCP 패턴·실적 필터는 없음. 직접 강하다고 고른 종목에 쓰는 편이 맞음(홀수·짝수 종목으로 나누면 결과 차이가 큼). 코스피가 120일선 위일 때만 사는 시장 국면 필터를 더했습니다. 2026-11 재시험(37종목·슬리피지 0.2%·연환산 수익률=투입한 돈이 묶여 있던 기간 기준): 앞 70% 66%→71%, 뒤 30% 42%→47%, 최대 손실폭(37종목 합) -841만→-811만, 끝까지 못 판 매수 0→0건(뒤 30% 구간)',
      spec: { set: { qty: 500000, maxLots: 3 }, entries: [['priceMa', { n: 200, dir: 'above' }], ['maAlign', { s: 50, m: 150, l: 200, dir: 'up' }], ['priceMa', { n: 50, dir: 'above' }], ['maSlope', { n: 200, k: 22, dir: 'up' }], ['fromLow', { n: 250, pct: 30 }], ['nearHigh', { n: 250, pct: 25 }], MKT, ['breakout', { n: 120, dir: 'high' }], ['volMa', { n: 50, dir: 'above', x: 1.6 }]], exits: [['avgPct', { dir: 'down', pct: 8 }], ['priceMa', { n: 50, dir: 'below' }], ['trail', { pct: 15 }]] } },
    { id: 'll-vb', when: '변동성이 큰 종목을 하루~이틀 단기로 노릴 때(비용·체결 가정에 민감)', name: '돌파 · 변동성 돌파 K 0.9 (래리 윌리엄스)', note: '래리 윌리엄스의 변동성 돌파: 당일 가격이 시가 + 전일 변동폭(고가−저가) × 0.9에 닿으면 그 가격에 20만 원 매수하고 다음 날 시가에 청산(돌파 조건 외 조건은 없음). 한 번에 1회. K를 0.7에서 0.9로 올리고 20일선 필터를 뺐더니 앞 구간 +45%→+73%, 뒤 구간 +9.5%→+18.8%로 높아짐. ※ 돌파 가격에 슬리피지 없이 체결된다는 낙관적 가정이고 수수료·세금은 반영됨. 거래가 많아 비용에 매우 민감하며 실제로는 장중 자동 매매가 필요',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['volBreak', { k: 0.9 }]], exits: [['nextDay', { at: 'open' }]] } },
    { id: 'up-stoch', when: '60일선 위 종목이 잠깐 과매도일 때', name: '상승장 · 눌림목(스토캐스틱 20 이하) → 평단 +20%', note: '종가가 60일선 위이고 60일선이 오르는 중에 스토캐스틱 20 이하로 내려오면 20만 원씩(최대 3회), 평단 +20%에 전량 매도. 14종목 재검증에서 매도를 RSI 70에서 평단 +20%로 바꾸자 뒤 구간 +26.1%→+42.6%로 크게 높아짐(앞 구간은 +50% 수준 유지). 목표가 높아 오래 보유할 수 있음. 강한 상승장에서는 그냥 보유하는 것보다 수익이 훨씬 적음. ' + OPT,
      spec: { set: { maxLots: 3 }, entries: [R60, ['maSlope', { n: 60, k: 5, dir: 'up' }], ['stoch', { op: 'lte', v: 20 }]], exits: [['avgPct', { dir: 'up', pct: 20 }]] } },
    { id: 'up-pull', when: '60일선 위·상승 중인 종목이 5일간 3% 이상 밀렸을 때', name: '상승장 · 5일 −3% 눌림목 → 평단 +10%', note: '종가가 60일선 위이고 60일선이 오르는 중에 5일간 3% 이상 하락하면 20만 원씩(최대 3회), 평단 +10%에 전량 매도. 새로 찾은 전략으로 앞 구간 +50%(12/14종목), 뒤 구간 +34.6%(9/12종목). 눌림목 신호가 위의 스토캐스틱형보다 자주 나옴. ' + OPT,
      spec: { set: { maxLots: 3 }, entries: [R60, ['maSlope', { n: 60, k: 5, dir: 'up' }], ['retN', { n: 5, op: 'lte', v: -3 }]], exits: [['avgPct', { dir: 'up', pct: 10 }]] } },
    { id: 'up-gc', when: '60일선 위 종목에서 단기 반등이 막 시작될 때', name: '상승장 · 골든크로스(5/10일선) → RSI 80 매도', note: '종가가 60일선 위일 때 5일선이 10일선을 위로 뚫으면 20만 원씩(최대 3회), RSI 80 이상이면 전량 매도. 14종목에서 5/20일선보다 5/10일선이 앞 구간 +53%→+75%, 뒤 구간 +25.4%→+25.8%로 앞 구간 수익이 높고 뒤 구간 이익 종목이 늘어(7/11→9/13). RSI 80이 드물게 나와 오래 보유하므로 중간 하락을 견뎌야 함. ' + OPT,
      spec: { set: { maxLots: 3 }, entries: [R60, ['maCross', { s: 5, l: 10, dir: 'up' }]], exits: [['rsi', { n: 14, op: 'gte', v: 80 }]] } },
    { id: 'down-stoch', when: '120일선이 내려가는 종목의 과매도 반등(스토캐스틱)', name: '하락장 · 120일선 하락 + 스토캐스틱 15 이하 → 평단 +8%', note: '120일선이 10일 전보다 낮은 종목이 스토캐스틱 15 이하이면 20만 원씩(최대 3회), 평단 +8%에 전량 매도. 이전(역배열·스토캐스틱 10 이하·양봉·+6%)보다 14종목 앞 구간 +16%→+30%, 뒤 구간 +20%→+23%로 높음(양봉 조건을 뺌). 손절을 넣으면 오히려 나빠짐. ' + OPT,
      spec: { set: { maxLots: 3 }, entries: [['maSlope', { n: 120, k: 10, dir: 'down' }], ['stoch', { op: 'lte', v: 15 }]], exits: [['avgPct', { dir: 'up', pct: 8 }]] } },
    { id: 'down-ret', when: '장기 하락 추세 종목이 5일간 8% 이상 급락했을 때의 큰 반등(손절 없음)', name: '하락장 · 120일선 아래·60일선 하락 + 5일 −8% → 평단 +15%', note: '종가가 120일선 아래이고 60일선이 내려가는 중에 5일간 8% 이상 하락하면 20만 원씩(최대 3회), 평단 +15%에 전량 매도. 새로 찾은 전략으로 앞 구간 12/13종목, 뒤 구간 11/12종목이 이익. 하락장 조합을 2,000개 넘게 돌린 중 앞·뒤 구간 수익이 모두 높은 편. 손절이 없어 하락이 이어지면 오래 묶일 수 있음. ' + OPT,
      spec: { set: { maxLots: 3 }, entries: [['priceMa', { n: 120, dir: 'below' }], ['maSlope', { n: 60, k: 5, dir: 'down' }], ['retN', { n: 5, op: 'lte', v: -8 }]], exits: [['avgPct', { dir: 'up', pct: 15 }]] } },
    { id: 'k-ma20', when: '20일선 아래로 크게 벌어진 단기 낙폭을 자주 노릴 때(효율 낮음)', name: '20일선 −5% → 20일선 +8% · 추세장', note: '20일선보다 5% 이상 아래면 20만 원, 60일선보다 20% 이상 아래면 60만 원. 20일선보다 8% 위로 올라오면 매도. 손실폭이 큰 전략입니다. 1단계는 종목 종가와 코스피가 모두 120일선 위일 때만 삽니다(하락장에서 못 팔고 묶이는 매수를 줄임). 더 크게 빠졌을 때 사는 2단계에는 이 조건이 없어, 하락장에서도 사고 첫 매수가 2단계일 수도 있습니다(시험 성적에 포함). 2026-11 재시험(37종목·슬리피지 0.2%·연환산 수익률=투입한 돈이 묶여 있던 기간 기준): 앞 70% 19%→51%, 뒤 30% 23%→32%, 최대 손실폭(37종목 합) -1374만→-1174만, 끝까지 못 판 매수 119→47건(뒤 30% 구간)',
      spec: { entries: [gapB(20, 5), P120, MKT], rules: [{ qty: 600000, conds: [gapB(60, 20)] }], exits: [['maGap', { ma: 'sma', n: 20, dir: 'above', pct: 8 }]] } },
    { id: 'k-ma60', when: '크게 빠진 종목을 2단계로 나눠 살 때(손절 없음)', name: '60일선 이격 2단계 → 평단 +8% · 추세장', note: '60일선보다 15% 아래면 20만 원, 20% 아래면 60만 원. 평단 +8%에 전량 매도(손절 없음). 1단계는 종목 종가와 코스피가 모두 120일선 위일 때만 삽니다(하락장에서 못 팔고 묶이는 매수를 줄임). 더 크게 빠졌을 때 사는 2단계에는 이 조건이 없어, 하락장에서도 사고 첫 매수가 2단계일 수도 있습니다(시험 성적에 포함). 2026-11 재시험(37종목·슬리피지 0.2%·연환산 수익률=투입한 돈이 묶여 있던 기간 기준): 앞 70% 36%→72%, 뒤 30% 34%→32%, 최대 손실폭(37종목 합) -1190만→-1060만, 끝까지 못 판 매수 98→52건(뒤 30% 구간)',
      spec: { entries: [gapB(60, 15), P120, MKT], rules: [{ qty: 600000, conds: [gapB(60, 20)] }], exits: [['avgPct', { dir: 'up', pct: 8 }]] } },
    { id: 'mg-hi', when: '크게 빠져도 결국 회복하는 대형주를 5%씩 나눠 살 때(손실 위험 큼)', name: '물타기 · 5% 하락마다 2배 → 평단 +8% (손절 없음)', note: '직전 매수가보다 5% 하락할 때마다 20만 → 40만 → 80만 원(최대 3회, 한도 200만 원), 평단 +8%에 전량 매도. 손절과 추세 필터가 없음. 탐색한 360개 조합 중 앞 구간 +52.9%·뒤 구간 +51.2%로 가장 높았고 뒤 구간 6/6종목이 이익. 단 최대 손실폭이 손익의 70~90%에 달하고, 6종목이 모두 큰 종목이라 “결국 회복했다”는 생존 편향이 크게 작용했을 수 있음. 상장폐지·장기 하락 종목에는 위험. ' + OPT,
      spec: { set: { growth: 2, maxLots: 3, minGap: 0 }, entries: [['dropLast', { pct: 5, basis: 'last', first: 'yes' }]], exits: [['avgPct', { dir: 'up', pct: 8 }]] } },
    /* 새 전략 5개(2026-12): 앞 구간(2017-12~2022)·종목 절반에서만 값을 고르고, 나머지 절반과 뒤 구간(2023~2026-11)으로 확인. README ‘새 전략 5개’ 참고 */
    { id: 'nw-brk', when: '오르던 종목이 60일 신고가를 큰 거래량으로 넘을 때(크게 가는 종목을 길게 따라감)', name: '주도주 · 60일 신고가 + 거래량 2배 → 60일선 이탈 시 매도', note: '종목이 200일선 위이고 120일 동안 10% 이상 올랐으며 코스피가 120일선 위일 때, 60일 신고가를 50일 평균의 2배 이상 거래량으로 넘으면 20만 원 매수. 60일선 아래로 내려오거나 고점에서 ATR(14일)×5만큼 밀리면 매도, −20% 손절. 이기는 비율은 40% 안팎으로 낮고 크게 가는 몇 종목이 수익을 만드는 방식입니다.',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['breakout', { n: 60, dir: 'high' }], ['volRatio', { n: 50, x: 2 }], ['priceMa', { n: 200, dir: 'above' }], ['retN', { n: 120, op: 'gte', v: 10 }], MKT], exits: [['priceMa', { n: 60, dir: 'below' }], ['atrTrail', { n: 14, k: 5 }], ['avgPct', { dir: 'down', pct: 20 }], ['holdDays', { n: 120, up: 60 }]] } },
    { id: 'nw-lead', when: '1년 동안 가장 강했던 종목이 고점 근처를 지키고 있을 때(강한 종목이 계속 강한 흐름)', name: '주도주 · 1년 +60% + 52주 고점 10% 이내 → 40거래일 보유(상승 추세면 계속) · 손절 −15%', note: '250거래일(약 1년) 동안 60% 이상 오른 종목이 52주 고점의 10% 이내에 있고 코스피가 200일선 위이면 20만 원 매수. 40거래일이 지나면 매도하되 60일선 위에서 그 선이 오르는 중이면 계속 보유, −15% 손절. 상승장에서 가장 강했지만 하락장으로 바뀔 때 손실폭이 큽니다.',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['retN', { n: 250, op: 'gte', v: 60 }], ['nearHigh', { n: 250, pct: 10 }], ['mkt', { idx: 'KOSPI', ma: 'sma', n: 200, dir: 'above' }]], exits: [['avgPct', { dir: 'down', pct: 15 }], ['holdDays', { n: 40, up: 60 }]] } },
    { id: 'nw-dip', when: '강한 종목이 일주일 만에 크게 밀렸을 때(고점 근처 종목의 급한 눌림)', name: '주도주 · 5일 −8% 급한 눌림 → 40거래일 보유(상승 추세면 계속) · 손절 −10%', note: '120일선이 20일 전보다 높고 52주 고점의 25% 이내인 강한 종목이 5일 동안 8% 이상 밀리고 코스피가 200일선 위이면 20만 원 매수. 40거래일이 지나면 매도하되 20일선 위에서 그 선이 오르는 중이면 계속 보유, −10% 손절.',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['retN', { n: 5, op: 'lte', v: -8 }], ['maSlope', { n: 120, k: 20, dir: 'up' }], ['nearHigh', { n: 250, pct: 25 }], ['mkt', { idx: 'KOSPI', ma: 'sma', n: 200, dir: 'above' }]], exits: [['avgPct', { dir: 'down', pct: 10 }], ['holdDays', { n: 40, up: 20 }]] } },
    { id: 'nw-dry', when: '강한 종목이 거래량 없이 쉬고 있을 때(팔 사람이 줄어든 조용한 자리)', name: '주도주 · 거래량 마름(60일 평균의 70% 이하) → ATR×3 트레일링 · 손절 −15%', note: '120일 동안 15% 이상 오르고 52주 고점의 25% 이내인 종목의 최근 10일 평균 거래량이 60일 평균의 70% 이하로 말랐고 코스피가 120일선 위이면 20만 원 매수. 보유 중 고점에서 ATR(14일)×3만큼 밀리면 매도, −15% 손절, 최대 120거래일. 새 조건 ‘거래량이 마름’을 씁니다.',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['volDry', { s: 10, l: 60, x: 0.7 }], ['retN', { n: 120, op: 'gte', v: 15 }], ['nearHigh', { n: 250, pct: 25 }], MKT], exits: [['atrTrail', { n: 14, k: 3 }], ['avgPct', { dir: 'down', pct: 15 }], ['holdDays', { n: 120 }]] } },
    { id: 'nw-flow', when: '기관이 한 달 내내 많이 사고 외국인도 함께 사는데 주가는 아직 고점에서 밀려 있을 때', name: '수급 매매 · 기관 20일 순매수가 거래량의 3% 이상 + 외국인 1% 이상 → 시장 꺾이면 매도 · 손절 −10%', note: '최근 20일 기관 누적 순매수가 같은 기간 거래량의 3% 이상, 외국인은 1% 이상이고, 60일 고점보다 10% 이상 밀려 있으며 코스피가 120일선 위이면 20만 원 매수. 고점 대비 −15% 트레일링, −10% 손절, 코스피가 120일선 아래로 내려가면 매도합니다. 새 조건 ‘수급 강도’를 써서 회사 크기와 상관없이 같은 잣대로 봅니다. 다섯 개 중 수익은 가장 낮고 손실폭도 가장 작았습니다.',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['flowPct', { who: 'inst', dir: 'buy', n: 20, v: 3 }], ['flowPct', { who: 'frgn', dir: 'buy', n: 20, v: 1 }], ['fromHigh', { n: 60, pct: 10 }], MKT], exits: [['trail', { pct: 15 }], ['avgPct', { dir: 'down', pct: 10 }], ['mkt', { idx: 'KOSPI', ma: 'sma', n: 120, dir: 'below' }]] } },
    /* 시험용(tx-): 새 전략 5개에 같은 실적 조건을 붙여 본 뒤 가장 나았던 눌림만 고른 것이라 과거 성적을 그대로 믿으면 안 됨 → 기본 후보·신호 알림에서 빼고 앞으로의 성적만 비교 */
    { id: 'tx-dip', when: '강한 종목이 일주일 만에 크게 밀렸고 회사 이익도 늘고 있을 때(눌림 전략과 성적 비교용)', name: '[시험] 주도주 · 5일 −8% 급한 눌림 + 영업이익 20% 이상 증가 → 40거래일 보유(상승 추세면 계속) · 손절 −10%', note: '‘주도주 · 5일 −8% 급한 눌림’과 조건이 모두 같고, 가장 최근에 공시된 분기 영업이익이 흑자이면서 전년 같은 분기보다 20% 이상 늘어난 회사(적자 → 흑자 포함)만 20만 원 매수합니다. 실적은 공시한 다음 거래일부터 반영하고, 실적 자료가 없는 종목은 사지 않습니다. 시험용: 새 전략 5개에 이 조건을 붙여 보고 가장 나았던 것을 골랐으므로 실제 효과는 과거 성적보다 작을 수 있습니다. 계좌로 굴리면 2017-12~2022년은 조건이 없는 눌림 전략과 비슷했고(연 21% 대 22%) 차이는 2023년 이후에 몰려 있습니다. 매수 신호 알림과 기본 후보에서는 뺐습니다.',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['retN', { n: 5, op: 'lte', v: -8 }], ['maSlope', { n: 120, k: 20, dir: 'up' }], ['nearHigh', { n: 250, pct: 25 }], ['opGrow', { v: 20 }], ['mkt', { idx: 'KOSPI', ma: 'sma', n: 200, dir: 'above' }]], exits: [['avgPct', { dir: 'down', pct: 10 }], ['holdDays', { n: 40, up: 20 }]] } },
    /* 손해 복기판(tx-dip2): tx-dip의 손해 거래를 ‘원인 찾기 → 조건 고치기 → 처음부터 다시’로 반복. 거래별 채점에서 뽑힌 60일 보유·손절 20%는 계좌로 굴리면 오히려 나빠 버렸고, 고침 후보 약 70가지 중 두 지수 120일선만 남음(80~200일 어디로 바꿔도 비슷) */
    { id: 'tx-dip2', when: '강한 종목이 일주일 만에 크게 밀렸고 회사 이익도 늘고, 코스피·코스닥이 둘 다 오름세일 때(손해 줄이기 시험)', name: '[시험] 손해 복기 · 5일 −8% 급한 눌림 + 영업이익 20% 이상 증가 + 코스피·코스닥 120일선 위 → 40거래일 보유(상승 추세면 계속) · 손절 −10%', note: '‘[시험] 주도주 · 5일 −8% 급한 눌림 + 영업이익 20% 이상 증가’에서 손해 난 거래를 원인별로 나눠 조건을 고치고 처음부터 다시 돌리기를 반복해 만든 전략입니다. 바뀐 것은 시장 조건 하나로, 코스피 200일선 대신 코스피와 코스닥이 둘 다 120일 이동평균선 위일 때만 20만 원 매수합니다. 손절 폭·보유 기간·익절·RSI·거래량·수급 조건도 바꿔 봤지만 계좌로 굴리면 나아지지 않아 그대로 두었습니다. 원래 전략과 비교하면(2017-12~2026-12, 346종목 모든 신호) 손해 난 매매 731건 → 566건, 손해 합계 약 25% 감소, 이익 합계 약 5% 감소, 이긴 매매 40% → 43%입니다. 2023년 이후 계좌 최대 낙폭은 이익을 다시 투자하면 −31% → −18%, 매번 같은 금액만 사면 −11% → −9%입니다. 2017-12~2022년은 원래 전략과 거의 같습니다(연 20% 대 21%). 시험용: 전체 기간을 보고 고친 조건이라 실제 효과는 이보다 작을 수 있고, 시장이 갑자기 꺾이면 여전히 손해가 납니다. 매수 신호 알림과 기본 후보에서는 뺐습니다.',
      spec: { set: { qty: 200000, maxLots: 1, minGap: 0 }, entries: [['retN', { n: 5, op: 'lte', v: -8 }], ['maSlope', { n: 120, k: 20, dir: 'up' }], ['nearHigh', { n: 250, pct: 25 }], ['opGrow', { v: 20 }], ['mkt', { idx: 'KOSPI', ma: 'sma', n: 120, dir: 'above' }], ['mkt', { idx: 'KOSDAQ', ma: 'sma', n: 120, dir: 'above' }]], exits: [['avgPct', { dir: 'down', pct: 10 }], ['holdDays', { n: 40, up: 20 }]] } },
  ];
  /* 보유 기간 상한(최대 약 2달): 2026-11 재시험에서 모든 전략에 ‘N거래일 보유 후 매도’를 10·15·20·30·40으로 붙여 보고,
     앞 70%·뒤 30%·홀수·짝수 종목 연환산 수익률 중 가장 낮은 값이 가장 높은 N(같으면 짧은 쪽)을 골랐습니다.
     [N거래일, 이전 최대 보유(달력일), 새 최대 보유, 이전 연환산 %, 새 연환산 %, 이전 최저 구간 %, 새 최저 구간 %] */
  EXAMPLES.forEach((e) => { e.note = String(e.note).replace(/(\d+)만(?=(?: → \d+만)* 원)/g, (m, a) => (Number(a) * BUDGET_K) + '만'); });
  /* 익절 목표 상향(v1.120): 처음 보는 310종목에서 목표를 2배(예 +8%→+16%)로 올리면 앞 70%·뒤 30% 구간 모두 나아진 전략 9개만 적용(연환산 중앙값 비교는 README 참고). 목표가 낮아 이익을 일찍 끊던 전략들이고, 나아지지 않은 전략(RSI·60일선 눌림 등)은 그대로 둠 */
  const TGT = { 'k-dip5': ['평단 +10%', '평단 +20%'], 'down-streak': ['평단 +5%', '평단 +10%'], 'll-oops': ['평단 +3%', '평단 +6%'], 'sw-rsi': ['목표 +10%', '목표 +20%'], 'sw-stoch': ['목표 +12%', '목표 +24%'], 'sw-low10': ['목표 +8%', '목표 +16%'], 'up-pull': ['평단 +10%', '평단 +20%'], 'down-stoch': ['평단 +8%', '평단 +16%'], 'mg-hi': ['평단 +8%', '평단 +16%'] };
  EXAMPLES.forEach((e) => { const t = TGT[e.id]; if (!t) return; (e.spec.exits || []).forEach((x) => { if (x[0] === 'avgPct' && x[1].dir === 'up') x[1] = Object.assign({}, x[1], { pct: Math.round(x[1].pct * 20) / 10 }); }); e.name = e.name.replace(t[0], t[1]); e.note = e.note.replace(t[0], t[1]); e.note += ` ｜ 목표 상향: 처음 보는 310종목 시험에서 익절 목표를 2배(${t[0].replace(/^\S+ /, '')}→${t[1].replace(/^\S+ /, '')})로 올리니 앞 70%·뒤 30% 구간 모두 나아져 적용했습니다(일찍 팔아 이익을 끊던 전략).`; });
  const HOLD_CAP = {"bo-20": [20, 69, 48, 41, 37, 30, 35], "k-bb": [20, 1124, 58, 54, 109, 53, 72], "k-bb-merge": [10, 1124, 21, 14, 43, 4, 27], "k-dip5": [10, 2794, 25, 28, 101, 23, 33], "k-rsi": [30, 1171, 68, 27, 52, 18, 42], "rsi2-a": [40, 351, 67, 24, 29, 23, 29], "rsi2-b": [10, 348, 25, 23, 31, 20, 21], "minervini": [30, 189, 52, 62, 58, 27, 33], "up-stoch": [30, 3201, 65, 15, 31, 12, 23], "up-pull": [40, 3147, 79, 12, 22, 11, 17], "up-gc": [40, 3002, 95, 18, 18, 16, 15], "down-stoch": [40, 2962, 94, 11, 14, 8, 10], "down-ret": [10, 1619, 49, 18, 34, 20, 29], "k-ma20": [10, 849, 41, 42, 74, 28, 39], "k-ma60": [30, 994, 68, 36, 86, 30, 63], "mg-hi": [30, 3156, 79, 13, 22, 13, 21]};
  EXAMPLES.forEach((e) => { const h = HOLD_CAP[e.id]; if (!h) return;
    e.spec.exits = (e.spec.exits || []).filter((x) => x[0] !== 'holdDays').concat([['holdDays', { n: h[0] }]]);
    if (!/거래일/.test(e.name)) e.name += ` · 최대 ${h[0]}거래일`;
    e.note += ` ｜ 보유 기간 상한 ${h[0]}거래일(약 ${Math.round(h[0] / 21 * 10) / 10}달): 목표·손절에 닿지 않아도 ${h[0]}거래일이 지나면 매도합니다. 재시험(37종목·슬리피지 0.2%): 가장 오래 보유 ${h[1]}일 → ${h[2]}일(달력일, 거래정지·연휴 포함), 연환산 수익률 ${h[3]}% → ${h[4]}%, 구간·종목을 나눈 네 시험 중 가장 낮은 값 ${h[5]}% → ${h[6]}%.`; });
  /* 투자 원칙 필터(2026-11): ① 헤드앤숄더 천장형이 아닐 것(hs) ② 싸게 사기: 60일 고점 대비 10% 이상 하락(cheap) ③ 60일 외국인+기관 누적 순매수가 양수(f60).
     전략마다 원칙을 붙여 보고(37종목·앞/뒤 구간·홀/짝 종목 네 시험 중 가장 낮은 연환산 수익률) 같거나(−1%p 이내) 좋아지는 것(싼 자리·수급은 +5%p 이상)만 적용했습니다.
     [적용, 이전 최저 구간 %, 새 최저 구간 %, 이전 종목당 연 매수, 새 종목당 연 매수] — 수급은 거의 모든 전략에서 매수만 절반으로 줄이고 수익은 늘리지 못해 대부분 적용하지 않았습니다 */
  const PRINCIPLE = {"tr-ens": ["hs_cheap", 40, 48, 2.2, 1.4], "tr-rsi4": ["hs", 40, 41, 2.3, 2.1], "tr-bb10": ["hs", 40, 42, 1.7, 1.6], "tr-ret7": ["hs_cheap", 54, 61, 1.0, 0.9], "bo-20": ["hs", 35, 34, 1.5, 1.5], "k-bb-merge": ["hs_cheap", 27, 41, 0.9, 0.6], "k-dip5": ["f60", 33, 44, 1.1, 0.8], "k-rsi": ["hs", 42, 44, 4.1, 4.0], "rsi2-a": ["cheap", 29, 34, 2.0, 1.1], "rsi2-b": ["cheap", 21, 29, 2.1, 1.4], "down-streak": ["hs_cheap", 20, 28, 2.6, 1.4], "up-stoch": ["hs_cheap", 23, 39, 2.9, 1.8], "up-pull": ["cheap", 17, 26, 4.4, 2.5], "down-stoch": ["hs", 10, 9, 5.1, 4.5], "down-ret": ["hs", 29, 28, 2.6, 2.1], "k-ma20": ["f60", 39, 44, 3.5, 2.8], "k-ma60": ["hs", 63, 63, 1.4, 1.4], "minervini": ["hs", 33, 33, 0.9, 0.9]};
  const PF = { hs: [['hsFree', { n: 120 }]], cheap: [['fromHigh', { n: 60, pct: 10 }]], f60: [['flowSum', { who: 'combo', dir: 'buy', n: 60, v: 1 }]] }, PTXT = { hs: '헤드앤숄더 천장형 제외', cheap: '60일 고점 대비 −10% 이상(싼 자리)', f60: '60일 외국인+기관 순매수 합 양수' };
  EXAMPLES.forEach((e) => { const p = PRINCIPLE[e.id]; if (!p) return; const kinds = p[0].split('_'), add = kinds.flatMap((k) => PF[k].map((x) => JSON.parse(JSON.stringify(x))));
    if (e.spec.orGroups) e.spec.orGroups = e.spec.orGroups.map((g) => g.concat(add)); else e.spec.entries = (e.spec.entries || []).concat(add);
    if (kinds.includes('cheap') && !/싼 자리/.test(e.name)) e.name += ' · 싼 자리'; if (kinds.includes('f60') && !/수급/.test(e.name)) e.name += ' · 수급';
    e.note += ` ｜ 투자 원칙 적용(${kinds.map((k) => PTXT[k]).join(' + ')}): 37종목·앞/뒤 구간·홀/짝 종목 네 시험 중 가장 낮은 연환산 수익률 ${p[1]}% → ${p[2]}%, 종목당 연 매수 ${p[3]}회 → ${p[4]}회.`; });
  /* 상승은 길게, 손절은 짧게(2026-12): 보유 기간이 지나도 종목이 상승 추세(종가가 N일선 위이고 그 선이 오르는 중)이면 계속 보유하고, 하락·횡보 추세일 때만 기간에 따라 매도합니다(기간 때문에 오르는 종목을 강제로 팔지 않음).
     N은 전략마다 20·60일선 중 처음 보는 310종목에서 ‘기간만 쓸 때’보다 −1%p 이내로 나빠지지 않는 값을 골랐고(60 우선), 그래도 나빠지는 전략은 쓰지 않습니다(0).
     [N일선(0=안 씀), 기간만 쓸 때 연환산 %, 이 방식 연환산 %, 기간만 쓸 때 뒤 30% %, 이 방식 뒤 30% %] — 처음 보는 310종목, 슬리피지 0.2%.
     짧은 손절(ATR×2): 손절을 붙였을 때 310종목 결과가 2%p 이상 좋아진 전략에만 넣었습니다(눌림 매수 전략은 손절을 붙이면 대부분 나빠졌습니다). */
  const UPHOLD = {"fl-trend": [60, 36, 43, 54, 66], "fl-knee": [60, 56, 67, 65, 87], "fl-pure": [60, 26, 31, 41, 49], "bb-mid": [60, 27, 27, 18, 18], "bb-sq": [60, 34, 46, 50, 71], "wp-ret2": [60, 35, 35, 32, 33], "wp-rsi2": [60, 40, 56, 45, 71], "wp-bb10": [60, 36, 55, 47, 75], "tr-ens": [60, 35, 58, 38, 80], "fq-rsi3": [60, 34, 53, 39, 67], "fq-ret2": [60, 33, 33, 37, 37], "tr-rsi4": [60, 30, 52, 35, 78], "tr-bb10": [60, 30, 54, 44, 80], "tr-ret7": [60, 43, 61, 39, 71], "bo-20": [60, 37, 56, 56, 91], "k-bb": [60, 93, 92, 61, 61], "k-bb-merge": [20, 42, 43, 41, 41], "k-dip5": [0, 56, 56, 36, 36], "k-rsi": [60, 40, 41, 36, 36], "rsi2-a": [60, 31, 31, 30, 30], "rsi2-b": [20, 40, 41, 37, 38], "down-streak": [60, 26, 26, 12, 12], "ll-oops": [60, -20, -12, 3, 7], "sw-rsi": [60, 5, 5, 37, 37], "sw-stoch": [60, 6, 13, 2, 11], "sw-low10": [60, 11, 13, 8, 10], "minervini": [0, 55, 55, 72, 72], "up-stoch": [60, 26, 27, 27, 29], "up-pull": [60, 26, 27, 28, 29], "up-gc": [60, 20, 23, 38, 44], "down-stoch": [60, 12, 12, 25, 25], "down-ret": [60, 52, 51, 68, 66], "k-ma20": [20, 66, 65, 45, 45], "k-ma60": [60, 75, 75, 58, 58], "mg-hi": [60, 24, 25, 31, 32]}, SHORT_STOP = ["bo-20", "wp-bb10", "minervini", "rsi2-a", "fl-knee"];
  EXAMPLES.forEach((e) => { const u = UPHOLD[e.id]; if (!u) return;
    e.spec.exits = (e.spec.exits || []).map((x) => (x[0] === 'holdDays' ? ['holdDays', Object.assign({}, x[1], { up: u[0] })] : x));
    if (SHORT_STOP.includes(e.id) && !e.spec.exits.some((x) => x[0] === 'atrStop')) e.spec.exits.push(['atrStop', { n: 14, k: 2 }]);
    if (u[0] > 0) { e.name = e.name.replace(/ · 최대 (\d+)거래일/, ' · $1거래일(상승 추세면 계속 보유)').replace(/(\d+)거래일 보유(?!\()/, '$1거래일 보유(상승 추세면 계속)').replace(/최대 (\d+)거래일/, '$1거래일(상승 추세면 계속)'); }
    e.note += ` ｜ 상승은 길게: 보유 기간(${(e.spec.exits.find((x) => x[0] === 'holdDays') || [0, {}])[1].n || '-'}거래일)이 지나도 ${u[0] > 0 ? u[0] + '일선 위에서 그 선이 오르는 상승 추세면 계속 보유하고, 추세가 꺾이면 매도합니다' : '(이 전략은 기간만 쓸 때가 더 좋아 기간대로 팔고)'} (처음 보는 310종목 연환산 ${u[1]}% → ${u[2]}%, 뒤 30% ${u[3]}% → ${u[4]}%).${SHORT_STOP.includes(e.id) ? ' 손절은 짧게: 매수가 − ATR(14일)×2 아래로 내려가면 바로 손절합니다.' : ''}`; });
  EXAMPLES.forEach((e) => Object.assign(e, { mk: () => exampleCfg(e.spec) }));
  // 측정값(최대 투입금 대비 수익률, 자동 수집 전 종목, 괄호는 매수 횟수): 한국전력 앞(2016~2022)·뒤(2023~2026) 구간과 4개 종목 전체 기간. 과거 시험값이며 미래를 보장하지 않음
  /* 하락 추세면 사지 않음(v1.123): 모든 전략의 매수 조건(분할매수 규칙 포함)에 ‘하락 추세가 아님 — 하락 추세(60일선이 5일 전보다 낮고 종가가 그 아래)면 20일 저점 대비 +5% 반등한 양봉에서만’을 더함.
     처음 보는 310종목에서 반등 확인 방식 3가지(20일선 회복·5일선 상승 전환·저점 대비 반등+양봉) × 추세 기준 2가지(60·120일선)를 비교해 연환산 중앙값을 지키면서 앞·뒤 구간이 모두 나아진 전략이 가장 많았던 것을 골랐습니다 */
  const TREND_OK = ['trendOk', { n: 60, k: 5, reb: 'low', m: 20, pct: 5 }];
  const TREND_SKIP = ['k-dip5']; // 급락 직후 반등을 바로 잡는 전략이라 반등 확인을 기다리면 늦음(310종목 연환산 63%→47%) — 사용자 요청으로 뺌
  EXAMPLES.forEach((e) => {
    e.spec.set = Object.assign({}, e.spec.set || {}, { trendMig: 1 }); // 앱의 ‘모든 전략에 한 번 붙이기’가 다시 붙이지 않도록
    if (TREND_SKIP.includes(e.id)) return;
    const add = () => [TREND_OK[0], Object.assign({}, TREND_OK[1])];
    if (e.spec.orGroups) e.spec.orGroups = e.spec.orGroups.map((g) => g.concat([add()])); else e.spec.entries = (e.spec.entries || []).concat([add()]);
    (e.spec.rules || []).forEach((r) => { r.conds = (r.conds || []).concat([add()]); });
    e.note += ' ｜ 하락 추세면 사지 않음: 60일선이 내려가고 종가가 그 아래인 동안은 20일 저점에서 5% 이상 반등한 양봉이 나온 뒤에만 삽니다(분할매수 포함).';
  });
  const EX_RES = {
    "fl-trend": "37종목 앞 70% +45.6% (이익 19/32종목) · 뒤 30% +34.0% (이익 20/29종목) | 전체 기간 대한항공 −39.6% (31회) · 산일전기 +100.2% (9회) · 한국전력 −21.6% (29회) · 삼성전자 +130.4% (32회) · 셀트리온 +56.6% (21회) · 에코프로비엠 +257.0% (14회) · 애경케미칼 +22.0% (30회) · 한온시스템 −74.9% (30회) · 삼성바이오로직스 - (0회) · 삼성SDI +15.3% (5회) · 포스코인터내셔널 +58.1% (34회) · 포스코퓨처엠 +166.5% (20회) · LG전자 +165.0% (28회) · 카카오뱅크 −69.8% (18회) · SK하이닉스 +97.4% (23회) · NAVER −2.7% (6회) · 현대차 +32.0% (16회) · 기아 −6.2% (34회) · KB금융 +57.9% (29회) · 신한지주 +58.1% (27회) · POSCO홀딩스 +18.2% (3회) · LG화학 - (0회) · 삼성물산 +50.5% (28회) · 카카오 +54.2% (29회) · 현대모비스 +7.9% (1회) · NC +22.0% (2회) · SK텔레콤 +36.2% (27회) · KT&G −17.2% (27회) · 한화에어로스페이스 +58.8% (16회) · 두산에너빌리티 +128.5% (30회) · HMM +102.3% (35회) · 에코프로 +552.9% (24회) · 알테오젠 +333.0% (26회) · 아모레퍼시픽 +8.0% (20회) · 롯데케미칼 −9.2% (14회) · 현대건설 +146.9% (21회) · 한미약품 - (0회) | 37종목 손익 합 495만 · 최대 손실폭 합 -448만",
    "fl-knee": "37종목 앞 70% +47.3% (이익 14/21종목) · 뒤 30% +18.5% (이익 14/24종목) | 전체 기간 대한항공 −8.1% (6회) · 산일전기 +94.5% (9회) · 한국전력 −14.9% (5회) · 삼성전자 −6.3% (1회) · 셀트리온 −21.9% (5회) · 에코프로비엠 +43.1% (7회) · 애경케미칼 −25.1% (16회) · 한온시스템 +5.2% (10회) · 삼성바이오로직스 - (0회) · 삼성SDI - (0회) · 포스코인터내셔널 +88.9% (15회) · 포스코퓨처엠 +112.8% (11회) · LG전자 +97.5% (9회) · 카카오뱅크 −26.6% (8회) · SK하이닉스 +32.4% (1회) · NAVER - (0회) · 현대차 +7.2% (1회) · 기아 −14.2% (6회) · KB금융 +14.0% (3회) · 신한지주 +21.8% (4회) · POSCO홀딩스 - (0회) · LG화학 - (0회) · 삼성물산 +17.1% (6회) · 카카오 +20.8% (11회) · 현대모비스 +7.9% (1회) · NC - (0회) · SK텔레콤 +11.3% (3회) · KT&G - (0회) · 한화에어로스페이스 −14.2% (13회) · 두산에너빌리티 +147.3% (14회) · HMM +103.5% (16회) · 에코프로 +523.4% (19회) · 알테오젠 +297.1% (19회) · 아모레퍼시픽 −6.4% (10회) · 롯데케미칼 −38.9% (9회) · 현대건설 +55.9% (11회) · 한미약품 - (0회) | 37종목 손익 합 302만 · 최대 손실폭 합 -298만",
    "fl-pure": "37종목 앞 70% +76.1% (이익 23/34종목) · 뒤 30% +28.9% (이익 22/32종목) | 전체 기간 대한항공 +4.4% (55회) · 산일전기 +170.2% (14회) · 한국전력 −24.2% (57회) · 삼성전자 +145.9% (50회) · 셀트리온 +113.4% (47회) · 에코프로비엠 +385.3% (41회) · 애경케미칼 −49.4% (64회) · 한온시스템 −206.0% (66회) · 삼성바이오로직스 +58.4% (3회) · 삼성SDI +55.1% (10회) · 포스코인터내셔널 +86.8% (70회) · 포스코퓨처엠 +218.1% (47회) · LG전자 +243.2% (53회) · 카카오뱅크 −99.0% (37회) · SK하이닉스 +92.5% (46회) · NAVER +79.9% (31회) · 현대차 +62.1% (38회) · 기아 +31.1% (61회) · KB금융 +25.4% (59회) · 신한지주 +46.9% (49회) · POSCO홀딩스 +32.2% (3회) · LG화학 +39.1% (1회) · 삼성물산 +55.9% (55회) · 카카오 +102.6% (61회) · 현대모비스 +21.8% (5회) · NC −4.5% (13회) · SK텔레콤 −3.6% (56회) · KT&G −10.0% (54회) · 한화에어로스페이스 +115.4% (36회) · 두산에너빌리티 +114.4% (66회) · HMM +211.6% (72회) · 에코프로 +618.1% (69회) · 알테오젠 +632.6% (51회) · 아모레퍼시픽 +21.4% (38회) · 롯데케미칼 −55.4% (36회) · 현대건설 +186.3% (61회) · 한미약품 - (0회) | 37종목 손익 합 699만 · 최대 손실폭 합 -617만",
    "bb-mid": "37종목 앞 70% +5.9% (이익 21/27종목) · 뒤 30% +8.2% (이익 19/24종목) | 전체 기간 대한항공 +14.5% (17회) · 산일전기 +34.0% (4회) · 한국전력 +20.5% (11회) · 삼성전자 +9.9% (21회) · 셀트리온 +26.5% (5회) · 에코프로비엠 +10.2% (11회) · 애경케미칼 −17.1% (17회) · 한온시스템 +26.3% (12회) · 삼성바이오로직스 - (0회) · 삼성SDI - (0회) · 포스코인터내셔널 +2.4% (7회) · 포스코퓨처엠 +31.2% (16회) · LG전자 +3.9% (18회) · 카카오뱅크 −0.3% (6회) · SK하이닉스 +15.4% (13회) · NAVER −1.1% (2회) · 현대차 −8.3% (7회) · 기아 +32.2% (14회) · KB금융 +32.9% (19회) · 신한지주 +7.7% (17회) · POSCO홀딩스 - (0회) · LG화학 - (0회) · 삼성물산 +5.1% (14회) · 카카오 +17.4% (21회) · 현대모비스 - (0회) · NC +14.9% (3회) · SK텔레콤 −3.6% (10회) · KT&G +4.1% (17회) · 한화에어로스페이스 +1.2% (10회) · 두산에너빌리티 +18.9% (20회) · HMM +16.6% (6회) · 에코프로 +1.4% (15회) · 알테오젠 +21.3% (14회) · 아모레퍼시픽 −7.7% (12회) · 롯데케미칼 +27.5% (4회) · 현대건설 +22.9% (14회) · 한미약품 - (0회) | 37종목 손익 합 121만 · 최대 손실폭 합 -134만",
    "bb-sq": "37종목 앞 70% +21.5% (이익 14/28종목) · 뒤 30% +18.3% (이익 13/19종목) | 전체 기간 대한항공 −7.4% (10회) · 산일전기 −3.8% (3회) · 한국전력 +25.9% (8회) · 삼성전자 +58.4% (18회) · 셀트리온 −7.8% (7회) · 에코프로비엠 +149.2% (6회) · 애경케미칼 +50.3% (11회) · 한온시스템 −41.6% (8회) · 삼성바이오로직스 - (0회) · 삼성SDI +6.4% (1회) · 포스코인터내셔널 +60.2% (11회) · 포스코퓨처엠 +87.3% (7회) · LG전자 +75.1% (13회) · 카카오뱅크 +2.7% (5회) · SK하이닉스 +24.8% (14회) · NAVER +0.8% (3회) · 현대차 +18.9% (7회) · 기아 +22.3% (13회) · KB금융 +36.2% (11회) · 신한지주 +23.1% (10회) · POSCO홀딩스 - (0회) · LG화학 - (0회) · 삼성물산 +33.9% (10회) · 카카오 +9.4% (14회) · 현대모비스 - (0회) · NC +1.7% (1회) · SK텔레콤 +12.4% (8회) · KT&G −2.1% (6회) · 한화에어로스페이스 +30.7% (6회) · 두산에너빌리티 +60.5% (11회) · HMM +16.5% (10회) · 에코프로 +297.8% (7회) · 알테오젠 +29.9% (6회) · 아모레퍼시픽 −15.0% (8회) · 롯데케미칼 −9.2% (4회) · 현대건설 +55.1% (8회) · 한미약품 - (0회) | 37종목 손익 합 215만 · 최대 손실폭 합 -265만",
    "wp-ret2": "37종목 앞 70% +13.1% (이익 17/27종목) · 뒤 30% +10.6% (이익 20/26종목) | 전체 기간 대한항공 +10.8% (14회) · 산일전기 +4.2% (13회) · 한국전력 +6.7% (17회) · 삼성전자 +6.8% (3회) · 셀트리온 +42.7% (7회) · 에코프로비엠 +3.3% (18회) · 애경케미칼 −1.1% (23회) · 한온시스템 +27.4% (21회) · 삼성바이오로직스 - (0회) · 삼성SDI +26.6% (5회) · 포스코인터내셔널 −7.3% (16회) · 포스코퓨처엠 +30.0% (10회) · LG전자 +59.3% (20회) · 카카오뱅크 −1.1% (10회) · SK하이닉스 −9.4% (7회) · NAVER - (0회) · 현대차 - (0회) · 기아 +19.4% (8회) · KB금융 +34.5% (10회) · 신한지주 −10.2% (5회) · POSCO홀딩스 - (0회) · LG화학 - (0회) · 삼성물산 +15.9% (11회) · 카카오 +26.0% (17회) · 현대모비스 +14.0% (1회) · NC +13.1% (2회) · SK텔레콤 +20.8% (6회) · KT&G +9.0% (3회) · 한화에어로스페이스 +42.7% (15회) · 두산에너빌리티 +21.8% (34회) · HMM +10.9% (23회) · 에코프로 +53.9% (24회) · 알테오젠 +71.1% (37회) · 아모레퍼시픽 −7.3% (15회) · 롯데케미칼 +14.4% (13회) · 현대건설 +6.3% (19회) · 한미약품 - (0회) | 37종목 손익 합 259만 · 최대 손실폭 합 -268만",
    "wp-rsi2": "37종목 앞 70% +35.9% (이익 21/28종목) · 뒤 30% +15.1% (이익 18/28종목) | 전체 기간 대한항공 +0.8% (22회) · 산일전기 +54.6% (13회) · 한국전력 −5.4% (13회) · 삼성전자 +82.4% (8회) · 셀트리온 +93.4% (12회) · 에코프로비엠 +173.9% (22회) · 애경케미칼 −78.0% (24회) · 한온시스템 −17.1% (21회) · 삼성바이오로직스 - (0회) · 삼성SDI +13.0% (3회) · 포스코인터내셔널 −38.8% (21회) · 포스코퓨처엠 +40.0% (13회) · LG전자 +84.1% (23회) · 카카오뱅크 −33.9% (19회) · SK하이닉스 −5.4% (6회) · NAVER −2.3% (1회) · 현대차 −4.5% (2회) · 기아 +89.0% (17회) · KB금융 +30.0% (18회) · 신한지주 +44.4% (15회) · POSCO홀딩스 +32.6% (2회) · LG화학 - (0회) · 삼성물산 −15.5% (15회) · 카카오 +12.2% (17회) · 현대모비스 - (0회) · NC +9.8% (1회) · SK텔레콤 +28.9% (5회) · KT&G +0.7% (3회) · 한화에어로스페이스 +22.3% (20회) · 두산에너빌리티 +29.9% (36회) · HMM +188.6% (21회) · 에코프로 +127.3% (26회) · 알테오젠 +156.3% (30회) · 아모레퍼시픽 −20.8% (26회) · 롯데케미칼 +18.2% (14회) · 현대건설 +196.5% (13회) · 한미약품 - (0회) | 37종목 손익 합 711만 · 최대 손실폭 합 -760만",
    "wp-bb10": "37종목 앞 70% +35.1% (이익 17/26종목) · 뒤 30% +14.5% (이익 19/26종목) | 전체 기간 대한항공 −13.1% (13회) · 산일전기 −12.7% (6회) · 한국전력 −2.4% (8회) · 삼성전자 +81.6% (3회) · 셀트리온 +113.0% (8회) · 에코프로비엠 +169.3% (14회) · 애경케미칼 −26.2% (12회) · 한온시스템 +16.1% (15회) · 삼성바이오로직스 - (0회) · 삼성SDI +27.3% (2회) · 포스코인터내셔널 −13.0% (13회) · 포스코퓨처엠 +27.7% (9회) · LG전자 +52.1% (16회) · 카카오뱅크 −23.4% (10회) · SK하이닉스 +5.0% (5회) · NAVER −10.1% (2회) · 현대차 −6.1% (1회) · 기아 +90.6% (7회) · KB금융 +9.3% (9회) · 신한지주 +27.2% (10회) · POSCO홀딩스 +33.7% (1회) · LG화학 - (0회) · 삼성물산 +49.0% (8회) · 카카오 +19.1% (10회) · 현대모비스 - (0회) · NC +9.8% (1회) · SK텔레콤 +20.1% (3회) · KT&G −0.3% (1회) · 한화에어로스페이스 +31.1% (13회) · 두산에너빌리티 +111.6% (23회) · HMM +147.0% (13회) · 에코프로 +99.7% (14회) · 알테오젠 +107.4% (14회) · 아모레퍼시픽 −9.6% (14회) · 롯데케미칼 +32.0% (8회) · 현대건설 +111.7% (9회) · 한미약품 - (0회) | 37종목 손익 합 444만 · 최대 손실폭 합 -438만",
    "tr-ens": "37종목 앞 70% +49.1% (이익 21/29종목) · 뒤 30% +26.1% (이익 19/29종목) | 전체 기간 대한항공 −2.5% (17회) · 산일전기 +44.8% (8회) · 한국전력 −8.8% (12회) · 삼성전자 +139.7% (9회) · 셀트리온 +89.6% (8회) · 에코프로비엠 +19.4% (12회) · 애경케미칼 +35.9% (20회) · 한온시스템 −24.8% (18회) · 삼성바이오로직스 - (0회) · 삼성SDI +36.5% (1회) · 포스코인터내셔널 +130.7% (17회) · 포스코퓨처엠 +210.9% (12회) · LG전자 +84.6% (18회) · 카카오뱅크 −52.7% (11회) · SK하이닉스 +21.2% (11회) · NAVER −8.4% (2회) · 현대차 −1.3% (4회) · 기아 +121.1% (12회) · KB금융 +57.2% (16회) · 신한지주 +30.7% (11회) · POSCO홀딩스 −1.1% (1회) · LG화학 - (0회) · 삼성물산 +1.5% (9회) · 카카오 +96.8% (18회) · 현대모비스 - (0회) · NC +6.9% (2회) · SK텔레콤 +0.8% (6회) · KT&G −0.7% (3회) · 한화에어로스페이스 +49.5% (17회) · 두산에너빌리티 +104.9% (21회) · HMM +291.1% (17회) · 에코프로 +219.4% (18회) · 알테오젠 +257.8% (18회) · 아모레퍼시픽 +15.3% (12회) · 롯데케미칼 +33.2% (10회) · 현대건설 +193.1% (12회) · 한미약품 - (0회) | 37종목 손익 합 431만 · 최대 손실폭 합 -335만",
    "fq-rsi3": "37종목 앞 70% +56.2% (이익 22/31종목) · 뒤 30% +23.7% (이익 21/29종목) | 전체 기간 대한항공 −5.2% (49회) · 산일전기 +83.0% (16회) · 한국전력 +36.5% (37회) · 삼성전자 +195.0% (51회) · 셀트리온 +66.3% (31회) · 에코프로비엠 +183.1% (34회) · 애경케미칼 +21.6% (46회) · 한온시스템 −17.4% (49회) · 삼성바이오로직스 - (0회) · 삼성SDI −1.0% (4회) · 포스코인터내셔널 +149.8% (42회) · 포스코퓨처엠 +100.3% (40회) · LG전자 +112.5% (49회) · 카카오뱅크 −42.5% (24회) · SK하이닉스 +20.4% (42회) · NAVER +3.9% (9회) · 현대차 +23.9% (16회) · 기아 +102.8% (56회) · KB금융 +46.0% (54회) · 신한지주 +58.6% (47회) · POSCO홀딩스 - (0회) · LG화학 - (0회) · 삼성물산 +45.1% (55회) · 카카오 +65.6% (52회) · 현대모비스 - (0회) · NC +7.8% (7회) · SK텔레콤 +31.1% (42회) · KT&G −5.9% (39회) · 한화에어로스페이스 +95.8% (33회) · 두산에너빌리티 +14.7% (57회) · HMM +253.0% (37회) · 에코프로 +314.8% (47회) · 알테오젠 +182.5% (48회) · 아모레퍼시픽 −35.7% (41회) · 롯데케미칼 +30.5% (18회) · 현대건설 +202.7% (33회) · 한미약품 - (0회) | 37종목 손익 합 1335만 · 최대 손실폭 합 -992만",
    "fq-ret2": "37종목 앞 70% +28.7% (이익 25/32종목) · 뒤 30% +18.5% (이익 22/29종목) | 전체 기간 대한항공 −10.5% (50회) · 산일전기 +18.2% (24회) · 한국전력 +37.0% (38회) · 삼성전자 +47.5% (47회) · 셀트리온 +28.3% (28회) · 에코프로비엠 +88.4% (46회) · 애경케미칼 +24.2% (78회) · 한온시스템 +29.7% (64회) · 삼성바이오로직스 - (0회) · 삼성SDI +45.3% (10회) · 포스코인터내셔널 +27.2% (57회) · 포스코퓨처엠 +95.2% (46회) · LG전자 +74.4% (64회) · 카카오뱅크 −27.1% (25회) · SK하이닉스 +38.4% (50회) · NAVER +7.0% (12회) · 현대차 +40.7% (20회) · 기아 +92.1% (57회) · KB금융 +44.7% (57회) · 신한지주 +47.4% (45회) · POSCO홀딩스 +1.7% (4회) · LG화학 - (0회) · 삼성물산 −15.5% (37회) · 카카오 +61.1% (55회) · 현대모비스 +14.0% (1회) · NC +31.7% (5회) · SK텔레콤 +41.4% (27회) · KT&G −8.2% (21회) · 한화에어로스페이스 +58.4% (46회) · 두산에너빌리티 +68.7% (68회) · HMM +19.0% (57회) · 에코프로 +212.4% (79회) · 알테오젠 +129.7% (67회) · 아모레퍼시픽 −5.5% (37회) · 롯데케미칼 +22.7% (33회) · 현대건설 +41.1% (50회) · 한미약품 - (0회) | 37종목 손익 합 797만 · 최대 손실폭 합 -507만",
    "tr-rsi4": "37종목 앞 70% +50.5% (이익 23/30종목) · 뒤 30% +22.8% (이익 18/29종목) | 전체 기간 대한항공 −3.4% (25회) · 산일전기 +19.4% (7회) · 한국전력 −42.1% (24회) · 삼성전자 +273.8% (26회) · 셀트리온 +56.9% (13회) · 에코프로비엠 +112.5% (14회) · 애경케미칼 +16.0% (26회) · 한온시스템 −4.8% (21회) · 삼성바이오로직스 - (0회) · 삼성SDI +65.5% (2회) · 포스코인터내셔널 +16.8% (19회) · 포스코퓨처엠 +224.6% (16회) · LG전자 +140.9% (25회) · 카카오뱅크 −61.9% (13회) · SK하이닉스 +42.8% (19회) · NAVER +11.3% (5회) · 현대차 −8.3% (14회) · 기아 +111.8% (20회) · KB금융 +42.8% (24회) · 신한지주 +27.1% (23회) · POSCO홀딩스 −5.4% (1회) · LG화학 - (0회) · 삼성물산 +24.8% (19회) · 카카오 +129.2% (19회) · 현대모비스 - (0회) · NC +4.2% (2회) · SK텔레콤 +16.8% (20회) · KT&G −37.5% (20회) · 한화에어로스페이스 +66.9% (19회) · 두산에너빌리티 +117.7% (22회) · HMM +279.9% (19회) · 에코프로 +299.4% (20회) · 알테오젠 +223.8% (18회) · 아모레퍼시픽 −1.0% (14회) · 롯데케미칼 −4.4% (8회) · 현대건설 +116.2% (14회) · 한미약품 - (0회) | 37종목 손익 합 447만 · 최대 손실폭 합 -366만",
    "tr-bb10": "37종목 앞 70% +53.0% (이익 22/30종목) · 뒤 30% +30.6% (이익 18/28종목) | 전체 기간 대한항공 −15.1% (23회) · 산일전기 −10.0% (6회) · 한국전력 +28.6% (16회) · 삼성전자 +190.0% (20회) · 셀트리온 +63.1% (11회) · 에코프로비엠 +227.6% (11회) · 애경케미칼 +15.1% (17회) · 한온시스템 −24.9% (16회) · 삼성바이오로직스 - (0회) · 삼성SDI +32.1% (1회) · 포스코인터내셔널 +39.3% (14회) · 포스코퓨처엠 +177.3% (13회) · LG전자 +120.3% (22회) · 카카오뱅크 −53.5% (9회) · SK하이닉스 +77.9% (13회) · NAVER +1.0% (4회) · 현대차 +3.9% (12회) · 기아 +120.4% (19회) · KB금융 +22.6% (18회) · 신한지주 +48.2% (18회) · POSCO홀딩스 −5.7% (1회) · LG화학 - (0회) · 삼성물산 +52.7% (17회) · 카카오 +90.1% (16회) · 현대모비스 - (0회) · NC +4.2% (2회) · SK텔레콤 +24.9% (18회) · KT&G −18.1% (15회) · 한화에어로스페이스 +118.5% (13회) · 두산에너빌리티 +292.4% (17회) · HMM +300.5% (17회) · 에코프로 +211.6% (17회) · 알테오젠 +244.7% (15회) · 아모레퍼시픽 +16.5% (12회) · 롯데케미칼 +27.5% (11회) · 현대건설 +131.6% (10회) · 한미약품 - (0회) | 37종목 손익 합 502만 · 최대 손실폭 합 -362만",
    "tr-ret7": "37종목 앞 70% +39.8% (이익 19/24종목) · 뒤 30% +14.0% (이익 19/29종목) | 전체 기간 대한항공 +8.4% (6회) · 산일전기 +70.1% (6회) · 한국전력 +1.2% (9회) · 삼성전자 +138.1% (5회) · 셀트리온 +53.7% (4회) · 에코프로비엠 +25.8% (11회) · 애경케미칼 +46.8% (12회) · 한온시스템 +53.6% (11회) · 삼성바이오로직스 - (0회) · 삼성SDI +1.6% (1회) · 포스코인터내셔널 +137.9% (11회) · 포스코퓨처엠 +74.8% (11회) · LG전자 +73.1% (11회) · 카카오뱅크 −13.2% (5회) · SK하이닉스 +5.0% (5회) · NAVER - (0회) · 현대차 +7.6% (2회) · 기아 +110.3% (9회) · KB금융 +29.0% (7회) · 신한지주 +1.0% (5회) · POSCO홀딩스 - (0회) · LG화학 - (0회) · 삼성물산 −5.1% (5회) · 카카오 +89.4% (13회) · 현대모비스 - (0회) · NC +17.7% (3회) · SK텔레콤 +8.3% (3회) · KT&G −2.6% (3회) · 한화에어로스페이스 +3.5% (7회) · 두산에너빌리티 +61.4% (21회) · HMM +188.4% (7회) · 에코프로 +94.2% (18회) · 알테오젠 +88.7% (14회) · 아모레퍼시픽 −9.4% (8회) · 롯데케미칼 −3.5% (4회) · 현대건설 +65.6% (7회) · 한미약품 - (0회) | 37종목 손익 합 277만 · 최대 손실폭 합 -287만",
    "bo-20": "37종목 앞 70% +66.2% (이익 21/31종목) · 뒤 30% +16.7% (이익 17/26종목) | 전체 기간 대한항공 −54.1% (19회) · 산일전기 +50.1% (4회) · 한국전력 −19.0% (18회) · 삼성전자 +93.7% (17회) · 셀트리온 +30.3% (13회) · 에코프로비엠 +242.6% (11회) · 애경케미칼 +85.7% (18회) · 한온시스템 −36.3% (14회) · 삼성바이오로직스 - (0회) · 삼성SDI +63.8% (3회) · 포스코인터내셔널 +90.2% (20회) · 포스코퓨처엠 +240.2% (11회) · LG전자 +66.4% (21회) · 카카오뱅크 −26.4% (7회) · SK하이닉스 +58.5% (11회) · NAVER +3.5% (3회) · 현대차 +9.6% (9회) · 기아 +113.1% (15회) · KB금융 −1.4% (16회) · 신한지주 +5.1% (14회) · POSCO홀딩스 −6.4% (1회) · LG화학 - (0회) · 삼성물산 +41.5% (17회) · 카카오 +55.3% (16회) · 현대모비스 - (0회) · NC - (0회) · SK텔레콤 +11.7% (16회) · KT&G −36.5% (18회) · 한화에어로스페이스 +53.5% (10회) · 두산에너빌리티 +178.7% (16회) · HMM +240.7% (20회) · 에코프로 +767.1% (17회) · 알테오젠 +137.3% (14회) · 아모레퍼시픽 +24.0% (12회) · 롯데케미칼 −72.9% (10회) · 현대건설 +141.6% (15회) · 한미약품 - (0회) | 37종목 손익 합 506만 · 최대 손실폭 합 -429만",
    "k-bb": "37종목 앞 70% +20.3% (이익 32/34종목) · 뒤 30% +12.3% (이익 23/30종목) | 전체 기간 대한항공 +11.4% (12회) · 산일전기 +27.1% (15회) · 한국전력 +22.5% (10회) · 삼성전자 +24.9% (16회) · 셀트리온 −2.1% (3회) · 에코프로비엠 +38.0% (28회) · 애경케미칼 +28.2% (33회) · 한온시스템 +27.3% (15회) · 삼성바이오로직스 +23.8% (1회) · 삼성SDI +60.5% (7회) · 포스코인터내셔널 +56.6% (17회) · 포스코퓨처엠 +28.3% (23회) · LG전자 +35.3% (23회) · 카카오뱅크 +18.0% (16회) · SK하이닉스 +32.6% (13회) · NAVER +9.7% (8회) · 현대차 +24.9% (12회) · 기아 +12.9% (11회) · KB금융 +9.5% (22회) · 신한지주 +19.7% (17회) · POSCO홀딩스 +44.5% (4회) · LG화학 +33.9% (2회) · 삼성물산 +42.3% (11회) · 카카오 +17.2% (19회) · 현대모비스 +20.6% (2회) · NC +13.6% (4회) · SK텔레콤 −2.2% (10회) · KT&G +0.8% (8회) · 한화에어로스페이스 +28.9% (17회) · 두산에너빌리티 +45.6% (26회) · HMM +1.0% (15회) · 에코프로 +59.9% (30회) · 알테오젠 +34.7% (25회) · 아모레퍼시픽 +11.8% (18회) · 롯데케미칼 +11.9% (12회) · 현대건설 +56.4% (22회) · 한미약품 +3.2% (4회) | 37종목 손익 합 1278만 · 최대 손실폭 합 -770만",
    "k-bb-merge": "37종목 앞 70% +5.6% (이익 20/25종목) · 뒤 30% +8.8% (이익 17/22종목) | 전체 기간 대한항공 −8.8% (6회) · 산일전기 +33.2% (5회) · 한국전력 −2.7% (5회) · 삼성전자 +19.2% (4회) · 셀트리온 - (0회) · 에코프로비엠 +7.5% (13회) · 애경케미칼 +10.7% (14회) · 한온시스템 +25.8% (10회) · 삼성바이오로직스 - (0회) · 삼성SDI +24.4% (2회) · 포스코인터내셔널 +10.3% (7회) · 포스코퓨처엠 +17.5% (9회) · LG전자 +6.0% (14회) · 카카오뱅크 −10.7% (8회) · SK하이닉스 +16.9% (10회) · NAVER +4.5% (1회) · 현대차 +3.3% (1회) · 기아 +2.6% (3회) · KB금융 +17.6% (10회) · 신한지주 +32.0% (10회) · POSCO홀딩스 +1.0% (1회) · LG화학 - (0회) · 삼성물산 +1.7% (5회) · 카카오 +13.4% (11회) · 현대모비스 - (0회) · NC +11.6% (2회) · SK텔레콤 −4.4% (2회) · KT&G +12.8% (3회) · 한화에어로스페이스 +5.6% (11회) · 두산에너빌리티 +26.0% (13회) · HMM +18.3% (7회) · 에코프로 +32.6% (10회) · 알테오젠 +27.1% (7회) · 아모레퍼시픽 +4.4% (8회) · 롯데케미칼 −15.2% (3회) · 현대건설 +3.3% (6회) · 한미약품 - (0회) | 37종목 손익 합 104만 · 최대 손실폭 합 -111만",
    "k-dip5": "37종목 앞 70% +10.5% (이익 24/30종목) · 뒤 30% +4.6% (이익 12/20종목) | 전체 기간 대한항공 +4.7% (10회) · 산일전기 −8.8% (9회) · 한국전력 +32.3% (5회) · 삼성전자 +5.5% (2회) · 셀트리온 +20.0% (3회) · 에코프로비엠 −8.7% (14회) · 애경케미칼 +4.1% (14회) · 한온시스템 +15.1% (6회) · 삼성바이오로직스 +5.2% (1회) · 삼성SDI +42.3% (5회) · 포스코인터내셔널 +4.0% (5회) · 포스코퓨처엠 +1.8% (9회) · LG전자 +14.1% (11회) · 카카오뱅크 +9.1% (5회) · SK하이닉스 +24.1% (8회) · NAVER −2.1% (2회) · 현대차 +9.5% (3회) · 기아 −0.6% (10회) · KB금융 +8.6% (10회) · 신한지주 +8.3% (8회) · POSCO홀딩스 −0.6% (5회) · LG화학 +10.8% (2회) · 삼성물산 +5.5% (8회) · 카카오 −7.4% (11회) · 현대모비스 +5.7% (2회) · NC - (0회) · SK텔레콤 - (0회) · KT&G −1.0% (1회) · 한화에어로스페이스 +10.5% (8회) · 두산에너빌리티 +44.4% (23회) · HMM +53.5% (13회) · 에코프로 +63.3% (23회) · 알테오젠 +26.6% (14회) · 아모레퍼시픽 +15.6% (8회) · 롯데케미칼 +8.3% (4회) · 현대건설 +27.2% (11회) · 한미약품 +9.7% (2회) | 37종목 손익 합 221만 · 최대 손실폭 합 -241만",
    "k-rsi": "37종목 앞 70% +21.1% (이익 34/37종목) · 뒤 30% +14.3% (이익 30/36종목) | 전체 기간 대한항공 +32.3% (35회) · 산일전기 −1.5% (25회) · 한국전력 +24.8% (37회) · 삼성전자 +23.0% (27회) · 셀트리온 +25.9% (37회) · 에코프로비엠 +78.7% (73회) · 애경케미칼 +56.7% (81회) · 한온시스템 +25.0% (38회) · 삼성바이오로직스 +36.1% (10회) · 삼성SDI +46.8% (24회) · 포스코인터내셔널 +55.5% (43회) · 포스코퓨처엠 +87.0% (61회) · LG전자 +5.3% (38회) · 카카오뱅크 +18.0% (28회) · SK하이닉스 +55.2% (38회) · NAVER +33.8% (28회) · 현대차 +11.5% (20회) · 기아 +20.7% (35회) · KB금융 +20.8% (22회) · 신한지주 −7.3% (22회) · POSCO홀딩스 +16.7% (27회) · LG화학 +2.1% (25회) · 삼성물산 +23.7% (28회) · 카카오 +28.3% (40회) · 현대모비스 +25.7% (19회) · NC +9.3% (23회) · SK텔레콤 +18.2% (13회) · KT&G +13.8% (9회) · 한화에어로스페이스 +34.9% (37회) · 두산에너빌리티 +24.6% (85회) · HMM +31.8% (50회) · 에코프로 +104.7% (87회) · 알테오젠 +24.6% (79회) · 아모레퍼시픽 +11.1% (51회) · 롯데케미칼 −6.0% (43회) · 현대건설 +35.5% (49회) · 한미약품 +54.7% (20회) | 37종목 손익 합 1485만 · 최대 손실폭 합 -1137만",
    "rsi2-a": "37종목 앞 70% +25.4% (이익 18/29종목) · 뒤 30% +13.1% (이익 20/28종목) | 전체 기간 대한항공 −55.8% (15회) · 산일전기 −30.4% (6회) · 한국전력 −30.3% (14회) · 삼성전자 +84.7% (11회) · 셀트리온 +49.9% (12회) · 에코프로비엠 +32.8% (15회) · 애경케미칼 +24.4% (30회) · 한온시스템 +42.8% (15회) · 삼성바이오로직스 - (0회) · 삼성SDI +49.4% (4회) · 포스코인터내셔널 +25.0% (17회) · 포스코퓨처엠 +145.7% (17회) · LG전자 +91.1% (22회) · 카카오뱅크 −28.3% (9회) · SK하이닉스 +13.9% (11회) · NAVER −15.6% (2회) · 현대차 +20.1% (4회) · 기아 +81.2% (19회) · KB금융 +83.1% (17회) · 신한지주 +6.6% (10회) · POSCO홀딩스 +8.7% (1회) · LG화학 - (0회) · 삼성물산 +3.0% (9회) · 카카오 +32.1% (20회) · 현대모비스 +13.8% (1회) · NC +25.4% (2회) · SK텔레콤 +37.0% (7회) · KT&G +16.4% (6회) · 한화에어로스페이스 +33.8% (19회) · 두산에너빌리티 +41.7% (28회) · HMM +42.5% (20회) · 에코프로 +172.0% (32회) · 알테오젠 +209.1% (25회) · 아모레퍼시픽 −55.8% (14회) · 롯데케미칼 −6.4% (7회) · 현대건설 +14.9% (14회) · 한미약품 - (0회) | 37종목 손익 합 232만 · 최대 손실폭 합 -242만",
    "rsi2-b": "37종목 앞 70% +14.7% (이익 21/30종목) · 뒤 30% +11.9% (이익 21/29종목) | 전체 기간 대한항공 −11.0% (21회) · 산일전기 +29.0% (10회) · 한국전력 −17.7% (15회) · 삼성전자 +80.6% (14회) · 셀트리온 +5.5% (13회) · 에코프로비엠 +31.7% (17회) · 애경케미칼 +32.4% (29회) · 한온시스템 −14.3% (18회) · 삼성바이오로직스 - (0회) · 삼성SDI +14.1% (2회) · 포스코인터내셔널 +15.4% (16회) · 포스코퓨처엠 +109.5% (19회) · LG전자 +84.8% (22회) · 카카오뱅크 −39.0% (10회) · SK하이닉스 +6.4% (10회) · NAVER −7.7% (2회) · 현대차 +11.1% (3회) · 기아 +67.3% (21회) · KB금융 +45.1% (17회) · 신한지주 −3.3% (12회) · POSCO홀딩스 −1.1% (1회) · LG화학 - (0회) · 삼성물산 −1.3% (12회) · 카카오 +36.1% (25회) · 현대모비스 −0.9% (1회) · NC +7.4% (2회) · SK텔레콤 +30.5% (11회) · KT&G +16.6% (7회) · 한화에어로스페이스 +29.4% (20회) · 두산에너빌리티 +81.8% (31회) · HMM +1.9% (22회) · 에코프로 +93.6% (27회) · 알테오젠 +76.0% (23회) · 아모레퍼시픽 −15.8% (10회) · 롯데케미칼 +7.9% (7회) · 현대건설 +0.2% (16회) · 한미약품 - (0회) | 37종목 손익 합 157만 · 최대 손실폭 합 -174만",
    "down-streak": "37종목 앞 70% +11.8% (이익 24/30종목) · 뒤 30% +8.0% (이익 20/29종목) | 전체 기간 대한항공 −3.9% (15회) · 산일전기 +20.8% (10회) · 한국전력 −19.9% (16회) · 삼성전자 +19.3% (13회) · 셀트리온 +23.6% (14회) · 에코프로비엠 +2.6% (12회) · 애경케미칼 −2.1% (34회) · 한온시스템 −11.2% (20회) · 삼성바이오로직스 - (0회) · 삼성SDI +29.5% (4회) · 포스코인터내셔널 −2.9% (16회) · 포스코퓨처엠 +38.4% (15회) · LG전자 +59.6% (19회) · 카카오뱅크 −30.4% (13회) · SK하이닉스 +11.6% (10회) · NAVER −3.6% (4회) · 현대차 +8.0% (5회) · 기아 +26.0% (17회) · KB금융 +35.3% (20회) · 신한지주 +12.7% (7회) · POSCO홀딩스 - (0회) · LG화학 - (0회) · 삼성물산 +12.6% (10회) · 카카오 +37.6% (24회) · 현대모비스 +10.5% (2회) · NC +20.5% (3회) · SK텔레콤 +37.8% (9회) · KT&G +13.4% (3회) · 한화에어로스페이스 +22.5% (25회) · 두산에너빌리티 +31.0% (29회) · HMM +18.9% (22회) · 에코프로 +64.2% (34회) · 알테오젠 +60.7% (29회) · 아모레퍼시픽 −0.7% (16회) · 롯데케미칼 −13.1% (7회) · 현대건설 −5.8% (16회) · 한미약품 - (0회) | 37종목 손익 합 226만 · 최대 손실폭 합 -242만",
    "ll-oops": "37종목 앞 70% −21.2% (이익 7/34종목) · 뒤 30% +1.1% (이익 17/33종목) | 전체 기간 대한항공 −84.0% (166회) · 산일전기 +29.2% (34회) · 한국전력 −77.4% (138회) · 삼성전자 −10.4% (185회) · 셀트리온 −8.3% (100회) · 에코프로비엠 +64.2% (119회) · 애경케미칼 −57.7% (144회) · 한온시스템 −31.3% (159회) · 삼성바이오로직스 −4.2% (3회) · 삼성SDI +33.3% (25회) · 포스코인터내셔널 −7.4% (134회) · 포스코퓨처엠 +69.2% (134회) · LG전자 −22.6% (145회) · 카카오뱅크 −68.0% (89회) · SK하이닉스 +28.4% (146회) · NAVER −7.5% (93회) · 현대차 −33.1% (99회) · 기아 +11.3% (176회) · KB금융 −76.4% (192회) · 신한지주 −57.1% (194회) · POSCO홀딩스 −11.7% (13회) · LG화학 −3.2% (2회) · 삼성물산 −24.1% (124회) · 카카오 −44.8% (167회) · 현대모비스 +17.8% (15회) · NC +0.5% (26회) · SK텔레콤 −56.1% (148회) · KT&G −47.1% (165회) · 한화에어로스페이스 −42.2% (99회) · 두산에너빌리티 −120.9% (168회) · HMM −6.0% (156회) · 에코프로 +86.5% (185회) · 알테오젠 +15.0% (129회) · 아모레퍼시픽 −21.0% (108회) · 롯데케미칼 −28.7% (81회) · 현대건설 −33.1% (164회) · 한미약품 - (0회) | 37종목 손익 합 -253만 · 최대 손실폭 합 -641만",
    "sw-rsi": "37종목 앞 70% −1.1% (이익 15/34종목) · 뒤 30% +7.7% (이익 20/32종목) | 전체 기간 대한항공 +32.2% (70회) · 산일전기 +35.2% (16회) · 한국전력 +3.6% (82회) · 삼성전자 +28.1% (52회) · 셀트리온 +53.5% (43회) · 에코프로비엠 +59.3% (41회) · 애경케미칼 −68.6% (77회) · 한온시스템 +28.3% (63회) · 삼성바이오로직스 +7.1% (2회) · 삼성SDI +54.6% (10회) · 포스코인터내셔널 −19.3% (66회) · 포스코퓨처엠 +15.7% (50회) · LG전자 −31.9% (64회) · 카카오뱅크 −4.7% (52회) · SK하이닉스 +47.4% (41회) · NAVER −25.7% (49회) · 현대차 −38.3% (53회) · 기아 −32.5% (64회) · KB금융 +12.9% (50회) · 신한지주 +0.9% (52회) · POSCO홀딩스 −10.1% (4회) · LG화학 +14.4% (3회) · 삼성물산 +9.1% (58회) · 카카오 −50.8% (78회) · 현대모비스 −11.7% (10회) · NC +26.2% (15회) · SK텔레콤 −19.1% (48회) · KT&G −12.9% (62회) · 한화에어로스페이스 −43.9% (53회) · 두산에너빌리티 +15.9% (94회) · HMM −6.7% (82회) · 에코프로 +52.8% (67회) · 알테오젠 +131.5% (51회) · 아모레퍼시픽 −32.0% (70회) · 롯데케미칼 −14.3% (50회) · 현대건설 −4.9% (76회) · 한미약품 - (0회) | 37종목 손익 합 39만 · 최대 손실폭 합 -330만",
    "sw-stoch": "37종목 앞 70% +14.4% (이익 22/32종목) · 뒤 30% +8.5% (이익 16/28종목) | 전체 기간 대한항공 +26.1% (23회) · 산일전기 +26.0% (5회) · 한국전력 +34.1% (24회) · 삼성전자 +29.7% (27회) · 셀트리온 +24.7% (14회) · 에코프로비엠 +12.4% (15회) · 애경케미칼 +90.3% (33회) · 한온시스템 +46.1% (23회) · 삼성바이오로직스 +11.9% (1회) · 삼성SDI +60.7% (5회) · 포스코인터내셔널 −16.0% (22회) · 포스코퓨처엠 +153.9% (26회) · LG전자 +41.3% (28회) · 카카오뱅크 −17.3% (10회) · SK하이닉스 +43.8% (25회) · NAVER +25.2% (11회) · 현대차 +6.8% (15회) · 기아 +33.6% (23회) · KB금융 +10.9% (23회) · 신한지주 +4.5% (26회) · POSCO홀딩스 −4.5% (2회) · LG화학 - (0회) · 삼성물산 +1.5% (21회) · 카카오 +16.2% (20회) · 현대모비스 +13.3% (1회) · NC +14.8% (4회) · SK텔레콤 +40.7% (23회) · KT&G −12.2% (20회) · 한화에어로스페이스 +49.0% (24회) · 두산에너빌리티 −38.2% (30회) · HMM −28.3% (24회) · 에코프로 +87.9% (30회) · 알테오젠 +0.2% (28회) · 아모레퍼시픽 −11.3% (15회) · 롯데케미칼 −0.9% (8회) · 현대건설 −35.4% (23회) · 한미약품 - (0회) | 37종목 손익 합 147만 · 최대 손실폭 합 -209만",
    "sw-low10": "37종목 앞 70% +9.4% (이익 20/32종목) · 뒤 30% +9.4% (이익 23/32종목) | 전체 기간 대한항공 +28.2% (62회) · 산일전기 +9.3% (10회) · 한국전력 +7.8% (55회) · 삼성전자 +67.7% (38회) · 셀트리온 +6.8% (36회) · 에코프로비엠 +50.9% (33회) · 애경케미칼 +85.2% (53회) · 한온시스템 +17.7% (57회) · 삼성바이오로직스 - (0회) · 삼성SDI +8.4% (7회) · 포스코인터내셔널 −51.0% (51회) · 포스코퓨처엠 +76.0% (32회) · LG전자 −1.8% (45회) · 카카오뱅크 −0.8% (31회) · SK하이닉스 +47.1% (33회) · NAVER +21.2% (28회) · 현대차 +8.9% (21회) · 기아 +52.9% (45회) · KB금융 +7.0% (36회) · 신한지주 −12.9% (46회) · POSCO홀딩스 +6.5% (3회) · LG화학 −4.3% (1회) · 삼성물산 +9.2% (43회) · 카카오 +86.4% (52회) · 현대모비스 +11.7% (1회) · NC −7.4% (13회) · SK텔레콤 +7.6% (52회) · KT&G −15.2% (56회) · 한화에어로스페이스 −6.5% (40회) · 두산에너빌리티 −12.0% (59회) · HMM −9.4% (60회) · 에코프로 +66.4% (49회) · 알테오젠 +89.4% (35회) · 아모레퍼시픽 +5.3% (38회) · 롯데케미칼 −46.5% (40회) · 현대건설 +0.1% (55회) · 한미약품 - (0회) | 37종목 손익 합 121만 · 최대 손실폭 합 -230만",
    "minervini": "37종목 앞 70% +13.2% (이익 19/29종목) · 뒤 30% +7.4% (이익 13/29종목) | 전체 기간 대한항공 −24.2% (3회) · 산일전기 +11.1% (4회) · 한국전력 +9.9% (8회) · 삼성전자 +28.4% (14회) · 셀트리온 +16.9% (7회) · 에코프로비엠 +49.4% (14회) · 애경케미칼 −23.7% (7회) · 한온시스템 −19.3% (3회) · 삼성바이오로직스 +4.7% (2회) · 삼성SDI −12.4% (7회) · 포스코인터내셔널 +27.1% (8회) · 포스코퓨처엠 +18.2% (13회) · LG전자 −28.3% (12회) · 카카오뱅크 −20.0% (3회) · SK하이닉스 +31.0% (12회) · NAVER +5.2% (6회) · 현대차 +26.1% (9회) · 기아 +6.7% (13회) · KB금융 +2.1% (8회) · 신한지주 −7.2% (7회) · POSCO홀딩스 −0.5% (7회) · LG화학 +16.2% (3회) · 삼성물산 +10.1% (14회) · 카카오 +0.8% (14회) · 현대모비스 −3.7% (13회) · NC −15.8% (3회) · SK텔레콤 −9.5% (7회) · KT&G −18.5% (5회) · 한화에어로스페이스 −0.9% (14회) · 두산에너빌리티 +65.4% (10회) · HMM +64.2% (12회) · 에코프로 +125.7% (18회) · 알테오젠 +11.9% (11회) · 아모레퍼시픽 −1.8% (2회) · 롯데케미칼 −55.5% (7회) · 현대건설 +40.9% (12회) · 한미약품 −10.8% (5회) | 37종목 손익 합 595만 · 최대 손실폭 합 -796만",
    "ll-vb": "37종목 앞 70% −41.2% (이익 9/34종목) · 뒤 30% −24.3% (이익 8/33종목) | 전체 기간 대한항공 −95.7% (463회) · 산일전기 +48.4% (98회) · 한국전력 −155.9% (491회) · 삼성전자 −99.4% (449회) · 셀트리온 +33.2% (294회) · 에코프로비엠 +90.3% (321회) · 애경케미칼 −97.9% (486회) · 한온시스템 −190.9% (493회) · 삼성바이오로직스 +2.0% (27회) · 삼성SDI +18.7% (76회) · 포스코인터내셔널 −53.1% (488회) · 포스코퓨처엠 +10.0% (395회) · LG전자 −32.9% (472회) · 카카오뱅크 −100.9% (251회) · SK하이닉스 −31.4% (365회) · NAVER −79.7% (249회) · 현대차 −55.7% (292회) · 기아 −118.3% (506회) · KB금융 −233.6% (481회) · 신한지주 −299.8% (502회) · POSCO홀딩스 −1.8% (31회) · LG화학 +0.6% (2회) · 삼성물산 −121.7% (408회) · 카카오 −112.6% (471회) · 현대모비스 −4.0% (25회) · NC −9.7% (79회) · SK텔레콤 −203.5% (485회) · KT&G −265.1% (523회) · 한화에어로스페이스 −80.3% (366회) · 두산에너빌리티 +50.8% (483회) · HMM −101.0% (518회) · 에코프로 +193.5% (496회) · 알테오젠 +41.3% (406회) · 아모레퍼시픽 −23.7% (325회) · 롯데케미칼 −41.8% (260회) · 현대건설 −77.7% (483회) · 한미약품 - (0회) | 37종목 손익 합 -440만 · 최대 손실폭 합 -713만",
    "up-stoch": "37종목 앞 70% +20.8% (이익 25/33종목) · 뒤 30% +20.1% (이익 21/28종목) | 전체 기간 대한항공 +2.6% (13회) · 산일전기 +49.2% (10회) · 한국전력 +9.0% (19회) · 삼성전자 +28.7% (11회) · 셀트리온 +57.9% (18회) · 에코프로비엠 +52.1% (23회) · 애경케미칼 +80.8% (43회) · 한온시스템 +98.3% (27회) · 삼성바이오로직스 +20.5% (3회) · 삼성SDI +43.6% (6회) · 포스코인터내셔널 −46.4% (30회) · 포스코퓨처엠 +71.1% (30회) · LG전자 +56.0% (23회) · 카카오뱅크 −20.3% (10회) · SK하이닉스 +34.4% (20회) · NAVER +4.0% (7회) · 현대차 +40.3% (6회) · 기아 +71.0% (22회) · KB금융 +60.0% (19회) · 신한지주 +22.0% (12회) · POSCO홀딩스 +3.4% (2회) · LG화학 - (0회) · 삼성물산 +8.4% (11회) · 카카오 +25.6% (28회) · 현대모비스 +26.7% (2회) · NC +28.9% (7회) · SK텔레콤 +3.3% (6회) · KT&G +12.8% (5회) · 한화에어로스페이스 +39.6% (29회) · 두산에너빌리티 +82.8% (42회) · HMM +32.3% (30회) · 에코프로 +107.2% (35회) · 알테오젠 +57.3% (40회) · 아모레퍼시픽 −4.0% (19회) · 롯데케미칼 −3.2% (10회) · 현대건설 −21.7% (22회) · 한미약품 - (0회) | 37종목 손익 합 627만 · 최대 손실폭 합 -450만",
    "up-pull": "37종목 앞 70% +18.9% (이익 28/33종목) · 뒤 30% +14.5% (이익 21/29종목) | 전체 기간 대한항공 +32.8% (22회) · 산일전기 +16.6% (17회) · 한국전력 −2.4% (23회) · 삼성전자 +25.7% (11회) · 셀트리온 +26.3% (18회) · 에코프로비엠 +41.5% (30회) · 애경케미칼 +4.3% (61회) · 한온시스템 +85.1% (38회) · 삼성바이오로직스 +10.1% (2회) · 삼성SDI +30.5% (8회) · 포스코인터내셔널 −61.8% (44회) · 포스코퓨처엠 +83.0% (42회) · LG전자 +84.1% (24회) · 카카오뱅크 −11.6% (15회) · SK하이닉스 +27.6% (22회) · NAVER +0.1% (5회) · 현대차 +33.0% (8회) · 기아 +51.7% (29회) · KB금융 +49.1% (24회) · 신한지주 +23.2% (20회) · POSCO홀딩스 +11.1% (3회) · LG화학 - (0회) · 삼성물산 +11.0% (18회) · 카카오 +49.4% (37회) · 현대모비스 +12.7% (3회) · NC +26.9% (4회) · SK텔레콤 +29.3% (9회) · KT&G +16.1% (4회) · 한화에어로스페이스 +16.9% (39회) · 두산에너빌리티 +33.5% (59회) · HMM +35.2% (52회) · 에코프로 +143.4% (65회) · 알테오젠 +88.5% (64회) · 아모레퍼시픽 −5.0% (20회) · 롯데케미칼 +1.7% (20회) · 현대건설 −24.9% (31회) · 한미약품 - (0회) | 37종목 손익 합 537만 · 최대 손실폭 합 -480만",
    "up-gc": "37종목 앞 70% +33.3% (이익 23/34종목) · 뒤 30% +18.5% (이익 21/32종목) | 전체 기간 대한항공 +36.9% (56회) · 산일전기 +125.3% (12회) · 한국전력 +12.7% (54회) · 삼성전자 +86.6% (56회) · 셀트리온 +70.8% (36회) · 에코프로비엠 +60.0% (34회) · 애경케미칼 −39.4% (47회) · 한온시스템 −61.8% (54회) · 삼성바이오로직스 +19.1% (3회) · 삼성SDI +97.1% (6회) · 포스코인터내셔널 +72.4% (54회) · 포스코퓨처엠 +174.4% (45회) · LG전자 +75.6% (52회) · 카카오뱅크 −31.2% (20회) · SK하이닉스 +85.6% (46회) · NAVER +18.2% (21회) · 현대차 +71.9% (37회) · 기아 +109.1% (63회) · KB금융 +45.0% (62회) · 신한지주 +17.3% (67회) · POSCO홀딩스 +0.1% (4회) · LG화학 - (0회) · 삼성물산 +32.6% (47회) · 카카오 +83.0% (50회) · 현대모비스 +14.4% (3회) · NC +10.6% (4회) · SK텔레콤 +5.2% (54회) · KT&G −4.1% (58회) · 한화에어로스페이스 +125.5% (43회) · 두산에너빌리티 −6.3% (53회) · HMM +9.6% (57회) · 에코프로 +237.4% (48회) · 알테오젠 +122.4% (50회) · 아모레퍼시픽 −20.4% (36회) · 롯데케미칼 −33.3% (24회) · 현대건설 +28.0% (57회) · 한미약품 - (0회) | 37종목 손익 합 929만 · 최대 손실폭 합 -885만",
    "down-stoch": "37종목 앞 70% +12.5% (이익 23/32종목) · 뒤 30% +13.8% (이익 21/31종목) | 전체 기간 대한항공 +101.8% (66회) · 산일전기 −5.9% (3회) · 한국전력 −28.5% (69회) · 삼성전자 +31.7% (54회) · 셀트리온 +42.6% (47회) · 에코프로비엠 +42.1% (39회) · 애경케미칼 +70.3% (66회) · 한온시스템 +5.9% (82회) · 삼성바이오로직스 - (0회) · 삼성SDI +11.7% (11회) · 포스코인터내셔널 +111.0% (68회) · 포스코퓨처엠 +54.1% (40회) · LG전자 +23.7% (58회) · 카카오뱅크 +5.0% (44회) · SK하이닉스 +52.0% (41회) · NAVER +12.0% (36회) · 현대차 +41.6% (48회) · 기아 −5.7% (58회) · KB금융 +34.1% (44회) · 신한지주 +17.2% (54회) · POSCO홀딩스 +5.3% (5회) · LG화학 +12.4% (1회) · 삼성물산 +9.7% (60회) · 카카오 −89.0% (54회) · 현대모비스 +16.1% (10회) · NC −0.4% (14회) · SK텔레콤 −2.0% (58회) · KT&G +11.8% (46회) · 한화에어로스페이스 +58.9% (33회) · 두산에너빌리티 −3.8% (68회) · HMM +82.6% (66회) · 에코프로 +36.8% (49회) · 알테오젠 +60.1% (31회) · 아모레퍼시픽 +26.7% (60회) · 롯데케미칼 −35.2% (57회) · 현대건설 −12.2% (73회) · 한미약품 - (0회) | 37종목 손익 합 458만 · 최대 손실폭 합 -777만",
    "down-ret": "37종목 앞 70% +7.0% (이익 21/33종목) · 뒤 30% +12.4% (이익 22/28종목) | 전체 기간 대한항공 −3.0% (13회) · 산일전기 +47.8% (10회) · 한국전력 −10.4% (21회) · 삼성전자 +17.2% (11회) · 셀트리온 +62.9% (19회) · 에코프로비엠 +62.3% (42회) · 애경케미칼 +40.8% (43회) · 한온시스템 +14.4% (36회) · 삼성바이오로직스 - (0회) · 삼성SDI +16.4% (8회) · 포스코인터내셔널 −9.9% (34회) · 포스코퓨처엠 +44.7% (29회) · LG전자 −10.2% (27회) · 카카오뱅크 +0.4% (26회) · SK하이닉스 +50.4% (19회) · NAVER +4.2% (11회) · 현대차 −3.5% (6회) · 기아 +1.7% (13회) · KB금융 +9.9% (11회) · 신한지주 +3.2% (10회) · POSCO홀딩스 −1.6% (2회) · LG화학 +15.2% (1회) · 삼성물산 +6.0% (12회) · 카카오 −23.5% (34회) · 현대모비스 +14.9% (3회) · NC +10.8% (10회) · SK텔레콤 +5.1% (10회) · KT&G +3.0% (3회) · 한화에어로스페이스 +7.6% (21회) · 두산에너빌리티 +22.1% (50회) · HMM +13.7% (33회) · 에코프로 +19.6% (44회) · 알테오젠 +30.4% (37회) · 아모레퍼시픽 −12.6% (34회) · 롯데케미칼 +31.8% (41회) · 현대건설 +35.9% (30회) · 한미약품 - (0회) | 37종목 손익 합 221만 · 최대 손실폭 합 -354만",
    "k-ma20": "37종목 앞 70% +17.6% (이익 32/35종목) · 뒤 30% +8.4% (이익 25/35종목) | 전체 기간 대한항공 +11.3% (17회) · 산일전기 +24.0% (34회) · 한국전력 +20.9% (20회) · 삼성전자 +13.5% (13회) · 셀트리온 +28.5% (16회) · 에코프로비엠 +85.7% (56회) · 애경케미칼 −2.8% (54회) · 한온시스템 +32.5% (28회) · 삼성바이오로직스 +32.5% (6회) · 삼성SDI +21.4% (26회) · 포스코인터내셔널 +34.7% (35회) · 포스코퓨처엠 +43.1% (47회) · LG전자 +27.7% (30회) · 카카오뱅크 +25.6% (32회) · SK하이닉스 +20.9% (9회) · NAVER +22.1% (12회) · 현대차 +10.4% (19회) · 기아 +17.9% (17회) · KB금융 +5.1% (16회) · 신한지주 −9.4% (20회) · POSCO홀딩스 +19.6% (15회) · LG화학 +29.3% (17회) · 삼성물산 +13.0% (17회) · 카카오 +11.9% (30회) · 현대모비스 +15.2% (12회) · NC +5.4% (14회) · SK텔레콤 +7.1% (5회) · KT&G +7.4% (3회) · 한화에어로스페이스 +32.9% (26회) · 두산에너빌리티 +22.4% (68회) · HMM −3.7% (37회) · 에코프로 +70.7% (75회) · 알테오젠 +41.2% (64회) · 아모레퍼시픽 +23.3% (36회) · 롯데케미칼 +8.5% (33회) · 현대건설 +28.3% (36회) · 한미약품 +22.4% (17회) | 37종목 손익 합 1369만 · 최대 손실폭 합 -1308만",
    "k-ma60": "37종목 앞 70% +18.6% (이익 31/34종목) · 뒤 30% +11.9% (이익 22/26종목) | 전체 기간 대한항공 +11.4% (6회) · 산일전기 +20.3% (11회) · 한국전력 +22.1% (7회) · 삼성전자 +18.0% (9회) · 셀트리온 +38.4% (11회) · 에코프로비엠 +73.5% (33회) · 애경케미칼 −7.8% (27회) · 한온시스템 +40.5% (13회) · 삼성바이오로직스 +35.6% (7회) · 삼성SDI +30.4% (18회) · 포스코인터내셔널 +59.1% (18회) · 포스코퓨처엠 +24.3% (26회) · LG전자 +29.2% (11회) · 카카오뱅크 +34.6% (12회) · SK하이닉스 +26.9% (5회) · NAVER +21.6% (10회) · 현대차 +11.6% (13회) · 기아 +15.8% (7회) · KB금융 +11.0% (4회) · 신한지주 −5.2% (3회) · POSCO홀딩스 +34.5% (10회) · LG화학 +30.4% (14회) · 삼성물산 +25.9% (9회) · 카카오 +30.7% (13회) · 현대모비스 +7.2% (10회) · NC +9.4% (9회) · SK텔레콤 +11.8% (3회) · KT&G +8.9% (1회) · 한화에어로스페이스 +29.7% (8회) · 두산에너빌리티 +51.5% (29회) · HMM −9.6% (18회) · 에코프로 +69.4% (39회) · 알테오젠 +37.6% (31회) · 아모레퍼시픽 +15.5% (16회) · 롯데케미칼 +18.4% (19회) · 현대건설 +21.4% (16회) · 한미약품 +14.4% (13회) | 37종목 손익 합 1579만 · 최대 손실폭 합 -1315만",
    "mg-hi": "37종목 앞 70% +36.0% (이익 28/34종목) · 뒤 30% +18.8% (이익 29/33종목) | 전체 기간 대한항공 +41.2% (152회) · 산일전기 +54.5% (69회) · 한국전력 −7.7% (151회) · 삼성전자 +40.4% (129회) · 셀트리온 +71.8% (111회) · 에코프로비엠 +86.0% (154회) · 애경케미칼 +16.9% (203회) · 한온시스템 +113.9% (186회) · 삼성바이오로직스 +23.8% (7회) · 삼성SDI +26.1% (33회) · 포스코인터내셔널 +15.8% (192회) · 포스코퓨처엠 +198.1% (191회) · LG전자 +60.1% (167회) · 카카오뱅크 −29.4% (99회) · SK하이닉스 +65.4% (129회) · NAVER +55.5% (89회) · 현대차 +22.6% (91회) · 기아 +27.5% (148회) · KB금융 +54.3% (146회) · 신한지주 +8.8% (126회) · POSCO홀딩스 +24.4% (9회) · LG화학 +13.2% (3회) · 삼성물산 +37.3% (124회) · 카카오 +27.8% (180회) · 현대모비스 +24.3% (17회) · NC +20.0% (31회) · SK텔레콤 +8.6% (112회) · KT&G −0.0% (95회) · 한화에어로스페이스 +75.3% (132회) · 두산에너빌리티 −10.3% (213회) · HMM +57.0% (200회) · 에코프로 +188.2% (259회) · 알테오젠 +213.2% (222회) · 아모레퍼시픽 +65.4% (137회) · 롯데케미칼 −9.1% (120회) · 현대건설 +46.5% (183회) · 한미약품 - (0회) | 37종목 손익 합 3281만 · 최대 손실폭 합 -2630만",
    "nw-brk": "37종목 앞 70% +38.3% (이익 23/35종목) · 뒤 30% +8.5% (이익 16/35종목) | 전체 기간 한국전력 +16.8% (6회) · 삼성전자 +122.4% (6회) · SK하이닉스 +154.9% (7회) · 현대차 +28.7% (9회)",
    "nw-lead": "37종목 앞 70% +48.6% (이익 19/30종목) · 뒤 30% +16.2% (이익 17/32종목) | 전체 기간 한국전력 +34.0% (2회) · 삼성전자 +104.7% (3회) · SK하이닉스 +142.9% (5회) · 현대차 +30.7% (2회)",
    "nw-dip": "37종목 앞 70% +17.1% (이익 16/35종목) · 뒤 30% +24.6% (이익 22/35종목) | 전체 기간 한국전력 −14.7% (5회) · 삼성전자 +72.4% (5회) · SK하이닉스 +79.7% (5회) · 현대차 +58.0% (4회)",
    "nw-dry": "37종목 앞 70% +40.7% (이익 23/35종목) · 뒤 30% +28.5% (이익 23/34종목) | 전체 기간 한국전력 −0.6% (10회) · 삼성전자 +116.4% (4회) · SK하이닉스 +58.0% (4회) · 현대차 +35.9% (7회)",
    "nw-flow": "37종목 앞 70% +18.5% (이익 15/25종목) · 뒤 30% +11.9% (이익 12/28종목) | 전체 기간 한국전력 +4.5% (3회) · 삼성전자 - (0회) · SK하이닉스 −4.6% (1회) · 현대차 +156.7% (2회)",
    "tx-dip": "37종목 앞 70% +22.0% (이익 8/19종목) · 뒤 30% +7.3% (이익 12/27종목) | 전체 기간 한국전력 −14.7% (5회) · 삼성전자 −13.9% (3회) · SK하이닉스 +69.6% (4회) · 현대차 - (0회)",
    "tx-dip2": "37종목 앞 70% +23.5% (이익 9/18종목) · 뒤 30% +7.8% (이익 10/26종목) | 전체 기간 한국전력 −10.3% (5회) · 삼성전자 −6.5% (2회) · SK하이닉스 +88.9% (2회) · 현대차 - (0회)" };
  EXAMPLES.forEach((e) => { e.res = EX_RES[e.id] || ''; });
  // 수집 37종목, 체결 슬리피지 0.2%(매수·매도 각각) 기준 재순위: [전체 종목당 평균 이익(만 원), 이익 종목 수, 뒤 30% 종목당 평균, 뒤 30% 이익 종목 수, 종목당 평균 최대 손실폭(만 원)]
  const R37 = {"tx-dip2":[9.3,17,2.7,10,-11.4,68.8,43.6],"tx-dip":[9.2,18,2.7,12,-12.8,58.4,35.9],"fl-trend":[39.4,29,16.2,23,-38,28,33],"fl-knee":[22.5,23,7.7,21,-27.9,49.1,36],"fl-pure":[47.8,29,12,24,-51.5,18,14.3],"bb-mid":[8.2,28,4.9,27,-12,40.3,57.7],"bb-sq":[19.4,29,8.2,22,-23,38,49.5],"wp-ret2":[17.4,27,7.7,24,-26.2,35.7,33.5],"wp-rsi2":[52.8,26,18.1,19,-69.3,46.1,32.5],"wp-bb10":[32.7,22,10.6,19,-39.2,55.9,40.7],"tr-ens":[33.8,29,13.4,22,-31.3,55.8,53],"fq-rsi3":[95.7,30,39.3,24,-87.5,42.2,42.7],"fq-ret2":[66.7,32,25.1,24,-45.1,36.3,35.8],"tr-rsi4":[30.9,27,8.8,17,-31.5,37.5,30.5],"tr-bb10":[37.1,28,12.4,22,-31.3,42.4,40],"tr-ret7":[22.7,29,7.6,20,-28.2,58.5,41.2],"bo-20":[43.7,27,10.9,23,-36.7,47.8,34.1],"k-bb":[76.1,33,22.7,27,-37.4,120.1,91.2],"k-bb-merge":[7.2,27,4.2,24,-9.6,48.9,64],"k-dip5":[17.9,26,1.9,16,-19.4,84.7,25.9],"k-rsi":[55.4,31,15.4,24,-61.8,46.4,30.8],"rsi2-a":[17,28,5.6,22,-20.6,31.5,25.1],"rsi2-b":[11.2,26,4.8,24,-14.6,34.6,35.7],"down-streak":[19.2,27,6.1,20,-28.4,26.6,19.3],"ll-oops":[-3,14,3.2,20,-36.6,-3,10.6],"sw-rsi":[5.3,24,3.1,24,-13.6,29.8,66.3],"sw-stoch":[13.8,22,2.6,19,-21.3,23,14.8],"sw-low10":[10.6,24,2.7,22,-17.2,23,17.6],"minervini":[35.5,19,10.7,14,-62.5,45,33.7],"ll-vb":[-18.6,10,-7.8,12,-40.3,-36.7,-49],"up-stoch":[43.7,28,18.1,24,-41.6,35.1,37.8],"up-pull":[54.6,30,20.1,24,-56.9,28.1,26.6],"up-gc":[71.7,28,20.2,19,-76.6,17.6,16.8],"down-stoch":[13.1,24,6.7,19,-38.2,11.3,23.6],"down-ret":[11.4,29,2.6,18,-10.3,111.2,55],"k-ma20":[54.5,32,6.8,22,-56.5,78.3,20.3],"k-ma60":[64.8,34,16.3,18,-63.7,98.1,49.9],"mg-hi":[196.2,33,48.9,25,-168.7,20.9,14.6],"nw-brk":[22.2,25,4,16,-29.7,45,20.6],"nw-lead":[26.7,23,7,17,-26.4,67.3,45.2],"nw-dip":[19.8,24,11.6,22,-20.5,50.9,57.7],"nw-dry":[32.4,26,13.1,23,-21.1,76.2,75],"nw-flow":[10.8,20,4.5,12,-14.5,52,39.8]}; // [종목당 평균 이익(만 원), 이익 종목 수, 뒤 30% 평균 이익, 뒤 30% 이익 종목 수, 평균 최대 손실폭(만 원), 연환산 수익률(%), 뒤 30% 연환산 수익률(%)] — 2026-11 · 37종목 · 슬리피지 0.2%
  EXAMPLES.forEach((e) => { const r = R37[e.id]; if (r) e.note += ` ｜ 37종목 시험(슬리피지 0.2%·2026-11): 연환산 수익률 ${r[5]}%(뒤 30% 구간 ${r[6]}%) · 종목당 평균 ${r[0]}만 원(이익 ${r[1]}/37종목) · 뒤 30% 구간 평균 ${r[2]}만 원(이익 ${r[3]}/37) · 평균 최대 손실폭 ${r[4]}만 원`; });
  // 비용(슬리피지)에 약해 실전 후보에서 뺀 전략: 지우지 않고 ‘비용 민감’ 폴더로 옮기고, 홈 ‘오늘 할 일’·매수 신호 알림에서는 제외
  const CAUTION_FOLDER = '비용 민감 (실전 비추천)', CAUTION_IDS = ['ll-vb', 'll-oops', 'sw-rsi', 'sw-stoch', 'sw-low10'];
  /* 처음 보는 종목 검증(2026-12): 코스피 시가총액 상위 200 + 코스닥 150 중 기존 37종목을 뺀 310종목, 10년, 슬리피지 0.2%. 조건을 고를 때 한 번도 쓰지 않은 자료입니다.
     [연환산 수익률 %, 이익 종목 비율 %, 종목당 연 매수, 앞 70% 연환산 %, 뒤 30% 연환산 %] — 지금 상장된 종목만이라 생존 편향은 남습니다 */
  const OOS = {"tx-dip2":[102,70,0.3,63.8,145.1],"tx-dip":[81.6,63,0.4,53.4,111.6],"fl-trend":[40.7,76,2.8,27.8,62.1],"bb-mid":[26.4,68,1.4,32.2,20],"wp-rsi2":[55,64,2.5,41.6,70.6],"fq-rsi3":[50,74,4.5,40.1,63.6],"tr-bb10":[50.7,69,1.7,34,77.6],"k-bb":[94.5,88,1.9,114.5,67.5],"k-rsi":[37.9,81,3.6,42.7,30.2],"down-streak":[31.4,75,2.5,37.8,22.5],"sw-stoch":[18.7,61,2.3,18.9,18],"ll-vb":[-41.9,28,32.1,-44.8,-36.1],"up-gc":[21,72,5.5,12.6,40.4],"k-ma20":[73.9,81,3.3,111.6,31.8],"fl-knee":[66.3,68,1.3,52.6,82.3],"bb-sq":[43,58,0.9,30.1,67.5],"wp-bb10":[57.7,60,1.4,40.8,76.9],"fq-ret2":[31.8,73,6.2,29.3,35.5],"tr-ret7":[58,62,1.2,50.8,66.5],"k-bb-merge":[42.1,64,0.9,39.9,45],"rsi2-a":[31.7,71,2.1,33.1,28.7],"ll-oops":[2.3,49,7.8,-2.9,13],"sw-low10":[25.7,65,2.8,24.5,28],"up-stoch":[25.8,69,3.1,25,26.9],"down-stoch":[21,66,1.9,15,37.5],"k-ma60":[89.6,88,1.3,110.1,66.3],"fl-pure":[29.1,78,5.6,21.5,44.7],"wp-ret2":[33.4,71,2.5,35.1,31.1],"tr-ens":[54.9,68,1.7,39.2,76.4],"tr-rsi4":[48.8,70,2.1,33.1,74.3],"bo-20":[55.6,68,1.8,35.6,90.5],"k-dip5":[63.3,73,1.5,78.5,40],"rsi2-b":[39.7,69,2.2,42.4,35.7],"sw-rsi":[33.5,65,2.3,18,69.8],"minervini":[57.6,53,1,41.5,75],"up-pull":[28.5,75,4.4,25.6,33],"down-ret":[69.3,77,0.9,85.7,47.2],"mg-hi":[28.4,89,12.7,25.8,32.1],"nw-brk":[63,66,0.8,49.7,83.3],"nw-lead":[71.1,68,0.5,47.8,97.3],"nw-dip":[56.6,63,0.9,39,77.2],"nw-dry":[61.4,70,0.9,34.7,100],"nw-flow":[36.2,56,0.6,35.8,35.8]};
  EXAMPLES.forEach((e) => { const o = OOS[e.id]; if (o) e.note += ` ｜ 처음 보는 310종목 검증(종목마다 돈이 들어가 있던 날만 환산한 값이라 계좌 수익률보다 훨씬 큼): 연환산 ${o[0]}%(앞 70% ${o[3]}%·뒤 30% ${o[4]}%), 이익 종목 ${o[1]}%, 종목당 연 ${o[2]}회 매수.${/^nw-/.test(e.id) ? ' (이 전략은 앞 구간에서 값을 고를 때 이 종목들도 썼으므로 앞 70%는 처음 보는 자료가 아닙니다. 뒤 30%만 확인용으로 보세요.)' : /^tx-/.test(e.id) ? ' (시험용: 이 종목들의 전체 기간을 본 뒤에 고른 조건이라 처음 보는 자료 검증이 아닙니다.)' : ''}`; });
  /* 새 전략 5개를 계좌 하나로 굴린 시험(346종목, 최대 20종목 같은 비중, 이익 재투자, 슬리피지 0.2%·수수료·세금, 같은 날 후보는 무작위 순서 8번 평균)
     [값을 고른 구간 2017-12~2022 연 %, 최대 낙폭, 확인 구간 2023~2026-11 연 %, 최대 낙폭, 5종목만 살 때 전체 연 %, 운 나쁠 때, 운 좋을 때, 최대 낙폭, 이긴 매매 %] */
  /* 계좌 하나로 굴린 과거 성적(node tools/acct.js 가 만듦): [전체 연 %, 최대 낙폭 %, ~2022 연 %, 2023~ 연 %, 운 나쁠 때, 운 좋을 때, 전략 설정 버전]. _hold = 전략 없이 똑같이 나눠 들고 있기 */
  const BOOK = {"_hold":[19,-45,6,37],"fl-trend":[12,-35,5,23,5,19,"c3d5e07f"],"fl-knee":[20,-41,9,37,11,30,"e69803a5"],"fl-pure":[14,-54,4,31,3,25,"d1a61c6b"],"bb-mid":[4,-37,2,7,3,6,"1a282f9e"],"bb-sq":[16,-24,6,30,14,19,"570e8e27"],"wp-ret2":[12,-40,4,20,8,13,"821171e2"],"wp-rsi2":[16,-40,10,23,8,20,"90a3ac1c"],"wp-bb10":[11,-38,10,15,9,20,"4e40dc51"],"tr-ens":[14,-47,15,14,11,24,"39a4b6fb"],"fq-rsi3":[18,-46,6,35,15,24,"6bd4a4ec"],"fq-ret2":[14,-39,8,22,11,20,"a0d9fdb2"],"tr-rsi4":[10,-43,9,14,7,13,"31e4b6d3"],"tr-bb10":[13,-41,5,22,9,18,"c929593b"],"tr-ret7":[12,-54,6,20,8,16,"3505e3f9"],"bo-20":[24,-39,18,32,22,28,"a2dcfdb5"],"k-bb":[21,-43,12,33,18,23,"3f199514"],"k-bb-merge":[8,-28,8,8,7,9,"6f8f779f"],"k-dip5":[8,-39,6,12,7,10,"9f4230cd"],"k-rsi":[6,-59,-3,16,0,7,"7842094f"],"rsi2-a":[11,-46,5,19,6,14,"2455776d"],"rsi2-b":[9,-41,8,10,7,11,"7612a091"],"down-streak":[11,-40,11,12,8,15,"1451d8dc"],"ll-oops":[10,-43,0,27,8,14,"2253be8b"],"sw-rsi":[-6,-61,-12,2,-7,-5,"be1a5c0b"],"sw-stoch":[5,-48,-4,15,-1,7,"420e7edf"],"sw-low10":[6,-33,4,9,3,8,"d2a47e83"],"minervini":[20,-26,13,30,18,22,"db5cac17"],"ll-vb":[10,-68,0,20,1,16,"a6321e3d"],"up-stoch":[8,-52,0,21,5,11,"66270d86"],"up-pull":[15,-51,5,31,13,18,"92a38a5c"],"up-gc":[11,-46,2,25,8,18,"5ec20dc8"],"down-stoch":[10,-48,-4,30,8,12,"eecf5e88"],"down-ret":[6,-39,7,4,5,7,"4e72294e"],"k-ma20":[17,-51,18,16,14,20,"e6ceddb6"],"k-ma60":[15,-42,17,11,13,17,"ae1e4930"],"mg-hi":[14,-50,2,26,5,18,"fddd2b9a"],"nw-brk":[27,-39,26,28,23,34,"125172ab"],"nw-lead":[33,-44,21,48,27,37,"b796eda7"],"nw-dip":[26,-36,24,29,20,38,"69c1fba9"],"nw-dry":[32,-32,16,57,28,39,"e8ab2ed7"],"nw-flow":[17,-26,17,18,16,19,"11d6cc69"],"tx-dip":[31,-31,21,46,28,39,"64376afb"],"tx-dip2":[35,-19,20,58,30,42,"410ae599"]};
  /* 장별 계좌 성적: 하락장이던 날·상승장이던 날의 수익을 각각 연 %로 [하락장, 상승장, 설정 버전]. _mkt = 전체 종목을 똑같이 샀을 때 [하락장, 상승장, 하락장 날 수, 상승장 날 수]. 만들기: tools/acct.js reg → reg-write */
  const REGB = {"_mkt":[10,34,1023,1200],"fl-trend":[-2,26,"c3d5e07f"],"fl-knee":[-2,41,"e69803a5"],"fl-pure":[-5,35,"d1a61c6b"],"bb-sq":[-1,32,"570e8e27"],"wp-ret2":[-1,23,"821171e2"],"wp-rsi2":[2,29,"90a3ac1c"],"tr-ens":[2,22,"39a4b6fb"],"fq-rsi3":[-1,36,"6bd4a4ec"],"tr-bb10":[3,23,"c929593b"],"tr-ret7":[1,25,"3505e3f9"],"bo-20":[5,43,"a2dcfdb5"],"k-bb":[32,11,"3f199514"],"k-dip5":[4,13,"9f4230cd"],"rsi2-b":[1,16,"7612a091"],"minervini":[-2,42,"db5cac17"],"down-ret":[14,-1,"4e72294e"],"k-ma20":[25,11,"e6ceddb6"],"k-ma60":[33,1,"ae1e4930"],"nw-brk":[10,41,"125172ab"],"nw-lead":[11,53,"b796eda7"],"nw-dip":[15,36,"69c1fba9"],"nw-dry":[2,68,"e8ab2ed7"],"tx-dip":[15,44,"64376afb"],"tx-dip2":[12,58,"410ae599"]};
  const ACC = {"tx-dip2":[20,-18,68,-18,30,13,47,-36,44],"tx-dip":[21,-18,54,-31,25,10,42,-42,40],"nw-brk":[30,-16,34,-38,30,6,50,-44,37],"nw-lead":[23,-22,48,-46,19,13,30,-52,41],"nw-dip":[23,-21,24,-36,15,2,35,-43,40],"nw-dry":[16,-19,55,-34,25,6,45,-42,41],"nw-flow":[17,-13,19,-27,13,6,22,-33,40]};
  EXAMPLES.forEach((e) => { const k = BOOK[e.id], h = BOOK._hold, m = (v) => String(v).replace('-', '−'); if (k && h) e.note += ` ｜ 계좌로 굴린 시험(1,000만 원, 20종목 같은 비중, 2017-12~2026-12): 연 ${m(k[0])}%, 최대 낙폭 ${m(k[1])}%(2022년까지 연 ${m(k[2])}%, 2023년부터 연 ${m(k[3])}%). 비교: 같은 종목을 전략 없이 똑같이 사서 들고 있었으면(해마다 비중만 다시 맞춤) 연 ${m(h[0])}%, 최대 낙폭 ${m(h[1])}%. 신호가 칸보다 많은 날은 추첨으로 사므로, 운에 따라 연 ${m(k[4])}~${m(k[5])}%로 갈립니다. 지금 상장된 종목만으로 시험해 실제보다 좋게 나왔을 수 있습니다.`; });
  const EX_FWD = {"tx-dip2":{"h5":[1080,0.5093,0.0146],"h10":[1080,0.5241,0.027],"h20":[1080,0.5185,0.052]},"tx-dip":{"h5":[1329,0.5026,0.0125],"h10":[1329,0.5124,0.0239],"h20":[1329,0.5079,0.0422]},"bb-mid":{"h5":[3628,0.489,0.0071],"h10":[3628,0.495,0.0154],"h20":[3628,0.5127,0.0317]},"wp-bb10":{"h5":[3402,0.4979,0.0078],"h10":[3402,0.5085,0.019],"h20":[3402,0.5076,0.0297]},"tr-rsi4":{"h5":[5725,0.4791,0.004],"h10":[5725,0.4976,0.0136],"h20":[5725,0.4936,0.0248]},"k-bb":{"h5":[4147,0.5163,0.0107],"h10":[4104,0.5317,0.0254],"h20":[4028,0.5623,0.0477]},"rsi2-a":{"h5":[5598,0.4943,0.0092],"h10":[5598,0.4989,0.0196],"h20":[5598,0.4918,0.0325]},"sw-rsi":{"h5":[5323,0.5174,0.0057],"h10":[5303,0.5237,0.0141],"h20":[5216,0.5541,0.0318]},"ll-vb":{"h5":[43893,0.664,0.0341],"h10":[43791,0.6141,0.0396],"h20":[43589,0.5851,0.052]},"down-stoch":{"h5":[4113,0.4605,0.0035],"h10":[4095,0.4833,0.0104],"h20":[4047,0.4831,0.0178]},"mg-hi":{"h5":[26715,0.4694,0.0024],"h10":[26630,0.4802,0.0082],"h20":[26520,0.4934,0.0205]},"fl-trend":{"h5":[7504,0.4612,0.002],"h10":[7504,0.4772,0.0099],"h20":[7504,0.4877,0.0228]},"bb-sq":{"h5":[2450,0.4437,0.0009],"h10":[2450,0.4743,0.0068],"h20":[2450,0.4686,0.0206]},"tr-ens":{"h5":[4737,0.4881,0.0056],"h10":[4737,0.4986,0.0156],"h20":[4737,0.4997,0.0287]},"tr-bb10":{"h5":[4751,0.4801,0.0053],"h10":[4751,0.5064,0.0157],"h20":[4751,0.4915,0.0261]},"k-bb-merge":{"h5":[2150,0.5233,0.0101],"h10":[2150,0.5223,0.0181],"h20":[2150,0.5274,0.0323]},"rsi2-b":{"h5":[5983,0.4877,0.0077],"h10":[5983,0.4986,0.0187],"h20":[5983,0.5006,0.0335]},"sw-stoch":{"h5":[6223,0.4729,0.0044],"h10":[6218,0.4828,0.0114],"h20":[6212,0.4778,0.0167]},"up-stoch":{"h5":[6459,0.4755,0.0047],"h10":[6455,0.4899,0.0125],"h20":[6449,0.4807,0.02]},"down-ret":{"h5":[2188,0.5306,0.0108],"h10":[2150,0.5209,0.0243],"h20":[2077,0.5479,0.0451]},"fl-pure":{"h5":[14928,0.4709,0.0021],"h10":[14896,0.4822,0.0061],"h20":[14793,0.4989,0.0162]},"wp-rsi2":{"h5":[5466,0.4779,0.0068],"h10":[5466,0.4925,0.0181],"h20":[5466,0.4969,0.031]},"fq-ret2":{"h5":[13187,0.4717,0.0058],"h10":[13187,0.4871,0.017],"h20":[13187,0.4883,0.033]},"bo-20":{"h5":[4775,0.449,0.003],"h10":[4775,0.4639,0.013],"h20":[4775,0.4764,0.0261]},"k-rsi":{"h5":[8021,0.4986,0.006],"h10":[7966,0.5016,0.0158],"h20":[7840,0.5022,0.0283]},"ll-oops":{"h5":[18376,0.5381,0.0114],"h10":[18322,0.5286,0.017],"h20":[18232,0.5193,0.0263]},"minervini":{"h5":[2310,0.4831,0.0109],"h10":[2310,0.5048,0.0227],"h20":[2310,0.4961,0.0441]},"up-gc":{"h5":[14663,0.4522,0.0005],"h10":[14650,0.4577,0.0059],"h20":[14600,0.4749,0.0175]},"k-ma60":{"h5":[2527,0.518,0.0067],"h10":[2478,0.54,0.0232],"h20":[2372,0.6054,0.0517]},"fl-knee":{"h5":[3593,0.4595,0.0058],"h10":[3593,0.4743,0.0124],"h20":[3593,0.4743,0.0265]},"wp-ret2":{"h5":[5589,0.4833,0.0081],"h10":[5589,0.4947,0.0194],"h20":[5589,0.4858,0.0329]},"fq-rsi3":{"h5":[9797,0.4772,0.0041],"h10":[9797,0.4923,0.0133],"h20":[9797,0.4996,0.0277]},"tr-ret7":{"h5":[3320,0.4931,0.0088],"h10":[3320,0.5012,0.0153],"h20":[3320,0.4889,0.0309]},"k-dip5":{"h5":[3442,0.4939,0.0086],"h10":[3441,0.51,0.0217],"h20":[3441,0.5251,0.0447]},"down-streak":{"h5":[6084,0.4801,0.0061],"h10":[6084,0.4878,0.0176],"h20":[6084,0.4944,0.033]},"sw-low10":{"h5":[7335,0.5016,0.0073],"h10":[7335,0.5114,0.0158],"h20":[7335,0.5051,0.0274]},"up-pull":{"h5":[9062,0.4723,0.0055],"h10":[9050,0.4787,0.0125],"h20":[9030,0.4704,0.0217]},"k-ma20":{"h5":[6087,0.5006,0.0054],"h10":[6029,0.5238,0.0206],"h20":[5914,0.5499,0.0397]},"nw-brk":{"h5":[2803,0.4773,0.0094],"h10":[2803,0.492,0.0207],"h20":[2803,0.4877,0.0413]},"nw-lead":{"h5":[2873,0.4688,0.0118],"h10":[2873,0.495,0.0254],"h20":[2873,0.4984,0.0478]},"nw-dip":{"h5":[2783,0.4851,0.0089],"h10":[2783,0.4951,0.0204],"h20":[2783,0.4923,0.0327]},"nw-dry":{"h5":[2984,0.4658,0.0048],"h10":[2984,0.4856,0.0149],"h20":[2984,0.5127,0.0401]},"nw-flow":{"h5":[1516,0.4796,0.0013],"h10":[1516,0.4809,0.0097],"h20":[1516,0.4835,0.0231]}}; // 처음 보는 310종목 과거 신호(신호 다음 거래일 시가에 사서 5·10·20거래일 뒤 종가) [건수, 승률, 평균 수익] — 신호 성적표의 새 데이터 결과와 같은 방식으로 비교하는 기준선
  Object.assign(SM, { CAUTION_FOLDER, CAUTION_IDS, EX_STATS: R37, EX_OOS: OOS, EX_ACC: ACC, EX_BOOK: BOOK, EX_REG: REGB, EX_FWD });
  // 체결 슬리피지(매수·매도 각각 불리하게) 0% → 0.3%일 때 14종목 이익 합계(만 원): 잦은 매매 전략은 체결 비용에 크게 흔들림(나머지는 6~25% 감소)
  const SLIP_RES = { 'll-vb': [4799, -299], 'll-oops': [1701, -175], 'sw-low10': [1131, -21], 'sw-rsi': [687, 5], 'down-streak': [1333, 157] };
  EXAMPLES.forEach((e) => { const r = SLIP_RES[e.id]; if (r) e.note += ` ｜ 주의: 체결 슬리피지 0.3%(매수·매도 각각)를 가정하면 14종목 이익 합계가 ${r[0].toLocaleString('en-US')}만 → ${r[1].toLocaleString('en-US')}만 원으로 줄어 비용에 약한 전략입니다(과거 시험값)`; });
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
  SM.market = SM.market || {};
  SM.rsNow = rsNow; SM.withEarn = withEarn; SM.TEST_IDS = EXAMPLES.filter((e) => /^tx-/.test(e.id)).map((e) => e.id);
  Object.assign(SM, { withBuyAmount, followPlan, forwardEvents, summarizeForward, entryStatusAt, compareToSim, portfolioReplay, buildOrderSheet, exitSignalsAt, sellQtyOf, exitPlan, entrySignalsAt, marketGate, detectSplits, adjustSplits, exprOf, exprLeaves, evalExpr, signalStats, applyWithin });
  Object.assign(SM, { dataInfo, detectFlowUnit, parseOHLCV, parseTable, guessFlowCols, mergeFlow, parseDate, splitTable, guessCols, kindOf, analyzeTable, buildDataset, mergeDatasets, sameStockScore, sma, ema, rsi, macd, bollinger, COND_DEFS, runBacktest, runSplitValidation, overlayLines, blankCfg, closeOn, buyHoldFrom, needsFlow });
  if (typeof module !== 'undefined' && module.exports) module.exports = SM;
})(typeof globalThis !== 'undefined' ? globalThis : this);
