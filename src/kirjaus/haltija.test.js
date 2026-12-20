import { test } from 'node:test';
import assert from 'node:assert/strict';
import { laitteenNimi, linjaTilasta, lueSiirto, otaLinja, otaTaydennykset, radanNimi, siirtoLinkki, yhdistaSiirto } from './haltija.js';

const MERKIT = 'XXOXX' + 'XO' + '-'.repeat(18);

test('siirtolinkki ja sen luku: kortit, haltija-avain ja linja', () => {
  const linja = { lisatyt: [{ nro: 9, nimi: 'Äijälä Åke' }], ohitetut: [4], tauot: [], tauotPois: [], keskeyttaneet: [1], ohjelma: 'SDD' };
  const linkki = siirtoLinkki({
    perus: 'https://x.example/kirjaus.html?_vercel_share=abc',
    koodi: 'v1.payload.sig',
    haltija: 'h1.3.Ab-_c',
    kortit: [{ nro: 12, versio: 1761558000123, merkit: MERKIT }, { nro: 3, versio: 5, merkit: '-'.repeat(25) }],
    linja,
    nollaus: '2026-12-21 18:05:00'
  });
  assert.ok(linkki.startsWith('https://x.example/kirjaus.html?_vercel_share=abc#k=v1.payload.sig&h=h1.3.Ab-_c&c=12.'));
  assert.ok(linkki.length < 400);
  const { koodi, siirto } = lueSiirto(linkki.slice(linkki.indexOf('#')));
  assert.equal(koodi, 'v1.payload.sig');
  assert.equal(siirto.haltija, 'h1.3.Ab-_c');
  assert.deepEqual(siirto.kortit, [{ nro: 12, versio: 1761558000123, merkit: MERKIT }, { nro: 3, versio: 5, merkit: '-'.repeat(25) }]);
  assert.deepEqual(siirto.linja, linja);
  assert.equal(siirto.nollaus, '2026-12-21 18:05:00');
});

test('tavallinen ratalinkki ei ole siirto; rikkinäiset osat ohitetaan', () => {
  assert.deepEqual(lueSiirto('#k=v1.a.b'), { koodi: 'v1.a.b', siirto: null });
  const { siirto } = lueSiirto('#k=v1.a.b&h=h1.1.x&c=0.5.X_2.zz.XQ_4.5.X&t=%%%');
  assert.deepEqual(siirto.kortit, [{ nro: 4, versio: 5, merkit: 'X'.padEnd(25, '-') }]);
  assert.equal(siirto.linja, null);
  // Vanhemman version linkki: ei n:ää.
  assert.equal(siirto.nollaus, null);
});

test('siirron yhdistäminen: uudempi versio voittaa, siirretyt lähetetään, linja tulee mukaan', () => {
  const tila = { kortit: { 3: { merkit: MERKIT, versio: 10, lahetetty: true }, 4: { merkit: MERKIT, versio: 10, lahetetty: true } }, ohitetut: [], luovutettu: true, haltija: 'h1.1.vanha' };
  const uusi = yhdistaSiirto(tila, {
    haltija: 'h1.2.x',
    kortit: [{ nro: 3, versio: 11, merkit: 'X'.repeat(25) }, { nro: 4, versio: 9, merkit: 'O'.repeat(25) }],
    linja: { ohitetut: [7], ohjelma: 'SSSD' }
  });
  assert.deepEqual(uusi.kortit[3], { merkit: 'X'.repeat(25), versio: 11, lahetetty: false });
  assert.equal(uusi.kortit[4].versio, 10);
  assert.deepEqual(uusi.ohitetut, [7]);
  assert.equal(uusi.ohjelma, 'SSSD');
  assert.equal(uusi.siirtoAvain, 'h1.2.x');
  assert.equal(uusi.luovutettu, false);
  assert.equal(uusi.haltija, null);
  // Vanhan laitteen näkemä nollaus tulee mukaan, joten uuden laitteen avaus ei poista siirrettyjä kortteja. Ilman n:ää
  // (vanhempi versio) laite pitää omansa; tyhjä n = vanha laite ei nähnyt nollausta.
  assert.equal(uusi.nollaus, '');
  assert.equal(yhdistaSiirto({ ...tila, nollaus: 'x' }, { haltija: 'h1.2.x', kortit: [], linja: null, nollaus: null }).nollaus, 'x');
  assert.equal(yhdistaSiirto({ ...tila, nollaus: 'x' }, { haltija: 'h1.2.x', kortit: [], linja: null, nollaus: '' }).nollaus, '');
  assert.equal(yhdistaSiirto(tila, { haltija: 'h1.2.x', kortit: [], linja: null, nollaus: '2026-12-21 18:05:00' }).nollaus, '2026-12-21 18:05:00');
});

