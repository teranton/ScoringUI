#!/usr/bin/env node
// Vanhojen kilpailujen tuonti Google Sheetsistä Neoniin (Postgres). README: db/tuonti/README.md.
//
//   node db/tuonti/aja.js lue      [--kisa 2025_3,2025_4] [--kaikki]   rekisteri + tilannekuvat → db/tuonti/data/<id>.json
//   node db/tuonti/aja.js tarkista                                        tilannekuvat → mallit + raportti
//   node db/tuonti/aja.js lataa                                           mallit → DATABASE_URL, luetaan takaisin ja verrataan
//   node db/tuonti/aja.js kaikki   [--kisa …] [--kaikki]                 kaikki kolme peräkkäin
//   node db/tuonti/aja.js kaikki --rankingit                             käynnissä olevat ja juuri päättyneet rankingkaudet
//                                                                        (käsin ajettava päivitys; tietokantakaudet ohitetaan)
//
// Valinnat: --hakemisto <polku> (oletus db/tuonti/data, gitignoressa: tilannekuvissa on nimiä), --raportti <tiedosto.md>.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { haeRekisteri, haeTilannekuva, luoGooglePyynto, valitseRankingit, valitseTuotavat } from './lue.js';
import { jasennaKilpailu } from './jasenna.js';
import { tarkistaMalli, vertaaTietokantaan, vertaaAikatauluun } from './tarkista.js';
import { muodostaRaportti } from './raportti.js';
import { jasennaRanking, tarkistaRanking } from './ranking.js';

function valinnat(argv) {
  const tulos = { komento: argv[0], hakemisto: 'db/tuonti/data', kisat: null, kaikki: false, raportti: null, korvaa: false, rankingit: false };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--kaikki') tulos.kaikki = true;
    else if (a === '--rankingit') tulos.rankingit = true;
    else if (a === '--korvaa') tulos.korvaa = true;
    else if (a === '--kisa') tulos.kisat = String(argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--hakemisto') tulos.hakemisto = argv[++i];
    else if (a === '--raportti') tulos.raportti = argv[++i];
    else throw new Error(`Tuntematon valinta: ${a}`);
  }
  if (tulos.kisat && tulos.kisat.length === 0) tulos.kisat = null;
  return tulos;
}

const tiedosto = (hakemisto, id, paate) => path.join(hakemisto, `${String(id).replace(/[^\w.-]/g, '_')}${paate}`);

async function lue(v) {
  if (!process.env.GOOGLE_CLIENT_EMAIL || !process.env.GOOGLE_PRIVATE_KEY) {
    throw new Error('GOOGLE_CLIENT_EMAIL ja GOOGLE_PRIVATE_KEY puuttuvat (sama lukutili kuin Vercelissä)');
  }
  const pyynto = await luoGooglePyynto();
  const rekisteri = await haeRekisteri(pyynto);
  const tuotavat = v.rankingit ? valitseRankingit(rekisteri) : valitseTuotavat(rekisteri, { kaikki: v.kaikki, idt: v.kisat });
  await mkdir(v.hakemisto, { recursive: true });
  const epaonnistuneet = [];
  for (const kisa of tuotavat) {
    try {
      const kuva = await haeTilannekuva(pyynto, kisa);
      await writeFile(tiedosto(v.hakemisto, kisa.id, '.json'), JSON.stringify(kuva));
      console.log(`luettu ${kisa.id}: ${Object.keys(kuva.valilehdet).length} välilehteä`);
    } catch (virhe) {
      epaonnistuneet.push({ id: kisa.id, virhe: String(virhe.message || virhe) });
      console.error(`EI LUETTU ${kisa.id}: ${virhe.message || virhe}`);
    }
  }
  await writeFile(path.join(v.hakemisto, 'luku.json'), JSON.stringify({ tuotavat: tuotavat.map((k) => k.id), epaonnistuneet }));
}

async function tilannekuvat(hakemisto) {
  const nimet = (await readdir(hakemisto)).filter((n) => n.endsWith('.json') && !n.endsWith('.malli.json') && n !== 'luku.json' && n !== 'tulos.json');
  return Promise.all(nimet.sort().map(async (n) => JSON.parse(await readFile(path.join(hakemisto, n), 'utf8'))));
}

