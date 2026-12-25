/* tools/quote-worker.mjs — 실시간 현재가 중계 (Cloudflare Workers, 무료)
 *
 * 브라우저 앱은 네이버 시세 주소를 직접 부를 수 없어서(CORS 거부) 이 작은 서버가 대신 받아 앱에 전달합니다.
 * 키·로그인·계좌 정보가 전혀 필요 없고, 종목코드로 시세만 조회합니다.
 *
 * 설치(처음 한 번): Cloudflare 가입(무료) → Workers & Pages → Create → Hello World 템플릿으로 Worker 만들기 → Edit code 에 이 파일 전체를 붙여 넣고 Deploy
 *   → 나온 주소(https://이름.계정.workers.dev)를 앱 설정 › 자동 수집 › 실시간 현재가에 붙여 넣기.
 * 선택: Worker 설정 › Variables 에 ALLOW_ORIGIN = https://내계정.github.io 를 넣으면 내 앱 주소에서만 응답합니다(권장).
 *
 * 사용: GET <주소>/?codes=005930,000660  (최대 40개)
 * 응답: { ok, at, quotes: [{ code, name, price, prev, change, pct, status, session, time, delay }], failed: [코드…] }
 *
 * 오늘 일봉: GET <주소>/bars?codes=…(최대 24개)&idx=KOSPI,KOSDAQ&n=10
 *   → { ok, at, bars: [{ code, p: [{ d, line, final }], f: [{ d, line, final }] }] }  (line 은 저장소 CSV 와 같은 한 줄)
 *   오늘 값은 장 마감(15:40) 뒤에만 final(수급은 18:00 뒤). 앱은 final 만 표에 덧붙입니다.
 *
 * 지금 수집(선택): POST <주소>/collect → GitHub의 “자료 수집”(collect.yml)을 바로 실행. GET <주소>/collect/status → 최근 실행 상태.
 *   필요한 설정(Worker › Settings › Variables and Secrets):
 *     GH_REPO  (Text)   = 계정/저장소이름  예) myname/STOCK-MANAGER
 *     GH_TOKEN (Secret) = GitHub fine-grained 토큰(이 저장소만, Actions: Read and write). 토큰은 이 Secret 칸에만 넣고 앱·채팅·코드에는 절대 넣지 마세요.
 *   이미 수집이 진행 중이거나 10분 안에 시작된 수집이 있으면 새로 시작하지 않습니다(연타·남용 방지).
 * 수집 대상 자동 반영(선택): POST <주소>/watchlist  본문 {pass, body} → 암호가 맞으면 GitHub “수집 대상 자동 반영”(watchlist-sync.yml)을 실행(목록 갱신 + 수집).
 *   추가 설정: SYNC_PASS (Secret) = 8자 이상 암호(앱 설정 › 자동 수집에 같은 암호를 한 번 입력). 암호는 코드·채팅에 넣지 말고 이 Secret 칸과 앱 입력칸에만 쓰세요. 토큰 권한은 그대로(Actions)입니다.
 * 예약 실행(선택): Worker › Settings › Trigger Events › Cron Triggers (UTC로 적음). Cloudflare는 일요일=1 이라 숫자 대신 요일 이름으로 쓰세요
 *   저녁 수집: “5 12 * * MON-FRI”, “5 13 * * MON-FRI” (한국시간 21:05·22:05) → 오늘 20:40 뒤에 시작해 성공한 전체 수집이 있으면 건너뜀(그날 수급은 20:20~20:50 사이에 올라옴)
 *   아침 모의 주문: “31 23 * * SUN-THU”, “41 23 * * SUN-THU” (한국시간 평일 08:31·08:41) → GitHub “모의 자동 주문”(bot.yml)을 시작. 앱에서 켜지 않았으면 아무 주문도 하지 않음
 *   멈춤 감시(선택): “25 13,14 * * MON-FRI” (한국시간 평일 22:25·23:25) → 저녁 처리가 끝났는지 보고 문제가 있을 때만 텔레그램으로 알림. Secret TG_TOKEN·TG_CHAT 필요
 *   GitHub 예약 실행은 몇 시간씩 밀릴 수 있어 시각이 중요한 일은 여기서 시작합니다.
 * 주의: 네이버 모바일 증권의 비공식 주소를 씁니다. 주소·형식이 바뀌면 동작하지 않을 수 있고, 투자 판단·주문의 근거로 쓰기 전에 증권사 화면으로 확인하세요.
 */
