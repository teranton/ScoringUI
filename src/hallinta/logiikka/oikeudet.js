// src/hallinta/logiikka/oikeudet.js
// Roolit kilpailussa. Taulukossa oikeudet tulivat Driven jaosta (muokkaaja voi kaiken); tietokannassa
// jäsenyys kertoo roolin. Palvelin tarkistaa saman säännön: tämä vain piilottaa napit, joita ei voi käyttää.

export const ROOLIT = {
  omistaja: { nimi: 'Omistaja', kuvaus: 'Kaikki, myös käyttöoikeudet ja kilpailun poisto.' },
  toimisto: { nimi: 'Kilpailutoimisto', kuvaus: 'Osallistujat, ryhmät, aikataulu, tulokset, saapuminen ja asetukset.' },
  tulossyotto: { nimi: 'Tulossyöttö', kuvaus: 'Vain tulosten ja ratkojen syöttö.' }
};

const TOIMINNOT = {
  nayta: ['omistaja', 'toimisto', 'tulossyotto'],
  tulokset: ['omistaja', 'toimisto', 'tulossyotto'],
  // Ratkot tallentuvat kirjuritason toiminnolla tallennaRatkot.
  ratkot: ['omistaja', 'toimisto', 'tulossyotto'],
  osallistujat: ['omistaja', 'toimisto'],
  asetukset: ['omistaja', 'toimisto'],
  ryhmat: ['omistaja', 'toimisto'],
  aikataulu: ['omistaja', 'toimisto'],
  joukkueet: ['omistaja', 'toimisto'],
  finaali: ['omistaja', 'toimisto'],
  saapuminen: ['omistaja', 'toimisto'],
  mobiili: ['omistaja', 'toimisto'],
  kiti: ['omistaja', 'toimisto'],
  kitiLahetys: ['omistaja'],
  mobiiliNollaus: ['omistaja'],
  kayttajat: ['omistaja'],
  poista: ['omistaja']
};

/** Saako rooli tehdä toiminnon. Pääkäyttäjä saa kaiken. */
export function saa(rooli, toiminto, { paakayttaja = false } = {}) {
  if (paakayttaja) return true;
  return (TOIMINNOT[toiminto] || []).includes(rooli);
}
