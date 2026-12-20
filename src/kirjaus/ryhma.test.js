import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aloitusAsema, aloitusLayout, asemaJarjestys, asemanSiirto, asemanVali, asemaKuitattu, kuittaaAsema, kohdanOsa, pisteet, pisteKiekolle, seuraavaAsema, kierrata, korttiAvain, kuittaa, kuittaaKorjatutKierrokset, lahettamattomat,
  layoutHyvaksytty, layoutJarjestys, napinToimenpide, layoutinTila, merkitOf, merkitse, muunLayoutinLahetettavat, muunLayoutinOhitus, muunLayoutinVastaus, otaTaydennykset, peru, seuraavaAmpuja, seuraavaKohta, sovitaPituudet, yhdistaPalvelimelta,
  asemaKesken, laitteenPoistetut, paivitaPoistetut, palautaPalvelimelta, palautetutKiekot, sovellaPoistetut
} from './ryhma.js';

const L1 = { nro: 1, nimi: 'Metsä', asemat: [{ sarake: 1, id: '1', kohteita: 2 }, { sarake: 2, id: '2', kohteita: 3 }], kohteita: 5 };
const L2 = { nro: 2, nimi: 'Järvi', asemat: [{ sarake: 3, id: '3', kohteita: 5 }], kohteita: 5, kierros: 0 };
const AMPUJAT = [{ nro: 4, nimi: 'Dahl D' }, { nro: 5, nimi: 'Fors F' }];
const tila = (kortit = {}) => ({ kortit, historia: [] });
// Ampuja hyväksyy kaikki layoutin asemat.
const hyvaksyKaikki = (kortit, layout, nro, nyt) => layout.asemat.reduce((k, _, a) => kuittaaAsema(k, layout, nro, a, nyt), kortit);

test('asemien välit, järjestys ja aloitus', () => {
  assert.deepEqual(asemanVali(L1, 1), { alku: 2, loppu: 5 });
  assert.deepEqual(layoutJarjestys([{ ...L1, kierros: 1 }, L2, { nro: 3, kohteita: 1, asemat: [] }]).map((l) => l.nro), [2, 1, 3]);
  let t = tila();
  for (const nro of [4, 5]) for (let i = 0; i < 2; i++) t = merkitse(t, L1, { nro, i }, 'X', 10 + i);
  assert.equal(aloitusAsema(L1, AMPUJAT, t.kortit), 0, 'ammuttu asema odottaa hyväksyntää');
  for (const nro of [4, 5]) t = { ...t, kortit: kuittaaAsema(t.kortit, L1, nro, 0, 20) };
  assert.equal(aloitusAsema(L1, AMPUJAT, t.kortit), 1);
  assert.equal(aloitusLayout([L1, L2], AMPUJAT, t.kortit).nro, 1);
});

test('kirjaus etenee ampuja kerrallaan aseman loppuun, valittu ampuja ensin', () => {
  let t = tila();
  assert.deepEqual(seuraavaKohta(L1, 0, AMPUJAT, t.kortit), { nro: 4, i: 0 });
  t = merkitse(t, L1, { nro: 4, i: 0 }, 'X', 1);
  t = merkitse(t, L1, { nro: 4, i: 1 }, 'O', 2);
  assert.deepEqual(seuraavaKohta(L1, 0, AMPUJAT, t.kortit), { nro: 5, i: 0 });
  assert.deepEqual(seuraavaKohta(L1, 1, AMPUJAT, t.kortit, 5), { nro: 5, i: 2 });
  assert.equal(seuraavaKohta(L1, 0, AMPUJAT, t.kortit, null, [5]), null, 'keskeyttänyt ohitetaan');
  assert.equal(seuraavaAmpuja(L1, 1, AMPUJAT, t.kortit, 4), 5);
  assert.equal(merkitOf(t.kortit, L1, 4), 'XO---');
  assert.equal(t.historia.length, 2);
});

