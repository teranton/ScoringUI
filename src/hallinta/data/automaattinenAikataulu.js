// src/hallinta/data/automaattinenAikataulu.js
// Tietovarasto, joka päivittää kisan aikataulun automaattisesti (asetus AIKATAULU_AUTOMAATTINEN,
// logiikka/automaattinenAikataulu.js), kun osallistujat, numerot, ryhmät tai aikataulun asetukset muuttuvat.
// Kääre kutsuu ensin alkuperäistä toimintoa ja vasta sen onnistuttua laskee ja tallentaa aikataulun; aikataulun
// virhe ei kumoa muutosta, vaan näkyy järjestäjälle ilmoituksena. Aikataulu-sivu tallentaa omat muutoksensa
// alkuperäisellä varastolla (`raaka`), jotta käsin tehty aikataulu ei laukaise uutta laskentaa.

import { AIKATAULUN_AVAIMET, automaattinenKaytossa, automaattinenPaivitys, puuttuvatRyhmat } from '../logiikka/automaattinenAikataulu.js';

const ilmoitusTeksti = (tulos) => (tulos.tila === 'paivitetty'
  ? { tyyppi: 'ok', teksti: tulos.uusi ? 'Aikataulu tehtiin automaattisesti osallistujista.' : 'Aikataulu päivitettiin automaattisesti.' }
  : { tyyppi: 'varoitus', teksti: `Aikataulua ei päivitetty automaattisesti: ${tulos.syy}.` });

/**
 * @param varasto alkuperäinen tietovarasto
 * @param {{ nykyinen: () => object|null|Promise<object|null>, asetaKisa: (paivitys: (kisa) => object) => void,
 *           ilmoita: (viesti|null) => void, tanaan?: () => string }} o
 *   nykyinen = näkymän kisa (vain vihje: pois päältä olevassa kisassa varastoa ei lueta turhaan),
 *   asetaKisa = näkymän kisan päivitysfunktio, ilmoita = { tyyppi, teksti }.
 */
