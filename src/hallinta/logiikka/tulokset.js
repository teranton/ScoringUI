// src/hallinta/logiikka/tulokset.js
// Tulokset hallinnan näkymiin. Sijat ja järjestys tulevat yhteisestä tulosmoduulista
// (src/tietokanta/tuloslaskenta.js, master-pohjan kaavojen säännöt), jotta hallinta näyttää samat sijat kuin
// julkinen puoli. Tässä vain muunnos näkymien mallista ja palkintosijojen tasatulosten haku.

import { laskeTulokset } from '../../tietokanta/tuloslaskenta.js';

/** Ampujan yhteistulos asemista; `tulokset` = { asemaNro: osumat }. Tyhjä asema ei ole nolla. */
export function yhteistulos(tulokset) {
  return Object.values(tulokset || {}).reduce((s, v) => s + (v !== '' && v !== null && Number.isFinite(Number(v)) ? Number(v) : 0), 0);
}

export function asemiaAmmuttu(tulokset) {
  return Object.values(tulokset || {}).filter((v) => v !== '' && v !== null && v !== undefined).length;
}

/** Näkymien kisa (tulokset avaimella "osallistuja:asema") tulosmoduulin muotoon. */
export function tulosData(kisa) {
  return {
    kilpailu: kisa.kilpailu,
    asemat: kisa.asemat.map((a) => ({ nro: a.nro, layout_nro: a.layoutNro, maks: a.maks })),
    layoutit: kisa.layoutit,
    osallistujat: kisa.osallistujat.map((o) => {
      const tulokset = {};
      for (const a of kisa.asemat) {
        const t = kisa.tulokset[`${o.id}:${a.nro}`];
        if (t && t.osumat !== null && t.osumat !== undefined) tulokset[a.nro] = t.osumat;
      }
      return { ...o, tila: o.peruttu ? 'PERUTTU' : 'MUKANA', tulokset, ...(kisa.ratkot?.[o.id] || {}) };
    }),
    joukkueet: kisa.joukkueet
  };
}

/** Sarjan tulosjärjestys: rivit { id, numero, nimi, seura, sarja, tulos, sarjaSija, ratko1Arvo, ratko2Arvo, tasan }. */
export function sarjanTulokset(kisa, sarja) {
  const { sarjoittain } = laskeTulokset(tulosData(kisa));
  const omat = sarjoittain.filter((r) => r.sarja === sarja);
  const maarat = new Map();
  for (const r of omat) maarat.set(r.sarjaSija, (maarat.get(r.sarjaSija) || 0) + 1);
  return omat.map((r) => ({ ...r, tasan: maarat.get(r.sarjaSija) > 1 }));
}

/**
 * Tasatulokset, jotka pitää ratkoa: sarjoittain ne sijat (≤ RATKO_PALKINTO_SIJA), joilla on useampi ampuja.
 * @returns {Array<{ sarja, sija, ampujat: Array }>}
 */
export function ratkottavat(kisa, { palkintoSija = 3 } = {}) {
  const { sarjoittain } = laskeTulokset(tulosData(kisa));
  const ryhmat = new Map();
  for (const r of sarjoittain) {
    if (r.sarjaSija > palkintoSija) continue;
    const avain = `${r.sarja}\u0000${r.sarjaSija}`;
    if (!ryhmat.has(avain)) ryhmat.set(avain, { sarja: r.sarja, sija: r.sarjaSija, ampujat: [] });
    ryhmat.get(avain).ampujat.push(r);
  }
  return [...ryhmat.values()].filter((g) => g.ampujat.length > 1);
}
