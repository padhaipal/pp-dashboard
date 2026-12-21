/* TEMPORARY(field-worker): part of the temporary worker dashboard. Remove with public/field-worker.
   Plan: a suggested day (and week) of school visits, calls and meetings.
   The generator ranks the block's schools (from pp-sketch) by how long since the last visit, whether
   any students use PadhaiPal, falling use and distance, then pairs two that are close together.
   Schools run 9:00 to 15:00, so visits sit inside that. A confirmed plan is copied up for the manager. */
import { CONFIG } from './config.js';
import { store, uid, estimateTravel, dayKey, parseDay, fmtDay, fmtTime, hhmm, toMins, weekStart } from './lib.js';
import { S, reload, h, tc, rerender, toast, sheet, meetingsOn } from './ui.js';
import { callState } from './calls.js';

const SCHOOL_OPEN = 9 * 60, SCHOOL_CLOSE = 15 * 60, DAY_START = 8 * 60 + 30, CALLS_FROM = 15 * 60; // teachers are free after school
const TASKS = {
  new: ['Meet the head teacher and explain PadhaiPal in two minutes', 'Get the Class 3–5 WhatsApp groups and teacher numbers', 'Sign up 3 children on a parent\'s phone, in front of the class', 'Photograph the name board and one classroom'],
  old: ['Check the action point agreed on your last visit', 'Ask the teachers which children have stopped, and why', 'Run a 2-minute reading check with the top student'],
};

export const planFor = day => S.plans.find(p => p.id === day);
export const schoolById = id => S.schools.find(s => s.id === id);
export const onLeave = day => S.leave.some(l => l.from <= day && day <= l.to);

/* ---------------- Ranking ---------------- */
export function lastVisitTs(id) { let t = 0; for (const v of S.visits) if (v.place?.id === id && v.ts > t) t = v.ts; return t; }
export const prizeDue = () => false;   // prizes are not part of the worker dashboard
export const usageDrop = s => !!s.hours && s.hours.week < s.hours.prevWeek * 0.8 && s.hours.prevWeek >= 0.5;

/** Higher = visit sooner. Reasons are shown to the user. */
export function priority(s, day) {
  const last = lastVisitTs(s.id), ref = parseDay(day).getTime();
  const days = last ? Math.round((ref - last) / 864e5) : null;
  const why = []; let score = 0;
  if (days == null) { score += 25; why.push('Not visited yet'); } else { score += Math.min(days, 30); why.push(`Last visit ${days} day${days === 1 ? '' : 's'} ago`); }
  if (s.students) { score += 8; why.push(`${s.students} student${s.students === 1 ? '' : 's'} use PadhaiPal`); }
  if (usageDrop(s)) { score += 10; why.push(`Use fell this week (${s.hours.prevWeek} → ${s.hours.week} h)`); }
  return { score, why, days };
}

function schoolTasks(s, visit) {
  const t = [...TASKS[visit]];
  if (usageDrop(s)) t.push(`Ask why use fell this week (${s.hours.prevWeek} h → ${s.hours.week} h)`);
  return t;
}

export function schoolRow(s, day) {
  const visit = lastVisitTs(s.id) ? 'old' : 'new'; const p = priority(s, day);
  return { id: uid(), kind: 'school', visit, schoolId: s.id, lat: s.lat, lon: s.lon, dur: visit === 'new' ? 150 : 135,
    title: tc(s.name), sub: (visit === 'new' ? 'First visit' : 'Follow-up') + ' · UDISE ' + s.code, why: p.why, tasks: schoolTasks(s, visit) };
}

function callRow(list, title) {
  return { id: uid(), kind: 'call', dur: Math.max(20, 12 * list.length), contactIds: list.map(c => c.id), title: title || `Calls: ${list.length} people`,
    sub: [...new Set(list.map(c => S.contacts.categories.find(k => k.id === c.cat)?.label))].join(', '),
    tasks: list.map(c => `${c.name} · ${c.role} · ${tc(c.school)}`) };
}

/* ---------------- Generator ---------------- */
function seeded(day) { let s = [...day].reduce((a, c) => a * 31 + c.charCodeAt(0) >>> 0, 7); return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32; }

