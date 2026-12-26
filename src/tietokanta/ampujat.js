// src/tietokanta/ampujat.js
// Ampujahaun puhtaat apufunktiot: palvelin (api/_lib/ampujahaku.js) ja hallinnan esikatselu (data/mallivarasto.js).
import { nimiAvain, siisti } from '../../db/tuonti/taulukko.js';

const onSporttiId = (haku) => /^\d{4,}$/.test(haku);

/** Hakusanat: vähintään 3 merkkiä yhteensä; Sportti-ID numeroina. Palauttaa null, jos haku on liian lyhyt. */
export function jasennaHaku(arvo) {
  const haku = siisti(arvo).toLowerCase().normalize('NFC');
  if (haku.replace(/\s/g, '').length < 3) return null;
  if (onSporttiId(haku)) return { sporttiId: haku };
  return { sanat: haku.split(' ').filter(Boolean).slice(0, 5) };
}

/** Rivit ampujiksi: henkilön mukaan, muuten nimen ja seuran mukaan. Uusin kisa ensin. */
export function ryhmitteleAmpujat(rivit) {
  const ampujat = new Map();
  const pvm = (t) => String(t.alku || '');
  // Uusin ensin: seuroista ensimmäinen on nykyinen.
  const jarjestys = [...rivit].sort((x, y) => pvm(y).localeCompare(pvm(x)) || String(x.kilpailu).localeCompare(String(y.kilpailu)));
  for (const r of jarjestys) {
    const avain = r.henkilo_id ? `h${r.henkilo_id}` : `n${nimiAvain(r.nimi)}|${siisti(r.seura).toLowerCase()}`;
    if (!ampujat.has(avain)) {
      ampujat.set(avain, {
        avain, henkilo_id: r.henkilo_id ? String(r.henkilo_id) : null, nimi: r.henkilo_nimi || r.nimi,
        sportti_id: r.sportti_id || null, yhdistetty: Boolean(r.henkilo_id), seurat: [], tulokset: []
      });
    }
    const a = ampujat.get(avain);
    const seura = siisti(r.seura);
    if (seura && !a.seurat.includes(seura)) a.seurat.push(seura);
    a.tulokset.push({
      osallistuja_id: String(r.id), kilpailu_id: r.kilpailu_id, kilpailu: r.kilpailu, alku: r.alku, loppu: r.loppu,
      tyyppi: r.tyyppi, paikka: r.paikka, nimi: r.nimi, sarja: r.sarja, seura: r.seura, tulos: r.tulos, maks: r.maks,
      sija: r.sija, sarjassa: r.sarjassa, tila: r.tila, tulostila: r.tulostila, paatelty: r.henkilo_paatelty || null
    });
  }
  return [...ampujat.values()]
    .sort((x, y) => y.tulokset.length - x.tulokset.length || x.nimi.localeCompare(y.nimi, 'fi'));
}

