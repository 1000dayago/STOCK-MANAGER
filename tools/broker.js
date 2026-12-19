#!/usr/bin/env node
/* tools/broker.js - 3단계: 증권사(한국투자증권 KIS Open API) 계좌를 "조회만" 해서 Firestore(users/{uid}/app/broker)에 저장하고,
   앱 기록과 다르면 텔레그램으로 알립니다. 주문 기능은 이 파일에 없습니다(허용된 조회 호출 목록 밖은 보내지 않음).
   환경 변수(GitHub Secrets): KIS_APPKEY, KIS_APPSECRET, KIS_ACCOUNT(계좌번호 8자리-2자리), KIS_MOCK(모의투자면 1)
   + 2단계와 같은 FIREBASE_SA, FB_UID, (선택) TG_TOKEN, TG_CHAT
   ※ 공개 저장소의 Actions 기록은 누구나 볼 수 있으므로 잔고·종목·계좌번호는 절대 console 에 쓰지 않습니다. */
'use strict';
const path = require('path');
const SM = require('../core.js'); require('../backtest.js'); require('../paper-auto.js');
const N = require('./notify.js');

const BASE = { real: 'https://openapi.koreainvestment.com:9443', mock: 'https://openapivts.koreainvestment.com:29443' };
// 허용된 조회 호출만(경로 → 거래 ID). 주문·정정·취소 경로는 일부러 없음
const ALLOW = {
  '/uapi/domestic-stock/v1/trading/inquire-balance': ['TTTC8434R', 'VTTC8434R'], // 주식잔고조회
  '/uapi/domestic-stock/v1/trading/inquire-daily-ccld': ['TTTC8001R', 'VTTC8001R'], // 주식일별주문체결조회(3개월 이내)
};
const ymd = (s) => (/^\d{8}$/.test(String(s || '')) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : '');
const n0 = (v) => { const x = Number(String(v == null ? '' : v).replace(/,/g, '')); return Number.isFinite(x) ? x : 0; };
const kstDate = (t) => new Date((t || Date.now()) + 9 * 3600000).toISOString().slice(0, 10);

function acctOf(s) { const d = String(s || '').replace(/\D/g, ''); if (d.length !== 10) throw new Error('계좌번호 형식(8자리-2자리)이 아닙니다'); return { cano: d.slice(0, 8), prdt: d.slice(8) }; }

