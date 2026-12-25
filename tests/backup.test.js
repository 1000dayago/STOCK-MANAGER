const assert = require('assert'), B = require('../tools/backup.js');
let ok = 0; const t = async (n, f) => { try { await f(); ok++; console.log('✓', n); } catch (e) { console.log('✗', n, e.stack); process.exitCode = 1; } };
const sa = { project_id: 'p' }, DAY = 86400000, T0 = Date.UTC(2026, 11, 1, 13); // 22시(KST)
// 가짜 Firestore REST: 문서 = Map(경로 → fields). 목록은 2개씩 나눠 줌(쪽 넘김 확인)
function fake(docs, hook) {
  const base = '/documents/users/u/', res = (s, j) => ({ ok: s < 300, status: s, json: async () => j });
  return async (url, o = {}) => {
    const u = new URL(url), p = decodeURIComponent(u.pathname.split(base)[1]), m = o.method || 'GET'; assert.equal(o.headers.authorization, 'Bearer tok'); if (hook) { const h = hook(m, p); if (h) return res(h, {}); }
    if (m === 'PATCH') { const b = JSON.parse(o.body); assert.ok(b.fields.json.stringValue.length < 1000000, '문서 1MB 한도'); docs.set(p, b.fields); return res(200, {}); }
    if (m === 'DELETE') { docs.delete(p); return res(200, {}); }
    if (!p.includes('/')) { const all = [...docs.keys()].filter((k) => k.startsWith(p + '/')).sort(), s = Number(u.searchParams.get('pageToken') || 0); return res(200, { documents: all.slice(s, s + 2).map((k) => ({ name: 'x' + base + k, fields: docs.get(k) })), nextPageToken: s + 2 < all.length ? String(s + 2) : undefined }); }
    return docs.has(p) ? res(200, { fields: docs.get(p) }) : res(404, {});
  };
}
const J = (o) => ({ json: { stringValue: JSON.stringify(o) }, updatedAt: { integerValue: '1' } });
const stock = (n, x) => ({ stocks: Array.from({ length: n }, (_, i) => ({ id: 's' + i, lots: [{ id: 'l' + i }, { id: 'm' + i }], sales: [] })), strategies: [{ id: 'q' }], x });
const world = () => new Map([['app/stock', J(stock(5, 0))], ['app/paper', J({ ids: ['a', 'b'] })], ['app/pa_a', J({ id: 'a' })], ['app/pa_b', J({ id: 'b' })], ['app/server', J({ big: 1 })], ['notes/n1', { html: { stringValue: '<p>사유</p>' }, deleted: { booleanValue: false }, updatedAt: { integerValue: '5' } }], ['notes/n2', { html: { stringValue: '' }, deleted: { booleanValue: true }, updatedAt: { integerValue: '6' } }]]);
const ixOf = (d) => JSON.parse(d.get('backup/index').json.stringValue), full = (d, e) => B.unpack(Array.from({ length: e.parts }, (_, i) => d.get(`backup/${e.id}_${i}`).json.stringValue));
(async () => {
  await t('자동 백업: 모든 문서를 쪽 넘김까지 읽어 원문 그대로 저장, 계산 결과(server)와 지운 글은 뺌, 바뀐 게 없으면 새로 만들지 않음', async () => {
    const d = world(), db = B.api(sa, 'tok', 'u', fake(d)), r = await B.runBackup(db, T0), e = ixOf(d).list[0], o = full(d, e);
    assert.deepEqual(e.sum, { st: 5, lots: 10, sales: 0, strat: 1, pa: 2, notes: 1 }); assert.equal(e.date, '2026-12-01'); assert.deepEqual(Object.keys(o.docs).sort(), ['pa_a', 'pa_b', 'paper', 'stock']); assert.equal(o.docs.stock, d.get('app/stock').json.stringValue); assert.deepEqual(o.notes, [{ key: 'n1', html: '<p>사유</p>', updatedAt: 5 }]); assert.ok(!r.drop);
    const q = await B.runBackup(db, T0 + DAY); assert.ok(q.same); assert.equal(ixOf(d).list.length, 1); assert.equal(ixOf(d).at, T0 + DAY);
  });
  await t('자동 백업: 최근 7개 + 매월 첫 백업만 남기고 조각도 지움, 같은 날은 마지막 것 하나, 큰 자료는 나눠 저장', async () => {
    const d = world(), db = B.api(sa, 'tok', 'u', fake(d)); for (let i = 0; i < 70; i++) { d.set('app/stock', J(stock(5, i))); await B.runBackup(db, T0 + i * DAY); }
    d.set('app/stock', J(stock(5, 'again'))); await B.runBackup(db, T0 + 69 * DAY + 1000);
    const L = ixOf(d).list; assert.deepEqual(L.map((x) => x.date), ['2027-02-08', '2027-02-07', '2027-02-06', '2027-02-05', '2027-02-04', '2027-02-03', '2027-02-02', '2027-02-01', '2027-01-01', '2026-12-01']);
    assert.equal([...d.keys()].filter((k) => /^backup\//.test(k)).length, 1 + L.reduce((a, x) => a + x.parts, 0)); assert.equal(JSON.parse(full(d, L[0]).docs.stock).x, 'again');
    d.set('app/pa_a', J({ id: 'a', r: require('crypto').randomBytes(1500000).toString('base64') })); await B.runBackup(db, T0 + 71 * DAY); const e = ixOf(d).list[0]; assert.ok(e.parts >= 3); assert.equal(full(d, e).docs.pa_a, d.get('app/pa_a').json.stringValue);
  });
  await t('자동 백업: 기록이 절반 넘게 줄면 직전 백업을 고정해 오래 지나도 안 지움', async () => {
    const d = world(), db = B.api(sa, 'tok', 'u', fake(d)); await B.runBackup(db, T0); d.set('app/stock', J(stock(5, 1))); await B.runBackup(db, T0 + DAY);
    d.set('app/stock', J(stock(1, 1))); const r = await B.runBackup(db, T0 + DAY + 5); assert.ok(r.drop && r.prev.date === '2026-12-02'); for (let i = 2; i < 40; i++) { d.set('app/stock', J(stock(1, i))); assert.ok(!(await B.runBackup(db, T0 + i * DAY)).drop); }
    const p = ixOf(d).list.find((x) => x.pin); assert.equal(JSON.parse(full(d, p).docs.stock).stocks.length, 5); assert.ok(!B.shrunk({ st: 2, lots: 2, sales: 0, pa: 1 }, { st: 0, lots: 0, sales: 0, pa: 0 }));
  });
  await t('자동 백업: 읽기·쓰기가 하나라도 실패하거나 되읽기가 다르면 목록을 바꾸지 않음(이전 백업 유지), 원본은 건드리지 않음', async () => {
    const d = world(); await B.runBackup(B.api(sa, 'tok', 'u', fake(d)), T0); const was = d.get('backup/index').json.stringValue; d.set('app/stock', J(stock(5, 9)));
    for (const h of [(m, p) => (p === 'notes' ? 503 : 0), (m, p) => (m === 'PATCH' && /_0$/.test(p) ? 500 : 0), (m, p) => (m === 'GET' && /_0$/.test(p) ? 404 : 0), (m, p) => (p === 'backup/index' && m === 'GET' ? 500 : 0)]) { await assert.rejects(() => B.runBackup(B.api(sa, 'tok', 'u', fake(d, h)), T0 + DAY)); assert.equal(d.get('backup/index').json.stringValue, was); }
    const wr = []; await B.runBackup(B.api(sa, 'tok', 'u', fake(d, (m, p) => { if (m !== 'GET') wr.push(p); })), T0 + DAY); assert.ok(wr.length && wr.every((p) => /^backup\//.test(p)));
    d.delete('app/stock'); await assert.rejects(() => B.runBackup(B.api(sa, 'tok', 'u', fake(d)), T0 + 2 * DAY), /자료 문서/);
  });
  console.log(ok + ' passed');
})();
