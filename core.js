// 共用工具、Supabase 連線、登入、這支手機記得的旅程
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const parseDate = s => new Date(s + 'T00:00:00');
const isoDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayStr = () => isoDate(new Date());
const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return isoDate(d); };
const dayDiff = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 864e5);
const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(parseDate(s));
const MAX_DAYS = 120;
const datesBetween = (a, b) => { const out = []; for (let d = a; d <= b && out.length < MAX_DAYS; d = addDays(d, 1)) out.push(d); return out.length ? out : [a]; };

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}
function openModal(title, html) { $('#modal-title').textContent = title; $('#modal-body').innerHTML = html; $('#modal').classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); $('#modal-body').innerHTML = ''; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.hasAttribute('data-close')) closeModal(); });
async function copyText(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch (e) { prompt('複製這段文字', text); }
}

// ---------- 目前的旅程（start.js 決定好之後才載入 app.js）----------
let CONFIG = null, TRIP_ID = '', LS_PREFIX = '';
const QS = new URLSearchParams(location.search);
const VIEWMODE = !!(QS.get('view') || QS.get('v'));
let VIEWDATA = null;

// ---------- 這支手機的資料 ----------
// 不屬於單一旅程的：trips:…；屬於某趟旅程的：trip:<旅程 id>:…
const GS = {
  get(k, d) { try { const v = localStorage.getItem('trips:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { v == null ? localStorage.removeItem('trips:' + k) : localStorage.setItem('trips:' + k, JSON.stringify(v)); } catch (e) { toast('儲存失敗：瀏覽器空間不足或被封鎖'); } }
};
const tripList = () => GS.get('list', []);
const tripOf = id => tripList().find(t => t.id === id) || null;
function rememberTrip(t) {
  const l = tripList(), i = l.findIndex(x => x.id === t.id);
  if (i >= 0) l[i] = { ...l[i], ...t }; else l.push(t);
  GS.set('list', l);
}
function forgetTrip(id) {
  GS.set('list', tripList().filter(t => t.id !== id));
  Object.keys(localStorage).filter(k => k.startsWith(`trip:${id}:`)).forEach(k => localStorage.removeItem(k));
  if (GS.get('current', '') === id) GS.set('current', null);
}
// 要同步的資料：和雲端版本 ver、上次同步時的內容 base 存在同一筆，才不會彼此對不起來
const SHARED = ['config', 'plan', 'places', 'transport', 'extras', 'glists', 'journeys', 'stays'];  // 全團共用
const PERSONAL = ['checks', 'expenses', 'shop'];                                                      // 每個人自己的
const docLS = (id, k, member) => `trip:${id}:` + (PERSONAL.includes(k) ? `${member || '_'}:` : '') + k;
function readDoc(id, k, member) { try { return JSON.parse(localStorage.getItem(docLS(id, k, member))); } catch (e) { return null; } }
function writeDoc(id, k, member, d) {
  const o = { ver: d.ver, value: d.value };
  if (!same(d.base, d.value)) o.base = d.base === undefined ? null : d.base;
  localStorage.setItem(docLS(id, k, member), JSON.stringify(o));
}
const docBase = d => 'base' in d ? d.base : d.value;

// ---------- Supabase ----------
const SB_URL = String(SUPABASE.url || '').trim().replace(/\/+$/, ''), SB_KEY = String(SUPABASE.key || '').trim();
// 貼錯成有完整權限的金鑰就不使用
const SB_BADKEY = /^sb_secret_/.test(SB_KEY) || (() => { try { return JSON.parse(atob(SB_KEY.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; } catch (e) { return false; } })();
const SB_READY = !!(SB_URL && SB_KEY && !SB_BADKEY);
const ERR = {
  BAD_CODE: '旅程連結已失效，請旅程主人重新傳給你', TOO_BIG: '資料太大，無法同步', TOO_MANY: '這趟旅程的資料筆數已達上限',
  NEED_LOGIN: '請先登入', NOT_YOURS: '這不是你建立的旅程', BAD_KEY: '資料格式不對', BAD_DATA: '資料格式不對', BAD_MEMBER: '資料格式不對'
};
const OFFLINE = () => navigator.onLine ? '連不到 Supabase。如果一週以上沒用，專案可能暫停了，請到 Supabase 後台恢復' : '沒有網路';

async function sbFetch(path, body, token) {
  if (!SB_READY) throw new Error('還沒設定 Supabase（config.js）');
  let r;
  try {
    r = await fetch(SB_URL + path, { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body || {}) });
  } catch (e) { const err = new Error(OFFLINE()); err.net = true; throw err; }
  let j = null;
  try { j = await r.json(); } catch (e) {}
  if (r.ok) return j;
  const code = (j && (j.message || j.msg || j.error_description || j.error)) || '';
  const err = new Error(ERR[code] || (r.status >= 500 ? OFFLINE() : `${code || '連線失敗'}（${r.status}）`));
  err.code = code; err.status = r.status; err.errorCode = j && (j.error_code || j.code);
  throw err;
}
const rpc = (fn, args) => sbFetch('/rest/v1/rpc/' + fn, args);

// ---------- 登入（只有旅程主人需要）----------
let refreshing = null;
const loggedIn = () => !!GS.get('auth', null);
const saveAuth = j => GS.set('auth', { token: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, email: (j.user || {}).email || '' });
async function login(email, password) {
  try { saveAuth(await sbFetch('/auth/v1/token?grant_type=password', { email, password })); }
  catch (e) { throw e.status === 400 ? new Error('Email 或密碼不對') : e; }
}
async function authToken() {
  const a = GS.get('auth', null);
  if (!a) throw new Error(ERR.NEED_LOGIN);
  if (a.exp - Date.now() > 60e3) return a.token;
  refreshing = refreshing || sbFetch('/auth/v1/token?grant_type=refresh_token', { refresh_token: a.refresh }).then(saveAuth).finally(() => { refreshing = null; });
  try { await refreshing; } catch (e) {
    if ([400, 401, 403].includes(e.status)) { GS.set('auth', null); throw new Error('登入已過期，請重新登入'); }
    throw e;
  }
  return GS.get('auth', {}).token;
}
const ownerRpc = async (fn, args) => sbFetch('/rest/v1/rpc/' + fn, args, await authToken());
async function logout() {
  try { const t = await authToken(); fetch(SB_URL + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: SB_KEY, Authorization: 'Bearer ' + t } }).catch(() => {}); } catch (e) {}
  GS.set('auth', null);
  // 沒在這支手機打開過的旅程不留下來
  GS.set('list', tripList().filter(t => readDoc(t.id, 'config')));
}
// 從雲端更新「我的旅程」。連結換過的，新代碼也會一起更新
async function refreshMyTrips() {
  const mine = await ownerRpc('my_trips');
  const ids = new Set(mine.map(t => t.id));
  mine.forEach(t => rememberTrip({ ...t, mine: true, gone: false }));
  GS.set('list', tripList().map(t => t.mine && !ids.has(t.id) ? { ...t, gone: true } : t).filter(t => !t.gone || readDoc(t.id, 'config')));
}

// ---------- 旅程連結 ----------
// 代碼放在 # 後面，不會送到伺服器或留在別的網站的紀錄
const inviteUrl = code => location.origin + location.pathname + '#join/' + code;
const codeFrom = s => (String(s || '').match(/(?:join\/|^\s*)([0-9a-f]{64})\b/) || [])[1] || '';
async function shareInvite(t) {
  const url = inviteUrl(t.code);
  try { if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: t.name, text: `「${t.name}」旅程，一起編輯`, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  copyText(url, '旅程連結已複製，可以貼到 LINE');
}
// 用代碼打開旅程：下載共用資料。這支手機已經有這趟就只更新代碼，之後由同步合併
async function openByCode(code) {
  const r = await rpc('trip_sync', { p_code: code, p_member: '', p_push: [], p_known: {} });
  if (!readDoc(r.id, 'config')) r.docs.forEach(d => writeDoc(r.id, d.key, '', { ver: d.ver, value: d.value, base: d.value }));
  const c = (readDoc(r.id, 'config') || {}).value;
  if (!c) throw new Error('這趟旅程沒有設定資料');
  rememberTrip({ id: r.id, code, name: c.appName, start: c.start, end: c.end, gone: false });
  return { id: r.id, docs: r.docs };
}

// ---------- 主題色 ----------
function applyTheme(theme) {
  const meta = (n, v) => { const m = document.querySelector(`meta[name="${n}"]`); if (m) m.content = v; };
  const t = theme || {}, root = document.documentElement.style;
  const rgb = h => { h = String(h).trim().replace('#', ''); if (h.length === 3) h = h.replace(/./g, '$&$&'); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) || 0); };
  const mix = (a, b, n) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * n).toString(16).padStart(2, '0')).join(''); };
  const main = t.main || '#5b7f95', bg = t.bg || '#f1f3f4', card = t.card || '#fdfefe', text = t.text || '#33404a';
  meta('theme-color', main);
  Object.entries({
    '--pri': main, '--bg': bg, '--card': card, '--text': text,
    '--pri-light': mix(main, '#ffffff', .22), '--pri-soft': mix(main, card, .82),
    '--sub': mix(text, bg, .4), '--line': mix(text, bg, .87), '--field': mix(bg, card, .5),
    '--text-rgb': rgb(text).join(','), '--pri-rgb': rgb(main).join(','), '--bg-rgb': rgb(bg).join(',')
  }).forEach(([k, v]) => root.setProperty(k, v));
}
