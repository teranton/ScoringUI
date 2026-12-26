// Kilpailurekisterin ja kilpailutaulukoiden luku Sheets API:lla (sama vain luku -palvelutili kuin api/:ssa:
// GOOGLE_CLIENT_EMAIL, GOOGLE_PRIVATE_KEY). Taulukoihin ei kirjoiteta.
//
// Yksi tilannekuva per kilpailu: rekisterin rivi, taulukon nimi ja tuotavat välilehdet riveinä (FORMATTED_VALUE kuten
// api/kisa.js). Välilehdet, joissa on henkilötietoja, joita ei tuoda (Suomisport Importista vain nimi ja Sportti-ID,
// Maksut, lomakevastaukset, KITI-välilehdet, MOBIILI_LOKI ja laitteiden tunnukset), jätetään hakematta.
import { REKISTERI_SHEET_ID } from '../../api/_lib/sheetAllowlist.js';
import { siisti, normalisoiOtsikko } from './taulukko.js';
import { julkisetSarakkeet } from '../../api/_lib/sheetsData.js';
import { tulkitseRekisterinTotuusarvo, onkoRankingTyyppi, onkoTestiTyyppi } from '../../src/utils/kilpailurekisteri.js';
import { parsiPaivamaara } from '../../src/utils/kisaStatus.js';

export const TUOTAVAT_VALILEHDET = [
  /^kisanspeksit$/i,
  /^osallistujat\s*\+\s*tulokset$/i, /^osallistujat$/i,
  /^tulokset y$/i, /^lopputulokset$/i, /^tulokset$/i, /^tulokset y\s*\(open\)$/i, /^tulokset_y\s*\(open\)$/i,
  /^new_joukkue$/i, /^finaali$/i, /^ryhmäjako$/i,
  /^aikataulu( (la|su|sa))?$/i,
  /^mobiili rata \d{1,3}$/i, /^mobiili layout \d{1,2}$/i, /^mobiili_laitteet$/i, /^mobiili_ryhmat$/i
];

// Kauden rankingin taulukosta (rekisterin H = RANKING) syötteet KISAT ja TULOKSET sekä vertailuun RANKING_vvvv.
export const RANKING_VALILEHDET = [/^kisat$/i, /^tulokset$/i, /^ranking_\d{4}$/i, /^kisanspeksit$/i];
export const onRankingTuotava = (nimi) => RANKING_VALILEHDET.some((m) => m.test(String(nimi || '').trim()));

// Suomisport Import haetaan vain Sportti-ID:n takia (henkilo.sportti_id): tilannekuvaan jäävät vain nimi ja Sportti-ID,
// muut sarakkeet (huomautukset, lisätiedot, tuomarikortti, yhteystiedot) poistetaan heti haun jälkeen.
const SPORTTI_VALILEHTI = /^suomisport import$/i;
const MOBIILI_HALTIJAT = /^mobiili_(laitteet|ryhmat)$/i;
const SPORTTI_SARAKKEET = new Set(['SPORTTIID', 'NIMI']);

export const onTuotavaValilehti = (nimi) => [...TUOTAVAT_VALILEHDET, SPORTTI_VALILEHTI].some((m) => m.test(String(nimi || '').trim()));

export function rajaaSarakkeet(nimi, rivit) {
  // Laitteiden ja ryhmien haltijat: vain julkiset sarakkeet (ei laitetunnuksia eikä luovutusmerkintöjä), kuten api/kisa.js.
  if (MOBIILI_HALTIJAT.test(String(nimi || '').trim())) return julkisetSarakkeet(nimi, rivit || []);
  if (!SPORTTI_VALILEHTI.test(String(nimi || '').trim()) || !rivit?.length) return rivit;
  const pidettavat = (rivit[0] || []).map((o, i) => (SPORTTI_SARAKKEET.has(normalisoiOtsikko(o)) ? i : -1)).filter((i) => i !== -1);
  return rivit.map((r) => pidettavat.map((i) => r?.[i] ?? ''));
}

// Rekisterin päivä ISO-muotoon (FORMATTED_VALUE voi olla 2026-7-5 tai 5.7.2026, kuten parsiPaivamaara hyväksyy).
export function isoPaiva(arvo) {
  const pvm = parsiPaivamaara(siisti(arvo));
  if (!pvm) return null;
  const kaksi = (n) => String(n).padStart(2, '0');
  return `${pvm.getFullYear()}-${kaksi(pvm.getMonth() + 1)}-${kaksi(pvm.getDate())}`;
}

