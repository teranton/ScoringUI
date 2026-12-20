// Simuloitu Compak ryhmittäin -layoutin puhelin (RyhmaNakyma layoutNro:lla, src/kirjaus/RyhmaKirjaus.jsx): samat
// tilasiirtymät ja johdetut arvot kuin komponentissa, ryhma.js:n funktioilla, mutta fetch on suora kutsu api/kirjaus.js:n
// käsittelijään. Komponentin useMemo- ja useEffect-ketju on tässä funktioina: nakyma() laskee ryhmät, valitun ryhmän,
// layoutin järjestyksen, kierroksen ja vuorossa olevan kiekon, ja vakiinnuta() tekee efektien tilamuutokset (kortin ryhmä,
// valittu ryhmä, Compak-kierroksen automaattinen hyväksyntä, vapaan layoutin otto, korvatun puhelimen lähetys).
// Pidä nämä samoina kuin RyhmaKirjaus.jsx:ssä (kommentit kertovat, mitä kohtaa kukin vastaa).
// Puhelin pitää jokaisen layoutin tilan erikseen kuten varasto.js (avain g<layout>): layoutin vaihto (onLayout) avaa
// toisen layoutin tilan, ja vain auki oleva layout lähettää korttejaan. Keskeyttäneet ja ryhmien kierto ovat yhteisiä.
import {
  aloitusAsema, aloitusLayout, asemaKesken, asemaKuitattu, compakLayout, kohdanOsa, korttiAvain, kuittaa, kuittaaAsema, kuittaaKorjatutKierrokset,
  lahettamattomat, layoutHyvaksytty, layoutJarjestys, merkitOf, merkitse, muunLayoutinLahetettavat, muunLayoutinOhitus, muunLayoutinVastaus, onCompak, otaTaydennykset, peru,
  ryhmatKorteista, seuraavaAsema, seuraavaKohta, sovitaPituudet, vaiheet, vaiheenJarjestys, vaiheKiekolle, yhdistaPalvelimelta
} from '../src/kirjaus/ryhma.js';
import { paperiVastauksesta } from '../src/kirjaus/paperi.js';
import { avauksenPohja, nollausVastaus, onUusiNollaus } from '../src/kirjaus/nollaus.js';
import { VerkkoVirhe } from './laite.js';

const TARKISTUS_VALI_MS = 60000;

// RyhmaKirjaus.jsx alkutila.
const alkutila = (tallessa, keskeyttaneet = null) => ({
  kortit: {}, historia: [], keskeyttaneet: [], avaus: null, haltija: null, korvattu: null, luovutettu: false,
  layout: null, asema: null, valittu: null, aanet: true, sovelletutTaydennykset: {}, taydennysIlmoitus: 0, hylattyIlmoitus: 0,
  paperilla: '', paperiPaikallinen: false, ryhma: null, korttiRyhmat: {},
  ...tallessa,
  ...(keskeyttaneet ? { keskeyttaneet } : {})
});

// RyhmaKirjaus.jsx korvausTieto.
const korvausTieto = (haltija, kirjattu, taydennetty) => ({
  nimi: haltija?.nimi || '', otettu: haltija?.otettu || '', vapaa: Boolean(haltija?.vapaa), kirjattu: kirjattu || 0, taydennetty: taydennetty || 0
});

// RyhmaKirjaus.jsx taydennettyna.
const taydennettyna = (t, taydennykset, layoutit) => {
  if (!taydennykset || !layoutit) return t;
  const tulos = otaTaydennykset(t.kortit, taydennykset, layoutit, t.sovelletutTaydennykset || {});
  return { ...t, kortit: tulos.kortit, sovelletutTaydennykset: tulos.sovelletut, taydennysIlmoitus: (t.taydennysIlmoitus || 0) + tulos.taytetyt };
};

