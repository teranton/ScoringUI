// Julkinen ratanäkymä Compak ryhmittäin (AIKATAULU_MALLI = GROUPS, src/LiveRadat.jsx): layoutin puhelimen tilanne
// ryhmäkorteista (MOBIILI Layout N). Ryhmät ovat aikataulun järjestyksessä (samat säännöt kuin layoutin puhelimella,
// api/_lib/kirjausRyhma.js layoutinRyhmat), ampujat korttien RYHMÄ-sarakkeesta (kesken layoutin siirretty ampuja pysyy
// aloitusryhmässään kuten puhelimessa). Puhtaita funktioita (layoutLive.test.js).
import { parseCsvRows } from './csv.js';
import { lueAika } from './mobiiliLive.js';
import { layoutinRyhmat, lueLayoutit, ryhmaLuku } from '../../api/_lib/kirjausRyhma.js';

export const layoutValilehti = (nro) => `MOBIILI Layout ${nro}`;

const otsikot = (rivi) => (Array.isArray(rivi) ? rivi : []).map((s) => String(s ?? '').trim().toUpperCase());
const kokonaisluku = (arvo) => {
  const n = Number.parseInt(String(arvo ?? '').trim(), 10);
  return Number.isInteger(n) && n > 0 ? n : null;
};

// Kisan Compak-layoutit (25 kiekkoa, yksi asema) KISANSPEKSIT-riveistä: [{ nro, nimi, asemat, kohteita, compak }].
export function compakLayoutit(speksitRivit) {
  const { layoutit } = lueLayoutit(speksitRivit || []);
  return (layoutit || []).filter((l) => l.compak);
}

// MOBIILI Layout N → { kortit: { nro: { merkit, ryhma, hyvaksytty, aika (ms tai 0) } }, nimet: { nro: nimi }, viimeisin: { arvo, kello } | null }.
// Kiekot sarakkeista <tulossarake>/<kiekko> layoutin asemien järjestyksessä: X osuma, O ohi, muu ampumatta (-).
export function lueLayoutKortit(csv, layout) {
  const rivit = parseCsvRows(csv || '');
  const otsikko = otsikot(rivit[0]);
  const iNro = otsikko.indexOf('NRO');
  const iNimi = otsikko.indexOf('NIMI');
  const iAika = otsikko.indexOf('PÄIVITETTY');
  const iRyhma = otsikko.indexOf('RYHMÄ');
  const iHyv = otsikko.indexOf('HYVÄKSYTTY');
  const kohteet = (layout?.asemat || []).flatMap((a) => Array.from({ length: a.kohteita }, (_, k) => otsikko.indexOf(`${a.sarake}/${k + 1}`)));
  const kortit = {};
  const nimet = {};
  let viimeisin = null;
  if (iNro === -1 || kohteet.length === 0) return { kortit, nimet, viimeisin };
  rivit.slice(1).forEach((rivi) => {
    const nro = kokonaisluku(rivi[iNro]);
    if (!nro) return;
    const merkit = kohteet.map((i) => {
      const m = i === -1 ? '' : String(rivi[i] ?? '').trim().toUpperCase();
      return m === 'X' || m === 'O' ? m : '-';
    }).join('');
    const ryhma = iRyhma === -1 ? null : ryhmaLuku(rivi[iRyhma]) || null;
    const aika = iAika === -1 ? null : lueAika(rivi[iAika]);
    kortit[nro] = { merkit, ryhma, hyvaksytty: iHyv !== -1 && String(rivi[iHyv] ?? '').trim() !== '', aika: aika?.ms || 0 };
    const nimi = iNimi === -1 ? '' : String(rivi[iNimi] || '').trim();
    if (nimi) nimet[nro] = nimi;
    if (aika && (!viimeisin || aika.arvo > viimeisin.arvo)) viimeisin = aika;
  });
  return { kortit, nimet, viimeisin };
}

const merkitty = (merkit) => /[XO]/.test(merkit || '');
export const korttiValmis = (kortti) => Boolean(kortti?.hyvaksytty) || (Boolean(kortti?.merkit) && !kortti.merkit.includes('-'));

// Ryhmä on ampunut, kun sen jokainen kortti on valmis, tai kun ainakin yksi on valmis ja keskeneräisen kortin viimeinen
// tallennus on yli KESKEYTYS_MS vanhempi kuin ryhmän viimeinen valmis kortti (keskeyttänyt ampuja: puhelin pitää
// keskeytykset omanaan, joten keskeyttäneen kortti jää kesken eikä enää muutu). Marginaali, koska kierrossa toisen kortti
// valmistuu, kun muilla on vielä kiekkoja, ja niiden edellinen tallennus on hetken vanhempi.
export const KESKEYTYS_MS = 3 * 60 * 1000;
function ryhmaAmpunut(nrot, kortit) {
  const valmiit = nrot.filter((nro) => korttiValmis(kortit[nro]));
  if (valmiit.length === 0) return false;
  const viimeisinValmis = Math.max(...valmiit.map((nro) => kortit[nro].aika || 0));
  return nrot.every((nro) => korttiValmis(kortit[nro]) || (kortit[nro].aika || 0) < viimeisinValmis - KESKEYTYS_MS);
}

