// Ilmoittautuneiden lähteet: kisan Ilmoittautuneet-välilehti (kaava pääsivulta) sekä ilmoittautumiset, joita ei ole
// vielä siirretty pääsivulle: Suomisport-tuonti (Suomisport Import), ScoringUI:n lomake (ILMOITTAUTUMISET) ja kisaan
// liitetyn Google-lomakkeen vastaukset (Lomakevastaukset N / Form Responses N). API antaa lähteistä vain nimen,
// sarjan, seuran ja siirtomerkinnän (api/_lib/sheetsData.js), joten maksutiedot, Sportti-ID:t ja yhteystiedot eivät
// lähde julkiseksi. Sama tiedosto määrittää lomakkeen asetukset (KISANSPEKSIT) frontendille ja api/ilmoittaudu.js:lle.
import { parseCsvRows } from './csv.js';
import { speksiArvo } from './radanJono.js';
import { parsiPaivamaara } from './kisaStatus.js';

export const LOMAKE_VALILEHTI = 'ILMOITTAUTUMISET';
export const LOMAKE_OTSIKKO = ['AIKALEIMA', 'SUKUNIMI', 'ETUNIMI', 'NIMI', 'SARJA', 'SEURA', 'SÄHKÖPOSTI', 'PUHELIN', 'LISÄTIETOJA', 'SIIRRETTY', 'VARASIJA'];
export const SUOMISPORT_VALILEHTI = 'Suomisport Import';
// Google-lomakkeen vastausvälilehti on suomeksi "Lomakevastaukset 1", englanniksi "Form Responses 1". Lista lukee vain
// ensimmäisen; api/ilmoittaudu.js ja ScoringLib käyvät läpi kaikki numerot (GOOGLE_LOMAKE).
export const GOOGLE_LOMAKE_VALILEHDET = ['Lomakevastaukset 1', 'Form Responses 1'];
export const LAHDE_VALILEHDET = [SUOMISPORT_VALILEHTI, LOMAKE_VALILEHTI, ...GOOGLE_LOMAKE_VALILEHDET];
export const GOOGLE_LOMAKE = /^(lomakevastaukset|form responses) \d{1,2}$/i;

// Otsikon sanat ilman sulkeissa olevaa tarkennusta: "Nimi (sukunimi etunimi)" → ['NIMI'].
const sanat = (otsikko) => String(otsikko ?? '').replace(/\([^)]*\)/g, ' ').toUpperCase()
  .split(/[^A-ZÅÄÖÜ0-9]+/).filter(Boolean);
// Sallitut otsikot sanoina. Koko otsikon on oltava jokin näistä (sulkeissa oleva tarkennus ohitetaan), jotta esim.
// "Nimi ja puhelinnumero" tai "Name of emergency contact" ei lähde julkiseksi.
const OTSIKOT = {
  nimi: ['NIMI', 'NAME', 'KOKONIMI', 'FULL NAME', 'AMPUJA', 'AMPUJAN NIMI', 'KILPAILIJAN NIMI', 'OSALLISTUJAN NIMI', 'KILPAILIJA', 'OSALLISTUJA'],
  sukunimi: ['SUKUNIMI', 'SURNAME', 'LAST NAME', 'LASTNAME'],
  etunimi: ['ETUNIMI', 'ETUNIMET', 'FIRST NAME', 'FIRSTNAME'],
  sarja: ['SARJA', 'CLASS', 'LUOKKA', 'KILPAILUSARJA'],
  seura: ['SEURA', 'CLUB', 'EDUSTAMASI SEURA', 'EDUSTETTAVA SEURA'],
  siirretty: ['SIIRRETTY'],
  // Varasijalle ilmoittautunut (numero); järjestäjä tyhjentää solun, kun ampuja saa paikan.
  varasija: ['VARASIJA']
};
const OTSIKKO_TYYPPI = new Map(Object.entries(OTSIKOT).flatMap(([tyyppi, nimet]) => nimet.map((n) => [n, tyyppi])));

