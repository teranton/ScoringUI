// Tulosteiden malli: kilpailun tiedoista (tietokanta, ei Sheets) tulostettavat sivut. Puhtaita funktioita, testattu
// malli.test.js:ssä. Komponentit (CompakKortit.jsx ym.) vain piirtävät nämä.
//
// Tulostedata (lataus.js; Neon-rajapinnan muoto sovitetaan tähän yhdessä tiedostossa):
// {
//   kisa: { id, nimi, paikka, paivat: ['2027-05-15'], tyyppi: 'COMPAK' | 'SPORTING' | 'FITASC' | 'ESP', tila },
//   radat: [{ nro, nimi, paiva, ohjelma, asemat: [{ nro, kiekot, ohjelma }] }],   // layoutit järjestyksessä
//   osallistujat: [{ id, nro, nimi, sarja, seura, ryhma, aloitusasema, peruttu }],
//   aikataulu: { [radan nro]: [{ aika, nro, nimi } | { tauko: true, aika, teksti }] },   // Compak: radan jono
//   ryhmaAikataulu: [{ ryhma, rata, paiva, aika, asema }],   // Sporting, FITASC, ESP: ryhmän vuorot layouteilla
//   asetukset: { tyhjanSymboli, eiTuomaroivatSarjat: [], bibTuomaroivat, highGunPoisSarjoista },
//   tulokset: { sarjat: [{ nimi, ampujat: [{ sija, nimi, seura, tulos, ratko1, ratko2 }] }],
//               joukkueet: [{ sarja, joukkueet: [{ sija, nimi, tulos, jasenet: [] }] }],
//               highGun: [...] (HIGH_GUN-paikat, sija ≤ paikat) }
// }
import { ampujanKorostus } from '../utils/aikataulunKorostukset.js';

export const COMPAK_AMPUJIA_KORTILLA = 25;
export const COMPAK_KIEKKOJA = 25;
export const COMPAK_ASEMIA = 5;
export const TYHJAN_SYMBOLI = '//';
// ESP-ampujakortteja yhdellä A4-sivulla (2 × 3, kuten hyväksytty Slides-pohja).
export const AMPUJAKORTTEJA_SIVULLA = 6;
export const PALKINTOSIJOJA = 3;

const teksti = (v) => String(v ?? '').trim();

// Ammuntaohjelma kiekkoina: Compakin 'SSSD' (asemaa kohti, D = tuplat = 2 kiekkoa) tai FITASCin '4S+2D'.
// Palauttaa ['S', 'S', 'S', 'D', 'D'] tai [] tuntemattomalle.
export function ohjelmanKiekot(ohjelma) {
  const t = teksti(ohjelma).toUpperCase().replace(/\s+/g, '');
  if (!t) return [];
  if (/^[SD]+$/.test(t)) return [...t].flatMap((m) => (m === 'D' ? ['D', 'D'] : ['S']));
  const osat = t.split('+');
  const kiekot = [];
  for (const osa of osat) {
    const m = osa.match(/^(\d+)([SD])$/);
    if (!m) return [];
    for (let i = 0; i < Number(m[1]); i++) kiekot.push(...(m[2] === 'D' ? ['D', 'D'] : ['S']));
  }
  return kiekot;
}

// Compak-kortin kiekkomerkit (S/D) koko kierrokselle: radan ohjelma toistuu jokaisella viidellä asemalla.
// Tyhjä, jos ohjelma puuttuu tai ei ole 5 kiekkoa asemalla.
export function compakKiekkoMerkit(ohjelma) {
  const asema = ohjelmanKiekot(ohjelma);
  if (asema.length * COMPAK_ASEMIA !== COMPAK_KIEKKOJA) return [];
  return Array.from({ length: COMPAK_ASEMIA }, () => asema).flat();
}

const jaa = (lista, koko) => {
  const osat = [];
  for (let i = 0; i < lista.length; i += koko) osat.push(lista.slice(i, i + koko));
  return osat.length ? osat : [[]];
};