/** Where the day starts: home, else the simulated or last known position, else the middle of the block. */
function planBase() {
  const last = [...S.visits].reverse().find(v => v.lat != null);
  if (S.home || S.sim || last) return S.home || S.sim || { lat: last.lat, lon: last.lon };
  const pts = S.schools.filter(s => s.lat != null);
  if (!pts.length) return { lat: 26.8682, lon: 80.7905 };
  return { lat: pts.reduce((a, s) => a + s.lat, 0) / pts.length, lon: pts.reduce((a, s) => a + s.lon, 0) / pts.length };
}

export function generatePlan(day) {
  const base = planBase();
  if (onLeave(day) || parseDay(day).getDay() === 0) return { id: day, rows: [], alts: [], base, off: onLeave(day) ? 'leave' : 'sunday', generatedAt: Date.now(), confirmedAt: null };
  const taken = new Set(S.plans.filter(p => p.id !== day && p.id > dayKey()).flatMap(p => p.rows.map(r => r.schoolId)).filter(Boolean));
  const located = S.schools.filter(s => s.lat != null);
  const rank = list => list.map(s => ({ s, p: priority(s, day), v: priority(s, day).score - 0.5 * estimateTravel(base, s).km })).sort((a, b) => b.v - a.v);
  const ranked = rank(located.filter(s => !taken.has(s.id)));
  const pool = ranked.length >= 2 ? ranked : rank(located);
  const A = pool[0]?.s;
  const B = pool.slice(1).map(x => ({ ...x, v: x.p.score - 2.5 * estimateTravel(A, x.s).km })).sort((a, b) => b.v - a.v)[0]?.s;
  const pair = [A, B].filter(Boolean).sort((a, b) => estimateTravel(base, a).km - estimateTravel(base, b).km);

  const rnd = seeded(day);
  const called = new Set(S.calls.map(c => c.contactId));
  // People who can be called: not spoken to yet, and within the weekly limits (see callState).
  const due = S.contacts.contacts.filter(c => c.phone && ['new', 'tried'].includes(callState(c).state)).sort(() => rnd() - 0.5);
  const rows = [...pair.map(s => schoolRow(s, day))];
  rows.push({ id: uid(), kind: 'admin', dur: 30, title: 'Write up visit notes', sub: 'Visit form for both schools', tasks: ['Fill in the visit form for each school', 'Upload photos and the prize sign-off'] });
  if (due.length) rows.push(callRow(due.slice(0, 5)));
  for (const m of meetingsOn(day)) rows.push(meetRow(m));

  const alts = pool.slice(2).filter(x => !pair.includes(x.s)).slice(0, 3).map(x => ({ ...schoolRow(x.s, day), alt: x.p.why[0] }));
  if (due.length > 5) alts.push({ ...callRow(due.slice(5, 8), 'Extra calls'), alt: 'More people on your call list' });
  alts.push({ id: uid(), kind: 'admin', dur: 20, title: 'WhatsApp follow-ups', sub: 'People who did not pick up', tasks: ['Send the follow-up message to everyone who missed a call'], alt: 'Messages brought back more users than calls in the 9–13 Nov round' });
  const plan = { id: day, rows, alts, base, generatedAt: Date.now(), confirmedAt: null, edited: false };
  layout(plan); return plan;
}

const meetRow = m => ({ id: 'meet-' + m.id, kind: 'meet', fixed: toMins(m.start), dur: toMins(m.end) - toMins(m.start), title: m.title, sub: m.sub || `Online · ${m.host}`, link: m.link, locked: true, tasks: m.tasks || ['Join from a quiet place with a stable connection'] });
/** Fixed blocks (meetings, the Saturday blocks) that a plan made earlier doesn't have yet. Returns true if it added any. */
function addFixed(plan) {
  if (plan.off) return false;
  const have = new Set(plan.rows.map(r => r.id)); let added = false;
  for (const m of meetingsOn(plan.id)) if (!have.has('meet-' + m.id)) { plan.rows.push(meetRow(m)); added = true; }
  if (added) layout(plan);
  return added;
}

