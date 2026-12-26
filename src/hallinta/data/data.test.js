import { test } from 'node:test';
import assert from 'node:assert/strict';
import { luoMallivarasto, muistiTallennus } from './mallivarasto.js';
import { luoTulosjono } from './tulosjono.js';
import { RistiriitaVirhe, OikeusVirhe, VerkkoVirhe } from './virheet.js';

function muistiStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

async function kirjautunut() {
  const v = luoMallivarasto({ tallennus: muistiTallennus() });
  await v.kirjaudu({ sahkoposti: 'Tero@Example.com' });
  return v;
}

test('kirjautumaton ei näe kilpailuja; ensimmäinen kirjautuja on pääkäyttäjä', async () => {
  const v = luoMallivarasto({ tallennus: muistiTallennus() });
  await assert.rejects(() => v.kilpailut(), OikeusVirhe);
  const i = await v.kirjaudu({ sahkoposti: 'Tero@Example.com' });
  assert.equal(i.sahkoposti, 'tero@example.com');
  assert.equal(i.paakayttaja, true);
  assert.ok((await v.kilpailut()).length >= 2);
});

test('toimiston jäsen ei voi muuttaa käyttöoikeuksia, tulossyöttäjä ei osallistujia', async () => {
  const v = await kirjautunut();
  await v.tallennaJasen('esim-compak', { sahkoposti: 'toimisto@example.com', rooli: 'toimisto' });
  await v.tallennaJasen('esim-compak', { sahkoposti: 'syotto@example.com', rooli: 'tulossyotto' });
  await v.kirjaudu({ sahkoposti: 'toimisto@example.com' });
  await assert.rejects(() => v.tallennaJasen('esim-compak', { sahkoposti: 'x@example.com', rooli: 'omistaja' }), OikeusVirhe);
  await v.kirjaudu({ sahkoposti: 'syotto@example.com' });
  await assert.rejects(() => v.lisaaOsallistujat('esim-compak', [{ nimi: 'X Y', sarja: 'Y' }]), OikeusVirhe);
  const k = await v.kilpailu('esim-compak');
  assert.equal(k.rooli, 'tulossyotto');
});

test('osallistujan tallennus vanhalla versiolla on ristiriita', async () => {
  const v = await kirjautunut();
  const k = await v.kilpailu('esim-compak');
  const o = k.osallistujat[0];
  await v.paivitaOsallistuja('esim-compak', { id: o.id, versio: o.versio, seura: 'UUSI' });
  await assert.rejects(() => v.paivitaOsallistuja('esim-compak', { id: o.id, versio: o.versio, seura: 'TOINEN' }), RistiriitaVirhe);
  const loki = await v.muutosloki('esim-compak');
  assert.equal(loki[0].taulu, 'osallistuja');
  assert.equal(loki[0].uusi.seura, 'UUSI');
});

test('tuloksia sisältävää ampujaa ei poisteta', async () => {
  const v = await kirjautunut();
  const k = await v.kilpailu('esim-compak');
  await assert.rejects(() => v.poistaOsallistuja('esim-compak', k.osallistujat[0].id), /perutuksi/);
});

test('tulosjono: lähettää, kuittaa toistetun avaimen ja palauttaa ristiriidan', async () => {
  const v = await kirjautunut();
  const k = await v.kilpailu('esim-sporting');
  const o = k.osallistujat[0];
  const jono = luoTulosjono('esim-sporting', { varasto: v, tallennus: muistiStorage() });
  jono.lisaa({ osallistujaId: o.id, asemaNro: 1, osumat: 7, versio: 0 });
  jono.lisaa({ osallistujaId: o.id, asemaNro: 1, osumat: 8, versio: 0 });
  assert.equal(jono.odottavat().length, 1);
  const t = await jono.laheta();
  assert.equal(t.tallennetut.length, 1);
  assert.equal(t.tallennetut[0].versio, 1);
  assert.equal(jono.odottavat().length, 0);
  // Toinen kone kirjoittaa vanhalla versiolla
  const toinen = luoTulosjono('esim-sporting', { varasto: v, tallennus: muistiStorage() });
  toinen.lisaa({ osallistujaId: o.id, asemaNro: 1, osumat: 6, versio: 0 });
  const r = await toinen.laheta();
  assert.equal(r.ristiriidat.length, 1);
  assert.equal(r.ristiriidat[0].nykyinen.osumat, 8);
  assert.equal(toinen.odottavat().length, 1);
  toinen.paivitaVersio(o.id, 1, r.ristiriidat[0].nykyinen.versio);
  assert.equal((await toinen.laheta()).tallennetut.length, 1);
  // Yli aseman maksimin
  const kolmas = luoTulosjono('esim-sporting', { varasto: v, tallennus: muistiStorage() });
  kolmas.lisaa({ osallistujaId: o.id, asemaNro: 2, osumat: 99, versio: 0 });
  assert.equal((await kolmas.laheta()).virheet.length, 1);
});