// Compak-kortit: jokaiselle radalle yksi 25 rivin kortti per 25 aikataulun riviä (TAUKO-rivit mukana kuten
// ScoringLibin Tuloskortit.lohkoja), vähintään yksi. Rivi on { aika, nro, nimi }, { tauko, teksti } tai null (tyhjä).
// Perutut (rivin peruttu tai osallistujan peruttu samalla lähtönumerolla) jäävät pois.
// radat: rajaa tulostettavat radat (numerot), oletuksena kaikki.
export function compakKortit(data, { radat = null } = {}) {
  const valitut = (data?.radat || []).filter((r) => !radat || radat.includes(r.nro));
  // Peruttu ampuja jää pois, vaikka aikataulun rivillä ei olisi peruttu-tietoa (peruutus on osallistujalla).
  const perutut = new Set((data?.osallistujat || []).filter((o) => o.peruttu).map((o) => teksti(o.nro)).filter(Boolean));
  return valitut.flatMap((rata) => {
    const jono = (data?.aikataulu?.[rata.nro] || []).filter((r) => r && !r.peruttu && !(r.nro != null && perutut.has(String(r.nro))));
    const osat = jaa(jono, COMPAK_AMPUJIA_KORTILLA);
    return osat.map((osa, i) => ({
      avain: `${rata.nro}-${i + 1}`,
      rata,
      kortti: i + 1,
      kortteja: osat.length,
      merkit: compakKiekkoMerkit(rata.ohjelma),
      rivit: Array.from({ length: COMPAK_AMPUJIA_KORTILLA }, (_, k) => osa[k] || null)
    }));
  });
}

// Ryhmät numerojärjestyksessä, ampujat lähtönumeron mukaan; perutut pois, ryhmättömät pois.
export function muodostaRyhmat(osallistujat) {
  const ryhmat = new Map();
  for (const o of osallistujat || []) {
    if (o.peruttu || !teksti(o.nimi)) continue;
    const ryhma = Number.parseInt(o.ryhma, 10);
    if (!Number.isFinite(ryhma)) continue;
    if (!ryhmat.has(ryhma)) ryhmat.set(ryhma, []);
    ryhmat.get(ryhma).push(o);
  }
  return [...ryhmat.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([ryhma, ampujat]) => ({ ryhma, ampujat: ampujat.sort((a, b) => (Number(a.nro) || 0) - (Number(b.nro) || 0)) }));
}

// Ampujat siirrettynä `siirto` paikkaa: 1..6 yhdellä siirrettynä on 2, 3, 4, 5, 6, 1 (ScoreCardFill.rotateShooters).
export function kierraAmpujat(ampujat, siirto) {
  const k = ampujat.length ? siirto % ampujat.length : 0;
  return ampujat.slice(k).concat(ampujat.slice(0, k));
}

