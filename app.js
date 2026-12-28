// ===== 旅行 App：單一旅程的所有畫面 =====
// 由 start.js 在決定好旅程（CONFIG、TRIP_ID）之後載入
'use strict';

const DOC_KEYS = [...SHARED, ...PERSONAL];
let viewBy = '';
let me = null;                             // 同行者的 id
let syncing = false, syncTimer = null, syncErr = '', syncAgain = false;
const DOCS = {};                           // 每份同步資料的 { ver, base }，和內容一起存
const LS = {
  get(k, d) {
    if (DOC_KEYS.includes(k)) { const x = readDoc(TRIP_ID, k, me); return x && x.value != null ? x.value : d; }
    try { const v = localStorage.getItem(LS_PREFIX + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; }
  },
  set(k, v) {
    if (VIEWMODE) return;
    try {
      if (DOC_KEYS.includes(k)) { writeDoc(TRIP_ID, k, me, { ...(DOCS[k] || { ver: 0, base: null }), value: v }); scheduleSync(); }
      else localStorage.setItem(LS_PREFIX + k, JSON.stringify(v));
    } catch (e) { toast('儲存失敗：瀏覽器空間不足或被封鎖'); }
  }
};
const WD = ['日', '一', '二', '三', '四', '五', '六'];
const md = s => { const d = parseDate(s); return `${d.getMonth() + 1}/${d.getDate()}`; };
const wd = s => WD[parseDate(s).getDay()];
// ---- 幣別：LOCAL＝當地幣別代碼；國內旅行（TWD）時 DOMESTIC 為 true，隱藏匯率和換算 ----
const CUR = { code: 'TWD', name: '台幣', symbol: 'NT$', decimals: 0, rate: 1, ...(CONFIG.currency || {}) };
const LOCAL = String(CUR.code).toUpperCase(), DOMESTIC = LOCAL === 'TWD', DEC = Math.max(0, +CUR.decimals || 0);
const roundL = n => +(+n || 0).toFixed(DEC);
const loc = n => DOMESTIC ? twd(n) : CUR.symbol + roundL(n).toLocaleString('en-US', { minimumFractionDigits: DEC, maximumFractionDigits: DEC });
const twd = n => 'NT$' + Math.round(n).toLocaleString('en-US');
const SHORT = CONFIG.shortName || CONFIG.appName;
const GEO = { city: '', country: '', lang: 'zh-TW', hub: '', maxKm: 300, ...(CONFIG.map || {}) };
const AREAS = CONFIG.areas || [];
const WXC = CONFIG.weather || [];
const withCity = q => GEO.city && !String(q).includes(GEO.city) ? q + ' ' + GEO.city : q;
const km = (a, b) => Math.hypot((a[0] - b[0]) * 111, (a[1] - b[1]) * 111 * Math.cos(b[0] * Math.PI / 180));
// 自動查到的座標離旅程太遠就不採用（沒設定天氣城市和地區時不檢查）
const GEO_CENTERS = [...WXC.map(c => [c.lat, c.lon]), ...AREAS.map(a => [a[1], a[2]])];
const nearTrip = ll => !GEO_CENTERS.length || GEO_CENTERS.some(c => km(ll, c) <= GEO.maxKm);
const mapUrl = q => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);

// ---------- 狀態 ----------
// 每日行程的日期：由 CONFIG 的 start 到 end 自動產生
const TRIP_DATES = datesBetween(CONFIG.start, CONFIG.end);
const seedPlan = () => shiftPlan({}, TRIP_DATES);
// CONFIG 的日期改過時：補上少的日子；多出來的日子沒有行程才拿掉；日期完全對不上就依第幾天對應
function fitDays(p) {
  if (!p.days.some(d => TRIP_DATES.includes(d.date))) p.days.forEach((d, i) => { if (TRIP_DATES[i]) d.date = TRIP_DATES[i]; });
  const have = new Set(p.days.map(d => d.date));
  TRIP_DATES.forEach(date => { if (!have.has(date)) p.days.push({ date, title: '', items: [] }); });
  p.days = p.days.filter(d => TRIP_DATES.includes(d.date) || d.items.length || d.title).sort((a, b) => a.date.localeCompare(b.date));
  return p;
}
// 同行者：名單在「旅程設定」修改
const MEMBERS = CONFIG.members && CONFIG.members.length ? CONFIG.members : [{ id: 'a', name: '我' }];
const SOLO = MEMBERS.length === 1;
if (!VIEWMODE) me = LS.get('me', null);
if (!MEMBERS.some(m => m.id === me)) me = SOLO && !VIEWMODE ? MEMBERS[0].id : null;
// 還沒存過任何東西時的內容。固定的 id，同一個人的兩支手機才會是同一筆
const SEED = { config: null, places: {}, transport: [], extras: {}, glists: [], journeys: [], stays: [], expenses: [], shop: [], checks: DEFAULT_CHECKS.map((text, i) => ({ id: 'c' + i, text, done: false })) };
const seedOf = k => k === 'plan' ? seedPlan() : clone(SEED[k]);
function loadDoc(k) {
  const d = VIEWMODE ? null : readDoc(TRIP_ID, k, me);
  DOCS[k] = d ? { ver: d.ver || 0, base: clone(docBase(d)) } : { ver: 0, base: seedOf(k) };
  return d && d.value != null ? d.value : seedOf(k);
}
DOCS.config = VIEWMODE ? null : (() => { const d = readDoc(TRIP_ID, 'config'); return { ver: d.ver, base: clone(docBase(d)) }; })();
let plan = loadDoc('plan');
if (!VIEWMODE) { const before = canon(plan); plan = fitDays(plan); if (canon(plan) !== before) LS.set('plan', plan); }
let rate = DOMESTIC ? 1 : (LS.get('rateCur', LOCAL) === LOCAL && +LS.get('rate', 0)) || +CUR.rate || 1;
let checks = loadDoc('checks');
let expenses = loadDoc('expenses');
const ui = { day: 0, mine: false, edit: false, shopBy: 'store', delMode: null, sel: new Set() };
// ---- 選取刪除模式 ----
const delOn = k => ui.delMode === k;
const delBtn = k => `<button class="chip ${delOn(k) ? 'on' : ''}" data-act="delmode" data-k="${k}">${delOn(k) ? '取消刪除' : '🗑 刪除'}</button>`;
const selMark = id => `<span class="selbox ${ui.sel.has(id) ? 'on' : ''}">${ui.sel.has(id) ? '✓' : ''}</span>`;
const delBar = k => delOn(k) ? `<div style="height:70px"></div><div class="delbar"><button class="btn ghost" data-act="delcancel">取消</button><button class="btn danger" data-act="delgo" ${ui.sel.size ? '' : 'disabled'}>${/^ex:(eat|souvenir)$/.test(k) ? '移除' : '刪除'}已選（${ui.sel.size}）</button></div>` : '';
let shop = loadDoc('shop');
let tombs = LS.get('tombs', { expenses: {}, shop: {} });
let lastSync = LS.get('lastSync', 0);
let extras = loadDoc('extras');
const saveExtras = () => { LS.set('extras', extras); if (typeof scheduleShare === 'function') scheduleShare(); };
let glists = loadDoc('glists');
const glistChips = () => glists.map(g => `<a class="chip" href="${esc(g.url)}" target="_blank" rel="noopener">📌 ${esc(g.name)}</a>`).join('');

const savePlan = () => { LS.set('plan', plan); scheduleShare(); };
let myPlaces = loadDoc('places');
let transport = loadDoc('transport');
let journeys = loadDoc('journeys');
let stays = loadDoc('stays');
const allPlaces = () => myPlaces;
const P = id => (id && Object.hasOwn(myPlaces, id) && myPlaces[id]) || null;
const placeHref = p => p.link || mapUrl(p.q || p.name);
const savePlaces = () => { LS.set('places', myPlaces); scheduleShare(); };
const itemHref = it => { const p = P(it.place); if (p) return placeHref(p); const q = itemQuery(it); return q ? mapUrl(q) : ''; };
// 店家：kind = 'store'，in = 所在地點 id；店家沒座標時用所在地點的座標
const isStore = p => !!(p && p.kind === 'store');
const parentOf = p => { if (!isStore(p) || !p.in) return null; const q = P(p.in); return q && !isStore(q) ? q : null; };
const placeLL = p => (p && (p.ll || (parentOf(p) || {}).ll)) || null;
const itemLL = it => { const p = P(it.place); return placeLL(p) || (it.ll || null); };
const itemName = it => it.name || (P(it.place) || {}).name || '（未命名）';
const itemQuery = it => it.q || (P(it.place) ? (P(it.place).q || P(it.place).name) : (it.name ? withCity(it.name) : ''));
const memberName = id => (MEMBERS.find(m => m.id === id) || {}).name || '';
// 行程的「誰」：'all'（或沒填）＝全員，否則是同行者 id 的陣列
function whoIds(w) {
  const ids = (Array.isArray(w) ? w : [w]).filter(id => MEMBERS.some(m => m.id === id));
  return ids.length === MEMBERS.length ? [] : ids;
}
const isMine = it => { const ids = whoIds(it.who); return !ids.length || ids.includes(me); };
const WHO_COLORS = ['var(--pri)', '#b96d6d', '#b0813a', '#6b7fb3', '#4e9482', '#96699f', '#7d7d7d'];
const whoTags = w => SOLO ? '' : whoIds(w).map(id => `<span class="who" style="background:${WHO_COLORS[MEMBERS.findIndex(m => m.id === id) % WHO_COLORS.length]}">${esc(memberName(id))}</span>`).join('');

// ---------- 天氣（Open-Meteo，有網路時更新，離線顯示上次資料）----------
// 可以有多個城市：每天看哪個城市由 CONFIG.weather 的 days 決定，沒指定就看第一個
const wxUrl = c => `https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}`
  + '&current=temperature_2m,apparent_temperature,weather_code'
  + '&hourly=weather_code,precipitation_probability,precipitation'
  + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,snowfall_sum'
  + `&timezone=${encodeURIComponent(c.tz || 'auto')}&forecast_days=16`;
