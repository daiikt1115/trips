// 「我的旅程」畫面：登入、新增、複製、封存、刪除、旅程連結
'use strict';

const CURRENCIES = {
  TWD: ['台幣', 'NT$', 0, 1], JPY: ['日圓', '¥', 0, 0.21], KRW: ['韓元', '₩', 0, 0.023], USD: ['美元', 'US$', 2, 31], EUR: ['歐元', '€', 2, 35],
  HKD: ['港幣', 'HK$', 1, 4], MOP: ['澳門幣', 'MOP$', 1, 3.9], CNY: ['人民幣', 'CN¥', 2, 4.3], SGD: ['新加坡幣', 'S$', 2, 24], MYR: ['馬幣', 'RM', 2, 7.3],
  THB: ['泰銖', '฿', 0, 0.95], VND: ['越南盾', '₫', 0, 0.0012], GBP: ['英鎊', '£', 2, 41], AUD: ['澳幣', 'A$', 2, 20], CAD: ['加幣', 'C$', 2, 22]
};
const EURO = 'AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK'.split(' ');
const COUNTRY_CUR = { TW: 'TWD', JP: 'JPY', KR: 'KRW', US: 'USD', HK: 'HKD', MO: 'MOP', CN: 'CNY', SG: 'SGD', MY: 'MYR', TH: 'THB', VN: 'VND', GB: 'GBP', AU: 'AUD', CA: 'CAD' };
const curOfCountry = c => COUNTRY_CUR[c] || (EURO.includes(c) ? 'EUR' : '');
const curObj = c => { const [name, symbol, decimals, rate] = CURRENCIES[c]; return { code: c, name, symbol, decimals, rate }; };
const LANGS = { TW: 'zh-TW', HK: 'zh-HK', MO: 'zh-HK', JP: 'ja', KR: 'ko', CN: 'zh-CN', TH: 'th', VN: 'vi', US: 'en', GB: 'en', AU: 'en', CA: 'en', SG: 'en', FR: 'fr', DE: 'de', ES: 'es', IT: 'it' };
const THEMES = [
  ['海藍', '#5b7f95', '#f1f3f4', '#fdfefe', '#33404a'], ['抹茶', '#7a8b5c', '#f4f1e8', '#fffdf9', '#3e4232'], ['櫻花', '#b9707f', '#f7f0f0', '#fffdfd', '#4a3a3d'],
  ['夕陽', '#b8734a', '#f6f1ea', '#fffdfa', '#473a30'], ['紫藤', '#7d6f9c', '#f3f1f6', '#fefdff', '#3b3747'], ['墨黑', '#4c5258', '#f2f2f1', '#fefefe', '#2e3235']
];
const themeObj = ([, main, bg, card, text]) => ({ main, bg, card, text });

// 台灣縣市直接內建：只打「高雄」「花蓮」時，地圖服務會先查到外國同名的地方
const TW_CITIES = { 台北市: [25.0375, 121.5637], 新北市: [25.0122, 121.4654], 基隆市: [25.1283, 121.7419], 桃園市: [24.9937, 121.301], 新竹市: [24.8039, 120.9647], 新竹縣: [24.8387, 121.0177], 苗栗縣: [24.5602, 120.8214],
  台中市: [24.1477, 120.6736], 彰化縣: [24.0809, 120.5385], 南投縣: [23.9099, 120.6847], 雲林縣: [23.7092, 120.5433], 嘉義市: [23.4801, 120.4491], 嘉義縣: [23.4589, 120.2927], 台南市: [22.9997, 120.227], 高雄市: [22.6273, 120.3014],
  屏東縣: [22.6762, 120.4929], 宜蘭縣: [24.7571, 121.753], 花蓮縣: [23.9872, 121.6016], 台東縣: [22.7583, 121.1444], 澎湖縣: [23.5711, 119.5793], 金門縣: [24.4368, 118.3186], 連江縣: [26.1602, 119.9517] };
