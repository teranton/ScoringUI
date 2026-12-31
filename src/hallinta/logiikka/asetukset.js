// src/hallinta/logiikka/asetukset.js
// Kilpailun asetukset lomakkeena. Avaimet ovat samat kuin taulukon KISANSPEKSIT-välilehdellä
// (contract/sheet-layout.md, ScoringLib KilpailuPohja.UUDET_ASETUKSET), jotta julkisen puolen jäsentimet
// (utils/kisaAsetukset.js ym.) toimivat tietokannan asetuksilla sellaisinaan. Osiot ja järjestys kuten
// KilpailuPohja.SPEKSIT_OSIOT tasoittain (TASOT). Rakenne (radat ja asemat) on omina riveinään, ei tässä.

import { tasoitustenVirheet } from '../../tietokanta/tasoitus.js';

const KYLLA_EI = ['TRUE', 'FALSE'];

// Tasot kuten KISANSPEKSIT-katselmoinnin ehdotuksessa ("KISANSPEKSIT review and levels", joulukuu 2026):
// 1 Perusasetukset (täytetään ennen ilmoittautumista), 2 Kisan aikana (toimisto kisapäivänä),
// 3 Lisäasetukset (oletus käy yleensä, suljettu), 4 Järjestelmä (luonti ja toiminnot kirjoittavat, suljettu).
// Tason sisällä toiminnon mukaiset alaotsikot pysyvät. Kisainfo-avaimia (KUVAUS ym.) ei vielä lueta
// tietokantakisoista, joten tason 1 alussa ovat kilpailun perustiedot (nimi, paikka, päivät, järjestäjä).
export const TASOT = [
  { taso: 1, nimi: 'Perusasetukset', ohje: 'täytä ennen ilmoittautumista', auki: true },
  { taso: 2, nimi: 'Kisan aikana', ohje: 'toimisto muuttaa kisapäivänä', auki: true },
  { taso: 3, nimi: 'Lisäasetukset', ohje: 'oletus käy yleensä', auki: false },
  { taso: 4, nimi: 'Järjestelmä', ohje: 'luonti ja toiminnot kirjoittavat, älä muokkaa', auki: false }
];