test('tulosjono: verkkovirhe jättää tulokset jonoon', async () => {
  const rikki = { tallennaTulokset: async () => { throw new VerkkoVirhe('ei yhteyttä'); } };
  const tallennus = muistiStorage();
  const jono = luoTulosjono('x', { varasto: rikki, tallennus });
  jono.lisaa({ osallistujaId: 'a', asemaNro: 1, osumat: 5, versio: 0 });
  const t = await jono.laheta();
  assert.equal(t.verkkovirhe, true);
  assert.equal(luoTulosjono('x', { varasto: rikki, tallennus }).odottavat().length, 1);
});

test('ilmoittautuneiden siirto lisää osallistujat ja merkitsee siirretyiksi', async () => {
  const v = await kirjautunut();
  const ennen = await v.kilpailu('esim-compak');
  const { lisatyt, ilmoittautumiset } = await v.siirraIlmoittautuneet('esim-compak', ennen.ilmoittautumiset.map((i) => i.id));
  assert.equal(lisatyt.length, 2);
  assert.ok(ilmoittautumiset.every((i) => i.siirretty));
  assert.equal(lisatyt[0].numero, ennen.osallistujat.length + 1);
});

test('viimeistä omistajaa ei voi poistaa', async () => {
  const v = await kirjautunut();
  const k = await v.kilpailu('esim-sporting');
  for (const j of k.jasenet.filter((x) => x.sahkoposti !== 'tero@example.com')) await v.poistaJasen('esim-sporting', j.sahkoposti);
  await assert.rejects(() => v.poistaJasen('esim-sporting', 'tero@example.com'), /omistajaa/);
});

test('seurat: pääkäyttäjä tallentaa nimen mukaan, kisa saa lyhenteet, muu ei muokkaa', async () => {
  const v = await kirjautunut();
  await v.tallennaSeurat([{ nimi: 'Nokian Seudun Ampujat', lyhenne: 'NSA' }]);
  const lista = await v.tallennaSeurat([{ nimi: 'Nokian Seudun Ampujat', lyhenne: 'NoSA' }, { nimi: 'Hämeen Ampujat', lyhenne: 'HA' }]);
  assert.deepEqual(lista.map((s) => s.lyhenne), ['HA', 'NoSA']);
  assert.equal((await v.kilpailu('esim-compak')).seuraLyhenteet['nokian seudun ampujat'], 'NoSA');
  await v.kirjauduUlos();
  await v.kirjaudu({ sahkoposti: 'muu@example.com' });
  assert.equal((await v.seurat()).length, 2);
  await assert.rejects(() => v.tallennaSeurat([{ nimi: 'X', lyhenne: 'X' }]), OikeusVirhe);
});

test('mobiili: paperitila, PIN-lista avaa lukituksen, poistetut kiekot ja nollaus (vain omistaja)', async () => {
  const v = await kirjautunut();
  const { mobiiliTuonti } = await import('../logiikka/mobiili.js');
  const tuonti = mobiiliTuonti(await v.kilpailu('esim-compak'), await v.mobiiliKortit('esim-compak'));
  assert.deepEqual([tuonti.tuotavat.length, tuonti.keskeneraiset.length, tuonti.nimiEri.length, tuonti.erot.length], [3, 1, 1, 1]);
  const alku = await v.mobiiliTila('esim-compak');
  assert.equal(alku.laitteet['rata:3'].paperilla !== '', true);
  const laitteet = await v.tallennaPaperitila('esim-compak', 'rata:3', false);
  assert.equal(laitteet['rata:3'].paperilla, '');
  const pinit = await v.vaihtoPinit('esim-compak');
  assert.deepEqual(pinit.map((p) => p.kohde), ['rata:1', 'rata:2']);
  assert.match(pinit[0].pin, /^\d{4}$/);
  const { kilpailu } = await v.poistaKiekot('esim-compak', '3/12');
  assert.equal((await v.poistaKiekot('esim-compak', '3/12, 1/2')).kilpailu.asetukset.POISTETUT_KIEKOT, '1/2, 3/12');
  assert.equal((await v.poistaKiekot('esim-compak', '1/2', { palauta: true })).kilpailu.asetukset.POISTETUT_KIEKOT, '3/12');
  assert.equal(kilpailu.asetukset.POISTETUT_KIEKOT, '3/12');
  await v.tallennaJasen('esim-compak', { sahkoposti: 'toimisto@example.com', rooli: 'toimisto' });
  const nollattu = await v.nollaaMobiili('esim-compak');
  assert.equal(nollattu.kilpailu.asetukset.POISTETUT_KIEKOT, '');
  assert.deepEqual(nollattu.mobiili.laitteet, {});
  assert.deepEqual(await v.mobiiliKortit('esim-compak'), []);
  await v.kirjauduUlos();
  await v.kirjaudu({ sahkoposti: 'toimisto@example.com' });
  await v.mobiiliTila('esim-compak');
  await assert.rejects(() => v.nollaaMobiili('esim-compak'), OikeusVirhe);
});