// 查城市的座標和國家（OpenStreetMap，只會送出你輸入的城市名）。時區由天氣服務依座標判斷
async function searchCity(q) {
  const t = q.replace(/臺/g, '台').replace(/^馬祖$/, '連江');
  const tw = Object.entries(TW_CITIES).filter(([n]) => n === t || n.slice(0, -1) === t).map(([name, [lat, lon]]) => ({ name, lat, lon, tz: 'Asia/Taipei', country: 'TW', where: '台灣' }));
  if (tw.length) return tw;
  const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=8&accept-language=zh-TW,zh-Hant,zh&q=' + encodeURIComponent(q));
  if (!r.ok) throw new Error('查詢失敗');
  const all = await r.json(), seen = new Set();
  // 有些城市（例如京都）只會查到車站，座標一樣可以用
  const pick = ks => all.filter(c => ks.includes(c.class));
  return [...pick(['boundary', 'place']), ...pick(['railway'])].map(c => {
    const a = c.address || {}, parts = String(c.display_name || '').split(/,\s*/);
    return { name: (c.name || parts[0]) + (c.class === 'railway' ? '（車站）' : ''), lat: +(+c.lat).toFixed(4), lon: +(+c.lon).toFixed(4), tz: 'auto', country: String(a.country_code || '').toUpperCase(), where: parts.slice(1).filter(x => !/^\d/.test(x)).slice(-2).join('・') };
  }).filter(c => { const k = c.name + c.where; return !seen.has(k) && seen.add(k); }).slice(0, 5);
}
// 在 box 裡列出結果，點了才採用
async function cityPicker(q, box, onPick) {
  if (!q) { box.innerHTML = '<div class="sub">先輸入城市名稱</div>'; return; }
  box.innerHTML = '<div class="sub">查詢中…</div>';
  let l;
  try { l = await searchCity(q); } catch (e) { box.innerHTML = '<div class="sub warn">查不到，請確認有網路</div>'; return; }
  if (!l.length) { box.innerHTML = '<div class="sub warn">找不到，換當地文字或英文試試（例：Osaka）</div>'; return; }
  box.innerHTML = l.map((c, i) => `<button type="button" class="cityopt" data-i="${i}"><b>${esc(c.name)}</b> <span class="sub">${esc(c.where)}</span></button>`).join('');
  box.querySelectorAll('.cityopt').forEach(b => b.onclick = () => onPick(l[+b.dataset.i]));
}

const mdTxt = s => validDate(s) ? `${+s.slice(5, 7)}/${+s.slice(8)}` : '';
const isPast = t => validDate(t.end) && t.end < todayStr();
let tripsMsg = '', joinDraft = '';

