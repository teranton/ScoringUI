// Rankingin testiaineisto (tuonti ja hallinnan API). Keksityt nimet ja tulokset, ei oikeita henkilötietoja.
export const KISAT = [
  ['Koodi', 'Kisa', 'Laji', 'Taso', 'SM-ryhmä (K)', 'Kiekkomäärä', 'Paikkakunta', 'Järjestäjä', 'Päivämäärä', 'Viitetulos käsin (valinn.)', 'Voittajatulos (laskettu)', 'Naiset käsin (valinn.)', '', '', '', 'ASETUKSET'],
  ['A_SM', 'Compak SM', 'Compak', 'SM', 'K', '200', 'Paikka', 'Seura', '', '', '100', '', '', '', '', 'SM-ryhmästä pakollisina parhaat (kpl)', '1'],
  ['R1', 'Ranking 1', 'Compak', 'Ranking', '', '200', '', '', '12.5.2026', '', '100', '3', '', '', '', 'Muista tuloksista (myös 3. SM) parhaat (kpl)', '1'],
  ['EM', 'Compak EM', 'Compak', 'EM', '', '200', '', '', '', '200', '200', '', '', '', '', 'Tasatilanteen ratkaiseva kisa (koodi)', 'A_SM']
];
export const TULOKSET = [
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
export const RANKING = [
  ['RANKING 2026'],
  ['Selite'],
  ['', '', '', '', '', '', 'SM ★', 'Ranking', 'EM', '', 'rivi (auto)', 'tila (auto)', 'mukana (auto)'],
  ['Sija', 'Nimi', 'Sarja', 'Seura', 'Yhteensä', 'Tuloksia', 'A_SM', 'R1', 'EM'],
  ['1', 'Aaltonen Testi', 'Y', 'S1', '190.00%', '2', '100.00%', '90.00%', '', '', '1', '1', '1', '1', ''],
  ['2', 'Bertta Koe', 'N', 'S2', '180.00%', '3', '80.00%', '100.00%', '75.00%', '', '2', '1', '1', '1', '0']
];
export const kuva = (ranking = RANKING, rekisteri = {}) => ({
  rekisteri: { id: '2026_RT', nimi: 'Testiranking', alku: '2026-04-25', loppu: '2026-09-30', sheetId: 'ranking_testi_1234567890', tyyppi: 'RANKING', ...rekisteri },
  taulukko: { nimi: 'Ranking' },
  valilehdet: { KISAT, TULOKSET, RANKING_2026: ranking }
});