const SRC = 'https://m.stock.naver.com/api/stock/', DAILY = 'https://stock.naver.com/api/stockSecurity/items/v2/domestic/';
const toNum = (v) => { const t = String(v == null ? '' : v).replace(/,/g, '').trim(); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : null; };

// 네이버 모바일 증권 /basic 응답 한 건 → 앱이 쓰는 모양. 형식이 다르면 null.
export function parseNaverBasic(j, code) {
  if (!j || typeof j !== 'object') return null;
  const price = toNum(j.closePrice); if (!(price > 0)) return null;
  const mag = Math.abs(toNum(j.compareToPreviousClosePrice) || 0), kind = String((j.compareToPreviousPrice && j.compareToPreviousPrice.code) || '');
  const sign = kind === '4' || kind === '5' ? -1 : kind === '3' ? 0 : 1; // 1 상한 · 2 상승 · 3 보합 · 4 하한 · 5 하락
  const change = sign * mag, pct = sign * Math.abs(toNum(j.fluctuationsRatio) || 0);
  return { code: String(j.itemCode || code || ''), name: String(j.stockName || ''), price, prev: price - change, change, pct, status: String(j.marketStatus || ''), session: String(j.marketSessionType || ''), time: String(j.localTradedAt || ''), delay: String(j.delayTimeName || '') };
}

const IDX = 'https://m.stock.naver.com/api/index/';
const H = 3600000;
const kstParts = (ms) => { const d = new Date(ms + 9 * H); return { ymd: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() }; };
const dash = (b) => `${b.slice(0, 4)}-${b.slice(4, 6)}-${b.slice(6, 8)}`;
// 네이버 일봉 목록 → 저장소 시세 CSV 와 같은 줄(date,open,high,low,close,volume). 오늘 값은 15:40 이후에만 final
export function priceRows(list, nowMs) {
  const k = kstParts(nowMs == null ? Date.now() : nowMs), out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const d = String((x && x.localTradedAt) || '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    const c = toNum(x.closePrice); if (c == null) continue;
    const o = toNum(x.openPrice), h = toNum(x.highPrice), l = toNum(x.lowPrice), v = toNum(x.accumulatedTradingVolume);
    out.push({ d, line: `${d},${o == null ? c : o},${h == null ? c : h},${l == null ? c : l},${c},${v == null ? 0 : v}`, final: d < k.ymd || (d === k.ymd && k.min >= 15 * 60 + 40) });
  }
  return out.sort((a, b) => (a.d < b.d ? -1 : 1));
}
// 종목 일봉(정규장 종가): 2026-09-14부터 m.stock 의 종목 종가는 대체거래소 통합 값이라 쓰지 않음. 정규장 종가가 아직 없으면 그날을 뺌
export function dailyRows(j, nowMs) {
  return priceRows(((j && j.items) || []).map((x) => ({ localTradedAt: x.tradingDateKst, closePrice: x.regularMarketClosingPrice, openPrice: x.openingPrice, highPrice: x.highPrice, lowPrice: x.lowPrice, accumulatedTradingVolume: x.tradingVolume })), nowMs);
}
// 네이버 투자자별 순매수 → date,frgn,inst,indiv. 오늘 값은 18:00 이후에만 final(장 마감 직후엔 잠정치)
export function flowRows(list, nowMs) {
  const k = kstParts(nowMs == null ? Date.now() : nowMs), out = [], cell = (v) => { const n = toNum(v); return n == null ? '' : n; };
  for (const x of Array.isArray(list) ? list : []) {
    const b = String((x && x.bizdate) || ''); if (!/^\d{8}$/.test(b)) continue;
    const d = dash(b), f = cell(x.foreignerPureBuyQuant), i = cell(x.organPureBuyQuant), p = cell(x.individualPureBuyQuant);
    if (f === '' && i === '' && p === '') continue;
    out.push({ d, line: `${d},${f},${i},${p}`, final: d < k.ymd || (d === k.ymd && k.min >= 18 * 60) });
  }
  return out.sort((a, b) => (a.d < b.d ? -1 : 1));
}

