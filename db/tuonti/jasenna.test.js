// Keksityt rivit vanhojen taulukoiden muodoista (ei oikeita henkilötietoja).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jasennaKilpailu, parsiAmpujat, parsiJoukkueet, paatteleLaji, paatteleAsemienPaivat } from './jasenna.js';
import { tarkistaMalli, vertaaTietokantaan } from './tarkista.js';
import { parsiRekisteri, valitseTuotavat, onTuotavaValilehti, haeTilannekuva, rajaaSarakkeet, isoPaiva } from './lue.js';

const speksitUusi = [
  ['', '', '', '', '', 'Asema', 'Maks', 'Toiseksi paras'],
  ['Selite', 'Avain', 'Arvo', 'Ohje', '', '1', '25', ''],
  ['Kilpailutyyppi', 'KILPAILUTYYPPI', 'COMPAK', '', '', '2', '25', ''],
  ['Status', 'KILPAILUNSTATUS', 'FINISHED', 'KILPAILUNSTATUS', '', '3', '25'],
  ['Radan nimi', 'RATA1_NIMI', 'Pohjoinen'],
  ['', 'RATA2_NIMI', 'Etelä'],
  ['', 'OHJE:', 'Kartta', 'https://example.invalid/kartta']
];

const speksitVanha = [
  ['', '', '', '', '', '', '', '', '', 'TulosMaksimit'],
  ['OSALLISTUJAT', '145', '', '', 'Compak määrittelyt', '', '', '', '', 'Layout'],
  ['', '', '', '', 'LAYOUT/KISA', '3', 'RATA1_NIMI', 'RATA 1', '', '1', '25'],
  ['', '', '', '', 'ALOITUS_AIKA', '09:00:00', 'RATA2_NIMI', 'RATA 2', '', '2', '25'],
  ['Ei tuomaroivat:', 'Y66, Y73', '', '', '', '', '', '', '', '3', '25']
];

// Päävälilehti: otsikko rivillä 2, B = satunnaisluku, C = maksu (ei tuoda), vapaa paikka ja aloitustuomari.
const paa = [
  [],
  ['NRO', '', 'Maksu', 'NIMI', 'SARJA', 'SEURA', 'TULOS', '1', '2', '3', 'TULOS YHT.', 'Ratko1', 'Ratko2', 'Keskiarvo', 'RYHMÄ'],
  ['1', '0,98', 'TRUE', 'Testaaja Aino\u200B', 'Y', 'SEURA1', '70', '23', '24', '23', '70', '6', '', '23,3', '1'],
  ['2', '0,12', 'Korttimaksu', 'Kokeilija Bertta', 'N', 'SEURA2', '70', '24', '23', '23', '70', '5', '', '23,3', '1'],
  ['3', '0,55', '', '3', '', '', '', '', '', '', '', '', '', '', '1'],
  ['4', '0,40', '', 'Esimerkki Cecilia', 'Y', '', '0', 'DNS', '', '', '0', '', '', '', '1']
];

const tuloksetY = [
  [],
  ['', 'SIJOITUS', 'NIMI', 'SARJA', 'SEURA', 'TULOS', '1', '2', '3', 'TULOS ', 'RATKO'],
  ['', '', '', '', '', '70,00', '23,5', '23,5', '23', '70'],
  ['', '1', 'Testaaja Aino', 'Y', 'SEURA1', '70', '23', '24', '23', '70', '6'],
  ['', '2', 'Kokeilija Bertta', 'N', 'SEURA2', '70', '24', '23', '23', '70', '5']
];

const joukkue = [
  ['SIJA', 'JOUKKUE', 'AMPUJA', 'SARJA', '1', '2', '3', 'TULOS YHT.'],
  ['1', 'SEURA1', '', 'Y', '47', '47', '46', '140'],
  ['', '', 'Testaaja Aino', 'Y', '23', '24', '23', '70'],
  ['', '', 'Kokeilija Bertta', 'N', '24', '23', '23', '70']
];

