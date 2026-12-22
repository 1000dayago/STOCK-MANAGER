// Worker(예약 수집·아침 주문) 시험: node tests/worker.mjs — GitHub 응답은 가짜(네트워크 없음)
import assert from 'node:assert/strict';
import { startCollect, startBot, cronJob } from '../tools/quote-worker.mjs';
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
