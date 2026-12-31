// api/_lib/ampujarekisteri.js
// Ampujarekisteri: jokainen kisan osallistuja linkitetään henkilöön (henkilo), myös ilman Sportti-ID:tä, jotta saman
// ampujan tulokset löytyvät kisojen yli (hallinnan Ampujat-sivu, toiminto ampujahaku). Migraatio 009.
//
// Säännöt osallistujalle, jolla ei ole Sportti-ID:tä (nimen sanajärjestys ohitetaan aina) (linkki Sportti-ID:llä tai käsin pysyy aina ennallaan):
//   1. NIMI_SEURA: sama nimi (sanajärjestys ohitetaan) ja seura (lyhenne = seuran nimi) kuin täsmälleen yhdellä
//      ID:llisellä henkilöllä.
//   2. NIMI: nimi ja seura eivät täsmää kehenkään, mutta nimellä on täsmälleen yksi ID:llinen henkilö (seura vaihtunut).
//   3. REKISTERI: muuten ID:tön henkilö nimen ja seuran mukaan (avain "nimi|seura"); saman nimen ja seuran rivit yhdistyvät.
//      Rivi ilman seuraa liittyy saman nimen ainoaan seuralliseen ID:ttömään henkilöön (useampi: oma seuraton henkilö).
//   Kaksi ID:llistä samannimistä samassa seurassa (tai eri seuroissa, kun seura ei ratkaise): ei linkkiä (epäselvä).
// Päätelty linkki merkitään osallistuja.henkilo_paatelty-sarakkeeseen. Päätelty Sportti-ID ei mene kisan tietoihin
// (kisaMalli.js) eikä Kitiin: vain Sportti-ID:llä tai käsin tehty linkki on varma.
import { nimiAvain, siisti } from '../../db/tuonti/taulukko.js';
import { SEURALUETTELO } from '../../src/hallinta/data/seuraluettelo.js';

// nimiAvain SQL:nä: pienet kirjaimet, sanat aakkosjärjestykseen (C-lajittelu = koodipisteet kuten JS:n sort).
const SQL_NIMIAVAIN = (sarake) => `array_to_string(array(select w from unnest(regexp_split_to_array(lower(normalize(btrim(${sarake}), NFC)), '\\s+')) w
  where w <> '' order by w collate "C"), ' ')`;

const tiivis = (arvo) => siisti(arvo).toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '');

/** Seuran vertailuavain: lyhenne ja koko nimi antavat saman avaimen (tietokannan seura-taulu ja ScoringLibin lista). */
export function seuraAvaimet(seurat = []) {
  const kartta = new Map();
  for (const [nimi, lyhenne] of [...SEURALUETTELO, ...seurat.map((s) => [s.nimi, s.lyhenne])]) {
    const avain = tiivis(nimi);
    if (!avain) continue;
    kartta.set(avain, avain);
    if (tiivis(lyhenne)) kartta.set(tiivis(lyhenne), avain);
  }
  return (seura) => {
    const t = tiivis(seura);
    return kartta.get(t) || t;
  };
}

/** Vapaa paikka (pelkkä numero) tai tyhjä nimi ei ole ampuja. */
export const onAmpuja = (nimi) => Boolean(nimiAvain(nimi)) && !/^\d+$/.test(siisti(nimi));

const lisaa = (kartta, avain, arvo) => {
  if (!kartta.has(avain)) kartta.set(avain, new Set());
  kartta.get(avain).add(arvo);
};

/**
 * Päättelee jokaiselle osallistujalle henkilön.
 * henkilot: [{ id, sportti_id, nimi, seura }], osallistujat: [{ id, henkilo_id, henkilo_paatelty, nimi, seura, testi }],
 * paateltavat: Set osallistujien id:istä, joille linkki päätellään (null = kaikki).
 * Palauttaa { linkit: [{ id, henkilo_id, henkilo_paatelty, avain }], uudet: Map avain → { nimi, seura }, tilasto }.
 * avain = ID:ttömän henkilön avain (REKISTERI), jonka henkilo_id kutsuja hakee tai luo.
 */
