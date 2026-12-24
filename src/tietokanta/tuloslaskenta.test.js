import { test } from 'node:test';
import assert from 'node:assert/strict';
import { laskeTulokset, onVapaaPaikka } from './tuloslaskenta.js';

const asemat = [1, 2, 3, 4, 5, 6, 7, 8].map((nro) => ({ nro, layout_nro: nro, maks: 25 }));
const layoutit = [1, 2, 3, 4, 5, 6, 7, 8].map((nro) => ({ nro, paiva: nro <= 4 ? 1 : 2 }));
const ampuja = (id, nimi, sarja, tulokset, muut = {}) => ({
  id, numero: id, nimi, sarja, seura: 'S', tila: 'MUKANA',
  tulokset: Object.fromEntries(tulokset.map((v, i) => [i + 1, v])), ...muut
});

test('summat, päivätulokset ja sijat tuloksen ja ratkojen mukaan', () => {
  const { henkilot } = laskeTulokset({
    asemat, layoutit,
    osallistujat: [
      ampuja(1, 'A', 'Y', [20, 20, 20, 20, 20, 20, 20, 20]),
      ampuja(2, 'B', 'Y', [25, 25, 25, 25, 25, 25, 25, 25]),
      ampuja(3, 'C', 'Y', [20, 20, 20, 20, 20, 20, 20, 20], { ratko1: 5 }),
      ampuja(4, 'D', 'Y', [20, 20, 20, 20, 20, 20, 20, 20], { ratko1: 5, ratko2: 3 })
    ]
  });
  assert.deepEqual(henkilot.map((r) => [r.nimi, r.sija, r.tulos]), [
    ['B', 1, 200], ['D', 2, 160], ['C', 3, 160], ['A', 4, 160]
  ]);
  assert.deepEqual(henkilot[0].paivat, { 1: 100, 2: 100 });
});

test('vanha COUNTIFS-sijakaava: tyhjää ratkoa ei verrata', () => {
  const { henkilot } = laskeTulokset({
    kilpailu: { asetukset: { SIJAKAAVA: 'COUNTIFS' } },
    asemat, layoutit,
    osallistujat: [
      ampuja(1, 'A', 'Y', [20, 20, 20, 20, 20, 20, 20, 20]),
      ampuja(2, 'B', 'Y', [25, 25, 25, 25, 25, 25, 25, 25]),
      ampuja(3, 'C', 'Y', [20, 20, 20, 20, 20, 20, 20, 20], { ratko1: 5 }),
      ampuja(4, 'D', 'Y', [20, 20, 20, 20, 20, 20, 20, 20], { ratko1: 5, ratko2: 3 })
    ]
  });
  // C:llä ei ole Ratko2:ta ja A:lla kumpaakaan, joten kumpikin jakaa sijan 2 kuten taulukossa (Compak SM 2025).
  assert.deepEqual(henkilot.map((r) => [r.nimi, r.sija]), [['B', 1], ['D', 2], ['C', 2], ['A', 2]]);
});

test('täytetyt ratkot erottavat tasatuloksen', () => {
  const { henkilot } = laskeTulokset({
    asemat, layoutit,
    osallistujat: [
      ampuja(1, 'A', 'Y', [20, 20, 20, 20, 20, 20, 20, 20], { ratko1: 0 }),
      ampuja(2, 'B', 'Y', [20, 20, 20, 20, 20, 20, 20, 20], { ratko1: 24 }),
      ampuja(3, 'C', 'Y', [20, 20, 20, 20, 20, 20, 20, 20], { ratko1: 22, ratko2: 1 }),
      ampuja(4, 'D', 'Y', [20, 20, 20, 20, 20, 20, 20, 20], { ratko1: 22, ratko2: 3 })
    ]
  });
  assert.deepEqual(henkilot.map((r) => [r.nimi, r.sija]), [['B', 1], ['D', 2], ['C', 3], ['A', 4]]);
});

test('countback järjestää tasatuloksen mutta ei muuta sijaa', () => {
  const { henkilot } = laskeTulokset({
    asemat, layoutit,
    osallistujat: [
      ampuja(1, 'Alussa', 'Y', [25, 25, 20, 20, 20, 20, 20, 20]),
      ampuja(2, 'Lopussa', 'Y', [20, 20, 20, 20, 20, 20, 25, 25])
    ]
  });
  assert.deepEqual(henkilot.map((r) => [r.nimi, r.sija]), [['Lopussa', 1], ['Alussa', 1]]);
});

