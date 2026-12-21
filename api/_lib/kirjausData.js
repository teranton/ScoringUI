// Mobiilikirjauksen puhtaat apufunktiot: radan ampujajono aikataulusta ja korttirivit MOBIILI-välilehdillä.
// Ei Google-kutsuja, joten kaikki on testattu (kirjausData.test.js).
// Aikataulun jäsennys ja KISANSPEKSIT-arvot ovat src/utils/radanJono.js:ssä, koska julkinen ratanäkymä käyttää samoja.
export { MAKS_NRO, jasennaRataruudukko, lisaaMyohaiset, puhdasTeksti, radanJono, speksiArvo, tarkistaLinja } from '../../src/utils/radanJono.js';
import { MAKS_NRO, puhdasTeksti } from '../../src/utils/radanJono.js';
import { normalisoi, onkoTapahtumat } from '../../src/kirjaus/tapahtumat.js';
import { lueLaitteenPoistetut } from '../../src/kirjaus/poistetut.js';
import { speksiArvo as speksinArvo } from '../../src/utils/radanJono.js';
import { onRatkoSarake, ratkoLinja, ratkoValilehti } from '../../src/utils/ratkoJono.js';

// Kilpailutoimiston nollaus (ScoringLibin 📱 Mobiilikirjaus › Tyhjennä mobiilikirjauksen tiedot): KISANSPEKSIT
// MOBIILI_NOLLATTU on nollauksen aika tekstinä. Laite, joka ei ole nähnyt viimeisintä nollausta, ei saa tallentaa
// (sen vanhat testikortit palaisivat), vaan poistaa paikalliset tietonsa ja avaa radan uudelleen (src/kirjaus/nollaus.js).
export const NOLLAUS_AVAIN = 'MOBIILI_NOLLATTU';
export const kirjauksenNollaus = (speksit) => puhdasTeksti(speksinArvo(speksit || [], NOLLAUS_AVAIN), 40);
export const laitteenNollaus = (runko) => (typeof runko?.nollaus === 'string' ? runko.nollaus.trim().slice(0, 40) : '');
// Tallennus torjutaan, jos taulukko on nollattu eikä laite ole nähnyt samaa nollausta. null = saa tallentaa.
export function nollauksenEste(speksit, nollaus) {
  const nollattu = kirjauksenNollaus(speksit);
  if (!nollattu || nollattu === nollaus) return null;
  return { status: 409, body: { error: 'Kirjaus on nollattu kilpailutoimistossa: laitteen aiemmat tiedot poistetaan.', nollattu } };
}

export const KOHTEITA = 25;
export const AIKATAULU_VALILEHDET = ['Aikataulu', 'Aikataulu La', 'Aikataulu Su'];
export const LOKI_VALILEHTI = 'MOBIILI_LOKI';
// Ratkolinja (src/utils/ratkoJono.js) on rata numerolla 50 + linja, ja sen kortit ovat MOBIILI Ratko N -välilehdellä.
export const mobiiliValilehti = (sarake) => (onRatkoSarake(sarake) ? ratkoValilehti(ratkoLinja(sarake)) : `MOBIILI Rata ${sarake}`);
// Rivi = ampujan numero + 1 (rivi 1 on otsikko), joten jokaisella kortilla on kiinteä osoite (MAKS_NRO: radanJono.js).
export const META_SARAKKEITA = 6;

// Kiekkojen jälkeen TAPAHTUMAT (toimintahäiriöt ja varoitukset: src/kirjaus/tapahtumat.js). Ne eivät muuta tulosta:
// TULOS on osumat (nollaksi merkitty kiekko on O).
export const TAPAHTUMA_SARAKE = META_SARAKKEITA + KOHTEITA;
export const KORTTI_OTSIKKO = ['NRO', 'NIMI', 'TULOS', 'PÄIVITETTY', 'LAITE', 'VERSIO',
  ...Array.from({ length: KOHTEITA }, (_, i) => String(i + 1)), 'TAPAHTUMAT'];