const wxKey = c => c.lat + ',' + c.lon;
const wxCity = date => { const n = plan.days.findIndex(d => d.date === date) + 1; return WXC.find(c => (c.days || []).includes(n)) || WXC[0]; };
const wxLink = (c, suffix = '') => c && c.link && c.link.url ? `<a href="${esc(c.link.url)}" target="_blank" rel="noopener">${esc(c.link.name || '逐時預報')}${suffix} ›</a>` : '';
let wxAll = LS.get('wx', null) || {};
let wx = null;                            // 目前計算中的城市資料
const useWx = c => { wx = (c && wxAll[wxKey(c)]) || null; return wx; };
function wxCode(c) {
  if (c === 0) return ['☀️', '晴'];
  if (c === 1) return ['🌤️', '晴時多雲'];
  if (c === 2) return ['⛅', '多雲'];
  if (c === 3) return ['☁️', '陰'];
  if (c === 45 || c === 48) return ['🌫️', '霧'];
  if (c >= 51 && c <= 57) return ['🌦️', '毛毛雨'];
  if (c === 66 || c === 67) return ['🌧️', '凍雨'];
  if (c >= 61 && c <= 65) return ['🌧️', '雨'];
  if (c === 77) return ['🌨️', '霰'];
  if (c >= 71 && c <= 75) return ['❄️', '雪'];
  if (c >= 80 && c <= 82) return ['🌦️', '陣雨'];
  if (c === 85 || c === 86) return ['🌨️', '陣雪'];
  if (c >= 95) return ['⛈️', '雷雨'];
  return ['🌡️', '—'];
}
// 天氣分類：[代表代碼, 是否有降水, 嚴重度]
function wxCat(c) {
  if (c <= 1) return ['sun', 1, 0, 0];
  if (c === 2) return ['part', 2, 0, 1];
  if (c === 3) return ['cloud', 3, 0, 2];
  if (c === 45 || c === 48) return ['fog', 45, 0, 3];
  if (c >= 51 && c <= 57) return ['drizzle', 51, 1, 4];
  if (c >= 80 && c <= 82) return ['shower', 80, 1, 5];
  if (c >= 61 && c <= 65) return ['rain', 61, 1, 6];
  if (c === 85 || c === 86) return ['snowsh', 85, 1, 7];
  if (c === 77 || (c >= 71 && c <= 75)) return ['snow', 71, 1, 8];
  if (c === 66 || c === 67) return ['frz', 66, 1, 9];
  if (c >= 95) return ['thunder', 95, 1, 10];
  return ['?', c, 0, -1];
}
// 白天 8:00–20:00 出現最多次的天氣＝主要天氣；其他時段有下雨／雪就補一句「可能有…」
function wxMain(date, dailyCode) {
  const h = wx && wx.hourly;
  if (!h || !h.time) return { code: dailyCode, extra: '' };
  const cnt = {}, seen = {};
  let pop = null, mm = null;
  h.time.forEach((t, i) => {
    if (!t.startsWith(date)) return;
    const hr = +t.slice(11, 13); if (hr < 8 || hr >= 20) return;
    const k = wxCat(h.weather_code[i]); cnt[k[0]] = (cnt[k[0]] || 0) + 1; seen[k[0]] = k;
    if (h.pop && h.pop[i] != null) pop = Math.max(pop ?? 0, h.pop[i]);
    if (h.mm && h.mm[i] != null) mm = (mm ?? 0) + h.mm[i];
  });
  const keys = Object.keys(cnt);
  if (!keys.length) return { code: dailyCode, extra: '' };
  keys.sort((a, b) => (cnt[b] - cnt[a]) || (seen[b][3] - seen[a][3]));
  const main = seen[keys[0]];
  const wet = keys.slice(1).map(k => seen[k]).filter(k => k[2]).sort((a, b) => b[3] - a[3]);
  return { code: main[1], extra: wet.length ? wxCode(wet[0][1])[1] : '', pop, mm };
}
function wxDay(date) {
  useWx(wxCity(date));
  if (!wx || !wx.daily) return null;
  const i = wx.daily.time.indexOf(date);
  if (i < 0) return null;
  const d = wx.daily, m = wxMain(date, d.weather_code[i]);
  // 降水機率、雨量只看白天 8:00–20:00（沒有逐時資料時才用整天的最高值）
  return { code: m.code, extra: m.extra, max: d.temperature_2m_max[i], min: d.temperature_2m_min[i],
    pop: m.pop ?? d.precipitation_probability_max[i], mm: m.mm, snow: d.snowfall_sum[i] };
}
// 跟天氣列的帶傘提醒一致：可能下雨／雪，或白天降水 40% 以上，或預估有一點雨
const wxUmbrella = w => !!(w.extra || w.snow > 0 || w.pop >= 40 || (w.mm || 0) > 0 || wxCat(w.code)[2]);
const wxText = w => wxCode(w.code)[1] + (w.extra ? '・可能有' + w.extra : '');
function wxUpdated() {
  if (!wx) return '';
  const d = new Date(wx.t);
  return `更新於 ${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
const deg = n => Math.round(n) + '°';
async function loadWx(force) {
  const need = WXC.filter(c => { const w = wxAll[wxKey(c)]; return force || !w || Date.now() - w.t >= 30 * 60e3; });
  if (!need.length) return;
  const res = await Promise.all(need.map(async c => {
    try {
      const r = await fetch(wxUrl(c));
      if (!r.ok) throw new Error(r.status);
      const d = await r.json();
      wxAll[wxKey(c)] = { t: Date.now(), current: d.current, daily: d.daily, hourly: d.hourly ? { time: d.hourly.time, weather_code: d.hourly.weather_code, pop: d.hourly.precipitation_probability, mm: d.hourly.precipitation } : null };
      return true;
    } catch (e) { return false; }
  }));
  if (!res.some(Boolean)) { if (force) toast('天氣更新失敗（可能沒有網路）'); return; }
  LS.set('wx', wxAll);
  const page = (location.hash.slice(1) || 'home').split('/')[0];
  if ((page === 'home' || page === 'plan') && $('#modal').classList.contains('hidden')) render(true);
  if (force) toast('天氣已更新');
}
function wxNowCard() {
  return WXC.map(c => {
    if (!useWx(c)) return `<div class="card wxnow"><div class="sub">${esc(c.city)}天氣：${navigator.onLine ? '載入中…' : '尚無資料，連上網路後會自動更新'}</div></div>`;
    const n = wx.current, [ic, tx] = wxCode(n.weather_code);
    return `
  <div class="card wxnow">
    <div class="wxic">${ic}</div>
    <div class="body">
      <div><b>${esc(c.city)}現在 ${deg(n.temperature_2m)}</b>　${tx}・體感 ${deg(n.apparent_temperature)}</div>
      <div class="meta">${wxUpdated()}　<a href="#" data-act="wxrefresh">重新整理</a>　${wxLink(c)}</div>
    </div>
  </div>`;
  }).join('');
}
function wxDayLine(date) {
  if (!WXC.length) return '';
  const city = wxCity(date), cityTx = WXC.length > 1 ? esc(city.city) + '　' : '';
  const w = wxDay(date);
  if (!w) return `<div class="card wxline sub">${cityTx}${wx ? '預報還沒涵蓋這天（最多 16 天）' : '天氣：尚無資料'}</div>`;
  const ic = wxCode(w.code)[0], tx = wxText(w);
  // 雨量很少時只給輕提醒，避免看起來像整天下雨
  const heavy = w.mm == null || w.mm >= 1;
  const warn = w.snow > 0 ? '<div class="wxwarn">⚠ 可能下雪，穿防滑鞋・記得帶傘</div>'
    : (w.pop >= 60 && heavy) ? '<div class="wxwarn">⚠ 降雨機率高・記得帶傘</div>'
    : (w.pop >= 40 || (w.mm || 0) > 0) ? '<div class="wxwarn soft">☂ 可能飄點小雨，帶把折傘</div>' : '';
  const mmTx = w.mm == null ? '' : `・約 ${w.mm < 0.1 ? 0 : w.mm < 10 ? w.mm.toFixed(1) : Math.round(w.mm)} mm`;
  return `
  <div class="card wxline">
    <div>${cityTx}<span class="wxic-s">${ic}</span> <b>${tx}</b>　${deg(w.min)} / ${deg(w.max)}　白天降水 ${w.pop ?? '—'}%${mmTx}${w.snow > 0 ? `　降雪 ${w.snow} cm` : ''}</div>
    ${warn}
    <div class="meta">${wxUpdated()}　${wxLink(city, ' 逐時預報')}</div>
  </div>`;
}
function wxBadge(date) {
  const w = wxDay(date);
  if (!w) return '';
  return `<div class="wxbadge">${wxCode(w.code)[0]}${wxUmbrella(w) ? '<sup>☂</sup>' : ''}<small>${deg(w.min)} / ${deg(w.max)}</small></div>`;
}

// ---------- 路由 ----------
const routes = { home, plan: planPage, check: checkPage, map: mapPage, shop: shopPage, stay: stayPage, food: foodPage, money: moneyPage, more: morePage, list: listPage, places: placesPage, pocket: pocketPage, report: reportPage, settings: settingsPage };
function render(keepScroll) {
  const [r, arg] = (location.hash.slice(1) || 'home').split('/');
  const fn = (VIEWMODE && !['home', 'plan', 'stay', 'shop', 'pocket'].includes(r)) ? home : (routes[r] || home);
  $('#app').innerHTML = fn(arg);
  if (r === 'settings' && !VIEWMODE) settingsReady();
  if (r === 'money' && !VIEWMODE) fetchRate(false);
  document.querySelectorAll('.tabbar a').forEach(a => {
    const tab = a.dataset.tab;
    const map = { check: 'home', stay: 'home', food: 'home', map: 'home', list: 'more', places: 'more', report: 'money', settings: 'more' };
    a.classList.toggle('on', tab === (VIEWMODE ? (r || 'home') : (map[r] || r || 'home')));
  });
  if (keepScroll !== true) window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => { ui.delMode = null; ui.sel.clear(); render(); });

// ---------- 首頁 ----------
function countdownHTML() {
  const today = parseDate(todayStr()), s = parseDate(CONFIG.start), e = parseDate(CONFIG.end);
  const diff = Math.round((s - today) / 864e5);
  if (diff > 0) return `<div class="count"><span>出發倒數</span><b>${diff}</b><span>天</span></div>`;
  if (today <= e) return `<div class="count"><span>旅行中・第</span><b>${Math.round((today - s) / 864e5) + 1}</b><span>天</span></div>`;
  return `<div class="count"><span>旅程結束，歡迎回家</span></div>`;
}
function home() {
  const t = todayStr();
  return `
  <section class="hero">
    ${VIEWMODE ? '' : '<a class="herolink" href="?trips">我的旅程 ›</a>'}
    <h1>${esc(CONFIG.title)}</h1>
    <div class="sub">${CONFIG.start.replace(/-/g, '.')} — ${md(CONFIG.end).replace('/', '.')} · ${TRIP_DATES.length} 天${TRIP_DATES.length > 1 ? ` ${TRIP_DATES.length - 1} 夜` : ''}</div>
    ${countdownHTML()}
  </section>
  ${VIEWMODE ? `<div class="viewbar">👀 ${esc(viewBy || '朋友')}分享的${esc(SHORT)}行程（唯讀）</div>` : ''}
  ${wxNowCard()}
  ${VIEWMODE ? `<div class="grid4" style="grid-template-columns:1fr 1fr 1fr"><a href="#plan"><span>🗓️</span>行程</a><a href="#pocket"><span>♡</span>口袋名單</a><a href="#stay"><span>🏨</span>住宿・交通</a></div>` : `<div class="grid6">
    <a href="#plan"><span>🗓️</span>行程</a>
    <a href="#check"><span>✅</span>出發前確認</a>
    <a href="#map"><span>📍</span>地圖</a>
    <a href="#stay"><span>🏨</span>住宿・交通</a>
    <a href="#food"><span>🍽️</span>餐廳</a>
    <a href="#money"><span>💰</span>花費</a>
  </div>`}
  <h2>每日行程</h2>
  ${plan.days.map((d, i) => `
    <a class="card daycard ${d.date === t ? 'today' : ''}" href="#plan/${i}">
      <div class="badge">DAY ${i + 1}<small>${md(d.date)}（${wd(d.date)}）</small></div>
      <div>
        <div class="t">${esc(d.title || '')}</div>
        <div class="sub">${d.items.slice(0, 3).map(it => esc(itemName(it))).join('・')}${d.items.length > 3 ? '…' : ''}</div>
      </div>
      ${wxBadge(d.date)}
    </a>`).join('')}`;
}

// ---------- 行程 ----------
function placeMeta(it) {
  const p = P(it.place);
  if (!p) return '';
  const bits = [];
  if (p.addr) bits.push(esc(p.addr));
  if (p.hours) bits.push('🕘 ' + esc(p.hours));
  if (p.closed) bits.push(`<span class="warn">休 ${esc(p.closed)}</span>`);
  if (p.pay) bits.push(`<span class="warn">${esc(p.pay)}</span>`);
  if (p.price) bits.push(esc(p.price));
  if (p.note) bits.push(esc(p.note));
  return bits.length ? `<div class="meta">${bits.join('　')}</div>` : '';
}
function itemHTML(it, idx, where) {
  const q = itemHref(it);
  const whoTag = whoTags(it.who);
  const showName = it.name && P(it.place) ? `${esc(it.name)}<span class="sub">｜${esc(P(it.place).name)}</span>` : esc(itemName(it));
  const dayOpts = plan.days.map((d, i) => `<option value="${i}">移到 DAY ${i + 1}</option>`).join('');
  const edit = ui.edit ? `
    <div class="edit-row">
      <button data-act="up" data-w="${where}" data-i="${idx}">↑</button>
      <button data-act="down" data-w="${where}" data-i="${idx}">↓</button>
      <button data-act="edit" data-w="${where}" data-i="${idx}">✎ 編輯</button>
      <select data-act="move" data-w="${where}" data-i="${idx}">
        <option value="">移動…</option>${dayOpts}<option value="pool">移到待排</option>
      </select>
    </div>` : (where === 'pool' ? `
    <div class="edit-row"><select data-act="move" data-w="pool" data-i="${idx}"><option value="">排入…</option>${dayOpts.replace(/移到/g, '排入')}</select></div>` : '');
  if (delOn('plan')) return `
  <div class="card item selrow" data-sel="${it.id}">${selMark(it.id)}
    <div class="body"><div class="name">${it.time ? `<span class="time">${esc(it.time)}</span>` : ''}${showName}${whoTag}</div></div>
  </div>`;
  return `${moveHTML(it.move)}
  <div class="card item">
    <div class="no">${where === 'pool' ? '•' : idx + 1}</div>
    <div class="body">
      <div class="name tap" ${ui.edit || VIEWMODE ? '' : `data-act="edit" data-w="${where}" data-i="${idx}"`}>${it.time ? `<span class="time">${esc(it.time)}</span>` : ''}${showName}${whoTag}</div>
      <div class="tap" ${ui.edit || VIEWMODE ? '' : `data-act="edit" data-w="${where}" data-i="${idx}"`}>
      ${it.note ? `<div class="note">${esc(it.note)}</div>` : ''}
      ${placeMeta(it)}
      </div>
      ${edit}
    </div>
    ${q && !ui.edit ? `<a class="btn ghost sm maplink" href="${itemHref(it)}" target="_blank" rel="noopener">地圖</a>` : ''}
  </div>`;
}
function planPage(arg) {
  if (arg !== undefined && arg !== '') ui.day = arg === 'pool' ? 'pool' : Math.min(+arg || 0, plan.days.length - 1);
  const isPool = ui.day === 'pool';
  const list = isPool ? plan.pool : plan.days[ui.day].items;
  const where = isPool ? 'pool' : ui.day;
  const visible = list.map((it, i) => [it, i]).filter(([it]) => !ui.mine || !me || isMine(it));
  const d = isPool ? null : plan.days[ui.day];
  return `
  <div class="tabs">
    ${plan.days.map((dd, i) => `<button class="${ui.day === i ? 'on' : ''}" data-day="${i}">DAY ${i + 1}<br><small>${md(dd.date)}（${wd(dd.date)}）</small></button>`).join('')}
    ${VIEWMODE ? '' : `<button class="${isPool ? 'on' : ''}" data-day="pool">待排<br><small>${plan.pool.length} 項</small></button>`}
  </div>
  <div class="toolbar">
    ${isPool ? '' : (() => { const g = gmapsRoute(routeItems(ui.day)); return g ? `<a class="chip" href="${g}" target="_blank" rel="noopener">🗺 Google 地圖路線</a>` : ''; })()}
    ${VIEWMODE ? '' : `${glistChips()}
    ${SOLO ? '' : `<button class="chip ${ui.mine ? 'on' : ''}" data-act="mine">${ui.mine ? '只看我的' : '全部'}</button>`}
    ${delOn('plan') ? '' : `<button class="chip ${ui.edit ? 'on' : ''}" data-act="editmode">${ui.edit ? '完成' : '✎ 排序／移動'}</button>`}
    ${list.length && !ui.edit ? delBtn('plan') : ''}`}
  </div>
  ${d ? `<h2 style="margin-top:0">${esc(d.title || '')}${ui.edit ? ` <button class="btn ghost sm" data-act="title">改標題</button>` : ''}</h2>` : `<h2 style="margin-top:0">確定要去・日期未定</h2>`}
  ${d ? wxDayLine(d.date) : ''}
  ${visible.length ? visible.map(([it, i]) => itemHTML(it, i, where)).join('') : `<div class="empty">${isPool ? '待排清單是空的' : '這天還沒有行程'}</div>`}
  ${VIEWMODE ? '' : delOn('plan') ? delBar('plan') : `<button class="btn ghost block" data-act="add">＋ 新增${isPool ? '待排項目' : '行程'}</button>`}`;
}
function listOf(w) { return w === 'pool' ? plan.pool : plan.days[+w].items; }

const MOVES = { walk: '🚶 步行', bus: '🚌 巴士', train: '🚃 電車／地鐵', taxi: '🚕 計程車', car: '🚗 開車', other: '➡️ 其他' };
function moveHTML(m) {
  if (!m || !(m.mode || m.min || m.cost || m.note)) return '';
  const bits = [MOVES[m.mode] || '➡️'];
  if (m.min) bits.push(m.min + ' 分');
  if (m.cost) bits.push(m.cost);
  if (m.note) bits.push(m.note);
  return `<div class="move">┊ ${esc(bits.join('・'))}</div>`;
}
// ---------- 行程位置（依時間自動排／指定在誰後面）----------
const timeMin = t => { const m = String(t || '').match(/(\d{1,2})[:：](\d{2})/); return m ? (+m[1]) * 60 + (+m[2]) : null; };
function autoIndex(list, it) {
  const t = timeMin(it.time); if (t == null) return list.length;
  const i = list.findIndex(x => x !== it && timeMin(x.time) != null && timeMin(x.time) > t);
  return i < 0 ? list.length : i;
}
function placeItem(list, it, pos) {
  if (pos === 'first') list.unshift(it);
  else if (pos === 'auto') list.splice(autoIndex(list, it), 0, it);
  else if (pos && pos.startsWith('after:')) { const i = list.findIndex(x => x.id === pos.slice(6)); list.splice(i < 0 ? list.length : i + 1, 0, it); }
  else list.push(it);
}
// 預設：有時間 → 依時間；沒時間 → 新增放最後、編輯維持原位
const defPos = (it, isNew) => it.time && timeMin(it.time) != null ? 'auto' : (isNew ? 'end' : 'keep');
function posOpts(list, self, cur, isNew) {
  const lab = (x, i) => `在「${i + 1}. ${x.time ? x.time + ' ' : ''}${itemName(x)}」後面`;
  return `${isNew ? '' : `<option value="keep">維持目前位置</option>`}<option value="auto">依時間自動排</option><option value="first">最前面</option>`
    + list.map((x, i) => x === self || x.id === (self || {}).id ? '' : `<option value="after:${x.id}">${esc(lab(x, i))}</option>`).join('')
    + `<option value="end">最後面</option>`;
}
// 移到別天時問要放在哪
function posPicker(it, list, title, done) {
  openModal(title, `
    <div class="sub" style="margin-bottom:4px">「${esc(itemName(it))}」${it.time ? '（' + esc(it.time) + '）' : ''}</div>
    <label>放在</label><select id="pp-pos">${posOpts(list, it, '', true)}</select>
    ${it.time && timeMin(it.time) != null ? '' : '<div class="sub" style="margin-top:4px">這個行程沒有填時間，「依時間自動排」會放到最後面</div>'}
    <div class="btns"><button class="btn ghost" data-close>取消</button><button class="btn" id="pp-ok">確定</button></div>`);
  $('#pp-pos').value = defPos(it, true);
  $('#pp-ok').onclick = () => { const pos = $('#pp-pos').value; closeModal(); done(pos); };
}
function itemForm(it, onSave, title, ctx) {
  const placeOpts = Object.entries(allPlaces()).filter(([, p]) => p.cat !== 'transport' || it.place)
    .map(([k, p]) => `<option value="${k}" ${it.place === k ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  const m = it.move || {};
  let posTouched = !!it._pos;
  openModal(title, `
    <label>名稱（選了地點可留空）</label><input id="f-name" value="${esc(it.name || '')}" placeholder="例：午餐、逛街">
    <label>地點</label><select id="f-place"><option value="">（無）</option>${placeOpts}<option value="__new">＋ 新增地點…</option></select>
    <div id="f-pinfo"></div>
    <label>時間</label><input id="f-time" value="${esc(it.time || '')}" placeholder="例：11:30">
    ${SOLO ? '' : `<label>誰（可複選，都沒選＝全員）</label>
    <div class="catchips" id="f-who">${MEMBERS.map(p => `<button type="button" class="chip ${whoIds(it.who).includes(p.id) ? 'on' : ''}" data-mid="${esc(p.id)}">${esc(memberName(p.id))}</button>`).join('')}</div>`}
    ${ctx ? `<label>位置</label><select id="f-pos">${posOpts(ctx.list, ctx.idx >= 0 ? ctx.list[ctx.idx] : null, '', ctx.idx < 0)}</select>` : ''}
    <label>備註</label><textarea id="f-note">${esc(it.note || '')}</textarea>
    <label>怎麼到這裡（從上一站）</label>
    <div class="row2">
      <select id="f-mode"><option value="">（不填）</option>${Object.entries(MOVES).map(([k, v]) => `<option value="${k}" ${m.mode === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <input id="f-min" inputmode="numeric" value="${esc(m.min || '')}" placeholder="幾分鐘">
    </div>
    <div class="row2" style="margin-top:6px">
      <input id="f-cost" value="${esc(m.cost || '')}" placeholder="費用，例：${loc(200)}">
      <input id="f-mnote" value="${esc(m.note || '')}" placeholder="例：3 號出口">
    </div>
    <div class="btns"><button class="btn ghost" data-close>取消</button><button class="btn" id="f-save">儲存</button></div>`);
  document.querySelectorAll('#f-who button').forEach(b => b.onclick = () => b.classList.toggle('on'));
  const readWho = () => {
    if (SOLO) return it.who || 'all';
    const ids = whoIds([...document.querySelectorAll('#f-who button.on')].map(b => b.dataset.mid));
    return ids.length ? ids : 'all';
  };
  const read = () => {
    const v = id => $('#' + id).value.trim();
    const out = { ...it, name: v('f-name'), place: v('f-place'), time: v('f-time'), _pos: $('#f-pos') && posTouched ? $('#f-pos').value : undefined, who: readWho(), note: v('f-note'),
      move: { mode: v('f-mode'), min: (v('f-min').match(/\d+/) || [''])[0], cost: v('f-cost'), note: v('f-mnote') } };
    if (!(out.move.mode || out.move.min || out.move.cost || out.move.note)) delete out.move;
    ['name', 'place', 'time', 'note'].forEach(k => { if (!out[k]) delete out[k]; });
    return out;
  };
  const showInfo = () => {
    const id = $('#f-place').value, p = P(id), box = $('#f-pinfo');
    if (!p) { box.innerHTML = ''; return; }
    const bits = [];
    if (p.hours) bits.push('🕘 ' + esc(p.hours));
    if (p.closed) bits.push(`<span class="warn">休 ${esc(p.closed)}</span>`);
    if (p.addr) bits.push('📍 ' + esc(p.addr));
    if (p.pay) bits.push(`<span class="warn">${esc(p.pay)}</span>`);
    const st = p.stop;
    box.innerHTML = `<div class="pinfo"><div class="meta">${bits.join('　') || '還沒有營業時間、地址等資料'}</div>
      <button class="btn ghost sm" id="f-pedit" type="button">✎ 編輯地點資料</button></div>
      ${st && st.name ? `<div class="pinfo"><div class="meta">🚏 最近站牌：${esc(st.name)}${stopHow(st, true)}${st.note ? '・' + esc(st.note) : ''}</div>
        <button class="btn ghost sm" id="f-stop" type="button">套用</button></div>` : ''}`;
    const sb = $('#f-stop');
    if (sb) sb.onclick = () => {
      $('#f-mode').value = st.how === '步行' ? 'walk' : (/巴士|公車|客運|bus/i.test(st.how || '') ? 'bus' : /地鐵|捷運|電車|火車|鐵|線|metro|train/i.test(st.how || '') ? 'train' : /計程車|taxi/i.test(st.how || '') ? 'taxi' : (st.how ? 'other' : ''));
      $('#f-min').value = st.min || '';
      $('#f-cost').value = st.cost || '';
      $('#f-mnote').value = st.how === '步行' ? st.name : [st.how, '「' + st.name + '」下車', st.note].filter(Boolean).join('・');
      toast('已套用，從其他地方出發的話記得修改');
    };
    $('#f-pedit').onclick = () => {
      const draft = read();
      placeForm(id, () => itemForm(draft, onSave, title, ctx), () => itemForm(draft, onSave, title, ctx));
    };
  };
  showInfo();
  $('#f-place').onchange = ev => {
    if (ev.target.value !== '__new') { showInfo(); return; }
    const draft = read(); delete draft.place;
    placeForm(null, id => itemForm({ ...draft, place: id }, onSave, title, ctx), () => itemForm(draft, onSave, title, ctx));
  };
  const ps = $('#f-pos');
  if (ps) {
    const isNew = ctx.idx < 0, t0 = isNew ? null : timeMin(ctx.list[ctx.idx].time);
    // 沒手動選過位置時，跟著時間自動切換預設值
    const autoPos = () => {
      const t = timeMin($('#f-time').value);
      return isNew ? (t != null ? 'auto' : 'end') : (t != null && t !== t0 ? 'auto' : 'keep');
    };
    ps.value = it._pos || autoPos();
    ps.onchange = () => { posTouched = true; };
    $('#f-time').addEventListener('input', () => { if (!posTouched) ps.value = autoPos(); });
  }
  $('#f-save').onclick = () => {
    const out = read();
    delete out._pos;
    if (out.place === '__new') delete out.place;
    if (!out.name && !out.place) { toast('請填名稱或選地點'); return; }
    onSave(out, ps ? ps.value : 'end'); closeModal();
  };
}

// 最近站牌的搭法文字
const stopHow = (st, cost) => !st.how ? '' : `（${GEO.hub ? '從' + esc(GEO.hub) : ''}${/^步行/.test(st.how) ? '步行' : '搭' + esc(st.how)}${st.min ? '約 ' + esc(st.min) + ' 分' : ''}${cost && st.cost ? '・' + esc(st.cost) : ''}）`;

// ---------- 地點（自訂／修改）----------
const PCATS = { food: '餐廳', cafe: '咖啡・甜點', sight: '景點', shop: '購物', souvenir: '伴手禮店', hotel: '住宿', other: '其他' };
function parseLL(s) {
  if (!s) return null;
  const pats = [/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /@(-?\d+\.\d+),(-?\d+\.\d+)/, /[?&](?:q|ll|query|destination)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i, /^\s*\(?\s*(-?\d+\.\d+)\s*[, ]\s*(-?\d+\.\d+)\s*\)?\s*$/];
  for (const re of pats) { const m = s.match(re); if (m) { const la = +m[1], lo = +m[2]; if (Math.abs(la) <= 90 && Math.abs(lo) <= 180) return [la, lo]; } }
  return null;
}
async function geocode(id) {
  const p = myPlaces[id]; if (!p || p.ll) return;
  const tries = [...new Set([p.addr ? withCity(p.addr) : '', p.addr || '', withCity(p.name), p.name].filter(Boolean))];
  for (const q of tries) {
    try {
      const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1' + (GEO.country ? '&countrycodes=' + encodeURIComponent(GEO.country) : '') + '&accept-language=' + encodeURIComponent(GEO.lang) + '&q=' + encodeURIComponent(q));
      const j = await r.json();
      if (j && j[0] && nearTrip([+j[0].lat, +j[0].lon])) { p.ll = [+(+j[0].lat).toFixed(5), +(+j[0].lon).toFixed(5)]; p.llAuto = true; savePlaces(); toast(`已找到「${p.name}」的大概位置`); return; }
    } catch (e) { return; }
  }
  toast(`找不到「${p.name}」的座標，可以手動貼上`);
}
function infoFromUrl(u) {
  const out = { ll: parseLL(u) };
  const m = u.match(/\/maps\/(?:place|search)\/([^/@?#]+)/);
  if (m) { try { out.name = decodeURIComponent(m[1].replace(/\+/g, ' ')).trim(); } catch (e) {} }
  if (!out.name) { const q = u.match(/[?&]q=([^&#]+)/); if (q && !parseLL(decodeURIComponent(q[1]))) { try { out.name = decodeURIComponent(q[1].replace(/\+/g, ' ')).trim(); } catch (e) {} } }
  // Google 的「店名, 〒郵遞區號 地址」拆成名稱和地址
  if (out.name) {
    const i = out.name.search(/[,，]/);
    if (i > 0) {
      const rest = out.name.slice(i + 1).replace(/^\s*(日本|台灣|臺灣|韓國|대한민국)[、,，]?\s*/, '').replace(/^\s*〒?\s*\d{3}-?\d{4}\s*/, '').replace(/^\s*\d{3,6}(?=[\u4e00-\u9fff])/, '').trim();
      if (/[都道府県縣市区區町村鄉鎮里路街巷弄號]|丁目|[가-힣](시|도|구|동|로|길)|\d/.test(rest)) { out.addr = rest; out.name = out.name.slice(0, i).trim(); }
    }
  }
  return out;
}
async function autoFillPlace() {
  const box = $('#p-auto'); if (!box) return;
  const raw = $('#p-link').value.trim();
  if (!raw) { box.textContent = ''; return; }
  const m = raw.match(/https?:\/\/\S+/); const url = m ? m[0] : raw;
  if (url !== raw) $('#p-link').value = url;
  const apply = info => {
    let got = [];
    if (info.ll && !$('#p-ll').value.trim()) { $('#p-ll').value = info.ll.join(', '); got.push('座標'); }
    if (info.name && !$('#p-name').value.trim()) { $('#p-name').value = info.name; got.push('名稱'); }
    if (info.addr && $('#p-addr') && !$('#p-addr').value.trim()) { $('#p-addr').value = info.addr; got.push('地址'); }
    return got;
  };
  let got = apply(infoFromUrl(url));
  if (got.length) { box.textContent = '✓ 已自動填入' + got.join('、'); return; }
  if (!/goo\.gl\//.test(url)) { box.textContent = ''; return; }
  if (!navigator.onLine) { box.textContent = '沒有網路，無法自動填入'; return; }
  box.textContent = '讀取 Google 地圖連結中…';
  try {
    const j = await sbFetch('/functions/v1/resolve-map', { code: tripCode(), url, geo: { lang: GEO.lang, maxKm: GEO.maxKm, centers: GEO_CENTERS } });
    if (!j || !j.ok) throw new Error((j && j.error) || '讀不到連結');
    if (!$('#p-auto')) return;
    got = apply(infoFromUrl(j.url || ''));
    box.textContent = got.length ? '✓ 已自動填入' + got.join('、') + '，請確認是否正確' : '讀不到名稱和座標，請手動填寫';
  } catch (err) { if ($('#p-auto')) box.textContent = err.status === 404 ? '還沒部署 resolve-map 雲端函式，請手動填名稱和座標' : '自動填入失敗：' + (err.message || err); }
}
function placeUses(ids) {
  const out = [];
  plan.days.forEach((d, i) => d.items.forEach(it => { if (ids.has(it.place)) out.push(`DAY ${i + 1}「${itemName(it)}」`); }));
  plan.pool.forEach(it => { if (ids.has(it.place)) out.push(`待排「${itemName(it)}」`); });
  return out;
}
function deleteWarn(ids) {
  const uses = placeUses(ids);
  const names = [...ids].map(id => (P(id) || {}).name).filter(Boolean);
  return (uses.length ? `行程裡還有用到：\n${uses.slice(0, 6).join('\n')}${uses.length > 6 ? '\n…' : ''}\n刪除後這些行程會保留名稱，但不會有地點資料。\n\n` : '')
    + `確定刪除 ${names.length > 1 ? names.length + ' 個地點' : '「' + names[0] + '」'}？`;
}
function removePlaces(ids) {
  const keep = it => { if (ids.has(it.place)) { it.name = it.name || (P(it.place) || {}).name; delete it.place; } };
  plan.days.forEach(d => d.items.forEach(keep)); plan.pool.forEach(keep);
  let shopChanged = false;
  shop.forEach(s => { if (ids.has(s.place)) { s.store = (P(s.place) || {}).name; s.place = ''; s.updated = Date.now(); shopChanged = true; } });
  Object.keys(extras).forEach(k => { if (Array.isArray(extras[k])) extras[k] = extras[k].filter(x => !ids.has(x.place)); });
  // 底下的店家改成獨立的店；原本借用地點座標的，把座標留給店家
  Object.entries(myPlaces).forEach(([k, p]) => {
    if (ids.has(k) || !isStore(p) || !ids.has(p.in)) return;
    const par = myPlaces[p.in];
    if (!p.ll && par && par.ll) { p.ll = par.ll.slice(); p.llAuto = true; }
    delete p.in;
  });
  ids.forEach(id => delete myPlaces[id]);
  savePlan(); savePlaces(); saveExtras(); if (shopChanged) saveShop();
}
function placeForm(id, after, cancel, preset) {
  const isNew = !id;
  const p = id ? P(id) : { name: '', cat: 'food', ...(preset || {}) };
  const kids = id ? Object.values(myPlaces).filter(q => isStore(q) && q.in === id).length : 0;
  const parentOpts = Object.entries(allPlaces()).filter(([k, q]) => k !== id && !isStore(q) && q.cat !== 'transport')
    .sort(([, a], [, b]) => a.name.localeCompare(b.name, 'zh-Hant'))
    .map(([k, q]) => `<option value="${k}" ${p.in === k ? 'selected' : ''}>${esc(q.name)}</option>`).join('');
  openModal(isNew ? (isStore(p) ? '新增店家' : '新增地點') : (isStore(p) ? '編輯店家' : '編輯地點'), `
    <label>名稱</label><input id="p-name" value="${esc(p.name)}" placeholder="${isStore(p) ? '例：二樓的藥妝店' : '例：黑門市場'}">
    <label>類型</label>
    <div class="seg" id="p-kind"><button type="button" data-k="">📍 地點</button><button type="button" data-k="store" ${kids ? 'disabled' : ''}>🏬 店家</button></div>
    <div class="sub" style="margin-top:4px">${kids ? `底下有 ${kids} 間店家，不能改成店家` : '地點：市場、車站、商店街、景點；店家：地點裡面的一間店'}</div>
    <div id="p-inbox"><label>所在地點<span class="sub">　店家沒填座標時會用這個地點的座標</span></label>
      <select id="p-in"><option value="">（獨立的店）</option>${parentOpts}</select></div>
    <label>類別</label><select id="p-cat">${Object.entries(PCATS).map(([k, v]) => `<option value="${k}" ${p.cat === k ? 'selected' : ''}>${v}</option>`).join('')}${p.cat === 'transport' ? '<option value="transport" selected>交通</option>' : ''}</select>
    <label>Google 地圖連結（貼上分享連結，會自動填名稱和座標）</label><input id="p-link" value="${esc(p.link || '')}" placeholder="https://maps.app.goo.gl/…">
    <div class="sub" id="p-auto" style="margin-top:4px"></div>
    ${glists.length ? `<div class="toolbar" style="justify-content:flex-start;margin:6px 0 0">${glistChips()}</div>` : ''}
    <label>座標（緯度, 經度）<span class="sub">　路線更準，連結裡有座標會自動抓</span></label>
    <input id="p-ll" value="${p.ll ? p.ll.join(', ') : ''}" placeholder="25.0340, 121.5645">
    <div class="sub" style="margin-top:4px">都不填的話，儲存後會用地址或名稱自動查大概位置。</div>
    <label>🚏 最近站牌<span class="sub">　${GEO.hub ? '從' + esc(GEO.hub) + '出發的' : ''}搭法，行程裡可以一鍵套用</span></label>
    <input id="p-stop" value="${esc((p.stop && p.stop.name) || '')}" placeholder="例：市政府站">
    <div class="row2" style="margin-top:6px">
      <input id="p-how" value="${esc((p.stop && p.stop.how) || '')}" placeholder="搭法，例：地鐵紅線">
      <div class="row2"><input id="p-smin" inputmode="numeric" value="${esc((p.stop && p.stop.min) || '')}" placeholder="分鐘"><input id="p-scost" value="${esc((p.stop && p.stop.cost) || '')}" placeholder="${loc(200)}"></div>
    </div>
    <input id="p-snote" value="${esc((p.stop && p.stop.note) || '')}" placeholder="補充，例：下車再走約 5 分" style="margin-top:6px">
    <label>地址</label><input id="p-addr" value="${esc(p.addr || '')}" placeholder="例：中山路 1 號">
    <div class="row2">
      <div><label>營業時間</label><input id="p-hours" value="${esc(p.hours || '')}" placeholder="9:00–17:00"></div>
      <div><label>公休</label><input id="p-closed" value="${esc(p.closed || '')}" placeholder="週三"></div>
    </div>
    <div class="row2">
      <div><label>付款</label><input id="p-pay" value="${esc(p.pay || '')}" placeholder="只收現金"></div>
      <div><label>價格／必點</label><input id="p-price" value="${esc(p.price || '')}" placeholder="${loc(2000)}"></div>
    </div>
    <label>備註</label><input id="p-note" value="${esc(p.note || '')}">
    <div class="btns">
      <button class="btn ghost" id="p-cancel">返回</button>
      <button class="btn" id="p-save">儲存</button>
    </div>
    ${!isNew ? '<div class="sublink"><a href="#" id="p-del" class="warn">刪除這個地點</a></div>' : ''}`);
  const c = $('#p-cancel'); if (c) c.onclick = () => { closeModal(); if (cancel) cancel(); };
  let kind = isStore(p) && !kids ? 'store' : '';
  const setKind = k => {
    kind = k;
    document.querySelectorAll('#p-kind button').forEach(b => b.classList.toggle('on', b.dataset.k === k));
    $('#p-inbox').classList.toggle('hidden', k !== 'store');
  };
  document.querySelectorAll('#p-kind button').forEach(b => b.onclick = () => { if (!b.disabled) setKind(b.dataset.k); });
  setKind(kind);
  let autoT = null;
  $('#p-link').oninput = () => { clearTimeout(autoT); autoT = setTimeout(() => autoFillPlace(), 400); };
  $('#p-save').onclick = () => {
    const v = k => $('#p-' + k).value.trim();
    if (!v('name')) { toast('請輸入名稱'); return; }
    const out = { ...p, name: v('name'), kind, in: kind === 'store' ? v('in') : '', cat: v('cat'), link: v('link'), addr: v('addr'), hours: v('hours'), closed: v('closed'), pay: v('pay'), price: v('price'), note: v('note') };
    out.stop = v('stop') ? { name: v('stop'), how: v('how'), min: (v('smin').match(/\d+/) || [''])[0], cost: v('scost'), note: v('snote') } : null;
    const ll = parseLL(v('ll')) || parseLL(v('link'));
    if (ll) { out.ll = ll; delete out.llAuto; } else delete out.ll;
    Object.keys(out).forEach(k => { if (out[k] === '') delete out[k]; });
    const nid = id || 'p_' + uid();
    myPlaces[nid] = out; savePlaces(); closeModal();
    if (!placeLL(out)) geocode(nid);
    if (after) after(nid); else render(true);
  };
  const back = () => { closeModal(); if (cancel) cancel(); else render(true); };
  const d = $('#p-del'); if (d) d.onclick = ev => {
    ev.preventDefault();
    if (confirm(deleteWarn(new Set([id])))) { removePlaces(new Set([id])); back(); }
  };
}

// ---------- Google 地圖路線 ----------
function routeItems(di) {
  return plan.days[di].items.filter(it => !ui.mine || !me || isMine(it));
}
function gmapsRoute(items) {
  const pts = [];
  items.forEach(it => {
    const ll = itemLL(it), p = P(it.place);
    const v = ll ? ll.join(',') : (p ? (p.q || p.name) : itemQuery(it));
    if (v && v !== pts[pts.length - 1]) pts.push(v);
  });
  if (!pts.length) return '';
  if (pts.length === 1) return mapUrl(pts[0]);
  const wp = pts.slice(1, -1).slice(0, 8);
  return 'https://www.google.com/maps/dir/?api=1&origin=' + encodeURIComponent(pts[0]) + '&destination=' + encodeURIComponent(pts[pts.length - 1]) + (wp.length ? '&waypoints=' + encodeURIComponent(wp.join('|')) : '');
}

// ---------- 出發前確認 ----------
function checkPage() {
  const done = checks.filter(c => c.done).length;
  return `
  <a class="back" href="#home">‹ 首頁</a>
  <div class="card">
    <h3>出發前確認</h3>
    <div class="sub">已完成 ${done} / ${checks.length}</div>
    <div class="progress"><div style="width:${checks.length ? done / checks.length * 100 : 0}%"></div></div>
  </div>
  <div class="card">
    ${checks.map((c, i) => `
      <div class="check ${c.done ? 'done' : ''}">
        <input type="checkbox" data-act="ck" data-i="${i}" ${c.done ? 'checked' : ''}>
        <span>${esc(c.text)}</span>
        <button class="x" data-act="ckdel" data-i="${i}">✕</button>
      </div>`).join('') || '<div class="empty">沒有項目</div>'}
  </div>
  <div class="card">
    <div style="display:flex;gap:8px"><input id="ck-new" placeholder="新增項目"><button class="btn" data-act="ckadd">加入</button></div>
  </div>`;
}

// ---------- 地圖 ----------
function mapRow(name, href, sub) {
  return `<div class="lrow"><div class="body"><div>${esc(name)}</div>${sub ? `<div class="meta">${sub}</div>` : ''}</div>
    <a class="btn ghost sm" href="${href}" target="_blank" rel="noopener">開地圖</a></div>`;
}
function mapPage() {
  const back = '<a class="back" href="#home">‹ 首頁</a>';
  const seen = new Set();
  const rowsFor = items => items.filter(it => itemQuery(it)).map(it => {
    const key = it.place || it.q || it.name;
    const dup = seen.has(key); seen.add(key);
    const p = P(it.place);
    return dup ? '' : mapRow(p ? p.name : itemName(it), itemHref(it), p && p.addr ? esc(p.addr) : '');
  }).join('');
  const extra = [...exItems('eat'), ...exItems('maybe'), ...exItems('souvenir')].map(x => x.place).filter(k => P(k) && !seen.has(k))
    .map(k => { if (seen.has(k)) return ''; seen.add(k); const p = P(k); return mapRow(p.name, placeHref(p), p.addr ? esc(p.addr) : ''); }).join('');
  return `${back}
  <div class="sub" style="margin:0 4px 10px">點「開地圖」會開 Google 地圖（需要網路）。地址離線也看得到。</div>
  <div class="toolbar" style="justify-content:flex-start">${plan.days.map((d, i) => { const g = gmapsRoute(d.items); return g ? `<a class="chip" href="${g}" target="_blank" rel="noopener">🗺 DAY ${i + 1} 路線</a>` : ''; }).join('')}</div>
  ${plan.days.map((d, i) => { const r = rowsFor(d.items); return r ? `<h2>DAY ${i + 1}・${md(d.date)}（${wd(d.date)}）</h2><div class="card">${r}</div>` : ''; }).join('')}
  ${(() => { const r = rowsFor(plan.pool); return r ? `<h2>待排</h2><div class="card">${r}</div>` : ''; })()}
  ${extra ? `<h2>其他口袋名單</h2><div class="card">${extra}</div>` : ''}`;
}

// ---------- 住宿・交通 ----------
const JTYPES = { plane: ['✈', '航班'], hsr: ['🚄', '高鐵'], train: ['🚆', '火車'], bus: ['🚌', '客運'], car: ['🚗', '開車'], ship: ['⛴', '船'] };
function stayPage() {
  const list = stays.map(s => ({ ...s, p: P(s.place) || (s.name ? { name: s.name } : null) })).filter(s => s.p);
  const nights = s => Math.round((parseDate(s.to) - parseDate(s.from)) / 864e5);
  const js = journeys, addBtn = (act, n) => VIEWMODE ? '' : `<button class="btn ghost block" data-act="${act}">＋ 新增${n}</button>`;
  return `
  <a class="back" href="#home">‹ 首頁</a>
  <h2 style="margin-top:0">住宿</h2>
  ${list.map(s => `<div class="card lrow" style="padding:14px 16px" ${VIEWMODE ? '' : `data-act="stayedit" data-id="${esc(s.id)}"`}>
    <div class="body"><div class="name"><b>${esc(s.p.name)}</b>${s.p.note ? `<span class="tag">${esc(s.p.note)}</span>` : ''}</div>
    <div class="meta">${s.from && s.to ? `${md(s.from)} – ${md(s.to)}・${nights(s)} 晚` : ''}${s.p.addr ? `　${esc(s.p.addr)}` : ''}</div></div>
    <a class="btn ghost sm" href="${placeHref(s.p)}" target="_blank" rel="noopener">地圖</a>
  </div>`).join('') || '<div class="empty">還沒有住宿</div>'}
  ${addBtn('stayadd', '住宿')}
  <h2>去回程</h2>
  ${js.map(f => { const [ic, tn] = JTYPES[f.type] || JTYPES.plane; return `
    <div class="card" ${VIEWMODE ? '' : `data-act="jedit" data-id="${esc(f.id)}"`}>
      <div class="sub">${[f.label, f.date ? `${md(f.date)}（${wd(f.date)}）` : '', tn, f.no].filter(Boolean).map(esc).join('・')}</div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px">
        <div><div class="big">${esc(f.dep || '')}</div><div>${esc(f.from || '')}</div></div>
        <div class="sub">${ic} ──────</div>
        <div style="text-align:right"><div class="big">${esc(f.arr || '')}</div><div>${esc(f.to || '')}</div></div>
      </div>
      ${f.note ? `<div class="meta">${esc(f.note)}</div>` : ''}
    </div>`; }).join('') || '<div class="empty">還沒有去回程</div>'}
  ${addBtn('jadd', '去回程')}
  <div style="display:flex;justify-content:space-between;align-items:center"><h2>交通資訊</h2>${transport.length && !VIEWMODE ? delBtn('tr') : ''}</div>
  ${transport.map(t => `
    <div class="card ${delOn('tr') ? 'selrow' : ''}" ${delOn('tr') ? `data-sel="${t.id}"` : (VIEWMODE ? '' : `data-act="tredit" data-id="${t.id}"`)}>
      <div class="name">${delOn('tr') ? selMark(t.id) : ''}<b>${esc(t.name)}</b></div>
      ${t.route ? `<div>${esc(t.route)}</div>` : ''}
      <div class="meta">${[t.time, t.price].filter(Boolean).map(esc).join('・')}${t.pay ? `・<span class="warn">${esc(t.pay)}</span>` : ''}</div>
      ${t.note ? `<div class="meta">${esc(t.note)}</div>` : ''}
      ${t.link && !delOn('tr') ? `<a class="btn ghost sm" style="margin-top:8px" href="${esc(t.link)}" target="_blank" rel="noopener">時刻表／網站</a>` : ''}
    </div>`).join('') || '<div class="empty">還沒有交通資訊</div>'}
  ${VIEWMODE ? '' : delOn('tr') ? delBar('tr') : `<button class="btn ghost block" data-act="tradd">＋ 新增交通資訊</button>
  <div class="sub" style="text-align:center;margin-top:8px">點卡片可以編輯</div>`}`;
}

function trForm(t) {
  const isNew = !t;
  t = t || { id: uid() };
  openModal(isNew ? '新增交通資訊' : '編輯交通資訊', `
    <label>名稱</label><input id="t-name" value="${esc(t.name || '')}" placeholder="例：機場快線">
    <label>路線／起訖</label><input id="t-route" value="${esc(t.route || '')}" placeholder="例：機場 → 市區車站">
    <div class="row2">
      <div><label>所需時間</label><input id="t-time" value="${esc(t.time || '')}" placeholder="約 15 分"></div>
      <div><label>價格</label><input id="t-price" value="${esc(t.price || '')}" placeholder="${loc(200)}"></div>
    </div>
    <label>付款／注意</label><input id="t-pay" value="${esc(t.pay || '')}" placeholder="可刷交通卡">
    <label>時刻表或網站連結</label><input id="t-link" value="${esc(t.link || '')}" placeholder="https://">
    <label>備註</label><textarea id="t-note">${esc(t.note || '')}</textarea>
    <div class="btns">
      ${isNew ? '<button class="btn ghost" data-close>取消</button>' : '<button class="btn ghost" data-close>返回</button>'}
      <button class="btn" id="t-save">儲存</button>
    </div>`);
  $('#t-save').onclick = () => {
    const v = k => $('#t-' + k).value.trim();
    if (!v('name')) { toast('請輸入名稱'); return; }
    const out = { id: t.id, ...(t.key ? { key: t.key } : {}), name: v('name'), route: v('route'), time: v('time'), price: v('price'), pay: v('pay'), link: v('link'), note: v('note') };
    const i = transport.findIndex(x => x.id === out.id);
    if (i >= 0) transport[i] = out; else transport.push(out);
    LS.set('transport', transport); scheduleShare(); closeModal(); render(true);
  };
  const d = $('#t-del'); if (d) d.onclick = () => { if (confirm(`刪除「${t.name}」？`)) { transport = transport.filter(x => x.id !== t.id); LS.set('transport', transport); scheduleShare(); closeModal(); render(true); } };
}

// ---------- 餐廳 ----------
function plannedDay(placeId) {
  for (let i = 0; i < plan.days.length; i++) if (plan.days[i].items.some(it => it.place === placeId)) return `DAY ${i + 1}`;
  if (plan.pool.some(it => it.place === placeId)) return '待排';
  return '';
}
function foodPage() {
  const groups = [['food', '餐廳'], ['cafe', '咖啡・甜點']];
  return `
  <a class="back" href="#home">‹ 首頁</a>
  ${groups.map(([cat, label]) => `
    <h2 ${cat === 'food' ? 'style="margin-top:0"' : ''}>${label}</h2>
    <div class="card">
    ${Object.entries(allPlaces()).filter(([, p]) => p.cat === cat).map(([k, p]) => {
      const pd = plannedDay(k);
      return `<div class="lrow"><div class="body"><div><b>${esc(p.name)}</b>${pd ? `<span class="tag">${pd}</span>` : ''}</div>${placeMeta({ place: k })}</div>
        <a class="btn ghost sm" href="${placeHref(p)}" target="_blank" rel="noopener">地圖</a></div>`;
    }).join('')}
    </div>`).join('')}`;
}

// ---------- 花費（個人記帳）----------
const CATS = ['餐飲', '交通', '伴手禮', '物品', '門票', '住宿', '其他'];
// 以前記的「購物」等舊類別也要算進統計，排在後面
const catsOf = list => [...new Set([...CATS, ...list.map(e => e.cat).filter(Boolean)])];
// 每筆記：amount（輸入金額）、cur（幣別代碼）、rate（當下匯率）、local（換算後的當地幣別金額）
const expPay = e => e.pay === 'card' ? 'card' : 'cash';
const expCur = e => e.cur === 'TWD' ? 'TWD' : LOCAL;
const expAmt = e => +(e.amount ?? e.local ?? e.yen) || 0;
const expRate = e => DOMESTIC ? 1 : +e.rate > 0 ? +e.rate : rate;
const expTWD = e => expCur(e) === 'TWD' ? expAmt(e) : expAmt(e) * expRate(e);
const expLocal = e => expCur(e) === LOCAL ? expAmt(e) : expAmt(e) / expRate(e);
const fmtAmt = (cur, n) => cur === 'TWD' ? twd(n) : loc(n);
const PAYS = { cash: '現金', card: '信用卡' };

// 匯率：自動（open.er-api）／手動
let rateMode = LS.get('rateMode', 'auto'), rateAt = LS.get('rateAt', 0), rateBusy = false, rateTry = 0;
const hm = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const rateStatus = () => rateMode === 'manual'
  ? `<span class="sub">手動</span><button class="btn ghost sm" data-act="rateauto">自動</button>`
  : `<span class="sub">${rateBusy ? '更新中…' : rateAt ? '自動・更新於 ' + hm(rateAt) : '自動・尚未更新'}</span><button class="btn ghost sm" data-act="ratefetch" title="重新抓匯率">↻</button>`;
async function fetchRate(force) {
  if (VIEWMODE || DOMESTIC || rateBusy || rateMode === 'manual') return;
  if (!force && rateAt && Date.now() - rateAt < 864e5) return;
  if (!force && Date.now() - rateTry < 10 * 60e3) return; // 剛失敗過就先不要一直重試
  if (!navigator.onLine) return;
  rateBusy = true; rateTry = Date.now(); refreshRateUI();
  let ok = false;
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/' + encodeURIComponent(LOCAL), { cache: 'no-store' });
    const j = await r.json();
    const v = j && j.rates && +j.rates.TWD;
    if (v > 0 && rateMode === 'auto') {
      rate = +v.toPrecision(6); rateAt = Date.now();
      LS.set('rate', rate); LS.set('rateCur', LOCAL); LS.set('rateAt', rateAt); ok = true;
    }
  } catch (e) { /* 沒網路或抓失敗：沿用上次的匯率，不跳錯誤 */ }
  rateBusy = false;
  const onMoney = (location.hash.slice(1) || 'home').split('/')[0] === 'money';
  // 正在打字或開著視窗時不重畫，只更新匯率欄位和文字
  const busy = !$('#modal').classList.contains('hidden') || (document.activeElement && document.activeElement.closest && document.activeElement.closest('#app input, #app select'));
  if (ok && onMoney && !busy) render(true);
  else {
    refreshRateUI();
    if (ok) { const ri = $('#cv-rate'); if (ri && document.activeElement !== ri) ri.value = rate; const c = $('#ef-conv'); if (c) c.textContent = expConvText(); }
  }
}
function refreshRateUI() { const st = $('#rate-st'); if (st) st.innerHTML = rateStatus(); }

// 頁面上的表單狀態（輸入到一半切換按鈕也不會不見）
const expToday = () => { const t = todayStr(); return t >= CONFIG.start && t <= CONFIG.end ? t : CONFIG.start; };
const expBlank = () => ({ id: null, date: expToday(), cat: '餐飲', title: '', pay: 'cash', cur: LOCAL, amount: '' });
ui.exp = expBlank();
function expConvText() {
  const f = ui.exp, v = +f.amount || 0, r = f.id ? expRate(expenses.find(x => x.id === f.id) || {}) : rate;
  if (!v || DOMESTIC) return '';
  return f.cur === 'TWD' ? `約 ${loc(v / r)}` : `約 ${twd(v * r)}`;
}
function expFormCard() {
  const f = ui.exp, editing = !!f.id;
  const dayOpts = plan.days.map(d => `<option value="${d.date}" ${f.date === d.date ? 'selected' : ''}>${md(d.date)}（${wd(d.date)}）</option>`).join('')
    + (plan.days.some(d => d.date === f.date) ? '' : `<option value="${f.date}" selected>${md(f.date)}</option>`);
  const seg = (k, opts) => `<div class="seg">${opts.map(([v, t]) => `<button type="button" class="${f[k] === v ? 'on' : ''}" data-act="efset" data-k="${k}" data-v="${v}">${t}</button>`).join('')}</div>`;
  return `
  <div class="card ${editing ? 'editing' : ''}" id="expform">
    <h3>${editing ? '✏️ 編輯這筆' : '記一筆'}</h3>
    ${DOMESTIC ? `<label>付款</label>${seg('pay', [['cash', '現金'], ['card', '信用卡']])}` : `<div class="row2">
      <div><label>付款</label>${seg('pay', [['cash', '現金'], ['card', '信用卡']])}</div>
      <div><label>幣別</label>${seg('cur', [[LOCAL, esc(CUR.name)], ['TWD', '台幣']])}</div>
    </div>`}
    <label>金額（${f.cur === 'TWD' ? '台幣' : esc(CUR.name)}）</label>
    <input id="ef-amt" type="number" step="any" inputmode="decimal" value="${f.amount}" placeholder="0">
    <div class="sub" id="ef-conv">${expConvText()}</div>
    <label>品項</label><input id="ef-title" value="${esc(f.title)}" placeholder="例：午餐">
    <label>類別</label>
    <div class="catchips">${(CATS.includes(f.cat) ? CATS : [...CATS, f.cat]).map(c => `<button type="button" class="chip ${f.cat === c ? 'on' : ''}" data-act="efset" data-k="cat" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <label>日期</label><select id="ef-date">${dayOpts}</select>
    <div class="btns">
      ${editing ? '<button class="btn ghost" data-act="efcancel">取消編輯</button>' : ''}
      <button class="btn" data-act="efsave">${editing ? '儲存修改' : '儲存'}</button>
    </div>
  </div>`;
}
function expSave() {
  const f = ui.exp, v = +f.amount;
  if (!v || v <= 0) { toast('請輸入金額'); $('#ef-amt') && $('#ef-amt').focus(); return; }
  const old = f.id ? expenses.find(x => x.id === f.id) : null;
  // 新增用目前匯率；編輯舊紀錄沿用那筆當初的匯率
  const r = DOMESTIC ? 1 : old && +old.rate > 0 ? +old.rate : rate;
  const out = { ...(old || {}), id: f.id || uid(), date: f.date, cat: f.cat, title: f.title.trim(), pay: f.pay, cur: f.cur,
    amount: v, rate: r, local: f.cur === LOCAL ? v : roundL(v / r), updated: Date.now() };
  const i = expenses.findIndex(x => x.id === out.id);
  if (i >= 0) expenses[i] = out; else expenses.push(out);
  saveExp(); toast(old ? '已更新' : '已記一筆');
  ui.exp = { ...expBlank(), date: f.date };
  render(true);
}
function moneyPage() {
  const sum = (list, fn) => list.reduce((t, e) => t + fn(e), 0);
  const totalTWD = sum(expenses, expTWD);
  const localPart = sum(expenses.filter(e => expCur(e) === LOCAL), expAmt), twdPart = sum(expenses.filter(e => expCur(e) === 'TWD'), expAmt);
  const payLine = p => {
    const l = expenses.filter(e => expPay(e) === p);
    if (!l.length) return '';
    const j = DOMESTIC ? 0 : sum(l.filter(e => expCur(e) === LOCAL), expAmt), t = sum(l.filter(e => expCur(e) === 'TWD'), expAmt);
    return `${PAYS[p]} ${[j ? loc(j) : '', t ? twd(t) : ''].filter(Boolean).join(' ＋ ')}`;
  };
  const byDate = {};
  expenses.slice().sort((x, y) => y.date.localeCompare(x.date) || ((+y.updated || 0) - (+x.updated || 0))).forEach(e => (byDate[e.date] = byDate[e.date] || []).push(e));
  const byCat = catsOf(expenses).map(c => [c, sum(expenses.filter(e => e.cat === c), expTWD)]).filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
  const del = delOn('exp');
  return `${syncBadge()}
  <div class="card">
    <div class="sub">${me && !SOLO ? esc(memberName(me)) + '的' : '我的'}總花費${DOMESTIC ? '' : '（換成台幣）'}</div>
    <div class="big">${twd(totalTWD)}</div>
    ${expenses.length ? `${DOMESTIC ? '' : `<div class="meta">${esc(CUR.name)} ${loc(localPart)}　台幣 ${twd(twdPart)}</div>`}
    <div class="meta">${[payLine('cash'), payLine('card')].filter(Boolean).join('　/　')}</div>` : ''}
    ${byCat.length ? `<div class="catsum">${byCat.map(([c, v]) => `<div class="catrow"><span>${esc(c)}</span><div class="bar"><div style="width:${Math.max(2, Math.round(v / totalTWD * 100))}%"></div></div><span class="n">${twd(v)} <span class="sub">${Math.round(v / totalTWD * 100)}%</span></span></div>`).join('')}</div>` : ''}
  </div>
  ${del ? '' : expFormCard()}
  ${DOMESTIC ? '' : `<div class="card">
    <h3>${esc(CUR.name)} ⇄ 台幣</h3>
    <div class="row2">
      <div><label>${esc(CUR.name)}</label><input id="cv-local" type="number" step="any" inputmode="decimal" placeholder="1000"></div>
      <div><label>台幣</label><input id="cv-twd" type="number" step="any" inputmode="decimal" placeholder="${Math.round(1000 * rate)}"></div>
    </div>
    <label>匯率：1 ${esc(CUR.name)} = ? 台幣</label>
    <div class="ratebox"><input id="cv-rate" type="number" step="any" inputmode="decimal" value="${rate}"><span id="rate-st">${rateStatus()}</span></div>
  </div>`}
  ${expenses.length ? `<div class="toolbar" style="margin-top:10px">${del ? '' : '<button class="chip" data-act="expexport">⬇ 匯出</button>'}${delBtn('exp')}</div>` : ''}
  ${Object.keys(byDate).length ? Object.entries(byDate).map(([d, list]) => `
    <h2>${md(d)}（${wd(d)}）<span class="sub">　${twd(sum(list, expTWD))}</span></h2>
    <div class="card">${list.map(e => {
      const c = expCur(e), a = expAmt(e);
      return `
      <div class="exp ${del ? 'selrow' : ''} ${ui.exp.id === e.id ? 'on' : ''}" ${del ? `data-sel="${e.id}"` : `data-act="expedit" data-id="${e.id}"`}>
        <div style="display:flex;gap:10px;align-items:center">${del ? selMark(e.id) : ''}<div><div>${esc(e.title || e.cat)}</div><div class="meta">${esc(e.cat)}・${PAYS[expPay(e)]}</div></div></div>
        <div class="r"><b>${fmtAmt(c, a)}</b>${DOMESTIC ? '' : `<div class="meta">${c === 'TWD' ? loc(expLocal(e)) : twd(expTWD(e))}</div>`}</div>
      </div>`; }).join('')}</div>`).join('') : '<div class="empty" style="margin-top:12px">還沒有記帳</div>'}
  ${delBar('exp')}`;
}

// ---------- 金額＋幣別（購物清單的預算、實付）----------
// k = 'budget'｜'actual'。s[k] 一律是當地幣別金額；另外記 kAmt（輸入金額）、kCur（幣別）、kRate（當下匯率）
function moneyOf(s, k) {
  const cur = s[k + 'Cur'] === 'TWD' ? 'TWD' : LOCAL;
  const amt = +(s[k + 'Amt'] || s[k]) || 0, r = DOMESTIC ? 1 : +s[k + 'Rate'] > 0 ? +s[k + 'Rate'] : rate;
  return { cur, amt, rate: r, twd: cur === 'TWD' ? amt : amt * r, local: cur === LOCAL ? amt : amt / r };
}
function moneyText(s, k) {
  const m = moneyOf(s, k);
  return DOMESTIC ? twd(m.amt) : m.cur === 'TWD' ? `${twd(m.amt)}（${loc(m.local)}）` : `${loc(m.amt)}（${twd(m.twd)}）`;
}
function moneyField(id, s, k, ph) {
  const m = moneyOf(s, k);
  const input = `<input id="${id}" type="number" step="any" inputmode="decimal" value="${m.amt || ''}" placeholder="${ph}">`;
  return DOMESTIC ? input : `<div class="mf" data-cur="${m.cur}">${input}<div class="seg">${[[LOCAL, esc(CUR.name)], ['TWD', '台幣']].map(([v, t]) => `<button type="button" data-mcur="${v}" class="${m.cur === v ? 'on' : ''}">${t}</button>`).join('')}</div></div><div class="sub mf-conv" id="${id}-conv"></div>`;
}
// 已經記過金額的，修改時沿用當初的匯率（跟花費頁一樣）
const moneyRate = (s, k) => moneyOf(s, k).amt && +s[k + 'Rate'] > 0 ? +s[k + 'Rate'] : rate;
function bindMoney(id, s, k) {
  if (DOMESTIC) return;
  const inp = $('#' + id), box = inp.closest('.mf'), r = moneyRate(s, k);
  const upd = () => { const v = +inp.value || 0; $('#' + id + '-conv').textContent = !v ? '' : box.dataset.cur === 'TWD' ? `約 ${loc(v / r)}` : `約 ${twd(v * r)}`; };
  inp.oninput = upd;
  box.querySelectorAll('[data-mcur]').forEach(b => b.onclick = () => {
    box.dataset.cur = b.dataset.mcur;
    box.querySelectorAll('[data-mcur]').forEach(x => x.classList.toggle('on', x === b));
    upd();
  });
  upd();
}
function readMoney(id, s, k) {
  const inp = $('#' + id), v = Math.max(0, +inp.value || 0), cur = DOMESTIC ? 'TWD' : inp.closest('.mf').dataset.cur;
  if (!v) return { [k]: '', [k + 'Amt']: '', [k + 'Cur']: cur, [k + 'Rate']: '' };
  const r = DOMESTIC ? 1 : moneyRate(s, k);
  return { [k]: cur === LOCAL ? v : roundL(v / r), [k + 'Amt']: v, [k + 'Cur']: cur, [k + 'Rate']: r };
}

// ---------- 花費匯出（CSV、可列印的總結）----------
const expSorted = () => expenses.slice().sort((x, y) => x.date.localeCompare(y.date) || ((+x.updated || 0) - (+y.updated || 0)));
function expCSV() {
  const cell = v => {
    let s = String(v ?? '');
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // 避免 Excel 把文字當成公式
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const curName = c => c === 'TWD' ? '台幣' : CUR.name;
  const head = DOMESTIC ? ['日期', '星期', '類別', '品項', '付款', '金額（台幣）']
    : ['日期', '星期', '類別', '品項', '付款', '幣別', '金額', `匯率（1 ${CUR.name}＝？台幣）`, `換算${CUR.name}`, '換算台幣'];
  const rows = expSorted().map(e => {
    const base = [e.date, wd(e.date), e.cat, e.title || '', PAYS[expPay(e)]];
    return DOMESTIC ? [...base, expAmt(e)] : [...base, curName(expCur(e)), expAmt(e), expRate(e), roundL(expLocal(e)), +expTWD(e).toFixed(2)];
  });
  return '\ufeff' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n'; // 開頭的 BOM 讓 Excel 正確顯示中文
}
function reportHTML() {
  const list = expSorted(), sum = l => l.reduce((t, e) => t + expTWD(e), 0), sumL = l => l.reduce((t, e) => t + expLocal(e), 0);
  const cols = l => `<td class="n">${l.length}</td>${DOMESTIC ? '' : `<td class="n">${loc(sumL(l))}</td>`}<td class="n">${twd(sum(l))}</td>`;
  const table = (name, groups) => `<table><thead><tr><th>${name}</th><th class="n">筆數</th>${DOMESTIC ? '' : `<th class="n">${esc(CUR.name)}</th>`}<th class="n">台幣</th></tr></thead><tbody>${groups.filter(([, l]) => l.length).map(([n, l]) => `<tr><td>${esc(n)}</td>${cols(l)}</tr>`).join('')}</tbody></table>`;
  const dates = [...new Set(list.map(e => e.date))], cats = catsOf(list);
  return `<section class="report">
    <h1>${esc(CONFIG.appName)} 花費總結</h1>
    <div class="s">${CONFIG.start.replace(/-/g, '/')} – ${CONFIG.end.replace(/-/g, '/')}${me ? '・' + esc(memberName(me)) : ''}・共 ${list.length} 筆</div>
    <div class="tot">${twd(sum(list))}</div>
    ${DOMESTIC ? '' : `<div class="s">換算${esc(CUR.name)}約 ${loc(sumL(list))}。每筆依記帳當時的匯率換算，四捨五入後加總可能差 1 元。</div>`}
    <h2>每日小計</h2>${table('日期', dates.map(d => [`${md(d)}（${wd(d)}）`, list.filter(e => e.date === d)]))}
    <h2>類別小計</h2>${table('類別', cats.map(c => [c, list.filter(e => e.cat === c)]))}
    <h2>付款方式小計</h2>${table('付款', Object.entries(PAYS).map(([k, n]) => [n, list.filter(e => expPay(e) === k)]))}
    <h2>明細</h2>
    <table><thead><tr><th>日期</th><th>品項</th><th>付款</th><th class="n">金額</th>${DOMESTIC ? '' : '<th class="n">台幣</th>'}</tr></thead><tbody>
    ${list.map(e => `<tr><td>${md(e.date)}</td><td class="w">${esc(e.title || e.cat)}<div class="s">${esc(e.cat)}</div></td><td>${PAYS[expPay(e)]}</td><td class="n">${fmtAmt(expCur(e), expAmt(e))}${DOMESTIC ? '' : `<div class="s">匯率 ${expRate(e)}</div>`}</td>${DOMESTIC ? '' : `<td class="n">${twd(expTWD(e))}</td>`}</tr>`).join('')}
    </tbody></table>
  </section>`;
}
function reportPage() {
  if (!expenses.length) return '<a class="back" href="#money">‹ 花費</a><div class="empty">還沒有記帳</div>';
  return `<div class="noprint"><a class="back" href="#money">‹ 花費</a>
    <div class="row2" style="margin-bottom:8px"><button class="btn" data-act="doprint">列印／存成 PDF</button><button class="btn ghost" data-act="reportfile">分享總結檔</button></div>
    <div class="sub" style="margin:0 4px 12px">如果按了列印沒反應，用「分享總結檔」存下來，再用瀏覽器打開列印。</div></div>${reportHTML()}`;
}
// 不靠網路和 App 也能打開、列印的單一檔案
function reportFile() {
  return `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(CONFIG.appName)} 花費總結</title><style>
body{font-family:-apple-system,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif;margin:0 auto;max-width:720px;padding:16px;color:#222;font-size:14px}
h1{font-size:20px;margin:0}h2{font-size:15px;margin:18px 0 6px;break-after:avoid}.tot{font-size:24px;font-weight:700;margin-top:8px}.s{color:#666;font-size:12px}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:5px 4px;border-bottom:1px solid #ddd;vertical-align:top}th{color:#666;font-size:12px}tr{break-inside:avoid}thead{display:table-header-group}.n{text-align:right;white-space:nowrap}.w{word-break:break-word}@page{margin:14mm}@media print{body{padding:0;max-width:none}}
</style></head><body>${reportHTML()}</body></html>`;
}
function exportMenu() {
  openModal('匯出花費', `
    <button class="btn block" id="xp-csv">📊 下載 CSV</button>
    <div class="sub" style="margin:4px 2px 12px">每筆明細，可以直接用 Excel 打開。</div>
    <button class="btn ghost block" id="xp-pdf">🖨 花費總結（可列印／存 PDF）</button>
    <div class="sub" style="margin:4px 2px 12px">總額、每日、類別、付款方式小計和明細。</div>
    <div class="btns"><button class="btn ghost" data-close>返回</button></div>`);
  $('#xp-csv').onclick = () => { closeModal(); shareFile(expCSV(), `${SHORT}花費_${todayStr()}.csv`, `${SHORT}花費`, 'text/csv'); };
  $('#xp-pdf').onclick = () => { closeModal(); location.hash = '#report'; };
}

// ---------- 購物清單 ----------
const saveShop = () => { LS.set('shop', shop); scheduleShare(); };
// 分組：地點 → 店家。選店家就歸到所在地點底下；自己打的店名自成一組
const shopGroup = s => {
  const p = P(s.place);
  if (!p) return { key: 't:' + (s.store || ''), name: s.store || '未指定店家', sub: '' };
  const par = parentOf(p);
  if (par) return { key: p.in, name: par.name, sub: p.name, place: par };
  return { key: s.place, name: p.name, sub: '', place: p };
};
const shopWhere = s => { const g = shopGroup(s); return g.sub ? g.name + '・' + g.sub : g.name; };
const shopFor = s => s.for || '自己';
function shopRow(s) {
  const p = P(s.place);
  const meta = [];
  if (s.done && s.actual) meta.push('實付 ' + moneyText(s, 'actual'));
  else if (s.budget) meta.push('預算 ' + moneyText(s, 'budget'));
  meta.push(ui.shopBy === 'store' ? '幫 ' + esc(shopFor(s)) : esc(shopWhere(s)));
  if (s.note) meta.push(esc(s.note));
  if (delOn('shop')) return `
  <div class="check selrow" data-sel="${s.id}">${selMark(s.id)}
    <span>${esc(s.name)}${s.qty > 1 ? ` <b>×${s.qty}</b>` : ''}<div class="meta">${meta.join('・')}</div></span>
  </div>`;
  return `
  <div class="check ${s.done ? 'done' : ''}">
    <input type="checkbox" ${VIEWMODE ? 'disabled' : `data-act="shopck" data-id="${s.id}"`} ${s.done ? 'checked' : ''}>
    <span ${VIEWMODE ? '' : `data-act="shopedit" data-id="${s.id}" style="cursor:pointer"`}>${esc(s.name)}${s.qty > 1 ? ` <b>×${s.qty}</b>` : ''}<div class="meta">${meta.join('・')}</div></span>
    ${p && (ui.shopBy !== 'store' || parentOf(p)) ? `<a class="btn ghost sm" href="${placeHref(p)}" target="_blank" rel="noopener">地圖</a>` : ''}
  </div>`;
}
const doneCount = list => `${list.filter(s => s.done).length}/${list.length}`;
function shopByPlace() {
  const groups = {};
  shop.forEach(s => {
    const g = shopGroup(s);
    const G = groups[g.key] = groups[g.key] || { name: g.name, place: g.place, items: [] };
    G.items.push(s);
  });
  const rank = G => G.place ? areaOf(G.place)[0] : (G.name === '未指定店家' ? 1000 : 500);
  const keys = Object.keys(groups).sort((a, b) => {
    const A = groups[a], B = groups[b];
    const ra = A.items.every(s => s.done), rb = B.items.every(s => s.done);
    if (ra !== rb) return ra ? 1 : -1;
    return (rank(A) - rank(B)) || A.name.localeCompare(B.name, 'zh-Hant');
  });
  return keys.map(k => {
    const G = groups[k];
    const subs = {};
    G.items.forEach(s => (subs[shopGroup(s).sub] = subs[shopGroup(s).sub] || []).push(s));
    const names = Object.keys(subs).sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b, 'zh-Hant')));
    const rows = list => list.slice().sort((a, b) => a.done - b.done).map(shopRow).join('');
    const body = names.length === 1 && names[0] === '' ? rows(subs[''])
      : names.map(n => `<div class="shopsub">${n ? '🏬 ' + esc(n) : '不限店家'}<span class="sub">${doneCount(subs[n])}</span></div>${rows(subs[n])}`).join('');
    return `<div class="shoph"><h2>${esc(G.name)}<span class="sub">　${doneCount(G.items)}</span></h2>
      ${G.place && !delOn('shop') ? `<a class="btn ghost sm" href="${placeHref(G.place)}" target="_blank" rel="noopener">地圖</a>` : ''}</div>
      <div class="card">${body}</div>`;
  }).join('');
}
function shopByFor() {
  const groups = {};
  shop.forEach(s => (groups[shopFor(s)] = groups[shopFor(s)] || []).push(s));
  return Object.keys(groups).sort((a, b) => groups[a].every(s => s.done) - groups[b].every(s => s.done)).map(k => {
    const list = groups[k].slice().sort((a, b) => a.done - b.done);
    return `<h2>${esc(k)}<span class="sub">　${doneCount(list)}</span></h2>
      <div class="card">${list.map(shopRow).join('')}</div>`;
  }).join('');
}
function shopPage() {
  const done = shop.filter(s => s.done).length;
  const total = (k, list) => {
    const ms = list.map(s => moneyOf(s, k)), sum = f => ms.reduce((t, m) => t + m[f], 0);
    return DOMESTIC ? twd(sum('twd')) : `${loc(sum('local'))}（${twd(sum('twd'))}）`;
  };
  return `${VIEWMODE ? `<div class="viewbar">👀 ${esc(viewBy || '朋友')}的購物清單（唯讀）</div>` : syncBadge()}
  <div class="card">
    <h3>購物清單</h3>
    <div class="sub">已買 ${done} / ${shop.length}</div>
    <div class="progress"><div style="width:${shop.length ? done / shop.length * 100 : 0}%"></div></div>
    <div class="meta" style="margin-top:8px">預算合計 ${total('budget', shop)}　實付 ${total('actual', shop.filter(s => s.done))}</div>
  </div>
  <div class="toolbar">
    <button class="chip ${ui.shopBy === 'store' ? 'on' : ''}" data-act="shopby" data-by="store">依地點</button>
    <button class="chip ${ui.shopBy === 'for' ? 'on' : ''}" data-act="shopby" data-by="for">依幫誰買</button>
    ${shop.length && !VIEWMODE ? delBtn('shop') : ''}
  </div>
  ${shop.length ? (ui.shopBy === 'store' ? shopByPlace() : shopByFor()) : '<div class="empty">還沒有要買的東西</div>'}
  ${VIEWMODE ? '' : `${delOn('shop') ? delBar('shop') : '<button class="btn block" data-act="shopadd">＋ 新增要買的東西</button>'}
  <div class="sub" style="text-align:center;margin-top:12px">點品名可以編輯・店家可以在地點管理設定屬於哪個地點・${shareInfo.id ? '唯讀連結的人也看得到這份清單' : '只有你看得到這份清單'}</div>`}`;
}
// 「在哪買」選單：有店家的地點分組列出，其他地點放後面
function shopPlaceOpts(cur) {
  const all = Object.entries(allPlaces()).filter(([, p]) => p.cat !== 'transport');
  const opt = (k, label) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${esc(label)}</option>`;
  const byName = ([, a], [, b]) => a.name.localeCompare(b.name, 'zh-Hant');
  const kidsOf = {};
  all.forEach(([k, p]) => { if (parentOf(p)) (kidsOf[p.in] = kidsOf[p.in] || []).push([k, p]); });
  const parents = all.filter(([k, p]) => !isStore(p) && kidsOf[k])
    .sort((x, y) => (areaOf(x[1])[0] - areaOf(y[1])[0]) || byName(x, y));
  const shopFirst = ([, a], [, b]) => (['shop', 'souvenir'].includes(a.cat) ? 0 : 1) - (['shop', 'souvenir'].includes(b.cat) ? 0 : 1);
  const rest = all.filter(([k, p]) => !parentOf(p) && !kidsOf[k]).sort((x, y) => shopFirst(x, y) || byName(x, y));
  return parents.map(([k, p]) => `<optgroup label="${esc(p.name)}">${opt(k, p.name + '（不限店家）')}${kidsOf[k].sort(byName).map(([sk, sp]) => opt(sk, '🏬 ' + sp.name)).join('')}</optgroup>`).join('')
    + (rest.length ? `<optgroup label="${parents.length ? '其他地點・店家' : '地點・店家'}">${rest.map(([k, p]) => opt(k, (isStore(p) ? '🏬 ' : '') + p.name)).join('')}</optgroup>` : '');
}
function shopForm(s, forceNew) {
  const isNew = forceNew || !s;
  s = s || { id: uid(), name: '', qty: 1, budget: '', place: '', store: '', for: '', note: '', done: false, actual: '' };
  const fors = [...new Set(['自己', ...shop.map(x => x.for).filter(Boolean)])];
  const stores = [...new Set(shop.map(x => x.store).filter(Boolean))];
  openModal(isNew ? '新增要買的東西' : '編輯', `
    <label>品名</label><input id="s-name" value="${esc(s.name)}" placeholder="例：抹茶餅乾">
    <label>數量</label><input id="s-qty" type="number" inputmode="numeric" min="1" value="${s.qty || 1}">
    <label>預算（總共）</label>${moneyField('s-budget', s, 'budget', '0')}
    <label>在哪買</label><select id="s-place"><option value="">（自己填店名）</option>${shopPlaceOpts(s.place)}<option value="__new">＋ 新增店家…</option></select>
    <input id="s-store" list="dl-store" value="${esc(s.store || '')}" placeholder="店名，例：藥妝店" style="margin-top:6px">
    <datalist id="dl-store">${stores.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
    <label>幫誰買</label><input id="s-for" list="dl-for" value="${esc(s.for || '')}" placeholder="自己">
    <datalist id="dl-for">${fors.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
    <label>備註</label><input id="s-note" value="${esc(s.note || '')}" placeholder="例：要買綠色包裝">
    <label><input type="checkbox" id="s-done" ${s.done ? 'checked' : ''} style="width:auto;vertical-align:-2px"> 已買</label>
    <label>實際價格</label>${moneyField('s-actual', s, 'actual', '買了再填')}
    <div class="btns">
      ${isNew ? '<button class="btn ghost" data-close>取消</button>' : '<button class="btn ghost" data-close>返回</button>'}
      <button class="btn" id="s-save">儲存</button>
    </div>`);
  bindMoney('s-budget', s, 'budget'); bindMoney('s-actual', s, 'actual');
  const sel = $('#s-place'), st = $('#s-store');
  const sync = () => st.classList.toggle('hidden', !!sel.value);
  let last = sel.value;
  const read = () => ({ ...s, updated: Date.now(), name: $('#s-name').value.trim(), qty: Math.max(1, +$('#s-qty').value || 1), ...readMoney('s-budget', s, 'budget'),
    place: sel.value === '__new' ? last : sel.value, store: (sel.value && sel.value !== '__new') ? '' : st.value.trim(), for: $('#s-for').value.trim(),
    note: $('#s-note').value.trim(), done: $('#s-done').checked, ...readMoney('s-actual', s, 'actual') });
  sel.onchange = () => {
    if (sel.value !== '__new') { last = sel.value; sync(); return; }
    // 新增店家：所在地點預設為剛剛選的地點（或剛剛選的店家所在的地點）
    const draft = read(); draft.place = last;
    const lp = P(last), pin = lp ? (isStore(lp) ? (parentOf(lp) ? lp.in : '') : last) : '';
    const back = d => shopForm(d, isNew);
    placeForm(null, nid => back({ ...draft, place: nid, store: '' }), () => back(draft), { kind: 'store', in: pin, cat: 'shop', name: last ? '' : (draft.store || '') });
  };
  sync();
  if (isNew && !s.name) setTimeout(() => $('#s-name')?.focus(), 50);
  $('#s-save').onclick = () => {
    const out = read();
    if (!out.name) { toast('請輸入品名'); return; }
    const i = shop.findIndex(x => x.id === out.id);
    if (i >= 0) shop[i] = out; else shop.push(out);
    saveShop(); closeModal(); render(true);
  };
  const del = $('#s-del');
  if (del) del.onclick = () => { if (confirm(`刪除「${s.name}」？`)) { shop = shop.filter(x => x.id !== s.id); markDeleted('shop', s.id); saveShop(); closeModal(); render(true); } };
}
function askActual(s) {
  // 預設用跟預算一樣的幣別
  const base = { ...s, actual: '', actualAmt: '', actualCur: moneyOf(s, 'budget').cur };
  openModal(`買到了：${s.name}`, `
    <label>實際價格（可留空）</label>${moneyField('a-amt', base, 'actual', moneyOf(s, 'budget').amt || 0)}
    <div class="btns"><button class="btn ghost" id="a-skip">略過</button><button class="btn" id="a-save">儲存</button></div>`);
  bindMoney('a-amt', base, 'actual');
  setTimeout(() => { const a = $('#a-amt'); if (a) a.focus(); }, 50);
  $('#a-skip').onclick = () => { closeModal(); render(true); };
  $('#a-save').onclick = () => { Object.assign(s, readMoney('a-amt', base, 'actual'), { updated: Date.now() }); saveShop(); closeModal(); render(true); };
}

// ---------- 雲端同步 ----------
const saveExp = () => LS.set('expenses', expenses);
function markDeleted(kind, id) { tombs[kind][id] = Date.now(); LS.set('tombs', tombs); }
// 每次同步：送出和 base 不同的資料 → 拿回雲端較新的版本 → 三方合併（merge.js）→ 有合併出新內容就再送一次
const tripCode = () => (tripOf(TRIP_ID) || {}).code || '';
function getDoc(k) { return { config: CONFIG, plan, places: myPlaces, transport, extras, glists, journeys, stays, checks, expenses, shop }[k]; }
function setDoc(k, v) {
  if (k === 'config') CONFIG = v; else if (k === 'plan') plan = v; else if (k === 'places') myPlaces = v; else if (k === 'transport') transport = v;
  else if (k === 'extras') extras = v; else if (k === 'glists') glists = v; else if (k === 'journeys') journeys = v; else if (k === 'stays') stays = v;
  else if (k === 'checks') checks = v; else if (k === 'expenses') expenses = v; else if (k === 'shop') shop = v;
}
const syncKeys = () => me ? DOC_KEYS : SHARED;
const unsynced = () => !VIEWMODE && syncKeys().some(k => !same(getDoc(k), DOCS[k].base));
// 正在打字或開著表單時先不更新畫面，免得把填到一半的內容蓋掉
function uiBusy() {
  const a = document.activeElement, ck = $('#ck-new');
  return !$('#modal').classList.contains('hidden') || location.hash === '#settings' || !!(ck && ck.value.trim())
    || !!(a && a.closest('#app') && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && a.type !== 'checkbox')));
}
function scheduleSync(ms = 1500) { if (VIEWMODE) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => syncNow(), ms); }
async function syncNow(manual) {
  if (VIEWMODE) return;
  if (!navigator.onLine) { if (manual) toast('沒有網路，連線後會自動同步'); return; }
  if (syncing) { syncAgain = true; return; }
  if (uiBusy()) { scheduleSync(3000); return; }
  syncing = true; clearTimeout(syncTimer);
  let reload = false, changed = false, retried = false;
  try {
    for (let n = 0; n < 8; n++) {
      const who = me, keys = syncKeys(), known = {}, push = [];
      keys.forEach(k => { known[k] = DOCS[k].ver; const v = getDoc(k); if (!same(v, DOCS[k].base)) push.push({ key: k, ver: DOCS[k].ver, value: clone(v) }); });
      let r;
      try { r = await rpc('trip_sync', { p_code: tripCode(), p_member: who || '', p_push: push, p_known: known }); }
      catch (e) {
        // 連結換過：主人的手機自動拿新的代碼再試一次
        if (e.code === 'BAD_CODE' && !retried && loggedIn()) { retried = true; const old = tripCode(); await refreshMyTrips(); if (tripCode() !== old) continue; }
        throw e;
      }
      if (who !== me) continue;            // 途中換人了，個人資料要重來
      Object.entries(r.saved).forEach(([k, ver]) => { DOCS[k] = { ver, base: push.find(p => p.key === k).value }; writeDoc(TRIP_ID, k, me, { ...DOCS[k], value: getDoc(k) }); });
      if (r.docs.length) {
        if (uiBusy()) { syncAgain = true; break; }  // 先不套用，等表單關掉再拿一次
        r.docs.forEach(d => {
          const local = getDoc(d.key), out = mergeDoc(d.key, DOCS[d.key].base, local, d.value);
          if (!same(out, local)) { changed = true; if (d.key === 'config') reload = true; }
          DOCS[d.key] = { ver: d.ver, base: clone(d.value) };
          setDoc(d.key, clone(out)); writeDoc(TRIP_ID, d.key, me, { ...DOCS[d.key], value: out });
        });
      }
      if (!unsynced()) break;
    }
    lastSync = Date.now(); LS.set('lastSync', lastSync); syncErr = '';
    if (changed) scheduleShare();
    if (manual) toast('已同步');
  } catch (err) {
    syncErr = String(err.message || err);
    if (manual) toast('同步失敗：' + syncErr);
  } finally {
    syncing = false;
    if (syncAgain) { syncAgain = false; scheduleSync(uiBusy() ? 3000 : 300); }
  }
  // 設定變了（日期、幣別、同行者…）要重新載入才會全部套用
  if (reload) { rememberTrip({ id: TRIP_ID, name: CONFIG.appName, start: CONFIG.start, end: CONFIG.end }); location.reload(); return; }
  const page = (location.hash.slice(1) || 'home').split('/')[0];
  if (changed || (['money', 'shop', 'more'].includes(page) && !uiBusy())) { ui.sel = new Set(ui.sel); render(true); }
}
const syncText = () => syncErr ? '同步失敗：' + esc(syncErr) : unsynced() ? (navigator.onLine ? '同步中…' : '離線，連線後會自動補傳') : lastSync ? '已同步 ' + hm(lastSync) : '尚未同步';
const syncBadge = () => `<div class="syncbar ${syncErr ? 'err' : ''}">☁ ${syncText()}　<a href="#" data-act="syncnow">立即同步</a></div>`;
// 換人：花費、購物、出發前確認是每個人自己的，換成那個人的那一份
function setMe(id) {
  if (id === me) return;
  // 還沒選是誰就先記的東西，帶到選好的那個人
  const orphan = me ? null : Object.fromEntries(PERSONAL.map(k => [k, getDoc(k)]));
  me = id; LS.set('me', me);
  PERSONAL.forEach(k => {
    const v = loadDoc(k), out = orphan ? clone(mergeDoc(k, seedOf(k), orphan[k], v)) : v;
    setDoc(k, out);
    if (!same(out, v)) LS.set(k, out);
    if (orphan) localStorage.removeItem(docLS(TRIP_ID, k, null));
  });
  ui.exp = expBlank(); tombs = { expenses: {}, shop: {} }; LS.set('tombs', tombs);
  scheduleSync(100);
}

// ---------- 備份全部資料 ----------
const BACKUP_KEYS = ['config', 'journeys', 'stays', 'plan', 'rate', 'rateCur', 'rateMode', 'rateAt', 'checks', 'expenses', 'shop', 'places', 'transport', 'tombs', 'extras', 'glists'];
// 手機用分享選單（可存到「檔案」或傳 LINE），電腦直接下載
async function shareFile(data, fname, title, type = 'application/json') {
  try {
    const file = new File([data], fname, { type });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = fname; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function backupAll() {
  const data = {};
  BACKUP_KEYS.forEach(k => { const v = LS.get(k, undefined); if (v !== undefined) data[k] = v; });
  shareFile(JSON.stringify({ type: 'trip-backup', v: 1, trip: TRIP_ID, exported: new Date().toISOString(), data }), `${SHORT}備份_${todayStr()}.json`, `${SHORT} App 備份`);
}
function restoreAll(obj) {
  const d = Object.fromEntries(Object.entries(obj.data || {}).filter(([k, v]) => BACKUP_KEYS.includes(k) && v != null)), other = obj.trip !== TRIP_ID;
  // 別趟旅程（或舊版）的備份：設定、住宿、去回程、匯率不帶進來
  if (other) ['config', 'journeys', 'stays', 'tombs', 'rate', 'rateCur', 'rateMode', 'rateAt'].forEach(k => delete d[k]);
  openModal('還原備份', `
    ${other ? '<div class="wxwarn">⚠ 這不是這趟旅程的備份，幣別和日期可能不同。旅程設定、住宿、去回程不會帶進來。</div>' : ''}
    <p><b>合併</b>：把備份裡的購物清單、花費、地點、勾選加進來，目前的資料保留（同一筆以較新的為準）。</p>
    <p><b>全部取代</b>：這趟的資料換成備份內容。行程和地點是全團共用的，<b>同行者的也會一起變</b>；花費、購物清單只換你自己的。</p>
    <div class="btns" style="flex-direction:column">
      <button class="btn" id="rs-merge">合併</button>
      <button class="btn ghost" id="rs-all">全部取代</button>
      <button class="btn ghost" data-close>取消</button>
    </div>`);
  $('#rs-merge').onclick = () => {
    const byId = (cur, inc) => { const m = new Map(cur.map(x => [x.id, x])); (inc || []).forEach(x => { const l = m.get(x.id); if (!l || (x.updated || 0) >= (l.updated || 0)) m.set(x.id, x); }); return [...m.values()]; };
    if (d.tombs) { tombs.expenses = { ...d.tombs.expenses, ...tombs.expenses }; tombs.shop = { ...d.tombs.shop, ...tombs.shop }; }
    expenses = byId(expenses, d.expenses).filter(x => !tombs.expenses[x.id]);
    shop = byId(shop, d.shop).filter(x => !tombs.shop[x.id]);
    const ck = new Map(checks.map(c => [c.text, c])); (d.checks || []).forEach(c => { const l = ck.get(c.text); if (!l) ck.set(c.text, c); else if (c.done) l.done = true; });
    checks = [...ck.values()];
    myPlaces = { ...(d.places || {}), ...myPlaces };
    LS.set('expenses', expenses); LS.set('shop', shop); LS.set('tombs', tombs); LS.set('checks', checks); savePlaces();
    closeModal(); toast('已合併'); scheduleSync(); render();
  };
  $('#rs-all').onclick = () => {
    if (!confirm('確定用備份取代？同行者看到的行程也會一起變。')) return;
    Object.entries(d).forEach(([k, v]) => { LS.set(k, v); });
    location.reload();
  };
}

// ---------- 口袋名單（唯讀頁）----------
function pocketRow(x, name, note, status) {
  const href = x.place && P(x.place) ? placeHref(P(x.place)) : (name ? mapUrl(withCity(name)) : '');
  return `<div class="lrow"><div class="body"><div><b>${esc(name)}</b>${status ? `<span class="tag">${status}</span>` : ''}</div>
    ${note ? `<div class="meta">${esc(note)}</div>` : ''}${x.place ? placeMeta({ place: x.place }) : ''}</div>
    ${href ? `<a class="btn ghost sm" href="${href}" target="_blank" rel="noopener">地圖</a>` : ''}</div>`;
}
function pocketPage() {
  const tab = ui.pocketTab || 'all';
  const tabs = [['all', '全部地點'], ['pool', '待排'], ['eat', '可吃'], ['souvenir', '伴手禮'], ['maybe', '可能要去']]
    .map(([v, t]) => `<button class="chip ${tab === v ? 'on' : ''}" data-act="pockettab" data-v="${v}">${t}</button>`).join('');
  let body;
  if (tab === 'all') {
    const rows = placeRows().map(r => {
      const pd = plannedDay(r.k), st = r.p.stop;
      return `<div class="lrow"><div class="body"><div><b>${esc(r.p.name)}</b>${pd ? `<span class="tag">${pd === '待排' ? '待排' : '已排 ' + pd}</span>` : ''}</div>
        <div class="meta">${placeTagLine(r)}</div>${placeMeta({ place: r.k })}
        ${st && st.name ? `<div class="meta">🚏 ${esc(st.name)}${stopHow(st)}</div>` : ''}</div>
        <a class="btn ghost sm" href="${placeHref(r.p)}" target="_blank" rel="noopener">地圖</a></div>`;
    });
    body = `<div class="toolbar" style="justify-content:flex-start">${sortChips()}</div><div class="card">${rows.join('') || '<div class="empty">沒有地點</div>'}</div>`;
  } else if (tab === 'pool') {
    body = `<div class="card">${plan.pool.map(it => pocketRow(it, itemName(it), it.note, '')).join('') || '<div class="empty">沒有項目</div>'}</div>`;
  } else {
    body = `<div class="card">${exItems(tab).map(x => { const st = exStatus(x); return pocketRow(x, exName(x), x.note || '', st ? (st === '待排' ? '待排' : '已排 ' + st) : ''); }).join('') || '<div class="empty">沒有項目</div>'}</div>`;
  }
  return `${VIEWMODE ? `<div class="viewbar">👀 ${esc(viewBy || '朋友')}的口袋名單（唯讀）</div>` : ''}
  <div class="tabs">${tabs}</div>${body}`;
}

// ---------- 更多 ----------
const LISTS = { souvenir: '🎁 伴手禮', eat: '🍽️ 可吃', maybe: '🤔 可能要去' };
const exName = x => x.name || (P(x.place) || {}).name || '（未命名）';
const exNote = x => x.note || (P(x.place) || {}).note || '';
function exStatus(x) {
  if (x.place) return plannedDay(x.place);
  for (let i = 0; i < plan.days.length; i++) if (plan.days[i].items.some(it => !it.place && it.name === x.name)) return `DAY ${i + 1}`;
  return plan.pool.some(it => !it.place && it.name === x.name) ? '待排' : '';
}
// 可吃、伴手禮：依地點類別自動出現；可能要去：手動
const AUTO_CATS = { eat: ['food', 'cafe'], souvenir: ['souvenir'] };
function exItems(key) {
  const hidden = new Set(((extras.hidden || {})[key]) || []);
  const manual = extras[key] || [];
  const out = [], byPlace = {};
  (AUTO_CATS[key] || []).length && Object.entries(allPlaces()).forEach(([pid, p]) => {
    if (!AUTO_CATS[key].includes(p.cat) || hidden.has(pid)) return;
    const x = { id: 'p:' + pid, place: pid, auto: true };
    byPlace[pid] = x; out.push(x);
  });
  manual.forEach(m => {
    if (m.place && byPlace[m.place]) { if (m.note) byPlace[m.place].note = m.note; return; }
    if (m.place && hidden.has(m.place)) return;
    out.push(m);
  });
  return out;
}
function listPage(key) {
  if (!LISTS[key]) key = 'souvenir';
  const list = exItems(key);
  const nHidden = (((extras.hidden || {})[key]) || []).length;
  return `
  <a class="back" href="#more">‹ 更多</a>
  <div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin-top:0">${LISTS[key]}</h2>${list.length ? delBtn('ex:' + key) : ''}</div>
  <div class="card">${list.map(x => {
    const st = exStatus(x);
    if (delOn('ex:' + key)) return `<div class="lrow selrow" data-sel="${x.id}">${selMark(x.id)}<div class="body"><div><b>${esc(exName(x))}</b></div>${exNote(x) ? `<div class="meta">${esc(exNote(x))}</div>` : ''}</div></div>`;
    return `<div class="lrow"><div class="body" data-act="exedit" data-k="${key}" data-id="${x.id}" style="cursor:pointer"><div><b>${esc(exName(x))}</b>${st ? `<span class="tag">${st === '待排' ? '已在待排' : '已排 ' + st}</span>` : ''}</div>${exNote(x) ? `<div class="meta">${esc(exNote(x))}</div>` : ''}</div>
      ${mapBtn(P(x.place))}${st ? '' : `<button class="btn ghost sm" data-act="topool" data-k="${key}" data-id="${x.id}">加入待排</button>`}</div>`;
  }).join('') || '<div class="empty">還沒有項目</div>'}</div>
  ${delOn('ex:' + key) ? delBar('ex:' + key) : `<button class="btn block" data-act="exadd" data-k="${key}">＋ 新增</button>
  <div class="sub" style="text-align:center;margin-top:8px">${AUTO_CATS[key] ? `類別是「${AUTO_CATS[key].map(c => PCATS[c]).join('」「')}」的地點會自動出現・` : ''}點名稱可以編輯</div>
  ${nHidden ? `<div class="sublink"><a href="#" data-act="exunhide" data-k="${key}">已隱藏 ${nHidden} 個地點，全部顯示</a></div>` : ''}`}`;
}
function exForm(key, x) {
  const isNew = !x;
  x = x || { id: uid() };
  const placeOpts = Object.entries(allPlaces()).filter(([, p]) => p.cat !== 'transport').map(([k, p]) => `<option value="${k}" ${x.place === k ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  openModal(isNew ? '新增到' + LISTS[key].slice(2) : '編輯', `
    <label>名稱（選了地點可留空）</label><input id="x-name" value="${esc(x.name || '')}" placeholder="例：章魚燒">
    <label>地點（可不選）</label><select id="x-place"><option value="">（無）</option>${placeOpts}</select>
    <label>備註</label><input id="x-note" value="${esc(x.note || '')}" placeholder="例：朋友推薦">
    <div class="btns">
      ${isNew ? '<button class="btn ghost" data-close>取消</button>' : '<button class="btn ghost" data-close>返回</button>'}
      <button class="btn" id="x-save">儲存</button>
    </div>`);
  if (isNew) setTimeout(() => $('#x-name')?.focus(), 50);
  $('#x-save').onclick = () => {
    const out = { id: x.id, name: $('#x-name').value.trim(), place: $('#x-place').value, note: $('#x-note').value.trim() };
    if (!out.name && !out.place) { toast('請填名稱或選地點'); return; }
    ['name', 'place', 'note'].forEach(k => { if (!out[k]) delete out[k]; });
    const l = extras[key] = extras[key] || [];
    const i = l.findIndex(y => y.id === out.id);
    if (i >= 0) l[i] = out; else l.push(out);
    saveExtras(); closeModal(); render(true);
  };
  const d = $('#x-del'); if (d) d.onclick = () => { if (confirm(`刪除「${exName(x)}」？`)) { extras[key] = extras[key].filter(y => y.id !== x.id); saveExtras(); closeModal(); render(true); } };
}
// 地區依座標判斷；CONFIG.areas 沒填就不分地區（全部視為同一區）
function areaOf(p) {
  if (!AREAS.length) return [0, ''];
  const ll = placeLL(p);
  if (!ll) return [999, '無座標'];
  let best = [AREAS.length, '其他', 1e9];
  AREAS.forEach(([n, la, lo, radius], i) => {
    const d = km(ll, [la, lo]);
    if (d < best[2] && d < (radius || 1.2)) best = [i, n, d];
  });
  return [best[0], best[1]];
}
const CAT_ORDER = ['food', 'cafe', 'sight', 'shop', 'souvenir', 'hotel', 'other'];
ui.placeSort = LS.get('placeSort', 'cat');
if (ui.placeSort === 'area' && !AREAS.length) ui.placeSort = 'cat';
function placeRows() {
  const sort = ui.placeSort;
  const inList = k => new Set(exItems(k).map(x => x.place).filter(Boolean));
  const eat = inList('eat'), sou = inList('souvenir'), may = inList('maybe');
  const rows = Object.entries(allPlaces()).filter(([, p]) => p.cat !== 'transport').map(([k, p]) => {
    const tags = [];
    if (eat.has(k)) tags.push('🍽️ 可吃'); if (sou.has(k)) tags.push('🎁 伴手禮'); if (may.has(k)) tags.push('🤔 可能要去');
    return { k, p, area: areaOf(p), tags };
  });
  const ci = c => { const i = CAT_ORDER.indexOf(c); return i < 0 ? 99 : i; };
  const byName = (x, y) => x.p.name.localeCompare(y.p.name, 'zh-Hant');
  rows.sort(sort === 'area' ? (x, y) => (x.area[0] - y.area[0]) || (ci(x.p.cat) - ci(y.p.cat)) || byName(x, y)
    : sort === 'name' ? byName
    : (x, y) => (ci(x.p.cat) - ci(y.p.cat)) || (x.area[0] - y.area[0]) || byName(x, y));
  return rows;
}
const sortChips = () => [['cat', '依類別'], ['area', '依地區'], ['name', '依名稱']].filter(([v]) => v !== 'area' || AREAS.length).map(([v, t]) => `<button class="chip ${ui.placeSort === v ? 'on' : ''}" data-act="placesort" data-v="${v}">${t}</button>`).join('');
// opt.noCat／opt.noArea：已經在分組標題寫了就不重複；opt.child：縮排在地點底下的店家
const placeTagLine = ({ p, area, tags }, opt = {}) => [opt.noCat ? '' : PCATS[p.cat] || '',
  isStore(p) ? (opt.child ? '🏬' : '🏬 ' + (parentOf(p) ? '在' + esc(parentOf(p).name) : '店家')) : '',
  opt.noArea || opt.child ? '' : !placeLL(p) ? '<span class="warn">📍無座標</span>' : area[1] ? '📍' + esc(area[1]) : '', ...tags].filter(Boolean).join('　');
const PICON = { food: '🍽️', cafe: '☕', sight: '🏞️', shop: '🛍️', souvenir: '🎁', hotel: '🏨', other: '📌' };
const hasMap = p => !!(p && (p.link || placeLL(p)));
const mapBtn = p => hasMap(p) ? `<a class="btn ghost sm" href="${placeHref(p)}" target="_blank" rel="noopener">地圖</a>` : '';
function placesPage() {
  const rows = placeRows(), sort = ui.placeSort, del = delOn('pl');
  const row = (r, opt) => {
    const { k, p } = r;
    if (del) return `<div class="lrow selrow ${opt.child ? 'child' : ''}" data-sel="${k}">${selMark(k)}<div class="body"><div>${opt.child ? '🏬 ' : ''}${esc(p.name)}</div><div class="meta">${PCATS[p.cat] || ''}</div></div></div>`;
    const pd = plannedDay(k);
    const meta = placeTagLine(r, opt);
    return `
    <div class="lrow ${opt.child ? 'child' : ''}"><div class="body" data-act="placeedit" data-id="${k}" style="cursor:pointer">
      <div>${esc(p.name)}${pd ? `<span class="tag">${pd === '待排' ? '待排' : '已排 ' + pd}</span>` : ''}</div>
      ${meta ? `<div class="meta">${meta}</div>` : ''}</div>
      ${mapBtn(p)}<button class="btn ghost sm" data-act="placeedit" data-id="${k}">編輯</button></div>`;
  };
  let body;
  if (sort === 'name') body = `<div class="card">${rows.map(r => row(r, {})).join('')}</div>`;
  else {
    // 店家縮排在所屬地點底下；地點依類別或地區分組
    const kids = {}, tops = [];
    rows.forEach(r => { if (parentOf(r.p)) (kids[r.p.in] = kids[r.p.in] || []).push(r); else tops.push(r); });
    const groups = new Map();
    tops.forEach(r => {
      const key = sort === 'area' ? r.area[0] : r.p.cat;
      if (!groups.has(key)) groups.set(key, { label: sort === 'area' ? '📍 ' + r.area[1] : (PICON[r.p.cat] || '📌') + ' ' + (PCATS[r.p.cat] || '其他'), list: [] });
      groups.get(key).list.push(r);
    });
    const opt = sort === 'area' ? { noArea: true } : { noCat: true };
    body = [...groups.values()].map(g => {
      const n = g.list.reduce((t, r) => t + 1 + (kids[r.k] || []).length, 0);
      return `<h2 class="plh">${esc(g.label)}<span class="sub">　${n}</span></h2>
      <div class="card">${g.list.map(r => row(r, opt) + (kids[r.k] || []).map(c => row(c, { child: true })).join('')).join('')}</div>`;
    }).join('');
  }
  return `
  <a class="back" href="#more">‹ 更多</a>
  <h2 style="margin-top:0">📍 地點管理</h2>
  ${glists.length ? `<div class="toolbar" style="justify-content:flex-start">${glistChips()}</div>` : ''}
  <button class="btn block" data-act="placeadd" style="margin-bottom:12px">＋ 新增地點</button>
  <div class="toolbar" style="justify-content:flex-start">${sortChips()}<span style="flex:1"></span>${rows.length ? delBtn('pl') : ''}</div>
  ${rows.length ? body : '<div class="card"><div class="empty">還沒有地點</div></div>'}
  ${del ? delBar('pl') : `<div class="sub" style="text-align:center;margin-top:8px">點名稱可以編輯${AREAS.length ? '・地區依座標自動判斷' : ''}・店家放在所屬地點底下</div>`}`;
}
function cloudLine() {
  return `<div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span class="sub ${syncErr ? 'warn' : ''}">☁ ${syncText()}</span><button class="btn ghost sm" data-act="syncnow">立即同步</button></div>`;
}
function glistForm() {
  const rows = (glists.length ? glists : [{ id: uid(), name: '', url: '' }]).map(g => `
    <div class="glrow" data-gid="${g.id}">
      <input class="gl-name" value="${esc(g.name)}" placeholder="清單名稱，例：想吃的店">
      <input class="gl-url" value="${esc(g.url)}" placeholder="https://maps.app.goo.gl/…">
    </div>`).join('');
  openModal('Google 收藏清單', `
    <div class="sub">在 Google 地圖打開收藏清單 → 分享 → 複製連結，貼到這裡。按鈕會出現在行程頁和新增地點的地方。清空名稱和連結就會刪除那一筆。</div>
    <div id="gl-rows">${rows}</div>
    <button class="btn ghost block" id="gl-add">＋ 再加一個清單</button>
    <div class="btns"><button class="btn ghost" data-close>返回</button><button class="btn" id="gl-save">儲存</button></div>`);
  $('#gl-add').onclick = () => $('#gl-rows').insertAdjacentHTML('beforeend', `<div class="glrow" data-gid="${uid()}"><input class="gl-name" placeholder="清單名稱"><input class="gl-url" placeholder="https://maps.app.goo.gl/…"></div>`);
  $('#gl-save').onclick = () => {
    const out = [];
    for (const r of document.querySelectorAll('.glrow')) {
      const name = r.querySelector('.gl-name').value.trim();
      let url = r.querySelector('.gl-url').value.trim();
      const m = url.match(/https?:\/\/\S+/); if (m) url = m[0];
      if (!name && !url) continue;
      if (!/^https?:\/\//.test(url)) { toast('連結要用 https:// 開頭'); return; }
      out.push({ id: r.dataset.gid, name: name || 'Google 收藏', url });
    }
    glists = out; LS.set('glists', glists); closeModal(); toast('已儲存'); render(true);
  };
}
function morePage() {
  return `
  <h2 style="margin-top:0">更多</h2>
  <div class="grid4">
    <a href="#list/souvenir"><span>🎁</span>伴手禮</a>
    <a href="#list/eat"><span>🍽️</span>可吃</a>
    <a href="#list/maybe"><span>🤔</span>可能要去</a>
    <a href="#places"><span>📍</span>地點管理</a>
  </div>
  <div class="card"><button class="btn block" style="margin-top:0" data-act="invite">🔗 邀請同行者（傳旅程連結）</button>
    <div class="row2"><a class="btn ghost block" href="#settings">⚙ 旅程設定</a><a class="btn ghost block" href="?trips">🧳 我的旅程</a></div></div>
  ${SOLO ? '' : `<div class="card">
    <label style="margin-top:0">這支手機是誰的</label>
    <div class="catchips">${MEMBERS.map(m => `<button class="chip ${me === m.id ? 'on' : ''}" data-act="setme" data-w="${esc(m.id)}">${esc(memberName(m.id))}</button>`).join('')}</div>
  </div>`}
  <div class="card">
    <div class="row3">
      <button class="btn ghost sm" data-act="backup">備份全部資料</button>
      <button class="btn ghost sm" data-act="export">分享</button>
      <button class="btn ghost sm" data-act="import">還原／匯入</button>
    </div>
    <input type="file" id="imp-file" accept=".json,application/json" class="hidden">
  </div>
  <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span class="sub">📌 Google 收藏清單 ${glists.length} 個</span><button class="btn ghost sm" data-act="glistform">管理</button></div>
  ${cloudLine()}
  <div class="card"><button class="btn danger block" style="margin-top:0" data-act="wipe">從這支手機移除這趟旅程</button></div>
  <div class="sub" style="text-align:center;margin-top:16px">${esc(CONFIG.appName)}・請一律從桌面圖示打開</div>`;
}

// ---------- 匯出／匯入 ----------
function exportPlan() {
  const data = JSON.stringify({ type: 'trip-plan', v: 2, trip: TRIP_ID, exported: new Date().toISOString(), plan, places: myPlaces, transport }, null, 1);
  shareFile(data, `${SHORT}行程_${todayStr()}.json`, `${SHORT}行程`);
}
function shareMenu() {
  openModal('分享', `
    <button class="btn block" id="sh-view">👀 分享唯讀連結</button>
    <div class="sub" style="margin:4px 2px 12px">給家人朋友看。對方點開就能看行程、口袋名單和購物清單，不能修改，也看不到花費。${shareInfo.id ? '<br>你改行程後，同一個連結會自動更新成最新內容。' : ''}</div>
    ${shareInfo.id ? `<div class="pinfo" style="margin:-4px 0 12px"><div class="meta" style="word-break:break-all">${esc(shortUrl(shareInfo.id))}</div><button class="btn ghost sm" id="sh-regen" type="button">重新產生</button></div>` : ''}
    <button class="btn ghost block" id="sh-plain">📄 行程檔（只有行程）</button>
    <div class="sub" style="margin:4px 2px 12px">對方匯入到自己的旅程，可以改，但不會影響你。要一起編輯請用「更多 → 邀請同行者」。</div>
    <div class="btns"><button class="btn ghost" data-close>返回</button></div>`);
  $('#sh-view').onclick = () => { closeModal(); shareViewLink(); };
  const rg = $('#sh-regen'); if (rg) rg.onclick = () => { if (confirm('產生新連結後，舊連結會失效。確定？')) { closeModal(); shareViewLink(true); } };
  $('#sh-plain').onclick = () => { closeModal(); exportPlan(); };
}
let shareInfo = LS.get('share', { id: '' });
function viewData() {
  const strip = it => { const o = { ...it }; delete o.id; return o; };
  return { config: CONFIG, journeys, stays, by: me ? memberName(me) : '', rate, full: true, shop: shop.map(s => ({ ...s })),
    plan: { days: plan.days.map(d => ({ date: d.date, title: d.title, items: d.items.map(strip) })), pool: plan.pool.map(strip) },
    places: myPlaces, extras, transport: transport.map(strip) };
}
const shortUrl = id => location.origin + location.pathname + '?v=' + id;
async function publishShare(newId) {
  const old = shareInfo.id, id = await rpc('trip_share', { p_code: tripCode(), p_id: newId ? '' : old, p_value: viewData() });
  if (newId && old && old !== id) await rpc('trip_unshare', { p_code: tripCode(), p_id: old });
  shareInfo = { id, last: Date.now() }; LS.set('share', shareInfo);
  return id;
}
let shareTimer = null;
function scheduleShare() {
  if (VIEWMODE || !shareInfo.id) return;
  clearTimeout(shareTimer);
  shareTimer = setTimeout(() => { if (navigator.onLine) publishShare().catch(() => {}); }, 4000);
}
async function sendLink(url) {
  try { if (navigator.share) { await navigator.share({ title: `${SHORT}行程`, text: `${me ? memberName(me) + '的' : ''}${SHORT}行程（唯讀）`, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('連結已複製，可以貼到 LINE'); } catch (e) { prompt('複製這個連結', url); }
}
async function shareViewLink(regen) {
  if (navigator.onLine) {
    toast('產生連結中…');
    try { const id = await publishShare(regen); await sendLink(shortUrl(id)); return; }
    catch (err) { toast('短連結失敗，改用長連結：' + (err.message || err)); }
  }
  try { await sendLink(location.origin + location.pathname + '?view=' + await packView(viewData())); } catch (e) { toast('產生連結失敗'); }
}
function startView() {
  document.querySelector('.tabbar').innerHTML = '<a href="#home" data-tab="home"><span>⌂</span>首頁</a><a href="#plan" data-tab="plan"><span>☰</span>行程</a><a href="#pocket" data-tab="pocket"><span>♡</span>口袋名單</a><a href="#shop" data-tab="shop"><span>☑</span>購物</a><a href="#stay" data-tab="stay"><span>🏨</span>住宿交通</a>';
  const d = VIEWDATA, withId = l => (l || []).map(x => ({ id: uid(), ...x }));
  plan = { days: d.plan.days.map(x => ({ ...x, items: withId(x.items) })), pool: withId(d.plan.pool) };
  extras = d.extras || {}; shop = d.shop || []; if (+d.rate > 0) rate = +d.rate; myPlaces = d.places || {}; transport = withId(d.transport);
  journeys = d.journeys || []; stays = d.stays || []; viewBy = d.by || '';
  document.title = `${viewBy ? viewBy + '的' : ''}${SHORT}行程`;
  render();
}
function importPlan(file) {
  const fr = new FileReader();
  fr.onload = () => {
    let obj;
    try { obj = JSON.parse(fr.result); } catch (e) { toast('檔案格式不對'); return; }
    if (obj && ['trip-backup', 'kz-backup'].includes(obj.type)) { restoreAll(obj); return; }
    if (!obj || !['trip-plan', 'kz-plan'].includes(obj.type) || !obj.plan || !Array.isArray(obj.plan.days)) { toast('這不是行程檔'); return; }
    openModal('匯入行程', `
      ${obj.trip !== TRIP_ID ? '<div class="wxwarn">⚠ 這不是這趟旅程的行程檔，日期會改成這趟的日期。</div>' : ''}
      <p>這會<b>取代</b>全團共用的行程和交通資訊（同行者的也會一起變），並加入對方新增的地點（花費、清單、購物不受影響）。</p>
      <div class="btns" style="flex-direction:column">
        <button class="btn ghost" id="im-backup">先下載目前行程備份</button>
        <button class="btn" id="im-go">匯入並取代</button>
        <button class="btn ghost" data-close>取消</button>
      </div>`);
    $('#im-backup').onclick = () => exportPlan();
    $('#im-go').onclick = () => { plan = fitDays(obj.plan); savePlan(); if (obj.places) { myPlaces = { ...myPlaces, ...obj.places }; savePlaces(); } if (obj.transport) { transport = obj.transport; LS.set('transport', transport); } if (obj.glists && obj.glists.length) { const have = new Set(glists.map(g => g.url)); glists = glists.concat(obj.glists.filter(g => !have.has(g.url))); LS.set('glists', glists); } closeModal(); toast('已匯入'); location.hash = '#plan/0'; render(); };
  };
  fr.readAsText(file);
}

// ---------- 事件 ----------
document.addEventListener('click', e => {
  if (ui.delMode) {
    const r = e.target.closest('[data-sel]');
    if (r) { e.preventDefault(); const id = r.dataset.sel; ui.sel.has(id) ? ui.sel.delete(id) : ui.sel.add(id); render(true); return; }
  }
  const dayBtn = e.target.closest('[data-day]');
  if (dayBtn) { ui.delMode = null; ui.sel.clear(); ui.day = dayBtn.dataset.day === 'pool' ? 'pool' : +dayBtn.dataset.day; history.replaceState(null, '', '#plan/' + ui.day); render(); return; }
  const el = e.target.closest('[data-act]');
  if (!el || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && el.type !== 'checkbox')) return;
  const act = el.dataset.act, w = el.dataset.w, i = +el.dataset.i;
  switch (act) {
    case 'mine':
      if (!me) { toast('先到「更多」選這支手機是誰的'); return; }
      ui.mine = !ui.mine; render(); break;
    case 'editmode': ui.edit = !ui.edit; render(); break;
    case 'up': case 'down': {
      const l = listOf(w), j = act === 'up' ? i - 1 : i + 1;
      if (j < 0 || j >= l.length) return;
      [l[i], l[j]] = [l[j], l[i]]; savePlan(); render(); break;
    }
    case 'del':
      if (confirm(`刪除「${itemName(listOf(w)[i])}」？`)) { listOf(w).splice(i, 1); savePlan(); render(); }
      break;
    case 'edit':
      itemForm(listOf(w)[i], (out, pos) => {
        const list = listOf(w);
        if (w === 'pool' || pos === 'keep') list[i] = out;
        else { list.splice(i, 1); placeItem(list, out, pos); }
        savePlan(); render();
      }, '編輯行程', w === 'pool' ? null : { list: listOf(w), idx: i });
      break;
    case 'add': {
      const where = ui.day;
      itemForm({ id: uid(), who: 'all' }, (out, pos) => { placeItem(listOf(where), out, where === 'pool' ? 'end' : pos); savePlan(); render(); },
        ui.day === 'pool' ? '新增待排' : `新增到 DAY ${ui.day + 1}`, where === 'pool' ? null : { list: listOf(where), idx: -1 });
      break;
    }
    case 'title': {
      const d = plan.days[ui.day]; const t = prompt('這天的標題', d.title || '');
      if (t != null) { d.title = t.trim(); savePlan(); render(); }
      break;
    }
    case 'ck': checks[i].done = el.checked; LS.set('checks', checks); render(); break;
    case 'ckdel': if (confirm(`刪除「${checks[i].text}」？`)) { checks.splice(i, 1); LS.set('checks', checks); render(); } break;
    case 'ckadd': {
      const v = $('#ck-new').value.trim(); if (!v) return;
      checks.push({ id: uid(), text: v, done: false }); LS.set('checks', checks); render(); break;
    }
    case 'wxrefresh': e.preventDefault(); loadWx(true); break;
    case 'syncnow': e.preventDefault(); syncNow(true); break;
    case 'backup': backupAll(); break;
    case 'invite': shareInvite({ ...tripOf(TRIP_ID), name: CONFIG.appName }); break;
    case 'stayadd': stayForm(); break;
    case 'stayedit': if (e.target.closest('a')) return; stayForm(stays.find(x => x.id === el.dataset.id)); break;
    case 'jadd': journeyForm(); break;
    case 'jedit': journeyForm(journeys.find(x => x.id === el.dataset.id)); break;
    case 'placeadd': placeForm(); break;
    case 'placeedit': e.preventDefault(); placeForm(el.dataset.id); break;
    case 'tradd': trForm(); break;
    case 'tredit': if (e.target.closest('a')) return; trForm(transport.find(x => x.id === el.dataset.id)); break;
    case 'shopadd': shopForm(); break;
    case 'shopedit': shopForm(shop.find(x => x.id === el.dataset.id)); break;
    case 'shopby': ui.shopBy = el.dataset.by; render(true); break;
    case 'shopck': {
      const s = shop.find(x => x.id === el.dataset.id);
      s.done = el.checked; s.updated = Date.now(); saveShop();
      if (s.done && !s.actual) askActual(s); else render(true);
      break;
    }
    case 'expedit': {
      const e = expenses.find(x => x.id === el.dataset.id); if (!e) break;
      ui.exp = { id: e.id, date: e.date, cat: e.cat, title: e.title || '', pay: expPay(e), cur: expCur(e), amount: expAmt(e) };
      render(true);
      const fc = $('#expform'); if (fc) fc.scrollIntoView({ behavior: 'smooth', block: 'start' });
      break;
    }
    case 'efset': ui.exp[el.dataset.k] = el.dataset.v; render(true); break;
    case 'efsave': expSave(); break;
    case 'efcancel': ui.exp = expBlank(); render(true); break;
    case 'ratefetch': fetchRate(true); break;
    case 'rateauto': rateMode = 'auto'; LS.set('rateMode', rateMode); refreshRateUI(); fetchRate(true); break;
    case 'topool': {
      const x = exItems(el.dataset.k).find(y => y.id === el.dataset.id); if (!x) break;
      const it = { id: uid(), who: 'all' };
      if (x.place) it.place = x.place; else it.name = x.name;
      if (x.note) it.note = x.note;
      plan.pool.push(it); savePlan(); toast('已加入待排'); render(true); break;
    }
    case 'exadd': exForm(el.dataset.k); break;
    case 'exedit': {
      const id = el.dataset.id;
      if (id.startsWith('p:')) placeForm(id.slice(2));
      else exForm(el.dataset.k, (extras[el.dataset.k] || []).find(y => y.id === id));
      break;
    }
    case 'exunhide': { e.preventDefault(); extras.hidden = extras.hidden || {}; extras.hidden[el.dataset.k] = []; saveExtras(); render(true); break; }
    case 'placesort': ui.placeSort = el.dataset.v; LS.set('placeSort', el.dataset.v); render(true); break;
    case 'pockettab': ui.pocketTab = el.dataset.v; render(true); break;
    case 'glistform': glistForm(); break;
    case 'delmode': ui.delMode = delOn(el.dataset.k) ? null : el.dataset.k; ui.sel.clear(); render(true); break;
    case 'delcancel': ui.delMode = null; ui.sel.clear(); render(true); break;
    case 'delgo': {
      const n = ui.sel.size; if (!n) break;
      if (!confirm(ui.delMode === 'pl' ? deleteWarn(ui.sel) : /^ex:(eat|souvenir)$/.test(ui.delMode) ? `從清單移除 ${n} 項？地點本身不會刪除。` : `確定刪除 ${n} 項？`)) break;
      const k = ui.delMode, ids = ui.sel;
      if (k === 'shop') { ids.forEach(id => markDeleted('shop', id)); shop = shop.filter(x => !ids.has(x.id)); saveShop(); }
      else if (k === 'exp') { ids.forEach(id => markDeleted('expenses', id)); expenses = expenses.filter(x => !ids.has(x.id)); saveExp(); }
      else if (k === 'plan') { const l = ui.day === 'pool' ? plan.pool : plan.days[ui.day].items; const left = l.filter(x => !ids.has(x.id)); l.length = 0; left.forEach(x => l.push(x)); savePlan(); }
      else if (k === 'pl') { removePlaces(ids); }
      else if (k === 'tr') { transport = transport.filter(x => !ids.has(x.id)); LS.set('transport', transport); scheduleShare(); }
      else if (k.startsWith('ex:')) {
        const key = k.slice(3);
        extras.hidden = extras.hidden || {};
        const hid = new Set(extras.hidden[key] || []);
        ids.forEach(id => { if (id.startsWith('p:')) hid.add(id.slice(2)); });
        extras.hidden[key] = [...hid];
        extras[key] = (extras[key] || []).filter(x => !ids.has(x.id));
        saveExtras();
      }
      ui.delMode = null; ui.sel = new Set(); toast(`已刪除 ${n} 項`); render(true); break;
    }
    case 'setme': setMe(el.dataset.w); toast(`這支手機是 ${memberName(me)} 的`); render(true); break;
    case 'export': shareMenu(); break;
    case 'import': $('#imp-file').click(); break;
    case 'expexport': exportMenu(); break;
    case 'doprint': window.print(); break;
    case 'reportfile': shareFile(reportFile(), `${SHORT}花費總結_${todayStr()}.html`, `${SHORT}花費總結`, 'text/html'); break;
    case 'wipe':
      if (confirm(`從這支手機移除「${CONFIG.appName}」？${unsynced() ? '\n⚠ 還有資料沒同步，移除後會永久消失。' : '\n已同步的資料會留在雲端。'}\n之後要再打開，需要旅程連結（或登入）。`)) {
        clearTimeout(syncTimer); clearTimeout(shareTimer);
        forgetTrip(TRIP_ID); location.href = '?trips';
      }
      break;
  }
});
document.addEventListener('change', e => {
  if (e.target.id === 'ef-date') ui.exp.date = e.target.value;
  const el = e.target;
  if (el.dataset.act === 'move' && el.value !== '') {
    const from = listOf(el.dataset.w), i = +el.dataset.i, to = el.value;
    const it = from[i];
    if (to === 'pool') { from.splice(i, 1); plan.pool.push(it); savePlan(); toast('已移到待排'); render(); return; }
    const target = plan.days[+to].items;
    el.value = '';
    posPicker(it, target, `${el.dataset.w === 'pool' ? '排入' : '移到'} DAY ${+to + 1}`, pos => {
      from.splice(from.indexOf(it), 1);
      placeItem(target, it, pos);
      savePlan(); toast(`已${el.dataset.w === 'pool' ? '排入' : '移到'} DAY ${+to + 1}`); render();
    });
  }
  if (el.id === 'imp-file' && el.files[0]) { importPlan(el.files[0]); el.value = ''; }
});
document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'cv-rate') {
    const v = +e.target.value;
    if (v > 0) { rate = v; LS.set('rate', rate); LS.set('rateCur', LOCAL); }
    if (rateMode !== 'manual') { rateMode = 'manual'; LS.set('rateMode', rateMode); refreshRateUI(); }
  }
  if (id === 'ef-amt') { ui.exp.amount = e.target.value; const c = $('#ef-conv'); if (c) c.textContent = expConvText(); }
  if (id === 'ef-title') ui.exp.title = e.target.value;
  if (id === 'cv-rate' && $('#ef-conv')) $('#ef-conv').textContent = expConvText();
  if (id === 'cv-local' || id === 'cv-rate') { const v = +$('#cv-local').value; $('#cv-twd').value = v ? Math.round(v * rate) : ''; }
  if (id === 'cv-twd') { const v = +e.target.value; $('#cv-local').value = v ? roundL(v / rate) : ''; }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'ck-new') $('[data-act="ckadd"]').click(); });

// ---------- 第一次打開：問是誰 ----------
function askWho() {
  openModal('這支手機是誰的？', `
    <div class="sub">行程是大家共用的；花費、購物清單和出發前確認每個人各自一份。之後可在「更多」更換。</div>
    ${MEMBERS.map(m => `<button class="btn block" data-me="${esc(m.id)}">${esc(memberName(m.id))}</button>`).join('')}`);
  document.querySelectorAll('[data-me]').forEach(b => b.onclick = () => { setMe(b.dataset.me); closeModal(); render(); });
}

// ---------- 啟動 ----------
$('#tab-cur').textContent = CUR.symbol.length > 1 ? '$' : CUR.symbol;
if (VIEWMODE) startView(); else { render(); if (!me) askWho(); }
loadWx();
window.addEventListener('online', () => loadWx());
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadWx(); });
if (!VIEWMODE) { syncNow(); setInterval(() => { if (!document.hidden) syncNow(); }, 60e3); }
window.addEventListener('online', () => { if (!VIEWMODE) syncNow(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !VIEWMODE) syncNow(); });
