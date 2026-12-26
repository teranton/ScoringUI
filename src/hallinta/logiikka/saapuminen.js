// src/hallinta/logiikka/saapuminen.js
// Saapuminen kisapaikalle (ScoringLib Saapuminen.js): maksutavat ja kassan yhteenveto.

export const MAKSUTAVAT = [
  { avain: 'ENNAKKO', nimi: 'Maksettu ennakkoon' },
  { avain: 'KORTTI', nimi: 'Kortti' },
  { avain: 'KÄTEINEN', nimi: 'Käteinen' },
  { avain: 'MOBILEPAY', nimi: 'MobilePay' },
  { avain: 'LIIKUNTAETU', nimi: 'Liikuntaetu' },
  { avain: 'KUITTI', nimi: 'Kuitti (seuran kulut)' }
];

/**
 * Onko ampuja maksanut ennakkoon: MAKSU_KISAPAIKALLA = ENNAKKO ja ampuja tuli Suomisportista ilman
 * "Tarkista maksu" -huomiota. KAIKKI = jokainen maksaa paikalla.
 */
export function maksettuEnnakkoon(osallistuja, maksuKisapaikalla = 'ENNAKKO') {
  if (String(maksuKisapaikalla).toUpperCase() === 'KAIKKI') return false;
  return osallistuja.lahde === 'SUOMISPORT' && !osallistuja.maksuTarkistettava && !/tarkista maksu/i.test(osallistuja.huom || '');
}

/** Saapumisen tila näyttöön: 'ei' | 'maksamatta' | 'maksettu' | 'peruttu'. */
export function saapumisenTila(s) {
  if (!s) return 'ei';
  if (s.peruttu) return 'peruttu';
  if (!s.saapunut) return 'ei';
  return s.maksutapa ? 'maksettu' : 'maksamatta';
}

/** Kassan yhteenveto maksutavoittain; jaettu maksu lasketaan molemmille tavoille. */
export function kassa(saapumiset) {
  const summat = {};
  const lisaa = (tapa, summa) => {
    if (!tapa) return;
    const rivi = (summat[tapa] ||= { tapa, kpl: 0, summa: 0 });
    rivi.kpl++;
    rivi.summa += Number(summa) || 0;
  };
  for (const s of saapumiset) {
    if (!s.saapunut || s.peruttu) continue;
    lisaa(s.maksutapa, s.summa);
    lisaa(s.maksutapa2, s.summa2);
  }
  return MAKSUTAVAT.map((t) => summat[t.avain] || { tapa: t.avain, kpl: 0, summa: 0 });
}
