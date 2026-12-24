// Numerolappujen tallennetut pohjat (taulu tulostepohja, db/migraatiot/004_tulostepohjat.sql). Pohja on JSON, joka
// piirretään sellaisenaan (Pohja.jsx), joten tulostus ei tarvitse alkuperäistä tiedostoa:
//   { versio: 1, leveysMm, korkeusMm, taustaVari, elementit: [...] }
//   kuva:  { tyyppi: 'kuva', x, y, w, h, kierto, src }                         (src = data:image/…;base64)
//   muoto: { tyyppi: 'muoto', x, y, w, h, kierto, muoto, tayte, reuna, rooli, teksti }
//          muoto: suorakulmio | pyorea | ellipsi | ei (vain teksti); rooli 'punainenPalkki' = Slidesin RED_BAR
//          teksti: { pystyTasaus: ylos|keski|alas, sisennys: { v, o, y, a } (mm), kappaleet: [{ tasaus, rivivali,
//                    ennenPt, jalkeenPt, tyhjaPt (tyhjän rivin koko), osat: [{ teksti, fontti, paksuus, kokoPt, lihava, kursiivi, alleviivattu, vari }] }] }
//   viiva: { tyyppi: 'viiva', x1, y1, x2, y2, vari, leveysMm }
// Mitat millimetreinä sivun vasemmasta yläkulmasta, kierto asteina keskipisteen ympäri.
// Lähteet: Google Slides (slidesPohjaksi: ScoringLibin BibModule-pohja, paikkamerkit {{X}}, {{Etunimi}} {{Sukunimi}},
// {{Sarja}}, {{Seura}} ja RED_BAR-muoto) tai kuva mistä tahansa palvelusta (Canva ym., kuvaPohja: taustakuva ja tekstikentät).

export const POHJAN_VERSIO = 1;
const EMU_MM = 36000;
const PT_MM = 25.4 / 72;
const MAKS_ELEMENTTEJA = 300;
const MAKS_TEKSTI = 2000;
export const MAKS_POHJA_TAVUA = 3_500_000;

// ---------- paikkamerkit ----------

// BibModule korvaa '{{Etunimi}} {{Sukunimi}}' koko nimellä; yksinään Etunimi = ensimmäinen sana, Sukunimi = loput.
export const PAIKKAMERKIT = ['X', 'Nimi', 'Etunimi', 'Sukunimi', 'Sarja', 'Seura', 'Kilpailu'];
const PAIKKAMERKKI = /\{\{\s*([A-Za-zÄÖÅäöå]+)\s*\}\}/g;

export function paikkamerkkienArvot(lappu, otsikko = '') {
  const nimi = String(lappu?.nimi || '').trim();
  const [etunimi = '', ...loput] = nimi.split(/\s+/);
  return {
    x: String(lappu?.nro ?? ''), nro: String(lappu?.nro ?? ''), numero: String(lappu?.nro ?? ''),
    nimi, etunimi, sukunimi: loput.join(' '), sarja: lappu?.sarja || '', seura: lappu?.seura || '', kilpailu: otsikko || ''
  };
}

export function taytaPaikkamerkit(teksti, arvot) {
  return String(teksti)
    .replace(/\{\{\s*Etunimi\s*\}\}\s*\{\{\s*Sukunimi\s*\}\}/gi, () => arvot.nimi)
    .replace(PAIKKAMERKKI, (koko, nimi) => {
      const avain = nimi.toLowerCase();
      return avain in arvot ? arvot[avain] : koko;
    });
}

export function pohjanPaikkamerkit(pohja) {
  const loydetyt = new Set();
  for (const e of pohja?.elementit || []) {
    for (const k of e.teksti?.kappaleet || []) {
      for (const o of k.osat) for (const m of o.teksti.matchAll(PAIKKAMERKKI)) loydetyt.add(m[1]);
    }
  }
  return [...loydetyt];
}

// ---------- tarkistus (palvelin ennen tallennusta, selain ennen piirtoa) ----------

const VARI = /^#[0-9a-f]{6}$/i;
const FONTTI = /^[\p{L}\p{N} _-]{1,60}$/u;
const KUVA = /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/]+=*$/;

