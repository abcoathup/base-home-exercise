'use strict';

/* Base Home Exercise: a single-user workout logger.
   All data lives in this browser's localStorage. Nothing is sent anywhere. */

const KEY = 'bhe-data-v1';
const APP_ID = 'base-home-exercise';
const main = document.getElementById('main');
const titleEl = document.getElementById('page-title');

const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };

const TYPES = { reps: 'Reps', weight: 'Reps + weight', time: 'Time' };
const STEP = { reps: 1, weight: 2.5, seconds: 5 };

/* ---------- Data ---------- */

/* Optional per-exercise fields (all backward compatible with version 1 data):
   sets (fewer sets than the routine's rounds), perSide, rest (seconds), notes, link. */
function mkEx(name, type, target, weight = 0, extra = {}) { return { id: uid(), name, type, target, weight, ...extra }; }

function sessionA() {
  return {
    id: uid(), name: 'Session A', rounds: 3, minutes: 20,
    exercises: [
      mkEx('Walking DB Lunge', 'weight', 8, 2, { perSide: true, rest: 30, notes: 'Holding a DB at your chest and drive the knee.' }),
      mkEx('SL Calf Raise (DB)', 'weight', 8, 2, { perSide: true, rest: 30, notes: 'Off a step with a DB now.' }),
      mkEx('SL Glute Bridge', 'reps', 12, 0, { perSide: true, rest: 30, notes: 'Arms in the air.' }),
      mkEx('Deadbug (legs only)', 'weight', 5, 2, { perSide: true, rest: 30, notes: 'Arms in the air, holding onto the DB.' }),
      mkEx('DB SL RDL', 'weight', 6, 2, { perSide: true, rest: 30, notes: 'Holding the DB in the opposite arm to leg.' }),
      mkEx('Cat/Camel', 'reps', 12, 0, { sets: 2, rest: 30 }),
      mkEx('Push Up', 'reps', 5, 0, { rest: 30, notes: 'Slowly lower yourself to the ground.' }),
    ],
  };
}

function seed() {
  const t = sessionA();
  return { version: 1, templates: [t], selectedTemplateId: t.id, sessions: [], active: null,
    settings: { sound: true, units: 'kg', lastExport: null }, migrations: ['session-a'] };
}

/* One-off updates to existing devices. The seed only runs on a fresh device. */
function migrate(d) {
  d.migrations = d.migrations || [];
  if (!d.migrations.includes('session-a')) {
    const t = sessionA();
    d.templates.push(t);
    d.selectedTemplateId = t.id;
    d.migrations.push('session-a');
  }
  return d;
}

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && d.version === 1 && Array.isArray(d.templates)) {
      d.settings = { sound: true, units: 'kg', lastExport: null, ...(d.settings || {}) };
      d.sessions = d.sessions || [];
      return migrate(d);
    }
  } catch (e) { /* fall through to seed */ }
  return seed();
}

let db = load();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { toast('Could not save. Storage may be full.'); }
}
save();

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

const tplById = (id) => db.templates.find((t) => t.id === id);
/* How many sets an exercise gets: its own `sets` if fewer than the routine's rounds. */
const exSets = (ex, rounds) => (ex.sets > 0 ? Math.min(ex.sets, rounds) : rounds);
const inRound = (ex, round, rounds) => round <= exSets(ex, rounds);
const selectedTemplate = () => tplById(db.selectedTemplateId) || db.templates[0];

/* ---------- Formatting ---------- */

function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const fmtTime = (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const unit = () => db.settings.units;

function fmtSet(set, type) {
  if (!set) return '–';
  const ps = set.perSide ? '/s' : '';
  if (type === 'time') return `${set.seconds}s${ps}`;
  if (type === 'weight') return set.weight ? `${set.reps}${ps}×${trim(set.weight)}${unit()}` : `${set.reps}${ps}`;
  return `${set.reps}${ps}`;
}
const trim = (n) => (Math.round(n * 10) / 10).toString();
function fmtTarget(ex) {
  if (ex.type === 'time') return `${ex.target}s${ex.perSide ? '/side' : ''}`;
  const reps = ex.perSide ? `${ex.target}/side` : `${ex.target} reps`;
  if (ex.type === 'weight' && ex.weight) return `${ex.perSide ? reps : ex.target} × ${trim(ex.weight)}${unit()}`;
  return reps;
}
/* "3 sets · 30s rest" style line for the start screen. */
function fmtPlan(ex, rounds) {
  const parts = [];
  if (ex.sets > 0 && ex.sets < rounds) parts.push(`${ex.sets} sets`);
  if (ex.rest > 0) parts.push(`${ex.rest}s rest`);
  return parts.join(' · ');
}

/* A single comparable number for "best set" per exercise type. */
function setScore(set, type) {
  if (type === 'time') return set.seconds || 0;
  if (type === 'weight') return (set.weight || 0) * 1000 + (set.reps || 0);
  return set.reps || 0;
}
function setTotal(sets, type) {
  if (type === 'time') return sets.reduce((a, s) => a + (s.seconds || 0), 0);
  return sets.reduce((a, s) => a + (s.reps || 0), 0);
}
function fmtTotal(total, type) { return type === 'time' ? `${total}s` : `${total}`; }
const norm = (name) => String(name).trim().toLowerCase();

/* ---------- Audio / vibration / wake lock ---------- */

let audioCtx = null;
function unlockAudio() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) { /* no audio */ }
}
function beep(times = 1, freq = 880) {
  if (navigator.vibrate) navigator.vibrate(times > 1 ? [200, 100, 200, 100, 400] : 200);
  if (!db.settings.sound || !audioCtx) return;
  for (let i = 0; i < times; i++) {
    const t0 = audioCtx.currentTime + i * 0.28;
    const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
    o.frequency.value = freq; o.type = 'sine';
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.4, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
    o.connect(g).connect(audioCtx.destination);
    o.start(t0); o.stop(t0 + 0.24);
  }
}

