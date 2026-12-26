import test from 'node:test';
import assert from 'node:assert/strict';
import { KESKEN_VIIVE_MS, LAHETYS_VIIVE_MS, TIETOKANTA_KESKEN_VIIVE_MS, keskenViiveOtsakkeesta, lahetysViive } from './lahetys.js';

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

test('lahetysViive: tietokantakisan lyhyempi keskenviive otsakkeesta', () => {
  const kesken = keskenViiveOtsakkeesta(String(TIETOKANTA_KESKEN_VIIVE_MS));
  assert.equal(kesken, 2000);
  assert.equal(lahetysViive({ heti: false, odottaaAlkaen: null, kesken }), 2000);
  assert.equal(lahetysViive({ heti: false, odottaaAlkaen: 1000, nyt: 1400, kesken }), 1600);
  assert.equal(lahetysViive({ heti: true, odottaaAlkaen: 1000, nyt: 1400, kesken }), LAHETYS_VIIVE_MS);
  // Puuttuva tai outo arvo: taulukkokisan viive; rajat LAHETYS_VIIVE_MS..KESKEN_VIIVE_MS.
  assert.equal(keskenViiveOtsakkeesta(null), KESKEN_VIIVE_MS);
  assert.equal(keskenViiveOtsakkeesta('abc'), KESKEN_VIIVE_MS);
  assert.equal(keskenViiveOtsakkeesta('10'), LAHETYS_VIIVE_MS);
  assert.equal(keskenViiveOtsakkeesta('60000'), KESKEN_VIIVE_MS);
});
