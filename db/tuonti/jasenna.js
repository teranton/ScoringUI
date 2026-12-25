// Vanhan kilpailutaulukon tilannekuva (db/tuonti/lue.js) → normalisoitu kilpailumalli, josta tuonti/lataa.js
// kirjoittaa tietokannan rivit. Puhdas funktio: ei Google- eikä tietokantakutsuja, joten testit ajavat sen
// keksityillä riveillä (db/tuonti/jasenna.test.js).
//
// Lähteet tärkeysjärjestyksessä:
// - Osallistujat ja asematulokset: päävälilehti (OSALLISTUJAT+TULOKSET, vanhoissa OMAS-taulukoissa OSALLISTUJAT),
//   josta otetaan numero, nimi, sarja, seura, ryhmä, asemat 1..N, Ratko1/Ratko2 ja tuomarikortti. Maksu-, ilmoittautumis-
//   ja satunnaislukusarakkeet jätetään pois. Jos päävälilehdellä ei ole tuloksia, käytetään tulosvälilehteä.
// - Vertailutulos: Tulokset Y (tai LOPPUTULOKSET / TULOKSET / Tulokset finaali), eli se, minkä ScoringUI näyttää.
//   tuonti/tarkista.js vertaa mallia siihen.
// - Asetukset, asemat ja layoutit: KISANSPEKSIT. Joukkueet: NEW_Joukkue. Finaali: FINAALI. Aikataulu: Aikataulu*-välilehdet
//   sellaisinaan (rivit), koska niiden muotoja on monta ja ScoringUI:n jäsentimet lukevat ne jo.
import { parseAsemaSpeksitRows, puraRatkoArvo, tunnistaPaivaSarakkeet } from '../../src/utils/henkiloTulokset.js';
import { avainOsumat } from '../../src/utils/kisaAsetukset.js';
import { parsiFinaalit } from '../../src/utils/finaali.js';
import { extractMaterialGuidesFromRows, extractSponsorLogosFromRows } from '../../src/utils/materials.js';
import { lueMobiiliKortit } from '../../src/utils/mobiiliKiekot.js';
import { rivitCsvksi, kanoninenValilehti, julkisetSarakkeet, onMobiiliValilehti } from '../../api/_lib/sheetsData.js';
import { parsiAikataulut } from './aikataulu.js';
import {
  siisti, kokonaisluku, etsiValilehti, etsiTulosOtsikko, sarake, asemaSarakkeet, normalisoiOtsikko, nimiAvain
} from './taulukko.js';

export const MALLIN_VERSIO = 1;

// KISANSPEKSIT-avaimet, jotka tuodaan (ScoringLibin SPEKSIT_OSIOT). Muut solut ovat ohjeita tai vanhoja apusoluja.
export const TUOTAVAT_ASETUKSET = [
  'KILPAILUNSTATUS', 'AIKATAULU_NAKYVYYS', 'LOGOT_NAKYVYYS',
  'KILPAILUTYYPPI', 'OSALLISTUJAT', 'LAYOUT/KISA', 'Asemien määrä', 'Päivätuloksia kpl',
  'ILMOITTAUTUMISTAPA', 'ILMOITTAUTUMINEN_PAATTYY', 'ILMOITTAUTUMISEN_SARJAT', 'ILMOITTAUTUMISEN_MAKSIMI',
  'ILMOITTAUTUMISEN_VARASIJAT', 'MAKSU_KISAPAIKALLA', 'OSALLISTUMISMAKSU',
  'ALOITUS_AIKA', 'AMPUJAN_AIKA', 'LAYOUT/PÄIVÄ', 'AIKATAULU_MALLI', 'AIKATAULURYHMAKOKO', 'AIKATAULU_RYHMAKOKO', 'ALKUPAIVA',
  'RYHMAVALI', 'ISTUNTOTAUKO', 'ALOITUSTAPA', 'RATOJA_RINNAKKAIN',
  'Ei tuomaroivat:', 'Bib tuomaroivat', 'Korostukset päällä', 'Syötössä korostukset', 'Isäntäseura', 'Järjestävät seurat:',
  'MOBIILI_TULOKSET', 'TOIMINTAHAIRIOT', 'POISTETUT_KIEKOT',
  'RATKO_PALKINTO_SIJA', 'OPEN_SARJA', 'HIGH_GUN', 'HIGH_GUN_POIS_SARJOISTA',
  'Vain päivätulokset'
];
const ASETUS_AVAIMET = new Map(TUOTAVAT_ASETUKSET.map((a) => [normalisoiOtsikko(a), a]));
const RATA_NIMI = /^RATA(\d)NIMI$/;
const RATA_OHJELMA = /^RATA(\d)OHJELMA$/;

