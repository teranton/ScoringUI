// Rankingin tuonti: syötevälilehtien jäsennys, vertailu taulukon RANKING-välilehteen ja (TEST_DATABASE_URL) lataus.
// Keksityt nimet ja tulokset, ei oikeita henkilötietoja.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { TESTIKANTA, alustaTestikanta } from '../testit/testikanta.js';
import { jasennaRanking, lataaRanking, parsiRankingKisat, parsiRankingTulokset, tarkistaRanking, vertaaRankingTietokantaan } from './ranking.js';
import { valitseTuotavat } from './lue.js';

const KISAT = [
  ['Koodi', 'Kisa', 'Laji', 'Taso', 'SM-ryhmä (K)', 'Kiekkomäärä', 'Paikkakunta', 'Järjestäjä', 'Päivämäärä', 'Viitetulos käsin (valinn.)', 'Voittajatulos (laskettu)', 'Naiset käsin (valinn.)', '', '', '', 'ASETUKSET'],
  ['A_SM', 'Compak SM', 'Compak', 'SM', 'K', '200', 'Paikka', 'Seura', '', '', '100', '', '', '', '', 'SM-ryhmästä pakollisina parhaat (kpl)', '1'],
  ['R1', 'Ranking 1', 'Compak', 'Ranking', '', '200', '', '', '12.5.2026', '', '100', '3', '', '', '', 'Muista tuloksista (myös 3. SM) parhaat (kpl)', '1'],
  ['EM', 'Compak EM', 'Compak', 'EM', '', '200', '', '', '', '200', '200', '', '', '', '', 'Tasatilanteen ratkaiseva kisa (koodi)', 'A_SM']
];
const TULOKSET = [
  ['Kisa (koodi)', 'Nimi', 'Sarja', 'Seura', 'Tulos', 'Tarkistus'],
  ['A_SM', 'Aaltonen Testi', 'Y', 'S1', '100', 'OK'],
  ['A_SM', 'Bertta Koe', 'N', 'S2', '80', 'OK'],
  ['R1', 'Aaltonen Testi', '', '', '90', 'OK'],
  ['R1', 'Bertta Koe', '', '', '100', 'OK'],
  ['EM', 'Bertta Koe', '', '', '150', 'OK'],
  ['XX', 'Cecilia Tuntematon', 'Y', 'S3', '50', 'Tuntematon kisakoodi'],
  ['R1', 'Aaltonen Testi', '', '', '95', 'Duplikaatti']
];
// Taulukon oma laskenta: Aaltonen 1.0 + 0.9 = 1.9; Bertta 0.8 + max(1.0, 0.75) = 1.8.
const RANKING = [
  ['RANKING 2026'],
  ['Selite'],
  ['', '', '', '', '', '', 'SM ★', 'Ranking', 'EM', '', 'rivi (auto)', 'tila (auto)', 'mukana (auto)'],
  ['Sija', 'Nimi', 'Sarja', 'Seura', 'Yhteensä', 'Tuloksia', 'A_SM', 'R1', 'EM'],
  ['1', 'Aaltonen Testi', 'Y', 'S1', '190.00%', '2', '100.00%', '90.00%', '', '', '1', '1', '1', '1', ''],
  ['2', 'Bertta Koe', 'N', 'S2', '180.00%', '3', '80.00%', '100.00%', '75.00%', '', '2', '1', '1', '1', '0']
];
const kuva = (ranking = RANKING) => ({
  rekisteri: { id: '2026_RT', nimi: 'Testiranking', alku: '2026-04-25', loppu: '2026-09-30', sheetId: 'ranking_testi_1234567890', tyyppi: 'RANKING' },
  taulukko: { nimi: 'Ranking' },
  valilehdet: { KISAT, TULOKSET, RANKING_2026: ranking }
});

test('KISAT: kisat järjestyksessä, SM-ryhmä, viitetulos ja asetukset selitteen oikealta puolelta', () => {
  const { kisat, asetukset, huomiot } = parsiRankingKisat(KISAT);
  assert.deepEqual(kisat.map((k) => [k.koodi, k.sm_ryhma, k.viitetulos, k.jarjestys]), [['A_SM', true, null, 1], ['R1', false, null, 2], ['EM', false, 200, 3]]);
  assert.equal(kisat[1].paiva, '2026-05-12');
  assert.equal(kisat[1].naiset_kasin, 3);
  assert.deepEqual(asetukset, { RANKING_SM_PAKOLLISET: '1', RANKING_MUUT: '1', RANKING_RATKAISEVA: 'A_SM' });
  assert.deepEqual(huomiot, []);
});

