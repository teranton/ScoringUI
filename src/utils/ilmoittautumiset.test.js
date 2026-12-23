import test from 'node:test';
import assert from 'node:assert/strict';

import {
  onkoIlmoittautuneidenNimia,
  helsinginHetki, ilmoittautumisenTakaraja, lahdeSarake, lahteenIlmoittautuneet, lisattavatIlmoittautuneet, lomakkeenNimi,
  ilmoittautumisenPaikka, lomakkeenSarjat, lomakkeenTila, nimiAvain, paikkatilanne, tarkistaLomake, varasijaJono
} from './ilmoittautumiset.js';

test('lahdeSarake tunnistaa nimen, sarjan, seuran ja siirtomerkinnän, muut sarakkeet eivät lähde', () => {
  assert.equal(lahdeSarake('NIMI'), 'nimi');
  assert.equal(lahdeSarake('Nimi (sukunimi etunimi)'), 'nimi');
  assert.equal(lahdeSarake('Kilpailijan nimi'), 'nimi');
  assert.equal(lahdeSarake('Sukunimi'), 'sukunimi');
  assert.equal(lahdeSarake('Etunimi'), 'etunimi');
  assert.equal(lahdeSarake('Sarja'), 'sarja');
  assert.equal(lahdeSarake('SEURA'), 'seura');
  assert.equal(lahdeSarake('SIIRRETTY'), 'siirretty');
  assert.equal(lahdeSarake('Last name'), 'sukunimi');
  for (const muu of ['Sportti-ID', 'HUOM', 'TUOMARIKORTTI', 'Sähköpostiosoite', 'Puhelin', 'Lisätietoja', 'Aikaleima', 'Seuran yhteyshenkilö',
    'Joukkueen nimi', 'Nimi ja puhelinnumero', 'Name of emergency contact', 'Sarja ja ase', '']) {
    assert.equal(lahdeSarake(muu), null, muu);
  }
});

test('lahteenIlmoittautuneet: Suomisport-tuonti, Google-lomake suku- ja etunimellä, siirretyt pois', () => {
  const suomisport = 'Sportti-ID,NIMI,SARJA,SEURA,HUOM\n1,Saastamoinen Juho,Y,KajA,Tarkista maksu\n2,,Y,X,\n3,7,Y,X,';
  assert.deepEqual(lahteenIlmoittautuneet(suomisport), [{ nimi: 'Saastamoinen Juho', sarja: 'Y', seura: 'KajA', varalla: false }]);
  const lomake = 'Aikaleima,Etunimi,Sukunimi,Sarja,Seura,Sähköposti,SIIRRETTY\n1.11.2026,Tero, Rantonen ,Y,OMAS,t@x.fi,\n1.11.2026,Matti,Meikäläinen,Y56,NoSA,m@x.fi,2.11.2026';
  assert.deepEqual(lahteenIlmoittautuneet(lomake), [{ nimi: 'Rantonen Tero', sarja: 'Y', seura: 'OMAS', varalla: false }]);
  assert.equal(lahteenIlmoittautuneet(lomake, { myosSiirretyt: true }).length, 2);
  assert.deepEqual(lahteenIlmoittautuneet([['NIMI'], ['A B']]), [{ nimi: 'A B', sarja: '', seura: '', varalla: false }]);
});

test('lisattavatIlmoittautuneet ohittaa pääsivun nimet ja kaksoiskappaleet lähteiden välillä', () => {
  const lahde1 = 'NIMI,SARJA,SEURA\nRantonen Tero,Y,OMAS\nUusi Ampuja,Y,X';
  const lahde2 = 'Sukunimi,Etunimi,Sarja\nampuja , uusi,Y\nToinen,Uusi,N';
  assert.deepEqual(lisattavatIlmoittautuneet(['Tero Rantonen'], [lahde1, lahde2]).map((o) => o.nimi), ['Uusi Ampuja', 'Toinen Uusi']);
  assert.equal(nimiAvain(' Rantonen   TERO '), nimiAvain('tero rantonen'));
});

