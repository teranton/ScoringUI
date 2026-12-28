// src/hallinta/nakymat/Tulossyotto.jsx
// Tulossyöttö paperikorteilta (korvaa tulosten kirjoittamisen OSALLISTUJAT+TULOKSET-välilehdelle).
// Näppäimistöllä: numero ja Enter siirtää alas samaan asemaan, nuolet liikkuvat. Jokainen tulos menee ensin
// selaimen jonoon (data/tulosjono.js) ja lähtee erissä, joten katkos ei hukkaa tuloksia. Jos joku muu muutti
// saman tuloksen, näkymä kysyy kumpi jää.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CloudOff, RefreshCw, Save } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { luoTulosjono } from '../data/tulosjono.js';
import { yhteistulos } from '../logiikka/tulokset.js';
import { aikataulunJarjestys, linjanRadat } from '../logiikka/aikataulu.js';
import { Merkki, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { pieniKentta, thLuokka, tdLuokka } from '../komponentit/apu.js';
import { cn } from '../../lib/utils';

const LAHETYSVIIVE = 800;

export default function Tulossyotto({ varasto, kisa, setKisa, lataa }) {
  const id = kisa.kilpailu.id;
  const jono = useMemo(() => luoTulosjono(id, { varasto }), [id, varasto]);
  const [odottavat, setOdottavat] = useState(() => jono.odottavat());
  const [tila, setTila] = useState({ verkkovirhe: false, viimeksi: null });
  const [ristiriidat, setRistiriidat] = useState([]);
  const [virheet, setVirheet] = useState([]);
  const [luonnokset, setLuonnokset] = useState({}); // solu → kirjoitettu teksti, jota ei vielä hyväksytty
  const [ryhma, setRyhma] = useState('');
  const [asema, setAsema] = useState('');
  // Järjestys: null = oletus (valitun aseman rata tai ensimmäinen linjan rata), '' = ampujanumero, muuten radan numero:
  // rivit radan aikataulun (kortin) järjestyksessä, myös käsin vaihdetut paikat.
  const [valittuJarjestys, setJarjestys] = useState(null);
  const ajastin = useRef(null);

  const mukana = useMemo(() => kisa.osallistujat.filter((o) => !o.peruttu).sort((a, b) => (a.numero || 0) - (b.numero || 0)), [kisa.osallistujat]);
  const ryhmat = useMemo(() => [...new Set(mukana.map((o) => o.ryhma).filter(Boolean))].sort((a, b) => a - b), [mukana]);
  const radat = useMemo(() => linjanRadat(kisa.aikataulu), [kisa.aikataulu]);
  const asemanRata = kisa.asemat.find((x) => String(x.nro) === asema)?.layoutNro;
  const jarjestys = valittuJarjestys ?? (radat.includes(asemanRata) ? String(asemanRata) : radat.length ? String(radat[0]) : '');
  const jarjestetyt = useMemo(() => (jarjestys ? aikataulunJarjestys(mukana, kisa.aikataulu, Number(jarjestys)) : mukana), [mukana, kisa.aikataulu, jarjestys]);
  const rivit = jarjestetyt.filter((o) => !ryhma || String(o.ryhma) === ryhma);
  const sarakkeet = kisa.asemat.filter((a) => !asema || String(a.nro) === asema);
  const layoutNimi = new Map(kisa.layoutit.map((l) => [l.nro, l.nimi]));
  const jonossa = useMemo(() => new Map(odottavat.map((m) => [`${m.osallistujaId}:${m.asemaNro}`, m])), [odottavat]);

  const laheta = useCallback(async () => {
    clearTimeout(ajastin.current);
    const t = await jono.laheta();
    if (t.tallennetut.length) {
      setKisa((x) => {
        const tulokset = { ...x.tulokset };
        for (const m of t.tallennetut) {
          const solu = `${m.osallistujaId}:${m.asemaNro}`;
          if (m.osumat === null) delete tulokset[solu];
          else tulokset[solu] = { osumat: m.osumat, versio: m.versio };
        }
        return { ...x, tulokset };
      });
    }
    if (t.ristiriidat.length) setRistiriidat((x) => [...x.filter((r) => !t.ristiriidat.some((u) => u.osallistujaId === r.osallistujaId && u.asemaNro === r.asemaNro)), ...t.ristiriidat]);
    if (t.virheet.length) {
      const nimi = new Map(kisa.osallistujat.map((o) => [String(o.id), o.nimi]));
      setVirheet(t.virheet.map((v) => (v.muutos ? `${nimi.get(String(v.muutos.osallistujaId)) || ''}, asema ${v.muutos.asemaNro}: ${v.viesti} Tulos jäi tallentamatta.` : v.viesti)));
    }
    setTila((x) => ({ verkkovirhe: t.verkkovirhe, viimeksi: t.verkkovirhe ? x.viimeksi : new Date() }));
    setOdottavat(jono.odottavat());
  }, [jono, setKisa, kisa.osallistujat]);

  // Jonossa olevat lähtevät, kun yhteys palaa, ja varmuuden vuoksi 10 s välein.
  useEffect(() => {
    const kuuntele = () => laheta();
    window.addEventListener('online', kuuntele);
    const vali = setInterval(() => { if (jono.odottavat().length) laheta(); }, 10000);
    return () => { window.removeEventListener('online', kuuntele); clearInterval(vali); clearTimeout(ajastin.current); };
  }, [jono, laheta]);

  const kirjaa = (o, a, teksti) => {
    const solu = `${o.id}:${a.nro}`;
    const t = teksti.trim();
    setLuonnokset((x) => ({ ...x, [solu]: teksti }));
    const osumat = t === '' ? null : Number(t);
    if ((t !== '' && !/^\d+$/.test(t)) || (osumat !== null && osumat > a.maks)) {
      // Kirjoitettaessa ehti jonoon kelvollinen alku (3 → 30): sitä ei saa lähettää.
      jono.poista(o.id, a.nro);
      setOdottavat(jono.odottavat());
      return;
    }
    const tallessa = kisa.tulokset[solu];
    if ((tallessa?.osumat ?? null) === osumat && !jonossa.has(solu)) return;
    // versio null = palvelin ei tiedä versiota (uudelleenlähetys kuitattu): tallennetaan ilman tarkistusta.
    jono.lisaa({ osallistujaId: o.id, asemaNro: a.nro, osumat, versio: tallessa ? tallessa.versio ?? null : 0 });
    setOdottavat(jono.odottavat());
    clearTimeout(ajastin.current);
    ajastin.current = setTimeout(laheta, LAHETYSVIIVE);
  };

  const arvo = (o, a) => {
    const solu = `${o.id}:${a.nro}`;
    if (solu in luonnokset) return luonnokset[solu];
    if (jonossa.has(solu)) return jonossa.get(solu).osumat ?? '';
    return kisa.tulokset[solu]?.osumat ?? '';
  };

  const siirry = (e, r, s) => {
    const kohde = (dr, ds) => document.querySelector(`[data-solu="${r + dr}:${s + ds}"]`);
    let el = null;
    if (e.key === 'Enter' || e.key === 'ArrowDown') el = kohde(1, 0);
    else if (e.key === 'ArrowUp') el = kohde(-1, 0);
    else if (e.key === 'ArrowRight' && e.target.selectionStart === e.target.value.length) el = kohde(0, 1);
    else if (e.key === 'ArrowLeft' && e.target.selectionStart === 0) el = kohde(0, -1);
    if (el) {
      e.preventDefault();
      el.focus();
      el.select();
    }
  };

  const ratkaise = (r, oma) => {
    if (oma) jono.paivitaVersio(r.osallistujaId, r.asemaNro, r.nykyinen.versio);
    else {
      jono.poista(r.osallistujaId, r.asemaNro);
      const solu = `${r.osallistujaId}:${r.asemaNro}`;
      setLuonnokset((x) => { const y = { ...x }; delete y[solu]; return y; });
      setKisa((x) => {
        const tulokset = { ...x.tulokset };
        if (r.nykyinen.osumat === null || r.nykyinen.osumat === undefined) delete tulokset[solu];
        else tulokset[solu] = r.nykyinen;
        return { ...x, tulokset };
      });
    }
    setRistiriidat((x) => x.filter((y) => y !== r));
    setOdottavat(jono.odottavat());
    if (oma) laheta();
  };

  const nimet = new Map(kisa.osallistujat.map((o) => [o.id, o.nimi]));
  const tilaTeksti = odottavat.length
    ? (tila.verkkovirhe ? `Ei yhteyttä: ${odottavat.length} tulosta odottaa ja lähtee, kun yhteys palaa.` : `${odottavat.length} tulosta lähtee…`)
    : tila.viimeksi ? `Kaikki tallennettu ${tila.viimeksi.toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' })}.` : 'Kaikki tallennettu.';

  return (
    <Sivu otsikko="Tulossyöttö" kuvaus="Kirjoita osumat ja paina Enter: kohdistin siirtyy seuraavaan ampujaan samalla asemalla. Tyhjä = ei ammuttu."
      toiminnot={<>
        <Button variant="outline" onClick={() => { setLuonnokset({}); lataa(); }} disabled={odottavat.length > 0} title={odottavat.length ? 'Odota, että tulokset ovat lähteneet' : ''}><RefreshCw className="h-4 w-4" aria-hidden /> Päivitä</Button>
        <Button onClick={laheta} disabled={!odottavat.length}><Save className="h-4 w-4" aria-hidden /> Lähetä nyt</Button>
      </>}>
      <div className={cn('flex items-center gap-2 rounded-lg px-3 py-2 text-sm', tila.verkkovirhe && odottavat.length ? 'bg-rose-50 text-rose-900' : odottavat.length ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900')} role="status" aria-live="polite">
        {tila.verkkovirhe && odottavat.length ? <CloudOff className="h-4 w-4" aria-hidden /> : null}{tilaTeksti}
      </div>
      {virheet.map((v, i) => <Viesti key={i} tyyppi="virhe">{v}</Viesti>)}
      {ristiriidat.length ? (
        <Paneeli otsikko="Joku muu muutti samoja tuloksia">
          <ul className="space-y-2">
            {ristiriidat.map((r) => {
              const oma = jonossa.get(`${r.osallistujaId}:${r.asemaNro}`)?.osumat;
              return (
                <li key={`${r.osallistujaId}:${r.asemaNro}`} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{nimet.get(r.osallistujaId)}, asema {r.asemaNro}:</span>
                  <span>sinun {oma ?? 'tyhjä'}, tallessa {r.nykyinen?.osumat ?? 'tyhjä'}</span>
                  <Button size="sm" onClick={() => ratkaise(r, true)}>Pidä {oma ?? 'tyhjä'}</Button>
                  <Button size="sm" variant="outline" onClick={() => ratkaise(r, false)}>Ota {r.nykyinen?.osumat ?? 'tyhjä'}</Button>
                </li>
              );
            })}
          </ul>
        </Paneeli>
      ) : null}
      <Paneeli>
        <div className="mb-3 flex flex-wrap gap-3 text-sm">
          <label className="flex items-center gap-2">Ryhmä
            <select className={pieniKentta} value={ryhma} onChange={(e) => setRyhma(e.target.value)}>
              <option value="">Kaikki</option>{ryhmat.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2">Asema
            <select className={pieniKentta} value={asema} onChange={(e) => { setAsema(e.target.value); setJarjestys(null); }}>
              <option value="">Kaikki</option>{kisa.asemat.map((a) => <option key={a.nro} value={a.nro}>{a.nro} ({layoutNimi.get(a.layoutNro)})</option>)}
            </select>
          </label>
          {radat.length ? (
            <label className="flex items-center gap-2">Järjestys
              <select className={pieniKentta} value={jarjestys} onChange={(e) => setJarjestys(e.target.value)}>
                <option value="">Ampujanumero</option>
                {radat.map((l) => <option key={l} value={l}>Aikataulu: {layoutNimi.get(l) || `Rata ${l}`}</option>)}
              </select>
            </label>
          ) : null}
        </div>
        <div className="overflow-x-auto">
          <table className="text-sm">
            <thead>
              <tr>
                <th className={thLuokka}>Nro</th><th className={thLuokka}>Nimi</th><th className={thLuokka}>Sarja</th>
                {sarakkeet.map((a) => <th key={a.nro} className={`${thLuokka} text-center`} title={`${layoutNimi.get(a.layoutNro)}, enintään ${a.maks}`}>{a.nro}<span className="block font-normal normal-case">/{a.maks}</span></th>)}
                <th className={`${thLuokka} text-right`}>Yht.</th>
              </tr>
            </thead>
            <tbody>
              {rivit.map((o, r) => {
                const omat = {};
                kisa.asemat.forEach((a) => { const v = String(arvo(o, a)); if (/^\d+$/.test(v) && Number(v) <= a.maks) omat[a.nro] = Number(v); });
                return (
                  <tr key={o.id} className="border-t border-[hsl(var(--border))]">
                    <td className={`${tdLuokka} tabular-nums`}>{o.numero}</td>
                    <td className={`${tdLuokka} whitespace-nowrap`}>{o.nimi}</td>
                    <td className={tdLuokka}>{o.sarja}</td>
                    {sarakkeet.map((a, s) => {
                      const solu = `${o.id}:${a.nro}`;
                      const v = String(arvo(o, a));
                      const vaara = v.trim() !== '' && (!/^\d+$/.test(v.trim()) || Number(v) > a.maks);
                      return (
                        <td key={a.nro} className="px-0.5 py-0.5">
                          <input
                            data-solu={`${r}:${s}`}
                            aria-label={`${o.nimi}, asema ${a.nro}`}
                            inputMode="numeric"
                            className={cn('h-8 w-11 rounded border text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-[hsl(var(--ring))]',
                              vaara ? 'border-rose-500 bg-rose-50' : jonossa.has(solu) ? 'border-amber-400 bg-amber-50' : 'border-[hsl(var(--border))]')}
                            value={v}
                            onChange={(e) => kirjaa(o, a, e.target.value)}
                            onKeyDown={(e) => siirry(e, r, s)}
                            onFocus={(e) => e.target.select()}
                          />
                        </td>
                      );
                    })}
                    <td className={`${tdLuokka} text-right font-semibold tabular-nums`}>{yhteistulos(omat)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 flex gap-3 text-xs text-[hsl(var(--muted-foreground))]">
          <Merkki vari="keltainen">keltainen = lähtee</Merkki><Merkki vari="punainen">punainen = ei kelpaa (yli maksimin)</Merkki>
        </p>
      </Paneeli>
    </Sivu>
  );
}
