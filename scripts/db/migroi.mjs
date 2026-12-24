// Ajaa db/migraatiot/*.sql nimijärjestyksessä tietokantaan, joka on DATABASE_URL:ssa (tai NEON_DATABASE_URL:ssa).
// Jo ajetut tiedostot on kirjattu tauluun skeema_migraatio, joten ajo on turvallista toistaa.
// Käyttö: DATABASE_URL=postgres://… node scripts/db/migroi.mjs [--tarkista]
//   --tarkista: ei aja mitään, listaa ajamattomat ja päättyy koodilla 1, jos niitä on.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const KANSIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../db/migraatiot');

export async function migraatiot(kansio = KANSIO) {
  return (await readdir(kansio)).filter((n) => /^\d{3}_[a-z0-9_]+\.sql$/.test(n)).sort();
}

export async function migroi(asiakas, { kansio = KANSIO, tarkista = false, loki = console.log } = {}) {
  await asiakas.query(`create table if not exists skeema_migraatio (
    nimi text primary key, ajettu timestamptz not null default now())`);
  const ajetut = new Set((await asiakas.query('select nimi from skeema_migraatio')).rows.map((r) => r.nimi));
  const ajamatta = (await migraatiot(kansio)).filter((n) => !ajetut.has(n));
  if (tarkista) return ajamatta;
  for (const nimi of ajamatta) {
    const sql = await readFile(path.join(kansio, nimi), 'utf8');
    await asiakas.query('begin');
    try {
      await asiakas.query(sql);
      await asiakas.query('insert into skeema_migraatio (nimi) values ($1)', [nimi]);
      await asiakas.query('commit');
      loki(`ajettu ${nimi}`);
    } catch (virhe) {
      await asiakas.query('rollback');
      throw new Error(`${nimi}: ${virhe.message}`, { cause: virhe });
    }
  }
  return ajamatta;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.DATABASE_URL || process.env.NEON_DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL tai NEON_DATABASE_URL puuttuu');
    process.exit(2);
  }
  const tarkista = process.argv.includes('--tarkista');
  const asiakas = new pg.Client({ connectionString: url });
  await asiakas.connect();
  try {
    const tulos = await migroi(asiakas, { tarkista });
    if (tarkista) {
      console.log(tulos.length ? `ajamatta: ${tulos.join(', ')}` : 'kaikki ajettu');
      process.exitCode = tulos.length ? 1 : 0;
    } else if (!tulos.length) console.log('ei uusia migraatioita');
  } finally {
    await asiakas.end();
  }
}
