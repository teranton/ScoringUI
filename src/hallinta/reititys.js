// src/hallinta/reititys.js
// Hallinnan osoitteet ovat hash-muotoisia (#/k/<id>/<sivu>), joten Vercel ei tarvitse uudelleenohjauksia.
import { useEffect, useState } from 'react';

export function jasennaReitti(hash) {
  const osat = String(hash || '').replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  if (osat[0] === 'uusi') return { sivu: 'uusi', lahde: osat[1] || '' };
  if (osat[0] === 'seurat') return { sivu: 'seurat' };
  if (osat[0] === 'jarjestajat') return { sivu: 'jarjestajat' };
  if (osat[0] === 'ampujat') return { sivu: 'ampujat', haku: osat[1] || '' };
  if (osat[0] === 'kutsu' && osat[1]) return { sivu: 'kutsu', kilpailuId: osat[1], sahkoposti: osat[2] || '' };
  if (osat[0] === 'k' && osat[1]) return { sivu: 'kilpailu', kilpailuId: osat[1], osio: osat[2] || 'yleiskatsaus' };
  return { sivu: 'lista' };
}

export function reitti(...osat) {
  return `#/${osat.map((o) => encodeURIComponent(o)).join('/')}`;
}

export function siirry(...osat) {
  window.location.hash = reitti(...osat);
}

export function useReitti() {
  const [r, setR] = useState(() => jasennaReitti(window.location.hash));
  useEffect(() => {
    const kuuntele = () => setR(jasennaReitti(window.location.hash));
    window.addEventListener('hashchange', kuuntele);
    return () => window.removeEventListener('hashchange', kuuntele);
  }, []);
  return r;
}
