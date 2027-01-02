// Mobiilikirjaus tietokantakisoissa: Google Sheets API:n request-funktio, jonka takana on Neon. api/kirjaus.js ja
// laitteet toimivat siis samoin kuin taulukkokisoissa (sama protokolla, simulaattori ja testit).
// - Laitteiden välilehdet (MOBIILI Rata N, MOBIILI Layout N, MOBIILI_LOKI, MOBIILI_LAITTEET, MOBIILI_RYHMAT) ovat
//   kirjaus_valilehti-rivejä (003_mobiilikirjaus.sql), ja api/kirjaus.js luo ne addSheetillä kuten taulukossa.
// - Pääsivu OSALLISTUJAT+TULOKSET, KISANSPEKSIT ja aikataulut muodostetaan kisan mallista (vain luku). Pääsivun
//   tulossoluun kirjoitus (MOBIILI_TULOKSET = SUORAAN) menee tulos-tauluun; muut kirjoitukset niihin torjutaan kuten
//   suojattu alue.
// - batchUpdate on atominen ja kisan kirjoitukset jonoutuvat kilpailurivin lukolle (sama kuin api/hallinta.js).
// - Muisti ja työ: kisan malli ja siitä muodostetut välilehdet pidetään muistissa kisan version mukaan (laitteiden
//   välilehdet eivät kasvata versiota, 012_kirjaus_loki.sql), ja tallennus lukee ja kirjoittaa vain ne välilehdet,
//   joihin pyyntö koskee. MOBIILI_LOKIin vain lisätään rivejä (api/_lib/kirjausLoki.js); sitä ei lueta tallennuksessa.
import { lueKisa } from './kisaMalli.js';
import { MuistiTaulukko, googleVirhe } from './muistiTaulukko.js';
import { kisanValilehdet } from './tietokantaValilehdet.js';
import { asiakkaanKysyja, kysy as oletusKysy, transaktio } from './tietokanta.js';
import { PAA_VALILEHTI } from './kirjausRyhma.js';
import { AIKATAULU_VALILEHDET } from './kirjausData.js';
import { LOKI_VALILEHTI, lisaaLokiin, lokinRivit, riviJsoniksi } from './kirjausLoki.js';

// Mallista muodostettujen välilehtien tunnukset; tallennetut välilehdet saavat api/kirjaus.js:n antamat (satunnaiset) id:t.
const MALLIN_VALILEHDET = { [PAA_VALILEHTI]: 1, KISANSPEKSIT: 2, Aikataulu: 3, 'Aikataulu La': 4, 'Aikataulu Su': 5 };
export const MOBIILI_MUOKKAAJA = 'mobiili';


// Pääsivu kuten mallipohjassa: otsikkorivi (NRO, NIMI, SARJA, SEURA, RYHMÄ, Ilmoittautunut, tulossarakkeet 1..N) ja
// rivi per ampuja. Vapaat paikat (numero nimenä) mukana kuten taulukossa.
export function paaValilehti(kisa) {
  const sarakkeet = kisa.asemat.map((a) => a.nro).sort((a, b) => a - b);
  const otsikko = ['NRO', 'NIMI', 'SARJA', 'SEURA', 'RYHMÄ', 'Ilmoittautunut', ...sarakkeet.map(String)];
  const rivit = [...kisa.osallistujat]
    .filter((o) => o.numero != null)
    .sort((a, b) => a.numero - b.numero)
    .map((o) => [o.numero, o.nimi || '', o.sarja || '', o.seura || '', o.ryhma ?? '', o.tila === 'PERUTTU' ? 'PERUTTU' : '',
      ...sarakkeet.map((nro) => o.tulokset?.[nro] ?? '')]);
  return { otsikko, sarakkeet, rivit: [otsikko, ...rivit] };
}

