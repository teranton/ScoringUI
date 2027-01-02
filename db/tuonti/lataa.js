// Mallin (db/tuonti/jasenna.js) kirjoitus tietokantaan (db/migraatiot/001_perusrakenne.sql, db/API.md).
// Yksi kisa = yksi transaktio: vanhat rivit poistetaan (kilpailu id:n tai sheet_id:n mukaan, cascade) ja kirjoitetaan
// uudelleen, joten tuonnin voi toistaa. Henkilöt (Sportti-ID) säilyvät kisojen yli: ne haetaan tai lisätään ID:n mukaan.
import pg from 'pg';
import { lueKisa } from '../../api/_lib/kisaMalli.js';
import { laskeTulokset } from '../../src/tietokanta/tuloslaskenta.js';
import { kisanValilehdet } from '../../api/_lib/tietokantaValilehdet.js';
import { kokonaisluku, nimiAvain, siisti } from './taulukko.js';
import { paivitaAmpujarekisteri } from '../../api/_lib/ampujarekisteri.js';

export async function avaaYhteys(url) {
  const asiakas = new pg.Client({ connectionString: url });
  await asiakas.connect();
  return asiakas;
}

const LAJIT = new Set(['COMPAK', 'SPORTING', 'FITASC', 'ESP']);
// Laji, jossa tulossarake on layout (Compak, FITASC); Sportingissa ja ESP:ssä asema layoutin sisällä.
const SARAKE_ON_LAYOUT = new Set(['COMPAK', 'FITASC']);

const paivamaara = (arvo) => {
  const teksti = siisti(arvo);
  let m = teksti.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = teksti.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
};

// Tulostila: ensimmäinen ei-numeerinen merkintä (DNS, DNF, HYL …) asemissa tai tuloksessa.
function tulostila(a) {
  const tilat = [a.tulos?.tila, ...Object.values(a.tulokset || {}).map((t) => t?.tila)].filter(Boolean);
  return tilat[0] || null;
}

