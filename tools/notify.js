#!/usr/bin/env node
/* tools/notify.js - 2단계: 수집이 끝난 뒤 "내" 보유·전략으로 신호를 계산해 텔레그램으로 알리고, 결과를 Firestore(users/{uid}/app/server)에 남깁니다.
   앱은 이 문서를 읽기만 합니다(내 원래 자료 users/{uid}/app/stock 은 읽기만 하고 고치지 않음).
   환경 변수(모두 GitHub Secrets): FIREBASE_SA(서비스 계정 JSON), FB_UID(내 계정 uid), TG_TOKEN(텔레그램 봇 토큰), TG_CHAT(받을 채팅 id)
   선택: FORCE_NOTIFY(같은 날 다시 보내기), NOTIFY_MODE=fail(수집 실패 알림만), NOTIFY_DRY=상태파일.json(네트워크 없이 시험: 메시지를 화면에 출력)
   ※ 공개 저장소의 Actions 기록은 누구나 볼 수 있으므로, 종목·전략·금액은 절대 console 에 쓰지 않습니다. */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const SM = require('../core.js'); require('../backtest.js'); require('../paper-auto.js');
const { withFlow } = require('./signals.js');
const APP_URL = 'https://1000dayago.github.io/stock-manager/';

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const won = (v) => (Number.isFinite(+v) ? Math.round(+v).toLocaleString('en-US') : '-');
const pct = (v) => (Number.isFinite(+v) ? (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%' : '-');

// 알림 본문(텔레그램 HTML). plan: SM.myPlan 결과, paper: [{name, sum}] (sum = SM.paSummary)
function messageOf(plan, paper, opt) {
  opt = opt || {}; const L = [`📊 <b>${esc(plan.date)} 종가 기준 내 신호</b>`];
  L.push('', `🔻 <b>매도</b> ${plan.sells.length ? plan.sells.length + '건' : '없음'}`);
  for (const s of plan.sells.slice(0, 15)) L.push(`• ${esc(s.name)} ${won(s.qty)}주 — ${esc(s.sname)}: ${esc(s.why)}${s.avg ? ` (평단 대비 ${pct(s.close / s.avg - 1)})` : ''}`);
  const top = opt.top || 8;
  L.push('', `🔺 <b>매수 후보</b> ${plan.buys.length ? plan.buys.length + '종목' + (plan.buys.length > top ? `(상위 ${top})` : '') : '없음'}${plan.scope ? ` <i>· ${{ mine: '내 전략', core: '핵심 전략', all: '전체 전략' }[plan.scope]} ${plan.stratN}개 기준</i>` : ''}`);
  const RK = (opt.check && opt.check.risk) || {}; for (const b of plan.buys.slice(0, top)) L.push(`• ${RK[b.code] ? '⚠️' : ''}${esc(b.name)}${RK[b.code] ? '(시장경보)' : ''} ${won(b.close)}원 — 전략 ${b.n}개: ${esc(b.strats.slice(0, 3).join(', '))}${b.strats.length > 3 ? ' 외' : ''}`);
  if (paper && paper.length) {
    L.push('', '🧪 <b>자동 가상매매</b>');
    for (const p of paper) L.push(`• ${esc(p.name)}${p.wide ? ' (넓은 종목)' : ''}: ${pct(p.sum.ret)} · 보유 ${p.sum.pos.length} · 내일 주문 ${p.sum.pend.length}`);
  }
  if (plan.stale && plan.stale.length) L.push('', `⚠️ 보유 종목 ${plan.stale.length}개는 이날 시세가 없어 계산하지 못했습니다.`);
  const ck = opt.check, H = ck && ck.hold ? Object.values(ck.hold) : [];
  if (ck && ck.date) { if (ck.date < plan.date) L.push('', '⚠️ 자료 검산이 이날 것까지 되지 않았습니다.'); else if (H.length) L.push('', `🔎 자료 검산: ${H.length}종목은 자료 이상·거래정지·관리종목이라 매수 신호에서 뺐습니다(${esc(H.slice(0, 5).map((x) => x.n).join(', '))}${H.length > 5 ? ' 외' : ''}).`); else L.push('', `🔎 자료 검산: ${ck.n}종목 이상 없음`); }
  const hol = SM.holidayNote(plan.date); if (hol) L.push('', '🗓 ' + esc(hol));
  L.push('', '체결은 다음 거래일 시가 기준입니다. 주문은 직접 확인 후 넣으세요.', `<a href="${APP_URL}">앱 열기</a>`);
  let t = L.join('\n'); if (t.length > 4000) t = t.slice(0, 3990) + '\n…';
  return t;
}

// 서비스 계정으로 Google OAuth 토큰(JWT RS256) — 외부 패키지 없이
function jwtOf(sa, now) {
  const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
  const iat = Math.floor((now || Date.now()) / 1000), head = b64({ alg: 'RS256', typ: 'JWT' }), body = b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 });
  const sig = crypto.createSign('RSA-SHA256').update(head + '.' + body).sign(sa.private_key).toString('base64url');
  return head + '.' + body + '.' + sig;
}
async function tokenOf(sa) {
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + jwtOf(sa) });
  if (!r.ok) throw new Error('인증 실패(' + r.status + ')'); return (await r.json()).access_token;
}
const docUrl = (sa, uid, name) => `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/databases/(default)/documents/users/${encodeURIComponent(uid)}/app/${name}`;
async function readDoc(sa, tok, uid, name) {
  const r = await fetch(docUrl(sa, uid, name), { headers: { authorization: 'Bearer ' + tok } });
  if (r.status === 404) return null; if (!r.ok) throw new Error('읽기 실패(' + name + ' ' + r.status + ')');
  const j = await r.json(), s = j.fields && j.fields.json && j.fields.json.stringValue; return s ? JSON.parse(s) : null;
}
async function writeDoc(sa, tok, uid, name, obj) {
  const body = { fields: { json: { stringValue: JSON.stringify(obj) }, updatedAt: { integerValue: String(Date.now()) } } };
  const r = await fetch(docUrl(sa, uid, name), { method: 'PATCH', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('쓰기 실패(' + r.status + ')');
}
async function sendTg(token, chat, text) {
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }) });
  if (!r.ok) throw new Error('텔레그램 전송 실패(' + r.status + ')');
}

