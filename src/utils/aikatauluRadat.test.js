import test from 'node:test';
import assert from 'node:assert/strict';

import { muodostaRataRivit, muodostaTulosteAikataulu, onkoRataRuudukko, onkoYksiLinjaRinnakkain, taukoTyyppi, tunnistaRataSarakkeet } from './aikatauluRadat.js';

const ZWSP = '\u200B';

// ScoringLibin Compak-aikataulun muoto (Compak SM 2026, Aikataulu Su, lyhennetty).
const RIVIT = [
  ['AIKATAULU | 12.07.2026'],
  ['', 'RATA 5 TRIABYGG', '', '', 'RATA 6 NCE', '', '', 'RATA 7 JNT', '', '', 'RATA 8 SEAMFIX'],
  [],
  ['09:00', '98', 'Lindh Oliver', '09:00', '136', '136', '09:00', '21', 'Mattsson Matti', '09:00', '60', 'Sivonen Marko'],
  ['09:02', '99', 'Sundström Hans', '09:02', '137', 'Mäki-Hokkonen Jussi', '09:02', '22', `Kuuminainen Juho${ZWSP}`, '09:02', '61', '61'],
  ['09:05', '', 'TAUKO', '09:05', '', 'TAUKO', '09:05', '', 'TAUKO', '09:05', '', 'TAUKO'],
  ['', '', '', '', '', '', '', '', '', '', '', '']
];

test('radat tunnistetaan otsikkoriviltä, aika on nimen vasemmalla puolella', () => {
  assert.deepEqual(tunnistaRataSarakkeet(RIVIT), [
    { label: '5 TRIABYGG', startIndex: 0 },
    { label: '6 NCE', startIndex: 3 },
    { label: '7 JNT', startIndex: 6 },
    { label: '8 SEAMFIX', startIndex: 9 }
  ]);
});

test('neljä rataa yhdellä sivulla, yhteinen aika, tyhjä paikka, tuomari ja tauko', () => {
  const { otsikko, osat } = muodostaTulosteAikataulu(RIVIT);
  assert.equal(otsikko, '12.07.2026');
  assert.equal(osat.length, 1);
  const [osa] = osat;
  assert.deepEqual(osa.radat, ['5 TRIABYGG', '6 NCE', '7 JNT', '8 SEAMFIX']);
  assert.equal(osa.yhteinenAika, true);
  assert.deepEqual(osa.rivit.map((r) => r.aika), ['09:00', '09:02', '09:05']);

  const [eka, toka, tauko] = osa.rivit;
  assert.deepEqual(eka.ruudut[1], { aika: '09:00', nro: '136', nimi: '', tuomari: false, tauko: false, vaihto: false });
  assert.deepEqual(toka.ruudut[2], { aika: '09:02', nro: '22', nimi: 'Kuuminainen Juho', tuomari: true, tauko: false, vaihto: false });
  assert.deepEqual(toka.ruudut[3].nimi, '');
  assert.ok(tauko.ruudut.every((r) => r.tauko));
});

test('radoilla eri ajat: aika tulostetaan jokaiselle radalle', () => {
  const rivit = [
    ['AIKATAULU | 1.8.2026'],
    ['', 'RATA 1', '', '', 'RATA 2'],
    ['10:00', '1', 'A', '14:30', '5', 'E'],
    ['10:04', '2', 'B', '', '', '']
  ];
  const [osa] = muodostaTulosteAikataulu(rivit).osat;
  assert.equal(osa.yhteinenAika, false);
  assert.deepEqual(osa.rivit[0].ruudut.map((r) => r.aika), ['10:00', '14:30']);
  assert.deepEqual(osa.rivit[1].ruudut[1], { aika: '', nro: '', nimi: '', tuomari: false, tauko: false, vaihto: false });
});

