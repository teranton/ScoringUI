// Kisasimulaattorin ajo: Compak-kisa mobiilikirjauksella alusta loppuun. Jokaisella radalla on kirjaaja ja laite
// (simulaatio/laite.js), joka kirjaa kiekot linjan järjestyksessä kisan totuudesta (simulaatio/kisa.js), tekee välillä
// virheitä ja korjaa ne, ja lähettää kortit kuten oikea laite (valmis asema heti, muuten 10 s viiveellä, tarkistus minuutin
// välein). Käsikirjoitus lisää häiriöt: verkko pois, laite rikki (PIN-vaihto), luovutus, QR-siirto, paperi.
// Palvelimena on api/kirjaus.js (yksi tai useampi palvelinilmentymä, kuten Vercelissä), taulukkona MuistiTaulukko.
// Aika on simuloitu (mock.timers, Date): yksi askel on ASKEL_MS. Käytetään node:testin kautta (simulaatio.test.js, simuloi.js).
import { mock } from 'node:test';
import { MuistiTaulukko } from './taulukko.js';
import { luoKisa, satunnainen } from './kisa.js';
import { SimLaite } from './laite.js';
import { tarkistaKisa } from './tarkistus.js';
import { linjanTilanneTilasta } from '../src/kirjaus/laiteTila.js';
import { seuraavatAmpujat } from '../src/kirjaus/linja.js';
import { lahetysViive } from '../src/kirjaus/lahetys.js';

export const ASKEL_MS = 2000;
// Laitteen lähetysviiveet: src/kirjaus/lahetys.js (lahetysViive) ja KirjausApp.jsx TARKISTUS_VALI_MS.
const TARKISTUS_VALI_MS = 60000;
const SYNKRONOINTI_VALI_MS = 15000;
const JONON_PAIVITYS_MS = 2 * 60 * 1000;
// Kirjaajan tahti: yksi kiekko keskimäärin näin usein (Compak: noin 25 kiekkoa 3 minuutissa linjalla).
const KIEKKO_MS = 7000;

export const SALAISUUS = 'simulaatio-salaisuus-joka-on-riittavan-pitka';
export const SHEET_ID = '1simulaatioKisaAbcdefghijklmnopqrstuvwxyz01';

let nykyinen = null;
// Ajossa oleva simulaatio (googleAuth-korvike lukee siitä taulukon ja kirjuritilien määrän).
export const asetaNykyinen = (sim) => { nykyinen = sim; };
let ymparisto = null;

// Moduulien korvaus (Google ja rekisteri) ja palvelinilmentymät. Kutsutaan kerran prosessissa ennen ajoja.
export async function valmisteleYmparisto({ instansseja = 3 } = {}) {
  if (ymparisto) return ymparisto;
  process.env.KIRJAUS_SALAISUUS = SALAISUUS;
  const googleStatus = (error) => Number(error?.response?.status || error?.status || error?.code) || undefined;
  const googleViesti = (error) => JSON.stringify(error?.response?.data || error?.message || '');
  // Kuten googleAuth.js: 429 yritetään kerran uudelleen.
  const pyyntoUudelleenyrittaen = async (req, opts) => {
    try {
      return await req(opts);
    } catch (error) {
      if (googleStatus(error) !== 429) throw error;
      return req(opts);
    }
  };
  mock.module('../api/_lib/googleAuth.js', { namedExports: {
    onKiintioVirhe: (error) => googleStatus(error) === 429,
    googleStatus,
    googleViesti,
    onKirjuriMaaritetty: () => true,
    kirjurienMaara: () => nykyinen?.kirjureita || 1,
    pyyntoUudelleenyrittaen,
    haeKirjuriAsiakas: async (i = 0) => nykyinen.taulukko.asiakas(i),
    haeGoogleAsiakas: () => { throw new Error('simulaatio: lukijatiliä ei käytetä'); }
  } });
  mock.module('../api/_lib/sheetAllowlist.js', { namedExports: {
    torjuEiSallittuSheetId: async (sheetId, res) => {
      if (sheetId === SHEET_ID) return false;
      res.status(403).json({ error: 'ei rekisterissä' });
      return true;
    }
  } });
  // Erilliset moduuli-ilmentymät = erilliset palvelinilmentymät (oma välilehtimuisti ja jono), kuten Vercelissä.
  const { vaihtoPin } = await import('../api/_lib/kirjausHaltija.js');
  // Kirjuritilien valitsin luodaan kerran moduulia kohden (tilien määrä ympäristöstä), joten jokaisella tilimäärällä on omat
  // moduuli-ilmentymänsä.
  const sarjat = new Map();
  const kasittelijat = async (kirjureita) => {
    if (!sarjat.has(kirjureita)) {
      const lista = [];
      for (let i = 0; i < instansseja; i++) lista.push(await import(`../api/kirjaus.js?instanssi=${i}&kirjureita=${kirjureita}`));
      sarjat.set(kirjureita, lista);
    }
    return sarjat.get(kirjureita);
  };
  ymparisto = { kasittelijat, vaihtoPin };
  return ymparisto;
}