const kuva = (valilehdet, rekisteri = {}) => ({
  versio: 1,
  haettu: '2026-12-24T00:00:00.000Z',
  rekisteri: { id: '2025_99', nimi: 'Testikisa Compak', alku: '2025-05-01', sheetId: 'abc', ...rekisteri },
  taulukko: { nimi: 'Testikisa' },
  valilehdet
});

test('päävälilehti: otsikko rivillä 2, vapaa paikka ohitetaan, maksusarake jätetään pois', () => {
  const { ampujat, asemia, otsikkorivi } = parsiAmpujat(paa);
  assert.equal(otsikkorivi, 2);
  assert.equal(asemia, 3);
  assert.equal(ampujat.length, 3);
  const [a, b, c] = ampujat;
  assert.deepEqual(a, {
    rivi: 3, numero: 1, nimi: 'Testaaja Aino', sarja: 'Y', seura: 'SEURA1',
    tulokset: { 1: { osumat: 23 }, 2: { osumat: 24 }, 3: { osumat: 23 } },
    tulos: { osumat: 70 }, ratko1: { osumat: 6 }, ratko2: null, ryhma: 1, aloitustuomari: true
  });
  assert.equal(b.numero, 2);
  assert.deepEqual(c.tulokset, { 1: { tila: 'DNS' } });
  assert.ok(!JSON.stringify(ampujat).includes('Korttimaksu'));
});

test('kilpailu: asetukset uudesta ja vanhasta KISANSPEKSIT-mallista, asemat ja layoutit', () => {
  const uusi = jasennaKilpailu(kuva({ KISANSPEKSIT: speksitUusi, 'OSALLISTUJAT+TULOKSET': paa, 'Tulokset Y': tuloksetY }));
  assert.equal(uusi.kilpailu.laji, 'COMPAK');
  assert.equal(uusi.kilpailu.lajiPeruste, 'KILPAILUTYYPPI');
  assert.equal(uusi.kilpailu.asetukset.KILPAILUNSTATUS, 'FINISHED');
  assert.deepEqual(uusi.layoutit.map((l) => l.nimi), ['Pohjoinen', 'Etelä']);
  assert.deepEqual(uusi.asemat, [
    { nro: 1, maks: 25, toiseksiParas: false, paiva: 1 }, { nro: 2, maks: 25, toiseksiParas: false, paiva: 1 }, { nro: 3, maks: 25, toiseksiParas: false, paiva: 1 }
  ]);
  assert.deepEqual(uusi.materiaalit, [{ tyyppi: 'OHJE', nimi: 'Kartta', osoite: 'https://example.invalid/kartta' }]);
  assert.equal(uusi.lahde.paavalilehti, 'OSALLISTUJAT+TULOKSET');
  assert.equal(uusi.lahde.tulosvalilehti, 'Tulokset Y');

  const vanha = jasennaKilpailu(kuva({ KISANSPEKSIT: speksitVanha, 'Osallistujat+Tulokset': paa }));
  assert.equal(vanha.kilpailu.laji, 'COMPAK');
  assert.equal(vanha.kilpailu.lajiPeruste, 'nimi');
  assert.equal(vanha.kilpailu.asetukset['LAYOUT/KISA'], '3');
  assert.equal(vanha.kilpailu.asetukset['Ei tuomaroivat:'], 'Y66, Y73');
  assert.equal(vanha.asemat[2].maks, 25);
  assert.ok(vanha.varoitukset.some((v) => v.includes('Tulosvälilehteä')));
});

test('tyhjä päävälilehti: osallistujat otetaan OSALLISTUJAT-välilehdeltä, sitten tulosvälilehdeltä', () => {
  const tyhja = [['NRO', 'NIMI', 'SARJA', '1', '2', '3']];
  const omas = [['', '', '', '', 'RYHMÄ', 'NIMI', 'SARJA', 'SEURA', '1', '2', '3', 'TULOS YHT.', 'Ratko1'],
    ['', '0,18', '', 'Korttimaksu', '1', 'Testaaja Aino', 'Y', 'SEURA1', '23', '24', '23', '70', '6']];
  const m = jasennaKilpailu(kuva({ 'OSALLISTUJAT+TULOKSET': tyhja, OSALLISTUJAT: omas, 'Tulokset Y': tuloksetY }));
  assert.equal(m.lahde.paavalilehti, 'OSALLISTUJAT');
  assert.equal(m.osallistujat.length, 1);
  assert.equal(m.osallistujat[0].ryhma, 1);

  const vainTulokset = jasennaKilpailu(kuva({ 'OSALLISTUJAT+TULOKSET': tyhja, LOPPUTULOKSET: tuloksetY }));
  assert.equal(vainTulokset.lahde.paavalilehti, 'LOPPUTULOKSET');
  assert.equal(vainTulokset.osallistujat.length, 2);
  assert.ok(!('sija' in vainTulokset.osallistujat[0]));
});

