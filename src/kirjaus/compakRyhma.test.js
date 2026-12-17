// Compak ryhmittäin (ryhma.js): kierrokset, asemat ja sarjat.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aloitusAsema, ampujanVali, asemaKesken, asemaKuitattu, compakAsema, compakLayout, kohdanOsa, kuittaaAsema, layoutHyvaksytty, merkitOf,
  merkitse, pisteet, seuraavaAsema, seuraavaKohta, vaiheAmmuttu, vaiheenJarjestys, vaiheet, vaiheKiekolle
} from './ryhma.js';

const RATA = { nro: 2, nimi: 'Rata B', asemat: [{ sarake: 2, id: '2', kohteita: 25 }], kohteita: 25, compak: { sarjat: [1, 1, 1, 2] } };
const kuusi = [1, 2, 3, 4, 5, 6].map((nro) => ({ nro, nimi: `A${nro}` }));
const tila = () => ({ kortit: {}, historia: [] });

// Ammutaan kierros loppuun (merkki X) seuraavaKohta-järjestyksessä; palauttaa tilan ja ammuntajärjestyksen.
function ammuKierros(t, layout, kierros, ampujat, keskeyttaneet = []) {
  const jarjestys = [];
  for (let kohta = seuraavaKohta(layout, kierros, ampujat, t.kortit, null, keskeyttaneet); kohta; kohta = seuraavaKohta(layout, kierros, ampujat, t.kortit, null, keskeyttaneet)) {
    jarjestys.push(`${kohta.nro}:${kohta.i}`);
    t = merkitse(t, layout, kohta, 'X', jarjestys.length);
  }
  return { t, jarjestys };
}

test('kortti on 5 asemaa × 5 kiekkoa, sarjat ohjelmasta', () => {
  const p = pisteet(RATA);
  assert.deepEqual(p.map((x) => [x.id, x.alku, x.loppu]), [['1', 0, 5], ['2', 5, 10], ['3', 10, 15], ['4', 15, 20], ['5', 20, 25]]);
  assert.deepEqual(p[1].osat.map((o) => [o.alku, o.loppu]), [[5, 6], [6, 7], [7, 8], [8, 10]]);
  assert.deepEqual(kohdanOsa(RATA, 0, 9), { alku: 8, loppu: 10, siirto: 0, nimi: 'tupla' });
  // Tuntematon ohjelma: viisi yksittäistä
  assert.equal(pisteet({ ...RATA, compak: { sarjat: [2, 2] } })[0].osat.length, 5);
});

test('6 ampujaa: 6 kierrosta, 6. odottaa aseman 1 takana ja kaikki siirtyvät asemaa eteenpäin', () => {
  const l = compakLayout(RATA, kuusi);
  assert.equal(vaiheet(l).length, 6);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((nro) => compakAsema(l, 0, nro)), [0, 1, 2, 3, 4, null]);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((nro) => compakAsema(l, 1, nro)), [1, 2, 3, 4, null, 0]);
  // Jokainen ampuu jokaisen aseman kerran
  for (const nro of [1, 2, 3, 4, 5, 6]) {
    assert.deepEqual(vaiheet(l).map((_, r) => compakAsema(l, r, nro)).filter((a) => a !== null).sort(), [0, 1, 2, 3, 4]);
  }
  assert.deepEqual(vaiheenJarjestys(l, 1, kuusi).map((a) => a.nro), [6, 1, 2, 3, 4, 5]);
  assert.deepEqual(ampujanVali(l, 1, 6), { alku: 0, loppu: 5, asema: 0, id: '1' });
  assert.equal(ampujanVali(l, 1, 5), null);
  assert.equal(vaiheKiekolle(l, 6, 3), 1);
  assert.equal(vaiheKiekolle(l, 1, 24), 4);
  // Layoutin kierros siirtää aloittajaa
  const toinen = compakLayout({ ...RATA, kierros: 1 }, kuusi);
  assert.equal(compakAsema(toinen, 0, 2), 0);
});

test('kierroksella ammutaan sarja kerrallaan asemat 1 → 5, tupla samalle ampujalle', () => {
  const l = compakLayout(RATA, kuusi);
  const { t, jarjestys } = ammuKierros(tila(), l, 0, kuusi);
  assert.deepEqual(jarjestys.slice(0, 6), ['1:0', '2:5', '3:10', '4:15', '5:20', '1:1']);
  assert.deepEqual(jarjestys.slice(-4), ['4:18', '4:19', '5:23', '5:24']);
  assert.equal(jarjestys.length, 25);
  assert.equal(merkitOf(t.kortit, l, 6), '-'.repeat(25), 'odottava ei ammu');
  assert.ok(vaiheAmmuttu(l, 0, kuusi, t.kortit));
  // Ammuttu kierros odottaa hyväksyntää; odottava on valmiiksi kuitattu
  assert.ok(asemaKesken(l, 0, kuusi, t.kortit));
  assert.ok(asemaKuitattu(t.kortit, l, 6, 0));
  const kortit = kuusi.reduce((k, a) => kuittaaAsema(k, l, a.nro, 0, 100), t.kortit);
  assert.deepEqual(kortit['2:3'].kuitatut, ['3']);
  assert.ok(!asemaKesken(l, 0, kuusi, kortit));
  assert.equal(seuraavaAsema(l, 0, kuusi, kortit), 1);
  assert.equal(aloitusAsema(l, kuusi, kortit), 1);
});