export const ASETUSOSIOT = [
  {
    taso: 1,
    nimi: 'Ilmoittautuminen ja maksu',
    asetukset: [
      { avain: 'ILMOITTAUTUMISTAPA', selite: 'Ilmoittautumisen tapa', valinnat: ['SUOMISPORT', 'LOMAKE'],
        nimet: { SUOMISPORT: 'Suomisport', LOMAKE: 'Lomake tulospalvelussa' } },
      { avain: 'ILMOITTAUTUMINEN_PAATTYY', selite: 'Ilmoittautuminen päättyy', tyyppi: 'aika',
        ohje: 'Tyhjä = ensimmäisen kilpailupäivän alussa.' },
      { avain: 'ILMOITTAUTUMISEN_SARJAT', selite: 'Sarjat', ohje: 'Pilkuilla, esim. Y, Y20, Y56, N. Lomakkeen ja osallistujalistan sarjavalikko.' },
      { avain: 'ILMOITTAUTUMISEN_MAKSIMI', selite: 'Osallistujia enintään', tyyppi: 'luku', ohje: 'Tyhjä = ei rajaa.' },
      { avain: 'ILMOITTAUTUMISEN_VARASIJAT', selite: 'Varasijoja', tyyppi: 'luku' },
      { avain: 'OSALLISTUMISMAKSU', selite: 'Osallistumismaksu (€)', tyyppi: 'luku' },
      { avain: 'MAKSU_KISAPAIKALLA', selite: 'Maksu saapuessa', valinnat: ['ENNAKKO', 'KAIKKI'],
        nimet: { ENNAKKO: 'Ennakkoon maksaneet ohi', KAIKKI: 'Kaikki maksavat paikalla' } }
    ]
  },
  {
    taso: 1,
    nimi: 'Kilpailupäivä ja seurat',
    asetukset: [
      { avain: 'ALOITUS_AIKA', selite: 'Aloitusaika', tyyppi: 'kello', aikataulu: 'aika' },
      { avain: 'Järjestävät seurat:', selite: 'Järjestävät seurat', ohje: 'Pilkuilla, esim. HSA, NoSA.', aikataulu: 'korostus', myosAsetuksissa: true }
    ]
  },
  {
    taso: 2,
    nimi: 'Kisan aikana',
    asetukset: [
      { avain: 'KILPAILUNSTATUS', selite: 'Kilpailun tila', valinnat: ['UPCOMING', 'RUNNING', 'PAUSED', 'FINISHED'],
        nimet: { UPCOMING: 'Tulossa', RUNNING: 'Käynnissä', PAUSED: 'Tauolla', FINISHED: 'Päättynyt' } },
      { avain: 'AIKATAULU_NAKYVYYS', selite: 'Aikataulu näkyy yleisölle', valinnat: ['TRUE', 'AFTER_START', 'FALSE'],
        nimet: { TRUE: 'Kyllä', AFTER_START: 'Kisan alettua', FALSE: 'Ei' } },
      { avain: 'LOGOT_NAKYVYYS', selite: 'Sponsorilogot näkyvät', valinnat: KYLLA_EI, nimet: { TRUE: 'Kyllä', FALSE: 'Ei' } },
      { avain: 'MOBIILI_TULOKSET', selite: 'Mobiilitulokset tuloksiin', valinnat: ['TOIMISTO', 'SUORAAN'],
        nimet: { TOIMISTO: 'Toimisto tuo', SUORAAN: 'Suoraan tuloksiin' }, ohje: 'Päätetään, kun mobiilikirjaus otetaan käyttöön.' }
    ]
  },
  {
    taso: 3,
    nimi: 'Aikataulu ja ryhmät',
    asetukset: [
      { avain: 'AIKATAULU_AUTOMAATTINEN', selite: 'Aikataulu päivittyy automaattisesti', valinnat: KYLLA_EI, nimet: { TRUE: 'Kyllä', FALSE: 'Ei' },
        ohje: 'Aikataulu lasketaan ja tallennetaan uudelleen, kun ampujia lisätään, perutaan tai arvotaan tai aikataulun asetus muuttuu, kunnes kilpailu alkaa. Käsin muokattua aikataulua ei kirjoiteta yli.',
        aikataulu: 'automaatti', myosAsetuksissa: true },
      { avain: 'AMPUJAN_AIKA', selite: 'Ampujan aika (Compak linja, m:ss)', vain: ['COMPAK'], aikataulu: 'aika', linja: true },
      { avain: 'LAYOUT/PÄIVÄ', selite: 'Layoutteja ensimmäisenä päivänä', tyyppi: 'luku', ohje: 'Kaksipäiväisessä kisassa; tyhjä = yksi päivä.' },
      { avain: 'AIKATAULURYHMAKOKO', selite: 'Ryhmäkoko', valinnat: ['INLINE', '5', '6'] },
      { avain: 'RYHMAVALI', selite: 'Ryhmien lähtöväli (min)', tyyppi: 'luku', aikataulu: 'aika', ryhmat: true },
      { avain: 'ISTUNTOTAUKO', selite: 'Tauko istuntojen välissä (min)', tyyppi: 'luku', aikataulu: 'aika', ryhmat: true },
      { avain: 'ALOITUSTAPA', selite: 'Ryhmien aloitus', valinnat: ['PERAKKAIN', 'ASEMILTA'], vain: ['SPORTING', 'FITASC', 'ESP'],
        nimet: { PERAKKAIN: 'Peräkkäin ensimmäiseltä asemalta', ASEMILTA: 'Yhtä aikaa eri asemilta' }, aikataulu: 'aika', ryhmat: true },
      { avain: 'RATOJA_RINNAKKAIN', selite: 'Ratoja yhtä aikaa', tyyppi: 'luku', ohje: 'Tyhjä = kaikki päivän layoutit rinnakkain.', aikataulu: 'aika', ryhmat: true }
    ]
  },
  {
    taso: 3,
    nimi: 'Tuomarointi ja korostukset',
    asetukset: [
      { avain: 'Ei tuomaroivat:', selite: 'Sarjat, jotka eivät tuomaroi', ohje: 'Pilkuilla, esim. Y66, Y73, Y17. Arvonta levittää ne ryhmiin.', aikataulu: 'korostus', myosAsetuksissa: true },
      { avain: 'Bib tuomaroivat', selite: 'Punainen palkki ei tuomaroivien numerolappuun', valinnat: KYLLA_EI, nimet: { TRUE: 'Kyllä', FALSE: 'Ei' } },
      { avain: 'Korostukset päällä', selite: 'Korosta ei tuomaroivat sarjat', valinnat: KYLLA_EI, nimet: { TRUE: 'Kyllä', FALSE: 'Ei' },
        ohje: 'Keltaisella aikataulussa.', aikataulu: 'korostus' },
      // Taulukossa avain on "Isäntäseura", mutta arvo on kytkin (TimetableTauko.js switchClub), ei seuran nimi.
      { avain: 'Isäntäseura', selite: 'Korosta järjestävät seurat', valinnat: KYLLA_EI, nimet: { TRUE: 'Kyllä', FALSE: 'Ei' },
        ohje: 'Vihreällä aikataulussa.', aikataulu: 'korostus' }
    ]
  },
  {
    taso: 3,
    nimi: 'Tulokset ja palkintojako',
    asetukset: [
      { avain: 'TASOITUKSET', selite: 'Tasoituskiekot sarjoittain (per layout)', tyyppi: 'tasoitus',
        ohje: 'Esim. SML: M50=1, M60=2, M70=4, N=2, S20=1, S17=2, S15=4, N50=4. Layoutin tulos tasoituksineen enintään layoutin maksimi. Tyhjä = ei tasoitusta.' },
      { avain: 'RATKO_PALKINTO_SIJA', selite: 'Ratkottavat sijat', tyyppi: 'luku', ohje: 'Tasatulokset ratkotaan tähän sijaan asti.' },
      { avain: 'OPEN_SARJA', selite: 'Yhteinen sarja', valinnat: ['', 'Y', 'OPEN', 'EI'],
        nimet: { '': 'Päätellään sarjoista', Y: 'Y (kaikki)', OPEN: 'Y (OPEN)', EI: 'Ei yhteistä' } },
      { avain: 'HIGH_GUN', selite: 'High Gun -palkintoja', tyyppi: 'luku' },
      { avain: 'HIGH_GUN_POIS_SARJOISTA', selite: 'High Gun -voittajat pois sarjoista', valinnat: KYLLA_EI, nimet: { TRUE: 'Kyllä', FALSE: 'Ei' } }
    ]
  },
  {
    taso: 3,
    nimi: 'Mobiilikirjaus ja tuonnit',
    asetukset: [
      { avain: 'TOIMINTAHAIRIOT', selite: 'Sallitut toimintahäiriöt per kortti', valinnat: ['0', '1', '2', '3', '4', '5'] },
      { avain: 'Vain päivätulokset', selite: 'Kitiin vain päivätulokset', valinnat: KYLLA_EI, nimet: { TRUE: 'Kyllä', FALSE: 'Ei (asemittain)' },
        ohje: 'Kitin osatulokset päivittäin eikä asemittain.' }
    ]
  },
  {
    taso: 4,
    nimi: 'Järjestelmä',
    asetukset: [
      { avain: 'AIKATAULU_MALLI', selite: 'Aikataulun malli', valinnat: ['INLINE', 'GROUPS'],
        nimet: { INLINE: 'Compak linjana', GROUPS: 'Ryhmäaikataulu' }, ohje: 'Asetetaan kisaa luotaessa. Muutos vaatii uuden aikataulun.' },
      { avain: 'ALKUPAIVA', selite: 'Ensimmäinen kilpailupäivä', tyyppi: 'pvm', ohje: 'Asetetaan kisaa luotaessa.' },
      { avain: 'POISTETUT_KIEKOT', selite: 'Kaikilta poistetut kiekot', ohje: 'rata/kiekko pilkuilla, esim. 3/12. Muutetaan mobiilikirjauksesta.', vainLuku: true },
      { avain: 'MOBIILI_NOLLATTU', selite: 'Mobiilikirjaus nollattu', ohje: 'Kirjoitetaan nollauksessa. Laitteet hylkäävät tätä vanhemmat kortit.', vainLuku: true }
    ]
  }
];