test('NEW_Joukkue: joukkueen rivi ja jäsenet', () => {
  assert.deepEqual(parsiJoukkueet(joukkue), [{
    nimi: 'SEURA1', sarja: 'Y', sija: 1, tulos: 140,
    jasenet: [{ nimi: 'Testaaja Aino', tulos: 70 }, { nimi: 'Kokeilija Bertta', tulos: 70 }]
  }]);
});

test('laji nimestä', () => {
  assert.equal(paatteleLaji({ nimet: ['Laukaa ESP 120k'] }).laji, 'ESP');
  assert.equal(paatteleLaji({ nimet: ['Kevät Comppi 2025'] }).laji, 'COMPAK');
  assert.equal(paatteleLaji({ nimet: ['OMAS Sportrap 75k'] }).laji, 'SPORTING');
  assert.equal(paatteleLaji({ nimet: ['Ruutikarkelot'] }).laji, null);
  assert.equal(paatteleLaji({ rekisteri: { laji: 'FITASC' }, nimet: ['Compak'] }).laji, 'FITASC');
});

test('tarkistus: täsmäävä kisa on ok, ero ja summavirhe raportoidaan riveinä ilman nimiä', () => {
  const ok = tarkistaMalli(jasennaKilpailu(kuva({ KISANSPEKSIT: speksitUusi, 'OSALLISTUJAT+TULOKSET': paa, 'Tulokset Y': tuloksetY })));
  assert.equal(ok.ok, true, JSON.stringify(ok.virheet));
  assert.equal(ok.laskurit.tasmaa, 2);

  const muutettu = tuloksetY.map((r) => [...r]);
  muutettu[4][7] = '22';
  const vaara = paa.map((r) => [...r]);
  vaara[2][10] = '71';
  const tulos = tarkistaMalli(jasennaKilpailu(kuva({ KISANSPEKSIT: speksitUusi, 'OSALLISTUJAT+TULOKSET': vaara, 'Tulokset Y': muutettu })));
  assert.equal(tulos.ok, false);
  const tyypit = tulos.virheet.map((v) => v.tyyppi).sort();
  assert.deepEqual(tyypit, ['ero', 'ero', 'summa']);
  assert.ok(!JSON.stringify(tulos).includes('Testaaja'));
});

test('tarkistus tietokantaa vastaan', () => {
  const m = jasennaKilpailu(kuva({ 'OSALLISTUJAT+TULOKSET': paa }));
  const kanta = [
    { numero: 1, nimi: 'Aino Testaaja', sarja: 'Y', tulos: 70, tulokset: { 1: 23, 2: 24, 3: 23 } },
    { numero: 2, nimi: 'Kokeilija Bertta', sarja: 'N', tulos: 69, tulokset: { 1: 24, 2: 22, 3: 23 } }
  ];
  const v = vertaaTietokantaan(m, kanta);
  assert.equal(v.tasmaa, 1);
  assert.deepEqual(v.virheet.map((x) => x.rivi), [4]);
});

test('rekisteri ja valinta: päättynyt ranking tuodaan, testi ja tulevat jätetään pois', () => {
  const kisat = parsiRekisteri([
    ['Kisa-ID', 'Kisan nimi'],
    ['2025_1', 'A', '2025-08-31', '', 'id1'],
    ['2026_R', 'Ranking', '2026-04-25', '2026-09-30', 'id2', '', '', 'RANKING'],
    ['2026_18', 'Testi', '2027-06-12', '', 'id3', '0', '1', 'TESTI'],
    ['2026_20', 'Tuleva', '2026-12-30', '', 'id4'],
    ['2026_21', 'Ilman taulukkoa', '2026-01-01', '', '']
  ]);
  assert.equal(kisat.length, 4);
  assert.deepEqual(valitseTuotavat(kisat, { tanaan: '2026-12-24' }).map((k) => k.id), ['2025_1', '2026_R']);
  assert.deepEqual(valitseTuotavat(kisat, { idt: ['2026_20'] }).map((k) => k.id), ['2026_20']);
});