export function kutsuKasittelijaa(kasittelija, { method, toiminto, koodi, headers = {}, body, kysely = {} }) {
  const res = {
    statusCode: 0, body: null,
    setHeader() {},
    status(s) { this.statusCode = s; return this; },
    json(b) { this.body = b; return this; },
    end() { return this; }
  };
  // JSON-kierros: laite lähettää tekstinä, palvelin vastaa tekstinä.
  const req = { method, query: { toiminto, ...kysely }, headers: { authorization: `Bearer ${koodi}`, ...headers }, body: body === undefined ? undefined : JSON.parse(JSON.stringify(body)) };
  return kasittelija(req, res).then(() => ({ status: res.statusCode, data: JSON.parse(JSON.stringify(res.body)) }));
}

// Kirjaaja: radan laite ja kesken olevat virheet. Virheellinen merkintä korjataan perumalla heti tai myöhemmin kiekkoon.
export class Kirjaaja {
  constructor(sim, sarake, laite) {
    this.sim = sim;
    this.sarake = sarake;
    this.laite = laite;
    this.seuraavaKiekko = 0;
    this.korjattavat = [];
    this.viimeksiTarkistettu = 0;
  }
}

export class Simulaatio {
  // asetukset: luoKisa-asetukset sekä virheTn (kirjaajan väärä merkintä), huomaaHeti (peruu heti), instansseja,
  // kirjureita, viive, googleVirheet { kiintio, palvelin }, kadonneetVastaukset, kelloErot { sarake: ms }, kasikirjoitus.
  constructor(asetukset = {}) {
    this.asetukset = { siemen: 1, virheTn: 0.02, huomaaHeti: 0.7, kirjureita: 1, viive: 3, googleVirheet: {}, kadonneetVastaukset: 0, ...asetukset };
    this.rnd = satunnainen(this.asetukset.siemen);
    this.kirjureita = this.asetukset.kirjureita;
    this.tapahtumat = [];
    this.laitteita = 0;
    // Käsikirjoituksen tahalliset, korjaamattomat kirjaajan virheet (tarkistus erottaa ne järjestelmän virheistä).
    this.tunnetutVirheet = [];
  }

  kirjaa(teksti) {
    this.tapahtumat.push(`${new Date(Date.now()).toISOString().slice(11, 19)} ${teksti}`);
  }

  async alusta() {
    const { kasittelijat, vaihtoPin } = await valmisteleYmparisto();
    nykyinen = this;
    this.kasittelijat = await kasittelijat(this.kirjureita);
    this.vaihtoPin = vaihtoPin;
    this.kisa = luoKisa({ ...this.asetukset, sheetId: SHEET_ID, salaisuus: SALAISUUS });
    this.taulukko = new MuistiTaulukko({
      id: SHEET_ID, valilehdet: this.kisa.valilehdet, satunnainen: this.rnd, viive: this.asetukset.viive, virheet: this.asetukset.googleVirheet,
      kiintio: this.asetukset.kiintio === undefined ? 60 : this.asetukset.kiintio
    });
    for (const k of this.kasittelijat) k.tyhjennaKirjausMuisti();
    this.kirjaajat = [];
    for (let s = 1; s <= this.kisa.radat; s++) this.kirjaajat.push(new Kirjaaja(this, s, this.uusiLaite(s)));
    for (const k of this.kirjaajat) await k.laite.avaa();
  }

  // Uusi laite radalle; jokainen pyyntö menee satunnaiselle palvelinilmentymälle.
  uusiLaite(sarake, { kelloEro } = {}) {
    this.laitteita++;
    const tunnus = `sim-laite-${this.laitteita}`;
    return new SimLaite({
      tunnus, nimi: `Puhelin ${this.laitteita}`, koodi: this.kisa.koodi(sarake), satunnainen: this.rnd,
      kelloEro: kelloEro ?? this.asetukset.kelloErot?.[sarake] ?? 0,
      kadonneetVastaukset: this.asetukset.kadonneetVastaukset,
      api: (opts) => kutsuKasittelijaa(this.kasittelijat[Math.floor(this.rnd() * this.kasittelijat.length)].default, opts)
    });
  }

