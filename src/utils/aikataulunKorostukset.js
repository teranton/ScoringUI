// src/utils/aikataulunKorostukset.js
// Aikataulun korostukset asetuksista kuten master-pohjan ehdollinen muotoilu (ScoringLib TimetableTauko.js
// _applyConditionalFormatting): "Korostukset päällä" = TRUE korostaa "Ei tuomaroivat:" -sarjojen ampujat (keltainen),
// "Isäntäseura" = TRUE korostaa "Järjestävät seurat:" -seurojen ampujat (vihreä). Lista on pilkuilla, ja arvo osuu,
// kun jokin listan nimi on sarjassa tai seurassa kokonaisena sanana (taulukon REGEXMATCH "\b(a|b)\b").
// Aloitustuomari (punainen) on aikataulurivin oma merkintä.

const lista = (arvo) => String(arvo ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const paalla = (arvo) => /^(true|kyllä|kylla|1|x)$/i.test(String(arvo ?? '').trim());
const sanat = (arvo) => String(arvo ?? '').toUpperCase().split(/[^\p{L}\p{N}_]+/u).filter(Boolean);

function osuu(nimet, arvo) {
  if (!nimet.length || !arvo) return false;
  const teksti = String(arvo).toUpperCase();
  const omat = new Set(sanat(teksti));
  // Monisanainen nimi (esim. "Hyvinkään Ampujat") osuu kokonaisena tekstinä, yksisanainen sanana.
  return nimet.some((n) => (/[^\p{L}\p{N}_]/u.test(n) ? new RegExp(`(^|[^\\p{L}\\p{N}_])${n.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}_])`, 'u').test(teksti) : omat.has(n.toUpperCase())));
}

/** Asetuksista korostussäännöt: { eiTuomaroivat: [sarjat] tai [], seurat: [seurat] tai [] } (tyhjä = ei korostusta). */
export function aikataulunKorostukset(asetukset) {
  const a = asetukset || {};
  return {
    eiTuomaroivat: paalla(a['Korostukset päällä']) ? lista(a['Ei tuomaroivat:']) : [],
    seurat: paalla(a['Isäntäseura']) ? lista(a['Järjestävät seurat:']) : []
  };
}

/** Ampujan korostukset: { eiTuomaroiva, jarjestava }. */
export function ampujanKorostus(saannot, ampuja) {
  return {
    eiTuomaroiva: osuu(saannot?.eiTuomaroivat || [], ampuja?.sarja),
    jarjestava: osuu(saannot?.seurat || [], ampuja?.seura)
  };
}
