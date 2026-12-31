import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kopionAsetukset, kopionNimi, onPaiva, vuottaMyohemmin } from './kisaKopio.js';

test('kopion asetukset: kisakohtaiset pois tai oletuksiin, numerolappupohja kopioon tai yhteiseen', () => {
  const vanhat = {
    KILPAILUTYYPPI: 'COMPAK', KILPAILUNSTATUS: 'FINISHED', AIKATAULU_NAKYVYYS: 'FALSE', ALOITUS_AIKA: '08:30',
    ILMOITTAUTUMINEN_PAATTYY: '1.6.2026 00:00', ALKUPAIVA: '2026-06-05', MOBIILI_NOLLATTU: 'x', POISTETUT_KIEKOT: '3/12',
    KITI_KILPAILU: '123', RANKING_MUUT: '2', ILMOITTAUTUMISEN_SARJAT: 'Y, N', NUMEROLAPPU_POHJA: '7'
  };
  const uudet = kopionAsetukset(vanhat, { alku: '2027-06-04', pohjaKartta: new Map([['7', 42]]) });
  assert.deepEqual(uudet, {
    KILPAILUTYYPPI: 'COMPAK', ALOITUS_AIKA: '08:30', ILMOITTAUTUMISEN_SARJAT: 'Y, N',
    KILPAILUNSTATUS: 'UPCOMING', AIKATAULU_NAKYVYYS: 'TRUE', LOGOT_NAKYVYYS: 'TRUE', ALKUPAIVA: '2027-06-04', NUMEROLAPPU_POHJA: '42'
  });
  assert.equal(kopionAsetukset(vanhat, { yhteisetPohjat: new Set(['7']) }).NUMEROLAPPU_POHJA, '7');
  assert.equal('NUMEROLAPPU_POHJA' in kopionAsetukset(vanhat), false);
  assert.deepEqual(vanhat.KILPAILUNSTATUS, 'FINISHED');
});

test('kopion nimi: vuosi vaihtuu', () => {
  assert.equal(kopionNimi('NoSA Compak 2026', '2026-06-05', '2027-06-04'), 'NoSA Compak 2027');
  assert.equal(kopionNimi('Joulukisa', '2026-12-26', '2027-12-26'), 'Joulukisa 2027');
  assert.equal(kopionNimi('SM 2025', '2026-01-03', '2027-01-02'), 'SM 2027');
  assert.equal(kopionNimi('Kisa', '', ''), 'Kisa');
});

test('päivä vuotta myöhemmin ja päivän tarkistus', () => {
  assert.equal(vuottaMyohemmin('2026-06-05'), '2027-06-05');
  assert.equal(vuottaMyohemmin('2028-02-29'), '2029-02-28');
  assert.equal(vuottaMyohemmin(''), '');
  assert.equal(onPaiva('2028-02-29'), true);
  assert.equal(onPaiva('2029-02-29'), false);
  assert.equal(onPaiva('2027-13-01'), false);
});

test('kopion asetukset: taulukkotuonnin SIJAKAAVA ja LOGO:-rivit pois', () => {
  const uudet = kopionAsetukset({ SIJAKAAVA: 'COUNTIFS', 'LOGO: Seura': 'https://x', HIGH_GUN: 'TRUE' });
  assert.equal('SIJAKAAVA' in uudet, false);
  assert.equal('LOGO: Seura' in uudet, false);
  assert.equal(uudet.HIGH_GUN, 'TRUE');
});

test('kopion asetukset tuloksineen: tila ja sijakaava säilyvät', () => {
  const uudet = kopionAsetukset({ KILPAILUNSTATUS: 'FINISHED', SIJAKAAVA: 'COUNTIFS', POISTETUT_KIEKOT: '1/2' }, { tulokset: true });
  assert.equal(uudet.KILPAILUNSTATUS, 'FINISHED');
  assert.equal(uudet.SIJAKAAVA, 'COUNTIFS');
  assert.equal('POISTETUT_KIEKOT' in uudet, false);
});
