// Kisasimulaattori tietokantakisalle: sama Compak-kisa, laitteet ja lopputarkistus kuin ajo.js:ssä, mutta api/kirjaus.js
// kirjoittaa Postgresiin (api/_lib/kirjausTietokanta.js) eikä muistitaulukkoon. Samalla mitataan palvelimen työ:
// kirjauspyyntöjen kesto, SQL-kyselyt, Postgresin kirjoittama WAL ja kirjaus_valilehti-taulun koko, roskienkeruu,
// ja julkinen Radat live (api/_lib/tietokantaKisat.js) 5 s välein sekä tulokset 15 s välein kuten selaimessa.
// Vaatii TEST_DATABASE_URL:n (db/testit/testikanta.js). Ajo: npm run simuloi:tietokanta (simulaatio/mittaa.js).
import { PerformanceObserver } from 'node:perf_hooks';
import { Kirjaaja, SALAISUUS, SHEET_ID, Simulaatio, asetaNykyinen, valmisteleYmparisto } from './ajo.js';
import { luoKisa } from './kisa.js';
import { tarkistaKisa } from './tarkistus.js';
import { lueKisa } from '../api/_lib/kisaMalli.js';
import { paaValilehti } from '../api/_lib/kirjausTietokanta.js';
import { tietokannanValilehdet, tyhjennaTietokantaValimuisti } from '../api/_lib/tietokantaKisat.js';
import { kysy } from '../api/_lib/tietokanta.js';

export const KISA_ID = 'ksimulaatio_tietokanta';
const RADAT_LIVE_MS = 5000;
const TULOKSET_MS = 15000;
const LIVE_VALILEHDET = ['MOBIILI_LAITTEET'];

