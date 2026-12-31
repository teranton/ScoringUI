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

test('kisan lataus hakee seurojen lyhenteet kerran; Kiti-lähetys erissä juoksevin rivinumeroin', async (t) => {
  const pyynnot = [];
  t.mock.method(globalThis, 'fetch', async (url, o = {}) => {
    const toiminto = new URL(url, 'http://x').searchParams.get('toiminto');
    pyynnot.push(toiminto);
    if (toiminto === 'seurat') return { ok: true, status: 200, json: async () => ({ seurat: [{ id: 1, nimi: 'Nokian Seudun Ampujat', lyhenne: 'NoSA' }] }) };
    if (toiminto === 'kisa') return { ok: true, status: 200, json: async () => MALLI };
    if (toiminto === 'kitiLahetys') {
      const { rivit } = JSON.parse(o.body);
      return { ok: true, status: 200, json: async () => ({ osoite: 'https://kiti-testi.ampumaurheiluliitto.fi', tulokset: rivit.map((_, i) => ({ rivi: i + 1, ok: true })) }) };
    }
    return { ok: false, status: 404, json: async () => ({ error: 'Tuntematon toiminto' }) };
  });
  const v = luoApiVarasto();
  const k = await v.kilpailu('k1');
  await v.kilpailu('k1');
  assert.equal(k.seuraLyhenteet['nokian seudun ampujat'], 'NoSA');
  assert.equal(pyynnot.filter((p) => p === 'seurat').length, 1);
  const r = await v.kitiLahetys('k1', 5, Array.from({ length: 85 }, () => ({ sport_id: '1' })));
  assert.equal(pyynnot.filter((p) => p === 'kitiLahetys').length, 6);
  assert.deepEqual([r.tulokset.length, r.tulokset[84].rivi], [85, 85]);
  await assert.rejects(() => v.mobiiliTila('k1'), /ei ole vielä käytössä/);
});

test('Kiti-lähetys: keskeytynyt erä palauttaa lähetetyt ja merkitsee loput lähettämättömiksi', async (t) => {
  let erat = 0;
  t.mock.method(globalThis, 'fetch', async (url, o = {}) => {
    erat++;
    if (erat === 2) return { ok: false, status: 502, json: async () => ({ error: 'Kitiin ei saada yhteyttä' }) };
    const { rivit } = JSON.parse(o.body);
    return { ok: true, status: 200, json: async () => ({ osoite: 'x', tulokset: rivit.map((_, i) => ({ rivi: i + 1, ok: true })) }) };
  });
  const r = await luoApiVarasto().kitiLahetys('k1', 5, Array.from({ length: 90 }, () => ({ sport_id: '1' })));
  assert.equal(r.tulokset.filter((x) => x.ok).length, 15);
  assert.equal(r.tulokset.filter((x) => x.tuntematon).length, 15);
  assert.equal(r.tulokset.filter((x) => x.lahettamatta).length, 60);
  assert.equal(r.tulokset[30].rivi, 31);
  assert.match(r.keskeytyi, /yhteyttä/);
});

test('tulostila DSQ menee Kitiin koodina DQF', async () => {
  const { kitiRivit } = await import('../logiikka/kiti.js');
  const k = muunnaKisa({ ...MALLI, osallistujat: [{ ...MALLI.osallistujat[0], tulostila: 'DSQ' }] });
  assert.equal(kitiRivit(k).rivit[0].result_code, 'DQF');
});

