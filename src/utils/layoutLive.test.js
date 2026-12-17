import test from 'node:test';
import assert from 'node:assert/strict';
import { aktiivinenLayout, compakLayoutit, layoutLiveTila, lueLayoutKortit } from './layoutLive.js';

const SPEKSIT = [
  ['', 'KILPAILUTYYPPI', 'COMPAK'], ['', 'AIKATAULU_MALLI', 'GROUPS'], ['', 'RATA1_NIMI', 'RATA 1'], ['', 'RATA2_NIMI', 'RATA 2'],
  ['', 'LAYOUT/KISA', '2'], ['', 'RATOJA_RINNAKKAIN', '1'],
  ['', '', '', '', '', 'Asema', 'Maks'], ['', '', '', '', '', '1', '25'], ['', '', '', '', '', '2', '25']
];
const AIKATAULUT = [{ nimi: 'Aikataulu', rivit: [
  ['Tiistai'], ['Start', 'RATA 1'], ['18:00', 'Ryhmä 1'], ['18:25', 'Ryhmä 2'], ['18:50', 'Ryhmä 3'],
  ['Start', 'RATA 2'], ['19:30', 'Ryhmä 1'], ['19:55', 'Ryhmä 2'], ['20:20', 'Ryhmä 3']
] }];
const otsikko = (s) => ['NRO', 'NIMI', 'TULOS', 'PÄIVITETTY', 'RYHMÄ', 'HYVÄKSYTTY', `ASEMA ${s}`, ...Array.from({ length: 25 }, (_, i) => `${s}/${i + 1}`)];
const rivi = (nro, nimi, ryhma, merkit, aika = '17.12.2026 klo 12.41.26', hyv = '') => [nro, nimi, '', aika, ryhma, hyv, '', ...merkit.split('').map((m) => (m === '-' ? '' : m))];
const csv = (rivit) => rivit.map((r) => r.join(',')).join('\n');

test('compakLayoutit ja lueLayoutKortit: kiekot layoutin sarakkeista, ryhmä ja hyväksyntä', () => {
  const layoutit = compakLayoutit(SPEKSIT);
  assert.deepEqual(layoutit.map((l) => [l.nro, l.nimi]), [[1, 'RATA 1'], [2, 'RATA 2']]);
  const { kortit, nimet, viimeisin } = lueLayoutKortit(csv([otsikko(2), rivi(4, 'Dahl D', 'Ryhmä 1', 'XO' + '-'.repeat(23), '17.12.2026 klo 13.05.00', 'x')]), layoutit[1]);
  assert.deepEqual(kortit[4], { merkit: 'XO' + '-'.repeat(23), ryhma: 1, hyvaksytty: true });
  assert.equal(nimet[4], 'Dahl D');
  assert.equal(viimeisin.kello, '13.05');
  assert.deepEqual(lueLayoutKortit('', layoutit[0]).kortit, {});
});

test('layoutLiveTila: aiemmat ryhmät ampuneet, viimeisin aloitettu vuorossa, seuraava aikataulusta', () => {
  const layout = compakLayoutit(SPEKSIT)[0];
  const valmis = 'X'.repeat(25);
  const kortit = {
    1: { merkit: valmis, ryhma: 1, hyvaksytty: true },
    // Keskeyttänyt ryhmässä 1: kortti jäi kesken, ryhmä 1 on silti ampunut, kun ryhmä 2 on aloittanut.
    2: { merkit: 'X'.repeat(10) + '-'.repeat(15), ryhma: 1, hyvaksytty: false },
    7: { merkit: 'XO' + '-'.repeat(23), ryhma: 2, hyvaksytty: false },
    8: { merkit: '-'.repeat(25), ryhma: 2, hyvaksytty: false }
  };
  const tila = layoutLiveTila({ speksitRivit: SPEKSIT, aikataulut: AIKATAULUT, layout, kortit });
  assert.deepEqual(tila.ryhmat.map((r) => [r.ryhma, r.aika, r.tila]), [[1, '18:00', 'ampunut'], [2, '18:25', 'vuorossa'], [3, '18:50', 'tuleva']]);
  assert.deepEqual(tila.vuorossa.ampujat, [7]);
  assert.equal(tila.seuraava.ryhma, 3);
  assert.deepEqual(tila.ampuneet.map((r) => r.ryhma), [1]);
  assert.equal(tila.kaikkiAmmuttu, false);

  // Ryhmä 2 valmis: ei vuorossa olevaa, seuraavana ryhmä 3.
  kortit[7] = { merkit: valmis, ryhma: 2, hyvaksytty: true };
  const valissa = layoutLiveTila({ speksitRivit: SPEKSIT, aikataulut: AIKATAULUT, layout, kortit });
  assert.equal(valissa.vuorossa, null);
  assert.equal(valissa.seuraava.ryhma, 3);
  assert.deepEqual(valissa.ampuneet.map((r) => r.ryhma), [2, 1]);

  kortit[9] = { merkit: valmis, ryhma: 3, hyvaksytty: true };
  assert.equal(layoutLiveTila({ speksitRivit: SPEKSIT, aikataulut: AIKATAULUT, layout, kortit }).kaikkiAmmuttu, true);
});

test('layoutLiveTila: ilman aikataulua ryhmät korteista numerojärjestyksessä', () => {
  const layout = compakLayoutit(SPEKSIT)[0];
  const tila = layoutLiveTila({ speksitRivit: SPEKSIT, aikataulut: [], layout, kortit: {
    3: { merkit: 'X' + '-'.repeat(24), ryhma: 2 }, 1: { merkit: 'X'.repeat(25), ryhma: 1, hyvaksytty: true }
  } });
  assert.deepEqual(tila.ryhmat.map((r) => [r.ryhma, r.tila]), [[1, 'ampunut'], [2, 'vuorossa']]);
});

test('aktiivinenLayout: viimeisin merkintä, muuten ensimmäinen', () => {
  const layoutit = compakLayoutit(SPEKSIT);
  assert.equal(aktiivinenLayout(layoutit, {}), 1);
  assert.equal(aktiivinenLayout(layoutit, { 1: { viimeisin: { arvo: 5 } }, 2: { viimeisin: { arvo: 9 } } }), 2);
});