export class SimLayoutPuhelin {
  // sarake: koodin layout (ScoringLibin radan layoutkoodi). api ja kadonneetVastaukset kuten SimLaite.
  constructor({ tunnus, nimi, koodi, sarake, api, satunnainen = Math.random, kadonneetVastaukset = 0 }) {
    this.tunnus = tunnus;
    this.nimi = nimi || tunnus;
    this.koodi = koodi;
    this.koodinLayout = sarake;
    this.layoutNro = sarake;
    this.api = api;
    this.satunnainen = satunnainen;
    this.kadonneetVastaukset = kadonneetVastaukset;
    this.verkossa = true;
    // Layoutien tilat (varasto.js lueRata / tallennaRata avaimella g<layout>), keskeyttäneet ja kierto kisaa kohden.
    this.tallessa = {};
    this.keskeyttaneet = [];
    this.suoraan = [];
    this.tila = alkutila({}, []);
    this.tarkistettu = Date.now();
    this.tapahtumat = [];
    this.viimeisinMuutos = null;
  }

  kirjaa(teksti) {
    this.tapahtumat.push(`${new Date(Date.now()).toISOString().slice(11, 19)} ${this.tunnus} L${this.layoutNro}: ${teksti}`);
  }

  async kutsu(opts) {
    if (!this.verkossa) throw new VerkkoVirhe('Failed to fetch');
    const vastaus = await this.api({ ...opts, koodi: this.koodi, kysely: { layout: String(this.layoutNro) } });
    if (this.kadonneetVastaukset > 0 && this.satunnainen() < this.kadonneetVastaukset) {
      this.kirjaa(`vastaus katosi (${opts.toiminto} ${vastaus.status})`);
      throw new VerkkoVirhe('Failed to fetch');
    }
    return vastaus;
  }

  asetaTila(uusi) {
    this.tila = uusi;
    // Keskeyttäneet talteen kisaa kohden (tallennaKeskeyttaneet), jotta seuraava layout saa ne.
    this.keskeyttaneet = uusi.keskeyttaneet;
  }

  // Layoutin vaihto (KirjausApp vaihdaLayout → uusi RyhmaNakyma key:llä): nykyinen tila jää talteen, uusi luetaan.
  async avaaLayout(nro) {
    this.tallessa[this.layoutNro] = this.tila;
    this.layoutNro = nro;
    this.tila = alkutila(this.tallessa[nro] || {}, this.keskeyttaneet);
    this.tarkistettu = Date.now();
    this.muutOhitetaan = new Set();
    this.kirjaa('layout auki');
    await this.avaa();
  }

  // Kaikkien layoutien tilat (auki oleva mukaan lukien).
  kaikkiTilat() {
    return { ...this.tallessa, [this.layoutNro]: this.tila };
  }

  // Avaus (useEffect latausKierros). Palauttaa true, jos onnistui.
  async avaa() {
    const headers = { 'x-kirjaus-laite': this.tunnus };
    if (this.tila.haltija) headers['x-kirjaus-haltija'] = this.tila.haltija;
    let res;
    try {
      res = await this.kutsu({ method: 'GET', toiminto: 'avaa', headers });
    } catch (error) {
      if (error instanceof VerkkoVirhe) return false;
      throw error;
    }
    const data = res.data || {};
    if (res.status !== 200) {
      if (res.status === 409 && this.layoutNro !== this.koodinLayout) {
        await this.avaaLayout(this.koodinLayout);
        return false;
      }
      this.kirjaa(`avaus ${res.status}: ${data.error}`);
      this.avausVirhe = true;
      return false;
    }
    this.avausVirhe = false;
    this.avattu = Date.now();
    // Kilpailutoimisto nollasi kirjauksen: puhelimen vanhat tiedot pois ennen yhdistämistä (nollaus.js), myös ryhmien
    // aseman 5 valinnat.
    const nollattu = onUusiNollaus(data.nollattu, this.tila.nollaus);
    if (nollattu) {
      this.kirjaa(`nollaus ${data.nollattu}: vanhat tiedot pois`);
      this.suoraan = [];
    }
    const korvattu = !nollattu && Boolean(this.tila.haltija) && !data.haltija?.oma && !data.haltija?.tamaLaite;
    const t = avauksenPohja(this.tila, data.nollattu, () => alkutila({ aanet: this.tila.aanet }));
    const odottavat = korvattu && lahettamattomat(t.kortit).length > 0;
    const kortit = sovitaPituudet(odottavat ? t.kortit : yhdistaPalvelimelta(t.kortit, data.kortit, { kaikki: true }), data.layoutit || [], t.avaus?.layoutit || []);
    let korttiRyhmat = t.korttiRyhmat || {};
    for (const k of data.kortit || []) {
      const avain = korttiAvain(k.layout, k.nro);
      if (Number.isInteger(k.ryhma) && /[XO]/.test(k.merkit || '') && korttiRyhmat[avain] == null) korttiRyhmat = { ...korttiRyhmat, [avain]: k.ryhma };
    }
    const paperi = t.paperiPaikallinen ? {} : { paperilla: data.paperilla || '' };
    this.asetaTila({
      ...taydennettyna({ ...t, avaus: data, kortit, korttiRyhmat, ...paperi }, data.haltija?.oma ? data.taydennykset : null, data.layoutit),
      ...(korvattu && lahettamattomat(t.kortit).length === 0 ? { haltija: null, korvattu: korvausTieto(data.haltija, 0) } : {})
    });
    if (korvattu) this.kirjaa(odottavat ? 'avaus: korvattu, lähettämättömiä kortteja' : 'avaus: korvattu');
    return true;
  }

