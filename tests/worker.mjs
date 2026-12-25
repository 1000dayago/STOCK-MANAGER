// Worker(예약 수집·아침 주문) 시험: node tests/worker.mjs — GitHub 응답은 가짜(네트워크 없음)
import assert from 'node:assert/strict';
import { startCollect, startBot, cronJob, watch, watchProblems, tgCheck } from '../tools/quote-worker.mjs';
const env = { GH_TOKEN: 'x', GH_REPO: 'a/b' }, K = (s) => Date.parse(s + '+09:00');
let runs = [], sent = [];
globalThis.fetch = async (u, o) => { u = String(u); if (o && o.method === 'POST') { sent.push([u.match(/workflows\/([^/]+)/)[1], JSON.parse(o.body)]); return { status: 204, ok: true }; } return { ok: true, status: 200, json: async () => ({ workflow_runs: runs }) }; };
const run = (at, c, title, status) => ({ id: 1, status: status || 'completed', conclusion: c, event: 'x', display_title: title || '자료 수집', created_at: new Date(K(at)).toISOString() });
const go = async (f, at, r) => { runs = r; sent = []; const x = await f(env, K(at)); return x.started ? sent[0][0] : false; }, col = (e, t) => startCollect(e, t, { cron: true });
const T = '2026-12-15T21:05:46';
assert.equal(await go(col, T, [run('2026-12-15T16:26:57', 'success')]), 'collect.yml'); // 12-15 실제 사례: 16:26 수집이 저녁 수집을 막지 않음
assert.equal(await go(col, T, [run('2026-12-15T20:58:57', 'success')]), false);
assert.equal(await go(col, T, [run('2026-12-15T19:06:00', 'success')]), 'collect.yml'); // 수급이 올라오기 전(20:40 전) 수집은 막지 않음
assert.equal(await go(col, T, [run('2026-12-15T21:01:00', 'success', '자료 수집 (종목)')]), 'collect.yml');
assert.equal(await go(col, T, [run('2026-12-15T21:01:00', 'success', '자료 수집 (종목)'), run('2026-12-15T20:45:00', 'success')]), false);
assert.equal(await go(col, T, [run('2026-12-15T21:00:00', 'failure')]), 'collect.yml');
assert.equal(await go(col, T, [run('2026-12-15T21:00:00', null, '', 'in_progress')]), false);
assert.equal(await go(startBot, '2026-12-16T08:31:20', [run('2026-12-15T11:35:00', 'success')]), 'bot.yml'); assert.deepEqual(sent[0][1], { ref: 'main' });
assert.equal(await go(startBot, '2026-12-16T08:41:20', [run('2026-12-16T08:31:30', 'success')]), false);
assert.equal(await go(startBot, '2026-12-16T08:41:20', [run('2026-12-16T08:31:30', 'failure')]), 'bot.yml');
assert.equal(await go(startBot, '2026-12-16T08:55:00', []), false); // 늦으면 시작하지 않음
assert.equal(await go(startBot, '2026-12-19T08:31:20', []), false); // 토요일
assert.equal(await go(cronJob, '2026-12-16T08:31:20', []), 'bot.yml'); assert.equal(await go(cronJob, T, []), 'collect.yml');
runs = [run('2026-12-15T11:00:00', 'success')]; assert.equal((await startCollect(env, K('2026-12-15T11:05:00'))).started, false); // 버튼은 10분 간격 그대로
console.log('✓ Worker 예약: 저녁 수집·아침 모의 주문 판단');

