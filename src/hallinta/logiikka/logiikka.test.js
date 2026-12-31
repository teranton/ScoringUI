import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suunnitteleRakenne, jaaKiekot, oletusAsetukset } from './kilpailuTyypit.js';
import { aikataulunAsetukset, tarkistaAsetus, osiotTyypille, sarjatAsetuksista, tasotTyypille, ASETUSOSIOT } from './asetukset.js';
import { arvoJarjestys, seuraParit, jaaRyhmiin } from './arvonta.js';
import { ryhmaAikataulu, aikataulunPaikat, paivienNimet, vaihdaLinjanPaikat, aikataulunJarjestys, linjanRadat, linjanNumerot } from './aikataulu.js';
import { siistiNimi, nimienMuoto, nimiAvain } from './nimet.js';
import { jasennaIlmoittautumiset, erotin, seuraLyhenteet, jasennaSeuralista } from './tuonti.js';
import { sarjanTulokset, ratkottavat } from './tulokset.js';
import { kassa, maksettuEnnakkoon, saapumisenTila } from './saapuminen.js';
import { saa } from './oikeudet.js';
import { joukkueidenVirheet } from './joukkueet.js';

test('kiekot jaetaan kuten ScoringLibissä', () => {
  assert.deepEqual(jaaKiekot(50, 6, 2), [10, 8, 8, 8, 8, 8]);
  assert.deepEqual(jaaKiekot(140, 3, 2), [48, 46, 46]);
  assert.deepEqual(jaaKiekot(25, 1, 1), [25]);
});

test('Compak 100 kiekkoa: neljä 25 kiekon rataa yhdellä asemalla', () => {
  const r = suunnitteleRakenne({ tyyppi: 'COMPAK', kiekot: 100 });
  assert.equal(r.layoutit.length, 4);
  assert.deepEqual(r.asemat.map((a) => a.maks), [25, 25, 25, 25]);
  assert.equal(r.layoutit[0].nimi, 'RATA 1');
  assert.throws(() => suunnitteleRakenne({ tyyppi: 'COMPAK', kiekot: 90 }), /monikerta/);
});

test('Sporting 100 kiekkoa kahtena päivänä: 2 layoutia × 5 asemaa', () => {
  const r = suunnitteleRakenne({ tyyppi: 'SPORTING', kiekot: 100, paivat: 2 });
  assert.equal(r.layoutit.length, 2);
  assert.deepEqual(r.layoutit.map((l) => l.paiva), [1, 2]);
  assert.equal(r.asemat.length, 10);
  assert.equal(r.asemat.filter((a) => a.layoutNro === 1).reduce((s, a) => s + a.maks, 0), 50);
});

test('oletusasetukset tyypin mukaan', () => {
  assert.equal(oletusAsetukset('COMPAK').AIKATAULURYHMAKOKO, 'INLINE');
  assert.equal(oletusAsetukset('ESP').AIKATAULU_MALLI, 'GROUPS');
  assert.equal(oletusAsetukset('FITASC').TOIMINTAHAIRIOT, '1');
});

test('asetusten tarkistus', () => {
  assert.equal(tarkistaAsetus('KILPAILUNSTATUS', 'RUNNING'), '');
  assert.match(tarkistaAsetus('KILPAILUNSTATUS', 'KÄYNNISSÄ'), /Valitse/);
  assert.equal(tarkistaAsetus('RYHMAVALI', '15'), '');
  assert.match(tarkistaAsetus('RYHMAVALI', '15 min'), /Kokonaisluku/);
  // Taulukosta tuotu aika sekunteineen (16:30:00) kelpaa: muuten asetuksia (ja nimeä) ei voi tallentaa.
  assert.equal(tarkistaAsetus('ALOITUS_AIKA', '16:30:00'), '');
  assert.match(tarkistaAsetus('ALOITUS_AIKA', '16:30:99'), /Kellonaika/);
  assert.equal(tarkistaAsetus('ALOITUS_AIKA', '9.30'), '');
  assert.equal(tarkistaAsetus('RYHMAVALI', ''), '');
  assert.ok(osiotTyypille('SPORTING').every((o) => o.asetukset.every((a) => a.avain !== 'AMPUJAN_AIKA')));
  assert.deepEqual(sarjatAsetuksista({ ILMOITTAUTUMISEN_SARJAT: 'Y, Y20; N' }), ['Y', 'Y20', 'N']);
});

