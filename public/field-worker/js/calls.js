/* TEMPORARY(field-worker): part of the temporary worker dashboard. Remove with public/field-worker.
   Call lists. Each person has an "Open WhatsApp" button: tapping it opens their chat and saves a click
   (who and when). That is all that is recorded: WhatsApp opening is not proof that a call happened, and
   nothing about the call itself (no notes, no transcript) is kept. The question guide is Tom's call
   framework (data/framework.json), fixed text. */
import { store, uid, fmtDay, fmtTime } from './lib.js';
import { S, reload, h, tc, rerender, toast } from './ui.js';
import { LANG } from './i18n.js';

const DAY = 864e5, WEEK = 7 * DAY;
let seg = null, filter = '';

/** Clicks on this person, newest first. */
const clicksOn = id => S.calls.filter(k => k.contactId === id);

/* After a click the person waits until the day after tomorrow; at most 2 clicks in 7 days.
   { state: 'new' | 'tried' | 'wait', until? } (plan.js offers 'new' and 'tried' for calls). */
export function callState(c) {
  const ks = clicksOn(c.id), now = Date.now();
  if (ks[0]) {
    const until = new Date(ks[0].ts); until.setHours(0, 0, 0, 0); until.setDate(until.getDate() + 2);
    if (now < until.getTime()) return { state: 'wait', until: until.getTime(), clicks: ks };
  }
  const week = ks.filter(k => now - k.ts < WEEK);
  if (week.length >= 2) return { state: 'wait', until: week[1].ts + WEEK, clicks: ks };
  return { state: ks.length ? 'tried' : 'new', clicks: ks };
}

export const waLink = phone => `https://wa.me/${String(phone).replace(/\D/g, '')}`;

/* The guide's lines can hold {minutes}, {used}, {referred}, {child} and {news}; lines with {news} are
   dropped when there is no news. */
function fillTree(tree, c) {
  if (!tree) return tree;
  const news = (LANG === 'hi' ? S.framework?.news_hi : '') || S.framework?.news || '';
  const v = { minutes: String(c.stats.minutes), used: String(c.stats.used), referred: String(c.stats.referred),
    child: c.child || (LANG === 'hi' ? 'बच्चे' : 'your child'), news };
  const fill = x => typeof x === 'string' ? x.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m)
    : Array.isArray(x) ? x.filter(y => news || !JSON.stringify(y).includes('{news}')).map(fill)
    : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, fill(y)])) : x;
  return fill(tree);
}
function guide(c) {
  const tree = fillTree(S.framework?.trees?.[c.cat], c);
  if (!tree) return '';
  const points = (tree.points || []).flat().filter(Boolean);
  const then = tree.labels.length === 1
    ? `<p class="small" style="margin:4px 0"><b>Then ask:</b> ${tree.boxes[0].slice(1).map(x => h(x.replace(/^Q\d+ /, ''))).join(' · ')}</p>`
    : tree.boxes.map((b, i) => `<p class="small" style="margin:4px 0"><b>If ${h(tree.labels[i].toLowerCase())}:</b> ${b.slice(1).map(x => h(x.replace(/^Q\d+ /, ''))).join(' · ')}</p>`).join('');
  return `<details class="card small" style="margin-top:8px"><summary><b>Question guide</b></summary>
    <p style="margin:6px 0 4px"><b>Open with:</b> ${h(tree.start[1])} ${h(tree.start[2])}</p>${then}
    ${points.length ? `<p style="margin:4px 0"><b>Mention:</b> ${points.map(h).join(' · ')}</p>` : ''}
    <p style="margin:4px 0"><b>End with:</b> ${h(tree.final[1])}</p></details>`;
}

function lastLabel(c) {
  const k = clicksOn(c.id)[0];
  return k ? `Opened WhatsApp ${fmtDay(k.ts)}, ${fmtTime(k.ts)}` : 'Not contacted from this app yet';
}
function details(c) {
  return `<div class="small muted">${h(c.role)} · ${c.school ? h(tc(c.school)) : 'School not known'}${c.block ? ' · ' + h(tc(c.block)) : ''}</div>
    <div class="small num" style="margin-top:4px">+${h(c.phone)}</div>
    <div class="small" style="margin-top:4px">${h(c.signal)}</div>
    <div class="small muted" style="margin-top:4px">${c.lastActive ? 'Last used ' + fmtDay(new Date(c.lastActive + 'T12:00').getTime()) : 'No use yet'}${c.teacherName ? ' · Teacher: ' + h(c.teacherName) : ''}${c.joinedAt ? ' · Joined ' + fmtDay(new Date(c.joinedAt).getTime()) : ''}</div>`;
}
const openBtn = (c, big) => `<a class="btn ${big ? 'big' : 'sm'}" data-open="${h(c.id)}" href="${waLink(c.phone)}" target="_blank" rel="noopener" style="background:#25D366;color:#fff;border-color:#25D366">💬 Open WhatsApp</a>`;

