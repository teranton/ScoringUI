// src/hallinta/logiikka/kutsu.js
// Kutsulinkki kilpailun järjestäjäksi. Linkki ei anna oikeuksia: jäsenyys on kutsutun Google-tilin sähköpostilla
// (Käyttöoikeudet-sivu, tallennaJasenet), ja palvelin tarkistaa sen jokaisessa pyynnössä. Edelleen lähetetty linkki
// ei siis avaa kisaa kenellekään muulle. Linkissä on osoite vain siksi, että kirjautuminen ehdottaa oikeaa tiliä
// (Googlen login_hint) ja kertoo, jos kirjauduit väärällä tilillä. Osoite on hash-osassa, joten se ei mene palvelimelle.
import { ROOLIT } from './oikeudet.js';
import { reitti } from '../reititys.js';

const siisti = (s) => String(s || '').trim().toLowerCase();

/** Kutsulinkki: hallinnan osoite + #/kutsu/<kisa>/<sähköposti>. */
export function kutsuLinkki(pohja, kisaId, sahkoposti) {
  const osoite = String(pohja || '').replace(/#.*$/, '');
  return `${osoite}${reitti('kutsu', kisaId, siisti(sahkoposti))}`;
}

/** Viesti, jonka omistaja kopioi ja lähettää kutsutulle (sähköposti, WhatsApp…). */
export function kutsuTeksti({ kisaNimi, rooli, sahkoposti, linkki }) {
  const r = ROOLIT[rooli]?.nimi || rooli;
  return [
    `Sinut on lisätty kilpailun "${kisaNimi}" järjestäjäksi (${r}) TT Tulospalvelussa.`,
    '',
    `Avaa linkki ja kirjaudu Google-tilillä ${siisti(sahkoposti)}:`,
    linkki,
    '',
    'Jos osoite ei ole Gmail-osoite, voit luoda sille Google-tilin osoitteessa https://accounts.google.com/signup ',
    '("Käytä nykyistä sähköpostiosoitettasi"). Kirjautuminen muulla tilillä ei avaa kilpailua.'
  ].join('\n');
}

/**
 * Kutsulinkin tila: 'kirjaudu' (ei istuntoa), 'oikea' (kirjautunut kutsutulla tilillä) tai 'vaara' (eri tili).
 * Oikeudet tarkistaa silti palvelin; tämä vain ohjaa käyttäjää.
 */
export function kutsunTila(istunto, kutsu) {
  if (!istunto) return 'kirjaudu';
  if (!siisti(kutsu?.sahkoposti)) return 'oikea';
  return siisti(istunto.sahkoposti) === siisti(kutsu?.sahkoposti) ? 'oikea' : 'vaara';
}
