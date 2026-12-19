// Suorituskykymittauksen (mittaa.mjs) kuvitteellinen aineisto: kilpailurekisteri ja kisojen välilehdet CSV:nä
// samassa muodossa kuin api/kisa.js antaa ne (contract/sheet-layout.md). Aineisto on deterministinen (ei
// satunnaisuutta, kiinteä päivä), jotta sama koodi tekee joka ajolla samat haut ja mittaukset ovat vertailukelpoisia.
// Nimet ja seurat ovat keksittyjä.

// Mittauksen kello: lauantai 13.6.2026 klo 10.00 Suomen aikaa. Selaimen kello asetetaan tähän (page.clock).
export const KELLO = Date.parse('2026-06-13T07:00:00Z');
const PAIVA = 24 * 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const TANAAN = iso(KELLO);

const csvSolu = (arvo) => {
  const s = String(arvo ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const csv = (rivit) => rivit.map((r) => r.map(csvSolu).join(',')).join('\n');

const ETUNIMET = ['Aino', 'Eero', 'Helmi', 'Ilkka', 'Juho', 'Kaisa', 'Lauri', 'Mikko', 'Noora', 'Oskari', 'Pekka', 'Riikka', 'Sami', 'Tiina', 'Ville'];
const SUKUNIMET = ['Ampuja', 'Haulikko', 'Kiekko', 'Lautanen', 'Osuma', 'Patruuna', 'Rata', 'Savi', 'Tähtäin', 'Vuoro', 'Laukaus'];
const SEURAT = ['Testin Ampujat', 'Kokeilun Kiekko', 'Mittarin Metsästäjät', 'Perf Seura', 'Rata-Ampujat', 'Haulikkokerho'];
const SARJAT = ['Y', 'Y', 'Y', 'N', 'Y56', 'Y66', 'Y20'];

export const nimi = (i) => `${SUKUNIMET[i % SUKUNIMET.length]} ${ETUNIMET[(i * 7) % ETUNIMET.length]} ${String(i + 1).padStart(3, '0')}`;
// Toistettava "satunnainen" kiekkojen tulos: ampuja i, kohde k.
const osuu = (i, k) => ((i * 31 + k * 17 + (i % 5) * k) % 10) < 7 + (i % 3 === 0 ? 1 : 0);

function speksit({ tyyppi, status, malli, asemat, maks, layoutit }) {
  const asetukset = [
    ['Selite', 'Avain', 'Arvo'],
    ['Kilpailun tila', 'KILPAILUNSTATUS', status],
    ['Aikataulun näkyvyys', 'AIKATAULU_NAKYVYYS', 'ALWAYS'],
    ['Kilpailutyyppi', 'KILPAILUTYYPPI', tyyppi],
    ['Aikataulun malli', 'AIKATAULU_MALLI', malli],
    ['Ryhmäkoko', 'AIKATAULURYHMAKOKO', '6'],
    ['Ratko palkintosija', 'RATKO_PALKINTO_SIJA', '3'],
    ['Mobiilitulokset', 'MOBIILI_TULOKSET', 'TOIMISTO'],
    ...layoutit.map((l, i) => [`Layout ${i + 1}`, `RATA${i + 1}_NIMI`, l])
  ];
  const rivit = Math.max(asetukset.length, asemat + 1);
  return Array.from({ length: rivit }, (_, r) => {
    const a = asetukset[r] || ['', '', ''];
    const asema = r === 0 ? ['Asema', 'Maks', 'Toiseksi paras'] : (r <= asemat ? [String(r), String(maks), ''] : ['', '', '']);
    return [...a, '', '', ...asema];
  });
}

// Sporting-tyyppinen ryhmäkisa: asemia layouteittain, ryhmäpuhelimen kortit (MOBIILI Layout N, MOBIILI_RYHMAT).
function ryhmakisa({ ampujia, layoutit, asemiaLayoutilla, maks, status, kesken }) {
  const asemia = layoutit.length * asemiaLayoutilla;
  const ryhmia = Math.ceil(ampujia / 6);
  // Kesken: kuinka monen aseman tulos on jo tuloksissa (live-kisa), loput ovat korteilla tai ampumatta.
  const valmiitAsemat = (i) => (kesken ? (i % asemia) : asemia);
  const tulokset = [['SIJA', 'NIMI', 'SARJA', 'SEURA', 'TULOS', ...Array.from({ length: asemia }, (_, a) => String(a + 1)), 'RATKO', 'RATKO2']];
  const ampujat = Array.from({ length: ampujia }, (_, i) => {
    const asemaTulokset = Array.from({ length: asemia }, (_, a) => (a < valmiitAsemat(i)
      ? String(Array.from({ length: maks }, (_, k) => osuu(i, a * maks + k)).filter(Boolean).length) : ''));
    const tulos = asemaTulokset.reduce((s, t) => s + (Number(t) || 0), 0);
    return { i, nimi: nimi(i), sarja: SARJAT[i % SARJAT.length], seura: SEURAT[i % SEURAT.length], asemaTulokset, tulos };
  });
  [...ampujat].sort((a, b) => b.tulos - a.tulos).forEach((a, sija) => {
    tulokset.push([String(sija + 1), a.nimi, a.sarja, a.seura, String(a.tulos), ...a.asemaTulokset, '', '']);
  });

  const valilehdet = {
    'Tulokset Y': csv(tulokset),
    KISANSPEKSIT: csv(speksit({ tyyppi: 'SPORTING', status, malli: 'GROUPS', asemat: asemia, maks, layoutit })),
    'NEW_Joukkue': csv([
      ['SIJA', 'JOUKKUE', 'NIMI', 'SARJA', 'TULOS', '1', '2', '3'],
      ...Array.from({ length: 20 }, (_, j) => [String(j + 1), SEURAT[j % SEURAT.length] + ` ${j + 1}`, ampujat[j].nimi, 'Y', String(ampujat[j].tulos), '', '', ''])
    ]),
    'Ryhmäjako': csv([['RYHMÄ', 'NRO', 'NIMI', 'SARJA', 'SEURA'], ...ampujat.map((a) => [String(Math.floor(a.i / 6) + 1), String(a.i + 1), a.nimi, a.sarja, a.seura])]),
    Ilmoittautuneet: csv([['NRO', 'NIMI', 'SARJA', 'SEURA'], ...ampujat.map((a) => [String(a.i + 1), a.nimi, a.sarja, a.seura])]),
    Aikataulu: csv([
      ['Aikataulu', TANAAN],
      ['Start', ...layoutit],
      ...Array.from({ length: Math.ceil(ryhmia / layoutit.length) + layoutit.length }, (_, r) => {
        const min = 8 * 60 + r * 25;
        return [`${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`,
          ...layoutit.map((_, l) => { const ryhma = r - l + 1; return ryhma >= 1 && ryhma <= ryhmia ? `Ryhmä ${ryhma}` : ''; })];
      })
    ])
  };
  if (kesken) {
    const laitteet = ['RYHMÄ', 'LAITE', 'SUKUPOLVI', 'LINJA', 'LINJA PÄIVITETTY', 'TÄYDENNYKSET', 'PIN-VIRHEET', 'X', 'Y', 'PAPERILLA'];
    valilehdet.MOBIILI_RYHMAT = csv([laitteet, ...Array.from({ length: ryhmia }, (_, r) => [String(r + 1), `laite-${r + 1}`, '1', '', '', '', '', '', '', ''])]);
    layoutit.forEach((_, l) => {
      const asemaNumerot = Array.from({ length: asemiaLayoutilla }, (_, s) => l * asemiaLayoutilla + s + 1);
      const otsikko = ['NRO', 'NIMI', 'TULOS', 'PÄIVITETTY', 'LAITE', 'VERSIO', 'RYHMÄ', 'HYVÄKSYTTY',
        ...asemaNumerot.map((a) => `ASEMA ${a}`), ...asemaNumerot.flatMap((a) => Array.from({ length: maks }, (_, k) => `${a}/${k + 1}`)), 'KUITATUT', 'TAPAHTUMAT'];
      const rivit = ampujat.map((a) => {
        const merkit = asemaNumerot.flatMap((asema) => Array.from({ length: maks }, (_, k) => (asema <= valmiitAsemat(a.i) + 1 ? (osuu(a.i, (asema - 1) * maks + k) ? 'X' : 'O') : '')));
        return [String(a.i + 1), a.nimi, '', '13.6.2026 klo 09.30.00', `laite-${Math.floor(a.i / 6) + 1}`, '1', String(Math.floor(a.i / 6) + 1), '',
          ...asemaNumerot.map(() => ''), ...merkit, '', ''];
      });
      valilehdet[`MOBIILI Layout ${l + 1}`] = csv([otsikko, ...rivit]);
    });
  }
  return valilehdet;
}

// Compak-kisa: tulossarake = rata (25 kohdetta), kirjauslaitteet (MOBIILI_LAITTEET, MOBIILI Rata N) ja ratojen aikataulu.
function compakkisa({ ampujia, ratoja, status }) {
  const tulokset = [['SIJA', 'NIMI', 'SARJA', 'SEURA', 'TULOS', ...Array.from({ length: ratoja }, (_, r) => String(r + 1)), 'RATKO', 'RATKO2']];
  const ampujat = Array.from({ length: ampujia }, (_, i) => {
    const radat = Array.from({ length: ratoja }, (_, r) => (r < i % ratoja ? String(Array.from({ length: 25 }, (_, k) => osuu(i, r * 25 + k)).filter(Boolean).length) : ''));
    return { i, nimi: nimi(i), sarja: SARJAT[i % SARJAT.length], seura: SEURAT[i % SEURAT.length], radat, tulos: radat.reduce((s, t) => s + (Number(t) || 0), 0) };
  });
  [...ampujat].sort((a, b) => b.tulos - a.tulos).forEach((a, sija) => tulokset.push([String(sija + 1), a.nimi, a.sarja, a.seura, String(a.tulos), ...a.radat, '', '']));
  const layoutit = Array.from({ length: ratoja }, (_, r) => `Rata ${r + 1}`);
  const valilehdet = {
    'Tulokset Y': csv(tulokset),
    KISANSPEKSIT: csv(speksit({ tyyppi: 'COMPAK', status, malli: 'INLINE', asemat: ratoja, maks: 25, layoutit })),
    'NEW_Joukkue': csv([['SIJA', 'JOUKKUE', 'NIMI', 'SARJA', 'TULOS'], ['1', 'Perf Seura', ampujat[0].nimi, 'Y', String(ampujat[0].tulos)]]),
    Ilmoittautuneet: csv([['NRO', 'NIMI', 'SARJA', 'SEURA'], ...ampujat.map((a) => [String(a.i + 1), a.nimi, a.sarja, a.seura])]),
    // Kolme saraketta radalle: aika, ampujanumero, nimi (contract: Aikataulu*, Compak).
    Aikataulu: csv([
      [`Aikataulu | Perf Compak`, TANAAN],
      layoutit.flatMap((l) => [l.toUpperCase(), '', '']),
      ...Array.from({ length: Math.ceil(ampujia / ratoja) }, (_, r) => {
        const min = 8 * 60 + r * 4;
        const aika = `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
        return layoutit.flatMap((_, l) => { const a = ampujat[(r * ratoja + l) % ampujia]; return [aika, String(a.i + 1), a.nimi]; });
      })
    ]),
    MOBIILI_LAITTEET: csv([
      ['RATA', 'LAITE', 'SUKUPOLVI', 'LINJA', 'LINJA PÄIVITETTY', 'TÄYDENNYKSET', 'PIN-VIRHEET', 'X', 'Y', 'PAPERILLA'],
      ...layoutit.map((_, r) => [String(r + 1), `laite-${r + 1}`, '1', '', '13.6.2026 klo 09.58.00', '', '', '', '', ''])
    ])
  };
  layoutit.forEach((_, r) => {
    valilehdet[`MOBIILI Rata ${r + 1}`] = csv([
      ['NRO', 'NIMI', 'TULOS', 'PÄIVITETTY', ...Array.from({ length: 25 }, (_, k) => String(k + 1))],
      ...ampujat.filter((a) => r <= a.i % ratoja).map((a) => [String(a.i + 1), a.nimi, r < a.i % ratoja ? a.radat[r] : '', '13.6.2026 klo 09.40.00',
        ...Array.from({ length: 25 }, (_, k) => (r < a.i % ratoja || k < 12 ? (osuu(a.i, r * 25 + k) ? 'X' : 'O') : ''))])
    ]);
  });
  return valilehdet;
}

const sheetId = (tunnus) => `perf${tunnus}`.padEnd(44, '0');

// Kisat: id rekisterissä → { rivi, valilehdet }. Etusivun lista on täysikokoinen (vanhat kisat jakavat saman datan).
export function luoAineisto() {
  const kisat = new Map();
  const lisaa = (id, nimiTeksti, alku, loppu, valilehdet, tyyppi = '') => {
    kisat.set(id, { id, sheetId: sheetId(id), rivi: [id, nimiTeksti, alku, loppu, sheetId(id), '', '', tyyppi, ''], valilehdet });
  };
  const sporting = ryhmakisa({ ampujia: 180, layoutit: ['Kettu', 'Hirvi', 'Karhu', 'Ilves', 'Susi', 'Ahma', 'Majava', 'Saukko'], asemiaLayoutilla: 3, maks: 8, status: 'RUNNING', kesken: true });
  lisaa('S1', 'Perf Sporting (käynnissä)', TANAAN, iso(KELLO + PAIVA), sporting);
  lisaa('C1', 'Perf Compak (käynnissä)', TANAAN, TANAAN, compakkisa({ ampujia: 120, ratoja: 6, status: 'RUNNING' }));
  const paattynyt = ryhmakisa({ ampujia: 180, layoutit: ['Kettu', 'Hirvi', 'Karhu', 'Ilves', 'Susi', 'Ahma', 'Majava', 'Saukko'], asemiaLayoutilla: 3, maks: 8, status: '', kesken: false });
  lisaa('P1', 'Perf Sporting (päättynyt)', iso(KELLO - 30 * PAIVA), iso(KELLO - 29 * PAIVA), paattynyt);
  lisaa('T1', 'Perf Compak (tulossa)', iso(KELLO + 14 * PAIVA), iso(KELLO + 14 * PAIVA), compakkisa({ ampujia: 40, ratoja: 4, status: '' }));
  for (let n = 0; n < 60; n++) {
    lisaa(`V${n + 1}`, `Perf vanha kisa ${n + 1}`, iso(KELLO - (40 + n * 6) * PAIVA), iso(KELLO - (40 + n * 6) * PAIVA), paattynyt);
  }
  const rekisteri = csv([['ID', 'Nimi', 'Alku', 'Loppu', 'Sheet', 'Joukkue', 'Piilotettu', 'Tyyppi', 'Paikka'], ...[...kisat.values()].map((k) => k.rivi)]);
  const bySheet = new Map([...kisat.values()].map((k) => [k.sheetId, k]));
  return { rekisteri, kisat, bySheet };
}