export const LAJIT = ['COMPAK', 'SPORTING', 'FITASC', 'ESP'];

export function asetukset(speksiRivit) {
  const arvot = {};
  for (const [rivi, i] of avainOsumat(speksiRivit, (s) => {
    const n = normalisoiOtsikko(siisti(s));
    return ASETUS_AVAIMET.has(n) || RATA_NIMI.test(n) || RATA_OHJELMA.test(n);
  })) {
    // Avain taulukon omalla kirjoitusasulla (db/API.md: asetukset ovat KISANSPEKSIT-avaimet sellaisinaan).
    const avain = siisti(rivi[i]);
    const arvo = siisti(rivi[i + 1]);
    if (arvo && !(avain in arvot)) arvot[avain] = arvo;
  }
  return arvot;
}

// LOGO: / OHJE: -rivit ScoringUI:n omilla jäsentimillä (src/utils/materials.js), jotta tuodaan samat logot ja ohjeet,
// jotka sivu nyt näyttää. Logon kuvaosoite puretaan logoProxy-osoitteesta; logon linkki (toinen osoite) ei mahdu skeemaan.
function materiaalit(speksiRivit) {
  const ohjeet = extractMaterialGuidesFromRows(speksiRivit || []).map((o) => ({ tyyppi: 'OHJE', nimi: o.title, osoite: o.url }));
  const logot = extractSponsorLogosFromRows(speksiRivit || []).map((l) => ({
    tyyppi: 'LOGO',
    nimi: l.alt || 'Logo',
    osoite: decodeURIComponent(String(l.src).replace(/^\/api\/logoProxy\?url=/, '')),
    linkki: l.href || null
  }));
  return [...logot, ...ohjeet];
}

function layoutit(asetusArvot) {
  const tulos = [];
  for (const [avain, arvo] of Object.entries(asetusArvot)) {
    const nimi = normalisoiOtsikko(avain).match(RATA_NIMI);
    if (nimi) {
      const nro = Number(nimi[1]);
      const ohjelma = Object.entries(asetusArvot).find(([a]) => normalisoiOtsikko(a) === `RATA${nro}OHJELMA`)?.[1];
      tulos.push({ nro, nimi: arvo, ohjelma: ohjelma || null });
    }
  }
  return tulos.sort((a, b) => a.nro - b.nro);
}

// Laji: KISANSPEKSIT KILPAILUTYYPPI, rekisterin J-sarake, muuten nimestä. Palauttaa { laji, peruste }.
export function paatteleLaji({ asetusArvot = {}, rekisteri = {}, nimet = [] }) {
  const tyyppiAsetus = Object.entries(asetusArvot).find(([a]) => normalisoiOtsikko(a) === 'KILPAILUTYYPPI')?.[1];
  const suoraan = [tyyppiAsetus, rekisteri.laji].map((a) => siisti(a).toUpperCase()).find((a) => LAJIT.includes(a));
  if (suoraan) return { laji: suoraan, peruste: LAJIT.includes(siisti(tyyppiAsetus).toUpperCase()) ? 'KILPAILUTYYPPI' : 'rekisteri' };
  const teksti = nimet.map((n) => siisti(n).toLowerCase()).join(' ');
  if (/fitasc/.test(teksti)) return { laji: 'FITASC', peruste: 'nimi' };
  if (/\besp\b|english sporting/.test(teksti)) return { laji: 'ESP', peruste: 'nimi' };
  if (/compak|comppi|kompak/.test(teksti)) return { laji: 'COMPAK', peruste: 'nimi' };
  if (/sport/.test(teksti)) return { laji: 'SPORTING', peruste: 'nimi' };
  return { laji: null, peruste: null };
}