let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => { if (db.active && !db.active.pausedAt) keepAwake(true); });

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

/* ---------- Active workout logic ---------- */

function elapsedMs(a) { return (a.pausedAt ?? Date.now()) - a.startedAt - a.pausedMs; }

function lastSetFor(ex) {
  const a = db.active;
  if (a) for (let i = a.sets.length - 1; i >= 0; i--) if (a.sets[i].exId === ex.id) return a.sets[i];
  for (let i = db.sessions.length - 1; i >= 0; i--) {
    const sets = db.sessions[i].sets;
    for (let j = sets.length - 1; j >= 0; j--) if (norm(sets[j].name) === norm(ex.name)) return sets[j];
  }
  return null;
}

function draftFor(ex) {
  const a = db.active;
  if (!a.drafts[ex.id]) {
    const last = lastSetFor(ex);
    a.drafts[ex.id] = {
      reps: last?.reps ?? (ex.type !== 'time' ? ex.target : 0),
      weight: last?.weight ?? ex.weight ?? 0,
      seconds: last?.seconds ?? (ex.type === 'time' ? ex.target : 0),
    };
  }
  return a.drafts[ex.id];
}

const doneIn = (a, round) => new Set(a.sets.filter((s) => s.round === round).map((s) => s.exId));

function startWorkout() {
  unlockAudio();
  const t = selectedTemplate();
  if (!t || !t.exercises.length) { toast('Add an exercise to this workout first.'); return; }
  db.active = {
    id: uid(), templateId: t.id, tpl: JSON.parse(JSON.stringify(t)),
    startedAt: Date.now(), pausedMs: 0, pausedAt: null,
    round: 1, current: 0, sets: [], drafts: {}, hold: null, timeUpNotified: false, complete: false,
  };
  save(); keepAwake(true); render();
}

function logSet(exId) {
  const a = db.active; if (!a) return;
  const ex = a.tpl.exercises.find((e) => e.id === exId); if (!ex) return;
  const d = draftFor(ex);
  const set = { exId, name: ex.name, type: ex.type, round: a.round, at: Date.now() };
  if (ex.perSide) set.perSide = true;
  if (ex.type === 'time') set.seconds = Math.round(num(d.seconds));
  else set.reps = Math.round(num(d.reps));
  if (ex.type === 'weight') set.weight = num(d.weight);
  a.sets.push(set);
  a.hold = null;
  advance(a);
  a.rest = !a.complete && ex.rest > 0 ? { endsAt: Date.now() + ex.rest * 1000 } : null;
  save(); render();
}

const roundDone = (a, r) => { const done = doneIn(a, r); return a.tpl.exercises.every((e) => done.has(e.id) || !inRound(e, r, a.tpl.rounds)); };
const firstIn = (a, r) => Math.max(0, a.tpl.exercises.findIndex((e) => inRound(e, r, a.tpl.rounds)));

function advance(a) {
  const exs = a.tpl.exercises;
  const done = doneIn(a, a.round);
  for (let k = 1; k <= exs.length; k++) {
    const i = (a.current + k) % exs.length;
    if (!done.has(exs[i].id) && inRound(exs[i], a.round, a.tpl.rounds)) { a.current = i; return; }
  }
  // Round complete.
  if (a.round < a.tpl.rounds) {
    a.round += 1; a.current = firstIn(a, a.round);
    beep(2, 660);
    toast(`Round ${a.round - 1} done. On to round ${a.round}!`);
  } else {
    a.complete = true;
    beep(3, 990);
  }
}

function undoLast() {
  const a = db.active; if (!a || !a.sets.length) return;
  const s = a.sets.pop();
  a.round = s.round; a.complete = false; a.rest = null;
  a.current = Math.max(0, a.tpl.exercises.findIndex((e) => e.id === s.exId));
  a.drafts[s.exId] = { reps: s.reps ?? 0, weight: s.weight ?? 0, seconds: s.seconds ?? 0 };
  save(); render(); toast(`Removed ${s.name} (round ${s.round})`);
}

function togglePause() {
  const a = db.active; if (!a) return;
  if (a.pausedAt) { a.pausedMs += Date.now() - a.pausedAt; a.pausedAt = null; keepAwake(true); }
  else { a.pausedAt = Date.now(); a.hold = null; a.rest = null; keepAwake(false); }
  save(); render();
}

