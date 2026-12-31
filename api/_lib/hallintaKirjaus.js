// Kilpailutoimiston mobiilikirjaus tietokantakisoissa (api/hallinta.js): koodit ja vaihto-PINit, laitteiden tila,
// paperitila ja nollaus testien jälkeen. Samat säännöt kuin ScoringLibin Mobiilikirjaus.js:ssä (koodien muoto,
// layoutienRadat, PIN sukupolvesta, PAPERILLA-sarake, nollattavat välilehdet, MOBIILI_NOLLATTU).
import { randomInt } from 'node:crypto';
import { luoAvain } from './kirjausAvain.js';
import { LAITTEET_OTSIKKO, RYHMAT_OTSIKKO, lueLaiteRivi, vaihtoPin } from './kirjausHaltija.js';
import { layoutienRadat } from './kirjausRyhma.js';

export const LAITTEET = 'MOBIILI_LAITTEET';
export const RYHMAT = 'MOBIILI_RYHMAT';
const PAPERI_SARAKE = LAITTEET_OTSIKKO.indexOf('PAPERILLA');
// Koodit voi tulostaa viikkoa ennen kisaa; kadonneen laitteen koodi on voimassa yhtä kauan (ScoringLib VOIMASSA_PAIVIA).
const VOIMASSA_PAIVIA = 14;

export const onNollattava = (nimi) => /^MOBIILI (Rata|Layout) \d+$/.test(nimi) || ['MOBIILI_LOKI', LAITTEET, RYHMAT].includes(nimi);

// Aika tekstinä Helsingin ajassa sekunnin tarkkuudella (kuten ScoringLib: uusi nollaus antaa aina eri arvon).
export const aikaTeksti = (aika = new Date()) => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Helsinki', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
}).format(aika);

const linkki = (osoite, koodi) => `${String(osoite).replace(/\/+$/, '')}/kirjaus.html#k=${koodi}`;

// Ryhmäpuhelimella kirjataan Sporting, FITASC ja ESP; Compak ratalaitteella tai (AIKATAULU_MALLI = GROUPS) layoutin puhelimella.
export function kirjaustapa(kisa) {
  const tyyppi = String(kisa.kilpailu.tyyppi || '').toUpperCase();
  if (tyyppi !== 'COMPAK') return 'ryhma';
  return String(kisa.kilpailu.asetukset?.AIKATAULU_MALLI || '').toUpperCase() === 'GROUPS' ? 'layout' : 'rata';
}

// kisa: lueKisa():n malli; valilehdet: { nimi: rivit } (MOBIILI_LAITTEET, MOBIILI_RYHMAT). Palauttaa koodit
// [{ tyyppi: 'rata'|'layout'|'ryhma', numero, nimi, koodi, linkki, pin, layoutit? }].
export function kirjausKoodit(kisa, valilehdet, { salaisuus, osoite, nyt = Date.now() }) {
  const tunnus = kisa.kilpailu.sheet_id || kisa.kilpailu.id;
  const voimassaAsti = Math.floor(nyt / 1000) + VOIMASSA_PAIVIA * 24 * 3600;
  const sukupolvi = (tab, rivi, ryhma) => lueLaiteRivi((valilehdet[tab] || [])[rivi], { ryhma }).sukupolvi;
  const tapa = kirjaustapa(kisa);
  if (tapa === 'ryhma') {
    const ryhmat = [...new Set(kisa.osallistujat.filter((o) => o.ryhma != null && o.tila !== 'PERUTTU').map((o) => Number(o.ryhma)))]
      .sort((a, b) => a - b);
    return ryhmat.map((ryhma) => {
      const koodi = luoAvain({ sheetId: tunnus, ryhma, voimassaAsti }, salaisuus);
      return {
        tyyppi: 'ryhma', numero: ryhma, nimi: `Ryhmä ${ryhma}`, koodi, linkki: linkki(osoite, koodi),
        pin: vaihtoPin({ sheetId: tunnus, sarake: `r${ryhma}`, sukupolvi: sukupolvi(RYHMAT, ryhma, true) }, salaisuus)
      };
    });
  }
  const sarakkeet = kisa.asemat.map((a) => a.nro).sort((a, b) => a - b);
  const nimi = (nro) => kisa.layoutit.find((l) => l.nro === nro)?.nimi || `Rata ${nro}`;
  const pin = (sarake) => vaihtoPin({ sheetId: tunnus, sarake, sukupolvi: sukupolvi(LAITTEET, sarake, false) }, salaisuus);
  if (tapa === 'rata') {
    return sarakkeet.map((sarake) => {
      const koodi = luoAvain({ sheetId: tunnus, sarake, voimassaAsti }, salaisuus);
      return { tyyppi: 'rata', numero: sarake, nimi: nimi(sarake), koodi, linkki: linkki(osoite, koodi), pin: pin(sarake) };
    });
  }
  // Compak ryhmittäin: yksi koodi radalle (ensimmäinen layout), puhelin jatkaa saman radan seuraaviin layouteihin.
  const asetukset = kisa.kilpailu.asetukset || {};
  const radat = layoutienRadat(sarakkeet.length, asetukset['LAYOUT/PÄIVÄ'], asetukset.RATOJA_RINNAKKAIN);
  const ryhmat = new Map();
  const k = Number.parseInt(asetukset['LAYOUT/PÄIVÄ'], 10);
  sarakkeet.forEach((sarake, i) => {
    const paiva = k >= 1 && k < sarakkeet.length && i >= k ? 2 : 1;
    const avain = `${paiva}:${radat[i + 1]}`;
    if (!ryhmat.has(avain)) ryhmat.set(avain, []);
    ryhmat.get(avain).push(sarake);
  });
  return [...ryhmat.values()].map((layoutit) => {
    const koodi = luoAvain({ sheetId: tunnus, sarake: layoutit[0], ryhmittain: true, voimassaAsti }, salaisuus);
    return {
      tyyppi: 'layout', numero: layoutit[0], nimi: layoutit.map(nimi).join(', '), koodi, linkki: linkki(osoite, koodi),
      pin: pin(layoutit[0]), layoutit: layoutit.map((sarake) => ({ numero: sarake, nimi: nimi(sarake), pin: pin(sarake) }))
    };
  });
}

