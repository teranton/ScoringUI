// src/hallinta/nakymat/Joukkueet.jsx
// Joukkueet (korvaa Joukkueet-välilehden 4 rivin lohkot): nimi, sarja ja kolme ampujaa järjestyksessä.
import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { JOUKKUEEN_KOKO, joukkueenTulos, joukkueidenVirheet } from '../logiikka/joukkueet.js';
import { tulosData } from '../logiikka/tulokset.js';
import { laskeTulokset } from '../../tietokanta/tuloslaskenta.js';
import { RistiriitaVirhe } from '../data/virheet.js';
import { Kentta, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { kenttaLuokka, thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';

function Lomake({ alku, osallistujat, onTallenna, onPeru, kiireinen }) {
  const [j, setJ] = useState(() => ({ ...alku, jasenet: Array.from({ length: JOUKKUEEN_KOKO }, (_, i) => alku.jasenet?.[i] || '') }));
  const seurat = [...new Set(osallistujat.map((o) => o.seura).filter(Boolean))].sort();
  const ehdota = (seura) => setJ((x) => ({ ...x, nimi: x.nimi || `${seura} 1`, jasenet: x.jasenet.map((m, i) => m || osallistujat.filter((o) => o.seura === seura)[i]?.id || '') }));
  return (
    <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(e) => { e.preventDefault(); onTallenna({ ...j, jasenet: j.jasenet.filter(Boolean) }); }}>
      <Kentta otsikko="Joukkueen nimi"><input className={kenttaLuokka} value={j.nimi} onChange={(e) => setJ({ ...j, nimi: e.target.value })} required /></Kentta>
      <Kentta otsikko="Sarja" ohje="Tyhjä = yksi joukkuesarja."><input className={kenttaLuokka} value={j.sarja || ''} onChange={(e) => setJ({ ...j, sarja: e.target.value })} /></Kentta>
      {!alku.id ? (
        <Kentta otsikko="Täytä seurasta" className="lg:col-span-2">
          <select className={kenttaLuokka} value="" onChange={(e) => e.target.value && ehdota(e.target.value)}>
            <option value="">Valitse seura…</option>{seurat.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Kentta>
      ) : <div className="lg:col-span-2" />}
      {j.jasenet.map((m, i) => (
        <Kentta key={i} otsikko={`Ampuja ${i + 1}`}>
          <select className={kenttaLuokka} value={String(m)} onChange={(e) => {
            // Valinnan arvo on tekstiä; tallennetaan osallistujan oma id (tietokannassa luku).
            const id = osallistujat.find((o) => String(o.id) === e.target.value)?.id ?? '';
            setJ({ ...j, jasenet: j.jasenet.map((x, k) => (k === i ? id : x)) });
          }}>
            <option value="">—</option>
            {osallistujat.map((o) => <option key={o.id} value={o.id}>{o.numero} {o.nimi} ({o.seura})</option>)}
          </select>
        </Kentta>
      ))}
      <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
        <Button type="submit" disabled={kiireinen}>Tallenna</Button>
        <Button type="button" variant="outline" onClick={onPeru}>Peruuta</Button>
      </div>
    </form>
  );
}

export default function Joukkueet({ varasto, kisa, setKisa }) {
  const [muokattava, setMuokattava] = useState(null);
  const { kiireinen, virhe, setVirhe, aja } = useToiminto();
  const mukana = kisa.osallistujat.filter((o) => !o.peruttu).sort((a, b) => a.nimi.localeCompare(b.nimi, 'fi'));
  const nimi = new Map(kisa.osallistujat.map((o) => [o.id, o]));
  const virheet = joukkueidenVirheet(kisa.joukkueet, kisa.osallistujat.filter((o) => !o.peruttu));
  // Ampujien tulokset samasta laskennasta kuin julkiset joukkuetulokset (tasoitus mukana, asetus TASOITUKSET).
  const yhteensa = useMemo(() => new Map(laskeTulokset(tulosData(kisa)).henkilot.map((r) => [r.id, r.tulos])), [kisa]);
  const jarjestetyt = kisa.joukkueet.slice().sort((a, b) => String(a.sarja || '').localeCompare(String(b.sarja || '')) || joukkueenTulos(b, yhteensa) - joukkueenTulos(a, yhteensa));

  const tallenna = (j) => aja(async () => {
    try {
      const joukkueet = await varasto.tallennaJoukkue(kisa.kilpailu.id, j);
      setKisa((x) => ({ ...x, joukkueet }));
      setMuokattava(null);
    } catch (e) {
      if (e instanceof RistiriitaVirhe && e.nykyinen) {
        setKisa((x) => ({ ...x, joukkueet: x.joukkueet.map((y) => (y.id === e.nykyinen.id ? e.nykyinen : y)) }));
        setMuokattava(e.nykyinen);
        setVirhe(`${e.message} Lomakkeella on nyt tallennettu versio.`);
        return;
      }
      throw e;
    }
  });
  const poista = (j) => aja(async () => {
    if (!window.confirm(`Poistetaanko joukkue ${j.nimi}?`)) return;
    const joukkueet = await varasto.poistaJoukkue(kisa.kilpailu.id, j.id);
    setKisa((x) => ({ ...x, joukkueet }));
  });

  return (
    <Sivu otsikko="Joukkueet" kuvaus={`Joukkueessa on ${JOUKKUEEN_KOKO} ampujaa. Tulos on jäsenten tulosten summa.`}
      toiminnot={<Button onClick={() => setMuokattava({ nimi: '', sarja: '', jasenet: [] })}><Plus className="h-4 w-4" aria-hidden /> Uusi joukkue</Button>}>
      {!kisa.kilpailu.joukkuekisa ? <Viesti tyyppi="varoitus">Kilpailua ei ole merkitty joukkuekilpailuksi (Asetukset), joten joukkueet eivät näy yleisölle.</Viesti> : null}
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      {muokattava ? (
        <Paneeli otsikko={muokattava.id ? `Muokkaa: ${muokattava.nimi}` : 'Uusi joukkue'}>
          <Lomake key={`${muokattava.id || 'uusi'}-${muokattava.versio || 0}`} alku={muokattava} osallistujat={mukana} onTallenna={tallenna} onPeru={() => setMuokattava(null)} kiireinen={kiireinen} />
        </Paneeli>
      ) : null}
      <Paneeli>
        {!kisa.joukkueet.length ? <p className="text-sm text-[hsl(var(--muted-foreground))]">Ei joukkueita.</p> : (
          <table className="w-full text-sm">
            <thead><tr>{['Sarja', 'Joukkue', 'Ampujat', 'Tulos', ''].map((h) => <th key={h} className={thLuokka}>{h}</th>)}</tr></thead>
            <tbody>{jarjestetyt.map((j) => (
              <tr key={j.id} className="border-t border-[hsl(var(--border))] align-top">
                <td className={tdLuokka}>{j.sarja}</td>
                <td className={tdLuokka}><button type="button" className="font-medium hover:underline" onClick={() => setMuokattava(j)}>{j.nimi}</button>
                  {virheet[j.id]?.map((v) => <span key={v} className="block text-xs text-rose-600">{v}</span>)}</td>
                <td className={tdLuokka}>{j.jasenet.filter(Boolean).map((m) => <span key={m} className="block">{nimi.get(m)?.nimi || '(poistettu)'} <span className="tabular-nums text-[hsl(var(--muted-foreground))]">{yhteensa.get(m) || 0}</span></span>)}</td>
                <td className={`${tdLuokka} text-right font-semibold tabular-nums`}>{joukkueenTulos(j, yhteensa)}</td>
                <td className={tdLuokka}><Button size="icon" variant="ghost" aria-label={`Poista ${j.nimi}`} onClick={() => poista(j)}><Trash2 className="h-4 w-4" /></Button></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Paneeli>
    </Sivu>
  );
}
