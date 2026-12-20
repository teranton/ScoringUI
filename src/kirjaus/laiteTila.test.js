import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avausTilaan, alkutila, ottoTilaan, tallennusTilaan } from './laiteTila.js';

const avaus = (lisa = {}) => ({ sarake: 1, jono: [], kortit: [], haltija: { oma: true, tamaLaite: true }, kohteita: 25, ...lisa });

test('avausTilaan: taulukon uudempi kortti korvaa lähetetyn', () => {
  const t = alkutila({ haltija: 'h1.1.x', kortit: { 3: { merkit: 'X'.padEnd(25, '-'), versio: 10, lahetetty: true } } });
  const uusi = avausTilaan(t, avaus({ kortit: [{ nro: 3, merkit: 'XO'.padEnd(25, '-'), versio: 20 }] }));
  assert.equal(uusi.kortit[3].merkit, 'XO'.padEnd(25, '-'));
  assert.equal(uusi.korvattu, null);
});

test('avausTilaan: korvatun laitteen lähettämättömät kortit jäävät lähetettäviksi, vaikka taulukossa on uudempi', () => {
  const omat = { 3: { merkit: 'XXX'.padEnd(25, '-'), versio: 10, lahetetty: false } };
  const t = alkutila({ haltija: 'h1.1.x', kortit: omat });
  const korvattu = avausTilaan(t, avaus({ haltija: { oma: false, tamaLaite: false, nimi: 'Toinen' }, kortit: [{ nro: 3, merkit: 'XXO'.padEnd(25, '-'), versio: 20 }] }));
  assert.deepEqual(korvattu.kortit, omat, 'merkinnät lähtevät palvelimelle (täydennys tai ristiriita lokiin)');
  assert.equal(korvattu.haltija, 'h1.1.x', 'lähetys tehdään vielä vanhalla avaimella');
  assert.equal(korvattu.korvattu, null);

  // Ilman lähettämättömiä: korvattu heti, taulukon kortit näkyviin.
  const lahetetty = avausTilaan(alkutila({ haltija: 'h1.1.x', kortit: { 3: { ...omat[3], lahetetty: true } } }),
    avaus({ haltija: { oma: false, nimi: 'Toinen' }, kortit: [{ nro: 3, merkit: 'XXO'.padEnd(25, '-'), versio: 20 }] }));
  assert.equal(lahetetty.haltija, null);
  assert.equal(lahetetty.korvattu.nimi, 'Toinen');
  assert.equal(lahetetty.kortit[3].versio, 20);
});

test('ottoTilaan ja tallennusTilaan: linja taulukosta, kuittaus', () => {
  const t = alkutila({ avaus: avaus(), kortit: { 3: { merkit: 'X'.padEnd(25, '-'), versio: 5, lahetetty: false } } });
  const otettu = ottoTilaan(t, { haltija: 'h1.2.y', linja: { ohitetut: [4] }, tila: { oma: true } }, { pin: '1234' });
  assert.equal(otettu.haltija, 'h1.2.y');
  assert.deepEqual(otettu.ohitetut, [4]);
  assert.equal(otettu.tarkistaLinja, true);
  const kuitattu = tallennusTilaan(otettu, { lahetetyt: [{ nro: 3, versio: 5 }], data: { tallennetut: [3], uudemmat: [], paperilla: '' } });
  assert.equal(kuitattu.kortit[3].lahetetty, true);
});
