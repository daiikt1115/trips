// 旅程設定頁（#settings），以及住宿、去回程的編輯表單
'use strict';

const cfgWx = w => `<div class="setrow" data-wx data-id="${esc(w.id || uid())}" data-tz="${esc(w.tz || 'auto')}">
  <div class="mf"><input class="w-city" value="${esc(w.city || '')}" placeholder="城市，例：京都"><button type="button" class="btn ghost" data-find>查詢</button><button type="button" class="x" data-rm aria-label="移除">✕</button></div>
  <div class="w-res"></div>
  <div class="row2"><div><label>第幾天看這個城市</label><input class="w-days" value="${esc((w.days || []).join(', '))}" placeholder="例：1, 3"></div>
  <div><label>座標</label><input class="w-ll" value="${w.lat != null ? esc(w.lat + ', ' + w.lon) : ''}" placeholder="按查詢自動填"></div></div>
  <label>逐時預報連結（選填）</label><input class="w-link" value="${esc((w.link || {}).url || '')}" data-name="${esc((w.link || {}).name || '')}" placeholder="https://"></div>`;
const cfgArea = a => `<div class="setrow" data-area>
  <div class="mf"><input class="a-name" value="${esc(a[0] || '')}" placeholder="地區名稱，例：難波"><button type="button" class="x" data-rm aria-label="移除">✕</button></div>
  <div class="row2"><div><label>中心座標</label><input class="a-ll" value="${a[1] != null ? esc(a[1] + ', ' + a[2]) : ''}" placeholder="34.6687, 135.5013"></div>
  <div><label>半徑（公里）</label><input class="a-r" type="number" inputmode="decimal" step="0.1" min="0.1" value="${esc(a[3] || 1.2)}"></div></div></div>`;
const cfgMem = m => `<div class="mf setmem" data-mem="${esc(m.id || 'm' + uid())}"><input value="${esc(m.name || '')}" placeholder="名字" maxlength="20"><button type="button" class="x" data-rm aria-label="移除">✕</button></div>`;

