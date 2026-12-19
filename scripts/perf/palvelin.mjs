// Suorituskykymittauksen palvelin: jakaa valmiin käännöksen (dist/) ja vastaa /api-hakuihin aineisto.mjs:n
// datalla kuten api/kisa.js ja api/rekisteri.js (ei Googlea, ei viivettä). Jokainen pyyntö kirjataan lokiin
// koon kanssa (raaka ja gzip, kuten CDN pakkaa), jotta mittaa.mjs voi laskea siirretyt tavut.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const TYYPIT = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.txt': 'text/plain'
};
const PAKATTAVAT = /\.(html|js|css|json|svg|webmanifest|txt)$/;

export function kaynnistaPalvelin(distHakemisto, aineisto) {
  const loki = [];
  const gzipKoot = new Map();
  const juuri = path.resolve(distHakemisto);

  const kirjaa = (url, tyyppi, runko) => {
    const raaka = Buffer.byteLength(runko);
    let gzip = raaka;
    if (tyyppi === 'api' || PAKATTAVAT.test(url.split('?')[0])) {
      const avain = tyyppi === 'api' ? null : url;
      gzip = avain && gzipKoot.has(avain) ? gzipKoot.get(avain) : gzipSync(runko).length;
      if (avain) gzipKoot.set(avain, gzip);
    }
    loki.push({ url, tyyppi, raaka, gzip });
  };

  const vastaaApi = (req, res, url) => {
    let runko;
    let status = 200;
    let tyyppi = 'application/json';
    if (url.pathname === '/api/rekisteri') {
      runko = aineisto.rekisteri;
      tyyppi = 'text/csv; charset=utf-8';
    } else if (url.pathname === '/api/kisa') {
      const kisa = aineisto.bySheet.get(url.searchParams.get('sheetId'));
      const nimet = url.searchParams.getAll('sheetNames');
      if (!kisa) {
        status = 404;
        runko = JSON.stringify({ error: 'Tuntematon kisa' });
      } else {
        const csvByName = {};
        const notFound = [];
        nimet.forEach((n) => { if (kisa.valilehdet[n] !== undefined) csvByName[n] = kisa.valilehdet[n]; else notFound.push(n); });
        runko = JSON.stringify({ csvByName, notFound, timing: { source: 'perf' } });
      }
    } else {
      // api/saa.js, logot ym.: aineistossa ei ole niitä tarvitsevia kisoja.
      status = 404;
      runko = JSON.stringify({ error: 'Ei mitattavassa aineistossa' });
    }
    kirjaa(url.pathname + url.search, 'api', runko);
    res.writeHead(status, { 'Content-Type': tyyppi, 'Cache-Control': 'no-store' });
    res.end(runko);
  };

  const vastaaTiedosto = async (req, res, url) => {
    let tiedosto = path.join(juuri, decodeURIComponent(url.pathname));
    if (!tiedosto.startsWith(juuri)) { res.writeHead(403); res.end(); return; }
    try {
      if ((await stat(tiedosto)).isDirectory()) tiedosto = path.join(tiedosto, 'index.html');
    } catch {
      // Tuntematon polku: sovellus (SPA) vastaa, kuten Vercel.
      tiedosto = path.join(juuri, 'index.html');
    }
    let runko;
    try {
      runko = await readFile(tiedosto);
    } catch {
      res.writeHead(404); res.end(); return;
    }
    kirjaa(url.pathname, 'staattinen', runko);
    res.writeHead(200, { 'Content-Type': TYYPIT[path.extname(tiedosto)] || 'application/octet-stream' });
    res.end(runko);
  };

  const palvelin = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) vastaaApi(req, res, url);
    // Vercelin omat polut (analytiikka) puuttuvat paikallisesti, kuten vite previewssä.
    else if (url.pathname.startsWith('/_vercel/')) { res.writeHead(404); res.end(); }
    else vastaaTiedosto(req, res, url).catch(() => { res.writeHead(500); res.end(); });
  });

  return new Promise((ratkaise) => {
    palvelin.listen(0, '127.0.0.1', () => {
      const { port } = palvelin.address();
      ratkaise({
        osoite: `http://127.0.0.1:${port}`,
        loki,
        nollaaLoki: () => { loki.length = 0; },
        sulje: () => new Promise((r) => palvelin.close(r))
      });
    });
  });
}
