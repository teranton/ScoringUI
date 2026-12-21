import { test } from 'node:test';
import assert from 'node:assert/strict';
import { luoAvain, tarkistaAvain } from './kirjausAvain.js';
import { createHmac } from 'node:crypto';

const SALAISUUS = 'testisalaisuus-joka-on-pitka';
const ID = '1rs_ZwCclYUxrDueBIc65M-49ZAh4XpxSFGOPNqEU3iU';

test('kelvollinen avain avautuu', () => {
  const avain = luoAvain({ sheetId: ID, sarake: 3, voimassaAsti: 2000 }, SALAISUUS);
  assert.deepEqual(tarkistaAvain(avain, SALAISUUS, 1000), { sheetId: ID, sarake: 3, voimassaAsti: 2000 });
});

test('väärä allekirjoitus, muutettu sisältö ja vanhentunut avain torjutaan', () => {
  const avain = luoAvain({ sheetId: ID, sarake: 3, voimassaAsti: 2000 }, SALAISUUS);
  assert.ok(tarkistaAvain(avain, 'toinen-salaisuus-joka-on-pitka', 1000).virhe);
  const [v, , sig] = avain.split('.');
  const muutettu = Buffer.from(JSON.stringify({ s: ID, c: 4, e: 2000 })).toString('base64url');
  assert.ok(tarkistaAvain(`${v}.${muutettu}.${sig}`, SALAISUUS, 1000).virhe);
  assert.equal(tarkistaAvain(avain, SALAISUUS, 2001).virhe, 'Ratakoodi on vanhentunut');
  assert.ok(tarkistaAvain('', SALAISUUS, 1000).virhe);
  assert.ok(tarkistaAvain('v1.x.y', SALAISUUS, 1000).virhe);
});

test('lyhyt tai puuttuva salaisuus ei kelpaa', () => {
  const avain = luoAvain({ sheetId: ID, sarake: 1, voimassaAsti: 2000 }, 'lyhyt');
  assert.ok(tarkistaAvain(avain, 'lyhyt', 1000).virhe);
  assert.ok(tarkistaAvain(avain, undefined, 1000).virhe);
});

test('virheellinen sarake torjutaan', () => {
  for (const sarake of [0, 51, 1.5, '2']) {
    const avain = luoAvain({ sheetId: ID, sarake, voimassaAsti: 2000 }, SALAISUUS);
    assert.ok(tarkistaAvain(avain, SALAISUUS, 1000).virhe, String(sarake));
  }
});

// Sama kiinteä koodi on ScoringLibin testissä (tests/mobiilikirjaus.test.js): muoto pysyy samana molemmissa.
test('kiinteä koodi vastaa ScoringLibin tekemää', () => {
  const koodi = 'v1.eyJzIjoiMXJzX1p3Q2NsWVV4ckR1ZUJJYzY1TS00OVpBaDRYcHhTRkdPUE5xRVUzaVUiLCJjIjozLCJlIjoxODAwMDAwMDAwfQ.gzZrQLuOGGSenXbIBG1pDTvE0biEa-_nwsYFRWRKbwE';
  assert.equal(luoAvain({ sheetId: ID, sarake: 3, voimassaAsti: 1800000000 }, SALAISUUS), koodi);
  assert.deepEqual(tarkistaAvain(koodi, SALAISUUS, 1000), { sheetId: ID, sarake: 3, voimassaAsti: 1800000000 });
});

test('ryhmäkoodi avautuu ryhmänä, ja virheellinen ryhmä torjutaan', () => {
  const avain = luoAvain({ sheetId: ID, ryhma: 7, voimassaAsti: 2000 }, SALAISUUS);
  assert.deepEqual(tarkistaAvain(avain, SALAISUUS, 1000), { sheetId: ID, ryhma: 7, voimassaAsti: 2000 });
  for (const ryhma of [0, 201, 1.5, '2']) {
    assert.ok(tarkistaAvain(luoAvain({ sheetId: ID, ryhma, voimassaAsti: 2000 }, SALAISUUS), SALAISUUS, 1000).virhe, String(ryhma));
  }
});

