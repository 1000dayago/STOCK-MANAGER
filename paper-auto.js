/* paper-auto.js - 자동 가상매매(1단계: 실전 검증) 엔진 (DOM 없음 — 나중에 서버(Node)에서도 그대로 씀)
   원칙: 시작할 때 전략 설정을 고정하고, 하루씩 이어서 기록하며, 한 번 기록한 날은 다시 계산하지 않음.
   하루(D) 처리 = ① 어제 만든 주문을 D 시가로 체결(슬리피지·수수료·세금, 상한가 시작·거래정지·거래량 한도 반영)
                  ② D 종가로 매도·매수 신호를 계산해 D+1 주문을 만듦  ③ D 종가로 평가금 기록 */
(function (root) {
  'use strict';
  const SM = (root.SM = root.SM || {});
  const PA_MAX = 3, EQ_MAX = 1000, FILL_MAX = 3000, VOL_CAP = 0.01, LIMIT_UP = 0.295;
  const n0 = (v, d) => { const x = Number(v); return Number.isFinite(x) ? x : d; };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const ymd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

  // 새 가상 계좌. o: {sid, name, cfg, start(첫 신호를 볼 날짜 = 보통 마지막 수집일), cash(시작 자금), per(종목당 한도), slip(%)}
  function paNew(o) {
    const cfg = clone(o.cfg || {}); delete cfg.from; delete cfg.to;
    return { id: o.id || 'pa' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), sid: String(o.sid || ''), name: String(o.name || '전략').slice(0, 80), ver: SM.cfgVer ? SM.cfgVer(cfg) : '', cfg,
      start: String(o.start || ''), createdAt: Date.now(), cash0: n0(o.cash, 10000000), cash: n0(o.cash, 10000000), per: Math.max(0, n0(o.per, 2000000)), slip: Math.max(0, n0(o.slip, 0.2)),
      last: '', pos: {}, pend: [], fills: [], eq: [], skipped: 0 };
  }
  const posQty = (p) => (p && p.lots ? p.lots.reduce((a, l) => a + l.qty, 0) : 0);
  const posCost = (p) => (p && p.lots ? p.lots.reduce((a, l) => a + l.qty * l.price + (l.fee || 0), 0) : 0);
  const idxAt = (d, date) => { let lo = 0, hi = d.d.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (d.d[m] === date) return m; if (d.d[m] < date) lo = m + 1; else hi = m - 1; } return -1; };
  const closeOn = (d, date) => { let k = -1; for (let j = d.d.length - 1; j >= 0; j--) if (d.d[j] <= date) { k = j; break; } return k >= 0 ? d.c[k] : null; };
  // 처리할 마지막 날: 종목 대부분(80%)이 그날까지 수집된 날(수집이 반쯤 된 날을 처리해 ‘거래정지’로 잘못 보는 것 방지)
  function paEndDate(univ) {
    const ls = [...univ.values()].map((d) => d && d.d && d.d[d.d.length - 1]).filter(Boolean).sort(); if (!ls.length) return '';
    return ls[Math.floor((ls.length - 1) * 0.2)];
  }
  // 계좌를 end 날짜까지 이어서 처리. univ: Map(code → {d,o,h,l,c,v}), names: Map(code → 이름)(선택). 처리한 날 수를 돌려줌
  function paStep(acct, univ, settings, opt) {
    opt = opt || {}; const end = opt.end || paEndDate(univ); if (!end || !acct || !acct.cfg) return 0;
    const rates = SM.ratesOf ? SM.ratesOf(settings, 'KR') : { buyFee: 0.015, sellFee: 0.015, sellTax: 0.18 }, slip = n0(acct.slip, 0) / 100, cfg = acct.cfg;
    const cal = new Set(); for (const d of univ.values()) for (const x of (d && d.d) || []) if (x >= acct.start && x > (acct.last || '') && x <= end) cal.add(x);
    const days = [...cal].sort(); if (!days.length) return 0;
    const nm = (code) => (opt.names && opt.names.get(code)) || code;
    for (const D of days) {
      // ① 어제 주문 체결(D 시가)
      for (const od of acct.pend || []) {
        const d = univ.get(od.code), i = d ? idxAt(d, D) : -1, base = { d: D, sd: od.d, code: od.code, name: od.name || nm(od.code), side: od.side, why: od.why || '' };
        if (i < 0 || !(d.o[i] > 0)) { acct.fills.push(Object.assign(base, { st: 'cancel', note: '그날 시세 없음(거래정지?)', qty: od.qty })); continue; }
        const o = d.o[i], p = acct.pos[od.code];
        if (od.side === 'B') {
          const pc = i > 0 ? d.c[i - 1] : 0; if (pc > 0 && o >= pc * (1 + LIMIT_UP)) { acct.fills.push(Object.assign(base, { st: 'cancel', note: '상한가로 시작(매수 불가)', qty: od.qty })); continue; }
          const px = o * (1 + slip), unit = px * (1 + rates.buyFee / 100), room = acct.per > 0 ? acct.per - posCost(p) : Infinity;
          let q = Math.floor(n0(od.qty, 0)); const vc = d.v && d.v[i] > 0 ? Math.floor(d.v[i] * VOL_CAP) : Infinity; let note = '';
          if (q > vc) { q = vc; note = '거래량 1%로 줄임'; }
          const qc = Math.floor(Math.min(acct.cash, room) / unit); if (q > qc) { q = qc; note = note || '자금·종목 한도로 줄임'; }
          if (!(q > 0)) { acct.fills.push(Object.assign(base, { st: 'cancel', note: '자금·한도 부족', qty: od.qty })); continue; }
          const fee = q * px * rates.buyFee / 100; acct.cash -= q * px + fee;
          const pp = acct.pos[od.code] || (acct.pos[od.code] = { name: base.name, lots: [] }); pp.lots.push({ date: D, qty: q, price: px, fee });
          acct.fills.push(Object.assign(base, { st: 'ok', qty: q, px, fee, note }));
        } else {
          const have = posQty(p), q = Math.min(Math.floor(n0(od.qty, 0)), have); if (!(q > 0)) { acct.fills.push(Object.assign(base, { st: 'cancel', note: '보유 없음', qty: od.qty })); continue; }
          const px = o * (1 - slip), fee = q * px * rates.sellFee / 100, tax = q * px * rates.sellTax / 100; let left = q, basis = 0;
          while (left > 0 && p.lots.length) { const l = p.lots[0], take = Math.min(left, l.qty), fr = take / l.qty; basis += take * l.price + (l.fee || 0) * fr; l.fee = (l.fee || 0) * (1 - fr); l.qty -= take; left -= take; if (l.qty <= 0) p.lots.shift(); }
          if (!p.lots.length) delete acct.pos[od.code];
          const pnl = q * px - fee - tax - basis; acct.cash += q * px - fee - tax;
          acct.fills.push(Object.assign(base, { st: 'ok', qty: q, px, fee, tax, pnl, ret: basis > 0 ? pnl / basis : null }));
        }
      }
      acct.pend = [];
      // ② D 종가로 다음 날 주문 만들기: 매도(보유분) 먼저, 그다음 매수
      const selling = new Set();
      for (const [code, p] of Object.entries(acct.pos)) {
        const d = univ.get(code), i = d ? idxAt(d, D) : -1; if (i < 0) continue;
        let sg = null; try { sg = SM.exitSignalsAt(d, cfg, p.lots.map((l) => ({ date: l.date, qty: l.qty, price: l.price })), i); } catch (e) { sg = null; }
        if (!sg || !sg.signals || !sg.signals.length) continue;
        const dates = new Set(); let all = false; sg.signals.forEach((x) => { if (x.lots === 'all') all = true; else (x.lots || []).forEach((k) => dates.add(k)); });
        const q = p.lots.filter((l) => all || dates.has(l.date)).reduce((a, l) => a + l.qty, 0); if (!(q > 0)) continue;
        acct.pend.push({ d: D, code, name: p.name, side: 'S', qty: q, why: [...new Set(sg.signals.map((x) => x.why))].join(' · ') }); if (q >= posQty(p)) selling.add(code);
      }
      const maxLots = Math.max(0, Math.floor(n0(cfg.maxLots, 0)));
      for (const [code, d] of univ) {
        if (selling.has(code)) continue; const i = idxAt(d, D); if (i < 0 || !(d.c[i] > 0)) continue;
        const p = acct.pos[code], held = posQty(p) > 0;
        if (held && maxLots && p.lots.length >= maxLots) continue;
        let sigs = []; try { sigs = SM.entrySignalsAt(d, cfg, i); } catch (e) { sigs = []; }
        const s = sigs.find((x) => (held ? x.rule > 0 : x.rule === 0)); if (!s) continue; // 새로 사기 = 기본 매수 조건, 보유 중 = 추가 매수 규칙
        const c = d.c[i], amt0 = cfg.qtyMode === 'amount' ? n0(s.qty, 0) : n0(s.qty, 0) * c, room = acct.per > 0 ? acct.per - posCost(p) : Infinity, q = Math.floor(Math.min(amt0, room) / c);
        if (!(q > 0)) continue;
        acct.pend.push({ d: D, code, name: nm(code), side: 'B', qty: q, px: c, why: (s.why || []).map((x) => x.type).join('+') || '매수 조건' });
      }
      // ③ 평가금
      let mv = 0; for (const [code, p] of Object.entries(acct.pos)) { const d = univ.get(code), c = d ? closeOn(d, D) : null; mv += posQty(p) * (c || (p.lots[0] ? p.lots[0].price : 0)); }
      acct.eq.push([D, Math.round(acct.cash + mv)]); acct.last = D;
    }
    if (acct.eq.length > EQ_MAX) acct.eq.splice(0, acct.eq.length - EQ_MAX);
    if (acct.fills.length > FILL_MAX) acct.fills.splice(0, acct.fills.length - FILL_MAX);
    return days.length;
  }
  // 요약: 평가금·수익률·최대 낙폭·매매 횟수·승률·보유 종목
  function paSummary(acct, univ) {
    const eq = acct.eq || [], lastEq = eq.length ? eq[eq.length - 1][1] : acct.cash0; let pk = acct.cash0, mdd = 0;
    for (const [, v] of eq) { pk = Math.max(pk, v); mdd = Math.min(mdd, v / pk - 1); }
    const sells = (acct.fills || []).filter((f) => f.st === 'ok' && f.side === 'S'), buys = (acct.fills || []).filter((f) => f.st === 'ok' && f.side === 'B'), cancels = (acct.fills || []).filter((f) => f.st === 'cancel');
    const pos = Object.entries(acct.pos || {}).map(([code, p]) => { const q = posQty(p), cost = posCost(p), d = univ && univ.get(code), c = d && acct.last ? closeOn(d, acct.last) : null; return { code, name: p.name || code, qty: q, avg: q ? cost / q : 0, close: c, ret: c && cost ? (q * c) / cost - 1 : null, since: p.lots[0] && p.lots[0].date }; });
    return { equity: lastEq, ret: lastEq / acct.cash0 - 1, mdd, days: eq.length, buys: buys.length, sells: sells.length, wins: sells.filter((f) => f.pnl > 0).length, winRate: sells.length ? sells.filter((f) => f.pnl > 0).length / sells.length : null, realized: sells.reduce((a, f) => a + (f.pnl || 0), 0), cancels: cancels.length, pos, pend: (acct.pend || []).slice() };
  }
  function paNormalize(o) {
    const a = o && Array.isArray(o.accts) ? o.accts : [];
    return { accts: a.filter((x) => x && typeof x === 'object' && x.id && x.cfg && typeof x.cfg === 'object' && ymd(x.start)).slice(0, PA_MAX).map((x) => Object.assign({ last: '', pos: {}, pend: [], fills: [], eq: [], skipped: 0, slip: 0.2, per: 0 }, x, { pos: x.pos && typeof x.pos === 'object' ? x.pos : {}, pend: Array.isArray(x.pend) ? x.pend : [], fills: Array.isArray(x.fills) ? x.fills : [], eq: Array.isArray(x.eq) ? x.eq : [] })) };
  }
  Object.assign(SM, { PA_MAX, paNew, paStep, paSummary, paEndDate, paNormalize });
  if (typeof module !== 'undefined' && module.exports) module.exports = SM;
})(typeof window !== 'undefined' ? window : globalThis);