/** Times: travel between located rows, schools inside 9:00–15:00, meetings at their fixed time. */
export function layout(plan) {
  const flow = plan.rows.filter(r => !r.locked), meets = plan.rows.filter(r => r.locked).sort((a, b) => a.fixed - b.fixed);
  const out = []; let t = DAY_START, at = plan.base, mi = 0;
  const putMeet = m => { m.start = m.fixed; m.travel = 0; m.km = 0; m.overlap = m.start < t; t = Math.max(t, m.start + m.dur); out.push(m); };
  for (const r of flow) {
    const tr = r.lat != null && at ? estimateTravel(at, r) : { mins: 0, km: 0 };
    let start = r.fixed != null ? r.fixed : Math.ceil((t + tr.mins) / 5) * 5;
    if (r.kind === 'school' && r.fixed == null) start = Math.max(start, SCHOOL_OPEN);
    if (r.kind === 'call' && r.fixed == null) start = Math.max(start, CALLS_FROM);
    while (mi < meets.length && meets[mi].fixed < start + r.dur && meets[mi].fixed <= start + 10) { putMeet(meets[mi++]); start = Math.max(start, Math.ceil((t + tr.mins) / 5) * 5); }
    r.travel = Math.round(tr.mins); r.km = tr.km; r.start = start;
    r.overlap = start < t; r.late = r.kind === 'school' && start + r.dur > SCHOOL_CLOSE;
    t = start + r.dur; if (r.lat != null) at = { lat: r.lat, lon: r.lon };
    out.push(r);
  }
  while (mi < meets.length) putMeet(meets[mi++]);
  plan.rows = out;
  plan.leaveHome = out.find(r => r.lat != null) ? out.find(r => r.lat != null).start - out.find(r => r.lat != null).travel : null;
  return plan;
}

async function ensurePlan(day) {
  let p = planFor(day); if (p) return p;
  p = generatePlan(day); await store.put('plans', p, { sync: false }); await reload(); return p;
}

/* ---------------- View state ---------------- */
const tomorrow = () => { const t = new Date(); t.setDate(t.getDate() + 1); return dayKey(t); };
const V = { mode: 'day', day: null, week: 0, open: new Set() };
/** Open the day view on a given day (used after the end-of-day review). */
export function openPlan(day) { V.day = day; V.mode = 'day'; }

export async function renderPlan(main) {
  V.day ??= tomorrow();
  main.innerHTML = `<div class="seg" role="tablist"><button class="${V.mode === 'day' ? 'on' : ''}" data-mode="day">Day</button><button class="${V.mode === 'week' ? 'on' : ''}" data-mode="week">Week</button></div><div id="planBody" class="main" style="padding:0"></div>`;
  main.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { V.mode = b.dataset.mode; rerender(); });
  const body = main.querySelector('#planBody');
  if (V.mode === 'week') return renderWeek(body);
  body.innerHTML = '<div class="card empty">Building the plan…</div>';
  const plan = await ensurePlan(V.day);
  if (S.tab !== 'plan' || V.mode !== 'day') return;
  renderDay(body, plan);
}

/* ---------------- Day ---------------- */
function statusPill(plan, isTomorrow) {
  const now = new Date(), hr = now.getHours();
  if (plan.confirmedAt) return `<span class="pill good">Confirmed ${fmtTime(plan.confirmedAt)}</span>`;
  if (!isTomorrow) return '<span class="pill">Draft</span>';
  return hr < CONFIG.PLAN_OPENS_HOUR ? '<span class="pill">Preview</span>' : hr < CONFIG.PLAN_CONFIRM_BY_HOUR ? `<span class="pill mark">Confirm by 9:00 pm</span>` : '<span class="pill bad">Not confirmed</span>';
}

