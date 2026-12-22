/* ui-broker.js - 3단계: 증권 계좌 대사 화면. 서버(tools/broker.js)가 남긴 users/{uid}/app/broker 를 읽기만 하고,
   비교(SM.brokerRecon)는 이 기기의 지금 기록으로 계산 → 기록하면 바로 반영됨 */
(function () {
  'use strict';
  const SM = window.SM, A = SM.app;
  const { esc, toast } = A;
  const fmt = (v) => (v == null || !isFinite(v) ? '-' : Math.round(Number(v)).toLocaleString('en-US'));
  const q4 = (v) => (v == null ? '-' : String(Math.round(v * 10000) / 10000).replace(/\B(?=(\d{3})+(?!\d))/g, ','));
  let doc = null, at = 0, busy = false;
  const ago = (iso) => { const t = Date.parse(iso || ''); if (!t) return '-'; const m = Math.round((Date.now() - t) / 60000); return m < 60 ? m + '분 전' : m < 1440 ? Math.round(m / 60) + '시간 전' : Math.round(m / 1440) + '일 전'; };
  async function load(force) {
    if (busy || (!force && at && Date.now() - at < 60000)) return doc;
    busy = true; try { const r = SM.sync && SM.sync.readBroker ? await SM.sync.readBroker().catch(() => null) : null; at = Date.now(); if (r) { doc = r; A.bkMark(); } } finally { busy = false; }
    return doc;
  }
  /* 연결된 적이 있는지(기기에 기억): 있으면 손익에 ‘증권사’ 탭, 없으면 설정 › 도구에 안내 */
  const BK = 'stockmgr.bkOn'; let on = null;
  A.bkSeen = () => { if (on == null) { try { on = localStorage.getItem(BK) === '1'; } catch (e) { on = false; } } return on; };
  A.bkMark = () => { if (A.bkSeen()) return; on = true; try { localStorage.setItem(BK, '1'); } catch (e) { /* 기억은 선택 */ } if (A.ui.view === 'pnl') A.render(); };
  A.bkOnLogin = () => { if (!A.bkSeen()) load().then(() => (A.bkSeen() || !A.botLoad ? null : A.botLoad())).catch(() => {}); }; // 새 기기에서도 이미 연결했으면 탭이 나오게
  A.bkSetDoc = (d) => { doc = d; if (d) A.bkMark(); at = Date.now(); paint(); }; // 시험·외부 주입용
  A.bkRecon = () => (doc ? SM.brokerRecon(A.getState(), doc, { since: doc.from || '' }) : null);
  const KIND = { qty: ['down', '수량 다름'], onlyApp: ['warnc', '앱에만 있음'], onlyBk: ['warnc', '증권사에만 있음'], avg: ['off', '평단 1%↑ 차이'], ok: ['neu', '일치'] };
  const guide = () => `<details class="perfbox"><summary>설정 방법 (처음 한 번)</summary><ol class="nsteps">
      <li>한국투자증권 계좌로 <b>KIS Developers</b>(apiportal.koreainvestment.com)에서 Open API를 신청하고 <b>앱키·앱시크릿</b>을 받습니다. 처음에는 <b>모의투자</b> 계좌로 시험하는 것을 권합니다(모의는 모의 전용 앱키가 따로 나옵니다).</li>
      <li>GitHub 저장소 → <b>Settings › Secrets and variables › Actions</b>에 만듭니다: <code>KIS_APPKEY</code>, <code>KIS_APPSECRET</code>, <code>KIS_ACCOUNT</code>(계좌번호 <code>12345678-01</code> 꼴), 모의투자면 <code>KIS_MOCK</code>=<code>1</code>. 2단계의 <code>FIREBASE_SA</code>·<code>FB_UID</code>도 필요합니다(텔레그램 차이 알림은 <code>TG_TOKEN</code>·<code>TG_CHAT</code>이 있으면).</li>
      <li>시험: <b>Actions › 매수 신호 알림 › Run workflow</b> → 끝나면 여기서 <b>다시 읽기</b>.</li>
    </ol><p class="hint keep"><b>주의</b>: KIS 앱키에는 ‘조회 전용’ 권한이 따로 없어 <b>같은 키로 주문도 가능</b>합니다. 그래서 키는 GitHub Secrets에만 두고(채팅·메모·코드 금지), 이 앱의 서버 코드는 허용된 조회 2가지(잔고·체결)만 보냅니다. 키가 새었다고 생각되면 KIS Developers에서 바로 재발급(기존 키 폐기)하세요. 저장소가 공개라 Actions 기록에는 잔고·종목·계좌번호를 쓰지 않습니다.</p></details>`;
  function inner() {
    const sy = SM.sync && SM.sync.S, user = sy && sy.user;
    const head = `<div class="row between"><h2>🏦 계좌 대사 <small class="muted">3단계 · 증권사 조회 전용 · 앱 기록 ↔ 실제 계좌</small></h2><button type="button" class="btn sm" data-act="bkReload" ${user || doc ? '' : 'disabled'}>다시 읽기</button></div>`;
    if (!doc) return head + `<p class="muted">${user ? '아직 증권 계좌 조회 기록이 없습니다.' : 'Firebase 로그인(설정 › 동기화) 후, 서버가 매일 저녁 증권 계좌를 조회해 여기서 앱 기록과 비교합니다.'} 수량이 다르거나 기록하지 않은 체결이 있으면 알려 주고, 한 번에 기록할 수 있습니다.</p>${guide()}`;
    const rc = A.bkRecon(), c = doc.cash || {};
    const chips = `<div class="chips"><span class="chip ${rc.ok ? 'neu' : 'down'}">${rc.ok ? '✓ 앱 기록과 일치' : `차이 ${rc.n}건`}</span><span class="chip off">${doc.mock ? '모의투자' : '실전 계좌'}</span><span class="chip off">조회 ${esc(ago(doc.runAt))} · 기준 ${esc(doc.asOf || '-')}</span>${c.d2 ? `<span class="chip off">주문 가능(D+2 예수금) ${fmt(c.d2)}원</span>` : ''}${c.tot ? `<span class="chip off">총 평가 ${fmt(c.tot)}원</span>` : ''}</div>${doc.status === 'error' ? `<p class="hint warn keep">마지막 조회 실패: ${esc(doc.msg || '')} (아래는 그 전에 성공한 기록)</p>` : ''}`;
    const bad = rc.rows.filter((r) => r.kind !== 'ok'), okN = rc.rows.length - bad.length;
    const rowHtml = (r) => `<tr><td>${esc(r.name)}<br><small class="muted">${esc(r.code)}</small></td><td><span class="chip ${KIND[r.kind][0]}">${KIND[r.kind][1]}</span></td><td>${r.app ? q4(r.app.qty) : '-'}</td><td>${r.bk ? q4(r.bk.qty) : '-'}</td><td>${r.app ? fmt(r.app.avg) : '-'}</td><td>${r.bk ? fmt(r.bk.avg) : '-'}</td><td>${r.kind === 'onlyApp' ? `<button type="button" class="btn sm" data-act="bkOtherAcct" data-code="${esc(r.code)}" title="다른 증권사·계좌에 있는 종목이면 대사에서 뺍니다">다른 계좌 종목</button>` : ''}</td></tr>`;
    const table = rc.rows.length ? `<div class="tablewrap"><table class="cytab bktab"><thead><tr><th>종목</th><th>상태</th><th>앱 수량</th><th>증권사</th><th>앱 평단</th><th>증권사 평단</th><th></th></tr></thead><tbody>${bad.map(rowHtml).join('')}</tbody></table></div>${okN ? `<details class="perfbox"><summary>일치하는 종목 ${okN}개</summary><div class="tablewrap"><table class="cytab bktab"><tbody>${rc.rows.filter((r) => r.kind === 'ok').map(rowHtml).join('')}</tbody></table></div></details>` : ''}` : '<p class="muted">보유 종목이 없습니다.</p>';
    const props = rc.props.length ? `<p><b>기록 안 된 체결</b> <small class="muted">(최근 2주 증권사 체결 중 앱에 같은 날 같은 수량이 없는 것)</small></p><div class="bkprops">${rc.props.map((p) => `<div class="bkprop"><span class="chip ${p.side === 'B' ? 'up' : 'down'}">${p.side === 'B' ? '매수' : '매도'}</span> <b>${esc(p.name)}</b> ${esc(p.d)} · ${q4(p.qty)}주 @${fmt(p.px)} <span class="grow"></span><button type="button" class="btn sm primary" data-act="bkRecord" data-key="${esc(p.key)}">기록</button><button type="button" class="btn sm" data-act="bkIgnore" data-key="${esc(p.key)}">무시</button></div>`).join('')}</div>` : '';
    const ign = (A.getState().brokerIgn || []).length;
    return head + chips + props + table + `<p class="hint keep">평단은 증권사 ‘매입평균가’(수수료 제외)와 앱 순번 매수가 평균을 비교합니다. ‘일치’가 이어져야 4단계 자동 주문을 맡길 수 있습니다(차이가 있으면 자동 주문을 멈추는 기준으로 씀).${ign ? ` 제외·무시한 항목 ${ign}개 <button type="button" class="btn sm ghost" data-act="bkIgnReset">되돌리기</button>` : ''}</p>` + guide();
  }
  A.bkHtml = () => `<section class="card" id="bkCard">${inner()}</section>`;
  const paint = () => { const el = document.getElementById('bkCard'); if (el) el.innerHTML = inner(); };
  for (const v of ['pnl', 'settings']) A.afterRender[v] = ((o) => function () { if (o) o(); if (document.getElementById('bkCard') && SM.sync && SM.sync.S && SM.sync.S.user) load().then(paint); })(A.afterRender[v]);
  const ignAdd = (k) => { const S = A.getState(); S.brokerIgn = (S.brokerIgn || []).filter((x) => x !== k).concat([k]).slice(-1000); A.save(); paint(); };
  Object.assign(A.handlers, {
    bkReload: async () => { await load(true); paint(); toast(doc ? '증권 계좌 조회 기록을 읽었습니다' : '조회 기록이 아직 없습니다'); },
    bkIgnore: (el) => ignAdd(el.dataset.key),
    bkOtherAcct: (el) => { if (confirm('이 종목을 계좌 대사에서 뺄까요? (다른 증권사·계좌에서 산 종목일 때)')) ignAdd('acct|' + el.dataset.code); },
    bkIgnReset: () => { if (!confirm('제외·무시한 항목을 모두 되돌릴까요?')) return; A.getState().brokerIgn = []; A.save(); paint(); },
    bkRecord: (el) => {
      const rc = A.bkRecon(), p = rc && rc.props.find((x) => x.key === el.dataset.key); if (!p) return;
      const S = A.getState(), hint = `증권사 체결 기록에서 가져왔습니다(${p.d} ${p.side === 'B' ? '매수' : '매도'} ${q4(p.qty)}주 · 체결 평균가). 수수료는 비우면 설정 요율로 계산합니다.`;
      let st = S.stocks.find((x) => x.id === p.stockId) || S.stocks.find((x) => String(x.code || '').trim() === p.code && !x.temp);
      if (p.side === 'S') { if (!st) return toast('앱에 이 종목이 없어 매도를 기록할 수 없습니다', true); return A.openSell(st, { prefill: { date: p.d, price: p.px, qty: p.qty }, hint }); }
      if (!st) { st = SM.newStock({ name: p.name, code: p.code, market: 'KR', watch: true }); S.stocks.push(st); A.save(); } // 관심으로 만들어 두고, 매수를 저장하면 보유로 옮겨짐
      A.lotForm(st, null, { prefill: { date: p.d, price: p.px, qty: p.qty }, hint });
    },
  });
})();
