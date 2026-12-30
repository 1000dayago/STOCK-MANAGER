#!/usr/bin/env node
/* tools/bot.js - 4단계: 모의투자 계좌 자동 주문(실전 주소로는 주문을 보낼 수 없게 막혀 있음).
   node tools/bot.js plan  : (저녁, 수집 뒤) 체결 반영 → 안전 점검 → 다음 거래일 주문 계획 저장(승인형이면 승인 대기)
   node tools/bot.js exec  : (아침 08:35 무렵) 계획 중 실행할 주문을 장전 동시호가에 넣음(중복 확인 · 08:30~08:58만. 10시에 여는 날은 기다렸다가 09:30~09:58)
   앱이 쓰는 제어 문서: users/{uid}/app/control  {on, mode:'approve'|'auto', strats:[{sid,name,cfg,ver}], slots, fund, per, maxOrders, maxDayAmt, buyCap, lossDay, lossTotal, approve:{date,keys}, ack}
   서버가 쓰는 장부:   users/{uid}/app/bot      {plan, pos, log, eq, halt, status, msg, runAt}
   환경 변수(GitHub Secrets): KIS_MOCK_APPKEY, KIS_MOCK_APPSECRET, KIS_MOCK_ACCOUNT (없으면 KIS_MOCK=1 일 때만 KIS_* 사용), FIREBASE_SA, FB_UID, TG_TOKEN, TG_CHAT
   ※ 공개 저장소의 Actions 기록에는 종목·수량·금액을 쓰지 않습니다. */
'use strict';
const path = require('path');
const SM = require('../core.js'); require('../backtest.js'); require('../paper-auto.js');
const N = require('./notify.js'), B = require('./broker.js');

// 모의투자 주문만 허용(거래 ID 끝 U = 주문). 실전 주문 ID(TTTC…U)는 일부러 넣지 않음
const ORDER_PATH = '/uapi/domestic-stock/v1/trading/order-cash';
const ORDER_TR = { B: process.env.BOT_TR_BUY || 'VTTC0012U', S: process.env.BOT_TR_SELL || 'VTTC0011U' };
const ORDER_ALLOW = ['VTTC0012U', 'VTTC0011U', 'VTTC0802U', 'VTTC0801U'];
/* slots = 자금을 나눌 칸 수(0 = 전략에 적힌 금액, per 한도), fund = 이 계좌에서 굴릴 돈(0 = 모의 계좌 전체) */
const DEF = { mode: 'approve', slots: 20, fund: 10000000, per: 2000000, maxOrders: 20, maxDayAmt: 10000000, buyCap: 3, lossDay: 8, lossTotal: 52 }; /* 손실 한도 근거: core.js botLimits */
const LOG_MAX = 1500, EQ_MAX = 1000;
const n0 = (v, d) => { const x = Number(v); return Number.isFinite(x) ? x : d; };
const clone = (o) => JSON.parse(JSON.stringify(o));
const kstNow = (t) => { const d = new Date((t || Date.now()) + 9 * 3600000); return { date: d.toISOString().slice(0, 10), hm: d.getUTCHours() * 100 + d.getUTCMinutes(), dow: d.getUTCDay() }; };
const SLIP = 0.2; // 살 돈을 셀 때 쓰는 여유(%): 가상 계좌 기본값과 같음
const slotsOf = (ctl) => { const n = Math.round(n0(ctl && ctl.slots, 0)); return n > 0 ? Math.min(50, Math.max(3, n)) : 0; };
/* 자동 주문이 굴리는 돈의 지금 평가금 = 처음 정한 돈 + (모의 계좌 총평가 변화). 모의 계좌는 보통 수억 원이라 그대로 나누면 가상 계좌와 금액이 달라짐. 금액을 바꾸면 그날부터 다시 셈 */
function equityOf(bot, ctl, bal) {
  const tot = n0(bal && bal.cash && bal.cash.tot, 0), fund = slotsOf(ctl) ? Math.max(0, n0(ctl.fund, 0)) : 0; if (!(tot > 0)) return 0;
  if (!bot.base ? fund > 0 : bot.base.fund !== fund) { bot.base = { fund, eff: fund > 0 ? Math.min(fund, tot) : tot, tot }; bot.eq = []; }
  return bot.base && fund > 0 ? Math.max(0, Math.min(tot, bot.base.eff + tot - bot.base.tot)) : tot;
}
const idxAt = (d, date) => { for (let j = d.d.length - 1; j >= 0; j--) { if (d.d[j] === date) return j; if (d.d[j] < date) return -1; } return -1; };
const posQty = (p) => (p && p.lots ? p.lots.reduce((a, l) => a + l.qty, 0) : 0);
const posCost = (p) => (p && p.lots ? p.lots.reduce((a, l) => a + l.qty * l.price, 0) : 0);
function newBot() { return { v: 1, plan: null, pos: {}, log: [], eq: [], halt: null, status: 'new', msg: '', runAt: '' }; }
function ctlOf(c) { const x = Object.assign({}, DEF, c || {}); x.strats = (Array.isArray(x.strats) ? x.strats : []).filter((s) => s && s.cfg && s.sid).slice(0, 2); return x; }