  // otaRyhma. pin: kilpailutoimiston vaihto-PIN.
  async ota({ pin = '' } = {}) {
    let res;
    try {
      res = await this.kutsu({ method: 'POST', toiminto: 'ota', body: { laite: this.tunnus, nimi: this.nimi, ...(pin ? { pin } : {}) } });
    } catch (error) {
      if (error instanceof VerkkoVirhe) return { virhe: 'Ei yhteyttä' };
      throw error;
    }
    const data = res.data || {};
    if (res.status !== 200) {
      if (data.haltija) this.asetaTila({ ...this.tila, avaus: this.tila.avaus ? { ...this.tila.avaus, haltija: data.haltija } : this.tila.avaus });
      this.kirjaa(`otto ${res.status}: ${data.error}`);
      return { virhe: data.error, status: res.status };
    }
    const t = this.tila;
    this.asetaTila({ ...t, haltija: data.haltija, korvattu: null, luovutettu: false, avaus: t.avaus ? { ...t.avaus, haltija: data.tila } : t.avaus });
    this.kirjaa(`otti layoutin (${pin ? 'PIN' : 'vapaa'})`);
    await this.avaa();
    return { ok: true };
  }

  // laheta. pakota: oikea puhelin tarkistaa minuutin välein myös ilman lähetettävää (TARKISTUS_VALI_MS).
  async laheta() {
    const { avaus: avattu, haltija, korvattu, luovutettu } = this.tila;
    if (korvattu || luovutettu || !avattu) return 'ei';
    const lahetetyt = lahettamattomat(this.tila.kortit, 60, avattu.layoutit);
    if (lahetetyt.length === 0 && haltija) await this.lahetaMuutLayoutit();
    if (lahetetyt.length === 0 && (!haltija || Date.now() - this.tarkistettu < TARKISTUS_VALI_MS)) return 'ei';
    if (!haltija) {
      if (avattu.haltija?.vapaa) await this.ota();
      return 'otto';
    }
    let res;
    try {
      res = await this.kutsu({ method: 'POST', toiminto: 'tallenna', body: { laite: this.tunnus, haltija, nollaus: this.tila.nollaus || '', kortit: lahetetyt } });
    } catch (error) {
      if (error instanceof VerkkoVirhe) return 'verkko';
      throw error;
    }
    const data = res.data || {};
    if (res.status === 409 && data.korvattu) {
      const t = this.tila;
      this.asetaTila({
        ...t, haltija: null, korvattu: korvausTieto(data.haltija, data.kirjattu, data.taydennetty),
        avaus: t.avaus ? { ...t.avaus, haltija: data.haltija || t.avaus.haltija } : t.avaus
      });
      this.kirjaa(`korvattu (täydennetty ${data.taydennetty}, ristiriitoja ${data.kirjattu})`);
      return 'korvattu';
    }
    // Kilpailutoimisto nollasi kirjauksen: avaus poistaa vanhat tiedot, mitään ei lähetetä (nollausVastaus).
    if (res.status === 409 && data.nollattu) {
      this.nollausMuisti = this.nollausMuisti || { current: null };
      const virhe = nollausVastaus(data.nollattu, this.nollausMuisti);
      this.kirjaa(`tallennus torjuttiin: nollattu ${data.nollattu}${virhe ? ` (${virhe})` : ''}`);
      if (!virhe) await this.avaa();
      return 'nollattu';
    }
    if (res.status !== 200) {
      this.kirjaa(`tallennus ${res.status}: ${data.error}`);
      return 'virhe';
    }
    this.tarkistettu = Date.now();
    const hylatyt = (data.hylatyt || []).filter((h) => h.syy === 'ryhma' || h.syy === 'layout').length;
    if (hylatyt) this.kirjaa(`${hylatyt} korttia hylättiin`);
    const t = this.tila;
    this.asetaTila({
      ...taydennettyna({ ...t, kortit: kuittaa(t.kortit, lahetetyt, data) }, data.taydennykset, t.avaus?.layoutit),
      hylattyIlmoitus: (t.hylattyIlmoitus || 0) + hylatyt,
      ...paperiVastauksesta(t, data.paperilla, false)
    });
    if ((data.hylatyt || []).some((h) => h.syy === 'kohteet')) await this.avaa();
    if ((data.uudemmat || []).some((k) => k.muuLaite)) this.kirjaa('taulukossa toisen puhelimen uudempi kortti');
    return 'ok';
  }

