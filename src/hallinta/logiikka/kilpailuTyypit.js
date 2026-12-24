// src/hallinta/logiikka/kilpailuTyypit.js
// Kilpailutyypit ja uuden kilpailun rakenne (layoutit, asemat, päivät). Siirretty ScoringLibin
// KilpailuPohja.js:stä (KILPAILUTYYPIT, suunnittele, jaaKiekot): sama laskenta, mutta tulos on rivejä
// tietokantaan eikä kopioitu työkirja. Ei käytä selainta eikä verkkoa (testattu Nodella).

export const KILPAILUTYYPIT = {
  COMPAK: {
    nimi: 'Compak Sporting',
    kiekotPerLayout: 25,
    asemiaPerLayout: 1,
    aikatauluMalli: 'INLINE',
    ryhmaKoko: null,
    toinenParas: true,
    ampujanAika: '3:20',
    toimintahairiot: 1,
    ryhmaVali: null,
    ryhmittainKoko: 6,
    ryhmittainVali: 25,
    ryhmittainTauko: 15,
    oletusLayoutNimi: 'RATA'
  },
  SPORTING: {
    nimi: 'Sporting (asemittain)',
    kiekotPerLayout: 50,
    tasanJaettava: true,
    asemiaPerLayout: 5,
    aikatauluMalli: 'GROUPS',
    ryhmaKoko: 6,
    toinenParas: false,
    ampujanAika: '3:20',
    toimintahairiot: 2,
    ryhmaVali: 15,
    oletusLayoutNimi: 'Layout'
  },
  FITASC: {
    nimi: 'FITASC Sporting',
    kiekotPerLayout: 25,
    asemiaPerLayout: 1,
    aikatauluMalli: 'GROUPS',
    ryhmaKoko: 6,
    toinenParas: false,
    ampujanAika: '3:20',
    toimintahairiot: 1,
    ryhmaVali: 15,
    oletusLayoutNimi: 'Layout'
  },
  ESP: {
    nimi: 'English Sporting',
    kiekotPerLayout: 50,
    tasanJaettava: true,
    asemiaPerLayout: 6,
    aikatauluMalli: 'GROUPS',
    ryhmaKoko: 6,
    toinenParas: false,
    ampujanAika: '3:20',
    toimintahairiot: 2,
    ryhmaVali: 15,
    oletusLayoutNimi: 'Layout'
  }
};

// Taulukon rajat (24 tulossaraketta, 8 layoutia) eivät koske tietokantaa, mutta pidetään samat rajat, kunnes
// julkiset näkymät ja tulosteet on tehty muuttuvalle määrälle.
export const MAX_LAYOUTIT = 8;
export const MAX_ASEMAT = 26;

/** Jakaa kiekot tasan `osia` osaan `yksikko` kiekon erissä; jäännös ensimmäisille (50 / 6 pareittain → 10, 8, 8, 8, 8, 8). */
export function jaaKiekot(kiekot, osia, yksikko) {
  const yksikoita = Math.floor(kiekot / yksikko);
  const perus = Math.floor(yksikoita / osia);
  const yli = yksikoita % osia;
  const maxit = [];
  for (let i = 0; i < osia; i++) maxit.push((perus + (i < yli ? 1 : 0)) * yksikko);
  maxit[0] += kiekot - maxit.reduce((a, b) => a + b, 0);
  return maxit;
}

/**
 * Uuden kilpailun rakenne lomakkeen tiedoista.
 * @param {{ tyyppi: string, kiekot: number|string, paivat?: number, layoutMaara?: number|string,
 *           asemiaPerLayout?: number, layoutNimet?: string[] }} p
 * @returns {{ tyyppi, kiekot, paivat, layoutit: Array<{nro, nimi, paiva, kiekot}>, asemat: Array<{nro, layoutNro, maks}> ,
 *            toinenParas: boolean, aikatauluMalli: string }}
 */
