import { test } from 'node:test';
import assert from 'node:assert/strict';
import { luoMallivarasto, muistiTallennus } from './mallivarasto.js';
import { automaattisellaAikataululla } from './automaattinenAikataulu.js';
import { laskeAikataulu, samaAikataulu, tallennetutValinnat } from '../logiikka/automaattinenAikataulu.js';

// Kääre kuten HallintaApp: näkymän kisa pidetään muuttujassa, ilmoitukset listassa.
async function kaarre(id) {
  const raaka = luoMallivarasto({ tallennus: muistiTallennus() });
  await raaka.kirjaudu({ sahkoposti: 'tero@example.com' });
  const tila = { kisa: await raaka.kilpailu(id), viestit: [] };
  const varasto = automaattisellaAikataululla(raaka, {
    nykyinen: () => tila.kisa, asetaKisa: (f) => { tila.kisa = f(tila.kisa); }, ilmoita: (v) => tila.viestit.push(v), tanaan: () => '2027-01-01'
  });
  return { raaka, varasto, tila };
}

test('Automaattinen aikataulu: kytkentä tekee aikataulun ja uusi ampuja päivittää sen (Sporting)', async () => {
  const { raaka, varasto, tila } = await kaarre('esim-sporting');
  const id = 'esim-sporting';
  await raaka.tallennaAikataulu(id, []);
  tila.kisa = await raaka.kilpailu(id);
  const kilpailu = await varasto.paivitaKilpailu(id, { asetukset: { AIKATAULU_AUTOMAATTINEN: 'TRUE' } }, tila.kisa.kilpailu.versio);
  assert.equal(kilpailu.versio, tila.kisa.kilpailu.versio);
  assert.ok(tila.kisa.aikataulu.length > 0, JSON.stringify(tila.viestit));
  assert.equal(tila.viestit.at(-1).tyyppi, 'ok');
  const ryhmia = Math.max(...tila.kisa.aikataulu.map((p) => p.ryhma));

  // Ampujia lisää, kunnes uusi ryhmä tarvitaan: jokainen saa ryhmän, ja aikataulussa on uusi ryhmä.
  const koko = 6;
  const mukana = tila.kisa.osallistujat.filter((o) => !o.peruttu).length;
  const lisaa = koko * ryhmia - mukana + 1;
  const uudet = await varasto.lisaaOsallistujat(id, Array.from({ length: lisaa }, (_, i) => ({ nimi: `Myöhäinen ${i + 1}`, sarja: 'Y' })));
  assert.ok(uudet.every((o) => o.ryhma > 0), 'palautetut ampujat saavat ryhmän');
  assert.equal(Math.max(...tila.kisa.aikataulu.map((p) => p.ryhma)), ryhmia + 1);
  // Näkymä lisää palautetut ampujat itse: kääre ei lisää niitä toiseen kertaan.
  assert.equal(tila.kisa.osallistujat.filter((o) => o.nimi.startsWith('Myöhäinen')).length, 0);
  assert.ok(samaAikataulu(laskeAikataulu(await raaka.kilpailu(id), {}).paikat, tila.kisa.aikataulu));
});

test('Automaattinen aikataulu: ryhmätön ryhmäkisa saa ryhmät ja aikataulun', async () => {
  const { raaka, varasto, tila } = await kaarre('esim-sporting');
  const id = 'esim-sporting';
  await raaka.tallennaAikataulu(id, []);
  const k = await raaka.kilpailu(id);
  await raaka.tallennaJarjestys(id, k.osallistujat.map((o) => ({ id: o.id, numero: o.numero, ryhma: null })));
  tila.kisa = await raaka.kilpailu(id);
  await raaka.paivitaKilpailu(id, { asetukset: { AIKATAULU_AUTOMAATTINEN: 'TRUE' } }, tila.kisa.kilpailu.versio);
  tila.kisa = await raaka.kilpailu(id);
  await varasto.lisaaOsallistujat(id, [{ nimi: 'Uusi Ampuja', sarja: 'Y' }]);
  const jalkeen = await raaka.kilpailu(id);
  assert.ok(jalkeen.osallistujat.filter((o) => !o.peruttu).every((o) => o.ryhma > 0), JSON.stringify(tila.viestit));
  assert.ok(jalkeen.aikataulu.length > 0);
  assert.equal(varasto.viimeisinAikataulu(id).tila, 'paivitetty');
});

