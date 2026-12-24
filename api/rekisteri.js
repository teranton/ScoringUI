import dotenv from 'dotenv';
dotenv.config();

import { haeRekisteriCsv } from './_lib/sheetAllowlist.js';
import { ESIKATSELU_OTSIKKO, asetaValimuisti } from './_lib/cdnOtsikot.js';
import { tulkitseLippu } from '../src/utils/devTila.js';
import { parseCsvRows } from '../src/utils/csv.js';
import { kysy, lueJulkisetTietokannasta } from './_lib/tietokanta.js';
import { rekisteriRivi } from './_lib/kisaMalli.js';
import { csv } from './_lib/tietokantaValilehdet.js';

// Integraatiohaara (NEON_LUKU=1): tietokannan kisat lisätään rekisteriin ja korvaavat saman taulukon rivin
// (sarake E). Jos toinen lähde ei vastaa, annetaan toinen yksin.
export function yhdistaRekisterit(sheetsCsv, kisat) {
  const rivit = sheetsCsv ? parseCsvRows(sheetsCsv) : [];
  const otsikko = rivit[0] && (rivit[0][1]?.toLowerCase().includes('nimi') || rivit[0][0]?.toLowerCase().includes('id'))
    ? rivit[0]
    : ['ID', 'Nimi', 'Alkaa', 'Päättyy', 'Taulukko', 'Joukkue', 'Piilotettu', 'Tyyppi', 'Paikka'];
  const tietokannassa = new Set(kisat.map((k) => k.sheet_id || k.id));
  const vanhat = rivit.slice(rivit[0] === otsikko ? 1 : 0).filter((r) => !tietokannassa.has(String(r[4] || '').trim()));
  return csv([otsikko, ...kisat.map(rekisteriRivi), ...vanhat]);
}

async function haeRekisteri() {
  if (!lueJulkisetTietokannasta()) return haeRekisteriCsv();
  const [sheets, kanta] = await Promise.allSettled([
    haeRekisteriCsv(),
    kysy('select id, nimi, tyyppi, alku, loppu, paikka, piilotettu, testi, joukkuekisa, sheet_id from kilpailu order by alku desc nulls last')
  ]);
  if (kanta.status === 'rejected') {
    console.error('[REKISTERI] Tietokannan luku epäonnistui:', kanta.reason?.message);
    if (sheets.status === 'rejected') throw sheets.reason;
    return sheets.value;
  }
  if (sheets.status === 'rejected') console.error('[REKISTERI] Taulukkorekisteri ei vastannut:', sheets.reason?.message);
  return yhdistaRekisterit(sheets.status === 'fulfilled' ? sheets.value : '', kanta.value);
}

// Julkinen lista: Cloudflare pitää sen minuutin tuoreena, Vercel 5 s (kopiot eivät kasaudu), ja vanha palautetaan
// heti, kun uusi haetaan taustalla. Uusi tai poistettu kisa näkyy siis noin minuutissa (+ palvelimen 30 s välimuisti).
export const REKISTERI_OTSIKOT = {
  julkinen: 'public, s-maxage=60, stale-while-revalidate=86400',
  // ?preview=1 (järjestäjän esikatselu, näyttää piilotetut kisat): ei CDN:ää eikä selaimen välimuistia, jotta juuri
  // luotu tai poistettu testikisa näkyy heti. Google-haut rajaa silti palvelimen 30 s välimuisti (haeRekisteriCsv).
  esikatselu: ESIKATSELU_OTSIKKO
};

export default async function handler(req, res) {
  try {
    // Haetaan päärekisteri Sheets API:lla palvelutilin tunnuksilla.
    const csvText = await haeRekisteri();

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    if (tulkitseLippu(req.query?.preview) === true) {
      res.setHeader('Cache-Control', REKISTERI_OTSIKOT.esikatselu);
    } else {
      asetaValimuisti(res, REKISTERI_OTSIKOT.julkinen, { vercelEnintaan: 5 });
    }
    return res.status(200).send(csvText);

  } catch (error) {
    // Googlen virheviesti vain lokiin.
    console.error('[REKISTERI] Haku epäonnistui:', error?.message);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(500).json({ error: "Google-lataus epäonnistui" });
  }
}
