// src/hallinta/data/varasto.js
// Valitsee tietovaraston: VITE_HALLINTA_DATA=api käyttää tietokannan API:a, muuten malli selaimessa.

import { luoMallivarasto } from './mallivarasto.js';
import { luoApiVarasto } from './apiVarasto.js';

let varasto = null;

export function haeVarasto() {
  if (!varasto) {
    const tila = String(import.meta.env?.VITE_HALLINTA_DATA || '').trim().toLowerCase();
    varasto = tila === 'api' ? luoApiVarasto() : luoMallivarasto({ viive: 120 });
  }
  return varasto;
}
