// Keksityt kilpailut tulosteiden kehitykseen (?demo=compak | sporting | fitasc | esp), kunnes Neon-rajapinta on
// valmis. Muoto on malli.js:n tulostedata. Ei oikeita henkilöitä: nimet yhdistellään listoista.
import { kuvaPohja, slidesPohjaksi } from './pohja.js';

const ETUNIMET = ['Aino', 'Eero', 'Helmi', 'Ilkka', 'Juha', 'Kaisa', 'Lauri', 'Mikko', 'Noora', 'Olli', 'Pekka',
  'Riikka', 'Sami', 'Tiina', 'Ville', 'Anni', 'Jari', 'Leena', 'Markus', 'Satu'];
const SUKUNIMET = ['Virtanen', 'Korhonen', 'Mäkinen', 'Nieminen', 'Hämäläinen', 'Laine', 'Heikkinen', 'Koskinen',
  'Järvinen', 'Lehtonen', 'Saarinen', 'Salminen', 'Heinonen', 'Niemi', 'Kinnunen', 'Turunen', 'Salo', 'Mustonen'];
const SEURAT = ['Esimerkin Ampujat', 'Kuvitteelliset Haulikot', 'Testiseuran Metsästäjät', 'Malliseura', ''];
const SARJAT = ['Y', 'Y', 'Y', 'Y56', 'Y66', 'N', 'Y20', 'Y73'];

function osallistujat(maara, ryhmaKoko) {
  return Array.from({ length: maara }, (_, i) => ({
    id: `demo-${i + 1}`,
    nro: i + 1,
    nimi: `${SUKUNIMET[(i * 7) % SUKUNIMET.length]} ${ETUNIMET[(i * 3) % ETUNIMET.length]}`,
    sarja: SARJAT[i % SARJAT.length],
    seura: SEURAT[i % SEURAT.length],
    ryhma: ryhmaKoko ? Math.floor(i / ryhmaKoko) + 1 : null,
    aloitusasema: null,
    peruttu: i === 4
  }));
}