function finishWorkout() {
  const a = db.active; if (!a) return;
  if (!a.sets.length) {
    if (!confirm('Nothing logged yet. Discard this workout?')) return;
    db.active = null; save(); keepAwake(false); render(); return;
  }
  if (!a.complete && !confirm('Finish now? Rounds aren’t all done yet.')) return;
  const roundsCompleted = Array.from({ length: a.tpl.rounds }, (_, i) => i + 1)
    .filter((r) => roundDone(a, r)).length;
  const session = {
    id: a.id, templateId: a.templateId, name: a.tpl.name,
    startedAt: a.startedAt, endedAt: Date.now(), durationMs: elapsedMs(a),
    plannedMinutes: a.tpl.minutes, roundsPlanned: a.tpl.rounds, roundsCompleted,
    exercises: a.tpl.exercises.map(({ id, name, type }) => ({ id, name, type })),
    sets: a.sets.map(({ exId, name, type, round, reps, weight, seconds, perSide, at }) => ({ exId, name, type, round, reps, weight, seconds, perSide, at })),
  };
  db.sessions.push(session);
  db.active = null; save(); keepAwake(false);
  location.hash = `summary/${session.id}`;
}

function discardWorkout() {
  if (!confirm('Discard this workout? Nothing will be saved.')) return;
  db.active = null; save(); keepAwake(false); render();
}

function startHold(exId) {
  unlockAudio();
  const a = db.active; if (!a) return;
  const ex = a.tpl.exercises.find((e) => e.id === exId);
  const secs = Math.max(1, Math.round(num(draftFor(ex).seconds, ex.target)));
  if (a.pausedAt) togglePause();
  a.hold = { exId, endsAt: Date.now() + secs * 1000 };
  a.rest = null;
  save(); render();
}

/* ---------- Timer tick ---------- */

function tick() {
  const a = db.active;
  if (!a) return;
  const total = a.tpl.minutes * 60000;
  const el = elapsedMs(a);
  const remaining = total - el;
  if (!a.timeUpNotified && remaining <= 0 && !a.pausedAt) { a.timeUpNotified = true; save(); beep(3, 520); toast('Time’s up!'); }
  if (a.hold && Date.now() >= a.hold.endsAt) { const id = a.hold.exId; beep(1, 990); logSet(id); return; }
  if (a.rest && Date.now() >= a.rest.endsAt) { a.rest = null; save(); beep(1, 990); render(); return; }
  const r = document.getElementById('rest');
  if (r && a.rest) r.textContent = clock(a.rest.endsAt - Date.now() + 999);

  const t = document.getElementById('timer');
  if (t) {
    t.textContent = remaining >= 0 ? clock(remaining + 999) : `+${clock(-remaining)}`;
    t.classList.toggle('over', remaining < 0);
    t.classList.toggle('paused', !!a.pausedAt);
    document.getElementById('elapsed').textContent = `${clock(el)} elapsed`;
    document.getElementById('bar').style.width = `${clamp((el / total) * 100, 0, 100)}%`;
  }
  const h = document.getElementById('hold');
  if (h && a.hold) h.textContent = `${Math.ceil((a.hold.endsAt - Date.now()) / 1000)}s`;
}
setInterval(tick, 250);

/* ---------- Stats ---------- */

