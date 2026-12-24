// Kauden rankingin laskenta tietokannan datasta (004_ranking.sql). Toistaa ranking-taulukon LASKENTA-välilehden kaavat:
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

  for (const r of lasketut) {
    r.sija = 1 + lasketut.filter((m) => m.yhteensa > r.yhteensa || (m.yhteensa === r.yhteensa && m.ratkaisu > r.ratkaisu)).length;
  }
  lasketut.sort((x, y) => x.sija - y.sija || x.jarjestys - y.jarjestys);
  for (const r of lasketut) {
    delete r.jarjestys;
    delete r.ratkaisu;
  }
  return { kisat: kisaTiedot, ampujat: lasketut };
}

// Prosentti kuten taulukon muotoilu 0.00%.
export function rankingProsentti(x) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '';
  return `${(Math.round(x * 10000 + 1e-9) / 100).toFixed(2)}%`;
}