test('asetukset tasoittain: neljä tasoa, jokainen avain kerran, 3 ja 4 suljettuina', () => {
  const tasot = tasotTyypille('SPORTING');
  assert.deepEqual(tasot.map((t) => [t.taso, t.nimi, t.auki]), [[1, 'Perusasetukset', true], [2, 'Kisan aikana', true], [3, 'Lisäasetukset', false], [4, 'Järjestelmä', false]]);
  const avaimet = ASETUSOSIOT.flatMap((o) => o.asetukset.map((a) => a.avain));
  assert.equal(new Set(avaimet).size, avaimet.length);
  const tasolla = (n) => tasot.find((t) => t.taso === n).osiot.flatMap((o) => o.asetukset.map((a) => a.avain));
  assert.deepEqual(tasolla(2), ['KILPAILUNSTATUS', 'AIKATAULU_NAKYVYYS', 'LOGOT_NAKYVYYS', 'MOBIILI_TULOKSET']);
  assert.ok(tasolla(1).includes('ILMOITTAUTUMISEN_SARJAT') && tasolla(1).includes('Järjestävät seurat:'));
  // Aikataulu-sivun asetukset eivät ole Asetukset-sivulla, paitsi muuallakin käytetyt sarjat ja seurat.
  for (const avain of ['ALOITUS_AIKA', 'RYHMAVALI', 'ISTUNTOTAUKO', 'ALOITUSTAPA', 'RATOJA_RINNAKKAIN', 'Korostukset päällä', 'Isäntäseura']) {
    assert.ok(!tasot.flatMap((t) => t.osiot).some((o) => o.asetukset.some((a) => a.avain === avain)), avain);
  }
  assert.ok(tasolla(3).includes('Ei tuomaroivat:') && tasolla(3).includes('LAYOUT/PÄIVÄ'));
  assert.ok(tasolla(4).includes('MOBIILI_NOLLATTU') && tasolla(4).includes('AIKATAULU_MALLI'));
  // Toisen lajin asetukset piilossa: Compakissa ei ryhmien aloitustapaa, Sportingissa ei ampujan aikaa.
  assert.ok(!tasotTyypille('COMPAK').flatMap((t) => t.osiot).some((o) => o.asetukset.some((a) => a.avain === 'ALOITUSTAPA')));
  assert.ok(!tasolla(3).includes('AMPUJAN_AIKA'));
});

test('Aikataulu-sivun asetukset lajin ja mallin mukaan', () => {
  const avaimet = (x) => [x.aika.map((a) => a.avain), x.korostus.map((a) => a.avain)];
  assert.deepEqual(avaimet(aikataulunAsetukset('COMPAK', false)),
    [['ALOITUS_AIKA', 'AMPUJAN_AIKA'], ['Ei tuomaroivat:', 'Korostukset päällä', 'Järjestävät seurat:', 'Isäntäseura']]);
  assert.deepEqual(avaimet(aikataulunAsetukset('COMPAK', true))[0], ['ALOITUS_AIKA', 'RYHMAVALI', 'ISTUNTOTAUKO', 'RATOJA_RINNAKKAIN']);
  assert.deepEqual(avaimet(aikataulunAsetukset('SPORTING', true))[0], ['ALOITUS_AIKA', 'RYHMAVALI', 'ISTUNTOTAUKO', 'ALOITUSTAPA', 'RATOJA_RINNAKKAIN']);
  assert.equal(tarkistaAsetus('Isäntäseura', 'HyMa'), 'Valitse jokin: TRUE, FALSE.');
});