test('asemalähtö: puhelin avautuu lähtöasemalta, järjestys kiertää ja aloittaja siirtyy siitä lukien', () => {
  const L3 = {
    nro: 3, nimi: 'Pelto', kohteita: 6, kierros: 1, alkuasema: '3',
    asemat: [1, 2, 3].map((k) => ({ sarake: k, id: String(k), kohteita: 2 }))
  };
  assert.deepEqual(asemaJarjestys(L3), [2, 0, 1]);
  assert.deepEqual(asemaJarjestys({ ...L3, alkuasema: '9' }), [0, 1, 2], 'tuntematon lähtöasema: alusta');
  assert.deepEqual([2, 0, 1].map((a) => asemanSiirto(L3, a)), [1, 2, 3]);
  let t = tila();
  assert.equal(aloitusAsema(L3, AMPUJAT, t.kortit), 2);
  for (const nro of [4, 5]) for (const i of [4, 5]) t = merkitse(t, L3, { nro, i }, 'X', 1);
  assert.equal(aloitusAsema(L3, AMPUJAT, t.kortit), 2, 'hyväksymättä');
  for (const nro of [4, 5]) t = { ...t, kortit: kuittaaAsema(t.kortit, L3, nro, 2, 2) };
  assert.equal(aloitusAsema(L3, AMPUJAT, t.kortit), 0);
  assert.equal(seuraavaAsema(L3, 2, AMPUJAT, t.kortit), 0);
  for (const nro of [4, 5]) for (const i of [0, 1, 2, 3]) t = merkitse(t, L3, { nro, i }, 'X', 2);
  for (const nro of [4, 5]) for (const a of [0, 1]) t = { ...t, kortit: kuittaaAsema(t.kortit, L3, nro, a, 3) };
  assert.equal(t.kortit[korttiAvain(3, 4)].hyvaksytty, 3, 'kaikki asemat hyväksytty: kortti hyväksytty');
  assert.equal(seuraavaAsema(L3, 1, AMPUJAT, t.kortit), null);
  assert.equal(aloitusAsema(L3, AMPUJAT, t.kortit), 1, 'valmis layout: viimeinen ammuttu asema');
});

test('FITASC: ohjelman pisteet asemina, sinkut ensin ja tuplissa järjestys siirtyy yhdellä', () => {
  const F = {
    nro: 1, nimi: 'A', kohteita: 11, kierros: 0,
    asemat: [{ sarake: 1, id: '1', kohteita: 11 }],
    ohjelma: [{ sinkut: 2, tuplat: 1 }, { sinkut: 1, tuplat: 2 }, { sinkut: 0, tuplat: 1 }]
  };
  assert.deepEqual(pisteet(F).map((p) => [p.id, p.alku, p.loppu, p.osat.map((o) => `${o.nimi}${o.alku}-${o.loppu}/${o.siirto}`)]), [
    ['1', 0, 4, ['sinkut0-2/0', 'tuplat2-4/1']],
    ['2', 4, 9, ['sinkut4-5/0', 'tuplat5-9/1']],
    ['3', 9, 11, ['tuplat9-11/0']]
  ]);
  assert.equal(pisteet({ ...F, kohteita: 12 }).length, 1, 'kiekot eivät täsmää: taulukon asema');
  assert.deepEqual([0, 3, 4, 10].map((i) => pisteKiekolle(F, i)), [0, 0, 1, 2]);
  assert.equal(kohdanOsa(F, 0, 3).nimi, 'tuplat');
  const kolme = [{ nro: 1 }, { nro: 2 }, { nro: 3 }];
  let t = tila();
  // Sinkut: 1, 2, 3 kukin omansa loppuun.
  const ammu = (odotettu) => {
    const k = seuraavaKohta(F, 0, kolme, t.kortit);
    assert.equal(k.nro, odotettu);
    t = merkitse(t, F, k, 'X', 1);
  };
  for (const nro of [1, 1, 2, 2, 3, 3]) ammu(nro);
  // Tuplat: 2, 3, 1.
  for (const nro of [2, 2, 3, 3, 1, 1]) ammu(nro);
  assert.equal(seuraavaKohta(F, 0, kolme, t.kortit), null);
  // Seuraava piste: aloittaja siirtyy yhdellä (asemanSiirto), sinkut 2, 3, 1.
  const vuoro = kierrata(kolme, asemanSiirto(F, 1));
  assert.equal(seuraavaKohta(F, 1, vuoro, t.kortit).nro, 2);
  assert.equal(seuraavaAmpuja(F, 1, vuoro, t.kortit, 2), 3);
  // Valittu ampuja ensin, vaikka hänen tyhjänsä ovat tuplissa ja muilla on sinkkuja.
  let u = tila();
  for (const i of [0, 1]) u = merkitse(u, F, { nro: 1, i }, 'X', 1);
  assert.deepEqual(seuraavaKohta(F, 0, kolme, u.kortit, 1), { nro: 1, i: 2 });
  assert.deepEqual(seuraavaKohta(F, 0, kolme, u.kortit), { nro: 2, i: 0 });
  // Keskeyttänyt (1): sinkut 2, 3 ja tuplat 3, 2.
  let v = tila();
  for (const nro of [2, 3]) for (const i of [0, 1]) v = merkitse(v, F, { nro, i }, 'X', 1);
  assert.equal(seuraavaKohta(F, 0, kolme, v.kortit, null, [1]).nro, 3);
  assert.equal(aloitusAsema(F, kolme, v.kortit, [1]), 0);
  for (const nro of [2, 3]) for (const i of [2, 3]) v = merkitse(v, F, { nro, i }, 'X', 2);
  for (const nro of [2, 3]) v = { ...v, kortit: kuittaaAsema(v.kortit, F, nro, 0, 3) };
  assert.equal(aloitusAsema(F, kolme, v.kortit, [1]), 1, 'keskeyttäneen tyhjiä ja hyväksyntää ei odoteta');
});

