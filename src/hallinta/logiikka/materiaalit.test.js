import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esikatseluOsoite, hyvaksytyt, lajinRivit, linkinVirhe, lisaaLinkki, nimea, nimiTiedostosta, onLadattu, poista, siirra } from './materiaalit.js';

const lista = [
  { id: 1, tyyppi: 'OHJE', nimi: 'Kutsu', url: 'https://x/k.pdf', jarjestys: 0 },
  { id: 2, tyyppi: 'LOGO', nimi: 'A', url: 'https://x/a.png', jarjestys: 1 },
  { id: 3, tyyppi: 'LOGO', nimi: 'B', url: 'https://x/b.png', jarjestys: 2 },
  { id: 4, tyyppi: 'OHJE', nimi: 'Kartta', url: 'https://x/m.pdf', jarjestys: 3 }
];
const nimet = (l) => l.map((m) => m.nimi);

test('materiaalit: järjestys, poisto, nimi ja linkki lajin sisällä', () => {
  assert.deepEqual(nimet(lajinRivit(lista, 'LOGO')), ['A', 'B']);
  const siirretty = siirra(lista, 'LOGO', 1, -1);
  assert.deepEqual(nimet(siirretty), ['B', 'A', 'Kutsu', 'Kartta']);
  assert.deepEqual(siirretty.map((m) => m.jarjestys), [0, 1, 2, 3]);
  assert.equal(siirra(lista, 'LOGO', 0, -1), null);
  assert.equal(siirra(lista, 'OHJE', 1, 1), null);
  assert.deepEqual(nimet(poista(lista, 'OHJE', 0)), ['A', 'B', 'Kartta']);
  assert.deepEqual(nimet(nimea(lista, 'LOGO', 1, 'Bee')), ['A', 'Bee', 'Kutsu', 'Kartta']);
  assert.deepEqual(nimet(lisaaLinkki(lista, 'OHJE', 'Säännöt', 'https://x/s.pdf')), ['A', 'B', 'Kutsu', 'Kartta', 'Säännöt']);
});

test('materiaalit: linkit, esikatselu ja tiedostotyypit', () => {
  assert.equal(linkinVirhe('https://drive.google.com/file/d/1'), '');
  assert.match(linkinVirhe('http://x.fi/a.png'), /https/);
  assert.match(linkinVirhe('javascript:alert(1)'), /https/);
  assert.match(linkinVirhe('x'), /koko osoite/);
  const oma = `/api/logoProxy?materiaali=k1/${'b'.repeat(32)}.png`;
  assert.equal(esikatseluOsoite(oma), oma);
  assert.equal(esikatseluOsoite('https://drive.google.com/uc?id=1'), `/api/logoProxy?url=${encodeURIComponent('https://drive.google.com/uc?id=1')}`);
  assert.equal(esikatseluOsoite('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
  assert.equal(esikatseluOsoite('data:text/html;base64,AAAA'), null);
  assert.equal(esikatseluOsoite('javascript:alert(1)'), null);
  assert.ok(onLadattu(oma));
  assert.ok(!onLadattu('https://drive.google.com/uc?id=1'));
  assert.equal(hyvaksytyt('LOGO'), 'image/png,image/jpeg,image/webp');
  assert.ok(hyvaksytyt('OHJE').includes('application/pdf'));
  assert.equal(nimiTiedostosta('Sponsori_logo-2027.png'), 'Sponsori logo 2027');
});
