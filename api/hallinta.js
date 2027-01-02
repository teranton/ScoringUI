// api/hallinta.js
// Järjestäjien API kilpailutietokantaan (korvaa taulukoissa tehdyn syötön). Yksi funktio, toiminto ?toiminto=…
// (Vercelin Hobby-tilin funktiomäärä on rajattu). Sopimus: db/API.md. Kirjautuminen: api/_lib/hallintaIstunto.js.
// Kaikki kirjoitukset ovat POST-pyyntöjä JSON-rungolla ja otsakkeella X-Hallinta: 1 (eväste ei siis kelpaa
// toiselta sivustolta lähetettyyn pyyntöön). Jokainen muutos kirjataan muutoslokiin.
import dotenv from 'dotenv';
dotenv.config();

import { randomBytes } from 'node:crypto';
import { asiakkaanKysyja, kysy, onkoTietokanta, tietokanta, transaktio } from './_lib/tietokanta.js';
import { etsiKisanId, lueKisa } from './_lib/kisaMalli.js';
import {
  LAITTEET, RYHMAT, aikaTeksti, asetaPaperi, kirjausKoodit, kirjausKortit, kirjausTila, kirjaustapa, onNollattava, uusiTabId
} from './_lib/hallintaKirjaus.js';
import { POISTETUT_KIEKOT_CONFIG, PoistetutKiekot, korttiTab } from './_lib/poistetutKiekot.js';
import { LOKI_OTSIKKO } from './_lib/kirjausData.js';
import { LOKI_VALILEHTI, lisaaLokiin, lokinRivit, tyhjennaLoki } from './_lib/kirjausLoki.js';
import { TuontiVirhe, tuoSlidesPohja } from './_lib/slidesTuonti.js';
import { tarkistaPohja } from '../src/tulosteet/pohja.js';
import { RANKING_LAHTEET, rankingLahde, tarkistaRankingSyote } from '../src/tietokanta/ranking.js';
import { MATERIAALI_OSOITE, omaMateriaali } from '../src/utils/omatMateriaalit.js';
import { paivitaAmpujarekisteri } from './_lib/ampujarekisteri.js';
import { haeAmpujat } from './_lib/ampujahaku.js';
import {
  MateriaaliVirhe, kopioiMateriaali, onkoTallennusKaytossa, poistaKisanMateriaalit, siivoaMateriaalit, tallennaMateriaali, tarkistaTiedosto
} from './_lib/materiaalit.js';
import { kopionAsetukset, onPaiva } from '../src/hallinta/logiikka/kisaKopio.js';

const lueMateriaalit = (kilpailuId) => kysy(
  'select id, tyyppi, nimi, url, jarjestys from materiaali where kilpailu_id = $1 order by tyyppi, jarjestys, id', [kilpailuId]);

async function laitevalilehdet(kysyja, kilpailuId, { lukitse = false } = {}) {
  const rivit = await kysyja(`select nimi, rivit from kirjaus_valilehti where kilpailu_id = $1 and nimi = any($2::text[]) ${lukitse ? 'for update' : ''}`,
    [kilpailuId, [LAITTEET, RYHMAT]]);
  return Object.fromEntries(rivit.map((r) => [r.nimi, r.rivit]));
}
import {
  asetaIstuntoEvaste, luoIstunto, lueEvaste, paakayttajatYmparistosta, tarkistaGoogleToken, tarkistaIstunto
} from './_lib/hallintaIstunto.js';
import { KitiVirhe, MAKS_TARKISTETTAVIA, kirjaudu as kitiKirjaudu, kitiAsetukset, lahetaTulokset, tarkistaRivit, tuomarikortit } from './_lib/kiti.js';

export class Virhe extends Error {
  constructor(status, viesti, lisat) {
    super(viesti);
    this.status = status;
    this.lisat = lisat;
  }
}

const ROOLIEN_TASO = { kirjuri: 1, toimisto: 2, omistaja: 3 };
const TYYPIT = ['COMPAK', 'SPORTING', 'FITASC', 'ESP', 'RANKING', 'MUU'];
const MAKS_RIVEJA = 2000;

// ---------- apurit ----------

const teksti = (arvo, maks = 500) => {
  if (arvo === null || arvo === undefined) return null;
  const t = String(arvo).trim();
  if (t.length > maks) throw new Virhe(400, `Liian pitkä arvo (${maks} merkkiä enintään)`);
  return t === '' ? null : t;
};
const kokonais = (arvo, nimi) => {
  if (arvo === null || arvo === undefined || arvo === '') return null;
  const n = Number(arvo);
  if (!Number.isInteger(n)) throw new Virhe(400, `${nimi}: kokonaisluku`);
  return n;
};
const totuus = (arvo) => arvo === true || arvo === 'true' || arvo === 1 || arvo === '1';
const pvm = (arvo, nimi) => {
  const t = teksti(arvo, 10);
  if (t && !/^\d{4}-\d{2}-\d{2}$/.test(t)) throw new Virhe(400, `${nimi}: muoto VVVV-KK-PP`);
  if (t && !onPaiva(t)) throw new Virhe(400, `${nimi}: päivää ${t} ei ole`);
  return t;
};
const aika = (arvo) => {
  const t = teksti(arvo, 8);
  if (!t) return null;
  const m = t.match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Virhe(400, `aika: muoto HH:MM (${t})`);
  return `${m[1].padStart(2, '0')}:${m[2]}`;
};
const lista = (arvo, nimi) => {
  if (arvo === undefined || arvo === null) return [];
  if (!Array.isArray(arvo)) throw new Virhe(400, `${nimi}: lista`);
  if (arvo.length > MAKS_RIVEJA) throw new Virhe(400, `${nimi}: enintään ${MAKS_RIVEJA} riviä`);
  return arvo;
};

function uusiKisaId() {
  // Vähintään 20 merkkiä, jotta ScoringUI käsittelee tunnuksen kuten taulukon id:n (normalisoiSheetId).
  return `k${randomBytes(15).toString('base64url').replace(/[^A-Za-z0-9]/g, 'x')}`;
}

// Kisan kirjoitukset lukitsevat ensin kisan rivin: saman kisan kirjoitukset ajetaan peräkkäin, joten rivitriggerien
// kilpailu-päivitys ei voi lukkiutua ristiin tulosrivien kanssa, ja idempotenssiavaimen tarkistus näkee edellisen erän.
function kisanTransaktio(kilpailuId, fn) {
  return transaktio(async (db) => {
    await db.query('select id from kilpailu where id = $1 for update', [kilpailuId]);
    return fn(db);
  });
}

async function kirjaa(db, { kilpailuId, taulu, avain, vanha = null, uusi = null, kayttaja, idempotenssi = null }) {
  const tulos = await db.query(
    `insert into muutosloki (kilpailu_id, taulu, avain, vanha, uusi, kayttaja, idempotenssi)
     values ($1, $2, $3, $4, $5, $6, $7) on conflict (idempotenssi) do nothing returning id`,
    [kilpailuId, taulu, JSON.stringify(avain), vanha && JSON.stringify(vanha), uusi && JSON.stringify(uusi), kayttaja, idempotenssi]
  );
  return tulos.rowCount > 0;
}

// ---------- käyttäjä ja oikeudet ----------

async function kayttajaSahkopostilla(sahkoposti) {
  const [rivi] = await kysy('select id, sahkoposti, nimi, paakayttaja, luontioikeus from kayttaja where sahkoposti = $1', [sahkoposti]);
  if (!rivi) return null;
  const paakayttaja = rivi.paakayttaja || paakayttajatYmparistosta().has(rivi.sahkoposti);
  // Luontioikeus (006): pääkäyttäjän hyväksymä järjestäjä luo omia kisoja. Se ei anna mitään oikeutta muihin kisoihin.
  return { ...rivi, paakayttaja, saaLuoda: paakayttaja || rivi.luontioikeus };
}

const istunnonTiedot = (k) => ({ sahkoposti: k.sahkoposti, nimi: k.nimi, paakayttaja: k.paakayttaja, saaLuoda: k.saaLuoda });
const sahkopostiArvo = (arvo) => {
  const s = String(arvo || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) || s.length > 200) throw new Virhe(400, `sähköposti: ${arvo}`);
  return s;
};

async function istunnonKayttaja(req) {
  const sahkoposti = tarkistaIstunto(lueEvaste(req));
  return sahkoposti ? kayttajaSahkopostilla(sahkoposti) : null;
}

export async function kayttajanRooli(kayttaja, kilpailuId) {
  if (kayttaja.paakayttaja) return 'omistaja';
  const [rivi] = await kysy('select rooli from kilpailu_jasen where kilpailu_id = $1 and kayttaja_id = $2', [kilpailuId, kayttaja.id]);
  return rivi?.rooli || null;
}

async function vaadiRooli(kayttaja, tunnus, tarve) {
  const kilpailuId = await etsiKisanId(kysy, tunnus);
  if (!kilpailuId) throw new Virhe(404, 'Kisaa ei löydy');
  const rooli = await kayttajanRooli(kayttaja, kilpailuId);
  if (!rooli || ROOLIEN_TASO[rooli] < ROOLIEN_TASO[tarve]) throw new Virhe(403, 'Ei oikeutta tähän kisaan');
  return { kilpailuId, rooli };
}

// Kisalistaan tila ja ampujien määrä (vapaat paikat ja perutut pois, kuten julkinen Ilmoittautuneet).
const KISALISTAN_LISAT = `k.asetukset->>'KILPAILUNSTATUS' as kilpailunstatus,
  (select count(*)::int from osallistuja o where o.kilpailu_id = k.id and o.tila <> 'PERUTTU' and o.nimi !~ '^[0-9]+$') as osallistujia`;

// Rakenne (layoutit ja asemat) rungosta; kirjoitus korvaa kaikki, tulokset säilyvät sarakkeen numerolla.
function rakenteenRunko(runko) {
  const layoutit = lista(runko.layoutit, 'layoutit').map((l) => ({
    nro: kokonais(l.nro, 'layout.nro'), nimi: teksti(l.nimi, 100) || `Rata ${l.nro}`,
    paiva: kokonais(l.paiva, 'layout.paiva') || 1, ohjelma: teksti(l.ohjelma, 200)
  }));
  const asemat = lista(runko.asemat, 'asemat').map((a) => ({
    nro: kokonais(a.nro, 'asema.nro'), layout_nro: kokonais(a.layout_nro, 'asema.layout_nro'), paiva: kokonais(a.paiva, 'asema.paiva'),
    nimi: teksti(a.nimi, 100),
    maks: kokonais(a.maks, 'asema.maks'), toiseksi_paras: kokonais(a.toiseksi_paras, 'asema.toiseksi_paras'),
    valiaika: kokonais(a.valiaika, 'asema.valiaika')
  }));
  return { layoutit, asemat };
}

async function kirjoitaRakenne(db, kilpailuId, { layoutit, asemat }, kayttaja) {
  await db.query('delete from asema where kilpailu_id = $1', [kilpailuId]);
  await db.query('delete from layout where kilpailu_id = $1', [kilpailuId]);
  for (const l of layoutit) {
    await db.query('insert into layout (kilpailu_id, nro, nimi, paiva, ohjelma) values ($1, $2, $3, $4, $5)',
      [kilpailuId, l.nro, l.nimi, l.paiva, l.ohjelma]);
  }
  for (const a of asemat) {
    await db.query(`insert into asema (kilpailu_id, nro, layout_nro, paiva, nimi, maks, toiseksi_paras, valiaika)
                    values ($1, $2, $3, $4, $5, $6, $7, $8)`, [kilpailuId, a.nro, a.layout_nro, a.paiva, a.nimi, a.maks, a.toiseksi_paras, a.valiaika]);
  }
  await kirjaa(db, { kilpailuId, taulu: 'rakenne', avain: { id: kilpailuId }, uusi: { layoutit, asemat }, kayttaja: kayttaja.sahkoposti });
}


// ---------- tulostepohjat (numerolaput: Slides-tuonti tai kuvapohja) ----------

const POHJAN_SARAKKEET = 'id, kilpailu_id, tyyppi, nimi, lahde, lahde_id, luoja, luotu, muokattu';

// Kisan pohjan lukee kisan kirjuri, muokkaa toimisto. Yhteisen pohjan (kilpailu_id null) lukee jokainen järjestäjä,
// muokkaa tai poistaa sen tekijä tai pääkäyttäjä.
async function vaadiPohja(kayttaja, pohjaId, tarve) {
  const id = kokonais(pohjaId, 'pohjaId');
  if (!id) throw new Virhe(400, 'pohjaId vaaditaan');
  const [rivi] = await kysy('select * from tulostepohja where id = $1', [id]);
  if (!rivi) throw new Virhe(404, 'Pohjaa ei löydy');
  if (rivi.kilpailu_id) await vaadiRooli(kayttaja, rivi.kilpailu_id, tarve);
  else if (tarve !== 'kirjuri' && !kayttaja.paakayttaja && rivi.luoja !== kayttaja.sahkoposti) {
    throw new Virhe(403, 'Yhteistä pohjaa muokkaa sen tekijä tai pääkäyttäjä');
  }
  return rivi;
}

