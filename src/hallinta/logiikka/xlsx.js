// src/hallinta/logiikka/xlsx.js
// Pieni Excel-kirjoitin (Office Open XML, .xlsx) kisan vientiin: välilehdet, lihavoitu otsikkorivi, jäädytetty
// otsikko, suodatin, sarakeleveydet ja kaavat laskettuine arvoineen. Ei riippuvuuksia, joten hallinnan paketti
// ei kasva: tiedosto ladataan vasta, kun vientiä pyydetään (dynaaminen import). Avautuu Excelissä, Google Sheetsissä
// ja LibreOfficessa.
//
// Solu: teksti, luku, totuusarvo, null/undefined/'' (tyhjä) tai { kaava: 'SUM(B2:D2)', arvo: 75 }.

const XML_ALKU = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// XML ei salli ohjausmerkkejä (paitsi tab, rivinvaihto); ne poistetaan ennen escapea.
// eslint-disable-next-line no-control-regex
const OHJAUSMERKIT = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
const xml = (s) => String(s).replace(OHJAUSMERKIT, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 0 → A, 25 → Z, 26 → AA. */
export function sarakeKirjain(i) {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Excelin välilehden nimi: enintään 31 merkkiä, ei merkkejä []:*?/\ eikä heittomerkkiä alussa tai lopussa. */
export function valilehdenNimi(nimi, kaytetyt = new Set()) {
  let perus = String(nimi || 'Taulukko').replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Taulukko';
  let tulos = perus;
  for (let n = 2; kaytetyt.has(tulos.toLowerCase()); n++) tulos = `${perus.slice(0, 31 - String(n).length - 1)} ${n}`;
  kaytetyt.add(tulos.toLowerCase());
  return tulos;
}

function solu(arvo, ref, tyyli) {
  const s = tyyli ? ` s="${tyyli}"` : '';
  if (arvo === null || arvo === undefined || arvo === '') return tyyli ? `<c r="${ref}"${s}/>` : '';
  if (typeof arvo === 'object' && 'kaava' in arvo) {
    const v = arvo.arvo;
    const f = `<f>${xml(String(arvo.kaava).replace(/^=/, ''))}</f>`;
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${s}>${f}<v>${v}</v></c>`;
    if (v === null || v === undefined || v === '') return `<c r="${ref}"${s}>${f}</c>`;
    return `<c r="${ref}"${s} t="str">${f}<v>${xml(v)}</v></c>`;
  }
  if (typeof arvo === 'number') return Number.isFinite(arvo) ? `<c r="${ref}"${s}><v>${arvo}</v></c>` : '';
  if (typeof arvo === 'boolean') return `<c r="${ref}"${s} t="b"><v>${arvo ? 1 : 0}</v></c>`;
  const teksti = String(arvo);
  const tila = /^\s|\s$|\n/.test(teksti) ? ' xml:space="preserve"' : '';
  return `<c r="${ref}"${s} t="inlineStr"><is><t${tila}>${xml(teksti)}</t></is></c>`;
}

function leveys(arvo) {
  if (arvo === null || arvo === undefined) return 0;
  if (typeof arvo === 'object' && 'kaava' in arvo) return String(arvo.arvo ?? '').length;
  return Math.max(...String(arvo).split('\n').map((r) => r.length));
}

/**
 * Välilehden XML. `otsikot` = ensimmäinen rivi (lihavoitu, jäädytetty, suodatin), `rivit` = taulukko soluja.
 * `leveydet` = merkkimäärät sarakkeittain (muuten sisällöstä, 6–50).
 */
export function valilehtiXml({ otsikot = [], rivit = [], leveydet, suodatin = true }) {
  const kaikki = otsikot.length ? [otsikot, ...rivit] : rivit;
  const sarakkeita = Math.max(0, ...kaikki.map((r) => r.length));
  const cols = [];
  for (let i = 0; i < sarakkeita; i++) {
    const w = leveydet?.[i] ?? Math.min(50, Math.max(6, ...kaikki.slice(0, 500).map((r) => leveys(r[i]) + 2)));
    cols.push(`<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`);
  }
  const rivitXml = kaikki.map((r, ri) => {
    const tyyli = otsikot.length && ri === 0 ? 1 : 0;
    const solut = r.map((a, ci) => solu(a, `${sarakeKirjain(ci)}${ri + 1}`, tyyli)).join('');
    return `<row r="${ri + 1}">${solut}</row>`;
  }).join('');
  const jaadytys = otsikot.length
    ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
  const alue = otsikot.length && suodatin && sarakkeita ? `<autoFilter ref="A1:${sarakeKirjain(sarakkeita - 1)}${kaikki.length}"/>` : '';
  return `${XML_ALKU}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    + jaadytys
    + '<sheetFormatPr defaultRowHeight="15"/>'
    + (cols.length ? `<cols>${cols.join('')}</cols>` : '')
    + `<sheetData>${rivitXml}</sheetData>${alue}</worksheet>`;
}

const TYYLIT = `${XML_ALKU}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
  + '<fill><patternFill patternType="solid"><fgColor rgb="FFDCE6F1"/><bgColor indexed="64"/></patternFill></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
  + '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

/**
 * Työkirjan tiedostot: [{ nimi: polku zipissä, sisalto: teksti }].
 * `valilehdet` = [{ nimi, otsikot, rivit, leveydet? }]; nimet siistitään Excelin sääntöihin.
 */
export function tyokirjanTiedostot(valilehdet) {
  const kaytetyt = new Set();
  const lehdet = valilehdet.map((v, i) => ({ ...v, nimi: valilehdenNimi(v.nimi, kaytetyt), n: i + 1 }));
  const tyyppi = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return [
    {
      nimi: '[Content_Types].xml',
      sisalto: `${XML_ALKU}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
        + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        + '<Default Extension="xml" ContentType="application/xml"/>'
        + `<Override PartName="/xl/workbook.xml" ContentType="${tyyppi}.sheet.main+xml"/>`
        + `<Override PartName="/xl/styles.xml" ContentType="${tyyppi}.styles+xml"/>`
        + lehdet.map((l) => `<Override PartName="/xl/worksheets/sheet${l.n}.xml" ContentType="${tyyppi}.worksheet+xml"/>`).join('')
        + '</Types>'
    },
    {
      nimi: '_rels/.rels',
      sisalto: `${XML_ALKU}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        + '</Relationships>'
    },
    {
      nimi: 'xl/workbook.xml',
      sisalto: `${XML_ALKU}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
        + `<sheets>${lehdet.map((l) => `<sheet name="${xml(l.nimi)}" sheetId="${l.n}" r:id="rId${l.n}"/>`).join('')}</sheets>`
        // Suodattimen alue on Excelin piilotettu nimi; ilman sitä Excel korjaa tiedoston avatessa.
        + (lehdet.some((l) => l.otsikot?.length && l.suodatin !== false)
          ? `<definedNames>${lehdet.filter((l) => l.otsikot?.length && l.suodatin !== false).map((l) => {
            const s = Math.max(l.otsikot.length, ...(l.rivit || []).map((r) => r.length));
            return `<definedName name="_xlnm._FilterDatabase" localSheetId="${l.n - 1}" hidden="1">'${xml(l.nimi.replace(/'/g, "''"))}'!$A$1:$${sarakeKirjain(s - 1)}$${(l.rivit || []).length + 1}</definedName>`;
          }).join('')}</definedNames>`
          : '')
        // Kaavat lasketaan avattaessa uudelleen (arvot ovat valmiina, mutta käyttäjän muutokset päivittyvät).
        + '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>'
    },
    {
      nimi: 'xl/_rels/workbook.xml.rels',
      sisalto: `${XML_ALKU}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
        + lehdet.map((l) => `<Relationship Id="rId${l.n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${l.n}.xml"/>`).join('')
        + `<Relationship Id="rId${lehdet.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
        + '</Relationships>'
    },
    { nimi: 'xl/styles.xml', sisalto: TYYLIT },
    ...lehdet.map((l) => ({ nimi: `xl/worksheets/sheet${l.n}.xml`, sisalto: valilehtiXml(l) }))
  ];
}

// --- ZIP (PKZIP 2.0: tallennus tai deflate, ei salausta) ---

let crcTaulu;
export function crc32(tavut) {
  if (!crcTaulu) {
    crcTaulu = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      crcTaulu[n] = c >>> 0;
    }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < tavut.length; i++) c = crcTaulu[(c ^ tavut[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

async function pakkaa(tavut) {
  if (typeof CompressionStream !== 'function') return null;
  try {
    const virta = new Blob([tavut]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(virta).arrayBuffer());
  } catch {
    return null; // Selain ilman deflate-raw-tukea: tallennetaan pakkaamatta.
  }
}

/** ZIP-tiedosto tiedostoista [{ nimi, sisalto: teksti | Uint8Array }]. Palauttaa Uint8Array. */
export async function zip(tiedostot, { pakkaus = true } = {}) {
  const enc = new TextEncoder();
  const osat = [];
  const keskus = [];
  let siirtyma = 0;
  // DOS-aika: kiinteä 1.1.2000, jotta sama sisältö tuottaa saman tiedoston.
  const aika = 0;
  const paiva = ((2000 - 1980) << 9) | (1 << 5) | 1;
  for (const t of tiedostot) {
    const nimi = enc.encode(t.nimi);
    const data = typeof t.sisalto === 'string' ? enc.encode(t.sisalto) : t.sisalto;
    const crc = crc32(data);
    const pakattu = pakkaus ? await pakkaa(data) : null;
    const tapa = pakattu && pakattu.length < data.length ? 8 : 0;
    const sisalto = tapa === 8 ? pakattu : data;
    const paikallinen = new DataView(new ArrayBuffer(30));
    paikallinen.setUint32(0, 0x04034b50, true);
    paikallinen.setUint16(4, 20, true);
    paikallinen.setUint16(6, 0x0800, true); // UTF-8-nimet
    paikallinen.setUint16(8, tapa, true);
    paikallinen.setUint16(10, aika, true);
    paikallinen.setUint16(12, paiva, true);
    paikallinen.setUint32(14, crc, true);
    paikallinen.setUint32(18, sisalto.length, true);
    paikallinen.setUint32(22, data.length, true);
    paikallinen.setUint16(26, nimi.length, true);
    paikallinen.setUint16(28, 0, true);
    osat.push(new Uint8Array(paikallinen.buffer), nimi, sisalto);

    const k = new DataView(new ArrayBuffer(46));
    k.setUint32(0, 0x02014b50, true);
    k.setUint16(4, 20, true);
    k.setUint16(6, 20, true);
    k.setUint16(8, 0x0800, true);
    k.setUint16(10, tapa, true);
    k.setUint16(12, aika, true);
    k.setUint16(14, paiva, true);
    k.setUint32(16, crc, true);
    k.setUint32(20, sisalto.length, true);
    k.setUint32(24, data.length, true);
    k.setUint16(28, nimi.length, true);
    k.setUint32(42, siirtyma, true);
    keskus.push(new Uint8Array(k.buffer), nimi);
    siirtyma += 30 + nimi.length + sisalto.length;
  }
  const keskuksenKoko = keskus.reduce((s, o) => s + o.length, 0);
  const loppu = new DataView(new ArrayBuffer(22));
  loppu.setUint32(0, 0x06054b50, true);
  loppu.setUint16(8, tiedostot.length, true);
  loppu.setUint16(10, tiedostot.length, true);
  loppu.setUint32(12, keskuksenKoko, true);
  loppu.setUint32(16, siirtyma, true);
  const kaikki = [...osat, ...keskus, new Uint8Array(loppu.buffer)];
  const tulos = new Uint8Array(kaikki.reduce((s, o) => s + o.length, 0));
  let i = 0;
  for (const o of kaikki) { tulos.set(o, i); i += o.length; }
  return tulos;
}

/** Valmis .xlsx-tiedosto välilehdistä (Uint8Array). */
export function luoXlsx(valilehdet, asetukset) {
  return zip(tyokirjanTiedostot(valilehdet), asetukset);
}

export const XLSX_TYYPPI = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
