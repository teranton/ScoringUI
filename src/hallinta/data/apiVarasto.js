// src/hallinta/data/apiVarasto.js
// Tietovarasto tietokannan API:a vasten (api/hallinta.js, sopimus db/API.md integraatiohaarassa `neon`).
// Näkymät käyttävät samaa rajapintaa kuin mallivarasto.js:ssä; tämä muuntaa API:n mallin (snake_case, tulokset
// osallistujan rivillä, korvaa kaikki -tallennukset) näkymien muotoon. Viimeksi ladattu kisa pidetään muistissa,
// koska joukkueet ja jäsenet tallennetaan kokonaisina listoina.

import { RistiriitaVirhe, OikeusVirhe, VerkkoVirhe } from './virheet.js';
import { seuraLyhenteet } from '../logiikka/tuonti.js';
import { kirjaustapa } from '../logiikka/mobiili.js';

const POHJA = '/api/hallinta';
const ERA = 15; // Kiti-lähetyksen erä

// Istunto vanheni kesken työn (401 muusta kuin istunnon tarkistuksesta tai kirjautumisesta): sovellus näyttää
// kirjautumisen näkymän päällä, jotta kirjautuu uudelleen samalla sivulla eikä keskeneräinen syöttö katoa.
const istunnonKuuntelijat = new Set();
const EI_ISTUNTOA_VAATIVAT = new Set(['istunto', 'kirjaudu', 'kirjauduUlos']);

async function pyynto(toiminto, { kysely = {}, runko } = {}) {
  const parametrit = new URLSearchParams({ toiminto, ...kysely });
  let vastaus;
  try {
    vastaus = await fetch(`${POHJA}?${parametrit}`, {
      method: runko === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      headers: runko === undefined ? {} : { 'Content-Type': 'application/json', 'X-Hallinta': '1' },
      body: runko === undefined ? undefined : JSON.stringify(runko)
    });
  } catch {
    throw new VerkkoVirhe('Ei yhteyttä palvelimeen.');
  }
  let data = null;
  try {
    data = await vastaus.json();
  } catch {
    // tyhjä runko
  }
  const viesti = data?.error || data?.virhe;
  if (vastaus.status === 401 && !EI_ISTUNTOA_VAATIVAT.has(toiminto)) {
    // `luku`: lataus (GET) epäonnistui, joten näkymä on ladattava uudelleen kirjautumisen jälkeen.
    for (const kuuntelija of istunnonKuuntelijat) kuuntelija({ luku: runko === undefined });
    throw new OikeusVirhe('Kirjautuminen on vanhentunut. Kirjaudu uudelleen.');
  }
  if (vastaus.status === 401 || vastaus.status === 403) throw new OikeusVirhe(viesti || 'Ei oikeutta.');
  if (vastaus.status >= 500) throw new VerkkoVirhe(viesti || `Palvelin vastasi ${vastaus.status}.`);
  if (!vastaus.ok) throw Object.assign(new Error(viesti || `Pyyntö epäonnistui (${vastaus.status}).`), { status: vastaus.status });
  return data;
}

// Mobiilikirjauksen toiminnot tulevat tietokantahaaraan erikseen: ennen sitä palvelin vastaa 404, ja näkymä kertoo
// sen selvästi eikä näytä pelkkää "Tuntematon toiminto".
async function mobiiliPyynto(toiminto, valinnat) {
  try {
    return await pyynto(toiminto, valinnat);
  } catch (e) {
    if (e.status === 404 && /tuntematon toiminto/i.test(e.message)) {
      throw new Error('Mobiilikirjaus ei ole vielä käytössä tietokannan kisoissa. Käytä taulukon kisoissa ScoringLibin 📱 Mobiilikirjaus -valikkoa.', { cause: e });
    }
    throw e;
  }
}

// --- Muunnokset API → näkymä ---

const ROOLI = { kirjuri: 'tulossyotto' };
const ROOLI_API = { tulossyotto: 'kirjuri' };

function asema(a) {
  return { nro: a.nro, layoutNro: a.layout_nro, maks: a.maks, toinenParas: !!a.toiseksi_paras, nimi: a.nimi || '' };
}

function osallistuja(o, lahteet) {
  return {
    id: o.id, numero: o.numero, nimi: o.nimi, sarja: o.sarja || '', seura: o.seura || '', ryhma: o.ryhma ?? null, tulostila: o.tulostila || '',
    aloitusasema: o.aloitusasema ?? null, peruttu: o.tila === 'PERUTTU', tuomari: !!o.tuomari,
    huom: o.huom || '', sporttiId: o.sportti_id || '', versio: o.versio, lahde: lahteet.get(o.id) || 'KASIN', maksuTarkistettava: false
  };
}

/** Aikataulun "HH:MM" ↔ näkymien "9.15" (taulukon ryhmäaikataulun muoto). */
const naytonAika = (a) => (a ? String(a).slice(0, 5).replace(/^0(\d)/, '$1').replace(':', '.') : '');
const apiAika = (a) => {
  if (!a) return null; // rivi ilman aikaa (taulukosta tuotu) pysyy ilman aikaa
  const [h, m] = String(a).split(/[.:]/);
  return `${String(h).padStart(2, '0')}:${String(m || '00').padStart(2, '0')}`;
};

