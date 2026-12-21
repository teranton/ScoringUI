// Compak ryhmittäin -kisan simulaatio (layoutin puhelin): NoSA:n joulukisa (simulaatio/joulukisa.js) alusta loppuun.
// Radalla on yksi kirjaaja ja puhelin (simulaatio/layoutPuhelin.js), joka kirjaa layoutin ryhmät aikataulun järjestyksessä
// ja siirtyy sitten seuraavalle layoutille kuten oikea puhelin. Ryhmä aloittaa aikataulun ajassa (ei aiemmin). Kirjaaja
// tekee välillä virheitä ja korjaa ne (perumalla heti tai korjaustilassa myöhemmin), ja keskeyttäneen hän merkitsee, kun
// puhelin tarjoaa hänen kiekkoaan. Käsikirjoitus lisää häiriöt: verkko pois, puhelin rikki (PIN-vaihto), luovutus.
// Palvelin, taulukko ja aika kuten ajo.js:ssä.
import { mock } from 'node:test';
import { MuistiTaulukko } from './taulukko.js';
import { satunnainen } from './kisa.js';
import { luoJoulukisa } from './joulukisa.js';
import { SimLayoutPuhelin } from './layoutPuhelin.js';
import { ASKEL_MS, SALAISUUS, SHEET_ID, asetaNykyinen, kutsuKasittelijaa, nollaaTaulukko, valmisteleYmparisto } from './ajo.js';
import { lueRyhmaKorttiRivi } from '../api/_lib/kirjausRyhma.js';
import { lahetysViive } from '../src/kirjaus/lahetys.js';

const SYNKRONOINTI_VALI_MS = 15000;
// Ryhmät luetaan uudelleen 2 min välein (RyhmaKirjaus.jsx RYHMIEN_PAIVITYS_MS).
const RYHMIEN_PAIVITYS_MS = 2 * 60 * 1000;
// Kirjaajan tahti: 6 ampujaa × 25 kiekkoa vartissa = noin 6 s kiekko.
const KIEKKO_MS = 5000;
// Simulaatio alkaa 10 min ennen ensimmäistä lähtöä (18.00).
const ALKU_MIN = 17 * 60 + 50;

export class RyhmittainSimulaatio {
  // asetukset: siemen, osumaTn, virheTn, huomaaHeti, kirjureita, viive, googleVirheet, kadonneetVastaukset, kiintio,
  // suoraan, kasikirjoitus.
  constructor(asetukset = {}) {
    this.asetukset = { siemen: 1, virheTn: 0.02, huomaaHeti: 0.7, kirjureita: 1, viive: 3, googleVirheet: {}, kadonneetVastaukset: 0, ...asetukset };
    this.rnd = satunnainen(this.asetukset.siemen);
    this.kirjureita = this.asetukset.kirjureita;
    this.tapahtumat = [];
    this.laitteita = 0;
    this.tunnetutVirheet = [];
    this.keskeyttaneet = new Set();
    this.vanhat = [];
    this.palaavat = [];
  }

  kirjaa(teksti) {
    this.tapahtumat.push(`${this.kello()} ${teksti}`);
  }

  kello() {
    const min = this.kisaMin();
    return `${Math.floor(min / 60)}.${String(Math.floor(min % 60)).padStart(2, '0')}`;
  }

  kisaMin() {
    return ALKU_MIN + (Date.now() - this.alku) / 60000;
  }

  async alusta() {
    const { kasittelijat, vaihtoPin } = await valmisteleYmparisto();
    asetaNykyinen(this);
    this.kasittelijat = await kasittelijat(this.kirjureita);
    this.vaihtoPin = vaihtoPin;
    this.kisa = luoJoulukisa({ ...this.asetukset, sheetId: SHEET_ID, salaisuus: SALAISUUS });
    this.taulukko = new MuistiTaulukko({
      id: SHEET_ID, valilehdet: this.kisa.valilehdet, satunnainen: this.rnd, viive: this.asetukset.viive, virheet: this.asetukset.googleVirheet,
      kiintio: this.asetukset.kiintio === undefined ? 60 : this.asetukset.kiintio
    });
    for (const k of this.kasittelijat) k.tyhjennaKirjausMuisti();
    this.alku = Date.now();
    this.k = { puhelin: this.uusiPuhelin(), seuraavaKiekko: 0, korjattavat: [], viimeksiYritetty: 0, viimeksiVali: 0 };
    await this.k.puhelin.avaa();
    await this.k.puhelin.vakiinnuta();
  }