function mallinValilehdet(kisa) {
  const { rivit } = paaValilehti(kisa);
  const valilehdet = { [PAA_VALILEHTI]: { id: MALLIN_VALILEHDET[PAA_VALILEHTI], rivit } };
  // Rivit suoraan samassa muodossa kuin CSV:n jäsennys antaisi (tekstiä, rivit yhtä leveitä), ilman CSV-kierrosta.
  const { rivitByName } = kisanValilehdet(kisa, ['KISANSPEKSIT', ...AIKATAULU_VALILEHDET], { muoto: 'rivit' });
  for (const [nimi, taulukonRivit] of Object.entries(rivitByName)) {
    valilehdet[nimi] = { id: MALLIN_VALILEHDET[nimi], rivit: taulukonRivit };
  }
  return valilehdet;
}

// Kisan malli ja siitä muodostetut välilehdet kisan version mukaan. Pyyntö ei muuta niitä paikallaan (MuistiTaulukko
// kopioi muutetut välilehdet ja rivit), joten sama olio kelpaa seuraavalle pyynnölle.
const MALLIT_MUISTISSA = 20;
const mallit = new Map();

async function kisanMalli(kysy, kilpailuId, versio) {
  const tallessa = mallit.get(kilpailuId);
  if (tallessa && tallessa.versio === versio) return tallessa;
  const kisa = await lueKisa(kysy, kilpailuId);
  if (!kisa) return null;
  // Avaimena luetun kilpailurivin versio: lueKisa lukee sen ennen muita tauluja, joten malli ei ole versiotaan vanhempi.
  const malli = { versio: kisa.kilpailu.versio, kisa, mallista: mallinValilehdet(kisa) };
  mallit.delete(kilpailuId);
  mallit.set(kilpailuId, malli);
  if (mallit.size > MALLIT_MUISTISSA) mallit.delete(mallit.keys().next().value);
  return malli;
}

// Testit.
export function tyhjennaMallit() {
  mallit.clear();
}

const MALLIN_NIMET = new Set([PAA_VALILEHTI, 'KISANSPEKSIT', ...AIKATAULU_VALILEHDET]);
const MALLIN_IDT = new Set(Object.values(MALLIN_VALILEHDET));

// Tallennetut välilehdet ilman rivejä (metatiedot ja tallennuksen koskemattomat välilehdet).
async function tallennettujenTiedot(kysy, kilpailuId) {
  const rivit = await kysy('select nimi, tab_id, sarakkeita from kirjaus_valilehti where kilpailu_id = $1', [kilpailuId]);
  return rivit.map((r) => ({ nimi: r.nimi, id: r.tab_id, ...(r.sarakkeita ? { sarakkeita: r.sarakkeita } : {}) }));
}

// Nimetyt tallennetut välilehdet riveineen. MOBIILI_LOKIn tietorivit tulevat kirjaus_loki-taulusta otsikon perään.
async function tallennetut(kysy, kilpailuId, nimet) {
  if (!nimet.length) return {};
  const rivit = await kysy('select nimi, tab_id, sarakkeita, rivit from kirjaus_valilehti where kilpailu_id = $1 and nimi = any($2::text[])',
    [kilpailuId, nimet]);
  const tulos = Object.fromEntries(rivit.map((r) => [r.nimi, { id: r.tab_id, rivit: r.rivit, ...(r.sarakkeita ? { sarakkeita: r.sarakkeita } : {}) }]));
  if (tulos[LOKI_VALILEHTI]) tulos[LOKI_VALILEHTI].rivit = [...tulos[LOKI_VALILEHTI].rivit.slice(0, 1), ...(await lokinRivit(kysy, kilpailuId))];
  return tulos;
}

// batchUpdaten pyyntöjen koskemat välilehdet (tunnukset) ja uusien välilehtien nimet.
function pyynnonKohteet(data) {
  const idt = new Set();
  const uudet = new Set();
  for (const r of data?.requests || []) {
    if (r.addSheet) uudet.add(r.addSheet.properties?.title);
    const id = r.updateCells?.start?.sheetId ?? r.appendCells?.sheetId ?? r.appendDimension?.sheetId;
    if (id !== undefined) idt.add(id);
  }
  return { idt, uudet };
}

