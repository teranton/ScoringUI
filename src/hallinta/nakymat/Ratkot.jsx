// src/hallinta/nakymat/Ratkot.jsx
// Ratkot ja sijat (korvaa Ratko1/Ratko2-sarakkeet ja palkintosijojen tarkistuksen). Näyttää sarjoittain
// tasatulokset, jotka ovat palkintosijoilla (RATKO_PALKINTO_SIJA), ja tulosjärjestyksen sarjoittain.
import { useMemo, useState } from 'react';
import { Button } from '../../components/ui/button';
import { ratkottavat, sijoita, asemiaAmmuttu } from '../logiikka/tulokset.js';
import { Merkki, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { pieniKentta, thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';

function ampujatTuloksin(kisa) {
  return kisa.osallistujat.map((o) => {
    const tulokset = {};
    for (const a of kisa.asemat) {
      const t = kisa.tulokset[`${o.id}:${a.nro}`];
      if (t && t.osumat !== null && t.osumat !== undefined) tulokset[a.nro] = t.osumat;
    }
    return { ...o, tulokset, ...(kisa.ratkot[o.id] || {}) };
  });
}

function RatkoRivi({ ampuja, onTallenna, kiireinen }) {
  const [r1, setR1] = useState(ampuja.ratko1 ?? '');
  const [r2, setR2] = useState(ampuja.ratko2 ?? '');
  const muuttui = String(r1) !== String(ampuja.ratko1 ?? '') || String(r2) !== String(ampuja.ratko2 ?? '');
  const luku = (v) => (String(v).trim() === '' ? null : Number(v));
  return (
    <tr className="border-t border-[hsl(var(--border))]">
      <td className={tdLuokka}>{ampuja.numero}</td>
      <td className={tdLuokka}>{ampuja.nimi}</td>
      <td className={`${tdLuokka} text-right tabular-nums`}>{ampuja.yhteensa}</td>
      <td className={tdLuokka}><input aria-label={`${ampuja.nimi} ratko 1`} className={`${pieniKentta} w-16`} inputMode="numeric" value={r1} onChange={(e) => setR1(e.target.value.replace(/\D/g, ''))} /></td>
      <td className={tdLuokka}><input aria-label={`${ampuja.nimi} ratko 2`} className={`${pieniKentta} w-16`} inputMode="numeric" value={r2} onChange={(e) => setR2(e.target.value.replace(/\D/g, ''))} /></td>
      <td className={tdLuokka}>{muuttui ? <Button size="sm" disabled={kiireinen} onClick={() => onTallenna(ampuja.id, { ratko1: luku(r1), ratko2: luku(r2) })}>Tallenna</Button> : null}</td>
    </tr>
  );
}

export default function Ratkot({ varasto, kisa, setKisa }) {
  const { kiireinen, virhe, aja } = useToiminto();
  const asemat = kisa.asemat.map((a) => a.nro);
  const ampujat = useMemo(() => ampujatTuloksin(kisa), [kisa]);
  const palkintoSija = parseInt(kisa.kilpailu.asetukset.RATKO_PALKINTO_SIJA, 10) || 3;
  const avoimet = ratkottavat(ampujat, asemat, { palkintoSija });
  const sarjat = [...new Set(ampujat.filter((a) => !a.peruttu).map((a) => a.sarja).filter(Boolean))].sort();
  const [sarja, setSarja] = useState(sarjat[0] || '');
  const keskeneraisia = ampujat.filter((a) => !a.peruttu && asemiaAmmuttu(a.tulokset) < asemat.length).length;

  const tallenna = (oid, ratko) => aja(async () => {
    const r = await varasto.tallennaRatko(kisa.kilpailu.id, oid, ratko);
    setKisa((x) => ({ ...x, ratkot: { ...x.ratkot, [oid]: r } }));
  });

  return (
    <Sivu otsikko="Ratkot ja sijat" kuvaus={`Tasatulokset sijoille 1–${palkintoSija} ratkotaan uusinnalla (Ratko 1, tarvittaessa Ratko 2). Muut tasatulokset järjestetään viimeisistä asemista taaksepäin.`}>
      {keskeneraisia ? <Viesti tyyppi="varoitus">{keskeneraisia} ampujalta puuttuu vielä tuloksia: tasatilanteet voivat muuttua.</Viesti> : null}
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      <Paneeli otsikko={avoimet.length ? `Ratkaisemattomat tasatulokset (${avoimet.length})` : 'Ratkaisemattomat tasatulokset'}>
        {!avoimet.length ? <p className="text-sm text-[hsl(var(--muted-foreground))]">Palkintosijoilla ei ole tasatuloksia.</p> : avoimet.map((t) => (
          <div key={`${t.sarja}-${t.sija}`} className="mb-4">
            <p className="mb-1 text-sm font-medium">Sarja {t.sarja}, sija {t.sija}: {t.ampujat.length} ampujaa tuloksella {t.ampujat[0].yhteensa}</p>
            <table className="text-sm">
              <thead><tr>{['Nro', 'Nimi', 'Tulos', 'Ratko 1', 'Ratko 2', ''].map((h) => <th key={h} className={thLuokka}>{h}</th>)}</tr></thead>
              <tbody>{t.ampujat.map((a) => <RatkoRivi key={`${a.id}-${a.ratko1}-${a.ratko2}`} ampuja={a} onTallenna={tallenna} kiireinen={kiireinen} />)}</tbody>
            </table>
          </div>
        ))}
      </Paneeli>
      <Paneeli otsikko="Tulosjärjestys" toiminnot={
        <select aria-label="Sarja" className={pieniKentta} value={sarja} onChange={(e) => setSarja(e.target.value)}>{sarjat.map((s) => <option key={s} value={s}>{s}</option>)}</select>}>
        <div className="overflow-x-auto">
          <table className="text-sm">
            <thead><tr>{['Sija', 'Nro', 'Nimi', 'Seura', 'Tulos', 'Ratko', ''].map((h) => <th key={h} className={thLuokka}>{h}</th>)}</tr></thead>
            <tbody>
              {sijoita(ampujat.filter((a) => a.sarja === sarja), asemat).map((a) => (
                <tr key={a.id} className="border-t border-[hsl(var(--border))]">
                  <td className={`${tdLuokka} tabular-nums`}>{a.sija}</td>
                  <td className={tdLuokka}>{a.numero}</td>
                  <td className={tdLuokka}>{a.nimi}</td>
                  <td className={tdLuokka}>{a.seura}</td>
                  <td className={`${tdLuokka} text-right font-semibold tabular-nums`}>{a.yhteensa}</td>
                  <td className={tdLuokka}>{[a.ratko1, a.ratko2].filter((v) => v !== null && v !== undefined).join(' / ')}</td>
                  <td className={tdLuokka}>{a.tasan && a.sija <= palkintoSija ? <Merkki vari="keltainen">Ratkottava</Merkki> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Paneeli>
    </Sivu>
  );
}