test('peru palauttaa edellisen merkin; muutos poistaa hyväksynnän', () => {
  let t = tila();
  for (let i = 0; i < 5; i++) t = merkitse(t, L1, { nro: 4, i }, 'X', i + 1);
  const ekaAsema = kuittaaAsema(t.kortit, L1, 4, 0, 50);
  assert.equal(ekaAsema[korttiAvain(1, 4)].hyvaksytty, null, 'yksi asema ei hyväksy koko korttia');
  assert.deepEqual(ekaAsema[korttiAvain(1, 4)].kuitatut, ['1']);
  const hyv = kuittaaAsema(ekaAsema, L1, 4, 1, 100);
  assert.equal(hyv[korttiAvain(1, 4)].hyvaksytty, 100);
  assert.equal(kuittaaAsema(t.kortit, L1, 5, 0, 100), t.kortit, 'vajaata asemaa ei hyväksytä');
  const p = peru({ kortit: hyv, historia: t.historia }, [L1]);
  assert.equal(merkitOf(p.kortit, L1, 4), 'XXXX-');
  assert.equal(p.kortit[korttiAvain(1, 4)].hyvaksytty, null);
  // Muutos asemalla 2 poistaa vain sen hyväksynnän.
  assert.deepEqual(p.kortit[korttiAvain(1, 4)].kuitatut, ['1']);
  assert.ok(asemaKuitattu(p.kortit, L1, 4, 0));
  assert.ok(!asemaKuitattu(p.kortit, L1, 4, 1));
  // Taulukosta saatu hyväksytty kortti ilman asemia kattaa kaikki asemat.
  assert.ok(asemaKuitattu({ [korttiAvain(1, 4)]: { merkit: 'XXXXX', hyvaksytty: true } }, L1, 4, 1));
  assert.deepEqual(lahettamattomat(hyv, 60, [L1])[0].kuitatut, ['1', '2']);
  assert.deepEqual(yhdistaPalvelimelta({}, [{ layout: 1, nro: 4, merkit: 'XXXXX', versio: 9, kuitatut: ['2'], hyvaksytty: false }])[korttiAvain(1, 4)].kuitatut, ['2']);
  assert.deepEqual(p.kohta, { layout: 1, nro: 4, i: 4, ennen: '-' });
  assert.deepEqual(layoutinTila(L1, AMPUJAT, hyv), { valmiit: 1, hyvaksytyt: 1, ampujia: 2 });
});

test('lähetys, kuittaus, hylätty ja palvelimen kortit', () => {
  let t = tila();
  t = merkitse(t, L1, { nro: 4, i: 0 }, 'X', 50);
  t = merkitse(t, L2, { nro: 9, i: 0 }, 'O', 60);
  const lahetetyt = lahettamattomat(t.kortit);
  assert.deepEqual(lahetetyt, [{ layout: 1, nro: 4, merkit: 'X----', versio: 50, tapahtumat: '' }, { layout: 2, nro: 9, merkit: 'O----', versio: 60, tapahtumat: '' }]);
  const k = kuittaa(t.kortit, lahetetyt, { tallennetut: [{ layout: 1, nro: 4 }], hylatyt: [{ layout: 2, nro: 9, syy: 'ryhma' }],
    uudemmat: [{ layout: 2, nro: 5, merkit: 'XXXXX', versio: 70, hyvaksytty: true }] });
  assert.deepEqual(lahettamattomat(k), []);
  assert.equal(k[korttiAvain(2, 5)].hyvaksytty, true);
  // Avaus: taulukosta puuttuva lähetetty kortti lähetetään uudelleen.
  const avattu = yhdistaPalvelimelta(k, [{ layout: 2, nro: 5, merkit: 'XXXXX', versio: 70, hyvaksytty: true }], { kaikki: true });
  assert.deepEqual(lahettamattomat(avattu).map((x) => x.nro), [4]);
});

