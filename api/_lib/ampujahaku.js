// api/_lib/ampujahaku.js
// Hallinnan Ampujat-sivu (toiminto ampujahaku): ampujan tulokset kisojen yli nimellä tai Sportti-ID:llä.
// Ampuja = ampujarekisterin henkilö (api/_lib/ampujarekisteri.js); osallistujat ilman henkilöä (epäselvä nimi)
// ryhmitellään nimen ja seuran mukaan. Kutsuja rajaa kisat, joihin käyttäjällä on oikeus.
import { jasennaHaku, ryhmitteleAmpujat } from '../../src/tietokanta/ampujat.js';

export { jasennaHaku, ryhmitteleAmpujat };
const kuvio = (sana) => `%${sana.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

export const MAKS_AMPUJIA = 30;
const MAKS_RIVEJA = 3000;

/**
 * kysy(sql, p) → rivit. kilpailuIdt: käyttäjän kisat (null = kaikki, pääkäyttäjä). Testikisat ja rankingkaudet ohitetaan.
 * Palauttaa { ampujat, rajattu }.
 */
export async function haeAmpujat(kysy, { haku, kilpailuIdt = null }) {
  const h = jasennaHaku(haku);
  if (!h) return { ampujat: [], rajattu: false };
  const kisat = `k.testi = false and k.tyyppi <> 'RANKING' and ($1::text[] is null or k.id = any($1::text[]))`;
  // 1. Osuvat henkilöt ja yhdistämättömät osallistujat.
  const osumat = h.sporttiId
    ? await kysy(`select distinct o.henkilo_id, null::bigint as id from osallistuja o join henkilo hh on hh.id = o.henkilo_id
        join kilpailu k on k.id = o.kilpailu_id where ${kisat} and hh.sportti_id = $2`, [kilpailuIdt, h.sporttiId])
    : await kysy(`select distinct o.henkilo_id, case when o.henkilo_id is null then o.id end as id
        from osallistuja o join kilpailu k on k.id = o.kilpailu_id left join henkilo hh on hh.id = o.henkilo_id
        where ${kisat} and o.nimi !~ '^[0-9]+$'
          and (lower(o.nimi) like all($2::text[]) or lower(hh.nimi) like all($2::text[]))
        limit ${MAKS_RIVEJA}`, [kilpailuIdt, h.sanat.map(kuvio)]);
  const henkilot = [...new Set(osumat.map((r) => r.henkilo_id).filter(Boolean).map(String))];
  const irralliset = osumat.filter((r) => !r.henkilo_id && r.id).map((r) => String(r.id));
  if (!henkilot.length && !irralliset.length) return { ampujat: [], rajattu: false };

  // 2. Henkilöiden kaikki osallistumiset sallituissa kisoissa, tulos ja sija sarjassa (tuloksen mukaan, tasatulos jaettu;
  //    sarjassa Y sija kaikista kisan ampujista).
  const rivit = await kysy(`with valitut as (
      select o.id from osallistuja o join kilpailu k on k.id = o.kilpailu_id
      where ${kisat} and (o.henkilo_id = any($2::bigint[]) or o.id = any($3::bigint[]))
      limit ${MAKS_RIVEJA}
    ), kisojen as (
      select o.*, (select sum(t.osumat) from tulos t where t.osallistuja_id = o.id)::int as tulos
      from osallistuja o where o.kilpailu_id in (select oo.kilpailu_id from osallistuja oo where oo.id in (select id from valitut))
    ), sijat as (
      -- Sarja Y (yleinen) on kaikki kisan ampujat yhdessä kuten Tulokset Y; muut sarjat omina ryhminään.
      select x.*,
        case when not x.mukana then null when x.onY then rank() over (partition by x.kilpailu_id, x.mukana order by x.tulos desc)
          else rank() over (partition by x.kilpailu_id, coalesce(x.sarja, ''), x.mukana order by x.tulos desc) end as sija,
        case when x.onY then count(*) filter (where x.mukana) over (partition by x.kilpailu_id)
          else count(*) filter (where x.mukana) over (partition by x.kilpailu_id, coalesce(x.sarja, '')) end as sarjassa
      from (select kk.*, (kk.tulos is not null and kk.tila <> 'PERUTTU' and coalesce(kk.tulostila, '') = '' and kk.nimi !~ '^[0-9]+$') as mukana,
              upper(btrim(coalesce(kk.sarja, ''))) = 'Y' as onY
            from kisojen kk) x
    )
    select s.id, s.kilpailu_id, s.henkilo_id, s.henkilo_paatelty, s.nimi, s.sarja, s.seura, s.tila, s.tulostila, s.tulos,
      s.sija::int, s.sarjassa::int, hh.nimi as henkilo_nimi, hh.sportti_id,
      k.nimi as kilpailu, to_char(k.alku, 'YYYY-MM-DD') as alku, to_char(k.loppu, 'YYYY-MM-DD') as loppu, k.tyyppi, k.paikka,
      (select sum(a.maks) from asema a where a.kilpailu_id = k.id)::int as maks
    from sijat s join valitut v on v.id = s.id join kilpailu k on k.id = s.kilpailu_id left join henkilo hh on hh.id = s.henkilo_id`,
  [kilpailuIdt, henkilot, irralliset]);
  const ampujat = ryhmitteleAmpujat(rivit);
  return { ampujat: ampujat.slice(0, MAKS_AMPUJIA), rajattu: ampujat.length > MAKS_AMPUJIA || rivit.length >= MAKS_RIVEJA };
}
