/* TEMPORARY(field-worker): part of the temporary worker dashboard (Tom's prototype, adapted).
   Remove when that feature is removed: delete public/field-worker and src/app/field-worker. */
import { CONFIG } from './config.js';
import { store, uid, schoolsNear, currentPosition, startPings, roadDistance, flushSync, shrinkImage, blobUrl, sendRecord, ME,
  dayKey, parseDay, weekStart, claimDeadline, fmtTime, fmtDay, fmtHM, rupees, metres } from './lib.js';
import { S, reload, h, tc, setRerender, toast, sheet, dayRecords, lastRecord, isClockedIn, currentStop, minutesWorked,
  placeName, folderOf, meetingsOn, icons } from './ui.js';
import { renderPlan, openPlan } from './plan.js';
import { renderCalls } from './calls.js';
import { loadBlock, setBlock, searchBlocks, loadDecisions, decisionFor } from './contacts.js';
import { startI18n, isHi, setLang } from './i18n.js';

const main = document.getElementById('main');
const TABS = [['today', 'Today'], ['plan', 'Plan'], ['calls', 'Calls'], ['travel', 'Travel'], ['leave', 'Time'], ['photos', 'Photos'], ['settings', 'Settings']];
const ui = { week: 0, folder: null };

/* ---------------- Shell ---------------- */
function render() {
  document.getElementById('tabs').innerHTML = TABS.map(([id, label]) =>
    `<button class="tab ${S.tab === id ? 'on' : ''}" data-tab="${id}" aria-current="${S.tab === id ? 'page' : 'false'}">${icons[id]}<span>${label}</span>${id === 'plan' && planNeedsConfirm() ? '<i class="dot"></i>' : ''}</button>`).join('');
  document.getElementById('statusDot').className = isClockedIn() ? 'on' : '';
  document.getElementById('topRight').innerHTML = (S.sim ? '<span class="pill mark">Simulated location</span>' : '')
    + `<button class="btn sm ghost" id="blockBtn" title="Change block">${S.block ? 'Block: ' + h(tc(S.block.name)) + ' · Change' : 'Pick block'}</button>`
    + `<button class="btn sm ghost" id="langBtn" data-raw aria-label="${isHi() ? 'Switch to English' : 'हिंदी में देखें'}">${isHi() ? 'English' : 'हिंदी'}</button>`;
  document.getElementById('langBtn').onclick = () => setLang(isHi() ? 'en' : 'hi');
  document.getElementById('blockBtn').onclick = () => blockPicker();
  const views = { today: renderToday, travel: renderTravel, plan: () => renderPlan(main), calls: () => renderCalls(main),
    leave: () => renderLeave(main), photos: () => renderPhotos(main), settings: () => renderSettings(main) };
  views[S.tab]();
}
setRerender(render);
document.getElementById('tabs').addEventListener('click', e => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  S.tab = b.dataset.tab; window.scrollTo(0, 0); render();
});
addEventListener('scroll', () => document.getElementById('top').classList.toggle('scrolled', scrollY > 4), { passive: true });

function planNeedsConfirm() {
  const now = new Date(); if (now.getHours() < CONFIG.PLAN_OPENS_HOUR || now.getHours() >= CONFIG.PLAN_CONFIRM_BY_HOUR) return false;
  const t = new Date(now); t.setDate(t.getDate() + 1);
  return !S.plans.find(p => p.id === dayKey(t) && p.confirmedAt);
}

