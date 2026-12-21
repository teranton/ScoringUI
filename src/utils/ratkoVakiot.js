// Ratkolinjan numerot ilman riippuvuuksia, jotta Radat live ja laitteen kortit (mobiiliLive.js, kortit.js, haltija.js)
// eivät tuo ratkoJono.js:n asetusten lukua (kisaAsetukset.js → henkiloTulokset.js) pakettiinsa. Ratkolinja on laitteelle
// rata RATKO_SARAKE + linja.
export const RATKO_SARAKE = 50;
export const MAKS_RATKO = 2;

export const ratkoSarake = (linja) => RATKO_SARAKE + linja;
export const onRatkoSarake = (sarake) => Number.isInteger(sarake) && sarake > RATKO_SARAKE && sarake <= RATKO_SARAKE + MAKS_RATKO;
export const ratkoLinja = (sarake) => (onRatkoSarake(sarake) ? sarake - RATKO_SARAKE : null);
