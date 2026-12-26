// src/hallinta/nakymat/Ryhmat.jsx
// Arvonta ja ryhmät (korvaa "Compak arvonta" -valikon ja ryhmien muokkauksen taulukossa). Arvonta tehdään
// esikatseluna, ja vasta tallennus muuttaa numerot. Ryhmissä ampujan voi vaihtaa toisen kanssa napauttamalla
// kahta ampujaa: numerot ja ryhmät vaihtuvat keskenään.
import { useMemo, useState } from 'react';
import { Shuffle } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { arvoJarjestys, jaaRyhmiin, ryhmaKoko, seuraParit } from '../logiikka/arvonta.js';
import { Merkki, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { pieniKentta, useToiminto } from '../komponentit/apu.js';
import { cn } from '../../lib/utils';

export default function Ryhmat({ varasto, kisa, setKisa }) {
  const mukana = useMemo(() => kisa.osallistujat.filter((o) => !o.peruttu).sort((a, b) => (a.numero || 0) - (b.numero || 0)), [kisa.osallistujat]);
  const [koko, setKoko] = useState(() => ryhmaKoko(kisa.kilpailu.asetukset));
  const [esikatselu, setEsikatselu] = useState(null);
  const [valittu, setValittu] = useState(null);
  const [ok, setOk] = useState('');
  const { kiireinen, virhe, aja } = useToiminto();
  const eiTuomaroivat = String(kisa.kilpailu.asetukset['Ei tuomaroivat:'] || '').split(',').map((s) => s.trim()).filter(Boolean);

  const nykyinen = esikatselu || mukana;
  const ryhmitelty = useMemo(() => {
    const m = new Map();
    nykyinen.forEach((o, i) => {
      const r = esikatselu ? Math.floor(i / koko) + 1 : o.ryhma || 0;
      if (!m.has(r)) m.set(r, []);
      m.get(r).push(o);
    });
    return [...m].sort((a, b) => a[0] - b[0]);
  }, [nykyinen, esikatselu, koko]);
  const parit = new Set(seuraParit(nykyinen).flatMap((i) => [nykyinen[i].id, nykyinen[i - 1].id]));

  const arvo = () => {
    setOk('');
    setEsikatselu(arvoJarjestys(mukana, { eiTuomaroivat, siemen: Math.floor(Math.random() * 2 ** 31) }));
  };

  const tallennaJarjestys = (lista) => aja(async () => {
    const jarjestys = jaaRyhmiin(lista, koko).map(({ id, numero, ryhma }) => ({ id, numero, ryhma }));
    // Perutut saavat numerot listan loppuun, jotta numerot pysyvät yksikäsitteisinä.
    kisa.osallistujat.filter((o) => o.peruttu).forEach((o, i) => jarjestys.push({ id: o.id, numero: lista.length + i + 1, ryhma: null }));
    const osallistujat = await varasto.tallennaJarjestys(kisa.kilpailu.id, jarjestys);
    setKisa((x) => ({ ...x, osallistujat }));
    setEsikatselu(null);
    setOk('Numerot ja ryhmät tallennettu.');
  });

  const napauta = (o) => {
    if (!valittu) return setValittu(o.id);
    if (valittu === o.id) return setValittu(null);
    const lista = nykyinen.slice();
    const i = lista.findIndex((x) => x.id === valittu);
    const j = lista.findIndex((x) => x.id === o.id);
    setValittu(null);
    if (esikatselu) {
      [lista[i], lista[j]] = [lista[j], lista[i]];
      setEsikatselu(lista);
      return undefined;
    }
    // Tallennetuissa ryhmissä vaihdetaan vain näiden kahden numerot ja ryhmät: muiden numerot ja ryhmät pysyvät
    // (perutut tai aukot eivät siirrä ketään).
    const a = lista[i];
    const b = lista[j];
    aja(async () => {
      const osallistujat = await varasto.tallennaJarjestys(kisa.kilpailu.id, [
        { id: a.id, numero: b.numero, ryhma: b.ryhma ?? null },
        { id: b.id, numero: a.numero, ryhma: a.ryhma ?? null }
      ]);
      setKisa((x) => ({ ...x, osallistujat }));
      setOk(`${a.nimi} ja ${b.nimi} vaihtoivat paikkaa.`);
    });
    return undefined;
  };

  return (
    <Sivu otsikko="Arvonta ja ryhmät"
      kuvaus="Arvonta levittää ei-tuomaroivat sarjat tasaisesti ja erottaa saman seuran ampujat. Vaihda kahden ampujan paikat napauttamalla molempia."
      toiminnot={<>
        <label className="flex items-center gap-2 text-sm">Ryhmäkoko
          <select className={pieniKentta} value={koko} onChange={(e) => setKoko(Number(e.target.value))}>{[5, 6].map((k) => <option key={k} value={k}>{k}</option>)}</select>
        </label>
        <Button variant="outline" onClick={arvo} disabled={!mukana.length}><Shuffle className="h-4 w-4" aria-hidden /> {esikatselu ? 'Arvo uudelleen' : 'Arvo järjestys'}</Button>
        {esikatselu ? <Button onClick={() => tallennaJarjestys(esikatselu)} disabled={kiireinen}>Tallenna arvonta</Button> : null}
        {!esikatselu && mukana.some((o) => !o.ryhma) ? <Button onClick={() => tallennaJarjestys(mukana)} disabled={kiireinen}>Jaa ryhmiin nykyisessä järjestyksessä</Button> : null}
      </>}>
      {esikatselu ? <Viesti tyyppi="varoitus">Esikatselu: numerot eivät ole vielä muuttuneet. {eiTuomaroivat.length ? `Ei tuomaroivat: ${eiTuomaroivat.join(', ')}.` : 'Asetuksissa ei ole ei-tuomaroivia sarjoja.'}</Viesti> : null}
      {kisa.aikataulu.length && esikatselu ? <Viesti tyyppi="varoitus">Aikataulu on jo tehty: tee se uudelleen arvonnan jälkeen.</Viesti> : null}
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      <Viesti tyyppi="ok">{ok}</Viesti>
      {parit.size ? <Viesti tyyppi="tieto">Saman seuran ampujia peräkkäin: {parit.size / 2} paria (merkitty keltaisella).</Viesti> : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {ryhmitelty.map(([r, lista]) => (
          <Paneeli key={r} otsikko={r ? `Ryhmä ${r}` : 'Ei ryhmää'} toiminnot={<Merkki vari={lista.length === koko ? 'vihrea' : 'keltainen'}>{lista.length}/{koko}</Merkki>}>
            <ol className="space-y-1">
              {lista.map((o) => (
                <li key={o.id}>
                  <button type="button" onClick={() => napauta(o)} disabled={kiireinen}
                    className={cn('flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm',
                      valittu === o.id ? 'bg-[hsl(var(--primary))] text-white' : parit.has(o.id) ? 'bg-amber-50 hover:bg-amber-100' : 'hover:bg-[hsl(var(--muted))]')}>
                    <span className="w-6 text-right tabular-nums text-xs opacity-70">{esikatselu ? nykyinen.indexOf(o) + 1 : o.numero}</span>
                    <span className="flex-1 truncate">{o.nimi}</span>
                    <span className="text-xs opacity-70">{o.sarja} · {o.seura}</span>
                  </button>
                </li>
              ))}
            </ol>
          </Paneeli>
        ))}
      </div>
    </Sivu>
  );
}
