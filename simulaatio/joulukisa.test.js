// NoSA:n joulukisan skenaariot (simulaatio/ryhmittain.js): Compak ryhmittäin, layoutin puhelin kirjaa RATA 1:n ryhmät
// 1–7 klo 18.00 alkaen ja jatkaa RATA 2:lle klo 20.05. Jokainen tarkistaa kortit ja pääsivun tulokset totuutta vasten.
import { before, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { valmisteleYmparisto } from './ajo.js';
import { RyhmittainSimulaatio } from './ryhmittain.js';

const MIN = 60 * 1000;
const klo = (h, m) => h * 60 + m;

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-22T15:50:00Z') });
  await valmisteleYmparisto();
});

async function aja(asetukset, kasikirjoitus = []) {
  const sim = new RyhmittainSimulaatio(asetukset);
  const alkup = { error: console.error, info: console.info, warn: console.warn };
  Object.assign(console, { error() {}, info() {}, warn() {} });
  let r;
  try {
    await sim.alusta();
    r = await sim.aja({ kasikirjoitus });
  } finally {
    Object.assign(console, alkup);
  }
  if (r.virheet.length > 0 || process.env.SIMULAATIO_RAPORTTI) {
    console.log([...r.virheet, '--- huomiot', ...r.huomiot, JSON.stringify(r.tilastot)].join('\n'), '\n', r.tapahtumat.slice(-30).join('\n'));
  }
  return { r, sim };
}

test('joulukisa: kaikki ryhmät molemmilla radoilla yhdellä puhelimella', async () => {
  const { r, sim } = await aja({ siemen: 1 });
  assert.deepEqual(r.virheet, []);
  assert.equal(sim.laitteita, 1);
  // Myöhäinen korjaus hyväksytään uudelleen itsestään: puhelin ei pyydä siirtymään jo ammutulle kierrokselle.
  assert.equal(r.tilastot.siirtymisPyyntoja, 0);
  // Viimeinen ryhmä (19.30 ja 21.35) valmistuu noin vartissa.
  assert.ok(sim.kisaMin() < klo(22, 15), r.tilastot.loppui);
});

test('joulukisa: verkko katkeaa RATA 1:n lopussa, puhelin siirtyy RATA 2:lle lähettämättömien kanssa', async () => {
  // Ryhmän 7 viimeiset kortit jäävät RATA 1:n tilaan; RATA 2:lla auki oleva puhelin lähettää ne, kun verkko palaa.
  const { r, sim } = await aja({ siemen: 5 }, [
    { aika: klo(19, 38), kuvaus: 'verkko pois', toimi: (s) => s.verkko(false) },
    { aika: klo(19, 58), kuvaus: 'verkko takaisin', toimi: (s) => s.verkko(true) }
  ]);
  assert.deepEqual(r.virheet, []);
  assert.ok(sim.tapahtumat.some((t) => /Layout 1: \d+ korttia lähettämättä, kirjaaja jatkaa/.test(t)), 'puhelin siirtyi RATA 2:lle lähettämättömien kanssa');
  assert.ok(sim.k.puhelin.tapahtumat.some((t) => /lähetti layoutin 1 jääneet kortit/.test(t)));
});

test('joulukisa: verkko poikki vartin ryhmän 2 aikana', async () => {
  const { r } = await aja({ siemen: 2 }, [
    { aika: klo(18, 20), kuvaus: 'verkko pois', toimi: (s) => s.verkko(false) },
    { aika: klo(18, 36), kuvaus: 'verkko takaisin', toimi: (s) => s.verkko(true) }
  ]);
  assert.deepEqual(r.virheet, []);
});

for (const uudelleenkaynnistys of [false, true]) {
  test(`joulukisa: puhelin hajoaa RATA 2:lla, uusi ottaa PIN-koodilla, vanha palaa${uudelleenkaynnistys ? ' uudelleenkäynnistettynä' : ''}`, async () => {
    const { r, sim } = await aja({ siemen: 3 }, [
      { aika: klo(20, 40), kuvaus: 'puhelin rikki', toimi: (s) => s.vaihdaPinilla({ palaaMs: 10 * MIN, uudelleenkaynnistys }) }
    ]);
    assert.deepEqual(r.virheet, []);
    assert.equal(sim.laitteita, 2);
  });
}

test('joulukisa: puhelin hajoaa RATA 1:llä väärän merkinnän jälkeen, vanha ei palaa', async () => {
  const { r } = await aja({ siemen: 4 }, [
    { aika: klo(19, 10), kuvaus: 'verkko pois', toimi: (s) => s.verkko(false) },
    { aika: klo(19, 10.1), kuvaus: 'väärä merkintä', toimi: (s) => s.vaaraMerkinta() },
    { aika: klo(19, 11), kuvaus: 'puhelin rikki', toimi: (s) => s.vaihdaPinilla() }
  ]);
  assert.deepEqual(r.virheet, []);
});

test('joulukisa: luovutus toiselle puhelimelle ja ampuja keskeyttää', async () => {
  const { r, sim } = await aja({ siemen: 6 }, [
    { aika: klo(18, 22), kuvaus: 'ampuja 9 keskeyttää', toimi: (s) => s.keskeyta(9) },
    { aika: klo(19, 20), kuvaus: 'luovutus', toimi: (s) => s.luovuta() }
  ]);
  assert.deepEqual(r.virheet, []);
  // Keskeyttänyt ei saa RATA 2:n korttia eikä tulosta.
  assert.equal(sim.kisa.totuus[2][9], '-'.repeat(25));
});