test('arvonta on toistettava, säilyttää ampujat ja erottaa seurat', () => {
  const ampujat = Array.from({ length: 30 }, (_, i) => ({ id: i, sarja: ['Y', 'N', 'Y20'][i % 3], seura: ['A', 'B', 'C', 'D', 'E'][i % 5] }));
  const a = arvoJarjestys(ampujat, { eiTuomaroivat: ['N', 'Y20'], siemen: 42 });
  const b = arvoJarjestys(ampujat, { eiTuomaroivat: ['N', 'Y20'], siemen: 42 });
  assert.deepEqual(a.map((p) => p.id), b.map((p) => p.id));
  assert.deepEqual(a.map((p) => p.id).sort((x, y) => x - y), ampujat.map((p) => p.id));
  assert.ok(seuraParit(a).length <= 2);
  const ryhmat = jaaRyhmiin(a, 6);
  assert.equal(ryhmat[5].ryhma, 1);
  assert.equal(ryhmat[6].ryhma, 2);
  assert.equal(ryhmat[29].numero, 30);
});

test('ryhmäaikataulu: jokainen ryhmä ampuu jokaisen päivän layoutin kerran', () => {
  const layoutit = [{ nro: 1, nimi: 'A', paiva: 1 }, { nro: 2, nimi: 'B', paiva: 1 }, { nro: 3, nimi: 'C', paiva: 2 }];
  const a = ryhmaAikataulu({ ryhmia: 5, alkuaika: '09:00', ryhmaVali: 15, tauko: 60, layoutit, paivienNimet: paivienNimet('2027-06-12', 2) });
  assert.equal(a.paivat.length, 2);
  assert.equal(a.paivat[0].nimi, 'Lauantai');
  const paikat = aikataulunPaikat(a, layoutit);
  for (const l of [1, 2, 3]) {
    assert.deepEqual(paikat.filter((p) => p.layoutNro === l).map((p) => p.ryhma).sort(), [1, 2, 3, 4, 5]);
  }
  assert.equal(a.paivat[0].istunnot[0].rivit[0].aika, '9.00');
  assert.equal(a.paivat[0].istunnot[0].rivit[1].aika, '9.15');
  // Toinen istunto alkaa pisimmän lohkon (3 ryhmää × 15 min) ja tauon jälkeen
  assert.equal(a.paivat[0].istunnot[1].alku, '10.45');
});

test('asemalähtö: istunnon ryhmät lähtevät yhtä aikaa eri asemilta', () => {
  const layoutit = [{ nro: 1, nimi: 'A', paiva: 1, lahtoasemat: ['1', '2', '3', '4', '5'] }];
  const a = ryhmaAikataulu({ ryhmia: 3, alkuaika: '9:00', ryhmaVali: 15, tauko: 0, aloitustapa: 'ASEMILTA', layoutit });
  const rivit = a.paivat[0].istunnot[0].rivit;
  assert.deepEqual(rivit.map((r) => r.aika), ['9.00', '9.00', '9.00']);
  assert.deepEqual(rivit.map((r) => r.asemat[0]), ['1', '2', '3']);
});

test('nimet', () => {
  assert.equal(siistiNimi('VIRTANEN matti', 'LF'), 'Matti Virtanen');
  assert.equal(siistiNimi('anna laine-mäkinen'), 'Anna Laine-Mäkinen');
  assert.equal(nimienMuoto(['VIRTANEN Matti', 'LAINE Anna']), 'LF');
  assert.equal(nimiAvain('Virtanen Matti'), nimiAvain('matti  virtanen'));
});

test('Suomisport-tuonti: otsikot, seuran lyhenne ja jo tuodut', () => {
  const teksti = 'Sportti-ID\tSukunimi\tEtunimi\tSarja\tLiikkujan organisaatio\tMaksun tila\n'
    + '123\tvirtanen\tmatti\tY\tHyvinkään Seudun Ampujat ry\tMaksettu\n'
    + '456\tLaine\tAnna\tN\tTSA (Tampere)\tTarkista maksu\n'
    + '789\tKoski\tPekka\tY\tX\t\n';
  assert.equal(erotin(teksti), '\t');
  const t = jasennaIlmoittautumiset(teksti, { seuraLyhenteet: { 'hyvinkaan seudun ampujat': 'HSA' }, tuodutIdt: new Set(['789']) });
  assert.deepEqual(t.puuttuvat, []);
  assert.equal(t.ohitetut, 1);
  assert.deepEqual(t.rivit.map((r) => [r.nimi, r.seura, r.huom]), [['Virtanen Matti', 'HSA', ''], ['Laine Anna', 'TSA', 'Tarkista maksu']]);
  assert.deepEqual(jasennaIlmoittautumiset('a,b\n1,2').puuttuvat.length, 2);
});