test('henkilötietovälilehtiä ei haeta', () => {
  for (const nimi of ['Maksut', 'KITI_DATA', 'Vastauksista 1', 'MOBIILI_LOKI', 'SAAPUMISET', 'ILMOITTAUTUMISET']) {
    assert.equal(onTuotavaValilehti(nimi), false, nimi);
  }
  // Laitteiden haltijoista jäävät vain julkiset sarakkeet (Radat live, kiekkonäkymä).
  assert.equal(onTuotavaValilehti('MOBIILI_LAITTEET'), true);
  assert.deepEqual(rajaaSarakkeet('MOBIILI_LAITTEET', [['RATA', 'LAITE', 'LINJA'], ['1', 'laite-x', '1,2']]), [['RATA', 'LINJA'], ['1', '1,2']]);
  for (const nimi of ['OSALLISTUJAT+TULOKSET', 'Osallistujat+Tulokset', 'Tulokset Y', 'KISANSPEKSIT', 'Aikataulu La', 'MOBIILI Rata 2', 'LOPPUTULOKSET']) {
    assert.equal(onTuotavaValilehti(nimi), true, nimi);
  }
});

test('tilannekuva hakee vain tuotavat välilehdet yhdellä batchGetillä', async () => {
  const urlit = [];
  const pyynto = async (url) => {
    urlit.push(url);
    if (url.includes('fields=')) return { properties: { title: 'T' }, sheets: [{ properties: { title: 'Tulokset Y' } }, { properties: { title: 'Maksut' } }] };
    return { valueRanges: [{ values: [['NIMI']] }] };
  };
  const k = await haeTilannekuva(pyynto, { sheetId: 'abc' }, { nyt: () => new Date('2026-12-24T00:00:00Z') });
  assert.equal(urlit.length, 2);
  assert.ok(urlit[1].includes('ranges=%27Tulokset+Y%27'));
  assert.ok(!urlit[1].includes('Maksut'));
  assert.deepEqual(k.valilehdet, { 'Tulokset Y': [['NIMI']] });
});

test('mobiilikirjauksen kiekot ryhmäkortilta', () => {
  const m = jasennaKilpailu(kuva({
    'OSALLISTUJAT+TULOKSET': paa,
    'MOBIILI Layout 1': [['NRO', 'NIMI', 'PÄIVITETTY', 'RYHMÄ', 'ASEMA 1', '1/1', '1/2', '2/1'], ['1', 'Testaaja Aino', '', '1', '1', 'X', 'O', 'X']]
  }));
  assert.deepEqual(m.kiekot, [{ numero: 1, asema: 1, merkit: 'XO' }, { numero: 1, asema: 2, merkit: 'X' }]);
});

test('Suomisport Importista jää vain nimi ja Sportti-ID, ja ID liitetään osallistujaan nimellä', () => {
  const raaka = [['Sportti-ID', 'NIMI', 'SARJA', 'HUOM', 'Lisätietoja'], ['111', 'Aino Testaaja', 'Y', 'maksu kesken', 'puh 000']];
  const rajattu = rajaaSarakkeet('Suomisport Import', raaka);
  assert.deepEqual(rajattu, [['Sportti-ID', 'NIMI'], ['111', 'Aino Testaaja']]);
  assert.equal(rajaaSarakkeet('Tulokset Y', raaka), raaka);
  const m = jasennaKilpailu(kuva({ 'OSALLISTUJAT+TULOKSET': paa, 'Suomisport Import': rajattu }));
  assert.equal(m.osallistujat[0].sporttiId, '111');
  assert.equal(m.osallistujat[1].sporttiId, undefined);
});

