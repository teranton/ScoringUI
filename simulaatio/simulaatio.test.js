// Kisasimulaattorin skenaariot (simulaatio/ajo.js). Jokainen ajaa kokonaisen Compak-kisan mobiilikirjauksella ja
// tarkistaa, että taulukon kortit ja pääsivun tulokset vastaavat todellisia kiekkoja.
import { before, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { Simulaatio, valmisteleYmparisto } from './ajo.js';

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-19T07:00:00Z') });
  await valmisteleYmparisto();
});

const raportti = (r) => [...r.virheet, '--- huomiot', ...r.huomiot, '--- tilastot', JSON.stringify(r.tilastot)].join('\n');

// Palvelimen omat lokirivit (Googlen simuloidut virheet, kirjuritilit) pois testin tulosteesta.
async function hiljaa(toimi) {
  const alkup = { error: console.error, info: console.info, warn: console.warn };
  Object.assign(console, { error() {}, info() {}, warn() {} });
  try {
    return await toimi();
  } finally {
    Object.assign(console, alkup);
  }
}

async function aja(asetukset, kasikirjoitus = []) {
  const sim = new Simulaatio(asetukset);
  const r = await hiljaa(async () => {
    await sim.alusta();
    return sim.aja({ kasikirjoitus });
  });
  if (r.virheet.length > 0 || process.env.SIMULAATIO_RAPORTTI) console.log(raportti(r), '\n', r.tapahtumat.slice(-40).join('\n'));
  return r;
}

test('perus: 2 rataa, 24 ampujaa, 50 kiekkoa, kirjaajan virheet korjataan', async () => {
  const r = await aja({ siemen: 1 });
  assert.deepEqual(r.virheet, []);
});

const MIN = 60 * 1000;

test('verkko katkeaa radalta 15 minuutiksi: kirjaus jatkuu laitteella, kortit lähtevät yhteyden palattua', async () => {
  const r = await aja({ siemen: 2 }, [
    { aika: 10 * MIN, kuvaus: 'rata 1 ilman verkkoa', toimi: async (sim) => sim.verkko(1, false) },
    { aika: 25 * MIN, kuvaus: 'rata 1 verkko palaa', toimi: async (sim) => sim.verkko(1, true) }
  ]);
  assert.deepEqual(r.virheet, []);
});

test('laite hajoaa kesken aseman: uusi laite PIN-koodilla, vanha palaa myöhemmin lähettämättömine merkintöineen', async () => {
  const r = await aja({ siemen: 3 }, [
    { aika: 14 * MIN, kuvaus: 'rata 2 ilman verkkoa', toimi: async (sim) => sim.verkko(2, false) },
    { aika: 16 * MIN, kuvaus: 'rata 2 laite rikki, PIN-vaihto', toimi: async (sim) => sim.vaihdaPinilla(2, { palaaMs: 20 * MIN }) }
  ]);
  assert.deepEqual(r.virheet, []);
});

test('luovutus toiselle puhelimelle ja QR-siirto ilman verkkoa', async () => {
  const r = await aja({ siemen: 4 }, [
    { aika: 12 * MIN, kuvaus: 'rata 1 luovutus', toimi: async (sim) => sim.luovuta(1) },
    { aika: 30 * MIN, kuvaus: 'rata 2 QR-siirto', toimi: async (sim) => sim.siirraQr(2) }
  ]);
  assert.deepEqual(r.virheet, []);
});

test('Googlen virheet ja kadonneet vastaukset: tallennus on toistettava', async () => {
  const r = await aja({ siemen: 5, googleVirheet: { kiintio: 0.03, palvelin: 0.02 }, kadonneetVastaukset: 0.05 });
  assert.deepEqual(r.virheet, []);
});

test('laitteiden kellot eri aikaan, PIN-vaihto laitteelle, jonka kello on 10 min jäljessä', async () => {
  const r = await aja({ siemen: 6, kelloErot: { 1: 5 * MIN, 2: -3 * MIN } }, [
    { aika: 20 * MIN, kuvaus: 'rata 1 ilman verkkoa', toimi: async (sim) => sim.verkko(1, false) },
    {
      aika: 21 * MIN, kuvaus: 'rata 1 PIN-vaihto jäljessä olevalle kellolle',
      toimi: async (sim) => {
        sim.asetukset.kelloErot = { 1: -10 * MIN };
        await sim.vaihdaPinilla(1, { palaaMs: 5 * MIN });
      }
    }
  ]);
  assert.deepEqual(r.virheet, []);
});

