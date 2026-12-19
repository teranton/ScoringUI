import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ensimmainenAuki, erotus, jasennaPoistetut, lueLaitteenPoistetut, palautaTaulukosta, tyhjennaAloittamaton, yhdistaIndeksit, layoutinPoistetut, onAuki, poistoPeruttu, radanPoistetut, samatPoistetut, taytaPoistetut
} from './poistetut.js';

test('jäsennys: tulossarake/kiekko pilkuilla, tuntemattomat ohitetaan', () => {
  assert.deepEqual(jasennaPoistetut('3/13, 3/12; 7 / 4\n3/12, roskaa, 0/1, 2/0, 5'), { 3: [12, 13], 7: [4] });
  assert.deepEqual(jasennaPoistetut(''), {});
  // Päivämääräksi muuttunut solu (luku) ei ole poisto.
  assert.deepEqual(jasennaPoistetut(46000), {});
  assert.deepEqual(jasennaPoistetut(undefined), {});
});

test('radan ja layoutin indeksit', () => {
  assert.deepEqual(radanPoistetut('3/12, 3/25, 3/26, 2/1', 3), [11, 24]);
  assert.deepEqual(radanPoistetut('3/12', 2), []);
  const asemat = [{ sarake: 3, kohteita: 12 }, { sarake: 4, kohteita: 13 }];
  assert.deepEqual(layoutinPoistetut('3/2, 4/1, 4/13, 4/14, 1/1', asemat), [1, 12, 24]);
  assert.deepEqual(layoutinPoistetut('', asemat), []);
});

test('täyttö vain aloitetulle kortille', () => {
  assert.equal(taytaPoistetut('-----', [1, 3]), '-----', 'ampumaton kortti ei näytä aloitetulta');
  assert.equal(taytaPoistetut('XX---', [1, 3]), 'XO-O-');
  assert.equal(taytaPoistetut('XOX', [1]), 'XOX');
  assert.equal(taytaPoistetut('XX', []), 'XX');
  assert.equal(taytaPoistetut('XX', [5, -1]), 'XX');
});

test('auki-kiekot ja muutokset', () => {
  assert.ok(onAuki('X--', 1, []));
  assert.ok(!onAuki('X--', 1, [1]));
  assert.equal(ensimmainenAuki('X---', 0, 4, [1, 2]), 3);
  assert.equal(ensimmainenAuki('X---', 1, 3, [1, 2]), -1);
  assert.ok(samatPoistetut([2, 1], [1, 2]));
  assert.ok(!samatPoistetut([1], [1, 2]));
  assert.ok(poistoPeruttu([1, 2], [2]));
  assert.ok(!poistoPeruttu([1], [1, 2]));
  assert.ok(!poistoPeruttu(undefined, []));
});

test('palautus taulukosta ja aloittamaton kortti', () => {
  assert.equal(palautaTaulukosta('XOO--', 'XX-X-', [1, 2, 4]), 'XX---');
  assert.equal(palautaTaulukosta('XO', 'XO', [1]), 'XO');
  assert.equal(palautaTaulukosta('XO', undefined, [1]), 'XO', 'ei taulukon korttia');
  assert.equal(tyhjennaAloittamaton('O-O--', [0, 2]), '-----');
  assert.equal(tyhjennaAloittamaton('OXO--', [0, 2]), 'OXO--');
  assert.deepEqual(erotus([1, 2, 3], [2]), [1, 3]);
  assert.deepEqual(yhdistaIndeksit([3, 1], [1, 2]), [1, 2, 3]);
  assert.deepEqual(lueLaitteenPoistetut([2, 2, 30, -1, 'a'], 25), [2]);
  assert.deepEqual(lueLaitteenPoistetut(undefined, 25), []);
});
