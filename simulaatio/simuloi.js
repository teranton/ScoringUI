// Satunnaiset kisasimulaatiot komentoriviltä: jokaisella siemenellä oma kisa ja oma häiriöyhdistelmä (verkkokatkot,
// PIN-vaihdot, luovutukset, QR-siirrot, paperi, keskeytykset, Googlen virheet, kadonneet vastaukset, kellojen erot).
// Virheellinen ajo tulostaa siemenen, jolla sen voi toistaa.
//   npm run simuloi -- --siemenet 1-50 [--radat 2] [--ampujia 24] [--kierroksia 1] [--kirjureita 1] [--raportti]
// --joulukisa: NoSA:n joulukisa (Compak ryhmittäin, layoutin puhelin, simulaatio/joulukisa.js ja ryhmittain.js).
import { mock } from 'node:test';
import { Simulaatio, valmisteleYmparisto } from './ajo.js';
import { RyhmittainSimulaatio } from './ryhmittain.js';
import { satunnainen } from './kisa.js';
import { readFile } from 'node:fs/promises';
import { radanJono, speksiArvo } from '../src/utils/radanJono.js';

const MIN = 60 * 1000;

function argumentit(argv) {
  const a = { siemenet: '1-20', radat: 2, ampujia: 24, kierroksia: 1, kirjureita: 1, raportti: false, joulukisa: false };
  for (let i = 0; i < argv.length; i++) {
    const nimi = argv[i].replace(/^--/, '');
    if (nimi === 'raportti' || nimi === 'joulukisa') a[nimi] = true;
    else a[nimi] = /^\d+$/.test(argv[i + 1]) ? Number(argv[++i]) : argv[++i];
  }
  const [alku, loppu] = String(a.siemenet).split('-').map(Number);
  a.siemenLista = Array.from({ length: (loppu || alku) - alku + 1 }, (_, i) => alku + i);
  return a;
}

// Siemenen häiriöt: jokaiselle radalle 0-2 tapahtumaa satunnaisiin aikoihin (eivät mene päällekkäin samalla radalla).
export function satunnainenKasikirjoitus(siemen, radat, kesto = 70 * MIN, alut = {}) {
  const rnd = satunnainen(siemen * 104729 + 7);
  const valitse = (lista) => lista[Math.floor(rnd() * lista.length)];
  const kasikirjoitus = [];
  const kuvaukset = [];
  for (let s = 1; s <= radat; s++) {
    let aika = (alut[s] || 0) + 5 * MIN + Math.floor(rnd() * 10 * MIN);
    const maara = Math.floor(rnd() * 3);
    for (let n = 0; n < maara && aika < kesto; n++) {
      const tyyppi = valitse(['verkko', 'pin', 'pin-vaarin', 'luovutus', 'qr', 'paperi', 'keskeytys']);
      const t = aika;
      if (tyyppi === 'verkko') {
        const pituus = Math.floor((2 + rnd() * 20) * MIN);
        kasikirjoitus.push({ aika: t, kuvaus: `rata ${s} ilman verkkoa`, toimi: async (sim) => sim.verkko(s, false) });
        kasikirjoitus.push({ aika: t + pituus, kuvaus: `rata ${s} verkko palaa`, toimi: async (sim) => sim.verkko(s, true) });
        aika += pituus;
      } else if (tyyppi === 'pin' || tyyppi === 'pin-vaarin') {
        const palaa = rnd() < 0.7 ? Math.floor((1 + rnd() * 30) * MIN) : null;
        const uudelleenkaynnistys = rnd() < 0.5;
        kasikirjoitus.push({ aika: t, kuvaus: `rata ${s} ilman verkkoa (laite hajoaa)`, toimi: async (sim) => sim.verkko(s, false) });
        if (tyyppi === 'pin-vaarin') kasikirjoitus.push({ aika: t + 2000, kuvaus: `rata ${s} väärä merkintä`, toimi: async (sim) => sim.vaaraMerkinta(s) });
        kasikirjoitus.push({
          aika: t + MIN, kuvaus: `rata ${s} PIN-vaihto${palaa === null ? '' : `, vanha palaa ${Math.round(palaa / MIN)} min päästä${uudelleenkaynnistys ? ' uudelleenkäynnistettynä' : ''}`}`,
          toimi: async (sim) => sim.vaihdaPinilla(s, { palaaMs: palaa, uudelleenkaynnistys })
        });
        aika += 2 * MIN;
      } else if (tyyppi === 'luovutus') {
        kasikirjoitus.push({ aika: t, kuvaus: `rata ${s} luovutus`, toimi: async (sim) => sim.luovuta(s) });
      } else if (tyyppi === 'qr') {
        kasikirjoitus.push({ aika: t, kuvaus: `rata ${s} QR-siirto`, toimi: async (sim) => sim.siirraQr(s) });
      } else if (tyyppi === 'paperi') {
        const pituus = Math.floor((5 + rnd() * 15) * MIN);
        const lisaa = Math.floor(rnd() * 4);
        kasikirjoitus.push({ aika: t, kuvaus: `rata ${s} paperille`, toimi: async (sim) => sim.paperille(s, { lisaa }) });
        kasikirjoitus.push({ aika: t + pituus, kuvaus: `rata ${s} mobiiliin`, toimi: async (sim) => sim.mobiiliin(s) });
        aika += pituus;
      } else if (tyyppi === 'keskeytys') {
        kasikirjoitus.push({
          aika: t, kuvaus: `rata ${s} ampuja keskeyttää`,
          toimi: async (sim) => {
            const kohta = sim.kirjaajat[s - 1].laite.kohta();
            if (kohta && sim.kirjaajat[s - 1].laite.voiKirjata()) sim.keskeyta(s, kohta.nro);
          }
        });
      }
      kuvaukset.push(`${Math.round(t / MIN)} min: rata ${s} ${tyyppi}`);
      aika += Math.floor((3 + rnd() * 15) * MIN);
    }
  }
  const asetukset = {
    googleVirheet: rnd() < 0.5 ? { kiintio: rnd() * 0.03, palvelin: rnd() * 0.03 } : {},
    kadonneetVastaukset: rnd() < 0.5 ? rnd() * 0.05 : 0,
    kelloErot: Object.fromEntries(Array.from({ length: radat }, (_, i) => [i + 1, rnd() < 0.3 ? Math.floor((rnd() - 0.5) * 20 * MIN) : 0]))
  };
  return { kasikirjoitus, kuvaukset, asetukset };
}

