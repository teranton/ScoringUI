// Tulosten laskenta tietokannan datasta. Toistaa master-pohjan kaavat (Tulokset Y, Tulokset Sarjoittain,
// NEW_Joukkue), jotta tietokannasta lasketut tulokset ovat samat kuin taulukoissa:
//
// Henkilöt (Tulokset Y):
// - TULOS = kaikkien tulossarakkeiden summa; päivätulokset = sarakkeet, joiden layoutin päivä on 1 / 2.
// - Sija = 1 + parempien määrä, kun verrataan TULOS, sitten Ratko1, sitten Ratko2 (pohjan RANK(TULOS + Ratko1/1000 +
//   Ratko2/10⁶), tyhjä ratko = 0). Asetuksella SIJAKAAVA = COUNTIFS vanhan pohjan kaava: tyhjää ratkoa ei verrata.
//   Countback ei vaikuta sijaan: tasan olevat jakavat sijan.
// - Järjestys: TULOS, Ratko1, Ratko2 laskevasti, sitten viimeiset 7 tulossaraketta lopusta alkaen (countback),
//   sitten ampujanumero nousevasti. Pohjan SORT-kaava lajittelee sarakkeet p+7, p+8, p+9, p+6 … p, missä
//   p = tulossarakkeiden määrä, eli juuri nämä.
// - Mukana vain rivit, joiden nimi ei ole pelkkä numero (vapaa paikka); peruttuja ei näytetä.
// - Sarjasija lasketaan samalla kaavalla sarjan sisällä (Tulokset Sarjoittain).
//
// Joukkueet (NEW_Joukkue):
// - Joukkueen sarakesumma = jäsenten tulosten summa sarakkeittain; tulos = jäsenten TULOS-summa.
// - Järjestys: sarja nousevasti, tulos laskevasti, sarakesummat viimeisestä ensimmäiseen (countback),
//   sitten joukkueiden alkuperäinen järjestys. Sija on juokseva numero sarjan sisällä (tasatulos ei jaa sijaa,
//   koska countback ratkaisee). Jäsenet järjestetään oman tuloksensa mukaan laskevasti.
//
// Tasoitus (asetus TASOITUKSET, ./tasoitus.js; taulukoissa ei vielä ole): sarjan tasoitus lisätään jokaiseen layoutiin,
// jolla ampujalla on tulos, enintään layoutin maksimiin. Kaikki yllä (TULOS, päivät, sijat, countback, joukkueet)
// käyttää tasoitettuja arvoja; rivin osumat = tulos ilman tasoitusta, tasoitus = lisätyt osumat.

import { TASOITUS_AVAIN, lisaaTasoitus, parsiTasoitukset, tasoitusSarjalle } from './tasoitus.js';

const COUNTBACK_SARAKKEITA = 7;

const luku = (arvo) => {
  if (arvo === null || arvo === undefined || arvo === '') return null;
  const n = Number(arvo);
  return Number.isFinite(n) ? n : null;
};
const nolla = (arvo) => luku(arvo) ?? 0;

// Vapaa paikka: nimi on pelkkä numero (arvonnan tapa merkitä tyhjä paikka) tai tyhjä.
export function onVapaaPaikka(nimi) {
  const teksti = String(nimi ?? '').trim();
  return teksti === '' || /^\d+$/.test(teksti);
}

function sarakeNumerot(asemat) {
  return [...new Set((asemat || []).map((a) => Number(a.nro)).filter((n) => Number.isInteger(n) && n > 0))]
    .sort((a, b) => a - b);
}

function paivaSarakkeittain(asemat, layoutit) {
  const layoutinPaiva = new Map((layoutit || []).map((l) => [Number(l.nro), Number(l.paiva) || 1]));
  const paiva = new Map();
  for (const a of asemat || []) {
    // Aseman oma päivä ensin (vanhat Sporting/ESP-taulukot), sitten layoutin päivä, muuten 1.
    const p = Number(a.paiva) || (a.layout_nro != null && layoutinPaiva.has(Number(a.layout_nro))
      ? layoutinPaiva.get(Number(a.layout_nro))
      : 1);
    paiva.set(Number(a.nro), p);
  }
  return paiva;
}