test('kiekkomäärän muutos ja korvatun puhelimen täydennykset', () => {
  let t = tila();
  t = merkitse(t, L1, { nro: 4, i: 0 }, 'X', 5);
  const lyhyt = { ...L1, kohteita: 4 };
  const sovitettu = sovitaPituudet(t.kortit, [lyhyt], [], 10);
  assert.equal(sovitettu[korttiAvain(1, 4)].merkit, 'X---');
  const tayd = otaTaydennykset(t.kortit, { '1:4': 'OOXXX', '1:5': 'XX---', '7:1': 'X' }, [L1], {}, 20);
  assert.equal(merkitOf(tayd.kortit, L1, 4), 'XOXXX', 'oma merkintä säilyy');
  assert.equal(merkitOf(tayd.kortit, L1, 5), 'XX---');
  assert.equal(tayd.taytetyt, 2);
  const uudelleen = otaTaydennykset(tayd.kortit, { '1:4': 'OOXXX' }, [L1], tayd.sovelletut, 30);
  assert.equal(uudelleen.taytetyt, 0);
});

test('kierrätys, kiekon asema ja keskeyttäneet layoutin hyväksynnässä', () => {
  const kolme = [{ nro: 1 }, { nro: 2 }, { nro: 3 }];
  assert.deepEqual(kierrata(kolme, 0).map((a) => a.nro), [1, 2, 3]);
  assert.deepEqual(kierrata(kolme, 1).map((a) => a.nro), [2, 3, 1]);
  assert.deepEqual(kierrata(kolme, 4).map((a) => a.nro), [2, 3, 1]);
  assert.deepEqual(kierrata(kolme, undefined).map((a) => a.nro), [1, 2, 3]);
  assert.deepEqual([0, 1, 2, 4].map((i) => pisteKiekolle(L1, i)), [0, 0, 1, 1]);

  // Ampuja 5 keskeytti: layout on hyväksytty, kun ampuja 4 hyväksyy.
  let t = tila();
  for (let i = 0; i < 5; i++) t = merkitse(t, L1, { nro: 4, i }, 'X', 10);
  const kortit = hyvaksyKaikki(t.kortit, L1, 4, Date.UTC(2026, 0, 1));
  assert.equal(layoutHyvaksytty(L1, AMPUJAT, kortit), false);
  assert.equal(layoutHyvaksytty(L1, AMPUJAT, kortit, [5]), true);
  assert.deepEqual(layoutinTila(L1, AMPUJAT, kortit, [5]), { valmiit: 1, hyvaksytyt: 1, ampujia: 1 });
  assert.equal(aloitusLayout([L1, L2], AMPUJAT, kortit, [5]).nro, 2);
});

test('asemajako: lähtee kortin mukana, muutos sovitetaan asema kerrallaan, poistettu layout hylätään', () => {
  let t = tila();
  'XOXXO'.split('').forEach((m, i) => { t = merkitse(t, L1, { nro: 4, i }, m, 10 + i); });
  assert.equal(lahettamattomat(t.kortit, 60, [L1])[0].jako, '2,3');
  assert.equal(lahettamattomat(t.kortit)[0].jako, undefined);

  // Kiekko siirtyy asemalta 2 asemalle 1 (2,3 → 3,2): aseman 1 merkinnät pysyvät asemalla 1.
  const uusi = { ...L1, asemat: [{ sarake: 1, id: '1', kohteita: 3 }, { sarake: 2, id: '2', kohteita: 2 }] };
  const sovitettu = sovitaPituudet(t.kortit, [uusi], [L1], 100);
  assert.equal(sovitettu[korttiAvain(1, 4)].merkit, 'XO-XX');
  assert.equal(sovitettu[korttiAvain(1, 4)].lahetetty, false);
  assert.equal(sovitaPituudet(sovitettu, [uusi], [uusi], 200), sovitettu, 'sama jako: ei muutosta');

  const lahetetyt = lahettamattomat(t.kortit);
  const kuitattu = kuittaa(t.kortit, lahetetyt, { hylatyt: [{ layout: 1, nro: 4, syy: 'layout' }] });
  assert.equal(kuitattu[korttiAvain(1, 4)].hylatty, true);
  assert.deepEqual(lahettamattomat(kuitattu), []);
});

