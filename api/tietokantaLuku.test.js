// Julkiset sivut tietokannasta: api/kisa.js ja api/rekisteri.js antavat tietokannan kisan samassa muodossa kuin
// taulukon välilehdet, ja ScoringUI:n omat parserit lukevat ne.
import { tunnistaRataSarakkeet } from '../src/utils/aikatauluRadat.js';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { TESTIKANTA, alustaTestikanta } from '../db/testit/testikanta.js';
import { parseCsvRows } from '../src/utils/csv.js';
import { parsiTaulukkoAmpujat } from '../src/utils/henkiloTaulukko.js';
import { parseAsemaSpeksitCsv } from '../src/utils/henkiloTulokset.js';
import { haeAikatauluMalliSpekseista } from '../src/utils/kisaAsetukset.js';
import { extractMaterialGuidesFromRows } from '../src/utils/materials.js';
import { lahteenIlmoittautuneet } from '../src/utils/ilmoittautumiset.js';
import { yhdistaRekisterit } from './rekisteri.js';

const { default: kisa } = await import('./kisa.js');

function vastaus() {
  const res = { statusCode: 200, headers: {} };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  res.status = (s) => { res.statusCode = s; return res; };
  res.json = (b) => { res.body = b; return res; };
  res.end = () => res;
  return res;
}

const ohita = !TESTIKANTA && 'TEST_DATABASE_URL puuttuu';
let kanta;
const SHEET = 'taulukko_1234567890abcdefghij';

before(async () => {
  if (ohita) return;
  kanta = await alustaTestikanta();
  const q = kanta.kysy;
  await q(`insert into kilpailu (id, nimi, tyyppi, alku, loppu, piilotettu, sheet_id, asetukset)
           values ('kisa1', 'Compak testi', 'COMPAK', '2026-06-06', '2026-06-07', false, $1, '{"KILPAILUNSTATUS":"FINISHED","AIKATAULU_MALLI":"INLINE"}')`, [SHEET]);
  await q(`insert into layout (kilpailu_id, nro, nimi, paiva) values ('kisa1', 1, 'Rata A', 1), ('kisa1', 2, 'Rata B', 2)`);
  await q(`insert into asema (kilpailu_id, nro, layout_nro, maks) values ('kisa1', 1, 1, 25), ('kisa1', 2, 2, 25)`);
  await q(`insert into osallistuja (kilpailu_id, numero, nimi, sarja, seura, huom) values
           ('kisa1', 1, 'Aalto Aki', 'Y', 'OMAS', 'salainen'), ('kisa1', 2, 'Böök Bea', 'N', 'SSG', null), ('kisa1', 3, '3', null, null, null)`);
  await q(`insert into tulos (osallistuja_id, asema_nro, osumat)
           select id, 1, case numero when 1 then 20 else 24 end from osallistuja where numero in (1, 2)`);
  await q(`insert into tulos (osallistuja_id, asema_nro, osumat) select id, 2, 25 from osallistuja where numero in (1, 2)`);
  await q(`insert into aikataulu_rivi (kilpailu_id, paiva, layout_nro, jarjestys, aika, numero, nimi, tuomari)
           values ('kisa1', 1, 1, 1, '09:00', 1, 'Aalto Aki', true), ('kisa1', 1, 1, 2, '09:04', 2, 'Böök Bea', false)`);
  await q(`insert into materiaali (kilpailu_id, tyyppi, nimi, url) values ('kisa1', 'OHJE', 'Kilpailukutsu', 'https://example.com/kutsu.pdf')`);

  // Sporting ryhmittäin, kaksi ryhmää alkaa samaan aikaan samalla layoutilla (ALOITUSTAPA = ASEMILTA).
  await q(`insert into kilpailu (id, nimi, tyyppi, alku, piilotettu, asetukset)
           values ('kisa2_1234567890abcdefghij', 'Sporting testi', 'SPORTING', '2026-07-04', false, '{"AIKATAULU_MALLI":"GROUPS"}')`);
  await q(`insert into layout (kilpailu_id, nro, nimi, paiva) values ('kisa2_1234567890abcdefghij', 1, 'Layout A', 1)`);
  await q(`insert into aikataulu_rivi (kilpailu_id, paiva, layout_nro, jarjestys, aika, ryhma, aloitusasema) values
           ('kisa2_1234567890abcdefghij', 1, 1, 1, '09:00', 1, 1), ('kisa2_1234567890abcdefghij', 1, 1, 2, '09:00', 2, 2),
           ('kisa2_1234567890abcdefghij', 1, 1, 3, '10:00', 3, 1)`);
  await q(`insert into ilmoittautuminen (kilpailu_id, lahde, nimi, sarja, seura, sahkoposti, varasija) values
           ('kisa2_1234567890abcdefghij', 'LOMAKE', 'Cee Cecilia', 'N', 'HAS', 'cee@example.com', false),
           ('kisa2_1234567890abcdefghij', 'LOMAKE', 'Dee Dan', 'Y', 'OMAS', null, true)`);
  // Käynnissä oleva kisa (Radat live).
  const tanaan = new Date().toISOString().slice(0, 10);
  await q(`insert into kilpailu (id, nimi, tyyppi, alku, loppu, piilotettu, asetukset)
           values ('kisa3_1234567890abcdefghij', 'Compak käynnissä', 'COMPAK', $1, $1, false, '{"KILPAILUNSTATUS":"RUNNING"}')`, [tanaan]);
});
after(async () => { await kanta?.lopeta(); });

