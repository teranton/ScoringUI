// Julkisen /api/kisa:n tietokantahaku välimuisteineen. Taulukkokisoja ei kysytä tietokannalta joka pyynnöllä:
// tietokannan kisojen tunnukset (id ja sheet_id) pidetään muistissa minuutin. Tietokannan kisasta haetaan ensin vain
// versio (kasvaa jokaisesta muutoksesta, ks. 001_perusrakenne.sql), ja välilehdet muodostetaan uudelleen vain, kun se
// on muuttunut.
import { kysy } from './tietokanta.js';
import { lueKisa } from './kisaMalli.js';
import { kisanValilehdet } from './tietokantaValilehdet.js';
import { julkisetSarakkeet, kanoninenValilehti, onMobiiliValilehti, rivitCsvksi } from './sheetsData.js';

// Mobiilikirjauksen välilehdet (Radat live, kiekot tuloksissa) kirjaus_valilehti-riveistä vain julkisin sarakkein,
// kuten taulukon luku (sheetsData.julkisetSarakkeet). Solut muotoiltuina kuten Sheetsin FORMATTED_VALUE.
async function mobiiliValilehdet(id, nimet) {
  const pyydetyt = nimet.filter(onMobiiliValilehti).map((n) => kanoninenValilehti(n) || n);
  if (!pyydetyt.length) return {};
  const rivit = await kysy('select nimi, rivit from kirjaus_valilehti where kilpailu_id = $1 and nimi = any($2::text[])', [id, pyydetyt]);
  const muotoile = (v) => (v === true ? 'TRUE' : v === false ? 'FALSE' : v ?? '');
  return Object.fromEntries(rivit.map((r) => [r.nimi, rivitCsvksi(julkisetSarakkeet(r.nimi, r.rivit.map((rivi) => (rivi || []).map(muotoile))))]));
}

const TUNNUKSET_TTL_MS = 60 * 1000;
const MAKS_VALIMUISTISSA = 50;

let tunnukset = null;
// Taulukkokauden rankingit (RANKING_LAHDE = TAULUKKO): julkinen sivu lukee taulukkoa, tietokannassa on sen kopio.
let taulukostaLuettavat = new Set();
let tunnuksetHaettu = 0;
let tunnusHaku = null;
const valimuisti = new Map();

async function tietokannanTunnukset(nyt) {
  if (tunnukset && nyt - tunnuksetHaettu < TUNNUKSET_TTL_MS) return tunnukset;
  tunnusHaku ||= kysy(`select id, sheet_id, tyyppi = 'RANKING' and sheet_id is not null
      and coalesce(upper(asetukset->>'RANKING_LAHDE'), 'TAULUKKO') <> 'TIETOKANTA' as taulukosta from kilpailu`)
    .then((rivit) => {
      const kartta = new Map();
      taulukostaLuettavat = new Set(rivit.filter((r) => r.taulukosta).map((r) => r.id));
      for (const r of rivit) {
        kartta.set(r.id, r.id);
        if (r.sheet_id) kartta.set(r.sheet_id, r.id);
      }
      tunnukset = kartta;
      tunnuksetHaettu = Date.now();
      return kartta;
    })
    .finally(() => { tunnusHaku = null; });
  return tunnusHaku;
}

// Tietokannan kisan id koodin tai osoitteen tunnuksesta (id tai sheet_id), tai null. Tuntematon tunnus tarkistetaan
// tietokannasta uudelleen, kun edellisestä hausta on yli 5 s (juuri luotu kisa).
export async function tietokannanKisaId(tunnus, { nyt = Date.now() } = {}) {
  const id = (await tietokannanTunnukset(nyt)).get(tunnus);
  if (id || nyt - tunnuksetHaettu < 5000) return id || null;
  tunnuksetHaettu = 0;
  return (await tietokannanTunnukset(nyt)).get(tunnus) || null;
}

// Palauttaa { kilpailu, csvByName, notFound, lahde } tai null, jos kisa ei ole tietokannassa.
export async function tietokannanValilehdet(tunnus, nimet, { nyt = Date.now() } = {}) {
  const id = (await tietokannanTunnukset(nyt)).get(tunnus);
  if (!id || taulukostaLuettavat.has(id)) return null;
  const [versio] = await kysy('select versio from kilpailu where id = $1', [id]);
  if (!versio) return null;
  const avain = `${id}|${nimet.join('|')}`;
  const tallessa = valimuisti.get(avain);
  if (tallessa && tallessa.kilpailu.versio === versio.versio) {
    return { ...tallessa, lahde: 'tietokanta-valimuisti' };
  }
  const kisa = await lueKisa(kysy, id);
  if (!kisa) return null;
  const { csvByName, notFound } = kisanValilehdet(kisa, nimet);
  const mobiili = await mobiiliValilehdet(id, notFound);
  const tulos = {
    kilpailu: kisa.kilpailu,
    csvByName: { ...csvByName, ...Object.fromEntries(notFound.filter((n) => mobiili[kanoninenValilehti(n) || n] !== undefined)
      .map((n) => [n, mobiili[kanoninenValilehti(n) || n]])) },
    notFound: notFound.filter((n) => mobiili[kanoninenValilehti(n) || n] === undefined)
  };
  valimuisti.delete(avain);
  valimuisti.set(avain, tulos);
  if (valimuisti.size > MAKS_VALIMUISTISSA) valimuisti.delete(valimuisti.keys().next().value);
  return { ...tulos, lahde: 'tietokanta' };
}

// Testit.
export function tyhjennaTietokantaValimuisti() {
  tunnukset = null;
  tunnuksetHaettu = 0;
  valimuisti.clear();
}
