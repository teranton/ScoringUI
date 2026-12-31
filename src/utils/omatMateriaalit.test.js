import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jasennaMateriaalipolku, materiaalinOsoite, omaMateriaali, tunnistaTiedosto } from './omatMateriaalit.js';
import { extractMaterialGuidesFromRows, extractSponsorLogosFromRows } from './materials.js';

const TIIVISTE = 'a'.repeat(32);

test('omaMateriaali: vain kisan oma polku tunnistetaan', () => {
  const url = materiaalinOsoite('kAbc_123', TIIVISTE, 'png');
  assert.equal(url, `/api/logoProxy?materiaali=kAbc_123/${TIIVISTE}.png`);
  assert.equal(omaMateriaali(url), url);
  assert.equal(omaMateriaali(` ${url} `), url);
  assert.equal(omaMateriaali(`/api/logoProxy?materiaali=kAbc_123%2F${TIIVISTE}.pdf`), `/api/logoProxy?materiaali=kAbc_123/${TIIVISTE}.pdf`);
  assert.equal(omaMateriaali(`/api/logoProxy?materiaali=../x/${TIIVISTE}.png`), null);
  assert.equal(omaMateriaali(`/api/logoProxy?materiaali=k/${TIIVISTE}.svg`), null);
  assert.equal(omaMateriaali(`/api/logoProxy?materiaali=k/${TIIVISTE}.png&url=x`), null);
  assert.equal(omaMateriaali('/api/logoProxy?materiaali=%E0%A4%A'), null);
  assert.equal(omaMateriaali('https://drive.google.com/uc?id=1'), null);
  assert.deepEqual(jasennaMateriaalipolku(`k1/${TIIVISTE}.webp`), { kilpailuId: 'k1', tiiviste: TIIVISTE, paate: 'webp' });
});

test('tunnistaTiedosto: muoto sisällön alusta', () => {
  const tayta = (alku) => Buffer.concat([Buffer.from(alku), Buffer.alloc(16)]);
  assert.equal(tunnistaTiedosto(tayta([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'png');
  assert.equal(tunnistaTiedosto(tayta([0xff, 0xd8, 0xff, 0xe0])), 'jpg');
  assert.equal(tunnistaTiedosto(tayta([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')])), 'webp');
  assert.equal(tunnistaTiedosto(tayta([...Buffer.from('%PDF-1.7')])), 'pdf');
  assert.equal(tunnistaTiedosto(tayta([...Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">')])), null);
  assert.equal(tunnistaTiedosto(tayta([...Buffer.from('<html>')])), null);
  assert.equal(tunnistaTiedosto(Buffer.from([0x89, 0x50])), null);
});

test('julkinen sivu: ladattu logo ja ohje omasta osoitteesta, Drive proxyn kautta', () => {
  const logo = materiaalinOsoite('k1', TIIVISTE, 'png');
  const ohje = materiaalinOsoite('k1', TIIVISTE, 'pdf');
  const rivit = [
    ['', 'LOGO: Sponsori', logo],
    ['', 'LOGO: Drive', 'https://drive.google.com/uc?id=1'],
    ['', 'OHJE: Kilpailukutsu', ohje]
  ];
  const logot = extractSponsorLogosFromRows(rivit);
  assert.deepEqual(logot.map((l) => l.src), [logo, `/api/logoProxy?url=${encodeURIComponent('https://drive.google.com/uc?id=1')}`]);
  assert.equal(logot[0].alt, 'Sponsori');
  assert.deepEqual(extractMaterialGuidesFromRows(rivit), [{ title: 'Kilpailukutsu', description: '', url: ohje }]);
});
