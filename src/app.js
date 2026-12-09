import * as E from './engine.js?v=20261209b';
import { Intervals, toEvent, extId, syncThresholds } from './intervals.js?v=20261209b';
import { askCoach, validateChanges, MODELS } from './coach.js?v=20261209b';
import * as F from './feedback.js?v=20261209b';

// ---------- opslag op je telefoon ----------
const KEY = 'tc.v1';
const fresh = () => ({ profile: structuredClone(E.DEFAULT_PROFILE), avail: {}, overrides: {}, log: {}, pushed: {}, keys: { intervals: '', anthropic: '', proxy: '', model: 'claude-haiku-5-5' }, autoPush: true, coach: null, feel: {}, tweak: null, sugDone: {}, analysis: {}, feelSeen: '', seen: {} });
let S = (() => { try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) { const f = fresh(); return { ...f, ...s, profile: { ...f.profile, ...s.profile, goals: { ...f.profile.goals, ...s.profile?.goals }, tested: { ...f.profile.tested, ...s.profile?.tested } }, keys: { ...f.keys, ...s.keys } }; } } catch {} return fresh(); })();
const PUSH0 = { on: { week: true, avond: true, ochtend: true, waarsch: true, overzicht: true, cijfer: false }, avond: 20, ochtend: 7 };
S.push = { ...PUSH0, ...(S.push || {}), on: { ...PUSH0.on, ...(S.push?.on || {}) } };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };

const D = { acts: [], well: [], events: [], demo: true, loaded: false, error: null, lastFetch: null };
let PLAN = [];
const T = () => E.todayLocal();
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = () => (S.keys.intervals ? new Intervals({ key: S.keys.intervals.trim(), proxy: S.keys.proxy.trim() }) : null);
const DAYS = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];
const dayName = (d) => ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'][E.weekday(d)];
const dLabel = (d) => d === T() ? 'Vandaag' : d === E.addDays(T(), 1) ? 'Morgen' : `${dayName(d)} ${E.toDate(d).getUTCDate()} ${['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'][E.toDate(d).getUTCMonth()]}`;

function toast(msg, ms = 3200) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), ms); }
function setSync(state, text) { $('#sync').innerHTML = `<span class="dot ${state}"></span><span>${esc(text)}</span>`; }

// ---------- voorbeelddata als er nog geen sleutel is ----------
function demoData() {
  const p = S.profile; const acts = [], well = []; let ctl = 28, atl = 30; let seed = 3; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const start = E.addDays(T(), -120); const hist = []; const demoTested = { run: start, bike: start };
  for (let i = 0; i < 120; i++) {
    const d = E.addDays(start, i);
    const pl = E.plan({ profile: { ...p, tested: { ...demoTested } }, history: hist, fitness: { ctl, atl }, from: d, days: 1 })[0];
    let load = 0;
    if (pl.sport !== 'rest' && r() > 0.12) {
      const f = 0.85 + r() * 0.3; const min = pl.min * f; load = pl.load * f * (0.9 + r() * 0.2);
      const a = { id: 'demo' + i, start_date_local: d + 'T07:30:00', type: pl.sport === 'run' ? 'Run' : 'Ride', name: pl.title, moving_time: min * 60, icu_training_load: Math.round(load), icu_intensity: pl.hard ? 90 : 68, average_heartrate: pl.hard ? 158 : 136, distance: pl.sport === 'run' ? min / 5 * 1000 : min / 60 * 29000 };
      acts.push(a); hist.push(E.normActivity(a));
      if (pl.test) demoTested[pl.sport] = d;
      S.log[d] = S.log[d] || { sport: pl.sport, key: pl.key, title: pl.title, min: pl.min, load: pl.load, hard: pl.hard, demo: true };
    }
    ({ ctl, atl } = E.stepFitness(ctl, atl, load));
    well.push({ id: d, ctl, atl });
  }
  return { acts, well };
}

// ---------- data ophalen ----------
async function refresh(quiet) {
  const a = api();
  if (!a) {
    for (const k of Object.keys(S.log)) if (S.log[k].demo) delete S.log[k];
    Object.assign(D, demoData(), { demo: true, loaded: true, error: null }); setSync('warn', 'Voorbeelddata'); return;
  }
  setSync('', 'Ophalen...');
  try {
    const oldest = E.addDays(T(), -180), newest = E.addDays(T(), 14);
    const [acts, well, events] = await Promise.all([a.activities(oldest, T()), a.wellness(oldest, T()), a.events(E.addDays(T(), -60), newest)]);
    for (const k of Object.keys(S.log)) if (S.log[k].demo) delete S.log[k];
    Object.assign(D, { acts: acts || [], well: well || [], events: events || [], demo: false, loaded: true, error: null, lastFetch: new Date() });
    setSync('on', 'Bijgewerkt ' + new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }));
  } catch (e) {
    D.error = e.message; setSync('err', 'Niet verbonden'); if (!quiet) toast(e.message, 6000);
    if (!D.loaded) Object.assign(D, demoData(), { demo: true, loaded: true });
  }
}

const history = () => D.acts.map(E.normActivity).filter((a) => a.sport !== 'other' || a.load > 0);
function fitnessToday() {
  const w = [...D.well].filter((x) => x.ctl != null).sort((a, b) => (a.id < b.id ? -1 : 1));
  const last = w[w.length - 1];
  return last ? { ctl: last.ctl, atl: last.atl } : { ctl: 30, atl: 30 };
}

// ---------- plan maken ----------
function replan() {
  const base = E.plan({ profile: S.profile, avail: S.avail, history: history(), fitness: fitnessToday(), from: T(), days: 7 });
  PLAN = base.map((d) => {
    const o = S.overrides[d.date];
    if (!o || d.key === 'done' || d.race) return d;
    const av = E.availFor(d.date, S.profile, S.avail);
    if (o.sport === 'rest') return { ...d, sport: 'rest', key: 'rest', title: 'Rust', why: o.why || 'Door jou of de coach op rust gezet.', min: 0, load: 0, steps: undefined, text: undefined, override: true };
    const s = E.buildSession(d.date, o.sport, o.key, Math.min(o.min || av.min, av.min), S.profile);
    return s && s.min <= av.min + 0.5 ? { ...s, why: o.why || s.why, override: true, avail: av } : d;
  });
  if (S.tweak && S.tweak.until < T()) S.tweak = null;
  PLAN = F.applyTweak(PLAN, S.tweak, S.profile, T());
  for (const k of Object.keys(S.overrides)) if (k < T()) delete S.overrides[k];
  // log van wat er gepland stond, voor de uitvoeringscheck later
  if (PLAN[0]?.test) { S.profile.testPlanned = { ...(S.profile.testPlanned || {}), [PLAN[0].sport]: PLAN[0].date }; }
  syncNote();
  const t = PLAN[0]; if (t && t.key !== 'done') S.log[t.date] = t.sport === 'rest' ? { sport: 'rest' } : { sport: t.sport, key: t.key, title: t.title, min: t.min, load: t.load, hard: t.hard, test: !!t.test, long: !!t.long, steps: t.steps };
  save();
}

// ---------- doorsturen naar Intervals.icu (en dus Edge en Watch) ----------
let pushTimer;
function schedulePush() { if (!S.keys.intervals || !S.autoPush) return; clearTimeout(pushTimer); setSync('', 'Wijziging klaarzetten...'); pushTimer = setTimeout(() => push(true), 1500); }
async function push(quiet) {
  const a = api(); if (!a) { toast('Vul eerst je Intervals.icu API sleutel in bij Instellingen.'); location.hash = 'instellingen'; return; }
  const items = PLAN.filter((d) => d.sport !== 'rest' && !d.race && d.key !== 'done');
  const removeDates = PLAN.filter((d) => (d.sport === 'rest' || d.key === 'done') && S.pushed[d.date] && d.date >= T()).map((d) => d.date);
  setSync('', 'Versturen...');
  try {
    if (items.length) await a.upsert(items.map(toEvent));
    if (removeDates.length) await a.remove(removeDates.map(extId));
    for (const d of items) S.pushed[d.date] = d.key + d.min; for (const d of removeDates) delete S.pushed[d];
    for (const k of Object.keys(S.pushed)) if (k < E.addDays(T(), -3)) delete S.pushed[k];
    save();
    // controle: heeft Intervals.icu de stappen herkend?
    const ev = await a.events(T(), E.addDays(T(), 7));
    const mine = (ev || []).filter((e) => String(e.external_id || '').startsWith('tc-'));
    const bad = mine.filter((e) => e.workout_doc && !(e.workout_doc.steps || []).length);
    D.events = ev || D.events;
    setSync(bad.length ? 'warn' : 'on', bad.length ? `${bad.length} training(en) zonder stappen` : `${items.length} trainingen verstuurd`);
    if (!quiet || bad.length) toast(bad.length ? 'Intervals.icu herkende niet alle stappen. Controleer de drempelwaarden in Instellingen.' : 'Verstuurd. Je Edge haalt ze zelf op. Voor je Watch: open Conditie en tik bij de training op Voeg toe aan Work-out-app.', 5000);
  } catch (e) { setSync('err', 'Versturen mislukt'); toast(e.message, 6000); }
}

