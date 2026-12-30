/* paper-auto.js - 자동 가상매매(1단계: 실전 검증) 엔진 (DOM 없음 — 나중에 서버(Node)에서도 그대로 씀)
   원칙: 시작할 때 전략 설정을 고정하고, 하루씩 이어서 기록하며, 한 번 기록한 날은 다시 계산하지 않음.
   하루(D) 처리 = ① 어제 만든 주문을 D 시가로 체결(슬리피지·수수료·세금, 상한가 시작·거래정지·거래량 한도 반영)
                  ② D 종가로 매도·매수 신호를 계산해 D+1 주문을 만듦  ③ D 종가로 평가금 기록
   액면분할·병합: 신호는 보정된 시세로, 체결·평가는 그날 실제 가격으로 계산하고, 보유분은 분할일에 수량·매수가를 환산
   rule 2(v1.203부터 만든 계좌): 살 돈이 모자라면 날짜+종목코드로 정해지는 추첨 순서로 주문(목록 순서·종목 크기에 치우치지 않고, 다시 계산해도 같음). wide: 넓은 종목(약 350개)으로 서버만 계산
   slots(v1.219, 0 = 예전 방식): 자금 배분 계좌. 추천의 ‘살 금액 자동으로 정하기’(core.js allocOf · backtest.js buildOrderSheet)와 같은 규칙 — 한 종목 = 한 칸(추가 매수 없음), 한 칸 = 그날 종가 평가금 ÷ 칸 수, 전략의 매수 수량은 쓰지 않음 */