  // lahetaMuutLayoutit: aiempien layoutien lähettämättömät kortit (tallessa olevat tilat).
  async lahetaMuutLayoutit() {
    this.muutOhitetaan = this.muutOhitetaan || new Set();
    for (const m of this.tila.avaus?.muut || []) {
      if (m.nro === this.layoutNro || this.muutOhitetaan.has(m.nro)) continue;
      const t = this.tallessa[m.nro];
      const lahetetyt = muunLayoutinLahetettavat(t);
      if (lahetetyt.length === 0) continue;
      let res;
      try {
        if (!this.verkossa) throw new VerkkoVirhe('Failed to fetch');
        res = await this.api({ method: 'POST', toiminto: 'tallenna', koodi: this.koodi, kysely: { layout: String(m.nro) }, body: { laite: this.tunnus, haltija: t.haltija, nollaus: t.nollaus || '', kortit: lahetetyt } });
        if (this.kadonneetVastaukset > 0 && this.satunnainen() < this.kadonneetVastaukset) throw new VerkkoVirhe('Failed to fetch');
      } catch (error) {
        if (error instanceof VerkkoVirhe) return;
        throw error;
      }
      if (muunLayoutinOhitus(res.status, res.data || {})) this.muutOhitetaan.add(m.nro);
      const uusi = muunLayoutinVastaus(this.tallessa[m.nro], lahetetyt, res.status, res.data || {});
      if (uusi !== this.tallessa[m.nro]) {
        this.tallessa[m.nro] = uusi;
        this.kirjaa(`lähetti layoutin ${m.nro} jääneet kortit (${lahetetyt.length}, ${res.status})`);
      }
    }
  }

