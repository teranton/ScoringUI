// Poistetut kiekot (KISANSPEKSIT POISTETUT_KIEKOT): kilpailutoimisto tai jury poistaa kiekot kaikilta, kun heittolaite
// hajoaa tai kiekon lentorata muuttuu liikaa. Poistettu kiekko on kaikilla korteilla nolla (O), kuten paperikortilla.
// Arvo: "<tulossarake>/<kiekko>" pilkuilla, esim. "3/12, 3/13, 7/4". Compakissa tulossarake on rata (MOBIILI Rata N,
// kiekot 1..25; ryhmittäin layout N), ryhmäkortilla asema k (MOBIILI Layout N:n otsikko "k/kiekko").
// ScoringLib kirjoittaa arvon (📱 Mobiilikirjaus › Poista kiekko kaikilta) ja muuttaa jo merkityt kortit; puhelin
// merkitsee poistetut nollaksi ja ohittaa ne, ja palvelin pakottaa ne nollaksi jokaisessa tallennuksessa.
// Sama jäsennys ScoringLibissä (Mobiilikirjaus.poistetutKiekot).

// { [tulossarake]: [kiekko, ...] } (kiekot 1-pohjaisia, nousevassa järjestyksessä). Tuntemattomat osat ohitetaan.
export function jasennaPoistetut(arvo) {
  const tulos = {};
  if (typeof arvo !== 'string') return tulos;
  for (const osa of arvo.split(/[,;\n]+/)) {
    const m = osa.trim().match(/^(\d+)\s*\/\s*(\d+)$/);
    if (!m) continue;
    const sarake = Number(m[1]);
    const kiekko = Number(m[2]);
    if (sarake < 1 || kiekko < 1) continue;
    const lista = tulos[sarake] || (tulos[sarake] = []);
    if (!lista.includes(kiekko)) lista.push(kiekko);
  }
  for (const lista of Object.values(tulos)) lista.sort((a, b) => a - b);
  return tulos;
}

// Compak-radan (tulossarake sarake, kohteita kiekkoa) poistetut kortin indekseinä (0-pohjaiset).
export function radanPoistetut(arvo, sarake, kohteita = 25) {
  return (jasennaPoistetut(arvo)[sarake] || []).filter((k) => k <= kohteita).map((k) => k - 1);
}

// Ryhmäkortin layoutin poistetut layoutin merkkijonon indekseinä: asemat järjestyksessä ([{ sarake, kohteita }]).
export function layoutinPoistetut(arvo, asemat) {
  const poistetut = jasennaPoistetut(arvo);
  const tulos = [];
  let alku = 0;
  for (const a of asemat || []) {
    for (const k of poistetut[a.sarake] || []) if (k <= a.kohteita) tulos.push(alku + k - 1);
    alku += a.kohteita;
  }
  return tulos;
}

// Kortin merkit, joissa poistetut kiekot ovat O. Vain aloitettu kortti (jossa on X tai O) muuttuu: ampumattoman
// ampujan kortti ei näytä aloitetulta. Palauttaa saman merkkijonon, jos mikään ei muutu.
export function taytaPoistetut(merkit, indeksit) {
  if (typeof merkit !== 'string' || !indeksit?.length || !/[XO]/.test(merkit)) return merkit;
  let tulos = merkit;
  for (const i of indeksit) {
    if (i >= 0 && i < tulos.length && tulos[i] !== 'O') tulos = tulos.slice(0, i) + 'O' + tulos.slice(i + 1);
  }
  return tulos;
}

// Indeksilistat samat (järjestyksestä riippumatta)?
export const samatPoistetut = (a, b) => {
  const x = [...(a || [])].sort((p, q) => p - q);
  const y = [...(b || [])].sort((p, q) => p - q);
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

// Poistuiko listalta kiekkoja (kilpailutoimisto palautti kiekon)? Silloin puhelin hakee kortit uudelleen.
export const poistoPeruttu = (vanhat, uudet) => (vanhat || []).some((i) => !(uudet || []).includes(i));

// Onko kiekko i auki (ampumatta eikä poistettu)?
export const onAuki = (merkit, i, indeksit) => merkit[i] === '-' && !(indeksit || []).includes(i);

// Ensimmäinen auki oleva kiekko välillä alku..loppu-1, tai -1.
export function ensimmainenAuki(merkit, alku, loppu, indeksit) {
  for (let i = alku; i < loppu; i++) if (onAuki(merkit, i, indeksit)) return i;
  return -1;
}

// Palautettu kiekko (kilpailutoimisto poisti kiekon listalta ja palautti korttien merkit): laitteen O indeksissä, joka ei
// ole enää poistettu, voi olla vanhentunut poiston nolla. merkit saa niihin taulukon merkin (vertailu), jos se ei ole O.
// indeksit = laitteen soveltamat poistot, joita taulukossa ei enää ole.
export function palautaTaulukosta(merkit, vertailu, indeksit) {
  if (typeof merkit !== 'string' || typeof vertailu !== 'string' || vertailu.length !== merkit.length || !indeksit?.length) return merkit;
  let tulos = merkit;
  for (const i of indeksit) {
    if (i >= 0 && i < tulos.length && tulos[i] === 'O' && vertailu[i] !== 'O') tulos = tulos.slice(0, i) + vertailu[i] + tulos.slice(i + 1);
  }
  return tulos;
}

// Kortti ilman omia merkintöjä (vain poistettujen nollat, esim. ensimmäinen merkintä peruttiin): poistetut tyhjiksi, jotta
// ampuja ei näytä aloittaneelta.
export function tyhjennaAloittamaton(merkit, indeksit) {
  if (typeof merkit !== 'string' || !indeksit?.length) return merkit;
  const omia = [...merkit].some((m, i) => m !== '-' && !indeksit.includes(i));
  if (omia) return merkit;
  return [...merkit].map((m, i) => (indeksit.includes(i) ? '-' : m)).join('');
}

// Indeksit, jotka ovat a:ssa mutta eivät b:ssä.
export const erotus = (a, b) => (a || []).filter((i) => !(b || []).includes(i));

// Kaksi indeksilistaa yhteen (järjestyksessä, ilman toistoja).
export const yhdistaIndeksit = (a, b) => [...new Set([...(a || []), ...(b || [])])].sort((x, y) => x - y);

// Laitteen lähettämä poistolista (tallennuksen runko): kokonaisluvut 0..kohteita-1, tai [] (vanha sovellus ei lähetä).
export const lueLaitteenPoistetut = (arvo, kohteita) => (Array.isArray(arvo)
  ? [...new Set(arvo.filter((i) => Number.isInteger(i) && i >= 0 && i < kohteita))].slice(0, kohteita)
  : []);