// Lähdevälilehden sarakkeen merkitys otsikosta: 'nimi', 'sukunimi', 'etunimi', 'sarja', 'seura', 'siirretty', 'varasija' tai null
// (muut sarakkeet, esim. Sportti-ID, HUOM, sähköposti, eivät lähde API:sta). Sama sääntö ScoringLibin Ilmoittautumiset.js:ssä.
export function lahdeSarake(otsikko) {
  return OTSIKKO_TYYPPI.get(sanat(otsikko).join(' ')) || null;
}

const valit = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

// Nimi vertailuun: kirjainkoko ja välit ohitetaan, sanojen järjestyksellä ei ole väliä (aksentit erottavat: Müller ≠ Muller).
export function nimiAvain(nimi) {
  return valit(nimi).toLowerCase().normalize('NFC')
    .split(' ').filter(Boolean).sort().join(' ');
}

// Lähdevälilehden ilmoittautumiset [{ nimi, sarja, seura, varalla, varasija? }] (varasija: VARASIJA-solun numero, jono): rivit, joilla on nimi, ja oletuksena vain siirtämättömät.
// Erilliset suku- ja etunimet yhdistetään muotoon "Sukunimi Etunimi" kuten Suomisport-tuonnissa.
// lahde: CSV-teksti tai rivit (taulukko taulukoita).
export function lahteenIlmoittautuneet(lahde, { myosSiirretyt = false } = {}) {
  const rivit = Array.isArray(lahde) ? lahde.map((r) => (Array.isArray(r) ? r : [])) : parseCsvRows(lahde || '');
  if (rivit.length < 2) return [];
  const sarakkeet = {};
  rivit[0].forEach((otsikko, i) => {
    const tyyppi = lahdeSarake(otsikko);
    if (tyyppi && sarakkeet[tyyppi] === undefined) sarakkeet[tyyppi] = i;
  });
  const solu = (rivi, tyyppi) => (sarakkeet[tyyppi] === undefined ? '' : valit(rivi[sarakkeet[tyyppi]]));
  const tulos = [];
  for (const rivi of rivit.slice(1)) {
    if (!myosSiirretyt && solu(rivi, 'siirretty')) continue;
    const nimi = solu(rivi, 'nimi') ? muotoileNimi(solu(rivi, 'nimi')) : lomakkeenNimi(solu(rivi, 'sukunimi'), solu(rivi, 'etunimi'));
    if (!nimi || /^\d+$/.test(nimi)) continue;
    const varalla = Boolean(solu(rivi, 'varasija'));
    tulos.push({ nimi, sarja: solu(rivi, 'sarja'), seura: solu(rivi, 'seura'), varalla, ...(varalla ? { varasija: parseInt(solu(rivi, 'varasija'), 10) || 0 } : {}) });
  }
  return tulos;
}

// Lähteiden ilmoittautuneet, joita ei ole jo listalla (nimet: Ilmoittautuneet-välilehden nimet). Sama ampuja
// useammassa lähteessä näytetään kerran (ensimmäinen lähde voittaa).
export function lisattavatIlmoittautuneet(nimet, lahdeCsvt) {
  const nahdyt = new Set((nimet || []).map(nimiAvain));
  const lisattavat = [];
  for (const csv of lahdeCsvt || []) {
    for (const ilmo of lahteenIlmoittautuneet(csv)) {
      const avain = nimiAvain(ilmo.nimi);
      if (nahdyt.has(avain)) continue;
      nahdyt.add(avain);
      lisattavat.push(ilmo);
    }
  }
  return lisattavat;
}

