// Mobiilikirjaus tietokantakisassa: oikea api/kirjaus.js ja simulaattorin laite (sama tila kuin KirjausApp.jsx), taulukon
// sijaan Neon (api/_lib/kirjausTietokanta.js). Kortit tallentuvat kirjaus_valilehti-riveiksi ja valmis tulos tulos-tauluun.
import { after, before, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { TESTIKANTA, alustaTestikanta } from '../db/testit/testikanta.js';
import { luoAvain } from './_lib/kirjausAvain.js';
import { SimLaite } from '../simulaatio/laite.js';
import { kutsuKasittelijaa } from '../simulaatio/ajo.js';
import { tietokannanValilehdet, tyhjennaTietokantaValimuisti } from './_lib/tietokantaKisat.js';
import { parseCsvRows } from '../src/utils/csv.js';

const ohita = !TESTIKANTA && 'TEST_DATABASE_URL puuttuu';
const SALAISUUS = 'testisalaisuus-testisalaisuus-123456';
const ID = 'kmobiili_1234567890abcdef';
let kanta;
let kirjaus;

const onSallittuSheetId = Object.assign(async () => true, { kisa: () => ({}) });
mock.module('./_lib/sheetAllowlist.js', { namedExports: {
  onSallittuSheetId,
  normalisoiSheetId: (s) => s,
  torjuEiSallittuSheetId: async (sheetId, res) => {
    if (sheetId === ID || sheetId.startsWith('ksporting_')) return false;
    res.status(403).json({ error: 'ei rekisterissä' });
    return true;
  }
} });

before(async () => {
  if (ohita) return;
  process.env.NEON_LUKU = '1';
  process.env.KIRJAUS_SALAISUUS = SALAISUUS;
  kanta = await alustaTestikanta();
  const q = kanta.kysy;
  await q(`insert into kilpailu (id, nimi, tyyppi, alku, piilotettu, asetukset) values ($1, 'Mobiilitesti', 'COMPAK', '2026-06-06', false,
           '{"KILPAILUNSTATUS":"RUNNING","MOBIILI_TULOKSET":"SUORAAN","TOIMINTAHAIRIOT":"1","LAYOUT/PÄIVÄ":"1"}')`, [ID]);
  await q(`insert into layout (kilpailu_id, nro, nimi, paiva, ohjelma) values ($1, 1, 'Rata 1', 1, 'SSSD')`, [ID]);
  await q(`insert into asema (kilpailu_id, nro, layout_nro, maks) values ($1, 1, 1, 25)`, [ID]);
  await q(`insert into osallistuja (kilpailu_id, numero, nimi, sarja, seura) values
           ($1, 1, 'Aalto Aki', 'Y', 'OMAS'), ($1, 2, 'Böök Bea', 'N', 'SSG'), ($1, 3, 'Cee Cecilia', 'N', 'HAS')`, [ID]);
  await q(`insert into aikataulu_rivi (kilpailu_id, paiva, layout_nro, jarjestys, aika, numero, nimi) values
           ($1, 1, 1, 1, '09:00', 1, 'Aalto Aki'), ($1, 1, 1, 2, '09:04', 2, 'Böök Bea'), ($1, 1, 1, 3, '09:08', 3, 'Cee Cecilia')`, [ID]);
  kirjaus = await import('./kirjaus.js');
  kirjaus.tyhjennaKirjausMuisti();
});
after(async () => { await kanta?.lopeta(); });

test('mobiilikirjaus tietokantakisassa: avaus, otto, kortit ja suora tulos', { skip: ohita }, async () => {
  const koodi = luoAvain({ sheetId: ID, sarake: 1, voimassaAsti: Math.floor(Date.now() / 1000) + 3600 }, SALAISUUS);
  const laite = new SimLaite({ tunnus: 'testi-laite-1', koodi, api: (opts) => kutsuKasittelijaa(kirjaus.default, opts) });
  assert.equal(await laite.avaa(), true, laite.tapahtumat.join('\n'));
  assert.deepEqual(Object.values(laite.tila.avaus.nimet || {}).filter(Boolean).sort(), ['Aalto Aki', 'Böök Bea', 'Cee Cecilia']);
  assert.deepEqual((await laite.ota()).ok, true, laite.tapahtumat.join('\n'));

  // Aki osuu kaikkiin, Bea joka toiseen, Cecilia ei yhteenkään.
  const kuvio = { 1: () => 'X', 2: (i) => (i % 2 === 0 ? 'X' : 'O'), 3: () => 'O' };
  let kohta;
  while ((kohta = laite.kohta())) laite.merkitse(kuvio[kohta.nro](kohta.i));
  for (let k = 0; k < 5 && (await laite.laheta({ pakota: true })) !== 'ei'; k++);
  assert.equal(laite.lahettamatta(), 0, laite.tapahtumat.join('\n'));

  const tulokset = await kanta.kysy(`select o.numero, t.osumat, t.muokkaaja from tulos t join osallistuja o on o.id = t.osallistuja_id
    where o.kilpailu_id = $1 order by o.numero`, [ID]);
  assert.deepEqual(tulokset.map((r) => [r.numero, r.osumat, r.muokkaaja]), [[1, 25, 'mobiili'], [2, 13, 'mobiili'], [3, 0, 'mobiili']]);
  const valilehdet = (await kanta.kysy('select nimi from kirjaus_valilehti where kilpailu_id = $1 order by nimi', [ID])).map((r) => r.nimi);
  assert.ok(valilehdet.includes('MOBIILI Rata 1') && valilehdet.includes('MOBIILI_LAITTEET') && valilehdet.includes('MOBIILI_LOKI'), valilehdet.join());

  // Toimiston tulosta ei muuteta: korjattu kortti ei kirjoita käsin syötetyn päälle.
  await kanta.kysy(`update tulos set osumat = 24, muokkaaja = 'toimisto@example.com' where asema_nro = 1
    and osallistuja_id = (select id from osallistuja where kilpailu_id = $1 and numero = 1)`, [ID]);
  laite.korjaa(1, 0, 'O');
  for (let k = 0; k < 5 && (await laite.laheta({ pakota: true })) !== 'ei'; k++);
  const [aki] = await kanta.kysy(`select t.osumat from tulos t join osallistuja o on o.id = t.osallistuja_id where o.kilpailu_id = $1 and o.numero = 1`, [ID]);
  assert.equal(aki.osumat, 24);

  // Toinen laite ei saa rataa ilman PIN-koodia.
  const toinen = new SimLaite({ tunnus: 'testi-laite-2', koodi, api: (opts) => kutsuKasittelijaa(kirjaus.default, opts) });
  await toinen.avaa();
  assert.equal((await toinen.ota()).status, 409);

  // Julkinen luku (Radat live): kortit ja radan linja ilman laitetunnuksia ja PIN-tietoja.
  tyhjennaTietokantaValimuisti();
  const julkinen = await tietokannanValilehdet(ID, ['MOBIILI_LAITTEET', 'MOBIILI Rata 1', 'MOBIILI_LOKI']);
  assert.deepEqual(julkinen.notFound, ['MOBIILI_LOKI']);
  assert.deepEqual(parseCsvRows(julkinen.csvByName.MOBIILI_LAITTEET)[0], ['RATA', 'LINJA', 'LINJA PÄIVITETTY', 'PAPERILLA']);
  const kortit = parseCsvRows(julkinen.csvByName['MOBIILI Rata 1']);
  assert.ok(!kortit[0].includes('LAITE'), kortit[0].join());
  assert.doesNotMatch(julkinen.csvByName.MOBIILI_LAITTEET + julkinen.csvByName['MOBIILI Rata 1'], /testi-laite/);
});

test('ryhmäpuhelin tietokantakisassa: avaus löytää ryhmän ampujat ja asemat', { skip: ohita }, async () => {
  const id = 'ksporting_1234567890abcdef';
  const q = kanta.kysy;
  await q(`insert into kilpailu (id, nimi, tyyppi, alku, piilotettu, asetukset) values ($1, 'Sporting mobiili', 'SPORTING', '2026-06-06', false,
           '{"KILPAILUNSTATUS":"RUNNING","AIKATAULU_MALLI":"GROUPS"}')`, [id]);
  await q(`insert into layout (kilpailu_id, nro, nimi, paiva) values ($1, 1, 'Layout A', 1)`, [id]);
  await q(`insert into asema (kilpailu_id, nro, layout_nro, maks) values ($1, 1, 1, 8), ($1, 2, 1, 8)`, [id]);
  await q(`insert into osallistuja (kilpailu_id, numero, nimi, sarja, seura, ryhma) values
           ($1, 1, 'Aalto Aki', 'Y', 'OMAS', 1), ($1, 2, 'Böök Bea', 'N', 'SSG', 1), ($1, 3, 'Muu Mikko', 'Y', 'HAS', 2)`, [id]);
  await q(`insert into aikataulu_rivi (kilpailu_id, paiva, layout_nro, jarjestys, aika, ryhma, aloitusasema) values
           ($1, 1, 1, 1, '09:00', 1, 1), ($1, 1, 1, 2, '09:30', 2, 1)`, [id]);
  tyhjennaTietokantaValimuisti();
  const koodi = luoAvain({ sheetId: id, ryhma: 1, voimassaAsti: Math.floor(Date.now() / 1000) + 3600 }, SALAISUUS);
  const vastaus = await kutsuKasittelijaa(kirjaus.default, { method: 'GET', toiminto: 'avaa', koodi, headers: { 'x-kirjaus-laite': 'ryhma-laite-1' } });
  assert.equal(vastaus.status, 200, JSON.stringify(vastaus.data));
  assert.deepEqual(JSON.stringify(vastaus.data).match(/Aalto Aki|Böök Bea|Muu Mikko/g).filter((v, i, a) => a.indexOf(v) === i).sort(), ['Aalto Aki', 'Böök Bea']);
});

test('toimisto: koodit, PINit, paperitila ja nollaus hallinnan API:n kautta', { skip: ohita }, async () => {
  const { luoKasittelija } = await import('./hallinta.js');
  const { tarkistaAvain } = await import('./_lib/kirjausAvain.js');
  process.env.HALLINTA_SALAISUUS = 'h'.repeat(40);
  process.env.HALLINTA_PAAKAYTTAJAT = 'tero@example.com';
  process.env.GOOGLE_CLIENT_ID = 'testi';
  const kasittelija = luoKasittelija({ tarkistaToken: async (t) => ({ sahkoposti: t.slice(3), nimi: null }) });
  const kutsu = async (toiminto, { runko, kysely = {}, evaste = '' } = {}) => {
    const res = { statusCode: 0, headers: {}, body: null };
    res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
    res.status = (s) => { res.statusCode = s; return res; };
    res.json = (b) => { res.body = b; return res; };
    res.end = () => res;
    await kasittelija({ method: runko ? 'POST' : 'GET', query: { toiminto, ...kysely }, headers: { cookie: evaste, 'x-hallinta': '1', host: 'testi.example' }, body: runko }, res);
    return res;
  };
  const kirjautuminen = await kutsu('kirjaudu', { runko: { idToken: 'ok:tero@example.com' } });
  const evaste = String(kirjautuminen.headers['set-cookie']).split(';')[0];

  const koodit = await kutsu('kirjausKoodit', { evaste, kysely: { id: ID } });
  assert.equal(koodit.statusCode, 200, JSON.stringify(koodit.body));
  assert.equal(koodit.body.tapa, 'rata');
  const [rata] = koodit.body.koodit;
  assert.equal(tarkistaAvain(rata.koodi, SALAISUUS).sarake, 1);
  assert.match(rata.linkki, /^https:\/\/testi\.example\/kirjaus\.html#k=v1\./);
  assert.match(rata.pin, /^\d{4}$/);

  // Laite toisella puhelimella PIN-koodilla (sama PIN kuin kirjaus.js laskee).
  const koodi = rata.koodi;
  const uusi = new SimLaite({ tunnus: 'testi-laite-3', koodi, api: (opts) => kutsuKasittelijaa(kirjaus.default, opts) });
  await uusi.avaa();
  assert.equal((await uusi.ota({ pin: rata.pin })).ok, true, uusi.tapahtumat.join('\n'));

  const sporting = await kutsu('kirjausKoodit', { evaste, kysely: { id: 'ksporting_1234567890abcdef' } });
  assert.deepEqual(sporting.body.koodit.map((k) => [k.tyyppi, k.numero]), [['ryhma', 1], ['ryhma', 2]]);

  const paperi = await kutsu('kirjausPaperi', { evaste, runko: { id: ID, numero: 1, paalle: true } });
  assert.equal(paperi.statusCode, 200, JSON.stringify(paperi.body));
  await uusi.avaa();
  assert.ok(uusi.tila.paperilla || uusi.tila.avaus?.paperilla, 'laite näkee paperitilan');
  const tila = await kutsu('kirjausTila', { evaste, kysely: { id: ID } });
  assert.equal(tila.body.laitteet.find((l) => l.numero === 1).paperilla, paperi.body.paperilla);

  // Kortit ja kiekon poisto: Bean kortti 13 → kiekko 1 (X) nollaksi → 12, ja mobiilin tulos seuraa; palautus takaisin 13.
  const kortit = await kutsu('kirjausKortit', { evaste, kysely: { id: ID } });
  assert.deepEqual(kortit.body.kortit.map((k) => [k.nro, k.tulos, k.valmis]), [[1, 24, true], [2, 13, true], [3, 0, true]]);
  const poisto = await kutsu('kirjausPoistettuKiekko', { evaste, runko: { id: ID, kiekot: '1/1' } });
  assert.equal(poisto.statusCode, 200, JSON.stringify(poisto.body));
  assert.equal(poisto.body.poistetut, '1/1');
  const tulosNro = async (nro) => (await kanta.kysy(`select t.osumat from tulos t join osallistuja o on o.id = t.osallistuja_id
    where o.kilpailu_id = $1 and o.numero = $2`, [ID, nro]))[0]?.osumat;
  assert.equal(await tulosNro(2), 12);
  // Akin tulos 24 on toimiston, ei kortin (kortti 24 → 24: kiekko 1 oli jo O), Cecilian 0 pysyy.
  assert.equal(await tulosNro(1), 24);
  assert.equal(await tulosNro(3), 0);
  assert.equal((await kutsu('kirjausPoistettuKiekko', { evaste, runko: { id: ID, kiekot: '1/26' } })).statusCode, 400);
  const palautus = await kutsu('kirjausPoistettuKiekko', { evaste, runko: { id: ID, kiekot: '1/1', palauta: true } });
  assert.equal(palautus.body.poistetut, '');
  assert.equal(await tulosNro(2), 13);

  const nollaus = await kutsu('kirjausNollaa', { evaste, runko: { id: ID } });
  assert.equal(nollaus.statusCode, 200, JSON.stringify(nollaus.body));
  const rivit = await kanta.kysy(`select nimi, jsonb_array_length(rivit) as n from kirjaus_valilehti where kilpailu_id = $1`, [ID]);
  assert.ok(rivit.every((r) => r.n <= 1), JSON.stringify(rivit));
  const [kisa] = await kanta.kysy(`select asetukset->>'MOBIILI_NOLLATTU' as n from kilpailu where id = $1`, [ID]);
  assert.equal(kisa.n, nollaus.body.nollattu);
  // Nollausta näkemätön laite: tallennus torjutaan.
  uusi.tila = { ...uusi.tila, paperilla: '' };
  uusi.korjaa(2, 0, 'X');
  assert.notEqual(await uusi.laheta({ pakota: true }), 'ok');
});

test('ilmoittautumislomake tietokantakisassa: tallennus, kaksoiskappale, varasija ja täynnä', { skip: ohita }, async () => {
  const { default: ilmoittaudu, tyhjennaRajoitin } = await import('./ilmoittaudu.js');
  const id = 'klomake_1234567890abcdefgh';
  await kanta.kysy(`insert into kilpailu (id, nimi, tyyppi, alku, piilotettu, asetukset) values ($1, 'Lomakekisa', 'SPORTING', '2099-06-06', false,
    '{"ILMOITTAUTUMISTAPA":"LOMAKE","ILMOITTAUTUMISEN_SARJAT":"Y, N","ILMOITTAUTUMISEN_MAKSIMI":"2","ILMOITTAUTUMISEN_VARASIJAT":"1"}')`, [id]);
  await kanta.kysy(`insert into osallistuja (kilpailu_id, numero, nimi, sarja) values ($1, 1, 'Aalto Aki', 'Y')`, [id]);
  tyhjennaTietokantaValimuisti();
  const laheta = async (sukunimi, etunimi, ip) => {
    const res = { statusCode: 0, headers: {}, body: null };
    res.setHeader = (k, v) => { res.headers[k] = v; };
    res.status = (s) => { res.statusCode = s; return res; };
    res.json = (b) => { res.body = b; return res; };
    await ilmoittaudu({ method: 'POST', headers: { 'x-real-ip': ip }, body: {
      sheetId: id, kesto: 6000, sukunimi, etunimi, sarja: 'N', seura: 'HAS', sahkoposti: 'a@example.com', puhelin: '040123', lisatietoja: '', suostumus: true
    } }, res);
    return res;
  };
  tyhjennaRajoitin();
  const eka = await laheta('Böök', 'Bea', '1.1.1.1');
  assert.equal(eka.statusCode, 200, JSON.stringify(eka.body));
  assert.equal((await laheta('Aalto', 'Aki', '1.1.1.2')).body.koodi, 'kaksoiskappale');
  const vara = await laheta('Cee', 'Cecilia', '1.1.1.3');
  assert.equal(vara.body.varasija, 1, JSON.stringify(vara.body));
  assert.equal((await laheta('Dee', 'Dan', '1.1.1.4')).body.koodi, 'taynna');
  const rivit = await kanta.kysy('select lahde, nimi, varasija, sahkoposti from ilmoittautuminen where kilpailu_id = $1 order by luotu', [id]);
  assert.deepEqual(rivit.map((r) => [r.lahde, r.nimi, r.varasija]), [['LOMAKE', 'Böök Bea', false], ['LOMAKE', 'Cee Cecilia', true]]);
});
