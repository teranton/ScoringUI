// Hallinnan rankingtoiminnot (TEST_DATABASE_URL): lähdeasetus, tietokantakauden tallennus ja taulukkokauden päivitys.
// Taulukon luku korvataan testiaineistolla (keksityt nimet).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { TESTIKANTA, alustaTestikanta } from '../db/testit/testikanta.js';
import { kuva } from '../db/tuonti/rankingTestiaineisto.js';

process.env.HALLINTA_SALAISUUS = 'testisalaisuus-joka-on-vahintaan-32-merkkia';
process.env.HALLINTA_PAAKAYTTAJAT = 'tero@example.com';

const { luoKasittelija } = await import('./hallinta.js');
const haetut = [];
const handler = luoKasittelija({
  tarkistaToken: async (token) => ({ sahkoposti: String(token).slice(3), nimi: null }),
  haeRankingKuva: async (rekisteri) => {
    haetut.push(rekisteri);
    return kuva(undefined, rekisteri);
  }
});

async function kutsu(toiminto, { runko, kysely = {}, evaste = '' } = {}) {
  const res = { statusCode: 200, headers: {}, body: undefined };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  res.status = (s) => { res.statusCode = s; return res; };
  res.json = (b) => { res.body = b; return res; };
  res.end = () => res;
  const metodi = runko ? 'POST' : 'GET';
  await handler({ method: metodi, query: { toiminto, ...kysely }, body: runko,
    headers: { host: 'localhost:3000', cookie: evaste, ...(metodi === 'POST' ? { 'x-hallinta': '1' } : {}) } }, res);
  return res;
}

const ohita = !TESTIKANTA && 'TEST_DATABASE_URL puuttuu';
let kanta;
before(async () => { if (TESTIKANTA) kanta = await alustaTestikanta(); });
after(async () => { await kanta?.lopeta(); });

