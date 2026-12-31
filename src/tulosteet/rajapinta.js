// Neon-rajapinnan kilpailumalli (GET /api/hallinta?toiminto=kisa, db/API.md) tulostedataksi (malli.js).
// Tulokset lasketaan samalla laskeTulokset-funktiolla kuin julkinen Tulokset Y.
import { aikataulunKorostukset } from '../utils/aikataulunKorostukset.js';
import { laskeTulokset, onVapaaPaikka } from '../tietokanta/tuloslaskenta.js';
import { omaMateriaali } from '../utils/omatMateriaalit.js';

const teksti = (v) => String(v ?? '').trim();
const luku = (v) => {
  const n = Number(v);
  return v === null || v === undefined || v === '' || !Number.isFinite(n) ? null : n;
};

// Asetuksen totuusarvo kuten ScoringLibin Speksit.totuus (TRUE, KYLLÄ, ON, 1, X, ✓).
export function totuus(arvo, oletus = false) {
  if (arvo === null || arvo === undefined || arvo === '') return oletus;
  if (typeof arvo === 'boolean') return arvo;
  return ['TRUE', 'KYLLÄ', 'KYLLA', 'ON', '1', 'X', 'K', 'Y', 'YES', '✓', 'TOSI'].includes(teksti(arvo).toUpperCase());
}

export function lista(arvo) {
  if (Array.isArray(arvo)) return arvo.map(teksti).filter(Boolean);
  return teksti(arvo).split(/[,;]/).map((s) => s.trim()).filter(Boolean);
}

// Layoutin päivä (1, 2 …) päivämääräksi kisan alusta; ilman alkua päivän numero tekstinä.
export function paivanPvm(alku, paiva) {
  const n = luku(paiva) || 1;
  const m = teksti(alku).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(n);
  const pvm = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n - 1));
  return pvm.toISOString().slice(0, 10);
}

// Driven logot haetaan kuten julkisella sivulla /api/logoProxy:n kautta (Driven kuvat eivät näy suoraan <img>:nä);
// hallinnassa ladattu tiedosto (/api/logoProxy?materiaali=…) ja muut https-osoitteet sellaisinaan.
export function logonOsoite(url) {
  const oma = omaMateriaali(url);
  if (oma) return oma;
  let osoite;
  try {
    osoite = new URL(teksti(url));
  } catch {
    return null;
  }
  if (osoite.protocol !== 'https:' && osoite.protocol !== 'http:') return null;
  return /(^|\.)(drive|docs)\.google\.com$|(^|\.)googleusercontent\.com$/.test(osoite.hostname)
    ? `/api/logoProxy?url=${encodeURIComponent(osoite.toString())}`
    : osoite.toString();
}

// FITASCin RATAn_OHJELMA on asemien ohjelmat pilkuilla (4S+2D, 4S+1D, …); Compakin SSSD koskee koko rataa.
const asemienOhjelmat = (ohjelma) => (teksti(ohjelma).includes('+') ? teksti(ohjelma).split(',').map((s) => s.trim()) : []);

// Luokkakilpailu (A–F), sama sääntö kuin src/utils/openSarja.js onkoLuokkakisa. Ei tuoda sieltä, koska yhteinen moduuli
// julkisen sovelluksen kanssa muuttaa Viten pakettijakoa ja kasvattaa julkisia sivuja.
function onkoLuokkakisa(sarjat) {
  const tunnukset = (sarjat || []).map((s) => teksti(s).toUpperCase()).filter((s) => s && !/^\d*HG$/.test(s));
  return tunnukset.length > 0 && tunnukset.every((s) => /^[A-F](?![A-ZÄÖÅ])/.test(s));
}

function yhteinenSarja(asetus, sarjat) {
  const a = teksti(asetus).toUpperCase();
  if (a === 'EI' || a === 'FALSE') return null;
  if (a === 'OPEN' || a === 'Y (OPEN)') return 'Y (OPEN)';
  if (a === 'Y') return 'Y';
  return onkoLuokkakisa(sarjat) ? null : 'Y';
}