function tripCard(t) {
  return `<div class="card lrow tripcard" data-trip="${esc(t.id)}">
    <div class="body"><div class="name"><b>${esc(t.name || '未命名')}</b>${t.id === GS.get('current', '') ? '<span class="tag">目前</span>' : ''}${t.mine ? '' : '<span class="tag">同行</span>'}</div>
    <div class="meta">${validDate(t.start) ? `${t.start.slice(0, 4)}　${mdTxt(t.start)} – ${mdTxt(t.end)}` : ''}${t.gone ? '　<span class="warn">已從雲端刪除</span>' : ''}</div></div>
    <button class="btn ghost sm" data-tmenu="${esc(t.id)}" aria-label="管理">⋯</button></div>`;
}
function drawTrips() {
  const all = tripList().sort((a, b) => (isPast(a) - isPast(b)) || (isPast(a) ? -1 : 1) * String(a.start || '').localeCompare(String(b.start || '')));
  const live = all.filter(t => !t.archived), arch = all.filter(t => t.archived), a = GS.get('auth', null);
  $('#app').innerHTML = `
    <section class="hero"><h1>我的旅程</h1><div class="sub">${live.length ? `${live.length} 趟` : '從這裡開始'}</div></section>
    ${SB_BADKEY ? '<div class="wxwarn" style="margin-bottom:12px">⚠ config.js 裡貼到有完整權限的金鑰（secret／service_role）。請立刻到 Supabase 停用它，改貼 Publishable key。</div>' : !SB_READY ? '<div class="wxwarn" style="margin-bottom:12px">還沒設定 Supabase，請照「設定步驟.md」填好 config.js。</div>' : ''}
    ${tripsMsg ? `<div class="wxwarn" style="margin-bottom:12px" id="trips-msg">${esc(tripsMsg)}</div>` : ''}
    ${live.map(tripCard).join('') || (a ? '<div class="empty">還沒有旅程</div>' : '')}
    ${a ? '<button class="btn block" id="t-new">＋ 新增旅程</button>' : ''}
    ${arch.length ? `<details class="arch"><summary>已封存 ${arch.length} 趟</summary>${arch.map(tripCard).join('')}</details>` : ''}
    <div class="card" style="margin-top:20px"><label style="margin-top:0">有旅程連結？貼在這裡打開</label>
      <div class="mf"><input id="t-code" value="${esc(joinDraft)}" placeholder="https://…#join/…" autocapitalize="off" autocomplete="off"><button class="btn" id="t-join">打開</button></div>
      <div class="sub" style="margin-top:6px">把 App 加到主畫面後，第一次從圖示打開也要貼一次。</div></div>
    ${a ? `<div class="sublink sub">已登入 ${esc(a.email)}　<a href="#" id="t-logout">登出</a></div>`
      : `<form class="card" id="t-login"><b>旅程主人登入</b><div class="sub">只有要新增、管理旅程的人需要登入。同行者用連結就好。</div>
      <label>Email</label><input id="l-email" type="email" autocomplete="username" required>
      <label>密碼</label><input id="l-pw" type="password" autocomplete="current-password" required>
      <button class="btn block" style="margin-top:14px">登入</button></form>`}`;
  document.querySelectorAll('[data-trip]').forEach(c => c.onclick = e => { if (!e.target.closest('[data-tmenu]')) openTrip(c.dataset.trip); });
  document.querySelectorAll('[data-tmenu]').forEach(b => b.onclick = () => tripMenu(tripOf(b.dataset.tmenu)));
  const on = (id, f) => { const el = $(id); if (el) el.onclick = f; };
  on('#t-new', () => newTripForm());
  on('#t-join', () => {
    const code = codeFrom($('#t-code').value);
    if (!code) { toast('連結不完整，請整段貼上'); return; }
    location.href = location.pathname + '#join/' + code;
    if (!QS.has('trips')) location.reload();
  });
  on('#t-logout', async e => { e.preventDefault(); if (confirm('登出？已經打開過的旅程還是可以用。')) { await logout(); drawTrips(); } });
  const f = $('#t-login');
  if (f) f.onsubmit = async e => {
    e.preventDefault();
    const b = f.querySelector('button'); b.disabled = true;
    try { await login($('#l-email').value.trim(), $('#l-pw').value); await refreshMyTrips(); tripsMsg = ''; drawTrips(); }
    catch (err) { toast(err.message); b.disabled = false; }
  };
}
async function showTrips(msg = '', draft = '') {
  tripsMsg = msg; joinDraft = draft;
  document.title = '我的旅程'; applyTheme(null); $('.tabbar').classList.add('hidden');
  drawTrips();
  if (!loggedIn()) return;
  try { await refreshMyTrips(); } catch (e) { tripsMsg = tripsMsg || e.message; }
  if ($('#modal').classList.contains('hidden')) drawTrips();
}

