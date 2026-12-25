/* ui-edge.js - 시장 대비 성적과 자동 등급 표시. 계산은 서버(tools/edge.js → data/edge.json), 앱은 보여 주기만 함.
   기본 제공 설정 그대로인 전략에만 나옴(설정을 고쳤으면 다른 전략이므로) */
(function () {
  'use strict';
  const SM = window.SM, A = SM.app, { esc } = A;
  const E = { d: null, st: '' }, NM = ['못함', '비슷함', '조금 나음', '뚜렷함'], CL = ['down', 'off', 'neu', 'hit'], memo = new Map();
  const pp = (v) => { const x = Math.round(v * 1000) / 10; return (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(1); };
  const TIP = '<b>시장보다 더 번 몫</b>: 매매 1회마다, 같은 기간에 전체 종목(약 350개)을 똑같이 샀을 때보다 몇 %p 더 벌었는지의 평균입니다. 수수료·세금·체결 오차로 0.6%를 뺍니다.<br><b>뚜렷함</b>: 우연으로 보기 어려울 만큼 크고, 기간을 나눠도 나음 · <b>조금 나음</b>: 나았지만 우연일 수 있음 · <b>비슷함</b>: ±0.5%p 안 · <b>못함</b>: 시장보다 덜 벎.<br><b>자동으로 바뀝니다</b>: 과거 성적을 12개월치로 치고 새 기록과 섞습니다. 새 기록이 쌓일수록 비중이 커집니다. 등급은 새 매매 30건·3개월이 넘어야 오르고, 10건부터 내려갈 수 있습니다. 새 성적이 뚜렷하게 나쁘면 ‘약해지는 중’이 먼저 뜹니다.<br><b>한계</b>: 지금 상장된 종목으로만 계산해 실제보다 좋게 나옵니다. 앞으로를 보장하지 않습니다.';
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
  A.edgeOf = edgeOf; A.edgeLoad = (force) => load(force);
  /* 등급 높은 순 → 시장보다 더 번 몫 순. 등급이 없는 전략(직접 만든 것 등)은 ‘조금 나음’과 ‘비슷함’ 사이. 같은 순위는 원래 순서 */
  A.edgeSort = (list) => list.map((x, i) => { const e = edgeOf(x.id); return { x, i, g: e ? e.g : 1.5, v: e ? e.ex : 0 }; }).sort((a, b) => b.g - a.g || b.v - a.v || a.i - b.i).map((q) => q.x);
  const paint = () => { document.querySelectorAll('.eg[data-eg]').forEach((el) => { el.innerHTML = inner(el.dataset.eg.split(','), !!el.dataset.long); }); const c = document.getElementById('edgeCard'); if (c) c.innerHTML = body(); if (A.sheetRefresh) A.sheetRefresh(); };
  let job = null; const load = (force) => (job && !force ? job : (job = read(force)));
  async function read(force) { if (!SM.data || !SM.data.edge || (E.st && !force)) return; E.st = 'load'; try { E.d = await SM.data.edge(!!force); } catch (e) { E.d = null; } E.st = 'ok'; paint(); }
  function body() {
    const d = E.d, h = `<section class="card"><h2>시장 대비 성적과 등급${A.qtip ? A.qtip(TIP, '', '시장 대비 성적 설명') : ''}</h2>`; if (!d || !d.strategies) return h + `<p class="muted">${E.st === 'ok' ? '아직 계산 결과가 없습니다.' : '읽는 중…'}</p></section>`;
    const rows = (A.getState().strategies || []).map((sv) => ({ sv, x: edgeOf(sv.id) })).filter((r) => r.x).sort((a, b) => b.x.ex - a.x.ex), c = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : ''), n = [3, 2, 1, 0].map((g) => `${NM[g]} ${rows.filter((r) => r.x.g === g).length}개`);
    return h + `<p class="hint keep">${n.join(' · ')}. ${d.days > 0 ? `새 기록은 ${esc(d.since)}부터 <b>${d.days}거래일</b>째입니다(${esc(d.at)} 종가 기준).` : '새 기록은 다음 거래일부터 쌓입니다.'} ‘지금’은 과거와 새 기록을 섞은 값입니다. 승률이 높아도 시장보다 못할 수 있습니다.</p>
      <div class="tablewrap"><table class="cmp egtab"><thead><tr><th>전략</th><th>지금</th><th>등급</th><th>과거</th><th>새 기록</th><th>과거 승률</th></tr></thead><tbody>${rows.map(({ sv, x }) => `<tr><td data-label="전략"><span class="v">${esc(String(sv.name).replace(/ : .*$/, '').replace(/^예시 · /, '').split(' → ')[0])}</span></td><td data-label="지금" class="${c(x.ex)}"><b>${pp(x.ex)}%p</b></td><td data-label="등급"><span class="v"><span class="chip ${CL[x.g]}">${NM[x.g]}</span>${x.g !== x.g0 ? ` <small class="muted">${x.g > x.g0 ? '▲' : '▼'} 처음 ${NM[x.g0]}</small>` : ''}${x.warn ? ' <span class="chip warnc">⚠️ 약해지는 중</span>' : ''}</span></td><td data-label="과거" class="${c(x.p.ex)}"><span class="v">${pp(x.p.ex)} <small class="muted">${x.p.n.toLocaleString('en-US')}건</small></span></td><td data-label="새 기록" class="${x.q ? c(x.q.ex) : 'muted'}"><span class="v">${x.q ? `${pp(x.q.ex)} <small class="muted">${x.q.n}건${x.q.open ? ` · 보유 중 ${x.q.open}` : ''} · 비중 ${Math.round(x.w * 100)}%</small>` : '아직 없음'}</span></td><td data-label="과거 승률">${Math.round(x.p.win * 100)}%</td></tr>`).join('')}</tbody></table></div></section>`;
  }
  A.edgeCard = () => { load(); return `<div id="edgeCard">${body()}</div>`; };
  A.edgeReset = (d) => { E.d = d || null; E.st = d ? 'ok' : ''; paint(); }; /* 시험용 */
})();