test('yli neljä rataa jaetaan sivuille tasan', () => {
  const otsikkorivi = [];
  const rivi = [];
  for (let i = 1; i <= 6; i++) {
    otsikkorivi.push('', `RATA ${i}`, '');
    rivi.push('09:00', String(i), `Ampuja ${i}`);
  }
  const { osat } = muodostaTulosteAikataulu([['AIKATAULU'], otsikkorivi, rivi]);
  assert.deepEqual(osat.map((o) => o.radat), [['1', '2', '3'], ['4', '5', '6']]);
  assert.deepEqual(osat[1].rivit[0].ruudut.map((r) => r.nimi), ['Ampuja 4', 'Ampuja 5', 'Ampuja 6']);
});

test('ei rata-ruudukkoa: null', () => {
  assert.equal(muodostaTulosteAikataulu([['Aika', 'Tapahtuma'], ['9:00', 'Avajaiset']]), null);
  assert.equal(muodostaTulosteAikataulu([]), null);
});

test('rivit ajan mukaan kuten näytöllä, nimetön paikka säilyttää numeron', () => {
  const rivit = [
    ['AIKATAULU | 1.8.2026'],
    ['', 'RATA 1', '', '', 'RATA 2'],
    ['09:05', '2', 'B', '09:05', '6', ''],
    ['08:30', '1', 'A', '08:30', '5', 'E']
  ];
  const [osa] = muodostaTulosteAikataulu(rivit).osat;
  assert.deepEqual(osa.rivit.map((r) => r.aika), ['08:30', '09:05']);
  assert.deepEqual(osa.rivit[1].ruudut[1], { aika: '09:05', nro: '6', nimi: '', tuomari: false, tauko: false, vaihto: false });
});

test('radat ammutaan kahdesti: kierrokset allekkain RATOJEN VAIHTO -rivin alla, otsikko "RATA1 / RATA3"', () => {
  const rivit = [
    ['AIKATAULU | 1.8.2026'],
    ['', 'RATA1 / RATA3', '', '', 'RATA2 / RATA4'],
    [],
    ['09:00', '1', 'A', '09:00', '2', 'B'],
    ['09:03', '2', 'B', '', '', ''],
    ['09:06', '', 'RATOJEN VAIHTO', '09:06', '', 'RATOJEN VAIHTO'],
    ['09:21', '1', 'A', '09:21', '2', 'B']
  ];
  assert.deepEqual(tunnistaRataSarakkeet(rivit).map((r) => r.label), ['1 / 3', '2 / 4']);
  const [osa] = muodostaTulosteAikataulu(rivit).osat;
  assert.deepEqual(osa.rivit.map((r) => r.aika), ['09:00', '09:03', '09:06', '09:21']);
  assert.deepEqual(osa.rivit[2].ruudut[0], { aika: '09:06', nro: '', nimi: 'RATOJEN VAIHTO', tuomari: false, tauko: true, vaihto: true });
  assert.equal(osa.rivit[1].ruudut[1].nimi, '');
});

test('tauon tyyppi: TAUKO ja RATOJEN VAIHTO ilman numeroa', () => {
  assert.equal(taukoTyyppi('TAUKO', ''), 'tauko');
  assert.equal(taukoTyyppi('Ratojen vaihto', ''), 'vaihto');
  assert.equal(taukoTyyppi('TAUKO', '12'), null);
  assert.equal(taukoTyyppi('Virtanen', ''), null);
});

test('Compak yhdellä linjalla (kierrokset allekkain "RATA 1 / RATA 2") on rata-ruudukko', () => {
  const rivit = [
    ['AIKATAULU | 21.12.2026'],
    ['', 'RATA 1 / RATA 2'],
    [],
    ['18:00', '1', 'Tolonen Jaakko'],
    ['20:16', '2', 'Peltoniemi Petri'],
    ['18:30', '', 'RATOJEN VAIHTO'],
    ['18:30', '3', 'Toivonen Juha'],
    ['20:43', '1', 'Tolonen Jaakko']
  ];
  const radat = tunnistaRataSarakkeet(rivit);
  assert.deepEqual(radat, [{ label: '1 / 2', startIndex: 0 }]);
  assert.equal(onkoRataRuudukko(rivit, radat, muodostaRataRivit(rivit, radat)), true);
  const [osa] = muodostaTulosteAikataulu(rivit).osat;
  assert.deepEqual(osa.radat, ['1 / 2']);
  // Välilehden järjestys: toinen kierros alkaa ennen ensimmäisen loppua.
  assert.deepEqual(osa.rivit.map((r) => r.aika), ['18:00', '20:16', '18:30', '18:30', '20:43']);
});

