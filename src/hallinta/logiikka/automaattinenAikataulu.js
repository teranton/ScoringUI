// src/hallinta/logiikka/automaattinenAikataulu.js
// Aikataulun laskenta kisan tiedoista (Aikataulu-sivu ja automaattinen päivitys) ja automaattisen päivityksen säännöt.
//
// Kun kisan asetus AIKATAULU_AUTOMAATTINEN = TRUE, tallennettu aikataulu lasketaan uudelleen aina, kun osallistujat,
// numerot, ryhmät tai aikataulun asetukset muuttuvat (data/automaattinenAikataulu.js). Arvonta on oma vaiheensa:
// aikataulu seuraa numeroita, joten uusi laskenta ei kumoa arvontaa. Päivitys tehdään vain, kun
// - kilpailu ei ole alkanut (tila tulossa, ei tuloksia, ensimmäinen kilpailupäivä ei ole tänään tai ohi) ja
// - tallennettu aikataulu on sama, jonka asetukset ja osallistujat ennen muutosta antavat: käsin muokattua
//   (yhden radan poikkeus, tallentamaton asetus) ei kirjoiteta yli. Aloitustuomarit säilyvät kuten Laske uudelleen.

import { aikaMinuuteiksi, aikataulunPaikat, paivienNimet, ryhmaAikataulu } from './aikataulu.js';
import { COMPAK_OLETUKSET, compakAikataulu } from './compakAikataulu.js';
import { ryhmaKoko } from './arvonta.js';

export const AUTOMAATTI_ASETUS = 'AIKATAULU_AUTOMAATTINEN';
// Compak-lomakkeen valinnat tallennetaan aikataulun kanssa (JSON), jotta uusi laskenta käyttää samoja.
export const VALINTA_ASETUS = 'COMPAK_AIKATAULU_VALINNAT';
// Asetukset, joiden muutos voi muuttaa aikataulua (automaattinen päivitys asetusten tallennuksen jälkeen).
export const AIKATAULUN_AVAIMET = [AUTOMAATTI_ASETUS, VALINTA_ASETUS, 'ALOITUS_AIKA', 'AMPUJAN_AIKA', 'RYHMAVALI', 'ISTUNTOTAUKO',
  'ALOITUSTAPA', 'RATOJA_RINNAKKAIN', 'AIKATAULURYHMAKOKO', 'AIKATAULU_MALLI', 'ALKUPAIVA'];

export const automaattinenKaytossa = (asetukset) => String(asetukset?.[AUTOMAATTI_ASETUS] || '').trim().toUpperCase() === 'TRUE';
export const ryhmittain = (asetukset) => String(asetukset?.AIKATAULU_MALLI || '').toUpperCase() === 'GROUPS';

const jasenna = (teksti) => { try { return JSON.parse(teksti || '{}') || {}; } catch { return {}; } };

/** Compak-lomakkeen tallennetut valinnat (oletukset puuttuville). */
export function tallennetutValinnat(kilpailu) {
  return { ...COMPAK_OLETUKSET, ...jasenna(kilpailu?.asetukset?.[VALINTA_ASETUS]) };
}

/**
 * Aikataulu kisan asetuksista ja osallistujista: { malli: 'GROUPS', aikataulu, paikat } tai { malli: 'INLINE', paikat }.
 * Heittää virheen, jos aikataulua ei voi laskea (ei osallistujia, ei ryhmiä, virheellinen asetus).
 */