function renderDay(body, plan) {
  const day = V.day, isTomorrow = day === tomorrow(), today = dayKey();
  if (addFixed(plan)) store.put('plans', plan);
  const save = async () => { layout(plan); plan.edited = true; await store.put('plans', plan); await reload(); rerender(); };
  const schools = plan.rows.filter(r => r.kind === 'school');
  const km = plan.rows.reduce((a, r) => a + (r.km || 0), 0) + (plan.rows.length && plan.rows.findLast(r => r.lat != null) ? estimateTravel(plan.rows.findLast(r => r.lat != null), plan.base).km : 0);
  const end = plan.rows.length ? Math.max(...plan.rows.map(r => r.start + r.dur)) : 0;
  const calls = plan.rows.filter(r => r.kind === 'call').reduce((a, r) => a + (r.contactIds?.length || 0), 0);
  const note = plan.off ? '' : plan.confirmedAt ? 'Your manager can see this plan. You can still change it until 9:00 pm.'
    : isTomorrow ? 'Drag ⠿ to reorder, swipe a block away to remove it, tap it for details. Confirm by 9:00 pm.' : 'Drag ⠿ to reorder, swipe a block away to remove it, tap it for details.';

  body.innerHTML = `
    <div class="row between"><button class="icon-btn" id="prevD" aria-label="Previous day" ${day <= today ? 'disabled' : ''}>‹</button>
      <div style="text-align:center"><span class="label">${day === today ? 'Today' : isTomorrow ? 'Tomorrow' : 'Plan'}</span><h1 style="font-size:1.35rem">${fmtDay(parseDay(day))}</h1></div>
      <button class="icon-btn" id="nextD" aria-label="Next day">›</button></div>
    ${plan.off ? `<div class="card empty">${plan.off === 'leave' ? 'You\'re on leave this day.' : 'Sunday. No plan.'}</div>` : `
    <div class="row between"><p class="small muted grow">${note}</p>${statusPill(plan, isTomorrow)}</div>
    <div class="kpis">
      <div class="kpi"><span class="label">Schools</span><b class="num">${schools.length}</b><span class="small muted">${schools.filter(r => r.visit === 'new').length} new</span></div>
      <div class="kpi"><span class="label">Travel</span><b class="num">${km.toFixed(1)}<small class="small"> km</small></b><span class="small muted">${plan.leaveHome != null ? 'leave ' + hhmm(plan.leaveHome) : '–'}</span></div>
      <div class="kpi"><span class="label">Calls</span><b class="num">${calls}</b><span class="small muted">done ${end ? hhmm(end) : '–'}</span></div>
    </div>
    ${plan.leaveHome != null ? `<p class="small muted num">${hhmm(plan.leaveHome)} Leave home</p>` : ''}
    <div class="blocks" id="rows" data-list="rows">${plan.rows.map((r, i) => block(r, i, 'rows')).join('') || '<div class="card empty">Nothing planned. Drag a suggestion here or add a task.</div>'}</div>
    <div class="row wrap"><button class="btn ghost grow" id="addTask">+ Add a task</button></div>
    <section class="section"><div class="row between"><h2>Other suggestions</h2><span class="small muted">Lower priority</span></div>
      <p class="small muted">Drag one into the day, or tap + to add it at the end.</p>
      <div class="blocks alts" id="alts" data-list="alts">${plan.alts.map((r, i) => block(r, i, 'alts')).join('') || '<div class="card empty small">No other suggestions.</div>'}</div>
    </section>
    <div class="row wrap"><button class="btn sm ghost" id="regen">Start over from the suggestion</button></div>
    <button class="btn primary big" id="confirm">${plan.confirmedAt ? 'Confirm changes' : isTomorrow ? 'Confirm plan' : 'Confirm this day'}</button>
    <p class="small muted">Times include estimated road travel at ${CONFIG.AVG_SPEED_KMH} km/h. Schools are open ${hhmm(SCHOOL_OPEN)}–${hhmm(SCHOOL_CLOSE)}; pink blocks are online meetings set by the programme team and can't be moved.</p>`}`;

  const $ = s => body.querySelector(s);
  $('#prevD').onclick = () => { const d = parseDay(V.day); d.setDate(d.getDate() - 1); V.day = dayKey(d); rerender(); };
  $('#nextD').onclick = () => { const d = parseDay(V.day); d.setDate(d.getDate() + 1); V.day = dayKey(d); rerender(); };
  if (plan.off) return;
  $('#confirm').onclick = async () => {
    plan.confirmedAt = Date.now(); await store.put('plans', plan); await reload(); rerender();
    toast('Plan confirmed. Your manager can see it.', 3500);
  };
  $('#regen').onclick = async () => { await store.del('plans', day); await reload(); const p = generatePlan(day); await store.put('plans', p); await reload(); rerender(); toast('Back to the suggested plan'); };
  $('#addTask').onclick = () => addTaskSheet(plan, save);

  body.querySelectorAll('[data-plus]').forEach(b => b.onclick = async () => { const r = plan.alts.splice(+b.dataset.plus, 1)[0]; delete r.alt; plan.rows.push(r); await save(); toast(`Added ${r.title}`); });
  body.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
    const i = +b.dataset.i, rows = plan.rows, act = b.dataset.act;
    if (act === 'up' && i > 0) [rows[i - 1], rows[i]] = [rows[i], rows[i - 1]];
    if (act === 'down' && i < rows.length - 1) [rows[i + 1], rows[i]] = [rows[i], rows[i + 1]];
    if (act === 'del') removeRow(plan, 'rows', i, save);
    if (act === 'auto') delete rows[i].fixed;
    if (act !== 'del') await save();
  });
  body.querySelectorAll('[data-time]').forEach(inp => inp.onchange = async () => { plan.rows[+inp.dataset.time].fixed = toMins(inp.value); await save(); });
  body.querySelectorAll('[data-dur]').forEach(inp => inp.onchange = async () => { plan.rows[+inp.dataset.dur].dur = Math.max(5, +inp.value || 30); await save(); });
  wireGestures(body, plan, save);
}