function tripMenu(t) {
  const own = t.mine && loggedIn() && !t.gone;
  openModal(t.name || '旅程', `
    ${t.gone ? '' : '<button class="btn block" id="m-link">🔗 傳旅程連結給同行者</button><div class="sub" style="margin:4px 2px 12px">拿到連結的人不用登入，就能看和改這趟旅程。只傳給一起去的人。</div>'}
    ${own ? `<button class="btn ghost block" id="m-rotate">更換連結（舊連結失效）</button>
    <button class="btn ghost block" id="m-copy">複製成新旅程</button>
    <button class="btn ghost block" id="m-arch">${t.archived ? '取消封存' : '封存'}</button>
    <button class="btn danger block" id="m-del">刪除旅程</button>` : `<button class="btn danger block" id="m-forget">從這支手機移除</button>`}
    <div class="btns"><button class="btn ghost" data-close>返回</button></div>`);
  const on = (id, f) => { const el = $(id); if (el) el.onclick = async () => { el.disabled = true; try { await f(); } catch (e) { toast(e.message); } el.disabled = false; }; };
  on('#m-link', () => shareInvite(t));
  on('#m-rotate', async () => {
    if (!confirm('更換後，舊連結立刻失效。所有同行者都要用新連結重新打開一次，他們手機上的資料會保留。確定？')) return;
    const code = await ownerRpc('trip_rotate', { p_id: t.id });
    rememberTrip({ id: t.id, code }); closeModal(); drawTrips(); await shareInvite({ ...t, code });
  });
  on('#m-copy', async () => { const { docs } = await openByCode(t.code); closeModal(); newTripForm(Object.fromEntries(docs.map(d => [d.key, d.value]))); });
  on('#m-arch', async () => { await ownerRpc('trip_archive', { p_id: t.id, p_archived: !t.archived }); rememberTrip({ id: t.id, archived: !t.archived }); closeModal(); drawTrips(); });
  on('#m-del', async () => {
    const v = prompt(`刪除後，所有人的行程、花費、購物清單都會從雲端永久消失，不能復原。\n要保留的話，請先到旅程裡「備份全部資料」，或改用「封存」。\n\n確定刪除請輸入旅程名稱：${t.name}`);
    if (v == null) return;
    if (v.trim() !== String(t.name).trim()) { toast('名稱不一樣，沒有刪除'); return; }
    await ownerRpc('trip_delete', { p_id: t.id }); forgetTrip(t.id); closeModal(); toast('已刪除'); drawTrips();
  });
  on('#m-forget', () => {
    if (!confirm('從這支手機移除這趟旅程？還沒同步的資料會消失。之後要再打開，需要旅程連結。')) return;
    forgetTrip(t.id); closeModal(); drawTrips();
  });
}

