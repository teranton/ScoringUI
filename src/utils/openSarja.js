// src/utils/openSarja.js
// Kaikkien ampujien yhteinen sarja (KISANSPEKSIT: OPEN_SARJA). Sama tulkinta kuin ScoringLibin Speksit.openSarja.
//   Y    → "Y": Suomen sääntöjen Y, johon kuuluvat kaikki ampujat (esim. SM, ei ulkomaalaisia)
//   OPEN → "Y (OPEN)": kilpailu on avoin ulkomaalaisille
//   EI   → ei yhteistä sarjaa, vain luokat (A, B, C ...)
// Ilman asetusta luokkakilpailu saa EI, muut Y. Luokkakilpailussa jokainen sarja alkaa luokkakirjaimella A–F, jota ei
// seuraa kirjain (A, "A (Y)", "B Y56", "D-metsästäjä"). Käsin tehty High Gun -sarja (HG, 1HG) ohitetaan.
import { asetusJoukko, asetusTulkitsija, haeAsetusSpekseista } from './kisaAsetukset.js';
import { KAIKKI_SARJAT } from './henkiloTulokset.js';
import { HIGH_GUN, HIGH_GUN_NIMI } from './highGun.js';

export const OPEN_SARJA = { Y: 'y', OPEN: 'open', EI: 'ei' };

const tulkitseOpenSarja = asetusTulkitsija([
  [OPEN_SARJA.Y, ['Y']],
  [OPEN_SARJA.OPEN, ['OPEN', 'Y (OPEN)']],
  [OPEN_SARJA.EI, ['EI', 'FALSE']]
]);

const OPEN_SARJA_AVAIMET = asetusJoukko(['OPEN_SARJA']);

// 'y' | 'open' | 'ei' tai null, jos asetusta ei ole tai arvo on tuntematon.
export function haeOpenSarjaSpekseista(speksitData) {
  return haeAsetusSpekseista(speksitData, OPEN_SARJA_AVAIMET, tulkitseOpenSarja);
}

export function onkoLuokkakisa(sarjat) {
  const tunnukset = (sarjat || []).map((s) => String(s ?? '').trim().toUpperCase())
    .filter((s) => s && !/^\d*HG$/.test(s));
  return tunnukset.length > 0 && tunnukset.every((s) => /^[A-F](?![A-ZÄÖÅ])/.test(s));
}

export function paatteleOpenSarja(asetus, sarjat) {
  if (asetus) return asetus;
  return onkoLuokkakisa(sarjat) ? OPEN_SARJA.EI : OPEN_SARJA.Y;
}

// Näytettävä nimi sarjavalinnalle: kaikkien ampujien näkymä saa nimen Y tai Y (OPEN).
export function sarjanNimi(sarja, openSarja) {
  if (sarja === HIGH_GUN) return HIGH_GUN_NIMI;
  if (sarja !== KAIKKI_SARJAT) return sarja;
  return openSarja === OPEN_SARJA.OPEN ? 'Y (OPEN)' : 'Y';
}

// Sarjavalinnat järjestyksessä: ensin kaikkien ampujien sarja (paitsi luokkakilpailussa), sitten muut sarjat.
// Sarja Y sisältyy yhteiseen sarjaan, joten sitä ei näytetä erikseen; luokkakilpailussa Y on tavallinen sarja.
export function sarjaValinnat(sarjat, openSarja) {
  const lajitellut = Array.from(sarjat || []).sort();
  if (openSarja === OPEN_SARJA.EI) return lajitellut;
  return [KAIKKI_SARJAT, ...lajitellut.filter((sarja) => sarja.toUpperCase() !== 'Y')];
}

// Sarjanapit näkymille: { yhteinenSarja: 'y' | 'open' | 'ei', napit: [KAIKKI_SARJAT?, HIGH_GUN?, ...sarjat],
// naytaNapit }. sarjat ilman kirjainkoon kaksoiskappaleita (listaaSarjat). High Gun -nappi, kun highGun.paikat > 0:
// yhteisen sarjan jälkeen, luokkakilpailussa viimeisenä, jotta näkymä avautuu ensimmäiseen luokkaan.
// naytaNapit on false, kun kaikki ampujat ovat samassa sarjassa eikä High Gunia ole: napit näyttäisivät samat ampujat,
// joten näkymät piilottavat ne ja näyttävät ensimmäisen valinnan (valittavatSarjat), vaikka katsoja olisi valinnut
// toisen sarjan ennen kuin päivitys jätti jäljelle vain yhden. Tuloste käyttää kaikkia nappeja kuten ennenkin.
export function sarjaNakyma(sarjat, asetus, highGun = null) {
  const yhteinenSarja = paatteleOpenSarja(asetus, sarjat);
  const valinnat = sarjaValinnat(sarjat, yhteinenSarja);
  if (!(highGun?.paikat > 0)) {
    return { yhteinenSarja, napit: valinnat, naytaNapit: (sarjat?.length || 0) > 1 };
  }
  const napit = valinnat[0] !== KAIKKI_SARJAT
    ? [...valinnat, HIGH_GUN]
    : [KAIKKI_SARJAT, HIGH_GUN, ...valinnat.slice(1)];
  return { yhteinenSarja, napit, naytaNapit: napit.length > 1 };
}

// Näkymän valittavissa olevat sarjat: piilotetuista napeista vain ensimmäinen.
export function valittavatSarjat({ napit, naytaNapit }) {
  return naytaNapit ? napit : napit.slice(0, 1);
}

// Valittu sarja, jos se on valittavissa; muuten ensimmäinen valinta (luokkakilpailussa ensimmäinen luokka).
export function aktiivinenSarja(valittu, valinnat) {
  if (valinnat.includes(valittu)) return valittu;
  return valinnat[0] ?? KAIKKI_SARJAT;
}
