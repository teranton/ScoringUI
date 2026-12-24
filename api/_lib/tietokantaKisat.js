// Julkisen /api/kisa:n tietokantahaku välimuisteineen. Taulukkokisoja ei kysytä tietokannalta joka pyynnöllä:
// tietokannan kisojen tunnukset (id ja sheet_id) pidetään muistissa minuutin. Tietokannan kisasta haetaan ensin vain
// versio (kasvaa jokaisesta muutoksesta, ks. 001_perusrakenne.sql), ja välilehdet muodostetaan uudelleen vain, kun se
// on muuttunut.
import { kysy } from './tietokanta.js';
import { lueKisa } from './kisaMalli.js';
import { kisanValilehdet } from './tietokantaValilehdet.js';

const TUNNUKSET_TTL_MS = 60 * 1000;
const MAKS_VALIMUISTISSA = 50;

let tunnukset = null;
let tunnuksetHaettu = 0;
let tunnusHaku = null;
const valimuisti = new Map();

async function tietokannanTunnukset(nyt) {
  if (tunnukset && nyt - tunnuksetHaettu < TUNNUKSET_TTL_MS) return tunnukset;
  tunnusHaku ||= kysy('select id, sheet_id from kilpailu')
    .then((rivit) => {
      const kartta = new Map();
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

// Palauttaa { kilpailu, csvByName, notFound, lahde } tai null, jos kisa ei ole tietokannassa.
export async function tietokannanValilehdet(tunnus, nimet, { nyt = Date.now() } = {}) {
  const id = (await tietokannanTunnukset(nyt)).get(tunnus);
  if (!id) return null;
  const [versio] = await kysy('select versio from kilpailu where id = $1', [id]);
  if (!versio) return null;
  const avain = `${id}|${nimet.join('|')}`;
  const tallessa = valimuisti.get(avain);
  if (tallessa && tallessa.kilpailu.versio === versio.versio) {
    return { ...tallessa, lahde: 'tietokanta-valimuisti' };
  }
  const kisa = await lueKisa(kysy, id);
  if (!kisa) return null;
  const tulos = { kilpailu: kisa.kilpailu, ...kisanValilehdet(kisa, nimet) };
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
