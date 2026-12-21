// api/kirjaus.js
// Mobiilikirjaus (Compak-ratalaite): GET ?toiminto=avaa antaa radan ampujajonon, tallennetut kortit ja haltijan,
// POST ?toiminto=tallenna kirjoittaa kortit kisan MOBIILI Rata N -välilehdelle ja lokin MOBIILI_LOKI-välilehdelle.
// Radalla on yksi haltijalaite kerrallaan (api/_lib/kirjausHaltija.js, MOBIILI_LAITTEET): POST ?toiminto=ota ottaa
// radan (vapaan suoraan, varatun siirtoavaimella tai kilpailutoimiston PIN-koodilla), POST ?toiminto=vapauta luovuttaa
// sen, POST ?toiminto=paperi siirtää radan paperikortteihin tai takaisin mobiiliin. Korvatun laitteen kortteja ei tallenneta: ne kirjataan lokiin ristiriitoina kilpailutoimistolle.
// Ryhmäkoodilla (Sporting / FITASC / ESP) samat toiminnot koskevat yhtä ryhmää: avaa antaa ryhmän ampujat, layoutit
// asemineen ja kortit, tallenna kirjoittaa MOBIILI Layout N -välilehdille vain ryhmän ampujien kortteja, ja haltija on
// MOBIILI_RYHMAT-välilehdellä. Varatun ryhmän saa toiselle puhelimelle kuten radan: luovutuksella tai kilpailutoimiston
// ryhmän PIN-koodilla (ScoringLib laskee sen sarakkeella "r<ryhmä>").
// Pääsy rata- tai ryhmäkoodilla (Authorization: Bearer <koodi>, api/_lib/kirjausAvain.js). Kirjoittaa erillisellä
// kirjuripalvelutilillä, joka on jaettu muokkaajaksi vain kisoihin, joissa mobiilikirjaus on käytössä.
// Google-kiintiö on 60 lukua ja 60 kirjoitusta minuutissa per tili, joten tallennus tekee yhden luvun
// (haltijarivi ja korttirivit) ja yhden kirjoituksen (kortit ja lokirivit samassa batchUpdate-kutsussa, eli joko molemmat tai ei kumpaakaan);
// välilehtien tunnukset pidetään muistissa.
// Suora tulos (KISANSPEKSIT MOBIILI_TULOKSET = SUORAAN, api/_lib/kirjausTulokset.js): valmiin kortin tulos menee samassa
// kirjoituksessa OSALLISTUJAT+TULOKSET-välilehden tyhjään tulossoluun. Silloin tallennus lukee lisäksi pääsivun soluina, mutta
// vain kun kortin valmis tulos muuttuu (tavallinen tallennus pysyy yhdessä luvussa).
// Kaikilta poistetut kiekot (KISANSPEKSIT POISTETUT_KIEKOT, src/kirjaus/poistetut.js): avaus kertoo ne laitteelle, ja
// tallennus merkitsee ne aloitetulla kortilla nollaksi (O) ja palauttaa muuttuneen kortin laitteelle (uudemmat, sama versio).
// Loki pitää laitteen lähettämät merkit (LÄHETETTY), joista ScoringLibin palautus saa nollatun osuman takaisin. Laite lähettää
// soveltamansa listan: kiekko, jonka toimisto on sen jälkeen palauttanut, saa taulukon merkin laitteen vanhan nollan tilalle.
const POISTO_HUOM = 'POISTETUT KIEKOT NOLLATTU';
const PALAUTUS_HUOM = 'PALAUTETUT KIEKOT TAULUKOSTA';
// Tallennettavat merkit: laitteen vanhentuneet poistonollat taulukon merkeiksi, sitten poistetut nollaksi. Palauttaa
// { merkit, huom } (huom tyhjä, kun laitteen merkit kelpasivat sellaisinaan).
function poistojenMerkit(lahetetyt, vanhat, poistetut, laitteen) {
  const palautetut = palautaTaulukosta(lahetetyt, vanhat, erotus(laitteen, poistetut));
  const merkit = taytaPoistetut(palautetut, poistetut);
  if (merkit === lahetetyt) return { merkit, huom: '' };
  return { merkit, huom: `${merkit !== palautetut ? POISTO_HUOM : PALAUTUS_HUOM}, LÄHETETTY ${lahetetyt}` };
}
import dotenv from 'dotenv';
dotenv.config();

import { torjuEiSallittuSheetId } from './_lib/sheetAllowlist.js';
import { googleStatus, googleViesti, haeKirjuriAsiakas, kirjurienMaara, onKiintioVirhe, onKirjuriMaaritetty } from './_lib/googleAuth.js';
import { luoKirjuriValitsin } from './_lib/kirjuriTilit.js';
import { kohdistaValilehdet, valilehtiAlue } from './_lib/sheetsData.js';
import { MAKS_SARAKE, tarkistaAvain } from './_lib/kirjausAvain.js';
import {
  AIKATAULU_VALILEHDET, KOHTEITA, KORTTI_OTSIKKO, LOKI_OTSIKKO, LOKI_VALILEHTI, MAKS_NRO, VIIMEINEN_SARAKE,
  aikaleima, kiekkoSarakkeidenLeveys, korttiRivi, kirjauksenNollaus, lisaaMyohaiset, lueKorttiRivi, nollauksenEste, mobiiliValilehti, onLaitetunnus, radanJono, solu, speksiArvo, taydenna,
  tarkistaTallennus
} from './_lib/kirjausData.js';
import {
  LAITTEET_OTSIKKO, LAITTEET_VALILEHTI, LINJA_SARAKE, MAKS_PIN_VIRHEET, PAPERI_SARAKE, RYHMAT_OTSIKKO, TAYDENNYS_SARAKE, haltijaAvain,
  haltijaRivi, julkinenHaltija, laitteenNimi, lisaaTaydennys, lueLaiteRivi, onHaltija, tarkistaLinja, vaihtoPin
} from './_lib/kirjausHaltija.js';
import {
  PAA_VALILEHTI, RYHMAT_VALILEHTI, ampujienRyhmat, asemaJako, layoutValilehti, layoutienRadat, layoutinRyhmat, lueLayoutit, lueRyhmaKorttiRivi,
  onkoRyhmaMerkit, ryhmaKoko, ryhmaKorttiOtsikko, ryhmaKorttiRivi, ryhmanAmpujat, ryhmanVuorot, tarkistaRyhmaTallennus
} from './_lib/kirjausRyhma.js';
import { hairioRaja, hairiotAsemittain } from '../src/kirjaus/tapahtumat.js';
import { erotus, palautaTaulukosta, radanPoistetut, taytaPoistetut } from '../src/kirjaus/poistetut.js';
import {
  asemaTulokset, kaavaSarakkeet, kompakTulos, muuttuvat, onSuoraan, paaSolut, paperiTulokset, suoraTulos, tulosSolut
} from './_lib/kirjausTulokset.js';
import { RATKO_OHJELMA, RATKO_VALILEHTI, ratkoLinja, ratkonJono, ratkonNimi, ratkoTulos, tulosSarakkeenNimi } from '../src/utils/ratkoJono.js';

// Ratkolinjan nimet pääsivulta (laitteen numerolla lisäys), jonon nimet ensin.
function ratkonNimet(tiedot, paaRivit) {
  const nimet = { ...lisaaMyohaiset({ ...tiedot, jono: [] }, paaRivit).nimet, ...tiedot.nimet };
  return { ...tiedot, nimet };
}

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const META_TTL_MS = 5 * 60 * 1000;
const metaMuisti = new Map();

function laheta(res, status, body) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json(body);
}


function lahetaGoogleVirhe(res, error, vaihe) {
  const status = googleStatus(error);
  if (onKiintioVirhe(error)) return laheta(res, 503, { error: 'Palvelu on ruuhkautunut, yritä hetken päästä' });
  if (vaihe === 'meta' && (status === 403 || status === 404)) {
    return laheta(res, 403, { error: 'Mobiilikirjaus ei ole käytössä tässä kisassa (taulukkoa ei ole jaettu kirjaajalle)' });
  }
  if (status === 403) return laheta(res, 403, { error: 'Taulukko esti kirjoituksen (suojattu alue tai kirjaajalla ei ole muokkausoikeutta)' });
  console.error('[KIRJAUS] Google-virhe:', status, googleViesti(error).slice(0, 500));
  return laheta(res, 502, { error: 'Taulukkoa ei saatu luettua tai kirjoitettua' });
}

function bearer(req) {
  const otsikko = String(req.headers?.authorization || '');
  return otsikko.toLowerCase().startsWith('bearer ') ? otsikko.slice(7).trim() : '';
}

// Taulukon nimi ja välilehdet [{ nimi, id, sarakkeita }], muistissa META_TTL_MS (välilehtiä vain lisätään).
async function metatiedot(request, sheetId, { tuore = false } = {}) {
  const muistissa = metaMuisti.get(sheetId);
  if (!tuore && muistissa && Date.now() - muistissa.aika < META_TTL_MS) return muistissa.arvo;
  let res;
  try {
    res = await request({ url: `${SHEETS}/${sheetId}?fields=properties(title),sheets(properties(title,sheetId,gridProperties(columnCount)))` });
  } catch (error) {
    error.kirjausVaihe = 'meta';
    throw error;
  }
  const arvo = {
    otsikko: res.data.properties?.title || '',
    valilehdet: (res.data.sheets || []).map((s) => ({
      nimi: s.properties?.title, id: s.properties?.sheetId, sarakkeita: s.properties?.gridProperties?.columnCount
    })).filter((v) => v.nimi)
  };
  metaMuisti.set(sheetId, { arvo, aika: Date.now() });
  return arvo;
}

function etsiValilehti(meta, nimi) {
  const osuma = kohdistaValilehdet([nimi], meta.valilehdet.map((v) => v.nimi)).loydetyt[0];
  return osuma ? meta.valilehdet.find((v) => v.nimi === osuma.todellinen) : null;
}

async function batchGet(request, sheetId, alueet, valueRenderOption) {
  if (alueet.length === 0) return [];
  const params = new URLSearchParams();
  alueet.forEach((alue) => params.append('ranges', alue));
  params.append('valueRenderOption', valueRenderOption);
  const res = await request({ url: `${SHEETS}/${sheetId}/values:batchGet?${params.toString()}` });
  return (res.data.valueRanges || []).map((v) => v.values || []);
}

const batchUpdate = (request, sheetId, requests) => request({
  url: `${SHEETS}/${sheetId}:batchUpdate`,
  method: 'POST',
  data: { requests }
});

