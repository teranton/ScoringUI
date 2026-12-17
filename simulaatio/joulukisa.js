// NoSA:n joulukisa 22.12.2026 (Compak ryhmittäin, 2 × 25 kiekkoa, layoutin puhelin) muistissa: KISANSPEKSIT, Aikataulu ja
// pääsivu kuten kisan taulukossa 17.12.2026 (luettu vain lukien). Nimet on vaihdettu keksittyihin, ohjetekstit lyhennetty ja
// pääsivun tulossarakkeet tyhjennetty (taulukossa oli testituloksia). Rakenne on oikean kisan: 7 ryhmää × 6 paikkaa,
// vapaat paikat 33 ja 36 (numero nimenä), radat peräkkäin samalla radalla (RATOJA_RINNAKKAIN 1), ensin RATA 1 klo 18.00
// alkaen ryhmät 1–7 vartin välein, sitten RATA 2 klo 20.05 alkaen. Aikataulun ylimääräinen "Ryhmä 2" sarakkeessa I
// (otsikoton sarake) on mukana kuten taulukossa.
import { luoAvain } from '../api/_lib/kirjausAvain.js';
import { satunnainen } from './kisa.js';

const SUKUNIMET = ['Aaltonen', 'Berg', 'Cederberg', 'Dahl', 'Eskola', 'Forsman', 'Grönroos', 'Heikkilä', 'Ikonen', 'Järvinen',
  'Korhonen', 'Laine', 'Mäkelä', 'Nieminen', 'Ojala', 'Peltonen', 'Rantanen', 'Salo', 'Toivonen', 'Uusitalo', 'Virtanen',
  'Wikström', 'Ylönen', 'Österberg'];
const ETUNIMET = ['Aino', 'Eero', 'Ilkka', 'Juha', 'Kari', 'Leena', 'Mikko', 'Niina', 'Olli', 'Pekka', 'Riikka', 'Sami', 'Tiina', 'Ville'];

// Sarjat ja seurat paikoittain kuten taulukossa (nimet keksittyjä); null = vapaa paikka.
const PAIKAT = [
  ['Y', 'SSG'], ['Y', 'KajA'], ['Y66', 'FSK'], ['N', 'TorSA'], ['Y', 'NoSA'], ['Y', 'SSG'],
  ['Y56', 'NoSA'], ['Y', 'YMS'], ['Y66', 'VihAs'], ['Y', 'IMAS'], ['N', 'KajA'], ['Y', 'NoSA'],
  ['Y', 'SA'], ['Y56', 'SSG'], ['Y73', 'KSA'], ['Y', 'YMS'], ['Y', 'NoSA'], ['N', 'KSA'],
  ['Y', 'FSK'], ['Y', 'OMAS'], ['Y73', 'KSA'], ['Y56', 'KSA'], ['Y', 'YMS'], ['Y', 'NoSA'],
  ['N', 'ViitA'], ['Y', 'KajA'], ['Y73', 'SA'], ['Y', 'OMAS'], ['Y56', 'SA'], ['Y', 'RaHa'],
  ['N', 'KajA'], ['Y', 'NoSA'], null, ['Y', 'HyMa'], ['Y56', 'SMY'], null,
  ['Y', 'FSK'], ['N', 'OMAS'], ['Y66', 'SSG'], ['Y', 'JSF'], ['Y', 'HyMa'], ['Y56', 'RS']
];

