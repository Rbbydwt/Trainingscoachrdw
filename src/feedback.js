// Terugkoppeling: hoe ging je training, hoe voelde het, wat mist er en kloppen je waarden nog.
// Pure functies, geen netwerk. Draait in de browser en in Node (tests).
import { HR_ZONES, describeTarget, buildSession, addDays, diffDays, fmtPace, LIB } from './engine.js?v=20261209a';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const r1 = (x) => Math.round(x * 10) / 10;

// ---------- 1. plan omzetten naar stappen met echte getallen ----------
function roleOf(label, inRepeat) {
  const l = String(label || '').toLowerCase();
  if (/test|hard|drempel|tempo|sweet|vo2|blok/.test(l) && !/rustig/.test(l)) return 'main';
  if (/versnelling|stride/.test(l)) return 'rec';
  if (/inlopen|inrijden|opwarm|warm/.test(l)) return 'warm';
  if (/uitlopen|uitrijden|cool/.test(l)) return 'cool';
  if (inRepeat && /dribbel|rustig|wandel|herstel|rust/.test(l)) return 'rec';
  return 'main';
}
const WEIGHT = { main: 1, warm: 0.5, cool: 0.4, rec: 0.3 };

// Doel uit de app (t = {k:'hr', z} | {k:'pace', lo, hi} | {k:'pow', lo, hi}) naar echte getallen.
export function absTarget(t, p) {
  if (!t) return null;
  if (t.k === 'hr') { const [lo, hi] = HR_ZONES[t.z] || [0, 0]; return { kind: 'hr', lo: Math.round(lo * p.lthr / 100), hi: Math.round(hi * p.lthr / 100), onlyMax: t.z === 'Z1' }; }
  if (t.k === 'pace') return { kind: 'pace', lo: Math.round(p.thrPace * 100 / t.hi), hi: Math.round(p.thrPace * 100 / t.lo) }; // seconden per km, lo = snelste
  if (t.k === 'pow') return { kind: 'pow', lo: Math.round(t.lo * p.ftp / 100), hi: Math.round(t.hi * p.ftp / 100) };
  return null;
}

// Stappen uit de app vlak maken: [{label, sec, role, target}]
export function flatPlan(steps, p) {
  const out = [];
  const add = (s, inRep, n) => out.push({ label: inRep && n ? `${s.label} ${n}` : s.label, sec: Math.round(s.min * 60), role: roleOf(s.label, inRep), target: absTarget(s.t, p) });
  for (const s of steps || []) {
    if (s.repeat) { for (let i = 0; i < s.repeat; i++) for (const x of s.steps) add(x, true, s.repeat > 1 ? i + 1 : 0); }
    else add(s, false, 0);
  }
  return out;
}

// Stappen uit Intervals.icu (workout_doc van het geplande event) vlak maken.
export function flatWorkoutDoc(doc, p) {
  const out = [];
  const tgt = (s) => {
    const u = (o) => String(o?.units || '').toLowerCase();
    if (s.hr) { const f = u(s.hr).includes('lthr') ? p.lthr / 100 : u(s.hr).includes('max') ? p.hrMax / 100 : 1; const lo = Math.round((s.hr.start ?? s.hr.value ?? 0) * f), hi = Math.round((s.hr.end ?? s.hr.value ?? 0) * f); return { kind: 'hr', lo, hi, onlyMax: lo <= p.lthr * 0.65 }; }
    if (s.pace) { if (u(s.pace).includes('pace')) return { kind: 'pace', lo: Math.round(p.thrPace * 100 / (s.pace.end ?? s.pace.value)), hi: Math.round(p.thrPace * 100 / (s.pace.start ?? s.pace.value)) }; return null; }
    if (s.power) { const f = u(s.power).includes('ftp') || u(s.power) === '%' ? p.ftp / 100 : 1; return { kind: 'pow', lo: Math.round((s.power.start ?? s.power.value) * f), hi: Math.round((s.power.end ?? s.power.value) * f) }; }
    return null;
  };
  const walk = (steps, inRep) => {
    for (const s of steps || []) {
      if (s.reps && s.steps) { for (let i = 0; i < s.reps; i++) for (const x of s.steps) out.push({ label: `${x.text || 'Blok'}${s.reps > 1 ? ' ' + (i + 1) : ''}`, sec: x.duration || 0, role: roleOf(x.text, true), target: tgt(x) }); }
      else if (s.steps) walk(s.steps, inRep);
      else out.push({ label: s.text || 'Blok', sec: s.duration || 0, role: roleOf(s.text, inRep), target: tgt(s) });
    }
  };
  walk(doc?.steps, false);
  return out.filter((s) => s.sec > 0);
}