const riviSoluiksi = (rivi) => ({ values: rivi.map(solu) });
const solut = (tab, rivi, sarake, arvot) => ({ updateCells: {
  start: { sheetId: tab.id, rowIndex: rivi, columnIndex: sarake }, rows: [riviSoluiksi(arvot)], fields: 'userEnteredValue'
} });
// Haltijarivin alue; välilehti ennen uusimpia sarakkeita (TÄYDENNYKSET, PAPERILLA) luetaan omaan leveyteensä asti (alue yli
// ruudukon on virhe), ja kirjoittavat toiminnot leventävät sen ensin (varmista).
const laiteLeveys = (tab) => Math.min(LAITTEET_OTSIKKO.length, Number.isInteger(tab.sarakkeita) && tab.sarakkeita > 0 ? tab.sarakkeita : LAITTEET_OTSIKKO.length);
const laiteAlue = (tab, sarake) => `${valilehtiAlue(tab.nimi)}!A${sarake + 1}:${String.fromCharCode(64 + laiteLeveys(tab))}${sarake + 1}`;
const salaisuus = () => process.env.KIRJAUS_SALAISUUS;

async function avaa(request, { sheetId, sarake, voimassaAsti }, { laite, haltija, paperi }, res) {
  // Aina tuoreet välilehdet: toisen palvelinilmentymän muisti ei tiedä toisen laitteen luomasta tai
  // poistetusta MOBIILI-välilehdestä, ja vaihtolaite saisi tyhjät kortit (tai luku kaatuisi).
  const meta = await metatiedot(request, sheetId, { tuore: true });
  const nimet = meta.valilehdet.map((v) => v.nimi);
  // Ratkolinjan jono on RATKOAIKATAULU-välilehdellä (src/utils/ratkoJono.js), muuten radan aikataulussa.
  const linja = ratkoLinja(sarake);
  const kohteet = kohdistaValilehdet([...(linja ? [RATKO_VALILEHTI] : AIKATAULU_VALILEHDET), 'KISANSPEKSIT'], nimet).loydetyt;
  const mobiili = etsiValilehti(meta, mobiiliValilehti(sarake));
  const laitteet = etsiValilehti(meta, LAITTEET_VALILEHTI);
  const paa = etsiValilehti(meta, PAA_VALILEHTI);

  // Korttirivit muotoilemattomina: 13-numeroinen VERSIO ei saa tulla tieteellisenä merkintänä.
  const omatAlueet = [
    mobiili ? `${valilehtiAlue(mobiili.nimi)}!A2:${VIIMEINEN_SARAKE}${MAKS_NRO + 1}` : null,
    laitteet ? laiteAlue(laitteet, sarake) : null
  ];
  // Pääsivun numerot ja nimet (myöhään ilmoittautuneet, lisaaMyohaiset): sama luku kuin aikataulut.
  // Alue ei saa ylittää välilehden leveyttä (koko luku kaatuisi): enintään J tai välilehden viimeinen sarake.
  const paaLeveys = Math.min(10, Number.isInteger(paa?.sarakkeita) && paa.sarakkeita > 0 ? paa.sarakkeita : 10);
  const paaAlue = paa ? [`${valilehtiAlue(paa.nimi)}!A1:${String.fromCharCode(64 + paaLeveys)}`] : [];
  const [kaikkiArvot, omat] = await Promise.all([
    batchGet(request, sheetId, [...kohteet.map((k) => valilehtiAlue(k.todellinen)), ...paaAlue], 'FORMATTED_VALUE'),
    batchGet(request, sheetId, omatAlueet.filter(Boolean), 'UNFORMATTED_VALUE')
  ]);
  const arvot = kaikkiArvot.slice(0, kohteet.length);
  const paaRivit = paa ? kaikkiArvot[kohteet.length] || [] : [];
  const [korttiRivit, laiteRivit] = omatAlueet.map((alue) => (alue ? omat[omatAlueet.filter(Boolean).indexOf(alue)] : []));

  const speksit = arvot[kohteet.findIndex((k) => k.pyydetty === 'KISANSPEKSIT')] || [];
  const aikataulut = kohteet
    .map((k, i) => ({ nimi: k.todellinen, rivit: arvot[i], pyydetty: k.pyydetty }))
    .filter((k) => k.pyydetty !== 'KISANSPEKSIT');
  const ratojaPaivassa = Number.parseInt(speksiArvo(speksit, 'LAYOUT/PÄIVÄ'), 10) || 0;
  const kortit = (korttiRivit || []).map(lueKorttiRivi).filter((k) => k && k.versio > 0);
  // PERUTTU pääsivulla poistaa ampujan jonosta, paitsi jos hänellä on jo merkintöjä tällä radalla (peruutus voi olla virhe;
  // kesken jättänyt merkitään laitteella keskeyttäneeksi).
  const aloittaneet = new Set(kortit.filter((k) => /[XO]/.test(k.merkit || '')).map((k) => k.nro));
  // Ratkoon ei tule myöhään ilmoittautuneita: pääsivulta vain nimet (laitteen numerolla lisäys).
  const tiedot = linja
    ? ratkonNimet(ratkonJono(aikataulut[0]?.rivit, linja), paaRivit)
    : lisaaMyohaiset(radanJono({ aikataulut, sarake, ratojaPaivassa }), paaRivit, { aloittaneet });
  const rivi = lueLaiteRivi((laiteRivit || [])[0]);
  const julkinen = julkinenHaltija(rivi, laite);

  // Paperikortilta kirjoitetut tulokset (laite ohittaa ne linjalla, kun rata jatkuu paperin jälkeen mobiilina). Pääsivu
  // luetaan vain, kun rata on ollut paperilla (PAPERILLA, linjan paperiValmiit) tai laite pyytää (palasi paperilta, otti
  // radan PIN-koodilla). null = ei luettu tai luku epäonnistui: laite pitää aiemmat.
  let paperiTuloksetArvo = null;
  if (paa && (paperi || rivi.paperilla || rivi.linja?.paperiValmiit?.length > 0)) {
    try {
      const nimet = new Map((korttiRivit || []).filter(Array.isArray).map((r) => [Number.parseInt(r[0], 10), String(r[1] ?? '')]));
      const paaTiedot = await paaSoluina(request, sheetId, paa);
      paperiTuloksetArvo = paperiTulokset(paaTiedot.tiedot, sarake, kortit.map((k) => ({ ...k, nimi: nimet.get(k.nro) })));
    } catch (error) {
      console.warn('[KIRJAUS] Paperitulosten luku epäonnistui:', String(googleViesti(error) || error?.message).slice(0, 200));
    }
  }

  return laheta(res, 200, {
    // Kilpailutoimiston viimeisin nollaus: laite, joka ei ole nähnyt sitä, poistaa paikalliset tietonsa (src/kirjaus/nollaus.js).
    nollattu: kirjauksenNollaus(speksit),
    kisa: meta.otsikko,
    sarake,
    rataNimi: linja ? ratkonNimi(linja) : speksiArvo(speksit, `RATA${sarake}_NIMI`),
    // Radan ammuntaohjelma, sama kaikilla asemilla: SSSD, SDD tai SSSSS (laite jäsentää; puuttuessa asetetaan laitteella).
    // Ratko: KISANSPEKSIT RATKO_OHJELMA, oletus virallinen SDD.
    ohjelma: linja ? (speksiArvo(speksit, 'RATKO_OHJELMA') || RATKO_OHJELMA) : speksiArvo(speksit, `RATA${sarake}_OHJELMA`),
    // Kaikilta poistetut kiekot kortin indekseinä (POISTETUT_KIEKOT): laite merkitsee ne nollaksi ja ohittaa ne.
    poistetut: radanPoistetut(speksiArvo(speksit, 'POISTETUT_KIEKOT'), sarake, KOHTEITA),
    aikataulu: tiedot.aikataulu,
    kaista: tiedot.kaista,
    kohteita: KOHTEITA,
    jono: tiedot.jono,
    nimet: tiedot.nimet,
    kortit: kortit.map(({ nro, merkit, versio, tapahtumat }) => ({ nro, merkit, versio, ...(tapahtumat ? { tapahtumat } : {}) })),
    // Sallitut toimintahäiriöt per kortti (KISANSPEKSIT TOIMINTAHAIRIOT, Compakissa oletus 1).
    hairioRaja: hairioRaja(speksiArvo(speksit, 'TOIMINTAHAIRIOT'), 'COMPAK'),
    // Radan haltija: oma = tämän laitteen haltija-avain on voimassa (sama laite ilman avainta saa sen otolla).
    haltija: { ...julkinen, oma: julkinen.oma && onHaltija(haltija, rivi, { sheetId, sarake, laite }, salaisuus()) },
    linja: rivi.linja,
    // Korvattujen laitteiden merkinnät: haltija täyttää niillä korttiensa tyhjät kiekot (src/kirjaus/haltija.js).
    taydennykset: rivi.taydennykset,
    // Rata jatkuu paperikorteilla (aika) tai '' ja paperilta kirjoitetut tulokset { nro: tulos } keskeneräisille korteille.
    paperilla: rivi.paperilla,
    paperiTulokset: paperiTuloksetArvo,
    voimassaAsti
  });
}

// Pääsivun solut (syöte ja laskettu arvo) yhdellä spreadsheets.get-kutsulla: { rivit, tiedot } (paaSolut).
async function paaSoluina(request, sheetId, paa) {
  const params = new URLSearchParams({ ranges: valilehtiAlue(paa.nimi), fields: 'sheets(data(rowData(values(userEnteredValue,effectiveValue))))' });
  const res = await request({ url: `${SHEETS}/${sheetId}?${params.toString()}` });
  return paaSolut(res.data?.sheets?.[0]?.data?.[0]?.rowData);
}

const onJoOlemassa = (error) => googleStatus(error) === 400 && /already exists/i.test(googleViesti(error));
const onPuuttuvaValilehti = (error) => googleStatus(error) === 400 && /no grid with id|unable to parse range/i.test(googleViesti(error));
const uusiId = () => 100000000 + Math.floor(Math.random() * 1900000000);

