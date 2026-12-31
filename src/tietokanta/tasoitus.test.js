import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lisaaTasoitus, parsiTasoitukset, tasoitusSarjalle, tasoitustenVirheet, SML_TASOITUKSET } from './tasoitus.js';
import { laskeTulokset } from './tuloslaskenta.js';

test('tasoitusten jäsennys', () => {
  const sml = parsiTasoitukset(SML_TASOITUKSET);
  assert.deepEqual([...sml], [['M50', 1], ['M60', 2], ['M70', 4], ['N', 2], ['S20', 1], ['S17', 2], ['S15', 4], ['N50', 4]]);
  assert.deepEqual([...parsiTasoitukset('m50 1; N:2\nS15 = 4, M=0, M70')], [['M50', 1], ['N', 2], ['S15', 4]]);
  assert.deepEqual([...parsiTasoitukset({ n50: 4 })], [['N50', 4]]);
  assert.equal(parsiTasoitukset('').size, 0);
  // Teron listan muoto sellaisenaan.
  const lista = 'M         ei tasoitusta\nM50     1 osuma\nM60     2 osumaa\nN50     4 osumaa';
  assert.deepEqual([...parsiTasoitukset(lista)], [['M50', 1], ['M60', 2], ['N50', 4]]);
  assert.deepEqual(tasoitustenVirheet(lista), []);
  assert.deepEqual(tasoitustenVirheet('M50=1, M60 kaksi, M70'), ['M60 kaksi', 'M70']);
  assert.equal(tasoitusSarjalle(sml, ' n50 '), 4);
  assert.equal(tasoitusSarjalle(sml, 'M'), 0);
});

test('tasoitus layoutiin enintään maksimiin, vain ammutulle layoutille', () => {
  // Compak: layout = sarake. 23 + 4 → 25, 10 + 4 → 14, ampumaton layout jää tyhjäksi.
  assert.deepEqual(lisaaTasoitus([23, 10, null], [[0], [1], [2]], [25, 25, 25], 4), { arvot: [25, 14, null], lisa: 6 });
  // Usean aseman layout: lisä viimeisestä tuloksellisesta asemasta taaksepäin asemien maksimeihin asti.
  assert.deepEqual(lisaaTasoitus([8, 10, null], [[0, 1, 2]], [10, 10, 10], 4), { arvot: [10, 10, null], lisa: 2 });
  // Asemien maksimit puuttuvat: layoutin katto 25.
  assert.deepEqual(lisaaTasoitus([8, 8, 8], [[0, 1, 2]], [null, null, null], 4), { arvot: [8, 8, 9], lisa: 1 });
  assert.deepEqual(lisaaTasoitus([20], [[0]], [null], 4), { arvot: [24], lisa: 4 });
});

test('OMAS kinkkukisat: tasoitetut tulokset ja sijat', () => {
  const asemat = [{ nro: 1, layout_nro: 1, maks: 25 }, { nro: 2, layout_nro: 2, maks: 25 }];
  const layoutit = [{ nro: 1, paiva: 1 }, { nro: 2, paiva: 1 }];
  const a = (id, nimi, sarja, t) => ({ id, numero: id, nimi, sarja, tila: 'MUKANA', tulokset: { 1: t[0], 2: t[1] } });
  const osallistujat = [
    a(1, 'Uutela', 'M', [20, 22]),
    a(2, 'Niemelä', 'M50', [9, 20]),
    a(3, 'Sivonen', 'S20', [9, 19]),
    a(4, 'Vikamaa', 'N', [10, 18]),
    a(5, 'Himanka', 'N50', [11, 16]),
    a(6, 'Heinonen', 'M', [5, 16])
  ];
  const ilman = laskeTulokset({ asemat, layoutit, osallistujat });
  assert.equal(ilman.tasoitukset, false);
  assert.deepEqual(ilman.henkilot.map((r) => r.tulos), [42, 29, 28, 28, 27, 21]);

  const { henkilot, sarjoittain, tasoitukset } = laskeTulokset({
    kilpailu: { asetukset: { TASOITUKSET: SML_TASOITUKSET } }, asemat, layoutit, osallistujat
  });
  assert.equal(tasoitukset, true);
  assert.deepEqual(henkilot.map((r) => [r.nimi, r.sija, r.tulos, r.osumat, r.tasoitus]), [
    ['Uutela', 1, 42, 42, 0],
    ['Himanka', 2, 35, 27, 8],
    ['Vikamaa', 3, 32, 28, 4],
    ['Niemelä', 4, 31, 29, 2],
    ['Sivonen', 5, 30, 28, 2],
    ['Heinonen', 6, 21, 21, 0]
  ]);
  assert.deepEqual(henkilot[1].asemat, [15, 20]);
  assert.deepEqual(henkilot[1].paivat, { 1: 35 });
  assert.equal(sarjoittain.find((r) => r.nimi === 'Himanka').sarjaSija, 1);
});

test('tasoitus ei vie layoutia yli 25:n ja tasatulos ratkeaa tasoitetulla countbackilla', () => {
  const asemat = [{ nro: 1, layout_nro: 1, maks: 25 }, { nro: 2, layout_nro: 2, maks: 25 }];
  const { henkilot } = laskeTulokset({
    kilpailu: { asetukset: { TASOITUKSET: 'M70=4' } },
    asemat,
    layoutit: [{ nro: 1, paiva: 1 }, { nro: 2, paiva: 1 }],
    osallistujat: [
      { id: 1, numero: 1, nimi: 'A', sarja: 'M70', tulokset: { 1: 24, 2: 20 } }, // 25 + 24 = 49
      { id: 2, numero: 2, nimi: 'B', sarja: 'M', tulokset: { 1: 24, 2: 25 } } // 49, viimeinen layout 25
    ]
  });
  assert.deepEqual(henkilot.map((r) => [r.nimi, r.tulos, r.sija, r.asemat]), [['B', 49, 1, [24, 25]], ['A', 49, 1, [25, 24]]]);
});

test('vanha Sporting ilman layout_nro:a: ei tasoitusta asemille', () => {
  const { henkilot } = laskeTulokset({
    kilpailu: { asetukset: { TASOITUKSET: 'M70=4' } },
    asemat: [1, 2, 3, 4].map((nro) => ({ nro, maks: 10, paiva: 1 })),
    layoutit: [{ nro: 1, paiva: 1 }],
    osallistujat: [{ id: 1, numero: 1, nimi: 'A', sarja: 'M70', tulokset: { 1: 5, 2: 5, 3: 5, 4: 5 } }]
  });
  assert.deepEqual([henkilot[0].tulos, henkilot[0].tasoitus], [20, 0]);
});