export function paatteleHenkilot({ henkilot, osallistujat, seurat = [], paateltavat = null }) {
  const seuraAvain = seuraAvaimet(seurat);
  const henkiloIdlla = new Map(henkilot.filter((h) => h.sportti_id).map((h) => [String(h.id), h]));
  const nimiSeuralla = new Map();
  const nimella = new Map();
  for (const h of henkiloIdlla.values()) {
    const nimi = nimiAvain(h.nimi);
    if (!nimi) continue;
    lisaa(nimella, nimi, String(h.id));
    if (h.seura) lisaa(nimiSeuralla, `${nimi}|${seuraAvain(h.seura)}`, String(h.id));
  }
  // Varmat linkit (Sportti-ID tai käsin) opettavat, millä nimillä ja seuroilla henkilö on kisoissa.
  for (const o of osallistujat) {
    if (!o.henkilo_id || o.henkilo_paatelty || !henkiloIdlla.has(String(o.henkilo_id)) || !onAmpuja(o.nimi)) continue;
    const nimi = nimiAvain(o.nimi);
    lisaa(nimella, nimi, String(o.henkilo_id));
    lisaa(nimiSeuralla, `${nimi}|${seuraAvain(o.seura)}`, String(o.henkilo_id));
  }

  // Seuralliset ID:ttömät avaimet nimittäin (rekisterin henkilöt ja osallistujat): seuraton rivi liittyy nimen ainoaan.
  const seurallisetNimella = new Map();
  const lisaaSeurallinen = (avain, tieto) => {
    const [nimi, seura] = avain.split('|');
    if (!nimi || !seura) return;
    if (!seurallisetNimella.has(nimi)) seurallisetNimella.set(nimi, new Map());
    if (!seurallisetNimella.get(nimi).has(avain)) seurallisetNimella.get(nimi).set(avain, tieto);
  };
  for (const h of henkilot) if (!h.sportti_id && h.avain) lisaaSeurallinen(h.avain, { nimi: siisti(h.nimi), seura: siisti(h.seura) || null });
  for (const o of osallistujat) {
    if (o.testi || !onAmpuja(o.nimi) || (o.henkilo_id && !o.henkilo_paatelty)) continue;
    lisaaSeurallinen(`${nimiAvain(o.nimi)}|${seuraAvain(o.seura)}`, { nimi: siisti(o.nimi), seura: siisti(o.seura) || null });
  }

  const tilasto = { osallistujia: 0, varmat: 0, NIMI_SEURA: 0, NIMI: 0, REKISTERI: 0, epaselvat: 0 };
  const linkit = [];
  const uudet = new Map();
  for (const o of osallistujat) {
    if (o.testi || !onAmpuja(o.nimi)) continue;
    if (paateltavat && !paateltavat.has(String(o.id))) continue;
    tilasto.osallistujia += 1;
    if (o.henkilo_id && !o.henkilo_paatelty) {
      tilasto.varmat += 1;
      continue;
    }
    const nimi = nimiAvain(o.nimi);
    const seura = seuraAvain(o.seura);
    const samat = nimiSeuralla.get(`${nimi}|${seura}`);
    const nimiset = nimella.get(nimi);
    let linkki;
    if (samat?.size === 1) linkki = { henkilo_id: [...samat][0], henkilo_paatelty: 'NIMI_SEURA' };
    else if (!samat && nimiset?.size === 1) linkki = { henkilo_id: [...nimiset][0], henkilo_paatelty: 'NIMI' };
    else if (samat || nimiset) linkki = { henkilo_id: null, henkilo_paatelty: null };
    else {
      // Seuraton rivi (seura puuttuu kisan tiedoista) liittyy saman nimen ainoaan seuralliseen ID:ttömään henkilöön.
      const seuralliset = seura ? null : seurallisetNimella.get(nimi);
      const avain = seuralliset?.size === 1 ? [...seuralliset.keys()][0] : `${nimi}|${seura}`;
      if (!uudet.has(avain)) uudet.set(avain, seuralliset?.size === 1 ? seuralliset.get(avain) : { nimi: siisti(o.nimi), seura: siisti(o.seura) || null });
      linkki = { henkilo_id: null, henkilo_paatelty: 'REKISTERI', avain };
    }
    tilasto[linkki.henkilo_paatelty || 'epaselvat'] += 1;
    linkit.push({ id: o.id, ...linkki });
  }
  return { linkit, uudet, tilasto };
}