const minuutit = (aika) => {
  const m = teksti(aika).match(/^(\d{1,2})[.:](\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};

// Ryhmän kierrokset: { [ryhmä]: { [radan nro]: monesko layout ryhmälle (0, 1, ...) } } ryhmäaikataulun päivän ja
// ajan mukaan. Ilman aikataulua tyhjä (ampujajärjestys ei kierrä).
export function ryhmienKierrokset(ryhmaAikataulu) {
  const vuorot = {};
  for (const v of ryhmaAikataulu || []) {
    const ryhma = Number.parseInt(v.ryhma, 10);
    if (!Number.isFinite(ryhma)) continue;
    (vuorot[ryhma] ||= []).push(v);
  }
  const kierrokset = {};
  for (const [ryhma, lista] of Object.entries(vuorot)) {
    kierrokset[ryhma] = {};
    lista
      .slice()
      .sort((a, b) => teksti(a.paiva).localeCompare(teksti(b.paiva)) || minuutit(a.aika) - minuutit(b.aika))
      .forEach((v, i) => { if (!(v.rata in kierrokset[ryhma])) kierrokset[ryhma][v.rata] = i; });
  }
  return kierrokset;
}

// Layoutin asemat sarakkeina: [{ nro, kiekot, alku, merkit }], alku = ensimmäisen kiekon indeksi kierroksella.
// FITASCin ohjelma (4S+2D) antaa kiekot, kun aseman kiekkomäärä puuttuu.
export function radanAsemat(rata) {
  let alku = 0;
  return (rata?.asemat || []).map((a) => {
    const merkit = ohjelmanKiekot(a.ohjelma);
    const kiekot = Number(a.kiekot) || merkit.length;
    const asema = { nro: a.nro, kiekot, alku, merkit: merkit.length === kiekot ? merkit : [] };
    alku += kiekot;
    return asema;
  });
}

export const radanKiekot = (rata) => radanAsemat(rata).reduce((s, a) => s + a.kiekot, 0);

// Ryhmäkorttien tulostusjärjestys (ScoreCardFill.planJobs): 'paiva' = päivä, ryhmä, layout; 'ryhma' = ryhmä,
// layout; 'layout' = layout, ryhmä. Ampujajärjestys kiertää yhden paikan jokaista ryhmän jo ampumaa layoutia kohti.
// Palauttaa [{ avain, ryhma, ampujat, rata, vuoro }], vuoro = ryhmäaikataulun rivi (aika, asema) jos on.
export function ryhmaKorttiTyot(data, { jarjestys = 'paiva', radat = null, ryhmat = null } = {}) {
  const layoutit = (data?.radat || []).filter((r) => !radat || radat.includes(r.nro));
  const paivat = [...new Set(layoutit.map((r) => teksti(r.paiva)))];
  const kierrokset = ryhmienKierrokset(data?.ryhmaAikataulu);
  const vuorot = new Map((data?.ryhmaAikataulu || []).map((v) => [`${Number.parseInt(v.ryhma, 10)}|${v.rata}`, v]));
  const tyot = [];
  for (const r of muodostaRyhmat(data?.osallistujat)) {
    if (ryhmat && !ryhmat.includes(r.ryhma)) continue;
    layoutit.forEach((rata, li) => {
      const siirto = kierrokset[r.ryhma]?.[rata.nro] || 0;
      tyot.push({
        avain: `${r.ryhma}-${rata.nro}`,
        ryhma: r.ryhma,
        ampujat: kierraAmpujat(r.ampujat, siirto),
        rata,
        vuoro: vuorot.get(`${r.ryhma}|${rata.nro}`) || null,
        jarjestysAvain: jarjestys === 'layout' ? [li, r.ryhma]
          : jarjestys === 'ryhma' ? [r.ryhma, li]
            : [paivat.indexOf(teksti(rata.paiva)), r.ryhma, li]
      });
    });
  }
  return tyot
    .sort((a, b) => {
      for (let i = 0; i < a.jarjestysAvain.length; i++) {
        if (a.jarjestysAvain[i] !== b.jarjestysAvain[i]) return a.jarjestysAvain[i] - b.jarjestysAvain[i];
      }
      return 0;
    })
    .map((tyo) => {
      const { jarjestysAvain, ...ilman } = tyo;
      void jarjestysAvain;
      return ilman;
    });
}

// ESP-ampujakortit: ryhmän layoutin sivu, enintään 6 korttia sivulla (isompi ryhmä jatkuu seuraavalle sivulle).
// Kortin rivit = layoutin asemat, ruutuja aseman suurimman kiekkomäärän verran.
export function ampujaKorttiSivut(data, valinnat = {}) {
  return ryhmaKorttiTyot(data, valinnat).flatMap((tyo) => {
    const osat = jaa(tyo.ampujat, AMPUJAKORTTEJA_SIVULLA);
    return osat.map((ampujat, i) => ({ ...tyo, avain: `${tyo.avain}-${i + 1}`, ampujat, sivu: i + 1, sivuja: osat.length }));
  });
}

export const ruutujaAsemalla = (rata) => Math.max(1, ...radanAsemat(rata).map((a) => a.kiekot));

// Numerolaput lähtönumeron mukaan. Punainen palkki (BibModule RED_BAR): Bib tuomaroivat päällä ja ampujan sarja
// on Ei tuomaroivat -sarjoissa. sarjat: rajaa sarjat, nrot: rajaa lähtönumerot.
export function numerolaput(data, { sarjat = null, nrot = null } = {}) {
  const eiTuomaroivat = new Set((data?.asetukset?.eiTuomaroivatSarjat || []).map((s) => teksti(s).toUpperCase()));
  const palkki = Boolean(data?.asetukset?.bibTuomaroivat);
  return (data?.osallistujat || [])
    .filter((o) => !o.peruttu && teksti(o.nimi) && teksti(o.nro))
    .filter((o) => !sarjat || sarjat.includes(teksti(o.sarja)))
    .filter((o) => !nrot || nrot.includes(Number(o.nro)))
    .sort((a, b) => (Number(a.nro) || 0) - (Number(b.nro) || 0))
    .map((o) => ({
      avain: o.id ?? o.nro,
      nro: teksti(o.nro),
      nimi: teksti(o.nimi),
      sarja: teksti(o.sarja),
      seura: teksti(o.seura),
      punainenPalkki: palkki && eiTuomaroivat.has(teksti(o.sarja).toUpperCase())
    }));
}

// Lähtönumerovalinta tekstinä: '1-20, 25' → [1..20, 25]; tyhjä → null (kaikki).
export function parsiNumerot(teksti_) {
  const t = teksti(teksti_);
  if (!t) return null;
  const nrot = [];
  for (const osa of t.split(/[,;\s]+/).filter(Boolean)) {
    const m = osa.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) continue;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let n = Math.min(a, b); n <= Math.max(a, b); n++) nrot.push(n);
  }
  return nrot.length ? nrot : null;
}

