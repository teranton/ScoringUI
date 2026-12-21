// Radat live (src/LiveRadat.jsx, src/LiveLayoutit.jsx): mobiilikirjauksen välilehdet api/kisa.js:n kautta 5 s välein,
// kun sivu on näkyvissä. CDN:n välimuisti (käynnissä olevan kisan mobiilivälilehdet 10 s, api/_lib/kisaValimuisti.js
// kaynnissaLive) pitää Google-haut vähäisinä katsojien määrästä riippumatta: katsojien haut osuvat CDN:ään.
// Esikatselussa (?preview=1) haku ohittaa välimuistit kuten kisasivu (piilotettu kisa näkyy järjestäjälle tuoreena).
import { useEffect, useState } from 'react';
import { haeKisaApista, kisaDataUrl } from './useKisaData';

const PAIVITYS_VALI_MS = 5 * 1000;

// nimet: haettavat välilehdet (sama taulukko pysyy samana, kun lista ei muutu). Palauttaa { data, virhe, haettu };
// data = { välilehden nimi: CSV }.
export default function useLiveData(sheetId, nimet) {
  const [tila, setTila] = useState({ avain: null, data: null, virhe: false, haettu: null });
  const avain = `${sheetId}|${nimet.join('|')}`;

  useEffect(() => {
    if (!sheetId || nimet.length === 0) return undefined;
    let peruttu = false;
    let ajastin = null;
    // Yksi haku kerrallaan: näkyviin palaaminen kesken haun ei aloita toista päivityskierrosta.
    let kesken = false;
    const hae = async () => {
      clearTimeout(ajastin);
      if (kesken) return;
      kesken = true;
      try {
        const res = await haeKisaApista(kisaDataUrl(sheetId, nimet));
        if (!res.ok) throw new Error(`Status ${res.status}`);
        const json = await res.json();
        // Puuttuvaksi kerrottu välilehti pidetään entisellään (palvelimen vanha välilehtilista, ks. sheetsData.js).
        if (!peruttu) {
          setTila((t) => ({
            avain,
            data: { ...(t.avain === avain ? t.data : {}), ...(json.csvByName || {}) },
            virhe: false,
            haettu: new Date()
          }));
        }
      } catch (error) {
        console.error('[LIVE] Radan haku epäonnistui:', error?.message);
        // Toisen radan vanhaa dataa ja hakuaikaa ei näytetä tämän radan tietoina.
        if (!peruttu) setTila((t) => (t.avain === avain ? { ...t, virhe: true } : { avain, data: null, virhe: true, haettu: null }));
      }
      kesken = false;
      clearTimeout(ajastin);
      if (!peruttu && document.visibilityState === 'visible') ajastin = setTimeout(hae, PAIVITYS_VALI_MS);
    };
    const nakyvyys = () => {
      if (document.visibilityState === 'visible') hae();
      else clearTimeout(ajastin);
    };
    hae();
    document.addEventListener('visibilitychange', nakyvyys);
    return () => {
      peruttu = true;
      clearTimeout(ajastin);
      document.removeEventListener('visibilitychange', nakyvyys);
    };
    // avain kattaa sheetId:n ja nimet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avain]);

  return tila.avain === avain ? tila : { data: null, virhe: false, haettu: null };
}
