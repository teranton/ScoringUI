// src/hallinta/logiikka/tulokset.js
// Tulosten laskenta hallinnan näkymiin: yhteistulos, sijat ja ratkaisemattomat tasatulokset.
// Säännöt kuten master-pohjan Tulokset Y -kaavoissa: sija = parempi yhteistulos, sitten Ratko1, sitten Ratko2;
// järjestys tasatuloksissa viimeisistä asemista taaksepäin (countback), sitten numero.
// Tietokantahaara tuo yhteisen tulosmoduulin; tämä korvataan sillä, kun se on integraatiohaarassa.

/** Ampujan yhteistulos asemista; `tulokset` = { asemaNro: osumat }. Tyhjä asema ei ole nolla. */
export function yhteistulos(tulokset) {
  return Object.values(tulokset || {}).reduce((s, v) => s + (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : 0), 0);
}

export function asemiaAmmuttu(tulokset) {
  return Object.values(tulokset || {}).filter((v) => v !== '' && v !== null && v !== undefined).length;
}

function luku(v) {
  return v === '' || v === null || v === undefined ? -1 : Number(v);
}

/**
 * Sijoittaa ampujat. `asemat` = asemanumerot järjestyksessä.
 * @param {Array<{id, numero, sarja, tulokset, ratko1?, ratko2?, peruttu?}>} ampujat
 * @returns {Array<{...ampuja, yhteensa, sija, tasan: boolean}>}
 */
export function sijoita(ampujat, asemat) {
  const mukana = ampujat.filter((a) => !a.peruttu).map((a) => ({ ...a, yhteensa: yhteistulos(a.tulokset) }));
  const takaperin = asemat.slice().reverse();
  mukana.sort((a, b) => b.yhteensa - a.yhteensa
    || luku(b.ratko1) - luku(a.ratko1)
    || luku(b.ratko2) - luku(a.ratko2)
    || takaperin.reduce((ero, nro) => ero || (luku(b.tulokset?.[nro]) - luku(a.tulokset?.[nro])), 0)
    || (a.numero || 0) - (b.numero || 0));
  const avain = (a) => `${a.yhteensa}|${luku(a.ratko1)}|${luku(a.ratko2)}`;
  const maarat = new Map();
  for (const a of mukana) maarat.set(avain(a), (maarat.get(avain(a)) || 0) + 1);
  let edellinen = null;
  let sija = 0;
  return mukana.map((a, i) => {
    if (avain(a) !== edellinen) sija = i + 1;
    edellinen = avain(a);
    return { ...a, sija, tasan: maarat.get(avain(a)) > 1 };
  });
}

/**
 * Tasatulokset, jotka pitää ratkoa: sarjoittain ja yhteisesti ne ryhmät, joiden sija on palkintosijoilla
 * (RATKO_PALKINTO_SIJA, oletus 3) ja joissa on useampi ampuja samalla sijalla.
 * @returns {Array<{ sarja: string, sija: number, ampujat: Array }>}
 */
export function ratkottavat(ampujat, asemat, { palkintoSija = 3, sarjat = null, yhteinen = false } = {}) {
  const ryhmat = [];
  const kasittele = (nimi, joukko) => {
    const sijat = sijoita(joukko, asemat);
    const sijoittain = new Map();
    for (const a of sijat) {
      if (a.sija > palkintoSija || !a.tasan) continue;
      if (!sijoittain.has(a.sija)) sijoittain.set(a.sija, []);
      sijoittain.get(a.sija).push(a);
    }
    for (const [sija, lista] of sijoittain) ryhmat.push({ sarja: nimi, sija, ampujat: lista });
  };
  const kaikkiSarjat = sarjat || [...new Set(ampujat.map((a) => a.sarja).filter(Boolean))].sort();
  for (const s of kaikkiSarjat) kasittele(s, ampujat.filter((a) => a.sarja === s));
  if (yhteinen) kasittele('Yhteinen', ampujat);
  return ryhmat;
}