  uusiPuhelin() {
    this.laitteita++;
    return new SimLayoutPuhelin({
      tunnus: `sim-puhelin-${this.laitteita}`, nimi: `Puhelin ${this.laitteita}`, koodi: this.kisa.koodi(1), sarake: 1,
      satunnainen: this.rnd, kadonneetVastaukset: this.asetukset.kadonneetVastaukset,
      api: (opts) => kutsuKasittelijaa(this.kasittelijat[Math.floor(this.rnd() * this.kasittelijat.length)].default, opts)
    });
  }

  pin(layout) {
    const rivi = this.taulukko.rivit('MOBIILI_LAITTEET')[layout] || [];
    return this.vaihtoPin({ sheetId: SHEET_ID, sarake: layout, sukupolvi: Number(rivi[1]) || 0 }, SALAISUUS);
  }

  // Kirjaajan askel. Palauttaa true, jos kirjattavaa on vielä.
  async kirjaajanAskel() {
    const k = this.k;
    const p = k.puhelin;
    if (!p.tila.avaus || this.tauolla) return true;
    const n = p.nakyma();
    if (!n.kirjausNakyvissa) return true;
    const korjaus = k.korjattavat.find((v) => v.aika <= Date.now());
    if (korjaus) {
      k.korjattavat = k.korjattavat.filter((v) => v !== korjaus);
      if (!p.korjaa(korjaus.layout, korjaus.nro, korjaus.i, korjaus.oikea)) {
        // Puhelin on jo seuraavalla layoutilla: virhe jää kortille (kirjaaja ei palaa edelliselle layoutille).
        this.tunnetutVirheet.push({ layout: korjaus.layout, nro: korjaus.nro, i: korjaus.i, merkki: korjaus.oikea === 'X' ? 'O' : 'X' });
      }
      await p.vakiinnuta();
      return true;
    }
    if (n.kohta) {
      if (Date.now() < k.seuraavaKiekko) return true;
      // Ryhmä aloittaa aikataulun mukaan (edellinen ryhmä on radalla siihen asti).
      const ryhma = this.kisa.ryhmat.find((r) => r.ryhma === n.valittuRyhma?.ryhma);
      if (ryhma && this.kisaMin() < ryhma.alku[p.layoutNro] && !this.testiajo) return true;
      const { nro, i } = n.kohta;
      if (this.keskeyttaneet.has(nro)) {
        // Uusi puhelin ei tiedä aiemmalla puhelimella merkittyä keskeyttänyttä: kirjaaja merkitsee hänet uudelleen.
        p.keskeyta(nro);
        await p.vakiinnuta();
        return true;
      }
      const oikea = this.kisa.totuus[p.layoutNro]?.[nro]?.[i];
      if (!oikea || oikea === '-') {
        throw new Error(`Layout ${p.layoutNro}: puhelin tarjoaa ampujaa ${nro} kiekkoon ${i + 1}, jota hän ei ammu (ryhmä ${n.valittuRyhma?.ryhma})`);
      }
      const vaara = this.rnd() < this.asetukset.virheTn;
      p.merkitse(vaara ? (oikea === 'X' ? 'O' : 'X') : oikea);
      if (vaara) {
        if (this.rnd() < this.asetukset.huomaaHeti) {
          p.peru();
          p.merkitse(oikea);
        } else {
          k.korjattavat.push({ layout: p.layoutNro, nro, i, oikea, aika: Date.now() + 20000 + Math.floor(this.rnd() * 60000) });
        }
      }
      k.seuraavaKiekko = Date.now() + Math.floor(KIEKKO_MS * (0.5 + this.rnd()));
      await p.vakiinnuta();
      return true;
    }
    if (n.kuittaamatta) {
      await p.vakiinnuta();
      return true;
    }
    // Kierros valmis, mutta jokin muu kierros on kesken (esim. korjaus poisti aiemman kierroksen hyväksynnän): puhelin
    // näyttää "Siirtykää: kierros N ›", ja kirjaaja painaa sitä.
    if (n.seuraavaKesken !== null) {
      this.siirtymisPyyntoja = (this.siirtymisPyyntoja || 0) + 1;
      this.kirjaa(`Layout ${p.layoutNro}, ryhmä ${n.valittuRyhma?.ryhma}: puhelin pyytää siirtymään kierrokselle ${n.seuraavaKesken + 1}`);
      p.valitseAsema(n.seuraavaKesken);
      await p.vakiinnuta();
      return true;
    }
    if (!n.layoutValmis) throw new Error(`Layout ${p.layoutNro}: puhelin jumissa (ryhmä ${n.valittuRyhma?.ryhma}, kierros ${n.asema + 1}, ei kiekkoa eikä hyväksyttävää)`);
    // Ryhmä valmis -näkymä: kirjaaja painaa jatkonappia muutaman sekunnin kuluttua (ei samalla hetkellä).
    const valmisNakyma = `${p.layoutNro}:${n.valittuRyhma?.ryhma}`;
    if (k.valmisNakyma !== valmisNakyma) {
      k.valmisNakyma = valmisNakyma;
      k.jatkaAika = Date.now() + 2000 + Math.floor(this.rnd() * 20000);
    }
    if (Date.now() < k.jatkaAika) return true;
    if (n.seuraavaRyhma) {
      p.valitseRyhma(n.seuraavaRyhma.ryhma);
      await p.vakiinnuta();
      return true;
    }
    // Seuraava layout: vain eteenpäin (viimeisen layoutin jälkeen puhelin tarjoaa jo kirjattua layoutia, jota kirjaaja ei avaa).
    if (n.jatkoLayout && n.jatkoLayout.nro > p.layoutNro) {
      // "Kaikki ryhmät kirjattu · jatka". Lähettämättömistä puhelin kysyy vahvistuksen; kirjaaja vastaa kyllä.
      const jaa = p.lahettamatta();
      if (jaa > 0) this.kirjaa(`Layout ${p.layoutNro}: ${jaa} korttia lähettämättä, kirjaaja jatkaa silti layoutille ${n.jatkoLayout.nro}`);
      else this.kirjaa(`Layout ${p.layoutNro} valmis, puhelin jatkaa layoutille ${n.jatkoLayout.nro}`);
      await p.avaaLayout(n.jatkoLayout.nro);
      await p.vakiinnuta();
      return true;
    }
    return k.korjattavat.length > 0;
  }

