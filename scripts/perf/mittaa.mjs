#!/usr/bin/env node
// Suorituskykymittaus: avaa valmiin käännöksen (dist/) Chromiumissa kuvitteellisella aineistolla (aineisto.mjs)
// ja mittaa jokaisessa skenaariossa
//   - siirretyt tavut ja pyynnöt avauksessa (JS, CSS, API; gzip-koot kuten CDN pakkaa),
//   - aika avauksesta siihen, että sisältö näkyy, ja selaimen pääsäikeen työ (CPU hidastettu 4x kuin puhelimessa),
//   - kymmenen minuutin auki olon API-haut minuuttia kohden (selaimen kello kelataan, joten tämä on deterministinen).
// Käyttö:  npm run build && npm run perf
//          node scripts/perf/mittaa.mjs [--toistot 3] [--ulos tulos.json] [nimi=dist-hakemisto ...]
// Useampi käännös (CI: base=base/dist head=dist) mitataan vuorotellen, jotta koneen kuorma vaikuttaa kaikkiin samoin.
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { kaynnistaPalvelin } from './palvelin.mjs';
import { KELLO, luoAineisto, nimi } from './aineisto.mjs';
import { raportti } from './vertaa.mjs';

const LIVE_MIN = 10;
const ASKEL_MS = 5000;
const CPU_HIDASTUS = 4;

const args = process.argv.slice(2);
const arvo = (nimi, oletus) => (args.includes(nimi) ? args[args.indexOf(nimi) + 1] : oletus);
const toistot = Number(arvo('--toistot', 3)) || 3;
const ulos = arvo('--ulos', null);
const versiot = args.filter((a) => /^[\w-]+=/.test(a)).map((a) => { const [nimi, ...h] = a.split('='); return { nimi, dist: h.join('=') }; });
if (versiot.length === 0) versiot.push({ nimi: 'head', dist: 'dist' });

const aineisto = luoAineisto();

// Skenaariot: polku, milloin sivu on valmis, ja mahdollinen välilehden vaihto avauksen jälkeen (nappi ja milloin
// vaihto on valmis, mitataan erikseen).
const SKENAARIOT = [
  { nimi: 'etusivu', kuvaus: 'Etusivu (64 kisaa, 2 käynnissä)', polku: '/',
    valmis: (s) => s.getByText('Perf Sporting (käynnissä)').first().waitFor() },
  { nimi: 'tulokset', kuvaus: 'Käynnissä: Tulokset (Sporting, 180 ampujaa, ryhmäpuhelimet)', polku: '/#kisa-S1',
    valmis: (s) => s.getByText(nimi(1)).first().waitFor() },
  { nimi: 'taulukko', kuvaus: 'Käynnissä: Taulukko (Sporting, 24 asemaa)', polku: '/#kisa-S1',
    valmis: (s) => s.getByText(nimi(1)).first().waitFor(),
    nappi: (s) => s.getByRole('button', { name: 'Taulukko' }),
    vaihdettu: (s) => s.locator('table').first().waitFor() },
  { nimi: 'radat-live', kuvaus: 'Käynnissä: Radat live (Compak, 6 rataa)', polku: '/#kisa-C1',
    // Nappi näkyy ennen kuin oletusnäkymä (Tulokset) on hakenut laiskan palansa: odotetaan verkon hiljenemistä,
    // muuten avauksen tavut vaihtelevat ajosta toiseen (148 / 168 kt) sen mukaan, ehtiikö pala mukaan.
    valmis: async (s) => { await s.getByRole('button', { name: 'Radat live' }).waitFor(); await s.waitForLoadState('networkidle'); },
    nappi: (s) => s.getByRole('button', { name: 'Radat live' }),
    vaihdettu: (s) => s.getByText('Rata 1', { exact: false }).first().waitFor() },
  { nimi: 'paattynyt', kuvaus: 'Päättynyt: Tulokset (Sporting, 180 ampujaa)', polku: '/#kisa-P1',
    valmis: (s) => s.getByText(nimi(1)).first().waitFor() },
  { nimi: 'kirjaus', kuvaus: 'Mobiilikirjaus (kirjaus.html, ilman koodia)', polku: '/kirjaus.html',
    valmis: (s) => s.locator('#root *').first().waitFor(), eiLivea: true },
  { nimi: 'tulosteet', kuvaus: 'Tulosteet (tulosteet.html, Compak-kortit demo-datasta)', polku: '/tulosteet.html?demo=compak',
    sivu: 'tulosteet.html', valmis: (s) => s.locator('.tuloste-sivu').first().waitFor(), eiLivea: true }
];

