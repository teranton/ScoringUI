import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HUUDOT, huudonPolku, huutoMerkinnasta, tuplanKiekko } from './aanet.js';

test('huutoMerkinnasta: yksittäisen nolla on "ohi", osuma osuman ääni', () => {
  assert.deepEqual(huutoMerkinnasta('O'), { huuto: 'ohi' });
  assert.deepEqual(huutoMerkinnasta('X'), { aani: 'osuma' });
});

test('huutoMerkinnasta: tupla huudetaan toisen kiekon jälkeen kuten tuomari', () => {
  assert.deepEqual(huutoMerkinnasta('O', 'eka'), { aani: 'osuma' });
  assert.deepEqual(huutoMerkinnasta('X', 'eka'), { aani: 'osuma' });
  assert.deepEqual(huutoMerkinnasta('X', 'toka', 'O'), { huuto: 'ohi-osuma' });
  assert.deepEqual(huutoMerkinnasta('O', 'toka', 'X'), { huuto: 'osuma-ohi' });
  assert.deepEqual(huutoMerkinnasta('O', 'toka', 'O'), { huuto: 'ohi-ohi' });
  assert.deepEqual(huutoMerkinnasta('X', 'toka', 'X'), { aani: 'osuma' });
});

test('tuplanKiekko: parit osan alusta, yksittäiset null', () => {
  assert.equal(tuplanKiekko(3, 5, 3, true), 'eka');
  assert.equal(tuplanKiekko(3, 5, 4, true), 'toka');
  assert.equal(tuplanKiekko(3, 5, 4, false), null);
  // FITASCin tuplaosa: 2 tuplaa peräkkäin.
  assert.deepEqual([10, 11, 12, 13].map((i) => tuplanKiekko(10, 14, i, true)), ['eka', 'toka', 'eka', 'toka']);
  assert.equal(tuplanKiekko(10, 14, 14, true), null);
});

test('tuplanKiekko: parin toinen kiekko poistettu kaikilta, jäljelle jäänyt on yksittäinen', () => {
  assert.equal(tuplanKiekko(3, 5, 4, true, [3]), null);
  assert.equal(tuplanKiekko(3, 5, 3, true, [4]), null);
  assert.equal(tuplanKiekko(3, 5, 4, true, [12]), 'toka');
});

test('huudot: tiedostot ovat olemassa ja palvelutyöntekijä tallentaa ne', () => {
  const sw = readFileSync(new URL('../../public/kirjaus-sw.js', import.meta.url), 'utf8');
  for (const huuto of HUUDOT) {
    const polku = huudonPolku(huuto);
    assert.ok(readFileSync(new URL(`../../public${polku}`, import.meta.url)).length > 500, polku);
    assert.ok(sw.includes(`'${polku}'`), `${polku} puuttuu kirjaus-sw.js:n MUUT-listasta`);
  }
});
