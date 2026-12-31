// src/hallinta/nakymat/Seurat.jsx
// Seurojen lyhenteet (korvaa ScoringLibin SEURALYHENTEET-välilehden ja SuomiSportData.js:n listan).
// Suomisport-tuonti lyhentää seuran nimen tämän listan mukaan. Lista on yhteinen kaikille kisoille, joten
// vain pääkäyttäjä muokkaa sitä; muut näkevät sen.
import { useEffect, useMemo, useState } from 'react';
import { Download, Plus, Save, Search } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { jasennaSeuralista } from '../logiikka/tuonti.js';
import { Kentta, Latautuu, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { kenttaLuokka, pieniKentta, thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';

export default function Seurat({ varasto, istunto }) {
  const [seurat, setSeurat] = useState(null);
  const [muutetut, setMuutetut] = useState({}); // nimi → uusi lyhenne
  const [haku, setHaku] = useState('');
  const [uusi, setUusi] = useState({ nimi: '', lyhenne: '' });
  const [liitetty, setLiitetty] = useState('');
  const [ilmoitus, setIlmoitus] = useState('');
  const { kiireinen, virhe, setVirhe, aja } = useToiminto();
  const muokkaa = !!istunto.paakayttaja;

  useEffect(() => {
    varasto.seurat().then(setSeurat).catch((e) => setVirhe(e.message));
  }, [varasto, setVirhe]);

  const tallenna = (rivit, viesti) => aja(async () => {
    if (!rivit.length) return;
    const lista = await varasto.tallennaSeurat(rivit);
    setSeurat(lista);
    setMuutetut({});
    setIlmoitus(viesti || `Tallennettu ${rivit.length} seuraa.`);
    return true;
  });

  const liitetyt = useMemo(() => (liitetty.trim() ? jasennaSeuralista(liitetty) : []), [liitetty]);
  const h = haku.trim().toLowerCase();
  const naytettavat = (seurat || []).filter((s) => !h || s.nimi.toLowerCase().includes(h) || s.lyhenne.toLowerCase().includes(h));
  const muutoksia = Object.keys(muutetut).length;

  const tuoValmis = async () => {
    const { SEURALUETTELO } = await import('../data/seuraluettelo.js');
    const olemassa = new Set((seurat || []).map((s) => s.nimi));
    const rivit = SEURALUETTELO.filter(([nimi]) => !olemassa.has(nimi)).map(([nimi, lyhenne]) => ({ nimi, lyhenne }));
    if (!rivit.length) { setIlmoitus('Kaikki ScoringLibin listan seurat ovat jo mukana.'); return; }
    await tallenna(rivit, `Lisätty ${rivit.length} seuraa ScoringLibin listasta. Olemassa olevia lyhenteitä ei muutettu.`);
  };

  return (
    <Sivu
      otsikko="Seurojen lyhenteet"
      kuvaus="Suomisport-tuonti lyhentää seuran nimen tämän listan mukaan (esim. Nokian Seudun Ampujat → NoSA). Lista on yhteinen kaikille kilpailuille."
      toiminnot={muokkaa ? (
        <>
          <Button variant="outline" disabled={kiireinen || !seurat} onClick={tuoValmis}><Download className="h-4 w-4" aria-hidden /> Tuo ScoringLibin lista</Button>
          <Button disabled={kiireinen || !muutoksia} onClick={() => tallenna(Object.entries(muutetut).map(([nimi, lyhenne]) => ({ nimi, lyhenne })))}>
            <Save className="h-4 w-4" aria-hidden /> Tallenna muutokset{muutoksia ? ` (${muutoksia})` : ''}
          </Button>
        </>
      ) : null}
    >
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      <Viesti tyyppi="ok">{ilmoitus}</Viesti>
      {!muokkaa ? <Viesti>Vain pääkäyttäjä voi muuttaa listaa.</Viesti> : null}
      {muokkaa ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Paneeli otsikko="Lisää seura">
            <form className="grid gap-3 sm:grid-cols-[1fr_9rem_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); tallenna([uusi]).then((ok) => ok && setUusi({ nimi: '', lyhenne: '' })); }}>
              <Kentta otsikko="Seuran nimi (kuten Suomisportissa)"><input className={kenttaLuokka} value={uusi.nimi} onChange={(e) => setUusi({ ...uusi, nimi: e.target.value })} required /></Kentta>
              <Kentta otsikko="Lyhenne"><input className={kenttaLuokka} value={uusi.lyhenne} onChange={(e) => setUusi({ ...uusi, lyhenne: e.target.value })} required /></Kentta>
              <Button type="submit" disabled={kiireinen}><Plus className="h-4 w-4" aria-hidden /> Lisää</Button>
            </form>
          </Paneeli>
          <Paneeli otsikko="Liitä lista">
            <div className="space-y-2">
              <textarea className={`${kenttaLuokka} h-24 font-mono text-xs`} placeholder={'Seuran nimi<TAB>Lyhenne\nNokian Seudun Ampujat\tNoSA'} value={liitetty} onChange={(e) => setLiitetty(e.target.value)} aria-label="Liitä seurat ja lyhenteet" />
              <div className="flex items-center justify-between gap-2 text-xs text-[hsl(var(--muted-foreground))]">
                <span>{liitetyt.length ? `${liitetyt.length} seuraa. Sama nimi korvaa lyhenteen.` : 'Kopioi kaksi saraketta taulukosta: nimi ja lyhenne.'}</span>
                <Button size="sm" disabled={kiireinen || !liitetyt.length} onClick={() => tallenna(liitetyt).then((ok) => ok && setLiitetty(''))}>Tallenna liitetyt</Button>
              </div>
            </div>
          </Paneeli>
        </div>
      ) : null}
      <Paneeli
        otsikko={seurat ? `Seurat (${seurat.length})` : 'Seurat'}
        toiminnot={(
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-[hsl(var(--muted-foreground))]" aria-hidden />
            <input className={`${pieniKentta} pl-8`} placeholder="Hae seuraa…" value={haku} onChange={(e) => setHaku(e.target.value)} aria-label="Hae seuraa" />
          </div>
        )}
      >
        {!seurat ? (virhe ? null : <Latautuu />) : !seurat.length ? (
          <p className="text-sm text-[hsl(var(--muted-foreground))]">Lista on tyhjä. {muokkaa ? 'Tuo ScoringLibin lista yläreunan napista.' : ''}</p>
        ) : (
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white"><tr><th className={thLuokka}>Seura</th><th className={thLuokka}>Lyhenne</th></tr></thead>
              <tbody>{naytettavat.map((s) => (
                <tr key={s.nimi} className="border-t border-[hsl(var(--border))]">
                  <td className={tdLuokka}>{s.nimi}</td>
                  <td className={tdLuokka}>
                    {muokkaa ? (
                      <input
                        aria-label={`Lyhenne: ${s.nimi}`}
                        className={`${pieniKentta} w-28 ${s.nimi in muutetut ? 'border-amber-500' : ''}`}
                        value={muutetut[s.nimi] ?? s.lyhenne}
                        onChange={(e) => {
                          const arvo = e.target.value;
                          setMuutetut((m) => {
                            const x = { ...m };
                            if (arvo === s.lyhenne) delete x[s.nimi]; else x[s.nimi] = arvo;
                            return x;
                          });
                        }}
                      />
                    ) : s.lyhenne}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Paneeli>
    </Sivu>
  );
}