// Luo puuttuvat MOBIILI-välilehdet otsikkoriveineen yhdellä kutsulla (välilehti ja otsikko syntyvät yhdessä).
// Kaksi laitetta voi yrittää samaan aikaan: silloin toinen saa "already exists" ja lukee välilehdet uudelleen.
// tarvittavat: [{ nimi, otsikko, rivit }]. Liian kapea olemassa oleva välilehti (loki ennen HUOM-saraketta, laitteet
// ennen TÄYDENNYKSET-saraketta, layoutin kortit kiekkomäärän kasvettua) levennetään ja sen otsikko kirjoitetaan uudelleen.
// Korttivälilehtien kiekkosarakkeet kavennetaan (KIEKKO_LEVEYS) luotaessa ja levennettäessä; muuten käyttäjän leveydet jäävät.
// Palauttaa tuoreet metatiedot.
async function varmista(request, sheetId, tarvittavat) {
  let meta = await metatiedot(request, sheetId);
  const puuttuvat = tarvittavat.filter((t) => !etsiValilehti(meta, t.nimi));
  const kapeat = tarvittavat
    .map((t) => ({ tab: etsiValilehti(meta, t.nimi), otsikko: t.otsikko }))
    .filter(({ tab, otsikko }) => tab && Number.isInteger(tab.sarakkeita) && tab.sarakkeita < otsikko.length);
  if (kapeat.length > 0) {
    await batchUpdate(request, sheetId, kapeat.flatMap(({ tab, otsikko }) => [
      { appendDimension: { sheetId: tab.id, dimension: 'COLUMNS', length: otsikko.length - tab.sarakkeita } },
      solut(tab, 0, 0, otsikko),
      ...kiekkoSarakkeidenLeveys(tab.id, otsikko)
    ]));
    if (puuttuvat.length === 0) meta = await metatiedot(request, sheetId, { tuore: true });
  }
  if (puuttuvat.length > 0) {
    // Yksi välilehti kerrallaan: jos toinen laite ehti luoda toisen (esim. yhteisen lokin), tämä ei kaada omaa.
    for (const t of puuttuvat) {
      const id = uusiId();
      try {
        await batchUpdate(request, sheetId, [
          { addSheet: { properties: { sheetId: id, title: t.nimi, gridProperties: { rowCount: t.rivit, columnCount: t.otsikko.length, frozenRowCount: 1 } } } },
          { updateCells: { start: { sheetId: id, rowIndex: 0, columnIndex: 0 }, rows: [riviSoluiksi(t.otsikko)], fields: 'userEnteredValue' } },
          ...kiekkoSarakkeidenLeveys(id, t.otsikko)
        ]);
      } catch (error) {
        if (!onJoOlemassa(error)) throw error;
      }
    }
    meta = await metatiedot(request, sheetId, { tuore: true });
  }
  return meta;
}

const lokiTarve = { nimi: LOKI_VALILEHTI, otsikko: LOKI_OTSIKKO, rivit: 1000 };
const haltijaTarve = (kohde) => ({ nimi: kohde.tab, otsikko: kohde.otsikko, rivit: MAKS_NRO + 1 });

async function varmistaValilehdet(request, sheetId, sarake) {
  const meta = await varmista(request, sheetId, [
    { nimi: mobiiliValilehti(sarake), otsikko: KORTTI_OTSIKKO, rivit: MAKS_NRO + 1 },
    lokiTarve,
    haltijaTarve(radanKohde({ sheetId, sarake }))
  ]);
  return {
    meta,
    kortit: etsiValilehti(meta, mobiiliValilehti(sarake)),
    loki: etsiValilehti(meta, LOKI_VALILEHTI),
    laitteet: etsiValilehti(meta, LAITTEET_VALILEHTI)
  };
}

// Haltijarivin paikka: Compak-rata MOBIILI_LAITTEET-välilehdellä (rivi = rata + 1) tai ryhmä MOBIILI_RYHMAT-välilehdellä
// (rivi = ryhmä + 1). tunnus menee haltija-avaimen allekirjoitukseen, joten radan avain ei kelpaa samannumeroiselle ryhmälle.
function radanKohde({ sheetId, sarake }) {
  return { tab: LAITTEET_VALILEHTI, otsikko: LAITTEET_OTSIKKO, rivi: sarake, tunnus: sarake, ryhma: false, jono: `${sheetId}:${sarake}` };
}
function ryhmanKohde({ sheetId, ryhma }) {
  return { tab: RYHMAT_VALILEHTI, otsikko: RYHMAT_OTSIKKO, rivi: ryhma, tunnus: `r${ryhma}`, ryhma: true, jono: `${sheetId}:r${ryhma}` };
}
// Compak ryhmittäin: layoutin puhelin on radan rivillä (sama PIN kuin radalla), mutta kortit ovat MOBIILI Layout N
// -välilehdellä ryhmäkorttien muodossa (ei MOBIILI Rata N -välilehteä), ja täydennykset ovat avaimella "<layout>:<nro>".
function layoutinKohde({ sheetId, sarake }) {
  return { ...radanKohde({ sheetId, sarake }), layoutRyhmat: true };
}
const kohdeOf = (avain) => (avain.ryhma !== undefined ? ryhmanKohde(avain) : avain.ryhmittain ? layoutinKohde(avain) : radanKohde(avain));
// Kohteen nimi lokiin ja virheisiin.
const kortitonKohde = (kohde) => kohde.ryhma || kohde.layoutRyhmat;
const kohteenNimi = (kohde) => (kohde.ryhma ? 'RYHMÄ' : kohde.layoutRyhmat ? 'LAYOUT' : 'RATA');
const eiEnaaHaltija = (kohde) => (kohde.ryhma ? 'Tämä puhelin ei enää kirjaa ryhmää'
  : kohde.layoutRyhmat ? 'Tämä puhelin ei enää kirjaa layoutia' : 'Tämä laite ei ole enää radan laite');

// Korvatun laitteen kortit (haltija vaihtui, esim. akku loppui ja rata otettiin PIN-koodilla). Radan kortteja
// kirjoittaa vain haltija, joten korvattu laite ei kirjoita niitä: merkinnät, joiden kiekot ovat taulukossa vielä
// tyhjiä, välitetään haltijalle (MOBIILI_LAITTEET, TÄYDENNYKSET), ja haltija täyttää niillä omat tyhjät kiekkonsa.
// Taulukosta poikkeavat merkinnät kirjataan lokiin kilpailutoimiston tarkistettaviksi.
// Palauttaa { taydennykset, lokirivit, taydennetyt, eroavat }.
function korvatunKortit(sarake, laite, kortit, tallessa, taydennykset, aika) {
  const lokirivit = [];
  let uudet = taydennykset;
  let taydennetyt = 0;
  let eroavat = 0;
  kortit.forEach((kortti, i) => {
    const vanha = lueKorttiRivi((tallessa[i] || [])[0]);
    const t = taydenna(vanha?.merkit || '-'.repeat(KOHTEITA), kortti.merkit);
    const tapEri = korvatunTapahtumat(vanha, kortti);
    if (t.taytetty === 0 && t.eri === 0 && !tapEri) return;
    if (t.taytetty > 0) {
      uudet = lisaaTaydennys(uudet, kortti.nro, kortti.merkit);
      taydennetyt++;
    }
    if (t.eri > 0) eroavat++;
    const huom = [
      t.taytetty > 0 ? 'KORVATTU LAITE: VÄLITETTY RADAN LAITTEELLE' : 'KORVATTU LAITE',
      t.eri > 0 ? `${t.eri} ERI MERKINTÄÄ, TAULUKON MERKINTÄ JÄI` : '',
      tapEri
    ].filter(Boolean).join(', ');
    lokirivit.push([aika, sarake, kortti.nro, laite, kortti.versio, vanha?.merkit || '', kortti.merkit, huom]);
  });
  return { taydennykset: uudet, lokirivit, taydennetyt, eroavat };
}

// Korvatun laitteen tapahtumat (häiriöt ja varoitukset), jotka poikkeavat taulukosta: niitä ei välitetä
// haltijalle (merkinnät täydennetään vain tyhjiin kiekkoihin), vaan ne kirjataan lokiin toimiston tarkistettaviksi.
function korvatunTapahtumat(vanha, kortti) {
  if (kortti.tapahtumat === undefined || kortti.tapahtumat === (vanha?.tapahtumat || '')) return '';
  return `TAPAHTUMAT EI TALLENNETTU, TARKISTA: ${kortti.tapahtumat || '(ei tapahtumia)'}`;
}

// Korvatun laitteen tallennus jonossa (TÄYDENNYKSET luetaan ja kirjoitetaan saman radan muista tallennuksista erikseen).
async function korvatunTallennus(request, { sheetId, sarake }, tabit, laite, kortit, tallessa, aika) {
  const [laiteRivit] = await batchGet(request, sheetId, [laiteAlue(tabit.laitteet, sarake)], 'UNFORMATTED_VALUE');
  const rivi = lueLaiteRivi((laiteRivit || [])[0]);
  const korvattu = korvatunKortit(sarake, laite, kortit, tallessa, rivi.taydennykset, aika);
  if (korvattu.lokirivit.length > 0) {
    await batchUpdate(request, sheetId, [
      ...(korvattu.taydennetyt > 0 ? [solut(tabit.laitteet, sarake, TAYDENNYS_SARAKE, [JSON.stringify(korvattu.taydennykset)])] : []),
      { appendCells: { sheetId: tabit.loki.id, rows: korvattu.lokirivit.map(riviSoluiksi), fields: 'userEnteredValue' } }
    ]);
  }
  return { status: 409, body: {
    error: rivi.laite ? 'Rata on siirretty toiselle laitteelle' : 'Rata on luovutettu',
    korvattu: true,
    taydennetty: korvattu.taydennetyt,
    kirjattu: korvattu.eroavat,
    haltija: julkinenHaltija(rivi, laite)
  } };
}