test('toimintahäiriö ja varoitus ryhmäkortilla: toistuva varoitus nollaa kiekon ja poistaa aseman hyväksynnän', async () => {
  const { hairio, varoitus, tapahtumatOf } = await import('./ryhma.js');
  let t = tila();
  t = hairio(t, L1, { nro: 4, i: 0 }, 1, 1);
  assert.equal(merkitOf(t.kortit, L1, 4)[0], '-', 'häiriö: kiekko uusitaan');
  t = hairio(t, L1, { nro: 4, i: 0 }, 1, 2);
  assert.equal(merkitOf(t.kortit, L1, 4)[0], 'O', 'raja ylitetty: nolla');
  assert.equal(tapahtumatOf(t.kortit, L1, 4), 'H1; N1');
  t = merkitse(t, L1, { nro: 4, i: 1 }, 'X', 3);
  t = { ...t, kortit: kuittaaAsema(t.kortit, L1, 4, 0, 4) };
  assert.ok(asemaKuitattu(t.kortit, L1, 4, 0));
  const v = varoitus(t, L1, { nro: 4, i: 1 }, 'Ase auki', false, 5);
  assert.ok(asemaKuitattu(v.kortit, L1, 4, 0), 'varoitus ei muuta tulosta');
  const r = varoitus(v, L1, { nro: 4, i: 1 }, '', true, 6);
  assert.equal(merkitOf(r.kortit, L1, 4)[1], 'O', 'toinen varoitus: nolla');
  assert.ok(!asemaKuitattu(r.kortit, L1, 4, 0), 'nolla muuttaa aseman tuloksen');
  const pe = peru(r, [L1], 7);
  assert.equal(tapahtumatOf(pe.kortit, L1, 4), 'H1; N1; V2 Ase auki');
  assert.equal(merkitOf(pe.kortit, L1, 4)[1], 'X', 'PERU palauttaa merkin ja varoituksen');
  assert.equal(lahettamattomat(r.kortit, 60, [L1])[0].tapahtumat, 'H1; N1; V2 Ase auki; V2');
  const p = yhdistaPalvelimelta({}, [{ layout: 1, nro: 4, merkit: 'OX---', versio: 9, tapahtumat: 'V2' }]);
  assert.equal(p[korttiAvain(1, 4)].tapahtumat, 'V2');
});

test('English Sporting: toimintahäiriöt lasketaan asemittain', async () => {
  const { hairio, tapahtumatOf } = await import('./ryhma.js');
  let t = tila();
  // Asema 1 = kiekot 0-1, asema 2 = kiekot 2-4; raja 1.
  t = hairio(t, L1, { nro: 4, i: 0 }, 1, 1, true);
  t = hairio(t, L1, { nro: 4, i: 2 }, 1, 2, true);
  assert.equal(merkitOf(t.kortit, L1, 4)[2], '-', 'uuden aseman ensimmäinen häiriö on sallittu');
  t = hairio(t, L1, { nro: 4, i: 2 }, 1, 3, true);
  assert.equal(merkitOf(t.kortit, L1, 4)[2], 'O');
  assert.equal(tapahtumatOf(t.kortit, L1, 4), 'H1; H3; N3');
  // Koko kortin raja: toinen häiriö jo yli.
  const k = hairio(hairio(tila(), L1, { nro: 4, i: 0 }, 1, 1), L1, { nro: 4, i: 2 }, 1, 2);
  assert.equal(merkitOf(k.kortit, L1, 4)[2], 'O');
});

