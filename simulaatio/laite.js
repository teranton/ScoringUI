// Simuloitu Compak-radan laite: sama tila ja samat tilasiirtymät kuin KirjausApp.jsx:ssä (src/kirjaus/laiteTila.js,
// kortit.js, linja.js, haltija.js), mutta fetch korvataan suoralla kutsulla api/kirjaus.js:n käsittelijään.
// Verkko voi olla poissa (pyyntö ei lähde) tai vastaus voi kadota (palvelin teki työn, laite ei saanut vastausta).
import { hairio, lahettamattomat, merkitse, peru as peruMerkinta, varoitus } from '../src/kirjaus/kortit.js';
import { linjaTekstina, linjaTilasta, lueSiirto, siirtoLinkki, yhdistaSiirto } from '../src/kirjaus/haltija.js';
import { kysyPaperitulokset } from '../src/kirjaus/paperi.js';
import { avauksenPohja, nollausVastaus, onUusiNollaus } from '../src/kirjaus/nollaus.js';
import {
  alkutila, avausTilaan, korvattuTilaan, korvausTieto, linjanTilanneTilasta, ottoTilaan, tallennusTilaan
} from '../src/kirjaus/laiteTila.js';

export class VerkkoVirhe extends TypeError {}

export class SimLaite {
  // api: async ({ method, toiminto, koodi, headers, body }) => { status, data }. kelloEro: laitteen kellon ero (ms).
  // satunnainen ja kadonneetVastaukset: todennäköisyys, että vastaus katoaa (pyyntö kuitenkin käsiteltiin).
  constructor({ tunnus, nimi, koodi, api, kelloEro = 0, satunnainen = Math.random, kadonneetVastaukset = 0 }) {
    this.tunnus = tunnus;
    this.nimi = nimi || tunnus;
    this.koodi = koodi;
    this.api = api;
    this.kelloEro = kelloEro;
    this.satunnainen = satunnainen;
    this.kadonneetVastaukset = kadonneetVastaukset;
    this.verkossa = true;
    this.tila = alkutila({});
    this.tapahtumat = [];
    this.lahetetty = 0;
    this.viimeisinMuutos = null;
  }

  nyt() {
    return Date.now() + this.kelloEro;
  }

  kirjaa(teksti) {
    this.tapahtumat.push(`${new Date(Date.now()).toISOString().slice(11, 19)} ${this.tunnus}: ${teksti}`);
  }

  async kutsu(opts) {
    if (!this.verkossa) throw new VerkkoVirhe('Failed to fetch');
    const vastaus = await this.api({ ...opts, koodi: this.koodi });
    if (this.kadonneetVastaukset > 0 && this.satunnainen() < this.kadonneetVastaukset) {
      this.kirjaa(`vastaus katosi (${opts.toiminto} ${vastaus.status})`);
      throw new VerkkoVirhe('Failed to fetch');
    }
    return vastaus;
  }

  // Avaus (KirjausApp: useEffect latausKierros). Palauttaa true, jos onnistui.
  async avaa() {
    const headers = { 'x-kirjaus-laite': this.tunnus };
    if (this.tila.haltija) headers['x-kirjaus-haltija'] = this.tila.haltija;
    if (kysyPaperitulokset(this.tila)) headers['x-kirjaus-paperi'] = '1';
    let res;
    try {
      res = await this.kutsu({ method: 'GET', toiminto: 'avaa', headers });
    } catch (error) {
      if (error instanceof VerkkoVirhe) return false;
      throw error;
    }
    if (res.status !== 200) {
      this.kirjaa(`avaus ${res.status}: ${res.data?.error}`);
      return false;
    }
    // Kilpailutoimiston nollaus: radan vanhat tiedot pois ennen yhdistämistä (KirjausApp avauksenPohja).
    if (onUusiNollaus(res.data.nollattu, this.tila.nollaus)) this.kirjaa(`nollaus ${res.data.nollattu}: vanhat tiedot pois`);
    this.tila = avausTilaan(avauksenPohja(this.tila, res.data.nollattu, () => alkutila({})), res.data);
    return true;
  }