// Mallista tietokannan rivit (puhdas funktio, testataan ilman tietokantaa). Palauttaa { rivit, varoitukset }.
export function riveiksi(malli) {
  const varoitukset = [];
  const k = malli.kilpailu;
  const laji = LAJIT.has(k.laji) ? k.laji : 'MUU';
  const alku = paivamaara(k.alku);
  let loppu = paivamaara(k.loppu) || alku;
  if (alku && loppu && loppu < alku) loppu = alku;
  const kilpailu = {
    id: k.rekisteriId,
    nimi: k.nimi || malli.lahde.taulukonNimi || k.rekisteriId,
    tyyppi: laji,
    alku,
    loppu,
    paikka: k.paikka || null,
    piilotettu: k.piilotettu,
    testi: k.tyyppi === 'TESTI',
    joukkuekisa: k.joukkuekisa,
    sheet_id: malli.lahde.sheetId,
    asetukset: k.asetukset || {}
  };

  // Layoutit: RATAn_NIMI. Compakissa / FITASCissa layout n = tulossarake n, ja sen päivä on sarakkeen päivä.
  const asemanPaiva = new Map(malli.asemat.map((a) => [a.nro, a.paiva || 1]));
  const layoutit = malli.layoutit.filter((l) => l.nimi).map((l) => ({
    nro: l.nro,
    nimi: l.nimi,
    paiva: SARAKE_ON_LAYOUT.has(laji) ? asemanPaiva.get(l.nro) || 1 : 1,
    ohjelma: l.ohjelma || null
  }));
  if (SARAKE_ON_LAYOUT.has(laji)) {
    // Layout jokaiselle tulossarakkeelle, myös ilman RATAn_NIMI-riviä, jotta päivätulokset lasketaan oikein.
    for (const a of malli.asemat) {
      if (!layoutit.some((l) => l.nro === a.nro)) layoutit.push({ nro: a.nro, nimi: `Rata ${a.nro}`, paiva: a.paiva || 1, ohjelma: null });
    }
    layoutit.sort((a, b) => a.nro - b.nro);
  }
  const layoutNrot = new Set(layoutit.map((l) => l.nro));
  const asemat = malli.asemat.map((a) => ({
    nro: a.nro,
    layout_nro: SARAKE_ON_LAYOUT.has(laji) && layoutNrot.has(a.nro) ? a.nro : null,
    maks: a.maks,
    toiseksi_paras: a.toiseksiParas ? 1 : null,
    // Päivä taulukon LA/SU-sarakkeista (002: asema.paiva menee layoutin päivän edelle).
    paiva: a.paiva || 1
  }));

  // Osallistujat. Numero on yksilöllinen kisassa: toistuva numero jätetään tyhjäksi.
  const numerot = new Set();
  const osallistujat = malli.osallistujat.map((a) => {
    let numero = Number.isInteger(a.numero) && a.numero > 0 ? a.numero : null;
    if (numero !== null && numerot.has(numero)) {
      varoitukset.push(`Rivi ${a.rivi}: numero ${numero} toistuu, jätetään tyhjäksi`);
      numero = null;
    }
    if (numero !== null) numerot.add(numero);
    const tulokset = {};
    for (const [nro, t] of Object.entries(a.tulokset || {})) {
      if (Number.isInteger(t?.osumat) && t.osumat >= 0) tulokset[nro] = t.osumat;
    }
    return {
      rivi: a.rivi,
      numero,
      nimi: a.nimi,
      sarja: a.sarja || null,
      seura: a.seura || null,
      ryhma: Number.isInteger(a.ryhma) ? a.ryhma : null,
      aloitusasema: Number.isInteger(a.aloitusasema) ? a.aloitusasema : null,
      tila: a.peruttu ? 'PERUTTU' : 'MUKANA',
      tulostila: tulostila(a),
      tuomari: Boolean(a.tuomarikortti),
      ratko1: a.ratko1?.osumat ?? null,
      ratko2: a.ratko2?.osumat ?? null,
      sportti_id: a.sporttiId || null,
      tulokset
    };
  });

  // Joukkueiden jäsenet nimen mukaan; epäselvä tai puuttuva nimi raportoidaan.
  const nimella = new Map();
  osallistujat.forEach((o, i) => {
    const avain = nimiAvain(o.nimi);
    nimella.set(avain, nimella.has(avain) ? null : i);
  });
  const joukkueet = malli.joukkueet.map((j, i) => ({
    nimi: j.nimi,
    sarja: j.sarja || null,
    jarjestys: i,
    jasenet: j.jasenet.map((jasen) => {
      const indeksi = nimella.get(nimiAvain(jasen.nimi));
      if (indeksi === undefined || indeksi === null) varoitukset.push(`Joukkue ${i + 1}: jäsentä ei löydy yksiselitteisesti`);
      return indeksi ?? null;
    }).filter((x) => x !== null)
  }));

  const finaali = [];
  for (const kaavio of malli.finaali || []) {
    const kierrokset = [...kaavio.kierrokset, ...(kaavio.pronssi ? [{ nimi: 'Pronssi', ottelut: [kaavio.pronssi] }] : [])];
    for (const kierros of kierrokset) {
      kierros.ottelut.forEach((o, n) => finaali.push({
        sarja: kaavio.sarja || '',
        kierros: kierros.nimi,
        ottelu_nro: n + 1,
        siemen_a: kokonaisluku(o.a.sija),
        siemen_b: kokonaisluku(o.b.sija),
        nimi_a: o.a.nimi || null,
        nimi_b: o.b.nimi || null,
        indeksi_a: nimella.get(nimiAvain(o.a.nimi)) ?? null,
        indeksi_b: nimella.get(nimiAvain(o.b.nimi)) ?? null,
        tulos_a: Number.isInteger(o.a.tulos) ? o.a.tulos : null,
        tulos_b: Number.isInteger(o.b.tulos) ? o.b.tulos : null,
        voittaja: o.voittaja || null
      }));
    }
  }

  const materiaalit = (malli.materiaalit || [])
    .filter((m) => m.nimi && /^https?:\/\//i.test(m.osoite))
    .map((m, i) => ({ tyyppi: m.tyyppi, nimi: m.nimi, url: m.osoite, jarjestys: i }));

  // Aikataulu: ampujan rivi liitetään osallistujaan numerolla (vapaa paikka ja tauko jäävät ilman).
  const numerolla = new Map(osallistujat.map((o, i) => [o.numero, i]).filter(([n]) => n !== null));
  const aikataulu = (malli.aikataulu || []).map((a) => ({
    paiva: a.paiva || 1,
    layout_nro: Number.isInteger(a.layout_nro) ? a.layout_nro : null,
    jarjestys: a.jarjestys,
    aika: a.aika || null,
    numero: Number.isInteger(a.numero) ? a.numero : null,
    nimi: a.nimi || null,
    ryhma: Number.isInteger(a.ryhma) ? a.ryhma : null,
    aloitusasema: Number.isInteger(a.aloitusasema) ? a.aloitusasema : null,
    tauko: Boolean(a.tauko),
    tuomari: Boolean(a.tuomari),
    teksti: a.teksti || null,
    indeksi: Number.isInteger(a.numero) && a.nimi && !/^\d+$/.test(a.nimi) && numerolla.has(a.numero) ? numerolla.get(a.numero) : null
  }));
  const mobiili = (malli.mobiili || []).map((m, i) => ({
    nimi: m.nimi,
    tab_id: 1000 + i + 1,
    sarakkeita: Math.max(0, ...m.rivit.map((r) => (r || []).length)) || null,
    rivit: m.rivit
  }));

  return { rivit: { kilpailu, layoutit, asemat, osallistujat, joukkueet, finaali, materiaalit, aikataulu, mobiili }, varoitukset };
}

// Taulut, jotka tuonti kirjoittaa ja toistossa korvaa (osallistujan mukana poistuvat tulokset, joukkueiden jäsenet ja
// saapumiset). kilpailu_jasen ja muutosloki jäävät.
const TUODUT_TAULUT = ['kirjaus_loki', 'kirjaus_valilehti', 'finaali_ottelu', 'materiaali', 'aikataulu_rivi', 'joukkue', 'osallistuja', 'asema', 'layout'];

async function lisaa(asiakas, taulu, rivi, palauta = null) {
  const sarakkeet = Object.keys(rivi);
  const arvot = sarakkeet.map((s) => rivi[s]);
  const sql = `insert into ${taulu} (${sarakkeet.join(', ')}) values (${sarakkeet.map((_, i) => `$${i + 1}`).join(', ')})${palauta ? ` returning ${palauta}` : ''}`;
  const tulos = await asiakas.query(sql, arvot);
  return tulos.rows[0];
}

// Monirivinen insert (tulokset: satoja rivejä kisaa kohden).
async function lisaaMonta(asiakas, taulu, sarakkeet, rivit) {
  for (let alku = 0; alku < rivit.length; alku += 500) {
    const pala = rivit.slice(alku, alku + 500);
    const arvot = [];
    const paikat = pala.map((r) => `(${sarakkeet.map((s) => { arvot.push(r[s]); return `$${arvot.length}`; }).join(', ')})`);
    await asiakas.query(`insert into ${taulu} (${sarakkeet.join(', ')}) values ${paikat.join(', ')}`, arvot);
  }
}

async function henkiloId(asiakas, o) {
  if (!o.sportti_id) return null;
  const loydetty = await asiakas.query('select id from henkilo where sportti_id = $1', [o.sportti_id]);
  if (loydetty.rows[0]) return loydetty.rows[0].id;
  return (await lisaa(asiakas, 'henkilo', { sportti_id: o.sportti_id, nimi: o.nimi }, 'id')).id;
}

// Kirjoittaa yhden kisan. Palauttaa { kilpailuId, osallistujia, tuloksia, varoitukset }.
// Tietokannassa tehdyt muutokset tuonnin jälkeen: tulos, jonka muokkaaja ei ole tuonti, kirjauksen omat välilehdet
// (tab_id alle 1000, api/_lib/kirjausTietokanta.js) tai muutosloki. Palauttaa kuvauksen tai null.
async function tietokannanMuutokset(asiakas, kilpailuId) {
  const { rows: [m] } = await asiakas.query(`select
      (select count(*)::int from tulos t join osallistuja o on o.id = t.osallistuja_id
        where o.kilpailu_id = $1 and t.muokkaaja is distinct from 'tuonti') as tulokset,
      (select count(*)::int from kirjaus_valilehti where kilpailu_id = $1 and tab_id < 1000) as kirjaus,
      (select count(*)::int from muutosloki where kilpailu_id = $1) as loki`, [kilpailuId]);
  const osat = [];
  if (m.tulokset) osat.push(`${m.tulokset} tulosta muokattu`);
  if (m.kirjaus) osat.push(`${m.kirjaus} mobiilikirjauksen välilehteä`);
  if (m.loki) osat.push(`${m.loki} muutoslokin riviä`);
  return osat.length ? osat.join(', ') : null;
}

// korvaa: true ajaa tietokannassa tehtyjen muutosten yli (ajo.json "korvaa"); muuten kisa ohitetaan virheenä.
export async function lataaKilpailu(asiakas, malli, { korvaa = false } = {}) {
  if (!malli.kilpailu.rekisteriId) throw new Error('Rekisterin id puuttuu');
  const { rivit, varoitukset } = riveiksi(malli);
  const r = rivit;
  await asiakas.query('begin');
  try {
    // Toinen kisa samalla taulukolla (sheet_id on yksilöllinen): sitä ei korvata, vaan virhe raporttiin.
    const toinen = await asiakas.query('select id from kilpailu where sheet_id = $1 and id <> $2', [r.kilpailu.sheet_id, r.kilpailu.id]);
    if (toinen.rows[0]) throw new Error(`taulukko on jo kisalla ${toinen.rows[0].id}`);
    const muutokset = korvaa ? null : await tietokannanMuutokset(asiakas, r.kilpailu.id);
    if (muutokset) throw new Error(`muokattu tietokannassa tuonnin jälkeen (${muutokset}): ei korvata ilman korvaa-valintaa`);
    // Kilpailurivi päivitetään paikallaan, jotta hallinnassa lisätyt jäsenet ja muutosloki säilyvät ja versio kasvaa
    // (julkisen API:n välimuisti). Tuodut tiedot korvataan kokonaan.
    const k = { ...r.kilpailu, asetukset: JSON.stringify(r.kilpailu.asetukset) };
    const sarakkeet = Object.keys(k);
    await asiakas.query(
      `insert into kilpailu (${sarakkeet.join(', ')}) values (${sarakkeet.map((_, i) => `$${i + 1}`).join(', ')})
       on conflict (id) do update set ${sarakkeet.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')}`,
      sarakkeet.map((c) => k[c])
    );
    for (const taulu of TUODUT_TAULUT) await asiakas.query(`delete from ${taulu} where kilpailu_id = $1`, [r.kilpailu.id]);
    for (const l of r.layoutit) await lisaa(asiakas, 'layout', { kilpailu_id: r.kilpailu.id, ...l });
    await lisaaMonta(asiakas, 'asema', ['kilpailu_id', 'nro', 'layout_nro', 'maks', 'toiseksi_paras', 'paiva'],
      r.asemat.map((a) => ({ kilpailu_id: r.kilpailu.id, ...a })));

    const idt = [];
    const tulokset = [];
    for (const o of r.osallistujat) {
      const { id } = await lisaa(asiakas, 'osallistuja', {
        kilpailu_id: r.kilpailu.id,
        henkilo_id: await henkiloId(asiakas, o),
        numero: o.numero,
        nimi: o.nimi,
        sarja: o.sarja,
        seura: o.seura,
        ryhma: o.ryhma,
        aloitusasema: o.aloitusasema,
        tila: o.tila,
        tulostila: o.tulostila,
        tuomari: o.tuomari,
        ratko1: o.ratko1,
        ratko2: o.ratko2
      }, 'id');
      idt.push(id);
      for (const [nro, osumat] of Object.entries(o.tulokset)) tulokset.push({ osallistuja_id: id, asema_nro: Number(nro), osumat, muokkaaja: 'tuonti' });
    }
    await lisaaMonta(asiakas, 'tulos', ['osallistuja_id', 'asema_nro', 'osumat', 'muokkaaja'], tulokset);

    for (const j of r.joukkueet) {
      const { id } = await lisaa(asiakas, 'joukkue', { kilpailu_id: r.kilpailu.id, nimi: j.nimi, sarja: j.sarja, jarjestys: j.jarjestys }, 'id');
      const jasenet = [...new Set(j.jasenet)];
      await lisaaMonta(asiakas, 'joukkue_jasen', ['joukkue_id', 'osallistuja_id', 'jarjestys'],
        jasenet.map((indeksi, n) => ({ joukkue_id: id, osallistuja_id: idt[indeksi], jarjestys: n })));
    }
    for (const f of r.finaali) {
      const { indeksi_a: ia, indeksi_b: ib, ...ottelu } = f;
      await lisaa(asiakas, 'finaali_ottelu', {
        kilpailu_id: r.kilpailu.id, ...ottelu, osallistuja_a: ia === null ? null : idt[ia], osallistuja_b: ib === null ? null : idt[ib]
      });
    }
    for (const m of r.materiaalit) await lisaa(asiakas, 'materiaali', { kilpailu_id: r.kilpailu.id, ...m });
    await lisaaMonta(asiakas, 'aikataulu_rivi',
      ['kilpailu_id', 'paiva', 'layout_nro', 'jarjestys', 'aika', 'osallistuja_id', 'numero', 'nimi', 'ryhma', 'aloitusasema', 'tauko', 'tuomari', 'teksti'],
      r.aikataulu.map(({ indeksi, ...a }) => ({ kilpailu_id: r.kilpailu.id, ...a, osallistuja_id: indeksi === null ? null : idt[indeksi] })));
    for (const m of r.mobiili) {
      await lisaa(asiakas, 'kirjaus_valilehti', { kilpailu_id: r.kilpailu.id, nimi: m.nimi, tab_id: m.tab_id, sarakkeita: m.sarakkeita, rivit: JSON.stringify(m.rivit) });
    }
    // Uudelleen kirjoitetut osallistujat ilman Sportti-ID:tä takaisin ampujarekisterin henkilöihin.
    await paivitaAmpujarekisteri(asiakas, { kilpailuIdt: [r.kilpailu.id] });
    await asiakas.query('commit');
  } catch (virhe) {
    await asiakas.query('rollback').catch(() => {});
    throw virhe;
  }
  return { kilpailuId: r.kilpailu.id, osallistujia: r.osallistujat.length, tuloksia: r.osallistujat.reduce((s, o) => s + Object.keys(o.tulokset).length, 0), varoitukset };
}

// Kisan tulokset tietokannasta ScoringUI:n omalla laskennalla (laskeTulokset), vertailua varten:
// [{ numero, nimi, sarja, tulos, sija, sarjaSija, tulokset: { nro: osumat } }].
export async function lueTulokset(asiakas, kilpailuId) {
  // lueKisa kysyy rinnakkain; yksi asiakas ajaa kyselyt jonossa.
  let jono = Promise.resolve();
  const kysy = (sql, parametrit) => {
    const tulos = jono.then(() => asiakas.query(sql, parametrit)).then((r) => r.rows);
    jono = tulos.catch(() => {});
    return tulos;
  };
  const malli = await lueKisa(kysy, kilpailuId);
  const { henkilot, sarakkeet } = laskeTulokset(malli);
  return henkilot.map((h) => ({
    numero: h.numero,
    nimi: h.nimi,
    sarja: h.sarja,
    tulos: h.tulos,
    sija: h.sija,
    sarjaSija: h.sarjaSija,
    paivat: h.paivat,
    tulokset: Object.fromEntries(sarakkeet.map((nro, i) => [nro, h.asemat[i]]).filter(([, v]) => v !== null))
  }));
}

// Tietokannasta muodostetut aikataulut (kuten julkinen API) ja tallennettujen mobiilivälilehtien määrä vertailua varten.
export async function lueAikataulut(asiakas, kilpailuId) {
  let jono = Promise.resolve();
  const kysy = (sql, parametrit) => {
    const tulos = jono.then(() => asiakas.query(sql, parametrit)).then((r) => r.rows);
    jono = tulos.catch(() => {});
    return tulos;
  };
  const malli = await lueKisa(kysy, kilpailuId);
  const { csvByName } = kisanValilehdet(malli, ['Aikataulu', 'Aikataulu La', 'Aikataulu Su']);
  const [{ n }] = await kysy('select count(*)::int as n from kirjaus_valilehti where kilpailu_id = $1', [kilpailuId]);
  return { aikataulut: csvByName, mobiili: n };
}