export function laskeAikataulu(kisa, valinnat) {
  const a = kisa.kilpailu.asetukset || {};
  const mukana = kisa.osallistujat.filter((o) => !o.peruttu).sort((x, y) => (x.numero || 0) - (y.numero || 0));
  if (!mukana.length) throw new Error('Osallistujia ei ole.');
  if (ryhmittain(a)) {
    const ryhmia = Math.max(0, ...mukana.map((o) => o.ryhma || 0));
    if (!ryhmia) throw new Error('Ampujilla ei ole ryhmiä: tee arvonta ja ryhmät ensin.');
    const layoutit = kisa.layoutit.map((l) => ({ ...l, lahtoasemat: kisa.asemat.filter((s) => s.layoutNro === l.nro).map((_, i) => String(i + 1)) }));
    const paivia = new Set(layoutit.map((l) => l.paiva || 1)).size;
    const aikataulu = ryhmaAikataulu({
      ryhmia, layoutit,
      alkuaika: a.ALOITUS_AIKA || '09:00',
      ryhmaVali: parseInt(a.RYHMAVALI, 10) || 15,
      tauko: parseInt(a.ISTUNTOTAUKO, 10) >= 0 ? parseInt(a.ISTUNTOTAUKO, 10) : 60,
      // Compak ryhmittäin ampuu aina peräkkäin (ScoringLib: PERAKKAIN only), joten ALOITUSTAPA ei koske sitä.
      aloitustapa: a.ALOITUSTAPA === 'ASEMILTA' && kisa.kilpailu.tyyppi !== 'COMPAK' ? 'ASEMILTA' : 'PERAKKAIN',
      rinnakkain: parseInt(a.RATOJA_RINNAKKAIN, 10) || 0,
      paivienNimet: paivienNimet(a.ALKUPAIVA || kisa.kilpailu.alku, paivia)
    });
    return { malli: 'GROUPS', aikataulu, paikat: aikataulunPaikat(aikataulu, layoutit) };
  }
  // Kaksipäiväisessä jokainen päivä kiertää omat layouttinsa; lohkojako vaihtaa puolet toisena päivänä.
  const paivat = [...new Set(kisa.layoutit.map((l) => l.paiva || 1))].sort((x, y) => x - y);
  const paikat = paivat.flatMap((paiva, d) => {
    try {
      return compakAikataulu({
        ...valinnat, ampujat: mukana, layoutit: kisa.layoutit.filter((l) => (l.paiva || 1) === paiva), paiva, toinenPaiva: d > 0,
        alkuaika: a.ALOITUS_AIKA || '09:00', ampujanAika: a.AMPUJAN_AIKA || '3:20'
      });
    } catch (e) {
      throw new Error(paivat.length > 1 ? `Päivä ${paiva}: ${e.message}` : e.message, { cause: e });
    }
  });
  return { malli: 'INLINE', paikat };
}

/**
 * Aloitustuomarit vanhoista paikoista uusiin, kun sama ampuja on saman päivän samalla layoutilla.
 */
export function sailytaTuomarit(uudet, vanhat = []) {
  const tuomarit = new Set(vanhat.filter((p) => p.tuomari && p.osallistujaId != null).map((p) => `${p.paiva || 1}:${p.layoutNro}:${p.osallistujaId}`));
  return uudet.map((p) => (tuomarit.has(`${p.paiva || 1}:${p.layoutNro}:${p.osallistujaId}`) ? { ...p, tuomari: true } : p));
}

const minuutit = (aika) => { try { return aikaMinuuteiksi(aika); } catch { return String(aika ?? ''); } };

/**
 * Aikataulun vertailuavain: radoittain (päivä:layout) rivit järjestyksessä. Aloitustuomari, kierros, istunto ja
 * tallennuksen järjestysnumero eivät kuulu siihen; varatun paikan numero tulee osallistujalta.
 */
export function aikataulunAvain(paikat = []) {
  const radat = new Map();
  for (const p of paikat) {
    const rata = `${p.paiva || 1}:${p.layoutNro ?? ''}`;
    const vapaa = p.osallistujaId == null;
    const rivi = [minuutit(p.aika), p.tauko ? 'T' : '', vapaa ? '' : String(p.osallistujaId), vapaa && !p.tauko ? p.numero ?? '' : '',
      vapaa && !p.tauko ? p.nimi || '' : '', p.ryhma ?? '', p.asema ? String(p.asema) : ''].join('|');
    if (!radat.has(rata)) radat.set(rata, []);
    radat.get(rata).push(rivi);
  }
  return JSON.stringify([...radat].sort((x, y) => x[0].localeCompare(y[0], 'fi', { numeric: true })));
}

export const samaAikataulu = (a, b) => aikataulunAvain(a) === aikataulunAvain(b);

/** Paikallinen päivä muodossa yyyy-mm-dd. */
export function tamaPaiva(nyt = new Date()) {
  return `${nyt.getFullYear()}-${String(nyt.getMonth() + 1).padStart(2, '0')}-${String(nyt.getDate()).padStart(2, '0')}`;
}

