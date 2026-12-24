import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { TESTIKANTA, alustaTestikanta } from '../db/testit/testikanta.js';

process.env.HALLINTA_SALAISUUS = 'testisalaisuus-joka-on-vahintaan-32-merkkia';
process.env.HALLINTA_PAAKAYTTAJAT = 'tero@example.com';

const { luoKasittelija } = await import('./hallinta.js');
const handler = luoKasittelija({
  tarkistaToken: async (token) => {
    if (!String(token).startsWith('ok:')) throw new Error('väärä token');
    return { sahkoposti: String(token).slice(3), nimi: null };
  }
});

function vastaus() {
  const res = { statusCode: 200, headers: {}, body: undefined };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  res.status = (s) => { res.statusCode = s; return res; };
  res.json = (b) => { res.body = b; return res; };
  res.end = () => res;
  return res;
}

async function kutsu(toiminto, { runko, kysely = {}, evaste = '', metodi = runko ? 'POST' : 'GET', otsakkeet = {} } = {}) {
  const req = {
    method: metodi, query: { toiminto, ...kysely }, body: runko,
    headers: { host: 'localhost:3000', cookie: evaste, ...(metodi === 'POST' ? { 'x-hallinta': '1' } : {}), ...otsakkeet }
  };
  const res = vastaus();
  await handler(req, res);
  return res;
}

async function kirjaudu(sahkoposti) {
  const res = await kutsu('kirjaudu', { runko: { idToken: `ok:${sahkoposti}` } });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  return res.headers['set-cookie'].split(';')[0];
}

const tietokanta = { ohita: !TESTIKANTA };
let kanta;
before(async () => { if (!tietokanta.ohita) kanta = await alustaTestikanta(); });
after(async () => { await kanta?.lopeta(); });

