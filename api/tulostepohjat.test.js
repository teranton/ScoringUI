import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { TESTIKANTA, alustaTestikanta } from '../db/testit/testikanta.js';
import { kuvaPohja } from '../src/tulosteet/pohja.js';

process.env.HALLINTA_SALAISUUS = 'testisalaisuus-joka-on-vahintaan-32-merkkia';
process.env.HALLINTA_PAAKAYTTAJAT = 'tero@example.com';

const { luoKasittelija } = await import('./hallinta.js');
const { TuontiVirhe } = await import('./_lib/slidesTuonti.js');
const SLIDES_POHJA = kuvaPohja({ src: 'data:image/png;base64,AAAA' });
const tuonnit = [];
const handler = luoKasittelija({
  tarkistaToken: async (token) => ({ sahkoposti: String(token).slice(3), nimi: null }),
  tuoSlides: async (pyynto) => {
    tuonnit.push(pyynto);
    if (pyynto.osoite === 'jakamaton') throw new TuontiVirhe(400, 'Esitystä ei voi lukea. Jaa se…');
    return { id: 'slides-id-123', nimi: 'Lappu 2026', pohja: SLIDES_POHJA, dia: 0, dioja: 2, varoitukset: [] };
  }
});

async function kutsu(toiminto, { runko, kysely = {}, evaste = '' } = {}) {
  const metodi = runko ? 'POST' : 'GET';
  const req = { method: metodi, query: { toiminto, ...kysely }, body: runko, headers: { host: 'localhost', cookie: evaste, ...(runko ? { 'x-hallinta': '1' } : {}) } };
  const res = { statusCode: 200, headers: {} };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  res.status = (s) => { res.statusCode = s; return res; };
  res.json = (b) => { res.body = b; return res; };
  await handler(req, res);
  return res;
}
const kirjaudu = async (s) => (await kutsu('kirjaudu', { runko: { idToken: `ok:${s}` } })).headers['set-cookie'].split(';')[0];

const ohita = !TESTIKANTA && 'TEST_DATABASE_URL puuttuu';
let kanta;
before(async () => { if (!ohita) kanta = await alustaTestikanta(); });
after(async () => { await kanta?.lopeta(); });

