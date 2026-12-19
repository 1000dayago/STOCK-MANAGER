/* ui-paper.js - 자동 가상매매(1단계: 실전 검증) 화면 · 실행 연결. 계산은 paper-auto.js(SM.paStep) */
(function () {
  'use strict';
  const SM = window.SM, A = SM.app;
  const { esc, toast } = A;
  const fmt = (v) => Math.round(Number(v) || 0).toLocaleString('en-US');
  const pc = (v, d = 1) => (v == null || !isFinite(v) ? '-' : (v >= 0 ? '+' : '') + (v * 100).toFixed(d) + '%');
  const cls = (v) => (v == null ? '' : v >= 0 ? 'upc' : 'downc');
  const shortNm = (s) => String(s || '').replace(/ : .*$/, '').replace(/^예시 · /, '');
  const accts = () => { const S = A.getState(); if (!S.paperAuto || !Array.isArray(S.paperAuto.accts)) S.paperAuto = { accts: [] }; return S.paperAuto.accts; };
  let busy = false, lastU = null, err = '';
  const cmp = {}; // 계좌별 ‘같은 기간 백테스트’ 비교(화면용, 저장 안 함)

  // 대상 종목 = 자동 수집 종목(저장소 목록). 안내창·화면 다시 그리기 없이 조용히 읽음
  async function univLoad() {
    await A.btRepoInit(); await A.btMarketLoad();
    const univ = new Map(), names = new Map();
    for (const w of A.btRepoList ? A.btRepoList() : []) { const c = await A.btRepoLoad(w.code, false, true).catch(() => null); if (c && c.data && c.data.o && c.data.c) { univ.set(w.code, c.data); names.set(w.code, w.name); } }
    return { univ, names };
  }
  A.paRun = async () => {
    if (busy || !accts().length) return; busy = true; err = ''; paint();
    try {
      const U = await univLoad(); lastU = U; if (!U.univ.size) { err = '자동 수집 데이터를 읽지 못했습니다'; return; }
      const S = A.getState(), list = accts(), end = SM.paEndDate(U.univ); let n = 0; // 읽는 동안 상태가 바뀌었을 수 있어 여기서 다시 가져옴
      for (const a of list) n += SM.paStep(a, U.univ, S.settings, { end, names: U.names });
      if (n) A.save();
    } catch (e) { err = e.message || String(e); } finally { busy = false; paint(); }
  };
  function spark(a) {
    const eq = a.eq || []; if (eq.length < 2) return '';
    const vs = eq.map((x) => x[1]).concat([a.cash0]), lo = Math.min(...vs), hi = Math.max(...vs), W = 220, H = 44, sx = (i) => (i / (eq.length - 1)) * W, sy = (v) => (hi === lo ? H / 2 : H - 3 - ((v - lo) / (hi - lo)) * (H - 6));
    const last = eq[eq.length - 1][1];
    return `<svg class="paspark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${W}" y1="${sy(a.cash0)}" y2="${sy(a.cash0)}" class="base"/><polyline points="${eq.map((x, i) => `${sx(i).toFixed(1)},${sy(x[1]).toFixed(1)}`).join(' ')}" class="${last >= a.cash0 ? 'up' : 'down'}"/></svg>`;
  }
  function acctHtml(a) {
    const S = A.getState(), sm = SM.paSummary(a, lastU && lastU.univ), sv = (S.strategies || []).find((x) => x.id === a.sid), changed = sv && sv.cfg && SM.cfgVer(sv.cfg) !== a.ver, c = cmp[a.id];
    const warn = c && c.ret != null && sm.days >= 20 && sm.ret < c.ret - 0.05;
    const fills = (a.fills || []).slice(-15).reverse();
    return `<div class="paacct" data-pa="${esc(a.id)}">
      <div class="s1"><b>${esc(shortNm(a.name))}</b><span class="amt ${cls(sm.ret)}">${fmt(sm.equity)}원 <small>${pc(sm.ret, 2)}</small></span></div>
      <div class="s2 chips"><span class="chip off">${esc(a.start)} 시작 · ${sm.days}일 처리${a.last ? ` (마지막 ${esc(a.last)})` : ''}</span><span class="chip off">최대 낙폭 ${pc(sm.mdd)}</span><span class="chip neu">매도 ${sm.sells}회 · 승률 ${sm.winRate == null ? '-' : Math.round(sm.winRate * 100) + '%'}</span><span class="chip off">보유 ${sm.pos.length}종목</span><span class="chip ${sm.pend.length ? 'warnc' : 'off'}">다음 거래일 주문 ${sm.pend.length}건</span>${sm.cancels ? `<span class="chip off" title="상한가 시작·거래정지·자금 부족 등">못 한 주문 ${sm.cancels}건</span>` : ''}</div>
      ${spark(a)}
      ${changed ? '<p class="hint keep">전략 설정이 바뀌었습니다. 이 계좌는 <b>시작할 때 설정 그대로</b> 검증합니다(새 설정은 새 계좌로).</p>' : ''}
      ${c ? `<p class="hint keep ${warn ? 'warn' : ''}">같은 기간 백테스트(같은 자금·종목당 한도): <b class="${cls(c.ret)}">${pc(c.ret, 2)}</b> · 가상 계좌 <b class="${cls(sm.ret)}">${pc(sm.ret, 2)}</b>${warn ? ' — <b>백테스트보다 5%p 넘게 나쁨: 과최적화를 의심해 보세요</b>' : sm.days < 20 ? ' (20일 이상 쌓여야 비교가 의미 있음)' : ''}</p>` : ''}
      <details class="perfbox"><summary>보유·주문·체결 기록</summary>
        ${sm.pos.length ? `<div class="tablewrap"><table class="cytab patab"><thead><tr><th>보유</th><th>수량</th><th>평단</th><th>종가</th><th>수익</th><th>매수일</th></tr></thead><tbody>${sm.pos.map((p) => `<tr><td>${esc(p.name)}</td><td>${fmt(p.qty)}</td><td>${fmt(p.avg)}</td><td>${p.close ? fmt(p.close) : '-'}</td><td class="${cls(p.ret)}">${pc(p.ret)}</td><td>${esc(p.since || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">보유 없음</p>'}
        ${sm.pend.length ? `<p><b>다음 거래일 시가 주문</b> ${sm.pend.map((o) => `<span class="chip ${o.side === 'B' ? 'up' : 'down'}">${o.side === 'B' ? '매수' : '매도'} ${esc(o.name || o.code)} ${fmt(o.qty)}주</span>`).join(' ')}</p>` : ''}
        ${fills.length ? `<div class="tablewrap"><table class="cytab patab"><thead><tr><th>날짜</th><th>종목</th><th>구분</th><th>수량</th><th>체결가</th><th>손익</th><th>사유</th></tr></thead><tbody>${fills.map((f) => `<tr class="${f.st === 'cancel' ? 'muted' : ''}"><td>${esc(String(f.d).slice(2))}</td><td>${esc(f.name || f.code)}</td><td>${f.side === 'B' ? '매수' : '매도'}${f.st === 'cancel' ? ' ✕' : ''}</td><td>${fmt(f.qty)}</td><td>${f.px ? fmt(f.px) : '-'}</td><td class="${cls(f.pnl)}">${f.pnl != null ? fmt(f.pnl) + ` <small>${pc(f.ret)}</small>` : ''}</td><td><small>${esc(f.st === 'cancel' ? f.note : (f.why || '') + (f.note ? ' · ' + f.note : ''))}</small></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">아직 체결이 없습니다. 시작일 종가로 만든 주문은 다음 거래일 시세가 수집된 뒤 체결됩니다.</p>'}
      </details>
      <div class="btns"><button type="button" class="btn sm" data-act="paCompare" data-id="${esc(a.id)}">같은 기간 백테스트와 비교</button><button type="button" class="btn sm danger" data-act="paDel" data-id="${esc(a.id)}">계좌 삭제</button></div></div>`;
  }
  A.paHtml = () => {
    const list = accts(), head = `<div class="row between"><h2>🤖 자동 가상매매 <small class="muted">1단계 · 실전 검증 · 설정 고정 · 고치지 않는 기록</small></h2>${list.length < SM.PA_MAX ? '<button type="button" class="btn sm" data-act="paNewOpen">+ 가상 계좌</button>' : ''}</div>`;
    const st = busy ? '<p class="muted">수집된 시세로 이어서 처리하는 중…</p>' : err ? `<p class="hint warn keep">${esc(err)}</p>` : '';
    const body = list.length ? list.map(acctHtml).join('') : '<p class="muted">전략을 고르면 <b>지금부터</b> 사람 손 없이 매일 신호대로 가상 매수·매도를 기록합니다. 종가로 신호 → 다음 거래일 시가 체결(슬리피지·수수료·세금, 상한가 시작·거래정지는 못 함, 거래량 1%까지). 결과는 다시 계산하지 않아 백테스트처럼 과거에 맞출 수 없습니다.</p>';
    return `<section class="card" id="paCard">${head}${st}${body}<p class="hint keep">앱을 열거나 추천 신호를 계산할 때 처리 못 한 날을 순서대로 따라잡습니다. 대상 = 자동 수집 종목. 아직 반영 안 됨: 장중 돌파(당일 체결) 규칙, 액면분할.</p></section>`;
  };
  const paint = () => { const el = document.getElementById('paCard'); if (el) el.outerHTML = A.paHtml(); };
  A.paPaint = paint;
  A.afterRender.pnl = ((o) => function () { if (o) o(); if (document.getElementById('paCard') && accts().length) A.paRun(); })(A.afterRender.pnl);

  A.handlers.paNewOpen = async () => {
    const S = A.getState(), list = accts(), room = SM.PA_MAX - list.length; if (room <= 0) return toast(`가상 계좌는 ${SM.PA_MAX}개까지입니다`, true);
    const svs = (S.strategies || []).filter((x) => x.cfg && x.folder !== SM.CAUTION_FOLDER), use = new Map();
    for (const st of S.stocks) for (const l of st.lots || []) { const m = SM.lotMain(l); if (m && m.id) use.set(m.id, (use.get(m.id) || 0) + 1); }
    const sorted = svs.slice().sort((a, b) => (use.get(b.id) || 0) - (use.get(a.id) || 0)), pre = new Set(sorted.slice(0, Math.min(2, room)).map((x) => x.id)), taken = new Set(list.map((a) => a.sid));
    if (!svs.length) return toast('저장된 전략이 없습니다', true);
    A.openModal(`<h3>자동 가상 계좌 만들기</h3>
      <p class="hint keep">고른 전략마다 계좌가 하나씩 생깁니다(최대 ${room}개). 시작일 = 가장 최근 수집일 종가부터 신호를 봅니다. 시작하면 그때의 전략 설정이 고정됩니다.</p>
      <div class="stratlist palist">${sorted.map((x) => `<label class="chk"><input type="checkbox" name="paSid" value="${esc(x.id)}" ${pre.has(x.id) && !taken.has(x.id) ? 'checked' : ''}> <span>${esc(shortNm(x.name))}${use.get(x.id) ? ` <small class="muted">내 매수 ${use.get(x.id)}건</small>` : ''}${taken.has(x.id) ? ' <small class="muted">(이미 검증 중)</small>' : ''}</span></label>`).join('')}</div>
      <div class="grid2"><label>시작 자금(원)<input name="cash" value="10,000,000" inputmode="numeric"></label><label>종목당 한도(원)<input name="per" value="2,000,000" inputmode="numeric"></label><label>슬리피지(%) <small class="muted">신호 기록의 실제 체결 차이로 조정</small><input name="slip" value="0.2" inputmode="decimal"></label></div>
      <div class="btns"><button class="btn primary" type="submit">시작</button><button class="btn" type="button" data-act="closeModal">취소</button></div>`, async (fd) => {
      const ids = fd.getAll('paSid').map(String).slice(0, room), nn = (k, d) => { const v = Number(String(fd.get(k) || '').replace(/,/g, '')); return Number.isFinite(v) && v >= 0 ? v : d; };
      if (!ids.length) return toast('전략을 하나 이상 고르세요', true);
      const cash = nn('cash', 10000000), per = nn('per', 2000000), slip = Math.min(5, nn('slip', 0.2)); if (!(cash > 0)) return toast('시작 자금을 입력하세요', true);
      A.closeModal(); toast('시작일을 정하는 중…');
      const U = await univLoad().catch(() => null), start = U && SM.paEndDate(U.univ); if (!start) return toast('자동 수집 데이터를 읽지 못해 시작하지 못했습니다', true);
      const S2 = A.getState(), list2 = accts();
      for (const id of ids) { if (list2.length >= SM.PA_MAX) break; const sv = (S2.strategies || []).find((x) => x.id === id); if (!sv || !sv.cfg) continue; if (SM.cfgVerKeep) SM.cfgVerKeep(S2, sv.cfg); list2.push(SM.paNew({ sid: sv.id, name: sv.name, cfg: sv.cfg, start, cash, per, slip })); }
      lastU = U; A.save(); A.render(); toast(`가상 계좌를 시작했습니다(${start} 종가부터)`); A.paRun();
    });
  };
  A.handlers.paDel = (el) => {
    const list = accts(), k = list.findIndex((a) => a.id === el.dataset.id); if (k < 0) return;
    if (!confirm(`‘${shortNm(list[k].name)}’ 가상 계좌와 기록을 삭제할까요? 되돌릴 수 없습니다.`)) return;
    list.splice(k, 1); delete cmp[el.dataset.id]; A.save(); paint();
  };
  A.handlers.paCompare = async (el) => {
    const a = accts().find((x) => x.id === el.dataset.id); if (!a) return; el.disabled = true; el.textContent = '계산 중…';
    try {
      const U = lastU || await univLoad(), S = A.getState(), items = [];
      for (const [code, data] of U.univ) { let res = null; try { res = SM.runBacktest(data, Object.assign(JSON.parse(JSON.stringify(a.cfg)), { from: a.start, to: a.last || '' }), S.settings); } catch (e) { res = null; } if (res && !res.error) items.push({ code, name: U.names.get(code) || code, data, res, market: 'KR' }); await new Promise((r) => setTimeout(r, 0)); }
      const r = SM.portfolioReplay(items, { capital: a.cash0, perStock: a.per }, S.settings); cmp[a.id] = { ret: r && !r.error ? r.ret : null, at: Date.now() };
    } catch (e) { toast('비교하지 못했습니다: ' + (e.message || e), true); }
    paint();
  };
})();
