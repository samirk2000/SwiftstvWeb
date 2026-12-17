// Remembers which movies / series / live channels belong to an adult category,
// so they are never written to "Continuar viendo", "Vistos" or "Recientes".
// The panel's detail calls often omit the category name, and the search index
// leaves adult categories out, so the category lists (small) are the source:
// the category ids whose name looks adult, plus item ids seen inside them.
// Stored per account in localStorage. No credentials are stored.
import { activeAccountId, getSession } from './session.js';
import { isAdultCategory } from './adult.js';
import { getLiveCategories, getVodCategories, getSeriesCategories } from './xtream.js';

const KEY = 'swiftstv.adultIds.v1';
const MAX_ITEMS = 3000;
const FETCHERS = { live: getLiveCategories, vod: getVodCategories, series: getSeriesCategories };
const memo = new Map(); // accountId -> store
const loading = new Map(); // `${aid}|${part}` -> Promise

function empty() {
  return { cats: { live: [], vod: [], series: [] }, items: { live: [], vod: [], series: [] } };
}

function readAll() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

function store() {
  const aid = activeAccountId();
  if (!aid) return null;
  if (!memo.has(aid)) {
    const s = readAll()[aid];
    memo.set(aid, s && s.cats && s.items ? s : empty());
  }
  return memo.get(aid);
}

function save(s) {
  const aid = activeAccountId();
  if (!aid) return;
  try {
    const all = readAll();
    all[aid] = s;
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* quota */
  }
}

const partOf = (type) => (type === 'series' ? 'series' : type === 'live' || type === 'catchup' ? 'live' : 'vod');

/** Remember the adult categories of a list returned by the panel. */
export function rememberAdultCategories(part, categories) {
  const s = store();
  if (!s || !Array.isArray(categories)) return;
  const ids = categories
    .filter((c) => isAdultCategory(c?.category_name || ''))
    .map((c) => String(c.category_id));
  const cur = new Set(s.cats[part] || []);
  let changed = false;
  for (const id of ids) if (!cur.has(id)) { cur.add(id); changed = true; }
  if (changed) {
    s.cats[part] = [...cur];
    save(s);
  }
}

/** Remember item ids that sit in an adult category (or adult category id). */
export function rememberAdultItems(type, ids) {
  const s = store();
  if (!s) return;
  const part = partOf(type);
  const cur = new Set(s.items[part] || []);
  let changed = false;
  for (const id of ids || []) {
    const k = String(id);
    if (k && !cur.has(k)) { cur.add(k); changed = true; }
  }
  if (!changed) return;
  let list = [...cur];
  if (list.length > MAX_ITEMS) list = list.slice(list.length - MAX_ITEMS);
  s.items[part] = list;
  save(s);
}

export function isAdultCategoryId(type, categoryId) {
  const s = store();
  if (!s || categoryId === undefined || categoryId === null || categoryId === '') return false;
  return (s.cats[partOf(type)] || []).includes(String(categoryId));
}

export function isKnownAdultItem(type, id) {
  const s = store();
  if (!s || id === undefined || id === null || id === '') return false;
  return (s.items[partOf(type)] || []).includes(String(id));
}

/** Make sure the adult category ids of `type` are known (one small request). */
export function ensureAdultCategories(type) {
  const part = partOf(type);
  const s = store();
  const srv = getSession();
  if (!s || !srv) return Promise.resolve();
  if ((s.cats[part] || []).length) return Promise.resolve();
  const k = `${activeAccountId()}|${part}`;
  if (!loading.has(k)) {
    loading.set(
      k,
      FETCHERS[part]({ baseUrl: srv.baseUrl, username: srv.username, password: srv.password })
        .then((cats) => rememberAdultCategories(part, cats))
        .catch(() => {})
        .finally(() => loading.delete(k)),
    );
  }
  return loading.get(k);
}
