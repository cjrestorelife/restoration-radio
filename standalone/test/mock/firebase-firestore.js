// In-browser Firestore mock for tests. Shared across tabs of one browser context through localStorage.
const KEY = 'mockdb';
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export class Bytes { constructor(u) { this._u = u; } static fromUint8Array(u) { return new Bytes(new Uint8Array(u)); } toUint8Array() { return this._u; } }
const enc = v => v instanceof Bytes ? {__b: b64(v._u)} : Array.isArray(v) ? v.map(enc) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)])) : v;
const dec = v => v && typeof v === 'object' && !Array.isArray(v) && '__b' in v ? new Bytes(unb64(v.__b)) : Array.isArray(v) ? v.map(dec) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x)])) : v;
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const save = db => { localStorage.setItem(KEY, JSON.stringify(db)); };
window.__mockStats = window.__mockStats || {reads: 0, writes: 0, deletes: 0};
const listeners = new Set();
const notify = () => { for (const l of [...listeners]) l(); };
addEventListener('storage', e => { if (e.key === KEY) notify(); });
export function initializeFirestore() { return {__fs: true}; }
export function getFirestore() { return {__fs: true}; }
export function memoryLocalCache() { return {}; }
export function connectFirestoreEmulator() {}
const norm = p => p.replace(/^\/+|\/+$/g, '');
export function doc(fs, path) { path = norm(path); return {type: 'doc', path, id: path.split('/').pop()}; }
export function collection(fs, path) { return {type: 'coll', path: norm(path), cons: []}; }
export function where(f, op, v) { return {k: 'where', f, op, v}; }
export function orderBy(f, d) { return {k: 'order', f, d: d || 'asc'}; }
export function limit(n) { return {k: 'limit', n}; }
export function query(c, ...cons) { return {type: 'coll', path: c.path, cons: c.cons.concat(cons)}; }
const mkDoc = (path, raw, meta = {}) => ({id: path.split('/').pop(), ref: doc(null, path), exists: () => raw !== undefined, data: () => raw === undefined ? undefined : dec(JSON.parse(JSON.stringify(raw))), metadata: {fromCache: false, hasPendingWrites: !!meta.pending}});
const get = (o, f) => o == null ? undefined : o[f];
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
function runQuery(db, q) {
  const depth = q.path.split('/').length + 1;
  let rows = Object.keys(db).filter(p => p.startsWith(q.path + '/') && p.split('/').length === depth).map(p => ({path: p, raw: db[p]}));
  for (const c of q.cons) if (c.k === 'where') rows = rows.filter(r => { const v = get(r.raw, c.f); switch (c.op) { case '==': return v === c.v; case '!=': return v !== c.v && v !== undefined; case '>': return v > c.v; case '<': return v < c.v; case '>=': return v >= c.v; case '<=': return v <= c.v; default: throw new Error('op ' + c.op); } });
  const ords = q.cons.filter(c => c.k === 'order');
  if (ords.length) rows.sort((a, b) => { for (const o of ords) { const r = cmp(get(a.raw, o.f), get(b.raw, o.f)); if (r) return o.d === 'desc' ? -r : r; } return 0; });
  const lim = q.cons.find(c => c.k === 'limit'); if (lim) rows = rows.slice(0, lim.n);
  return rows;
}
const delay = () => new Promise(r => setTimeout(r, 5));
export async function getDoc(ref) { await delay(); window.__mockStats.reads++; return mkDoc(ref.path, load()[ref.path]); }
export async function getDocs(q) { await delay(); const rows = runQuery(load(), q); window.__mockStats.reads += Math.max(1, rows.length); return {docs: rows.map(r => mkDoc(r.path, r.raw)), metadata: {fromCache: false}}; }
export async function getCountFromServer(q) { await delay(); window.__mockStats.reads++; const rows = runQuery(load(), {path: q.path, cons: q.cons.filter(c => c.k !== 'limit')}); return {data: () => ({count: rows.length})}; }
export async function setDoc(ref, v, opt) { await delay(); const db = load(); db[ref.path] = opt && opt.merge ? {...(db[ref.path] || {}), ...enc(v)} : enc(v); save(db); window.__mockStats.writes++; notify(); }
export async function updateDoc(ref, v) { await delay(); const db = load(); if (!(ref.path in db)) { const e = new Error('no doc'); e.code = 'not-found'; throw e; } db[ref.path] = {...db[ref.path], ...enc(v)}; save(db); window.__mockStats.writes++; notify(); }
export async function deleteDoc(ref) { await delay(); const db = load(); delete db[ref.path]; save(db); window.__mockStats.deletes++; notify(); }
export async function addDoc(c, v) { const id = Math.random().toString(36).slice(2, 12); await setDoc(doc(null, c.path + '/' + id), v); return doc(null, c.path + '/' + id); }
export function writeBatch() { const ops = []; return {set: (r, v) => ops.push(['set', r, v]), delete: r => ops.push(['del', r]), update: (r, v) => ops.push(['upd', r, v]), commit: async () => { await delay(); const db = load(); for (const [k, r, v] of ops) { if (k === 'set') db[r.path] = enc(v); else if (k === 'upd') db[r.path] = {...db[r.path], ...enc(v)}; else delete db[r.path]; } save(db); window.__mockStats.writes += ops.length; notify(); }}; }
export function onSnapshot(ref, next, err) {
  let last = null, prev = new Map(), dead = false;
  const run = () => {
    if (dead) return;
    const db = load();
    if (ref.type === 'doc') { const raw = db[ref.path]; const s = JSON.stringify(raw === undefined ? null : raw); if (s === last) return; last = s; window.__mockStats.reads++; next(mkDoc(ref.path, raw)); return; }
    let rows; try { rows = runQuery(db, ref); } catch (e) { err && err(e); return; }
    const s = JSON.stringify(rows); if (s === last) return; last = s;
    const cur = new Map(rows.map(r => [r.path, JSON.stringify(r.raw)])); const ch = [];
    for (const r of rows) { const p = prev.get(r.path); if (p === undefined) ch.push({type: 'added', doc: mkDoc(r.path, r.raw)}); else if (p !== cur.get(r.path)) ch.push({type: 'modified', doc: mkDoc(r.path, r.raw)}); }
    for (const [p] of prev) if (!cur.has(p)) ch.push({type: 'removed', doc: mkDoc(p, undefined)});
    window.__mockStats.reads += Math.max(1, ch.length); prev = cur;
    next({docs: rows.map(r => mkDoc(r.path, r.raw)), docChanges: () => ch, metadata: {fromCache: false}});
  };
  listeners.add(run); setTimeout(run, 10);
  return () => { dead = true; listeners.delete(run); };
}