  pin(sarake) {
    const rivi = this.taulukko.rivit('MOBIILI_LAITTEET')[sarake] || [];
    return this.vaihtoPin({ sheetId: SHEET_ID, sarake, sukupolvi: Number(rivi[1]) || 0 }, SALAISUUS);
  }

  // Yksi kirjaajan askel: kiekko, korjaus tai ei mitään. Palauttaa true, jos radalla on vielä kirjattavaa.
  kirjaajanAskel(k) {
    const laite = k.laite;
    if (this.tauolla) return true;
    if (!laite.voiKirjata()) return true;
    // Aiemmin huomaamatta jäänyt virhe korjataan (ampuja huomauttaa aseman jälkeen).
    const korjaus = k.korjattavat.find((v) => v.aika <= Date.now());
    if (korjaus) {
      k.korjattavat = k.korjattavat.filter((v) => v !== korjaus);
      laite.korjaa(korjaus.nro, korjaus.i, korjaus.oikea);
      return true;
    }
    if (Date.now() < k.seuraavaKiekko) return true;
    const kohta = laite.kohta();
    if (!kohta) return k.korjattavat.length > 0;
    // Saapumatta jäänyt, jota toimisto ei ole vielä poistanut (tai laite ei ole lukenut jonoa): kirjaaja ohittaa hänet.
    if (this.eiSaapuneet?.has(kohta.nro) && !/[XO]/.test(laite.tila.kortit[kohta.nro]?.merkit || '')) {
      laite.ohita(kohta.nro);
      this.kirjaa(`Rata ${k.sarake}: kirjaaja ohitti ampujan ${kohta.nro} (ei saapunut)`);
      return true;
    }
    const oikea = this.kisa.totuus[k.sarake]?.[kohta.nro]?.[kohta.i];
    if (!oikea) throw new Error(`Rata ${k.sarake}: laite tarjoaa ampujaa ${kohta.nro} kiekkoon ${kohta.i + 1}, jota ei ole aikataulussa`);
    const vaara = this.rnd() < this.asetukset.virheTn;
    laite.merkitse(vaara ? (oikea === 'X' ? 'O' : 'X') : oikea);
    if (vaara) {
      if (this.rnd() < this.asetukset.huomaaHeti) {
        laite.peru();
        laite.merkitse(oikea);
      } else {
        k.korjattavat.push({ nro: kohta.nro, i: kohta.i, oikea, aika: Date.now() + 20000 + Math.floor(this.rnd() * 60000) });
      }
    }
    k.seuraavaKiekko = Date.now() + Math.floor(KIEKKO_MS * (0.5 + this.rnd()));
    return true;
  }

  // Laitteen lähetys kuten KirjausApp: valmis asema 1,5 s, keskeneräinen 10 s, tarkistus minuutin välein.
  async lahetys(k) {
    const laite = k.laite;
    if (!laite.verkossa) return;
    // Radan laite näyttää "Laite korvattu", vaikka rata on vapaa (esim. luovutuksen vastaus katosi, mutta palvelin
    // vapautti radan): kirjaaja painaa Ota rata takaisin tälle laitteelle.
    if (laite.tila.korvattu?.vapaa && Date.now() - (k.takaisinYritetty || 0) >= 10000) {
      k.takaisinYritetty = Date.now();
      this.kirjaa(`Rata ${k.sarake}: ${laite.tunnus} ottaa vapaan radan takaisin`);
      await laite.ota();
      return;
    }
    // KirjausApp otaHeti: rata on tämän laitteen, mutta avain puuttuu (esim. nollaus poisti sen oton jälkeen), tai rata on
    // vapaa ja siirtolinkki odottaa: avain haetaan heti.
    const h = laite.tila.avaus?.haltija;
    if (h && !laite.tila.korvattu && !laite.tila.luovutettu && !laite.tila.haltija && h.tamaLaite && !h.oma
      && Date.now() - (k.otaHetiYritetty || 0) >= 10000) {
      k.otaHetiYritetty = Date.now();
      this.kirjaa(`Rata ${k.sarake}: ${laite.tunnus} hakee radan avaimen uudelleen`);
      await laite.ota();
      return;
    }
    // Avaus epäonnistui (esim. Googlen tilapäinen virhe): laite ei yritä itse uudelleen verkon ollessa päällä, vaan
    // näyttää virheen ja Yritä uudelleen -painikkeen. Kirjaaja painaa sitä.
    if (!laite.tila.avaus) {
      if (Date.now() - (k.avausYritetty || 0) >= 10000) {
        k.avausYritetty = Date.now();
        this.kirjaa(`Rata ${k.sarake}: kirjaaja painaa Yritä uudelleen`);
        await laite.avaa();
      }
      return;
    }
    // Jono ajan tasalle 2 min välein (KirjausApp JONON_PAIVITYS_MS: aikatauluun tai pääsivulle lisätyt ampujat).
    if (Date.now() - (k.jonoLuettu || 0) >= JONON_PAIVITYS_MS) {
      k.jonoLuettu = Date.now();
      await laite.avaa();
    }
    const muutoksesta = laite.viimeisinMuutos === null ? Infinity : Date.now() - laite.viimeisinMuutos;
    const odottavat = laite.lahettamatta();
    const asemaValmis = Object.values(laite.tila.kortit).some((c) => !c.lahetetty && [...c.merkit].filter((m) => m !== '-').length % 5 === 0);
    // Ensimmäisen lähettämättömän merkinnän aika (KirjausApp odottaaAlkaenRef).
    if (odottavat === 0) k.odottaaAlkaen = null;
    else if (k.odottaaAlkaen == null) k.odottaaAlkaen = laite.viimeisinMuutos ?? Date.now();
    const viive = lahetysViive({ heti: asemaValmis, odottaaAlkaen: k.odottaaAlkaen, nyt: laite.viimeisinMuutos ?? Date.now() });
    // Epäonnistunut lähetys yritetään uudelleen seuraavan merkinnän jälkeen tai 15 s välein (SYNKRONOINTI_VALI_MS).
    const uusiMuutos = (laite.viimeisinMuutos ?? 0) > (k.viimeksiYritetty ?? 0);
    const saaYrittaa = uusiMuutos || Date.now() - (k.viimeksiYritetty ?? 0) >= SYNKRONOINTI_VALI_MS;
    if (odottavat > 0 && saaYrittaa && muutoksesta >= viive) {
      k.viimeksiYritetty = Date.now();
      await laite.laheta();
      k.odottaaAlkaen = null;
    } else if (Date.now() - k.viimeksiTarkistettu >= TARKISTUS_VALI_MS) {
      k.viimeksiTarkistettu = Date.now();
      await laite.laheta({ pakota: true });
    }
  }

