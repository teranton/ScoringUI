import { test } from 'node:test';
import assert from 'node:assert/strict';
import { luoApiVarasto, muunnaKisa } from './apiVarasto.js';

const MALLI = {
  rooli: 'kirjuri',
  kilpailu: { id: 'k1', nimi: 'Testi', tyyppi: 'SPORTING', asetukset: {}, versio: 3 },
  layoutit: [{ nro: 1, nimi: 'A', paiva: 1 }],
  asemat: [{ nro: 1, layout_nro: 1, maks: 10, toiseksi_paras: false }],
  osallistujat: [
    { id: 7, numero: 1, nimi: 'Virtanen Matti', sarja: 'Y', seura: 'HSA', ryhma: 1, tila: 'MUKANA', versio: 2, tulokset: { 1: 9 }, tulosVersiot: { 1: 4 }, ratko1: 5 },
    { id: 8, numero: 2, nimi: 'Laine Anna', sarja: 'N', tila: 'PERUTTU', versio: 1, tulokset: {} }
  ],
  aikataulu: [{ paiva: 1, layout_nro: 1, jarjestys: 0, aika: '09:15', ryhma: 1, aloitusasema: 2 }],
  ilmoittautumiset: [
    { id: 1, lahde: 'SUOMISPORT', nimi: 'Virtanen Matti', osallistuja_id: 7, maksu_tarkistettava: true },
    { id: 2, lahde: 'LOMAKE', nimi: 'Uusi', luotu: '2027-01-01T10:00:00Z' }
  ],
  saapumiset: [{ osallistuja_id: 7, saapunut: '2027-05-15T07:00:00Z', maksutapa: 'KORTTI', summa: 45 }],
  jasenet: [{ sahkoposti: 'a@b.fi', rooli: 'kirjuri' }]
};

test('API:n malli muunnetaan näkymien muotoon', () => {
  const k = muunnaKisa(MALLI);
  assert.equal(k.rooli, 'tulossyotto');
  assert.deepEqual(k.asemat[0], { nro: 1, layoutNro: 1, maks: 10, toinenParas: false, nimi: '' });
  assert.deepEqual(k.tulokset['7:1'], { osumat: 9, versio: 4 });
  assert.deepEqual(k.ratkot[7], { ratko1: 5, ratko2: null });
  assert.equal(k.osallistujat[0].lahde, 'SUOMISPORT');
  assert.equal(k.osallistujat[0].huom, 'Tarkista maksu');
  assert.equal(k.osallistujat[1].peruttu, true);
  assert.equal(k.saapumiset[8].peruttu, true);
  assert.equal(k.saapumiset[7].maksutapa, 'KORTTI');
  assert.deepEqual(k.aikataulu[0], { paiva: 1, layoutNro: 1, aika: '9.15', ryhma: 1, asema: '2', osallistujaId: null, jarjestys: 0 });
  assert.deepEqual(k.ilmoittautumiset.map((i) => i.id), [2]);
  assert.equal(k.jasenet[0].rooli, 'tulossyotto');
});

test('tulokset lähtevät API:n muodossa ja uudelleenlähetys kuitataan', async (t) => {
  const pyynnot = [];
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    pyynnot.push({ url, runko: o.body ? JSON.parse(o.body) : null, otsakkeet: o.headers });
    return { ok: true, status: 200, json: async () => ({ tallennetut: [{ avain: 'a', versio: 5 }], ristiriidat: [{ avain: 'b', osallistuja_id: 7, asema_nro: 1, nykyinen: { osumat: 8, versio: 6 } }], ohitetut: [{ avain: 'c' }] }) };
  });
  const v = luoApiVarasto();
  const r = await v.tallennaTulokset('k1', [
    { osallistujaId: 7, asemaNro: 1, osumat: 9, versio: 4, avain: 'a' },
    { osallistujaId: 7, asemaNro: 1, osumat: 7, versio: 4, avain: 'b' },
    { osallistujaId: 8, asemaNro: 1, osumat: 3, versio: 0, avain: 'c' }
  ]);
  assert.match(pyynnot[0].url, /toiminto=tallennaTulokset/);
  assert.equal(pyynnot[0].otsakkeet['X-Hallinta'], '1');
  assert.deepEqual(pyynnot[0].runko.muutokset[0], { osallistuja_id: 7, asema_nro: 1, osumat: 9, versio: 4, avain: 'a' });
  assert.deepEqual(r.tallennetut, [{ avain: 'a', versio: 5 }, { avain: 'c', versio: null }]);
  assert.deepEqual(r.ristiriidat[0], { avain: 'b', osallistujaId: 7, asemaNro: 1, nykyinen: { osumat: 8, versio: 6 } });
});

test('arvovirhe (400) palautetaan virheenä eikä kaada jonoa', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 400, json: async () => ({ error: 'Tulos 30 ei sovi' }) }));
  const r = await luoApiVarasto().tallennaTulokset('k1', [{ osallistujaId: 7, asemaNro: 1, osumat: 30, versio: 0, avain: 'x' }]);
  assert.deepEqual(r.virheet, [{ avain: 'x', viesti: 'Tulos 30 ei sovi' }]);
});

test('400 erässä: muutokset lähetetään yksitellen, ja vain virheellinen hylätään', async (t) => {
  const erat = [];
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const { muutokset } = JSON.parse(o.body);
    erat.push(muutokset.length);
    if (muutokset.some((m) => m.osumat > 10)) return { ok: false, status: 400, json: async () => ({ error: 'yli maksimin' }) };
    return { ok: true, status: 200, json: async () => ({ tallennetut: muutokset.map((m) => ({ avain: m.avain, versio: 1 })), ristiriidat: [], ohitetut: [] }) };
  });
  const r = await luoApiVarasto().tallennaTulokset('k1', [
    { osallistujaId: 7, asemaNro: 1, osumat: 9, versio: 0, avain: 'a' },
    { osallistujaId: 8, asemaNro: 1, osumat: 30, versio: 0, avain: 'b' }
  ]);
  assert.deepEqual(erat, [2, 1, 1]);
  assert.deepEqual(r.tallennetut, [{ avain: 'a', versio: 1 }]);
  assert.deepEqual(r.virheet, [{ avain: 'b', viesti: 'yli maksimin' }]);
});

test('numeroiden vaihto: vaihtuvat numerot tyhjennetään ensin', async (t) => {
  const rungot = [];
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    if (url.includes('toiminto=kisa&')) return { ok: true, status: 200, json: async () => MALLI };
    const runko = JSON.parse(o.body);
    rungot.push(runko.rivit);
    return { ok: true, status: 200, json: async () => ({ osallistujat: [], ristiriidat: [] }) };
  });
  await luoApiVarasto().tallennaJarjestys('k1', [{ id: 7, numero: 2, ryhma: 1 }, { id: 8, numero: 1, ryhma: 1 }]);
  assert.deepEqual(rungot[0], [{ id: 7, numero: null }, { id: 8, numero: null }]);
  assert.deepEqual(rungot[1], [{ id: 7, numero: 2, ryhma: 1 }, { id: 8, numero: 1, ryhma: 1 }]);
});