// 저장소 자료 → univ(Map code → 자료), names
function loadUniverse(root) {
  for (const sym of ['KOSPI', 'KOSDAQ']) {
    const f = path.join(root, 'data/index', sym + '.csv'); if (!fs.existsSync(f)) continue;
    const t = SM.splitTable(fs.readFileSync(f, 'utf8')); if (t.error) continue; const r = SM.buildDataset(t, SM.analyzeTable(t).cols, { unit: 'shares', useAdj: false }); if (!r.error) SM.market[sym] = { d: r.data.d, c: r.data.c };
  }
  const wl = JSON.parse(fs.readFileSync(path.join(root, 'data/watchlist.json'), 'utf8')).stocks || [], univ = new Map(), names = new Map(); require('./earn.js').loadInto(SM, path.join(root, 'data')); SM.check = require('./verify.js').loadInto(SM, path.join(root, 'data')); // 검산 결과: 걸린 종목은 새 매수 신호·가상 매수에서 빠짐
  for (const w of wl) {
    const f = path.join(root, 'data/prices', w.code + '.csv'); if (!fs.existsSync(f)) continue;
    try { const t = SM.splitTable(withFlow(fs.readFileSync(f, 'utf8'), path.join(root, 'data/flow', w.code + '.csv'))); if (t.error) continue; const r = SM.buildDataset(t, SM.analyzeTable(t).cols, { unit: 'shares', useAdj: false }); if (r.error || r.data.c.length < 2) continue; univ.set(w.code, SM.withEarn(r.data, w.code)); names.set(w.code, w.name); } catch (e) { /* 건너뜀 */ }
  }
  return { univ, names };
}

// 넓은 종목(data/uni) + 자동 수집 종목 → 넓은 종목 가상 계좌용. 분할 보정은 paStep이 함
function loadWide(root, base) {
  const univ = new Map(base.univ), names = new Map(base.names), dir = path.join(root, 'data/uni'); let st = {};
  try { st = JSON.parse(fs.readFileSync(path.join(dir, 'status.json'), 'utf8')).stocks || {}; } catch (e) { return { univ: new Map(), names }; }
  for (const code of Object.keys(st).sort()) {
    if (univ.has(code)) continue; const f = path.join(dir, 'prices', code + '.csv'); if (!fs.existsSync(f)) continue;
    try { const t = SM.splitTable(withFlow(fs.readFileSync(f, 'utf8'), path.join(dir, 'flow', code + '.csv'))); if (t.error) continue; const r = SM.buildDataset(t, SM.analyzeTable(t).cols, { unit: 'shares', useAdj: false }); if (r.error || r.data.c.length <= 60) continue; univ.set(code, SM.withEarn(r.data, code)); names.set(code, st[code].name || code); } catch (e) { /* 건너뜀 */ }
  }
  return { univ, names };
}
// 마지막 ‘전체’ 수집 시각(data/status.json). 종목별 수집은 fullAt을 바꾸지 않음
function collectedAt(root) { try { const s = JSON.parse(fs.readFileSync(path.join(root, 'data/status.json'), 'utf8')); return s.fullAt || s.updatedAt || ''; } catch (e) { return ''; } }
const WIDE_MIN = 150; // 이보다 적게 읽히면 자료가 덜 된 것 — 처리하지 않고 다음 실행으로 미룸(처리한 날은 고치지 않으므로)