export function suunnitteleRakenne(p) {
  const tyyppiAvain = String(p.tyyppi || '').trim().toUpperCase();
  const tyyppi = KILPAILUTYYPIT[tyyppiAvain];
  if (!tyyppi) throw new Error(`Tuntematon kilpailutyyppi "${p.tyyppi}".`);
  const kiekot = parseInt(p.kiekot, 10);
  if (!(kiekot > 0)) throw new Error('Kiekkomäärä puuttuu.');
  const paivat = Math.max(1, Math.min(2, parseInt(p.paivat, 10) || 1));
  const tasan = tyyppi.tasanJaettava === true;
  if (!tasan && kiekot % tyyppi.kiekotPerLayout !== 0) {
    throw new Error(`${tyyppi.nimi}: kiekkomäärän pitää olla ${tyyppi.kiekotPerLayout}:n monikerta (annettu ${kiekot}).`);
  }
  if (tasan && kiekot % 2 !== 0) throw new Error(`${tyyppi.nimi}: kiekkomäärän pitää olla parillinen (annettu ${kiekot}).`);
  const annettu = String(p.layoutMaara ?? '').trim();
  if (tasan && annettu !== '' && !/^[1-9]\d*$/.test(annettu)) {
    throw new Error(`Layoutien määrä on positiivinen kokonaisluku tai tyhjä (annettu "${annettu}").`);
  }
  const layoutMaara = tasan && annettu !== '' ? parseInt(annettu, 10) : Math.ceil(kiekot / tyyppi.kiekotPerLayout);
  if (layoutMaara > MAX_LAYOUTIT) throw new Error(`Liikaa layoutteja (${layoutMaara}), enintään ${MAX_LAYOUTIT}.`);
  if (layoutMaara < paivat) throw new Error(`${layoutMaara} layoutia ei riitä ${paivat} päivälle.`);
  const asemiaPerLayout = tyyppi.asemiaPerLayout === 1 ? 1 : Math.max(1, parseInt(p.asemiaPerLayout, 10) || tyyppi.asemiaPerLayout);
  if (layoutMaara * asemiaPerLayout > MAX_ASEMAT) {
    throw new Error(`Liikaa asemia (${layoutMaara * asemiaPerLayout}), enintään ${MAX_ASEMAT}.`);
  }
  const layoutienKiekot = jaaKiekot(kiekot, layoutMaara, tasan ? 2 : tyyppi.kiekotPerLayout);
  if (tasan && Math.min(...layoutienKiekot) < 2 * asemiaPerLayout) {
    throw new Error(`${tyyppi.nimi}: ${Math.min(...layoutienKiekot)} kiekkoa ei riitä ${asemiaPerLayout} asemalle.`);
  }
  const layoutejaPaivassa = [];
  for (let d = 0; d < paivat; d++) layoutejaPaivassa.push(Math.floor(layoutMaara / paivat) + (d < layoutMaara % paivat ? 1 : 0));
  const nimet = Array.isArray(p.layoutNimet) ? p.layoutNimet : [];
  const layoutit = [];
  const asemat = [];
  let nro = 0;
  for (let d = 0; d < paivat; d++) {
    for (let i = 0; i < layoutejaPaivassa[d]; i++) {
      nro++;
      const lk = layoutienKiekot[nro - 1];
      jaaKiekot(lk, asemiaPerLayout, asemiaPerLayout === 1 ? 1 : 2).forEach((maks) => {
        asemat.push({ nro: asemat.length + 1, layoutNro: nro, maks });
      });
      layoutit.push({ nro, nimi: String(nimet[nro - 1] || '').trim() || `${tyyppi.oletusLayoutNimi} ${nro}`, paiva: d + 1, kiekot: lk });
    }
  }
  return { tyyppi: tyyppiAvain, kiekot, paivat, layoutit, asemat, toinenParas: tyyppi.toinenParas, aikatauluMalli: tyyppi.aikatauluMalli };
}

/** Uuden kilpailun oletusasetukset tyypin mukaan (KISANSPEKSIT-avaimet kuten KilpailuPohja.speksiAvaimet). */
export function oletusAsetukset(tyyppiAvain, { paivat = 1, layoutejaEkanaPaivana = 1, alkupaiva = '' } = {}) {
  const t = KILPAILUTYYPIT[tyyppiAvain];
  if (!t) return {};
  const ryhmat = t.aikatauluMalli === 'GROUPS';
  return {
    KILPAILUTYYPPI: tyyppiAvain,
    KILPAILUNSTATUS: 'UPCOMING',
    AIKATAULU_NAKYVYYS: 'TRUE',
    LOGOT_NAKYVYYS: 'TRUE',
    ALOITUS_AIKA: '09:00',
    AMPUJAN_AIKA: t.ampujanAika,
    'LAYOUT/PÄIVÄ': paivat === 2 ? String(layoutejaEkanaPaivana) : '',
    AIKATAULU_MALLI: t.aikatauluMalli,
    AIKATAULURYHMAKOKO: ryhmat ? String(t.ryhmaKoko) : 'INLINE',
    ALKUPAIVA: alkupaiva,
    RYHMAVALI: String(t.ryhmaVali || t.ryhmittainVali || ''),
    ISTUNTOTAUKO: ryhmat ? '60' : String(t.ryhmittainTauko),
    ALOITUSTAPA: 'PERAKKAIN',
    RATOJA_RINNAKKAIN: '',
    ILMOITTAUTUMISTAPA: 'SUOMISPORT',
    MAKSU_KISAPAIKALLA: 'ENNAKKO',
    MOBIILI_TULOKSET: 'TOIMISTO',
    TOIMINTAHAIRIOT: String(t.toimintahairiot),
    RATKO_PALKINTO_SIJA: '3',
    HIGH_GUN_POIS_SARJOISTA: 'TRUE'
  };
}