function luku(arvo, nimi, min, max) {
  const n = Number(arvo);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`pohja: ${nimi} ${arvo} ei ole välillä ${min}..${max}`);
  return Math.round(n * 1000) / 1000;
}
const vari = (arvo, nimi) => {
  if (arvo === null || arvo === undefined || arvo === '') return null;
  if (!VARI.test(String(arvo))) throw new Error(`pohja: ${nimi} ${arvo} ei ole väri #rrggbb`);
  return String(arvo).toLowerCase();
};
const valinta = (arvo, sallitut, oletus) => (sallitut.includes(arvo) ? arvo : oletus);

function tarkistaTeksti(t) {
  if (!t) return null;
  const kappaleet = (Array.isArray(t.kappaleet) ? t.kappaleet : []).slice(0, 50).map((k) => ({
    tasaus: valinta(k.tasaus, ['vasen', 'keski', 'oikea', 'tasattu'], 'vasen'),
    rivivali: luku(k.rivivali ?? 100, 'rivivali', 10, 1000),
    ennenPt: luku(k.ennenPt ?? 0, 'ennenPt', 0, 500),
    jalkeenPt: luku(k.jalkeenPt ?? 0, 'jalkeenPt', 0, 500),
    ...(k.tyhjaPt !== undefined && k.tyhjaPt !== null ? { tyhjaPt: luku(k.tyhjaPt, 'tyhjaPt', 1, 1000) } : {}),
    osat: (Array.isArray(k.osat) ? k.osat : []).slice(0, 50).map((o) => {
      const fontti = String(o.fontti || 'Arial');
      if (!FONTTI.test(fontti)) throw new Error(`pohja: fontti ${fontti}`);
      return {
        teksti: String(o.teksti ?? '').slice(0, MAKS_TEKSTI), fontti, paksuus: luku(o.paksuus ?? (o.lihava ? 700 : 400), 'paksuus', 100, 900),
        kokoPt: luku(o.kokoPt ?? 18, 'kokoPt', 1, 1000), lihava: Boolean(o.lihava), kursiivi: Boolean(o.kursiivi),
        alleviivattu: Boolean(o.alleviivattu), vari: vari(o.vari, 'tekstin väri') || '#000000'
      };
    })
  }));
  const s = t.sisennys || {};
  return {
    pystyTasaus: valinta(t.pystyTasaus, ['ylos', 'keski', 'alas'], 'ylos'),
    sisennys: { v: luku(s.v ?? 0, 'sisennys', 0, 200), o: luku(s.o ?? 0, 'sisennys', 0, 200), y: luku(s.y ?? 0, 'sisennys', 0, 200), a: luku(s.a ?? 0, 'sisennys', 0, 200) },
    kappaleet
  };
}