/* ---------- 멈춤 감시 ---------- */
const E = { GH_TOKEN: 'ghSECRET', GH_REPO: 'a/b', TG_TOKEN: 'tgSECRET', TG_CHAT: '77' }, iso = (s) => new Date(K(s)).toISOString();
const D = '2026-12-29', V = (o, r) => Object.assign({ at: iso(D + 'T21:15:00'), date: D, n: 351, hold: {}, late: [], run: Object.assign({ fullAt: iso(D + 'T21:05:00'), uniAt: iso(D + 'T21:13:00'), px: 0, fl: 0, uni: 0, idx: 0, noFlow: 0 }, r) }, o), HL = (o) => Object.assign({ at: iso(D + 'T21:17:00'), date: D, calc: 'ok', cand: 'ok', save: 'ok', notify: 'ok', paper: 'ok' }, o);
const R1 = (c, u, st, con) => ({ id: 1, status: st || 'completed', conclusion: con === undefined ? 'success' : con, display_title: '자료 수집', created_at: iso(c), updated_at: iso(u || c) }), good = () => ({ collect: [R1(D + 'T21:05:46', D + 'T21:14:00')], signals: [R1(D + 'T21:14:10', D + 'T21:17:00')], v: V(), h: HL(), idx: D });
let W, tg, disp;
const wfetch = async (u, o) => { u = String(u); const j = (x) => ({ ok: true, status: 200, json: async () => x });
  if (u.includes('api.telegram.org')) { if (W.tgFail) return { ok: false, status: 401 }; tg.push([u.split('/').pop(), JSON.parse(o.body)]); return j({ ok: true }); }
  if (u.includes('/dispatches')) { if (W.dispFail) return { ok: false, status: 401 }; disp.push(u); return { ok: true, status: 204 }; }
  if (u.includes('/actions/workflows/')) { if (W.ghFail) return { ok: false, status: 401 }; return j({ workflow_runs: u.includes('signals.yml') ? W.signals : W.collect }); }
  if (u.includes('/index/KOSPI/price')) { if (W.idxFail) return { ok: false, status: 500 }; return j([{ localTradedAt: W.idx }]); }
  if (u.includes('raw.githubusercontent.com/a/b/main/data/verify.json')) return W.v ? j(W.v) : { ok: false, status: 404 };
  if (u.includes('raw.githubusercontent.com/a/b/main/data/health.json')) return W.h ? j(W.h) : { ok: false, status: 404 };
  throw new Error('예상 못 한 주소 ' + u); };