// 실행 시각 확인: 평일 08:30~08:58(KST)만 주문(장전 동시호가 = 시가 체결, 백테스트와 같은 전제)
// 새해 첫 거래일·수능일처럼 10시에 여는 날은 1시간 늦춤
const openHm = (date) => (SM.lateOpen(date) ? 930 : 830), hmTxt = (n) => `${String(Math.floor(n / 100)).padStart(2, '0')}:${String(n % 100).padStart(2, '0')}`;
function timeOk(t) { const k = kstNow(t), o = openHm(k.date); return SM.isOpenDay(k.date) && k.hm >= o && k.hm <= o + 28; }
// 10시에 여는 날 평소 시각(08:31 등)에 시작했으면 09:31까지 기다릴 시간(ms). 그 밖에는 0
function waitMs(t) { const k = kstNow(t); return SM.lateOpen(k.date) && k.hm >= 800 && k.hm < 930 ? Math.max(0, Date.parse(k.date + 'T09:31:00+09:00') - (t || Date.now())) : 0; }

// 체결 반영: 장부에 있는 주문(odno)의 누적 체결 수량이 늘어난 만큼만 보유에 더하거나 뺌(여러 번 돌려도 같은 결과)
function applyOrders(bot, rows) {
  const byNo = new Map(rows.filter((r) => r.odno).map((r) => [r.d + '|' + r.odno, r])); let ch = 0;
  for (const e of bot.log) {
    if (!e.odno) continue; const r = byNo.get(e.d + '|' + e.odno); if (!r) continue;
    const delta = n0(r.qty, 0) - n0(e.fillQty, 0);
    if (delta > 0) {
      const px = r.px || e.price || 0, p = bot.pos[e.code] || (bot.pos[e.code] = { name: e.name, sid: e.sid, lots: [] });
      if (e.side === 'B') { const l = p.lots.find((x) => x.odno === e.odno && x.date === e.d); if (l) { l.qty += delta; l.price = px; } else p.lots.push({ date: e.d, qty: delta, price: px, odno: e.odno }); } // 나눠 체결된 한 주문은 한 순번(px = 그 주문의 누적 평균)
      else { // 순번을 정한 매도: 이미 반영한 만큼(e.fillQty)은 앞 순번부터 뺀 것으로 보고 이어서 뺌
        let done = n0(e.fillQty, 0); const take = e.take && e.take.map(([dt, q, part]) => { const u = Math.min(done, q); done -= u; return [dt, q - u, part]; });
        SM.takeLots(p, delta, take); if (!p.lots.length) delete bot.pos[e.code];
      }
      e.fillQty = n0(r.qty, 0); e.px = px; ch++;
    }
    const st = r.qty >= e.qty ? 'filled' : r.qty > 0 ? 'partial' : r.cancel || r.rej > 0 ? 'cancel' : e.st;
    if (st !== e.st) { e.st = st; ch++; }
  }
  return ch;
}
// 안전 점검: 장부 보유 ↔ 모의 계좌 잔고, 하루 손실·누적 낙폭. 걸리면 {reason, loss}. loss = 손실 한도: 새로 사는 것만 멈추고 파는 주문은 계속. loss 없음 = 장부가 어긋남: 모두 멈춤
function safety(bot, ctl, bal, today) {
  const bh = new Map((bal.hold || []).map((h) => [h.code, h.qty])), diffs = [];
  for (const code of new Set([...Object.keys(bot.pos), ...bh.keys()])) { const a = posQty(bot.pos[code]), b = bh.get(code) || 0; if (Math.abs(a - b) > 1e-9) diffs.push(code); }
  const tot = Math.round(equityOf(bot, ctl, bal));
  if (tot > 0) { const last = bot.eq[bot.eq.length - 1]; if (last && last[0] === today) last[1] = tot; else bot.eq.push([today, tot]); if (bot.eq.length > EQ_MAX) bot.eq.splice(0, bot.eq.length - EQ_MAX); }
  if (diffs.length) return { reason: `장부와 모의 계좌 잔고가 다름(${diffs.length}종목) — 직접 주문했거나 체결 반영이 어긋남`, codes: diffs };
  const eq = bot.pkFrom ? bot.eq.filter((e) => e[0] >= bot.pkFrom) : bot.eq; /* 재개했으면 재개한 날의 금액부터 다시 셈(아니면 재개해도 곧바로 또 멈춤) */ if (eq.length >= 2) { const a = eq[eq.length - 2][1], b = eq[eq.length - 1][1]; if (a > 0 && (b / a - 1) * 100 < -n0(ctl.lossDay, 3)) return { loss: 1, reason: `하루 손실 한도(-${ctl.lossDay}%) 넘음` }; }
  let pk = 0; for (const [, v] of eq) pk = Math.max(pk, v); const cur = eq.length ? eq[eq.length - 1][1] : 0;
  if (pk > 0 && cur > 0 && (cur / pk - 1) * 100 < -n0(ctl.lossTotal, 10)) return { loss: 1, reason: `누적 낙폭 한도(-${ctl.lossTotal}%) 넘음` };
  return null;
}
/* 다음 거래일 주문 계획(D = 마지막 수집일 종가 기준). 무엇을 몇 주 살지·팔지는 가상 계좌와 같은 SM.paPlan이 정하고,
   여기서는 안전 한도(예수금·건수·하루 총액·거래량 1%)로 줄이기만 함. equity = 굴리는 돈의 평가금(칸 배분일 때) */