test('takaraja Helsingin aikaa: asetus päivänä, päivä ja kellonaika, oletuksena kisapäivän alku', () => {
  assert.equal(helsinginHetki(2026, 11, 15, 18, 0).toISOString(), '2026-11-15T16:00:00.000Z');
  assert.equal(helsinginHetki(2026, 6, 15, 18, 0).toISOString(), '2026-06-15T15:00:00.000Z');
  assert.equal(ilmoittautumisenTakaraja('15.11.2026 18:00', '').toISOString(), '2026-11-15T16:00:00.000Z');
  assert.equal(ilmoittautumisenTakaraja('15.11.2026', '').toISOString(), '2026-11-15T22:00:00.000Z');
  assert.equal(ilmoittautumisenTakaraja('15.11.2026 00:00', '').toISOString(), '2026-11-15T22:00:00.000Z'); // päivämäärävalitsin
  assert.equal(ilmoittautumisenTakaraja('', '21.11.2026').toISOString(), '2026-11-20T22:00:00.000Z');
  assert.equal(ilmoittautumisenTakaraja('', ''), null);
  // Ei myöhemmin kuin kisan alku: ensimmäinen päivä klo ALOITUS_AIKA, ilman sitä klo 10
  assert.equal(ilmoittautumisenTakaraja('21.11.2026 12:00', '21.11.2026').toISOString(), '2026-11-21T08:00:00.000Z');
  assert.equal(ilmoittautumisenTakaraja('30.12.2026 16:30', '30.12.2026', '16:30:00').toISOString(), '2026-12-30T14:30:00.000Z');
  assert.equal(ilmoittautumisenTakaraja('30.12.2026 18:00', '30.12.2026', '16:30:00').toISOString(), '2026-12-30T14:30:00.000Z');
  assert.equal(ilmoittautumisenTakaraja('30.12.2026 12:00', '30.12.2026', '9.00').toISOString(), '2026-12-30T07:00:00.000Z');
  assert.equal(ilmoittautumisenTakaraja('30.12.2026 12:00', '30.12.2026', 'ei aikaa').toISOString(), '2026-12-30T08:00:00.000Z');
  assert.equal(ilmoittautumisenTakaraja('19.11.2026', '21.11.2026').toISOString(), '2026-11-19T22:00:00.000Z');
});

test('lomakkeenTila: käytössä vain arvolla LOMAKE ja auki takarajaan asti', () => {
  const speksit = [['', 'ILMOITTAUTUMISTAPA', 'lomake'], ['', 'ILMOITTAUTUMISEN_SARJAT', 'Y, Y56; N, Y']];
  const ennen = lomakkeenTila(speksit, '21.11.2026', new Date('2026-11-20T21:59:00Z'));
  assert.equal(ennen.kaytossa, true);
  assert.equal(ennen.auki, true);
  assert.deepEqual(ennen.sarjat, ['Y', 'Y56', 'N']);
  assert.equal(lomakkeenTila(speksit, '21.11.2026', new Date('2026-11-20T22:00:00Z')).auki, false);
  assert.equal(lomakkeenTila([['ILMOITTAUTUMISTAPA', 'SUOMISPORT']], '21.11.2099').auki, false);
  // Takaraja koskee myös Suomisport-ilmoittautumista (Info-sivun linkki)
  const suomisport = [['', 'ILMOITTAUTUMISTAPA', 'SUOMISPORT']];
  assert.equal(ennen.paattynyt, false);
  assert.equal(lomakkeenTila(suomisport, '21.11.2026', new Date('2026-11-20T21:59:00Z')).paattynyt, false);
  assert.equal(lomakkeenTila(suomisport, '21.11.2026', new Date('2026-11-20T22:00:00Z')).paattynyt, true);
  // Ilmoittautuminen kisapaikalla: ei lomaketta
  const paikalla = lomakkeenTila([['', 'ILMOITTAUTUMISTAPA', 'Paikan päällä']], '21.11.2026', new Date('2026-11-01T10:00:00Z'));
  assert.equal(paikalla.paikanPaalla, true);
  assert.equal(paikalla.kaytossa, false);
  assert.equal(lomakkeenTila([['', 'ILMOITTAUTUMISTAPA', 'PAIKAN_PAALLA']], '21.11.2026').paikanPaalla, true);
  assert.equal(lomakkeenTila(suomisport, '21.11.2026').paikanPaalla, false);
  // Iltakisa: takaraja kellonaikoineen on voimassa kisan alkuun (ALOITUS_AIKA) asti
  const ilta = [['', 'ILMOITTAUTUMISTAPA', 'LOMAKE'], ['', 'ILMOITTAUTUMINEN_PAATTYY', '30.12.2026 16:30'], ['', 'ALOITUS_AIKA', '16:30:00']];
  assert.equal(lomakkeenTila(ilta, '30.12.2026', new Date('2026-12-30T14:29:00Z')).auki, true);
  assert.equal(lomakkeenTila(ilta, '30.12.2026', new Date('2026-12-30T14:30:00Z')).auki, false);
  assert.deepEqual(lomakkeenSarjat(''), []);
});