export function tarkistaPohja(pohja) {
  if (!pohja || typeof pohja !== 'object' || Array.isArray(pohja)) throw new Error('pohja: objekti vaaditaan');
  const elementit = Array.isArray(pohja.elementit) ? pohja.elementit : [];
  if (elementit.length > MAKS_ELEMENTTEJA) throw new Error(`pohja: enintään ${MAKS_ELEMENTTEJA} elementtiä`);
  const laatikko = (e) => ({
    x: luku(e.x, 'x', -2000, 2000), y: luku(e.y, 'y', -2000, 2000), w: luku(e.w, 'w', 0, 2000), h: luku(e.h, 'h', 0, 2000),
    kierto: luku(e.kierto ?? 0, 'kierto', -360, 360)
  });
  const tulos = {
    versio: POHJAN_VERSIO,
    leveysMm: luku(pohja.leveysMm, 'leveysMm', 20, 1500),
    korkeusMm: luku(pohja.korkeusMm, 'korkeusMm', 20, 1500),
    taustaVari: vari(pohja.taustaVari, 'taustaVari'),
    elementit: elementit.map((e) => {
      if (e?.tyyppi === 'kuva') {
        if (!KUVA.test(String(e.src || ''))) throw new Error('pohja: kuvan on oltava data:image-osoite (png, jpeg, gif, webp, svg)');
        return { tyyppi: 'kuva', ...laatikko(e), src: e.src };
      }
      if (e?.tyyppi === 'viiva') {
        return {
          tyyppi: 'viiva', x1: luku(e.x1, 'x1', -2000, 2000), y1: luku(e.y1, 'y1', -2000, 2000), x2: luku(e.x2, 'x2', -2000, 2000),
          y2: luku(e.y2, 'y2', -2000, 2000), vari: vari(e.vari, 'viivan väri') || '#000000', leveysMm: luku(e.leveysMm ?? 0.3, 'leveysMm', 0, 50)
        };
      }
      if (e?.tyyppi === 'muoto') {
        const reuna = e.reuna ? { vari: vari(e.reuna.vari, 'reunan väri') || '#000000', leveysMm: luku(e.reuna.leveysMm, 'reunan leveys', 0, 50) } : null;
        return {
          tyyppi: 'muoto', ...laatikko(e), muoto: valinta(e.muoto, ['suorakulmio', 'pyorea', 'ellipsi', 'ei'], 'ei'),
          tayte: vari(e.tayte, 'täyttö'), peitto: luku(e.peitto ?? 1, 'peitto', 0, 1), reuna,
          rooli: e.rooli === 'punainenPalkki' ? 'punainenPalkki' : null, teksti: tarkistaTeksti(e.teksti)
        };
      }
      throw new Error(`pohja: tuntematon elementti ${e?.tyyppi}`);
    })
  };
  const koko = JSON.stringify(tulos).length;
  if (koko > MAKS_POHJA_TAVUA) throw new Error(`pohja: ${Math.round(koko / 1e6 * 10) / 10} Mt, enintään ${MAKS_POHJA_TAVUA / 1e6} Mt (pienennä kuvia)`);
  return tulos;
}

// ---------- Google Slides ----------

// Slides-tiedoston id osoitteesta (https://docs.google.com/presentation/d/<id>/edit) tai sellaisenaan.
export function slidesId(osoite) {
  const t = String(osoite || '').trim();
  const m = t.match(/\/presentation\/d\/([A-Za-z0-9_-]{20,})/) || t.match(/^([A-Za-z0-9_-]{20,})$/);
  return m ? m[1] : null;
}

const mitta = (d) => {
  if (!d || d.magnitude === undefined) return 0;
  return d.unit === 'PT' ? d.magnitude * PT_MM : d.magnitude / EMU_MM;
};
const pisteet = (d) => {
  if (!d || d.magnitude === undefined) return null;
  return d.unit === 'EMU' ? d.magnitude / 12700 : d.magnitude;
};

// Affiinimuunnos [a b c d e f]: x' = a x + c y + e, y' = b x + d y + f (e, f millimetreinä).
function matriisi(t) {
  if (!t) return [1, 0, 0, 1, 0, 0];
  const yksikko = t.unit === 'PT' ? PT_MM : 1 / EMU_MM;
  return [t.scaleX ?? 1, t.shearY ?? 0, t.shearX ?? 0, t.scaleY ?? 1, (t.translateX ?? 0) * yksikko, (t.translateY ?? 0) * yksikko];
}
function yhdista(p, c) {
  return [
    p[0] * c[0] + p[2] * c[1], p[1] * c[0] + p[3] * c[1],
    p[0] * c[2] + p[2] * c[3], p[1] * c[2] + p[3] * c[3],
    p[0] * c[4] + p[2] * c[5] + p[4], p[1] * c[4] + p[3] * c[5] + p[5]
  ];
}
const pyorista = (n) => Math.round(n * 100) / 100;

function laatikko(m, w0, h0) {
  const [a, b, c, d, e, f] = m;
  const sx = Math.hypot(a, b);
  const sy = Math.hypot(c, d);
  const cx = a * w0 / 2 + c * h0 / 2 + e;
  const cy = b * w0 / 2 + d * h0 / 2 + f;
  const w = w0 * sx;
  const h = h0 * sy;
  return { x: pyorista(cx - w / 2), y: pyorista(cy - h / 2), w: pyorista(w), h: pyorista(h), kierto: pyorista(Math.atan2(b, a) * 180 / Math.PI) };
}