test('ulkoisen napin tulkinta: lyhyt OSUMA merkitsee, pitkä hyväksyy', () => {
  const kohta = { nro: 4, i: 0 };
  const t = (lisat) => napinToimenpide({ kohta: null, kuittaamatta: false, lukittu: false, vahvistusAuki: false, seuraavaAsema: null, seuraavaLayout: null, layoutKuitattu: false, ...lisat });
  assert.equal(t({ toiminto: 'X', kohta }), 'merkitse');
  assert.equal(t({ toiminto: 'O', kohta }), 'merkitse');
  assert.equal(t({ toiminto: 'PERU' }), 'peru');
  assert.equal(t({ toiminto: 'HYVAKSY', kohta, kuittaamatta: true }), 'ohita', 'pitkä painallus kirjauksen aikana on vain merkintä');
  assert.equal(t({ toiminto: 'X', kuittaamatta: true }), 'vihje', 'lyhyt OSUMA ei hyväksy');
  assert.equal(t({ toiminto: 'O', kuittaamatta: true }), null);
  assert.equal(t({ toiminto: 'HYVAKSY', kuittaamatta: true }), 'hyvaksy');
  assert.equal(t({ toiminto: 'HYVAKSY', kuittaamatta: true, lukittu: true }), null, 'ei hyväksyntää lukittuna');
  assert.equal(t({ toiminto: 'X', kuittaamatta: true, lukittu: true }), null, 'lukittuna ei vihjettä hyväksynnästä');
  assert.equal(t({ toiminto: 'O', kuittaamatta: true, vahvistusAuki: true }), 'peruuta');
  assert.equal(t({ toiminto: 'X', seuraavaAsema: 2 }), 'vihje', 'valmiilla asemalla lyhyt OSUMA ei siirrä');
  assert.equal(t({ toiminto: 'X' }), null, 'layout valmis eikä seuraavaa: hylätään');
  assert.equal(t({ toiminto: 'X', seuraavaLayout: { nro: 2 }, layoutKuitattu: false }), null);
  assert.equal(t({ toiminto: 'HYVAKSY', seuraavaAsema: 0 }), 'asema');
  assert.equal(t({ toiminto: 'HYVAKSY', seuraavaLayout: { nro: 2 }, layoutKuitattu: false }), null, 'hyväksymätön asema jää: ei seuraavaa layoutia');
  assert.equal(t({ toiminto: 'HYVAKSY', seuraavaLayout: { nro: 2 }, layoutKuitattu: true }), 'layout');
});

test('kaikilta poistetut kiekot: puhelin ohittaa ne ja merkitsee ne nollaksi', () => {
  // Aseman 1 ensimmäinen ja aseman 2 toinen kiekko poistettu.
  const L = { ...L1, poistetut: [0, 3] };
  let t = tila();
  assert.deepEqual(seuraavaKohta(L, 0, AMPUJAT, t.kortit), { nro: 4, i: 1 });
  t = merkitse(t, L, { nro: 4, i: 1 }, 'X', 1);
  assert.equal(merkitOf(t.kortit, L, 4), 'OX-O-');
  assert.deepEqual(seuraavaKohta(L, 0, AMPUJAT, t.kortit), { nro: 5, i: 1 });
  t = merkitse(t, L, { nro: 5, i: 1 }, 'O', 2);
  assert.equal(seuraavaKohta(L, 0, AMPUJAT, t.kortit), null, 'asema 1 ammuttu');
  assert.deepEqual(seuraavaKohta(L, 1, AMPUJAT, t.kortit), { nro: 4, i: 2 });
  t = merkitse(t, L, { nro: 4, i: 2 }, 'X', 3);
  assert.deepEqual(seuraavaKohta(L, 1, AMPUJAT, t.kortit, 4), { nro: 4, i: 4 });

  // Tieto poistosta tulee kesken: aloitetut kortit nollataan uudella versiolla.
  const kortit = { [korttiAvain(1, 4)]: { layout: 1, nro: 4, merkit: 'XX---', versio: 5, lahetetty: true, kuitatut: ['1'], hyvaksytty: null } };
  const uudet = sovellaPoistetut(kortit, [L]);
  assert.equal(uudet[korttiAvain(1, 4)].merkit, 'OX-O-');
  assert.equal(uudet[korttiAvain(1, 4)].lahetetty, false);
  assert.deepEqual(uudet[korttiAvain(1, 4)].kuitatut, ['1'], 'hyväksyntä pysyy');
  assert.equal(sovellaPoistetut(kortit, [L1]), kortit);
  // Asema, jonka ainoa merkitsemätön kiekko on poistettu, ei ole kesken.
  assert.equal(asemaKesken(L, 0, [{ nro: 4 }], { [korttiAvain(1, 4)]: { layout: 1, nro: 4, merkit: '-X---', kuitatut: ['1'] } }), false);
});

