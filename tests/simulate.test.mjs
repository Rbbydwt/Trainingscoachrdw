// Controle 2: simuleer 26 weken met willekeurige beschikbaarheid en vervangen plannen elke dag,
// alsof je elke dag je beschikbaarheid wijzigt. Controleer harde regels over het geheel.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';

let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

test('26 weken simulatie: regels blijven overeind', () => {
  const p = structuredClone(E.DEFAULT_PROFILE);
  p.goals.run.date = '2027-04-11'; p.goals.bike.date = '2027-06-06';
  const history = []; let fit = { ctl: 35, atl: 35 }; let day = '2026-12-07';
  const stats = { run: 0, bike: 0, hard: 0, rest: 0, tests: 0 };
  for (let i = 0; i < 182; i++) {
    const avail = {};
    for (let k = 0; k < 7; k++) { const r = rnd(); avail[E.addDays(day, k)] = { min: [0, 30, 45, 60, 75, 90, 120, 180][Math.floor(rnd() * 8)], sport: r < 0.35 ? 'any' : r < 0.6 ? 'run' : r < 0.85 ? 'bike' : 'rest' }; }
    const pl = E.plan({ profile: p, avail, history, fitness: fit, from: day, days: 7 });
    const t = pl[0];
    // regels per dag
    assert.ok(t.min <= Math.max(avail[day].min, 0) + 0.5 || t.test, `${day} ${t.key} ${t.min} > ${avail[day].min}`);
    if (avail[day].sport === 'run' || avail[day].sport === 'bike') assert.ok(t.sport === avail[day].sport || t.sport === 'rest' || t.race, `${day} ${t.key} sport ${t.sport} != ${avail[day].sport}`);
    const y = history.find((h) => h.date === E.addDays(day, -1));
    if (y?.hard) assert.ok(!t.hard, `${day} zwaar na zware dag`);
    for (const g of [p.goals.run.date, p.goals.bike.date]) { const d = E.diffDays(day, g); if (d > 0 && d <= 6) assert.ok(!t.hard && !t.long, `${day} zwaar/lang in wedstrijdweek`); }
    if (t.text) assert.doesNotMatch(t.text, /NaN|undefined/);
    // "uitvoeren"
    if (t.sport !== 'rest' && !t.race) { history.push({ date: day, sport: t.sport, min: t.min, load: t.load, hard: t.hard }); stats[t.sport]++; if (t.hard) stats.hard++; if (t.test) { stats.tests++; p.tested[t.sport] = day; } }
    else stats.rest++;
    fit = E.stepFitness(fit.ctl, fit.atl, t.load || 0);
    assert.ok(fit.ctl - fit.atl > -45, `${day} vorm te laag: ${fit.ctl - fit.atl}`);
    day = E.addDays(day, 1);
  }
  const total = stats.run + stats.bike;
  assert.ok(stats.hard / total < 0.4, `te veel zware sessies: ${stats.hard}/${total}`);
  assert.ok(stats.tests >= 3, `te weinig tests: ${stats.tests}`);
  console.log('simulatie', stats, 'eindfitness', Math.round(fit.ctl));
});
