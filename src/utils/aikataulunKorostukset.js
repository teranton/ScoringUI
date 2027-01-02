// src/utils/aikataulunKorostukset.js
// Aikataulun korostukset asetuksista kuten master-pohjan ehdollinen muotoilu (ScoringLib TimetableTauko.js
// _applyConditionalFormatting): "Korostukset päällä" = TRUE korostaa "Ei tuomaroivat:" -sarjojen ampujat (keltainen),
// "Isäntäseura" = TRUE korostaa "Järjestävät seurat:" -seurojen ampujat (vihreä). Lista on pilkuilla, ja arvo osuu,
// kun jokin listan nimi on sarjassa tai seurassa kokonaisena sanana (taulukon REGEXMATCH "\b(a|b)\b").
// Aloitustuomari (punainen) on aikataulurivin oma merkintä.

const lista = (arvo) => String(arvo ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const paalla = (arvo) => /^(true|kyllä|kylla|1|x)$/i.test(String(arvo ?? '').trim());
const sanat = (arvo) => String(arvo ?? '').toUpperCase().split(/[^\p{L}\p{N}_]+/u).filter(Boolean);

// Listan nimet kerran valmiiksi (yksisanaiset joukoksi, monisanaiset säännöllisiksi lausekkeiksi): ampujanKorostus
// kutsutaan jokaiselle aikataulun riville jokaisella piirrolla, eikä lausekkeita rakenneta joka kutsussa uudelleen.
const valmiit = new WeakMap();
function valmisLista(nimet) {
  let v = valmiit.get(nimet);
  if (!v) {
    const sanoina = new Set();
    const lausekkeet = [];
    for (const n of nimet) {
      const iso = n.toUpperCase();
      if (/[^\p{L}\p{N}_]/u.test(n)) lausekkeet.push(new RegExp(`(^|[^\\p{L}\\p{N}_])${iso.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}_])`, 'u'));
      else sanoina.add(iso);
    }
    v = { sanoina, lausekkeet };
    valmiit.set(nimet, v);
  }
  return v;
}

function osuu(nimet, arvo) {
  if (!nimet.length || !arvo) return false;
  const teksti = String(arvo).toUpperCase();
  const { sanoina, lausekkeet } = valmisLista(nimet);
  // Monisanainen nimi (esim. "Hyvinkään Ampujat") osuu kokonaisena tekstinä, yksisanainen sanana.
  if (sanoina.size && sanat(teksti).some((s) => sanoina.has(s))) return true;
  return lausekkeet.some((l) => l.test(teksti));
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
