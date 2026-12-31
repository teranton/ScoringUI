import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kaavionOttelut, paivitaSarja, tasatulokset, voittaja, kierroksenNimi } from './finaali.js';

const ampujat = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, nimi: `Ampuja ${i + 1}`, tulos: 100 - i }));

test('finaali: kaavio paras vastaan heikoin, myöhemmät kierrokset ja pronssi tyhjinä', () => {
  const o = kaavionOttelut('A', ampujat(8), 8);
  assert.deepEqual(o.map((x) => x.kierros), ['Puolivälierä', 'Puolivälierä', 'Puolivälierä', 'Puolivälierä', 'Välierä', 'Välierä', 'Pronssiottelu', 'Finaali']);
  assert.deepEqual(o.slice(0, 4).map((x) => [x.siemenA, x.siemenB]), [[1, 8], [2, 7], [3, 6], [4, 5]]);
  assert.equal(o[0].osallistujaA, 1);
  assert.equal(kierroksenNimi(16), '32 parasta');
  assert.throws(() => kaavionOttelut('A', ampujat(3), 4), /vain 3/);
});

test('finaali: voittaja tuloksesta tai merkinnästä, tasapeli kesken', () => {
  assert.equal(voittaja({ tulosA: 20, tulosB: 18 }), 'A');
  assert.equal(voittaja({ tulosA: 20, tulosB: 20 }), null);
  assert.equal(voittaja({ tulosA: 20, tulosB: 20, voittaja: 'b' }), 'B');
  assert.equal(voittaja({ nimiA: 'X', nimiB: 'Y', voittaja: 'y' }), 'B');
});

test('finaali: voittajat jatkavat siemenjärjestyksessä, välierän häviäjät pronssiin', () => {
  let o = kaavionOttelut('A', ampujat(4), 4);
  o[0] = { ...o[0], tulosA: 18, tulosB: 20 }; // 4 voittaa 1:n
  o[1] = { ...o[1], tulosA: 22, tulosB: 21 }; // 2 voittaa 3:n
  let r = paivitaSarja(o);
  assert.ok(r.muuttui);
  const finaali = r.ottelut.find((x) => x.kierros === 'Finaali');
  const pronssi = r.ottelut.find((x) => x.kierros === 'Pronssiottelu');
  assert.deepEqual([finaali.siemenA, finaali.siemenB, finaali.nimiA], [2, 4, 'Ampuja 2']);
  assert.deepEqual([pronssi.siemenA, pronssi.siemenB], [1, 3]);
  // Finaalin tulos: voittaja ilmoitetaan, eikä mikään muutu.
  o = r.ottelut.map((x) => (x.kierros === 'Finaali' ? { ...x, tulosA: 15, tulosB: 15, voittaja: 'B' } : x));
  r = paivitaSarja(o);
  assert.equal(r.muuttui, false);
  assert.match(r.viestit.join(), /voittaja Ampuja 4/);
});

test('finaali: tasapeli pysäyttää, tuloksellista ottelua muilla ampujilla ei muuteta', () => {
  const o = kaavionOttelut('A', ampujat(4), 4);
  o[0] = { ...o[0], tulosA: 20, tulosB: 20 };
  o[1] = { ...o[1], tulosA: 22, tulosB: 21 };
  let r = paivitaSarja(o);
  assert.equal(r.muuttui, false);
  assert.match(r.viestit.join(), /tasapeli/);
  o[0] = { ...o[0], voittaja: 'A' };
  const f = o.findIndex((x) => x.kierros === 'Finaali');
  o[f] = { ...o[f], nimiA: 'Joku', nimiB: 'Muu', tulosA: 3 };
  r = paivitaSarja(o);
  assert.equal(r.muuttui, false);
  assert.match(r.viestit.join(), /jo tulos/);
});

test('finaali: tasatulokset ilman ratkoa', () => {
  const a = [{ tulos: 50 }, { tulos: 49 }, { tulos: 49 }, { tulos: 48, ratko1: null }];
  assert.deepEqual(tasatulokset(a, 2), [[2, 3]]);
  assert.deepEqual(tasatulokset([{ tulos: 50, ratko1: 3 }, { tulos: 50, ratko1: 2 }], 2), []);
});