// Tasoituksen layoutit: sarakkeiden indeksit layouteittain ja sarakkeiden maksimit (null = ei tiedossa).
// Asema ilman layoutia on oma layoutinsa vain, kun kisassa ei ole enempää asemia kuin layouteja (Compak, FITASC:
// sarake = layout); muuten (vanha Sporting/ESP ilman layout_nro:a) layout ei ole tiedossa eikä sarake saa tasoitusta.
function layoutRyhmat(sarakkeet, asemat, layoutit) {
  const asemaNrolla = new Map((asemat || []).map((a) => [Number(a.nro), a]));
  const sarakeLayoutina = sarakkeet.length <= Math.max(1, (layoutit || []).length);
  const ryhmat = new Map();
  sarakkeet.forEach((nro, i) => {
    const layout = asemaNrolla.get(nro)?.layout_nro;
    const tiedossa = layout !== null && layout !== undefined && layout !== '';
    if (!tiedossa && !sarakeLayoutina) return;
    const avain = tiedossa ? `l${Number(layout)}` : `a${nro}`;
    if (!ryhmat.has(avain)) ryhmat.set(avain, []);
    ryhmat.get(avain).push(i);
  });
  const maksimit = sarakkeet.map((nro) => luku(asemaNrolla.get(nro)?.maks));
  return { ryhmat: [...ryhmat.values()], maksimit };
}

// Sija COUNTIFS-tapaan: 1 + niiden määrä, jotka ovat parempia tuloksessa, tai samassa tuloksessa parempia
// ratkossa 1, tai samoissa paremmat ratkossa 2.
function laskeSijat(rivit, kentta, ryhmittely = () => '', countifs = false) {
  // Nykyinen pohja (RANK): tyhjä ratko = 0. Vanha pohja (COUNTIFS): tyhjää ratkoa ei verrata lainkaan, koska
  // COUNTIFS(ratko; ">"&"") ei laske mitään; tyhjä ratko jakaa sijan tuloksen mukaan.
  const ratkoParempi = (m, r) => (countifs ? r !== null && (m ?? -Infinity) > r : (m ?? 0) > (r ?? 0));
  const ratkoSama = (m, r) => (countifs ? m === r : (m ?? 0) === (r ?? 0));
  // Ryhmittäin tuloksen mukaan laskevasti: parempi tulos = kaikki aiemmat eri tuloksen rivit. Vain saman tuloksen
  // rivit verrataan keskenään ratkoilla (ennen jokainen rivi verrattiin kaikkiin, n² vertailua).
  const ryhmat = new Map();
  for (const r of rivit) {
    const ryhma = ryhmittely(r);
    if (!ryhmat.has(ryhma)) ryhmat.set(ryhma, []);
    ryhmat.get(ryhma).push(r);
  }
  for (const ryhma of ryhmat.values()) {
    ryhma.sort((a, b) => b.tulos - a.tulos);
    for (let alku = 0; alku < ryhma.length;) {
      let loppu = alku + 1;
      while (loppu < ryhma.length && ryhma[loppu].tulos === ryhma[alku].tulos) loppu++;
      for (let i = alku; i < loppu; i++) {
        const r = ryhma[i];
        let parempia = alku;
        for (let j = alku; j < loppu; j++) {
          const m = ryhma[j];
          if (m === r) continue;
          if (ratkoParempi(m.ratko1Arvo, r.ratko1Arvo)
            || (ratkoSama(m.ratko1Arvo, r.ratko1Arvo) && ratkoParempi(m.ratko2Arvo, r.ratko2Arvo))) parempia += 1;
        }
        r[kentta] = parempia + 1;
      }
      alku = loppu;
    }
  }
}

function vertaaLaskevasti(a, b) {
  return (b ?? 0) - (a ?? 0);
}

