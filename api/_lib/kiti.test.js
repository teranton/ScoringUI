import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KITI_TESTI, KITI_TUOTANTO, KitiVirhe, kirjaudu, kitiAsetukset, lahetaTulokset, tarkistaRivit, tuomarikortit, tuomarikortti } from './kiti.js';

function vastaus(status, data, evasteet = []) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { getSetCookie: () => evasteet, get: () => null },
    json: async () => data,
    text: async () => JSON.stringify(data)
  };
}

function valekiti({ kirjautuu = true } = {}) {
  const pyynnot = [];
  const hae = async (url, o = {}) => {
    pyynnot.push({ url, ...o });
    const u = new URL(url);
    if (u.pathname === '/auth/login/' && o.method === 'GET') return vastaus(200, {}, ['csrftoken=abc; Path=/']);
    if (u.pathname === '/auth/login/') return vastaus(302, {}, kirjautuu ? ['sessionid=s1; HttpOnly', 'csrftoken=def'] : []);
    if (u.pathname === '/api/athletes/') {
      const sid = u.searchParams.get('search');
      return vastaus(200, { results: sid === '999' ? [] : sid === '888' ? [{ id: 5, sport_id: '8881' }] : [{ id: Number(sid) + 1, sport_id: sid }] });
    }
    if (u.pathname.startsWith('/api/athletes/')) {
      const id = Number(u.pathname.split('/')[3]);
      const info = id === 101 ? [{ type: 'merit', value: 'Haulikko I-luokan tuomari', date_end: '2030-01-01' }]
        : id === 201 ? [{ type: 'merit', value: 'HAULIKKO YLITUOMARI', date_end: '2020-01-01' }] : [];
      return vastaus(200, { info });
    }
    if (u.pathname === '/api/categories/') return vastaus(200, { results: [{ id: 7, name: 'Y' }, { id: 8, name: 'YJ' }] });
    if (u.pathname === '/api/organizations/') return vastaus(200, { results: [{ id: 3, name: 'Nokian Seudun Ampujat', abbreviation: 'NoSA' }] });
    if (u.pathname === '/api/results/') {
      const runko = JSON.parse(o.body);
      return runko.result === '0' ? vastaus(400, { result: ['virheellinen'] }) : vastaus(201, { id: 1 });
    }
    return vastaus(404, {});
  };
  return { hae, pyynnot };
}

test('kiti: asetukset oletuksena tuomarit tuotannosta, tulokset testiin; muu osoite hylätään', () => {
  const a = kitiAsetukset({ KITI_USERNAME: 'u', KITI_PASSWORD: 'p' });
  assert.equal(a.tuomaritUrl, KITI_TUOTANTO);
  assert.equal(a.tuloksetUrl, KITI_TESTI);
  assert.throws(() => kitiAsetukset({ KITI_TULOKSET_URL: 'https://example.com' }), KitiVirhe);
});

test('kiti: kirjautuminen lähettää csrf-tokenin ja palauttaa istunnon; puuttuva sessionid on virhe', async () => {
  const k = valekiti();
  const istunto = await kirjaudu({ pohja: KITI_TESTI, kayttaja: 'u', salasana: 'p' }, { hae: k.hae });
  assert.match(istunto.evaste, /sessionid=s1/);
  assert.equal(istunto.csrf, 'def');
  assert.equal(k.pyynnot[1].headers['X-CSRFToken'], 'abc');
  assert.match(k.pyynnot[1].body, /csrfmiddlewaretoken=abc/);
  await assert.rejects(() => kirjaudu({ pohja: KITI_TESTI, kayttaja: 'u', salasana: 'p' }, { hae: valekiti({ kirjautuu: false }).hae }), /epäonnistui/);
  await assert.rejects(() => kirjaudu({ pohja: KITI_TESTI, kayttaja: '', salasana: '' }), /puuttuvat/);
  await assert.rejects(() => kirjaudu({ pohja: KITI_TESTI, kayttaja: 'u', salasana: 'p' }, { hae: async () => { throw new TypeError('fetch failed'); } }), /yhteyttä/);
});

