// src/hallinta/data/mallivarasto.js
// Tietovaraston malli: sama rajapinta kuin tietokannan API:lla (apiVarasto.js), mutta tiedot ovat selaimen
// muistissa ja localStoragessa. Näkymät rakennetaan tätä vasten, kunnes tietokantahaaran API on valmis.
// Versiot toimivat kuten tietokannassa: tallennus vanhalla versiolla palauttaa ristiriidan eikä kirjoita yli.

import { esimerkkiKilpailut } from './esimerkkiData.js';
import { RistiriitaVirhe, OikeusVirhe } from './virheet.js';
import { saa } from '../logiikka/oikeudet.js';
import { seuraLyhenteet } from '../logiikka/tuonti.js';
import { koodiKohteet, poistetutArvoksi, poistetutListana } from '../logiikka/mobiili.js';
import { rankingLahde, tarkistaRankingSyote } from '../../tietokanta/ranking.js';
import { jasennaHaku, ryhmitteleAmpujat } from '../../tietokanta/ampujat.js';
import { kopionAsetukset } from '../logiikka/kisaKopio.js';

const AVAIN = 'tt-hallinta-malli-v1';

function syvakopio(x) {
  return x === undefined ? undefined : JSON.parse(JSON.stringify(x));
}

function selainTallennus() {
  return {
    lue() {
      try {
        return JSON.parse(globalThis.localStorage?.getItem(AVAIN) || 'null');
      } catch {
        return null;
      }
    },
    kirjoita(tila) {
      try {
        globalThis.localStorage?.setItem(AVAIN, JSON.stringify(tila));
      } catch {
        // täynnä tai yksityinen tila: tiedot pysyvät muistissa tämän sivun ajan
      }
    }
  };
}

export function muistiTallennus(alku = null) {
  let tila = alku;
  return { lue: () => tila, kirjoita: (t) => { tila = syvakopio(t); } };
}

/**
 * @param {{ tallennus?: {lue, kirjoita}, viive?: number, nyt?: () => string }} o
 */
