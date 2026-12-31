// src/hallinta/nakymat/Saapuminen.jsx
// Saapuminen kisapaikalle (korvaa ScoringLibin Saapuminen-sivupaneelin ja SAAPUMISET-välilehden).
// Toimii puhelimella: haku, ampujan kortti ja maksutapa yhdellä napautuksella; jaettu maksu ja "maksaa myöhemmin".
import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { MAKSUTAVAT, kassa, maksettuEnnakkoon, saapumisenTila } from '../logiikka/saapuminen.js';
import { aikaleima } from '../logiikka/muotoilu.js';
import { Merkki, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { kenttaLuokka, pieniKentta, thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';

const TILAMERKIT = {
  ei: <Merkki>Ei saapunut</Merkki>,
  maksamatta: <Merkki vari="keltainen">Saapui, maksamatta</Merkki>,
  maksettu: <Merkki vari="vihrea">Saapui</Merkki>,
  peruttu: <Merkki vari="punainen">Peruttu</Merkki>
};

/** Summa tekstistä; pilkku käy desimaalierottimena (suomalainen näppäimistö). Tyhjä = null, muu kuin luku = NaN. */
function summaLuvuksi(teksti) {
  const t = String(teksti ?? '').trim().replace(',', '.');
  return t === '' ? null : (/^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN);
}

function Kortti({ o, s, maksu, ennakko, onKirjaa, kiireinen }) {
  const [summa, setSumma] = useState('');
  const [jaettu, setJaettu] = useState(false);
  const [osa, setOsa] = useState({ tapa: 'LIIKUNTAETU', summa: '' });
  const [summaVirhe, setSummaVirhe] = useState('');
  const kirjaa = (tapa) => {
    const annettu = summaLuvuksi(summa);
    const osaSumma = jaettu ? summaLuvuksi(osa.summa) : null;
    const kokonais = annettu === null ? summaLuvuksi(maksu) ?? 0 : annettu;
    if (Number.isNaN(kokonais) || Number.isNaN(osaSumma) || (osaSumma !== null && osaSumma > kokonais)) {
      setSummaVirhe('Tarkista summa (esim. 45 tai 12,50; osa enintään koko summa).');
      return;
    }
    setSummaVirhe('');
    if (osaSumma !== null) onKirjaa({ saapunut: true, maksutapa: tapa, summa: Math.round((kokonais - osaSumma) * 100) / 100, maksutapa2: osa.tapa, summa2: osaSumma });
    else onKirjaa({ saapunut: true, maksutapa: tapa, summa: tapa === 'ENNAKKO' ? 0 : kokonais });
  };
  const tila = saapumisenTila(s);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-lg font-semibold">{o.numero} {o.nimi}</span>{TILAMERKIT[tila]}
        <span className="text-sm text-[hsl(var(--muted-foreground))]">{o.sarja} · {o.seura}{o.huom ? ` · ${o.huom}` : ''}</span>
      </div>
      {s?.saapunut ? <p className="text-sm">Kirjattu {aikaleima(s.aika)}{s.maksutapa ? `: ${MAKSUTAVAT.find((t) => t.avain === s.maksutapa)?.nimi} ${s.summa || 0} €` : ''}{s.maksutapa2 ? ` + ${MAKSUTAVAT.find((t) => t.avain === s.maksutapa2)?.nimi} ${s.summa2} €` : ''}</p> : null}
      {ennakko && tila !== 'maksettu' ? (
        <Button className="w-full sm:w-auto" disabled={kiireinen} onClick={() => kirjaa('ENNAKKO')}>Saapui, maksettu ennakkoon</Button>
      ) : null}
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">Summa (€)
          <input className={`${pieniKentta} ml-2 w-20`} inputMode="decimal" placeholder={String(maksu || '')} value={summa} onChange={(e) => setSumma(e.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={jaettu} onChange={(e) => setJaettu(e.target.checked)} /> Osa toisella tavalla</label>
        {jaettu ? (
          <>
            <select aria-label="Toinen maksutapa" className={pieniKentta} value={osa.tapa} onChange={(e) => setOsa({ ...osa, tapa: e.target.value })}>
              {MAKSUTAVAT.filter((t) => t.avain !== 'ENNAKKO').map((t) => <option key={t.avain} value={t.avain}>{t.nimi}</option>)}
            </select>
            <input aria-label="Toisen maksutavan summa" className={`${pieniKentta} w-20`} inputMode="decimal" value={osa.summa} onChange={(e) => setOsa({ ...osa, summa: e.target.value })} />
          </>
        ) : null}
      </div>
      {summaVirhe ? <p className="text-sm text-rose-700" role="alert">{summaVirhe}</p> : null}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {MAKSUTAVAT.filter((t) => t.avain !== 'ENNAKKO').map((t) => (
          <Button key={t.avain} variant="outline" disabled={kiireinen} onClick={() => kirjaa(t.avain)}>{t.nimi}</Button>
        ))}
        <Button variant="secondary" disabled={kiireinen} onClick={() => onKirjaa({ saapunut: true, maksutapa: '' })}>Saapui, maksaa myöhemmin</Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {s ? <Button size="sm" variant="ghost" disabled={kiireinen} onClick={() => onKirjaa(null)}>Kumoa kirjaus</Button> : null}
        {tila !== 'peruttu' ? <Button size="sm" variant="ghost" className="text-rose-700" disabled={kiireinen} onClick={() => onKirjaa({ peruttu: true })}>Peruu osallistumisen</Button> : null}
      </div>
    </div>
  );
}

export default function Saapuminen({ varasto, kisa, setKisa }) {
  const [haku, setHaku] = useState('');
  const [suodatin, setSuodatin] = useState('kaikki');
  const [valittu, setValittu] = useState(null);
  const { kiireinen, virhe, aja } = useToiminto();
  const a = kisa.kilpailu.asetukset;
  const h = haku.trim().toLowerCase();
  const lista = kisa.osallistujat
    .filter((o) => !h || o.nimi.toLowerCase().includes(h) || String(o.numero) === h)
    .filter((o) => suodatin === 'kaikki' || saapumisenTila(kisa.saapumiset[o.id]) === suodatin)
    .sort((x, y) => x.nimi.localeCompare(y.nimi, 'fi'));
  const summat = useMemo(() => kassa(Object.values(kisa.saapumiset)), [kisa.saapumiset]);
  const saapuneet = Object.values(kisa.saapumiset).filter((s) => s.saapunut && !s.peruttu).length;
  const valittuO = kisa.osallistujat.find((o) => o.id === valittu);
  const kortti = useRef(null);
  // Puhelimella kortti on listan yläpuolella: valinta vierittää sen näkyviin.
  useEffect(() => { if (valittu) kortti.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [valittu]);

  const kirjaa = (o, s) => aja(async () => {
    const tulos = await varasto.kirjaaSaapuminen(kisa.kilpailu.id, o.id, s);
    setKisa((x) => {
      const saapumiset = { ...x.saapumiset };
      if (tulos) saapumiset[o.id] = tulos; else delete saapumiset[o.id];
      return { ...x, saapumiset };
    });
    // Peruminen merkitään myös osallistujalle (PERUTTU), jotta ryhmät, aikataulu ja tulokset ohittavat hänet;
    // saapuminen tai kumottu peruminen palauttaa hänet.
    const peruttu = !!s?.peruttu;
    if (peruttu !== !!o.peruttu) {
      const uusi = await varasto.paivitaOsallistuja(kisa.kilpailu.id, { id: o.id, versio: o.versio, peruttu });
      setKisa((x) => ({ ...x, osallistujat: x.osallistujat.map((y) => (y.id === uusi.id ? uusi : y)) }));
    }
  });

  return (
    <Sivu otsikko="Saapuminen" kuvaus={`${saapuneet} / ${kisa.osallistujat.filter((o) => !o.peruttu).length} saapunut. ${a.MAKSU_KISAPAIKALLA === 'KAIKKI' ? 'Kaikki maksavat paikalla.' : 'Suomisportissa maksaneet ovat maksaneet ennakkoon.'}`}>
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-4">
          {valittuO ? (
            <div ref={kortti} className="scroll-mt-4"><Paneeli>
              <Kortti key={valittuO.id} o={valittuO} s={kisa.saapumiset[valittuO.id]} maksu={a.OSALLISTUMISMAKSU}
                ennakko={maksettuEnnakkoon(valittuO, a.MAKSU_KISAPAIKALLA)} kiireinen={kiireinen} onKirjaa={(s) => kirjaa(valittuO, s)} />
            </Paneeli></div>
          ) : null}
          <Paneeli>
            <div className="mb-3 flex flex-wrap gap-2">
              <label className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden />
                <input className={`${kenttaLuokka} pl-9`} placeholder="Nimi tai numero" value={haku} onChange={(e) => setHaku(e.target.value)} aria-label="Hae ampujaa" />
              </label>
              <select aria-label="Näytä" className={pieniKentta} value={suodatin} onChange={(e) => setSuodatin(e.target.value)}>
                <option value="kaikki">Kaikki</option><option value="ei">Ei saapunut</option><option value="maksamatta">Saapui, maksamatta</option>
                <option value="maksettu">Saapui</option><option value="peruttu">Peruttu</option>
              </select>
            </div>
            <ul className="divide-y divide-[hsl(var(--border))]">
              {lista.map((o) => (
                <li key={o.id}>
                  <button type="button" onClick={() => setValittu(o.id)} className={`flex w-full items-center justify-between gap-2 px-1 py-2 text-left text-sm ${valittu === o.id ? 'bg-sky-50' : 'hover:bg-[hsl(var(--muted))]'}`}>
                    <span><span className="tabular-nums text-[hsl(var(--muted-foreground))]">{o.numero}</span> {o.nimi} <span className="text-xs text-[hsl(var(--muted-foreground))]">{o.sarja} · {o.seura}</span></span>
                    {TILAMERKIT[saapumisenTila(kisa.saapumiset[o.id])]}
                  </button>
                </li>
              ))}
            </ul>
          </Paneeli>
        </div>
        <Paneeli otsikko="Kassa">
          <table className="w-full text-sm">
            <thead><tr><th className={thLuokka}>Maksutapa</th><th className={`${thLuokka} text-right`}>Kpl</th><th className={`${thLuokka} text-right`}>€</th></tr></thead>
            <tbody>
              {summat.map((r) => (
                <tr key={r.tapa} className="border-t border-[hsl(var(--border))]">
                  <td className={tdLuokka}>{MAKSUTAVAT.find((t) => t.avain === r.tapa)?.nimi}</td>
                  <td className={`${tdLuokka} text-right tabular-nums`}>{r.kpl}</td>
                  <td className={`${tdLuokka} text-right tabular-nums`}>{r.summa}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-[hsl(var(--border))] font-semibold">
                <td className={tdLuokka}>Yhteensä (ilman ennakkoa)</td><td />
                <td className={`${tdLuokka} text-right tabular-nums`}>{summat.filter((r) => r.tapa !== 'ENNAKKO').reduce((s, r) => s + r.summa, 0)}</td>
              </tr>
            </tbody>
          </table>
        </Paneeli>
      </div>
    </Sivu>
  );
}
