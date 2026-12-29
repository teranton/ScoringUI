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
  // Vanhentuneen istunnon eväste poistuu uloskirjautumalla (ei 401).
  const ulos = await kutsu('kirjauduUlos', { runko: {}, evaste: 'tt_hallinta=vanha' });
  assert.equal(ulos.statusCode, 200);
  assert.match(ulos.headers['set-cookie'], /Max-Age=0/);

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
  assert.deepEqual(uudelleen.body.ohitetut, [{ avain: 'a1', osallistuja_id: aki.id, asema_nro: 1, osumat: 24, versio: 1 }]);
  assert.equal(uudelleen.body.ristiriidat.length, 1);
  assert.equal(uudelleen.body.ristiriidat[0].nykyinen.osumat, 22);
  const liikaa = await kutsu('tallennaTulokset', { evaste: tero, runko: { id, muutokset: [
    { osallistuja_id: aki.id, asema_nro: 2, osumat: 26, avain: 'yli' }, { osallistuja_id: bea.id, asema_nro: 2, osumat: 21, versio: 0, avain: 'b3' }
  ] } });
  assert.equal(liikaa.statusCode, 200);
  assert.deepEqual(liikaa.body.virheet.map((v) => [v.avain, v.status]), [['yli', 400]]);
  assert.equal(liikaa.body.tallennetut[0].avain, 'b3');

  // Kirjuri: saa kirjata tuloksia, ei muokata osallistujia, ei näe yksityisiä tietoja.
  const jasenet = await kutsu('tallennaJasenet', { evaste: tero, runko: { id, jasenet: [
    { sahkoposti: 'tero@example.com', rooli: 'omistaja' }, { sahkoposti: 'Kirjuri@Example.com', rooli: 'kirjuri' }
  ] } });
  assert.equal(jasenet.statusCode, 200, JSON.stringify(jasenet.body));
  const kirjuri = await kirjaudu('kirjuri@example.com');
  const kirjurinTulos = await kutsu('tallennaTulokset', { evaste: kirjuri, runko: { id, muutokset: [{ osallistuja_id: aki.id, asema_nro: 2, osumat: 25, versio: 0 }] } });
  assert.equal(kirjurinTulos.statusCode, 200, JSON.stringify(kirjurinTulos.body));
  assert.equal((await kutsu('tallennaOsallistujat', { evaste: kirjuri, runko: { id, rivit: [{ nimi: 'Uusi' }] } })).statusCode, 403);
  const ratko = await kutsu('tallennaRatkot', { evaste: kirjuri, runko: { id, rivit: [{ id: bea.id, ratko1: 7 }] } });
  assert.equal(ratko.statusCode, 200, JSON.stringify(ratko.body));
  assert.equal(ratko.body.osallistujat[0].ratko1, 7);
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

  // Pelkän Sportti-ID:n muutos ja numeroiden vaihto samassa tallennuksessa (rajoite tarkistetaan vasta lopussa).
  const sportti = await kutsu('tallennaOsallistujat', { evaste: tero, runko: { id, rivit: [{ id: bea.id, sportti_id: '456' }] } });
  assert.equal(sportti.statusCode, 200, JSON.stringify(sportti.body));
  const vaihto = await kutsu('tallennaOsallistujat', { evaste: tero, runko: { id, rivit: [{ id: aki.id, numero: 2 }, { id: bea.id, numero: 1 }] } });
  assert.equal(vaihto.statusCode, 200, JSON.stringify(vaihto.body));
  assert.deepEqual(vaihto.body.osallistujat.map((o) => [o.id, o.numero]), [[aki.id, 2], [bea.id, 1]]);

  // Tuloksen poisto jättää version: vanhalla versiolla ei voi kirjoittaa uudelleen.
  const poisto = await kutsu('tallennaTulokset', { evaste: tero, runko: { id, muutokset: [{ osallistuja_id: aki.id, asema_nro: 1, osumat: null, versio: 1 }] } });
  assert.equal(poisto.body.tallennetut[0].versio, 2);
  const vanhallaVersiolla = await kutsu('tallennaTulokset', { evaste: tero, runko: { id, muutokset: [{ osallistuja_id: aki.id, asema_nro: 1, osumat: 20, versio: 0 }] } });
  assert.equal(vanhallaVersiolla.body.ristiriidat.length, 1);
  const poistonJalkeen = (await kutsu('kisa', { evaste: tero, kysely: { id } })).body.osallistujat.find((o) => o.id === aki.id);
  assert.deepEqual(poistonJalkeen.tulokset, { 2: 25 });
  assert.equal(poistonJalkeen.tulosVersiot[1], 2);

  // Ilmoittautumisen osittainen muutos ei tyhjennä muita kenttiä.
  const ilmo = await kutsu('tallennaIlmoittautumiset', { evaste: tero, runko: { id, rivit: [{ nimi: 'Cee Cecilia', sarja: 'N', seura: 'HAS', puhelin: '040' }] } });
  assert.equal(ilmo.statusCode, 200, JSON.stringify(ilmo.body));
  const ilmoId = ilmo.body.ilmoittautumiset[0].id;
  const varasija = await kutsu('tallennaIlmoittautumiset', { evaste: tero, runko: { id, rivit: [{ id: ilmoId, varasija: true }] } });
  assert.equal(varasija.statusCode, 200, JSON.stringify(varasija.body));
  assert.equal(varasija.body.ilmoittautumiset[0].seura, 'HAS');
  assert.equal(varasija.body.ilmoittautumiset[0].puhelin, '040');
  assert.equal(varasija.body.ilmoittautumiset[0].varasija, true);

  // Jaettu maksu: käteinen (KÄTEINEN kuten MAKSUTAVAT) + liikuntaetu.
  const jaettu = await kutsu('tallennaSaapuminen', { evaste: tero, runko: { id, osallistuja_id: aki.id, saapunut: '2027-05-01T08:00:00Z', maksutapa: 'KÄTEINEN', summa: 15, maksutapa2: 'LIIKUNTAETU', summa2: 30 } });
  assert.equal(jaettu.statusCode, 200, JSON.stringify(jaettu.body));
  assert.equal(jaettu.body.saapuminen.maksutapa, 'KÄTEINEN');
  assert.equal(Number(jaettu.body.saapuminen.summa2), 30);

  // Tuloksellista ampujaa ei poisteta ilman pakota-lippua; palautetuissa riveissä on Sportti-ID.
  const poistoTuloksin = await kutsu('tallennaOsallistujat', { evaste: tero, runko: { id, poista: [bea.id] } });
  assert.equal(poistoTuloksin.statusCode, 409, JSON.stringify(poistoTuloksin.body));
  assert.equal(vaihto.body.osallistujat.find((o) => o.id === bea.id).sportti_id, '456');
  const lista = await kutsu('kisat', { evaste: tero });
  const listalla = lista.body.kisat.find((k) => k.id === id);
  assert.equal(listalla.kilpailunstatus, 'UPCOMING');
  assert.equal(listalla.osallistujia, 2);

  // Luonti rakenteineen yhdessä tapahtumassa: virheellinen rakenne ei jätä kisaa.
  const ennen = (await kanta.kysy('select count(*)::int as n from kilpailu'))[0].n;
  const huono = await kutsu('luoKisa', { evaste: tero, runko: { nimi: 'Rikki', tyyppi: 'ESP', layoutit: [{ nro: 1 }], asemat: [{ nro: 1, layout_nro: 9 }] } });
  assert.equal(huono.statusCode, 400, JSON.stringify(huono.body));
  assert.equal((await kanta.kysy('select count(*)::int as n from kilpailu'))[0].n, ennen);
  const hyva = await kutsu('luoKisa', { evaste: tero, runko: { nimi: 'Ehjä', tyyppi: 'ESP', layoutit: [{ nro: 1 }], asemat: [{ nro: 1, layout_nro: 1, maks: 8 }] } });
  assert.equal(hyva.statusCode, 200, JSON.stringify(hyva.body));
  assert.equal((await kanta.kysy('select count(*)::int as n from asema where kilpailu_id = $1', [hyva.body.id]))[0].n, 1);

  // Finaali: sarjan ottelut korvataan, ratko tallentuu ja palautuu mallissa.
  const finaali = await kutsu('tallennaFinaali', { evaste: tero, runko: { id, sarjat: ['A'], ottelut: [
    { sarja: 'A', kierros: 'Finaali', ottelu_nro: 1, siemen_a: 1, siemen_b: 2, nimi_a: 'Aa', nimi_b: 'Bb', tulos_a: 20, tulos_b: 20, voittaja: 'B', ratko: '3–2' }
  ] } });
  assert.equal(finaali.statusCode, 200, JSON.stringify(finaali.body));
  const finaaliMalli = await kutsu('kisa', { evaste: tero, kysely: { id } });
  assert.deepEqual(finaaliMalli.body.finaali.map((o) => [o.kierros, o.voittaja, o.ratko]), [['Finaali', 'B', '3–2']]);

  const loki = await kutsu('loki', { evaste: tero, kysely: { id } });
  assert.ok(loki.body.loki.some((r) => r.taulu === 'tulos'));
  const versio = (await kanta.kysy('select versio from kilpailu where id = $1', [id]))[0].versio;
  assert.ok(versio > 5, `kilpailun versio kasvaa muutoksista (${versio})`);
});

