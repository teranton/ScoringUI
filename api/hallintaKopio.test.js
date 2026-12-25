import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { TESTIKANTA, alustaTestikanta } from '../db/testit/testikanta.js';
import { PNG, muistiBlob } from './_lib/materiaalitTesti.js';
import { laskeTulokset } from '../src/tietokanta/tuloslaskenta.js';

process.env.HALLINTA_SALAISUUS = 'testisalaisuus-joka-on-vahintaan-32-merkkia';
process.env.HALLINTA_PAAKAYTTAJAT = 'tero@example.com';
process.env.BLOB_READ_WRITE_TOKEN = 'testi';

const { asetaBlob } = await import('./_lib/materiaalit.js');
const { luoKasittelija } = await import('./hallinta.js');
const handler = luoKasittelija({ tarkistaToken: async (token) => ({ sahkoposti: String(token).slice(3), nimi: null }) });

function vastaus() {
  const res = { statusCode: 200, headers: {}, body: undefined };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  res.status = (s) => { res.statusCode = s; return res; };
  res.json = (b) => { res.body = b; return res; };
  return res;
}

async function kutsu(toiminto, { runko, kysely = {}, evaste = '' } = {}) {
  const req = { method: runko ? 'POST' : 'GET', query: { toiminto, ...kysely }, body: runko, headers: { host: 'localhost:3000', cookie: evaste, ...(runko ? { 'x-hallinta': '1' } : {}) } };
  const res = vastaus();
  await handler(req, res);
  return res;
}

async function kirjaudu(sahkoposti) {
  const res = await kutsu('kirjaudu', { runko: { idToken: `ok:${sahkoposti}` } });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  return res.headers['set-cookie'].split(';')[0];
}

const ohita = !TESTIKANTA;
let kanta;
before(async () => { if (!ohita) kanta = await alustaTestikanta(); });
after(async () => { await kanta?.lopeta(); asetaBlob(null); });

