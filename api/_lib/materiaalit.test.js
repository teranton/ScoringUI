import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MATERIAALI_OSOITE } from '../../src/utils/omatMateriaalit.js';
import { MateriaaliVirhe, asetaBlob, lueMateriaali, siivoaMateriaalit, tallennaMateriaali, tarkistaTiedosto } from './materiaalit.js';
import { PDF, PNG, SVG, muistiBlob } from './materiaalitTesti.js';

const b64 = (b) => b.toString('base64');
const virhe = (fn, status) => assert.throws(fn, (e) => e instanceof MateriaaliVirhe && e.status === status);

test('tarkistaTiedosto: muoto sisällöstä, SVG ja väärä laji pois, kokoraja', () => {
  const png = tarkistaTiedosto(b64(PNG), 'LOGO');
  assert.equal(png.paate, 'png');
  assert.match(png.tiiviste, /^[0-9a-f]{32}$/);
  assert.equal(tarkistaTiedosto(`data:image/png;base64,${b64(PNG)}`, 'LOGO').tiiviste, png.tiiviste);
  assert.equal(tarkistaTiedosto(b64(PDF), 'OHJE').paate, 'pdf');
  virhe(() => tarkistaTiedosto(b64(PDF), 'LOGO'), 415);
  virhe(() => tarkistaTiedosto(b64(SVG), 'LOGO'), 415);
  virhe(() => tarkistaTiedosto(b64(SVG), 'OHJE'), 415);
  virhe(() => tarkistaTiedosto('', 'LOGO'), 400);
  virhe(() => tarkistaTiedosto('ei base64:ää!', 'LOGO'), 400);
  const iso = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
  virhe(() => tarkistaTiedosto(b64(iso), 'LOGO'), 413);
  virhe(() => tarkistaTiedosto(b64(Buffer.concat([PDF, Buffer.alloc(4 * 1024 * 1024)])), 'OHJE'), 413);
});

test('tallennus, luku ja siivous Blobissa', async () => {
  const blob = muistiBlob();
  asetaBlob(blob);
  const vanhaToken = process.env.BLOB_READ_WRITE_TOKEN;
  try {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    await assert.rejects(tallennaMateriaali('k1', tarkistaTiedosto(b64(PNG), 'LOGO')), (e) => e.status === 503);
    process.env.BLOB_READ_WRITE_TOKEN = 'testi';

    const logo = await tallennaMateriaali('k1', tarkistaTiedosto(b64(PNG), 'LOGO'));
    const ohje = await tallennaMateriaali('k1', tarkistaTiedosto(b64(PDF), 'OHJE'));
    assert.ok(logo.startsWith(`${MATERIAALI_OSOITE}k1/`) && logo.endsWith('.png'));
    const [polku] = [...blob.tiedostot.keys()];
    assert.match(polku, /^materiaalit\/k1\/[0-9a-f]{32}\.png$/);
    assert.equal(blob.tiedostot.get(polku).contentType, 'image/png');
    assert.equal(blob.tiedostot.get(polku).access, 'private');
    await assert.rejects(tallennaMateriaali('../k', tarkistaTiedosto(b64(PNG), 'LOGO')), (e) => e.status === 400);

    const luettu = await lueMateriaali(logo.slice(MATERIAALI_OSOITE.length));
    assert.equal(luettu.contentType, 'image/png');
    assert.deepEqual(Buffer.from(await new Response(luettu.stream).arrayBuffer()), PNG);
    assert.equal(await lueMateriaali('k1/../x.png'), null);

    // Keskeytynyt lataus (ei viitattu) jää tunniksi; listalta poistettu poistuu heti, paitsi juuri ladattu.
    await tallennaMateriaali('k1', tarkistaTiedosto(b64(Buffer.concat([PNG, Buffer.from('x')])), 'LOGO'));
    assert.equal(blob.tiedostot.size, 3);
    assert.deepEqual(await siivoaMateriaalit('k1', { vanhat: [logo, ohje], uudet: [ohje] }), []);
    const poistetut = await siivoaMateriaalit('k1', { vanhat: [logo, ohje, 'https://drive.google.com/uc?id=1'], uudet: [ohje], nyt: Date.now() + 3 * 60 * 1000 });
    assert.equal(poistetut.length, 1);
    assert.equal(blob.tiedostot.size, 2);
    assert.ok(!blob.tiedostot.has(polku));
    const tunninPaasta = await siivoaMateriaalit('k1', { uudet: [ohje], nyt: Date.now() + 2 * 3600 * 1000 });
    assert.equal(tunninPaasta.length, 1);
    assert.deepEqual([...blob.tiedostot.keys()].map((p) => p.slice(-3)), ['pdf']);
  } finally {
    if (vanhaToken === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
    else process.env.BLOB_READ_WRITE_TOKEN = vanhaToken;
    asetaBlob(null);
  }
});