test('tulostepohjat: Slides-tuonti, kuvapohja, oletus, yhteiset ja oikeudet', { skip: ohita }, async () => {
  const tero = await kirjaudu('tero@example.com');
  const kisa = (await kutsu('luoKisa', { evaste: tero, runko: { nimi: 'Pohjakisa', tyyppi: 'ESP' } })).body.id;
  const toinen = (await kutsu('luoKisa', { evaste: tero, runko: { nimi: 'Toinen', tyyppi: 'ESP' } })).body.id;
  await kutsu('tallennaJasenet', { evaste: tero, runko: { id: kisa, jasenet: [{ sahkoposti: 'tero@example.com', rooli: 'omistaja' }, { sahkoposti: 'toimisto@example.com', rooli: 'toimisto' }, { sahkoposti: 'kirjuri@example.com', rooli: 'kirjuri' }] } });
  await kutsu('tallennaJasenet', { evaste: tero, runko: { id: toinen, jasenet: [{ sahkoposti: 'tero@example.com', rooli: 'omistaja' }, { sahkoposti: 'vieras@example.com', rooli: 'toimisto' }] } });
  const toimisto = await kirjaudu('toimisto@example.com');
  const kirjuri = await kirjaudu('kirjuri@example.com');
  const vieras = await kirjaudu('vieras@example.com');

  // Slides-tuonti kisan pohjaksi.
  const tuotu = await kutsu('tuoSlidesPohja', { evaste: toimisto, runko: { id: kisa, osoite: 'https://docs.google.com/presentation/d/x', sivu: 1 } });
  assert.equal(tuotu.statusCode, 200, JSON.stringify(tuotu.body));
  assert.deepEqual(tuonnit.at(-1), { osoite: 'https://docs.google.com/presentation/d/x', sivu: 1 });
  const slides = tuotu.body.pohja;
  assert.equal(slides.nimi, 'Lappu 2026');
  assert.equal(slides.lahde, 'SLIDES');
  assert.equal(slides.kilpailu_id, kisa);
  assert.equal((await kutsu('tuoSlidesPohja', { evaste: toimisto, runko: { id: kisa, osoite: 'jakamaton' } })).statusCode, 400);
  assert.equal((await kutsu('tuoSlidesPohja', { evaste: kirjuri, runko: { id: kisa, osoite: 'x' } })).statusCode, 403);

  // Kuvapohja yhteiseksi.
  const yhteinen = await kutsu('tallennaTulostepohja', { evaste: toimisto, runko: { id: kisa, yhteinen: true, nimi: 'Canva 2027', pohja: SLIDES_POHJA } });
  assert.equal(yhteinen.statusCode, 200, JSON.stringify(yhteinen.body));
  assert.equal(yhteinen.body.pohja.kilpailu_id, null);
  assert.equal(yhteinen.body.pohja.lahde, 'KUVA');
  const huono = await kutsu('tallennaTulostepohja', { evaste: toimisto, runko: { id: kisa, nimi: 'X', pohja: { ...SLIDES_POHJA, taustaVari: 'punainen' } } });
  assert.equal(huono.statusCode, 400);

  // Listat: kisan kirjuri näkee kisan ja yhteiset, toisen kisan järjestäjä vain yhteiset.
  const lista = await kutsu('tulostepohjat', { evaste: kirjuri, kysely: { id: kisa } });
  assert.deepEqual(lista.body.pohjat.map((p) => p.nimi), ['Lappu 2026', 'Canva 2027']);
  assert.equal(lista.body.pohjat[0].pohja, undefined);
  assert.deepEqual((await kutsu('tulostepohjat', { evaste: vieras, kysely: { id: toinen } })).body.pohjat.map((p) => p.nimi), ['Canva 2027']);
  assert.equal((await kutsu('tulostepohja', { evaste: kirjuri, kysely: { pohja: slides.id } })).body.pohja.pohja.elementit.length, SLIDES_POHJA.elementit.length);
  assert.equal((await kutsu('tulostepohja', { evaste: vieras, kysely: { pohja: slides.id } })).statusCode, 403);
  assert.equal((await kutsu('tulostepohja', { evaste: vieras, kysely: { pohja: yhteinen.body.pohja.id } })).statusCode, 200);

  // Oletuspohja kisan asetuksena.
  await kutsu('tallennaKisa', { evaste: toimisto, runko: { id: kisa, muutokset: { asetukset: { NUMEROLAPPU_POHJA: String(slides.id) } } } });
  assert.equal((await kutsu('tulostepohjat', { evaste: kirjuri, kysely: { id: kisa } })).body.oletus, slides.id);

  // Uudelleentuonti saman pohjan päälle ja muokkaus säilyttävät id:n ja lähteen.
  const uudelleen = await kutsu('tuoSlidesPohja', { evaste: toimisto, runko: { pohjaId: slides.id, osoite: 'https://docs.google.com/presentation/d/x' } });
  assert.equal(uudelleen.body.pohja.id, slides.id);
  assert.equal(uudelleen.body.pohja.nimi, 'Lappu 2026');
  const muokattu = await kutsu('tallennaTulostepohja', { evaste: toimisto, runko: { pohjaId: slides.id, pohja: SLIDES_POHJA } });
  assert.equal(muokattu.body.pohja.lahde, 'SLIDES');

  // Yhteisen pohjan poistaa tekijä tai pääkäyttäjä, ei toisen kisan järjestäjä.
  assert.equal((await kutsu('poistaTulostepohja', { evaste: vieras, runko: { pohjaId: yhteinen.body.pohja.id } })).statusCode, 403);
  assert.equal((await kutsu('poistaTulostepohja', { evaste: toimisto, runko: { pohjaId: yhteinen.body.pohja.id } })).statusCode, 200);
  assert.equal((await kutsu('poistaTulostepohja', { evaste: kirjuri, runko: { pohjaId: slides.id } })).statusCode, 403);
  assert.equal((await kutsu('poistaTulostepohja', { evaste: tero, runko: { pohjaId: slides.id } })).statusCode, 200);
  assert.deepEqual((await kutsu('tulostepohjat', { evaste: kirjuri, kysely: { id: kisa } })).body.pohjat, []);
  const loki = await kanta.kysy(`select count(*)::int as n from muutosloki where taulu = 'tulostepohja'`);
  assert.equal(loki[0].n, 6);
});
