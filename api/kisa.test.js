import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.SCORINGUI_VALIMUISTI_HAKEMISTO = mkdtempSync(path.join(tmpdir(), 'kisa-test-'));

const VANHA = '1Ert3n7Fft235Zpoc42NZnGxOOhM1kQzwhef6lRF0geI';
const KORJATTAVA = '1erSyJGWLU84kNmLVFI50SOiHFfOeNbA81NJG4zr3hbg';
const RANKING = '1WyCiQ31zLlXd5CpVC0zo52OiCtNtDkGDyCz7bgyPIt8';
// Vanha kisa, jonka taulukosta Tulokset Y puuttuu aluksi (lisätään testissä).
const KESKEN = '1ZtqwUQxYHs2qfXNvXvxMBUdfDuAQsWMnThunlEzbg1U';
const keskenValilehdet = ['KISANSPEKSIT', 'Tulokset (vanha)'];
const PAIVA = 24 * 60 * 60 * 1000;
const iso = (d) => d.toISOString().slice(0, 10);
const kolmePaivaaSitten = iso(new Date(Date.now() - 3 * PAIVA));

let googleHaut = 0;
const blob = new Map();
let blobKirjoitukset = 0;

mock.module('./_lib/googleAuth.js', { namedExports: {
  onKiintioVirhe: () => false,
  pyyntoUudelleenyrittaen: (request, opts) => request(opts),
  haeGoogleAsiakas: async () => ({ request: async ({ url }) => {
    if (url.includes('/values/A:I')) {
      return { data: { values: [['ID', 'Nimi', 'Alku', 'Loppu', 'Sheet'], ['1', 'Vanha', '2025-07-05', '2025-07-06', VANHA], ['2', 'Korjattava', kolmePaivaaSitten, kolmePaivaaSitten, KORJATTAVA], ['3', 'Ranking', '2026-03-01', '', RANKING, '', '', 'RANKING'], ['4', 'Kesken', '2025-05-03', '2025-05-04', KESKEN, '', '1']] } };
    }
    googleHaut++;
    if (url.includes(KESKEN)) {
      if (!url.includes('batchGet')) return { data: { sheets: keskenValilehdet.map((title) => ({ properties: { title } })) } };
      const alueet = new URL(url).searchParams.getAll('ranges').map((a) => a.slice(1, -1));
      if (alueet.some((a) => !keskenValilehdet.includes(a))) { const e = new Error('Unable to parse range'); e.response = { status: 400 }; throw e; }
      return { data: { valueRanges: alueet.map(() => ({ values: [['NIMI'], ['uusi']] })) } };
    }
    if (!url.includes('batchGet')) return { data: { sheets: ['Tulokset Y', 'NEW_Joukkue', 'Ryhmäjako'].map((title) => ({ properties: { title } })) } };
    const alueet = new URL(url).searchParams.getAll('ranges');
    return { data: { valueRanges: alueet.map(() => ({ values: [['NIMI'], ['uusi']] })) } };
  } })
} });

mock.module('./_lib/kisaKuva.js', { namedExports: {
  onkoKuvatKaytossa: () => true,
  kuvanPolku: (id, nimet) => `kisat/${id}/${[...nimet].map((n) => n.toLowerCase()).sort().join('|')}`,
  datanVersio: (c) => createHash('sha1').update(JSON.stringify(c || {})).digest('hex').slice(0, 16),
  lueKuva: async (polku) => blob.get(polku) || null,
  tallennaKuva: async (polku, kuva) => {
    await new Promise((ratkaise) => setTimeout(ratkaise, 10));
    blobKirjoitukset++;
    blob.set(polku, kuva);
  }
} });

// Vercelin pyyntökonteksti: waitUntil-tehtävät kerätään talteen.
let taustat = [];
// Odottaa myös taustatehtävien itse lisäämät tehtävät.
async function odotaTaustat() {
  let odotetut = 0;
  while (odotetut < taustat.length) {
    odotetut = taustat.length;
    await Promise.all(taustat);
  }
}
globalThis[Symbol.for('@vercel/request-context')] = { get: () => ({ waitUntil: (p) => taustat.push(p) }) };

const { default: handler } = await import('./kisa.js');
const { VANHA_KUVA_OTSIKKO, keskenOtsikko } = await import('./_lib/kisaValimuisti.js');
const { tyhjennaValilehtiCache } = await import('./_lib/sheetsData.js');

function vastaus() {
  const r = { h: {}, setHeader(k, v) { r.h[k] = v; }, status(s) { r.s = s; return r; }, json(b) { r.b = b; return r; }, end() { return r; } };
  return r;
}