const KAIKKI = new Map(ASETUSOSIOT.flatMap((o) => o.asetukset.map((a) => [a.avain, a])));

export function asetuksenKuvaus(avain) {
  return KAIKKI.get(avain) || null;
}

/** Osiot, jotka näytetään kilpailun tyypille (`vain` rajaa asetuksen tyyppeihin). */
export function osiotTyypille(tyyppi) {
  return ASETUSOSIOT.map((o) => ({ ...o, asetukset: o.asetukset.filter((a) => !a.vain || a.vain.includes(tyyppi)) }))
    .filter((o) => o.asetukset.length);
}

/**
 * Tasot osioineen kilpailun tyypille: [{ taso, nimi, ohje, auki, osiot }]. Aikataulu-sivulla muutettavat asetukset
 * (`aikataulu`) eivät ole täällä, paitsi `myosAsetuksissa` (käytetään muuallakin, esim. arvonnassa).
 */
export function tasotTyypille(tyyppi) {
  const osiot = osiotTyypille(tyyppi)
    .map((o) => ({ ...o, asetukset: o.asetukset.filter((a) => !a.aikataulu || a.myosAsetuksissa) }))
    .filter((o) => o.asetukset.length);
  return TASOT.map((t) => ({ ...t, osiot: osiot.filter((o) => o.taso === t.taso) }));
}