// Joulukisan häiriöt (kellonajat kisan minuutteina, 18.00–21.45): 0–3 tapahtumaa, eivät päällekkäin.
export function satunnainenJoulukisa(siemen) {
  const rnd = satunnainen(siemen * 15485863 + 11);
  const valitse = (lista) => lista[Math.floor(rnd() * lista.length)];
  const kello = (min) => `${Math.floor(min / 60)}.${String(Math.floor(min % 60)).padStart(2, '0')}`;
  const kasikirjoitus = [];
  const kuvaukset = [];
  let aika = 18 * 60 + Math.floor(rnd() * 60);
  const maara = Math.floor(rnd() * 4);
  for (let n = 0; n < maara && aika < 21 * 60 + 40; n++) {
    const tyyppi = valitse(['verkko', 'verkko', 'pin', 'pin-vaarin', 'luovutus', 'keskeytys']);
    const t = aika;
    if (tyyppi === 'verkko') {
      const pituus = 2 + Math.floor(rnd() * 30);
      kasikirjoitus.push({ aika: t, kuvaus: 'ilman verkkoa', toimi: async (sim) => sim.verkko(false) });
      kasikirjoitus.push({ aika: t + pituus, kuvaus: 'verkko palaa', toimi: async (sim) => sim.verkko(true) });
      aika += pituus;
    } else if (tyyppi === 'pin' || tyyppi === 'pin-vaarin') {
      const palaa = rnd() < 0.7 ? Math.floor((1 + rnd() * 30) * MIN) : null;
      const uudelleenkaynnistys = rnd() < 0.5;
      kasikirjoitus.push({ aika: t, kuvaus: 'puhelin ilman verkkoa (hajoaa)', toimi: async (sim) => sim.verkko(false) });
      if (tyyppi === 'pin-vaarin') kasikirjoitus.push({ aika: t + 0.1, kuvaus: 'väärä merkintä', toimi: async (sim) => sim.vaaraMerkinta() });
      kasikirjoitus.push({ aika: t + 1, kuvaus: 'PIN-vaihto', toimi: async (sim) => sim.vaihdaPinilla({ palaaMs: palaa, uudelleenkaynnistys }) });
      aika += 2;
    } else if (tyyppi === 'luovutus') {
      kasikirjoitus.push({ aika: t, kuvaus: 'luovutus', toimi: async (sim) => sim.luovuta() });
    } else {
      kasikirjoitus.push({
        aika: t, kuvaus: 'ampuja keskeyttää',
        toimi: async (sim) => {
          const n = sim.k.puhelin.nakyma();
          if (n.kohta && n.kirjausNakyvissa) sim.keskeyta(n.kohta.nro);
        }
      });
    }
    kuvaukset.push(`${kello(t)} ${tyyppi}`);
    aika += 5 + Math.floor(rnd() * 40);
  }
  const asetukset = {
    googleVirheet: rnd() < 0.5 ? { kiintio: rnd() * 0.03, palvelin: rnd() * 0.03 } : {},
    kadonneetVastaukset: rnd() < 0.5 ? rnd() * 0.05 : 0
  };
  return { kasikirjoitus, kuvaukset, asetukset };
}