// ---------- tekenen: trainingsprofiel ----------
const LVL = (s) => { const v = s.if ?? 0.7; return Math.max(0.18, Math.min(1, (v - 0.45) / 0.65)); };
const flatSteps = (steps = []) => steps.flatMap((s) => (s.repeat ? Array.from({ length: s.repeat }, () => s.steps).flat() : [s]));
function profileSvg(sess, cls = '') {
  const fl = flatSteps(sess.steps); const tot = fl.reduce((a, s) => a + s.min, 0) || 1;
  return `<div class="prof ${cls}" aria-hidden="true">${fl.map((s) => `<i style="flex:${(s.min / tot).toFixed(4)} 0 0;height:${Math.round(LVL(s) * 100)}%;opacity:${(0.45 + LVL(s) * 0.55).toFixed(2)}"></i>`).join('')}</div>`;
}
function stepList(sess) {
  const p = S.profile; let html = '';
  const li = (s) => `<li><span class="t">${esc(s.min >= 1 ? Math.round(s.min) + ' min' : Math.round(s.min * 60) + ' s')}</span><span>${esc(s.label)}</span><span class="x">${esc(E.describeTarget(s.t, p))}</span></li>`;
  for (const s of sess.steps || []) html += s.repeat ? `<li class="rep">${s.repeat} keer</li>${s.steps.map(li).join('')}` : li(s);
  return `<ul class="steps">${html}</ul>`;
}

// ---------- beschikbaarheid invoeren ----------
const MINS = [0, 30, 45, 60, 75, 90, 120, 150, 180, 240];
function availEditor(date) {
  const av = E.availFor(date, S.profile, S.avail);
  return `<div class="stack" data-av="${date}" style="gap:10px">
    <div class="seg" role="group" aria-label="Sport">${['run', 'bike', 'any', 'rest'].map((v) => `<button type="button" data-v="${v}" class="${av.sport === v ? 'on' : ''}">${{ run: 'Lopen', bike: 'Fietsen', any: 'Coach kiest', rest: 'Rust' }[v]}</button>`).join('')}</div>
    <div class="chips" role="group" aria-label="Minuten">${MINS.map((m) => `<button type="button" class="chip ${+av.min === m ? 'on' : ''}" data-m="${m}">${m ? (m >= 60 ? (m / 60).toString().replace('.', ',') + ' u' : m + ' min') : 'geen'}</button>`).join('')}</div>
    <div class="row"><label class="f" style="flex:1">Andere tijd (min)<input type="number" inputmode="numeric" min="0" max="480" step="5" value="${+av.min}" data-min></label>
    <label class="f" style="flex:1">Starttijd<input type="time" value="${esc(av.time)}" data-time></label></div>
    ${av.custom ? `<button type="button" class="btn ghost" data-reset>Terug naar standaardweek</button>` : ''}
  </div>`;
}
function bindAvail(root) {
  root.querySelectorAll('[data-av]').forEach((box) => {
    const date = box.dataset.av;
    const cur = () => ({ ...E.availFor(date, S.profile, S.avail) });
    const set = (patch) => { const a = { ...cur(), ...patch }; S.avail[date] = { min: a.min, sport: a.sport, time: a.time }; delete S.overrides[date]; replan(); render(); schedulePush(); };
    box.querySelectorAll('.seg button').forEach((b) => b.onclick = () => set({ sport: b.dataset.v }));
    box.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => set({ min: +b.dataset.m }));
    const mi = box.querySelector('[data-min]'); mi.onchange = () => set({ min: Math.max(0, Math.min(480, +mi.value || 0)) });
    const ti = box.querySelector('[data-time]'); ti.onchange = () => set({ time: ti.value });
    const rs = box.querySelector('[data-reset]'); if (rs) rs.onclick = () => { delete S.avail[date]; delete S.overrides[date]; replan(); render(); schedulePush(); };
  });
}

// ---------- uitvoering ----------
function executions(days = 28) {
  const acts = history(); const out = [];
  for (let i = days; i >= 1; i--) {
    const d = E.addDays(T(), -i); const planned = S.log[d] || plannedFromEvents(d);
    const done = acts.filter((a) => a.date === d);
    if (!planned || planned.sport === 'rest') { if (done.length) out.push({ date: d, extra: true, act: done[0] }); continue; }
    const act = done.find((a) => a.sport === planned.sport) || done[0];
    out.push({ date: d, planned, act, res: E.scoreExecution(planned, act) });
  }
  return out;
}
function plannedFromEvents(d) {
  const e = D.events.find((x) => String(x.start_date_local).slice(0, 10) === d && String(x.external_id || '').startsWith('tc-'));
  if (!e) return null;
  const min = (e.moving_time || 0) / 60, load = e.icu_training_load || 0;
  return { sport: E.sportOf(e.type), title: e.name, min, load, hard: min ? load / (min / 60) >= 75 : false };
}

// ---------- terugkoppeling per training ----------
const isStrava = (a) => String(a.source || '').toUpperCase() === 'STRAVA' || !!a._note;
const actDate = (a) => String(a.start_date_local).slice(0, 10);
function plannedSteps(act) {
  const date = actDate(act), sp = E.sportOf(act.type);
  const ev = D.events.find((e) => act.paired_event_id && e.id === act.paired_event_id) || D.events.find((e) => String(e.start_date_local).slice(0, 10) === date && String(e.external_id || '').startsWith('tc-') && E.sportOf(e.type) === sp);
  if (ev?.workout_doc?.steps?.length) { const f = F.flatWorkoutDoc(ev.workout_doc, S.profile); if (f.length) return f; }
  const l = S.log[date];
  if (l && l.sport === sp) {
    if (l.steps) return F.flatPlan(l.steps, S.profile);
    const b = l.key && E.buildSession(date, l.sport, l.key, l.min, S.profile); if (b) return F.flatPlan(b.steps, S.profile);
  }
  return null;
}
// Voorbeelddata: nep hartslag en tempo rond het doel, met af en toe een blok te snel.
function demoStreams(plan, seed) {
  let r = seed; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  const time = [], hr = [], v = [], w = []; let t = 0; const off = rnd() < 0.5;
  plan.forEach((b, i) => { const g = b.target; const mid = g ? (g.onlyMax ? g.hi - 8 : (g.lo + g.hi) / 2) : 0; const push = off && b.role === 'main' && rnd() < 0.5;
    for (let k = 0; k < b.sec; k += 5) { time.push(t + k); const n = (rnd() - 0.5) * 6;
      hr.push(g?.kind === 'hr' ? mid + n + (push ? 9 : 0) + (b.role === 'cool' && off ? 12 : 0) : 150 + n); v.push(g?.kind === 'pace' ? 1000 / (mid + n - (push ? 14 : 0)) : 2.8); w.push(g?.kind === 'pow' ? mid + n * 3 : null); }
    t += b.sec; });
  return { time, hr, v, w };
}
const busy = new Set();
async function analyzeAct(act) {
  const id = act.id; if (!id || S.analysis[id] || busy.has(id)) return;
  if (isStrava(act)) { S.analysis[id] = { none: 'strava' }; save(); return; }
  const plan = plannedSteps(act); if (!plan) { S.analysis[id] = { none: 'plan' }; save(); return; }
  busy.add(id);
  try {
    const st = D.demo ? demoStreams(plan, String(id).length * 7919 + (+String(id).replace(/\D/g, '') || 1)) : F.readStreams(await api().streams(id));
    const r = st ? F.analyze({ plan, streams: st, sport: E.sportOf(act.type) }) : null;
    S.analysis[id] = r ? { cijfer: r.cijfer, label: r.label, bars: r.bars, tips: r.tips, test: r.test,
      blocks: r.blocks.map((b) => ({ label: b.label, role: b.role, kind: b.target?.kind || '', target: b.target ? F.fmtTarget(b.target) : '', avg: b.avg != null ? F.fmtVal(b.target.kind, b.avg) : '', status: b.status, inPct: b.inPct ?? null })) } : { none: 'data' };
    const ks = Object.keys(S.analysis); if (ks.length > 60) for (const k of ks.slice(0, ks.length - 60)) delete S.analysis[k];
    save();
  } catch (e) { /* netwerkfout: niet onthouden, volgende keer opnieuw */ } finally { busy.delete(id); }
}
const tone = (c) => (c >= 8 ? 'top' : c >= 6.5 ? 'ok' : c >= 5 ? 'meh' : 'miss');
const nl1 = (x) => String(x).replace('.', ',');
// Cijfer voor een uitvoering: uit de analyse, anders op duur en belasting.
function cijferOf(x) { const an = x.act && S.analysis[x.act.id]; return an?.cijfer ?? (x.act ? F.cijferFromPct(x.res.score) : null); }

