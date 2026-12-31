// Tasoituskiekot sarjan mukaan (kisan asetus TASOITUKSET), esim. SML:n kisat, jotka ammutaan yhdessä sarjassa:
// "M50=1, M60=2, M70=4, N=2, S20=1, S17=2, S15=4, N50=4". Arvo = ilmaisia osumia per layout; layoutin tulos
// tasoituksineen on enintään layoutin maksimi (Compak 25). Sarja, jota ei ole listalla, ampuu ilman tasoitusta.
// Taulukoissa (ScoringLibin master-pohja) tasoitusta ei vielä ole: tämä koskee vain tietokannan kisoja.

export const TASOITUS_AVAIN = 'TASOITUKSET';

// SML:n tasoitukset, valmis arvo hallinnan asetukseen.
export const SML_TASOITUKSET = 'M50=1, M60=2, M70=4, N=2, S20=1, S17=2, S15=4, N50=4';

const sarjaAvain = (sarja) => String(sarja ?? '').trim().toUpperCase();

// Teksti (tai lista / objekti) → Map(SARJA → osumat). Erottimet pilkku, puolipiste tai rivinvaihto; sarjan ja luvun
// välissä =, : tai välilyönti ("M50 1", "M50:1", "M50=1"), luvun perässä saa olla sana ("M50 1 osuma"), ja "M ei
// tasoitusta" = 0. Nolla ohitetaan; virheelliset ohitetaan tässä, ja hallinta näyttää ne (tasoitustenVirheet).
export function parsiTasoitukset(arvo) {
  const tulos = new Map();
  if (arvo === null || arvo === undefined || arvo === '') return tulos;
  if (typeof arvo === 'object' && !Array.isArray(arvo)) {
    for (const [sarja, n] of Object.entries(arvo)) lisaa(tulos, sarja, n);
    return tulos;
  }
  for (const osa of tasoitusOsat(arvo)) {
    const m = jasennaOsa(osa);
    if (m) lisaa(tulos, m.sarja, m.osumat);
  }
  return tulos;
}

const tasoitusOsat = (arvo) => (Array.isArray(arvo) ? arvo.map(String) : String(arvo ?? '').split(/[,;\n]/))
  .map((o) => o.trim()).filter(Boolean);

// "M50=1", "M50: 1", "M50 1 osuma", "M 0 ei tasoitusta", "M ei tasoitusta" → { sarja, osumat } tai null.
function jasennaOsa(osa) {
  const m = osa.match(/^(\S+?)(?:\s*[=:]\s*|\s+)(\d+)(?:\s+\D.*)?$/);
  if (m) return { sarja: m[1], osumat: Number(m[2]) };
  if (/^\S+\s+ei\b/i.test(osa)) return { sarja: osa.split(/\s/)[0], osumat: 0 };
  return null;
}

// Hallinnan lomakkeelle: osat, joita ei voi lukea (tyhjä lista = kunnossa).
export function tasoitustenVirheet(arvo) {
  if (arvo === null || arvo === undefined || typeof arvo === 'object' && !Array.isArray(arvo)) return [];
  return tasoitusOsat(arvo).filter((osa) => !jasennaOsa(osa));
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
// järjestyksessä (null = ei tulosta), ryhmat = sarakkeen indeksit layouteittain, maksimit = sarakkeen maksimi (null = ei tiedossa).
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
    // Layoutin katto: asemien maksimien summa, tai 25, jos jonkin aseman maksimi puuttuu (null).
    const tunnetut = indeksit.every((i) => maksimit[i] !== null && maksimit[i] !== undefined);
    const katto = tunnetut ? indeksit.reduce((s, i) => s + maksimit[i], 0) : 25;
    const summa = indeksit.reduce((s, i) => s + (arvot[i] ?? 0), 0);
    let jaljella = Math.min(tasoitus, Math.max(0, katto - summa));
    for (const i of [...tulokselliset].reverse()) {
      if (jaljella <= 0) break;
      const tilaa = Math.max(0, (maksimit[i] ?? katto) - arvot[i]);
      const nyt = Math.min(tilaa, jaljella);
      arvot[i] += nyt;
      jaljella -= nyt;
      lisa += nyt;
    }
  }
  return { arvot, lisa };
}