  // Ajaa kisan loppuun. kasikirjoitus: [{ aika: ms alusta, toimi: async (sim) => {} }].
  async aja({ kasikirjoitus = [], maksimiAika = 8 * 3600 * 1000 } = {}) {
    const alku = Date.now();
    const odottavat = [...kasikirjoitus].sort((a, b) => a.aika - b.aika);
    let kesken = true;
    while (kesken || odottavat.length > 0) {
      while (odottavat.length > 0 && odottavat[0].aika <= Date.now() - alku) {
        const t = odottavat.shift();
        this.kirjaa(t.kuvaus || 'käsikirjoitus');
        await t.toimi(this);
      }
      // Korvattu laite palaa verkkoon (akku ladattu) ja lähettää vielä merkintänsä.
      for (const p of (this.palaavat || []).filter((x) => x.aika <= Date.now())) await this.palaa(p);
      kesken = false;
      for (const k of this.kirjaajat) kesken = this.kirjaajanAskel(k) || kesken;
      await Promise.all(this.kirjaajat.map((k) => this.lahetys(k)));
      mock.timers.tick(ASKEL_MS);
      if (Date.now() - alku > maksimiAika) throw new Error('Simulaatio ei päättynyt aikarajassa (linja jumissa?)');
    }
    // Loppu: haltijat verkkoon, ja korvatut laitteet, joiden paluu olisi ollut viimeisen laukauksen jälkeen, palaavat nyt
    // (niiden merkintöjen pitää tulla perille). Vain laitteet, jotka eivät palaa lainkaan, jäävät pois verkosta.
    for (const k of this.kirjaajat) k.laite.verkossa = true;
    for (const p of [...(this.palaavat || [])]) await this.palaa(p);
    for (let kierros = 0; kierros < 10; kierros++) {
      for (const k of this.kirjaajat) {
        for (const laite of [k.laite, ...(k.vanhat || [])]) await laite.laheta({ pakota: true });
      }
      mock.timers.tick(ASKEL_MS);
    }
    this.kesto = Date.now() - alku;
    return tarkistaKisa(this);
  }

  async palaa(p) {
    this.palaavat = this.palaavat.filter((x) => x !== p);
    p.laite.verkossa = true;
    // Uudelleen käynnistetty sovellus (akku ladattu) avaa radan ensin; auki pysynyt sovellus lähettää heti ('online').
    this.kirjaa(`${p.laite.tunnus} palasi verkkoon${p.uudelleenkaynnistys ? ' (sovellus käynnistettiin uudelleen)' : ''}`);
    if (p.uudelleenkaynnistys) await p.laite.avaa();
    await p.laite.laheta({ pakota: true });
    if (!p.uudelleenkaynnistys) await p.laite.avaa();
  }

