// Sallittujen sheetId:iden lista: vain kilpailurekisterissä (sarake E) olevat taulukot.
// Estää sen, että API:lla luettaisiin mitä tahansa palvelutilille jaettua taulukkoa.
import { parseCsvRows } from '../../src/utils/csv.js';
import { onkoRankingTyyppi, onkoTestiTyyppi, tulkitseRekisterinTotuusarvo } from '../../src/utils/kilpailurekisteri.js';
import { haeGoogleAsiakas, pyyntoUudelleenyrittaen } from './googleAuth.js';
import { rivitCsvksi } from './sheetsData.js';
import { luoValimuisti, luoYhdistaja } from './valimuisti.js';
import { kysy, lueJulkisetTietokannasta } from './tietokanta.js';
import { rekisteriRivi } from './kisaMalli.js';
import { csv } from './tietokantaValilehdet.js';

export const REKISTERI_SHEET_ID = '1P1Zd-oPY_d3kmvdllG5rBdG6_ISjkW-ZkQVvSierEGA';

const REKISTERI_TTL_MS = 5 * 60 * 1000;
// Tuntematon id saa hakea rekisterin uudelleen korkeintaan näin usein (uudet kisat näkyvät nopeasti).
const UUDELLEENHAKU_VALI_MS = 30 * 1000;

// Palauttaa id:n, jos arvo näyttää Google Sheets -id:ltä, muuten tyhjän.
// Sarakkeessa E pitää olla pelkkä id: frontend lähettää arvon sellaisenaan API:lle.
export function normalisoiSheetId(arvo) {
  const teksti = String(arvo || '').trim();
  return /^[A-Za-z0-9_-]{20,}$/.test(teksti) ? teksti : '';
}

// Rekisterin kisat sheetId:n mukaan: { alkuPvm, loppuPvm, ranking, testi, paikka, piilotettu } (sarakkeet C ja D sellaisinaan,
// ranking: H-sarakkeessa RANKING, testi: H-sarakkeessa TESTI, paikka: sarake I).
export function parseRekisterinKisat(csvText) {
  const kisat = new Map();
  parseCsvRows(csvText).forEach((row, i) => {
    if (i === 0 && (row[1]?.toLowerCase().includes('nimi') || row[0]?.toLowerCase().includes('id'))) return;
    const id = normalisoiSheetId(row[4]);
    if (id && !kisat.has(id)) {
      kisat.set(id, {
        alkuPvm: row[2] || '', loppuPvm: row[3] || '',
        ranking: onkoRankingTyyppi(row[7]), testi: onkoTestiTyyppi(row[7]), paikka: row[8] || '',
        piilotettu: tulkitseRekisterinTotuusarvo(row[6]) === true
      });
    }
  });
  return kisat;
}

export function parseRekisterinSheetIdt(csvText) {
  return new Set(parseRekisterinKisat(csvText).keys());
}

function lisaSallitut() {
  return String(process.env.EXTRA_ALLOWED_SHEET_IDS || '')
    .split(',')
    .map(normalisoiSheetId)
    .filter(Boolean);
}

export function luoSheetAllowlist({ haeRekisteriCsv, now = () => Date.now() }) {
  let sallitut = null;
  let haettu = 0;
  let kesken = null;

  // Hakee rekisterin. Jos haku epäonnistuu ja vanha lista on muistissa, vanha lista jää voimaan
  // ja uusi yritys tehdään aikaisintaan UUDELLEENHAKU_VALI_MS:n päästä.
  function paivita() {
    if (!kesken) {
      kesken = (async () => {
        try {
          sallitut = parseRekisterinKisat(await haeRekisteriCsv());
          haettu = now();
        } catch (error) {
          if (!sallitut) throw error;
          console.error('[ALLOWLIST] Rekisterin päivitys epäonnistui, käytetään edellistä listaa:', error?.message);
          haettu = now() - REKISTERI_TTL_MS + UUDELLEENHAKU_VALI_MS;
        } finally {
          kesken = null;
        }
      })();
    }
    return kesken;
  }

  // Palauttaa true vain, jos id löytyy rekisteristä. Jos rekisteriä ei ole koskaan saatu haettua,
  // virhe heitetään eteenpäin (fail closed).
  async function onSallittu(sheetId) {
    const id = normalisoiSheetId(sheetId);
    if (!id || id !== sheetId) return false;
    if (lisaSallitut().includes(id)) return true;

    if (!sallitut) {
      await paivita();
      return sallitut.has(id);
    }

    const ika = now() - haettu;
    if (!sallitut.has(id) && ika >= UUDELLEENHAKU_VALI_MS) {
      await paivita();
    } else if (ika >= REKISTERI_TTL_MS) {
      // Vanhentunut lista päivitetään taustalla, jotta pyyntö ei jää odottamaan.
      paivita();
    }
    return sallitut.has(id);
  }

  // Onko rekisteri jo muistissa (tarkistus ei silloin odota verkkoa).
  onSallittu.onLadattu = () => sallitut !== null;
  // Kisan rekisteririvi ({ alkuPvm, loppuPvm, ranking, testi, paikka }) tai null.
  onSallittu.kisa = (sheetId) => sallitut?.get(sheetId) || null;
  return onSallittu;
}

