// src/hallinta/nakymat/Radat.jsx
// Layoutit ja asemat (KISANSPEKSIT RATAn_NIMI, RATAn_OHJELMA ja asemataulu). Aseman maksimi tarkistaa
// tulossyötön. Asemia ei voi poistaa, jos niillä on tuloksia.
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { pieniKentta, thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';

export default function Radat({ varasto, kisa, setKisa }) {
  const [layoutit, setLayoutit] = useState(() => kisa.layoutit.map((l) => ({ ...l })));
  const [asemat, setAsemat] = useState(() => kisa.asemat.map((a) => ({ ...a, alkuNro: a.nro })));
  const [ok, setOk] = useState('');
  const { kiireinen, virhe, aja } = useToiminto();
  const tuloksellisetAsemat = new Set(Object.keys(kisa.tulokset).map((k) => Number(k.split(':')[1])));
  const compak = kisa.kilpailu.tyyppi === 'COMPAK';

  const muutaLayout = (nro, k, v) => setLayoutit((x) => x.map((l) => (l.nro === nro ? { ...l, [k]: v } : l)));
  const muutaAsema = (nro, k, v) => setAsemat((x) => x.map((a) => (a.nro === nro ? { ...a, [k]: v } : a)));
  const lisaaAsema = (layoutNro) => setAsemat((x) => {
    const uusi = { nro: x.length + 1, layoutNro, maks: compak ? 25 : 10, toinenParas: compak, alkuNro: null };
    return [...x, uusi].sort((a, b) => a.layoutNro - b.layoutNro || a.nro - b.nro).map((a, i) => ({ ...a, nro: i + 1 }));
  });
  const poistaAsema = (nro) => setAsemat((x) => x.filter((a) => a.nro !== nro).map((a, i) => ({ ...a, nro: i + 1 })));
  const lisaaLayout = () => setLayoutit((x) => [...x, { nro: x.length + 1, nimi: `${compak ? 'RATA' : 'Layout'} ${x.length + 1}`, paiva: x.at(-1)?.paiva || 1, ohjelma: compak ? 'SSSD' : '' }]);

  const virheet = [];
  asemat.forEach((a) => { if (!(Number(a.maks) > 0)) virheet.push(`Asemalta ${a.nro} puuttuu kiekkomäärä.`); });
  layoutit.forEach((l) => { if (!asemat.some((a) => a.layoutNro === l.nro)) virheet.push(`${l.nimi}: ei asemia.`); });
  // Asemanumerot ovat tulosten avaimia: numeron siirtyminen tuloksellisella asemalla siirtäisi tulokset.
  const siirtyvat = kisa.asemat.filter((a) => tuloksellisetAsemat.has(a.nro))
    .filter((a) => !asemat.some((x) => x.alkuNro === a.nro && x.nro === a.nro && x.layoutNro === a.layoutNro));
  if (siirtyvat.length) virheet.push(`Asemilla ${siirtyvat.map((a) => a.nro).join(', ')} on tuloksia: niiden numero ei saa muuttua. Lisää uudet asemat viimeisen layoutin loppuun.`);

  const tallenna = () => aja(async () => {
    setOk('');
    const r = await varasto.tallennaRakenne(kisa.kilpailu.id, {
      layoutit: layoutit.map((l) => ({ ...l, paiva: Number(l.paiva) || 1, kiekot: asemat.filter((a) => a.layoutNro === l.nro).reduce((s, a) => s + Number(a.maks), 0) })),
      asemat: asemat.map((a) => ({ nro: a.nro, layoutNro: a.layoutNro, maks: Number(a.maks), toinenParas: !!a.toinenParas }))
    });
    setKisa((x) => ({ ...x, ...r }));
    setAsemat(r.asemat.map((a) => ({ ...a, alkuNro: a.nro })));
    setOk('Tallennettu.');
  });

  return (
    <Sivu otsikko="Radat ja asemat" kuvaus="Layoutien nimet, päivät ja ohjelmat sekä asemien kiekkomäärät."
      toiminnot={<><Button variant="outline" onClick={lisaaLayout}><Plus className="h-4 w-4" aria-hidden /> Layout</Button>
        <Button onClick={tallenna} disabled={kiireinen || virheet.length > 0}>Tallenna</Button></>}>
      {virheet.map((v) => <Viesti key={v} tyyppi="varoitus">{v}</Viesti>)}
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      <Viesti tyyppi="ok">{ok}</Viesti>
      <div className="grid gap-4 md:grid-cols-2">
        {layoutit.map((l) => (
          <Paneeli key={l.nro} otsikko={<span className="flex items-center gap-2">#{l.nro}
            <input aria-label="Layoutin nimi" className={pieniKentta} value={l.nimi} onChange={(e) => muutaLayout(l.nro, 'nimi', e.target.value)} /></span>}
          toiminnot={<Button size="sm" variant="outline" onClick={() => lisaaAsema(l.nro)}><Plus className="h-4 w-4" aria-hidden /> Asema</Button>}>
            <div className="mb-3 flex flex-wrap gap-3 text-sm">
              <label className="flex items-center gap-2">Päivä
                <select className={pieniKentta} value={l.paiva} onChange={(e) => muutaLayout(l.nro, 'paiva', Number(e.target.value))}>
                  <option value={1}>1</option><option value={2}>2</option>
                </select>
              </label>
              {compak || kisa.kilpailu.tyyppi === 'FITASC' ? (
                <label className="flex items-center gap-2">Ohjelma
                  <input className={pieniKentta} value={l.ohjelma || ''} placeholder={compak ? 'SSSD' : '4S+2D, 4S+1D, …'} onChange={(e) => muutaLayout(l.nro, 'ohjelma', e.target.value)} />
                </label>
              ) : null}
            </div>
            <table className="w-full text-sm">
              <thead><tr><th className={thLuokka}>Asema</th><th className={thLuokka}>Kiekkoja</th><th className={thLuokka}>Toiseksi paras</th><th /></tr></thead>
              <tbody>
                {asemat.filter((a) => a.layoutNro === l.nro).map((a) => (
                  <tr key={a.nro} className="border-t border-[hsl(var(--border))]">
                    <td className={tdLuokka}>{a.nro}</td>
                    <td className={tdLuokka}><input aria-label={`Aseman ${a.nro} kiekot`} className={`${pieniKentta} w-20`} type="number" min="1" value={a.maks} onChange={(e) => muutaAsema(a.nro, 'maks', e.target.value)} /></td>
                    <td className={tdLuokka}><input aria-label={`Aseman ${a.nro} toiseksi paras`} type="checkbox" checked={!!a.toinenParas} onChange={(e) => muutaAsema(a.nro, 'toinenParas', e.target.checked)} /></td>
                    <td className={tdLuokka}>
                      <Button size="icon" variant="ghost" aria-label={`Poista asema ${a.nro}`} disabled={a.alkuNro !== null && tuloksellisetAsemat.has(a.alkuNro)} onClick={() => poistaAsema(a.nro)}><Trash2 className="h-4 w-4" /></Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Paneeli>
        ))}
      </div>
    </Sivu>
  );
}
