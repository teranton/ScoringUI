// Yhteys kilpailutietokantaan (Neon Postgres, paikallisesti tavallinen Postgres). DATABASE_URL on Neonin
// pooled-osoite Vercelissä. Ilman DATABASE_URL:ia tietokantaa ei käytetä lainkaan (onkoTietokanta() = false).
import pg from 'pg';
import { attachDatabasePool } from '@vercel/functions';

// Päivämäärät tekstinä (2026-07-13), id:t ja laskurit lukuina (bigint-arvot pysyvät tässä pieninä).
pg.types.setTypeParser(1082, (arvo) => arvo);
pg.types.setTypeParser(20, (arvo) => Number(arvo));
pg.types.setTypeParser(1700, (arvo) => (arvo === null ? null : Number(arvo)));

let allas = null;
let testiAllas = null;

export function onkoTietokanta() {
  return Boolean(testiAllas || process.env.DATABASE_URL);
}

// Julkiset sivut lukevat tietokantaa vain, kun NEON_LUKU=1 (integraatiohaaran esikatselu); hallinta aina, kun
// DATABASE_URL on asetettu.
export function lueJulkisetTietokannasta() {
  return onkoTietokanta() && /^(1|true|on|yes)$/i.test(String(process.env.NEON_LUKU || (testiAllas ? '1' : '')));
}

export function tietokanta() {
  if (testiAllas) return testiAllas;
  if (!allas) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL puuttuu');
    allas = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5, idleTimeoutMillis: 10_000 });
    allas.on('error', (virhe) => console.error('[TIETOKANTA] Yhteysvirhe:', virhe.message));
    try {
      attachDatabasePool(allas);
    } catch {
      // Ei Vercelin ympäristöä (testit, vercel dev).
    }
  }
  return allas;
}

// Testit: käytä annettua allasta (tai null palauttaa normaalin).
export function asetaTestiAllas(uusi) {
  testiAllas = uusi;
}

export async function kysy(sql, parametrit = []) {
  return (await tietokanta().query(sql, parametrit)).rows;
}

// Ajaa fn(asiakas) yhdessä transaktiossa; virhe peruu kaiken.
export async function transaktio(fn) {
  const asiakas = await tietokanta().connect();
  try {
    await asiakas.query('begin');
    const tulos = await fn(asiakas);
    await asiakas.query('commit');
    return tulos;
  } catch (virhe) {
    await asiakas.query('rollback').catch(() => {});
    throw virhe;
  } finally {
    asiakas.release();
  }
}

// Tapahtuman asiakkaan kysely-funktio (sql, parametrit) → rivit. Yksi asiakas ajaa yhden kyselyn kerrallaan
// (pg@9 hylkää rinnakkaiset), joten kyselyt jonoutuvat, vaikka kutsuja käyttäisi Promise.all-kutsua (lueKisa).
export function asiakkaanKysyja(db) {
  let jono = Promise.resolve();
  return (sql, parametrit = []) => {
    const tulos = jono.then(() => db.query(sql, parametrit)).then((r) => r.rows);
    jono = tulos.catch(() => {});
    return tulos;
  };
}