// ---------- 2. streams van Intervals.icu lezen ----------
export function readStreams(raw) {
  const get = (t) => (Array.isArray(raw) ? raw.find((s) => s.type === t)?.data : raw?.[t]) || null;
  const time = get('time'); if (!time || !time.length) return null;
  return { time, hr: get('heartrate'), v: get('velocity_smooth'), w: get('watts') };
}

// ---------- 3. analyse: doel tegen gedaan ----------
const TOL = { hr: 3, pace: 5, pow: 0.05 };
export const fmtVal = (kind, x) => kind === 'pace' ? fmtPace(x) : `${Math.round(x)}`;
export const fmtTarget = (t, words) => !t ? '' : t.kind === 'hr' ? (t.onlyMax ? (words ? `onder ${t.hi}` : `< ${t.hi}`) : `${t.lo}-${t.hi}`) : t.kind === 'pace' ? `${fmtPace(t.lo)}-${fmtPace(t.hi)}` : `${t.lo}-${t.hi} W`;
const UNIT = { hr: 'bpm', pace: '/km', pow: 'W' };

function judge(val, t) {
  const tol = t.kind === 'pow' ? t.lo * TOL.pow : TOL[t.kind];
  const lo = t.onlyMax ? -Infinity : t.lo, hi = t.hi;
  if (val >= lo - tol && val <= hi + tol) return 1;
  if (val >= lo - 2 * tol && val <= hi + 2 * tol) return 0.5;
  return 0;
}
// Richting: voor tempo is een lager getal sneller.
function dirWord(kind, avg, t) {
  const above = avg > t.hi, below = !t.onlyMax && avg < t.lo;
  if (kind === 'pace') return above ? 'te langzaam' : below ? 'te snel' : 'goed';
  if (kind === 'hr') return above ? 'hartslag te hoog' : below ? 'hartslag te laag' : 'goed';
  return above ? 'te zwaar' : below ? 'te licht' : 'goed';
}

/**
 * analyze({ plan:[{label,sec,role,target}], streams, sport })
 * Geeft cijfer (1-10), balken per soort doel, regels per blok en korte uitleg.
 */
