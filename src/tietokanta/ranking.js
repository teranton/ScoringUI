// Kauden rankingin laskenta tietokannan datasta (005_ranking.sql). Toistaa ranking-taulukon LASKENTA-välilehden kaavat:
//
// - Ampujat kauden tulosrivien järjestyksessä (ensimmäinen esiintyminen); sarja ja seura ensimmäiseltä riviltä.
// - Kisan tulos = ampujan ensimmäinen tulos siinä kisassa (tulos > 0). Voittajatulos = suurempi kisan viitetuloksesta
//   (käsin) ja kisan parhaasta tuloksesta. Pisteet = tulos / voittajatulos.
// - SM-ryhmän (sm_ryhma) tuloksista parhaat RANKING_SM_PAKOLLISET (oletus 2) ovat pakollisia ja aina mukana.
//   Muut tulokset, myös SM-ryhmän loput, ovat poolissa, josta parhaat RANKING_MUUT (oletus 2) ovat mukana.
//   Tasapisteissä aiempi kisa (kisojen järjestys) menee edelle, kuten taulukon SUMPRODUCT-kaavoissa.
// - Yhteensä = mukana olevien pisteiden summa (10 desimaalia). Ampuja ilman yhtään tulosta ei ole listalla.
// - Sija = 1 + yhteispisteissä paremmat + samoissa pisteissä ratkaisevassa kisassa (RANKING_RATKAISEVA) paremmat;
//   tasan olevat jakavat sijan. Listan järjestys: sija, sitten ampujan järjestys.
// - Tila: 3 = alle RANKING_SM_PAKOLLISET SM-tulosta, 1 = vähintään pakolliset + muut tulosta, muuten 2.

const pyorista = (x) => Math.round(x * 1e10) / 1e10;

function kokonaisluku(arvo, oletus) {
  const n = Number(arvo);
  return Number.isInteger(n) && n >= 0 && String(arvo ?? '').trim() !== '' ? n : oletus;
}

export function rankingAsetukset(asetukset = {}) {
  return {
    smPakolliset: kokonaisluku(asetukset.RANKING_SM_PAKOLLISET, 2),
    muut: kokonaisluku(asetukset.RANKING_MUUT, 2),
    ratkaiseva: String(asetukset.RANKING_RATKAISEVA ?? '').trim()
  };
}

// Valitsee arvoista (taulukko: { indeksi, arvo }) parhaat n: suurempi arvo ensin, tasan aiempi indeksi.
function parhaat(arvot, n) {
  return new Set([...arvot].sort((a, b) => b.arvo - a.arvo || a.indeksi - b.indeksi).slice(0, n).map((a) => a.indeksi));
}

