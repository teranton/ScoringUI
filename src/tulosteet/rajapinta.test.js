import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lista, logonOsoite, paivanPvm, sovitaKilpailumalli, totuus } from './rajapinta.js';
import { compakKortit, numerolaput, oletusKortti, onRyhmittain, palkintolista, radanAsemat, radanKiekot, ryhmaKorttiTyot } from './malli.js';

const osallistuja = (id, numero, nimi, sarja, tulokset, muut = {}) => ({
  id, numero, nimi, sarja, seura: 'S', ryhma: null, aloitusasema: null, tila: 'MUKANA', tulostila: '', ratko1: null, ratko2: null, tulokset, ...muut
});

test('apufunktiot', () => {
  assert.equal(totuus('TRUE'), true);
  assert.equal(totuus('kyllä'), true);
  assert.equal(totuus('FALSE'), false);
  assert.equal(totuus('', true), true);
  assert.deepEqual(lista('N, Y20;Y73'), ['N', 'Y20', 'Y73']);
  assert.deepEqual(lista(['N', ' ']), ['N']);
  assert.equal(paivanPvm('2027-05-30', 3), '2027-06-01');
  assert.equal(paivanPvm('', 2), '2');
});

test('Compak-malli: radat, aikataulu taukoineen, peruttu ja vapaa paikka pois, asetukset', () => {
  const d = sovitaKilpailumalli({
    kilpailu: {
      id: 'k1', nimi: 'Kisa', tyyppi: 'compak', alku: '2027-05-15', loppu: '2027-05-15', paikka: 'P',
      asetukset: { KILPAILUNSTATUS: 'RUNNING', 'Ei tuomaroivat:': 'Y73', 'Bib tuomaroivat': true, 'Tyhjän ruudun symboli': 'X', 'Korostukset päällä': 'TRUE', 'Järjestävät seurat:': 'HyMa', 'Isäntäseura': 'FALSE' }
    },
    layoutit: [{ nro: 2, nimi: 'Rata 2', paiva: 1, ohjelma: 'SDD' }, { nro: 1, nimi: 'Rata 1', paiva: 1, ohjelma: 'SSSD' }],
    asemat: [{ nro: 1, layout_nro: 1, maks: 25 }, { nro: 2, layout_nro: 2, maks: 25 }],
    osallistujat: [
      osallistuja('a', 1, 'Aa A', 'Y73', {}), osallistuja('b', 2, 'Bb B', 'Y', {}, { tila: 'PERUTTU' }), osallistuja('c', 3, '3', '', {})
    ],
    aikataulu: [
      { paiva: 1, layout_nro: 1, jarjestys: 2, aika: '09:25', numero: 2, nimi: 'Bb B' },
      { paiva: 1, layout_nro: 1, jarjestys: 1, aika: '09:00', numero: 1, nimi: 'Aa A' },
      { paiva: 1, layout_nro: 1, jarjestys: 3, aika: '09:50', tauko: true, teksti: '' }
    ],
    materiaalit: [{ tyyppi: 'LOGO', url: 'https://x/logo.png' }, { tyyppi: 'OHJE', url: 'https://x/o.pdf' }]
  });
  assert.equal(d.kisa.tyyppi, 'COMPAK');
  assert.deepEqual(d.kisa.paivat, ['2027-05-15']);
  assert.equal(d.kisa.tila, 'RUNNING');
  assert.deepEqual(d.kisa.logot, ['https://x/logo.png']);
  assert.deepEqual(d.radat.map((r) => [r.nro, r.ohjelma, r.asemat.length]), [[1, 'SSSD', 5], [2, 'SDD', 5]]);
  assert.deepEqual(d.asetukset, { tyhjanSymboli: 'X', eiTuomaroivatSarjat: ['Y73'], bibTuomaroivat: true, korostukset: { eiTuomaroivat: ['Y73'], seurat: [] }, highGunPoisSarjoista: true });
  assert.equal(d.osallistujat.length, 2);
  const kortti = compakKortit(d)[0];
  assert.deepEqual(kortti.rivit.filter(Boolean).map((r) => r.nimi || r.teksti), ['Aa A', 'TAUKO']);
  assert.deepEqual(numerolaput(d).map((l) => [l.nro, l.punainenPalkki]), [['1', true]]);
});