test('hallinta: hyväksytty järjestäjä luo omia kisoja, ei saa muiden kisoihin oikeuksia', { skip: tietokanta.ohita && 'TEST_DATABASE_URL puuttuu' }, async () => {
  const tero = await kirjaudu('tero@example.com');
  const teronKisa = (await kutsu('luoKisa', { evaste: tero, runko: { nimi: 'Teron kisa', tyyppi: 'COMPAK' } })).body.id;

  // Ennen hyväksyntää: ei kirjautumista (ei jäsenyyksiä), eikä järjestäjälistaa muille kuin pääkäyttäjälle.
  assert.equal((await kutsu('kirjaudu', { runko: { idToken: 'ok:seura@example.com' } })).statusCode, 403);
  const hyvaksy = await kutsu('tallennaJarjestaja', { evaste: tero, runko: { sahkoposti: ' Seura@Example.com ', luontioikeus: true } });
  assert.equal(hyvaksy.statusCode, 200, JSON.stringify(hyvaksy.body));
  assert.equal(hyvaksy.body.jarjestaja.luontioikeus, true);

  const seura = await kirjaudu('seura@example.com');
  const istunto = await kutsu('istunto', { evaste: seura });
  assert.deepEqual(istunto.body.kayttaja, { sahkoposti: 'seura@example.com', nimi: null, paakayttaja: false, saaLuoda: true });
  assert.equal((await kutsu('jarjestajat', { evaste: seura })).statusCode, 403);
  assert.equal((await kutsu('tallennaJarjestaja', { evaste: seura, runko: { sahkoposti: 'kaveri@example.com', luontioikeus: true } })).statusCode, 403);
  assert.equal((await kutsu('tallennaSeurat', { evaste: seura, runko: { seurat: [{ nimi: 'X' }] } })).statusCode, 403);

  // Oma kisa: omistaja. Muiden kisat: ei näy listassa eikä aukea.
  const oma = await kutsu('luoKisa', { evaste: seura, runko: { nimi: 'Seuran kisa', tyyppi: 'SPORTING' } });
  assert.equal(oma.statusCode, 200, JSON.stringify(oma.body));
  const kisat = (await kutsu('kisat', { evaste: seura })).body.kisat;
  assert.deepEqual(kisat.map((k) => [k.id, k.rooli]), [[oma.body.id, 'omistaja']]);
  assert.equal((await kutsu('kisa', { evaste: seura, kysely: { id: teronKisa } })).statusCode, 403);
  assert.equal((await kutsu('tallennaJasenet', { evaste: seura, runko: { id: teronKisa, jasenet: [{ sahkoposti: 'seura@example.com', rooli: 'omistaja' }] } })).statusCode, 403);
  assert.equal((await kutsu('tallennaKisa', { evaste: seura, runko: { id: teronKisa, muutokset: { nimi: 'Kaapattu' } } })).statusCode, 403);

  // Kutsuttu näkyy omistajalle, kirjautunut vasta kirjautumisen jälkeen.
  await kutsu('tallennaJasenet', { evaste: seura, runko: { id: oma.body.id, jasenet: [
    { sahkoposti: 'seura@example.com', rooli: 'omistaja' }, { sahkoposti: 'kirjuri2@example.com', rooli: 'kirjuri' }] } });
  const ennen = (await kutsu('kisa', { evaste: seura, kysely: { id: oma.body.id } })).body.jasenet;
  assert.equal(ennen.find((j) => j.sahkoposti === 'kirjuri2@example.com').kirjautunut, false);
  assert.equal(ennen.find((j) => j.sahkoposti === 'seura@example.com').kirjautunut, true);
  // Kirjuri ei saa luoda kisoja eikä näe muita.
  const kirjuri = await kirjaudu('kirjuri2@example.com');
  assert.equal((await kutsu('luoKisa', { evaste: kirjuri, runko: { nimi: 'X', tyyppi: 'COMPAK' } })).statusCode, 403);
  const jalkeen = (await kutsu('kisa', { evaste: seura, kysely: { id: oma.body.id } })).body.jasenet;
  assert.equal(jalkeen.find((j) => j.sahkoposti === 'kirjuri2@example.com').kirjautunut, true);

  // Pääkäyttäjän lista: ympäristön pääkäyttäjä ja hyväksytty järjestäjä omistajuuksineen.
  const lista = (await kutsu('jarjestajat', { evaste: tero })).body.jarjestajat;
  assert.deepEqual(lista.map((j) => [j.sahkoposti, j.paakayttaja, j.luontioikeus]),
    [['seura@example.com', false, true], ['tero@example.com', true, false]]);
  assert.equal(lista[0].omistaja, 1);
  assert.ok(lista.find((j) => j.sahkoposti === 'seura@example.com').kirjautunut);

  // Luvan peruminen: uusia ei synny, oma kisa jää.
  await kutsu('tallennaJarjestaja', { evaste: tero, runko: { sahkoposti: 'seura@example.com', luontioikeus: false } });
  assert.equal((await kutsu('luoKisa', { evaste: seura, runko: { nimi: 'Toinen', tyyppi: 'COMPAK' } })).statusCode, 403);
  assert.equal((await kutsu('kisa', { evaste: seura, kysely: { id: oma.body.id } })).statusCode, 200);
  assert.equal((await kutsu('tallennaJarjestaja', { evaste: tero, runko: { sahkoposti: 'ei osoite', luontioikeus: true } })).statusCode, 400);
});