export function analyze({ plan, streams, sport }) {
  if (!plan?.length || !streams) return null;
  const t0 = streams.time[0], tEnd = streams.time[streams.time.length - 1] - t0;
  const plannedSec = plan.reduce((a, s) => a + s.sec, 0);
  let start = 0; const blocks = [];
  for (const s of plan) {
    const end = start + s.sec; const b = { ...s, from: start, to: end, done: Math.max(0, Math.min(end, tEnd) - start) };
    start = end;
    if (b.done < Math.min(30, s.sec * 0.5)) { b.status = 'niet gedaan'; b.score = 0; blocks.push(b); continue; }
    const t = s.target; if (!t) { b.status = 'geen doel'; b.score = null; blocks.push(b); continue; }
    const stream = t.kind === 'hr' ? streams.hr : t.kind === 'pace' ? streams.v : streams.w;
    if (!stream) { b.status = 'geen data'; b.score = null; blocks.push(b); continue; }
    const skip = t.kind === 'hr' ? (s.sec >= 180 ? 60 : 20) : t.kind === 'pace' ? 15 : 10;
    let n = 0, sum = 0, hit = 0;
    for (let i = 0; i < streams.time.length; i++) {
      const x = streams.time[i] - t0; if (x < b.from + skip || x >= b.to) continue;
      let val = stream[i]; if (val == null) continue;
      if (t.kind === 'pace') { if (val < 0.8) continue; val = 1000 / val; }
      if (t.kind === 'hr' && val < 40) continue;
      n++; sum += val; hit += judge(val, t);
    }
    if (!n) { b.status = 'geen data'; b.score = null; blocks.push(b); continue; }
    b.avg = sum / n; b.inPct = Math.round((hit / n) * 100);
    b.score = hit / n; b.word = dirWord(t.kind, b.avg, t);
    b.status = b.inPct >= 70 ? 'goed' : b.word === 'goed' ? 'wisselend' : b.word;
    blocks.push(b);
  }
  const scored = blocks.filter((b) => b.score != null);
  if (!scored.length) return null;
  const wsum = scored.reduce((a, b) => a + WEIGHT[b.role] * b.sec, 0) || 1;
  const exec = scored.reduce((a, b) => a + WEIGHT[b.role] * b.sec * b.score, 0) / wsum;
  const completion = clamp(Math.min(tEnd, plannedSec) / plannedSec, 0, 1);
  const cijfer = r1(clamp(1 + 9 * (0.85 * exec + 0.15 * completion), 1, 10));
  const bar = (kind) => { const bs = blocks.filter((b) => b.target?.kind === kind && b.inPct != null); if (!bs.length) return null; const s = bs.reduce((a, b) => a + b.done, 0) || 1; return Math.round(bs.reduce((a, b) => a + b.inPct * b.done, 0) / s); };
  const bars = [['hr', 'Hartslag in je zone'], ['pace', 'Tempo in je zone'], ['pow', 'Vermogen in je zone']].map(([k, l]) => ({ kind: k, label: l, pct: bar(k) })).filter((x) => x.pct != null);
  return { cijfer, label: cijfer >= 8.5 ? 'Top uitgevoerd' : cijfer >= 7 ? 'Goed gevolgd' : cijfer >= 5.5 ? 'Redelijk gevolgd' : 'Anders dan gepland', bars, blocks, completion, tips: tips(blocks, completion, plannedSec, tEnd), test: testResult(blocks, streams, sport) };
}

function tips(blocks, completion, plannedSec, tEnd) {
  const out = [];
  const main = blocks.filter((b) => b.role === 'main' && b.target && b.inPct != null && b.status !== 'goed');
  const easy = blocks.filter((b) => b.role !== 'main' && b.target && b.inPct != null && b.status !== 'goed' && b.avg > b.target.hi);
  if (main.length) {
    const w = main.slice().sort((a, b) => a.inPct - b.inPct)[0];
    const same = main.filter((b) => b.word === w.word).length;
    const fix = w.word === 'te snel' ? 'Begin het blok rustiger, dan houd je het tempo tot het eind vol.' : w.word === 'te langzaam' ? 'Was het te zwaar, dan staat je drempel misschien te scherp. Gebeurt het vaker, dan stelt de app nieuwe waarden voor.' : w.word === 'hartslag te hoog' ? 'Loop of rij iets rustiger. Je hartslag loopt achter, dus reageer op tijd.' : w.word === 'te zwaar' ? 'Trap iets lichter. Te hard beginnen kost je de laatste blokken.' : 'Dit mocht iets harder.';
    out.push(`${same > 1 ? `${same} blokken` : w.label} ${w.word}: ${fmtVal(w.target.kind, w.avg)} in plaats van ${fmtTarget(w.target, true)}. ${fix}`);
  }
  if (easy.length) {
    const avg = easy.reduce((a, b) => a + b.avg * b.done, 0) / (easy.reduce((a, b) => a + b.done, 0) || 1);
    const t = easy[0].target;
    out.push(`Je rustige stukken waren te hard: gemiddeld ${fmtVal(t.kind, avg)}, doel ${fmtTarget(t, true)}. Rustig betekent echt rustig, ook als het voelt als slenteren.`);
  }
  if (completion < 0.9) out.push(`Je stopte na ${Math.round(tEnd / 60)} van de ${Math.round(plannedSec / 60)} minuten.`);
  if (!out.length) out.push('Netjes binnen je doelen gebleven. Precies zo bedoeld.');
  return out;
}

