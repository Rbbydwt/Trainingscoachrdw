// Draait elk uur op GitHub. Kijkt in Intervals.icu wat er gepland staat en stuurt pushmeldingen naar je telefoon.
// Instellingen (welke meldingen, hoe laat, het plan) zet de app in een notitie op 31 dec 2030 in Intervals.icu.
import webpush from 'web-push';
import { analyze, flatWorkoutDoc, readStreams } from '../src/feedback.js';

const RAW = process.env.TC_PUSH;
if (!RAW) { console.log('Geen TC_PUSH secret: meldingen staan uit.'); process.exit(0); }
const cfg = JSON.parse(Buffer.from(RAW.trim(), 'base64').toString('utf8'));
const API = process.env.TC_API || 'https://intervals.icu/api/v1';
const AUTH = 'Basic ' + Buffer.from('API_KEY:' + cfg.k).toString('base64');
const APP = 'https://rbbydwt.github.io/Trainingscoachrdw/';
const NOTE_DATE = '2030-12-31', STATE_DATE = '2030-12-30';
const DRY = process.argv.includes('--dry');

async function req(method, path, body) {
  const r = await fetch(API + path, { method, headers: { Authorization: AUTH, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`Intervals.icu ${r.status} op ${path}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// lokale tijd in Nederland
const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(process.env.TC_NOW ? new Date(process.env.TC_NOW) : new Date()).map((p) => [p.type, p.value]));
const today = `${parts.year}-${parts.month}-${parts.day}`, hour = +parts.hour, sunday = parts.weekday === 'Sun';
const inWindow = (h) => hour >= h && hour < h + 2; // GitHub start soms later; dubbel versturen voorkomt het geheugen hieronder

const notes = await req('GET', `/athlete/0/events?oldest=${STATE_DATE}&newest=${NOTE_DATE}&category=NOTE`);
const noteOf = (id) => (notes || []).find((e) => e.external_id === id);
let set = {}; try { set = JSON.parse(noteOf('tc-settings')?.description || '{}'); } catch {}
let state = { sent: {} }; try { state = { sent: {}, ...JSON.parse(noteOf('tc-state')?.description || '{}') }; } catch {}
const on = { week: true, avond: true, ochtend: true, waarsch: true, overzicht: true, cijfer: false, ...(set.on || {}) };
const AV = set.avond ?? 20, OCH = set.ochtend ?? 7;
const plan = set.plan || [];
let changed = false;

async function send(key, title, body, hash = '') {
  if (state.sent[key]) return;
  console.log(`melding ${key}: ${title} | ${body}`);
  if (!DRY) {
    webpush.setVapidDetails(APP, cfg.pub, cfg.priv);
    try { await webpush.sendNotification(cfg.s, JSON.stringify({ title, body, url: APP + hash }), { TTL: 6 * 3600 }); }
    catch (e) { console.log('Versturen mislukt:', e.statusCode, e.body || e.message); if (e.statusCode === 404 || e.statusCode === 410) console.log('Het abonnement is verlopen. Zet meldingen opnieuw aan in de app en vervang de code in GitHub.'); return; }
  }
  state.sent[key] = today; changed = true;
}

const SPORT = { run: 'lopen', bike: 'fietsen' };
const dayPlan = (d) => plan.find((x) => x.date === d);
const [events, acts, well] = await Promise.all([
  req('GET', `/athlete/0/events?oldest=${addDays(today, -1)}&newest=${addDays(today, 1)}&category=WORKOUT`),
  req('GET', `/athlete/0/activities?oldest=${addDays(today, -7)}&newest=${today}`),
  req('GET', `/athlete/0/wellness?oldest=${addDays(today, -1)}&newest=${today}`),
]);
const evOn = (d) => (events || []).find((e) => String(e.start_date_local).slice(0, 10) === d && String(e.external_id || '').startsWith('tc-'));
const actOn = (d) => (acts || []).filter((a) => String(a.start_date_local).slice(0, 10) === d);
const mins = (s) => Math.round(s / 60);
const evName = (e) => String(e?.name || 'Je training').replace(/^(Ma|Di|Wo|Do|Vr|Za|Zo) \d{1,2} \w{3} /, '').replace(/ \d+ min$/, '');

// testmelding vanuit de app
if (set.test && !state.sent['test:' + set.test]) { await send('test:' + set.test, 'Meldingen werken', 'Vanaf nu krijg je hier je herinneringen en trainingen.', '#instellingen'); }

// ochtend: training van vandaag, gemist, vorm
if (inWindow(OCH)) {
  const t = dayPlan(today); const ev = evOn(today);
  if (on.ochtend && (t ? t.sport !== 'rest' : ev)) {
    const title = t?.title || evName(ev); const min = t?.min ?? mins(ev?.moving_time || 0); const sp = t?.sport || (String(ev?.type).includes('Run') ? 'run' : 'bike');
    await send('ochtend:' + today, `Vandaag: ${title}`, `${min} min ${SPORT[sp] || ''}. ${t?.how || ''}${sp === 'run' ? ' Zet hem op je Watch via Conditie.' : ''}`.replace(/\s+/g, ' ').trim(), '#vandaag');
  }
  if (on.waarsch) {
    const y = addDays(today, -1); const yev = evOn(y);
    if (yev && !actOn(y).length) await send('gemist:' + y, 'Training van gisteren gemist', `${evName(yev)} is niet gedaan. Open de app, dan schuift je schema mee richting je doel.`, '#vandaag');
    const w = (well || []).find((x) => x.id === today) || (well || []).slice(-1)[0];
    const form = w && w.ctl != null ? Math.round(w.ctl - w.atl) : null;
    if (form != null && form <= -30) await send('vorm:' + today, 'Je bent erg vermoeid', `Je vorm is ${form}. Houd het vandaag rustig of neem rust. De app past je schema aan.`, '#vandaag');
  }
}

// avond: tijd voor morgen, training van morgen, testdag, week
if (inWindow(AV)) {
  const m = addDays(today, 1); const t = dayPlan(m); const ev = evOn(m);
  if (on.avond) {
    let body;
    if (t && t.sport !== 'rest') body = `${t.title}, ${t.min} min ${SPORT[t.sport]}.${t.test ? ' Testdag: slaap goed en eet vooraf iets lichts.' : ''} Klopt je tijd? Tik om aan te passen.`;
    else if (!t && ev) body = `${evName(ev)}. Klopt je tijd? Tik om aan te passen.`;
    else body = 'Morgen staat rust gepland. Wil je toch trainen? Tik om je tijd door te geven.';
    await send('avond:' + today, 'Morgen', body, '#week');
  }
  if (sunday && (on.week || on.overzicht)) {
    const week = (acts || []).filter((a) => String(a.start_date_local).slice(0, 10) > addDays(today, -7));
    const hrs = week.reduce((s, a) => s + (a.moving_time || 0), 0) / 3600;
    const cs = Object.entries(set.cijfers || {}).filter(([d]) => d > addDays(today, -7)).map(([, c]) => c);
    const avg = cs.length ? (cs.reduce((a, b) => a + b, 0) / cs.length).toFixed(1).replace('.', ',') : null;
    const parts2 = [];
    if (on.overzicht) parts2.push(`Deze week: ${week.length} trainingen, ${hrs.toFixed(1).replace('.', ',')} uur${avg ? `, gemiddeld cijfer ${avg}` : ''}.`);
    if (on.week) parts2.push('Geef je tijd door voor de komende week.');
    await send('week:' + today, on.overzicht ? 'Je week' : 'Nieuwe week', parts2.join(' '), '#week');
  }
}

// cijfer kort na een training
if (on.cijfer && set.p) {
  for (const a of (acts || []).filter((a) => String(a.start_date_local).slice(0, 10) >= addDays(today, -1))) {
    const key = 'cijfer:' + a.id; if (state.sent[key] || a.source === 'STRAVA' || a._note) continue;
    const ev = (events || []).find((e) => e.id === a.paired_event_id) || evOn(String(a.start_date_local).slice(0, 10));
    if (!ev?.workout_doc?.steps?.length) continue;
    try {
      const st = readStreams(await req('GET', `/activity/${encodeURIComponent(a.id)}/streams.json?types=time,heartrate,velocity_smooth,watts`));
      const r = st && analyze({ plan: flatWorkoutDoc(ev.workout_doc, set.p), streams: st, sport: String(a.type).includes('Run') ? 'run' : 'bike' });
      if (r) await send(key, `${a.name || evName(ev)}: ${String(r.cijfer).replace('.', ',')}`, `${r.tips[0]} Tik om te zeggen hoe het voelde.`, '#vandaag');
    } catch (e) { console.log('Geen cijfer voor', a.id, e.message); }
  }
}

// geheugen bijwerken (oude meldingen na 14 dagen vergeten)
if (changed) {
  for (const [k, d] of Object.entries(state.sent)) if (d < addDays(today, -14)) delete state.sent[k];
  if (!DRY) await req('POST', '/athlete/0/events/bulk?upsert=true', [{ category: 'NOTE', start_date_local: STATE_DATE + 'T00:00:00', name: 'Trainingscoach geheugen', description: JSON.stringify(state), external_id: 'tc-state' }]);
}
console.log(`Klaar om ${hour}:00, ${today}.`);