test('tarkistaLomake: pakolliset kentät, sähköposti, sarjalista ja kaavaksi tulkittava teksti', () => {
  const hyva = { sukunimi: 'rantonen', etunimi: 'tero', sarja: 'y56', seura: '=HYPERLINK("x")', sahkoposti: 't@x.fi', suostumus: true };
  const { kentat, virheet } = tarkistaLomake(hyva, ['Y', 'Y56']);
  assert.deepEqual(virheet, {});
  assert.equal(kentat.sarja, 'Y56');
  assert.equal(kentat.seura, 'HYPERLINK("x")');
  assert.deepEqual(Object.keys(tarkistaLomake({}).virheet).sort(), ['etunimi', 'sahkoposti', 'sarja', 'seura', 'sukunimi', 'suostumus']);
  assert.equal(tarkistaLomake({ ...hyva, sahkoposti: 'ei' }).virheet.sahkoposti, 'virheellinen');
  assert.equal(tarkistaLomake({ ...hyva, sarja: 'Z' }, ['Y']).virheet.sarja, 'tuntematon');
  assert.equal(tarkistaLomake({ ...hyva, sarja: 'Z' }).virheet.sarja, undefined);
});

test('lomakkeenNimi: Sukunimi Etunimi, kirjoitusasu säilyy, jos siinä on isoja ja pieniä', () => {
  assert.equal(lomakkeenNimi('RANTONEN', 'tero'), 'Rantonen Tero');
  assert.equal(lomakkeenNimi('von Wright', 'anna-liisa'), 'von Wright Anna-Liisa');
  assert.equal(lomakkeenNimi('McDonald', 'JOHN'), 'McDonald John');
});

