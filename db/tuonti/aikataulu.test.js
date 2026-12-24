// Keksityt aikataulut taulukoiden muodoista (ei oikeita henkilötietoja).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aikaArvo, parsiAikataulut } from './aikataulu.js';

test('aika muotoon HH:MM', () => {
  assert.equal(aikaArvo('9.00'), '09:00');
  assert.equal(aikaArvo('09:05:00'), '09:05');
  assert.equal(aikaArvo('Ryhmä 1'), null);
  assert.equal(aikaArvo('25:00'), null);
});

test('Compak-rataruudukko: radat otsikosta, tauko, ratojen vaihto, vapaa paikka ja aloitustuomari', () => {
  const rivit = [
    ['AIKATAULU | 12.07.2026'],
    ['', 'RATA 5 POHJOINEN', '', '', 'RATA 6 ETELÄ'],
    [],
    ['09:00', '1', 'Testaaja Aino\u200B', '09:00', '7', 'Kokeilija Bertta'],
    ['09:03', '2', '2', '09:03', '', 'TAUKO'],
    ['', '', 'RATOJEN VAIHTO', '09:06', '8', 'Esimerkki Cecilia']
  ];
  const { rivit: tulos, huomiot } = parsiAikataulut([{ nimi: 'Aikataulu Su', rivit }], {
    alku: '2026-07-11', loppu: '2026-07-12', layoutejaPaivassa: 4
  });
  assert.deepEqual(huomiot, []);
  const r5 = tulos.filter((r) => r.layout_nro === 5);
  assert.deepEqual(r5.map((r) => [r.paiva, r.aika, r.numero ?? null, r.nimi ?? r.teksti, Boolean(r.tuomari), Boolean(r.tauko)]), [
    [2, '09:00', 1, 'Testaaja Aino', true, false],
    [2, '09:03', 2, '2', false, false],
    [2, null, null, 'RATOJEN VAIHTO', false, true]
  ]);
  assert.deepEqual(tulos.filter((r) => r.layout_nro === 6).map((r) => r.nimi ?? r.teksti), ['Kokeilija Bertta', 'TAUKO', 'Esimerkki Cecilia']);
});

test('ryhmäaikataulu: lohkot rinnakkain, päivä viikonpäivästä, asema ja layout nimestä', () => {
  const rivit = [
    [],
    ['', '', 'Lauantai', '', '', '', 'Sunnuntai'],
    ['', 'Start', 'Layout 1', 'Kaislikko', '', 'Start', 'Layout 1'],
    ['', '10.00', 'Ryhmä 1', 'Ryhmä 2 · asema 3', '', '9.00', 'Ryhmä 2'],
    ['', '10.15', 'Ryhmä 3', '', '', '', ''],
    [],
    ['', 'Muuta tekstiä']
  ];
  const { rivit: tulos } = parsiAikataulut([{ nimi: 'Aikataulu', rivit }], {
    alku: '2026-07-25', layoutit: [{ nro: 1, nimi: 'Layout 1' }, { nro: 2, nimi: 'Kaislikko' }]
  });
  assert.deepEqual(tulos.map((r) => [r.paiva, r.layout_nro, r.aika, r.ryhma, r.aloitusasema ?? null]), [
    [1, 1, '10:00', 1, null], [1, 2, '10:00', 2, 3], [1, 1, '10:15', 3, null], [2, 1, '09:00', 2, null]
  ]);
});

test('pohjan ohjeteksti ei ole aikataulu, ja Aikataulu ohitetaan päivien välilehtien rinnalla', () => {
  const ruudukko = [['', 'RATA 1 A', '', '', 'RATA 2 B'], ['09:00', '1', 'Testaaja Aino', '09:00', '2', 'Kokeilija Bertta']];
  const { rivit, huomiot } = parsiAikataulut([
    { nimi: 'Aikataulu', rivit: ruudukko },
    { nimi: 'Aikataulu La', rivit: ruudukko },
    { nimi: 'Aikataulu Su', rivit: [['Aikataulu luodaan, kun ilmoittautuneet tiedetään.']] }
  ]);
  assert.equal(rivit.length, 2);
  assert.ok(rivit.every((r) => r.paiva === 1));
  assert.equal(huomiot.length, 1);
});