test('hallinta: uusi kisa vanhan pohjalta (rakenne, asetukset, materiaalit, pohjat, järjestäjät; ampujat vain testiin)', { skip: ohita && 'TEST_DATABASE_URL puuttuu' }, async () => {
  const blob = muistiBlob();
  asetaBlob(blob);
  const tero = await kirjaudu('tero@example.com');
  const r = await kutsu('luoKisa', { evaste: tero, runko: { tyyppi: 'SPORTING', nimi: 'Kevät 2026', alku: '2026-05-01', loppu: '2026-05-02', paikka: 'Hyvinkää', joukkuekisa: true,
    asetukset: { KILPAILUNSTATUS: 'FINISHED', ALOITUS_AIKA: '08:30', POISTETUT_KIEKOT: '3/12', ALKUPAIVA: '2026-05-01' } } });
  const vanha = r.body.id;
  await kutsu('tallennaRakenne', { evaste: tero, runko: { id: vanha, layoutit: [{ nro: 1, nimi: 'Metsä', paiva: 1 }, { nro: 2, nimi: 'Pelto', paiva: 2 }],
    asemat: [{ nro: 1, layout_nro: 1, maks: 25, nimi: 'A' }, { nro: 2, layout_nro: 2, maks: 25 }] } });
  await kutsu('tallennaOsallistujat', { evaste: tero, runko: { id: vanha, rivit: [{ numero: 1, nimi: 'Ampuja Antti', sarja: 'Y' }] } });
  assert.equal((await kutsu('lataaMateriaali', { evaste: tero, runko: { id: vanha, tyyppi: 'LOGO', nimi: 'Seura', tiedosto: PNG.toString('base64') } })).statusCode, 200);
  await kutsu('tallennaMateriaalit', { evaste: tero, runko: { id: vanha, tunnetut: [], materiaalit: [{ tyyppi: 'OHJE', nimi: 'Säännöt', url: 'https://example.com/s.pdf' }] } });
  const pohja = await kutsu('tallennaTulostepohja', { evaste: tero, runko: { id: vanha, nimi: 'Lappu', pohja: { leveysMm: 148, korkeusMm: 105, elementit: [] } } });
  assert.equal(pohja.statusCode, 200, JSON.stringify(pohja.body));
  await kutsu('tallennaKisa', { evaste: tero, runko: { id: vanha, muutokset: { asetukset: { NUMEROLAPPU_POHJA: String(pohja.body.pohja.id) } } } });
  await kutsu('tallennaJasenet', { evaste: tero, runko: { id: vanha, jasenet: [{ sahkoposti: 'tero@example.com', rooli: 'omistaja' }, { sahkoposti: 'toimisto@example.com', rooli: 'toimisto' }] } });
  // Taulukosta tuotu lähde: kopio on silti tietokantakisa.
  await kanta.kysy(`update kilpailu set sheet_id = 'taulukko_1234567890abcdef' where id = $1`, [vanha]);

  const kopio = await kutsu('kopioiKisa', { evaste: tero, runko: { lahde: vanha, nimi: 'Kevät 2027', alku: '2027-05-01', loppu: '2027-05-02', materiaalit: true, pohjat: true, jasenet: true } });
  assert.equal(kopio.statusCode, 200, JSON.stringify(kopio.body));
  assert.deepEqual(kopio.body.varoitukset, []);
  const k = (await kutsu('kisa', { evaste: tero, kysely: { id: kopio.body.id } })).body;
  assert.equal(k.kilpailu.nimi, 'Kevät 2027');
  assert.equal(k.kilpailu.tyyppi, 'SPORTING');
  assert.equal(k.kilpailu.paikka, 'Hyvinkää');
  assert.equal(k.kilpailu.joukkuekisa, true);
  assert.equal(k.kilpailu.piilotettu, true);
  assert.equal(k.kilpailu.sheet_id, null);
  assert.equal(k.kilpailu.asetukset.KILPAILUNSTATUS, 'UPCOMING');
  assert.equal(k.kilpailu.asetukset.ALOITUS_AIKA, '08:30');
  assert.equal(k.kilpailu.asetukset.ALKUPAIVA, '2027-05-01');
  assert.equal('POISTETUT_KIEKOT' in k.kilpailu.asetukset, false);
  assert.deepEqual(k.layoutit.map((l) => [l.nro, l.nimi, l.paiva]), [[1, 'Metsä', 1], [2, 'Pelto', 2]]);
  assert.deepEqual(k.asemat.map((a) => [a.nro, a.layout_nro, a.maks, a.nimi]), [[1, 1, 25, 'A'], [2, 2, 25, null]]);
  assert.equal(k.osallistujat.length, 0);
  assert.deepEqual(k.jasenet.map((j) => [j.sahkoposti, j.rooli]).sort(), [['tero@example.com', 'omistaja'], ['toimisto@example.com', 'toimisto']]);
  // Ladattu logo on kopion oma tiedosto: vanhan kisan tiedostot eivät ole kopion käytössä.
  const logo = k.materiaalit.find((m) => m.tyyppi === 'LOGO');
  assert.ok(logo.url.includes(`${kopio.body.id}/`), logo.url);
  assert.ok([...blob.tiedostot.keys()].some((p) => p.startsWith(`materiaalit/${kopio.body.id}/`)));
  assert.equal(k.materiaalit.find((m) => m.tyyppi === 'OHJE').url, 'https://example.com/s.pdf');
  const pohjat = (await kutsu('tulostepohjat', { evaste: tero, kysely: { id: kopio.body.id } })).body;
  const oma = pohjat.pohjat.find((p) => p.kilpailu_id === kopio.body.id);
  assert.ok(oma && String(oma.id) !== String(pohja.body.pohja.id));
  assert.equal(k.kilpailu.asetukset.NUMEROLAPPU_POHJA, String(oma.id));

  // Ilman valintoja: ei materiaaleja, pohjia eikä muita järjestäjiä; pohja-asetus pois.
  const pelkka = await kutsu('kopioiKisa', { evaste: tero, runko: { lahde: vanha, nimi: 'Pelkkä', alku: '2027-06-01' } });
  const p = (await kutsu('kisa', { evaste: tero, kysely: { id: pelkka.body.id } })).body;
  assert.equal(p.materiaalit.length, 0);
  assert.equal(p.jasenet.length, 1);
  assert.equal(p.kilpailu.loppu.slice(0, 10) >= '2027-06-01', true);
  assert.equal('NUMEROLAPPU_POHJA' in p.kilpailu.asetukset, false);

  // Ampujat vain testikilpailuun, ilman tuloksia; olematon päivä 400.
  assert.equal((await kutsu('kopioiKisa', { evaste: tero, runko: { lahde: vanha, nimi: 'A', alku: '2027-06-01', ampujat: true } })).statusCode, 400);
  assert.equal((await kutsu('kopioiKisa', { evaste: tero, runko: { lahde: vanha, nimi: 'A', alku: '2029-02-29' } })).statusCode, 400);
  await kutsu('tallennaOsallistujat', { evaste: tero, runko: { id: vanha, rivit: [{ numero: 2, nimi: 'Testi Tiina', sarja: 'N', huom: 'yksityinen' }] } });
  const ennen = (await kutsu('kisa', { evaste: tero, kysely: { id: vanha } })).body.osallistujat;
  await kutsu('tallennaTulokset', { evaste: tero, runko: { id: vanha, muutokset: [{ osallistuja_id: ennen[0].id, asema_nro: 1, osumat: 20 }] } });
  const testi = await kutsu('kopioiKisa', { evaste: tero, runko: { lahde: vanha, nimi: 'Testi', alku: '2027-06-01', testi: true, ampujat: true } });
  assert.equal(testi.statusCode, 200, JSON.stringify(testi.body));
  const tk = (await kutsu('kisa', { evaste: tero, kysely: { id: testi.body.id } })).body;
  assert.equal(tk.kilpailu.testi, true);
  assert.deepEqual(tk.osallistujat.map((o) => [o.numero, o.nimi, o.sarja, o.huom ?? null]), [[1, 'Ampuja Antti', 'Y', null], [2, 'Testi Tiina', 'N', null]]);
  assert.ok(tk.osallistujat.every((o) => Object.keys(o.tulokset).length === 0));
  const lahteenJai = (await kutsu('kisa', { evaste: tero, kysely: { id: vanha } })).body.osallistujat;
  assert.equal(lahteenJai.find((o) => o.numero === 1).tulokset[1], 20);
  // Tuloksineen: asematulokset, ratkot, tulostila, joukkueet ja finaali uusille ampujille; tila ja sijakaava säilyvät.
  await kanta.kysy(`update kilpailu set asetukset = asetukset || '{"SIJAKAAVA":"COUNTIFS"}'::jsonb where id = $1`, [vanha]);
  const a1 = ennen.find((o) => o.numero === 1).id;
  const a2 = ennen.find((o) => o.numero === 2).id;
  await kanta.kysy('update osallistuja set ratko1 = 5, tulostila = $2 where id = $1', [a1, null]);
  await kanta.kysy(`update osallistuja set tulostila = 'DNF' where id = $1`, [a2]);
  await kanta.kysy(`insert into joukkue (kilpailu_id, nimi, sarja) values ($1, 'Seura A', 'Y')`, [vanha]);
  await kanta.kysy(`insert into joukkue_jasen (joukkue_id, osallistuja_id) select id, $2 from joukkue where kilpailu_id = $1`, [vanha, a1]);
  await kanta.kysy(`insert into finaali_ottelu (kilpailu_id, sarja, kierros, ottelu_nro, osallistuja_a, osallistuja_b, nimi_a, nimi_b, tulos_a, tulos_b, voittaja)
    values ($1, 'Y', 'Finaali', 1, $2, $3, 'Ampuja Antti', 'Testi Tiina', 10, 9, 'A')`, [vanha, a1, a2]);
  assert.equal((await kutsu('kopioiKisa', { evaste: tero, runko: { lahde: vanha, nimi: 'T', alku: '2027-06-01', tulokset: true } })).statusCode, 400);
  const tuloksin = await kutsu('kopioiKisa', { evaste: tero, runko: { lahde: vanha, nimi: 'Tuloksin', alku: '2027-06-01', testi: true, tulokset: true } });
  assert.equal(tuloksin.statusCode, 200, JSON.stringify(tuloksin.body));
  const tt = (await kutsu('kisa', { evaste: tero, kysely: { id: tuloksin.body.id } })).body;
  const u1 = tt.osallistujat.find((o) => o.numero === 1);
  const u2 = tt.osallistujat.find((o) => o.numero === 2);
  assert.notEqual(String(u1.id), String(a1));
  assert.equal(u1.tulokset[1], 20);
  assert.equal(u1.ratko1, 5);
  assert.equal(u2.tulostila, 'DNF');
  assert.deepEqual(tt.joukkueet.map((j) => [j.nimi, j.jasenet.map(String)]), [['Seura A', [String(u1.id)]]]);
  assert.deepEqual(tt.finaali.map((f) => [String(f.osallistuja_a), String(f.osallistuja_b), f.voittaja]), [[String(u1.id), String(u2.id), 'A']]);
  assert.equal(tt.kilpailu.asetukset.SIJAKAAVA, 'COUNTIFS');
  assert.equal(tt.kilpailu.asetukset.KILPAILUNSTATUS, 'FINISHED');
  // Ilman tuloksia: ratkot ja tulostila jäävät pois.
  const ilman = (await kutsu('kisa', { evaste: tero, kysely: { id: (await kutsu('kopioiKisa', { evaste: tero,
    runko: { lahde: vanha, nimi: 'Ilman', alku: '2027-06-01', testi: true, ampujat: true } })).body.id } })).body;
  assert.ok(ilman.osallistujat.every((o) => o.ratko1 == null && !o.tulostila));
  assert.equal(ilman.joukkueet.length, 0);
  assert.equal(ilman.finaali.length, 0);


  assert.equal((await kutsu('poistaKisa', { evaste: tero, runko: { id: testi.body.id, vahvistus: 'Testi' } })).statusCode, 200);
  assert.equal((await kutsu('kisa', { evaste: tero, kysely: { id: vanha } })).body.osallistujat.length, 2);

  // Toimisto kopioi rakenteen, mutta ei järjestäjiä; ilman luontioikeutta ei mitään.
  const toimisto = await kirjaudu('toimisto@example.com');
  assert.equal((await kutsu('kopioiKisa', { evaste: toimisto, runko: { lahde: vanha, nimi: 'X', alku: '2027-06-01' } })).statusCode, 403);
  await kutsu('tallennaJarjestaja', { evaste: tero, runko: { sahkoposti: 'toimisto@example.com', luontioikeus: true } });
  const toimisto2 = await kirjaudu('toimisto@example.com');
  assert.equal((await kutsu('kopioiKisa', { evaste: toimisto2, runko: { lahde: vanha, nimi: 'X', alku: '2027-06-01', jasenet: true } })).statusCode, 403);
  const oma2 = await kutsu('kopioiKisa', { evaste: toimisto2, runko: { lahde: vanha, nimi: 'Toimiston', alku: '2027-06-01' } });
  assert.equal(oma2.statusCode, 200, JSON.stringify(oma2.body));
  // Ranking-kausi ei kopioidu tällä.
  const kausi = await kutsu('luoKisa', { evaste: tero, runko: { tyyppi: 'RANKING', nimi: 'Ranking 2026' } });
  assert.equal((await kutsu('kopioiKisa', { evaste: tero, runko: { lahde: kausi.body.id, nimi: 'R', alku: '2027-01-01' } })).statusCode, 409);
});

