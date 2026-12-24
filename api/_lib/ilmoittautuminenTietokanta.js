// Julkinen ilmoittautumislomake tietokantakisassa (api/ilmoittaudu.js, NEON_LUKU=1): samat säännöt kuin taulukossa
// (lomakkeenTila, tarkistaLomake, kaksoiskappaleet, ILMOITTAUTUMISEN_MAKSIMI / _VARASIJAT), mutta ilmoittautuminen on
// ilmoittautuminen-taulun rivi (lahde LOMAKE). Kisan rivin lukko sarjallistaa lähetykset, joten raja ei ylity, vaikka
// kaksi ilmoittautumista tulisi yhtä aikaa.
import { transaktio } from './tietokanta.js';
import { lueKisa } from './kisaMalli.js';
import { kisanValilehdet } from './tietokantaValilehdet.js';
import { parseCsvRows } from '../../src/utils/csv.js';
import {
  ilmoittautuneidenNimet, ilmoittautumisenPaikka, lomakkeenNimi, lomakkeenTila, nimiAvain, paikkatilanne, tarkistaLomake
} from '../../src/utils/ilmoittautumiset.js';

export async function ilmoittauduTietokantaan({ kilpailuId, runko, nyt = new Date() }) {
  return transaktio(async (db) => {
    const kysy = (sql, p) => db.query(sql, p).then((r) => r.rows);
    await kysy('select id from kilpailu where id = $1 for update', [kilpailuId]);
    const kisa = await lueKisa(kysy, kilpailuId);
    if (!kisa) return { status: 404, body: { error: 'Kisaa ei löydy' } };
    const { csvByName } = kisanValilehdet(kisa, ['KISANSPEKSIT', 'Ilmoittautuneet', 'ILMOITTAUTUMISET']);
    const rivit = (nimi) => parseCsvRows(csvByName[nimi] || '');

    const tila = lomakkeenTila(rivit('KISANSPEKSIT'), kisa.kilpailu.alku, nyt);
    if (!tila.kaytossa) return { status: 403, body: { koodi: 'eiKaytossa', error: 'Ilmoittautumislomake ei ole käytössä tässä kisassa' } };
    if (!tila.auki) return { status: 403, body: { koodi: 'suljettu', error: 'Ilmoittautuminen on päättynyt' } };

    const { kentat, virheet } = tarkistaLomake(runko, tila.sarjat);
    if (Object.keys(virheet).length) return { status: 400, body: { koodi: 'virheet', virheet, error: 'Tarkista lomakkeen tiedot' } };

    const nimi = lomakkeenNimi(kentat.sukunimi, kentat.etunimi);
    const paaSivu = ilmoittautuneidenNimet(rivit('Ilmoittautuneet'));
    // Kaksoiskappale: pääsivu ja kaikki ilmoittautumiset, myös siirretyt ja perutut pääsivun nimet.
    const kaikki = (await kysy('select nimi from ilmoittautuminen where kilpailu_id = $1', [kilpailuId])).map((r) => r.nimi);
    const olemassa = new Set([...paaSivu, ...kaikki, ...kisa.osallistujat.map((o) => o.nimi)].filter(Boolean).map(nimiAvain));
    if (olemassa.has(nimiAvain(nimi))) return { status: 409, body: { koodi: 'kaksoiskappale', error: 'Tällä nimellä on jo ilmoittauduttu' } };

    const tilanne = paikkatilanne(paaSivu, [rivit('ILMOITTAUTUMISET')]);
    const paikka = ilmoittautumisenPaikka(tila, tilanne);
    if (paikka === 'taynna') return { status: 409, body: { koodi: 'taynna', error: 'Kilpailu on täynnä' } };
    const varasija = paikka === 'varasija';
    await db.query(`insert into ilmoittautuminen (kilpailu_id, lahde, nimi, sarja, seura, sahkoposti, puhelin, lisatiedot, varasija, luotu)
      values ($1, 'LOMAKE', $2, $3, $4, $5, $6, $7, $8, $9)`,
    [kilpailuId, nimi, kentat.sarja || null, kentat.seura || null, kentat.sahkoposti || null, kentat.puhelin || null,
      kentat.lisatietoja || null, varasija, nyt]);
    return { status: 200, body: { ok: true, nimi, sarja: kentat.sarja, seura: kentat.seura, ...(varasija ? { varasija: tilanne.varalla + 1 } : {}) } };
  });
}