// Ilmoittautuneet-välilehden nimet (otsikko "NIMI" ensimmäisillä riveillä; master-pohjassa otsikko on rivillä 2).
// Pelkkä numero on vapaa paikka. rivit: CSV-teksti tai taulukko taulukoita.
export function ilmoittautuneidenNimet(lahde) {
  const rivit = Array.isArray(lahde) ? lahde : parseCsvRows(lahde || '');
  const onNimi = (s) => String(s ?? '').trim().toUpperCase() === 'NIMI';
  const otsikkoRivi = rivit.findIndex((r) => (r || []).some(onNimi));
  if (otsikkoRivi === -1) return [];
  const sarake = rivit[otsikkoRivi].findIndex(onNimi);
  // Ei vapaan paikan numeroa, päivitysaikaa eikä kaavan virhettä (#NUM!, #N/A, kun pääsivu on tyhjä).
  return rivit.slice(otsikkoRivi + 1).map((r) => valit((r || [])[sarake]))
    .filter((n) => n && !/^\d+$/.test(n) && !/päivitetty/i.test(n) && !/^#[A-Z0-9/]+[!?]?$/i.test(n));
}

// Onko Ilmoittautuneet-välilehdellä yksikin nimi (välilehti näkyy vasta ensimmäisestä ilmoittautuneesta). Ilman
// NIMI-otsikkoa (vanha välilehti) riittää, että välilehdellä on sisältöä, kuten ennen.
export function onkoIlmoittautuneidenNimia(rawCsv) {
  const rivit = parseCsvRows(rawCsv || '');
  const onOtsikko = rivit.some((r) => (r || []).some((s) => String(s ?? '').trim().toUpperCase() === 'NIMI'));
  return onOtsikko ? ilmoittautuneidenNimet(rivit).length > 0 : String(rawCsv || '').trim().length > 10;
}

// Varasijalla odottavat jonossa: VARASIJA-numeron mukaan, sitten lähteen järjestyksessä.
export function varasijaJono(lisattavat) {
  return lisattavat.filter((o) => o.varalla).map((o, i) => ({ o, i }))
    .sort((a, b) => (a.o.varasija || Infinity) - (b.o.varasija || Infinity) || a.i - b.i).map(({ o }) => o);
}

// Paikkatilanne: { osallistujia (pääsivu + siirtämättömät, ei varasijoja), varalla (siirtämättömät varasijat), seuraava
// (uuden varasijan VARASIJA-numero: suurin + 1, jotta paikan saaneen jälkeen numerot eivät toistu) }.
export function paikkatilanne(nimet, lahteet) {
  const lisattavat = lisattavatIlmoittautuneet(nimet, lahteet);
  const jono = lisattavat.filter((o) => o.varalla);
  const seuraava = Math.max(jono.length, ...jono.map((o) => o.varasija || 0)) + 1;
  return { osallistujia: (nimet || []).length + lisattavat.length - jono.length, varalla: jono.length, seuraava };
}

// Uuden ilmoittautumisen paikka: 'paikka', 'varasija' tai 'taynna'. Kun varasijoilla on ampujia, uusi menee niiden
// perään, vaikka paikka olisi vapautunut: järjestäjä tarjoaa vapautuneen paikan ensin varasijalle.
export function ilmoittautumisenPaikka(tila, { osallistujia, varalla }) {
  if (!tila?.maksimi) return 'paikka';
  if (osallistujia < tila.maksimi && varalla === 0) return 'paikka';
  return varalla < (tila.varasijat || 0) ? 'varasija' : 'taynna';
}

// --- Lomakkeen asetukset (KISANSPEKSIT) ---

const HELSINKI = 'Europe/Helsinki';

// Helsingin seinäkellon aika UTC-hetkeksi (kesä- ja talviaika huomioiden).
export function helsinginHetki(vuosi, kuukausi, paiva, tunti = 0, minuutti = 0) {
  const arvio = Date.UTC(vuosi, kuukausi - 1, paiva, tunti, minuutti);
  const osat = new Intl.DateTimeFormat('en-GB', {
    timeZone: HELSINKI, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date(arvio));
  const o = Object.fromEntries(osat.map((p) => [p.type, Number(p.value)]));
  const siirtyma = Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute) - arvio;
  return new Date(arvio - siirtyma);
}

// Lomakkeen sulkeutumishetki: ILMOITTAUTUMINEN_PAATTYY ("15.11.2026", "15.11.2026 18:00", "2026-11-15 18:00")
// Helsingin aikaa; pelkkä päivä tai klo 00:00 (Sheetsin päivämäärävalitsin, ScoringLibin muoto p.k.vvvv hh:mm) = päivän loppuun. Ilman asetusta kilpailupäivän alkuun (edellisen päivän loppuun).
// Ei koskaan myöhemmin kuin kilpailun alku: ensimmäinen kilpailupäivä klo aloitusAika (ALOITUS_AIKA, "16:30:00"),
// ilman sitä klo 10. Asetuksen kellonaika on siis voimassa, kunhan se ei ole kisan alun jälkeen (kirjoitusvirhe).
export function ilmoittautumisenTakaraja(asetus, alkuPvm, aloitusAika = '') {
  const alku = parsiPaivamaara(alkuPvm);
  const klo = String(aloitusAika ?? '').trim().match(/^(\d{1,2})[:.](\d{2})/);
  const [tunti, minuutti] = klo && Number(klo[1]) < 24 && Number(klo[2]) < 60 ? [Number(klo[1]), Number(klo[2])] : [10, 0];
  const viimeistaan = alku ? helsinginHetki(alku.getFullYear(), alku.getMonth() + 1, alku.getDate(), tunti, minuutti) : null;
  const asetettu = asetuksenTakaraja(asetus);
  if (asetettu) return viimeistaan && viimeistaan < asetettu ? viimeistaan : asetettu;
  return alku ? helsinginHetki(alku.getFullYear(), alku.getMonth() + 1, alku.getDate()) : null;
}

function asetuksenTakaraja(asetus) {
  const teksti = valit(asetus);
  if (teksti) {
    const [paivaOsa, aikaOsa] = teksti.split(/\s+|T/);
    const paiva = parsiPaivamaara(paivaOsa);
    if (paiva) {
      const aika = String(aikaOsa || '').match(/^(\d{1,2})[:.](\d{2})/);
      if (aika && (Number(aika[1]) || Number(aika[2]))) return helsinginHetki(paiva.getFullYear(), paiva.getMonth() + 1, paiva.getDate(), Number(aika[1]), Number(aika[2]));
      return helsinginHetki(paiva.getFullYear(), paiva.getMonth() + 1, paiva.getDate() + 1);
    }
  }
  return null;
}

// Takaraja näytettäväksi Helsingin aikaa ("1.3.2027 klo 18.00").
export function muotoileTakaraja(takaraja, locale = 'fi') {
  if (!takaraja) return '';
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'fi-FI', {
    timeZone: HELSINKI, day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit'
  }).format(takaraja);
}