test('hallinta: tasoituskisan testikopio tuloksineen antaa samat tasoitetut tulokset', { skip: ohita && 'TEST_DATABASE_URL puuttuu' }, async () => {
  const tero = await kirjaudu('tero@example.com');
  const r = await kutsu('luoKisa', { evaste: tero, runko: { tyyppi: 'COMPAK', nimi: 'Kinkkukisa', alku: '2026-12-12', loppu: '2026-12-12',
    asetukset: { KILPAILUNSTATUS: 'FINISHED', TASOITUKSET: 'M50 1 osuma, N50 4 osumaa' } } });
  const vanha = r.body.id;
  await kutsu('tallennaRakenne', { evaste: tero, runko: { id: vanha, layoutit: [{ nro: 1, nimi: 'Rata 1', paiva: 1 }, { nro: 2, nimi: 'Rata 2', paiva: 1 }],
    asemat: [{ nro: 1, layout_nro: 1, maks: 25 }, { nro: 2, layout_nro: 2, maks: 25 }] } });
  await kutsu('tallennaOsallistujat', { evaste: tero, runko: { id: vanha, rivit: [
    { numero: 1, nimi: 'Uutela Jouni', sarja: 'M' }, { numero: 2, nimi: 'Himanka Satu', sarja: 'N50' }, { numero: 3, nimi: 'Niemelä Erno', sarja: 'M50' }] } });
  const ennen = (await kutsu('kisa', { evaste: tero, kysely: { id: vanha } })).body;
  const id = (n) => ennen.osallistujat.find((o) => o.numero === n).id;
  const t = [[1, 20, 22], [2, 11, 23], [3, 9, 20]];
  await kutsu('tallennaTulokset', { evaste: tero, runko: { id: vanha, muutokset: t.flatMap(([n, a, b]) => [
    { osallistuja_id: id(n), asema_nro: 1, osumat: a }, { osallistuja_id: id(n), asema_nro: 2, osumat: b }]) } });
  const kopio = await kutsu('kopioiKisa', { evaste: tero, runko: { lahde: vanha, nimi: 'Kinkkukisa testi', alku: '2027-06-01', testi: true, tulokset: true } });
  assert.equal(kopio.statusCode, 200, JSON.stringify(kopio.body));
  const tulokset = async (kisa) => laskeTulokset((await kutsu('kisa', { evaste: tero, kysely: { id: kisa } })).body).henkilot
    .map((h) => [h.nimi, h.sija, h.tulos, h.osumat, h.tasoitus, h.asemat]);
  const alkuperainen = await tulokset(vanha);
  // Himanka: 11 + 4 = 15, 23 + 4 → 25 (katto); Niemelä 10 + 21.
  assert.deepEqual(alkuperainen, [
    ['Uutela Jouni', 1, 42, 42, 0, [20, 22]], ['Himanka Satu', 2, 40, 34, 6, [15, 25]], ['Niemelä Erno', 3, 31, 29, 2, [10, 21]]
  ]);
  assert.deepEqual(await tulokset(kopio.body.id), alkuperainen);
});
