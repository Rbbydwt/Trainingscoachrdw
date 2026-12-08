import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCoach } from '../src/coach.js';

test('coach: goed JSON', () => {
  const r = parseCoach('{"advies":"Prima","wijzigingen":[{"date":"2026-12-09","sport":"rest","key":"rest","min":0}]}');
  assert.equal(r.advies, 'Prima'); assert.equal(r.wijzigingen.length, 1);
});
test('coach: JSON met tekst eromheen', () => {
  assert.equal(parseCoach('Hier: ```json\n{"advies":"Ja","wijzigingen":[]}\n```').advies, 'Ja');
});
test('coach: gewone tekst of afgekapt antwoord geeft geen fout', () => {
  assert.equal(parseCoach('Ja, 45 minuten is genoeg.').wijzigingen.length, 0);
  assert.match(parseCoach('{"advies": "Te lang en afgeka').advies, /afgeka/);
  assert.match(parseCoach('').advies, /geen antwoord/);
});
