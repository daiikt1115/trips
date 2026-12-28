// 三方合併：base＝上次同步時、mine＝這支手機、theirs＝雲端。
// 不同人改不同項目（或同一項目的不同欄位）都會保留；同一個欄位兩邊都改時，以比較晚同步的為準；
// 一邊刪除、另一邊修改時，保留修改過的。
'use strict';

const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
// 資料庫會改變欄位順序，所以比較前先排序
const canon = v => JSON.stringify(v, (k, x) => isObj(x) ? Object.fromEntries(Object.keys(x).sort().map(n => [n, x[n]])) : x);
const same = (a, b) => canon(a) === canon(b);
const isList = a => Array.isArray(a) && a.every(x => isObj(x) && x.id != null);

function mergeOrder(b, m, t, keep) {
  const common = l => l.filter(id => b.includes(id) && m.includes(id) && t.includes(id));
  const mineMoved = !same(common(m), common(b));
  const [first, second] = mineMoved ? [m, t] : [t, m];
  const out = first.filter(id => keep.has(id));
  second.forEach((id, i) => {
    if (!keep.has(id) || out.includes(id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) { const k = out.indexOf(second[j]); if (k >= 0) { at = k + 1; break; } }
    out.splice(at, 0, id);
  });
  return out;
}
function merge3(b, m, t) {
  if (same(m, b)) return t;
  if (same(t, b) || same(m, t)) return m;
  if (m === undefined) return t;
  if (t === undefined) return m;
  if (isList(m) && isList(t)) {
    const by = l => Object.fromEntries((isList(l) ? l : []).map(x => [x.id, x]));
    const r = merge3(by(b), by(m), by(t)), ids = l => (isList(l) ? l : []).map(x => String(x.id));
    return mergeOrder(ids(b), ids(m), ids(t), new Set(Object.keys(r))).map(id => r[id]);
  }
  if (isObj(m) && isObj(t)) {
    const o = {}, bb = isObj(b) ? b : {};
    new Set([...Object.keys(t), ...Object.keys(m)]).forEach(k => { const v = merge3(bb[k], m[k], t[k]); if (v !== undefined) o[k] = v; });
    return o;
  }
  return m;
}
// 行程：先攤平成「項目＋在哪一天」再合併，這樣一人移動、一人改內容也不會變成兩筆
function mergePlan(b, m, t) {
  if (same(m, b)) return t;
  if (same(t, b) || same(m, t)) return m;
  const flat = p => {
    const items = {}, order = {}, days = {};
    ((p && p.days) || []).forEach(d => { days[d.date] = { title: d.title || '' }; order[d.date] = d.items.map(x => x.id); d.items.forEach(x => { items[x.id] = { ...x, _d: d.date }; }); });
    order.pool = ((p && p.pool) || []).map(x => x.id); ((p && p.pool) || []).forEach(x => { items[x.id] = { ...x, _d: 'pool' }; });
    return { items, order, days };
  };
  const B = flat(b), M = flat(m), T = flat(t);
  const items = merge3(B.items, M.items, T.items), days = merge3(B.days, M.days, T.days);
  Object.values(items).forEach(x => { if (x._d !== 'pool' && !days[x._d]) x._d = 'pool'; });
  const list = d => mergeOrder(B.order[d] || [], M.order[d] || [], T.order[d] || [], new Set(Object.keys(items).filter(id => items[id]._d === d)))
    .map(id => { const x = { ...items[id] }; delete x._d; return x; });
  const pool = list('pool'), seen = new Set(pool.map(x => x.id));
  Object.values(items).forEach(x => { if (x._d === 'pool' && !seen.has(x.id)) { const y = { ...x }; delete y._d; pool.push(y); } });
  return { version: 1, days: Object.keys(days).sort().map(date => ({ date, title: days[date].title, items: list(date) })), pool };
}
const mergeDoc = (k, b, m, t) => k === 'plan' ? mergePlan(b, m, t) : merge3(b, m, t);
