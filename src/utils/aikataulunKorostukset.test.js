import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aikataulunKorostukset, ampujanKorostus } from './aikataulunKorostukset.js';

test('korostukset vain, kun kytkin on päällä', () => {
  const pois = aikataulunKorostukset({ 'Ei tuomaroivat:': 'Y66, Y73', 'Järjestävät seurat:': 'HyMa', 'Korostukset päällä': 'FALSE' });
  assert.deepEqual(pois, { eiTuomaroivat: [], seurat: [] });
  const paalla = aikataulunKorostukset({ 'Ei tuomaroivat:': 'Y66, Y73', 'Järjestävät seurat:': 'HyMa, KeMa', 'Korostukset päällä': 'TRUE', 'Isäntäseura': 'TRUE' });
  assert.deepEqual(paalla, { eiTuomaroivat: ['Y66', 'Y73'], seurat: ['HyMa', 'KeMa'] });
});

test('sarja ja seura osuvat kokonaisena sanana kuten taulukon REGEXMATCH', () => {
  const s = { eiTuomaroivat: ['Y66', 'N'], seurat: ['HyMa', 'Hyvinkään Ampujat'] };
  assert.deepEqual(ampujanKorostus(s, { sarja: 'Y66', seura: 'HyMa' }), { eiTuomaroiva: true, jarjestava: true });
  assert.deepEqual(ampujanKorostus(s, { sarja: 'Y', seura: 'HyMaS' }), { eiTuomaroiva: false, jarjestava: false });
  assert.equal(ampujanKorostus(s, { sarja: 'N50' }).eiTuomaroiva, false);
  assert.equal(ampujanKorostus(s, { sarja: 'n' }).eiTuomaroiva, true);
  assert.equal(ampujanKorostus(s, { seura: 'Hyvinkään Ampujat ry' }).jarjestava, true);
  assert.equal(ampujanKorostus(s, {}).jarjestava, false);
});
