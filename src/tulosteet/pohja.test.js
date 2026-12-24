import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  kuvaPohja, paikkamerkkienArvot, pohjanKentat, pohjanPaikkamerkit, pohjanSivu, slidesId, slidesPohjaksi, taytaPaikkamerkit, tarkistaPohja
} from './pohja.js';
import { DEMO_SLIDES_ESITYS, demoPohja } from './demo.js';

const EMU = 36000;
const emu = (mm) => ({ magnitude: mm * EMU, unit: 'EMU' });

test('slidesId: osoitteesta tai sellaisenaan', () => {
  assert.equal(slidesId('https://docs.google.com/presentation/d/1nSlyIHkTEHOoihJNaP9sAVNiO246rGizzIoUtPjGBzc/edit#slide=id.p'), '1nSlyIHkTEHOoihJNaP9sAVNiO246rGizzIoUtPjGBzc');
  assert.equal(slidesId('1nSlyIHkTEHOoihJNaP9sAVNiO246rGizzIoUtPjGBzc'), '1nSlyIHkTEHOoihJNaP9sAVNiO246rGizzIoUtPjGBzc');
  assert.equal(slidesId('https://example.com/x'), null);
});

test('paikkamerkit: BibModulen nimimerkki ja yksittäiset', () => {
  const arvot = paikkamerkkienArvot({ nro: 66, nimi: 'Matti Meikäläinen Jr', seura: 'SSG', sarja: 'Y' }, 'ESP 200k');
  assert.equal(taytaPaikkamerkit('{{X}}', arvot), '66');
  assert.equal(taytaPaikkamerkit('{{Etunimi}} {{Sukunimi}}', arvot), 'Matti Meikäläinen Jr');
  assert.equal(taytaPaikkamerkit('{{Etunimi}}/{{ sukunimi }}', arvot), 'Matti/Meikäläinen Jr');
  assert.equal(taytaPaikkamerkit('{{Seura}} {{Sarja}} {{Kilpailu}} {{Tuntematon}}', arvot), 'SSG Y ESP 200k {{Tuntematon}}');
});

test('slidesPohjaksi: demoesitys, paikat millimetreinä, RED_BAR ja viiva', () => {
  const { pohja, dia, dioja, varoitukset } = slidesPohjaksi(DEMO_SLIDES_ESITYS);
  assert.deepEqual([dia, dioja, varoitukset], [0, 1, []]);
  assert.equal(pohja.leveysMm, 297);
  assert.equal(pohja.korkeusMm, 210);
  const [logo, otsikko, keski, palkki, viiva] = pohja.elementit;
  assert.deepEqual({ ...logo, lahde: undefined }, { tyyppi: 'kuva', x: 17, y: 22, w: 41, h: 41, kierto: 0, lahde: undefined });
  assert.equal(otsikko.teksti.kappaleet[0].osat[0].fontti, 'Impact');
  assert.equal(otsikko.teksti.pystyTasaus, 'ylos');
  assert.deepEqual(keski.teksti.kappaleet.map((k) => k.osat[0].teksti), ['{{X}}', '{{Etunimi}} {{Sukunimi}}', '{{Seura}}', '{{Sarja}}']);
  assert.equal(keski.teksti.kappaleet[0].osat[0].kokoPt, 170);
  assert.equal(keski.teksti.kappaleet[0].osat[0].paksuus, 700);
  assert.equal(palkki.rooli, 'punainenPalkki');
  assert.equal(palkki.tayte, '#ff0000');
  assert.deepEqual([viiva.x1, viiva.y1, viiva.x2, viiva.y2], [12, 160, 285, 160]);
  assert.deepEqual(pohjanPaikkamerkit(pohja).sort(), ['Etunimi', 'Kilpailu', 'Sarja', 'Seura', 'Sukunimi', 'X']);
});

