// Tuodun kilpailun tarkistus: malli (db/tuonti/jasenna.js) vastaan taulukon oma tulosvälilehti (Tulokset Y), ja
// tietokannan tulokset vastaan malli (db/tuonti/lataa.js antaa ne samassa muodossa).
// Raportissa on vain rivinumerot ja lukuja, ei nimiä, koska se kirjoitetaan Actionin lokiin ja PR-kommenttiin.
import { nimiAvain } from './taulukko.js';
import { parsiAikataulut } from './aikataulu.js';
import { parseCsvRows } from '../../src/utils/csv.js';

const osumat = (arvo) => (arvo && Number.isInteger(arvo.osumat) ? arvo.osumat : null);

function asemaSumma(ampuja) {
  let summa = 0;
  let luettu = 0;
  for (const arvo of Object.values(ampuja.tulokset || {})) {
    if (Number.isInteger(arvo?.osumat)) { summa += arvo.osumat; luettu++; }
  }
  return luettu ? summa : null;
}

const onTulos = (a) => asemaSumma(a) !== null || (osumat(a.tulos) ?? 0) > 0;
const avain = (a) => `${nimiAvain(a.nimi)}|${String(a.sarja || '').trim().toLowerCase()}`;

// Tarkistaa mallin sisäisen eheyden ja vertaa sitä vertailutulokseen. Palauttaa { ok, laskurit, virheet, huomiot }.
export function tarkistaMalli(malli) {
  const virheet = [];
  const huomiot = [...(malli.varoitukset || [])];
  const maksimit = new Map((malli.asemat || []).map((a) => [a.nro, a.maks]));

  const tuloksellisia = malli.osallistujat.filter(onTulos);
  for (const a of malli.osallistujat) {
    const summa = asemaSumma(a);
    const tulos = osumat(a.tulos);
    if (summa !== null && tulos !== null && summa !== tulos) {
      virheet.push({ tyyppi: 'summa', rivi: a.rivi, kuvaus: `asemien summa ${summa}, TULOS ${tulos}` });
    }
    for (const [nro, arvo] of Object.entries(a.tulokset || {})) {
      const maks = maksimit.get(Number(nro));
      if (Number.isInteger(arvo?.osumat) && Number.isInteger(maks) && arvo.osumat > maks) {
        virheet.push({ tyyppi: 'maksimi', rivi: a.rivi, kuvaus: `asema ${nro}: ${arvo.osumat} > maksimi ${maks}` });
      }
    }
  }

  const laskurit = {
    osallistujia: malli.osallistujat.length,
    tuloksellisia: tuloksellisia.length,
    asemia: (malli.asemat || []).length,
    joukkueita: (malli.joukkueet || []).length,
    viitteessa: (malli.viite || []).length,
    tasmaa: 0
  };

  // Vertailu Tulokset Y:hyn (ellei osallistujia jo luettu siitä).
  if (malli.viite?.length && malli.lahde?.paavalilehti !== malli.lahde?.tulosvalilehti) {
    const omat = new Map();
    for (const a of tuloksellisia) {
      const k = avain(a);
      omat.set(k, [...(omat.get(k) || []), a]);
    }
    for (const v of malli.viite.filter(onTulos)) {
      const ehdokkaat = omat.get(avain(v)) || [];
      const vTulos = osumat(v.tulos) ?? asemaSumma(v);
      const osuma = ehdokkaat.find((a) => (osumat(a.tulos) ?? asemaSumma(a)) === vTulos) || ehdokkaat[0];
      if (!osuma) {
        virheet.push({ tyyppi: 'puuttuu', rivi: null, kuvaus: `tulosvälilehden rivi ${v.rivi}: ampujaa ei löydy päävälilehdeltä` });
        continue;
      }
      omat.set(avain(v), ehdokkaat.filter((a) => a !== osuma));
      const eroavat = [];
      const oma = osumat(osuma.tulos) ?? asemaSumma(osuma);
      if (oma !== vTulos) eroavat.push(`tulos ${oma} ≠ ${vTulos}`);
      for (const [nro, arvo] of Object.entries(v.tulokset || {})) {
        const meidan = osuma.tulokset?.[nro];
        if ((meidan?.osumat ?? meidan?.tila ?? null) !== (arvo.osumat ?? arvo.tila ?? null)) eroavat.push(`asema ${nro}`);
      }
      if (eroavat.length) virheet.push({ tyyppi: 'ero', rivi: osuma.rivi, kuvaus: eroavat.join(', ') });
      else laskurit.tasmaa++;
    }
    for (const jaljella of omat.values()) {
      for (const a of jaljella) {
        virheet.push({ tyyppi: 'ei-tuloksissa', rivi: a.rivi, kuvaus: 'tulos on päävälilehdellä mutta ei tulosvälilehdellä' });
      }
    }
  } else if (malli.viite?.length) {
    laskurit.tasmaa = tuloksellisia.length;
  }

  // Tulosvälilehden järjestys: sija kasvaa, kun tulos pienenee (sarjaton yleislista). Sija puuttuu monesta vanhasta listasta.
  const sijoitetut = (malli.viite || []).filter((v) => Number.isInteger(v.sija) && osumat(v.tulos) !== null);
  for (let i = 1; i < sijoitetut.length; i++) {
    const [e, n] = [sijoitetut[i - 1], sijoitetut[i]];
    if (n.sija > e.sija && osumat(n.tulos) > osumat(e.tulos)) {
      huomiot.push(`Tulosvälilehden rivi ${n.rivi}: sija ${n.sija} mutta parempi tulos kuin sijalla ${e.sija}`);
    }
  }

  return { ok: virheet.length === 0, laskurit, virheet, huomiot };
}

