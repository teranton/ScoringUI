import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kirjausKohteet, koodiKohteet, laitteenTila, layoutienRadat, poistetutArvoksi, poistetutListana, poistonVirhe } from './mobiili.js';

const kisa = (tyyppi, asetukset = {}, layouteja = 4) => ({
  kilpailu: { tyyppi, asetukset },
  layoutit: Array.from({ length: layouteja }, (_, i) => ({ nro: i + 1, nimi: `Layout ${i + 1}` })),
  asemat: Array.from({ length: layouteja }, (_, i) => ({ nro: i + 1, maks: 25 })),
  osallistujat: [{ ryhma: 2 }, { ryhma: 1 }, { ryhma: 1 }, { ryhma: 1, peruttu: true }, { ryhma: null }]
});

test('mobiili: Compak-linja saa koodin per rata, ryhmittäin yhden per rata (layoutienRadat), muut per ryhmä', () => {
  assert.deepEqual(koodiKohteet(kisa('COMPAK')).map((k) => k.kohde), ['rata:1', 'rata:2', 'rata:3', 'rata:4']);
  assert.deepEqual(layoutienRadat(4, '', 2), { 1: 0, 2: 1, 3: 0, 4: 1 });
  const ryhmittain = kisa('COMPAK', { AIKATAULU_MALLI: 'GROUPS', RATOJA_RINNAKKAIN: '2' });
  assert.deepEqual(kirjausKohteet(ryhmittain).map((k) => k.kohde), ['layout:1', 'layout:2', 'layout:3', 'layout:4']);
  assert.deepEqual(koodiKohteet(ryhmittain).map((k) => [k.kohde, k.nimet.length]), [['layout:1', 2], ['layout:2', 2]]);
  assert.deepEqual(kirjausKohteet(kisa('SPORTING')).map((k) => [k.kohde, k.ampujia]), [['ryhma:1', 2], ['ryhma:2', 1]]);
  assert.deepEqual(kirjausKohteet(kisa('RANKING')), []);
});

test('mobiili: laitteen tila ja poistetut kiekot', () => {
  assert.equal(laitteenTila(undefined).luokka, 'vapaa');
  assert.equal(laitteenTila({ laite: 'x', nimi: 'P', kortteja: 3, valmiita: 1 }).luokka, 'kaytossa');
  assert.equal(laitteenTila({ laite: '', sukupolvi: 2 }).luokka, 'luovutettu');
  assert.equal(laitteenTila({ laite: 'x', kortteja: 2, valmiita: 2 }, { ampujia: 3 }).luokka, 'kaytossa');
  assert.equal(laitteenTila({ laite: 'x', kortteja: 3, valmiita: 3 }, { ampujia: 3 }).luokka, 'valmis');
  assert.equal(laitteenTila({ laite: 'x', pinVirheet: 10 }).luokka, 'lukittu');
  assert.equal(laitteenTila({ laite: 'x', paperilla: '11:20' }).luokka, 'paperilla');
  const lista = poistetutListana('7/4, 3/12;3/2');
  assert.deepEqual(lista, [{ sarake: 3, kiekko: 2 }, { sarake: 3, kiekko: 12 }, { sarake: 7, kiekko: 4 }]);
  assert.equal(poistetutArvoksi(lista), '3/2, 3/12, 7/4');
  const k = kisa('COMPAK', { POISTETUT_KIEKOT: '3/12' });
  assert.equal(poistonVirhe(k, { sarake: 3, kiekko: 12 }), 'Kiekko on jo poistettu.');
  assert.match(poistonVirhe(k, { sarake: 3, kiekko: 26 }), /25 kiekkoa/);
  assert.match(poistonVirhe(k, { sarake: 9, kiekko: 1 }), /Rataa 9/);
  assert.equal(poistonVirhe(k, { sarake: 2, kiekko: 1 }), '');
});