async function hae(nimet, sheetId = SHEET) {
  const res = vastaus();
  await kisa({ query: { sheetId, sheetNames: nimet }, headers: {} }, res);
  return res;
}

test('kisa tietokannasta: välilehdet toimivat UI:n parsereilla', { skip: ohita }, async () => {
  const res = await hae(['Tulokset Y', 'KISANSPEKSIT', 'Ilmoittautuneet', 'Aikataulu La', 'Aikataulu Su', 'MOBIILI_LAITTEET']);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['x-scoringui-lahde'], 'tietokanta');
  const { csvByName, notFound } = res.body;
  assert.deepEqual(notFound.sort(), ['Aikataulu Su', 'MOBIILI_LAITTEET']);

  const speksit = parseAsemaSpeksitCsv(csvByName.KISANSPEKSIT);
  assert.deepEqual(speksit.asemaMaksimit, { 1: 25, 2: 25 });
  assert.equal(haeAikatauluMalliSpekseista(csvByName.KISANSPEKSIT), 'inline');
  assert.deepEqual(extractMaterialGuidesFromRows(parseCsvRows(csvByName.KISANSPEKSIT)).map((g) => g.url), ['https://example.com/kutsu.pdf']);

  const ampujat = parsiTaulukkoAmpujat(parseCsvRows(csvByName['Tulokset Y']), 2);
  assert.deepEqual(ampujat.map((a) => [a.nimi, String(a.kokonaistulos ?? a.tulos)]), [['Böök Bea', '49'], ['Aalto Aki', '45']]);
  assert.doesNotMatch(JSON.stringify(csvByName), /salainen/);

  const ilmo = parseCsvRows(csvByName.Ilmoittautuneet);
  assert.deepEqual(ilmo.slice(1).map((r) => r[3]), ['Böök Bea', 'Aalto Aki']);

  const aikataulu = parseCsvRows(csvByName['Aikataulu La']);
  // Ratarivi kuten ScoringLib ("RATA N nimi"), jotta UI:n ruudukko tunnistaa radan.
  assert.equal(aikataulu[1][2], 'RATA 1 Rata A');
  assert.deepEqual(tunnistaRataSarakkeet(aikataulu).map((k) => k.label), ['1 RATA A']);
  assert.deepEqual(aikataulu[2], ['9.00', '1', 'Aalto Aki\u200B']);
});

test('ryhmäaikataulu: useampi ryhmä samaan aikaan, siirtämättömät ilmoittautumiset, välimuisti', { skip: ohita }, async () => {
  const id = 'kisa2_1234567890abcdefghij';
  const res = await hae(['Aikataulu', 'ILMOITTAUTUMISET'], id);
  assert.equal(res.headers['x-scoringui-lahde'], 'tietokanta');
  const rivit = parseCsvRows(res.body.csvByName.Aikataulu);
  assert.deepEqual(rivit.slice(2).map((r) => [r[1], r[2]]), [
    ['9.00', 'Ryhmä 1 · asema 1'], ['9.00', 'Ryhmä 2 · asema 2'], ['10.00', 'Ryhmä 3 · asema 1']
  ]);
  const ilmot = lahteenIlmoittautuneet(res.body.csvByName.ILMOITTAUTUMISET);
  assert.deepEqual(ilmot.map((r) => [r.nimi, r.seura, Boolean(r.varasija)]), [['Cee Cecilia', 'HAS', false], ['Dee Dan', 'OMAS', true]]);
  assert.doesNotMatch(res.body.csvByName.ILMOITTAUTUMISET, /example\.com/);

  assert.equal((await hae(['Aikataulu', 'ILMOITTAUTUMISET'], id)).headers['x-scoringui-lahde'], 'tietokanta-valimuisti');
  await kanta.kysy(`update ilmoittautuminen set siirretty = now() where nimi = 'Cee Cecilia'`);
  const muuttunut = await hae(['Aikataulu', 'ILMOITTAUTUMISET'], id);
  assert.equal(muuttunut.headers['x-scoringui-lahde'], 'tietokanta');
  assert.deepEqual(lahteenIlmoittautuneet(muuttunut.body.csvByName.ILMOITTAUTUMISET).map((r) => r.nimi), ['Dee Dan']);
});

