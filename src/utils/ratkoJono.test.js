import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRatkoSarake, ratkoLinja, ratkonJono, ratkoTulos, tulosSarakkeenNimi } from './ratkoJono.js';

const kompak = (m) => (m.includes('-') ? null : [...m].filter((x) => x === 'X').length);

test('ratkonJono: linjan rivit järjestyksessä, tyhjä LINJA toistaa edellistä, tyhjä paikka ohitetaan', () => {
  const rivit = [
    ['Linja', 'Aika', 'Ratko', 'Sarja', 'Sija', 'Tulos', 'Nro', 'Nimi', 'Seura'],
    ['1', '15.30', '1', 'Y20', '', '90', '4', 'Dahl D', ''],
    ['', '', '', '', '', '', '2', 'Berg B', ''],
    ['', '', '', '', '', '', '7', '7', ''],
    ['2', '16.10', '1', '', '', '', '2', 'Berg B', ''],
    ['', '', '', '', '', '', '4', 'Dahl D', '']
  ];
  const l1 = ratkonJono(rivit, 1);
  assert.deepEqual(l1.jono, [{ nro: 4, nimi: 'Dahl D', aika: '15.30', lahtoRata: 1 }, { nro: 2, nimi: 'Berg B', aika: '', lahtoRata: 1 }]);
  assert.equal(l1.aikataulu, 'RATKOAIKATAULU');
  assert.deepEqual(ratkonJono(rivit, 2).jono.map((a) => [a.nro, a.aika]), [[2, '16.10'], [4, '']]);
  assert.deepEqual(ratkonJono([['X']], 1).jono, []);
  assert.equal(ratkonJono([], 1).aikataulu, null);
});

test('ratkolinjan numero ja tulos', () => {
  assert.equal(onRatkoSarake(50), false);
  assert.equal(onRatkoSarake(51), true);
  assert.equal(onRatkoSarake(53), false);
  assert.equal(ratkoLinja(52), 2);
  assert.equal(tulosSarakkeenNimi(51), 'RATKO1');
  assert.equal(tulosSarakkeenNimi(3), 3);
  assert.equal(ratkoTulos(51, 'XXO' + '-'.repeat(22), kompak), null);
  assert.equal(ratkoTulos(52, 'XXO' + '-'.repeat(22), kompak), 2);
  assert.equal(ratkoTulos(52, '-'.repeat(25), kompak), null);
});
