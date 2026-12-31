// Kiekon poisto kaikilta tietokantakisassa (api/hallinta.js kirjausPoistettuKiekko). Puhtaat apufunktiot on siirretty
// sellaisinaan ScoringLibin PoistetutKiekot.js:stä (pidä samoina): poistettu kiekko O:ksi jokaisella aloitetulla kortilla,
// TULOS ja ASEMA k uudelleen, VERSIO + 1, lokirivi ENNEN / JÄLKEEN / HUOM "KIEKKO POISTETTU ...", ja palautus lokista.

export const POISTETUT_KIEKOT_CONFIG = {
  AVAIN: 'POISTETUT_KIEKOT',
  LAITE: 'KILPAILUTOIMISTO',
  POISTO_HUOM: 'KIEKKO POISTETTU',
  PALAUTUS_HUOM: 'KIEKKO PALAUTETTU',
  LAITTEEN_NOLLAUS: /POISTETUT KIEKOT NOLLATTU, LÄHETETTY ([XO-]+)/,
  TULOS_SARAKE: 3,
  VERSIO_SARAKE: 6,
  COMPAK_KIEKKOJA: 25
};

// "MOBIILI Rata N" → { tyyppi: 'rata', nro }, "MOBIILI Layout N" → { tyyppi: 'layout', nro }, muuten null.
export function korttiTab(nimi) {
  const m = String(nimi || '').trim().match(/^MOBIILI (Rata|Layout) (\d+)$/i);
  return m ? { tyyppi: m[1].toLowerCase() === 'rata' ? 'rata' : 'layout', nro: Number(m[2]) } : null;
}