export function luoMallivarasto({ tallennus = selainTallennus(), viive = 0, nyt = () => new Date().toISOString() } = {}) {
  let tila = tallennus.lue();
  if (!tila) {
    tila = { kilpailut: Object.fromEntries(esimerkkiKilpailut().map((k) => [k.kilpailu.id, k])), istunto: null, paakayttajat: [] };
    tallennus.kirjoita(tila);
  }
  let laskuri = 0;
  const uusiId = (etuliite) => `${etuliite}-${Date.now().toString(36)}-${(laskuri++).toString(36)}`;
  const odota = () => (viive ? new Promise((r) => setTimeout(r, viive)) : Promise.resolve());
  const tallenna = () => tallennus.kirjoita(tila);

  function kayttaja() {
    if (!tila.istunto) throw new OikeusVirhe('Kirjaudu sisään.');
    return tila.istunto;
  }

  function rooli(k) {
    const i = kayttaja();
    return k.jasenet.find((j) => j.sahkoposti === i.sahkoposti)?.rooli || null;
  }

  function kisa(id, toiminto = 'nayta') {
    const k = tila.kilpailut[id];
    if (!k) throw new Error('Kilpailua ei löydy.');
    if (!saa(rooli(k), toiminto, { paakayttaja: kayttaja().paakayttaja })) throw new OikeusVirhe('Sinulla ei ole oikeutta tähän.');
    return k;
  }

  // Jäsenlista ja tieto, onko jäsen kirjautunut (tietokannassa kayttaja.kirjautunut).
  function jasenetTiloineen(k) {
    const kirjautuneet = new Set(tila.kirjautuneet || []);
    return k.jasenet.map((j) => ({ ...j, kirjautunut: kirjautuneet.has(j.sahkoposti) }));
  }

  function kirjaa(k, taulu, kohde, vanha, uusi) {
    k.loki.unshift({ aika: nyt(), kuka: kayttaja().sahkoposti, taulu, kohde, vanha: syvakopio(vanha) ?? null, uusi: syvakopio(uusi) ?? null });
    if (k.loki.length > 2000) k.loki.length = 2000;
  }

  async function toimi(fn) {
    await odota();
    const tulos = fn();
    tallenna();
    return syvakopio(tulos);
  }

  return {
    tyyppi: 'malli',

    async istunto() {
      await odota();
      return syvakopio(tila.istunto);
    },

    // Mallissa Googlen tunnistetta ei tarkisteta: sähköposti riittää. Ensimmäinen kirjautuja on pääkäyttäjä.
    async kirjaudu({ sahkoposti, nimi = '' }) {
      await odota();
      const s = String(sahkoposti || '').trim().toLowerCase();
      if (!s.includes('@')) throw new Error('Anna sähköpostiosoite.');
      if (!tila.paakayttajat.length) tila.paakayttajat.push(s);
      const paakayttaja = tila.paakayttajat.includes(s);
      tila.istunto = { sahkoposti: s, nimi, paakayttaja, saaLuoda: paakayttaja || (tila.jarjestajat || []).includes(s) };
      tila.kirjautuneet = [...new Set([...(tila.kirjautuneet || []), s])];
      // Esimerkkikilpailut näkyvät kirjautujalle omistajana, jotta mallia voi kokeilla heti.
      for (const k of Object.values(tila.kilpailut)) {
        if (k.kilpailu.id.startsWith('esim-') && !k.jasenet.some((j) => j.sahkoposti === s)) k.jasenet.push({ sahkoposti: s, rooli: 'omistaja' });
      }
      tallenna();
      return syvakopio(tila.istunto);
    },

    async kirjauduUlos() {
      tila.istunto = null;
      tallenna();
    },

    // Mallin istunto ei vanhene (tallessa selaimessa).
    kunIstuntoVanhenee: () => () => {},

    kilpailut: () => toimi(() => {
      const i = kayttaja();
      return Object.values(tila.kilpailut)
        .filter((k) => i.paakayttaja || k.jasenet.some((j) => j.sahkoposti === i.sahkoposti))
        .map((k) => ({ ...k.kilpailu, rooli: rooli(k) || (i.paakayttaja ? 'omistaja' : null), osallistujia: k.osallistujat.filter((o) => !o.peruttu).length }))
        .sort((a, b) => String(b.alku).localeCompare(String(a.alku)));
    }),

    kilpailu: (id) => toimi(() => {
      const k = kisa(id);
      const { loki, ...muut } = k;
      muut.jasenet = jasenetTiloineen(k);
      return { ...muut, finaali: muut.finaali || [], rooli: rooli(k) || 'omistaja', lokia: loki.length, seuraLyhenteet: seuraLyhenteet(tila.seurat || []) };
    }),

    // Seurat ovat yhteiset kaikille kisoille (tietokannan taulu seura); vain pääkäyttäjä muokkaa.
    seurat: () => toimi(() => {
      kayttaja();
      return (tila.seurat || []).slice().sort((a, b) => a.nimi.localeCompare(b.nimi, 'fi'));
    }),

    tallennaSeurat: (rivit) => toimi(() => {
      if (!kayttaja().paakayttaja) throw new OikeusVirhe('Vain pääkäyttäjä muokkaa seuroja.');
      tila.seurat ||= [];
      for (const r of rivit) {
        const nimi = String(r.nimi || '').trim();
        if (!nimi) throw new Error('Seuran nimi puuttuu.');
        const lyhenne = String(r.lyhenne || '').trim();
        const vanha = tila.seurat.find((s) => s.nimi === nimi);
        if (vanha) vanha.lyhenne = lyhenne;
        else tila.seurat.push({ nimi, lyhenne });
      }
      return tila.seurat.slice().sort((a, b) => a.nimi.localeCompare(b.nimi, 'fi'));
    }),

    // Ampujahaku esikatselussa: Sportti-ID:n tai nimen ja seuran mukaan (tietokannassa ampujarekisteri), kisat joissa
    // käyttäjä on toimistossa tai omistaja.
    ampujahaku: (haku) => toimi(() => {
      const h = jasennaHaku(haku);
      if (!h) return { ampujat: [], rajattu: false };
      const i = kayttaja();
      const rivit = [];
      for (const k of Object.values(tila.kilpailut)) {
        if (!i.paakayttaja && !['omistaja', 'toimisto'].includes(rooli(k))) continue;
        const summa = (o) => {
          const osumat = k.asemat.map((a) => k.tulokset[`${o.id}:${a.nro}`]?.osumat).filter(Number.isInteger);
          return osumat.length ? osumat.reduce((x, y) => x + y, 0) : null;
        };
        const mukana = k.osallistujat.filter((o) => !o.peruttu && !o.tulostila && summa(o) !== null);
        for (const o of k.osallistujat) {
          const nimi = String(o.nimi || '').toLowerCase();
          if (h.sporttiId ? String(o.sporttiId || '') !== h.sporttiId : !h.sanat.every((s) => nimi.includes(s))) continue;
          const tulos = summa(o);
          // Sarja Y = kaikki ampujat (Tulokset Y), kuten api/_lib/ampujahaku.js.
          const onY = (x) => String(x.sarja || '').trim().toUpperCase() === 'Y';
          const sarja = onY(o) ? mukana : mukana.filter((x) => !onY(x) && x.sarja === o.sarja);
          const ok = mukana.includes(o);
          rivit.push({ id: o.id, henkilo_id: o.sporttiId || null, sportti_id: o.sporttiId || null, henkilo_nimi: o.nimi, nimi: o.nimi,
            sarja: o.sarja, seura: o.seura, tila: o.peruttu ? 'PERUTTU' : 'MUKANA', tulostila: o.tulostila || null, tulos,
            sija: ok ? sarja.filter((x) => summa(x) > tulos).length + 1 : null, sarjassa: sarja.length,
            kilpailu_id: k.kilpailu.id, kilpailu: k.kilpailu.nimi, alku: k.kilpailu.alku, loppu: k.kilpailu.loppu,
            tyyppi: k.kilpailu.tyyppi, paikka: k.kilpailu.paikka, maks: k.asemat.reduce((x, a) => x + (a.maks || 0), 0) });
        }
      }
      return { ampujat: ryhmitteleAmpujat(rivit), rajattu: false };
    }),
    ampujarekisteri: () => toimi(() => {
      if (!kayttaja().paakayttaja) throw new OikeusVirhe('Vain pääkäyttäjä päivittää ampujarekisterin.');
      return { osallistujia: 0, varmat: 0, NIMI_SEURA: 0, NIMI: 0, REKISTERI: 0, epaselvat: 0, uusiaHenkiloita: 0, muuttuvia: 0 };
    }),
    paivitaAmpujarekisteri: () => toimi(() => ({ osallistujia: 0, varmat: 0, NIMI_SEURA: 0, NIMI: 0, REKISTERI: 0, epaselvat: 0, uusiaHenkiloita: 0, muuttuvia: 0 })),

    // Pääkäyttäjän hyväksymät järjestäjät (luontioikeus), kuten tietokannan kayttaja.luontioikeus.
    jarjestajat: () => toimi(() => {
      if (!kayttaja().paakayttaja) throw new OikeusVirhe('Vain pääkäyttäjä näkee järjestäjät.');
      const kirjautuneet = new Set(tila.kirjautuneet || []);
      const kaikki = [...new Set([...tila.paakayttajat, ...(tila.jarjestajat || [])])].sort();
      return kaikki.map((s) => ({
        sahkoposti: s, nimi: null, paakayttaja: tila.paakayttajat.includes(s), luontioikeus: (tila.jarjestajat || []).includes(s),
        kirjautunut: kirjautuneet.has(s) ? nyt() : null,
        omistaja: Object.values(tila.kilpailut).filter((k) => k.jasenet.some((j) => j.sahkoposti === s && j.rooli === 'omistaja')).length
      }));
    }),

    tallennaJarjestaja: (sahkoposti, luontioikeus) => toimi(() => {
      if (!kayttaja().paakayttaja) throw new OikeusVirhe('Vain pääkäyttäjä hyväksyy järjestäjiä.');
      const s = String(sahkoposti || '').trim().toLowerCase();
      if (!s.includes('@')) throw new Error('Anna sähköpostiosoite.');
      tila.jarjestajat = (tila.jarjestajat || []).filter((x) => x !== s).concat(luontioikeus ? [s] : []);
      return { sahkoposti: s, nimi: null, paakayttaja: tila.paakayttajat.includes(s), luontioikeus: !!luontioikeus, kirjautunut: null };
    }),

    luoKilpailu: ({ kilpailu, layoutit, asemat }) => toimi(() => {
      const i = kayttaja();
      if (!i.paakayttaja && !(tila.jarjestajat || []).includes(i.sahkoposti)) throw new OikeusVirhe('Kisan luonti vaatii pääkäyttäjän hyväksynnän.');
      const id = uusiId('k');
      tila.kilpailut[id] = {
        kilpailu: { ...kilpailu, id, versio: 1 },
        layoutit, asemat, osallistujat: [], tulokset: {}, ratkot: {}, joukkueet: [], aikataulu: [],
        ilmoittautumiset: [], saapumiset: {}, jasenet: [{ sahkoposti: i.sahkoposti, rooli: 'omistaja' }], loki: []
      };
      kirjaa(tila.kilpailut[id], 'kilpailu', id, null, kilpailu);
      return { id };
    }),

    // Kuten api/hallinta.js kopioiKisa: radat, asemat, asetukset ja valinnoilla materiaalit ja järjestäjät, ei ampujia.
    kopioiKilpailu: (lahdeId, v) => toimi(() => {
      const i = kayttaja();
      if (!i.paakayttaja && !(tila.jarjestajat || []).includes(i.sahkoposti)) throw new OikeusVirhe('Kisan luonti vaatii pääkäyttäjän hyväksynnän.');
      const lahde = kisa(lahdeId, 'asetukset');
      if (lahde.kilpailu.tyyppi === 'RANKING') throw new Error('Ranking-kausi jatkuu Ranking-sivun Seuraava kausi -toiminnolla.');
      if (v.jasenet && !i.paakayttaja && rooli(lahde) !== 'omistaja') throw new OikeusVirhe('Järjestäjät kopioi vanhan kisan omistaja.');
      // Ampujat uusin id:in; tuloksineen myös asematulokset, ratkot, joukkueet ja finaali (api/hallinta.js kopioiAmpujat).
      const testinAmpujat = (l, { ampujat, tulokset }) => {
        if (!ampujat) return { osallistujat: [], tulokset: {}, ratkot: {}, joukkueet: [] };
        const idt = new Map(l.osallistujat.map((o) => [String(o.id), uusiId('o')]));
        const uusi = (x) => (x == null ? x : idt.get(String(x)) ?? null);
        const osallistujat = l.osallistujat.map((o) => ({ ...syvakopio(o), id: uusi(o.id), huom: '', versio: 1, ...(tulokset ? {} : { tulostila: '' }) }));
        if (!tulokset) return { osallistujat, tulokset: {}, ratkot: {}, joukkueet: [] };
        const kopioTulokset = Object.fromEntries(Object.entries(l.tulokset || {}).map(([solu, t]) => {
          const [o, a] = solu.split(':');
          return [`${uusi(o)}:${a}`, { ...t, versio: 1 }];
        }));
        const ratkot = Object.fromEntries(Object.entries(l.ratkot || {}).map(([o, r]) => [uusi(o), syvakopio(r)]));
        const joukkueet = (l.joukkueet || []).map((j) => ({ ...syvakopio(j), id: uusiId('j'), jasenet: (j.jasenet || []).map(uusi) }));
        const finaali = (l.finaali || []).map((f) => ({ ...syvakopio(f), osallistujaA: uusi(f.osallistujaA), osallistujaB: uusi(f.osallistujaB) }));
        return { osallistujat, tulokset: kopioTulokset, ratkot, joukkueet, finaali };
      };
      if ((v.ampujat || v.tulokset) && !v.testi) throw new Error('Ampujat ja tulokset kopioidaan vain testikilpailuun.');
      const id = uusiId('k');
      const muut = v.jasenet ? lahde.jasenet.filter((j) => j.sahkoposti !== i.sahkoposti) : [];
      const yhteiset = new Set(lahde.kilpailu.asetukset?.NUMEROLAPPU_POHJA ? [String(lahde.kilpailu.asetukset.NUMEROLAPPU_POHJA)] : []);
      const kilpailu = {
        ...syvakopio(lahde.kilpailu), id, versio: 1, nimi: v.nimi, alku: v.alku, loppu: v.loppu || v.alku, paikka: v.paikka ?? lahde.kilpailu.paikka,
        piilotettu: v.piilotettu !== false, testi: !!v.testi, sheet_id: null, testikopio: v.ampujat || v.tulokset ? lahdeId : null,
        asetukset: kopionAsetukset(lahde.kilpailu.asetukset, { alku: v.alku, yhteisetPohjat: yhteiset, tulokset: !!v.tulokset })
      };
      tila.kilpailut[id] = {
        kilpailu, layoutit: syvakopio(lahde.layoutit), asemat: syvakopio(lahde.asemat),
        ...testinAmpujat(lahde, { ampujat: v.ampujat || v.tulokset, tulokset: !!v.tulokset }), aikataulu: [],
        ilmoittautumiset: [], saapumiset: {}, materiaalit: v.materiaalit ? syvakopio(lahde.materiaalit || []).map((m) => ({ ...m, id: uusiId('m') })) : [],
        jasenet: [{ sahkoposti: i.sahkoposti, rooli: 'omistaja' }, ...syvakopio(muut)], loki: []
      };
      kirjaa(tila.kilpailut[id], 'kilpailu', id, null, { kopio: lahdeId, nimi: v.nimi });
      return { id, varoitukset: [] };
    }),

    // Kauden ranking kuten api/hallinta.js tallennaRanking: vain tietokantakausi, kisat ja tulokset korvataan.
    tallennaRanking: (id, syote) => toimi(() => {
      const k = kisa(id, 'asetukset');
      if (k.kilpailu.tyyppi !== 'RANKING') throw new Error('Kisa ei ole ranking.');
      if (rankingLahde(k.kilpailu) !== 'TIETOKANTA') throw new Error('Kauden lähde on taulukko.');
      const uusi = tarkistaRankingSyote(syote);
      kirjaa(k, 'ranking', id, k.ranking || null, uusi);
      k.ranking = uusi;
      const { loki, ...muut } = k;
      return { ...muut, rooli: rooli(k) || 'omistaja', lokia: loki.length, seuraLyhenteet: seuraLyhenteet(tila.seurat || []) };
    }),
    paivitaRankingTaulukosta: async () => {
      await odota();
      throw new Error('Esimerkkitilassa taulukkoa ei lueta.');
    },
    luoRankingKausi: ({ kilpailu, kisat }) => toimi(() => {
      const i = kayttaja();
      if (!i.paakayttaja) throw new OikeusVirhe('Vain pääkäyttäjä luo kisoja.');
      const id = uusiId('k');
      tila.kilpailut[id] = {
        kilpailu: { ...kilpailu, id, versio: 1 }, layoutit: [], asemat: [], osallistujat: [], tulokset: {}, ratkot: {}, joukkueet: [], aikataulu: [],
        ilmoittautumiset: [], saapumiset: {}, jasenet: [{ sahkoposti: i.sahkoposti, rooli: 'omistaja' }], loki: [],
        ranking: tarkistaRankingSyote({ kisat, tulokset: [] })
      };
      kirjaa(tila.kilpailut[id], 'kilpailu', id, null, kilpailu);
      return { id };
    }),

    paivitaKilpailu: (id, muutos, versio) => toimi(() => {
      const k = kisa(id, 'asetukset');
      if (versio !== k.kilpailu.versio) throw new RistiriitaVirhe('Joku muu muutti kilpailun tietoja. Lataa uudelleen.', k.kilpailu);
      if ('testi' in muutos && !muutos.testi && k.kilpailu.testikopio) throw new Error('Kilpailuun on kopioitu toisen kilpailun ampujat, joten se pysyy testikilpailuna.');
      const vanha = { ...k.kilpailu };
      k.kilpailu = { ...k.kilpailu, ...muutos, asetukset: { ...k.kilpailu.asetukset, ...(muutos.asetukset || {}) }, versio: versio + 1 };
      kirjaa(k, 'kilpailu', id, vanha, k.kilpailu);
      return k.kilpailu;
    }),

    // Kuten api/hallinta.js poistaKisa: omistaja, vain testikilpailu, vahvistus = nimi.
    poistaKilpailu: (id, vahvistus) => toimi(() => {
      const k = kisa(id, 'poista');
      if (!k.kilpailu.testi) throw new Error('Vain testikilpailun voi poistaa. Merkitse kilpailu testiksi Asetuksissa.');
      if (k.kilpailu.sheet_id) throw new Error('Taulukosta tuotua kilpailua ei poisteta.');
      if (String(vahvistus ?? '').trim() !== String(k.kilpailu.nimi).trim()) throw new Error('Vahvista poisto kirjoittamalla kilpailun nimi.');
      delete tila.kilpailut[id];
      return { poistettu: id, nimi: k.kilpailu.nimi, osallistujia: k.osallistujat.length, ampujia: 0, tiedostoja: 0 };
    }),

    tallennaRakenne: (id, { layoutit, asemat }) => toimi(() => {
      const k = kisa(id, 'asetukset');
      kirjaa(k, 'rakenne', id, { layoutit: k.layoutit, asemat: k.asemat }, { layoutit, asemat });
      k.layoutit = layoutit;
      k.asemat = asemat;
      return { layoutit, asemat };
    }),

    lisaaOsallistujat: (id, rivit) => toimi(() => {
      const k = kisa(id, 'osallistujat');
      let numero = Math.max(0, ...k.osallistujat.map((o) => o.numero || 0));
      const uudet = rivit.map((r) => ({ peruttu: false, tuomari: false, huom: '', lahde: 'KASIN', ryhma: null, ...r, id: uusiId('o'), numero: ++numero, versio: 1 }));
      k.osallistujat.push(...uudet);
      uudet.forEach((u) => kirjaa(k, 'osallistuja', u.id, null, u));
      return uudet;
    }),

    paivitaOsallistuja: (id, o) => toimi(() => {
      const k = kisa(id, 'osallistujat');
      const i = k.osallistujat.findIndex((x) => x.id === o.id);
      if (i < 0) throw new Error('Osallistujaa ei löydy.');
      const nyky = k.osallistujat[i];
      if (o.versio !== nyky.versio) throw new RistiriitaVirhe(`${nyky.nimi}: joku muu muutti tietoja.`, nyky);
      k.osallistujat[i] = { ...nyky, ...o, versio: nyky.versio + 1 };
      kirjaa(k, 'osallistuja', o.id, nyky, k.osallistujat[i]);
      return k.osallistujat[i];
    }),

    poistaOsallistuja: (id, osallistujaId) => toimi(() => {
      const k = kisa(id, 'osallistujat');
      const o = k.osallistujat.find((x) => x.id === osallistujaId);
      if (!o) return null;
      if (Object.keys(k.tulokset).some((avain) => avain.startsWith(`${osallistujaId}:`))) {
        throw new Error(`${o.nimi}: ampujalla on tuloksia. Merkitse hänet perutuksi poiston sijaan.`);
      }
      k.osallistujat = k.osallistujat.filter((x) => x.id !== osallistujaId);
      k.joukkueet.forEach((j) => { j.jasenet = j.jasenet.map((m) => (m === osallistujaId ? null : m)); });
      kirjaa(k, 'osallistuja', osallistujaId, o, null);
      return null;
    }),

    // Arvonta ja ryhmien muokkaus: numerot ja ryhmät kerralla (taulukossa nimet siirrettiin riveille).
    tallennaJarjestys: (id, jarjestys) => toimi(() => {
      const k = kisa(id, 'ryhmat');
      const vanha = k.osallistujat.map(({ id: oid, numero, ryhma }) => ({ id: oid, numero, ryhma }));
      const uusi = new Map(jarjestys.map((j) => [j.id, j]));
      k.osallistujat = k.osallistujat.map((o) => (uusi.has(o.id) ? { ...o, numero: uusi.get(o.id).numero, ryhma: uusi.get(o.id).ryhma, versio: o.versio + 1 } : o))
        .sort((a, b) => (a.numero || 0) - (b.numero || 0));
      kirjaa(k, 'jarjestys', id, vanha, jarjestys);
      return k.osallistujat;
    }),

    /**
     * Tulosten tallennus erissä. Muutos = { osallistujaId, asemaNro, osumat (null = tyhjä), versio (0 = uusi), avain }.
     * `avain` tekee uudelleenlähetyksestä turvallisen: jo tallennettu avain kuitataan kirjoittamatta.
     * Palauttaa { tallennetut: [{avain, versio}], ristiriidat: [{avain, nykyinen: {osumat, versio}}] }.
     */
    tallennaTulokset: (id, muutokset) => toimi(() => {
      const k = kisa(id, 'tulokset');
      k.kuitatut ||= {};
      const maksit = new Map(k.asemat.map((a) => [a.nro, a.maks]));
      const tallennetut = [];
      const ristiriidat = [];
      const virheet = [];
      for (const m of muutokset) {
        if (k.kuitatut[m.avain]) {
          tallennetut.push({ avain: m.avain, versio: k.kuitatut[m.avain] });
          continue;
        }
        const solu = `${m.osallistujaId}:${m.asemaNro}`;
        const nyky = k.tulokset[solu] || { osumat: null, versio: 0 };
        if (m.osumat !== null && (m.osumat < 0 || m.osumat > (maksit.get(m.asemaNro) ?? Infinity))) {
          virheet.push({ avain: m.avain, viesti: `Asemalla ${m.asemaNro} enintään ${maksit.get(m.asemaNro)}.` });
          continue;
        }
        if (m.versio !== nyky.versio) {
          ristiriidat.push({ avain: m.avain, osallistujaId: m.osallistujaId, asemaNro: m.asemaNro, nykyinen: nyky });
          continue;
        }
        const uusi = { osumat: m.osumat, versio: nyky.versio + 1, kuka: kayttaja().sahkoposti, aika: nyt() };
        if (m.osumat === null) delete k.tulokset[solu];
        else k.tulokset[solu] = uusi;
        k.kuitatut[m.avain] = uusi.versio;
        kirjaa(k, 'tulos', solu, nyky.osumat, m.osumat);
        tallennetut.push({ avain: m.avain, versio: uusi.versio });
      }
      return { tallennetut, ristiriidat, virheet };
    }),

    tallennaRatko: (id, osallistujaId, { ratko1, ratko2 }) => toimi(() => {
      const k = kisa(id, 'tulokset');
      const vanha = k.ratkot[osallistujaId] || {};
      k.ratkot[osallistujaId] = { ratko1: ratko1 ?? null, ratko2: ratko2 ?? null };
      kirjaa(k, 'ratko', osallistujaId, vanha, k.ratkot[osallistujaId]);
      return k.ratkot[osallistujaId];
    }),

    tallennaJoukkue: (id, joukkue) => toimi(() => {
      const k = kisa(id, 'joukkueet');
      if (!joukkue.id) {
        const uusi = { ...joukkue, id: uusiId('j'), versio: 1 };
        k.joukkueet.push(uusi);
        kirjaa(k, 'joukkue', uusi.id, null, uusi);
        return k.joukkueet;
      }
      const i = k.joukkueet.findIndex((j) => j.id === joukkue.id);
      const nyky = k.joukkueet[i];
      if (!nyky) throw new Error('Joukkuetta ei löydy.');
      if (joukkue.versio !== nyky.versio) throw new RistiriitaVirhe(`${nyky.nimi}: joku muu muutti joukkuetta.`, nyky);
      k.joukkueet[i] = { ...nyky, ...joukkue, versio: nyky.versio + 1 };
      kirjaa(k, 'joukkue', joukkue.id, nyky, k.joukkueet[i]);
      return k.joukkueet;
    }),

    poistaJoukkue: (id, joukkueId) => toimi(() => {
      const k = kisa(id, 'joukkueet');
      const j = k.joukkueet.find((x) => x.id === joukkueId);
      k.joukkueet = k.joukkueet.filter((x) => x.id !== joukkueId);
      kirjaa(k, 'joukkue', joukkueId, j, null);
      return k.joukkueet;
    }),

    tallennaFinaali: (id, sarja, ottelut) => toimi(() => {
      const k = kisa(id, 'finaali');
      const vanhat = (k.finaali || []).filter((o) => o.sarja === sarja);
      kirjaa(k, 'finaali', sarja, vanhat, ottelut);
      k.finaali = [...(k.finaali || []).filter((o) => o.sarja !== sarja), ...ottelut.map((o, i) => ({ ...o, otteluNro: i + 1 }))];
      return k.finaali;
    }),

    tallennaAikataulu: (id, paikat) => toimi(() => {
      const k = kisa(id, 'aikataulu');
      kirjaa(k, 'aikataulu', id, { paikkoja: k.aikataulu.length }, { paikkoja: paikat.length });
      k.aikataulu = paikat;
      return paikat;
    }),

    // Ilmoittautuneet pääsivulle (ScoringLib Ilmoittautumiset.js): siirretty-aika merkitään, varasijalla olevat ohitetaan.
    siirraIlmoittautuneet: (id, ilmoittautumisIdt) => toimi(() => {
      const k = kisa(id, 'osallistujat');
      const aika = nyt();
      const nimet = new Set(k.osallistujat.map((o) => o.nimi.toLowerCase()));
      let numero = Math.max(0, ...k.osallistujat.map((o) => o.numero || 0));
      const lisatyt = [];
      for (const ilm of k.ilmoittautumiset) {
        if (!ilmoittautumisIdt.includes(ilm.id) || ilm.siirretty || ilm.varasija) continue;
        if (!nimet.has(ilm.nimi.toLowerCase())) {
          const o = { id: uusiId('o'), numero: ++numero, nimi: ilm.nimi, sarja: ilm.sarja, seura: ilm.seura, sporttiId: '', ryhma: null, lahde: ilm.lahde, huom: '', tuomari: false, peruttu: false, versio: 1 };
          k.osallistujat.push(o);
          lisatyt.push(o);
          kirjaa(k, 'osallistuja', o.id, null, o);
        }
        ilm.siirretty = aika;
      }
      return { lisatyt, ilmoittautumiset: k.ilmoittautumiset };
    }),

    paivitaIlmoittautuminen: (id, ilmoittautuminen) => toimi(() => {
      const k = kisa(id, 'osallistujat');
      const i = k.ilmoittautumiset.findIndex((x) => x.id === ilmoittautuminen.id);
      if (i < 0) throw new Error('Ilmoittautumista ei löydy.');
      kirjaa(k, 'ilmoittautuminen', ilmoittautuminen.id, k.ilmoittautumiset[i], ilmoittautuminen);
      k.ilmoittautumiset[i] = { ...k.ilmoittautumiset[i], ...ilmoittautuminen };
      return k.ilmoittautumiset[i];
    }),

    kirjaaSaapuminen: (id, osallistujaId, saapuminen) => toimi(() => {
      const k = kisa(id, 'saapuminen');
      const vanha = k.saapumiset[osallistujaId] || null;
      if (saapuminen === null) delete k.saapumiset[osallistujaId];
      else k.saapumiset[osallistujaId] = { ...saapuminen, aika: nyt(), kuka: kayttaja().sahkoposti };
      kirjaa(k, 'saapuminen', osallistujaId, vanha, saapuminen);
      return k.saapumiset[osallistujaId] || null;
    }),

    // Logot ja ohjeet. Mallissa tiedosto tallentuu data-osoitteena selaimeen (tietokannassa Vercel Blobiin).
    lataaMateriaali: (id, { tyyppi, nimi, tiedosto, mime }) => toimi(() => {
      const k = kisa(id, 'asetukset');
      k.materiaalit ||= [];
      const rivi = { id: uusiId('m'), tyyppi, nimi: String(nimi || '').trim() || tyyppi, url: `data:${mime || 'application/octet-stream'};base64,${tiedosto}`, jarjestys: k.materiaalit.length };
      k.materiaalit.push(rivi);
      kirjaa(k, 'materiaali', rivi.id, null, { ...rivi, url: '(tiedosto)' });
      return k.materiaalit;
    }),

    tallennaMateriaalit: (id, materiaalit) => toimi(() => {
      const k = kisa(id, 'asetukset');
      const vanha = k.materiaalit || [];
      k.materiaalit = materiaalit.map((m, i) => ({ id: m.id ?? uusiId('m'), tyyppi: m.tyyppi, nimi: m.nimi, url: m.url, jarjestys: i }));
      kirjaa(k, 'materiaali', id, vanha.map((m) => m.nimi), k.materiaalit.map((m) => m.nimi));
      return k.materiaalit;
    }),

    tallennaJasen: (id, { sahkoposti, rooli: r }) => toimi(() => {
      const k = kisa(id, 'kayttajat');
      const s = String(sahkoposti || '').trim().toLowerCase();
      if (!s.includes('@')) throw new Error('Anna sähköpostiosoite.');
      const vanha = k.jasenet.find((j) => j.sahkoposti === s) || null;
      k.jasenet = k.jasenet.filter((j) => j.sahkoposti !== s).concat([{ sahkoposti: s, rooli: r }]);
      if (!k.jasenet.some((j) => j.rooli === 'omistaja')) throw new Error('Kilpailulla pitää olla omistaja.');
      kirjaa(k, 'jasen', s, vanha, { sahkoposti: s, rooli: r });
      return jasenetTiloineen(k);
    }),

    poistaJasen: (id, sahkoposti) => toimi(() => {
      const k = kisa(id, 'kayttajat');
      const jaljelle = k.jasenet.filter((j) => j.sahkoposti !== sahkoposti);
      if (!jaljelle.some((j) => j.rooli === 'omistaja')) throw new Error('Viimeistä omistajaa ei voi poistaa.');
      kirjaa(k, 'jasen', sahkoposti, k.jasenet.find((j) => j.sahkoposti === sahkoposti), null);
      k.jasenet = jaljelle;
      return jasenetTiloineen(k);
    }),

    // ---------- mobiilikirjaus (Mobiilikirjaus.js) ----------
    // Mallissa koodit ja PIN-koodit eivät ole allekirjoitettuja: ne näyttävät oikeilta, mutta laite ei hyväksy niitä.

    mobiiliTila: (id) => toimi(() => {
      const k = kisa(id, 'mobiili');
      return { laitteet: k.mobiili?.laitteet || {}, nollattu: k.mobiili?.nollattu || '' };
    }),

    mobiiliKoodit: (id) => toimi(() => {
      const k = kisa(id, 'mobiili');
      const pohja = globalThis.location?.origin || 'https://tulospalvelu.example';
      return koodiKohteet(k).map((x) => ({ kohde: x.kohde, linkki: `${pohja}/kirjaus.html#k=malli.${encodeURIComponent(id)}.${x.kohde}`, otsikko: null, nimet: null }));
    }),

    vaihtoPinit: (id) => toimi(() => {
      const k = kisa(id, 'mobiili');
      const tulos = [];
      for (const [kohde, l] of Object.entries(k.mobiili?.laitteet || {})) {
        if (!l.laite) continue;
        let h = 0;
        for (const c of `${id}|${kohde}|${l.sukupolvi}`) h = (h * 31 + c.charCodeAt(0)) >>> 0;
        tulos.push({ kohde, pin: String(h % 10000).padStart(4, '0'), avattu: l.pinVirheet >= 10 });
        l.pinVirheet = 0;
      }
      return tulos;
    }),

    tallennaPaperitila: (id, kohde, paperilla) => toimi(() => {
      const k = kisa(id, 'mobiili');
      k.mobiili ||= { laitteet: {}, nollattu: '' };
      const l = (k.mobiili.laitteet[kohde] ||= { sukupolvi: 0 });
      const vanha = l.paperilla || '';
      l.paperilla = paperilla ? new Date(Date.parse(nyt())).toLocaleString('fi-FI', { timeZone: 'Europe/Helsinki' }) : '';
      kirjaa(k, 'mobiili', kohde, { paperilla: vanha }, { paperilla: l.paperilla });
      return k.mobiili.laitteet;
    }),

    // Poistetut kiekot (PoistetutKiekot.js): kiekot "3/12, 3/13" lisätään tai palautetaan. Tietokannassa sama
    // toiminto merkitsee kiekon nollaksi aloitetuilla korteilla; mallissa kortteja ei ole.
    poistaKiekot: (id, kiekot, { palauta = false } = {}) => toimi(() => {
      const k = kisa(id, 'mobiili');
      const vanha = k.kilpailu.asetukset.POISTETUT_KIEKOT || '';
      const muutettavat = poistetutListana(kiekot);
      const sama = (a, b) => a.sarake === b.sarake && a.kiekko === b.kiekko;
      const lista = poistetutListana(vanha).filter((p) => !muutettavat.some((m) => sama(m, p)));
      const arvo = poistetutArvoksi(palauta ? lista : [...lista, ...muutettavat]);
      k.kilpailu = { ...k.kilpailu, asetukset: { ...k.kilpailu.asetukset, POISTETUT_KIEKOT: arvo }, versio: k.kilpailu.versio + 1 };
      kirjaa(k, 'asetukset', 'POISTETUT_KIEKOT', vanha, arvo);
      return { kilpailu: k.kilpailu, tulokset: k.tulokset, kortteja: 0, paivitetyt: 0, tarkistettavat: [], nollaksiJaaneet: [] };
    }),

    mobiiliKortit: (id) => toimi(() => kisa(id, 'mobiili').mobiili?.kortit || []),

    nollaaMobiili: (id) => toimi(() => {
      const k = kisa(id, 'mobiiliNollaus');
      const nollattu = new Date(Date.parse(nyt())).toISOString().slice(0, 19).replace('T', ' ');
      kirjaa(k, 'mobiili', 'nollaus', k.mobiili || null, { nollattu });
      k.mobiili = { laitteet: {}, nollattu };
      k.kilpailu = { ...k.kilpailu, asetukset: { ...k.kilpailu.asetukset, MOBIILI_NOLLATTU: nollattu, POISTETUT_KIEKOT: '' }, versio: k.kilpailu.versio + 1 };
      return { kilpailu: k.kilpailu, mobiili: k.mobiili };
    }),

    // ---------- Kiti ----------
    // Mallissa Kitiin ei oteta yhteyttä: tuomarikortit keksitään Sportti-ID:stä ja lähetys vain lasketaan.
    kitiTuomarit: (id, sporttiIdt) => toimi(() => {
      kisa(id, 'kiti');
      const tilat = {};
      for (const sid of sporttiIdt) {
        const n = Number(String(sid).slice(-3)) % 4;
        tilat[sid] = n === 0 ? { tila: 'EI_KORTTIA', teksti: 'Ei digikorttia (Haulikko)' }
          : n === 1 ? { tila: 'VANHENTUNUT', teksti: 'Tuomari: I (Haulikko) (VANHENTUNUT)', voimassa: '2025-12-31' }
            : { tila: 'VOIMASSA', teksti: `Tuomari: ${n === 2 ? 'I' : 'II'} (Haulikko)`, voimassa: '2028-12-31' };
      }
      return { tilat, osoite: 'malli' };
    }),

    kitiLahetys: (id, kitiKilpailu, rivit) => toimi(() => {
      const k = kisa(id, 'kiti');
      const tulokset = rivit.map((r, i) => (r.sport_id || r.team_members
        ? { rivi: i + 1, ok: true, status: 201, virhe: '' }
        : { rivi: i + 1, ok: false, status: 0, virhe: 'Urheilijaa ei löydy Sportti-ID:llä (tyhjä)' }));
      kirjaa(k, 'kiti', String(kitiKilpailu), null, { lahetetty: tulokset.filter((t) => t.ok).length });
      return { tulokset, osoite: 'malli' };
    }),

    muutosloki: (id, { maara = 200 } = {}) => toimi(() => kisa(id).loki.slice(0, maara)),

    /** Vain mallissa: palauttaa esimerkkitiedot. */
    async nollaa() {
      tila = { kilpailut: Object.fromEntries(esimerkkiKilpailut().map((k) => [k.kilpailu.id, k])), istunto: tila.istunto, paakayttajat: tila.paakayttajat, jarjestajat: tila.jarjestajat, kirjautuneet: tila.kirjautuneet, seurat: tila.seurat };
      tallenna();
    }
  };
}