// kisat: ranking_kisa-rivit, tulokset: ranking_tulos-rivit, asetukset: kilpailu.asetukset.
// Palauttaa { kisat: [{ koodi, nimi, taso, smRyhma, voittajatulos }], ampujat: [{ sija, nimi, sarja, seura, yhteensa,
// tuloksia, smTuloksia, tila, tulokset: [{ koodi, tulos, pisteet, mukana }] }] } (tulokset kisojen järjestyksessä).
export function laskeRanking({ kisat = [], tulokset = [], asetukset = {} } = {}) {
  const a = rankingAsetukset(asetukset);
  const jarjestetytKisat = [...kisat].sort((x, y) => (x.jarjestys ?? 0) - (y.jarjestys ?? 0));
  const rivit = [...tulokset].sort((x, y) => (x.rivi ?? 0) - (y.rivi ?? 0));

  const parasTulos = new Map();
  for (const r of rivit) {
    const t = Number(r.tulos);
    if (Number.isFinite(t)) parasTulos.set(r.koodi, Math.max(parasTulos.get(r.koodi) ?? -Infinity, t));
  }
  const kisaTiedot = jarjestetytKisat.map((k) => {
    const viite = Number(k.viitetulos);
    const voittajatulos = Math.max(Number.isFinite(viite) && k.viitetulos !== null && k.viitetulos !== '' ? viite : 0, parasTulos.get(k.koodi) ?? 0);
    return { koodi: k.koodi, nimi: k.nimi, taso: k.taso || '', smRyhma: Boolean(k.sm_ryhma), voittajatulos };
  });

  // Ampujat ensimmäisen rivin järjestyksessä; kunkin kisan ensimmäinen tulos.
  const ampujat = new Map();
  for (const r of rivit) {
    const nimi = String(r.nimi ?? '').trim();
    if (!nimi) continue;
    if (!ampujat.has(nimi)) ampujat.set(nimi, { nimi, sarja: r.sarja || '', seura: r.seura || '', tulokset: new Map(), jarjestys: ampujat.size });
    const ampuja = ampujat.get(nimi);
    if (!ampuja.tulokset.has(r.koodi)) ampuja.tulokset.set(r.koodi, Number(r.tulos));
  }

  const lasketut = [];
  for (const ampuja of ampujat.values()) {
    const kisanTulokset = kisaTiedot.map((k, indeksi) => {
      const tulos = ampuja.tulokset.get(k.koodi);
      const pisteet = Number.isFinite(tulos) && tulos > 0 && k.voittajatulos > 0 ? tulos / k.voittajatulos : null;
      return { koodi: k.koodi, indeksi, tulos: pisteet === null ? null : tulos, pisteet, sm: k.smRyhma, mukana: false };
    });
    const tuloksia = kisanTulokset.filter((t) => t.pisteet !== null);
    if (!tuloksia.length) continue;
    const sm = tuloksia.filter((t) => t.sm);
    const pakolliset = parhaat(sm.map((t) => ({ indeksi: t.indeksi, arvo: t.pisteet })), a.smPakolliset);
    const pooli = tuloksia.filter((t) => !pakolliset.has(t.indeksi));
    const poolista = parhaat(pooli.map((t) => ({ indeksi: t.indeksi, arvo: t.pisteet })), a.muut);
    for (const t of tuloksia) t.mukana = pakolliset.has(t.indeksi) || poolista.has(t.indeksi);
    const yhteensa = pyorista(tuloksia.filter((t) => t.mukana).reduce((s, t) => s + t.pisteet, 0));
    const ratkaiseva = kisanTulokset.find((t) => t.koodi === a.ratkaiseva);
    const tila = sm.length < a.smPakolliset ? 3 : (tuloksia.length >= a.smPakolliset + a.muut ? 1 : 2);
    lasketut.push({
      nimi: ampuja.nimi,
      sarja: ampuja.sarja,
      seura: ampuja.seura,
      jarjestys: ampuja.jarjestys,
      yhteensa,
      ratkaisu: pyorista(ratkaiseva?.pisteet ?? 0),
      tuloksia: tuloksia.length,
      smTuloksia: sm.length,
      tila,
      tulokset: kisanTulokset.map(({ koodi, tulos, pisteet, mukana }) => ({ koodi, tulos, pisteet, mukana }))
    });
  }

  // Sija = 1 + paremmat: kerran lajiteltuna tasan olevat ovat peräkkäin ja saavat ensimmäisen sijan (ennen jokainen
  // ampuja verrattiin kaikkiin, n² vertailua).
  lasketut.sort((x, y) => y.yhteensa - x.yhteensa || y.ratkaisu - x.ratkaisu || x.jarjestys - y.jarjestys);
  lasketut.forEach((r, i) => {
    const edellinen = lasketut[i - 1];
    r.sija = edellinen && edellinen.yhteensa === r.yhteensa && edellinen.ratkaisu === r.ratkaisu ? edellinen.sija : i + 1;
  });
  // Tulokseen ilman apukenttiä (uusi olio eikä delete, joka hidastaa olioita V8:ssa).
  const ampujatTulokseen = lasketut.map((r) => ({
    nimi: r.nimi, sarja: r.sarja, seura: r.seura, yhteensa: r.yhteensa, tuloksia: r.tuloksia, smTuloksia: r.smTuloksia,
    tila: r.tila, tulokset: r.tulokset, sija: r.sija
  }));
  return { kisat: kisaTiedot, ampujat: ampujatTulokseen };
}

// Prosentti kuten taulukon muotoilu 0.00%.
export function rankingProsentti(x) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '';
  return `${(Math.round(x * 10000 + 1e-9) / 100).toFixed(2)}%`;
}

// Kauden lähde (asetus RANKING_LAHDE): TAULUKKO = taulukko on muokkauspaikka, tietokanta on sen kopio (tuonti päivittää,
// hallinta ei muokkaa, julkinen sivu lukee taulukkoa); TIETOKANTA = kisat ja tulokset muokataan hallinnassa.
// Ilman asetusta kausi, jolla on taulukko, on taulukkokausi.
export const RANKING_LAHTEET = ['TAULUKKO', 'TIETOKANTA'];

export function rankingLahde(kilpailu = {}) {
  const arvo = String(kilpailu.asetukset?.RANKING_LAHDE ?? '').trim().toUpperCase();
  if (RANKING_LAHTEET.includes(arvo)) return arvo;
  return kilpailu.sheet_id || kilpailu.sheetId ? 'TAULUKKO' : 'TIETOKANTA';
}

const KOODI = /^[A-Za-z0-9_-]{1,50}$/;
const RANKING_KISAN_KENTAT = ['koodi', 'nimi', 'laji', 'taso', 'sm_ryhma', 'kiekot', 'paikka', 'jarjestaja', 'paiva', 'viitetulos',
  'naiset_kasin', 'nuoret_kasin', 'ikamiehet_kasin'];