const see = async (at, o, day) => { W = Object.assign(good(), o); tg = []; disp = []; globalThis.fetch = wfetch; const r = await cronJob(E, K((day || D) + 'T' + at)); return { r, n: tg.length, t: tg.map((x) => x[1].text).join('\n'), d: disp.length }; };
let q = await see('22:25:30'); assert.deepEqual([q.n, q.d], [0, 0], '정상이면 조용함'); q = await see('23:25:30'); assert.deepEqual([q.n, q.d], [0, 0]);
q = await see('22:25:30', { collect: [R1(D + 'T19:05:46')] }); assert.equal(q.n, 1); assert.equal(q.d, 1); assert.match(q.t, /저녁 수집이 끝나지 않았습니다/); assert.match(q.t, /다시 시작했습니다.*11시 25분/);
q = await see('22:25:30', { collect: [R1(D + 'T21:05:46', null, null, 'failure')], dispFail: true }); assert.match(q.t, /다시 시작하지도 못했습니다/);
q = await see('23:25:30', { collect: [R1(D + 'T22:25:40', D + 'T22:34:00')], signals: [R1(D + 'T22:34:10', D + 'T22:37:00')], v: V({ at: iso(D + 'T22:33:30') }, { uniAt: iso(D + 'T22:32:00') }), h: HL({ at: iso(D + 'T22:37:00') }) }); assert.match(q.t, /복구됐습니다/); assert.equal(q.n, 1);
q = await see('23:25:30', { collect: [R1(D + 'T22:25:40')] }); assert.match(q.t, /신호 계산이 돌지 않았습니다/, '다시 했는데도 뒤가 안 끝남');
const act = { collect: [R1(D + 'T22:05:46', null, 'in_progress', null)] }; assert.equal((await see('22:25:30', act)).n, 0); assert.match((await see('23:25:30', act)).t, /밤 11시가 넘도록/);
q = await see('22:25:30', { collect: [R1(D + 'T22:12:00', D + 'T22:24:50')], v: V({ at: iso(D + 'T22:24:00') }, { uniAt: iso(D + 'T22:23:00') }) }); assert.equal(q.n, 0, '방금 끝난 수집은 신호 계산을 기다림');
q = await see('22:25:30', { ghFail: true }); assert.match(q.t, /GitHub 수집 기록을 읽지 못했습니다/); assert.match(q.t, /토큰이 만료/); assert(!/SECRET/.test(q.t));
q = await see('22:25:30', { idx: '2026-12-28', collect: [] }); assert.deepEqual([q.n, q.d], [0, 0], '휴장일(화)에는 조용함'); q = await see('22:25:30', { idxFail: true, collect: [] }); assert.match(q.t, /휴장일이면 무시/);
for (const [o, re] of [[{ h: HL({ paper: 'late' }) }, /가상 계좌가/], [{ h: HL({ notify: 'fail' }) }, /내 신호 알림/], [{ h: HL({ cand: 'fail' }) }, /넓은 종목 후보/], [{ h: HL({ calc: 'fail' }) }, /신호 계산이 실패/], [{ h: null }, /돌지 않았/], [{ v: null }, /검산 결과를 읽지/], [{ v: V({ date: '2026-12-28' }) }, /오늘 종가가 들어오지 않았습니다\(마지막 2026-12-28\)/], [{ v: V({}, { uniAt: iso('2026-12-28T21:13:00') }) }, /넓은 종목 시세/], [{ v: V({}, { idx: 1 }) }, /지수를 받지/], [{ v: V({}, { px: 5, uni: 20 }) }, /25개/], [{ v: V({}, { noFlow: 200 }) }, /수급이 없는 종목이 200개/], [{ v: V({ late: Array(30).fill(['1', 'a', 'b']) }) }, /뒤처진 종목이 30개/], [{ v: V({ hold: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i, { k: 'rng' }])) }) }, /이상한 종목이 40개/]]) { q = await see('22:25:30', o); assert.equal(q.n, 1); assert.match(q.t, re); assert.equal((await see('23:25:30', o)).n, 0, '같은 문제를 두 번 보내지 않음'); }
q = await see('22:25:30', { v: V({ hold: { a: { k: 'halt' } }, late: [['1', 'a', 'b']] }, { px: 1, uni: 2, noFlow: 5 }) }); assert.equal(q.n, 0, '몇 종목 빠진 것은 알리지 않음(자료 검산 줄에 나옴)');
{ const M = '2026-12-28', g = { collect: [R1(M + 'T21:05:46', M + 'T21:14:00')], signals: [R1(M + 'T21:14:10', M + 'T21:17:00')], v: V({ at: iso(M + 'T21:15:00'), date: M }, { uniAt: iso(M + 'T21:13:00') }), h: HL({ at: iso(M + 'T21:17:00') }), idx: M }; q = await see('22:25:30', g, M); assert.match(q.t, /감시가 켜져 있습니다/); assert.equal((await see('23:25:30', g, M)).n, 0); q = await see('22:25:30', { idx: '2026-12-24', collect: [] }, M); assert.match(q.t, /휴장일입니다/); assert.equal(q.d, 0); }
W = good(); disp = []; tg = []; W.collect = []; await cronJob({ GH_TOKEN: 'x', GH_REPO: 'a/b' }, K(D + 'T22:25:30')); assert.equal(disp.length, 1); assert.equal(tg.length, 0, '텔레그램 값이 없으면 예전처럼 수집 예약'); disp = []; await cronJob(E, K(D + 'T22:05:30')); assert.equal(disp.length, 1, '22:05 수집 예약은 그대로');
W = good(); tg = []; assert.equal(await tgCheck(E), 'ok'); assert.equal(tg[0][0], 'getChat', '확인만 하고 메시지는 보내지 않음'); W.tgFail = true; assert.equal(await tgCheck(E), 'bad'); assert.equal(await tgCheck({}), 'none');
assert.deepEqual(watchProblems(V(), HL(), K(D + 'T21:05:46'), D), []);
console.log('✓ Worker 멈춤 감시: 정상·휴장일은 조용, 수집 안 됨(다시 시작·복구)·GitHub 오류·부분 실패·가상 계좌 밀림, 월요일 생존 확인, 두 번 보내지 않음, 토큰 가림');