// Sija COUNTIFS-tapaan (kuten laskeTulokset): 1 + parempien määrä tuloksessa, sitten ratko 1 ja 2. Lasketaan
// uudelleen, koska tulostilalliset (DNF, DSQ …) jätetään pois palkintojaosta, eikä heidän paikkansa saa jäädä tyhjäksi.
function sijat(rivit) {
  const parempi = (m, r) => m.tulos > r.tulos || (m.tulos === r.tulos && (m.ratko1 > r.ratko1
    || (m.ratko1 === r.ratko1 && m.ratko2 > r.ratko2)));
  return new Map(rivit.map((r) => [r, 1 + rivit.filter((m) => m !== r && parempi(m, r)).length]));
}

// Rivin radat (layoutien summat tulosluetteloon): { [layoutin nro]: summa }, vain radat, joilla on tulos.
const radoittain = (r, sarakkeet, layoutAsemalle) => {
  const summat = {};
  sarakkeet.forEach((nro, i) => {
    const arvo = r.asemat?.[i];
    if (arvo == null) return;
    const l = layoutAsemalle.get(Number(nro)) ?? Number(nro);
    summat[l] = (summat[l] || 0) + arvo;
  });
  return summat;
};
const yksilo = (r, sija, radat = {}) => ({
  sija, nro: r.numero, nimi: r.nimi, sarja: r.sarja, seura: r.seura, tulos: r.tulos, ratko1: r.ratko1Arvo ?? '', ratko2: r.ratko2Arvo ?? '', radat
});

export function tulostenSarjat(malli) {
  const asetukset = malli?.kilpailu?.asetukset || {};
  const { henkilot, joukkueet, sarakkeet } = laskeTulokset(malli || {});
  const layoutAsemalle = new Map((malli?.asemat || []).filter((a) => a.layout_nro != null).map((a) => [Number(a.nro), Number(a.layout_nro)]));
  const radatRivilla = new Map(henkilot.map((r) => [r, radoittain(r, sarakkeet || [], layoutAsemalle)]));
  const yksilo_ = (r, sija) => yksilo(r, sija, radatRivilla.get(r));
  const mukana = henkilot.filter((r) => !r.tulostila);
  const sarjanimet = [...new Set(mukana.map((r) => r.sarja))];
  const yhteinen = yhteinenSarja(asetukset.OPEN_SARJA, sarjanimet);
  const sarjat = [];
  const kokonaisSija = sijat(mukana);
  if (yhteinen && mukana.length) sarjat.push({ nimi: yhteinen, ampujat: mukana.map((r) => yksilo_(r, kokonaisSija.get(r))) });
  // Sarjaton ampuja on Y (PrizeModule), paitsi luokkakilpailussa; yhteisen sarjan rinnalla erillistä Y:tä ei palkita.
  const sarjanNimi = (r) => r.sarja || (yhteinen ? 'Y' : '');
  for (const nimi of [...new Set(mukana.map(sarjanNimi))].filter(Boolean)) {
    if (yhteinen && nimi.toUpperCase() === 'Y') continue;
    const rivit = mukana.filter((r) => sarjanNimi(r) === nimi);
    const sarjaSija = sijat(rivit);
    sarjat.push({ nimi, ampujat: rivit.map((r) => yksilo_(r, sarjaSija.get(r))) });
  }
  const paikat = luku(asetukset.HIGH_GUN) || 0;
  const highGun = paikat > 0 ? mukana.filter((r) => kokonaisSija.get(r) <= paikat).map((r) => yksilo_(r, kokonaisSija.get(r))) : [];
  const joukkueSarjat = new Map();
  for (const j of joukkueet) {
    const sarja = j.sarja || 'Y';
    if (!joukkueSarjat.has(sarja)) joukkueSarjat.set(sarja, []);
    joukkueSarjat.get(sarja).push({ sija: j.sija, nimi: j.nimi, tulos: j.tulos, jasenet: j.jasenet.map((r) => r.nimi) });
  }
  // Tulosluetteloon myös ampujat, joilla on tulostila (DNF, DSQ …): ilman sijaa, tila näkyy tuloksen paikalla.
  const tulostilat = henkilot.filter((r) => r.tulostila).map((r) => ({ ...yksilo_(r, ''), tulostila: r.tulostila }));
  return {
    sarjat,
    tulostilat,
    joukkueet: [...joukkueSarjat.entries()].map(([sarja, lista_]) => ({ sarja, joukkueet: lista_.filter((j) => j.tulos > 0) })),
    highGun
  };
}