test('mobiilikirjaus: tietokannan kirjaus*-toiminnot näkymän malliin', async (t) => {
  const pyynnot = [];
  t.mock.method(globalThis, 'fetch', async (url, o = {}) => {
    const q = new URL(url, 'http://x').searchParams;
    const toiminto = q.get('toiminto');
    pyynnot.push([toiminto, o.body ? JSON.parse(o.body) : null]);
    const vastaus = {
      kisa: { ...MALLI, kilpailu: { ...MALLI.kilpailu, tyyppi: 'COMPAK' } },
      seurat: { seurat: [] },
      kirjausTila: { nollattu: 'n1', poistetut: '', laitteet: [{ tyyppi: 'rata', numero: 2, laitteenNimi: 'Puhelin', haltija: true, otettu: 'klo 9', paperilla: '', linjaPaivitetty: 'klo 10' }] },
      kirjausKortit: { kortit: [{ valilehti: 'MOBIILI Rata 2', sarake: 2, nro: 1, nimi: 'Virtanen Matti', tulos: 20, valmis: true, paivitetty: 'klo 10' }, { sarake: 2, nro: 2, tulos: 3, valmis: false }] },
      kirjausKoodit: { tapa: 'rata', koodit: [{ tyyppi: 'rata', numero: 1, nimi: 'A', linkki: 'L1', pin: '1111' }, { tyyppi: 'rata', numero: 2, nimi: 'B', linkki: 'L2', pin: '2222' }] },
      kirjausPinVirheet: { numero: 2, nollattu: true },
      kirjausPoistettuKiekko: { poistetut: '2/3', kortteja: 4, paivitetyt: [{}, {}], tarkistettavat: [], nollaksiJaaneet: [] },
      kirjausPaperi: { tyyppi: 'rata', numero: 2, paperilla: 'x' }
    }[toiminto];
    return { ok: true, status: 200, json: async () => vastaus };
  });
  const v = luoApiVarasto();
  await v.kilpailu('k1');
  const tila = await v.mobiiliTila('k1');
  assert.deepEqual([tila.nollattu, tila.laitteet['rata:2'].nimi, tila.laitteet['rata:2'].kortteja, tila.laitteet['rata:2'].valmiita], ['n1', 'Puhelin', 2, 1]);
  assert.deepEqual((await v.mobiiliKoodit('k1')).map((k) => [k.kohde, k.linkki]), [['rata:1', 'L1'], ['rata:2', 'L2']]);
  assert.deepEqual(await v.vaihtoPinit('k1'), [{ kohde: 'rata:2', pin: '2222', avattu: true }]);
  const p = await v.poistaKiekot('k1', '2/3');
  assert.deepEqual([p.kortteja, p.paivitetyt], [4, 2]);
  await v.tallennaPaperitila('k1', 'rata:2', true);
  assert.deepEqual(pyynnot.find(([t2]) => t2 === 'kirjausPaperi')[1], { id: 'k1', numero: 2, paalle: true });
});

test('maksun tarkistus säilyy, kun osallistujan rivi tallennetaan uudelleen', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, o = {}) => {
    const toiminto = new URL(url, 'http://x').searchParams.get('toiminto');
    if (toiminto === 'kisa') return { ok: true, status: 200, json: async () => MALLI };
    if (toiminto === 'seurat') return { ok: true, status: 200, json: async () => ({ seurat: [] }) };
    const { rivit } = JSON.parse(o.body);
    return { ok: true, status: 200, json: async () => ({ osallistujat: rivit.map((r) => ({ ...MALLI.osallistujat[0], ...r, huom: '', versio: 3 })), ristiriidat: [] }) };
  });
  const { maksettuEnnakkoon } = await import('../logiikka/saapuminen.js');
  const v = luoApiVarasto();
  const k = await v.kilpailu('k1');
  assert.equal(maksettuEnnakkoon(k.osallistujat[0]), false);
  const uusi = await v.paivitaOsallistuja('k1', { id: 7, versio: 2, peruttu: false });
  assert.equal(maksettuEnnakkoon(uusi), false);
});

test('ratko tallentuu kirjuritason toiminnolla, ja versio päivittyy', async (t) => {
  const pyynnot = [];
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const toiminto = new URL(url, 'http://x').searchParams.get('toiminto');
    pyynnot.push({ toiminto, runko: o?.body ? JSON.parse(o.body) : null });
    if (toiminto === 'kisa') return { ok: true, status: 200, json: async () => MALLI };
    if (toiminto === 'seurat') return { ok: true, status: 200, json: async () => ({ seurat: [] }) };
    return { ok: true, status: 200, json: async () => ({ osallistujat: [{ id: 7, versio: 9, ratko1: 6, ratko2: null }], ristiriidat: [] }) };
  });
  const v = luoApiVarasto();
  const r = await v.tallennaRatko('k1', 7, { ratko1: 6 });
  const lahto = pyynnot.find((p) => p.toiminto === 'tallennaRatkot');
  assert.equal(lahto.runko.rivit[0].id, 7);
  assert.equal(lahto.runko.rivit[0].ratko1, 6);
  assert.ok(!pyynnot.some((p) => p.toiminto === 'tallennaOsallistujat'));
  assert.deepEqual(r, { ratko1: 6, ratko2: null, osallistuja: { id: 7, versio: 9 } });
});

