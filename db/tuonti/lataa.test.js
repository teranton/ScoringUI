// Tuonti tietokantaan (TEST_DATABASE_URL; ilman sitä ohitetaan). Keksityt rivit, ei oikeita henkilötietoja.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { TESTIKANTA, alustaTestikanta } from '../testit/testikanta.js';
import { jasennaKilpailu } from './jasenna.js';
import { lataaKilpailu, lueAikataulut, lueTulokset, riveiksi } from './lataa.js';
import { vertaaAikatauluun, vertaaTietokantaan } from './tarkista.js';

const kuva = {
  rekisteri: { id: '2025_99', nimi: 'Testi Compak', alku: '2025-07-05', loppu: '2025-07-06', sheetId: 'taulukko_testi_1234567890', joukkuekisa: true },
  taulukko: { nimi: 'Testi' },
  valilehdet: {
    KISANSPEKSIT: [
      ['', '', '', '', '', '', '', '', '', 'Layout', 'Max'],
      ['', '', '', '', 'LAYOUT/KISA', '4', 'RATA1_NIMI', 'Pohjoinen', '', '1', '25'],
      ['', '', '', '', 'LAYOUT/PÄIVÄ', '2', 'RATA2_NIMI', 'Etelä', '', '2', '25'],
      ['', '', '', '', '', '', '', '', '', '3', '25'],
      ['OHJE:', 'Kartta', 'https://example.invalid/kartta', '', '', '', '', '', '', '4', '25']
    ],
    'OSALLISTUJAT+TULOKSET': [
      ['NRO', 'TUOMARIKORTTI', 'NIMI', 'SARJA', 'SEURA', 'TULOS', 'LA', 'SU', '1', '2', '3', '4', 'TULOS YHT.', 'Ratko1', 'Ratko2'],
      ['1', 'TRUE', 'Testaaja Aino', 'Y', 'S1', '90', '47', '43', '23', '24', '20', '23', '90', '5', ''],
      ['2', 'FALSE', 'Kokeilija Bertta', 'N', 'S1', '90', '45', '45', '22', '23', '22', '23', '90', '3', ''],
      ['3', '', '3', '', '', '', '', '', '', '', '', '', '', '', ''],
      ['4', '', 'Esimerkki Cecilia', 'Y', 'S2', '0', '0', '0', 'DNS', '', '', '', '0', '', '']
    ],
    'Tulokset Y': [
      [],
      ['', 'SIJOITUS', 'NIMI', 'SARJA', 'SEURA', 'TULOS', 'LA', 'SU', '1', '2', '3', '4', 'TULOS ', 'RATKO'],
      ['', '1', 'Testaaja Aino', 'Y', 'S1', '90', '47', '43', '23', '24', '20', '23', '90', '5'],
      ['', '2', 'Kokeilija Bertta', 'N', 'S1', '90', '45', '45', '22', '23', '22', '23', '90', '3']
    ],
    NEW_Joukkue: [
      ['SIJA', 'JOUKKUE', 'AMPUJA', 'SARJA', '1', '2', '3', '4', 'TULOS YHT.'],
      ['1', 'S1', '', 'Y', '45', '47', '42', '46', '180'],
      ['', '', 'Testaaja Aino', 'Y', '23', '24', '20', '23', '90'],
      ['', '', 'Kokeilija Bertta', 'N', '22', '23', '22', '23', '90']
    ],
    'Suomisport Import': [['Sportti-ID', 'NIMI'], ['999001', 'Aino Testaaja']],
    'Aikataulu La': [
      ['AIKATAULU | 5.7.2025'],
      ['', 'RATA 1 POHJOINEN', '', '', 'RATA 2 ETELÄ'],
      [],
      ['9:00', '1', 'Testaaja Aino\u200B', '9:00', '2', 'Kokeilija Bertta'],
      ['9:03', '3', '3', '9:03', '', 'TAUKO']
    ],
    'Aikataulu Su': [
      ['AIKATAULU | 6.7.2025'],
      ['', 'RATA 3', '', '', 'RATA 4'],
      [],
      ['9:00', '2', 'Kokeilija Bertta', '9:00', '1', 'Testaaja Aino']
    ],
    'MOBIILI Rata 1': [
      ['NRO', 'NIMI', 'MERKIT', 'TULOS', 'PÄIVITETTY', 'LAITE'],
      ['1', 'Testaaja Aino', 'XXXXXXXXXXXXXXXXXXXXXXXOO', '23', '5.7.2025 9:10', 'laite-salainen']
    ],
    MOBIILI_LAITTEET: [['RATA', 'LAITE', 'HALTIJA'], ['1', 'laite-salainen', 'avain']]
  }
};

test('riveiksi: Compakin layoutit päivineen, tuomarikortti, tulostila ja vapaa paikka', () => {
  const { rivit } = riveiksi(jasennaKilpailu(kuva));
  assert.equal(rivit.kilpailu.tyyppi, 'COMPAK');
  assert.equal(rivit.kilpailu.alku, '2025-07-05');
  assert.deepEqual(rivit.layoutit.map((l) => [l.nro, l.nimi, l.paiva]), [[1, 'Pohjoinen', 1], [2, 'Etelä', 1], [3, 'Rata 3', 2], [4, 'Rata 4', 2]]);
  assert.deepEqual(rivit.asemat.map((a) => a.layout_nro), [1, 2, 3, 4]);
  assert.equal(rivit.osallistujat.length, 3);
  assert.equal(rivit.osallistujat[0].tuomari, true);
  assert.equal(rivit.osallistujat[0].sportti_id, '999001');
  assert.equal(rivit.osallistujat[2].tulostila, 'DNS');
  assert.deepEqual(rivit.joukkueet[0].jasenet, [0, 1]);
  assert.equal(rivit.materiaalit.length, 1);
});

