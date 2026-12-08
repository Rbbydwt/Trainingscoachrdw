// Trainingscoach plan-engine. Pure functies, geen netwerk. Draait in de browser en in Node (tests).

// ---------- datums (altijd lokale 'YYYY-MM-DD', rekenen via UTC om zomertijd te vermijden) ----------
export const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const fmt = (dt) => dt.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return fmt(d); };
export const diffDays = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5); // b - a
export const weekday = (s) => (toDate(s).getUTCDay() + 6) % 7; // 0 = maandag
export const mondayOf = (s) => addDays(s, -weekday(s));
export const todayLocal = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const r5 = (x) => Math.max(5, Math.round(x / 5) * 5);

// ---------- standaardprofiel ----------
export const DEFAULT_PROFILE = {
  hrMax: 180, lthr: 162, ftp: 225, thrPace: 280, // drempeltempo in sec per km
  riderKg: 80, bikeKg: 9, cda: 0.32, crr: 0.005,
  tested: { run: null, bike: null },              // datum van laatste test, null = nog nooit
  goals: {
    run: { date: '', distKm: 21.1, paceSec: 270 },
    bike: { date: '', distKm: 100, speed: 32 },
  },
  // standaard week: maandag t/m zondag
  week: [
    { min: 0, sport: 'rest' }, { min: 60, sport: 'run' }, { min: 75, sport: 'bike' },
    { min: 50, sport: 'run' }, { min: 0, sport: 'rest' }, { min: 150, sport: 'bike' }, { min: 90, sport: 'run' },
  ],
};

export const SPORT_NL = { run: 'Hardlopen', bike: 'Fietsen', any: 'Coach kiest', rest: 'Rust' };

// ---------- doelen en voorspellingen ----------
export const fmtPace = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
export const fmtTime = (sec) => { sec = Math.round(sec); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };

// Halve marathon tempo ligt ongeveer 3% boven drempeltempo (drempel = wat je ~1 uur volhoudt).
export const predictRun = (p) => {
  const pace = p.thrPace * 1.03, dist = p.goals.run.distKm;
  return { pace, time: pace * dist, goalTime: p.goals.run.paceSec * dist, neededThr: p.goals.run.paceSec / 1.03 };
};

// Natuurkunde fietsen: vermogen = luchtweerstand + rolweerstand, 3% verlies in de aandrijving.
export const powerForSpeed = (p, kmh) => {
  const v = kmh / 3.6, m = p.riderKg + p.bikeKg;
  return (0.5 * 1.225 * p.cda * v ** 3 + p.crr * m * 9.81 * v) / 0.97;
};
export const speedForPower = (p, watts) => { let lo = 5, hi = 60; for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; powerForSpeed(p, mid) > watts ? (hi = mid) : (lo = mid); } return lo; };
export const BIKE_SUSTAIN = 0.78; // ~3 uur solo houd je ongeveer 78% van je FTP vol
export const predictBike = (p) => {
  const need = powerForSpeed(p, p.goals.bike.speed);
  const speed = speedForPower(p, p.ftp * BIKE_SUSTAIN);
  return { need, neededFtp: need / BIKE_SUSTAIN, speed, time: (p.goals.bike.distKm / speed) * 3600, racePct: need / p.ftp };
};

// ---------- belasting ----------
// Load ~ TSS: uren x IF^2 x 100. IF per soort stap:
const IF = { z1: 0.6, z2: 0.7, z3: 0.8, ss: 0.9, thr: 1.0, vo2: 1.1, test: 1.02, stride: 0.7 };
const stepLoad = (s) => (s.min / 60) * (s.if ?? 0.7) ** 2 * 100;
export const sessionLoad = (steps) => Math.round(flat(steps).reduce((a, s) => a + stepLoad(s), 0));
export const sessionMinutes = (steps) => Math.round(flat(steps).reduce((a, s) => a + s.min, 0));
function flat(steps) { const o = []; for (const s of steps) { if (s.repeat) for (let i = 0; i < s.repeat; i++) o.push(...s.steps); else o.push(s); } return o; }

// Fitness (42 dagen) en vermoeidheid (7 dagen), zoals Intervals.icu en TrainingPeaks.
export const stepFitness = (ctl, atl, load) => ({ ctl: ctl + (load - ctl) / 42, atl: atl + (load - atl) / 7 });