/* ---------------- Today ---------------- */
function renderToday() {
  const today = dayKey(); const recs = dayRecords(today); const stop = currentStop();
  const mins = minutesWorked(today);
  const weekMins = [...Array(7)].reduce((a, _, i) => { const d = new Date(weekStart()); d.setDate(d.getDate() + i); return a + minutesWorked(dayKey(d)); }, 0);
  const folder = folderOf(stop); const here = S.photos.filter(p => p.folderId === folder.id).slice(0, 8);
  const todaysPlan = S.plans.find(p => p.id === today && p.confirmedAt);
  const nowM = new Date().getHours() * 60 + new Date().getMinutes();
  const upcoming = [
    ...(todaysPlan ? todaysPlan.rows.filter(r => r.kind !== 'meet').map(r => ({ start: r.start, title: r.title, kind: r.kind })) : []),
    ...meetingsOn(today).map(m => ({ start: +m.start.slice(0, 2) * 60 + +m.start.slice(3), title: m.title, kind: 'meet', link: m.link })),
  ].sort((a, b) => a.start - b.start).filter(r => r.start + 60 >= nowM).slice(0, 4);

  main.innerHTML = `
    ${!S.block ? `<div class="banner"><span>Pick your block to load your schools and call lists.</span><button class="btn sm" id="pickBlock">Pick block</button></div>` : ''}
    ${S.loadError ? `<div class="banner"><span>${h(S.loadError)}</span></div>` : ''}
    ${planNeedsConfirm() ? `<div class="banner"><span>Confirm tomorrow's plan by 9 pm.</span><button class="btn sm" id="reviewDay">Plan</button></div>` : ''}
    <section class="hero" aria-label="Today">
      <div class="row between"><span class="label">${fmtDay(Date.now())}</span><span class="small muted">This week <span class="num">${fmtHM(weekMins)}</span></span></div>
      <div><div class="hours">${Math.floor(mins / 60)}<small>h</small> ${String(Math.floor(mins % 60)).padStart(2, '0')}<small>m</small></div><p class="muted small" style="margin-top:6px">worked today</p></div>
      ${dayline(today)}
      ${stop ? `<div class="here">${icons.pin}<div class="grow"><b>${h(placeName(stop))}</b><span class="small muted">Clocked in at ${fmtTime(stop.ts)}${stop.dist ? ` · ${stop.dist.km.toFixed(1)} km from ${stop.from === 'home' ? 'home' : 'last stop'}` : ''}</span></div></div>` : ''}
      <button class="btn primary big" id="clockIn">${icons.pin}${stop ? 'Clock in at a new place' : 'Clock in'}</button>
      <div class="row">
        <label class="btn grow" for="snap">${icons.camera}Take photo</label>
        <input id="snap" type="file" accept="image/*" capture="environment" hidden>
        ${stop ? '<button class="btn ghost grow" id="endDay">End day</button>' : ''}
      </div>
    </section>

    ${upcoming.length ? `<section class="section"><h2>Coming up</h2><div class="list">${upcoming.map(u => `
      <div class="item"><span class="t">${String(Math.floor(u.start / 60)).padStart(2, '0')}:${String(u.start % 60).padStart(2, '0')}</span>
      <div class="grow"><span class="kind ${u.kind}"></span>${h(u.title)}${u.link ? ` · <a href="${h(u.link)}" target="_blank" rel="noopener">Join</a>` : ''}</div></div>`).join('')}</div></section>` : ''}

    <section class="section">
      <div class="row between"><h2>Stops today</h2>${recs.length ? `<span class="small muted num">${recs.reduce((a, v) => a + (v.dist?.km || 0), 0).toFixed(1)} km</span>` : ''}</div>
      ${recs.length ? `<div class="list">${recs.map(stopItem).join('')}</div>` : `<div class="card empty">No stops yet. Clock in when you reach your first school.</div>`}
    </section>

    <section class="section">
      <div class="row between"><h2>Photos · ${h(folder.name)}</h2><button class="btn sm ghost" data-go="photos">All folders</button></div>
      ${here.length ? `<div class="thumbs">${here.map(p => `<img src="${blobUrl(p.id, p.blob)}" alt="Photo at ${h(p.folderName)}, ${fmtTime(p.ts)}" loading="lazy">`).join('')}</div>`
        : `<div class="card empty">Photos you take here are saved in the ${h(folder.name)} folder.</div>`}
      <p class="small muted">Photos stay on this phone only. They are not uploaded. Clearing your browser data deletes them.</p>
    </section>`;

  main.querySelector('#clockIn').onclick = clockInFlow;
  main.querySelector('#endDay')?.addEventListener('click', endDayFlow);
  main.querySelector('#reviewDay')?.addEventListener('click', reviewThenPlan);
  main.querySelector('#pickBlock')?.addEventListener('click', () => blockPicker());
  main.querySelector('#snap').onchange = e => savePhoto(e.target.files[0], 'site');
  main.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { S.tab = b.dataset.go; ui.folder = null; window.scrollTo(0, 0); render(); });
}

function stopItem(v) {
  if (v.kind === 'end') return `<div class="item"><span class="t">${fmtTime(v.ts)}</span><div class="grow muted">Day ended${v.dist ? ` · ${v.dist.km.toFixed(1)} km home` : ''}</div></div>`;
  return `<div class="item"><span class="t">${fmtTime(v.ts)}</span><div class="grow"><div>${h(placeName(v))}</div>
    <div class="small muted">${v.place.type === 'school' ? `UDISE ${h(v.place.code || '')} · ${h(tc(v.place.block))}` : 'Not a listed school'}</div></div>
    ${v.dist ? `<span class="pill" title="Estimated road distance">+${v.dist.km.toFixed(1)} km</span>` : ''}</div>`;
}

/** Travel row: from -> to, with the leg distance. */
function legItem(v, prev) {
  const from = prev ? (prev.kind === 'end' ? 'Home' : placeName(prev)) : (v.from === 'home' ? 'Home' : 'Start');
  const to = v.kind === 'end' ? 'Home' : placeName(v);
  return `<div class="item"><span class="t">${fmtTime(v.ts)}</span><div class="grow"><div><span class="muted">${h(from)}</span> → <b>${h(to)}</b></div>
    <div class="small muted">${v.kind === 'end' ? 'End of day' : v.place.type === 'school' ? `UDISE ${h(v.place.code || '')}` : 'Not a listed school'}</div></div>
    ${v.dist ? `<span class="pill">${v.dist.km.toFixed(1)} km (est.)</span>` : ''}</div>`;
}

/** Bar from 7:00 to 20:00 showing worked sessions and the current time. */
function dayline(day) {
  const s0 = 7 * 60, s1 = 20 * 60, pct = m => Math.max(0, Math.min(100, (m - s0) / (s1 - s0) * 100));
  const mOf = t => new Date(t).getHours() * 60 + new Date(t).getMinutes();
  const segs = []; let start = null;
  for (const v of dayRecords(day)) {
    if (v.kind === 'end') { if (start != null) segs.push([start, mOf(v.ts)]); start = null; } else if (start == null) start = mOf(v.ts);
  }
  const now = mOf(Date.now()); if (start != null) segs.push([start, now]);
  return `<div><div class="dayline" aria-hidden="true">${segs.map(([a, b]) => `<span style="left:${pct(a)}%;width:${Math.max(1, pct(b) - pct(a))}%"></span>`).join('')}<em style="left:${pct(now)}%"></em></div>
    <div class="row between small muted num" style="margin-top:4px"><span>07:00</span><span>13:30</span><span>20:00</span></div></div>`;
}

/* ---------- Clock-in flow ---------- */
async function clockInFlow() {
  const sh = sheet(`<h2>Clock in</h2><p class="muted">Finding your location…</p>`);
  let pos;
  try { pos = await currentPosition(); } catch (e) {
    sh.set(`<h2>Location needed</h2><p>${h(e.message)}</p><p class="small muted">Allow location for this site in your browser, then try again.</p><button class="btn" data-close>Close</button>`);
    sh.el.querySelector('[data-close]').onclick = sh.close; return;
  }
  let matches = [];
  try { matches = await schoolsNear(pos, CONFIG.MATCH_RADIUS_M); } catch { /* school list unavailable offline */ }
  const nearest = matches.length ? null : (await schoolsNear(pos, 3000).catch(() => []))[0];
  let chosen = null;

  const showMatches = () => {
    sh.set(`<h2>You're at a school</h2>
      <p class="small muted">Tick the school to confirm. Location accurate to ±${pos.acc} m.</p>
      <div class="section">${matches.map((s, i) => `<label class="check" data-i="${i}"><input type="checkbox" aria-label="Confirm ${h(tc(s.name))}">
        <div class="grow"><b>${h(tc(s.name))}</b><div class="small muted">${Math.round(s.m)} m away · ${h(tc(s.block))} · UDISE ${h(s.code)}</div></div></label>`).join('')}</div>
      <button class="btn primary big" id="go" disabled>Clock in</button>
      <button class="btn ghost" id="else">I'm somewhere else</button>`);
    const boxes = [...sh.el.querySelectorAll('.check')];
    boxes.forEach(b => b.querySelector('input').onchange = e => {
      boxes.forEach(o => { if (o !== b) o.querySelector('input').checked = false; o.classList.toggle('on', o.querySelector('input').checked); });
      chosen = e.target.checked ? matches[+b.dataset.i] : null; sh.el.querySelector('#go').disabled = !chosen;
    });
    sh.el.querySelector('#else').onclick = showOther;
    sh.el.querySelector('#go').onclick = async () => {
      sh.el.querySelector('#go').disabled = true;
      await saveClockIn(pos, { type: 'school', id: chosen.id, code: chosen.code, name: chosen.name, block: chosen.block, district: chosen.district, lat: chosen.lat, lon: chosen.lon, m: Math.round(chosen.m) });
      sh.close();
    };
  };
  const showOther = () => {
    sh.set(`<h2>Where are you?</h2>
      <p class="small muted">${matches.length ? 'Not at the listed school? Tell us where you are.' : `No school is listed within ${CONFIG.MATCH_RADIUS_M} m of you.`}${nearest ? ` Nearest listed school: ${h(tc(nearest.name))}, ${Math.round(nearest.m)} m away.` : ''}</p>
      <label class="field"><span>Place name</span><input type="text" id="placeName" placeholder="e.g. Block Resource Centre, Kakori" autocomplete="off"></label>
      <button class="btn primary big" id="go" disabled>Clock in</button>
      ${matches.length ? '<button class="btn ghost" id="back">Back to school match</button>' : ''}`);
    const name = sh.el.querySelector('#placeName'), go = sh.el.querySelector('#go');
    const check = () => { go.disabled = !name.value.trim(); };
    name.oninput = check;
    sh.el.querySelector('#back')?.addEventListener('click', showMatches);
    go.onclick = async () => { go.disabled = true; await saveClockIn(pos, { type: 'other', name: name.value.trim() }); sh.close(); };
  };
  matches.length ? showMatches() : showOther();
}