  // Lähetys kuten RyhmaKirjaus (src/kirjaus/lahetys.js): kierros valmis 1,5 s, muuten 8 s ensimmäisestä lähettämättömästä (nollataan lähetyksen jälkeen), lisäksi 15 s välein.
  async lahetys() {
    const k = this.k;
    const p = k.puhelin;
    if (!p.verkossa) return;
    if (p.tila.korvattu?.vapaa && Date.now() - (k.takaisinYritetty || 0) >= 10000) {
      k.takaisinYritetty = Date.now();
      this.kirjaa(`${p.tunnus}: ottaa vapaan layoutin takaisin`);
      await p.ota();
      await p.vakiinnuta();
      return;
    }
    if (!p.tila.avaus || p.avausVirhe) {
      if (Date.now() - (k.avausYritetty || 0) >= 10000) {
        k.avausYritetty = Date.now();
        await p.avaa();
        await p.vakiinnuta();
      }
      return;
    }
    // Ryhmät ajan tasalle (myöhäiset ja poistetut pääsivulla): avaus 2 min välein, kun edellinen avaus onnistui.
    if (Date.now() - (p.avattu || 0) >= RYHMIEN_PAIVITYS_MS) {
      await p.avaa();
      await p.vakiinnuta();
    }
    const muutoksesta = p.viimeisinMuutos === null ? Infinity : Date.now() - p.viimeisinMuutos;
    const asemaValmis = !p.nakyma().kohta;
    if (p.lahettamatta() === 0) k.odottaaAlkaen = null;
    else if (k.odottaaAlkaen == null) k.odottaaAlkaen = p.viimeisinMuutos ?? Date.now();
    const viive = lahetysViive({ heti: asemaValmis, odottaaAlkaen: k.odottaaAlkaen, nyt: p.viimeisinMuutos ?? Date.now() });
    const ajastin = p.lahettamatta() > 0 && (p.viimeisinMuutos ?? 0) > k.viimeksiYritetty && muutoksesta >= viive;
    if (ajastin || Date.now() - k.viimeksiVali >= SYNKRONOINTI_VALI_MS) {
      if (ajastin) k.viimeksiYritetty = Date.now();
      else k.viimeksiVali = Date.now();
      await p.laheta();
      k.odottaaAlkaen = null;
      await p.vakiinnuta();
    }
  }

