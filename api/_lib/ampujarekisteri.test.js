import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onAmpuja, paatteleHenkilot, seuraAvaimet } from './ampujarekisteri.js';
import { jasennaHaku, ryhmitteleAmpujat } from './ampujahaku.js';

test('ampujarekisteri: seuran lyhenne ja nimi ovat sama seura', () => {
  const avain = seuraAvaimet([{ nimi: 'Testin Ampujat', lyhenne: 'TeA' }]);
  assert.equal(avain('TeA'), avain('testin ampujat'));
  assert.equal(avain('Haapajärven Ampumaseura'), avain('HaaAs'));
  assert.notEqual(avain('TeA'), avain('HaaAs'));
  assert.equal(onAmpuja('12'), false);
  assert.equal(onAmpuja(' '), false);
  assert.equal(onAmpuja('Aalto Aki'), true);
});

test('ampujarekisteri: Sportti-ID nimen ja seuran mukaan, ainoa nimi, ID:tön henkilö, epäselvä', () => {
  const henkilot = [
    { id: 1, sportti_id: '111', nimi: 'Aalto Aki' },
    { id: 2, sportti_id: '222', nimi: 'Virtanen Ville' },
    { id: 3, sportti_id: '333', nimi: 'Virtanen Ville' },
    { id: 4, sportti_id: '444', nimi: 'Kivi Kalle' }
  ];
  const osallistujat = [
    { id: 10, henkilo_id: 1, nimi: 'Aalto Aki', seura: 'HaaAs' },
    { id: 11, henkilo_id: 2, nimi: 'Virtanen Ville', seura: 'A-SA' },
    { id: 12, henkilo_id: 3, nimi: 'Virtanen Ville', seura: 'A-SA' },
    { id: 13, henkilo_id: 4, nimi: 'Kivi Kalle', seura: 'OSUMA' },
    { id: 20, henkilo_id: null, nimi: 'aki  aalto', seura: 'Haapajärven Ampumaseura' },
    { id: 21, henkilo_id: null, nimi: 'Kivi Kalle', seura: 'HaaAs' },
    { id: 22, henkilo_id: null, nimi: 'Virtanen Ville', seura: 'A-SA' },
    { id: 23, henkilo_id: null, nimi: 'Uusi Ulla', seura: 'OSUMA' },
    { id: 24, henkilo_id: 99, henkilo_paatelty: 'REKISTERI', nimi: 'Uusi Ulla', seura: 'OSUMA' },
    { id: 25, henkilo_id: null, nimi: '7', seura: '' },
    { id: 26, henkilo_id: null, nimi: 'Testi Tea', seura: '', testi: true }
  ];
  const { linkit, uudet, tilasto } = paatteleHenkilot({ henkilot, osallistujat });
  const linkki = Object.fromEntries(linkit.map((l) => [l.id, [l.henkilo_id, l.henkilo_paatelty]]));
  assert.deepEqual(linkki[20], ['1', 'NIMI_SEURA']);
  assert.deepEqual(linkki[21], ['4', 'NIMI']);
  assert.deepEqual(linkki[22], [null, null]);
  assert.deepEqual(linkki[23], [null, 'REKISTERI']);
  assert.deepEqual(linkki[24], [null, 'REKISTERI']);
  assert.equal(linkit.find((l) => l.id === 23).avain, linkit.find((l) => l.id === 24).avain);
  assert.equal(uudet.size, 1);
  assert.equal(linkki[25], undefined);
  assert.equal(linkki[26], undefined);
  assert.deepEqual(tilasto, { osallistujia: 9, varmat: 4, NIMI_SEURA: 1, NIMI: 1, REKISTERI: 2, epaselvat: 1 });
});

test('ampujarekisteri: seuraton rivi liittyy nimen ainoaan seuralliseen henkilöön, sanajärjestys ohitetaan', () => {
  const { linkit, uudet } = paatteleHenkilot({ henkilot: [], osallistujat: [
    { id: 1, nimi: 'Henri Tolonen', seura: 'Litemy' },
    { id: 2, nimi: 'Tolonen Henri', seura: '' },
    { id: 3, nimi: 'Henri Tolonen', seura: 'LiTeMy' },
    // Kaksi samannimistä eri seuroissa: seuraton jää omaksi henkilökseen.
    { id: 4, nimi: 'Muu Matti', seura: 'OSUMA' },
    { id: 5, nimi: 'Muu Matti', seura: 'HaaAs' },
    { id: 6, nimi: 'Matti Muu', seura: null }
  ] });
  const avain = Object.fromEntries(linkit.map((l) => [l.id, l.avain]));
  assert.equal(avain[1], avain[2]);
  assert.equal(avain[1], avain[3]);
  assert.deepEqual(uudet.get(avain[2]), { nimi: 'Henri Tolonen', seura: 'Litemy' });
  assert.equal(new Set([avain[4], avain[5], avain[6]]).size, 3);
  // Seurallinen henkilö jo rekisterissä (toisen kisan ajo): seuraton rivi liittyy siihen.
  const toinen = paatteleHenkilot({ henkilot: [{ id: 7, nimi: 'Henri Tolonen', seura: 'Litemy', avain: avain[1] }],
    osallistujat: [{ id: 8, nimi: 'Tolonen Henri', seura: '' }] });
  assert.equal(toinen.linkit[0].avain, avain[1]);
});

test('ampujahaku: hakusanat ja ryhmittely henkilön mukaan, uusin ensin', () => {
  assert.equal(jasennaHaku('ab'), null);
  assert.deepEqual(jasennaHaku(' 123456 '), { sporttiId: '123456' });
  assert.deepEqual(jasennaHaku('Aalto  AKI'), { sanat: ['aalto', 'aki'] });
  const rivi = (id, henkilo_id, alku, seura) => ({ id, henkilo_id, nimi: 'Aalto Aki', henkilo_nimi: henkilo_id ? 'Aalto Aki' : null,
    sportti_id: henkilo_id === 1 ? '111' : null, seura, kilpailu: `Kisa ${id}`, kilpailu_id: `k${id}`, alku, tulos: 20 });
  const ampujat = ryhmitteleAmpujat([rivi(1, 1, '2025-06-01', 'HaaAs'), rivi(2, 1, '2026-06-01', 'OSUMA'), rivi(3, null, '2026-01-01', 'OSUMA')]);
  assert.equal(ampujat.length, 2);
  assert.deepEqual(ampujat[0].tulokset.map((t) => t.kilpailu_id), ['k2', 'k1']);
  assert.deepEqual(ampujat[0].seurat, ['OSUMA', 'HaaAs']);
  assert.equal(ampujat[0].sportti_id, '111');
  assert.equal(ampujat[1].yhdistetty, false);
});
