// src/hallinta/logiikka/vienti.js
// Koko kilpailu Excel-tiedostoksi (varaventtiili: jos sovellus pettää tai siitä puuttuu jotain, järjestäjä voi
// jatkaa Excelissä tai Google Sheetsissä). Välilehdet seuraavat taulukon rakennetta: Osallistujat on pääsivun
// OSALLISTUJAT+TULOKSET (asemat 1..N ja TULOS-kaava), tulokset lasketaan samalla tulosmoduulilla kuin julkinen puoli.
//
// Roolit: tulossyöttö (kirjuri) saa saman kuin kisan näkymissä eli ei Sportti-ID:tä, huomioita, ilmoittautumisia
// eikä maksuja. Palvelin jättää ne jo pois kirjurin mallista; tämä suodattaa vielä itse, jotta mallivarasto ja
// välimuistissa oleva malli eivät vuoda niitä.

import { laskeTulokset } from '../../tietokanta/tuloslaskenta.js';
import { tulosData } from './tulokset.js';
import { saa } from './oikeudet.js';
import { KILPAILUTYYPIT } from './kilpailuTyypit.js';
import { MAKSUTAVAT, kassa } from './saapuminen.js';
import { sarakeKirjain } from './xlsx.js';
import { aikaleima } from './muotoilu.js';

const MAKSUTAPA = Object.fromEntries(MAKSUTAVAT.map((m) => [m.avain, m.nimi]));
const ROOLIN_NIMI = { omistaja: 'Omistaja', toimisto: 'Kilpailutoimisto', tulossyotto: 'Tulossyöttö' };

// Vain luvut ja pelkät desimaaliluvut tekstinä muuttuvat luvuiksi ("0x1A", " " ja "1e3" jäävät tekstiksi).
const luku = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = String(v ?? '').trim();
  if (t === '') return null;
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : t;
};
const teksti = (v) => (v === null || v === undefined ? '' : Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : v);
const kylla = (v) => (v ? 'kyllä' : '');

/** Mitä rooli saa viennissä. Pääkäyttäjä saa kaiken. */
export function vienninOikeudet(rooli, { paakayttaja = false } = {}) {
  return {
    yksityiset: saa(rooli, 'osallistujat', { paakayttaja }), // Sportti-ID, huom, lähde, ilmoittautumiset
    maksut: saa(rooli, 'saapuminen', { paakayttaja }),
    jasenet: saa(rooli, 'kayttajat', { paakayttaja })
  };
}

/**
 * Tulossyötön jonossa odottavat (lähettämättömät) tulokset kisan tuloksiin, jotta vienti näyttää saman kuin
 * syöttönäkymä. `odottavat` = tulosjono.odottavat(): [{ osallistujaId, asemaNro, osumat (null = poisto) }].
 */
export function lisaaOdottavat(kisa, odottavat = []) {
  if (!odottavat.length) return kisa;
  const tulokset = { ...(kisa.tulokset || {}) };
  for (const m of odottavat) {
    const avain = `${m.osallistujaId}:${m.asemaNro}`;
    if (m.osumat === null || m.osumat === undefined || m.osumat === '') delete tulokset[avain];
    else tulokset[avain] = { ...(tulokset[avain] || {}), osumat: m.osumat };
  }
  return { ...kisa, tulokset, lahettamattomia: odottavat.length };
}