/** Syy, miksi aikataulua ei enää päivitetä automaattisesti (kilpailu alkanut), tai null. */
export function kilpailuAlkanut(kisa, tanaan = tamaPaiva()) {
  const tila = String(kisa.kilpailu.asetukset?.KILPAILUNSTATUS || '').trim().toUpperCase();
  if (tila && tila !== 'UPCOMING') return 'kilpailu on käynnissä tai päättynyt';
  if (Object.keys(kisa.tulokset || {}).length) return 'tuloksia on jo kirjattu';
  const alku = String(kisa.kilpailu.asetukset?.ALKUPAIVA || kisa.kilpailu.alku || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(alku) && alku <= tanaan) return 'kilpailupäivä on alkanut';
  return null;
}

/**
 * Ryhmäaikataulussa (GROUPS) ryhmättömät ampujat saavat ryhmän numerostaan kuten taulukon Ryhmä-kaava
 * (ROUNDUP(numero / ryhmäkoko)). Palauttaa tallennettavat { id, numero, ryhma }.
 */
export function puuttuvatRyhmat(kisa) {
  if (!ryhmittain(kisa.kilpailu.asetukset)) return [];
  const koko = ryhmaKoko(kisa.kilpailu.asetukset);
  return kisa.osallistujat.filter((o) => !o.peruttu && !o.ryhma && o.numero > 0)
    .map((o) => ({ id: o.id, numero: o.numero, ryhma: Math.ceil(o.numero / koko) }));
}

/**
 * Automaattinen päivitys muutoksen jälkeen. `ennen` ja `jalkeen` ovat kisan näkymämallit (kilpailu, osallistujat,
 * layoutit, asemat, tulokset, aikataulu). Palauttaa
 * - null: automaattinen päivitys ei ole käytössä (tai ei ole mitä laskea),
 * - { tila: 'ennallaan' }: aikataulu on jo ajan tasalla,
 * - { tila: 'ohitettu', syy }: aikataulua ei päivitetty (syy näytetään järjestäjälle),
 * - { tila: 'paivitetty', paikat, uusi }: tallennettavat paikat (uusi = ensimmäinen aikataulu).
 */
export function automaattinenPaivitys(ennen, jalkeen, { tanaan = tamaPaiva() } = {}) {
  if (!jalkeen || !automaattinenKaytossa(jalkeen.kilpailu.asetukset) || jalkeen.kilpailu.tyyppi === 'RANKING') return null;
  const alkanut = kilpailuAlkanut(jalkeen, tanaan);
  if (alkanut) return { tila: 'ohitettu', syy: alkanut };
  const tallennettu = jalkeen.aikataulu || [];
  // Juuri päälle kytketty: tallennettu aikataulu (jos on) tehtiin käsin, joten se korvataan vain, jos se on sama,
  // jonka nykyiset asetukset antavat ennen muutosta.
  if (tallennettu.length) {
    let odotettu = null;
    try {
      odotettu = laskeAikataulu(ennen, tallennetutValinnat(ennen.kilpailu)).paikat;
    } catch { /* ennen muutosta ei voinut laskea: tallennettu on tehty muuten */ }
    if (!odotettu || !samaAikataulu(odotettu, tallennettu)) {
      return { tila: 'ohitettu', syy: 'tallennettua aikataulua on muokattu käsin tai laskettu muilla asetuksilla (laske ja tallenna se kerran Aikataulu-sivulla)' };
    }
  }
  let laskettu;
  try {
    laskettu = laskeAikataulu(jalkeen, tallennetutValinnat(jalkeen.kilpailu));
  } catch (e) {
    if (!tallennettu.length && !jalkeen.osallistujat.some((o) => !o.peruttu)) return null;
    return { tila: 'ohitettu', syy: e.message.replace(/\.$/, '') };
  }
  const paikat = sailytaTuomarit(laskettu.paikat, tallennettu);
  if (tallennettu.length && samaAikataulu(paikat, tallennettu)) return { tila: 'ennallaan' };
  return { tila: 'paivitetty', paikat, uusi: !tallennettu.length };
}