// Asemasolu: { osumat } tai { tila } (esim. DNF) tai null (tyhjä).
function asemaArvo(arvo) {
  const teksti = siisti(arvo);
  if (!teksti) return null;
  const luku = kokonaisluku(teksti);
  if (luku !== null) return { osumat: luku };
  return { tila: teksti.toUpperCase() };
}

function ratkoArvo(arvo) {
  const teksti = siisti(arvo);
  if (!teksti) return null;
  const purettu = puraRatkoArvo(teksti);
  return purettu.tyyppi === 'num' ? { osumat: purettu.piste } : { tila: teksti.toUpperCase() };
}

function onTotta(arvo) {
  return /^(true|tosi|x|1|kyllä|kylla|yes)$/i.test(siisti(arvo));
}

// Päävälilehden tai tulosvälilehden ampujarivit. lahde = välilehden nimi raporttia varten.
export function parsiAmpujat(rivit, { lahde = '' } = {}) {
  const otsikko = etsiTulosOtsikko(rivit);
  if (!otsikko) return { ampujat: [], asemia: 0, varoitukset: [`${lahde}: otsikkoriviä (NIMI ja 1) ei löytynyt`] };
  const { normalisoitu, otsikot } = otsikko;
  const asemat = asemaSarakkeet(otsikot, rivit.slice(otsikko.indeksi + 1));
  const viimeinenAsema = asemat.length ? asemat[asemat.length - 1].indeksi : -1;
  const ennenAsemia = (i) => i !== -1 && (asemat.length === 0 || i < asemat[0].indeksi);
  const asemienJalkeen = (i) => i !== -1 && i > viimeinenAsema;

  const s = {
    nro: sarake(normalisoitu, 'NRO', 'NUMERO', 'KILPAILUNUMERO'),
    nimi: sarake(normalisoitu, 'NIMI', 'NAME', 'AMPUJA', 'OSALLISTUJA'),
    sarja: sarake(normalisoitu, 'SARJA', 'CLASS', (o) => o.startsWith('SARJA')),
    seura: sarake(normalisoitu, 'SEURA', 'CLUB', (o) => o.startsWith('SEURA')),
    sija: sarake(normalisoitu, 'SIJA', 'SIJOITUS', 'RANK'),
    tuomari: sarake(normalisoitu, 'TUOMARIKORTTI', (o) => o.startsWith('TUOMARI')),
    ryhma: sarake(normalisoitu, 'RYHMA', 'SQUAD'),
    // Ilmoittautumisen tila (ScoringLibin Saapuminen: Ilmoittautunut, muuten MAKSU). Vain PERUTTU luetaan; maksutietoa ei.
    tila: sarake(normalisoitu, 'ILMOITTAUTUNUT', 'MAKSU')
  };
  // Compak AM 2025: SARJA-otsikko puuttuu, sarja on otsikottomassa sarakkeessa NIMI- ja SEURA-sarakkeiden välissä.
  if (s.sarja === -1 && s.nimi !== -1 && s.seura === s.nimi + 2 && normalisoitu[s.nimi + 1] === '') s.sarja = s.nimi + 1;
  // TULOS ennen asemia (päivätulosten kanssa) tai TULOS YHT. asemien jälkeen; kumpi tahansa käy vertailuun.
  const tulosSarakkeet = normalisoitu
    .map((o, i) => (/^(TULOS|TULOSYHT|YHT|YHTEENSA|TOTAL)$/.test(o) ? i : -1))
    .filter((i) => i !== -1);
  const tulosLoppu = tulosSarakkeet.find(asemienJalkeen) ?? -1;
  const tulosAlku = tulosSarakkeet.find(ennenAsemia) ?? -1;
  const ratkot = normalisoitu
    .map((o, i) => (/^RATKO\d?$/.test(o) && asemienJalkeen(i) ? i : -1))
    .filter((i) => i !== -1);
  const finaali = normalisoitu.findIndex((o, i) => o === 'FINAALI' && asemienJalkeen(i));
  const paivaSarakkeet = tunnistaPaivaSarakkeet(normalisoitu).filter(({ indeksi }) => ennenAsemia(indeksi));

  const ampujat = [];
  const varoitukset = [];
  for (let r = otsikko.indeksi + 1; r < rivit.length; r++) {
    const rivi = rivit[r] || [];
    const raakaNimi = String(rivi[s.nimi] ?? '');
    const nimi = siisti(raakaNimi);
    // Vapaa paikka: nimi on pelkkä paikan numero (Distributor.js). Tyhjä nimi: rivi ei ole ampuja (keskiarvorivi tms.).
    if (!nimi || /^\d+$/.test(nimi)) continue;
    const tulokset = {};
    for (const { nro, indeksi } of asemat) {
      const arvo = asemaArvo(rivi[indeksi]);
      if (arvo) tulokset[nro] = arvo;
    }
    const ampuja = {
      rivi: r + 1,
      numero: s.nro !== -1 ? kokonaisluku(rivi[s.nro]) : null,
      nimi,
      sarja: s.sarja !== -1 ? siisti(rivi[s.sarja]) : '',
      seura: s.seura !== -1 ? siisti(rivi[s.seura]) : '',
      tulokset,
      tulos: tulosLoppu !== -1 ? asemaArvo(rivi[tulosLoppu]) : (tulosAlku !== -1 ? asemaArvo(rivi[tulosAlku]) : null),
      ratko1: ratkot[0] !== undefined ? ratkoArvo(rivi[ratkot[0]]) : null,
      ratko2: ratkot[1] !== undefined ? ratkoArvo(rivi[ratkot[1]]) : null
    };
    if (s.sija !== -1) ampuja.sija = kokonaisluku(rivi[s.sija]);
    if (s.ryhma !== -1) {
      // "3", tai ASEMILTA-aikataulussa "Ryhmä 3 · asema 2": ryhmä on solun ensimmäinen kokonaisluku.
      const teksti = siisti(rivi[s.ryhma]);
      const ryhma = teksti.match(/\d+/);
      ampuja.ryhma = ryhma ? Number(ryhma[0]) : null;
      const asema = teksti.match(/asema\s*(\d+)/i);
      if (asema) ampuja.aloitusasema = Number(asema[1]);
    }
    if (s.tila !== -1 && /^PERUTTU$/i.test(siisti(rivi[s.tila]))) ampuja.peruttu = true;
    if (s.tuomari !== -1) ampuja.tuomarikortti = onTotta(rivi[s.tuomari]);
    if (raakaNimi.includes('\u200B')) ampuja.aloitustuomari = true;
    if (finaali !== -1) ampuja.finaali = asemaArvo(rivi[finaali]);
    if (paivaSarakkeet.length) {
      ampuja.paivat = {};
      for (const { indeksi, numero } of paivaSarakkeet) ampuja.paivat[numero] = kokonaisluku(rivi[indeksi]);
    }
    ampujat.push(ampuja);
  }
  return { ampujat, asemia: asemat.length, otsikkorivi: otsikko.indeksi + 1, varoitukset };
}

