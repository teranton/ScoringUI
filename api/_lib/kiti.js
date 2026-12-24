// api/_lib/kiti.js
// Ampumaurheiluliiton Kiti (ScoringLib SuomiSport.js getKitiSession / fetchAllRefereeStatusesParallel ja
// Kiti.js postResultsToCompetition): tuomarikorttien tarkistus Sportti-ID:llä ja tulosten lähetys Kitin kilpailuun.
// Kirjautuminen on Djangon lomakekirjautuminen: haetaan csrftoken-eväste, lähetetään tunnus ja salasana, ja
// istunto on sessionid-eväste. Tunnukset ovat palvelimen ympäristössä (KITI_USERNAME, KITI_PASSWORD), eivät selaimessa.
//
// Kaksi osoitetta, kuten ScoringLibissä: tuomarikortit luetaan tuotannosta (KITI_TUOMARIT_URL), tulokset lähetetään
// oletuksena testipalveluun (KITI_TULOKSET_URL), jotta kokeilu esikatselusta ei mene liiton oikeaan järjestelmään.
// Tulosten lähettäminen tuotantoon on Teron erillinen päätös: KITI_TULOKSET_URL=https://kiti.ampumaurheiluliitto.fi.

export const KITI_TUOTANTO = 'https://kiti.ampumaurheiluliitto.fi';
export const KITI_TESTI = 'https://kiti-testi.ampumaurheiluliitto.fi';
const SALLITUT_OSOITTEET = new Set([KITI_TUOTANTO, KITI_TESTI]);
const KAYTTAJA_AGENTTI = 'Mozilla/5.0 (compatible; TT-Tulospalvelu)';
const RINNAKKAIN = 6;
const AIKARAJA_MS = 15000;
const aikaraja = () => AbortSignal.timeout(AIKARAJA_MS);
export const MAKS_TARKISTETTAVIA = 500;

export class KitiVirhe extends Error {
  constructor(status, viesti) {
    super(viesti);
    this.status = status;
  }
}

function osoite(arvo, oletus) {
  const o = String(arvo || oletus).trim().replace(/\/+$/, '');
  // Vain liiton palvelimet: tunnukset eivät saa lähteä muualle, vaikka ympäristömuuttuja olisi väärin.
  if (!SALLITUT_OSOITTEET.has(o)) throw new KitiVirhe(500, `Kitin osoite ei kelpaa: ${o}`);
  return o;
}

export function kitiAsetukset(env = process.env) {
  return {
    kayttaja: String(env.KITI_USERNAME || '').trim(),
    salasana: String(env.KITI_PASSWORD || ''),
    tuomaritUrl: osoite(env.KITI_TUOMARIT_URL, KITI_TUOTANTO),
    tuloksetUrl: osoite(env.KITI_TULOKSET_URL, KITI_TESTI)
  };
}

/** Set-Cookie-otsakkeista "nimi=arvo"-parit (ilman attribuutteja). */
function evasteet(vastaus) {
  const rivit = typeof vastaus.headers.getSetCookie === 'function'
    ? vastaus.headers.getSetCookie()
    : [vastaus.headers.get('set-cookie')].filter(Boolean);
  return rivit.map((r) => String(r).split(';')[0].trim()).filter(Boolean);
}

function yhdista(...listat) {
  const kartta = new Map();
  for (const pari of listat.flat()) {
    const i = pari.indexOf('=');
    if (i > 0) kartta.set(pari.slice(0, i), pari.slice(i + 1));
  }
  return kartta;
}

/** Kirjautuu Kitiin: { pohja, evaste, csrf }. Heittää KitiVirhe, jos tunnukset puuttuvat tai eivät kelpaa. */
export async function kirjaudu(tiedot, { hae = fetch } = {}) {
  try {
    return await kirjauduSisaan(tiedot, hae);
  } catch (e) {
    if (e instanceof KitiVirhe) throw e;
    throw new KitiVirhe(502, `Kitiin ei saada yhteyttä (${tiedot.pohja}).`);
  }
}