async function saveClockIn(pos, place) {
  const today = dayKey(); const prev = [...dayRecords(today)].reverse().find(v => v.kind !== 'end');
  const from = prev ? { lat: prev.lat, lon: prev.lon } : S.home;
  const dist = from ? await roadDistance(from, pos) : null;
  const v = { id: uid(), ts: Date.now(), day: today, kind: 'in', lat: pos.lat, lon: pos.lon, acc: pos.acc, sim: !!pos.simulated, place, dist, from: prev ? 'prev' : (S.home ? 'home' : null) };
  await store.put('visits', v); await reload(); render();
  toast(`Clocked in at ${placeName(v)}`);
}

/** Open the next working day's plan (Monday's on a Saturday). */
function reviewThenPlan() {
  const d = new Date(); do d.setDate(d.getDate() + 1); while (d.getDay() === 0);
  openPlan(dayKey(d)); S.tab = 'plan'; window.scrollTo(0, 0); render();
}

function endDayFlow() {
  const mins = minutesWorked(dayKey());
  const sh = sheet(`<h2>End your day?</h2><p>You've worked <b class="num">${fmtHM(mins)}</b> today.${S.home ? ' The distance home will be added to your claim.' : ''}</p>
    <button class="btn primary big" id="go">End day at ${fmtTime(Date.now())}</button><button class="btn ghost" data-close>Keep working</button>`);
  sh.el.querySelector('#go').onclick = async () => {
    const last = lastRecord(); let pos = { lat: last.lat, lon: last.lon };
    try { pos = await currentPosition(); } catch { /* use last stop */ }
    const dist = S.home ? await roadDistance(pos, S.home) : null;
    await store.put('visits', { id: uid(), ts: Date.now(), day: dayKey(), kind: 'end', lat: pos.lat, lon: pos.lon, dist });
    await reload(); sh.close(); render(); toast('Day ended'); reviewThenPlan();
  };
}

async function savePhoto(file, kind) {
  if (!file) return;
  const blob = await shrinkImage(file); const f = folderOf(currentStop());
  let pos = null; try { pos = await currentPosition(); } catch { }
  await store.put('photos', { id: uid(), ts: Date.now(), blob, folderId: f.id, folderName: f.name, lat: pos?.lat, lon: pos?.lon, kind });
  await reload(); render(); toast(`Saved to ${f.name}`);
}

/* ---------------- Travel & claim ---------------- */
function weekData(ws) {
  const we = new Date(ws); we.setDate(we.getDate() + 7);
  const visits = S.visits.filter(v => v.ts >= ws && v.ts < we);
  const expenses = S.expenses.filter(x => x.ts >= ws && x.ts < we);
  const km = visits.reduce((a, v) => a + (v.dist?.km || 0), 0);
  const travelAmt = km * CONFIG.RATE_PER_KM, expAmt = expenses.reduce((a, x) => a + x.amount, 0);
  return { ws, we, visits, expenses, km, travelAmt, expAmt, total: travelAmt + expAmt, key: dayKey(ws) };
}

async function checkAutoSubmit() {
  const weeks = new Set([...S.visits, ...S.expenses].map(x => dayKey(weekStart(x.ts))));
  let changed = false;
  for (const k of weeks) {
    if (S.claims.find(c => c.id === k)) continue;
    const ws = parseDay(k); if (Date.now() < claimDeadline(ws).getTime()) continue;
    const d = weekData(ws);
    await store.put('claims', { id: k, submittedAt: claimDeadline(ws).getTime(), auto: true, km: d.km, rate: CONFIG.RATE_PER_KM, travelAmt: d.travelAmt, expAmt: d.expAmt, total: d.total,
      visitIds: d.visits.map(v => v.id), expenseIds: d.expenses.map(x => x.id), checked: !!(await store.kvGet('checked:' + k)), note: await store.kvGet('note:' + k, '') });
    changed = true;
  }
  if (changed) { await reload(); render(); }
}