test('radan numero otsikosta vain, jos se osuu päivän sarakkeisiin; muuten kaistan paikka', () => {
  const ruudukko = (otsikot) => [
    ['AIKATAULU'],
    otsikot.flatMap((o) => ['', o, '']),
    [],
    otsikot.flatMap((_, i) => ['10:00', String(i + 1), `Ampuja ${i + 1}`])
  ];
  const kaksi = { alku: '2026-05-16', loppu: '2026-05-17', layoutejaPaivassa: 4 };
  const la = parsiAikataulut([{ nimi: 'Aikataulu La', rivit: ruudukko(['RATA5', 'RATA7', 'RATA8', 'RATA9']) }], kaksi);
  assert.deepEqual(la.rivit.map((r) => r.layout_nro), [1, 2, 3, 4]);
  const su = parsiAikataulut([{ nimi: 'Aikataulu Su', rivit: ruudukko(['RATA 5 A', 'RATA 6 B', 'RATA 7 C', 'RATA 8 D']) }], kaksi);
  assert.deepEqual(su.rivit.map((r) => [r.paiva, r.layout_nro]), [[2, 5], [2, 6], [2, 7], [2, 8]]);
  // Yksipäiväinen kisa: Aikataulu Su on päivä 1.
  const yksi = parsiAikataulut([{ nimi: 'Aikataulu Su', rivit: ruudukko(['RATA 1', 'RATA 2']) }], { alku: '2026-09-26' });
  assert.ok(yksi.rivit.every((r) => r.paiva === 1));
});

test('vanha OMAS-ruudukko ilman numeroita: aika ja nimi riittävät', () => {
  const rivit = [[], ['', '', 'RATA1', '', '', 'RATA2'], [], ['17:00', '', 'Testaaja Aino', '17:00', '', 'Kokeilija Bertta']];
  const { rivit: tulos } = parsiAikataulut([{ nimi: 'Aikataulu', rivit }]);
  assert.deepEqual(tulos.map((r) => [r.layout_nro, r.aika, r.numero, r.nimi]), [[1, '17:00', null, 'Testaaja Aino'], [2, '17:00', null, 'Kokeilija Bertta']]);
});

test('ryhmäsolu: vain Ryhmä N, asema tai pelkkä numero; muu teksti raportoidaan', () => {
  const rivit = [
    ['', 'Start', 'Layout 1', 'Layout 2'],
    ['', '10.00', 'Ryhmä 1', '3'],
    ['', '12.00', 'LOUNAS 12.00', 'Ryhmä 4 · asema 2']
  ];
  const { rivit: tulos, huomiot } = parsiAikataulut([{ nimi: 'Aikataulu', rivit }]);
  assert.deepEqual(tulos.map((r) => [r.ryhma, r.aloitusasema ?? null]), [[1, null], [3, null], [4, 2]]);
  assert.ok(huomiot.some((h) => h.includes('LOUNAS')));
});

test('ohjeteksti päivävälilehdellä ei syrjäytä Aikataulu-välilehden ruudukkoa', () => {
  const ruudukko = [['', 'RATA 1', '', '', 'RATA 2'], ['09:00', '1', 'Testaaja Aino', '09:00', '2', 'Kokeilija Bertta']];
  const { rivit } = parsiAikataulut([
    { nimi: 'Aikataulu', rivit: ruudukko },
    { nimi: 'Aikataulu Su', rivit: [['Aikataulu luodaan myöhemmin.']] }
  ], { alku: '2026-09-26' });
  assert.equal(rivit.length, 2);
});