test('päivien rajat päätellään LA/SU-sarakkeista', () => {
  const rivit = [
    ['NRO', 'NIMI', 'SARJA', 'TULOS', 'La', 'Su', '1', '2', '3', '4', 'TULOS YHT.'],
    ['1', 'A A', 'Y', '90', '47', '43', '23', '24', '20', '23', '90'],
    ['2', 'B B', 'Y', '80', '40', '40', '20', '20', '20', '20', '80']
  ];
  const { ampujat } = parsiAmpujat(rivit);
  assert.deepEqual(ampujat[0].paivat, { 1: 47, 2: 43 });
  assert.deepEqual(paatteleAsemienPaivat(ampujat, 4), { 1: 1, 2: 1, 3: 2, 4: 2 });
  ampujat[1].paivat[1] = 41;
  assert.equal(paatteleAsemienPaivat(ampujat, 4), null);
});

test('ryhmä "Ryhmä N · asema S", PERUTTU tilasarakkeesta ja logot ScoringUI:n jäsentimellä', () => {
  const rivit = [
    ['NRO', 'Ilmoittautunut', 'NIMI', 'SARJA', '1', '2', 'Ryhmä'],
    ['1', 'OK', 'A A', 'Y', '20', '21', 'Ryhmä 3 · asema 2'],
    ['2', 'PERUTTU', 'B B', 'Y', '', '', '4']
  ];
  const { ampujat } = parsiAmpujat(rivit);
  assert.equal(ampujat[0].ryhma, 3);
  assert.equal(ampujat[0].aloitusasema, 2);
  assert.equal(ampujat[0].peruttu, undefined);
  assert.equal(ampujat[1].ryhma, 4);
  assert.equal(ampujat[1].peruttu, true);
  const m = jasennaKilpailu(kuva({
    KISANSPEKSIT: [['LOGO:', 'Sponsori', 'https://example.invalid/logo.png', 'https://example.invalid'], ['OHJE:Kartta', 'https://example.invalid/kartta']],
    'OSALLISTUJAT+TULOKSET': rivit
  }));
  assert.deepEqual(m.materiaalit, [
    { tyyppi: 'LOGO', nimi: 'Sponsori', osoite: 'https://example.invalid/logo.png', linkki: 'https://example.invalid/' },
    { tyyppi: 'OHJE', nimi: 'Kartta', osoite: 'https://example.invalid/kartta' }
  ]);
});

test('nimetyt layoutsarakkeet numeroiden jälkeen ja otsikoton sarjasarake', () => {
  const rivit = [
    ['NRO', 'NIMI', '', 'SEURA', '1', '2', 'Ou', 'Li', 'TULOS YHT.', 'Ratko1'],
    ['1', 'Testaaja Aino', 'Y', 'SEURA1', '20', '21', '22', '23', '86', '']
  ];
  const { ampujat, asemia } = parsiAmpujat(rivit);
  assert.equal(asemia, 4);
  assert.equal(ampujat[0].sarja, 'Y');
  assert.deepEqual(Object.keys(ampujat[0].tulokset), ['1', '2', '3', '4']);
  // Ratko ei ole asema, eikä nimettyjä sarakkeita oteta ilman yhteistulosta perässä.
  const ilman = parsiAmpujat([['NIMI', '1', '2', 'Ou', 'Ratko1'], ['Testaaja Aino', '20', '21', '22', '']]);
  assert.equal(ilman.asemia, 2);
  // Päivä- ja tekstisarakkeet eivät ole asemia, eikä sarake, jossa on tekstiä lukujen sijaan.
  assert.equal(parsiAmpujat([['NIMI', '1', '2', 'Lauantai', 'Sunnuntai', 'TULOS'], ['Testaaja Aino', '20', '21', '41', '0', '41']]).asemia, 2);
  assert.equal(parsiAmpujat([['NIMI', '1', '2', 'Kerho', 'TULOS'], ['Testaaja Aino', '20', '21', 'SEURA1', '41']]).asemia, 2);
});