function routeSketch(visits) {
  const pts = visits.filter(v => v.lat);
  if (pts.length < 2) return '';
  const lats = pts.map(p => p.lat), lons = pts.map(p => p.lon);
  const [la0, la1, lo0, lo1] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)];
  const kx = Math.cos((la0 + la1) / 2 * Math.PI / 180);
  const W = 340, H = 190, pad = 22;
  const spanX = Math.max((lo1 - lo0) * kx, 0.005), spanY = Math.max(la1 - la0, 0.005);
  const s = Math.min((W - 2 * pad) / spanX, (H - 2 * pad) / spanY);
  const ox = (W - spanX * s) / 2, oy = (H - spanY * s) / 2;
  const P = p => [ox + (p.lon - lo0) * kx * s, H - oy - (p.lat - la0) * s];
  const days = [...new Set(pts.map(p => p.day))];
  const kmPerPx = 111 / s; const bar = [1, 2, 5, 10, 20, 50].find(k => k / kmPerPx > 40) || 50;
  return `<div class="route"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Sketch of this week's stops">
    ${days.map((d, i) => { const ds = pts.filter(p => p.day === d).map(P); return `<polyline points="${ds.map(p => p.join(',')).join(' ')}" fill="none" stroke="var(--accent)" stroke-opacity="${0.35 + 0.65 * (i + 1) / days.length}" stroke-width="2" stroke-linejoin="round"/>`; }).join('')}
    ${pts.filter(p => p.kind !== 'end').map(p => { const [x, y] = P(p); return `<circle cx="${x}" cy="${y}" r="4.5" fill="${p.place?.type === 'school' ? 'var(--accent)' : 'var(--mark)'}" stroke="var(--sunk)" stroke-width="2"/>`; }).join('')}
    <g transform="translate(${pad},${H - 12})"><line x1="0" y1="0" x2="${bar / kmPerPx}" y2="0" stroke="var(--muted)" stroke-width="2"/><text x="${bar / kmPerPx + 6}" y="4" font-size="11" fill="var(--muted)" font-family="IBM Plex Mono, monospace">${bar} km</text></g>
  </svg></div>`;
}

function renderTravel() {
  const ws = weekStart(); ws.setDate(ws.getDate() + 7 * ui.week);
  const d = weekData(ws); const claim = S.claims.find(c => c.id === d.key);
  const deadline = claimDeadline(ws); const we1 = new Date(d.we - 1);
  const days = [...new Set(d.visits.map(v => v.day))];
  const left = deadline - Date.now(); const leftTxt = left > 864e5 ? `${Math.floor(left / 864e5)} days ${Math.floor(left % 864e5 / 36e5)} h` : `${Math.floor(left / 36e5)} h ${Math.floor(left % 36e5 / 6e4)} m`;
  const checkedKey = 'checked:' + d.key;

  main.innerHTML = `
    <div class="row between"><button class="icon-btn" id="prevW" aria-label="Previous week">‹</button>
      <div style="text-align:center"><h1 style="font-size:1.25rem">${ui.week === 0 ? 'This week' : ui.week === -1 ? 'Last week' : 'Week of ' + fmtDay(ws)}</h1><span class="small muted">${fmtDay(ws)} – ${fmtDay(we1)}</span></div>
      <button class="icon-btn" id="nextW" aria-label="Next week" ${ui.week >= 0 ? 'disabled' : ''}>›</button></div>

    <div class="kpis">
      <div class="kpi"><span class="label">Travel</span><b class="num">${d.km.toFixed(1)}</b><span class="small muted">km · ${rupees(d.travelAmt)}</span></div>
      <div class="kpi"><span class="label">Expenses</span><b class="num">${rupees(d.expAmt)}</b><span class="small muted">${d.expenses.length} item${d.expenses.length === 1 ? '' : 's'}</span></div>
      <div class="kpi"><span class="label">Claim</span><b class="num">${rupees(claim ? claim.total : d.total)}</b><span class="small muted">at ₹${CONFIG.RATE_PER_KM}/km</span></div>
    </div>

    <div class="card section">
      ${claim ? `<div class="row between"><b>Claim submitted</b>${statusPill('claim', claim.id)}</div>
        <p class="small muted">Sent ${claim.auto ? 'automatically' : ''} on ${fmtDay(claim.submittedAt)} at ${fmtTime(claim.submittedAt)}. ${decisionFor('claim', claim.id) ? '' : 'Your manager will review it.'}</p>${decisionNote('claim', claim.id)}`
      : `<div class="row between"><b>Submits automatically</b><span class="pill mark">${deadline.toLocaleDateString('en-IN', { weekday: 'short' })} ${fmtTime(deadline)}</span></div>
        <p class="small muted">In ${leftTxt}. Check your stops and expenses before then. Add anything missing below. It is sent the next time you open this page after that.</p>
        <label class="check ${S.checkedWeek?.[d.key] ? 'on' : ''}"><input type="checkbox" id="checked" ${S.checkedWeek?.[d.key] ? 'checked' : ''}><span>I've checked this week's travel and expenses</span></label>
        <label class="field"><span>Note for your manager (optional)</span><textarea id="note" placeholder="e.g. Tuesday's bus fare was paid in cash, no receipt"></textarea></label>`}
    </div>

    ${routeSketch(d.visits)}

    <section class="section"><h2>Places visited</h2>
      ${days.length ? days.map(day => { const rs = d.visits.filter(v => v.day === day); const km = rs.reduce((a, v) => a + (v.dist?.km || 0), 0);
        const pts = rs.map(v => `${v.lat.toFixed(5)},${v.lon.toFixed(5)}`);
        return `<div class="list"><div class="item" style="background:var(--sunk)"><div class="grow"><b>${fmtDay(parseDay(day))}</b></div>
          <span class="small num">${km.toFixed(1)} km</span>${pts.length > 1 ? `<a class="small" href="https://www.google.com/maps/dir/${pts.join('/')}" target="_blank" rel="noopener">Map</a>` : ''}</div>
          ${rs.map((v, i) => legItem(v, i ? rs[i - 1] : null)).join('')}</div>`; }).join('') : '<div class="card empty">No stops recorded this week.</div>'}
      <p class="small muted">Distances are estimated: straight line × ${CONFIG.ROAD_FACTOR}, at ₹${CONFIG.RATE_PER_KM}/km.</p>
    </section>

    <section class="section"><div class="row between"><h2>Expenses</h2>${claim ? '' : '<button class="btn sm primary" id="addExp">Add expense</button>'}</div>
      ${d.expenses.length ? `<div class="list">${d.expenses.map(x => `<div class="item"><span class="t">${fmtDay(x.ts).split(',')[0]}</span><div class="grow"><b>${h(x.category)}</b><div class="small muted">${h(x.note || '')}</div></div>
          <span class="num">${rupees(x.amount)}</span></div>`).join('')}</div>` : '<div class="card empty">No expenses this week.</div>'}
    </section>`;

  main.querySelector('#prevW').onclick = () => { ui.week--; render(); };
  main.querySelector('#nextW').onclick = () => { if (ui.week < 0) { ui.week++; render(); } };
  main.querySelector('#addExp')?.addEventListener('click', expenseFlow);
  const chk = main.querySelector('#checked');
  if (chk) {
    chk.onchange = async () => { S.checkedWeek = { ...S.checkedWeek, [d.key]: chk.checked }; await store.kvSet(checkedKey, chk.checked); render(); };
    const note = main.querySelector('#note'); store.kvGet('note:' + d.key, '').then(v => { note.value = v; });
    note.onchange = () => store.kvSet('note:' + d.key, note.value);
  }
}

