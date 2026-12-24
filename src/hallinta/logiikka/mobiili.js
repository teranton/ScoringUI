// src/hallinta/logiikka/mobiili.js
// Kilpailutoimiston mobiilikirjaus (ScoringLib Mobiilikirjaus.js ja PoistetutKiekot.js): mille kohteille koodit
// annetaan, laitteiden tilat, vaihto-PIN-koodien lista ja poistettujen kiekkojen arvo. Koodit ja PIN-koodit
// allekirjoittaa palvelin (KIRJAUS_SALAISUUS), joten tämä tiedosto vain kokoaa ja selittää ne.

import { jasennaPoistetut } from '../../kirjaus/poistetut.js';

export const MAKS_PIN_VIRHEET = 10; // sama kuin api/_lib/kirjausHaltija.js

export function compakRyhmittain(kisa) {
  return kisa.kilpailu.tyyppi === 'COMPAK' && String(kisa.kilpailu.asetukset?.AIKATAULU_MALLI || '').toUpperCase() === 'GROUPS';
}

/** Kirjataanko ratoja (Compak-laite tai layoutpuhelin) vai ryhmiä (Sporting / FITASC / ESP). */
export function kirjaustapa(kisa) {
  const t = kisa.kilpailu.tyyppi;
  if (t === 'COMPAK') return compakRyhmittain(kisa) ? 'layout' : 'rata';
  if (['SPORTING', 'FITASC', 'ESP'].includes(t)) return 'ryhma';
  return null;
}

/**
 * Compak ryhmittäin: layoutin rata (0..) kuten api/_lib/kirjausRyhma.js layoutienRadat ja ScoringLibin
 * Mobiilikirjaus.layoutienRadat (pidä samana). Palauttaa { [layoutin nro]: rata }.
 */
export function layoutienRadat(maara, layoutPaiva, rinnakkain) {
  const k = Number.parseInt(layoutPaiva, 10);
  const paivat = k >= 1 && k < maara ? [k, maara - k] : [maara];
  const r = Number.parseInt(rinnakkain, 10);
  const radat = {};
  let nro = 1;
  for (const kpl of paivat) {
    const m = r > 0 && r < kpl ? r : kpl;
    for (let p = 0; p < kpl; p++) radat[nro++] = p % m;
  }
  return radat;
}

// Nimi näytetään numeron rinnalla vain, jos se on muu kuin "Rata N" / "Layout N".
const omaNimi = (l) => l.nimi && !new RegExp(`^(rata|layout)\\s*${l.nro}$`, 'i').test(String(l.nimi).trim());

/**
 * Kohteet, joilla on laite tai puhelin, PIN ja paperitila: [{ kohde, nro, otsikko, ampujia? }].
 * kohde on 'rata:N' (Compak-linja), 'layout:N' (Compak ryhmittäin) tai 'ryhma:N'.
 */
export function kirjausKohteet(kisa) {
  const tapa = kirjaustapa(kisa);
  if (tapa === 'rata' || tapa === 'layout') {
    return [...kisa.layoutit].sort((a, b) => a.nro - b.nro).map((l) => ({
      kohde: `${tapa}:${l.nro}`, nro: l.nro, otsikko: `${tapa === 'rata' ? 'Rata' : 'Layout'} ${l.nro}${omaNimi(l) ? ` (${l.nimi})` : ''}`
    }));
  }
  if (tapa === 'ryhma') {
    const ampujia = new Map();
    for (const o of kisa.osallistujat) {
      if (o.peruttu || !(o.ryhma > 0)) continue;
      ampujia.set(o.ryhma, (ampujia.get(o.ryhma) || 0) + 1);
    }
    return [...ampujia].sort((a, b) => a[0] - b[0]).map(([nro, n]) => ({ kohde: `ryhma:${nro}`, nro, otsikko: `Ryhmä ${nro}`, ampujia: n }));
  }
  return [];
}

/**
 * Kohteet, joille annetaan QR-koodi. Compak ryhmittäin saa yhden koodin per rata (radan ensimmäinen layout), koska
 * puhelin jatkaa itse saman radan seuraavalle layoutille (Mobiilikirjaus.ratojenKoodit).
 */
