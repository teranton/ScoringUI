// Mobiilikirjaus tietokantakisoissa: Google Sheets API:n request-funktio, jonka takana on Neon. api/kirjaus.js ja
// laitteet toimivat siis samoin kuin taulukkokisoissa (sama protokolla, simulaattori ja testit).
// - Laitteiden välilehdet (MOBIILI Rata N, MOBIILI Layout N, MOBIILI_LOKI, MOBIILI_LAITTEET, MOBIILI_RYHMAT) ovat
//   kirjaus_valilehti-rivejä (003_mobiilikirjaus.sql), ja api/kirjaus.js luo ne addSheetillä kuten taulukossa.
// - Pääsivu OSALLISTUJAT+TULOKSET, KISANSPEKSIT ja aikataulut muodostetaan kisan mallista (vain luku). Pääsivun
//   tulossoluun kirjoitus (MOBIILI_TULOKSET = SUORAAN) menee tulos-tauluun; muut kirjoitukset niihin torjutaan kuten
//   suojattu alue.
// - batchUpdate on atominen ja kisan kirjoitukset jonoutuvat kilpailurivin lukolle (sama kuin api/hallinta.js).
import { lueKisa } from './kisaMalli.js';
import { MuistiTaulukko, googleVirhe } from './muistiTaulukko.js';
import { kisanValilehdet } from './tietokantaValilehdet.js';
import { kysy as oletusKysy, transaktio } from './tietokanta.js';
import { parseCsvRows } from '../../src/utils/csv.js';
import { PAA_VALILEHTI } from './kirjausRyhma.js';
import { AIKATAULU_VALILEHDET } from './kirjausData.js';

// Mallista muodostettujen välilehtien tunnukset; tallennetut välilehdet saavat api/kirjaus.js:n antamat (satunnaiset) id:t.
const MALLIN_VALILEHDET = { [PAA_VALILEHTI]: 1, KISANSPEKSIT: 2, Aikataulu: 3, 'Aikataulu La': 4, 'Aikataulu Su': 5 };
export const MOBIILI_MUOKKAAJA = 'mobiili';

const rivitKysyjasta = (db) => (sql, p) => db.query(sql, p).then((r) => r.rows);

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
  const { csvByName } = kisanValilehdet(kisa, ['KISANSPEKSIT', ...AIKATAULU_VALILEHDET]);
  for (const [nimi, teksti] of Object.entries(csvByName)) {
    valilehdet[nimi] = { id: MALLIN_VALILEHDET[nimi], rivit: parseCsvRows(teksti) };
  }
  return valilehdet;
}

async function tallennetut(kysy, kilpailuId, { lukitse = false, nimet = null } = {}) {
  const rivit = await kysy(`select nimi, tab_id, sarakkeita, rivit from kirjaus_valilehti where kilpailu_id = $1
    ${nimet ? 'and nimi = any($2::text[])' : ''} ${lukitse ? 'for update' : ''}`, nimet ? [kilpailuId, nimet] : [kilpailuId]);
  return Object.fromEntries(rivit.map((r) => [r.nimi, { id: r.tab_id, rivit: r.rivit, ...(r.sarakkeita ? { sarakkeita: r.sarakkeita } : {}) }]));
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

async function batchUpdate(kilpailuId, tunnus, data) {
  return transaktio(async (db) => {
    const kysy = rivitKysyjasta(db);
    const [lukko] = await kysy('select id from kilpailu where id = $1 for update', [kilpailuId]);
    if (!lukko) throw googleVirhe(404, 'Requested entity was not found.');
    const kisa = await lueKisa(kysy, kilpailuId);
    const mallista = mallinValilehdet(kisa);
    const ennen = await tallennetut(kysy, kilpailuId, { lukitse: true });
    const t = taulukko(tunnus, { ...mallista, ...ennen }, kisa.kilpailu.nimi);
    const paaEnnen = mallista[PAA_VALILEHTI].rivit;
    t.batchUpdate(data);
    for (const [nimi, tab] of Object.entries(t.valilehdet)) {
      if (nimi in mallista) {
        if (nimi === PAA_VALILEHTI) continue;
        if (tab !== mallista[nimi]) throw googleVirhe(400, `You are trying to edit a protected cell or object. (${nimi})`);
        continue;
      }
      const vanha = ennen[nimi];
      if (vanha && tab === vanha) continue;
      // Harvat rivit ja solut JSONiin nullina (Sheetsin tyhjä solu).
      const rivit = JSON.stringify(Array.from(tab.rivit, (r) => Array.from(r || [], (v) => (v === undefined ? null : v))));
      if (vanha) {
        await db.query(`update kirjaus_valilehti set rivit = $3::jsonb, sarakkeita = $4, muokattu = now() where kilpailu_id = $1 and nimi = $2`,
          [kilpailuId, nimi, rivit, tab.sarakkeita ?? null]);
      } else {
        await db.query(`insert into kirjaus_valilehti (kilpailu_id, nimi, tab_id, sarakkeita, rivit) values ($1, $2, $3, $4, $5::jsonb)`,
          [kilpailuId, nimi, tab.id, tab.sarakkeita ?? null, rivit]);
      }
    }
    const paaJalkeen = t.valilehdet[PAA_VALILEHTI];
    if (paaJalkeen !== mallista[PAA_VALILEHTI]) await kirjoitaTulokset(db, kisa, paaEnnen, paaJalkeen.rivit, MOBIILI_MUOKKAAJA);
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
    const kisa = await lueKisa(kysy, kilpailuId);
    if (!kisa) throw googleVirhe(404, 'Requested entity was not found.');
    const mallista = mallinValilehdet(kisa);
    let tallessa;
    if (u.searchParams.has('ranges')) {
      tallessa = await tallennetut(kysy, kilpailuId, { nimet: alueidenValilehdet(u).filter((n) => !(n in mallista)) });
    } else {
      // Metatiedot: vain välilehtien nimet ja koot, ei rivejä.
      const rivit = await kysy('select nimi, tab_id, sarakkeita from kirjaus_valilehti where kilpailu_id = $1', [kilpailuId]);
      tallessa = Object.fromEntries(rivit.map((r) => [r.nimi, { id: r.tab_id, rivit: [], ...(r.sarakkeita ? { sarakkeita: r.sarakkeita } : {}) }]));
    }
    return taulukko(taulukonTunnus(u), { ...mallista, ...tallessa }, kisa.kilpailu.nimi).kasittele(u, method, data);
  };
}