// 한 번 실행: state(내 자료) + 이전 server 문서 → 새 server 문서와 보낼 메시지
function runOnce(state, prev, univ, names, opt) {
  opt = opt || {}; state = SM.normalizeState(state || {}); prev = prev || {};
  const plan = SM.myPlan(state, univ, { names, top: 30, date: SM.paSettled(univ, opt.at) });
  // 가상 계좌: 앱 쪽과 서버 쪽 중 더 멀리 진행된 것을 이어서 처리(같은 계좌 id)
  // 별도 저장(app/pa_<id>) 계좌는 그 문서를 이어서 처리하고 바뀐 것만 paOut으로 돌려줌(server 문서에는 넣지 않음 → 1MB 한도 안전)
  // 예전 방식(본 자료 안 paperAuto) 계좌는 아직 옮겨지지 않았을 때만 예전처럼 server 문서의 paper에 남김
  const prevPaper = prev.paper || {}, paper = {}, sums = [], paOut = [], fresh = SM.paNormalize({ accts: opt.paper || [] }).accts, freshIds = new Set(fresh.map((a) => a.id)), gone = opt.paperIds || new Set();
  for (const a0 of fresh) {
    const a = JSON.parse(JSON.stringify(a0)), before = a.last || '', rule0 = a.rule, moved = () => (a.last || '') !== before || a.rule !== rule0;
    if (a.wide) { /* 넓은 종목 계좌: 서버만 처리. 끝나면 ‘같은 기간 백테스트’도 같이 계산(앱에는 자료가 없음) */
      const W = opt.wide && opt.wide(); if (W && W.univ.size >= (opt.wideMin || WIDE_MIN)) {
        try { const end = SM.paSettled(W.univ, opt.at); if (end) SM.paStep(a, W.univ, state.settings, { names: W.names, end }); } catch (e) { continue; }
        if (moved()) { try { const items = []; for (const [code, d] of W.univ) items.push(...SM.paBtItems(a, code, d, W.names.get(code), state.settings)); const ret = SM.paBtSum(a, items, state.settings); if (ret != null) a.bt = { ret, last: a.last, at: Date.now() }; } catch (e) { /* 비교만 건너뜀 */ } a.un = W.univ.size; }
      }
    } else if (plan.date) try { SM.paStep(a, univ, state.settings, { names, end: plan.date }); } catch (e) { continue; }
    if (moved()) { a.upd = Date.now(); paOut.push(a); }
    sums.push({ name: a.name, wide: !!a.wide, sum: SM.paSummary(a, univ) });
  }
  for (const a0 of (state.paperAuto && state.paperAuto.accts) || []) {
    if (freshIds.has(a0.id) || gone.has(a0.id)) continue;
    const p = prevPaper[a0.id], a = JSON.parse(JSON.stringify(p && p.ver === a0.ver && (p.last || '') > (a0.last || '') ? p : a0));
    try { SM.paStep(a, univ, state.settings, { names, end: plan.date }); } catch (e) { continue; }
    paper[a.id] = a; sums.push({ name: a.name, sum: SM.paSummary(a, univ) });
  }
  const sentBefore = prev.sent && prev.sent.date >= plan.date && prev.sent.ok; /* 이미 더 나중 날짜를 알렸으면 지난 날짜를 다시 보내지 않음 */
  const doSend = !!plan.date && (!sentBefore || !!opt.force);
  const text = messageOf(plan, sums, { check: SM.check });
  const doc = { v: 1, runAt: new Date().toISOString(), date: plan.date, sells: plan.sells, buys: plan.buys, stale: plan.stale, paper, sent: prev.sent || null, status: 'ok', msg: '' };
  return { plan, doc, text, doSend, paOut };
}

// 멈춤 감시용: 오늘 처리됐어야 할 가상 계좌 가운데 밀린 것이 있는지(있다/없다만 기록 — 개수·이름은 공개 기록에 남기지 않음)
function paperState(accts, date) { return date && accts.some((a) => a && a.start && a.start <= date && (a.last || '') < date) ? 'late' : 'ok'; }