async function kirjauduSisaan({ pohja, kayttaja, salasana }, hae) {
  if (!kayttaja || !salasana) throw new KitiVirhe(503, 'Kitin tunnukset puuttuvat palvelimelta (KITI_USERNAME, KITI_PASSWORD).');
  const kirjautumisUrl = `${pohja}/auth/login/`;
  const otsakkeet = { 'User-Agent': KAYTTAJA_AGENTTI, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'fi-FI,fi;q=0.9' };
  const eka = await hae(kirjautumisUrl, { method: 'GET', headers: otsakkeet, redirect: 'manual', signal: aikaraja() });
  const alku = yhdista(evasteet(eka));
  const csrf = alku.get('csrftoken') || '';
  const evasteTeksti = (k) => [...k].map(([n, v]) => `${n}=${v}`).join('; ');
  const runko = new URLSearchParams({ csrfmiddlewaretoken: csrf, username: kayttaja, password: salasana, next: '/#' });
  const toka = await hae(kirjautumisUrl, {
    method: 'POST',
    headers: { ...otsakkeet, Cookie: evasteTeksti(alku), 'Content-Type': 'application/x-www-form-urlencoded', Referer: kirjautumisUrl, 'X-CSRFToken': csrf },
    body: runko.toString(),
    redirect: 'manual',
    signal: aikaraja()
  });
  const kaikki = yhdista([...alku].map(([n, v]) => `${n}=${v}`), evasteet(toka));
  if (!kaikki.get('sessionid')) throw new KitiVirhe(502, 'Kitin kirjautuminen epäonnistui. Tarkista KITI_USERNAME ja KITI_PASSWORD.');
  return { pohja, evaste: evasteTeksti(kaikki), csrf: kaikki.get('csrftoken') || csrf };
}

function apiOtsakkeet(istunto, lisa = {}) {
  return {
    Accept: 'application/json', 'User-Agent': KAYTTAJA_AGENTTI, Cookie: istunto.evaste,
    'X-CSRFToken': istunto.csrf, Referer: `${istunto.pohja}/`, ...lisa
  };
}

async function haeJson(hae, url, istunto) {
  let v;
  try {
    v = await hae(url, { headers: apiOtsakkeet(istunto), signal: aikaraja() });
  } catch {
    return { virhe: 'yhteys' };
  }
  if (!v.ok) return { virhe: v.status };
  try {
    return { data: await v.json() };
  } catch {
    return { virhe: 'json' };
  }
}

/**
 * Haulikon tuomarikortti ansioista (info[].type = merit): taso YT / I / II ja voimassaolo. Sama päättely kuin
 * ScoringLibin fetchAllRefereeStatusesParallel.
 */
export function tuomarikortti(info, nyt = new Date()) {
  // Päivä Suomen aikaa: kortti on voimassa viimeisen päivänsä loppuun.
  const tanaan = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Helsinki' }).format(nyt);
  const kortit = [];
  for (const kohta of Array.isArray(info) ? info : []) {
    if (kohta?.type !== 'merit' || !kohta.value) continue;
    const t = String(kohta.value).toUpperCase();
    if (!t.includes('HAULIKKO')) continue;
    const tama = t.includes('YLITUOMARI') ? 'YT' : (t.includes('II-LUOKAN') || t.includes('II LUOKAN')) ? 'II' : (t.includes('I-LUOKAN') || t.includes('I LUOKAN')) ? 'I' : '';
    if (!tama) continue;
    const loppu = String(kohta.date_end || '').slice(0, 10);
    kortit.push({ taso: tama, voimassa: loppu, ok: !loppu || loppu >= tanaan });
  }
  // Voimassa oleva ensin, sitten pisimpään voimassa ollut: vanha kortti listan lopussa ei kumoa uutta.
  kortit.sort((a, b) => Number(b.ok) - Number(a.ok) || (b.voimassa || '9999').localeCompare(a.voimassa || '9999'));
  const paras = kortit[0];
  if (!paras) return { tila: 'EI_KORTTIA', teksti: 'Ei digikorttia (Haulikko)', taso: '', voimassa: '' };
  const { taso, voimassa } = paras;
  const vanhentunut = !paras.ok;
  return {
    tila: vanhentunut ? 'VANHENTUNUT' : 'VOIMASSA',
    teksti: `Tuomari: ${taso} (Haulikko)${vanhentunut ? ' (VANHENTUNUT)' : ''}`,
    taso,
    voimassa
  };
}

