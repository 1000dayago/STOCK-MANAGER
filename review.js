/* review.js - 청산 분석 계산(DOM 없음). 끝난 매매만 모아 전략별 성적·누적 손익·손해 원인을 냄.
   한 건 = 내 매매는 매수 순번 하나(다 팔린 것만), 가상 계좌는 한 종목을 처음 사서 다 팔 때까지. 나눠 판 것을 여러 건으로 세면 승률이 부풀어서 합침 */
(function (root) {
  'use strict';
  const SM = (root.SM = root.SM || {});
  const FEW = 30, OK = 100; /* 30건 미만은 순위를 매기지 않음 · 100건부터 참고 가능 */
  const days = (a, b) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 864e5) : null);

  // 내 매매 기록 → { trades, sales } (sales = 매도할 때마다의 실현손익: 누적 선용, 일부 매도도 포함)
  function rvReal(state) {
    const trades = [], sales = [];
    for (const st of state.stocks || []) {
      if (st.temp) continue; const by = new Map();
      for (const s of st.sales || []) {
        sales.push({ d: s.date, pnl: s.pnlKRW || 0 });
        for (const ln of s.lines || []) { const g = by.get(ln.lotId) || { pnl: 0, cost: 0, qty: 0, amt: 0, sell: '', why: '' }; g.pnl += ln.pnlKRW || 0; g.cost += ln.costKRW || 0; g.qty += ln.qty || 0; g.amt += (ln.qty || 0) * s.price; if (s.date >= g.sell) { g.sell = s.date; g.why = s.reason || ''; } by.set(ln.lotId, g); }
      }
      for (const l of st.lots || []) {
        const g = by.get(l.id); if (!g || SM.lotRem(st, l) > 0) continue;
        const m = SM.lotMain(l);
        trades.push({ code: String(st.code || ''), name: st.name, market: st.market, stId: st.id, no: l.no, lot: l.id, sid: m ? m.id || m.name : '', strat: m ? m.name : '', buy: l.date, sell: g.sell, bp: l.price, sp: g.qty > 0 ? g.amt / g.qty : null, pnl: g.pnl, cost: g.cost, ret: g.cost > 0 ? g.pnl / g.cost : 0, days: days(l.date, g.sell), why: g.why });
      }
    }
    return { trades, sales };
  }
  // 가상 계좌 → 같은 모양. 설정이 똑같은 중복 계좌는 한 번만
  function rvPaper(accts, dupKey) {
    const trades = [], sales = [], seen = new Set();
    for (const a of accts || []) {
      const k = dupKey ? dupKey(a) : a.id; if (seen.has(k)) continue; seen.add(k);
      const open = new Map();
      for (const f of a.fills || []) {
        if (f.side === 'X') { const p = open.get(f.code); if (p) p.q = f.qty; continue; }
        if (f.st !== 'ok') continue;
        let p = open.get(f.code);
        if (f.side === 'B') { if (!p) { p = { q: 0, buy: f.d, bq: 0, ba: 0, sq: 0, sa: 0, pnl: 0, cost: 0 }; open.set(f.code, p); } p.q += f.qty; p.bq += f.qty; p.ba += f.qty * f.px; continue; }
        if (f.side !== 'S' || !Number.isFinite(f.pnl)) continue;
        sales.push({ d: f.d, pnl: f.pnl }); if (!p) continue; /* 산 기록이 오래돼 지워진 매도는 누적에만 */
        p.q -= f.qty; p.sq += f.qty; p.sa += f.qty * f.px; p.pnl += f.pnl; p.cost += f.qty * f.px - (f.fee || 0) - (f.tax || 0) - f.pnl;
        if (p.q <= 0) { open.delete(f.code); trades.push({ code: String(f.code), name: f.name || f.code, market: 'KR', stId: '', no: null, sid: a.sid, strat: a.name, buy: p.buy, sell: f.d, bp: p.ba / p.bq, sp: p.sa / p.sq, pnl: p.pnl, cost: p.cost, ret: p.cost > 0 ? p.pnl / p.cost : 0, days: days(p.buy, f.d), why: f.why || '' }); }
      }
    }
    return { trades, sales };
  }
  const agg = (list) => {
    const r = { n: list.length, wins: 0, gain: 0, loss: 0, pnl: 0, ret: 0, days: 0 };
    for (const t of list) { r.pnl += t.pnl; r.ret += t.ret; r.days += t.days || 0; if (t.pnl > 0) { r.wins++; r.gain += t.pnl; } else r.loss -= t.pnl; }
    const n = r.n || 1, nl = r.n - r.wins;
    return Object.assign(r, { winRate: r.n ? r.wins / r.n : null, avgRet: r.n ? r.ret / n : null, avgPnl: r.n ? r.pnl / n : null, avgDays: r.n ? r.days / n : null, avgWin: r.wins ? r.gain / r.wins : 0, avgLoss: nl ? r.loss / nl : 0, pf: r.loss > 0 ? r.gain / r.loss : r.gain > 0 ? Infinity : null, level: r.n >= OK ? 'ok' : r.n >= FEW ? 'some' : 'few' });
  };
  /* 전략별 성적. 순위는 30건 이상이고 전략이 기록된 것만, 건당 평균 수익률 순(승률 순은 과거 시험에서 다음 성적과 거꾸로 갔음) */
  function rvByStrat(trades) {
    const m = new Map(); for (const t of trades) { const k = t.sid || ''; if (!m.has(k)) m.set(k, []); m.get(k).push(t); }
    const rows = [...m].map(([sid, l]) => Object.assign({ sid, name: l[l.length - 1].strat || '전략 미기록', rank: null }, agg(l)));
    const can = rows.filter((r) => r.sid && r.level !== 'few'); if (can.length > 1) can.sort((a, b) => b.avgRet - a.avgRet).forEach((r, i) => { r.rank = i + 1; });
    return rows.sort((a, b) => (a.rank || 1e9) - (b.rank || 1e9) || !a.sid - !b.sid || b.n - a.n);
  }
  /* 같은 돈을 같은 날 사고판 만큼 코스피에 넣었다면(국내 매매만, 수수료·세금 빼지 않음) → {n, mine, idx} */
  function rvBench(trades, idx) {
    if (!idx || !idx.d || !idx.d.length) return null; let n = 0, mine = 0, b = 0;
    for (const t of trades) { if (t.market === 'US' || !(t.cost > 0)) continue; const i = at(idx.d, t.buy), j = at(idx.d, t.sell); if (i < 0 || j < i || !(idx.c[i] > 0)) continue; n++; mine += t.pnl; b += t.cost * (idx.c[j] / idx.c[i] - 1); }
    return n ? { n, mine, idx: b } : null;
  }
  function rvCurve(sales) { const m = new Map(); for (const s of sales) m.set(s.d, (m.get(s.d) || 0) + s.pnl); let c = 0; return [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([d, v]) => ({ d, v, cum: (c += v) })); }

  const at = (d, date) => { let lo = 0, hi = d.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (d[m] <= date) { k = m; lo = m + 1; } else hi = m - 1; } return k; };
  /* 손해 난 매매 한 건의 원인: 들고 있는 동안 종가 최고점이 산 값보다 얼마나 올랐었나 + 그동안 시장 + 판 뒤 20거래일
     data = 분할 보정 일봉 {d,c}, idx = 지수 {d,c}(없으면 생략). 가격은 일봉 안에서만 비교(기록한 매수가가 분할 전 값이어도 맞음) */
  const CAUSES = [['fast', '사자마자 하락', '들고 있는 동안 3%도 오르지 못함'], ['mid', '조금 오르다 하락', '3~10% 올랐다가 손해로 끝남'], ['give', '10% 넘게 벌다 반납', '10% 이상 이익이었는데 손해로 끝남'], ['none', '자료 없음', '일봉이 수집되지 않은 종목']];
  function rvCause(t, data, idx) {
    const none = { k: 'none' }; if (!data || !data.d || !data.d.length) return none;
    const i = at(data.d, t.buy), j = at(data.d, t.sell); if (i < 0 || j < i || data.d[i] !== t.buy) return none;
    let base = data.c[i]; const near = t.bp > 0 && Math.abs(Math.log(t.bp / base)) < 0.35; if (near) base = t.bp;
    let hi = base; for (let k = i; k <= j; k++) if (data.c[k] > hi) hi = data.c[k];
    const peak = hi / base - 1, out = { k: peak >= 0.1 ? 'give' : peak >= 0.03 ? 'mid' : 'fast', peak };
    const s = near && t.sp > 0 ? t.sp : data.c[j], e = Math.min(j + 20, data.c.length - 1);
    out.aft = e - j; if (e > j) { out.after = data.c[e] / s - 1; let h = 0; for (let k = j + 1; k <= e; k++) if (data.c[k] > h) h = data.c[k]; out.afterHi = h / s - 1; }
    if (idx && idx.d && idx.d.length) { const p = at(idx.d, t.buy), q = at(idx.d, t.sell); if (p >= 0 && q >= p && idx.c[p] > 0) out.mkt = idx.c[q] / idx.c[p] - 1; }
    return out;
  }
  /* ---- 규칙대로 했다면(내 매매만) ----
     산 날과 산 값은 그대로 두고, 그 전략의 매도 조건을 날마다 종가로 확인(앱의 매도 알림과 같은 exitSignalsAt) → 신호 다음 거래일 시가에 판 것으로 계산.
     매도 조건은 살 때 기록된 버전 → 종목에 붙인 전략 → 지금 전략 순으로 찾음 */
  function rvRuleCfg(state, st, lot) {
    const m = SM.lotMain(lot); if (!m) return null; const v = m.ver && state.cfgVers && state.cfgVers[m.ver]; if (v && v.cfg) return { cfg: v.cfg, src: 'ver' };
    const q = (st.strats || []).find((x) => x.id === m.id && x.cfg) || (state.strategies || []).find((x) => m.id && x.id === m.id && x.cfg); return q ? { cfg: q.cfg, src: 'now' } : null;
  }
  const hasExit = (cfg) => SM.exprLeaves(SM.exprOf(cfg.exits)).some((x) => SM.COND_DEFS[x.type] && SM.COND_DEFS[x.type].use !== 'entry');
  // lots: 같은 종목·같은 전략으로 산 순번 [{id,date,price,qty}] → Map(id → {date, px, why, open, near}) 또는 {err}
  function rvRuleExits(lots, data, cfg) {
    const out = new Map(); if (!data || !data.d || !data.d.length) { lots.forEach((l) => out.set(l.id, { err: 'data' })); return out; }
    const n = data.d.length, live = [];
    for (const l of lots) {
      const i = at(data.d, l.date); if (i < 0 || data.d[i] !== l.date) { out.set(l.id, { err: 'data' }); continue; }
      const near = l.price > 0 && Math.abs(Math.log(l.price / data.c[i])) < 0.35; /* 분할 전 가격으로 적힌 기록은 일봉 종가로 */
      live.push({ id: l.id, i, near, left: 1, sum: 0, parts: new Set(), l: { date: l.date, price: near ? l.price : data.c[i], qty: l.qty } });
    }
    if (!live.length) return out;
    for (let k = Math.min(...live.map((x) => x.i)) + 1; k < n && live.some((x) => x.left > 0); k++) {
      const on = live.filter((x) => x.left > 0 && x.i < k); if (!on.length) continue;
      let r = null; try { r = SM.exitSignalsAt(data, cfg, on.map((x) => x.l), k); } catch (e) { r = null; } if (!r || !r.signals.length) continue;
      const e = k + 1 < n ? k + 1 : k, px = k + 1 < n ? (data.o && data.o[e] > 0 ? data.o[e] : data.c[e]) : data.c[k];
      for (const x of on) {
        const hit = r.signals.filter((g) => g.lots === 'all' || g.lots.includes(x.l.date)), full = hit.find((g) => g.why !== '분할 익절'); let q = full ? x.left : 0;
        if (!full) for (const g of hit) { if (x.parts.has(g.text)) continue; x.parts.add(g.text); const m = /— ([\d.]+)%만/.exec(g.text); q += Math.min(x.left - q, (x.left - q) * (m ? Number(m[1]) / 100 : 0.5)); }
        if (!(q > 0)) continue; x.sum += q * px; x.left = x.left - q < 1e-6 ? 0 : x.left - q; if (!x.left) { x.date = data.d[e]; x.e = e; x.why = full ? full.why : '분할 익절'; }
      }
    }
    for (const x of live) out.set(x.id, x.left > 0 ? { open: true, date: data.d[n - 1], e: n - 1, px: x.sum + x.left * data.c[n - 1], why: '', near: x.near } : { open: false, date: x.date, e: x.e, px: x.sum, why: x.why, near: x.near });
    return out;
  }
  /* 실제 매도와 비교: diff = 규칙대로였을 때 손익 − 실제 손익(받은 돈에 가격 비율을 곱하므로 수수료·세금·환율이 같은 비율로 반영) */
  function rvRuleCmp(t, x, data) {
    if (!x || x.err) return { k: 'none', err: (x && x.err) || 'data' }; const j = at(data.d, t.sell), a = x.near && t.sp > 0 ? t.sp : data.c[j]; if (j < 0 || !(a > 0)) return { k: 'none', err: 'data' };
    if (data.d[data.d.length - 1] < t.sell) return { k: 'none', err: 'data' };
    const k = x.open || x.e > j + 1 ? (x.open && x.e <= j + 1 ? 'same' : 'early') : x.e < j - 1 ? 'late' : 'same', diff = k === 'same' ? 0 : (t.cost + t.pnl) * (x.px / a - 1);
    return { k, open: x.open, date: x.date, why: x.why, diff, pnl: t.pnl + diff, ret: t.cost > 0 ? (t.pnl + diff) / t.cost : 0, gap: x.e - j };
  }
  function rvRuleSum(rows) {
    const ok = rows.filter((r) => r.c && r.c.k !== 'none'), g = (k) => { const l = ok.filter((r) => r.c.k === k); return { k, n: l.length, plus: l.reduce((a, r) => a + Math.max(0, r.c.diff), 0), minus: l.reduce((a, r) => a - Math.min(0, r.c.diff), 0), up: l.filter((r) => r.c.diff > 0).length }; };
    const act = ok.reduce((a, r) => a + r.t.pnl, 0), diff = ok.reduce((a, r) => a + r.c.diff, 0), none = {}; rows.forEach((r) => { if (r.c && r.c.k === 'none') none[r.c.err] = (none[r.c.err] || 0) + 1; });
    return { n: ok.length, act, rule: act + diff, diff, early: g('early'), late: g('late'), same: g('same'), open: ok.filter((r) => r.c.open && r.c.k !== 'same').length, none };
  }
  // 손해 원인 합계: causes = Map(매매 → rvCause 결과)
  function rvCauseSum(losers, causes) {
    const total = losers.reduce((a, t) => a - t.pnl, 0), g = (k) => losers.filter((t) => (causes.get(t) || { k: 'none' }).k === k), c = (t) => causes.get(t) || {};
    return { total, n: losers.length, rows: CAUSES.map(([k, name, tip]) => { const l = g(k), s = l.reduce((a, t) => a - t.pnl, 0); return { k, name, tip, n: l.length, sum: s, share: total > 0 ? s / total : 0 }; }).filter((r) => r.n),
      mkt: losers.filter((t) => c(t).mkt <= -0.03).length, rebound: losers.filter((t) => c(t).afterHi >= 0.1).length, seen: losers.filter((t) => c(t).aft >= 20).length };
  }
  Object.assign(SM, { rvReal, rvPaper, rvAgg: agg, rvByStrat, rvBench, rvCurve, rvCause, rvCauseSum, rvRuleCfg, rvRuleHasExit: hasExit, rvRuleExits, rvRuleCmp, rvRuleSum, RV_CAUSES: CAUSES, RV_FEW: FEW, RV_OK: OK });
  if (typeof module !== 'undefined' && module.exports) module.exports = SM;
})(typeof self !== 'undefined' ? self : globalThis);
