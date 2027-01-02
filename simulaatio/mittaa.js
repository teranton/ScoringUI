// Tietokantakisan simulaatio ja mittaus komentoriviltä (simulaatio/tietokanta.js). Vaatii TEST_DATABASE_URL:n.
//   npm run simuloi:tietokanta -- [--radat 4] [--ampujia 48] [--siemen 1] [--ilman-hairioita] [--json tiedosto]
// Tulostaa lopputarkistuksen virheet (tyhjä = kortit ja tulokset oikein) ja mittaukset: kirjauspyyntöjen kesto, SQL-kyselyt,
// WAL (Postgresin kirjoittamat tavut), kirjaus_valilehti-taulun koko, roskienkeruu ja julkiset haut.
import { mock } from 'node:test';
import { writeFileSync } from 'node:fs';
import { valmisteleYmparisto } from './ajo.js';
import { TietokantaSimulaatio } from './tietokanta.js';
import { TESTIKANTA, alustaTestikanta } from '../db/testit/testikanta.js';

const MIN = 60 * 1000;

function argumentit(argv) {
  const a = { radat: 4, ampujia: 48, siemen: 1, hairiot: true, json: null };
  for (let i = 0; i < argv.length; i++) {
    const nimi = argv[i].replace(/^--/, '');
    if (nimi === 'ilman-hairioita') a.hairiot = false;
    else if (nimi === 'json') a.json = argv[++i];
    else a[nimi] = Number(argv[++i]);
  }
  return a;
}

// Häiriöt, jotka eivät muokkaa pääsivua käsin (kuva on tietokannassa): verkkokatko, PIN-vaihto, luovutus, QR-siirto.
export function kasikirjoitus(radat) {
  const k = [
    { aika: 10 * MIN, kuvaus: 'rata 1 ilman verkkoa', toimi: async (sim) => sim.verkko(1, false) },
    { aika: 22 * MIN, kuvaus: 'rata 1 verkko palaa', toimi: async (sim) => sim.verkko(1, true) }
  ];
  if (radat >= 2) {
    k.push({ aika: 14 * MIN, kuvaus: 'rata 2 ilman verkkoa (laite hajoaa)', toimi: async (sim) => sim.verkko(2, false) });
    k.push({ aika: 15 * MIN, kuvaus: 'rata 2 PIN-vaihto, vanha palaa 20 min päästä', toimi: async (sim) => sim.vaihdaPinilla(2, { palaaMs: 20 * MIN }) });
  }
  if (radat >= 3) k.push({ aika: 30 * MIN, kuvaus: 'rata 3 luovutus', toimi: async (sim) => sim.luovuta(3) });
  if (radat >= 4) k.push({ aika: 40 * MIN, kuvaus: 'rata 4 QR-siirto', toimi: async (sim) => sim.siirraQr(4) });
  return k;
}

async function main() {
  if (!TESTIKANTA) {
    console.error('TEST_DATABASE_URL puuttuu (paikallinen Postgres, ks. db/testit/testikanta.js)');
    process.exit(2);
  }
  const a = argumentit(process.argv.slice(2));
  process.env.NEON_LUKU = '1';
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-19T07:00:00Z') });
  await valmisteleYmparisto();
  const kanta = await alustaTestikanta();
  const alkup = { error: console.error, info: console.info, warn: console.warn };
  let r;
  try {
    Object.assign(console, { error() {}, info() {}, warn() {} });
    const sim = new TietokantaSimulaatio({ siemen: a.siemen, radat: a.radat, ampujia: a.ampujia }, { kanta });
    await sim.alusta();
    r = await sim.aja({ kasikirjoitus: a.hairiot ? kasikirjoitus(a.radat) : [] });
  } finally {
    Object.assign(console, alkup);
    await kanta.lopeta();
  }
  console.log(r.virheet.length ? `VIRHEET (${r.virheet.length}):\n${r.virheet.slice(0, 20).join('\n')}` : 'Kortit ja tulokset oikein.');
  console.log(`Kesto ${r.tilastot.kesto}, laitteita ${r.tilastot.laitteita}, lokirivejä ${r.tilastot.lokirivejä}`);
  console.log(JSON.stringify(r.mittaus, null, 2));
  if (a.json) writeFileSync(a.json, JSON.stringify({ asetukset: a, virheet: r.virheet, tilastot: r.tilastot, mittaus: r.mittaus }, null, 2));
  process.exit(r.virheet.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
