// Ryhmäpuhelin (Sporting / FITASC / ESP, Compak ryhmittäin kierroksina): ryhmän kirjaaja merkitsee ryhmän ampujien kiekot asema kerrallaan omalla
// puhelimellaan, ja jokainen ampuja hyväksyy tuloksensa aina aseman jälkeen (kuten paperikortin allekirjoitus).
// Ryhmäkoodi tulee kilpailutoimiston ryhmäkoodilistasta. Merkinnät tallennetaan heti laitteelle ja lähetetään taulukon
// MOBIILI Layout N -välilehdille taustalla (api/kirjaus.js), samoin kuin Compak-radan laitteessa.
// Ryhmää kirjaa yksi puhelin kerrallaan; toinen puhelin ottaa ryhmän luovutuksen jälkeen tai kilpailutoimiston ryhmän
// PIN-koodilla (esim. akku loppui), jolloin
// edellisen puhelimen lähettämättömät merkinnät täydentävät uuden puhelimen tyhjiä kiekkoja.
// Ryhmä voi jatkaa paperikortilla (☰ › Siirry paperikortteihin tai kilpailutoimiston valikosta): puhelin pysäyttää
// kirjauksen ja näyttää kesken jääneet kortit kopioitaviksi; jatkettaessa kirjaaja valitsee aseman valikosta.
// Compak ryhmittäin (layoutkoodi, layoutNro): puhelin on radan, ei ryhmän. Se kirjaa layoutin ryhmät aikataulun
// järjestyksessä (yksi ryhmä kerrallaan, kuten ryhmäkoodilla yksi layout) ja tarjoaa layoutin jälkeen seuraavaa vapaata
// layoutia (onLayout), joten yhdellä radalla peräkkäin ammuttavat layoutit kirjaa sama puhelin. Haltija, PIN ja paperi
// ovat layoutin (MOBIILI_LAITTEET), keskeyttäneet yhteisiä kisan layouteille tässä puhelimessa.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  aloitusAsema, aloitusLayout, ampujanVali, asemaJarjestys, compakLayout, onCompak, vaiheAmmuttu, vaiheet, vaiheenJarjestys, vaiheKiekolle, asemaKesken, asemaKuitattu, asemanSiirto, kierrata, kuittaaAsema, kohdanOsa, pisteet, pisteKiekolle, seuraavaAsema, korttiAvain, kuittaa, lahettamattomat,
  layoutHyvaksytty, layoutJarjestys, ryhmatKorteista, layoutinTila, napinToimenpide, merkitOf, merkitse, osumat, otaTaydennykset, peru, seuraavaKohta, sovitaPituudet, taytetyt,
  hairio, hairioVali, kuittaaKorjatutKierrokset, laitteenPoistetut, muunLayoutinLahetettavat, muunLayoutinOhitus, muunLayoutinVastaus, muutaTapahtumia,
  paivitaPoistetut, palautaPalvelimelta, palautetutKiekot, sovellaPoistetut, tapahtumatOf, varoitus, yhdistaPalvelimelta
} from './ryhma.js';
import {
  OLETUS_HAIRIORAJA, hairiot, jasennaTapahtumat, kiekonKorostus, kiekonSelite, kiekonTapahtumat, korostusNimi, korostusTyyli, poista, taynna, taynnaViesti, varoitukset
} from './tapahtumat.js';
import { haeTekstit, tayta } from '../i18n.js';
import { lueKoodi as lueKoodinSisalto } from './kortit.js';
import {
  kirjaaMerkinta, laitteenTunnus, lueMerkinnat, lueRata, lueRataTietokannasta, pyydaPysyvaTallennus, siivoaMerkinnat,
  tallennaRata, tallennaRataTietokantaan
} from './varasto.js';
import { laitteenNimi } from './haltija.js';
import { useHereilla } from './useHereilla.js';
import { useAkku } from './useAkku.js';
import { useNapit } from './useNapit.js';
import { pyydaTaustalahetys, useAsennus, useTakaisinVahti } from './sovellus.js';
import Lukitus from './Lukitus.jsx';
import { KohdeMerkki, PinLomake } from './Haltija.jsx';
import { PaperiNakyma } from './Paperi.jsx';
import { paperiVastauksesta, usePaperi } from './paperi.js';
import { PUHE, lataaHuudot, luePuhe, puhu, soita, soitaMerkinta, tallennaPuhe, tuplanKiekko } from './aanet.js';
import { avauksenPohja, nollausVastaus, onUusiNollaus } from './nollaus.js';
import { Asennus, NapitAsetus, SynkMerkki } from './Yhteiset.jsx';
import { TapahtumaNapit, VetoKahva } from './TapahtumaVeto.jsx';
import { useVeto } from './veto.js';
import { lahetysViive } from './lahetys.js';

const SYNKRONOINTI_VALI_MS = 15000;
const TARKISTUS_VALI_MS = 60000;
const NAPAUTUSVALI_MS = 150;
// Vahvistusnappi ei toimi heti avaamisen jälkeen, ettei hyväksyntänapin toistuva napautus osu siihen.
const VAHVISTUSVIIVE_MS = 700;
const KUITTAUS_MS = 6000;
const KELLO_MS = 30000;
// Ryhmät (pääsivun nimet: myöhäiset vapaille paikoille, poistetut saapumatta jääneet) luetaan uudelleen tällä välillä, kun
// sovellus on näkyvissä, ja heti näkyviin tullessa, jos edellisestä luvusta on yli minuutti (kuten KirjausApp.jsx).
const RYHMIEN_PAIVITYS_MS = 2 * 60 * 1000;
const NAKYVIIN_PAIVITYS_MS = 60 * 1000;

const alkutila = (tallessa, keskeyttaneet = null) => ({
  kortit: {}, historia: [], keskeyttaneet: [], avaus: null, haltija: null, korvattu: null, luovutettu: false,
  layout: null, asema: null, valittu: null, aanet: true, sovelletutTaydennykset: {}, taydennysIlmoitus: 0, hylattyIlmoitus: 0,
  paperilla: '', paperiPaikallinen: false, ryhma: null, korttiRyhmat: {},
  ...tallessa,
  ...(keskeyttaneet ? { keskeyttaneet } : {})
});

// Kirjauksen kohde teksteissä: ryhmäkoodilla ryhmä, Compak ryhmittäin -layoutkoodilla layout.
const SANAT = {
  ryhma: { Nom: 'Ryhmä', nom: 'ryhmä', gen: 'ryhmän', part: 'ryhmää', koodi: 'ryhmäkoodi', qr: 'ryhmän QR-koodin' },
  layout: { Nom: 'Layout', nom: 'layout', gen: 'layoutin', part: 'layoutia', koodi: 'layoutkoodi', qr: 'layoutin QR-koodin' }
};

// Layoutin puhelimen keskeyttäneet kisaa kohden (localStorage), jotta ne siirtyvät layoutilta toiselle.
const keskeyttaneetAvain = (sheetId) => `kirjaus-keskeyttaneet:${sheetId}`;
function lueKeskeyttaneet(sheetId) {
  try {
    const arvo = JSON.parse(localStorage.getItem(keskeyttaneetAvain(sheetId)) || 'null');
    return Array.isArray(arvo) ? arvo.filter(Number.isInteger) : null;
  } catch {
    return null;
  }
}
function tallennaKeskeyttaneet(sheetId, nrot) {
  try {
    localStorage.setItem(keskeyttaneetAvain(sheetId), JSON.stringify(nrot));
  } catch {
    // Täysi tai estetty tallennustila: keskeyttäneet pysyvät silti layoutin omassa tilassa.
  }
}

// Compak ryhmittäin: ryhmät, joissa asemalta 5 siirrytään suoraan asemalle 1 (ei sääntökirjan odotusta alle 6 ampujan
// ryhmässä). Ryhmä valitsee tämän itse, joten valinta on puhelimessa kisaa kohden (localStorage) ja pätee sen kaikilla layouteilla.
const suoraanAvain = (sheetId) => `kirjaus-kierto-suoraan:${sheetId}`;
function lueSuoraan(sheetId) {
  try {
    const arvo = JSON.parse(localStorage.getItem(suoraanAvain(sheetId)) || '[]');
    return Array.isArray(arvo) ? arvo.filter(Number.isInteger) : [];
  } catch {
    return [];
  }
}
function tallennaSuoraan(sheetId, ryhmat) {
  try {
    localStorage.setItem(suoraanAvain(sheetId), JSON.stringify(ryhmat));
  } catch {
    // Täysi tai estetty tallennustila: valinta pysyy tämän istunnon ajan.
  }
}