export function koodiKohteet(kisa) {
  const kohteet = kirjausKohteet(kisa);
  if (kirjaustapa(kisa) !== 'layout') return kohteet.map((k) => ({ ...k, nimet: [k.otsikko] }));
  const a = kisa.kilpailu.asetukset || {};
  const radat = layoutienRadat(kohteet.length, a['LAYOUT/PÄIVÄ'], a.RATOJA_RINNAKKAIN);
  const tulos = [];
  for (const k of kohteet) {
    const rata = radat[k.nro] || 0;
    let r = tulos.find((x) => x.rata === rata);
    if (!r) tulos.push(r = { ...k, rata, otsikko: `Rata ${rata + 1}`, nimet: [] });
    r.nimet.push(k.otsikko);
  }
  return tulos.sort((x, y) => x.rata - y.rata);
}

/** Laitteen tila listalle: { luokka: 'vapaa'|'kaytossa'|'luovutettu'|'valmis'|'paperilla'|'lukittu', teksti }. */
export function laitteenTila(laite, kohde) {
  if (laite?.paperilla) return { luokka: 'paperilla', teksti: `Paperilla ${laite.paperilla}` };
  if (!laite || (!laite.laite && !(laite.sukupolvi > 0) && !laite.kortteja)) return { luokka: 'vapaa', teksti: 'Ei avattu: koodi on vapaa' };
  const kortit = laite.kortteja ? ` · ${laite.valmiita || 0}/${Math.max(laite.kortteja, kohde?.ampujia || 0)} korttia valmiina` : '';
  const viimeksi = laite.viimeksi ? ` · viimeksi ${laite.viimeksi}` : '';
  if (laite.kortteja && laite.valmiita >= Math.max(laite.kortteja, kohde?.ampujia || 0)) return { luokka: 'valmis', teksti: `Valmis${kortit}${viimeksi}` };
  if (laite.pinVirheet >= MAKS_PIN_VIRHEET) return { luokka: 'lukittu', teksti: `Vaihto lukittu väärien PIN-koodien takia: ${laite.nimi || 'laite'}${kortit}` };
  if (laite.laite) return { luokka: 'kaytossa', teksti: `${laite.nimi || 'Laite'}${laite.otettu ? `, otettu ${laite.otettu}` : ''}${kortit}${viimeksi}` };
  return { luokka: 'luovutettu', teksti: `Luovutettu: seuraava laite voi ottaa koodilla ilman PIN-koodia${kortit}${viimeksi}` };
}

/** Poistetut kiekot listana [{ sarake, kiekko }] KISANSPEKSIT-arvosta. */
export function poistetutListana(arvo) {
  return Object.entries(jasennaPoistetut(arvo)).flatMap(([s, kiekot]) => kiekot.map((k) => ({ sarake: Number(s), kiekko: k })))
    .sort((a, b) => a.sarake - b.sarake || a.kiekko - b.kiekko);
}

/** Lista takaisin arvoksi "3/12, 7/4" (sama muoto kuin ScoringLib kirjoittaa). */
export function poistetutArvoksi(lista) {
  return [...lista].sort((a, b) => a.sarake - b.sarake || a.kiekko - b.kiekko).map((p) => `${p.sarake}/${p.kiekko}`).join(', ');
}

/**
 * Tarkistaa poistettavan kiekon: tulossarake on Compakissa layout (kiekot 1..25), ryhmäkortilla asema k (kiekot
 * 1..aseman maksimi). Palauttaa virhetekstin tai ''.
 */
export function poistonVirhe(kisa, { sarake, kiekko }) {
  const s = Number(sarake);
  const k = Number(kiekko);
  if (!Number.isInteger(s) || !Number.isInteger(k) || s < 1 || k < 1) return 'Anna asema (tai rata) ja kiekon numero.';
  const asema = kisa.asemat.find((a) => a.nro === s);
  if (!asema) return kisa.kilpailu.tyyppi === 'COMPAK' ? `Rataa ${s} ei ole.` : `Asemaa ${s} ei ole.`;
  if (k > asema.maks) return `Asemalla ${s} on ${asema.maks} kiekkoa.`;
  if (poistetutListana(kisa.kilpailu.asetukset?.POISTETUT_KIEKOT).some((p) => p.sarake === s && p.kiekko === k)) return 'Kiekko on jo poistettu.';
  return '';
}