function expenseFlow() {
  const sh = sheet(`<h2>Add expense</h2>
    <div class="row"><label class="field grow"><span>Amount (₹)</span><input type="number" id="amt" inputmode="decimal" min="1" placeholder="0"></label>
      <label class="field grow"><span>For</span><select id="cat"><option>Bus / auto fare</option><option>Fuel</option><option>Meals</option><option>Printing &amp; stationery</option><option>Phone recharge</option><option>Other</option></select></label></div>
    <label class="field"><span>Note</span><input type="text" id="xnote" maxlength="500" placeholder="e.g. Auto from Kakori to Malihabad"></label>
    <p class="small muted">No receipt upload. Keep your receipts in case your manager asks.</p>
    <button class="btn primary big" id="save" disabled>Add to this week's claim</button>`);
  const $ = s => sh.el.querySelector(s);
  $('#amt').oninput = () => { $('#save').disabled = !(+$('#amt').value > 0); };
  $('#save').onclick = async () => {
    $('#save').disabled = true;
    const x = { id: uid(), ts: Date.now(), amount: +$('#amt').value, category: $('#cat').value, note: $('#xnote').value.trim() };
    await store.put('expenses', x); await reload(); sh.close(); render(); toast(`${rupees(x.amount)} added to this week's claim`);
  };
}

/** Waiting / Approved / Rejected, from the manager's answer (contacts.js loadDecisions). */
function statusPill(kind, id) {
  const d = decisionFor(kind, id);
  return !d ? '<span class="pill mark">Waiting</span>' : d.status === 'approved' ? '<span class="pill good">Approved</span>' : '<span class="pill bad">Rejected</span>';
}
function decisionNote(kind, id) {
  const d = decisionFor(kind, id);
  return d?.note ? `<p class="small">Manager: ${h(d.note)}</p>` : '';
}

/* ---------------- Leave, photos, settings ---------------- */

/* Casual work: hours are counted per month up to 200; anything over rolls over to next month.
   The "bank" is how far ahead of 8 hours a working day someone is this month. */