test('päävälilehdeksi valitaan se, jonka nimet ovat tulosvälilehdellä', () => {
  const vanhaKopio = [
    ['NRO', 'NIMI', 'SARJA', 'SEURA', '1', '2', '3', 'TULOS YHT.'],
    ['1', 'Toinen Kisa', 'Y', 'S', '25', '25', '25', '75'],
    ['2', 'Vanha Rivi', 'Y', 'S', '24', '24', '24', '72']
  ];
  const oikea = [
    ['NRO', 'NIMI', 'SARJA', 'SEURA', '1', '2', '3', 'TULOS YHT.'],
    ['1', 'Testaaja Aino', 'Y', 'SEURA1', '23', '24', '23', '70'],
    ['2', 'Kokeilija Bertta', 'N', 'SEURA2', '24', '23', '23', '70']
  ];
  const malli = jasennaKilpailu(kuva({
    'OSALLISTUJAT+TULOKSET': vanhaKopio, OSALLISTUJAT: oikea, 'Tulokset Y': tuloksetY, KISANSPEKSIT: speksitUusi
  }));
  assert.equal(malli.lahde.paavalilehti, 'OSALLISTUJAT');
  assert.deepEqual(malli.osallistujat.map((o) => o.nimi), ['Testaaja Aino', 'Kokeilija Bertta']);
  assert.ok(malli.varoitukset.some((v) => v.includes('valittiin OSALLISTUJAT')));
  assert.equal(malli.viite[0].rivi, 4);
});

test('tarkistus: sarjan sisäinen sija verrataan sarjasijaan', () => {
  const malli = jasennaKilpailu(kuva({ 'OSALLISTUJAT+TULOKSET': paa, 'Tulokset Y': [
    [],
    ['', 'SIJA', 'NIMI', 'SARJA', 'SEURA', 'TULOS', '1', '2', '3', 'TULOS '],
    ['', '1', 'Testaaja Aino', 'Y', 'SEURA1', '70', '23', '24', '23', '70'],
    ['', '1', 'Kokeilija Bertta', 'N', 'SEURA2', '70', '24', '23', '23', '70']
  ], KISANSPEKSIT: speksitUusi }));
  const kanta = malli.osallistujat.filter((o) => o.tulos?.osumat).map((o, i) => ({
    numero: o.numero, nimi: o.nimi, sarja: o.sarja, tulos: 70, sija: i + 1, sarjaSija: 1,
    tulokset: Object.fromEntries(Object.entries(o.tulokset).map(([k, v]) => [k, v.osumat]))
  }));
  const tulos = vertaaTietokantaan(malli, kanta);
  assert.equal(tulos.sijaKentta, 'sarjaSija');
  assert.equal(tulos.sijatTasmaa, 2);
  assert.ok(tulos.ok);
});

test('sijakaava päätellään tyhjän ratkon sijasta', async () => {
  const { sijakaava } = await import('./jasenna.js');
  const rivi = (sija, ratko) => ({ sija, sarja: 'Y', tulos: { osumat: 176 }, ratko1: ratko == null ? null : { osumat: ratko } });
  assert.equal(sijakaava([rivi(27, 24), rivi(28, 22), rivi(27, null)]), 'COUNTIFS');
  assert.equal(sijakaava([rivi(59, 22), rivi(60, 0), rivi(60, null)]), 'RANK');
  assert.equal(sijakaava([rivi(1, null), rivi(1, null)]), null);
  // Yleissija: pari voi olla eri sarjoista (Compak SM 2025: Y56 ratkolla, Y ilman).
  assert.equal(sijakaava([rivi(1, null), { ...rivi(27, 24), sarja: 'Y56' }, rivi(27, null)]), 'COUNTIFS');
});

test('rekisterin päivät ISO-muotoon', () => {
  assert.equal(isoPaiva('5.7.2026'), '2026-07-05');
  assert.equal(isoPaiva('2026-7-5'), '2026-07-05');
  assert.equal(isoPaiva(''), null);
  const [kisa] = parsiRekisteri([['2027_1', 'Tuleva', '20.1.2027', '', 'abc']]);
  assert.equal(kisa.alku, '2027-01-20');
  assert.deepEqual(valitseTuotavat([kisa], { tanaan: '2026-12-24' }), []);
});