  async aja({ kasikirjoitus = [], maksimiAika = 6 * 3600 * 1000 } = {}) {
    const odottavat = [...kasikirjoitus].sort((a, b) => a.aika - b.aika);
    let kesken = true;
    while (kesken || odottavat.length > 0) {
      while (odottavat.length > 0 && odottavat[0].aika <= this.kisaMin()) {
        const t = odottavat.shift();
        this.kirjaa(t.kuvaus || 'käsikirjoitus');
        await t.toimi(this);
      }
      for (const p of this.palaavat.filter((x) => x.aika <= Date.now())) await this.palaa(p);
      kesken = await this.kirjaajanAskel();
      await this.lahetys();
      mock.timers.tick(ASKEL_MS);
      if (Date.now() - this.alku > maksimiAika) throw new Error(`Simulaatio ei päättynyt aikarajassa (klo ${this.kello()})`);
    }
    // Loppu: puhelin verkkoon, palaavat palaavat, ja auki oleva layout lähettää. Kirjaaja ei avaa aiempia layouteja.
    this.k.puhelin.verkossa = true;
    for (const p of [...this.palaavat]) await this.palaa(p);
    for (let kierros = 0; kierros < 10; kierros++) {
      for (const p of [this.k.puhelin, ...this.vanhat]) await p.laheta();
      mock.timers.tick(SYNKRONOINTI_VALI_MS);
    }
    this.kesto = Date.now() - this.alku;
    return tarkistaRyhmittain(this);
  }

  async palaa(p) {
    this.palaavat = this.palaavat.filter((x) => x !== p);
    p.puhelin.verkossa = true;
    this.kirjaa(`${p.puhelin.tunnus} palasi verkkoon${p.uudelleenkaynnistys ? ' (sovellus käynnistettiin uudelleen)' : ''}`);
    if (p.uudelleenkaynnistys) await p.puhelin.avaa();
    await p.puhelin.laheta();
    if (!p.uudelleenkaynnistys) await p.puhelin.avaa();
    await p.puhelin.vakiinnuta();
  }

  // Käsikirjoituksen toimet.
  verkko(paalla) {
    this.k.puhelin.verkossa = paalla;
  }

  // Testiajo ennen kisaa: kirjaaja kirjaa heti (ei odota ryhmän lähtöaikaa).
  testi(paalla) {
    this.testiajo = paalla;
  }

  // Kirjaaja pitää tauon (testiajon ja kisan välissä); puhelin lähettää silti.
  tauko(paalla) {
    this.tauolla = paalla;
  }