const MONTH_CAP = 200 * 60;
function rawMonth(y, m, upTo) {
  const d = new Date(y, m, 1), end = upTo || new Date(y, m + 1, 0); let worked = 0, days = 0, leaveDays = 0;
  for (; d <= end; d.setDate(d.getDate() + 1)) {
    const k = dayKey(d); worked += minutesWorked(k);
    if (d.getDay() === 0) continue;
    if (S.leave.some(l => l.from <= k && k <= l.to)) { leaveDays++; continue; }
    days++;
  }
  return { worked, days, leaveDays };
}
function monthHours() {
  const now = new Date(); let carry = 0;
  for (let back = 3; back >= 1; back--) { const d = new Date(now.getFullYear(), now.getMonth() - back, 1); carry = Math.max(0, rawMonth(d.getFullYear(), d.getMonth()).worked + carry - MONTH_CAP); }
  const r = rawMonth(now.getFullYear(), now.getMonth(), now);
  const total = r.worked + carry, expected = r.days * 8 * 60;
  return { worked: total, thisMonth: r.worked, carryIn: carry, counted: Math.min(MONTH_CAP, total), rollover: Math.max(0, total - MONTH_CAP), expected, diff: total - expected, days: r.days, leaveDays: r.leaveDays };
}
const REST_TEXT = "You've been working really hard, well done! Don't forget to take a break when you need it.";
const CAP_TEXT = 'There is a maximum of 200 hours per month work - any extra will roll over to next month.';
/** Once a day: a pat on the back when someone is more than 8 hours ahead this month. */
async function restNudge() {
  const m = monthHours(), key = 'restNudge:' + dayKey();
  if (m.diff <= 8 * 60 || await store.kvGet(key, false) || document.querySelector('.scrim')) return;
  await store.kvSet(key, true);
  sheet(`<h2>Well done 💪</h2><p>${REST_TEXT}</p><p class="small muted">${CAP_TEXT}</p><button class="btn primary big" data-close>OK</button>`);
}
function workingDays(from, to) { let n = 0; for (let d = parseDay(from); d <= parseDay(to); d.setDate(d.getDate() + 1)) if (d.getDay() !== 0) n++; return n; }
function renderLeave(body) {
  const t = new Date(); t.setDate(t.getDate() + 1); const tomorrow = dayKey(t);
  const upcoming = S.leave.filter(l => l.to >= dayKey());
  const m = monthHours();
  body.innerHTML = `
    <div><span class="label">Time</span><h1>${new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h1></div>
    <div class="kpis">
      <div class="kpi"><span class="label">Worked</span><b class="num">${fmtHM(m.worked)}</b><span class="small muted">${m.days} working day${m.days === 1 ? '' : 's'} so far</span></div>
      <div class="kpi"><span class="label">Expected</span><b class="num">${fmtHM(m.expected)}</b><span class="small muted">8 h × ${m.days} days</span></div>
      <div class="kpi"><span class="label">Bank</span><b class="num delta ${m.diff >= 0 ? 'up' : 'down'}">${m.diff >= 0 ? '+' : '−'}${fmtHM(Math.abs(m.diff))}</b><span class="small muted">vs 8 h a day</span></div>
    </div>
    <p class="small muted">Working days are Monday to Saturday, from the 1st to today, not counting leave.${m.leaveDays ? ` ${m.leaveDays} day${m.leaveDays === 1 ? '' : 's'} of leave this month.` : ''}</p>
    <div class="card section"><div class="row between"><b>This month</b><span class="num"><b>${fmtHM(m.counted)}</b> <span class="small muted">of 200 h</span></span></div>
      <div class="bar" style="margin:8px 0 4px"><i style="width:${Math.min(100, m.counted / MONTH_CAP * 100)}%"></i></div>
      <p class="small muted" style="margin:0">${m.carryIn ? `Includes ${fmtHM(m.carryIn)} rolled over from last month. ` : ''}${m.rollover ? `<b>${fmtHM(m.rollover)} will roll over to next month.</b> ` : ''}${CAP_TEXT}</p></div>
    <form class="card section" id="leaveForm">
      <h2>Inform about leave</h2>
      <p class="small muted" style="margin:0">Your manager will approve or reject it. You'll see the answer here.</p>
      <div class="row"><label class="field grow"><span>From</span><input type="date" id="lf" min="${tomorrow}" value="${tomorrow}" required></label>
        <label class="field grow"><span>To</span><input type="date" id="lt" min="${tomorrow}" value="${tomorrow}" required></label></div>
      <label class="field"><span>Reason (optional)</span><textarea id="lr" placeholder="e.g. Family wedding in Kanpur"></textarea></label>
      <p class="small muted" id="lcount"></p>
      <button class="btn primary" type="submit">Inform about leave</button>
    </form>
    <section class="section"><h2>Your leave</h2>
      ${upcoming.length ? `<div class="list">${upcoming.map(l => `<div class="item"><div class="grow"><b>${fmtDay(parseDay(l.from))}${l.to !== l.from ? ' – ' + fmtDay(parseDay(l.to)) : ''}</b>
        <div class="small muted">${h(l.type)} · ${workingDays(l.from, l.to)} working day${workingDays(l.from, l.to) === 1 ? '' : 's'}${l.reason ? ' · ' + h(l.reason) : ''}</div></div>
        ${decisionNote('leave', l.id)}<div class="row">${statusPill('leave', l.id)}${l.from > dayKey() ? `<button class="btn sm ghost" data-cancel="${l.id}">Cancel</button>` : ''}</div></div>`).join('')}</div>`
        : '<div class="card empty">No upcoming leave.</div>'}
    </section>`;
  const f = body.querySelector('#leaveForm'), lf = f.querySelector('#lf'), lt = f.querySelector('#lt'), cnt = f.querySelector('#lcount');
  const upd = () => { if (lt.value < lf.value) lt.value = lf.value; lt.min = lf.value; const n = workingDays(lf.value, lt.value); cnt.textContent = `${n} working day${n === 1 ? '' : 's'} (Sundays not counted)`; };
  lf.onchange = upd; lt.onchange = upd; upd();
  f.onsubmit = async e => {
    e.preventDefault();
    await store.put('leave', { id: uid(), ts: Date.now(), from: lf.value, to: lt.value, type: 'Leave', reason: f.querySelector('#lr').value.trim() });
    await reload(); render();
    sheet(`<h2>Leave sent ✅</h2><p>Your manager will approve or reject it. This work is casual, there is no unpaid leave.</p><button class="btn primary big" data-close>OK</button>`);
  };
  body.querySelectorAll('[data-cancel]').forEach(b => b.onclick = async () => { await sendRecord('leave_cancel', b.dataset.cancel, {}); await store.del('leave', b.dataset.cancel); await reload(); render(); toast('Leave cancelled'); });
}

function renderPhotos(body) {
  const folders = new Map();
  for (const p of S.photos) { if (!folders.has(p.folderId)) folders.set(p.folderId, { id: p.folderId, name: p.folderName, items: [] }); folders.get(p.folderId).items.push(p); }
  if (ui.folder && folders.has(ui.folder)) {
    const f = folders.get(ui.folder);
    body.innerHTML = `<div class="row"><button class="icon-btn" id="back" aria-label="Back to folders">‹</button><div class="grow"><h2>${h(f.name)}</h2><span class="small muted">${f.items.length} photo${f.items.length === 1 ? '' : 's'}</span></div></div>
      <div class="thumbs">${f.items.map(p => `<figure style="margin:0"><img src="${blobUrl(p.id, p.blob)}" alt="Photo, ${fmtDay(p.ts)} ${fmtTime(p.ts)}" loading="lazy"><figcaption class="small muted num">${fmtDay(p.ts).split(',')[0]} ${fmtTime(p.ts)}</figcaption></figure>`).join('')}</div>`;
    body.querySelector('#back').onclick = () => { ui.folder = null; render(); };
    return;
  }
  body.innerHTML = '<h1>Photos</h1><p class="banner small">Photos stay on this phone only. They are never uploaded. Clearing your browser data (or "Clear everything" below in Settings) deletes them.</p>' + (folders.size ? `<p class="small muted">Each school you visit gets its own folder.</p><div class="list">${[...folders.values()].map(f => `
    <button class="folder" data-f="${h(f.id)}"><span class="ic">${f.items[0] ? `<img src="${blobUrl(f.items[0].id, f.items[0].blob)}" alt="">` : icons.folder}</span>
    <span class="grow"><b>${h(f.name)}</b><br><span class="small muted">${f.items.length} photo${f.items.length === 1 ? '' : 's'} · last ${fmtDay(f.items[0].ts)}</span></span><span class="muted">›</span></button>`).join('')}</div>`
    : '<div class="card empty">No photos yet. Photos you take at a school are saved in that school\'s folder.</div>');
  body.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { ui.folder = b.dataset.f; render(); });
}

