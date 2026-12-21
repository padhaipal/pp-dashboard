/* TEMPORARY(field-worker): part of the temporary worker dashboard (Tom's prototype, adapted).
   Remove when that feature is removed: delete public/field-worker and src/app/field-worker. */
import { CONFIG } from './config.js';

/* The logged-in worker, written into the page by src/app/field-worker/route.ts. */
export const ME = window.FW_USER || { id: 'unknown', name: '', role: '' };

/* ---------- IndexedDB store: one database per logged-in user, so a shared phone never mixes workers ---------- */
const STORES = ['visits', 'pings', 'photos', 'expenses', 'leave', 'claims', 'plans', 'calls', 'outbox', 'kv'];
let dbp;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('field-worker:' + ME.id, 1);
    r.onupgradeneeded = () => STORES.forEach(s => r.result.objectStoreNames.contains(s) || r.result.createObjectStore(s, { keyPath: 'id' }));
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx(store, mode, fn) {
  return db().then(d => new Promise((res, rej) => {
    const t = d.transaction(store, mode); const s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => res(out && 'result' in out ? out.result : out);
    t.onerror = () => rej(t.error);
  }));
}
export const store = {
  all: s => tx(s, 'readonly', st => st.getAll()),
  get: (s, id) => tx(s, 'readonly', st => st.get(id)),
  put: async (s, v, { sync = true } = {}) => {
    await tx(s, 'readwrite', st => st.put(v));
    if (sync && s !== 'outbox' && s !== 'kv') queueSync(s, v);
    return v;
  },
  del: (s, id) => tx(s, 'readwrite', st => st.delete(id)),
  clear: s => tx(s, 'readwrite', st => st.clear()),
  kvGet: async (k, d = null) => (await store.get('kv', k))?.v ?? d,
  kvSet: (k, v) => store.put('kv', { id: k, v }),
};
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- Sync: every record is copied up to field_worker_records (pp-sketch) through
   api/records, which adds the worker's id from the login. The browser keeps the working copy;
   the outbox retries anything that could not be sent. Photos never leave the phone. ---------- */
const KIND = { visits: 'clock_in', pings: 'location', plans: 'plan', expenses: 'expense', claims: 'claim', leave: 'leave', calls: 'click' };
const r1 = n => (n == null ? null : Math.round(n * 1e5) / 1e5);
/** What goes to the server for each local record: people by id only, never a name or phone number. */
export function toRecord(storeName, rec) {
  const kind = KIND[storeName]; if (!kind) return null;
  const at = new Date(rec.ts || Date.now()).toISOString();
  let payload;
  if (kind === 'clock_in') payload = rec.kind === 'end'
    ? { type: 'end', lat: r1(rec.lat), lon: r1(rec.lon), km: rec.dist?.km ?? null }
    : { type: rec.place?.type || 'other', place: rec.place?.type === 'school' ? rec.place.name : rec.place?.name || '', school_id: rec.place?.id || null,
        udise: rec.place?.code || null, lat: r1(rec.lat), lon: r1(rec.lon), acc: rec.acc ?? null, km: rec.dist?.km ?? null, km_source: rec.dist?.source || null, simulated: !!rec.sim };
  else if (kind === 'location') payload = { lat: r1(rec.lat), lon: r1(rec.lon), acc: rec.acc ?? null, simulated: !!rec.sim };
  else if (kind === 'plan') {
    if (!rec.confirmedAt) return null;                       // drafts stay on the phone
    payload = { day: rec.id, confirmed_at: new Date(rec.confirmedAt).toISOString(),
      rows: rec.rows.map(r => ({ start: r.start, minutes: r.dur, kind: r.kind, title: r.kind === 'call' ? `Calls: ${r.contactIds?.length || 0} people` : r.title,
        school_id: r.schoolId || null, person_ids: r.contactIds || [] })) };
    return { record_id: rec.id, kind, payload, occurred_at: new Date(rec.confirmedAt).toISOString() };
  }
  else if (kind === 'expense') payload = { amount: rec.amount, category: rec.category, note: rec.note || '' };
  else if (kind === 'claim') payload = { week: rec.id, km: rec.km, rate: rec.rate, travel_amount: rec.travelAmt, expense_amount: rec.expAmt, total: rec.total,
    note: rec.note || '', checked: !!rec.checked, auto: !!rec.auto, stops: rec.visitIds?.length || 0, expenses: rec.expenseIds?.length || 0 };
  else if (kind === 'leave') payload = { from: rec.from, to: rec.to, reason: rec.reason || '', type: rec.type || 'Leave' };
  else if (kind === 'click') payload = { person_id: rec.contactId, list: rec.list || null };
  const occurred = kind === 'claim' ? new Date(rec.submittedAt).toISOString() : at;
  return { record_id: rec.id, kind, payload, occurred_at: occurred };
}
async function queueSync(storeName, rec) {
  const r = toRecord(storeName, rec); if (!r) return;
  await sendRecord(r.kind, r.record_id, r.payload, r.occurred_at);
}
/** Queue one record for the server (used directly for block changes and leave cancellations). */
export async function sendRecord(kind, recordId, payload, occurredAt = new Date().toISOString()) {
  await store.put('outbox', { id: kind + ':' + recordId, rec: { record_id: recordId, kind, payload, occurred_at: occurredAt }, ts: Date.now() });
  flushSync();
}
let flushing = false;
export async function flushSync() {
  if (flushing || !navigator.onLine) return;
  flushing = true;
  try {
    for (;;) {
      const batch = (await store.all('outbox')).sort((a, b) => a.ts - b.ts).slice(0, 50);
      if (!batch.length) return;
      const r = await fetch(CONFIG.API_BASE + '/records', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ records: batch.map(b => b.rec) }) });
      if (!r.ok) return;
      for (const b of batch) await store.del('outbox', b.id);
    }
  } catch { /* offline or server down: try again later */ } finally { flushing = false; }
}