const STATUS = { goed: ['goed', 'top'], wisselend: ['wisselend', 'meh'], 'niet gedaan': ['niet gedaan', 'miss'], 'geen doel': ['vrij', ''], 'geen data': ['geen data', ''] };
function scoreCard(act, opts = {}) {
  const date = actDate(act); const n = E.normActivity(act); const an = S.analysis[act.id];
  if (!an && !busy.has(act.id)) analyzeAct(act).then(() => { if (S.analysis[act.id]) render(); });
  const planned = S.log[date] || plannedFromEvents(date);
  const fb = !an?.cijfer && planned && planned.sport !== 'rest' ? E.scoreExecution(planned, n) : null;
  const c = an?.cijfer ?? (fb ? F.cijferFromPct(fb.score) : null);
  const feel = S.feel[date];
  const note = an?.none === 'strava' ? 'Deze training kwam via Strava binnen. Strava laat Intervals.icu de details niet doorgeven, dus het cijfer is alleen op duur en belasting. Neem op met de Work-out app voor een cijfer per blok.'
    : an?.none === 'plan' ? 'Er stond voor deze dag geen training van de app, dus er is niets om mee te vergelijken.'
    : an?.none === 'data' ? 'Deze training heeft geen hartslag of tempo per seconde. Het cijfer is op duur en belasting.' : '';
  const rows = (an?.blocks || []).filter((b) => b.kind).map((b) => { const [w, t] = STATUS[b.status] || [b.status.replace('hartslag ', ''), 'meh'];
    return `<tr><td>${esc(b.label)}</td><td>${esc(b.target)}</td><td>${esc(b.avg || '–')}</td><td><span class="st c-${t}">${esc(w)}</span></td></tr>`; }).join('');
  return `<div class="card stack sc" data-sc="${esc(act.id)}">
    <div class="row between"><span class="small">${esc(opts.kicker || 'Laatste training')} · ${esc(dLabel(date))}</span>
      ${rows || an?.tips ? `<button class="ib" data-more aria-expanded="false" aria-label="Uitleg per blok tonen">i</button>` : ''}</div>
    <div class="sc-head"><div class="sc-num ${c != null ? 'c-' + tone(c) : ''}">${c != null ? nl1(c) : busy.has(act.id) ? '…' : '–'}</div>
      <div><b>${esc(n.name || planned?.title || 'Training')}</b><div class="small">${esc(an?.label || (fb ? fb.label + ' uitgevoerd' : busy.has(act.id) ? 'Bezig met beoordelen' : ''))}${feel ? ' · voelde ' + esc(F.FEEL[feel].toLowerCase()) : ''}</div></div></div>
    ${(an?.bars || []).map((b) => `<div class="sbar"><div class="row between"><span>${esc(b.label)}</span><b>${b.pct}%</b></div><div class="track"><i class="c-${b.pct >= 80 ? 'top' : b.pct >= 60 ? 'ok' : 'meh'}" style="width:${b.pct}%"></i></div></div>`).join('')}
    ${an?.tips ? `<p class="tip">${esc(an.tips[0])}</p>` : ''}
    <div class="more" hidden>
      ${rows ? `<table class="blk"><thead><tr><th>Blok</th><th>Doel</th><th>Gedaan</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : ''}
      ${(an?.tips || []).slice(1).map((t) => `<p class="tip">${esc(t)}</p>`).join('')}
      <p class="small">Het cijfer kijkt hoeveel tijd je binnen je doel bleef, en of je de hele training afmaakte. Zware blokken tellen het zwaarst.</p>
    </div>
    ${note ? `<p class="small">${esc(note)}</p>` : ''}
    ${opts.feel !== false ? `<div class="feel" data-feel="${date}"><span class="small">${feel ? 'Gevoel aanpassen' : 'Hoe voelde het?'}</span><div class="grid2">${[1, 2, 3, 4].map((v) => `<button class="chip ${feel === v ? 'on' : ''}" data-f="${v}">${F.FEEL[v]}</button>`).join('')}</div></div>` : ''}
  </div>`;
}
function bindScore(root) {
  root.querySelectorAll('.sc [data-more]').forEach((b) => b.onclick = () => { const m = b.closest('.sc').querySelector('.more'); m.hidden = !m.hidden; b.setAttribute('aria-expanded', String(!m.hidden)); b.classList.toggle('on', !m.hidden); });
  root.querySelectorAll('[data-feel] [data-f]').forEach((b) => b.onclick = () => { const d = b.closest('[data-feel]').dataset.feel; S.feel[d] = +b.dataset.f; save(); render(); toast('Dank je. De app houdt hier rekening mee.'); });
}

// ---------- herstelmeter ----------
const ZONE = (f) => (f > -20 ? 'zwaar' : f > -30 ? 'rustig' : 'rust');
function readiness() {
  const w = [...D.well].filter((x) => x.ctl != null).sort((a, b) => (a.id < b.id ? -1 : 1)).slice(-15);
  const past = w.map((x) => ({ d: String(x.id).slice(0, 10), f: x.ctl - x.atl }));
  let { ctl, atl } = fitnessToday(); const fut = [{ d: T(), f: ctl - atl }];
  for (const d of PLAN.slice(1)) { ({ ctl, atl } = E.stepFitness(ctl, atl, d.load || 0)); fut.push({ d: d.date, f: ctl - atl }); }
  const pts = [...past.filter((x) => x.d < T()), ...fut]; const n = pts.length; const iT = n - fut.length;
  const lo = Math.min(-40, ...pts.map((x) => x.f - 5)), hi = Math.max(15, ...pts.map((x) => x.f + 5));
  const W = 340, H = 128, top = 6, bot = 88, split = W * 0.36; const X = (i) => i <= iT ? 6 + (split - 6) * (iT ? i / iT : 1) : split + (W - 14 - split) * ((i - iT) / Math.max(1, n - 1 - iT)); const Y = (f) => top + (hi - f) / (hi - lo) * (bot - top);
  const line = (a) => a.map((x, k) => `${X(x.i).toFixed(1)},${Y(x.f).toFixed(1)}`).join(' ');
  const P = pts.map((x, i) => ({ ...x, i }));
  const tag = (d) => d.key === 'done' ? ['klaar', 'rust'] : d.race ? ['race', 'zwaar'] : d.sport === 'rest' ? ['rust', 'rust'] : d.test ? ['test', 'zwaar'] : d.hard ? ['zwaar', 'zwaar'] : d.long ? ['lang', 'lang'] : ['rustig', 'rustig'];
  const next = PLAN.findIndex((d) => d.hard || d.test || d.race);
  const t0 = PLAN[0]; const nowTxt = t0.sport === 'rest' ? (t0.key === 'done' ? 'Vandaag al getraind' : 'Vandaag rust') : t0.hard || t0.test ? 'Vandaag zwaar' : 'Vandaag rustig';
  const nextTxt = next === 0 ? 'Je bent fris genoeg voor een zware training.' : next > 0 ? `Weer zwaar: ${dayName(PLAN[next].date)}.` : 'Deze week geen zware training meer gepland.';
  const z = ZONE(fut[0].f);
  return `<div class="card stack meter">
    <div class="row between"><h2>${esc(nowTxt)}</h2><span class="pill c-${next === 0 ? 'top' : 'meh'}">${esc(nextTxt)}</span></div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Vorm van de afgelopen twee weken en de komende week">
      <rect x="0" y="${top}" width="${W}" height="${(Y(-20) - top).toFixed(1)}" class="zb g"/><rect x="0" y="${Y(-20).toFixed(1)}" width="${W}" height="${(Y(-30) - Y(-20)).toFixed(1)}" class="zb o"/><rect x="0" y="${Y(-30).toFixed(1)}" width="${W}" height="${(bot - Y(-30)).toFixed(1)}" class="zb r"/>
      <polyline points="${line(P.slice(0, iT + 1))}" class="ln"/><polyline points="${line(P.slice(iT))}" class="ln dash"/>
      <line x1="${X(iT)}" x2="${X(iT)}" y1="${top}" y2="${bot}" class="now"/><circle cx="${X(iT)}" cy="${Y(fut[0].f).toFixed(1)}" r="5" class="dotnow"/>
      ${PLAN.map((d, k) => { const [t, c] = tag(d); const x = X(iT + k).toFixed(1); return `<text x="${x}" y="${bot + 16}" text-anchor="middle" class="dl${k === 0 ? ' b' : ''}">${k === 0 ? 'nu' : DAYS[E.weekday(d.date)]}</text><text x="${x}" y="${bot + 32}" text-anchor="middle" class="dt ${c}">${t}</text>`; }).join('')}
      <text x="6" y="${bot + 16}" class="dl">2 weken terug</text>
    </svg>
    <div class="zleg"><span class="g">zwaar kan</span><span class="o">alleen rustig</span><span class="r">rust nodig</span></div>
    <p class="small">Doorgetrokken is hoe je vorm liep, gestippeld is wat er komt als je het schema volgt. Je vorm is nu ${Math.round(fut[0].f)}: ${z === 'zwaar' ? 'fris genoeg voor zwaar werk' : z === 'rustig' ? 'je lichaam is nog aan het herstellen' : 'je hebt rust nodig'}.</p>
  </div>`;
}

// ---------- voorstellen en meldingen ----------
function proposals() {
  const out = []; const p = S.profile;
  if (D.demo) return out;
  const sugs = F.thresholdSuggestions(D.acts, p, T()).filter((x) => { const d = S.sugDone[x.key]; return d == null || (x.key === 'thrPace' ? x.to < d : x.to > d); });
  for (const x of sugs) out.push({ id: 's:' + x.key, title: x.title, text: x.text, why: x.why, yes: 'Ja, aanpassen', act: async (ok) => { S.sugDone[x.key] = x.to; if (ok) { p[x.key] = x.to; save(); replan(); render(); toast('Aangepast. Je trainingen zijn bijgewerkt.'); if (api()) try { await syncThresholds(api(), p); schedulePush(); } catch (e) { toast(e.message); } } else { save(); render(); } } });
  const adv = F.feelAdvice(S.feel, S.log, T());
  if (adv && !S.tweak && S.feelSeen !== adv.dates.join()) out.push({ id: 'feel', title: adv.dir < 0 ? 'Even wat lichter?' : 'Mag het wat zwaarder?', text: adv.why, yes: adv.dir < 0 ? 'Ja, lichter' : 'Ja, zwaarder', act: (ok) => { S.feelSeen = adv.dates.join(); if (ok) S.tweak = { dir: adv.dir, until: E.addDays(T(), 6) }; save(); replan(); render(); if (ok) schedulePush(); } });
  const actDates = new Set(history().map((a) => a.date));
  for (const m of F.missedSessions(S.log, actDates, T())) { if (S.seen['m' + m.date]) continue; const back = F.whereBack(m, PLAN);
    out.push({ id: 'm' + m.date, info: true, title: `${m.title || 'Training'} gemist`, text: `Op ${dayName(m.date)} stond ${m.title ? m.title.toLowerCase() : 'een training'} gepland. ${back ? (back.key === m.key ? `Hij komt terug op ${dayName(back.date)}.` : `Op ${dayName(back.date)} staat je volgende zware ${back.sport === 'run' ? 'loop' : 'fiets'}training: ${back.title.toLowerCase()}.`) : 'Het schema loopt gewoon verder richting je doel.'}`, act: () => { S.seen['m' + m.date] = 1; save(); render(); } }); }
  if (S.tweak) out.push({ id: 'tw', info: true, undo: true, title: S.tweak.dir < 0 ? 'Week iets lichter gemaakt' : 'Week iets zwaarder gemaakt', text: `Geldt tot en met ${dayName(S.tweak.until)}.`, act: () => { S.tweak = null; save(); replan(); render(); schedulePush(); } });
  return out;
}
function proposalCards() {
  const ps = proposals(); if (!ps.length) return '';
  return ps.map((x, i) => `<div class="card stack prop" data-prop="${i}"><b>${esc(x.title)}</b><p class="small" style="color:var(--ink)">${esc(x.text)}</p>${x.why ? `<p class="small">${esc(x.why)}</p>` : ''}
    <div class="grid2">${x.info ? `<button class="btn ghost" data-yes>${x.undo ? 'Ongedaan maken' : 'Oké'}</button>` : `<button class="btn" data-yes>${esc(x.yes)}</button><button class="btn ghost" data-no>Nee</button>`}</div></div>`).join('');
}
function bindProps(root) {
  const ps = proposals();
  root.querySelectorAll('[data-prop]').forEach((c) => { const x = ps[+c.dataset.prop]; if (!x) return; c.querySelector('[data-yes]').onclick = () => x.act(true); const n = c.querySelector('[data-no]'); if (n) n.onclick = () => x.act(false); });
}

// ---------- VANDAAG ----------
function renderToday() {
  const t = PLAN[0]; const el = $('#vandaag'); if (!t) return;
  const sportCls = t.sport === 'rest' ? 'rest' : t.sport;
  const needsTest = PLAN.slice(0, 1).some((d) => d.test);
  const lastTest = D.demo ? null : Object.entries(S.log).filter(([d, l]) => l.key === 'test' && d <= T() && d >= E.addDays(T(), -3) && !(S.profile.tested[l.sport] >= d) && history().some((a) => a.date === d && a.sport === l.sport)).pop();
  const last = D.acts.filter((a) => E.sportOf(a.type) !== 'other' && actDate(a) >= E.addDays(T(), -4)).sort((a, b) => (a.start_date_local < b.start_date_local ? 1 : -1))[0];
  const how = F.howText(t, S.profile);
  el.innerHTML = `<div class="stack">
    ${D.demo ? `<div class="note warn">Je ziet voorbeelddata. Vul je Intervals.icu API sleutel in bij <a href="#instellingen">Instellingen</a> om je eigen trainingen te gebruiken.</div>` : ''}
    ${D.error && !D.demo ? `<div class="note warn">${esc(D.error)}</div>` : ''}
    ${readiness()}
    ${proposalCards()}
    <article class="hero ${sportCls}">
      <div class="kicker">${esc(dLabel(t.date))} · ${esc(t.sport === 'rest' ? 'rustdag' : E.SPORT_NL[t.sport])}${t.override ? ' · aangepast' : ''}${t.tweaked ? ' · bijgestuurd' : ''}</div>
      <h1>${esc(t.title)}</h1>
      ${t.min ? `<div class="meta"><span><b>${Math.round(t.min)}</b> min</span><span><b>${t.load}</b> belasting</span>${t.hard ? '<span><b>Zwaar</b></span>' : '<span><b>Rustig</b></span>'}</div>${profileSvg(t)}` : ''}
      <p class="why"><b>Waarom</b> ${esc(t.why)}</p>
      ${how ? `<p class="why"><b>Hoe</b> ${esc(how)}</p>` : ''}
      ${t.steps ? stepList(t) : ''}
    </article>
    ${lastTest ? testCard(lastTest[1].sport, lastTest[0]) : ''}
    ${last ? scoreCard(last) : ''}
    <div class="card stack"><div class="row between"><h2>Hoeveel tijd heb je vandaag?</h2></div>
      <p class="small">Pas het gerust een uur van tevoren aan. De training past zich direct aan en gaat naar je horloge.</p>
      ${availEditor(t.date)}</div>
    <div class="row"><button class="btn" style="flex:1" id="pushBtn">${S.keys.intervals ? 'Naar Edge en Watch sturen' : 'Koppel Intervals.icu'}</button><button class="btn ghost" id="refBtn" aria-label="Opnieuw ophalen">Ververs</button></div>
    ${needsTest ? '<p class="small">Na de test haalt de app je resultaat zelf op. Je controleert het en tikt op opslaan.</p>' : ''}
    ${t.sport === 'run' ? '<p class="small">Op je Watch: open Conditie, kies de training en tik op Voeg toe aan Work-out-app. Neem op met de Work-out app, dan krijg je na afloop een cijfer per blok.</p>' : ''}
  </div>`;
  bindAvail(el); $('#pushBtn').onclick = () => push(false); $('#refBtn').onclick = async () => { await refresh(); replan(); render(); };
  bindTest(el); bindScore(el); bindProps(el);
}
function testCard(sport, date) {
  const act = D.acts.find((a) => actDate(a) === date && E.sportOf(a.type) === sport); const r = act && S.analysis[act.id]?.test;
  return `<div class="card stack" data-test="${sport}"><h2>Testresultaat ${r ? 'controleren' : 'invullen'}</h2>
    ${r ? '<p class="small">De app heeft dit uit je training gehaald. Klopt het? Tik dan op opslaan.</p>' : ''}
    ${sport === 'bike' ? `<label class="f">Gemiddeld vermogen over de 20 minuten (W)<input type="number" inputmode="numeric" data-w value="${r?.watts ?? ''}"></label>` :
    `<div class="grid2"><label class="f">Gem. tempo laatste 20 min (m:ss)<input inputmode="numeric" placeholder="4:35" data-p value="${r?.pace ? E.fmtPace(r.pace) : ''}"></label><label class="f">Gem. hartslag laatste 20 min<input type="number" inputmode="numeric" data-h value="${r?.hr ?? ''}"></label></div>`}
    <button class="btn" data-save>Opslaan en zones bijwerken</button></div>`;
}
function bindTest(root) {
  root.querySelectorAll('[data-test]').forEach((c) => c.querySelector('[data-save]').onclick = async () => {
    const sp = c.dataset.test; const p = S.profile;
    if (sp === 'bike') { const w = +c.querySelector('[data-w]').value; if (!(w > 80 && w < 600)) return toast('Vul een geldig vermogen in.'); p.ftp = E.ftpFromTest(w); }
    else { const m = /^(\d{1,2}):(\d{2})$/.exec(c.querySelector('[data-p]').value.trim()); const h = +c.querySelector('[data-h]').value; if (!m || !(h > 100 && h < 220)) return toast('Vul tempo als 4:35 en een hartslag in.'); Object.assign(p, E.runFromTest(+m[1] * 60 + +m[2], h)); }
    p.tested[sp] = T(); save(); replan(); render(); toast(sp === 'bike' ? `Nieuwe FTP: ${p.ftp} W` : `Drempeltempo ${E.fmtPace(p.thrPace)} en drempelhartslag ${p.lthr}`);
    if (api()) try { await syncThresholds(api(), p); schedulePush(); } catch (e) { toast(e.message); }
  });
}

// ---------- WEEK ----------
function renderWeek() {
  const el = $('#week'); const load = PLAN.reduce((a, d) => a + (d.load || 0), 0), min = PLAN.reduce((a, d) => a + (d.min || 0), 0);
  el.innerHTML = `<div class="stack"><div class="row between"><h1>Komende 7 dagen</h1></div>
    <p class="mute">${(Math.round(min / 6) / 10).toString().replace(".", ",")} uur training, ${load} belasting. Tik op een dag om je tijd of de training te wijzigen.</p>
    ${weekPlanner()}
    ${PLAN.map((d, i) => dayCard(d, i)).join('')}
    <button class="btn" id="pushW">${S.keys.intervals ? 'Week naar Edge en Watch sturen' : 'Koppel Intervals.icu'}</button></div>`;
  bindAvail(el);
  el.querySelectorAll('[data-wp]').forEach((b) => b.onclick = () => {
    const date = b.dataset.wp; const a = E.availFor(date, S.profile, S.avail);
    const min = Math.max(0, Math.min(240, (+a.min || 0) + (+b.dataset.d))); const sport = a.sport === 'rest' && min > 0 ? 'any' : a.sport;
    S.avail[date] = { min, sport, time: a.time }; delete S.overrides[date]; replan(); render(); schedulePush();
  });
  el.querySelectorAll('.dayhead').forEach((h) => h.onclick = () => h.parentElement.classList.toggle('open'));
  el.querySelectorAll('[data-swap]').forEach((sel) => sel.onchange = () => {
    const date = sel.dataset.swap; const [sport, key] = sel.value.split('.');
    if (!sel.value) delete S.overrides[date]; else S.overrides[date] = sport === 'rest' ? { sport: 'rest' } : { sport, key };
    replan(); render(); $(`#week [data-day="${date}"]`)?.classList.add('open'); schedulePush();
  });
  $('#pushW').onclick = () => push(false);
}
// Overzicht van de week: minuten per dag aanpassen, met per dag het advies (rust, rustig, lang, zwaar).
const dayShort = (d) => `${DAYS[E.weekday(d.date)]} ${E.toDate(d.date).getUTCDate()}`;
function weekPlanner() {
  const tag = (d) => d.key === 'done' ? ['Al getraind', 'rust'] : d.race ? ['Wedstrijd', 'zwaar'] : d.sport === 'rest' ? ['Rust', 'rust'] : d.test ? ['Test', 'zwaar'] : d.hard ? ['Zwaar', 'zwaar'] : d.long ? ['Lang', 'lang'] : ['Rustig', 'rustig'];
  const rest = PLAN.filter((d) => d.key === 'rest').map(dayShort), hard = PLAN.filter((d) => d.hard || d.test).map(dayShort);
  const adv = [];
  if (hard.length) adv.push(`Zwaar: ${hard.join(', ')}.`);
  if (rest.length) adv.push(`Rust: ${rest.join(', ')}.`);
  else { const i = PLAN.findIndex((d, k) => (d.hard || d.long) && k + 1 < PLAN.length && PLAN[k + 1].sport !== 'rest'); if (i >= 0) adv.push(`Je hebt geen rustdag. Zet ${dayShort(PLAN[i + 1])} op 0 minuten, de dag na je zwaarste training.`); }
  const rows = PLAN.map((d) => { const a = E.availFor(d.date, S.profile, S.avail); const [t, c] = tag(d);
    return `<div class="wprow"><div class="wpd"><b>${esc(dayShort(d))}</b></div>
      <button class="wpb" data-wp="${d.date}" data-d="-15" aria-label="15 minuten minder voor ${esc(dayShort(d))}">-</button><div class="wpv">${+a.min ? Math.round(a.min) + ' min' : 'geen'}</div><button class="wpb" data-wp="${d.date}" data-d="15" aria-label="15 minuten meer voor ${esc(dayShort(d))}">+</button>
      <span class="tag ${c}">${t}</span></div>`; }).join('');
  return `<div class="card stack" style="gap:6px"><h2>Jouw week</h2><p class="small">${esc(adv.join(' ')) || 'Alles staat goed verdeeld.'} Het advies past zich aan als je minuten wijzigt.</p><div>${rows}</div></div>`;
}
function dayCard(d, i) {
  const av = E.availFor(d.date, S.profile, S.avail); const dt = E.toDate(d.date);
  const opts = (sp) => Object.entries(E.LIB[sp]).filter(([, s]) => s.min <= av.min || s.test).map(([k, s]) => `<option value="${sp}.${k}" ${d.sport === sp && d.key === k && d.override ? 'selected' : ''}>${esc(s.title)}</option>`).join('');
  return `<div class="card day ${i === 0 ? 'today' : ''}" data-day="${d.date}">
    <div class="dayhead"><div class="datebox"><b>${dt.getUTCDate()}</b><span>${DAYS[E.weekday(d.date)]}</span></div>
      <div style="flex:1"><h3>${esc(d.title)}</h3><div class="row" style="gap:6px;margin-top:4px">${d.sport !== 'rest' ? `<span class="badge ${d.sport}">${esc(E.SPORT_NL[d.sport])}</span>` : ''}${d.min ? `<span class="badge">${Math.round(d.min)} min</span>` : ''}${d.hard ? '<span class="badge">zwaar</span>' : ''}${d.override ? '<span class="badge">aangepast</span>' : ''}</div></div></div>
    ${d.steps ? profileSvg(d, d.sport) : ''}
    <div class="detail"><p class="small"><b>Waarom</b> ${esc(d.why)}</p>${F.howText(d, S.profile) ? `<p class="small"><b>Hoe</b> ${esc(F.howText(d, S.profile))}</p>` : ''}${d.steps ? stepList(d) : ''}
      ${availEditor(d.date)}
      ${d.key !== 'done' && !d.race ? `<label class="f">Andere training kiezen<select data-swap="${d.date}"><option value="">Automatisch (aanrader)</option><option value="rest.rest" ${d.override && d.sport === 'rest' ? 'selected' : ''}>Rust</option><optgroup label="Hardlopen">${opts('run')}</optgroup><optgroup label="Fietsen">${opts('bike')}</optgroup></select></label>` : ''}
    </div></div>`;
}

