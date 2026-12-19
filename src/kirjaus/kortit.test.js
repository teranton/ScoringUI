import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kuittaa, lahettamattomat, lueKoodi, merkitOf, merkitse, palautaPalvelimelta, peru, sovellaPoistetut, taytetyt, yhdistaPalvelimelta } from './kortit.js';

const ryhma = [{ nro: 1 }, { nro: 2 }, { nro: 3 }];

// Testin oma vuorojärjestys: kesken aseman oleva ensin, muuten vähiten ampunut (linjan vuorot: linja.test.js).
function seuraavaKohta(ampujat, kortit) {
  const tilat = ampujat.map(({ nro }) => ({ nro, merkit: merkitOf(kortit, nro) }))
    .map((a) => ({ ...a, n: taytetyt(a.merkit) }))
    .filter((a) => a.n < 25);
  if (tilat.length === 0) return null;
  const valittu = tilat.find((a) => a.n % 5 !== 0) || tilat.reduce((pienin, a) => (a.n < pienin.n ? a : pienin));
  return { nro: valittu.nro, i: valittu.merkit.indexOf('-') };
}

function ammu(tila, kerrat, merkki = 'X') {
  let t = tila;
  for (let k = 0; k < kerrat; k++) t = merkitse(t, seuraavaKohta(ryhma, t.kortit), merkki, 1000 + k);
  return t;
}

test('peru palauttaa edellisen merkin ja versio kasvaa', () => {
  let t = ammu({ kortit: {}, historia: [] }, 2, 'O');
  const ennen = t.kortit[1].versio;
  const p = peru(t, 0);
  assert.equal(p.kortit[1].merkit.slice(0, 2), 'O-');
  assert.ok(p.kortit[1].versio > ennen);
  assert.deepEqual(p.kohta, { nro: 1, i: 1 });
  assert.equal(p.historia.length, 1);
  assert.equal(peru({ kortit: {}, historia: [] }), null);
  t = merkitse(t, { nro: 1, i: 0 }, 'O');
  assert.equal(t.historia.length, 2, 'sama merkki ei muuta mitään');
});

test('synkronointi: kuittaus, uudempi palvelimelta, lähettämättömät', () => {
  let kortit = ammu({ kortit: {}, historia: [] }, 6).kortit;
  const lahetetyt = lahettamattomat(kortit);
  assert.deepEqual(lahetetyt.map((k) => k.nro), [1, 2]);
  kortit = merkitse({ kortit, historia: [] }, { nro: 2, i: 1 }, 'O', 5000).kortit;
  kortit = kuittaa(kortit, lahetetyt, { tallennetut: [1, 2], uudemmat: [{ nro: 9, merkit: 'X'.repeat(25), versio: 3 }] });
  assert.equal(kortit[1].lahetetty, true);
  assert.equal(kortit[2].lahetetty, false, 'muutettu lähetyksen aikana');
  assert.equal(kortit[9].lahetetty, true);
  const vanhempi = yhdistaPalvelimelta(kortit, [{ nro: 2, merkit: 'O'.repeat(25), versio: 1 }]);
  assert.equal(vanhempi[2].merkit, kortit[2].merkit);
});

test('yhdistaPalvelimelta: sama versio eri merkein ja avauksessa taulukosta puuttuva kortti', () => {
  const kortit = {
    1: { merkit: 'X'.repeat(25), versio: 5, lahetetty: false },
    2: { merkit: 'X'.repeat(25), versio: 5, lahetetty: true },
    3: { merkit: 'X'.repeat(25), versio: 5, lahetetty: true }
  };
  // Taulukkoa korjattu käsin samalla versiolla: taulukko voittaa, eikä korttia lähetetä loputtomasti.
  const kasin = yhdistaPalvelimelta(kortit, [{ nro: 1, merkit: 'O'.repeat(25), versio: 5 }]);
  assert.deepEqual(kasin[1], { merkit: 'O'.repeat(25), versio: 5, lahetetty: true });
  // Tallennuksen vastaus ei koske muita kortteja.
  assert.equal(kasin[3].lahetetty, true);
  // Avaus: taulukossa vanhempi versio tai ei korttia lainkaan → lähetetään uudelleen.
  const avaus = yhdistaPalvelimelta(kortit, [{ nro: 2, merkit: 'O'.repeat(25), versio: 4 }], { kaikki: true });
  assert.equal(avaus[2].lahetetty, false);
  assert.equal(avaus[2].merkit, 'X'.repeat(25));
  assert.equal(avaus[3].lahetetty, false);
});

test('koodin luku', () => {
  const payload = Buffer.from(JSON.stringify({ s: 'abc', c: 2, e: 9 })).toString('base64url');
  assert.deepEqual(lueKoodi(`v1.${payload}.sig`), { sheetId: 'abc', sarake: 2, voimassaAsti: 9 });
  assert.equal(lueKoodi('roskaa'), null);
});

test('toimintahäiriö: rajan sisällä kiekko uusitaan, rajan yli nolla; peru palauttaa', async () => {
  const { hairio, muutaTapahtumia, tapahtumatOf } = await import('./kortit.js');
  let t = { kortit: {}, historia: [] };
  t = hairio(t, { nro: 3, i: 0 }, 2, 10);
  assert.equal(t.kortit[3].merkit[0], '-');
  assert.equal(tapahtumatOf(t.kortit, 3), 'H1');
  t = hairio(t, { nro: 3, i: 0 }, 2, 11);
  t = hairio(t, { nro: 3, i: 0 }, 2, 12);
  assert.equal(t.kortit[3].merkit[0], 'O', 'kolmas häiriö on nolla');
  assert.equal(tapahtumatOf(t.kortit, 3), 'H1; H1; N1');
  const p = peru(t, 13);
  assert.equal(p.kortit[3].merkit[0], '-');
  assert.equal(tapahtumatOf(p.kortit, 3), 'H1; H1');
  const v = muutaTapahtumia(p, { nro: 3, i: 4 }, 'H1; H1; V5', 14);
  assert.equal(tapahtumatOf(v.kortit, 3), 'H1; H1; V5');
  assert.equal(tapahtumatOf(peru(v, 15).kortit, 3), 'H1; H1');
  // Pelkkä merkintä säilyttää tapahtumat.
  assert.equal(tapahtumatOf(merkitse(v, { nro: 3, i: 0 }, 'X', 16).kortit, 3), 'H1; H1; V5');
});