// Testresultaat uit de data halen, zodat je het niet zelf hoeft in te tikken.
function testResult(blocks, streams, sport) {
  const b = blocks.find((x) => /test/i.test(x.label) && x.done >= x.sec * 0.9);
  if (!b) return null;
  const t0 = streams.time[0];
  const from = sport === 'run' ? b.to - 20 * 60 : b.from; // looptest: laatste 20 minuten
  const avg = (arr, f = (x) => x) => { let n = 0, s = 0; for (let i = 0; i < streams.time.length; i++) { const x = streams.time[i] - t0; if (x < from || x >= b.to || arr?.[i] == null) continue; const v = f(arr[i]); if (v == null) continue; n++; s += v; } return n ? s / n : null; };
  if (sport === 'run') { const v = avg(streams.v, (x) => (x > 0.8 ? x : null)); const hr = avg(streams.hr, (x) => (x > 40 ? x : null)); return v ? { pace: Math.round(1000 / v), hr: hr ? Math.round(hr) : null } : null; }
  const w = avg(streams.w); return w ? { watts: Math.round(w) } : null;
}

// Cijfer zonder streams (bijvoorbeeld via Strava binnengekomen): op duur en belasting.
export const cijferFromPct = (pct) => r1(clamp(1 + 9 * pct / 100, 1, 10));

// ---------- 4. gevoel ----------
export const FEEL = { 1: 'Te licht', 2: 'Goed', 3: 'Zwaar', 4: 'Te zwaar' };
/**
 * Twee keer hetzelfde signaal binnen 10 dagen: voorstel om bij te sturen.
 * Zwaar na een zware training of test is normaal en telt niet.
 */
export function feelAdvice(feel, log, today) {
  const recent = Object.entries(feel || {}).filter(([d]) => d < today && d >= addDays(today, -10)).sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 2);
  if (recent.length < 2) return null;
  const sig = recent.map(([d, f]) => { const hard = !!(log?.[d]?.hard || log?.[d]?.test); return f === 4 ? -1 : f === 3 && !hard ? -1 : f === 1 ? 1 : 0; });
  if (sig[0] === -1 && sig[1] === -1) return { dir: -1, dates: recent.map((x) => x[0]), why: 'Je laatste twee trainingen voelden te zwaar. Zal ik de komende week wat lichter maken? De lange training blijft staan, één zware training wordt rustig.' };
  if (sig[0] === 1 && sig[1] === 1) return { dir: 1, dates: recent.map((x) => x[0]), why: 'Je laatste twee trainingen voelden te licht. Zal ik je rustige trainingen de komende week 10% langer maken?' };
  return null;
}

// Bijsturing toepassen op het plan van 7 dagen.
export function applyTweak(plan, tweak, profile, today) {
  if (!tweak || today > tweak.until) return plan;
  let swapped = false;
  return plan.map((d) => {
    if (d.date > tweak.until || !d.steps || d.race || d.key === 'done' || d.test || d.override) return d;
    if (tweak.dir < 0 && d.hard && !swapped) {
      swapped = true; const s = buildSession(d.date, d.sport, d.sport === 'run' ? 'easy' : 'endurance', d.min, profile);
      return s ? { ...s, avail: d.avail, tweaked: true, why: `Lichter gemaakt omdat je trainingen zwaar voelden. ${s.why}` } : d;
    }
    if (tweak.dir > 0 && !d.hard && !d.long) {
      const s = buildSession(d.date, d.sport, d.key, Math.min(d.avail?.min ?? d.min, Math.round(d.min * 1.1)), profile);
      return s ? { ...s, avail: d.avail, tweaked: true } : d;
    }
    return d;
  });
}