function yhteenveto(loki) {
  const sum = (ehto, kentta) => loki.filter(ehto).reduce((s, r) => s + r[kentta], 0);
  const js = (r) => r.tyyppi === 'staattinen' && r.url.endsWith('.js');
  const css = (r) => r.tyyppi === 'staattinen' && r.url.endsWith('.css');
  const api = (r) => r.tyyppi === 'api';
  return {
    pyynnot: loki.length,
    jsGzip: sum(js, 'gzip'), jsRaaka: sum(js, 'raaka'),
    cssGzip: sum(css, 'gzip'),
    apiPyynnot: loki.filter(api).length, apiGzip: sum(api, 'gzip'),
    // 304: selain tarkisti ETagilla, eikä data muuttunut (aineisto ei muutu, joten toistuva haku on yleensä 304).
    api304: loki.filter((r) => api(r) && r.status === 304).length
  };
}

async function ajaSkenaario(selain, palvelin, skenaario, { live }) {
  const konteksti = await selain.newContext({ viewport: { width: 412, height: 915 }, serviceWorkers: 'block', locale: 'fi-FI', timezoneId: 'Europe/Helsinki' });
  // Ulkoiset osoitteet (analytiikka ym.) estää selaimen nimipalvelusääntö (chromium.launch); route() poistaisi
  // HTTP-välimuistin ja siten ETag-tarkistukset käytöstä.
  let ulkoiset = 0;
  const sivu = await konteksti.newPage();
  let kesken = 0;
  sivu.on('request', () => { kesken++; });
  sivu.on('requestfinished', () => { kesken--; });
  sivu.on('requestfailed', (r) => { kesken--; if (!r.url().startsWith(palvelin.osoite)) ulkoiset++; });
  // Verkko hiljaa 500 ms: näkymäpalojen esilataus (App.jsx, requestIdleCallback) alkaa vasta sisällön jälkeen. Lyhyempi
  // ikkuna laski sen avaukseen vain joskus, joten sama käännös antoi Radat livessä 152 kt tai 171 kt ajoituksen mukaan.
  const hiljaista = async () => {
    for (let hiljaa = 0; hiljaa < 25;) {
      await new Promise((r) => setTimeout(r, 20));
      hiljaa = kesken <= 0 ? hiljaa + 1 : 0;
    }
  };
  await sivu.clock.install({ time: KELLO });
  const cdp = await konteksti.newCDPSession(sivu);
  await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_HIDASTUS });
  const mittarit = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));

  palvelin.nollaaLoki();
  const alku = performance.now();
  await sivu.goto(palvelin.osoite + skenaario.polku, { waitUntil: 'commit' });
  await skenaario.valmis(sivu);
  const valmisMs = performance.now() - alku;
  await hiljaista();
  const m1 = await mittarit();
  const tulos = {
    avaus: yhteenveto(palvelin.loki),
    valmisMs,
    // Pääsäikeen työ avauksessa (ms, hidastetulla CPU:lla) ja JS-keon koko (kt).
    skriptiMs: m1.ScriptDuration * 1000,
    tehtavatMs: m1.TaskDuration * 1000,
    keko: m1.JSHeapUsedSize / 1024
  };
  if (skenaario.nappi) {
    // Nappi haetaan ennen kellon käynnistystä: roolihaku laskee koko sivun saavutettavat nimet (iso sivu, satoja ms).
    const nappi = await skenaario.nappi(sivu).elementHandle();
    const kohta = palvelin.loki.length;
    const t0 = performance.now();
    await nappi.click();
    await skenaario.vaihdettu(sivu);
    tulos.toimiMs = performance.now() - t0;
    await hiljaista();
    // Välilehden omat lataukset (laiska JS-paketti, API-haut).
    tulos.toimi = yhteenveto(palvelin.lokiAlkaen(kohta));
    const m2 = await mittarit();
    tulos.toimiTehtavatMs = (m2.TaskDuration - m1.TaskDuration) * 1000;
  }
  if (live && !skenaario.eiLivea) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    palvelin.nollaaLoki();
    for (let t = 0; t < LIVE_MIN * 60 * 1000; t += ASKEL_MS) {
      await sivu.clock.runFor(ASKEL_MS);
      await hiljaista();
    }
    const y = yhteenveto(palvelin.loki);
    tulos.live = { apiPyynnotMin: y.apiPyynnot / LIVE_MIN, apiGzipMin: y.apiGzip / LIVE_MIN, api304Min: y.api304 / LIVE_MIN };
  }
  tulos.ulkoiset = ulkoiset;
  await konteksti.close();
  return tulos;
}