async function hae(sheetId, nimi) {
  const r = vastaus();
  await handler({ query: { sheetId, sheetNames: [nimi] }, headers: {} }, r);
  return r;
}

const kuva = (ika, csv, alkuPvm = '2025-07-05', loppuPvm = '2025-07-06') => ({
  versio: 1, tallennettu: Date.now() - ika, paivaTila: 'paattynyt', alkuPvm, loppuPvm, csvByName: { NEW_Joukkue: csv }, notFound: []
});

test('Google-haun jälkeen kuva tallennetaan vastauksen jälkeen', async () => {
  taustat = [];
  const r = await hae(VANHA, 'Tulokset Y');
  assert.equal(r.b.timing.source, 'google');
  assert.equal(taustat.length, 1);
  assert.equal(blobKirjoitukset, 0);
  await odotaTaustat();
  assert.equal(blobKirjoitukset, 1);
});

test('korjausajan jälkeen vanha kuva annetaan heti ja päivitetään taustalla', async () => {
  taustat = [];
  blob.set(`kisat/${VANHA}/new_joukkue`, kuva(3 * PAIVA, 'vanha'));
  const hautEnnen = googleHaut;
  const r = await hae(VANHA, 'NEW_Joukkue');
  assert.equal(r.b.timing.source, 'snapshot-stale');
  assert.equal(r.b.csvByName.NEW_Joukkue, 'vanha');
  assert.equal(r.h['Cache-Control'], VANHA_KUVA_OTSIKKO);
  assert.equal(taustat.length, 1);
  await odotaTaustat();
  assert.ok(googleHaut > hautEnnen);
  assert.match(blob.get(`kisat/${VANHA}/new_joukkue`).csvByName.NEW_Joukkue, /uusi/);
  assert.equal((await hae(VANHA, 'NEW_Joukkue')).b.timing.source, 'server-cache');
});

test('tuore kuva ei hae Googlesta', async () => {
  taustat = [];
  blob.set(`kisat/${VANHA}/ryhmäjako`, kuva(5 * 60 * 60 * 1000, 'tuore'));
  const hautEnnen = googleHaut;
  const r = await hae(VANHA, 'Ryhmäjako');
  assert.equal(r.b.timing.source, 'snapshot');
  assert.equal(googleHaut, hautEnnen);
  assert.equal(taustat.length, 0);
});

test('korjausaika lasketaan rekisterin nykyisistä päivistä, ei kuvaan tallennetuista', async () => {
  taustat = [];
  // Kuvassa on vanhat (väärät) päivät, mutta rekisterin mukaan kisa on korjausajassa.
  blob.set(`kisat/${KORJATTAVA}/new_joukkue`, kuva(3 * PAIVA, 'vanha'));
  const r = await hae(KORJATTAVA, 'NEW_Joukkue');
  assert.equal(r.b.timing.source, 'google');
  assert.match(r.b.csvByName.NEW_Joukkue, /uusi/);
});

test('muita kuin julkaistavia välilehtiä ei anneta', async () => {
  const hautEnnen = googleHaut;
  const r = await hae(VANHA, 'KITI_DATA');
  assert.equal(r.s, 400);
  assert.deepEqual(r.b.sheetNames, ['KITI_DATA']);
  assert.equal(googleHaut, hautEnnen);
});

test('välilehden nimen kirjainkoolla ei ole väliä', async () => {
  const r = await hae(VANHA, ' tulokset y ');
  assert.equal(r.s, 200);
  assert.equal(r.h['Vercel-CDN-Cache-Control'], undefined);
  assert.deepEqual(Object.keys(r.b.csvByName), ['Tulokset Y']);
});

test('eri kirjoitusasu ei täytä välimuistia avaimilla, joita frontend ei löydä', async () => {
  taustat = [];
  const pienella = await hae(KORJATTAVA, 'ryhmäjako');
  assert.deepEqual(Object.keys(pienella.b.csvByName), ['Ryhmäjako']);
  await odotaTaustat();
  const frontend = await hae(KORJATTAVA, 'Ryhmäjako');
  assert.equal(frontend.b.timing.source, 'server-cache');
  assert.ok(frontend.b.csvByName['Ryhmäjako']);
  assert.ok(blob.get(`kisat/${KORJATTAVA}/ryhmäjako`).csvByName['Ryhmäjako']);
});

test('NFD-muotoinen nimi kelpaa', async () => {
  assert.equal((await hae(KORJATTAVA, 'Ryhmäjako'.normalize('NFD'))).s, 200);
});

