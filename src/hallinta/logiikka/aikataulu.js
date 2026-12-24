// src/hallinta/logiikka/aikataulu.js
// Aikataulun laskenta. Ryhmäaikataulu (Sporting, FITASC, ESP ja Compak ryhmittäin) on ScoringLibin
// KilpailuPohja.ryhmaAikataulu sellaisenaan: jokainen ryhmä ampuu päivän jokaisen layoutin kerran, ryhmät jaetaan
// päivän layoutien määrän verran lohkoihin ja lohkot kiertävät layoutit istunnoittain. Tulos on rivejä
// (aikataulu_paikka) eikä välilehti. Compak linjana (INLINE) on yksinkertaistettu kierto (ks. compakLinja).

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

/**
 * Compak linjana: ampujat numerojärjestyksessä linjoihin, linja = layoutien määrä lohkoa. Kierroksella k lohko b
 * ampuu layoutin (b + k) mod L. Ampuja lähtee ampujan ajan välein lohkonsa sisällä; kierros alkaa, kun pisin
 * lohko on ampunut, ja kierrosten välissä on tauko. Yksinkertaistus ScoringLibin Compak aikataulu -lomakkeesta
 * (suunta, vaihdetut ryhmät ja sarakesiirto puuttuvat), jotta uusi kilpailu saa aikataulun ilman taulukkoa.
 * Yksi päivä kerrallaan: kaksipäiväisessä kutsutaan päivän layouteilla ja `paiva`-arvolla.
 */
export function compakLinja({ ampujat, layoutit, alkuaika = '09:00', ampujanAika = '3:20', tauko = 15, paiva = 1 }) {
  const [min, sek] = String(ampujanAika).split(':').map((x) => parseInt(x, 10) || 0);
  const vali = min + sek / 60;
  const L = layoutit.length;
  if (!L) return [];
  const lohkot = jaaLohkoihin(ampujat, L);
  const pisin = Math.max(...lohkot.map((l) => l.length));
  const alku = aikaMinuuteiksi(alkuaika);
  const paikat = [];
  for (let k = 0; k < L; k++) {
    const kierroksenAlku = alku + k * (pisin * vali + tauko);
    lohkot.forEach((lohko, b) => {
      const layout = layoutit[(b + k) % L];
      lohko.forEach((ampuja, i) => {
        paikat.push({ paiva, kierros: k + 1, layoutNro: layout.nro, aika: minuutitAjaksi(Math.round(kierroksenAlku + i * vali)), osallistujaId: ampuja.id, linja: b + 1 });
      });
    });
  }
  return paikat;
}