  // Käsikirjoituksen toimet.
  // Laite hajoaa (akku): uusi laite ottaa radan kilpailutoimiston PIN-koodilla. Vanha voi palata myöhemmin (palaa).
  async vaihdaPinilla(sarake, { palaaMs = null, uudelleenkaynnistys = false } = {}) {
    const k = this.kirjaajat[sarake - 1];
    const vanha = k.laite;
    vanha.verkossa = false;
    k.vanhat = [...(k.vanhat || []), vanha];
    const uusi = this.uusiLaite(sarake);
    await uusi.avaa();
    // Kirjaaja yrittää uudelleen, jos palvelin vastaa virheellä (esim. Googlen tilapäinen virhe).
    let tulos;
    for (let yritys = 0; yritys < 5 && !tulos?.ok; yritys++) {
      if (yritys > 0) mock.timers.tick(5000);
      tulos = await uusi.ota({ pin: this.pin(sarake) });
      if (tulos.status === 403 || tulos.status === 423) break;
    }
    if (!tulos.ok) throw new Error(`PIN-otto epäonnistui radalla ${sarake}: ${tulos.virhe}`);
    k.laite = uusi;
    if (palaaMs !== null) {
      this.palaavat = [...(this.palaavat || []), { laite: vanha, aika: Date.now() + palaaMs, uudelleenkaynnistys }];
    }
  }

  // Radan luovutus toiselle puhelimelle (verkossa): vanha luovuttaa, uusi skannaa radan koodin.
  async luovuta(sarake) {
    const k = this.kirjaajat[sarake - 1];
    const tulos = await k.laite.luovuta();
    if (!tulos.ok) {
      this.kirjaa(`Rata ${sarake}: luovutus epäonnistui (${tulos.virhe}), jatketaan vanhalla laitteella`);
      return;
    }
    k.vanhat = [...(k.vanhat || []), k.laite];
    const uusi = this.uusiLaite(sarake);
    await uusi.avaa();
    await uusi.laheta();
    k.laite = uusi;
  }

  // QR-siirto: vanha laite ilman verkkoa näyttää siirtolinkin, uusi lukee sen ja ottaa radan.
  async siirraQr(sarake) {
    const k = this.kirjaajat[sarake - 1];
    const vanha = k.laite;
    vanha.verkossa = false;
    const linkki = vanha.siirtoLinkki();
    const uusi = this.uusiLaite(sarake);
    uusi.lueSiirtoLinkki(linkki);
    await uusi.avaa();
    let tulos;
    for (let yritys = 0; yritys < 5 && !tulos?.ok; yritys++) {
      if (yritys > 0) mock.timers.tick(5000);
      tulos = await uusi.ota();
      if (tulos.status === 403 || tulos.status === 409) break;
    }
    if (!tulos.ok) throw new Error(`QR-siirto epäonnistui radalla ${sarake}: ${tulos.virhe}`);
    k.vanhat = [...(k.vanhat || []), vanha];
    k.laite = uusi;
  }

  // Kirjaaja merkitsee nykyisen kiekon väärin eikä huomaa sitä (esim. juuri ennen kuin laite hajoaa).
  vaaraMerkinta(sarake) {
    const laite = this.kirjaajat[sarake - 1].laite;
    const kohta = laite.kohta();
    if (!kohta) return null;
    const oikea = this.kisa.totuus[sarake][kohta.nro][kohta.i];
    const merkki = oikea === 'X' ? 'O' : 'X';
    laite.merkitse(merkki);
    this.tunnetutVirheet.push({ sarake, nro: kohta.nro, i: kohta.i, merkki });
    return kohta;
  }

  // Ampuja keskeyttää radan kesken: laite merkitsee hänet keskeyttäneeksi, loput kiekot jäävät ampumatta.
  keskeyta(sarake, nro) {
    const k = this.kirjaajat[sarake - 1];
    const merkit = k.laite.tila.kortit[nro]?.merkit || '-'.repeat(25);
    k.laite.keskeyta(nro);
    // Totuus: ammutut kiekot jäävät, loput tyhjiksi (kortti ei valmistu, pääsivulle ei tulosta).
    this.kisa.totuus[sarake][nro] = [...merkit].map((m, i) => (m === '-' ? '-' : this.kisa.totuus[sarake][nro][i])).join('');
    // Huomaamatta jääneet virheet jäävät keskeyttäneen kortille (ihmisen virhe, ei järjestelmän).
    for (const v of k.korjattavat.filter((x) => x.nro === nro)) {
      this.tunnetutVirheet.push({ sarake, nro, i: v.i, merkki: v.oikea === 'X' ? 'O' : 'X' });
    }
    k.korjattavat = k.korjattavat.filter((v) => v.nro !== nro);
  }

