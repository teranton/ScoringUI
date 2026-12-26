// Lähetyksen ajoitus (KirjausApp.jsx ja RyhmaKirjaus.jsx). Valmis asema lähtee heti (LAHETYS_VIIVE_MS); kesken olevat
// merkinnät kootaan, mutta korkeintaan KESKEN_VIIVE_MS ensimmäisestä lähettämättömästä merkinnästä: jokainen napautus
// käynnistää ajastimen uudelleen, joten pelkkä viive siirtyisi koko ajan eteenpäin eikä Radat live näkisi merkintöjä
// ennen määrävälein tehtävää lähetystä. Lähetys on yksi luku ja yksi kirjoitus: kirjaava laite tekee noin 8 lähetystä
// minuutissa, joten kirjuritilin kiintiö (60 lukua ja 60 kirjoitusta minuutissa) riittää noin seitsemälle radalle tai
// ryhmälle yhtä aikaa; useampi tarvitsee lisää kirjuritilejä (KIRJURI_CLIENT_EMAIL_2 ...). Laite nollaa ajan jokaisen
// lähetyksen jälkeen (myös epäonnistuneen), joten uudelleenyritys odottaa taas koko KESKEN_VIIVE_MS:n.
export const LAHETYS_VIIVE_MS = 1500;
export const KESKEN_VIIVE_MS = 8000;
// Tietokantakisassa (Neon) ei ole Googlen kiintiötä: api/kirjaus.js kertoo avauksessa lyhyemmän viiveen otsakkeessa
// KESKEN_VIIVE_OTSAKE, jotta Radat live näkee merkinnät nopeammin. Ilman otsaketta (taulukkokisa, avaus ilman verkkoa)
// käytetään KESKEN_VIIVE_MS:ää.
export const TIETOKANTA_KESKEN_VIIVE_MS = 2000;
export const KESKEN_VIIVE_OTSAKE = 'X-Kirjaus-Kesken-Viive';

// Otsakkeen arvo millisekunteina rajattuna välille LAHETYS_VIIVE_MS..KESKEN_VIIVE_MS; muuten KESKEN_VIIVE_MS.
export function keskenViiveOtsakkeesta(arvo) {
  const ms = Number(arvo);
  if (!arvo || !Number.isFinite(ms)) return KESKEN_VIIVE_MS;
  return Math.min(KESKEN_VIIVE_MS, Math.max(LAHETYS_VIIVE_MS, Math.round(ms)));
}

// heti: valmis asema tai pelkkä linjan muutos. odottaaAlkaen: ensimmäisen lähettämättömän merkinnän aika (ms) tai null.
// kesken: kesken olevien merkintöjen enimmäisviive (keskenViiveOtsakkeesta).
export function lahetysViive({ heti, odottaaAlkaen, nyt = Date.now(), kesken = KESKEN_VIIVE_MS }) {
  if (heti || odottaaAlkaen == null) return heti ? LAHETYS_VIIVE_MS : kesken;
  return Math.max(LAHETYS_VIIVE_MS, kesken - (nyt - odottaaAlkaen));
}
