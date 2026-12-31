// src/hallinta/logiikka/nimet.js
// Nimien siistiminen (ScoringLib NameUtils.js): isot alkukirjaimet myös väliviivan jälkeen ja järjestys
// "Etunimi Sukunimi". Taulukossa toiminto vaati solujen valinnan; täällä se tehdään valituille riveille.

export function isoAlkukirjain(teksti) {
  if (!teksti) return '';
  return String(teksti).toLowerCase().replace(/(^|[\s-])\S/g, (m) => m.toUpperCase());
}

/** Päättelee, ovatko nimet muodossa "SUKUNIMI Etunimi" (LF) vai "Etunimi Sukunimi" (FL). */
export function nimienMuoto(nimet) {
  let pisteet = 0;
  let maara = 0;
  for (const raaka of nimet) {
    const nimi = String(raaka || '').trim();
    if (!nimi) continue;
    if (++maara > 10) break;
    if (nimi.includes(',')) {
      pisteet += 2;
      continue;
    }
    const eka = nimi.split(/\s+/)[0];
    if (eka === eka.toUpperCase() && /[A-ZÅÄÖ]/.test(eka)) pisteet++;
  }
  return maara > 0 && pisteet / Math.min(maara, 10) >= 0.5 ? 'LF' : 'FL';
}

export function siistiNimi(raaka, muoto = 'FL') {
  if (!raaka) return '';
  const osat = String(raaka).replace(',', ' ').trim().split(/\s+/);
  if (osat.length < 2) return isoAlkukirjain(raaka.trim());
  let etu;
  let suku;
  if (muoto === 'LF') {
    suku = osat.shift();
    etu = osat.join(' ');
  } else {
    suku = osat.pop();
    etu = osat.join(' ');
  }
  return `${isoAlkukirjain(etu)} ${isoAlkukirjain(suku)}`;
}

/** Nimien vertailuavain: kirjainkoko, välit ja sanajärjestys eivät vaikuta (kuten SAAPUMISET-välilehdellä). */
export function nimiAvain(nimi) {
  return String(nimi || '').toLowerCase().normalize('NFC').split(/[\s,]+/).filter(Boolean).sort().join(' ');
}