// Mobiilikirjauksen kiekot (MOBIILI Rata N / MOBIILI Layout N): [{ numero, asema, merkit: 'XXO-…' }].
// Luetaan samalla jäsentimellä kuin tulosten kiekkonäkymä. Compak-kortilla asema on tulossarake (rata).
export function parsiKiekot(valilehdet) {
  const csv = {};
  for (const [nimi, rivit] of Object.entries(valilehdet || {})) {
    const kanoninen = kanoninenValilehti(nimi);
    if (/^MOBIILI (Rata|Layout) \d+$/.test(kanoninen)) csv[kanoninen] = rivitCsvksi(rivit);
  }
  if (!Object.keys(csv).length) return [];
  const tulos = [];
  for (const kortti of lueMobiiliKortit(csv).values()) {
    if (!kortti) continue;
    for (const [asema, merkit] of Object.entries(kortti.asemat)) tulos.push({ numero: kortti.nro, asema: Number(asema), merkit });
  }
  return tulos.sort((a, b) => a.numero - b.numero || a.asema - b.asema);
}

// Sportti-ID:t Suomisport Importista nimen mukaan (sanajärjestys ohitetaan). Sama nimi kahdella eri ID:llä: ei kumpaakaan.
export function sporttiIdt(rivit) {
  const otsikko = (rivit?.[0] || []).map(normalisoiOtsikko);
  const iId = otsikko.indexOf('SPORTTIID');
  const iNimi = otsikko.indexOf('NIMI');
  const idt = new Map();
  if (iId === -1 || iNimi === -1) return idt;
  for (const r of rivit.slice(1)) {
    const id = siisti(r?.[iId]);
    const avain = nimiAvain(r?.[iNimi]);
    if (!id || !avain) continue;
    idt.set(avain, idt.has(avain) && idt.get(avain) !== id ? null : id);
  }
  return idt;
}

