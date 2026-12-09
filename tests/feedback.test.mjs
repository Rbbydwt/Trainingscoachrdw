import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import * as F from '../src/feedback.js';

const p = { ...E.DEFAULT_PROFILE, lthr: 162, thrPace: 280, ftp: 225, hrMax: 180 };
// nepstream: per seconde, met een functie die per tijdstip hartslag en snelheid geeft
const mk = (sec, f) => { const time = [], hr = [], v = [], w = []; for (let t = 0; t < sec; t++) { const x = f(t); time.push(t); hr.push(x.hr); v.push(x.v); w.push(x.w ?? null); } return { time, hr, v, w }; };

test('looptest perfect gevolgd geeft hoog cijfer en testresultaat', () => {
  const s = E.LIB.run.test.build(); const plan = F.flatPlan(s, p);
  assert.equal(plan.length, 3);
  // inlopen hartslag 140 (zone 131-144), test 4:30 = 3.70 m/s, uitlopen 120
  const st = mk(55 * 60, (t) => t < 900 ? { hr: 138, v: 2.9 } : t < 2700 ? { hr: 165, v: 1000 / 268 } : { hr: 120, v: 2.6 });
  const r = F.analyze({ plan, streams: st, sport: 'run' });
  assert.ok(r.cijfer >= 9, 'cijfer ' + r.cijfer);
  assert.equal(r.test.pace, 268); assert.equal(r.test.hr, 165);
  assert.match(r.tips[0], /Netjes/);
});

test('te snel gestart blok en te harde uitloop worden benoemd', () => {
  const s = E.LIB.run.threshold.build(60); const plan = F.flatPlan(s, p);
  let at = 0; const bounds = plan.map((b) => { const r = [at, at + b.sec, b]; at += b.sec; return r; });
  const st = mk(at, (t) => { const b = bounds.find(([a, z]) => t >= a && t < z)[2]; if (b.role === 'main') return { hr: 160, v: 1000 / 255 }; if (b.role === 'cool') return { hr: 150, v: 2.8 }; return { hr: 125, v: 2.6 }; });
  const r = F.analyze({ plan, streams: st, sport: 'run' });
  assert.ok(r.cijfer < 7, 'cijfer ' + r.cijfer);
  assert.match(r.tips.join(' '), /te snel/);
  assert.match(r.tips.join(' '), /rustige stukken waren te hard/);
  assert.ok(r.bars.find((b) => b.kind === 'pace').pct < 20);
});

test('te vroeg gestopt telt mee en blokken heten niet gedaan', () => {
  const s = E.LIB.bike.endurance.build(60); const plan = F.flatPlan(s, p);
  const st = mk(30 * 60, () => ({ hr: 130, v: 8, w: 150 }));
  const r = F.analyze({ plan, streams: st, sport: 'bike' });
  assert.ok(r.completion < 0.55); assert.match(r.tips.join(' '), /stopte na 30 van de 60/);
});

test('workout_doc van Intervals wordt goed gelezen', () => {
  const doc = { steps: [{ duration: 900, text: 'Inlopen', hr: { start: 81, end: 89, units: '%lthr' } }, { reps: 2, steps: [{ duration: 600, text: 'Drempel', pace: { start: 97, end: 102, units: '%pace' } }, { duration: 120, text: 'Dribbel', hr: { start: 60, end: 81, units: '%lthr' } }] }] };
  const f = F.flatWorkoutDoc(doc, p);
  assert.equal(f.length, 5); assert.equal(f[0].target.lo, 131); assert.equal(f[1].label, 'Drempel 1'); assert.equal(f[1].target.lo, 275); assert.equal(f[1].target.hi, 289); assert.equal(f[2].role, 'rec'); assert.ok(f[2].target.onlyMax);
});

test('gevoel: twee keer te zwaar geeft voorstel, zwaar na test niet', () => {
  const today = '2026-12-10';
  assert.equal(F.feelAdvice({ '2026-12-08': 3, '2026-12-09': 3 }, { '2026-12-08': { test: true, hard: true }, '2026-12-09': {} }, today), null);
  assert.equal(F.feelAdvice({ '2026-12-08': 4, '2026-12-09': 3 }, {}, today).dir, -1);
  assert.equal(F.feelAdvice({ '2026-12-07': 1, '2026-12-09': 1 }, {}, today).dir, 1);
  assert.equal(F.feelAdvice({ '2026-12-09': 4 }, {}, today), null);
});

test('bijsturen: lichter maakt één zware training rustig', () => {
  const plan = E.plan({ profile: { ...p, tested: { run: '2026-12-01', bike: '2026-12-01' } }, from: '2026-12-10', days: 7 });
  const hard = plan.filter((d) => d.hard).length; assert.ok(hard >= 1);
  const t = F.applyTweak(plan, { dir: -1, until: '2026-12-17' }, p, '2026-12-10');
  assert.equal(t.filter((d) => d.hard).length, hard - 1);
});

test('gemiste zware training komt terug in het plan', () => {
  const log = { '2026-12-08': { sport: 'run', key: 'threshold', title: 'Drempeltraining', hard: true }, '2026-12-09': { sport: 'run', key: 'easy', hard: false } };
  const m = F.missedSessions(log, new Set(['2026-12-09']), '2026-12-10');
  assert.equal(m.length, 1); assert.equal(m[0].key, 'threshold');
  const plan = E.plan({ profile: { ...p, tested: { run: '2026-12-01', bike: '2026-12-01' } }, from: '2026-12-10', days: 7 });
  assert.ok(F.whereBack(m[0], plan));
});

test('voorstellen: sterke rit geeft hogere FTP, rustige loop geeft niets', () => {
  const acts = [
    { start_date_local: '2026-12-05T10:00:00', type: 'Ride', moving_time: 3600, icu_weighted_avg_watts: 245 },
    { start_date_local: '2026-12-05T13:49:00', type: 'Run', moving_time: 3619, distance: 13150, average_heartrate: 146, max_heartrate: 160 },
  ];
  const s = F.thresholdSuggestions(acts, p, '2026-12-10');
  assert.deepEqual(s.map((x) => x.key), ['ftp']); assert.equal(s[0].to, 245);
  const s2 = F.thresholdSuggestions([{ start_date_local: '2026-12-06T10:00:00', type: 'Run', moving_time: 2400, distance: 9000, average_heartrate: 170, max_heartrate: 186 }], p, '2026-12-10');
  assert.deepEqual(s2.map((x) => x.key).sort(), ['hrMax', 'lthr', 'thrPace']);
});

test('hoe tekst gebruikt de echte doelen', () => {
  const s = E.buildSession('2026-12-10', 'run', 'threshold', 60, p);
  assert.match(F.howText(s, p), /4:3\d-4:4\d \/km|4:\d\d-4:\d\d \/km/);
  const e = E.buildSession('2026-12-10', 'run', 'easy', 45, p);
  assert.match(F.howText(e, p), /131-144 bpm/);
});
