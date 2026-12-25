#!/usr/bin/env node
/* tools/backup.js - 자동 백업: 내 Firestore의 자료(매매 기록·전략·설정, 가상 계좌, 매매 사유 글)를 같은 계정 안 users/{uid}/backup 에 날짜별로 복사합니다.
   사진은 용량이 커서 넣지 않습니다. 원본은 읽기만 하고 고치지 않습니다. 되돌리기는 앱(ui-backup.js)에서 합니다.
   환경 변수(GitHub Secrets): FIREBASE_SA, FB_UID (없으면 건너뜀), TG_TOKEN, TG_CHAT(실패·기록 급감 알림)
   저장 모양: backup/index {v, at(마지막 확인), list:[{id, date, at, parts, hash, size, sum, pin?}]} + backup/<id>_<번호> (gzip+base64 조각)
   ※ 공개 저장소의 Actions 기록에는 성공/실패만 씁니다. */
'use strict';
const zlib = require('zlib'), crypto = require('crypto');
const N = require('./notify.js');
const PART = 900000, DAYS = 7, MONTHS = 12, PINS = 3, SKIP = new Set(['server', 'broker']); // server·broker = 매일 다시 만들어지는 계산 결과

const kstDate = (t) => new Date(t + 9 * 3600000).toISOString().slice(0, 10);
function api(sa, tok, uid, fetchFn) {
  const f = fetchFn || fetch, base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/databases/(default)/documents/users/${encodeURIComponent(uid)}/`, auth = { authorization: 'Bearer ' + tok };
  const val = (v) => (!v ? null : 'stringValue' in v ? v.stringValue : 'integerValue' in v ? Number(v.integerValue) : 'doubleValue' in v ? v.doubleValue : 'booleanValue' in v ? v.booleanValue : null);
  const plain = (d) => { const o = {}; for (const k of Object.keys(d.fields || {})) o[k] = val(d.fields[k]); return o; };
  return {
    async list(col) { const out = []; let pt = ''; do { const r = await f(`${base}${col}?pageSize=100${pt ? '&pageToken=' + encodeURIComponent(pt) : ''}`, { headers: auth }); if (!r.ok) throw new Error('목록 읽기 실패(' + r.status + ')'); const j = await r.json(); for (const d of j.documents || []) out.push([d.name.split('/').pop(), plain(d)]); pt = j.nextPageToken || ''; } while (pt); return out; },
    async get(path) { const r = await f(base + path, { headers: auth }); if (r.status === 404) return null; if (!r.ok) throw new Error('읽기 실패(' + r.status + ')'); return plain(await r.json()); },
    async put(path, json) { const r = await f(base + path, { method: 'PATCH', headers: Object.assign({ 'content-type': 'application/json' }, auth), body: JSON.stringify({ fields: { json: { stringValue: json }, updatedAt: { integerValue: String(Date.now()) } } }) }); if (!r.ok) throw new Error('쓰기 실패(' + r.status + ')'); },
    async del(path) { const r = await f(base + path, { method: 'DELETE', headers: auth }); if (!r.ok && r.status !== 404) throw new Error('지우기 실패(' + r.status + ')'); },
  };
}
// 요약(목록 화면·급감 확인용): 종목·매수 순번·매도 기록·전략·가상 계좌·매매 사유 수
function sumOf(docs, notes) {
  let s = {}; try { s = JSON.parse(docs.stock || '{}'); } catch (e) { s = {}; } const st = s.stocks || [], n = (k) => st.reduce((a, x) => a + ((x && x[k]) || []).length, 0);
  return { st: st.length, lots: n('lots'), sales: n('sales'), strat: (s.strategies || []).length, pa: Object.keys(docs).filter((k) => /^pa_/.test(k)).length, notes: notes.length };
}
const pack = (obj) => { const z = zlib.gzipSync(JSON.stringify(obj), { level: 9 }).toString('base64'), out = []; for (let i = 0; i < z.length; i += PART) out.push(z.slice(i, i + PART)); return out; };
const unpack = (parts) => JSON.parse(zlib.gunzipSync(Buffer.from(parts.join(''), 'base64')).toString('utf8'));
const hashOf = (docs, notes) => crypto.createHash('sha256').update(JSON.stringify([Object.keys(docs).sort().map((k) => [k, docs[k]]), notes])).digest('hex').slice(0, 16);
// 남길 백업: 최근 7개 + 달마다 첫 백업(12개월) + 고정(기록이 갑자기 줄기 직전, 최근 3개)
function keepOf(list) {
  const L = list.slice().sort((a, b) => b.at - a.at), keep = new Set(L.slice(0, DAYS).map((x) => x.id)), m = new Map();
  for (const x of L) m.set(x.date.slice(0, 7), x.id); [...m.values()].slice(0, MONTHS).forEach((id) => keep.add(id)); L.filter((x) => x.pin).slice(0, PINS).forEach((x) => keep.add(x.id));
  return L.filter((x) => keep.has(x.id));
}
// 기록이 갑자기 절반 넘게 줄었는지(실수로 지웠거나 빈 자료로 덮어쓴 경우)
function shrunk(a, b) { const t = (x) => (x.lots || 0) + (x.sales || 0), big = (p, q, min) => p >= min && q < p / 2; return !!a && (big(t(a), t(b), 4) || big(a.st || 0, b.st || 0, 4) || big(a.pa || 0, b.pa || 0, 2)); }

async function runBackup(db, now) {
  const docs = {}; for (const [id, d] of await db.list('app')) if (!SKIP.has(id) && typeof d.json === 'string') docs[id] = d.json;
  if (!docs.stock) throw new Error('내 자료 문서가 없습니다');
  const notes = (await db.list('notes')).filter(([, d]) => !d.deleted).map(([key, d]) => ({ key, html: d.html || '', updatedAt: d.updatedAt || 0 })).sort((a, b) => (a.key < b.key ? -1 : 1));
  const raw = await db.get('backup/index'), ix = raw && raw.json ? JSON.parse(raw.json) : { v: 1, at: 0, list: [] }, last = ix.list.slice().sort((a, b) => b.at - a.at)[0], hash = hashOf(docs, notes);
  ix.at = now;
  if (last && last.hash === hash) { await db.put('backup/index', JSON.stringify(ix)); return { same: true, ix }; } // 바뀐 것이 없으면 확인 시각만(주말·휴일이 최근 7개를 밀어내지 않게)
  const date = kstDate(now), e = { id: `${date}_${hash.slice(0, 8)}`, date, at: now, parts: 0, hash, size: 0, sum: sumOf(docs, notes) }, parts = pack({ v: 1, date, at: now, docs, notes }), drop = shrunk(last && last.sum, e.sum);
  e.parts = parts.length; e.size = parts.reduce((a, p) => a + p.length, 0);
  for (let i = 0; i < parts.length; i++) await db.put(`backup/${e.id}_${i}`, parts[i]);
  const back = []; for (let i = 0; i < parts.length; i++) { const d = await db.get(`backup/${e.id}_${i}`); back.push((d && d.json) || ''); } // 저장한 것을 다시 읽어 풀어 보고 원본과 같은지 확인한 뒤에만 목록에 올림
  const o = unpack(back); if (hashOf(o.docs, o.notes) !== hash) throw new Error('되읽기 확인 실패');
  if (drop) last.pin = true;
  const all = ix.list.filter((x) => x.id !== e.id && (x.date !== date || x.pin)).concat(e), keep = keepOf(all), ids = new Set(keep.map((x) => x.id)), gone = ix.list.filter((x) => !ids.has(x.id));
  ix.list = keep; await db.put('backup/index', JSON.stringify(ix));
  for (const x of gone) for (let i = 0; i < x.parts; i++) await db.del(`backup/${x.id}_${i}`).catch(() => {}); // 목록을 먼저 바꾼 뒤 지움(중간에 멈춰도 목록에 있는 백업은 온전함)
  return { ix, entry: e, drop, prev: last };
}

async function main() {
  const env = process.env; let sa = null; try { sa = env.FIREBASE_SA ? JSON.parse(env.FIREBASE_SA) : null; } catch (e) { sa = null; }
  if (!sa || !sa.private_key || !env.FB_UID) { console.log('백업 설정 없음(FIREBASE_SA·FB_UID) — 건너뜀'); return; }
  const tell = (t) => (env.TG_TOKEN && env.TG_CHAT ? N.sendTg(env.TG_TOKEN, env.TG_CHAT, t).catch(() => {}) : null);
  try {
    const r = await runBackup(api(sa, await N.tokenOf(sa), env.FB_UID), Date.now());
    if (r.drop) await tell(`⚠️ <b>저장된 기록이 갑자기 줄었습니다.</b>\n직접 지운 것이 아니면 앱 설정 › 동기화·백업 › 자동 백업에서 ${N.esc(r.prev.date)} 자료로 되돌릴 수 있습니다(그 백업은 지우지 않고 보관합니다).`);
    console.log(r.same ? '바뀐 것 없음 — 확인만 함' : '백업 완료(되읽기 확인)');
  } catch (e) { console.log('백업 실패: ' + e.message); await tell('⚠️ 오늘 자동 백업이 실패했습니다. 이전 백업은 그대로 있습니다.'); process.exitCode = 1; }
}
module.exports = { api, runBackup, keepOf, shrunk, sumOf, pack, unpack };
if (require.main === module) main();
