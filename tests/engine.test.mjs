import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';

const P = () => structuredClone({ ...E.DEFAULT_PROFILE, tested: { run: '2026-12-01', bike: '2026-12-01' },
  goals: { run: { date: '2027-04-12', distKm: 21.1, paceSec: 270 }, bike: { date: '2027-06-06', distKm: 100, speed: 32 } } });
const FROM = '2026-12-07'; // maandag

test('datums: maandag, optellen, verschil over zomertijd', () => {
  assert.equal(E.weekday('2026-12-07'), 0);
  assert.equal(E.addDays('2027-03-27', 2), '2027-03-29');
  assert.equal(E.diffDays('2027-03-27', '2027-03-29'), 2);
  assert.equal(E.mondayOf('2026-12-13'), '2026-12-07');
});

test('voorspellingen kloppen met de hand nagerekend', () => {
  const p = P();
  const b = E.predictBike(p);
  // 32 km/u, 89 kg, CdA .32: lucht 0.5*1.225*.32*8.889^3 = 137.6 W, rol .005*89*9.81*8.889 = 38.8 W, /0.97 = 181.8 W
  assert.ok(Math.abs(b.need - 181.8) < 1, `need ${b.need}`);
  assert.ok(Math.abs(E.powerForSpeed(p, E.speedForPower(p, 200)) - 200) < 0.01);
  const r = E.predictRun(p);
  assert.ok(Math.abs(r.pace - 288.4) < 0.1);
  assert.equal(E.fmtTime(5697), '1:34:57');
  assert.equal(E.fmtPace(270), '4:30');
});

test('workout tekst volgt Intervals.icu syntax', () => {
  const s = E.LIB.run.threshold.build(60);
  const t = E.toIntervalsText(s);
  assert.match(t, /^- Inlopen 15m 81-89% LTHR/);
  assert.match(t, /\n\n\dx\n- Drempel \d+m 97-102% Pace\n- Dribbel 2m 60-81% LTHR\n\n- Uitlopen 10m 60-81% LTHR$/);
  const b = E.toIntervalsText(E.LIB.bike.sweetspot.build(75));
  assert.match(b, /- Sweet spot \d+m 88-93%/);
  assert.doesNotMatch(b, /\n{3}/);
});

test('elke sessie past in de beschikbare tijd (alle sessies, 20 t/m 300 min)', () => {
  const ctx = { phase: 'build', hmPct: 104, racePct: 0.8 };
  for (const sp of ['run', 'bike']) for (const [k, S] of Object.entries(E.LIB[sp])) for (let M = S.min; M <= 300; M += 5) {
    const steps = S.build(M, ctx); const min = E.sessionMinutes(steps);
    assert.ok(min <= M + 0.5 || k === 'test', `${sp}.${k} M=${M} gaf ${min}`);
    assert.ok(min >= Math.min(M, S.min) * 0.6, `${sp}.${k} M=${M} te kort: ${min}`);
    assert.ok(E.sessionLoad(steps) > 0);
  }
});

test('plan: standaardweek, nooit twee zware dagen achter elkaar', () => {
  const pl = E.plan({ profile: P(), from: FROM, days: 14 });
  assert.equal(pl.length, 14);
  for (let i = 1; i < pl.length; i++) assert.ok(!(pl[i].hard && pl[i - 1].hard), `${pl[i].date} na zware dag`);
  assert.equal(pl[0].sport, 'rest'); // maandag rust in standaardweek
  assert.ok(pl.some((d) => d.long && d.sport === 'run'), 'lange duurloop ontbreekt');
  assert.ok(pl.some((d) => d.long && d.sport === 'bike'), 'lange duurrit ontbreekt');
});

test('plan: minder dan 20 min of rust = rustdag; respecteert sportkeuze', () => {
  const avail = { '2026-12-08': { min: 15, sport: 'run' }, '2026-12-09': { min: 60, sport: 'bike' } };
  const pl = E.plan({ profile: P(), avail, from: FROM });
  assert.equal(pl[1].sport, 'rest');
  assert.equal(pl[2].sport, 'bike');
  assert.ok(pl[2].min <= 60);
});

test('plan: erg vermoeid = geen zware training', () => {
  const pl = E.plan({ profile: P(), from: FROM, fitness: { ctl: 40, atl: 80 } });
  assert.ok(pl.slice(0, 3).every((d) => !d.hard), JSON.stringify(pl.slice(0, 3).map((d) => d.key)));
});