  // RyhmaKirjaus.jsx:n johdetut arvot (ryhmat … jatkoLayout) nykyisestä tilasta.
  nakyma() {
    const t = this.tila;
    const layoutNro = this.layoutNro;
    const avausData = t.avaus;
    const ryhmat = ryhmatKorteista(avausData?.ryhmat || [], t.kortit, t.korttiRyhmat, layoutNro);
    const ryhmaValmis = (r) => {
      const l = avausData?.layoutit?.[0];
      if (!r.ampujat.some((a) => !t.keskeyttaneet.includes(a.nro))) return true;
      return Boolean(l) && layoutHyvaksytty(l, r.ampujat, t.kortit, t.keskeyttaneet);
    };
    const valittuRyhma = ryhmat.find((r) => r.ryhma === t.ryhma) || ryhmat.find((r) => !ryhmaValmis(r)) || ryhmat[ryhmat.length - 1] || null;
    let avaus = avausData;
    if (avausData) {
      const l = avausData.layoutit?.[0];
      const r = valittuRyhma;
      const compak = l?.compak ? { ...l.compak, odotus: !(r && this.suoraan.includes(r.ryhma)) } : l?.compak;
      avaus = {
        ...avausData, ryhma: r?.ryhma ?? null, ampujat: r?.ampujat || [],
        layoutit: l ? [{ ...l, compak, kierros: r?.kierros || 0, aika: r?.aika, paiva: r?.paiva }] : []
      };
    }
    const ampujat = avaus?.ampujat || [];
    const nrot = new Set(ampujat.map((a) => a.nro));
    const ryhmanKortit = Object.fromEntries(Object.entries(t.kortit).filter(([, k]) => nrot.has(k.nro)));
    const jarjestys = layoutJarjestys(avaus?.layoutit).map((l) => compakLayout(l, ampujat, ryhmanKortit, t.keskeyttaneet));
    const layout = jarjestys.find((l) => l.nro === t.layout) || aloitusLayout(jarjestys, ampujat, t.kortit, t.keskeyttaneet);
    const asemat = layout ? vaiheet(layout) : [];
    const compak = onCompak(layout);
    const asema = layout ? Math.min(t.asema ?? aloitusAsema(layout, ampujat, t.kortit, t.keskeyttaneet), asemat.length - 1) : 0;
    const vuoro = compak ? vaiheenJarjestys(layout, asema, ampujat) : ampujat;
    const kohta = layout ? seuraavaKohta(layout, asema, vuoro, t.kortit, t.valittu, t.keskeyttaneet) : null;
    const avattuHaltija = avaus?.haltija;
    const varattu = !t.haltija && avattuHaltija && !avattuHaltija.oma && !avattuHaltija.vapaa && !avattuHaltija.tamaLaite;
    const aktiiviset = ampujat.filter((a) => !t.keskeyttaneet.includes(a.nro));
    const kuittaamatta = Boolean(layout) && !kohta && aktiiviset.some((a) => !asemaKuitattu(t.kortit, layout, a.nro, asema));
    const seuraavaKesken = layout ? seuraavaAsema(layout, asema, aktiiviset, t.kortit) : null;
    const layoutValmis = Boolean(layout) && layoutHyvaksytty(layout, ampujat, t.kortit, t.keskeyttaneet);
    const seuraavaRyhma = valittuRyhma
      ? ryhmat.slice(ryhmat.indexOf(valittuRyhma) + 1).find((r) => !ryhmaValmis(r)) || ryhmat.find((r) => r !== valittuRyhma && !ryhmaValmis(r)) || null
      : null;
    const kaikkiLayoutit = avausData?.muut || [];
    const omanRata = kaikkiLayoutit.find((m) => m.nro === layoutNro)?.rata;
    const muutLayoutit = kaikkiLayoutit.filter((m) => omanRata == null || m.rata == null || m.rata === omanRata);
    const jatkoLayout = !seuraavaRyhma
      ? [...muutLayoutit.filter((m) => m.nro > layoutNro), ...muutLayoutit.filter((m) => m.nro < layoutNro)]
        .find((m) => (m.vapaa || m.tamaLaite) && !m.paperilla) || null
      : null;
    return {
      ryhmat, valittuRyhma, avaus, ampujat, jarjestys, layout, asemat, asema, compak, kohta, varattu, aktiiviset, kuittaamatta, seuraavaKesken,
      layoutValmis, seuraavaRyhma, jatkoLayout, muutLayoutit,
      kirjausNakyvissa: Boolean(layout) && !t.korvattu && !t.luovutettu && !varattu && !t.paperilla,
      otaHeti: Boolean(avattuHaltija && !t.korvattu && !t.luovutettu
        && ((!t.haltija && avattuHaltija.vapaa) || (avattuHaltija.tamaLaite && !avattuHaltija.oma))),
      korvattuAvauksessa: Boolean(t.haltija && avattuHaltija && !avattuHaltija.oma && !avattuHaltija.tamaLaite)
    };
  }

