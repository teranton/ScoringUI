// Simuloitu Compak-kisa: KISANSPEKSIT, aikataulu kuten ScoringLibin Compak aikataulu (radat rinnakkain, kierrokset
// allekkain samassa sarakkeessa, ryhmät kiertävät radalta toiselle), pääsivu OSALLISTUJAT+TULOKSET ja jokaisen ampujan
// todelliset kiekot (totuus), joihin laitteiden kortteja ja pääsivun tuloksia lopuksi verrataan.
import { luoAvain } from '../api/_lib/kirjausAvain.js';

const SUKUNIMET = ['Aaltonen', 'Berg', 'Cederberg', 'Dahl', 'Eskola', 'Forsman', 'Grönroos', 'Heikkilä', 'Ikonen', 'Järvinen',
  'Korhonen', 'Laine', 'Mäkelä', 'Nieminen', 'Ojala', 'Peltonen', 'Rantanen', 'Salo', 'Toivonen', 'Uusitalo', 'Virtanen',
  'Wikström', 'Ylönen', 'Österberg'];
const ETUNIMET = ['Aino', 'Eero', 'Ilkka', 'Juha', 'Kari', 'Leena', 'Mikko', 'Niina', 'Olli', 'Pekka', 'Riikka', 'Sami', 'Tiina', 'Ville'];

// Toistettava satunnaislukugeneraattori (mulberry32): sama siemen = sama kisa ja samat tapahtumat.
export function satunnainen(siemen) {
  let a = siemen >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const kello = (min) => `${Math.floor(min / 60)}.${String(min % 60).padStart(2, '0')}`;

// Kuten ScoringLibin Compak aikataulu (TimetableTauko.rakennaSarakkeet): radat = rinnakkaiset radat (aikataulun sarakkeet),
// ampujat jaetaan ryhmiin radoittain ja jokainen ryhmä kiertää kaikki radat (ryhmä siirtyy radalta c radalle c + 1).
// kierroksia: montako kertaa radat ammutaan (100 kiekkoa = 2 rataa × 2 kierrosta); kierrokset ovat samoissa sarakkeissa
// RATOJEN VAIHTO -rivin alla, otsikko "Rata 1 / Rata 3". Tulossarakkeita (Compak-ratoja) on radat × kierroksia.
// vapaat: aikataulun vapaat paikat (numero nimen paikalla). ohjelmat: radan ohjelma (SSSD, SDD, SSSSS) tulossarakkeittain.
// suoraan: KISANSPEKSIT MOBIILI_TULOKSET = SUORAAN. osumaTn: osumatodennäköisyys. tauko: TAUKO-rivi radan 1 sarakkeeseen
// näin monennen ampujan jälkeen.
export function luoKisa({
  sheetId, salaisuus, radat = 2, ampujia = 24, kierroksia = 1, vapaat = [], ohjelmat = [], suoraan = true, osumaTn = 0.8,
  tauko = null, siemen = 1
}) {
  const rnd = satunnainen(siemen * 7919 + 13);
  const ampujat = Array.from({ length: ampujia }, (_, i) => ({
    nro: i + 1,
    nimi: vapaat.includes(i + 1) ? String(i + 1) : `${SUKUNIMET[i % SUKUNIMET.length]} ${ETUNIMET[(i * 5 + 3) % ETUNIMET.length]}`,
    sarja: i % 5 === 0 ? 'N' : 'Y'
  }));
  const ryhmaKoko = Math.ceil(ampujia / radat);
  const ryhmat = Array.from({ length: radat }, (_, g) => ampujat.slice(g * ryhmaKoko, (g + 1) * ryhmaKoko));
  // Sarakkeen c rivit kierroksittain: ryhmät c, c - 1, ... (radanJono olettaa saman kierron).
  const sarakkeet = Array.from({ length: radat }, () => []);
  const tulosSarakkeet = [];
  for (let k = 0; k < kierroksia; k++) {
    for (let c = 0; c < radat; c++) {
      const jono = [];
      for (let askel = 0; askel < radat; askel++) jono.push(...ryhmat[(c - askel + radat) % radat]);
      tulosSarakkeet.push({ sarake: k * radat + c + 1, jono });
      sarakkeet[c].push(...jono.map((a) => ({ a })));
      if (k < kierroksia - 1) sarakkeet[c].push({ vaihto: true });
    }
  }

  const otsikko = [];
  for (let c = 0; c < radat; c++) {
    otsikko[c * 3 + 2] = Array.from({ length: kierroksia }, (_, k) => `Rata ${k * radat + c + 1}`).join(' / ');
  }
  const rivit = [[], Array.from(otsikko, (v) => v ?? ''), []];
  const pituus = Math.max(...sarakkeet.map((x) => x.length));
  for (let i = 0; i < pituus; i++) {
    const rivi = [];
    sarakkeet.forEach((sarake) => {
      const x = sarake[i];
      if (x?.a) rivi.push(kello(9 * 60 + i * 4), String(x.a.nro), x.a.nimi);
      else if (x?.vaihto) rivi.push('', '', 'RATOJEN VAIHTO');
      else rivi.push('', '', '');
    });
    rivit.push(rivi);
    if (tauko === i + 1) rivit.push(['', '', 'TAUKO', ...Array((radat - 1) * 3).fill('')]);
  }
  const tuloksia = radat * kierroksia;

  const speksit = [['Selite', 'Avain', 'Arvo'], ['Kilpailutyyppi', 'KILPAILUTYYPPI', 'COMPAK'], ['Layoutit päivässä', 'LAYOUT/PÄIVÄ', String(tuloksia)]];
  for (let r = 1; r <= tuloksia; r++) {
    speksit.push([`Radan ${r} nimi`, `RATA${r}_NIMI`, `Rata ${r}`]);
    speksit.push([`Radan ${r} ohjelma`, `RATA${r}_OHJELMA`, ohjelmat[r - 1] || 'SSSD']);
  }
  speksit.push(['Mobiilitulokset', 'MOBIILI_TULOKSET', suoraan ? 'SUORAAN' : 'TOIMISTO']);
  speksit.push(['Toimintahäiriöt', 'TOIMINTAHAIRIOT', '1']);

  const tulosOtsikot = Array.from({ length: tuloksia }, (_, r) => r + 1);
  const paa = [['NRO', 'MAKSU', 'NIMI', 'SARJA', 'SEURA', 'TULOS', ...tulosOtsikot]];
  ampujat.forEach((a) => paa.push([a.nro, false, a.nimi, a.sarja, 'SimSA', { kaava: '=SUM(G:H)', arvo: 0 }, ...tulosOtsikot.map(() => '')]));

  // Totuus: jokaisen ampujan kiekot tulossarakkeittain (25 merkkiä X/O); vapaat paikat eivät ammu.
  const totuus = {};
  for (const { sarake, jono } of tulosSarakkeet) {
    totuus[sarake] = {};
    jono.filter((a) => !/^\d+$/.test(a.nimi)).forEach((a) => {
      totuus[sarake][a.nro] = Array.from({ length: 25 }, () => (rnd() < osumaTn ? 'X' : 'O')).join('');
    });
  }

  const voimassaAsti = Math.floor(Date.now() / 1000) + 3 * 24 * 3600;
  return {
    sheetId,
    radat: tuloksia,
    ampujat,
    totuus,
    koodi: (sarake) => luoAvain({ sheetId, sarake, voimassaAsti }, salaisuus),
    valilehdet: {
      KISANSPEKSIT: { rivit: speksit },
      'Aikataulu La': { rivit },
      'OSALLISTUJAT+TULOKSET': { rivit: paa }
    }
  };
}