function makePlan(bot, ctl, univ, names, cash, settings, at, equity) {
  const D = SM.paSettled(univ, at), orders = [], miss = [], cuts = []; if (!D) return { date: '', orders, miss, cuts };
  const rates = SM.ratesOf(Object.assign(SM.DEFAULT_SETTINGS(), settings || {}), 'KR') || { buyFee: 0.015 }, slots = slotsOf(ctl), d2 = Math.max(0, n0(cash, 0));
  for (const code of Object.keys(bot.pos)) { const d = univ.get(code); if (!d || idxAt(d, D) < 0) miss.push(code); }
  const strats = ctl.strats.map((s) => ({ sid: s.sid, cfg: s.cfg })), acct = { cfg: strats[0] && strats[0].cfg, pos: bot.pos, slots, per: Math.max(0, n0(ctl.per, 0)), slip: SLIP, rule: 3, cash: d2 };
  if (slots) acct.cash = Math.max(0, n0(equity, d2) - SM.valueOn(acct, univ, D));
  const pl = SM.paPlan(acct, univ, D, Object.assign(SM.DEFAULT_SETTINGS(), settings || {}), { names, strats });
  let budget = d2, dayAmt = 0; const maxO = Math.max(0, Math.floor(n0(ctl.maxOrders, 5))), maxAmt = Math.max(0, n0(ctl.maxDayAmt, 0)), cap = Math.max(0, n0(ctl.buyCap, 3));
  for (const o of pl.orders) {
    const d = univ.get(o.code), i = idxAt(d, D), name = o.name || names.get(o.code) || o.code, sid = o.sid || strats[0].sid;
    if (o.side === 'S') { const x = { key: `${D}|${o.code}|S`, side: 'S', code: o.code, name, qty: o.qty, price: 0, close: d.c[i], sid, why: o.why }; if (o.take) x.take = o.take; orders.push(x); continue; }
    if (orders.length >= maxO) { cuts.push([o.code, '하루 건수']); continue; }
    const lim = Math.max(o.px, SM.roundTick(o.px * (1 + cap / 100), 'down')), unit = lim * (1 + (rates.buyFee || 0) / 100); let q = o.qty, cut = '';
    const by = (n, t) => { if (n < q) { q = Math.max(0, n); cut = t; } };
    if (d.v && d.v[i] > 0) by(Math.floor(d.v[i] * 0.01), '거래량 1%'); by(Math.floor(budget / unit), '예수금'); if (maxAmt > 0) by(Math.floor((maxAmt - dayAmt) / lim), '하루 총액');
    if (cut) cuts.push([o.code, cut]); if (!(q > 0)) continue; budget -= q * unit; dayAmt += q * lim;
    const x = { key: `${D}|${o.code}|B`, side: 'B', code: o.code, name, qty: q, price: lim, close: o.px, sid, why: o.why }; if (cut) x.cut = `${cut} 한도로 ${o.qty}주 → ${q}주`; orders.push(x);
  }
  return { date: D, orders, miss, cuts, slotAmt: pl.slotAmt };
}
// 주문 보내기(모의 주소 + 허용 거래 ID만). kis = broker.kisClient(mock)
async function sendOrder(kis, o) {
  const tr = ORDER_TR[o.side];
  if (!kis.mock || kis.base !== B.BASE.mock) throw new Error('모의투자 주소가 아니면 주문할 수 없습니다');
  if (!ORDER_ALLOW.includes(tr)) throw new Error('허용되지 않은 주문 거래 ID');
  const body = { CANO: kis.acct.cano, ACNT_PRDT_CD: kis.acct.prdt, PDNO: o.code, ORD_DVSN: o.side === 'B' ? '00' : '01', ORD_QTY: String(Math.floor(o.qty)), ORD_UNPR: o.side === 'B' ? String(Math.round(o.price)) : '0' };
  const r = await kis.fetch(kis.base + ORDER_PATH, { method: 'POST', headers: await kis.headers(tr), body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || String(j.rt_cd) !== '0') throw new Error((j.msg_cd ? j.msg_cd + ' ' : '') + String(j.msg1 || '주문 실패(' + r.status + ')').trim().slice(0, 80));
  return String((j.output && (j.output.ODNO || j.output.odno)) || '');
}
const credsOf = (env) => {
  if (env.KIS_MOCK_APPKEY) return { appkey: env.KIS_MOCK_APPKEY, appsecret: env.KIS_MOCK_APPSECRET || '', account: env.KIS_MOCK_ACCOUNT || '', mock: true };
  if (/^(1|true|y|yes|mock)$/i.test(env.KIS_MOCK || '') && env.KIS_APPKEY) return { appkey: env.KIS_APPKEY, appsecret: env.KIS_APPSECRET || '', account: env.KIS_ACCOUNT || '', mock: true };
  return null;
};
const planText = (pl, mode) => {
  const esc = N.esc, won = N.won, nx = SM.nextOpen(pl.date), L = [`🤖 <b>모의 자동 주문 계획</b> (${esc(pl.date)} 종가 기준 · ${SM.mdw(nx)} ${hmTxt(openHm(nx) + 5)} 실행)`];
  if (pl.sellOnly) L.push('⛔ 손실 한도로 매수는 멈춤 · 매도만 계속');
  if (!pl.orders.length) L.push('주문 없음');
  for (const o of pl.orders) L.push(`• ${o.side === 'B' ? '매수' : '매도'} ${esc(o.name)} ${won(o.qty)}주 ${o.side === 'B' ? '지정가 ' + won(o.price) : '시장가'}`);
  if (pl.cut) L.push(`<i>안전 한도 때문에 줄이거나 뺀 매수 ${pl.cut}건</i>`);
  if (pl.orders.length && mode === 'approve') L.push('', '⏳ <b>승인형</b>: 앱 손익 화면 ‘모의 자동 주문’에서 승인한 주문만 실행됩니다.');
  return L.join('\n').slice(0, 4000);
};

async function runPlan(ctx) {
  const { ctl, bot, kis, univ, names, settings, now } = ctx, today = kstNow(now).date, out = { notes: [] };
  if (bot.halt && ctl.ack && ctl.ack > bot.halt.at) { if (bot.halt.loss) bot.pkFrom = today; bot.halt = null; } // 앱에서 ‘재개’를 누름
  const from = kstNow(now - 10 * 86400000).date, rows = await kis.fills(from, today).then((x) => x.map((f) => Object.assign({}, f))).catch(() => null);
  if (rows) { const allRows = []; for (const e of bot.log) if (e.odno && e.d >= from) { const r = rows.filter((f) => f.odno === e.odno && f.d === e.d); if (r.length) allRows.push({ d: e.d, odno: e.odno, qty: r.reduce((a, f) => a + f.qty, 0), px: r.reduce((a, f) => a + f.qty * f.px, 0) / r.reduce((a, f) => a + f.qty, 0) }); } applyOrders(bot, allRows); }
  const bal = await kis.balance();
  const h = safety(bot, ctl, bal, today); if (h && (!bot.halt || (bot.halt.loss && !h.loss))) { bot.halt = Object.assign(h, { at: Date.now() }); out.halted = true; } /* 손실로 멈춘 중에 장부까지 어긋나면 모두 멈춤으로 바꿈 */
  if (bot.halt && !bot.halt.loss) { bot.status = 'halt'; bot.msg = bot.halt.reason; return out; }
  const pl = makePlan(bot, ctl, univ, names, bal.cash && bal.cash.d2, settings, ctx.at, equityOf(bot, ctl, bal));
  if (bot.halt) { pl.orders = pl.orders.filter((o) => o.side === 'S'); pl.cuts = []; }
  if (!pl.date) { bot.status = 'warn'; bot.msg = '시세 자료를 읽지 못함'; return out; }
  if (bot.plan && bot.plan.date >= pl.date) { bot.status = 'ok'; bot.msg = '같은 기준일 계획 유지(새 시세 없음)'; return out; } // 아침 보완 수집 등 — 승인 상태를 지우지 않음
  bot.plan = { date: pl.date, at: Date.now(), mode: ctl.mode, orders: pl.orders, miss: pl.miss, cut: pl.cuts.length, slotAmt: pl.slotAmt || 0, done: '' }; if (bot.halt) bot.plan.sellOnly = 1;
  bot.status = bot.halt ? 'halt' : 'ok'; bot.msg = pl.miss.length ? `보유 ${pl.miss.length}종목은 시세가 없어 매도 신호를 보지 못함` : ''; out.newPlan = true;
  return out;
}
async function runExec(ctx) {
  const { ctl, bot, kis, univ, now, ignoreTime } = ctx, today = kstNow(now).date, out = { sent: 0, skipped: 0, errors: 0 };
  const pl = bot.plan;
  if (bot.halt && !bot.halt.loss) { bot.msg = '정지 상태: ' + bot.halt.reason; return out; }
  if (pl && pl.done && pl.done === today) return out; // 오늘 이미 실행함: 늦게 도는 GitHub 예약이 아침 결과 문구를 덮어쓰지 않게
  if (!pl || !pl.orders || pl.done) { bot.msg = pl && pl.done ? '이미 실행한 계획' : '실행할 계획 없음'; return out; }
  if (!ignoreTime && !timeOk(now)) { const o = openHm(today); bot.msg = `주문 시간(거래일 ${hmTxt(o)}~${hmTxt(o + 28)})이 아님 — 시가 체결 전제와 달라 건너뜀`; pl.missed = today; return out; }
  const latest = univ ? SM.paSettled(univ, ctx.at) : ''; if (latest && pl.date < latest) { bot.msg = '계획이 최신 시세보다 오래됨 — 건너뜀'; return out; }
  const ok = ctl.mode === 'auto' ? new Set(pl.orders.map((o) => o.key)) : new Set(ctl.approve && ctl.approve.date === pl.date ? ctl.approve.keys || [] : []);
  const ex = await kis.orders(today), exSet = new Set(ex.filter((r) => !r.cancel).map((r) => r.code + '|' + r.side));
  const ord = pl.orders.slice().sort((a, b) => (a.side === b.side ? 0 : a.side === 'S' ? -1 : 1));
  for (const o of ord) {
    const base = { d: today, key: o.key, side: o.side, code: o.code, name: o.name, qty: o.qty, price: o.price, sigPx: o.close, sid: o.sid, why: o.why }; if (o.take) base.take = o.take;
    if (bot.halt && o.side === 'B') { bot.log.push(Object.assign(base, { st: 'skip', note: '손실 한도로 매수 멈춤' })); out.skipped++; continue; }
    if (!ok.has(o.key)) { bot.log.push(Object.assign(base, { st: 'skip', note: '승인 안 됨' })); out.skipped++; continue; }
    if (exSet.has(o.code + '|' + o.side) || bot.log.some((e) => e.key === o.key && e.odno)) { out.skipped++; continue; } // 이미 낸 주문(다시 실행돼도 중복 없음)
    try { const odno = await sendOrder(kis, o); bot.log.push(Object.assign(base, { st: 'sent', odno, fillQty: 0 })); out.sent++; } catch (e) { bot.log.push(Object.assign(base, { st: 'error', note: e.message })); out.errors++; }
    await new Promise((r) => setTimeout(r, ctx.wait == null ? 700 : ctx.wait));
  }
  pl.done = today; if (bot.log.length > LOG_MAX) bot.log.splice(0, bot.log.length - LOG_MAX);
  bot.msg = `주문 ${out.sent}건 · 건너뜀 ${out.skipped}건${out.errors ? ` · 실패 ${out.errors}건` : ''}`; bot.status = out.errors ? 'warn' : 'ok';
  return out;
}

async function main() {
  const mode = process.argv[2] || 'plan', env = process.env, cr = credsOf(env);
  let sa = null; try { sa = env.FIREBASE_SA ? JSON.parse(env.FIREBASE_SA) : null; } catch (e) { sa = null; }
  const uid = env.FB_UID || '', tg = { token: env.TG_TOKEN || '', chat: env.TG_CHAT || '' };
  if (!sa || !sa.private_key || !uid) { console.log('Firebase 설정 없음 — 건너뜀'); return; }
  if (!cr || !cr.appkey || !cr.account) { console.log('모의투자 계좌 설정 없음(KIS_MOCK_*) — 건너뜀'); return; }
  let tok = await N.tokenOf(sa), c0 = await N.readDoc(sa, tok, uid, 'control').catch(() => null);
  if (!c0 || !c0.on) { console.log('자동 주문 꺼짐 — 건너뜀'); return; }
  const w = mode === 'exec' && !env.BOT_IGNORE_TIME ? waitMs() : 0;
  if (w) { console.log('10시에 여는 날 — 주문 시간까지 기다림'); await new Promise((r) => setTimeout(r, w)); /* 기다리는 동안 끄거나 승인했을 수 있어 새로 읽음 */
    tok = await N.tokenOf(sa); c0 = await N.readDoc(sa, tok, uid, 'control').catch(() => null); if (!c0 || !c0.on) { console.log('자동 주문 꺼짐 — 건너뜀'); return; } }
  const ctl = ctlOf(c0); if (!ctl.strats.length) { console.log('전략 없음 — 건너뜀'); return; }
  const bot = Object.assign(newBot(), (await N.readDoc(sa, tok, uid, 'bot').catch(() => null)) || {});
  const kis = B.kisClient(cr), root = env.SIGNALS_ROOT || path.join(__dirname, '..');
  try {
    const { univ, names } = N.loadUniverse(root), st = await N.readDoc(sa, tok, uid, 'stock').catch(() => null), settings = st ? SM.normalizeState(st).settings : {};
    const ctx = { ctl, bot, kis, univ, names, settings, now: Date.now(), at: N.collectedAt(root), ignoreTime: !!env.BOT_IGNORE_TIME };
    const out = mode === 'exec' ? await runExec(ctx) : await runPlan(ctx);
    bot.runAt = new Date().toISOString(); bot.lastRun = mode;
    await N.writeDoc(sa, tok, uid, 'bot', bot);
    if (tg.token && tg.chat) {
      if (out.halted) await N.sendTg(tg.token, tg.chat, `⛔ <b>모의 자동 주문 ${bot.halt.loss ? '매수 정지' : '정지'}</b>: ${N.esc(bot.halt.reason)}${bot.halt.loss ? `\n파는 주문은 계속합니다${ctl.mode === 'approve' ? '(승인형이라 매도도 앱에서 승인해야 나갑니다)' : ''}.` : ''}\n앱 손익 화면 ‘모의 자동 주문’에서 확인 후 ‘재개’를 누르세요.`).catch(() => {});
      if (out.newPlan) await N.sendTg(tg.token, tg.chat, planText(bot.plan, ctl.mode)).catch(() => {});
      else if (mode === 'exec' && (out.sent || out.errors)) await N.sendTg(tg.token, tg.chat, `🤖 모의 자동 주문 실행: ${N.esc(bot.msg)}`).catch(() => {});
    }
    console.log(mode === 'exec' ? '실행 단계 완료' : '계획 단계 완료'); // 내용은 쓰지 않음(공개 기록)
  } catch (e) {
    console.log((mode === 'exec' ? '실행' : '계획') + ' 단계 실패');
    bot.status = 'error'; bot.msg = String(e.message || e).slice(0, 200); bot.runAt = new Date().toISOString();
    await N.writeDoc(sa, tok, uid, 'bot', bot).catch(() => {});
    if (tg.token && tg.chat) await N.sendTg(tg.token, tg.chat, '⚠️ 모의 자동 주문 ' + (mode === 'exec' ? '실행' : '계획') + ' 중 오류가 났습니다. 앱에서 확인하세요.').catch(() => {});
    process.exitCode = 1;
  }
}
module.exports = { equityOf, applyOrders, safety, makePlan, sendOrder, runPlan, runExec, timeOk, waitMs, ctlOf, newBot, credsOf, planText, ORDER_ALLOW, ORDER_TR };
if (require.main === module) main().catch(() => { console.log('오류'); process.exitCode = 1; });
