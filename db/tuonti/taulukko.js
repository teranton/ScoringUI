// Välilehtien yhteiset apufunktiot: otsikkorivin haku, sarakkeet nimen mukaan, luvut suomalaisessa muodossa.
// Rivit ovat Sheets API:n values-taulukoita (FORMATTED_VALUE, kuten api/kisa.js), rivin lopun tyhjät solut puuttuvat.
import { normalisoiOtsikko } from '../../src/utils/henkiloTulokset.js';

export { normalisoiOtsikko };

// Solun teksti ilman nollaleveää välilyöntiä (aloitustuomarin merkki) ja ylimääräisiä välejä.
export function siisti(arvo) {
  return String(arvo ?? '').replace(/\u200B/g, '').replace(/\s+/g, ' ').trim();
}

// Kokonaisluku ('25', '25,0', ' 7 ') tai null. Desimaali (keskiarvo) ei ole tulos.
export function kokonaisluku(arvo) {
  const teksti = siisti(arvo).replace(',', '.');
  if (!/^-?\d+(\.0+)?$/.test(teksti)) return null;
  return Number.parseInt(teksti, 10);
}

// Välilehti nimen mukaan kuten api/_lib/sheetsData.js: kirjainkoko ja reunavälit ohitetaan.
export function etsiValilehti(valilehdet, ...nimet) {
  const avaimet = Object.keys(valilehdet || {});
  for (const nimi of nimet) {
    const loydetty = avaimet.find((a) => (nimi instanceof RegExp ? nimi.test(a.trim()) : a.trim().toLowerCase() === nimi.toLowerCase()));
    if (loydetty) return { nimi: loydetty, rivit: valilehdet[loydetty] || [] };
  }
  return null;
}

// Otsikkorivi: ensimmäinen rivi (enintään haku rivistä), jolla on nimisarake ja asemasarake "1".
// Vanhoissa taulukoissa otsikko on rivillä 1, 2 tai 3 (rivi 1 tyhjä tai "Ohjeita").
export function etsiTulosOtsikko(rivit, haku = 8) {
  for (let i = 0; i < Math.min(haku, rivit.length); i++) {
    const rivi = rivit[i] || [];
    const normalisoitu = rivi.map(normalisoiOtsikko);
    const nimi = normalisoitu.findIndex((o) => o === 'NIMI' || o === 'NAME' || o === 'AMPUJA' || o === 'OSALLISTUJA');
    const asema1 = rivi.findIndex((o) => siisti(o) === '1');
    if (nimi !== -1 && asema1 !== -1) return { indeksi: i, otsikot: rivi.map(siisti), normalisoitu };
  }
  return null;
}

// Ensimmäinen sarake, jonka normalisoitu otsikko täyttää jonkin ehdon (ehdot tärkeysjärjestyksessä).
export function sarake(normalisoitu, ...ehdot) {
  for (const ehto of ehdot) {
    const i = normalisoitu.findIndex((o) => (typeof ehto === 'string' ? o === ehto : ehto(o)));
    if (i !== -1) return i;
  }
  return -1;
}

// Asemasarakkeet: peräkkäiset otsikot 1, 2, 3 … ensimmäisestä "1":stä alkaen. Palauttaa [{ nro, indeksi }].
const EI_ASEMA = /^(MA|TI|KE|TO|PE|LA|SU|SA)\.?$|^(RATKO|SIJA|FINAALI|KESKIARVO|MAANANTAI|TIISTAI|KESKIVIIKKO|TORSTAI|PERJANTAI|LAUANTAI|SUNNUNTAI|PÄIVÄ|PAIVA|SEURA|SARJA|NIMI|HUOM|TUOMARI|MAKSU|RYHMÄ|RYHMA|NRO)/i;

// datarivit: otsikon alla olevat rivit; nimetty sarake on asema vain, jos sen täytetyistä soluista valtaosa on lukuja.
export function asemaSarakkeet(otsikot, datarivit = null) {
  const alku = otsikot.findIndex((o) => o === '1');
  if (alku === -1) return [];
  const sarakkeet = [];
  for (let i = alku; i < otsikot.length; i++) {
    if (otsikot[i] !== String(sarakkeet.length + 1)) break;
    sarakkeet.push({ nro: sarakkeet.length + 1, indeksi: i });
  }
  // Kevät Comppi 2025: numeroiden jälkeen layoutit on nimetty (1 2 3 4 Ou Li Lu Ra TULOS YHT.). Nimetyt sarakkeet ovat
  // asemia vain, jos niitä seuraa heti yhteistulos ja yksikään ei ole tyhjä tai tunnettu muu sarake.
  const loppu = sarakkeet.length ? sarakkeet[sarakkeet.length - 1].indeksi + 1 : alku;
  const yht = otsikot.findIndex((o, i) => i >= loppu && /^(TULOS|YHT|TOTAL)/i.test(String(o ?? '').trim()));
  const nimetyt = yht === -1 ? [] : otsikot.slice(loppu, yht);
  if (nimetyt.length && nimetyt.length <= 24
    && nimetyt.every((o, k) => /^[\p{L}][\p{L}\d .-]{0,15}$/u.test(String(o ?? '').trim())
      && !EI_ASEMA.test(String(o).trim()) && lukuja(datarivit, loppu + k))) {
    nimetyt.forEach((_, k) => sarakkeet.push({ nro: sarakkeet.length + 1, indeksi: loppu + k }));
  }
  return sarakkeet;
}

function lukuja(datarivit, i) {
  if (!datarivit) return true;
  const taytetyt = datarivit.map((r) => String(r?.[i] ?? '').trim()).filter(Boolean);
  return taytetyt.length > 0 && taytetyt.filter((t) => /^\d+$/.test(t)).length >= taytetyt.length * 0.8;
}

// Nimiavain vertailuun: pienet kirjaimet, välit yhdeksi, sanajärjestys ohitetaan (Sukunimi Etunimi = Etunimi Sukunimi),
// kuten ScoringLibin SAAPUMISET.
export function nimiAvain(nimi) {
  return siisti(nimi).toLowerCase().normalize('NFC').split(' ').filter(Boolean).sort().join(' ');
}