// HUOM: tyhjä tavalliselle tallennukselle; haltijan vaihdot ja korvatun laitteen hylätyt kortit (ristiriidat).
export const LOKI_OTSIKKO = ['AIKA', 'RATA', 'NRO', 'LAITE', 'VERSIO', 'ENNEN', 'JÄLKEEN', 'HUOM'];

// Kiekkosarakkeiden leveys pikseleinä: X/O ja otsikko "25" tai "6/10" mahtuvat, joten kortti näkyy taulukossa
// kerralla (oletus 100 px). Kiekkosarake tunnistetaan otsikosta: Compakin "1".."25", ryhmäkortin "<asema>/<kiekko>".
export const KIEKKO_LEVEYS = 30;
const KIEKKO_OTSIKKO = /^\d+(\/\d+)?$/;

// updateDimensionProperties-pyynnöt, jotka kaventavat välilehden kiekkosarakkeet (yksi per yhtenäinen sarakejakso).
export function kiekkoSarakkeidenLeveys(sheetId, otsikko) {
  const pyynnot = [];
  let alku = -1;
  otsikko.forEach((o, i) => {
    const kiekko = KIEKKO_OTSIKKO.test(String(o));
    if (kiekko && alku < 0) alku = i;
    const loppu = kiekko && (i === otsikko.length - 1 || !KIEKKO_OTSIKKO.test(String(otsikko[i + 1])));
    if (loppu) {
      pyynnot.push({ updateDimensionProperties: {
        range: { sheetId, dimension: 'COLUMNS', startIndex: alku, endIndex: i + 1 },
        properties: { pixelSize: KIEKKO_LEVEYS }, fields: 'pixelSize'
      } });
      alku = -1;
    }
  });
  return pyynnot;
}

// Merkit: X osuma, O ohi, - ampumatta. Aina KOHTEITA merkkiä.
const MERKIT = new RegExp(`^[XO-]{${KOHTEITA}}$`);
export const onkoMerkit = (merkit) => typeof merkit === 'string' && MERKIT.test(merkit);
export const tyhjatMerkit = () => '-'.repeat(KOHTEITA);
export const laskeTulos = (merkit) => [...merkit].filter((m) => m === 'X').length;