async function renderSettings(body) {
  const dev = new URLSearchParams(location.search).has('dev');
  body.innerHTML = `<h1>Settings</h1>
    <section class="card section"><h2>Language</h2>
      <div class="seg" data-raw><button class="${isHi() ? '' : 'on'}" id="langEn">English</button><button class="${isHi() ? 'on' : ''}" id="langHi">हिंदी</button></div>
      <p class="small muted" data-raw>${isHi() ? 'पूरा ऐप हिंदी में। नाम, नोट्स और कॉल शीट जैसे हैं वैसे रहेंगे।' : 'The whole app in Hindi or English. Names, notes and the call sheet stay as they are.'}</p>
    </section>
    <section class="card section"><h2>You</h2>
      <p>${h(ME.name || ME.external_id || '')} <span class="small muted">(${h(ME.role)})</span></p>
      <div class="row"><a class="btn sm ghost" href="/dashboard">Dashboard</a></div>
    </section>
    <section class="card section"><h2>Block</h2>
      <p class="small muted">${S.block ? `${h(tc(S.block.name))}${S.block.district ? ', ' + h(tc(S.block.district)) : ''}: ${S.schools.length} schools, ${S.contacts.contacts.length} people on the call lists.` : 'No block picked yet.'}</p>
      <div class="row"><button class="btn sm" id="changeBlock">${S.block ? 'Change block' : 'Pick block'}</button>${S.block ? '<button class="btn sm ghost" id="refreshBlock">Refresh lists</button>' : ''}</div>
    </section>
    ${dev || S.sim ? `<section class="card section"><h2>Location</h2>
      <div class="seg"><button class="${S.sim ? '' : 'on'}" id="gps">Device GPS</button><button class="${S.sim ? 'on' : ''}" id="simOn">Simulated (testing)</button></div>
      ${S.sim ? `<p class="small muted num">Simulated at ${S.sim.lat.toFixed(5)}, ${S.sim.lon.toFixed(5)}${S.sim.label ? ' · ' + h(S.sim.label) : ''}</p>
        <p class="small">Jump to a nearby school to test clock-in matching:</p><div class="list" id="nearList"><p class="empty">Loading schools…</p></div>
        <div class="row wrap"><button class="btn sm ghost" id="away">Move 300 m from any school</button></div>
        <div class="row"><input type="text" id="ll" placeholder="lat, lon (e.g. 26.8467, 80.9462)" aria-label="Latitude and longitude"><button class="btn sm" id="setLL">Go</button></div>` : '<p class="small muted">Clock-in uses your phone\'s GPS.</p>'}
    </section>` : ''}
    <section class="card section"><h2>Home</h2>
      <p class="small muted">${S.home ? `Set at ${S.home.lat.toFixed(4)}, ${S.home.lon.toFixed(4)}. Travel from home to your first stop, and back at the end of the day, counts toward your claim.` : 'Not set. Set it while at home so the first and last legs of each day count toward your claim.'}</p>
      <div class="row"><button class="btn sm" id="setHome">Use my current location</button>${S.home ? '<button class="btn sm ghost" id="clrHome">Clear</button>' : ''}</div>
    </section>
    <section class="card section"><h2>Data on this phone</h2>
      <p class="small muted">${S.visits.length} stops · ${S.photos.length} photos · ${S.expenses.length} expenses · ${S.calls.length} WhatsApp opens</p>
      <p class="small muted">Stops, your location every 15 minutes while this page is open, confirmed plans, WhatsApp opens, expenses, claims and leave are copied to PadhaiPal for your manager. Photos stay on this phone only.</p>
      <div class="row wrap"><button class="btn sm danger" id="wipe">Clear everything</button></div>
      <p class="small" id="wipeConfirm" hidden>This deletes every stop, photo, expense and WhatsApp open stored on this phone. Copies already sent to your manager stay. Your block stays. <button class="btn sm danger" id="wipeYes">Delete all</button></p>
    </section>
    ${dev ? `<section class="card section"><h2>Developer</h2><div id="devBox" class="small num">Loading…</div></section>` : ''}`;
  const $ = s => body.querySelector(s);
  $('#langEn').onclick = () => { if (isHi()) setLang('en'); };
  $('#langHi').onclick = () => { if (!isHi()) setLang('hi'); };
  $('#changeBlock').onclick = () => blockPicker();
  $('#refreshBlock')?.addEventListener('click', async () => { toast('Loading…'); const err = await loadBlock(); toast(err || 'Lists updated'); render(); });
  $('#gps')?.addEventListener('click', async () => { await store.del('kv', 'simLocation'); await reload(); render(); });
  $('#simOn')?.addEventListener('click', async () => { await store.kvSet('simLocation', S.sim || { lat: 26.8467, lon: 80.9462, label: 'Lucknow' }); await reload(); render(); });
  if (S.sim) {
    const near = (await schoolsNear(S.sim, 4000)).filter(s => s.m > 15).slice(0, 6);
    $('#nearList').innerHTML = near.map((s, i) => `<button class="folder" data-i="${i}"><span class="grow"><b>${h(tc(s.name))}</b><br><span class="small muted">${(s.m / 1000).toFixed(1)} km · UDISE ${h(s.code)}</span></span><span class="muted">Go</span></button>`).join('') || '<p class="empty">No schools within 4 km.</p>';
    $('#nearList').querySelectorAll('[data-i]').forEach(b => b.onclick = async () => { const s = near[+b.dataset.i]; await store.kvSet('simLocation', { lat: s.lat + 0.00012, lon: s.lon, label: tc(s.name) }); await reload(); render(); toast('Moved to ' + tc(s.name)); });
    $('#away').onclick = async () => { for (let k = 1; k < 30; k++) { const p = { lat: S.sim.lat + 0.0027 * Math.cos(k), lon: S.sim.lon + 0.0027 * Math.sin(k) }; if (!(await schoolsNear(p, 120)).length) { await store.kvSet('simLocation', { ...p, label: 'Away from schools' }); break; } } await reload(); render(); };
    $('#setLL').onclick = async () => { const [a, b] = $('#ll').value.split(',').map(Number); if (isFinite(a) && isFinite(b)) { await store.kvSet('simLocation', { lat: a, lon: b }); await reload(); render(); } else toast('Enter latitude and longitude separated by a comma'); };
  }
  $('#setHome').onclick = async () => { try { const p = await currentPosition(); await store.kvSet('home', { lat: p.lat, lon: p.lon }); await reload(); render(); toast('Home saved'); } catch (e) { toast(e.message, 4000); } };
  $('#clrHome')?.addEventListener('click', async () => { await store.del('kv', 'home'); await reload(); render(); });
  $('#wipe').onclick = () => { $('#wipeConfirm').hidden = false; };
  $('#wipeYes').onclick = async () => { await wipe(); await reload(); render(); toast('All data cleared'); };
  if (dev) {
    const pings = (await store.all('pings')).sort((a, b) => b.ts - a.ts); const out = await store.all('outbox');
    $('#devBox').innerHTML = `<p>${pings.length} background pings · ${out.length} records waiting to sync</p>${pings.slice(0, 8).map(p => `<div>${fmtDay(p.ts)} ${fmtTime(p.ts)} · ${p.lat.toFixed(5)}, ${p.lon.toFixed(5)} ±${p.acc} m${p.sim ? ' (sim)' : ''}</div>`).join('')}`;
  }
}
// Keeps the block and the language.
const KEEP = ['block', 'lang'];
async function wipe() {
  const kept = []; for (const k of KEEP) { const v = await store.kvGet(k, null); if (v !== null) kept.push([k, v]); }
  for (const s of ['visits', 'pings', 'photos', 'expenses', 'leave', 'claims', 'plans', 'calls', 'outbox', 'kv']) await store.clear(s);
  for (const [k, v] of kept) await store.kvSet(k, v);
}