test('tallennuksen vastauksen poistetut layouteille', () => {
  const layoutit = [L1, { ...L2, poistetut: [1] }];
  const lisays = paivitaPoistetut(layoutit, { 1: [0], 2: [1] });
  assert.deepEqual(lisays.layoutit[0].poistetut, [0]);
  assert.equal(lisays.layoutit[1], layoutit[1]);
  assert.equal(lisays.peruttu, false);
  const palautus = paivitaPoistetut(layoutit, { 2: [] });
  assert.equal(palautus.peruttu, true);
  assert.equal('poistetut' in palautus.layoutit[1], false);
  assert.equal(paivitaPoistetut(layoutit, { 1: [], 2: [1] }), null, 'ei muutosta');
  assert.equal(paivitaPoistetut(layoutit, undefined), null, 'vanha palvelin');
});

test('poistetut kiekot: kokonaan poistettu asema hyväksytään, korjaus ja peru', () => {
  // Aseman 1 molemmat kiekot poistettu (heittolaite rikki): ampumattoman kortin asema hyväksytään ilman merkintöjä.
  const L = { ...L1, poistetut: [0, 1] };
  assert.equal(seuraavaKohta(L, 0, AMPUJAT, {}), null);
  assert.equal(asemaKesken(L, 0, AMPUJAT, {}), true, 'hyväksyntä puuttuu');
  let kortit = kuittaaAsema({}, L, 4, 0, 5);
  assert.equal(kortit[korttiAvain(1, 4)].merkit, 'OO---');
  assert.deepEqual(kortit[korttiAvain(1, 4)].kuitatut, ['1']);
  kortit = kuittaaAsema(kortit, L, 5, 0, 6);
  assert.equal(asemaKesken(L, 0, AMPUJAT, kortit), false);
  assert.equal(seuraavaAsema(L, 0, AMPUJAT, kortit), 1);
  // Ilman poistoja tyhjää asemaa ei hyväksytä.
  assert.deepEqual(kuittaaAsema({}, L1, 4, 0, 5), {});

  // Korjaus poistettuun kiekkoon ei muuta korttia eikä poista hyväksyntää.
  const t = { kortit, historia: [] };
  assert.equal(merkitse(t, L, { nro: 4, i: 0 }, 'X', 7).kortit, kortit);

  // Ensimmäisen merkinnän peruminen ilman hyväksyntää: poistettujen nollat pois.
  const L2p = { ...L1, poistetut: [0] };
  let t2 = merkitse(tila(), L2p, { nro: 4, i: 1 }, 'X', 1);
  assert.equal(merkitOf(t2.kortit, L2p, 4), 'OX---');
  t2 = peru(t2, [L2p], 2);
  assert.equal(merkitOf(t2.kortit, L2p, 4), '-----');
});

test('palautetut kiekot: avauksen yhdistäminen ja tallennuksen poistolista', () => {
  const vanhat = [{ ...L1, poistetut: [0, 3] }, L2];
  const uudet = [{ ...L1, poistetut: [3] }, L2];
  const palautetut = palautetutKiekot(vanhat, uudet, { 2: [1] });
  assert.deepEqual(palautetut, { 1: [0], 2: [1] });
  assert.deepEqual(laitteenPoistetut(uudet, palautetut), { 1: [0, 3], 2: [1] });
  const avain = korttiAvain(1, 4);
  const omat = { [avain]: { layout: 1, nro: 4, merkit: 'OXXO-', versio: 9, lahetetty: false } };
  const tulos = palautaPalvelimelta(omat, [{ layout: 1, nro: 4, merkit: 'XXXO-', versio: 8 }], palautetut, 20);
  assert.equal(tulos[avain].merkit, 'XXXO-');
  assert.equal(tulos[avain].versio, 20);
});

