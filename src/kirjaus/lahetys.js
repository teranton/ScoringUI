// Lähetyksen ajoitus (KirjausApp.jsx ja RyhmaKirjaus.jsx). Valmis asema lähtee heti (LAHETYS_VIIVE_MS); kesken olevat
// merkinnät kootaan, mutta korkeintaan KESKEN_VIIVE_MS ensimmäisestä lähettämättömästä merkinnästä: jokainen napautus
// käynnistää ajastimen uudelleen, joten pelkkä viive siirtyisi koko ajan eteenpäin eikä Radat live näkisi merkintöjä
// ennen määrävälein tehtävää lähetystä. Lähetys on yksi luku ja yksi kirjoitus: kirjaava laite tekee noin 8 lähetystä
// minuutissa, joten kirjuritilin kiintiö (60 lukua ja 60 kirjoitusta minuutissa) riittää noin seitsemälle radalle tai
// ryhmälle yhtä aikaa; useampi tarvitsee lisää kirjuritilejä (KIRJURI_CLIENT_EMAIL_2 ...). Laite nollaa ajan jokaisen
// lähetyksen jälkeen (myös epäonnistuneen), joten uudelleenyritys odottaa taas koko KESKEN_VIIVE_MS:n.
export const LAHETYS_VIIVE_MS = 1500;
export const KESKEN_VIIVE_MS = 8000;

// heti: valmis asema tai pelkkä linjan muutos. odottaaAlkaen: ensimmäisen lähettämättömän merkinnän aika (ms) tai null.
export function lahetysViive({ heti, odottaaAlkaen, nyt = Date.now() }) {
  if (heti || odottaaAlkaen == null) return heti ? LAHETYS_VIIVE_MS : KESKEN_VIIVE_MS;
  return Math.max(LAHETYS_VIIVE_MS, KESKEN_VIIVE_MS - (nyt - odottaaAlkaen));
}