  // Rata jatkuu paperilla: laite siirtää radan paperille. Linjalla olevat ja seuraavat lisaa ampujaa ampuvat radan
  // paperikortille (tulos pääsivulle kilpailutoimistossa), sitten rata palaa mobiiliin (mobiiliin).
  async paperille(sarake, { lisaa = 3 } = {}) {
    const k = this.kirjaajat[sarake - 1];
    const laite = k.laite;
    // Kuten valikosta: viimeiset merkinnät lähetetään ensin.
    for (let i = 0; i < 3 && laite.lahettamatta() > 0; i++) await laite.laheta();
    const { jono, vuorot, ohitettavat, tilanne } = linjanTilanneTilasta(laite.tila);
    const linjalla = (tilanne?.linja || []).map((l) => l.nro);
    const seuraavat = seuraavatAmpujat(jono, vuorot, tilanne, laite.tila.kortit, ohitettavat).map((a) => a.nro).filter((n) => !linjalla.includes(n));
    const paperilla = [...new Set([...linjalla, ...seuraavat.slice(0, lisaa)])];
    let tulos;
    for (let yritys = 0; yritys < 5 && !tulos?.ok; yritys++) {
      if (yritys > 0) mock.timers.tick(5000);
      tulos = await laite.paperi(true);
    }
    if (!tulos.ok) throw new Error(`Rata ${sarake}: paperille siirto epäonnistui (${tulos.virhe})`);
    // Kirjaajan huomaamattomat virheet näille ampujille korjataan paperilla, ei mobiilikortille (mobiilikortti jää väärin).
    for (const v of k.korjattavat.filter((x) => paperilla.includes(x.nro))) {
      this.tunnetutVirheet.push({ sarake, nro: v.nro, i: v.i, merkki: v.oikea === 'X' ? 'O' : 'X' });
    }
    k.korjattavat = k.korjattavat.filter((v) => !paperilla.includes(v.nro));
    k.paperilla = [...new Set([...(k.paperilla || []), ...paperilla])];
    this.kirjaa(`Rata ${sarake}: paperilla ${paperilla.join(', ')}`);
  }

  // Kilpailutoimisto kirjoittaa paperikorttien tulokset pääsivulle, ja laite jatkaa mobiilina.
  async mobiiliin(sarake) {
    const k = this.kirjaajat[sarake - 1];
    const paa = this.taulukko.rivit('OSALLISTUJAT+TULOKSET');
    const c = paa[0].map(String).indexOf(String(sarake));
    this.paperiTulokset = this.paperiTulokset || {};
    this.paperiTulokset[sarake] = this.paperiTulokset[sarake] || {};
    for (const nro of k.paperilla || []) {
      const tulos = [...this.kisa.totuus[sarake][nro]].filter((m) => m === 'X').length;
      const rivi = paa.find((r, i) => i > 0 && Number(r[0]) === nro);
      rivi[c] = tulos;
      this.paperiTulokset[sarake][nro] = tulos;
    }
    // Kirjaaja yrittää uudelleen, jos yhteys katkesi (Kirjausta ei saatu jatkumaan, yritä uudelleen).
    let tulos;
    for (let yritys = 0; yritys < 5 && !tulos?.ok; yritys++) {
      if (yritys > 0) mock.timers.tick(5000);
      tulos = await k.laite.paperi(false);
    }
    if (!tulos.ok) throw new Error(`Rata ${sarake}: mobiiliin palaaminen epäonnistui (${tulos.virhe})`);
    this.kirjaa(`Rata ${sarake}: jatkuu mobiilina, paperiValmiit ${JSON.stringify(k.laite.tila.paperiValmiit)}`);
  }

  // Myöhään ilmoittautunut: kilpailutoimisto lisää ampujan pääsivulle (suurin numero + 1); laite lisää hänet jokaisen
  // radan jonon perään (radanJono lisaaMyohaiset), joten hän ampuu kaikki radat.
  // peruttu: ilmoittautuminen peruttu (MAKSU-sarakkeessa PERUTTU), joten hän ei ammu eikä laite lisää häntä.
  myohainen({ peruttu = false } = {}) {
    const paa = this.taulukko.rivit('OSALLISTUJAT+TULOKSET');
    const nro = Math.max(...paa.slice(1).map((r) => Number(r[0]) || 0)) + 1;
    const nimi = `Myöhäinen ${nro}`;
    paa.push([nro, peruttu ? 'PERUTTU' : false, nimi, 'Y', 'SimSA', { kaava: '=SUM(G:H)', arvo: 0 }, ...Array(this.kisa.radat).fill('')]);
    if (peruttu) {
      this.kirjaa(`Myöhäinen ${nro} pääsivulle, PERUTTU`);
      return nro;
    }
    for (let s = 1; s <= this.kisa.radat; s++) {
      this.kisa.totuus[s][nro] = Array.from({ length: 25 }, () => (this.rnd() < 0.8 ? 'X' : 'O')).join('');
    }
    this.kisa.ampujat.push({ nro, nimi, sarja: 'Y' });
    return nro;
  }

