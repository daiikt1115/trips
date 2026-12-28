// 啟動：決定要打開哪一趟旅程，再載入 app.js
'use strict';

function loadApp() {
  document.title = CONFIG.appName || '我的旅程';
  applyTheme(CONFIG.theme);
  $('.tabbar').classList.remove('hidden');
  const s = document.createElement('script');
  s.src = 'app.js'; document.body.appendChild(s);
}
function openTrip(id) { GS.set('current', id); location.href = location.pathname; }

async function joinByCode(code) {
  $('#app').innerHTML = '<div class="empty" style="padding-top:80px">打開旅程中…</div>';
  try { const { id } = await openByCode(code); GS.set('current', id); return true; }
  catch (e) { await showTrips('打不開旅程：' + e.message, e.net ? inviteUrl(code) : ''); return false; }
}

(async () => {
  if (VIEWMODE) {
    $('#app').innerHTML = '<div class="empty" style="padding-top:80px">讀取行程中…</div>';
    try {
      VIEWDATA = QS.get('v') ? await rpc('share_get', { p_id: QS.get('v') }) : await unpackView(QS.get('view'));
      if (!VIEWDATA) throw new Error('找不到這個分享，可能已經失效');
      CONFIG = VIEWDATA.config; TRIP_ID = 'view'; LS_PREFIX = 'trip:view:';
      if (!isObj(CONFIG) || !validDate(CONFIG.start) || !validDate(CONFIG.end)) throw new Error('連結不完整');
      loadApp();
    } catch (e) {
      $('#app').innerHTML = `<div class="empty" style="padding-top:80px">讀不到行程：${esc(e.message || e)}<br>請確認有網路，或請對方重新傳一次連結。</div>`;
    }
    return;
  }
  const m = location.hash.match(/^#join\/(.*)$/);
  if (m) {
    const code = codeFrom('join/' + m[1]);
    history.replaceState(null, '', location.pathname);  // 網址列不留代碼
    if (!code) return showTrips('旅程連結不完整，請對方重新傳一次');
    if (!await joinByCode(code)) return;
  } else if (QS.has('trips')) return showTrips();
  const id = GS.get('current', ''), d = id && readDoc(id, 'config');
  if (!d || !d.value) {
    const t = id && tripOf(id);
    if (!t) return showTrips();
    if (!await joinByCode(t.code)) return;
  }
  TRIP_ID = id && d ? id : GS.get('current', '');
  LS_PREFIX = `trip:${TRIP_ID}:`;
  CONFIG = readDoc(TRIP_ID, 'config').value;
  loadApp();
})();
// App 已經開著時又點了旅程連結
window.addEventListener('hashchange', () => { if (/^#join\//.test(location.hash)) location.reload(); });

// ---------- 離線與更新 ----------
if ('serviceWorker' in navigator) {
  let wantReload = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (wantReload) location.reload(); });
  const showUpdate = reg => {
    if (!reg.waiting || $('#updbar')) return;
    const bar = document.createElement('div');
    bar.id = 'updbar'; bar.className = 'updbar';
    bar.innerHTML = '有新版本　<button class="btn sm">更新</button>';
    bar.querySelector('button').onclick = () => { wantReload = true; reg.waiting.postMessage('skip'); bar.remove(); };
    document.body.appendChild(bar);
  };
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    showUpdate(reg);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdate(reg); });
    });
    reg.update();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {}));
}
if (!VIEWMODE && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