/* ---------- GitHub 수집 실행 ---------- */
function ghHeaders(env) { return { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'stock-manager-worker' }; }
const WORKER_V = 6; // 앱이 ‘붙여 넣은 코드가 최신인지’ 확인할 때 씀(ui-data.js WORKER_V와 같이 올림)
const ghBase = (env, wf) => `https://api.github.com/repos/${env.GH_REPO}/actions/workflows/${wf || 'collect.yml'}`;
const ACTIVE = ['queued', 'in_progress', 'waiting', 'requested', 'pending'];
const ghReady = (env) => !!(env && env.GH_TOKEN && /^[\w.-]+\/[\w.-]+$/.test(String(env.GH_REPO || '')));
export async function recentRuns(env, n, wf) {
  const r = await fetch(`${ghBase(env, wf)}/runs?per_page=${n || 1}`, { headers: ghHeaders(env) });
  if (!r.ok) throw new Error(`GitHub 응답 HTTP ${r.status}${r.status === 401 || r.status === 403 || r.status === 404 ? ' (GH_TOKEN 권한·GH_REPO 이름 확인)' : ''}`);
  return ((await r.json()).workflow_runs || []).map((x) => ({ id: x.id, status: x.status, conclusion: x.conclusion, event: x.event, title: x.display_title || '', created: x.created_at, updated: x.updated_at, url: x.html_url }));
}
export async function latestRun(env, wf) { return (await recentRuns(env, 1, wf))[0] || null; }
// opt.cron: 예약 실행이면 오늘 20:40(그날 수급이 올라오는 때) 뒤에 시작해 성공한 ‘전체’ 수집이 있으면 건너뜀(종목·일부 수집은 제목이 ‘자료 수집 (…)’)
export async function startCollect(env, nowMs, opt) {
  if (!ghReady(env)) return { ok: false, setup: true, error: 'Worker에 GH_TOKEN(Secret)과 GH_REPO(계정/저장소) 설정이 없습니다' };
  const now = nowMs == null ? Date.now() : nowMs, runs = await recentRuns(env, opt && opt.cron ? 20 : 1), last = runs[0] || null;
  if (last && ACTIVE.includes(last.status)) return { ok: true, started: false, reason: '이미 수집이 진행 중입니다', run: last };
  const codes = opt && opt.codes && opt.codes.length ? opt.codes : null; // 종목별 수집은 더 짧은 간격(2분)만 막음
  if (last && !(opt && opt.cron) && now - Date.parse(last.created) < (codes ? 2 : 10) * 60000) return { ok: true, started: false, reason: codes ? '2분 안에 시작된 수집이 있습니다' : '10분 안에 시작된 수집이 있습니다', run: last };
  if (opt && opt.cron) {
    const fin = Date.parse(kstParts(now).ymd + 'T20:40:00+09:00'), done = runs.find((x) => x.conclusion === 'success' && !/\(/.test(x.title) && Date.parse(x.created) >= fin);
    if (done) return { ok: true, started: false, reason: '오늘 20:40 뒤 전체 수집을 이미 마쳤습니다', run: done };
  }
  const r = await fetch(`${ghBase(env)}/dispatches`, { method: 'POST', headers: { ...ghHeaders(env), 'Content-Type': 'application/json' }, body: JSON.stringify(codes ? { ref: env.GH_REF || 'main', inputs: { codes: codes.join(',') } } : { ref: env.GH_REF || 'main' }) });
  if (r.status !== 204) throw new Error(`수집을 시작하지 못했습니다(GitHub HTTP ${r.status}${r.status === 401 || r.status === 403 || r.status === 404 ? ', GH_TOKEN 권한·GH_REPO 이름 확인' : ''})`);
  return { ok: true, started: true, at: new Date(now).toISOString(), run: last };
}

/* ---------- 아침 모의 주문 시작(예약 전용 — 밖에서 부르는 주소는 없음) ---------- */
// 평일 08:28~08:52(KST)에만. 오늘 08:28 뒤에 성공했거나 진행 중인 실행이 있으면 건너뜀(실패했으면 다시 시도)
export async function startBot(env, nowMs) {
  if (!ghReady(env)) return { ok: false, setup: true };
  const now = nowMs == null ? Date.now() : nowMs, k = kstParts(now), dow = new Date(now + 9 * H).getUTCDay();
  if (dow === 0 || dow === 6 || k.min < 8 * 60 + 28 || k.min > 8 * 60 + 52) return { ok: true, started: false, reason: '주문 시간이 아님' };
  const from = Date.parse(k.ymd + 'T08:28:00+09:00'), runs = await recentRuns(env, 5, 'bot.yml');
  if (runs.some((x) => ACTIVE.includes(x.status) || (x.conclusion === 'success' && Date.parse(x.created) >= from))) return { ok: true, started: false, reason: '이미 실행함' };
  const r = await fetch(`${ghBase(env, 'bot.yml')}/dispatches`, { method: 'POST', headers: { ...ghHeaders(env), 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: env.GH_REF || 'main' }) });
  if (r.status !== 204) throw new Error(`아침 주문을 시작하지 못했습니다(GitHub HTTP ${r.status})`);
  return { ok: true, started: true };
}
/* ---------- 멈춤 감시(예약 전용): 평일 22:25·23:25 에 저녁 처리가 끝났는지 보고, 문제가 있을 때만 텔레그램으로 알림 ----------
   GitHub 이 멈춰도 알 수 있게 Cloudflare 에서 봄. 내 보유·계좌는 읽지 않음(공개 자료의 성공/실패만 봄).
   Secret: TG_TOKEN, TG_CHAT (GitHub 에 넣은 것과 같은 값). 없으면 감시하지 않고 예전처럼 수집 예약으로만 동작 */