test('ratkottavat: Ratko1 erottaa, countback ei; peruttu ei mukana', () => {
  const kisa = {
    layoutit: [{ nro: 1, paiva: 1 }], asemat: [{ nro: 1, layoutNro: 1 }, { nro: 2, layoutNro: 1 }],
    osallistujat: [
      { id: 'a', numero: 1, nimi: 'A A', sarja: 'Y' }, { id: 'b', numero: 2, nimi: 'B B', sarja: 'Y' },
      { id: 'c', numero: 3, nimi: 'C C', sarja: 'Y' }, { id: 'd', numero: 4, nimi: 'D D', sarja: 'Y' },
      { id: 'e', numero: 5, nimi: 'E E', sarja: 'Y', peruttu: true }
    ],
    tulokset: {
      'a:1': { osumat: 20 }, 'a:2': { osumat: 24 }, 'b:1': { osumat: 24 }, 'b:2': { osumat: 20 },
      'c:1': { osumat: 22 }, 'c:2': { osumat: 22 }, 'd:1': { osumat: 10 }, 'd:2': { osumat: 10 }, 'e:1': { osumat: 25 }, 'e:2': { osumat: 25 }
    },
    ratkot: { c: { ratko1: 5, ratko2: null } },
    joukkueet: []
  };
  assert.deepEqual(sarjanTulokset(kisa, 'Y').map((a) => [a.id, a.sarjaSija]), [['c', 1], ['a', 2], ['b', 2], ['d', 4]]);
  const r = ratkottavat(kisa, { palkintoSija: 3 });
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].ampujat.map((a) => a.id).sort(), ['a', 'b']);
  assert.equal(ratkottavat(kisa, { palkintoSija: 1 }).length, 0);
});

test('saapuminen ja kassa', () => {
  assert.equal(maksettuEnnakkoon({ lahde: 'SUOMISPORT', huom: '' }), true);
  assert.equal(maksettuEnnakkoon({ lahde: 'SUOMISPORT', huom: 'Tarkista maksu' }), false);
  assert.equal(maksettuEnnakkoon({ lahde: 'SUOMISPORT' }, 'KAIKKI'), false);
  assert.equal(saapumisenTila({ saapunut: true }), 'maksamatta');
  const k = kassa([
    { saapunut: true, maksutapa: 'KORTTI', summa: 45 },
    { saapunut: true, maksutapa: 'KORTTI', summa: 20, maksutapa2: 'LIIKUNTAETU', summa2: 25 },
    { saapunut: true, maksutapa: 'KÄTEINEN', summa: 45, peruttu: true }
  ]);
  assert.deepEqual(k.find((r) => r.tapa === 'KORTTI'), { tapa: 'KORTTI', kpl: 2, summa: 65 });
  assert.equal(k.find((r) => r.tapa === 'LIIKUNTAETU').summa, 25);
  assert.equal(k.find((r) => r.tapa === 'KÄTEINEN').kpl, 0);
});

test('oikeudet', () => {
  assert.equal(saa('tulossyotto', 'tulokset'), true);
  assert.equal(saa('tulossyotto', 'osallistujat'), false);
  assert.equal(saa('toimisto', 'kayttajat'), false);
  assert.equal(saa(null, 'kayttajat', { paakayttaja: true }), true);
});

test('joukkueet', () => {
  const os = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
  const v = joukkueidenVirheet([{ id: 'a', nimi: 'A', jasenet: [1, 2, 3] }, { id: 'b', nimi: '', jasenet: [3, 4] }], os);
  assert.equal(v.a, undefined);
  assert.equal(v.b.length, 3);
});