test('raja lasketaan eri välilehdistä, ei kirjoitusasuista', async () => {
  const r = vastaus();
  // 13 eri kirjoitusasua samasta välilehdestä (vanha koodi laski ne 13 välilehdeksi).
  const nimet = Array.from({ length: 13 }, (_, i) => [...'new_joukkue'].map((c, j) => ([0, 1, 2, 4].indexOf(j) >= 0 && (i >> [0, 1, 2, 4].indexOf(j)) & 1 ? c.toUpperCase() : c)).join(''));
  assert.equal(new Set(nimet).size, 13);
  await handler({ query: { sheetId: VANHA, sheetNames: nimet }, headers: {} }, r);
  assert.equal(r.s, 200);
});

test('liian monta pyydettyä nimeä torjutaan', async () => {
  const r = vastaus();
  await handler({ query: { sheetId: VANHA, sheetNames: ['KISANSPEKSIT', ...Array.from({ length: 70 }, (_, i) => `roska${i}`)] }, headers: {} }, r);
  assert.equal(r.s, 400);
});

test('saman välilehden eri kirjoitusasut haetaan kerran', async () => {
  const r = vastaus();
  await handler({ query: { sheetId: VANHA, sheetNames: ['NEW_Joukkue', 'new_joukkue'] }, headers: {} }, r);
  assert.equal(r.s, 200);
  assert.deepEqual(Object.keys(r.b.csvByName), ['NEW_Joukkue']);
});

test('julkaistavat välilehdet annetaan, vaikka mukana olisi muita', async () => {
  const r = vastaus();
  await handler({ query: { sheetId: VANHA, sheetNames: ['Tulokset Y', 'KITI_DATA'] }, headers: {} }, r);
  assert.equal(r.s, 200);
  assert.deepEqual(Object.keys(r.b.csvByName), ['Tulokset Y']);
});

test('käynnissä olevan kisan pelkät mobiilivälilehdet (Radat live) ovat CDN:ssä vain 10 s', async () => {
  const r = await hae(RANKING, 'MOBIILI Rata 1');
  assert.equal(r.s, 200);
  assert.equal(r.h['Cache-Control'], 'public, s-maxage=10, stale-while-revalidate=5');
  assert.equal(r.h['Cloudflare-CDN-Cache-Control'], 'max-age=10, stale-while-revalidate=5');
  assert.equal(r.h['Vercel-CDN-Cache-Control'], 'max-age=5');
  await tyhjennaValilehtiCache();
});

test('rankingin välilehti annetaan vain rankingiksi merkitystä taulukosta', async () => {
  const kisasta = await hae(VANHA, 'RANKING_2026');
  assert.equal(kisasta.s, 400);
  assert.equal((await hae(VANHA, 'KISAT')).s, 400);
  const rankingista = await hae(RANKING, 'RANKING_2026');
  assert.equal(rankingista.s, 200);
  assert.ok(rankingista.b.csvByName.RANKING_2026);
  assert.match(rankingista.h['Cache-Control'], /s-maxage=15,/);
  // Käynnissä: vain Cloudflare välimuistittaa, ettei Vercelin ja Cloudflaren kopiot kasaudu.
  assert.equal(rankingista.h['Vercel-CDN-Cache-Control'], 'max-age=5');
  assert.equal(rankingista.h['Cloudflare-CDN-Cache-Control'], 'max-age=15, stale-while-revalidate=15');
  assert.equal(kisasta.h['Vercel-CDN-Cache-Control'], undefined);
  assert.equal((await hae(RANKING, 'KISAT')).s, 200);
});