// Uuden pohjan paikka: kisan oma (toimisto) tai yhteinen (kisan toimisto tai pääkäyttäjä).
async function uudenPohjanKisa(kayttaja, runko) {
  if (runko.id) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    return totuus(runko.yhteinen) ? null : kilpailuId;
  }
  if (!kayttaja.paakayttaja) throw new Virhe(400, 'id (kisa) vaaditaan');
  return null;
}

async function tallennaPohjaRivi(kayttaja, { vanha, kilpailuId, nimi, lahde, lahdeId, pohja }) {
  return transaktio(async (db) => {
    const { rows: [rivi] } = vanha
      ? await db.query(`update tulostepohja set nimi = $2, lahde_id = coalesce($3, lahde_id), pohja = $4, muokattu = now()
                        where id = $1 returning ${POHJAN_SARAKKEET}`, [vanha.id, nimi, lahdeId, JSON.stringify(pohja)])
      : await db.query(`insert into tulostepohja (kilpailu_id, nimi, lahde, lahde_id, pohja, luoja) values ($1, $2, $3, $4, $5, $6)
                        returning ${POHJAN_SARAKKEET}`, [kilpailuId, nimi, lahde, lahdeId, JSON.stringify(pohja), kayttaja.sahkoposti]);
    await kirjaa(db, { kilpailuId: rivi.kilpailu_id, taulu: 'tulostepohja', avain: { id: rivi.id }, uusi: { nimi, lahde: rivi.lahde, lahdeId }, kayttaja: kayttaja.sahkoposti });
    return rivi;
  });
}

// Kauden rankingin kisat ja tulokset (tarkistaRankingSyote-muodossa) korvataan; kisojen poisto poistaa tulokset kaskadina.
async function kirjoitaRanking(db, kilpailuId, syote, muokkaaja) {
  await db.query('delete from ranking_kisa where kilpailu_id = $1', [kilpailuId]);
  for (const kisa of syote.kisat) {
    const sarakkeet = Object.keys(kisa);
    await db.query(`insert into ranking_kisa (kilpailu_id, muokkaaja, ${sarakkeet.join(', ')})
      values ($1, $2, ${sarakkeet.map((_, i) => `$${i + 3}`).join(', ')})`, [kilpailuId, muokkaaja, ...sarakkeet.map((c) => kisa[c])]);
  }
  for (let alku = 0; alku < syote.tulokset.length; alku += 500) {
    const arvot = [kilpailuId, muokkaaja];
    const paikat = syote.tulokset.slice(alku, alku + 500).map((t) => `($1, $2, ${[t.koodi, t.nimi, t.sarja, t.seura, t.tulos, t.rivi]
      .map((x) => { arvot.push(x); return `$${arvot.length}`; }).join(', ')})`);
    await db.query(`insert into ranking_tulos (kilpailu_id, muokkaaja, koodi, nimi, sarja, seura, tulos, rivi) values ${paikat.join(', ')}`, arvot);
  }
}

function rankingSyote(runko) {
  try {
    return tarkistaRankingSyote({ kisat: lista(runko.kisat, 'kisat'), tulokset: runko.tulokset ?? [] });
  } catch (virhe) {
    throw new Virhe(400, virhe.message);
  }
}

// Testikisan kopioon ampujat (ja valinnalla tulokset, ratkot, tulostila, joukkueet ja finaali) vanhoista id:istä uusiin.
async function kopioiAmpujat(db, lahdeId, kilpailuId, { tulokset = false } = {}) {
  const { rows: ampujat } = await db.query(`select id, henkilo_id, henkilo_paatelty, numero, nimi, sarja, seura, ryhma, aloitusasema, tila,
      tuomari, tulostila, ratko1, ratko2 from osallistuja where kilpailu_id = $1 order by numero nulls last, id`, [lahdeId]);
  const uudet = new Map();
  for (const o of ampujat) {
    const { rows: [u] } = await db.query(`insert into osallistuja (kilpailu_id, henkilo_id, henkilo_paatelty, numero, nimi, sarja, seura, ryhma,
        aloitusasema, tila, tuomari, tulostila, ratko1, ratko2) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning id`,
    [kilpailuId, o.henkilo_id, o.henkilo_paatelty, o.numero, o.nimi, o.sarja, o.seura, o.ryhma, o.aloitusasema, o.tila, o.tuomari,
      tulokset ? o.tulostila : null, tulokset ? o.ratko1 : null, tulokset ? o.ratko2 : null]);
    uudet.set(String(o.id), u.id);
  }
  if (!tulokset) return;
  const uusi = (vanha) => (vanha == null ? null : uudet.get(String(vanha)) ?? null);
  const { rows: rivit } = await db.query(`select t.osallistuja_id, t.asema_nro, t.osumat from tulos t join osallistuja o on o.id = t.osallistuja_id
    where o.kilpailu_id = $1 and t.osumat is not null`, [lahdeId]);
  if (rivit.length) {
    await db.query(`insert into tulos (osallistuja_id, asema_nro, osumat, muokkaaja)
      select o, a, n, 'kopio' from unnest($1::bigint[], $2::int[], $3::int[]) as x(o, a, n)`,
    [rivit.map((r) => uusi(r.osallistuja_id)), rivit.map((r) => r.asema_nro), rivit.map((r) => r.osumat)]);
  }
  const { rows: joukkueet } = await db.query('select id, nimi, sarja, jarjestys from joukkue where kilpailu_id = $1 order by jarjestys, id', [lahdeId]);
  for (const j of joukkueet) {
    const { rows: [u] } = await db.query('insert into joukkue (kilpailu_id, nimi, sarja, jarjestys) values ($1, $2, $3, $4) returning id',
      [kilpailuId, j.nimi, j.sarja, j.jarjestys]);
    const { rows: jasenet } = await db.query('select osallistuja_id, jarjestys from joukkue_jasen where joukkue_id = $1', [j.id]);
    await db.query(`insert into joukkue_jasen (joukkue_id, osallistuja_id, jarjestys)
      select $1, o, n from unnest($2::bigint[], $3::int[]) as x(o, n)`, [u.id, jasenet.map((x) => uusi(x.osallistuja_id)), jasenet.map((x) => x.jarjestys)]);
  }
  const { rows: ottelut } = await db.query(`select sarja, kierros, ottelu_nro, siemen_a, siemen_b, osallistuja_a, osallistuja_b, nimi_a, nimi_b,
      tulos_a, tulos_b, voittaja, ratko from finaali_ottelu where kilpailu_id = $1`, [lahdeId]);
  for (const f of ottelut) {
    await db.query(`insert into finaali_ottelu (kilpailu_id, sarja, kierros, ottelu_nro, siemen_a, siemen_b, osallistuja_a, osallistuja_b,
        nimi_a, nimi_b, tulos_a, tulos_b, voittaja, ratko) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [kilpailuId, f.sarja, f.kierros, f.ottelu_nro, f.siemen_a, f.siemen_b, uusi(f.osallistuja_a), uusi(f.osallistuja_b), f.nimi_a, f.nimi_b,
      f.tulos_a, f.tulos_b, f.voittaja, f.ratko]);
  }
}

// ---------- toiminnot ----------

async function hakuKisat(kayttaja) {
  if (kayttaja.paakayttaja) return null;
  const rivit = await kysy(`select kilpailu_id from kilpailu_jasen where kayttaja_id = $1 and rooli in ('toimisto', 'omistaja')`, [kayttaja.id]);
  if (!rivit.length) throw new Virhe(403, 'Ampujahaku vaatii toimiston tai omistajan oikeuden johonkin kisaan');
  return rivit.map((r) => r.kilpailu_id);
}

async function kisanSporttiIdt(kilpailuId) {
  const rivit = await kysy(`select h.sportti_id from henkilo h join osallistuja o on o.henkilo_id = h.id
    where o.kilpailu_id = $1 and h.sportti_id is not null and o.henkilo_paatelty is null`, [kilpailuId]);
  return new Set(rivit.map((r) => String(r.sportti_id).trim()));
}

const lukuToiminnot = {
  async istunto({ kayttaja }) {
    return { kayttaja: kayttaja && istunnonTiedot(kayttaja) };
  },

  // Hyväksytyt järjestäjät (luontioikeus) ja pääkäyttäjät: vain pääkäyttäjä.
  async jarjestajat({ kayttaja }) {
    if (!kayttaja.paakayttaja) throw new Virhe(403, 'Vain pääkäyttäjä näkee järjestäjät');
    const ymparisto = [...paakayttajatYmparistosta()];
    const rivit = await kysy(`select k.sahkoposti, k.nimi, k.paakayttaja, k.luontioikeus, k.kirjautunut,
        (select count(*)::int from kilpailu_jasen j where j.kayttaja_id = k.id and j.rooli = 'omistaja') as omistaja
      from kayttaja k where k.luontioikeus or k.paakayttaja or k.sahkoposti = any($1::text[]) order by k.sahkoposti`, [ymparisto]);
    const loydetyt = new Set(rivit.map((r) => r.sahkoposti));
    const puuttuvat = ymparisto.filter((s) => !loydetyt.has(s))
      .map((s) => ({ sahkoposti: s, nimi: null, paakayttaja: true, luontioikeus: false, kirjautunut: null, omistaja: 0 }));
    return {
      jarjestajat: [...rivit, ...puuttuvat]
        .map((r) => ({ ...r, paakayttaja: r.paakayttaja || ymparisto.includes(r.sahkoposti) }))
        .sort((a, b) => a.sahkoposti.localeCompare(b.sahkoposti))
    };
  },

  // Ampujan tulokset kisojen yli (Ampujat-sivu): pääkäyttäjä kaikista kisoista, muut kisoista, joissa he ovat
  // toimistossa tai omistajia (Sportti-ID on toimiston tieto). Kirjurin kisat eivät ole mukana.
  async ampujahaku({ kayttaja, kysely }) {
    const kilpailuIdt = await hakuKisat(kayttaja);
    return haeAmpujat(kysy, { haku: teksti(kysely.haku, 100), kilpailuIdt });
  },

  // Ampujarekisterin tila (pääkäyttäjä): mitä paivitaAmpujarekisteri tekisi, kirjoittamatta mitään.
  async ampujarekisteri({ kayttaja }) {
    if (!kayttaja.paakayttaja) throw new Virhe(403, 'Vain pääkäyttäjä päivittää ampujarekisterin');
    return { rekisteri: await transaktio((db) => paivitaAmpujarekisteri(db, { esikatselu: true })) };
  },

  async kisat({ kayttaja }) {
    const rivit = kayttaja.paakayttaja
      ? await kysy(`select k.id, k.nimi, k.tyyppi, k.alku, k.loppu, k.paikka, k.piilotettu, k.testi, k.sheet_id, 'omistaja' as rooli, ${KISALISTAN_LISAT}
                    from kilpailu k order by k.alku desc nulls last, k.nimi`)
      : await kysy(`select k.id, k.nimi, k.tyyppi, k.alku, k.loppu, k.paikka, k.piilotettu, k.testi, k.sheet_id, j.rooli, ${KISALISTAN_LISAT}
                    from kilpailu k join kilpailu_jasen j on j.kilpailu_id = k.id
                    where j.kayttaja_id = $1 order by k.alku desc nulls last, k.nimi`, [kayttaja.id]);
    return { kisat: rivit };
  },

  async kisa({ kayttaja, kysely }) {
    const { kilpailuId, rooli } = await vaadiRooli(kayttaja, kysely.id, 'kirjuri');
    const malli = await lueKisa(kysy, kilpailuId, { yksityinen: ROOLIEN_TASO[rooli] >= ROOLIEN_TASO.toimisto });
    return { rooli, ...malli };
  },

  // Kisan ja yhteiset numerolappupohjat ilman sisältöä; oletus = kisan asetus NUMEROLAPPU_POHJA.
  async tulostepohjat({ kayttaja, kysely }) {
    if (!kysely.id) {
      return { oletus: null, pohjat: await kysy(`select ${POHJAN_SARAKKEET} from tulostepohja where kilpailu_id is null order by nimi, id`) };
    }
    const { kilpailuId } = await vaadiRooli(kayttaja, kysely.id, 'kirjuri');
    const [k] = await kysy(`select asetukset->>'NUMEROLAPPU_POHJA' as oletus from kilpailu where id = $1`, [kilpailuId]);
    const pohjat = await kysy(`select ${POHJAN_SARAKKEET} from tulostepohja where kilpailu_id = $1 or kilpailu_id is null
                               order by kilpailu_id nulls last, nimi, id`, [kilpailuId]);
    return { oletus: Number(k?.oletus) || null, pohjat };
  },

  async tulostepohja({ kayttaja, kysely }) {
    return { pohja: await vaadiPohja(kayttaja, kysely.pohja, 'kirjuri') };
  },

  async seurat() {
    return { seurat: await kysy('select id, nimi, lyhenne from seura order by nimi') };
  },

  // Mobiilikirjauksen koodit ja vaihto-PINit (ScoringLibin Näytä ratakoodit / ryhmäkoodit / PIN-koodit).
  async kirjausKoodit({ kayttaja, kysely, req }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, kysely.id, 'toimisto');
    const salaisuus = process.env.KIRJAUS_SALAISUUS;
    if (!salaisuus) throw new Virhe(503, 'Mobiilikirjausta ei ole otettu käyttöön palvelimella (KIRJAUS_SALAISUUS puuttuu)');
    const kisa = await lueKisa(kysy, kilpailuId);
    const osoite = process.env.SCORINGUI_URL || `https://${req?.headers?.host || 'localhost'}`;
    return { tapa: kirjaustapa(kisa), koodit: kirjausKoodit(kisa, await laitevalilehdet(kysy, kilpailuId), { salaisuus, osoite }) };
  },

  // Laitteiden tila: haltija, paperitila, linjan päivitys.
  async kirjausTila({ kayttaja, kysely }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, kysely.id, 'toimisto');
    const [k] = await kysy(`select asetukset->>'MOBIILI_NOLLATTU' as nollattu, asetukset->>'POISTETUT_KIEKOT' as poistetut
      from kilpailu where id = $1`, [kilpailuId]);
    return { nollattu: k?.nollattu || '', poistetut: k?.poistetut || '', laitteet: kirjausTila(await laitevalilehdet(kysy, kilpailuId)) };
  },

  // Mobiilikorttien tulokset (vertailu pääsivuun, keskeneräiset, tuonti tallennaTulokset-toiminnolla).
  async kirjausKortit({ kayttaja, kysely }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, kysely.id, 'toimisto');
    const rivit = await kysy(`select nimi, rivit from kirjaus_valilehti where kilpailu_id = $1 and nimi ~ '^MOBIILI (Rata|Layout) [0-9]+$'`, [kilpailuId]);
    return { kortit: kirjausKortit(Object.fromEntries(rivit.map((r) => [r.nimi, r.rivit])), { korttiTab, rakenne: PoistetutKiekot.rakenne, merkki: PoistetutKiekot._merkki }) };
  },

  async loki({ kayttaja, kysely }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, kysely.id, 'toimisto');
    const ennen = kokonais(kysely.ennen, 'ennen');
    return {
      loki: await kysy(`select id, taulu, avain, vanha, uusi, kayttaja, luotu from muutosloki
                        where kilpailu_id = $1 and ($2::bigint is null or id < $2) order by id desc limit 200`, [kilpailuId, ennen])
    };
  }
};