test('slidesPohjaksi: ryhmä, kierto, teemaväri, tausta ja jaettu paikkamerkki', () => {
  const esitys = {
    pageSize: { width: { magnitude: 595.3, unit: 'PT' }, height: { magnitude: 841.9, unit: 'PT' } },
    masters: [{ objectId: 'm', pageProperties: { colorScheme: { colors: [{ type: 'ACCENT1', color: { rgbColor: { red: 1, green: 0.5 } } }] },
      pageBackgroundFill: { solidFill: { color: { rgbColor: { red: 1, green: 1, blue: 0.8 } } } } },
    pageElements: [{ objectId: 'mp', size: { width: emu(10), height: emu(10) }, shape: { shapeType: 'TEXT_BOX', placeholder: { type: 'TITLE' },
      text: { textElements: [{ textRun: { content: 'otsikko\n', style: { fontFamily: 'Roboto', fontSize: { magnitude: 40, unit: 'PT' } } } }] } } }] }],
    layouts: [{ objectId: 'l', layoutProperties: { masterObjectId: 'm' }, pageProperties: { pageBackgroundFill: { propertyState: 'INHERIT' } } }],
    slides: [
      { objectId: 'tyhja', slideProperties: { layoutObjectId: 'l', masterObjectId: 'm' }, pageElements: [] },
      {
        objectId: 's', slideProperties: { layoutObjectId: 'l', masterObjectId: 'm' },
        pageElements: [
          {
            objectId: 'g', transform: { scaleX: 1, scaleY: 1, translateX: 10 * EMU, translateY: 20 * EMU, unit: 'EMU' },
            elementGroup: { children: [{
              objectId: 'r', size: { width: emu(40), height: emu(20) },
              // 90° kierto: keskipiste (5 + 10, 5 + 20) + kierretty puolikas.
              transform: { scaleX: 0, shearY: 1, shearX: -1, scaleY: 0, translateX: 30 * EMU, translateY: 5 * EMU, unit: 'EMU' },
              shape: { shapeType: 'ELLIPSE', shapeProperties: { shapeBackgroundFill: { solidFill: { color: { themeColor: 'ACCENT1' }, alpha: 0.5 } } } }
            }] }
          },
          {
            objectId: 't', size: { width: emu(100), height: emu(30) }, transform: { scaleX: 2, scaleY: 1, unit: 'EMU' },
            shape: { shapeType: 'TEXT_BOX', placeholder: { type: 'TITLE', parentObjectId: 'mp' }, text: { textElements: [
              { paragraphMarker: { style: {} } },
              { textRun: { content: 'Nro {{', style: { bold: true } } },
              { textRun: { content: 'X}}\n', style: {} } }
            ] } }
          },
          { objectId: 'taulukko', table: {} }
        ]
      }
    ]
  };
  const { pohja, dia, varoitukset } = slidesPohjaksi(esitys);
  assert.equal(dia, 1);
  assert.equal(pohja.leveysMm, 210.01);
  assert.equal(pohja.taustaVari, '#ffffcc');
  assert.deepEqual(varoitukset, ['Taulukot jätetään pois: tee taulukko tekstilaatikoista']);
  // Pohjadian paikkamerkkilaatikko ei näy.
  assert.equal(pohja.elementit.length, 2);
  const [ellipsi, teksti] = pohja.elementit;
  assert.equal(ellipsi.muoto, 'ellipsi');
  assert.equal(ellipsi.tayte, '#ff8000');
  assert.equal(ellipsi.peitto, 0.5);
  assert.equal(ellipsi.kierto, 90);
  // Kierretty laatikko: keskipiste = (10 + 30 - 10, 20 + 5 + 20) = (30, 45), koko 40 × 20.
  assert.deepEqual([ellipsi.x, ellipsi.y, ellipsi.w, ellipsi.h], [10, 35, 40, 20]);
  assert.equal(teksti.w, 200);
  assert.deepEqual(teksti.teksti.kappaleet[0].osat.map((o) => o.teksti), ['Nro {{X}}']);
  assert.equal(teksti.teksti.kappaleet[0].osat[0].fontti, 'Roboto');
  assert.equal(teksti.teksti.kappaleet[0].osat[0].kokoPt, 40);
});

test('tarkistaPohja: hyväksyy demot, hylkää vieraat kuvat ja värit', async () => {
  const slides = await demoPohja('demo-slides');
  assert.equal(tarkistaPohja(slides).elementit.length, slides.elementit.length);
  const kuva = await demoPohja('demo-kuva');
  assert.equal(tarkistaPohja(kuva).elementit[0].tyyppi, 'kuva');
  assert.throws(() => tarkistaPohja({ ...kuva, elementit: [{ ...kuva.elementit[0], src: 'https://example.com/a.png' }] }), /data:image/);
  assert.throws(() => tarkistaPohja({ ...kuva, taustaVari: 'red' }), /väri/);
  assert.throws(() => tarkistaPohja({ ...kuva, elementit: [{ tyyppi: 'skripti' }] }), /tuntematon/);
  const iso = { ...kuva, elementit: [{ ...kuva.elementit[0], src: `data:image/png;base64,${'A'.repeat(3_600_000)}` }] };
  assert.throws(() => tarkistaPohja(iso), /Mt/);
});

test('kuvaPohja ja kentät, sivun asettelu pohjan muodon mukaan', () => {
  const pohja = kuvaPohja({ src: 'data:image/png;base64,AAAA', leveysMm: 210, korkeusMm: 297 });
  assert.deepEqual(pohjanKentat(pohja).map((k) => k.merkki), ['{{X}}', '{{Nimi}}', '{{Seura}}', '{{Sarja}}']);
  assert.deepEqual(pohjanSivu(pohja, 'A4'), { suunta: 'portrait', paikka: [210, 297] });
  assert.deepEqual(pohjanSivu(pohja, 'A5'), { suunta: 'landscape', paikka: [148.5, 210], rinnakkain: true });
  assert.deepEqual(pohjanSivu(kuvaPohja({}), 'A5'), { suunta: 'portrait', paikka: [210, 148.5], rinnakkain: false });
});

test('slidesPohjaksi: tyhjä rivi säilyy loppumerkin koossa', () => {
  const kappale = (sisalto, koko) => [{ paragraphMarker: { style: { alignment: 'CENTER' } } }, { textRun: { content: sisalto, style: { fontSize: { magnitude: koko, unit: 'PT' } } } }];
  const esitys = {
    pageSize: { width: emu(297), height: emu(210) },
    slides: [{ objectId: 's', pageElements: [{ objectId: 't', size: { width: emu(200), height: emu(150) },
      shape: { shapeType: 'TEXT_BOX', text: { textElements: [...kappale('{{X}}\n', 170), ...kappale('\n', 40), ...kappale('{{Seura}}\n', 30)] } } }] }]
  };
  const { pohja } = slidesPohjaksi(esitys);
  const kappaleet = pohja.elementit[0].teksti.kappaleet;
  assert.equal(kappaleet.length, 3);
  assert.deepEqual(kappaleet[1].osat, []);
  assert.equal(kappaleet[1].tyhjaPt, 40);
  assert.equal(tarkistaPohja(pohja).elementit[0].teksti.kappaleet[1].tyhjaPt, 40);
});
