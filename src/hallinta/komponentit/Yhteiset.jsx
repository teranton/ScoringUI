// src/hallinta/komponentit/Yhteiset.jsx
// Hallinnan yhteiset palat: sivun otsikko, kentät, ilmoitukset ja asynkronisen toiminnon tila.
import { AlertTriangle, CheckCircle2, Info, Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import { kenttaLuokka } from './apu.js';


export function Sivu({ otsikko, kuvaus, toiminnot, children }) {
  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{otsikko}</h1>
          {kuvaus ? <p className="print:hidden mt-1 max-w-3xl text-sm text-[hsl(var(--muted-foreground))]">{kuvaus}</p> : null}
        </div>
        {toiminnot ? <div className="flex flex-wrap gap-2 print:hidden">{toiminnot}</div> : null}
      </header>
      {children}
    </section>
  );
}

export function Paneeli({ otsikko, children, className, toiminnot }) {
  return (
    <div className={cn('rounded-xl border border-[hsl(var(--border))] bg-white shadow-sm', className)}>
      {otsikko ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[hsl(var(--border))] px-4 py-3">
          <h2 className="font-semibold">{otsikko}</h2>
          {toiminnot ? <div className="flex flex-wrap gap-2">{toiminnot}</div> : null}
        </div>
      ) : null}
      <div className="p-4">{children}</div>
    </div>
  );
}

export function Kentta({ otsikko, ohje, virhe, children, className }) {
  return (
    <label className={cn('block text-sm', className)}>
      <span className="mb-1 block font-medium">{otsikko}</span>
      {children}
      {virhe ? <span className="mt-1 block text-xs text-rose-600">{virhe}</span>
        : ohje ? <span className="mt-1 block text-xs text-[hsl(var(--muted-foreground))]">{ohje}</span> : null}
    </label>
  );
}

/** Asetuksen syöte kuvauksen mukaan (logiikka/asetukset.js): valikko, luku, kello, päivä tai teksti. */
export function AsetusSyote({ kuvaus, arvo, muuta }) {
  if (kuvaus.valinnat) {
    return (
      <select className={kenttaLuokka} value={arvo} onChange={(e) => muuta(e.target.value)} disabled={kuvaus.vainLuku}>
        {!kuvaus.valinnat.includes('') ? <option value="">(oletus)</option> : null}
        {kuvaus.valinnat.map((v) => <option key={v} value={v}>{kuvaus.nimet?.[v] ?? v}</option>)}
        {arvo && !kuvaus.valinnat.includes(arvo) ? <option value={arvo}>{arvo} (ei kelpaa)</option> : null}
      </select>
    );
  }
  const tyyppi = { luku: 'number', pvm: 'date', kello: 'time', aika: 'datetime-local' }[kuvaus.tyyppi] || 'text';
  return <input className={kenttaLuokka} type={tyyppi} value={arvo} onChange={(e) => muuta(e.target.value)} readOnly={kuvaus.vainLuku} />;
}

const VIESTIT = {
  virhe: { luokka: 'border-rose-300 bg-rose-50 text-rose-900', Ikoni: AlertTriangle },
  varoitus: { luokka: 'border-amber-300 bg-amber-50 text-amber-900', Ikoni: AlertTriangle },
  ok: { luokka: 'border-emerald-300 bg-emerald-50 text-emerald-900', Ikoni: CheckCircle2 },
  tieto: { luokka: 'border-sky-200 bg-sky-50 text-sky-900', Ikoni: Info }
};

export function Viesti({ tyyppi = 'tieto', children, className }) {
  if (!children) return null;
  const { luokka, Ikoni } = VIESTIT[tyyppi] || VIESTIT.tieto;
  return (
    <div role={tyyppi === 'virhe' ? 'alert' : 'status'} className={cn('flex items-start gap-2 rounded-lg border px-3 py-2 text-sm', luokka, className)}>
      <Ikoni className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function Latautuu({ teksti = 'Ladataan…' }) {
  return (
    <div className="flex items-center gap-2 p-6 text-sm text-[hsl(var(--muted-foreground))]">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {teksti}
    </div>
  );
}


export function Merkki({ children, vari = 'harmaa' }) {
  const varit = {
    harmaa: 'bg-slate-100 text-slate-700',
    vihrea: 'bg-emerald-100 text-emerald-800',
    keltainen: 'bg-amber-100 text-amber-800',
    punainen: 'bg-rose-100 text-rose-800',
    sininen: 'bg-sky-100 text-sky-800',
    oranssi: 'bg-orange-100 text-orange-800'
  };
  return <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium', varit[vari])}>{children}</span>;
}