async function tallennaKerran(request, { sheetId, sarake }, { laite, haltija, nollaus, kortit, linja, poistetut: laitteenPoistetut = [] }) {
  const tabit = await varmistaValilehdet(request, sheetId, sarake);
  const korttiAlue = (nro) => `${valilehtiAlue(tabit.kortit.nimi)}!A${nro + 1}:${VIIMEINEN_SARAKE}${nro + 1}`;
  const speksiTab = perusValilehdet(tabit.meta).speksit;
  const [laiteRivit, ...luetut] = await batchGet(request, sheetId,
    [laiteAlue(tabit.laitteet, sarake), ...kortit.map((k) => korttiAlue(k.nro)), ...(speksiTab ? [valilehtiAlue(speksiTab)] : [])],
    'UNFORMATTED_VALUE');
  const tallessa = luetut.slice(0, kortit.length);
  const speksit = luetut[kortit.length] || [];
  const rivi = lueLaiteRivi((laiteRivit || [])[0]);
  const aika = aikaleima();

  // Kilpailutoimisto on nollannut kirjauksen: laitteen vanhoja kortteja ei kirjoiteta eikä anneta haltijalle.
  const este = nollauksenEste(speksit, nollaus);
  if (este) return este;
  if (!haltija) {
    // Vaiheen 3 sovellus (ei haltija-avainta): ei kirjoiteta eikä lokiteta; uusi versio latautuu sivun päivityksellä.
    return { status: 409, body: { error: 'Päivitä sivu: kirjauksen uusi versio', paivita: true } };
  }
  if (!onHaltija(haltija, rivi, { sheetId, sarake, laite }, salaisuus())) {
    return radanJonossa(`${sheetId}:${sarake}`,
      () => korvatunTallennus(request, { sheetId, sarake }, tabit, laite, kortit, tallessa, aika));
  }

  const tallennetut = [];
  const uudemmat = [];
  const requests = [];
  const kirjattavat = [];
  const poistetut = radanPoistetut(speksiArvo(speksit, 'POISTETUT_KIEKOT'), sarake, KOHTEITA);
  const pakotetut = new Map();
  kortit.forEach((kortti, i) => {
    const vanha = lueKorttiRivi((tallessa[i] || [])[0]);
    // Sovellus ennen tapahtumia ei lähetä niitä: taulukon tapahtumat säilyvät.
    if (kortti.tapahtumat === undefined) kortti.tapahtumat = vanha?.tapahtumat || '';
    // Poistetut kiekot nollaksi (ja palautetut taulukosta): laite saa muuttuneen kortin takaisin samalla versiolla.
    const korjaus = poistojenMerkit(kortti.merkit, vanha?.merkit, poistetut, laitteenPoistetut);
    kortti.merkit = korjaus.merkit;
    const pakotettu = Boolean(korjaus.huom);
    const palauta = (k) => uudemmat.push({
      nro: kortti.nro, merkit: k.merkit, versio: k.versio, ...(k.tapahtumat ? { tapahtumat: k.tapahtumat } : {}), muuLaite: false, aika: k.aika
    });
    if (vanha && vanha.versio >= kortti.versio) {
      // Sama versio on jo tallessa (uudelleenlähetys) tai taulukossa on uudempi: ei kirjoiteta.
      if (vanha.versio === kortti.versio && vanha.merkit === kortti.merkit && vanha.tapahtumat === kortti.tapahtumat) {
        tallennetut.push(kortti.nro);
        if (pakotettu) palauta(vanha);
      // Toisen laitteen tunnusta ei palauteta (sillä ja ratakoodilla saisi radan); vain tieto, että se oli toinen.
      } else {
        uudemmat.push({
          nro: kortti.nro, merkit: vanha.merkit, versio: vanha.versio, ...(vanha.tapahtumat ? { tapahtumat: vanha.tapahtumat } : {}),
          muuLaite: vanha.laite !== laite, aika: vanha.aika
        });
      }
      return;
    }
    requests.push(solut(tabit.kortit, kortti.nro, 0, korttiRivi({ ...kortti, laite, aika })));
    kirjattavat.push({ kortti, vanha });
    tallennetut.push(kortti.nro);
    if (pakotettu) {
      pakotetut.set(kortti.nro, korjaus.huom);
      palauta({ ...kortti, aika });
    }
  });

  // Linjan tila haltijariville: uusi laite jatkaa samoista lisäyksistä, ohituksista, tauoista ja keskeytyksistä.
  if (linja) requests.push(solut(tabit.laitteet, sarake, LINJA_SARAKE, [JSON.stringify(linja), aika]));
  const tulokset = onSuoraan(speksit)
    ? await suoratTulokset(request, sheetId, tabit.meta, kirjattavat.map(({ kortti, vanha }) => ({
      avain: kortti.nro, nro: kortti.nro, nimi: kortti.nimi, sarake,
      // Sudden death (ratkolinja 2): osumat siihen asti kuin ammuttu; muuten valmis 25 kiekon kortti.
      vanha: ratkoTulos(sarake, vanha?.merkit, kompakTulos), uusi: ratkoTulos(sarake, kortti.merkit, kompakTulos)
    })))
    : eiTuloksia();
  const lokirivit = (huomio) => kirjattavat.map(({ kortti, vanha }) => [aika, sarake, kortti.nro, laite, kortti.versio,
    vanha?.merkit || '', kortti.merkit,
    [...tapahtumaHuomio(vanha, kortti), ...(pakotetut.has(kortti.nro) ? [pakotetut.get(kortti.nro)] : []), ...huomio(kortti.nro)].join(', ')]);
  await kirjoitaTuloksin(request, sheetId, tabit.loki, requests, tulokset, lokirivit);
  const taydennykset = Object.keys(rivi.taydennykset).length > 0 ? { taydennykset: rivi.taydennykset } : {};
  // paperilla: kilpailutoimisto on voinut siirtää radan paperille; laite näkee sen seuraavassa tallennuksessa tai tarkistuksessa.
  // poistetut: kilpailutoimisto on voinut poistaa kiekon kaikilta (tai palauttaa sen) kesken kisan.
  return { status: 200, body: { tallennetut, uudemmat, paperilla: rivi.paperilla, poistetut, ...taydennykset } };
}

// --- Ryhmäpuhelin (Sporting / FITASC / ESP) ---

// Kortin rivi ilman tietoa layoutin leveydestä: riittävän leveä alue kaikille layouteille (8 + asemat + 200 kiekkoa + KUITATUT).
const RYHMA_RIVIN_LOPPU = 'JZ';
const ryhmaKorttiAlue = (nimi, nro) => `${valilehtiAlue(nimi)}!A${nro + 1}:${RYHMA_RIVIN_LOPPU}${nro + 1}`;
const ryhmanTunnus = (k) => `${k.layout}:${k.nro}`;

// Ryhmän perustiedot pääsivun ja KISANSPEKSIT-välilehden arvoista: { layoutit, ampujat } tai { virhe }.
function ryhmanTiedot(paaRivit, speksit, ryhma, valinnat) {
  const { layoutit, virhe } = lueLayoutit(speksit);
  if (virhe) return { virhe };
  return { layoutit, ampujat: ryhmanAmpujat(paaRivit, ryhma, ryhmaKoko(speksit), valinnat) };
}

function perusValilehdet(meta) {
  const nimet = meta.valilehdet.map((v) => v.nimi);
  const [paa, speksit] = kohdistaValilehdet([PAA_VALILEHTI, 'KISANSPEKSIT'], nimet).loydetyt
    .reduce((acc, k) => {
      acc[k.pyydetty === PAA_VALILEHTI ? 0 : 1] = k.todellinen;
      return acc;
    }, [null, null]);
  return { paa, speksit };
}

const puuttuvaPerus = ({ paa, speksit }) => (!paa ? `Välilehteä ${PAA_VALILEHTI} ei löydy` : !speksit ? 'Välilehteä KISANSPEKSIT ei löydy' : '');

async function avaaRyhma(request, { sheetId, ryhma, voimassaAsti }, { laite, haltija }, res) {
  const kohde = ryhmanKohde({ sheetId, ryhma });
  const meta = await metatiedot(request, sheetId, { tuore: true });
  const perus = perusValilehdet(meta);
  if (puuttuvaPerus(perus)) return laheta(res, 409, { error: puuttuvaPerus(perus) });
  // Ryhmäaikataulu voi olla millä tahansa Aikataulu-alkuisella välilehdellä (Aikataulu, Aikataulu La, Aikataulut ...).
  const aikataulut = meta.valilehdet.map((v) => v.nimi).filter((nimi) => /^\s*aikataulu/i.test(nimi));
  const layoutTabit = meta.valilehdet.filter((v) => /^MOBIILI Layout \d+$/i.test(v.nimi.trim()));
  const haltijaTab = etsiValilehti(meta, kohde.tab);

  // Ensin pääsivu, asetukset ja aikataulut muotoiltuina, sitten vain ryhmän ampujien korttirivit ja haltijarivi
  // muotoilemattomina (13-numeroinen VERSIO; rivi = NRO + 1).
  const [paaRivit, speksit, ...aikatauluRivit] = await batchGet(request, sheetId,
    [perus.paa, perus.speksit, ...aikataulut].map(valilehtiAlue), 'FORMATTED_VALUE');
  // Perututkin luetaan: ampuja, jolla on jo merkintöjä, jää ryhmään (alla).
  const tiedot = ryhmanTiedot(paaRivit, speksit, ryhma, { perututMukana: true });
  if (tiedot.virhe) return laheta(res, 409, { error: tiedot.virhe });
  const { layoutit, ampujat } = tiedot;
  const vuorot = ryhmanVuorot(aikataulut.map((nimi, i) => ({ nimi, rivit: aikatauluRivit[i] })), layoutit, ryhma);

  const luettavat = [];
  for (const tab of layoutTabit) {
    const layout = layoutit.find((l) => layoutValilehti(l.nro).toLowerCase() === tab.nimi.trim().toLowerCase());
    if (layout) for (const a of ampujat) luettavat.push({ layout, alue: ryhmaKorttiAlue(tab.nimi, a.nro) });
  }
  const omat = await batchGet(request, sheetId,
    [...luettavat.map((l) => l.alue), ...(haltijaTab ? [laiteAlue(haltijaTab, kohde.rivi)] : [])], 'UNFORMATTED_VALUE');
  const kortit = [];
  luettavat.forEach(({ layout }, i) => {
    const k = lueRyhmaKorttiRivi((omat[i] || [])[0], layout);
    if (k && k.versio > 0) {
      kortit.push({
        layout: layout.nro, nro: k.nro, merkit: k.merkit, versio: k.versio, kuitatut: k.kuitatut, hyvaksytty: Boolean(k.hyvaksytty),
        ...(k.tapahtumat ? { tapahtumat: k.tapahtumat } : {})
      });
    }
  });
  const rivi = lueLaiteRivi(haltijaTab ? (omat[luettavat.length] || [])[0] : null, { ryhma: true });
  const julkinen = julkinenHaltija(rivi, laite);
  // Peruttu (PERUTTU pääsivulla) pois ryhmästä, paitsi jos hänellä on jo merkintöjä.
  const merkinneet = new Set(kortit.filter((k) => /[XO]/.test(k.merkit || '')).map((k) => k.nro));
  const naytettavat = ampujat.filter((a) => !a.peruttu || merkinneet.has(a.nro)).map(({ nro, nimi }) => ({ nro, nimi }));

  return laheta(res, 200, {
    // Kilpailutoimiston viimeisin nollaus: laite, joka ei ole nähnyt sitä, poistaa paikalliset tietonsa (src/kirjaus/nollaus.js).
    nollattu: kirjauksenNollaus(speksit),
    kisa: meta.otsikko,
    ryhma,
    ampujat: naytettavat,
    layoutit: layoutit.map((l) => ({ ...l, ...(vuorot[l.nro] || {}) })),
    kortit,
    hairioRaja: hairioRaja(speksiArvo(speksit, 'TOIMINTAHAIRIOT'), speksiArvo(speksit, 'KILPAILUTYYPPI')),
    // English Sporting: raja koskee asemaa, muut lajit koko layoutin korttia.
    hairioYksikko: hairiotAsemittain(speksiArvo(speksit, 'KILPAILUTYYPPI')) ? 'ASEMA' : 'KORTTI',
    haltija: { ...julkinen, oma: julkinen.oma && onHaltija(haltija, rivi, { sheetId, sarake: kohde.tunnus, laite }, salaisuus()) },
    taydennykset: rivi.taydennykset,
    paperilla: rivi.paperilla,
    voimassaAsti
  });
}

