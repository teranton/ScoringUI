import test from 'node:test';
import assert from 'node:assert/strict';
import { KESKEN_VIIVE_MS, LAHETYS_VIIVE_MS, lahetysViive } from './lahetys.js';

test('lahetysViive: valmis asema lähtee heti', () => {
  assert.equal(lahetysViive({ heti: true, odottaaAlkaen: 0, nyt: 100 }), LAHETYS_VIIVE_MS);
});

test('lahetysViive: kesken olevat korkeintaan KESKEN_VIIVE_MS ensimmäisestä merkinnästä', () => {
  assert.equal(lahetysViive({ heti: false, odottaaAlkaen: null }), KESKEN_VIIVE_MS);
  assert.equal(lahetysViive({ heti: false, odottaaAlkaen: 1000, nyt: 1000 }), KESKEN_VIIVE_MS);
  assert.equal(lahetysViive({ heti: false, odottaaAlkaen: 1000, nyt: 3000 }), KESKEN_VIIVE_MS - 2000);
  // Uudet napautukset eivät siirrä lähetystä: jäljellä oleva aika vain lyhenee.
  assert.equal(lahetysViive({ heti: false, odottaaAlkaen: 1000, nyt: 9000 }), LAHETYS_VIIVE_MS);
});
