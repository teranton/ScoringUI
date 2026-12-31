import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kutsuLinkki, kutsuTeksti, kutsunTila } from './kutsu.js';
import { jasennaReitti } from '../reititys.js';

test('kutsulinkki: osoite hash-osassa, reitti jäsentyy takaisin', () => {
  const linkki = kutsuLinkki('https://tt.example/hallinta.html#/k/vanha', 'kAbc123', ' Matti.M+kisa@Example.com ');
  assert.equal(linkki, 'https://tt.example/hallinta.html#/kutsu/kAbc123/matti.m%2Bkisa%40example.com');
  assert.deepEqual(jasennaReitti(new URL(linkki).hash), { sivu: 'kutsu', kilpailuId: 'kAbc123', sahkoposti: 'matti.m+kisa@example.com' });
});

test('kutsuteksti kertoo tilin, roolin ja linkin', () => {
  const t = kutsuTeksti({ kisaNimi: 'Joulukisa', rooli: 'tulossyotto', sahkoposti: 'A@b.fi', linkki: 'https://x/#/kutsu/k/a%40b.fi' });
  assert.match(t, /"Joulukisa"/);
  assert.match(t, /Tulossyöttö/);
  assert.match(t, /Google-tilillä a@b\.fi/);
  assert.match(t, /https:\/\/x\/#\/kutsu\/k\/a%40b\.fi/);
});

test('kutsun tila: väärä tili ei ole oikea, kirjainkoko ei haittaa', () => {
  const kutsu = { kilpailuId: 'k', sahkoposti: 'a@b.fi' };
  assert.equal(kutsunTila(null, kutsu), 'kirjaudu');
  assert.equal(kutsunTila({ sahkoposti: 'A@B.fi' }, kutsu), 'oikea');
  assert.equal(kutsunTila({ sahkoposti: 'toinen@b.fi' }, kutsu), 'vaara');
  assert.equal(kutsunTila({ sahkoposti: 'toinen@b.fi' }, { kilpailuId: 'k', sahkoposti: '' }), 'oikea');
});
