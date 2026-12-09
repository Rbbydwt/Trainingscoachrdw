// AI coach via de Claude API, direct vanuit je telefoon. Je sleutel blijft op je eigen toestel.
import { LIB, buildSession, availFor } from './engine.js?v=20261209b';

export const MODELS = { 'claude-haiku-5-5': 'Haiku 5.5 (zuinig)', 'claude-sonnet-5-5': 'Sonnet 5.5 (slimmer)' };

const SYSTEM = `Je bent een ervaren duursportcoach (hardlopen en wielrennen). Je coacht één sporter.
Je krijgt zijn profiel, doelen, fitness, recente trainingen, beschikbaarheid en het plan dat een regelsysteem maakte.
Beoordeel het plan kritisch. Pas alleen iets aan als het echt beter is, bijvoorbeeld bij vermoeidheid, pijn, gemiste trainingen of een vraag van de sporter.
Regels: nooit twee zware dagen achter elkaar, ongeveer 80% rustig, nooit langer dan de beschikbare minuten, geen zware of lange sessies in de week voor een wedstrijd.
Bij pijn of blessure: rust of herstel, en raad aan een arts of fysiotherapeut te raadplegen als het aanhoudt.
Antwoord ALLEEN met JSON in dit formaat, zonder andere tekst:
{"advies": "korte uitleg in eenvoudig Nederlands, maximaal 5 zinnen, zonder streepjes", "wijzigingen": [{"date": "YYYY-MM-DD", "sport": "run|bike|rest", "key": "sessiesleutel", "min": 60, "reden": "korte reden"}]}
Toegestane sessiesleutels: hardlopen ${Object.keys(LIB.run).join(', ')}; fietsen ${Object.keys(LIB.bike).join(', ')}. Gebruik sport "rest" met key "rest" voor rust.`;

// Haalt het JSON antwoord eruit. Antwoordt de coach gewoon in tekst, dan tonen we die tekst als advies.
export function parseCoach(text) {
  const t = String(text || '').trim();
  const i = t.indexOf('{'), j = t.lastIndexOf('}');
  if (i >= 0 && j > i) {
    try {
      const o = JSON.parse(t.slice(i, j + 1));
      return { advies: String(o.advies || ''), wijzigingen: Array.isArray(o.wijzigingen) ? o.wijzigingen : [] };
    } catch (e) { /* valt terug op tekst hieronder */ }
  }
  return { advies: t || 'De coach gaf geen antwoord. Probeer het nog een keer.', wijzigingen: [] };
}

export async function askCoach({ apiKey, model, question, context }) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 2500, system: SYSTEM,
      messages: [{ role: 'user', content: `Context:\n${JSON.stringify(context)}\n\nVraag van de sporter: ${question || 'Bekijk mijn komende week en verbeter waar nodig.'}` }] }),
  });
  if (!res.ok) { const t = await res.text().catch(() => ''); throw new Error(res.status === 401 ? 'Claude API sleutel klopt niet.' : `Claude API fout ${res.status}. ${t.slice(0, 160)}`); }
  const data = await res.json();
  const text = (data.content || []).map((c) => c.text || '').join('');
  return { ...parseCoach(text), usage: data.usage };
}

// Controleer de voorstellen van de AI tegen de harde regels voordat je ze kunt toepassen.
export function validateChanges(changes, { plan, profile, avail }) {
  const ok = [], rejected = [];
  const dates = new Set(plan.map((d) => d.date));
  for (const c of changes || []) {
    const why = [];
    if (!dates.has(c.date)) why.push('datum valt buiten het plan');
    const av = availFor(c.date, profile, avail);
    if (c.sport !== 'rest') {
      if (!LIB[c.sport]?.[c.key]) why.push('onbekende sessie');
      else if ((+c.min || 0) > av.min) why.push(`langer dan je ${av.min} beschikbare minuten`);
    }
    if (why.length) { rejected.push({ ...c, why: why.join(', ') }); continue; }
    const s = c.sport === 'rest' ? { date: c.date, sport: 'rest', key: 'rest', title: 'Rust', why: c.reden, min: 0, load: 0 } : buildSession(c.date, c.sport, c.key, +c.min || LIB[c.sport][c.key].min, profile);
    if (s && s.min > av.min + 0.5 && c.sport !== 'rest') { rejected.push({ ...c, why: 'past niet in je tijd' }); continue; }
    ok.push({ ...s, why: c.reden || s.why, fromCoach: true });
  }
  // nooit twee zware dagen achter elkaar na toepassen
  const merged = plan.map((d) => ok.find((o) => o.date === d.date) || d);
  for (let i = 1; i < merged.length; i++) if (merged[i].hard && merged[i - 1].hard) {
    const bad = ok.findIndex((o) => o.date === merged[i].date || o.date === merged[i - 1].date);
    if (bad >= 0) rejected.push({ ...ok.splice(bad, 1)[0], why: 'zou twee zware dagen achter elkaar geven' });
  }
  return { ok, rejected };
}