  // Kilpailutoimiston nollaus testiajon jälkeen (ScoringLibin Tyhjennä mobiilikirjauksen tiedot) ja pääsivun testitulokset
  // pois. Kisa alkaa alusta uusilla kiekoilla.
  nollaa() {
    const arvo = new Date(Date.now()).toISOString().slice(0, 19).replace('T', ' ');
    nollaaTaulukko(this.taulukko, arvo);
    const paa = this.taulukko.rivit('OSALLISTUJAT+TULOKSET');
    const otsikko = paa[0].map(String);
    for (let l = 1; l <= this.kisa.layoutit; l++) {
      const c = otsikko.indexOf(String(l));
      paa.slice(1).forEach((r) => { if (r.length > c) r[c] = ''; });
      for (const nro of Object.keys(this.kisa.totuus[l])) {
        this.kisa.totuus[l][nro] = Array.from({ length: 25 }, () => (this.rnd() < 0.85 ? 'X' : 'O')).join('');
      }
    }
    this.tunnetutVirheet = [];
    this.keskeyttaneet = new Set();
    this.k.korjattavat = [];
    this.kirjaa(`Toimisto nollasi mobiilikirjauksen (${arvo})`);
  }

  // Ampuja ei saapunut, eikä toimisto ehtinyt poistaa häntä: kirjaaja merkitsee hänet keskeyttäneeksi, kun puhelin
  // tarjoaa hänen ensimmäistä kiekkoaan. Hän ei saa korttia eikä tulosta kummaltakaan layoutilta.
  eiSaapunut(nro) {
    this.keskeyttaneet.add(nro);
    for (let l = 1; l <= this.kisa.layoutit; l++) this.kisa.totuus[l][nro] = '-'.repeat(25);
  }

  // Toimisto poistaa saapumatta jääneen pääsivulta (nimen paikalle numero, kuten vapaa paikka): ryhmä luetaan pääsivulta,
  // joten puhelin pudottaa hänet ryhmästä, kun se lukee layoutin seuraavan kerran.
  poisPaasivulta(nro) {
    const rivi = this.taulukko.rivit('OSALLISTUJAT+TULOKSET').find((r, i) => i > 0 && Number(r[0]) === nro);
    rivi[2] = String(nro);
    for (let l = 1; l <= this.kisa.layoutit; l++) delete this.kisa.totuus[l][nro];
    const a = this.kisa.ampujat.find((x) => x.nro === nro);
    a.vapaa = true;
    for (const r of this.kisa.ryhmat) r.ampujat = r.ampujat.filter((x) => x.nro !== nro);
    this.kirjaa(`Toimisto poisti ampujan ${nro} pääsivulta`);
  }

  // Toimisto peruu saapumatta jääneen (saapumisen Peru: pääsivun Ilmoittautunut = PERUTTU); nimi jää pääsivulle.
  peru(nro) {
    const rivi = this.taulukko.rivit('OSALLISTUJAT+TULOKSET').find((r, i) => i > 0 && Number(r[0]) === nro);
    rivi[1] = 'PERUTTU';
    for (let l = 1; l <= this.kisa.layoutit; l++) delete this.kisa.totuus[l][nro];
    for (const r of this.kisa.ryhmat) r.ampujat = r.ampujat.filter((x) => x.nro !== nro);
    this.kirjaa(`Toimisto perui ampujan ${nro}`);
  }

  // Myöhään ilmoittautunut vapaalle paikalle (pääsivulla numero nimen paikalla): toimisto kirjoittaa nimen, ja ampuja
  // ampuu paikan ryhmässä (ryhmä = paikka / ryhmäkoko) molemmat layoutit.
  myohainenVapaalle(nro) {
    const a = this.kisa.ampujat.find((x) => x.nro === nro && x.vapaa);
    if (!a) throw new Error(`Paikka ${nro} ei ole vapaa`);
    const rivi = this.taulukko.rivit('OSALLISTUJAT+TULOKSET').find((r, i) => i > 0 && Number(r[0]) === nro);
    Object.assign(a, { nimi: `Myöhäinen ${nro}`, sarja: 'Y', seura: 'NoSA', vapaa: false });
    rivi[2] = a.nimi;
    rivi[3] = 'Y';
    rivi[4] = 'NoSA';
    for (let l = 1; l <= this.kisa.layoutit; l++) {
      this.kisa.totuus[l][nro] = Array.from({ length: 25 }, () => (this.rnd() < 0.85 ? 'X' : 'O')).join('');
    }
    this.kisa.ryhmat.find((r) => r.ryhma === Math.ceil(nro / 6)).ampujat.push(a);
    this.kirjaa(`Toimisto lisäsi myöhäisen paikalle ${nro}`);
  }

