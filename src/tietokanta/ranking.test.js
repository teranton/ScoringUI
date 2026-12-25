// Rankingin laskenta (ranking-taulukon LASKENTA-kaavat). Keksityt nimet ja tulokset.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { laskeRanking, rankingAsetukset, rankingLahde, rankingProsentti, tarkistaRankingSyote } from './ranking.js';

const kisat = [
  { koodi: 'A_SM', nimi: 'A SM', taso: 'SM', sm_ryhma: true, jarjestys: 1 },
  { koodi: 'B_SM', nimi: 'B SM', taso: 'SM', sm_ryhma: true, jarjestys: 2 },
  { koodi: 'C_SM', nimi: 'C SM', taso: 'SM', sm_ryhma: true, jarjestys: 3 },
  { koodi: 'R1', nimi: 'Ranking 1', taso: 'Ranking', sm_ryhma: false, jarjestys: 4 },
  { koodi: 'EM', nimi: 'EM', taso: 'EM', sm_ryhma: false, viitetulos: 200, jarjestys: 5 }
];
const asetukset = { RANKING_SM_PAKOLLISET: '2', RANKING_MUUT: '2', RANKING_RATKAISEVA: 'A_SM' };
let rivi = 1;
const t = (koodi, nimi, tulos, sarja = 'Y', seura = 'S1') => ({ koodi, nimi, sarja, seura, tulos, rivi: rivi++ });

test('pisteet = tulos / voittajatulos; viitetulos käsin on vähimmäisvoittajatulos', () => {
  const { kisat: k, ampujat } = laskeRanking({
    kisat, asetukset, tulokset: [t('A_SM', 'Aaltonen Testi', 100), t('A_SM', 'Bertta Koe', 80), t('EM', 'Bertta Koe', 150)]
  });
  assert.equal(k.find((x) => x.koodi === 'A_SM').voittajatulos, 100);
  assert.equal(k.find((x) => x.koodi === 'EM').voittajatulos, 200);
  const b = ampujat.find((a) => a.nimi === 'Bertta Koe');
  assert.equal(b.tulokset.find((x) => x.koodi === 'A_SM').pisteet, 0.8);
  assert.equal(b.tulokset.find((x) => x.koodi === 'EM').pisteet, 0.75);
  assert.equal(b.yhteensa, 1.55);
});

test('kaksi parasta SM-tulosta pakollisia, kolmas SM-tulos kilpailee muiden kanssa', () => {
  rivi = 1;
  const tulokset = [
    t('A_SM', 'Voittaja', 100), t('B_SM', 'Voittaja', 100), t('C_SM', 'Voittaja', 100), t('R1', 'Voittaja', 100),
    t('A_SM', 'Testi', 90), t('B_SM', 'Testi', 80), t('C_SM', 'Testi', 95), t('R1', 'Testi', 70), t('EM', 'Testi', 170)
  ];
  const { ampujat } = laskeRanking({ kisat, asetukset, tulokset });
  const testi = ampujat.find((a) => a.nimi === 'Testi');
  // SM: C 0.95 ja A 0.9 pakolliset; poolissa B 0.8, R1 0.7, EM 0.85 → EM ja B mukana.
  assert.deepEqual(testi.tulokset.filter((x) => x.mukana).map((x) => x.koodi), ['A_SM', 'B_SM', 'C_SM', 'EM']);
  assert.equal(testi.yhteensa, Math.round((0.95 + 0.9 + 0.85 + 0.8) * 1e10) / 1e10);
  assert.equal(testi.tila, 1);
  assert.equal(testi.tuloksia, 5);
});

test('tasapisteissä aiempi kisa valitaan ensin, ja tila 2 / 3', () => {
  rivi = 1;
  const tulokset = [
    t('A_SM', 'Voittaja', 100), t('B_SM', 'Voittaja', 100),
    t('A_SM', 'Kaksi', 50), t('B_SM', 'Kaksi', 50), t('R1', 'Kaksi', 50),
    t('R1', 'Yksi SM', 50), t('A_SM', 'Yksi SM', 50)
  ];
  const { ampujat } = laskeRanking({ kisat, asetukset: { ...asetukset, RANKING_MUUT: '0' }, tulokset });
  const kaksi = ampujat.find((a) => a.nimi === 'Kaksi');
  assert.deepEqual(kaksi.tulokset.filter((x) => x.mukana).map((x) => x.koodi), ['A_SM', 'B_SM']);
  assert.equal(kaksi.tila, 1);
  const yksi = ampujat.find((a) => a.nimi === 'Yksi SM');
  assert.equal(yksi.tila, 3);
  assert.equal(ampujat.find((a) => a.nimi === 'Voittaja').tila, 1);
});

