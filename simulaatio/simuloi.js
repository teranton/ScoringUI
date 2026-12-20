// Satunnaiset kisasimulaatiot komentoriviltä: jokaisella siemenellä oma kisa ja oma häiriöyhdistelmä (verkkokatkot,
// PIN-vaihdot, luovutukset, QR-siirrot, paperi, keskeytykset, saapumatta jääneet, myöhäiset, testiajo ja nollaus,
// Googlen virheet, kadonneet vastaukset, kellojen erot).
// Virheellinen ajo tulostaa siemenen, jolla sen voi toistaa.
//   npm run simuloi -- --siemenet 1-50 [--radat 2] [--ampujia 24] [--kierroksia 1] [--kirjureita 1] [--raportti]
// --joulukisa: NoSA:n joulukisa (Compak ryhmittäin, layoutin puhelin, simulaatio/joulukisa.js ja ryhmittain.js).
import { mock } from 'node:test';
import { Simulaatio, valmisteleYmparisto } from './ajo.js';
import { RyhmittainSimulaatio } from './ryhmittain.js';
import { satunnainen } from './kisa.js';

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
export function satunnainenKasikirjoitus(siemen, radat, kesto = 70 * MIN) {
  const rnd = satunnainen(siemen * 104729 + 7);
  const valitse = (lista) => lista[Math.floor(rnd() * lista.length)];
  const kasikirjoitus = [];
  const kuvaukset = [];
  for (let s = 1; s <= radat; s++) {
    let aika = 5 * MIN + Math.floor(rnd() * 10 * MIN);
    const maara = Math.floor(rnd() * 3);
    for (let n = 0; n < maara && aika < kesto; n++) {
      const tyyppi = valitse(['verkko', 'pin', 'pin-vaarin', 'luovutus', 'qr', 'paperi', 'keskeytys', 'ohitus']);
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
      } else if (tyyppi === 'ohitus') {
        // Seuraava ampuja ei saapunut: kirjaaja ohittaa hänet, toimisto poistaa hänet aikataulusta minuutin päästä.
        kasikirjoitus.push({ aika: t, kuvaus: `rata ${s} ohittaa seuraavan`, toimi: async (sim) => {
          if (!sim.kirjaajat[s - 1].laite.voiKirjata()) return;
          try {
            const nro = sim.ohitaSeuraava(s);
            sim.poistettavat = [...(sim.poistettavat || []), nro];
          } catch {
            // Ei ohitettavaa (radan loppu).
          }
        } });
        // Toimisto peruu hänet vain pääsivulla (saapumisen Peru) tai poistaa myös aikataulusta.
        const tapa = rnd() < 0.5 ? 'peru' : 'pois';
        kasikirjoitus.push({ aika: t + MIN, kuvaus: `toimisto ${tapa === 'peru' ? 'peruu' : 'poistaa aikataulusta'} ohitetut`, toimi: async (sim) => {
          for (const nro of sim.poistettavat || []) (tapa === 'peru' ? sim.peru(nro) : sim.poisAikataulusta(nro));
          sim.poistettavat = [];
        } });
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
  // Kilpailutoimisto: myöhäinen (tai peruttu myöhäinen) ja saapumatta jäänyt poistetaan aikataulusta.
  for (const tyyppi of ['myohainen', 'myohainen-peruttu', 'pois-aikataulusta', 'peru']) {
    if (rnd() >= 0.3) continue;
    const t = Math.floor((3 + rnd() * 30) * MIN);
    kasikirjoitus.push({ aika: t, kuvaus: `toimisto: ${tyyppi}`, toimi: async (sim) => {
      if (tyyppi === 'myohainen') sim.myohainen();
      else if (tyyppi === 'myohainen-peruttu') sim.myohainen({ peruttu: true });
      else {
        try {
          if (tyyppi === 'peru') sim.peru(sim.kaukanaJonossa());
          else sim.poisAikataulusta(sim.kaukanaJonossa());
        } catch {
          // Kaikki jo aloittaneet tai lähellä vuoroaan.
        }
      }
    } });
    kuvaukset.push(`${Math.round(t / MIN)} min: ${tyyppi}`);
  }
  // Testiajo ennen kisaa ja nollaus: kaikki edellä siirtyy 8 min myöhemmäksi. Testin aikana radan 1 laite voi hajota
  // lähettämättömine kortteineen (palaa myöhemmin tai ei koskaan).
  if (rnd() < 0.3) {
    for (const k of kasikirjoitus) k.aika += 8 * MIN;
    const rikki = rnd() < 0.6;
    const palaa = rnd() < 0.7 ? Math.floor((2 + rnd() * 40) * MIN) : null;
    const uudelleenkaynnistys = rnd() < 0.5;
    kasikirjoitus.push(
      ...(rikki ? [
        { aika: 2 * MIN, kuvaus: 'testi: rata 1 ilman verkkoa', toimi: async (sim) => sim.verkko(1, false) },
        { aika: 3 * MIN, kuvaus: 'testi: rata 1 PIN-vaihto', toimi: async (sim) => sim.vaihdaPinilla(1, { palaaMs: palaa, uudelleenkaynnistys }) }
      ] : []),
      { aika: 4 * MIN, kuvaus: 'testiajo päättyy', toimi: async (sim) => sim.tauko(true) },
      { aika: 5 * MIN, kuvaus: 'nollaus', toimi: async (sim) => sim.nollaa() },
      { aika: 7 * MIN, kuvaus: 'kisa alkaa', toimi: async (sim) => sim.tauko(false) }
    );
    kuvaukset.unshift(`testiajo ja nollaus${rikki ? `, testilaite rikki (palaa ${palaa === null ? 'ei' : `${Math.round(palaa / MIN)} min`})` : ''}`);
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
    const tyyppi = valitse(['verkko', 'verkko', 'pin', 'pin-vaarin', 'luovutus', 'keskeytys', 'ei-saapunut', 'pois-paasivulta', 'peru', 'myohainen']);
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
    } else if (tyyppi === 'ei-saapunut' || tyyppi === 'pois-paasivulta' || tyyppi === 'peru') {
      // Ampuja ryhmästä, joka ei ole vielä aloittanut: kirjaaja merkitsee keskeyttäneeksi tai toimisto poistaa pääsivulta.
      kasikirjoitus.push({ aika: t, kuvaus: tyyppi, toimi: async (sim) => {
        const ehdokkaat = sim.kisa.ryhmat.filter((r) => r.alku[1] > sim.kisaMin() + 5)
          .flatMap((r) => r.ampujat).filter((a) => !sim.keskeyttaneet.has(a.nro));
        if (ehdokkaat.length === 0) return;
        const nro = ehdokkaat[Math.floor(sim.rnd() * ehdokkaat.length)].nro;
        if (tyyppi === 'ei-saapunut') sim.eiSaapunut(nro);
        else if (tyyppi === 'peru') sim.peru(nro);
        else sim.poisPaasivulta(nro);
      } });
    } else if (tyyppi === 'myohainen') {
      // Vapaalle paikalle (33 tai 36, ryhmä 6), kun ryhmä ei ole vielä aloittanut RATA 1:tä.
      kasikirjoitus.push({ aika: t, kuvaus: 'myöhäinen vapaalle paikalle', toimi: async (sim) => {
        const ryhma = sim.kisa.ryhmat.find((r) => r.ryhma === 6);
        const vapaa = sim.kisa.ampujat.find((a) => a.vapaa && Math.ceil(a.nro / 6) === 6);
        if (vapaa && ryhma.alku[1] > sim.kisaMin() + 5) sim.myohainenVapaalle(vapaa.nro);
      } });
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
  // Testiajo 17.50–17.55 ja nollaus 17.56; testipuhelin voi jäädä ilman verkkoa (palaa ennen kisaa) tai hajota.
  if (rnd() < 0.3) {
    const tapa = valitse(['ok', 'palaa', 'rikki']);
    const palaa = rnd() < 0.7 ? Math.floor((5 + rnd() * 120) * MIN) : null;
    const uudelleenkaynnistys = rnd() < 0.5;
    kasikirjoitus.push(
      { aika: 17 * 60 + 50, kuvaus: 'testiajo alkaa', toimi: async (sim) => sim.testi(true) },
      ...(tapa !== 'ok' ? [{ aika: 17 * 60 + 52, kuvaus: 'testipuhelin ilman verkkoa', toimi: async (sim) => sim.verkko(false) }] : []),
      ...(tapa === 'rikki' ? [{ aika: 17 * 60 + 53, kuvaus: 'testipuhelin rikki', toimi: async (sim) => sim.vaihdaPinilla({ palaaMs: palaa, uudelleenkaynnistys }) }] : []),
      { aika: 17 * 60 + 55, kuvaus: 'testiajo päättyy', toimi: async (sim) => { sim.testi(false); sim.tauko(true); } },
      { aika: 17 * 60 + 56, kuvaus: 'nollaus', toimi: async (sim) => sim.nollaa() },
      ...(tapa === 'palaa' ? [{ aika: 17 * 60 + 57, kuvaus: 'testipuhelin verkkoon', toimi: async (sim) => sim.verkko(true) }] : []),
      { aika: 17 * 60 + 58, kuvaus: 'kisa alkaa', toimi: async (sim) => sim.tauko(false) }
    );
    kuvaukset.unshift(`testiajo ja nollaus (${tapa})`);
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
  for (const siemen of a.siemenLista) {
    const { kasikirjoitus, kuvaukset, asetukset } = a.joulukisa ? satunnainenJoulukisa(siemen) : satunnainenKasikirjoitus(siemen, a.radat * a.kierroksia);
    const sim = a.joulukisa
      ? new RyhmittainSimulaatio({ siemen, kirjureita: a.kirjureita, ...asetukset })
      : new Simulaatio({ siemen, radat: a.radat, ampujia: a.ampujia, kierroksia: a.kierroksia, kirjureita: a.kirjureita, ...asetukset });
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