const kirjoitusToiminnot = {
  // Koko ampujarekisteri kerralla (pääkäyttäjä): kaikkien kisojen osallistujat ilman Sportti-ID:tä henkilöihin.
  // Tallennus ja tuonti tekevät saman omalle kisalleen.
  async paivitaAmpujarekisteri({ kayttaja }) {
    if (!kayttaja.paakayttaja) throw new Virhe(403, 'Vain pääkäyttäjä päivittää ampujarekisterin');
    const rekisteri = await transaktio((db) => paivitaAmpujarekisteri(db));
    await kysy(`insert into muutosloki (kilpailu_id, taulu, avain, uusi, kayttaja) values (null, 'henkilo', '{}', $1, $2)`,
      [JSON.stringify(rekisteri), kayttaja.sahkoposti]);
    return { rekisteri };
  },

  // Rata (Compak) tai ryhmä jatkuu paperilla / takaisin mobiiliin (ScoringLibin Rata tai ryhmä jatkuu paperilla…).
  async kirjausPaperi({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const numero = kokonais(runko.numero, 'numero');
    if (!(numero >= 1 && numero <= 200)) throw new Virhe(400, 'numero: radan tai ryhmän numero');
    return kisanTransaktio(kilpailuId, async (db) => {
      const kysyja = asiakkaanKysyja(db);
      const kisa = await lueKisa(kysyja, kilpailuId);
      const tyyppi = kirjaustapa(kisa) === 'ryhma' ? 'ryhma' : 'rata';
      const tab = tyyppi === 'ryhma' ? RYHMAT : LAITTEET;
      const vanhat = (await laitevalilehdet(kysyja, kilpailuId, { lukitse: true }))[tab];
      const rivit = asetaPaperi(vanhat, { tyyppi, numero, paalle: Boolean(runko.paalle) });
      if (vanhat) await db.query('update kirjaus_valilehti set rivit = $3::jsonb, muokattu = now() where kilpailu_id = $1 and nimi = $2', [kilpailuId, tab, JSON.stringify(rivit)]);
      else await db.query('insert into kirjaus_valilehti (kilpailu_id, nimi, tab_id, rivit) values ($1, $2, $3, $4::jsonb)', [kilpailuId, tab, uusiTabId(), JSON.stringify(rivit)]);
      await kirjaa(db, { kilpailuId, taulu: 'kirjaus_valilehti', avain: { nimi: tab, numero }, uusi: { paperilla: rivit[numero][10] }, kayttaja: kayttaja.sahkoposti });
      return { tyyppi, numero, paperilla: rivit[numero][10] };
    });
  },

  // Väärien PIN-yritysten nollaus (ScoringLibin Laitteen vaihto: PIN-koodit nollaa ne samalla).
  async kirjausPinVirheet({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const numero = kokonais(runko.numero, 'numero');
    return kisanTransaktio(kilpailuId, async (db) => {
      const kysyja = asiakkaanKysyja(db);
      const tab = kirjaustapa(await lueKisa(kysyja, kilpailuId)) === 'ryhma' ? RYHMAT : LAITTEET;
      const rivit = (await laitevalilehdet(kysyja, kilpailuId, { lukitse: true }))[tab];
      if (!rivit?.[numero] || !Number(rivit[numero][6])) return { numero, nollattu: false };
      rivit[numero][6] = 0;
      await db.query('update kirjaus_valilehti set rivit = $3::jsonb, muokattu = now() where kilpailu_id = $1 and nimi = $2', [kilpailuId, tab, JSON.stringify(rivit)]);
      return { numero, nollattu: true };
    });
  },

  // Kiekon poisto kaikilta tai palautus (ScoringLibin Poista kiekko kaikilta / Palauta poistettu kiekko). kiekot: "3/12, 3/13".
  // Aloitetut mobiilikortit muuttuvat heti, POISTETUT_KIEKOT päivittyy laitteille, ja tulos, jossa on kortin vanha valmis
  // tulos, seuraa korttia; muut tulokset listataan tarkistettaviksi.
  async kirjausPoistettuKiekko({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const { poistetut: syote, virheet } = PoistetutKiekot.jasennaSyote(String(runko.kiekot || ''));
    if (virheet.length || !PoistetutKiekot.maara(syote)) throw new Virhe(400, `kiekot: muodossa tulossarake/kiekko, esim. 3/12${virheet.length ? ` (${virheet.join(', ')})` : ''}`);
    const palauta = Boolean(runko.palauta);
    return kisanTransaktio(kilpailuId, async (db) => {
      const kysyja = asiakkaanKysyja(db);
      const kisa = await lueKisa(kysyja, kilpailuId);
      const compak = String(kisa.kilpailu.tyyppi).toUpperCase() === 'COMPAK';
      const kiekot = Object.fromEntries(kisa.asemat.map((a) => [a.nro, compak ? POISTETUT_KIEKOT_CONFIG.COMPAK_KIEKKOJA : Number(a.maks) || 0]));
      const olemattomat = PoistetutKiekot.olemattomat(syote, kiekot);
      if (olemattomat.length) throw new Virhe(400, `Kisassa ei ole kiekkoja ${olemattomat.join(', ')}`);
      const tabit = (await db.query(`select nimi, rivit from kirjaus_valilehti where kilpailu_id = $1 for update`, [kilpailuId])).rows;
      const loki = tabit.find((t) => t.nimi === LOKI_VALILEHTI);
      // Lokin tietorivit ovat kirjaus_loki-taulussa (012_kirjaus_loki.sql), välilehden rivillä vain otsikko.
      const lokiRivit = loki ? [...loki.rivit.slice(0, 1), ...(await lokinRivit(kysyja, kilpailuId))] : [LOKI_OTSIKKO];
      const huom = `${palauta ? POISTETUT_KIEKOT_CONFIG.PALAUTUS_HUOM : POISTETUT_KIEKOT_CONFIG.POISTO_HUOM} ${PoistetutKiekot.teksti(syote)}`;
      const aika = aikaTeksti();
      const ampujat = new Map(kisa.osallistujat.map((o) => [o.numero, o]));
      const uudetLoki = [];
      const paivitetyt = [];
      const tarkistettavat = [];
      let nollaksiJaaneet = [];
      let kortteja = 0;
      for (const t of tabit.filter((x) => korttiTab(x.nimi))) {
        const tulos = palauta ? PoistetutKiekot.palautuksenMuutokset(t.nimi, t.rivit, lokiRivit, syote) : { muutokset: PoistetutKiekot.poistonMuutokset(t.nimi, t.rivit, syote), nollaksiJaaneet: [] };
        nollaksiJaaneet = nollaksiJaaneet.concat(tulos.nollaksiJaaneet);
        if (!tulos.muutokset.length) continue;
        const rivit = t.rivit.map((r) => (Array.isArray(r) ? [...r] : r));
        for (const m of tulos.muutokset) {
          rivit[m.rivi - 1] = m.arvot.map((v) => (v === undefined ? null : v));
          uudetLoki.push(PoistetutKiekot.lokiRivi(aika, m, huom));
          kortteja++;
          for (const muutos of m.tulokset) {
            const ampuja = ampujat.get(m.nro);
            const nykyinen = ampuja?.tulokset?.[muutos.sarake];
            const perus = { nro: m.nro, nimi: m.nimi, sarake: muutos.sarake, vanha: muutos.vanha, uusi: muutos.uusi, tulos: nykyinen ?? null };
            if (ampuja && nykyinen != null && muutos.vanha !== null && muutos.uusi !== null && Number(nykyinen) === muutos.vanha) {
              await db.query(`update tulos set osumat = $3, versio = versio + 1, muokattu = now(), muokkaaja = $4
                where osallistuja_id = $1 and asema_nro = $2`, [ampuja.id, muutos.sarake, muutos.uusi, kayttaja.sahkoposti]);
              paivitetyt.push(perus);
            } else if (nykyinen != null || (muutos.vanha === null && muutos.uusi !== null)) {
              tarkistettavat.push({ ...perus, syy: nykyinen == null ? 'kortti valmistui: tuo tulos' : 'tulos ei ole kortin tulos' });
            }
          }
        }
        await db.query('update kirjaus_valilehti set rivit = $3::jsonb, muokattu = now() where kilpailu_id = $1 and nimi = $2', [kilpailuId, t.nimi, JSON.stringify(rivit)]);
      }
      if (uudetLoki.length) {
        // Lokiin vain lisätään: uudet rivit kirjaus_loki-tauluun, uusi välilehti otsikkorivillä.
        if (!loki) await db.query('insert into kirjaus_valilehti (kilpailu_id, nimi, tab_id, rivit) values ($1, $2, $3, $4::jsonb)', [kilpailuId, LOKI_VALILEHTI, uusiTabId(), JSON.stringify([LOKI_OTSIKKO])]);
        await lisaaLokiin(db, kilpailuId, uudetLoki);
      }
      const nykyiset = PoistetutKiekot.jasenna(String(kisa.kilpailu.asetukset?.POISTETUT_KIEKOT || ''));
      const poistetut = PoistetutKiekot.teksti(palauta ? PoistetutKiekot.ilman(nykyiset, syote) : PoistetutKiekot.yhdista(nykyiset, syote));
      await db.query(`update kilpailu set asetukset = coalesce(asetukset, '{}'::jsonb) || $2::jsonb where id = $1`, [kilpailuId, JSON.stringify({ POISTETUT_KIEKOT: poistetut })]);
      await kirjaa(db, { kilpailuId, taulu: 'kirjaus_valilehti', avain: { POISTETUT_KIEKOT: huom }, uusi: { poistetut, kortteja, paivitetyt: paivitetyt.length }, kayttaja: kayttaja.sahkoposti });
      return { poistetut, kortteja, paivitetyt, tarkistettavat, nollaksiJaaneet };
    });
  },

  // Nollaus testien jälkeen (omistaja): laitteiden välilehtien tietorivit pois, MOBIILI_NOLLATTU = aika, POISTETUT_KIEKOT tyhjä.
  // Laite, joka ei ole nähnyt nollausta, hylkää vanhat korttinsa (src/kirjaus/nollaus.js). Pääsivun tulokset jäävät.
  async kirjausNollaa({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'omistaja');
    return kisanTransaktio(kilpailuId, async (db) => {
      // Vain otsikkorivit (rivit -> 0): tietorivejä ei tarvitse lukea, kun ne tyhjennetään.
      const tabit = (await db.query(`select nimi, coalesce(jsonb_path_query_array(rivit, '$[0]'), '[]'::jsonb) as otsikko
        from kirjaus_valilehti where kilpailu_id = $1 for update`, [kilpailuId])).rows
        .filter((t) => onNollattava(t.nimi));
      for (const t of tabit) {
        await db.query('update kirjaus_valilehti set rivit = $3::jsonb, muokattu = now() where kilpailu_id = $1 and nimi = $2',
          [kilpailuId, t.nimi, JSON.stringify(t.otsikko)]);
      }
      if (tabit.some((t) => t.nimi === LOKI_VALILEHTI)) await tyhjennaLoki(db, kilpailuId);
      const nollattu = aikaTeksti();
      await db.query(`update kilpailu set asetukset = coalesce(asetukset, '{}'::jsonb) || $2::jsonb where id = $1`,
        [kilpailuId, JSON.stringify({ MOBIILI_NOLLATTU: nollattu, POISTETUT_KIEKOT: '' })]);
      await kirjaa(db, { kilpailuId, taulu: 'kirjaus_valilehti', avain: { id: kilpailuId }, uusi: { nollattu, valilehdet: tabit.map((t) => t.nimi) }, kayttaja: kayttaja.sahkoposti });
      return { nollattu, valilehdet: tabit.map((t) => t.nimi) };
    });
  },

  // Pääkäyttäjä tai hyväksytty järjestäjä (luontioikeus); luoja on uuden kisan omistaja.
  async luoKisa({ kayttaja, runko }) {
    if (!kayttaja.saaLuoda) throw new Virhe(403, 'Kisan luonti vaatii pääkäyttäjän hyväksynnän');
    const tyyppi = String(runko.tyyppi || '').toUpperCase();
    if (!TYYPIT.includes(tyyppi)) throw new Virhe(400, `tyyppi: ${TYYPIT.join(', ')}`);
    const nimi = teksti(runko.nimi, 200);
    if (!nimi) throw new Virhe(400, 'nimi vaaditaan');
    const id = uusiKisaId();
    // Rakenne samassa tapahtumassa: epäonnistunut luonti ei jätä puolivalmista kisaa.
    const rakenne = runko.layoutit || runko.asemat ? rakenteenRunko(runko) : null;
    // Rankingkausi voi saada kisansa samassa tapahtumassa (hallinnan "Seuraava kausi").
    const ranking = tyyppi === 'RANKING' && runko.ranking ? rankingSyote(runko.ranking) : null;
    await transaktio(async (db) => {
      await db.query(
        `insert into kilpailu (id, nimi, tyyppi, alku, loppu, paikka, jarjestaja, piilotettu, joukkuekisa, testi, asetukset)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [id, nimi, tyyppi, pvm(runko.alku, 'alku'), pvm(runko.loppu, 'loppu'), teksti(runko.paikka, 200), teksti(runko.jarjestaja, 200),
          runko.piilotettu === undefined ? true : totuus(runko.piilotettu), totuus(runko.joukkuekisa), totuus(runko.testi),
          JSON.stringify(tarkistaAsetukset(runko.asetukset || {}))]
      );
      await db.query(`insert into kilpailu_jasen (kilpailu_id, kayttaja_id, rooli) values ($1, $2, 'omistaja')`, [id, kayttaja.id]);
      await kirjaa(db, { kilpailuId: id, taulu: 'kilpailu', avain: { id }, uusi: runko, kayttaja: kayttaja.sahkoposti });
      if (rakenne) await kirjoitaRakenne(db, id, rakenne, kayttaja);
      if (ranking) await kirjoitaRanking(db, id, ranking, kayttaja.sahkoposti);
    });
    return { id };
  },

  // Uusi kisa vanhan pohjalta (src/hallinta/logiikka/kisaKopio.js): laji, radat, asemat ja asetukset; valinnoilla
  // materiaalit (ladatut tiedostot kopioidaan uuden kisan kansioon, joten vanhan kisan poisto ei vie niitä), kisan omat
  // numerolappupohjat, järjestäjät (vain vanhan kisan omistaja) ja ampujat (vain testikisaan: nimi, sarja, seura, numero,
  // ryhmä, ampujarekisterin linkki; ei huomautuksia, saapumisia eikä ilmoittautumisia) ja niiden tulokset (vain testikisaan:
  // asematulokset, ratkot, tulostila, joukkueet ja finaali, esim. tasatilanteiden kokeiluun). Lähteeseen riittää toimiston oikeus. Ranking-kausi
  // jatkuu Ranking-sivun "Seuraava kausi" -toiminnolla.
  async kopioiKisa({ kayttaja, runko }) {
    if (!kayttaja.saaLuoda) throw new Virhe(403, 'Kisan luonti vaatii pääkäyttäjän hyväksynnän');
    const { kilpailuId: lahdeId, rooli } = await vaadiRooli(kayttaja, runko.lahde, 'toimisto');
    const nimi = teksti(runko.nimi, 200);
    if (!nimi) throw new Virhe(400, 'nimi vaaditaan');
    const alku = pvm(runko.alku, 'alku');
    const loppu = pvm(runko.loppu, 'loppu') || alku;
    if (alku && loppu && loppu < alku) throw new Virhe(400, 'loppu ennen alkua');
    const [lahde] = await kysy('select * from kilpailu where id = $1', [lahdeId]);
    if (lahde.tyyppi === 'RANKING') throw new Virhe(409, 'Ranking-kausi jatkuu Ranking-sivun Seuraava kausi -toiminnolla');
    const kopioi = {
      materiaalit: totuus(runko.materiaalit), pohjat: totuus(runko.pohjat), jasenet: totuus(runko.jasenet),
      ampujat: totuus(runko.ampujat) || totuus(runko.tulokset), tulokset: totuus(runko.tulokset)
    };
    if (kopioi.ampujat && !totuus(runko.testi)) throw new Virhe(400, 'Ampujat ja tulokset kopioidaan vain testikilpailuun');
    if (kopioi.jasenet && ROOLIEN_TASO[rooli] < ROOLIEN_TASO.omistaja) throw new Virhe(403, 'Järjestäjät kopioi vanhan kisan omistaja');
    const id = uusiKisaId();
    const varoitukset = [];

    // Ladatut tiedostot ensin (Blob ei ole tapahtumassa); epäonnistunut luonti poistaa ne lopuksi.
    const materiaalit = [];
    if (kopioi.materiaalit) {
      for (const m of await lueMateriaalit(lahdeId)) {
        if (!omaMateriaali(m.url)) { materiaalit.push(m); continue; }
        let url = null;
        if (onkoTallennusKaytossa()) {
          try {
            url = await kopioiMateriaali(m.url, id);
          } catch (virhe) {
            console.error('[HALLINTA] Materiaalin kopio epäonnistui:', m.url, virhe?.message);
          }
        }
        if (url) materiaalit.push({ ...m, url });
        else varoitukset.push(`Tiedostoa ei saatu kopioitua: ${m.nimi}`);
      }
    }

    try {
      await transaktio(async (db) => {
        const piilotettu = runko.piilotettu === undefined ? true : totuus(runko.piilotettu);
        await db.query(
          `insert into kilpailu (id, nimi, tyyppi, alku, loppu, paikka, jarjestaja, piilotettu, joukkuekisa, testi, testikopio)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [id, nimi, lahde.tyyppi, alku, loppu, runko.paikka === undefined ? lahde.paikka : teksti(runko.paikka, 200), lahde.jarjestaja,
            piilotettu, lahde.joukkuekisa, totuus(runko.testi), kopioi.ampujat ? lahdeId : null]
        );
        // Kisan omat numerolappupohjat kopioina; asetus NUMEROLAPPU_POHJA osoittaa kopioon (yhteinen pohja säilyy).
        const pohjaKartta = new Map();
        const { rows: pohjat } = await db.query(`select id, kilpailu_id from tulostepohja
          where kilpailu_id = $1 or (kilpailu_id is null and id::text = $2)`, [lahdeId, String(lahde.asetukset?.NUMEROLAPPU_POHJA ?? '')]);
        if (kopioi.pohjat) {
          for (const p of pohjat.filter((x) => x.kilpailu_id)) {
            const { rows: [uusi] } = await db.query(`insert into tulostepohja (kilpailu_id, tyyppi, nimi, lahde, lahde_id, pohja, luoja)
              select $2, tyyppi, nimi, lahde, lahde_id, pohja, $3 from tulostepohja where id = $1 returning id`, [p.id, id, kayttaja.sahkoposti]);
            pohjaKartta.set(String(p.id), uusi.id);
          }
        }
        const yhteisetPohjat = new Set(pohjat.filter((x) => !x.kilpailu_id).map((x) => String(x.id)));
        const asetukset = tarkistaAsetukset(kopionAsetukset(lahde.asetukset, { alku, pohjaKartta, yhteisetPohjat, tulokset: kopioi.tulokset }));
        await db.query('update kilpailu set asetukset = $2 where id = $1', [id, JSON.stringify(asetukset)]);
        await db.query(`insert into kilpailu_jasen (kilpailu_id, kayttaja_id, rooli) values ($1, $2, 'omistaja')`, [id, kayttaja.id]);
        if (kopioi.jasenet) {
          await db.query(`insert into kilpailu_jasen (kilpailu_id, kayttaja_id, rooli)
            select $1, kayttaja_id, rooli from kilpailu_jasen where kilpailu_id = $2 and kayttaja_id <> $3`, [id, lahdeId, kayttaja.id]);
        }
        await db.query(`insert into layout (kilpailu_id, nro, nimi, paiva, ohjelma)
          select $1, nro, nimi, paiva, ohjelma from layout where kilpailu_id = $2`, [id, lahdeId]);
        await db.query(`insert into asema (kilpailu_id, nro, layout_nro, paiva, nimi, maks, toiseksi_paras, valiaika)
          select $1, nro, layout_nro, paiva, nimi, maks, toiseksi_paras, valiaika from asema where kilpailu_id = $2`, [id, lahdeId]);
        if (kopioi.ampujat) await kopioiAmpujat(db, lahdeId, id, { tulokset: kopioi.tulokset });
        for (const [i, m] of materiaalit.entries()) {
          await db.query('insert into materiaali (kilpailu_id, tyyppi, nimi, url, jarjestys) values ($1, $2, $3, $4, $5)',
            [id, m.tyyppi, m.nimi, m.url, i]);
        }
        await kirjaa(db, { kilpailuId: id, taulu: 'kilpailu', avain: { id, kopio: lahdeId },
          uusi: { nimi, alku, loppu, lahde: lahdeId, ...kopioi }, kayttaja: kayttaja.sahkoposti });
      });
    } catch (virhe) {
      if (materiaalit.some((m) => omaMateriaali(m.url))) await poistaKisanMateriaalit(id);
      throw virhe;
    }
    return { id, varoitukset };
  },

  async tallennaKisa({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const kentat = [];
    const arvot = [];
    const aseta = (sarake, arvo) => { arvot.push(arvo); kentat.push(`${sarake} = $${arvot.length + 1}`); };
    const m = runko.muutokset || {};
    if ('nimi' in m) { const n = teksti(m.nimi, 200); if (!n) throw new Virhe(400, 'nimi vaaditaan'); aseta('nimi', n); }
    if ('tyyppi' in m) {
      const t = String(m.tyyppi || '').toUpperCase();
      if (!TYYPIT.includes(t)) throw new Virhe(400, `tyyppi: ${TYYPIT.join(', ')}`);
      aseta('tyyppi', t);
    }
    if ('alku' in m) aseta('alku', pvm(m.alku, 'alku'));
    if ('loppu' in m) aseta('loppu', pvm(m.loppu, 'loppu'));
    if ('paikka' in m) aseta('paikka', teksti(m.paikka, 200));
    if ('jarjestaja' in m) aseta('jarjestaja', teksti(m.jarjestaja, 200));
    for (const lippu of ['piilotettu', 'joukkuekisa', 'testi']) if (lippu in m) aseta(lippu, totuus(m[lippu]));
    return kisanTransaktio(kilpailuId, async (db) => {
      const [vanha] = (await db.query('select * from kilpailu where id = $1 for update', [kilpailuId])).rows;
      // Toisen kisan ampujat (ja tulokset) saanut kopio pysyy testikisana (010_testikopio.sql).
      if ('testi' in m && !totuus(m.testi) && vanha.testikopio) {
        throw new Virhe(409, 'Kilpailuun on kopioitu toisen kilpailun ampujat, joten se pysyy testikilpailuna');
      }
      if (m.asetukset) {
        // Osittainen päivitys: null poistaa avaimen.
        const uudet = { ...vanha.asetukset };
        for (const [avain, arvo] of Object.entries(tarkistaAsetukset(m.asetukset, { salliNull: true }))) {
          if (arvo === null) delete uudet[avain];
          else uudet[avain] = arvo;
        }
        if ('RANKING_LAHDE' in uudet) {
          const lahde = String(uudet.RANKING_LAHDE).toUpperCase();
          if (!RANKING_LAHTEET.includes(lahde)) throw new Virhe(400, `RANKING_LAHDE: ${RANKING_LAHTEET.join(' tai ')}`);
          if (lahde === 'TAULUKKO' && !vanha.sheet_id) throw new Virhe(400, 'RANKING_LAHDE: kaudella ei ole taulukkoa');
          uudet.RANKING_LAHDE = lahde;
        }
        aseta('asetukset', JSON.stringify(uudet));
      }
      if (kentat.length) await db.query(`update kilpailu set ${kentat.join(', ')} where id = $1`, [kilpailuId, ...arvot]);
      await kirjaa(db, { kilpailuId, taulu: 'kilpailu', avain: { id: kilpailuId }, vanha, uusi: m, kayttaja: kayttaja.sahkoposti });
      const [uusi] = (await db.query('select * from kilpailu where id = $1', [kilpailuId])).rows;
      return { kilpailu: uusi };
    });
  },

  // Testikisan poisto (omistaja tai pääkäyttäjä): vain testiksi merkitty kisa, jota ei ole tuotu taulukosta, ja
  // vahvistus = kisan nimi. Kisan rivit poistuvat kaskadina (osallistujat, tulokset, kirjaus, muutosloki …);
  // ranking_kisa.lahde_kilpailu_id tyhjenee. Lisäksi pois ampujat (henkilo), jotka tulivat vain tästä kisasta
  // (luotu kisan jälkeen eikä muita osallistumisia), ja kisan ladatut tiedostot Blobista. Poisto kirjataan
  // muutoslokiin ilman kisaa (kilpailu_id null), jotta tieto siitä jää.
  async poistaKisa({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'omistaja');
    const tiedot = await kisanTransaktio(kilpailuId, async (db) => {
      const { rows: [k] } = await db.query(`select id, nimi, tyyppi, alku, loppu, testi, sheet_id, luotu,
          (select count(*)::int from osallistuja o where o.kilpailu_id = kilpailu.id) as osallistujia
        from kilpailu where id = $1`, [kilpailuId]);
      if (!k.testi) throw new Virhe(409, 'Vain testikilpailun voi poistaa. Merkitse kilpailu testiksi Asetuksissa.');
      if (k.sheet_id) throw new Virhe(409, 'Taulukosta tuotua kilpailua ei poisteta');
      if (String(runko.vahvistus ?? '').trim() !== k.nimi.trim()) throw new Virhe(400, 'Vahvista poisto kirjoittamalla kilpailun nimi');
      const henkilot = (await db.query('select distinct henkilo_id from osallistuja where kilpailu_id = $1 and henkilo_id is not null',
        [kilpailuId])).rows.map((r) => r.henkilo_id);
      await db.query('delete from kilpailu where id = $1', [kilpailuId]);
      const ampujia = henkilot.length ? (await db.query(`delete from henkilo h where h.id = any($1::bigint[]) and h.luotu >= $2
          and not exists (select 1 from osallistuja o where o.henkilo_id = h.id)`, [henkilot, k.luotu])).rowCount : 0;
      const vanha = { nimi: k.nimi, tyyppi: k.tyyppi, alku: k.alku, loppu: k.loppu, osallistujia: k.osallistujia, ampujia };
      await kirjaa(db, { kilpailuId: null, taulu: 'kilpailu', avain: { id: kilpailuId, poisto: true }, vanha, kayttaja: kayttaja.sahkoposti });
      return { nimi: k.nimi, osallistujia: k.osallistujia, ampujia };
    });
    const tiedostoja = (await poistaKisanMateriaalit(kilpailuId)).length;
    console.info('[HALLINTA] Testikisa poistettu:', kilpailuId, tiedot.nimi, kayttaja.sahkoposti);
    return { poistettu: kilpailuId, ...tiedot, tiedostoja };
  },

  // Radat ja tulossarakkeet korvataan kokonaan. Tulokset säilyvät sarakkeen numeron mukaan.
  async tallennaRakenne({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const rakenne = rakenteenRunko(runko);
    await kisanTransaktio(kilpailuId, (db) => kirjoitaRakenne(db, kilpailuId, rakenne, kayttaja));
    return rakenne;
  },

  // Uusinnat (ratko1, ratko2): kirjurikin saa kirjata ne kuten tulokset. Versio kuten tallennaOsallistujat.
  async tallennaRatkot({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'kirjuri');
    const rivit = lista(runko.rivit, 'rivit').map((r) => ({
      id: kokonais(r.id, 'id'), versio: r.versio == null ? null : kokonais(r.versio, 'versio'),
      ...('ratko1' in r ? { ratko1: kokonais(r.ratko1, 'ratko1') } : {}), ...('ratko2' in r ? { ratko2: kokonais(r.ratko2, 'ratko2') } : {})
    }));
    return kisanTransaktio(kilpailuId, async (db) => {
      const tallennetut = [];
      const ristiriidat = [];
      for (const r of rivit) {
        const { rows: [vanha] } = await db.query('select * from osallistuja where id = $1 and kilpailu_id = $2 for update', [r.id, kilpailuId]);
        if (!vanha) throw new Virhe(404, `Osallistujaa ${r.id} ei ole tässä kisassa`);
        if (r.versio != null && r.versio !== vanha.versio) {
          ristiriidat.push({ id: r.id, nykyinen: { id: vanha.id, versio: vanha.versio, ratko1: vanha.ratko1, ratko2: vanha.ratko2 } });
          continue;
        }
        const sarakkeet = ['ratko1', 'ratko2'].filter((k) => k in r);
        const asetukset = [...sarakkeet.map((k, i) => `${k} = $${i + 2}`), 'versio = versio + 1', 'muokattu = now()'];
        const { rows: [uusi] } = await db.query(`update osallistuja set ${asetukset.join(', ')} where id = $1
          returning id, versio, ratko1, ratko2`, [r.id, ...sarakkeet.map((k) => r[k])]);
        await kirjaa(db, { kilpailuId, taulu: 'osallistuja', avain: { id: r.id }, vanha: { ratko1: vanha.ratko1, ratko2: vanha.ratko2 }, uusi, kayttaja: kayttaja.sahkoposti });
        tallennetut.push(uusi);
      }
      return { osallistujat: tallennetut, ristiriidat };
    });
  },

  // Osallistujat: lisäys (ei id:tä), muutos (id + versio) ja poisto. Versio-ristiriidat palautetaan, muut tallentuvat.
  async tallennaOsallistujat({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const rivit = lista(runko.rivit, 'rivit');
    const poista = lista(runko.poista, 'poista').map((id) => kokonais(id, 'poista'));
    return kisanTransaktio(kilpailuId, async (db) => {
      const tallennetut = [];
      const ristiriidat = [];
      // Ampujarekisteri ajetaan vain, kun nimi, seura tai Sportti-ID voi muuttua (uusi rivi, muutos, Sportti-ID annettu).
      let rekisteriin = false;
      // Poistot ensin, jotta uusi rivi voi saada poistetun numeron.
      // Ampujaa, jolla on tuloksia, ei poisteta vahingossa (tulokset poistuisivat mukana): pakota = true poistaa silti.
      if (poista.length && !totuus(runko.pakota)) {
        const { rows } = await db.query(`select o.id, o.nimi from osallistuja o where o.kilpailu_id = $1 and o.id = any($2::bigint[])
          and exists (select 1 from tulos t where t.osallistuja_id = o.id and t.osumat is not null)`, [kilpailuId, poista]);
        if (rows.length) throw new Virhe(409, `Ampujalla on tuloksia: ${rows.map((r) => r.nimi).join(', ')} (poista tulokset ensin tai pakota)`, { tuloksellisia: rows.map((r) => r.id) });
      }
      for (const id of poista) {
        const { rows: [vanha] } = await db.query('delete from osallistuja where id = $1 and kilpailu_id = $2 returning *', [id, kilpailuId]);
        if (vanha) await kirjaa(db, { kilpailuId, taulu: 'osallistuja', avain: { id }, vanha, kayttaja: kayttaja.sahkoposti });
      }
      for (const r of rivit) {
        const arvot = osallistujanArvot(r);
        const sporttiId = 'sportti_id' in r ? teksti(r.sportti_id, 40) : undefined;
        if (r.id) {
          const [vanha] = (await db.query('select * from osallistuja where id = $1 and kilpailu_id = $2 for update', [r.id, kilpailuId])).rows;
          if (!vanha) throw new Virhe(404, `Osallistujaa ${r.id} ei ole tässä kisassa`);
          if (r.versio != null && Number(r.versio) !== vanha.versio) {
            ristiriidat.push({ id: r.id, nykyinen: vanha });
            continue;
          }
          const sarakkeet = Object.keys(arvot);
          const asetukset = [...sarakkeet.map((s, i) => `${s} = $${i + 2}`), 'versio = versio + 1', 'muokattu = now()'];
          const { rows: [uusi] } = await db.query(
            `update osallistuja set ${asetukset.join(', ')} where id = $1 returning *`, [r.id, ...sarakkeet.map((s) => arvot[s])]);
          if (sporttiId !== undefined) await asetaSporttiId(db, uusi, sporttiId);
          if (sporttiId || uusi.nimi !== vanha.nimi || uusi.seura !== vanha.seura || (sporttiId !== undefined && vanha.henkilo_id && !vanha.henkilo_paatelty)) rekisteriin = true;
          await kirjaa(db, { kilpailuId, taulu: 'osallistuja', avain: { id: r.id }, vanha, uusi, kayttaja: kayttaja.sahkoposti });
          tallennetut.push(uusi);
        } else {
          if (!arvot.nimi) throw new Virhe(400, 'osallistuja: nimi vaaditaan');
          const sarakkeet = Object.keys(arvot);
          const { rows: [uusi] } = await db.query(
            `insert into osallistuja (kilpailu_id, ${sarakkeet.join(', ')}) values ($1, ${sarakkeet.map((_, i) => `$${i + 2}`).join(', ')})
             returning *`, [kilpailuId, ...sarakkeet.map((s) => arvot[s])]);
          if (sporttiId) await asetaSporttiId(db, uusi, sporttiId);
          rekisteriin = true;
          await kirjaa(db, { kilpailuId, taulu: 'osallistuja', avain: { id: uusi.id }, uusi, kayttaja: kayttaja.sahkoposti });
          tallennetut.push(uusi);
        }
      }
      // Ampujarekisteri: tämän kisan osallistujat ilman Sportti-ID:tä linkitetään nimen ja seuran mukaan.
      if (rekisteriin) await paivitaAmpujarekisteri(db, { kilpailuIdt: [kilpailuId] });
      // Sportti-ID henkilöltä mukaan (vain varma linkki), jotta seuraava muutos ei irrota henkilöä.
      const idt = tallennetut.map((o) => o.id);
      const sportti = new Map(idt.length
        ? (await db.query(`select o.id, o.henkilo_id, o.henkilo_paatelty, h.sportti_id from osallistuja o
            left join henkilo h on h.id = o.henkilo_id where o.id = any($1::bigint[])`, [idt])).rows.map((r) => [String(r.id), r])
        : []);
      for (const o of tallennetut) {
        const r = sportti.get(String(o.id));
        Object.assign(o, { henkilo_id: r?.henkilo_id ?? null, henkilo_paatelty: r?.henkilo_paatelty ?? null });
        o.sportti_id = r && !r.henkilo_paatelty ? r.sportti_id || null : null;
      }
      return { osallistujat: tallennetut, ristiriidat, poistetut: poista };
    });
  },

  // Tulokset erissä (offline-jono lähettää uudelleen): avain = laitteen antama idempotenssiavain, versio = arvon versio,
  // jonka laite näki (0 = ei vielä tulosta). osumat null poistaa tuloksen.
  async tallennaTulokset({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'kirjuri');
    const muutokset = lista(runko.muutokset, 'muutokset');
    const maksimit = new Map((await kysy('select nro, maks from asema where kilpailu_id = $1', [kilpailuId])).map((a) => [a.nro, a.maks]));
    return kisanTransaktio(kilpailuId, async (db) => {
      const tallennetut = [];
      const ristiriidat = [];
      const ohitetut = [];
      // Virheellinen rivi ei kaada koko erää: offline-jono saa muut tallennettua ja näyttää virheen rivikohtaisesti.
      const virheet = [];
      for (const m of muutokset) {
        let osallistujaId; let asemaNro; let osumat; let avain;
        try {
          avain = teksti(m?.avain, 200);
          osallistujaId = kokonais(m.osallistuja_id, 'osallistuja_id');
          asemaNro = kokonais(m.asema_nro, 'asema_nro');
          osumat = kokonais(m.osumat, 'osumat');
          if (!maksimit.has(asemaNro)) throw new Virhe(400, `Tulossaraketta ${asemaNro} ei ole`);
          const maks = maksimit.get(asemaNro);
          if (osumat != null && (osumat < 0 || (maks != null && osumat > maks))) throw new Virhe(400, `Tulos ${osumat} ei sovi sarakkeeseen ${asemaNro} (0–${maks})`);
          const { rows: [osallistuja] } = await db.query('select id from osallistuja where id = $1 and kilpailu_id = $2', [osallistujaId, kilpailuId]);
          if (!osallistuja) throw new Virhe(404, `Osallistujaa ${osallistujaId} ei ole tässä kisassa`);
        } catch (virhe) {
          if (!(virhe instanceof Virhe)) throw virhe;
          virheet.push({ avain: avain ?? null, osallistuja_id: osallistujaId ?? null, asema_nro: asemaNro ?? null, status: virhe.status, error: virhe.message });
          continue;
        }
        if (avain) {
          const { rows: [aiempi] } = await db.query('select id from muutosloki where idempotenssi = $1', [avain]);
          if (aiempi) {
            // Nykyinen versio mukaan, jotta solun seuraava muutos tarkistetaan sitä vasten.
            const { rows: [nyt] } = await db.query('select osumat, versio from tulos where osallistuja_id = $1 and asema_nro = $2', [osallistujaId, asemaNro]);
            ohitetut.push({ avain, osallistuja_id: osallistujaId, asema_nro: asemaNro, osumat: nyt?.osumat ?? null, versio: nyt?.versio ?? 0 });
            continue;
          }
        }
        const { rows: [vanha] } = await db.query('select * from tulos where osallistuja_id = $1 and asema_nro = $2 for update', [osallistujaId, asemaNro]);
        const nykyinenVersio = vanha?.versio ?? 0;
        if (m.versio != null && Number(m.versio) !== nykyinenVersio) {
          ristiriidat.push({ osallistuja_id: osallistujaId, asema_nro: asemaNro, avain, nykyinen: vanha || null });
          continue;
        }
        let uusi;
        if (osumat == null && (!vanha || vanha.osumat == null)) {
          uusi = vanha || null;
        } else if (vanha) {
          // Poisto jättää rivin (osumat null), jotta versio jatkuu eikä vanha versio kelpaa uudelleen.
          ({ rows: [uusi] } = await db.query(`update tulos set osumat = $3, versio = versio + 1, muokattu = now(), muokkaaja = $4
            where osallistuja_id = $1 and asema_nro = $2 returning *`, [osallistujaId, asemaNro, osumat, kayttaja.sahkoposti]));
        } else {
          ({ rows: [uusi] } = await db.query(`insert into tulos (osallistuja_id, asema_nro, osumat, muokkaaja)
            values ($1, $2, $3, $4) returning *`, [osallistujaId, asemaNro, osumat, kayttaja.sahkoposti]));
        }
        await kirjaa(db, { kilpailuId, taulu: 'tulos', avain: { osallistuja_id: osallistujaId, asema_nro: asemaNro }, vanha, uusi,
          kayttaja: kayttaja.sahkoposti, idempotenssi: avain });
        tallennetut.push({ osallistuja_id: osallistujaId, asema_nro: asemaNro, osumat, versio: uusi?.versio ?? nykyinenVersio, avain });
      }
      return { tallennetut, ristiriidat, ohitetut, virheet };
    });
  },

  async tallennaJoukkueet({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const joukkueet = lista(runko.joukkueet, 'joukkueet');
    await kisanTransaktio(kilpailuId, async (db) => {
      await db.query('delete from joukkue where kilpailu_id = $1', [kilpailuId]);
      for (const [i, j] of joukkueet.entries()) {
        const nimi = teksti(j.nimi, 200);
        if (!nimi) throw new Virhe(400, 'joukkue: nimi vaaditaan');
        const { rows: [uusi] } = await db.query('insert into joukkue (kilpailu_id, nimi, sarja, jarjestys) values ($1, $2, $3, $4) returning id',
          [kilpailuId, nimi, teksti(j.sarja, 50), i]);
        for (const [k, osallistujaId] of lista(j.jasenet, 'jasenet').entries()) {
          const { rowCount } = await db.query(`insert into joukkue_jasen (joukkue_id, osallistuja_id, jarjestys)
            select $1, id, $3 from osallistuja where id = $2 and kilpailu_id = $4`, [uusi.id, kokonais(osallistujaId, 'jasen'), k, kilpailuId]);
          if (!rowCount) throw new Virhe(404, `Osallistujaa ${osallistujaId} ei ole tässä kisassa`);
        }
      }
      await kirjaa(db, { kilpailuId, taulu: 'joukkue', avain: { id: kilpailuId }, uusi: joukkueet, kayttaja: kayttaja.sahkoposti });
    });
    return { ok: true };
  },

  // Aikataulu korvataan annetuilta päiviltä (paivat), tai kokonaan, jos paivat puuttuu.
  async tallennaAikataulu({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const rivit = lista(runko.rivit, 'rivit').map((r, i) => ({
      paiva: kokonais(r.paiva, 'paiva') || 1, layout_nro: kokonais(r.layout_nro, 'layout_nro'),
      jarjestys: kokonais(r.jarjestys, 'jarjestys') ?? i, aika: aika(r.aika), osallistuja_id: kokonais(r.osallistuja_id, 'osallistuja_id'),
      numero: kokonais(r.numero, 'numero'), nimi: teksti(r.nimi, 200), ryhma: kokonais(r.ryhma, 'ryhma'),
      aloitusasema: kokonais(r.aloitusasema, 'aloitusasema'), tauko: totuus(r.tauko), tuomari: totuus(r.tuomari), teksti: teksti(r.teksti, 100)
    }));
    const paivat = runko.paivat == null ? null : lista(runko.paivat, 'paivat').map((p) => kokonais(p, 'paivat'));
    await kisanTransaktio(kilpailuId, async (db) => {
      if (paivat) await db.query('delete from aikataulu_rivi where kilpailu_id = $1 and paiva = any($2::int[])', [kilpailuId, paivat]);
      else await db.query('delete from aikataulu_rivi where kilpailu_id = $1', [kilpailuId]);
      for (const r of rivit) {
        if (paivat && !paivat.includes(r.paiva)) throw new Virhe(400, `Rivin päivä ${r.paiva} ei ole päivissä ${paivat.join(', ')}`);
        await db.query(`insert into aikataulu_rivi (kilpailu_id, paiva, layout_nro, jarjestys, aika, osallistuja_id, numero, nimi, ryhma,
                          aloitusasema, tauko, tuomari, teksti) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [kilpailuId, r.paiva, r.layout_nro, r.jarjestys, r.aika, r.osallistuja_id, r.numero, r.nimi, r.ryhma, r.aloitusasema, r.tauko, r.tuomari, r.teksti]);
      }
      await kirjaa(db, { kilpailuId, taulu: 'aikataulu_rivi', avain: { id: kilpailuId, paivat }, uusi: { maara: rivit.length }, kayttaja: kayttaja.sahkoposti });
    });
    return { rivit: rivit.length };
  },

  async tallennaIlmoittautumiset({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const rivit = lista(runko.rivit, 'rivit');
    const poista = lista(runko.poista, 'poista').map((id) => kokonais(id, 'poista'));
    return kisanTransaktio(kilpailuId, async (db) => {
      const tallennetut = [];
      for (const r of rivit) {
        const arvot = ilmoittautumisenArvot(r);
        if (!r.id) arvot.lahde ||= 'MUU';
        if ((!r.id || 'nimi' in r) && !arvot.nimi) throw new Virhe(400, 'ilmoittautuminen: nimi vaaditaan');
        if (r.id && !Object.keys(arvot).length) continue;
        const sarakkeet = Object.keys(arvot);
        const tulos = r.id
          ? await db.query(`update ilmoittautuminen set ${sarakkeet.map((s, i) => `${s} = $${i + 3}`).join(', ')}
                            where id = $1 and kilpailu_id = $2 returning *`, [r.id, kilpailuId, ...sarakkeet.map((s) => arvot[s])])
          : await db.query(`insert into ilmoittautuminen (kilpailu_id, ${sarakkeet.join(', ')})
                            values ($1, ${sarakkeet.map((_, i) => `$${i + 2}`).join(', ')}) returning *`, [kilpailuId, ...sarakkeet.map((s) => arvot[s])]);
        if (!tulos.rows[0]) throw new Virhe(404, `Ilmoittautumista ${r.id} ei ole tässä kisassa`);
        tallennetut.push(tulos.rows[0]);
      }
      if (poista.length) await db.query('delete from ilmoittautuminen where kilpailu_id = $1 and id = any($2::bigint[])', [kilpailuId, poista]);
      await kirjaa(db, { kilpailuId, taulu: 'ilmoittautuminen', avain: { id: kilpailuId }, uusi: { tallennetut: tallennetut.length, poista }, kayttaja: kayttaja.sahkoposti });
      return { ilmoittautumiset: tallennetut, poistetut: poista };
    });
  },

  async tallennaSaapuminen({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const osallistujaId = kokonais(runko.osallistuja_id, 'osallistuja_id');
    return kisanTransaktio(kilpailuId, async (db) => {
      const { rows: [o] } = await db.query('select id from osallistuja where id = $1 and kilpailu_id = $2', [osallistujaId, kilpailuId]);
      if (!o) throw new Virhe(404, 'Osallistujaa ei ole tässä kisassa');
      const { rows: [vanha] } = await db.query('select * from saapuminen where osallistuja_id = $1 for update', [osallistujaId]);
      let uusi = null;
      if (runko.poista) {
        await db.query('delete from saapuminen where osallistuja_id = $1', [osallistujaId]);
      } else {
        const summa = (arvo) => (arvo === null || arvo === undefined || arvo === '' ? null : Number(arvo));
        ({ rows: [uusi] } = await db.query(
          `insert into saapuminen (osallistuja_id, saapunut, maksutapa, summa, maksutapa2, summa2, ennen, muokkaaja, muokattu)
           values ($1, $2, $3, $4, $5, $6, $7, $8, now())
           on conflict (osallistuja_id) do update set saapunut = excluded.saapunut, maksutapa = excluded.maksutapa, summa = excluded.summa,
             maksutapa2 = excluded.maksutapa2, summa2 = excluded.summa2, ennen = excluded.ennen, muokkaaja = excluded.muokkaaja, muokattu = now()
           returning *`,
          [osallistujaId, runko.saapunut ? new Date(runko.saapunut).toISOString() : null, teksti(runko.maksutapa, 20), summa(runko.summa),
            teksti(runko.maksutapa2, 20), summa(runko.summa2), teksti(runko.ennen, 100), kayttaja.sahkoposti]));
      }
      await kirjaa(db, { kilpailuId, taulu: 'saapuminen', avain: { osallistuja_id: osallistujaId }, vanha, uusi, kayttaja: kayttaja.sahkoposti });
      return { saapuminen: uusi };
    });
  },

  async tallennaFinaali({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const ottelut = lista(runko.ottelut, 'ottelut');
    const sarjat = runko.sarjat == null ? null : lista(runko.sarjat, 'sarjat').map((s) => String(s));
    await kisanTransaktio(kilpailuId, async (db) => {
      if (sarjat) await db.query('delete from finaali_ottelu where kilpailu_id = $1 and sarja = any($2::text[])', [kilpailuId, sarjat]);
      else await db.query('delete from finaali_ottelu where kilpailu_id = $1', [kilpailuId]);
      for (const [i, o] of ottelut.entries()) {
        const voittaja = teksti(o.voittaja, 200);
        await db.query(`insert into finaali_ottelu (kilpailu_id, sarja, kierros, ottelu_nro, siemen_a, siemen_b, osallistuja_a, osallistuja_b,
                          nimi_a, nimi_b, tulos_a, tulos_b, voittaja, ratko) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [kilpailuId, teksti(o.sarja, 50) || '', teksti(o.kierros, 50) || '', kokonais(o.ottelu_nro, 'ottelu_nro') ?? i + 1,
          kokonais(o.siemen_a, 'siemen_a'), kokonais(o.siemen_b, 'siemen_b'), kokonais(o.osallistuja_a, 'osallistuja_a'),
          kokonais(o.osallistuja_b, 'osallistuja_b'), teksti(o.nimi_a, 200), teksti(o.nimi_b, 200), kokonais(o.tulos_a, 'tulos_a'),
          kokonais(o.tulos_b, 'tulos_b'), voittaja, teksti(o.ratko, 100)]);
      }
      await kirjaa(db, { kilpailuId, taulu: 'finaali_ottelu', avain: { id: kilpailuId, sarjat }, uusi: ottelut, kayttaja: kayttaja.sahkoposti });
    });
    return { ottelut: ottelut.length };
  },

  // Kauden ranking (005_ranking.sql): kisat ja tulokset korvataan kokonaan. Vain tietokantakaudelle
  // (RANKING_LAHDE = TIETOKANTA); taulukkokausi muokataan taulukossa ja päivitetään tuonnilla.
  async tallennaRanking({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const syote = rankingSyote(runko);
    return kisanTransaktio(kilpailuId, async (db) => {
      const [k] = (await db.query('select tyyppi, sheet_id, asetukset from kilpailu where id = $1', [kilpailuId])).rows;
      if (k.tyyppi !== 'RANKING') throw new Virhe(400, 'Kisa ei ole ranking');
      if (rankingLahde(k) !== 'TIETOKANTA') throw new Virhe(409, 'Kauden lähde on taulukko: muokkaa taulukkoa tai vaihda lähteeksi tietokanta');
      const vanhat = (await db.query('select count(*)::int as kisat, (select count(*)::int from ranking_tulos where kilpailu_id = $1) as tulokset from ranking_kisa where kilpailu_id = $1', [kilpailuId])).rows[0];
      await kirjoitaRanking(db, kilpailuId, syote, kayttaja.sahkoposti);
      await kirjaa(db, { kilpailuId, taulu: 'ranking', avain: { id: kilpailuId }, vanha: vanhat,
        uusi: { kisat: syote.kisat.map((x) => x.koodi), tulokset: syote.tulokset.length }, kayttaja: kayttaja.sahkoposti });
      return { kisat: syote.kisat.length, tulokset: syote.tulokset.length };
    });
  },

  // Taulukkokauden päivitys heti (sama tuonti kuin tuonti.yml:n rankingit-ajo, db/tuonti/ranking.js). Taulukkoa vain luetaan.
  async paivitaRankingTaulukosta({ kayttaja, runko, haeRankingKuva }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const [k] = await kysy('select id, nimi, tyyppi, alku, loppu, paikka, piilotettu, sheet_id, asetukset from kilpailu where id = $1', [kilpailuId]);
    if (k.tyyppi !== 'RANKING') throw new Virhe(400, 'Kisa ei ole ranking');
    if (!k.sheet_id) throw new Virhe(400, 'Kaudella ei ole taulukkoa');
    if (rankingLahde(k) !== 'TAULUKKO') throw new Virhe(409, 'Kauden lähde on tietokanta: taulukosta ei päivitetä');
    const { jasennaRanking, tarkistaRanking, lataaRanking, vertaaRankingTietokantaan } = await import('../db/tuonti/ranking.js');
    const kuva = await haeRankingKuva({
      id: k.id, nimi: k.nimi, alku: k.alku, loppu: k.loppu, sheetId: k.sheet_id, piilotettu: k.piilotettu, tyyppi: 'RANKING', paikka: k.paikka
    });
    const malli = jasennaRanking(kuva);
    const tarkistus = tarkistaRanking(malli);
    const asiakas = await tietokanta().connect();
    try {
      let lataus;
      try {
        lataus = await lataaRanking(asiakas, malli);
      } catch (virhe) {
        throw new Virhe(409, `Taulukkoa ei tuotu: ${virhe.message}`);
      }
      if (lataus.ohitettu) throw new Virhe(409, `Taulukkoa ei tuotu: ${lataus.ohitettu}`);
      const vertailu = await vertaaRankingTietokantaan(asiakas, malli, kilpailuId);
      await kirjaa(asiakas, { kilpailuId, taulu: 'ranking_tuonti', avain: { id: kilpailuId },
        uusi: { kisat: malli.ranking.kisat.length, tulokset: malli.ranking.tulokset.length }, kayttaja: kayttaja.sahkoposti });
      return {
        kisat: malli.ranking.kisat.length, tulokset: malli.ranking.tulokset.length,
        tasmaa: vertailu.tasmaa, ok: tarkistus.ok && vertailu.ok,
        huomiot: [...tarkistus.huomiot, ...tarkistus.virheet, ...vertailu.virheet].map((x) => (typeof x === 'string' ? x : x.kuvaus)).slice(0, 20)
      };
    } finally {
      asiakas.release();
    }
  },

  async tallennaMateriaalit({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const materiaalit = lista(runko.materiaalit, 'materiaalit').map((m, i) => {
      const url = teksti(m.url, 2000);
      // https-osoite (esim. Drive) tai hallinnassa ladattu tiedosto (/api/logoProxy?materiaali=…, src/utils/omatMateriaalit.js).
      const oma = omaMateriaali(url);
      if (!url || (!oma && !/^https:\/\//.test(url))) throw new Virhe(400, 'materiaali: https-osoite tai ladattu tiedosto vaaditaan');
      if (oma && !oma.slice(MATERIAALI_OSOITE.length).startsWith(`${kilpailuId}/`)) throw new Virhe(400, 'materiaali: toisen kisan tiedosto');
      const tyyppi = String(m.tyyppi || '').toUpperCase();
      if (!['LOGO', 'OHJE'].includes(tyyppi)) throw new Virhe(400, 'materiaali: tyyppi LOGO tai OHJE');
      return { tyyppi, nimi: teksti(m.nimi, 200) || tyyppi, url: oma || url, jarjestys: i };
    });
    // tunnetut = rivien id:t, jotka selain näki. Rivi, jota se ei nähnyt (toisen järjestäjän juuri lataama), säilyy
    // listan lopussa, eikä sen tiedostoa poisteta. Ilman tunnetut-listaa koko lista korvataan kuten ennen.
    const tunnetut = runko.tunnetut == null ? null : new Set(lista(runko.tunnetut, 'tunnetut').map(String));
    const { vanhat, uudet } = await kisanTransaktio(kilpailuId, async (db) => {
      const { rows } = await db.query('select id, tyyppi, nimi, url, jarjestys from materiaali where kilpailu_id = $1 order by tyyppi, jarjestys, id', [kilpailuId]);
      const sailyvat = tunnetut ? rows.filter((r) => !tunnetut.has(String(r.id))) : [];
      const kaikki = [...materiaalit, ...sailyvat.map((r) => ({ tyyppi: r.tyyppi, nimi: r.nimi, url: r.url }))]
        .map((m, i) => ({ ...m, jarjestys: i }));
      await db.query('delete from materiaali where kilpailu_id = $1', [kilpailuId]);
      for (const m of kaikki) {
        await db.query('insert into materiaali (kilpailu_id, tyyppi, nimi, url, jarjestys) values ($1, $2, $3, $4, $5)',
          [kilpailuId, m.tyyppi, m.nimi, m.url, m.jarjestys]);
      }
      await kirjaa(db, { kilpailuId, taulu: 'materiaali', avain: { id: kilpailuId }, vanha: rows, uusi: kaikki, kayttaja: kayttaja.sahkoposti });
      return { vanhat: rows, uudet: kaikki };
    });
    // Poistetut tiedostot pois Blobista vasta, kun tallennus on onnistunut.
    await siivoaMateriaalit(kilpailuId, { vanhat: vanhat.map((m) => m.url), uudet: uudet.map((m) => m.url) });
    return { materiaalit: await lueMateriaalit(kilpailuId) };
  },

  // Tiedoston lataus: { id, tyyppi, nimi, tiedosto (base64) } → tiedosto Blobiin ja rivi listan loppuun.
  async lataaMateriaali({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const tyyppi = String(runko.tyyppi || '').toUpperCase();
    if (!['LOGO', 'OHJE'].includes(tyyppi)) throw new Virhe(400, 'materiaali: tyyppi LOGO tai OHJE');
    const nimi = teksti(runko.nimi, 200) || tyyppi;
    let url;
    try {
      url = await tallennaMateriaali(kilpailuId, tarkistaTiedosto(runko.tiedosto, tyyppi));
    } catch (virhe) {
      if (virhe instanceof MateriaaliVirhe) throw new Virhe(virhe.status, virhe.message);
      throw virhe;
    }
    await kisanTransaktio(kilpailuId, async (db) => {
      const { rows: [{ seuraava }] } = await db.query(
        'select coalesce(max(jarjestys) + 1, 0)::int as seuraava from materiaali where kilpailu_id = $1', [kilpailuId]);
      const { rows: [rivi] } = await db.query(`insert into materiaali (kilpailu_id, tyyppi, nimi, url, jarjestys)
        values ($1, $2, $3, $4, $5) returning id, tyyppi, nimi, url, jarjestys`, [kilpailuId, tyyppi, nimi, url, seuraava]);
      await kirjaa(db, { kilpailuId, taulu: 'materiaali', avain: { id: kilpailuId, materiaali: rivi.id }, uusi: rivi, kayttaja: kayttaja.sahkoposti });
    });
    return { materiaalit: await lueMateriaalit(kilpailuId) };
  },

  async tallennaJasenet({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'omistaja');
    const jasenet = lista(runko.jasenet, 'jasenet').map((j) => {
      const sahkoposti = sahkopostiArvo(j.sahkoposti);
      if (!ROOLIEN_TASO[j.rooli]) throw new Virhe(400, 'rooli: omistaja, toimisto tai kirjuri');
      return { sahkoposti, rooli: j.rooli };
    });
    if (!jasenet.some((j) => j.rooli === 'omistaja') && !kayttaja.paakayttaja) throw new Virhe(400, 'Kisalla on oltava omistaja');
    await kisanTransaktio(kilpailuId, async (db) => {
      const { rows: vanhat } = await db.query(`select k.sahkoposti, j.rooli from kilpailu_jasen j join kayttaja k on k.id = j.kayttaja_id
        where j.kilpailu_id = $1`, [kilpailuId]);
      await db.query('delete from kilpailu_jasen where kilpailu_id = $1', [kilpailuId]);
      for (const j of jasenet) {
        const { rows: [k] } = await db.query(`insert into kayttaja (sahkoposti) values ($1)
          on conflict (sahkoposti) do update set sahkoposti = excluded.sahkoposti returning id`, [j.sahkoposti]);
        await db.query('insert into kilpailu_jasen (kilpailu_id, kayttaja_id, rooli) values ($1, $2, $3)', [kilpailuId, k.id, j.rooli]);
      }
      await kirjaa(db, { kilpailuId, taulu: 'kilpailu_jasen', avain: { id: kilpailuId }, vanha: vanhat, uusi: jasenet, kayttaja: kayttaja.sahkoposti });
    });
    return { jasenet };
  },

  // Numerolapun pohja Google Slidesista (ScoringLibin BibModule-pohja). pohjaId: tuo uudelleen saman pohjan päälle.
  async tuoSlidesPohja({ kayttaja, runko, tuoSlides }) {
    const vanha = runko.pohjaId ? await vaadiPohja(kayttaja, runko.pohjaId, 'toimisto') : null;
    const kilpailuId = vanha ? vanha.kilpailu_id : await uudenPohjanKisa(kayttaja, runko);
    let tuotu;
    try {
      tuotu = await tuoSlides({ osoite: teksti(runko.osoite, 500), sivu: kokonais(runko.sivu, 'sivu') });
    } catch (virhe) {
      if (virhe instanceof TuontiVirhe) throw new Virhe(virhe.status, virhe.message);
      throw virhe;
    }
    const nimi = teksti(runko.nimi, 200) || vanha?.nimi || tuotu.nimi;
    const rivi = await tallennaPohjaRivi(kayttaja, { vanha, kilpailuId, nimi, lahde: 'SLIDES', lahdeId: tuotu.id, pohja: tuotu.pohja });
    return { pohja: { ...rivi, pohja: tuotu.pohja }, dia: tuotu.dia, dioja: tuotu.dioja, varoitukset: tuotu.varoitukset };
  },

  // Pohja selaimesta: kuvapohja (Canva ym.) tai muokattu pohja. Uusi pohja on aina KUVA-pohja.
  async tallennaTulostepohja({ kayttaja, runko }) {
    const vanha = runko.pohjaId ? await vaadiPohja(kayttaja, runko.pohjaId, 'toimisto') : null;
    const kilpailuId = vanha ? vanha.kilpailu_id : await uudenPohjanKisa(kayttaja, runko);
    let pohja;
    try {
      pohja = tarkistaPohja(runko.pohja);
    } catch (virhe) {
      throw new Virhe(400, virhe.message);
    }
    const nimi = teksti(runko.nimi, 200) || vanha?.nimi;
    if (!nimi) throw new Virhe(400, 'nimi vaaditaan');
    const rivi = await tallennaPohjaRivi(kayttaja, { vanha, kilpailuId, nimi, lahde: 'KUVA', lahdeId: null, pohja });
    return { pohja: { ...rivi, pohja } };
  },

  async poistaTulostepohja({ kayttaja, runko }) {
    const rivi = await vaadiPohja(kayttaja, runko.pohjaId, 'toimisto');
    await transaktio(async (db) => {
      await db.query('delete from tulostepohja where id = $1', [rivi.id]);
      await kirjaa(db, { kilpailuId: rivi.kilpailu_id, taulu: 'tulostepohja', avain: { id: rivi.id }, vanha: { nimi: rivi.nimi, lahde: rivi.lahde }, kayttaja: kayttaja.sahkoposti });
    });
    return { poistettu: rivi.id };
  },

  // Kiti (api/_lib/kiti.js): tunnukset ovat palvelimella. Tuomarikortit luetaan liiton tuotannosta, tulokset
  // lähetetään oletuksena testipalveluun (KITI_TULOKSET_URL).
  async kitiTuomarit({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'toimisto');
    const pyydetyt = lista(runko.sporttiIdt, 'sporttiIdt');
    if (pyydetyt.length > MAKS_TARKISTETTAVIA) throw new Virhe(400, `Enintään ${MAKS_TARKISTETTAVIA} Sportti-ID:tä kerralla`);
    // Vain tämän kisan osallistujat: liiton tunnuksilla ei haeta muiden tietoja.
    const omat = await kisanSporttiIdt(kilpailuId);
    const idt = pyydetyt.map((x) => String(x ?? '').trim()).filter((x) => omat.has(x));
    try {
      const a = kitiAsetukset();
      const istunto = await kitiKirjaudu({ pohja: a.tuomaritUrl, kayttaja: a.kayttaja, salasana: a.salasana });
      return { tilat: await tuomarikortit(idt, istunto), osoite: a.tuomaritUrl };
    } catch (e) {
      if (e instanceof KitiVirhe) throw new Virhe(e.status, e.message);
      throw e;
    }
  },

  // Vain omistaja lähettää, ja kisa sidotaan yhteen Kitin kilpailuun (KITI_KILPAILU asetuksissa, ensimmäinen lähetys
  // tallentaa sen); toisen numeron voi antaa vain pääkäyttäjä. Rivien Sportti-ID:t ovat tämän kisan osallistujia.
  async kitiLahetys({ kayttaja, runko }) {
    const { kilpailuId } = await vaadiRooli(kayttaja, runko.id, 'omistaja');
    const kitiKilpailu = kokonais(runko.kitiKilpailu, 'kitiKilpailu');
    if (!(kitiKilpailu > 0)) throw new Virhe(400, 'kitiKilpailu: Kitin kilpailun numero vaaditaan');
    const [k] = await kysy(`select asetukset->>'KITI_KILPAILU' as kiti from kilpailu where id = $1`, [kilpailuId]);
    if (k?.kiti && String(k.kiti) !== String(kitiKilpailu) && !kayttaja.paakayttaja) {
      throw new Virhe(403, `Kisa on sidottu Kitin kilpailuun ${k.kiti}. Vain pääkäyttäjä voi vaihtaa sen.`);
    }
    try {
      const rivit = tarkistaRivit(runko.rivit);
      const omat = await kisanSporttiIdt(kilpailuId);
      const vieras = rivit.flatMap((r) => [r.sport_id, ...String(r.team_members).split(',')]).map((x) => x.trim()).find((x) => x && !omat.has(x));
      if (vieras) throw new Virhe(400, `Sportti-ID ${vieras} ei ole tämän kisan osallistuja`);
      const a = kitiAsetukset();
      const istunto = await kitiKirjaudu({ pohja: a.tuloksetUrl, kayttaja: a.kayttaja, salasana: a.salasana });
      if (!k?.kiti || String(k.kiti) !== String(kitiKilpailu)) {
        await kysy(`update kilpailu set asetukset = coalesce(asetukset, '{}'::jsonb) || jsonb_build_object('KITI_KILPAILU', $2::text) where id = $1`, [kilpailuId, String(kitiKilpailu)]);
      }
      const tulokset = await lahetaTulokset(kitiKilpailu, rivit, istunto);
      // Loki ei saa kaataa vastausta: rivit ovat jo Kitissä, ja näkymän pitää tietää mitkä.
      try {
        await transaktio((db) => kirjaa(db, { kilpailuId, taulu: 'kiti', avain: { kitiKilpailu }, uusi: { osoite: a.tuloksetUrl, lahetetty: tulokset.filter((t) => t.ok).length, virheita: tulokset.filter((t) => !t.ok).length }, kayttaja: kayttaja.sahkoposti }));
      } catch (e) {
        console.error('[HALLINTA] kiti-loki:', e);
      }
      return { tulokset, osoite: a.tuloksetUrl };
    } catch (e) {
      if (e instanceof KitiVirhe) throw new Virhe(e.status, e.message);
      throw e;
    }
  },

  // Pääkäyttäjä hyväksyy järjestäjän luomaan omia kisoja tai perii luvan. Perutun luvan jälkeen jo luodut kisat
  // jäävät hänelle (omistajuus on kisan jäsenyys), mutta uusia hän ei luo.
  async tallennaJarjestaja({ kayttaja, runko }) {
    if (!kayttaja.paakayttaja) throw new Virhe(403, 'Vain pääkäyttäjä hyväksyy järjestäjiä');
    const sahkoposti = sahkopostiArvo(runko.sahkoposti);
    const luontioikeus = totuus(runko.luontioikeus);
    const jarjestaja = await transaktio(async (db) => {
      const { rows: [vanha] } = await db.query('select luontioikeus from kayttaja where sahkoposti = $1 for update', [sahkoposti]);
      const { rows: [rivi] } = await db.query(`insert into kayttaja (sahkoposti, luontioikeus) values ($1, $2)
        on conflict (sahkoposti) do update set luontioikeus = excluded.luontioikeus
        returning sahkoposti, nimi, paakayttaja, luontioikeus, kirjautunut`, [sahkoposti, luontioikeus]);
      await kirjaa(db, { kilpailuId: null, taulu: 'kayttaja', avain: { sahkoposti }, vanha: vanha ? { luontioikeus: vanha.luontioikeus } : null,
        uusi: { luontioikeus }, kayttaja: kayttaja.sahkoposti });
      return rivi;
    });
    return { jarjestaja: { ...jarjestaja, paakayttaja: jarjestaja.paakayttaja || paakayttajatYmparistosta().has(sahkoposti) } };
  },

  async tallennaSeurat({ kayttaja, runko }) {
    if (!kayttaja.paakayttaja) throw new Virhe(403, 'Vain pääkäyttäjä muokkaa seuroja');
    const seurat = lista(runko.seurat, 'seurat');
    await transaktio(async (db) => {
      for (const s of seurat) {
        const nimi = teksti(s.nimi, 200);
        if (!nimi) throw new Virhe(400, 'seura: nimi vaaditaan');
        await db.query(`insert into seura (nimi, lyhenne) values ($1, $2) on conflict (nimi) do update set lyhenne = excluded.lyhenne`,
          [nimi, teksti(s.lyhenne, 50)]);
      }
      await kirjaa(db, { kilpailuId: null, taulu: 'seura', avain: {}, uusi: seurat, kayttaja: kayttaja.sahkoposti });
    });
    return { seurat: seurat.length };
  }
};

function osallistujanArvot(r) {
  const arvot = {};
  const jos = (kentta, fn) => { if (kentta in r) arvot[kentta] = fn(r[kentta]); };
  jos('numero', (v) => kokonais(v, 'numero'));
  jos('nimi', (v) => teksti(v, 200));
  jos('sarja', (v) => teksti(v, 50));
  jos('seura', (v) => teksti(v, 200));
  jos('ryhma', (v) => kokonais(v, 'ryhma'));
  jos('aloitusasema', (v) => kokonais(v, 'aloitusasema'));
  jos('tila', (v) => {
    const t = String(v || 'MUKANA').toUpperCase();
    if (!['MUKANA', 'PERUTTU'].includes(t)) throw new Virhe(400, 'tila: MUKANA tai PERUTTU');
    return t;
  });
  jos('tulostila', (v) => teksti(v, 10));
  jos('tuomari', totuus);
  jos('ratko1', (v) => kokonais(v, 'ratko1'));
  jos('ratko2', (v) => kokonais(v, 'ratko2'));
  jos('huom', (v) => teksti(v, 2000));
  if ('nimi' in arvot && !arvot.nimi) throw new Virhe(400, 'osallistuja: nimi vaaditaan');
  return arvot;
}

// Ilmoittautumisen kentät: vain annetut muuttuvat (päivitys ei tyhjennä lähdettä, siirtoa tai yhteystietoja).
function ilmoittautumisenArvot(r) {
  const arvot = {};
  const jos = (kentta, fn) => { if (kentta in r) arvot[kentta] = fn(r[kentta]); };
  jos('lahde', (v) => {
    const t = String(v || 'MUU').toUpperCase();
    if (!['SUOMISPORT', 'LOMAKE', 'GOOGLE_LOMAKE', 'MUU'].includes(t)) throw new Virhe(400, 'lahde: SUOMISPORT, LOMAKE, GOOGLE_LOMAKE tai MUU');
    return t;
  });
  jos('nimi', (v) => teksti(v, 200));
  jos('sarja', (v) => teksti(v, 50));
  jos('seura', (v) => teksti(v, 200));
  jos('sportti_id', (v) => teksti(v, 40));
  jos('sahkoposti', (v) => teksti(v, 200));
  jos('puhelin', (v) => teksti(v, 50));
  jos('lisatiedot', (v) => teksti(v, 2000));
  jos('tuomarikortti', (v) => teksti(v, 100));
  jos('maksu_tarkistettava', totuus);
  jos('varasija', totuus);
  jos('siirretty', (v) => (v ? new Date(v).toISOString() : null));
  jos('osallistuja_id', (v) => kokonais(v, 'osallistuja_id'));
  return arvot;
}

async function asetaSporttiId(db, osallistuja, sporttiId) {
  if (!sporttiId) {
    // Päätelty linkki (ampujarekisteri) ei näy kisan tiedoissa, joten tyhjä Sportti-ID ei irrota sitä.
    await db.query('update osallistuja set henkilo_id = null where id = $1 and henkilo_paatelty is null', [osallistuja.id]);
    return;
  }
  const { rows: [h] } = await db.query(`insert into henkilo (sportti_id, nimi) values ($1, $2)
    on conflict (sportti_id) do update set nimi = excluded.nimi returning id`, [sporttiId, osallistuja.nimi]);
  await db.query('update osallistuja set henkilo_id = $2, henkilo_paatelty = null where id = $1', [osallistuja.id, h.id]);
}

// Asetukset: KISANSPEKSIT-avaimet, arvot tekstiä, lukuja, totuusarvoja tai tekstilistoja.
export function tarkistaAsetukset(asetukset, { salliNull = false } = {}) {
  if (typeof asetukset !== 'object' || Array.isArray(asetukset)) throw new Virhe(400, 'asetukset: objekti');
  const tulos = {};
  for (const [avain, arvo] of Object.entries(asetukset)) {
    if (!avain || avain.length > 60) throw new Virhe(400, `asetus: avain ${avain}`);
    const sallittu = (salliNull && arvo === null) || ['string', 'number', 'boolean'].includes(typeof arvo)
      || (Array.isArray(arvo) && arvo.every((x) => typeof x === 'string'));
    if (!sallittu) throw new Virhe(400, `asetus ${avain}: teksti, luku, totuusarvo tai tekstilista`);
    if (typeof arvo === 'string' && arvo.length > 2000) throw new Virhe(400, `asetus ${avain}: liian pitkä`);
    tulos[avain] = arvo;
  }
  return tulos;
}

// Rankingtaulukon tilannekuva lukutilillä (GOOGLE_CLIENT_EMAIL), kuten tuonnissa.
async function haeRankingTaulukosta(rekisteri) {
  const { haeTilannekuva, luoGooglePyynto } = await import('../db/tuonti/lue.js');
  return haeTilannekuva(await luoGooglePyynto(), rekisteri);
}

// ---------- käsittelijä ----------

function lahetaJson(res, status, body) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'private, no-store');
  return res.status(status).json(body);
}

async function lueRunko(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  let data = '';
  for await (const pala of req) data += pala;
  return data ? JSON.parse(data) : {};
}

export function luoKasittelija({ tarkistaToken = tarkistaGoogleToken, tuoSlides = tuoSlidesPohja, haeRankingKuva = haeRankingTaulukosta } = {}) {
  return async function handler(req, res) {
    if (!onkoTietokanta()) return lahetaJson(res, 503, { error: 'Tietokantaa ei ole määritetty (DATABASE_URL)' });
    const toiminto = String(req.query?.toiminto || '');
    try {
      if (req.method === 'GET') {
        const fn = lukuToiminnot[toiminto];
        if (!fn) throw new Virhe(404, 'Tuntematon toiminto');
        const kayttaja = await istunnonKayttaja(req);
        if (!kayttaja && toiminto !== 'istunto') throw new Virhe(401, 'Kirjaudu sisään');
        return lahetaJson(res, 200, await fn({ req, res, kayttaja, kysely: req.query || {} }));
      }
      if (req.method !== 'POST') throw new Virhe(405, 'Vain GET tai POST');
      if (req.headers?.['x-hallinta'] !== '1') throw new Virhe(403, 'X-Hallinta-otsake puuttuu');
      const runko = await lueRunko(req).catch(() => { throw new Virhe(400, 'Runko ei ole JSONia'); });

      if (toiminto === 'kirjaudu') {
        let tiedot;
        try {
          tiedot = await tarkistaToken(runko.idToken);
        } catch (virhe) {
          throw new Virhe(401, `Googlen kirjautuminen ei kelpaa: ${virhe.message}`);
        }
        const [rivi] = await kysy(`insert into kayttaja (sahkoposti, nimi) values ($1, $2)
          on conflict (sahkoposti) do update set nimi = coalesce(excluded.nimi, kayttaja.nimi) returning id`, [tiedot.sahkoposti, tiedot.nimi]);
        const kayttaja = await kayttajaSahkopostilla(tiedot.sahkoposti);
        const [jasen] = await kysy('select 1 from kilpailu_jasen where kayttaja_id = $1 limit 1', [rivi.id]);
        if (!kayttaja.saaLuoda && !jasen) throw new Virhe(403, `${tiedot.sahkoposti} ei ole minkään kisan järjestäjä`);
        // Omistaja näkee Käyttöoikeudet-sivulla, onko kutsuttu jo kirjautunut.
        await kysy('update kayttaja set kirjautunut = now() where id = $1', [rivi.id]);
        asetaIstuntoEvaste(req, res, luoIstunto(kayttaja.sahkoposti));
        return lahetaJson(res, 200, { kayttaja: istunnonTiedot(kayttaja) });
      }

      // Uloskirjautuminen ei vaadi voimassa olevaa istuntoa: vanhentuneenkin evästeen voi poistaa.
      if (toiminto === 'kirjauduUlos') {
        asetaIstuntoEvaste(req, res, '');
        return lahetaJson(res, 200, { ok: true });
      }

      const fn = kirjoitusToiminnot[toiminto];
      if (!fn) throw new Virhe(404, 'Tuntematon toiminto');
      const kayttaja = await istunnonKayttaja(req);
      if (!kayttaja) throw new Virhe(401, 'Kirjaudu sisään');
      return lahetaJson(res, 200, await fn({ req, res, kayttaja, runko, tuoSlides, haeRankingKuva }));
    } catch (virhe) {
      if (virhe instanceof Virhe) return lahetaJson(res, virhe.status, { error: virhe.message, ...virhe.lisat });
      if (virhe?.code === '23505') return lahetaJson(res, 409, { error: 'Arvo on jo käytössä', yksityiskohta: virhe.detail });
      if (virhe?.code === '23503' || virhe?.code === '23514' || virhe?.code === '22P02') {
        return lahetaJson(res, 400, { error: 'Virheellinen arvo', yksityiskohta: virhe.detail || virhe.message });
      }
      console.error(`[HALLINTA] ${toiminto}:`, virhe);
      return lahetaJson(res, 500, { error: 'Palvelinvirhe' });
    }
  };
}

export default luoKasittelija();