test('seuralista: lyhenteet normalisoidulla nimellä, liitetty lista ilman otsikkoa ja kaksoiskappaleita', () => {
  const k = seuraLyhenteet([{ nimi: 'Nokian Seudun Ampujat ry', lyhenne: 'NoSA' }, { nimi: 'Tyhjä', lyhenne: '' }]);
  assert.deepEqual(k, { 'nokian seudun ampujat': 'NoSA' });
  const r = jasennaIlmoittautumiset('Sportti-ID\tSukunimi\tEtunimi\tSarja\tLiikkujan organisaatio\n123\tVirtanen\tMatti\tM\tNokian Seudun Ampujat', { seuraLyhenteet: k });
  assert.equal(r.rivit[0].seura, 'NoSA');
  assert.deepEqual(jasennaSeuralista('Seura\tLyhenne\nA-seura\tAS\nB-seura\tBS\nA-seura\tAS2\n'), [{ nimi: 'A-seura', lyhenne: 'AS2' }, { nimi: 'B-seura', lyhenne: 'BS' }]);
  assert.deepEqual(jasennaSeuralista('Hämeen Ampujat;HA'), [{ nimi: 'Hämeen Ampujat', lyhenne: 'HA' }]);
});

test('kiti: rivit yhteistuloksesta (Y), sarjoista ja joukkueista; ratkot vain Y:n kolmelle parhaalle tulokselle', async () => {
  const { kitiRivit, kitiValilehti } = await import('./kiti.js');
  const { luoXlsx } = await import('./xlsx.js');
  const kisa = {
    kilpailu: { asetukset: {} },
    layoutit: [{ nro: 1, paiva: 1 }, { nro: 2, paiva: 1 }],
    asemat: [{ nro: 1, layoutNro: 1 }, { nro: 2, layoutNro: 2 }],
    osallistujat: [
      { id: 'a', numero: 1, nimi: 'Virtanen Matti', sarja: 'Y', seura: 'NoSA', sporttiId: '100' },
      { id: 'b', numero: 2, nimi: 'Laine Anna Maria', sarja: 'N', seura: 'HSA', sporttiId: '200' },
      { id: 'c', numero: 3, nimi: 'Koskinen Juha', sarja: 'Y', seura: 'NoSA', sporttiId: '' },
      { id: 'd', numero: 4, nimi: 'Salo Timo', sarja: 'Y', seura: 'NoSA', sporttiId: '400' },
      { id: 'e', numero: 5, nimi: 'Aho Ville', sarja: 'Y', seura: 'NoSA', sporttiId: '500' }
    ],
    tulokset: {
      'a:1': { osumat: 24 }, 'a:2': { osumat: 23 }, 'b:1': { osumat: 22 }, 'b:2': { osumat: 25 },
      'c:1': { osumat: 20 }, 'c:2': { osumat: 20 }, 'd:1': { osumat: 10 }, 'e:1': { osumat: 5 }
    },
    ratkot: { a: { ratko1: 5 } },
    joukkueet: [{ id: 'j', nimi: 'NoSA 1', sarja: 'Y', jasenet: ['a', 'c', 'd'] }]
  };
  const { rivit, virheet } = kitiRivit(kisa);
  const y = rivit.filter((r) => r.category === 'Y');
  assert.deepEqual(y.map((r) => [r.position, r.last_name, r.result]), [[1, 'Virtanen', 47], [2, 'Laine', 47], [3, 'Koskinen', 40], [4, 'Salo', 10], [5, 'Aho', 5]]);
  assert.equal(y[0]['tb-1'], 5);
  assert.equal(y[3]['tb-1'], '');
  assert.equal(y[1].first_name, 'Anna Maria');
  assert.deepEqual([y[0]['part-1'], y[0]['part-2']], [24, 23]);
  const n = rivit.find((r) => r.category === 'N');
  assert.equal(n.position, 1);
  const j = rivit.find((r) => r.team_name);
  assert.deepEqual([j.category, j.team_members, j.organization, j.result], ['YJ', '100, , 400', 'NoSA', 97]);
  assert.ok(virheet.some((v) => v.includes('Koskinen')));
  assert.ok(virheet.some((v) => v.includes('NoSA 1')));
  // Kitin tiedostotuonti: .xlsx, välilehti KITI_DATA, otsikot kuten ScoringLibin KITI_DATA, Sportti-ID lukuna.
  const lehti = kitiValilehti(rivit);
  assert.equal(lehti.nimi, 'KITI_DATA');
  assert.equal(lehti.otsikot[0], 'position');
  assert.equal(lehti.otsikot.length, 20);
  assert.deepEqual(lehti.rivit[0].slice(0, 2), [1, 100]);
  assert.equal(lehti.rivit.find((r) => r[3] === 'NoSA 1')[2], '100, , 400');
  const tavut = await luoXlsx([lehti], { pakkaus: false });
  const teksti = new TextDecoder().decode(tavut);
  assert.equal(teksti.slice(0, 2), 'PK');
  assert.match(teksti, /<sheet name="KITI_DATA"/);
  assert.match(teksti, /<c r="B2"[^>]*><v>100<\/v><\/c>/);
  assert.doesNotMatch(teksti, /autoFilter/);
  kisa.kilpailu.asetukset['Vain päivätulokset'] = 'TRUE';
  assert.equal(kitiRivit(kisa).rivit[0]['part-1'], 47);
});