export function sovitaKilpailumalli(malli) {
  const k = malli?.kilpailu || {};
  const asetukset = k.asetukset || {};
  const pvm = (paiva) => paivanPvm(k.alku, paiva);
  const asemat = (malli?.asemat || []).slice().sort((a, b) => a.nro - b.nro);
  const compak = teksti(k.tyyppi).toUpperCase() === 'COMPAK';
  const radat = (malli?.layoutit || []).slice().sort((a, b) => a.nro - b.nro).map((l) => {
    const ohjelmat = asemienOhjelmat(l.ohjelma);
    // Compakin layout on yksi tulossarake (25 kiekkoa); ryhmäkortille se jaetaan viiteen asemaan radan ohjelmalla.
    if (compak) {
      return {
        nro: l.nro, nimi: teksti(l.nimi) || `Rata ${l.nro}`, paiva: pvm(l.paiva), ohjelma: teksti(l.ohjelma),
        asemat: Array.from({ length: 5 }, (_, i) => ({ nro: i + 1, kiekot: 5, ohjelma: teksti(l.ohjelma) }))
      };
    }
    return {
      nro: l.nro,
      nimi: teksti(l.nimi) || `Layout ${l.nro}`,
      paiva: pvm(l.paiva),
      ohjelma: ohjelmat.length ? '' : teksti(l.ohjelma),
      asemat: asemat.filter((a) => Number(a.layout_nro) === Number(l.nro))
        .map((a, i) => ({ nro: a.nro, kiekot: luku(a.maks) || 0, ohjelma: ohjelmat[i] || '' }))
    };
  });
  const osallistujat = (malli?.osallistujat || [])
    .filter((o) => !onVapaaPaikka(o.nimi))
    .map((o) => ({
      id: o.id, nro: o.numero, nimi: teksti(o.nimi), sarja: teksti(o.sarja), seura: teksti(o.seura),
      ryhma: o.ryhma, aloitusasema: o.aloitusasema, peruttu: o.tila === 'PERUTTU'
    }));
  const rivit = (malli?.aikataulu || []).slice()
    .sort((a, b) => (luku(a.paiva) || 1) - (luku(b.paiva) || 1) || (luku(a.jarjestys) ?? 0) - (luku(b.jarjestys) ?? 0));
  const aikataulu = {};
  const ryhmaAikataulu = [];
  for (const r of rivit) {
    const ryhmanVuoro = luku(r.ryhma) != null && luku(r.numero) == null && !r.tauko;
    if (ryhmanVuoro) {
      ryhmaAikataulu.push({ ryhma: luku(r.ryhma), rata: r.layout_nro, paiva: pvm(r.paiva), aika: teksti(r.aika), asema: luku(r.aloitusasema) || 1 });
      continue;
    }
    if (r.layout_nro == null) continue;
    (aikataulu[r.layout_nro] ||= []).push(r.tauko
      ? { tauko: true, aika: teksti(r.aika), teksti: teksti(r.teksti) || 'TAUKO' }
      : { aika: teksti(r.aika), nro: r.numero, nimi: teksti(r.nimi), tuomari: Boolean(r.tuomari) });
  }
  return {
    kisa: {
      id: k.id, nimi: teksti(k.nimi), paikka: teksti(k.paikka), tyyppi: teksti(k.tyyppi).toUpperCase(),
      paivat: [...new Set([k.alku, k.loppu].map((p) => teksti(p).slice(0, 10)).filter(Boolean))],
      tila: teksti(asetukset.KILPAILUNSTATUS),
      jarjestaja: teksti(k.jarjestaja),
      logot: (malli?.materiaalit || []).filter((m) => m.tyyppi === 'LOGO')
        .sort((a, b) => (luku(a.jarjestys) ?? 0) - (luku(b.jarjestys) ?? 0)).map((m) => logonOsoite(m.url)).filter(Boolean)
    },
    radat,
    osallistujat,
    aikataulu,
    ryhmaAikataulu,
    asetukset: {
      tyhjanSymboli: teksti(asetukset['Tyhjän ruudun symboli']) || undefined,
      eiTuomaroivatSarjat: lista(asetukset['Ei tuomaroivat:']),
      bibTuomaroivat: totuus(asetukset['Bib tuomaroivat']),
      // Aikataulun korostukset kuten hallinnan Aikataulu-sivulla ja master-pohjan aikataulussa.
      korostukset: aikataulunKorostukset(asetukset),
      highGunPoisSarjoista: totuus(asetukset.HIGH_GUN_POIS_SARJOISTA, true)
    },
    tulokset: tulostenSarjat(malli)
  };
}