test('FITASC-malli: asemien ohjelmat layoutin ohjelmasta, ryhmäaikataulu', () => {
  const d = sovitaKilpailumalli({
    kilpailu: { tyyppi: 'FITASC', alku: '2027-07-03', loppu: '2027-07-04', asetukset: {} },
    layoutit: [{ nro: 1, nimi: 'P1', paiva: 1, ohjelma: '4S+2D, 3S+1D' }, { nro: 2, nimi: 'P2', paiva: 2, ohjelma: '4S+2D, 3S+1D' }],
    asemat: [{ nro: 1, layout_nro: 1, maks: 8 }, { nro: 2, layout_nro: 1, maks: 5 }, { nro: 3, layout_nro: 2, maks: 8 }, { nro: 4, layout_nro: 2, maks: 5 }],
    osallistujat: [osallistuja('a', 1, 'A', 'Y', {}, { ryhma: 1 }), osallistuja('b', 2, 'B', 'Y', {}, { ryhma: 1 })],
    aikataulu: [
      { paiva: 1, layout_nro: 1, jarjestys: 1, aika: '08:00', ryhma: 1, aloitusasema: 2, numero: null },
      { paiva: 2, layout_nro: 2, jarjestys: 1, aika: '08:00', ryhma: 1, aloitusasema: null, numero: null }
    ]
  });
  assert.deepEqual(d.radat[0].asemat.map((a) => [a.nro, a.kiekot, a.ohjelma]), [[1, 8, '4S+2D'], [2, 5, '3S+1D']]);
  assert.equal(d.radat[0].ohjelma, '');
  assert.equal(d.radat[1].paiva, '2027-07-04');
  assert.deepEqual(d.ryhmaAikataulu.map((v) => [v.ryhma, v.rata, v.paiva, v.asema]), [[1, 1, '2027-07-03', 2], [1, 2, '2027-07-04', 1]]);
  assert.deepEqual(d.aikataulu, {});
  const tyot = ryhmaKorttiTyot(d);
  assert.deepEqual(tyot.map((t) => [t.avain, t.ampujat.map((a) => a.nimi).join('')]), [['1-1', 'AB'], ['1-2', 'BA']]);
});

test('tulokset: yhteinen sarja, sarjat, High Gun, joukkueet palkintolistaan', () => {
  const d = sovitaKilpailumalli({
    kilpailu: { asetukset: { OPEN_SARJA: 'OPEN', HIGH_GUN: 1 } },
    layoutit: [{ nro: 1, paiva: 1 }],
    asemat: [{ nro: 1, layout_nro: 1, maks: 25 }],
    osallistujat: [
      osallistuja('a', 1, 'A', 'Y66', { 1: 25 }), osallistuja('b', 2, 'B', 'Y66', { 1: 24 }), osallistuja('c', 3, 'C', 'Y', { 1: 23 }),
      osallistuja('d', 4, 'D', '', { 1: 22 }), osallistuja('e', 5, 'E', 'N', { 1: 0 })
    ],
    joukkueet: [{ id: 'j', nimi: 'J', sarja: '', jasenet: ['a', 'b', 'c'] }]
  });
  assert.deepEqual(d.tulokset.sarjat.map((s) => s.nimi), ['Y (OPEN)', 'Y66', 'N']);
  assert.deepEqual(d.tulokset.highGun.map((r) => r.nimi), ['A']);
  const osiot = palkintolista(d.tulokset, d.asetukset);
  assert.deepEqual(osiot.map((o) => o.otsikko), ['Y joukkue', 'High Gun', 'Y66', 'Y (OPEN)']);
  assert.deepEqual(osiot[2].rivit.map((r) => [r.sija, r.nimi]), [[1, 'B']]);
  assert.deepEqual(osiot[3].rivit.map((r) => r.nimi), ['A', 'B', 'C']);
  assert.deepEqual(osiot[0].rivit[0].jasenet, ['A', 'B', 'C']);
  // Tulosluetteloon layoutien summat ja numero.
  assert.deepEqual(d.tulokset.sarjat[0].ampujat[0].radat, { 1: 25 });
  assert.equal(d.tulokset.sarjat[0].ampujat[0].nro, 1);
});

