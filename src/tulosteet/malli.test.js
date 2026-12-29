import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  linjanSivut,
  ampujaKorttiSivut, compakKiekkoMerkit, compakKortit, kierraAmpujat, kisanPaivat, muodostaRyhmat, numerolaput,
  lyhytPaivavali, numerolapunLogot, numerolapunOtsikko, ohjelmanKiekot, oletusKortti, onRyhmittain, palkintolista, parsiNumerot, radanAsemat, radanKiekot, ruutujaAsemalla,
  ryhmaKorttiTyot, ryhmienKierrokset, aikataulunTuloste, tulosLuettelo
} from './malli.js';
import { demoData, DEMO_NIMET } from './demo.js';
import { lataaTulosteData, sovitaRajapinnasta } from './lataus.js';

test('ohjelmanKiekot: Compak- ja FITASC-ohjelmat kiekoiksi', () => {
  assert.deepEqual(ohjelmanKiekot('SSSD'), ['S', 'S', 'S', 'D', 'D']);
  assert.deepEqual(ohjelmanKiekot('sdd'), ['S', 'D', 'D', 'D', 'D']);
  assert.deepEqual(ohjelmanKiekot('4S+2D'), ['S', 'S', 'S', 'S', 'D', 'D', 'D', 'D']);
  assert.deepEqual(ohjelmanKiekot('2S + 1D'), ['S', 'S', 'D', 'D']);
  assert.deepEqual(ohjelmanKiekot(''), []);
  assert.deepEqual(ohjelmanKiekot('X3'), []);
});

test('compakKiekkoMerkit: ohjelma toistuu viidellä asemalla, väärän pituinen ohjelma ei näy', () => {
  const merkit = compakKiekkoMerkit('SSSSS');
  assert.equal(merkit.length, 25);
  assert.deepEqual(compakKiekkoMerkit('SSD'), []);
  assert.deepEqual(compakKiekkoMerkit(''), []);
});

test('compakKortit: 25 riviä kortilla, tauko mukana, perutut pois, vähintään yksi kortti', () => {
  const jono = Array.from({ length: 30 }, (_, i) => ({ aika: '09:00', nro: i + 1, nimi: `A${i + 1}` }));
  jono.splice(10, 0, { tauko: true, teksti: 'TAUKO' });
  jono.push({ aika: '10:00', nro: 99, nimi: 'Peruttu', peruttu: true });
  const data = { radat: [{ nro: 1, nimi: 'Rata 1', ohjelma: 'SSSD' }, { nro: 2 }], aikataulu: { 1: jono } };
  const kortit = compakKortit(data);
  assert.equal(kortit.length, 3);
  assert.deepEqual(kortit.map((k) => `${k.rata.nro} ${k.kortti}/${k.kortteja}`), ['1 1/2', '1 2/2', '2 1/1']);
  assert.equal(kortit[0].rivit.length, 25);
  assert.equal(kortit[0].rivit[10].tauko, true);
  assert.equal(kortit[1].rivit.filter(Boolean).length, 6);
  assert.ok(!kortit.flatMap((k) => k.rivit).some((r) => r?.nimi === 'Peruttu'));
  assert.equal(kortit[2].rivit.every((r) => r === null), true);
  assert.equal(compakKortit(data, { radat: [2] }).length, 1);
});

test('muodostaRyhmat: numerojärjestys, perutut ja ryhmättömät pois', () => {
  const ryhmat = muodostaRyhmat([
    { nro: 3, nimi: 'C', ryhma: 2 }, { nro: 1, nimi: 'A', ryhma: '1' }, { nro: 2, nimi: 'B', ryhma: 1 },
    { nro: 4, nimi: 'D', ryhma: 1, peruttu: true }, { nro: 5, nimi: 'E', ryhma: '' }
  ]);
  assert.deepEqual(ryhmat.map((r) => [r.ryhma, r.ampujat.map((a) => a.nimi)]), [[1, ['A', 'B']], [2, ['C']]]);
});