function kilpailuLehti(kisa, rooli, aika) {
  const k = kisa.kilpailu;
  const rivit = [
    ['Nimi', k.nimi],
    ['Tyyppi', KILPAILUTYYPIT[k.tyyppi]?.nimi || k.tyyppi],
    ['Alku', k.alku || ''],
    ['Loppu', k.loppu || ''],
    ['Paikka', k.paikka || ''],
    ['Järjestäjä', k.jarjestaja || ''],
    ['Piilotettu', kylla(k.piilotettu)],
    ['Joukkuekilpailu', kylla(k.joukkuekisa)],
    ['Tunnus', k.id],
    ...(k.sheet_id && k.sheet_id !== k.id ? [['Taulukko', k.sheet_id]] : []),
    ['Viety', aikaleima(aika)],
    ['Viejän rooli', ROOLIN_NIMI[rooli] || rooli || ''],
    ...(kisa.lahettamattomia ? [['Lähettämättömiä tuloksia', `${kisa.lahettamattomia} (tämän selaimen jonosta, eivät vielä palvelimella)`]] : []),
    [],
    ['KISANSPEKSIT', ''],
    ...Object.entries(k.asetukset || {}).map(([avain, arvo]) => [avain, typeof arvo === 'boolean' || typeof arvo === 'number' ? arvo : String(teksti(arvo))])
  ];
  return { nimi: 'Kilpailu', otsikot: ['Tieto', 'Arvo'], rivit, suodatin: false, leveydet: [28, 60] };
}

function radatLehti(kisa) {
  const layoutit = new Map((kisa.layoutit || []).map((l) => [l.nro, l]));
  const rivit = (kisa.asemat || []).slice().sort((a, b) => a.nro - b.nro).map((a) => {
    const l = layoutit.get(a.layoutNro);
    return [a.nro, a.layoutNro ?? '', l?.nimi || '', l?.paiva ?? '', l?.ohjelma || '', a.nimi || '', a.maks ?? '', kylla(a.toinenParas)];
  });
  return { nimi: 'Radat ja asemat', otsikot: ['Tulossarake', 'Layout', 'Layoutin nimi', 'Päivä', 'Ohjelma', 'Aseman nimi', 'Max', 'Toiseksi paras'], rivit };
}

/** Pääsivu: ampuja per rivi, tulossarakkeet 1..N ja TULOS-kaava, jotta Excelissä voi jatkaa syöttöä. */
function osallistujatLehti(kisa, oik) {
  const asemat = (kisa.asemat || []).map((a) => a.nro).sort((a, b) => a - b);
  const perus = ['NRO', 'Nimi', 'Sarja', 'Seura', 'Ryhmä', 'Aloitusasema', 'Tila', 'Tulostila', 'Tuomaroi'];
  const yksityiset = oik.yksityiset ? ['Sportti-ID', 'Huom', 'Lähde'] : [];
  const otsikot = [...perus, ...yksityiset, ...asemat.map(String), 'TULOS', 'Ratko1', 'Ratko2'];
  const eka = perus.length + yksityiset.length; // ensimmäisen tulossarakkeen indeksi
  const osallistujat = (kisa.osallistujat || []).slice().sort((a, b) => (a.numero ?? Infinity) - (b.numero ?? Infinity));
  const rivit = osallistujat.map((o, i) => {
    const tulokset = asemat.map((nro) => luku(kisa.tulokset?.[`${o.id}:${nro}`]?.osumat));
    const summa = tulokset.reduce((s, v) => s + (typeof v === 'number' ? v : 0), 0);
    const rivi = i + 2;
    const tulos = asemat.length
      ? { kaava: `SUM(${sarakeKirjain(eka)}${rivi}:${sarakeKirjain(eka + asemat.length - 1)}${rivi})`, arvo: summa }
      : 0;
    const ratko = kisa.ratkot?.[o.id] || {};
    return [
      luku(o.numero), o.nimi, o.sarja, o.seura, luku(o.ryhma), luku(o.aloitusasema), o.peruttu ? 'PERUTTU' : '', o.tulostila || '', kylla(o.tuomari),
      ...(oik.yksityiset ? [o.sporttiId || '', o.huom || '', o.lahde || ''] : []),
      ...tulokset, tulos, luku(ratko.ratko1), luku(ratko.ratko2)
    ];
  });
  const leveydet = otsikot.map((o, i) => (i >= eka && i < eka + asemat.length ? 5 : undefined));
  return { nimi: 'Osallistujat', otsikot, rivit, leveydet };
}