test('joulukisa: Googlen virheet ja kadonneet vastaukset', async () => {
  const { r } = await aja({ siemen: 7, googleVirheet: { kiintio: 0.03, palvelin: 0.03 }, kadonneetVastaukset: 0.05 });
  assert.deepEqual(r.virheet, []);
});

test('joulukisa: ampuja ei saapunut, kirjaaja merkitsee hänet keskeyttäneeksi ryhmän alussa', async () => {
  const { r } = await aja({ siemen: 8 }, [{ aika: klo(17, 55), kuvaus: 'ampuja 10 ei saapunut', toimi: (s) => s.eiSaapunut(10) }]);
  assert.deepEqual(r.virheet, []);
});

test('joulukisa: toimisto poistaa saapumatta jääneen pääsivulta ennen hänen ryhmäänsä', async () => {
  const { r } = await aja({ siemen: 9 }, [{ aika: klo(18, 5), kuvaus: 'ampuja 26 pois', toimi: (s) => s.poisPaasivulta(26) }]);
  assert.deepEqual(r.virheet, []);
});

test('joulukisa: toimisto peruu saapumatta jääneen vain saapumisessa (PERUTTU), puhelin pudottaa hänet ryhmästä', async () => {
  const { r } = await aja({ siemen: 13 }, [{ aika: klo(18, 5), kuvaus: 'ampuja 26 PERUTTU', toimi: (s) => s.peru(26) }]);
  assert.deepEqual(r.virheet, []);
});

test('joulukisa: myöhäinen vapaalle paikalle 33 kesken kisan', async () => {
  const { r } = await aja({ siemen: 10 }, [{ aika: klo(18, 30), kuvaus: 'myöhäinen paikalle 33', toimi: (s) => s.myohainenVapaalle(33) }]);
  assert.deepEqual(r.virheet, []);
});

const testiajo = [
  { aika: klo(17, 50), kuvaus: 'testiajo alkaa', toimi: (s) => s.testi(true) },
  { aika: klo(17, 52), kuvaus: 'puhelin ilman verkkoa', toimi: (s) => s.verkko(false) }
];
const nollaus = [
  { aika: klo(17, 55), kuvaus: 'testiajo päättyy', toimi: (s) => { s.testi(false); s.tauko(true); } },
  { aika: klo(17, 56), kuvaus: 'toimisto nollaa', toimi: (s) => s.nollaa() },
  { aika: klo(17, 58), kuvaus: 'kisa alkaa', toimi: (s) => s.tauko(false) }
];

test('joulukisa: testiajo ja nollaus, testipuhelin palaa verkkoon ennen kisaa ja kirjaa kisan', async () => {
  const { r, sim } = await aja({ siemen: 11 }, [
    ...testiajo, ...nollaus, { aika: klo(17, 57), kuvaus: 'verkko takaisin', toimi: (s) => s.verkko(true) }
  ]);
  assert.deepEqual(r.virheet, []);
  assert.equal(sim.laitteita, 1);
  assert.ok(sim.k.puhelin.tapahtumat.some((t) => /nollaus .*vanhat tiedot pois/.test(t)));
});

for (const [palaa, uudelleenkaynnistys] of [[klo(19, 0), false], [klo(19, 0), true], [null, true]]) {
  test(`joulukisa: testipuhelin rikki, uusi PIN-koodilla, nollaus; vanha palaa ${palaa ? 'kisan aikana' : 'kisan jälkeen'}${uudelleenkaynnistys ? ' uudelleenkäynnistettynä' : ''}`, async () => {
    const palaaMs = palaa ? (palaa - klo(17, 53)) * MIN : null;
    const { r, sim } = await aja({ siemen: 12 }, [
      ...testiajo,
      { aika: klo(17, 53), kuvaus: 'testipuhelin rikki', toimi: (s) => s.vaihdaPinilla({ palaaMs, uudelleenkaynnistys }) },
      ...nollaus
    ]);
    assert.deepEqual(r.virheet, []);
    if (!palaa) {
      // Kisan jälkeen palaava (uudelleenkäynnistetty) avaa ja lähettää: testikortit eivät saa palata.
      const vanha = sim.vanhat[0];
      vanha.verkossa = true;
      await vanha.avaa();
      await vanha.laheta();
      const { tarkistaRyhmittain } = await import('./ryhmittain.js');
      assert.deepEqual(tarkistaRyhmittain(sim).virheet, []);
    }
  });
}

test('joulukisa: nollauksen jälkeen verkko katkeaa RATA 1:n lopussa, RATA 2:lla lähtevät myös RATA 1:n jääneet kortit', async () => {
  // Jääneet kortit lähtevät toisen layoutin tallennuksena, jonka pitää kertoa puhelimen näkemä nollaus.
  const { r, sim } = await aja({ siemen: 5 }, [
    ...testiajo, ...nollaus, { aika: klo(17, 57), kuvaus: 'verkko takaisin', toimi: (s) => s.verkko(true) },
    { aika: klo(19, 38), kuvaus: 'verkko pois', toimi: (s) => s.verkko(false) },
    { aika: klo(19, 58), kuvaus: 'verkko takaisin', toimi: (s) => s.verkko(true) }
  ]);
  assert.deepEqual(r.virheet, []);
  assert.ok(sim.k.puhelin.tapahtumat.some((t) => /lähetti layoutin 1 jääneet kortit \(\d+, 200\)/.test(t)));
});