// ---------- 新增／複製旅程 ----------
const DEFAULT_CHECKS = ['護照／身分證', '機票／車票', '現金', '信用卡', 'eSIM／網卡', '住宿訂房確認', '行動電源、充電線', '雨具', '常備藥'];
// 換日期時，行程依「第幾天」移動；多出來的日子的行程放到待排
function shiftPlan(plan, dates) {
  const pool = [...(plan.pool || [])], days = plan.days || [];
  days.slice(dates.length).forEach(d => pool.push(...d.items));
  return { version: 1, days: dates.map((date, i) => ({ date, title: (days[i] || {}).title || '', items: (days[i] || {}).items || [] })), pool };
}
function buildTrip({ name, start, end, city, cityName, cur, members, from }) {
  const dates = datesBetween(start, end);
  const base = from ? clone(from.config) : {
    theme: themeObj(THEMES[tripList().length % THEMES.length]), currency: curObj(cur || 'TWD'),
    weather: city ? [{ id: uid(), city: cityName || city.name, lat: city.lat, lon: city.lon, tz: city.tz, days: [] }] : [],
    map: { city: cityName || '', country: city ? city.country.toLowerCase() : '', lang: (city && LANGS[city.country]) || 'zh-TW', hub: '', maxKm: 300 },
    areas: [], members: members.map((n, i) => ({ id: 'abcdefghijklmnopqrst'[i], name: n })), title: cityName || name, shortName: cityName || name
  };
  const config = { ...base, appName: name, start, end };
  if (from) config.title = from.config.title;
  const move = from ? dayDiff(from.config.start, start) : 0;
  const shift = (l, ks) => (l || []).map(x => { const o = { ...x }; ks.forEach(k => { if (validDate(o[k])) o[k] = addDays(o[k], move); }); return o; });
  return { config, plan: shiftPlan(from ? clone(from.plan || {}) : {}, dates), places: (from && from.places) || {}, transport: (from && from.transport) || [], extras: (from && from.extras) || {},
    glists: (from && from.glists) || [], journeys: shift(from && from.journeys, ['date']), stays: shift(from && from.stays, ['from', 'to']) };
}
function newTripForm(from) {
  const c = from && from.config;
  let city = null, curTouched = false;
  openModal(from ? '複製成新旅程' : '新增旅程', `
    <label>旅程名稱</label><input id="n-name" value="${c ? esc(c.appName + '（複製）') : ''}" placeholder="例：大阪 2027" maxlength="40">
    ${from ? '' : `<label>主要城市<span class="sub">　用來顯示天氣和找地圖，可以留空</span></label>
    <div class="mf"><input id="n-city" placeholder="例：大阪"><button type="button" class="btn ghost" id="n-find">查詢</button></div><div id="n-cities"></div>`}
    <div class="row2"><div><label>出發日</label><input id="n-start" type="date"></div><div><label>回程日</label><input id="n-end" type="date"></div></div>
    ${from ? '<div class="sub" style="margin-top:8px">會複製設定、行程、地點、交通、住宿和清單，日期依「第幾天」移動。花費和購物清單不會複製。</div>' : `
    <label>當地幣別</label><select id="n-cur">${Object.entries(CURRENCIES).map(([k, v]) => `<option value="${k}">${v[0]}（${k}）</option>`).join('')}</select>
    <label>同行者<span class="sub">　用逗號或空格分開，第一個是你</span></label><input id="n-mem" placeholder="例：小明、小美">`}
    <div class="sub" style="margin-top:8px">之後都可以在「更多 → 旅程設定」修改。</div>
    <div class="btns"><button class="btn ghost" data-close>取消</button><button class="btn" id="n-save">建立</button></div>`);
  if (!from) {
    $('#n-cur').onchange = () => { curTouched = true; };
    $('#n-city').oninput = () => { city = null; $('#n-cities').innerHTML = ''; };
    $('#n-find').onclick = () => cityPicker($('#n-city').value.trim(), $('#n-cities'), x => {
      city = x; $('#n-cities').innerHTML = `<div class="sub">✓ ${esc(x.name)}　${esc(x.where)}</div>`;
      const k = curOfCountry(x.country); if (k && !curTouched) $('#n-cur').value = k;
    });
  }
  $('#n-start').onchange = () => { const s = $('#n-start').value; if (validDate(s) && (from || !$('#n-end').value || $('#n-end').value < s)) $('#n-end').value = addDays(s, from ? dayDiff(c.start, c.end) : 2); };
  $('#n-save').onclick = async () => {
    const name = $('#n-name').value.trim(), start = $('#n-start').value, end = $('#n-end').value;
    if (!name) { toast('請輸入旅程名稱'); return; }
    if (!validDate(start) || !validDate(end)) { toast('請選出發日和回程日'); return; }
    if (end < start) { toast('回程日不能早於出發日'); return; }
    if (dayDiff(start, end) >= MAX_DAYS) { toast(`最多 ${MAX_DAYS} 天`); return; }
    const cityName = from ? '' : $('#n-city').value.trim();
    if (cityName && !city && !confirm('還沒按「查詢」選城市，這樣不會有天氣。先建立，之後再到設定裡加？')) return;
    const members = from ? [] : $('#n-mem').value.split(/[,，、\s]+/).filter(Boolean).slice(0, 20);
    const docs = buildTrip({ name, start, end, city, cityName, cur: from ? '' : $('#n-cur').value, members: members.length ? members : ['我'], from });
    const b = $('#n-save'); b.disabled = true;
    try { const r = await ownerRpc('trip_create', { p_docs: docs }); rememberTrip({ id: r.id, code: r.code, name, start, end, mine: true, archived: false }); await openByCode(r.code); openTrip(r.id); }
    catch (e) { toast(e.message); b.disabled = false; }
  };
}

// ---------- 唯讀長連結（內容直接放在網址裡）----------
const b64u = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = s => { const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/')); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
async function packView(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  if (window.CompressionStream) {
    const st = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return 'z' + b64u(new Uint8Array(await new Response(st).arrayBuffer()));
  }
  return 'j' + b64u(bytes);
}
async function unpackView(s) {
  const bytes = unb64u(s.slice(1));
  if (s[0] === 'z') {
    const st = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return JSON.parse(await new Response(st).text());
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}
