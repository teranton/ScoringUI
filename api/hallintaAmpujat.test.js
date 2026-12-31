// Ampujarekisteri ja ampujahaku tietokannassa (api/_lib/ampujarekisteri.js, api/_lib/ampujahaku.js).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { TESTIKANTA, alustaTestikanta } from '../db/testit/testikanta.js';

process.env.HALLINTA_SALAISUUS = 'testisalaisuus-joka-on-vahintaan-32-merkkia';
process.env.HALLINTA_PAAKAYTTAJAT = 'tero@example.com';

const { luoKasittelija } = await import('./hallinta.js');
const handler = luoKasittelija({ tarkistaToken: async (token) => ({ sahkoposti: String(token).slice(3), nimi: null }) });

async function kutsu(toiminto, { runko, kysely = {}, evaste = '' } = {}) {
  const res = { statusCode: 200, headers: {} };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  res.status = (s) => { res.statusCode = s; return res; };
  res.json = (b) => { res.body = b; return res; };
  await handler({ method: runko ? 'POST' : 'GET', query: { toiminto, ...kysely }, body: runko,
    headers: { host: 'localhost:3000', cookie: evaste, ...(runko ? { 'x-hallinta': '1' } : {}) } }, res);
  return res;
}
async function kirjaudu(sahkoposti) {
  const res = await kutsu('kirjaudu', { runko: { idToken: `ok:${sahkoposti}` } });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  return res.headers['set-cookie'].split(';')[0];
}
const ok = (res) => { assert.equal(res.statusCode, 200, JSON.stringify(res.body)); return res.body; };

let kanta;
before(async () => { if (TESTIKANTA) kanta = await alustaTestikanta(); });
after(async () => { await kanta?.lopeta(); });