  // Kirjaajat pitävät tauon (testiajon ja kisan välissä); laitteet lähettävät ja lukevat jonoa silti.
  tauko(paalla) {
    this.tauolla = paalla;
  }

  verkko(sarake, paalla) {
    this.kirjaajat[sarake - 1].laite.verkossa = paalla;
  }

  // Onko ampujalla merkintöjä millään laitteella (ampuja on jo aloittanut).
  onAloittanut(nro) {
    return this.kirjaajat.some((k) => [k.laite, ...(k.vanhat || [])].some((l) => /[XO]/.test(l.tila.kortit[nro]?.merkit || '')));
  }

  // Ampuja ei saapunut: hän ei ammu yhtään rataa (totuus pois kaikilta radoilta).
  eiAmmu(nro) {
    this.eiSaapuneet = new Set([...(this.eiSaapuneet || []), nro]);
    for (let s = 1; s <= this.kisa.radat; s++) delete this.kisa.totuus[s][nro];
    for (const k of this.kirjaajat) k.korjattavat = k.korjattavat.filter((v) => v.nro !== nro);
  }

  // Kirjaaja ohittaa radan seuraavan ampujan (ei saapunut, Ohita-nappi): linjalle tulossa oleva, joka ei ole aloittanut
  // millään radalla. Palauttaa ohitetun numeron.
  ohitaSeuraava(sarake) {
    const laite = this.kirjaajat[sarake - 1].laite;
    const { jono, vuorot, ohitettavat, tilanne } = linjanTilanneTilasta(laite.tila);
    const linjalla = new Set((tilanne?.linja || []).map((l) => l.nro));
    const nro = seuraavatAmpujat(jono, vuorot, tilanne, laite.tila.kortit, ohitettavat)
      .map((a) => a.nro).find((n) => !linjalla.has(n) && !this.onAloittanut(n));
    if (!nro) throw new Error(`Rata ${sarake}: ei ohitettavaa seuraavaa ampujaa`);
    laite.ohita(nro);
    this.eiAmmu(nro);
    this.kirjaa(`Rata ${sarake}: kirjaaja ohitti ampujan ${nro} (ei saapunut)`);
    return nro;
  }

  // Ampuja, joka ei ole aloittanut eikä ole minkään radan seuraavan 'vara' ampujan joukossa (laite lukee jonon 2 min
  // välein, joten muutos ehtii ennen hänen vuoroaan). suurin: suurin numero ensin.
  kaukanaJonossa({ vara = 8, suurin = false } = {}) {
    // Paperille siirretyt ampujat ampuvat radan paperilla: heitä ei valita.
    const lahella = new Set(this.kirjaajat.flatMap((k) => k.paperilla || []));
    for (const k of this.kirjaajat) {
      const { jono, vuorot, ohitettavat, tilanne } = linjanTilanneTilasta(k.laite.tila);
      (tilanne?.linja || []).forEach((l) => lahella.add(l.nro));
      seuraavatAmpujat(jono, vuorot, tilanne, k.laite.tila.kortit, ohitettavat).slice(0, vara).forEach((a) => lahella.add(a.nro));
    }
    const ehdokkaat = this.kisa.ampujat.map((a) => a.nro)
      .filter((n) => !lahella.has(n) && !this.onAloittanut(n) && Object.values(this.kisa.totuus).some((t) => t[n]));
    if (ehdokkaat.length === 0) throw new Error('Ei ampujaa, joka olisi kaukana jonossa');
    const muut = ehdokkaat.filter((n) => n !== Math.max(...ehdokkaat));
    return suurin || muut.length === 0 ? Math.max(...ehdokkaat) : muut[Math.floor(this.rnd() * muut.length)];
  }

  // Kilpailutoimisto peruu saapumatta jääneen vain pääsivulla (saapumisen Peru: PERUTTU tilasarakkeeseen); aikataulu jää
  // ennalleen. Laitteet pudottavat hänet jonosta seuraavassa luvussa.
  peru(nro) {
    const paaRivi = this.taulukko.rivit('OSALLISTUJAT+TULOKSET').find((r, i) => i > 0 && Number(r[0]) === nro);
    paaRivi[1] = 'PERUTTU';
    this.eiAmmu(nro);
    this.kirjaa(`Toimisto perui ampujan ${nro}`);
  }

