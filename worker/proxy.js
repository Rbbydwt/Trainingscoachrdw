// Optioneel: gratis Cloudflare Worker die Intervals.icu doorgeeft, alleen nodig als je browser
// de aanvraag blokkeert (CORS). Zet daarna het worker adres bij Instellingen > Geavanceerd.
const ALLOW = 'https://rbbydwt.github.io'; // pas aan naar het adres van je app
export default {
  async fetch(req) {
    const cors = { 'Access-Control-Allow-Origin': ALLOW, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/v1/')) return new Response('Niet toegestaan', { status: 404, headers: cors });
    const res = await fetch('https://intervals.icu' + url.pathname + url.search, { method: req.method, headers: { Authorization: req.headers.get('Authorization') || '', 'Content-Type': 'application/json' }, body: ['GET', 'HEAD'].includes(req.method) ? undefined : await req.text() });
    return new Response(res.body, { status: res.status, headers: { ...cors, 'Content-Type': res.headers.get('Content-Type') || 'application/json' } });
  },
};