test('ampujarekisteri: tallennus linkittää nimen ja seuran mukaan, haku näyttää vuodet, päätelty ID ei mene kisaan', { skip: !TESTIKANTA && 'TEST_DATABASE_URL puuttuu' }, async () => {
  const tero = await kirjaudu('tero@example.com');
  const kisa = async (nimi, alku, rivit, tulokset) => {
    const { id } = ok(await kutsu('luoKisa', { evaste: tero, runko: { nimi, tyyppi: 'COMPAK', alku, loppu: alku,
      layoutit: [{ nro: 1, nimi: 'Rata 1' }], asemat: [{ nro: 1, layout_nro: 1, maks: 25 }] } }));
    const { osallistujat } = ok(await kutsu('tallennaOsallistujat', { evaste: tero, runko: { id, rivit } }));
    ok(await kutsu('tallennaTulokset', { evaste: tero, runko: { id, muutokset: osallistujat.map((o, i) => ({ osallistuja_id: o.id, asema_nro: 1, osumat: tulokset[i], versio: 0 })) } }));
    return { id, osallistujat };
  };
  const k1 = await kisa('Kevätkisa', '2025-05-01', [
    { numero: 1, nimi: 'Aalto Aki', sarja: 'Y', seura: 'HaaAs', sportti_id: '1001' },
    { numero: 2, nimi: 'Uusi Ulla', sarja: 'Y', seura: 'OSUMA' },
    { numero: 3, nimi: 'Mäki Äijä', sarja: 'Y', seura: 'OSUMA', sportti_id: '3003' }
  ], [22, 24, 10]);
  const k2 = await kisa('Kesäkisa', '2026-06-01', [
    { numero: 1, nimi: 'Aki Aalto', sarja: 'Y', seura: 'Haapajärven Ampumaseura' },
    { numero: 2, nimi: 'Uusi Ulla', sarja: 'N', seura: 'OSUMA' },
    { numero: 3, nimi: 'Böök Bea', sarja: 'N', seura: 'OSUMA' },
    { numero: 4, nimi: 'äijä  MÄKI', sarja: 'Y', seura: 'OSUMA' }
  ], [25, 20, 23, 11]);
  // Ääkköset ja sanajärjestys: yhden kisan ajon SQL-esisuodatin löytää saman nimen kuin nimiAvain.
  const aija = k2.osallistujat.find((o) => o.numero === 4);
  assert.equal((await kanta.kysy('select henkilo_paatelty from osallistuja where id = $1', [aija.id]))[0].henkilo_paatelty, 'NIMI_SEURA');

  // Päätelty linkki ei näy kisan tiedoissa (Kiti käyttää vain varmoja).
  const malli = ok(await kutsu('kisa', { evaste: tero, kysely: { id: k2.id } }));
  const aki2 = malli.osallistujat.find((o) => o.numero === 1);
  assert.equal(aki2.sportti_id, null);
  const [rivi] = await kanta.kysy('select henkilo_id, henkilo_paatelty from osallistuja where id = $1', [aki2.id]);
  assert.equal(rivi.henkilo_paatelty, 'NIMI_SEURA');
  // Toinen tallennus (sportti_id tyhjä, kuten näkymä lähettää) ei irrota päättelyä.
  ok(await kutsu('tallennaOsallistujat', { evaste: tero, runko: { id: k2.id, rivit: [{ id: aki2.id, sportti_id: '', huom: 'x' }] } }));
  assert.equal((await kanta.kysy('select henkilo_paatelty from osallistuja where id = $1', [aki2.id]))[0].henkilo_paatelty, 'NIMI_SEURA');

  const haku = ok(await kutsu('ampujahaku', { evaste: tero, kysely: { haku: 'aalto' } }));
  assert.equal(haku.ampujat.length, 1);
  const aki = haku.ampujat[0];
  assert.equal(aki.sportti_id, '1001');
  assert.deepEqual(aki.tulokset.map((t) => [t.kilpailu, t.tulos, t.maks, t.sija, t.sarjassa, t.paatelty]),
    [['Kesäkisa', 25, 25, 1, 4, 'NIMI_SEURA'], ['Kevätkisa', 22, 25, 2, 3, null]]);
  assert.deepEqual(ok(await kutsu('ampujahaku', { evaste: tero, kysely: { haku: '1001' } })).ampujat.map((a) => a.tulokset.length), [2]);

  // Ilman Sportti-ID:tä: sama nimi ja seura on yksi ID:tön henkilö kahdessa kisassa.
  const ulla = ok(await kutsu('ampujahaku', { evaste: tero, kysely: { haku: 'ulla' } })).ampujat;
  assert.equal(ulla.length, 1);
  assert.equal(ulla[0].sportti_id, null);
  assert.deepEqual(ulla[0].tulokset.map((t) => t.paatelty), ['REKISTERI', 'REKISTERI']);
  // Sarja Y = kaikki ampujat (Akin 1/4 yllä), muut sarjat omina: Ulla 2/2 N-sarjassa.
  assert.deepEqual(ulla[0].tulokset.map((t) => [t.kilpailu, t.sarja, t.sija, t.sarjassa]), [['Kesäkisa', 'N', 2, 2], ['Kevätkisa', 'Y', 1, 3]]);

  // Ullan Sportti-ID löytyy: toinenkin kisa siirtyy ID:lliseen henkilöön, ID:tön henkilö poistuu.
  const ulla1 = k1.osallistujat.find((o) => o.numero === 2);
  ok(await kutsu('tallennaOsallistujat', { evaste: tero, runko: { id: k1.id, rivit: [{ id: ulla1.id, sportti_id: '2002' }] } }));
  const esikatselu = ok(await kutsu('ampujarekisteri', { evaste: tero })).rekisteri;
  assert.equal(esikatselu.muuttuvia, 1);
  const ajo = ok(await kutsu('paivitaAmpujarekisteri', { evaste: tero, runko: {} })).rekisteri;
  assert.equal(ajo.muuttuvia, 1);
  assert.equal(ok(await kutsu('ampujarekisteri', { evaste: tero })).rekisteri.muuttuvia, 0);
  const ullaNyt = ok(await kutsu('ampujahaku', { evaste: tero, kysely: { haku: 'ulla' } })).ampujat;
  assert.equal(ullaNyt.length, 1);
  assert.equal(ullaNyt[0].sportti_id, '2002');
  assert.equal((await kanta.kysy(`select count(*)::int as n from henkilo where sportti_id is null`))[0].n, 1); // vain Bea

  // Koko rekisterin ajo ei kirjoita päätelmää rivin yli, joka on muuttunut lukemisen jälkeen.
  const { paivitaAmpujarekisteri } = await import('./_lib/ampujarekisteri.js');
  const bea = k2.osallistujat.find((o) => o.numero === 3);
  await kanta.kysy('update osallistuja set henkilo_id = null, henkilo_paatelty = null where id = $1', [bea.id]);
  const asiakas = await kanta.allas.connect();
  try {
    let luettu = false;
    const vali = { query: async (sql, p) => {
      const r = await asiakas.query(sql, p);
      // Lukemisen jälkeen toinen tallennus antaa Bealle Sportti-ID:n (varma linkki).
      if (!luettu && /from osallistuja o join kilpailu k/.test(sql)) {
        luettu = true;
        const [h] = await kanta.kysy(`insert into henkilo (sportti_id, nimi) values ('4004', 'Böök Bea') returning id`);
        await kanta.kysy('update osallistuja set henkilo_id = $2 where id = $1', [bea.id, h.id]);
      }
      return r;
    } };
    await paivitaAmpujarekisteri(vali);
  } finally {
    asiakas.release();
  }
  const [beaNyt] = await kanta.kysy('select h.sportti_id, o.henkilo_paatelty from osallistuja o join henkilo h on h.id = o.henkilo_id where o.id = $1', [bea.id]);
  assert.deepEqual(beaNyt, { sportti_id: '4004', henkilo_paatelty: null });

  // Muu järjestäjä näkee vain kisat, joissa hän on toimistossa; kirjurina ei mitään.
  ok(await kutsu('tallennaJasenet', { evaste: tero, runko: { id: k1.id, jasenet: [
    { sahkoposti: 'tero@example.com', rooli: 'omistaja' }, { sahkoposti: 'toimisto@example.com', rooli: 'toimisto' }] } }));
  ok(await kutsu('tallennaJasenet', { evaste: tero, runko: { id: k2.id, jasenet: [
    { sahkoposti: 'tero@example.com', rooli: 'omistaja' }, { sahkoposti: 'kirjuri@example.com', rooli: 'kirjuri' }] } }));
  const toimisto = await kirjaudu('toimisto@example.com');
  const oma = ok(await kutsu('ampujahaku', { evaste: toimisto, kysely: { haku: 'aalto' } }));
  assert.deepEqual(oma.ampujat[0].tulokset.map((t) => t.kilpailu), ['Kevätkisa']);
  assert.equal((await kutsu('ampujahaku', { evaste: await kirjaudu('kirjuri@example.com'), kysely: { haku: 'aalto' } })).statusCode, 403);
  assert.equal((await kutsu('paivitaAmpujarekisteri', { evaste: toimisto, runko: {} })).statusCode, 403);
});
