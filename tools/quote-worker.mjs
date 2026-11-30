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
 * 주의: 네이버 모바일 증권의 비공식 주소를 씁니다. 주소·형식이 바뀌면 동작하지 않을 수 있고, 투자 판단·주문의 근거로 쓰기 전에 증권사 화면으로 확인하세요.
 */
const SRC = 'https://m.stock.naver.com/api/stock/';
const toNum = (v) => { const n = Number(String(v == null ? '' : v).replace(/,/g, '')); return Number.isFinite(n) ? n : null; };

// 네이버 모바일 증권 /basic 응답 한 건 → 앱이 쓰는 모양. 형식이 다르면 null.
export function parseNaverBasic(j, code) {
  if (!j || typeof j !== 'object') return null;
  const price = toNum(j.closePrice); if (!(price > 0)) return null;
  const mag = Math.abs(toNum(j.compareToPreviousClosePrice) || 0), kind = String((j.compareToPreviousPrice && j.compareToPreviousPrice.code) || '');
  const sign = kind === '4' || kind === '5' ? -1 : kind === '3' ? 0 : 1; // 1 상한 · 2 상승 · 3 보합 · 4 하한 · 5 하락
  const change = sign * mag, pct = sign * Math.abs(toNum(j.fluctuationsRatio) || 0);
  return { code: String(j.itemCode || code || ''), name: String(j.stockName || ''), price, prev: price - change, change, pct, status: String(j.marketStatus || ''), session: String(j.marketSessionType || ''), time: String(j.localTradedAt || ''), delay: String(j.delayTimeName || '') };
}

export function cleanCodes(q) { return [...new Set(String(q || '').split(',').map((s) => s.trim().toUpperCase()).filter((c) => /^[0-9A-Z]{6}$/.test(c)))].slice(0, 40); }

export default {
  async fetch(request, env) {
    const origin = (env && env.ALLOW_ORIGIN) || '*';
    const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const reqOrigin = request.headers.get('Origin');
    if (env && env.ALLOW_ORIGIN && reqOrigin && reqOrigin !== env.ALLOW_ORIGIN) return new Response(JSON.stringify({ ok: false, error: '허용되지 않은 주소입니다' }), { status: 403, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
    const codes = cleanCodes(new URL(request.url).searchParams.get('codes'));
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