const mediaani = (luvut) => {
  const j = luvut.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  return j.length ? j[Math.floor(j.length / 2)] : null;
};

async function main() {
  const palvelimet = await Promise.all(versiot.map((v) => kaynnistaPalvelin(v.dist, aineisto)));
  const selain = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  const ajot = versiot.map(() => Object.fromEntries(SKENAARIOT.map((s) => [s.nimi, []])));
  try {
    for (let toisto = 0; toisto < toistot; toisto++) {
      // Vuorotellen: parillisilla kierroksilla ensimmäinen versio ensin, parittomilla viimeinen.
      const jarjestys = versiot.map((_, i) => i);
      if (toisto % 2 === 1) jarjestys.reverse();
      for (const skenaario of SKENAARIOT) {
        for (const i of jarjestys) {
          // Uusi sivu, jota pohjaversiossa ei vielä ole: ei mitata (raportti näyttää sen ilman vertailua).
          if (skenaario.sivu && !existsSync(join(versiot[i].dist, skenaario.sivu))) continue;
          ajot[i][skenaario.nimi].push(await ajaSkenaario(selain, palvelimet[i], skenaario, { live: toisto === 0 }));
        }
      }
      console.error(`Kierros ${toisto + 1}/${toistot} valmis`);
    }
  } finally {
    await selain.close();
    await Promise.all(palvelimet.map((p) => p.sulje()));
  }

  const tulokset = {
    kello: new Date(KELLO).toISOString(), toistot, cpuHidastus: CPU_HIDASTUS, liveMin: LIVE_MIN,
    skenaariot: SKENAARIOT.map(({ nimi, kuvaus }) => ({ nimi, kuvaus })),
    versiot: Object.fromEntries(versiot.map((v, i) => [v.nimi, Object.fromEntries(SKENAARIOT.filter((s) => ajot[i][s.nimi].length).map((s) => {
      const lista = ajot[i][s.nimi];
      // Tavut ja haut ajosta, jossa API-hakuja oli vähiten: hidas kone voi ehtiä laukaista ajastimen avauksen aikana.
      const hauin = (r) => r.avaus.apiPyynnot + (r.toimi?.apiPyynnot || 0);
      const vahiten = lista.reduce((a, r) => (hauin(r) < hauin(a) ? r : a), lista[0]);
      return [s.nimi, {
        avaus: vahiten.avaus,
        toimi: vahiten.toimi || null,
        live: lista[0].live || null,
        ulkoiset: lista[0].ulkoiset,
        valmisMs: mediaani(lista.map((r) => r.valmisMs)),
        tehtavatMs: mediaani(lista.map((r) => r.tehtavatMs)),
        skriptiMs: mediaani(lista.map((r) => r.skriptiMs)),
        keko: mediaani(lista.map((r) => r.keko)),
        toimiMs: mediaani(lista.map((r) => r.toimiMs)),
        toimiTehtavatMs: mediaani(lista.map((r) => r.toimiTehtavatMs))
      }];
    }))]))
  };
  if (ulos) await writeFile(ulos, JSON.stringify(tulokset, null, 2));
  const nimet = Object.keys(tulokset.versiot);
  console.log(raportti(tulokset, nimet.length > 1 ? nimet[0] : null, nimet[nimet.length - 1]).teksti);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