test('kiti: tuomarikortit ScoringLibin säännöillä', async () => {
  assert.equal(tuomarikortti([{ type: 'merit', value: 'Haulikko II-luokan tuomari', date_end: '' }]).taso, 'II');
  assert.equal(tuomarikortti([{ type: 'merit', value: 'Kivääri I-luokan tuomari' }]).tila, 'EI_KORTTIA');
  const k = valekiti();
  const istunto = await kirjaudu({ pohja: KITI_TUOTANTO, kayttaja: 'u', salasana: 'p' }, { hae: k.hae });
  const t = await tuomarikortit(['100', '200', '300', '999', '888', 'x'], istunto, { hae: k.hae, nyt: new Date('2027-01-01') });
  assert.deepEqual(Object.fromEntries(Object.entries(t).map(([s, v]) => [s, v.tila])), { 100: 'VOIMASSA', 200: 'VANHENTUNUT', 300: 'EI_KORTTIA', 999: 'EI_PROFIILIA', 888: 'EI_PROFIILIA' });
  assert.equal(t[100].teksti, 'Tuomari: I (Haulikko)');
  // Uusi voimassa oleva kortti voittaa listan lopun vanhan; viimeinen päivä on vielä voimassa (Suomen aikaa).
  const info = [{ type: 'merit', value: 'Haulikko I-luokan tuomari', date_end: '2030-01-01' }, { type: 'merit', value: 'HAULIKKO YLITUOMARI', date_end: '2020-01-01' }];
  assert.deepEqual([tuomarikortti(info).tila, tuomarikortti(info).taso], ['VOIMASSA', 'I']);
  assert.equal(tuomarikortti([{ type: 'merit', value: 'Haulikko II-luokan tuomari', date_end: '2027-03-01' }], new Date('2027-03-01T20:00:00Z')).tila, 'VOIMASSA');
  assert.equal(tuomarikortti([{ type: 'merit', value: 'Haulikko II-luokan tuomari', date_end: '2027-03-01' }], new Date('2027-03-01T22:30:00Z')).tila, 'VANHENTUNUT');
});

test('kiti: tulosten lähetys ratkaisee urheilijat, sarjat ja seurat; virheellinen rivi ei estä muita', async () => {
  const k = valekiti();
  const istunto = await kirjaudu({ pohja: KITI_TESTI, kayttaja: 'u', salasana: 'p' }, { hae: k.hae });
  const rivit = tarkistaRivit([
    { position: 1, sport_id: '100', last_name: 'Virtanen', first_name: 'Matti', category: 'Y', organization: 'NoSA', result: 98 },
    { position: 2, sport_id: '999', category: 'Y', result: 90 },
    { position: 1, team_members: '100, 200', team_name: 'NoSA 1', category: 'YJ', organization: 'NoSA', result: 280 },
    { position: 3, sport_id: '200', category: 'Y', organization: 'NoSA', result: 0 }
  ]);
  const t = await lahetaTulokset(42, rivit, istunto, { hae: k.hae });
  assert.deepEqual(t.map((r) => r.ok), [true, false, true, false]);
  assert.match(t[1].virhe, /Sportti-ID:llä 999/);
  assert.match(t[3].virhe, /result/);
  const lahetetyt = k.pyynnot.filter((p) => p.url.endsWith('/api/results/')).map((p) => JSON.parse(p.body));
  assert.deepEqual(lahetetyt[0], {
    competition: 42, athlete: 101, team_members: [], first_name: 'Matti', last_name: 'Virtanen', organization: 3, category: 7,
    result: '98', position: 1, result_code: '', team: false, approved: false, public: false
  });
  assert.deepEqual(lahetetyt[1].team_members, [101, 201]);
  assert.ok(k.pyynnot.every((p) => p.url.startsWith(KITI_TESTI)));
  let kello = 0;
  const aikaraja = await lahetaTulokset(42, rivit, istunto, { hae: k.hae, aikaraja: 5, nyt: () => (kello += 3) });
  assert.ok(aikaraja.some((r) => r.lahettamatta));
});
