import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TuontiVirhe, haeKuva, tuoSlidesPohja } from './slidesTuonti.js';
import { DEMO_SLIDES_ESITYS } from '../../src/tulosteet/demo.js';

const ID = '1nSlyIHkTEHOoihJNaP9sAVNiO246rGizzIoUtPjGBzc';
const esitys = structuredClone(DEMO_SLIDES_ESITYS);
esitys.slides[0].pageElements[0].image.contentUrl = 'https://lh7-rt.googleusercontent.com/slidesz/kuva';

test('tuoSlidesPohja: lukee esityksen, upottaa kuvat ja tarkistaa pohjan', async () => {
  const pyynnot = [];
  const asiakas = { request: async ({ url }) => { pyynnot.push(url); return { data: esitys }; } };
  const haetut = [];
  const hae = async (url) => { haetut.push(url); return { tyyppi: 'image/png; charset=binary', tavut: Buffer.from('png') }; };
  const tulos = await tuoSlidesPohja({ osoite: `https://docs.google.com/presentation/d/${ID}/edit` }, { asiakas, hae });
  assert.deepEqual(pyynnot, [`https://slides.googleapis.com/v1/presentations/${ID}`]);
  assert.deepEqual(haetut, ['https://lh7-rt.googleusercontent.com/slidesz/kuva']);
  assert.equal(tulos.id, ID);
  assert.equal(tulos.nimi, 'Demo: Slides-numerolappu');
  assert.equal(tulos.pohja.elementit[0].src, `data:image/png;base64,${Buffer.from('png').toString('base64')}`);
  assert.equal(tulos.pohja.elementit[0].lahde, undefined);
});

test('tuoSlidesPohja: jakamaton esitys ja väärä kuvatyyppi antavat selvän virheen', async () => {
  process.env.GOOGLE_CLIENT_EMAIL = 'lukija@projekti.iam.gserviceaccount.com';
  const kielletty = { request: async () => { const v = new Error('forbidden'); v.response = { status: 403 }; throw v; } };
  await assert.rejects(tuoSlidesPohja({ osoite: ID }, { asiakas: kielletty }), (v) => v instanceof TuontiVirhe && /lukija@projekti/.test(v.message));
  const pois = { request: async () => { const v = new Error('disabled'); v.response = { status: 403, data: { error: { status: 'PERMISSION_DENIED', details: [{ reason: 'SERVICE_DISABLED' }] } } }; throw v; } };
  await assert.rejects(tuoSlidesPohja({ osoite: ID }, { asiakas: pois }), (v) => v.status === 503 && /Slides API ei ole käytössä/.test(v.message));
  await assert.rejects(tuoSlidesPohja({ osoite: 'ei osoite' }, { asiakas: kielletty }), /Slides -esityksen osoite/);
  const asiakas = { request: async () => ({ data: esitys }) };
  await assert.rejects(tuoSlidesPohja({ osoite: ID }, { asiakas, hae: async () => ({ tyyppi: 'text/html', tavut: Buffer.from('x') }) }), /png, jpeg/);
});

test('haeKuva: vain googleusercontent-osoitteet, kokoraja', async () => {
  let sallittu;
  const haku = async (url, { hostSallittu }) => { sallittu = [hostSallittu('lh3.googleusercontent.com'), hostSallittu('evil.com'), hostSallittu('googleusercontent.com.evil.com')]; return { status: 200, headers: { 'content-type': 'image/jpeg' }, body: Buffer.from('j') }; };
  assert.equal((await haeKuva('https://lh3.googleusercontent.com/x', { haku })).tyyppi, 'image/jpeg');
  assert.deepEqual(sallittu, [true, false, false]);
  await assert.rejects(haeKuva('https://lh3.googleusercontent.com/x', { haku: async () => ({ liianSuuri: true }) }), /Mt/);
});