test('tuntematon kisa ei löydy tietokannasta: jatketaan rekisterin tarkistukseen', { skip: ohita }, async () => {
  const res = await hae(['Tulokset Y'], 'eiolemassa_1234567890abcdef');
  assert.notEqual(res.headers['x-scoringui-lahde'], 'tietokanta');
});

test('ranking: taulukkokausi luetaan taulukosta, tietokantakausi tietokannasta', { skip: ohita }, async () => {
  const { tietokannanValilehdet } = await import('./_lib/tietokantaKisat.js');
  await kanta.kysy(`insert into kilpailu (id, nimi, tyyppi, alku, sheet_id, asetukset) values
    ('2026_RX', 'Ranking taulukossa', 'RANKING', '2026-04-01', 'ranking_taulukko_1234567890', '{"RANKING_LAHDE":"TAULUKKO"}'),
    ('2026_RY', 'Ranking tuotu', 'RANKING', '2026-04-01', 'ranking_tuotu_123456789012', '{"RANKING_LAHDE":"TIETOKANTA"}'),
    ('kranking_1234567890abcdef', 'Ranking 2027', 'RANKING', '2027-04-01', null, '{}')`);
  await kanta.kysy(`insert into ranking_kisa (kilpailu_id, koodi, nimi, sm_ryhma, jarjestys) values ('kranking_1234567890abcdef', 'SM', 'SM', true, 0)`);
  await kanta.kysy(`insert into ranking_tulos (kilpailu_id, koodi, nimi, tulos, rivi) values ('kranking_1234567890abcdef', 'SM', 'Testi Ampuja', 190, 1)`);
  const myohemmin = Date.now() + 120_000;
  assert.equal(await tietokannanValilehdet('ranking_taulukko_1234567890', ['RANKING_2026'], { nyt: myohemmin }), null);
  assert.ok(await tietokannanValilehdet('ranking_tuotu_123456789012', ['RANKING_2026'], { nyt: myohemmin }));
  const oma = await tietokannanValilehdet('kranking_1234567890abcdef', ['RANKING_2027'], { nyt: myohemmin });
  assert.match(oma.csvByName.RANKING_2027, /Testi Ampuja/);
});

test('rekisteri: tietokannan kisa korvaa saman taulukon rivin', () => {
  const sheets = 'ID,Nimi,Alkaa,Päättyy,Taulukko\nvanha,Vanha kisa,1.6.2025,1.6.2025,vanha_sheet_12345678901234\nk1,Tuplana,1.6.2026,,' + SHEET;
  const rivit = parseCsvRows(yhdistaRekisterit(sheets, [
    { id: 'kisa1', nimi: 'Compak testi', tyyppi: 'COMPAK', alku: '2026-06-06', loppu: '2026-06-07', sheet_id: SHEET, piilotettu: false }
  ]));
  assert.deepEqual(rivit.map((r) => r[1]), ['Nimi', 'Compak testi', 'Vanha kisa']);
  assert.equal(rivit[1][4], SHEET);
});

test('käynnissä olevan tietokantakisan Radat live: lyhyt CDN-aika', { skip: ohita }, async () => {
  const id = 'kisa3_1234567890abcdefghij';
  const live = await hae(['MOBIILI_LAITTEET', 'MOBIILI Rata 1'], id);
  assert.equal(live.headers['x-scoringui-lahde'], 'tietokanta');
  assert.match(live.headers['cache-control'], /s-maxage=2\b/);
  assert.equal(live.headers['vercel-cdn-cache-control'], 'max-age=2');
  const muu = await hae(['Tulokset Y'], id);
  assert.doesNotMatch(muu.headers['cache-control'], /s-maxage=2\b/);
});