function tekstiKentta(arvo, maks, nimi) {
  if (arvo === null || arvo === undefined) return null;
  const t = String(arvo).trim();
  if (t.length > maks) throw new Error(`${nimi}: enintään ${maks} merkkiä`);
  return t || null;
}

function lukuKentta(arvo, nimi, { kokonais = false, positiivinen = false } = {}) {
  if (arvo === null || arvo === undefined || String(arvo).trim() === '') return null;
  const n = Number(String(arvo).replace(',', '.'));
  if (!Number.isFinite(n) || (kokonais && !Number.isInteger(n)) || n < 0 || (positiivinen && n <= 0)) {
    throw new Error(`${nimi}: ${kokonais ? 'kokonaisluku' : 'luku'}${positiivinen ? ' > 0' : ''} (${arvo})`);
  }
  return n;
}

/**
 * Hallinnan tallennus: kauden kisat ja tulokset tarkistettuina (taulujen ranking_kisa ja ranking_tulos sarakkeet).
 * Heittää Errorin suomenkielisellä viestillä. Tulosrivit ilman nimeä ohitetaan, tyhjä tulos poistaa rivin.
 */
export function tarkistaRankingSyote({ kisat = [], tulokset = [] } = {}) {
  if (!Array.isArray(kisat) || !Array.isArray(tulokset)) throw new Error('kisat ja tulokset: listat');
  if (kisat.length > 100) throw new Error('kisat: enintään 100');
  if (tulokset.length > 20000) throw new Error('tulokset: enintään 20000 riviä');
  const koodit = new Set();
  const puhtaatKisat = kisat.map((k, i) => {
    const koodi = String(k?.koodi ?? '').trim();
    if (!KOODI.test(koodi)) throw new Error(`kisa ${i + 1}: koodi (A-Z, 0-9, _ ja -, enintään 50 merkkiä)`);
    if (koodit.has(koodi.toLowerCase())) throw new Error(`kisa ${koodi}: koodi on jo käytössä`);
    koodit.add(koodi.toLowerCase());
    const paiva = tekstiKentta(k.paiva, 10, `${koodi} päivä`);
    if (paiva && !/^\d{4}-\d{2}-\d{2}$/.test(paiva)) throw new Error(`${koodi} päivä: muoto VVVV-KK-PP`);
    return {
      koodi,
      nimi: tekstiKentta(k.nimi, 200, `${koodi} nimi`) || koodi,
      laji: tekstiKentta(k.laji, 50, `${koodi} laji`),
      taso: tekstiKentta(k.taso, 50, `${koodi} taso`),
      sm_ryhma: k.sm_ryhma === true || k.sm_ryhma === 'true',
      kiekot: lukuKentta(k.kiekot, `${koodi} kiekot`, { kokonais: true, positiivinen: true }),
      paikka: tekstiKentta(k.paikka, 200, `${koodi} paikka`),
      jarjestaja: tekstiKentta(k.jarjestaja, 200, `${koodi} järjestäjä`),
      paiva,
      viitetulos: lukuKentta(k.viitetulos, `${koodi} viitetulos`, { positiivinen: true }),
      naiset_kasin: lukuKentta(k.naiset_kasin, `${koodi} naiset`, { kokonais: true }),
      nuoret_kasin: lukuKentta(k.nuoret_kasin, `${koodi} nuoret`, { kokonais: true }),
      ikamiehet_kasin: lukuKentta(k.ikamiehet_kasin, `${koodi} ikämiehet`, { kokonais: true }),
      jarjestys: i
    };
  });
  const kisanKoodi = new Map(puhtaatKisat.map((k) => [k.koodi.toLowerCase(), k.koodi]));
  const nahdyt = new Set();
  const puhtaatTulokset = [];
  for (const t of tulokset) {
    const nimi = tekstiKentta(t?.nimi, 200, 'nimi');
    const tulos = lukuKentta(t?.tulos, `${nimi || 'rivi'} tulos`, { positiivinen: true });
    if (!nimi || tulos === null) continue;
    const koodi = kisanKoodi.get(String(t.koodi ?? '').trim().toLowerCase());
    if (!koodi) throw new Error(`${nimi}: kisaa ${t.koodi} ei ole kauden kisoissa`);
    const avain = `${koodi}|${nimi.toLowerCase()}`;
    if (nahdyt.has(avain)) throw new Error(`${koodi}: ${nimi} on kahdesti`);
    nahdyt.add(avain);
    puhtaatTulokset.push({ koodi, nimi, sarja: tekstiKentta(t.sarja, 50, `${nimi} sarja`), seura: tekstiKentta(t.seura, 200, `${nimi} seura`), tulos, rivi: puhtaatTulokset.length + 1 });
  }
  return { kisat: puhtaatKisat, tulokset: puhtaatTulokset };
}

export { RANKING_KISAN_KENTAT };