test('hallinta: kisan luonti, rakenne, osallistujat, tulokset, oikeudet', { skip: tietokanta.ohita && 'TEST_DATABASE_URL puuttuu' }, async () => {
  const vieras = await kutsu('kirjaudu', { runko: { idToken: 'ok:vieras@example.com' } });
  assert.equal(vieras.statusCode, 403);
  assert.equal((await kutsu('kirjaudu', { runko: { idToken: 'huono' } })).statusCode, 401);
  assert.equal((await kutsu('kisat')).statusCode, 401);

  const tero = await kirjaudu('tero@example.com');
  assert.equal((await kutsu('luoKisa', { runko: { nimi: 'X', tyyppi: 'COMPAK' }, evaste: tero, otsakkeet: { 'x-hallinta': '' } })).statusCode, 403);
  const luotu = await kutsu('luoKisa', { runko: { nimi: 'Testikisa', tyyppi: 'compak', alku: '2027-05-01', loppu: '2027-05-02', asetukset: { KILPAILUNSTATUS: 'UPCOMING' } }, evaste: tero });
  assert.equal(luotu.statusCode, 200, JSON.stringify(luotu.body));
  const id = luotu.body.id;
  assert.ok(id.length >= 20);

  const rakenne = await kutsu('tallennaRakenne', { evaste: tero, runko: {
    id, layoutit: [{ nro: 1, nimi: 'Rata 1', paiva: 1 }, { nro: 2, nimi: 'Rata 2', paiva: 2 }],
    asemat: [{ nro: 1, layout_nro: 1, maks: 25 }, { nro: 2, layout_nro: 2, maks: 25 }]
  } });
  assert.equal(rakenne.statusCode, 200, JSON.stringify(rakenne.body));

  const osall = await kutsu('tallennaOsallistujat', { evaste: tero, runko: { id, rivit: [
    { numero: 1, nimi: 'Aalto Aki', sarja: 'Y', seura: 'OMAS', sportti_id: '123', huom: 'maksaa paikalla' },
    { numero: 2, nimi: 'Böök Bea', sarja: 'N', seura: 'SSG' }
  ] } });
  assert.equal(osall.statusCode, 200, JSON.stringify(osall.body));
  const [aki, bea] = osall.body.osallistujat;

  const tulokset = await kutsu('tallennaTulokset', { evaste: tero, runko: { id, muutokset: [
    { osallistuja_id: aki.id, asema_nro: 1, osumat: 24, versio: 0, avain: 'a1' },
    { osallistuja_id: bea.id, asema_nro: 1, osumat: 22, versio: 0, avain: 'b1' }
  ] } });
  assert.equal(tulokset.statusCode, 200, JSON.stringify(tulokset.body));
  assert.equal(tulokset.body.tallennetut.length, 2);

  // Sama muutos uudelleen (offline-jono): ohitetaan. Vanhentunut versio: ristiriita. Yli maksimin: virhe.
  const uudelleen = await kutsu('tallennaTulokset', { evaste: tero, runko: { id, muutokset: [
    { osallistuja_id: aki.id, asema_nro: 1, osumat: 24, versio: 0, avain: 'a1' },
    { osallistuja_id: bea.id, asema_nro: 1, osumat: 23, versio: 0, avain: 'b2' }
  ] } });
  assert.deepEqual(uudelleen.body.ohitetut, [{ avain: 'a1' }]);
  assert.equal(uudelleen.body.ristiriidat.length, 1);
  assert.equal(uudelleen.body.ristiriidat[0].nykyinen.osumat, 22);
  const liikaa = await kutsu('tallennaTulokset', { evaste: tero, runko: { id, muutokset: [{ osallistuja_id: aki.id, asema_nro: 2, osumat: 26 }] } });
  assert.equal(liikaa.statusCode, 400);

  // Kirjuri: saa kirjata tuloksia, ei muokata osallistujia, ei näe yksityisiä tietoja.
  const jasenet = await kutsu('tallennaJasenet', { evaste: tero, runko: { id, jasenet: [
    { sahkoposti: 'tero@example.com', rooli: 'omistaja' }, { sahkoposti: 'Kirjuri@Example.com', rooli: 'kirjuri' }
  ] } });
  assert.equal(jasenet.statusCode, 200, JSON.stringify(jasenet.body));
  const kirjuri = await kirjaudu('kirjuri@example.com');
  const kirjurinTulos = await kutsu('tallennaTulokset', { evaste: kirjuri, runko: { id, muutokset: [{ osallistuja_id: aki.id, asema_nro: 2, osumat: 25, versio: 0 }] } });
  assert.equal(kirjurinTulos.statusCode, 200, JSON.stringify(kirjurinTulos.body));
  assert.equal((await kutsu('tallennaOsallistujat', { evaste: kirjuri, runko: { id, rivit: [{ nimi: 'Uusi' }] } })).statusCode, 403);
  const kirjurinKisa = await kutsu('kisa', { evaste: kirjuri, kysely: { id } });
  assert.equal(kirjurinKisa.body.rooli, 'kirjuri');
  assert.equal(kirjurinKisa.body.osallistujat[0].huom, undefined);
  assert.equal(kirjurinKisa.body.ilmoittautumiset, undefined);

  const teronKisa = await kutsu('kisa', { evaste: tero, kysely: { id } });
  const akiMallissa = teronKisa.body.osallistujat.find((o) => o.id === aki.id);
  assert.equal(akiMallissa.sportti_id, '123');
  assert.deepEqual(akiMallissa.tulokset, { 1: 24, 2: 25 });
  assert.equal(akiMallissa.tulosVersiot[1], 1);

  // Osallistujan versio-ristiriita.
  const ristiriita = await kutsu('tallennaOsallistujat', { evaste: tero, runko: { id, rivit: [{ id: aki.id, versio: 99, sarja: 'V' }] } });
  assert.equal(ristiriita.body.ristiriidat.length, 1);
  const kunnossa = await kutsu('tallennaOsallistujat', { evaste: tero, runko: { id, rivit: [{ id: aki.id, versio: akiMallissa.versio, sarja: 'V' }] } });
  assert.equal(kunnossa.body.osallistujat[0].sarja, 'V');

  // Toinen järjestäjä ei näe kisaa.
  await kanta.kysy(`insert into kayttaja (sahkoposti) values ('muu@example.com')`);
  await kanta.kysy(`insert into kilpailu (id, nimi, tyyppi) values ('muukisa', 'Muu', 'ESP')`);
  await kanta.kysy(`insert into kilpailu_jasen select 'muukisa', id, 'omistaja' from kayttaja where sahkoposti = 'muu@example.com'`);
  const muu = await kirjaudu('muu@example.com');
  assert.equal((await kutsu('kisa', { evaste: muu, kysely: { id } })).statusCode, 403);
  assert.deepEqual((await kutsu('kisat', { evaste: muu })).body.kisat.map((k) => k.id), ['muukisa']);

  const loki = await kutsu('loki', { evaste: tero, kysely: { id } });
  assert.ok(loki.body.loki.some((r) => r.taulu === 'tulos'));
  const versio = (await kanta.kysy('select versio from kilpailu where id = $1', [id]))[0].versio;
  assert.ok(versio > 5, `kilpailun versio kasvaa muutoksista (${versio})`);
});
