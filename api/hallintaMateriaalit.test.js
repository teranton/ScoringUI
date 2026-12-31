import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { TESTIKANTA, alustaTestikanta } from '../db/testit/testikanta.js';
import { PDF, PNG, SVG, muistiBlob } from './_lib/materiaalitTesti.js';

process.env.HALLINTA_SALAISUUS = 'testisalaisuus-joka-on-vahintaan-32-merkkia';
process.env.HALLINTA_PAAKAYTTAJAT = 'tero@example.com';
process.env.BLOB_READ_WRITE_TOKEN = 'testi';

const { asetaBlob } = await import('./_lib/materiaalit.js');
const { luoKasittelija } = await import('./hallinta.js');
const handler = luoKasittelija({ tarkistaToken: async (token) => ({ sahkoposti: String(token).slice(3), nimi: null }) });

function vastaus() {
  const res = { statusCode: 200, headers: {}, body: undefined };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  res.status = (s) => { res.statusCode = s; return res; };
  res.json = (b) => { res.body = b; return res; };
  return res;
}

async function kutsu(toiminto, { runko, kysely = {}, evaste = '' } = {}) {
  const metodi = runko ? 'POST' : 'GET';
  const req = { method: metodi, query: { toiminto, ...kysely }, body: runko, headers: { host: 'localhost:3000', cookie: evaste, ...(runko ? { 'x-hallinta': '1' } : {}) } };
  const res = vastaus();
  await handler(req, res);
  return res;
}

async function kirjaudu(sahkoposti) {
  const res = await kutsu('kirjaudu', { runko: { idToken: `ok:${sahkoposti}` } });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  return res.headers['set-cookie'].split(';')[0];
}

const ohita = !TESTIKANTA;
let kanta;
before(async () => { if (!ohita) kanta = await alustaTestikanta(); });
after(async () => { await kanta?.lopeta(); asetaBlob(null); });