const heksa = (x) => Math.round(Math.max(0, Math.min(1, x || 0)) * 255).toString(16).padStart(2, '0');

function variSlidesista(vari, teema) {
  if (!vari) return null;
  if (vari.rgbColor) return `#${heksa(vari.rgbColor.red)}${heksa(vari.rgbColor.green)}${heksa(vari.rgbColor.blue)}`;
  if (vari.themeColor) return teema[vari.themeColor] || (vari.themeColor.startsWith('LIGHT') || vari.themeColor === 'BACKGROUND1' ? '#ffffff' : '#000000');
  return null;
}

function teemanVarit(...sivut) {
  const varit = {};
  for (const sivu of sivut) {
    for (const c of sivu?.pageProperties?.colorScheme?.colors || []) {
      if (!(c.type in varit)) varit[c.type] = variSlidesista(c.color, {});
    }
  }
  // Slidesin aliakset (TEXT1 = DARK1 jne.).
  for (const [alias, kohde] of [['TEXT1', 'DARK1'], ['BACKGROUND1', 'LIGHT1'], ['TEXT2', 'DARK2'], ['BACKGROUND2', 'LIGHT2']]) {
    if (!(alias in varit) && kohde in varit) varit[alias] = varit[kohde];
  }
  return varit;
}

const TASAUS = { START: 'vasen', CENTER: 'keski', END: 'oikea', JUSTIFIED: 'tasattu' };
const PYSTY = { TOP: 'ylos', MIDDLE: 'keski', BOTTOM: 'alas' };
const MUODOT = { TEXT_BOX: 'ei', RECTANGLE: 'suorakulmio', ROUND_RECTANGLE: 'pyorea', ELLIPSE: 'ellipsi' };

// Kappaleen paikkamerkki voi jakautua usealle tekstiajolle ({{ lihavoituna, X}} tavallisena): siirretään koko
// paikkamerkki ensimmäiseen ajoon, jotta korvaus löytää sen.
function yhdistaPaikkamerkit(osat) {
  const koko = osat.map((o) => o.teksti).join('');
  const rajat = [];
  let paikka = 0;
  for (const o of osat) { rajat.push([paikka, paikka + o.teksti.length]); paikka += o.teksti.length; }
  const tulos = osat.map((o) => ({ ...o, teksti: '' }));
  const merkit = [...koko.matchAll(/\{\{[^{}]*\}\}/g)].map((m) => [m.index, m.index + m[0].length]);
  for (let i = 0; i < koko.length; i++) {
    const merkki = merkit.find(([a, l]) => i >= a && i < l);
    const lahde = merkki ? merkki[0] : i;
    const indeksi = rajat.findIndex(([a, l]) => lahde >= a && lahde < l);
    tulos[indeksi].teksti += koko[i];
  }
  return tulos.filter((o) => o.teksti);
}