// ---------- 5. gemiste trainingen ----------
export function missedSessions(planned, actDates, today, days = 7) {
  return Object.entries(planned).filter(([d, l]) => d < today && d >= addDays(today, -days) && l && l.sport !== 'rest' && !l.demo && (l.hard || l.test || l.long) && !actDates.has(d))
    .map(([d, l]) => ({ date: d, ...l })).sort((a, b) => (a.date < b.date ? 1 : -1));
}
// Waar komt de gemiste training terug in het plan?
export function whereBack(miss, plan) {
  const same = plan.find((d) => d.sport === miss.sport && d.key === miss.key);
  if (same) return same;
  if (miss.hard || miss.test) return plan.find((d) => d.sport === miss.sport && (d.hard || d.test)) || null;
  return plan.find((d) => d.sport === miss.sport && d.long) || null;
}

// ---------- 6. voorstellen voor nieuwe waarden ----------
/**
 * Kijkt naar de laatste 6 weken. Alleen omhoog bijstellen, de test zorgt voor de rest.
 * acts: ruwe activiteiten uit Intervals.icu.
 */
export function thresholdSuggestions(acts, p, today) {
  const out = [];
  const recent = (acts || []).filter((a) => String(a.start_date_local).slice(0, 10) >= addDays(today, -42));
  const kind = (a) => String(a.type || '').toLowerCase();
  // FTP
  let best = null;
  for (const a of recent.filter((a) => /ride|cycl/.test(kind(a)) && (a.moving_time || 0) >= 1200)) {
    const t = a.moving_time / 60, np = a.icu_weighted_avg_watts;
    const ests = [];
    if (np) ests.push({ v: np * (t >= 60 ? 1 : t >= 40 ? 0.97 : 0.95), why: `Op ${dShort(a)} reed je ${Math.round(t)} minuten op gemiddeld ${Math.round(np)} watt` });
    if (a.icu_pm_ftp) ests.push({ v: a.icu_pm_ftp, why: `Intervals.icu schat na je rit van ${dShort(a)} je FTP op ${Math.round(a.icu_pm_ftp)} watt` });
    for (const e of ests) if (!best || e.v > best.v) best = e;
  }
  if (best && best.v >= p.ftp * 1.03 && best.v <= p.ftp * 1.25) out.push({ key: 'ftp', from: p.ftp, to: Math.round(best.v), title: 'Je fietst sterker', text: `FTP van ${p.ftp} naar ${Math.round(best.v)} watt?`, why: `${best.why}. Dat past bij een hogere FTP.` });
  // drempeltempo en drempelhartslag
  let bp = null, bh = null;
  for (const a of recent.filter((a) => /run/.test(kind(a)) && (a.moving_time || 0) >= 1500 && a.distance > 0)) {
    const t = a.moving_time / 60, pace = a.moving_time / (a.distance / 1000), hr = a.average_heartrate || 0;
    if (hr >= p.lthr * 0.93) { const p60 = pace * Math.pow(60 / t, 0.07); if (!bp || p60 < bp.v) bp = { v: p60, why: `Op ${dShort(a)} liep je ${Math.round(t)} minuten op ${fmtPace(pace)} per km met hartslag ${Math.round(hr)}` }; }
    if (t >= 30 && t <= 75 && hr > p.lthr + 2) { const v = hr * (t < 45 ? 0.98 : 1); if (!bh || v > bh.v) bh = { v, why: `Op ${dShort(a)} hield je ${Math.round(t)} minuten een gemiddelde hartslag van ${Math.round(hr)} vol` }; }
  }
  if (bp && bp.v <= p.thrPace - 5 && bp.v >= p.thrPace * 0.85) out.push({ key: 'thrPace', from: p.thrPace, to: Math.round(bp.v), title: 'Je loopt sneller', text: `Drempeltempo van ${fmtPace(p.thrPace)} naar ${fmtPace(Math.round(bp.v))} per km?`, why: `${bp.why}. Dat past bij een sneller drempeltempo.` });
  if (bh && bh.v >= p.lthr + 2) out.push({ key: 'lthr', from: p.lthr, to: Math.round(bh.v), title: 'Je drempelhartslag ligt hoger', text: `Drempelhartslag van ${p.lthr} naar ${Math.round(bh.v)}?`, why: `${bh.why}. Je hartslagzones schuiven dan iets omhoog.` });
  // maximale hartslag
  const mx = recent.reduce((m, a) => (a.max_heartrate > (m?.max_heartrate || 0) ? a : m), null);
  if (mx && mx.max_heartrate > p.hrMax + 1 && mx.max_heartrate < 215) out.push({ key: 'hrMax', from: p.hrMax, to: Math.round(mx.max_heartrate), title: 'Hogere maximale hartslag gezien', text: `Max hartslag van ${p.hrMax} naar ${Math.round(mx.max_heartrate)}?`, why: `Op ${dShort(mx)} haalde je ${Math.round(mx.max_heartrate)}. Je maximum is dus minstens zo hoog.` });
  return out;
}
const MND = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
function dShort(a) { const s = String(a.start_date_local).slice(0, 10); return `${+s.slice(8, 10)} ${MND[+s.slice(5, 7) - 1]}`; }

