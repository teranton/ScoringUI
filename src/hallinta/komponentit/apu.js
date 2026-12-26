// src/hallinta/komponentit/apu.js
// Näkymien yhteiset tyyliluokat ja asynkronisen toiminnon koukku.
import { useCallback, useState } from 'react';

export const kenttaLuokka = 'w-full rounded-md border border-[hsl(var(--border))] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[hsl(var(--ring))] disabled:bg-[hsl(var(--muted))]';
export const pieniKentta = 'rounded border border-[hsl(var(--border))] bg-white px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-[hsl(var(--ring))]';
export const thLuokka = 'px-2 py-2 text-left text-xs font-semibold uppercase tracking-wide text-[hsl(var(--muted-foreground))]';
export const tdLuokka = 'px-2 py-1.5 align-middle';

/** Asynkroninen toiminto: kiireinen-tila ja virheteksti. `aja(fn)` palauttaa fn:n tuloksen tai undefined virheessä. */
export function useToiminto() {
  const [kiireinen, setKiireinen] = useState(false);
  const [virhe, setVirhe] = useState('');
  const aja = useCallback(async (fn) => {
    setKiireinen(true);
    setVirhe('');
    try {
      return await fn();
    } catch (e) {
      setVirhe(e?.message || String(e));
      return undefined;
    } finally {
      setKiireinen(false);
    }
  }, []);
  return { kiireinen, virhe, setVirhe, aja };
}