  // Puhelin hajoaa: uusi puhelin skannaa radan koodin, avaa valikosta saman layoutin ja ottaa sen PIN-koodilla.
  async vaihdaPinilla({ palaaMs = null, uudelleenkaynnistys = false } = {}) {
    const vanha = this.k.puhelin;
    vanha.verkossa = false;
    this.vanhat.push(vanha);
    const uusi = this.uusiPuhelin();
    await uusi.avaa();
    if (uusi.layoutNro !== vanha.layoutNro) await uusi.avaaLayout(vanha.layoutNro);
    let tulos;
    for (let yritys = 0; yritys < 5 && !tulos?.ok; yritys++) {
      if (yritys > 0) mock.timers.tick(5000);
      if (!uusi.tila.avaus) await uusi.avaa();
      tulos = await uusi.ota({ pin: this.pin(vanha.layoutNro) });
      if (tulos.status === 403 || tulos.status === 423) break;
    }
    if (!tulos.ok) throw new Error(`PIN-otto epäonnistui layoutilla ${vanha.layoutNro}: ${tulos.virhe}`);
    await uusi.vakiinnuta();
    this.k = { ...this.k, puhelin: uusi, viimeksiYritetty: 0, viimeksiVali: 0 };
    if (palaaMs !== null) this.palaavat.push({ puhelin: vanha, aika: Date.now() + palaaMs, uudelleenkaynnistys });
    this.kirjaa(`${uusi.tunnus} otti layoutin ${uusi.layoutNro} PIN-koodilla (${vanha.tunnus} rikki)`);
  }

  // Luovutus toiselle puhelimelle verkossa: uusi skannaa radan koodin ja jatkaa (valikosta samalle layoutille).
  async luovuta() {
    const vanha = this.k.puhelin;
    const tulos = await vanha.luovuta();
    if (!tulos.ok) {
      this.kirjaa(`luovutus epäonnistui (${tulos.virhe}), jatketaan vanhalla puhelimella`);
      return;
    }
    this.vanhat.push(vanha);
    const uusi = this.uusiPuhelin();
    await uusi.avaa();
    if (uusi.layoutNro !== vanha.layoutNro) await uusi.avaaLayout(vanha.layoutNro);
    await uusi.vakiinnuta();
    this.k = { ...this.k, puhelin: uusi, viimeksiYritetty: 0, viimeksiVali: 0 };
  }

  // Kirjaaja merkitsee vuorossa olevan kiekon väärin eikä huomaa sitä (esim. juuri ennen kuin puhelin hajoaa).
  vaaraMerkinta() {
    const p = this.k.puhelin;
    const n = p.nakyma();
    if (!n.kohta || !n.kirjausNakyvissa) return null;
    const oikea = this.kisa.totuus[p.layoutNro][n.kohta.nro][n.kohta.i];
    const merkki = oikea === 'X' ? 'O' : 'X';
    p.merkitse(merkki);
    this.tunnetutVirheet.push({ layout: p.layoutNro, nro: n.kohta.nro, i: n.kohta.i, merkki });
    return n.kohta;
  }

