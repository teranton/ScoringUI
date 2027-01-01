// Kirjauksen äänet (Web Audio): osuma ja nolla kuulostavat selvästi erilaisilta, jotta kirjaaja tietää
// merkinnän katsomatta näyttöä. Ääniä ei ladata tiedostoina; ne syntetisoidaan napautuksen hetkellä.
// Selain sallii äänen vasta käyttäjän napautuksesta, joten konteksti luodaan ensimmäisellä äänellä.
let konteksti = null;

function kontekstiKayttoon() {
  const Luokka = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
  if (!Luokka) return null;
  if (!konteksti) konteksti = new Luokka();
  if (konteksti.state === 'suspended') konteksti.resume();
  return konteksti;
}

// Äänet: [taajuus Hz, alku s, kesto s, lopputaajuus Hz (valinnainen liuku)] samalla aaltomuodolla.
// voimakkuus: huippu 0–1 (pehmeämmät äänet hiljempaa, ettei kuulosta säröltä).
const AANET = {
  // Osuma on yleisin merkintä, joten ääni on lyhyt ja neutraali (pehmeä keskitaajuus); nolla erottuu matalana.
  osuma: { aalto: 'sine', voimakkuus: 0.6, savelet: [[620, 0, 0.06]] },
  peru: { aalto: 'triangle', voimakkuus: 0.8, savelet: [[660, 0, 0.08], [440, 0.1, 0.12]] },
  korjaus: { aalto: 'triangle', voimakkuus: 0.8, savelet: [[523, 0, 0.08], [784, 0.1, 0.12]] },
  // Ulkoisen napin painallus, jota ei kirjattu (valikko auki, korjaustila): kirjaaja kuulee sen katsomatta näyttöä.
  hylatty: { aalto: 'sawtooth', voimakkuus: 0.5, savelet: [[180, 0, 0.12], [180, 0.18, 0.12]] },
  // Ammuttu asema odottaa hyväksyntää: lyhyt OSUMA-painallus muistuttaa, että pitkä painallus hyväksyy.
  vahvista: { aalto: 'square', voimakkuus: 0.6, savelet: [[880, 0, 0.07], [1100, 0.1, 0.07], [1320, 0.2, 0.07]] },
  // Ulkoinen nappi siirsi seuraavalle asemalle tai layoutille.
  siirto: { aalto: 'triangle', voimakkuus: 0.8, savelet: [[784, 0, 0.08], [784, 0.12, 0.08]] },
  // Pitkä painallus on kestänyt tarpeeksi: nappi voidaan vapauttaa (useNapit).
  pitka: { aalto: 'square', voimakkuus: 0.7, savelet: [[1568, 0, 0.18]] }
};

// Nollan äänivaihtoehdot (valitaan laitteella). nolla laskee; nolla2 (tuplan molemmat ohi, toinen) nousee.
export const NOLLA_AANET = {
  kaksisavel: {
    nimi: 'Kaksisävel',
    nolla: { aalto: 'triangle', voimakkuus: 0.9, savelet: [[392, 0, 0.14], [262, 0.16, 0.2]] },
    nolla2: { aalto: 'triangle', voimakkuus: 0.9, savelet: [[262, 0, 0.14], [392, 0.16, 0.2]] }
  },
  pehmea: {
    nimi: 'Pehmeä summeri',
    nolla: { aalto: 'square', voimakkuus: 0.35, savelet: [[320, 0, 0.28, 200]] },
    nolla2: { aalto: 'square', voimakkuus: 0.35, savelet: [[200, 0, 0.28, 320]] }
  },
  kopautus: {
    nimi: 'Kaksi kopausta',
    nolla: { aalto: 'sine', voimakkuus: 1, savelet: [[240, 0, 0.13], [170, 0.17, 0.16]] },
    nolla2: { aalto: 'sine', voimakkuus: 1, savelet: [[170, 0, 0.13], [240, 0.17, 0.16]] }
  }
};
export const OLETUS_NOLLA_AANI = 'kaksisavel';

// Puhutut huudot kuten tuomari huutaa: yksittäisen nolla "ohi", tuplan toisen kiekon jälkeen "ohi-osuma",
// "osuma-ohi" tai "ohi-ohi" (molemmat osumat: osuman ääni). Tuplan ensimmäinen kiekko saa lyhyen osuman äänen,
// koska huuto tulee vasta parin jälkeen. Tiedostot ovat public/kirjaus-aanet/ (palvelutyöntekijä tallentaa ne, joten
// ne toimivat ilman verkkoa); ne voi korvata omilla äänityksillä samoilla nimillä.
export const PUHE = 'puhe';
export const HUUDOT = ['ohi', 'ohi-osuma', 'osuma-ohi', 'ohi-ohi'];
export const huudonPolku = (huuto) => `/kirjaus-aanet/${huuto}.mp3`;

// Mikä soitetaan merkinnästä: { huuto } tai { aani } (soita-funktion nimi).
// tupla: kiekko on tuplan ensimmäinen ('eka') tai toinen ('toka'), muuten null; eka: parin ensimmäisen kiekon merkki.
export function huutoMerkinnasta(merkki, tupla = null, eka = null) {
  if (tupla === 'eka') return { aani: 'osuma' };
  if (tupla === 'toka') {
    const ekaOhi = eka === 'O';
    const tokaOhi = merkki === 'O';
    if (ekaOhi && tokaOhi) return { huuto: 'ohi-ohi' };
    if (ekaOhi) return { huuto: 'ohi-osuma' };
    if (tokaOhi) return { huuto: 'osuma-ohi' };
    return { aani: 'osuma' };
  }
  return merkki === 'O' ? { huuto: 'ohi' } : { aani: 'osuma' };
}