async function main() {
  const root = process.env.SIGNALS_ROOT || path.join(__dirname, '..');
  const dry = process.env.NOTIFY_DRY, mode = process.env.NOTIFY_MODE || '';
  const tg = { token: process.env.TG_TOKEN || '', chat: process.env.TG_CHAT || '' };
  if (mode === 'fail') { // 수집 실패 알림(내 자료는 읽지 않음)
    if (!tg.token || !tg.chat) { console.log('텔레그램 설정 없음 — 건너뜀'); return; }
    await sendTg(tg.token, tg.chat, `⚠️ <b>오늘 자료 수집이 실패했습니다.</b>\n신호 알림이 오지 않을 수 있습니다. GitHub Actions에서 다시 실행하거나 앱에서 확인하세요.\n<a href="${APP_URL}">앱 열기</a>`);
    console.log('수집 실패 알림 보냄'); return;
  }
  if (dry) { // 시험: 네트워크 없이 파일의 상태로 계산하고 메시지를 출력
    const { univ, names } = loadUniverse(root), st = JSON.parse(fs.readFileSync(dry, 'utf8'));
    const r = runOnce(st, null, univ, names, { force: true }); console.log(r.text); return;
  }
  let sa = null; try { sa = process.env.FIREBASE_SA ? JSON.parse(process.env.FIREBASE_SA) : null; } catch (e) { sa = null; }
  const uid = process.env.FB_UID || '';
  if (!sa || !sa.private_key || !sa.client_email || !sa.project_id || !uid) { console.log('신호 알림 설정 없음(FIREBASE_SA·FB_UID) — 건너뜀'); return; }
  const tok = await tokenOf(sa);
  let prev = null;
  try {
    const st = await readDoc(sa, tok, uid, 'stock'); if (!st) throw new Error('내 자료 문서가 없습니다');
    prev = await readDoc(sa, tok, uid, 'server').catch(() => null);
    const { univ, names } = loadUniverse(root);
    const pix = await readDoc(sa, tok, uid, 'paper').catch(() => null), pas = [], skipIds = new Set(Object.keys((pix && pix.del) || {}));
    if (pix) { for (const id of pix.ids || []) skipIds.add(id); for (const id of pix.ids || []) { if ((pix.del || {})[id]) continue; const a = await readDoc(sa, tok, uid, 'pa_' + id).catch(() => null); if (a && a.id === id) pas.push(a); } }
    let W = null; const wide = () => W || (W = loadWide(root, { univ, names }));
    const r = runOnce(st, prev, univ, names, { force: !!process.env.FORCE_NOTIFY, paper: pas, paperIds: skipIds, wide, at: collectedAt(root) });
    if (r.paOut.length) { /* 가상 계좌 문서에 저장한 뒤 목록 문서의 진행 표시(meta)도 갱신 — 앱은 meta를 보고 바뀐 계좌만 읽음 */
      for (const a of r.paOut) await writeDoc(sa, tok, uid, 'pa_' + a.id, a);
      const ix = (await readDoc(sa, tok, uid, 'paper').catch(() => null)) || pix; if (ix) { ix.meta = ix.meta || {}; for (const a of r.paOut) if ((ix.ids || []).includes(a.id)) ix.meta[a.id] = [a.last || '', a.upd || 0]; ix.at = Date.now(); await writeDoc(sa, tok, uid, 'paper', ix); }
    }
    if (process.env.GITHUB_OUTPUT) { const done = new Map(r.paOut.map((a) => [a.id, a])); fs.appendFileSync(process.env.GITHUB_OUTPUT, `paper=${paperState(pas.map((a) => done.get(a.id) || a), r.plan.date)}\n`); }
    let sent = r.doc.sent;
    if (r.doSend && tg.token && tg.chat) {
      try { await sendTg(tg.token, tg.chat, r.text); sent = { date: r.plan.date, ok: true, at: Date.now() }; } catch (e) { process.exitCode = 1; sent = { date: r.plan.date, ok: false, at: Date.now(), err: e.message }; r.doc.status = 'warn'; r.doc.msg = e.message; }
    } else if (!tg.token || !tg.chat) { r.doc.status = 'warn'; r.doc.msg = '텔레그램 설정 없음(계산만 저장)'; }
    r.doc.sent = sent;
    await writeDoc(sa, tok, uid, 'server', r.doc);
    console.log(`기준일 ${r.plan.date} · 계산 완료 · 알림 ${r.doSend ? (sent && sent.ok ? '보냄' : '실패') : '이미 보낸 날짜라 건너뜀'}`); // 개수·종목은 쓰지 않음(공개 기록)
  } catch (e) {
    console.log('신호 계산 실패: ' + e.message);
    try { await writeDoc(sa, tok, uid, 'server', Object.assign({}, prev || {}, { runAt: new Date().toISOString(), status: 'error', msg: e.message })); } catch (e2) { /* 무시 */ }
    if (tg.token && tg.chat) await sendTg(tg.token, tg.chat, '⚠️ 오늘 내 신호 계산이 실패했습니다. 앱의 “오늘 할 일”에서 직접 확인하세요.').catch(() => {});
    process.exitCode = 1;
  }
}
module.exports = { paperState, messageOf, jwtOf, runOnce, loadUniverse, loadWide, collectedAt, tokenOf, readDoc, writeDoc, sendTg, esc, won };
if (require.main === module) main().catch((e) => { console.log('오류: ' + e.message); process.exitCode = 1; });