function tekstiSlidesista(shape, perittyTyyli, teema, varoitukset) {
  const elementit = shape?.text?.textElements || [];
  if (!elementit.some((e) => e.textRun?.content?.trim() || e.autoText)) return null;
  const skaala = shape.shapeProperties?.autofit?.fontScale || 1;
  const kappaleet = [];
  let kappale = null;
  const uusi = (tyyli = {}) => {
    kappale = {
      tasaus: TASAUS[tyyli.alignment] || 'vasen', rivivali: tyyli.lineSpacing || 100,
      ennenPt: pisteet(tyyli.spaceAbove) || 0, jalkeenPt: pisteet(tyyli.spaceBelow) || 0, osat: []
    };
    kappaleet.push(kappale);
  };
  for (const e of elementit) {
    if (e.paragraphMarker) { uusi(e.paragraphMarker.style); continue; }
    const ajo = e.textRun || e.autoText;
    if (!ajo) continue;
    if (!kappale) uusi();
    const s = { ...perittyTyyli, ...(ajo.style || {}) };
    const sisalto = String(ajo.content || '').replace(/\n$/, '').replace(/\v/g, '\n');
    // Tyhjä rivi: vain kappaleen loppumerkki; sen koko määrää rivin korkeuden.
    if (!sisalto) { kappale.tyhjaPt ??= pyorista((pisteet(s.fontSize) || 18) * skaala); continue; }
    const fontti = s.weightedFontFamily?.fontFamily || s.fontFamily || 'Arial';
    kappale.osat.push({
      teksti: sisalto, fontti: FONTTI.test(fontti) ? fontti : 'Arial',
      paksuus: s.weightedFontFamily?.weight || (s.bold ? 700 : 400),
      kokoPt: pyorista((pisteet(s.fontSize) || 18) * skaala), lihava: Boolean(s.bold), kursiivi: Boolean(s.italic),
      alleviivattu: Boolean(s.underline), vari: variSlidesista(s.foregroundColor?.opaqueColor, teema) || '#000000'
    });
    if (s.link) varoitukset.add('Tekstin linkit tulostuvat tavallisena tekstinä');
  }
  for (const k of kappaleet) k.osat = yhdistaPaikkamerkit(k.osat);
  return {
    pystyTasaus: PYSTY[shape.shapeProperties?.contentAlignment] || (shape.shapeType === 'TEXT_BOX' ? 'ylos' : 'keski'),
    // Slidesin oletussisennys: 0,1" sivuilla, 0,05" ylä- ja alareunassa.
    sisennys: { v: 2.54, o: 2.54, y: 1.27, a: 1.27 },
    // Tyhjät rivit säilyvät, jotta tekstin rivit pysyvät paikallaan.
    kappaleet
  };
}

function tayteSlidesista(fill, teema) {
  if (!fill || fill.propertyState === 'NOT_RENDERED' || !fill.solidFill) return { tayte: null, peitto: 1 };
  return { tayte: variSlidesista(fill.solidFill.color, teema), peitto: fill.solidFill.alpha ?? 1 };
}

