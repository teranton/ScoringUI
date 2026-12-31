import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  automaattinenPaivitys, kilpailuAlkanut, laskeAikataulu, puuttuvatRyhmat, samaAikataulu, tallennetutValinnat
} from './automaattinenAikataulu.js';
import { aikataulunRivit, muunnaKisa } from '../data/apiVarasto.js';

const TANAAN = '2027-05-01';
const ampujat = (n, alku = 1) => Array.from({ length: n }, (_, i) => ({ id: 100 + alku + i, numero: alku + i, nimi: `Ampuja ${alku + i}`, sarja: 'Y', versio: 1 }));

function compak(osallistujat, asetukset = {}, aikataulu = []) {
  return {
    kilpailu: { id: 'k1', tyyppi: 'COMPAK', alku: '2027-05-15', asetukset: { AIKATAULU_AUTOMAATTINEN: 'TRUE', ALOITUS_AIKA: '09:00', AMPUJAN_AIKA: '3:20', ...asetukset } },
    layoutit: [{ nro: 1, nimi: 'Rata 1', paiva: 1 }, { nro: 2, nimi: 'Rata 2', paiva: 1 }],
    asemat: [], osallistujat, tulokset: {}, aikataulu
  };
}

function sporting(osallistujat, asetukset = {}, aikataulu = []) {
  return {
    kilpailu: { id: 'k2', tyyppi: 'SPORTING', alku: '2027-06-12', asetukset: { AIKATAULU_AUTOMAATTINEN: 'TRUE', AIKATAULU_MALLI: 'GROUPS', AIKATAULURYHMAKOKO: '6', ALOITUS_AIKA: '09:00', RYHMAVALI: '20', ...asetukset } },
    layoutit: [{ nro: 1, nimi: 'A', paiva: 1 }, { nro: 2, nimi: 'B', paiva: 1 }],
    asemat: [{ nro: 1, layoutNro: 1 }, { nro: 2, layoutNro: 2 }], osallistujat, tulokset: {}, aikataulu
  };
}

// Tallennus ja luku kuten API: rivit tietokantaan ja takaisin näkymän paikoiksi.
const tallennettuna = (kisa, paikat) => muunnaKisa({
  kilpailu: kisa.kilpailu, layoutit: kisa.layoutit, osallistujat: [], aikataulu: aikataulunRivit(paikat, kisa.osallistujat).map((r, i) => ({ id: i, ...r }))
}).aikataulu;

test('Automaattinen aikataulu: pois päältä ei tee mitään', () => {
  const k = compak(ampujat(4), { AIKATAULU_AUTOMAATTINEN: 'FALSE' });
  assert.equal(automaattinenPaivitys(k, k, { tanaan: TANAAN }), null);
});

test('Automaattinen aikataulu: ensimmäinen aikataulu osallistujista, sitten uusi ampuja linjalle', () => {
  const ennen = compak([]);
  const yksi = compak(ampujat(4));
  const eka = automaattinenPaivitys(ennen, yksi, { tanaan: TANAAN });
  assert.equal(eka.tila, 'paivitetty');
  assert.equal(eka.uusi, true);
  assert.deepEqual(eka.paikat, laskeAikataulu(yksi, tallennetutValinnat(yksi.kilpailu)).paikat);

  // Tallennetun aikataulun (API:n muoto) jälkeen viides ampuja: aikataulu lasketaan uudelleen.
  const tallennettu = tallennettuna(yksi, eka.paikat);
  const ennen2 = { ...yksi, aikataulu: tallennettu };
  assert.ok(samaAikataulu(tallennettu, eka.paikat));
  const jalkeen = { ...ennen2, osallistujat: ampujat(5) };
  const toka = automaattinenPaivitys(ennen2, jalkeen, { tanaan: TANAAN });
  assert.equal(toka.tila, 'paivitetty');
  assert.equal(toka.uusi, false);
  assert.ok(toka.paikat.some((p) => p.osallistujaId === 105));
  // Sama tilanne uudelleen: ei muutosta.
  const kolmas = { ...jalkeen, aikataulu: tallennettuna(jalkeen, toka.paikat) };
  assert.deepEqual(automaattinenPaivitys(kolmas, kolmas, { tanaan: TANAAN }), { tila: 'ennallaan' });
});

