#!/usr/bin/env node
// Suorituskykymittauksen raportti ja rajat: vertaa kahta käännöstä (mittaa.mjs:n tulos) ja kertoo, mikä kasvoi.
// Käyttö:  node scripts/perf/vertaa.mjs tulos.json [--hyvaksytty]   (CI: PR:n nimike perf-ok = --hyvaksytty)
// Tavut ja API-hakujen määrä ovat deterministisiä (sama aineisto ja kello), joten niiden kasvu yli rajan kaataa
// tarkistuksen. Ajat vaihtelevat CI-koneen mukaan, joten niistä tulee vain varoitus.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Rajat: kasvu sallitaan, kun se on alle suhteellisen TAI alle absoluuttisen rajan (pienet luvut heiluvat suhteessa paljon).
export const RAJAT = {
  avausTavut: { suhde: 0.05, tavut: 2048 },
  avausApiTavut: { suhde: 0.10, tavut: 5 * 1024 },
  liveHaut: { suhde: 0.10, maara: 0.5 },
  liveTavut: { suhde: 0.10, tavut: 5 * 1024 },
  aika: { suhde: 0.25, ms: 100 }
};

const kt = (tavut) => (tavut == null ? '–' : `${(tavut / 1024).toFixed(1)} kt`);
const ms = (n) => (n == null ? '–' : `${Math.round(n)} ms`);
const luku = (n) => (n == null ? '–' : (Math.round(n * 10) / 10).toString());

function muutos(pohja, uusi, muotoile) {
  if (pohja == null || uusi == null) return muotoile(uusi);
  const ero = uusi - pohja;
  if (Math.abs(ero) < 1e-9) return muotoile(uusi);
  const pros = pohja ? ` (${ero > 0 ? '+' : ''}${Math.round((ero / pohja) * 100)} %)` : '';
  return `${muotoile(pohja)} → **${muotoile(uusi)}**${pros}`;
}

// Ylittääkö kasvu rajan: yli suhteellisen JA yli absoluuttisen rajan.
export function ylittaa(pohja, uusi, { suhde, ...abs }) {
  if (pohja == null || uusi == null) return false;
  const ero = uusi - pohja;
  const absRaja = Object.values(abs)[0] ?? 0;
  return ero > absRaja && ero > pohja * suhde;
}

