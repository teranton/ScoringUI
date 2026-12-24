// src/hallinta/logiikka/asetukset.js
// Kilpailun asetukset lomakkeena. Avaimet ovat samat kuin taulukon KISANSPEKSIT-välilehdellä
// (contract/sheet-layout.md, ScoringLib KilpailuPohja.UUDET_ASETUKSET), jotta julkisen puolen jäsentimet
// (utils/kisaAsetukset.js ym.) toimivat tietokannan asetuksilla sellaisinaan. Osiot ja järjestys kuten
// KilpailuPohja.SPEKSIT_OSIOT. Rakenne (radat ja asemat) on omina riveinään, ei tässä.

const KYLLA_EI = ['TRUE', 'FALSE'];

export const ASETUSOSIOT = [
  {
    nimi: 'Kisan aikana',
    asetukset: [
      { avain: 'KILPAILUNSTATUS', selite: 'Kilpailun tila', valinnat: ['UPCOMING', 'RUNNING', 'PAUSED', 'FINISHED'],
        nimet: { UPCOMING: 'Tulossa', RUNNING: 'Käynnissä', PAUSED: 'Tauolla', FINISHED: 'Päättynyt' } },
      { avain: 'AIKATAULU_NAKYVYYS', selite: 'Aikataulu näkyy yleisölle', valinnat: ['TRUE', 'AFTER_START', 'FALSE'],
        nimet: { TRUE: 'Kyllä', AFTER_START: 'Kisan alettua', FALSE: 'Ei' } },
      { avain: 'LOGOT_NAKYVYYS', selite: 'Sponsorilogot näkyvät', valinnat: KYLLA_EI, nimet: { TRUE: 'Kyllä', FALSE: 'Ei' } }
    ]
  },
  {
    nimi: 'Ilmoittautuminen ja saapuminen',
    asetukset: [
      { avain: 'ILMOITTAUTUMISTAPA', selite: 'Ilmoittautumisen tapa', valinnat: ['SUOMISPORT', 'LOMAKE'],
        nimet: { SUOMISPORT: 'Suomisport', LOMAKE: 'Lomake tulospalvelussa' } },
      { avain: 'ILMOITTAUTUMINEN_PAATTYY', selite: 'Ilmoittautuminen päättyy', tyyppi: 'aika',
        ohje: 'Tyhjä = ensimmäisen kilpailupäivän alussa.' },
      { avain: 'ILMOITTAUTUMISEN_SARJAT', selite: 'Sarjat', ohje: 'Pilkuilla, esim. Y, Y20, Y56, N. Lomakkeen ja osallistujalistan sarjavalikko.' },
      { avain: 'ILMOITTAUTUMISEN_MAKSIMI', selite: 'Osallistujia enintään', tyyppi: 'luku', ohje: 'Tyhjä = ei rajaa.' },
      { avain: 'ILMOITTAUTUMISEN_VARASIJAT', selite: 'Varasijoja', tyyppi: 'luku' },
      { avain: 'MAKSU_KISAPAIKALLA', selite: 'Maksu saapuessa', valinnat: ['ENNAKKO', 'KAIKKI'],
        nimet: { ENNAKKO: 'Ennakkoon maksaneet ohi', KAIKKI: 'Kaikki maksavat paikalla' } },
      { avain: 'OSALLISTUMISMAKSU', selite: 'Osallistumismaksu (€)', tyyppi: 'luku' }
    ]
  },
  {
    nimi: 'Aikataulu ja ryhmät',
    asetukset: [
      { avain: 'ALKUPAIVA', selite: 'Ensimmäinen kilpailupäivä', tyyppi: 'pvm' },
      { avain: 'ALOITUS_AIKA', selite: 'Aloitusaika', tyyppi: 'kello' },
      { avain: 'AMPUJAN_AIKA', selite: 'Ampujan aika (Compak linja, m:ss)', vain: ['COMPAK'] },
      { avain: 'LAYOUT/PÄIVÄ', selite: 'Layoutteja ensimmäisenä päivänä', tyyppi: 'luku', ohje: 'Kaksipäiväisessä kisassa; tyhjä = yksi päivä.' },
      { avain: 'AIKATAULU_MALLI', selite: 'Aikataulun malli', valinnat: ['INLINE', 'GROUPS'],
        nimet: { INLINE: 'Compak linjana', GROUPS: 'Ryhmäaikataulu' } },
      { avain: 'AIKATAULURYHMAKOKO', selite: 'Ryhmäkoko', valinnat: ['INLINE', '5', '6'] },
      { avain: 'RYHMAVALI', selite: 'Ryhmien lähtöväli (min)', tyyppi: 'luku' },
      { avain: 'ISTUNTOTAUKO', selite: 'Tauko istuntojen välissä (min)', tyyppi: 'luku' },
      { avain: 'ALOITUSTAPA', selite: 'Ryhmien aloitus', valinnat: ['PERAKKAIN', 'ASEMILTA'],
        nimet: { PERAKKAIN: 'Peräkkäin ensimmäiseltä asemalta', ASEMILTA: 'Yhtä aikaa eri asemilta' } },
      { avain: 'RATOJA_RINNAKKAIN', selite: 'Ratoja yhtä aikaa', tyyppi: 'luku', ohje: 'Tyhjä = kaikki päivän layoutit rinnakkain.' }
    ]
  },
  {
    nimi: 'Tuomarointi ja korostukset',
    asetukset: [
      { avain: 'Ei tuomaroivat:', selite: 'Sarjat, jotka eivät tuomaroi', ohje: 'Pilkuilla, esim. Y20, N.' },
      { avain: 'Bib tuomaroivat', selite: 'Tuomaroivat numerolapussa' },
      { avain: 'Korostukset päällä', selite: 'Paras ja toiseksi paras korostetaan', valinnat: KYLLA_EI, nimet: { TRUE: 'Kyllä', FALSE: 'Ei' } },
      { avain: 'Isäntäseura', selite: 'Isäntäseura' },
      { avain: 'Järjestävät seurat:', selite: 'Järjestävät seurat' }
    ]
  },
  {
    nimi: 'Mobiilikirjaus ja tuloskortit',
    asetukset: [
      { avain: 'MOBIILI_TULOKSET', selite: 'Mobiilitulokset tuloksiin', valinnat: ['TOIMISTO', 'SUORAAN'],
        nimet: { TOIMISTO: 'Toimisto tuo', SUORAAN: 'Suoraan tuloksiin' } },
      { avain: 'TOIMINTAHAIRIOT', selite: 'Sallitut toimintahäiriöt per kortti', valinnat: ['0', '1', '2', '3', '4', '5'] },
      { avain: 'POISTETUT_KIEKOT', selite: 'Kaikilta poistetut kiekot', ohje: 'rata/kiekko pilkuilla, esim. 3/12. Muutetaan tulossyötöstä.', vainLuku: true }
    ]
  },
  {
    nimi: 'Tulokset ja palkintojako',
    asetukset: [
      { avain: 'RATKO_PALKINTO_SIJA', selite: 'Ratkottavat sijat', tyyppi: 'luku', ohje: 'Tasatulokset ratkotaan tähän sijaan asti.' },
      { avain: 'OPEN_SARJA', selite: 'Yhteinen sarja', valinnat: ['', 'Y', 'OPEN', 'EI'],
        nimet: { '': 'Päätellään sarjoista', Y: 'Y (kaikki)', OPEN: 'Y (OPEN)', EI: 'Ei yhteistä' } },
      { avain: 'HIGH_GUN', selite: 'High Gun -palkintoja', tyyppi: 'luku' },
      { avain: 'HIGH_GUN_POIS_SARJOISTA', selite: 'High Gun -voittajat pois sarjoista', valinnat: KYLLA_EI, nimet: { TRUE: 'Kyllä', FALSE: 'Ei' } }
    ]
  },
  {
    nimi: 'Tuonnit',
    asetukset: [
      { avain: 'Vain päivätulokset', selite: 'Kitiin vain päivätulokset', valinnat: KYLLA_EI, nimet: { TRUE: 'Kyllä', FALSE: 'Ei (asemittain)' },
        ohje: 'Kitin osatulokset päivittäin eikä asemittain.' }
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
 * Tarkistaa yhden arvon. Palauttaa virhetekstin tai tyhjän. Tyhjä arvo kelpaa aina (oletus).
 */
export function tarkistaAsetus(avain, arvo) {
  const k = KAIKKI.get(avain);
  const v = String(arvo ?? '').trim();
  if (!k || v === '') return '';
  if (k.valinnat && !k.valinnat.includes(v)) return `Valitse jokin: ${k.valinnat.filter(Boolean).join(', ')}.`;
  if (k.tyyppi === 'luku' && !/^\d+$/.test(v)) return 'Kokonaisluku.';
  if (k.tyyppi === 'kello' && !/^([01]?\d|2[0-3])[:.][0-5]\d$/.test(v)) return 'Kellonaika, esim. 09:00.';
  if (k.tyyppi === 'pvm' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return 'Päivämäärä.';
  if (k.tyyppi === 'aika' && Number.isNaN(Date.parse(v))) return 'Päivä ja kellonaika.';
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