test('paikkatilanne ja ilmoittautumisenPaikka: varasijat erikseen, jono menee vapautuneen paikan edelle', () => {
  const lomake = [['NIMI', 'SIIRRETTY', 'VARASIJA'], ['Uusi Ulla', '', ''], ['Odottaja Olli', '', '1'], ['Vanha Ville', '1.11.2026', '']];
  assert.deepEqual(paikkatilanne(['A B', 'C D'], [lomake]), { osallistujia: 3, varalla: 1, seuraava: 2 });
  assert.deepEqual(varasijaJono(lahteenIlmoittautuneet([['NIMI', 'VARASIJA'], ['C', '3'], ['B', 'x'], ['A', '2']])).map((o) => o.nimi), ['A', 'C', 'B']);
  const tila = { maksimi: 4, varasijat: 2 };
  assert.equal(ilmoittautumisenPaikka({ maksimi: 0 }, { osallistujia: 99, varalla: 0 }), 'paikka');
  assert.equal(ilmoittautumisenPaikka(tila, { osallistujia: 3, varalla: 0 }), 'paikka');
  assert.equal(ilmoittautumisenPaikka(tila, { osallistujia: 3, varalla: 1 }), 'varasija');
  assert.equal(ilmoittautumisenPaikka(tila, { osallistujia: 4, varalla: 1 }), 'varasija');
  assert.equal(ilmoittautumisenPaikka(tila, { osallistujia: 4, varalla: 2 }), 'taynna');
  assert.equal(ilmoittautumisenPaikka({ maksimi: 4, varasijat: 0 }, { osallistujia: 4, varalla: 0 }), 'taynna');
  const speksit = [['', 'ILMOITTAUTUMISTAPA', 'LOMAKE'], ['', 'ILMOITTAUTUMISEN_MAKSIMI', '40'], ['', 'ILMOITTAUTUMISEN_VARASIJAT', 'x']];
  const t = lomakkeenTila(speksit, '21.11.2026', new Date('2026-11-10T12:00:00Z'));
  assert.equal(t.maksimi, 40);
  assert.equal(t.varasijat, 0);
  assert.equal(lomakkeenTila([['', 'ILMOITTAUTUMISEN_MAKSIMI', '2,5']]).maksimi, 2);
});

test('lomakkeenTila: master-pohjan selite "Ilmoittautumistapa" ei peitä avainta', () => {
  const speksit = [['Selite', 'Avain', 'Arvo', 'Ohje'], ['Ilmoittautumistapa', 'ILMOITTAUTUMISTAPA', 'LOMAKE', 'Ohje']];
  assert.equal(lomakkeenTila(speksit, '21.11.2026', new Date('2026-11-01T10:00:00Z')).kaytossa, true);
  // Vanhan valikon rikkoma rivi (avain korvattu arvolla): selitettä ei lueta avaimena
  assert.equal(lomakkeenTila([speksit[0], ['Ilmoittautumistapa', 'LOMAKE', '', '']], '21.11.2026', new Date('2026-11-01T10:00:00Z')).kaytossa, false);
});

test('lomakkeenTila: selite = avain ja tyhjä arvo ei lue avainta eikä ohjetta', () => {
  const speksit = [['Selite', 'Avain', 'Arvo', 'Ohje'], ['Ilmoittautumistapa', 'ILMOITTAUTUMISTAPA', '', 'LOMAKE = ScoringUI näyttää lomakkeen'], ['Lomakkeen sarjat', 'ILMOITTAUTUMISEN_SARJAT', '', 'Sarjat pilkuilla, esim. Y, N']];
  const tila = lomakkeenTila(speksit, '21.11.2026', new Date('2026-11-01T10:00:00Z'));
  assert.equal(tila.kaytossa, false);
  assert.deepEqual(tila.sarjat, []);
});

test('onkoIlmoittautuneidenNimia: pelkät otsikot ja kaavan virhe eivät ole ilmoittautuneita', () => {
  assert.equal(onkoIlmoittautuneidenNimia(',,,\n,,NRO,NIMI,SARJA,SEURA\n,#NUM!,#NUM!,,,'), false);
  assert.equal(onkoIlmoittautuneidenNimia(',,NRO,NIMI,SARJA,SEURA\n,,1,2,,\n,,2,#N/A,,'), false);
  assert.equal(onkoIlmoittautuneidenNimia(',,NRO,NIMI,SARJA,SEURA\n,,1,Virtanen Ville,Y,HyMa'), true);
  assert.equal(onkoIlmoittautuneidenNimia(''), false);
  // Vanha välilehti ilman NIMI-otsikkoa: sisältö riittää
  assert.equal(onkoIlmoittautuneidenNimia('Ampuja,Seura\nVirtanen,HyMa'), true);
});