// Kuvitteelliset logot (SVG), jotta numerolapun logopaikat näkyvät demossa.
const demoLogo = (teksti_, leveys, korkeus, vari) => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${leveys}" height="${korkeus}" viewBox="0 0 ${leveys} ${korkeus}">`
  + `<rect x="2" y="2" width="${leveys - 4}" height="${korkeus - 4}" rx="8" fill="none" stroke="${vari}" stroke-width="4"/>`
  + `<text x="50%" y="55%" font-family="Arial" font-weight="700" font-size="${Math.round(korkeus / 3)}" fill="${vari}" `
  + `text-anchor="middle" dominant-baseline="middle">${teksti_}</text></svg>`)}`;
const DEMO_LOGOT = [
  demoLogo('SEURA', 200, 200, '#1e3a5f'), demoLogo('Sponsori A', 300, 160, '#555'),
  demoLogo('Sponsori B', 400, 100, '#555'), demoLogo('Sponsori C', 280, 160, '#555')
];

const aika = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

function tulokset(osallistujat_) {
  const ampujat = osallistujat_.filter((o) => !o.peruttu).map((o, i) => ({
    nimi: o.nimi, seura: o.seura, sarja: o.sarja, tulos: 100 - ((i * 13) % 37), ratko1: '', ratko2: ''
  }));
  const sijoita = (lista) => lista
    .slice()
    .sort((a, b) => b.tulos - a.tulos)
    .map((a, i, kaikki) => ({ ...a, sija: i > 0 && kaikki[i - 1].tulos === a.tulos ? null : i + 1 }))
    .map((a, i, kaikki) => {
      if (a.sija) return a;
      let k = i;
      while (k > 0 && !kaikki[k].sija) k--;
      return { ...a, sija: kaikki[k].sija };
    });
  const sarjanimet = [...new Set(ampujat.map((a) => a.sarja))].filter((s) => s !== 'Y');
  return {
    sarjat: [{ nimi: 'Y', ampujat: sijoita(ampujat) }, ...sarjanimet.map((s) => ({ nimi: s, ampujat: sijoita(ampujat.filter((a) => a.sarja === s)) }))],
    joukkueet: [{
      sarja: 'Y',
      joukkueet: [
        { sija: 1, nimi: 'Esimerkin Ampujat 1', tulos: 291, jasenet: ampujat.slice(0, 3).map((a) => a.nimi) },
        { sija: 2, nimi: 'Malliseura', tulos: 284, jasenet: ampujat.slice(3, 6).map((a) => a.nimi) },
        { sija: 3, nimi: 'Kuvitteelliset Haulikot', tulos: 280, jasenet: ampujat.slice(6, 9).map((a) => a.nimi) }
      ]
    }],
    highGun: []
  };
}

function compak() {
  const o = osallistujat(70, null);
  const radat = [1, 2, 3, 4].map((nro) => ({ nro, nimi: `Rata ${nro}`, paiva: '2027-05-15', ohjelma: ['SSSD', 'SDD', 'SSSSS', 'SSSD'][nro - 1], asemat: [] }));
  const aikataulu = {};
  radat.forEach((rata, ri) => {
    const jono = [];
    const kierretty = o.slice(ri * 12).concat(o.slice(0, ri * 12));
    kierretty.forEach((a, i) => {
      if (i === 30) jono.push({ tauko: true, aika: aika(9 * 60 + 30 * 5), teksti: 'TAUKO' });
      jono.push({ aika: aika(9 * 60 + Math.floor(i / 6) * 25), nro: a.nro, nimi: a.nimi, peruttu: a.peruttu, tuomari: i % 6 === 0 });
    });
    aikataulu[rata.nro] = jono;
  });
  return {
    kisa: { id: 'demo-compak', nimi: 'Demo Compak', paikka: 'Esimerkkilä', paivat: ['2027-05-15'], tyyppi: 'COMPAK', tila: 'TULOSSA', jarjestaja: 'Malliseura', logot: DEMO_LOGOT },
    radat, osallistujat: o, aikataulu, ryhmaAikataulu: [],
    asetukset: { tyhjanSymboli: '//', eiTuomaroivatSarjat: ['Y73', 'Y20'], bibTuomaroivat: true, korostukset: { eiTuomaroivat: ['Y73', 'Y20'], seurat: ['Malliseura'] } },
    tulokset: tulokset(o)
  };
}

function ryhmaKisa({ tyyppi, nimi, radat, ryhmaKoko, maara, paivat }) {
  const o = osallistujat(maara, ryhmaKoko);
  const ryhmia = Math.ceil(maara / ryhmaKoko);
  const ryhmaAikataulu = [];
  for (let r = 1; r <= ryhmia; r++) {
    const paivanRadat = (paiva) => radat.filter((rata) => rata.paiva === paiva);
    paivat.forEach((paiva) => {
      const lista = paivanRadat(paiva);
      lista.forEach((rata, k) => {
        const vuoro = (k + r - 1) % lista.length;
        ryhmaAikataulu.push({ ryhma: r, rata: rata.nro, paiva, aika: aika(8 * 60 + vuoro * 60 + (r - 1) * 20), asema: 1 });
      });
    });
  }
  return {
    kisa: { id: `demo-${tyyppi.toLowerCase()}`, nimi, paikka: 'Esimerkkilä', paivat, tyyppi, tila: 'TULOSSA', jarjestaja: 'Malliseura', logot: DEMO_LOGOT },
    radat, osallistujat: o, aikataulu: {}, ryhmaAikataulu,
    asetukset: { tyhjanSymboli: '//', eiTuomaroivatSarjat: ['Y73'], bibTuomaroivat: true },
    tulokset: tulokset(o)
  };
}

const asemat = (kiekot) => kiekot.map((k, i) => ({ nro: i + 1, kiekot: k }));

function sporting() {
  return ryhmaKisa({
    tyyppi: 'SPORTING', nimi: 'Demo Sporting 2027', ryhmaKoko: 6, maara: 36, paivat: ['2027-06-12'],
    radat: [
      { nro: 1, nimi: 'Layout A', paiva: '2027-06-12', asemat: asemat([8, 6, 8, 6, 8, 6, 8, 6, 8, 6, 6, 4, 6]) },
      { nro: 2, nimi: 'Layout B', paiva: '2027-06-12', asemat: asemat([10, 8, 6, 8, 6, 8, 6, 8, 6, 6, 4, 4]) }
    ]
  });
}

function fitasc() {
  const ohjelma = ['4S+2D', '3S+1D', '2S+2D', '3S+2D', '2S+1D'];
  return ryhmaKisa({
    tyyppi: 'FITASC', nimi: 'Demo FITASC 2027', ryhmaKoko: 6, maara: 30, paivat: ['2027-07-03', '2027-07-04'],
    radat: [1, 2, 3, 4].map((nro) => ({
      nro, nimi: `Parcours ${nro}`, paiva: nro <= 2 ? '2027-07-03' : '2027-07-04',
      asemat: ohjelma.map((o, i) => ({ nro: i + 1, ohjelma: o }))
    }))
  });
}

function esp() {
  return ryhmaKisa({
    tyyppi: 'ESP', nimi: 'Demo ESP 2027', ryhmaKoko: 6, maara: 26, paivat: ['2027-08-07', '2027-08-08'],
    radat: [1, 2, 3, 4].map((nro) => ({
      nro, nimi: `Layout ${nro}`, paiva: nro <= 2 ? '2027-08-07' : '2027-08-08',
      asemat: asemat(nro % 2 ? [10, 8, 8, 8, 8, 8] : [8, 8, 10, 8, 8, 8]).map((a) => ({ ...a, nro: a.nro + (nro - 1) * 6 }))
    }))
  });
}

const DEMOT = { compak, sporting, fitasc, esp };
export const DEMO_NIMET = Object.keys(DEMOT);

export function demoData(nimi) {
  const luo = DEMOT[String(nimi || '').toLowerCase()] || compak;
  return luo();
}

// ---------- numerolappupohjat (demo: ei tallenneta) ----------

const svgBase64 = (svg) => `data:image/svg+xml;base64,${btoa(String.fromCharCode(...new TextEncoder().encode(svg)))}`;
const EMU = 36000;
const pt = (n) => ({ magnitude: n, unit: 'PT' });
const emu = (mm) => ({ magnitude: mm * EMU, unit: 'EMU' });
const sijainti = (x, y) => ({ scaleX: 1, scaleY: 1, translateX: x * EMU, translateY: y * EMU, unit: 'EMU' });
const ajo = (teksti_, tyyli) => [{ paragraphMarker: { style: { alignment: 'CENTER' } } }, { textRun: { content: `${teksti_}\n`, style: tyyli } }];
const musta = { opaqueColor: { rgbColor: {} } };

// Slides API:n presentations.get-muotoinen esitys, kuten NoSA:n ESP 200k -lappu (A4 vaaka).
export const DEMO_SLIDES_ESITYS = {
  title: 'Demo: Slides-numerolappu',
  pageSize: { width: emu(297), height: emu(210) },
  slides: [{
    objectId: 'dia1',
    pageElements: [
      { objectId: 'logo', size: { width: emu(41), height: emu(41) }, transform: sijainti(17, 22), image: { contentUrl: svgBase64(
        '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><circle cx="100" cy="100" r="94" fill="none" stroke="#1e3a5f" stroke-width="10"/>'
        + '<text x="100" y="115" font-family="Arial" font-weight="700" font-size="48" fill="#1e3a5f" text-anchor="middle">SEURA</text></svg>') } },
      { objectId: 'otsikko', size: { width: emu(173), height: emu(14) }, transform: sijainti(62, 20), shape: { shapeType: 'TEXT_BOX', text: { textElements:
        ajo('{{Kilpailu}}', { fontFamily: 'Impact', fontSize: pt(24), foregroundColor: musta }) } } },
      { objectId: 'keski', size: { width: emu(217), height: emu(120) }, transform: sijainti(40, 37), shape: { shapeType: 'TEXT_BOX', text: { textElements: [
        ...ajo('{{X}}', { fontFamily: 'Open Sans', bold: true, fontSize: pt(170), foregroundColor: musta }),
        ...ajo('{{Etunimi}} {{Sukunimi}}', { fontFamily: 'Open Sans', fontSize: pt(30) }),
        ...ajo('{{Seura}}', { fontFamily: 'Open Sans', fontSize: pt(30) }),
        ...ajo('{{Sarja}}', { fontFamily: 'Open Sans', fontSize: pt(30) })
      ] } } },
      { objectId: 'palkki', description: 'RED_BAR', size: { width: emu(297), height: emu(14) }, transform: sijainti(0, 196),
        shape: { shapeType: 'RECTANGLE', shapeProperties: { shapeBackgroundFill: { solidFill: { color: { rgbColor: { red: 0.8 } } } } } } },
      { objectId: 'viiva', size: { width: emu(273), height: emu(0) }, transform: sijainti(12, 160), line: { lineCategory: 'STRAIGHT',
        lineProperties: { weight: pt(1), lineFill: { solidFill: { color: { rgbColor: { red: 0.6, green: 0.6, blue: 0.6 } } } } } } }
    ]
  }]
};

const KUVAPOHJAN_TAUSTA = svgBase64('<svg xmlns="http://www.w3.org/2000/svg" width="2970" height="2100" viewBox="0 0 297 210">'
  + '<rect width="297" height="210" fill="#fff"/><rect x="0" y="0" width="297" height="26" fill="#0f4c81"/>'
  + '<text x="148.5" y="18" font-family="Arial" font-weight="700" font-size="13" fill="#fff" text-anchor="middle">MALLISEURAN KEVÄTKISA 2027</text>'
  + '<rect x="6" y="32" width="285" height="172" rx="6" fill="none" stroke="#0f4c81" stroke-width="1.5"/>'
  + '<text x="148.5" y="200" font-family="Arial" font-size="7" fill="#555" text-anchor="middle">Sponsori A · Sponsori B · Sponsori C</text></svg>');

export const DEMO_POHJAT = [
  { id: 'demo-slides', kilpailu_id: 'demo', nimi: 'Demo: Slides-lappu', lahde: 'SLIDES' },
  { id: 'demo-kuva', kilpailu_id: 'demo', nimi: 'Demo: kuvapohja (Canva tms.)', lahde: 'KUVA' }
];

export async function demoPohja(id) {
  if (id === 'demo-kuva') return kuvaPohja({ src: KUVAPOHJAN_TAUSTA });
  const { pohja } = slidesPohjaksi(DEMO_SLIDES_ESITYS);
  for (const e of pohja.elementit) if (e.lahde) { e.src = e.lahde; delete e.lahde; }
  return pohja;
}