test('Automaattinen aikataulu: layoutin lisäys Radat-sivulla päivittää aikataulun', async () => {
  const { raaka, varasto, tila } = await kaarre('esim-sporting');
  const id = 'esim-sporting';
  tila.kisa = await raaka.kilpailu(id);
  await varasto.paivitaKilpailu(id, { asetukset: { AIKATAULU_AUTOMAATTINEN: 'TRUE' } }, tila.kisa.kilpailu.versio);
  const ennen = tila.kisa.aikataulu.length;
  assert.ok(ennen > 0);
  const nro = Math.max(...tila.kisa.layoutit.map((l) => l.nro)) + 1;
  const asemaNro = Math.max(...tila.kisa.asemat.map((a) => a.nro)) + 1;
  await varasto.tallennaRakenne(id, {
    layoutit: [...tila.kisa.layoutit, { nro, nimi: 'Uusi', paiva: 1 }],
    asemat: [...tila.kisa.asemat, { nro: asemaNro, layoutNro: nro, maks: 25 }]
  });
  assert.equal(varasto.viimeisinAikataulu(id).tila, 'paivitetty', JSON.stringify(tila.viestit));
  assert.ok(tila.kisa.aikataulu.some((p) => p.layoutNro === nro));
});

test('Automaattinen aikataulu: Compak-linja seuraa perumista, Aikataulu-sivun raaka varasto ei laukaise', async () => {
  const { raaka, varasto, tila } = await kaarre('esim-compak');
  const id = 'esim-compak';
  // Esimerkki-Compak on käynnissä: tila tulossa ja tulokset pois, jotta automaattinen päivitys on sallittu.
  tila.kisa = await raaka.kilpailu(id);
  await raaka.paivitaKilpailu(id, { asetukset: { KILPAILUNSTATUS: 'UPCOMING', AIKATAULU_MALLI: 'INLINE' } }, tila.kisa.kilpailu.versio);
  tila.kisa = await raaka.kilpailu(id);
  for (const avain of Object.keys(tila.kisa.tulokset)) {
    const [oid, asema] = avain.split(':');
    await raaka.tallennaTulokset(id, [{ osallistujaId: Number(oid) || oid, asemaNro: Number(asema), osumat: null, versio: tila.kisa.tulokset[avain].versio, avain: `t-${avain}` }]);
  }
  tila.kisa = await raaka.kilpailu(id);
  assert.deepEqual(tila.kisa.tulokset, {});
  await varasto.paivitaKilpailu(id, { asetukset: { AIKATAULU_AUTOMAATTINEN: 'TRUE' } }, tila.kisa.kilpailu.versio);
  const viesti = tila.viestit.at(-1);
  // Esimerkin aikataulu voi olla tehty muilla valinnoilla: silloin se lasketaan kerran käsin.
  if (viesti?.tyyppi === 'varoitus') {
    await raaka.tallennaAikataulu(id, laskeAikataulu(tila.kisa, tallennetutValinnat(tila.kisa.kilpailu)).paikat);
    tila.kisa = await raaka.kilpailu(id);
  }
  const o = tila.kisa.osallistujat.find((x) => !x.peruttu);
  await varasto.paivitaOsallistuja(id, { id: o.id, versio: o.versio, peruttu: true });
  assert.ok(!tila.kisa.aikataulu.some((p) => String(p.osallistujaId) === String(o.id)), 'peruttu pois aikataulusta');
  assert.equal(tila.viestit.at(-1).tyyppi, 'ok');

  // Raaka varasto (Aikataulu-sivun tallennus) ei laske aikataulua uudelleen.
  const maara = tila.viestit.length;
  await varasto.raaka.tallennaJarjestys(id, []);
  assert.equal(tila.viestit.length, maara);
});
