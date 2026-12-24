// src/hallinta/nakymat/Osallistujat.jsx
// Osallistujat (korvaa OSALLISTUJAT+TULOKSET-välilehden nimisarakkeet, Suomisport Import -tuonnin,
// "Siirrä ilmoittautuneet pääsivulle" -toiminnon ja nimien siistimisen). Peruttu ampuja jää listalle
// merkittynä (PERUTTU), jotta numerot ja tulokset säilyvät; ampujan ilman tuloksia voi poistaa.
import { useMemo, useRef, useState } from 'react';
import { Download, Plus, Search, Trash2, Wand2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { sarjatAsetuksista } from '../logiikka/asetukset.js';
import { siistiNimi, nimienMuoto } from '../logiikka/nimet.js';
import { jasennaIlmoittautumiset } from '../logiikka/tuonti.js';
import { aikaleima } from '../logiikka/muotoilu.js';
import { RistiriitaVirhe } from '../data/virheet.js';
import { Kentta, Merkki, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { kenttaLuokka, pieniKentta, thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';

const TYHJA = { nimi: '', sarja: '', seura: '', sporttiId: '', huom: '', tuomari: false };

function Muokkaus({ alku, sarjat, onTallenna, onPeru, kiireinen }) {
  const [o, setO] = useState(alku);
  const aseta = (k) => (e) => setO((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  return (
    <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6" onSubmit={(e) => { e.preventDefault(); onTallenna(o); }}>
      <Kentta otsikko="Nimi" className="lg:col-span-2" ohje="Sukunimi Etunimi, kuten Suomisportissa.">
        <input className={kenttaLuokka} value={o.nimi} onChange={aseta('nimi')} required autoFocus />
      </Kentta>
      <Kentta otsikko="Sarja">
        <input className={kenttaLuokka} value={o.sarja} onChange={aseta('sarja')} list="hallinta-sarjat" required />
      </Kentta>
      <Kentta otsikko="Seura"><input className={kenttaLuokka} value={o.seura} onChange={aseta('seura')} /></Kentta>
      <Kentta otsikko="Sportti-ID"><input className={kenttaLuokka} value={o.sporttiId || ''} onChange={aseta('sporttiId')} inputMode="numeric" /></Kentta>
      <Kentta otsikko="Huomio"><input className={kenttaLuokka} value={o.huom || ''} onChange={aseta('huom')} /></Kentta>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!o.tuomari} onChange={aseta('tuomari')} /> Tuomarikortti</label>
      <div className="flex gap-2 lg:col-span-5">
        <Button type="submit" disabled={kiireinen}>Tallenna</Button>
        <Button type="button" variant="outline" onClick={onPeru}>Peruuta</Button>
      </div>
      <datalist id="hallinta-sarjat">{sarjat.map((s) => <option key={s} value={s} />)}</datalist>
    </form>
  );
}

function Tuonti({ varasto, kisa, setKisa }) {
  const [teksti, setTeksti] = useState('');
  const tiedosto = useRef(null);
  const { kiireinen, virhe, aja } = useToiminto();
  const [ok, setOk] = useState('');
  const tulos = useMemo(() => (teksti.trim()
    ? jasennaIlmoittautumiset(teksti, { tuodutIdt: new Set(kisa.osallistujat.map((o) => o.sporttiId).filter(Boolean)), seuraLyhenteet: kisa.seuraLyhenteet || {} })
    : null), [teksti, kisa.osallistujat, kisa.seuraLyhenteet]);

  const lue = async (e) => {
    const f = e.target.files?.[0];
    if (f) setTeksti(await f.text());
  };

  const tuo = () => aja(async () => {
    const uudet = await varasto.lisaaOsallistujat(kisa.kilpailu.id, tulos.rivit.map((r) => ({ ...r, lahde: 'SUOMISPORT' })));
    setKisa((x) => ({ ...x, osallistujat: [...x.osallistujat, ...uudet] }));
    setOk(`${uudet.length} osallistujaa tuotu.`);
    setTeksti('');
  });

  return (
    <Paneeli otsikko="Tuo Suomisportista">
      <p className="mb-2 text-sm text-[hsl(var(--muted-foreground))]">
        Avaa Suomisportin osallistujalista Excelissä, valitse kaikki ja liitä tähän, tai valitse CSV-tiedosto.
        Jo tuodut Sportti-ID:t ohitetaan, joten listan voi tuoda uudelleen jälki-ilmoittautumisten jälkeen.
      </p>
      <textarea className={`${kenttaLuokka} h-28 font-mono text-xs`} value={teksti} onChange={(e) => setTeksti(e.target.value)} placeholder="Sportti-ID	Sukunimi	Etunimi	Sarja	Liikkujan organisaatio …" aria-label="Liitetty osallistujalista" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input ref={tiedosto} type="file" accept=".csv,.tsv,.txt" className="hidden" onChange={lue} />
        <Button variant="outline" size="sm" onClick={() => tiedosto.current?.click()}>Valitse CSV-tiedosto</Button>
        {tulos?.puuttuvat.length ? <Viesti tyyppi="virhe">Sarakkeet puuttuvat: {tulos.puuttuvat.join(', ')}.</Viesti> : null}
        {tulos && !tulos.puuttuvat.length ? (
          <>
            <span className="text-sm">{tulos.rivit.length} uutta{tulos.ohitetut ? `, ${tulos.ohitetut} jo tuotu` : ''}</span>
            <Button size="sm" onClick={tuo} disabled={kiireinen || !tulos.rivit.length}><Download className="h-4 w-4" aria-hidden /> Tuo {tulos.rivit.length}</Button>
          </>
        ) : null}
      </div>
      {tulos?.rivit.length ? (
        <div className="mt-3 max-h-56 overflow-auto rounded border border-[hsl(var(--border))]">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white"><tr>{['Nimi', 'Sarja', 'Seura', 'Sportti-ID', 'Huomio'].map((h) => <th key={h} className={thLuokka}>{h}</th>)}</tr></thead>
            <tbody>{tulos.rivit.map((r, i) => (
              <tr key={i} className="border-t border-[hsl(var(--border))]"><td className={tdLuokka}>{r.nimi}</td><td className={tdLuokka}>{r.sarja}</td><td className={tdLuokka}>{r.seura}</td><td className={tdLuokka}>{r.sporttiId}</td><td className={tdLuokka}>{r.huom}</td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : null}
      <Viesti tyyppi="virhe" className="mt-2">{virhe}</Viesti>
      <Viesti tyyppi="ok" className="mt-2">{ok}</Viesti>
    </Paneeli>
  );
}

function Ilmoittautumiset({ varasto, kisa, setKisa }) {
  const { kiireinen, virhe, aja } = useToiminto();
  const odottavat = kisa.ilmoittautumiset.filter((i) => !i.siirretty);
  const siirrettavat = odottavat.filter((i) => !i.varasija);
  if (!kisa.ilmoittautumiset.length) return null;
  const siirra = (idt) => aja(async () => {
    const { lisatyt, ilmoittautumiset } = await varasto.siirraIlmoittautuneet(kisa.kilpailu.id, idt);
    setKisa((x) => ({ ...x, osallistujat: [...x.osallistujat, ...lisatyt], ilmoittautumiset }));
  });
  const vaihdaVarasija = (ilm) => aja(async () => {
    const uusi = await varasto.paivitaIlmoittautuminen(kisa.kilpailu.id, { id: ilm.id, varasija: !ilm.varasija });
    setKisa((x) => ({ ...x, ilmoittautumiset: x.ilmoittautumiset.map((i) => (i.id === uusi.id ? uusi : i)) }));
  });
  return (
    <Paneeli otsikko={`Ilmoittautumiset lomakkeelta (${odottavat.length} siirtämättä)`}
      toiminnot={siirrettavat.length ? <Button size="sm" disabled={kiireinen} onClick={() => siirra(siirrettavat.map((i) => i.id))}>Siirrä {siirrettavat.length} osallistujiin</Button> : null}>
      {odottavat.length ? (
        <table className="w-full text-sm">
          <thead><tr>{['Aika', 'Nimi', 'Sarja', 'Seura', 'Tila', ''].map((h) => <th key={h} className={thLuokka}>{h}</th>)}</tr></thead>
          <tbody>{odottavat.map((i) => (
            <tr key={i.id} className="border-t border-[hsl(var(--border))]">
              <td className={tdLuokka}>{aikaleima(i.aika)}</td><td className={tdLuokka}>{i.nimi}</td><td className={tdLuokka}>{i.sarja}</td><td className={tdLuokka}>{i.seura}</td>
              <td className={tdLuokka}>{i.varasija ? <Merkki vari="keltainen">Varasija</Merkki> : <Merkki vari="sininen">Odottaa</Merkki>}</td>
              <td className={`${tdLuokka} text-right`}>
                <Button size="sm" variant="ghost" disabled={kiireinen} onClick={() => vaihdaVarasija(i)}>{i.varasija ? 'Anna paikka' : 'Varasijalle'}</Button>
                {!i.varasija ? <Button size="sm" variant="outline" disabled={kiireinen} onClick={() => siirra([i.id])}>Siirrä</Button> : null}
              </td>
            </tr>
          ))}</tbody>
        </table>
      ) : <p className="text-sm text-[hsl(var(--muted-foreground))]">Kaikki ilmoittautumiset on siirretty.</p>}
      <Viesti tyyppi="virhe" className="mt-2">{virhe}</Viesti>
    </Paneeli>
  );
}

export default function Osallistujat({ varasto, kisa, setKisa }) {
  const [haku, setHaku] = useState('');
  const [muokattava, setMuokattava] = useState(null);
  const [valitut, setValitut] = useState(() => new Set());
  const [nakyma, setNakyma] = useState('lista');
  const { kiireinen, virhe, setVirhe, aja } = useToiminto();
  const sarjat = useMemo(() => [...new Set([...sarjatAsetuksista(kisa.kilpailu.asetukset), ...kisa.osallistujat.map((o) => o.sarja).filter(Boolean)])], [kisa]);
  const tuloksia = useMemo(() => new Set(Object.keys(kisa.tulokset).map((k) => k.split(':')[0])), [kisa.tulokset]);
  const h = haku.trim().toLowerCase();
  const naytettavat = kisa.osallistujat.filter((o) => !h || [o.nimi, o.sarja, o.seura, o.sporttiId, String(o.numero)].some((x) => String(x || '').toLowerCase().includes(h)));
  const mukana = kisa.osallistujat.filter((o) => !o.peruttu);

  const korvaa = (uusi) => setKisa((x) => ({ ...x, osallistujat: x.osallistujat.map((o) => (o.id === uusi.id ? uusi : o)) }));

  const tallenna = (o) => aja(async () => {
    try {
      if (o.id) korvaa(await varasto.paivitaOsallistuja(kisa.kilpailu.id, o));
      else {
        const [uusi] = await varasto.lisaaOsallistujat(kisa.kilpailu.id, [{ ...o, lahde: 'KASIN' }]);
        setKisa((x) => ({ ...x, osallistujat: [...x.osallistujat, uusi] }));
      }
      setMuokattava(null);
    } catch (e) {
      if (e instanceof RistiriitaVirhe && e.nykyinen) {
        korvaa(e.nykyinen);
        setVirhe(`${e.message} Lomakkeella on nyt tallennetut tiedot; tee muutos uudelleen.`);
        setMuokattava(e.nykyinen);
        return;
      }
      throw e;
    }
  });

  const vaihdaPeruttu = (o) => aja(async () => korvaa(await varasto.paivitaOsallistuja(kisa.kilpailu.id, { id: o.id, versio: o.versio, peruttu: !o.peruttu })));
  const poista = (o) => aja(async () => {
    if (!window.confirm(`Poistetaanko ${o.nimi}?`)) return;
    await varasto.poistaOsallistuja(kisa.kilpailu.id, o.id);
    setKisa((x) => ({ ...x, osallistujat: x.osallistujat.filter((y) => y.id !== o.id) }));
  });
  const siistiValitut = () => aja(async () => {
    const lista = kisa.osallistujat.filter((o) => valitut.has(o.id));
    const muoto = nimienMuoto(lista.map((o) => o.nimi));
    for (const o of lista) {
      // Nimet pidetään muodossa Sukunimi Etunimi (Suomisport ja julkiset näkymät).
      const fl = siistiNimi(o.nimi, muoto);
      const osat = fl.split(' ');
      const uusi = osat.length > 1 ? `${osat.at(-1)} ${osat.slice(0, -1).join(' ')}` : fl;
      if (uusi !== o.nimi) korvaa(await varasto.paivitaOsallistuja(kisa.kilpailu.id, { id: o.id, versio: o.versio, nimi: uusi }));
    }
    setValitut(new Set());
  });

  const valitse = (id) => setValitut((x) => { const y = new Set(x); if (y.has(id)) y.delete(id); else y.add(id); return y; });

  return (
    <Sivu otsikko="Osallistujat" kuvaus={`${mukana.length} osallistujaa${kisa.osallistujat.length > mukana.length ? `, ${kisa.osallistujat.length - mukana.length} perunut` : ''}.`}
      toiminnot={<>
        <Button variant={nakyma === 'tuonti' ? 'default' : 'outline'} onClick={() => setNakyma(nakyma === 'tuonti' ? 'lista' : 'tuonti')}><Download className="h-4 w-4" aria-hidden /> Tuo Suomisportista</Button>
        <Button onClick={() => setMuokattava({ ...TYHJA })}><Plus className="h-4 w-4" aria-hidden /> Lisää</Button>
      </>}>
      {nakyma === 'tuonti' ? <Tuonti varasto={varasto} kisa={kisa} setKisa={setKisa} /> : null}
      <Ilmoittautumiset varasto={varasto} kisa={kisa} setKisa={setKisa} />
      {muokattava ? (
        <Paneeli otsikko={muokattava.id ? `Muokkaa: ${muokattava.nimi}` : 'Uusi osallistuja'}>
          <Muokkaus key={`${muokattava.id || 'uusi'}-${muokattava.versio || 0}`} alku={muokattava} sarjat={sarjat} onTallenna={tallenna} onPeru={() => setMuokattava(null)} kiireinen={kiireinen} />
        </Paneeli>
      ) : null}
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      <Paneeli>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <label className="relative">
            <Search className="pointer-events-none absolute left-2 top-2 h-4 w-4 text-slate-400" aria-hidden />
            <input className={`${pieniKentta} pl-8`} placeholder="Hae nimellä, sarjalla, seuralla…" value={haku} onChange={(e) => setHaku(e.target.value)} aria-label="Hae osallistujaa" />
          </label>
          {valitut.size ? <Button size="sm" variant="outline" disabled={kiireinen} onClick={siistiValitut}><Wand2 className="h-4 w-4" aria-hidden /> Siisti {valitut.size} nimeä</Button> : null}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr>
              <th className={thLuokka}><span className="sr-only">Valitse</span></th>
              {['Nro', 'Nimi', 'Sarja', 'Seura', 'Ryhmä', 'Sportti-ID', 'Huomio', ''].map((x) => <th key={x} className={thLuokka}>{x}</th>)}
            </tr></thead>
            <tbody>
              {naytettavat.map((o) => (
                <tr key={o.id} className={`border-t border-[hsl(var(--border))] ${o.peruttu ? 'text-slate-400 line-through' : ''}`}>
                  <td className={tdLuokka}><input type="checkbox" aria-label={`Valitse ${o.nimi}`} checked={valitut.has(o.id)} onChange={() => valitse(o.id)} /></td>
                  <td className={tdLuokka}>{o.numero}</td>
                  <td className={tdLuokka}><button type="button" className="text-left font-medium hover:underline" onClick={() => setMuokattava(o)}>{o.nimi}</button>
                    {o.tuomari ? <span className="ml-1 text-xs text-sky-700" title="Tuomarikortti">T</span> : null}</td>
                  <td className={tdLuokka}>{o.sarja}</td>
                  <td className={tdLuokka}>{o.seura}</td>
                  <td className={tdLuokka}>{o.ryhma || ''}</td>
                  <td className={tdLuokka}>{o.sporttiId}</td>
                  <td className={tdLuokka}>{o.huom ? <Merkki vari={/maksu/i.test(o.huom) ? 'keltainen' : 'harmaa'}>{o.huom}</Merkki> : null}</td>
                  <td className={`${tdLuokka} whitespace-nowrap text-right no-underline`}>
                    <Button size="sm" variant="ghost" disabled={kiireinen} onClick={() => vaihdaPeruttu(o)}>{o.peruttu ? 'Palauta' : 'Peru'}</Button>
                    {!tuloksia.has(o.id) ? <Button size="icon" variant="ghost" aria-label={`Poista ${o.nimi}`} disabled={kiireinen} onClick={() => poista(o)}><Trash2 className="h-4 w-4" /></Button> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Paneeli>
    </Sivu>
  );
}