test('kierraAmpujat kuten ScoreCardFill.rotateShooters', () => {
  assert.deepEqual(kierraAmpujat([1, 2, 3], 1), [2, 3, 1]);
  assert.deepEqual(kierraAmpujat([1, 2, 3], 4), [2, 3, 1]);
  assert.deepEqual(kierraAmpujat([], 2), []);
});

test('ryhmienKierrokset: layoutien järjestys päivän ja ajan mukaan', () => {
  const k = ryhmienKierrokset([
    { ryhma: 1, rata: 2, paiva: '2027-01-01', aika: '9:00' },
    { ryhma: 1, rata: 1, paiva: '2027-01-01', aika: '10:30' },
    { ryhma: 1, rata: 3, paiva: '2027-01-02', aika: '08:00' }
  ]);
  assert.deepEqual(k, { 1: { 2: 0, 1: 1, 3: 2 } });
});

test('radanAsemat: kiekot ja FITASC-ohjelman merkit, alku kierroksella', () => {
  const rata = { asemat: [{ nro: 1, ohjelma: '4S+2D' }, { nro: 2, kiekot: 6 }, { nro: 3, kiekot: 3, ohjelma: '1S+1D' }] };
  const asemat = radanAsemat(rata);
  assert.deepEqual(asemat.map((a) => [a.nro, a.kiekot, a.alku, a.merkit.length]), [[1, 8, 0, 8], [2, 6, 8, 0], [3, 3, 14, 3]]);
  assert.equal(radanKiekot(rata), 17);
  assert.equal(ruutujaAsemalla(rata), 8);
});

