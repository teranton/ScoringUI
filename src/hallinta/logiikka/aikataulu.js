// src/hallinta/logiikka/aikataulu.js
// Aikataulun laskenta. Ryhmäaikataulu (Sporting, FITASC, ESP ja Compak ryhmittäin) on ScoringLibin
// KilpailuPohja.ryhmaAikataulu sellaisenaan: jokainen ryhmä ampuu päivän jokaisen layoutin kerran, ryhmät jaetaan
// päivän layoutien määrän verran lohkoihin ja lohkot kiertävät layoutit istunnoittain. Tulos on rivejä
// (aikataulu_paikka) eikä välilehti. Compak linjana (INLINE): compakAikataulu.js.

export function aikaMinuuteiksi(v) {
  const m = String(v || '').trim().match(/^(\d{1,2})[:.](\d{2})/);
  if (!m) throw new Error(`Virheellinen kellonaika "${v}" (muoto 09:00).`);
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

export function minuutitAjaksi(min) {
  return `${Math.floor(min / 60)}.${String(min % 60).padStart(2, '0')}`;
}

function jaaLohkoihin(lista, n) {
  const perus = Math.floor(lista.length / n);
  const yli = lista.length % n;
  const tulos = [];
  let i = 0;
  for (let b = 0; b < n; b++) {
    const koko = perus + (b < yli ? 1 : 0);
    tulos.push(lista.slice(i, i + koko));
    i += koko;
  }
  return tulos;
}

function kierra(lista, n) {
  if (!lista.length) return lista;
  const k = ((n % lista.length) + lista.length) % lista.length;
  return lista.slice(k).concat(lista.slice(0, k));
}

const VIIKONPAIVAT = ['Sunnuntai', 'Maanantai', 'Tiistai', 'Keskiviikko', 'Torstai', 'Perjantai', 'Lauantai'];

export function paivienNimet(alkupaiva, paivat) {
  const alku = /^\d{4}-\d{2}-\d{2}$/.test(String(alkupaiva || '')) ? new Date(`${alkupaiva}T12:00:00`) : null;
  const nimet = [];
  for (let d = 0; d < paivat; d++) nimet.push(alku ? VIIKONPAIVAT[(alku.getDay() + d) % 7] : (['Lauantai', 'Sunnuntai'][d] || `Päivä ${d + 1}`));
  return nimet;
}

/**
 * Ryhmäaikataulu.
 * @param {{ ryhmia: number, alkuaika: string, ryhmaVali: number, tauko: number, aloitustapa?: 'PERAKKAIN'|'ASEMILTA',
 *           rinnakkain?: number, layoutit: Array<{nro, nimi, paiva, lahtoasemat?: string[]}>, paivienNimet?: string[] }} s
 * @returns {{ paivat: Array<{ nimi, layoutit: string[], erissa: boolean,
 *            istunnot: Array<{ alku, rivit: Array<{ aika, ryhmat: (number|null)[], asemat?: string[] }> }> }> }}
 */
export function ryhmaAikataulu(s) {
  const ryhmat = Array.from({ length: s.ryhmia }, (_, i) => i + 1);
  const alku = aikaMinuuteiksi(s.alkuaika || '09:00');
  const paivaLuvut = [...new Set(s.layoutit.map((l) => l.paiva || 1))].sort((a, b) => a - b);
  const nimet = s.paivienNimet || paivienNimet('', paivaLuvut.length);
  const asemilta = s.aloitustapa === 'ASEMILTA';
  const paivat = paivaLuvut.map((paiva, d) => {
    const paivanLayoutit = s.layoutit.filter((l) => (l.paiva || 1) === paiva);
    const k = paivanLayoutit.length;
    const m = s.rinnakkain > 0 && s.rinnakkain < k ? s.rinnakkain : k;
    const erissa = m < k;
    const istuntojenTauko = erissa ? 0 : s.tauko;
    const istunnot = [];
    let eranAlku = alku;
    for (let o = 0; o < k; o += m) {
      const era = paivanLayoutit.slice(o, o + m);
      const kc = era.length;
      const lohkot = jaaLohkoihin(ryhmat, kc).map((lohko) => kierra(lohko, d > 0 ? Math.floor(lohko.length / 2) * d : 0));
      const pisin = Math.max(...lohkot.map((l) => l.length));
      const n = asemilta ? Math.max(1, Math.min(...era.map((l) => (l.lahtoasemat || []).length || 1))) : 1;
      const kierros = asemilta ? Math.max(...era.map((l) => (l.lahtoasemat || []).length || 1)) * s.ryhmaVali : 0;
      const kesto = asemilta ? Math.ceil(pisin / n) * kierros : pisin * s.ryhmaVali;
      for (let ist = 0; ist < kc; ist++) {
        const istunnonAlku = eranAlku + ist * (kesto + istuntojenTauko);
        const rivit = [];
        for (let r = 0; r < pisin; r++) {
          const rivi = {
            aika: minuutitAjaksi(istunnonAlku + (asemilta ? Math.floor(r / n) * kierros : r * s.ryhmaVali)),
            ryhmat: paivanLayoutit.map((_, j) => (j < o || j >= o + kc ? null : lohkot[(j - o + ist + d) % kc][r] || null))
          };
          if (asemilta) rivi.asemat = paivanLayoutit.map((l, j) => (j < o || j >= o + kc ? '' : (l.lahtoasemat || [])[r % n] || ''));
          rivit.push(rivi);
        }
        istunnot.push({ alku: minuutitAjaksi(istunnonAlku), rivit });
      }
      eranAlku += kc * kesto + (kc - 1) * istuntojenTauko + s.tauko;
    }
    return { nimi: nimet[d] || `Päivä ${paiva}`, layoutit: paivanLayoutit.map((l) => l.nimi), istunnot, erissa };
  });
  return { paivat };
}

/**
 * Aikataulun paikat tietokantaan: yksi rivi per ryhmä ja layout (päivä, layoutNro, aika, ryhmä, lähtöasema).
 */
export function aikataulunPaikat(aikataulu, layoutit) {
  const paikat = [];
  // Samat päivänumerot kuin ryhmaAikataulu (päivät voivat olla esim. vain 2 tai 1 ja 3).
  const paivaLuvut = [...new Set(layoutit.map((l) => l.paiva || 1))].sort((a, b) => a - b);
  aikataulu.paivat.forEach((p, d) => {
    const paiva = paivaLuvut[d] ?? d + 1;
    const paivanLayoutit = layoutit.filter((l) => (l.paiva || 1) === paiva);
    p.istunnot.forEach((ist, istNro) => {
      ist.rivit.forEach((rivi) => {
        rivi.ryhmat.forEach((ryhma, j) => {
          if (ryhma == null) return;
          if (!paivanLayoutit[j]) return;
          paikat.push({ paiva, istunto: istNro + 1, layoutNro: paivanLayoutit[j].nro, aika: rivi.aika, ryhma, asema: rivi.asemat?.[j] || '' });
        });
      });
    });
  });
  return paikat;
}

// Ampujan tiedot aikataulun rivillä: ne siirtyvät vaihdossa, aika, rata ja päivä jäävät paikalleen.
const AMPUJAN_KENTAT = ['osallistujaId', 'numero', 'nimi', 'tuomari'];
const ampuja = (p, kentat = AMPUJAN_KENTAT) => Object.fromEntries(kentat.map((k) => [k, p[k] ?? null]));
// Kaikilla radoilla numero jää paikalle (kuten taulukossa nimi siirtyy pääsivun riville, numero ei).
const NIMEN_KENTAT = ['osallistujaId', 'nimi', 'tuomari'];

/**
 * Vaihtaa linja-aikataulun (Compak) kahden rivin ampujat keskenään (vapaa paikka käy toiseksi). Aloitustuomari
 * kulkee ampujan mukana. kaikilla (oletus näkymässä): numerot pysyvät paikoillaan ja ampujat vaihtavat numeroa,
 * kuten taulukossa nimien siirto pääsivulla. Vaihto tehdään jokaisella radalla ja päivällä, jolla molemmat
 * (tai sama vapaa numero) ovat, ja muilla riveillä heidän numeronsa päivitetään, joten linja pysyy numerojärjestyksessä
 * ja säilyy uudelleenlaskussa. Ilman kaikilla: yhden radan poikkeus, ampuja vie oman numeronsa mukanaan.
 * Palauttaa uuden listan; tauot eivät vaihdu.
 */
export function vaihdaLinjanPaikat(paikat, i, j, { kaikilla = false } = {}) {
  const a = paikat[i];
  const b = paikat[j];
  if (!a || !b || i === j || a.tauko || b.tauko) return paikat;
  const vaihdaRivit = () => paikat.map((p, k) => (k === i ? { ...p, ...ampuja(b) } : k === j ? { ...p, ...ampuja(a) } : p));
  if (!kaikilla) return vaihdaRivit();
  // Vapaa paikka napautettiin ensin: sama vaihto toisin päin.
  if (a.osallistujaId == null && b.osallistujaId != null) return vaihdaLinjanPaikat(paikat, j, i, { kaikilla });
  // Numerot vaihtuvat vain ampujan ja ampujan tai vapaan numeron välillä; muuten (pelkkä nimi, numeroton) rivit.
  if (a.osallistujaId == null || a.numero == null || b.numero == null || (b.osallistujaId == null && b.nimi)) return vaihdaRivit();
  // Ampuja tai vapaa numero: o<id> tai v<numero>.
  const tunnus = (p) => (p.tauko ? null : p.osallistujaId != null ? `o${p.osallistujaId}` : !p.nimi && p.numero != null ? `v${p.numero}` : null);
  const ta = tunnus(a);
  const tb = tunnus(b);
  const linja = (p) => `${p.paiva || 1}:${p.layoutNro}`;
  const rivit = new Map();
  paikat.forEach((p, k) => {
    const t = tunnus(p);
    if (t !== ta && t !== tb) return;
    if (!rivit.has(linja(p))) rivit.set(linja(p), {});
    rivit.get(linja(p))[t === ta ? 'a' : 'b'] = k;
  });
  const uudet = paikat.slice();
  for (const { a: ka, b: kb } of rivit.values()) {
    if (ka == null || kb == null) continue;
    uudet[ka] = { ...paikat[ka], ...ampuja(paikat[kb], NIMEN_KENTAT) };
    uudet[kb] = { ...paikat[kb], ...ampuja(paikat[ka], NIMEN_KENTAT) };
  }
  // Linjoilla, joilla vain toinen on, ampuja saa uuden numeronsa.
  const uusiNumero = new Map([[a.osallistujaId, b.numero ?? null]]);
  if (b.osallistujaId != null) uusiNumero.set(b.osallistujaId, a.numero ?? null);
  return uudet.map((p) => (p.osallistujaId != null && uusiNumero.has(p.osallistujaId) && p.numero !== uusiNumero.get(p.osallistujaId)
    ? { ...p, numero: uusiNumero.get(p.osallistujaId) } : p));
}

/**
 * Numerot, jotka linjan vaihdot antoivat ampujille: [{ id, numero, ryhma }] niille, joiden numero aikataulussa
 * eroaa osallistujan numerosta (tallennaJarjestys). Ristiriitainen numero (yhden radan poikkeus) ei muutu.
 */
export function linjanNumerot(paikat = [], osallistujat = []) {
  const numerot = new Map();
  for (const p of paikat) {
    if (p.osallistujaId == null || p.tauko) continue;
    const id = String(p.osallistujaId);
    if (!numerot.has(id)) numerot.set(id, new Set());
    numerot.get(id).add(p.numero ?? null);
  }
  return osallistujat
    .filter((o) => numerot.get(String(o.id))?.size === 1)
    .map((o) => ({ o, numero: [...numerot.get(String(o.id))][0] }))
    .filter(({ o, numero }) => numero != null && numero !== o.numero)
    .map(({ o, numero }) => ({ id: o.id, numero, ryhma: o.ryhma ?? null }));
}

/** Linja-aikataulun radat, joilla on ampujia (Compak): [{ layoutNro }] radan numeron mukaan. */
export function linjanRadat(aikataulu = []) {
  return [...new Set(aikataulu.filter((p) => p.osallistujaId != null).map((p) => p.layoutNro))].sort((a, b) => a - b);
}

/**
 * Ampujat radan kortin järjestyksessä (linja-aikataulu, päivä ja rivijärjestys): sama järjestys kuin
 * aikataulussa ja tuloskortilla. Aikataulusta puuttuvat tulevat perään numerojärjestyksessä.
 */
export function aikataulunJarjestys(osallistujat, aikataulu = [], layoutNro) {
  const paikka = new Map();
  aikataulu
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.layoutNro === layoutNro && p.osallistujaId != null)
    .sort((x, y) => (x.p.paiva || 1) - (y.p.paiva || 1) || x.i - y.i)
    .forEach(({ p }, k) => { if (!paikka.has(String(p.osallistujaId))) paikka.set(String(p.osallistujaId), k); });
  const sija = (o) => paikka.get(String(o.id)) ?? Infinity;
  return [...osallistujat].sort((a, b) => sija(a) - sija(b) || (a.numero || 0) - (b.numero || 0));
}
