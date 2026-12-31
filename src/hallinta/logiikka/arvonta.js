// src/hallinta/logiikka/arvonta.js
// Ampujien arvonta (ScoringLib Distributor.js, "Compak arvonta"): ei-tuomaroivat sarjat levitetään tasaisesti
// koko listalle (runko), muut täyttävät välit, ja saman seuran ampujat erotetaan vierekkäisiltä paikoilta.
// Satunnaisuus tulee siemenestä, joten arvonnan voi toistaa ja testata.

const VAIHTO_ETAISYYS = 15;
const RUNGON_SIIRTO = 2;

/** Mulberry32: pieni toistettava satunnaislukugeneraattori. */
export function satunnainen(siemen) {
  let a = siemen >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sekoita(lista, rnd) {
  for (let i = lista.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [lista[i], lista[j]] = [lista[j], lista[i]];
  }
}

/** Sarjat lomitetaan: suurin sarja ensin tasavälein, seuraavat jäljelle jääviin väleihin. */
function lomitettu(laatikot, rnd) {
  const yhteensa = Object.values(laatikot).reduce((s, l) => s + l.length, 0);
  const ketju = new Array(yhteensa).fill(null);
  Object.keys(laatikot).sort((a, b) => laatikot[b].length - laatikot[a].length || a.localeCompare(b)).forEach((avain) => {
    const ryhma = laatikot[avain];
    sekoita(ryhma, rnd);
    const tyhjat = [];
    ketju.forEach((v, i) => { if (v === null) tyhjat.push(i); });
    const vali = tyhjat.length / ryhma.length;
    ryhma.forEach((p, i) => { ketju[tyhjat[Math.floor(i * vali)]] = p; });
  });
  return ketju;
}

// ScoringLibin versio tarkisti lisäksi ryhmien saumat, mutta samalla ehdolla kuin vierekkäiset, joten pelkkä
// vierustarkistus riittää. Tyhjä seura ei ole ristiriita.
function seurasuojaus(lista) {
  for (let i = 1; i < lista.length; i++) {
    if (!lista[i].seura || lista[i].seura !== lista[i - 1].seura) continue;
    for (let j = i + 1; j < Math.min(i + VAIHTO_ETAISYYS, lista.length); j++) {
      if (lista[j].seura !== lista[i - 1].seura && lista[j].sarja === lista[i].sarja) {
        [lista[i], lista[j]] = [lista[j], lista[i]];
        break;
      }
    }
  }
  return lista;
}

/**
 * Arpoo ampujien järjestyksen.
 * @param {Array<{id, sarja, seura}>} ampujat
 * @param {{ eiTuomaroivat?: string[], siemen?: number }} asetukset
 *   eiTuomaroivat = KISANSPEKSIT "Ei tuomaroivat:" -sarjat, jotka levitetään tasaisesti rungoksi (taulukon refereeCats),
 *   jotta ne eivät kasaudu samoihin ryhmiin.
 * @returns {Array} ampujat uudessa järjestyksessä (uusi taulukko, alkiot samat)
 */
export function arvoJarjestys(ampujat, { eiTuomaroivat = [], siemen = Date.now() } = {}) {
  const rnd = satunnainen(siemen);
  const kriittiset = {};
  const muut = {};
  for (const p of ampujat) {
    const laatikko = eiTuomaroivat.includes(p.sarja) ? kriittiset : muut;
    (laatikko[p.sarja] ||= []).push(p);
  }
  const runko = lomitettu(kriittiset, rnd);
  const tayte = lomitettu(muut, rnd);
  const n = ampujat.length;
  const tulos = new Array(n).fill(null);
  if (runko.length) {
    const vali = n / runko.length;
    runko.forEach((p, i) => {
      let k = (Math.floor(i * vali) + RUNGON_SIIRTO) % n;
      while (tulos[k] !== null) k = (k + 1) % n;
      tulos[k] = p;
    });
  }
  for (const p of tayte) tulos[tulos.indexOf(null)] = p;
  return seurasuojaus(tulos);
}

/** Vierekkäiset saman seuran ampujat arvonnan jälkeen (tarkistukseen ja näyttöön). */
export function seuraParit(jarjestys) {
  const parit = [];
  for (let i = 1; i < jarjestys.length; i++) {
    if (jarjestys[i].seura && jarjestys[i].seura === jarjestys[i - 1].seura) parit.push(i);
  }
  return parit;
}

/** Ryhmät järjestyksestä: ryhmä n = ampujat (n-1)*koko .. n*koko-1 (taulukon ROUNDUP(nro/koko)). */
export function jaaRyhmiin(jarjestys, koko) {
  const k = Math.max(1, koko || 6);
  return jarjestys.map((p, i) => ({ ...p, numero: i + 1, ryhma: Math.floor(i / k) + 1 }));
}

/** Ryhmäkoko asetuksista (AIKATAULURYHMAKOKO 5 tai 6; INLINE ja tyhjä = 6 kuten taulukon ROUNDUP(nro/6)). */
export function ryhmaKoko(asetukset) {
  const k = parseInt(asetukset?.AIKATAULURYHMAKOKO, 10);
  return k === 5 || k === 6 ? k : 6;
}