export const PoistetutKiekot = {

  jasenna: function (arvo) {
    const tulos = {};
    if (typeof arvo !== 'string') return tulos;
    arvo.split(/[,;\n]+/).forEach((osa) => {
      const m = osa.trim().match(/^(\d+)\s*\/\s*(\d+)$/);
      if (!m) return;
      const sarake = Number(m[1]);
      const kiekko = Number(m[2]);
      if (sarake < 1 || kiekko < 1) return;
      const lista = tulos[sarake] || (tulos[sarake] = []);
      if (lista.indexOf(kiekko) < 0) lista.push(kiekko);
    });
    Object.keys(tulos).forEach((s) => tulos[s].sort((a, b) => a - b));
    return tulos;
  },

  /**
   * Käyttäjän syöte → { poistetut: { [sarake]: [kiekko] }, virheet: [osa] }. Väärä osa (ei muotoa sarake/kiekko) on virhe,
   * jotta kirjoitusvirhe ei jää huomaamatta.
   */
  jasennaSyote: function (teksti) {
    const virheet = [];
    String(teksti || '').split(/[,;\n]+/).map((o) => o.trim()).filter(Boolean).forEach((osa) => {
      if (!/^\d+\s*\/\s*\d+$/.test(osa) || Object.keys(PoistetutKiekot.jasenna(osa)).length === 0) virheet.push(osa);
    });
    return { poistetut: PoistetutKiekot.jasenna(String(teksti || '')), virheet: virheet };
  },

  /** { [sarake]: [kiekko] } → "3/12, 3/13, 7/4" (sarakkeittain nousevasti). */
  teksti: function (poistetut) {
    return Object.keys(poistetut || {}).map(Number).sort((a, b) => a - b)
      .reduce((osat, s) => osat.concat(poistetut[s].map((k) => `${s}/${k}`)), []).join(', ');
  },

  /** Yhdistää kaksi listaa (a ∪ b). */
  yhdista: function (a, b) {
    return PoistetutKiekot.jasenna([PoistetutKiekot.teksti(a), PoistetutKiekot.teksti(b)].filter(Boolean).join(', '));
  },

  /** a ilman b:n kiekkoja. */
  ilman: function (a, b) {
    const tulos = {};
    Object.keys(a || {}).forEach((s) => {
      const pois = (b || {})[s] || [];
      const jaa = a[s].filter((k) => pois.indexOf(k) < 0);
      if (jaa.length) tulos[s] = jaa;
    });
    return tulos;
  },

  /** Montako kiekkoa listassa on. */
  maara: function (poistetut) {
    return Object.keys(poistetut || {}).reduce((n, s) => n + poistetut[s].length, 0);
  },

  /** Kiekot, joita kisassa ei ole (väärä tulossarake tai kiekon numero yli aseman kiekkojen): ["9/3", ...]. */
  olemattomat: function (poistetut, kiekot) {
    const virheet = [];
    Object.keys(poistetut || {}).forEach((s) => {
      poistetut[s].forEach((k) => {
        if (!(kiekot[s] >= k)) virheet.push(`${s}/${k}`);
      });
    });
    return virheet;
  },

  /**
   * Korttivälilehden rakenne otsikkorivistä: { lahde (lokin RATA-arvo: Compakissa numero, ryhmäkortissa "Layout N"),
   * kiekot: [{ sarake (tulossarake), kiekko, c (0-pohjainen sarake) }] rivin järjestyksessä (= lokin merkkijonon järjestys),
   * asemat: { [sarake]: c } (ryhmäkortin ASEMA k -sarakkeet) } tai null.
   */
  rakenne: function (nimi, otsikko) {
    const tab = korttiTab(nimi);
    if (!tab) return null;
    const h = (otsikko || []).map((x) => String(x === null || x === undefined ? '' : x).trim().toUpperCase());
    const kiekot = [];
    const asemat = {};
    h.forEach((x, c) => {
      if (tab.tyyppi === 'rata') {
        if (c >= 6 && /^\d+$/.test(x)) kiekot.push({ sarake: tab.nro, kiekko: Number(x), c: c });
        return;
      }
      const m = x.match(/^(\d+)\/(\d+)$/);
      if (m) kiekot.push({ sarake: Number(m[1]), kiekko: Number(m[2]), c: c });
      const a = x.match(/^ASEMA (\d+)$/);
      if (a) asemat[Number(a[1])] = c;
    });
    return { lahde: tab.tyyppi === 'rata' ? tab.nro : `Layout ${tab.nro}`, kiekot: kiekot, asemat: asemat };
  },

  _merkki: function (v) {
    const m = String(v === null || v === undefined ? '' : v).trim().toUpperCase();
    return m === 'X' || m === 'O' ? m : '-';
  },

  /** Tulossarakkeen valmis tulos merkeistä (osumat) tai null (kesken). */
  _tulokset: function (rakenne, merkit) {
    const tulos = {};
    rakenne.kiekot.forEach((k, i) => {
      const t = tulos[k.sarake] || (tulos[k.sarake] = { osumat: 0, kesken: false });
      if (merkit[i] === 'X') t.osumat++;
      if (merkit[i] === '-') t.kesken = true;
    });
    const valmiit = {};
    Object.keys(tulos).forEach((s) => { valmiit[s] = tulos[s].kesken ? null : tulos[s].osumat; });
    return valmiit;
  },

  /**
   * Kortin rivin muutos: uudet merkit (merkkijono rivin kiekkojärjestyksessä) → { arvot (uusi rivi), ennen, jalkeen,
   * tulokset: [{ sarake, vanha, uusi }] (vanha / uusi valmis tulos tai null), osumia (X → O) } tai null, jos mikään ei muutu.
   */
  _muutos: function (rakenne, rivi, uudetMerkit) {
    const ennen = rakenne.kiekot.map((k) => PoistetutKiekot._merkki(rivi[k.c])).join('');
    if (uudetMerkit === ennen) return null;
    const uusi = rivi.slice();
    let osumia = 0;
    rakenne.kiekot.forEach((k, i) => {
      if (uudetMerkit[i] === ennen[i]) return;
      if (ennen[i] === 'X') osumia++;
      uusi[k.c] = uudetMerkit[i] === '-' ? '' : uudetMerkit[i];
    });
    const vanhat = PoistetutKiekot._tulokset(rakenne, ennen);
    const uudet = PoistetutKiekot._tulokset(rakenne, uudetMerkit);
    uusi[POISTETUT_KIEKOT_CONFIG.TULOS_SARAKE - 1] = (uudetMerkit.match(/X/g) || []).length;
    // Ryhmäkortin aseman osumat (ASEMA k) kuten ScoringUI:n asemienTulokset.
    Object.keys(rakenne.asemat).forEach((s) => {
      uusi[rakenne.asemat[s]] = rakenne.kiekot.reduce((n, k, i) => n + (k.sarake === Number(s) && uudetMerkit[i] === 'X' ? 1 : 0), 0);
    });
    // VERSIO + 1: laite, jolla kortti on tallessa, ottaa muutoksen; laite, jolla on uudempia lähettämättömiä merkintöjä,
    // voittaa tallennuksessaan (palvelin nollaa poistetut silloin itse), joten sen merkinnät eivät katoa.
    const vanhaVersio = Number(rivi[POISTETUT_KIEKOT_CONFIG.VERSIO_SARAKE - 1]) || 0;
    uusi[POISTETUT_KIEKOT_CONFIG.VERSIO_SARAKE - 1] = vanhaVersio + 1;
    const tulokset = Object.keys(uudet).map(Number).filter((s) => uudet[s] !== vanhat[s])
      .map((s) => ({ sarake: s, vanha: vanhat[s], uusi: uudet[s] }));
    return { arvot: uusi, ennen: ennen, jalkeen: uudetMerkit, tulokset: tulokset, osumia: osumia };
  },

  /**
   * Poisto: korttivälilehden arvot (otsikko ensin) → [{ rivi (1-pohjainen), nro, nimi, lahde, ennen, jalkeen, arvot (uusi
   * rivi), tulokset, osumia }]. Poistettu kiekko on O jokaisella aloitetulla kortilla (X tai O jossain kiekossa).
   */
  poistonMuutokset: function (nimi, arvot, poistetut) {
    const rakenne = PoistetutKiekot.rakenne(nimi, (arvot || [])[0]);
    if (!rakenne) return [];
    const pois = rakenne.kiekot.map((k) => ((poistetut || {})[k.sarake] || []).indexOf(k.kiekko) >= 0);
    if (pois.indexOf(true) < 0) return [];
    const muutokset = [];
    (arvot || []).slice(1).forEach((rivi, r) => {
      const nro = parseInt(rivi[0], 10);
      if (!(nro > 0)) return;
      const ennen = rakenne.kiekot.map((k) => PoistetutKiekot._merkki(rivi[k.c])).join('');
      if (!/[XO]/.test(ennen)) return;
      const uudet = [...ennen].map((m, i) => (pois[i] ? 'O' : m)).join('');
      const m = PoistetutKiekot._muutos(rakenne, rivi, uudet);
      if (m) muutokset.push(Object.assign({ rivi: r + 2, nro: nro, nimi: String(rivi[1] || '').trim(), lahde: rakenne.lahde }, m));
    });
    return muutokset;
  },

  /**
   * Palautus: kortin vanha merkki lokin uusimmalta poistoriviltä (sama kortti, HUOM "KIEKKO POISTETTU", kiekko listassa ja
   * ENNEN-merkki muu kuin O), vain jos kiekko on yhä O. Kiekko, joka oli O jo ennen poistoa, jää O:ksi. Palauttaa { muutokset (kuten poistonMuutokset), nollaksiJaaneet: [{ nro, nimi,
   * lahde, kiekko }] (O ilman poistoriviä: merkitty poiston aikana, tarkistettava) }.
   */
  palautuksenMuutokset: function (nimi, arvot, lokiRivit, palautettavat) {
    const rakenne = PoistetutKiekot.rakenne(nimi, (arvot || [])[0]);
    const tulos = { muutokset: [], nollaksiJaaneet: [] };
    if (!rakenne) return tulos;
    const palautus = rakenne.kiekot.map((k) => ((palautettavat || {})[k.sarake] || []).indexOf(k.kiekko) >= 0);
    if (palautus.indexOf(true) < 0) return tulos;
    const huom = POISTETUT_KIEKOT_CONFIG.POISTO_HUOM;
    // Kortin poistorivit lokista, uusin ensin: { merkit, kiekot }. Tämän valikon rivi: merkit = ENNEN, kiekot = HUOM-listan
    // kiekot. ScoringUI:n tallennus, joka nollasi laitteen lähettämän merkin: merkit = LÄHETETTY, kiekot = null (kaikki).
    const poistot = {};
    (lokiRivit || []).forEach((r) => {
      const teksti = String((r || [])[7] || '');
      if (String((r || [])[1]).trim() !== String(rakenne.lahde)) return;
      const nro = parseInt(r[2], 10);
      if (!(nro > 0)) return;
      // Tämän valikon palautus on raja: sitä vanhemmat poistorivit kuuluvat aiempaan poistoon.
      if (teksti.indexOf(POISTETUT_KIEKOT_CONFIG.PALAUTUS_HUOM) === 0) {
        const lista = PoistetutKiekot.jasenna(teksti.slice(POISTETUT_KIEKOT_CONFIG.PALAUTUS_HUOM.length).replace(/\(.*\)\s*$/, ''));
        (poistot[nro] = poistot[nro] || []).unshift({ raja: true, kiekot: lista });
        return;
      }
      const laitteen = teksti.match(POISTETUT_KIEKOT_CONFIG.LAITTEEN_NOLLAUS);
      if (laitteen) {
        (poistot[nro] = poistot[nro] || []).unshift({ merkit: laitteen[1], kiekot: null });
        return;
      }
      if (teksti.indexOf(huom) !== 0) return;
      const lista = PoistetutKiekot.jasenna(teksti.slice(huom.length).replace(/\(.*\)\s*$/, ''));
      (poistot[nro] = poistot[nro] || []).unshift({ merkit: String(r[5] || ''), kiekot: lista });
    });
    (arvot || []).slice(1).forEach((rivi, r) => {
      const nro = parseInt(rivi[0], 10);
      if (!(nro > 0)) return;
      const ennen = rakenne.kiekot.map((k) => PoistetutKiekot._merkki(rivi[k.c])).join('');
      let uudet = ennen;
      rakenne.kiekot.forEach((k, i) => {
        if (!palautus[i] || ennen[i] !== 'O') return;
        // Uusin poistorivi, jolla kiekko oli muu kuin O (uusinta poistoa ajettaessa lista sisältää jo nollatut kiekot).
        const kattaa = (p) => p.kiekot === null || (p.kiekot[k.sarake] || []).indexOf(k.kiekko) >= 0;
        const rivit = poistot[nro] || [];
        const raja = rivit.findIndex((p) => p.raja && kattaa(p));
        const listalla = (raja < 0 ? rivit : rivit.slice(0, raja)).filter((p) => !p.raja && kattaa(p) && p.merkit.length === rakenne.kiekot.length);
        const omat = listalla.filter((p) => p.kiekot !== null);
        if (!omat.length && !listalla.some((p) => p.merkit[i] !== 'O')) {
          tulos.nollaksiJaaneet.push({ nro: nro, nimi: String(rivi[1] || '').trim(), lahde: rakenne.lahde, kiekko: `${k.sarake}/${k.kiekko}` });
          return;
        }
        const poisto = listalla.find((p) => p.merkit[i] !== 'O');
        if (poisto) uudet = uudet.slice(0, i) + poisto.merkit[i] + uudet.slice(i + 1);
      });
      const m = PoistetutKiekot._muutos(rakenne, rivi, uudet);
      if (m) tulos.muutokset.push(Object.assign({ rivi: r + 2, nro: nro, nimi: String(rivi[1] || '').trim(), lahde: rakenne.lahde }, m));
    });
    return tulos;
  },

  /** Lokin rivi muutoksesta (MOBIILI_LOKI: AIKA, RATA, NRO, LAITE, VERSIO, ENNEN, JÄLKEEN, HUOM). */
  lokiRivi: function (aika, m, huom) {
    return [aika, m.lahde, m.nro, POISTETUT_KIEKOT_CONFIG.LAITE, m.arvot[POISTETUT_KIEKOT_CONFIG.VERSIO_SARAKE - 1], m.ennen, m.jalkeen, huom];
  }
};