// tulokset: mittaa.mjs:n JSON. pohja: vertailtavan version nimi (null = ei vertailua). Palauttaa { teksti, virheet, varoitukset }.
export function raportti(tulokset, pohja, uusi, { hyvaksytty = false } = {}) {
  const P = pohja ? tulokset.versiot[pohja] : null;
  const U = tulokset.versiot[uusi];
  const virheet = [];
  const varoitukset = [];
  const tarkista = (lista, kuvaus, a, b, raja, muotoile) => {
    if (ylittaa(a, b, raja)) lista.push(`${kuvaus}: ${muotoile(a)} → ${muotoile(b)}`);
  };

  const avausRivit = [];
  const toimiRivit = [];
  const liveRivit = [];
  const aikaRivit = [];
  for (const { nimi, kuvaus } of tulokset.skenaariot) {
    const p = P?.[nimi];
    const u = U[nimi];
    const pAvaus = p ? p.avaus.jsGzip + p.avaus.cssGzip : null;
    const uAvaus = u.avaus.jsGzip + u.avaus.cssGzip;
    tarkista(virheet, `${kuvaus}, JS+CSS`, pAvaus, uAvaus, RAJAT.avausTavut, kt);
    tarkista(virheet, `${kuvaus}, API-haut avauksessa`, p?.avaus.apiPyynnot, u.avaus.apiPyynnot, { suhde: 0, maara: 0 }, luku);
    tarkista(virheet, `${kuvaus}, API-data avauksessa`, p?.avaus.apiGzip, u.avaus.apiGzip, RAJAT.avausApiTavut, kt);
    if (u.toimi) {
      const pT = p?.toimi ? p.toimi.jsGzip + p.toimi.cssGzip : null;
      tarkista(virheet, `${kuvaus}, välilehden JS+CSS`, pT, u.toimi.jsGzip + u.toimi.cssGzip, RAJAT.avausTavut, kt);
      tarkista(virheet, `${kuvaus}, API-haut välilehdellä`, p?.toimi?.apiPyynnot, u.toimi.apiPyynnot, { suhde: 0, maara: 0 }, luku);
      tarkista(virheet, `${kuvaus}, API-data välilehdellä`, p?.toimi?.apiGzip, u.toimi.apiGzip, RAJAT.avausApiTavut, kt);
      toimiRivit.push(`| ${kuvaus} | ${muutos(pT, u.toimi.jsGzip + u.toimi.cssGzip, kt)} | ${muutos(p?.toimi?.apiPyynnot, u.toimi.apiPyynnot, luku)} | ${muutos(p?.toimi?.apiGzip, u.toimi.apiGzip, kt)} |`);
    }
    avausRivit.push(`| ${kuvaus} | ${muutos(pAvaus, uAvaus, kt)} | ${muutos(p?.avaus.apiPyynnot, u.avaus.apiPyynnot, luku)} | ${muutos(p?.avaus.apiGzip, u.avaus.apiGzip, kt)} |`);
    if (u.live) {
      tarkista(virheet, `${kuvaus}, API-haut / min`, p?.live?.apiPyynnotMin, u.live.apiPyynnotMin, RAJAT.liveHaut, luku);
      tarkista(virheet, `${kuvaus}, API-data / min`, p?.live?.apiGzipMin, u.live.apiGzipMin, RAJAT.liveTavut, kt);
      liveRivit.push(`| ${kuvaus} | ${muutos(p?.live?.apiPyynnotMin, u.live.apiPyynnotMin, luku)} | ${muutos(p?.live?.api304Min, u.live.api304Min, luku)} | ${muutos(p?.live?.apiGzipMin, u.live.apiGzipMin, kt)} |`);
    }
    tarkista(varoitukset, `${kuvaus}, valmis`, p?.valmisMs, u.valmisMs, RAJAT.aika, ms);
    tarkista(varoitukset, `${kuvaus}, pääsäikeen työ`, p?.tehtavatMs, u.tehtavatMs, RAJAT.aika, ms);
    if (u.toimiMs != null) tarkista(varoitukset, `${kuvaus}, välilehden vaihto`, p?.toimiMs, u.toimiMs, RAJAT.aika, ms);
    aikaRivit.push(`| ${kuvaus} | ${muutos(p?.valmisMs, u.valmisMs, ms)} | ${muutos(p?.tehtavatMs, u.tehtavatMs, ms)} | ${u.toimiMs != null ? muutos(p?.toimiMs, u.toimiMs, ms) : ''} | ${muutos(p?.keko, u.keko, (n) => (n == null ? '–' : `${(n / 1024).toFixed(1)} Mt`))} |`);
  }

  const otsikko = pohja ? `\`${pohja}\` → \`${uusi}\`` : `\`${uusi}\``;
  let tila;
  if (virheet.length === 0) tila = '✅ Ei kasvua yli rajojen.';
  else if (hyvaksytty) tila = `☑️ ${virheet.length} raja ylittyi, mutta nimike \`perf-ok\` hyväksyy kasvun.`;
  else tila = `❌ ${virheet.length} raja ylittyi. Jos kasvu on tarkoituksellinen, lisää PR:lle nimike \`perf-ok\`.`;
  const teksti = [
    `## Suorituskyky ${otsikko}`,
    '',
    tila,
    ...(virheet.length ? ['', ...virheet.map((v) => `- ${v}`)] : []),
    ...(varoitukset.length ? ['', '⚠️ Hitaampi (vain varoitus, ajat vaihtelevat CI-koneella):', ...varoitukset.map((v) => `- ${v}`)] : []),
    '',
    '### Avaus (siirretyt tavut gzip-pakattuina)',
    '| Skenaario | JS + CSS | API-haut | API-data |',
    '|---|---|---|---|',
    ...avausRivit,
    ...(toimiRivit.length ? ['', '### Välilehden vaihto (lataukset vaihdon aikana)', '| Skenaario | JS + CSS | API-haut | API-data |', '|---|---|---|---|', ...toimiRivit] : []),
    '',
    `### Sivu auki ${tulokset.liveMin} min (yksi katsoja)`,
    '| Skenaario | API-haut / min | joista 304 | API-data / min |',
    '|---|---|---|---|',
    ...liveRivit,
    '',
    `### Ajat (mediaani ${tulokset.toistot} ajosta, CPU ${tulokset.cpuHidastus}x hidastettu)`,
    '| Skenaario | Sisältö näkyy | Pääsäikeen työ | Välilehden vaihto | JS-keko |',
    '|---|---|---|---|---|',
    ...aikaRivit,
    '',
    `<sub>Kuvitteellinen aineisto ja kello ${tulokset.kello} (scripts/perf/aineisto.mjs), API vastaa ilman viivettä. `
      + `Rajat: JS+CSS +${RAJAT.avausTavut.suhde * 100} % ja yli ${RAJAT.avausTavut.tavut / 1024} kt, API-haut avauksessa ei kasvua, `
      + `API-haut minuutissa +${RAJAT.liveHaut.suhde * 100} % ja yli ${RAJAT.liveHaut.maara}, API-data +${RAJAT.liveTavut.suhde * 100} % ja yli ${RAJAT.liveTavut.tavut / 1024} kt. `
      + 'Aineisto ei muutu, joten toistuva haku on 304 (ETag kuten api/kisa.js); välimuistin ohittava haku näkyy datana. '
      + `Ajoista vain varoitus (+${RAJAT.aika.suhde * 100} % ja yli ${RAJAT.aika.ms} ms).</sub>`
  ].join('\n');
  return { teksti, virheet, varoitukset };
}

async function main() {
  const tiedosto = process.argv[2];
  if (!tiedosto) {
    console.error('Käyttö: node scripts/perf/vertaa.mjs tulos.json [--hyvaksytty]');
    process.exit(2);
  }
  const tulokset = JSON.parse(await readFile(tiedosto, 'utf8'));
  const nimet = Object.keys(tulokset.versiot);
  const { teksti, virheet } = raportti(tulokset, nimet.length > 1 ? nimet[0] : null, nimet[nimet.length - 1], { hyvaksytty: process.argv.includes('--hyvaksytty') });
  console.log(teksti);
  if (virheet.length && !process.argv.includes('--hyvaksytty')) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