// ---------- VOORTGANG ----------
let charts = [];
function renderDash() {
  const el = $('#dashboard'); const p = S.profile; const fit = fitnessToday(); const form = Math.round(fit.ctl - fit.atl);
  const w = [...D.well].filter((x) => x.ctl != null).sort((a, b) => (a.id < b.id ? -1 : 1));
  const ctl28 = w.length > 28 ? w[w.length - 29].ctl : w[0]?.ctl ?? fit.ctl;
  const ex = executions(28).filter((x) => !x.extra); const cs = ex.map(cijferOf).filter((c) => c != null); const exScore = cs.length ? Math.round(cs.reduce((a, c) => a + c, 0) / cs.length * 10) / 10 : null;
  const mon = E.mondayOf(T()); const acts = history();
  const weekDone = acts.filter((a) => a.date >= mon).reduce((a, x) => a + x.load, 0);
  const weekPlan = weekDone + PLAN.filter((d) => d.date <= E.addDays(mon, 6) && d.key !== 'done').reduce((a, d) => a + (d.load || 0), 0);
  const rp = E.predictRun(p), bp = E.predictBike(p);
  const runPct = Math.max(0, Math.min(100, (rp.goalTime / rp.time) * 100)), bikePct = Math.max(0, Math.min(100, (bp.speed / p.goals.bike.speed) * 100));
  const wk = (g) => (g ? Math.max(0, Math.ceil(E.diffDays(T(), g) / 7)) + ' weken' : 'geen datum');
  el.innerHTML = `<div class="stack">
    <h1>${ctlTrendTitle(fit.ctl - ctl28)}</h1>
    ${D.demo ? '<p class="small">Voorbeelddata. Je eigen cijfers verschijnen zodra Intervals.icu gekoppeld is.</p>' : ''}
    <div class="grid4">
      <div class="card kpi"><span>Fitness</span><b>${Math.round(fit.ctl)}</b><small class="${fit.ctl >= ctl28 ? 'up' : 'down'}">${fit.ctl >= ctl28 ? '+' : ''}${Math.round(fit.ctl - ctl28)} in 4 wk</small></div>
      <div class="card kpi"><span>Vorm</span><b>${form > 0 ? '+' : ''}${form}</b><small class="mute">${form < -25 ? 'pas op' : form < -10 ? 'opbouw' : 'fris'}</small></div>
      <div class="card kpi"><span>Deze week</span><b>${Math.round(weekDone)}</b><small class="mute">van ${Math.round(weekPlan)} belasting</small></div>
      <div class="card kpi"><span>Gem. cijfer</span><b>${exScore != null ? nl1(exScore) : '–'}</b><small class="mute">laatste 4 weken</small></div>
    </div>
    <div class="card stack"><h2>Fitness, vermoeidheid en vorm</h2><p class="small">Fitness stijgt langzaam door trouw te trainen. Vermoeidheid reageert snel. Vorm is het verschil: rond nul ben je fris, onder de 25 min moet je rust pakken.</p><div class="fig"><canvas id="cFit"></canvas></div></div>
    <div class="grid2" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">
      <div class="card goal"><span class="small">Halve marathon · ${esc(wk(p.goals.run.date))}</span><div class="big">${E.fmtTime(rp.time)}</div>
        <p class="small">Schatting nu, doel ${E.fmtTime(rp.goalTime)} (${E.fmtPace(p.goals.run.paceSec)} /km). Nodig: drempeltempo ${E.fmtPace(rp.neededThr)}, nu ${E.fmtPace(p.thrPace)}.</p>
        <div class="bar"><i style="width:${runPct.toFixed(1)}%;background:var(--run)"></i></div></div>
      <div class="card goal"><span class="small">100 km solo · ${esc(wk(p.goals.bike.date))}</span><div class="big">${bp.speed.toFixed(1).replace('.', ',')} km/u</div>
        <p class="small">Schatting nu, doel ${p.goals.bike.speed} km/u. Daarvoor heb je ongeveer ${Math.round(bp.need)} W nodig, dus een FTP van ${Math.round(bp.neededFtp)} W. Nu ${p.ftp} W.</p>
        <div class="bar"><i style="width:${bikePct.toFixed(1)}%;background:var(--bike)"></i></div></div>
    </div>
    ${D.acts.filter((a) => E.sportOf(a.type) !== 'other').sort((a, b) => (a.start_date_local < b.start_date_local ? 1 : -1)).slice(1, 4).map((a) => scoreCard(a, { kicker: 'Eerder', feel: false })).join('')}
    <div class="card stack"><h2>Uren per week</h2><div class="fig" style="height:200px"><canvas id="cHours"></canvas></div></div>
    <div class="card stack"><h2>Hoe goed voerde je het uit?</h2><p class="small">Cijfer per training. Opgenomen met de Work-out app kijkt de app per blok naar je hartslag en tempo. Anders naar duur en belasting.</p><div class="fig" style="height:180px"><canvas id="cEx"></canvas></div>
      <div class="list">${ex.slice().reverse().slice(0, 10).map((x) => `<div><span class="ico ${x.planned.sport}">${x.planned.sport === 'run' ? 'L' : 'F'}</span><div><b>${esc(x.planned.title || '')}</b><div class="small">${esc(dLabel(x.date))} · gepland ${Math.round(x.planned.min)} min${x.act ? `, gedaan ${Math.round(x.act.min)} min` : ''}</div></div><span class="badge ${x.act ? tone(cijferOf(x)) : 'miss'}">${x.act ? nl1(cijferOf(x)) : 'Gemist'}</span></div>`).join('') || '<p class="small">Nog geen geplande trainingen om te vergelijken.</p>'}</div></div>
  </div>`;
  drawCharts(w, acts, ex); bindScore(el);
}
function ctlTrendTitle(d) { return d > 3 ? 'Je fitness groeit' : d < -3 ? 'Je fitness zakt wat' : 'Je fitness is stabiel'; }
function drawCharts(w, acts, ex) {
  charts.forEach((c) => c.destroy()); charts = [];
  if (!window.Chart) { setTimeout(() => location.hash === '#dashboard' && renderDash(), 400); return; }
  const css = getComputedStyle(document.documentElement); const ink = css.getPropertyValue('--mute').trim() || '#888', line = css.getPropertyValue('--line').trim() || '#ddd';
  Chart.defaults.font.family = 'Geist, system-ui, sans-serif'; Chart.defaults.color = ink;
  const last = w.slice(-90); const lab = last.map((x) => { const d = E.toDate(x.id.slice(0, 10)); return `${d.getUTCDate()}/${d.getUTCMonth() + 1}`; });
  const sc = { x: { grid: { display: false }, ticks: { maxTicksLimit: 6, maxRotation: 0 } }, y: { grid: { color: line }, ticks: { maxTicksLimit: 5 } } };
  charts.push(new Chart($('#cFit'), { type: 'line', data: { labels: lab, datasets: [
    { label: 'Fitness', data: last.map((x) => x.ctl), borderColor: '#3b74ff', backgroundColor: 'rgba(59,116,255,.12)', fill: true, tension: .3, pointRadius: 0, borderWidth: 2.5 },
    { label: 'Vermoeidheid', data: last.map((x) => x.atl), borderColor: '#ff5a36', tension: .3, pointRadius: 0, borderWidth: 1.5 },
    { label: 'Vorm', data: last.map((x) => x.ctl - x.atl), borderColor: '#16a34a', borderDash: [4, 3], tension: .3, pointRadius: 0, borderWidth: 1.5 }] },
    options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, usePointStyle: true } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${Math.round(c.parsed.y)}` } } }, scales: sc } }));
  const weeks = []; for (let i = 11; i >= 0; i--) weeks.push(E.addDays(E.mondayOf(T()), -7 * i));
  const hrs = (sp) => weeks.map((m) => acts.filter((a) => a.sport === sp && a.date >= m && a.date < E.addDays(m, 7)).reduce((a, x) => a + x.min, 0) / 60);
  charts.push(new Chart($('#cHours'), { type: 'bar', data: { labels: weeks.map((m) => `wk ${E.toDate(m).getUTCDate()}/${E.toDate(m).getUTCMonth() + 1}`), datasets: [
    { label: 'Lopen', data: hrs('run'), backgroundColor: '#ff5a36', borderRadius: 6, stack: 's' }, { label: 'Fietsen', data: hrs('bike'), backgroundColor: '#3b74ff', borderRadius: 6, stack: 's' }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, usePointStyle: true } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.parsed.y.toFixed(1).replace('.', ',')} uur` } } }, scales: { ...sc, x: { ...sc.x, stacked: true, ticks: { maxTicksLimit: 6, maxRotation: 0 } }, y: { ...sc.y, stacked: true } } } }));
  const col = { top: '#16a34a', ok: '#65a30d', meh: '#d97706', miss: '#dc2626' };
  charts.push(new Chart($('#cEx'), { type: 'bar', data: { labels: ex.map((x) => `${E.toDate(x.date).getUTCDate()}/${E.toDate(x.date).getUTCMonth() + 1}`), datasets: [{ label: 'Cijfer', data: ex.map((x) => Math.max(cijferOf(x) ?? 0, 0.3)), backgroundColor: ex.map((x) => col[x.act ? tone(cijferOf(x)) : 'miss']), borderRadius: 5 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => { const x = ex[c.dataIndex]; return x.act ? `Cijfer ${nl1(cijferOf(x))}` : 'Gemist'; } } } }, scales: { ...sc, y: { ...sc.y, min: 0, max: 10 } } } }));
}

