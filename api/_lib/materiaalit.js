// api/_lib/materiaalit.js
// Hallinnassa ladatut logot ja ohjeet Vercel Blobissa (polku materiaalit/<kisa>/<tiiviste>.<pääte>, src/utils/omatMateriaalit.js).
// Tiedosto tarkistetaan sisällöstä (PNG, JPEG, WebP tai PDF, ei SVG:tä), polku on sisällön SHA-256-tiiviste, joten sama
// tiedosto kahdesti on yksi blob. Säilön pääsy kuten kisaKuva.js:ssä: BLOB_ACCESS=public tai oletuksena private.
// Sivut hakevat tiedoston aina api/logoProxy.js:n kautta, joten kumpikin säilötyyppi toimii.
import { createHash } from 'node:crypto';
import {
  KUVAPAATTEET, MAKS_KUVA, MAKS_PDF, MATERIAALITYYPIT, jasennaMateriaalipolku, materiaalinOsoite, omaMateriaali, tunnistaTiedosto
} from '../../src/utils/omatMateriaalit.js';

export class MateriaaliVirhe extends Error {
  constructor(status, viesti) {
    super(viesti);
    this.status = status;
  }
}

const ETULIITE = 'materiaalit/';
// Viittaamaton blob poistetaan siivouksessa vasta tämän jälkeen: toinen järjestäjä voi juuri ladata tiedostoa.
const SIIVOUKSEN_IKA_MS = 60 * 60 * 1000;
// Juuri (uudelleen) ladattua tiedostoa ei poisteta heti, vaikka se poistui listalta: sama sisältö voi olla
// samaan aikaan menossa uudeksi riviksi (polku on sisällön tiiviste). Se poistuu myöhemmin siivouksessa.
const TUORE_MS = 2 * 60 * 1000;

export function onkoTallennusKaytossa() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

function paasy() {
  return process.env.BLOB_ACCESS === 'public' ? 'public' : 'private';
}

let blobModuuli = null;
const blob = () => (blobModuuli ||= import('@vercel/blob'));
/** Testeille: korvaa @vercel/blob-moduulin. */
export function asetaBlob(moduuli) {
  blobModuuli = moduuli ? Promise.resolve(moduuli) : null;
}

/**
 * Tarkistaa ladatun tiedoston. tyyppi 'LOGO' = vain kuvat, 'OHJE' = kuvat tai PDF.
 * @returns {{ tavut: Buffer, paate: string, tiiviste: string }}
 */
export function tarkistaTiedosto(base64, tyyppi) {
  const teksti = String(base64 || '').replace(/^data:[^,]*,/, '');
  if (!teksti) throw new MateriaaliVirhe(400, 'Tiedosto puuttuu');
  if (teksti.length > Math.ceil(MAKS_PDF / 3) * 4 + 4) throw new MateriaaliVirhe(413, 'Tiedosto on liian suuri');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(teksti)) throw new MateriaaliVirhe(400, 'Tiedosto ei ole base64-muodossa');
  const tavut = Buffer.from(teksti, 'base64');
  const paate = tunnistaTiedosto(tavut);
  if (!paate) throw new MateriaaliVirhe(415, 'Tiedosto ei ole PNG-, JPEG-, WebP- tai PDF-tiedosto (SVG ei kelpaa: tallenna logo PNG-kuvana)');
  if (tyyppi === 'LOGO' && !KUVAPAATTEET.includes(paate)) throw new MateriaaliVirhe(415, 'Logon pitää olla PNG-, JPEG- tai WebP-kuva');
  const maks = paate === 'pdf' ? MAKS_PDF : MAKS_KUVA;
  if (tavut.length > maks) throw new MateriaaliVirhe(413, `Tiedosto on liian suuri (enintään ${Math.round(maks / 1024 / 1024)} Mt)`);
  const tiiviste = createHash('sha256').update(tavut).digest('hex').slice(0, 32);
  return { tavut, paate, tiiviste };
}

/** Tallentaa tiedoston kisan kansioon ja palauttaa sen suhteellisen osoitteen (/api/logoProxy?materiaali=…). */
export async function tallennaMateriaali(kilpailuId, { tavut, paate, tiiviste }) {
  if (!onkoTallennusKaytossa()) throw new MateriaaliVirhe(503, 'Tiedostojen tallennus ei ole käytössä (BLOB_READ_WRITE_TOKEN puuttuu)');
  if (!jasennaMateriaalipolku(`${kilpailuId}/${tiiviste}.${paate}`)) throw new MateriaaliVirhe(400, 'Kisan tunnus ei kelpaa tiedostopolkuun');
  const { put } = await blob();
  await put(`${ETULIITE}${kilpailuId}/${tiiviste}.${paate}`, tavut, {
    access: paasy(),
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: MATERIAALITYYPIT[paate],
    // Polku vaihtuu sisällön mukana, joten tiedosto ei muutu koskaan.
    cacheControlMaxAge: 365 * 24 * 3600
  });
  return materiaalinOsoite(kilpailuId, tiiviste, paate);
}

