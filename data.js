/* data.js - 저장소에 자동 수집된 자료(data/ 폴더)를 읽어옵니다. 없으면 null/빈 값을 돌려줍니다. */
(function (root) {
  'use strict';
  const SM = (root.SM = root.SM || {});
  const D = (SM.data = { memo: new Map() });
  const bust = () => Math.floor(Date.now() / 60000); // 1분 단위로만 새로 받기
  async function get(p, asText) {
    try {
      const res = await fetch(`${p}?t=${bust()}`, { cache: 'no-cache' });
      if (!res.ok) return null;
      return asText ? await res.text() : await res.json();
    } catch (e) { return null; }
  }
  function memo(key, fn, force) {
    if (!force && D.memo.has(key)) return D.memo.get(key);
    const pr = fn();
    D.memo.set(key, pr);
    return pr;
  }
  D.clear = () => D.memo.clear();

  /* ---------- 내 기기 저장(IndexedDB) + 최근분만 받기 ----------
   * 시세·수급·지수 표는 한 번 받으면 휴대폰에 저장하고, 다음부터는 data/recent.json(모든 종목의 최근 10거래일, 약 10KB)만 받아 끝부분을 바꿔 끼웁니다.
   * 저장본의 앞부분 지문이 저장소와 다르면(액면분할·과거 값 수정) 그 파일만 전체를 다시 받습니다. 인터넷이 끊겨도 저장본으로 열립니다. */
  D.fnv = (str) => { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };
  const dateLines = (text) => String(text || '').split('\n').map((l) => l.trim()).filter((l) => /^\d{4}-\d{2}-\d{2},/.test(l));
  // 저장본 + 최근분 → 새 표. 앞부분이 맞지 않으면 null(전체를 다시 받아야 함)
  D.applyRecent = (local, part) => {
    if (!local || !part || !Array.isArray(part.rows)) return null;
    const all = dateLines(local), head = all.filter((l) => l.slice(0, 10) < part.from);
    if (head.length !== part.n || D.fnv(head.join('\n')) !== part.h) return null;
    const first = String(local).split('\n')[0].trim();
    return (/^\d{4}-/.test(first) ? '' : first + '\n') + head.concat(part.rows).join('\n') + '\n';
  };
  D.store = (function () {
    const mem = new Map(); let dbp = null;
    const idb = () => {
      if (typeof indexedDB === 'undefined') return Promise.resolve(null);
      if (!dbp) dbp = new Promise((ok) => { try { const r = indexedDB.open('sm-data', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); } catch (e) { ok(null); } });
      return dbp;
    };
    const tx = async (mode, fn) => { const db = await idb(); if (!db) return undefined; return new Promise((ok) => { try { const t = db.transaction('files', mode), r = fn(t.objectStore('files')); t.oncomplete = () => ok(r && r.result); t.onerror = () => ok(undefined); t.onabort = () => ok(undefined); } catch (e) { ok(undefined); } }); };
    return {
      async get(k) { const v = await tx('readonly', (s) => s.get(k)); return v === undefined ? (mem.has(k) ? mem.get(k) : null) : v; },
      async set(k, v) { mem.set(k, v); await tx('readwrite', (s) => s.put(v, k)); },
      async clear() { mem.clear(); await tx('readwrite', (s) => s.clear()); },
      async info() { const keys = (await tx('readonly', (s) => s.getAllKeys())) || [...mem.keys()], vals = (await tx('readonly', (s) => s.getAll())) || [...mem.values()]; return { count: keys.length, bytes: vals.reduce((a, v) => a + String(v || '').length, 0) }; },
      _mem: mem,
    };
  })();
  D.stats = { local: 0, full: 0, offline: 0, bars: 0 };
  let persistAsked = false;
  D.recent = (force) => memo('recent', () => get('data/recent.json'), force);
  D.rank = (force) => memo('rank', () => get('data/rank.json'), force); // 외국인·기관 순매수 순위 재료(tools/rank.js)
  async function deltaGet(rel) {
    if (!persistAsked) { persistAsked = true; try { if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* 선택 */ } }
    const rec = await D.recent(), part = rec && rec.files && rec.files[rel];
    const local = await D.store.get(rel);
    if (part && local) { const m = D.applyRecent(local, part); if (m) { if (m !== local) await D.store.set(rel, m); D.stats.local++; return m; } }
    if (!rec && local) { D.stats.offline++; return local; } // 저장소에 닿지 못함 → 저장본으로
    const full = await get(`data/${rel}`, true);
    if (full && part) await D.store.set(rel, full);
    if (full) D.stats.full++;
    return full || local || null;
  }
  D.deltaGet = deltaGet;

  /* ---------- 오늘 종가 채우기: 저녁 수집 전이라도 시세 서버(Cloudflare Worker)의 /bars 로 장 마감 확정 일봉을 덧붙임(저장은 하지 않음) ---------- */
  D.barsBase = () => { try { return String((SM.app && SM.app.getState && SM.app.getState().settings.quoteUrl) || '').trim(); } catch (e) { return ''; } };
  // 장 마감(15:40 한국시간)이 지난 가장 최근 거래일(주말·휴장일 제외)
  D.closedDay = (nowMs) => {
    const now = nowMs == null ? Date.now() : nowMs, H = 3600000; let day = Date.UTC(new Date(now + 9 * H).getUTCFullYear(), new Date(now + 9 * H).getUTCMonth(), new Date(now + 9 * H).getUTCDate());
    for (let k = 0; k < 14; k++, day -= 24 * H) { const dow = new Date(day).getUTCDay(); if (dow === 0 || dow === 6 || !SM.isOpenDay(new Date(day).toISOString().slice(0, 10))) continue; if (day + (15 + 40 / 60) * H - 9 * H > now) continue; return new Date(day).toISOString().slice(0, 10); }
    return '';
  };
  D.fetchBars = async (base, codes, opt) => {
    const f = (opt && opt.fetch) || (typeof fetch === 'function' ? fetch : null); if (!f || !base) return {};
    const list = [...new Set(codes)].filter((c) => /^[0-9A-Z]{6}$/.test(c)), out = {}, chunks = [];
    for (let i = 0; i < list.length; i += 20) chunks.push(list.slice(i, i + 20));
    if (!chunks.length) chunks.push([]);
    await Promise.all(chunks.map(async (ch, i) => {
      try {
        const q = `codes=${ch.join(',')}${i === 0 ? '&idx=KOSPI,KOSDAQ' : ''}&n=10`;
        const r = await f(`${String(base).replace(/\/+$/, '')}/bars?${q}`, { cache: 'no-store' }); if (!r.ok) return;
        const j = await r.json(); for (const b of (j && j.bars) || []) if (b && b.code) out[b.code] = b; if (j && ch.length) D.barsBasis = j.basis === 'krx' ? 'krx' : 'all'; /* 예전 Worker(v4 이하)는 통합 종가를 줌 → 자료 현황에 알림 */
      } catch (e) { /* 이 묶음은 건너뜀 */ }
    }));
    return out;
  };
  D.bars = (force) => memo('bars', async () => {
    const rec = await D.recent(), codes = Object.keys((rec && rec.files) || {}).map((k) => (/^prices\/([0-9A-Z]{6})\.csv$/.exec(k) || [])[1]).filter(Boolean);
    return D.fetchBars(D.barsBase(), codes);
  }, force);
  // 표 끝에 시세 서버의 ‘확정’ 일봉(저장소 마지막 날짜 이후)을 덧붙임
  D.appendBars = (text, rows) => {
    const last = (dateLines(text).pop() || '').slice(0, 10), add = (rows || []).filter((r) => r && r.final && r.d > last && typeof r.line === 'string' && r.line.startsWith(r.d + ','));
    return add.length ? String(text).replace(/\n*$/, '\n') + add.map((r) => r.line).join('\n') + '\n' : text;
  };
  async function withBars(rel, text) {
    const m = /^(prices|flow|index)\/([0-9A-Z]{5,6})\.csv$/.exec(rel); if (!m || !text || !D.barsBase()) return text;
    const want = D.closedDay(), last = (dateLines(text).pop() || '').slice(0, 10); if (!want || last >= want) return text;
    const b = (await D.bars())[m[2]]; if (!b) return text;
    const t = D.appendBars(text, m[1] === 'flow' ? b.f : b.p); if (t !== text) D.stats.bars++;
    return t;
  }
  const tableGet = (rel) => deltaGet(rel).then((t) => withBars(rel, t));
  D.watchlist = async (force) => {
    const w = await memo('watch', () => get('data/watchlist.json'), force);
    const list = Array.isArray(w) ? w : (w && w.stocks) || [];
    return list.filter((s) => s && /^[0-9A-Z]{6}$/.test(String(s.code))).map((s) => ({ code: String(s.code), name: s.name || String(s.code) }));
  };
  D.watchRaw = (force) => memo('watch', () => get('data/watchlist.json'), force); // 저장소의 수집 대상 파일 원본(기간 설정 포함)
  D.status = (force) => memo('status', () => get('data/status.json'), force);
  D.news = (c, force) => memo('news' + c, () => get(`data/news/${c}.json`), force);
  D.dart = (c, force) => memo('dart' + c, () => get(`data/dart/${c}.json`), force);
  D.fin = (c, force) => memo('fin' + c, () => get(`data/fin/${c}.json`), force);
  D.events = (c, force) => memo('events' + c, () => get(`data/events/${c}.json`), force);
  D.pricesCsv = (c, force) => memo('px' + c, () => tableGet(`prices/${c}.csv`), force);
  D.indexCsv = (c, force) => memo('ix' + c, () => tableGet(`index/${c}.csv`), force);
  D.sectorMap = (force) => memo('secmap', () => get('data/sector/map.json'), force); // 종목 → 네이버 세부 업종, 업종 지수 정보(tools/sector.js)
  D.sectorCsv = (ind, force) => memo('sec' + ind, () => get(`data/sector/${ind}.csv`, true), force);
  D.flowCsv = (c, force) => memo('fl' + c, () => tableGet(`flow/${c}.csv`), force);
  // 넓은 종목(data/uni: 앱 자동 수집에 없는 시가총액 상위 300여 종목, 시세·수급만)과 그 종목들의 전략별 오늘 후보(data/cand.json, 수집 직후 GitHub Actions가 계산)
  D.uniStatus = (force) => memo('uniStatus', () => get('data/uni/status.json'), force);
  D.uniPricesCsv = (c, force) => memo('upx' + c, () => get(`data/uni/prices/${c}.csv`, true), force);
  D.uniFin = (c, force) => memo('ufin' + c, () => get(`data/uni/fin/${c}.json`), force);
  D.uniFinOld = (c, force) => memo('ufinh' + c, () => get(`data/uni/finh/${c}.json`), force); // 과거 실적(2016년~), 없을 수 있음
  D.joinQuarters = (old, cur) => { const m = new Map(); for (const q of [].concat(old || [], cur || [])) if (q && q.ym) m.set(q.ym, q); return [...m.values()].sort((a, b) => (a.ym < b.ym ? -1 : 1)); }; // 같은 분기는 최근에 받은 쪽
  D.uniFlowCsv = (c, force) => memo('ufl' + c, () => get(`data/uni/flow/${c}.csv`, true), force);
  D.company = (force) => memo('company', () => get('data/company.json'), force); // 회사 정보(tools/company.js): 업종·시가총액·PER·목표주가 등. 보여 주기만 함
  D.verify = (force) => memo('verify', () => get('data/verify.json'), force); // 자료 검산 결과(tools/verify.js): 이상이 있어 매수 신호에서 빼는 종목
  D.earn = (force) => memo('earn', () => get('data/earn.json'), force); // 종목별 [공시일, 영업이익 증가율](tools/earn.js) — ‘영업이익 증가율’ 조건용
  D.cand = (force) => memo('cand', () => get('data/cand.json'), force);
  D.edge = (force) => memo('edge', () => get('data/edge.json'), force); // 시장 대비 성적·등급(tools/edge.js, 매일 GitHub Actions가 갱신)
  D.scorecard = (force) => memo('scorecard', () => get('data/scorecard-summary.json'), force); // 신호 성적표 요약(매일 GitHub Actions가 갱신)
  // 수집 대상이 아니면 다른 파일은 요청하지 않습니다(404 방지). 상태 파일에 성공으로 기록된 항목만 읽습니다.
  D.all = async (c, force) => {
    const watch = await D.watchlist(force);
    const out = { watch, status: null, news: null, dart: null, fin: null };
    if (!watch.some((w) => w.code === c)) { // 넓은 종목(시세·수급·재무만 받음)
      const us = await D.uniStatus(force).catch(() => null), u = us && us.stocks && us.stocks[c];
      if (u) { out.uni = u; out.uniAt = us.updatedAt; out.fin = u.fin ? await D.uniFin(c, force).catch(() => null) : null; }
      return out;
    }
    out.status = await D.status(force);
    const sst = out.status && out.status.stocks && out.status.stocks[c];
    if (!sst) return out;
    // 이번 실행이 실패했어도 이전에 받은 파일이 있을 수 있으므로 읽는다. 키가 없어 건너뛴 항목만 제외.
    const has = (k) => sst[k] && !(sst[k].skipped && /키/.test(sst[k].skipped));
    const [news, dart, fin] = await Promise.all([has('news') ? D.news(c, force) : null, has('dart') ? D.dart(c, force) : null, has('fin') ? D.fin(c, force) : null]);
    return Object.assign(out, { news, dart, fin });
  };
  // GitHub Pages 주소(아이디.github.io/저장소/)에서 저장소 링크를 만듭니다. 다른 곳에서 열면 null.
  D.repo = () => {
    const m = /^([^.]+)\.github\.io$/i.exec(location.hostname);
    const repo = location.pathname.split('/').filter(Boolean)[0];
    if (!m || !repo) return null;
    const base = `https://github.com/${m[1]}/${repo}`;
    return { owner: m[1], repo, full: `${m[1]}/${repo}`, base, actions: `${base}/actions/workflows/collect.yml`, secrets: `${base}/settings/secrets/actions`, editWatch: `${base}/edit/main/data/watchlist.json`, newSecret: `${base}/settings/secrets/actions/new` };
  };
  // 수집 대상에서 빠진 종목과 그 이유(설정 화면 안내용)
  D.watchExcluded = (stocks) => stocks.map((s) => {
    const code = String(s.code || '').trim();
    if (s.market !== 'KR') return { name: s.name, reason: '해외 종목은 자동 수집을 지원하지 않습니다' };
    if (!/^[0-9A-Z]{6}$/.test(code)) return { name: s.name, reason: code ? `종목코드 “${code}”가 6자리(숫자·영문 대문자) 코드가 아닙니다` : '종목코드가 비어 있습니다' };
    if (!s.collect) return { name: s.name, reason: '이 종목의 자동 수집을 꺼 두었습니다(종목 화면의 ⋯ 메뉴에서 켜기)' };
    return null;
  }).filter(Boolean);
  /* ---------- 종목 검색(이름·초성·코드): data/stocks.json 목록으로 앱 안에서 검색 ---------- */
  D.stockList = (force) => memo('stocklist', () => get('data/stocks.json'), force);
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const normQ = (v) => String(v == null ? '' : v).toLowerCase().replace(/\s+/g, '');
  const choOf = (v) => Array.from(v).map((ch) => { const c = ch.charCodeAt(0) - 0xAC00; return c >= 0 && c <= 11171 ? CHO[Math.floor(c / 588)] : ch; }).join('');
  const MK = { P: '코스피', Q: '코스닥' }, TY = { s: '주식', e: 'ETF', n: 'ETN' };
  function indexOf(rows) { // 처음 한 번만 검색용 값을 만들어 둡니다
    if (rows._idx) return rows._idx;
    return (Object.defineProperty(rows, '_idx', { value: rows.map((r) => { const n = normQ(r[1]); return { r, n, c: choOf(n), code: String(r[0]).toLowerCase() }; }), enumerable: false }), rows._idx);
  }
  const shape = (r) => ({ code: r[0], name: r[1], market: MK[r[2]] || '', type: TY[r[3]] || '주식' });
  // 우선순위: 이름이 입력으로 시작 → 이름에 포함 → 초성 포함. 같은 순위 안에서는 목록 순서(시가총액 큰 순).
  D.searchStocks = (rows, q, limit) => {
    const nq = normQ(q), max = limit || 8;
    if (!nq || !Array.isArray(rows)) return [];
    const idx = indexOf(rows), out = [], seen = new Set();
    const take = (pred) => { for (const e of idx) { if (out.length >= max) return; if (!seen.has(e.r[0]) && pred(e)) { seen.add(e.r[0]); out.push(shape(e.r)); } } };
    if (/^[ㄱ-ㅎ]+$/.test(nq)) { take((e) => e.c.startsWith(nq)); take((e) => e.c.includes(nq)); return out; } // 초성만 입력
    if (/\d/.test(nq) && /^[0-9a-z]+$/.test(nq)) take((e) => e.code.startsWith(nq)); // 숫자가 든 영숫자는 코드 앞부분을 먼저
    take((e) => e.n.startsWith(nq)); take((e) => e.n.includes(nq)); take((e) => e.code.startsWith(nq));
    return out;
  };
  D.stockByCode = (rows, code) => { const c = String(code || '').trim().toUpperCase(); const r = Array.isArray(rows) ? rows.find((x) => x[0] === c) : null; return r ? shape(r) : null; };
  D.MARKER = '<!-- stock-manager:watchlist -->'; // tools/watchlist-issue.js 와 같아야 함
  D.watchRaw = async (force) => memo('watchraw', () => get('data/watchlist.json'), force);
  // 저장소 목록(raw)과 앱의 목록(JSON 문자열)을 비교
  D.watchDiff = (raw, curJson) => {
    const cur = JSON.parse(curJson), list = (r) => (Array.isArray(r) ? r : (r && r.stocks) || []).filter((s) => s && /^[0-9A-Z]{6}$/.test(String(s.code)));
    const rs = list(raw), cs = list(cur), rc = new Set(rs.map((s) => String(s.code))), cc = new Set(cs.map((s) => String(s.code)));
    const rr = raw && !Array.isArray(raw) ? raw : {};
    const added = cs.filter((s) => !rc.has(String(s.code))).map((s) => s.name || s.code), removed = rs.filter((s) => !cc.has(String(s.code))).map((s) => s.name || s.code);
    const optsChanged = (rr.years || null) !== (cur.years || null) || (rr.from || null) !== (cur.from || null) || (rr.to || null) !== (cur.to || null);
    return { same: !added.length && !removed.length && !optsChanged, added, removed, optsChanged, none: !raw };
  };
  // 자동 반영용: 저장소 목록은 그대로 두고 앱에만 있는 종목을 뒤에 더한 목록(제외는 하지 않음). 더할 종목이 없으면 null
  D.watchAddOnly = (raw, curJson) => {
    const cur = JSON.parse(curJson), ok = (s) => s && /^[0-9A-Z]{6}$/.test(String(s.code)), rs = (Array.isArray(raw) ? raw : (raw && raw.stocks) || []).filter(ok);
    const have = new Set(rs.map((s) => String(s.code))), plus = cur.stocks.filter((s) => ok(s) && !have.has(String(s.code)));
    if (!plus.length) return null;
    const base = raw && !Array.isArray(raw) ? raw : {}, out = {};
    for (const k of ['years', 'from', 'to']) if (base[k] != null) out[k] = base[k];
    if (!raw) for (const k of ['years', 'from', 'to']) if (cur[k] != null) out[k] = cur[k];
    out.stocks = rs.concat(plus.map((s) => ({ code: String(s.code), name: s.name })));
    return { json: JSON.stringify(out, null, 2), added: plus.map((s) => s.name || s.code), codes: plus.map((s) => String(s.code)) };
  };
  D.watchBody = (json) => `${D.MARKER}\n앱의 자동 반영 요청입니다. (내용은 고치지 마세요)\n\n\`\`\`json\n${json}\n\`\`\`\n`;
  // “수집 대상 반영” 이슈 주소: GitHub 새 이슈 화면(제목·본문 미리 채움). 저장소 주소를 알 수 없으면 null, 너무 길면 { tooLong: true }
  D.issueUrl = (curJson, opt) => {
    const r = D.repo();
    if (!r) return null;
    const now = !!(opt && opt.now);
    if (now) { // 짧은 요청: 목록을 싣지 않아 종목이 많아도 주소가 길어지지 않음
      const nb = `${D.MARKER}\n<!-- stock-manager:collect-now -->\n앱의 “지금 수집” 버튼으로 만든 요청입니다. 수집 대상 목록은 바꾸지 않고 자료 수집만 바로 실행합니다. 아래 초록색 **Create**(구버전 화면은 Submit new issue) 버튼만 누르세요. (내용은 고치지 마세요)`;
      return `${r.base}/issues/new?title=${encodeURIComponent('수집 대상 반영 · 지금 수집')}&body=${encodeURIComponent(nb)}`;
    }
    const body = `${D.MARKER}\n${now ? '앱의 “지금 수집” 버튼으로 만든 요청입니다. 수집 대상은 바꾸지 않고(저장소의 현재 목록 그대로) 자료 수집을 바로 실행합니다.' : '앱의 “수집 대상 반영” 버튼으로 만든 목록입니다.'} 아래 초록색 **Create**(구버전 화면은 Submit new issue) 버튼만 누르면 반영됩니다. (내용은 고치지 마세요)\n\n\`\`\`json\n${curJson}\n\`\`\`\n`;
    const url = `${r.base}/issues/new?title=${encodeURIComponent(now ? '수집 대상 반영 · 지금 수집' : '수집 대상 반영')}&body=${encodeURIComponent(body)}`;
    return url.length > 7500 ? { tooLong: true } : url;
  };
  // 지금 시각 기준으로 저장소에 이미 있어야 하는 가장 최근 종가 날짜(한국시간): 평일 20:30 이후면 그날, 아니면 직전 평일. 휴일은 알 수 없어 평일만 구분
  // 장중(한국시간 평일 08:55~15:45)인지. 공휴일은 모르므로 시세 서버 응답의 장 상태로 한 번 더 거릅니다
  D.marketWindow = (nowMs) => { const k = new Date((nowMs == null ? Date.now() : nowMs) + 9 * 3600000), dow = k.getUTCDay(), m = k.getUTCHours() * 60 + k.getUTCMinutes(); return dow >= 1 && dow <= 5 && m >= 8 * 60 + 55 && m <= 15 * 60 + 45; };
  // 표(데이터셋)의 마지막 봉을 장중 오늘 줄(date,open,high,low,close,volume)로 바꾸거나 오늘 봉을 덧붙인 새 데이터를 돌려줌(원본·저장본은 건드리지 않음)
  D.withLiveBar = (data, line) => {
    const x = String(line || '').split(','); if (!data || !data.d || x.length < 6) return data; const d0 = x[0].trim(), o = +x[1], h = +x[2], l = +x[3], c = +x[4], v = +x[5];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d0) || ![o, h, l, c].every((n) => n > 0)) return data;
    const n = data.d.length, last = data.d[n - 1]; if (d0 < last) return data;
    const out = {}; for (const k of Object.keys(data)) { const a = data[k]; out[k] = Array.isArray(a) && a.length === n ? a.slice() : a; }
    const setAt = (i) => { out.o[i] = o; out.h[i] = h; out.l[i] = l; out.c[i] = c; if (out.v) out.v[i] = Number.isFinite(v) ? v : out.v[i]; };
    if (d0 === last) setAt(n - 1);
    else { for (const k of Object.keys(out)) if (Array.isArray(out[k]) && out[k].length === n) out[k].push(k === 'd' ? d0 : null); setAt(n); }
    out.live = d0; return out;
  };
  D.expectedClose = (nowMs) => {
    const now = nowMs == null ? Date.now() : nowMs, H = 3600000; let day = Date.UTC(new Date(now + 9 * H).getUTCFullYear(), new Date(now + 9 * H).getUTCMonth(), new Date(now + 9 * H).getUTCDate());
    for (let k = 0; k < 14; k++, day -= 24 * H) { const dow = new Date(day).getUTCDay(); if (dow === 0 || dow === 6 || !SM.isOpenDay(new Date(day).toISOString().slice(0, 10))) continue; if (day + 22.5 * H - 9 * H > now) continue; return new Date(day).toISOString().slice(0, 10); }
    return '';
  };
  // 자동 수집이 늦어졌는지: 평일 밤 9시(한국시간) 수집이 22:30까지는 끝났어야 하는데 마지막 수집 시각(status.updatedAt)이 그보다 이전이면 지연.
  // 휴일에도 수집은 실행되어 updatedAt이 갱신되므로 휴일 때문에 잘못 경고하지 않음. 주말은 기대하지 않음.
  D.collectLate = (updatedAt, nowMs) => {
    const up = Date.parse(updatedAt); if (!Number.isFinite(up)) return { late: false };
    const now = nowMs == null ? Date.now() : nowMs, H = 3600000, kst = (ms) => new Date(ms + 9 * H);
    let day = Date.UTC(kst(now).getUTCFullYear(), kst(now).getUTCMonth(), kst(now).getUTCDate()); // KST 오늘 0시(를 UTC 숫자로)
    for (let k = 0; k < 8; k++, day -= 24 * H) {
      const dow = new Date(day).getUTCDay(); if (dow === 0 || dow === 6) continue;
      const deadline = day + 22.5 * H - 9 * H, runAt = day + (20 + 40 / 60) * H - 9 * H; // 해당 KST 날짜 22:30(마감)과 20:40(그날 수급이 올라오는 때)을 실제 시각으로
      if (deadline > now) continue; // 오늘 마감 전이면 어제로
      return { late: up < runAt, hours: Math.max(0, Math.round((now - up) / H)), expectedRun: new Date(runAt).toISOString() };
    }
    return { late: false };
  };
  // 실시간 현재가: 중계 서버(Cloudflare Worker)에서 종목코드로 시세를 받음. 반환 {quotes: {코드: {...}}, failed: [...], at}
  D.fetchQuotes = async (base, codes, opt) => {
    const list = [...new Set((codes || []).map((c) => String(c).trim().toUpperCase()).filter((c) => /^[0-9A-Z]{6}$/.test(c)))];
    if (!list.length) return { quotes: {}, failed: [], at: '' };
    const f = (opt && opt.fetch) || (typeof fetch === 'function' ? fetch : null); if (!f) throw new Error('이 환경에서는 시세를 받을 수 없습니다');
    const ac = typeof AbortController === 'function' ? new AbortController() : null, to = ac ? setTimeout(() => ac.abort(), (opt && opt.timeoutMs) || 12000) : 0;
    let res; try { res = await f(`${String(base).replace(/\/+$/, '')}/?codes=${encodeURIComponent(list.join(','))}`, { cache: 'no-store', signal: ac ? ac.signal : undefined }); }
    catch (e) { throw new Error(e && e.name === 'AbortError' ? '시세 서버가 응답하지 않습니다(12초)' : '시세 서버에 연결하지 못했습니다. 주소와 인터넷 연결을 확인하세요'); }
    finally { if (to) clearTimeout(to); }
    let j; try { j = await res.json(); } catch (e) { throw new Error('시세 서버 응답을 읽지 못했습니다(주소가 맞는지 확인)'); }
    if (!res.ok || !j || j.ok === false) throw new Error((j && j.error) || `시세 서버 오류(HTTP ${res.status})`);
    const quotes = {}; for (const q of j.quotes || []) if (q && q.code && q.price > 0) quotes[q.code] = q;
    return { quotes, failed: Array.isArray(j.failed) ? j.failed : list.filter((c) => !quotes[c]), at: j.at || '' };
  };
  // 앱의 종목 목록 → 자동 수집 대상 JSON (국내 6자리 코드만)
  D.watchJson = (stocks, opt) => JSON.stringify(Object.assign(typeof opt === 'number' ? { years: opt } : Object.assign(opt && opt.years ? { years: opt.years } : {}, opt && opt.from ? { from: opt.from } : {}, opt && opt.to ? { to: opt.to } : {}), { stocks: stocks.filter((s) => s.market === 'KR' && /^[0-9A-Z]{6}$/.test(String(s.code || '').trim()) && s.collect !== false).map((s) => ({ code: String(s.code).trim(), name: s.name })) }), null, 2);
})(typeof globalThis !== 'undefined' ? globalThis : this);