// ---------- COACH ----------
function coachContext() {
  const p = S.profile; const fit = fitnessToday();
  return { vandaag: T(), profiel: { ftp: p.ftp, drempeltempo: E.fmtPace(p.thrPace), drempelhartslag: p.lthr, maxHartslag: p.hrMax },
    doelen: { halveMarathon: { datum: p.goals.run.date || 'onbekend', tempo: E.fmtPace(p.goals.run.paceSec) }, fiets100km: { datum: p.goals.bike.date || 'onbekend', snelheid: p.goals.bike.speed } },
    fitness: { fitness: Math.round(fit.ctl), vermoeidheid: Math.round(fit.atl), vorm: Math.round(fit.ctl - fit.atl) },
    laatste14dagen: history().filter((a) => a.date >= E.addDays(T(), -14)).map((a) => ({ datum: a.date, sport: a.sport, min: Math.round(a.min), belasting: Math.round(a.load), zwaar: a.hard })),
    uitvoering: executions(14).filter((x) => !x.extra).map((x) => ({ datum: x.date, gepland: x.planned.title, cijfer: cijferOf(x), gevoel: S.feel[x.date] ? F.FEEL[S.feel[x.date]] : null, feedback: (x.act && S.analysis[x.act.id]?.tips) || null })),
    bijgestuurd: S.tweak,
    plan: PLAN.map((d) => ({ date: d.date, sport: d.sport, key: d.key, min: Math.round(d.min || 0), zwaar: !!d.hard, beschikbaar: E.availFor(d.date, p, S.avail) })) };
}
function renderCoach() {
  const el = $('#coach'); const c = S.coach;
  el.innerHTML = `<div class="stack"><h1>Vraag de coach</h1>
    <p class="mute">De coach kijkt naar je vermoeidheid, uitvoering en doelen en stelt wijzigingen voor. De app controleert die eerst op de vaste regels.</p>
    ${S.keys.anthropic ? '' : '<div class="note warn">Vul eerst je Claude API sleutel in bij <a href="#instellingen">Instellingen</a>.</div>'}
    <div class="card stack"><label class="f">Wat wil je kwijt? (mag leeg)<textarea id="q" placeholder="Bijv. slecht geslapen, zware benen, of: ik wil zaterdag langer fietsen">${esc(S.coachQ || '')}</textarea></label>
      <div class="row"><button class="btn" id="ask" style="flex:1">Bekijk mijn week</button></div>
      <p class="small">Kost per vraag ongeveer €0,001 met Haiku en €0,03 met Sonnet.</p></div>
    <div id="cout">${c ? coachResult(c) : ''}</div></div>`;
  $('#ask').onclick = async () => {
    if (!S.keys.anthropic) { location.hash = 'instellingen'; return; }
    const q = $('#q').value.trim(); S.coachQ = q; const b = $('#ask'); b.disabled = true; b.textContent = 'Coach denkt na...';
    try { const r = await askCoach({ apiKey: S.keys.anthropic.trim(), model: S.keys.model, question: q, context: coachContext() });
      const v = validateChanges(r.wijzigingen, { plan: PLAN, profile: S.profile, avail: S.avail });
      S.coach = { advies: r.advies, ok: v.ok, rejected: v.rejected, at: new Date().toISOString() }; save(); renderCoach();
    } catch (e) { toast(e.message, 6000); b.disabled = false; b.textContent = 'Bekijk mijn week'; }
  };
  const ap = $('#apply'); if (ap) ap.onclick = () => { for (const s of S.coach.ok) S.overrides[s.date] = s.sport === 'rest' ? { sport: 'rest', why: s.why } : { sport: s.sport, key: s.key, min: s.avail?.min ?? s.min, why: s.why }; S.coach.applied = true; save(); replan(); render(); schedulePush(); toast('Toegepast'); };
}
function coachResult(c) {
  return `<div class="card stack"><h2>Advies</h2><p class="coachout">${esc(c.advies)}</p>
    ${c.ok.length ? `<h3>Voorgestelde wijzigingen</h3><div class="list">${c.ok.map((s) => `<div><span class="ico ${s.sport === 'rest' ? 'other' : s.sport}">${s.sport === 'run' ? 'L' : s.sport === 'bike' ? 'F' : 'R'}</span><div><b>${esc(dLabel(s.date))}: ${esc(s.title)}</b><div class="small">${esc(s.why || '')}</div></div><span class="badge">${s.min ? Math.round(s.min) + ' min' : ''}</span></div>`).join('')}</div>
    <button class="btn" id="apply" ${c.applied ? 'disabled' : ''}>${c.applied ? 'Toegepast' : 'Wijzigingen toepassen'}</button>` : '<p class="small">Geen wijzigingen nodig.</p>'}
    ${c.rejected.length ? `<details><summary>${c.rejected.length} voorstel(len) afgekeurd door de regels</summary>${c.rejected.map((r) => `<p class="small">${esc(r.date)}: ${esc(r.why)}</p>`).join('')}</details>` : ''}</div>`;
}

