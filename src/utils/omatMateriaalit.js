// src/utils/omatMateriaalit.js
// Hallinnassa ladatut logot ja ohjeet (tietokantakisat). Tiedosto on Vercel Blobissa polussa
// materiaalit/<kisan id>/<sisällön tiiviste>.<pääte>, ja sivut hakevat sen sovelluksen omasta osoitteesta
// /api/logoProxy?materiaali=<kisan id>/<tiiviste>.<pääte> (toimii sekä yksityisellä että julkisella Blob-säilöllä).
// Osoite tallennetaan suhteellisena, joten sama tietokantarivi toimii esikatselussa, tuotannossa ja paikallisesti.
// Sama tarkistus palvelimella (api/hallinta.js, api/logoProxy.js), julkisilla sivuilla (utils/materials.js),
// tulosteissa (tulosteet/rajapinta.js) ja hallinnassa.

export const MATERIAALI_OSOITE = '/api/logoProxy?materiaali=';

// Sallitut tiedostot: päätteen mukaan sisältötyyppi. SVG ei kelpaa (se voi sisältää skriptejä ja ulkoisia
// viittauksia); logo tallennetaan PNG-, JPEG- tai WebP-kuvana. Ohje voi olla myös PDF.
export const MATERIAALITYYPIT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  pdf: 'application/pdf'
};

export const KUVAPAATTEET = ['png', 'jpg', 'webp'];

// Enimmäiskoot tavuina. Runko kulkee JSONissa base64-muodossa (+33 %), ja Vercelin funktion runko on enintään 4,5 Mt.
export const MAKS_KUVA = 2 * 1024 * 1024;
export const MAKS_PDF = 3 * 1024 * 1024;

const POLKU = /^([A-Za-z0-9_-]{1,100})\/([0-9a-f]{32})\.(png|jpg|webp|pdf)$/;

/** Jäsentää polun "<kisa>/<tiiviste>.<pääte>" → { kilpailuId, tiiviste, paate } tai null. */
export function jasennaMateriaalipolku(polku) {
  const m = String(polku || '').match(POLKU);
  return m ? { kilpailuId: m[1], tiiviste: m[2], paate: m[3] } : null;
}

/** Hallinnassa ladatun tiedoston osoite, jos arvo on sellainen; muuten null. */
export function omaMateriaali(arvo) {
  const t = String(arvo || '').trim();
  if (!t.startsWith(MATERIAALI_OSOITE)) return null;
  let polku;
  try {
    polku = decodeURIComponent(t.slice(MATERIAALI_OSOITE.length));
  } catch {
    return null;
  }
  return jasennaMateriaalipolku(polku) ? `${MATERIAALI_OSOITE}${polku}` : null;
}

export function materiaalinOsoite(kilpailuId, tiiviste, paate) {
  return `${MATERIAALI_OSOITE}${kilpailuId}/${tiiviste}.${paate}`;
}

/** Tiedoston tyyppi sen alun tavuista (ei selaimen ilmoittamasta tyypistä). Palauttaa päätteen tai null. */
export function tunnistaTiedosto(tavut) {
  const b = tavut;
  if (!b || b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return 'pdf';
  return null;
}
