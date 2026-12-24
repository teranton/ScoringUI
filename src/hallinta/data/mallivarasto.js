// src/hallinta/data/mallivarasto.js
// Tietovaraston malli: sama rajapinta kuin tietokannan API:lla (apiVarasto.js), mutta tiedot ovat selaimen
// muistissa ja localStoragessa. Näkymät rakennetaan tätä vasten, kunnes tietokantahaaran API on valmis.
// Versiot toimivat kuten tietokannassa: tallennus vanhalla versiolla palauttaa ristiriidan eikä kirjoita yli.

import { esimerkkiKilpailut } from './esimerkkiData.js';
import { RistiriitaVirhe, OikeusVirhe } from './virheet.js';
import { saa } from '../logiikka/oikeudet.js';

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
      tila.istunto = { sahkoposti: s, nimi, paakayttaja: tila.paakayttajat.includes(s) };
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
      return { ...muut, rooli: rooli(k) || 'omistaja', lokia: loki.length };
    }),

    luoKilpailu: ({ kilpailu, layoutit, asemat }) => toimi(() => {
      const i = kayttaja();
      const id = uusiId('k');
      tila.kilpailut[id] = {
        kilpailu: { ...kilpailu, id, versio: 1 },
        layoutit, asemat, osallistujat: [], tulokset: {}, ratkot: {}, joukkueet: [], aikataulu: [],
        ilmoittautumiset: [], saapumiset: {}, jasenet: [{ sahkoposti: i.sahkoposti, rooli: 'omistaja' }], loki: []
      };
      kirjaa(tila.kilpailut[id], 'kilpailu', id, null, kilpailu);
      return { id };
    }),

    paivitaKilpailu: (id, muutos, versio) => toimi(() => {
      const k = kisa(id, 'asetukset');
      if (versio !== k.kilpailu.versio) throw new RistiriitaVirhe('Joku muu muutti kilpailun tietoja. Lataa uudelleen.', k.kilpailu);
      const vanha = { ...k.kilpailu };
      k.kilpailu = { ...k.kilpailu, ...muutos, asetukset: { ...k.kilpailu.asetukset, ...(muutos.asetukset || {}) }, versio: versio + 1 };
      kirjaa(k, 'kilpailu', id, vanha, k.kilpailu);
      return k.kilpailu;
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

    tallennaJasen: (id, { sahkoposti, rooli: r }) => toimi(() => {
      const k = kisa(id, 'kayttajat');
      const s = String(sahkoposti || '').trim().toLowerCase();
      if (!s.includes('@')) throw new Error('Anna sähköpostiosoite.');
      const vanha = k.jasenet.find((j) => j.sahkoposti === s) || null;
      k.jasenet = k.jasenet.filter((j) => j.sahkoposti !== s).concat([{ sahkoposti: s, rooli: r }]);
      if (!k.jasenet.some((j) => j.rooli === 'omistaja')) throw new Error('Kilpailulla pitää olla omistaja.');
      kirjaa(k, 'jasen', s, vanha, { sahkoposti: s, rooli: r });
      return k.jasenet;
    }),

    poistaJasen: (id, sahkoposti) => toimi(() => {
      const k = kisa(id, 'kayttajat');
      const jaljelle = k.jasenet.filter((j) => j.sahkoposti !== sahkoposti);
      if (!jaljelle.some((j) => j.rooli === 'omistaja')) throw new Error('Viimeistä omistajaa ei voi poistaa.');
      kirjaa(k, 'jasen', sahkoposti, k.jasenet.find((j) => j.sahkoposti === sahkoposti), null);
      k.jasenet = jaljelle;
      return k.jasenet;
    }),

    muutosloki: (id, { maara = 200 } = {}) => toimi(() => kisa(id).loki.slice(0, maara)),

    /** Vain mallissa: palauttaa esimerkkitiedot. */
    async nollaa() {
      tila = { kilpailut: Object.fromEntries(esimerkkiKilpailut().map((k) => [k.kilpailu.id, k])), istunto: tila.istunto, paakayttajat: tila.paakayttajat };
      tallenna();
    }
  };
}
