/* TEMPORARY(field-worker): part of the temporary worker dashboard. Remove with public/field-worker.
   The chosen block's schools and call lists, from pp-sketch (GET field-worker/contacts through the
   dashboard proxy). Held in memory only: names and phone numbers are never saved on the phone.
   Manager decisions on claims and leave come from api/records. */
import { store, sendRecord, setSchools } from './lib.js';
import { S } from './ui.js';

export const LISTS = [
  { id: 'top-teachers', label: 'Top teachers', hint: 'Their students: 20+ hours in all, or 5+ hours last week. Congratulate them, and ask them to encourage other teachers' },
  { id: 'struggling-teachers', label: 'Teachers needing support', hint: 'Their students used it (60+ min in all) but under 60 min last week. Find where it stopped and agree one restart' },
  { id: 'top-students', label: 'Top students', hint: '5+ hours in all, or 3+ hours last week. Congratulate them, and ask them to share it with other students' },
  { id: 'struggling-students', label: 'Students needing support', hint: '15+ minutes in all, but no use in the last 3 days. Find the problem and agree the next practice' },
];

const digits = p => String(p || '').replace(/\D/g, '');
const mins = n => `${Math.round(n)} min`;

/** pp-sketch row → what the screens use. */
function toContact(r) {
  const teacher = r.role === 'teacher';
  const signal = teacher
    ? `${r.students_used} of ${r.students} students used it · ${mins(r.minutes_total)} in all · ${mins(r.minutes_7d)} in the last 7 days`
    : `${mins(r.minutes_total)} over ${r.days_active} day${r.days_active === 1 ? '' : 's'} · ${mins(r.minutes_7d)} in the last 7 days`;
  return {
    id: r.id, cat: r.list, isTeacher: teacher, phone: digits(r.phone),
    person: r.name || '', name: r.name || (teacher ? 'Teacher' : 'Student') + (r.school_name ? ' at ' + r.school_name : ''),
    role: teacher ? 'Teacher' : 'Student', child: teacher ? '' : r.name || '',
    school: r.school_name, schoolId: r.school_id, block: S.block?.name || '',
    teacherName: r.teacher_name || '', lastActive: r.last_active, joinedAt: r.joined_at, signal,
    stats: { minutes: Math.round(r.minutes_total), minutes7: Math.round(r.minutes_7d), used: r.students_used ?? 0, referred: r.students ?? 0 },
  };
}

/** School row → the shape plan.js and clock-in use (hours for "use fell this week"). */
function toSchool(s) {
  return {
    id: s.id, code: s.code, name: s.name, lat: s.lat, lon: s.lng, village: '', block: S.block?.name || '', district: S.block?.district || '',
    students: s.students, hours: s.students ? { week: +(s.minutes_7d / 60).toFixed(1), prevWeek: +(s.minutes_prev_7d / 60).toFixed(1), all: +(s.minutes_total / 60).toFixed(1) } : null,
  };
}

/** Loads the block's lists and schools. Returns an error message, or ''. */
export async function loadBlock() {
  S.block = await store.kvGet('block', null);
  if (!S.block) { S.contacts = { categories: LISTS, contacts: [] }; S.schools = []; setSchools([]); return ''; }
  try {
    const r = await fetch('/api/proxy/field-worker/contacts?geo_entity_id=' + encodeURIComponent(S.block.id), { cache: 'no-store' });
    if (r.status === 401) { location.href = '/login'; return 'Please log in again'; }
    if (!r.ok) throw new Error(r.status === 404 ? 'That block was not found. Pick it again in Settings.' : 'Could not load the call lists. Check your internet and try again.');
    const j = await r.json();
    S.block = { ...S.block, name: j.block.name, district: j.block.district };
    S.schools = j.schools.map(toSchool);
    setSchools(S.schools);
    S.contacts = { categories: LISTS, contacts: j.contacts.map(toContact), live: { ts: Date.now(), asOf: j.as_of } };
    S.loadError = '';
    return '';
  } catch (e) {
    S.loadError = e.message;
    return e.message;
  }
}

/** Saves the worker's block (on this phone, and as a record for the managers), then loads it. */
export async function setBlock(b) {
  const block = { id: b.id, name: b.name, district: b.parent_name || b.district || null };
  await store.kvSet('block', block);
  await sendRecord('block', block.id + ':' + Date.now(), block);
  return loadBlock();
}

/** Block search for the picker (GET geo-entities/search through the proxy). */
export async function searchBlocks(q) {
  if (q.trim().length < 2) return [];
  const r = await fetch('/api/proxy/geo-entities/search?type=block&q=' + encodeURIComponent(q.trim()), { cache: 'no-store' });
  if (!r.ok) throw new Error('Search failed. Check your internet and try again.');
  return r.json();
}

/** Manager answers to this worker's claims and leave: { 'claim:<id>': { status, note, at } }. */
export async function loadDecisions() {
  try {
    const r = await fetch('api/records?kind=decision', { cache: 'no-store' });
    if (!r.ok) return false;
    const j = await r.json();
    const next = {};
    for (const d of j.records || []) next[d.record_id] = { status: d.payload.status, note: d.payload.note || '', at: d.occurred_at };
    const changed = JSON.stringify(next) !== JSON.stringify(S.decisions);
    S.decisions = next;
    return changed;
  } catch { return false; }
}
export const decisionFor = (kind, id) => S.decisions[kind + ':' + id] || null;