function removeRow(plan, list, i, save) {
  const r = plan[list].splice(i, 1)[0];
  if (list === 'rows') { r.alt = 'Removed from your day'; plan.alts.unshift(r); }
  save().then(() => undoToast(list === 'rows' ? `Removed ${r.title}. It's in other suggestions.` : `Dismissed ${r.title}`, async () => {
    const at = plan.alts.indexOf(r); if (at >= 0) plan.alts.splice(at, 1);
    delete r.alt; plan[list].splice(i, 0, r); await save();
  }));
}

function undoToast(msg, undo) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = document.createElement('div'); t.className = 'toast row'; t.setAttribute('role', 'status');
  t.innerHTML = `<span class="grow">${h(msg)}</span><button class="btn sm" style="min-height:30px">Undo</button>`;
  t.querySelector('button').onclick = () => { t.remove(); undo(); };
  document.body.appendChild(t); setTimeout(() => t.remove(), 5000);
}

function block(r, i, list) {
  const open = V.open.has(r.id) && list === 'rows', s = r.schoolId ? schoolById(r.schoolId) : null;
  const gap = list === 'rows' && r.travel ? `<div class="gap num">↓ ${r.travel} min · ${r.km.toFixed(1)} km</div>` : '';
  const flags = [r.late ? '<span class="pill bad">After 3 pm</span>' : '', r.overlap ? '<span class="pill bad">Overlaps</span>' : '', s && prizeDue(s) ? '<span class="pill mark">Prize</span>' : ''].join('');
  return `${gap}<div class="blk k-${r.kind}${r.visit ? ' v-' + r.visit : ''}${open ? ' open' : ''}" data-list="${list}" data-i="${i}">
    <div class="blk-main">
      ${r.locked ? '<span class="handle" aria-hidden="true">🔒</span>' : `<span class="handle" data-drag aria-label="Drag to move ${h(r.title)}" role="button">⠿</span>`}
      <button class="blk-head" data-swipe aria-expanded="${open}">
        ${list === 'rows' ? `<span class="t num">${hhmm(r.start)}</span>` : ''}
        <span class="grow"><b>${h(r.title)}</b><span class="small muted">${list === 'rows' ? `${hhmm(r.start)}–${hhmm(r.start + r.dur)} · ` : `${r.dur} min · `}${h(list === 'alts' && r.alt ? r.alt : r.sub || '')}</span></span>
        <span class="row">${flags}</span>
      </button>
      ${list === 'alts' ? `<button class="icon-btn" data-plus="${i}" aria-label="Add ${h(r.title)} to the day">+</button>` : ''}
    </div>
    ${open ? detail(r, i, s) : ''}
  </div>`;
}

