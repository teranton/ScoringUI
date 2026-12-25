// src/hallinta/logiikka/kisaKopio.js (sama palvelimella, api/hallinta.js kopioiKisa, ja hallinnan näkymässä)
// Uusi kilpailu vanhan pohjalta (hallinnan "Kopioi uudeksi kilpailuksi", api/hallinta.js kopioiKisa). Kopioon tulevat
// laji, radat ja asemat, asetukset (paitsi kisakohtaiset), halutessa logot ja ohjeet, kisan omat numerolappupohjat
// ja järjestäjät. Ei osallistujia, tuloksia, joukkueita, ryhmiä, aikataulua, finaalia, ilmoittautumisia, saapumisia
// eikä mobiilikirjausta (ampujat vain testikisaan, valinnalla ampujat). Toimii myös taulukosta tuoduille kisoille: kopio on aina tietokantakisa (ei sheet_id:tä).

// Kisakohtaiset asetukset, jotka eivät siirry: tila ja kisan aikana muutetut näkyvyydet palaavat oletuksiin,
// ilmoittautumisen päättyminen lasketaan uuden kisan alusta, mobiilikirjauksen nollaus ja poistetut kiekot
// koskevat vain vanhan kisan kortteja, Kiti-kilpailu on liiton puolella eri kisa ja ranking-avaimet ovat kauden.
// SIJAKAAVA (COUNTIFS) on taulukkotuonnin merkintä vanhan pohjan kaavasta: uusi kisa sijoittaa kuten muut tietokantakisat.
// LOGO:/OHJE:-rivit ovat taulukon materiaaleja, jotka tuonti vei materiaali-tauluun.
export const KISAKOHTAISET_ASETUKSET = [
  'KILPAILUNSTATUS', 'AIKATAULU_NAKYVYYS', 'LOGOT_NAKYVYYS', 'ILMOITTAUTUMINEN_PAATTYY', 'ALKUPAIVA',
  'MOBIILI_NOLLATTU', 'POISTETUT_KIEKOT', 'KITI_KILPAILU', 'NUMEROLAPPU_POHJA', 'SIJAKAAVA'
];

// Tuloksineen kopioitu testikisa toistaa alkuperäisen sijoitukset: tila ja sijakaava säilyvät.
const TULOSTEN_ASETUKSET = ['KILPAILUNSTATUS', 'SIJAKAAVA'];

/**
 * Uuden kisan asetukset vanhan pohjalta. tulokset = testikopio tuloksineen (TULOSTEN_ASETUKSET säilyvät). pohjaKartta: vanhan kisan oman numerolappupohjan id → kopion id
 * (yhteinen pohja säilyy sellaisenaan, kisan oma pohja vain jos se kopioitiin).
 */
export function kopionAsetukset(asetukset, { alku = '', pohjaKartta = new Map(), yhteisetPohjat = new Set(), tulokset = false } = {}) {
  const uudet = {};
  for (const [avain, arvo] of Object.entries(asetukset || {})) {
    if (KISAKOHTAISET_ASETUKSET.includes(avain) || /^RANKING_/.test(avain) || /^(LOGO|OHJE):/i.test(avain)) continue;
    uudet[avain] = arvo;
  }
  Object.assign(uudet, { KILPAILUNSTATUS: 'UPCOMING', AIKATAULU_NAKYVYYS: 'TRUE', LOGOT_NAKYVYYS: 'TRUE' });
  if (alku) uudet.ALKUPAIVA = alku;
  if (tulokset) for (const avain of TULOSTEN_ASETUKSET) if (asetukset?.[avain] != null) uudet[avain] = asetukset[avain];
  const pohja = asetukset?.NUMEROLAPPU_POHJA;
  if (pohja != null && pohja !== '') {
    const id = String(pohja);
    if (pohjaKartta.has(id)) uudet.NUMEROLAPPU_POHJA = String(pohjaKartta.get(id));
    else if (yhteisetPohjat.has(id)) uudet.NUMEROLAPPU_POHJA = id;
  }
  return uudet;
}

/** Ehdotus kopion nimeksi: vuosi vaihdetaan uuden kisan vuodeksi, muuten vuosi loppuun. */
export function kopionNimi(nimi, vanhaAlku, uusiAlku) {
  const vanha = String(vanhaAlku || '').slice(0, 4);
  const uusi = String(uusiAlku || '').slice(0, 4) || (/^\d{4}$/.test(vanha) ? String(Number(vanha) + 1) : '');
  const n = String(nimi || '').trim();
  if (!uusi) return n;
  if (vanha && n.includes(vanha)) return n.replace(vanha, uusi);
  if (/\b(19|20)\d{2}\b/.test(n)) return n.replace(/\b(19|20)\d{2}\b/, uusi);
  return `${n} ${uusi}`;
}

/** Sama päivä vuotta myöhemmin; karkauspäivä → 28.2. Tyhjä, jos päivää ei ole. */
export function vuottaMyohemmin(p) {
  const m = String(p || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const vuosi = Number(m[1]) + 1;
  const paiva = m[2] === '02' && m[3] === '29' ? '28' : m[3];
  return `${vuosi}-${m[2]}-${paiva}`;
}

/** Onko VVVV-KK-PP olemassa oleva päivä. */
export function onPaiva(p) {
  const m = String(p || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}