// Palkintojaon järjestys kuten ScoringLibin PrizeModule: kiinteät sarjat ensin, muut aakkosjärjestyksessä.
const SARJAJARJESTYS = ['Y73', 'Y66', 'Y56', 'Y17', 'Y20', 'N', 'Y'];
const JOUKKUEJARJESTYS = ['Y20', 'Y56', 'N', 'Y'];

const jarjestaSarjoittain = (lista, kiintea, avain) => {
  const paikka = (s) => {
    const i = kiintea.indexOf(teksti(avain(s)).toUpperCase());
    return i < 0 ? kiintea.length : i;
  };
  return lista.slice().sort((a, b) => paikka(a) - paikka(b) || teksti(avain(a)).localeCompare(teksti(avain(b)), 'fi'));
};

export const sijaArvo = (rivi) => teksti(rivi?.sija) || teksti(rivi?.laskettuSija);
const sijaLuku = (rivi) => Number.parseInt(sijaArvo(rivi), 10);
// Yksilöllä pitää olla tulos (tyhjä tai 0 ei ole palkintopallilla, kuten PrizeModulessa ja ScoringUI:ssa).
const onTulos = (rivi) => rivi?.tulos === undefined || Number(rivi.tulos) > 0;
const palkitut = (rivit, raja = PALKINTOSIJOJA) => (rivit || []).filter((r) => {
  const sija = sijaLuku(r);
  return Number.isFinite(sija) && sija >= 1 && sija <= raja && onTulos(r);
}).sort((a, b) => sijaLuku(a) - sijaLuku(b));

// Sijoittaa uudelleen, kun osa ampujista on poistettu (High Gun -voittajat): alkuperäisen sijan järjestys säilyy,
// tasasijat (sama alkuperäinen sija) jakavat uuden sijan.
function sijoitaUudelleen(rivit) {
  const jarjestetyt = rivit
    .filter((r) => Number.isFinite(sijaLuku(r)) && onTulos(r))
    .sort((a, b) => sijaLuku(a) - sijaLuku(b));
  return jarjestetyt.map((r, i) => {
    let k = i;
    while (k > 0 && sijaLuku(jarjestetyt[k - 1]) === sijaLuku(r)) k--;
    return { ...r, sija: k + 1 };
  });
}

