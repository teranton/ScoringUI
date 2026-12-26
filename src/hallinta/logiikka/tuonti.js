// src/hallinta/logiikka/tuonti.js
// Suomisportin ilmoittautumislistan tuonti (ScoringLib SuomiSport.js). Taulukossa tiedosto muunnettiin
// Driven kautta; täällä organisoija liittää listan (kopioi Excelistä) tai valitsee CSV-tiedoston, ja rivit
// täsmätään otsikoiden nimillä. Jo tuodut Sportti-ID:t ohitetaan, kuten taulukossa.

import { parseCsvRows } from '../../utils/csv.js';

const OTSIKOT = {
  sporttiId: ['sportti-id', 'sportti id', 'sporttiid'],
  sukunimi: ['sukunimi', 'last name', 'lastname'],
  etunimi: ['etunimi', 'first name', 'firstname'],
  nimi: ['nimi', 'name', 'kokonimi'],
  sarja: ['sarja', 'series', 'luokka', 'class'],
  organisaatio: ['liikkujan organisaatio', 'käyttäjän organisaatio', 'seura', 'organisaatio'],
  edustettu: ['edustamasi seura', 'edustama seura', 'club'],
  maksu: ['maksun tila', 'maksu', 'payment status', 'tilanne'],
  hintatyyppi: ['valittu hintatyyppi', 'hintatyyppi', 'hinta tyyppi', 'price type'],
  lisatietoja: ['lisätietoja', 'lisätiedot', 'comments', 'huomautukset'],
  pvm: ['ilmoittautumispvm']
};

export function normalisoiOtsikko(arvo) {
  return String(arvo || '').trim().toLowerCase().replace(/[\s_-]+/g, ' ').replace(/[^a-zäöüåàèéêëçñßø]+/g, '').trim();
}

export function normalisoiSeura(arvo) {
  return String(arvo || '').normalize('NFKC').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s\u00a0]+/g, ' ').replace(/[.,/()]+/g, ' ').replace(/\s*[-+]\s*/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\s+(?:r\.?y\.?|r\.?f\.?)$/i, '').toLowerCase();
}

export function seuranLyhenne(teksti) {
  const m = String(teksti || '').trim().match(/^([A-ZÅÄÖÜ]{2,8})(?:\s*\(|\s*$)/);
  return m ? m[1] : '';
}

function osa(nimi, etunimi) {
  const t = String(nimi || '').trim();
  return t.split('-').map((p, i) => (!p ? '' : (i === 0 || etunimi ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : p))).join('-');
}

/**
 * Ilmoittautumisen aika vertailuluvuksi: suomalainen d.m.yyyy [hh:mm[:ss]] tai ISO (yyyy-mm-dd[Thh:mm]).
 * Date.parse lukisi 12.01.2026 joulukuuksi, joten muodot luetaan itse. Palauttaa null, jos aikaa ei tunnisteta.
 */
export function ilmoittautumisAika(teksti) {
  const t = String(teksti || '').trim();
  let m = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[ T]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?$/);
  if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  return null;
}

/** Tunnistaa erottimen: sarkain (Excelistä liitetty), puolipiste tai pilkku. */
export function erotin(teksti) {
  const rivi = String(teksti || '').split(/\r?\n/)[0] || '';
  if (rivi.includes('\t')) return '\t';
  return (rivi.match(/;/g) || []).length > (rivi.match(/,/g) || []).length ? ';' : ',';
}

function riveiksi(teksti) {
  const e = erotin(teksti);
  if (e === ',') return parseCsvRows(teksti);
  return String(teksti).split(/\r?\n/).filter((r) => r.trim() !== '').map((r) => r.split(e).map((s) => s.replace(/^"|"$/g, '')));
}

/**
 * @param {string} teksti liitetty taulukko tai CSV
 * @param {{ seuraLyhenteet?: Record<string,string>, tuodutIdt?: Set<string> }} o
 *   seuraLyhenteet: normalisoitu seuran nimi → lyhenne; tuodutIdt: jo kilpailussa olevat Sportti-ID:t.
 * @returns {{ rivit: Array<{sporttiId, nimi, sarja, seura, huom, lisatietoja}>, ohitetut: number, puuttuvat: string[] }}
 */