// Simuloidun kisan välilehdet (simulaatio/kisa.js) tietokannan riveiksi kuten db/tuonti tekisi.
async function lataaKisa(kisa, asetukset) {
  const speksit = Object.fromEntries(kisa.valilehdet.KISANSPEKSIT.rivit.slice(1).map((r) => [r[1], r[2]]));
  const kisanAsetukset = { KILPAILUNSTATUS: 'RUNNING', MOBIILI_TULOKSET: speksit.MOBIILI_TULOKSET, TOIMINTAHAIRIOT: speksit.TOIMINTAHAIRIOT,
    'LAYOUT/PÄIVÄ': speksit['LAYOUT/PÄIVÄ'] };
  const paiva = new Date(Date.now()).toISOString().slice(0, 10);
  await kysy(`insert into kilpailu (id, nimi, tyyppi, alku, loppu, piilotettu, sheet_id, asetukset)
    values ($1, 'Tietokantasimulaatio', 'COMPAK', $2, $2, false, $3, $4)`, [KISA_ID, paiva, SHEET_ID, JSON.stringify(kisanAsetukset)]);
  for (let r = 1; r <= kisa.radat; r++) {
    await kysy('insert into layout (kilpailu_id, nro, nimi, paiva, ohjelma) values ($1, $2, $3, 1, $4)',
      [KISA_ID, r, `Rata ${r}`, speksit[`RATA${r}_OHJELMA`] || 'SSSD']);
    await kysy('insert into asema (kilpailu_id, nro, layout_nro, maks) values ($1, $2, $2, 25)', [KISA_ID, r]);
  }
  const idt = new Map();
  for (const a of kisa.ampujat) {
    const [o] = await kysy('insert into osallistuja (kilpailu_id, numero, nimi, sarja, seura) values ($1, $2, $3, $4, $5) returning id',
      [KISA_ID, a.nro, a.nimi, a.sarja, 'SimSA']);
    idt.set(a.nro, o.id);
  }
  // Compak-ruudukko: sarake c = rata c + 1 (aika | numero | nimi), RATOJEN VAIHTO ja TAUKO tauoiksi.
  const rivit = kisa.valilehdet['Aikataulu La'].rivit.slice(3);
  for (let c = 0; c < asetukset.radat; c++) {
    let jarjestys = 0;
    for (const rivi of rivit) {
      const [aika, nro, nimi] = [rivi[c * 3], rivi[c * 3 + 1], rivi[c * 3 + 2]];
      if (!nro && !nimi) continue;
      const tauko = !nro;
      const kello = aika ? String(aika).replace('.', ':') : null;
      await kysy(`insert into aikataulu_rivi (kilpailu_id, paiva, layout_nro, jarjestys, aika, osallistuja_id, numero, nimi, tauko, teksti)
        values ($1, 1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [KISA_ID, c + 1, jarjestys++, kello, tauko ? null : idt.get(Number(nro)) ?? null, tauko ? null : Number(nro), tauko ? null : nimi, tauko, tauko ? nimi : null]);
    }
  }
}

// Kulutetun työn mittari: kyselyt ja niiden kesto (allas.query käärittynä), roskienkeruu ja prosessorin aika.
function mittari(allas) {
  const m = { kyselyt: 0, kyselyMs: 0, gcMaara: 0, gcMs: 0, kirjaus: [], live: [], tulokset: [] };
  const alkuperainen = allas.query.bind(allas);
  allas.query = async (...args) => {
    const a = performance.now();
    try {
      return await alkuperainen(...args);
    } finally {
      m.kyselyt++;
      m.kyselyMs += performance.now() - a;
    }
  };
  // Transaktion asiakas (allas.connect) kysyy suoraan asiakkaalta: käärittävä myös se. allas.query kutsuu connectia
  // takaisinkutsulla, joten se menee alkuperäiselle.
  const connect = allas.connect.bind(allas);
  allas.connect = (...args) => {
    if (typeof args[0] === 'function') return connect(...args);
    return connect().then((asiakas) => {
      if (!asiakas.__mitattu) {
        const q = asiakas.query.bind(asiakas);
        asiakas.query = async (...qargs) => {
          const a = performance.now();
          try {
            return await q(...qargs);
          } finally {
            m.kyselyt++;
            m.kyselyMs += performance.now() - a;
          }
        };
        asiakas.__mitattu = true;
      }
      return asiakas;
    });
  };
  const havainnoija = new PerformanceObserver((lista) => {
    for (const e of lista.getEntries()) {
      m.gcMaara++;
      m.gcMs += e.duration;
    }
  });
  havainnoija.observe({ entryTypes: ['gc'] });
  m.lopeta = () => havainnoija.disconnect();
  m.cpu = process.cpuUsage();
  return m;
}

async function kannanTila() {
  const [wal] = await kysy('select pg_current_wal_lsn()::text as lsn');
  const [koko] = await kysy(`select (coalesce(pg_total_relation_size(to_regclass('kirjaus_valilehti')), 0)
      + coalesce(pg_total_relation_size(to_regclass('kirjaus_loki')), 0))::bigint as kirjaus,
    coalesce((select sum(pg_total_relation_size(c.oid)) from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = current_schema() and c.relkind = 'r'), 0)::bigint as kaikki`);
  return { lsn: wal.lsn, ...koko };
}

const lsnTavuina = (lsn) => {
  const [a, b] = lsn.split('/');
  return parseInt(a, 16) * 2 ** 32 + parseInt(b, 16);
};

const persentiili = (lista, p) => {
  if (!lista.length) return 0;
  const j = [...lista].sort((a, b) => a - b);
  return j[Math.min(j.length - 1, Math.floor(p * j.length))];
};

export class TietokantaSimulaatio extends Simulaatio {
  // kanta: alustaTestikanta()-olio (allas ja kysy). live: mitataanko julkiset haut (Radat live, tulokset).
  constructor(asetukset = {}, { kanta, live = true } = {}) {
    super({ viive: 0, ...asetukset });
    this.kanta = kanta;
    this.live = live;
  }

  async alusta() {
    const { kasittelijat, vaihtoPin } = await valmisteleYmparisto();
    asetaNykyinen(this);
    this.kasittelijat = await kasittelijat(this.kirjureita);
    this.vaihtoPin = vaihtoPin;
    this.kisa = luoKisa({ ...this.asetukset, sheetId: SHEET_ID, salaisuus: SALAISUUS });
    for (const k of this.kasittelijat) k.tyhjennaKirjausMuisti();
    tyhjennaTietokantaValimuisti();
    await lataaKisa(this.kisa, { radat: this.kisa.radat });
    // Laitteet puhuvat tietokannalle (kisan sheet_id = SHEET_ID); this.taulukko on vain tarkistuksen ja PIN-koodin kuva.
    this.taulukko = this.kuva({ 'OSALLISTUJAT+TULOKSET': [[]] });
    this.mitta = mittari(this.kanta.allas);
    this.alkuTila = await kannanTila();
    this.kirjaajat = [];
    for (let s = 1; s <= this.kisa.radat; s++) this.kirjaajat.push(new Kirjaaja(this, s, this.uusiLaite(s)));
    for (const k of this.kirjaajat) {
      if (!(await k.laite.avaa())) throw new Error(`Rata ${k.sarake}: avaus epäonnistui: ${k.laite.tapahtumat.slice(-3).join(' | ')}`);
    }
  }

  mitattuApi(api) {
    return async (opts) => {
      const a = performance.now();
      try {
        return await api(opts);
      } finally {
        this.mitta?.kirjaus.push(performance.now() - a);
      }
    };
  }

  uusiLaite(sarake, valinnat) {
    const laite = super.uusiLaite(sarake, valinnat);
    laite.api = this.mitattuApi(laite.api);
    return laite;
  }

  // Tarkistuksen ja PIN-koodin taulukko: pääsivu kisan mallista, laitteiden välilehdet kirjaus_valilehti-riveistä.
  kuva(valilehdet) {
    return {
      valilehdet,
      virheita: { kiintio: 0, palvelin: 0, kiintioYlitys: 0 },
      rivit: (nimi) => valilehdet[nimi] || [],
      kiintionHuiput: () => []
    };
  }

  async paivitaKuva() {
    const kisa = await lueKisa(kysy, KISA_ID);
    const valilehdet = { 'OSALLISTUJAT+TULOKSET': paaValilehti(kisa).rivit };
    for (const r of await kysy('select nimi, rivit from kirjaus_valilehti where kilpailu_id = $1', [KISA_ID])) {
      valilehdet[r.nimi] = r.rivit.map((rivi) => (rivi || []).map((v) => (v === null ? '' : v)));
    }
    // Lokin tietorivit omasta taulustaan (012_kirjaus_loki.sql); ennen sitä ne olivat välilehden rivillä.
    if (valilehdet.MOBIILI_LOKI && (await kysy("select to_regclass('kirjaus_loki') is not null as on"))[0].on) {
      const loki = await kysy('select rivi from kirjaus_loki where kilpailu_id = $1 order by id', [KISA_ID]);
      valilehdet.MOBIILI_LOKI = [...valilehdet.MOBIILI_LOKI.slice(0, 1), ...loki.map((r) => r.rivi.map((v) => (v === null ? '' : v)))];
    }
    this.taulukko = this.kuva(valilehdet);
  }

  async vaihdaPinilla(sarake, valinnat) {
    await this.paivitaKuva();
    return super.vaihdaPinilla(sarake, valinnat);
  }

  // Julkinen puoli kuten selain: Radat live 5 s ja tulokset 15 s välein (yksi katsoja, palvelimen välimuisti käytössä).
  async julkiset() {
    if (!this.live) return;
    const nyt = Date.now();
    if (nyt - (this.liveHaettu || 0) >= RADAT_LIVE_MS) {
      this.liveHaettu = nyt;
      const radat = Array.from({ length: this.kisa.radat }, (_, i) => `MOBIILI Rata ${i + 1}`);
      const a = performance.now();
      await tietokannanValilehdet(SHEET_ID, [...LIVE_VALILEHDET, ...radat], { nyt });
      this.mitta.live.push(performance.now() - a);
    }
    if (nyt - (this.tuloksetHaettu || 0) >= TULOKSET_MS) {
      this.tuloksetHaettu = nyt;
      const a = performance.now();
      await tietokannanValilehdet(SHEET_ID, ['KISANSPEKSIT', 'Tulokset Y', 'Ilmoittautuneet', 'Aikataulu'], { nyt });
      this.mitta.tulokset.push(performance.now() - a);
    }
  }

  async lahetys(k) {
    await super.lahetys(k);
    // Yksi julkinen kierros per askel (ensimmäinen kirjaaja kutsuu).
    if (k === this.kirjaajat[0]) await this.julkiset();
  }

  async aja(valinnat) {
    const alku = performance.now();
    const heap = { huippu: 0 };
    const ajastin = setInterval(() => { heap.huippu = Math.max(heap.huippu, process.memoryUsage().heapUsed); }, 50);
    try {
      // ajo.js tarkistaa lopuksi this.taulukon, joka on tässä vasta tyhjä kuva: tarkistus ajetaan uudelleen alla.
      await super.aja(valinnat);
    } finally {
      clearInterval(ajastin);
    }
    await this.paivitaKuva();
    const raportti = tarkistaKisa(this);
    const loppu = await kannanTila();
    const m = this.mitta;
    m.lopeta();
    const cpu = process.cpuUsage(m.cpu);
    raportti.mittaus = {
      ajoS: Math.round((performance.now() - alku) / 100) / 10,
      cpuS: Math.round((cpu.user + cpu.system) / 1e5) / 10,
      kirjauspyyntoja: m.kirjaus.length,
      kirjausMsKa: Math.round(m.kirjaus.reduce((s, x) => s + x, 0) / Math.max(1, m.kirjaus.length) * 10) / 10,
      kirjausMsP95: Math.round(persentiili(m.kirjaus, 0.95) * 10) / 10,
      kirjausMsMax: Math.round(persentiili(m.kirjaus, 1) * 10) / 10,
      liveHakuja: m.live.length,
      liveMsKa: Math.round(m.live.reduce((s, x) => s + x, 0) / Math.max(1, m.live.length) * 10) / 10,
      tulosHakuja: m.tulokset.length,
      tulosMsKa: Math.round(m.tulokset.reduce((s, x) => s + x, 0) / Math.max(1, m.tulokset.length) * 10) / 10,
      kyselyja: m.kyselyt,
      kyselyMs: Math.round(m.kyselyMs),
      walMt: Math.round((lsnTavuina(loppu.lsn) - lsnTavuina(this.alkuTila.lsn)) / 1e5) / 10,
      kirjausTauluMt: Math.round(Number(loppu.kirjaus) / 1e5) / 10,
      kantaMt: Math.round(Number(loppu.kaikki) / 1e5) / 10,
      gcKertoja: m.gcMaara,
      gcMs: Math.round(m.gcMs),
      heapHuippuMt: Math.round(heap.huippu / 1e5) / 10
    };
    return raportti;
  }

}