test('päättynyt kisa ilman Tulokset Y -välilehteä: vastaus tuore vain minuutin eikä siitä tehdä kuvaa', async () => {
  taustat = [];
  const kirjoituksetEnnen = blobKirjoitukset;
  const nimet = ['Tulokset Y', 'KISANSPEKSIT'];
  const haeKesken = async () => {
    const r = vastaus();
    await handler({ query: { sheetId: KESKEN, sheetNames: nimet }, headers: {} }, r);
    return r;
  };
  const ennen = await haeKesken();
  assert.equal(ennen.s, 200);
  assert.deepEqual(ennen.b.notFound, ['Tulokset Y']);
  assert.equal(ennen.h['Cache-Control'], keskenOtsikko());
  assert.equal(ennen.h['Cache-Control'], 'public, s-maxage=60');
  await odotaTaustat();
  assert.equal(blobKirjoitukset, kirjoituksetEnnen);
  assert.equal(blob.has(`kisat/${KESKEN}/kisanspeksit|tulokset y`), false);
  // Minuutin sisällä palvelimen välimuisti (myös varalla, jos Google ei vastaa).
  const heti = await haeKesken();
  assert.equal(heti.b.timing.source, 'server-cache');
  assert.match(heti.h['Cache-Control'], /^public, s-maxage=\d+$/);

  // Järjestäjä nimeää välilehden. Toinen instanssi (tai minuutin kuluttua tämäkin) hakee välilehtilistan uudelleen.
  keskenValilehdet.push('Tulokset Y');
  await tyhjennaValilehtiCache();
  const oikeaNyt = Date.now;
  const minuutinPaasta = oikeaNyt() + 61 * 1000;
  Date.now = () => minuutinPaasta;
  let jalkeen;
  try {
    jalkeen = await haeKesken();
  } finally {
    Date.now = oikeaNyt;
  }
  assert.equal(jalkeen.b.timing.source, 'google');
  assert.deepEqual(Object.keys(jalkeen.b.csvByName).sort(), ['KISANSPEKSIT', 'Tulokset Y']);
  assert.match(jalkeen.h['Cache-Control'], /s-maxage=3600/);
  await odotaTaustat();
  assert.ok(blob.get(`kisat/${KESKEN}/kisanspeksit|tulokset y`).csvByName['Tulokset Y']);
});

test('tallennettua kuvaa, josta Tulokset Y puuttuu, ei käytetä', async () => {
  taustat = [];
  // Tuore kuva (5 h) annettaisiin muuten sellaisenaan ilman Google-hakua.
  blob.set(`kisat/${VANHA}/new_joukkue|tulokset y`, { ...kuva(5 * 60 * 60 * 1000, 'vanha'), notFound: ['Tulokset Y'] });
  const r = vastaus();
  await handler({ query: { sheetId: VANHA, sheetNames: ['Tulokset Y', 'NEW_Joukkue'] }, headers: {} }, r);
  assert.equal(r.b.timing.source, 'google');
  assert.ok(r.b.csvByName['Tulokset Y']);
});

test('esikatselu (?preview=1) ohittaa piilotetun kisan tuoreen kuvan ja CDN:n, julkisen ei', async () => {
  taustat = [];
  const haeNimet = async (sheetId, nimet, preview) => {
    const r = vastaus();
    await handler({ query: { sheetId, sheetNames: nimet, ...(preview ? { preview: '1' } : {}) }, headers: {} }, r);
    return r;
  };
  // Piilotettu (G = 1) kisa: tuore kuva ohitetaan.
  const polku = `kisat/${KESKEN}/kisanspeksit`;
  blob.set(polku, { ...kuva(5 * 60 * 60 * 1000, '', '2025-05-03', '2025-05-04'), csvByName: { KISANSPEKSIT: 'vanha' } });
  assert.equal((await haeNimet(KESKEN, ['KISANSPEKSIT'])).b.csvByName.KISANSPEKSIT, 'vanha');
  const r = await haeNimet(KESKEN, ['KISANSPEKSIT'], true);
  assert.equal(r.b.timing.source, 'google');
  assert.match(r.b.csvByName.KISANSPEKSIT, /uusi/);
  assert.equal(r.h['Cache-Control'], 'private, no-store');
  assert.equal(r.h['Cloudflare-CDN-Cache-Control'], undefined);
  await odotaTaustat();
  assert.match(blob.get(polku).csvByName.KISANSPEKSIT, /uusi/);
  // Heti perään palvelimen alle 30 s vanha vastaus, ei uutta Google-hakua.
  const hautEnnen = googleHaut;
  assert.equal((await haeNimet(KESKEN, ['KISANSPEKSIT'], true)).b.timing.source, 'server-cache');
  assert.equal(googleHaut, hautEnnen);

  // Julkinen kisa: lippu ei ohita kuvaa eikä CDN:ää.
  const julkinenPolku = `kisat/${VANHA}/new_joukkue|ryhmäjako`;
  blob.set(julkinenPolku, { ...kuva(5 * 60 * 60 * 1000, ''), csvByName: { NEW_Joukkue: 'vanha', 'Ryhmäjako': 'vanha' } });
  const julkinen = await haeNimet(VANHA, ['NEW_Joukkue', 'Ryhmäjako'], true);
  assert.equal(julkinen.b.timing.source, 'snapshot');
  assert.match(julkinen.h['Cache-Control'], /^public/);
});
