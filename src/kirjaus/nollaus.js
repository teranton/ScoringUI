// Kilpailutoimiston nollaus (ScoringLibin 📱 Mobiilikirjaus › Tyhjennä mobiilikirjauksen tiedot, KISANSPEKSIT
// MOBIILI_NOLLATTU): taulukon kortit, loki ja haltijat on tyhjennetty. Laite, joka ei ole nähnyt tätä nollausta, poistaa
// radan paikalliset tietonsa (kortit, linjan tila, haltija), koska muuten se lähettäisi vanhat testikortit uudelleen tai
// antaisi ne uudelle haltijalle täydennyksiksi. Laite muistaa nähdyn nollauksen (tila.nollaus) ja lähettää sen
// tallennuksessa; API torjuu tallennuksen, jos se on eri kuin taulukon (api/_lib/kirjausData.js nollauksenEste).
// Merkintäloki (IndexedDB) jää tarkistusta varten.

// Onko avauksen nollaus uusi tälle laitteelle. Tyhjä = taulukkoa ei ole nollattu.
export const onUusiNollaus = (nollattu, nahty) => typeof nollattu === 'string' && nollattu !== '' && nollattu !== (nahty || '');

// Radan tila nollauksen jälkeen: alkutila, nähty nollaus ja tallennusten järjestysnumero (jatkuu, jotta uusi tila voittaa
// vanhan kopion localStoragessa ja IndexedDB:ssä).
export const nollattuTila = (tila, nollattu, alkutila) => ({
  ...alkutila(),
  nollaus: nollattu,
  jarjestys: (tila?.jarjestys || 0) + 1
});

// Avauksen vastaus laitteen tilaan: nollattu tila, jos nollaus on uusi, muuten tila sellaisenaan.
export const avauksenPohja = (tila, nollattu, alkutila) => (onUusiNollaus(nollattu, tila?.nollaus) ? nollattuTila(tila, nollattu, alkutila) : tila);

// Tallennuksen 409 { nollattu }: ensimmäisellä kerralla rata avataan uudelleen (avaus poistaa vanhat tiedot) ja palautetaan ''.
// Jos sama nollaus torjuu tallennuksen uudelleen avauksen jälkeen, arvo ei täsmää avauksen ja tallennuksen välillä
// (esim. MOBIILI_NOLLATTU kirjoitettu käsin päivämääränä): palautetaan virheteksti, eikä avata uudelleen silmukassa.
// muisti: { current } (useRef), viimeksi torjunut nollaus.
export function nollausVastaus(nollattu, muisti) {
  if (muisti.current === nollattu) {
    return 'Kirjaus on nollattu, mutta nollauksen arvo ei täsmää. Kilpailutoimisto: tee nollaus uudelleen valikosta (📱 Mobiilikirjaus › Tyhjennä mobiilikirjauksen tiedot).';
  }
  muisti.current = nollattu;
  return '';
}