const ampujaAvain = (r) => `${teksti(r?.nimi)}|${teksti(r?.seura)}`;
const onYhteinenSarja = (nimi) => /^(Y( \(OPEN\))?|OPEN)$/i.test(teksti(nimi));

// Palkintojakolista PrizeModulen järjestyksessä: [{ otsikko, tyyppi: 'yksilo' | 'joukkue', rivit }].
// Ensin joukkueet (Y20, Y56, N, Y, sitten muut), sitten High Gun ja sarjat järjestyksessä Y73, Y66, Y56, Y17, Y20, N,
// Y (yhteinen sarja Y / Y (OPEN) Y:n paikalla), sitten muut aakkosjärjestyksessä. Tasasijat (sama sija) ovat kaikki
// mukana (ratkaisematon tasapeli palkintosijalla). Tulokset ovat valmiiksi sijoitettuja (sama laskenta kuin
// tulossivulla). highGunPoisSarjoista (HIGH_GUN_POIS_SARJOISTA, oletus päällä): High Gun -voittajat pois sarjojen
// palkintopalleilta ja seuraava nousee tilalle; yhteisestä sarjasta heitä ei poisteta, kuten PrizeModulessa.
export function palkintolista(tulokset, { highGunPoisSarjoista = true } = {}) {
  const osiot = [];
  for (const j of jarjestaSarjoittain(tulokset?.joukkueet || [], JOUKKUEJARJESTYS, (s) => s.sarja)) {
    const rivit = palkitut(j.joukkueet);
    if (rivit.length) osiot.push({ otsikko: `${teksti(j.sarja)} joukkue`, tyyppi: 'joukkue', rivit });
  }
  // High Gun -lista on jo rajattu HIGH_GUN-paikkoihin (voi olla yli 3, kuten PrizeModulen podiumOf(allRows, paikat)).
  const highGun = palkitut(tulokset?.highGun, Infinity);
  if (highGun.length) osiot.push({ otsikko: 'High Gun', tyyppi: 'yksilo', rivit: highGun });
  const poistettavat = highGunPoisSarjoista ? new Set(highGun.map(ampujaAvain)) : new Set();
  const sarjat = jarjestaSarjoittain(tulokset?.sarjat || [], SARJAJARJESTYS, (s) => (onYhteinenSarja(s.nimi) ? 'Y' : s.nimi));
  for (const s of sarjat) {
    const ampujat = !onYhteinenSarja(s.nimi) && poistettavat.size
      ? sijoitaUudelleen((s.ampujat || []).filter((a) => !poistettavat.has(ampujaAvain(a))))
      : s.ampujat;
    const rivit = palkitut(ampujat);
    if (rivit.length) osiot.push({ otsikko: teksti(s.nimi), tyyppi: 'yksilo', rivit });
  }
  return osiot;
}