  // RyhmaKirjaus.jsx:n efektit, kunnes tila ei enää muutu (React ajaa ne jokaisen renderöinnin jälkeen).
  async vakiinnuta() {
    for (let kierros = 0; kierros < 10; kierros++) {
      const n = this.nakyma();
      const t = this.tila;
      // Kortti, joka saa ensimmäisen merkintänsä, jää valitun ryhmän kiertoon.
      if (n.valittuRyhma) {
        const uudet = {};
        for (const a of n.valittuRyhma.ampujat) {
          const avain = korttiAvain(this.layoutNro, a.nro);
          if (/[XO]/.test(t.kortit[avain]?.merkit || '') && t.korttiRyhmat?.[avain] == null) uudet[avain] = n.valittuRyhma.ryhma;
        }
        if (Object.keys(uudet).length) {
          this.asetaTila({ ...t, korttiRyhmat: { ...t.korttiRyhmat, ...uudet } });
          continue;
        }
      }
      // Valittu ryhmä talteen.
      if (n.valittuRyhma && t.ryhma !== n.valittuRyhma.ryhma) {
        this.asetaTila({ ...t, ryhma: n.valittuRyhma.ryhma, ...(t.ryhma != null ? { asema: null, valittu: null } : {}) });
        continue;
      }
      // Compak: ammuttu kierros hyväksytään itsestään (automaattinenKuittaus).
      if (n.compak && n.kuittaamatta && n.layout) {
        const mukana = n.ampujat.filter((a) => !t.keskeyttaneet.includes(a.nro));
        const kortit = mukana.reduce((k, a) => kuittaaAsema(k, n.layout, a.nro, n.asema), t.kortit);
        const seuraavaA = asemaKesken(n.layout, n.asema, mukana, kortit) ? null : seuraavaAsema(n.layout, n.asema, mukana, kortit);
        if (kortit === t.kortit && (seuraavaA ?? n.asema) === t.asema) break;
        this.asetaTila({ ...t, kortit, layout: n.layout.nro, asema: seuraavaA ?? n.asema, valittu: null });
        this.viimeisinMuutos = Date.now();
        continue;
      }
      // Myöhäisen korjauksen poistama aiemman kierroksen hyväksyntä takaisin (korjattuKierros).
      if (n.compak && n.layout) {
        const kortit = kuittaaKorjatutKierrokset(n.layout, n.asema, n.ampujat, t.kortit, t.keskeyttaneet);
        if (kortit !== t.kortit) {
          this.asetaTila({ ...t, kortit });
          this.viimeisinMuutos = Date.now();
          continue;
        }
      }
      if (n.otaHeti) {
        const ennen = this.tila;
        await this.ota();
        if (this.tila === ennen) break;
        continue;
      }
      if (n.korvattuAvauksessa) {
        const ennen = this.tila;
        await this.laheta();
        if (this.tila === ennen) break;
        continue;
      }
      break;
    }
  }

  voiKirjata() {
    return Boolean(this.tila.avaus) && this.nakyma().kirjausNakyvissa;
  }

  // merkitseKohta. Palauttaa { layout, nro, i } tai null.
  merkitse(merkki) {
    const n = this.nakyma();
    if (!n.layout || !n.kohta) return null;
    const { layout, asema, kohta } = n;
    const t = this.tila;
    const uusi = merkitse(t, layout, kohta, merkki);
    const v = kohdanOsa(layout, asema, kohta.i);
    const valmis = !merkitOf(uusi.kortit, layout, kohta.nro).slice(v.alku, v.loppu).includes('-');
    this.asetaTila({ ...t, ...uusi, layout: layout.nro, asema, valittu: valmis ? null : kohta.nro });
    this.viimeisinMuutos = Date.now();
    return { layout: layout.nro, nro: kohta.nro, i: kohta.i };
  }

  // Korjaustila: napautettu kiekko vaihtuu (korjaa). Ampuja voi olla toisessa ryhmässä: kirjaaja valitsee sen ryhmän
  // valikosta, korjaa ja palaa nykyiseen ryhmään. Palauttaa false, jos korjaus ei onnistu (kortti toisella layoutilla).
  korjaa(layoutNro, nro, i, merkki) {
    if (layoutNro !== this.layoutNro) return false;
    const n = this.nakyma();
    const ryhma = n.ryhmat.find((r) => r.ampujat.some((a) => a.nro === nro));
    if (!ryhma) return false;
    const palaa = n.valittuRyhma && ryhma.ryhma !== n.valittuRyhma.ryhma ? n.valittuRyhma.ryhma : null;
    if (palaa !== null) this.valitseRyhma(ryhma.ryhma);
    const layout = this.nakyma().layout;
    const vanha = merkitOf(this.tila.kortit, layout, nro)[i];
    if (vanha !== '-' && vanha !== merkki) {
      this.asetaTila({ ...this.tila, ...merkitse(this.tila, layout, { nro, i }, merkki) });
      this.viimeisinMuutos = Date.now();
    }
    if (palaa !== null) this.valitseRyhma(palaa);
    return true;
  }

