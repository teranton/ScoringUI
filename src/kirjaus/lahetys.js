// Lähetyksen ajoitus (KirjausApp.jsx ja RyhmaKirjaus.jsx). Valmis asema lähtee heti (LAHETYS_VIIVE_MS); kesken olevat
// merkinnät kootaan, mutta korkeintaan KESKEN_VIIVE_MS ensimmäisestä lähettämättömästä merkinnästä: jokainen napautus
// käynnistää ajastimen uudelleen, joten pelkkä viive siirtyisi koko ajan eteenpäin eikä Radat live näkisi merkintöjä
// ennen määrävälein tehtävää lähetystä. Kirjuritilin kiintiö (60 kirjoitusta minuutissa) riittää näin noin neljälle
// radalle tai ryhmälle yhtä aikaa; useampi lisää kirjuritilejä (KIRJURI_CLIENT_EMAIL_2 ...).
export const LAHETYS_VIIVE_MS = 1500;
export const KESKEN_VIIVE_MS = 5000;

// heti: valmis asema tai pelkkä linjan muutos. odottaaAlkaen: ensimmäisen lähettämättömän merkinnän aika (ms) tai null.
export function lahetysViive({ heti, odottaaAlkaen, nyt = Date.now() }) {
  if (heti || odottaaAlkaen == null) return heti ? LAHETYS_VIIVE_MS : KESKEN_VIIVE_MS;
  return Math.max(LAHETYS_VIIVE_MS, KESKEN_VIIVE_MS - (nyt - odottaaAlkaen));
}