test('koko rata: jokainen kortti täyttyy ja hyväksytään, keskeyttänyt ohitetaan', () => {
  const l = compakLayout(RATA, kuusi);
  let t = tila();
  for (let r = 0; r < 6; r++) {
    t = ammuKierros(t, l, r, kuusi, [3]).t;
    t = { ...t, kortit: kuusi.reduce((k, a) => kuittaaAsema(k, l, a.nro, r, 200 + r), t.kortit) };
  }
  for (const nro of [1, 2, 4, 5, 6]) assert.equal(merkitOf(t.kortit, l, nro), 'X'.repeat(25));
  assert.equal(merkitOf(t.kortit, l, 3), '-'.repeat(25));
  assert.ok(layoutHyvaksytty(l, kuusi, t.kortit, [3]));
});

test('alle 6 ampujaa: sääntökirjan mukaan asemalta 5 lähtevä odottaa, SUORAAN ei', () => {
  const nelja = kuusi.slice(0, 4);
  const saanto = compakLayout(RATA, nelja);
  assert.equal(vaiheet(saanto).length, 6);
  assert.deepEqual(nelja.map((a) => compakAsema(saanto, 4, a.nro)), [4, null, 0, 1]);
  const suoraan = compakLayout({ ...RATA, compak: { ...RATA.compak, odotus: false } }, nelja);
  assert.equal(vaiheet(suoraan).length, 5);
  assert.deepEqual(nelja.map((a) => compakAsema(suoraan, 4, a.nro)), [4, 0, 1, 2]);
  assert.deepEqual(seuraavaKohta(suoraan, 0, nelja, {}, 3), { nro: 3, i: 10 });
});

test('kesken layoutin ryhmästä siirretty pitää paikkansa, jos hänellä on merkintöjä', () => {
  let t = tila();
  t = merkitse(t, RATA, { nro: 3, i: 10 }, 'X', 1);
  const ilman = kuusi.filter((a) => a.nro !== 3);
  const l = compakLayout(RATA, ilman, t.kortit);
  assert.equal(compakAsema(l, 0, 4), 3);
  assert.equal(compakAsema(compakLayout(RATA, ilman), 0, 4), 2);
});

test('keskeyttänyt jää pois seuraavan layoutin kierrosta, mutta pitää paikkansa layoutilla, jolla hänellä on merkintöjä', () => {
  let t = tila();
  t = merkitse(t, RATA, { nro: 3, i: 10 }, 'X', 1);
  const kesken = compakLayout(RATA, kuusi, t.kortit, [3]);
  assert.equal(compakAsema(kesken, 0, 3), 2);
  const seuraava = compakLayout({ ...RATA, nro: 3 }, kuusi, t.kortit, [3]);
  assert.equal(compakAsema(seuraava, 0, 3), null);
  assert.deepEqual([1, 2, 4, 5, 6].map((nro) => compakAsema(seuraava, 0, nro)), [0, 1, 2, 3, 4]);
  assert.equal(vaiheet(seuraava).length, 6);
});

test('ryhmatKorteista: kesken layoutin siirretty ampuja pysyy ryhmässä, jossa korttinsa aloitti', async () => {
  const { ryhmatKorteista } = await import('./ryhma.js');
  const ryhmat = [
    { ryhma: 3, ampujat: [{ nro: 10, nimi: 'A' }, { nro: 11, nimi: 'B' }] },
    { ryhma: 4, ampujat: [{ nro: 12, nimi: 'C' }, { nro: 13, nimi: 'D' }] }
  ];
  const kortit = { '1:12': { layout: 1, nro: 12, merkit: 'XO---' }, '1:10': { layout: 1, nro: 10, merkit: 'X----' }, '2:13': { layout: 2, nro: 13, merkit: 'X' } };
  // Ilman kirjattua ryhmää ei muutosta (sama olio).
  assert.equal(ryhmatKorteista(ryhmat, kortit, {}, 1), ryhmat);
  const tulos = ryhmatKorteista(ryhmat, kortit, { '1:12': 3, '1:10': 3, '2:13': 3 }, 1);
  assert.deepEqual(tulos[0].ampujat.map((a) => a.nro), [10, 11, 12]);
  assert.equal(tulos[0].ampujat[2].nimi, 'C');
  assert.deepEqual(tulos[1].ampujat.map((a) => a.nro), [13]);
  // Merkitsemätön kortti ei siirrä.
  assert.equal(ryhmatKorteista(ryhmat, { '1:12': { layout: 1, nro: 12, merkit: '-----' } }, { '1:12': 3 }, 1), ryhmat);
});
