/* ui-data.js - 자동 수집 자료(공시·뉴스·재무·시세) 화면과 설정 안내 */
(function (root) {
  'use strict';
  const SM = root.SM, A = SM.app, D = SM.data;
  const { esc } = A, { fmtNum } = SM;
  const ic = SM.ic;
  const ui = A.ui;
  ui.autoTab = 'dart';

  const when = (iso) => { const d = new Date(iso); return Number.isFinite(+d) ? d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; };
  const eok = (v) => (v == null ? '-' : SM.fmtNum(Math.round(v / 1e8)));
  const domain = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
  const KIND = { dart: '공시', news: '뉴스', fin: '재무', prices: '시세', flow: '수급' };

  /* ---------- 종목 화면: 공시·뉴스·재무 ---------- */
  A.autoBody = (st) => `<div id="autoBody" data-code="${esc(st.code || '')}"><p class="muted">불러오는 중…</p></div>`;

  function statusLine(sst) {
    return `<div class="autostat">${Object.keys(KIND).map((k) => {
      const s = sst && sst[k];
      if (!s) return '';
      if (s.ok) return `<span class="as ok">${ic('check')}${KIND[k]} <small>${esc(when(s.at))}</small></span>`;
      if (s.skipped) return `<span class="as skip">${KIND[k]} <small>${esc(s.skipped)}</small></span>`;
      return `<span class="as bad" title="${esc(s.error || '')}">${ic('alert')}${KIND[k]} 오류 <small>${esc(String(s.error || '').slice(0, 90))}</small></span>`;
    }).join('')}</div>`;
  }

  /* 재무 표: 최근 기간부터. 반기보고서의 손익은 2분기 석 달 치라 ‘2분기’로 적음(누적만 있는 드문 경우는 ‘누적’ 표시) */
  const REP = { 11011: [4, '연간'], 11014: [3, '3분기'], 11012: [2, '2분기'], 11013: [1, '1분기'] };
  function finTable(fin) {
    const ps = ((fin && fin.periods) || []).slice().sort((a, b) => b.year - a.year || (REP[b.report] || [0])[0] - (REP[a.report] || [0])[0]).slice(0, 8);
    if (!ps.length) return '<p class="muted">수집된 재무 자료가 없습니다.</p>';
    const pc = (a, b, n) => (a != null && b ? SM.fmtNum(a / b * 100, n) + '%' : '-'), neg = (v) => (v < 0 ? ' class="fall"' : '');
    const row = (p) => { const R = REP[p.report] || [0, p.label], cum = (R[0] === 2 || R[0] === 3) && p.revenue && p.revenue === p.revenueAdd;
      return `<tr${R[0] === 4 ? ' class="yr"' : ''}><td>${String(p.year).slice(2)}년 ${esc(R[1])}${cum ? ' <small class="muted">누적</small>' : ''}${p.fs === '별도' ? '*' : ''}</td><td>${eok(p.revenue)}</td><td${neg(p.op)}>${eok(p.op)}</td><td${neg(p.op)}>${pc(p.op, p.revenue, 1)}</td><td${neg(p.net)}>${eok(p.net)}</td><td>${pc(p.liab, p.equity, 0)}</td></tr>`; };
    return `<div class="tablewrap"><table class="mini fintab"><thead><tr><th>기간</th><th>매출</th><th>영업익</th><th>이익률</th><th>순이익</th><th>부채율</th></tr></thead><tbody>${ps.map(row).join('')}</tbody></table></div><p class="hint">단위 억원 · DART 공시 기준. 분기는 그 석 달 치, 연간은 한 해 전체입니다. 이익률은 영업이익 ÷ 매출, 부채율은 부채 ÷ 자본입니다.${ps.some((p) => p.fs === '별도') ? ' * 자회사를 뺀 별도 기준' : ''}</p>`;
  }
  const outLink = (url, t) => `<div class="btns">${A.linkA(url, esc(t) + ic('ext'), { cls: 'btn sm' })}</div>`;
  const dartUrl = (st) => 'https://dart.fss.or.kr/dsab007/main.do?textCrpNm=' + encodeURIComponent(st.name), newsUrl = (st) => `https://m.stock.naver.com/domestic/stock/${st.code}/news`;
  const tabBar = (tabs) => `<div class="seg2 autotabs">${tabs.map(([k, l]) => `<button class="${ui.autoTab === k ? 'on' : ''}" data-act="autoTab" data-v="${k}">${l}</button>`).join('')}</div>`;
  const TABS = [['dart', '공시'], ['news', '뉴스'], ['fin', '재무'], ['px', '시세·수급']];
  /* 넓은 종목: 시세·수급·재무는 받아 둔 것을 보여 주고, 공시·뉴스는 바깥 화면으로 연결 */
  function uniContent(st, d) {
    const u = d.uni, t = ui.autoTab;
    const body = t === 'fin' ? finTable(d.fin)
      : t === 'px' ? `<p>시세 <b>${esc(u.last || '-')}</b>까지 · 수급 <b>${esc(u.flow || '-')}</b>까지 받았습니다.</p>`
        : `<p class="muted">이 종목은 시세·수급·재무만 자동으로 받습니다. 관심에 넣고 수집 대상에 올리면 ${t === 'news' ? '뉴스' : '공시'}도 여기에 나옵니다.</p>${t === 'news' ? outLink(newsUrl(st), '네이버에서 뉴스 보기') : outLink(dartUrl(st), 'DART에서 공시 찾기')}`;
    return `${tabBar(TABS)}${body}<div class="row between wrap"><small class="muted">넓은 종목 수집 ${esc(when(d.uniAt))}</small></div>`;
  }

  /* 일정 칸: 이미 받은 공시에서 배당·주주총회·실적 관련만 골라 보여 줌(날짜는 공시가 올라온 날) */
  const EV_RE = [['배당', /배당/], ['주총', /주주총회/], ['실적', /잠정\)?실적|실적공시예고|기업설명회/]];
  D.eventNotices = (items) => { const seen = new Set(); return (items || []).map((x) => { const k = EV_RE.find((q) => q[1].test(x.title)); return k ? { kind: k[0], date: x.date, title: x.title, url: x.url } : null; }).filter((x) => { if (!x) return false; const key = x.date + x.kind; if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, 8); };
  function fillNotices(d) {
    const el = document.getElementById('evAuto'); if (!el) return;
    const L = D.eventNotices(d.dart && d.dart.items);
    el.innerHTML = L.length ? `<h4 class="evh">관련 공시 <small class="muted">날짜는 공시가 올라온 날</small></h4><ul class="alist">${L.map((x) => `<li><span class="ad">${esc(x.date.slice(5))}</span><span class="evk">${x.kind}</span><span class="grow">${A.linkA(x.url, esc(x.title) + ic('ext'), { title: x.title })}</span></li>`).join('')}</ul>` : '';
    const c = el.closest('details').querySelector('summary .count'); if (c) c.textContent = Number(c.dataset.own || (c.dataset.own = c.textContent)) + L.length;
  }

  function content(st, d) {
    const code = st.code;
    const btns = `<div class="btns"><button class="btn sm" data-act="goSettings" data-tab="auto">${ic('sliders')}설정 열기</button><button class="btn sm ghost" data-act="autoRefresh">${ic('download')}다시 확인</button></div>`;
    if (d.uni) return uniContent(st, d);
    if (!d.watch.length) return `<div class="empty-note"><p>아직 자동 수집이 설정되지 않았습니다. 설정 화면의 <b>자동 수집</b>에서 키를 등록하고 수집 대상을 올리면, 이곳에 최근 공시·뉴스·재무가 표시됩니다.</p>${btns}</div>`;
    if (!d.watch.some((w) => w.code === code)) return `<div class="empty-note"><p><b>${esc(st.name)}</b>은(는) 자동 수집 대상에 없습니다. 설정 › 자동 수집에서 대상 목록에 추가하세요.</p>${btns}</div>`;
    if (!d.status) return `<div class="empty-note"><p><b>${esc(st.name)}</b>은(는) 수집 대상으로 등록되어 있지만 아직 수집 기록이 없습니다. 저장소 Actions 탭에서 <b>자료 수집</b>을 한 번 실행해 보세요.</p>${btns}</div>`;
    const sst = d.status.stocks && d.status.stocks[code];
    if (!sst) return `<div class="empty-note"><p><b>${esc(st.name)}</b>은(는) 대상 목록에 올라 있지만 다음 수집 때부터 자료가 생깁니다. Actions 탭에서 바로 실행할 수도 있습니다.</p>${btns}</div>`;
    let body = '';
    if (ui.autoTab === 'dart') {
      const items = (d.dart && d.dart.items) || [];
      body = items.length ? `<ul class="alist">${items.slice(0, 12).map((x) => `<li><span class="ad">${esc(x.date.slice(5))}</span>${A.linkA(x.url, esc(x.title) + ic('ext'), { title: x.title })}</li>`).join('')}</ul>` : '<p class="muted">수집된 공시가 없습니다.</p>';
    } else if (ui.autoTab === 'news') {
      const items = (d.news && d.news.items) || [];
      body = items.length ? `<ul class="alist">${items.slice(0, 12).map((x) => `<li><span class="ad">${esc((x.date || '').slice(5, 10))}</span><span class="grow">${A.linkA(x.url, esc(x.title) + ic('ext'), { title: x.title })} <small class="muted">${esc(x.press || domain(x.url))}</small></span></li>`).join('')}</ul><p class="hint">제목과 링크만 보여줍니다. 내용은 원문에서 확인하세요.</p>` : '<p class="muted">수집된 뉴스가 없습니다.</p>';
    } else if (ui.autoTab === 'fin') {
      body = finTable(d.fin);
    } else {
      const px = sst.prices;
      const fl = sst.flow, pxOk = px && px.ok, flOk = fl && fl.ok;
      body = pxOk || flOk ? `${pxOk ? `<p>일봉 <b>${px.count}일</b> 수집됨 · ${px.from ? esc(px.from) + ' ~ ' : '마지막 '}<b>${esc(px.last)}</b>${px.source === 'naver' ? ` <small class="muted">(네이버, 설정 ${esc(px.range || (px.years || '-') + '년')})</small>` : ''}</p>` : ''}${flOk ? `<p>외국인·기관·개인 순매수 <b>${fl.count}일</b> · ${fl.from ? esc(fl.from) + ' ~ ' : '마지막 '}<b>${esc(fl.last)}</b> <small class="muted">(단위: 주${fl.range ? ', 설정 ' + esc(fl.range) : ''})</small></p>` : ''}<div class="btns"><button class="btn sm primary" data-act="autoToBt" data-code="${esc(code)}">${ic('lab')}시뮬레이션으로 불러오기</button></div>${pxOk ? `<p class="hint">${px.source === 'naver' ? '네이버 모바일 증권(비공식 주소)에서 받은 일봉입니다. 한국거래소 정규장 종가라, 저녁까지 거래된 가격을 보여 주는 네이버 첫 화면과 다를 수 있습니다. 장이 끝나기 전의 당일 값은 받지 않습니다.' : '공공데이터포털 시세이며 <b>수정주가가 아닙니다</b>(액면분할·배당 미반영). 당일 시세는 늦게 반영될 수 있어 다음 수집 때 이어받습니다.'}</p>` : ''}${flOk ? '<p class="hint">수급은 네이버 모바일 증권에서 설정한 기간만큼 받고, 이후에는 마지막 날짜 근처부터 이어 붙입니다(수집을 쉬어도 비지 않습니다). 비공식 주소라 형식이 바뀌면 실패할 수 있습니다.</p>' : ''}` : '<p class="muted">수집된 시세·수급이 없습니다.</p>';
    }
    return `${tabBar(TABS)}${body}${statusLine(sst)}
      <div class="row between wrap"><small class="muted">마지막 수집 ${esc(when(d.status.updatedAt))}</small><button class="btn sm ghost" data-act="autoRefresh">${ic('download')}새로고침</button></div>`;
  }

  /* 회사 정보 카드(v1.246): data/company.json. 점수·신호에는 쓰지 않음 */
  const capT = (v) => { if (!(v > 0)) return '-'; const j = Math.floor(v / 10000), e = v % 10000; return j ? `${fmtNum(j, 0)}조${j < 100 && e ? ' ' + fmtNum(e, 0) + '억' : ''}` : fmtNum(e, 0) + '억'; };
  const bae = (v) => (v == null ? '-' : fmtNum(v, v >= 100 ? 0 : 1) + '배'), perT = (x) => (x.per != null ? bae(x.per) : x.loss ? '<span class="fall">적자</span>' : '-');
  D.companyHtml = (st, all) => {
    const I = (all && all.items) || {}, x = I[String(st.code || '').trim()]; if (!x) return `<p class="muted">이 종목의 회사 정보는 아직 없습니다. 자동 수집 종목과 넓은 종목(약 350개)만 받습니다.</p>${/^[0-9A-Z]{6}$/.test(String(st.code || '')) ? outLink(`https://m.stock.naver.com/domestic/stock/${st.code}/total`, '네이버에서 보기') : ''}`;
    const px = st.price > 0 ? st.price : 0, cell = (k, v, s) => `<div><small>${k}</small><b>${v}</b>${s ? `<i>${s}</i>` : ''}</div>`, won = (v) => fmtNum(v, 0) + '원', old = (Date.now() - Date.parse(x.d)) / 864e5 > 10;
    const same = x.ind ? Object.keys(I).filter((c) => c !== st.code && I[c].ind === x.ind && I[c].per > 0).map((c) => I[c].per).sort((a, b) => a - b) : [], mid = same.length >= 4 ? (same[(same.length - 1) >> 1] + same[same.length >> 1]) / 2 : 0;
    let h = `<div class="cohd">${x.ind ? `<b>${esc(x.ind)}</b>` : x.etf ? `<b>${esc(x.etf.toUpperCase())}</b>` : ''}${x.mk ? `<span class="chip off">${x.mk === 'KOSDAQ' ? '코스닥' : x.mk === 'KOSPI' ? '코스피' : esc(x.mk)}</span>` : ''}${(x.flag || []).map((f) => `<span class="chip warnc">⚠️ ${esc(f)}</span>`).join('')}</div>`;
    h += x.etf ? `<div class="cogrid">${cell('따라가는 지수', esc(x.base || '-'))}${cell('운용사', esc(x.by || '-'))}${cell('연 보수', x.fee != null ? x.fee + '%' : '-')}</div>`
      : `<div class="cogrid">${cell('시가총액', capT(x.cap))}${cell('외국인 비율', x.fr != null ? x.fr.toFixed(1) + '%' : '-')}${cell('PER', perT(x), mid ? `같은 업종 중간 ${bae(mid)}` : '')}${cell('예상 PER', x.cper > 0 ? bae(x.cper) : x.cper < 0 ? '<span class="fall">적자 예상</span>' : '-')}${cell('PBR', bae(x.pbr))}${cell('배당수익률', x.div != null ? x.div.toFixed(1) + '%' : '-', x.div != null && x.dy ? x.dy + '년 기준' : '')}</div>`;
    if (x.hi > x.lo && x.lo > 0) { const p = px ? Math.min(100, Math.max(0, ((px - x.lo) / (x.hi - x.lo)) * 100)) : null; h += `<div class="corng"><div class="row between"><small>1년 최저 <b>${won(x.lo)}</b></small><small>1년 최고 <b>${won(x.hi)}</b></small></div><div class="cobar">${p != null ? `<i style="left:${p.toFixed(1)}%"></i>` : ''}</div>${px ? `<small class="muted">지금 ${won(px)} · 최고보다 ${Math.abs((px / x.hi - 1) * 100).toFixed(0)}% ${px > x.hi ? '위' : '아래'}</small>` : ''}</div>`; }
    if (x.tgt > 0) { const g = px ? (x.tgt / px - 1) * 100 : null; h += `<p class="cotgt">증권사 목표주가 평균 <b>${won(x.tgt)}</b>${g != null ? ` <span class="${g >= 0 ? 'rise' : 'fall'}">지금보다 ${g >= 0 ? '+' : ''}${g.toFixed(0)}%</span>` : ''}<br><small class="muted">목표주가는 실제보다 높게 잡히는 편입니다. 살 이유로 쓰지 마세요.</small></p>`; }
    if ((x.peers || []).length) h += `<h4 class="evh">같은 업종 회사 <small class="muted">누르면 그 회사를 봅니다</small></h4><div class="copeers">${x.peers.map(([c, n, cap]) => (I[c] ? `<button type="button" class="cop" data-act="coPeer" data-code="${esc(c)}" data-name="${esc(n)}"><b>${esc(n)}</b><span>${capT(cap)}</span><span>PER ${perT(I[c])}</span></button>` : A.linkA(`https://m.stock.naver.com/domestic/stock/${c}/total`, `<b>${esc(n)}</b><span>${capT(cap)}</span><span>네이버${ic('ext')}</span>`, { cls: 'cop' }))).join('')}</div>`;
    return h + `<p class="hint keep${old ? ' warn' : ''}">네이버 증권 · ${esc(x.d.slice(5).replace('-', '/'))}에 받음${x.py ? ` · 실적은 ${esc(x.py)} 기준` : ''}${old ? ' · 오래된 값입니다' : ''}. 보기만 하는 정보이며 점수와 매매 신호에는 쓰지 않습니다.</p>`;
  };
  async function fillCo(force) {
    const el = document.getElementById('coBody'), st = A.curStock(); if (!el || !st) return; let d = null, err = false; try { d = await D.company(force); } catch (e) { err = !/404/.test(String(e && e.message)); }
    const now = document.getElementById('coBody'), s2 = A.curStock(); if (!now || !s2 || s2.id !== st.id) return; now.innerHTML = err ? '<p class="muted">회사 정보를 읽지 못했습니다. 인터넷 연결을 확인하고 다시 열어 주세요.</p>' : D.companyHtml(st, d);
  }

  async function fillAuto(force) {
    const el = document.getElementById('autoBody');
    if (!el) return;
    const st = A.curStock();
    if (!st) return;
    if (!/^[0-9A-Z]{6}$/.test(String(st.code || '').trim()) || st.market !== 'KR') {
      el.innerHTML = '<p class="muted">자동 수집은 국내 종목(종목코드 6자리)만 지원합니다. 종목 수정에서 종목코드를 입력하세요.</p>';
      return;
    }
    const stc = Object.assign({}, st, { code: st.code.trim() });
    const d = await D.all(stc.code, force);
    const cur = document.getElementById('autoBody');
    if (!cur || cur.dataset.code !== st.code) return; // 그 사이에 화면이 바뀜
    cur.innerHTML = content(stc, d); fillNotices(d);
  }

  /* ---------- 수집 대상 자동 반영(암호): 앱에만 있는 종목을 Worker 를 거쳐 저장소 수집 목록에 더함(추가만) ---------- */
  const SYNC_KEY = 'sm.syncPass', SYNC_SIG = 'sm.syncSig';
  function syncPassGet() { try { return localStorage.getItem(SYNC_KEY) || ''; } catch (e) { return ''; } }
  A.sync = { msg: '', bad: false, busy: false, timer: 0 };
  function syncSay(m) { A.sync.msg = m; const el = document.getElementById('syncMsg'); if (el) el.textContent = m; }
  A.syncWatch = async (opt) => {
    const o = opt || {}, base = cnBase(), pass = syncPassGet();
    if (!base || !pass || A.sync.busy || (A.sync.bad && !o.manual)) return { skip: true };
    A.sync.busy = true;
    try {
      const raw = await D.watchRaw(true), cs = A.getState().settings, cur = D.watchJson(A.getState().stocks, { years: cs.collectYears, from: cs.collectFrom, to: cs.collectTo });
      const r = D.watchAddOnly(raw, cur);
      if (!r) { syncSay('저장소의 수집 대상 목록에 이미 모두 들어 있습니다.'); return { same: true }; }
      const sig = r.json; let last = null; try { last = JSON.parse(localStorage.getItem(SYNC_SIG) || 'null'); } catch (e) { /* 무시 */ }
      if (!o.manual && last && last.sig === sig && Date.now() - last.at < 30 * 60000) return { skip: true }; // 같은 요청을 30분 안에 다시 보내지 않음
      let j; try { const resp = await fetch(base + '/watchlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pass, body: D.watchBody(r.json) }) }); j = await resp.json(); } catch (e) { syncSay('중계 서버에 연결하지 못했습니다. 나중에 다시 시도합니다.'); return { error: true }; }
      if (j && j.ok) { try { localStorage.setItem(SYNC_SIG, JSON.stringify({ sig, at: Date.now() })); } catch (e) { /* 무시 */ } syncSay(j.started === false ? (j.reason || '방금 반영 요청이 있었습니다') : `수집 대상에 추가했습니다: ${r.added.slice(0, 5).join(', ')}${r.added.length > 5 ? ' 외' : ''}. 1~3분 뒤 자료가 들어옵니다.`); if (j.started !== false) A.toast(`수집 대상에 추가했습니다(${r.added.length}개). 1~3분 뒤 자료가 들어옵니다`); A.syncTrack({ names: r.added, codes: r.codes, since: Date.now() - 60000 }); return { sent: true, added: r.added }; }
      if (j && j.setup) { syncSay(j.error || '중계 서버에 자동 반영 설정이 없습니다. 설치 방법을 확인하세요.'); A.sync.bad = true; return { error: true }; }
      A.sync.bad = true; syncSay((j && j.error) || '반영하지 못했습니다'); if (!o.manual) A.toast((j && j.error) || '자동 반영에 실패했습니다', true); return { error: true };
    } catch (e) { syncSay('자동 반영 중 오류: ' + String(e.message || e).slice(0, 80)); return { error: true }; }
    finally { A.sync.busy = false; }
  };

  /* ---------- 반영 후 진행 상황 띠: 수집 대상 반영 → 자료 수집 → 앱에 올라오기까지 화면 위에 표시, 끝나면 자동 새로고침 ---------- */
  const TRK = 'sm.syncTrack';
  const trkBar = () => { let b = document.getElementById('syncBar'); if (!b) { b = document.createElement('div'); b.id = 'syncBar'; b.className = 'syncbar'; b.setAttribute('role', 'status'); b.setAttribute('aria-live', 'polite'); b.hidden = true; document.body.appendChild(b); } return b; };
  // 위쪽 진행 띠: 글자 + 채움(pct, 줄어들지 않음). 화면 맨 위에 자리를 차지해 내용을 가리지 않고 아래로 밀어 냅니다
  let trkPct = 0, trkHideT = 0;
  const trkHide = () => { const b = document.getElementById('syncBar'); if (b) { b.hidden = true; b.innerHTML = ''; } document.body.classList.remove('has-sb'); trkPct = 0; if (trkHideT) { clearTimeout(trkHideT); trkHideT = 0; } };
  const trkShow = (msg, tone, close, pct) => {
    if (!msg) return trkHide();
    const b = trkBar(); if (trkHideT) { clearTimeout(trkHideT); trkHideT = 0; }
    if (b.hidden) trkPct = 0;
    trkPct = tone === 'ok' ? 100 : tone === 'bad' ? trkPct : Math.max(trkPct, pct == null ? trkPct : pct);
    b.hidden = false; b.dataset.tone = tone || ''; b.style.setProperty('--p', Math.round(trkPct) + '%'); document.body.classList.add('has-sb');
    b.innerHTML = `<span class="sb-m">${tone === 'ok' ? '✓ ' : tone === 'bad' ? '⚠ ' : '<i class="sb-spin"></i>'}${esc(msg)}</span>${close ? '<button type="button" class="sb-x" aria-label="닫기">✕</button>' : ''}`;
    const x = b.querySelector('.sb-x'); if (x) x.onclick = trkHide;
    if (tone === 'ok') trkHideT = setTimeout(trkHide, 12000);
  };
  A.progShow = trkShow; A.progHide = trkHide;
  A.sync.track = null;
  A.syncTrack = async (t) => {
    if (!cnBase()) return;
    if (A.sync.track) { const a = A.sync.track; a.names = [...new Set(a.names.concat(t.names || []))]; a.codes = [...new Set(a.codes.concat(t.codes || []))]; a.since = Math.min(a.since, t.since); try { localStorage.setItem(TRK, JSON.stringify(a)); } catch (e) { /* 무시 */ } return; }
    const tr = A.sync.track = { names: t.names || [], codes: t.codes || [], since: t.since || Date.now() - 60000 };
    try { localStorage.setItem(TRK, JSON.stringify(tr)); } catch (e) { /* 무시 */ }
    const label = () => (tr.names.length > 2 ? tr.names.slice(0, 2).join(', ') + ` 외 ${tr.names.length - 2}개` : tr.names.join(', '));
    const done = (msg, tone) => { A.sync.track = null; try { localStorage.removeItem(TRK); } catch (e) { /* 무시 */ } trkShow(msg, tone, true); };
    try {
      const base = cnBase(); let run = null;
      for (let k = 0; k < 90; k++) { // 최대 약 15분
        const s = await cnJson(`${base}/collect/status`).catch(() => null);
        run = s && s.ok && s.run && Date.parse(s.run.created) >= tr.since ? s.run : null;
        if (!run) trkShow(`${label()}: 수집 대상에 넣는 중… (보통 1분 안팎)`, '', false, 12);
        else if (run.status !== 'completed') { const mins = (Date.now() - Date.parse(run.created)) / 60000; trkShow(`${label()}: 자료 수집 중… ${Math.max(1, Math.round(mins))}분째 (보통 2~4분)`, '', false, 30 + Math.min(50, (mins / 4) * 50)); }
        else break;
        await cnWait(Math.min(A.cnPollMs, 10000));
      }
      if (!run || run.status !== 'completed') return done(`${label()}: 수집이 아직 끝나지 않았습니다. 설정 › 최근 수집 상태에서 확인하세요`, 'bad');
      if (run.conclusion !== 'success') return done(`${label()}: 수집이 실패했습니다(${run.conclusion || '알 수 없음'}). 설정 › 자동 수집에서 이유를 확인하세요`, 'bad');
      trkShow(`${label()}: 수집 완료 · 앱에 올라오기를 기다리는 중…`, '', false, 85);
      for (let k = 0; k < 18; k++) { const rec = await D.recent(true).catch(() => null); if (rec && Date.parse(rec.at) >= Date.parse(run.created)) break; await cnWait(Math.min(A.cnPollMs, 10000)); }
      await A.refreshPrices().catch(() => {});
      const st = await D.status(true).catch(() => null), per = tr.codes.map((c) => { const x = st && st.stocks && st.stocks[c]; return x && x.prices && x.prices.ok ? 1 : 0; });
      const okN = per.reduce((a, v) => a + v, 0);
      done(okN === tr.codes.length ? `${label()}: 자료가 들어왔습니다. 차트와 수급을 볼 수 있습니다` : `${label()}: 수집은 끝났지만 시세를 받지 못한 종목이 있습니다(${tr.codes.length - okN}개). 설정 › 자동 수집에서 이유를 확인하세요`, okN === tr.codes.length ? 'ok' : 'bad');
      A.render();
    } catch (e) { done(`${label()}: 진행 상황을 확인하지 못했습니다(${String(e.message || e).slice(0, 60)})`, 'bad'); }
  };
  setTimeout(() => { try { const t = JSON.parse(localStorage.getItem(TRK) || 'null'); if (t && t.names && Date.now() - t.since < 20 * 60000 && cnBase()) A.syncTrack(t); else if (t) localStorage.removeItem(TRK); } catch (e) { /* 무시 */ } }, 1500); // 앱을 닫았다 열어도 이어서 확인
  const syncSoon = () => { if (A.sync.timer) clearTimeout(A.sync.timer); A.sync.timer = setTimeout(() => { A.sync.timer = 0; if (cnBase() && syncPassGet()) A.syncWatch(); }, 6000); };
  ['home', 'stocks', 'settings'].forEach((v) => { A.afterRender[v] = ((o) => () => { if (o) o(); syncSoon(); })(A.afterRender[v]); });
  A.afterRender.stocks = ((o) => () => { if (o) o(); fillCo(false); fillAuto(false); })(A.afterRender.stocks);

  /* ---------- 설정: 자동 수집 카드 ---------- */
  // “수집 대상 반영” 버튼: GitHub 이슈 화면을 새 창으로 엽니다(제출만 누르면 목록 갱신과 수집이 자동 실행). 토큰은 쓰지 않습니다.
  function issueBtn(json) {
    const u = D.issueUrl(json);
    if (!u) return `<span class="btn" aria-disabled="true" title="GitHub Pages 주소로 열었을 때만 쓸 수 있습니다" style="opacity:.5">${ic('stocks')}수집 대상 반영 (GitHub Pages에서만)</span>`;
    if (u.tooLong) return `<span class="btn" aria-disabled="true" style="opacity:.5">${ic('stocks')}목록이 너무 길어 이슈로는 반영할 수 없습니다. 아래 “GitHub에서 편집”을 쓰세요</span>`;
    return `<a class="btn primary" id="issueBtn" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${ic('stocks')}수집 대상 반영 (GitHub에서 Create 한 번)${ic('ext')}</a>`;
  }
  // “지금 수집” 버튼: 저장소의 현재 수집 목록 그대로 이슈 화면을 열어 Create 한 번으로 수집을 바로 실행(토큰 없음)
  function nowUrl() { const u = D.issueUrl('', { now: true }); return u && !u.tooLong ? u : null; } // 목록 없이 짧은 요청: 저장소 주소만 알면 됨
  function nowBtn() { const u = nowUrl(); return u ? `<a class="btn" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${ic('download')}지금 수집 (Create 한 번)${ic('ext')}</a>` : ''; }
  /* ---------- 실시간 현재가(선택): 중계 서버 주소 등록, 현재가 새로고침 ---------- */
  A.quotes = { at: '', map: {}, busy: false }; // 마지막으로 받은 시세(아침 체크리스트의 갭 확인에도 씀)
  /* ---------- ⚡ 지금 수집(원버튼): 시세 서버(Worker)가 GitHub ‘자료 수집’을 바로 실행 → 끝날 때까지 지켜보다가 자동으로 새로고침 ---------- */
  A.cn = { busy: false, msg: '', pct: 0, short: '', codes: null, t: 0 };
  // 진행 표시는 위쪽 띠(A.progShow)가 맡고, 버튼은 진행 중에 ‘수집 중…’ 글자로 바뀌어 눌리지 않게만 합니다
  A.cnView = (code) => { const c = A.cn; return { on: !!c.busy && (!c.codes || (code != null && c.codes.includes(String(code).toUpperCase()))), short: '수집 중…' }; };
  A.cnPaint = () => { const c = A.cn; document.querySelectorAll('button.upd[data-act=collectStock], button.cnmain').forEach((b) => { const code = b.dataset.code, mine = !!c.busy && (!c.codes ? b.classList.contains('cnmain') : (code != null && c.codes.includes(String(code).toUpperCase()))); if (mine) { b.textContent = '수집 중…'; b.setAttribute('aria-busy', 'true'); } else { b.removeAttribute('aria-busy'); if (b.dataset.label) b.textContent = b.dataset.label; } }); };
  A.cnPollMs = 15000; // 진행 확인 간격(테스트에서 줄임)
  const WORKER_V = 6; /* tools/quote-worker.mjs 의 WORKER_V 와 같게 */
  const cnBase = () => String(A.getState().settings.quoteUrl || '').trim().replace(/\/+$/, '');
  async function cnJson(url, init) {
    let r; try { r = await fetch(url, Object.assign({ cache: 'no-store' }, init || {})); } catch (e) { throw new Error('시세 서버에 연결하지 못했습니다'); }
    let j; try { j = await r.json(); } catch (e) { throw new Error(r.status === 404 ? '시세 서버 코드가 예전 버전입니다. 설정 › 자동 수집에서 Worker 코드를 다시 복사해 붙여 넣으세요' : `시세 서버 응답을 읽지 못했습니다(HTTP ${r.status})`); }
    return j;
  }
  const cnWait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  A.collectNow = async (o) => {
    const codes = o && Array.isArray(o.codes) ? o.codes : null, what = o && o.label ? `${o.label} ` : '';
    const base = cnBase();
    if (!base) { const u = nowUrl(); if (u) { window.open(u, '_blank', 'noopener'); A.toast(codes ? `GitHub 화면의 ‘종목 코드만 수집’ 칸에 ${codes.join(',')} 를 넣고 초록색 버튼을 누르세요. (설정 › 자동 수집에서 ⚡ 지금 수집을 설정하면 앱에서 바로 됩니다)` : 'GitHub 화면에서 초록색 Create 를 누르면 수집이 시작됩니다'); } else A.toast('저장소 주소를 알 수 없습니다', true); return; }
    if (A.cn.busy) { A.toast(A.cn.msg || '수집 진행 상황을 확인하는 중입니다'); return; }
    const who = codes && o && o.label ? o.label : '전체 종목';
    const set = (msg, pct, short) => { A.cn.msg = msg; A.cnPaint(); if (msg || short) A.progShow(`${who}: ${msg || short}`, '', false, pct); };
    A.cn.busy = true; A.cn.codes = codes ? codes.map(String) : null; A.cn.pct = 0; A.cn.msg = ''; A.cn.short = '요청 중'; A.render(); set('수집을 요청하는 중…', 8, '요청 중');
    let fail = '', okDone = false;
    try {
      const t0 = Date.now(), j = await cnJson(`${base}/collect${codes ? '?codes=' + encodeURIComponent(codes.join(',')) : ''}`, { method: 'POST' });
      if (!j.ok) { if (j.setup) { const u = nowUrl(); A.toast('시세 서버에 GitHub 연결(GH_TOKEN·GH_REPO)이 아직 없습니다. 설정 › 자동 수집 › “⚡ 지금 수집 설정”을 따라 하세요' + (u ? ' (이번에는 GitHub 화면으로 엽니다)' : ''), true); if (u) window.open(u, '_blank', 'noopener'); return; } throw new Error(j.error || '수집을 시작하지 못했습니다'); }
      set(j.started ? '수집을 시작했습니다' : '이미 진행 중인 수집에 이어 붙었습니다', 20);
      A.toast(j.started ? (codes ? `${what}자료 수집을 시작했습니다. 보통 1~3분 — 끝나면 자동으로 반영합니다` : '수집을 시작했습니다. 보통 2~4분 — 끝나면 자동으로 반영합니다') : `${j.reason} — 끝나면 자동으로 반영합니다`);
      const since = j.started ? t0 - 60000 : Date.parse((j.run && j.run.created) || '') || t0 - 600000;
      let run = null;
      for (let k = 0; k < 48; k++) { // 최대 약 12분
        await cnWait(A.cnPollMs);
        const s = await cnJson(`${base}/collect/status`).catch(() => null);
        run = s && s.ok && s.run && Date.parse(s.run.created) >= since ? s.run : run;
        if (!run) { set('수집 대기 중…', 25); continue; }
        if (run.status !== 'completed') { const mins = (Date.now() - Date.parse(run.created)) / 60000; set(`자료 수집 중… ${Math.max(1, Math.round(mins))}분째 (보통 2~4분)`, 30 + Math.min(50, (mins / 4) * 50)); continue; }
        break;
      }
      if (!run || run.status !== 'completed') { fail = '수집이 아직 끝나지 않았습니다. 몇 분 뒤 ⟳ 현재가 새로고침을 눌러 주세요'; return; }
      if (run.conclusion !== 'success') { fail = `수집이 실패했습니다(${run.conclusion || '알 수 없음'}). 설정 › 자동 수집에서 이유를 확인하세요`; return; }
      set('수집 완료 · 앱에 올라오기를 기다리는 중…', 85); // GitHub Pages 반영까지 보통 1분 안팎
      for (let k = 0; k < 16; k++) {
        const rec = await D.recent(true);
        if (rec && Date.parse(rec.at) >= Date.parse(run.created)) break;
        set('수집 완료 · 앱에 올라오기를 기다리는 중…', Math.min(95, 86 + k));
        await cnWait(Math.min(A.cnPollMs, 15000));
      }
      set('새 자료를 불러오는 중…', 98);
      await A.refreshPrices();
      okDone = true; A.progShow(`${who}: 자료가 들어왔습니다`, 'ok', true);
    } catch (e) { fail = e.message || '지금 수집에 실패했습니다'; }
    finally { const bad = !!fail; A.cn.busy = false; A.cn.msg = ''; A.cn.codes = null; A.cn.pct = 0; A.cn.short = ''; if (bad) { A.toast(fail, true); A.progShow(`${who}: ${fail}`, 'bad', true); } else if (!okDone) A.progHide(); A.render(); }
  };
  A.collectBtn = (cls) => cnBase() ? `<button class="btn cnmain ${cls || 'sm'}" data-label="⚡ 지금 수집" type="button" data-act="collectNow" ${A.cn.busy ? 'aria-busy="true"' : ''} title="GitHub 자료 수집을 지금 실행하고, 끝나면 자동으로 반영">${A.cn.busy && !A.cn.codes ? '수집 중…' : '⚡ 지금 수집'}</button>` : '';
  A.storeLine = async () => {
    const el = document.getElementById('storeInfo'); if (!el) return;
    const i = await D.store.info().catch(() => null), s = D.stats;
    el.textContent = i ? `이 기기에 표 ${i.count}개 저장(약 ${(i.bytes / 1048576).toFixed(1)}MB) · 이번 실행: 저장본 사용 ${s.local} · 전체 받기 ${s.full}${s.bars ? ` · 시세 서버로 오늘 일봉 ${s.bars}` : ''}${s.offline ? ` · 오프라인 ${s.offline}` : ''}` : '이 브라우저는 기기 저장을 지원하지 않습니다';
  };
  const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  A.quoteCard = () => {
    const url = A.getState().settings.quoteUrl || '';
    return `<section class="card" id="quoteCard" data-tone="sky"><h2>실시간 현재가 <small class="muted">선택 · 장중 자동 갱신 가능</small></h2>
      <p class="hint">브라우저 앱은 네이버 시세를 직접 받을 수 없어서, 내 무료 중계 서버(Cloudflare Worker)를 한 번 만들어 주소를 넣으면 홈·종목 화면의 <b>⟳ 실시간</b> 버튼으로 보유·관심 종목의 현재가를 갱신할 수 있습니다. 키·로그인은 필요 없고 시세 조회만 합니다. 비공식 주소를 쓰므로 바뀌면 동작하지 않을 수 있고, 주문 전에는 증권사 화면으로 확인하세요.</p>
      <label class="sg"><span>중계 서버 주소 (https://…workers.dev)</span><input class="inp" data-change="quoteUrl" value="${esc(url)}" placeholder="https://quote.내계정.workers.dev" inputmode="url" autocapitalize="off"></label>
      <label class="chk"><input type="checkbox" data-change="liveOn" ${A.getState().settings.liveOn ? 'checked' : ''}> 앱을 열어 둔 동안 장중에 현재가·오늘 봉 자동 갱신</label>
      <label class="sg"><span>갱신 간격</span><select class="inp" data-change="liveSec">${[15, 30, 60, 120].map((v) => `<option value="${v}" ${A.getState().settings.liveSec === v ? 'selected' : ''}>${v}초</option>`).join('')}</select></label>
      <p class="hint keep">앱 화면이 켜져 있고 보이는 동안, <b>평일 장중(08:55~15:45)에만</b> 조회합니다. 앱을 닫거나 다른 앱·탭으로 가면 멈추고 돌아오면 다시 시작합니다(백그라운드에서는 돌지 않습니다). 비공식 시세라 몇 분 지연될 수 있고, 너무 짧게 하면 차단될 수 있어 30초 이상을 권합니다. 종가 기준 전략 신호(B·S, 후보)는 이 값으로 바뀌지 않습니다.</p>
      <div class="btns"><button class="btn primary" type="button" data-act="quoteTest" ${url ? '' : 'disabled'}>연결 시험 (삼성전자)</button><button class="btn" type="button" data-act="quoteCopyCode">${ic('note')}Worker 코드 복사</button></div>
      <details class="box"><summary>설치 방법 (처음 한 번, 약 5분)</summary><ol class="steps"><li>cloudflare.com 에서 무료 가입 → <b>Workers &amp; Pages</b> → <b>Create</b> → <b>Hello World</b> 로 Worker 만들기(이름 예: quote).</li><li><b>Edit code</b> 를 열고 안의 코드를 모두 지운 뒤, 위 <b>Worker 코드 복사</b>로 복사한 내용을 붙여 넣고 <b>Deploy</b>.</li><li>(권장) Worker 설정 › Variables 에 <code>ALLOW_ORIGIN</code> = 이 앱 주소(예: https://내계정.github.io)를 넣으면 내 앱에서만 응답합니다.</li><li>Worker 주소(…workers.dev)를 위 칸에 붙여 넣고 <b>연결 시험</b>을 눌러 삼성전자 현재가가 나오면 완료입니다.</li></ol></details>
      <h3>⚡ 지금 수집 · 오늘 종가</h3>
      <p class="hint">이 주소가 있으면 장 마감(15:40) 뒤에는 저녁 수집 전이라도 오늘 일봉을 시세 서버에서 채워 시뮬·신호에 씁니다. 아래 설정까지 하면 <b>⚡ 지금 수집</b> 한 번으로 GitHub 수집을 바로 실행하고, 끝나면 자동으로 반영합니다.</p>
      <p class="hint tokexp"><span class="redq">${A.help('GitHub 토큰에는 만료일이 있습니다(만들 때 정한 날짜, 보통 1년).\n만료되면 ⚡ 지금 수집이 “GH_TOKEN 권한” 오류를 내고, Cloudflare 예약 수집도 멈춥니다.\n\n【바꾸는 방법】\n1. GitHub › 프로필 › Settings › Developer settings › Personal access tokens › Fine-grained tokens\n2. 기존 토큰(stock-collect)을 눌러 Regenerate token(만료일 새로 정해 다시 만들기)\n3. 새로 나온 github_pat_… 값을 복사\n4. Cloudflare › Workers › quote › Settings › Variables and secrets › GH_TOKEN 의 연필(편집) → 새 값 붙여 넣고 Deploy\n5. 앱에서 설정 › 최근 수집 상태로 확인\n\n토큰은 이 앱·채팅·코드에 붙여 넣지 말고 Cloudflare Secret 칸에만 넣으세요. 만료 일주일 전쯤 GitHub가 메일로 알려 줍니다.').replace('class="qm"', 'class="qm warn"')}</span> <b>토큰 만료일</b>이 지나면 수집이 멈춥니다 — 바꾸는 방법은 빨간 ?를 눌러 확인하세요.</p>
      <div class="btns">${A.collectBtn('') || '<button class="btn" type="button" disabled>⚡ 지금 수집 (주소 먼저)</button>'}<button class="btn" type="button" data-act="collectStatus" ${url ? '' : 'disabled'}>최근 수집 상태</button></div>
      <details class="box"><summary>⚡ 지금 수집 설정 (처음 한 번, 약 5분)</summary><ol class="steps">
        <li>위 <b>Worker 코드 복사</b> → Cloudflare 의 Worker <b>Edit code</b>에 다시 붙여 넣고 <b>Deploy</b> (새 기능이 들어간 코드).</li>
        <li>GitHub › 오른쪽 위 프로필 › <b>Settings › Developer settings › Personal access tokens › Fine-grained tokens › Generate new token</b>: Repository access 는 <b>Only select repositories</b> 로 이 저장소만, Permissions 의 <b>Actions</b> 를 <b>Read and write</b> 로. 만료일은 1년 정도.</li>
        <li>Cloudflare Worker › <b>Settings › Variables and Secrets › Add</b>: 종류 <b>Secret</b>, 이름 <code>GH_TOKEN</code>, 값에 방금 만든 토큰. 한 번 더 <b>Add</b>: 종류 <b>Text</b>, 이름 <code>GH_REPO</code>, 값 <code>${esc((D.repo() && D.repo().full) || '계정/저장소이름')}</code>. <b>토큰은 이 Secret 칸에만</b> 넣고 앱·채팅·메모에는 넣지 마세요.</li>
        <li>(권장) Worker › <b>Settings › Trigger Events › Add › Cron Triggers</b>에 네 개를 넣습니다(적는 시각은 UTC).<br>저녁 수집(평일 21:05·22:05): <code>5 12 * * MON-FRI</code> · <code>5 13 * * MON-FRI</code><br>아침 모의 주문(평일 08:31·08:41): <code>31 23 * * SUN-THU</code> · <code>41 23 * * SUN-THU</code><br>GitHub 예약은 몇 시간씩 밀릴 때가 있어 대신 제때 시작합니다. 그날 수급이 저녁 8시 반~9시에 올라와 그 뒤에 수집합니다. 20:40 뒤 전체 수집이 이미 끝났으면 건너뛰고, 모의 자동 주문을 켜지 않았으면 아침에는 아무 주문도 하지 않습니다.</li>
        <li>여기서 <b>최근 수집 상태</b>를 눌러 마지막 수집이 보이면 완료입니다.</li></ol></details>
      <details class="afold" ${A.foldAttr('qcMore')}><summary><b>그 밖의 설정</b> <small class="muted">멈춤 알림 · 수집 대상 자동 반영 · 기기 저장</small></summary>
      <h3>🔔 멈춤 알림 <small class="muted">텔레그램</small></h3>
      <p class="hint">거래일 밤 10시 25분에 수집·검산·신호 계산·가상 계좌가 그날 것까지 끝났는지 확인하고, <b>문제가 있을 때만</b> 텔레그램으로 알립니다. 수집이 안 됐으면 한 번 다시 시작하고 11시 25분에 결과를 알려 줍니다. 감시가 살아 있는지 알 수 있게 월요일 밤에는 정상이어도 한 번 보냅니다.</p>
      <details class="box" id="watchHelp"><summary>🔔 멈춤 알림 설정 (처음 한 번, 약 10분)</summary><ol class="steps">
        <li>위 <b>Worker 코드 복사</b> → Cloudflare Worker <b>Edit code</b>에 다시 붙여 넣고 <b>Deploy</b>.</li>
        <li>Cloudflare Worker › <b>Settings › Variables and Secrets › Add</b>: 종류 <b>Secret</b>, 이름 <code>TG_TOKEN</code>, 값은 텔레그램 봇 토큰. 한 번 더 <b>Add</b>: 종류 <b>Secret</b>, 이름 <code>TG_CHAT</code>, 값은 채팅 번호. GitHub에 넣은 것과 같은 값입니다(GitHub는 저장한 값을 다시 보여 주지 않으므로, 토큰은 텔레그램 <b>@BotFather</b> › <code>/mybots</code> › 내 봇 › <b>API Token</b>에서 다시 볼 수 있습니다). <b>앱·채팅·메모에는 넣지 마세요.</b></li>
        <li>Worker › <b>Settings › Trigger Events › Add › Cron Triggers</b>에 하나를 더합니다(UTC로 적음, 평일 22:25·23:25): <code>25 13,14 * * MON-FRI</code></li>
        <li>여기서 <b>최근 수집 상태</b>를 눌러 <b>‘멈춤 알림 준비됨’</b>이 보이면 완료입니다. 예약까지 맞는지는 월요일 밤 10시 25분쯤 오는 확인 메시지로 알 수 있습니다.</li></ol></details>
      <h3>🔐 수집 대상 자동 반영 <small class="muted">암호 방식</small></h3>
      <p class="hint">종목을 추가하면 <b>수집 대상 목록에 자동으로 더하고</b> 바로 수집합니다(GitHub 이슈 화면을 열 필요 없음). 안전을 위해 <b>추가만 자동</b>이고, 목록에서 빼는 것은 계속 ‘수집 대상 반영’ 버튼으로 합니다. 암호를 모르면 아무도 목록을 바꿀 수 없습니다.</p>
      <label class="sg"><span>자동 반영 암호 (이 기기에만 저장)</span><input class="inp" type="password" data-change="syncPass" value="${esc(syncPassGet())}" placeholder="Worker의 SYNC_PASS 와 같은 암호" autocomplete="off" autocapitalize="off"></label>
      <p class="hint keep" id="syncMsg">${esc((A.sync && A.sync.msg) || (syncPassGet() ? (url ? '암호가 입력되어 있습니다. 새 종목을 추가하면 자동으로 반영됩니다.' : '위 중계 서버 주소를 먼저 넣으세요.') : '암호를 넣으면 자동 반영이 켜집니다.'))}</p>
      <div class="btns"><button class="btn" type="button" data-act="syncNow" ${url && syncPassGet() ? '' : 'disabled'}>지금 반영 확인</button></div>
      <details class="box"><summary>🔐 자동 반영 설정 (처음 한 번, 약 3분)</summary><ol class="steps">
        <li>위 <b>Worker 코드 복사</b> → Cloudflare Worker <b>Edit code</b>에 다시 붙여 넣고 <b>Deploy</b>.</li>
        <li>Cloudflare Worker › <b>Settings › Variables and Secrets › Add</b>: 종류 <b>Secret</b>, 이름 <code>SYNC_PASS</code>, 값은 <b>8자 이상 새 암호</b>(다른 곳에 쓰는 비밀번호는 쓰지 마세요). 기존 <code>GH_TOKEN</code>·<code>GH_REPO</code> 설정을 그대로 씁니다(토큰 권한도 그대로).</li>
        <li>위 입력칸에 같은 암호를 한 번 넣으면 끝입니다. 암호는 채팅·코드에 붙여 넣지 마세요.</li></ol></details>
      <h3>내 기기 저장</h3>
      <p class="hint">한 번 받은 시세·수급 표는 이 기기에 저장하고, 다음부터는 최근 10거래일 묶음(약 10KB)만 받아 붙입니다. 과거 값이 바뀌면(액면분할 등) 그 종목만 다시 받습니다.</p>
      <p class="muted" id="storeInfo">확인 중…</p>
      <div class="btns"><button class="btn" type="button" data-act="storeClear">기기 저장 자료 지우기</button></div></details></section>`;
  };
  // 보유·관심 국내 종목(또는 지정한 한 종목)의 현재가를 지금 시세로 갱신
  A.refreshQuotes = async (opt) => {
    const S = A.getState(), base = S.settings.quoteUrl;
    if (!base) { if (!(opt && opt.quiet)) A.toast('설정 › 자동 수집에서 실시간 현재가 주소를 먼저 등록하세요', true); return null; }
    if (A.quotes.busy) return null;
    const stocks = S.stocks.filter((s) => s.market === 'KR' && /^[0-9A-Z]{6}$/.test(String(s.code || '').trim()) && (!opt || !opt.id || s.id === opt.id));
    const codes = [...new Set(stocks.map((s) => String(s.code).trim().toUpperCase()))];
    if (!codes.length) { A.toast('시세를 받을 국내 종목이 없습니다', true); return null; }
    A.quotes.busy = true; if (!(opt && opt.quiet)) A.toast('현재가를 받는 중…');
    try {
      const r = await D.fetchQuotes(base, codes); let n = 0;
      for (const s of stocks) { const q = r.quotes[String(s.code).trim().toUpperCase()]; if (q) { A.quotes.map[q.code] = q; if (SM.applyLivePrice(s, q)) n++; } }
      A.quotes.at = new Date().toISOString(); A.save(); A.render();
      const got = Object.keys(r.quotes).length;
      if (!(opt && opt.quiet)) A.toast(`현재가 ${got}종목 확인 · ${n}종목 갱신 (${hhmm(new Date())})${r.failed.length ? ` · 못 받음 ${r.failed.length}` : ''}`, got === 0);
      return r;
    } catch (e) { A.toast((opt && opt.quiet ? '실시간 시세 실패: ' : '') + e.message, true); return null; }
    finally { A.quotes.busy = false; }
  };
  /* ---------- 현재가 새로고침: ① 저장소의 자동 수집 자료를 새로 읽어 최신 종가 반영 ② (중계 서버가 있으면) 지금 시세 ---------- */
  A.refreshPrices = async (opt) => {
    const S = A.getState(), id = opt && opt.id, before = new Map(S.stocks.map((s) => [s.id, s.price + '|' + s.priceAt + '|' + s.priceSrc]));
    if (A.pxBusy) return; A.pxBusy = true; A.toast('현재가를 새로 읽는 중…');
    try {
      D.clear(); await A.collectInit(true);
      if (A.collect.err) { A.toast('저장소의 자동 수집 자료를 읽지 못했습니다. 인터넷 연결과 설정 › 자동 수집을 확인하세요', true); return; }
      const st = A.collect.status, auto = S.stocks.filter((s) => s.market === 'KR' && s.collect !== false && (!id || s.id === id) && st && st.stocks && st.stocks[String(s.code || '').trim()] && st.stocks[String(s.code || '').trim()].prices && st.stocks[String(s.code || '').trim()].prices.ok);
      const lasts = auto.map((s) => st.stocks[String(s.code).trim()].prices.last).filter(Boolean).sort(), last = lasts[lasts.length - 1] || '';
      const changed = S.stocks.filter((s) => (!id || s.id === id) && before.get(s.id) !== (s.price + '|' + s.priceAt + '|' + s.priceSrc)).length;
      const exp = D.expectedClose(); let msg = auto.length ? `자동 수집 ${auto.length}종목 확인 · 종가 기준일 ${last.slice(5)}${changed ? ` · ${changed}종목 갱신` : ' · 변경 없음'}` : '자동 수집 종목이 없습니다';
      let warn = false; if (auto.length && last && exp && last < exp) { msg += ` — 저장소에는 아직 ${exp.slice(5)} 종가가 없습니다(수집 전). 홈의 “지금 수집”을 눌러 주세요`; warn = true; }
      if (S.settings.quoteUrl) {
        const r = await A.refreshQuotes(id ? { id, quiet: true } : { quiet: true });
        if (r) { const got = Object.keys(r.quotes).length; msg += ` · 실시간 ${got}종목${r.failed.length ? `(못 받음 ${r.failed.length})` : ''} (${hhmm(new Date())})`; warn = warn && got === 0; }
      }
      A.render(); A.toast(msg, warn);
    } catch (e) { A.toast(e.message || '현재가를 새로 읽지 못했습니다', true); }
    finally { A.pxBusy = false; }
  };
  /* ---------- 장중 자동 갱신(앱을 열어 둔 동안만): 평일 08:55~15:45, 화면이 보일 때, 중계 서버 주소가 있을 때 현재가·오늘 봉을 몇십 초마다 다시 받음 ---------- */
  A.live = { timer: null, at: '', fails: 0, n: 0, busy: false, pausedUntil: 0 };
  const liveBase = () => String(A.getState().settings.quoteUrl || '').trim();
  const liveActive = () => { const s = A.getState().settings; return !!(s.liveOn && s.quoteUrl && !document.hidden && D.marketWindow() && Date.now() >= A.live.pausedUntil); };
  A.liveTag = () => {
    const el = document.getElementById('liveTag'); if (!el) return; const s = A.getState().settings;
    if (!s.quoteUrl || !s.liveOn) { el.textContent = ''; return; }
    if (!D.marketWindow()) { el.textContent = '장 마감 · 자동 갱신 멈춤'; return; }
    if (Date.now() < A.live.pausedUntil) { el.textContent = '실시간 일시 중지(연결 실패)'; return; }
    const t = A.live.at ? new Date(A.live.at) : null; el.textContent = t ? `● 실시간 ${hhmm(t)}:${String(t.getSeconds()).padStart(2, '0')} · ${s.liveSec}초마다` : '● 실시간 연결 중…';
  };
  // 화면을 다시 그려도 안전할 때만(입력 중이거나 창이 열려 있으면 다음 번으로 미룸)
  const liveSafe = () => { const m = document.getElementById('modal-root'), a = document.activeElement; return !(m && m.children.length) && !(a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) && !(a && a.isContentEditable); };
  A.liveRefreshUi = () => {
    const v = A.ui.view, tab = A.ui.stockTab; if (!liveSafe()) return;
    if (v === 'home' || v === 'pnl' || (v === 'stocks' && tab === 'rec')) { A.render(); return; }
    if (v === 'stocks') { const st = A.curStock && A.curStock(); const inp = document.querySelector('input[data-change=price]'); if (st && inp && document.activeElement !== inp && st.price != null) inp.value = st.price; } // 종목 상세는 다시 그리지 않고 현재가 칸만(차트는 따로 갱신)
  };
  A.liveTick = async (force) => {
    if (A.live.busy) return; const S = A.getState(), base = liveBase(); if (!base) return; if (!force && !liveActive()) { A.liveTag(); return; }
    A.live.busy = true;
    try {
      const stocks = S.stocks.filter((s) => s.market === 'KR' && /^[0-9A-Z]{6}$/.test(String(s.code || '').trim())), codes = [...new Set(stocks.map((s) => String(s.code).trim().toUpperCase()))];
      let n = 0; if (codes.length) { const r = await D.fetchQuotes(base, codes); for (const s of stocks) { const q = r.quotes[String(s.code).trim().toUpperCase()]; if (q) { A.quotes.map[q.code] = q; if (SM.applyLivePrice(s, q)) n++; } } A.quotes.at = new Date().toISOString(); }
      A.live.at = new Date().toISOString(); A.live.fails = 0; A.live.n = n; if (n) A.save();
      if (A.chartLiveUpdate) await A.chartLiveUpdate(base);
      A.liveRefreshUi();
    } catch (e) { A.live.fails++; if (A.live.fails >= 3) { A.live.pausedUntil = Date.now() + 5 * 60000; A.live.fails = 0; A.toast('장중 자동 갱신이 3번 연속 실패해 5분 쉬었다가 다시 시도합니다(설정 › 자동 수집에서 끌 수 있음)', true); } }
    finally { A.live.busy = false; A.liveTag(); }
  };
  A.liveSync = () => { // 설정·화면 보임 상태에 맞춰 타이머를 다시 맞춤
    if (A.live.timer) { clearInterval(A.live.timer); A.live.timer = null; } const s = A.getState().settings;
    if (!s.liveOn || !s.quoteUrl || document.hidden) { A.liveTag(); return; }
    A.live.timer = setInterval(() => A.liveTick(), Math.max(15, s.liveSec || 30) * 1000); A.liveTick(); A.liveTag();
  };
  A.liveKick = () => { if (liveActive() && !A.live.busy) A.liveTick(); else A.liveTag(); };
  if (typeof document !== 'undefined') { document.addEventListener('visibilitychange', () => A.liveSync()); setTimeout(() => { try { A.liveSync(); } catch (e) { /* 설정이 아직 없으면 다음 변경 때 시작 */ } }, 2000); }
  Object.assign(A.changeHandlers, { liveOn: (el) => { A.getState().settings.liveOn = !!el.checked; A.save(); A.liveSync(); A.render(); }, liveSec: (el) => { A.getState().settings.liveSec = [15, 30, 60, 120].includes(+el.value) ? +el.value : 30; A.save(); A.liveSync(); } });
  A.changeHandlers.syncPass = (el) => { const v = String(el.value || '').trim(); try { if (v) localStorage.setItem(SYNC_KEY, v); else localStorage.removeItem(SYNC_KEY); localStorage.removeItem(SYNC_SIG); } catch (e) { /* 무시 */ } A.sync.bad = false; A.sync.msg = ''; A.render(); if (v) setTimeout(() => A.syncWatch({ manual: true }), 50); };
  A.handlers.syncNow = () => { A.sync.bad = false; return A.syncWatch({ manual: true }).then((r) => { if (r && r.skip) A.toast('암호와 중계 서버 주소를 먼저 입력하세요', true); }); };
  A.changeHandlers.quoteUrl = (el) => { const v = SM.cleanQuoteUrl(el.value); if (el.value.trim() && !v) { A.toast('https:// 로 시작하는 주소를 넣어 주세요', true); return; } A.getState().settings.quoteUrl = v; A.save(); A.toast(v ? '시세 서버 주소를 저장했습니다' : '시세 서버 주소를 지웠습니다'); A.render(); };
  A.autoCard = () => {
    const repo = D.repo();
    const link = (u, t) => (u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${t}${ic('ext')}</a>` : t);
    const cs = A.getState().settings, years = cs.collectYears, cfrom = cs.collectFrom, cto = cs.collectTo;
    const json = D.watchJson(A.getState().stocks, { years, from: cfrom, to: cto });
    const kr = A.getState().stocks.filter((s) => s.market === 'KR' && /^[0-9A-Z]{6}$/.test(String(s.code || '').trim())).length;
    return `<section class="card" id="autoCard"><h2>자동 수집 <small class="muted">공시 · 뉴스 · 재무 · 일봉 시세 · 수급 (국내 종목)</small></h2>
      <div id="autoStatus" class="autostat-box"><span class="muted">상태를 확인하는 중…</span></div>
      ${(() => { const ex = D.watchExcluded(A.getState().stocks); return ex.length ? `<div class="warnbox" id="watchExcluded"><div>${ic('alert')}<span><b>목록에 들어가지 않은 종목 ${ex.length}개</b><br>${ex.map((x) => `· <b>${esc(x.name || '(이름 없음)')}</b>: ${esc(x.reason)}`).join('<br>')}</span></div></div>` : ''; })()}
      <div id="watchDiff" class="autostat-box"><span class="muted">저장소 목록과 비교하는 중…</span></div>
      <div class="btns">${issueBtn(json)}${nowBtn()}</div>
      <p class="hint keep">저장소가 공개라 수집 종목의 이름과 코드는 누구나 볼 수 있습니다. 보유 수량·금액은 올라가지 않습니다.</p>
      <details class="afold" ${A.foldAttr('acPer')}><summary><b>수집 기간</b> <small class="muted">${cfrom || cto ? '직접 정함' : `최근 ${esc(years)}년`}</small></summary>
      <div class="box"><b>수집 기간</b> <small class="muted">(일봉 시세와 외국인·기관·개인 수급에 같이 적용)</small>
        <div class="grid2"><label>최근 몇 년 <small class="muted">(1~15)</small><input class="inp" data-setting="collectYears" value="${esc(years)}" inputmode="numeric"></label></div>
        <div class="grid2"><label>또는 시작일<input class="inp" type="date" data-setting="collectFrom" value="${esc(cfrom)}"></label><label>종료일 <small class="muted">(비우면 오늘까지)</small><input class="inp" type="date" data-setting="collectTo" value="${esc(cto)}"></label></div>
        <p class="hint"><b>지금 설정: ${cfrom || cto ? `${esc(cfrom || '(최근 ' + years + '년 전부터)')} ~ ${esc(cto || '오늘')}` : `최근 ${years}년`}</b> · 시작일을 정하면 “최근 몇 년”보다 우선하고, 날짜를 모두 비우면 최근 몇 년으로 돌아갑니다. 네이버에서 키 없이 받으며 시세는 17년, 수급은 14년 전까지 확인했습니다(대한항공 기준, 종목마다 상장일부터).</p>
        <p class="hint">처음 수집할 때 이 기간을 채웁니다(10년이면 시세와 수급 합쳐 1분 안팎). 이후에는 마지막 날짜 근처부터 이어 받으니 수집을 며칠 쉬어도 사이가 비지 않습니다. 기간을 <b>늘리면</b> 더 과거가 채워지고 <b>줄여도</b> 받은 데이터는 지우지 않습니다. 종료일이 과거 날짜면 그 구간이 이미 있을 때 다시 받지 않습니다. <b>값을 바꾸면 아래 목록이 바뀌니, 다시 복사해서 data/watchlist.json 에 붙여 넣고 수집을 실행해야 적용됩니다.</b> 종목마다 다르게 하려면 목록에서 그 종목 줄에 <code>"years": 5</code> 또는 <code>"from": "2020-01-01", "to": "2020-12-31"</code> 을 직접 추가하세요.</p></div>
      </details>
      <details class="afold" ${A.foldAttr('acList')}><summary><b>수집 대상 목록</b> <small class="muted">내 국내 종목 ${kr}개 · 코드 6자리가 입력된 종목만</small></summary>
      <textarea id="watchJson" rows="${Math.min(10, json.split('\n').length + 1)}" readonly>${esc(json)}</textarea>
      <div class="btns"><button class="btn" data-act="copyWatch">${ic('note')}목록 복사</button>${repo ? `<a class="btn" href="${esc(repo.editWatch)}" target="_blank" rel="noopener noreferrer">${ic('edit')}GitHub에서 편집${ic('ext')}</a><a class="btn" href="${esc(repo.actions)}" target="_blank" rel="noopener noreferrer">${ic('stocks')}수집 실행하기${ic('ext')}</a>` : ''}</div></details>
      <details class="afold" ${A.foldAttr('acHow')}><summary><b>설정 방법과 안내</b> <small class="muted">처음 한 번</small></summary>
      <p class="hint">GitHub Actions가 평일 밤 9시(한국시간)에 공식 API로 자료를 받아 저장소의 <code>data/</code> 폴더에 저장하고, 앱이 그 파일을 읽어 보여줍니다. 키는 GitHub Secrets에만 저장되며 앱이나 코드에는 들어가지 않습니다.</p>
      <div class="warnbox"><div>${ic('alert')}<span><b>저장소가 공개라서</b> 수집 대상 목록(종목코드·이름)과 수집 결과가 누구에게나 보입니다. 보유 수량·매입금액·매매 기록은 올라가지 않습니다. 꺼려지면 이 기능을 쓰지 마세요.</span></div></div>
      <details open><summary><b>설정 방법 (처음 한 번)</b></summary>
        <ol class="steps">
          <li><b>키 3개 발급</b> (모두 무료, 개인용 신청)
            <ul><li><a href="https://www.data.go.kr" target="_blank" rel="noopener noreferrer">공공데이터포털${ic('ext')}</a> 가입 → <b>“금융위원회_주식시세정보”</b> 검색 → 활용신청 → 마이페이지의 <b>일반 인증키</b> 복사 (승인까지 시간이 걸릴 수 있습니다) — <b>건너뛰어도 됩니다.</b> 키가 없으면 일봉 시세는 네이버에서 받아 옵니다</li>
            <li><a href="https://opendart.fss.or.kr" target="_blank" rel="noopener noreferrer">DART 오픈API${ic('ext')}</a> 가입 → 인증키 신청 → 키 복사</li>
            <li><a href="https://developers.naver.com" target="_blank" rel="noopener noreferrer">네이버 개발자센터${ic('ext')}</a> → Application → 애플리케이션 등록 → 사용 API <b>검색</b> 선택 → <b>Client ID / Client Secret</b> 복사 — <b>건너뛰어도 됩니다.</b> 키가 없으면 네이버 증권의 종목 뉴스를 받아 옵니다</li></ul></li>
          <li>${link(repo && repo.secrets, 'GitHub 저장소 Settings › Secrets and variables › Actions')}에서 <b>New repository secret</b>으로 아래 4개를 등록합니다. 이름은 정확히 같아야 합니다.
            <div class="tablewrap"><table class="mini"><thead><tr><th>이름(Name)</th><th>넣을 값</th></tr></thead><tbody><tr><td><code>DATA_GO_KR_KEY</code></td><td>공공데이터포털 일반 인증키</td></tr><tr><td><code>DART_API_KEY</code></td><td>DART 인증키</td></tr><tr><td><code>NAVER_CLIENT_ID</code></td><td>네이버 Client ID</td></tr><tr><td><code>NAVER_CLIENT_SECRET</code></td><td>네이버 Client Secret</td></tr></tbody></table></div>
            <small class="muted">키는 채팅이나 코드에 붙여 넣지 마세요. 일부만 등록해도 되며, 없는 항목은 건너뜁니다.</small></li>
          <li><b>수집할 종목</b>: 아래 <b>수집 대상 반영</b> 버튼을 누르면 GitHub 이슈 화면이 열립니다. <b>초록색 Create</b>(구버전 화면은 Submit new issue) 버튼만 누르면 목록이 갱신되고 수집까지 자동으로 실행됩니다(GitHub 로그인 필요). 직접 하려면 아래 목록을 복사해서 ${link(repo && repo.editWatch, '저장소의 data/watchlist.json')}에 붙여 넣고 저장(Commit)합니다.</li>
          <li>${link(repo && repo.actions, '저장소 Actions 탭 › “자료 수집”')} › <b>Run workflow</b>로 한 번 실행합니다. 몇 분 뒤 이 화면을 새로고침하면 상태가 나타나고, 종목 화면의 <b>공시·뉴스·재무</b> 카드에 자료가 보입니다. 이후에는 평일마다 자동으로 실행됩니다.</li></ol></details>
      <p class="hint">실행 시각은 몇십 분 늦어질 수 있고, 저장소에 60일 넘게 활동이 없으면 GitHub가 예약 실행을 멈출 수 있습니다. 그때는 Actions 탭에서 다시 켜세요. 시세는 공공데이터 제공 시점 때문에 당일분이 늦게 올라올 수 있습니다.</p></details></section>`;
  };
  async function fillWatchDiff() {
    const box = document.getElementById('watchDiff'), ta = document.getElementById('watchJson');
    if (!box || !ta) return;
    const raw = await D.watchRaw(true);
    if (!document.getElementById('watchDiff')) return;
    const d = D.watchDiff(raw, ta.value);
    if (!d.none && d.same) box.innerHTML = `<span class="as ok">${ic('check')}저장소의 수집 대상 목록과 같습니다.</span> <small class="muted">새 종목을 추가하면 여기에 다름 표시가 나타납니다.</small>`;
    else box.innerHTML = `<span class="as bad">${ic('alert')}${d.none ? '저장소에 수집 대상 목록이 아직 없습니다.' : '저장소 목록과 다릅니다.'}${d.added.length ? ` 추가 ${d.added.length}개(${esc(d.added.slice(0, 5).join(', '))}${d.added.length > 5 ? ' 외' : ''})` : ''}${d.removed.length ? ` · 제외 ${d.removed.length}개(${esc(d.removed.slice(0, 5).join(', '))})` : ''}${d.optsChanged ? ' · 수집 기간 변경' : ''}</span> <small class="muted">아래 <b>수집 대상 반영</b> 버튼을 누르고 GitHub 화면에서 초록색 Create 버튼만 누르세요. 1~2분 뒤 반영되고 바로 수집됩니다.</small>`;
  }
  async function fillAutoCard() {
    fillWatchDiff();
    const el = document.getElementById('autoStatus');
    if (!el) return;
    const wl = await D.watchlist(true);
    const st = wl.length ? await D.status(true) : null; // 대상이 없으면 상태 파일을 찾지 않는다(404 방지)
    if (!document.getElementById('autoStatus')) return;
    if (!wl.length) { el.innerHTML = `<span class="as skip">${ic('info')}수집 대상이 아직 없습니다.</span> <small class="muted">아래 목록을 저장소의 data/watchlist.json 에 올리면 시작됩니다.</small>`; return; }
    if (!st) { el.innerHTML = `<span class="as skip">${ic('info')}아직 수집 기록이 없습니다.</span> <small class="muted">대상 종목 ${wl.length}개 등록됨. 위 설정 방법을 따라 한 번 실행해 보세요.</small>`; return; }
    const k = st.keys || {};
    const bad = Object.values(st.stocks || {}).flatMap((s) => Object.entries(s).filter(([, v]) => v && v.ok === false).map(([kind, v]) => `${KIND[kind] || kind}: ${v.error}`));
    el.innerHTML = `<div><span class="as ok">${ic('check')}마지막 수집 ${esc(when(st.updatedAt))}</span> <small class="muted">· 종목 ${Object.keys(st.stocks || {}).length}개 · 키: 시세 ${k.prices ? '있음' : '없음'} / DART ${k.dart ? '있음' : '없음'} / 뉴스 ${k.news ? '있음' : '키 없이 받는 중'}</small></div>
      ${bad.length ? `<div class="autostat">${[...new Set(bad)].slice(0, 6).map((b) => `<span class="as bad">${ic('alert')}${esc(b.slice(0, 160))}</span>`).join('')}</div>` : ''}
      ${(st.skipped || []).length ? `<small class="muted">제외된 항목: ${esc(st.skipped.join(', '))}</small>` : ''}`;
  }
  A.afterRender.settings = fillAutoCard;

  Object.assign(A.handlers, {
    quoteRefresh: (el) => A.refreshQuotes(el && el.dataset && el.dataset.id ? { id: el.dataset.id } : null),
    collectNow: () => A.collectNow(),
    collectStock: (el) => { const st = A.getState().stocks.find((x) => x.id === (el.dataset.id || '')) || (A.curStock && A.curStock()); const code = st ? String(st.code || '').trim().toUpperCase() : ''; if (!st || st.market !== 'KR' || !/^[0-9A-Z]{6}$/.test(code)) return A.toast('국내 종목(6자리 코드)만 자료를 받을 수 있습니다', true); A.collectNow({ codes: [code], label: st.name }); },
    collectStatus: async () => {
      const base = cnBase(); if (!base) return;
      try {
        const j = await cnJson(`${base}/collect/status?full=1`);
        if (!j.ok) throw new Error(j.setup ? 'GH_TOKEN·GH_REPO 설정이 아직 없습니다(아래 ⚡ 지금 수집 설정 참고)' : j.error || '상태를 읽지 못했습니다');
        const old = !(j.v >= WORKER_V), ver = old ? ' · ⚠ Worker 코드가 예전 것입니다 — ‘Worker 코드 복사’로 다시 붙여 넣고 Deploy 하세요' : ' · Worker 코드 최신' + ({ ok: ' · 멈춤 알림 준비됨', bad: ' · ⚠ 멈춤 알림 값(TG_TOKEN·TG_CHAT) 확인 필요' }[j.watch] || ' · 멈춤 알림 꺼짐');
        const r = j.run; if (!r) return A.toast('아직 수집 기록이 없습니다' + ver, old);
        const st = r.status === 'completed' ? (r.conclusion === 'success' ? '성공' : `실패(${r.conclusion})`) : '진행 중';
        A.toast(`연결 성공 · 최근 수집 ${new Date(r.created).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} ${st} (${r.event === 'workflow_dispatch' ? '수동·버튼' : r.event === 'schedule' ? '예약' : r.event})${ver}`, old || (r.status === 'completed' && r.conclusion !== 'success'));
      } catch (e) { A.toast('확인 실패: ' + e.message, true); }
    },
    storeClear: async () => {
      if (!confirm('이 기기에 저장한 시세·수급 표를 지울까요? 다음에 열 때 전체를 다시 받습니다.')) return;
      await D.store.clear(); D.clear(); A.toast('기기 저장 자료를 지웠습니다'); A.storeLine();
    },
    priceRefresh: (el) => A.refreshPrices(el && el.dataset && el.dataset.id ? { id: el.dataset.id } : null),
    quoteTest: async () => {
      const base = A.getState().settings.quoteUrl; if (!base) return;
      try { const r = await D.fetchQuotes(base, ['005930']); const q = r.quotes['005930']; if (!q) throw new Error('응답은 왔지만 시세가 없습니다'); A.toast(`연결 성공: ${q.name || '삼성전자'} ${Number(q.price).toLocaleString('en-US')}원 (${q.pct >= 0 ? '+' : ''}${q.pct}%) · ${String(q.time).slice(11, 16)}`); }
      catch (e) { A.toast('연결 실패: ' + e.message, true); }
    },
    quoteCopyCode: async () => {
      try { const t = await (await fetch('tools/quote-worker.mjs', { cache: 'no-store' })).text(); if (!/parseNaverBasic/.test(t)) throw new Error('코드를 읽지 못했습니다'); await navigator.clipboard.writeText(t); A.toast('Worker 코드를 복사했습니다. Cloudflare 에서 붙여 넣으세요'); }
      catch (e) { A.toast('자동 복사에 실패했습니다. 저장소의 tools/quote-worker.mjs 파일을 열어 전체를 복사하세요', true); }
    },
    coPeer: (el) => A.openCode(el.dataset.code, el.dataset.name),
    autoTab: (el) => { ui.autoTab = el.dataset.v; fillAuto(false); },
    autoRefresh: () => { D.clear(); const b = document.getElementById('autoBody'); if (b) b.innerHTML = '<p class="muted">불러오는 중…</p>'; fillCo(true); fillAuto(true); },
    autoToBt: (el) => { ui.view = 'backtest'; A.render(); window.scrollTo(0, 0); if (A.btUseRepo) A.btUseRepo(el.dataset.code); },
    copyWatch: async () => {
      const t = document.getElementById('watchJson').value;
      try { await navigator.clipboard.writeText(t); A.toast('수집 대상 목록을 복사했습니다'); }
      catch (e) { const ta = document.getElementById('watchJson'); ta.focus(); ta.select(); A.toast('자동 복사가 안 돼요. 선택된 내용을 직접 복사하세요', true); }
    },
  });

  /* ---------- 종목 입력창: 이름·초성으로 검색해 코드 자동 채우기 (data/stocks.json) ---------- */
  let stockListP = null;
  const getStockList = () => stockListP || (stockListP = D.stockList().then((d) => (d && Array.isArray(d.stocks) && d.stocks.length ? d : null)));
  function setMarketKR(modal) {
    const sel = modal.querySelector('select[name=market]');
    if (!sel || sel.disabled || sel.value === 'KR') return;
    sel.value = 'KR';
    const w = sel.nextElementSibling;
    if (w && w.classList.contains('segsel')) w.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.sv === 'KR')));
  }
  const tagOf = (x) => `${esc(x.market)}${x.type !== '주식' ? ' · ' + esc(x.type) : ''}`;
  function renderSuggest(modal, data, q) {
    const box = modal.querySelector('#stSuggest');
    if (!box) return;
    const v = String(q || '').trim();
    if (!v) { box.hidden = true; box.innerHTML = ''; return; }
    if (!data) { box.hidden = false; box.innerHTML = '<div class="sug-none">종목 검색 목록(data/stocks.json)이 아직 없습니다. 코드를 직접 입력하세요. (저장소 Actions의 “종목 목록 갱신”을 실행하면 생깁니다)</div>'; return; }
    const items = D.searchStocks(data.stocks, v, 8);
    const when = data.updatedAt ? String(data.updatedAt).slice(0, 10) : '';
    box.hidden = false;
    box.innerHTML = items.length
      ? items.map((x) => `<button type="button" class="sug" data-pick="${esc(x.code)}"><span class="sug-name">${esc(x.name)}</span><span class="sug-meta">${esc(x.code)} · ${tagOf(x)}</span></button>`).join('') + `<div class="sug-foot">목록 기준 ${esc(when)} · ${SM.fmtNum(data.stocks.length)}종목 · 누르면 이름·코드·시장이 채워집니다</div>`
      : '<div class="sug-none">일치하는 국내 종목이 없습니다. 해외 종목이거나 신규 상장이면 아래에 직접 입력하세요.</div>';
  }
  function updateCodeHint(modal, data) {
    const hint = modal.querySelector('#stCodeHint'), codeEl = modal.querySelector('input[name=code]'), nameEl = modal.querySelector('input[name=name]'), mk = modal.querySelector('select[name=market]');
    if (!hint || !codeEl) return;
    const v = codeEl.value.trim().toUpperCase(), market = mk ? mk.value : 'KR';
    if (!v) { hint.innerHTML = ''; return; }
    if (/^[0-9A-Z]{6}$/.test(v)) {
      const f = data ? D.stockByCode(data.stocks, v) : null;
      if (f) {
        hint.innerHTML = `<span class="ok">${ic('check')} ${esc(f.name)} · ${tagOf(f)}</span>`;
        if (nameEl && !nameEl.value.trim()) nameEl.value = f.name; // 이름이 비어 있으면 채움
        if (market !== 'KR') setMarketKR(modal);
      } else hint.innerHTML = data ? `<span class="warn">${ic('alert')} 목록에 없는 코드입니다. 신규 상장이거나 오타일 수 있습니다.</span>` : '<span class="muted">종목 목록이 없어 코드를 확인하지 못했습니다.</span>';
    } else if (/^[A-Z.\-]{1,6}$/.test(v)) {
      hint.innerHTML = market === 'US' ? '<span class="muted">해외 티커로 저장됩니다.</span>' : `<span class="warn">${ic('alert')} 해외 티커라면 아래 시장을 “해외”로 바꾸세요.</span>`;
    } else hint.innerHTML = `<span class="warn">${ic('alert')} 국내 종목코드는 6자리(숫자·영문 대문자)입니다. 가격을 넣은 것은 아닌지 확인하세요.</span>`;
  }
  document.addEventListener('focusin', (e) => { if (e.target && e.target.dataset && e.target.dataset.suggest) getStockList(); });
  document.addEventListener('input', async (e) => {
    const el = e.target;
    if (!el || !el.dataset || !el.dataset.suggest) return;
    const modal = el.closest('.modal');
    if (!modal) return;
    const data = await getStockList();
    if (!el.isConnected) return;
    if (el.dataset.suggest === 'name') renderSuggest(modal, data, el.value);
    else updateCodeHint(modal, data);
  });
  document.addEventListener('click', async (e) => {
    const b = e.target && e.target.closest ? e.target.closest('.suggest [data-pick]') : null;
    if (!b) return;
    const modal = b.closest('.modal'), data = await getStockList();
    const f = data ? D.stockByCode(data.stocks, b.dataset.pick) : null;
    if (!modal || !f) return;
    modal.querySelector('input[name=name]').value = f.name;
    modal.querySelector('input[name=code]').value = f.code;
    setMarketKR(modal);
    renderSuggest(modal, data, '');
    updateCodeHint(modal, data);
  });

  /* ---------- 앱 시작 때 수집 상태를 읽어 현재가 자동 반영 · 홈 경고에 쓰기 ---------- */
  A.collect = { loaded: false, status: null, watch: [], raw: null, err: false, at: 0 };
  function applyAutoPrices() {
    const st = A.collect.status, ss = (st && st.stocks) || {};
    if (!st && !A.collect.uni) return 0;
    let changed = 0;
    const uni = (A.collect.uni && A.collect.uni.stocks) || {};
    for (const s of A.getState().stocks) {
      if (s.market !== 'KR') continue;
      const code = String(s.code || '').trim(), info = ss[code] && ss[code].prices, u = uni[code]; /* 내 수집 종목 → 없으면 넓은 수집 종목(시세만) */
      if (info && info.ok && info.close && info.last) { if (SM.applyAutoPrice(s, info.close, info.last)) changed++; }
      else if (u && u.close && u.last && SM.applyAutoPrice(s, u.close, u.last)) changed++;
    }
    if (changed) A.save();
    return changed;
  }
  let hookT = null, hookBusy = false;
  A.autoPriceHook = () => { /* 저장할 때마다(종목 추가·코드 수정 등) 조용히 다시 맞춤. 바뀐 게 없으면 아무것도 안 함 */
    if (hookBusy || !A.collect.loaded) return; clearTimeout(hookT);
    hookT = setTimeout(() => { hookBusy = true; try { if (applyAutoPrices()) rerenderIfIdle(); } finally { hookBusy = false; } }, 0);
  };
  function rerenderIfIdle() { // 입력 중이거나 창이 열려 있으면 방해하지 않고 다음 화면 갱신 때 반영
    const ae = document.activeElement, typing = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);
    const modalOpen = document.getElementById('modal-root') && document.getElementById('modal-root').innerHTML.trim() !== '';
    if (!typing && !modalOpen && ['home', 'stocks', 'pnl'].includes(ui.view)) A.render();
  }
  A.collectInit = async (force) => {
    try {
      const wl = await D.watchlist(force);
      const st = wl.length ? await D.status(force) : null;
      const raw = await D.watchRaw(force);
      const uni = D.uniStatus ? await D.uniStatus(force).catch(() => null) : null;
      Object.assign(A.collect, { loaded: true, status: st, watch: wl, raw, uni, err: false, at: Date.now() });
      const n = applyAutoPrices();
      if (n || ui.view === 'home') rerenderIfIdle();
    } catch (e) { A.collect.err = true; A.collect.loaded = true; }
  };
  // 홈 경고: 수집 실패 / 오래된 수집 / 수집 대상 반영 필요
  A.collectWarnings = () => {
    const c = A.collect, out = [];
    if (!c.loaded || c.err) return out;
    const stocks = A.getState().stocks, st = c.status;
    const mine = new Set(stocks.filter((s) => s.market === 'KR').map((s) => String(s.code || '').trim()));
    if (st && st.stocks) {
      const bad = [];
      for (const [code, v] of Object.entries(st.stocks)) {
        if (!mine.has(code)) continue;
        const name = (stocks.find((s) => String(s.code || '').trim() === code) || {}).name || code;
        for (const [k, label] of [['prices', '시세'], ['flow', '수급']]) if (v[k] && v[k].ok === false) bad.push(`${esc(name)} ${label}`);
      }
      if (bad.length) out.push(`자동 수집 실패: ${bad.slice(0, 4).join(', ')}${bad.length > 4 ? ' 외' : ''}. <a href="#" data-act="goSettings" data-tab="auto">설정 › 자동 수집</a>에서 이유를 확인하세요. (네이버 주소가 바뀌었을 수 있습니다)`);
      const late = D.collectLate(st.updatedAt);
      if (late.late) { const u = nowUrl(); out.push(`자동 수집이 늦어졌습니다(마지막 수집 ${late.hours}시간 전).${cnBase() ? ` ${A.collectBtn()} 을 누르면 바로 수집하고 끝나면 자동으로 반영합니다.` : u ? ` <a href="${esc(u)}" target="_blank" rel="noopener noreferrer">지금 수집 ↗</a> 을 누르고 GitHub에서 초록색 <b>Create</b> 한 번이면 바로 수집됩니다.` : ' 저장소 Actions에서 “자료 수집”을 한 번 실행하세요.'}`); }
      const age = st.updatedAt ? Math.floor((Date.now() - Date.parse(st.updatedAt)) / 86400000) : null;
      if (age != null && age > 5) out.push(`마지막 자동 수집이 ${age}일 전입니다. 저장소 Actions에서 “자료 수집”이 멈췄는지 확인하세요.`);
    }
    if (D.repo()) { // 저장소 주소로 열었을 때만(수집 대상 반영 버튼이 가능한 환경)
      const cs = A.getState().settings, cur = D.watchJson(stocks, { years: cs.collectYears, from: cs.collectFrom, to: cs.collectTo });
      const eligible = JSON.parse(cur).stocks.length;
      const d = D.watchDiff(c.raw, cur);
      if (eligible && c.raw && !d.same) out.push(`수집 대상 목록이 저장소와 다릅니다${d.added.length ? ` (추가 ${d.added.length}개: ${esc(d.added.slice(0, 3).join(', '))}${d.added.length > 3 ? ' 외' : ''})` : ''}. <a href="#" data-act="goSettings" data-tab="auto">설정 › 자동 수집</a>의 <b>수집 대상 반영</b>을 누르세요.`);
    }
    return out;
  };
  setTimeout(() => A.collectInit(), 400);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && A.collect.at && Date.now() - A.collect.at > 30 * 60000) A.collectInit(true); });
})(typeof globalThis !== 'undefined' ? globalThis : this);