/**
 * Päivittää rekisterin tietokantaan. db.query(sql, p) → { rows }. kilpailuIdt: vain näiden kisojen osallistujat
 * (tallennus, tuonti); null = kaikki. esikatselu: laskee vain tilaston. Kirjoittaa vain muuttuneet rivit.
 * Kutsuja huolehtii transaktiosta; tallennaOsallistujat ajaa tämän kisan transaktiossa.
 */
export async function paivitaAmpujarekisteri(db, { kilpailuIdt = null, esikatselu = false } = {}) {
  const q = async (sql, p = []) => (await db.query(sql, p)).rows;
  // Peräkkäin: tapahtuman asiakas ajaa yhden kyselyn kerrallaan (pg@9).
  const seurat = await q('select nimi, lyhenne from seura');
  let henkilot;
  let osallistujat;
  if (!kilpailuIdt) {
    henkilot = await q('select id, sportti_id, nimi, seura, avain from henkilo');
    osallistujat = await q(`select o.id, o.kilpailu_id, o.henkilo_id, o.henkilo_paatelty, o.nimi, o.seura, k.testi
      from osallistuja o join kilpailu k on k.id = o.kilpailu_id`);
  } else {
    // Yhden kisan ajo (tallennus, tuonti) lukee vain kisan osallistujien nimiset henkilöt ja varmat linkit, ei koko
    // rekisteriä. SQL:n nimiavain on esisuodatin; paatteleHenkilot vertaa vielä nimiAvain-funktiolla.
    const omat = await q(`select o.id, o.kilpailu_id, o.henkilo_id, o.henkilo_paatelty, o.nimi, o.seura, k.testi
      from osallistuja o join kilpailu k on k.id = o.kilpailu_id where o.kilpailu_id = any($1::text[])`, [kilpailuIdt]);
    const avaimet = [...new Set(omat.map((o) => nimiAvain(o.nimi)).filter(Boolean))];
    const varmat = avaimet.length ? await q(`select o.id, o.kilpailu_id, o.henkilo_id, o.henkilo_paatelty, o.nimi, o.seura, false as testi
      from osallistuja o where o.henkilo_id is not null and o.henkilo_paatelty is null and not (o.kilpailu_id = any($2::text[]))
        and ${SQL_NIMIAVAIN('o.nimi')} = any($1::text[])`, [avaimet, kilpailuIdt]) : [];
    osallistujat = [...omat, ...varmat];
    const idt = [...new Set(osallistujat.map((o) => o.henkilo_id).filter(Boolean).map(String))];
    henkilot = await q(`select id, sportti_id, nimi, seura, avain from henkilo
      where id = any($2::bigint[]) or split_part(avain, '|', 1) = any($1::text[])
        or (sportti_id is not null and ${SQL_NIMIAVAIN('nimi')} = any($1::text[]))`, [avaimet, idt]);
  }
  const paateltavat = kilpailuIdt
    ? new Set(osallistujat.filter((o) => kilpailuIdt.includes(o.kilpailu_id)).map((o) => String(o.id)))
    : null;
  const { linkit, uudet, tilasto } = paatteleHenkilot({ henkilot, osallistujat, seurat, paateltavat });

  const avaimella = new Map(henkilot.filter((h) => h.avain).map((h) => [h.avain, String(h.id)]));
  const luotavat = [...uudet].filter(([avain]) => !avaimella.has(avain));
  const nykyiset = new Map(osallistujat.map((o) => [String(o.id), o]));
  const muuttuu = (l) => {
    const o = nykyiset.get(String(l.id));
    const henkilo = l.avain ? avaimella.get(l.avain) ?? `uusi:${l.avain}` : l.henkilo_id;
    return String(o.henkilo_id ?? '') !== String(henkilo ?? '') || (o.henkilo_paatelty || null) !== l.henkilo_paatelty;
  };
  const muutokset = linkit.filter(muuttuu);
  const tulos = { ...tilasto, uusiaHenkiloita: luotavat.length, muuttuvia: muutokset.length };
  if (esikatselu || (kilpailuIdt && !muutokset.length && !luotavat.length)) return tulos;

  // Koko rekisterin ajo lukitsee muuttuvien kisojen rivit ensin id-järjestyksessä, kuten kisan tallennus lukitsee
  // oman kisansa ensin: rinnakkainen tallennus odottaa eikä lukkiudu ristiin (osallistujan triggeri päivittää kisan).
  if (!kilpailuIdt && muutokset.length) {
    const kisat = [...new Set(muutokset.map((l) => nykyiset.get(String(l.id)).kilpailu_id))];
    await q('select id from kilpailu where id = any($1::text[]) order by id for update', [kisat]);
  }
  if (luotavat.length) {
    const rivit = await q(`insert into henkilo (nimi, seura, avain)
      select * from unnest($1::text[], $2::text[], $3::text[])
      on conflict (avain) do update set nimi = excluded.nimi returning id, avain`,
    [luotavat.map(([, h]) => h.nimi), luotavat.map(([, h]) => h.seura), luotavat.map(([a]) => a)]);
    for (const r of rivit) avaimella.set(r.avain, String(r.id));
  }
  if (muutokset.length) {
    // Vain rivit, jotka ovat yhä sellaisina kuin ne luettiin: rinnakkain tallennettu Sportti-ID (varma linkki) jää.
    await q(`update osallistuja o set henkilo_id = m.henkilo_id, henkilo_paatelty = m.paatelty
      from unnest($1::bigint[], $2::bigint[], $3::text[], $4::bigint[], $5::text[]) as m(id, henkilo_id, paatelty, vanha_id, vanha_paatelty)
      where o.id = m.id and o.henkilo_id is not distinct from m.vanha_id and o.henkilo_paatelty is not distinct from m.vanha_paatelty`,
    [muutokset.map((l) => l.id),
      muutokset.map((l) => (l.avain ? avaimella.get(l.avain) : l.henkilo_id)),
      muutokset.map((l) => l.henkilo_paatelty),
      muutokset.map((l) => nykyiset.get(String(l.id)).henkilo_id),
      muutokset.map((l) => nykyiset.get(String(l.id)).henkilo_paatelty || null)]);
  }
  // ID:ttömät henkilöt, joilla ei enää ole osallistujia (nimi korjattu, Sportti-ID löytyi): vain koko rekisterin ajo.
  // Rivit lukitaan ensin ja viittaukset tarkistetaan omassa lauseessaan, joka näkee rinnakkaisen tallennuksen
  // juuri tekemän linkin (avaimen upsert odottaa lukkoa). Yhden kisan ajon jättämät orvot siivotaan seuraavalla ajolla.
  if (!kilpailuIdt) {
    const orvot = (await q(`select h.id from henkilo h where h.sportti_id is null and h.avain is not null
      and not exists (select 1 from osallistuja o where o.henkilo_id = h.id) for update of h`)).map((r) => r.id);
    if (orvot.length) {
      await q(`delete from henkilo h where h.id = any($1::bigint[]) and h.sportti_id is null
        and not exists (select 1 from osallistuja o where o.henkilo_id = h.id)`, [orvot]);
    }
  }
  return tulos;
}
