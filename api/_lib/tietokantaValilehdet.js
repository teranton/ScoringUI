// Tietokannan kisa julkisina "välilehtinä" (CSV), samassa muodossa kuin master-pohjan välilehdet, jotta
// ScoringUI:n nykyiset näkymät toimivat sellaisinaan: api/kisa.js antaa nämä Google-haun sijaan, kun kisa on
// tietokannassa. Vain julkiset tiedot: ei Sportti-ID:tä, huomautuksia, maksuja eikä yhteystietoja.
// Muodot: contract/sheet-layout.md ja master-pohja (Tulokset Y rivi 2 otsikot sarakkeesta B, NEW_Joukkue
// 4 rivin lohkot, Ilmoittautuneet NRO/NIMI/SARJA/SEURA, Compak-aikataulu kolme saraketta radalle).
import { laskeTulokset, onVapaaPaikka } from '../../src/tietokanta/tuloslaskenta.js';
import { laskeRanking, rankingProsentti } from '../../src/tietokanta/ranking.js';

function csvKentta(arvo) {
  const teksti = arvo == null ? '' : String(arvo);
  return /[",\r\n]|^\s|\s$/.test(teksti) ? `"${teksti.replace(/"/g, '""')}"` : teksti;
}

const leveysRiveista = (rivit) => {
  let leveys = 1;
  for (const r of rivit) if (r.length > leveys) leveys = r.length;
  return leveys;
};

export function csv(rivit) {
  const leveys = leveysRiveista(rivit);
  return rivit.map((r) => Array.from({ length: leveys }, (_, i) => csvKentta(r[i])).join(',')).join('\n');
}

// Samat rivit kuin parseCsvRows(csv(rivit)) antaisi (src/utils/csv.js: teksti, reunavälit pois, rivit yhtä leveitä,
// tyhjät rivit pois), mutta ilman CSV-tekstiä: mobiilikirjaus käyttää mallin välilehtiä riveinä (kirjausTietokanta.js).
export function taulukonRivit(rivit) {
  const leveys = leveysRiveista(rivit);
  const tulos = [];
  for (const r of rivit) {
    const rivi = Array.from({ length: leveys }, (_, i) => (r[i] == null ? '' : String(r[i]).trim()));
    if (rivi.some((v) => v !== '')) tulos.push(rivi);
  }
  return tulos;
}

const tyhja = (arvo) => (arvo === null || arvo === undefined ? '' : arvo);

export function aikaTeksti(aika) {
  const m = String(aika || '').match(/^(\d{1,2}):(\d{2})/);
  return m ? `${Number(m[1])}.${m[2]}` : '';
}

function tuloksetY(laskettu) {
  const otsikko = ['', 'SIJA', 'NIMI', 'SARJA', 'SEURA', 'TULOS', 'LA', 'SU', ...laskettu.sarakkeet.map(String), 'TULOS', 'RATKO', ''];
  const rivit = laskettu.henkilot.map((r) => [
    '', r.sija, r.nimi, r.sarja, r.seura, r.tulos, r.paivat[1] ?? 0, r.paivat[2] ?? 0,
    ...r.asemat.map(tyhja), r.tulos, tyhja(r.ratko1Arvo), tyhja(r.ratko2Arvo)
  ]);
  return [[], otsikko, ...rivit];
}

function joukkueet(laskettu) {
  const rivit = [['SIJA', 'JOUKKUE', 'AMPUJA', 'SARJA', ...laskettu.sarakkeet.map(String), 'TULOS YHT.']];
  for (const j of laskettu.joukkueet) {
    rivit.push([j.sija, j.nimi, '', j.sarja, ...j.asemat, j.tulos]);
    for (const r of j.jasenet) rivit.push(['', '', r.nimi, r.sarja, ...r.asemat.map(tyhja), r.tulos]);
  }
  return rivit;
}

function ilmoittautuneet(kisa) {
  const nimet = kisa.osallistujat
    .filter((o) => !onVapaaPaikka(o.nimi) && o.tila !== 'PERUTTU')
    .sort((a, b) => String(a.sarja || '').localeCompare(String(b.sarja || ''), 'fi') || (a.numero ?? 1e9) - (b.numero ?? 1e9));
  return ([[], ['', '', 'NRO', 'NIMI', 'SARJA', 'SEURA'],
    ...nimet.map((o, i) => ['', i + 1, tyhja(o.numero), o.nimi, o.sarja || '', o.seura || ''])]);
}

// KISANSPEKSIT nykyisen mallin muodossa: Selite | Avain | Arvo, asemataulukko sarakkeissa F–I
// (otsikko ensimmäisellä rivillä, jotta UI löytää sen 8 ensimmäiseltä riviltä), logot ja ohjeet lopussa.
function kisanspeksit(kisa) {
  const asetukset = { ...kisa.kilpailu.asetukset };
  if (!asetukset.KILPAILUTYYPPI) asetukset.KILPAILUTYYPPI = kisa.kilpailu.tyyppi;
  if (!asetukset['LAYOUT/KISA']) asetukset['LAYOUT/KISA'] = kisa.asemat.length;
  const vasen = [];
  for (const [avain, arvo] of Object.entries(asetukset)) {
    vasen.push(['', avain, Array.isArray(arvo) ? arvo.join(', ') : tyhja(arvo)]);
  }
  for (const l of kisa.layoutit) {
    vasen.push(['', `RATA${l.nro}_NIMI`, l.nimi]);
    if (l.ohjelma) vasen.push(['', `RATA${l.nro}_OHJELMA`, l.ohjelma]);
  }
  const oikea = kisa.asemat.map((a) => [a.nro, tyhja(a.maks), a.toiseksi_paras ? 'TRUE' : '', tyhja(a.valiaika)]);
  const rivit = [['Selite', 'Avain', 'Arvo', '', '', 'Asema', 'Maks', 'Toiseksi paras', 'Väliaika']];
  for (let i = 0; i < Math.max(vasen.length, oikea.length); i++) {
    rivit.push([...(vasen[i] || ['', '', '']), '', '', ...(oikea[i] || [])]);
  }
  for (const m of kisa.materiaalit) rivit.push(['', `${m.tyyppi}: ${m.nimi}`, m.url]);
  return rivit;
}

// Compak-aikataulu (rataruudukko): rivi 1 otsikko, rivi 2 ratojen nimet, sitten aika | numero | nimi per rata.
function compakAikataulu(kisa, paiva) {
  // Päivän rivit radoittain yhdellä läpikäynnillä (ei koko aikataulun suodatusta jokaiselle radalle).
  const radoittain = new Map();
  for (const r of kisa.aikataulu) {
    if (r.paiva !== paiva || r.layout_nro == null) continue;
    if (!radoittain.has(r.layout_nro)) radoittain.set(r.layout_nro, []);
    radoittain.get(r.layout_nro).push(r);
  }
  const radat = [...radoittain.keys()].sort((a, b) => a - b);
  const layoutNimi = new Map(kisa.layoutit.map((l) => [l.nro, l.nimi]));
  const sarakkeet = radat.map((nro) => radoittain.get(nro)
    .sort((a, b) => a.jarjestys - b.jarjestys)
    .map((r) => [aikaTeksti(r.aika), r.tauko ? '' : tyhja(r.numero), r.tauko ? (r.teksti || 'TAUKO') : `${r.nimi || ''}${r.tuomari ? '\u200B' : ''}`]));
  const pituus = sarakkeet.reduce((m, x) => Math.max(m, x.length), 0);
  // Ratarivi kuten ScoringLibin TimetableTauko.js ("RATA 5 Nimi"): ScoringUI tunnistaa radan numerosta (aikatauluRadat.js).
  const otsikko = (nro) => {
    const nimi = String(layoutNimi.get(nro) || '').trim();
    return /^(rata|lane)\s*\d/i.test(nimi) ? nimi : `RATA ${nro}${nimi ? ` ${nimi}` : ''}`;
  };
  const rivit = [[`AIKATAULU | ${kisa.kilpailu.nimi}`], radat.flatMap((nro) => ['', '', otsikko(nro)]), []];
  for (let i = 0; i < pituus; i++) rivit.push(sarakkeet.flatMap((s) => s[i] || ['', '', '']));
  return rivit;
}

const PAIVAN_NIMI = ['Sunnuntai', 'Maanantai', 'Tiistai', 'Keskiviikko', 'Torstai', 'Perjantai', 'Lauantai'];

function paivanNimi(alku, paiva) {
  if (!alku) return `Päivä ${paiva}`;
  const pvm = new Date(`${String(alku).slice(0, 10)}T12:00:00Z`);
  pvm.setUTCDate(pvm.getUTCDate() + paiva - 1);
  return PAIVAN_NIMI[pvm.getUTCDay()];
}

// Ryhmäaikataulu (Sporting / FITASC / ESP, Compak ryhmittäin): päivät rinnakkain, Start | Layout 1 | …,
// soluissa "Ryhmä N" tai "Ryhmä N · asema S".
function ryhmaAikataulu(kisa) {
  const paivat = [...new Set(kisa.aikataulu.map((r) => r.paiva))].sort((a, b) => a - b);
  const layoutNimi = new Map(kisa.layoutit.map((l) => [l.nro, l.nimi]));
  const ryhmaTeksti = (r) => (r.aloitusasema ? `Ryhmä ${r.ryhma} · asema ${r.aloitusasema}` : `Ryhmä ${r.ryhma}`);
  const lohkot = paivat.map((paiva) => {
    // Päivän ryhmärivit ajan ja layoutin mukaan yhdellä läpikäynnillä.
    const solut = new Map();
    const radatJoukko = new Set();
    const ajatJoukko = new Set();
    for (const r of kisa.aikataulu) {
      if (r.paiva !== paiva || r.ryhma == null) continue;
      radatJoukko.add(r.layout_nro);
      ajatJoukko.add(r.aika);
      const avain = `${r.aika}|${r.layout_nro}`;
      if (!solut.has(avain)) solut.set(avain, []);
      solut.get(avain).push(r);
    }
    const radat = [...radatJoukko].sort((a, b) => a - b);
    const ajat = [...ajatJoukko].sort();
    // Samaan aikaan samalla layoutilla voi alkaa useampi ryhmä (ALOITUSTAPA = ASEMILTA): rivi per ryhmä, sama aika.
    const aikaRivit = ajat.flatMap((aika) => {
      const sarakkeet = radat.map((nro) => (solut.get(`${aika}|${nro}`) || []).sort((a, b) => a.jarjestys - b.jarjestys));
      const korkeus = sarakkeet.reduce((m, x) => Math.max(m, x.length), 1);
      return Array.from({ length: korkeus }, (_, k) => [aikaTeksti(aika), ...sarakkeet.map((x) => (x[k] ? ryhmaTeksti(x[k]) : ''))]);
    });
    return [
      ['', paivanNimi(kisa.kilpailu.alku, paiva)],
      ['Start', ...radat.map((nro) => layoutNimi.get(nro) || `Layout ${nro}`)],
      ...aikaRivit
    ];
  });
  const korkeus = lohkot.reduce((m, l) => Math.max(m, l.length), 0);
  const leveydet = lohkot.map((l) => l.reduce((m, r) => Math.max(m, r.length), 0));
  const rivit = [[]];
  for (let i = 0; i < korkeus; i++) {
    rivit.push(lohkot.flatMap((l, j) => {
      const r = l[i] || [];
      return ['', ...Array.from({ length: leveydet[j] }, (_, k) => tyhja(r[k]))];
    }));
  }
  return rivit;
}

function aikataulut(kisa) {
  if (!kisa.aikataulu.length) return {};
  // Ryhmäaikataulu, kun rivit ovat ryhmiä. Vanhoissa Sporting/ESP-taulukoissa (OMAS) on myös rataruudukoita
  // ampujineen: ne näytetään ruudukkona lajista riippumatta.
  const ampujia = kisa.aikataulu.some((r) => r.numero != null || (r.nimi && r.ryhma == null));
  const ryhmittain = String(kisa.kilpailu.asetukset?.AIKATAULU_MALLI || '').toUpperCase() === 'GROUPS'
    || kisa.aikataulu.some((r) => r.ryhma != null && r.numero == null)
    || (kisa.kilpailu.tyyppi !== 'COMPAK' && !ampujia);
  if (ryhmittain) return { Aikataulu: ryhmaAikataulu(kisa) };
  // Kaksipäiväinen kisa (layoutien päivistä tai päivämääristä): päivät omille välilehdilleen kuten taulukoissa.
  const paiviaLayouteissa = kisa.layoutit.reduce((m, l) => Math.max(m, l.paiva || 1), 1);
  const paivia = Math.max(paiviaLayouteissa, kisa.kilpailu.alku && kisa.kilpailu.loppu && kisa.kilpailu.loppu > kisa.kilpailu.alku ? 2 : 1);
  if (paivia === 1) return { Aikataulu: compakAikataulu(kisa, 1) };
  const tulos = {};
  if (kisa.aikataulu.some((r) => r.paiva === 1)) tulos['Aikataulu La'] = compakAikataulu(kisa, 1);
  if (kisa.aikataulu.some((r) => r.paiva === 2)) tulos['Aikataulu Su'] = compakAikataulu(kisa, 2);
  return tulos;
}

// Pääsivulle siirtämättömät ilmoittautumiset (ScoringUI:n lomake, Suomisport) ILMOITTAUTUMISET-välilehden muodossa:
// vain nimi, sarja, seura ja varasijan numero jonossa.
function ilmoittautumiset(kisa) {
  const rivit = (kisa.julkisetIlmoittautumiset || []).filter((r) => !r.siirretty);
  if (!rivit.length) return null;
  let jono = 0;
  return ([['NIMI', 'SARJA', 'SEURA', 'SIIRRETTY', 'VARASIJA'],
    ...rivit.map((r) => [r.nimi, r.sarja || '', r.seura || '', '', r.varasija ? (jono += 1) : ''])]);
}

function finaali(kisa) {
  if (!kisa.finaali.length) return null;
  const rivit = [['SARJA', 'KIERROS', 'SIJA A', 'AMPUJA A', 'TULOS A', 'SIJA B', 'AMPUJA B', 'TULOS B', 'VOITTAJA', 'RATKO']];
  for (const o of kisa.finaali) {
    rivit.push([o.sarja, o.kierros, tyhja(o.siemen_a), o.nimi_a || '', tyhja(o.tulos_a), tyhja(o.siemen_b), o.nimi_b || '', tyhja(o.tulos_b), o.voittaja || '', o.ratko || '']);
  }
  return rivit;
}

// Kauden ranking (contract/sheet-layout.md, RANKING_vvvv): otsikkorivin yläpuolella kisojen taso (SM-ryhmä ★) sekä
// apusarakkeiden otsikot tila (auto) ja mukana (auto); mukana-sarakkeet samassa järjestyksessä kuin kisat.
function rankingValilehti(kisa) {
  const { kisat, ampujat } = laskeRanking({ ...kisa.ranking, asetukset: kisa.kilpailu.asetukset });
  const kiinteat = ['Sija', 'Nimi', 'Sarja', 'Seura', 'Yhteensä', 'Tuloksia'];
  const tyhjat = kiinteat.map(() => '');
  const tasot = kisat.map((k) => `${k.taso}${k.smRyhma ? ' ★' : ''}`);
  const rivit = [
    [kisa.kilpailu.nimi],
    [],
    [...tyhjat, ...tasot, '', 'tila (auto)', 'mukana (auto)'],
    [...kiinteat, ...kisat.map((k) => k.koodi)]
  ];
  for (const a of ampujat) {
    rivit.push([
      a.sija, a.nimi, a.sarja, a.seura, rankingProsentti(a.yhteensa), a.tuloksia,
      ...a.tulokset.map((t) => rankingProsentti(t.pisteet)), '', a.tila,
      ...a.tulokset.map((t) => (t.pisteet === null ? '' : (t.mukana ? 1 : 0)))
    ]);
  }
  return rivit;
}

function rankingKisat(kisa) {
  const rivit = [['Koodi', 'Kisa', 'Laji', 'Taso', 'SM-ryhmä (K)', 'Kiekkomäärä', 'Paikkakunta', 'Järjestäjä', 'Päivämäärä']];
  for (const k of [...kisa.ranking.kisat].sort((a, b) => a.jarjestys - b.jarjestys)) {
    rivit.push([k.koodi, k.nimi, k.laji || '', k.taso || '', k.sm_ryhma ? 'K' : '', tyhja(k.kiekot), k.paikka || '', k.jarjestaja || '', k.paiva || '']);
  }
  return rivit;
}

// Kauden vuosi alkupäivästä (teksti yyyy-mm-dd tai pg:n Date).
export function rankingVuosi(alku) {
  return alku instanceof Date ? String(alku.getFullYear()) : String(alku || '').slice(0, 4);
}

// Rankingin välilehdet: RANKING_<alkuvuosi>, KISAT ja KISANSPEKSIT vain, kun KILPAILUNSTATUS on asetettu.
const muotoile = (muoto) => (muoto === 'rivit' ? taulukonRivit : csv);
const tulosMuoto = (muoto, arvot, notFound) => (muoto === 'rivit' ? { rivitByName: arvot, notFound } : { csvByName: arvot, notFound });

function rankinginValilehdet(kisa, nimet, muoto) {
  const vuosi = rankingVuosi(kisa.kilpailu.alku);
  const arvot = {};
  const notFound = [];
  for (const nimi of nimet) {
    let arvo = null;
    if (nimi.toUpperCase() === `RANKING_${vuosi}`) arvo = rankingValilehti(kisa);
    else if (nimi === 'KISAT') arvo = rankingKisat(kisa);
    else if (nimi === 'KISANSPEKSIT' && kisa.kilpailu.asetukset?.KILPAILUNSTATUS) {
      arvo = [['Selite', 'Avain', 'Arvo'], ['', 'KILPAILUNSTATUS', kisa.kilpailu.asetukset.KILPAILUNSTATUS]];
    }
    if (arvo == null) notFound.push(nimi);
    else arvot[nimi] = muotoile(muoto)(arvo);
  }
  return tulosMuoto(muoto, arvot, notFound);
}

// kisa: lueKisa():n julkinen malli. nimet: pyydetyt kanoniset välilehdet. Palauttaa { csvByName, notFound }, tai
// muoto 'rivit': { rivitByName, notFound } (rivit kuten parseCsvRows(csv)). Vain pyydetyt välilehdet muodostetaan:
// tulokset lasketaan vain Tulokset Y:lle ja joukkueille, aikataulut vain aikataulun välilehdille.
export function kisanValilehdet(kisa, nimet, { muoto = 'csv' } = {}) {
  if (kisa.kilpailu.tyyppi === 'RANKING') return rankinginValilehdet({ ...kisa, ranking: kisa.ranking || { kisat: [], tulokset: [] } }, nimet, muoto);
  let laskettu = null;
  const tulokset = () => (laskettu ||= laskeTulokset(kisa));
  const kaikki = {
    KISANSPEKSIT: () => kisanspeksit(kisa),
    'Tulokset Y': () => tuloksetY(tulokset()),
    NEW_Joukkue: () => (kisa.joukkueet.length ? joukkueet(tulokset()) : null),
    Ilmoittautuneet: () => ilmoittautuneet(kisa),
    ILMOITTAUTUMISET: () => ilmoittautumiset(kisa),
    FINAALI: () => finaali(kisa)
  };
  let aikataulu = null;
  const arvot = {};
  const notFound = [];
  for (const nimi of nimet) {
    if (/^Aikataulu/.test(nimi)) aikataulu ||= aikataulut(kisa);
    const arvo = aikataulu && nimi in aikataulu ? aikataulu[nimi] : (kaikki[nimi] ? kaikki[nimi]() : null);
    if (arvo == null) notFound.push(nimi);
    else arvot[nimi] = muotoile(muoto)(arvo);
  }
  return tulosMuoto(muoto, arvot, notFound);
}
