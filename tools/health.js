#!/usr/bin/env node
/* tools/health.js — ‘매수 신호 알림’의 각 단계가 끝났는지 data/health.json 에 남깁니다(멈춤 감시: tools/quote-worker.mjs 의 watch 가 읽음).
   공개 저장소이므로 성공/실패만 적습니다(계좌 수·종목·금액은 적지 않음).
   환경 변수 H_CALC·H_CAND·H_SAVE·H_NOTIFY = 단계 결과(success/failure/skipped), H_PAPER = ok/late */
'use strict';
const fs = require('fs'), path = require('path');
function healthOf(env, date, now) {
  const r = (v) => (v === 'success' ? 'ok' : v === 'failure' ? 'fail' : 'skip');
  return { v: 1, at: new Date(now == null ? Date.now() : now).toISOString(), date: date || '', calc: r(env.H_CALC), cand: r(env.H_CAND), save: r(env.H_SAVE), notify: r(env.H_NOTIFY), paper: env.H_PAPER === 'late' ? 'late' : 'ok' };
}
module.exports = { healthOf };
if (require.main === module) {
  const dir = path.resolve(process.argv[2] || path.join(__dirname, '../data')); let date = ''; try { date = JSON.parse(fs.readFileSync(path.join(dir, 'signals.json'), 'utf8')).date || ''; } catch (e) { /* 없음 */ }
  const h = healthOf(process.env, date); fs.writeFileSync(path.join(dir, 'health.json'), JSON.stringify(h) + '\n'); console.log('상태 기록: ' + JSON.stringify(h));
}