function detail(r, i, s) {
  const st = s?.topStudent, pr = st?.prize;
  const prize = !st ? '' : prizeDue(s) ? `<span class="pill mark">Prize due</span> Reached level ${pr.level}: bring the certificate and notebook.`
    : pr.given && st.level < 12 ? `Prize given at level ${pr.level}. Next at level ${pr.level + 4} (${pr.level + 4 - st.level} to go).` : pr.given ? `Prize given at level ${pr.level}.` : `Next prize at level ${pr.level}.`;
  const trend = s?.hours ? (s.hours.week >= s.hours.prevWeek ? '▲' : '▼') : '';
  return `<div class="blk-body">
    ${s ? `<div class="facts">
      ${s.headTeacher ? `<div><span class="label">Head teacher</span><b>${h(s.headTeacher.name)}</b> · <a href="tel:${h(s.headTeacher.phone.replace(/\s/g, ''))}">${h(s.headTeacher.phone)}</a></div>` : ''}
      ${st ? `<div><span class="label">Top student</span><b>${h(st.name)}</b>, Class ${st.cls} · level ${st.level} of 12 · ${st.hours} h<br><span class="small">${prize}</span></div>` : ''}
      ${s.hours ? `<div><span class="label">PadhaiPal use</span>${s.students} students · ${s.hours.week} h this week ${trend} (last week ${s.hours.prevWeek} h) · ${s.hours.all} h all time</div>` : `<div><span class="label">Village</span>${h(tc(s.village || ''))}${s.block ? ' · ' + h(s.block) + ' block' : ''}</div>`}
      ${r.why?.length ? `<div><span class="label">Why this school</span>${h(r.why.join(' · '))}</div>` : ''}
    </div>` : ''}
    ${r.tasks?.length ? `<div><span class="label">Tasks</span><ul class="tasks">${r.tasks.map(t => `<li>${h(t)}</li>`).join('')}</ul></div>` : ''}
    ${r.link ? `<a href="${h(r.link)}" target="_blank" rel="noopener">Meeting link</a>` : ''}
    ${r.lat != null ? `<a class="small" href="https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lon}" target="_blank" rel="noopener">Directions in Google Maps</a>` : ''}
    ${r.locked ? '<p class="small muted">Set by the programme team. It can\'t be moved.</p>' : `
    <div class="row wrap">
      <label class="field" style="width:120px"><span class="small">Start</span><input type="time" value="${hhmm(r.start)}" data-time="${i}"></label>
      <label class="field" style="width:110px"><span class="small">Minutes</span><input type="number" min="5" step="5" value="${r.dur}" data-dur="${i}"></label>
    </div>
    <div class="row wrap">
      <button class="btn sm ghost" data-act="up" data-i="${i}">Move up</button><button class="btn sm ghost" data-act="down" data-i="${i}">Move down</button>
      ${r.fixed != null ? `<button class="btn sm ghost" data-act="auto" data-i="${i}">Auto time</button>` : ''}
      <button class="btn sm danger" data-act="del" data-i="${i}">Remove</button>
    </div>`}
  </div>`;
}

/* ---------------- Drag (handle) and swipe (block) ---------------- */
function wireGestures(body, plan, save) {
  body.querySelectorAll('[data-drag]').forEach(hd => hd.addEventListener('pointerdown', e => startDrag(e, hd.closest('.blk'), body, plan, save)));
  body.querySelectorAll('[data-swipe]').forEach(head => {
    const el = head.closest('.blk'); let x0, y0, dx = 0, mode = null, id;
    head.addEventListener('pointerdown', e => { if (e.button) return; x0 = e.clientX; y0 = e.clientY; dx = 0; mode = 'maybe'; id = e.pointerId; });
    head.addEventListener('pointermove', e => {
      if (!mode || e.pointerId !== id) return;
      const mx = e.clientX - x0, my = e.clientY - y0;
      if (mode === 'maybe' && Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my) * 1.3 && !el.classList.contains('k-meet')) { mode = 'swipe'; head.setPointerCapture(id); }
      else if (mode === 'maybe' && Math.abs(my) > 10) mode = null;
      if (mode === 'swipe') { dx = mx; el.style.transform = `translateX(${dx}px)`; el.style.opacity = String(1 - Math.min(0.7, Math.abs(dx) / el.offsetWidth)); }
    });
    const end = () => {
      if (mode === 'swipe') {
        head._swiped = true;
        if (Math.abs(dx) > el.offsetWidth * 0.35) {
          el.style.transition = 'transform .18s ease-in, opacity .18s'; el.style.transform = `translateX(${Math.sign(dx) * el.offsetWidth * 1.1}px)`; el.style.opacity = '0';
          setTimeout(() => removeRow(plan, el.dataset.list, +el.dataset.i, save), 170);
        } else { el.style.transition = 'transform .15s'; el.style.transform = ''; el.style.opacity = ''; setTimeout(() => { el.style.transition = ''; }, 160); }
      }
      mode = null;
    };
    head.addEventListener('pointerup', end); head.addEventListener('pointercancel', () => { if (mode === 'swipe') { el.style.transform = ''; el.style.opacity = ''; } mode = null; });
    head.addEventListener('click', () => {
      if (head._swiped) { head._swiped = false; return; }
      if (el.dataset.list !== 'rows') return;
      const r = plan.rows[+el.dataset.i]; V.open.has(r.id) ? V.open.delete(r.id) : V.open.add(r.id); rerender();
    });
  });
}

