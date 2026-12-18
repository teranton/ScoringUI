// src/utils/henkiloTaulukko.js
// HenkiloTaulukko-näkymän puhdas parsinta- ja laskentalogiikka.
import { muodostaRatkoNakyma } from './henkiloTulokset.js';
import { haeTekstit } from '../i18n.js';
import { mittaaTeksti } from './tekstinLeveys.js';

export function parsiTaulukkoAmpujat(raakaRivit, ratojenMaara) {
  if (!Array.isArray(raakaRivit) || raakaRivit.length < 2) return [];

  const otsikot = (raakaRivit[0] || []).map((o) => String(o || '').toUpperCase());
  const otsikotNormalisoitu = otsikot.map((o) => o.replace(/[^A-Z0-9]/g, ''));

  const etsiSarakkeenIndeksi = (ehdot) => {
    for (const ehto of ehdot) {
      const idx = otsikotNormalisoitu.findIndex((h) => ehto(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const idxNimi = etsiSarakkeenIndeksi([(h) => h === 'NIMI', (h) => h.includes('NIMI')]);
  const idxSarja = etsiSarakkeenIndeksi([(h) => h === 'SARJA', (h) => h.includes('SARJA')]);
  const idxSeura = etsiSarakkeenIndeksi([(h) => h === 'SEURA', (h) => h.includes('SEURA')]);
  const idxLa = etsiSarakkeenIndeksi([
    (h) => h === 'LA',
    (h) => h === 'AP',
    (h) => h.startsWith('LAUANTAI'),
    (h) => h.startsWith('AAMUP')
  ]);
  const idxSu = etsiSarakkeenIndeksi([
    (h) => h === 'SU',
    (h) => h === 'IP',
    (h) => h.startsWith('SUNNUNTAI'),
    (h) => h.startsWith('ILTAP')
  ]);
  const idxRata1 = otsikot.findIndex((o) => o.trim() === '1');
  const idxRatkoOtsikko = etsiSarakkeenIndeksi([(h) => h === 'RATKO', (h) => h.startsWith('RATKO')]);

  const nimiFallback = 0;
  const sarjaFallback = 1;
  const yhteistulosFallback = 3;
  const rata1Fallback = 6;

  const nimiIndeksi = idxNimi !== -1 ? idxNimi : nimiFallback;
  const sarjaIndeksi = idxSarja !== -1 ? idxSarja : sarjaFallback;
  const aloitusIndeksi = idxRata1 !== -1 ? idxRata1 : rata1Fallback;
  const idxRatko = idxRatkoOtsikko !== -1 ? idxRatkoOtsikko : (aloitusIndeksi + ratojenMaara + 1);
  const idxRatko2 = idxRatko !== -1 ? idxRatko + 1 : -1;

  const rataSarakkeet = [];
  for (let col = aloitusIndeksi; col < otsikot.length; col++) {
    const otsikko = String(otsikot[col] || '').trim();
    if (/^\d+$/.test(otsikko)) {
      rataSarakkeet.push(col);
      continue;
    }
    if (rataSarakkeet.length > 0) break;
  }

  let idxTulos = etsiSarakkeenIndeksi([(h) => h === 'TULOS', (h) => h.startsWith('TULOS'), (h) => h === 'YHT', (h) => h.startsWith('YHT')]);
  if (idxTulos === -1 && idxSeura !== -1) {
    idxTulos = idxSeura + 1;
  }
  if (idxTulos === -1) {
    idxTulos = yhteistulosFallback;
  }

  const lista = [];

  for (let i = 1; i < raakaRivit.length; i++) {
    const row = raakaRivit[i];
    if (!row || !row[nimiIndeksi]) continue;

    const name = row[nimiIndeksi] || '';
    const category = String(row[sarjaIndeksi] || '').trim();
    const seura = idxSeura !== -1 ? (row[idxSeura] || '') : '';
    const la = idxLa !== -1 ? (row[idxLa] || '') : null;
    const su = idxSu !== -1 ? (row[idxSu] || '') : null;
    const yhteistulos = row[idxTulos] || '0';
    const ratko = idxRatko !== -1 ? row[idxRatko] || '' : '';
    const ratko2 = idxRatko2 !== -1 ? row[idxRatko2] || '' : '';
    const ratkoNaytto = muodostaRatkoNakyma(ratko, ratko2);

    const eratMap = {};
    if (rataSarakkeet.length > 0) {
      for (const col of rataSarakkeet) {
        const otsikko = String(otsikot[col] || '').trim();
        const eraNum = parseInt(otsikko, 10);
        if (!Number.isNaN(eraNum)) {
          eratMap[eraNum] = row[col] !== undefined ? row[col] : '';
        }
      }
    } else {
      for (let col = aloitusIndeksi; col <= aloitusIndeksi + ratojenMaara - 1; col++) {
        const eraNum = (col - aloitusIndeksi) + 1;
        eratMap[eraNum] = row[col] !== undefined ? row[col] : '';
      }
    }

    lista.push({
      id: `${name}|${i}`,
      nimi: name,
      sarja: category,
      seura,
      la,
      su,
      tulos: yhteistulos,
      kokonaistulos: yhteistulos,
      ratko,
      ratko2,
      ratkoNaytto,
      erat: eratMap
    });
  }
  return lista;
}

export function tunnistaPaivaSarakeNimet(raakaRivit, locale) {
  const { laLabel, suLabel } = haeTekstit('henkiloTaulukko', locale);
  const fallback = { laLabel, suLabel };

  try {
    if (!Array.isArray(raakaRivit) || raakaRivit.length < 1) return fallback;

    const otsikot = (raakaRivit[0] || []).map((o) => String(o || '').toUpperCase());
    const otsikotNormalisoitu = otsikot.map((o) => o.replace(/[^A-Z0-9]/g, ''));

    const etsiSarakkeenIndeksi = (ehdot) => {
      for (const ehto of ehdot) {
        const idx = otsikotNormalisoitu.findIndex((h) => ehto(h));
        if (idx !== -1) return idx;
      }
      return -1;
    };

    const idxLa = etsiSarakkeenIndeksi([
      (h) => h === 'LA',
      (h) => h === 'AP',
      (h) => h.startsWith('LAUANTAI'),
      (h) => h.startsWith('AAMUP')
    ]);
    const idxSu = etsiSarakkeenIndeksi([
      (h) => h === 'SU',
      (h) => h === 'IP',
      (h) => h.startsWith('SUNNUNTAI'),
      (h) => h.startsWith('ILTAP')
    ]);

    const laOtsikko = idxLa !== -1 ? String(otsikotNormalisoitu[idxLa] || '') : '';
    const suOtsikko = idxSu !== -1 ? String(otsikotNormalisoitu[idxSu] || '') : '';

    const kaytaAp = laOtsikko === 'AP' || laOtsikko.startsWith('AAMUP');
    const kaytaIp = suOtsikko === 'IP' || suOtsikko.startsWith('ILTAP');

    return {
      laLabel: kaytaAp ? 'AP' : fallback.laLabel,
      suLabel: kaytaIp ? 'IP' : fallback.suLabel
    };
  } catch {
    return fallback;
  }
}

// Päiväsarakkeet (LA / SU tai AP / IP) näytetään vain, kun niissä on tuloksia: tyhjä sarake (yksipäiväisen kisan SU)
// jää pois. Jos tuloksia on vain yhdessä päiväsarakkeessa ja se on jokaisella sama kuin kokonaistulos (yksipäiväinen kisa,
// tai kaksipäiväisen 1. päivä), se ei kerro mitään uutta ja jää myös pois.
export function naytettavatPaivat(ampujat) {
  const arvo = (v) => String(v ?? '').trim();
  const onArvoja = (avain) => ampujat.some((a) => a[avain] !== null && a[avain] !== undefined && arvo(a[avain]) !== '');
  let la = onArvoja('la');
  let su = onArvoja('su');
  if (la !== su) {
    const avain = la ? 'la' : 'su';
    const sama = ampujat.every((a) => arvo(a[avain]) === '' || Number(arvo(a[avain])) === Number(arvo(a.kokonaistulos ?? a.tulos)));
    if (sama) { la = false; su = false; }
  }
  return { la, su };
}

// Sarjat aakkosjärjestyksessä. Välilyönnit poistetaan ja kirjainkoko ei erota sarjoja
// (sama vertailu kuin laskeHenkilosijoitukset-suodatuksessa); ensimmäinen kirjoitusasu jää näkyviin.
export function listaaSarjat(ampujat) {
  const sarjat = new Map();
  for (const ampuja of ampujat) {
    const sarja = String(ampuja.sarja || '').trim();
    if (sarja && !sarjat.has(sarja.toUpperCase())) sarjat.set(sarja.toUpperCase(), sarja);
  }
  return Array.from(sarjat.values()).sort();
}

// Ratko näytetään statusmerkinnälle aina, pisteille vain tasatuloksen ampujille (ratkoIdt).
export function onkoRatkoNakyvissa(ampuja, ratkoIdt) {
  const onStatus = (ampuja.ratkoNaytto?.statusEtiketit?.length || 0) > 0;
  return onStatus || (ratkoIdt.has(ampuja.id) && Boolean(ampuja.ratkoNaytto?.teksti));
}

export function jarjestaAmpujat(ampujat, sarake, suunta) {
  const numOrMin = (value) => {
    const parsed = parseInt(value, 10);
    return Number.isNaN(parsed) ? Number.MIN_SAFE_INTEGER : parsed;
  };

  const haeArvo = (ampuja, sarake) => {
    if (sarake === 'sija') return numOrMin(ampuja?.laskettuSija);
    if (sarake === 'nimi') return String(ampuja?.nimi || '').toLowerCase();
    if (sarake === 'sarja') return String(ampuja?.sarja || '').toLowerCase();
    if (sarake === 'seura') return String(ampuja?.seura || '').toLowerCase();
    if (sarake === 'la') return numOrMin(ampuja?.la);
    if (sarake === 'su') return numOrMin(ampuja?.su);
    if (sarake === 'tulos') return numOrMin(ampuja?.kokonaistulos || ampuja?.tulos);
    if (sarake === 'ratko') {
      const ratkoTeksti = `${ampuja?.ratko || ''} ${ampuja?.ratko2 || ''}`.trim();
      const ratkoNumero = parseInt(ratkoTeksti, 10);
      if (!Number.isNaN(ratkoNumero)) return ratkoNumero;
      return ratkoTeksti.toLowerCase();
    }
    if (sarake.startsWith('era-')) {
      const eraNumero = parseInt(sarake.split('-')[1], 10);
      return numOrMin(ampuja?.erat?.[eraNumero]);
    }
    return String(ampuja?.nimi || '').toLowerCase();
  };

  return [...ampujat].sort((a, b) => {
    const arvoA = haeArvo(a, sarake);
    const arvoB = haeArvo(b, sarake);

    if (typeof arvoA === 'number' && typeof arvoB === 'number') {
      if (arvoA === arvoB) return 0;
      return suunta === 'asc' ? arvoA - arvoB : arvoB - arvoA;
    }

    const cmp = String(arvoA).localeCompare(String(arvoB), 'fi', { sensitivity: 'base', numeric: true });
    return suunta === 'asc' ? cmp : -cmp;
  });
}

export function laskeRataTilastot(ampujat, radatList, asemaMaksimit) {
  const parseRataArvo = (arvo) => {
    const teksti = String(arvo ?? '').trim().toUpperCase();
    if (!teksti || teksti === '-' || teksti === '—' || teksti === 'N/A') return null;
    const num = parseInt(teksti, 10);
    return Number.isNaN(num) ? null : num;
  };

  const laskeMediaani = (arr) => {
    if (!arr.length) return null;
    const sorted = [...arr].sort((a, b) => a - b);
    const keskikohta = Math.floor(sorted.length / 2);
    if (sorted.length % 2 !== 0) return sorted[keskikohta];
    return (sorted[keskikohta - 1] + sorted[keskikohta]) / 2;
  };

  return radatList.map((rataNumero) => {
    const arvot = [];

    for (const ampuja of ampujat) {
      const parsed = parseRataArvo(ampuja?.erat?.[rataNumero]);
      if (parsed === null) {
        continue;
      } else {
        arvot.push(parsed);
      }
    }

    const count = arvot.length;
    const avg = count ? (arvot.reduce((sum, value) => sum + value, 0) / count) : null;
    const median = laskeMediaani(arvot);
    const maksimiTulos = asemaMaksimit[rataNumero] || asemaMaksimit[`${rataNumero}`];
    const maxHits = (count && maksimiTulos !== undefined)
      ? arvot.filter((value) => value === maksimiTulos).length
      : 0;
    const maxPct = count ? ((maxHits / count) * 100) : null;

    return {
      rataNumero,
      count,
      avg,
      median,
      maxPct
    };
  });
}

export function onkoAliTulosPuuttuu(arvo) {
  const teksti = String(arvo ?? '').trim().toUpperCase();
  return teksti === '' || teksti === '-' || teksti === '—' || teksti === 'N/A';
}

// Sarakeleveydet (px) tasoittain. Taso valitaan sen mukaan, mitä taulukon leveyteen mahtuu.
const TASOT = {
  desktop: { sija: 35, nimi: 200, sarja: 50, seura: 140, paiva: 35, yht: 35, ratko: 52, rata: 30, rataMax: 40 },
  mobile: { sija: 24, nimi: 154, sarja: 32, seura: 70, paiva: 24, yht: 24, ratko: 42, rata: 24, rataMax: 32 },
  compact: { sija: 24, nimi: 90, sarja: 32, seura: 70, paiva: 24, yht: 24, ratko: 30, rata: 18, rataMax: 26 }
};

// Vierityspalkin ja reunojen varaus, ettei taulukko mene juuri ja juuri yli.
const LEVEYS_VARA = 8;

// Club (Seura) column width: fits the longest club name, or the bold header with its sort arrow if that is
// wider, capped at the level's maximum (longer names are truncated with an ellipsis).
// seuraTeksti holds the measured text width in px per level (from mittaaSeuraTeksti). Without a measurement
// the width is estimated from the number of characters.
// Font sizes and padding must match HenkiloTaulukko.jsx's TEKSTIKOKO and seuraPadding classes:
// desktop text-sm + px-3, mobile text-xs and compact 11 px + pl-1.5 pr-0.5. The cell also has a 1 px right border.
const SEURA_MIN = 40;
export const SEURA_FONTTI_PX = { desktop: 14, mobile: 12, compact: 11 };
const SEURA_MERKKI = { desktop: 7.7, mobile: 6.6, compact: 6.1 };
const SEURA_PADDING = { desktop: 24, mobile: 8, compact: 8 };
const SEURA_REUNA = 1;
// Safety margin for rounding and font rendering differences, so the longest name is not cut by a pixel.
const SEURA_VARA = 1;

function laskeSeuraLeveys(taso, seuraMerkit, seuraTeksti) {
  const maksimi = TASOT[taso].seura;
  const mitattu = seuraTeksti?.[taso];
  const teksti = Number.isFinite(mitattu) && mitattu > 0
    ? mitattu
    : (seuraMerkit > 0 ? seuraMerkit * SEURA_MERKKI[taso] : null);
  if (teksti === null) return maksimi;
  const tarve = Math.ceil(teksti) + SEURA_PADDING[taso] + SEURA_REUNA + SEURA_VARA;
  return Math.max(SEURA_MIN, Math.min(maksimi, tarve));
}

// Measures, for each level, the widest of the club names (normal weight) and the header (bold, with a sort
// arrow) in the page's font. Returns null if text can't be measured; the width is then estimated.
export function mittaaSeuraTeksti(seurat, otsikko, fonttiPerhe, mittaa = mittaaTeksti) {
  const nimet = [...new Set(seurat.map((s) => String(s || '').trim()).filter(Boolean))];
  if (nimet.length === 0) return null;
  const perhe = fonttiPerhe || 'sans-serif';
  const tulos = {};
  for (const [taso, px] of Object.entries(SEURA_FONTTI_PX)) {
    let pisin = mittaa(`${otsikko} ▼`, `700 ${px}px ${perhe}`);
    if (pisin === undefined) return null;
    for (const nimi of nimet) pisin = Math.max(pisin, mittaa(nimi, `400 ${px}px ${perhe}`) ?? 0);
    tulos[taso] = pisin;
  }
  return tulos;
}

// Valitsee taulukon asettelun käytettävissä olevan leveyden mukaan. Leveä Seura pudotetaan ensin, jotta
// isompi teksti säilyy; sitten kavennetaan sarakkeita, pudotetaan La/Su ja Sarja ja lopuksi tiivistetään
// nimet. Jos mikään ei mahdu, palautetaan tiivein asettelu (taulukkoa vieritetään sivusuunnassa).
// Ylimääräinen tila jaetaan rata-sarakkeille. Leveys 0 (ei vielä mitattu) = väljin asettelu.
export function laskeTaulukkoAsettelu({
  leveys = 0,
  ratojenMaara = 0,
  naytaRatko = false,
  onkoSarja = false,
  onkoSeura = true,
  seuraMerkit = 0,
  seuraTeksti = null,
  paivienMaara = 0,
  kaikkiSarakkeet = false
} = {}) {
  const kaikki = { sarja: onkoSarja, seura: onkoSeura, paivat: paivienMaara > 0 };
  const ilman = (...pois) => ({ ...kaikki, ...Object.fromEntries(pois.map((avain) => [avain, false])) });

  const vaihtoehdot = kaikkiSarakkeet
    ? [['desktop', kaikki], ['mobile', kaikki], ['compact', kaikki]]
    : [
      ['desktop', kaikki],
      ['desktop', ilman('seura')],
      ['mobile', kaikki],
      ['mobile', ilman('seura')],
      ['mobile', ilman('seura', 'paivat')],
      ['mobile', ilman('seura', 'paivat', 'sarja')],
      ['compact', ilman('seura', 'paivat', 'sarja')]
    ];

  const tasonLeveydet = (taso) => ({ ...TASOT[taso], seura: laskeSeuraLeveys(taso, seuraMerkit, seuraTeksti) });
  const laskeLeveys = (l, sarakkeet, rata) => l.sija + l.nimi + l.yht
    + (sarakkeet.sarja ? l.sarja : 0)
    + (sarakkeet.seura ? l.seura : 0)
    + (sarakkeet.paivat ? l.paiva * paivienMaara : 0)
    + (naytaRatko ? l.ratko : 0)
    + rata * ratojenMaara;

  const kaytettavissa = leveys - LEVEYS_VARA;
  const valittu = (leveys > 0
    && vaihtoehdot.find(([taso, sarakkeet]) => laskeLeveys(tasonLeveydet(taso), sarakkeet, TASOT[taso].rata) <= kaytettavissa))
    || (leveys > 0 ? vaihtoehdot[vaihtoehdot.length - 1] : vaihtoehdot[0]);
  const [taso, sarakkeet] = valittu;
  const l = tasonLeveydet(taso);
  const perusLeveys = laskeLeveys(l, sarakkeet, l.rata);
  const mahtuu = leveys <= 0 || perusLeveys <= kaytettavissa;

  let rata = l.rata;
  if (leveys > 0 && mahtuu && ratojenMaara > 0) {
    const ylimaarainen = Math.floor((kaytettavissa - perusLeveys) / ratojenMaara);
    rata = Math.min(l.rataMax, l.rata + Math.max(0, ylimaarainen));
  }

  return {
    taso,
    sarakkeet,
    leveydet: { sija: l.sija, nimi: l.nimi, sarja: l.sarja, seura: l.seura, paiva: l.paiva, yht: l.yht, ratko: l.ratko, rata },
    lyhennaNimet: taso === 'compact',
    mahtuu,
    piilotettuja: Object.keys(kaikki).some((avain) => kaikki[avain] && !sarakkeet[avain])
  };
}

// Taulukon A4-tuloste (TulosteTaulukko.jsx): yli 8 rataa ei mahdu pystysivulle, yli 16 vaakasivullekaan
// tavallisella tekstikoolla. Leveydet: index.css .tuloste-taulukko.
export function laskeTulosteTaulukonKoko(ratojenMaara = 0) {
  return { vaaka: ratojenMaara > 8, tiivis: ratojenMaara > 16 };
}

// Tulostaulukon sarja- ja seurasarakkeen leveys (em) sisällön mukaan: pisin teksti mahtuu, jos nimelle jää
// vähintään TULOSTE_NIMI_MIN. Muuten kavennetaan ensin seuraa ja vasta sitten sarjaa, minimiinsä asti.
// Sivun leveys ja kiinteät sarakkeet vastaavat index.css:n .tuloste-taulukko-leveyksiä (9pt, tiivis 7.5pt) ja
// TulosteTaulukko.jsx:n @page-reunusta (10mm); muuta ne yhdessä.
// Sarakeleveys sisältää solun reunuksen (3pt + 3pt ≈ 0.7em), joten TULOSTE_SOLU_VARA_EM kattaa sen.
const TULOSTE_MERKKI_EM = 0.7;
const TULOSTE_SOLU_VARA_EM = 1;
const TULOSTE_NIMI_MIN = 9;
const TULOSTE_SARJA = { min: 3.6, max: 14 };
const TULOSTE_SEURA = { min: 4.5, max: 9 };
const TULOSTE_KIINTEAT = { sija: 3.4, paiva: 2.8, yht: 3.2, ratko: 4.5, rata: 2.2 };

// Arvio ilman selainta (Node-testit): leveä merkki kohden, isoille kirjaimille riittävä.
function arvioiTekstinLeveysEm(teksti) {
  return teksti.length * TULOSTE_MERKKI_EM;
}

function laskeTekstinLeveys(tekstit, { min, max }, mittaa) {
  const pisin = tekstit.reduce((m, t) => {
    const teksti = String(t ?? '').trim();
    return teksti ? Math.max(m, mittaa(teksti) ?? arvioiTekstinLeveysEm(teksti)) : m;
  }, 0);
  return Math.min(max, Math.max(min, pisin + TULOSTE_SOLU_VARA_EM));
}

// koko: laskeTulosteTaulukonKoko-tulos. mittaa: tekstin leveys em-yksiköissä (selaimessa canvas-mittaus;
// undefined = arvio).
export function laskeTulosteSarakeLeveydet(ampujat = [], sarakkeet = {}, ratojenMaara = 0, {
  koko = laskeTulosteTaulukonKoko(ratojenMaara),
  mittaa = arvioiTekstinLeveysEm
} = {}) {
  const sivuMm = koko.vaaka ? 277 : 190;
  const fonttiPt = koko.tiivis ? 7.5 : 9;
  const sivuEm = (sivuMm * 72) / 25.4 / fonttiPt;
  const k = TULOSTE_KIINTEAT;
  const kiinteat = k.sija + k.yht + k.rata * ratojenMaara
    + (sarakkeet.la ? k.paiva : 0) + (sarakkeet.su ? k.paiva : 0) + (sarakkeet.ratko ? k.ratko : 0);

  let sarja = sarakkeet.sarja ? laskeTekstinLeveys(ampujat.map((a) => a.sarja), TULOSTE_SARJA, mittaa) : 0;
  let seura = sarakkeet.seura ? laskeTekstinLeveys(ampujat.map((a) => a.seura), TULOSTE_SEURA, mittaa) : 0;
  let ylitys = sarja + seura - (sivuEm - kiinteat - TULOSTE_NIMI_MIN);
  if (ylitys > 0 && sarakkeet.seura) {
    const pois = Math.min(ylitys, seura - TULOSTE_SEURA.min);
    seura -= pois;
    ylitys -= pois;
  }
  if (ylitys > 0 && sarakkeet.sarja) {
    sarja -= Math.min(ylitys, sarja - TULOSTE_SARJA.min);
  }
  // Alaspäin, ettei pyöristys vie nimeltä sen minimiä.
  const pyorista = (em) => Math.floor(em * 10) / 10;
  return { sarja: pyorista(sarja), seura: pyorista(seura) };
}

// Ratko-solun teksti tulosteeseen: statusmerkinnät ja tasatuloksen ratko, kuten näytön taulukossa.
export function muodostaTulosteRatko(ampuja, ratkoIdt) {
  const statukset = ampuja?.ratkoNaytto?.statusEtiketit || [];
  const teksti = ratkoIdt?.has(ampuja?.id) ? (ampuja?.ratkoNaytto?.teksti || '') : '';
  return [...statukset, teksti].filter(Boolean).join(' ');
}