  // Radan otto (otaRata). pin: kilpailutoimiston vaihto-PIN. Palauttaa { ok } tai { virhe, status }.
  async ota({ pin } = {}) {
    const siirtoAvain = this.tila.siirtoAvain;
    let res;
    try {
      res = await this.kutsu({
        method: 'POST', toiminto: 'ota',
        body: { laite: this.tunnus, nimi: this.nimi, ...(pin ? { pin } : {}), ...(siirtoAvain ? { siirto: siirtoAvain } : {}) }
      });
    } catch (error) {
      if (error instanceof VerkkoVirhe) return { virhe: 'Ei yhteyttä' };
      throw error;
    }
    if (res.status !== 200) {
      if (res.data?.haltija) {
        this.tila = { ...this.tila, siirtoAvain: null, avaus: this.tila.avaus ? { ...this.tila.avaus, haltija: res.data.haltija } : this.tila.avaus };
      }
      this.kirjaa(`otto ${res.status}: ${res.data?.error}`);
      return { virhe: res.data?.error, status: res.status };
    }
    this.tila = ottoTilaan(this.tila, res.data, { siirtoAvain, pin });
    this.kirjaa(`otti radan (${pin ? 'PIN' : siirtoAvain ? 'siirto' : 'vapaa'})`);
    await this.avaa();
    return { ok: true };
  }

  // Lähetys (laheta). pakota: tarkistus ilman lähetettävää (oikea laite tarkistaa minuutin välein).
  async laheta({ pakota = false } = {}) {
    const { avaus, haltija, siirtoAvain, korvattu, luovutettu } = this.tila;
    if (korvattu || luovutettu || !avaus) return 'ei';
    const lahetetyt = lahettamattomat(this.tila.kortit);
    const linja = linjaTekstina(this.tila);
    const linjaMuuttui = linja !== this.tila.lahetettyLinja;
    if (lahetetyt.length === 0 && !linjaMuuttui && !pakota) return 'ei';
    if (!haltija) {
      if (avaus.haltija?.vapaa || siirtoAvain) await this.ota();
      return 'otto';
    }
    let res;
    try {
      res = await this.kutsu({
        method: 'POST', toiminto: 'tallenna',
        body: {
          laite: this.tunnus, haltija, nollaus: this.tila.nollaus || '',
          kortit: lahetetyt.map((k) => ({ ...k, nimi: this.nimiNumerolla(k.nro) })),
          ...(linjaMuuttui ? { linja: linjaTilasta(this.tila) } : {})
        }
      });
    } catch (error) {
      if (error instanceof VerkkoVirhe) return 'verkko';
      throw error;
    }
    if (res.status === 409 && res.data?.korvattu) {
      this.tila = korvattuTilaan(this.tila, res.data);
      this.kirjaa(`korvattu (täydennetty ${res.data.taydennetty}, ristiriitoja ${res.data.kirjattu})`);
      return 'korvattu';
    }
    // Kilpailutoimisto nollasi kirjauksen: avaus poistaa vanhat tiedot, mitään ei lähetetä (nollausVastaus).
    if (res.status === 409 && res.data?.nollattu) {
      this.nollausMuisti = this.nollausMuisti || { current: null };
      const virhe = nollausVastaus(res.data.nollattu, this.nollausMuisti);
      this.kirjaa(`tallennus torjuttiin: nollattu ${res.data.nollattu}${virhe ? ` (${virhe})` : ''}`);
      if (!virhe) await this.avaa();
      return 'nollattu';
    }
    if (res.status !== 200) {
      this.kirjaa(`tallennus ${res.status}: ${res.data?.error}`);
      return 'virhe';
    }
    this.lahetetty++;
    this.tila = tallennusTilaan(this.tila, { lahetetyt, data: res.data, linja: linjaMuuttui ? linja : null });
    if ((res.data.uudemmat || []).some((k) => k.muuLaite)) this.kirjaa('taulukossa toisen laitteen uudempi kortti');
    return 'ok';
  }

  nimiNumerolla(nro) {
    const { jono } = linjanTilanneTilasta(this.tila);
    return jono.find((a) => a.nro === nro)?.nimi || this.tila.avaus?.nimet?.[nro] || '';
  }

  // Seuraava kohde linjalla: { nro, i } tai null (rata valmis tai ei ohjelmaa).
  kohta() {
    return linjanTilanneTilasta(this.tila).tilanne?.kohta || null;
  }

  voiKirjata() {
    return Boolean(this.tila.avaus) && !this.tila.korvattu && !this.tila.luovutettu && !this.tila.paperilla
      && !(this.tila.avaus.haltija && !this.tila.avaus.haltija.vapaa && !this.tila.avaus.haltija.oma && !this.tila.haltija);
  }

  // Napautus (NOLLA / OSUMA) linjan nykyiseen kohteeseen.
  merkitse(merkki) {
    const kohta = this.kohta();
    if (!kohta) return null;
    this.tila = { ...this.tila, ...merkitse(this.tila, kohta, merkki, this.nyt()) };
    this.viimeisinMuutos = Date.now();
    return kohta;
  }

