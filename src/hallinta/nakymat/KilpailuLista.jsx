// src/hallinta/nakymat/KilpailuLista.jsx
import { useEffect, useState } from 'react';
import { Plus, Shield, UserCog, UserSearch } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { KILPAILUTYYPIT } from '../logiikka/kilpailuTyypit.js';
import { ROOLIT } from '../logiikka/oikeudet.js';
import { reitti } from '../reititys.js';
import { TILAT, pvm } from '../logiikka/muotoilu.js';
import { Latautuu, Merkki, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';

export default function KilpailuLista({ varasto, istunto }) {
  const [kisat, setKisat] = useState(null);
  const [virhe, setVirhe] = useState('');
  useEffect(() => {
    varasto.kilpailut().then(setKisat).catch((e) => setVirhe(e.message));
  }, [varasto]);
  const vuosittain = new Map();
  for (const k of kisat || []) {
    const v = String(k.alku || '').slice(0, 4) || 'Ei päivää';
    if (!vuosittain.has(v)) vuosittain.set(v, []);
    vuosittain.get(v).push(k);
  }
  return (
    <Sivu
      otsikko="Kilpailut"
      kuvaus="Kilpailut, joissa olet järjestäjänä."
      toiminnot={(
        <>
          {istunto?.paakayttaja || (kisat || []).some((k) => ['omistaja', 'toimisto'].includes(k.rooli))
            ? <Button asChild variant="outline"><a href={reitti('ampujat')}><UserSearch className="h-4 w-4" aria-hidden /> Ampujat</a></Button> : null}
          <Button asChild variant="outline"><a href={reitti('seurat')}><Shield className="h-4 w-4" aria-hidden /> Seurojen lyhenteet</a></Button>
          {istunto?.paakayttaja ? <Button asChild variant="outline"><a href={reitti('jarjestajat')}><UserCog className="h-4 w-4" aria-hidden /> Järjestäjät</a></Button> : null}
          {istunto?.saaLuoda ? <Button asChild><a href={reitti('uusi')}><Plus className="h-4 w-4" aria-hidden /> Uusi kilpailu</a></Button> : null}
        </>
      )}
    >
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      {!kisat && !virhe ? <Latautuu /> : null}
      {kisat && !kisat.length ? <Viesti>{istunto?.saaLuoda ? 'Sinulla ei ole vielä kilpailuja. Luo uusi tai pyydä omistajaa lisäämään sinut.'
        : 'Sinulla ei ole kilpailuja. Pyydä kilpailun omistajaa lisäämään sinut, tai pääkäyttäjää hyväksymään sinut luomaan omia kilpailuja.'}</Viesti> : null}
      {[...vuosittain].map(([vuosi, lista]) => (
        <div key={vuosi} className="space-y-2">
          <h2 className="text-sm font-semibold text-[hsl(var(--muted-foreground))]">{vuosi}</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {lista.map((k) => {
              const tila = TILAT[k.asetukset?.KILPAILUNSTATUS || k.tila] || null;
              return (
                <li key={k.id}>
                  <a href={reitti('k', k.id)} className="block rounded-xl border border-[hsl(var(--border))] bg-white p-4 shadow-sm hover:border-[hsl(var(--primary))]">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold">{k.nimi}</p>
                      {tila ? <Merkki vari={tila.vari}>{tila.nimi}</Merkki> : null}
                    </div>
                    <p className="mt-1 text-sm text-[hsl(var(--muted-foreground))]">
                      {pvm(k.alku)}{k.loppu && k.loppu !== k.alku ? `–${pvm(k.loppu)}` : ''} · {k.paikka || 'paikka puuttuu'}
                    </p>
                    <p className="mt-2 flex flex-wrap gap-2 text-xs">
                      <Merkki>{KILPAILUTYYPIT[k.tyyppi]?.nimi || k.tyyppi}</Merkki>
                      {Number.isFinite(k.osallistujia) ? <Merkki>{k.osallistujia} osallistujaa</Merkki> : null}
                      {k.rooli ? <Merkki>{ROOLIT[k.rooli]?.nimi || k.rooli}</Merkki> : null}
                      {k.piilotettu ? <Merkki vari="keltainen">Piilotettu</Merkki> : null}
                      {k.testi ? <Merkki vari="oranssi">Testi</Merkki> : null}
                    </p>
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </Sivu>
  );
}
