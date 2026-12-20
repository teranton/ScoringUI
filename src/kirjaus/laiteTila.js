// Compak-radan laitteen tilasiirtymät palvelimen vastauksista: avaus, radan otto, tallennus ja korvaus. Puhtaita
// funktioita, joita käyttävät sekä laite (KirjausApp.jsx, setTila) että kisasimulaattori (simulaatio/), joten simulaattori
// ajaa samaa tilalogiikkaa kuin oikea laite. Ei React- eikä selainriippuvuuksia.
import { kuittaa, lahettamattomat, palautaPalvelimelta, sovellaPoistetut, yhdistaPalvelimelta } from './kortit.js';
import { erotus, yhdistaIndeksit } from './poistetut.js';
import { jasennaOhjelma, laskeVuorot, linjanJono, linjanTilanne } from './linja.js';
import { linjaTekstina, otaLinja, otaTaydennykset } from './haltija.js';
import { paperiVastauksesta } from './paperi.js';

// Laitteelle tallennettu tila; vanhan version lisätyt (pelkät numerot) menevät jonon loppuun.
export function alkutila(tallessa) {
  const t = {
    kortit: {}, historia: [], lisatyt: [], ohitetut: [], tauot: [], tauotPois: [], keskeyttaneet: [], ohjelma: null, avaus: null,
    haltija: null, siirtoAvain: null, korvattu: null, luovutettu: false, lahetettyLinja: null, tarkistaLinja: false,
    sovelletutTaydennykset: {}, taydennysIlmoitus: 0, paperilla: '', paperiPaikallinen: false, paperiValmiit: [], paperiPalattu: null,
    poistetut: [], palautetut: [],
    ...tallessa
  };
  return { ...t, lisatyt: t.lisatyt.map((l) => (typeof l === 'number' ? { nro: l } : l)) };
}

// Korvattujen laitteiden merkinnät tilan kortteihin (haltija.js otaTaydennykset); täytetyt kortit näkyvät ilmoituksena.
export function taydennettyna(t, taydennykset, kohteita) {
  if (!taydennykset) return t;
  const tulos = otaTaydennykset(t.kortit, taydennykset, t.sovelletutTaydennykset || {}, kohteita || 25);
  return {
    ...t,
    kortit: tulos.kortit,
    sovelletutTaydennykset: tulos.sovelletut,
    taydennysIlmoitus: (t.taydennysIlmoitus || 0) + tulos.taytetyt
  };
}

// Korvatun laitteen näkymän tiedot: kuka rataa nyt kirjaa, montako korttia välitettiin täydennyksiksi ja montako
// kirjattiin lokiin ristiriitoina.
export const korvausTieto = (haltija, kirjattu, taydennetty) => ({
  nimi: haltija?.nimi || '', otettu: haltija?.otettu || '', vapaa: Boolean(haltija?.vapaa), kirjattu: kirjattu || 0, taydennetty: taydennetty || 0
});

// Avauksen paperitulokset { nro: tulos } → numerot, jotka linja ohittaa.
export const paperiValmiitAvauksesta = (tulokset) => Object.keys(tulokset || {}).map(Number).filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b);

// Avauksen vastaus (toiminto=avaa) tilaan. Tällä laitteella oli rata, mutta se on nyt toisella (vaihdettu PIN-koodilla) tai
// luovutettu: korvattu. Lähettämättömät kortit lähtevät vielä kerran, jolloin palvelin välittää ne haltijalle ja kirjaa
// poikkeavat lokiin. Siksi korvatun laitteen lähettämättömiä kortteja ei yhdistetä taulukon kortteihin: uuden laitteen
// uudempi versio korvaisi ne, ja merkinnät katoaisivat ilman lokiriviä (esim. sovellus käynnistetään uudelleen akun
// latauksen jälkeen, jolloin avaus tulee ennen lähetystä; kisasimulaattori, simulaatio/).
export function avausTilaan(t, data) {
  const korvattu = Boolean(t.haltija) && !data.haltija?.oma && !data.haltija?.tamaLaite;
  const odottavat = lahettamattomat(t.kortit).length > 0;
  // Kaikilta poistetut kiekot (POISTETUT_KIEKOT): aloitetuilla korteilla nollaksi, linja ohittaa ne. Palautettujen
  // kiekkojen vanhat nollat saavat taulukon merkin (kilpailutoimisto palautti ne lokista).
  const poistetut = Array.isArray(data.poistetut) ? data.poistetut : [];
  const yhdistetyt = korvattu && odottavat ? t.kortit : yhdistaPalvelimelta(t.kortit, data.kortit, { kaikki: true });
  const palautetut = yhdistaIndeksit(erotus(t.poistetut || [], poistetut), t.palautetut || []);
  return {
    ...taydennettyna(
      {
        ...t,
        avaus: data,
        poistetut,
        palautetut: [],
        kortit: sovellaPoistetut(palautaPalvelimelta(yhdistetyt, data.kortit, palautetut), poistetut),
        // Taulukon paperitila, paitsi kun tämän laitteen oma siirto paperille odottaa yhteyttä.
        ...(t.paperiPaikallinen ? {} : { paperilla: data.paperilla || '' }),
        // null = tuloksia ei luettu (ei paperia tai luku epäonnistui): aiemmat jäävät.
        ...(data.paperiTulokset ? { paperiValmiit: paperiValmiitAvauksesta(data.paperiTulokset) } : {})
      },
      data.haltija?.oma ? data.taydennykset : null,
      data.kohteita
    ),
    ...(korvattu && !odottavat ? { haltija: null, korvattu: korvausTieto(data.haltija, 0) } : {})
  };
}