// Compak ryhmittäin, layoutin puhelin: layoutin ryhmät aikataulun järjestyksessä ampujineen, layoutin kaikki kortit,
// layoutin haltija ja kisan muiden layoutien tila (vapaa, tämä puhelin tai toisen puhelimen nimi; paperilla), jotta
// puhelin voi jatkaa seuraavalle vapaalle layoutille (yksi rata, jolla ammutaan useampi layout peräkkäin).
async function avaaLayout(request, { sheetId, sarake, voimassaAsti }, { laite, haltija }, res) {
  const kohde = layoutinKohde({ sheetId, sarake });
  const meta = await metatiedot(request, sheetId, { tuore: true });
  const perus = perusValilehdet(meta);
  if (puuttuvaPerus(perus)) return laheta(res, 409, { error: puuttuvaPerus(perus) });
  const aikataulut = meta.valilehdet.map((v) => v.nimi).filter((nimi) => /^\s*aikataulu/i.test(nimi));
  const [paaRivit, speksit, ...aikatauluRivit] = await batchGet(request, sheetId,
    [perus.paa, perus.speksit, ...aikataulut].map(valilehtiAlue), 'FORMATTED_VALUE');
  const { layoutit, virhe } = lueLayoutit(speksit);
  if (virhe) return laheta(res, 409, { error: virhe });
  const layout = layoutit.find((l) => l.nro === sarake);
  if (!layout) return laheta(res, 409, { error: `Layoutia ${sarake} ei ole kisan asetuksissa` });
  if (!layout.compak) return laheta(res, 409, { error: 'Layoutkoodi ryhmittäin toimii vain Compakissa (25 kiekon layout, KILPAILUTYYPPI COMPAK)' });
  const kaikki = ampujienRyhmat(paaRivit, ryhmaKoko(speksit));
  // Peruttu (PERUTTU pääsivulla) ei ole ryhmässä, paitsi jos hänellä on jo merkintöjä tällä layoutilla (merkinneet, alla);
  // tallennuksen tarkistus (layoutinJasenyys) hyväksyy hänen korttinsa.
  const merkinneet = new Set();
  const ampujatRyhmalle = (ryhma) => [...kaikki].filter(([nro, a]) => a.ryhma === ryhma && (!a.peruttu || merkinneet.has(nro))).map(([nro, a]) => ({ nro, nimi: a.nimi }))
    .sort((a, b) => a.nro - b.nro);
  const korttiTab = etsiValilehti(meta, layoutValilehti(sarake));
  const laiteTab = etsiValilehti(meta, kohde.tab);
  const [kortitRivit, laiteRivit] = await batchGet(request, sheetId, [
    korttiTab ? `${valilehtiAlue(korttiTab.nimi)}!A2:${RYHMA_RIVIN_LOPPU}${MAKS_NRO + 1}` : null,
    laiteTab ? `${valilehtiAlue(laiteTab.nimi)}!A1:${String.fromCharCode(64 + laiteLeveys(laiteTab))}${MAKS_SARAKE + 1}` : null
  ].filter(Boolean), 'UNFORMATTED_VALUE').then((t) => [korttiTab ? t[0] : [], laiteTab ? t[korttiTab ? 1 : 0] : []]);
  const kortit = [];
  (kortitRivit || []).forEach((r) => {
    const k = lueRyhmaKorttiRivi(r, layout);
    if (k && k.versio > 0) {
      kortit.push({
        layout: layout.nro, nro: k.nro, merkit: k.merkit, versio: k.versio, kuitatut: k.kuitatut, hyvaksytty: Boolean(k.hyvaksytty),
        ...(k.ryhma ? { ryhma: k.ryhma } : {}), ...(k.tapahtumat ? { tapahtumat: k.tapahtumat } : {})
      });
    }
  });
  for (const k of kortit) if (/[XO]/.test(k.merkit || '')) merkinneet.add(k.nro);
  const ryhmat = layoutinRyhmat(aikataulut.map((nimi, i) => ({ nimi, rivit: aikatauluRivit[i] })), layoutit, sarake)
    .map((r) => ({ ...r, ampujat: ampujatRyhmalle(r.ryhma) }));
  const laiteRivi = (nro) => lueLaiteRivi((laiteRivit || [])[nro], { ryhma: true });
  const rivi = laiteRivi(sarake);
  const julkinen = julkinenHaltija(rivi, laite);

  // Rata (RATOJA_RINNAKKAIN, LAYOUT/PÄIVÄ): puhelin jatkaa saman radan seuraavalle layoutille.
  const radat = layoutienRadat(layoutit.length, speksiArvo(speksit, 'LAYOUT/PÄIVÄ'), speksiArvo(speksit, 'RATOJA_RINNAKKAIN'));
  return laheta(res, 200, {
    // Kilpailutoimiston viimeisin nollaus: laite, joka ei ole nähnyt sitä, poistaa paikalliset tietonsa (src/kirjaus/nollaus.js).
    nollattu: kirjauksenNollaus(speksit),
    kisa: meta.otsikko,
    layoutPuhelin: true,
    layoutNro: sarake,
    ryhmat,
    layoutit: [layout],
    kortit,
    muut: layoutit.filter((l) => l.compak).map((l) => {
      const r = laiteRivi(l.nro);
      return {
        nro: l.nro, nimi: l.nimi, rata: radat[l.nro] ?? 0,
        vapaa: !r.laite, tamaLaite: Boolean(r.laite) && r.laite === laite, laite: r.nimi, paperilla: r.paperilla
      };
    }),
    hairioRaja: hairioRaja(speksiArvo(speksit, 'TOIMINTAHAIRIOT'), speksiArvo(speksit, 'KILPAILUTYYPPI')),
    hairioYksikko: 'KORTTI',
    haltija: { ...julkinen, oma: julkinen.oma && onHaltija(haltija, rivi, { sheetId, sarake: kohde.tunnus, laite }, salaisuus()) },
    taydennykset: rivi.taydennykset,
    paperilla: rivi.paperilla,
    voimassaAsti
  });
}

// Korvatun puhelimen kortit (ryhmä otettiin toiselle puhelimelle): merkinnät, joiden kiekot ovat taulukossa vielä tyhjiä,
// välitetään haltijalle (MOBIILI_RYHMAT, TÄYDENNYKSET, avain "<layout>:<nro>"); poikkeavat kirjataan lokiin.
async function korvatunRyhmaTallennus(request, sheetId, kohde, tabit, laite, kortit, vieraat, aika) {
  const [laiteRivit] = await batchGet(request, sheetId, [laiteAlue(tabit.laitteet, kohde.rivi)], 'UNFORMATTED_VALUE');
  const rivi = lueLaiteRivi((laiteRivit || [])[0], { ryhma: true });
  let taydennykset = rivi.taydennykset;
  let taydennetyt = 0;
  let eroavat = 0;
  const lokirivit = [...vieraat];
  for (const { kortti, layout, vanha } of kortit) {
    const t = taydenna(vanha?.merkit || '-'.repeat(layout.kohteita), kortti.merkit);
    const tapEri = korvatunTapahtumat(vanha, kortti);
    if (t.taytetty === 0 && t.eri === 0 && !tapEri) continue;
    if (t.taytetty > 0) {
      taydennykset = lisaaTaydennys(taydennykset, ryhmanTunnus(kortti), kortti.merkit);
      taydennetyt++;
    }
    if (t.eri > 0) eroavat++;
    const huom = [
      t.taytetty > 0 ? `KORVATTU PUHELIN: VÄLITETTY ${kohde.ryhma ? 'RYHMÄN' : 'LAYOUTIN'} PUHELIMELLE` : 'KORVATTU PUHELIN',
      t.eri > 0 ? `${t.eri} ERI MERKINTÄÄ, TAULUKON MERKINTÄ JÄI` : '',
      tapEri,
      kohde.ryhma ? `RYHMÄ ${kohde.rivi}` : ''
    ].filter(Boolean).join(', ');
    lokirivit.push([aika, `Layout ${layout.nro}`, kortti.nro, laite, kortti.versio, vanha?.merkit || '', kortti.merkit, huom]);
  }
  if (lokirivit.length > 0) {
    await batchUpdate(request, sheetId, [
      ...(taydennetyt > 0 ? [solut(tabit.laitteet, kohde.rivi, TAYDENNYS_SARAKE, [JSON.stringify(taydennykset)])] : []),
      { appendCells: { sheetId: tabit.loki.id, rows: lokirivit.map(riviSoluiksi), fields: 'userEnteredValue' } }
    ]);
  }
  return { status: 409, body: {
    error: kohde.ryhma
      ? (rivi.laite ? 'Ryhmää kirjaa nyt toinen puhelin' : 'Ryhmän kirjaus on luovutettu')
      : (rivi.laite ? 'Layoutia kirjaa nyt toinen puhelin' : 'Layoutin kirjaus on luovutettu'),
    korvattu: true,
    taydennetty: taydennetyt,
    kirjattu: eroavat,
    haltija: julkinenHaltija(rivi, laite)
  } };
}

// Ryhmän tallennus: yksi luku (pääsivu, asetukset, haltijarivi ja korttirivit) ja yksi kirjoitus. Vain ryhmän ampujien
// kortit kirjoitetaan; muut (ryhmiä muutettu) ja kortit, joiden kiekkomäärä ei vastaa layoutia (asemataulukkoa
// muutettu), palautetaan hylättyinä. Ryhmän ulkopuolisten merkinnät kirjataan lokiin kilpailutoimistolle.
// Compak ryhmittäin -layoutin puhelin (layoutKoodi) tallentaa samoin, mutta vain oman layoutinsa kortteja: kelpaa jokainen
// pääsivun ampuja, jolla on ryhmä, ja kortin RYHMÄ on ampujan ryhmä. Haltija on layoutin rivi MOBIILI_LAITTEET-välilehdellä.
// jasenyys: { tiedot(paaRivit, speksit) → { layoutit, jasenet: Map(nro → { nimi, ryhma }) } | { virhe }, layout?, eiJasen }.
function ryhmanJasenyys(ryhma) {
  return {
    tiedot: (paaRivit, speksit) => {
      const t = ryhmanTiedot(paaRivit, speksit, ryhma, { perututMukana: true });
      return t.virhe ? t : { layoutit: t.layoutit, jasenet: new Map(t.ampujat.map((a) => [a.nro, { nimi: a.nimi, ryhma }])) };
    },
    eiJasen: `EI RYHMÄSSÄ ${ryhma}`
  };
}
function layoutinJasenyys(sarake) {
  return {
    tiedot: (paaRivit, speksit) => {
      const { layoutit, virhe } = lueLayoutit(speksit);
      return virhe ? { virhe } : { layoutit, jasenet: ampujienRyhmat(paaRivit, ryhmaKoko(speksit)) };
    },
    layout: sarake,
    eiJasen: 'EI RYHMÄÄ PÄÄSIVULLA'
  };
}

async function tallennaRyhmaKerran(request, avain, { laite, haltija, nollaus, kortit, poistetut }) {
  const kohde = kohdeOf(avain);
  return tallennaRyhmakortit(request, avain.sheetId, kohde, avain.ryhmittain ? layoutinJasenyys(avain.sarake) : ryhmanJasenyys(avain.ryhma),
    { laite, haltija, nollaus, kortit, poistetut });
}