function tulosRivit(rivit, sarakkeet, paivia, sarjaSija, tasoitus) {
  return rivit.map((r) => [
    sarjaSija ? r.sarja : r.sija, sarjaSija ? r.sarjaSija : r.sarja,
    r.numero, r.nimi, r.seura,
    ...r.asemat,
    ...(paivia > 1 ? Array.from({ length: paivia }, (_, p) => r.paivat[p + 1] ?? 0) : []),
    ...(tasoitus ? [r.osumat, r.tasoitus] : []),
    r.tulos, r.ratko1Arvo, r.ratko2Arvo, r.tulostila
  ]);
}

function tulosLehdet(kisa) {
  const { sarakkeet, henkilot, sarjoittain, joukkueet, tasoitukset } = laskeTulokset(tulosData(kisa));
  const paivia = Math.max(1, ...(kisa.layoutit || []).map((l) => Number(l.paiva) || 1));
  const paivat = paivia > 1 ? Array.from({ length: paivia }, (_, p) => `Päivä ${p + 1}`) : [];
  // Tasoituskisassa asemasarakkeet ja tulos ovat tasoituksineen; osumat ja tasoitus omina sarakkeinaan.
  const loppu = [...paivat, ...(tasoitukset ? ['Osumat', 'Tasoitus'] : []), 'Tulos', 'Ratko1', 'Ratko2', 'Tulostila'];
  const lehdet = [
    { nimi: 'Tulokset', otsikot: ['Sija', 'Sarja', 'NRO', 'Nimi', 'Seura', ...sarakkeet.map(String), ...loppu], rivit: tulosRivit(henkilot, sarakkeet, paivia, false, tasoitukset) },
    { nimi: 'Tulokset sarjoittain', otsikot: ['Sarja', 'Sija', 'NRO', 'Nimi', 'Seura', ...sarakkeet.map(String), ...loppu], rivit: tulosRivit(sarjoittain, sarakkeet, paivia, true, tasoitukset) }
  ];
  if (kisa.kilpailu.joukkuekisa || joukkueet.length) {
    const jasenia = Math.max(3, ...joukkueet.map((j) => j.jasenet.length));
    lehdet.push({
      nimi: 'Joukkueet',
      otsikot: ['Sarja', 'Sija', 'Joukkue', ...Array.from({ length: jasenia }, (_, i) => `Jäsen ${i + 1}`), ...sarakkeet.map(String), 'Tulos'],
      rivit: joukkueet.map((j) => [
        j.sarja, j.sija, j.nimi,
        ...Array.from({ length: jasenia }, (_, i) => (j.jasenet[i] ? `${j.jasenet[i].nimi} (${j.jasenet[i].tulos})` : '')),
        ...j.asemat, j.tulos
      ])
    });
  }
  return lehdet;
}

function aikatauluLehti(kisa) {
  const layoutit = new Map((kisa.layoutit || []).map((l) => [l.nro, l]));
  const henkilot = new Map((kisa.osallistujat || []).map((o) => [String(o.id), o]));
  const rivit = (kisa.aikataulu || []).slice()
    .sort((a, b) => (a.paiva || 1) - (b.paiva || 1) || (a.layoutNro ?? 0) - (b.layoutNro ?? 0) || (a.jarjestys ?? 0) - (b.jarjestys ?? 0))
    .map((r) => {
      const o = r.osallistujaId != null ? henkilot.get(String(r.osallistujaId)) : null;
      return [r.paiva || 1, r.layoutNro ?? '', layoutit.get(r.layoutNro)?.nimi || '', r.aika || '', luku(r.ryhma), luku(r.asema), o ? luku(o.numero) : '', o?.nimi || '', r.kierros ?? ''];
    });
  return { nimi: 'Aikataulu', otsikot: ['Päivä', 'Layout', 'Layoutin nimi', 'Aika', 'Ryhmä', 'Asema', 'NRO', 'Nimi', 'Kierros'], rivit };
}

