// Kisan koko malli tietokannasta yhtenä objektina. Sama malli kulkee hallinnan API:ssa (db/API.md),
// tulosten laskennassa (src/tietokanta/tuloslaskenta.js) ja julkisten välilehtien muodostuksessa.
// yksityinen = true lisää järjestäjän tiedot (Sportti-ID, huomautukset, ilmoittautumisten yhteystiedot, saapumiset,
// jäsenet); julkiseen malliin niitä ei koskaan haeta.

// kysy(sql, parametrit) → rivit (api/_lib/tietokanta.js kysy tai transaktion asiakas).
export async function etsiKisanId(kysy, tunnus) {
  const rivit = await kysy('select id from kilpailu where id = $1 or sheet_id = $1 limit 1', [String(tunnus || '')]);
  return rivit[0]?.id || null;
}

const KILPAILU_SARAKKEET = 'id, nimi, tyyppi, alku, loppu, paikka, jarjestaja, piilotettu, testi, testikopio, joukkuekisa, sheet_id, asetukset, versio, muokattu';

export async function lueKisa(kysy, tunnus, { yksityinen = false } = {}) {
  const id = await etsiKisanId(kysy, tunnus);
  if (!id) return null;
  const [kilpailu] = await kysy(`select ${KILPAILU_SARAKKEET} from kilpailu where id = $1`, [id]);
  const [layoutit, asemat, osallistujat, tulokset, joukkueet, jasenet, aikataulu, finaali, materiaalit] = await Promise.all([
    kysy('select nro, nimi, paiva, ohjelma from layout where kilpailu_id = $1 order by nro', [id]),
    kysy('select nro, layout_nro, paiva, nimi, maks, toiseksi_paras, valiaika from asema where kilpailu_id = $1 order by nro', [id]),
    kysy(`select id, henkilo_id, numero, nimi, sarja, seura, ryhma, aloitusasema, tila, tulostila, tuomari, ratko1, ratko2,
            versio${yksityinen ? ', huom' : ''}
          from osallistuja where kilpailu_id = $1 order by numero nulls last, id`, [id]),
    kysy(`select t.osallistuja_id, t.asema_nro, t.osumat, t.versio from tulos t
          join osallistuja o on o.id = t.osallistuja_id where o.kilpailu_id = $1`, [id]),
    kysy('select id, nimi, sarja, jarjestys from joukkue where kilpailu_id = $1 order by jarjestys, id', [id]),
    kysy(`select jj.joukkue_id, jj.osallistuja_id, jj.jarjestys from joukkue_jasen jj
          join joukkue j on j.id = jj.joukkue_id where j.kilpailu_id = $1 order by jj.jarjestys`, [id]),
    kysy(`select id, paiva, layout_nro, jarjestys, to_char(aika, 'HH24:MI') as aika, osallistuja_id, numero, nimi, ryhma,
            aloitusasema, tauko, tuomari, teksti
          from aikataulu_rivi where kilpailu_id = $1 order by paiva, layout_nro nulls first, jarjestys`, [id]),
    kysy(`select id, sarja, kierros, ottelu_nro, siemen_a, siemen_b, osallistuja_a, osallistuja_b, nimi_a, nimi_b,
            tulos_a, tulos_b, voittaja, ratko from finaali_ottelu where kilpailu_id = $1 order by sarja, ottelu_nro, id`, [id]),
    kysy('select id, tyyppi, nimi, url, jarjestys from materiaali where kilpailu_id = $1 order by tyyppi, jarjestys, id', [id])
  ]);

  const tuloksetOsallistujalle = new Map();
  const versiot = new Map();
  for (const t of tulokset) {
    if (!tuloksetOsallistujalle.has(t.osallistuja_id)) {
      tuloksetOsallistujalle.set(t.osallistuja_id, {});
      versiot.set(t.osallistuja_id, {});
    }
    // Poistettu tulos (osumat null) jää vain versioksi.
    if (t.osumat !== null) tuloksetOsallistujalle.get(t.osallistuja_id)[t.asema_nro] = t.osumat;
    versiot.get(t.osallistuja_id)[t.asema_nro] = t.versio;
  }
  // Jäsenet joukkueittain yhdellä läpikäynnillä (järjestys jj.jarjestys kuten kyselyssä).
  const jasenetJoukkueittain = new Map();
  for (const x of jasenet) {
    if (!jasenetJoukkueittain.has(x.joukkue_id)) jasenetJoukkueittain.set(x.joukkue_id, []);
    jasenetJoukkueittain.get(x.joukkue_id).push(x.osallistuja_id);
  }
  const malli = {
    kilpailu,
    layoutit,
    asemat,
    osallistujat: osallistujat.map((o) => ({
      ...o,
      tulokset: tuloksetOsallistujalle.get(o.id) || {},
      tulosVersiot: versiot.get(o.id) || {}
    })),
    joukkueet: joukkueet.map((j) => ({ ...j, jasenet: jasenetJoukkueittain.get(j.id) || [] })),
    aikataulu,
    finaali,
    materiaalit
  };

  // Kauden ranking (005_ranking.sql): rankingin kisat ja tulosrivit. Julkisia, kuten taulukon TULOKSET-välilehti.
  if (kilpailu.tyyppi === 'RANKING') {
    const [rankingKisat, rankingTulokset] = await Promise.all([
      kysy(`select koodi, nimi, laji, taso, sm_ryhma, kiekot, paikka, jarjestaja, to_char(paiva, 'YYYY-MM-DD') as paiva,
              viitetulos, naiset_kasin, nuoret_kasin, ikamiehet_kasin, lahde_kilpailu_id, jarjestys
            from ranking_kisa where kilpailu_id = $1 order by jarjestys, koodi`, [id]),
      kysy(`select id, koodi, nimi, sarja, seura, tulos, rivi from ranking_tulos where kilpailu_id = $1 order by rivi, id`, [id])
    ]);
    malli.ranking = {
      kisat: rankingKisat.map((k) => ({ ...k, viitetulos: k.viitetulos === null ? null : Number(k.viitetulos) })),
      tulokset: rankingTulokset.map((t) => ({ ...t, tulos: Number(t.tulos) }))
    };
  }

  // Julkinen: pääsivulle siirtämättömät ilmoittautumiset (nimi, sarja, seura, varasija), kuten ILMOITTAUTUMISET-välilehti.
  if (!yksityinen) {
    malli.julkisetIlmoittautumiset = await kysy(`select nimi, sarja, seura, varasija, siirretty from ilmoittautuminen
      where kilpailu_id = $1 and osallistuja_id is null order by luotu, id`, [id]);
  }

  if (yksityinen) {
    const [henkilot, ilmoittautumiset, saapumiset, jasenyydet] = await Promise.all([
      // Vain varma linkki (Sportti-ID tai käsin): ampujarekisterin päättelemä ID ei mene kisan tietoihin eikä Kitiin.
      kysy(`select o.id, h.sportti_id from henkilo h join osallistuja o on o.henkilo_id = h.id
            where o.kilpailu_id = $1 and o.henkilo_paatelty is null`, [id]),
      kysy(`select id, lahde, nimi, sarja, seura, sportti_id, sahkoposti, puhelin, lisatiedot, tuomarikortti,
              maksu_tarkistettava, varasija, siirretty, osallistuja_id, luotu
            from ilmoittautuminen where kilpailu_id = $1 order by luotu, id`, [id]),
      kysy(`select s.osallistuja_id, s.saapunut, s.maksutapa, s.summa, s.maksutapa2, s.summa2, s.ennen, s.muokattu
            from saapuminen s join osallistuja o on o.id = s.osallistuja_id where o.kilpailu_id = $1`, [id]),
      kysy(`select k.sahkoposti, k.nimi, j.rooli, (k.kirjautunut is not null) as kirjautunut from kilpailu_jasen j join kayttaja k on k.id = j.kayttaja_id
            where j.kilpailu_id = $1 order by j.rooli, k.sahkoposti`, [id])
    ]);
    const sportti = new Map(henkilot.map((h) => [String(h.id), h.sportti_id]));
    for (const o of malli.osallistujat) o.sportti_id = sportti.get(String(o.id)) || null;
    Object.assign(malli, { ilmoittautumiset, saapumiset, jasenet: jasenyydet });
  }
  return malli;
}

// Kisan rivi rekisterin muodossa (api/rekisteri.js): sama kuin Sheets-rekisterin sarakkeet A–I.
export function rekisteriRivi(k) {
  return [
    k.id, k.nimi, k.alku || '', k.loppu || '', k.sheet_id || k.id, k.joukkuekisa ? 'TRUE' : '', k.piilotettu ? 'TRUE' : '',
    k.tyyppi === 'RANKING' ? 'RANKING' : (k.testi ? 'TESTI' : ''), k.paikka || ''
  ];
}
