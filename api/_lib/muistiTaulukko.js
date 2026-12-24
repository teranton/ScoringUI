// Google Sheets muistissa (kisasimulaattori ja tietokantakisojen mobiilikirjaus, kirjausTietokanta.js): ne Sheets API -kutsut, joita api/kirjaus.js tekee (spreadsheets.get,
// values:batchGet, batchUpdate: addSheet, appendDimension, updateCells, appendCells), Googlen tapaan atomisesti.
// Välilehti: { id, rivit, sarakkeita? }. Solun arvo on luku, teksti tai { kaava, arvo } (kaavasolu) tai { taytetty }
// (taulukkokaavan täyttämä solu), kuten api/kirjaus.test.js:ssä.
// Lisäksi viive (kutsut lomittuvat satunnaisesti), Googlen virheet (429 kiintiö, 500) ja kiintiön laskenta
// minuuteittain kirjuritileittäin (60 lukua ja 60 kirjoitusta minuutissa per tili).

const sarakeNumero = (kirjaimet) => [...kirjaimet].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

function alueenTiedot(alue) {
  // Myös avoin loppu (A1:J = sarakkeet A–J kaikilta riveiltä), kuten api/kirjaus.js:n pääsivun luku.
  const m = decodeURIComponent(alue).match(/^'((?:[^']|'')+)'(?:!([A-Z]+)(\d+)(?::([A-Z]+)(\d+)?)?)?$/);
  if (!m) throw googleVirhe(400, `Unable to parse range: ${alue}`);
  const solu = Boolean(m[2]) && !m[4];
  return {
    tab: m[1].replace(/''/g, "'"),
    alku: m[3] ? Number(m[3]) : 1,
    loppu: m[5] ? Number(m[5]) : (solu ? Number(m[3]) : null),
    sarake: solu ? sarakeNumero(m[2]) : null,
    alkuSarake: m[2] ? sarakeNumero(m[2]) : 0,
    loppuSarake: m[4] ? sarakeNumero(m[4]) : null
  };
}

export function googleVirhe(status, viesti) {
  return Object.assign(new Error(viesti), { response: { status, data: { error: { code: status, message: viesti } } } });
}

const raakaArvo = (v) => (v && typeof v === 'object' ? (v.kaava !== undefined ? v.arvo : v.taytetty) : v);
const soluArvo = (s) => s.userEnteredValue?.numberValue ?? s.userEnteredValue?.stringValue ?? s.userEnteredValue?.boolValue ?? '';

export class MuistiTaulukko {
  // valilehdet: { nimi: { rivit, sarakkeita? } }. satunnainen: () => [0, 1). viive: enintään näin monta setImmediate-kierrosta
  // ennen ja jälkeen kutsun (lomittaa rinnakkaiset kutsut). virheet: { kiintio, palvelin } todennäköisyydet per kutsu.
  // kiintio: Googlen raja per tili minuutissa erikseen luvuille ja kirjoituksille (yli = 429); null = ei rajaa.
  constructor({ id, otsikko = 'Simulaatiokisa', valilehdet = {}, satunnainen = Math.random, viive = 0, virheet = {}, kiintio = 60 }) {
    this.id = id;
    this.otsikko = otsikko;
    this.valilehdet = {};
    this.seuraavaId = 1;
    for (const [nimi, v] of Object.entries(valilehdet)) this.lisaa(nimi, v.rivit, v.sarakkeita);
    this.satunnainen = satunnainen;
    this.viive = viive;
    this.virheet = { kiintio: 0, palvelin: 0, ...virheet };
    this.jaettu = true;
    this.suojattu = new Set();
    this.kutsut = [];
    this.kiintio = kiintio;
    this.virheita = { kiintio: 0, palvelin: 0, kiintioYlitys: 0 };
  }

  lisaa(nimi, rivit = [], sarakkeita) {
    this.valilehdet[nimi] = { id: this.seuraavaId++, rivit, ...(sarakkeita ? { sarakkeita } : {}) };
    return this.valilehdet[nimi];
  }

  rivit(nimi) {
    return this.valilehdet[nimi]?.rivit || [];
  }

  tabIdlla(id) {
    return Object.values(this.valilehdet).find((t) => t.id === id);
  }

  async odota() {
    const n = this.viive > 0 ? Math.floor(this.satunnainen() * (this.viive + 1)) : 0;
    for (let i = 0; i < n; i++) await new Promise((r) => { setImmediate(r); });
  }

  // Kirjuritilin request-funktio (google-auth-libraryn asiakas: { url, method, data } → { data }).
  asiakas(tili = 0) {
    return { request: (opts) => this.request(opts, tili) };
  }