// Sama kiinteä ryhmäkoodi on ScoringLibin testissä (tests/mobiilikirjaus.test.js).
test('kiinteä ryhmäkoodi vastaa ScoringLibin tekemää', () => {
  const koodi = 'v1.eyJzIjoiMXJzX1p3Q2NsWVV4ckR1ZUJJYzY1TS00OVpBaDRYcHhTRkdPUE5xRVUzaVUiLCJyIjo0LCJlIjoxODAwMDAwMDAwfQ.OAl1DuXHv323qk5N5WBBhkZr6RlChv2G8K42zruRwXw';
  assert.equal(luoAvain({ sheetId: ID, ryhma: 4, voimassaAsti: 1800000000 }, SALAISUUS), koodi);
  assert.deepEqual(tarkistaAvain(koodi, SALAISUUS, 1000), { sheetId: ID, ryhma: 4, voimassaAsti: 1800000000 });
});

// Sama kiinteä Compak ryhmittäin -layoutkoodi on ScoringLibin testissä (tests/mobiilikirjaus.test.js).
test('kiinteä layoutkoodi (g: 1) vastaa ScoringLibin tekemää; g muu kuin 1 tai ryhmäkoodissa ei kelpaa', () => {
  const koodi = 'v1.eyJzIjoiMXJzX1p3Q2NsWVV4ckR1ZUJJYzY1TS00OVpBaDRYcHhTRkdPUE5xRVUzaVUiLCJjIjozLCJnIjoxLCJlIjoxODAwMDAwMDAwfQ.K_NCJ8QL_jD3ijmfh4t21o8gD17SuDVmGJstGe85Tq0';
  assert.equal(luoAvain({ sheetId: ID, sarake: 3, ryhmittain: true, voimassaAsti: 1800000000 }, SALAISUUS), koodi);
  assert.deepEqual(tarkistaAvain(koodi, SALAISUUS, 1000), { sheetId: ID, sarake: 3, ryhmittain: true, voimassaAsti: 1800000000 });
  const allekirjoita = (sisalto) => {
    const viesti = `v1.${Buffer.from(JSON.stringify(sisalto)).toString('base64url')}`;
    return `${viesti}.${createHmac('sha256', SALAISUUS).update(viesti).digest('base64url')}`;
  };
  assert.ok(tarkistaAvain(allekirjoita({ s: ID, c: 3, g: 2, e: 1800000000 }), SALAISUUS, 1000).virhe);
  assert.ok(tarkistaAvain(allekirjoita({ s: ID, r: 3, g: 1, e: 1800000000 }), SALAISUUS, 1000).virhe);
});

// Sama kiinteä ratkokoodi on ScoringLibin testissä (tests/mobiilikirjaus.test.js).
test('ratkokoodi: linja kirjataan ratana 50 + linja, kiinteä koodi vastaa ScoringLibin tekemää', () => {
  const koodi = 'v1.eyJzIjoiMXJzX1p3Q2NsWVV4ckR1ZUJJYzY1TS00OVpBaDRYcHhTRkdPUE5xRVUzaVUiLCJvIjoxLCJlIjoxODAwMDAwMDAwfQ.e2LNzC_y8tDZ2x64xFrQ5Q8ZTogyKorTDFyYevLrbgM';
  assert.equal(luoAvain({ sheetId: ID, ratko: 1, voimassaAsti: 1800000000 }, SALAISUUS), koodi);
  assert.deepEqual(tarkistaAvain(koodi, SALAISUUS, 1000), { sheetId: ID, ratko: 1, sarake: 51, voimassaAsti: 1800000000 });
  for (const ratko of [0, 3, 1.5]) {
    assert.ok(tarkistaAvain(luoAvain({ sheetId: ID, ratko, voimassaAsti: 2000 }, SALAISUUS), SALAISUUS, 1000).virhe, String(ratko));
  }
});