// Laitteiden tila: [{ tyyppi, numero, laitteenNimi, otettu, tapa, paperilla, linjaPaivitetty }] (vain rivit, joilla on ollut laite).
export function kirjausTila(valilehdet) {
  const tilat = [];
  for (const [tab, tyyppi] of [[LAITTEET, 'rata'], [RYHMAT, 'ryhma']]) {
    (valilehdet[tab] || []).forEach((rivi, i) => {
      if (i === 0 || !Array.isArray(rivi) || !rivi.some((v) => v !== null && v !== '')) return;
      const t = lueLaiteRivi(rivi, { ryhma: tyyppi === 'ryhma' });
      tilat.push({
        tyyppi, numero: i, laitteenNimi: t.nimi, haltija: Boolean(t.laite), otettu: t.otettu, tapa: t.tapa, paperilla: t.paperilla,
        linjaPaivitetty: String(rivi[LAITTEET_OTSIKKO.indexOf('LINJA PÄIVITETTY')] ?? '')
      });
    });
  }
  return tilat;
}

// Paperitila päälle (aika) tai pois (tyhjä) radan tai ryhmän rivillä; puuttuva välilehti luodaan otsikoineen.
export function asetaPaperi(rivit, { tyyppi, numero, paalle, nyt = new Date() }) {
  const uudet = Array.isArray(rivit) && rivit.length ? rivit.map((r) => (Array.isArray(r) ? [...r] : [])) : [tyyppi === 'ryhma' ? RYHMAT_OTSIKKO : LAITTEET_OTSIKKO];
  while (uudet.length <= numero) uudet.push([]);
  const rivi = uudet[numero];
  if (tyyppi === 'ryhma' && (rivi[0] === undefined || rivi[0] === null || rivi[0] === '')) rivi[0] = numero;
  if (tyyppi !== 'ryhma' && (rivi[0] === undefined || rivi[0] === null || rivi[0] === '')) rivi[0] = numero;
  while (rivi.length <= PAPERI_SARAKE) rivi.push('');
  rivi[PAPERI_SARAKE] = paalle ? aikaTeksti(nyt) : '';
  return uudet.map((r) => r.map((v) => (v === undefined ? null : v)));
}

export const uusiTabId = () => randomInt(100000, 2000000000);

// Korttien tulokset tulossarakkeittain toimiston vertailuun ja tuontiin: [{ valilehti, sarake, nro, nimi, tulos, valmis,
// paivitetty }]. Compak-kortti on yksi tulossarake (rata), ryhmäkortti yksi rivi per asema. tulos: osumat merkityistä
// kiekoista; valmis: kaikki sarakkeen kiekot merkitty.
export function kirjausKortit(valilehdet, { korttiTab, rakenne, merkki }) {
  const kortit = [];
  for (const [nimi, rivit] of Object.entries(valilehdet)) {
    if (!korttiTab(nimi) || !Array.isArray(rivit)) continue;
    const r = rakenne(nimi, rivit[0]);
    if (!r) continue;
    rivit.slice(1).forEach((rivi) => {
      const nro = Number.parseInt(rivi?.[0], 10);
      if (!(nro > 0)) return;
      const merkit = r.kiekot.map((k) => merkki(rivi[k.c]));
      if (!merkit.some((m) => m !== '-')) return;
      const sarakkeet = [...new Set(r.kiekot.map((k) => k.sarake))];
      for (const sarake of sarakkeet) {
        const omat = r.kiekot.map((k, i) => (k.sarake === sarake ? merkit[i] : null)).filter((m) => m !== null);
        kortit.push({
          valilehti: nimi, sarake, nro, nimi: String(rivi[1] ?? '').trim(), tulos: omat.filter((m) => m === 'X').length,
          valmis: !omat.includes('-'), paivitetty: String(rivi[3] ?? '')
        });
      }
    });
  }
  return kortit.sort((a, b) => a.sarake - b.sarake || a.nro - b.nro);
}