// Sarjavalikko: ILMOITTAUTUMISEN_SARJAT pilkuilla tai puolipisteillä erotettuna; tyhjä = vapaa teksti.
export function lomakkeenSarjat(asetus) {
  return [...new Set(String(asetus ?? '').split(/[,;]/).map(valit).filter(Boolean))];
}

// Ei-negatiivinen kokonaisluku (desimaali pyöristetään alas, myös suomalainen 2,5) tai 0 (tyhjä tai virheellinen).
const kokonaisluku = (arvo) => {
  const luku = Number(valit(arvo).replace(',', '.'));
  return Number.isFinite(luku) && luku > 0 ? Math.floor(luku) : 0;
};

// ILMOITTAUTUMISTAPA vertailtavaksi: isot kirjaimet, Ä/Ö → A/O, ilman välejä ja viivoja ("Paikan päällä" → PAIKANPAALLA).
export function ilmoittautumistapa(arvo) {
  return valit(arvo).toUpperCase().replace(/Ä/g, 'A').replace(/Ö/g, 'O').replace(/[\s_-]+/g, '');
}

// Lomakkeen tila KISANSPEKSIT-riveistä: { kaytossa, paikanPaalla, auki, paattynyt, takaraja, sarjat, maksimi, varasijat }. maksimi 0 = ei rajaa. Lomake on käytössä vain arvolla
// ILMOITTAUTUMISTAPA = LOMAKE, ja auki rekisterin alkupäivään (tai ILMOITTAUTUMINEN_PAATTYY-hetkeen, enintään kisan alkuun) asti.
export function lomakkeenTila(speksiRivit, alkuPvm, nyt = new Date()) {
  const tapa = ilmoittautumistapa(speksiArvo(speksiRivit, 'ILMOITTAUTUMISTAPA'));
  const kaytossa = tapa === 'LOMAKE';
  const takaraja = ilmoittautumisenTakaraja(speksiArvo(speksiRivit, 'ILMOITTAUTUMINEN_PAATTYY'), alkuPvm, speksiArvo(speksiRivit, 'ALOITUS_AIKA'));
  return {
    kaytossa,
    // PAIKAN PÄÄLLÄ: ilmoittautuminen kisapaikalla ennen kilpailua, ei ennakkoilmoittautumista (ei painiketta eikä linkkiä)
    paikanPaalla: tapa === 'PAIKANPAALLA',
    auki: kaytossa && Boolean(takaraja) && nyt < takaraja,
    // Takaraja ohi (myös Suomisport-ilmoittautumisessa: Info-sivu ei silloin tarjoa ilmoittautumislinkkiä)
    paattynyt: Boolean(takaraja) && nyt >= takaraja,
    takaraja,
    sarjat: lomakkeenSarjat(speksiArvo(speksiRivit, 'ILMOITTAUTUMISEN_SARJAT')),
    maksimi: kokonaisluku(speksiArvo(speksiRivit, 'ILMOITTAUTUMISEN_MAKSIMI')),
    varasijat: kokonaisluku(speksiArvo(speksiRivit, 'ILMOITTAUTUMISEN_VARASIJAT'))
  };
}