test('sija: tasapisteet ratkaisee ratkaiseva kisa, muuten jaettu sija ja ampujan järjestys', () => {
  rivi = 1;
  const tulokset = [
    t('B_SM', 'Toinen', 100), t('A_SM', 'Toinen', 90),
    t('A_SM', 'Ensimmäinen', 100), t('B_SM', 'Ensimmäinen', 90),
    t('R1', 'Jaettu B', 50), t('R1', 'Jaettu A', 50)
  ];
  const { ampujat } = laskeRanking({ kisat, asetukset, tulokset });
  assert.deepEqual(ampujat.map((a) => [a.sija, a.nimi]), [[1, 'Ensimmäinen'], [2, 'Toinen'], [3, 'Jaettu B'], [3, 'Jaettu A']]);
});

test('sarja ja seura ensimmäiseltä riviltä, vain kisan ensimmäinen tulos lasketaan', () => {
  rivi = 1;
  const { ampujat } = laskeRanking({
    kisat, asetukset,
    tulokset: [t('R1', 'Muuttuja', 40, 'Y56', 'Vanha'), t('R1', 'Muuttuja', 50, 'Y', 'Uusi'), t('R1', 'Paras', 50)]
  });
  const m = ampujat.find((a) => a.nimi === 'Muuttuja');
  assert.equal(m.sarja, 'Y56');
  assert.equal(m.seura, 'Vanha');
  assert.equal(m.tulokset.find((x) => x.koodi === 'R1').pisteet, 0.8);
});

test('asetusten oletukset ja prosenttimuoto', () => {
  assert.deepEqual(rankingAsetukset({}), { smPakolliset: 2, muut: 2, ratkaiseva: '' });
  assert.equal(rankingProsentti(0.955555), '95.56%');
  assert.equal(rankingProsentti(3.9684), '396.84%');
  assert.equal(rankingProsentti(1), '100.00%');
  assert.equal(rankingProsentti(null), '');
});

test('kauden lähde: asetus, oletus taulukon mukaan', () => {
  assert.equal(rankingLahde({ sheet_id: 'x', asetukset: {} }), 'TAULUKKO');
  assert.equal(rankingLahde({ asetukset: {} }), 'TIETOKANTA');
  assert.equal(rankingLahde({ sheet_id: 'x', asetukset: { RANKING_LAHDE: 'tietokanta' } }), 'TIETOKANTA');
  assert.equal(rankingLahde({ asetukset: { RANKING_LAHDE: 'muu' } }), 'TIETOKANTA');
});

test('hallinnan syöte: tarkistus, tyhjät rivit pois, virheet suomeksi', () => {
  const { kisat, tulokset } = tarkistaRankingSyote({
    kisat: [{ koodi: ' A_SM ', nimi: 'SM', sm_ryhma: true, kiekot: '200', paiva: '2027-06-01', viitetulos: '' }, { koodi: 'R1' }],
    tulokset: [
      { koodi: 'a_sm', nimi: 'Testi Ampuja', sarja: 'Y', tulos: '190' },
      { koodi: 'R1', nimi: '', tulos: '10' },
      { koodi: 'R1', nimi: 'Testi Ampuja', tulos: '' },
      { koodi: 'R1', nimi: 'Koe Ampuja', tulos: '95,5' }
    ]
  });
  assert.deepEqual(kisat.map((k) => [k.koodi, k.sm_ryhma, k.kiekot, k.jarjestys, k.viitetulos]), [['A_SM', true, 200, 0, null], ['R1', false, null, 1, null]]);
  assert.deepEqual(tulokset.map((t) => [t.koodi, t.nimi, t.tulos, t.rivi]), [['A_SM', 'Testi Ampuja', 190, 1], ['R1', 'Koe Ampuja', 95.5, 2]]);
  assert.throws(() => tarkistaRankingSyote({ kisat: [{ koodi: 'A B' }] }), /koodi/);
  assert.throws(() => tarkistaRankingSyote({ kisat: [{ koodi: 'A' }, { koodi: 'a' }] }), /jo käytössä/);
  assert.throws(() => tarkistaRankingSyote({ kisat: [{ koodi: 'A' }], tulokset: [{ koodi: 'B', nimi: 'X', tulos: 1 }] }), /kisaa B/);
  assert.throws(() => tarkistaRankingSyote({ kisat: [{ koodi: 'A' }], tulokset: [{ koodi: 'A', nimi: 'X', tulos: 1 }, { koodi: 'A', nimi: 'x', tulos: 2 }] }), /kahdesti/);
  assert.throws(() => tarkistaRankingSyote({ kisat: [{ koodi: 'A', paiva: '1.6.2027' }] }), /VVVV-KK-PP/);
  assert.throws(() => tarkistaRankingSyote({ kisat: [{ koodi: 'A', kiekot: 0 }] }), /kiekot/);
  assert.throws(() => tarkistaRankingSyote({ kisat: [{ koodi: 'A', naiset_kasin: 'abc' }] }), /naiset/);
});