// Onnistunut radan otto (toiminto=ota) tilaan. siirtoAvain: otto siirtolinkin avaimella, pin: otto PIN-koodilla.
// Taulukon linja käyttöön, paitsi siirrossa (siirtolinkin linja on tuoreempi: vanha laite oli ilman verkkoa)
// ja kun tällä laitteella on lähettämättömiä linjan muutoksia (esim. sama laite ottaa radan takaisin).
export function ottoTilaan(t, data, { siirtoAvain, pin }) {
  const omaMuutos = t.lahetettyLinja !== null && t.lahetettyLinja !== undefined && linjaTekstina(t) !== t.lahetettyLinja;
  const otetaan = !siirtoAvain && data.linja && !omaMuutos;
  const linjalla = otetaan ? otaLinja(t, data.linja) : t;
  return {
    ...linjalla,
    haltija: data.haltija,
    siirtoAvain: null,
    korvattu: null,
    luovutettu: false,
    // PIN-vaihdossa vanhan laitteen viimeiset merkinnät voivat puuttua: kirjaaja tarkistaa linjan.
    tarkistaLinja: Boolean(pin),
    lahetettyLinja: otetaan ? linjaTekstina(linjalla) : t.lahetettyLinja,
    avaus: t.avaus ? { ...t.avaus, haltija: data.tila } : t.avaus
  };
}

// Tallennus torjuttiin, koska rata on toisella laitteella (409 korvattu).
export const korvattuTilaan = (t, data) => ({
  ...t,
  haltija: null,
  korvattu: korvausTieto(data.haltija, data.kirjattu, data.taydennetty),
  avaus: t.avaus ? { ...t.avaus, haltija: data.haltija || t.avaus.haltija } : t.avaus
});

// Onnistuneen tallennuksen vastaus tilaan. lahetetyt: lähetetyt kortit, linja: lähetetty linjan tila tekstinä, jos se
// muuttui; paperiVanhentunut: laite muutti paperitilaa pyynnön aikana.
// Vastauksen poistetut kiekot korvaavat laitteen listan; listalta pois jääneet muistetaan palautettuina, kunnes rata
// avataan uudelleen (palvelin korjaa niiden vanhentuneet nollat).
export function tallennusTilaan(t, { lahetetyt, data, linja = null, paperiVanhentunut = false }) {
  const poistetut = Array.isArray(data.poistetut) ? data.poistetut : null;
  return {
    ...taydennettyna({
      ...t,
      ...(poistetut ? { poistetut, palautetut: yhdistaIndeksit(t.palautetut || [], erotus(t.poistetut || [], poistetut)) } : {}),
      kortit: sovellaPoistetut(kuittaa(t.kortit, lahetetyt, data), poistetut || t.poistetut || [])
    }, data.taydennykset, t.avaus?.kohteita),
    ...(linja !== null ? { lahetettyLinja: linja } : {}),
    // Kilpailutoimisto on voinut siirtää radan paperille (tai takaisin) ScoringLibin valikosta. Ennen laitteen omaa
    // paperimuutosta lähteneen pyynnön vastaus ei kumoa sitä.
    ...paperiVastauksesta(t, data.paperilla, paperiVanhentunut)
  };
}

// Linjan tilanne tilasta, kuten laitteen näkymä sen laskee: { jono, ohjelma, vuorot, ohitettavat, tilanne }.
// Ohjelma: laitteella asetettu, muuten kisan asetuksista (KISANSPEKSIT RATAn_OHJELMA).
export function linjanTilanneTilasta(t) {
  const avaus = t.avaus;
  const jono = linjanJono(avaus?.jono || [], { lisatyt: t.lisatyt, ohitetut: t.ohitetut, tauot: t.tauot, tauotPois: t.tauotPois }, avaus?.nimet);
  const ohjelma = jasennaOhjelma(t.ohjelma) || jasennaOhjelma(avaus?.ohjelma);
  const vuorot = ohjelma ? laskeVuorot(jono, ohjelma) : [];
  // Linjalla ohitetaan keskeyttäneet ja paperikortilla radan päättäneet (tulos jo pääsivulla).
  const ohitettavat = [...t.keskeyttaneet, ...(t.paperiValmiit || [])];
  return { jono, ohjelma, vuorot, ohitettavat, tilanne: linjanTilanne(vuorot, t.kortit, ohitettavat, t.poistetut || []) };
}
