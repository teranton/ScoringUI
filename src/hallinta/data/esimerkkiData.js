// src/hallinta/data/esimerkkiData.js
// Esimerkkikilpailut mallitietovarastoon: yksi Compak ja yksi Sporting, jotta näkymiä voi kokeilla
// ennen tietokantaa. Nimet ovat keksittyjä.

import { suunnitteleRakenne, oletusAsetukset } from '../logiikka/kilpailuTyypit.js';

const ETUNIMET = ['Matti', 'Juha', 'Anna', 'Mikko', 'Laura', 'Timo', 'Sari', 'Jari', 'Elina', 'Pekka', 'Kati', 'Ville', 'Heikki', 'Noora', 'Antti', 'Riikka', 'Olli', 'Tiina'];
const SUKUNIMET = ['Virtanen', 'Korhonen', 'Mäkinen', 'Nieminen', 'Hämäläinen', 'Laine', 'Heikkinen', 'Koskinen', 'Järvinen', 'Lehtonen', 'Saarinen', 'Salminen'];
const SEURAT = ['HSA', 'NoSA', 'TSA', 'OSA', 'KSA', 'LAS'];
const SARJAT = ['Y', 'Y', 'Y', 'Y56', 'Y66', 'N', 'Y20'];

function rakennaKilpailu({ id, nimi, tyyppi, kiekot, alku, loppu, paikka, ampujia, tila, tuloksia }) {
  const rakenne = suunnitteleRakenne({ tyyppi, kiekot, paivat: alku === loppu ? 1 : 2 });
  const asetukset = {
    ...oletusAsetukset(tyyppi, { paivat: rakenne.paivat, layoutejaEkanaPaivana: rakenne.layoutit.filter((l) => l.paiva === 1).length, alkupaiva: alku }),
    KILPAILUNSTATUS: tila,
    ILMOITTAUTUMISEN_SARJAT: 'Y, Y20, Y56, Y66, N',
    OSALLISTUMISMAKSU: '45',
    'Ei tuomaroivat:': 'Y20, N',
    'Korostukset päällä': 'TRUE'
  };
  const osallistujat = [];
  for (let i = 0; i < ampujia; i++) {
    osallistujat.push({
      id: `${id}-o${i + 1}`,
      numero: i + 1,
      nimi: `${SUKUNIMET[(i * 7) % SUKUNIMET.length]} ${ETUNIMET[(i * 5) % ETUNIMET.length]}`,
      sarja: SARJAT[i % SARJAT.length],
      seura: SEURAT[(i * 5) % SEURAT.length],
      sporttiId: String(1000000 + i * 137),
      ryhma: Math.floor(i / 6) + 1,
      lahde: i % 9 === 8 ? 'KASIN' : 'SUOMISPORT',
      huom: i % 11 === 5 ? 'Tarkista maksu' : '',
      tuomari: !['Y20', 'N'].includes(SARJAT[i % SARJAT.length]),
      peruttu: false,
      versio: 1
    });
  }
  const tulokset = {};
  if (tuloksia) {
    osallistujat.forEach((o, i) => {
      rakenne.asemat.forEach((a, k) => {
        if (k >= tuloksia) return;
        const osumat = Math.max(0, a.maks - ((i * 7 + k * 3) % 6) - (i % 4 === 0 ? 1 : 0));
        tulokset[`${o.id}:${a.nro}`] = { osumat, versio: 1 };
      });
    });
  }
  return {
    kilpailu: { id, nimi, tyyppi, alku, loppu, paikka, piilotettu: false, joukkuekisa: true, asetukset, versio: 1 },
    layoutit: rakenne.layoutit.map((l) => ({ ...l, ohjelma: tyyppi === 'COMPAK' ? 'SSSD' : '' })),
    asemat: rakenne.asemat.map((a) => ({ ...a, toinenParas: rakenne.toinenParas })),
    osallistujat,
    tulokset,
    ratkot: {},
    joukkueet: [
      { id: `${id}-j1`, nimi: `${SEURAT[0]} 1`, sarja: 'Y', jasenet: osallistujat.filter((o) => o.seura === SEURAT[0]).slice(0, 3).map((o) => o.id), versio: 1 }
    ],
    aikataulu: [],
    ilmoittautumiset: [
      { id: `${id}-i1`, lahde: 'LOMAKE', nimi: 'Uusi Ilmoittautuja', sarja: 'Y', seura: 'HSA', aika: `${alku}T08:00:00Z`, siirretty: '', varasija: false },
      { id: `${id}-i2`, lahde: 'LOMAKE', nimi: 'Toinen Jälki-ilmoittautuja', sarja: 'N', seura: 'TSA', aika: `${alku}T08:05:00Z`, siirretty: '', varasija: false }
    ],
    saapumiset: {},
    mobiili: tyyppi === 'COMPAK' ? {
      nollattu: '',
      // Radan 3 kortit (tulossarake 3) tuontia varten: kolme valmista, yksi kesken, yksi eri nimellä.
      kortit: [
        ...osallistujat.slice(0, 3).map((o, i) => ({ sarake: 3, nro: o.numero, nimi: o.nimi, tulos: 22 - i, valmis: true, paivitetty: `${alku} 11:1${i}` })),
        { sarake: 3, nro: osallistujat[3].numero, nimi: osallistujat[3].nimi, tulos: 9, valmis: false, paivitetty: `${alku} 11:18` },
        { sarake: 3, nro: osallistujat[4].numero, nimi: 'Väärä Nimi', tulos: 20, valmis: true, paivitetty: `${alku} 11:15` },
        { sarake: 1, nro: osallistujat[0].numero, nimi: osallistujat[0].nimi, tulos: 0, valmis: true, paivitetty: `${alku} 09:30` }
      ],
      laitteet: {
        'rata:1': { laite: 'malli-laite-1', nimi: 'Radan 1 puhelin', otettu: `${alku} 08:55`, sukupolvi: 1, pinVirheet: 0, paperilla: '', kortteja: 30, valmiita: 30, viimeksi: `${alku} 10:40` },
        'rata:2': { laite: 'malli-laite-2', nimi: 'Radan 2 puhelin', otettu: `${alku} 09:02`, sukupolvi: 2, pinVirheet: 0, paperilla: '', kortteja: 30, valmiita: 21, viimeksi: `${alku} 11:05` },
        'rata:3': { laite: '', nimi: '', otettu: `${alku} 11:20`, sukupolvi: 1, pinVirheet: 0, paperilla: `${alku} 11:20`, kortteja: 4, valmiita: 0, viimeksi: `${alku} 11:18` }
      }
    } : { nollattu: '', laitteet: {} },
    jasenet: [{ sahkoposti: 'jarjestaja@example.com', rooli: 'omistaja' }],
    loki: []
  };
}