test('ryhmaKorttiTyot: järjestykset ja ampujien kierto layoutilla', () => {
  const data = {
    radat: [{ nro: 1, paiva: 'la' }, { nro: 2, paiva: 'la' }, { nro: 3, paiva: 'su' }],
    osallistujat: [
      { nro: 1, nimi: 'A', ryhma: 1 }, { nro: 2, nimi: 'B', ryhma: 1 }, { nro: 3, nimi: 'C', ryhma: 2 }
    ],
    ryhmaAikataulu: [
      { ryhma: 1, rata: 1, paiva: 'la', aika: '9:00' }, { ryhma: 1, rata: 2, paiva: 'la', aika: '10:00' },
      { ryhma: 2, rata: 2, paiva: 'la', aika: '9:00', asema: 4 }, { ryhma: 2, rata: 1, paiva: 'la', aika: '10:00' }
    ]
  };
  const paiva = ryhmaKorttiTyot(data);
  assert.deepEqual(paiva.map((t) => t.avain), ['1-1', '1-2', '2-1', '2-2', '1-3', '2-3']);
  assert.deepEqual(ryhmaKorttiTyot(data, { jarjestys: 'layout' }).map((t) => t.avain), ['1-1', '2-1', '1-2', '2-2', '1-3', '2-3']);
  assert.deepEqual(ryhmaKorttiTyot(data, { jarjestys: 'ryhma' }).map((t) => t.avain), ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3']);
  assert.deepEqual(paiva.find((t) => t.avain === '1-2').ampujat.map((a) => a.nimi), ['B', 'A']);
  assert.equal(paiva.find((t) => t.avain === '2-2').vuoro.asema, 4);
  assert.deepEqual(ryhmaKorttiTyot(data, { radat: [3], ryhmat: [2] }).map((t) => t.avain), ['2-3']);
});

test('ampujaKorttiSivut: kuusi korttia sivulla, isompi ryhmä jatkuu', () => {
  const data = {
    radat: [{ nro: 1, asemat: [{ nro: 1, kiekot: 8 }] }],
    osallistujat: Array.from({ length: 8 }, (_, i) => ({ nro: i + 1, nimi: `A${i}`, ryhma: 1 }))
  };
  const sivut = ampujaKorttiSivut(data);
  assert.deepEqual(sivut.map((s) => [s.sivu, s.sivuja, s.ampujat.length]), [[1, 2, 6], [2, 2, 2]]);
});

test('numerolaput: järjestys, rajaukset ja punainen palkki ei-tuomaroiville', () => {
  const data = {
    osallistujat: [
      { nro: 2, nimi: 'B', sarja: 'Y73' }, { nro: 1, nimi: 'A', sarja: 'Y' }, { nro: 3, nimi: 'C', sarja: 'y73', peruttu: true },
      { nro: '', nimi: 'Ei numeroa', sarja: 'Y' }
    ],
    asetukset: { eiTuomaroivatSarjat: ['y73'], bibTuomaroivat: true }
  };
  assert.deepEqual(numerolaput(data).map((l) => [l.nro, l.punainenPalkki]), [['1', false], ['2', true]]);
  assert.deepEqual(numerolaput({ ...data, asetukset: { eiTuomaroivatSarjat: ['Y73'] } }).map((l) => l.punainenPalkki), [false, false]);
  assert.deepEqual(numerolaput(data, { nrot: [2] }).map((l) => l.nro), ['2']);
  assert.deepEqual(numerolaput(data, { sarjat: ['Y'] }).map((l) => l.nro), ['1']);
});

test('parsiNumerot', () => {
  assert.equal(parsiNumerot(''), null);
  assert.deepEqual(parsiNumerot('1-3, 7;9 5-4'), [1, 2, 3, 7, 9, 4, 5]);
  assert.equal(parsiNumerot('abc'), null);
});

test('palkintolista: PrizeModulen järjestys, tasasijat, tyhjä sija, tulos 0 pois', () => {
  const a = (sija, nimi) => ({ sija, nimi, tulos: 100 - sija });
  const osiot = palkintolista({
    sarjat: [
      { nimi: 'Y (OPEN)', ampujat: [a(1, 'Y1'), a(2, 'Y2'), a(3, 'Y3'), a(3, 'Y3b'), a(5, 'Y5')] },
      { nimi: 'A', ampujat: [a(1, 'A1')] },
      { nimi: 'N', ampujat: [a(1, 'N1'), { sija: 2, nimi: 'nolla', tulos: 0 }] },
      { nimi: 'Y66', ampujat: [{ sija: '', laskettuSija: '1', nimi: 'S1', tulos: 80 }, { laskettuSija: '', nimi: 'eiTulosta' }] },
      { nimi: 'Y20', ampujat: [] }
    ],
    joukkueet: [{ sarja: 'Y', joukkueet: [{ sija: 4, nimi: 'T4' }, { sija: 1, nimi: 'T1' }] }, { sarja: 'N', joukkueet: [{ sija: 1, nimi: 'NT' }] }]
  });
  assert.deepEqual(osiot.map((o) => o.otsikko), ['N joukkue', 'Y joukkue', 'Y66', 'N', 'Y (OPEN)', 'A']);
  assert.deepEqual(osiot[4].rivit.map((r) => r.nimi), ['Y1', 'Y2', 'Y3', 'Y3b']);
  assert.deepEqual(osiot[2].rivit.map((r) => r.nimi), ['S1']);
  assert.deepEqual(osiot[3].rivit.map((r) => r.nimi), ['N1']);
  assert.deepEqual(osiot[1].rivit.map((r) => r.nimi), ['T1']);
  assert.deepEqual(palkintolista(null), []);
});

test('palkintolista: High Gun -voittajat pois sarjoista (ei yhteisestä), seuraava nousee', () => {
  const r = (sija, nimi, seura = 'S') => ({ sija, nimi, seura, tulos: 100 - sija });
  const tulokset = {
    highGun: [r(1, 'Paras')],
    sarjat: [
      { nimi: 'Y', ampujat: [r(1, 'Paras'), r(2, 'B')] },
      { nimi: 'Y66', ampujat: [r(1, 'Paras'), r(2, 'C'), r(2, 'D'), r(4, 'E'), r(5, 'F')] }
    ]
  };
  const osiot = palkintolista(tulokset);
  assert.deepEqual(osiot.map((o) => o.otsikko), ['High Gun', 'Y66', 'Y']);
  assert.deepEqual(osiot[1].rivit.map((x) => [x.sija, x.nimi]), [[1, 'C'], [1, 'D'], [3, 'E']]);
  assert.deepEqual(osiot[2].rivit.map((x) => x.nimi), ['Paras', 'B']);
  assert.deepEqual(palkintolista(tulokset, { highGunPoisSarjoista: false })[1].rivit.map((x) => x.nimi), ['Paras', 'C', 'D']);
});

test('compakKortit: osallistujan peruutus poistaa aikataulun rivin', () => {
  const data = {
    radat: [{ nro: 1 }],
    aikataulu: { 1: [{ aika: '9:00', nro: 1, nimi: 'A' }, { aika: '9:00', nro: 12, nimi: 'B' }] },
    osallistujat: [{ nro: 12, nimi: 'B', peruttu: true }]
  };
  assert.deepEqual(compakKortit(data)[0].rivit.filter(Boolean).map((x) => x.nimi), ['A']);
});

test('kisanPaivat ja oletusKortti', () => {
  assert.equal(kisanPaivat({ paivat: ['2027-05-15'] }), '15.5.2027');
  assert.equal(kisanPaivat({ paivat: ['2027-05-15', '2027-05-16'] }), '15.5.2027 – 16.5.2027');
  assert.equal(oletusKortti('COMPAK'), 'compak');
  assert.equal(oletusKortti('FITASC'), 'ryhma');
  assert.equal(oletusKortti('ESP'), 'ampuja');
  assert.equal(oletusKortti('SPORTING', [{ asemat: [{ kiekot: 25 }] }]), 'ryhma');
  assert.equal(oletusKortti('SPORTING', [{ asemat: [{ kiekot: 20 }, { kiekot: 20 }] }]), 'ampuja');
});

test('demo-data tuottaa jokaisen tulosteen', () => {
  for (const nimi of DEMO_NIMET) {
    const d = demoData(nimi);
    assert.ok(numerolaput(d).length > 0, nimi);
    assert.ok(palkintolista(d.tulokset).length > 0, nimi);
    const kortti = oletusKortti(d.kisa.tyyppi, d.radat, { ryhmittain: onRyhmittain(d) });
    const sivuja = kortti === 'compak' ? compakKortit(d).length : kortti === 'ampuja' ? ampujaKorttiSivut(d).length : ryhmaKorttiTyot(d).length;
    assert.ok(sivuja > 0, nimi);
  }
  assert.equal(oletusKortti('SPORTING', demoData('sporting').radat), 'ampuja');
});

test('lataaTulosteData: demo ilman kisaa, rajapinta kisalle', async () => {
  assert.equal((await lataaTulosteData({ demo: 'esp' })).kisa.tyyppi, 'ESP');
  const kutsut = [];
  const fetchFn = async (url) => { kutsut.push(url); return { ok: true, json: async () => ({ kilpailu: { nimi: 'K' } }) }; };
  const d = await lataaTulosteData({ kisa: 'a b' }, { fetchFn });
  assert.equal(kutsut[0], '/api/hallinta?toiminto=kisa&id=a%20b');
  assert.equal(d.kisa.nimi, 'K');
  assert.deepEqual(d.radat, []);
  await assert.rejects(lataaTulosteData({ kisa: 'x' }, { fetchFn: async () => ({ ok: false, status: 404 }) }), /404/);
  await assert.rejects(lataaTulosteData({ kisa: 'x' }, { fetchFn: async () => ({ ok: false, status: 401 }) }), /Kirjaudu/);
  assert.deepEqual(sovitaRajapinnasta(null).tulokset, { sarjat: [], joukkueet: [], highGun: [], tulostilat: [] });
});

test('numerolapun otsikko ja logot kuten mallilapussa', () => {
  assert.equal(lyhytPaivavali(['2026-09-05', '2026-09-06']), '5-6.9.2026');
  assert.equal(lyhytPaivavali(['2026-09-30', '2026-10-01']), '30.9.-1.10.2026');
  assert.equal(lyhytPaivavali(['2026-09-05']), '5.9.2026');
  assert.equal(numerolapunOtsikko({ nimi: 'ESP 200k', paivat: ['2026-09-05', '2026-09-06'], jarjestaja: 'NoSA' }), 'ESP 200k 5-6.9.2026 - NoSA');
  assert.equal(numerolapunOtsikko({ nimi: 'Kisa 5.9.2026', paivat: ['2026-09-05'] }), 'Kisa 5.9.2026');
  assert.deepEqual(numerolapunLogot(['a', 'b', 'c']), { vasen: 'a', oikea: null, ala: ['b', 'c'] });
  assert.deepEqual(numerolapunLogot(['a', 'b', 'c', 'd', 'e']), { vasen: 'a', oikea: 'b', ala: ['c', 'd', 'e'] });
  assert.deepEqual(numerolapunLogot(null), { vasen: null, oikea: null, ala: [] });
});

test('aikataulunTuloste: Compak-linja päivittäin, ryhmäaikataulu ja ryhmien ampujat', () => {
  const osallistujat = [
    { nro: 1, nimi: 'A', sarja: 'Y', seura: 'S1', ryhma: 1 }, { nro: 2, nimi: 'B', sarja: 'N', seura: 'S2', ryhma: 1 },
    { nro: 3, nimi: 'C', sarja: 'Y', seura: 'S1', ryhma: 2, peruttu: true }
  ];
  const radat = [{ nro: 1, nimi: 'Rata 1', paiva: '2027-05-15' }, { nro: 2, nimi: 'Rata 2', paiva: '2027-05-16' }];
  const linja = aikataulunTuloste({ radat, osallistujat, ryhmaAikataulu: [], aikataulu: {
    1: [{ aika: '9.00', nro: 1, nimi: 'A' }, { tauko: true, aika: '9.30', teksti: 'TAUKO' }, { aika: '9.40', nro: 3, nimi: 'C' }, { aika: '9.43', nro: 4 }, { aika: '9.46', nro: 5, nimi: 'Poistettu' }],
    2: [{ aika: '9.00', nro: 2, nimi: 'B' }]
  } });
  assert.equal(linja.tyyppi, 'linja');
  assert.deepEqual(linja.paivat.map((p) => [p.paiva, p.radat.map((r) => r.nimi)]), [['2027-05-15', ['Rata 1']], ['2027-05-16', ['Rata 2']]]);
  // Peruttu (3), vapaa (4) ja poistetun ampujan numero (5) näkyvät tyhjinä paikkoina.
  assert.deepEqual(linja.paivat[0].radat[0].rivit, [
    { aika: '9.00', nro: 1, nimi: 'A', sarja: 'Y', seura: 'S1' }, { tauko: true, aika: '9.30', teksti: 'TAUKO' },
    { aika: '9.40', nro: 3, nimi: '', sarja: '', seura: '' }, { aika: '9.43', nro: 4, nimi: '', sarja: '', seura: '' },
    { aika: '9.46', nro: 5, nimi: '', sarja: '', seura: '' }
  ]);
  const ryhmat = aikataulunTuloste({ radat, osallistujat, aikataulu: {}, ryhmaAikataulu: [
    { ryhma: 1, rata: 1, paiva: '2027-05-15', aika: '10.00', asema: 1 }, { ryhma: 2, rata: 1, paiva: '2027-05-15', aika: '9.00', asema: 3 }
  ] });
  assert.equal(ryhmat.tyyppi, 'ryhmat');
  assert.deepEqual(ryhmat.paivat[0].ajat, [{ aika: '9.00', solut: { 1: 'Ryhmä 2 · asema 3' } }, { aika: '10.00', solut: { 1: 'Ryhmä 1' } }]);
  assert.deepEqual(ryhmat.ryhmat.map((r) => [r.ryhma, r.ampujat.map((a) => a.nimi)]), [[1, ['A', 'B']]]);
  assert.equal(aikataulunTuloste({ radat, osallistujat, aikataulu: {}, ryhmaAikataulu: [] }), null);
});

test('tulosLuettelo: yhteinen sarja ensin, sitten sarjat, joukkueet ja tulostilat', () => {
  const r = (nimi) => ({ sija: 1, nimi, tulos: 90 });
  const osiot = tulosLuettelo({
    sarjat: [{ nimi: 'N', ampujat: [r('B')] }, { nimi: 'Y', ampujat: [r('A'), r('B')] }, { nimi: 'Y56', ampujat: [r('A')] }, { nimi: 'Y20', ampujat: [] }],
    joukkueet: [{ sarja: 'Y', joukkueet: [{ sija: 1, nimi: 'J', tulos: 270, jasenet: [] }] }],
    tulostilat: [{ nimi: 'C', tulostila: 'DNF' }]
  });
  assert.deepEqual(osiot.map((o) => [o.otsikko, o.tyyppi]), [['Y', 'yksilo'], ['Y56', 'yksilo'], ['N', 'yksilo'], ['Y joukkue', 'joukkue'], ['Ei tulosta', 'tila']]);
});

test('linjanSivut: neljä rataa sivulla, rivit kiinteinä paloina, päivä jatkuu seuraavalle sivulle', () => {
  const rata = (nro, n) => ({ nro, nimi: `Rata ${nro}`, rivit: Array.from({ length: n }, (_, i) => ({ aika: '9.00', nro: i + 1, nimi: `A${i}` })) });
  const sivut = linjanSivut([{ paiva: 1, radat: [rata(1, 70), rata(2, 40), rata(3, 10), rata(4, 5), rata(5, 3)] }], true);
  assert.deepEqual(sivut.map((s) => [s.radat.map((r) => r.nro).join(','), s.radat[0].rivit.length, s.jatkuu]),
    [['1,2,3,4', 22, false], ['1,2,3,4', 27, true], ['1,2,3,4', 21, true], ['5', 3, false]]);
  assert.equal(sivut[1].radat[1].rivit.length, 18);
  assert.equal(linjanSivut([{ paiva: 1, radat: [rata(1, 60)] }], false).length, 2);
});

test('aikataulunTuloste: korostukset asetuksista ja aloitustuomari', () => {
  const t = aikataulunTuloste({
    radat: [{ nro: 1, nimi: 'Rata 1', paiva: '2027-05-15' }],
    osallistujat: [
      { nro: 1, nimi: 'A', sarja: 'Y73', seura: 'HyMa' },
      { nro: 2, nimi: 'B', sarja: 'Y', seura: 'HyMa' },
      { nro: 3, nimi: 'C', sarja: 'Y', seura: 'Muu' },
      { nro: 4, nimi: 'D', sarja: 'Y73', seura: 'Muu' }
    ],
    aikataulu: { 1: [{ aika: '9.00', nro: 1 }, { aika: '9.00', nro: 2 }, { aika: '9.00', nro: 3 }, { aika: '9.25', nro: 4, tuomari: true }] },
    asetukset: { korostukset: { eiTuomaroivat: ['Y73'], seurat: ['HyMa'] } }
  });
  assert.deepEqual(t.paivat[0].radat[0].rivit.map((r) => r.korostus), ['ei-tuomaroiva', 'jarjestava', undefined, 'tuomari']);
});
