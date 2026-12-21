/* TEMPORARY(field-worker): part of the temporary worker dashboard. Remove with public/field-worker. */
import { store, dayKey } from './lib.js';

/** App state, loaded from IndexedDB. Views read from here; writes go to the store, then reload(). */
export const S = {
  tab: 'today', visits: [], photos: [], expenses: [], leave: [], claims: [], plans: [], calls: [],
  contacts: { categories: [], contacts: [] }, meetings: [], schools: [], framework: null, sim: null, home: null,
  block: null, decisions: {}, loadError: '',
};

export async function reload() {
  const [visits, photos, expenses, leave, claims, plans, calls, sim, home] = await Promise.all([
    store.all('visits'), store.all('photos'), store.all('expenses'), store.all('leave'), store.all('claims'),
    store.all('plans'), store.all('calls'), store.kvGet('simLocation'), store.kvGet('home')]);
  Object.assign(S, { visits: visits.sort((a, b) => a.ts - b.ts), photos: photos.sort((a, b) => b.ts - a.ts), expenses: expenses.sort((a, b) => b.ts - a.ts),
    leave: leave.sort((a, b) => a.from.localeCompare(b.from)), claims, plans, calls: calls.sort((a, b) => b.ts - a.ts), sim, home });
}

export const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** UDISE names are upper case; show them in title case. */
export const tc = s => String(s ?? '').toLowerCase().replace(/(^|[\s(/.-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

let rer = () => {};
export const setRerender = f => { rer = f; };
export const rerender = () => rer();

export function toast(msg, ms = 2600) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; t.setAttribute('role', 'status');
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}

/** Bottom sheet. Returns { el, close }. mount(el, close) wires events. */
export function sheet(html, mount, { onClose } = {}) {
  const layer = document.getElementById('layer');
  const scrim = document.createElement('div'); scrim.className = 'scrim';
  scrim.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  const el = scrim.firstElementChild;
  const close = () => { scrim.remove(); document.removeEventListener('keydown', esc); onClose?.(); };
  const esc = e => e.key === 'Escape' && close();
  scrim.addEventListener('click', e => e.target === scrim && close());
  document.addEventListener('keydown', esc);
  layer.appendChild(scrim);
  mount?.(el, close);
  // Any close button, including ones added later with set().
  el.addEventListener('click', e => { if (e.target.closest('[data-close]')) close(); });
  return { el, close, set: html2 => { el.innerHTML = `<div class="grab"></div>${html2}`; } };
}

/* ---------- Work-day helpers ---------- */
export const dayRecords = day => S.visits.filter(v => v.day === day);
export function lastRecord() { return S.visits[S.visits.length - 1]; }
export function isClockedIn() { const l = lastRecord(); return !!l && l.kind !== 'end' && l.day === dayKey(); }
export function currentStop() { return isClockedIn() ? lastRecord() : null; }
/** Minutes worked on a day: each session runs from a clock-in to the next "end day". */
export function minutesWorked(day, now = Date.now()) {
  let total = 0, start = null;
  for (const v of dayRecords(day)) {
    if (v.kind === 'end') { if (start != null) total += (v.ts - start) / 60000; start = null; }
    else if (start == null) start = v.ts;
  }
  if (start != null) total += ((day === dayKey(now) ? now : start) - start) / 60000;
  return Math.max(0, total);
}
export function placeName(v) { return v.place?.type === 'school' ? tc(v.place.name) : (v.place?.name || 'Unnamed place'); }
export function folderOf(v) {
  if (!v) return { id: 'unsorted', name: 'Not at a school' };
  return v.place?.type === 'school' ? { id: 'school:' + v.place.id, name: tc(v.place.name) } : { id: 'place:' + (v.place?.name || '').toLowerCase(), name: v.place?.name || 'Other place' };
}


/** Meetings from meetings.json for a given day key ("2026-11-17"). Weekly meetings use weekday 0-6. */
export function meetingsOn(day) {
  const wd = new Date(day + 'T00:00').getDay();
  return S.meetings.filter(m => m.date === day || m.weekly === wd).sort((a, b) => a.start.localeCompare(b.start));
}

export const icons = {
  today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  plan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M7 13h4M7 17h7"/></svg>',
  calls: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
  travel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>',
  scores: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3a3 3 0 0 1-3 4M7 5H4a3 3 0 0 0 3 4"/></svg>',
  leave: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M9 14l6 4M15 14l-6 4"/></svg>',
  photos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/></svg>',
  camera: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  pin: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  folder: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 6h6l2 2h10v11H3z"/></svg>',
};