// Päivämäärä suomeksi: '2027-05-15' → '15.5.2027'; muu teksti sellaisenaan.
export function suomiPaiva(paiva) {
  const m = teksti(paiva).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${Number(m[3])}.${Number(m[2])}.${m[1]}` : teksti(paiva);
}

// Lyhyt päivämääräväli numerolapun otsikkoon: '5-6.9.2026', '30.9.-1.10.2026', '5.9.2026'.
export function lyhytPaivavali(paivat) {
  const osat = (paivat || []).map((p) => teksti(p).match(/^(\d{4})-(\d{2})-(\d{2})/)).filter(Boolean)
    .map((m) => ({ v: Number(m[1]), k: Number(m[2]), p: Number(m[3]) }));
  if (!osat.length) return (paivat || []).map(teksti).filter(Boolean).join('-');
  const a = osat[0];
  const b = osat[osat.length - 1];
  if (a.v === b.v && a.k === b.k && a.p === b.p) return `${a.p}.${a.k}.${a.v}`;
  if (a.v === b.v && a.k === b.k) return `${a.p}-${b.p}.${b.k}.${b.v}`;
  if (a.v === b.v) return `${a.p}.${a.k}.-${b.p}.${b.k}.${b.v}`;
  return `${a.p}.${a.k}.${a.v}-${b.p}.${b.k}.${b.v}`;
}

// Numerolapun otsikko kuten Slides-lapuissa: 'ESP 200k 5-6.9.2026 - NoSA' (nimi, päivät, järjestäjä).
export function numerolapunOtsikko(kisa) {
  const nimi = teksti(kisa?.nimi);
  const paivat = lyhytPaivavali(kisa?.paivat);
  const jarjestaja = teksti(kisa?.jarjestaja);
  const alku = [nimi, nimi.includes(paivat) ? '' : paivat].filter(Boolean).join(' ');
  return jarjestaja && !nimi.includes(jarjestaja) ? `${alku} - ${jarjestaja}` : alku;
}

// Numerolapun logot: ensimmäinen vasempaan yläkulmaan, viidennestä alkaen toinen oikeaan yläkulmaan, loput
// (enintään 5) alariviin kuten mallilapussa.
export function numerolapunLogot(logot) {
  const lista = (logot || []).filter(Boolean);
  const [vasen = null, ...muut] = lista;
  const oikea = muut.length >= 4 ? muut.shift() : null;
  return { vasen, oikea, ala: muut.slice(0, 5) };
}

export function kisanPaivat(kisa) {
  const paivat = (kisa?.paivat || []).map(suomiPaiva).filter(Boolean);
  if (paivat.length <= 1) return paivat[0] || '';
  return `${paivat[0]} – ${paivat[paivat.length - 1]}`;
}

// Ryhmäkortille mahtuu A4-vaakasivulle enintään näin monta kiekkoa yhdelle riville (ScoreCardLayout.SQUAD_LIMITS).
export const RYHMAKORTIN_KIEKOT = 29;

// Oletuskortti kilpailutyypille: Compak = radan kortti (ryhmittäin ammuttu Compak, jolla on vain ryhmäaikataulu,
// saa ryhmäkortin), FITASC = ryhmäkortti, ESP = ampujakortti, Sporting = ryhmäkortti, jos jokaisen layoutin
// kierros mahtuu riville, muuten ampujakortti (asema per rivi).
export function oletusKortti(tyyppi, radat = [], { ryhmittain = false } = {}) {
  const t = teksti(tyyppi).toUpperCase();
  if (t === 'COMPAK') return ryhmittain ? 'ryhma' : 'compak';
  if (t === 'FITASC') return 'ryhma';
  if (t === 'ESP') return 'ampuja';
  return radat.every((r) => radanKiekot(r) <= RYHMAKORTIN_KIEKOT) ? 'ryhma' : 'ampuja';
}

// Ammuttiinko kisa ryhmittäin: ryhmäaikataulu on, radan ampujajonoja ei.
export const onRyhmittain = (data) => (data?.ryhmaAikataulu || []).length > 0
  && !Object.values(data?.aikataulu || {}).some((jono) => (jono || []).some((r) => r && !r.tauko));

// --- Aikataulu ja tulosluettelo (ilmoitustaululle) ---

const aikaMinuutteina = (aika) => {
  const m = teksti(aika).match(/^(\d{1,2})[:.](\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : Infinity;
};

/**
 * Aikataulu tulostettavaksi. Compak (radan jonot): { tyyppi: 'linja', paivat: [{ paiva, radat: [{ nro, nimi, rivit }] }] },
 * rivi { aika, nro, nimi, sarja, seura } tai { tauko, aika, teksti }; perutut jäävät pois kuten korteilta.
 * Ryhmäaikataulu: { tyyppi: 'ryhmat', paivat: [{ paiva, radat, ajat: [{ aika, solut: { [rata]: 'Ryhmä 1 · asema 2' } }] }],
 * ryhmat: [{ ryhma, ampujat }] }. Ei aikataulua: null.
 */
export function aikataulunTuloste(data) {
  const radat = data?.radat || [];
  const osallistujat = (data?.osallistujat || []).filter((o) => !o.peruttu);
  const nrolla = new Map(osallistujat.filter((o) => o.nro != null).map((o) => [String(o.nro), o]));
  const korostukset = data?.asetukset?.korostukset;
  const perututNrot = new Set((data?.osallistujat || []).filter((o) => o.peruttu && o.nro != null).map((o) => String(o.nro)));
  const paivaRadalle = new Map(radat.map((r) => [Number(r.nro), teksti(r.paiva)]));
  const nimiRadalle = new Map(radat.map((r) => [Number(r.nro), teksti(r.nimi) || `Rata ${r.nro}`]));
  const paivittain = (avaimet) => [...new Set(avaimet)].sort((a, b) => a.localeCompare(b));

  if (!onRyhmittain(data) && Object.values(data?.aikataulu || {}).some((jono) => (jono || []).length)) {
    const linjat = Object.entries(data.aikataulu).map(([nro, jono]) => ({
      nro: Number(nro),
      nimi: nimiRadalle.get(Number(nro)) || `Rata ${nro}`,
      paiva: paivaRadalle.get(Number(nro)) || '',
      // Vapaat ja perutut numerot näkyvät ilman nimeä: ampujat näkevät tyhjät paikat (linja voi edetä aikataulua nopeammin).
      rivit: (jono || []).filter(Boolean)
        .map((r) => {
          if (r.tauko) return { tauko: true, aika: teksti(r.aika), teksti: teksti(r.teksti) || 'TAUKO' };
          const nro = r.nro != null ? String(r.nro) : null;
          const o = nro ? nrolla.get(nro) : null;
          // Numero ilman (perumatonta) osallistujaa on vapaa, vaikka rivillä olisi vanha nimi (poistettu tai peruttu ampuja).
          const vapaa = r.peruttu || (nro && !o && (nrolla.size > 0 || perututNrot.has(nro)));
          if (vapaa) return { aika: teksti(r.aika), nro: r.nro ?? '', nimi: '', sarja: '', seura: '' };
          // Korostus kuten taulukon aikataulussa: aloitustuomari, sitten ei tuomaroiva sarja, sitten järjestävä seura.
          const k = ampujanKorostus(korostukset, o);
          const korostus = r.tuomari ? 'tuomari' : k.eiTuomaroiva ? 'ei-tuomaroiva' : k.jarjestava ? 'jarjestava' : '';
          return { aika: teksti(r.aika), nro: r.nro ?? '', nimi: teksti(r.nimi) || teksti(o?.nimi), sarja: teksti(o?.sarja), seura: teksti(o?.seura), ...(korostus ? { korostus } : {}) };
        })
    })).filter((l) => l.rivit.length).sort((a, b) => a.nro - b.nro);
    if (!linjat.length) return null;
    return {
      tyyppi: 'linja',
      paivat: paivittain(linjat.map((l) => l.paiva)).map((paiva) => ({ paiva, radat: linjat.filter((l) => l.paiva === paiva) }))
    };
  }

  const vuorot = data?.ryhmaAikataulu || [];
  if (!vuorot.length) return null;
  const paivat = paivittain(vuorot.map((v) => teksti(v.paiva))).map((paiva) => {
    const omat = vuorot.filter((v) => teksti(v.paiva) === paiva);
    const radatPaivalla = [...new Set(omat.map((v) => Number(v.rata)))].sort((a, b) => a - b)
      .map((nro) => ({ nro, nimi: nimiRadalle.get(nro) || `Layout ${nro}` }));
    const ajat = [...new Set(omat.map((v) => teksti(v.aika)))].sort((a, b) => aikaMinuutteina(a) - aikaMinuutteina(b))
      .map((aika) => {
        const solut = {};
        for (const v of omat.filter((x) => teksti(x.aika) === aika)) {
          const ryhma = `Ryhmä ${v.ryhma}${Number(v.asema) > 1 ? ` · asema ${v.asema}` : ''}`;
          solut[v.rata] = solut[v.rata] ? `${solut[v.rata]}, ${ryhma}` : ryhma;
        }
        return { aika, solut };
      });
    return { paiva, radat: radatPaivalla, ajat };
  });
  const ryhmaNumerot = [...new Set(osallistujat.map((o) => Number(o.ryhma)).filter((n) => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);
  const ryhmat = ryhmaNumerot.map((ryhma) => ({
    ryhma,
    ampujat: osallistujat.filter((o) => Number(o.ryhma) === ryhma).sort((a, b) => (a.nro ?? Infinity) - (b.nro ?? Infinity))
      .map((o) => ({ nro: o.nro ?? '', nimi: o.nimi, sarja: teksti(o.sarja), seura: teksti(o.seura) }))
  }));
  return { tyyppi: 'ryhmat', paivat, ryhmat };
}

/**
 * Tulosluettelo: yhteinen sarja (Y / Y (OPEN)) ensin, sitten sarjat palkintojaon järjestyksessä, joukkueet ja lopuksi
 * ampujat, joilla on tulostila (DNF, DSQ …). [{ otsikko, tyyppi: 'yksilo' | 'joukkue' | 'tila', yhteinen, rivit }].
 * Radat ovat layoutien summat (data.radat), tyhjä, jos tuloksissa ei ole ratakohtaisia summia (demo).
 */
export function tulosLuettelo(tulokset) {
  const osiot = [];
  const sarjat = jarjestaSarjoittain(tulokset?.sarjat || [], SARJAJARJESTYS, (s) => s.nimi);
  const yhteiset = sarjat.filter((s) => onYhteinenSarja(s.nimi));
  for (const s of [...yhteiset, ...sarjat.filter((x) => !yhteiset.includes(x))]) {
    if (!(s.ampujat || []).length) continue;
    osiot.push({ otsikko: teksti(s.nimi), tyyppi: 'yksilo', yhteinen: onYhteinenSarja(s.nimi), rivit: s.ampujat });
  }
  for (const j of jarjestaSarjoittain(tulokset?.joukkueet || [], JOUKKUEJARJESTYS, (x) => x.sarja)) {
    if ((j.joukkueet || []).length) osiot.push({ otsikko: `${teksti(j.sarja)} joukkue`, tyyppi: 'joukkue', rivit: j.joukkueet });
  }
  if ((tulokset?.tulostilat || []).length) osiot.push({ otsikko: 'Ei tulosta', tyyppi: 'tila', yhteinen: true, rivit: tulokset.tulostilat });
  return osiot;
}

// Compak-linja jaetaan valmiiksi sivuiksi (4 rataa rinnakkain, kiinteä rivimäärä): selain ei pilko ruudukkoa
// sivuille samalla tavalla (Firefox siirsi koko ruudukon toiselle sivulle ja jätti ensimmäisen tyhjäksi).
// Jatkosivuilla ei ole otsikkoa eikä ratojen nimiä (sivut nidotaan ilmoitustaululle allekkain), joten niille mahtuu enemmän.
const LINJAN_RIVIT_SIVULLA = { vaaka: [22, 27], pysty: [34, 41] };

export function linjanSivut(paivat, vaaka) {
  const [ensimmainen, jatko] = LINJAN_RIVIT_SIVULLA[vaaka ? 'vaaka' : 'pysty'];
  const sivut = [];
  for (const p of paivat || []) {
    for (let r = 0; r < p.radat.length; r += 4) {
      const radat = p.radat.slice(r, r + 4);
      const pisin = Math.max(1, ...radat.map((rata) => rata.rivit.length));
      for (let alku = 0; alku < pisin;) {
        const maara = alku === 0 ? ensimmainen : jatko;
        sivut.push({ paiva: p.paiva, jatkuu: alku > 0, radat: radat.map((rata) => ({ ...rata, rivit: rata.rivit.slice(alku, alku + maara) })) });
        alku += maara;
      }
    }
  }
  return sivut;
}
