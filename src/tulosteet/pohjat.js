// Numerolappupohjat hallinnan API:sta (api/hallinta.js: tulostepohjat, tulostepohja, tuoSlidesPohja,
// tallennaTulostepohja, poistaTulostepohja) ja kuvapohjan kuvan pienennys selaimessa.
import { TULOSTEDATA_POLKU } from './lataus.js';

async function vastaus(r) {
  const runko = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error('Kirjaudu ensin järjestäjän näkymässä, sitten avaa tulosteet uudelleen.');
  if (!r.ok) throw new Error(runko.error || `HTTP ${r.status}`);
  return runko;
}

export async function haePohjat(kisa, { fetchFn = globalThis.fetch } = {}) {
  return vastaus(await fetchFn(`${TULOSTEDATA_POLKU}?toiminto=tulostepohjat&id=${encodeURIComponent(kisa)}`, { credentials: 'same-origin' }));
}

export async function haePohja(pohjaId, { fetchFn = globalThis.fetch } = {}) {
  const { pohja } = await vastaus(await fetchFn(`${TULOSTEDATA_POLKU}?toiminto=tulostepohja&pohja=${encodeURIComponent(pohjaId)}`, { credentials: 'same-origin' }));
  return pohja;
}

export async function lahetaPohjatoiminto(toiminto, runko, { fetchFn = globalThis.fetch } = {}) {
  return vastaus(await fetchFn(`${TULOSTEDATA_POLKU}?toiminto=${toiminto}`, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Hallinta': '1' },
    body: JSON.stringify(runko)
  }));
}

// Kuva JPEG-data-osoitteeksi, pisin sivu enintään maksPx (noin 200 dpi A4:lle), läpinäkyvät kohdat valkoisiksi.
export async function kuvaDataOsoitteeksi(tiedosto, { maksPx = 2400, laatu = 0.85 } = {}) {
  const kuva = await createImageBitmap(tiedosto);
  const kerroin = Math.min(1, maksPx / Math.max(kuva.width, kuva.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(kuva.width * kerroin);
  canvas.height = Math.round(kuva.height * kerroin);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(kuva, 0, 0, canvas.width, canvas.height);
  return { src: canvas.toDataURL('image/jpeg', laatu), leveys: kuva.width, korkeus: kuva.height };
}
