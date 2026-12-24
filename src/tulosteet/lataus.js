// Tulostedatan lataus. Kaikki tulosteet lukevat datan tämän tiedoston kautta, joten Neon-rajapinnan käyttöönotto
// muuttaa vain tätä tiedostoa: sovitaRajapinnasta muuntaa rajapinnan vastauksen malli.js:n tulostedataksi.
import { demoData } from './demo.js';

// Neon-rajapinnan kilpailumalli (vaatii järjestäjän kirjautumisen). Vastauksen muoto sovitetaan
// sovitaRajapinnasta-funktiossa, kun rajapintasopimus (db/API.md) on valmis.
export const TULOSTEDATA_POLKU = '/api/hallinta';

export function sovitaRajapinnasta(vastaus) {
  const d = vastaus || {};
  return {
    kisa: d.kisa || {},
    radat: d.radat || [],
    osallistujat: d.osallistujat || [],
    aikataulu: d.aikataulu || {},
    ryhmaAikataulu: d.ryhmaAikataulu || [],
    asetukset: d.asetukset || {},
    tulokset: d.tulokset || { sarjat: [], joukkueet: [], highGun: [] }
  };
}

export async function lataaTulosteData({ kisa, demo }, { fetchFn = globalThis.fetch } = {}) {
  if (demo || !kisa) return demoData(demo);
  const vastaus = await fetchFn(`${TULOSTEDATA_POLKU}?toiminto=kisa&id=${encodeURIComponent(kisa)}`, { credentials: 'same-origin' });
  if (!vastaus.ok) throw new Error(`Kilpailun tietoja ei saatu (HTTP ${vastaus.status}).`);
  return sovitaRajapinnasta(await vastaus.json());
}
