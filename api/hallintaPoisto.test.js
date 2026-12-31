import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { TESTIKANTA, alustaTestikanta } from '../db/testit/testikanta.js';
import { PNG, muistiBlob } from './_lib/materiaalitTesti.js';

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

test('hallinta: testikisan poisto (omistaja, vahvistus nimellä, ampujat ja tiedostot)', { skip: ohita && 'TEST_DATABASE_URL puuttuu' }, async () => {
  const blob = muistiBlob();
  asetaBlob(blob);
  const tero = await kirjaudu('tero@example.com');
  const luo = async (runko) => {
    const r = await kutsu('luoKisa', { evaste: tero, runko: { tyyppi: 'COMPAK', alku: '2027-05-01', ...runko } });
    assert.equal(r.statusCode, 200, JSON.stringify(r.body));
    return r.body.id;
  };
  const oikea = await luo({ nimi: 'Oikea kisa' });
  // Ampuja, joka oli rekisterissä jo ennen testikisaa: jää, vaikka osallistui vain testikisaan.
  await kanta.kysy(`insert into henkilo (sportti_id, nimi) values ('900', 'Vanha Ville')`);
  const testi = await luo({ nimi: '  Testi joulu ', testi: true });

  const lisaa = (id, rivit) => kutsu('tallennaOsallistujat', { evaste: tero, runko: { id, rivit } });
  assert.equal((await lisaa(oikea, [{ numero: 1, nimi: 'Yhteinen Yrjö', sarja: 'Y', sportti_id: '100' }])).statusCode, 200);
  const o = await lisaa(testi, [
    { numero: 1, nimi: 'Yhteinen Yrjö', sarja: 'Y', sportti_id: '100' },
    { numero: 2, nimi: 'Testi Tiina', sarja: 'N', sportti_id: '200' },
    { numero: 3, nimi: 'Vanha Ville', sarja: 'Y', sportti_id: '900' }
  ]);
  assert.equal(o.statusCode, 200, JSON.stringify(o.body));
  await kutsu('tallennaRakenne', { evaste: tero, runko: { id: testi, layoutit: [{ nro: 1, nimi: 'Rata 1' }], asemat: [{ nro: 1, layout_nro: 1, maks: 25 }] } });
  assert.equal((await kutsu('tallennaTulokset', { evaste: tero, runko: { id: testi, muutokset: [{ osallistuja_id: o.body.osallistujat[0].id, asema_nro: 1, osumat: 20 }] } })).statusCode, 200);
  const b64 = PNG.toString('base64');
  assert.equal((await kutsu('lataaMateriaali', { evaste: tero, runko: { id: testi, tyyppi: 'LOGO', nimi: 'L', tiedosto: b64 } })).statusCode, 200);
  assert.equal((await kutsu('lataaMateriaali', { evaste: tero, runko: { id: oikea, tyyppi: 'LOGO', nimi: 'L', tiedosto: b64 } })).statusCode, 200);
  await kutsu('tallennaJasenet', { evaste: tero, runko: { id: testi, jasenet: [{ sahkoposti: 'tero@example.com', rooli: 'omistaja' }, { sahkoposti: 'toimisto@example.com', rooli: 'toimisto' }] } });
  const toimisto = await kirjaudu('toimisto@example.com');

  // Ei testikisa, toimisto, väärä tai puuttuva vahvistus: ei poistoa.
  assert.equal((await kutsu('poistaKisa', { evaste: tero, runko: { id: oikea, vahvistus: 'Oikea kisa' } })).statusCode, 409);
  assert.equal((await kutsu('poistaKisa', { evaste: toimisto, runko: { id: testi, vahvistus: 'Testi joulu' } })).statusCode, 403);
  assert.equal((await kutsu('poistaKisa', { evaste: tero, runko: { id: testi } })).statusCode, 400);
  assert.equal((await kutsu('poistaKisa', { evaste: tero, runko: { id: testi, vahvistus: 'Testi' } })).statusCode, 400);
  assert.equal((await kutsu('poistaKisa', { evaste: tero, runko: { id: 'kEiOle', vahvistus: 'x' } })).statusCode, 404);

  // Taulukosta tuotu testikisa ei poistu.
  const tuotu = await luo({ nimi: 'Tuotu', testi: true });
  await kanta.kysy(`update kilpailu set sheet_id = 'taulukko_1234567890abcdef' where id = $1`, [tuotu]);
  assert.equal((await kutsu('poistaKisa', { evaste: tero, runko: { id: tuotu, vahvistus: 'Tuotu' } })).statusCode, 409);

  const poisto = await kutsu('poistaKisa', { evaste: tero, runko: { id: testi, vahvistus: ' Testi joulu  ' } });
  assert.equal(poisto.statusCode, 200, JSON.stringify(poisto.body));
  assert.deepEqual(poisto.body, { poistettu: testi, nimi: 'Testi joulu', osallistujia: 3, ampujia: 1, tiedostoja: 1 });

  assert.equal((await kutsu('kisa', { evaste: tero, kysely: { id: testi } })).statusCode, 404);
  assert.deepEqual(await kanta.kysy('select count(*)::int as n from osallistuja where kilpailu_id = $1', [testi]), [{ n: 0 }]);
  assert.deepEqual((await kanta.kysy('select sportti_id from henkilo order by sportti_id')).map((h) => h.sportti_id), ['100', '900']);
  assert.deepEqual([...blob.tiedostot.keys()].map((p) => p.split('/')[1]), [oikea]);
  const [loki] = await kanta.kysy(`select kilpailu_id, avain, vanha, kayttaja from muutosloki where avain->>'poisto' = 'true'`);
  assert.equal(loki.kilpailu_id, null);
  assert.equal(loki.avain.id, testi);
  assert.equal(loki.vanha.osallistujia, 3);
  assert.equal(loki.kayttaja, 'tero@example.com');
  assert.equal((await kutsu('kisa', { evaste: tero, kysely: { id: oikea } })).statusCode, 200);
});