test('tulosjono: kaksi välilehteä samalla tallennuksella eivät kirjoita toistensa tuloksia yli', async () => {
  const tallennus = muistiStorage();
  const varasto = { tallennaTulokset: async (_id, era) => ({ tallennetut: era.map((m) => ({ avain: m.avain, versio: 1 })), ristiriidat: [] }) };
  const a = luoTulosjono('k', { varasto, tallennus });
  const b = luoTulosjono('k', { varasto, tallennus });
  a.lisaa({ osallistujaId: 'o1', asemaNro: 1, osumat: 9, versio: 0 });
  b.lisaa({ osallistujaId: 'o2', asemaNro: 1, osumat: 8, versio: 0 });
  assert.equal(a.odottavat().length, 2);
  const r = await a.laheta();
  assert.equal(r.tallennetut.length, 2);
  assert.equal(b.odottavat().length, 0);
});

test('Suomisport-tuonti: suomalaiset päivät lajitellaan oikein, tunnistamattomat jäävät tiedoston järjestykseen', async () => {
  const { jasennaIlmoittautumiset, ilmoittautumisAika } = await import('../logiikka/tuonti.js');
  assert.equal(ilmoittautumisAika('12.01.2026 09:30'), Date.UTC(2026, 0, 12, 9, 30));
  assert.equal(ilmoittautumisAika('2026-01-12T09:30'), Date.UTC(2026, 0, 12, 9, 30));
  assert.equal(ilmoittautumisAika('eilen'), null);
  const r = jasennaIlmoittautumiset('Sukunimi\tEtunimi\tSarja\tIlmoittautumispvm\nC\tC\tY\t?\nA\tA\tY\t13.01.2026 08:00\nB\tB\tY\t12.01.2026 10:00\nD\tD\tY\t\n');
  assert.deepEqual(r.rivit.map((x) => x.nimi.split(' ')[0]), ['B', 'A', 'C', 'D']);
});

test('vain pääkäyttäjän hyväksymä järjestäjä luo kilpailuja, ja kirjautuminen näkyy jäsenlistassa', async () => {
  const v = await kirjautunut();
  const uusi = { kilpailu: { nimi: 'Oma', tyyppi: 'COMPAK', alku: '2027-06-01' }, layoutit: [], asemat: [] };
  await v.tallennaJasen('esim-compak', { sahkoposti: 'seura@example.com', rooli: 'toimisto' });
  await v.kirjaudu({ sahkoposti: 'seura@example.com' });
  assert.equal((await v.istunto()).saaLuoda, false);
  await assert.rejects(() => v.luoKilpailu(uusi), OikeusVirhe);
  await assert.rejects(() => v.jarjestajat(), OikeusVirhe);
  await v.kirjaudu({ sahkoposti: 'tero@example.com' });
  await v.tallennaJarjestaja('Seura@Example.com', true);
  assert.deepEqual((await v.jarjestajat()).map((j) => [j.sahkoposti, j.luontioikeus]), [['seura@example.com', true], ['tero@example.com', false]]);
  await v.tallennaJasen('esim-compak', { sahkoposti: 'uusi@example.com', rooli: 'tulossyotto' });
  const jasenet = (await v.kilpailu('esim-compak')).jasenet;
  assert.equal(jasenet.find((j) => j.sahkoposti === 'seura@example.com').kirjautunut, true);
  assert.equal(jasenet.find((j) => j.sahkoposti === 'uusi@example.com').kirjautunut, false);
  await v.kirjaudu({ sahkoposti: 'seura@example.com' });
  assert.equal((await v.istunto()).saaLuoda, true);
  const { id } = await v.luoKilpailu(uusi);
  assert.equal((await v.kilpailu(id)).rooli, 'omistaja');
});