export function renderCalls(main) {
  const cats = S.contacts.categories; seg ??= cats[0]?.id;
  const cat = cats.find(c => c.id === seg);
  const q = filter.trim().toLowerCase();
  const match = c => !q || [c.name, c.phone, c.school].some(x => String(x || '').toLowerCase().includes(q));
  const all = S.contacts.contacts.filter(c => c.cat === seg && match(c));
  const due = c => callState(c).state !== 'wait';
  // Longest since the last click first; never clicked at the top.
  const todo = all.filter(due).sort((a, b) => (clicksOn(a.id)[0]?.ts || 0) - (clicksOn(b.id)[0]?.ts || 0));
  const waiting = all.filter(c => !due(c));
  const left = id => S.contacts.contacts.filter(c => c.cat === id && due(c)).length;
  const next = todo[0];
  const row = c => `<div class="item"><div class="grow"><b>${h(c.name)}</b>${details(c)}
      <div class="small muted" style="margin-top:4px">${h(lastLabel(c))}${callState(c).until ? ' · back on the list ' + fmtDay(callState(c).until) : ''}</div></div>
      <div style="display:grid;gap:6px;justify-items:end">${openBtn(c)}</div></div>`;

  main.innerHTML = `
    <div><span class="label">Call list</span><h1>People to call</h1></div>
    ${!S.block ? '<div class="banner"><span>Pick your block first.</span><button class="btn sm" data-go="settings">Pick block</button></div>' : ''}
    ${S.loadError ? `<div class="banner"><span>${h(S.loadError)}</span><button class="btn sm ghost" id="retry">Try again</button></div>` : ''}
    <div class="seg" role="tablist">${cats.map(c => `<button class="${c.id === seg ? 'on' : ''}" data-seg="${c.id}">${h(c.label)} <span class="num">${left(c.id)}</span></button>`).join('')}</div>
    <p class="small muted">${h(cat?.hint || '')}</p>
    <label class="field"><span>Find someone</span><input type="search" id="find" value="${h(filter)}" placeholder="Name, number or school" autocomplete="off"></label>
    <div class="row between" style="margin-top:6px"><h2 style="margin:0">Today</h2><span class="small muted">${todo.length ? `${todo.length} to call` : ''}</span></div>
    ${next ? `<section class="card section" style="border:2px solid var(--accent)"><span class="label">Next up</span>
      <h2 style="margin:2px 0">${h(next.name)}</h2>${details(next)}
      <div class="small" style="margin-top:6px"><b>${h(lastLabel(next))}</b></div>
      ${guide(next)}
      <div class="row wrap" style="margin-top:10px">${openBtn(next, true)}</div>
      <p class="small muted">Opens their WhatsApp chat. Tap the call button there. We only note that you opened it.</p></section>`
      : `<p class="empty">${S.block && !S.loadError ? (waiting.length ? 'Done for today: everyone on this list was contacted recently.' : 'No one on this list.') : ''}</p>`}
    ${todo.length > 1 ? `<section class="section"><h2>Then</h2><div class="list">${todo.slice(1).map(row).join('')}</div></section>` : ''}
    ${waiting.length ? `<details class="card section"><summary><b>Contacted recently</b> <span class="small muted">${waiting.length} · back 2 days after you open WhatsApp, at most twice a week</span></summary><div class="list" style="margin-top:8px">${waiting.map(row).join('')}</div></details>` : ''}
    ${S.contacts.live?.asOf ? `<p class="small muted">Minutes counted up to the end of ${fmtDay(new Date(S.contacts.live.asOf + 'T12:00').getTime() - DAY)}. WhatsApp opens are saved for your manager.</p>` : ''}`;

  main.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => { seg = b.dataset.seg; rerender(); });
  main.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { S.tab = b.dataset.go; rerender(); });
  main.querySelector('#retry')?.addEventListener('click', () => window.dispatchEvent(new Event('fw:reload-block')));
  const find = main.querySelector('#find');
  find.oninput = () => { filter = find.value; const pos = find.selectionStart; rerender(); const f = document.getElementById('find'); f?.focus(); f?.setSelectionRange(pos, pos); };
  // The link opens WhatsApp itself (no preventDefault); this only notes the click.
  main.querySelectorAll('[data-open]').forEach(a => a.addEventListener('click', () => {
    const c = S.contacts.contacts.find(x => x.id === a.dataset.open); if (!c) return;
    store.put('calls', { id: uid(), ts: Date.now(), contactId: c.id, list: c.cat })
      .then(reload).then(() => { toast('Noted: WhatsApp opened'); rerender(); });
  }));
}