// Lokiin saa tallennuksessa vain lisätä rivejä ja kirjoittaa otsikkorivin (api/kirjaus.js varmista): silloin lokin
// tietorivejä ei tarvitse lukea. Muu muutos (ei käytössä) luetaan ja kirjoitetaan kokonaan.
function lokiLisayksina(data, lokiId) {
  return (data?.requests || []).every((r) => !r.updateCells || r.updateCells.start.sheetId !== lokiId
    || (r.updateCells.start.rowIndex === 0 && r.updateCells.rows.length <= 1));
}

function taulukko(tunnus, valilehdet, otsikko) {
  const t = new MuistiTaulukko({ id: tunnus, otsikko, viive: 0, kiintio: null });
  t.valilehdet = valilehdet;
  t.seuraavaId = 1000;
  return t;
}

// Pyynnön välilehdet: batchGet ja solujen luku nimeävät ne alueissa ('Nimi'!A1:B).
function alueidenValilehdet(u) {
  return u.searchParams.getAll('ranges').map((alue) => {
    const m = decodeURIComponent(alue).match(/^'((?:[^']|'')+)'/);
    return m ? m[1].replace(/''/g, "'") : alue;
  });
}

// Pääsivun muuttuneet tulossolut → tulos-taulu. Muut pääsivun muutokset torjutaan.
async function kirjoitaTulokset(db, kisa, ennen, jalkeen, kayttaja) {
  const { otsikko, sarakkeet } = paaValilehti(kisa);
  const ampujat = new Map(kisa.osallistujat.map((o) => [o.numero, o]));
  const muutokset = [];
  const pituus = Math.max(ennen.length, jalkeen.length);
  for (let r = 1; r < pituus; r++) {
    const vanha = ennen[r] || [];
    const uusi = jalkeen[r] || [];
    for (let c = 0; c < Math.max(vanha.length, uusi.length); c++) {
      const a = vanha[c] ?? '';
      const b = uusi[c] ?? '';
      if (a === b || (a !== '' && b !== '' && String(a) === String(b))) continue;
      const sarake = c >= 6 ? sarakkeet[c - 6] : undefined;
      const ampuja = ampujat.get(Number(vanha[0]));
      const osumat = typeof b === 'number' ? b : Number(String(b).replace(',', '.'));
      if (sarake === undefined || !ampuja || b === '' || !Number.isInteger(osumat)) {
        throw googleVirhe(400, `You are trying to edit a protected cell or object. (${otsikko[c] ?? c}, rivi ${r + 1})`);
      }
      muutokset.push({ osallistuja: ampuja, sarake, osumat });
    }
  }
  for (const m of muutokset) {
    const { rows: [vanha] } = await db.query('select * from tulos where osallistuja_id = $1 and asema_nro = $2 for update', [m.osallistuja.id, m.sarake]);
    const { rows: [uusi] } = vanha
      ? await db.query(`update tulos set osumat = $3, versio = versio + 1, muokattu = now(), muokkaaja = $4
          where osallistuja_id = $1 and asema_nro = $2 returning *`, [m.osallistuja.id, m.sarake, m.osumat, kayttaja])
      : await db.query(`insert into tulos (osallistuja_id, asema_nro, osumat, muokkaaja) values ($1, $2, $3, $4) returning *`,
        [m.osallistuja.id, m.sarake, m.osumat, kayttaja]);
    await db.query(`insert into muutosloki (kilpailu_id, taulu, avain, vanha, uusi, kayttaja) values ($1, 'tulos', $2, $3, $4, $5)`,
      [kisa.kilpailu.id, { osallistuja_id: m.osallistuja.id, asema_nro: m.sarake }, vanha || null, uusi, kayttaja]);
  }
}