test('tapahtumalista, jonka paikka on "Rata 1", ei ole rata-ruudukko', () => {
  const rivit = [
    ['Aika', 'Loppu', 'Tapahtuma', 'Paikka', 'Lisätieto'],
    ['08:00', '09:00', 'Ilmoittautuminen', 'Toimisto', ''],
    ['09:00', '', 'Kilpailu alkaa', 'Rata 1', 'Avaus']
  ];
  const radat = tunnistaRataSarakkeet(rivit);
  assert.equal(onkoRataRuudukko(rivit, radat, muodostaRataRivit(rivit, radat)), false);
  assert.equal(muodostaTulosteAikataulu(rivit), null);

  const toinen = [
    ['Aika', 'Paikka', 'Tapahtuma'],
    ['09:00', 'Rata 1', 'Kilpailu alkaa']
  ];
  const toisenRadat = tunnistaRataSarakkeet(toinen);
  assert.equal(onkoRataRuudukko(toinen, toisenRadat, muodostaRataRivit(toinen, toisenRadat)), false);
  assert.equal(muodostaTulosteAikataulu(toinen), null);
});

test('yksi linja, jonka radoilla on nimet ("1 Jake / 2 Kaislikko"), on rata-ruudukko', () => {
  const rivit = [
    ['AIKATAULU | 21.12.2026'],
    ['', '1 Jake / 2 Kaislikko', ''],
    [],
    ['18:00', '1', 'Tolonen Jaakko']
  ];
  const radat = tunnistaRataSarakkeet(rivit);
  assert.equal(onkoRataRuudukko(rivit, radat, muodostaRataRivit(rivit, radat)), true);
  assert.deepEqual(muodostaTulosteAikataulu(rivit).osat[0].radat, ['1 Jake / 2 Kaislikko']);
});

test('yksi linja rinnakkain: myöhemmin alkava rata samalla (kierretyllä) jonolla, ei rinnakkaisia ratoja', () => {
  // NoSA: RATA 2 alkaa 6 riviä myöhemmin samassa järjestyksessä; kierto 2: jono 3, 4, 1, 2
  assert.equal(onkoYksiLinjaRinnakkain([[1, 2, 3, 4], [1, 2, 3, 4]], [0, 6]), true);
  assert.equal(onkoYksiLinjaRinnakkain([[1, 2, 3, 4], [3, 4, 1, 2]], [0, 2]), true);
  // Jaetut linjat: radat alkavat yhtä aikaa, vaikka kierto tuo kaikki joka radalle
  assert.equal(onkoYksiLinjaRinnakkain([[1, 2, 3, 4], [3, 4, 1, 2]], [0, 0]), false);
  // Neljä layoutia, kaksi kerrallaan (LAYOUT/PÄIVÄ 2 tai RATOJA_RINNAKKAIN 2): 1 ja 2 alkavat yhtä aikaa
  assert.equal(onkoYksiLinjaRinnakkain([[1, 2], [2, 1], [1, 2], [2, 1]], [0, 0, 4, 4]), false);
  // Eri ampujat tai eri järjestys
  assert.equal(onkoYksiLinjaRinnakkain([[1, 2, 3], [4, 5, 6]], [0, 3]), false);
  assert.equal(onkoYksiLinjaRinnakkain([[1, 2, 3], [1, 3, 2]], [0, 1]), false);
  assert.equal(onkoYksiLinjaRinnakkain([[1, 2, 3]], [0]), false);
});