// KISANSPEKSIT sarakkeet A:C (Selite, Avain, Arvo) ja asemataulukko F:H kuten taulukossa (ohjeet pois).
const SPEKSIT = [
  ['KILPAILUN ASETUKSET', '', '', '', '', 'ASEMAT'],
  ['Selite', 'Avain', 'Arvo', 'Ohje', '', 'Asema', 'Maks', 'Toiseksi paras'],
  ['Kisan aikana', '', '', '', '', '1', '25', '1'],
  ['Kilpailun tila', 'KILPAILUNSTATUS', 'RUNNING', '', '', '2', '25', '1'],
  ['Aikataulu näkyy sivulla', 'AIKATAULU_NAKYVYYS', 'FALSE'],
  ['Logot näkyvät sivulla', 'LOGOT_NAKYVYYS', 'FALSE'],
  [],
  ['Kilpailun rakenne (uusi kilpailu täyttää, ei yleensä muuteta)'],
  ['Kilpailun tyyppi', 'KILPAILUTYYPPI', 'COMPAK'],
  ['Osallistujia', 'OSALLISTUJAT', '40'],
  ['Tulossarakkeita (layoutit / asemat)', 'LAYOUT/KISA', '2'],
  ['Asemia yhteensä', 'Asemien määrä', '2'],
  ['Päivätuloksia', 'Päivätuloksia kpl', '2'],
  [],
  ['Radat ja asemat (asemataulukko sarakkeissa F:I)'],
  ['Rata 1', 'RATA1_NIMI', 'RATA 1'],
  ['Rata 2', 'RATA2_NIMI', 'RATA 2'],
  ...[3, 4, 5, 6, 7, 8].map((n) => [`Rata ${n}`, `RATA${n}_NIMI`]),
  ['Rata 1 ohjelma', 'RATA1_OHJELMA', ''],
  ['Rata 2 ohjelma', 'RATA2_OHJELMA', ''],
  [],
  ['Ilmoittautuminen ja saapuminen'],
  ['Ilmoittautumisen tapa', 'ILMOITTAUTUMISTAPA', 'SUOMISPORT'],
  ['Maksu saapuessa', 'MAKSU_KISAPAIKALLA', 'ENNAKKO'],
  [],
  ['Aikataulu ja ryhmät'],
  ['Ensimmäinen lähtö (kellonaika)', 'ALOITUS_AIKA', '18:00:00'],
  ['Ampujan aika (Compak)', 'AMPUJAN_AIKA', '3:20'],
  ['Ratoja päivässä', 'LAYOUT/PÄIVÄ', '2'],
  ['Aikataulun malli', 'AIKATAULU_MALLI', 'GROUPS'],
  ['Aikataulun ryhmäkoko', 'AIKATAULURYHMAKOKO', '6'],
  ['Ensimmäinen kilpailupäivä', 'ALKUPAIVA', '2026-12-22'],
  ['Ryhmien lähtöväli (min)', 'RYHMAVALI', '15'],
  ['Tauko istuntojen välissä (min)', 'ISTUNTOTAUKO', '20'],
  ['Ryhmien aloitus', 'ALOITUSTAPA', 'PERAKKAIN'],
  ['Compak-ryhmän kierto', 'COMPAK_KIERTO', 'SAANTO'],
  ['Ratoja yhtä aikaa', 'RATOJA_RINNAKKAIN', '1'],
  [],
  ['Mobiilikirjaus ja tuloskortit'],
  ['Mobiilikirjauksen tulokset', 'MOBIILI_TULOKSET', 'SUORAAN'],
  ['Merkki ruutuun, jota ei ammuta', 'Tyhjän ruudun symboli', '//'],
  ['Sallitut toimintahäiriöt', 'TOIMINTAHAIRIOT', '1']
];

const AIKATAULU_RYHMIA = 7;
const RYHMAKOKO = 6;
export const LAYOUT_ALKU = { 1: 18 * 60, 2: 20 * 60 + 5 };
export const RYHMAVALI_MIN = 15;