// Päivien rajat asemina: pienin k, jolla jokaisen ampujan asemien 1..k summa on hänen päivän 1 tuloksensa (ja niin
// edelleen). Palauttaa asemanumero → päivä tai null, jos päivätuloksia ei ole tai mikään jako ei täsmää kaikille.
export function paatteleAsemienPaivat(ampujat, asemia) {
  const mukana = ampujat.filter((a) => a.paivat && Object.values(a.paivat).some((x) => Number.isInteger(x) && x > 0));
  if (!mukana.length || !asemia) return null;
  const paivat = [...new Set(mukana.flatMap((a) => Object.keys(a.paivat).map(Number)))].sort((a, b) => a - b);
  const osumat = (a, nro) => a.tulokset[nro]?.osumat ?? 0;
  const paivaAsemalle = {};
  let alku = 1;
  for (const [j, paiva] of paivat.entries()) {
    const viimeinen = j === paivat.length - 1;
    let loppu = null;
    for (let k = viimeinen ? asemia : alku; k <= asemia; k++) {
      const sopii = mukana.every((a) => {
        let summa = 0;
        for (let n = alku; n <= k; n++) summa += osumat(a, n);
        return summa === (a.paivat[paiva] ?? 0);
      });
      if (sopii) { loppu = k; break; }
    }
    if (loppu === null) return null;
    for (let n = alku; n <= loppu; n++) paivaAsemalle[n] = paiva;
    alku = loppu + 1;
  }
  return paivaAsemalle;
}

// Tulosvälilehden sijakaava sijoista: vanha pohja (COUNTIFS) ei vertaa tyhjää ratkoa, nykyinen (RANK) pitää sitä nollana.
// Ratkaisee pari samassa tuloksessa (sarjan sisäisessä sijoituksessa samassa sarjassa), jossa toisella on ratko > 0 ja toisella tyhjä: jos tyhjä ei ole
// huonompi, kaava on COUNTIFS. Ilman tällaista paria sijat ovat samat kummallakin kaavalla (palautetaan null).
export function sijakaava(ampujat = []) {
  const sijoitetut = ampujat.filter((a) => Number.isInteger(a.sija) && Number.isInteger(a.tulos?.osumat));
  // Sarjan sisäinen sija (sija 1 useassa sarjassa): verrataan vain saman sarjan ampujia.
  const sarjoittain = new Set(sijoitetut.filter((a) => a.sija === 1).map((a) => a.sarja)).size > 1;
  for (const tyhja of sijoitetut.filter((a) => a.ratko1 == null)) {
    const ratkolla = sijoitetut.find((b) => b !== tyhja && (!sarjoittain || b.sarja === tyhja.sarja)
      && b.tulos.osumat === tyhja.tulos.osumat && (b.ratko1?.osumat ?? 0) > 0);
    if (ratkolla) return tyhja.sija <= ratkolla.sija ? 'COUNTIFS' : 'RANK';
  }
  return null;
}