test('linjan tila ja laitteen nimi', () => {
  assert.deepEqual(linjaTilasta({ ohitetut: [2], kortit: {} }), { lisatyt: [], ohitetut: [2], tauot: [], tauotPois: [], keskeyttaneet: [], paperiValmiit: [], ohjelma: null });
  assert.deepEqual(otaLinja({ ohjelma: 'SDD', tauot: [1] }, { tauot: [] }), { ohjelma: null, tauot: [] });
  assert.equal(laitteenNimi('abcd-1234', 'Mozilla/5.0 (Linux; Android 14) AppleWebKit Chrome/130 Mobile Safari'), 'Android Chrome …1234');
  assert.equal(laitteenNimi('abcd-9f9f', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Version/18.0 Mobile/15E148 Safari/604.1'), 'iPhone Safari …9f9f');
});

test('täydennykset: vain tyhjät kiekot ja vain uudet merkinnät, perumat eivät palaa', () => {
  const kortit = { 3: { merkit: 'XXOXX' + '-'.repeat(20), versio: 100, lahetetty: true } };
  const t = 'OOOOO' + 'XXX' + '-'.repeat(17);
  const eka = otaTaydennykset(kortit, { 3: t, 4: 'X' + '-'.repeat(24) }, {}, 25, 50);
  assert.equal(eka.taytetyt, 2);
  assert.deepEqual(eka.kortit[3], { merkit: 'XXOXX' + 'XXX' + '-'.repeat(17), versio: 101, lahetetty: false });
  assert.equal(eka.kortit[4].merkit, 'X' + '-'.repeat(24));
  // Sama täydennys uudelleen: ei muutosta, vaikka laite olisi perunut kiekon 8.
  const peruttu = { ...eka.kortit, 3: { merkit: 'XXOXX' + 'XX' + '-'.repeat(18), versio: 102, lahetetty: true } };
  const toka = otaTaydennykset(peruttu, { 3: t }, eka.sovelletut, 25, 60);
  assert.equal(toka.taytetyt, 0);
  assert.equal(toka.kortit, peruttu);
  // Laajentunut täydennys tuo vain uudet kiekot.
  const kolmas = otaTaydennykset(peruttu, { 3: 'OOOOO' + 'XXXX' + '-'.repeat(16) }, eka.sovelletut, 25, 200);
  assert.equal(kolmas.kortit[3].merkit, 'XXOXX' + 'XX-X' + '-'.repeat(16));
  assert.equal(kolmas.kortit[3].versio, 200);
});

test('radan nimi vaihdon näkymissä kuten kilpailutoimiston PIN-listassa', () => {
  assert.equal(radanNimi(2, 'R2'), 'Rata 2 (R2)');
  assert.equal(radanNimi(3, ''), 'Rata 3');
  assert.equal(radanNimi(4), 'Rata 4');
  assert.equal(radanNimi(2, 'Rata 2'), 'Rata 2');
  assert.equal(radanNimi(2, '2'), 'Rata 2');
  assert.equal(radanNimi(2, 'Rata 12'), 'Rata 2 (Rata 12)');
});

test('siirtolinkki: tapahtumat kulkevat, myös kun base64 sisältää alaviivan', async () => {
  const { siirtoLinkki, lueSiirto } = await import('./haltija.js');
  const kortit = [{ nro: 3, versio: 7, merkit: 'XO' + '-'.repeat(23), tapahtumat: 'V1 ???' }, { nro: 4, versio: 8, merkit: 'X' + '-'.repeat(24) }];
  const linkki = siirtoLinkki({ perus: 'https://x/kirjaus.html', koodi: 'v1.a.b', haltija: 'h1.1.abc', kortit, linja: null });
  const { siirto } = lueSiirto(linkki.split('#')[1]);
  assert.equal(siirto.kortit.length, 2);
  assert.equal(siirto.kortit[0].tapahtumat, 'V1 ???');
  assert.equal(siirto.kortit[1].tapahtumat, undefined);
});