(function (root) {
  'use strict';
  const SM = (root.SM = root.SM || {});
  const PA_MAX = 15, MIX_MAX = 5, EQ_MAX = 1000, FILL_MAX = 1500, VOL_CAP = 0.01, LIMIT_UP = 0.295;
  const n0 = (v, d) => { const x = Number(v); return Number.isFinite(x) ? x : d; };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const ratesFor = (settings) => (SM.ratesOf ? SM.ratesOf(settings, 'KR') : { buyFee: 0.015, sellFee: 0.015, sellTax: 0.2 });
  const ymd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

  // 새 가상 계좌. o: {sid, name, cfg, start(첫 신호를 볼 날짜 = 보통 마지막 수집일), cash(시작 자금), per(종목당 한도), slots(자금 배분 칸 수, 0 = 안 씀), slip(%)}
  const slotsOf = (a) => { const n = Math.round(n0(a && a.slots, 0)); return n > 0 ? Math.min(50, Math.max(3, n)) : 0; };
  /* 균형형(v1.252): 섞은 계좌의 손실을 줄이는 두 규칙. ① 시장 조건이 있는 전략(상승장 전략)은 코스피·코스닥이 둘 다 120일선 위일 때만 새로 삼 ② 시장 조건 없이도 사는 전략(하락 매수)은 합쳐서 전체 칸의 30%까지만.
     ①은 전략 설정에 조건을 덧붙여 고정하므로 신호·쉬는 이유·백테스트가 따로 손댈 것 없이 같음. 원래 설정 버전은 src에 남김 */
  const BAL_MA = 120, BAL_CAP = 0.3, sidesOf = (c) => [c && c.entries, ...((c && c.rules) || [])].filter(Boolean);
  const hasMkt = (x) => { const e = SM.exprOf(x); return e.op !== 'OR' && e.items.some((c) => c.type === 'mkt' && c.dir === 'above'); };
  const balGated = (cfg) => { const s = sidesOf(cfg); return s.length > 0 && s.every(hasMkt); };
  function balGate(cfg) {
    const c = clone(cfg);
    for (const x of sidesOf(c)) { const e = clone(SM.exprOf(x)); for (const idx of ['KOSPI', 'KOSDAQ']) if (!e.items.some((q) => q.type === 'mkt' && q.idx === idx && q.ma === 'sma' && q.n === BAL_MA && q.dir === 'above')) e.items.push({ type: 'mkt', idx, ma: 'sma', n: BAL_MA, dir: 'above' }); x.expr = e; x.conds = SM.exprLeaves(e); }
    return c;
  }
  const balCap = (slots) => Math.max(1, Math.round(slots * BAL_CAP)), balSids = (a) => new Set(a && a.bal && a.mix ? a.mix.filter((m) => !m.flt).map((m) => m.sid) : []);
  function paNew(o) {
    const slots = slotsOf(o), cash = n0(o.cash, 10000000);
    const strip = (c) => { c = clone(c || {}); delete c.from; delete c.to; return c; }, vOf = (c) => (SM.cfgVer ? SM.cfgVer(c) : '');
    /* 섞은 계좌: 여러 전략이 한 자금(칸)을 나눠 씀. o.mix = [{sid, name, cfg}] 2~MIX_MAX개. 자금 배분(slots)에서만 */
    const mix = slots && Array.isArray(o.mix) && o.mix.length > 1 ? o.mix.slice(0, MIX_MAX).map((m) => { const c0 = strip(m.cfg), flt = !!o.bal && balGated(c0), c = flt ? balGate(c0) : c0; return Object.assign({ sid: String(m.sid), name: String(m.name || '전략').slice(0, 80), cfg: c, ver: vOf(c) }, flt ? { flt: 1, src: vOf(c0) } : {}); }) : null;
    const bal = !!(mix && o.bal && mix.some((m) => m.flt)); if (bal) mix.sort((x, y) => (y.flt || 0) - (x.flt || 0)); /* 같은 종목에 신호가 겹치면 상승장 전략으로 삼 */
    const cfg = mix ? mix[0].cfg : strip(o.cfg); if (mix) o = Object.assign({}, o, { sid: 'mix:' + mix.map((m) => m.sid).join('+') });
    return Object.assign(mix ? { mix } : {}, bal ? { bal: { cap: balCap(slots) } } : {}, { id: o.id || 'pa' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), sid: String(o.sid || ''), name: String(o.name || '전략').slice(0, 80), ver: mix ? vOf({ mix: mix.map((m) => m.cfg) }) : vOf(cfg), cfg,
      start: String(o.start || ''), createdAt: Date.now(), cash0: cash, cash, per: slots ? Math.floor(cash / slots) : Math.max(0, n0(o.per, 2000000)), slots, /* 배분 계좌의 per = 시작할 때 한 칸 금액(참고용) */ slip: Math.max(0, n0(o.slip, 0.2)), rule: n0(o.rule, 3), wide: !!o.wide,
      last: '', pos: {}, pend: [], fills: [], eq: [], skipped: 0 });
  }
  /* 계산 기준(rule): 1 = 목록 순서로 삼 · 2 = 추첨 순서 · 3 = 추가 매수 규칙(cfg.rules)만 맞아도 새로 삼(백테스트·후보와 같게, v1.228).
     2로 만든 계좌라도 아직 아무것도 사지 않았고 추가 규칙이 있으면 3으로 봄(지난 기록이 바뀌지 않음) */
  const hasExtra = (c) => !!(c && Array.isArray(c.rules) && c.rules.length);
  const ruleOf = (a) => (a.rule === 2 && hasExtra(a.cfg) && !(a.fills || []).length && !(a.pend || []).length && !Object.keys(a.pos || {}).length ? 3 : a.rule || 1);
  const newSig = (sigs) => sigs.reduce((m, x) => (!m || n0(x.qty, 0) > n0(m.qty, 0) ? x : m), null); /* 새로 살 신호: 기본·추가 규칙 중 하나라도 맞으면 삼, 여럿이면 수량이 큰 쪽(백테스트와 같음). 가상 계좌·모의 주문·텔레그램 후보 공용 */
  const stratsOf = (a) => (a.mix && a.mix.length ? a.mix : [{ sid: '', name: a.name, cfg: a.cfg }]);
  /* 계좌의 시장 조건: 전략마다 보고 하나라도 살 수 있으면 열림. on = 지금 살 수 있는 전략 수, of = 전략 수 */
  function gateOfAcct(a, date) {
    if (!SM.marketGate) return null; const old = ruleOf(a) < 3, gs = stratsOf(a).map((s) => SM.marketGate(old && hasExtra(s.cfg) ? Object.assign({}, s.cfg, { rules: [] }) : s.cfg, date)); if (gs.every((g) => !g)) return null;
    const on = gs.filter((g) => !g || g.ok).length, part = on > 0 && gs.some((g) => g && (!g.ok || g.part)), m = new Map(); for (const g of gs) for (const x of (g && g.shut) || []) m.set([x.idx, x.type, x.n, x.dir].join(), x);
    return { ok: on > 0, part, on, of: gs.length, date: gs.reduce((d, g) => (g && g.date > d ? g.date : d), ''), shut: on > 0 && !part ? [] : [...m.values()].sort((x, y) => Math.abs(gs.length > 1 ? x.need : y.need) - Math.abs(gs.length > 1 ? y.need : x.need)) }; /* 섞은 계좌는 가장 먼저 열릴 조건부터 */
  }
  const posQty = (p) => (p && p.lots ? p.lots.reduce((a, l) => a + l.qty, 0) : 0);
  const posCost = (p) => (p && p.lots ? p.lots.reduce((a, l) => a + l.qty * l.price + (l.fee || 0), 0) : 0);
  const idxAt = (d, date) => { let lo = 0, hi = d.d.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (d.d[m] === date) return m; if (d.d[m] < date) lo = m + 1; else hi = m - 1; } return -1; };
  const closeOn = (d, date) => { let k = -1; for (let j = d.d.length - 1; j >= 0; j--) if (d.d[j] <= date) { k = j; break; } return k >= 0 ? d.c[k] : null; };
  // 분할 보정 자료(한 번만 계산해 둠): a = 보정된 시세(신호용), ev = 분할 [{date, factor}], m[i] = 그날 실제 가격 ÷ 보정 가격(분할이 없으면 null)
  const VC = new WeakMap();
  function viewOf(d) {
    let v = VC.get(d); if (v && v.n === d.d.length) return v;
    const r = SM.adjustSplits ? SM.adjustSplits(d) : { data: d, events: [] }, ev = r.events || []; let m = null;
    if (ev.length) { m = new Array(d.d.length).fill(1); for (const e of ev) for (let i = 0; i < d.d.length && d.d[i] < e.date; i++) m[i] *= e.factor; }
    v = { n: d.d.length, a: r.data, ev, m }; VC.set(d, v); return v;
  }
  const mAt = (v, i) => (v.m ? v.m[i] : 1);
  /* i일 신호용 시세: 그날까지 일어난 분할만 반영(그 뒤 분할까지 반영하면 ‘거래량 N주 이상’ 같은 조건이 미래를 보게 됨) */
  function sigData(v, i) {
    const m = mAt(v, i); if (m === 1) return v.a; const c = v.sc || (v.sc = new Map()); let o = c.get(m); if (o) return o;
    o = Object.assign({}, v.a); const sc = (a, f) => a.map((x) => (x == null ? x : x * f));
    for (const k of ['o', 'h', 'l', 'c']) o[k] = sc(v.a[k], m); for (const k of ['v'].concat(v.a.flowUnit !== 'krw' ? ['frgn', 'inst', 'indiv'] : [])) if (v.a[k]) o[k] = sc(v.a[k], 1 / m);
    c.set(m, o); return o;
  }
  const rawAt = (d, v, k, i) => (d.splitAdjusted ? d[k][i] * mAt(v, i) : d[k][i]); /* 그날 실제로 거래된 가격 */
  const rawOn = (d, date) => { for (let j = d.d.length - 1; j >= 0; j--) if (d.d[j] <= date) return { date: d.d[j], c: rawAt(d, viewOf(d), 'c', j) }; return null; };
  const facOf = (v, from, to) => v.ev.reduce((f, e) => (e.date > from && e.date <= to ? f * e.factor : f), 1); /* from 다음 날 ~ to 사이의 분할 비율(1주 → f주) */
  /* 추첨 순서(날짜+종목코드 → 0~1, 언제 어디서 계산해도 같은 값). 거래대금 순으로 하면 물타기 전략이 -33%, 작은 순이면 +28%로 갈려(120거래일·351종목) 순서가 숨은 전략이 되므로 중립인 추첨을 씀 */
  function drawOf(date, code) { let x = 2166136261; const t = date + '|' + code; for (let i = 0; i < t.length; i++) { x ^= t.charCodeAt(i); x = Math.imul(x, 16777619); } x ^= x >>> 15; x = Math.imul(x, 2246822507); x ^= x >>> 13; x = Math.imul(x, 3266489909); x ^= x >>> 16; return (x >>> 0) / 4294967296; }
  /* 보유분을 D일 기준 수량·가격으로 환산. 수집 자료가 나중에 통째로 수정주가로 바뀐 경우(기록해 둔 종가와 25% 넘게 다름)도 맞춤. 1주 미만은 그날 종가로 현금 처리 */
  function splitPos(acct, code, p, d, i, D) {
    const v = viewOf(d), from = p.at || acct.last || (p.lots[0] && p.lots[0].date) || D; let f = 1;
    if (p.at && p.rc > 0) { const k = idxAt(d, p.at), c = k >= 0 ? rawAt(d, v, 'c', k) : 0; if (c > 0 && Math.abs(Math.log(p.rc / c)) > 0.25) f = p.rc / c; }
    f *= facOf(v, from, D); if (Math.abs(f - 1) < 1e-9) return;
    const px = rawAt(d, v, 'c', i), q0 = posQty(p);
    for (const l of p.lots) { const q1 = l.qty * f, q = Math.floor(q1 + 1e-6); if (q1 - q > 1e-6) acct.cash += (q1 - q) * px; l.fee = (l.fee || 0) * (q1 > 0 ? q / q1 : 0); l.qty = q; l.price /= f; }
    p.lots = p.lots.filter((l) => l.qty > 0); p.at = D; p.rc = px;
    acct.fills.push({ d: D, sd: D, code, name: p.name || code, side: 'X', st: 'split', qty: posQty(p), px: null, why: '', note: `${f > 1 ? '액면분할' : '병합'} 반영: ${q0}주 → ${posQty(p)}주` });
    if (!p.lots.length) delete acct.pos[code];
  }
  // 처리할 마지막 날: 종목 대부분(80%)이 그날까지 수집된 날(수집이 반쯤 된 날을 처리해 ‘거래정지’로 잘못 보는 것 방지)
  function paEndDate(univ) {
    const ls = [...univ.values()].map((d) => d && d.d && d.d[d.d.length - 1]).filter(Boolean).sort(); if (!ls.length) return '';
    return ls[Math.floor((ls.length - 1) * 0.2)];
  }
  // 그날 수급이 들어왔는지: 그날 시세가 있고 수급 열이 있는 종목의 80% 이상에 값이 있으면 true(수급 자료가 아예 없으면 판단하지 않고 true)
  function flowIn(univ, D) {
    let n = 0, k = 0; for (const d of univ.values()) { const f = d && (d.frgn || d.inst); if (!f) continue; const i = idxAt(d, D); if (i < 0) continue; n++; if (f[i] != null) k++; }
    return !n || k >= n * 0.8;
  }
  // 확정된 마지막 날: 마지막 전체 수집(at)이 그날 18:00 뒤이고 그날 수급까지 들어온 날(처리한 날은 고치지 않으므로). 네이버 수급은 20:20~20:50 사이에 올라옴
  // 다음 날 06:00 뒤 수집에도 수급이 없으면 더 기다리지 않고 확정(수급 자료가 끊겨도 알림·계좌가 멈추지 않게)
  function paSettled(univ, at) {
    let end = paEndDate(univ); const t = Date.parse(at || ''); if (!end || !Number.isFinite(t)) return end;
    const ok = (D) => { const z = Date.parse(D + 'T00:00:00+09:00'), H = 3600000; return t >= z + 30 * H || (t >= z + 18 * H && flowIn(univ, D)); };
    if (ok(end)) return end;
    const cal = [...new Set([...univ.values()].flatMap((d) => ((d && d.d) || []).slice(-15)))].filter((x) => x < end).sort();
    while (cal.length) { end = cal.pop(); if (ok(end)) return end; } return '';
  }
  // 화면의 ‘자료 현황’: 시세·수급이 며칠 것까지 들어왔는지. closed = 장이 끝난 가장 최근 평일(D.closedDay), at = 마지막 전체 수집 시각
  // state: ok(다 들어옴) / flow(시세는 최신, 그날 수급 대기) / old(시세가 아직 지난 거래일). 휴일은 그날 18:00 뒤에 수집했는데도 시세가 없으면 휴장으로 봄
  function dataStatus(univ, closed, at) {
    const px = paEndDate(univ); if (!px) return { px: '', flow: '', state: 'none', late: 0, n: 0 };
    const ds = [...univ.values()].filter((d) => d && d.d && d.d.length), has = ds.some((d) => d.frgn || d.inst), late = ds.filter((d) => d.d[d.d.length - 1] < px).length;
    const cal = has ? [...new Set(ds.flatMap((d) => d.d.slice(-15)))].filter((x) => x <= px).sort().reverse() : [], flow = cal.find((D) => flowIn(univ, D)) || '';
    const off = closed && px < closed && Date.parse(at || '') >= Date.parse(closed + 'T18:00:00+09:00');
    return { px, flow, state: closed && px < closed && !off ? 'old' : has && flow < px ? 'flow' : 'ok', late, n: ds.length };
  }
  // 내릴수록 금액을 늘려 사는데(증가 배수 > 1) 손절 조건이 없는 전략인지 → 매수 후보에서 느낌표로 알림
  const STOPS = ['sl', 'trail', 'atrStop', 'atrTrail'];
  function riskyAvgDown(cfg) {
    if (!cfg || Number(cfg.maxLots) === 1 || !(Number(cfg.growth) > 1 || (cfg.rules || []).some((r) => Number(r.growth) > 1))) return false;
    return !SM.exprLeaves(SM.exprOf(cfg.exits)).some((x) => STOPS.includes(x.type) || (x.type === 'avgPct' && x.dir === 'down'));
  }
  /* 거래 끊김(거래정지·상장폐지·합병): 마지막 거래일 뒤로 시장이 열린 날 수. IDLE_WARN 넘으면 표시, IDLE_OUT 넘으면 마지막 가격으로 정리하고 칸을 비움.
     시세 자료가 아예 없는 종목(파일을 못 읽은 경우 등)은 표시만 하고 정리하지 않음. 거래 없는 날은 시세를 읽을 때 이미 빠져 있음 */
  const IDLE_WARN = 5, IDLE_OUT = 20, calMemo = new WeakMap();
  const calOf = (univ, D) => { let c = calMemo.get(univ); if (!c || c.n !== univ.size || !(c.a[c.a.length - 1] >= D)) { const s = new Set(); for (const d of univ.values()) for (const x of (d && d.d) || []) s.add(x); c = { n: univ.size, a: [...s].sort() }; calMemo.set(univ, c); } return c.a; };
  function idleOf(univ, code, p, D) {
    const d = univ.get(code); if (d && idxAt(d, D) >= 0) return { n: 0, d: D, has: true }; const q = d ? rawOn(d, D) : null, from = (q && q.date) || p.at || (p.lots[0] && p.lots[0].date) || D;
    let n = 0; const a = calOf(univ, D); for (let j = a.length - 1; j >= 0 && a[j] > from; j--) if (a[j] <= D) n++; return { n, d: from, has: !!q, c: q ? q.c : 0 };
  }
  /* 보유분의 D일 종가 평가액(mark: 종가를 기록해 둠) */
  function valueOn(acct, univ, D, mark) {
    let mv = 0; for (const [code, p] of Object.entries(acct.pos)) { const d = univ.get(code), c = d ? rawOn(d, D) : null; if (mark && c && c.c > 0) { p.at = c.date; p.rc = c.c; } mv += posQty(p) * ((c && c.c) || p.rc || (p.lots[0] ? p.lots[0].price : 0)); } return mv;
  }
  /* 매도 체결을 순번에 반영. take = [[매수일, 수량, 일부만이면 1]](없으면 먼저 산 순번부터), sf = 주문 뒤 액면분할 비율, on(순번, 수량) = 빼기 직전에 부름. 뺀 수량을 돌려줌 */
  function takeLots(p, q, take, sf, on) {
    let left = q; const sub = (l, n) => { n = Math.min(n, left, l.qty); if (!(n > 0)) return 0; if (on) on(l, n); l.qty -= n; left -= n; return n; };
    if (take) for (const [date, tq, part] of take) for (const l of p.lots) { if (l.date !== date) continue; if (sub(l, Math.floor(tq * (sf || 1) + 1e-6)) && part && l.qty > 0) l.partDone = true; break; }
    else for (const l of p.lots) sub(l, l.qty);
    p.lots = p.lots.filter((l) => l.qty > 0); return q - left;
  }
  /* D일 종가로 다음 거래일 주문 만들기. 가상 계좌와 모의 자동 주문(tools/bot.js)이 같은 함수를 써서 수량이 같음.
     acct: {cfg, cash, pos, slots, per, slip, rule}, opt.strats = [{sid, cfg}](여러 전략이 한 자금을 쓸 때). 반환 {orders, slotAmt, free, skipped, dear} */
  function paPlan(acct, univ, D, settings, opt) {
    opt = opt || {}; const slots = slotsOf(acct), rates = ratesFor(settings), slip = n0(acct.slip, 0) / 100, strats = opt.strats || stratsOf(acct), extra = ruleOf(acct) >= 3, orders = [], nm = (code) => (opt.names && opt.names.get(code)) || code; let skipped = 0, dear = 0, capped = 0;
    const selling = new Set(); let budget = acct.cash;
    for (const [code, p] of Object.entries(acct.pos)) {
      const d = univ.get(code), i = d ? idxAt(d, D) : -1; if (i < 0) continue; const v = viewOf(d), sv = strats.find((x) => p.sid && x.sid === p.sid) || strats[0]; if (!sv) continue; const lots = p.lots.map((l) => ({ date: l.date, qty: l.qty, price: l.price, partDone: l.partDone }));
      let sg = null; try { sg = SM.exitSignalsAt(sigData(v, i), sv.cfg, lots, i); } catch (e) { sg = null; }
      if (!sg || !sg.signals || !sg.signals.length) continue;
      const sl = SM.sellQtyOf(sg, lots), q = sl.qty; if (!(q > 0)) continue;
      const od = { d: D, code, name: p.name, side: 'S', qty: q, why: [...new Set(sg.signals.map((x) => x.why))].join(' · ') }; if (sl.take.some((t) => t[2]) || sl.take.length < p.lots.length) od.take = sl.take; /* 순번 일부만 팔 때: 어느 순번을 몇 주 */ if (p.sid) od.sid = p.sid; orders.push(od); if (q >= posQty(p)) selling.add(code);
      budget += q * rawAt(d, v, 'c', i) * (1 - slip) * (1 - (rates.sellFee + rates.sellTax) / 100);
    }
    /* 자금 배분: 한 칸 = 오늘 종가 평가금 ÷ 칸 수, 빈 칸 = 칸 수 − 내일도 들고 있을 종목 */
    const slotAmt = slots ? Math.floor(Math.round(acct.cash + valueOn(acct, univ, D)) / slots) : 0; let free = slots ? slots - Object.keys(acct.pos).filter((c) => !selling.has(c)).length : 0;
    /* 균형형: 하락 매수 전략이 더 살 수 있는 칸(내일도 들고 있을 종목은 뺌) */
    const capS = opt.strats ? new Set() : balSids(acct); let capLeft = capS.size ? acct.bal.cap - Object.entries(acct.pos).filter(([c, p]) => !selling.has(c) && capS.has(p.sid)).length : Infinity;
    const cands = [], seen = new Set();
    for (const { sid, cfg } of strats) { const maxLots = Math.max(0, Math.floor(n0(cfg.maxLots, 0)));
    for (const [code, d] of univ) {
      if (selling.has(code) || seen.has(code)) continue; const i = idxAt(d, D); if (i < 0 || !(d.c[i] > 0)) continue; const v = viewOf(d);
      const p = acct.pos[code], held = posQty(p) > 0;
      if (held && (slots || (sid && p.sid && p.sid !== sid))) continue; /* 한 종목 한 칸 · 다른 전략이 든 종목은 건드리지 않음 */
      if (held && maxLots && p.lots.length >= maxLots) continue;
      const put = (x) => { seen.add(code); if (sid) x.od.sid = sid; cands.push(x); };
      let sigs = []; try { sigs = SM.entrySignalsAt(sigData(v, i), cfg, i); } catch (e) { sigs = []; }
      const s = !held && extra ? newSig(sigs) : sigs.find((x) => (held ? x.rule > 0 : x.rule === 0));
      if (!s) continue; // 새로 사기 = 기본 매수 조건(기준 3부터는 추가 규칙도), 보유 중 = 추가 매수 규칙
      if (slots) { const c = rawAt(d, v, 'c', i), q = Math.floor(slotAmt / c); if (!(q > 0)) { dear++; continue; } put({ val: drawOf(D, code), od: { d: D, code, name: nm(code), side: 'B', qty: q, px: c, why: (s.why || []).map((x) => x.type).join('+') || '매수 조건' } }); continue; }
      const c = rawAt(d, v, 'c', i), amt0 = cfg.qtyMode === 'amount' ? n0(s.qty, 0) : n0(s.qty, 0) * c, room = acct.per > 0 ? acct.per - posCost(p) : Infinity, q = Math.floor(Math.min(amt0, room) / c);
      if (!(q > 0)) continue;
      put({ val: drawOf(D, code), od: { d: D, code, name: nm(code), side: 'B', qty: q, px: c, why: (s.why || []).map((x) => x.type).join('+') || '매수 조건' } });
    } }
    if (acct.rule >= 2) { /* 추첨 순서로, 쓸 수 있는 돈(현금 + 내일 팔 금액)까지만 주문. 못 넣은 신호는 개수만 셈 */
      cands.sort((x, y) => y.val - x.val || (x.od.code < y.od.code ? -1 : 1));
      for (const { od } of cands) { const cp = capS.has(od.sid); if (cp && capLeft < 1) { capped++; continue; } const unit = od.px * (1 + slip) * (1 + rates.buyFee / 100), q = Math.min(od.qty, Math.floor(budget / unit)); if (!(q > 0) || (slots && (free < 1 || (q < od.qty && q * od.px < slotAmt / 2)))) { skipped++; continue; } od.qty = q; budget -= q * unit; free--; if (cp) capLeft--; orders.push(od); }
    } else for (const { od } of cands) orders.push(od);
    return { orders, slotAmt, free, skipped, dear, capped };
  }
  // 계좌를 end 날짜까지 이어서 처리. univ: Map(code → {d,o,h,l,c,v}), names: Map(code → 이름)(선택). 처리한 날 수를 돌려줌
  function paStep(acct, univ, settings, opt) {
    opt = opt || {}; const end = opt.end || paEndDate(univ); if (!end || !acct || !acct.cfg) return 0;
    { const nr = ruleOf(acct); if (nr !== acct.rule && acct.rule === 2 && acct.last && acct.last === acct.start && acct.eq.length === 1) { acct.last = ''; acct.eq = []; } /* 첫날만 처리한 계좌는 첫날부터 새 기준으로(아직 산 것이 없어 바뀌는 기록 없음) */ acct.rule = nr; }
    const slots = slotsOf(acct), rates = ratesFor(settings), slip = n0(acct.slip, 0) / 100;
    const cal = new Set(); for (const d of univ.values()) for (const x of (d && d.d) || []) if (x >= acct.start && x > (acct.last || '') && x <= end) cal.add(x);
    const days = [...cal].sort(); if (!days.length) return 0;
    const nm = (code) => (opt.names && opt.names.get(code)) || code;
    const sellPos = (p, q, px, take, sf, base) => { /* 매도 체결 기록: 현금·순번·손익 */
      const fee = q * px * rates.sellFee / 100, tax = q * px * rates.sellTax / 100; let basis = 0;
      takeLots(p, q, take, sf, (l, t) => { const fr = t / l.qty; basis += t * l.price + (l.fee || 0) * fr; l.fee = (l.fee || 0) * (1 - fr); });
      if (!p.lots.length) delete acct.pos[base.code];
      const pnl = q * px - fee - tax - basis; acct.cash += q * px - fee - tax;
      acct.fills.push(Object.assign(base, { st: 'ok', qty: q, px, fee, tax, pnl, ret: basis > 0 ? pnl / basis : null }));
    };
    for (const D of days) {
      // ⓪ 보유분 액면분할 반영
      for (const [code, p] of Object.entries(acct.pos)) { const d = univ.get(code), i = d ? idxAt(d, D) : -1; if (i >= 0) splitPos(acct, code, p, d, i, D); }
      // ① 어제 주문 체결(D 시가)
      for (const od of acct.pend || []) {
        const d = univ.get(od.code), i = d ? idxAt(d, D) : -1, base = { d: D, sd: od.d, code: od.code, name: od.name || nm(od.code), side: od.side, why: od.why || '' }; if (od.sid) base.sid = od.sid;
        if (i < 0 || !(d.o[i] > 0)) { acct.fills.push(Object.assign(base, { st: 'cancel', note: '그날 시세 없음(거래정지?)', qty: od.qty })); continue; }
        const v = viewOf(d), o = rawAt(d, v, 'o', i), p = acct.pos[od.code], sf = facOf(v, od.d, D); if (sf !== 1) od.qty = Math.floor(od.qty * sf + 1e-6);
        if (od.side === 'B') {
          if (slots && !p && Object.keys(acct.pos).length >= slots) { acct.fills.push(Object.assign(base, { st: 'cancel', note: '빈 칸 없음(팔려던 종목을 못 팖)', qty: od.qty })); continue; }
          const pc = i > 0 ? v.a.c[i - 1] : 0; if (pc > 0 && v.a.o[i] >= pc * (1 + LIMIT_UP)) { acct.fills.push(Object.assign(base, { st: 'cancel', note: '상한가로 시작(매수 불가)', qty: od.qty })); continue; }
          const px = o * (1 + slip), unit = px * (1 + rates.buyFee / 100), room = !slots && acct.per > 0 ? acct.per - posCost(p) : Infinity;
          let q = Math.floor(n0(od.qty, 0)); const vol = d.v ? v.a.v[i] / mAt(v, i) : 0, vc = vol > 0 ? Math.floor(vol * VOL_CAP) : Infinity; let note = '';
          if (q > vc) { q = vc; note = '거래량 1%로 줄임'; }
          const qc = Math.floor(Math.min(acct.cash, room) / unit); if (q > qc) { q = qc; note = note || '자금·종목 한도로 줄임'; }
          if (!(q > 0)) { acct.fills.push(Object.assign(base, { st: 'cancel', note: '자금·한도 부족', qty: od.qty })); continue; }
          const fee = q * px * rates.buyFee / 100; acct.cash -= q * px + fee;
          const pp = acct.pos[od.code] || (acct.pos[od.code] = { name: base.name, lots: [] }); if (od.sid && !pp.sid) pp.sid = od.sid; pp.lots.push({ date: D, qty: q, price: px, fee });
          acct.fills.push(Object.assign(base, { st: 'ok', qty: q, px, fee, note }));
        } else {
          const have = posQty(p), q = Math.min(Math.floor(n0(od.qty, 0)), have); if (!(q > 0)) { acct.fills.push(Object.assign(base, { st: 'cancel', note: '보유 없음', qty: od.qty })); continue; }
          sellPos(p, q, o * (1 - slip), od.take, sf, base);
        }
      }
      // ①-2 거래가 끊긴 보유분: 표시하고, 오래되면 마지막 가격으로 정리(칸을 비움)
      for (const [code, p] of Object.entries(acct.pos)) {
        const x = idleOf(univ, code, p, D); if (x.n <= IDLE_WARN) { delete p.idle; continue; } p.idle = { n: x.n, d: x.d };
        if (x.n > IDLE_OUT && x.has && x.c > 0) { const base = { d: D, sd: D, code, name: p.name || nm(code), side: 'S', why: '거래 끊김 정리', note: `마지막 거래 ${x.d} 가격`, dead: 1 }; if (p.sid) base.sid = p.sid; sellPos(p, posQty(p), x.c, null, 1, base); }
      }
      // ② D 종가로 다음 날 주문 만들기: 매도(보유분) 먼저, 그다음 매수
      const pl = paPlan(acct, univ, D, settings, opt); acct.pend = pl.orders; if (pl.capped) acct.capped = (acct.capped || 0) + pl.capped; if (pl.dear) acct.dear = (acct.dear || 0) + pl.dear; if (pl.skipped) acct.skipped = (acct.skipped || 0) + pl.skipped;
      // ③ 평가금
      const mv = valueOn(acct, univ, D, true);
      acct.eq.push([D, Math.round(acct.cash + mv)]); acct.last = D;
    }
    if (acct.eq.length > EQ_MAX) acct.eq.splice(0, acct.eq.length - EQ_MAX);
    if (acct.fills.length > FILL_MAX) { /* 오래된 체결은 지우되 성적(횟수·승패·손익)은 agg에 누적해 요약·점검표가 그대로 맞게 */
      const cut = acct.fills.splice(0, acct.fills.length - FILL_MAX), g = acct.agg || (acct.agg = { nw: 0, nl: 0, ws: 0, ls: 0, b: 0, c: 0 });
      for (const f of cut) { if (f.dead) g.x = n0(g.x, 0) + 1; if (f.st === 'ok' && f.side === 'S' && Number.isFinite(f.pnl)) { if (f.pnl > 0) { g.nw++; g.ws += f.pnl; } else { g.nl++; g.ls += f.pnl; } } else if (f.st === 'ok' && f.side === 'B') g.b++; else if (f.st === 'cancel') g.c++; }
    }
    return days.length;
  }
  const aggOf = (a) => { const g = (a && a.agg) || {}, v = (k) => (Number.isFinite(g[k]) ? g[k] : 0); return { nw: v('nw'), nl: v('nl'), ws: v('ws'), ls: v('ls'), b: v('b'), c: v('c'), x: v('x') }; };
  // 요약: 평가금·수익률·최대 낙폭·매매 횟수·승률·보유 종목
  function paSummary(acct, univ) {
    const eq = acct.eq || [], lastEq = eq.length ? eq[eq.length - 1][1] : acct.cash0; let pk = acct.cash0, mdd = 0;
    for (const [, v] of eq) { pk = Math.max(pk, v); mdd = Math.min(mdd, v / pk - 1); }
    const sells = (acct.fills || []).filter((f) => f.st === 'ok' && f.side === 'S'), buys = (acct.fills || []).filter((f) => f.st === 'ok' && f.side === 'B'), cancels = (acct.fills || []).filter((f) => f.st === 'cancel');
    const pos = Object.entries(acct.pos || {}).map(([code, p]) => { const q = posQty(p), cost = posCost(p), d = univ && univ.get(code), c = p.rc > 0 ? p.rc : d && acct.last ? closeOn(d, acct.last) : null; return { code, name: p.name || code, qty: q, avg: q ? cost / q : 0, close: c, ret: c && cost ? (q * c) / cost - 1 : null, since: p.lots[0] && p.lots[0].date, idle: p.idle || null }; });
    const g = aggOf(acct), nS = sells.length + g.nw + g.nl, nW = sells.filter((f) => f.pnl > 0).length + g.nw;
    return { equity: lastEq, ret: lastEq / acct.cash0 - 1, mdd, days: eq.length, buys: buys.length + g.b, sells: nS, wins: nW, winRate: nS ? nW / nS : null, slots: slotsOf(acct), slotAmt: slotsOf(acct) ? Math.floor(lastEq / slotsOf(acct)) : 0, realized: sells.reduce((a, f) => a + (f.pnl || 0), 0) + g.ws + g.ls, cancels: cancels.length + g.c, dead: sells.filter((f) => f.dead).length + g.x, pos, pend: (acct.pend || []).slice() };
  }
  /* 지금 왜 새로 사지 않는지(‘쉬는 중’과 ‘멈춤’ 구분). opt: {end: 처리돼 있어야 할 마지막 날, cal: 거래일 목록}
     k: new(첫 처리 전) / late(n거래일 밀림) / order(살 주문 있음) / mkt(시장 조건 대기) / full(빈 칸 없음) / cash(현금 부족) / none(맞는 종목 없음). bad = 정상 대기가 아님(2거래일 이상 처리 안 됨) */
  function paWait(acct, opt) {
    opt = opt || {}; const last = acct.last || '', end = opt.end || '', cal = opt.cal || [], n = end ? cal.filter((x) => (last ? x > last : x >= acct.start) && x <= end).length : 0, gate = gateOfAcct(acct, last || end || acct.start);
    const r = (k, o) => Object.assign({ k, n, bad: false, gate }, o); if (!last) return r('new', { bad: n >= 2 }); if (n) return r('late', { bad: n >= 2 });
    const b = (acct.pend || []).filter((o) => o.side === 'B').length, slots = slotsOf(acct), sell = new Set((acct.pend || []).filter((o) => o.side === 'S').map((o) => o.code)); if (b) return r('order', { b });
    if (gate && !gate.ok) return r('mkt');
    if (slots && Object.keys(acct.pos).filter((c) => !sell.has(c)).length >= slots) return r('full');
    const eq = acct.eq && acct.eq.length ? acct.eq[acct.eq.length - 1][1] : acct.cash0; if (acct.cash < (slots ? eq / slots / 2 : eq * 0.05)) return r('cash');
    return r('none');
  }
  // ‘같은 기간 백테스트’(앱 버튼·서버 공용): 종목 하나 결과, 그리고 계좌 하나로 합치기(살 순서는 계좌와 같은 기준)
  const paBtItems = (acct, code, d, name, settings) => stratsOf(acct).map((s) => { const it = paBtItem(acct, code, d, name, settings, s.cfg); if (it && acct.mix) it.src = s.sid; return it; }).filter(Boolean); /* 섞은 계좌는 전략마다 하나씩 */
  function paBtItem(acct, code, d, name, settings, cfg) {
    const big = { qtyMode: 'amount', qty: Math.max(1e9, acct.cash0), growth: 1, maxLots: 1 }; cfg = cfg || acct.cfg;
    const a = viewOf(d).a; let res = null; try { res = SM.runBacktest(a, Object.assign(clone(cfg), slotsOf(acct) ? Object.assign({ oneSlot: 1, maxInvest: 0, rules: ruleOf(acct) >= 3 && hasExtra(cfg) ? cfg.rules.map((x) => Object.assign(clone(x), big)) : [] }, big) : {}, { from: acct.start, to: acct.last || '' }), settings); /* 배분 계좌: 한 번만 사고, 수량은 합칠 때 칸 금액에 맞춤 */ } catch (e) { res = null; }
    return res && !res.error ? { code, name: name || code, data: a, res, market: 'KR' } : null;
  }
  function paBtSum(acct, items, settings) {
    const rank = acct.rule >= 2 ? (it, date) => { const i = idxAt(it.data, date); return i > 0 ? drawOf(it.data.d[i - 1], it.code) : 0; } : null;
    const r = SM.portfolioReplay(items, { capital: acct.cash0, perStock: slotsOf(acct) ? 0 : acct.per, slots: slotsOf(acct), rank, cap: balSids(acct).size ? { n: acct.bal.cap, src: balSids(acct) } : null }, settings); return r && !r.error && Number.isFinite(r.ret) ? r.ret : null;
  }
  // 실전 전환 점검 기준(사용자가 바꿀 수 있음)
  /* mdd 0 = 기간에 맞춰 자동(ddRange). v = 기준 모양: 1(표시 없음)의 15는 예전 기본값이라 자동으로 바꿈(직접 정한 값은 v 2로 저장) */
  const GO_DEF = { days: 60, trades: 30, mdd: 0, edge: 5, btGap: 5, v: 2 };
  /* 과거 같은 기간의 낙폭(%): 주요 전략 6개를 9년 동안 20거래일(칸 수가 다르면 60일)마다 새로 시작해, 그 기간까지의 최대 낙폭을 작은 순으로 세워 90%째 값. {칸 수: [20·60·120·250·500·750거래일]}.
     고정 15%는 오래 돌릴수록 좋은 계좌도 떨어뜨림(1년이면 40~62%만 통과) */
  const DD_DAYS = [20, 60, 120, 250, 500, 750], DD_90 = { 10: [11, 19, 23, 27, 36, 40], 20: [8, 16, 20, 25, 28, 30], 30: [7, 14, 18, 21, 26, 29] }, DD_NOTE = 15;
  function ddRange(days, slots) {
    const at = (L) => { const D = DD_DAYS, n = Math.min(D[D.length - 1], Math.max(D[0], +days || 0)); for (let i = 1; i < D.length; i++) if (n <= D[i]) return L[i - 1] + ((n - D[i - 1]) / (D[i] - D[i - 1])) * (L[i] - L[i - 1]); return L[L.length - 1]; };
    const s = Math.min(30, Math.max(10, +slots > 0 ? +slots : 20)), a = s < 20 ? 10 : 20; return Math.round(at(DD_90[a]) + ((s - a) / 10) * (at(DD_90[a + 10]) - at(DD_90[a])));
  }
  function goCrit(c) { const o = Object.assign({}, GO_DEF); for (const k of Object.keys(GO_DEF)) { const v = Number(c && c[k]); if (Number.isFinite(v) && v >= 0) o[k] = v; } if (c && !(c.v >= 2) && Number(c.mdd) === 15) o.mdd = 0; o.v = 2; return o; }
  /* 운일 가능성: 평균 수익이 0인(버는 힘이 없는) 전략이 우연히 이만큼 넘게 벌 확률. 매도 1건마다의 수익률(수수료·세금 뺀)로 계산.
     같은 달에 판 종목은 함께 오르내리므로 달끼리 묶어 오차를 잡음(묶지 않으면 버는 힘이 없어도 ‘5% 이하’가 100회에서 최대 25% 나옴 → 묶으면 약 1%). 큰 오차 쪽을 쓰는 조심스러운 값
     반환 {n, g(판 달 수), p(null = 아직 판단 불가), lv: na|low|mid|high, more(5%까지 더 필요한 매도 횟수, null = 셀 수 없음)} */
  const LUCK_MIN = { n: 10, g: 3 };
  function tTail(t, df) { /* t 분포 오른쪽 꼬리 넓이 */
    if (t < 0) return 1 - tTail(-t, df); const f = (u) => Math.pow(Math.max(0, Math.cos(u)), df - 1), area = (a, b) => { const N = 400, h = (b - a) / N; let s = f(a) + f(b); for (let i = 1; i < N; i++) s += f(a + i * h) * (i % 2 ? 4 : 2); return s * h / 3; };
    return Math.min(0.5, area(Math.atan(t / Math.sqrt(df)), Math.PI / 2) / (2 * area(0, Math.PI / 2)));
  }
  function luckOf(fills) {
    const x = (fills || []).filter((f) => f.st === 'ok' && f.side === 'S' && Number.isFinite(f.ret)), n = x.length, m = new Map(), out = { n, g: 0, p: null, lv: 'na', more: null }; if (!n) return out;
    const a = x.reduce((s, f) => s + f.ret, 0) / n; let v = 0; for (const f of x) { const e = f.ret - a, k = String(f.d).slice(0, 7); v += e * e; m.set(k, (m.get(k) || 0) + e); }
    const G = out.g = m.size; if (n < LUCK_MIN.n || G < LUCK_MIN.g) return out;
    let c = 0; for (const e of m.values()) c += e * e; const se = Math.sqrt(Math.max(v / (n - 1) / n, c * G / (G - 1) / n / n)); if (!(se > 0)) { out.p = a > 0 ? 0 : 1; out.lv = a > 0 ? 'low' : 'high'; return out; }
    const t = a / se, p = tTail(t, G - 1); out.p = p; out.lv = p <= 0.05 ? 'low' : p <= 0.2 ? 'mid' : 'high'; if (p > 0.05 && t > 0) out.more = Math.max(1, Math.ceil(n * (Math.pow(1.7 / t, 2) - 1))); return out;
  }
  // 실전 전환 점검표: 가상 계좌 기록만으로 계산(다시 계산하지 않는 기록이라 과거에 맞출 수 없음)
  // opt: {univ, kospi:{d,c}, crit}. 반환 {items:[{k,label,val,goal,ok:true|false|null,tip}], n, pass, total}
  function paCheck(acct, opt) {
    opt = opt || {}; const cr = goCrit(opt.crit), sm = paSummary(acct, opt.univ), sells = (acct.fills || []).filter((f) => f.st === 'ok' && f.side === 'S' && Number.isFinite(f.pnl));
    const g = aggOf(acct), wins = sells.filter((f) => f.pnl > 0), loss = sells.filter((f) => f.pnl <= 0), nW = wins.length + g.nw, nL = loss.length + g.nl, nS = nW + nL;
    const avgW = nW ? (wins.reduce((a, f) => a + f.pnl, 0) + g.ws) / nW : 0, avgL = nL ? -(loss.reduce((a, f) => a + f.pnl, 0) + g.ls) / nL : 0;
    const wr = nS ? nW / nS : null, payoff = avgL > 0 ? avgW / avgL : nW ? Infinity : null, exp = nS ? sm.realized / nS : null;
    const edge = wr == null || payoff == null ? null : payoff === Infinity ? wr : wr - (1 - wr) / payoff; // 승률·손익비로 본 우위(0 넘으면 이론상 이득)
    const pct = (v, d = 1) => (v == null || !isFinite(v) ? '-' : (v >= 0 ? '+' : '') + (v * 100).toFixed(d) + '%');
    const items = [];
    items.push({ k: 'days', label: '검증 기간', val: sm.days + '거래일', goal: `${cr.days}거래일 이상(약 ${Math.round(cr.days / 20)}개월)`, ok: sm.days >= cr.days, tip: '짧은 기간은 한쪽 장세(상승·하락)만 겪은 결과일 수 있음' });
    items.push({ k: 'trades', label: '매매 횟수(매도 완료)', val: nS + '회', goal: `${cr.trades}회 이상`, ok: nS >= cr.trades, tip: '10~20회는 운으로도 좋은 결과가 나옴' });
    items.push({ k: 'exp', label: '1회 평균 손익(수수료·세금 뺀)', val: exp == null ? '-' : Math.round(exp).toLocaleString('en-US') + '원', goal: '0원 초과', ok: exp == null ? null : exp > 0, tip: '승률보다 중요. 이게 마이너스면 오래 할수록 손해' });
    items.push({ k: 'edge', label: '승률·손익비 우위', val: wr == null ? '-' : `승률 ${Math.round(wr * 100)}% · 손익비 ${payoff === Infinity ? '∞' : payoff == null ? '-' : payoff.toFixed(2)}`, goal: `우위 ${cr.edge}%p 이상`, ok: edge == null ? null : edge * 100 >= cr.edge, tip: '승률이 높아도 한 번 크게 잃으면 소용없음(우위 = 승률 − 패율 ÷ 손익비)', extra: edge == null ? '' : '우위 ' + (edge * 100).toFixed(1) + '%p' });
    const ddL = cr.mdd > 0 ? cr.mdd : ddRange(sm.days, acct.slots);
    items.push({ k: 'mdd', label: '최대 낙폭(MDD)', val: pct(sm.mdd), goal: cr.mdd > 0 ? `-${cr.mdd}% 이내(직접 정함)` : `-${ddL}% 이내(과거 ${Math.max(20, Math.min(750, sm.days))}거래일 동안 10번 중 9번의 범위)`, ok: sm.days >= 2 ? sm.mdd >= -ddL / 100 : null, tip: '과거 같은 기간보다 유난히 크게 떨어졌다면 전략이 예전처럼 통하지 않는 신호', extra: sm.mdd < -DD_NOTE / 100 && sm.mdd >= -ddL / 100 ? `주의: ${DD_NOTE}% 넘게 떨어진 적이 있음` : '' });
    const bt = acct.bt && Number.isFinite(acct.bt.ret) ? acct.bt : null;
    items.push({ k: 'bt', label: '같은 기간 백테스트와 차이', val: bt ? `가상 ${pct(sm.ret)} · 백테스트 ${pct(bt.ret)}${bt.last && bt.last !== acct.last ? ` (${bt.last} 기준)` : ''}` : '비교 안 함', goal: `백테스트보다 ${cr.btGap}%p 넘게 나쁘지 않음`, ok: bt ? sm.ret >= bt.ret - cr.btGap / 100 : null, tip: '크게 나쁘면 과거에만 맞춘 전략(과최적화)을 의심', act: acct.wide ? '' : 'paCompare' });
    let mk = null; const K = opt.kospi;
    if (K && K.d && K.c && acct.start && acct.last) { const at = (dt) => { let k = -1; for (let j = K.d.length - 1; j >= 0; j--) if (K.d[j] <= dt) { k = j; break; } return k >= 0 ? K.c[k] : null; }; const a0 = at(acct.start), a1 = at(acct.last); if (a0 > 0 && a1 > 0) mk = a1 / a0 - 1; }
    items.push({ k: 'mkt', label: '같은 기간 코스피 대비', val: mk == null ? '지수 없음' : `가상 ${pct(sm.ret)} · 코스피 ${pct(mk)}`, goal: '코스피보다 높음', ok: mk == null || sm.days < 2 ? null : sm.ret > mk, tip: '지수를 그냥 사는 것보다 나아야 직접 매매할 이유가 있음' });
    const n = items.filter((x) => x.ok === true).length;
    return { items, n, total: items.length, pass: n === items.length, sm, crit: cr, luck: luckOf(acct.fills) /* 참고용(통과 수에는 넣지 않음) */ };
  }
  function paNormalize(o) {
    const a = o && Array.isArray(o.accts) ? o.accts : [];
    return { crit: o && o.crit && typeof o.crit === 'object' ? goCrit(o.crit) : undefined, accts: a.filter((x) => x && typeof x === 'object' && x.id && x.cfg && typeof x.cfg === 'object' && ymd(x.start)).slice(0, PA_MAX).map((x) => Object.assign({ last: '', pos: {}, pend: [], fills: [], eq: [], skipped: 0, slip: 0.2, per: 0, slots: 0, rule: 1, wide: false }, x, { pos: x.pos && typeof x.pos === 'object' ? x.pos : {}, pend: Array.isArray(x.pend) ? x.pend : [], fills: Array.isArray(x.fills) ? x.fills : [], eq: Array.isArray(x.eq) ? x.eq : [] })) };
  }
  // 내 신호(2단계 알림·앱 미리보기 공용): 보유 종목의 매도 신호 + 내 전략의 매수 후보. univ: Map(code → 자료), names: Map(code → 이름)
  // 반환 {date, sells:[{code,name,sname,qty,close,avg,why}], buys:[{code,name,close,n,strats:[이름], qty}], stale:[code]}
  /* 매수 후보 기준 전략(앱 홈·추천과 서버 텔레그램이 같이 씀)
     ids = 직접 고른 ‘내 전략’ → 없으면 내 종목에 연결·매수 기록에 쓰인 전략 → 그것도 없으면 핵심 전략(core). 가상 계좌에서 시험 중인 전략은 자동으로 넣지 않음
     핵심 전략(v1.214): 주도주 3개. 한 지갑(1,000만 원·20칸)으로 종목 절반을 20번 뽑아 비교했을 때 예전 20개보다 2022년까지 낙폭이 절반(−39% → −18%)이고 수익도 나음(20번 모두), 2023년 이후는 비슷(11/20) */
  const CORE_IDS = ['nw-dip', 'nw-brk', 'nw-lead'];
  /* 거의 같이 움직이는 전략(한 계좌로 2017-12~2026-12을 굴린 5일 수익률 상관 0.85 이상): 성적이 나은 쪽만 보이고 나머지는 기본으로 숨김 {숨김: 남긴 전략} */
  const DUP_OF = { 'tr-rsi4': 'tr-ens', 'wp-bb10': 'wp-rsi2', 'rsi2-a': 'wp-ret2', 'down-streak': 'wp-ret2', 'fq-ret2': 'wp-ret2', 'up-gc': 'fl-pure', 'mg-hi': 'fl-pure', 'up-stoch': 'up-pull', 'k-bb-merge': 'k-bb' };
  /* 과거 9년 매매가 시장 평균보다 0.5%p 넘게 못한 전략(data/edge-base.json 등급 ‘못함’, 이미 닮아서 숨긴 것은 뺌). 앱과 서버 후보가 같아야 하므로 날마다 바뀌는 등급이 아니라 고정 목록. tests/edge.test.js 가 등급과 맞는지 확인 */
  const LOW_IDS = ['bb-mid', 'up-pull', 'down-stoch', 'nw-flow', 'k-rsi'], AUTO_HIDE = [...Object.keys(DUP_OF), ...LOW_IDS, ...(SM.CAUTION_IDS || [])]; /* 비용에 약한 전략도 처음부터 숨김 */
  /* 숨긴 전략 = 직접 숨긴 것 + 닮은 전략 + 시장보다 못한 전략 + 비용에 약한 전략. 직접 켠 것(showStrats)과 직접 고른 ‘내 전략’은 숨기지 않음(내 기록에 쓰인 전략은 부르는 쪽에서 뺌) */
  function hiddenIds(state) { const s = (state && state.settings) || {}, show = new Set([...(s.showStrats || []), ...(Array.isArray(s.myStrats) ? s.myStrats : [])]), h = new Set(s.hiddenStrats || []); for (const id of AUTO_HIDE) if (!show.has('seed-' + id)) h.add('seed-' + id); return h; }
  function usedStratIds(state) { const u = new Set(); for (const st of (state && state.stocks) || []) { (st.strats || []).forEach((q) => q.id && u.add(q.id)); (st.lots || []).forEach((l) => SM.lotStrats(l).forEach((x) => x.id && u.add(x.id))); } return u; }
  const okStrat = (q) => !!(q && q.cfg && q.folder !== SM.CAUTION_FOLDER && (q.cfg.market || 'KR') === 'KR');
  function coreStratIds(state, used) {
    used = used || usedStratIds(state); const hid = hiddenIds(state);
    return new Set(((state && state.strategies) || []).filter((q) => { if (!okStrat(q) || (hid.has(q.id) && !used.has(q.id))) return false; const id = String(q.id || '').replace(/^seed-/, ''); return CORE_IDS.includes(id); }).map((q) => q.id));
  }
  function myStratScope(state) {
    const used = usedStratIds(state), ok = new Set(((state && state.strategies) || []).filter(okStrat).map((q) => q.id)), man = ((state && state.settings) || {}).myStrats, manual = Array.isArray(man);
    const ids = new Set([...(manual ? man : used)].filter((id) => ok.has(id)));
    const core = coreStratIds(state, used); if (!ids.size) return { ids: core, manual: false, core: true };
    return { ids, manual, core: core.size === CORE_IDS.length && ids.size === core.size && [...ids].every((x) => core.has(x)) };
  }
  /* 매도 기준이 없는 보유 종목: 연결된 전략이 없거나 매도 조건이 비어 있어 팔 때가 돼도 매도 후보에 안 나옴. 미국 주식·관심 종목·‘알림 끔’ 종목은 제외 */
  function noExitStocks(state) {
    const out = [], has = (q) => !!(q && q.cfg && SM.exprLeaves(SM.exprOf(q.cfg.exits)).length);
    for (const st of (state && state.stocks) || []) {
      if (st.watch || st.temp || st.market === 'US' || st.noExitOk) continue;
      const qs = (st.strats || []).filter(has); let qty = 0;
      for (const l of st.lots || []) { const rem = SM.lotRem(st, l); if (!(rem > 0)) continue; const m = SM.lotStrats(l).length ? SM.lotMain(l) : null; if (m ? !qs.some((q) => (q.id ? q.id === m.id : q.name === m.name)) : !qs.length) qty += rem; }
      if (qty > 0) out.push({ id: st.id, name: st.name, qty: Math.round(qty * 1e6) / 1e6 });
    }
    return out;
  }
  function myPlan(state, univ, opt) {
    opt = opt || {}; const st = state || {}, settings = st.settings || {}, hidden = hiddenIds(st);
    const date = opt.date || paEndDate(univ), res = { date, sells: [], buys: [], stale: [] }; if (!date) return res;
    const nm = (code) => (opt.names && opt.names.get(code)) || code, saved = new Map((st.strategies || []).filter((x) => x && x.id && x.cfg).map((x) => [x.id, x]));
    const sameStrat = (q, s) => !!s && (q.id ? s.id === q.id : s.name === q.name);
    const short = (n) => { const t = String(n || '').replace(/ : .*$/, '').replace(/^예시 · /, '').split(' → ')[0]; return t.length > 30 ? t.slice(0, 29) + '…' : t; };
    const heldCodes = new Set();
    for (const stock of st.stocks || []) {
      const code = String(stock.code || '').trim(); if (!code || stock.market === 'US' || !(stock.strats || []).length) continue;
      const open = (stock.lots || []).map((l) => ({ l, rem: SM.lotRem(stock, l) })).filter((x) => x.rem > 0); if (!open.length) continue;
      heldCodes.add(code);
      const d = univ.get(code), i = d ? idxAt(d, date) : -1; if (i < 0) { res.stale.push(code); continue; }
      const v = viewOf(d); /* 액면분할: 앱에서 ‘액면분할 조정’을 아직 안 한 매수분만 환산해 가짜 손절 신호를 막음 */
      const done = (e) => (stock.splits || []).some((s) => Math.abs(Math.log((s.ratio || 1) / e.factor)) < 0.1 && (Date.parse(s.date) || 0) >= Date.parse(e.date) - 14 * 864e5);
      const fac = (l) => v.ev.reduce((f, e) => (e.date > l.date && e.date <= date && !done(e) ? f * e.factor : f), 1);
      for (const q of stock.strats) {
        const sv = (q.id && saved.get(q.id)) || null, cfg = (sv && sv.cfg) || q.cfg; if (!cfg) continue;
        const lots = open.filter((x) => (SM.lotStrats(x.l).length ? sameStrat(q, SM.lotMain(x.l)) : true)).map((x) => { const f = fac(x.l); return { date: x.l.date, qty: x.rem * f, price: x.l.price / f, partDone: x.rem < x.l.qty - 1e-9 }; }); if (!lots.length) continue;
        let r = null; try { r = SM.exitSignalsAt(sigData(v, i), cfg, lots, i); } catch (e) { r = null; }
        if (!r || !r.signals || !r.signals.length) continue;
        const qty = SM.sellQtyOf(r, lots).qty; if (!(qty > 0)) continue;
        res.sells.push({ code, name: stock.name || nm(code), sname: short(q.name), qty, close: rawAt(d, v, 'c', i), avg: r.avg || null, why: [...new Set(r.signals.map((x) => x.why))].join(' · ') });
      }
    }
    /* 매수 후보 전략: 앱과 같은 기준. 앱에서 범위를 ‘전체’로 두었거나 기준 전략이 하나도 없으면 전체 */
    const my = myStratScope(st), mine = settings.candScope !== 'all' && my.ids.size > 0; res.scope = mine ? (my.core ? 'core' : 'mine') : 'all';
    const strats = [...saved.values()].filter((x) => (mine ? my.ids.has(x.id) : !hidden.has(x.id)) && x.folder !== SM.CAUTION_FOLDER && (x.cfg.market || 'KR') === 'KR' && (!opt.sids || opt.sids.includes(x.id)));
    res.stratN = strats.length;
    for (const [code, d] of univ) {
      if (heldCodes.has(code)) continue; const i = idxAt(d, date); if (i < 0 || !(d.c[i] > 0)) continue; const v = viewOf(d), px = rawAt(d, v, 'c', i);
      const names = []; let qty = 0;
      for (const sv of strats) {
        let sg = []; try { sg = SM.entrySignalsAt(sigData(v, i), sv.cfg, i); } catch (e) { sg = []; }
        const s0 = newSig(sg); if (!s0) continue;
        names.push(short(sv.name)); const q = sv.cfg.qtyMode === 'amount' ? Math.floor(n0(s0.qty, 0) / px) : n0(s0.qty, 0); qty = Math.max(qty, q);
      }
      if (names.length) res.buys.push({ code, name: nm(code), close: px, n: names.length, strats: names, qty });
    }
    res.buys.sort((a, b) => drawOf(date, b.code) - drawOf(date, a.code) || (a.code < b.code ? -1 : 1)); /* 앱 주문표·가상 계좌와 같은 추첨 순서 */
    if (opt.top > 0) res.buys = res.buys.slice(0, opt.top);
    return res;
  }
  // 3단계 계좌 대사: 앱 기록(보유 순번 잔여) ↔ 증권사 잔고·체결. bk: {hold:[{code,name,qty,avg}], fills:[{d,side:'B'|'S',code,name,qty,px}]}
  // 반환 {ok, rows:[{code,name,app:{qty,avg}|null,bk:{qty,avg}|null,kind:'ok'|'qty'|'onlyApp'|'onlyBk'|'avg'}], props:[{key,d,side,code,name,qty,px,stockId}], n}
  // ok = 수량 차이·기록 안 된 체결이 하나도 없음(4단계 자동 주문의 ‘멈춤’ 판단 재료). 평단 차이(1% 넘게)는 참고로만 표시
  function brokerRecon(state, bk, opt) {
    opt = opt || {}; const st = state || {}, ign = new Set(st.brokerIgn || []), app = new Map();
    const r6 = (v) => Math.round(v * 1e6) / 1e6;
    for (const stock of st.stocks || []) {
      const code = String(stock.code || '').trim(); if (!code || stock.market === 'US' || stock.temp) continue;
      for (const l of stock.lots || []) { const rem = SM.lotRem(stock, l); if (!(rem > 0)) continue; const a = app.get(code) || { name: stock.name, qty: 0, cost: 0, id: stock.id }; a.qty = r6(a.qty + rem); a.cost += rem * l.price; app.set(code, a); }
    }
    const bh = new Map(); for (const h of (bk && bk.hold) || []) if (h && h.code && h.qty > 0) { const x = bh.get(h.code) || { name: h.name, qty: 0, cost: 0 }; x.qty += h.qty; x.cost += h.qty * (h.avg || 0); bh.set(h.code, x); }
    const rows = [];
    for (const code of new Set([...app.keys(), ...bh.keys()])) {
      if (ign.has('acct|' + code)) continue;
      const a = app.get(code), b = bh.get(code), ao = a ? { qty: a.qty, avg: a.qty ? a.cost / a.qty : 0 } : null, bo = b ? { qty: b.qty, avg: b.qty ? b.cost / b.qty : 0 } : null;
      const kind = !a ? 'onlyBk' : !b ? 'onlyApp' : Math.abs(a.qty - b.qty) > 1e-6 ? 'qty' : bo.avg > 0 && Math.abs(ao.avg / bo.avg - 1) > 0.01 ? 'avg' : 'ok';
      rows.push({ code, name: (a && a.name) || (b && b.name) || code, app: ao, bk: bo, kind, stockId: a ? a.id : '' });
    }
    const ord = { qty: 0, onlyBk: 1, onlyApp: 2, avg: 3, ok: 4 }; rows.sort((x, y) => ord[x.kind] - ord[y.kind] || (x.name < y.name ? -1 : 1));
    // 기록 안 된 체결: (날짜·종목·매수/매도)별로 합쳐 앱 기록 수량과 비교
    const g = new Map();
    for (const f of (bk && bk.fills) || []) { if (!f || !f.code || !(f.qty > 0) || (opt.since && f.d < opt.since)) continue; const k = f.d + '|' + f.code + '|' + f.side, x = g.get(k) || { key: k, d: f.d, side: f.side, code: f.code, name: f.name, qty: 0, amt: 0 }; x.qty += f.qty; x.amt += f.qty * f.px; g.set(k, x); }
    const props = [];
    for (const x of g.values()) {
      if (ign.has(x.key) || ign.has('acct|' + x.code)) continue;
      let have = 0, sid = '';
      for (const stock of st.stocks || []) {
        if (String(stock.code || '').trim() !== x.code) continue; sid = sid || stock.id;
        if (x.side === 'B') for (const l of stock.lots || []) { if (l.date === x.d) have += l.qty; }
        else for (const sl of stock.sales || []) { if (sl.date === x.d) have += sl.qty; }
      }
      const miss = r6(x.qty - have); if (miss > 1e-6) props.push({ key: x.key, d: x.d, side: x.side, code: x.code, name: x.name, qty: miss, px: Math.round((x.amt / x.qty) * 100) / 100, stockId: sid });
    }
    props.sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));
    const bad = rows.filter((r) => r.kind === 'qty' || r.kind === 'onlyApp' || r.kind === 'onlyBk').length;
    return { ok: !bad && !props.length, rows, props, n: bad + props.length };
  }
  /* 전략 순위(v1.240): 계좌 하나로 굴린 과거 연 수익률(EX_BOOK) 높은 순, 같으면 낙폭이 작은 순. 숨긴 전략·비용 민감 전략은 빼고, 과거를 보고 만든 [시험] 전략은 순위 대신 test 표시 */
  let rankMemo = null;
  function stratRanks() {
    if (rankMemo) return rankMemo; const B = SM.EX_BOOK || {}, m = new Map(), L = [];
    for (const e of SM.EXAMPLES) { const b = B[e.id]; if (!b || AUTO_HIDE.includes(e.id) || (SM.CAUTION_IDS || []).includes(e.id)) continue; const o = { id: e.id, y: b[0], dd: b[1], lo: b[4], hi: b[5], ver: b[6] }; if (/\[시험\]/.test(e.name)) { o.test = true; m.set(e.id, o); } else L.push(o); }
    L.sort((x, y) => y.y - x.y || y.dd - x.dd).forEach((o, i) => { o.n = i + 1; o.of = L.length; m.set(o.id, o); });
    /* 장별 순위(v1.244): 하락장·상승장이던 날의 연 수익률(EX_REG) 순. 같으면 종합 순위가 앞선 것. rk = { d: [순위, 연 %], u: [순위, 연 %] } */
    const RG = SM.EX_REG || {}, H = L.filter((o) => RG[o.id] && RG[o.id][2] === o.ver); ['d', 'u'].forEach((k, q) => { H.slice().sort((x, y) => RG[y.id][q] - RG[x.id][q] || x.n - y.n).forEach((o, i) => { (o.rk = o.rk || {})[k] = [i + 1, RG[o.id][q]]; }); }); return (rankMemo = m);
  }
  Object.assign(SM, { balGated, balCap, balSids, ddRange, stratRanks, IDLE_WARN, IDLE_OUT, PA_MAX, MIX_MAX, paWait, paRuleOf: ruleOf, paGate: gateOfAcct, paStrats: stratsOf, paBtItems, paBtItem, paBtSum, paNew, paStep, paPlan, takeLots, valueOn, paSummary, paEndDate, paSettled, dataStatus, riskyAvgDown, paNormalize, usedStratIds, coreStratIds, CORE_IDS, DUP_OF, LOW_IDS, AUTO_HIDE, hiddenIds, noExitStocks, drawOf, myStratScope, myPlan, brokerRecon, paCheck, luckOf, tTail, LUCK_MIN, goCrit, GO_DEF });
  if (typeof module !== 'undefined' && module.exports) module.exports = SM;
})(typeof window !== 'undefined' ? window : globalThis);