// Lokin lisäykset: appendCells lisää rivit välilehden loppuun, joten uudet rivit ovat lopussa (niiden määrä pyynnöistä).
// Otsikko ja leveys kirjoitetaan vain uudelle tai muuttuneelle välilehdelle.
async function kirjoitaLoki(db, kilpailuId, data, tab, vanha) {
  const lisatyt = (data?.requests || []).filter((r) => r.appendCells?.sheetId === tab.id).reduce((n, r) => n + r.appendCells.rows.length, 0);
  await lisaaLokiin(db, kilpailuId, tab.rivit.slice(tab.rivit.length - lisatyt));
  const otsikko = JSON.stringify(tab.rivit.slice(0, tab.rivit.length - lisatyt).slice(0, 1).map(riviJsoniksi));
  if (!vanha) {
    await db.query('insert into kirjaus_valilehti (kilpailu_id, nimi, tab_id, sarakkeita, rivit) values ($1, $2, $3, $4, $5::jsonb)',
      [kilpailuId, LOKI_VALILEHTI, tab.id, tab.sarakkeita ?? null, otsikko]);
  } else if (otsikko !== JSON.stringify(vanha.rivit.slice(0, 1).map(riviJsoniksi)) || (tab.sarakkeita ?? null) !== (vanha.sarakkeita ?? null)) {
    await db.query('update kirjaus_valilehti set rivit = $3::jsonb, sarakkeita = $4, muokattu = now() where kilpailu_id = $1 and nimi = $2',
      [kilpailuId, LOKI_VALILEHTI, otsikko, tab.sarakkeita ?? null]);
  }
}

async function batchUpdate(kilpailuId, tunnus, data) {
  return transaktio(async (db) => {
    const kysy = asiakkaanKysyja(db);
    const [lukko] = await kysy('select id, versio from kilpailu where id = $1 for update', [kilpailuId]);
    if (!lukko) throw googleVirhe(404, 'Requested entity was not found.');
    const { idt, uudet } = pyynnonKohteet(data);
    // Kisan malli vain, kun pyyntö koskee mallin välilehteä (pääsivun tulos, MOBIILI_TULOKSET = SUORAAN). Kilpailurivin
    // lukko pitää version paikallaan, joten muistissa oleva saman version malli on ajan tasalla.
    const malli = [...idt].some((id) => MALLIN_IDT.has(id)) || [...uudet].some((n) => MALLIN_NIMET.has(n))
      ? await kisanMalli(kysy, kilpailuId, lukko.versio)
      : null;
    const mallista = malli?.mallista || {};
    // Kilpailurivin lukko sarjoittaa kisan kaikki kirjoitukset (myös api/hallinta.js), joten välilehtiä ei lukita erikseen.
    const tiedot = await tallennettujenTiedot(kysy, kilpailuId);
    const loki = tiedot.find((x) => x.nimi === LOKI_VALILEHTI);
    const lokiLisayksin = !loki || lokiLisayksina(data, loki.id);
    // Luetaan vain välilehdet, joihin pyyntö koskee; lokista vain otsikkorivi, kun siihen vain lisätään.
    const luettavat = tiedot.filter((x) => idt.has(x.id) && !(x === loki && lokiLisayksin)).map((x) => x.nimi);
    const ennen = await tallennetut(kysy, kilpailuId, luettavat);
    if (loki && lokiLisayksin && idt.has(loki.id)) {
      const [otsikko] = await kysy('select rivit -> 0 as otsikko from kirjaus_valilehti where kilpailu_id = $1 and nimi = $2', [kilpailuId, LOKI_VALILEHTI]);
      ennen[LOKI_VALILEHTI] = { id: loki.id, rivit: otsikko?.otsikko ? [otsikko.otsikko] : [], ...(loki.sarakkeita ? { sarakkeita: loki.sarakkeita } : {}) };
    }
    // Muut välilehdet vain nimenä ja tunnuksena (addSheet tarkistaa nimet). Pyyntö ei koske niihin, joten ne eivät muutu.
    const koskemattomat = Object.fromEntries(tiedot.filter((x) => !ennen[x.nimi])
      .map((x) => [x.nimi, { id: x.id, rivit: [], ...(x.sarakkeita ? { sarakkeita: x.sarakkeita } : {}) }]));
    const t = taulukko(tunnus, { ...mallista, ...koskemattomat, ...ennen }, malli?.kisa.kilpailu.nimi);
    t.batchUpdate(data);
    for (const [nimi, tab] of Object.entries(t.valilehdet)) {
      if (nimi in mallista) {
        if (nimi === PAA_VALILEHTI) continue;
        if (tab !== mallista[nimi]) throw googleVirhe(400, `You are trying to edit a protected cell or object. (${nimi})`);
        continue;
      }
      if (koskemattomat[nimi]) {
        if (tab !== koskemattomat[nimi]) throw new Error(`kirjausTietokanta: lukematon välilehti ${nimi} muuttui`);
        continue;
      }
      const vanha = ennen[nimi];
      if (vanha && tab === vanha) continue;
      if (nimi === LOKI_VALILEHTI && lokiLisayksin) {
        await kirjoitaLoki(db, kilpailuId, data, tab, vanha);
        continue;
      }
      if (nimi === LOKI_VALILEHTI) {
        // Muu kuin lisäys (api/kirjaus.js ei tee tätä): loki kirjoitetaan kokonaan uudelleen.
        await db.query('delete from kirjaus_loki where kilpailu_id = $1', [kilpailuId]);
        await lisaaLokiin(db, kilpailuId, tab.rivit.slice(1));
        await db.query(`update kirjaus_valilehti set rivit = $3::jsonb, sarakkeita = $4, muokattu = now() where kilpailu_id = $1 and nimi = $2`,
          [kilpailuId, nimi, JSON.stringify(tab.rivit.slice(0, 1).map(riviJsoniksi)), tab.sarakkeita ?? null]);
        continue;
      }
      const rivit = JSON.stringify(Array.from(tab.rivit, riviJsoniksi));
      if (vanha) {
        await db.query(`update kirjaus_valilehti set rivit = $3::jsonb, sarakkeita = $4, muokattu = now() where kilpailu_id = $1 and nimi = $2`,
          [kilpailuId, nimi, rivit, tab.sarakkeita ?? null]);
      } else {
        await db.query(`insert into kirjaus_valilehti (kilpailu_id, nimi, tab_id, sarakkeita, rivit) values ($1, $2, $3, $4, $5::jsonb)`,
          [kilpailuId, nimi, tab.id, tab.sarakkeita ?? null, rivit]);
      }
    }
    const paaJalkeen = t.valilehdet[PAA_VALILEHTI];
    if (malli && paaJalkeen !== mallista[PAA_VALILEHTI]) {
      await kirjoitaTulokset(db, malli.kisa, mallista[PAA_VALILEHTI].rivit, paaJalkeen.rivit, MOBIILI_MUOKKAAJA);
    }
    return { data: {} };
  });
}