export function automaattisellaAikataululla(varasto, { nykyinen, asetaKisa, ilmoita, tanaan }) {
  const viimeisin = new Map(); // kisa → viimeisimmän päivityksen tulos (Aikataulu-sivu: tallentuiko esikatselu)
  const paiva = () => (tanaan ? { tanaan: tanaan() } : {});

  // Näkymän kisa päivittyy: aikataulu ja kilpailu (versio) uusimmat, olemassa olevat osallistujat saavat numeron,
  // ryhmän ja version. Uusia osallistujia ei lisätä, koska näkymä lisää toiminnon palauttamat itse.
  const paivitaNakyma = (jalkeen) => asetaKisa((x) => {
    if (!x || String(x.kilpailu.id) !== String(jalkeen.kilpailu.id)) return x;
    const uudet = new Map(jalkeen.osallistujat.map((o) => [String(o.id), o]));
    return {
      ...x, kilpailu: { ...x.kilpailu, ...jalkeen.kilpailu }, aikataulu: jalkeen.aikataulu,
      osallistujat: x.osallistujat.map((o) => { const u = uudet.get(String(o.id)); return u ? { ...o, numero: u.numero, ryhma: u.ryhma, versio: u.versio } : o; })
    };
  });

  async function paivita(id, ennen) {
    let jalkeen = await varasto.kilpailu(id);
    if (!automaattinenKaytossa(jalkeen.kilpailu.asetukset)) return null;
    // Ryhmättömien ryhmät lasketaan ensin muistissa: ilman niitä ryhmäaikataulua ei voi laskea. Ne tallennetaan vain,
    // kun aikataulukin päivittyy (ei käsin tehtyyn aikatauluun eikä kisan aikana).
    const ryhmat = puuttuvatRyhmat(jalkeen);
    const ryhmilla = (k) => {
      const r = new Map(ryhmat.map((x) => [String(x.id), x.ryhma]));
      return { ...k, osallistujat: k.osallistujat.map((o) => (r.has(String(o.id)) ? { ...o, ryhma: r.get(String(o.id)) } : o)) };
    };
    let tulos = automaattinenPaivitys(ennen, ryhmat.length ? ryhmilla(jalkeen) : jalkeen, paiva());
    if (ryhmat.length && tulos && tulos.tila !== 'ohitettu') {
      await varasto.tallennaJarjestys(id, ryhmat);
      jalkeen = await varasto.kilpailu(id);
      tulos = automaattinenPaivitys(ennen, jalkeen, paiva());
    }
    if (tulos?.tila === 'paivitetty') {
      await varasto.tallennaAikataulu(id, tulos.paikat);
      jalkeen = await varasto.kilpailu(id);
    }
    viimeisin.set(String(id), tulos);
    paivitaNakyma(jalkeen);
    if (tulos && tulos.tila !== 'ennallaan') ilmoita(ilmoitusTeksti(tulos));
    return jalkeen;
  }

  // Alkuperäinen toiminto ensin; aikataulun virhe ilmoitetaan, mutta toiminnon tulos palautetaan silti.
  // Kisa ennen muutosta luetaan varastosta (toisen käyttäjän muutokset mukana), kun päivitys voi olla käytössä.
  const seuraa = (nimi, ehto = () => true) => async (id, ...args) => {
    viimeisin.delete(String(id));
    const vihje = await nykyinen();
    const kaytossa = ehto(vihje, ...args);
    const ennen = kaytossa && (kaytossa === 'aina' || !vihje || automaattinenKaytossa(vihje.kilpailu.asetukset))
      ? await varasto.kilpailu(id).catch(() => null) : null;
    const tulos = await varasto[nimi](id, ...args);
    if (ennen && (kaytossa === 'aina' || automaattinenKaytossa(ennen.kilpailu.asetukset))) {
      try {
        const jalkeen = await paivita(id, ennen);
        // Kilpailun versio kasvaa aikataulun tallennuksessa: näkymä saa uusimman, ettei seuraava tallennus ole ristiriita.
        if (nimi === 'paivitaKilpailu' && jalkeen) return jalkeen.kilpailu;
        if (jalkeen) return tuoreet(tulos, jalkeen);
      } catch (e) {
        ilmoita({ tyyppi: 'virhe', teksti: `Aikataulun automaattinen päivitys epäonnistui: ${e.message}` });
      }
    }
    return tulos;
  };

  // Toiminnon palauttamat osallistujat saavat aikataulun päivityksen jälkeiset numerot, ryhmät ja versiot, koska
  // näkymä korvaa niillä paikallisen kopionsa (muuten seuraava muutos näyttäisi käsin tehdyltä tai olisi ristiriita).
  const tuoreet = (tulos, jalkeen) => {
    const uudet = new Map(jalkeen.osallistujat.map((o) => [String(o.id), o]));
    const yksi = (o) => {
      const u = o && o.id != null ? uudet.get(String(o.id)) : null;
      return u ? { ...o, numero: u.numero, ryhma: u.ryhma, versio: u.versio } : o;
    };
    if (Array.isArray(tulos)) return tulos.map(yksi);
    if (tulos && Array.isArray(tulos.lisatyt)) return { ...tulos, lisatyt: tulos.lisatyt.map(yksi) };
    if (tulos && tulos.id != null && 'nimi' in tulos) return yksi(tulos);
    return tulos;
  };

  // Osallistujan muutos vaikuttaa aikatauluun vain, jos peruminen, numero tai ryhmä muuttuu.
  const osallistujaMuuttuu = (ennen, o) => {
    const vanha = ennen?.osallistujat.find((x) => String(x.id) === String(o?.id));
    return !vanha || ['peruttu', 'numero', 'ryhma'].some((k) => k in o && (o[k] ?? null) !== (vanha[k] ?? null));
  };
  // Asetusten muutos: aikataulun asetus, tai automaattinen päivitys juuri päälle (silloin lasketaan heti).
  const asetusMuuttuu = (ennen, muutos) => {
    const a = muutos?.asetukset || {};
    if (!Object.keys(a).some((k) => AIKATAULUN_AVAIMET.includes(k))) return false;
    return automaattinenKaytossa({ ...ennen?.kilpailu.asetukset, ...a }) ? 'aina' : false;
  };

  return {
    ...varasto,
    raaka: varasto,
    /** Viimeisimmän automaattisen päivityksen tulos kisalle (null = ei käytössä tai ei vielä ajettu). */
    viimeisinAikataulu: (id) => viimeisin.get(String(id)) ?? null,
    lisaaOsallistujat: seuraa('lisaaOsallistujat'),
    siirraIlmoittautuneet: seuraa('siirraIlmoittautuneet'),
    poistaOsallistuja: seuraa('poistaOsallistuja'),
    tallennaJarjestys: seuraa('tallennaJarjestys'),
    // Radat ja asemat: aikataulu seuraa layouteja (verrataan muutosta edeltäviin layouteihin).
    tallennaRakenne: seuraa('tallennaRakenne'),
    paivitaOsallistuja: seuraa('paivitaOsallistuja', osallistujaMuuttuu),
    paivitaKilpailu: seuraa('paivitaKilpailu', asetusMuuttuu)
  };
}
