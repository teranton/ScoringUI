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
 * @param {{ nykyinen: () => object|null|Promise<object|null>, asetaKisa: (kisa) => void, ilmoita: (viesti|null) => void, tanaan?: () => string }} o
 *   nykyinen = näkymän kisa ennen muutosta, asetaKisa = päivitetty kisa näkymälle, ilmoita = { tyyppi, teksti }.
 */
export function automaattisellaAikataululla(varasto, { nykyinen, asetaKisa, ilmoita, tanaan }) {
  async function paivita(id, ennen, { aina = false } = {}) {
    if (!ennen || String(ennen.kilpailu.id) !== String(id)) return null;
    if (!aina && !automaattinenKaytossa(ennen.kilpailu.asetukset)) return null;
    let jalkeen = await varasto.kilpailu(id);
    if (!automaattinenKaytossa(jalkeen.kilpailu.asetukset)) return null;
    const ryhmat = puuttuvatRyhmat(jalkeen);
    const valmis = automaattinenPaivitys(ennen, jalkeen, tanaan ? { tanaan: tanaan() } : {});
    // Ryhmättömät ampujat saavat ryhmän vain, kun aikataulu päivitetään (ei käsin tehtyyn aikatauluun eikä kisan aikana).
    if (ryhmat.length && valmis?.tila !== 'ohitettu') {
      await varasto.tallennaJarjestys(id, ryhmat);
      jalkeen = await varasto.kilpailu(id);
    }
    const tulos = ryhmat.length && valmis?.tila !== 'ohitettu' ? automaattinenPaivitys(ennen, jalkeen, tanaan ? { tanaan: tanaan() } : {}) : valmis;
    if (!tulos || tulos.tila === 'ennallaan') {
      asetaKisa(jalkeen);
      return jalkeen;
    }
    if (tulos.tila === 'paivitetty') {
      await varasto.tallennaAikataulu(id, tulos.paikat);
      jalkeen = await varasto.kilpailu(id);
    }
    asetaKisa(jalkeen);
    ilmoita(ilmoitusTeksti(tulos));
    return jalkeen;
  }

  // Alkuperäinen toiminto ensin; aikataulun virhe ilmoitetaan, mutta toiminnon tulos palautetaan silti.
  const seuraa = (nimi, ehto = () => true) => async (id, ...args) => {
    const ennen = await nykyinen();
    const tulos = await varasto[nimi](id, ...args);
    const kaytossa = ehto(ennen, ...args);
    if (kaytossa) {
      try {
        const jalkeen = await paivita(id, ennen, { aina: kaytossa === 'aina' });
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
    lisaaOsallistujat: seuraa('lisaaOsallistujat'),
    siirraIlmoittautuneet: seuraa('siirraIlmoittautuneet'),
    poistaOsallistuja: seuraa('poistaOsallistuja'),
    tallennaJarjestys: seuraa('tallennaJarjestys'),
    paivitaOsallistuja: seuraa('paivitaOsallistuja', osallistujaMuuttuu),
    paivitaKilpailu: seuraa('paivitaKilpailu', asetusMuuttuu)
  };
}