test('muunLayoutinLahetettavat ja muunLayoutinVastaus: aiemman layoutin jääneet kortit', () => {
  const layout = { nro: 1, kohteita: 25, asemat: [{ sarake: 1, id: '1', kohteita: 25 }], compak: { sarjat: [1, 1, 1, 2] } };
  const kortti = { layout: 1, nro: 7, merkit: 'X'.repeat(25), versio: 5, lahetetty: false, kuitatut: ['1', '2', '3', '4', '5'], hyvaksytty: 4 };
  const t = { haltija: 'h1', avaus: { layoutit: [layout] }, kortit: { '1:7': kortti }, jarjestys: 3 };
  const lahetetyt = muunLayoutinLahetettavat(t);
  assert.equal(lahetetyt.length, 1);
  assert.equal(lahetetyt[0].jako, '25');
  // Ei haltijaa, korvattu tai paperilla: ei lähetetä (lähtevät, kun layout avataan).
  assert.deepEqual(muunLayoutinLahetettavat({ ...t, haltija: null }), []);
  assert.deepEqual(muunLayoutinLahetettavat({ ...t, korvattu: { nimi: 'x' } }), []);
  assert.deepEqual(muunLayoutinLahetettavat({ ...t, paperilla: 'aika' }), []);
  const ok = muunLayoutinVastaus(t, lahetetyt, 200, { tallennetut: [{ layout: 1, nro: 7 }] });
  assert.equal(ok.kortit['1:7'].lahetetty, true);
  assert.equal(ok.jarjestys, 4);
  const korvattu = muunLayoutinVastaus(t, lahetetyt, 409, { korvattu: true, haltija: { nimi: 'Puhelin 2' } });
  assert.equal(korvattu.haltija, null);
  assert.equal(korvattu.korvattu.nimi, 'Puhelin 2');
  assert.equal(muunLayoutinVastaus(t, lahetetyt, 502, {}), t);
  // Kilpailutoimisto nollasi kirjauksen, eikä tämä layout ole nähnyt sitä: vanhat kortit ja haltija pois, nähty nollaus
  // jää (avaus tyhjentää lopun). Jo nähty nollaus ei tyhjennä.
  const nollattu = muunLayoutinVastaus({ ...t, nollaus: '2026-12-20 10:00:00' }, lahetetyt, 409, { nollattu: '2026-12-21 18:00:00' });
  assert.deepEqual(nollattu.kortit, {});
  assert.equal(nollattu.haltija, null);
  assert.equal(nollattu.nollaus, '2026-12-20 10:00:00');
  assert.deepEqual(muunLayoutinLahetettavat(nollattu), []);
  const nahty = { ...t, nollaus: '2026-12-21 18:00:00' };
  assert.equal(muunLayoutinVastaus(nahty, lahetetyt, 409, { nollattu: '2026-12-21 18:00:00' }), nahty);
});

test('muunLayoutinOhitus: pysyvät virheet ja asemajaon muutos ohitetaan, tilapäiset yritetään uudelleen', () => {
  assert.equal(muunLayoutinOhitus(200, { tallennetut: [] }), false);
  assert.equal(muunLayoutinOhitus(200, { hylatyt: [{ layout: 1, nro: 3, syy: 'kohteet' }] }), true);
  assert.equal(muunLayoutinOhitus(401, {}), true);
  assert.equal(muunLayoutinOhitus(403, {}), true);
  assert.equal(muunLayoutinOhitus(409, { korvattu: true }), false);
  assert.equal(muunLayoutinOhitus(409, {}), true);
  assert.equal(muunLayoutinOhitus(429, {}), false);
  assert.equal(muunLayoutinOhitus(502, {}), false);
});

test('kuittaaKorjatutKierrokset: korjauksen poistama kierroksen hyväksyntä takaisin, nykyinen kierros ja kesken olevat ennallaan', () => {
  const layout = { nro: 1, kohteita: 25, asemat: [{ sarake: 1, id: '1', kohteita: 25 }], compak: { sarjat: [1, 1, 1, 2], odotus: false, jarjestys: [1, 2] } };
  const ampujat = [{ nro: 1 }, { nro: 2 }];
  // Ampuja 1 asemilla 1, 2, 3 (kierrokset 0–2), ampuja 2 asemilla 2, 3, 4; kierrokset 0–2 ammuttu.
  const kortti = (nro, merkit, kuitatut) => ({ layout: 1, nro, merkit, versio: 1, kuitatut, lahetetty: true });
  let kortit = {
    '1:1': kortti(1, 'X'.repeat(15) + '-'.repeat(10), ['1', '3']),
    '1:2': kortti(2, '-'.repeat(5) + 'X'.repeat(15) + '-'.repeat(5), ['2', '3', '4'])
  };
  kortit = kuittaaKorjatutKierrokset(layout, 2, ampujat, kortit, [], 5);
  // Kierros 1 (ampuja 1 asemalla 2) hyväksyttiin uudelleen; nykyinen kierros 2 jää automaattiselle hyväksynnälle.
  assert.deepEqual(kortit['1:1'].kuitatut, ['1', '3', '2']);
  assert.equal(kortit['1:1'].lahetetty, false);
  assert.equal(kuittaaKorjatutKierrokset(layout, 2, ampujat, kortit, [], 6), kortit);
});