// ---------- pushmeldingen ----------
// De app zet je keuzes en je plan in een notitie op 31 dec 2030 in Intervals.icu. Een taakje op GitHub leest die elk uur en stuurt de meldingen.
const GH = 'https://github.com/Rbbydwt/Trainingscoachrdw';
let noteTimer;
function syncNote(force) {
  if (!api() || D.demo || !S.push.sub) return;
  const p = S.profile; const cij = {};
  for (const a of D.acts) { const c = S.analysis[a.id]?.cijfer; if (c != null && actDate(a) >= E.addDays(T(), -7)) cij[actDate(a)] = c; }
  const desc = JSON.stringify({ on: S.push.on, avond: S.push.avond, ochtend: S.push.ochtend, test: S.push.test || null, p: { lthr: p.lthr, thrPace: p.thrPace, ftp: p.ftp, hrMax: p.hrMax },
    plan: PLAN.map((d) => ({ date: d.date, sport: d.sport, title: d.title, min: Math.round(d.min || 0), hard: !!d.hard, test: !!d.test, long: !!d.long, how: F.howText(d, p) })), cijfers: cij });
  if (!force && desc === S.push.noteSent) return;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(async () => { try { await api().upsert([{ category: 'NOTE', start_date_local: '2030-12-31T00:00:00', name: 'Trainingscoach instellingen', description: desc, external_id: 'tc-settings' }]); S.push.noteSent = desc; save(); } catch (e) { /* volgende keer opnieuw */ } }, force ? 0 : 2500);
}
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const standalone = () => window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
async function enablePush() {
  if (!api()) return toast('Vul eerst je Intervals.icu sleutel in en tik op Opslaan.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return toast('Meldingen zijn geweigerd. Zet ze aan in Instellingen van je iPhone, bij Meldingen, Coach.', 7000);
  try {
    const reg = await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
    if (!S.push.pub) {
      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      S.push.pub = b64u(await crypto.subtle.exportKey('raw', kp.publicKey)); S.push.priv = (await crypto.subtle.exportKey('jwk', kp.privateKey)).d;
    }
    let sub = await reg.pushManager.getSubscription();
    if (sub && sub.options?.applicationServerKey && b64u(sub.options.applicationServerKey) !== S.push.pub) { await sub.unsubscribe(); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(S.push.pub) });
    S.push.sub = sub.toJSON(); save(); syncNote(true); render(); toast('Meldingen staan aan op je telefoon. Zet nu de code in GitHub.');
  } catch (e) { toast('Aanzetten lukte niet: ' + e.message, 7000); }
}
// Controle bij openen: is je abonnement nog hetzelfde? Anders moet de code opnieuw naar GitHub.
async function checkPush() {
  if (!pushSupported() || !S.push.sub) return;
  try { const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && await reg.pushManager.getSubscription();
    if (!sub) { S.push.sub = null; save(); return; }
    if (sub.endpoint !== S.push.sub.endpoint) { S.push.sub = sub.toJSON(); save(); }
  } catch {}
}
const pushCode = () => btoa(JSON.stringify({ s: S.push.sub, pub: S.push.pub, priv: S.push.priv, k: S.keys.intervals.trim() }));
const PUSH_TYPES = [['week', 'Zondagavond: tijd doorgeven voor de week'], ['avond', 'Elke avond: training en tijd voor morgen'], ['ochtend', 'Elke ochtend: training van vandaag'], ['waarsch', 'Waarschuwingen: training gemist of erg vermoeid'], ['overzicht', 'Zondagavond: je week in cijfers'], ['cijfer', 'Cijfer kort na je training']];
function pushCard() {
  const P = S.push; const needCode = P.sub && P.copied !== P.sub.endpoint;
  const hours = (from, to, cur) => Array.from({ length: to - from + 1 }, (_, i) => from + i).map((h) => `<option value="${h}" ${cur === h ? 'selected' : ''}>${h}:00</option>`).join('');
  const blocker = !pushSupported() ? 'Deze browser kan geen meldingen ontvangen.' : !standalone() ? 'Open de app via het Coach icoon op je beginscherm. Alleen daar kun je meldingen aanzetten.' : '';
  return `<div class="card stack" id="pushCard"><h2>Meldingen</h2>
    <p class="small">${P.sub ? (needCode ? 'Bijna klaar: zet de code hieronder in GitHub.' : 'Meldingen staan aan. Je keuzes worden vanzelf bijgewerkt.') : 'Herinneringen en je training van de dag, ook als de app dicht is.'}</p>
    <div class="tg">${PUSH_TYPES.map(([k, l]) => `<label class="row tgr"><input type="checkbox" data-pt="${k}" ${P.on[k] ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <div class="grid2"><label class="f">Avondmelding om<select data-ph="avond">${hours(17, 22, P.avond)}</select></label><label class="f">Ochtendmelding om<select data-ph="ochtend">${hours(5, 10, P.ochtend)}</select></label></div>
    ${P.sub ? '' : blocker ? `<div class="note warn">${esc(blocker)}</div>` : `<button class="btn" id="pushOn">Meldingen aanzetten</button>`}
    ${P.sub ? `<details ${needCode ? 'open' : ''}><summary>${needCode ? 'Code in GitHub zetten (eenmalig)' : 'Code opnieuw in GitHub zetten'}</summary>
      <ol class="small steps2"><li>Tik op Kopieer code.</li><li>Tik op Open GitHub en log in.</li><li>Vul bij Name in: <b>TC_PUSH</b></li><li>Plak de code bij Secret en tik op Add secret.</li></ol>
      <textarea readonly rows="3" id="pushCode" class="code">${esc(pushCode())}</textarea>
      <p class="small">Deel deze code met niemand. Er staat je Intervals.icu sleutel in.</p>
      <div class="grid2"><button class="btn" id="pushCopy">Kopieer code</button><a class="btn ghost" href="${GH}/settings/secrets/actions/new" target="_blank" rel="noopener">Open GitHub</a></div></details>
      <div class="grid2"><button class="btn ghost" id="pushTest">Testmelding sturen</button><a class="btn ghost" href="${GH}/actions/workflows/meldingen.yml" target="_blank" rel="noopener">Nu versturen</a></div>
      <p class="small">De testmelding komt binnen een uur. Sneller: tik op Nu versturen, dan Run workflow.</p>` : ''}
  </div>`;
}
function bindPush(root) {
  root.querySelectorAll('[data-pt]').forEach((c) => c.onchange = () => { S.push.on[c.dataset.pt] = c.checked; save(); syncNote(); });
  root.querySelectorAll('[data-ph]').forEach((c) => c.onchange = () => { S.push[c.dataset.ph] = +c.value; save(); syncNote(); });
  const on = $('#pushOn', root); if (on) on.onclick = enablePush;
  const cp = $('#pushCopy', root); if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(pushCode()); } catch { const t = $('#pushCode'); t.select(); document.execCommand('copy'); } S.push.copied = S.push.sub.endpoint; save(); toast('Code gekopieerd. Plak hem in GitHub bij TC_PUSH.'); };
  const ts = $('#pushTest', root); if (ts) ts.onclick = () => { S.push.test = Date.now(); save(); syncNote(true); toast('Testmelding klaargezet. Hij komt binnen een uur, of direct via Nu versturen.', 6000); };
}

// ---------- INSTELLINGEN ----------
function renderSettings() {
  const el = $('#instellingen'); const p = S.profile; const k = S.keys;
  const num = (id, label, v, extra = '') => `<label class="f">${label}<input id="${id}" type="number" inputmode="decimal" value="${esc(v)}" ${extra}></label>`;
  el.innerHTML = `<div class="stack"><h1>Instellingen</h1>
    <div class="card stack"><h2>Koppelingen</h2>
      <label class="f">Intervals.icu API sleutel<input id="kI" type="password" autocomplete="off" value="${esc(k.intervals)}" placeholder="Instellingen › Developer Settings"></label>
      <label class="f">Claude API sleutel (voor de coach)<input id="kA" type="password" autocomplete="off" value="${esc(k.anthropic)}" placeholder="sk-ant-..."></label>
      <label class="f">Coach model<select id="kM">${Object.entries(MODELS).map(([v, l]) => `<option value="${v}" ${k.model === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="row" style="gap:10px"><input id="kAuto" type="checkbox" ${S.autoPush ? 'checked' : ''} style="width:22px;height:22px"> Wijzigingen automatisch naar Edge en Watch sturen</label>
      <details><summary>Geavanceerd: proxy adres</summary><p class="small">Alleen nodig als je browser Intervals.icu blokkeert. Zie de README voor een gratis Cloudflare Worker.</p><label class="f">Proxy<input id="kP" value="${esc(k.proxy)}" placeholder="https://jouw-proxy.workers.dev"></label></details>
      <p class="small">Sleutels blijven alleen op dit toestel.</p></div>
    ${pushCard()}
    <div class="card stack"><h2>Je waarden</h2><p class="small">Na een test vult de app deze zelf in. ${p.tested.bike ? 'FTP getest op ' + esc(p.tested.bike) + '.' : 'FTP nog niet getest.'} ${p.tested.run ? 'Looptest op ' + esc(p.tested.run) + '.' : 'Looptest nog niet gedaan.'}</p>
      <div class="grid2">${num('ftp', 'FTP (W)', p.ftp)}${num('hrMax', 'Max hartslag', p.hrMax)}${num('lthr', 'Drempelhartslag', p.lthr)}
      <label class="f">Drempeltempo (m:ss /km)<input id="thr" value="${E.fmtPace(p.thrPace)}"></label>${num('riderKg', 'Gewicht (kg)', p.riderKg)}${num('bikeKg', 'Fiets (kg)', p.bikeKg)}</div>
      <button class="btn ghost" id="syncT">Waarden naar Intervals.icu sturen</button></div>
    <div class="card stack"><h2>Doelen</h2><div class="grid2">
      <label class="f">Datum halve marathon<input id="gRd" type="date" value="${esc(p.goals.run.date)}"></label><label class="f">Doeltempo (m:ss /km)<input id="gRp" value="${E.fmtPace(p.goals.run.paceSec)}"></label>
      <label class="f">Datum 100 km rit<input id="gBd" type="date" value="${esc(p.goals.bike.date)}"></label>${num('gBs', 'Doelsnelheid (km/u)', p.goals.bike.speed, 'step="0.5"')}</div></div>
    <div class="card stack"><h2>Standaardweek</h2><p class="small">Dit gebruikt de app als je voor een dag niets anders opgeeft.</p>
      ${p.week.map((w, i) => `<div class="row" style="gap:8px"><b style="width:28px">${DAYS[i]}</b><select data-ws="${i}" style="flex:1;min-height:44px;border-radius:12px;border:1px solid var(--line);background:var(--card2);padding:0 10px">${['run', 'bike', 'any', 'rest'].map((v) => `<option value="${v}" ${w.sport === v ? 'selected' : ''}>${E.SPORT_NL[v]}</option>`).join('')}</select><input data-wm="${i}" type="number" inputmode="numeric" value="${w.min}" style="width:90px;min-height:44px;border-radius:12px;border:1px solid var(--line);background:var(--card2);padding:0 10px" aria-label="minuten ${DAYS[i]}"><span class="small">min</span></div>`).join('')}</div>
    <button class="btn" id="saveS">Opslaan</button>
    <details class="card"><summary>Over deze app</summary><p class="small">Trainingen worden gemaakt met vaste regels: ongeveer 80% rustig, nooit twee zware dagen achter elkaar, rust bij hoge vermoeidheid, en afbouwen voor je wedstrijd. Intervals.icu stuurt ze naar Garmin Connect, dus je Edge haalt ze zelf op. Voor je Apple Watch zet Companion ze in de Conditie app; daar tik je op Voeg toe aan Work-out-app. Neem je loopjes op met de Work-out app, niet met Strava: alleen dan kan de app je hartslag en tempo per blok beoordelen.</p><button class="btn ghost" id="reset" style="margin-top:10px">Alles wissen op dit toestel</button></details>
  </div>`;
  const pace = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s).trim()); return m ? +m[1] * 60 + +m[2] : null; };
  const read = () => {
    const v = (id) => $('#' + id).value; const n = (id, lo, hi, cur) => { const x = +v(id); return x >= lo && x <= hi ? x : cur; };
    Object.assign(S.keys, { intervals: v('kI').trim(), anthropic: v('kA').trim(), model: v('kM'), proxy: v('kP').trim() }); S.autoPush = $('#kAuto').checked;
    Object.assign(p, { ftp: n('ftp', 80, 600, p.ftp), hrMax: n('hrMax', 120, 230, p.hrMax), lthr: n('lthr', 100, 220, p.lthr), riderKg: n('riderKg', 35, 200, p.riderKg), bikeKg: n('bikeKg', 4, 30, p.bikeKg) });
    p.thrPace = pace(v('thr')) || p.thrPace; p.goals.run.paceSec = pace(v('gRp')) || p.goals.run.paceSec; p.goals.run.date = v('gRd'); p.goals.bike.date = v('gBd'); p.goals.bike.speed = n('gBs', 15, 50, p.goals.bike.speed);
    el.querySelectorAll('[data-ws]').forEach((s) => p.week[+s.dataset.ws].sport = s.value);
    el.querySelectorAll('[data-wm]').forEach((s) => p.week[+s.dataset.wm].min = Math.max(0, Math.min(480, +s.value || 0)));
  };
  bindPush(el);
  $('#saveS').onclick = async () => { const hadKey = !D.demo; read(); save(); toast('Opgeslagen'); if (S.keys.intervals && !hadKey) { await refresh(); } replan(); render(); schedulePush(); };
  $('#syncT').onclick = async () => { read(); save(); if (!api()) return toast('Vul eerst je Intervals.icu sleutel in.'); try { const d = await syncThresholds(api(), p); toast(d.length ? 'Bijgewerkt voor ' + d.join(' en ') : 'Geen sportinstellingen gevonden in Intervals.icu'); } catch (e) { toast(e.message, 6000); } };
  $('#reset').onclick = () => { if ($('#reset').dataset.sure) { localStorage.removeItem(KEY); location.reload(); } else { $('#reset').dataset.sure = 1; $('#reset').textContent = 'Tik nog een keer om alles te wissen'; } };
}

// ---------- navigatie ----------
const VIEWS = { vandaag: renderToday, week: renderWeek, dashboard: renderDash, coach: renderCoach, instellingen: renderSettings };
function render() {
  const v = (location.hash.slice(1) in VIEWS) ? location.hash.slice(1) : 'vandaag';
  document.querySelectorAll('.view').forEach((x) => x.classList.toggle('on', x.id === v));
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === v));
  VIEWS[v]();
}
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible' && D.lastFetch && Date.now() - D.lastFetch > 10 * 60e3) { await refresh(true); replan(); render(); } });

(async () => { setSync('', 'Laden...'); await checkPush(); await refresh(true); replan(); render(); })();