function settingsPage() {
  const c = CONFIG, t = { ...themeObj(THEMES[0]), ...(c.theme || {}) }, m = c.map || {};
  const val = (id, v, ph = '', extra = '') => `<input id="${id}" value="${esc(v ?? '')}" placeholder="${esc(ph)}" ${extra}>`;
  return `<a class="back" href="#more">‹ 更多</a>
  <h2 style="margin-top:0">旅程設定</h2>
  <div class="sub" style="margin:0 4px 12px">同行者會看到一樣的設定。改完要按最下面的「儲存」。</div>
  <div class="card"><b>基本</b>
    <label>旅程名稱</label>${val('g-app', c.appName, '大阪 2027', 'maxlength="40"')}
    <div class="row2"><div><label>短名</label>${val('g-short', c.shortName, '大阪', 'maxlength="12"')}</div><div><label>首頁大標題</label>${val('g-title', c.title, '大阪・日本', 'maxlength="40"')}</div></div>
    <div class="row2"><div><label>出發日</label><input id="g-start" type="date" value="${esc(c.start)}"></div><div><label>回程日</label><input id="g-end" type="date" value="${esc(c.end)}"></div></div>
    <div id="g-moveb" class="hidden"><label>已經排好的行程</label><select id="g-move"><option value="day">跟著「第幾天」一起移動</option><option value="date">留在原本的日期</option></select>
      <div class="sub" style="margin-top:4px">一起移動時，去回程和住宿的日期也會跟著改；多出來的日子，行程會放到「待排」。</div></div>
  </div>
  <div class="card"><b>同行者</b>${SOLO ? '' : '<div class="sub">移除後，那個人就不能在 App 裡選；記過的花費仍會留在雲端。</div>'}
    <div id="g-mems">${MEMBERS.map(cfgMem).join('')}</div><button type="button" class="btn ghost sm" data-addmem>＋ 加人</button></div>
  <div class="card"><b>顏色</b>
    <div class="catchips" style="margin-top:8px">${THEMES.map((x, i) => `<button type="button" class="chip" data-theme="${i}"><i class="dot" style="background:${x[1]}"></i>${x[0]}</button>`).join('')}</div>
    <div class="colors">${[['main', '主色'], ['bg', '背景'], ['card', '卡片'], ['text', '文字']].map(([k, n]) => `<label>${n}<input type="color" id="g-c-${k}" value="${esc(t[k])}"></label>`).join('')}</div></div>
  <div class="card"><b>當地幣別</b>
    <label>幣別</label><select id="g-cur">${Object.entries(CURRENCIES).map(([k, v]) => `<option value="${k}" ${LOCAL === k ? 'selected' : ''}>${v[0]}（${k}）</option>`).join('')}${CURRENCIES[LOCAL] ? '' : `<option value="${esc(LOCAL)}" selected>${esc(CUR.name)}（${esc(LOCAL)}）</option>`}<option value="__">其他…</option></select>
    <div id="g-curx" class="${CURRENCIES[LOCAL] ? 'hidden' : ''}">
      <div class="row2"><div><label>代碼（3 個英文字母）</label>${val('g-code', LOCAL, 'IDR', 'maxlength="3"')}</div><div><label>名稱</label>${val('g-cname', CUR.name, '印尼盾')}</div></div>
      <div class="row2"><div><label>符號</label>${val('g-sym', CUR.symbol, 'Rp', 'maxlength="5"')}</div><div><label>小數位數</label>${val('g-dec', DEC, '0', 'type="number" min="0" max="3"')}</div></div>
      <label>抓不到匯率時用：1 元＝多少台幣</label>${val('g-rate', CUR.rate, '0.002', 'type="number" step="any" inputmode="decimal"')}</div>
    <div class="sub" style="margin-top:6px">選台幣就是國內旅行，會隱藏匯率和換算。</div></div>
  <div class="card"><b>天氣城市</b><div class="sub">可以加多個。只有一個城市時不用填第幾天。</div>
    <div id="g-wx">${WXC.map(cfgWx).join('')}</div><button type="button" class="btn ghost sm" data-addwx>＋ 加城市</button></div>
  <div class="card"><b>地圖搜尋</b>
    <div class="row2"><div><label>城市名（用當地文字較準）</label>${val('g-mcity', m.city, '大阪')}</div><div><label>主要車站</label>${val('g-hub', m.hub, '大阪站')}</div></div>
    <div class="row2"><div><label>國家代碼</label>${val('g-country', m.country, 'jp', 'maxlength="2" autocapitalize="off"')}</div><div><label>查詢語言</label>${val('g-lang', m.lang, 'ja', 'autocapitalize="off"')}</div></div>
    <label>查到的地點離旅程超過幾公里就不採用</label>${val('g-km', m.maxKm || 300, '300', 'type="number" inputmode="numeric" min="1"')}</div>
  <div class="card"><b>地區</b><div class="sub">選填。設定後，地點和購物清單會依地區分組。</div>
    <div id="g-areas">${AREAS.map(cfgArea).join('')}</div><button type="button" class="btn ghost sm" data-addarea>＋ 加地區</button></div>
  <div class="savebar"><button class="btn block" id="g-save">儲存</button></div>`;
}
function settingsReady() {
  const page = $('#app');
  const showMove = () => $('#g-moveb').classList.toggle('hidden', $('#g-start').value === CONFIG.start && $('#g-end').value === CONFIG.end);
  $('#g-start').onchange = () => { const s = $('#g-start').value; if (validDate(s)) $('#g-end').value = addDays(s, dayDiff(CONFIG.start, CONFIG.end)); showMove(); };
  $('#g-end').onchange = showMove;
  $('#g-cur').onchange = () => {
    const k = $('#g-cur').value; $('#g-curx').classList.toggle('hidden', !!CURRENCIES[k]);
    if (k === '__') ['code', 'cname', 'sym', 'rate'].forEach(x => { $('#g-' + x).value = ''; });
  };
  page.onclick = e => {
    if (location.hash !== '#settings') { page.onclick = null; return; }
    const b = e.target.closest('button'); if (!b) return;
    const add = (box, html) => { $(box).insertAdjacentHTML('beforeend', html); };
    if (b.dataset.theme) { const th = themeObj(THEMES[+b.dataset.theme]); Object.entries(th).forEach(([k, v]) => { $('#g-c-' + k).value = v; }); }
    else if ('addmem' in b.dataset) add('#g-mems', cfgMem({}));
    else if ('addwx' in b.dataset) add('#g-wx', cfgWx({}));
    else if ('addarea' in b.dataset) add('#g-areas', cfgArea([]));
    else if ('rm' in b.dataset) b.closest('.setrow,.setmem').remove();
    else if ('find' in b.dataset) {
      const r = b.closest('.setrow');
      cityPicker(r.querySelector('.w-city').value.trim(), r.querySelector('.w-res'), c => {
        r.querySelector('.w-ll').value = `${c.lat}, ${c.lon}`; r.dataset.tz = c.tz; r.querySelector('.w-res').innerHTML = `<div class="sub">✓ ${esc(c.name)}　${esc(c.where)}</div>`;
        if (!$('#g-country').value) $('#g-country').value = c.country.toLowerCase();
      });
    }
    else if (b.id === 'g-save') saveSettings();
  };
}
function saveSettings() {
  const v = id => $('#g-' + id).value.trim(), all = s => [...document.querySelectorAll(s)];
  const bad = msg => { toast(msg); return null; };
  const start = v('start'), end = v('end');
  if (!v('app')) return bad('請輸入旅程名稱');
  if (!validDate(start) || !validDate(end) || end < start) return bad('日期不對，回程日不能早於出發日');
  if (dayDiff(start, end) >= MAX_DAYS) return bad(`最多 ${MAX_DAYS} 天`);
  const members = all('[data-mem]').map(r => ({ id: r.dataset.mem, name: r.querySelector('input').value.trim() })).filter(m => m.name);
  if (!members.length) return bad('至少要有一位同行者');
  let currency;
  const k = v('cur');
  if (CURRENCIES[k]) currency = k === LOCAL ? CONFIG.currency : curObj(k);
  else {
    currency = { code: v('code').toUpperCase(), name: v('cname'), symbol: v('sym'), decimals: Math.min(3, Math.max(0, Math.round(+v('dec')) || 0)), rate: +v('rate') };
    if (!/^[A-Z]{3}$/.test(currency.code) || !currency.name || !currency.symbol || !(currency.rate > 0)) return bad('請把幣別的代碼、名稱、符號和匯率填完整');
  }
  const weather = [], areas = [];
  for (const r of all('[data-wx]')) {
    const q = c => r.querySelector(c).value.trim(), ll = parseLL(q('.w-ll'));
    if (!q('.w-city') && !q('.w-ll')) continue;
    if (!q('.w-city') || !ll) return bad(`天氣城市「${q('.w-city') || '未命名'}」還沒有座標，請按「查詢」選一個`);
    const link = q('.w-link'); if (link && !/^https?:\/\//.test(link)) return bad('預報連結要用 https:// 開頭');
    weather.push({ id: r.dataset.id, city: q('.w-city'), lat: ll[0], lon: ll[1], tz: r.dataset.tz, days: [...new Set((q('.w-days').match(/\d+/g) || []).map(Number))], ...(link ? { link: { name: r.querySelector('.w-link').dataset.name || '逐時預報', url: link } } : {}) });
  }
  for (const r of all('[data-area]')) {
    const q = c => r.querySelector(c).value.trim(), ll = parseLL(q('.a-ll'));
    if (!q('.a-name') && !q('.a-ll')) continue;
    if (!q('.a-name') || !ll) return bad(`地區「${q('.a-name') || '未命名'}」要有名稱和座標（緯度, 經度）`);
    areas.push([q('.a-name'), ll[0], ll[1], +q('.a-r') > 0 ? +q('.a-r') : 1.2]);
  }
  if (currency.code !== LOCAL && !confirm(`當地幣別會從「${CUR.name}」改成「${currency.name}」。\n已經記的花費和購物金額不會換算，數字會直接變成新的幣別（包括同行者的）。確定？`)) return;
  const gone = MEMBERS.filter(m => !members.some(x => x.id === m.id));
  if (gone.length && !confirm(`移除 ${gone.map(m => m.name).join('、')}？`)) return;

  const next = { ...CONFIG, appName: v('app'), shortName: v('short') || v('app'), title: v('title') || v('app'), start, end, members, currency, weather, areas,
    theme: { main: v('c-main'), bg: v('c-bg'), card: v('c-card'), text: v('c-text') },
    map: { ...(CONFIG.map || {}), city: v('mcity'), hub: v('hub'), country: v('country').toLowerCase(), lang: v('lang') || 'zh-TW', maxKm: +v('km') > 0 ? +v('km') : 300 } };
  if ((start !== CONFIG.start || end !== CONFIG.end) && v('move') === 'day') {
    plan = shiftPlan(plan, datesBetween(start, end)); LS.set('plan', plan);
    const n = dayDiff(CONFIG.start, start), mv = (x, ks) => { const o = { ...x }; ks.forEach(q => { if (validDate(o[q])) o[q] = addDays(o[q], n); }); return o; };
    if (n) { journeys = journeys.map(x => mv(x, ['date'])); stays = stays.map(x => mv(x, ['from', 'to'])); LS.set('journeys', journeys); LS.set('stays', stays); }
  }
  CONFIG = next; LS.set('config', next);
  rememberTrip({ id: TRIP_ID, name: next.appName, start, end });
  history.replaceState(null, '', '#more'); location.reload();
}

// ---------- 去回程 ----------
function journeyForm(j) {
  const isNew = !j;
  j = j || { id: uid(), type: 'plane', label: journeys.length ? '回程' : '去程', date: journeys.length ? CONFIG.end : CONFIG.start };
  const f = (id, n, ph = '', type = 'text') => `<div><label>${n}</label><input id="j-${id}" type="${type}" value="${esc(j[id] || '')}" placeholder="${ph}"></div>`;
  openModal(isNew ? '新增去回程' : '編輯去回程', `
    <div class="row2"><div><label>交通工具</label><select id="j-type">${Object.entries(JTYPES).map(([k, v]) => `<option value="${k}" ${j.type === k ? 'selected' : ''}>${v[0]} ${v[1]}</option>`).join('')}</select></div>${f('label', '名稱', '例：去程、轉機')}</div>
    <div class="row2">${f('date', '日期', '', 'date')}${f('no', '班次', '例：BR178')}</div>
    <div class="row2">${f('from', '從', '桃園')}${f('dep', '出發時間', '', 'time')}</div>
    <div class="row2">${f('to', '到', '關西')}${f('arr', '抵達時間', '', 'time')}</div>
    <label>備註</label><input id="j-note" value="${esc(j.note || '')}" placeholder="例：第二航廈">
    <div class="sub" style="margin-top:6px">有連結的人都看得到，不要寫訂位代號或護照號碼。</div>
    <div class="btns"><button class="btn ghost" data-close>返回</button><button class="btn" id="j-save">儲存</button></div>
    ${isNew ? '' : '<div class="sublink"><a href="#" id="j-del" class="warn">刪除</a></div>'}`);
  $('#j-save').onclick = () => {
    const o = { id: j.id }; ['type', 'label', 'date', 'no', 'from', 'dep', 'to', 'arr', 'note'].forEach(k => { const v = $('#j-' + k).value.trim(); if (v) o[k] = v; });
    if (!o.from && !o.to && !o.no) { toast('至少填出發地、目的地或班次'); return; }
    const i = journeys.findIndex(x => x.id === j.id); if (i >= 0) journeys[i] = o; else journeys.push(o);
    journeys.sort((a, b) => ((a.date || '9') + (a.dep || '')).localeCompare((b.date || '9') + (b.dep || '')));
    LS.set('journeys', journeys); scheduleShare(); closeModal(); render(true);
  };
  const d = $('#j-del'); if (d) d.onclick = e => { e.preventDefault(); if (confirm('刪除這筆去回程？')) { journeys = journeys.filter(x => x.id !== j.id); LS.set('journeys', journeys); scheduleShare(); closeModal(); render(true); } };
}
// ---------- 住宿 ----------
function stayForm(s, forceNew) {
  const isNew = forceNew || !s;
  s = s || { id: uid(), place: '', from: stays.length ? stays[stays.length - 1].to : CONFIG.start, to: CONFIG.end };
  const hotels = Object.entries(myPlaces).filter(([k, p]) => p.cat === 'hotel' || k === s.place);
  openModal(isNew ? '新增住宿' : '編輯住宿', `
    <label>住宿地點</label><select id="y-place"><option value="">請選擇</option>${hotels.map(([k, p]) => `<option value="${esc(k)}" ${k === s.place ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}<option value="__new">＋ 新增住宿地點…</option></select>
    ${!s.place && s.name ? `<div class="sub" style="margin-top:4px">目前是「${esc(s.name)}」，地點已刪除</div>` : ''}
    <div class="row2"><div><label>入住</label><input id="y-from" type="date" value="${esc(s.from || '')}"></div><div><label>退房</label><input id="y-to" type="date" value="${esc(s.to || '')}"></div></div>
    <div class="sub" style="margin-top:6px">地址和地圖連結請在「地點管理」編輯。</div>
    <div class="btns"><button class="btn ghost" data-close>返回</button><button class="btn" id="y-save">儲存</button></div>
    ${isNew ? '' : '<div class="sublink"><a href="#" id="y-del" class="warn">刪除</a></div>'}`);
  const sel = $('#y-place'), read = () => ({ ...s, place: sel.value === '__new' ? s.place : sel.value, from: $('#y-from').value, to: $('#y-to').value });
  sel.onchange = () => { if (sel.value === '__new') { const d = read(); placeForm(null, id => stayForm({ ...d, place: id }, isNew), () => stayForm(d, isNew), { cat: 'hotel' }); } };
  $('#y-save').onclick = () => {
    const o = read();
    if (o.place) o.name = (P(o.place) || {}).name; else if (!o.name) { toast('請選住宿地點'); return; }
    if (!validDate(o.from) || !validDate(o.to) || o.to <= o.from) { toast('退房日要晚於入住日'); return; }
    const i = stays.findIndex(x => x.id === o.id); if (i >= 0) stays[i] = o; else stays.push(o);
    stays.sort((a, b) => a.from.localeCompare(b.from));
    LS.set('stays', stays); scheduleShare(); closeModal(); render(true);
  };
  const d = $('#y-del'); if (d) d.onclick = e => { e.preventDefault(); if (confirm('刪除這筆住宿？地點本身會保留。')) { stays = stays.filter(x => x.id !== s.id); LS.set('stays', stays); scheduleShare(); closeModal(); render(true); } };
}