test('aikataulun paikat käyttävät layoutien todellisia päivänumeroita', () => {
  const layoutit = [{ nro: 1, nimi: 'A', paiva: 2 }, { nro: 2, nimi: 'B', paiva: 2 }];
  const a = ryhmaAikataulu({ ryhmia: 4, alkuaika: '09:00', ryhmaVali: 15, tauko: 60, layoutit });
  const paikat = aikataulunPaikat(a, layoutit);
  assert.ok(paikat.length > 0);
  assert.ok(paikat.every((p) => p.paiva === 2 && [1, 2].includes(p.layoutNro)));
});

test('ranking: liitetyt tulosrivit, luonnos ja koodin vaihto', async () => {
  const { jasennaLiitetyt, luonnosMallista, luonnosApiksi } = await import('./ranking.js');
  const rivit = jasennaLiitetyt('Nimi\tSarja\tSeura\tTulos\nTesti Ampuja\tY\tS1\t190\n\nKoe Ampuja;N;S2;95,5\nIlman Tulosta\tY\tS1\t', 'a1');
  assert.deepEqual(rivit, [
    { kisa: 'a1', nimi: 'Testi Ampuja', sarja: 'Y', seura: 'S1', tulos: '190' },
    { kisa: 'a1', nimi: 'Koe Ampuja', sarja: 'N', seura: 'S2', tulos: '95.5' }
  ]);
  const l = luonnosMallista({
    kisat: [{ koodi: 'SM', nimi: 'SM', sm_ryhma: true, kiekot: 200, viitetulos: null }, { koodi: 'R1', nimi: 'R1' }],
    tulokset: [{ koodi: 'SM', nimi: 'A', sarja: null, tulos: 190 }, { koodi: 'R1', nimi: 'A', tulos: 90 }]
  });
  assert.deepEqual([l.kisat[0].kiekot, l.kisat[0].viitetulos, l.kisat[0].sm_ryhma, l.tulokset[0].tulos, l.tulokset[0].sarja], ['200', '', true, '190', '']);
  // Koodin vaihto (myös hetkellisesti tyhjäksi tai toisen kisan koodiksi) ei siirrä tuloksia kisasta toiseen.
  l.kisat[1].koodi = 'SM';
  l.kisat[1].koodi = 'R2';
  const api = luonnosApiksi(l);
  assert.deepEqual(api.tulokset.map((t) => [t.koodi, t.tulos, t.rivi]), [['SM', '190', 1], ['R2', '90', 2]]);
  assert.ok(api.kisat.every((k) => !('_avain' in k)));
});