// Esimerkkikausi tietokantarankingista: neljä kisaa, kaksi SM-ryhmässä, keksityt ampujat ja tulokset.
function rakennaRanking() {
  const kisat = [
    { koodi: 'SM', nimi: 'Compak SM', laji: 'Compak', taso: 'SM', sm_ryhma: true, kiekot: 200, paiva: '2027-07-03' },
    { koodi: 'R1', nimi: 'Ranking 1', laji: 'Compak', taso: 'Ranking', sm_ryhma: false, kiekot: 100, paiva: '2027-05-15' },
    { koodi: 'R2', nimi: 'Ranking 2', laji: 'Compak', taso: 'Ranking', sm_ryhma: false, kiekot: 100, paiva: '2027-06-12' },
    { koodi: 'SMJ', nimi: 'Joukkue-SM', laji: 'Compak', taso: 'SM', sm_ryhma: true, kiekot: 100, paiva: '2027-08-21' }
  ].map((k, i) => ({ ...k, jarjestys: i, viitetulos: null, paikka: null, jarjestaja: null }));
  const tulokset = [];
  for (let i = 0; i < 16; i++) {
    const nimi = `${SUKUNIMET[(i * 5) % SUKUNIMET.length]} ${ETUNIMET[(i * 7) % ETUNIMET.length]}`;
    kisat.forEach((k, j) => {
      if ((i + j) % 4 === 3) return;
      tulokset.push({ koodi: k.koodi, nimi, sarja: SARJAT[i % SARJAT.length], seura: SEURAT[i % SEURAT.length], tulos: k.kiekot - ((i * 3 + j * 5) % 17), rivi: tulokset.length + 1 });
    });
  }
  return {
    kilpailu: { id: 'esim-ranking', nimi: 'Esimerkkiranking 2027', tyyppi: 'RANKING', alku: '2027-04-01', loppu: '2027-09-30', paikka: '', piilotettu: false, versio: 1,
      asetukset: { RANKING_LAHDE: 'TIETOKANTA', RANKING_SM_PAKOLLISET: '1', RANKING_MUUT: '2', RANKING_RATKAISEVA: 'SM' } },
    layoutit: [], asemat: [], osallistujat: [], tulokset: {}, ratkot: {}, joukkueet: [], aikataulu: [], ilmoittautumiset: [], saapumiset: {}, jasenet: [], loki: [],
    ranking: { kisat, tulokset }
  };
}

export function esimerkkiKilpailut() {
  return [
    rakennaKilpailu({ id: 'esim-compak', nimi: 'Esimerkki Compak 2027', tyyppi: 'COMPAK', kiekot: 100, alku: '2027-05-15', loppu: '2027-05-15', paikka: 'Hyvinkää', ampujia: 30, tila: 'RUNNING', tuloksia: 2 }),
    rakennaKilpailu({ id: 'esim-sporting', nimi: 'Esimerkki Sporting 2027', tyyppi: 'SPORTING', kiekot: 100, alku: '2027-06-12', loppu: '2027-06-13', paikka: 'Nokia', ampujia: 24, tila: 'UPCOMING', tuloksia: 0 }),
    rakennaRanking()
  ];
}