test('Automaattinen aikataulu: aloitustuomari säilyy, käsin muokattua ei kirjoiteta yli', () => {
  const k = compak(ampujat(4));
  const paikat = laskeAikataulu(k, tallennetutValinnat(k.kilpailu)).paikat;
  const tuomari = paikat.findIndex((p) => p.osallistujaId === 101);
  const merkitty = paikat.map((p, i) => (i === tuomari ? { ...p, tuomari: true } : p));
  const ennen = { ...k, aikataulu: tallennettuna(k, merkitty) };
  const tulos = automaattinenPaivitys(ennen, { ...ennen, osallistujat: ampujat(6) }, { tanaan: TANAAN });
  assert.equal(tulos.tila, 'paivitetty');
  assert.ok(tulos.paikat.some((p) => p.osallistujaId === 101 && p.layoutNro === merkitty[tuomari].layoutNro && p.tuomari));

  // Yhden radan poikkeus: kaksi ampujaa vaihtanut paikkaa vain yhdellä radalla.
  const i = paikat.findIndex((p) => p.osallistujaId === 101);
  const j = paikat.findIndex((p, x) => x !== i && p.layoutNro === paikat[i].layoutNro && p.osallistujaId != null);
  const vaihdettu = paikat.map((p, x) => (x === i ? { ...p, osallistujaId: paikat[j].osallistujaId } : x === j ? { ...p, osallistujaId: paikat[i].osallistujaId } : p));
  const kasin = { ...k, aikataulu: tallennettuna(k, vaihdettu) };
  const ohitettu = automaattinenPaivitys(kasin, { ...kasin, osallistujat: ampujat(6) }, { tanaan: TANAAN });
  assert.equal(ohitettu.tila, 'ohitettu');
  assert.match(ohitettu.syy, /käsin/);
});

test('Automaattinen aikataulu: asetuksen muutos laskee uudelleen tallennetuilla Compak-valinnoilla', () => {
  const valinnat = JSON.stringify({ linjamalli: 'yksi', limitys: 2 });
  const k = compak(ampujat(4), { COMPAK_AIKATAULU_VALINNAT: valinnat });
  const ennen = { ...k, aikataulu: tallennettuna(k, laskeAikataulu(k, tallennetutValinnat(k.kilpailu)).paikat) };
  const jalkeen = { ...ennen, kilpailu: { ...ennen.kilpailu, asetukset: { ...ennen.kilpailu.asetukset, ALOITUS_AIKA: '10:00' } } };
  const tulos = automaattinenPaivitys(ennen, jalkeen, { tanaan: TANAAN });
  assert.equal(tulos.tila, 'paivitetty');
  assert.equal(tulos.paikat.find((p) => p.osallistujaId === 101).aika, '10.00');
  assert.deepEqual(tulos.paikat, laskeAikataulu(jalkeen, tallennetutValinnat(jalkeen.kilpailu)).paikat);
});

test('Automaattinen aikataulu: ei päivity kisan alettua', () => {
  const k = compak(ampujat(4));
  assert.match(kilpailuAlkanut(k, '2027-05-15'), /kilpailupäivä/);
  assert.match(kilpailuAlkanut({ ...k, kilpailu: { ...k.kilpailu, asetukset: { KILPAILUNSTATUS: 'RUNNING' } } }, TANAAN), /käynnissä/);
  assert.match(kilpailuAlkanut({ ...k, tulokset: { '101:1': { osumat: 20 } } }, TANAAN), /tuloksia/);
  assert.equal(kilpailuAlkanut(k, TANAAN), null);
  assert.equal(automaattinenPaivitys(k, k, { tanaan: '2027-05-15' }).tila, 'ohitettu');
});

test('Automaattinen aikataulu: ryhmäaikataulu saa uuden ryhmän, kun ampujia tulee yli ryhmäkoon', () => {
  const kuusi = ampujat(6).map((o) => ({ ...o, ryhma: 1 }));
  const k = sporting(kuusi);
  const ennen = { ...k, aikataulu: tallennettuna(k, laskeAikataulu(k, {}).paikat) };
  const uusi = [...kuusi, ...ampujat(1, 7)];
  // Uusi ampuja saa ryhmän numerostaan kuten taulukon Ryhmä-kaava.
  assert.deepEqual(puuttuvatRyhmat({ ...ennen, osallistujat: uusi }), [{ id: 107, numero: 7, ryhma: 2 }]);
  const jalkeen = { ...ennen, osallistujat: uusi.map((o) => (o.id === 107 ? { ...o, ryhma: 2 } : o)) };
  const tulos = automaattinenPaivitys(ennen, jalkeen, { tanaan: TANAAN });
  assert.equal(tulos.tila, 'paivitetty');
  assert.deepEqual([...new Set(tulos.paikat.map((p) => p.ryhma))].sort(), [1, 2]);
  // Uusi ampuja samaan ryhmään: aikataulu ei muutu.
  const tallennettu = { ...jalkeen, aikataulu: tallennettuna(jalkeen, tulos.paikat) };
  assert.deepEqual(automaattinenPaivitys(tallennettu, { ...tallennettu, osallistujat: [...tallennettu.osallistujat, { ...ampujat(1, 8)[0], ryhma: 2 }] }, { tanaan: TANAAN }), { tila: 'ennallaan' });
});

test('Automaattinen aikataulu: virhe laskennassa näytetään syynä', () => {
  const k = sporting(ampujat(3));
  const tulos = automaattinenPaivitys(k, k, { tanaan: TANAAN });
  assert.equal(tulos.tila, 'ohitettu');
  assert.match(tulos.syy, /ryhmiä/);
});