// Esitys (Slides API presentations.get) pohjaksi. Kuvat jäävät osoitteiksi (lahde); upotaKuvat hakee ne.
// sivu: dian indeksi; oletus ensimmäinen dia, jossa on paikkamerkki (muuten ensimmäinen).
export function slidesPohjaksi(esitys, { sivu } = {}) {
  const diat = esitys?.slides || [];
  if (!diat.length) throw new Error('Esityksessä ei ole dioja');
  const onMerkki = (d) => JSON.stringify(d.pageElements || []).includes('{{');
  const indeksi = sivu !== undefined && sivu !== null && sivu !== '' ? Number(sivu) : Math.max(0, diat.findIndex(onMerkki));
  const dia = diat[indeksi];
  if (!dia) throw new Error(`Esityksessä ei ole diaa ${indeksi + 1}`);
  const sivut = [...(esitys.layouts || []), ...(esitys.masters || [])];
  const etsiSivu = (id) => sivut.find((s) => s.objectId === id);
  const asettelu = etsiSivu(dia.slideProperties?.layoutObjectId);
  const pohjadia = etsiSivu(dia.slideProperties?.masterObjectId || asettelu?.layoutProperties?.masterObjectId);
  const teema = teemanVarit(dia, asettelu, pohjadia);
  const varoitukset = new Set();

  // Paikkamerkkimuodon (placeholder) perityt tekstityylit asettelusta ja pohjadiasta.
  const kaikkiElementit = new Map();
  const keraa = (elementit) => {
    for (const e of elementit || []) {
      kaikkiElementit.set(e.objectId, e);
      keraa(e.elementGroup?.children);
    }
  };
  for (const s of sivut) keraa(s.pageElements);
  const perittyTyyli = (shape) => {
    const tyylit = [];
    let vanhempi = shape?.placeholder?.parentObjectId;
    for (let i = 0; vanhempi && i < 5; i++) {
      const e = kaikkiElementit.get(vanhempi);
      const ajo = e?.shape?.text?.textElements?.find((t) => t.textRun)?.textRun;
      if (ajo?.style) tyylit.unshift(ajo.style);
      vanhempi = e?.shape?.placeholder?.parentObjectId;
    }
    return Object.assign({}, ...tyylit);
  };

  const elementit = [];
  const tausta = (s) => s?.pageProperties?.pageBackgroundFill;
  const taustaTayte = [tausta(dia), tausta(asettelu), tausta(pohjadia)].find((t) => t && t.propertyState !== 'INHERIT');
  let taustaVari = null;
  if (taustaTayte?.propertyState !== 'NOT_RENDERED') {
    if (taustaTayte?.solidFill) taustaVari = variSlidesista(taustaTayte.solidFill.color, teema);
    const kuva = taustaTayte?.stretchedPictureFill?.contentUrl;
    if (kuva) elementit.push({ tyyppi: 'kuva', x: 0, y: 0, w: pyorista(mitta(esitys.pageSize?.width)), h: pyorista(mitta(esitys.pageSize?.height)), kierto: 0, lahde: kuva });
  }

  const kasittele = (e, vanhempi, peruspohja) => {
    const m = yhdista(vanhempi, matriisi(e.transform));
    if (e.elementGroup) { for (const lapsi of e.elementGroup.children || []) kasittele(lapsi, m, peruspohja); return; }
    const w0 = mitta(e.size?.width);
    const h0 = mitta(e.size?.height);
    const rooli = String(e.description || e.title || '').trim().toUpperCase() === 'RED_BAR' ? 'punainenPalkki' : null;
    if (e.image || e.sheetsChart) {
      const lahde = e.image?.contentUrl || e.sheetsChart?.contentUrl;
      if (!lahde) return;
      if (e.image?.imageProperties?.cropProperties && Object.values(e.image.imageProperties.cropProperties).some((v) => v)) {
        varoitukset.add('Kuvan rajaus ei siirry: rajaa kuva tiedostoon ennen tuontia');
      }
      elementit.push({ tyyppi: 'kuva', ...laatikko(m, w0, h0), lahde });
      return;
    }
    if (e.line) {
      const p = e.line.lineProperties || {};
      if (p.lineFill?.propertyState === 'NOT_RENDERED') return;
      const [a, b, c, d, tx, ty] = m;
      elementit.push({
        tyyppi: 'viiva', x1: pyorista(tx), y1: pyorista(ty), x2: pyorista(a * w0 + c * h0 + tx), y2: pyorista(b * w0 + d * h0 + ty),
        vari: variSlidesista(p.lineFill?.solidFill?.color, teema) || '#000000', leveysMm: pyorista(mitta(p.weight) || 0.26)
      });
      if (e.line.lineCategory && e.line.lineCategory !== 'STRAIGHT') varoitukset.add('Kaarevat ja kulmikkaat viivat piirretään suorina');
      return;
    }
    if (e.shape) {
      // Asettelun ja pohjadian paikkamerkkilaatikot eivät näy diassa.
      if (peruspohja && e.shape.placeholder) return;
      const muoto = MUODOT[e.shape.shapeType] ?? 'suorakulmio';
      if (!(e.shape.shapeType in MUODOT)) varoitukset.add(`Muoto ${e.shape.shapeType} piirretään suorakulmiona`);
      const props = e.shape.shapeProperties || {};
      const { tayte, peitto } = tayteSlidesista(props.shapeBackgroundFill, teema);
      const o = props.outline;
      const reuna = o && o.propertyState !== 'NOT_RENDERED' && o.outlineFill?.solidFill
        ? { vari: variSlidesista(o.outlineFill.solidFill.color, teema) || '#000000', leveysMm: pyorista(mitta(o.weight) || 0.26) }
        : null;
      const teksti = tekstiSlidesista(e.shape, perittyTyyli(e.shape), teema, varoitukset);
      if (!tayte && !reuna && !teksti && !rooli) return;
      elementit.push({
        tyyppi: 'muoto', ...laatikko(m, w0, h0), muoto: rooli ? 'suorakulmio' : muoto,
        // BibModule värjää näytettävän RED_BAR-muodon punaiseksi.
        tayte: rooli ? '#ff0000' : tayte, peitto: rooli ? 1 : peitto, reuna, rooli, teksti
      });
      return;
    }
    if (e.table) varoitukset.add('Taulukot jätetään pois: tee taulukko tekstilaatikoista');
    else if (e.video) varoitukset.add('Videot jätetään pois');
    else if (e.wordArt) varoitukset.add('WordArt jätetään pois');
  };
  const yksikko = [1, 0, 0, 1, 0, 0];
  for (const e of pohjadia?.pageElements || []) kasittele(e, yksikko, true);
  for (const e of asettelu?.pageElements || []) kasittele(e, yksikko, true);
  for (const e of dia.pageElements || []) kasittele(e, yksikko, false);

  return {
    pohja: { versio: POHJAN_VERSIO, leveysMm: pyorista(mitta(esitys.pageSize?.width)), korkeusMm: pyorista(mitta(esitys.pageSize?.height)), taustaVari, elementit },
    dia: indeksi,
    dioja: diat.length,
    varoitukset: [...varoitukset]
  };
}