export function muunnaKisa(m) {
  const ilmoittautumiset = m.ilmoittautumiset || [];
  // Ennakkomaksun päättely (MAKSU_KISAPAIKALLA = ENNAKKO) tarvitsee tiedon, tuliko ampuja Suomisportista.
  const lahteet = new Map(ilmoittautumiset.filter((i) => i.osallistuja_id).map((i) => [i.osallistuja_id, i.maksu_tarkistettava ? 'SUOMISPORT_TARKISTA' : i.lahde]));
  const osallistujat = (m.osallistujat || []).map((o) => osallistuja(o, lahteet)).map((o) => (o.lahde === 'SUOMISPORT_TARKISTA' ? { ...o, lahde: 'SUOMISPORT', maksuTarkistettava: true, huom: o.huom || 'Tarkista maksu' } : o));
  const tulokset = {};
  const ratkot = {};
  for (const o of m.osallistujat || []) {
    for (const [nro, osumat] of Object.entries(o.tulokset || {})) {
      if (osumat !== null && osumat !== undefined) tulokset[`${o.id}:${nro}`] = { osumat, versio: o.tulosVersiot?.[nro] ?? 1 };
    }
    if (o.ratko1 != null || o.ratko2 != null) ratkot[o.id] = { ratko1: o.ratko1 ?? null, ratko2: o.ratko2 ?? null };
  }
  const saapumiset = {};
  for (const s of m.saapumiset || []) {
    saapumiset[s.osallistuja_id] = { saapunut: !!s.saapunut, aika: s.saapunut || s.muokattu, maksutapa: s.maksutapa || '', summa: s.summa, maksutapa2: s.maksutapa2 || '', summa2: s.summa2 };
  }
  for (const o of osallistujat) if (o.peruttu) saapumiset[o.id] = { ...(saapumiset[o.id] || {}), peruttu: true };
  const layoutPaiva = new Map((m.layoutit || []).map((l) => [l.nro, l.paiva || 1]));
  // Compak linjan kierros ei ole tietokannassa: ampujan vuorot aikajärjestyksessä ovat kierrokset 1, 2, …
  // Rivit pysyvät layoutin järjestyksessä (tauot ja vapaat numerot mukana), jotta tallennus säilyttää jonon.
  const vuorot = new Map();
  const kierrokset = new Map();
  (m.aikataulu || []).filter((r) => !r.tauko && r.osallistuja_id != null)
    .slice().sort((a, b) => (a.paiva || 1) - (b.paiva || 1) || String(a.aika).localeCompare(String(b.aika)) || a.jarjestys - b.jarjestys)
    .forEach((r) => {
      const kierros = (vuorot.get(r.osallistuja_id) || 0) + 1;
      vuorot.set(r.osallistuja_id, kierros);
      kierrokset.set(r, kierros);
    });
  const aikataulu = (m.aikataulu || []).slice()
    .sort((a, b) => (a.paiva || 1) - (b.paiva || 1) || (a.layout_nro ?? 0) - (b.layout_nro ?? 0) || a.jarjestys - b.jarjestys)
    .map((r) => ({ r, kierros: kierrokset.get(r) }));
  return {
    rooli: ROOLI[m.rooli] || m.rooli,
    kilpailu: m.kilpailu,
    layoutit: (m.layoutit || []).map((l) => ({ nro: l.nro, nimi: l.nimi, paiva: l.paiva || 1, ohjelma: l.ohjelma || '' })),
    asemat: (m.asemat || []).map(asema),
    osallistujat,
    tulokset,
    ratkot,
    joukkueet: (m.joukkueet || []).map((j) => ({ id: j.id, nimi: j.nimi, sarja: j.sarja || '', jasenet: j.jasenet || [], versio: 0 })),
    aikataulu: aikataulu.map(({ r, kierros }) => ({
      paiva: r.paiva || layoutPaiva.get(r.layout_nro) || 1, layoutNro: r.layout_nro, aika: naytonAika(r.aika),
      ryhma: r.ryhma ?? null, asema: r.aloitusasema ? String(r.aloitusasema) : '', osallistujaId: r.osallistuja_id ?? null, jarjestys: r.jarjestys,
      ...(kierros ? { kierros } : {}),
      ...(r.tauko ? { tauko: true, teksti: r.teksti || 'TAUKO' } : {}),
      ...(r.tuomari ? { tuomari: true } : {}),
      ...(r.osallistuja_id == null && r.numero != null ? { numero: r.numero } : {}),
      // Taulukosta tuotu rivi pelkällä nimellä (ei osallistujaa) säilyy tallennuksessa.
      ...(r.osallistuja_id == null && !r.tauko && r.nimi ? { nimi: r.nimi } : {})
    })),
    ilmoittautumiset: ilmoittautumiset.filter((i) => i.lahde !== 'SUOMISPORT').map((i) => ({
      id: i.id, lahde: i.lahde, nimi: i.nimi, sarja: i.sarja || '', seura: i.seura || '', aika: i.luotu, siirretty: i.siirretty || '', varasija: !!i.varasija
    })),
    saapumiset,
    finaali: (m.finaali || []).map(finaaliOttelu),
    jasenet: (m.jasenet || []).map((j) => ({ sahkoposti: j.sahkoposti, rooli: ROOLI[j.rooli] || j.rooli, kirjautunut: !!j.kirjautunut })),
    materiaalit: m.materiaalit || [],
    ranking: m.ranking || null,
    seuraLyhenteet: {},
    _ilmoittautumisetApi: ilmoittautumiset
  };
}

// --- Muunnokset näkymä → API ---

function osallistujaApi(o) {
  const r = {};
  const kentat = { id: 'id', versio: 'versio', numero: 'numero', nimi: 'nimi', sarja: 'sarja', seura: 'seura', ryhma: 'ryhma', tuomari: 'tuomari', huom: 'huom', sporttiId: 'sportti_id', ratko1: 'ratko1', ratko2: 'ratko2' };
  for (const [k, a] of Object.entries(kentat)) if (k in o) r[a] = o[k];
  if ('peruttu' in o) r.tila = o.peruttu ? 'PERUTTU' : 'MUKANA';
  return r;
}

