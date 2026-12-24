// src/hallinta/logiikka/muotoilu.js
// Näytön muotoilut, joita usea näkymä käyttää.

export const TILAT = {
  UPCOMING: { nimi: 'Tulossa', vari: 'sininen' },
  RUNNING: { nimi: 'Käynnissä', vari: 'vihrea' },
  PAUSED: { nimi: 'Tauolla', vari: 'keltainen' },
  FINISHED: { nimi: 'Päättynyt', vari: 'harmaa' }
};

/** 2027-05-15 → 15.5.2027 */
export function pvm(iso) {
  if (!iso) return '';
  const [v, k, p] = String(iso).slice(0, 10).split('-');
  return `${Number(p)}.${Number(k)}.${v}`;
}

/** ISO-aika → 15.5.2027 klo 9.05 (Suomen aikaan). */
export function aikaleima(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('fi-FI', { timeZone: 'Europe/Helsinki', day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
