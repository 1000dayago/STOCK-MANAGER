/* ui-bot.js - 4단계: 모의투자 자동 주문 화면. 앱은 제어 문서(users/{uid}/app/control)만 쓰고, 서버 장부(app/bot)는 읽기만 함.
   켜기/끄기 · 승인형/완전 자동 · 전략(최대 2개, 켤 때 설정 고정) · 한도 · 계획 승인 · 즉시 정지 · 재개 · 주문 기록 */
(function () {
  'use strict';
  const SM = window.SM, A = SM.app;
  const { esc, toast } = A;
  const fmt = (v) => (v == null || !isFinite(v) ? '-' : Math.round(Number(v)).toLocaleString('en-US'));
  const pc = (v) => (v == null || !isFinite(v) ? '-' : (v >= 0 ? '+' : '') + (v * 100).toFixed(2) + '%');
  const shortNm = (s) => String(s || '').replace(/ : .*$/, '').replace(/^예시 · /, '');
  const DEF = { on: false, mode: 'approve', strats: [], slots: 20, fund: 10000000, per: 2000000, maxOrders: 20, maxDayAmt: 10000000, buyCap: 3, lossDay: 8, lossTotal: 52 };
  let ctl = null, bot = null, at = 0, busy = false, editing = false;
  const user = () => { const sy = SM.sync && SM.sync.S; return sy && sy.user; };
  async function load(force) {
    if (busy || (!force && at && Date.now() - at < 60000)) return;
    busy = true;
    try { if (SM.sync && SM.sync.readDocJson) { const [c, b] = await Promise.all([SM.sync.readDocJson('control').catch(() => null), SM.sync.readDocJson('bot').catch(() => null)]); ctl = c; bot = b; mark(); } at = Date.now(); } finally { busy = false; }
  }
  const mark = () => { if ((bot || (ctl && ctl.on)) && A.bkMark) A.bkMark(); }; // 모의 주문을 켰으면 손익에 ‘증권사’ 탭
  A.botLoad = () => load();
  // 시험·외부 주입용(로그인 없이 화면 확인)
  A.botSetDocs = (c, b) => { ctl = c; bot = b; at = Date.now(); paint(); };
  A.botWrite = async (obj) => { if (A.botWriteHook) return A.botWriteHook(obj); await SM.sync.writeDocJson('control', obj); };
  async function writeCtl(patch, msg) {
    const next = Object.assign({}, DEF, ctl || {}, patch, { updatedAt: Date.now() });
    try { await A.botWrite(next); ctl = next; mark(); paint(); if (msg) toast(msg); return true; } catch (e) { toast('저장하지 못했습니다: ' + (e.message || e), true); return false; }
  }
  const ST = { sent: ['neu', '주문 들어감'], filled: ['up', '체결'], partial: ['warnc', '일부 체결'], cancel: ['off', '취소·거부'], error: ['down', '실패'], skip: ['off', '승인 안 됨'] };
  /* 내 투자금 설정(추천 › 자금 자동 배분)을 자동 주문 값으로 */
  const mine = () => { const al = SM.allocOf(A.getState()); return al && al.pool > 0 ? Object.assign({ slots: al.slots, fund: al.pool, maxDayAmt: al.pool, maxOrders: Math.min(30, Math.max(20, al.slots)) }, SM.botLimits(al.slots, al)) : null; };
  const same = (c, m) => ['slots', 'maxDayAmt', 'fund', 'lossTotal', 'lossDay', 'maxOrders'].every((k) => Number(c[k]) === m[k]);
  function limHtml(c) {
    const n = c.slots > 0 ? c.slots : 20, dd = Math.round(SM.allocDd(n)), t = Number(c.lossTotal) || 0, d = Number(c.lossDay) || 0, w = (p) => (c.fund > 0 ? ` (약 ${fmt((c.fund * p) / 100)}원)` : '');
    return `<p class="hint keep">고점에서 <b>${t}%</b>${w(t)} 떨어지거나 하루에 <b>${d}%</b>${w(d)} 넘게 잃으면 새로 사지 않습니다. 파는 주문은 계속합니다.</p>${t <= dd ? `<p class="hint warn keep">비슷한 전략이 과거에 최대 약 ${dd}% 떨어졌습니다. 한도가 이보다 작으면 도중에 멈춰 끝까지 시험하지 못할 수 있습니다.</p>` : ''}${d < 5 ? `<p class="hint warn keep">하루 -3%는 과거에 1년에 5~9번 있었습니다. ${SM.botLimits(n).lossDay}%를 추천합니다.</p>` : ''}`;
  }
  function formHtml(c) {
    const m = mine(); if (!ctl && m) c = Object.assign({}, c, m); /* 처음 켤 때는 내 투자금 설정을 미리 채움 */
    const S = A.getState(), svs = (S.strategies || []).filter((x) => x.cfg && x.folder !== SM.CAUTION_FOLDER && (x.cfg.market || 'KR') === 'KR'), on = new Set((c.strats || []).map((x) => x.sid));
    const paSids = new Set((A.paAccts ? A.paAccts() : []).flatMap((a) => (a.mix ? a.mix.map((m) => m.sid) : [a.sid])));
    return `<form id="botForm" class="botform">
      <p><b>방식</b> <label class="chk"><input type="radio" name="mode" value="approve" ${c.mode !== 'auto' ? 'checked' : ''}> 승인형 <small class="muted">(저녁 계획 → 내가 승인한 주문만 아침에 실행)</small></label> <label class="chk"><input type="radio" name="mode" value="auto" ${c.mode === 'auto' ? 'checked' : ''}> 완전 자동</label></p>
      <p><b>전략</b> <small class="muted">최대 2개 · 켤 때의 설정을 고정(나중에 전략을 고쳐도 자동 주문은 그대로)</small></p>
      <div class="stratlist palist">${svs.map((x) => `<label class="chk"><input type="checkbox" name="botSid" value="${esc(x.id)}" ${on.has(x.id) ? 'checked' : ''}> <span>${esc(shortNm(x.name))}${paSids.has(x.id) ? ' <small class="muted">가상 계좌로 검증 중</small>' : ''}</span></label>`).join('') || '<p class="muted">저장된 전략이 없습니다.</p>'}</div>
      ${m ? `<div class="botmine"><span><b>내 투자금에 맞추기</b> <small class="muted">주식에 쓸 돈 ${fmt(m.fund)}원 · ${m.slots}칸 · ${m.lossTotal}%에서 매수 멈춤</small></span><button type="button" class="btn sm" data-act="botMine" ${same(c, m) ? 'disabled' : ''}>${same(c, m) ? '맞춰짐' : '맞추기'}</button></div>` : '<p class="hint keep">종목 › 추천에서 ‘살 금액 자동으로 정하기’를 켜면 견딜 손실에 맞춘 값이 여기에 채워집니다.</p>'}
      <div class="grid2"><label>몇 칸으로 나눌까요 <small class="muted">가상 계좌와 같은 규칙</small><select class="inp" name="slots" data-change="botLim">${[...new Set([10, 15, 20, 25, 30].concat(c.slots > 0 ? [c.slots] : []))].sort((a, b) => a - b).map((n) => `<option value="${n}" ${n === c.slots ? 'selected' : ''}>${n}칸${n === 20 ? ' (추천)' : ''}</option>`).join('')}<option value="0" ${c.slots > 0 ? '' : 'selected'}>안 나눔(전략에 적힌 금액)</option></select></label><label>굴릴 돈(원) <small class="muted">가상 계좌 시작 자금과 같게 · 0이면 모의 계좌 전체</small><input name="fund" data-input="botLim" value="${fmt(c.fund)}" inputmode="numeric"></label>
      <label>종목당 한도(원) <small class="muted">안 나눔일 때만 씀</small><input name="per" value="${fmt(c.per)}" inputmode="numeric"></label><label>하루 최대 주문 건수<input name="maxOrders" value="${c.maxOrders}" inputmode="numeric"></label>
      <label>하루 매수 총액 한도(원)<input name="maxDayAmt" value="${fmt(c.maxDayAmt)}" inputmode="numeric"></label><label>매수 지정가 상한(전일 종가 +%) <small class="muted">이보다 높게 시작하면 안 삼</small><input name="buyCap" value="${c.buyCap}" inputmode="decimal"></label>
      <label>하루 손실 한도(%) <small class="muted">넘으면 매수 정지</small><input name="lossDay" data-input="botLim" value="${c.lossDay}" inputmode="decimal"></label><label>누적 낙폭 한도(%) <small class="muted">고점 대비, 넘으면 매수 정지</small><input name="lossTotal" data-input="botLim" value="${c.lossTotal}" inputmode="decimal"></label></div>
      <div id="botLimBox">${limHtml(c)}</div>
      <div class="btns"><button type="button" class="btn primary" data-act="botSave">${c.on ? '설정 저장' : '저장하고 켜기'}</button>${editing ? '<button type="button" class="btn" data-act="botEditCancel">취소</button>' : ''}</div></form>`;
  }
  function planHtml(c, b) {
    const pl = b && b.plan; if (!pl) return '<p class="muted">아직 주문 계획이 없습니다. 켜 두면 다음 수집(저녁) 뒤에 계획이 만들어집니다.</p>';
    const appr = c.approve && c.approve.date === pl.date ? new Set(c.approve.keys || []) : null, approveMode = c.mode !== 'auto';
    const rows = (pl.orders || []).map((o) => `<tr><td>${approveMode && !pl.done ? `<input type="checkbox" class="botok" value="${esc(o.key)}" ${!appr || appr.has(o.key) ? 'checked' : ''}>` : ''}</td><td><span class="chip ${o.side === 'B' ? 'up' : 'down'}">${o.side === 'B' ? '매수' : '매도'}</span></td><td>${esc(o.name)}</td><td>${fmt(o.qty)}</td><td>${o.side === 'B' ? '지정가 ' + fmt(o.price) : '시장가'}</td><td>${fmt(o.close)}</td><td><small>${esc(o.why || '')}${o.cut ? ` · ${esc(o.cut)}` : ''}</small></td></tr>`).join('');
    const nx = SM.nextOpen(pl.date), when = `${SM.mdw(nx)} ${SM.lateOpen(nx) ? '09:35(10시 개장)' : '08:35'}`;
    const stTxt = pl.done ? `${esc(pl.done)} 실행함` : approveMode ? (appr ? `승인 ${appr.size}건 · ${when} 실행` : '⏳ 승인 대기 — 승인한 주문만 실행') : `${when} 자동 실행`;
    return `<p><b>${esc(pl.date)} 종가 기준 계획</b> <span class="chip ${pl.done ? 'off' : appr || !approveMode ? 'neu' : 'warnc'}">${stTxt}</span>${pl.missed ? ` <span class="chip down">${esc(pl.missed)} 주문 시간 놓침</span>` : ''}</p>
      ${(pl.orders || []).length ? `<div class="tablewrap"><table class="cytab bottab"><thead><tr><th></th><th>구분</th><th>종목</th><th>수량</th><th>주문</th><th>신호 종가</th><th>사유</th></tr></thead><tbody>${rows}</tbody></table></div>${approveMode && !pl.done ? `<div class="btns"><button type="button" class="btn primary sm" data-act="botApprove" data-date="${esc(pl.date)}">체크한 주문 승인</button></div>` : ''}` : '<p class="muted">주문 없음</p>'}${pl.cut ? `<p class="hint keep">안전 한도 때문에 줄이거나 뺀 매수 ${pl.cut}건 · 가상 계좌와 수량이 달라집니다.</p>` : ''}`;
  }
  function logHtml(b) {
    const log = ((b && b.log) || []).filter((e) => e.st !== 'skip').slice(-30).reverse(); if (!log.length) return '';
    const fills = log.filter((e) => e.px && e.sigPx && e.fillQty > 0), slip = fills.length ? fills.reduce((a, e) => a + (e.side === 'B' ? e.px / e.sigPx - 1 : 1 - e.px / e.sigPx), 0) / fills.length : null;
    return `<details class="perfbox"><summary>주문·체결 기록 (최근 ${log.length}건)${slip != null ? ` · 신호 종가 대비 평균 체결 차이 ${pc(slip)}` : ''}</summary><div class="tablewrap"><table class="cytab bottab"><thead><tr><th>날짜</th><th>종목</th><th>구분</th><th>수량</th><th>상태</th><th>체결가</th><th>신호 종가 대비</th></tr></thead><tbody>${log.map((e) => `<tr><td>${esc(String(e.d).slice(2))}</td><td>${esc(e.name)}</td><td>${e.side === 'B' ? '매수' : '매도'}</td><td>${fmt(e.fillQty || 0)}/${fmt(e.qty)}</td><td><span class="chip ${(ST[e.st] || ST.sent)[0]}" title="${esc(e.note || '')}">${(ST[e.st] || ST.sent)[1]}</span></td><td>${e.px ? fmt(e.px) : '-'}</td><td>${e.px && e.sigPx ? pc(e.px / e.sigPx - 1) : '-'}</td></tr>`).join('')}</tbody></table></div><p class="hint keep">같은 전략의 ‘자동 가상매매’ 계좌와 비교해 체결 차이·미체결이 작아야 5단계(실전 소액)로 갈 근거가 됩니다. 모의투자 체결은 실제보다 잘 되는 편이라 수익률은 참고만 하세요.</p></details>`;
  }
  const guide = () => `<details class="perfbox"><summary>설정 방법</summary><ol class="nsteps">
      <li>KIS Developers에서 <b>모의투자</b> 계좌와 모의투자용 앱키·앱시크릿을 받습니다.</li>
      <li>GitHub Secrets에 <code>KIS_MOCK_APPKEY</code>, <code>KIS_MOCK_APPSECRET</code>, <code>KIS_MOCK_ACCOUNT</code>(<code>12345678-01</code> 꼴). 3단계를 모의 계좌로 설정했다면(<code>KIS_MOCK</code>=1) 그 키를 그대로 씁니다. 2단계 <code>FIREBASE_SA</code>·<code>FB_UID</code>도 필요합니다.</li>
      <li>이 카드에서 전략·한도를 고르고 <b>저장하고 켜기</b>(칸 수·굴릴 돈을 가상 계좌와 같게 두면 살 수량도 같습니다) → 그날 저녁 수집 뒤 계획 → (승인형이면 승인) → 다음 거래일 08:33·08:41·08:49 중 처음 돈 실행이 주문을 넣습니다.</li>
    </ol><p class="hint keep"><b>안전장치</b>: 모의투자 주소·모의 주문 거래 ID만 허용(실전 주문은 코드에 없음) · 08:30~08:58에만 주문(새해 첫 거래일·수능일처럼 10시에 여는 날은 09:30~09:58) · 같은 종목·방향은 하루 한 번(다시 실행돼도 중복 없음) · 장부와 모의 계좌 잔고가 다르면 모두 정지, 손실 한도를 넘으면 매수만 정지하고 매도는 계속(‘재개’ 전까지) · 이 모의 계좌에서는 <b>직접 주문하지 마세요</b>(잔고가 달라져 정지됨). GitHub는 저장소에 60일 동안 변화가 없으면 예약 실행을 멈출 수 있습니다.</p></details>`;
  function inner() {
    const u = user(), c = Object.assign({}, DEF, ctl || {}), b = bot;
    const head = `<div class="row between"><h2>🤖 모의 자동 주문 <small class="muted">4단계 · 모의투자 계좌 · 장전 동시호가 주문</small></h2>${c.on ? '<button type="button" class="btn sm danger" data-act="botStop">⛔ 즉시 정지</button>' : ''}</div>`;
    if (!u && !ctl && !A.botWriteHook) return head + `<p class="muted">Firebase 로그인(설정 › 동기화)을 하면 켤 수 있습니다. 저녁에 다음 거래일 주문 계획을 만들고, 아침 장 시작 전 모의투자 계좌에 주문을 넣습니다.</p>${guide()}`;
    const eq = (b && b.eq) || [], e0 = eq.length ? eq[0][1] : 0, e1 = eq.length ? eq[eq.length - 1][1] : 0;
    const chips = `<div class="chips"><span class="chip ${c.on ? 'neu' : 'off'}">${c.on ? '켜짐' : '꺼짐'}</span><span class="chip off">${c.mode === 'auto' ? '완전 자동' : '승인형'}</span><span class="chip off">${c.slots > 0 ? `${c.slots}칸${c.fund > 0 ? ' · ' + fmt(c.fund) + '원' : ''}` : '전략 금액'}</span>${(c.strats || []).map((s) => `<span class="chip off" title="설정 버전 ${esc(s.ver || '')}">${esc(shortNm(s.name))}</span>`).join('')}${b && b.runAt ? `<span class="chip off">서버 ${b.lastRun === 'exec' ? '실행' : '계획'} ${esc(new Date(b.runAt).toLocaleString('ko-KR'))}</span>` : ''}${e1 ? `<span class="chip off">${c.slots > 0 && c.fund > 0 ? '굴리는 돈' : '모의 계좌'} ${fmt(e1)}원 ${eq.length > 1 ? pc(e1 / e0 - 1) : ''}</span>` : ''}</div>`;
    const halt = b && b.halt && !(c.ack && c.ack > b.halt.at) ? `<p class="hint warn keep">⛔ <b>${b.halt.loss ? '매수 정지' : '자동 정지'}</b>: ${esc(b.halt.reason)}${b.halt.loss ? `. 파는 주문은 계속합니다${c.mode !== 'auto' ? '(승인형이라 매도도 승인해야 나갑니다)' : ''}.` : ''} <button type="button" class="btn sm" data-act="botResume">확인했고 재개</button></p>` : b && b.halt ? '<p class="hint keep">재개를 눌렀습니다. 다음 서버 실행 때 다시 점검합니다.</p>' : '';
    const msg = b && b.msg ? `<p class="hint keep ${b.status === 'error' || b.status === 'warn' ? 'warn' : ''}">${esc(b.msg)}</p>` : '';
    const body = !c.on || editing ? formHtml(c) : `${planHtml(c, b)}<div class="btns"><button type="button" class="btn sm" data-act="botEdit">설정 바꾸기</button><button type="button" class="btn sm" data-act="botReload">다시 읽기</button></div>`;
    return head + chips + halt + msg + body + logHtml(b) + guide();
  }
  A.botHtml = () => `<section class="card" id="botCard">${inner()}</section>`;
  const paint = () => { const el = document.getElementById('botCard'); if (el) el.innerHTML = inner(); };
  for (const v of ['pnl', 'settings']) A.afterRender[v] = ((o) => function () { if (o) o(); if (document.getElementById('botCard') && user()) load().then(paint); })(A.afterRender[v]);
  const numIn = (f, k, d, lo, hi) => { const v = Number(String((f.querySelector(`[name=${k}]`) || {}).value || '').replace(/,/g, '')); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
  const limPaint = () => { const f = document.getElementById('botForm'), el = document.getElementById('botLimBox'); if (!f || !el) return; el.innerHTML = limHtml({ slots: numIn(f, 'slots', 20, 0, 50), fund: numIn(f, 'fund', 0, 0, 1e13), lossDay: numIn(f, 'lossDay', 8, 0, 90), lossTotal: numIn(f, 'lossTotal', 52, 0, 90) }); const b = f.querySelector('[data-act=botMine]'); if (b) { b.disabled = false; b.textContent = '맞추기'; } };
  A.inputHandlers.botLim = limPaint; A.changeHandlers.botLim = limPaint;
  Object.assign(A.handlers, {
    botSave: async () => {
      const f = document.getElementById('botForm'); if (!f) return;
      const S = A.getState(), ids = [...f.querySelectorAll('[name=botSid]:checked')].map((x) => x.value).slice(0, 2); if (!ids.length) return toast('전략을 하나 이상 고르세요', true);
      if (f.querySelectorAll('[name=botSid]:checked').length > 2) toast('전략은 2개까지만 씁니다(앞의 2개)');
      const prev = new Map(((ctl && ctl.strats) || []).map((s) => [s.sid, s]));
      const strats = ids.map((id) => { const sv = (S.strategies || []).find((x) => x.id === id); if (!sv || !sv.cfg) return null; const cfg = JSON.parse(JSON.stringify(sv.cfg)); delete cfg.from; delete cfg.to; const ver = SM.cfgVer(cfg), p = prev.get(id); if (SM.cfgVerKeep) SM.cfgVerKeep(S, cfg); return p && p.ver === ver ? p : { sid: id, name: sv.name, cfg, ver }; }).filter(Boolean);
      const mode = (f.querySelector('[name=mode]:checked') || {}).value === 'auto' ? 'auto' : 'approve';
      if (mode === 'auto' && !(ctl && ctl.mode === 'auto') && !confirm('완전 자동: 승인 없이 계획된 주문이 매일 아침 모의투자 계좌에 들어갑니다. 켤까요?')) return;
      const ok = await writeCtl({ on: true, mode, strats, slots: Math.round(numIn(f, 'slots', 20, 0, 50)), fund: numIn(f, 'fund', 10000000, 0, 1e13), per: numIn(f, 'per', 2000000, 0, 1e12), maxOrders: Math.round(numIn(f, 'maxOrders', 20, 0, 30)), maxDayAmt: numIn(f, 'maxDayAmt', 10000000, 0, 1e13), buyCap: numIn(f, 'buyCap', 3, 0, 29), lossDay: numIn(f, 'lossDay', 8, 0.1, 30), lossTotal: numIn(f, 'lossTotal', 52, 0.1, 90) }, '모의 자동 주문 설정을 저장했습니다(켜짐)');
      if (ok) { editing = false; A.save(); paint(); }
    },
    botMine: () => { const f = document.getElementById('botForm'), m = mine(); if (!f || !m) return; const sl = f.querySelector('[name=slots]'); if (![...sl.options].some((o) => +o.value === m.slots)) sl.add(new Option(m.slots + '칸', m.slots));
      for (const k of Object.keys(m)) f.querySelector(`[name=${k}]`).value = k === 'fund' || k === 'maxDayAmt' ? fmt(m[k]) : m[k]; limPaint(); const b = f.querySelector('[data-act=botMine]'); b.textContent = '맞춰짐'; b.disabled = true; },
    botEdit: () => { editing = true; paint(); },
    botEditCancel: () => { editing = false; paint(); },
    botReload: async () => { await load(true); paint(); },
    botStop: async () => { if (!confirm('모의 자동 주문을 끌까요? (이미 들어간 주문은 증권사 앱에서 직접 취소)')) return; await writeCtl({ on: false }, '자동 주문을 껐습니다'); },
    botResume: async () => { if (!confirm('정지 사유를 확인하고 해결했나요? 재개하면 다음 서버 실행 때 다시 점검하고, 손실 한도는 그날 금액부터 새로 셉니다.')) return; await writeCtl({ ack: Date.now() }, '재개를 기록했습니다'); },
    botApprove: async (el) => { const keys = [...document.querySelectorAll('#botCard .botok:checked')].map((x) => x.value); await writeCtl({ approve: { date: el.dataset.date, keys, at: Date.now() } }, `${keys.length}건 승인했습니다`); },
  });
})();