/** Tuomarikortit Sportti-ID:ille: { [id]: { tila, teksti, taso, voimassa } }. */
export async function tuomarikortit(sporttiIdt, istunto, { hae = fetch, nyt = new Date() } = {}) {
  const tulos = {};
  const idt = [...new Set((sporttiIdt || []).map((x) => String(x || '').trim()).filter((x) => /^\d{1,12}$/.test(x)))];
  for (let i = 0; i < idt.length; i += RINNAKKAIN) {
    await Promise.all(idt.slice(i, i + RINNAKKAIN).map(async (sid) => {
      const haku = await haeJson(hae, `${istunto.pohja}/api/athletes/?search=${encodeURIComponent(sid)}&limit=10&page=1`, istunto);
      if (haku.virhe) { tulos[sid] = { tila: 'VIRHE', teksti: 'Haku epäonnistui' }; return; }
      const osumat = haku.data?.results || [];
      // Vain täsmälleen sama Sportti-ID: vapaan tekstihaun ensimmäinen osuma voi olla toinen urheilija.
      const osuma = osumat.find((a) => String(a.sport_id || '').trim() === sid);
      if (!osuma?.id) { tulos[sid] = { tila: 'EI_PROFIILIA', teksti: 'Ei Kiti-profiilia' }; return; }
      const tiedot = await haeJson(hae, `${istunto.pohja}/api/athletes/${encodeURIComponent(osuma.id)}/`, istunto);
      if (tiedot.virhe) { tulos[sid] = { tila: 'VIRHE', teksti: 'Tietojen haku epäonnistui' }; return; }
      tulos[sid] = tuomarikortti(tiedot.data?.info, nyt);
    }));
  }
  return tulos;
}

const normalisoi = (arvo) => String(arvo || '').trim().toLowerCase();

async function hakemisto(hae, url, istunto) {
  const v = await haeJson(hae, url, istunto);
  if (v.virhe) throw new KitiVirhe(502, `Kitin luettelon haku epäonnistui (${v.virhe}): ${url.split('?')[0]}`);
  const kartta = {};
  for (const x of v.data?.results || []) {
    if (x.id && x.name) kartta[normalisoi(x.name)] = x.id;
    if (x.id && x.abbreviation) kartta[normalisoi(x.abbreviation)] = x.id;
  }
  return kartta;
}

function apiVirhe(status, teksti) {
  try {
    const data = JSON.parse(teksti);
    return Object.entries(data).map(([k, v]) => `${k}: ${v}`).join('; ') || `HTTP ${status}`;
  } catch {
    return `HTTP ${status}: ${String(teksti).slice(0, 300)}`;
  }
}

/**
 * Lähettää tulosrivit (src/hallinta/logiikka/kiti.js kitiRivit) Kitin kilpailuun. Rivit lähetetään yksi kerrallaan,
 * kuten ScoringLibissä; virheellinen rivi ei estä muita. Kitin tulokset jäävät hyväksymättä ja piiloon
 * (approved: false, public: false), joten liitto hyväksyy ne Kitissä.
 * @returns {Promise<Array<{ rivi, ok, status, virhe }>>}
 */
