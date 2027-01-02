// MOBIILI_LOKI tietokantakisoissa (012_kirjaus_loki.sql): otsikkorivi, välilehden tunnus ja leveys ovat
// kirjaus_valilehti-rivillä kuten muillakin laitteiden välilehdillä, tietorivit kirjaus_loki-taulussa (vain lisäys).
// Välilehti muodostetaan niistä vain, kun joku lukee sen (hallinta, tarkistus); tallennus lisää vain uudet rivit.
import { LOKI_VALILEHTI } from './kirjausData.js';

export { LOKI_VALILEHTI };

// Harvat rivit ja solut JSONiin nullina (Sheetsin tyhjä solu).
export const riviJsoniksi = (r) => Array.from(r || [], (v) => (v === undefined ? null : v));

// kysy(sql, p) → rivit. Lokin tietorivit lisäysjärjestyksessä (ilman otsikkoa).
export async function lokinRivit(kysy, kilpailuId) {
  return (await kysy('select rivi from kirjaus_loki where kilpailu_id = $1 order by id', [kilpailuId])).map((r) => r.rivi);
}

// db.query(sql, p). Lisää rivit lokin loppuun yhdellä kyselyllä.
export async function lisaaLokiin(db, kilpailuId, rivit) {
  if (!rivit.length) return;
  await db.query(`insert into kirjaus_loki (kilpailu_id, rivi)
    select $1, e.rivi from jsonb_array_elements($2::jsonb) with ordinality as e(rivi, n) order by e.n`,
  [kilpailuId, JSON.stringify(rivit.map(riviJsoniksi))]);
}

export async function tyhjennaLoki(db, kilpailuId) {
  await db.query('delete from kirjaus_loki where kilpailu_id = $1', [kilpailuId]);
}
