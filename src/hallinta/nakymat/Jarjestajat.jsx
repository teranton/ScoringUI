// src/hallinta/nakymat/Jarjestajat.jsx
// Pääkäyttäjän sivu: kuka saa luoda omia kilpailuja. Hyväksytty järjestäjä on luomiensa kisojen omistaja eikä saa
// tämän luvan kautta mitään oikeutta muiden kisoihin. Luvan peruminen ei vie jo luotuja kisoja.
import { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Kentta, Latautuu, Merkki, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { kenttaLuokka, thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';
import { aikaleima } from '../logiikka/muotoilu.js';
import { reitti } from '../reititys.js';

export default function Jarjestajat({ varasto, istunto }) {
  const [lista, setLista] = useState(null);
  const [uusi, setUusi] = useState('');
  const { kiireinen, virhe, setVirhe, aja } = useToiminto();

  useEffect(() => {
    if (istunto.paakayttaja) varasto.jarjestajat().then(setLista).catch((e) => setVirhe(e.message));
  }, [varasto, istunto, setVirhe]);

  const aseta = (sahkoposti, luontioikeus) => aja(async () => {
    if (!luontioikeus && !window.confirm(`Perutaanko käyttäjän ${sahkoposti} lupa luoda kilpailuja? Jo luodut kilpailut jäävät hänelle.`)) return;
    await varasto.tallennaJarjestaja(sahkoposti, luontioikeus);
    setLista(await varasto.jarjestajat());
    setUusi('');
  });

  if (!istunto.paakayttaja) return <Viesti tyyppi="virhe">Vain pääkäyttäjä hyväksyy järjestäjiä.</Viesti>;
  return (
    <Sivu
      otsikko="Järjestäjät"
      kuvaus="Hyväksytty järjestäjä voi luoda omia kilpailuja ja on niiden omistaja. Muiden kilpailuihin hän ei saa oikeuksia."
      toiminnot={<Button asChild variant="outline"><a href={reitti()}>← Kilpailut</a></Button>}
    >
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      <Paneeli otsikko="Hyväksy järjestäjä">
        <form className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); aseta(uusi, true); }}>
          <Kentta otsikko="Google-tilin sähköposti" ohje="Hän kirjautuu hallintaan tällä tilillä ja näkee Uusi kilpailu -napin.">
            <input className={kenttaLuokka} type="email" value={uusi} onChange={(e) => setUusi(e.target.value)} required />
          </Kentta>
          <Button type="submit" disabled={kiireinen}><UserPlus className="h-4 w-4" aria-hidden /> Hyväksy</Button>
        </form>
      </Paneeli>
      <Paneeli otsikko="Saa luoda kilpailuja">
        {!lista ? <Latautuu /> : (
          <table className="w-full text-sm">
            <thead><tr><th className={thLuokka}>Sähköposti</th><th className={thLuokka}>Omistaa</th><th className={thLuokka}>Kirjautunut</th><th /></tr></thead>
            <tbody>{lista.map((j) => (
              <tr key={j.sahkoposti} className="border-t border-[hsl(var(--border))]">
                <td className={tdLuokka}>
                  {j.sahkoposti}{j.nimi ? <span className="text-[hsl(var(--muted-foreground))]"> · {j.nimi}</span> : null}
                  {j.paakayttaja ? <> <Merkki vari="keltainen">Pääkäyttäjä</Merkki></> : null}
                </td>
                <td className={tdLuokka}>{j.omistaja} kisaa</td>
                <td className={tdLuokka}>{j.kirjautunut ? aikaleima(j.kirjautunut) : 'ei vielä'}</td>
                <td className={`${tdLuokka} text-right`}>
                  {j.paakayttaja && !j.luontioikeus ? null : j.luontioikeus
                    ? <Button size="sm" variant="ghost" disabled={kiireinen} onClick={() => aseta(j.sahkoposti, false)}>Peru lupa</Button>
                    : <Button size="sm" variant="outline" disabled={kiireinen} onClick={() => aseta(j.sahkoposti, true)}>Hyväksy</Button>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Paneeli>
    </Sivu>
  );
}
