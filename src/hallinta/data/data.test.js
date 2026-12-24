import { test } from 'node:test';
import assert from 'node:assert/strict';
import { luoMallivarasto, muistiTallennus } from './mallivarasto.js';
import { luoTulosjono } from './tulosjono.js';
import { RistiriitaVirhe, OikeusVirhe, VerkkoVirhe } from './virheet.js';

function muistiStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

async function kirjautunut() {
  const v = luoMallivarasto({ tallennus: muistiTallennus() });
  await v.kirjaudu({ sahkoposti: 'Tero@Example.com' });
  return v;
}

test('kirjautumaton ei näe kilpailuja; ensimmäinen kirjautuja on pääkäyttäjä', async () => {
  const v = luoMallivarasto({ tallennus: muistiTallennus() });
  await assert.rejects(() => v.kilpailut(), OikeusVirhe);
  const i = await v.kirjaudu({ sahkoposti: 'Tero@Example.com' });
  assert.equal(i.sahkoposti, 'tero@example.com');
  assert.equal(i.paakayttaja, true);
  assert.ok((await v.kilpailut()).length >= 2);
});

test('toimiston jäsen ei voi muuttaa käyttöoikeuksia, tulossyöttäjä ei osallistujia', async () => {
  const v = await kirjautunut();
  await v.tallennaJasen('esim-compak', { sahkoposti: 'toimisto@example.com', rooli: 'toimisto' });
  await v.tallennaJasen('esim-compak', { sahkoposti: 'syotto@example.com', rooli: 'tulossyotto' });
  await v.kirjaudu({ sahkoposti: 'toimisto@example.com' });
  await assert.rejects(() => v.tallennaJasen('esim-compak', { sahkoposti: 'x@example.com', rooli: 'omistaja' }), OikeusVirhe);
  await v.kirjaudu({ sahkoposti: 'syotto@example.com' });
  await assert.rejects(() => v.lisaaOsallistujat('esim-compak', [{ nimi: 'X Y', sarja: 'Y' }]), OikeusVirhe);
  const k = await v.kilpailu('esim-compak');
  assert.equal(k.rooli, 'tulossyotto');
});

test('osallistujan tallennus vanhalla versiolla on ristiriita', async () => {
  const v = await kirjautunut();
  const k = await v.kilpailu('esim-compak');
  const o = k.osallistujat[0];
  await v.paivitaOsallistuja('esim-compak', { id: o.id, versio: o.versio, seura: 'UUSI' });
  await assert.rejects(() => v.paivitaOsallistuja('esim-compak', { id: o.id, versio: o.versio, seura: 'TOINEN' }), RistiriitaVirhe);
  const loki = await v.muutosloki('esim-compak');
  assert.equal(loki[0].taulu, 'osallistuja');
  assert.equal(loki[0].uusi.seura, 'UUSI');
});

test('tuloksia sisältävää ampujaa ei poisteta', async () => {
  const v = await kirjautunut();
  const k = await v.kilpailu('esim-compak');
  await assert.rejects(() => v.poistaOsallistuja('esim-compak', k.osallistujat[0].id), /perutuksi/);
});

test('tulosjono: lähettää, kuittaa toistetun avaimen ja palauttaa ristiriidan', async () => {
  const v = await kirjautunut();
  const k = await v.kilpailu('esim-sporting');
  const o = k.osallistujat[0];
  const jono = luoTulosjono('esim-sporting', { varasto: v, tallennus: muistiStorage() });
  jono.lisaa({ osallistujaId: o.id, asemaNro: 1, osumat: 7, versio: 0 });
  jono.lisaa({ osallistujaId: o.id, asemaNro: 1, osumat: 8, versio: 0 });
  assert.equal(jono.odottavat().length, 1);
  const t = await jono.laheta();
  assert.equal(t.tallennetut.length, 1);
  assert.equal(t.tallennetut[0].versio, 1);
  assert.equal(jono.odottavat().length, 0);
  // Toinen kone kirjoittaa vanhalla versiolla
  const toinen = luoTulosjono('esim-sporting', { varasto: v, tallennus: muistiStorage() });
  toinen.lisaa({ osallistujaId: o.id, asemaNro: 1, osumat: 6, versio: 0 });
  const r = await toinen.laheta();
  assert.equal(r.ristiriidat.length, 1);
  assert.equal(r.ristiriidat[0].nykyinen.osumat, 8);
  assert.equal(toinen.odottavat().length, 1);
  toinen.paivitaVersio(o.id, 1, r.ristiriidat[0].nykyinen.versio);
  assert.equal((await toinen.laheta()).tallennetut.length, 1);
  // Yli aseman maksimin
  const kolmas = luoTulosjono('esim-sporting', { varasto: v, tallennus: muistiStorage() });
  kolmas.lisaa({ osallistujaId: o.id, asemaNro: 2, osumat: 99, versio: 0 });
  assert.equal((await kolmas.laheta()).virheet.length, 1);
});

test('tulosjono: verkkovirhe jättää tulokset jonoon', async () => {
  const rikki = { tallennaTulokset: async () => { throw new VerkkoVirhe('ei yhteyttä'); } };
  const tallennus = muistiStorage();
  const jono = luoTulosjono('x', { varasto: rikki, tallennus });
  jono.lisaa({ osallistujaId: 'a', asemaNro: 1, osumat: 5, versio: 0 });
  const t = await jono.laheta();
  assert.equal(t.verkkovirhe, true);
  assert.equal(luoTulosjono('x', { varasto: rikki, tallennus }).odottavat().length, 1);
});

test('ilmoittautuneiden siirto lisää osallistujat ja merkitsee siirretyiksi', async () => {
  const v = await kirjautunut();
  const ennen = await v.kilpailu('esim-compak');
  const { lisatyt, ilmoittautumiset } = await v.siirraIlmoittautuneet('esim-compak', ennen.ilmoittautumiset.map((i) => i.id));
  assert.equal(lisatyt.length, 2);
  assert.ok(ilmoittautumiset.every((i) => i.siirretty));
  assert.equal(lisatyt[0].numero, ennen.osallistujat.length + 1);
});

test('viimeistä omistajaa ei voi poistaa', async () => {
  const v = await kirjautunut();
  const k = await v.kilpailu('esim-sporting');
  for (const j of k.jasenet.filter((x) => x.sahkoposti !== 'tero@example.com')) await v.poistaJasen('esim-sporting', j.sahkoposti);
  await assert.rejects(() => v.poistaJasen('esim-sporting', 'tero@example.com'), /omistajaa/);
});