// KIS 조회 전용 클라이언트. fetchFn 을 바꿔 끼워 시험할 수 있음
function kisClient(o, fetchFn) {
  const f = fetchFn || fetch, base = o.mock ? BASE.mock : BASE.real, ac = acctOf(o.account); let tok = '';
  async function token() {
    const r = await f(base + '/oauth2/tokenP', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ grant_type: 'client_credentials', appkey: o.appkey, appsecret: o.appsecret }) });
    const j = await r.json().catch(() => ({})); if (!r.ok || !j.access_token) throw new Error('증권사 인증 실패(' + r.status + ')'); tok = j.access_token; return tok;
  }
  async function get(p, tr, params) {
    if (!(ALLOW[p] || []).includes(tr)) throw new Error('허용되지 않은 호출입니다(조회 전용)');
    if (!tok) await token();
    const pages = []; let fk = '', nk = '', cont = '';
    for (let k = 0; k < 10; k++) {
      const q = new URLSearchParams(Object.assign({}, params, { CTX_AREA_FK100: fk, CTX_AREA_NK100: nk }));
      const r = await f(base + p + '?' + q.toString(), { headers: { 'content-type': 'application/json; charset=utf-8', authorization: 'Bearer ' + tok, appkey: o.appkey, appsecret: o.appsecret, tr_id: tr, custtype: 'P', tr_cont: cont } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || String(j.rt_cd) !== '0') throw new Error('증권사 조회 실패(' + r.status + (j.msg_cd ? ' ' + j.msg_cd : '') + ')' + (j.msg1 ? ': ' + String(j.msg1).trim().slice(0, 80) : ''));
      pages.push(j); const more = String((r.headers && r.headers.get && r.headers.get('tr_cont')) || '');
      if (!(more === 'F' || more === 'M')) break; fk = j.ctx_area_fk100 || ''; nk = j.ctx_area_nk100 || ''; cont = 'N';
      await new Promise((res) => setTimeout(res, o.mock ? 600 : 120)); // 초당 호출 한도
    }
    return pages;
  }
  async function balance() {
    const pages = await get('/uapi/domestic-stock/v1/trading/inquire-balance', o.mock ? 'VTTC8434R' : 'TTTC8434R', { CANO: ac.cano, ACNT_PRDT_CD: ac.prdt, AFHR_FLPR_YN: 'N', OFL_YN: '', INQR_DVSN: '02', UNPR_DVSN: '01', FUND_STTL_ICLD_YN: 'N', FNCG_AMT_AUTO_RDPT_YN: 'N', PRCS_DVSN: '00' });
    return parseBalance(pages);
  }
  async function fills(from, to) {
    const pages = await get('/uapi/domestic-stock/v1/trading/inquire-daily-ccld', o.mock ? 'VTTC8001R' : 'TTTC8001R', { CANO: ac.cano, ACNT_PRDT_CD: ac.prdt, INQR_STRT_DT: from.replace(/-/g, ''), INQR_END_DT: to.replace(/-/g, ''), SLL_BUY_DVSN_CD: '00', INQR_DVSN: '00', PDNO: '', CCLD_DVSN: '01', ORD_GNO_BRNO: '', ODNO: '', INQR_DVSN_3: '00', INQR_DVSN_1: '' });
    return parseFills(pages);
  }
  // 그날 낸 주문 전체(미체결·취소 포함) — 4단계 중복 주문 방지용
  async function orders(date) {
    const pages = await get('/uapi/domestic-stock/v1/trading/inquire-daily-ccld', o.mock ? 'VTTC8001R' : 'TTTC8001R', { CANO: ac.cano, ACNT_PRDT_CD: ac.prdt, INQR_STRT_DT: date.replace(/-/g, ''), INQR_END_DT: date.replace(/-/g, ''), SLL_BUY_DVSN_CD: '00', INQR_DVSN: '00', PDNO: '', CCLD_DVSN: '00', ORD_GNO_BRNO: '', ODNO: '', INQR_DVSN_3: '00', INQR_DVSN_1: '' });
    return parseOrders(pages);
  }
  // 4단계 주문 모듈(tools/bot.js)이 같은 인증을 쓰도록 머리글만 내줌(이 파일 자체는 주문을 보내지 않음)
  async function headers(tr) { if (!tok) await token(); return { 'content-type': 'application/json; charset=utf-8', authorization: 'Bearer ' + tok, appkey: o.appkey, appsecret: o.appsecret, tr_id: tr, custtype: 'P' }; }
  return { token, get, balance, fills, orders, headers, base, mock: !!o.mock, acct: ac, fetch: f };
}
function parseBalance(pages) {
  const hold = [], o2 = (pages[pages.length - 1] && [].concat(pages[pages.length - 1].output2 || [])[0]) || {};
  for (const j of pages) for (const x of j.output1 || []) { const qty = n0(x.hldg_qty); if (qty > 0 && x.pdno) hold.push({ code: String(x.pdno).trim(), name: String(x.prdt_name || '').trim(), qty, avg: n0(x.pchs_avg_pric), px: n0(x.prpr) }); }
  return { hold, cash: { dnca: n0(o2.dnca_tot_amt), d2: n0(o2.prvs_rcdl_excc_amt), tot: n0(o2.tot_evlu_amt), buyAmt: n0(o2.pchs_amt_smtl_amt), evalAmt: n0(o2.evlu_amt_smtl_amt) } };
}
function parseOrders(pages) {
  const out = [];
  for (const j of pages) for (const x of j.output1 || []) { if (!x.pdno) continue; out.push({ d: ymd(x.ord_dt), odno: String(x.odno || ''), side: String(x.sll_buy_dvsn_cd) === '02' ? 'B' : 'S', code: String(x.pdno).trim(), ordQty: n0(x.ord_qty), qty: n0(x.tot_ccld_qty), px: n0(x.avg_prvs), cancel: String(x.cncl_yn || '') === 'Y', rej: n0(x.rjct_qty) }); }
  return out;
}
function parseFills(pages) {
  const out = [];
  for (const j of pages) for (const x of j.output1 || []) { const qty = n0(x.tot_ccld_qty); if (!(qty > 0) || !x.pdno) continue; out.push({ d: ymd(x.ord_dt), t: String(x.ord_tmd || ''), odno: String(x.odno || ''), side: String(x.sll_buy_dvsn_cd) === '02' ? 'B' : 'S', code: String(x.pdno).trim(), name: String(x.prdt_name || '').trim(), qty, px: n0(x.avg_prvs) || (n0(x.tot_ccld_amt) / qty) }); }
  return out.sort((a, b) => (a.d + a.t < b.d + b.t ? -1 : 1));
}
// 차이 알림 본문(텔레그램). 같은 기준일·같은 차이는 다시 보내지 않도록 서명(sig)을 함께 돌려줌
function reconMessage(rc, asOf, mock) {
  const esc = N.esc, won = N.won, L = [`🏦 <b>계좌 대사 ${esc(asOf)}${mock ? ' (모의)' : ''}: 차이 ${rc.n}건</b>`];
  for (const r of rc.rows.filter((x) => x.kind === 'qty' || x.kind === 'onlyApp' || x.kind === 'onlyBk').slice(0, 12)) L.push(`• ${esc(r.name)}: 앱 ${r.app ? won(r.app.qty) : 0}주 / 증권사 ${r.bk ? won(r.bk.qty) : 0}주`);
  for (const p of rc.props.slice(0, 12)) L.push(`• 기록 안 된 ${p.side === 'B' ? '매수' : '매도'}: ${esc(p.d)} ${esc(p.name)} ${won(p.qty)}주 @${won(p.px)}`);
  L.push('', '앱 손익 화면의 ‘계좌 대사’에서 한 번에 기록하거나 무시할 수 있습니다.');
  const sig = asOf + '|' + rc.rows.filter((x) => x.kind !== 'ok' && x.kind !== 'avg').map((r) => r.code + ':' + (r.app ? r.app.qty : 0) + ':' + (r.bk ? r.bk.qty : 0)).join(',') + '|' + rc.props.map((p) => p.key + ':' + p.qty).join(',');
  return { text: L.join('\n').slice(0, 4000), sig };
}