function ilmoittautumisetLehti(kisa) {
  // API-mallissa on kaikki kentät (myös Suomisport-rivit ja yhteystiedot); mallivarastossa näkymän rivit.
  const lahde = kisa._ilmoittautumisetApi || kisa.ilmoittautumiset || [];
  const rivit = lahde.map((i) => [
    i.lahde || '', i.nimi || '', i.sarja || '', i.seura || '', i.sportti_id || '', i.sahkoposti || '', i.puhelin || '',
    i.lisatiedot || '', i.tuomarikortti || '', kylla(i.maksu_tarkistettava), kylla(i.varasija), i.siirretty || '', i.luotu || i.aika || ''
  ]);
  return {
    nimi: 'Ilmoittautumiset',
    otsikot: ['Lähde', 'Nimi', 'Sarja', 'Seura', 'Sportti-ID', 'Sähköposti', 'Puhelin', 'Lisätietoja', 'Tuomarikortti', 'Tarkista maksu', 'Varasija', 'SIIRRETTY', 'Ilmoittautunut'],
    rivit
  };
}

function saapumisetLehdet(kisa) {
  const henkilot = (kisa.osallistujat || []).slice().sort((a, b) => (a.numero ?? Infinity) - (b.numero ?? Infinity));
  const saapumiset = kisa.saapumiset || {};
  const rivit = henkilot.filter((o) => saapumiset[o.id]).map((o) => {
    const s = saapumiset[o.id];
    return [luku(o.numero), o.nimi, o.sarja, kylla(s.saapunut), s.aika || '', MAKSUTAPA[s.maksutapa] || s.maksutapa || '', luku(s.summa), MAKSUTAPA[s.maksutapa2] || s.maksutapa2 || '', luku(s.summa2), kylla(s.peruttu || o.peruttu)];
  });
  const yhteenveto = kassa(Object.values(saapumiset)).map((r) => [MAKSUTAPA[r.tapa] || r.tapa, r.kpl, r.summa]);
  return [
    { nimi: 'Saapuminen', otsikot: ['NRO', 'Nimi', 'Sarja', 'Saapunut', 'Aika', 'Maksutapa', 'Summa', 'Maksutapa 2', 'Summa 2', 'Peruttu'], rivit },
    { nimi: 'Kassa', otsikot: ['Maksutapa', 'Kpl', 'Summa'], rivit: yhteenveto, suodatin: false }
  ];
}

/**
 * Kisan välilehdet viennin roolin mukaan.
 * @param kisa hallinnan näkymämalli (varasto.kilpailu)
 * @returns {Array<{ nimi, otsikot, rivit }>}
 */
export function kisanValilehdet(kisa, { paakayttaja = false, aika = new Date().toISOString() } = {}) {
  const oik = vienninOikeudet(kisa.rooli, { paakayttaja });
  const rooli = paakayttaja && !kisa.rooli ? 'pääkäyttäjä' : kisa.rooli;
  const lehdet = [
    kilpailuLehti(kisa, rooli, aika),
    osallistujatLehti(kisa, oik),
    ...tulosLehdet(kisa),
    aikatauluLehti(kisa),
    radatLehti(kisa)
  ];
  if (oik.yksityiset) lehdet.push(ilmoittautumisetLehti(kisa));
  if (oik.maksut) lehdet.push(...saapumisetLehdet(kisa));
  if (oik.jasenet) {
    lehdet.push({
      nimi: 'Käyttöoikeudet',
      otsikot: ['Sähköposti', 'Rooli'],
      rivit: (kisa.jasenet || []).map((j) => [j.sahkoposti, ROOLIN_NIMI[j.rooli] || j.rooli])
    });
  }
  return lehdet;
}

/** Tiedoston nimi: "Kisan nimi 2027-05-15.xlsx" ilman merkkejä, joita Windows ei salli. */
export function vientiTiedostonNimi(kilpailu) {
  const nimi = String(kilpailu?.nimi || 'kilpailu').replace(/[<>:"/\\|?*]/g, ' ').replace(/[\s.]+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'kilpailu';
  return `${nimi}${kilpailu?.alku ? ` ${String(kilpailu.alku).slice(0, 10)}` : ''}.xlsx`;
}
