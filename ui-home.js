/* 홈 넓은 화면(1400px 이상) 둘째 줄: 시장 현황 · 보유 종목 최근 등락 · 다가오는 일정/관심 종목. 휴대폰에서는 그리지도 읽지도 않음 */
(function () {
  'use strict';
  const A = SM.app;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtN = (v, d = 0) => (v == null || !isFinite(v) ? '-' : Number(v).toLocaleString('ko-KR', { maximumFractionDigits: d, minimumFractionDigits: d }));
  const pc = (v) => (v == null || !isFinite(v) ? '<span class="muted">-</span>' : `<b class="${v > 0 ? 'hwu' : v < 0 ? 'hwd' : ''}">${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%</b>`);
  const fd = (d) => String(d || '').slice(2).replace(/-/g, '.');
  // 작은 선 그래프(SVG): 마지막 값이 처음보다 높으면 상승색
  function spark(vals, w = 96, h = 26) {
    const v = vals.filter((x) => x > 0); if (v.length < 2) return '<span class="hwsp"></span>';
    const mn = Math.min(...v), mx = Math.max(...v), r = mx - mn || 1, up = v[v.length - 1] >= v[0];
    const pts = v.map((x, i) => `${((i / (v.length - 1)) * w).toFixed(1)},${(h - 2 - ((x - mn) / r) * (h - 4)).toFixed(1)}`).join(' ');
    return `<svg class="hwsp ${up ? 'u' : 'd'}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  }
  const ret = (c, n) => (c.length > n && c[c.length - 1 - n] > 0 ? c[c.length - 1] / c[c.length - 1 - n] - 1 : null);
  async function closesOf(code) { // 수집된 일봉 종가 → { d, c }
    const csv = await SM.data.pricesCsv(code); if (!csv) return null;
    const t = SM.splitTable(csv); if (!t || t.error) return null;
    const an = SM.analyzeTable(t), r = SM.buildDataset(t, an.cols, { unit: 'shares', useAdj: false });
    return r.error ? null : { d: r.data.d, c: r.data.c };
  }

  /* 하루 등락(홈 합계 · 보유 목록 · 종목 머리): 수집된 종가를 종목별로 한 번 읽어 두고 화면에 채움 */
  const DAY = new Map(), dayKey = (x) => String(x.code || '').trim() + '|' + x.priceAt;
  const dayOf = (x) => SM.dayChange(x, DAY.get(dayKey(x)));
  const pc1 = (v) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`, dcl = (v) => (v > 0 ? 'rise' : v < 0 ? 'fall' : 'muted');
  const dayIn = (x) => { const r = dayOf(x); return r ? `<span class="${dcl(r.pct)}" title="${esc(fd(r.base))} 종가 ${fmtN(r.prev)} 대비 · ${esc(fd(r.date))} 기준">${pc1(r.pct)}</span>` : ''; };
  A.dayCell = (x) => `<small class="hday" data-day="${esc(x.id)}">${dayIn(x)}</small>`;
  A.dayHead = (x) => `<small class="shday" data-dayh="${esc(x.id)}">${dayHeadIn(x)}</small>`;
  const dayHeadIn = (x) => { const r = dayOf(x); return r ? `${esc(fd(r.base))} 종가보다 <b class="${dcl(r.pct)}">${pc1(r.pct)}</b>` : ''; };
  A.heldKr = () => { const S = A.getState(); return S.stocks.filter((x) => !x.temp && !x.watch && x.market !== 'US' && SM.stockSummary(x, S.settings).qty > 0); };
  A.dayTotal = (list) => { const R = list.map((x) => ({ x, r: dayOf(x) })).filter((o) => o.r); if (!R.length) return null; const date = R.reduce((m, o) => (o.r.date > m ? o.r.date : m), ''), L = R.filter((o) => o.r.date === date); /* 날짜가 다른 종목은 섞지 않음 */
    let k = 0, v = 0; for (const { x, r } of L) { k += r.krw; v += SM.stockSummary(x, A.getState().settings).qty * x.price; } const b = L.reduce((m, o) => (o.r.base < m ? o.r.base : m), L[0].r.base); return { date, base: b, krw: k, pct: v - k > 0 ? k / (v - k) : 0, n: L.length, miss: list.length - L.length }; };
  A.dayHeroIn = () => { const t = A.dayTotal(A.heldKr()); if (!t) return ''; const now = new Date(), td = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return `<span>${t.date === td ? '오늘' : esc(fd(t.date)) + ' 하루'}</span> <b class="${dcl(t.krw)}">${t.krw > 0 ? '+' : ''}${fmtN(Math.round(t.krw))}원 · ${pc1(t.pct)}</b> <small>${esc(fd(t.base))} 종가 대비${t.miss ? ` · ${t.miss}종목 제외` : ''}</small>`; };
  A.dayKick = async (list) => {
    const need = list.filter((x) => x.market !== 'US' && x.price && x.priceAt && /^[0-9A-Z]{6}$/.test(String(x.code || '').trim()) && !DAY.has(dayKey(x)));
    await Promise.all(need.map(async (x) => { const k = dayKey(x); try { const s = await closesOf(String(x.code).trim()); if (s && s.d.length) DAY.set(k, { d: s.d.slice(-15), c: s.c.slice(-15) }); } catch (e) { /* 자료 없음: 표시 안 함 */ } }));
    for (const x of list) { document.querySelectorAll('[data-day]').forEach((el) => { if (el.dataset.day === x.id) el.innerHTML = dayIn(x); }); document.querySelectorAll('[data-dayh]').forEach((el) => { if (el.dataset.dayh === x.id) el.innerHTML = dayHeadIn(x); }); }
    const h = document.getElementById('heroDay'); if (h) h.innerHTML = A.dayHeroIn();
  };

  A.homeWideHtml = (state, today) => {
    if (!A.wideLayout || !A.wideLayout()) return '';
    const evs = SM.upcomingEvents(state, today, 45, 0).slice(0, 6);
    const W = state.stocks.filter((x) => x.watch).map((x) => ({ x, g: SM.watchGap(x) })).filter((o) => o.g && o.g.gap != null).sort((a, b) => a.g.gap - b.g.gap).slice(0, 5);
    const side = `<h3>다가오는 일정 <small class="muted">45일</small></h3>${evs.length ? `<div class="ptrs">${evs.map((e) => `<button type="button" class="ptr" data-act="goStock" data-id="${esc(e.stock.id)}"><span class="ptd">${esc(fd(e.ev.date))}</span><span class="tag">${esc(e.ev.kind)}</span><b>${esc(e.stock.name)}</b><span class="ptq">${e.days === 0 ? '오늘' : e.days + '일 후'}</span></button>`).join('')}</div>` : '<p class="muted hwempty">예정된 일정이 없습니다.</p>'}
      <h3>관심 종목 <small class="muted">목표가에 가까운 순</small></h3>${W.length ? `<div class="ptrs">${W.map(({ x, g }) => `<button type="button" class="ptr hwwr" data-act="goStock" data-id="${esc(x.id)}"><b>${esc(x.name)}</b><span class="ptq">목표 ${fmtN(g.target)}</span><span class="${g.reached ? 'hwu' : 'muted'}">${g.reached ? '도달' : '+' + (g.gap * 100).toFixed(1) + '%'}</span></button>`).join('')}</div>` : '<p class="muted hwempty">목표가를 넣은 관심 종목이 없습니다.</p>'}`;
    return `<div class="homegrid2" id="homeWide">
      <section class="card hwcard nofold"><div class="row between"><h3>시장</h3><small class="muted" id="hwMktAsOf"></small></div><div id="hwMkt" class="hwrows"><p class="muted">불러오는 중…</p></div></section>
      <section class="card hwcard nofold"><div class="row between"><h3>보유 종목 최근 등락</h3><small class="muted" id="hwMoveAsOf"></small></div><div class="hwhead"><span>종목</span><span>20일 흐름</span><span>1일</span><span>5일</span><span>20일</span></div><div id="hwMove" class="hwrows"><p class="muted">불러오는 중…</p></div></section>
      <section class="card hwcard nofold">${side}</section></div>`;
  };

  /* 휴대폰·좁은 화면 홈: 시장 국면 한 줄(코스피·코스닥 120일선 위·아래 + 한 줄 판단). 넓은 화면은 아래 ‘시장’ 카드가 대신함 */
  A.homeMktHtml = () => (A.wideLayout && A.wideLayout() ? '' : '<section class="card mktline nofold" id="homeMkt"><p class="muted">시장 불러오는 중…</p></section>');
  A.homeMktFill = async () => {
    if (!document.getElementById('homeMkt')) return;
    try { if (A.btMarketLoad) await A.btMarketLoad(); } catch (e) { /* 지수 없음 */ }
    const el = document.getElementById('homeMkt'); if (!el) return;
    const rows = [['KOSPI', '코스피'], ['KOSDAQ', '코스닥']].map(([k, n]) => { const m = SM.market && SM.market[k]; if (!m || !m.c || m.c.length < 120) return null; const c = m.c, L = c.length; let t = 0; for (let i = L - 120; i < L; i++) t += c[i]; const ma = t / 120; return { n, v: c[L - 1], g: c[L - 1] / ma - 1, d: m.d[L - 1] }; }).filter(Boolean);
    if (!rows.length) { el.innerHTML = '<p class="muted">시장 지수 자료가 아직 없습니다(자동 수집 뒤 나옵니다).</p>'; return; }
    const up = rows.filter((r) => r.g >= 0).length, verdict = up === rows.length ? ['up', '상승장'] : up === 0 ? ['dn', '하락장'] : ['mix', '혼조'];
    const g = A.regimeInfo ? A.regimeInfo() : null, res = A.todo && A.todo.res, n = res && A.buysLeft ? A.buysLeft(res) : null; /* n = 홈 매수 후보 수(계산 전이면 null) */
    let exp = g && g.tot ? `${g.name} ${g.all}개 중 시장 조건을 쓰는 ${g.tot}개, 그중 ${g.on}개 가동.${g.part ? ` ${g.part}개는 하락장에도 크게 빠진 종목을 삽니다(2단계).` : ''}` : '';
    if (n != null && up < rows.length) exp += n > 0 ? ` 매수 후보 ${n}개는 이런 장에도 신호가 나는 전략에서 나왔으니 비중에 주의하세요.` : ' 매수 후보가 없는 것이 정상입니다.';
    if (n === 0 && document.querySelector('#todoSum .waitbox')) exp = ''; /* 같은 설명이 ‘오늘 할 일’에 이미 있음 */
    el.innerHTML = `<div class="mkl"><b class="mkverdict ${verdict[0]}">${verdict[1]}</b>${rows.map((r) => `<span class="mkv"><span>${r.n}</span> <b>${fmtN(r.v, 2)}</b> <small class="tag ${r.g >= 0 ? 'hwtu' : 'hwtd'}">120일선 ${r.g >= 0 ? '위' : '아래'} ${r.g >= 0 ? '+' : ''}${(r.g * 100).toFixed(1)}%</small></span>`).join('')}${exp ? '' : `<small class="muted">${fd(rows[0].d)} 종가</small>`}</div>${exp ? `<p class="mkexp">${exp} <small class="muted">${fd(rows[0].d)} 종가</small></p>` : ''}`;
  };

  let seq = 0;
  A.homeWideFill = async () => {
    const box = document.getElementById('homeWide'); if (!box) return; const my = ++seq;
    // 1) 시장(코스피·코스닥)
    try { if (A.btMarketLoad) await A.btMarketLoad(); } catch (e) { /* 지수 없음 */ }
    if (my !== seq) return;
    const mk = document.getElementById('hwMkt');
    if (mk) {
      const rows = [['KOSPI', '코스피'], ['KOSDAQ', '코스닥']].map(([k, n]) => { const m = SM.market && SM.market[k]; if (!m || !m.c || m.c.length < 2) return ''; const c = m.c, L = c.length;
        let ma = null; if (L >= 120) { let t = 0; for (let i = L - 120; i < L; i++) t += c[i]; ma = t / 120; }
        document.getElementById('hwMktAsOf').textContent = fd(m.d[L - 1]) + ' 종가';
        return `<div class="hwmrow"><b>${n}</b><span class="hwv">${fmtN(c[L - 1], 2)}</span>${pc(ret(c, 1))}${spark(c.slice(-60), 110, 30)}<span class="hwsub"><small class="muted">20일</small> ${pc(ret(c, 20))}</span><span class="hwsub">${ma ? `<span class="tag ${c[L - 1] >= ma ? 'hwtu' : 'hwtd'}">120일선 ${c[L - 1] >= ma ? '위' : '아래'} ${((c[L - 1] / ma - 1) * 100).toFixed(1)}%</span>` : ''}</span></div>`; }).join('');
      mk.innerHTML = rows || '<p class="muted hwempty">지수 자료가 아직 없습니다(자동 수집 뒤 나옵니다).</p>';
    }
    // 2) 보유 종목 최근 등락(국내, 비중 큰 순 10개)
    const st = A.getState(), held = st.stocks.filter((x) => !x.temp && !x.watch && x.market !== 'US' && /^[0-9A-Z]{6}$/.test(String(x.code || '').trim()) && SM.stockSummary(x, st.settings).qty > 0)
      .sort((a, b) => (SM.stockSummary(b, st.settings).valueKRW || 0) - (SM.stockSummary(a, st.settings).valueKRW || 0)).slice(0, 10);
    const mv = document.getElementById('hwMove'); if (!mv) return;
    if (!held.length) { mv.innerHTML = '<p class="muted hwempty">국내 보유 종목이 없습니다.</p>'; return; }
    const res = await Promise.all(held.map(async (x) => { try { return { x, s: await closesOf(String(x.code).trim()) }; } catch (e) { return { x, s: null }; } }));
    if (my !== seq || !document.getElementById('hwMove')) return;
    let asOf = ''; res.forEach((r) => { if (r.s && r.s.d.length && r.s.d[r.s.d.length - 1] > asOf) asOf = r.s.d[r.s.d.length - 1]; });
    document.getElementById('hwMoveAsOf').textContent = asOf ? fd(asOf) + ' 종가' : '';
    document.getElementById('hwMove').innerHTML = res.map(({ x, s }) => `<button type="button" class="hwr" data-act="goStock" data-id="${esc(x.id)}"><b>${esc(x.name)}</b>${s ? `${spark(s.c.slice(-21))}${pc(ret(s.c, 1))}${pc(ret(s.c, 5))}${pc(ret(s.c, 20))}` : '<span class="muted hwna">수집 자료 없음</span>'}</button>`).join('');
  };
})();