// --- Lomakkeen kentät (frontend ja api/ilmoittaudu.js) ---

export const KENTTA_MAKS = { sukunimi: 60, etunimi: 60, sarja: 30, seura: 60, sahkoposti: 120, puhelin: 30, lisatietoja: 500 };
const SAHKOPOSTI = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const puhdas = (t, maks) => valit([...String(t ?? '')].filter((c) => c >= ' ' && c !== '\u007f').join('')).slice(0, maks);
// Taulukkoon ei kirjoiteta kaavaksi tulkittavaa tekstiä (=, +, -, @ alussa), vaikka kirjoitus on RAW.
const eiKaavaa = (t) => t.replace(/^[=+\-@]+/, '').trim();

// Siistityt kentät ja virheet { kentat, virheet: { kentta: 'koodi' } }. sarjat: sallitut sarjat (tyhjä = vapaa).
export function tarkistaLomake(syote, sarjat = []) {
  const k = {};
  for (const [nimi, maks] of Object.entries(KENTTA_MAKS)) k[nimi] = eiKaavaa(puhdas(syote?.[nimi], maks));
  const virheet = {};
  if (!k.sukunimi) virheet.sukunimi = 'pakollinen';
  if (!k.etunimi) virheet.etunimi = 'pakollinen';
  if (!k.sarja) virheet.sarja = 'pakollinen';
  else if (sarjat.length && !sarjat.some((s) => s.toUpperCase() === k.sarja.toUpperCase())) virheet.sarja = 'tuntematon';
  if (!k.seura) virheet.seura = 'pakollinen';
  if (!k.sahkoposti) virheet.sahkoposti = 'pakollinen';
  else if (!SAHKOPOSTI.test(k.sahkoposti)) virheet.sahkoposti = 'virheellinen';
  if (syote?.suostumus !== true) virheet.suostumus = 'pakollinen';
  if (sarjat.length && !virheet.sarja) k.sarja = sarjat.find((s) => s.toUpperCase() === k.sarja.toUpperCase());
  return { kentat: k, virheet };
}

// Kokonaan pienillä tai isoilla kirjoitettu nimen osa alkukirjaimet isoiksi, muuten kirjoitusasu säilyy
// (McDonald, von Wright). Sama sääntö ScoringLibin Ilmoittautumiset.muotoileNimi:ssä.
export function muotoileNimi(teksti) {
  const t = valit(teksti);
  if (t !== t.toLowerCase() && t !== t.toUpperCase()) return t;
  return t.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, eteen, kirjain) => eteen + kirjain.toUpperCase());
}

// Nimi pääsivun muotoon kuten Suomisport-tuonnissa: "Sukunimi Etunimi".
export function lomakkeenNimi(sukunimi, etunimi) {
  return valit(`${muotoileNimi(sukunimi)} ${muotoileNimi(etunimi)}`);
}