export async function lahetaTulokset(kitiKilpailu, rivit, istunto, { hae = fetch, aikaraja: budjetti = 40000, nyt = Date.now } = {}) {
  const alku = nyt();
  const urheilijat = {};
  const idt = new Set();
  for (const r of rivit) {
    if (r.sport_id) idt.add(String(r.sport_id).trim());
    for (const j of String(r.team_members || '').split(',').map((x) => x.trim()).filter(Boolean)) idt.add(j);
  }
  const idLista = [...idt];
  for (let i = 0; i < idLista.length; i += RINNAKKAIN) {
    await Promise.all(idLista.slice(i, i + RINNAKKAIN).map(async (sid) => {
      const v = await haeJson(hae, `${istunto.pohja}/api/athletes/?search=${encodeURIComponent(sid)}&limit=10&page=1`, istunto);
      const osumat = v.data?.results || [];
      // Vain täsmälleen sama Sportti-ID: vapaan tekstihaun ensimmäinen osuma voi olla toinen urheilija.
      const osuma = osumat.find((a) => String(a.sport_id || '').trim() === sid);
      if (osuma?.id) urheilijat[sid] = osuma.id;
    }));
  }
  const sarjat = await hakemisto(hae, `${istunto.pohja}/api/categories/?limit=1000`, istunto);
  const seurat = await hakemisto(hae, `${istunto.pohja}/api/organizations/?limit=1000`, istunto);

  const tulos = [];
  for (const [i, r] of rivit.entries()) {
    const rivi = { rivi: i + 1, ok: false, status: 0, virhe: '' };
    // Funktion aikaraja: loput palautetaan lähettämättöminä, jotta uusi yritys lähettää vain ne.
    if (nyt() - alku > budjetti) {
      tulos.push({ ...rivi, virhe: 'Ei lähetetty (aikaraja): lähetä puuttuvat uudelleen', lahettamatta: true });
      continue;
    }
    try {
      const sid = String(r.sport_id || '').trim();
      const jasenet = String(r.team_members || '').split(',').map((x) => x.trim()).filter(Boolean);
      const joukkue = jasenet.length > 0;
      const urheilija = sid ? urheilijat[sid] : null;
      const jasenIdt = jasenet.map((j) => urheilijat[j]);
      const sarja = sarjat[normalisoi(r.category)];
      const seura = seurat[normalisoi(r.organization)];
      if (!joukkue && !urheilija) throw new Error(`Urheilijaa ei löydy Sportti-ID:llä ${sid || '(tyhjä)'}`);
      if (joukkue && jasenIdt.some((x) => !x)) throw new Error('Joukkueen jäsentä ei löydy Sportti-ID:llä');
      if (!sarja) throw new Error(`Sarjaa ei löydy Kitistä: ${r.category || '(tyhjä)'}`);
      if (!seura && r.organization) throw new Error(`Seuraa ei löydy Kitistä: ${r.organization}`);
      const runko = {
        competition: kitiKilpailu,
        athlete: joukkue ? null : urheilija,
        team_members: jasenIdt,
        first_name: joukkue ? null : String(r.first_name || ''),
        last_name: joukkue ? null : String(r.last_name || ''),
        organization: seura || null,
        category: sarja,
        result: r.result === '' || r.result == null ? null : String(r.result),
        position: r.position === '' || r.position == null ? null : Number(r.position),
        result_code: String(r.result_code || ''),
        team: joukkue,
        approved: false,
        public: false
      };
      const v = await hae(`${istunto.pohja}/api/results/`, {
        method: 'POST',
        headers: apiOtsakkeet(istunto, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(runko),
        signal: aikaraja()
      });
      rivi.status = v.status;
      if (!v.ok) throw new Error(apiVirhe(v.status, await v.text()));
      rivi.ok = true;
    } catch (e) {
      rivi.virhe = e.message || String(e);
    }
    tulos.push(rivi);
  }
  return tulos;
}

/** Rivien perustarkistus ennen lähetystä: ei liikaa rivejä, kentät tekstinä. */
export function tarkistaRivit(rivit) {
  if (!Array.isArray(rivit) || !rivit.length) throw new KitiVirhe(400, 'rivit puuttuvat');
  if (rivit.length > 2000) throw new KitiVirhe(400, 'Liikaa rivejä');
  const kentat = ['position', 'sport_id', 'team_members', 'team_name', 'last_name', 'first_name', 'category', 'organization', 'result', 'result_code'];
  return rivit.map((r) => Object.fromEntries(kentat.map((k) => [k, r?.[k] == null ? '' : String(r[k]).slice(0, 500)])));
}
