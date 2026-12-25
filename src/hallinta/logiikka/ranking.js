// src/hallinta/logiikka/ranking.js
// Rankingnäkymän (nakymat/Ranking.jsx) muokkausluonnos: kentät tekstinä kuten lomakkeessa, palvelin tarkistaa
// (src/tietokanta/ranking.js tarkistaRankingSyote).

export const tyhjaKisa = () => ({ koodi: '', nimi: '', laji: '', taso: '', sm_ryhma: false, kiekot: '', paiva: '', viitetulos: '', paikka: '', jarjestaja: '' });
const arvo = (v) => (v === null || v === undefined ? '' : String(v));

export function luonnosMallista(ranking) {
  return {
    kisat: (ranking?.kisat || []).map((k) => ({ ...tyhjaKisa(), ...Object.fromEntries(Object.entries(k).map(([a, v]) => [a, a === 'sm_ryhma' ? !!v : arvo(v)])) })),
    tulokset: (ranking?.tulokset || []).map((t) => ({ koodi: t.koodi, nimi: arvo(t.nimi), sarja: arvo(t.sarja), seura: arvo(t.seura), tulos: arvo(t.tulos) }))
  };
}

/** Liitetyt rivit (sarkain tai puolipiste): Nimi, Sarja, Seura, Tulos. Otsikkorivi ja rivit ilman tulosta ohitetaan. */
export function jasennaLiitetyt(teksti, koodi) {
  return String(teksti || '').split(/\r?\n/).map((r) => r.split(r.includes('\t') ? '\t' : ';').map((s) => s.trim()))
    .filter((s) => s[0] && /\d/.test(s[3] || '') && !/^nimi$/i.test(s[0]))
    .map(([nimi, sarja = '', seura = '', tulos = '']) => ({ koodi, nimi, sarja, seura, tulos: tulos.replace(',', '.') }));
}