/* ---------------- Block picker (first visit, and "Change" in the header or Settings) ---------------- */
function blockPicker({ first = false } = {}) {
  const sh = sheet(`<h2>${first ? 'Which block do you work in?' : 'Change block'}</h2>
    <p class="small muted">Your schools and call lists come from this block.${first ? '' : ' Plans you already confirmed stay as they are.'}</p>
    <label class="field"><span>Block name</span><input type="search" id="bq" placeholder="e.g. Kakori" autocomplete="off"></label>
    <div class="list" id="bres"></div>`);
  const q = sh.el.querySelector('#bq'), out = sh.el.querySelector('#bres');
  let timer, seq = 0;
  q.focus();
  q.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const mine = ++seq;
      let rows;
      try { rows = await searchBlocks(q.value); } catch (e) { out.innerHTML = `<p class="empty">${h(e.message)}</p>`; return; }
      if (mine !== seq) return;
      out.innerHTML = rows.length ? rows.map((b, i) => `<button class="folder" data-i="${i}"><span class="grow"><b>${h(tc(b.name))}</b><br><span class="small muted">${b.parent_name ? h(tc(b.parent_name)) + ' district' : ''}</span></span><span class="muted">Pick</span></button>`).join('')
        : q.value.trim().length >= 2 ? '<p class="empty">No block found.</p>' : '';
      out.querySelectorAll('[data-i]').forEach(btn => btn.onclick = async () => {
        const b = rows[+btn.dataset.i];
        out.innerHTML = '<p class="empty">Loading schools and call lists…</p>';
        const err = await setBlock(b);
        // Unconfirmed plans were made from the old block's schools: let them be suggested again.
        for (const p of S.plans) if (!p.confirmedAt && p.id >= dayKey()) await store.del('plans', p.id);
        await reload(); sh.close(); render();
        toast(err || `Block: ${tc(b.name)}. ${S.contacts.contacts.length} people to call.`, err ? 5000 : 3000);
      });
    }, 250);
  };
}

/* ---------------- Boot ---------------- */
async function boot() {
  startI18n();
  const get = f => fetch('data/' + f).then(r => r.json());
  const [meetings, framework] = await Promise.all(['meetings.json', 'framework.json'].map(get));
  Object.assign(S, { meetings: meetings.meetings, framework });
  if (isHi()) {   // the question guide in Hindi
    try { const hi = await get('framework.hi.json'); for (const [k, v] of Object.entries(hi.trees || {})) if (framework.trees[k]) Object.assign(framework.trees[k], v); } catch { }
  }
  await reload();
  S.checkedWeek = {}; for (const c of [0, -1]) { const ws = weekStart(); ws.setDate(ws.getDate() + 7 * c); S.checkedWeek[dayKey(ws)] = await store.kvGet('checked:' + dayKey(ws), false); }
  await checkAutoSubmit();
  render();
  await loadBlock();
  render();
  if (!S.block) blockPicker({ first: true });
  setTimeout(restNudge, 1500);
  startPings(); flushSync();
  const refreshDecisions = () => loadDecisions().then(ch => { if (ch && !document.querySelector('.scrim')) render(); });
  refreshDecisions(); setInterval(refreshDecisions, 5 * 60 * 1000);
  setInterval(() => { checkAutoSubmit(); if (S.tab === 'today' && !document.querySelector('.scrim')) render(); }, 60000);
  addEventListener('online', flushSync);
  addEventListener('fw:reload-block', async () => { await loadBlock(); render(); });
}
boot();

/* New versions: the page may stay open for days, so check for an update whenever it comes back to the front
   (and every 10 minutes), and reload if the site changed and nothing is open on screen. */
const FILES = ['js/app.js', 'js/i18n.js', 'js/hi.js', 'js/calls.js', 'js/contacts.js', 'js/plan.js', 'js/ui.js', 'js/lib.js', 'js/config.js'];
const siteVersion = async () => {
  try { return (await Promise.all(FILES.map(f => fetch(f, { method: 'HEAD', cache: 'no-store' }).then(r => r.headers.get('etag') || '')))).join('|'); }
  catch { return null; }
};
let loadedVersion = null;
siteVersion().then(v => { loadedVersion = v; });
async function updateIfNew() {
  if (document.hidden || !loadedVersion || document.querySelector('.scrim')) return;
  const v = await siteVersion();
  if (v && v !== loadedVersion) location.reload();
}
document.addEventListener('visibilitychange', updateIfNew);
setInterval(updateIfNew, 10 * 60 * 1000);
export { render, metres };