function streak() {
  const days = new Set(db.sessions.map((s) => dayKey(s.startedAt)));
  const d = new Date(); d.setHours(12, 0, 0, 0);
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function startOfWeek() {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  return d.getTime();
}

/* Best set & best session total per exercise name, from sessions before `beforeTime` (or all). */
function bests(beforeTime = Infinity, excludeId = null) {
  const out = new Map();
  for (const s of db.sessions) {
    if (s.startedAt >= beforeTime || s.id === excludeId) continue;
    const byName = new Map();
    for (const set of s.sets) {
      const k = norm(set.name);
      if (!byName.has(k)) byName.set(k, []);
      byName.get(k).push(set);
    }
    for (const [k, sets] of byName) {
      const type = sets[0].type;
      const cur = out.get(k) || { name: sets[0].name, type, best: null, bestScore: -1, bestTotal: 0, last: 0, count: 0 };
      for (const set of sets) {
        const sc = setScore(set, type);
        if (sc > cur.bestScore) { cur.bestScore = sc; cur.best = set; }
      }
      cur.bestTotal = Math.max(cur.bestTotal, setTotal(sets, type));
      cur.last = Math.max(cur.last, s.startedAt);
      cur.count++;
      cur.name = sets[0].name; cur.type = type;
      out.set(k, cur);
    }
  }
  return out;
}

/* ---------- Views ---------- */

function viewStart() {
  const t = selectedTemplate();
  const last = db.sessions[db.sessions.length - 1];
  return `
    ${db.templates.length > 1 ? `<div class="picker" role="list">${db.templates.map((x) =>
      `<button class="chip ${x.id === t.id ? 'on' : ''}" data-action="pick" data-id="${x.id}">${esc(x.name)}</button>`).join('')}</div>` : ''}
    <section class="card">
      <div class="row"><h2 class="grow">${esc(t.name)}</h2><a class="btn small" href="#edit/${t.id}">Edit</a></div>
      <div class="muted">${t.exercises.length} exercises · ${t.rounds} rounds · ${t.minutes} min</div>
      <ul class="ex-preview">${t.exercises.map((e) => { const plan = fmtPlan(e, t.rounds); return `<li><div class="grow"><span>${esc(e.name)}</span>${e.notes || plan ? `<div class="muted small">${esc([plan, e.notes].filter(Boolean).join(' · '))}</div>` : ''}</div><span class="muted">${esc(fmtTarget(e))}</span></li>`; }).join('')}</ul>
      <button class="btn primary big" data-action="start">Start workout</button>
    </section>
    ${last ? `<p class="muted small" style="text-align:center">Last workout: ${fmtDate(last.startedAt)} · ${clock(last.durationMs)} · <a href="#summary/${last.id}">see summary</a></p>` : ''}
    <p class="muted small" style="text-align:center">🔥 ${streak()} day streak</p>`;
}

function stepper(label, field, exId, value, step) {
  return `<div class="stepper">
    <label for="f-${field}-${exId}">${label}</label>
    <button type="button" data-action="step" data-id="${exId}" data-field="${field}" data-delta="${-step}" aria-label="Less ${label}">−</button>
    <input id="f-${field}-${exId}" type="number" inputmode="decimal" min="0" step="any" value="${trim(value)}" data-draft="${field}" data-id="${exId}">
    <button type="button" data-action="step" data-id="${exId}" data-field="${field}" data-delta="${step}" aria-label="More ${label}">+</button>
  </div>`;
}

function viewWorkout() {
  const a = db.active;
  const exs = a.tpl.exercises;
  const done = doneIn(a, a.round);
  const rounds = Array.from({ length: a.tpl.rounds }, (_, i) => i + 1);

  const cards = exs.map((ex, i) => {
    const isCur = i === a.current && !a.complete;
    const skipped = !inRound(ex, a.round, a.tpl.rounds) && !done.has(ex.id);
    const isDone = done.has(ex.id) || a.complete || skipped;
    const doneSet = a.sets.filter((s) => s.exId === ex.id && s.round === a.round).pop();
    const meta = doneSet ? fmtSet(doneSet, ex.type) : skipped ? `${exSets(ex, a.tpl.rounds)} sets only` : fmtTarget(ex);
    let body = '';
    if (isCur) {
      const d = draftFor(ex);
      const holding = a.hold && a.hold.exId === ex.id;
      if (ex.type === 'time') {
        body = holding
          ? `<div class="hold" id="hold">${Math.ceil((a.hold.endsAt - Date.now()) / 1000)}s</div>
             <div class="ex-actions"><button class="btn" data-action="cancel-hold">Stop</button><button class="btn primary" data-action="log" data-id="${ex.id}">Done now</button></div>`
          : `<div class="steppers">${stepper('Seconds', 'seconds', ex.id, d.seconds, STEP.seconds)}</div>
             <div class="ex-actions"><button class="btn" data-action="hold" data-id="${ex.id}">▶ Start ${trim(d.seconds)}s</button><button class="btn primary" data-action="log" data-id="${ex.id}">✓ Done</button></div>`;
      } else {
        body = `<div class="steppers ${ex.type === 'weight' ? 'two' : ''}">
            ${stepper('Reps', 'reps', ex.id, d.reps, STEP.reps)}
            ${ex.type === 'weight' ? stepper(`Weight (${unit()})`, 'weight', ex.id, d.weight, STEP.weight) : ''}
          </div>
          <div class="ex-actions"><button class="btn primary" data-action="log" data-id="${ex.id}">✓ Done</button></div>`;
      }
      const info = `${ex.notes ? `<p class="ex-notes">${esc(ex.notes)}</p>` : ''}${ex.perSide ? `<p class="muted small">Target ${esc(fmtTarget(ex))}. Log reps per side.</p>` : ''}${ex.link ? `<p><a href="${esc(ex.link)}" target="_blank" rel="noopener">▶ How to do it</a></p>` : ''}`;
      body = `<div class="ex-body">${info}${body}</div>`;
    }
    return `<li class="ex-card ${isCur ? 'current' : ''} ${isDone ? 'done' : ''}">
      <button class="ex-head" data-action="select" data-index="${i}" ${isCur ? 'aria-current="step"' : ''}>
        <span class="tick">✓</span><span class="name">${esc(ex.name)}</span><span class="meta">${esc(meta)}</span>
      </button>${body}</li>`;
  }).join('');

  return `
    <section class="card timer-card">
      <div class="timer" id="timer">${clock(a.tpl.minutes * 60000)}</div>
      <div class="timer-sub"><span id="elapsed">0:00 elapsed</span> · ${a.sets.length} sets logged</div>
      <div class="bar"><div id="bar"></div></div>
      ${a.rest ? `<div class="rest-box"><span>Rest</span><b id="rest">${clock(a.rest.endsAt - Date.now() + 999)}</b><button class="btn small" data-action="skip-rest">Skip</button></div>` : ''}
      <div class="row">
        <button class="btn" data-action="pause">${a.pausedAt ? '▶ Resume' : '❚❚ Pause'}</button>
        <button class="btn ${a.complete ? 'primary' : ''}" data-action="finish">Finish</button>
      </div>
    </section>
    <div class="rounds">${rounds.map((r) => {
      const complete = roundDone(a, r);
      return `<div class="round-pill ${r === a.round && !a.complete ? 'now' : ''} ${complete ? 'done' : ''}">${complete ? '✓ ' : ''}Round ${r}</div>`;
    }).join('')}</div>
    ${a.complete ? `<div class="banner"><h2>All ${a.tpl.rounds} rounds done 🎉</h2><button class="btn primary big" data-action="finish">Finish &amp; see summary</button></div>` : ''}
    <ol class="ex-list">${cards}</ol>
    <div class="row" style="justify-content:space-between">
      <button class="linkish" data-action="undo" ${a.sets.length ? '' : 'disabled'}>↶ Undo last</button>
      <button class="linkish" style="color:var(--danger)" data-action="discard">Discard workout</button>
    </div>`;
}

function viewSummary(id) {
  const s = db.sessions.find((x) => x.id === id);
  if (!s) return `<div class="empty">That workout wasn’t found.</div>`;
  const prev = bests(s.startedAt, s.id);
  const rounds = Math.max(s.roundsPlanned, ...s.sets.map((x) => x.round));
  const names = [];
  for (const e of s.exercises) if (s.sets.some((x) => x.exId === e.id)) names.push(e);
  for (const x of s.sets) if (!names.some((e) => e.id === x.exId)) names.push({ id: x.exId, name: x.name, type: x.type });

  let pbCount = 0;
  const rows = names.map((e) => {
    const sets = s.sets.filter((x) => x.exId === e.id);
    const cells = Array.from({ length: rounds }, (_, i) => fmtSet(sets.find((x) => x.round === i + 1), e.type));
    const total = setTotal(sets, e.type);
    const bestHere = Math.max(...sets.map((x) => setScore(x, e.type)));
    const p = prev.get(norm(e.name));
    let badge = '';
    if (!p) badge = '<span class="pb new">First</span>';
    else if (bestHere > p.bestScore || total > p.bestTotal) { badge = '<span class="pb">PB</span>'; pbCount++; }
    return `<tr><td>${esc(e.name)} ${badge}</td>${cells.map((c) => `<td>${esc(c)}</td>`).join('')}<td><b>${esc(fmtTotal(total, e.type))}</b></td></tr>`;
  }).join('');

  return `
    <section class="card">
      <h2>${esc(s.name)}</h2>
      <div class="muted">${fmtDate(s.startedAt)} at ${fmtTime(s.startedAt)}</div>
    </section>
    <div class="stats">
      <div class="stat"><b>${clock(s.durationMs)}</b><span>time (goal ${s.plannedMinutes} min)</span></div>
      <div class="stat"><b>${s.roundsCompleted}/${s.roundsPlanned}</b><span>rounds</span></div>
      <div class="stat"><b>${s.sets.length}</b><span>sets</span></div>
      <div class="stat"><b>${pbCount}</b><span>personal bests</span></div>
    </div>
    <section class="card table-wrap">
      <table class="summary">
        <thead><tr><th>Exercise</th>${Array.from({ length: rounds }, (_, i) => `<th>R${i + 1}</th>`).join('')}<th>Total</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>
    <div class="row">
      <a class="btn primary grow" href="#history">Done</a>
      <button class="btn danger" data-action="delete-session" data-id="${s.id}">Delete</button>
    </div>`;
}

function viewHistory() {
  const sessions = [...db.sessions].sort((a, b) => b.startedAt - a.startedAt);
  if (!sessions.length) return `<div class="card empty">No workouts yet.<br>Finish one and it will show up here.<br><br><a class="btn primary" href="#workout">Start a workout</a></div>`;
  const wk = startOfWeek();
  const totalMin = Math.round(db.sessions.reduce((a, s) => a + s.durationMs, 0) / 60000);
  const days = new Set(db.sessions.map((s) => dayKey(s.startedAt)));

  // Last 4 weeks calendar, Monday first, ending this week.
  const start = new Date(wk); start.setDate(start.getDate() - 21);
  const today = dayKey(Date.now());
  const cells = [];
  for (let i = 0; i < 28; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const k = dayKey(d);
    cells.push(`<div class="day ${days.has(k) ? 'on' : ''} ${k === today ? 'today' : ''} ${d.getTime() > Date.now() ? 'future' : ''}" title="${k}">${d.getDate()}</div>`);
  }

  const pbs = [...bests().values()].sort((a, b) => b.last - a.last);
  return `
    <div class="stats">
      <div class="stat"><b>🔥 ${streak()}</b><span>day streak</span></div>
      <div class="stat"><b>${db.sessions.filter((s) => s.startedAt >= wk).length}</b><span>this week</span></div>
      <div class="stat"><b>${db.sessions.length}</b><span>workouts</span></div>
      <div class="stat"><b>${totalMin}</b><span>total minutes</span></div>
    </div>
    <section class="card">
      <h3>Last 4 weeks</h3>
      <div class="cal">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => `<div class="dow">${d}</div>`).join('')}${cells.join('')}</div>
    </section>
    <h2 class="section-title">Personal bests</h2>
    <section class="card"><ul class="list">${pbs.map((p) => `
      <li><div class="item"><div class="grow"><b>${esc(p.name)}</b><div class="muted small">${p.count} workout${p.count === 1 ? '' : 's'}</div></div>
      <div style="text-align:right"><div>Best set <b>${esc(fmtSet(p.best, p.type))}</b></div><div class="muted small">Best total ${esc(fmtTotal(p.bestTotal, p.type))}</div></div></div></li>`).join('')}
    </ul></section>
    <h2 class="section-title">Workouts</h2>
    <section class="card"><ul class="list">${sessions.map((s) => `
      <li><a href="#summary/${s.id}"><div class="grow"><b>${fmtDate(s.startedAt)}</b> <span class="muted small">${fmtTime(s.startedAt)}</span>
      <div class="muted small">${esc(s.name)} · ${s.roundsCompleted}/${s.roundsPlanned} rounds · ${s.sets.length} sets</div></div>
      <b>${clock(s.durationMs)}</b><span class="chev">›</span></a></li>`).join('')}
    </ul></section>`;
}

function viewSettings() {
  const last = db.settings.lastExport;
  return `
    <h2 class="section-title">Workouts</h2>
    <section class="card"><ul class="list">${db.templates.map((t) => `
      <li><div class="item">
        <input type="radio" name="tpl" aria-label="Use ${esc(t.name)}" data-action="pick" data-id="${t.id}" ${t.id === db.selectedTemplateId ? 'checked' : ''} style="width:24px;height:24px;accent-color:var(--accent)">
        <div class="grow"><b>${esc(t.name)}</b><div class="muted small">${t.exercises.length} exercises · ${t.rounds} rounds · ${t.minutes} min</div></div>
        <a class="btn small" href="#edit/${t.id}">Edit</a></div></li>`).join('')}
    </ul>
    <button class="btn" data-action="new-template">＋ New workout</button></section>

    <h2 class="section-title">Preferences</h2>
    <section class="card">
      <label class="toggle"><span>Sounds</span><input type="checkbox" data-action="sound" ${db.settings.sound ? 'checked' : ''}></label>
      <div class="toggle"><span>Weight units</span><div class="seg">
        ${['kg', 'lb'].map((u) => `<button data-action="units" data-u="${u}" class="${unit() === u ? 'on' : ''}">${u}</button>`).join('')}</div></div>
    </section>

    <h2 class="section-title">Backup</h2>
    <section class="card">
      <p class="muted small" style="margin-top:0">Your workouts are saved only on this device, in this browser. Export a backup now and then (to Files, iCloud Drive or email) so nothing is lost if the browser data is cleared.</p>
      <div class="row">
        <button class="btn primary grow" data-action="export">Export backup</button>
        <button class="btn grow" data-action="import">Import backup</button>
      </div>
      <p class="muted small">${last ? `Last export: ${fmtDate(last)}` : 'No backup exported yet.'} · ${db.sessions.length} workouts stored</p>
    </section>

    <h2 class="section-title">Danger zone</h2>
    <section class="card">
      <button class="btn danger" data-action="reset">Erase all data on this device</button>
    </section>
    <p class="muted small" style="text-align:center">Tip: in Safari tap Share → Add to Home Screen to install it as an app.</p>`;
}

/* ---------- Template editor ---------- */

let editing = null; // working copy

function viewEdit(id) {
  if (!editing || editing.id !== id) {
    const t = tplById(id);
    if (!t) return `<div class="empty">That workout wasn’t found.</div>`;
    editing = JSON.parse(JSON.stringify(t));
  }
  const t = editing;
  return `
    <section class="card">
      <div class="field"><label for="tpl-name">Name</label><input class="input" id="tpl-name" data-tfield="name" value="${esc(t.name)}"></div>
      <div class="row" style="gap:24px">
        <div class="field"><label>Rounds</label><div class="mini-stepper">
          <button data-action="tstep" data-f="rounds" data-d="-1" aria-label="Fewer rounds">−</button><output>${t.rounds}</output>
          <button data-action="tstep" data-f="rounds" data-d="1" aria-label="More rounds">+</button></div></div>
        <div class="field"><label>Minutes</label><div class="mini-stepper">
          <button data-action="tstep" data-f="minutes" data-d="-1" aria-label="Fewer minutes">−</button><output>${t.minutes}</output>
          <button data-action="tstep" data-f="minutes" data-d="1" aria-label="More minutes">+</button></div></div>
      </div>
    </section>
    <h2 class="section-title">Exercises</h2>
    <section class="card">
      ${t.exercises.map((e, i) => `
        <div class="edit-ex">
          <div class="row"><input class="input" aria-label="Exercise name" data-efield="name" data-i="${i}" value="${esc(e.name)}" placeholder="Exercise name">
            <button class="icon-btn" data-action="emove" data-i="${i}" data-d="-1" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>↑</button>
            <button class="icon-btn" data-action="emove" data-i="${i}" data-d="1" aria-label="Move down" ${i === t.exercises.length - 1 ? 'disabled' : ''}>↓</button>
            <button class="icon-btn danger" data-action="edel" data-i="${i}" aria-label="Remove">✕</button></div>
          <div class="row">
            <select class="input" aria-label="Type" data-efield="type" data-i="${i}">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${e.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
            <input class="input tgt" type="number" inputmode="numeric" min="0" aria-label="${e.type === 'time' ? 'Target seconds' : 'Target reps'}" data-efield="target" data-i="${i}" value="${e.target}">
            <span class="muted small">${e.type === 'time' ? 'sec' : 'reps'}</span>
            ${e.type === 'weight' ? `<input class="input tgt" type="number" inputmode="decimal" min="0" step="any" aria-label="Starting weight" data-efield="weight" data-i="${i}" value="${trim(e.weight || 0)}"><span class="muted small">${unit()}</span>` : ''}
          </div>
          <div class="row">
            <label class="inline"><input type="checkbox" data-efield="perSide" data-i="${i}" ${e.perSide ? 'checked' : ''}> Per side</label>
            <input class="input tgt" type="number" inputmode="numeric" min="0" aria-label="Sets (blank = every round)" data-efield="sets" data-i="${i}" value="${e.sets || ''}" placeholder="${t.rounds}"><span class="muted small">sets</span>
            <input class="input tgt" type="number" inputmode="numeric" min="0" aria-label="Rest seconds" data-efield="rest" data-i="${i}" value="${e.rest || ''}" placeholder="0"><span class="muted small">s rest</span>
          </div>
          <input class="input" aria-label="Notes" data-efield="notes" data-i="${i}" value="${esc(e.notes || '')}" placeholder="Notes / cues">
          <input class="input" type="url" aria-label="Video link" data-efield="link" data-i="${i}" value="${esc(e.link || '')}" placeholder="Video link (optional)">
        </div>`).join('')}
      <button class="btn" data-action="eadd">＋ Add exercise</button>
    </section>
    <div class="row">
      <button class="btn primary grow" data-action="tsave">Save</button>
      <a class="btn" href="#settings" data-action="tcancel">Cancel</a>
    </div>
    ${db.templates.length > 1 ? `<p style="text-align:center"><button class="linkish" style="color:var(--danger)" data-action="tdelete">Delete this workout</button></p>` : ''}`;
}

/* ---------- Backup ---------- */

async function exportData() {
  const payload = { app: APP_ID, version: 1, exportedAt: new Date().toISOString(),
    data: { templates: db.templates, sessions: db.sessions, settings: db.settings, selectedTemplateId: db.selectedTemplateId } };
  const name = `base-home-exercise-${dayKey(Date.now())}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const file = typeof File === 'function' ? new File([blob], name, { type: 'application/json' }) : null;
  const touch = matchMedia('(pointer: coarse)').matches;
  try {
    if (touch && file && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Base Home Exercise backup' });
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    db.settings.lastExport = Date.now(); save(); render(); toast('Backup exported');
  } catch (e) {
    if (e && e.name !== 'AbortError') toast('Export failed');
  }
}

function importData(text) {
  let p;
  try { p = JSON.parse(text); } catch (e) { toast('That file isn’t a valid backup.'); return; }
  const d = p && p.app === APP_ID ? p.data : null;
  if (!d || !Array.isArray(d.templates) || !Array.isArray(d.sessions)) { toast('That file isn’t a Base Home Exercise backup.'); return; }
  const when = p.exportedAt ? new Date(p.exportedAt).toLocaleDateString() : 'unknown date';
  if (!confirm(`Merge backup from ${when} (${d.sessions.length} workouts, ${d.templates.length} routines) into this device?`)) return;
  const sids = new Set(db.sessions.map((s) => s.id));
  let added = 0;
  for (const s of d.sessions) if (s && s.id && Array.isArray(s.sets) && !sids.has(s.id)) { db.sessions.push(s); added++; }
  db.sessions.sort((a, b) => a.startedAt - b.startedAt);
  for (const t of d.templates) {
    if (!t || !t.id || !Array.isArray(t.exercises)) continue;
    const i = db.templates.findIndex((x) => x.id === t.id);
    if (i >= 0) db.templates[i] = t; else db.templates.push(t);
  }
  save(); render(); toast(`Imported ${added} new workout${added === 1 ? '' : 's'}`);
}

/* ---------- Router ---------- */

function render() {
  const [page, arg] = (location.hash.slice(1) || 'workout').split('/');
  let html, title, tab = page;
  switch (page) {
    case 'history': html = viewHistory(); title = 'History'; break;
    case 'settings': html = viewSettings(); title = 'Settings'; break;
    case 'summary': html = viewSummary(arg); title = 'Summary'; tab = 'history'; break;
    case 'edit': html = viewEdit(arg); title = 'Edit workout'; tab = 'settings'; break;
    default:
      tab = 'workout';
      if (db.active) { html = viewWorkout(); title = db.active.tpl.name; }
      else { html = viewStart(); title = 'Workout'; }
  }
  if (page !== 'edit') editing = null;
  main.innerHTML = html;
  titleEl.textContent = title;
  document.title = page === 'workout' || !page ? 'Base Home Exercise' : `${title} · Base Home Exercise`;
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  document.querySelector('.live-dot').hidden = !db.active;
  tick();
}

let lastPage = null;
window.addEventListener('hashchange', () => {
  const page = location.hash.slice(1).split('/')[0];
  render();
  if (page !== lastPage) window.scrollTo(0, 0);
  lastPage = page;
});

/* ---------- Events ---------- */

main.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const { action, id } = el.dataset;
  const a = db.active;
  switch (action) {
    case 'start': startWorkout(); break;
    case 'pick': db.selectedTemplateId = id; save(); render(); break;
    case 'select': if (a) { a.current = +el.dataset.index; a.complete = false; save(); render(); } break;
    case 'step': {
      const ex = a.tpl.exercises.find((e) => e.id === id);
      const d = draftFor(ex); const f = el.dataset.field;
      d[f] = Math.max(0, Math.round((num(d[f]) + num(el.dataset.delta)) * 10) / 10);
      save();
      const input = document.getElementById(`f-${f}-${id}`); if (input) input.value = trim(d[f]);
      const hb = main.querySelector(`[data-action="hold"][data-id="${id}"]`); if (hb) hb.textContent = `▶ Start ${trim(d.seconds)}s`;
      break;
    }
    case 'log': unlockAudio(); logSet(id); break;
    case 'hold': startHold(id); break;
    case 'cancel-hold': if (a) { a.hold = null; save(); render(); } break;
    case 'skip-rest': if (a) { a.rest = null; save(); render(); } break;
    case 'pause': togglePause(); break;
    case 'finish': finishWorkout(); break;
    case 'discard': discardWorkout(); break;
    case 'undo': undoLast(); break;
    case 'delete-session':
      if (confirm('Delete this workout from history?')) { db.sessions = db.sessions.filter((s) => s.id !== id); save(); location.hash = 'history'; }
      break;
    case 'sound': db.settings.sound = el.checked; save(); if (el.checked) { unlockAudio(); beep(); } break;
    case 'units': db.settings.units = el.dataset.u; save(); render(); break;
    case 'export': exportData(); break;
    case 'import': document.getElementById('import-file').click(); break;
    case 'reset':
      if (confirm('Erase every workout and routine on this device? Export a backup first if you might want them.') && confirm('Really erase everything?')) {
        localStorage.removeItem(KEY); db = seed(); save(); location.hash = 'workout'; render(); toast('All data erased');
      }
      break;
    case 'new-template': {
      const t = { id: uid(), name: 'New workout', rounds: 3, minutes: 20, exercises: [mkEx('Exercise 1', 'reps', 10)] };
      db.templates.push(t); save(); location.hash = `edit/${t.id}`; break;
    }
    // Template editor
    case 'tstep': {
      const f = el.dataset.f; const lim = f === 'rounds' ? [1, 10] : [1, 120];
      editing[f] = clamp(editing[f] + +el.dataset.d, ...lim); render(); break;
    }
    case 'eadd': editing.exercises.push(mkEx('', 'reps', 10)); render(); main.querySelectorAll('[data-efield="name"]').forEach((x, i, all) => { if (i === all.length - 1) x.focus(); }); break;
    case 'edel': editing.exercises.splice(+el.dataset.i, 1); render(); break;
    case 'emove': {
      const i = +el.dataset.i; const j = i + +el.dataset.d; const xs = editing.exercises;
      if (j >= 0 && j < xs.length) { [xs[i], xs[j]] = [xs[j], xs[i]]; render(); }
      break;
    }
    case 'tsave': {
      editing.name = editing.name.trim() || 'Workout';
      editing.exercises = editing.exercises.filter((e) => e.name.trim()).map((e) => ({ ...e, name: e.name.trim(), notes: (e.notes || '').trim(), link: /^https?:\/\//i.test((e.link || '').trim()) ? e.link.trim() : '' }));
      if (!editing.exercises.length) { toast('Add at least one exercise.'); return; }
      const i = db.templates.findIndex((t) => t.id === editing.id);
      if (i >= 0) db.templates[i] = editing; else db.templates.push(editing);
      editing = null; save(); toast('Saved'); history.length > 1 ? history.back() : (location.hash = 'settings');
      break;
    }
    case 'tdelete':
      if (confirm(`Delete “${editing.name}”? Past workouts stay in history.`)) {
        db.templates = db.templates.filter((t) => t.id !== editing.id);
        if (db.selectedTemplateId === editing.id) db.selectedTemplateId = db.templates[0].id;
        editing = null; save(); location.hash = 'settings';
      }
      break;
  }
});

main.addEventListener('input', (ev) => {
  const el = ev.target;
  if (el.dataset.draft && db.active) {
    const ex = db.active.tpl.exercises.find((e) => e.id === el.dataset.id);
    if (ex) { draftFor(ex)[el.dataset.draft] = Math.max(0, num(el.value)); save(); }
    const hb = main.querySelector(`[data-action="hold"][data-id="${el.dataset.id}"]`);
    if (hb && el.dataset.draft === 'seconds') hb.textContent = `▶ Start ${trim(num(el.value))}s`;
  } else if (el.dataset.tfield && editing) {
    editing[el.dataset.tfield] = el.value;
  } else if (el.dataset.efield && editing) {
    const e = editing.exercises[+el.dataset.i]; const f = el.dataset.efield;
    if (f === 'perSide') e[f] = el.checked;
    else if (f === 'target' || f === 'weight' || f === 'sets' || f === 'rest') e[f] = Math.max(0, num(el.value));
    else e[f] = el.value;
  }
});
main.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.dataset.efield === 'type' && editing) render(); // show/hide weight field
});
// Select the number when tapping into a stepper input so it can be typed over.
main.addEventListener('focusin', (ev) => { if (ev.target.matches('.stepper input')) ev.target.select(); });

document.getElementById('import-file').addEventListener('change', async (ev) => {
  const f = ev.target.files[0]; ev.target.value = '';
  if (f) importData(await f.text());
});

// Keep the clock right when coming back to the tab.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tick(); });
window.addEventListener('storage', (e) => { if (e.key === KEY) { db = load(); render(); } });

render();
if (db.active && !db.active.pausedAt) keepAwake(true);

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