// ---------- stappen bouwen ----------
// t = doel: {k:'hr', z:'Z2'} | {k:'pace', lo, hi} (in % van drempeltempo) | {k:'pow', lo, hi} (in % van FTP)
const st = (min, label, t, ifv) => ({ min: Math.round(min * 10) / 10, label, t, if: ifv });
const hrz = (z) => ({ k: 'hr', z });
const pace = (lo, hi) => ({ k: 'pace', lo, hi });
const pow = (lo, hi) => ({ k: 'pow', lo, hi });

function targetText(t) {
  if (!t) return '';
  if (t.k === 'hr') { const [lo, hi] = hrRange(t.z); return `${lo}-${hi}% LTHR`; }
  if (t.k === 'pace') return `${t.lo}-${t.hi}% Pace`;
  if (t.k === 'pow') return `${t.lo}-${t.hi}%`;
  return '';
}
function durText(min) { return min >= 1 && Number.isInteger(min) ? `${min}m` : `${Math.round(min * 60)}s`; }

// Intervals.icu workout tekst. Herhalingen staan los, met een lege regel ervoor en erna.
export function toIntervalsText(steps) {
  const lines = [];
  for (const s of steps) {
    if (s.repeat) { lines.push('', `${s.repeat}x`); for (const x of s.steps) lines.push(`- ${x.label} ${durText(x.min)} ${targetText(x.t)}`.trim()); lines.push(''); }
    else lines.push(`- ${s.label} ${durText(s.min)} ${targetText(s.t)}`.trim());
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Doelen omrekenen naar echte getallen voor de uitleg op het scherm.
export function describeTarget(t, p) {
  if (!t) return '';
  if (t.k === 'hr') {
    const [lo, hi] = hrRange(t.z).map((x) => Math.round(x * p.lthr / 100));
    return t.z === 'Z1' ? `onder ${hi} bpm` : `${lo}-${hi} bpm`;
  }
  if (t.k === 'pace') return `${fmtPace(p.thrPace * 100 / t.hi)}-${fmtPace(p.thrPace * 100 / t.lo)} /km`;
  if (t.k === 'pow') return `${Math.round(t.lo * p.ftp / 100)}-${Math.round(t.hi * p.ftp / 100)} W`;
  return '';
}
// Hartslagzones als % van drempelhartslag (Friel, zoals Intervals.icu standaard)
export const HR_ZONES = { Z1: [0, 81], Z2: [81, 89], Z3: [90, 93], Z4: [94, 99], Z5: [100, 106] };
// Percentages die naar Intervals.icu gaan, zodat app en Watch dezelfde grenzen gebruiken.
// Z1 heeft eigenlijk geen ondergrens; de Watch wil er wel een, dus 60%.
const hrRange = (z) => [HR_ZONES[z][0] || 60, HR_ZONES[z][1]];

// ---------- sessiebibliotheek ----------
// Kies de langste herhaling die minstens nMin keer past, inclusief rust na elke herhaling.
const fit = (work, reps, rest, nMin, nMax) => { for (const r of reps) { const n = Math.floor(work / (r + rest)); if (n >= nMin) return [r, Math.min(n, nMax)]; } const r = reps[reps.length - 1]; return [r, nMin]; };
// Elke sessie: min = minimaal benodigde minuten, hard = zware training, build(M, ctx) -> stappen
const W = (m, sport) => sport === 'run' ? st(m, 'Inlopen', hrz('Z2'), IF.z2) : st(m, 'Inrijden', pow(55, 70), IF.z2);
const C = (m, sport) => sport === 'run' ? st(m, 'Uitlopen', hrz('Z1'), IF.z1) : st(m, 'Uitrijden', pow(45, 60), IF.z1);

export const LIB = {
  run: {
    recovery: { title: 'Herstelloop', min: 20, hard: false, why: 'Bloed laten stromen zonder nieuwe vermoeidheid. Echt rustig, praten moet makkelijk gaan.',
      build: (M) => [st(clamp(r5(M), 20, 40), 'Rustig', hrz('Z1'), IF.z1)] },
    easy: { title: 'Duurloop', min: 25, hard: false, why: 'Zone 2 bouwt je motor: hart, bloedvaten en vetverbranding. Dit is 80% van je training.',
      build: (M) => { const d = clamp(r5(M), 25, 75); return d >= 40 ? [st(d - 2, 'Duurloop', hrz('Z2'), IF.z2), { repeat: 4, steps: [st(0.33, 'Versnelling', pace(110, 120), IF.stride), st(0.17, 'Wandel', hrz('Z1'), IF.z1)] }] : [st(d, 'Duurloop', hrz('Z2'), IF.z2)]; } },
    long: { title: 'Lange duurloop', min: 60, hard: false, long: true, why: 'Leert je lichaam lang door te gaan. De belangrijkste training voor de halve marathon.',
      build: (M, c) => { const max = c.phase === 'taper' ? 60 : c.phase === 'build' ? 120 : 100; const d = clamp(r5(M), 60, max);
        if (c.phase === 'build' && d >= 85) { const hm = c.hmPct; return [st(d - 20, 'Lang rustig', hrz('Z2'), IF.z2), st(15, 'HM tempo', pace(hm - 1, hm + 1), IF.thr * 0.97), st(5, 'Uitlopen', hrz('Z1'), IF.z1)]; }
        return [st(d, 'Lang rustig', hrz('Z2'), IF.z2)]; } },
    threshold: { title: 'Drempeltraining', min: 45, hard: true, why: 'Trekt je drempel omhoog: het tempo dat je lang volhoudt zonder te verzuren. Direct winst voor je HM tijd.',
      build: (M) => { const [rep, n] = fit(M - 25, [12, 10, 8], 2, 2, 4);
        return [W(15, 'run'), { repeat: n, steps: [st(rep, 'Drempel', pace(97, 102), IF.thr), st(2, 'Dribbel', hrz('Z1'), IF.z1)] }, C(10, 'run')]; } },
    vo2: { title: 'VO2 max intervallen', min: 40, hard: true, why: 'Maakt je motor groter. Kort en hard, de rust ertussen is net zo belangrijk.',
      build: (M) => { const [, n] = fit(M - 25, [3], 2, 3, 6); return [W(15, 'run'), { repeat: n, steps: [st(3, 'Hard', pace(105, 110), IF.vo2), st(2, 'Dribbel', hrz('Z1'), IF.z1)] }, C(10, 'run')]; } },
    hmpace: { title: 'HM wedstrijdtempo', min: 50, hard: true, why: 'Je benen leren hoe 4:30 per km voelt. Specifiek voor je doel.',
      build: (M, c) => { const [rep, n] = fit(M - 25, [20, 15, 12], 3, 1, 3); const hm = c.hmPct;
        return [W(15, 'run'), { repeat: n, steps: [st(rep, 'HM tempo', pace(hm - 1, hm + 1), IF.thr * 0.97), st(3, 'Rustig', hrz('Z2'), IF.z2)] }, C(10, 'run')]; } },
    test: { title: 'Looptest 30 minuten', min: 55, hard: true, test: true, why: 'Meet je drempeltempo en drempelhartslag. Loop 30 minuten zo hard als je gelijkmatig volhoudt. De app gebruikt het gemiddelde van de laatste 20 minuten.',
      build: () => [W(15, 'run'), st(30, 'TEST gelijkmatig max', pace(100, 108), IF.test), C(10, 'run')] },
  },
  bike: {
    recovery: { title: 'Herstelrit', min: 20, hard: false, why: 'Losfietsen. Licht verzet, hoge cadans, niets forceren.',
      build: (M) => [st(clamp(r5(M), 20, 60), 'Rustig', pow(45, 55), IF.z1)] },
    endurance: { title: 'Duurrit', min: 45, hard: false, why: 'Zone 2 op de fiets: veel aerobe winst met weinig vermoeidheid.',
      build: (M) => [st(clamp(r5(M), 45, 150), 'Duur', pow(60, 75), IF.z2)] },
    long: { title: 'Lange duurrit', min: 90, hard: false, long: true, why: 'Uithoudingsvermogen voor 100 km. Oefen ook eten en drinken onderweg.',
      build: (M, c) => { const max = c.phase === 'taper' ? 120 : 240; const d = clamp(r5(M), 90, max);
        if (c.phase === 'build' && d >= 150) { const rp = Math.round(c.racePct * 100); return [st(d - 50, 'Duur', pow(60, 75), IF.z2), { repeat: 2, steps: [st(20, 'Wedstrijdtempo', pow(rp - 2, rp + 2), rp / 100), st(5, 'Rustig', pow(55, 65), IF.z1)] }]; }
        return [st(d, 'Duur', pow(60, 75), IF.z2)]; } },
    sweetspot: { title: 'Sweet spot', min: 60, hard: true, why: 'Net onder je drempel. Veel winst voor je FTP en goed te herstellen.',
      build: (M) => { const [rep, n] = fit(M - 25, [20, 15, 12], 5, 2, 3);
        return [W(15, 'bike'), { repeat: n, steps: [st(rep, 'Sweet spot', pow(88, 93), IF.ss), st(5, 'Rustig', pow(50, 60), IF.z1)] }, C(10, 'bike')]; } },
    threshold: { title: 'Drempelblokken', min: 55, hard: true, why: 'Rond je FTP rijden. Zo schuift de grens tussen aeroob en anaeroob omhoog.',
      build: (M) => { const [rep, n] = fit(M - 25, [12, 10, 8], 4, 2, 4);
        return [W(15, 'bike'), { repeat: n, steps: [st(rep, 'Drempel', pow(95, 102), IF.thr), st(4, 'Rustig', pow(50, 60), IF.z1)] }, C(10, 'bike')]; } },
    vo2: { title: 'VO2 max blokken', min: 50, hard: true, why: 'Kort boven je FTP. Vergroot je topvermogen.',
      build: (M) => { const [, n] = fit(M - 25, [4], 4, 3, 6); return [W(15, 'bike'), { repeat: n, steps: [st(4, 'Hard', pow(108, 118), IF.vo2), st(4, 'Rustig', pow(45, 55), IF.z1)] }, C(10, 'bike')]; } },
    racepace: { title: '100 km tempo', min: 70, hard: true, why: 'Lange blokken op het vermogen dat je voor 32 km/u nodig hebt. Wennen aan je doeltempo.',
      build: (M, c) => { const [rep, n] = fit(M - 25, [30, 25, 20], 5, 1, 3); const rp = Math.round(c.racePct * 100);
        return [W(15, 'bike'), { repeat: n, steps: [st(rep, 'Wedstrijdtempo', pow(rp - 2, rp + 2), rp / 100), st(5, 'Rustig', pow(50, 60), IF.z1)] }, C(10, 'bike')]; } },
    test: { title: 'FTP test 20 minuten', min: 55, hard: true, test: true, why: 'Meet je FTP. Rij 20 minuten zo hard als je gelijkmatig volhoudt. FTP = 95% van je gemiddelde vermogen.',
      build: () => [W(15, 'bike'), { repeat: 1, steps: [st(5, 'Opwarmen hard', pow(100, 105), IF.thr), st(5, 'Rustig', pow(50, 55), IF.z1)] }, st(20, 'TEST gelijkmatig max', pow(100, 110), IF.test), C(10, 'bike')] },
  },
};

// Volgorde van zware sessies per fase. De app wisselt ze af.
const KEYS = {
  run: { base: ['threshold'], build: ['threshold', 'vo2', 'hmpace'], taper: ['hmpace'] },
  bike: { base: ['sweetspot'], build: ['racepace', 'vo2', 'threshold'], taper: ['racepace'] },
};
const WEEK_TARGET = { base: { run: 3, bike: 2 }, build: { run: 3, bike: 3 }, taper: { run: 2, bike: 2 } };
const MAX_HARD = { base: 2, build: 3, taper: 1, race: 0 };
export const TEST_EVERY = 42; // dagen

export function phaseFor(goalDate, day) {
  if (!goalDate) return 'base';
  const d = diffDays(day, goalDate);
  if (d < 0) return 'base';
  if (d <= 6) return 'race';
  if (d <= 13) return 'taper';
  if (d <= 84) return 'build';
  return 'base';
}

// ---------- normaliseren van Intervals.icu activiteiten ----------
export function sportOf(type = '') {
  const t = type.toLowerCase();
  if (t.includes('run')) return 'run';
  if (t.includes('ride') || t.includes('cycl') || t.includes('bike')) return 'bike';
  return 'other';
}
export function normActivity(a) {
  const min = (a.moving_time ?? a.elapsed_time ?? 0) / 60;
  const load = a.icu_training_load ?? a.training_load ?? 0;
  const ifv = a.icu_intensity != null ? a.icu_intensity / (a.icu_intensity > 3 ? 100 : 1) : null;
  const hard = (ifv != null && ifv >= 0.85) || (min > 0 && load / (min / 60) >= 80);
  return { id: a.id, date: String(a.start_date_local).slice(0, 10), sport: sportOf(a.type), type: a.type, name: a.name, min, load, hard,
    hr: a.average_heartrate ?? null, watts: a.icu_weighted_avg_watts ?? a.icu_average_watts ?? null, dist: a.distance ?? null,
    pairedEvent: a.paired_event_id ?? null, compliance: a.compliance ?? null };
}

// ---------- beschikbaarheid ----------
export function availFor(day, profile, avail) {
  const a = avail?.[day];
  if (a) return { min: +a.min || 0, sport: a.sport || 'any', time: a.time || '', custom: true };
  const w = profile.week[weekday(day)];
  return { min: w.min, sport: w.sport, time: w.time || '', custom: false };
}

// ---------- de planner ----------
/**
 * plan({ profile, avail, history, fitness:{ctl,atl}, from, days, done:{date:true} })
 * Geeft per dag een sessie of rust, met uitleg waarom.
 */
export function plan({ profile, avail = {}, history = [], fitness = { ctl: 30, atl: 30 }, from, days = 7 }) {
  const p = profile;
  const runPred = predictRun(p), bikePred = predictBike(p);
  const hmPct = Math.round((p.thrPace / p.goals.run.paceSec) * 100);
  const racePct = clamp(bikePred.racePct, 0.6, 0.95);
  const out = [];
  const hist = history.filter((h) => h.sport !== 'other' || h.load > 0);
  const doneDays = new Set(hist.filter((h) => h.date === from).map((h) => h.date));
  let { ctl, atl } = fitness;
  const hardDates = new Set(hist.filter((h) => h.hard).map((h) => h.date));
  const keyIdx = { run: 0, bike: 0 };
  const testsThisPlan = new Set();
  // Welke sleutelsessie was het laatst? Ga verder in de rij.
  for (const sp of ['run', 'bike']) keyIdx[sp] = hist.filter((h) => h.sport === sp && h.hard).length;

  const windowStats = (day, sport) => { // in de week (ma-zo) van 'day': aantal sessies, harde sessies, lange gedaan
    const mon = mondayOf(day), sun = addDays(mon, 6);
    const inWeek = (d) => d >= mon && d <= sun;
    const all = [...hist.filter((h) => inWeek(h.date)), ...out.filter((o) => o.sport !== 'rest' && inWeek(o.date))];
    return {
      count: all.filter((x) => x.sport === sport).length,
      hard: all.filter((x) => x.hard).length,
      long: all.some((x) => x.sport === sport && (x.long || (x.min >= (sport === 'run' ? 60 : 90) && !x.hard))),
    };
  };

  for (let i = 0; i < days; i++) {
    const day = addDays(from, i);
    const av = availFor(day, p, avail);
    const runPhase = phaseFor(p.goals.run.date, day), bikePhase = phaseFor(p.goals.bike.date, day);
    const base = { date: day, avail: av };

    // vandaag al getraind: niets nieuws plannen
    if (doneDays.has(day)) { out.push({ ...base, sport: 'rest', key: 'done', title: 'Al getraind', why: 'Er staat vandaag al een training in je logboek.', min: 0, load: 0 }); ({ ctl, atl } = stepFitness(ctl, atl, hist.filter(h => h.date === day).reduce((a, h) => a + h.load, 0))); continue; }

    // wedstrijddag
    const raceSport = p.goals.run.date === day ? 'run' : p.goals.bike.date === day ? 'bike' : null;
    if (raceSport) { out.push({ ...base, sport: raceSport, key: 'race', title: raceSport === 'run' ? 'Halve marathon' : '100 km rit', why: 'Wedstrijddag. Succes!', min: 0, load: 0, race: true, steps: [] }); ({ ctl, atl } = stepFitness(ctl, atl, 120)); continue; }

    if (av.sport === 'rest' || av.min < 20) { out.push({ ...base, sport: 'rest', key: 'rest', title: 'Rust', why: av.min < 20 && av.sport !== 'rest' ? 'Minder dan 20 minuten beschikbaar. Rust levert dan meer op.' : 'Rustdag. Hier word je sterker.', min: 0, load: 0 }); ({ ctl, atl } = stepFitness(ctl, atl, 0)); continue; }

    // sport kiezen
    let sport = av.sport;
    if (sport === 'any') {
      const def = (sp, ph) => (WEEK_TARGET[ph === 'race' ? 'taper' : ph]?.[sp] ?? 2) - windowStats(day, sp).count;
      const dr = def('run', runPhase), db = def('bike', bikePhase);
      const prev = out[out.length - 1]?.sport;
      // nabije wedstrijd weegt zwaarder
      const near = (g) => (g ? clamp(120 - diffDays(day, g), 0, 120) / 120 : 0);
      const sr = dr + near(p.goals.run.date) * 0.5 + (prev === 'bike' ? 0.3 : 0);
      const sb = db + near(p.goals.bike.date) * 0.5 + (prev === 'run' ? 0.3 : 0);
      sport = sr >= sb ? 'run' : 'bike';
      if (av.min >= 120 && db >= 0) sport = 'bike'; // veel tijd: fietsen benut het beter en spaart je benen
    }
    // Een wedstrijd (van welke sport ook) binnen 6 dagen telt voor alles: geen zware of lange sessies.
    const anyRace = runPhase === 'race' || bikePhase === 'race';
    const anyTaper = runPhase === 'taper' || bikePhase === 'taper';
    const ownPhase = sport === 'run' ? runPhase : bikePhase;
    const phase = anyRace ? 'race' : anyTaper && ownPhase === 'base' ? 'taper' : ownPhase;
    const ph = phase === 'race' ? 'taper' : phase;
    const dayBeforeRace = [p.goals.run.date, p.goals.bike.date].includes(addDays(day, 1));
    const ctx = { phase: ph, hmPct, racePct };
    const lib = LIB[sport];
    const ws = windowStats(day, sport);
    const tsb = ctl - atl;
    const yHard = hardDates.has(addDays(day, -1));
    const hardOk = !yHard && tsb > -20 && ws.hard < MAX_HARD[phase] && phase !== 'race';
    const reasons = [];
    if (yHard) reasons.push('gisteren was zwaar');
    if (tsb <= -20) reasons.push(`je bent erg vermoeid (vorm ${Math.round(tsb)})`);
    if (ws.hard >= MAX_HARD[phase]) reasons.push('je hebt deze week genoeg zware trainingen');

    let key;
    // 1. test als nodig
    const last = p.tested?.[sport];
    const goalDate = p.goals[sport].date;
    const tp = p.testPlanned?.[sport];
    const testDue = (!last || diffDays(last, day) >= TEST_EVERY) && !testsThisPlan.has(sport) && !(tp && tp < day && diffDays(tp, day) < 14 && (!last || last < tp));
    const raceFar = !goalDate || diffDays(day, goalDate) > 10;
    if (testDue && hardOk && raceFar && av.min >= lib.test.min && tsb > -15) key = 'test';
    // 2. lange sessie op de dag met de meeste tijd deze week
    if (!key && !ws.long && av.min >= lib.long.min && phase !== 'race' && !dayBeforeRace) {
      const rest = []; for (let d = addDays(day, 1); d <= addDays(mondayOf(day), 6) && d < addDays(from, days); d = addDays(d, 1)) { const a = availFor(d, p, avail); if (a.sport === sport || a.sport === 'any') rest.push(a.min); }
      if (!rest.some((m) => m > av.min)) key = 'long';
    }
    // 3. zware sleutelsessie
    if (!key && hardOk) {
      const keys = KEYS[sport][ph];
      for (let k = 0; k < keys.length; k++) { const cand = keys[(keyIdx[sport] + k) % keys.length]; if (av.min >= lib[cand].min) { key = cand; keyIdx[sport]++; break; } }
    }
    // 4. rustig
    if (!key) key = (yHard || tsb < -20) ? 'recovery' : sport === 'run' ? 'easy' : 'endurance';
    if (phase === 'race' && key !== 'recovery') key = sport === 'run' ? 'easy' : 'endurance';
    if (av.min < lib[key].min && !lib[key].test) key = 'recovery';

    const S = lib[key];
    const cap = dayBeforeRace ? 25 : phase === 'race' ? 40 : av.min;
    let steps = S.build(Math.min(av.min, cap), ctx);
    if (phase === 'race') steps = steps.map((x) => (x.repeat ? x : { ...x, min: Math.min(x.min, cap) }));
    const min = sessionMinutes(steps), load = sessionLoad(steps);
    let why = S.why;
    if (!S.hard && reasons.length && key !== 'long') why = `Rustig gehouden omdat ${reasons.join(' en ')}. ${S.why}`;
    if (phase === 'taper') why += ' Je zit in de afbouw: minder volume, wel scherp blijven.';
    if (phase === 'race') why = 'Wedstrijdweek: kort en fris blijven.';
    const item = { ...base, sport, key, title: S.title, why, steps, min, load, hard: S.hard, long: !!S.long, test: !!S.test, phase, text: toIntervalsText(steps) };
    out.push(item);
    if (S.hard) hardDates.add(day);
    if (S.test) testsThisPlan.add(sport);
    ({ ctl, atl } = stepFitness(ctl, atl, load));
    item.formAfter = Math.round(ctl - atl);
  }
  return out;
}

// ---------- uitvoering beoordelen ----------
export function scoreExecution(planned, act) {
  if (!act) return { score: 0, label: 'Gemist', tone: 'miss' };
  if (act.compliance != null && act.compliance > 0) { const s = Math.round(clamp(act.compliance, 0, 120)); return { score: Math.min(100, s), label: s >= 85 ? 'Top' : s >= 70 ? 'Goed' : 'Matig', tone: s >= 85 ? 'top' : s >= 70 ? 'ok' : 'meh', source: 'intervals' }; }
  const dur = 1 - Math.min(1, Math.abs(act.min - planned.min) / Math.max(planned.min, 1));
  const ld = planned.load ? 1 - Math.min(1, Math.abs(act.load - planned.load) / planned.load) : dur;
  let s = 100 * (0.5 * dur + 0.5 * ld);
  if (planned.sport !== act.sport) s -= 30;
  if (planned.hard && !act.hard) s -= 10;
  if (!planned.hard && act.hard) s -= 15; // te hard op een rustige dag is ook niet goed
  s = Math.round(clamp(s, 0, 100));
  return { score: s, label: s >= 85 ? 'Top' : s >= 70 ? 'Goed' : s >= 40 ? 'Matig' : 'Anders gedaan', tone: s >= 85 ? 'top' : s >= 70 ? 'ok' : 'meh', dur: Math.round(dur * 100), load: Math.round(ld * 100) };
}

// Testresultaten omrekenen naar nieuwe waarden
export const ftpFromTest = (avg20) => Math.round(avg20 * 0.95);
export const runFromTest = (secPerKmLast20, hrLast20) => ({ thrPace: Math.round(secPerKmLast20), lthr: Math.round(hrLast20) });

// Eigen sessie bouwen (voor AI coach of handmatig wisselen)
export function buildSession(day, sport, key, minutes, profile) {
  const p = profile, lib = LIB[sport]; if (!lib || !lib[key]) return null;
  const ph = phaseFor(p.goals[sport].date, day); const ctx = { phase: ph === 'race' ? 'taper' : ph, hmPct: Math.round((p.thrPace / p.goals.run.paceSec) * 100), racePct: clamp(predictBike(p).racePct, 0.6, 0.95) };
  const S = lib[key]; const steps = S.build(Math.max(minutes, S.min), ctx);
  return { date: day, sport, key, title: S.title, why: S.why, steps, min: sessionMinutes(steps), load: sessionLoad(steps), hard: S.hard, long: !!S.long, test: !!S.test, phase: ph, text: toIntervalsText(steps), avail: { min: minutes, sport } };
}
