// src/hallinta/logiikka/finaali.js
// Pudotuspelifinaali (korvaa ScoringLibin 🥇 Finaali -valikon, Finaali.js): kaavion luonti sarjan N parhaasta ja
// seuraavien kierrosten täyttö ratkenneista otteluista. Samat säännöt kuin Finaali.js:ssä, mutta otteluina
// (finaali_ottelu-rivit) eikä välilehden soluina. Pidä samoina, kunnes taulukkoversio poistuu.

import { laskeTulokset } from '../../tietokanta/tuloslaskenta.js';
import { tulosData } from './tulokset.js';

export const KOOT = [2, 4, 8, 16];
export const PRONSSI = 'Pronssiottelu';
export const KAIKKI = 'KAIKKI';

/** Kierroksen nimi otteluiden määrästä. */
export function kierroksenNimi(otteluita) {
  return { 1: 'Finaali', 2: 'Välierä', 4: 'Puolivälierä', 8: 'Neljännesvälierä' }[otteluita] || `${otteluita * 2} parasta`;
}

const onPronssi = (kierros) => /^(pronssi|bronze)/i.test(String(kierros || '').trim());

/**
 * Sarjan ampujat tulosjärjestyksessä (ratkot mukana): [{ id, nimi, tulos, ratko1, ratko2 }]. KAIKKI = sarjasta riippumatta.
 */
export function sarjanAmpujat(kisa, sarja) {
  const { henkilot } = laskeTulokset(tulosData(kisa));
  const kaikki = String(sarja).toUpperCase() === KAIKKI;
  return henkilot
    .filter((r) => !r.tulostila && (kaikki || r.sarja.toUpperCase() === String(sarja).toUpperCase()))
    .map((r) => ({ id: r.id, nimi: r.nimi, tulos: r.tulos, ratko1: r.ratko1Arvo, ratko2: r.ratko2Arvo }));
}

/** Ratkaisemattomat tasatulokset N parhaan joukossa ja rajalla: [[sija, sija]] (sama tulos ja samat ratkot). */
export function tasatulokset(ampujat, koko) {
  const tasan = [];
  for (let i = 0; i < Math.min(koko, ampujat.length - 1); i++) {
    const a = ampujat[i];
    const b = ampujat[i + 1];
    if (a.tulos != null && a.tulos === b.tulos && (a.ratko1 ?? null) === (b.ratko1 ?? null) && (a.ratko2 ?? null) === (b.ratko2 ?? null)) tasan.push([i + 1, i + 2]);
  }
  return tasan;
}

const tyhjaOttelu = (sarja, kierros, a, b) => ({
  sarja, kierros,
  siemenA: a?.sija ?? null, osallistujaA: a?.id ?? null, nimiA: a?.nimi || '', tulosA: null,
  siemenB: b?.sija ?? null, osallistujaB: b?.id ?? null, nimiB: b?.nimi || '', tulosB: null,
  voittaja: '', ratko: ''
});

/** Uuden kaavion ottelut: ensimmäinen kierros paras vastaan heikoin, myöhemmät kierrokset ja pronssi tyhjinä. */
export function kaavionOttelut(sarja, ampujat, koko) {
  if (!KOOT.includes(koko)) throw new Error('Finaaliin pääsee 2, 4, 8 tai 16 ampujaa.');
  if (ampujat.length < koko) throw new Error(`Sarjassa ${sarja} on vain ${ampujat.length} ampujaa.`);
  const siemenet = ampujat.slice(0, koko).map((a, i) => ({ sija: i + 1, id: a.id, nimi: a.nimi }));
  const ottelut = [];
  const ensimmainen = kierroksenNimi(koko / 2);
  for (let i = 0; i < koko / 2; i++) ottelut.push(tyhjaOttelu(sarja, ensimmainen, siemenet[i], siemenet[koko - 1 - i]));
  for (let otteluita = koko / 4; otteluita >= 1; otteluita /= 2) {
    if (otteluita === 1 && koko >= 4) ottelut.push(tyhjaOttelu(sarja, PRONSSI));
    for (let i = 0; i < otteluita; i++) ottelut.push(tyhjaOttelu(sarja, kierroksenNimi(otteluita)));
  }
  return ottelut.map((o, i) => ({ ...o, otteluNro: i + 1 }));
}

const luku = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));

/** Ottelun voittaja 'A' / 'B' tai null (kesken tai tasapeli ilman voittajamerkintää). */
export function voittaja(o) {
  const v = String(o.voittaja || '').trim();
  if (v.toUpperCase() === 'A' || v.toUpperCase() === 'B') return v.toUpperCase();
  if (v) {
    if (v.toLowerCase() === String(o.nimiA || '').toLowerCase()) return 'A';
    if (v.toLowerCase() === String(o.nimiB || '').toLowerCase()) return 'B';
  }
  const ta = luku(o.tulosA);
  const tb = luku(o.tulosB);
  if (ta === null || tb === null || ta === tb) return null;
  return ta > tb ? 'A' : 'B';
}