  // Ampuja keskeyttää: puhelimeen merkitään keskeyttänyt; totuudessa ammutut kiekot jäävät, loput tyhjiksi (myös
  // seuraavalla layoutilla).
  keskeyta(nro) {
    const p = this.k.puhelin;
    this.keskeyttaneet.add(nro);
    p.keskeyta(nro);
    for (const layout of [1, 2]) {
      const merkit = p.kaikkiTilat()[layout]?.kortit?.[`${layout}:${nro}`]?.merkit || '-'.repeat(25);
      const nyt = layout === p.layoutNro ? merkit : layout < p.layoutNro ? null : '-'.repeat(25);
      if (nyt !== null) this.kisa.totuus[layout][nro] = [...nyt].map((m, i) => (m === '-' ? '-' : this.kisa.totuus[layout][nro][i])).join('');
    }
    for (const v of this.k.korjattavat.filter((x) => x.nro === nro && x.layout === p.layoutNro)) {
      this.tunnetutVirheet.push({ layout: v.layout, nro, i: v.i, merkki: v.oikea === 'X' ? 'O' : 'X' });
    }
    this.k.korjattavat = this.k.korjattavat.filter((v) => !(v.nro === nro && v.layout === p.layoutNro));
  }
}

const layoutKuvaus = (nro) => ({ nro, kohteita: 25, asemat: [{ kohteita: 25 }] });