test('tulokset: tulostilallinen pois ilman aukkoa sijoissa, High Gun yli 3 paikkaa', () => {
  const d = sovitaKilpailumalli({
    kilpailu: { asetukset: { HIGH_GUN: 4 } },
    layoutit: [{ nro: 1, paiva: 1 }],
    asemat: [{ nro: 1, layout_nro: 1, maks: 25 }],
    osallistujat: [
      osallistuja('x', 9, 'DSQ', 'Y66', { 1: 25 }, { tulostila: 'DSQ' }),
      ...['A', 'B', 'C', 'D', 'E', 'F'].map((n, i) => osallistuja(n, i + 1, n, i < 5 ? 'Y66' : 'N', { 1: 24 - i }))
    ]
  });
  assert.deepEqual(d.tulokset.sarjat[0].ampujat.slice(0, 2).map((a) => [a.nimi, a.sija]), [['A', 1], ['B', 2]]);
  const osiot = palkintolista(d.tulokset, d.asetukset);
  assert.deepEqual(osiot.map((o) => o.otsikko), ['High Gun', 'Y66', 'N', 'Y']);
  assert.deepEqual(osiot[0].rivit.map((r) => r.nimi), ['A', 'B', 'C', 'D']);
  assert.deepEqual(osiot[1].rivit.map((r) => [r.sija, r.nimi]), [[1, 'E']]);
});

test('ryhmittäin ammuttu Compak: ryhmäkortti, layout viiteen asemaan', () => {
  const d = sovitaKilpailumalli({
    kilpailu: { tyyppi: 'COMPAK', alku: '2027-12-20', asetukset: { AIKATAULU_MALLI: 'GROUPS' } },
    layoutit: [{ nro: 1, nimi: 'Layout 1', paiva: 1, ohjelma: 'SSSD' }],
    asemat: [{ nro: 1, layout_nro: 1, maks: 25 }],
    osallistujat: [osallistuja('a', 1, 'A', 'Y', {}, { ryhma: 1 })],
    aikataulu: [{ paiva: 1, layout_nro: 1, jarjestys: 1, aika: '10:00', ryhma: 1, numero: null }]
  });
  assert.equal(onRyhmittain(d), true);
  assert.equal(oletusKortti(d.kisa.tyyppi, d.radat, { ryhmittain: onRyhmittain(d) }), 'ryhma');
  assert.equal(radanKiekot(d.radat[0]), 25);
  assert.equal(radanAsemat(d.radat[0])[0].merkit.join(''), 'SSSDD');
  assert.equal(ryhmaKorttiTyot(d).length, 1);
});

test('logonOsoite: Drive proxyn kautta, muut sellaisinaan, muu protokolla pois', () => {
  assert.equal(logonOsoite('https://drive.google.com/uc?id=1'), `/api/logoProxy?url=${encodeURIComponent('https://drive.google.com/uc?id=1')}`);
  assert.equal(logonOsoite('https://x.public.blob.vercel-storage.com/l.png'), 'https://x.public.blob.vercel-storage.com/l.png');
  assert.equal(logonOsoite('javascript:alert(1)'), null);
  assert.equal(logonOsoite(''), null);
});