  async request({ url, method = 'GET', data }, tili = 0) {
    await this.odota();
    if (!this.jaettu) throw googleVirhe(403, 'The caller does not have permission');
    const u = new URL(url);
    const kirjoitus = u.pathname.endsWith(':batchUpdate');
    if (this.kiintio !== null) {
      const avain = `${tili}:${kirjoitus}`;
      const ikkuna = (this.ikkunat ||= new Map()).get(avain) || [];
      while (ikkuna.length > 0 && ikkuna[0] <= Date.now() - 60000) ikkuna.shift();
      this.ikkunat.set(avain, ikkuna);
      if (ikkuna.length >= this.kiintio) {
        this.virheita.kiintioYlitys++;
        throw googleVirhe(429, `Quota exceeded for quota metric '${kirjoitus ? 'Write' : 'Read'} requests' and limit '... per minute per user' (simulaatio)`);
      }
    }
    this.kutsut.push({ aika: Date.now(), tili, kirjoitus });
    this.ikkunat?.get(`${tili}:${kirjoitus}`)?.push(Date.now());
    if (this.satunnainen() < this.virheet.kiintio) {
      this.virheita.kiintio++;
      throw googleVirhe(429, 'Quota exceeded for quota metric \'Write requests\' (simulaatio)');
    }
    if (this.satunnainen() < this.virheet.palvelin) {
      this.virheita.palvelin++;
      throw googleVirhe(500, 'Internal error encountered. (simulaatio)');
    }
    const vastaus = this.kasittele(u, method, data);
    await this.odota();
    return vastaus;
  }

  kasittele(u, method, data) {
    if (method === 'GET' && u.pathname.endsWith(this.id) && u.searchParams.has('ranges')) return this.soluina(u);
    if (method === 'GET' && u.pathname.endsWith(this.id)) {
      return { data: { properties: { title: this.otsikko }, sheets: Object.entries(this.valilehdet).map(([title, t]) => ({
        properties: { title, sheetId: t.id, ...(t.sarakkeita ? { gridProperties: { columnCount: t.sarakkeita } } : {}) }
      })) } };
    }
    if (u.pathname.endsWith('values:batchGet')) return this.batchGet(u);
    if (u.pathname.endsWith(':batchUpdate')) return this.batchUpdate(data);
    throw new Error(`simulaatio: odottamaton pyyntö ${method} ${u}`);
  }

  // spreadsheets.get soluina (pääsivun suora tulos ja paperitulokset).
  soluina(u) {
    const { tab } = alueenTiedot(u.searchParams.get('ranges'));
    if (!this.valilehdet[tab]) throw googleVirhe(400, `Unable to parse range: ${tab}`);
    const arvo = (v) => (typeof v === 'number' ? { numberValue: v } : typeof v === 'boolean' ? { boolValue: v } : { stringValue: String(v) });
    const solu = (v) => {
      if (v && typeof v === 'object') {
        return v.kaava !== undefined
          ? { userEnteredValue: { formulaValue: v.kaava }, effectiveValue: arvo(v.arvo) }
          : { effectiveValue: arvo(v.taytetty) };
      }
      return v === '' || v === undefined || v === null ? {} : { userEnteredValue: arvo(v), effectiveValue: arvo(v) };
    };
    const rowData = Array.from(this.valilehdet[tab].rivit, (r) => ({ values: Array.from(r || [], solu) }));
    return { data: { sheets: [{ data: [{ rowData }] }] } };
  }

  batchGet(u) {
    const muotoiltu = u.searchParams.get('valueRenderOption') === 'FORMATTED_VALUE';
    const muotoile = (v) => {
      const raaka = raakaArvo(v);
      // Kuten Sheetsin oletusmuoto: iso luku tieteellisenä merkintänä (siksi kortit luetaan muotoilemattomina).
      if (muotoiltu && typeof raaka === 'number') return raaka > 1e11 ? raaka.toExponential(5) : String(raaka);
      if (muotoiltu && typeof raaka === 'boolean') return raaka ? 'TRUE' : 'FALSE';
      return raaka ?? '';
    };
    const valueRanges = u.searchParams.getAll('ranges').map((alue) => {
      const { tab, alku, loppu, sarake, alkuSarake, loppuSarake } = alueenTiedot(alue);
      const t = this.valilehdet[tab];
      // Kuten Sheets API: puuttuva välilehti kaataa koko luvun. Luku yli ruudukon leveyden ei ole virhe (Google palauttaa
      // olemassa olevat solut: joulukisan 36 sarakkeen MOBIILI Layout 1 luettiin alueella A:JZ), kirjoitus on.
      if (!t) throw googleVirhe(400, `Unable to parse range: ${tab}`);
      const rivit = t.rivit.slice(alku - 1, loppu ?? undefined);
      if (sarake !== null) {
        const v = muotoile(rivit[0]?.[sarake]);
        return { values: v === '' ? [] : [[v]] };
      }
      // Array.from: harvat rivit ja solut (kirjoitettu kauemmas kuin edellinen loppu) ovat tyhjiä.
      const leikattu = Array.from(rivit, (r) => Array.from((r || []).slice(alkuSarake, loppuSarake === null ? undefined : loppuSarake + 1), muotoile));
      // Kuten Sheets: rivien lopun tyhjät solut ja lopun tyhjät rivit jäävät pois.
      const siistit = leikattu.map((r) => {
        let n = r.length;
        while (n > 0 && r[n - 1] === '') n--;
        return r.slice(0, n);
      });
      let m = siistit.length;
      while (m > 0 && siistit[m - 1].length === 0) m--;
      return { values: siistit.slice(0, m) };
    });
    return { data: { valueRanges } };
  }