test('TULOKSET: tuntematon koodi ja toistuva tulos ohitetaan ja raportoidaan ilman nimiä', () => {
  const { tulokset, huomiot } = parsiRankingTulokset(TULOKSET, new Set(['A_SM', 'R1', 'EM']));
  assert.equal(tulokset.length, 5);
  assert.deepEqual(tulokset[0], { koodi: 'A_SM', nimi: 'Aaltonen Testi', sarja: 'Y', seura: 'S1', tulos: 100, rivi: 2 });
  assert.equal(huomiot.length, 2);
  assert.ok(huomiot.every((h) => !/Cecilia|Aaltonen/.test(h)));
});

test('laskettu ranking vastaa taulukon RANKING-välilehteä; ero raportoidaan', () => {
  const malli = jasennaRanking(kuva());
  const tarkistus = tarkistaRanking(malli);
  assert.equal(tarkistus.ok, true, JSON.stringify(tarkistus.virheet));
  assert.equal(tarkistus.laskurit.tasmaa, 2);

  const vaara = RANKING.map((r) => [...r]);
  vaara[5][4] = '181.00%';
  const t2 = tarkistaRanking(jasennaRanking(kuva(vaara)));
  assert.equal(t2.ok, false);
  assert.match(t2.virheet[0].kuvaus, /yhteensa 181\.00% \/ 180\.00%/);
  assert.ok(!/Bertta/.test(t2.virheet[0].kuvaus));
});

test('rekisterin ranking tuodaan, testikisaa ei', () => {
  const kisat = [
    { id: 'R', tyyppi: 'RANKING', alku: '2025-04-01', loppu: '2025-09-30' },
    { id: 'T', tyyppi: 'TESTI', alku: '2025-01-01' }
  ];
  assert.deepEqual(valitseTuotavat(kisat, { tanaan: '2026-01-01' }).map((k) => k.id), ['R']);
});

const ohita = !TESTIKANTA && 'TEST_DATABASE_URL puuttuu';
let kanta;
let asiakas;
before(async () => {
  if (!TESTIKANTA) return;
  kanta = await alustaTestikanta();
  asiakas = await kanta.allas.connect();
});
after(async () => {
  asiakas?.release();
  await kanta?.lopeta();
});

test('lataus tietokantaan, julkiset välilehdet ja toisto', { skip: ohita }, async () => {
  const malli = jasennaRanking(kuva());
  const lataus = await lataaRanking(asiakas, malli);
  assert.equal(lataus.tuloksia, 5);
  const kanta = await vertaaRankingTietokantaan(asiakas, malli, '2026_RT');
  assert.equal(kanta.ok, true, JSON.stringify(kanta.virheet));
  assert.equal(kanta.tasmaa, 2);
  const { rows: [k] } = await asiakas.query("select tyyppi, asetukset from kilpailu where id = '2026_RT'");
  assert.equal(k.tyyppi, 'RANKING');
  assert.equal(k.asetukset.RANKING_RATKAISEVA, 'A_SM');

  // Toisto korvaa; tietokannassa muokattua tulosta ei korvata ilman korvaa-valintaa.
  await lataaRanking(asiakas, malli);
  const { rows: [n] } = await asiakas.query("select count(*)::int as n from ranking_tulos where kilpailu_id = '2026_RT'");
  assert.equal(n.n, 5);
  await asiakas.query("update ranking_tulos set tulos = 99, muokkaaja = 'toimisto@example.invalid' where kilpailu_id = '2026_RT' and koodi = 'R1' and rivi = 4");
  await assert.rejects(() => lataaRanking(asiakas, malli), /muokattu tietokannassa/);
  await lataaRanking(asiakas, malli, { korvaa: true });
  await asiakas.query("update ranking_kisa set viitetulos = 210, muokkaaja = 'toimisto@example.invalid' where kilpailu_id = '2026_RT' and koodi = 'EM'");
  await assert.rejects(() => lataaRanking(asiakas, malli), /1 kisaa muokattu/);
  await lataaRanking(asiakas, malli, { korvaa: true });

  // Tavallista kisaa samalla id:llä ei muuteta rankingiksi.
  await asiakas.query("insert into kilpailu (id, nimi, tyyppi) values ('2026_CX', 'Compak', 'COMPAK')");
  const toinen = jasennaRanking({ ...kuva(), rekisteri: { ...kuva().rekisteri, id: '2026_CX', sheetId: 'ranking_testi_toinen_123' } });
  await assert.rejects(() => lataaRanking(asiakas, toinen, { korvaa: true }), /tyyppi on COMPAK/);
});

test('KISANSPEKSIT-asetukset (KILPAILUNSTATUS) säilyvät rankingin asetuksissa', () => {
  const k = kuva();
  k.valilehdet.KISANSPEKSIT = [['Selite', 'Avain', 'Arvo'], ['Tila', 'KILPAILUNSTATUS', 'FINISHED']];
  const malli = jasennaRanking(k);
  assert.equal(malli.kilpailu.asetukset.KILPAILUNSTATUS, 'FINISHED');
  assert.equal(malli.kilpailu.asetukset.RANKING_RATKAISEVA, 'A_SM');
});
