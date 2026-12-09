// Koppeling met Intervals.icu. Persoonlijke API sleutel, athlete id 0 = jijzelf.
export class Intervals {
  constructor({ key, proxy }) {
    this.key = key;
    this.base = (proxy ? proxy.replace(/\/$/, '') : 'https://intervals.icu') + '/api/v1';
  }
  async req(method, path, body) {
    let res;
    try {
      res = await fetch(this.base + path, {
        method,
        headers: { Authorization: 'Basic ' + btoa('API_KEY:' + this.key), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      const err = new Error('Geen verbinding met Intervals.icu. Mogelijk blokkeert je browser de aanvraag (CORS). Zet dan een proxy adres in Instellingen.');
      err.kind = 'network'; throw err;
    }
    if (res.status === 401 || res.status === 403) { const e = new Error('Intervals.icu weigert je API sleutel. Controleer hem in Instellingen.'); e.kind = 'auth'; throw e; }
    if (!res.ok) { const t = await res.text().catch(() => ''); const e = new Error(`Intervals.icu gaf fout ${res.status}. ${t.slice(0, 160)}`); e.kind = 'http'; throw e; }
    const txt = await res.text();
    return txt ? JSON.parse(txt) : null;
  }
  athlete() { return this.req('GET', '/athlete/0'); }
  activities(oldest, newest) { return this.req('GET', `/athlete/0/activities?oldest=${oldest}&newest=${newest}`); }
  wellness(oldest, newest) { return this.req('GET', `/athlete/0/wellness?oldest=${oldest}&newest=${newest}`); }
  events(oldest, newest) { return this.req('GET', `/athlete/0/events?oldest=${oldest}&newest=${newest}&category=WORKOUT`); }
  upsert(events) { return this.req('POST', '/athlete/0/events/bulk?upsert=true', events); }
  remove(externalIds) { return this.req('PUT', '/athlete/0/events/bulk-delete', externalIds.map((external_id) => ({ external_id }))); }
  streams(id) { return this.req('GET', `/activity/${encodeURIComponent(id)}/streams.json?types=time,heartrate,velocity_smooth,watts`); }
  sportSettings() { return this.req('GET', '/athlete/0/sport-settings'); }
  putSportSettings(id, body) { return this.req('PUT', `/athlete/0/sport-settings/${id}`, body); }
}

export const extId = (date) => `tc-${date}`;

// Een geplande sessie omzetten naar een Intervals.icu event
const DAG = ['Zo', 'Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za'];
const MAAND = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
// Kort en met datum voorop, zodat je op de Watch direct ziet welke training bij welke dag hoort.
export function eventName(s) {
  const d = new Date(`${s.date}T12:00:00Z`);
  return `${DAG[d.getUTCDay()]} ${d.getUTCDate()} ${MAAND[d.getUTCMonth()]} ${s.title} ${s.min} min`;
}

export function toEvent(s) {
  const time = /^\d{2}:\d{2}$/.test(s.avail?.time || '') ? s.avail.time : '00:00';
  return {
    category: 'WORKOUT',
    start_date_local: `${s.date}T${time}:00`,
    type: s.sport === 'run' ? 'Run' : 'Ride',
    name: eventName(s),
    description: s.text,
    moving_time: Math.round(s.min * 60),
    external_id: extId(s.date),
  };
}

// Zet drempelwaarden in Intervals.icu, zodat % doelen op Edge en Watch goed uitkomen.
export async function syncThresholds(api, p) {
  const list = await api.sportSettings();
  const find = (t) => list.find((x) => (x.types || []).includes(t));
  const run = find('Run'), ride = find('Ride');
  const done = [];
  if (run) { await api.putSportSettings(run.id, { lthr: p.lthr, max_hr: p.hrMax, threshold_pace: +(1000 / p.thrPace).toFixed(4) }); done.push('hardlopen'); }
  if (ride) { await api.putSportSettings(ride.id, { ftp: p.ftp, lthr: p.lthr, max_hr: p.hrMax }); done.push('fietsen'); }
  return done;
}