async function tallennaRyhmakortit(request, sheetId, kohde, jasenyys, { laite, haltija, nollaus, kortit, poistetut: laitteenPoistetut = {} }) {
  let meta = await metatiedot(request, sheetId);
  const perus = perusValilehdet(meta);
  if (puuttuvaPerus(perus)) return { status: 409, body: { error: puuttuvaPerus(perus) } };

  // Puuttuvat välilehdet luodaan ensin (otsikko tarvitsee layoutin asemat); tavallisesti ne ovat jo olemassa.
  const layoutNrot = [...new Set(kortit.map((k) => k.layout))].filter((nro) => jasenyys.layout === undefined || nro === jasenyys.layout);
  const puuttuu = [LOKI_VALILEHTI, kohde.tab, ...layoutNrot.map(layoutValilehti)].some((nimi) => !etsiValilehti(meta, nimi));
  let layoutit = null;
  if (puuttuu) {
    const [speksit] = await batchGet(request, sheetId, [valilehtiAlue(perus.speksit)], 'UNFORMATTED_VALUE');
    const luettu = lueLayoutit(speksit);
    if (luettu.virhe) return { status: 409, body: { error: luettu.virhe } };
    layoutit = luettu.layoutit;
    meta = await varmista(request, sheetId, [
      lokiTarve,
      haltijaTarve(kohde),
      ...layoutit.filter((l) => layoutNrot.includes(l.nro))
        .map((l) => ({ nimi: layoutValilehti(l.nro), otsikko: ryhmaKorttiOtsikko(l), rivit: MAKS_NRO + 1 }))
    ]);
  }
  const tabit = { loki: etsiValilehti(meta, LOKI_VALILEHTI), laitteet: etsiValilehti(meta, kohde.tab) };
  const korttiTab = (nro) => etsiValilehti(meta, layoutValilehti(nro));
  // Layout, jota ei ole asemataulukossa, ei saa välilehteä: sen kortit hylätään alla.
  const luettavat = kortit.filter((k) => korttiTab(k.layout));

  const [paaRivit, speksit, laiteRivit, ...tallessa] = await batchGet(request, sheetId, [
    valilehtiAlue(perus.paa), valilehtiAlue(perus.speksit), laiteAlue(tabit.laitteet, kohde.rivi),
    ...luettavat.map((k) => ryhmaKorttiAlue(korttiTab(k.layout).nimi, k.nro))
  ], 'UNFORMATTED_VALUE');
  const este = nollauksenEste(speksit, nollaus);
  if (este) return este;
  const tiedot = jasenyys.tiedot(paaRivit, speksit);
  if (tiedot.virhe) return { status: 409, body: { error: tiedot.virhe } };
  layoutit = tiedot.layoutit;
  const ryhmassa = tiedot.jasenet;
  const rivi = lueLaiteRivi((laiteRivit || [])[0], { ryhma: true });
  const aika = aikaleima();

  const hylatyt = [];
  const kelvot = [];
  const vieraat = [];
  kortit.forEach((kortti) => {
    const layout = layoutit.find((l) => l.nro === kortti.layout);
    const i = luettavat.indexOf(kortti);
    // Layout poistettu kisan asetuksista (tai layoutin puhelimen kortti toiselle layoutille): kortti ei tallennu,
    // merkinnät lokiin, eikä laite lähetä sitä uudelleen.
    if (!layout || i === -1 || (jasenyys.layout !== undefined && kortti.layout !== jasenyys.layout)) {
      hylatyt.push({ layout: kortti.layout, nro: kortti.nro, syy: 'layout' });
      vieraat.push([aika, `Layout ${kortti.layout}`, kortti.nro, laite, kortti.versio, '', kortti.merkit, `LAYOUT EI KISASSA (${lokinKohde(kohde)}): EI TALLENNETTU`]);
      return;
    }
    // Asemataulukkoa muutettu: laite hakee layoutit uudelleen, sovittaa kortin ja lähettää sen uudelleen.
    if (!onkoRyhmaMerkit(kortti.merkit, layout.kohteita) || (kortti.jako && kortti.jako !== asemaJako(layout))) {
      hylatyt.push({ layout: kortti.layout, nro: kortti.nro, syy: 'kohteet' });
      return;
    }
    const vanha = lueRyhmaKorttiRivi((tallessa[i] || [])[0], layout);
    if (!ryhmassa.has(kortti.nro)) {
      hylatyt.push({ layout: kortti.layout, nro: kortti.nro, syy: 'ryhma' });
      vieraat.push([aika, `Layout ${layout.nro}`, kortti.nro, laite, kortti.versio, vanha?.merkit || '', kortti.merkit, `${jasenyys.eiJasen}: EI TALLENNETTU`]);
      return;
    }
    kelvot.push({ kortti, layout, vanha });
  });

  if (!haltija) return { status: 409, body: { error: 'Päivitä sivu: kirjauksen uusi versio', paivita: true } };
  if (!onHaltija(haltija, rivi, { sheetId, sarake: kohde.tunnus, laite }, salaisuus())) {
    return radanJonossa(kohde.jono, () => korvatunRyhmaTallennus(request, sheetId, kohde, tabit, laite, kelvot, vieraat, aika));
  }

  // Liian kapea layoutin välilehti (asemataulukon kiekkoja lisätty) levennetään, ja otsikko kirjoitetaan aina
  // uudelleen (asemajako voi muuttua kiekkojen määrän pysyessä samana) samassa kirjoituksessa.
  const requests = [];
  const levennetyt = new Set();
  const otsikoidut = new Set();
  const tallennetut = [];
  const uudemmat = [];
  const kirjattavat = [];
  const pakotetut = new Map();
  for (const { kortti, layout, vanha } of kelvot) {
    if (kortti.tapahtumat === undefined) kortti.tapahtumat = vanha?.tapahtumat || '';
    // Poistetut kiekot nollaksi ja palautetut taulukosta (kuten radan tallennuksessa): muuttunut kortti palautetaan samalla versiolla.
    const korjaus = poistojenMerkit(kortti.merkit, vanha?.merkit, layout.poistetut || [], laitteenPoistetut[layout.nro]);
    kortti.merkit = korjaus.merkit;
    const pakotettu = Boolean(korjaus.huom);
    const palauta = (k, muuLaite) => uudemmat.push({
      layout: layout.nro, nro: kortti.nro, merkit: k.merkit, versio: k.versio, kuitatut: k.kuitatut || [],
      ...(k.tapahtumat ? { tapahtumat: k.tapahtumat } : {}),
      hyvaksytty: Boolean(k.hyvaksytty), muuLaite, aika: k.aika
    });
    if (vanha && vanha.versio >= kortti.versio) {
      if (vanha.versio === kortti.versio && vanha.merkit === kortti.merkit && vanha.tapahtumat === kortti.tapahtumat) {
        tallennetut.push({ layout: layout.nro, nro: kortti.nro });
        if (pakotettu) palauta(vanha, false);
      } else {
        palauta(vanha, vanha.laite !== laite);
      }
      continue;
    }
    const tab = korttiTab(layout.nro);
    const otsikko = ryhmaKorttiOtsikko(layout);
    if (Number.isInteger(tab.sarakkeita) && tab.sarakkeita < otsikko.length && !levennetyt.has(tab.id)) {
      levennetyt.add(tab.id);
      requests.push({ appendDimension: { sheetId: tab.id, dimension: 'COLUMNS', length: otsikko.length - tab.sarakkeita } });
    }
    if (!otsikoidut.has(tab.id)) {
      otsikoidut.add(tab.id);
      requests.push(solut(tab, 0, 0, otsikko));
    }
    const hyvaksytty = hyvaksynta(kortti.hyvaksytty, vanha);
    const jasen = ryhmassa.get(kortti.nro);
    requests.push(solut(tab, kortti.nro, 0, ryhmaKorttiRivi(layout, {
      // Layoutin puhelin: merkitty kortti pitää ryhmänsä (kesken layoutin siirretty ampuja pysyy aloitusryhmänsä kierrossa).
      ...kortti, nimi: jasen.nimi, laite, aika, hyvaksytty,
      ryhma: kohde.layoutRyhmat && vanha?.ryhma && /[XO]/.test(vanha.merkit || '') ? vanha.ryhma : jasen.ryhma
    })));
    kirjattavat.push({ kortti, layout, vanha, hyvaksytty });
    tallennetut.push({ layout: layout.nro, nro: kortti.nro });
    if (pakotettu) {
      pakotetut.set(ryhmanTunnus(kortti), korjaus.huom);
      palauta({ ...kortti, hyvaksytty, aika }, false);
    }
  }
  // Suora tulos: aseman tulos, kun sen kiekot on merkitty ja ampuja on kuitannut sen.
  const tulokset = onSuoraan(speksit)
    ? await suoratTulokset(request, sheetId, meta, kirjattavat.flatMap(({ kortti, layout, vanha, hyvaksytty }) => {
      const vanhat = asemaTulokset(layout, vanha);
      return asemaTulokset(layout, { ...kortti, hyvaksytty }).map((a, j) => ({
        avain: ryhmanTunnus(kortti), nro: kortti.nro, sarake: a.sarake, vanha: vanhat[j].tulos, uusi: a.tulos
      }));
    }))
    : eiTuloksia();
  const lokirivit = (huomio) => [...vieraat, ...kirjattavat.map(({ kortti, layout, vanha }) => [aika, `Layout ${layout.nro}`,
    kortti.nro, laite, kortti.versio, vanha?.merkit || '', kortti.merkit,
    [`RYHMÄ ${ryhmassa.get(kortti.nro).ryhma}`, ...(kortti.hyvaksytty ? ['HYVÄKSYTTY'] : []), ...tapahtumaHuomio(vanha, kortti),
      ...(pakotetut.has(ryhmanTunnus(kortti)) ? [pakotetut.get(ryhmanTunnus(kortti))] : []), ...huomio(ryhmanTunnus(kortti))].join(', ')])];
  await kirjoitaTuloksin(request, sheetId, tabit.loki, requests, tulokset, lokirivit);
  if (levennetyt.size > 0) metaMuisti.delete(sheetId);
  const taydennykset = Object.keys(rivi.taydennykset).length > 0 ? { taydennykset: rivi.taydennykset } : {};
  // poistetut: layoutien kaikilta poistetut kiekot (POISTETUT_KIEKOT) kesken kisan, { [layout]: [indeksi, ...] }.
  const poistetut = Object.fromEntries(layoutit.filter((l) => jasenyys.layout === undefined || l.nro === jasenyys.layout)
    .map((l) => [l.nro, l.poistetut || []]));
  return { status: 200, body: { tallennetut, uudemmat, hylatyt, paperilla: rivi.paperilla, poistetut, ...taydennykset } };
}

// Hyväksynnän aika riville: laitteen aika, taulukossa jo oleva (true: laite sai hyväksynnän taulukosta) tai tyhjä.
// true ilman taulukon hyväksyntää (rivi tyhjennetty) ei keksi uutta aikaa: ampuja hyväksyy kortin uudelleen.
function hyvaksynta(hyvaksytty, vanha) {
  if (hyvaksytty === true) return vanha?.hyvaksytty || '';
  return hyvaksytty ? aikaleima(hyvaksytty) : '';
}

// --- Suora tulos (MOBIILI_TULOKSET = SUORAAN) ---

const eiTuloksia = () => ({ requests: [], huomiot: new Map() });