async function tarkista(v) {
  const tulokset = [];
  // Vain tämän ajon kisat: --kisa, muuten viimeisimmän luvun lista (hakemistossa voi olla vanhempia tilannekuvia).
  let rajaus = v.kisat;
  if (!rajaus) {
    try { rajaus = JSON.parse(await readFile(path.join(v.hakemisto, 'luku.json'), 'utf8')).tuotavat; } catch { rajaus = null; }
  }
  for (const kuva of await tilannekuvat(v.hakemisto)) {
    if (rajaus && !rajaus.includes(kuva.rekisteri?.id) && !rajaus.includes(kuva.sheetId)) continue;
    const ranking = kuva.rekisteri?.tyyppi === 'RANKING';
    const malli = ranking ? jasennaRanking(kuva) : jasennaKilpailu(kuva);
    await writeFile(tiedosto(v.hakemisto, malli.kilpailu.rekisteriId || malli.lahde.sheetId, '.malli.json'), JSON.stringify(malli));
    tulokset.push({ malli, tarkistus: ranking ? tarkistaRanking(malli) : tarkistaMalli(malli) });
  }
  return tulokset;
}

async function lataa(v, tulokset) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL puuttuu');
  const { lataaKilpailu, lueTulokset, lueAikataulut, avaaYhteys } = await import('./lataa.js');
  const { lataaRanking, vertaaRankingTietokantaan } = await import('./ranking.js');
  const yhteys = await avaaYhteys(process.env.DATABASE_URL);
  try {
    for (const t of tulokset) {
      try {
        if (t.malli.kilpailu.tyyppi === 'RANKING') {
          t.lataus = await lataaRanking(yhteys, t.malli, { korvaa: v.korvaa });
          if (t.lataus.ohitettu) continue;
          t.kanta = await vertaaRankingTietokantaan(yhteys, t.malli, t.lataus.kilpailuId);
          continue;
        }
        t.lataus = await lataaKilpailu(yhteys, t.malli, { korvaa: v.korvaa });
        t.tarkistus.huomiot.push(...t.lataus.varoitukset);
        t.kanta = vertaaTietokantaan(t.malli, await lueTulokset(yhteys, t.lataus.kilpailuId));
        t.kanta.aikataulu = vertaaAikatauluun(t.malli, await lueAikataulut(yhteys, t.lataus.kilpailuId));
        if (!t.kanta.aikataulu.ok) {
          t.kanta.ok = false;
          t.kanta.virheet.push(...t.kanta.aikataulu.virheet);
        }
      } catch (virhe) {
        t.lataus = { virhe: String(virhe.message || virhe) };
      }
    }
  } finally {
    await yhteys.end();
  }
}

async function main() {
  const v = valinnat(process.argv.slice(2));
  if (!['lue', 'tarkista', 'lataa', 'kaikki'].includes(v.komento)) {
    console.error('Käyttö: node db/tuonti/aja.js lue|tarkista|lataa|kaikki [--kisa id,id] [--kaikki] [--rankingit] [--korvaa] [--hakemisto polku] [--raportti tiedosto]');
    process.exit(2);
  }
  if (v.komento === 'lue' || v.komento === 'kaikki') await lue(v);
  if (v.komento === 'lue') return;
  const tulokset = await tarkista(v);
  if (v.komento === 'lataa' || v.komento === 'kaikki') await lataa(v, tulokset);
  let luku = null;
  try { luku = JSON.parse(await readFile(path.join(v.hakemisto, 'luku.json'), 'utf8')); } catch { /* ei lukua tässä ajossa */ }
  const raportti = muodostaRaportti(tulokset, { luku });
  if (v.raportti) await writeFile(v.raportti, raportti);
  console.log(raportti);
  const virheita = tulokset.some((t) => !t.tarkistus.ok || t.lataus?.virhe || (t.kanta && !t.kanta.ok)) || (luku?.epaonnistuneet?.length > 0);
  process.exitCode = virheita ? 1 : 0;
}

main().catch((virhe) => {
  console.error(virhe.message || virhe);
  process.exit(1);
});