function finaaliOttelu(o) {
  return {
    sarja: o.sarja || '', kierros: o.kierros || '', otteluNro: o.ottelu_nro,
    siemenA: o.siemen_a ?? null, osallistujaA: o.osallistuja_a ?? null, nimiA: o.nimi_a || '', tulosA: o.tulos_a ?? null,
    siemenB: o.siemen_b ?? null, osallistujaB: o.osallistuja_b ?? null, nimiB: o.nimi_b || '', tulosB: o.tulos_b ?? null,
    voittaja: o.voittaja || '', ratko: o.ratko || ''
  };
}

function finaaliApi(o, i) {
  return {
    sarja: o.sarja, kierros: o.kierros, ottelu_nro: o.otteluNro ?? i + 1,
    siemen_a: o.siemenA ?? null, osallistuja_a: o.osallistujaA ?? null, nimi_a: o.nimiA || null, tulos_a: o.tulosA ?? null,
    siemen_b: o.siemenB ?? null, osallistuja_b: o.osallistujaB ?? null, nimi_b: o.nimiB || null, tulos_b: o.tulosB ?? null,
    voittaja: o.voittaja || null, ratko: o.ratko || null
  };
}

export function aikataulunRivit(paikat, osallistujat = []) {
  const henkilo = new Map(osallistujat.map((o) => [String(o.id), o]));
  // Ryhmäaikataulu: rivi per ryhmän vuoro; Compak linja: rivi per ampujan vuoro, tauko tai vapaa numero.
  // Järjestys juoksee layoutin sisällä.
  const laskurit = new Map();
  return paikat.map((p) => {
    const avain = `${p.paiva || 1}:${p.layoutNro}`;
    const jarjestys = laskurit.get(avain) || 0;
    laskurit.set(avain, jarjestys + 1);
    const o = p.osallistujaId != null ? henkilo.get(String(p.osallistujaId)) : null;
    return {
      paiva: p.paiva || 1, layout_nro: p.layoutNro, jarjestys, aika: apiAika(p.aika),
      ryhma: p.ryhma ?? null, aloitusasema: p.asema ? Number(p.asema) || null : null, osallistuja_id: p.osallistujaId ?? null,
      // Julkinen Compak-aikataulu (tietokantaValilehdet) lukee numeron ja nimen riviltä; tuomari = aloitustuomari
      // tällä rivillä (taulukon nimen perässä oleva U+200B), ei osallistujan tuomarikortti.
      ...(p.osallistujaId != null ? { numero: o?.numero ?? null, nimi: o?.nimi || '' } : {}),
      ...(p.osallistujaId == null && p.numero != null && !p.tauko ? { numero: p.numero } : {}),
      ...(p.osallistujaId == null && p.nimi && !p.tauko ? { nimi: p.nimi } : {}),
      ...(p.tauko ? { tauko: true, teksti: p.teksti || 'TAUKO' } : {}),
      tuomari: !!p.tuomari
    };
  });
}