test('hallinta: logojen ja ohjeiden lataus, järjestys ja poisto', { skip: ohita && 'TEST_DATABASE_URL puuttuu' }, async () => {
  const blob = muistiBlob();
  asetaBlob(blob);
  const tero = await kirjaudu('tero@example.com');
  const { body: { id } } = await kutsu('luoKisa', { evaste: tero, runko: { nimi: 'Logokisa', tyyppi: 'SPORTING', alku: '2027-06-01', loppu: '2027-06-01' } });
  await kutsu('tallennaJasenet', { evaste: tero, runko: { id, jasenet: [{ sahkoposti: 'tero@example.com', rooli: 'omistaja' }, { sahkoposti: 'kirjuri@example.com', rooli: 'kirjuri' }] } });

  const b64 = (b) => b.toString('base64');
  const lataus = await kutsu('lataaMateriaali', { evaste: tero, runko: { id, tyyppi: 'LOGO', nimi: 'Sponsori', tiedosto: b64(PNG) } });
  assert.equal(lataus.statusCode, 200, JSON.stringify(lataus.body));
  const [logo] = lataus.body.materiaalit;
  assert.equal(logo.nimi, 'Sponsori');
  assert.equal(logo.url, `/api/logoProxy?materiaali=${id}/${[...blob.tiedostot.keys()][0].split('/').pop()}`);

  assert.equal((await kutsu('lataaMateriaali', { evaste: tero, runko: { id, tyyppi: 'LOGO', nimi: 'SVG', tiedosto: b64(SVG) } })).statusCode, 415);
  assert.equal((await kutsu('lataaMateriaali', { evaste: tero, runko: { id, tyyppi: 'LOGO', nimi: 'PDF', tiedosto: b64(PDF) } })).statusCode, 415);
  const kirjuri = await kirjaudu('kirjuri@example.com');
  assert.equal((await kutsu('lataaMateriaali', { evaste: kirjuri, runko: { id, tyyppi: 'LOGO', nimi: 'X', tiedosto: b64(PNG) } })).statusCode, 403);

  const ohje = await kutsu('lataaMateriaali', { evaste: tero, runko: { id, tyyppi: 'OHJE', nimi: 'Kutsu', tiedosto: b64(PDF) } });
  assert.equal(ohje.statusCode, 200, JSON.stringify(ohje.body));
  assert.equal(blob.tiedostot.size, 2);

  // Linkki lisätään ja järjestys vaihdetaan tallennaMateriaalit-toiminnolla; toisen kisan tiedosto ei kelpaa.
  const lista = ohje.body.materiaalit;
  const vieras = `/api/logoProxy?materiaali=kMuuKisa/${'c'.repeat(32)}.png`;
  assert.equal((await kutsu('tallennaMateriaalit', { evaste: tero, runko: { id, materiaalit: [{ tyyppi: 'LOGO', nimi: 'V', url: vieras }] } })).statusCode, 400);
  assert.equal((await kutsu('tallennaMateriaalit', { evaste: tero, runko: { id, materiaalit: [{ tyyppi: 'LOGO', nimi: 'V', url: 'http://x.fi/a.png' }] } })).statusCode, 400);
  const jarjestys = await kutsu('tallennaMateriaalit', { evaste: tero, runko: { id, materiaalit: [
    { tyyppi: 'LOGO', nimi: 'Drive', url: 'https://drive.google.com/uc?id=1' }, ...lista
  ] } });
  assert.equal(jarjestys.statusCode, 200, JSON.stringify(jarjestys.body));
  assert.deepEqual(jarjestys.body.materiaalit.map((m) => m.nimi), ['Drive', 'Sponsori', 'Kutsu']);

  // Julkinen malli ja KISANSPEKSIT näkevät saman listan.
  const malli = await kutsu('kisa', { evaste: tero, kysely: { id } });
  assert.deepEqual(malli.body.materiaalit.map((m) => m.url), jarjestys.body.materiaalit.map((m) => m.url));

  // Toisen järjestäjän sillä välin lataama rivi säilyy, kun selain tallentaa vanhan listan (tunnetut).
  const nahty = jarjestys.body.materiaalit;
  const toinen = await kutsu('lataaMateriaali', { evaste: tero, runko: { id, tyyppi: 'LOGO', nimi: 'Uusi', tiedosto: b64(Buffer.concat([PNG, Buffer.from('u')])) } });
  assert.equal(toinen.statusCode, 200);
  const vanhaLista = await kutsu('tallennaMateriaalit', { evaste: tero, runko: { id, tunnetut: nahty.map((m) => m.id), materiaalit: [nahty[1], nahty[0], nahty[2]] } });
  assert.deepEqual(vanhaLista.body.materiaalit.map((m) => m.nimi), ['Sponsori', 'Drive', 'Uusi', 'Kutsu']);
  assert.equal(blob.tiedostot.size, 3);
  const uusiUrl = vanhaLista.body.materiaalit.find((m) => m.nimi === 'Uusi').url;
  const ilmanUutta = vanhaLista.body.materiaalit.filter((m) => m.nimi !== 'Uusi');
  await kutsu('tallennaMateriaalit', { evaste: tero, runko: { id, materiaalit: ilmanUutta } });
  // Juuri ladattu tiedosto jää Blobiin siivousta varten, vaikka rivi poistettiin.
  assert.equal(blob.tiedostot.size, 3);
  assert.ok(!(await kutsu('kisa', { evaste: tero, kysely: { id } })).body.materiaalit.some((m) => m.url === uusiUrl));

  // Poisto: rivi pois ja (yli 2 min sitten ladattu) tiedosto pois Blobista heti.
  for (const t of blob.tiedostot.values()) t.uploadedAt = new Date(Date.now() - 5 * 60 * 1000);
  const poisto = await kutsu('tallennaMateriaalit', { evaste: tero, runko: { id, materiaalit: ilmanUutta.filter((m) => m.nimi !== 'Sponsori') } });
  assert.deepEqual(poisto.body.materiaalit.map((m) => m.nimi), ['Drive', 'Kutsu']);
  // Sponsorin tiedosto poistettiin heti; edellisellä kerralla jäänyt viittaamaton tiedosto odottaa tunnin siivousta.
  assert.deepEqual([...blob.tiedostot.keys()].map((p) => p.slice(-3)).sort(), ['pdf', 'png']);
  assert.ok(blob.tiedostot.has(`materiaalit/${uusiUrl.split('=')[1]}`));
  const [loki] = await kanta.kysy("select vanha, uusi from muutosloki where taulu = 'materiaali' order by id desc limit 1");
  assert.equal(loki.vanha.length, 3);
  assert.equal(loki.uusi.length, 2);
});