// Sarakkeen kirjain (0 = A).
export function sarakeKirjain(indeksi) {
  let n = indeksi + 1;
  let s = '';
  while (n > 0) {
    const j = (n - 1) % 26;
    s = String.fromCharCode(65 + j) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
export const VIIMEINEN_SARAKE = sarakeKirjain(KORTTI_OTSIKKO.length - 1);

// Sheets API:n solu: luku numerona, tyhjä tyhjentää solun, muu tekstinä (ei kaavoja).
export function solu(arvo) {
  if (typeof arvo === 'number' && Number.isFinite(arvo)) return { userEnteredValue: { numberValue: arvo } };
  if (arvo === '' || arvo === null || arvo === undefined) return {};
  return { userEnteredValue: { stringValue: String(arvo) } };
}

// Täydentää kortin toisen laitteen merkinnöillä: perus-kortin ampumattomat (-) kohteet saavat lisän merkin.
// Molemmissa merkityt kohteet pysyvät perus-kortin mukaisina; eri: montako niistä poikkeaa.
// Palauttaa { merkit, taytetty, eri }.
export function taydenna(perus, lisa) {
  let taytetty = 0;
  let eri = 0;
  const merkit = [...perus].map((m, i) => {
    const l = lisa[i];
    if (m === '-' && l !== '-') {
      taytetty++;
      return l;
    }
    if (m !== '-' && l !== '-' && m !== l) eri++;
    return m;
  }).join('');
  return { merkit, taytetty, eri };
}

export function aikaleima(ms = Date.now()) {
  return new Date(ms).toLocaleString('fi-FI', { timeZone: 'Europe/Helsinki' });
}

export function korttiRivi({ nro, nimi, merkit, versio, laite, aika, tapahtumat }) {
  return [nro, nimi || '', laskeTulos(merkit), aika, laite, versio,
    ...[...merkit].map((m) => (m === '-' ? '' : m)), tapahtumat || ''];
}

// MOBIILI-välilehden rivi → { nro, merkit, versio, laite, aika, tapahtumat } tai null (tyhjä rivi). Rivi ennen
// TAPAHTUMAT-saraketta luetaan ilman tapahtumia.
export function lueKorttiRivi(rivi) {
  if (!Array.isArray(rivi)) return null;
  const nro = Number.parseInt(rivi[0], 10);
  if (!Number.isInteger(nro)) return null;
  const merkit = Array.from({ length: KOHTEITA }, (_, i) => {
    const m = String(rivi[META_SARAKKEITA + i] ?? '').trim().toUpperCase();
    return m === 'X' || m === 'O' ? m : '-';
  }).join('');
  const versio = Number(rivi[5]);
  return {
    nro, merkit, versio: Number.isFinite(versio) ? versio : 0, laite: String(rivi[4] ?? ''), aika: String(rivi[3] ?? ''),
    tapahtumat: normalisoi(String(rivi[TAPAHTUMA_SARAKE] ?? ''))
  };
}

// Tarkistaa tallennuspyynnön rungon. Palauttaa { laite, haltija, kortit, linja } tai { virhe }.
// Korttilista saa olla tyhjä: pelkkä linjan tila (tarkistetaan api/_lib/kirjausHaltija.js:ssä) tai haltijan tarkistus
// (ei kirjoiteta; vastaus kertoo, onko laite yhä haltija, ja palauttaa korvattujen laitteiden täydennykset).
export const MAKS_KORTTEJA = 30;
const MAKS_NIMI = 80;
export const onLaitetunnus = (laite) => typeof laite === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(laite);

export function tarkistaTallennus(runko) {
  const laite = typeof runko?.laite === 'string' ? runko.laite : '';
  if (!onLaitetunnus(laite)) return { virhe: 'Laitteen tunnus puuttuu' };
  const haltija = typeof runko?.haltija === 'string' ? runko.haltija.slice(0, 200) : '';
  const kortit = runko?.kortit ?? [];
  if (!Array.isArray(kortit)) return { virhe: 'Ei kortteja' };
  if (kortit.length > MAKS_KORTTEJA) return { virhe: `Enintään ${MAKS_KORTTEJA} korttia kerralla` };
  const nahty = new Set();
  for (const k of kortit) {
    if (!Number.isInteger(k?.nro) || k.nro < 1 || k.nro > MAKS_NRO) return { virhe: 'Virheellinen ampujan numero' };
    if (nahty.has(k.nro)) return { virhe: 'Sama ampuja kahdesti' };
    nahty.add(k.nro);
    if (!onkoMerkit(k.merkit)) return { virhe: 'Virheelliset merkinnät' };
    if (!Number.isSafeInteger(k.versio) || k.versio < 1) return { virhe: 'Virheellinen versio' };
    if (k.nimi !== undefined && typeof k.nimi !== 'string') return { virhe: 'Virheellinen nimi' };
    if (!onkoTapahtumat(k.tapahtumat, KOHTEITA)) return { virhe: 'Virheelliset tapahtumat' };
  }
  // Nimi on vain näyttöä varten (laite tuntee sen aikataulusta).
  const nimi = (n) => puhdasTeksti(n, MAKS_NIMI);
  return {
    laite,
    haltija,
    nollaus: laitteenNollaus(runko),
    kortit: kortit.map((k) => ({ nro: k.nro, nimi: nimi(k.nimi), merkit: k.merkit, versio: k.versio, 
      // Puuttuva kenttä (sovellus ennen tapahtumia) = taulukon tapahtumat ennallaan (api/kirjaus.js).
      tapahtumat: k.tapahtumat === undefined ? undefined : normalisoi(k.tapahtumat) })),
    linja: runko?.linja,
    // Laitteen soveltamat kaikilta poistetut kiekot (src/kirjaus/poistetut.js); vanha sovellus ei lähetä.
    poistetut: lueLaitteenPoistetut(runko?.poistetut, KOHTEITA)
  };
}