  // Korjaus suoraan kortin kiekkoon (kirjaaja napauttaa kiekkoa ja vaihtaa merkin).
  korjaa(nro, i, merkki) {
    this.tila = { ...this.tila, ...merkitse(this.tila, { nro, i }, merkki, this.nyt()) };
    this.viimeisinMuutos = Date.now();
  }

  peru() {
    const tulos = peruMerkinta(this.tila, this.nyt());
    if (!tulos) return null;
    this.tila = { ...this.tila, kortit: tulos.kortit, historia: tulos.historia };
    this.viimeisinMuutos = Date.now();
    return tulos.kohta;
  }

  hairio(raja = 1) {
    const kohta = this.kohta();
    if (!kohta) return null;
    this.tila = { ...this.tila, ...hairio(this.tila, kohta, raja, this.nyt()) };
    this.viimeisinMuutos = Date.now();
    return kohta;
  }

  varoitus(syy, nolla = false) {
    const kohta = this.kohta();
    if (!kohta) return null;
    this.tila = { ...this.tila, ...varoitus(this.tila, kohta, syy, nolla, this.nyt()) };
    this.viimeisinMuutos = Date.now();
    return kohta;
  }

  // Linjan muutokset (laitteen valikosta).
  keskeyta(nro) {
    this.tila = { ...this.tila, keskeyttaneet: [...new Set([...this.tila.keskeyttaneet, nro])] };
  }

  ohita(nro) {
    this.tila = { ...this.tila, ohitetut: [...new Set([...this.tila.ohitetut, nro])] };
  }

  lahettamatta() {
    return lahettamattomat(this.tila.kortit, Infinity).length;
  }

  // ☰ › Luovuta rata: lähettää ensin kaiken, sitten vapauttaa radan.
  async luovuta() {
    for (let i = 0; i < 5 && this.lahettamatta() > 0; i++) await this.laheta();
    if (this.lahettamatta() > 0) return { virhe: 'Kaikkia kortteja ei saatu lähetettyä' };
    let res;
    try {
      res = await this.kutsu({ method: 'POST', toiminto: 'vapauta', body: { laite: this.tunnus, haltija: this.tila.haltija, linja: linjaTilasta(this.tila) } });
    } catch (error) {
      if (error instanceof VerkkoVirhe) return { virhe: 'Ei yhteyttä' };
      throw error;
    }
    if (res.status === 409) {
      this.tila = { ...this.tila, haltija: null, korvattu: korvausTieto(res.data.haltija, 0) };
      return { virhe: 'korvattu' };
    }
    if (res.status !== 200) return { virhe: res.data?.error, status: res.status };
    this.tila = { ...this.tila, haltija: null, luovutettu: true, lahetettyLinja: linjaTekstina(this.tila) };
    this.kirjaa('luovutti radan');
    return { ok: true };
  }

  // ☰ › Siirrä QR-koodilla: linkki uudelle laitteelle (toimii ilman verkkoa).
  siirtoLinkki() {
    return siirtoLinkki({
      perus: 'https://simulaatio.invalid/kirjaus.html', koodi: this.koodi, haltija: this.tila.haltija,
      kortit: lahettamattomat(this.tila.kortit, Infinity), linja: linjaTilasta(this.tila), nollaus: this.tila.nollaus || ''
    });
  }

  // Uusi laite lukee siirtolinkin (KirjausApp: kaytaLinkki + yhdistaSiirto).
  lueSiirtoLinkki(linkki) {
    const { siirto } = lueSiirto(new URL(linkki).hash, 25);
    if (siirto) this.tila = yhdistaSiirto(this.tila, siirto);
  }

  // Paperille tai takaisin mobiiliin (usePaperi asetaPaperi, yksinkertaistettu: ei vahvistuksia).
  async paperi(paalle) {
    if (!this.tila.haltija) return { virhe: 'ei haltija' };
    let res;
    try {
      res = await this.kutsu({ method: 'POST', toiminto: 'paperi', body: { laite: this.tunnus, haltija: this.tila.haltija, paalle, linja: linjaTilasta(this.tila) } });
    } catch (error) {
      if (!(error instanceof VerkkoVirhe)) throw error;
      if (paalle) this.tila = { ...this.tila, paperilla: this.tila.paperilla || 'paikallinen', paperiPaikallinen: true };
      return { virhe: 'Ei yhteyttä' };
    }
    if (res.status !== 200) return { virhe: res.data?.error, status: res.status };
    const t = this.tila;
    this.tila = {
      ...t, paperilla: res.data.paperilla || '', paperiPaikallinen: false,
      ...(!paalle ? { paperiPalattu: Date.now() } : {}), lahetettyLinja: JSON.stringify(linjaTilasta(t))
    };
    if (!paalle) await this.avaa();
    return { ok: true };
  }
}
