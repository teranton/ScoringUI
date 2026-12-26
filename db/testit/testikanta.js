// Testien tietokanta: TEST_DATABASE_URL (paikallinen Postgres tai CI:n palvelu). Ilman sitä tietokantatestit ohitetaan.
// Jokainen testitiedosto saa oman skeemansa (testitiedostot ajetaan rinnakkain), johon migraatiot ajetaan alusta;
// skeema poistetaan lopuksi.
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { migroi } from '../../scripts/db/migroi.mjs';
import { asetaTestiAllas } from '../../api/_lib/tietokanta.js';

export const TESTIKANTA = process.env.TEST_DATABASE_URL || '';

export async function alustaTestikanta() {
  const skeema = `testi_${randomBytes(6).toString('hex')}`;
  const hallinta = new pg.Client({ connectionString: TESTIKANTA });
  await hallinta.connect();
  await hallinta.query(`create schema ${skeema}`);
  await hallinta.end();

  const allas = new pg.Pool({ connectionString: TESTIKANTA, max: 4, options: `-c search_path=${skeema}` });
  const asiakas = await allas.connect();
  try {
    await migroi(asiakas, { loki: () => {} });
  } finally {
    asiakas.release();
  }
  asetaTestiAllas(allas);
  return {
    allas,
    kysy: async (sql, p = []) => (await allas.query(sql, p)).rows,
    async lopeta() {
      asetaTestiAllas(null);
      await allas.query(`drop schema ${skeema} cascade`);
      await allas.end();
    }
  };
}