test('tapahtumat kulkevat lähetyksessä ja palvelimelta', () => {
  const kortit = { 4: { merkit: '-'.repeat(25), versio: 5, lahetetty: false, tapahtumat: 'V1' } };
  assert.equal(lahettamattomat(kortit)[0].tapahtumat, 'V1');
  const p = yhdistaPalvelimelta({ 4: { ...kortit[4], lahetetty: true } }, [{ nro: 4, merkit: '-'.repeat(25), versio: 5, tapahtumat: 'V1; V2' }]);
  assert.equal(p[4].tapahtumat, 'V1; V2', 'sama versio, eri tapahtumat: taulukko voittaa');
});

test('pelkän tapahtuman peruminen ei palauta kiekkoon vanhaa merkkiä', async () => {
  const { hairio } = await import('./kortit.js');
  let t = hairio({ kortit: {}, historia: [] }, { nro: 1, i: 6 }, 2, 1);
  // Täydennys (ei historiaa) merkitsee kiekon välissä.
  t = { ...t, kortit: { 1: { ...t.kortit[1], merkit: '------X' + '-'.repeat(18) } } };
  const p = peru(t, 2);
  assert.equal(p.kortit[1].merkit[6], 'X');
  assert.equal(p.kortit[1].tapahtumat, undefined);
});

test('toistuva varoitus merkitsee kiekon nollaksi; PERU palauttaa molemmat', async () => {
  const { varoitus, tapahtumatOf } = await import('./kortit.js');
  let t = merkitse({ kortit: {}, historia: [] }, { nro: 2, i: 3 }, 'X', 1);
  t = varoitus(t, { nro: 2, i: 3 }, 'Ase auki', false, 2);
  assert.equal(t.kortit[2].merkit[3], 'X', 'ensimmäinen varoitus ei muuta merkkiä');
  t = varoitus(t, { nro: 2, i: 7 }, '', true, 3);
  assert.equal(t.kortit[2].merkit[7], 'O');
  assert.equal(tapahtumatOf(t.kortit, 2), 'V4 Ase auki; V8');
  const p = peru(t, 4);
  assert.equal(p.kortit[2].merkit[7], '-');
  assert.equal(tapahtumatOf(p.kortit, 2), 'V4 Ase auki');
});

test('poistetut kiekot: aloitetut kortit nollaksi uudella versiolla, palvelimen pakottama kortti otetaan käyttöön', () => {
  const kortit = {
    1: { merkit: 'XX' + '-'.repeat(23), versio: 5, lahetetty: true },
    2: { merkit: '-'.repeat(25), versio: 0, lahetetty: true }
  };
  const uudet = sovellaPoistetut(kortit, [1, 24], 100);
  assert.equal(uudet[1].merkit, 'XO' + '-'.repeat(22) + 'O');
  assert.equal(uudet[1].versio, 100);
  assert.equal(uudet[1].lahetetty, false);
  assert.equal(uudet[2], kortit[2], 'ampumaton kortti ei muutu');
  assert.equal(sovellaPoistetut(kortit, []), kortit);

  // Palvelin nollasi poistetun kiekon: sama versio, eri merkit → taulukko voittaa.
  const lahetetyt = [{ nro: 1, merkit: 'XX' + '-'.repeat(23), versio: 6 }];
  const omat = { 1: { merkit: lahetetyt[0].merkit, versio: 6, lahetetty: false } };
  const vastaus = { tallennetut: [1], uudemmat: [{ nro: 1, merkit: 'XO' + '-'.repeat(23), versio: 6 }] };
  assert.deepEqual(kuittaa(omat, lahetetyt, vastaus)[1], { merkit: 'XO' + '-'.repeat(23), versio: 6, lahetetty: true });
});

test('poistetut kiekot: korjaus ei muuta poistettua, ensimmäisen merkinnän peruminen tyhjentää kortin', () => {
  const poistetut = [0];
  let t = { kortit: {}, historia: [], poistetut };
  t = { ...t, ...merkitse(t, { nro: 1, i: 1 }, 'X', 10) };
  assert.equal(merkitOf(t.kortit, 1).slice(0, 3), 'OX-');
  assert.equal(merkitse(t, { nro: 1, i: 0 }, 'X', 11).kortit, t.kortit, 'poistettua ei korjata');
  const p = peru(t, 12);
  assert.equal(merkitOf(p.kortit, 1), '-'.repeat(25), 'kortti ei näytä aloitetulta');

  // Toimisto palautti kiekon 1: avauksessa oma vanha O saa taulukon merkin.
  const omat = { 1: { merkit: 'OX' + '-'.repeat(23), versio: 20, lahetetty: false } };
  const palautettu = palautaPalvelimelta(omat, [{ nro: 1, merkit: 'XX' + '-'.repeat(23), versio: 15 }], [0], 30);
  assert.deepEqual(palautettu[1], { merkit: 'XX' + '-'.repeat(23), versio: 30, lahetetty: false });
  assert.equal(palautaPalvelimelta(omat, [], [0]), omat);
});