// Kisa simulaatiolle (sama muoto kuin kisa.js luoKisa): totuus[layout][nro] = 25 merkkiä X/O.
export function luoJoulukisa({ sheetId, salaisuus, osumaTn = 0.85, siemen = 1, suoraan = true }) {
  const rnd = satunnainen(siemen * 7919 + 29);
  const ampujat = PAIKAT.map((p, i) => ({
    nro: i + 1,
    nimi: p ? `${SUKUNIMET[i % SUKUNIMET.length]} ${ETUNIMET[(i * 5 + 3) % ETUNIMET.length]}` : String(i + 1),
    sarja: p ? p[0] : '', seura: p ? p[1] : '', vapaa: !p
  }));

  const kello = (min) => `${Math.floor(min / 60)}.${String(min % 60).padStart(2, '0')}`;
  const aikataulu = [[], ['', '', 'Tiistai klo 18.00', '', '', '', 'Tiistai klo 20.05'], ['', 'Start', 'RATA 1', 'RATA 2', '', 'Start', 'RATA 1', 'RATA 2']];
  for (let r = 0; r < AIKATAULU_RYHMIA; r++) {
    const rivi = ['', kello(LAYOUT_ALKU[1] + r * RYHMAVALI_MIN), `Ryhmä ${r + 1}`, '', '', kello(LAYOUT_ALKU[2] + r * RYHMAVALI_MIN), '', `Ryhmä ${r + 1}`];
    if (r === 1) rivi.push('Ryhmä 2');
    aikataulu.push(rivi);
  }
  aikataulu.push([], [], ['Ryhmä', '', '', '', '', 'Ryhmä'], []);
  // Ryhmälista kahdessa palstassa (ryhmät 1–4 vasemmalla, 5–7 oikealla) kuten Luo aikataulu kirjoittaa sen.
  for (let i = 0; i < 4 * RYHMAKOKO; i++) {
    const vasen = ampujat[i];
    const oikea = ampujat[4 * RYHMAKOKO + i];
    const solut = (a, eka) => (a ? [eka ? String(Math.ceil(a.nro / RYHMAKOKO)) : '', String(a.nro), a.nimi, ...(a.vapaa ? [] : [a.sarja, a.seura])] : []);
    const v = solut(vasen, i % RYHMAKOKO === 0);
    const o = solut(oikea, i % RYHMAKOKO === 0);
    aikataulu.push(o.length ? [...v, ...Array(5 - v.length).fill(''), ...o] : v);
  }

  const paa = [['NRO', 'Ilmoittautunut', 'NIMI', 'SARJA', 'SEURA', 'TULOS', 'LA', 'SU', '1', '2', 'TULOS YHT.', 'Ratko1', 'Ratko2', 'Keskiarvo']];
  for (const a of ampujat) {
    paa.push([a.nro, '', a.nimi, a.sarja, a.seura, { kaava: '=SUM(I:J)', arvo: 0 }, { kaava: '=SUM(I:J)', arvo: 0 }, '', '', '']);
  }
  paa.push(['', '', '', '', '', { kaava: '=SUM(I:J)', arvo: 0 }, { kaava: '=SUM(I:J)', arvo: 0 }]);

  const totuus = { 1: {}, 2: {} };
  for (const layout of [1, 2]) {
    for (const a of ampujat.filter((x) => !x.vapaa)) {
      totuus[layout][a.nro] = Array.from({ length: 25 }, () => (rnd() < osumaTn ? 'X' : 'O')).join('');
    }
  }
  // Ryhmät aikataulusta: { ryhma, ampujat, alku: { layout: minuutit } }.
  const ryhmat = Array.from({ length: AIKATAULU_RYHMIA }, (_, r) => ({
    ryhma: r + 1,
    ampujat: ampujat.slice(r * RYHMAKOKO, (r + 1) * RYHMAKOKO).filter((a) => !a.vapaa),
    alku: { 1: LAYOUT_ALKU[1] + r * RYHMAVALI_MIN, 2: LAYOUT_ALKU[2] + r * RYHMAVALI_MIN }
  }));

  const speksit = SPEKSIT.map((r) => (r[1] === 'MOBIILI_TULOKSET' ? [r[0], r[1], suoraan ? 'SUORAAN' : 'TOIMISTO'] : r));
  const voimassaAsti = Math.floor(Date.now() / 1000) + 3 * 24 * 3600;
  return {
    sheetId,
    layoutit: 2,
    ampujat,
    ryhmat,
    totuus,
    // ScoringLib näyttää yhden layoutkoodin radalle (RATOJA_RINNAKKAIN 1: layoutin 1 koodi kattaa molemmat).
    koodi: (sarake = 1) => luoAvain({ sheetId, sarake, ryhmittain: true, voimassaAsti }, salaisuus),
    valilehdet: {
      KISANSPEKSIT: { rivit: speksit },
      Aikataulu: { rivit: aikataulu },
      'OSALLISTUJAT+TULOKSET': { rivit: paa }
    }
  };
}