// Lopputarkistus: kortit (MOBIILI Layout N) ja pääsivun tulokset totuutta vasten, puhelinten lähettämättömät kortit ja
// lokin huomautukset. Palauttaa { virheet, huomiot, tilastot, tapahtumat }.
export function tarkistaRyhmittain(sim) {
  const { kisa, taulukko } = sim;
  const virheet = [];
  const huomiot = [];
  const loki = taulukko.rivit('MOBIILI_LOKI').slice(1);
  const paa = taulukko.rivit('OSALLISTUJAT+TULOKSET');
  const otsikko = paa[0].map(String);
  const kaikkiPuhelimet = [sim.k.puhelin, ...sim.vanhat];
  for (let l = 1; l <= kisa.layoutit; l++) {
    const kortit = new Map();
    taulukko.rivit(`MOBIILI Layout ${l}`).slice(1).forEach((r) => {
      const k = lueRyhmaKorttiRivi(r, layoutKuvaus(l));
      if (k && k.versio > 0) kortit.set(k.nro, k);
    });
    const c = otsikko.indexOf(String(l));
    for (const [nroT, oikea] of Object.entries(kisa.totuus[l])) {
      const nro = Number(nroT);
      const k = kortit.get(nro);
      let selitetty = false;
      if (!k) {
        if (oikea !== '-'.repeat(25)) virheet.push(`Layout ${l}, ampuja ${nro}: korttia ei ole taulukossa`);
      } else if (k.merkit !== oikea) {
        const erot = [...oikea].map((m, i) => (k.merkit[i] !== m ? i : -1)).filter((i) => i >= 0);
        const teksti = erot.map((i) => `${i + 1}:${k.merkit[i]}≠${oikea[i]}`).join(', ');
        const selitys = erot.map((i) => selitaEro(sim, loki, kaikkiPuhelimet, l, nro, i, k.merkit[i], oikea[i]));
        if (selitys.every(Boolean)) {
          huomiot.push(`Layout ${l}, ampuja ${nro}: kortti eroaa todellisesta (${teksti}): ${[...new Set(selitys)].join('; ')}`);
          selitetty = true;
        } else virheet.push(`Layout ${l}, ampuja ${nro}: taulukon kortti eroaa todellisesta (${teksti})`);
      }
      if (k && !k.merkit.includes('-') && !k.hyvaksytty) virheet.push(`Layout ${l}, ampuja ${nro}: täysi kortti ei ole hyväksytty`);
      if (k && k.ryhma !== Math.ceil(nro / 6)) virheet.push(`Layout ${l}, ampuja ${nro}: kortin ryhmä ${k.ryhma}, pitäisi olla ${Math.ceil(nro / 6)}`);
      // Pääsivu (SUORAAN): valmis kortti = osumat, kesken = tyhjä.
      if (sim.asetukset.suoraan !== false) {
        const rivi = paa.find((r, i) => i > 0 && Number(r[0]) === nro);
        const lahde = selitetty ? k.merkit : oikea;
        const odotettu = lahde.includes('-') ? '' : [...lahde].filter((m) => m === 'X').length;
        if ((rivi?.[c] ?? '') !== odotettu) virheet.push(`Pääsivu, ampuja ${nro}, layout ${l}: tulos ${JSON.stringify(rivi?.[c] ?? '')}, pitäisi olla ${JSON.stringify(odotettu)}`);
      }
    }
    for (const nro of kortit.keys()) if (!kisa.totuus[l][nro]) virheet.push(`Layout ${l}: kortti ampujalle ${nro}, jolla ei ole paikkaa`);
  }
  // Vapaiden paikkojen tulossolut pysyvät tyhjinä.
  for (const a of kisa.ampujat.filter((x) => x.vapaa)) {
    const rivi = paa.find((r, i) => i > 0 && Number(r[0]) === a.nro);
    for (let l = 1; l <= kisa.layoutit; l++) {
      if ((rivi?.[otsikko.indexOf(String(l))] ?? '') !== '') virheet.push(`Pääsivu: vapaalle paikalle ${a.nro} tuli tulos layoutille ${l}`);
    }
  }
  // Puhelimet: viimeisellä (haltija) ei lähettämättömiä millään layoutilla.
  const jaa = sim.k.puhelin.lahettamattaKaikki();
  for (const [l, m] of Object.entries(jaa)) {
    virheet.push(`Puhelin ${sim.k.puhelin.tunnus}: layoutilla ${l} jäi ${m} korttia lähettämättä${Number(l) !== sim.k.puhelin.layoutNro ? ' (puhelin siirtyi seuraavalle layoutille, eikä aiempaa layoutia avattu uudelleen)' : ''}`);
  }
  const huom = new Map();
  for (const r of loki) {
    const teksti = String(r[7] || '').replace(/\d+/g, 'N');
    if (teksti) huom.set(teksti, (huom.get(teksti) || 0) + 1);
  }
  for (const [teksti, n] of huom) {
    if (/EI KIRJOITETTU|EPÄONNISTUI|EI TALLENNETTU/.test(teksti)) virheet.push(`Loki: ${n} × ${teksti}`);
    else huomiot.push(`Loki: ${n} × ${teksti}`);
  }
  if (taulukko.virheita.kiintioYlitys > 0) huomiot.push(`Kiintiö: Google torjui ${taulukko.virheita.kiintioYlitys} pyyntöä`);
  const tilastot = {
    kesto: `${Math.round(sim.kesto / 60000)} min`, loppui: sim.kello(), puhelimia: sim.laitteita, siirtymisPyyntoja: sim.siirtymisPyyntoja || 0, lokirivejä: loki.length,
    kiintio: taulukko.kiintionHuiput(), googleVirheita: taulukko.virheita
  };
  return { virheet, huomiot, tilastot, tapahtumat: [...sim.tapahtumat, ...kaikkiPuhelimet.flatMap((p) => p.tapahtumat)] };
}

function selitaEro(sim, loki, puhelimet, layout, nro, i, taulukossa, oikea) {
  if (sim.tunnetutVirheet.some((v) => v.layout === layout && v.nro === nro && v.i === i && v.merkki === taulukossa)) return 'kirjaajan korjaamaton virhe';
  const lokissa = loki.some((r) => String(r[1]) === `Layout ${layout}` && Number(r[2]) === nro && /KORVATTU/.test(String(r[7])) && String(r[6])[i] === oikea);
  if (lokissa) return 'ristiriita lokissa (KORVATTU), toimisto tarkistaa';
  const jai = sim.vanhat.some((p) => {
    const k = p.kaikkiTilat()[layout]?.kortit?.[`${layout}:${nro}`];
    return k && !k.lahetetty && k.merkit[i] === oikea;
  });
  if (jai) return 'korjaus jäi korvatulle puhelimelle, joka ei palannut verkkoon';
  return '';
}