function startDrag(e, el, body, plan, save) {
  if (e.button) return; e.preventDefault();
  const from = el.dataset.list, idx = +el.dataset.i, rect = el.getBoundingClientRect(), offY = e.clientY - rect.top;
  const ghost = el.cloneNode(true); ghost.classList.add('ghost');
  Object.assign(ghost.style, { position: 'fixed', left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', zIndex: 40, pointerEvents: 'none' });
  document.body.appendChild(ghost); el.classList.add('dragging');
  const line = document.createElement('div'); line.className = 'drop-line';
  let target = null; // { list, before }
  const lists = ['rows', 'alts'].map(k => body.querySelector('#' + k));
  const move = ev => {
    ghost.style.top = (ev.clientY - offY) + 'px';
    if (ev.clientY < 90) scrollBy(0, -12); else if (ev.clientY > innerHeight - 130) scrollBy(0, 12);
    const over = lists.find(l => { const b = l.getBoundingClientRect(); return ev.clientY >= b.top - 30 && ev.clientY <= b.bottom + 30; });
    if (!over) { line.remove(); target = null; return; }
    const items = [...over.querySelectorAll(':scope > .blk')].filter(b => b !== el && !b.classList.contains('k-meet'));
    const before = items.find(b => { const r = b.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
    target = { list: over.dataset.list, before: before ? +before.dataset.i : null };
    before ? over.insertBefore(line, before.previousElementSibling?.classList.contains('gap') ? before.previousElementSibling : before) : over.appendChild(line);
  };
  const up = async () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    ghost.remove(); line.remove(); el.classList.remove('dragging');
    if (!target) return;
    const item = plan[from][idx];
    let at = target.before == null ? plan[target.list].length : target.before;
    if (target.list === from && at > idx) at--;
    plan[from].splice(idx, 1);
    if (target.list === 'rows') { delete item.alt; delete item.fixed; } else item.alt ??= 'Moved out of your day';
    plan[target.list].splice(at, 0, item);
    await save();
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}

/* ---------------- Add a task ---------------- */
async function addTaskSheet(plan, save) {
  const inPlan = new Set(plan.rows.map(r => r.schoolId));
  const mine = S.schools.filter(s => !inPlan.has(s.id)).map(s => ({ s, p: priority(s, plan.id) })).sort((a, b) => b.p.score - a.p.score);
  const sh = sheet(`<h2>Add a task</h2>
    <div class="seg"><button class="on" data-t="school">School visit</button><button data-t="call">Calls</button><button data-t="other">Other task</button></div>
    <div id="tbody"></div>`);
  const add = async row => { plan.rows.push(row); sh.close(); await save(); toast(`Added ${row.title}`); };
  const show = t => {
    sh.el.querySelectorAll('[data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === t));
    const tb = sh.el.querySelector('#tbody');
    if (t === 'school') {
      tb.innerHTML = `<p class="label">Your schools, most due first</p><div class="list">${mine.map((x, i) => `<button class="folder" data-i="${i}"><span class="grow"><b>${h(tc(x.s.name))}</b><br><span class="small muted">${h(x.p.why.join(' · '))}</span></span><span class="muted">Add</span></button>`).join('')}</div>`;
      tb.querySelectorAll('[data-i]').forEach(b => b.onclick = () => add(schoolRow(mine[+b.dataset.i].s, plan.id)));
    } else if (t === 'call') {
      const called = new Set(S.calls.map(c => c.contactId));
      tb.innerHTML = `<p class="small muted">Pick who to call. Teachers are easiest to reach after 3 pm, parents in the evening.</p>
        <div class="list">${S.contacts.contacts.map(c => `<label class="folder"><input type="checkbox" value="${c.id}" ${called.has(c.id) ? '' : 'checked'} style="width:20px;height:20px;accent-color:var(--accent)"><span class="grow"><b>${h(c.name)}</b><br><span class="small muted">${h(S.contacts.categories.find(k => k.id === c.cat)?.label)} · ${h(tc(c.school))}</span></span></label>`).join('')}</div>
        <button class="btn primary" id="ok">Add call block</button>`;
      tb.querySelector('#ok').onclick = () => { const ids = [...tb.querySelectorAll('input:checked')].map(i => i.value); if (ids.length) add(callRow(S.contacts.contacts.filter(c => ids.includes(c.id)))); };
    } else {
      tb.innerHTML = `<label class="field"><span>What</span><input type="text" id="what" placeholder="e.g. Collect prize certificates from the block office"></label>
        <label class="field"><span>Minutes</span><input type="number" id="mins" value="30" min="5" step="5"></label><button class="btn primary" id="ok">Add</button>`;
      tb.querySelector('#ok').onclick = () => { const w = tb.querySelector('#what').value.trim(); if (w) add({ id: uid(), kind: 'admin', dur: Math.max(5, +tb.querySelector('#mins').value || 30), title: w, sub: 'Added by you', tasks: [] }); };
    }
  };
  sh.el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => show(b.dataset.t));
  show('school');
}

/* ---------------- Week ---------------- */
const H0 = 8, H1 = 19, PX = 40;
async function renderWeek(body) {
  const ws = weekStart(); ws.setDate(ws.getDate() + 7 * V.week);
  const days = [...Array(6)].map((_, i) => { const d = new Date(ws); d.setDate(d.getDate() + i); return dayKey(d); });
  const today = dayKey();
  for (const d of days) if (d > today && !planFor(d)) await ensurePlan(d);
  if (S.tab !== 'plan' || V.mode !== 'week') return;
  const nowM = new Date().getHours() * 60 + new Date().getMinutes();
  const col = d => {
    const ev = [];
    if (onLeave(d)) ev.push({ start: H0 * 60, dur: (H1 - H0) * 60, title: 'Leave', kind: 'leave' });
    else {
      if (d <= today) {
        const recs = S.visits.filter(v => v.day === d);
        recs.forEach((v, i) => { if (v.kind === 'end') return; const a = new Date(v.ts), st = a.getHours() * 60 + a.getMinutes();
          const nx = recs[i + 1]; const en = nx ? new Date(nx.ts).getHours() * 60 + new Date(nx.ts).getMinutes() : (d === today ? nowM : st + 60);
          ev.push({ start: st, dur: Math.max(20, en - st), title: v.place?.type === 'school' ? tc(v.place.name).replace(/^P\.s\. /, '') : v.place?.name, kind: 'done' }); });
      }
      const p = planFor(d);
      if (p && d >= today) for (const r of p.rows) if (r.kind !== 'meet' && (d > today || r.start > nowM)) ev.push({ start: r.start, dur: r.dur, title: r.title.replace(/^P\.s\. /, ''), kind: r.kind });
      for (const m of meetingsOn(d)) ev.push({ start: toMins(m.start), dur: toMins(m.end) - toMins(m.start), title: m.title, kind: 'meet' });
    }
    return ev;
  };
  const y = m => (m - H0 * 60) / 60 * PX;
  body.innerHTML = `
    <div class="row between"><button class="icon-btn" id="pw" aria-label="Previous week">‹</button>
      <div style="text-align:center"><h1 style="font-size:1.25rem">${V.week === 0 ? 'This week' : V.week === 1 ? 'Next week' : V.week === -1 ? 'Last week' : 'Week of ' + fmtDay(ws)}</h1><span class="small muted">${fmtDay(ws)} – ${fmtDay(parseDay(days[5]))}</span></div>
      <button class="icon-btn" id="nw" aria-label="Next week">›</button></div>
    <div class="cal" style="--rows:${H1 - H0};--px:${PX}px">
      <div class="cal-hours">${[...Array(H1 - H0)].map((_, i) => `<span style="top:${i * PX}px">${H0 + i}</span>`).join('')}</div>
      ${days.map(d => `<div class="cal-col${d === today ? ' today' : ''}">
        <button class="cal-day" data-day="${d}"><span>${parseDay(d).toLocaleDateString('en-IN', { weekday: 'short' })}</span><b>${parseDay(d).getDate()}</b></button>
        <div class="cal-body">${d === today ? `<i class="cal-now" style="top:${y(nowM)}px"></i>` : ''}${col(d).map(e => `<button class="cal-ev e-${e.kind}" data-day="${d}" style="top:${y(e.start)}px;height:${Math.max(16, e.dur / 60 * PX - 2)}px" title="${h(e.title)} ${hhmm(e.start)}–${hhmm(e.start + e.dur)}">${h(e.title)}</button>`).join('')}</div>
      </div>`).join('')}
    </div>
    <div class="row wrap small muted legend"><span><i class="e-school"></i>School</span><span><i class="e-call"></i>Calls</span><span><i class="e-meet"></i>Meeting</span><span><i class="e-done"></i>Done</span><span><i class="e-leave"></i>Leave</span></div>
    <p class="small muted">Tap a day to open and change its plan.</p>`;
  body.querySelector('#pw').onclick = () => { V.week--; rerender(); };
  body.querySelector('#nw').onclick = () => { V.week++; rerender(); };
  body.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { if (b.dataset.day < today) return toast('That day has passed. Its stops are in Travel.'); V.day = b.dataset.day; V.mode = 'day'; rerender(); });
}
