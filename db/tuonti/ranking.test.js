// Rankingin tuonti: syötevälilehtien jäsennys, vertailu taulukon RANKING-välilehteen ja (TEST_DATABASE_URL) lataus.
// Keksityt nimet ja tulokset, ei oikeita henkilötietoja.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { TESTIKANTA, alustaTestikanta } from '../testit/testikanta.js';
import { jasennaRanking, lataaRanking, parsiRankingKisat, parsiRankingTulokset, tarkistaRanking, vertaaRankingTietokantaan } from './ranking.js';
import { valitseRankingit, valitseTuotavat } from './lue.js';

import { KISAT, RANKING, TULOKSET, kuva } from './rankingTestiaineisto.js';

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

test('ajastettu päivitys: käynnissä olevat, tulevat ja alle 30 päivää sitten päättyneet rankingit', () => {
  const kisat = [
    { id: 'VANHA', tyyppi: 'RANKING', alku: '2025-04-01', loppu: '2025-09-30' },
    { id: 'JUURI', tyyppi: 'RANKING', alku: '2026-04-01', loppu: '2026-12-01' },
    { id: 'NYT', tyyppi: 'RANKING', alku: '2026-04-01', loppu: '2027-01-31' },
    { id: 'KISA', tyyppi: null, alku: '2026-12-20', loppu: '2026-12-21' }
  ];
  assert.deepEqual(valitseRankingit(kisat, { tanaan: '2026-12-25' }).map((k) => k.id), ['JUURI', 'NYT']);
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

  assert.equal(k.asetukset.RANKING_LAHDE, 'TAULUKKO');

  // Taulukkokausi: toisto korvaa, myös tietokannassa muokatun rivin (taulukko on muokkauspaikka).
  await asiakas.query("update ranking_tulos set tulos = 99, muokkaaja = 'toimisto@example.invalid' where kilpailu_id = '2026_RT' and koodi = 'R1' and rivi = 4");
  await lataaRanking(asiakas, malli);
  const { rows: [n] } = await asiakas.query("select count(*)::int as n, max(tulos) filter (where rivi = 4)::int as r4 from ranking_tulos where kilpailu_id = '2026_RT'");
  assert.deepEqual([n.n, n.r4], [5, 90]);

  // Tietokantakausi ohitetaan; korvaa-valinnalla taulukko voittaa ja kausi palaa taulukkokaudeksi.
  await asiakas.query(`update kilpailu set asetukset = asetukset || '{"RANKING_LAHDE":"TIETOKANTA"}' where id = '2026_RT'`);
  await asiakas.query("delete from ranking_tulos where kilpailu_id = '2026_RT' and rivi = 4");
  const ohitettu = await lataaRanking(asiakas, malli);
  assert.match(ohitettu.ohitettu, /tietokanta/);
  assert.equal((await asiakas.query("select count(*)::int as n from ranking_tulos where kilpailu_id = '2026_RT'")).rows[0].n, 4);
  await lataaRanking(asiakas, malli, { korvaa: true });
  assert.equal((await asiakas.query("select asetukset->>'RANKING_LAHDE' as l from kilpailu where id = '2026_RT'")).rows[0].l, 'TAULUKKO');

  // Ennen lähdeasetusta tuotu kausi: tietokannassa muokattua ei korvata ilman korvaa-valintaa.
  await asiakas.query("update kilpailu set asetukset = asetukset - 'RANKING_LAHDE' where id = '2026_RT'");
  await asiakas.query("update ranking_kisa set viitetulos = 210, muokkaaja = 'toimisto@example.invalid' where kilpailu_id = '2026_RT' and koodi = 'EM'");
  await assert.rejects(() => lataaRanking(asiakas, malli), /1 kisaa muokattu/);
  await lataaRanking(asiakas, malli, { korvaa: true });

  // Osittainen luku (KISAT-välilehti puuttuu) ei tyhjennä kautta.
  const osittainen = jasennaRanking({ ...kuva(), valilehdet: { TULOKSET: kuva().valilehdet.TULOKSET } });
  await assert.rejects(() => lataaRanking(asiakas, osittainen), /yhtään kisaa/);
  assert.equal((await asiakas.query("select count(*)::int as n from ranking_kisa where kilpailu_id = '2026_RT'")).rows[0].n, 3);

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
