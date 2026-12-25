// Tasoituskiekot sarjan mukaan (kisan asetus TASOITUKSET), esim. SML:n kisat, jotka ammutaan yhdessä sarjassa:
// "M50=1, M60=2, M70=4, N=2, S20=1, S17=2, S15=4, N50=4". Arvo = ilmaisia osumia per layout; layoutin tulos
// tasoituksineen on enintään layoutin maksimi (Compak 25). Sarja, jota ei ole listalla, ampuu ilman tasoitusta.
// Taulukoissa (ScoringLibin master-pohja) tasoitusta ei vielä ole: tämä koskee vain tietokannan kisoja.

export const TASOITUS_AVAIN = 'TASOITUKSET';

// SML:n tasoitukset, valmis arvo hallinnan asetukseen.
export const SML_TASOITUKSET = 'M50=1, M60=2, M70=4, N=2, S20=1, S17=2, S15=4, N50=4';

const sarjaAvain = (sarja) => String(sarja ?? '').trim().toUpperCase();

// Teksti (tai lista / objekti) → Map(SARJA → osumat). Erottimet pilkku, puolipiste tai rivinvaihto; sarjan ja luvun
// välissä =, : tai välilyönti ("M50 1", "M50:1", "M50=1"). Nolla ja virheelliset ohitetaan.
export function parsiTasoitukset(arvo) {
  const tulos = new Map();
  if (arvo === null || arvo === undefined || arvo === '') return tulos;
  if (typeof arvo === 'object' && !Array.isArray(arvo)) {
    for (const [sarja, n] of Object.entries(arvo)) lisaa(tulos, sarja, n);
    return tulos;
  }
  const osat = Array.isArray(arvo) ? arvo.map(String) : String(arvo).split(/[,;\n]/);
  for (const osa of osat) {
    const m = osa.trim().match(/^(.+?)(?:\s*[=:]\s*|\s+)(\d+)$/);
    if (m) lisaa(tulos, m[1], m[2]);
  }
  return tulos;
}

function lisaa(tulos, sarja, n) {
  const avain = sarjaAvain(sarja);
  const luku = Number(n);
  if (avain && Number.isInteger(luku) && luku > 0) tulos.set(avain, luku);
}

export function tasoitusSarjalle(tasoitukset, sarja) {
  return tasoitukset?.get(sarjaAvain(sarja)) ?? 0;
}

// Yhden ampujan tasoitus tulossarakkeisiin. sarakkeet = tulossarakkeiden numerot järjestyksessä, osumat = arvot samassa
// järjestyksessä (null = ei tulosta), ryhmat = sarakkeen indeksit layouteittain, maksimit = sarakkeen maksimi.
// Tasoitus lisätään layoutiin, jolla on vähintään yksi tulos: layoutin viimeisestä tuloksellisesta sarakkeesta alkaen,
// kunkin sarakkeen maksimiin asti (Compakissa layout = yksi sarake, joten lisä menee suoraan sille).
// Palauttaa { arvot, lisa }: arvot tasoituksineen ja lisätyt osumat yhteensä.
export function lisaaTasoitus(osumat, ryhmat, maksimit, tasoitus) {
  const arvot = [...osumat];
  if (!(tasoitus > 0)) return { arvot, lisa: 0 };
  let lisa = 0;
  for (const indeksit of ryhmat) {
    const tulokselliset = indeksit.filter((i) => arvot[i] !== null && arvot[i] !== undefined);
    if (!tulokselliset.length) continue;
    let jaljella = tasoitus;
    for (const i of [...tulokselliset].reverse()) {
      if (jaljella <= 0) break;
      const tilaa = Math.max(0, (maksimit[i] ?? 25) - arvot[i]);
      const nyt = Math.min(tilaa, jaljella);
      arvot[i] += nyt;
      jaljella -= nyt;
      lisa += nyt;
    }
  }
  return { arvot, lisa };
}
