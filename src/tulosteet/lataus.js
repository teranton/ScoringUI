// Tulostedatan lataus: kaikki tulosteet lukevat datan tämän tiedoston kautta (Neon-rajapinta tai demo-data).
import { demoData } from './demo.js';
import { sovitaKilpailumalli } from './rajapinta.js';

// Neon-rajapinnan kilpailumalli (db/API.md, vaatii järjestäjän kirjautumisen); rajapinta.js muuntaa sen.
export const TULOSTEDATA_POLKU = '/api/hallinta';

export const sovitaRajapinnasta = (vastaus) => sovitaKilpailumalli(vastaus);

export async function lataaTulosteData({ kisa, demo }, { fetchFn = globalThis.fetch } = {}) {
  if (demo || !kisa) return demoData(demo);
  const vastaus = await fetchFn(`${TULOSTEDATA_POLKU}?toiminto=kisa&id=${encodeURIComponent(kisa)}`, { credentials: 'same-origin' });
  if (vastaus.status === 401) throw new Error('Kirjaudu ensin järjestäjän näkymässä, sitten avaa tulosteet uudelleen.');
  if (vastaus.status === 403) throw new Error('Sinulla ei ole oikeutta tämän kilpailun tietoihin.');
  if (!vastaus.ok) throw new Error(`Kilpailun tietoja ei saatu (HTTP ${vastaus.status}).`);
  return sovitaRajapinnasta(await vastaus.json());
}
