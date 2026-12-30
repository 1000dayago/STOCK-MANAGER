/* ui-edge.js - 시장 대비 성적과 자동 등급 표시. 계산은 서버(tools/edge.js → data/edge.json), 앱은 보여 주기만 함.
   기본 제공 설정 그대로인 전략에만 나옴(설정을 고쳤으면 다른 전략이므로) */
(function () {
  'use strict';
  const SM = window.SM, A = SM.app, { esc } = A;
  const E = { d: null, st: '' }, NM = ['못함', '비슷함', '조금 나음', '뚜렷함'], CL = ['down', 'off', 'neu', 'hit'], memo = new Map();
  const pp = (v) => { const x = Math.round(v * 1000) / 10; return (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(1); };
  const TIP = '<b>시장보다 더 번 몫</b>: 매매 1회마다, 같은 기간에 전체 종목(약 350개)을 똑같이 샀을 때보다 몇 %p 더 벌었는지의 평균입니다. 수수료·세금·체결 오차로 0.6%를 뺍니다.<br><b>뚜렷함</b>: 우연으로 보기 어려울 만큼 크고, 기간을 나눠도 나음 · <b>조금 나음</b>: 나았지만 우연일 수 있음 · <b>비슷함</b>: ±0.5%p 안 · <b>못함</b>: 시장보다 덜 벎.<br><b>자동으로 바뀝니다</b>: 과거 성적을 12개월치로 치고 새 기록과 섞습니다. 새 기록이 쌓일수록 비중이 커집니다. 등급은 새 매매 30건·3개월이 넘어야 오르고, 10건부터 내려갈 수 있습니다. 새 성적이 뚜렷하게 나쁘면 ‘약해지는 중’이 먼저 뜹니다.<br><b>한계</b>: 지금 상장된 종목으로만 계산해 실제보다 좋게 나옵니다. 앞으로를 보장하지 않습니다.<br><b>상승장·하락장</b>: 산 날 전날의 코스피 종가가 최근 120일 평균보다 위면 상승장, 아래면 하락장입니다. 새 기록도 장별로 나눠 섞습니다. 2017년 12월부터 81번 바뀌어 경계가 자주 흔들립니다. 하락장 매매는 몇 번의 급락에 몰려 있어 건수만큼 믿을 수 없습니다.';
  const ver = (c) => { c = JSON.parse(JSON.stringify(c)); delete c.from; delete c.to; if (A.addTrendOk) A.addTrendOk(c); return SM.cfgVer(c); };
  function edgeOf(sid) {
    const id = String(sid || '').replace(/^seed-/, ''), x = E.d && E.d.strategies && E.d.strategies[id]; if (!x || id === sid) return null;
    const sv = (A.getState().strategies || []).find((q) => q.id === sid), ex = SM.EXAMPLES.find((q) => q.id === id); if (!sv || !sv.cfg || !ex) return null;
    if (!memo.has(id)) { const c = ex.mk(); memo.set(id, { own: SM.cfgVer(c), v: ver(c) }); } const m = memo.get(id); return m.own === x.ver && m.v === ver(sv.cfg) ? x : null;
  }
  const inner = (ids, long) => {
    const l = ids.map(edgeOf).filter(Boolean).sort((a, b) => b.g - a.g || b.ex - a.ex), x = l[0]; if (!x) return '';
    const t = `시장보다 ${pp(x.ex)}%p · ${NM[x.g]}${x.q ? ` (새 기록 ${x.q.n}건 반영)` : ''}`;
    return `<span class="chip ${CL[x.g]} egc" title="${esc(t)}">${long ? `시장보다 ${pp(x.ex)}%p · ${NM[x.g]}` : `시장 ${pp(x.ex)}%p`}</span>${x.warn ? '<span class="chip warnc egc" title="새 기록이 시장보다 뚜렷하게 나쁩니다">⚠️ 약해지는 중</span>' : ''}`;
  };
  /* 표시 자리. 자료가 아직 없으면 빈자리를 두었다가 읽은 뒤 채움(화면을 다시 그리지 않음) */
  A.edgeMark = (ids, long) => { const l = [].concat(ids || []).filter((x) => /^seed-/.test(x)); if (!l.length) return ''; load(); return `<span class="eg" data-eg="${esc(l.join(','))}" data-long="${long ? 1 : ''}">${E.d ? inner(l, long) : ''}</span>`; };
  /* 전략 순위: 기본 설정 그대로인 전략에만. 1~5위는 동그라미 숫자, 그 뒤는 회색 ‘N위’, [시험] 전략은 ‘시험’ */
  const rankVer = new Map();
  A.rankOf = (sid, cfg) => {
    const id = String(sid || '').replace(/^seed-/, ''); if (id === String(sid || '')) return null; const o = SM.stratRanks().get(id); if (!o) return null;
    const sv = (A.getState().strategies || []).find((q) => q.id === sid), c = cfg || (sv && sv.cfg); if (!c) return null;
    if (!rankVer.has(id)) { const x = SM.EXAMPLES.find((q) => q.id === id).mk(); rankVer.set(id, SM.cfgVer(x) === o.ver ? ver(x) : ''); } return rankVer.get(id) && rankVer.get(id) === ver(c) ? o : null;
  };
  const rankVal = (o) => (!o ? 999 : o.test ? 500 : o.n);
  A.rankSort = (list, idOf, cfgOf) => list.map((x, i) => ({ x, i, v: rankVal(A.rankOf(idOf ? idOf(x) : x, cfgOf && cfgOf(x))) })).sort((a, b) => a.v - b.v || a.i - b.i).map((q) => q.x);
  const rankTip = (o) => (o.test ? `시험 중인 전략입니다. 과거 자료를 보고 만들어 숫자가 부풀려졌을 수 있어 순위에서 뺐습니다.\n과거 계좌 연 ${o.y}% · 최대 낙폭 ${o.dd}%` : `전략 순위 ${o.n}위 (${o.of}개 중)\n과거 계좌 연 ${o.y}% · 최대 낙폭 ${o.dd}% · 운에 따라 연 ${o.lo}~${o.hi}%\n\n그 전략 하나로 1,000만 원 계좌를 굴린 과거 수익률이 높은 순입니다. 가까운 순위는 큰 차이가 아닙니다. 전략의 순위이지 이 종목이 오를 확률이 아닙니다.${o.rk ? `\n\n하락장 ${o.rk.d[0]}위(연 ${o.rk.d[1]}%) · 상승장 ${o.rk.u[0]}위(연 ${o.rk.u[1]}%)` : ''}`);
  /* plain: 다른 버튼 안에 넣을 때(누르는 설명 없음) */
  A.rankMark = (sid, plain, cfg) => { const o = A.rankOf(sid, cfg); if (!o) return ''; const top = !o.test && o.n <= 5, t = o.test ? '시험' : top ? String(o.n) : o.n + '위', c = `rkm${top ? ' top' : ''}`, lb = o.test ? '시험 중인 전략(순위 없음)' : `전략 순위 ${o.n}위 · 과거 계좌 연 ${o.y}%`; return (plain ? `<span class="${c}" title="${esc(lb)}" aria-label="${esc(lb)}">${t}</span>` : `<button type="button" class="${c}" data-act="qm" aria-label="${esc(lb)}: 설명 보기" data-t="${esc(rankTip(o))}">${t}</button>`) + regSpot(o, plain); };
  /* 지금 장 순위: 코스피가 120일 평균 위(상승장)·아래(하락장)인지에 맞춰, 그런 날들의 성적으로 매긴 순위. 좁은 자리(plain)에는 5위까지만. 장 자료(edge.json)를 읽은 뒤 채움 */
  const RS = { u: '상승', d: '하락' };
  const regTip = (o, k) => { const m = (SM.EX_REG || {})._mkt || []; return `지금은 ${RN[k]}입니다. 과거 ${RN[k]}이던 날만 모으면 이 전략은 ${o.rk[k][0]}위입니다(${o.of}개 중).\n\n${RN[k]} 연 ${o.rk[k][1]}% · 전체 종목을 똑같이 샀다면 연 ${m[k === 'd' ? 0 : 1]}%\n${k === 'd' ? '상승장' : '하락장'}에서는 ${o.rk[k === 'd' ? 'u' : 'd'][0]}위(연 ${o.rk[k === 'd' ? 'u' : 'd'][1]}%)\n\n지금 상장된 종목으로만 계산해 실제보다 좋게 나오며, 떨어질 때 사는 전략이 특히 그렇습니다. 장이 바뀌면 순위도 바뀝니다.`; };
  const regIn = (id, plain) => { const k = nowKey(), o = SM.stratRanks().get(id); if (!k || !o || !o.rk || (plain && o.rk[k][0] > 5)) return ''; const n = o.rk[k][0], c = `rkr${n <= 5 ? ' top' : ''}`, t = `${RS[k]} ${n}위`; return plain ? `<span class="${c}" title="${esc(`${RN[k]} 순위 ${n}위 · 연 ${o.rk[k][1]}%`)}">${t}</span>` : `<button type="button" class="${c}" data-act="qm" aria-label="지금 ${RN[k]} 순위 ${n}위: 설명 보기" data-t="${esc(regTip(o, k))}">${t}</button>`; };
  const regSpot = (o, plain) => { if (!o.rk) return ''; load(); return `<span class="rkg" data-rk="${o.id}" data-p="${plain ? 1 : ''}">${regIn(o.id, plain)}</span>`; };
  /* 장별 순위표(설정 카드 안): 지금 장 순위 순 */
  const rankTable = () => { const k = nowKey() || 'd', L = [...SM.stratRanks().values()].filter((o) => o.rk).sort((a, b) => a.rk[k][0] - b.rk[k][0]), m = (SM.EX_REG || {})._mkt; if (!L.length || !m) return '';
    const cell = (o, q) => `<td class="${q === k ? 'now' : ''}"><b>${o.rk[q][0]}위</b> <small>연 ${o.rk[q][1]}%</small></td>`, nm = (o) => String(SM.EXAMPLES.find((e) => e.id === o.id).name).replace(/ : .*$/, '').replace(/^예시 · /, '').split(' → ')[0];
    return `<details class="nofold rktab"><summary><b>장별 전략 순위표</b> <small class="muted">하락장·상승장으로 나눈 순위</small></summary><p class="hint keep">1,000만 원 계좌로 굴린 과거 9년을 하락장이던 날(${m[2].toLocaleString('en-US')}일)과 상승장이던 날(${m[3].toLocaleString('en-US')}일)로 나눈 연 수익률입니다. 비교: 전체 종목을 똑같이 샀다면 하락장 ${m[0]}%, 상승장 ${m[1]}%. [시험] 전략은 뺐습니다.</p><table class="mini rkt"><thead><tr><th>전략</th><th>종합</th><th>하락장</th><th>상승장</th></tr></thead><tbody>${L.map((o) => `<tr><td>${esc(nm(o))}</td><td>${o.n}위</td>${cell(o, 'd')}${cell(o, 'u')}</tr>`).join('')}</tbody></table></details>`; };
  A.rankBest = (sids) => A.rankSort([].concat(sids || []))[0] || '';
  /* 보유 목록 한 줄: 이 종목에 연결한 전략을 순위 순으로 2개까지 */
  A.rankLine = (st) => { const L = A.rankSort(st.strats || [], (q) => q.id, (q) => q.cfg); if (!L.length) return ''; const nm = (q) => String(q.name || '').replace(/ : .*$/, '').replace(/^예시 · /, '').split(' → ')[0]; return `<small class="hstr">${L.slice(0, 2).map((q) => `<span>${A.rankMark(q.id, true, q.cfg)}${esc(nm(q))}</span>`).join('')}${L.length > 2 ? `<span class="muted">외 ${L.length - 2}</span>` : ''}</small>`; };
  A.edgeOf = edgeOf; A.edgeLoad = (force) => load(force);
  /* 등급 높은 순 → 시장보다 더 번 몫 순. 등급이 없는 전략(직접 만든 것 등)은 ‘조금 나음’과 ‘비슷함’ 사이. 같은 순위는 원래 순서 */
  A.edgeSort = (list) => list.map((x, i) => { const e = edgeOf(x.id); return { x, i, g: e ? e.g : 1.5, v: e ? e.ex : 0 }; }).sort((a, b) => b.g - a.g || b.v - a.v || a.i - b.i).map((q) => q.x);
  /* 상승장·하락장별 승률. 서버가 나눠 계산한 값(x.r)과 지금 장(d.mkt) */
  const RN = { u: '상승장', d: '하락장' }, nowKey = () => (E.d && E.d.mkt ? (E.d.mkt.up ? 'u' : 'd') : ''), few = (v) => (!v || v[0] < 10 ? '거의 안 삼' : v[0] < 30 ? `자료 적음(${v[0]}건)` : '');
  const regCell = (v) => few(v) || `승률 <b>${Math.round(v[1] * 100)}%</b> · 평균 ${pp(v[2])}% <small class="muted">${v[0].toLocaleString('en-US')}건${v[5] ? `(새 ${v[5]})` : ''}</small>`;
  A.edgeReg = (sid) => { const x = edgeOf(sid), k = nowKey(); return x && x.r ? `<span class="regs">${['u', 'd'].map((q) => `<span class="reg ${q === k ? 'now' : ''}"><i>${RN[q]}${q === k ? ' · 지금' : ''}</i> <span>${regCell(x.r[q])}${q === k && x.off && !few(x.r[q]) ? ' <span class="muted">⏸ 지금은 시장 조건 대기</span>' : ''}</span></span>`).join('')}</span>` : ''; };
  A.edgeNow = () => { const m = E.d && E.d.mkt; return m ? `지금은 <b>${m.up ? '상승장' : '하락장'}</b> · 코스피가 120일 평균보다 ${Math.abs(m.gap * 100).toFixed(1)}% ${m.gap >= 0 ? '위' : '아래'}(${esc(m.at.slice(5).replace('-', '/'))})` : ''; };
  /* 지금 장에서 나은 순: 시장보다 더 번 몫에서 오차를 뺀 값(매매가 적거나 몇 번에 몰린 전략이 앞서지 않게). 지금 자체 시장 조건에 막혀 안 사는 전략(off)은 그 뒤, 30건 미만은 맨 뒤 */
  A.edgeNowSort = (list) => { const k = nowKey(), val = (x) => { const e = edgeOf(x.id), v = e && e.r && k && e.r[k]; return v && v[0] >= 30 ? v[3] - (v[4] || 0) - (e.off ? 5 : 0) : -9; }; return list.map((x, i) => ({ x, i, v: val(x) })).sort((a, b) => b.v - a.v || a.i - b.i).map((q) => q.x); };
  const paint = () => { document.querySelectorAll('.eg[data-eg]').forEach((el) => { el.innerHTML = inner(el.dataset.eg.split(','), !!el.dataset.long); }); document.querySelectorAll('.rkg[data-rk]').forEach((el) => { el.innerHTML = regIn(el.dataset.rk, !!el.dataset.p); }); const c = document.getElementById('edgeCard'); if (c) c.innerHTML = body(); if (A.sheetRefresh) A.sheetRefresh(); };
  let job = null; const load = (force) => (job && !force ? job : (job = read(force)));
  async function read(force) { if (!SM.data || !SM.data.edge || (E.st && !force)) return; E.st = 'load'; try { E.d = await SM.data.edge(!!force); } catch (e) { E.d = null; } E.st = 'ok'; paint(); }
  function body() {
    const d = E.d, h = `<section class="card"><h2>시장 대비 성적과 등급${A.qtip ? A.qtip(TIP, '', '시장 대비 성적 설명') : ''}</h2>`; if (!d || !d.strategies) return h + `<p class="muted">${E.st === 'ok' ? '아직 계산 결과가 없습니다.' : '읽는 중…'}</p></section>`;
    const rows = (A.getState().strategies || []).map((sv) => ({ sv, x: edgeOf(sv.id) })).filter((r) => r.x).sort((a, b) => b.x.ex - a.x.ex), c = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : ''), n = [3, 2, 1, 0].map((g) => `${NM[g]} ${rows.filter((r) => r.x.g === g).length}개`);
    return h + `<p class="hint keep">${n.join(' · ')}. ${d.days > 0 ? `새 기록은 ${esc(d.since)}부터 <b>${d.days}거래일</b>째입니다(${esc(d.at)} 종가 기준).` : '새 기록은 다음 거래일부터 쌓입니다.'} ‘지금’은 과거와 새 기록을 섞은 값입니다. 승률이 높아도 시장보다 못할 수 있습니다.</p>${A.edgeNow() ? `<p class="hint keep regnow">${A.edgeNow()}. 상승장·하락장은 산 날 기준이며, 승률보다 <b>평균</b>(1회 수익)을 함께 보세요.</p>` : ''}${rankTable()}
      <div class="tablewrap"><table class="cmp egtab scf"><thead><tr><th>전략</th><th>지금</th><th>등급</th><th>과거</th><th>새 기록</th><th>상승장</th><th>하락장</th></tr></thead><tbody>${rows.map(({ sv, x }) => `<tr data-act="scFold" tabindex="0"><td data-label="전략"><span class="v">${esc(String(sv.name).replace(/ : .*$/, '').replace(/^예시 · /, '').split(' → ')[0])}</span></td><td data-label="지금" class="${c(x.ex)}"><b>${pp(x.ex)}%p</b></td><td data-label="등급"><span class="v"><span class="chip ${CL[x.g]}">${NM[x.g]}</span>${x.g !== x.g0 ? ` <small class="muted">${x.g > x.g0 ? '▲' : '▼'} 처음 ${NM[x.g0]}</small>` : ''}${x.warn ? ' <span class="chip warnc">⚠️ 약해지는 중</span>' : ''}</span></td><td data-label="과거" class="${c(x.p.ex)}"><span class="v">${pp(x.p.ex)} <small class="muted">${x.p.n.toLocaleString('en-US')}건</small></span></td><td data-label="새 기록" class="${x.q ? c(x.q.ex) : 'muted'}"><span class="v">${x.q ? `${pp(x.q.ex)} <small class="muted">${x.q.n}건${x.q.open ? ` · 보유 중 ${x.q.open}` : ''} · 비중 ${Math.round(x.w * 100)}%</small>` : '아직 없음'}</span></td>${['u', 'd'].map((q) => `<td data-label="${RN[q]}" class="regtd"><span class="v">${x.r ? regCell(x.r[q]) : '—'}</span></td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
  }
  A.edgeCard = () => { load(); return `<div id="edgeCard">${body()}</div>`; };
  A.edgeReset = (d) => { E.d = d || null; E.st = d ? 'ok' : ''; paint(); }; /* 시험용 */
})();