// Kiekon paikka tuplassa, kun osa (alku..loppu) on pelkkiä tuplia: 'eka', 'toka' tai null (yksittäinen).
// Jos parin toinen kiekko on poistettu kaikilta (poistetut: kortin indeksit), jäljelle jäänyt on yksittäinen.
export function tuplanKiekko(alku, loppu, i, tuplia, poistetut = []) {
  if (!tuplia || i < alku || i >= loppu) return null;
  const eka = (i - alku) % 2 === 0;
  if ((poistetut || []).includes(eka ? i + 1 : i - 1)) return null;
  return eka ? 'eka' : 'toka';
}

// Ryhmäpuhelimen huutovalinta on laitteen oma (ei layoutin tilassa), jotta se säilyy layoutin vaihtuessa.
const PUHE_AVAIN = 'kirjaus-huudot';
export function luePuhe() {
  try { return globalThis.localStorage?.getItem(PUHE_AVAIN) === '1'; } catch { return false; }
}
export function tallennaPuhe(paalla) {
  try { globalThis.localStorage?.setItem(PUHE_AVAIN, paalla ? '1' : '0'); } catch { /* yksityinen tila */ }
}

const puskurit = new Map();
let soiva = null;

// Lataa huudot muistiin (kun puhe valitaan tai sovellus avataan puhe valittuna), jotta ensimmäinen huuto ei viivästy.
export function lataaHuudot() {
  const ctx = kontekstiKayttoon();
  if (!ctx || typeof fetch !== 'function') return;
  for (const huuto of HUUDOT) {
    if (puskurit.has(huuto)) continue;
    const lupaus = fetch(huudonPolku(huuto))
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(res.status))))
      .then((data) => ctx.decodeAudioData(data))
      .catch(() => {
        puskurit.delete(huuto);
        return null;
      });
    puskurit.set(huuto, lupaus);
  }
}

// Soittaa huudon; jos tiedostoa ei saada (ei vielä ladattu eikä verkkoa), soitetaan nollan ääni.
export async function puhu(huuto, varaAani = OLETUS_NOLLA_AANI) {
  const ctx = kontekstiKayttoon();
  if (!ctx) return;
  if (!puskurit.has(huuto)) lataaHuudot();
  const puskuri = await puskurit.get(huuto);
  if (!puskuri) {
    soita(huuto === 'ohi-ohi' ? 'nolla2' : 'nolla', varaAani);
    return;
  }
  // Uusi huuto katkaisee edellisen, ettei nopea linja puhu päällekkäin.
  try { soiva?.stop(); } catch { /* jo loppunut */ }
  const lahde = ctx.createBufferSource();
  lahde.buffer = puskuri;
  lahde.connect(ctx.destination);
  lahde.start();
  soiva = lahde;
}

// Merkinnän ääni: puhe valittuna huuto, muuten nykyiset äänet (tuplan molemmat ohi: nouseva nolla2).
export function soitaMerkinta(merkki, nollaAani, tupla = null, eka = null) {
  if (nollaAani === PUHE) {
    const { huuto, aani } = huutoMerkinnasta(merkki, tupla, eka);
    if (huuto) puhu(huuto);
    else soita(aani);
    return;
  }
  const molemmatOhi = merkki === 'O' && tupla === 'toka' && eka === 'O';
  soita(merkki === 'X' ? 'osuma' : molemmatOhi ? 'nolla2' : 'nolla', nollaAani);
}

export function soita(nimi, nollaAani = OLETUS_NOLLA_AANI) {
  // Puhe valittuna muut nollat (häiriö yli rajan, varoitus) soitetaan oletusäänellä.
  const vaihtoehto = NOLLA_AANET[nollaAani] || NOLLA_AANET[OLETUS_NOLLA_AANI];
  const aani = AANET[nimi] || vaihtoehto[nimi];
  const ctx = aani && kontekstiKayttoon();
  if (!ctx) return;
  const nyt = ctx.currentTime;
  for (const [taajuus, alku, kesto, loppuTaajuus] of aani.savelet) {
    const oskillaattori = ctx.createOscillator();
    const voimakkuus = ctx.createGain();
    oskillaattori.type = aani.aalto;
    oskillaattori.frequency.setValueAtTime(taajuus, nyt + alku);
    if (loppuTaajuus) oskillaattori.frequency.exponentialRampToValueAtTime(loppuTaajuus, nyt + alku + kesto);
    // Nopea nousu ja lasku, ettei ääni naksahda.
    voimakkuus.gain.setValueAtTime(0.0001, nyt + alku);
    voimakkuus.gain.exponentialRampToValueAtTime(aani.voimakkuus, nyt + alku + 0.005);
    voimakkuus.gain.exponentialRampToValueAtTime(0.0001, nyt + alku + kesto);
    oskillaattori.connect(voimakkuus).connect(ctx.destination);
    oskillaattori.start(nyt + alku);
    oskillaattori.stop(nyt + alku + kesto + 0.02);
  }
}