// Mobiilikirjauksen välilehdet (MOBIILI Rata N / Layout N, MOBIILI_LAITTEET, MOBIILI_RYHMAT) kirjaus_valilehti-riveiksi
// vain julkisin sarakkein, eli juuri se, minkä ScoringUI näytti (Radat live, kiekot tuloksissa). Laitetunnukset ym. jäävät pois.
const MOBIILI_TUOTAVAT = /^mobiili (rata|layout) \d{1,3}$|^mobiili_(laitteet|ryhmat)$/i;
export function mobiiliValilehdet(valilehdet) {
  return Object.entries(valilehdet || {})
    .filter(([nimi, rivit]) => MOBIILI_TUOTAVAT.test(nimi.trim()) && onMobiiliValilehti(nimi) && rivit?.length)
    .map(([nimi, rivit]) => ({ nimi: kanoninenValilehti(nimi), rivit: julkisetSarakkeet(nimi, rivit) }))
    .sort((a, b) => a.nimi.localeCompare(b.nimi, 'fi', { numeric: true }));
}

const onTuloksia = (ampujat) => ampujat.some((a) => Object.keys(a.tulokset).length > 0 || (a.tulos?.osumat ?? 0) > 0);

// NEW_Joukkue: joukkueen rivi (SIJA + JOUKKUE) ja sen alla jäsenet (AMPUJA). Jäsenet tunnistetaan nimellä.
export function parsiJoukkueet(rivit) {
  const i = (rivit || []).findIndex((r) => (r || []).map(normalisoiOtsikko).some((o) => o === 'JOUKKUE' || o === 'TEAM'));
  if (i === -1) return [];
  const n = rivit[i].map(normalisoiOtsikko);
  const s = {
    sija: sarake(n, 'SIJA', 'RANK'),
    joukkue: sarake(n, 'JOUKKUE', 'TEAM'),
    nimi: sarake(n, 'AMPUJA', 'NIMI', 'SHOOTER'),
    sarja: sarake(n, 'SARJA', 'CLASS'),
    tulos: sarake(n, 'TULOSYHT', 'TULOS', (o) => o.startsWith('YHT'), (o) => o.startsWith('TOTAL'))
  };
  const joukkueet = [];
  for (const rivi of rivit.slice(i + 1)) {
    const joukkue = siisti(rivi?.[s.joukkue]);
    const jasen = s.nimi !== -1 ? siisti(rivi?.[s.nimi]) : '';
    if (joukkue) {
      joukkueet.push({
        nimi: joukkue,
        sarja: siisti(rivi[s.sarja]),
        sija: kokonaisluku(rivi[s.sija]),
        tulos: kokonaisluku(rivi[s.tulos]),
        jasenet: []
      });
    } else if (jasen && joukkueet.length) {
      joukkueet[joukkueet.length - 1].jasenet.push({ nimi: jasen, tulos: kokonaisluku(rivi[s.tulos]) });
    }
  }
  return joukkueet;
}

const PAAVALILEHDET = [/^osallistujat\s*\+\s*tulokset$/i, /^osallistujat$/i];
const TULOSVALILEHDET = [/^tulokset y$/i, /^lopputulokset$/i, /^tulokset$/i, /^tulokset y\s*\(open\)$/i, /^tulokset_y\s*\(open\)$/i];
const AIKATAULU = /^aikataulu( (la|su|sa))?$/i;