  // Toimisto merkitsee vahingossa PERUTTU ampujalle, joka ampuu (tai poistaa merkinnän: pois). Totuus ei muutu: laitteen
  // pitää pitää ampuja, jolla on jo merkintöjä radalla.
  vaaraPeruutus(nro, pois = false) {
    const paaRivi = this.taulukko.rivit('OSALLISTUJAT+TULOKSET').find((r, i) => i > 0 && Number(r[0]) === nro);
    paaRivi[1] = pois ? false : 'PERUTTU';
    this.kirjaa(`Toimisto ${pois ? 'poisti vahingossa tehdyn peruutuksen' : 'perui vahingossa'} ampujan ${nro}`);
  }

  // Kilpailutoimisto poistaa saapumatta jääneen aikataulusta (nimen paikalle jää numero, tai tyhjä) ja merkitsee hänet
  // pääsivulla perutuksi (saapumisen Peru). Laitteet pudottavat hänet jonosta seuraavassa luvussa. Pelkkä aikataulusta
  // poisto ei riitä aikataulun suurimmalle numerolle: pääsivulla hän olisi myöhäinen (lisaaMyohaiset). peruttu: false
  // jättää pääsivun ennalleen. Myöhäinen (ei aikataulussa) poistuu vain PERUTTU-merkinnällä.
  poisAikataulusta(nro, { tyhja = false, peruttu = true } = {}) {
    const paaRivi = this.taulukko.rivit('OSALLISTUJAT+TULOKSET').find((r, i) => i > 0 && Number(r[0]) === nro);
    if (paaRivi && (peruttu || String(paaRivi[2] || '').startsWith('Myöhäinen'))) paaRivi[1] = 'PERUTTU';
    for (const rivi of this.taulukko.rivit('Aikataulu La')) {
      for (let c = 1; c < rivi.length - 1; c++) {
        if (String(rivi[c]) === String(nro) && rivi[c + 1] && !/^\d+$/.test(String(rivi[c + 1]))) rivi[c + 1] = tyhja ? '' : String(nro);
      }
    }
    this.eiAmmu(nro);
    this.kirjaa(`Toimisto poisti ampujan ${nro} aikataulusta`);
  }

  // Kilpailutoimiston nollaus (ScoringLibin 📱 Mobiilikirjaus › Tyhjennä mobiilikirjauksen tiedot): MOBIILI_NOLLATTU saa
  // uuden ajan ja MOBIILI-välilehtien tietorivit tyhjennetään; toimisto tyhjentää itse pääsivun testitulokset. Varsinainen
  // kisa alkaa alusta uusilla kiekoilla (uusi totuus).
  nollaa() {
    const arvo = new Date(Date.now()).toISOString().slice(0, 19).replace('T', ' ');
    nollaaTaulukko(this.taulukko, arvo);
    const paa = this.taulukko.rivit('OSALLISTUJAT+TULOKSET');
    const otsikko = paa[0].map(String);
    for (let s = 1; s <= this.kisa.radat; s++) {
      const c = otsikko.indexOf(String(s));
      paa.slice(1).forEach((r) => { r[c] = ''; });
      for (const nro of Object.keys(this.kisa.totuus[s])) {
        this.kisa.totuus[s][nro] = Array.from({ length: 25 }, () => (this.rnd() < 0.8 ? 'X' : 'O')).join('');
      }
    }
    this.tunnetutVirheet = [];
    this.paperiTulokset = {};
    for (const k of this.kirjaajat) {
      k.korjattavat = [];
      k.paperilla = [];
    }
    this.kirjaa(`Toimisto nollasi mobiilikirjauksen (${arvo})`);
    return arvo;
  }
}

// Nollaus taulukossa kuten ScoringLibin tyhjennaMobiilikirjaus: avain ensin, sitten MOBIILI-välilehtien tietorivit.
export function nollaaTaulukko(taulukko, arvo) {
  const speksit = taulukko.rivit('KISANSPEKSIT');
  const rivi = speksit.find((r) => r[1] === 'MOBIILI_NOLLATTU');
  if (rivi) rivi[2] = arvo;
  else speksit.push(['Mobiilikirjaus nollattu', 'MOBIILI_NOLLATTU', arvo]);
  for (const nimi of Object.keys(taulukko.valilehdet)) {
    if (!/^MOBIILI (Rata|Layout) \d+$/.test(nimi) && !['MOBIILI_LOKI', 'MOBIILI_LAITTEET', 'MOBIILI_RYHMAT'].includes(nimi)) continue;
    const rivit = taulukko.rivit(nimi);
    for (let i = 1; i < rivit.length; i++) rivit[i] = [];
  }
}
