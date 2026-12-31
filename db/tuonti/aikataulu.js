// Aikataulut taulukosta aikataulu_rivi-riveiksi. Tuodaan ne välilehdet, jotka ScoringUI näyttää (Aikataulu, Aikataulu La,
// Aikataulu Su), kahdessa muodossa:
// - Compak-rataruudukko (ScoringLib TimetableTauko.js): ratarivillä "RATA N nimi", jokaisella radalla aika | numero | nimi.
//   TAUKO-rivi on tauko, RATOJEN VAIHTO -rivin jälkeen sama linja ampuu seuraavan kierroksen (rivi säilyy tekstinä,
//   jotta tietokannasta muodostettu välilehti näyttää samalta). Nimen perässä U+200B = aloitustuomari.
// - Ryhmäaikataulu (Sporting / FITASC / ESP, Compak ryhmittäin): lohkot "Start | Layout 1 | …", päivän nimi lohkon
//   yllä, soluissa "Ryhmä N" tai "Ryhmä N · asema S". Lohkoja voi olla rinnakkain ja allekkain.
// Palauttaa { rivit: [{ paiva, layout_nro, jarjestys, aika, numero, nimi, ryhma, aloitusasema, tauko, tuomari, teksti }],
// huomiot }.
import { isTimeLike, taukoTyyppi, tunnistaRataSarakkeet } from '../../src/utils/aikatauluRadat.js';
import { siisti } from './taulukko.js';

const VIIKONPAIVAT = ['sunnuntai', 'maanantai', 'tiistai', 'keskiviikko', 'torstai', 'perjantai', 'lauantai'];
const VALILEHDEN_PAIVA = { la: 1, sa: 1, su: 2 };

