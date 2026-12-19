import { test } from 'node:test';
import assert from 'node:assert/strict';
import { raportti, ylittaa } from './vertaa.mjs';

const mittaus = ({ js = 100000, apiHaut = 4, apiData = 7000, liveHaut = 3, liveData = 16000, valmis = 500 } = {}) => ({
  avaus: { jsGzip: js, cssGzip: 10000, apiPyynnot: apiHaut, apiGzip: apiData },
  live: { apiPyynnotMin: liveHaut, apiGzipMin: liveData },
  valmisMs: valmis, tehtavatMs: valmis, keko: 4000, toimiMs: null
});
const tulokset = (pohja, uusi) => ({
  kello: '2026-06-13T07:00:00.000Z', toistot: 3, cpuHidastus: 4, liveMin: 10,
  skenaariot: [{ nimi: 'tulokset', kuvaus: 'Tulokset' }],
  versiot: { base: { tulokset: pohja }, head: { tulokset: uusi } }
});

test('ylittaa: kasvun pitää ylittää sekä suhteellinen että absoluuttinen raja', () => {
  assert.equal(ylittaa(100000, 104000, { suhde: 0.05, tavut: 2048 }), false);
  assert.equal(ylittaa(10000, 11000, { suhde: 0.05, tavut: 2048 }), false);
  assert.equal(ylittaa(100000, 106000, { suhde: 0.05, tavut: 2048 }), true);
  assert.equal(ylittaa(null, 106000, { suhde: 0.05, tavut: 2048 }), false);
});

test('raportti: sama mittaus ei ylitä rajoja', () => {
  const { virheet, varoitukset, teksti } = raportti(tulokset(mittaus(), mittaus()), 'base', 'head');
  assert.deepEqual(virheet, []);
  assert.deepEqual(varoitukset, []);
  assert.match(teksti, /✅/);
});

test('raportti: tiheämpi päivitys kaatuu, nimike perf-ok hyväksyy', () => {
  const t = tulokset(mittaus(), mittaus({ liveHaut: 5, liveData: 26000 }));
  const { virheet, teksti } = raportti(t, 'base', 'head');
  assert.equal(virheet.length, 2);
  assert.match(teksti, /❌ 2 raja/);
  assert.match(raportti(t, 'base', 'head', { hyvaksytty: true }).teksti, /☑️/);
});

test('raportti: uusi API-haku avauksessa kaatuu, hitaampi aika vain varoittaa', () => {
  const { virheet, varoitukset } = raportti(tulokset(mittaus(), mittaus({ apiHaut: 5, valmis: 900 })), 'base', 'head');
  assert.equal(virheet.length, 1);
  assert.match(virheet[0], /API-haut avauksessa/);
  assert.equal(varoitukset.length, 2);
});

test('raportti ilman vertailua näyttää vain arvot', () => {
  const t = tulokset(mittaus(), mittaus());
  delete t.versiot.base;
  const { virheet, teksti } = raportti(t, null, 'head');
  assert.deepEqual(virheet, []);
  assert.match(teksti, /107\.4 kt/);
});