test('iso kisa yhdellä kirjuritilillä: 8 rataa, 96 ampujaa, 200 kiekkoa; Googlen kiintiö ylittyy, mutta kortit menevät perille', async () => {
  const r = await aja({ siemen: 7, radat: 8, ampujia: 96, virheTn: 0.01 });
  assert.deepEqual(r.virheet, []);
  assert.ok(r.huomiot.some((h) => h.startsWith('Kiintiö: Google torjui')), 'yksi tili ei riitä 8 radalle');
});

test('iso kisa kahdella kirjuritilillä: kiintiö riittää', async () => {
  const r = await aja({ siemen: 7, radat: 8, ampujia: 96, virheTn: 0.01, kirjureita: 2 });
  assert.deepEqual(r.virheet, []);
  assert.deepEqual(r.huomiot.filter((h) => h.startsWith('Kiintiö')), []);
});

for (const uudelleenkaynnistys of [false, true]) {
  test(`vanha laite palaa väärällä merkinnällä${uudelleenkaynnistys ? ' (sovellus käynnistetään uudelleen)' : ''}: ristiriita lokiin, taulukon merkintä jää`, async () => {
    const r = await aja({ siemen: 8 }, [
      { aika: 18 * MIN, kuvaus: 'rata 1 ilman verkkoa', toimi: async (sim) => sim.verkko(1, false) },
      { aika: 18 * MIN + 2000, kuvaus: 'rata 1 väärä merkintä', toimi: async (sim) => sim.vaaraMerkinta(1) },
      { aika: 19 * MIN, kuvaus: 'rata 1 PIN-vaihto', toimi: async (sim) => sim.vaihdaPinilla(1, { palaaMs: 10 * MIN, uudelleenkaynnistys }) }
    ]);
    assert.deepEqual(r.virheet, []);
    assert.ok(r.huomiot.some((h) => /KORVATTU LAITE.*ERI MERKINTÄÄ/.test(h)), r.huomiot.join('\n'));
  });
}

test('rata paperille ja takaisin: paperin tulokset pääsivulla, laite ohittaa paperilla ampuneet', async () => {
  const r = await aja({ siemen: 9 }, [
    { aika: 20 * MIN, kuvaus: 'rata 2 paperille', toimi: async (sim) => sim.paperille(2, { lisaa: 3 }) },
    { aika: 35 * MIN, kuvaus: 'rata 2 mobiiliin', toimi: async (sim) => sim.mobiiliin(2) }
  ]);
  assert.deepEqual(r.virheet, []);
});

test('keskeyttänyt ampuja, vapaat paikat ja tauko aikataulussa', async () => {
  const r = await aja({ siemen: 10, ampujia: 26, vapaat: [5, 18], tauko: 8 }, [
    { aika: 15 * MIN, kuvaus: 'rata 1 ampuja keskeyttää', toimi: async (sim) => {
      const kohta = sim.kirjaajat[0].laite.kohta();
      sim.keskeyta(1, kohta.nro);
    } }
  ]);
  assert.deepEqual(r.virheet, []);
});

test('myöhään ilmoittautunut pääsivulle kesken kisan: laite lisää hänet jokaisen radan jonon perään', async () => {
  const r = await aja({ siemen: 12 }, [{ aika: 15 * MIN, kuvaus: 'myöhäinen pääsivulle', toimi: async (sim) => sim.myohainen() }]);
  assert.deepEqual(r.virheet, []);
});

test('myöhäinen, jonka ilmoittautuminen on peruttu (PERUTTU), ei tule jonoon', async () => {
  const r = await aja({ siemen: 13 }, [
    { aika: 5 * MIN, kuvaus: 'peruttu myöhäinen pääsivulle', toimi: async (sim) => sim.myohainen({ peruttu: true }) },
    { aika: 6 * MIN, kuvaus: 'myöhäinen pääsivulle', toimi: async (sim) => sim.myohainen() }
  ]);
  assert.deepEqual(r.virheet, []);
});

test('ampuja ei saapunut: kirjaaja ohittaa hänet, toimisto poistaa hänet aikataulusta, muut radat pudottavat hänet', async () => {
  const r = await aja({ siemen: 14, ampujia: 30 }, [
    { aika: 30 * 1000, kuvaus: 'rata 2 ohittaa seuraavan', toimi: async (sim) => {
      sim.ohitettu = sim.ohitaSeuraava(2);
    } },
    { aika: 90 * 1000, kuvaus: 'toimisto poistaa ohitetun aikataulusta', toimi: async (sim) => sim.poisAikataulusta(sim.ohitettu) }
  ]);
  assert.deepEqual(r.virheet, []);
});

