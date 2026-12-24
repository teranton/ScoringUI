// src/hallinta/komponentit/VientiNappi.jsx
// Koko kilpailu Excel-tiedostona (logiikka/vienti.js). Kirjoitin ja välilehdet ladataan vasta painettaessa,
// joten hallinnan avautuminen ei hidastu.
import { FileSpreadsheet } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Viesti } from './Yhteiset.jsx';
import { useToiminto } from './apu.js';

export default function VientiNappi({ varasto, kisa, setKisa, istunto }) {
  const { kiireinen, virhe, aja } = useToiminto();
  const lataa = () => aja(async () => {
    const [{ kisanValilehdet, vientiTiedostonNimi }, { luoXlsx, XLSX_TYYPPI }] = await Promise.all([
      import('../logiikka/vienti.js'), import('../logiikka/xlsx.js')
    ]);
    // Tuore kopio palvelimelta (toinen järjestäjä voi olla muuttanut tietoja); yhteyden pettäessä viedään näkymän kopio.
    let tiedot = kisa;
    try {
      tiedot = await varasto.kilpailu(kisa.kilpailu.id);
      setKisa?.(tiedot);
    } catch { /* viedään se, mikä on näkyvissä */ }
    const tavut = await luoXlsx(kisanValilehdet(tiedot, { paakayttaja: !!istunto?.paakayttaja }));
    const osoite = URL.createObjectURL(new Blob([tavut], { type: XLSX_TYYPPI }));
    const a = document.createElement('a');
    a.href = osoite;
    a.download = vientiTiedostonNimi(tiedot.kilpailu);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(osoite), 10000);
  });
  return (
    <div>
      <Button size="sm" variant="outline" disabled={kiireinen} onClick={lataa}>
        <FileSpreadsheet className="h-4 w-4" aria-hidden /> {kiireinen ? 'Luodaan…' : 'Lataa Excel (.xlsx)'}
      </Button>
      <p className="mt-2 text-xs text-[hsl(var(--muted-foreground))]">
        Osallistujat, tulokset, joukkueet, aikataulu, radat ja asetukset yhtenä tiedostona. Avautuu Excelissä ja Google Sheetsissä.
      </p>
      <Viesti tyyppi="virhe" className="mt-2">{virhe}</Viesti>
    </div>
  );
}