export default function RyhmaNakyma({ koodi, onVaihda, locale = 'fi', layoutNro = null, onLayout }) {
  // Häiriön ja varoituksen tekstit (i18n.js); muu kirjausnäkymä on vielä suomeksi.
  const txt = haeTekstit('kirjausTapahtumat', locale);
  const info = useMemo(() => lueKoodinSisalto(koodi), [koodi]);
  const layoutTila = layoutNro != null;
  // Tallennuksen avain: ryhmät erotetaan radoista r-etuliitteellä, Compak ryhmittäin -layoutit g-etuliitteellä
  // (varasto.js, palvelutyöntekijä).
  const tunnus = layoutTila ? `g${layoutNro}` : `r${info.ryhma}`;
  const kysely = layoutTila ? `&layout=${layoutNro}` : '';
  const sana = layoutTila ? SANAT.layout : SANAT.ryhma;
  const laite = useMemo(() => laitteenTunnus(), []);
  const hereilla = useHereilla();
  const akku = useAkku();
  const asennus = useAsennus();

  const [tila, setTila] = useState(() => alkutila(lueRata(info.sheetId, tunnus), layoutTila ? lueKeskeyttaneet(info.sheetId) : null));
  const [lataus, setLataus] = useState({ tila: 'ladataan', viesti: '', pysyva: false });
  const [synk, setSynk] = useState({ virhe: '', viimeksi: null, katkesi: null });
  const [latausKierros, setLatausKierros] = useState(0);
  const [kopioLuettu, setKopioLuettu] = useState(false);
  const [tallennus, setTallennus] = useState({ ok: true, pysyva: false });
  const [valikko, setValikko] = useState(false);
  // Layoutin puhelin: paluu koodin omalle layoutille, jos valittua layoutia ei enää ole (avauksen 409).
  const paluuRef = useRef(null);
  paluuRef.current = layoutTila && Number.isInteger(info.sarake) && layoutNro !== info.sarake && onLayout
    ? () => onLayout(info.sarake) : null;
  const [suoraan, setSuoraan] = useState(() => (layoutTila ? lueSuoraan(info.sheetId) : []));
  const [lukittu, setLukittu] = useState(false);
  const [korjaustila, setKorjaustila] = useState(false);
  // Tuomarin merkintä (varoitus) kiekkoon: { nro, i } tai null; korjaustilassa tuomaritila valitsee kiekon napautuksella.
  const [tuomio, setTuomio] = useState(null);
  // Häiriö- ja varoitusnapit näkyvissä (tilarivi pyyhkäisty ylös, TapahtumaVeto.jsx).
  const [tapahtumaNapit, setTapahtumaNapit] = useState(false);
  const veto = useVeto(() => setTapahtumaNapit(true), () => setTapahtumaNapit(false));
  const [tuomaritila, setTuomaritila] = useState(false);
  // Aseman hyväksyntä vaatii vahvistuksen, ettei vahinkopainallus hyväksy: { avain, avattu }. Avain sisältää aseman
  // merkit ja keskeyttäneet, joten vahvistus raukeaa, jos tulokset muuttuvat sen ollessa auki.
  const [vahvistus, setVahvistus] = useState(null);
  const [kuittaus, setKuittaus] = useState(null);
  const [toinenLaite, setToinenLaite] = useState(null);

  const tilaRef = useRef(tila);
  // Puhelimen omien paperimuutosten laskuri (paperi.js): vanhentunut tallennusvastaus ei kumoa niitä.
  const paperiVersioRef = useRef(0);
  const lahettaaRef = useRef(false);
  // Ensimmäisen lähettämättömän merkinnän aika (src/kirjaus/lahetys.js); nollataan jokaisen lähetyksen jälkeen,
  // ettei kesken lähetyksen tai epäonnistuneen lähetyksen aikana tullut napautus lähetä 1,5 s välein.
  const odottaaAlkaenRef = useRef(null);
  // Viimeisin poistolistan lyhenemä, jonka takia ryhmä avattiin uudelleen (sama muutos vain kerran).
  const poistoLatausRef = useRef('');
  const otetaanRef = useRef(false);
  const taustaRef = useRef(false);
  const tarkistettuRef = useRef(Date.now());
  // Viimeksi tallennuksen torjunut nollaus (nollaus.js nollausVastaus).
  const nollausRef = useRef(null);
  const viimeNapautusRef = useRef(0);
  const vihjeRef = useRef('');
  const jarjestysRef = useRef(tila.jarjestys || 0);
  const alkuJarjestys = useRef(tila.jarjestys || 0);

  // IndexedDB-kopio voittaa, jos se on uudempi kuin localStorage (sama kuin radan laitteessa).
  useEffect(() => {
    let peruttu = false;
    lueRataTietokannasta(info.sheetId, tunnus).then((kopio) => {
      if (peruttu) return;
      if (kopio && (kopio.jarjestys || 0) > alkuJarjestys.current) {
        jarjestysRef.current = Math.max(jarjestysRef.current, kopio.jarjestys);
        setTila(alkutila(kopio, layoutTila ? lueKeskeyttaneet(info.sheetId) : null));
      }
      setKopioLuettu(true);
    });
    siivoaMerkinnat();
    pyydaPysyvaTallennus().then((pysyva) => {
      if (!peruttu) setTallennus((t) => ({ ...t, pysyva }));
    });
    return () => { peruttu = true; };
  }, [info, tunnus, layoutTila]);

  // Layoutin puhelin: keskeyttäneet yhteisiä puhelimen kaikille layouteille (seuraavalla layoutilla keskeyttänyt jää pois).
  const keskeyttaneetTalteen = tila.keskeyttaneet.join(',');
  useEffect(() => {
    if (layoutTila && kopioLuettu) tallennaKeskeyttaneet(info.sheetId, keskeyttaneetTalteen ? keskeyttaneetTalteen.split(',').map(Number) : []);
  }, [layoutTila, kopioLuettu, info, keskeyttaneetTalteen]);

  useEffect(() => {
    tilaRef.current = tila;
    jarjestysRef.current += 1;
    const tallennettava = { ...tila, jarjestys: jarjestysRef.current };
    const paikallinen = tallennaRata(info.sheetId, tunnus, tallennettava);
    if (!kopioLuettu) {
      if (!paikallinen) setTallennus((t) => (t.ok ? { ...t, ok: false } : t));
      return;
    }
    tallennaRataTietokantaan(info.sheetId, tunnus, { tila: tallennettava, koodi, laite, nimet: {}, ...(layoutTila ? { layout: layoutNro } : {}) }).then((kopio) => {
      const ok = paikallinen || kopio;
      setTallennus((t) => (t.ok === ok ? t : { ...t, ok }));
    });
  }, [tila, info, tunnus, koodi, laite, kopioLuettu, layoutTila, layoutNro]);

  // Korvattujen puhelinten merkinnät omiin tyhjiin kiekkoihin.
  const taydennettyna = (t, taydennykset, layoutit) => {
    if (!taydennykset || !layoutit) return t;
    const tulos = otaTaydennykset(t.kortit, taydennykset, layoutit, t.sovelletutTaydennykset || {});
    return { ...t, kortit: tulos.kortit, sovelletutTaydennykset: tulos.sovelletut, taydennysIlmoitus: (t.taydennysIlmoitus || 0) + tulos.taytetyt };
  };

  // Ryhmän tiedot ja taulukon kortit; ilman yhteyttä jatketaan laitteelle tallennetuilla.
  useEffect(() => {
    if (!kopioLuettu) return undefined;
    let peruttu = false;
    const headers = { Authorization: `Bearer ${koodi}`, 'X-Kirjaus-Laite': laite };
    if (tilaRef.current.haltija) headers['X-Kirjaus-Haltija'] = tilaRef.current.haltija;
    fetch(`/api/kirjaus?toiminto=avaa${kysely}`, { headers, cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (peruttu) return;
        if (!res.ok) {
          // Puhelimen valitsemaa layoutia ei enää ole (layouteja vähennetty): takaisin koodin omalle layoutille.
          if (res.status === 409 && paluuRef.current) {
            paluuRef.current();
            return;
          }
          setLataus({ tila: 'virhe', viesti: data.error || `Virhe ${res.status}`, pysyva: res.status === 401 });
          return;
        }
        // Kilpailutoimisto nollasi kirjauksen: puhelimen vanhat tiedot pois ennen yhdistämistä (nollaus.js).
        const nollattu = onUusiNollaus(data.nollattu, tilaRef.current.nollaus);
        const korvattu = !nollattu && Boolean(tilaRef.current.haltija) && !data.haltija?.oma && !data.haltija?.tamaLaite;
        // Layoutin puhelimen ryhmien aseman 5 valinnat (kisakohtaiset, localStorage) ovat testiajon: pois myös ne.
        if (nollattu && layoutTila) {
          tallennaSuoraan(info.sheetId, []);
          setSuoraan([]);
        }
        setTila((vanha) => {
          const t = avauksenPohja(vanha, data.nollattu, () => alkutila({ aanet: vanha.aanet }));
          // Korvatun puhelimen lähettämättömät kortit lähtevät sellaisinaan (palvelin välittää ja kirjaa poikkeavat), joten
          // taulukon uudempi kortti ei saa korvata niitä (laiteTila.js avausTilaan).
          const odottavat = korvattu && lahettamattomat(t.kortit).length > 0;
          const yhdistetyt = sovitaPituudet(odottavat ? t.kortit : yhdistaPalvelimelta(t.kortit, data.kortit, { kaikki: true }), data.layoutit || [], t.avaus?.layoutit || []);
          // Kaikilta poistetut kiekot (layoutit[].poistetut, POISTETUT_KIEKOT) aloitetuilla korteilla nollaksi; palautettujen
          // kiekkojen vanhat nollat saavat taulukon merkin (kilpailutoimisto palautti ne lokista).
          const palautetut = palautetutKiekot(t.avaus?.layoutit, data.layoutit, t.palautetut || {});
          const kortit = sovellaPoistetut(palautaPalvelimelta(yhdistetyt, data.kortit, palautetut), data.layoutit || []);
          // Layoutin puhelin: taulukon kortin ryhmä, jos tällä puhelimella ei ole omaa (puhelin vaihtui kesken layoutin).
          let korttiRyhmat = t.korttiRyhmat || {};
          if (layoutTila) {
            for (const k of data.kortit || []) {
              const avain = korttiAvain(k.layout, k.nro);
              if (Number.isInteger(k.ryhma) && /[XO]/.test(k.merkit || '') && korttiRyhmat[avain] == null) korttiRyhmat = { ...korttiRyhmat, [avain]: k.ryhma };
            }
          }
          // Taulukon paperitila, paitsi kun tämän puhelimen oma siirto paperille odottaa yhteyttä.
          const paperi = t.paperiPaikallinen ? {} : { paperilla: data.paperilla || '' };
          return {
            ...taydennettyna({ ...t, avaus: data, kortit, korttiRyhmat, palautetut: {}, ...paperi }, data.haltija?.oma ? data.taydennykset : null, data.layoutit),
            ...(korvattu && lahettamattomat(t.kortit).length === 0 ? { haltija: null, korvattu: korvausTieto(data.haltija, 0) } : {})
          };
        });
        setLataus({ tila: 'ok', viesti: '', pysyva: false });
      })
      .catch(() => {
        if (!peruttu) setLataus({ tila: 'virhe', viesti: 'Ei yhteyttä', pysyva: false });
      });
    return () => { peruttu = true; };
  }, [koodi, kysely, laite, latausKierros, kopioLuettu, layoutTila, info.sheetId]);

  // Ottaa ryhmän tälle puhelimelle: vapaa suoraan, varattu kilpailutoimiston ryhmän PIN-koodilla.
  const otaRyhma = useCallback(async ({ pin = '' } = {}) => {
    if (otetaanRef.current) return { virhe: 'Odota hetki' };
    otetaanRef.current = true;
    try {
      const res = await fetch(`/api/kirjaus?toiminto=ota${kysely}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${koodi}` },
        body: JSON.stringify({ laite, nimi: laitteenNimi(laite), ...(pin ? { pin } : {}) })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.haltija) setTila((t) => ({ ...t, avaus: t.avaus ? { ...t.avaus, haltija: data.haltija } : t.avaus }));
        return { virhe: data.error || `Virhe ${res.status}`, yrityksia: data.yrityksia };
      }
      setTila((t) => ({ ...t, haltija: data.haltija, korvattu: null, luovutettu: false, avaus: t.avaus ? { ...t.avaus, haltija: data.tila } : t.avaus }));
      setLatausKierros((n) => n + 1);
      return { ok: true };
    } catch {
      return { virhe: 'Ei yhteyttä' };
    } finally {
      otetaanRef.current = false;
    }
  }, [koodi, kysely, laite]);

  // Layoutin puhelin: aiempien layoutien lähettämättömät kortit. Puhelin voi siirtyä seuraavalle layoutille ilman
  // yhteyttä (vaihdaLayout kysyy, mutta kirjaaja jatkaa), eikä valmista layoutia yleensä avata uudelleen, joten sen viimeiset
  // kortit lähtevät tästä. Kunkin layoutin tila luetaan ja kirjoitetaan varastoon (varasto.js, uudempi kopio voittaa).
  // Vastaus sovelletaan pyynnön jälkeen uudelleen luettuun tilaan (kuittaa merkitsee vain lähetetyn version lähetetyksi),
  // jottei toisessa ikkunassa tai juuri avatussa layoutissa tehty muutos jää vanhan kopion alle. Pysyvästi epäonnistuva
  // layout ohitetaan tämän avauksen ajan (muunLayoutinOhitus).
  const muutOhitetaanRef = useRef(new Set());
  const kiinniRef = useRef(true);
  useEffect(() => () => { kiinniRef.current = false; }, []);
  const lahetaMuutLayoutit = useCallback(async () => {
    const tallessa = async (avain) => {
      const paikallinen = lueRata(info.sheetId, avain);
      const kopio = await lueRataTietokannasta(info.sheetId, avain);
      return kopio && (kopio.jarjestys || 0) > (paikallinen.jarjestys || 0) ? kopio : paikallinen;
    };
    for (const m of tilaRef.current.avaus?.muut || []) {
      if (m.nro === layoutNro || muutOhitetaanRef.current.has(m.nro) || !kiinniRef.current) continue;
      const avain = `g${m.nro}`;
      const t = await tallessa(avain);
      const lahetetyt = muunLayoutinLahetettavat(t);
      if (lahetetyt.length === 0) continue;
      const res = await fetch(`/api/kirjaus?toiminto=tallenna&layout=${m.nro}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${koodi}` },
        body: JSON.stringify({ laite, haltija: t.haltija, nollaus: t.nollaus || '', kortit: lahetetyt })
      });
      const data = await res.json().catch(() => ({}));
      if (muunLayoutinOhitus(res.status, data)) muutOhitetaanRef.current.add(m.nro);
      if (!kiinniRef.current) return;
      const tuore = await tallessa(avain);
      // Toinen puhelin tai ikkuna on ottanut layoutin tällä välin: vastaus ei koske sitä.
      if (tuore.haltija !== t.haltija) continue;
      const uusi = muunLayoutinVastaus(tuore, lahetetyt, res.status, data);
      if (uusi === tuore) continue;
      tallennaRata(info.sheetId, avain, uusi);
      await tallennaRataTietokantaan(info.sheetId, avain, { tila: uusi, koodi, laite, nimet: {}, layout: m.nro });
    }
  }, [info, koodi, laite, layoutNro]);

  const laheta = useCallback(async () => {
    if (lahettaaRef.current) return;
    if (document.visibilityState === 'hidden' && taustaRef.current) return;
    const { avaus: avattu, haltija, korvattu, luovutettu } = tilaRef.current;
    if (korvattu || luovutettu || !avattu) return;
    const lahetetyt = lahettamattomat(tilaRef.current.kortit, 60, avattu.layoutit);
    // Oman layoutin kortit ensin; kun niitä ei ole, aiempien layoutien jääneet (verkkovirhe näkyy seuraavassa lähetyksessä).
    if (lahetetyt.length === 0 && layoutTila && haltija) {
      lahettaaRef.current = true;
      try {
        await lahetaMuutLayoutit();
      } catch {
        // Ei yhteyttä: yritetään seuraavalla kierroksella.
      } finally {
        lahettaaRef.current = false;
      }
    }
    if (lahetetyt.length === 0 && (!haltija || Date.now() - tarkistettuRef.current < TARKISTUS_VALI_MS)) return;
    if (!haltija) {
      if (avattu.haltija?.vapaa) await otaRyhma();
      return;
    }
    lahettaaRef.current = true;
    const paperiVersio = paperiVersioRef.current;
    try {
      const res = await fetch(`/api/kirjaus?toiminto=tallenna${kysely}`, {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${koodi}` },
        // Puhelimen soveltamat poistot (myös palautetut, kunnes avataan uudelleen): palvelin korjaa vanhentuneet nollat.
        body: JSON.stringify({
          laite, haltija, nollaus: tilaRef.current.nollaus || '', kortit: lahetetyt,
          poistetut: laitteenPoistetut(avattu.layoutit, tilaRef.current.palautetut)
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data.korvattu) {
        setTila((t) => ({
          ...t, haltija: null, korvattu: korvausTieto(data.haltija, data.kirjattu, data.taydennetty),
          avaus: t.avaus ? { ...t.avaus, haltija: data.haltija || t.avaus.haltija } : t.avaus
        }));
        setSynk({ virhe: '', viimeksi: null, katkesi: null });
        return;
      }
      // Kilpailutoimisto nollasi kirjauksen: avaus poistaa vanhat tiedot (nollaus.js), mitään ei lähetetä.
      if (res.status === 409 && data.nollattu) {
        const virhe = nollausVastaus(data.nollattu, nollausRef);
        if (!virhe) setLatausKierros((n) => n + 1);
        setSynk({ virhe, viimeksi: null, katkesi: null });
        return;
      }
      if (!res.ok) throw new Error(data.error || `Virhe ${res.status}`);
      tarkistettuRef.current = Date.now();
      const hylatyt = (data.hylatyt || []).filter((h) => h.syy === 'ryhma' || h.syy === 'layout').length;
      // Kilpailutoimisto poisti kiekon kaikilta tai palautti sen kesken kisan: layoutit päivittyvät, ja palautuksen jälkeen
      // kortit haetaan uudelleen (toimisto palautti niiden merkinnät).
      // Sama muutos haetaan vain kerran, vaikka avaus ja tallennus lukisivat asetuksen eri tavoin.
      const poistot = paivitaPoistetut(tilaRef.current.avaus?.layoutit, data.poistetut);
      const poistoMuutos = poistot?.peruttu ? JSON.stringify(data.poistetut) : '';
      if (poistot?.peruttu && poistoLatausRef.current !== poistoMuutos) {
        poistoLatausRef.current = poistoMuutos;
        setLatausKierros((n) => n + 1);
      }
      setTila((t) => {
        const muutos = paivitaPoistetut(t.avaus?.layoutit, data.poistetut);
        const avaus = muutos && t.avaus ? { ...t.avaus, layoutit: muutos.layoutit } : t.avaus;
        const palautetut = muutos ? palautetutKiekot(t.avaus?.layoutit, muutos.layoutit, t.palautetut || {}) : t.palautetut;
        const kortit = sovellaPoistetut(kuittaa(t.kortit, lahetetyt, data), avaus?.layoutit || []);
        return {
          ...taydennettyna({ ...t, avaus, kortit, palautetut }, data.taydennykset, avaus?.layoutit),
          hylattyIlmoitus: (t.hylattyIlmoitus || 0) + hylatyt,
          // Kilpailutoimisto on voinut siirtää ryhmän paperille (tai takaisin) ScoringLibin valikosta. Ennen puhelimen omaa
          // paperimuutosta lähteneen pyynnön vastaus ei kumoa sitä.
          ...paperiVastauksesta(t, data.paperilla, paperiVersioRef.current !== paperiVersio)
        };
      });
      // Layoutin asemajako muuttui taulukossa: ryhmän tiedot haetaan uudelleen ja kortit sovitetaan.
      if ((data.hylatyt || []).some((h) => h.syy === 'kohteet')) setLatausKierros((n) => n + 1);
      setSynk({ virhe: '', viimeksi: Date.now(), katkesi: null });
      taustaRef.current = false;
      const muu = (data.uudemmat || []).find((k) => k.muuLaite);
      if (muu) setToinenLaite({ aika: muu.aika, nro: muu.nro });
    } catch (error) {
      const verkko = error instanceof TypeError;
      setSynk((s) => ({ ...s, virhe: verkko ? 'Ei yhteyttä' : error.message, katkesi: s.katkesi || Date.now() }));
      if (verkko) pyydaTaustalahetys().then((pyydetty) => { if (pyydetty) taustaRef.current = true; });
    } finally {
      lahettaaRef.current = false;
      odottaaAlkaenRef.current = null;
    }
  }, [koodi, kysely, laite, otaRyhma, layoutTila, lahetaMuutLayoutit]);

  // Layoutin puhelimessa näkymä on valitun ryhmän: avaus ryhmän ampujilla ja layoutilla, jonka kierros on ryhmän oma
  // (aloitusjärjestys). Valitsematta ensimmäinen ryhmä, jonka layout ei ole hyväksytty.
  const avausData = tila.avaus;
  // Kortin ryhmä on se, jossa kortti sai ensimmäisen merkintänsä (ryhma.js ryhmatKorteista); avaimena merkityt kortit.
  const merkitytKaikki = Object.entries(tila.kortit).filter(([, k]) => /[XO]/.test(k.merkit || '')).map(([a]) => a).sort().join(',');
  const korttiRyhmatAvain = JSON.stringify(tila.korttiRyhmat || {});
  const ryhmat = useMemo(() => (layoutTila ? ryhmatKorteista(avausData?.ryhmat || [], tila.kortit, tila.korttiRyhmat, layoutNro) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [layoutTila, avausData, layoutNro, merkitytKaikki, korttiRyhmatAvain]);
  // Ryhmä ilman (keskeyttämättömiä) ampujia on valmis, jottei se pysäytä siirtymistä seuraavalle layoutille.
  const ryhmaValmis = useCallback((r) => {
    const l = avausData?.layoutit?.[0];
    if (!r.ampujat.some((a) => !tila.keskeyttaneet.includes(a.nro))) return true;
    return Boolean(l) && layoutHyvaksytty(l, r.ampujat, tila.kortit, tila.keskeyttaneet);
  }, [avausData, tila.kortit, tila.keskeyttaneet]);
  const valittuRyhma = layoutTila
    ? ryhmat.find((r) => r.ryhma === tila.ryhma) || ryhmat.find((r) => !ryhmaValmis(r)) || ryhmat[ryhmat.length - 1] || null
    : null;
  const avaus = useMemo(() => {
    if (!layoutTila || !avausData) return avausData;
    const l = avausData.layoutit?.[0];
    const r = valittuRyhma;
    // Ryhmän oma kierto: sääntökirjan odotus (oletus) tai suoraan asemalta 5 asemalle 1 (ryhma.js compakPaikkoja).
    const compak = l?.compak ? { ...l.compak, odotus: !(r && suoraan.includes(r.ryhma)) } : l?.compak;
    return {
      ...avausData, ryhma: r?.ryhma ?? null, ampujat: r?.ampujat || [],
      layoutit: l ? [{ ...l, compak, kierros: r?.kierros || 0, aika: r?.aika, paiva: r?.paiva }] : []
    };
  }, [layoutTila, avausData, valittuRyhma, suoraan]);
  const ampujat = useMemo(() => avaus?.ampujat || [], [avaus]);
  const kohdeNimi = layoutTila ? avausData?.layoutit?.[0]?.nimi || `Layout ${layoutNro}` : '';
  // Kortti, joka saa ensimmäisen merkintänsä, jää valitun ryhmän kiertoon tällä layoutilla (myös jos ampuja siirretään).
  useEffect(() => {
    if (!layoutTila || !valittuRyhma) return;
    const uudet = {};
    for (const a of valittuRyhma.ampujat) {
      const avain = korttiAvain(layoutNro, a.nro);
      if (/[XO]/.test(tila.kortit[avain]?.merkit || '') && tila.korttiRyhmat?.[avain] == null) uudet[avain] = valittuRyhma.ryhma;
    }
    if (Object.keys(uudet).length) setTila((t) => ({ ...t, korttiRyhmat: { ...t.korttiRyhmat, ...uudet } }));
  }, [layoutTila, layoutNro, valittuRyhma, tila.kortit, tila.korttiRyhmat]);
  // Valittu ryhmä pysyy, kunnes kirjaaja siirtyy seuraavaan (ei vaihdu itsestään, kun ryhmän layout hyväksytään).
  useEffect(() => {
    if (layoutTila && valittuRyhma && tila.ryhma !== valittuRyhma.ryhma) {
      setTila((t) => ({ ...t, ryhma: valittuRyhma.ryhma, ...(t.ryhma != null ? { asema: null, valittu: null } : {}) }));
    }
  }, [layoutTila, valittuRyhma, tila.ryhma]);
  // Compak ryhmittäin: layoutiin ryhmän järjestys, josta kierrosten asemat lasketaan (ryhma.js compakLayout).
  // Merkityt kortit pitävät ampujan järjestyksessä, vaikka hänet siirrettäisiin ryhmästä kesken layoutin; avain muuttuu
  // vain, kun uusi kortti saa ensimmäisen merkintänsä.
  // Layoutin puhelimessa vain valitun ryhmän ampujat (muiden ryhmien kortit ovat samalla layoutilla).
  const ryhmanNrot = layoutTila ? new Set(ampujat.map((a) => a.nro)) : null;
  const merkityt = Object.values(tila.kortit).filter((k) => /[XO]/.test(k.merkit || '') && (!ryhmanNrot || ryhmanNrot.has(k.nro)))
    .map((k) => `${k.layout}:${k.nro}`).sort().join(',');
  const keskeyttaneetAvain = tila.keskeyttaneet.join(',');
  const jarjestys = useMemo(() => {
    const nrot = layoutTila ? new Set((avaus?.ampujat || []).map((a) => a.nro)) : null;
    const kortit = nrot ? Object.fromEntries(Object.entries(tila.kortit).filter(([, k]) => nrot.has(k.nro))) : tila.kortit;
    return layoutJarjestys(avaus?.layoutit).map((l) => compakLayout(l, avaus?.ampujat || [], kortit, tila.keskeyttaneet));
    // Kortit ja keskeyttäneet avaimina (merkityt, keskeyttaneetAvain), ettei järjestys laskeudu jokaisella merkinnällä.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avaus, layoutTila, merkityt, keskeyttaneetAvain]);
  const layout = jarjestys.find((l) => l.nro === tila.layout) || aloitusLayout(jarjestys, ampujat, tila.kortit, tila.keskeyttaneet);
  // Puhelimen asemat: taulukon asemat, FITASCissa ohjelman pisteet (ryhma.js pisteet).
  // Compakissa vaiheet ovat kierroksia, joilla kukin ampuja on omalla asemallaan (ryhma.js vaiheet, ampujanVali).
  const asemat = useMemo(() => (layout ? vaiheet(layout) : []), [layout]);
  const compak = onCompak(layout);
  const vaiheNimi = compak ? 'Kierros' : 'Asema';
  const asema = layout ? Math.min(tila.asema ?? aloitusAsema(layout, ampujat, tila.kortit, tila.keskeyttaneet), asemat.length - 1) : 0;
  // Aseman ampumajärjestys: aloittaja siirtyy yhdellä per layoutin kierros (kuten paperikortissa) ja per asema
  // lähtöasemalta lukien. FITASCin tuplissa järjestys siirtyy vielä yhdellä (seuraavaKohta).
  const siirto = layout ? asemanSiirto(layout, asema) : 0;
  const vuoro = useMemo(() => (compak ? vaiheenJarjestys(layout, asema, ampujat) : kierrata(ampujat, siirto)), [compak, layout, asema, ampujat, siirto]);
  const kohta = layout ? seuraavaKohta(layout, asema, vuoro, tila.kortit, tila.valittu, tila.keskeyttaneet) : null;
  const hairioAsemittain = avaus?.hairioYksikko === 'ASEMA';
  const hairioValiKohdalle = (k) => hairioVali(layout, k.i, hairioAsemittain);
  const vuorossaHairiot = layout && kohta
    ? hairiot(tapahtumatOf(tila.kortit, layout, kohta.nro), hairioValiKohdalle(kohta).alku, hairioValiKohdalle(kohta).loppu) : 0;
  const nimi = useCallback((nro) => ampujat.find((a) => a.nro === nro)?.nimi || '', [ampujat]);

  const odottavat = useMemo(() => lahettamattomat(tila.kortit, Infinity), [tila.kortit]);
  const lahettamatta = odottavat.length;
  const asemaValmis = layout ? !kohta : false;

  useEffect(() => {
    if (lahettamatta === 0) {
      odottaaAlkaenRef.current = null;
      return undefined;
    }
    if (odottaaAlkaenRef.current == null) odottaaAlkaenRef.current = Date.now();
    const ajastin = setTimeout(laheta, lahetysViive({ heti: asemaValmis, odottaaAlkaen: odottaaAlkaenRef.current }));
    return () => clearTimeout(ajastin);
  }, [tila.kortit, lahettamatta, asemaValmis, laheta]);

  const avattuHaltija = avaus?.haltija;
  const otaHeti = Boolean(avattuHaltija && !tila.korvattu && !tila.luovutettu
    && ((!tila.haltija && avattuHaltija.vapaa) || (avattuHaltija.tamaLaite && !avattuHaltija.oma)));
  useEffect(() => {
    if (otaHeti) otaRyhma();
  }, [otaHeti, latausKierros, otaRyhma]);

  // Ryhmä ei ole tällä puhelimella: korvattu, luovutettu tai toisen puhelimen käytössä.
  const varattu = !tila.haltija && avattuHaltija && !avattuHaltija.oma && !avattuHaltija.vapaa && !avattuHaltija.tamaLaite;

  // Ulkoiset napit (tuomarin käsiohjain), jotta märällä säällä ei tarvita kosketusnäyttöä (napinToiminto):
  // OSUMA ja NOLLA merkitsevät vuorossa olevan kiekon, PERU peruu viimeisimmän. OSUMAn pitäminen pohjassa 1 s
  // hyväksyy ammutun aseman (kaikki ampujat) tai siirtyy valmiilta asemalta seuraavalle asemalle tai layoutille.
  // Lyhyt painallus ei koskaan hyväksy, joten ylimääräinen osumapainallus ei hyväksy asemaa vahingossa.
  // Vain kirjausnäkymässä (ryhmä tällä puhelimella). Painallus, jota ei tehty (valikko auki, korjaustila, ryhmä
  // muualla tai paperilla), hylätään äänellä (useNapit). Lukitus ei estä merkintöjä, mutta estää hyväksynnän.
  const kirjausNakyvissa = Boolean(layout) && !tila.korvattu && !tila.luovutettu && !varattu && !tila.paperilla;
  const [napit, setNapit] = useNapit(Boolean(avaus), (toiminto) => napinToiminto(toiminto), tila.aanet !== false);
  const [puhe, setPuhe] = useState(luePuhe);
  const puheKaytossa = tila.aanet !== false && puhe;
  useEffect(() => {
    if (puheKaytossa) lataaHuudot();
  }, [puheKaytossa]);

  const korvattuAvauksessa = Boolean(tila.haltija && avattuHaltija && !avattuHaltija.oma && !avattuHaltija.tamaLaite);
  useEffect(() => {
    if (korvattuAvauksessa) laheta();
  }, [korvattuAvauksessa, laheta]);

  useEffect(() => {
    const vali = setInterval(laheta, SYNKRONOINTI_VALI_MS);
    window.addEventListener('online', laheta);
    document.addEventListener('visibilitychange', laheta);
    return () => {
      clearInterval(vali);
      window.removeEventListener('online', laheta);
      document.removeEventListener('visibilitychange', laheta);
    };
  }, [laheta]);

  const latausVirhe = lataus.tila === 'virhe' && !lataus.pysyva;
  useEffect(() => {
    if (!latausVirhe) return undefined;
    const uudelleen = () => {
      if (document.visibilityState === 'visible') setLatausKierros((n) => n + 1);
    };
    window.addEventListener('online', uudelleen);
    document.addEventListener('visibilitychange', uudelleen);
    return () => {
      window.removeEventListener('online', uudelleen);
      document.removeEventListener('visibilitychange', uudelleen);
    };
  }, [latausVirhe]);

  // Ryhmät ajan tasalle kesken kisan ilman Päivitä-painiketta (toimiston muutokset pääsivulla).
  const latausOk = lataus.tila === 'ok';
  const latausAikaRef = useRef(0);
  useEffect(() => {
    if (latausOk) latausAikaRef.current = Date.now();
  }, [latausOk, latausKierros]);
  useEffect(() => {
    if (!latausOk) return undefined;
    const paivita = (vali) => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
      if (Date.now() - latausAikaRef.current >= vali) setLatausKierros((n) => n + 1);
    };
    const ajastin = setInterval(() => paivita(RYHMIEN_PAIVITYS_MS - 1000), RYHMIEN_PAIVITYS_MS);
    const nakyvyys = () => paivita(NAKYVIIN_PAIVITYS_MS);
    document.addEventListener('visibilitychange', nakyvyys);
    return () => {
      clearInterval(ajastin);
      document.removeEventListener('visibilitychange', nakyvyys);
    };
  }, [latausOk]);

  const [nyt, setNyt] = useState(() => Date.now());
  useEffect(() => {
    if (!synk.katkesi) return undefined;
    const vali = setInterval(() => setNyt(Date.now()), KELLO_MS);
    return () => clearInterval(vali);
  }, [synk.katkesi]);

  useEffect(() => {
    if (!kuittaus) return undefined;
    const ajastin = setTimeout(() => setKuittaus(null), KUITTAUS_MS);
    return () => clearTimeout(ajastin);
  }, [kuittaus]);

  useTakaisinVahti(() => {
    if (lukittu) return true;
    if (valikko) {
      setValikko(false);
      return true;
    }
    const varoitus = lahettamatta > 0 ? ` ${lahettamatta} korttia on vielä lähettämättä; ne lähtevät, kun avaat kirjauksen uudelleen.` : '';
    return !window.confirm(`Poistutaanko kirjauksesta? Merkinnät ovat tallessa puhelimessa.${varoitus}`);
  });

  useEffect(() => {
    if (lahettamatta === 0) return undefined;
    const kysy = (e) => {
      if (window.kirjausPoistuu) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', kysy);
    return () => window.removeEventListener('beforeunload', kysy);
  }, [lahettamatta]);

  const liianPian = () => {
    const aika = Date.now();
    if (aika - viimeNapautusRef.current < NAPAUTUSVALI_MS) return true;
    viimeNapautusRef.current = aika;
    return false;
  };
  const kiekkoTeksti = (l, nro, i) => {
    const p = pisteet(l)[pisteKiekolle(l, i)];
    return `${nro} ${nimi(nro)}, asema ${p?.id ?? ''}, kiekko ${i - (p?.alku ?? 0) + 1}`;
  };
  const kirjaa = (tapa, l, nro, i, ennen, jalkeen) => {
    kirjaaMerkinta(info.sheetId, tunnus, { laite, tapa, layout: l.nro, nro, kiekko: i + 1, ennen, jalkeen });
  };

  const merkitseKohta = (merkki) => {
    if (!layout || !kohta || korjaustila || liianPian()) return false;
    kirjaa('merkintä', layout, kohta.nro, kohta.i, merkitOf(tila.kortit, layout, kohta.nro)[kohta.i], merkki);
    setTila((t) => {
      const uusi = merkitse(t, layout, kohta, merkki);
      // Ampujan osuus asemalla (FITASC: sinkut tai tuplat) valmis: valinta pois, jotta seuraava tyhjä ampuja tulee vuoroon.
      const v = kohdanOsa(layout, asema, kohta.i);
      const valmis = !merkitOf(uusi.kortit, layout, kohta.nro).slice(v.alku, v.loppu).includes('-');
      // Asema pysyy näkyvissä, kunnes ampujat ovat hyväksyneet sen tuloksensa (kuittaaAmpujanAsema siirtää eteenpäin).
      return { ...t, ...uusi, layout: layout.nro, asema, valittu: valmis ? null : kohta.nro };
    });
    setKuittaus(null);
    if (tila.aanet !== false) {
      // Tuplat tiedetään Compakin sarjoista ja FITASCin tuplaosasta; Sportingissa ja ESP:ssä jokainen nolla on "ohi".
      const osa = kohdanOsa(layout, asema, kohta.i);
      const tupla = osa && tuplanKiekko(osa.alku, osa.loppu, kohta.i, osa.nimi === 'tupla' || osa.nimi === 'tuplat', layout.poistetut);
      const eka = tupla === 'toka' ? merkitOf(tila.kortit, layout, kohta.nro)[kohta.i - 1] : null;
      soitaMerkinta(merkki, puhe ? PUHE : undefined, tupla, eka);
    }
    navigator.vibrate?.(merkki === 'O' ? [40, 60, 40] : 30);
    return true;
  };

  // Palauttaa false, jos mitään ei peruttu (ulkoisen napin hylkäysääni).
  const peruViimeisin = () => {
    if (!avaus || liianPian()) return false;
    const p = peru(tila, avaus.layoutit);
    if (!p) return false;
    const l = avaus.layoutit.find((x) => x.nro === p.kohta.layout);
    kirjaa('peru', l, p.kohta.nro, p.kohta.i, merkitOf(tila.kortit, l, p.kohta.nro)[p.kohta.i], p.kohta.ennen);
    setTila((t) => {
      const tuore = peru(t, avaus.layoutit);
      if (!tuore) return t;
      const tl = avaus.layoutit.find((x) => x.nro === tuore.kohta.layout);
      // Layoutin puhelin: peruttu kiekko voi olla edellisen ryhmän; ryhmä vaihtuu, ja kierros lasketaan sen järjestyksellä.
      const toinenRyhma = layoutTila && !ampujat.some((a) => a.nro === tuore.kohta.nro)
        ? ryhmat.find((r) => r.ampujat.some((a) => a.nro === tuore.kohta.nro)) : null;
      return {
        ...t, kortit: tuore.kortit, historia: tuore.historia, layout: tuore.kohta.layout,
        ...(toinenRyhma ? { ryhma: toinenRyhma.ryhma, asema: null } : {
          asema: tl ? vaiheKiekolle(jarjestys.find((x) => x.nro === tl.nro) || tl, tuore.kohta.nro, tuore.kohta.i) : t.asema
        }),
        valittu: tuore.kohta.nro
      };
    });
    setKuittaus(`Peruttu: ${kiekkoTeksti(l, p.kohta.nro, p.kohta.i)}.`);
    if (tila.aanet !== false) soita('peru');
    return true;
  };

  // Toimintahäiriö vuorossa olevaan kiekkoon: rajan sisällä kiekko uusitaan, rajan yli se on nolla (vahvistetaan).
  const hairioRaja = Number.isInteger(avaus?.hairioRaja) ? avaus.hairioRaja : OLETUS_HAIRIORAJA;
  const kirjaaHairio = () => {
    if (!layout || !kohta || korjaustila || liianPian()) return;
    if (taynna(tapahtumatOf(tila.kortit, layout, kohta.nro))) return window.alert(taynnaViesti(locale));
    const vali = hairioValiKohdalle(kohta);
    const n = hairiot(tapahtumatOf(tila.kortit, layout, kohta.nro), vali.alku, vali.loppu) + 1;
    const yli = n > hairioRaja;
    if (yli && !window.confirm(tayta(hairioAsemittain ? txt.hairioYliAsema : txt.hairioYliLayout, { n, raja: hairioRaja }))) return;
    const ennen = merkitOf(tila.kortit, layout, kohta.nro)[kohta.i];
    kirjaa(yli ? 'häiriö, nolla' : 'häiriö', layout, kohta.nro, kohta.i, ennen, yli ? 'O' : ennen);
    setTila((t) => {
      const uusi = hairio(t, layout, kohta, hairioRaja, Date.now(), hairioAsemittain);
      const v = kohdanOsa(layout, asema, kohta.i);
      const valmis = !merkitOf(uusi.kortit, layout, kohta.nro).slice(v.alku, v.loppu).includes('-');
      return { ...t, ...uusi, layout: layout.nro, asema, valittu: valmis ? null : kohta.nro };
    });
    setKuittaus(tayta(yli ? txt.hairioNolla : txt.hairioUusitaan, { n, raja: hairioRaja, kiekko: kiekkoTeksti(layout, kohta.nro, kohta.i) }));
    if (tila.aanet !== false) soita(yli ? 'nolla' : 'korjaus');
    navigator.vibrate?.([30, 40, 30]);
  };

  // Varoitus tai kiekon tapahtumien poisto (tuomarin päätös); syy kysytään (vapaaehtoinen). Kortin toisesta varoituksesta
  // alkaen kysytään, merkitäänkö kiekko nollaksi (aseman hyväksyntä poistuu; yksi PERU peruu molemmat).
  const kirjaaTuomio = (k, tyyppi) => {
    if (!layout || !k || liianPian()) return;
    const tap = tapahtumatOf(tila.kortit, layout, k.nro);
    let nolla = false;
    if (tyyppi === 'poista') {
      if (!window.confirm(tayta(txt.poistaKysymys, { selite: kiekonSelite(tap, k.i, locale) }))) return;
      const uudet = poista(tap, k.i);
      kirjaa('tapahtumat pois', layout, k.nro, k.i, tap, uudet);
      setTila((t) => ({ ...t, ...muutaTapahtumia(t, layout, k, uudet) }));
    } else {
      if (taynna(tap)) return window.alert(taynnaViesti(locale));
      const aiemmat = varoitukset(tap);
      const aiempiTeksti = aiemmat > 1 ? tayta(txt.aiemmatVaroitukset, { n: aiemmat }) : aiemmat ? txt.aiempiVaroitus : '';
      const syy = window.prompt([tayta(txt.varoitusOtsikko, { ampuja: `${k.nro} ${nimi(k.nro)}` }), aiempiTeksti, txt.syyKysymys].filter(Boolean).join(' '), '');
      if (syy === null) return;
      // Toistuvasta varoituksesta kiekko merkitään yleensä nollaksi; tuomari päättää.
      nolla = aiemmat > 0 && window.confirm(tayta(txt.varoitusNollaKysymys, { n: aiemmat + 1 }));
      const ennen = merkitOf(tila.kortit, layout, k.nro)[k.i];
      kirjaa(nolla ? 'varoitus, nolla' : 'varoitus', layout, k.nro, k.i, ennen, nolla ? 'O' : ennen);
      setTila((t) => ({ ...t, ...varoitus(t, layout, k, syy, nolla) }));
    }
    setKuittaus(tayta(tyyppi === 'poista' ? txt.poistettu : nolla ? txt.varoitusNollaKuittaus : txt.varoitusKuittaus, { kiekko: kiekkoTeksti(layout, k.nro, k.i) }));
    if (tila.aanet !== false) soita(nolla ? 'nolla' : 'korjaus');
    setTuomio(null);
  };

  // Korjaustilassa merkitty kiekko vaihtuu osumasta nollaksi tai päinvastoin (hyväksyntä poistuu).
  const korjaa = (nro, i) => {
    if (!layout || liianPian()) return;
    // Kaikilta poistettu kiekko on aina nolla: sitä ei korjata.
    if (layout.poistetut?.includes(i)) {
      setKuittaus(`${kiekkoTeksti(layout, nro, i)} on poistettu kaikilta (kilpailutoimisto): se on nolla.`);
      return;
    }
    const vanha = merkitOf(tila.kortit, layout, nro)[i];
    if (vanha === '-') return;
    const uusi = vanha === 'X' ? 'O' : 'X';
    kirjaa('korjaus', layout, nro, i, vanha, uusi);
    setTila((t) => ({ ...t, ...merkitse(t, layout, { nro, i }, uusi) }));
    setKuittaus(`Korjattu: ${kiekkoTeksti(layout, nro, i)} → ${uusi === 'X' ? 'OSUMA' : 'NOLLA'}.`);
    if (tila.aanet !== false) soita('korjaus');
  };

  // Ampujat hyväksyvät aseman tuloksensa yhdellä painalluksella (oletus; huomautus korjataan ensin korjaustilassa).
  // Sitten siirrytään seuraavalle kesken olevalle asemalle ammuntajärjestyksessä (aina samoin, valittiinpa asema itse,
  // PERUlla tai automaattisesti).
  const kuittaaKaikki = () => {
    if (!layout || liianPian()) return false;
    setVahvistus(null);
    setTila((t) => {
      const mukana = ampujat.filter((a) => !t.keskeyttaneet.includes(a.nro));
      const kortit = mukana.reduce((k, a) => kuittaaAsema(k, layout, a.nro, asema), t.kortit);
      const seuraavaA = asemaKesken(layout, asema, mukana, kortit) ? null : seuraavaAsema(layout, asema, mukana, kortit);
      return { ...t, kortit, layout: layout.nro, asema: seuraavaA ?? asema, valittu: null };
    });
    if (tila.aanet !== false) soita('osuma');
    return true;
  };

  const vaihdaKeskeytys = (nro) => {
    const keskeytetty = tila.keskeyttaneet.includes(nro);
    if (!keskeytetty && !window.confirm(`Keskeyttääkö ${nro} ${nimi(nro)}? Hänet ohitetaan kirjauksessa.`)) return;
    setTila((t) => ({ ...t, keskeyttaneet: keskeytetty ? t.keskeyttaneet.filter((n) => n !== nro) : [...t.keskeyttaneet, nro], valittu: null }));
  };

  const valitseRyhma = (ryhma) => {
    // Jätettävän ryhmän ammutut kierrokset hyväksytään (myös korjaustilassa toiseen ryhmään siirryttäessä), ettei
    // toisen ryhmän korttiin tehty korjaus jätä sen kierrosta hyväksymättä.
    setTila((t) => ({
      ...t, kortit: layout ? kuittaaKorjatutKierrokset(layout, -1, ampujat, t.kortit, t.keskeyttaneet) : t.kortit,
      ryhma, layout: layoutNro, asema: null, valittu: null
    }));
    setVahvistus(null);
    setValikko(false);
  };
  // Kierto valitaan ennen ryhmän ensimmäistä merkintää tällä layoutilla; kesken layoutin vaihto kysyy vahvistuksen.
  const ryhmallaMerkintoja = layoutTila && Object.values(tila.kortit)
    .some((k) => k.layout === layout?.nro && ryhmanNrot.has(k.nro) && /[XO]/.test(k.merkit || ''));
  const vaihdaKierto = () => {
    const r = valittuRyhma?.ryhma;
    if (r == null) return;
    // Kesken layoutin vain korjaukseksi: esim. toinen puhelin jatkaa ryhmää, joka valitsi kierron edellisellä puhelimella.
    if (ryhmallaMerkintoja && !window.confirm('Ryhmällä on jo merkintöjä tällä layoutilla. Vaihda kierto vain, jos ryhmä on kiertänyt toisin '
      + '(esim. puhelin vaihtui kesken layoutin). Asemat lasketaan uudelleen. Vaihdetaanko?')) return;
    const uusi = suoraan.includes(r) ? suoraan.filter((x) => x !== r) : [...suoraan, r];
    setSuoraan(uusi);
    tallennaSuoraan(info.sheetId, uusi);
    setTila((t) => ({ ...t, asema: null, valittu: null }));
    setVahvistus(null);
  };
  const vaihdaLayout = (nro) => {
    if (lahettamatta > 0 && !window.confirm(`${lahettamatta} korttia on vielä lähettämättä. Ne lähtevät, kun avaat tämän layoutin uudelleen. Vaihdetaanko layout?`)) return;
    setValikko(false);
    onLayout?.(nro);
  };
  const valitseLayout = (nro) => {
    if (layoutTila) return;
    const l = jarjestys.find((x) => x.nro === nro);
    setTila((t) => ({ ...t, layout: nro, asema: l ? aloitusAsema(l, ampujat, t.kortit, t.keskeyttaneet) : 0, valittu: null }));
    setVahvistus(null);
    setValikko(false);
  };
  const valitseAsema = (a) => {
    setTila((t) => ({ ...t, layout: layout?.nro ?? null, asema: a, valittu: null }));
    setVahvistus(null);
  };

  // Aseman tila, sama näytölle ja ulkoisille napeille.
  const aktiiviset = ampujat.filter((a) => !tila.keskeyttaneet.includes(a.nro));
  const seuraavaKesken = layout ? seuraavaAsema(layout, asema, aktiiviset, tila.kortit) : null;
  // Asema ammuttu, mutta joku ei ole vielä hyväksynyt sen tulostaan.
  const kuittaamatta = Boolean(layout) && !kohta && aktiiviset.some((a) => !asemaKuitattu(tila.kortit, layout, a.nro, asema));
  // Compak: kierroksen hyväksyntää ei kysytä (paperikortissakaan ei kuitata viiden kiekon välein). Ammuttu kierros
  // hyväksytään itsestään ja puhelin siirtyy seuraavalle kierrokselle; virhe korjataan Korjaa-tilassa.
  const automaattinenKuittaus = compak && kuittaamatta && !korjaustila && !tuomio;
  useEffect(() => {
    if (!automaattinenKuittaus || !layout) return;
    setVahvistus(null);
    setTila((t) => {
      const mukana = ampujat.filter((a) => !t.keskeyttaneet.includes(a.nro));
      const kortit = mukana.reduce((k, a) => kuittaaAsema(k, layout, a.nro, asema), t.kortit);
      const seuraavaA = asemaKesken(layout, asema, mukana, kortit) ? null : seuraavaAsema(layout, asema, mukana, kortit);
      return { ...t, kortit, layout: layout.nro, asema: seuraavaA ?? asema, valittu: null };
    });
  }, [automaattinenKuittaus, layout, asema, ampujat]);
  // Myöhäinen korjaus aiemman kierroksen kiekkoon poistaa sen hyväksynnän: kierros hyväksytään uudelleen itsestään, kun
  // korjaustila suljetaan, eikä puhelin pyydä siirtymään jo ammutulle kierrokselle.
  const korjattuKierros = compak && Boolean(layout) && !korjaustila && !tuomio
    && kuittaaKorjatutKierrokset(layout, asema, ampujat, tila.kortit, tila.keskeyttaneet) !== tila.kortit;
  useEffect(() => {
    if (!korjattuKierros || !layout) return;
    setTila((t) => {
      const kortit = kuittaaKorjatutKierrokset(layout, asema, ampujat, t.kortit, t.keskeyttaneet);
      return kortit === t.kortit ? t : { ...t, kortit };
    });
  }, [korjattuKierros, layout, asema, ampujat]);
  // Layoutin puhelimessa "seuraava layout" on layoutin seuraava ryhmä (sama layout, ryhma-kenttä).
  const seuraavaRyhma = layoutTila && valittuRyhma
    ? ryhmat.slice(ryhmat.indexOf(valittuRyhma) + 1).find((r) => !ryhmaValmis(r)) || ryhmat.find((r) => r !== valittuRyhma && !ryhmaValmis(r)) || null
    : null;
  const seuraavaLayout = layoutTila
    ? (seuraavaRyhma && layout ? { ...layout, nimi: `Ryhmä ${seuraavaRyhma.ryhma}`, aika: seuraavaRyhma.aika, ryhma: seuraavaRyhma.ryhma } : null)
    : layout ? jarjestys.find((l) => l.nro !== layout.nro && !layoutHyvaksytty(l, ampujat, tila.kortit, tila.keskeyttaneet)) : null;
  // Layout valmis kaikille ryhmille: puhelin jatkaa seuraavalle vapaalle layoutille (sama rata, seuraava layout), ensin
  // numerojärjestyksessä tämän jälkeen, sitten ennen tätä. Toisen puhelimen tai paperilla olevaa layoutia ei tarjota.
  // Vain oman radan layoutit (palvelin ei anna kirjata toisen radan layouteja tämän radan koodilla).
  const kaikkiLayoutit = layoutTila ? avausData?.muut || [] : [];
  const omanRata = kaikkiLayoutit.find((m) => m.nro === layoutNro)?.rata;
  const muutLayoutit = kaikkiLayoutit.filter((m) => omanRata == null || m.rata == null || m.rata === omanRata);
  // Seuraava vapaa layout samalla radalla (RATOJA_RINNAKKAIN: toisen radan layoutit kuuluvat sen puhelimelle).
  const jatkoLayout = layoutTila && !seuraavaRyhma
    ? [...muutLayoutit.filter((m) => m.nro > layoutNro), ...muutLayoutit.filter((m) => m.nro < layoutNro)]
      .find((m) => (m.vapaa || m.tamaLaite) && !m.paperilla) || null
    : null;
  // Hyväksynnän vahvistuksen avain: aseman merkit ja keskeyttäneet, joten vahvistus raukeaa, jos tulokset muuttuvat.
  const vahvistusAvain = layout ? [layout.nro, asema, tila.keskeyttaneet.join(','),
    ...aktiiviset.map((a) => {
      const v = ampujanVali(layout, asema, a.nro);
      return v ? merkitOf(tila.kortit, layout, a.nro).slice(v.alku, v.loppu) : '';
    })].join('|') : '';
  const avaaVahvistus = () => {
    if (!liianPian()) setVahvistus({ avain: vahvistusAvain, avattu: Date.now() });
  };

  // Ulkoisen napin painallus (useNapit, tulkinta ryhma.js napinToimenpide). false = hylkäysääni, null = ei tehty mitään
  // (pitkä painallus voi seurata), true = tehty.
  // vihjeRef: tila, jossa pitkä painallus alkoi. Jos asema muuttuu painalluksen aikana (synkronointi, toinen puhelin),
  // vapautus ei hyväksy eikä siirrä.
  const napinToiminto = (toiminto) => {
    if (!kirjausNakyvissa || valikko || korjaustila) return false;
    const tilaAvain = `${kuittaamatta}|${vahvistusAvain}`;
    if (toiminto === 'HYVAKSY' && !kohta && vihjeRef.current !== tilaAvain) return false;
    const toimenpide = napinToimenpide({
      toiminto, kohta, kuittaamatta, lukittu, vahvistusAuki: kuittaamatta && vahvistus?.avain === vahvistusAvain,
      seuraavaAsema: seuraavaKesken, seuraavaLayout,
      layoutKuitattu: layoutHyvaksytty(layout, ampujat, tila.kortit, tila.keskeyttaneet)
    });
    const aani = (nimi) => { if (tila.aanet !== false) soita(nimi); };
    switch (toimenpide) {
      case 'merkitse': return merkitseKohta(toiminto);
      case 'peru': return peruViimeisin();
      case 'ohita': return null;
      case 'vihje':
        // OSUMA ilman vuorossa olevaa kiekkoa: ääni kertoo, että pitämällä OSUMAa pohjassa asema hyväksytään tai
        // siirrytään eteenpäin. null: useNapit odottaa, vapautetaanko nappi pitkänä painalluksena.
        vihjeRef.current = tilaAvain;
        aani('vahvista');
        return null;
      case 'peruuta':
        setVahvistus(null);
        aani('peru');
        return true;
      case 'hyvaksy': return kuittaaKaikki();
      case 'asema':
        if (liianPian()) return false;
        valitseAsema(seuraavaKesken);
        aani('siirto');
        return true;
      case 'layout':
        if (liianPian()) return false;
        if (layoutTila) valitseRyhma(seuraavaLayout.ryhma);
        else valitseLayout(seuraavaLayout.nro);
        aani('siirto');
        return true;
      default: return false;
    }
  };
  const valitseAmpuja = (nro) => setTila((t) => ({ ...t, layout: layout?.nro ?? null, asema, valittu: nro }));

  const lataaLoki = async () => {
    const rivit = await lueMerkinnat(info.sheetId, tunnus);
    const tiedosto = new Blob([JSON.stringify({ kisa: avaus?.kisa, ...(layoutTila ? { layout: layoutNro } : { ryhma: info.ryhma }), laite, merkinnat: rivit.map((r) => ({
      ...r, aika: new Date(r.aika).toISOString()
    })) }, null, 1)], { type: 'application/json' });
    const linkki = document.createElement('a');
    linkki.href = URL.createObjectURL(tiedosto);
    linkki.download = `kirjaus-${layoutTila ? `layout${layoutNro}` : `ryhma${info.ryhma}`}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}.json`;
    linkki.click();
    setTimeout(() => URL.revokeObjectURL(linkki.href), 10000);
  };

  const kopioiKoodi = async () => {
    const ohje = `${sana.koodi[0].toUpperCase()}${sana.koodi.slice(1)} kopioitu. Liitä se asennetun sovelluksen aloitusnäkymään.`;
    try {
      await navigator.clipboard.writeText(koodi);
      window.alert(ohje);
    } catch {
      window.prompt(ohje, koodi);
    }
  };

  const vaihdaKoodi = () => {
    if (lahettamatta > 0 && !window.confirm(`${lahettamatta} korttia on lähettämättä. Ne jäävät puhelimeen ja lähtevät, kun avaat ${sana.gen} uudelleen. Vaihdetaanko koodi?`)) return;
    onVaihda();
  };

  // Luovutus verkossa: kaikki lähetetään, sitten ryhmä vapautetaan toiselle puhelimelle.
  const luovuta = async () => {
    setValikko(false);
    if (!window.confirm(`Luovutetaanko ${layoutTila ? `layoutin ${kohdeNimi}` : `ryhmän ${avaus.ryhma}`} kirjaus toiselle puhelimelle? Tämä puhelin lopettaa kirjauksen. Toinen puhelin skannaa ${sana.qr} ja jatkaa tästä.`)) return;
    for (let kierros = 0; kierros < 20; kierros++) {
      if (!lahettaaRef.current) await laheta();
      await new Promise((r) => { setTimeout(r, 250); });
      if (!lahettaaRef.current && lahettamattomat(tilaRef.current.kortit).length === 0) break;
    }
    if (lahettamattomat(tilaRef.current.kortit).length > 0) {
      window.alert('Kaikkia kortteja ei saatu lähetettyä. Yritä uudelleen, kun yhteys toimii.');
      return;
    }
    try {
      const res = await fetch(`/api/kirjaus?toiminto=vapauta${kysely}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${koodi}` },
        body: JSON.stringify({ laite, haltija: tilaRef.current.haltija })
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        setTila((t) => ({ ...t, haltija: null, korvattu: korvausTieto(data.haltija, 0) }));
        return;
      }
      if (!res.ok) throw new Error(data.error || `Virhe ${res.status}`);
      setTila((t) => ({ ...t, haltija: null, luovutettu: true }));
    } catch (error) {
      window.alert(`${sana.Nom}${layoutTila ? 'ia' : 'ää'} ei saatu luovutettua (${error instanceof TypeError ? 'ei yhteyttä' : error.message}).`);
    }
  };

  const paivitaRyhma = useCallback(() => setLatausKierros((n) => n + 1), []);
  const ryhmanKorvaus = useCallback((haltija) => setTila((t) => ({ ...t, haltija: null, korvattu: korvausTieto(haltija, 0) })), []);
  const odottavatKortit = useCallback((t) => lahettamattomat(t.kortit), []);
  const { siirryPaperille: kysyPaperille, jatkaMobiilina } = usePaperi({
    koodi, kysely, laite, tila, tilaRef, setTila, laheta, lahettaaRef, odottavat: odottavatKortit,
    versioRef: paperiVersioRef, synkViimeksi: synk.viimeksi, onKorvattu: ryhmanKorvaus, onJatkettu: paivitaRyhma
  });
  const siirryPaperille = () => {
    setValikko(false);
    kysyPaperille(`Siirretäänkö ${layoutTila ? `layout ${avausData?.layoutit?.[0]?.nimi || layoutNro}` : `ryhmä ${tila.avaus?.ryhma}`} paperikortille? Kirjaus pysähtyy tällä puhelimella, ja kesken jääneet kortit näytetään kopioitaviksi paperille.`);
  };

  if (!avaus) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 bg-white p-6 text-slate-900">
        {lataus.tila === 'ladataan' && <p className="text-lg">Ladataan {sana.part}…</p>}
        {lataus.tila === 'virhe' && (
          <>
            <p className="text-lg font-semibold text-red-700">{lataus.viesti}</p>
            {!lataus.pysyva && (
              <button type="button" className="rounded bg-blue-800 px-4 py-3 text-white" onClick={() => setLatausKierros((n) => n + 1)}>Yritä uudelleen</button>
            )}
            <button type="button" className="rounded border border-slate-400 px-4 py-3" onClick={onVaihda}>Vaihda koodi</button>
          </>
        )}
      </main>
    );
  }

  const otsikko = (
    <header className="flex shrink-0 items-center gap-2 bg-[#1e3a5f] px-3 py-1 text-white sm:py-2">
      <div className="min-w-0 flex-1">
        {layoutTila ? (
          <>
            <div className="truncate font-bold sm:text-lg">{kohdeNimi}{avaus.ryhma != null ? ` · Ryhmä ${avaus.ryhma}` : ''}</div>
            <div className="truncate text-xs opacity-80">{valittuRyhma?.aika ? `${valittuRyhma.aika} · ` : ''}{avaus.kisa}</div>
          </>
        ) : (
          <>
            <div className="truncate font-bold sm:text-lg">Ryhmä {avaus.ryhma}</div>
            <div className="truncate text-xs opacity-80">{layout ? `${layout.nimi} · ` : ''}{avaus.kisa}</div>
          </>
        )}
      </div>
      <SynkMerkki lahettamatta={lahettamatta} virhe={synk.virhe} katkesi={synk.katkesi} nyt={nyt} />
      <button type="button" aria-label="Lukitse näyttö" className="rounded px-2 py-1 text-xl" onClick={() => { setValikko(false); setVahvistus(null); setLukittu(true); }}>🔒</button>
      <button type="button" aria-label="Valikko" className="rounded px-3 py-1 text-xl" onClick={() => setValikko((v) => !v)}>☰</button>
    </header>
  );

  const valikkoNakyma = valikko && (
    <div className="flex flex-col gap-3 border-b border-slate-300 bg-white p-3 text-sm">
      {layoutTila && (
        <div className="flex flex-col gap-1">
          <b>Ryhmät ({kohdeNimi})</b>
          {ryhmat.length === 0 && <span className="text-slate-600">Aikataulusta ei löytynyt tämän layoutin ryhmiä. Tee aikataulu (Luo aikataulu) ja päivitä.</span>}
          {ryhmat.map((r) => {
            const l = avausData?.layoutit?.[0];
            const t = l ? layoutinTila(l, r.ampujat, tila.kortit, tila.keskeyttaneet) : { valmiit: 0, ampujia: 0 };
            return (
              <button key={r.ryhma} type="button" className={`flex justify-between rounded border px-3 py-2 text-left ${r === valittuRyhma ? 'border-blue-800 bg-blue-50' : 'border-slate-300'}`} onClick={() => valitseRyhma(r.ryhma)}>
                <span>Ryhmä {r.ryhma}{r.aika ? ` · ${r.aika}` : ''}{r.paiva && ryhmat.some((x) => x.paiva && x.paiva !== r.paiva) ? ` (${r.paiva})` : ''}</span>
                <span className="text-slate-600">{ryhmaValmis(r) ? 'hyväksytty ✓' : `${t.valmiit}/${t.ampujia} valmis`}</span>
              </button>
            );
          })}
          <b className="mt-2">Layoutit</b>
          {muutLayoutit.map((m) => (
            <button key={m.nro} type="button" disabled={m.nro === layoutNro} className={`flex justify-between rounded border px-3 py-2 text-left ${m.nro === layoutNro ? 'border-blue-800 bg-blue-50' : 'border-slate-300'}`} onClick={() => vaihdaLayout(m.nro)}>
              <span>{m.nimi}</span>
              <span className="text-slate-600">{m.paperilla ? 'paperilla' : m.tamaLaite ? 'tämä puhelin' : m.vapaa ? 'vapaa' : m.laite || 'toinen puhelin'}</span>
            </button>
          ))}
        </div>
      )}
      <div className={`flex flex-col gap-1 ${layoutTila ? 'hidden' : ''}`}>
        <b>Layout</b>
        {jarjestys.map((l) => {
          const t = layoutinTila(l, ampujat, tila.kortit, tila.keskeyttaneet);
          return (
            <button key={l.nro} type="button" className={`flex justify-between rounded border px-3 py-2 text-left ${l.nro === layout?.nro ? 'border-blue-800 bg-blue-50' : 'border-slate-300'}`} onClick={() => valitseLayout(l.nro)}>
              <span>{l.nimi}{l.aika ? ` · ${l.aika}` : ''}{l.paiva && jarjestys.some((x) => x.paiva && x.paiva !== l.paiva) ? ` (${l.paiva})` : ''}</span>
              <span className="text-slate-600">{layoutHyvaksytty(l, ampujat, tila.kortit, tila.keskeyttaneet) ? 'hyväksytty ✓' : `${t.valmiit}/${t.ampujia} valmis`}</span>
            </button>
          );
        })}
      </div>
      <button type="button" className="rounded border border-amber-600 bg-amber-50 px-3 py-2 text-left" onClick={() => { setKorjaustila(true); setVahvistus(null); setValikko(false); }}>
        <b>Korjaa merkintöjä</b> · muuta kiekko osumaksi tai nollaksi tai merkitse keskeytys
      </button>
      <div className="flex items-center justify-between gap-2">
        <span>Äänet: <b>{tila.aanet !== false ? 'päällä' : 'pois'}</b></span>
        <button type="button" className="rounded border border-slate-400 px-3 py-2" onClick={() => setTila((t) => ({ ...t, aanet: t.aanet === false }))}>{tila.aanet !== false ? 'Pois' : 'Päälle'}</button>
      </div>
      {tila.aanet !== false && (
        <div className="flex items-center justify-between gap-2">
          <span>Nollat huutoina (ohi, ohi-osuma…): <b>{puhe ? 'päällä' : 'pois'}</b></span>
          <button
            type="button"
            className="rounded border border-slate-400 px-3 py-2"
            onClick={() => {
              if (!puhe) {
                lataaHuudot();
                puhu('ohi');
              }
              tallennaPuhe(!puhe);
              setPuhe(!puhe);
            }}
          >
            {puhe ? 'Pois' : 'Päälle'}
          </button>
        </div>
      )}
      <NapitAsetus napit={napit} onNapit={setNapit} />
      <p className="text-slate-600">
        {hereilla ? 'Näyttö pysyy päällä.' : 'Näytön päälläpito ei ole käytössä tällä selaimella.'}
        {lataus.tila === 'virhe' ? ` ${sana.Nom}${layoutTila ? 'in' : 'n'} tietoja ei saatu päivitettyä (${lataus.viesti}).` : ''}
        {synk.viimeksi ? ` Viimeksi lähetetty klo ${new Date(synk.viimeksi).toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' })}.` : ''}
        {' '}Merkinnät tallentuvat puhelimeen ja toimivat ilman verkkoa{tallennus.pysyva ? '' : ' (selain voi poistaa ne, jos levytila loppuu)'}.
      </p>
      <Asennus asennus={asennus} onKopioiKoodi={kopioiKoodi} koodiTeksti={`Kopioi ${sana.koodi}`} />
      <div className="flex flex-col gap-2 rounded border border-slate-300 p-2">
        <span><b>Puhelimen vaihto</b> · tämä puhelin: {laitteenNimi(laite)}</span>
        {tila.haltija
          ? <button type="button" className="self-start rounded border border-slate-400 px-3 py-2" onClick={luovuta}>Luovuta {sana.nom}</button>
          : <span className="text-slate-600">{sana.Nom} otetaan tälle puhelimelle, kun yhteys toimii.</span>}
        <span className="text-slate-600">Toinen puhelin voi myös ottaa {sana.gen} kirjauksen skannaamalla {sana.qr} (esim. jos akku loppuu).</span>
      </div>
      {!tila.paperilla && (
        <div className="flex flex-col gap-2 rounded border border-slate-300 p-2">
          <button type="button" className="self-start rounded border border-amber-700 bg-amber-50 px-3 py-2" onClick={siirryPaperille}>Siirry paperikortteihin</button>
          <span className="text-slate-600">
            Kun puhelin ei jaksa (akku, kylmä) eikä toista puhelinta ole: kirjaus pysähtyy, ja kesken jääneet kortit näytetään
            kopioitaviksi paperille.
          </span>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="rounded border border-slate-400 px-3 py-2" onClick={vaihdaKoodi}>Vaihda koodi</button>
        <button type="button" className="rounded border border-slate-400 px-3 py-2" onClick={lataaLoki}>Lataa merkintäloki</button>
      </div>
    </div>
  );

  if (tila.korvattu || tila.luovutettu || varattu) {
    return (
      <main className="flex min-h-screen flex-col bg-slate-100 text-slate-900">
        {otsikko}
        {valikkoNakyma}
        <RyhmanHaltija
          tyyppi={tila.korvattu ? 'korvattu' : tila.luovutettu ? 'luovutettu' : 'varattu'}
          kohde={layoutTila ? kohdeNimi : `Ryhmä ${avaus.ryhma}`}
          sana={sana}
          haltija={avattuHaltija}
          korvattu={tila.korvattu}
          lahettamatta={lahettamatta}
          onOta={otaRyhma}
          onPaivita={() => setLatausKierros((n) => n + 1)}
        />
      </main>
    );
  }

  // Ryhmä jatkuu paperilla: kirjaus pysähtyy, kesken jääneet layoutit näytetään kopioitaviksi. Lähetys jatkuu taustalla.
  if (tila.paperilla) {
    // Layoutin puhelimessa kaikkien ryhmien kortit (ei vain valitun ryhmän).
    const paperinAmpujat = layoutTila ? [...new Map(ryhmat.flatMap((r) => r.ampujat).map((a) => [a.nro, a])).values()] : ampujat;
    const kesken = jarjestys.flatMap((l) => paperinAmpujat.map((a) => ({ l, a, merkit: merkitOf(tila.kortit, l, a.nro) })))
      .filter(({ merkit, a }) => !tila.keskeyttaneet.includes(a.nro) && taytetyt(merkit) > 0 && merkit.includes('-'));
    return (
      <main className="flex h-screen supports-[height:100dvh]:h-[100dvh] flex-col overflow-hidden bg-slate-100 text-slate-900">
        {otsikko}
        <div className="max-h-[50dvh] shrink-0 overflow-y-auto">{valikkoNakyma}</div>
        <PaperiNakyma
          ryhma={!layoutTila}
          kohde={layoutTila ? kohdeNimi : `Ryhmä ${avaus.ryhma}`}
          aika={tila.paperilla}
          paikallinen={tila.paperiPaikallinen}
          lahettamatta={lahettamatta}
          onJatka={tila.haltija ? jatkaMobiilina : null}
          onLataaLoki={lataaLoki}
        >
          {kesken.length === 0
            ? <p className="rounded bg-white p-3 text-sm">Ei kesken jääneitä kortteja.</p>
            : kesken.map(({ l, a, merkit }) => (
              <div key={`${l.nro}:${a.nro}`} className="rounded-lg bg-white p-2 text-sm">
                <div className="font-semibold">{l.nimi} · {a.nro} {a.nimi}</div>
                <div className="flex flex-wrap gap-x-3 font-mono">
                  {pisteet(l).map((p) => (
                    <span key={p.id}>{p.id}: {[...merkit.slice(p.alku, p.loppu)].map((m) => (m === 'X' ? 'X' : m === 'O' ? '0' : '·')).join('')}</span>
                  ))}
                </div>
              </div>
            ))}
        </PaperiNakyma>
      </main>
    );
  }

  if (!layout) {
    return (
      <main className="flex min-h-screen flex-col bg-slate-100 text-slate-900">
        {otsikko}
        {valikkoNakyma}
        <p className="m-4 rounded bg-white p-4">{layoutTila
          ? 'Aikataulusta ei löytynyt tämän layoutin ryhmiä. Tee aikataulu (Luo aikataulu) ja päivitä, tai valitse toinen layout valikosta.'
          : 'Kisan asetuksista ei löytynyt layouteja.'}</p>
      </main>
    );
  }

  const layoutValmis = ampujat.every((a) => tila.keskeyttaneet.includes(a.nro) || taytetyt(merkitOf(tila.kortit, layout, a.nro)) === layout.kohteita);
  const viimeHistoria = tila.historia[tila.historia.length - 1];
  const vahvistusAuki = kuittaamatta && vahvistus?.avain === vahvistusAvain;
  const vahvista = () => {
    if (!vahvistus || Date.now() - vahvistus.avattu < VAHVISTUSVIIVE_MS) return;
    kuittaaKaikki();
  };

  return (
    <main className="flex h-screen supports-[height:100dvh]:h-[100dvh] flex-col overflow-hidden bg-slate-100 text-slate-900 select-none">
      {otsikko}
      {lukittu && <Lukitus onAvaa={() => setLukittu(false)} />}
      {!tallennus.ok && (
        <div className="shrink-0 bg-red-700 px-3 py-2 text-sm font-semibold text-white">
          Merkintöjä ei saada tallennettua puhelimeen. Ne lähtevät taulukkoon, kun yhteys toimii, mutta sivun sulkeminen hävittää
          lähettämättömät. Käytä tarvittaessa paperikorttia.
        </div>
      )}
      {tila.taydennysIlmoitus > 0 && (
        <Ilmoitus onOk={() => setTila((t) => ({ ...t, taydennysIlmoitus: 0 }))}>
          Edellisen puhelimen merkinnät täydensivät {tila.taydennysIlmoitus} {tila.taydennysIlmoitus === 1 ? 'kortin' : 'korttia'} (vain tyhjät kiekot). Tarkista kortit.
        </Ilmoitus>
      )}
      {tila.hylattyIlmoitus > 0 && (
        <Ilmoitus onOk={() => setTila((t) => ({ ...t, hylattyIlmoitus: 0 }))}>
          {tila.hylattyIlmoitus} korttia ei tallennettu: {layoutTila ? 'ampujaa tai hänen ryhmäänsä ei löydy pääsivulta' : 'ampuja ei ole enää tässä ryhmässä'} tai layout on poistettu kisan asetuksista. Merkinnät ovat kilpailutoimiston lokissa.
        </Ilmoitus>
      )}
      {toinenLaite && (
        <Ilmoitus onOk={() => setToinenLaite(null)}>
          Toinen puhelin kirjaa tätä {sana.part}{toinenLaite.aika ? ` (${toinenLaite.aika})` : ''}: ampujan {toinenLaite.nro} kortti korvattiin sen tuloksilla.
        </Ilmoitus>
      )}
      {akku.vahissa && (
        <div className="shrink-0 bg-red-100 px-3 py-2 text-sm text-red-900">
          Akku {akku.taso} %: kytke laturi tai siirrä kirjaus toiselle puhelimelle (☰ › <b>Luovuta {sana.nom}</b>).
        </div>
      )}
      <div className="max-h-[60dvh] shrink-0 overflow-y-auto">{valikkoNakyma}</div>

      {/* Asemat: valmiit vihreällä, valittu sinisellä. */}
      <nav className="flex shrink-0 gap-1 overflow-x-auto px-2 pt-2">
        {asemaJarjestys(layout).map((k) => {
          const a = asemat[k];
          const ammuttu = vaiheAmmuttu(layout, k, aktiiviset, tila.kortit);
          const valmis = ammuttu && aktiiviset.every((amp) => asemaKuitattu(tila.kortit, layout, amp.nro, k));
          const tausta = valmis ? 'bg-green-100' : ammuttu ? 'bg-amber-100' : 'bg-white';
          return (
            <button key={k} type="button" onClick={() => valitseAsema(k)}
              className={`min-w-11 shrink-0 rounded-lg border-2 px-2 py-1 text-center ${k === asema ? `border-blue-700 ${valmis || ammuttu ? tausta : 'bg-blue-50'}` : `border-transparent ${tausta}`}`}>
              <div className="text-[10px] uppercase text-slate-500">{compak ? 'Kierros' : 'Asema'}</div>
              <div className="font-bold leading-tight">{a.id}</div>
            </button>
          );
        })}
      </nav>
      {layout.alkuasema && !asemat.some((a) => String(a.id) === String(layout.alkuasema)) && (
        <div className="shrink-0 bg-amber-100 px-3 py-1 text-sm text-amber-900">
          Aikataulun lähtöasemaa {layout.alkuasema} ei löydy layoutin asemista: järjestys lasketaan asemalta {asemat[0]?.id}. Tarkista ampumajärjestys.
        </div>
      )}
      <div className="shrink-0 px-3 pt-1 text-sm text-slate-600">
        {compak
          ? <>Kierros {asemat[asema].id}/{asemat.length} · asemat 1–5, sarja kerrallaan · {layout.nimi} {layout.kohteita} kiekkoa</>
          : <>Asema {asemat[asema].id} · {asemat[asema].kohteita} kiekkoa · {layout.nimi} {layout.kohteita} kiekkoa</>}
      </div>
      {compak && layoutTila && (layout.compak.jarjestys?.length || 0) < 6 && (
        <div className="flex shrink-0 items-center gap-2 px-3 pt-1 text-sm text-slate-600">
          <span className="min-w-0 flex-1">
            Asemalta 5: <b>{layout.compak.odotus === false ? 'suoraan asemalle 1' : 'odottaa kierroksen (sääntö)'}</b>
            {ryhmallaMerkintoja ? '' : ' · ryhmä valitsee ennen ensimmäistä kiekkoa'}
          </span>
          <button type="button" className={`shrink-0 rounded border px-2 py-1 text-xs ${ryhmallaMerkintoja ? 'border-slate-300 text-slate-500' : 'border-slate-400'}`} onClick={vaihdaKierto}>
            {layout.compak.odotus === false ? 'Odota kierros' : 'Suoraan asemalle 1'}
          </button>
        </div>
      )}
      {compak && layout.compak.ohjelmaPuuttuu && (
        <div className="shrink-0 bg-amber-100 px-3 py-1 text-sm text-amber-900">
          Radan ohjelma puuttuu kisan asetuksista (RATA{layout.nro}_OHJELMA): kirjataan ohjelmalla SSSD (3 yksittäistä + tupla).
        </div>
      )}

      <section className={`${korjaustila ? 'bg-amber-50' : ''} flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain px-2 py-1.5`}>
        {ampujat.length === 0 && <p className="rounded bg-white p-4">Ryhmässä ei ole ampujia.</p>}
        {vuoro.map((a) => {
          const merkit = merkitOf(tila.kortit, layout, a.nro);
          const kortti = tila.kortit[korttiAvain(layout.nro, a.nro)];
          const keskeytti = tila.keskeyttaneet.includes(a.nro);
          // Ampujan kiekot tässä vaiheessa; Compakissa oma asema, odottavalla ei kiekkoja.
          const vali = ampujanVali(layout, asema, a.nro);
          const alku = vali?.alku ?? 0;
          const asemalla = vali ? merkit.slice(vali.alku, vali.loppu) : '';
          const tap = jasennaTapahtumat(kortti?.tapahtumat || '');
          const aktiivinen = kohta?.nro === a.nro && !korjaustila;
          return (
            <div key={a.nro} className={`rounded-lg border-2 px-2 py-1 ${aktiivinen ? 'border-blue-700 bg-white' : 'border-transparent bg-white'} ${keskeytti ? 'opacity-60' : ''}`}>
              <div className="flex items-center gap-2">
                <button type="button" className="min-w-0 flex-1 truncate text-left text-sm font-semibold" onClick={() => !korjaustila && !keskeytti && valitseAmpuja(a.nro)}>
                  {compak && <span className={`mr-1 inline-block rounded px-1 text-xs ${vali ? 'bg-blue-100 text-blue-900' : 'bg-slate-100 text-slate-500'}`}>{vali ? `As. ${vali.id}` : 'Odottaa'}</span>}
                  <span className="mr-2 inline-block min-w-8 rounded bg-slate-200 px-1 text-center">{a.nro}</span>{a.nimi}
                </button>
                {korjaustila ? (
                  <button type="button" className={`shrink-0 rounded px-2 text-xs leading-5 ${keskeytti ? 'bg-slate-700 text-white' : 'border border-slate-300 text-slate-600'}`} onClick={() => vaihdaKeskeytys(a.nro)}>
                    {keskeytti ? 'Keskeytti · peru' : 'Keskeytti'}
                  </button>
                ) : keskeytti && <span className="shrink-0 rounded bg-slate-700 px-2 text-xs leading-5 text-white">Keskeytti</span>}
                {vali && asemaKuitattu(tila.kortit, layout, a.nro, asema) && <span className="shrink-0 rounded bg-green-700 px-1.5 text-xs leading-5 text-white">✓</span>}
                <span className="shrink-0 text-right leading-tight">
                  <span className="text-lg font-bold">{osumat(asemalla)}</span>
                  <span className="text-xs text-slate-500">{vali ? ' as.' : ''} · yht. {osumat(merkit)}/{taytetyt(merkit)}{kortti && kortti.lahetetty === false ? ' •' : ''}</span>
                </span>
              </div>
              {(() => {
                // Compakissa koko kortti (5 asemaa × 5 kiekkoa): ammutut kiekot näkyvät, oma asema leveämpänä ja korostettuna, muut himmeinä.
                // Muissa lajeissa aseman kiekot kuten ennen.
                const ryhmat = compak
                  ? pisteet(layout).map((p) => ({ alku: p.alku, loppu: p.loppu, oma: Boolean(vali) && p.alku === vali.alku }))
                  : [{ alku, loppu: alku + asemalla.length, oma: true }];
                const kiekko = (i, k, iso) => {
                  const m = merkit[i] || '-';
                  const koko = compak ? `min-w-0 flex-1 ${iso ? 'text-xs' : 'text-[10px]'}` : 'w-7 text-xs';
                  const vari = m === 'X' ? 'bg-green-700 text-white' : m === 'O' ? 'bg-red-700 text-white' : 'bg-slate-100 text-slate-400';
                  const luokat = `flex h-7 items-center justify-center rounded-sm font-bold ${koko} ${vari} ${aktiivinen && kohta.i === i ? 'ring-2 ring-blue-700 ring-offset-1' : ''}`;
                  // Häiriö ja varoitus kiekon kulman sävynä (tapahtumat.js).
                  const korostus = tap.length ? kiekonKorostus(tap, i) : null;
                  const selite = korostus ? kiekonSelite(tap, i, locale) || korostusNimi(korostus, locale) : '';
                  const tyyli = korostusTyyli(korostus);
                  if (korjaustila && tuomaritila) {
                    return (
                      <button key={i} type="button" aria-label={`${tayta(txt.tuomarinMerkintaKiekkoon, { k: k + 1 })}${selite ? ` (${selite})` : ''}`} title={selite || undefined} style={tyyli} className={`${luokat} ring-1 ring-purple-600`} onClick={() => setTuomio({ nro: a.nro, i })}>
                        {m === 'X' ? 'X' : m === 'O' ? '0' : ''}
                      </button>
                    );
                  }
                  return korjaustila && m !== '-' ? (
                    <button key={i} type="button" aria-label={`Korjaa kiekko ${k + 1}${selite ? ` (${selite})` : ''}`} title={selite || undefined} style={tyyli} className={`${luokat} ring-1 ring-amber-500`} onClick={() => korjaa(a.nro, i)}>{m === 'X' ? 'X' : '0'}</button>
                  ) : (
                    <div key={i} title={selite || undefined} aria-label={selite || undefined} style={tyyli} className={luokat}>{m === 'X' ? 'X' : m === 'O' ? '0' : ''}</div>
                  );
                };
                return (
                  <div className={compak ? 'mt-1 flex gap-1' : 'mt-1 flex flex-wrap gap-1'}>
                    {ryhmat.map((g) => (
                      <div key={g.alku} style={compak ? { flex: g.oma ? 2 : 1 } : undefined}
                        className={compak ? `flex min-w-0 gap-px rounded p-px ${g.oma ? 'bg-blue-100 ring-1 ring-blue-700' : 'bg-slate-50 opacity-35 grayscale-[60%]'}` : 'contents'}>
                        {Array.from({ length: g.loppu - g.alku }, (_, k) => kiekko(g.alku + k, k, g.oma))}
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          );
        })}

        {layoutValmis && !kuittaamatta && !korjaustila && (
          <div className="mt-2 flex flex-col gap-2 rounded-lg bg-white p-3">
            <div className="font-semibold">{layoutTila ? `Ryhmä ${avaus.ryhma}: ${layout.nimi} ammuttu.` : `${layout.nimi} ammuttu.`}</div>
            {aktiiviset.map((a) => {
              const merkit = merkitOf(tila.kortit, layout, a.nro);
              const kortti = tila.kortit[korttiAvain(layout.nro, a.nro)];
              return (
                <div key={a.nro} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{a.nro} {a.nimi}</span>
                  <span className="shrink-0 text-xs text-slate-500">
                    {(compak ? pisteet(layout) : asemaJarjestys(layout).map((k) => asemat[k])).map((p) => osumat(merkit.slice(p.alku, p.loppu))).join(' + ')}
                  </span>
                  <b className="shrink-0">{osumat(merkit)}/{layout.kohteita}</b>
                  {kortti?.hyvaksytty
                    ? <span className="shrink-0 rounded bg-green-700 px-2 py-1 text-xs text-white">Hyväksytty ✓</span>
                    : <span className="shrink-0 rounded bg-amber-100 px-2 py-1 text-xs text-amber-900">Asemia hyväksymättä</span>}
                </div>
              );
            })}
            {/* Layoutin puhelimessa seuraava ryhmä ja layout alapalkin isolla napilla. */}
            {seuraavaLayout && !layoutTila && (
              <button type="button" className="self-start rounded border border-slate-400 px-3 py-2" onClick={() => valitseLayout(seuraavaLayout.nro)}>
                Seuraava layout: {seuraavaLayout.nimi}{seuraavaLayout.aika ? ` · ${seuraavaLayout.aika}` : ''}
              </button>
            )}
          </div>
        )}
      </section>

      <footer className="shrink-0 border-t border-slate-300 bg-white px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-2px_8px_rgba(0,0,0,0.1)]">
        {tuomio ? (
          <>
            <div className="mb-1 text-center text-sm leading-tight">
              <div className="truncate font-bold text-purple-900">{tayta(txt.tuomarinMerkinta, { kiekko: kiekkoTeksti(layout, tuomio.nro, tuomio.i) })}</div>
              <div className="truncate text-xs text-slate-600">
                {kiekonSelite(tapahtumatOf(tila.kortit, layout, tuomio.nro), tuomio.i, locale)
                  || (varoitukset(tapahtumatOf(tila.kortit, layout, tuomio.nro)) ? txt.onJoVaroitus : txt.merkintaKulmassa)}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="h-14 rounded-lg border-2 border-slate-400 text-lg font-semibold active:bg-slate-200 sm:h-20" onClick={() => setTuomio(null)}>{txt.peruuta}</button>
              <button type="button" className="h-14 rounded-lg bg-purple-700 text-lg font-bold text-white active:bg-purple-900 sm:h-20" onClick={() => kirjaaTuomio(tuomio, 'V')}>{txt.varoitus}</button>
            </div>
            {kiekonTapahtumat(tapahtumatOf(tila.kortit, layout, tuomio.nro), tuomio.i).length > 0 && (
              <button type="button" className="mt-1 w-full rounded border border-slate-400 py-1 text-sm" onClick={() => kirjaaTuomio(tuomio, 'poista')}>{txt.poistaKiekonMerkinnat}</button>
            )}
          </>
        ) : korjaustila ? (
          <>
            <div className="mb-1 flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate">
                {kuittaus || (tuomaritila ? txt.tuomaritilaOhje : 'Korjaustila: napauta korjattavaa kiekkoa. Asemaa voi vaihtaa yläpalkista.')}
              </span>
              <button type="button" className={`shrink-0 rounded px-2 text-xs leading-6 ${tuomaritila ? 'bg-purple-700 text-white' : 'border border-purple-500 text-purple-900'}`} onClick={() => setTuomaritila((v) => !v)}>
                {txt.varoitusNappi}
              </button>
            </div>
            <button type="button" className="h-14 w-full rounded-lg bg-blue-800 text-lg font-bold text-white" onClick={() => { setKorjaustila(false); setTuomaritila(false); }}>Lopeta korjaus</button>
          </>
        ) : layoutTila && layoutValmis && !kuittaamatta ? (
          // Ryhmä valmis: isolla napilla seuraava ryhmä tai seuraava layout (käsiohjaimen OSUMA tekee saman).
          <div className="flex flex-col gap-2">
            <div className="text-sm font-semibold">Ryhmä {avaus.ryhma} valmis{layout ? ` (${layout.nimi})` : ''}.</div>
            {seuraavaLayout ? (
              <button type="button" className="h-14 w-full rounded-lg bg-blue-800 text-lg font-bold text-white active:bg-blue-900 sm:h-20" onClick={() => valitseRyhma(seuraavaLayout.ryhma)}>
                Aloita {seuraavaLayout.nimi.toLowerCase()}{seuraavaLayout.aika ? ` · ${seuraavaLayout.aika}` : ''} ›
              </button>
            ) : jatkoLayout ? (
              <button type="button" className="h-14 w-full rounded-lg bg-blue-800 text-lg font-bold text-white active:bg-blue-900 sm:h-20" onClick={() => vaihdaLayout(jatkoLayout.nro)}>
                Kaikki ryhmät kirjattu · jatka: {jatkoLayout.nimi} ›
              </button>
            ) : (
              <div className="rounded-lg bg-green-50 p-3 text-sm text-green-900">Kaikki ryhmät kirjattu. Muut layoutit ovat toisilla puhelimilla tai valmiita (☰).</div>
            )}
            <button type="button" className="self-start text-sm text-slate-600 underline" onClick={() => { setKorjaustila(true); setVahvistus(null); }}>Korjaa merkintöjä</button>
          </div>
        ) : kuittaamatta ? (
          <>
            <div className="mb-1 min-h-10 text-sm">
              {vahvistusAuki
                ? <>Hyväksyvätkö <b>kaikki ampujat</b> {compak ? `kierroksen ${asemat[asema].id} asemiensa` : `aseman ${asemat[asema].id}`} tuloksensa?</>
                : <>{vaiheNimi} {asemat[asema].id} ammuttu: ampujat tarkistavat tuloksensa yltä. Huomautus? <b>Korjaa</b> ensin. <span className="text-slate-600">Käsiohjain: pidä OSUMA pohjassa piippaukseen asti ja päästä irti = kaikki hyväksyvät.</span></>}
            </div>
            {vahvistusAuki ? (
              // PERU pysyy paikallaan; vahvistus on Korjaa-napin kohdalla ja Peruuta hyväksyntänapin kohdalla,
              // joten saman kohdan toistuva napautus ei hyväksy.
              <div className="grid grid-cols-[1fr_1fr_2fr] gap-2" role="group" aria-label="Vahvista hyväksyntä">
                <button type="button" className="flex h-14 flex-col items-center justify-center rounded-lg border-2 border-slate-400 font-semibold active:bg-slate-200 disabled:opacity-30 sm:h-20" disabled={!viimeHistoria} onClick={peruViimeisin}>
                  <span className="text-lg leading-tight">PERU</span>
                  {viimeHistoria && <span className="text-[11px] font-normal leading-tight text-slate-600">{viimeHistoria.nro}</span>}
                </button>
                <button type="button" className="flex h-14 flex-col items-center justify-center rounded-lg bg-green-700 font-bold leading-tight text-white active:bg-green-900 sm:h-20" onClick={vahvista}>
                  <span className="text-lg">Kyllä</span>
                  <span className="text-sm">hyväksy ✓</span>
                </button>
                <button type="button" className="h-14 rounded-lg border-2 border-slate-400 text-lg font-semibold active:bg-slate-200 sm:h-20" onClick={() => setVahvistus(null)}>
                  Peruuta
                </button>
              </div>
            ) : (
            <div className="grid grid-cols-[1fr_1fr_2fr] gap-2">
              <button type="button" className="flex h-14 flex-col items-center justify-center rounded-lg border-2 border-slate-400 font-semibold active:bg-slate-200 disabled:opacity-30 sm:h-20" disabled={!viimeHistoria} onClick={peruViimeisin}>
                <span className="text-lg leading-tight">PERU</span>
                {viimeHistoria && <span className="text-[11px] font-normal leading-tight text-slate-600">{viimeHistoria.nro}</span>}
              </button>
              <button type="button" className="h-14 rounded-lg border-2 border-amber-600 bg-amber-50 text-lg font-bold text-amber-900 sm:h-20" onClick={() => { setKorjaustila(true); setVahvistus(null); }}>Korjaa</button>
              <button type="button" className="h-14 rounded-lg bg-green-700 text-lg font-bold leading-tight text-white active:bg-green-900 sm:h-20" onClick={avaaVahvistus}>
                Kaikki hyväksyvät ✓
              </button>
            </div>
            )}
          </>
        ) : (
          <>
            {tapahtumaNapit && kohta && (
              <TapahtumaNapit hairioTeksti={vuorossaHairiot > 0 ? tayta(txt.hairioLaskuri, { n: vuorossaHairiot, raja: hairioRaja }) : txt.hairio} onHairio={kirjaaHairio}
                onVaroitus={() => setTuomio({ nro: kohta.nro, i: kohta.i })} onSulje={() => setTapahtumaNapit(false)} locale={locale} />
            )}
            <div className={`mb-1 flex h-6 touch-none items-center gap-2 text-sm ${kuittaus ? 'rounded bg-amber-100 px-1 text-amber-900' : ''}`} {...veto}>
              <span className="min-w-0 flex-1 truncate">
                {/* Vuorossa oleva näkyy korostettuna listassa; ampujan voi vaihtaa napauttamalla nimeä. */}
                {kuittaus || (kohta
                  ? ''
                  : kuittaamatta ? 'Hyväksykää aseman tulokset.' : seuraavaKesken !== null ? (compak ? 'Kierros valmis: siirtykää asema eteenpäin.' : 'Asema valmis.') : layoutTila ? 'Ryhmä valmis.' : 'Layout valmis.')}
              </span>
              {/* Häiriö ja varoitus piilossa: tilarivin pyyhkäisy ylös tai kahva tuo isot napit (ei vahinkopainalluksia). */}
              {kohta && <VetoKahva auki={tapahtumaNapit} onClick={() => setTapahtumaNapit((v) => !v)} locale={locale} />}
              {!kohta && seuraavaKesken !== null && (
                <button type="button" className="shrink-0 rounded bg-blue-800 px-2 text-xs leading-6 text-white" onClick={() => valitseAsema(seuraavaKesken)}>{compak ? 'Siirtykää: kierros' : 'Asema'} {asemat[seuraavaKesken].id} ›</button>
              )}
            </div>
            <div className="grid grid-cols-[1fr_2fr_2fr] gap-2">
              <button type="button" className="flex h-14 flex-col items-center justify-center rounded-lg border-2 border-slate-400 font-semibold active:bg-slate-200 disabled:opacity-30 sm:h-20" disabled={!viimeHistoria} onClick={peruViimeisin}>
                <span className="text-lg leading-tight">PERU</span>
                {viimeHistoria && <span className="text-[11px] font-normal leading-tight text-slate-600">{viimeHistoria.nro}</span>}
              </button>
              <button type="button" className="h-14 rounded-lg bg-red-700 text-2xl font-bold text-white active:bg-red-900 disabled:opacity-30 sm:h-20" disabled={!kohta} onClick={() => merkitseKohta('O')}>NOLLA</button>
              <button type="button" className="h-14 rounded-lg bg-green-700 text-2xl font-bold text-white active:bg-green-900 disabled:opacity-30 sm:h-20" disabled={!kohta} onClick={() => merkitseKohta('X')}>OSUMA</button>
            </div>
          </>
        )}
      </footer>
    </main>
  );
}

const korvausTieto = (haltija, kirjattu, taydennetty) => ({
  nimi: haltija?.nimi || '', otettu: haltija?.otettu || '', vapaa: Boolean(haltija?.vapaa), kirjattu: kirjattu || 0, taydennetty: taydennetty || 0
});

function Ilmoitus({ children, onOk }) {
  return (
    <div className="flex shrink-0 items-center gap-2 bg-amber-100 px-3 py-2 text-sm text-amber-900">
      <span className="min-w-0 flex-1">{children}</span>
      <button type="button" className="rounded border border-amber-700 px-2 py-1" onClick={onOk}>OK</button>
    </div>
  );
}

// tyyppi: 'varattu' (toinen puhelin kirjaa), 'korvattu' (ryhmä otettiin tältä) tai 'luovutettu' (tämä luovutti).
function RyhmanHaltija({ tyyppi, kohde, sana = SANAT.ryhma, haltija, korvattu, lahettamatta, onOta, onPaivita }) {
  const [viesti, setViesti] = useState('');
  const [odottaa, setOdottaa] = useState(false);
  const toinen = haltija && !haltija.vapaa && !haltija.oma ? `${haltija.nimi || 'toinen puhelin'}${haltija.otettu ? `, otettu ${haltija.otettu}` : ''}` : '';
  const ota = async () => {
    setOdottaa(true);
    setViesti('');
    const tulos = await onOta();
    setOdottaa(false);
    if (tulos.virhe) setViesti(tulos.virhe);
  };
  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-3 p-4">
      <KohdeMerkki kohde={kohde} />
      {tyyppi === 'varattu' && (
        <>
          <h2 className="text-lg font-bold text-amber-800">{sana.Nom}{sana === SANAT.layout ? 'ia' : 'ää'} kirjaa toinen puhelin</h2>
          <p>{sana.Nom}{sana === SANAT.layout ? 'in' : 'n'} tuloksia kirjaa {toinen || 'toinen puhelin'}. Yksi puhelin kirjaa {sana.part} kerrallaan.</p>
          <p className="text-sm">Jos se puhelin on vielä käytössä, valitse siinä ☰ › <b>Luovuta {sana.nom}</b> ja paina tässä <b>Yritä uudelleen</b>.
            Jos se on sammunut tai poissa, pyydä kilpailutoimistosta {kohde ? <>vaihto-PIN: <b>{kohde}</b>.</> : `${sana.gen} vaihto-PIN.`} Toinen puhelin lopettaa kirjauksen, ja
            sen lähettämättömät merkinnät täydentävät tämän puhelimen kortteja.</p>
        </>
      )}
      {tyyppi === 'korvattu' && (
        <>
          <h2 className="text-lg font-bold text-red-800">{sana.Nom}{sana === SANAT.layout ? 'ia' : 'ää'} kirjataan toisella puhelimella</h2>
          <p>{korvattu?.vapaa ? `${sana.Nom}${sana === SANAT.layout ? 'in' : 'n'} kirjaus on luovutettu.` : `${sana.Nom}${sana === SANAT.layout ? 'in' : 'n'} otti ${korvattu?.nimi || 'toinen puhelin'}${korvattu?.otettu ? ` (${korvattu.otettu})` : ''}.`}
            {korvattu?.taydennetty > 0 ? ` Tämän puhelimen merkinnät välitettiin sille (${korvattu.taydennetty} korttia).` : ''}
            {korvattu?.kirjattu > 0 ? ` ${korvattu.kirjattu} poikkeavaa korttia kirjattiin kilpailutoimiston lokiin.` : ''}</p>
          {lahettamatta > 0 && <p className="text-sm">{lahettamatta} korttia jäi tähän puhelimeen.</p>}
        </>
      )}
      {tyyppi === 'luovutettu' && (
        <>
          <h2 className="text-lg font-bold">{sana.Nom} luovutettu</h2>
          <p>Kaikki merkinnät on lähetetty. Seuraava puhelin skannaa {sana.qr} ja jatkaa.</p>
        </>
      )}
      {toinen ? <PinLomake onOta={onOta} kohde={kohde} painike={`Ota ${sana.nom} PIN-koodilla`} /> : (
        <>
          {viesti && <p className="text-sm text-red-700">{viesti}</p>}
          <button type="button" disabled={odottaa} className="rounded bg-blue-800 px-4 py-3 text-lg font-semibold text-white disabled:opacity-50" onClick={ota}>
            {odottaa ? 'Otetaan…' : tyyppi === 'varattu' ? 'Ota kirjaus tälle puhelimelle' : `Ota ${sana.nom} takaisin tälle puhelimelle`}
          </button>
        </>
      )}
      <button type="button" className="rounded border border-slate-400 px-4 py-2" onClick={onPaivita}>Yritä uudelleen</button>
    </section>
  );
}