/**
 * Aikataulu-sivun asetukset: { aika: [...], korostus: [...], automaatti: [AIKATAULU_AUTOMAATTINEN] }. Compak linjalla ampujan aika, ryhmäaikataululla
 * lähtöväli, tauko, aloitustapa (ei Compak) ja ratoja yhtä aikaa.
 */
export function aikataulunAsetukset(tyyppi, ryhmittain) {
  const kaikki = osiotTyypille(tyyppi).flatMap((o) => o.asetukset).filter((a) => a.aikataulu)
    .filter((a) => (a.linja ? !ryhmittain : true) && (a.ryhmat ? ryhmittain : true));
  // Korostuksissa lista ja sen kytkin rinnakkain.
  const jarjestys = ['Ei tuomaroivat:', 'Korostukset päällä', 'Järjestävät seurat:', 'Isäntäseura'];
  const korostus = kaikki.filter((a) => a.aikataulu === 'korostus').sort((x, y) => jarjestys.indexOf(x.avain) - jarjestys.indexOf(y.avain));
  return { aika: kaikki.filter((a) => a.aikataulu === 'aika'), korostus, automaatti: kaikki.filter((a) => a.aikataulu === 'automaatti') };
}

/**
 * Tarkistaa yhden arvon. Palauttaa virhetekstin tai tyhjän. Tyhjä arvo kelpaa aina (oletus).
 */
export function tarkistaAsetus(avain, arvo) {
  const k = KAIKKI.get(avain);
  const v = String(arvo ?? '').trim();
  if (!k || v === '') return '';
  if (k.valinnat && !k.valinnat.includes(v)) return `Valitse jokin: ${k.valinnat.filter(Boolean).join(', ')}.`;
  if (k.tyyppi === 'luku' && !/^\d+$/.test(v)) return 'Kokonaisluku.';
  if (k.tyyppi === 'kello' && !/^([01]?\d|2[0-3])[:.][0-5]\d([:.][0-5]\d)?$/.test(v)) return 'Kellonaika, esim. 09:00.';
  if (k.tyyppi === 'pvm' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return 'Päivämäärä.';
  if (k.tyyppi === 'aika' && Number.isNaN(Date.parse(v))) return 'Päivä ja kellonaika.';
  if (k.tyyppi === 'tasoitus') {
    const vaarat = tasoitustenVirheet(v);
    if (vaarat.length) return `Sarja ja osumat, esim. M50=1. Ei luettu: ${vaarat.join(', ')}.`;
  }
  return '';
}

/** Kaikkien muuttuneiden asetusten virheet: { avain: teksti }. */
export function asetustenVirheet(asetukset) {
  const virheet = {};
  for (const [avain, arvo] of Object.entries(asetukset || {})) {
    const v = tarkistaAsetus(avain, arvo);
    if (v) virheet[avain] = v;
  }
  return virheet;
}

/** Sarjat ILMOITTAUTUMISEN_SARJAT-asetuksesta listaksi. */
export function sarjatAsetuksista(asetukset) {
  return String(asetukset?.ILMOITTAUTUMISEN_SARJAT || '').split(/[,;]/).map((s) => s.trim()).filter(Boolean);
}