test('ranking: tietokantakausi tallennetaan, taulukkokausi päivitetään taulukosta', { skip: ohita }, async () => {
  const kirjautuminen = await kutsu('kirjaudu', { runko: { idToken: 'ok:tero@example.com' } });
  const tero = kirjautuminen.headers['set-cookie'].split(';')[0];

  // Uusi kausi ilman taulukkoa on tietokantakausi.
  const luotu = await kutsu('luoKisa', { evaste: tero, runko: { nimi: 'Ranking 2027', tyyppi: 'RANKING', alku: '2027-04-01', loppu: '2027-09-30',
    asetukset: { RANKING_SM_PAKOLLISET: '1', RANKING_MUUT: '1', RANKING_RATKAISEVA: 'SM' } } });
  assert.equal(luotu.statusCode, 200, JSON.stringify(luotu.body));
  const id = luotu.body.id;
  const tallennus = await kutsu('tallennaRanking', { evaste: tero, runko: { id,
    kisat: [{ koodi: 'SM', nimi: 'SM', sm_ryhma: true, kiekot: 200 }, { koodi: 'R1', nimi: 'Ranking 1', kiekot: 200 }],
    tulokset: [{ koodi: 'SM', nimi: 'Testi Ampuja', sarja: 'Y', seura: 'S1', tulos: 190 }, { koodi: 'R1', nimi: 'Testi Ampuja', tulos: 180 },
      { koodi: 'SM', nimi: 'Koe Ampuja', sarja: 'N', seura: 'S2', tulos: 200 }] } });
  assert.equal(tallennus.statusCode, 200, JSON.stringify(tallennus.body));
  assert.deepEqual(tallennus.body, { kisat: 2, tulokset: 3 });

  const malli = await kutsu('kisa', { evaste: tero, kysely: { id } });
  assert.deepEqual(malli.body.ranking.kisat.map((k) => k.koodi), ['SM', 'R1']);
  assert.equal(malli.body.ranking.tulokset.length, 3);
  const [m] = await kanta.kysy("select muokkaaja from ranking_tulos where kilpailu_id = $1 limit 1", [id]);
  assert.equal(m.muokkaaja, 'tero@example.com');
  assert.equal((await kanta.kysy("select count(*)::int as n from muutosloki where kilpailu_id = $1 and taulu = 'ranking'", [id]))[0].n, 1);

  // Seuraava kausi kisoineen yhdellä luonnilla.
  const seuraava = await kutsu('luoKisa', { evaste: tero, runko: { nimi: 'Ranking 2028', tyyppi: 'RANKING', asetukset: { RANKING_LAHDE: 'TIETOKANTA' },
    ranking: { kisat: [{ koodi: 'SM', sm_ryhma: true }] } } });
  assert.equal(seuraava.statusCode, 200, JSON.stringify(seuraava.body));
  assert.equal((await kanta.kysy('select count(*)::int as n from ranking_kisa where kilpailu_id = $1', [seuraava.body.id]))[0].n, 1);
  const huonoKausi = await kutsu('luoKisa', { evaste: tero, runko: { nimi: 'Huono', tyyppi: 'RANKING', ranking: { kisat: [{ koodi: 'A B' }] } } });
  assert.equal(huonoKausi.statusCode, 400);
  assert.equal((await kanta.kysy("select count(*)::int as n from kilpailu where nimi = 'Huono'"))[0].n, 0);

  // Virheellinen syöte: 400, mitään ei muuteta.
  const huono = await kutsu('tallennaRanking', { evaste: tero, runko: { id, kisat: [{ koodi: 'SM' }], tulokset: [{ koodi: 'XX', nimi: 'A', tulos: 1 }] } });
  assert.equal(huono.statusCode, 400);
  assert.equal((await kanta.kysy('select count(*)::int as n from ranking_tulos where kilpailu_id = $1', [id]))[0].n, 3);

  // Ilman taulukkoa lähteeksi ei voi valita taulukkoa, eikä taulukosta päivitetä.
  const lahde = await kutsu('tallennaKisa', { evaste: tero, runko: { id, muutokset: { asetukset: { RANKING_LAHDE: 'TAULUKKO' } } } });
  assert.equal(lahde.statusCode, 400);
  assert.equal((await kutsu('paivitaRankingTaulukosta', { evaste: tero, runko: { id } })).statusCode, 400);

  // Tuotu taulukkokausi: hallinta ei tallenna, päivitys lukee taulukon ja korvaa kopion.
  await kanta.kysy(`insert into kilpailu (id, nimi, tyyppi, alku, loppu, sheet_id, asetukset)
    values ('2026_RT', 'Testiranking', 'RANKING', '2026-04-25', '2026-09-30', 'ranking_testi_1234567890', '{"RANKING_LAHDE":"TAULUKKO"}')`);
  assert.equal((await kutsu('tallennaRanking', { evaste: tero, runko: { id: '2026_RT', kisat: [] } })).statusCode, 409);
  const paivitys = await kutsu('paivitaRankingTaulukosta', { evaste: tero, runko: { id: '2026_RT' } });
  assert.equal(paivitys.statusCode, 200, JSON.stringify(paivitys.body));
  assert.equal(paivitys.body.ok, true, JSON.stringify(paivitys.body));
  assert.deepEqual([paivitys.body.kisat, paivitys.body.tulokset, paivitys.body.tasmaa], [3, 5, 2]);
  assert.equal(haetut.at(-1).sheetId, 'ranking_testi_1234567890');
  assert.equal(haetut.at(-1).alku, '2026-04-25');

  // Lähteeksi tietokanta: nyt hallinta tallentaa ja taulukosta ei päivitetä.
  assert.equal((await kutsu('tallennaKisa', { evaste: tero, runko: { id: '2026_RT', muutokset: { asetukset: { RANKING_LAHDE: 'tietokanta' } } } })).statusCode, 200);
  assert.equal((await kutsu('paivitaRankingTaulukosta', { evaste: tero, runko: { id: '2026_RT' } })).statusCode, 409);
  assert.equal((await kutsu('tallennaRanking', { evaste: tero, runko: { id: '2026_RT', kisat: [{ koodi: 'A_SM', sm_ryhma: true }] } })).statusCode, 200);
  assert.equal((await kanta.kysy("select count(*)::int as n from ranking_tulos where kilpailu_id = '2026_RT'"))[0].n, 0);
});
