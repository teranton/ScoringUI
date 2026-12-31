// src/hallinta/nakymat/KutsunVastaanotto.jsx
// Kutsulinkki (#/kutsu/<kisa>/<sähköposti>) kirjautuneena: oikealla tilillä suoraan kilpailuun, väärällä tilillä
// ohje kirjautua ulos. Linkki ei anna oikeuksia; kilpailu aukeaa vain, jos tili on kilpailun jäsen.
import { useEffect } from 'react';
import { LogOut } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { kutsunTila } from '../logiikka/kutsu.js';
import { reitti } from '../reititys.js';
import { Paneeli, Viesti } from '../komponentit/Yhteiset.jsx';

export default function KutsunVastaanotto({ istunto, kutsu, onUlos }) {
  const tila = kutsunTila(istunto, kutsu);
  useEffect(() => {
    if (tila === 'oikea') window.location.replace(reitti('k', kutsu.kilpailuId));
  }, [tila, kutsu.kilpailuId]);
  if (tila !== 'vaara') return null;
  return (
    <div className="mx-auto max-w-md">
      <Paneeli otsikko="Kutsu toiselle tilille">
        <div className="space-y-3 text-sm">
          <Viesti tyyppi="varoitus">
            Kutsu on tilille <strong>{kutsu.sahkoposti}</strong>, mutta olet kirjautunut tilillä <strong>{istunto.sahkoposti}</strong>.
            Kilpailu aukeaa vain kutsutulla tilillä.
          </Viesti>
          <div className="flex flex-wrap gap-2">
            <Button onClick={onUlos}><LogOut className="h-4 w-4" aria-hidden /> Kirjaudu ulos ja vaihda tiliä</Button>
            <Button asChild variant="outline"><a href={reitti()}>Omat kilpailuni</a></Button>
          </div>
        </div>
      </Paneeli>
    </div>
  );
}
