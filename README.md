# Trainingscoach

Persoonlijke trainingsapp voor hardlopen (Apple Watch) en fietsen (Garmin Edge), gebouwd op het gratis Intervals.icu.

- Beschikbaarheid per dag of week, ook vlak van tevoren aan te passen
- Plan op basis van regels: 80% rustig, nooit twee zware dagen achter elkaar, rust bij hoge vermoeidheid, afbouw voor je wedstrijd, tests om je zones te bepalen
- Trainingen gaan via Intervals.icu naar Garmin Connect (Edge) en via Intervals.icu Companion naar de Apple Watch
- Dashboard met fitness, vorm, uren per week, uitvoering per training en voorspelling voor je doelen
- AI coach (Claude API) die het plan kan bijsturen; voorstellen worden eerst tegen de regels gecontroleerd

Sleutels worden alleen in de browser van je telefoon bewaard.

## Testen
    npm test

## Proxy (alleen als nodig)
Zie `worker/proxy.js`. Plak in een nieuwe Cloudflare Worker en zet het adres in de app bij Instellingen.