/** Lukee tiedoston: { stream, contentType, size } tai null. */
export async function lueMateriaali(polku) {
  const osat = jasennaMateriaalipolku(polku);
  if (!osat || !onkoTallennusKaytossa()) return null;
  const { get } = await blob();
  const tulos = await get(`${ETULIITE}${polku}`, { access: paasy() });
  if (!tulos || tulos.statusCode !== 200 || !tulos.stream) return null;
  return { stream: tulos.stream, contentType: MATERIAALITYYPIT[osat.paate], size: tulos.blob?.size ?? null };
}

/** Blob-polku hallinnan osoitteesta, tai null (ulkoinen osoite, esim. Drive). */
export function blobPolku(url) {
  const oma = omaMateriaali(url);
  return oma ? `${ETULIITE}${decodeURIComponent(oma.slice(oma.indexOf('=') + 1))}` : null;
}

/**
 * Poistaa kisan tiedostot, joihin ei enää viitata: heti ne, jotka poistettiin tässä tallennuksessa (vanhat − uudet, ladattu yli 2 min sitten),
 * ja muut viittaamattomat, kun ne ovat yli tunnin vanhoja (keskeytyneet lataukset). Virhe vain lokiin.
 */
export async function siivoaMateriaalit(kilpailuId, { vanhat = [], uudet = [], nyt = Date.now() } = {}) {
  if (!onkoTallennusKaytossa() || !jasennaMateriaalipolku(`${kilpailuId}/${'0'.repeat(32)}.png`)) return [];
  try {
    const { del, list } = await blob();
    const kaytossa = new Set(uudet.map(blobPolku).filter(Boolean));
    const poistetut = new Set(vanhat.map(blobPolku).filter((p) => p && !kaytossa.has(p)));
    const poistettavat = new Set();
    let cursor;
    do {
      const sivu = await list({ prefix: `${ETULIITE}${kilpailuId}/`, cursor, limit: 1000 });
      for (const b of sivu.blobs || []) {
        if (kaytossa.has(b.pathname)) continue;
        const ika = nyt - new Date(b.uploadedAt).getTime();
        if (ika > SIIVOUKSEN_IKA_MS || (poistetut.has(b.pathname) && ika > TUORE_MS)) poistettavat.add(b.pathname);
      }
      cursor = sivu.hasMore ? sivu.cursor : undefined;
    } while (cursor);
    if (poistettavat.size) await del([...poistettavat]);
    return [...poistettavat];
  } catch (virhe) {
    console.error('[MATERIAALI] Siivous epäonnistui:', kilpailuId, virhe?.message);
    return [];
  }
}

/** Poistaa kisan kaikki ladatut tiedostot (kisan poisto). Palauttaa poistetut polut; virhe vain lokiin. */
export async function poistaKisanMateriaalit(kilpailuId) {
  if (!onkoTallennusKaytossa() || !jasennaMateriaalipolku(`${kilpailuId}/${'0'.repeat(32)}.png`)) return [];
  try {
    const { del, list } = await blob();
    const polut = [];
    let cursor;
    do {
      const sivu = await list({ prefix: `${ETULIITE}${kilpailuId}/`, cursor, limit: 1000 });
      polut.push(...(sivu.blobs || []).map((b) => b.pathname));
      cursor = sivu.hasMore ? sivu.cursor : undefined;
    } while (cursor);
    if (polut.length) await del(polut);
    return polut;
  } catch (virhe) {
    console.error('[MATERIAALI] Kisan tiedostojen poisto epäonnistui:', kilpailuId, virhe?.message);
    return [];
  }
}

/**
 * Kopioi hallinnassa ladatun tiedoston toisen kisan kansioon (kisan kopio): sama tiiviste ja pääte, uusi kisa.
 * Palauttaa uuden osoitteen, tai null, jos tiedostoa ei löydy. Kopio on oma tiedostonsa, joten alkuperäisen kisan
 * poisto tai materiaalien siivous ei vie sitä.
 */
export async function kopioiMateriaali(url, kilpailuId) {
  const polku = blobPolku(url);
  const osat = polku && jasennaMateriaalipolku(polku.slice(ETULIITE.length));
  if (!osat) return null;
  const luettu = await lueMateriaali(polku.slice(ETULIITE.length));
  if (!luettu) return null;
  const tavut = Buffer.from(await new Response(luettu.stream).arrayBuffer());
  return tallennaMateriaali(kilpailuId, { tavut, paate: osat.paate, tiiviste: osat.tiiviste });
}