/* ---------- Geometry ---------- */
export function metres(a, b) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/* ---------- Schools: the block's schools, loaded with the call lists (contacts.js) ---------- */
let blockSchools = [];
export const setSchools = list => { blockSchools = list.filter(s => s.lat != null && s.lon != null); };
/** Schools of the chosen block within radiusM of p, nearest first. */
export async function schoolsNear(p, radiusM) {
  return blockSchools.map(s => ({ ...s, m: metres(p, s) })).filter(s => s.m <= radiusM).sort((a, b) => a.m - b.m);
}

/* ---------- Location (device GPS, or a simulated position for testing) ---------- */
export async function currentPosition() {
  const sim = await store.kvGet('simLocation');
  if (sim) {
    const j = () => (Math.random() - 0.5) * 0.00012; // ~±7 m jitter
    return { lat: sim.lat + j(), lon: sim.lon + j(), acc: 8, simulated: true };
  }
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('This browser cannot share location.'));
    navigator.geolocation.getCurrentPosition(
      p => res({ lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy) }),
      e => rej(new Error(e.code === 1 ? 'Location permission is off. Allow location for this site in your browser settings.' : 'Could not get a GPS fix. Move into the open and try again.')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });
}

/* ---------- Silent location ping every 15 minutes ---------- */
let pingTimer;
export function startPings() {
  const ping = async () => {
    const last = await store.kvGet('lastPing', 0);
    if (Date.now() - last < CONFIG.PING_INTERVAL_MS - 30000) return;
    try {
      const p = await currentPosition();
      await store.put('pings', { id: uid(), ts: Date.now(), lat: p.lat, lon: p.lon, acc: p.acc, sim: !!p.simulated });
      await store.kvSet('lastPing', Date.now());
    } catch { /* no fix this time; try again next tick */ }
  };
  ping(); clearInterval(pingTimer);
  pingTimer = setInterval(ping, 60 * 1000); // check every minute, record every 15
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && ping());
}

/* ---------- Road distance between two points ---------- */
const distCache = new Map();
export async function roadDistance(a, b) {
  const key = [a.lat, a.lon, b.lat, b.lon].map(n => n.toFixed(4)).join(',');
  if (distCache.has(key)) return distCache.get(key);
  let out;
  if (CONFIG.GOOGLE_MAPS_KEY) {
    try {
      const r = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': CONFIG.GOOGLE_MAPS_KEY, 'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration' },
        body: JSON.stringify({ origin: { location: { latLng: { latitude: a.lat, longitude: a.lon } } }, destination: { location: { latLng: { latitude: b.lat, longitude: b.lon } } }, travelMode: 'TWO_WHEELER' }),
      });
      const j = await r.json(); const route = j.routes?.[0];
      if (route) out = { km: route.distanceMeters / 1000, mins: parseInt(route.duration) / 60, source: 'google' };
    } catch { /* fall through to estimate */ }
  }
  if (!out) {
    const km = metres(a, b) / 1000 * CONFIG.ROAD_FACTOR;
    out = { km, mins: km / CONFIG.AVG_SPEED_KMH * 60, source: 'estimate' };
  }
  distCache.set(key, out); return out;
}
export const estimateTravel = (a, b) => { const km = metres(a, b) / 1000 * CONFIG.ROAD_FACTOR; return { km, mins: km / CONFIG.AVG_SPEED_KMH * 60 }; };

/* ---------- Dates ---------- */
export const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const parseDay = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export function weekStart(t = Date.now()) { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; } // Monday
export function claimDeadline(ws) { const d = new Date(ws); d.setDate(d.getDate() + 6); d.setHours(CONFIG.CLAIM_AUTO_SUBMIT.hour, 0, 0, 0); return d; }
export const fmtTime = t => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
export const fmtDay = t => new Date(t).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
export const fmtHM = mins => `${Math.floor(mins / 60)}h ${String(Math.floor(mins % 60)).padStart(2, '0')}m`;
export const rupees = n => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
export const hhmm = mins => `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(Math.round(mins % 60)).padStart(2, '0')}`;
export const toMins = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

/* ---------- Image helpers ---------- */
export async function shrinkImage(file, max = 1600) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
  } catch { return file; }
}
const urlCache = new Map();
export function blobUrl(id, blob) { if (!urlCache.has(id)) urlCache.set(id, URL.createObjectURL(blob)); return urlCache.get(id); }