// Lokin huomautus, kun kortin tapahtumat (toimintahäiriöt ja varoitukset) muuttuivat: koko lista tekstinä.
function tapahtumaHuomio(vanha, kortti) {
  const ennen = vanha?.tapahtumat || '';
  const nyt = kortti.tapahtumat || '';
  if (ennen === nyt) return [];
  return [nyt ? `TAPAHTUMAT: ${nyt}` : 'TAPAHTUMAT POISTETTU'];
}

// Tulossolujen kirjoitukset kohteille [{ avain, nro, sarake, vanha, uusi }] (vanha / uusi: kortin edellinen ja uusi valmis
// tulos tai null). Pääsivu luetaan yhdellä spreadsheets.get-kutsulla soluina (syöte ja laskettu arvo), jotta kaavaa,
// taulukkokaavan aluetta tai paperilta kirjoitettua tulosta ei korvata. Palauttaa { requests, huomiot: Map(avain →
// [{ teksti, estetty? }]) }.
async function suoratTulokset(request, sheetId, meta, kohteet) {
  const tulos = eiTuloksia();
  const lisaa = (avain, huom) => tulos.huomiot.set(avain, [...(tulos.huomiot.get(avain) || []), huom]);
  const valitut = muuttuvat(kohteet);
  if (valitut.length === 0) return tulos;
  const paa = etsiValilehti(meta, PAA_VALILEHTI);
  if (!paa) {
    valitut.filter((k) => k.uusi !== null).forEach((k) => lisaa(k.avain, { teksti: `TULOS ${k.uusi} EI KIRJOITETTU: VÄLILEHTEÄ ${PAA_VALILEHTI} EI LÖYDY` }));
    return tulos;
  }
  const { rivit, tiedot } = await paaSoluina(request, sheetId, paa);
  const paikat = tulosSolut(rivit, valitut);
  paikat.filter((k) => k.puuttuu && k.uusi !== null).forEach((k) => lisaa(k.avain, { teksti: `TULOS ${k.uusi} EI KIRJOITETTU: ${k.puuttuu}` }));
  const loydetyt = paikat.filter((k) => !k.puuttuu);
  const kaavoilla = kaavaSarakkeet(tiedot, [...new Set(loydetyt.map((k) => k.sarakeIndeksi))]);
  loydetyt.forEach((k) => {
    const solu = kaavoilla.has(k.sarakeIndeksi) ? { ...tiedot[k.rivi]?.[k.sarakeIndeksi], kaava: true } : tiedot[k.rivi]?.[k.sarakeIndeksi];
    const p = suoraTulos({ solu, vanha: k.vanha, uusi: k.uusi, sarake: tulosSarakkeenNimi(k.sarake) });
    if (p.huom) lisaa(k.avain, { teksti: p.huom, estetty: p.estetty });
    if (p.arvo !== undefined) tulos.requests.push(solut(paa, k.rivi, k.sarakeIndeksi, [p.arvo]));
  });
  return tulos;
}

// Kortit, tulossolut ja lokirivit yhdellä kirjoituksella. lokirivit(huomio) rakentaa lokirivit, huomio(avain) antaa kortin
// tuloshuomautukset tekstinä. Jos pääsivun kirjoitus torjutaan (suojattu alue: Sheets vastaa 400 tai 403), kortit
// tallennetaan silti ilman tuloksia ja loki kertoo sen; muu virhe toistuu uudelleenyrityksessä ja heitetään.
async function kirjoitaTuloksin(request, sheetId, loki, requests, tulokset, lokirivit) {
  const kirjoita = (lisat, huomio) => {
    const rivit = lokirivit(huomio);
    const kaikki = [...requests, ...lisat,
      ...(rivit.length > 0 ? [{ appendCells: { sheetId: loki.id, rows: rivit.map(riviSoluiksi), fields: 'userEnteredValue' } }] : [])];
    return kaikki.length > 0 ? batchUpdate(request, sheetId, kaikki) : null;
  };
  const huomiot = (avain) => tulokset.huomiot.get(avain) || [];
  try {
    await kirjoita(tulokset.requests, (avain) => huomiot(avain).map((h) => h.teksti));
  } catch (error) {
    if (tulokset.requests.length === 0 || ![400, 403].includes(googleStatus(error))) throw error;
    console.warn('[KIRJAUS] Tulossolujen kirjoitus torjuttiin, kortit tallennetaan ilman tuloksia:', googleViesti(error).slice(0, 300));
    await kirjoita([], (avain) => huomiot(avain).map((h) => h.estetty || h.teksti));
  }
}

async function tallennaRyhma(request, avain, req, res) {
  const tarkistettu = tarkistaRyhmaTallennus(runkoOf(req), onLaitetunnus);
  if (tarkistettu.virhe) return laheta(res, 400, { error: tarkistettu.virhe });
  const tulos = await uudelleenPoistetulla(avain, () => tallennaRyhmaKerran(request, avain, tarkistettu));
  return laheta(res, tulos.status, tulos.body);
}

// Lukee pyynnön rungon JSON-oliona (Vercel jäsentää sen yleensä valmiiksi).
function runkoOf(req) {
  if (typeof req.body !== 'string') return req.body;
  try {
    return JSON.parse(req.body);
  } catch {
    return null;
  }
}

// Toistaa toiminnon kerran tuoreilla välilehdillä, jos muistissa ollut välilehti on poistettu tai nimetty uudelleen.
async function uudelleenPoistetulla(avain, toimi) {
  try {
    return await toimi();
  } catch (error) {
    if (!onPuuttuvaValilehti(error) || onJoOlemassa(error)) throw error;
    metaMuisti.delete(avain.sheetId);
    return toimi();
  }
}

async function tallenna(request, avain, req, res) {
  const tarkistettu = tarkistaTallennus(runkoOf(req));
  if (tarkistettu.virhe) return laheta(res, 400, { error: tarkistettu.virhe });
  let linja;
  if (tarkistettu.linja !== undefined) {
    const t = tarkistaLinja(tarkistettu.linja);
    if (t.virhe) return laheta(res, 400, { error: t.virhe });
    linja = t.linja;
  }
  const tulos = await uudelleenPoistetulla(avain, () => tallennaKerran(request, avain, { ...tarkistettu, linja }));
  return laheta(res, tulos.status, tulos.body);
}

// Haltijarivi ja haltijan vaihto (rivi ja lokirivi yhdessä kirjoituksessa).
async function lueHaltija(request, avain, kohde) {
  let tabit;
  if (kortitonKohde(kohde)) {
    const meta = await varmista(request, avain.sheetId, [lokiTarve, haltijaTarve(kohde)]);
    tabit = { loki: etsiValilehti(meta, LOKI_VALILEHTI), laitteet: etsiValilehti(meta, kohde.tab) };
  } else {
    tabit = await varmistaValilehdet(request, avain.sheetId, avain.sarake);
  }
  const [rivit] = await batchGet(request, avain.sheetId, [laiteAlue(tabit.laitteet, kohde.rivi)], 'UNFORMATTED_VALUE');
  return { tabit, rivi: lueLaiteRivi((rivit || [])[0], { ryhma: kortitonKohde(kohde) }) };
}

const lokinKohde = (kohde) => (kohde.ryhma ? `RYHMÄ ${kohde.rivi}` : kohde.layoutRyhmat ? `Layout ${kohde.rivi}` : kohde.rivi);

async function vaihdaHaltija(request, sheetId, kohde, tabit, uusi, { laite, teksti }, lisat = []) {
  await batchUpdate(request, sheetId, [
    solut(tabit.laitteet, kohde.rivi, 0, haltijaRivi(kohde.rivi, uusi)),
    ...lisat,
    { appendCells: { sheetId: tabit.loki.id, rows: [riviSoluiksi([uusi.otettu, lokinKohde(kohde), '', laite, '', '', '', teksti])], fields: 'userEnteredValue' } }
  ]);
}

// Saman radan tai ryhmän haltijarivin luku-kirjoitukset (otot, korvatun laitteen täydennykset) jonossa tässä palvelinilmentymässä.
const jonot = new Map();
async function radanJonossa(tunnus, toimi) {
  const edellinen = jonot.get(tunnus) || Promise.resolve();
  const tama = edellinen.catch(() => {}).then(toimi);
  jonot.set(tunnus, tama);
  try {
    return await tama;
  } finally {
    if (jonot.get(tunnus) === tama) jonot.delete(tunnus);
  }
}

const TAVAT = {
  vapaa: 'vapaa rata', siirto: 'siirto edelliseltä laitteelta', pin: 'kilpailutoimiston PIN-koodi'
};

// Ottaa radan tai ryhmän tälle laitteelle: vapaa suoraan, sama laite saa avaimensa uudelleen, varattu edellisen
// laitteen siirtoavaimella tai radan vaihto-PIN-koodilla (väärät PIN-koodit lasketaan; MAKS_PIN_VIRHEET lukitsee vaihdon,
// kunnes kilpailutoimisto avaa PIN-koodit ScoringLibin valikosta). Ryhmä samoin: sen PIN lasketaan tunnuksella
// "r<ryhmä>", jotta vahingossa avattu ryhmäkoodi ei vie ryhmää kirjaajalta.
async function ota(request, avain, req, res) {
  const kohde = kohdeOf(avain);
  // Saman radan otot jonossa tässä palvelinilmentymässä: rinnakkaiset väärät PIN-koodit lasketaan kaikki.
  return radanJonossa(kohde.jono, () => otaJonossa(request, avain, kohde, req, res));
}