async function main() {
  const env = process.env, o = { appkey: env.KIS_APPKEY || '', appsecret: env.KIS_APPSECRET || '', account: env.KIS_ACCOUNT || '', mock: /^(1|true|y|yes|mock)$/i.test(env.KIS_MOCK || '') };
  let sa = null; try { sa = env.FIREBASE_SA ? JSON.parse(env.FIREBASE_SA) : null; } catch (e) { sa = null; }
  const uid = env.FB_UID || '', tg = { token: env.TG_TOKEN || '', chat: env.TG_CHAT || '' };
  if (!o.appkey || !o.appsecret || !o.account) { console.log('증권 계좌 설정 없음(KIS_*) — 건너뜀'); return; }
  if (!sa || !sa.private_key || !uid) { console.log('Firebase 설정 없음(FIREBASE_SA·FB_UID) — 건너뜀'); return; }
  const tok = await N.tokenOf(sa); let prev = null;
  try {
    prev = await N.readDoc(sa, tok, uid, 'broker').catch(() => null);
    const kis = kisClient(o), asOf = kstDate(), from = kstDate(Date.now() - 14 * 86400000);
    const bal = await kis.balance(), fl = await kis.fills(from, asOf);
    const doc = { v: 1, runAt: new Date().toISOString(), asOf, from, mock: o.mock, hold: bal.hold, cash: bal.cash, fills: fl, status: 'ok', msg: '', alert: (prev && prev.alert) || null };
    const st = await N.readDoc(sa, tok, uid, 'stock').catch(() => null);
    if (st) {
      const rc = SM.brokerRecon(SM.normalizeState(st), doc, { since: from }); doc.recon = { ok: rc.ok, n: rc.n };
      if (!rc.ok && tg.token && tg.chat) { const m = reconMessage(rc, asOf, o.mock); if (!doc.alert || doc.alert.sig !== m.sig) { await N.sendTg(tg.token, tg.chat, m.text).then(() => { doc.alert = { sig: m.sig, at: Date.now() }; }, () => {}); } }
    }
    await N.writeDoc(sa, tok, uid, 'broker', doc);
    console.log('계좌 조회 완료' + (doc.recon ? (doc.recon.ok ? ' · 앱 기록과 일치' : ' · 차이 있음(앱에서 확인)') : '')); // 숫자·종목은 쓰지 않음(공개 기록)
  } catch (e) {
    console.log('계좌 조회 실패');
    try { await N.writeDoc(sa, tok, uid, 'broker', Object.assign({}, prev || {}, { runAt: new Date().toISOString(), status: 'error', msg: String(e.message || e).slice(0, 200) })); } catch (e2) { /* 무시 */ }
    process.exitCode = 1;
  }
}
module.exports = { kisClient, parseBalance, parseFills, parseOrders, reconMessage, acctOf, ALLOW, BASE, kstDate };
if (require.main === module) main().catch(() => { console.log('오류'); process.exitCode = 1; });