for (const suurin of [false, true]) {
  test(`toimisto poistaa saapumatta jääneen aikataulusta kesken kisan${suurin ? ' (suurin numero, myös PERUTTU pääsivulla)' : ' (pääsivu ennallaan)'}: laitteet pudottavat hänet`, async () => {
    const r = await aja({ siemen: 15, ampujia: 30 }, [
      { aika: 2 * MIN, kuvaus: 'pois aikataulusta', toimi: async (sim) => sim.poisAikataulusta(sim.kaukanaJonossa({ suurin }), { tyhja: suurin, peruttu: suurin }) }
    ]);
    assert.deepEqual(r.virheet, []);
  });
}

for (const tapa of ['palaa ennen kisaa', 'palaa kesken kisan', 'palaa kisan jälkeen uudelleenkäynnistettynä']) {
  test(`testiajo ja nollaus ennen kisaa: vanha laite ${tapa} eikä tuo testikortteja takaisin`, async () => {
    const palaaMs = { 'palaa ennen kisaa': 3 * MIN, 'palaa kesken kisan': 15 * MIN, 'palaa kisan jälkeen uudelleenkäynnistettynä': null }[tapa];
    const r = await aja({ siemen: 16 }, [
      // Testiajo: rata 1:n laite jää ilman verkkoa lähettämättömine kortteineen ja korvataan PIN-koodilla.
      { aika: 3 * MIN, kuvaus: 'rata 1 ilman verkkoa', toimi: async (sim) => sim.verkko(1, false) },
      { aika: 5 * MIN, kuvaus: 'rata 1 laite rikki', toimi: async (sim) => sim.vaihdaPinilla(1, { palaaMs, uudelleenkaynnistys: tapa.includes('uudelleen') }) },
      { aika: 6 * MIN, kuvaus: 'testi päättyy', toimi: async (sim) => sim.tauko(true) },
      { aika: 7 * MIN, kuvaus: 'nollaus', toimi: async (sim) => sim.nollaa() },
      { aika: 9 * MIN, kuvaus: 'kisa alkaa', toimi: async (sim) => sim.tauko(false) }
    ]);
    assert.deepEqual(r.virheet, []);
    assert.ok(r.tapahtumat.some((t) => /nollaus .*vanhat tiedot pois|torjuttiin: nollattu/.test(t)), 'laitteet näkivät nollauksen');
  });
}

test('nollauksen jälkeen QR-siirto: uusi laite ottaa radan ja siirretyt kortit (siirtolinkki kertoo nähdyn nollauksen)', async () => {
  const r = await aja({ siemen: 17 }, [
    { aika: 3 * MIN, kuvaus: 'testi päättyy', toimi: async (sim) => sim.tauko(true) },
    { aika: 4 * MIN, kuvaus: 'nollaus', toimi: async (sim) => sim.nollaa() },
    { aika: 6 * MIN, kuvaus: 'kisa alkaa', toimi: async (sim) => sim.tauko(false) },
    { aika: 20 * MIN, kuvaus: 'rata 2 ilman verkkoa', toimi: async (sim) => sim.verkko(2, false) },
    { aika: 22 * MIN, kuvaus: 'rata 2 QR-siirto', toimi: async (sim) => sim.siirraQr(2) }
  ]);
  assert.deepEqual(r.virheet, []);
});

for (const suurin of [false, true]) {
  test(`toimisto peruu saapumatta jääneen vain pääsivulla (PERUTTU)${suurin ? ', suurin numero' : ''}: laitteet pudottavat hänet`, async () => {
    const r = await aja({ siemen: 18, ampujia: 30 }, [
      { aika: 2 * MIN, kuvaus: 'PERUTTU pääsivulle', toimi: async (sim) => sim.peru(sim.kaukanaJonossa({ suurin })) }
    ]);
    assert.deepEqual(r.virheet, []);
  });
}

test('toimisto merkitsee vahingossa PERUTTU ampujalle, joka ampuu: laite pitää hänet, ja peruutuksen poisto palauttaa muut radat', async () => {
  const r = await aja({ siemen: 19, ampujia: 30 }, [
    { aika: 30 * MIN, kuvaus: 'väärä peruutus', toimi: async (sim) => {
      // Ampuja, jonka kortti on kesken jollakin radalla.
      const nro = sim.kisa.ampujat.map((a) => a.nro).find((n) => sim.kirjaajat.some((k) => /[XO]/.test(k.laite.tila.kortit[n]?.merkit || '')
        && (k.laite.tila.kortit[n]?.merkit || '').includes('-')));
      assert.ok(nro, 'ampuja, joka on kesken');
      sim.vaaraNro = nro;
      sim.vaaraPeruutus(nro);
    } },
    { aika: 36 * MIN, kuvaus: 'peruutus pois', toimi: async (sim) => sim.vaaraPeruutus(sim.vaaraNro, true) }
  ]);
  assert.deepEqual(r.virheet, []);
});
