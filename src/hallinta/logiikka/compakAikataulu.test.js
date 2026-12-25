import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compakAikataulu, compakRakenne, kiertojarjestys } from './compakAikataulu.js';

const ampujat = (n) => Array.from({ length: n }, (_, i) => ({ id: `a${i + 1}`, numero: i + 1 }));
const layoutit = (n) => Array.from({ length: n }, (_, i) => ({ nro: i + 1 }));
const jono = (p, nro) => p.filter((x) => x.layoutNro === nro && !x.tauko).map((x) => x.numero);

test('Compak linja: jokainen ampuja ampuu jokaisen radan, jonot kiertävät ryhmittäin', () => {
  const p = compakAikataulu({ ampujat: ampujat(8), layoutit: layoutit(2), alkuaika: '09:00', ampujanAika: '3:00' });
  assert.deepEqual(jono(p, 1), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(jono(p, 2), [5, 6, 7, 8, 1, 2, 3, 4]);
  assert.equal(p.find((x) => x.layoutNro === 2 && x.numero === 1).aika, '9.12');
  // Järjestys juoksee layoutin sisällä: layout 1 ensin, sitten 2.
  assert.deepEqual([...new Set(p.map((x) => x.layoutNro))], [1, 2]);
});

test('Compak linja: suunta, puolitus ja siirto kuten taulukon lomakkeessa', () => {
  assert.deepEqual(kiertojarjestys(3, 'next', 0, 'full'), [[1, 2, 3], [3, 1, 2], [2, 3, 1]]);
  assert.deepEqual(kiertojarjestys(3, 'previous', 0, 'full'), [[1, 2, 3], [2, 3, 1], [3, 1, 2]]);
  const vaihdettu = compakAikataulu({ ampujat: ampujat(8), layoutit: layoutit(2), puolitaVaihda: true });
  assert.deepEqual(jono(vaihdettu, 1), [3, 4, 1, 2, 7, 8, 5, 6]);
  const siirretty = compakAikataulu({ ampujat: ampujat(8), layoutit: layoutit(2), siirto: 1 });
  assert.deepEqual(jono(siirretty, 1), [5, 6, 7, 8, 1, 2, 3, 4]);
});

test('Compak linja: kaksi kierrosta kahdella radalla on neljä layoutia, toinen kierros vaihdon jälkeen', () => {
  const p = compakAikataulu({ ampujat: ampujat(4), layoutit: layoutit(4), kierrokset: 2, ampujanAika: '3:00', vaihtoTauko: 15 });
  assert.deepEqual(jono(p, 1), [1, 2, 3, 4]);
  assert.deepEqual(jono(p, 3), [1, 2, 3, 4]);
  assert.deepEqual(jono(p, 4), [3, 4, 1, 2]);
  // 4 ampujaa × 3 min = 12 min, vaihto 15 min → 9.27
  assert.equal(p.find((x) => x.layoutNro === 3).aika, '9.27');
  assert.ok(p.filter((x) => x.layoutNro === 3).every((x) => x.kierros === 2));
});

test('Compak linja: lounastauko radan n:nnen ampujan jälkeen, vapaat numerot paikkoina', () => {
  const lista = [{ id: 'a', numero: 1 }, { id: 'b', numero: 3 }, { id: 'c', numero: 4 }];
  const p = compakAikataulu({ ampujat: lista, layoutit: layoutit(1), ampujanAika: '3:00', lounasJalkeen: 2, lounasKesto: 30 });
  assert.deepEqual(p.map((x) => (x.tauko ? 'TAUKO' : x.numero)), [1, 2, 'TAUKO', 3, 4]);
  assert.equal(p[1].osallistujaId, null);
  assert.equal(p[3].aika, '9.36');
  const ilman = compakAikataulu({ ampujat: lista, layoutit: layoutit(1), tyhjatNumerot: false });
  assert.deepEqual(ilman.map((x) => x.numero), [1, 3, 4]);
  // Numerointi 101:stä: vapaat paikat vain käytettyjen numeroiden välissä, ei 1..100.
  const sadat = compakAikataulu({ ampujat: [{ id: 'x', numero: 101 }, { id: 'y', numero: 103 }], layoutit: layoutit(1), ampujanAika: '3:00' });
  assert.deepEqual(sadat.map((x) => x.numero), [101, 102, 103]);
  assert.equal(sadat[0].aika, '9.00');
});

test('Compak linja: yksi linja limittäin, kierto siirtää jonon alun loppuun', () => {
  const p = compakAikataulu({ ampujat: ampujat(6), layoutit: layoutit(2), linjamalli: 'yksi', limitys: 2, kierto: 2, ampujanAika: '3:00' });
  assert.deepEqual(jono(p, 1), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(jono(p, 2), [3, 4, 5, 6, 1, 2]);
  // Layout 2 alkaa, kun jonon 3. ampuja (siirron jälkeen ensimmäinen) on aloittanut layoutin 1 ja 2 vuoroa kulunut.
  assert.equal(p.find((x) => x.layoutNro === 2).aika, '9.12');
});

test('Compak linja: virheelliset valinnat', () => {
  assert.throws(() => compakRakenne(3, { kierrokset: 2 }), /ei jakaudu/);
  assert.throws(() => compakRakenne(5, { linjamalli: 'yksi' }), /enintään 4/);
  assert.throws(() => compakRakenne(2, { linjamalli: 'yksi', limitys: 2, lounasJalkeen: 5, lounasKesto: 30 }), /Lounastauko/);
});