  // Koko pyyntö ensin kopioon: virhe missä tahansa pyynnössä jättää taulukon ennalleen (Googlen batchUpdate on atominen).
  batchUpdate(data) {
    // Kopio vain muutetuista välilehdistä (rivilista kopioidaan, rivi kopioidaan kun sitä muutetaan).
    const kopio = { ...this.valilehdet };
    const kopioidut = new Set();
    const tabIdlla = (id) => {
      const nimi = Object.keys(kopio).find((n) => kopio[n].id === id);
      if (nimi === undefined) return null;
      if (!kopioidut.has(nimi)) {
        kopio[nimi] = { ...kopio[nimi], rivit: [...kopio[nimi].rivit] };
        kopioidut.add(nimi);
      }
      return kopio[nimi];
    };
    for (const r of data.requests) {
      if (r.addSheet) {
        const p = r.addSheet.properties;
        if (kopio[p.title]) throw googleVirhe(400, `Invalid requests[0].addSheet: A sheet with the name "${p.title}" already exists.`);
        kopio[p.title] = { id: p.sheetId, rivit: [], sarakkeita: p.gridProperties?.columnCount };
        kopioidut.add(p.title);
      } else if (r.appendDimension) {
        const tab = tabIdlla(r.appendDimension.sheetId);
        if (!tab) throw googleVirhe(400, `No grid with id: ${r.appendDimension.sheetId}`);
        if (r.appendDimension.dimension === 'COLUMNS') tab.sarakkeita = (tab.sarakkeita || 26) + r.appendDimension.length;
      } else if (r.updateCells) {
        const tab = tabIdlla(r.updateCells.start.sheetId);
        if (!tab) throw googleVirhe(400, `No grid with id: ${r.updateCells.start.sheetId}`);
        if (this.suojattu.has(r.updateCells.start.sheetId)) throw googleVirhe(400, 'You are trying to edit a protected cell or object.');
        const { rowIndex, columnIndex } = r.updateCells.start;
        r.updateCells.rows.forEach((row, k) => {
          const arvot = row.values.map(soluArvo);
          if (tab.sarakkeita && columnIndex + arvot.length > tab.sarakkeita) throw googleVirhe(400, 'Range exceeds grid limits');
          const rivi = [...(tab.rivit[rowIndex + k] || [])];
          arvot.forEach((v, i) => { rivi[columnIndex + i] = v; });
          tab.rivit[rowIndex + k] = rivi;
        });
      } else if (r.appendCells) {
        const tab = tabIdlla(r.appendCells.sheetId);
        if (!tab) throw googleVirhe(400, `No grid with id: ${r.appendCells.sheetId}`);
        if (tab.sarakkeita && r.appendCells.rows.some((row) => row.values.length > tab.sarakkeita)) throw googleVirhe(400, 'Range exceeds grid limits');
        // appendCells lisää viimeisen tietoja sisältävän rivin jälkeen.
        let viimeinen = tab.rivit.length;
        while (viimeinen > 0 && !(tab.rivit[viimeinen - 1] || []).some((v) => v !== '' && v !== undefined && v !== null)) viimeinen--;
        tab.rivit.splice(viimeinen, tab.rivit.length - viimeinen, ...r.appendCells.rows.map((row) => row.values.map(soluArvo)));
      } else if (r.updateDimensionProperties || r.updateSheetProperties || r.repeatCell) {
        // Muotoilu: ei vaikuta arvoihin.
      } else {
        throw new Error(`simulaatio: tuntematon batchUpdate-pyyntö ${Object.keys(r)[0]}`);
      }
    }
    this.valilehdet = kopio;
    return { data: {} };
  }

  // Kiintiö: suurin lukujen ja kirjoitusten määrä yhden minuutin liukuvassa ikkunassa, tileittäin.
  kiintionHuiput() {
    const tilit = new Map();
    for (const k of this.kutsut) {
      if (!tilit.has(k.tili)) tilit.set(k.tili, { luvut: [], kirjoitukset: [] });
      tilit.get(k.tili)[k.kirjoitus ? 'kirjoitukset' : 'luvut'].push(k.aika);
    }
    const huippu = (ajat) => {
      let paras = 0;
      let alku = 0;
      ajat.forEach((aika, i) => {
        while (ajat[alku] <= aika - 60000) alku++;
        paras = Math.max(paras, i - alku + 1);
      });
      return paras;
    };
    return [...tilit.entries()].map(([tili, { luvut, kirjoitukset }]) => ({
      tili, luvut: huippu(luvut), kirjoitukset: huippu(kirjoitukset), lukujaYht: luvut.length, kirjoituksiaYht: kirjoitukset.length
    }));
  }
}