const WATCH_FROM = 22 * 60 + 20, tgReady = (env) => !!(env && env.TG_TOKEN && env.TG_CHAT);
const tgHide = (env, t) => String(t).split(String(env.TG_TOKEN)).join('***').split(String(env.GH_TOKEN || '\u0000')).join('***');
export async function sendTg(env, text) {
  const r = await fetch(`https://api.telegram.org/bot${env.TG_TOKEN}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: env.TG_CHAT, text: tgHide(env, text), disable_web_page_preview: true }) });
  if (!r.ok) throw new Error('텔레그램 HTTP ' + r.status); return true;
}
// 값이 맞는지(메시지는 보내지 않음): none 값 없음 / ok / bad
export async function tgCheck(env) {
  if (!tgReady(env)) return 'none';
  try { const r = await fetch(`https://api.telegram.org/bot${env.TG_TOKEN}/getChat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: env.TG_CHAT }) }); return r.ok ? 'ok' : 'bad'; } catch (e) { return 'bad'; }
}
// 저장된 결과로 판단. v = data/verify.json, h = data/health.json, doneAt = 저녁 수집을 시작한 시각(ms), ymd = 오늘
export function watchProblems(v, h, doneAt, ymd) {
  const out = [], R = (v && v.run) || {}, n = (v && v.n) || 0, many = (x, p) => n > 0 && x >= Math.max(3, n * p), T = (x) => Date.parse(x || '') || 0;
  if (!v || !v.date) out.push('자료 검산 결과를 읽지 못했습니다.');
  else {
    if (T(v.at) < doneAt) out.push('자료 검산이 오늘 돌지 않았습니다.');
    else if (v.date < ymd) out.push(`오늘 종가가 들어오지 않았습니다(마지막 ${v.date}).`);
    if (R.uniAt && T(R.uniAt) < doneAt) out.push('넓은 종목 시세를 받지 못했습니다.');
    const f = (R.px || 0) + (R.uni || 0); if (many(f, 0.05)) out.push(`시세를 받지 못한 종목이 ${f}개입니다.`);
    if (many(R.noFlow || 0, 0.1)) out.push(`오늘 외국인·기관 수급이 없는 종목이 ${R.noFlow}개입니다.`);
    if (R.idx) out.push('코스피·코스닥 지수를 받지 못했습니다(시장 조건 판단에 씀).');
    const bad = Object.values(v.hold || {}).filter((x) => x.k !== 'halt').length; if (many(bad, 0.05)) out.push(`자료가 이상한 종목이 ${bad}개나 됩니다. 시세 제공처의 형식이 바뀌었을 수 있습니다.`);
    if (many((v.late || []).length, 0.05)) out.push(`날짜가 뒤처진 종목이 ${v.late.length}개입니다.`);
  }
  if (!h || !h.at || T(h.at) < doneAt) out.push('신호 계산이 돌지 않았습니다.');
  else {
    if (h.calc === 'fail' || h.save === 'fail') out.push('신호 계산이 실패했습니다.');
    if (h.cand === 'fail') out.push('넓은 종목 후보 계산이 실패했습니다.');
    if (h.notify === 'fail') out.push('내 신호 알림(텔레그램)이 실패했습니다.');
    if (h.paper === 'late') out.push('가상 계좌가 오늘 날짜까지 처리되지 않았습니다.');
  }
  return out;
}
export async function watch(env, nowMs) {
  const now = nowMs == null ? Date.now() : nowMs, k = kstParts(now), late = k.min >= 23 * 60, dow = new Date(now + 9 * H).getUTCDay();
  if (dow === 0 || dow === 6) return { ok: true, sent: false, reason: '주말' };
  const say = async (kind, lines) => { await sendTg(env, lines.join('\n')); return { ok: true, sent: true, kind }; };
  const HEAD = `⚠️ 멈춤 알림 (${k.ymd.slice(5).replace('-', '/')})`, FIX = '확인: 앱 › 설정 › 자동 수집 › ‘최근 수집 상태’, 필요하면 ‘⚡ 지금 수집’', T0 = (t) => Date.parse(`${k.ymd}T${t}:00+09:00`);
  if (!ghReady(env)) return say('setup', [HEAD, '', '• Worker에 GH_TOKEN·GH_REPO 설정이 없어 수집을 확인할 수 없습니다.']);
  let runs; try { runs = await recentRuns(env, 20); } catch (e) { return say('github', [HEAD, '', '• GitHub 수집 기록을 읽지 못했습니다: ' + e.message, '• 토큰이 만료됐다면 수집 예약도 멈춥니다. 앱 › 설정 › 자동 수집의 토큰 안내(?)대로 새로 만들어 주세요.']); }
  // 휴장일: 지수에 오늘 값이 없음. 지수를 못 읽으면 거래일로 보고 그 사실을 함께 적음
  let open = null; try { const j = await naverJson(`${IDX}KOSPI/price?pageSize=1&page=1`), d = String((j && j[0] && j[0].localTradedAt) || '').slice(0, 10); if (d) open = d >= k.ymd; } catch (e) { open = null; }
  const alive = () => (dow === 1 && !late ? say('alive', ['✅ 멈춤 감시가 켜져 있습니다.', open === false ? '오늘은 휴장일입니다.' : '오늘 수집·검산·신호 계산이 모두 끝났습니다.', '(매주 월요일 한 번만 보내는 확인입니다. 월요일 밤에 이 메시지가 없으면 감시가 멈춘 것입니다)']) : { ok: true, sent: false, reason: '정상' });
  if (open === false) return alive();
  const note = open === null ? ['', '(휴장일인지 확인하지 못했습니다. 휴장일이면 무시하세요)'] : [];
  if (runs[0] && ACTIVE.includes(runs[0].status)) return late ? say('slow', [HEAD, '', '• 저녁 수집이 밤 11시가 넘도록 끝나지 않았습니다.', '', FIX, ...note]) : { ok: true, sent: false, reason: '수집 진행 중' };
  const done = runs.find((x) => x.conclusion === 'success' && !/\(/.test(x.title) && Date.parse(x.created) >= T0('20:40'));
  if (!done) {
    let re = ''; try { const s = await startCollect(env, now, { cron: true }); re = s.started ? `• 방금 다시 시작했습니다.${late ? '' : ' 밤 11시 25분에 다시 확인해 결과를 알려 드립니다.'}` : ''; } catch (e) { re = '• 다시 시작하지도 못했습니다: ' + e.message; }
    return say('nocollect', [HEAD, '', '• 오늘 저녁 수집이 끝나지 않았습니다. 이대로면 오늘 신호와 가상 계좌가 계산되지 않습니다.', re, '', FIX, ...note].filter((x, i) => x || i));
  }
  const sig = (await recentRuns(env, 1, 'signals.yml').catch(() => []))[0] || null;
  if (sig && ACTIVE.includes(sig.status)) return late ? say('slow', [HEAD, '', '• 신호 계산이 밤 11시가 넘도록 끝나지 않았습니다.', '', FIX, ...note]) : { ok: true, sent: false, reason: '신호 계산 중' };
  // 밤 11시 25분: 10시 25분에 이미 본 것은 되풀이하지 않음(그 뒤에 새로 끝난 처리가 있을 때만)
  const upd = Math.max(Date.parse(done.updated || done.created), sig ? Date.parse(sig.updated || sig.created) : 0); if (!late && now - Date.parse(done.updated || done.created) < 8 * 60000 && (!sig || Date.parse(sig.created) < Date.parse(done.updated || done.created))) return { ok: true, sent: false, reason: '방금 수집이 끝나 신호 계산을 기다림' };
  if (late && upd < T0('22:15')) return { ok: true, sent: false, reason: '이미 확인함' };
  const raw = async (f) => { try { const r = await fetch(`https://raw.githubusercontent.com/${env.GH_REPO}/${env.GH_REF || 'main'}/data/${f}?t=${now}`, { cf: { cacheTtl: 0 } }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
  const [v, h] = await Promise.all([raw('verify.json'), raw('health.json')]), P = watchProblems(v, h, Date.parse(done.created), k.ymd);
  if (P.length) return say('problem', [HEAD, '', ...P.map((x) => '• ' + x), '', '오늘 신호는 그대로 믿지 말고 앱에서 확인하세요.', FIX, ...note]);
  if (late && Date.parse(done.created) >= T0('22:20')) return say('recovered', ['✅ 복구됐습니다.', '늦게 시작한 저녁 수집·검산·신호 계산이 모두 끝났습니다.']);
  return alive();
}
// 예약 하나가 부를 일: 한국시간 오전이면 모의 주문, 22:20 뒤면 멈춤 감시(텔레그램 값이 있을 때), 그 밖이면 저녁 수집
export function cronJob(env, nowMs) {
  const now = nowMs == null ? Date.now() : nowMs, m = kstParts(now).min; if (m < 12 * 60) return startBot(env, now);
  if (m >= WATCH_FROM && tgReady(env)) return watch(env, now).catch((e) => sendTg(env, '⚠️ 멈춤 감시가 확인 중 오류로 끝났습니다: ' + (e.message || e)).then(() => ({ ok: false, error: 'watch' })));
  return startCollect(env, now, { cron: true });
}

/* ---------- 수집 대상 자동 반영(암호) ---------- */
const WATCH_MARKER = '<!-- stock-manager:watchlist -->'; // tools/watchlist-issue.js·data.js 와 같아야 함
function safeEq(a, b) { a = String(a == null ? '' : a); b = String(b == null ? '' : b); let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; }
// 암호가 맞을 때만 목록 반영 작업을 시작. 반환 { status, ok, ... }. opt.delay: 틀린 암호 응답을 늦추는 시간(ms, 기본 800)
export async function syncWatchlist(env, input, nowMs, opt) {
  if (!env || !env.SYNC_PASS || String(env.SYNC_PASS).length < 8) return { status: 503, ok: false, setup: true, error: 'Worker에 SYNC_PASS(Secret, 8자 이상) 설정이 없습니다' };
  if (!ghReady(env)) return { status: 503, ok: false, setup: true, error: 'Worker에 GH_TOKEN(Secret)과 GH_REPO(계정/저장소) 설정이 없습니다' };
  const inp = input && typeof input === 'object' ? input : {};
  if (!safeEq(inp.pass, env.SYNC_PASS)) { const ms = opt && opt.delay != null ? opt.delay : 800; if (ms > 0) await new Promise((r) => setTimeout(r, ms)); return { status: 401, ok: false, error: '암호가 맞지 않습니다' }; }
  const body = typeof inp.body === 'string' ? inp.body : '';
  if (!body.includes(WATCH_MARKER) || body.length > 60000) return { status: 400, ok: false, error: '목록 형식이 올바르지 않습니다' };
  const now = nowMs == null ? Date.now() : nowMs, wf = `https://api.github.com/repos/${env.GH_REPO}/actions/workflows/watchlist-sync.yml`;
  const lr = await fetch(`${wf}/runs?per_page=1`, { headers: ghHeaders(env) });
  if (lr.ok) { const x = ((await lr.json()).workflow_runs || [])[0]; if (x && now - Date.parse(x.created_at) < 20000) return { status: 200, ok: true, started: false, reason: '방금 반영 요청이 있었습니다. 잠시 뒤 다시 시도하세요' }; }
  const r = await fetch(`${wf}/dispatches`, { method: 'POST', headers: { ...ghHeaders(env), 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: env.GH_REF || 'main', inputs: { body } }) });
  if (r.status !== 204) return { status: 502, ok: false, error: `반영을 시작하지 못했습니다(GitHub HTTP ${r.status}${r.status === 401 || r.status === 403 || r.status === 404 ? ', GH_TOKEN 권한·GH_REPO 이름·저장소의 watchlist-sync.yml 확인' : ''})` };
  return { status: 200, ok: true, started: true, at: new Date(now).toISOString() };
}

export function cleanCodes(q) { return [...new Set(String(q || '').split(',').map((s) => s.trim().toUpperCase()).filter((c) => /^[0-9A-Z]{6}$/.test(c)))].slice(0, 40); }

const NAVER_H = { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' };
async function naverJson(url) { const r = await fetch(url, { headers: NAVER_H, cf: { cacheTtl: 30, cacheEverything: true } }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }

export default {
  async scheduled(event, env, ctx) {
    const job = cronJob(env, Date.now()).catch((e) => ({ ok: false, error: e.message }));
    if (ctx && ctx.waitUntil) ctx.waitUntil(job); else await job;
  },
  async fetch(request, env) {
    const origin = (env && env.ALLOW_ORIGIN) || '*';
    const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' };
    const json = (o, status = 200, extra) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(extra || {}) } });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const reqOrigin = request.headers.get('Origin');
    if (env && env.ALLOW_ORIGIN && reqOrigin && reqOrigin !== env.ALLOW_ORIGIN) return json({ ok: false, error: '허용되지 않은 주소입니다' }, 403);
    const url = new URL(request.url), route = url.pathname.replace(/\/+$/, '') || '/';
    if (route === '/collect') {
      if (request.method !== 'POST') return json({ ok: false, error: 'POST 로 요청하세요' }, 405);
      try { return json(await startCollect(env, undefined, { codes: cleanCodes(url.searchParams.get('codes')).slice(0, 10) })); } catch (e) { return json({ ok: false, error: e.message }, 502); }
    }
    if (route === '/watchlist') {
      if (request.method !== 'POST') return json({ ok: false, error: 'POST 로 요청하세요' }, 405);
      let inp = null; try { const t = await request.text(); inp = t.length <= 70000 ? JSON.parse(t) : null; } catch (e) { inp = null; }
      try { const o = await syncWatchlist(env, inp); const { status, ...rest } = o; return json(rest, status); } catch (e) { return json({ ok: false, error: e.message }, 502); }
    }
    if (route === '/collect/status') {
      if (!ghReady(env)) return json({ ok: false, setup: true, error: 'Worker에 GH_TOKEN(Secret)과 GH_REPO 설정이 없습니다' });
      try { const more = url.searchParams.get('full') === '1' ? { bot: await latestRun(env, 'bot.yml').catch(() => null), watch: await tgCheck(env) } : {}; return json({ ok: true, v: WORKER_V, at: new Date().toISOString(), run: await latestRun(env), ...more }); } catch (e) { return json({ ok: false, error: e.message }, 502); }
    }
    if (route === '/bars') {
      const codes = cleanCodes(url.searchParams.get('codes')).slice(0, 24), idx = String(url.searchParams.get('idx') || '').split(',').filter((s) => s === 'KOSPI' || s === 'KOSDAQ');
      const n = Math.max(1, Math.min(20, Number(url.searchParams.get('n')) || 10)), now = Date.now(), bars = [], failed = [];
      if (!codes.length && !idx.length) return json({ ok: false, error: 'codes 가 필요합니다 (예: /bars?codes=005930)' }, 400);
      await Promise.all([
        ...codes.map(async (c) => {
          try {
            const [p, f] = await Promise.all([naverJson(`${DAILY}${c}/daily-prices/paged?size=${n}&index=0`), naverJson(`${SRC}${c}/trend?pageSize=${n}`).catch(() => [])]);
            bars.push({ code: c, p: dailyRows(p, now), f: flowRows(f, now) });
          } catch (e) { failed.push(c); }
        }),
        ...idx.map(async (s) => { try { bars.push({ code: s, p: priceRows(await naverJson(`${IDX}${s}/price?pageSize=${n}&page=1`), now), f: [] }); } catch (e) { failed.push(s); } }),
      ]);
      return json({ ok: bars.length > 0, at: new Date(now).toISOString(), basis: 'krx', bars, failed });
    }
    const codes = cleanCodes(url.searchParams.get('codes'));
    if (!codes.length) return new Response(JSON.stringify({ ok: false, error: 'codes 가 필요합니다 (예: ?codes=005930,000660)' }), { status: 400, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
    const quotes = [], failed = [];
    await Promise.all(codes.map(async (c) => {
      try {
        const r = await fetch(SRC + c + '/basic', { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, cf: { cacheTtl: 5, cacheEverything: true } });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const q = parseNaverBasic(await r.json(), c); if (!q) throw new Error('형식');
        quotes.push(q);
      } catch (e) { failed.push(c); }
    }));
    return new Response(JSON.stringify({ ok: quotes.length > 0, at: new Date().toISOString(), quotes, failed }), { status: 200, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=5' } });
  },
};
