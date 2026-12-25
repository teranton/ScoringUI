// src/hallinta/logiikka/ranking.js
// Rankingnäkymän (nakymat/Ranking.jsx) muokkausluonnos: kentät tekstinä kuten lomakkeessa, palvelin tarkistaa
// (src/tietokanta/ranking.js tarkistaRankingSyote). Tulos viittaa kisaan luonnoksen pysyvällä avaimella (_avain), joten
// kisan koodin muokkaus ei irrota eikä yhdistä tuloksia.

let laskuri = 0;
export const uusiAvain = () => `k${Date.now().toString(36)}${(laskuri++).toString(36)}`;
export const tyhjaKisa = () => ({ _avain: uusiAvain(), koodi: '', nimi: '', laji: '', taso: '', sm_ryhma: false, kiekot: '', paiva: '', viitetulos: '', paikka: '', jarjestaja: '' });
const arvo = (v) => (v === null || v === undefined ? '' : String(v));

export function luonnosMallista(ranking) {
  const kisat = (ranking?.kisat || []).map((k) => ({
    ...tyhjaKisa(), ...Object.fromEntries(Object.entries(k).map(([a, v]) => [a, a === 'sm_ryhma' ? !!v : arvo(v)]))
  }));
  const avaimet = new Map(kisat.map((k) => [k.koodi, k._avain]));
  return {
    kisat,
    tulokset: (ranking?.tulokset || []).filter((t) => avaimet.has(t.koodi))
      .map((t) => ({ kisa: avaimet.get(t.koodi), nimi: arvo(t.nimi), sarja: arvo(t.sarja), seura: arvo(t.seura), tulos: arvo(t.tulos) }))
  };
}

/** Luonnos API:n muotoon: tulokset kisansa nykyisellä koodilla, järjestys = rivi. */
export function luonnosApiksi(luonnos) {
  const koodit = new Map(luonnos.kisat.map((k) => [k._avain, k.koodi]));
  return {
    kisat: luonnos.kisat.map((k, i) => {
      const kisa = { ...k, jarjestys: i };
      delete kisa._avain;
      return kisa;
    }),
    tulokset: luonnos.tulokset.map(({ kisa, ...t }, i) => ({ ...t, koodi: koodit.get(kisa) ?? '', rivi: i + 1 }))
  };
}

/** Liitetyt rivit (sarkain tai puolipiste): Nimi, Sarja, Seura, Tulos. Otsikkorivi ja rivit ilman tulosta ohitetaan. */
export function jasennaLiitetyt(teksti, kisa) {
  return String(teksti || '').split(/\r?\n/).map((r) => r.split(r.includes('\t') ? '\t' : ';').map((s) => s.trim()))
    .filter((s) => s[0] && /\d/.test(s[3] || '') && !/^nimi$/i.test(s[0]))
    .map(([nimi, sarja = '', seura = '', tulos = '']) => ({ kisa, nimi, sarja, seura, tulos: tulos.replace(',', '.') }));
}
