// src/hallinta/logiikka/materiaalit.js
// Logot ja ohjeet (taulukon KISANSPEKSIT LOGO: / OHJE: -rivit). Julkinen sivu näyttää logot listan järjestyksessä ja
// ohjeet Materiaalit-välilehdellä; numerolaput käyttävät logoja (src/tulosteet/rajapinta.js).
import { KUVAPAATTEET, MAKS_KUVA, MAKS_PDF, MATERIAALITYYPIT, omaMateriaali } from '../../utils/omatMateriaalit.js';

export const MATERIAALILAJIT = {
  LOGO: { nimi: 'Logot', yksi: 'logo', paatteet: KUVAPAATTEET },
  OHJE: { nimi: 'Ohjeet ja liitteet', yksi: 'ohje', paatteet: [...KUVAPAATTEET, 'pdf'] }
};

/** <input accept> lajin mukaan. */
export function hyvaksytyt(tyyppi) {
  return MATERIAALILAJIT[tyyppi].paatteet.map((p) => MATERIAALITYYPIT[p]).join(',');
}

export function maksKoko(mime) {
  return mime === 'application/pdf' ? MAKS_PDF : MAKS_KUVA;
}

/** Lajin rivit järjestyksessä. */
export function lajinRivit(materiaalit, tyyppi) {
  return (materiaalit || []).filter((m) => m.tyyppi === tyyppi)
    .slice().sort((a, b) => (a.jarjestys ?? 0) - (b.jarjestys ?? 0));
}

/** Siirtää lajin rivin i ylös (-1) tai alas (+1); palauttaa koko listan uudessa järjestyksessä (logot ensin). */
export function siirra(materiaalit, tyyppi, i, suunta) {
  const omat = lajinRivit(materiaalit, tyyppi);
  const j = i + suunta;
  if (j < 0 || j >= omat.length) return null;
  [omat[i], omat[j]] = [omat[j], omat[i]];
  return yhdista(materiaalit, tyyppi, omat);
}

export function poista(materiaalit, tyyppi, i) {
  const omat = lajinRivit(materiaalit, tyyppi);
  omat.splice(i, 1);
  return yhdista(materiaalit, tyyppi, omat);
}

export function nimea(materiaalit, tyyppi, i, nimi) {
  const omat = lajinRivit(materiaalit, tyyppi).map((m, k) => (k === i ? { ...m, nimi } : m));
  return yhdista(materiaalit, tyyppi, omat);
}

export function lisaaLinkki(materiaalit, tyyppi, nimi, url) {
  return yhdista(materiaalit, tyyppi, [...lajinRivit(materiaalit, tyyppi), { tyyppi, nimi, url }]);
}

function yhdista(materiaalit, tyyppi, omat) {
  return Object.keys(MATERIAALILAJIT)
    .flatMap((t) => (t === tyyppi ? omat : lajinRivit(materiaalit, t)))
    .map((m, i) => ({ ...m, jarjestys: i }));
}

/** Tarkistaa itse annetun linkin: https-osoite. Palauttaa virhetekstin tai ''. */
export function linkinVirhe(url) {
  let osoite;
  try {
    osoite = new URL(String(url || '').trim());
  } catch {
    return 'Anna koko osoite (https://…).';
  }
  return osoite.protocol === 'https:' ? '' : 'Vain https-osoitteet kelpaavat.';
}

/** Osoite esikatseluun: ladattu tiedosto ja mallin data-osoite sellaisinaan, Driven kuvat logoProxyn kautta. */
export function esikatseluOsoite(url) {
  const t = String(url || '').trim();
  if (/^data:image\/(png|jpeg|webp);base64,/.test(t)) return t;
  const oma = omaMateriaali(t);
  if (oma) return oma;
  let osoite;
  try {
    osoite = new URL(t);
  } catch {
    return null;
  }
  if (osoite.protocol !== 'https:' && osoite.protocol !== 'http:') return null;
  return /(^|\.)(drive|docs)\.google\.com$|(^|\.)googleusercontent\.com$/.test(osoite.hostname)
    ? `/api/logoProxy?url=${encodeURIComponent(osoite.toString())}`
    : osoite.toString();
}

/** Onko rivi hallinnassa ladattu tiedosto (vs. ulkoinen linkki, esim. tuodun kisan Drive-kuva). */
export function onLadattu(url) {
  return Boolean(omaMateriaali(url)) || /^data:/.test(String(url || ''));
}

/** Tiedoston nimestä oletusnimi: pääte ja alaviivat pois. */
export function nimiTiedostosta(tiedostonimi) {
  return String(tiedostonimi || '').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 200);
}