// Rekisterin rivit (A id, B nimi, C alku, D loppu, E sheet id, F joukkuekisa, G piilotettu, H tyyppi, I paikka, J laji).
export function parsiRekisteri(rivit) {
  const kisat = [];
  (rivit || []).forEach((rivi, i) => {
    if (i === 0 && (/nimi/i.test(rivi[1] || '') || /id/i.test(rivi[0] || ''))) return;
    const sheetId = siisti(rivi[4]);
    if (!sheetId) return;
    kisat.push({
      rivi: i + 1,
      id: siisti(rivi[0]),
      nimi: siisti(rivi[1]),
      alku: isoPaiva(rivi[2]),
      loppu: isoPaiva(rivi[3]),
      sheetId,
      joukkuekisa: tulkitseRekisterinTotuusarvo(rivi[5]) === true,
      piilotettu: tulkitseRekisterinTotuusarvo(rivi[6]) === true,
      tyyppi: onkoRankingTyyppi(rivi[7]) ? 'RANKING' : (onkoTestiTyyppi(rivi[7]) ? 'TESTI' : null),
      paikka: siisti(rivi[8]) || null,
      laji: siisti(rivi[9]).toUpperCase() || null
    });
  });
  return kisat;
}

// Tuotavat kisat ja rankingit: ei pysyvää testikisaa; oletuksena vain päättyneet (loppu- tai alkupäivä ennen tätä päivää).
export function valitseTuotavat(kisat, { tanaan = new Date().toISOString().slice(0, 10), kaikki = false, idt = null } = {}) {
  return kisat.filter((k) => {
    if (idt) return idt.includes(k.id) || idt.includes(k.sheetId);
    if (k.tyyppi === 'TESTI') return false;
    return kaikki || String(k.loppu || k.alku || '9999') < tanaan;
  });
}

// Ajastettu rankingin päivitys: rankingkaudet, jotka eivät ole päättyneet yli 30 päivää sitten (myös käynnissä olevat ja
// tulevat). Lataus ohittaa kaudet, joiden lähde tietokannassa on TIETOKANTA.
export function valitseRankingit(kisat, { tanaan = new Date().toISOString().slice(0, 10), paivia = 30 } = {}) {
  const raja = new Date(`${tanaan}T00:00:00Z`);
  raja.setUTCDate(raja.getUTCDate() - paivia);
  const rajaPaiva = raja.toISOString().slice(0, 10);
  return kisat.filter((k) => k.tyyppi === 'RANKING' && String(k.loppu || k.alku || '9999') >= rajaPaiva);
}

const alue = (nimi) => `'${String(nimi).replace(/'/g, "''")}'`;

// pyynto(url) → JSON (google-auth-libraryn client.request tai testin korvike).
export async function haeRekisteri(pyynto) {
  const vastaus = await pyynto(`https://sheets.googleapis.com/v4/spreadsheets/${REKISTERI_SHEET_ID}/values/A:J?valueRenderOption=FORMATTED_VALUE`);
  return parsiRekisteri(vastaus.values || []);
}

export async function haeTilannekuva(pyynto, kisa, { nyt = () => new Date() } = {}) {
  const meta = await pyynto(`https://sheets.googleapis.com/v4/spreadsheets/${kisa.sheetId}?fields=properties.title,sheets.properties.title`);
  const kaikki = (meta.sheets || []).map((s) => s.properties.title);
  const nimet = kaikki.filter(kisa.tyyppi === 'RANKING' ? onRankingTuotava : onTuotavaValilehti);
  const valilehdet = {};
  if (nimet.length) {
    const haku = new URLSearchParams({ valueRenderOption: 'FORMATTED_VALUE' });
    for (const n of nimet) haku.append('ranges', alue(n));
    const vastaus = await pyynto(`https://sheets.googleapis.com/v4/spreadsheets/${kisa.sheetId}/values:batchGet?${haku}`);
    (vastaus.valueRanges || []).forEach((vr, i) => { valilehdet[nimet[i]] = rajaaSarakkeet(nimet[i], vr.values || []); });
  }
  return {
    versio: 1,
    haettu: nyt().toISOString(),
    sheetId: kisa.sheetId,
    rekisteri: kisa,
    taulukko: { nimi: meta.properties?.title || '', valilehdet: kaikki },
    valilehdet
  };
}

// Palvelutilin pyyntöfunktio. 429:n jälkeen odotetaan (Googlen kiintiö 60 lukua minuutissa per tili), ohimenevä
// 500/502/503 yritetään uudelleen lyhyemmällä tauolla.
export async function luoGooglePyynto() {
  const { haeGoogleAsiakas } = await import('../../api/_lib/googleAuth.js');
  const asiakas = await haeGoogleAsiakas();
  return async function pyynto(url) {
    for (let yritys = 0; ; yritys++) {
      try {
        const res = await asiakas.request({ url });
        return res.data;
      } catch (virhe) {
        const tila = virhe?.response?.status;
        if (tila === 429 && yritys < 4) {
          await new Promise((r) => setTimeout(r, 15000 * (yritys + 1)));
          continue;
        }
        if ([500, 502, 503].includes(tila) && yritys < 3) {
          await new Promise((r) => setTimeout(r, 5000 * (yritys + 1)));
          continue;
        }
        throw new Error(`Sheets API ${tila || ''}: ${virhe?.message || virhe}`, { cause: virhe });
      }
    }
  };
}