export function jasennaIlmoittautumiset(teksti, { seuraLyhenteet = {}, tuodutIdt = new Set() } = {}) {
  const rivit = riveiksi(teksti);
  if (rivit.length < 2) return { rivit: [], ohitetut: 0, puuttuvat: ['otsikkorivi ja vähintään yksi rivi'] };
  const otsikot = rivit[0].map(normalisoiOtsikko);
  const sarake = {};
  for (const [kentta, nimet] of Object.entries(OTSIKOT)) {
    sarake[kentta] = otsikot.findIndex((o) => nimet.some((n) => normalisoiOtsikko(n) === o));
  }
  const puuttuvat = [];
  if (sarake.nimi < 0 && (sarake.sukunimi < 0 || sarake.etunimi < 0)) puuttuvat.push('Sukunimi ja Etunimi (tai Nimi)');
  if (sarake.sarja < 0) puuttuvat.push('Sarja');
  if (puuttuvat.length) return { rivit: [], ohitetut: 0, puuttuvat };
  const arvo = (r, k) => (sarake[k] >= 0 ? String(r[sarake[k]] ?? '').trim() : '');
  let data = rivit.slice(1).filter((r) => r.some((s) => String(s).trim()));
  if (sarake.pvm >= 0) {
    // Vakaa lajittelu: rivit ilman luettavaa päivää jäävät tiedoston järjestykseen loppuun.
    data = data.map((r, i) => ({ r, i, t: ilmoittautumisAika(arvo(r, 'pvm')) }))
      .sort((a, b) => (a.t ?? Infinity) - (b.t ?? Infinity) || a.i - b.i).map((x) => x.r);
  }
  let ohitetut = 0;
  const nahdyt = new Set(tuodutIdt);
  const tulos = [];
  for (const r of data) {
    const sporttiId = arvo(r, 'sporttiId');
    if (sporttiId && nahdyt.has(sporttiId)) {
      ohitetut++;
      continue;
    }
    if (sporttiId) nahdyt.add(sporttiId);
    const org = arvo(r, 'organisaatio');
    const seura = seuraLyhenteet[normalisoiSeura(org)] || seuranLyhenne(arvo(r, 'edustettu')) || seuranLyhenne(org) || org;
    const huom = [];
    if (arvo(r, 'maksu').toLowerCase().includes('tarkista maksu')) huom.push('Tarkista maksu');
    if (arvo(r, 'hintatyyppi').toLowerCase() === 'alennuskoodi') huom.push('Alennuskoodi');
    const nimi = sarake.nimi >= 0 && !(sarake.sukunimi >= 0 && sarake.etunimi >= 0)
      ? arvo(r, 'nimi').replace(/\s+/g, ' ')
      : `${osa(arvo(r, 'sukunimi'), false)} ${osa(arvo(r, 'etunimi'), true)}`.trim();
    if (!nimi) continue;
    tulos.push({ sporttiId, nimi, sarja: arvo(r, 'sarja'), seura, huom: huom.join(', '), lisatietoja: arvo(r, 'lisatietoja') });
  }
  return { rivit: tulos, ohitetut, puuttuvat: [] };
}

/** Seurataulun rivit ({ nimi, lyhenne }) tuonnin hakemistoksi: normalisoitu nimi → lyhenne (SuomiSport._getAbbreviationMap). */
export function seuraLyhenteet(seurat = []) {
  const kartta = {};
  for (const s of seurat) {
    const avain = normalisoiSeura(s?.nimi);
    const lyhenne = String(s?.lyhenne ?? '').trim();
    if (avain && lyhenne) kartta[avain] = lyhenne;
  }
  return kartta;
}

/**
 * Liitetty seuralista (Excelistä: nimi ja lyhenne, sarkain, puolipiste tai pilkku) riveiksi.
 * Otsikkorivi ohitetaan, jos sen toinen sarake on "lyhenne" tai "abbr".
 */
export function jasennaSeuralista(teksti) {
  const rivit = riveiksi(teksti).map((r) => [String(r[0] ?? '').trim(), String(r[1] ?? '').trim()]).filter(([n]) => n);
  if (rivit.length && /^(lyhenne|lyh|abbr|abbreviation)$/i.test(rivit[0][1])) rivit.shift();
  const nahty = new Map();
  for (const [nimi, lyhenne] of rivit) nahty.set(normalisoiSeura(nimi), { nimi, lyhenne });
  return [...nahty.values()];
}