// "9.00", "09:00", "9:00:00" → "09:00"; muuten null.
export function aikaArvo(arvo) {
  const m = String(arvo ?? '').trim().match(/^(\d{1,2})[:.](\d{2})(?::\d{2})?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

// Radan numerot otsikosta kuten radanJono.js: "1 TRIABYGG" → [1], "1 / 3" → [1, 3].
const otsikonRadat = (label) => String(label).split('/').map((osa) => Number.parseInt(osa.trim(), 10)).filter(Number.isInteger);

function rataruudukko(rivit, paiva, layoutejaPaivassa) {
  const kaistat = tunnistaRataSarakkeet(rivit);
  if (!kaistat.length) return [];
  const otsikkoRivi = rivit.findIndex((r) => Array.isArray(r) && r.some((s) => /^(RATA|LANE)\s*\d/i.test(String(s ?? '').trim())
    || /^\d+\s+\S+/.test(String(s ?? '').trim())));
  const data = rivit.slice(otsikkoRivi + 1).filter(Array.isArray);
  // Otsikko voi olla aika- tai nimisarakkeen päällä: kaistan alku on sarake, jossa on aikoja ja oikealla numeroita.
  // Vanhoissa OMAS-taulukoissa numerosarake on tyhjä (aika | | nimi): nimi kelpaa numeron sijaan.
  const osumia = (s) => data.filter((r) => isTimeLike(r[s])
    && (/^\d+$/.test(String(r[s + 1] ?? '').trim()) || (siisti(r[s + 2]) && !isTimeLike(r[s + 2])))).length;
  // Layout = tulossarake. Otsikon numero kelpaa, jos päivän kaikkien kaistojen numerot ovat eri ja osuvat päivän
  // sarakkeisiin ((päivä-1)·n+1 … päivä·n, n = LAYOUT/PÄIVÄ tai kaistojen määrä); muuten kaistan paikka (kuten
  // radanJono: "RATA5" voi olla radan eikä sarakkeen numero, Finlandia Open 2026).
  const n = layoutejaPaivassa || kaistat.length;
  const otsikoista = kaistat.map((kaista) => otsikonRadat(kaista.label)[0]);
  const sopii = otsikoista.every((x) => Number.isInteger(x) && x > (paiva - 1) * n && x <= paiva * n)
    && new Set(otsikoista).size === otsikoista.length;
  const layoutNrot = sopii ? otsikoista : kaistat.map((_, k) => (paiva - 1) * n + k + 1);
  const tulos = [];
  kaistat.forEach((kaista, k) => {
    const alku = [kaista.startIndex, kaista.startIndex - 1, kaista.startIndex + 1]
      .filter((s) => s >= 0)
      .reduce((paras, s) => (osumia(s) > osumia(paras) ? s : paras), kaista.startIndex);
    const layout = layoutNrot[k];
    let jarjestys = 0;
    for (const rivi of data) {
      const aika = aikaArvo(rivi[alku]);
      const nro = siisti(rivi[alku + 1]);
      const raakaNimi = String(rivi[alku + 2] ?? '');
      const nimi = siisti(raakaNimi.replace(/\u200B/g, ''));
      const tyyppi = taukoTyyppi(nimi, nro);
      if (tyyppi) {
        tulos.push({ paiva, layout_nro: layout, jarjestys: jarjestys++, aika, tauko: true, teksti: nimi.toUpperCase() });
        continue;
      }
      // Ampuja: numero, tai ilman numeroa nimi ja aika (UI:n muodostaRataRivit näyttää nekin).
      const numero = /^\d+$/.test(nro) ? Number(nro) : null;
      if (numero === null && (!nimi || !aika)) continue;
      tulos.push({
        paiva, layout_nro: layout, jarjestys: jarjestys++, aika, numero,
        // Pelkkä numero nimen paikalla on vapaa paikka; se säilyy, jotta välilehti näyttää samalta.
        nimi: nimi || null,
        tuomari: raakaNimi.includes('\u200B')
      });
    }
  });
  return tulos;
}

function viikonpaivaNro(teksti) {
  const t = String(teksti ?? '').trim().toLowerCase();
  return VIIKONPAIVAT.findIndex((p) => t.startsWith(p));
}

// Päivän numero lohkon otsikosta: viikonpäivä suhteessa kisan alkuun, muuten otsikoiden järjestys.
function paivaOtsikosta(otsikko, alku, nahdyt) {
  const vp = viikonpaivaNro(otsikko);
  if (vp !== -1 && alku) {
    const alkuVp = new Date(`${String(alku).slice(0, 10)}T12:00:00Z`).getUTCDay();
    return ((vp - alkuVp + 7) % 7) + 1;
  }
  const avain = String(otsikko ?? '').trim().toLowerCase();
  if (!nahdyt.has(avain)) nahdyt.set(avain, nahdyt.size + 1);
  return nahdyt.get(avain);
}

// Layoutin numero sarakeotsikosta: "Layout 3" / "Rata 3" / "3 Nimi" → 3, sitten layoutin nimi, sitten paikka.
function layoutOtsikosta(otsikko, layoutit, paikka) {
  const t = siisti(otsikko);
  const m = t.match(/^(?:layout|rata|lane)?\s*(\d+)\b/i);
  if (m) return Number(m[1]);
  const nimella = (layoutit || []).find((l) => siisti(l.nimi).toLowerCase() === t.toLowerCase());
  return nimella ? nimella.nro : paikka;
}

function ryhmaLohkot(rivit, { alku, layoutit }, muut = new Set()) {
  const tulos = [];
  const nahdyt = new Map();
  const jarjestys = new Map();
  rivit.forEach((rivi, r) => {
    (rivi || []).forEach((solu, s) => {
      if (!/^start$/i.test(siisti(solu))) return;
      const otsikot = [];
      for (let i = s + 1; i < rivi.length && siisti(rivi[i]); i++) otsikot.push(siisti(rivi[i]));
      if (!otsikot.length) return;
      const ylla = (rivit[r - 1] || []).slice(s, s + otsikot.length + 1).map(siisti).find(Boolean) || '';
      const paiva = paivaOtsikosta(ylla, alku, nahdyt);
      const layoutNrot = otsikot.map((o, i) => layoutOtsikosta(o, layoutit, i + 1));
      for (let d = r + 1; d < rivit.length; d++) {
        const data = rivit[d] || [];
        if (/^start$/i.test(siisti(data[s]))) break;
        const aika = aikaArvo(data[s]);
        const solut = otsikot.map((_, i) => siisti(data[s + 1 + i]));
        if (!aika && solut.every((x) => !x)) break;
        solut.forEach((teksti, i) => {
          // Vain "Ryhmä N", "Ryhmä N · asema S" tai pelkkä numero; muu teksti (LOUNAS 12.00) ei ole ryhmä.
          const ryhma = teksti.match(/^(?:ryhmä|ryhma|squad|group)?\s*(\d+)(?:\s*[·,-]?\s*asema\s*\d+)?$/i);
          if (!ryhma) {
            if (teksti) muut.add(teksti.slice(0, 30));
            return;
          }
          const asema = teksti.match(/asema\s*(\d+)/i);
          const avain = `${paiva}|${layoutNrot[i]}`;
          const j = jarjestys.get(avain) || 0;
          jarjestys.set(avain, j + 1);
          tulos.push({
            paiva, layout_nro: layoutNrot[i], jarjestys: j, aika, ryhma: Number(ryhma[1]),
            ...(asema ? { aloitusasema: Number(asema[1]) } : {})
          });
        });
      }
    });
  });
  return tulos;
}

export function parsiAikataulut(aikataulut, { alku = null, loppu = null, layoutit = [], layoutejaPaivassa = null } = {}) {
  const huomiot = [];
  // Yksipäiväisessä kisassa kaikki on päivää 1, vaikka välilehti olisi nimeltään Aikataulu Su.
  const monipaivainen = Boolean(alku && loppu && String(loppu).slice(0, 10) > String(alku).slice(0, 10));
  const valilehdet = (aikataulut || []).map(({ nimi, rivit }) => {
    const m = String(nimi).trim().match(/^aikataulu(?:\s+(la|su|sa))?$/i);
    const paiva = m?.[1] ? (monipaivainen ? VALILEHDEN_PAIVA[m[1].toLowerCase()] : 1) : null;
    return { nimi, rivit: rivit || [], paiva };
  });
  // Ensin jokainen välilehti, sitten valinta: Aikataulu ohitetaan vain, jos jokin päivän 1 välilehti (La, tai
  // yksipäiväisessä kisassa Su) tuotti ruudukon, jottei ohjetekstiä sisältävä päivävälilehti syrjäytä oikeaa aikataulua.
  const jasennetyt = valilehdet.map((v) => {
    const muut = new Set();
    const ryhmat = ryhmaLohkot(v.rivit, { alku, layoutit }, muut);
    if (muut.size) huomiot.push(`${v.nimi}: ohitettiin solut, jotka eivät ole ryhmiä (${[...muut].slice(0, 3).join('; ')})`);
    if (ryhmat.length) return { v, rivit: ryhmat, ruudukko: false };
    // Rataruudukko: päivä välilehden nimestä (Aikataulu = 1, La = 1, Su = 2).
    const radat = rataruudukko(v.rivit, v.paiva ?? 1, Number(layoutejaPaivassa) || null);
    if (!radat.length && v.rivit.some((r) => (r || []).some((x) => siisti(x)))) {
      huomiot.push(`${v.nimi}: aikataulua ei tunnistettu (ei Start-lohkoa eikä ratarivejä)`);
    }
    return { v, rivit: radat, ruudukko: radat.length > 0 };
  });
  const paivanYksiRuudukko = jasennetyt.some((j) => j.ruudukko && j.v.paiva === 1);
  const rivit = [];
  for (const j of jasennetyt) {
    if (j.ruudukko && j.v.paiva === null && paivanYksiRuudukko) continue;
    rivit.push(...j.rivit);
  }
  // Järjestys juoksevaksi päivän ja layoutin sisällä (sama layout voi tulla kahdelta välilehdeltä tai lohkosta).
  const seuraava = new Map();
  for (const r of rivit) {
    const avain = `${r.paiva}|${r.layout_nro}`;
    r.jarjestys = seuraava.get(avain) || 0;
    seuraava.set(avain, r.jarjestys + 1);
  }
  return { rivit, huomiot };
}