// Pyynnön osoitteen taulukkotunnus (koodin sheetId: kisan id tai siirretyn kisan sheet_id).
const taulukonTunnus = (u) => decodeURIComponent(u.pathname.split('/')[3] || '').replace(/[:/].*$/, '');

// Palauttaa google-auth-libraryn asiakkaan request-funktion muotoisen funktion ({ url, method, data } → { data }).
export function tietokantaPyynto(kilpailuId, { kysy = oletusKysy } = {}) {
  return async ({ url, method = 'GET', data }) => {
    const u = new URL(url);
    if (u.pathname.endsWith(':batchUpdate')) return batchUpdate(kilpailuId, taulukonTunnus(u), data);
    const [rivi] = await kysy('select versio from kilpailu where id = $1', [kilpailuId]);
    const malli = rivi ? await kisanMalli(kysy, kilpailuId, rivi.versio) : null;
    if (!malli) throw googleVirhe(404, 'Requested entity was not found.');
    const { mallista } = malli;
    let tallessa;
    if (u.searchParams.has('ranges')) {
      tallessa = await tallennetut(kysy, kilpailuId, [...new Set(alueidenValilehdet(u).filter((n) => !(n in mallista)))]);
    } else {
      // Metatiedot: vain välilehtien nimet ja koot, ei rivejä.
      tallessa = Object.fromEntries((await tallennettujenTiedot(kysy, kilpailuId)).map((x) => [x.nimi, { id: x.id, rivit: [], ...(x.sarakkeita ? { sarakkeita: x.sarakkeita } : {}) }]));
    }
    return taulukko(taulukonTunnus(u), { ...mallista, ...tallessa }, malli.kisa.kilpailu.nimi).kasittele(u, method, data);
  };
}
