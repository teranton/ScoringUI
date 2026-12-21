// Ratkolinja (ScoringLibin Ratkot.js, 🎯 Ratkot): palkintosijojen tasatulokset ammutaan yhtenä Compak-linjana yhdellä
// layoutilla SDD-ohjelmalla. Linja 1 = 25 kiekkoa (osumat pääsivun Ratko1-sarakkeeseen), linja 2 = sudden death samalla
// ohjelmalla (osumat siihen asti kuin ammuttiin → Ratko2). Ratkokoodi { s, o: linja, e } avaa Compak-ratalaitteen, jonka
// jono on RATKOAIKATAULU-välilehden linjan rivit järjestyksessä.
// Laite, API ja haltija käsittelevät linjaa kuin rataa numerolla RATKO_SARAKE + linja (51, 52): tavallinen rata on enintään
// MAKS_SARAKE (50), joten numero ei osu radalle. Kortit ovat MOBIILI Ratko N -välilehdellä, haltija MOBIILI_LAITTEET-
// välilehden rivillä RATKO_SARAKE + linja + 1 (ScoringLib laskee PIN-koodin samalla numerolla). Puhtaita funktioita.
import { normalisoiAsetus } from './kisaAsetukset.js';
import { MAKS_RATKO, RATKO_SARAKE } from './ratkoVakiot.js';

export { MAKS_RATKO, RATKO_SARAKE };
export const RATKO_VALILEHTI = 'RATKOAIKATAULU';
// Virallinen Compak-ratko; KISANSPEKSIT RATKO_OHJELMA voi muuttaa.
export const RATKO_OHJELMA = 'SDD';

export const ratkoSarake = (linja) => RATKO_SARAKE + linja;
export const onRatkoSarake = (sarake) => Number.isInteger(sarake) && sarake > RATKO_SARAKE && sarake <= RATKO_SARAKE + MAKS_RATKO;
export const ratkoLinja = (sarake) => (onRatkoSarake(sarake) ? sarake - RATKO_SARAKE : null);
// Sudden death: tulos on osumat, vaikka kortti ei ole täynnä.
export const onSuddenDeath = (sarake) => ratkoLinja(sarake) === 2;
export const ratkoValilehti = (linja) => `MOBIILI Ratko ${linja}`;
export const ratkonNimi = (linja) => (linja === 2 ? 'Ratko: sudden death' : 'Ratko');
// Pääsivun sarake, johon linjan tulos menee (otsikko normalisoituna).
export const ratkoOtsikko = (linja) => `RATKO${linja}`;

// Tulossarakkeen nimi lokiin: ratkolinjan Ratko1 / Ratko2, muuten numero.
export const tulosSarakkeenNimi = (sarake) => (onRatkoSarake(sarake) ? `RATKO${ratkoLinja(sarake)}` : sarake);

const teksti = (v) => String(v ?? '').replace(/\u200B/g, '').replace(/\s+/g, ' ').trim();

// RATKOAIKATAULU (otsikko rivillä 1: LINJA, AIKA, RATKO, SARJA, SIJA, TULOS, NRO, NIMI, SEURA) → linjan jono
// { aikataulu, kaista: 1, kierros: 0, jono: [{ nro, nimi, aika, lahtoRata: 1 }], nimet } kuten radanJono. Tyhjä LINJA toistaa
// yllä olevan; pelkkä numero nimenä on tyhjä paikka. Sama luku kuin ScoringLibin Ratkot.lue.
export function ratkonJono(rivit, linja) {
  const tyhja = { aikataulu: null, kaista: null, kierros: null, jono: [], nimet: {} };
  if (!Array.isArray(rivit) || rivit.length < 1) return tyhja;
  const otsikko = (rivit[0] || []).map((h) => normalisoiAsetus(h));
  const iLinja = otsikko.indexOf('LINJA');
  const iNro = otsikko.indexOf('NRO');
  const iNimi = otsikko.indexOf('NIMI');
  const iAika = otsikko.indexOf('AIKA');
  if (iLinja === -1 || iNro === -1 || iNimi === -1) return tyhja;
  const jono = [];
  const nimet = {};
  let nykyinen = null;
  let aika = '';
  rivit.slice(1).forEach((r) => {
    if (!Array.isArray(r)) return;
    const l = teksti(r[iLinja]);
    if (l !== '') nykyinen = Number.parseInt(l, 10);
    if (nykyinen !== linja) return;
    if (iAika !== -1 && teksti(r[iAika])) aika = teksti(r[iAika]);
    const nro = teksti(r[iNro]);
    const nimi = teksti(r[iNimi]);
    if (!/^\d+$/.test(nro) || !nimi || /^\d+$/.test(nimi)) return;
    const n = Number(nro);
    if (nimet[n]) return;
    nimet[n] = nimi;
    jono.push({ nro: n, nimi, aika: jono.length === 0 ? aika : '', lahtoRata: 1 });
  });
  return { aikataulu: RATKO_VALILEHTI, kaista: 1, kierros: 0, jono, nimet };
}

// Kortin tulos pääsivulle: linja 1 valmis 25 kiekon kortti (kompakTulos), sudden death merkityt osumat. null = ei tulosta.
export function ratkoTulos(sarake, merkit, kompakTulos) {
  if (!onSuddenDeath(sarake)) return kompakTulos(merkit);
  if (typeof merkit !== 'string' || !/[XO]/.test(merkit)) return null;
  return [...merkit].filter((m) => m === 'X').length;
}
