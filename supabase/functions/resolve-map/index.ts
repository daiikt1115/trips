// 把 Google 地圖短網址展開成完整網址（裡面有店名和座標）
// Supabase → Edge Functions → 新增函式，名稱一定要是 resolve-map，並關閉「Verify JWT」。
// 不是完全開放：每次都會先用旅程代碼向資料庫確認。
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, content-type, authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (o) => new Response(JSON.stringify(o), { headers: { ...CORS, 'Content-Type': 'application/json' } });

// 只連 Google 的網址，轉址後也一樣要檢查
function isGoogle(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && !x.port && !x.username &&
      (/^(maps\.app\.)?goo\.gl$/.test(x.hostname) || /^((www|maps|consent)\.)?google\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/.test(x.hostname));
  } catch { return false; }
}
const HAS_LL = /!3d-?\d+\.\d+!4d-?\d+\.\d+|@-?\d+\.\d+,-?\d+\.\d+/;

// 座標離旅程城市太遠就不採用
function okLL(la, lo, geo) {
  if (!(Math.abs(la) <= 90 && Math.abs(lo) <= 180) || (la === 0 && lo === 0)) return false;
  const cs = Array.isArray(geo.centers) ? geo.centers : [];
  if (!cs.length) return true;
  return cs.some((c) => Math.hypot((la - c[0]) * 111, (lo - c[1]) * 111 * Math.cos(c[0] * Math.PI / 180)) <= (Number(geo.maxKm) || 300));
}
function llFromHtml(html, geo) {
  const pats = [/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /center=(-?\d+\.\d+)(?:%2C|,)(-?\d+\.\d+)/, /\/@(-?\d+\.\d+),(-?\d+\.\d+),\d+(?:\.\d+)?z/, /\[null,null,(-?\d+\.\d+),(-?\d+\.\d+)\]/];
  for (const p of pats) { const m = html.match(p); if (m && okLL(+m[1], +m[2], geo)) return [+m[1], +m[2]]; }
  const v = html.match(/APP_INITIALIZATION_STATE=\[\[\[(-?\d+\.?\d*),(-?\d+\.\d+),(-?\d+\.\d+)\]/);
  return v && okLL(+v[3], +v[2], geo) ? [+v[3], +v[2]] : null;
}
const get = (u, init = {}) => fetch(u, { ...init, redirect: 'manual', signal: AbortSignal.timeout(8000) });

async function resolve(url, geo) {
  let u = url;
  for (let i = 0; i < 6; i++) {
    if (!isGoogle(u)) throw new Error('不是 Google 地圖連結');
    const r = await get(u);
    const loc = r.headers.get('location');
    await r.body?.cancel();
    if (!(r.status >= 300 && r.status < 400 && loc)) break;
    u = new URL(loc, u).href;
    if (new URL(u).hostname.startsWith('consent.')) u = new URL(u).searchParams.get('continue') || u;
    if (/\/maps\/(place|search)\/|[?&]q=|@-?\d+\.\d+,-?\d+\.\d+/.test(u)) break;
  }
  if (!isGoogle(u)) throw new Error('不是 Google 地圖連結');
  // 網址只有店名沒有座標時，再從地圖頁面裡找
  if (!HAS_LL.test(u)) {
    try {
      const r = await get(u, { headers: { 'Accept-Language': String(geo.lang || 'zh-TW').replace(/[^\w-]/g, '') + ',zh-TW;q=0.8,en;q=0.6' } });
      const ll = llFromHtml(await r.text(), geo);
      if (ll) u += (u.includes('#') ? '' : '#') + '@' + ll[0].toFixed(6) + ',' + ll[1].toFixed(6);
    } catch { /* 讀不到座標沒關係，App 會改用店名或地址查 */ }
  }
  return u;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const { code, url, geo } = await req.json();
    const chk = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/rpc/trip_ok', {
      method: 'POST', headers: { apikey: req.headers.get('apikey') || '', 'Content-Type': 'application/json' }, body: JSON.stringify({ p_code: String(code || '') }),
    });
    if (!chk.ok || (await chk.json()) !== true) return reply({ ok: false, error: '旅程連結無效' });
    return reply({ ok: true, url: await resolve(String(url || ''), geo || {}) });
  } catch (e) {
    return reply({ ok: false, error: String((e && e.message) || e) });
  }
});