// ---------- 7. waarom en hoe ----------
const HOW = {
  run: {
    recovery: 'Loop heel rustig, {t}. Praten moet makkelijk gaan. Wandelen mag.',
    easy: 'Houd je hartslag {t}. Loopt hij op, ga dan langzamer. De korte versnellingen aan het eind zijn ontspannen, niet voluit.',
    long: 'Begin rustig, {t}, en blijf daar. Neem bij meer dan 75 minuten iets te drinken mee.',
    threshold: 'Loop de blokken op {t}, gelijkmatig van begin tot eind. Zwaar maar vol te houden. Dribbel rustig in de pauzes.',
    vo2: 'Loop de blokken op {t}. Het laatste blok moet even snel zijn als het eerste, dus start niet te hard.',
    hmpace: 'Loop de blokken op {t}, precies je wedstrijdtempo. Niet sneller, ook al voelt het makkelijk.',
    test: 'Warm goed in. Loop daarna 30 minuten zo hard als je gelijkmatig volhoudt. Start de eerste 5 minuten iets rustiger.',
  },
  bike: {
    recovery: 'Rij licht, {t}. Klein verzet en hoge cadans.',
    endurance: 'Rij op {t}. Je moet kunnen praten. Eet en drink elk half uur iets.',
    long: 'Rij op {t}. Eet elk half uur en drink elk kwartier. Oefen hier je wedstrijdvoeding.',
    sweetspot: 'Rij de blokken op {t}. Gelijkmatig trappen, cadans rond 90.',
    threshold: 'Rij de blokken op {t}. Zwaar maar vol te houden. Rij rustig in de pauzes.',
    vo2: 'Rij de blokken op {t}. Kort en hard. Het laatste blok moet even sterk zijn als het eerste.',
    racepace: 'Rij de blokken op {t}, het vermogen voor je doelsnelheid. Oefen je houding en je voeding.',
    test: 'Warm goed in. Rij daarna 20 minuten zo hard als je gelijkmatig volhoudt. Begin iets onder je FTP en voer op na 10 minuten.',
  },
};
export function howText(sess, p) {
  if (!sess?.steps) return '';
  const tpl = HOW[sess.sport]?.[sess.key]; if (!tpl) return '';
  const flat = []; for (const s of sess.steps) { if (s.repeat) flat.push(...s.steps.map((x) => ({ ...x, rep: true }))); else flat.push(s); }
  const main = flat.filter((s) => !/inlopen|inrijden|uitlopen|uitrijden|dribbel|wandel/i.test(s.label) && !(s.rep && /rustig/i.test(s.label))).sort((a, b) => (b.if ?? 0) - (a.if ?? 0) || b.min - a.min)[0] || flat[0];
  return tpl.replace('{t}', describeTarget(main.t, p) || 'je doel');
}
export { LIB, diffDays };