// Layoutin tilanne: ryhmät aikataulun järjestyksessä (aikataulusta puuttuva korttien ryhmä numerojärjestyksessä perään),
// kunkin ampujat (korttien numerot) ja tila. Vuorossa on ryhmä, jonka kortissa on viimeisin merkintä, kunnes se on ampunut
// (ryhmaAmpunut); muut ryhmät, joilla on merkintöjä, ovat ampuneet (myöhässä aikataulusta ampunut ryhmä sotkee vain
// järjestyksen), ja ryhmät ilman merkintöjä ovat tulevia aikataulun järjestyksessä.
// Palauttaa { ryhmat: [{ ryhma, aika, paiva, ampujat: [nro], tila: 'ampunut' | 'vuorossa' | 'tuleva' }], vuorossa, seuraava,
// ampuneet (uusin ensin), kaikkiAmmuttu }.
export function layoutLiveTila({ speksitRivit = [], aikataulut = [], layout, kortit = {} }) {
  const layoutit = lueLayoutit(speksitRivit).layoutit || [];
  const aikataulusta = layout ? layoutinRyhmat(aikataulut, layoutit, layout.nro) : [];
  const numerot = Object.keys(kortit).map(Number).sort((a, b) => a - b);
  const ampujat = (ryhma) => numerot.filter((nro) => kortit[nro].ryhma === ryhma && merkitty(kortit[nro].merkit));
  const tunnetut = new Set(aikataulusta.map((r) => r.ryhma));
  const lisat = [...new Set(numerot.filter((nro) => merkitty(kortit[nro].merkit)).map((nro) => kortit[nro].ryhma))]
    .filter((r) => r && !tunnetut.has(r)).sort((a, b) => a - b);
  const ryhmat = [...aikataulusta.map(({ ryhma, aika, paiva }) => ({ ryhma, aika, paiva })), ...lisat.map((ryhma) => ({ ryhma, aika: '', paiva: '' }))]
    .map((r) => ({ ...r, ampujat: ampujat(r.ryhma) }));
  const viimeisin = (r) => Math.max(0, ...r.ampujat.map((nro) => kortit[nro].aika || 0));
  // Uusin ryhmä: viimeisin tallennus; tasatilanteessa (ei aikoja) myöhempi aikataulussa.
  let uusin = null;
  ryhmat.forEach((r) => {
    if (r.ampujat.length > 0 && (!uusin || viimeisin(r) >= viimeisin(uusin))) uusin = r;
  });
  ryhmat.forEach((r) => {
    if (r.ampujat.length === 0) r.tila = 'tuleva';
    else r.tila = r === uusin && !ryhmaAmpunut(r.ampujat, kortit) ? 'vuorossa' : 'ampunut';
  });
  const vuorossa = ryhmat.find((r) => r.tila === 'vuorossa') || null;
  const seuraava = ryhmat.find((r) => r.tila === 'tuleva') || null;
  return {
    ryhmat,
    vuorossa,
    seuraava,
    ampuneet: ryhmat.filter((r) => r.tila === 'ampunut').sort((a, b) => viimeisin(b) - viimeisin(a)),
    kaikkiAmmuttu: ryhmat.length > 0 && !vuorossa && !seuraava
  };
}

// Oletuksena näytettävä layout: nykyinen niin kauan kuin sillä on ryhmä vuorossa (rinnakkaiset layoutit eivät vaihda
// näkymää joka tallennuksella), muuten se, jolla on viimeisin merkintä (yhden radan kisa jatkuu layoutilta toiselle),
// muuten ensimmäinen. kesken(nro): layoutilla on ryhmä vuorossa.
export function aktiivinenLayout(layoutit, korttiTiedot, nykyinen = null, kesken = () => false) {
  if (nykyinen !== null && layoutit.some((l) => l.nro === nykyinen) && kesken(nykyinen)) return nykyinen;
  let paras = null;
  layoutit.forEach((l) => {
    const v = korttiTiedot[l.nro]?.viimeisin;
    if (v && (!paras || v.arvo > paras.arvo)) paras = { nro: l.nro, arvo: v.arvo };
  });
  return paras ? paras.nro : nykyinen ?? layoutit[0]?.nro ?? null;
}

// Live-haun välilehdet: layoutit, joilla on rivi MOBIILI_LAITTEET-välilehdellä (puhelin on ottanut layoutin, joten kortteja
// voi olla), ja valittu layout, enintään maks (api/kisa.js MAKS_VALILEHDET = 16, yksi MOBIILI_LAITTEET-välilehdelle).
// Ilman riviä olevaa layoutia ei pyydetä: puuttuva MOBIILI-välilehti saa palvelimen hakemaan välilehtilistan uudelleen.
export const MAKS_LIVE_LAYOUTIT = 15;
export function haettavatLayoutit(layoutit, laiteRadat, valittu = null, maks = MAKS_LIVE_LAYOUTIT) {
  const rivilla = new Set(laiteRadat);
  const haettavat = layoutit.filter((l) => l.nro === valittu || rivilla.has(l.nro));
  const valitut = haettavat.filter((l) => l.nro === valittu);
  return [...valitut, ...haettavat.filter((l) => l.nro !== valittu)].slice(0, maks).sort((a, b) => a.nro - b.nro);
}
