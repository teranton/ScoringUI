// src/hallinta/logiikka/kiti.js
// Kitin tulosrivit (ScoringLib Kiti.js runImport → KITI_DATA): yhteistulokset sarjassa Y, sarjojen tulokset ja
// joukkueet samoilla sarakkeilla kuin Kitin tuontipohja. Palvelin (api/_lib/kiti.js) lähettää rivit Kitiin; rivit
// voi myös ladata Excel-tiedostona Kitin tiedostotuontiin (kuten ScoringLibin downloadKITIAsXLSX: KITI_DATA .xlsx).

import { laskeTulokset } from '../../tietokanta/tuloslaskenta.js';
import { tulosData } from './tulokset.js';

export const KITI_OTSIKOT = [
  'position', 'sport_id', 'team_members', 'team_name',
  'last_name', 'first_name', 'category', 'organization',
  'part-1', 'part-2', 'part-3', 'part-4', 'part-5', 'part-6', 'part-7', 'part-8',
  'result', 'tb-1', 'tb-2', 'result_code'
];
const TULOSKOODIT = ['DNS', 'DNF', 'DQF'];
// Tietokannan tulostila → Kitin tuloskoodi (tietokanta käyttää DSQ, Kiti DQF).
const KITIN_KOODI = { DSQ: 'DQF', DQ: 'DQF' };
const MAKS_OSIA = 8;

function tyhjaRivi() {
  return Object.fromEntries(KITI_OTSIKOT.map((h) => [h, '']));
}

/** Nimi "Sukunimi Etunimi" (pääsivun muoto) → [sukunimi, etunimi]. */
function jaaNimi(nimi) {
  const osat = String(nimi || '').trim().split(/\s+/);
  return [osat[0] || '', osat.slice(1).join(' ')];
}

/**
 * @returns {{ rivit: Array<Record<string,string|number>>, virheet: string[] }} virheet: puuttuvat Sportti-ID:t
 */
export function kitiRivit(kisa) {
  const { henkilot, sarjoittain, joukkueet, sarakkeet, tasoitukset } = laskeTulokset(tulosData(kisa));
  const vainPaivat = String(kisa.kilpailu.asetukset?.['Vain päivätulokset'] || '').toUpperCase() === 'TRUE';
  const osallistujat = new Map(kisa.osallistujat.map((o) => [o.id, o]));
  const paivat = [...new Set(kisa.layoutit.map((l) => l.paiva || 1))].sort((a, b) => a - b);
  const virheet = [];

  // Ratkot vain yhteistuloksen kolmelle parhaalle tulokselle (getTop3Results), sarjoissa aina.
  const kolmeParasta = [...new Set(henkilot.filter((r) => !r.tulostila).map((r) => r.tulos))].sort((a, b) => b - a).slice(0, 3);

  const henkiloRivi = (r, { sija, sarja, ratkot }) => {
    const o = osallistujat.get(r.id) || {};
    const rivi = tyhjaRivi();
    const [suku, etu] = jaaNimi(r.nimi);
    rivi.position = sija;
    rivi.sport_id = o.sporttiId || '';
    rivi.last_name = suku;
    rivi.first_name = etu;
    rivi.category = sarja;
    rivi.organization = r.seura;
    rivi.result = r.tulos;
    const tila = String(r.tulostila || '').trim().toUpperCase();
    const koodi = KITIN_KOODI[tila] || tila;
    if (TULOSKOODIT.includes(koodi)) rivi.result_code = koodi;
    else if (ratkot) {
      rivi['tb-1'] = r.ratko1Arvo ?? '';
      rivi['tb-2'] = r.ratko2Arvo ?? '';
    }
    const osat = vainPaivat ? paivat.map((p) => r.paivat[p] ?? '') : sarakkeet.map((_, i) => r.asemat[i] ?? '');
    osat.slice(0, MAKS_OSIA).forEach((v, i) => { rivi[`part-${i + 1}`] = v; });
    if (!rivi.sport_id && virheet.length < 50) virheet.push(`${r.nimi}: Sportti-ID puuttuu`);
    return rivi;
  };

  const rivit = [];
  for (const r of henkilot) rivit.push(henkiloRivi(r, { sija: r.sija, sarja: 'Y', ratkot: kolmeParasta.includes(r.tulos) }));
  for (const r of sarjoittain) {
    if (!r.sarja || r.sarja === 'Y') continue;
    rivit.push(henkiloRivi(r, { sija: r.sarjaSija, sarja: r.sarja, ratkot: true }));
  }
  for (const j of joukkueet) {
    if (!j.tulos) continue;
    const rivi = tyhjaRivi();
    const idt = j.jasenet.map((r) => osallistujat.get(r.id)?.sporttiId || '');
    if (idt.some((x) => !x)) virheet.push(`Joukkue ${j.nimi}: jäseneltä puuttuu Sportti-ID`);
    rivi.position = j.sija;
    rivi.team_name = j.nimi;
    rivi.team_members = idt.join(', ');
    rivi.organization = (j.nimi.match(/^[A-Za-zÅÄÖåäö]+/) || [''])[0];
    rivi.result = j.tulos;
    rivi.category = `${j.sarja || 'Y'}J`;
    rivit.push(rivi);
  }
  // tasoitukset: Kitiin menevät samat tasoitetut tulokset ja sijat kuin tulossivulle (näkymä kertoo siitä).
  return { rivit, virheet, tasoitukset };
}

/**
 * Rivit Kitin tiedostotuontiin: yksi välilehti KITI_DATA, otsikkorivi KITI_OTSIKOT (lihavoitu, jäädytetty) ja rivi
 * per tulos, kuten ScoringLibin KITI_DATA-välilehden .xlsx-vienti (downloadKITIAsXLSX). Kiti lukee vain .xlsx:ää.
 * Sportti-ID on luku kuten taulukossa (Suomisport Import); muut arvot sellaisinaan, tyhjä solu tyhjänä.
 * Palauttaa logiikka/xlsx.js:n välilehden (luoXlsx([kitiValilehti(rivit)])).
 */
export function kitiValilehti(rivit) {
  const arvo = (h, v) => {
    if (v === null || v === undefined || v === '') return '';
    if (h === 'sport_id' && /^\d{1,15}$/.test(String(v))) return Number(v);
    return v;
  };
  return {
    nimi: 'KITI_DATA',
    otsikot: KITI_OTSIKOT,
    rivit: rivit.map((r) => KITI_OTSIKOT.map((h) => arvo(h, r[h]))),
    suodatin: false
  };
}

/** Tuomarikortin tila osallistujalle: onko voimassa oleva haulikon tuomarikortti. */
export function tuomariOk(tila) {
  return tila?.tila === 'VOIMASSA';
}

/** Tarkistettu eikä korttia (vanhentunut, ei korttia, ei profiilia). Haun virhe ei ole tieto kortista. */
export function eiKorttia(tila) {
  return ['VANHENTUNUT', 'EI_KORTTIA', 'EI_PROFIILIA'].includes(tila?.tila);
}