test('hallinta: testiksi merkitty kisa pois ampujahausta, poisto vie rekisterin ID:ttömät ampujat', { skip: ohita && 'TEST_DATABASE_URL puuttuu' }, async () => {
  const tero = await kirjaudu('tero@example.com');
  const luo = async (nimi) => (await kutsu('luoKisa', { evaste: tero, runko: { nimi, tyyppi: 'COMPAK', alku: '2027-06-01' } })).body.id;
  const oikea = await luo('Kesäkisa');
  const kokeilu = await luo('Kokeilu');
  assert.equal((await kutsu('tallennaOsallistujat', { evaste: tero, runko: { id: oikea, rivit: [{ numero: 1, nimi: 'Rekisteri Reijo', seura: 'OMAS', sarja: 'Y' }] } })).statusCode, 200);
  assert.equal((await kutsu('tallennaOsallistujat', { evaste: tero, runko: { id: kokeilu, rivit: [
    { numero: 1, nimi: 'Rekisteri Reijo', seura: 'OMAS', sarja: 'Y' }, { numero: 2, nimi: 'Kokeilu Kaisa', seura: 'SSG', sarja: 'N' }] } })).statusCode, 200);
  const haku = async (sana) => (await kutsu('ampujahaku', { evaste: tero, kysely: { haku: sana } })).body.ampujat;
  assert.equal((await haku('kaisa')).length, 1);
  assert.equal((await haku('reijo'))[0].tulokset.length, 2);

  // Testiksi merkintä: kisan osallistujat pois hausta heti.
  assert.equal((await kutsu('tallennaKisa', { evaste: tero, runko: { id: kokeilu, muutokset: { testi: true } } })).statusCode, 200);
  assert.deepEqual(await haku('kaisa'), []);
  assert.equal((await haku('reijo'))[0].tulokset.length, 1);

  // Poisto: vain tästä kisasta tullut rekisterin henkilö poistuu, toisessa kisassa oleva jää.
  const poisto = await kutsu('poistaKisa', { evaste: tero, runko: { id: kokeilu, vahvistus: 'Kokeilu' } });
  assert.equal(poisto.statusCode, 200, JSON.stringify(poisto.body));
  assert.equal(poisto.body.ampujia, 1);
  const nimet = (await kanta.kysy(`select nimi from henkilo where nimi in ('Rekisteri Reijo', 'Kokeilu Kaisa')`)).map((h) => h.nimi);
  assert.deepEqual(nimet, ['Rekisteri Reijo']);
  assert.equal((await haku('reijo'))[0].tulokset.length, 1);
});