test('Compak-linjan tauot, vapaat numerot ja aloitustuomarit säilyvät tallennuksessa ja latauksessa', async (t) => {
  const pyynnot = [];
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const toiminto = new URL(url, 'http://x').searchParams.get('toiminto');
    pyynnot.push({ toiminto, runko: o?.body ? JSON.parse(o.body) : null });
    if (toiminto === 'kisa') return { ok: true, status: 200, json: async () => MALLI };
    if (toiminto === 'seurat') return { ok: true, status: 200, json: async () => ({ seurat: [] }) };
    return { ok: true, status: 200, json: async () => ({ rivit: 3 }) };
  });
  await luoApiVarasto().tallennaAikataulu('k1', [
    { paiva: 1, layoutNro: 1, aika: '9.00', osallistujaId: 7, tuomari: true },
    { paiva: 1, layoutNro: 1, aika: '9.03', osallistujaId: null, numero: 2 },
    { paiva: 1, layoutNro: 1, aika: '9.06', tauko: true, teksti: 'TAUKO' }
  ]);
  const rivit = pyynnot.find((p) => p.toiminto === 'tallennaAikataulu').runko.rivit;
  assert.equal(rivit[0].tuomari, true);
  assert.equal(rivit[0].nimi, 'Virtanen Matti');
  assert.deepEqual([rivit[1].numero, rivit[1].osallistuja_id, rivit[1].tuomari], [2, null, false]);
  assert.deepEqual([rivit[2].tauko, rivit[2].teksti, rivit[2].jarjestys], [true, 'TAUKO', 2]);

  const k = muunnaKisa({ ...MALLI, aikataulu: rivit.map((r) => ({ ...r, aika: `${r.aika}:00` })).reverse() });
  assert.deepEqual(k.aikataulu.map((p) => [p.jarjestys, !!p.tauko, !!p.tuomari, p.numero ?? null]), [[0, false, true, null], [1, false, false, 2], [2, true, false, null]]);
});

test('taulukosta tuotu pelkän nimen rivi ilman aikaa säilyy, kun aikataulu tallennetaan uudelleen', async (t) => {
  const pyynnot = [];
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const toiminto = new URL(url, 'http://x').searchParams.get('toiminto');
    pyynnot.push({ toiminto, runko: o?.body ? JSON.parse(o.body) : null });
    if (toiminto === 'kisa') return { ok: true, status: 200, json: async () => MALLI };
    if (toiminto === 'seurat') return { ok: true, status: 200, json: async () => ({ seurat: [] }) };
    return { ok: true, status: 200, json: async () => ({ rivit: 1 }) };
  });
  const k = muunnaKisa({ ...MALLI, aikataulu: [{ paiva: 1, layout_nro: 1, jarjestys: 0, aika: null, osallistuja_id: null, numero: 41, nimi: 'Vieras Ville' }] });
  assert.deepEqual([k.aikataulu[0].aika, k.aikataulu[0].numero, k.aikataulu[0].nimi], ['', 41, 'Vieras Ville']);
  await luoApiVarasto().tallennaAikataulu('k1', k.aikataulu.map((p) => ({ ...p, tuomari: true })));
  const rivi = pyynnot.find((p) => p.toiminto === 'tallennaAikataulu').runko.rivit[0];
  assert.deepEqual([rivi.aika, rivi.numero, rivi.nimi, rivi.osallistuja_id, rivi.tuomari], [null, 41, 'Vieras Ville', null, true]);
});

test('vanhentunut istunto (401) kertoo sovellukselle, uloskirjautuminen ja istunnon tarkistus eivät', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 401, json: async () => ({ error: 'Kirjaudu sisään' }) }));
  const v = luoApiVarasto();
  let kerrat = 0;
  const tiedot = [];
  const peru = v.kunIstuntoVanhenee((t) => { kerrat += 1; tiedot.push(t); });
  await assert.rejects(v.kilpailut(), /vanhentunut/);
  assert.equal(kerrat, 1);
  assert.deepEqual(tiedot, [{ luku: true }]);
  assert.equal(await v.istunto(), null);
  await assert.rejects(v.kirjauduUlos());
  await assert.rejects(v.kirjaudu({ idToken: 'x' }));
  assert.equal(kerrat, 1);
  peru();
  await assert.rejects(v.kilpailut());
  assert.equal(kerrat, 1);
});

test('403 ei ole vanhentunut istunto', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 403, json: async () => ({ error: 'Ei oikeutta' }) }));
  const v = luoApiVarasto();
  let kerrat = 0;
  const peru = v.kunIstuntoVanhenee(() => { kerrat += 1; });
  await assert.rejects(v.kilpailut(), /Ei oikeutta/);
  assert.equal(kerrat, 0);
  peru();
});