  // peruViimeisin.
  peru() {
    const n = this.nakyma();
    if (!n.avaus) return null;
    const t = this.tila;
    const tuore = peru(t, n.avaus.layoutit);
    if (!tuore) return null;
    const tl = n.avaus.layoutit.find((x) => x.nro === tuore.kohta.layout);
    const toinenRyhma = !n.ampujat.some((a) => a.nro === tuore.kohta.nro)
      ? n.ryhmat.find((r) => r.ampujat.some((a) => a.nro === tuore.kohta.nro)) : null;
    this.asetaTila({
      ...t, kortit: tuore.kortit, historia: tuore.historia, layout: tuore.kohta.layout,
      ...(toinenRyhma ? { ryhma: toinenRyhma.ryhma, asema: null } : {
        asema: tl ? vaiheKiekolle(n.jarjestys.find((x) => x.nro === tl.nro) || tl, tuore.kohta.nro, tuore.kohta.i) : t.asema
      }),
      valittu: tuore.kohta.nro
    });
    this.viimeisinMuutos = Date.now();
    return tuore.kohta;
  }

  // vaihdaKeskeytys.
  keskeyta(nro) {
    const t = this.tila;
    if (t.keskeyttaneet.includes(nro)) return;
    this.asetaTila({ ...t, keskeyttaneet: [...t.keskeyttaneet, nro], valittu: null });
  }

  valitseRyhma(ryhma) {
    const n = this.nakyma();
    const kortit = n.layout ? kuittaaKorjatutKierrokset(n.layout, -1, n.ampujat, this.tila.kortit, this.tila.keskeyttaneet) : this.tila.kortit;
    this.asetaTila({ ...this.tila, kortit, ryhma, layout: this.layoutNro, asema: null, valittu: null });
  }

  // valitseAsema (napista "Siirtykää: kierros N").
  valitseAsema(a) {
    this.asetaTila({ ...this.tila, layout: this.nakyma().layout?.nro ?? null, asema: a, valittu: null });
  }

  // Ryhmän kierto (vaihdaKierto) ennen ryhmän ensimmäistä merkintää.
  vaihdaKierto(ryhma) {
    this.suoraan = this.suoraan.includes(ryhma) ? this.suoraan.filter((x) => x !== ryhma) : [...this.suoraan, ryhma];
    this.asetaTila({ ...this.tila, asema: null, valittu: null });
  }

  lahettamatta() {
    return lahettamattomat(this.tila.kortit, Infinity).length;
  }

  // Lähettämättömät kortit kaikilla layouteilla: { layout: määrä }.
  lahettamattaKaikki() {
    return Object.fromEntries(Object.entries(this.kaikkiTilat())
      .map(([l, t]) => [l, t.korvattu || t.luovutettu ? 0 : lahettamattomat(t.kortit, Infinity).length]).filter(([, m]) => m > 0));
  }

  // ☰ › Luovuta layout: lähettää ensin kaiken, sitten vapauttaa.
  async luovuta() {
    for (let i = 0; i < 5 && this.lahettamatta() > 0; i++) await this.laheta();
    if (this.lahettamatta() > 0) return { virhe: 'Kaikkia kortteja ei saatu lähetettyä' };
    let res;
    try {
      res = await this.kutsu({ method: 'POST', toiminto: 'vapauta', body: { laite: this.tunnus, haltija: this.tila.haltija } });
    } catch (error) {
      if (error instanceof VerkkoVirhe) return { virhe: 'Ei yhteyttä' };
      throw error;
    }
    if (res.status === 409) {
      this.asetaTila({ ...this.tila, haltija: null, korvattu: korvausTieto(res.data?.haltija, 0) });
      return { virhe: 'korvattu' };
    }
    if (res.status !== 200) return { virhe: res.data?.error, status: res.status };
    this.asetaTila({ ...this.tila, haltija: null, luovutettu: true });
    this.kirjaa('luovutti layoutin');
    return { ok: true };
  }
}