test('countback katsoo vain 7 viimeistä saraketta, sitten numeron', () => {
  const { henkilot } = laskeTulokset({
    asemat, layoutit,
    osallistujat: [
      ampuja(1, 'Eka', 'Y', [20, 25, 25, 25, 25, 25, 25, 25]),
      ampuja(2, 'Toka', 'Y', [25, 20, 25, 25, 25, 25, 25, 25])
    ]
  });
  // Sarakkeet 8..2 eroavat sarakkeessa 2: Eka on parempi siellä.
  assert.deepEqual(henkilot.map((r) => r.nimi), ['Eka', 'Toka']);
  // Ero vain sarakkeessa 1 (ei 7 viimeisen joukossa): numero ratkaisee, kuten pohjan SORT.
  const samat = laskeTulokset({
    asemat, layoutit,
    osallistujat: [
      ampuja(2, 'Toka', 'Y', [21, 24, 25, 25, 25, 25, 25, 25]),
      ampuja(1, 'Eka', 'Y', [20, 25, 25, 25, 25, 25, 25, 25].map((v, i) => (i === 1 ? 24 : i === 0 ? 21 : v)))
    ]
  });
  assert.deepEqual(samat.henkilot.map((r) => r.nimi), ['Eka', 'Toka']);
});

test('vapaat paikat ja perutut jäävät pois, sarjasija lasketaan sarjan sisällä', () => {
  const { henkilot, sarjoittain } = laskeTulokset({
    asemat, layoutit,
    osallistujat: [
      ampuja(1, '17', '', []),
      ampuja(2, 'Poissa', 'Y', [25], { tila: 'PERUTTU' }),
      ampuja(3, 'Nainen', 'N', [10]),
      ampuja(4, 'Mies', 'Y', [12]),
      ampuja(5, 'Nainen 2', 'N', [11])
    ]
  });
  assert.deepEqual(henkilot.map((r) => r.nimi), ['Mies', 'Nainen 2', 'Nainen']);
  assert.deepEqual(sarjoittain.map((r) => [r.nimi, r.sarjaSija]), [['Nainen 2', 1], ['Nainen', 2], ['Mies', 1]]);
  assert.equal(onVapaaPaikka(' 42 '), true);
  assert.equal(onVapaaPaikka('Ville 2'), false);
});

test('joukkueet: sarja, tulos, sarakesummien countback ja juokseva sija', () => {
  const osallistujat = [
    ampuja(1, 'a1', 'Y', [25, 25]), ampuja(2, 'a2', 'Y', [20, 20]), ampuja(3, 'a3', 'Y', [10, 10]),
    ampuja(4, 'b1', 'Y', [30, 10]), ampuja(5, 'b2', 'Y', [20, 30]), ampuja(6, 'b3', 'Y', [10, 10]),
    ampuja(7, 'c1', 'Y', [5, 5])
  ];
  const { joukkueet } = laskeTulokset({
    asemat: asemat.slice(0, 2), layoutit, osallistujat,
    joukkueet: [
      { id: 10, nimi: 'A', sarja: 'Y', jarjestys: 0, jasenet: [3, 1, 2] },
      { id: 11, nimi: 'B', sarja: 'Y', jarjestys: 1, jasenet: [4, 5, 6] },
      { id: 12, nimi: 'C', sarja: 'V', jarjestys: 2, jasenet: [7] }
    ]
  });
  assert.deepEqual(joukkueet.map((j) => [j.nimi, j.sija, j.tulos]), [['C', 1, 10], ['A', 1, 110], ['B', 2, 110]]);
  assert.deepEqual(joukkueet[1].jasenet.map((r) => r.nimi), ['a1', 'a2', 'a3']);
  assert.deepEqual(joukkueet[2].asemat, [60, 50]);
});

test('aseman oma päivä menee layoutin päivän edelle', () => {
  const { henkilot } = laskeTulokset({
    asemat: [{ nro: 1, layout_nro: 1, paiva: 1 }, { nro: 2, layout_nro: 1, paiva: 2 }, { nro: 3, layout_nro: 1 }],
    layoutit: [{ nro: 1, paiva: 1 }],
    osallistujat: [ampuja(1, 'A', 'Y', [10, 7, 5])]
  });
  assert.deepEqual(henkilot[0].paivat, { 1: 15, 2: 7 });
});