// Tietokannasta luetut ampujat (lataa.js lueTulokset: { numero, nimi, sarja, tulos, tulokset: { nro: osumat } })
// vastaan malli: jokaisen tuloksellisen osallistujan asemat ja summa täsmäävät.
export function vertaaTietokantaan(malli, kannasta) {
  const virheet = [];
  const kanta = new Map();
  for (const k of kannasta) kanta.set(avain(k), [...(kanta.get(avain(k)) || []), k]);
  let tasmaa = 0;
  // Taulukon oma sija (Tulokset Y) vastaan ScoringUI:n laskenta (laskeTulokset): sama nimi ja sarja, yksiselitteinen.
  const viiteSija = new Map();
  for (const v of malli.viite || []) {
    if (!Number.isInteger(v.sija)) continue;
    viiteSija.set(avain(v), viiteSija.has(avain(v)) ? null : v.sija);
  }
  // Vanhoissa pohjissa (OMAS, JSF SuperSporting, Jahtiaitta) Tulokset Y:n sija on sarjan sisäinen: verrataan siihen
  // laskentaan (yleissija tai sarjasija), joka osuu useammin.
  const parit = [];
  for (const a of malli.osallistujat.filter(onTulos)) {
    const ehdokkaat = kanta.get(avain(a)) || [];
    const k = ehdokkaat.find((x) => x.numero === a.numero) || ehdokkaat[0];
    if (!k) { virheet.push({ tyyppi: 'kanta-puuttuu', rivi: a.rivi, kuvaus: 'ei tietokannassa' }); continue; }
    kanta.set(avain(a), ehdokkaat.filter((x) => x !== k));
    parit.push({ a, k, sija: viiteSija.get(avain(a)) });
  }
  const osuu = (kentta) => parit.filter(({ k, sija }) => Number.isInteger(sija) && k[kentta] === sija).length;
  const sijaKentta = osuu('sarjaSija') > osuu('sija') ? 'sarjaSija' : 'sija';
  let sijatTasmaa = 0;
  for (const { a, k, sija } of parit) {
    const eroavat = [];
    for (const [nro, arvo] of Object.entries(a.tulokset)) {
      if (Number.isInteger(arvo.osumat) && k.tulokset?.[nro] !== arvo.osumat) eroavat.push(`asema ${nro}`);
    }
    const summa = asemaSumma(a);
    if (summa !== null && k.tulos !== summa) eroavat.push(`tulos ${k.tulos} ≠ ${summa}`);
    if (Number.isInteger(sija) && Number.isInteger(k[sijaKentta])) {
      if (k[sijaKentta] !== sija) eroavat.push(`${sijaKentta === 'sija' ? 'sija' : 'sarjasija'} ${k[sijaKentta]} ≠ taulukon ${sija}`);
      else sijatTasmaa++;
    }
    if (eroavat.length) virheet.push({ tyyppi: 'kanta-ero', rivi: a.rivi, kuvaus: eroavat.join(', ') });
    else tasmaa++;
  }
  return { ok: virheet.length === 0, tasmaa, sijatTasmaa, sijaKentta, virheet };
}

export { asemaSumma };

// Aikataulu: taulukosta jäsennetyt rivit (malli.aikataulu) vastaan tietokannasta muodostetut välilehdet jäsennettynä
// samalla jäsentimellä. Järjestysnumeroa ei verrata; ero raportoidaan päivänä ja layoutina ilman nimiä.
export function vertaaAikatauluun(malli, kannasta) {
  const avain = (r) => [r.paiva, r.layout_nro, r.aika || '', r.numero ?? '', nimiAvain(r.nimi || ''), r.ryhma ?? '',
    r.aloitusasema ?? '', r.tauko ? r.teksti || 'TAUKO' : ''].join('|');
  const laske = (rivit) => rivit.reduce((m, r) => m.set(avain(r), (m.get(avain(r)) || 0) + 1), new Map());
  const taulukko = laske(malli.aikataulu || []);
  const tabit = Object.entries(kannasta.aikataulut || {}).map(([nimi, csv]) => ({ nimi, rivit: parseCsvRows(csv) }));
  const kanta = laske(parsiAikataulut(tabit, {
    alku: malli.kilpailu.alku, loppu: malli.kilpailu.loppu, layoutit: malli.layoutit,
    layoutejaPaivassa: malli.kilpailu.asetukset?.['LAYOUT/PÄIVÄ'] ?? null
  }).rivit);
  const virheet = [];
  for (const k of new Set([...taulukko.keys(), ...kanta.keys()])) {
    const ero = (taulukko.get(k) || 0) - (kanta.get(k) || 0);
    if (!ero) continue;
    const [paiva, layout] = k.split('|');
    virheet.push({ tyyppi: 'aikataulu', rivi: null, kuvaus: `päivä ${paiva}, layout ${layout}: ${ero > 0 ? 'puuttuu tietokannasta' : 'ylimääräinen tietokannassa'}` });
  }
  const mobiili = (malli.mobiili || []).length;
  if (kannasta.mobiili !== mobiili) {
    virheet.push({ tyyppi: 'mobiili', rivi: null, kuvaus: `mobiilivälilehtiä ${kannasta.mobiili}, taulukossa ${mobiili}` });
  }
  return { ok: virheet.length === 0, rivit: (malli.aikataulu || []).length, mobiili, virheet };
}
