import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { esimerkkiKilpailut } from '../data/esimerkkiData.js';
import { kisanValilehdet, vientiTiedostonNimi, lisaaOdottavat } from './vienti.js';
import { luoXlsx, valilehdenNimi, sarakeKirjain, crc32 } from './xlsx.js';

const kisa = (rooli) => {
  const k = esimerkkiKilpailut().find((x) => x.kilpailu.tyyppi === 'COMPAK');
  return { ...k, rooli };
};
const lehti = (lehdet, nimi) => lehdet.find((l) => l.nimi === nimi);

/** Lukee ZIP:n keskushakemiston ja purkaa tiedostot (tallennettu tai deflate). */
function pura(tavut) {
  const dv = new DataView(tavut.buffer, tavut.byteOffset, tavut.byteLength);
  let loppu = tavut.length - 22;
  while (dv.getUint32(loppu, true) !== 0x06054b50) loppu--;
  const maara = dv.getUint16(loppu + 10, true);
  let p = dv.getUint32(loppu + 16, true);
  const tiedostot = {};
  for (let i = 0; i < maara; i++) {
    assert.equal(dv.getUint32(p, true), 0x02014b50);
    const tapa = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const koko = dv.getUint32(p + 20, true);
    const nimenPituus = dv.getUint16(p + 28, true);
    const siirtyma = dv.getUint32(p + 42, true);
    const nimi = new TextDecoder().decode(tavut.subarray(p + 46, p + 46 + nimenPituus));
    const alku = siirtyma + 30 + dv.getUint16(siirtyma + 26, true) + dv.getUint16(siirtyma + 28, true);
    const raaka = tavut.subarray(alku, alku + koko);
    const data = tapa === 8 ? new Uint8Array(inflateRawSync(raaka)) : raaka;
    assert.equal(crc32(data), crc, nimi);
    tiedostot[nimi] = new TextDecoder().decode(data);
    p += 46 + nimenPituus + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  return tiedostot;
}

test('tulossyöttö ei saa Sportti-ID:tä, huomioita, ilmoittautumisia, maksuja eikä käyttöoikeuksia', () => {
  const lehdet = kisanValilehdet(kisa('tulossyotto'));
  const nimet = lehdet.map((l) => l.nimi);
  assert.ok(nimet.includes('Osallistujat') && nimet.includes('Tulokset') && nimet.includes('Aikataulu'));
  for (const n of ['Ilmoittautumiset', 'Saapuminen', 'Kassa', 'Käyttöoikeudet']) assert.ok(!nimet.includes(n), n);
  const o = lehti(lehdet, 'Osallistujat');
  assert.ok(!o.otsikot.includes('Sportti-ID') && !o.otsikot.includes('Huom'));
  const kaikki = JSON.stringify(lehdet);
  for (const os of kisa('tulossyotto').osallistujat) assert.ok(!kaikki.includes(os.sporttiId), 'Sportti-ID vuoti');
});

test('toimisto saa ilmoittautumiset ja maksut, ei käyttöoikeuksia; omistaja ja pääkäyttäjä saavat ne', () => {
  const toimisto = kisanValilehdet(kisa('toimisto')).map((l) => l.nimi);
  assert.ok(toimisto.includes('Ilmoittautumiset') && toimisto.includes('Saapuminen') && !toimisto.includes('Käyttöoikeudet'));
  assert.ok(lehti(kisanValilehdet(kisa('toimisto')), 'Osallistujat').otsikot.includes('Sportti-ID'));
  assert.ok(kisanValilehdet(kisa('omistaja')).some((l) => l.nimi === 'Käyttöoikeudet'));
  assert.ok(kisanValilehdet(kisa('tulossyotto'), { paakayttaja: true }).some((l) => l.nimi === 'Käyttöoikeudet'));
});

test('osallistujien TULOS on kaava, jonka arvo on asemien summa; tulokset samat kuin tulosmoduulissa', () => {
  const k = kisa('toimisto');
  const lehdet = kisanValilehdet(k);
  const o = lehti(lehdet, 'Osallistujat');
  const t = o.otsikot.indexOf('TULOS');
  const eka = o.otsikot.indexOf('1');
  const rivi = o.rivit[0];
  const summa = rivi.slice(eka, t).reduce((s, v) => s + (typeof v === 'number' ? v : 0), 0);
  assert.equal(rivi[t].arvo, summa);
  assert.match(rivi[t].kaava, new RegExp(`^SUM\\(${sarakeKirjain(eka)}2:${sarakeKirjain(t - 1)}2\\)$`));
  const tulokset = lehti(lehdet, 'Tulokset');
  assert.equal(tulokset.rivit[0][0], 1);
  const tulosSarake = tulokset.otsikot.indexOf('Tulos');
  const parhaat = Math.max(...o.rivit.map((r) => r[t].arvo));
  assert.equal(tulokset.rivit[0][tulosSarake], parhaat);
});

test('xlsx-paketti: kelvollinen zip, välilehdet ja otsikot paikallaan', async () => {
  for (const pakkaus of [true, false]) {
    const lehdet = kisanValilehdet(kisa('omistaja'));
    const tiedostot = pura(await luoXlsx(lehdet, { pakkaus }));
    assert.ok(tiedostot['[Content_Types].xml'].includes('/xl/worksheets/sheet1.xml'));
    assert.ok(tiedostot['xl/workbook.xml'].includes('name="Osallistujat"'));
    const s2 = tiedostot['xl/worksheets/sheet2.xml'];
    assert.match(s2, /<f>SUM\(/);
    assert.match(s2, /<is><t>Nimi<\/t><\/is>/);
    assert.equal(Object.keys(tiedostot).filter((n) => n.startsWith('xl/worksheets/')).length, lehdet.length);
  }
});

test('välilehden ja tiedoston nimet siistitään', () => {
  const k = new Set();
  assert.equal(valilehdenNimi('A/B: [C]?', k), 'A B   C');
  assert.equal(valilehdenNimi('a b   c', k), 'a b   c 2');
  assert.equal(valilehdenNimi('x'.repeat(40), k).length, 31);
  assert.equal(sarakeKirjain(0), 'A');
  assert.equal(sarakeKirjain(27), 'AB');
  assert.equal(vientiTiedostonNimi({ nimi: 'SM: Compak / 2027.', alku: '2027-05-15' }), 'SM Compak 2027 2027-05-15.xlsx');
});

test('lähettämättömät tulokset ovat mukana ja asetukset jäävät tekstiksi', () => {
  const k = kisa('toimisto');
  k.kilpailu = { ...k.kilpailu, asetukset: { ...k.kilpailu.asetukset, ALOITUS_AIKA: '9.30', OSALLISTUMISMAKSU: 45, TYHJA: ' ' } };
  const o = k.osallistujat[0];
  const lehdet = kisanValilehdet(lisaaOdottavat(k, [{ osallistujaId: o.id, asemaNro: 1, osumat: 7 }, { osallistujaId: o.id, asemaNro: 2, osumat: null }]));
  const os = lehti(lehdet, 'Osallistujat');
  const eka = os.otsikot.indexOf('1');
  assert.equal(os.rivit[0][eka], 7);
  assert.equal(os.rivit[0][eka + 1], null);
  const asetus = (a) => lehti(lehdet, 'Kilpailu').rivit.find((r) => r[0] === a)?.[1];
  assert.equal(asetus('ALOITUS_AIKA'), '9.30');
  assert.equal(asetus('OSALLISTUMISMAKSU'), 45);
  assert.equal(asetus('TYHJA'), ' ');
  assert.match(asetus('Lähettämättömiä tuloksia'), /^2 /);
});