const ohita = !TESTIKANTA && 'TEST_DATABASE_URL puuttuu';
let kanta;
before(async () => { if (!ohita) kanta = await alustaTestikanta(); });
after(async () => { await kanta?.lopeta(); });

test('lataus, toisto ja vertailu laskettuihin tuloksiin', { skip: ohita }, async () => {
  const malli = jasennaKilpailu(kuva);
  const asiakas = await kanta.allas.connect();
  try {
    const eka = await lataaKilpailu(asiakas, malli);
    assert.equal(eka.osallistujia, 3);
    assert.equal(eka.tuloksia, 8);
    await lataaKilpailu(asiakas, malli); // toisto korvaa
    const [{ n }] = (await asiakas.query("select count(*)::int as n from osallistuja where kilpailu_id = '2025_99'")).rows;
    assert.equal(n, 3);
    const [{ h }] = (await asiakas.query("select count(*)::int as h from henkilo where sportti_id = '999001'")).rows;
    assert.equal(h, 1);

    // Toisto säilyttää hallinnan jäsenet, ja toinen kisa samalla taulukolla on virhe.
    await asiakas.query("insert into kayttaja (sahkoposti) values ('jarjestaja@example.invalid')");
    await asiakas.query("insert into kilpailu_jasen (kilpailu_id, kayttaja_id, rooli) select '2025_99', id, 'toimisto' from kayttaja");
    const [{ versio: ennen }] = (await asiakas.query("select versio from kilpailu where id = '2025_99'")).rows;
    await lataaKilpailu(asiakas, malli);
    const [{ j }] = (await asiakas.query("select count(*)::int as j from kilpailu_jasen where kilpailu_id = '2025_99'")).rows;
    assert.equal(j, 1);
    const [{ versio: jalkeen }] = (await asiakas.query("select versio from kilpailu where id = '2025_99'")).rows;
    assert.ok(jalkeen > ennen);
    // Tietokannassa korjattu tulos: toisto ei korvaa sitä ilman korvaa-valintaa.
    await asiakas.query(`update tulos set osumat = 24, muokkaaja = 'toimisto@example.invalid'
      where osallistuja_id = (select id from osallistuja where kilpailu_id = '2025_99' and numero = 2) and asema_nro = 1`);
    await assert.rejects(lataaKilpailu(asiakas, malli), /muokattu tietokannassa/);
    await lataaKilpailu(asiakas, malli, { korvaa: true });
    const toinen = { ...malli, kilpailu: { ...malli.kilpailu, rekisteriId: '2025_98' } };
    await assert.rejects(lataaKilpailu(asiakas, toinen), /jo kisalla 2025_99/);

    const kannasta = await lueTulokset(asiakas, '2025_99');
    const aino = kannasta.find((k) => k.numero === 1);
    assert.equal(aino.sija, 1);
    assert.deepEqual(aino.paivat, { 1: 47, 2: 43 });
    const vertailu = vertaaTietokantaan(malli, kannasta);
    assert.equal(vertailu.ok, true, JSON.stringify(vertailu.virheet));
    assert.equal(vertailu.tasmaa, 2);
    assert.equal(vertailu.sijatTasmaa, 2);

    // Aikataulut ja mobiilivälilehdet: tietokannasta muodostettu välilehti vastaa taulukkoa, laitetunnukset jäävät pois.
    const aikataulu = vertaaAikatauluun(malli, await lueAikataulut(asiakas, '2025_99'));
    assert.equal(aikataulu.ok, true, JSON.stringify(aikataulu.virheet));
    assert.equal(aikataulu.rivit, 6);
    assert.equal(aikataulu.mobiili, 2);
    const [{ osallistuja }] = (await asiakas.query(
      "select count(osallistuja_id)::int as osallistuja from aikataulu_rivi where kilpailu_id = '2025_99'")).rows;
    assert.equal(osallistuja, 4);
    const tallennetut = JSON.stringify((await asiakas.query("select rivit from kirjaus_valilehti where kilpailu_id = '2025_99'")).rows);
    assert.ok(!tallennetut.includes('laite-salainen'));
  } finally {
    asiakas.release();
  }
});

test('ESP: asemien päivät asema.paiva-sarakkeeseen ja päivätulokset laskennasta', { skip: ohita }, async () => {
  const esp = structuredClone(kuva);
  esp.rekisteri = { ...esp.rekisteri, id: '2025_97', nimi: 'Testi ESP', sheetId: 'taulukko_esp_1234567890' };
  const malli = jasennaKilpailu(esp);
  assert.equal(malli.kilpailu.laji, 'ESP');
  const asiakas = await kanta.allas.connect();
  try {
    await lataaKilpailu(asiakas, malli);
    const paivat = (await asiakas.query("select nro, layout_nro, paiva from asema where kilpailu_id = '2025_97' order by nro")).rows;
    assert.deepEqual(paivat.map((a) => [a.nro, a.layout_nro, a.paiva]), [[1, null, 1], [2, null, 1], [3, null, 2], [4, null, 2]]);
    const aino = (await lueTulokset(asiakas, '2025_97')).find((k) => k.numero === 1);
    assert.deepEqual(aino.paivat, { 1: 47, 2: 43 });
  } finally {
    asiakas.release();
  }
});