// data: { asemat:[{nro, layout_nro, paiva}], layoutit:[{nro, paiva}], osallistujat:[{id, numero, nimi, sarja, seura,
//   tila, tulostila, ratko1, ratko2, tulokset: {<asema_nro>: osumat}}], joukkueet:[{id, nimi, sarja, jarjestys,
//   jasenet:[osallistuja_id, …]}] }
export function laskeTulokset(data) {
  const sarakkeet = sarakeNumerot(data?.asemat);
  const paivat = paivaSarakkeittain(data?.asemat, data?.layoutit);
  const countback = sarakkeet.slice(-COUNTBACK_SARAKKEITA).reverse();
  const tasoitukset = parsiTasoitukset(data?.kilpailu?.asetukset?.[TASOITUS_AVAIN]);
  const { ryhmat, maksimit } = layoutRyhmat(sarakkeet, data?.asemat, data?.layoutit);

  const kaikki = (data?.osallistujat || []).map((o) => {
    const tulokset = o.tulokset || {};
    const osumat = sarakkeet.map((nro) => luku(tulokset[nro]));
    const tasoitusLayoutille = tasoitusSarjalle(tasoitukset, o.sarja);
    const { arvot: asemat, lisa } = lisaaTasoitus(osumat, ryhmat, maksimit, tasoitusLayoutille);
    const paivaSummat = {};
    sarakkeet.forEach((nro, i) => {
      const p = paivat.get(nro) || 1;
      paivaSummat[p] = (paivaSummat[p] || 0) + (asemat[i] ?? 0);
    });
    return {
      osallistuja: o,
      id: o.id,
      numero: luku(o.numero),
      nimi: String(o.nimi ?? '').trim(),
      sarja: String(o.sarja ?? '').trim(),
      seura: String(o.seura ?? '').trim(),
      tulostila: o.tulostila ? String(o.tulostila).trim() : '',
      asemat,
      osumat: osumat.reduce((s, v) => s + (v ?? 0), 0),
      tasoitus: lisa,
      tasoitusLayoutille,
      tulos: asemat.reduce((s, v) => s + (v ?? 0), 0),
      paivat: paivaSummat,
      ratko1: nolla(o.ratko1),
      ratko2: nolla(o.ratko2),
      ratko1Arvo: luku(o.ratko1),
      ratko2Arvo: luku(o.ratko2)
    };
  });

  const henkilot = kaikki.filter((r) => !onVapaaPaikka(r.nimi) && r.osallistuja.tila !== 'PERUTTU');
  // Kilpailun asetus SIJAKAAVA = COUNTIFS: vanhan pohjan sijakaava (tuonti päättelee sen taulukon sijoista).
  const countifs = String(data?.kilpailu?.asetukset?.SIJAKAAVA ?? '').trim().toUpperCase() === 'COUNTIFS';
  laskeSijat(henkilot, 'sija', () => '', countifs);
  laskeSijat(henkilot, 'sarjaSija', (r) => r.sarja, countifs);

  // Countback-sarakkeiden indeksit kerran (ei indexOf jokaisessa vertailussa).
  const countbackIndeksit = countback.map((nro) => sarakkeet.indexOf(nro));
  const vertaaCountback = (a, b) => {
    for (const i of countbackIndeksit) {
      const ero = vertaaLaskevasti(a.asemat[i] ?? 0, b.asemat[i] ?? 0);
      if (ero) return ero;
    }
    return 0;
  };
  const vertaaHenkilot = (a, b) => vertaaLaskevasti(a.tulos, b.tulos)
    || vertaaLaskevasti(a.ratko1, b.ratko1)
    || vertaaLaskevasti(a.ratko2, b.ratko2)
    || vertaaCountback(a, b)
    || (a.numero ?? Infinity) - (b.numero ?? Infinity);
  henkilot.sort(vertaaHenkilot);

  const sarjoittain = [...henkilot].sort((a, b) => a.sarja.localeCompare(b.sarja, 'fi') || vertaaHenkilot(a, b));

  const henkiloIdlla = new Map(kaikki.map((r) => [r.id, r]));
  const joukkueet = (data?.joukkueet || []).map((j, i) => {
    const jasenet = (j.jasenet || []).map((id) => henkiloIdlla.get(id)).filter(Boolean);
    const summat = sarakkeet.map((_, k) => jasenet.reduce((s, r) => s + (r.asemat[k] ?? 0), 0));
    return {
      joukkue: j,
      id: j.id,
      nimi: String(j.nimi ?? '').trim(),
      sarja: String(j.sarja ?? '').trim(),
      jarjestys: luku(j.jarjestys) ?? i,
      asemat: summat,
      tulos: jasenet.reduce((s, r) => s + r.tulos, 0),
      jasenet: [...jasenet].sort((a, b) => vertaaLaskevasti(a.tulos, b.tulos))
    };
  }).filter((j) => j.nimi);

  const vertaaSarakesummat = (a, b) => {
    for (let k = a.asemat.length - 1; k >= 0; k--) {
      const ero = vertaaLaskevasti(a.asemat[k], b.asemat[k]);
      if (ero) return ero;
    }
    return 0;
  };
  joukkueet.sort((a, b) => a.sarja.localeCompare(b.sarja, 'fi')
    || vertaaLaskevasti(a.tulos, b.tulos)
    || vertaaSarakesummat(a, b)
    || a.jarjestys - b.jarjestys);
  const juoksevat = new Map();
  for (const j of joukkueet) {
    const n = (juoksevat.get(j.sarja) || 0) + 1;
    juoksevat.set(j.sarja, n);
    j.sija = n;
  }

  return { sarakkeet, henkilot, sarjoittain, joukkueet, tasoitukset: tasoitukset.size > 0 };
}