async function otaJonossa(request, avain, kohde, req, res) {
  const runko = runkoOf(req);
  const laite = typeof runko?.laite === 'string' ? runko.laite : '';
  if (!onLaitetunnus(laite)) return laheta(res, 400, { error: 'Laitteen tunnus puuttuu' });
  const pin = typeof runko?.pin === 'string' ? runko.pin.trim() : '';
  const siirto = typeof runko?.siirto === 'string' ? runko.siirto.slice(0, 200) : '';
  const nimi = laitteenNimi(runko?.nimi);
  const { sheetId } = avain;
  const tunnus = { sheetId, sarake: kohde.tunnus };

  return uudelleenPoistetulla(avain, async () => {
    const { tabit, rivi } = await lueHaltija(request, avain, kohde);
    const vastaa = (uusiRivi) => laheta(res, 200, {
      haltija: haltijaAvain({ ...tunnus, sukupolvi: uusiRivi.sukupolvi, laite }, salaisuus()),
      tila: julkinenHaltija(uusiRivi, laite),
      linja: rivi.linja
    });
    if (rivi.laite === laite) return vastaa(rivi);

    let tapa = null;
    if (!rivi.laite) tapa = 'vapaa';
    else if (siirto && onHaltija(siirto, rivi, { ...tunnus, laite: rivi.laite }, salaisuus())) tapa = 'siirto';
    else if (pin) {
      if (rivi.pinVirheet >= MAKS_PIN_VIRHEET) {
        return laheta(res, 423, { error: 'Liian monta väärää PIN-koodia. Kilpailutoimisto avaa vaihdon näyttämällä PIN-koodit uudelleen.', haltija: julkinenHaltija(rivi, laite) });
      }
      if (pin !== vaihtoPin({ sheetId, sarake: kohde.tunnus, sukupolvi: rivi.sukupolvi }, salaisuus())) {
        const virheet = rivi.pinVirheet + 1;
        await batchUpdate(request, sheetId, [solut(tabit.laitteet, kohde.rivi, 6, [virheet])]);
        return laheta(res, 403, { error: 'Väärä PIN-koodi', yrityksia: Math.max(0, MAKS_PIN_VIRHEET - virheet), haltija: julkinenHaltija({ ...rivi, pinVirheet: virheet }, laite) });
      }
      tapa = 'pin';
    }
    if (!tapa) {
      const error = kohde.ryhma ? 'Ryhmää kirjaa toinen puhelin' : kohde.layoutRyhmat ? 'Layoutia kirjaa toinen puhelin' : 'Rata on käytössä toisella laitteella';
      return laheta(res, 409, { error, varattu: true, haltija: julkinenHaltija(rivi, laite) });
    }

    const tapaTeksti = tapa === 'vapaa' && kohde.ryhma ? 'vapaa ryhmä' : tapa === 'vapaa' && kohde.layoutRyhmat ? 'vapaa layout' : TAVAT[tapa];
    const uusi = { sukupolvi: rivi.sukupolvi + 1, laite, nimi, otettu: aikaleima(), tapa: tapaTeksti, pinVirheet: 0, linja: rivi.linja };
    const otettu = `${kohteenNimi(kohde)} OTETTU`;
    await vaihdaHaltija(request, sheetId, kohde, tabit, uusi, { laite, teksti: `${otettu}: ${tapaTeksti}${rivi.laite ? ` (edellinen ${rivi.nimi || rivi.laite})` : ''}` });
    return vastaa(uusi);
  });
}

// Haltija luovuttaa radan tai ryhmän: seuraava laite saa sen ilman PIN-koodia. Radan linjan tila tallennetaan samalla.
async function vapauta(request, avain, req, res) {
  const kohde = kohdeOf(avain);
  const runko = runkoOf(req);
  const laite = typeof runko?.laite === 'string' ? runko.laite : '';
  if (!onLaitetunnus(laite)) return laheta(res, 400, { error: 'Laitteen tunnus puuttuu' });
  let linja = null;
  if (runko?.linja !== undefined && !kortitonKohde(kohde)) {
    const t = tarkistaLinja(runko.linja);
    if (t.virhe) return laheta(res, 400, { error: t.virhe });
    linja = t.linja;
  }
  return uudelleenPoistetulla(avain, async () => {
    const { tabit, rivi } = await lueHaltija(request, avain, kohde);
    if (!onHaltija(runko?.haltija, rivi, { sheetId: avain.sheetId, sarake: kohde.tunnus, laite }, salaisuus())) {
      return laheta(res, 409, { error: eiEnaaHaltija(kohde), korvattu: true, haltija: julkinenHaltija(rivi, laite) });
    }
    const uusi = { sukupolvi: rivi.sukupolvi + 1, laite: '', nimi: '', otettu: aikaleima(), tapa: 'luovutettu', pinVirheet: 0 };
    const teksti = `${kohteenNimi(kohde)} LUOVUTETTU (${rivi.nimi || laite})`;
    await vaihdaHaltija(request, avain.sheetId, kohde, tabit, uusi, { laite, teksti },
      linja ? [solut(tabit.laitteet, kohde.rivi, LINJA_SARAKE, [JSON.stringify(linja), uusi.otettu])] : []);
    return laheta(res, 200, { vapautettu: true });
  });
}

// Rata tai ryhmä jatkuu paperikorteilla (paalle: true) tai taas mobiilina (false). Vain haltija; kilpailutoimisto kirjoittaa
// saman solun ScoringLibin valikosta (Rata jatkuu paperilla). Haltija ei vaihdu: laite voi vielä lähettää merkintänsä ja
// jatkaa myöhemmin. Radan linjan tila tallennetaan samalla.
async function paperi(request, avain, req, res) {
  const kohde = kohdeOf(avain);
  const runko = runkoOf(req);
  const laite = typeof runko?.laite === 'string' ? runko.laite : '';
  if (!onLaitetunnus(laite)) return laheta(res, 400, { error: 'Laitteen tunnus puuttuu' });
  if (typeof runko?.paalle !== 'boolean') return laheta(res, 400, { error: 'paalle puuttuu' });
  let linja = null;
  if (runko?.linja !== undefined && !kortitonKohde(kohde)) {
    const t = tarkistaLinja(runko.linja);
    if (t.virhe) return laheta(res, 400, { error: t.virhe });
    linja = t.linja;
  }
  return uudelleenPoistetulla(avain, async () => {
    const { tabit, rivi } = await lueHaltija(request, avain, kohde);
    if (!onHaltija(runko?.haltija, rivi, { sheetId: avain.sheetId, sarake: kohde.tunnus, laite }, salaisuus())) {
      return laheta(res, 409, { error: eiEnaaHaltija(kohde), korvattu: true, haltija: julkinenHaltija(rivi, laite) });
    }
    const aika = aikaleima();
    const paperilla = runko.paalle ? (rivi.paperilla || aika) : '';
    const nimi = kohteenNimi(kohde);
    const teksti = runko.paalle ? `${nimi} JATKUU PAPERILLA (${rivi.nimi || laite})` : `${nimi} JATKUU MOBIILINA (${rivi.nimi || laite})`;
    await batchUpdate(request, avain.sheetId, [
      solut(tabit.laitteet, kohde.rivi, PAPERI_SARAKE, [paperilla]),
      ...(linja ? [solut(tabit.laitteet, kohde.rivi, LINJA_SARAKE, [JSON.stringify(linja), aika])] : []),
      { appendCells: { sheetId: tabit.loki.id, rows: [riviSoluiksi([aika, lokinKohde(kohde), '', laite, '', '', '', teksti])], fields: 'userEnteredValue' } }
    ]);
    return laheta(res, 200, { paperilla });
  });
}

let valitsin = null;
const kirjuriValitsin = () => {
  if (!valitsin) {
    const maara = kirjurienMaara();
    // Kerran instanssia kohden: lokista näkee, montako KIRJURI_CLIENT_EMAIL[_N]-tiliä ympäristöstä löytyi.
    console.info(`[KIRJAUS] Kirjuritilejä käytössä: ${maara}`);
    valitsin = luoKirjuriValitsin({ haeAsiakas: haeKirjuriAsiakas, maara });
  }
  return valitsin;
};

const TOIMINNOT = { avaa: 'GET', tallenna: 'POST', ota: 'POST', vapauta: 'POST', paperi: 'POST' };

// Compak ryhmittäin: koodin layout vaihtuu vain saman radan layoutiksi (layoutienRadat), joten yhden radan koodilla ei kirjata
// toisen radan layouteja. Radat muistetaan hetken kisaa kohden, ettei jokainen tallennus lue asetuksia.
const RADAT_TTL_MS = 60 * 1000;
const radatMuisti = new Map();
async function samallaRadalla(request, sheetId, koodinLayout, layout) {
  let tieto = radatMuisti.get(sheetId);
  if (!tieto || Date.now() - tieto.aika > RADAT_TTL_MS) {
    const perus = perusValilehdet(await metatiedot(request, sheetId));
    if (!perus.speksit) return false;
    const [speksit] = await batchGet(request, sheetId, [valilehtiAlue(perus.speksit)], 'FORMATTED_VALUE');
    const { layoutit } = lueLayoutit(speksit);
    tieto = { aika: Date.now(), radat: layoutienRadat(layoutit?.length || 0, speksiArvo(speksit, 'LAYOUT/PÄIVÄ'), speksiArvo(speksit, 'RATOJA_RINNAKKAIN')) };
    radatMuisti.set(sheetId, tieto);
  }
  return tieto.radat[layout] !== undefined && tieto.radat[layout] === tieto.radat[koodinLayout];
}

export default async function handler(req, res) {
  const toiminto = String(req.query?.toiminto || '');
  if (!Object.hasOwn(TOIMINNOT, toiminto)) return laheta(res, 400, { error: 'Tuntematon toiminto' });
  if (req.method !== TOIMINNOT[toiminto]) return laheta(res, 405, { error: `Käytä ${TOIMINNOT[toiminto]}-pyyntöä` });

  const avain = tarkistaAvain(bearer(req), process.env.KIRJAUS_SALAISUUS);
  if (avain.virhe) return laheta(res, 401, { error: avain.virhe });
  if (!onKirjuriMaaritetty()) return laheta(res, 503, { error: 'Mobiilikirjausta ei ole otettu käyttöön palvelimella' });
  if (await torjuEiSallittuSheetId(avain.sheetId, res)) return;

  try {
    const ryhmalle = avain.ryhma !== undefined;
    // Compak ryhmittäin -layoutkoodi: puhelin kertoo kirjattavan layoutin (?layout=N, oletus koodin layout).
    if (avain.ryhmittain && req.query?.layout !== undefined) {
      const layout = Number(req.query.layout);
      if (!Number.isInteger(layout) || layout < 1 || layout > MAKS_SARAKE) return laheta(res, 400, { error: 'Virheellinen layout' });
      if (layout !== avain.sarake && !(await samallaRadalla(kirjuriValitsin()(avain.sheetId, avain.sarake), avain.sheetId, avain.sarake, layout))) {
        return laheta(res, 403, { error: 'Layout on toisella radalla: skannaa sen radan koodi' });
      }
      avain.sarake = layout;
    }
    // Rata tai ryhmä käyttää aina samaa kirjuritiliä, jotta kisan laitteet jakautuvat tilien kiintiöille.
    const request = kirjuriValitsin()(avain.sheetId, ryhmalle ? avain.ryhma : avain.sarake);
    if (toiminto === 'avaa') {
      const laite = String(req.headers?.['x-kirjaus-laite'] || '');
      const haltija = String(req.headers?.['x-kirjaus-haltija'] || '');
      const tiedot = { laite: onLaitetunnus(laite) ? laite : '', haltija, paperi: req.headers?.['x-kirjaus-paperi'] === '1' };
      return await (ryhmalle ? avaaRyhma : avain.ryhmittain ? avaaLayout : avaa)(request, avain, tiedot, res);
    }
    if (toiminto === 'ota') return await ota(request, avain, req, res);
    if (toiminto === 'vapauta') return await vapauta(request, avain, req, res);
    if (toiminto === 'paperi') return await paperi(request, avain, req, res);
    return await (ryhmalle || avain.ryhmittain ? tallennaRyhma : tallenna)(request, avain, req, res);
  } catch (error) {
    return lahetaGoogleVirhe(res, error, error?.kirjausVaihe);
  }
}

// Testejä varten.
export function tyhjennaKirjausMuisti() {
  metaMuisti.clear();
  radatMuisti.clear();
}