export function luoApiVarasto() {
  const kisat = new Map(); // id → viimeksi ladattu näkymämalli

  // Seurojen lyhenteet ovat yhteiset kaikille kisoille: haetaan kerran istunnossa (Suomisport-tuonti käyttää niitä).
  let seuraLupaus = null;
  const seurat = () => {
    seuraLupaus ||= pyynto('seurat').then((d) => d.seurat || []).catch((e) => { seuraLupaus = null; throw e; });
    return seuraLupaus;
  };

  const lataa = async (id) => {
    const [data, lista] = await Promise.all([pyynto('kisa', { kysely: { id } }), seurat().catch(() => [])]);
    const malli = muunnaKisa(data);
    malli.seuraLyhenteet = seuraLyhenteet(lista);
    kisat.set(String(id), malli);
    return malli;
  };
  const muisti = async (id) => kisat.get(String(id)) || lataa(id);

  async function tallennaOsallistujat(id, rivit, poista = []) {
    const v = await pyynto('tallennaOsallistujat', { runko: { id, rivit, poista } });
    const malli = await muisti(id);
    const lahteet = new Map(malli.osallistujat.map((o) => [o.id, o.lahde]));
    // Maksun tarkistus tulee ilmoittautumisesta, ei osallistujan rivistä: pidetään se uudelleenrakennetuilla riveillä.
    const tarkistettavat = new Set(malli.osallistujat.filter((o) => o.maksuTarkistettava).map((o) => String(o.id)));
    // Palvelimen palauttamilla riveillä ei ole Sportti-ID:tä (se on henkilöllä): pidetään lähetetty tai aiempi.
    const sportit = new Map(malli.osallistujat.map((o) => [String(o.id), o.sporttiId]));
    rivit.forEach((r) => { if (r.id != null && 'sportti_id' in r) sportit.set(String(r.id), r.sportti_id || ''); });
    // Uudet rivit tunnistetaan nimestä (palvelin palauttaa ne lähetysjärjestyksessä, mutta ristiriidat puuttuvat välistä).
    const uudet = rivit.filter((r) => r.id == null);
    const tulos = (v.osallistujat || []).map((o) => {
      const x = osallistuja(o, lahteet);
      x.maksuTarkistettava = tarkistettavat.has(String(o.id));
      if (!x.sporttiId) {
        x.sporttiId = sportit.has(String(o.id)) ? sportit.get(String(o.id)) || '' : uudet.find((r) => r.nimi === o.nimi)?.sportti_id || '';
      }
      return x;
    });
    for (const o of tulos) {
      const vanha = malli.osallistujat.findIndex((x) => String(x.id) === String(o.id));
      if (vanha >= 0) malli.osallistujat[vanha] = { ...o, lahde: malli.osallistujat[vanha].lahde, maksuTarkistettava: malli.osallistujat[vanha].maksuTarkistettava };
    }
    return {
      osallistujat: tulos,
      ristiriidat: (v.ristiriidat || []).map((r) => ({ ...r, nykyinen: { ...r.nykyinen, sportti_id: r.nykyinen?.sportti_id ?? sportit.get(String(r.id)) } }))
    };
  }

  return {
    tyyppi: 'api',

    istunto: () => pyynto('istunto').then((d) => d?.kayttaja || null).catch((e) => { if (e instanceof OikeusVirhe) return null; throw e; }),
    kirjaudu: ({ idToken }) => pyynto('kirjaudu', { runko: { idToken } }).then((d) => d.kayttaja),
    kirjauduUlos: () => pyynto('kirjauduUlos', { runko: {} }),
    /** Kutsuu `fn({ luku })`:ää, kun palvelin hylkää pyynnön vanhentuneen istunnon takia. Palauttaa peruutusfunktion. */
    kunIstuntoVanhenee: (fn) => { istunnonKuuntelijat.add(fn); return () => istunnonKuuntelijat.delete(fn); },

    kilpailut: () => pyynto('kisat').then((d) => (d.kisat || []).map((k) => ({ ...k, rooli: ROOLI[k.rooli] || k.rooli }))),
    kilpailu: (id) => lataa(id),

    seurat: () => seurat().then((l) => l.map((x) => ({ nimi: x.nimi, lyhenne: x.lyhenne || '' }))),
    async tallennaSeurat(rivit) {
      await pyynto('tallennaSeurat', { runko: { seurat: rivit.map((r) => ({ nimi: r.nimi, lyhenne: r.lyhenne || '' })) } });
      seuraLupaus = null;
      const lista = await seurat();
      const lyhenteet = seuraLyhenteet(lista);
      for (const m of kisat.values()) m.seuraLyhenteet = lyhenteet;
      return lista.map((x) => ({ nimi: x.nimi, lyhenne: x.lyhenne || '' }));
    },

    // Ampujan tulokset kisojen yli (Ampujat-sivu) ja ampujarekisterin päivitys (pääkäyttäjä).
    ampujahaku: (haku) => pyynto('ampujahaku', { kysely: { haku } }),
    ampujarekisteri: () => pyynto('ampujarekisteri').then((d) => d.rekisteri),
    paivitaAmpujarekisteri: () => pyynto('paivitaAmpujarekisteri', { runko: {} }).then((d) => d.rekisteri),

    // Pääkäyttäjä hyväksyy järjestäjät, jotka saavat luoda omia kisoja (luontioikeus).
    jarjestajat: () => pyynto('jarjestajat').then((d) => d.jarjestajat || []),
    tallennaJarjestaja: (sahkoposti, luontioikeus) => pyynto('tallennaJarjestaja', { runko: { sahkoposti, luontioikeus } }).then((d) => d.jarjestaja),

    // Uusi kisa vanhan pohjalta yhdellä pyynnöllä (api/hallinta.js kopioiKisa).
    kopioiKilpailu: (lahde, valinnat) => pyynto('kopioiKisa', { runko: { lahde, ...valinnat } })
      .then((d) => ({ id: d.id, varoitukset: d.varoitukset || [] })),

    async luoKilpailu({ kilpailu, layoutit, asemat }) {
      const { id } = await pyynto('luoKisa', { runko: kilpailu });
      try {
        await pyynto('tallennaRakenne', { runko: { id, layoutit, asemat: asemat.map((a) => ({ nro: a.nro, layout_nro: a.layoutNro, maks: a.maks, toiseksi_paras: !!a.toinenParas })) } });
      } catch (e) {
        // Kilpailu on jo luotu: näkymä vie sen Radat-sivulle eikä uusi yritys tee toista kilpailua.
        return { id, rakenneVirhe: e.message };
      }
      return { id };
    },

    // ---------- Kiti (api/_lib/kiti.js) ----------
    // 50 kerrallaan: jokainen tarvitsee kaksi Kitin pyyntöä, joten iso kisa ei ylitä funktion aikarajaa.
    async kitiTuomarit(id, sporttiIdt) {
      const tilat = {};
      let osoite = '';
      for (let i = 0; i < sporttiIdt.length; i += 50) {
        const d = await pyynto('kitiTuomarit', { runko: { id, sporttiIdt: sporttiIdt.slice(i, i + 50) } });
        Object.assign(tilat, d.tilat || {});
        osoite = d.osoite;
      }
      return { tilat, osoite };
    },
    // Rivit lähetetään 15 kerrallaan, jotta yksi pyyntö ei ylitä funktion aikarajaa (Kiti ottaa rivin kerrallaan);
    // palvelin lopettaa myös itse aikarajan lähestyessä ja palauttaa lähettämättömät.
    async kitiLahetys(id, kitiKilpailu, rivit) {
      const tulokset = [];
      let osoite = '';
      for (let i = 0; i < rivit.length; i += ERA) {
        let d;
        try {
          d = await pyynto('kitiLahetys', { runko: { id, kitiKilpailu, rivit: rivit.slice(i, i + ERA) } });
        } catch (e) {
          // Aiemmat erät ovat jo Kitissä. Tämän erän rivit voivat olla osin perillä (vastaus katosi), joten niiden tila
          // on tuntematon eikä niitä lähetetä uudelleen automaattisesti; myöhemmät erät ovat lähettämättä.
          const loppu = Math.min(i + ERA, rivit.length);
          for (let j = i; j < loppu; j++) tulokset.push({ rivi: j + 1, ok: false, status: 0, virhe: `Tila ei tiedossa (${e.message}): tarkista Kitistä`, tuntematon: true });
          for (let j = loppu; j < rivit.length; j++) tulokset.push({ rivi: j + 1, ok: false, status: 0, virhe: `Ei lähetetty: ${e.message}`, lahettamatta: true });
          return { tulokset, osoite, keskeytyi: e.message };
        }
        osoite = d.osoite;
        tulokset.push(...(d.tulokset || []).map((t) => ({ ...t, rivi: t.rivi + i })));
      }
      return { tulokset, osoite };
    },

    // ---------- mobiilikirjaus ----------
    // Toiminnot sovittu tietokantahaaran kanssa (db/API.md): palvelin allekirjoittaa koodit ja PIN-koodit
    // salaisuudella KIRJAUS_SALAISUUS, joten selain ei näe sitä.
    async mobiiliTila(id) {
      const [tila, kortit, malli] = await Promise.all([
        mobiiliPyynto('kirjausTila', { kysely: { id } }), this.mobiiliKortit(id).catch(() => []), muisti(id)
      ]);
      const tapa = kirjaustapa(malli);
      // Compak-laitteen ja layoutpuhelimen kortit ovat tulossarakkeittain: kortteja ja valmiita radalle / layoutille.
      const maarat = new Map();
      if (tapa !== 'ryhma') {
        for (const k of kortit) {
          const m = maarat.get(k.sarake) || { kortteja: 0, valmiita: 0, viimeksi: '' };
          m.kortteja++;
          if (k.valmis) m.valmiita++;
          if (String(k.paivitetty) > m.viimeksi) m.viimeksi = String(k.paivitetty);
          maarat.set(k.sarake, m);
        }
      }
      const laitteet = {};
      for (const l of tila.laitteet || []) {
        const kohde = l.tyyppi === 'ryhma' ? `ryhma:${l.numero}` : `${tapa === 'layout' ? 'layout' : 'rata'}:${l.numero}`;
        laitteet[kohde] = {
          laite: l.haltija ? (l.laitteenNimi || 'laite') : '', nimi: l.laitteenNimi || '', otettu: l.otettu || '', sukupolvi: l.haltija || l.otettu ? 1 : 0,
          pinVirheet: 0, paperilla: l.paperilla || '', viimeksi: l.linjaPaivitetty || '', kortteja: 0, valmiita: 0
        };
      }
      for (const [sarake, m] of maarat) {
        const kohde = `${tapa === 'layout' ? 'layout' : 'rata'}:${sarake}`;
        laitteet[kohde] = { ...(laitteet[kohde] || { laite: '', nimi: '', sukupolvi: 0, paperilla: '' }), ...m, viimeksi: laitteet[kohde]?.viimeksi || m.viimeksi };
      }
      return { laitteet, nollattu: tila.nollattu || '' };
    },
    async mobiiliKoodit(id) {
      const d = await mobiiliPyynto('kirjausKoodit', { kysely: { id } });
      return (d.koodit || []).map((k) => ({
        kohde: `${k.tyyppi}:${k.numero}`, linkki: k.linkki, otsikko: k.tyyppi === 'layout' ? k.nimi : null,
        nimet: k.layoutit ? k.layoutit.map((l) => l.nimi) : null
      }));
    },
    // PIN-lista avaa myös väärien PIN-yritysten lukituksen niiltä, joilla on laite (kuten ScoringLibin lista).
    async vaihtoPinit(id) {
      const [d, tila] = await Promise.all([mobiiliPyynto('kirjausKoodit', { kysely: { id } }), mobiiliPyynto('kirjausTila', { kysely: { id } })]);
      const haltijat = new Set((tila.laitteet || []).filter((l) => l.haltija).map((l) => `${l.tyyppi === 'ryhma' ? 'ryhma' : 'laite'}:${l.numero}`));
      const pinit = [];
      for (const k of d.koodit || []) {
        const osat = k.layoutit ? k.layoutit.map((l) => ({ tyyppi: 'layout', numero: l.numero, pin: l.pin })) : [{ tyyppi: k.tyyppi, numero: k.numero, pin: k.pin }];
        for (const o of osat) {
          if (haltijat.has(`${o.tyyppi === 'ryhma' ? 'ryhma' : 'laite'}:${o.numero}`)) pinit.push({ kohde: `${o.tyyppi}:${o.numero}`, pin: o.pin, numero: o.numero });
        }
      }
      const avatut = await Promise.all(pinit.map((p) => mobiiliPyynto('kirjausPinVirheet', { runko: { id, numero: p.numero } }).then((v) => !!v.nollattu).catch(() => false)));
      return pinit.map((p, i) => ({ kohde: p.kohde, pin: p.pin, avattu: avatut[i] }));
    },
    async tallennaPaperitila(id, kohde, paperilla) {
      await mobiiliPyynto('kirjausPaperi', { runko: { id, numero: Number(String(kohde).split(':')[1]), paalle: !!paperilla } });
      return (await this.mobiiliTila(id)).laitteet;
    },
    async poistaKiekot(id, kiekot, { palauta = false } = {}) {
      const d = await mobiiliPyynto('kirjausPoistettuKiekko', { runko: { id, kiekot, palauta } });
      const malli = await lataa(id);
      // kortteja: muutetut aloitetut kortit; paivitetyt: pääsivun tulokset, jotka seurasivat korttia.
      return {
        kilpailu: malli.kilpailu, tulokset: malli.tulokset, kortteja: Number(d.kortteja) || 0, paivitetyt: (d.paivitetyt || []).length,
        tarkistettavat: d.tarkistettavat || [], nollaksiJaaneet: d.nollaksiJaaneet || []
      };
    },
    async nollaaMobiili(id) {
      await mobiiliPyynto('kirjausNollaa', { runko: { id } });
      const malli = await lataa(id);
      return { kilpailu: malli.kilpailu, mobiili: await this.mobiiliTila(id) };
    },
    mobiiliKortit: (id) => mobiiliPyynto('kirjausKortit', { kysely: { id } }).then((d) => (d.kortit || []).map((k) => ({
      sarake: k.sarake, nro: k.nro, nimi: k.nimi || '', tulos: k.tulos, valmis: !!k.valmis, paivitetty: k.paivitetty || ''
    }))),

    // ---------- kauden ranking ----------
    async tallennaRanking(id, { kisat, tulokset }) {
      await pyynto('tallennaRanking', { runko: { id, kisat, tulokset } });
      return lataa(id);
    },
    async paivitaRankingTaulukosta(id) {
      const tulos = await pyynto('paivitaRankingTaulukosta', { runko: { id } });
      return { tulos, kisa: await lataa(id) };
    },
    async luoRankingKausi({ kilpailu, kisat }) {
      // Kausi ja sen kisat yhdessä tapahtumassa: epäonnistunut luonti ei jätä tyhjää kautta.
      const { id } = await pyynto('luoKisa', { runko: { ...kilpailu, ranking: { kisat, tulokset: [] } } });
      return { id };
    },

    // API ei tarkista kilpailun versiota; versio kulkee mukana, jos se lisätään.
    paivitaKilpailu: (id, muutos) => pyynto('tallennaKisa', { runko: { id, muutokset: muutos } }).then((d) => d.kilpailu),
    // Vain testikilpailu; vahvistus = kilpailun nimi (api/hallinta.js poistaKisa).
    async poistaKilpailu(id, vahvistus) {
      const d = await pyynto('poistaKisa', { runko: { id, vahvistus } });
      kisat.delete(String(id));
      return d;
    },

    async tallennaRakenne(id, { layoutit, asemat }) {
      await pyynto('tallennaRakenne', { runko: { id, layoutit, asemat: asemat.map((a) => ({ nro: a.nro, layout_nro: a.layoutNro, maks: a.maks, toiseksi_paras: !!a.toinenParas })) } });
      return { layoutit, asemat };
    },

    async lisaaOsallistujat(id, rivit) {
      const malli = await muisti(id);
      let numero = Math.max(0, ...malli.osallistujat.map((o) => o.numero || 0));
      const { osallistujat } = await tallennaOsallistujat(id, rivit.map((r) => osallistujaApi({ ...r, numero: ++numero })));
      // Suomisportista tuodut kirjataan myös ilmoittautumisiksi (lähde ja maksun tarkistus ennakkomaksua varten).
      const suomisport = rivit.map((r, i) => ({ r, o: osallistujat[i] })).filter(({ r, o }) => o && r.lahde === 'SUOMISPORT');
      if (suomisport.length) {
        await pyynto('tallennaIlmoittautumiset', { runko: { id, rivit: suomisport.map(({ r, o }) => ({
          lahde: 'SUOMISPORT', nimi: r.nimi, sarja: r.sarja, seura: r.seura, sportti_id: r.sporttiId, lisatiedot: r.lisatietoja,
          maksu_tarkistettava: /tarkista maksu/i.test(r.huom || ''), siirretty: new Date().toISOString(), osallistuja_id: o.id
        })) } });
      }
      const tulos = osallistujat.map((o, i) => ({ ...o, lahde: rivit[i]?.lahde || 'KASIN' }));
      kisat.delete(String(id));
      return tulos;
    },

    async paivitaOsallistuja(id, o) {
      const { osallistujat, ristiriidat } = await tallennaOsallistujat(id, [osallistujaApi(o)]);
      if (ristiriidat.length) {
        const malli = await muisti(id);
        const lahteet = new Map(malli.osallistujat.map((x) => [x.id, x.lahde]));
        throw new RistiriitaVirhe('Joku muu muutti osallistujan tietoja.', osallistuja(ristiriidat[0].nykyinen, lahteet));
      }
      return osallistujat[0];
    },

    async poistaOsallistuja(id, oid) {
      await tallennaOsallistujat(id, [], [oid]);
      return null;
    },

    async tallennaJarjestys(id, jarjestys) {
      // Numero on yksikäsitteinen kisan sisällä, ja palvelin päivittää rivit yksi kerrallaan: vaihtuvat numerot
      // tyhjennetään ensin, jotta kaksi ampujaa voi vaihtaa numeroita.
      const malli = await muisti(id);
      const nyky = new Map(malli.osallistujat.map((o) => [String(o.id), o.numero]));
      const vaihtuvat = jarjestys.filter((j) => nyky.get(String(j.id)) !== j.numero);
      if (vaihtuvat.length) await tallennaOsallistujat(id, vaihtuvat.map((j) => ({ id: j.id, numero: null })));
      try {
        await tallennaOsallistujat(id, jarjestys.map(({ id: oid, numero, ryhma }) => ({ id: oid, numero, ryhma })));
      } catch (e) {
        // Toinen vaihe epäonnistui: palautetaan vanhat numerot, ettei kukaan jää ilman numeroa.
        if (vaihtuvat.length) await tallennaOsallistujat(id, vaihtuvat.map((j) => ({ id: j.id, numero: nyky.get(String(j.id)) ?? null }))).catch(() => {});
        await lataa(id).catch(() => {});
        throw e;
      }
      return (await lataa(id)).osallistujat;
    },

    async tallennaTulokset(id, muutokset) {
      const apiMuoto = (m) => ({ osallistuja_id: m.osallistujaId, asema_nro: m.asemaNro, osumat: m.osumat, versio: m.versio, avain: m.avain });
      let v;
      const virheet = [];
      try {
        v = await pyynto('tallennaTulokset', { runko: { id, muutokset: muutokset.map(apiMuoto) } });
      } catch (e) {
        // API hylkää koko erän yhden arvovirheen takia (400): lähetetään yksitellen, jotta muut tallentuvat.
        if (e instanceof VerkkoVirhe || e instanceof OikeusVirhe || muutokset.length < 2) {
          if (e instanceof VerkkoVirhe || e instanceof OikeusVirhe) throw e;
          return { tallennetut: [], ristiriidat: [], virheet: [{ avain: muutokset[0]?.avain, viesti: e.message }] };
        }
        v = { tallennetut: [], ristiriidat: [], ohitetut: [] };
        for (const m of muutokset) {
          try {
            const y = await pyynto('tallennaTulokset', { runko: { id, muutokset: [apiMuoto(m)] } });
            v.tallennetut.push(...(y.tallennetut || []));
            v.ristiriidat.push(...(y.ristiriidat || []));
            v.ohitetut.push(...(y.ohitetut || []));
          } catch (e2) {
            if (e2 instanceof VerkkoVirhe || e2 instanceof OikeusVirhe) throw e2;
            virheet.push({ avain: m.avain, viesti: e2.message });
          }
        }
      }
      const avaimet = new Map(muutokset.map((m) => [m.avain, m]));
      return {
        tallennetut: [
          ...(v.tallennetut || []).map((t) => ({ avain: t.avain, versio: t.versio })),
          // Jo aiemmin tallennettu avain (uudelleenlähetys): versio ei tiedossa, seuraava muutos ilman tarkistusta.
          ...(v.ohitetut || []).filter((t) => avaimet.has(t.avain)).map((t) => ({ avain: t.avain, versio: null }))
        ],
        ristiriidat: (v.ristiriidat || []).map((r) => ({ avain: r.avain, osallistujaId: r.osallistuja_id, asemaNro: r.asema_nro, nykyinen: { osumat: r.nykyinen?.osumat ?? null, versio: r.nykyinen?.versio ?? 0 } })),
        virheet
      };
    },

    async tallennaRatko(id, oid, { ratko1, ratko2 }) {
      // Oma kirjuritason toiminto: kirjoittaa vain ratko1/ratko2, joten myös tulossyöttö voi tallentaa ratkot.
      const malli = await muisti(id);
      const vanha = malli.osallistujat.find((o) => String(o.id) === String(oid));
      const { osallistujat, ristiriidat } = await pyynto('tallennaRatkot', {
        runko: { id, rivit: [{ id: oid, versio: vanha?.versio ?? null, ratko1: ratko1 ?? null, ratko2: ratko2 ?? null }] }
      });
      if (ristiriidat?.length) throw new RistiriitaVirhe('Joku muu muutti osallistujan tietoja. Lataa sivu uudelleen.');
      const uusi = osallistujat[0];
      if (vanha && uusi) Object.assign(vanha, { versio: uusi.versio });
      if (uusi) malli.ratkot[uusi.id] = { ratko1: uusi.ratko1 ?? null, ratko2: uusi.ratko2 ?? null };
      // Ratko nostaa osallistujan version: näkymä saa uuden version, ettei seuraava muokkaus ole ristiriita.
      return { ratko1: uusi?.ratko1 ?? null, ratko2: uusi?.ratko2 ?? null, osallistuja: uusi ? { id: uusi.id, versio: uusi.versio } : null };
    },

    async tallennaJoukkue(id, joukkue) {
      const malli = await muisti(id);
      const lista = joukkue.id ? malli.joukkueet.map((j) => (j.id === joukkue.id ? { ...j, ...joukkue } : j)) : [...malli.joukkueet, joukkue];
      await pyynto('tallennaJoukkueet', { runko: { id, joukkueet: lista.map((j) => ({ nimi: j.nimi, sarja: j.sarja, jasenet: j.jasenet.filter(Boolean) })) } });
      // Palvelin korvaa kaikki joukkueet (uudet id:t), joten näkymä saa koko listan.
      return (await lataa(id)).joukkueet;
    },

    async poistaJoukkue(id, jid) {
      const malli = await muisti(id);
      await pyynto('tallennaJoukkueet', { runko: { id, joukkueet: malli.joukkueet.filter((j) => j.id !== jid).map((j) => ({ nimi: j.nimi, sarja: j.sarja, jasenet: j.jasenet.filter(Boolean) })) } });
      return (await lataa(id)).joukkueet;
    },

    async tallennaAikataulu(id, paikat) {
      const malli = await muisti(id);
      await pyynto('tallennaAikataulu', { runko: { id, rivit: aikataulunRivit(paikat, malli.osallistujat) } });
      return paikat;
    },

    // Korvaa sarjan ottelut (tyhjä lista poistaa sarjan kaavion). Palauttaa kaikkien sarjojen ottelut.
    async tallennaFinaali(id, sarja, ottelut) {
      await pyynto('tallennaFinaali', { runko: { id, sarjat: [sarja], ottelut: ottelut.map(finaaliApi) } });
      return (await lataa(id)).finaali;
    },

    async siirraIlmoittautuneet(id, idt) {
      const malli = await muisti(id);
      const nimet = new Set(malli.osallistujat.map((o) => o.nimi.toLowerCase()));
      const siirrettavat = malli._ilmoittautumisetApi.filter((i) => idt.includes(i.id) && !i.siirretty && !i.varasija);
      const uudet = siirrettavat.filter((i) => !nimet.has(String(i.nimi).toLowerCase()));
      let numero = Math.max(0, ...malli.osallistujat.map((o) => o.numero || 0));
      const { osallistujat: lisatyt } = uudet.length
        ? await tallennaOsallistujat(id, uudet.map((i) => ({ numero: ++numero, nimi: i.nimi, sarja: i.sarja, seura: i.seura, sportti_id: i.sportti_id })))
        : { osallistujat: [] };
      const aika = new Date().toISOString();
      await pyynto('tallennaIlmoittautumiset', { runko: { id, rivit: siirrettavat.map((i) => ({ ...i, siirretty: aika, osallistuja_id: lisatyt[uudet.indexOf(i)]?.id ?? i.osallistuja_id })) } });
      const uusi = await lataa(id);
      return { lisatyt: uusi.osallistujat.filter((o) => lisatyt.some((l) => l.id === o.id)), ilmoittautumiset: uusi.ilmoittautumiset };
    },

    async paivitaIlmoittautuminen(id, muutos) {
      // API korvaa rivin kaikki kentät, joten mukaan lähtee koko rivi.
      const malli = await muisti(id);
      const rivi = malli._ilmoittautumisetApi.find((i) => i.id === muutos.id);
      if (!rivi) throw new Error('Ilmoittautumista ei löydy.');
      await pyynto('tallennaIlmoittautumiset', { runko: { id, rivit: [{ ...rivi, ...('varasija' in muutos ? { varasija: muutos.varasija } : {}) }] } });
      return (await lataa(id)).ilmoittautumiset.find((i) => i.id === muutos.id);
    },

    async kirjaaSaapuminen(id, oid, s) {
      // Peruminen on osallistujan tila (PERUTTU), jonka näkymä tallentaa erikseen; saapumisrivi poistetaan.
      if (s === null || s.peruttu) {
        await pyynto('tallennaSaapuminen', { runko: { id, osallistuja_id: oid, poista: true } });
        return s?.peruttu ? { peruttu: true } : null;
      }
      const v = await pyynto('tallennaSaapuminen', { runko: {
        id, osallistuja_id: oid, saapunut: s.saapunut ? new Date().toISOString() : null,
        maksutapa: s.maksutapa || null, summa: s.summa ?? null, maksutapa2: s.maksutapa2 || null, summa2: s.summa2 ?? null
      } });
      const r = v.saapuminen || {};
      return { saapunut: !!r.saapunut, aika: r.saapunut || r.muokattu, maksutapa: r.maksutapa || '', summa: r.summa, maksutapa2: r.maksutapa2 || '', summa2: r.summa2 };
    },

    async tallennaJasen(id, { sahkoposti, rooli }) {
      const malli = await muisti(id);
      const s = String(sahkoposti || '').trim().toLowerCase();
      const jasenet = malli.jasenet.filter((j) => j.sahkoposti !== s)
        .concat([{ sahkoposti: s, rooli, kirjautunut: !!malli.jasenet.find((j) => j.sahkoposti === s)?.kirjautunut }]);
      await pyynto('tallennaJasenet', { runko: { id, jasenet: jasenet.map((j) => ({ sahkoposti: j.sahkoposti, rooli: ROOLI_API[j.rooli] || j.rooli })) } });
      malli.jasenet = jasenet;
      return jasenet;
    },

    async poistaJasen(id, sahkoposti) {
      const malli = await muisti(id);
      const jasenet = malli.jasenet.filter((j) => j.sahkoposti !== sahkoposti);
      await pyynto('tallennaJasenet', { runko: { id, jasenet: jasenet.map((j) => ({ sahkoposti: j.sahkoposti, rooli: ROOLI_API[j.rooli] || j.rooli })) } });
      malli.jasenet = jasenet;
      return jasenet;
    },

    // Logot ja ohjeet: lataus lisää rivin listan loppuun, tallennus korvaa koko listan (järjestys ja poistot).
    async lataaMateriaali(id, { tyyppi, nimi, tiedosto }) {
      const v = await pyynto('lataaMateriaali', { runko: { id, tyyppi, nimi, tiedosto } });
      const malli = kisat.get(String(id));
      if (malli) malli.materiaalit = v.materiaalit;
      return v.materiaalit;
    },

    async tallennaMateriaalit(id, materiaalit) {
      // tunnetut: rivit, jotka tämä näkymä näki. Toisen järjestäjän sillä välin lataama rivi säilyy palvelimella.
      const malli = kisat.get(String(id));
      const tunnetut = (malli?.materiaalit || []).map((m) => m.id).filter((x) => x != null);
      const v = await pyynto('tallennaMateriaalit', { runko: { id, tunnetut, materiaalit: materiaalit.map(({ tyyppi, nimi, url }) => ({ tyyppi, nimi, url })) } });
      if (malli) malli.materiaalit = v.materiaalit;
      return v.materiaalit;
    },

    muutosloki: (id) => pyynto('loki', { kysely: { id } }).then((d) => (d.loki || []).map((r) => ({
      aika: r.luotu, kuka: r.kayttaja, taulu: r.taulu, vanha: r.vanha, uusi: r.uusi,
      kohde: r.taulu === 'tulos' && r.avain ? `${r.avain.osallistuja_id}:${r.avain.asema_nro}` : (r.avain?.id ?? r.avain?.osallistuja_id ?? r.avain?.sahkoposti ?? '')
    })))
  };
}