test('vain testikilpailun voi poistaa, ja vahvistus on kilpailun nimi', async () => {
  const v = await kirjautunut();
  const { id } = await v.luoKilpailu({ kilpailu: { nimi: 'Koe', tyyppi: 'COMPAK', alku: '2027-01-01' }, layoutit: [], asemat: [] });
  await assert.rejects(() => v.poistaKilpailu(id, 'Koe'), /Vain testikilpailun/);
  await v.paivitaKilpailu(id, { testi: true }, 1);
  await assert.rejects(() => v.poistaKilpailu(id, 'Ko'), /kilpailun nimi/);
  await v.tallennaJasen(id, { sahkoposti: 'toimisto@example.com', rooli: 'toimisto' });
  await v.kirjaudu({ sahkoposti: 'toimisto@example.com' });
  await assert.rejects(() => v.poistaKilpailu(id, 'Koe'), OikeusVirhe);
  await v.kirjaudu({ sahkoposti: 'tero@example.com' });
  assert.equal((await v.poistaKilpailu(id, ' Koe ')).poistettu, id);
  assert.ok(!(await v.kilpailut()).some((k) => k.id === id));
});

test('kilpailun kopio: radat ja asetukset mukaan, ampujat ja tulokset eivät', async () => {
  const v = await kirjautunut();
  const lahde = await v.kilpailu('esim-compak');
  const { id } = await v.kopioiKilpailu('esim-compak', { nimi: 'Kopio 2027', alku: '2027-08-01', loppu: '', materiaalit: true, jasenet: false });
  const k = await v.kilpailu(id);
  assert.equal(k.kilpailu.nimi, 'Kopio 2027');
  assert.equal(k.kilpailu.loppu, '2027-08-01');
  assert.equal(k.kilpailu.tyyppi, lahde.kilpailu.tyyppi);
  assert.equal(k.kilpailu.asetukset.KILPAILUNSTATUS, 'UPCOMING');
  assert.equal(k.kilpailu.asetukset.ALKUPAIVA, '2027-08-01');
  assert.deepEqual(k.layoutit, lahde.layoutit);
  assert.deepEqual(k.asemat, lahde.asemat);
  assert.equal(k.osallistujat.length, 0);
  assert.deepEqual(k.jasenet.map((j) => j.sahkoposti), ['tero@example.com']);
  assert.ok(lahde.osallistujat.length > 0);
});

test('kilpailun kopio: ampujat vain testikilpailuun', async () => {
  const v = await kirjautunut();
  const lahde = await v.kilpailu('esim-compak');
  await assert.rejects(() => v.kopioiKilpailu('esim-compak', { nimi: 'X', alku: '2027-08-01', ampujat: true }), /testikilpailuun/);
  const { id } = await v.kopioiKilpailu('esim-compak', { nimi: 'Testi', alku: '2027-08-01', testi: true, ampujat: true });
  const k = await v.kilpailu(id);
  assert.deepEqual(k.osallistujat.map((o) => o.nimi), lahde.osallistujat.map((o) => o.nimi));
  assert.deepEqual(k.tulokset, {});
});

test('kilpailun kopio tuloksineen testikilpailuun', async () => {
  const v = await kirjautunut();
  const lahde = await v.kilpailu('esim-compak');
  await assert.rejects(() => v.kopioiKilpailu('esim-compak', { nimi: 'X', alku: '2027-08-01', tulokset: true }), /testikilpailuun/);
  const { id } = await v.kopioiKilpailu('esim-compak', { nimi: 'Tulokset', alku: '2027-08-01', testi: true, tulokset: true });
  const k = await v.kilpailu(id);
  assert.equal(Object.keys(k.tulokset).length, Object.keys(lahde.tulokset).length);
  const [solu, t] = Object.entries(k.tulokset)[0];
  assert.ok(k.osallistujat.some((o) => solu.startsWith(`${o.id}:`)));
  assert.equal(typeof t.osumat, 'number');
  await assert.rejects(() => v.paivitaKilpailu(id, { testi: false }, k.kilpailu.versio), /pysyy testikilpailuna/);
});