// Sivun asettelu pohjan muodon mukaan: A4 = lappu sivulla sovitettuna (vaaka- tai pystysivu pohjan mukaan),
// A5 = kaksi lappua A4-sivulla (vaakapohja allekkain pystysivulla, pystypohja rinnakkain vaakasivulla).
export function pohjanSivu(pohja, koko) {
  const pysty = pohja.korkeusMm > pohja.leveysMm;
  if (koko === 'A5') return pysty ? { suunta: 'landscape', paikka: [148.5, 210], rinnakkain: true } : { suunta: 'portrait', paikka: [210, 148.5], rinnakkain: false };
  return pysty ? { suunta: 'portrait', paikka: [210, 297] } : { suunta: 'landscape', paikka: [297, 210] };
}

// ---------- kuvapohja (Canva ym.) ----------

// Tekstikentät oletuspaikoilla suhteessa sivuun (sama sommittelu kuin oletuslapussa: numero keskellä, alla nimi, seura, sarja).
export function kuvaPohja({ src, leveysMm = 297, korkeusMm = 210 }) {
  const kentta = (merkki, yOsuus, kokoPt, lihava = false) => ({
    tyyppi: 'muoto', x: 0, y: pyorista(korkeusMm * yOsuus), w: leveysMm, h: pyorista(kokoPt * PT_MM * 1.3), kierto: 0, muoto: 'ei',
    tayte: null, peitto: 1, reuna: null, rooli: null,
    teksti: {
      pystyTasaus: 'keski', sisennys: { v: 0, o: 0, y: 0, a: 0 },
      kappaleet: [{ tasaus: 'keski', rivivali: 100, ennenPt: 0, jalkeenPt: 0,
        osat: [{ teksti: `{{${merkki}}}`, fontti: 'Arial', paksuus: lihava ? 700 : 400, kokoPt, lihava, kursiivi: false, alleviivattu: false, vari: '#000000' }] }]
    }
  });
  return {
    versio: POHJAN_VERSIO, leveysMm, korkeusMm, taustaVari: '#ffffff',
    elementit: [
      ...(src ? [{ tyyppi: 'kuva', x: 0, y: 0, w: leveysMm, h: korkeusMm, kierto: 0, src }] : []),
      kentta('X', 0.2, 170, true), kentta('Nimi', 0.56, 30), kentta('Seura', 0.66, 30), kentta('Sarja', 0.76, 30)
    ]
  };
}

// Kuvapohjan muokattavat tekstikentät: muodot, joissa on yksi paikkamerkki.
export function pohjanKentat(pohja) {
  return (pohja?.elementit || []).map((e, indeksi) => ({ e, indeksi }))
    .filter(({ e }) => e.tyyppi === 'muoto' && e.teksti?.kappaleet?.length === 1 && e.teksti.kappaleet[0].osat.length === 1)
    .map(({ e, indeksi }) => ({ indeksi, merkki: e.teksti.kappaleet[0].osat[0].teksti, osa: e.teksti.kappaleet[0].osat[0], kappale: e.teksti.kappaleet[0], e }));
}