async function main() {
  const a = argumentit(process.argv.slice(2));
  mock.timers.enable({ apis: ['Date'], now: Date.parse(a.joulukisa ? '2026-12-22T15:50:00Z' : '2026-12-19T07:00:00Z') });
  await valmisteleYmparisto();
  // Palvelimen omat lokirivit (Googlen virheet, kirjuritilit) pois tulosteesta.
  const virhe = console.error;
  const info = console.info;
  const varoitus = console.warn;
  let epaonnistuneet = 0;
  // --taulukko <json>: kisan oma Aikataulu ja KISANSPEKSIT ({ aikataulu, speksit, aikaKerroin }), radat niistä.
  const valmis = a.taulukko ? JSON.parse(await readFile(a.taulukko, 'utf8')) : null;
  if (valmis) a.radat = Number(speksiArvo(valmis.speksit, 'LAYOUT/KISA')) || a.radat;
  // Häiriöt alkavat vasta radan alettua (myöhemmin alkava rata kuten kisa.js:n alkuViive).
  const alut = {};
  if (valmis) {
    const min = (t) => { const m = String(t || '').match(/(\d{1,2})[:.](\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
    const ajat = Array.from({ length: a.radat }, (_, i) => min(radanJono({ aikataulut: [{ nimi: 'Aikataulu', rivit: valmis.aikataulu }], sarake: i + 1,
      ratojaPaivassa: Number(speksiArvo(valmis.speksit, 'LAYOUT/PÄIVÄ')) || 0 }).jono[0]?.aika));
    const eka = Math.min(...ajat.filter((x) => x !== null));
    ajat.forEach((x, i) => { alut[i + 1] = x === null ? 0 : Math.round((x - eka) * MIN * (valmis.aikaKerroin ?? 1)); });
  }
  for (const siemen of a.siemenLista) {
    const { kasikirjoitus, kuvaukset, asetukset } = a.joulukisa ? satunnainenJoulukisa(siemen) : satunnainenKasikirjoitus(siemen, a.radat * a.kierroksia, valmis ? 150 * MIN : undefined, alut);
    const sim = a.joulukisa
      ? new RyhmittainSimulaatio({ siemen, kirjureita: a.kirjureita, ...asetukset })
      : new Simulaatio({ siemen, radat: a.radat, ampujia: a.ampujia, kierroksia: a.kierroksia, kirjureita: a.kirjureita, valmis, ...asetukset });
    console.error = () => {};
    console.info = () => {};
    console.warn = () => {};
    let tulos;
    try {
      await sim.alusta();
      tulos = await sim.aja({ kasikirjoitus });
    } catch (error) {
      tulos = { virheet: [`Ajo kaatui: ${error.stack}`], huomiot: [], tilastot: {}, tapahtumat: sim.tapahtumat };
    } finally {
      console.error = virhe;
      console.info = info;
      console.warn = varoitus;
    }
    const ok = tulos.virheet.length === 0;
    if (!ok) epaonnistuneet++;
    console.log(`${ok ? 'OK  ' : 'VIRHE'} siemen ${siemen}: ${kuvaukset.join('; ') || 'ei häiriöitä'}${JSON.stringify(asetukset.googleVirheet) !== '{}' ? '; Googlen virheitä' : ''}${asetukset.kadonneetVastaukset ? '; vastauksia katoaa' : ''}`);
    if (!ok || a.raportti) {
      for (const v of tulos.virheet) console.log(`      ✗ ${v}`);
      for (const h of tulos.huomiot) console.log(`      · ${h}`);
      if (!ok) for (const t of tulos.tapahtumat.slice(-25)) console.log(`        ${t}`);
    }
  }
  console.log(`\n${a.siemenLista.length - epaonnistuneet}/${a.siemenLista.length} kisaa oikein.`);
  process.exitCode = epaonnistuneet > 0 ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