test('vaihdaLinjanPaikat: kaksi ampujaa, vapaa paikka ja kaikki radat', () => {
  const r = (paiva, layoutNro, aika, osallistujaId, numero, tuomari = false) => ({ paiva, layoutNro, aika, osallistujaId, numero, tuomari });
  const paikat = [
    r(1, 1, '9.00', 1, 1, true), r(1, 1, '9.04', 2, 2), r(1, 1, '9.08', null, 3),
    { paiva: 1, layoutNro: 1, aika: '9.12', tauko: true, teksti: 'TAUKO' },
    r(1, 2, '9.00', 2, 2), r(1, 2, '9.04', 1, 1)
  ];
  // Vain nämä kaksi riviä: aika ja rata pysyvät, tuomari kulkee ampujan mukana.
  const yksi = vaihdaLinjanPaikat(paikat, 0, 1);
  assert.deepEqual(yksi.slice(0, 2).map((p) => [p.aika, p.osallistujaId, p.numero, p.tuomari]), [['9.00', 2, 2, false], ['9.04', 1, 1, true]]);
  assert.deepEqual(yksi.slice(4).map((p) => p.osallistujaId), [2, 1]);
  // Kaikilla radoilla: numerot pysyvät paikoillaan, ampujat vaihtavat numeroa, myös radalla 2.
  const kaikki = vaihdaLinjanPaikat(paikat, 0, 1, { kaikilla: true });
  assert.deepEqual(kaikki.map((p) => [p.osallistujaId ?? null, p.numero ?? null]), [[2, 1], [1, 2], [null, 3], [null, null], [1, 2], [2, 1]]);
  assert.deepEqual(kaikki.slice(0, 2).map((p) => p.tuomari), [false, true]);
  assert.deepEqual(linjanNumerot(kaikki, [{ id: 1, numero: 1 }, { id: 2, numero: 2, ryhma: 4 }]), [{ id: 1, numero: 2, ryhma: null }, { id: 2, numero: 1, ryhma: 4 }]);
  // Vapaa paikka (napautus kumpaan tahansa järjestykseen): ampuja saa vapaan numeron, vanha numero vapautuu.
  for (const vapaa of [vaihdaLinjanPaikat(paikat, 1, 2, { kaikilla: true }), vaihdaLinjanPaikat(paikat, 2, 1, { kaikilla: true })]) {
    assert.deepEqual(vapaa.slice(0, 3).map((p) => [p.osallistujaId, p.numero]), [[1, 1], [null, 2], [2, 3]]);
    assert.deepEqual(vapaa.slice(4).map((p) => [p.osallistujaId, p.numero]), [[2, 3], [1, 1]]);
    assert.deepEqual(linjanNumerot(vapaa, [{ id: 1, numero: 1 }, { id: 2, numero: 2 }]), [{ id: 2, numero: 3, ryhma: null }]);
  }
  // Yhden radan poikkeus ei muuta numeroita.
  assert.deepEqual(linjanNumerot(yksi, [{ id: 1, numero: 1 }, { id: 2, numero: 2 }]), []);
  // Tauko ei vaihdu.
  assert.equal(vaihdaLinjanPaikat(paikat, 0, 3), paikat);
});

test('aikataulunJarjestys: tulossyöttö radan kortin järjestyksessä, vaihdot mukana', () => {
  const o = (id, numero) => ({ id, numero, nimi: `A${id}` });
  const ampujat = [o(1, 1), o(2, 2), o(3, 3), o(4, 4)];
  const r = (layoutNro, osallistujaId, paiva = 1) => ({ paiva, layoutNro, osallistujaId, numero: osallistujaId });
  let aikataulu = [r(1, 1), r(1, 2), r(1, 3), r(2, 3), r(2, 1), r(2, 2)];
  assert.deepEqual(linjanRadat(aikataulu), [1, 2]);
  assert.deepEqual(aikataulunJarjestys(ampujat, aikataulu, 2).map((x) => x.id), [3, 1, 2, 4]);
  aikataulu = vaihdaLinjanPaikat(aikataulu, 0, 2, { kaikilla: true });
  assert.deepEqual(aikataulunJarjestys(ampujat, aikataulu, 1).map((x) => x.id), [3, 2, 1, 4]);
  assert.deepEqual(aikataulunJarjestys(ampujat, aikataulu, 2).map((x) => x.id), [1, 3, 2, 4]);
});
