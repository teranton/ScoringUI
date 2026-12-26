// src/hallinta/nakymat/Kayttajat.jsx
// Käyttöoikeudet (korvaa taulukon jakamisen Drivessa). Järjestäjä lisätään Google-tilin sähköpostilla;
// hän näkee kilpailun, kun kirjautuu samalla tilillä. Kutsulinkki (logiikka/kutsu.js) vain ohjaa kirjautumaan oikealla
// tilillä: edelleen lähetetty linkki ei anna kenellekään muulle pääsyä.
import { useState } from 'react';
import { Copy, Trash2, UserPlus } from 'lucide-react';
import { kutsuLinkki, kutsuTeksti } from '../logiikka/kutsu.js';
import { Button } from '../../components/ui/button';
import { ROOLIT } from '../logiikka/oikeudet.js';
import { Kentta, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { kenttaLuokka, pieniKentta, thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';

export default function Kayttajat({ varasto, kisa, setKisa, istunto }) {
  const [uusi, setUusi] = useState({ sahkoposti: '', rooli: 'toimisto' });
  const [kutsu, setKutsu] = useState(null); // { sahkoposti, teksti, kopioitu }
  const { kiireinen, virhe, aja } = useToiminto();
  const naytaKutsu = async ({ sahkoposti, rooli }) => {
    const s = String(sahkoposti).trim().toLowerCase();
    const linkki = kutsuLinkki(`${window.location.origin}${window.location.pathname}`, kisa.kilpailu.id, s);
    const teksti = kutsuTeksti({ kisaNimi: kisa.kilpailu.nimi, rooli, sahkoposti: s, linkki });
    let kopioitu = false;
    try {
      await navigator.clipboard.writeText(teksti);
      kopioitu = true;
    } catch { /* leikepöytä ei käytössä: teksti näkyy alla kopioitavaksi */ }
    setKutsu({ sahkoposti: s, teksti, kopioitu });
  };
  const tallenna = (jasen, { uusiJasen = false } = {}) => aja(async () => {
    const jasenet = await varasto.tallennaJasen(kisa.kilpailu.id, jasen);
    setKisa((x) => ({ ...x, jasenet }));
    setUusi({ sahkoposti: '', rooli: 'toimisto' });
    if (uusiJasen) await naytaKutsu(jasen);
  });
  const poista = (s) => aja(async () => {
    if (!window.confirm(`Poistetaanko ${s} kilpailun järjestäjistä?`)) return;
    const jasenet = await varasto.poistaJasen(kisa.kilpailu.id, s);
    setKisa((x) => ({ ...x, jasenet }));
  });
  return (
    <Sivu otsikko="Käyttöoikeudet" kuvaus="Kuka voi muokata kilpailua. Yleisö näkee tulokset kirjautumatta.">
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      <Paneeli otsikko="Lisää järjestäjä">
        <form className="grid gap-3 sm:grid-cols-[1fr_14rem_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); tallenna(uusi, { uusiJasen: true }); }}>
          <Kentta otsikko="Google-tilin sähköposti"><input className={kenttaLuokka} type="email" value={uusi.sahkoposti} onChange={(e) => setUusi({ ...uusi, sahkoposti: e.target.value })} required /></Kentta>
          <Kentta otsikko="Rooli">
            <select className={kenttaLuokka} value={uusi.rooli} onChange={(e) => setUusi({ ...uusi, rooli: e.target.value })}>
              {Object.entries(ROOLIT).map(([k, r]) => <option key={k} value={k}>{r.nimi}</option>)}
            </select>
          </Kentta>
          <Button type="submit" disabled={kiireinen}><UserPlus className="h-4 w-4" aria-hidden /> Lisää</Button>
        </form>
        <ul className="mt-3 space-y-1 text-xs text-[hsl(var(--muted-foreground))]">
          {Object.values(ROOLIT).map((r) => <li key={r.nimi}><strong>{r.nimi}:</strong> {r.kuvaus}</li>)}
        </ul>
      </Paneeli>
      {kutsu ? (
        <Paneeli otsikko={`Kutsu: ${kutsu.sahkoposti}`}>
          <p className="mb-2 text-sm">
            {kutsu.kopioitu ? 'Kutsu on kopioitu leikepöydälle. ' : ''}Lähetä se kutsutulle sähköpostilla tai viestillä.
            Linkki avaa kilpailun vain, kun hän kirjautuu Google-tilillä {kutsu.sahkoposti}.
          </p>
          <textarea aria-label="Kutsun teksti" readOnly className={`${kenttaLuokka} h-40 font-mono text-xs`} value={kutsu.teksti} onFocus={(e) => e.target.select()} />
        </Paneeli>
      ) : null}
      <Paneeli otsikko="Järjestäjät">
        <table className="w-full text-sm">
          <thead><tr><th className={thLuokka}>Sähköposti</th><th className={thLuokka}>Rooli</th><th className={thLuokka}>Kirjautunut</th><th /></tr></thead>
          <tbody>{kisa.jasenet.map((j) => (
            <tr key={j.sahkoposti} className="border-t border-[hsl(var(--border))]">
              <td className={tdLuokka}>{j.sahkoposti}{j.sahkoposti === istunto.sahkoposti ? ' (sinä)' : ''}</td>
              <td className={tdLuokka}>
                <select aria-label={`Rooli: ${j.sahkoposti}`} className={pieniKentta} value={j.rooli} disabled={kiireinen} onChange={(e) => tallenna({ sahkoposti: j.sahkoposti, rooli: e.target.value })}>
                  {Object.entries(ROOLIT).map(([k, r]) => <option key={k} value={k}>{r.nimi}</option>)}
                </select>
              </td>
              <td className={tdLuokka}>{j.kirjautunut ? 'Kyllä' : 'Ei vielä'}</td>
              <td className={`${tdLuokka} whitespace-nowrap text-right`}>
                <Button size="icon" variant="ghost" aria-label={`Kopioi kutsu: ${j.sahkoposti}`} title="Kopioi kutsu" disabled={kiireinen} onClick={() => naytaKutsu(j)}><Copy className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" aria-label={`Poista ${j.sahkoposti}`} disabled={kiireinen} onClick={() => poista(j.sahkoposti)}><Trash2 className="h-4 w-4" /></Button>
              </td>
            </tr>
          ))}</tbody>
        </table>
      </Paneeli>
    </Sivu>
  );
}