// Rekisterin CSV välimuistista, jos se on alle REKISTERI_VALIMUISTI_MS vanha (myös `vercel dev` -ajossa,
// jossa muisti ei säily pyyntöjen välillä). Jos haku epäonnistuu, käytetään vanhaa kopiota.
const REKISTERI_VALIMUISTI_MS = UUDELLEENHAKU_VALI_MS;
// Hakuvirheen sattuessa vanhaa kopiota käytetään korkeintaan näin kauan; sitä vanhempi ei kelpaa.
const REKISTERI_VARALLA_MAKS_MS = 24 * 60 * 60 * 1000;
const rekisteriValimuisti = luoValimuisti('rekisteri');
const yhdistaRekisteri = luoYhdistaja();

// Rekisterin ensimmäinen välilehti Sheets API:lla palvelutilin oikeuksin (ei vaadi linkkijakoa).
// Alue ilman välilehden nimeä tarkoittaa ensimmäistä välilehteä, kuten CSV-viennissä. Vain sarakkeet A–I, joita
// sovellus käyttää, jotta myöhemmin lisätty yksityinen sarake (yhteystiedot, muistiinpanot) ei päädy julkiseksi.
async function haeRekisteriGooglesta() {
  const asiakas = await haeGoogleAsiakas();
  const res = await pyyntoUudelleenyrittaen((opts) => asiakas.request(opts), {
    url: `https://sheets.googleapis.com/v4/spreadsheets/${REKISTERI_SHEET_ID}/values/A:I?valueRenderOption=FORMATTED_VALUE`
  });
  return rivitCsvksi(res.data.values || []);
}

export async function haeRekisteriCsv({ nyt = Date.now } = {}) {
  const tallessa = await rekisteriValimuisti.hae('csv');
  if (tallessa && (nyt() - tallessa.tallennettu) < REKISTERI_VALIMUISTI_MS) return tallessa.arvo;
  return yhdistaRekisteri('csv', async () => {
    try {
      const csv = await haeRekisteriGooglesta();
      await rekisteriValimuisti.aseta('csv', csv, nyt());
      return csv;
    } catch (error) {
      if (tallessa && (nyt() - tallessa.tallennettu) < REKISTERI_VARALLA_MAKS_MS) {
        console.error('[REKISTERI] Haku epäonnistui, käytetään tallessa olevaa:', error?.message);
        return tallessa.arvo;
      }
      throw error;
    }
  });
}

// Integraatiohaara (NEON_LUKU=1): tietokannan kisat lisätään rekisteriin ja korvaavat saman taulukon rivin
// (sarake E). Jos toinen lähde ei vastaa, annetaan toinen yksin.
export function yhdistaRekisterit(sheetsCsv, kisat) {
  const rivit = sheetsCsv ? parseCsvRows(sheetsCsv) : [];
  const onOtsikko = Boolean(rivit[0] && (rivit[0][1]?.toLowerCase().includes('nimi') || rivit[0][0]?.toLowerCase().includes('id')));
  const otsikko = onOtsikko ? rivit[0] : ['ID', 'Nimi', 'Alkaa', 'Päättyy', 'Taulukko', 'Joukkue', 'Piilotettu', 'Tyyppi', 'Paikka'];
  const tietokannassa = new Set(kisat.map((k) => k.sheet_id || k.id));
  const vanhat = rivit.slice(onOtsikko ? 1 : 0).filter((r) => !tietokannassa.has(String(r[4] || '').trim()));
  return csv([otsikko, ...kisat.map(rekisteriRivi), ...vanhat]);
}

// Rekisteri julkiselle puolelle ja kaikkien API:en tarkistukseen (sää, ilmoittautuminen, kirjaus): taulukkorekisteri ja,
// kun NEON_LUKU=1, tietokannan kisat.
export async function haeYhdistettyRekisteriCsv() {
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

export const onSallittuSheetId = luoSheetAllowlist({ haeRekisteriCsv: haeYhdistettyRekisteriCsv });

// Yhteinen tarkistus API-funktioille. Palauttaa true, jos vastaus on jo lähetetty (pyyntö torjuttu).
export async function torjuEiSallittuSheetId(sheetId, res) {
  try {
    if (await onSallittuSheetId(sheetId)) return false;
    res.setHeader('Content-Type', 'application/json');
    res.status(403).json({ error: 'Taulukko ei ole kilpailurekisterissä' });
  } catch (error) {
    console.error('[ALLOWLIST] Kilpailurekisterin haku epäonnistui:', error);
    res.setHeader('Content-Type', 'application/json');
    res.status(503).json({ error: 'Kilpailurekisteriä ei saatu tarkistettua' });
  }
  return true;
}