const onTulos = (o) => luku(o.tulosA) !== null || luku(o.tulosB) !== null || String(o.voittaja || '').trim() !== '';

/**
 * Täyttää sarjan seuraavat kierrokset ratkenneista otteluista (Finaali.paivita): voittajat jatkavat paras vastaan heikoin
 * siemenen mukaan (A = parempi siemen), välierien häviäjät pronssiotteluun. Ottelua, jossa on jo tulos muilla
 * ampujilla, ei muuteta. Palauttaa { ottelut, viestit, muuttui }.
 */
export function paivitaSarja(ottelut) {
  const uudet = ottelut.map((o) => ({ ...o }));
  const viestit = [];
  const sarja = uudet[0]?.sarja || '';
  const otsake = sarja ? `Sarja ${sarja}` : 'Finaali';
  const kierrokset = [];
  let pronssi = null;
  for (const o of uudet) {
    if (onPronssi(o.kierros)) { pronssi ||= o; continue; }
    let k = kierrokset.find((x) => x.nimi.toLowerCase() === String(o.kierros).toLowerCase());
    if (!k) { k = { nimi: o.kierros, ottelut: [] }; kierrokset.push(k); }
    k.ottelut.push(o);
  }
  const siemen = (a) => a.siemen ?? Infinity;
  const pelaaja = (o, puoli) => ({ siemen: o[`siemen${puoli}`], id: o[`osallistuja${puoli}`], nimi: o[`nimi${puoli}`] });
  let muuttui = false;
  const parinMuutos = (o, a, b) => {
    if (o.nimiA === a.nimi && o.nimiB === b.nimi) return () => {};
    if (onTulos(o)) {
      const kuka = o.nimiA || o.nimiB ? `eri ampujilla (${o.nimiA} – ${o.nimiB})` : 'ilman ampujia';
      viestit.push(`${otsake}, ${o.kierros}: ottelussa on jo tulos ${kuka}. Kierrosta ei päivitetty; tyhjennä ottelun tulokset, jos pari on väärä.`);
      return null;
    }
    return () => {
      Object.assign(o, { siemenA: a.siemen ?? null, osallistujaA: a.id ?? null, nimiA: a.nimi, siemenB: b.siemen ?? null, osallistujaB: b.id ?? null, nimiB: b.nimi });
      muuttui = true;
    };
  };
  for (let k = 0; k < kierrokset.length; k++) {
    const kierros = kierrokset[k];
    if (kierros.ottelut.some((o) => !o.nimiA || !o.nimiB)) break;
    const tulokset = kierros.ottelut.map((o) => ({ o, v: voittaja(o) }));
    const kesken = tulokset.filter((t) => !t.v);
    if (kesken.length) {
      const tasan = kesken.filter((t) => luku(t.o.tulosA) !== null && luku(t.o.tulosA) === luku(t.o.tulosB));
      if (tasan.length) viestit.push(`${otsake}, ${kierros.nimi}: tasapeli (${tasan.map((t) => `${t.o.nimiA} – ${t.o.nimiB}`).join(', ')}). Valitse ratkon voittaja.`);
      break;
    }
    if (k === kierrokset.length - 1) {
      if (tulokset.length === 1) viestit.push(`${otsake}: voittaja ${tulokset[0].v === 'A' ? tulokset[0].o.nimiA : tulokset[0].o.nimiB}.`);
      break;
    }
    const voittajat = tulokset.map((t) => pelaaja(t.o, t.v)).sort((p, q) => siemen(p) - siemen(q));
    const seuraava = kierrokset[k + 1];
    if (seuraava.ottelut.length * 2 !== voittajat.length) {
      viestit.push(`${otsake}: ${seuraava.nimi} -kierroksella pitäisi olla ${voittajat.length / 2} ottelua, on ${seuraava.ottelut.length}.`);
      break;
    }
    // Kierroksen parit (ja pronssi) kirjoitetaan yhdessä tai ei ollenkaan.
    const muutokset = seuraava.ottelut.map((o, i) => parinMuutos(o, voittajat[i], voittajat[voittajat.length - 1 - i]));
    if (seuraava.ottelut.length === 1 && pronssi && voittajat.length === 2) {
      const haviajat = tulokset.map((t) => pelaaja(t.o, t.v === 'A' ? 'B' : 'A')).sort((p, q) => siemen(p) - siemen(q));
      muutokset.push(parinMuutos(pronssi, haviajat[0], haviajat[1]));
    }
    if (muutokset.some((m) => m === null)) break;
    muutokset.forEach((m) => m());
  }
  return { ottelut: uudet, viestit, muuttui };
}