test('plan: gisteren zwaar in logboek = vandaag rustig', () => {
  const history = [{ date: '2026-12-06', sport: 'run', min: 50, load: 70, hard: true }];
  const avail = { '2026-12-07': { min: 60, sport: 'run' } };
  const pl = E.plan({ profile: P(), history, avail, from: FROM });
  assert.equal(pl[0].hard, false);
  assert.match(pl[0].why, /gisteren was zwaar/);
});

test('plan: test wordt gepland als nog nooit getest', () => {
  const p = P(); p.tested = { run: null, bike: null };
  const pl = E.plan({ profile: p, from: FROM, days: 7 });
  assert.ok(pl.some((d) => d.test), pl.map((d) => d.key).join(','));
});

test('plan: vandaag al getraind = niets nieuws', () => {
  const pl = E.plan({ profile: P(), history: [{ date: FROM, sport: 'bike', min: 60, load: 50, hard: false }], from: FROM });
  assert.equal(pl[0].key, 'done');
});

test('plan: wedstrijddag en afbouw', () => {
  const p = P(); p.goals.run.date = '2026-12-13';
  const pl = E.plan({ profile: p, from: FROM, avail: { '2026-12-07': { min: 90, sport: 'run' }, '2026-12-08': { min: 90, sport: 'run' } } });
  assert.equal(pl[6].key, 'race');
  assert.ok(pl.slice(0, 6).every((d) => !d.hard), pl.map((d) => d.key).join(','));
  assert.ok(pl[0].min <= 40);
});

test('uitvoering beoordelen', () => {
  const planned = { sport: 'run', min: 60, load: 60, hard: true };
  assert.equal(E.scoreExecution(planned, null).label, 'Gemist');
  assert.equal(E.scoreExecution(planned, { sport: 'run', min: 60, load: 60, hard: true }).score, 100);
  assert.ok(E.scoreExecution(planned, { sport: 'run', min: 30, load: 25, hard: false }).score < 60);
  assert.equal(E.scoreExecution(planned, { compliance: 92, sport: 'run' }).label, 'Top');
});

test('activiteit normaliseren', () => {
  const a = E.normActivity({ id: 'i1', start_date_local: '2026-12-06T08:00:00', type: 'VirtualRide', moving_time: 3600, icu_training_load: 90, icu_intensity: 95 });
  assert.equal(a.sport, 'bike'); assert.equal(a.hard, true); assert.equal(a.min, 60); assert.equal(a.date, '2026-12-06');
});

test('describeTarget geeft echte getallen', () => {
  const p = P();
  assert.equal(E.describeTarget({ k: 'pow', lo: 88, hi: 93 }, p), '198-209 W');
  assert.equal(E.describeTarget({ k: 'pace', lo: 97, hi: 102 }, p), '4:35-4:49 /km');
});

test('plan: hooguit één test per sport per plan, en niet opnieuw vlak na een geplande test', () => {
  const p = P(); p.tested = { run: null, bike: null };
  const avail = {}; for (let i = 0; i < 7; i++) avail[E.addDays(FROM, i)] = { min: 90, sport: i % 2 ? 'run' : 'bike' };
  const pl = E.plan({ profile: p, avail, from: FROM });
  for (const sp of ['run', 'bike']) assert.ok(pl.filter((d) => d.test && d.sport === sp).length <= 1, sp);
  p.testPlanned = { bike: '2026-12-05', run: '2026-12-05' };
  const pl2 = E.plan({ profile: p, avail, from: FROM });
  assert.ok(!pl2.some((d) => d.test), 'test herhaald binnen 14 dagen');
});

import { eventName, toEvent } from '../src/intervals.js';
test('Intervals naam begint met dag en datum', () => {
  const n = eventName({ date: '2026-12-09', title: 'Duurloop', min: 45 });
  assert.equal(n, 'Wo 9 dec Duurloop 45 min');
  assert.equal(toEvent({ date: '2026-12-13', title: 'Lange duurloop', min: 60, sport: 'run', text: '- 10m Z2 HR', avail: {} }).name, 'Zo 13 dec Lange duurloop 60 min');
  assert.equal(eventName({ date: '2027-01-01', title: 'Herstelrit', min: 30 }), 'Vr 1 jan Herstelrit 30 min');
});

test('hartslagdoelen: app en export gebruiken dezelfde grenzen', () => {
  const p = { ...P(), lthr: 162 };
  assert.equal(E.describeTarget({ k: 'hr', z: 'Z2' }, p), '131-144 bpm');
  assert.equal(E.describeTarget({ k: 'hr', z: 'Z1' }, p), 'onder 131 bpm');
  assert.equal(E.toIntervalsText([{ min: 15, label: 'Inlopen', t: { k: 'hr', z: 'Z2' } }]), '- Inlopen 15m 81-89% LTHR');
});