// Tilannekuva → malli. kuva = { versio, haettu, rekisteri, taulukko: { nimi }, valilehdet: { nimi: rivit } }.
export function jasennaKilpailu(kuva) {
  const varoitukset = [];
  const v = kuva.valilehdet || {};
  const rekisteri = kuva.rekisteri || {};
  const speksit = etsiValilehti(v, 'KISANSPEKSIT');
  const speksiRivit = speksit?.rivit || [];
  const asetusArvot = asetukset(speksiRivit);
  const { asemaMaksimit, asemaToiseksiParasKaytossa } = parseAsemaSpeksitRows(speksiRivit);

  let viite = null;
  for (const malli of TULOSVALILEHDET) {
    const t = etsiValilehti(v, malli);
    if (!t) continue;
    const jasennetty = parsiAmpujat(t.rivit, { lahde: t.nimi });
    if (onTuloksia(jasennetty.ampujat)) { viite = { ...jasennetty, nimi: t.nimi }; break; }
  }
  if (!viite) varoitukset.push('Tulosvälilehteä (Tulokset Y, LOPPUTULOKSET, TULOKSET) ei löytynyt tai siinä ei ole tuloksia');

  // Päävälilehti: tuloksellisista ehdokkaista se, jonka nimistä useimmat ovat tulosvälilehdellä; tasan ensimmäinen.
  // OMAS 2025: OSALLISTUJAT+TULOKSET on tyhjä tai jäänyt edellisen kisan kopioksi, oikeat tiedot ovat OSALLISTUJAT-välilehdellä.
  const viiteNimet = new Set((viite?.ampujat || []).map((a) => nimiAvain(a.nimi)));
  const paaEhdokkaat = PAAVALILEHDET.map((p) => etsiValilehti(v, p)).filter(Boolean);
  let paa = null;
  let paaOsuvat = -1;
  for (const ehdokas of paaEhdokkaat) {
    const jasennetty = parsiAmpujat(ehdokas.rivit, { lahde: ehdokas.nimi });
    if (onTuloksia(jasennetty.ampujat)) {
      const osuvat = jasennetty.ampujat.filter((a) => viiteNimet.has(nimiAvain(a.nimi))).length;
      if (!paa || !onTuloksia(paa.ampujat) || osuvat > paaOsuvat) {
        if (paa && onTuloksia(paa.ampujat)) {
          varoitukset.push(`Välilehden ${paa.nimi} nimet eivät vastaa tulosvälilehteä: päävälilehdeksi valittiin ${ehdokas.nimi}`);
        }
        paa = { ...jasennetty, nimi: ehdokas.nimi };
        paaOsuvat = osuvat;
      }
    } else if (!paa && jasennetty.ampujat.length) {
      paa = { ...jasennetty, nimi: ehdokas.nimi };
    }
  }

  let osallistujaLahde = paa;
  if (!paa || !onTuloksia(paa.ampujat)) {
    if (viite) {
      varoitukset.push(`Päävälilehdellä ei ole tuloksia: osallistujat ja tulokset otetaan välilehdeltä ${viite.nimi}`);
      osallistujaLahde = viite;
    } else {
      varoitukset.push('Päävälilehdellä ei ole tuloksia');
    }
  }
  if (osallistujaLahde) varoitukset.push(...osallistujaLahde.varoitukset);

  // Asemat: tulossarakkeiden määrä, maksimit KISANSPEKSIT-taulukosta (ilman taulukkoa maksimi jää tyhjäksi).
  const asemia = osallistujaLahde?.asemia || 0;
  const asemienPaivat = paatteleAsemienPaivat(osallistujaLahde?.ampujat || [], asemia);
  if (osallistujaLahde?.ampujat.some((a) => a.paivat) && !asemienPaivat) {
    varoitukset.push('Päivätulokset eivät jakaudu asemiin samalla tavalla kaikilla ampujilla: asemat merkitään päivälle 1');
  }
  const asemat = Array.from({ length: asemia }, (_, i) => ({
    nro: i + 1,
    maks: asemaMaksimit[String(i + 1)] ?? null,
    toiseksiParas: Boolean(asemaToiseksiParasKaytossa[String(i + 1)]),
    paiva: asemienPaivat?.[i + 1] ?? 1
  }));

  const laji = paatteleLaji({ asetusArvot, rekisteri, nimet: [rekisteri.nimi, kuva.taulukko?.nimi] });
  if (!laji.laji) varoitukset.push('Lajia ei voitu päätellä (KILPAILUTYYPPI, rekisterin J-sarake tai nimi)');

  const sportti = sporttiIdt(etsiValilehti(v, 'Suomisport Import')?.rivit);
  const joukkueTab = etsiValilehti(v, 'NEW_Joukkue');
  const finaaliTab = etsiValilehti(v, 'FINAALI');
  const aikataulut = Object.keys(v).filter((n) => AIKATAULU.test(n.trim())).map((n) => ({ nimi: n.trim(), rivit: v[n] }));
  const aikataulu = parsiAikataulut(aikataulut, {
    alku: rekisteri.alku || null, loppu: rekisteri.loppu || null, layoutit: layoutit(asetusArvot),
    layoutejaPaivassa: asetusArvot['LAYOUT/PÄIVÄ'] ?? null
  });
  varoitukset.push(...aikataulu.huomiot);

  // Sama nimi kahdesti päävälilehdellä: tulos ei ole yksiselitteinen nimen perusteella (vertailu, joukkueet).
  // Raportissa vain rivinumerot (ei nimiä).
  const nimet = new Map();
  for (const a of osallistujaLahde?.ampujat || []) {
    const avain = nimiAvain(a.nimi);
    nimet.set(avain, [...(nimet.get(avain) || []), a.rivi]);
  }
  for (const rivit of nimet.values()) if (rivit.length > 1) varoitukset.push(`Sama nimi riveillä ${rivit.join(', ')}`);

  return {
    versio: MALLIN_VERSIO,
    lahde: {
      sheetId: rekisteri.sheetId || kuva.sheetId || null,
      taulukonNimi: kuva.taulukko?.nimi || null,
      haettu: kuva.haettu || null,
      paavalilehti: osallistujaLahde?.nimi || null,
      tulosvalilehti: viite?.nimi || null
    },
    kilpailu: {
      rekisteriId: rekisteri.id || null,
      nimi: rekisteri.nimi || kuva.taulukko?.nimi || '',
      laji: laji.laji,
      lajiPeruste: laji.peruste,
      alku: rekisteri.alku || null,
      loppu: rekisteri.loppu || rekisteri.alku || null,
      piilotettu: Boolean(rekisteri.piilotettu),
      joukkuekisa: Boolean(rekisteri.joukkuekisa),
      tyyppi: rekisteri.tyyppi || null,
      paikka: rekisteri.paikka || null,
      asetukset: { ...asetusArvot, ...(sijakaava(viite?.ampujat) === 'COUNTIFS' ? { SIJAKAAVA: 'COUNTIFS' } : {}) }
    },
    layoutit: layoutit(asetusArvot),
    asemat,
    osallistujat: (osallistujaLahde?.ampujat || []).map((a) => {
      const kopio = { ...a };
      delete kopio.sija;
      const sporttiId = sportti.get(nimiAvain(a.nimi));
      if (sporttiId) kopio.sporttiId = sporttiId;
      return kopio;
    }),
    joukkueet: joukkueTab ? parsiJoukkueet(joukkueTab.rivit) : [],
    finaali: finaaliTab ? parsiFinaalit(finaaliTab.rivit) : null,
    aikataulut,
    aikataulu: aikataulu.rivit,
    kiekot: parsiKiekot(v),
    mobiili: mobiiliValilehdet(v),
    materiaalit: materiaalit(speksiRivit),
    viite: viite ? viite.ampujat.map(({ rivi, sija, nimi, sarja, seura, tulos, tulokset, ratko1, ratko2 }) => ({
      rivi, sija: sija ?? null, nimi, sarja, seura, tulos, tulokset, ratko1, ratko2
    })) : [],
    varoitukset
  };
}
