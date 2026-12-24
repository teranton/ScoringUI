import dotenv from 'dotenv';
dotenv.config();

import { ESIKATSELU_OTSIKKO, asetaValimuisti } from './_lib/cdnOtsikot.js';
import { tulkitseLippu } from '../src/utils/devTila.js';
import { haeYhdistettyRekisteriCsv, yhdistaRekisterit } from './_lib/sheetAllowlist.js';

export { yhdistaRekisterit };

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
    const csvText = await haeYhdistettyRekisteriCsv();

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
