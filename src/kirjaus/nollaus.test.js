import test from 'node:test';
import assert from 'node:assert/strict';
import { avauksenPohja, onUusiNollaus } from './nollaus.js';

const alkutila = () => ({ kortit: {}, historia: [], haltija: null });

test('onUusiNollaus: vain taulukon uusi, laitteen näkemästä eri nollaus', () => {
  assert.equal(onUusiNollaus('', undefined), false);
  assert.equal(onUusiNollaus(undefined, 'x'), false);
  assert.equal(onUusiNollaus('2026-12-20 17:30', undefined), true);
  assert.equal(onUusiNollaus('2026-12-20 17:30', '2026-12-20 17:30'), false);
  assert.equal(onUusiNollaus('2026-12-21 08:00', '2026-12-20 17:30'), true);
});

test('avauksenPohja: uusi nollaus poistaa kortit ja haltijan, järjestys jatkuu', () => {
  const vanha = { kortit: { 3: { merkit: 'X', versio: 1, lahetetty: true } }, historia: [1], haltija: 'h1.1.x', jarjestys: 7, nollaus: '' };
  const uusi = avauksenPohja(vanha, '2026-12-20 17:30', alkutila);
  assert.deepEqual(uusi, { kortit: {}, historia: [], haltija: null, nollaus: '2026-12-20 17:30', jarjestys: 8 });
  // Sama nollaus tai ei nollausta: tila ennallaan.
  assert.equal(avauksenPohja(uusi, '2026-12-20 17:30', alkutila), uusi);
  assert.equal(avauksenPohja(vanha, '', alkutila), vanha);
});
