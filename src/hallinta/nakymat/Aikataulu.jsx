// src/hallinta/nakymat/Aikataulu.jsx
// Aikataulu (korvaa "Luo aikataulu" ja "Compak aikataulu" -valikot). Ryhmäaikataulu lasketaan asetuksista
// kuten ScoringLibissä; Compak linjana saa yksinkertaisen kierron. Esikatselu ensin, sitten tallennus.
import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { aikataulunPaikat, compakLinja, paivienNimet, ryhmaAikataulu } from '../logiikka/aikataulu.js';
import { reitti } from '../reititys.js';
import { Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';

function laske(kisa) {
  const a = kisa.kilpailu.asetukset;
  const mukana = kisa.osallistujat.filter((o) => !o.peruttu).sort((x, y) => (x.numero || 0) - (y.numero || 0));
  if (!mukana.length) throw new Error('Osallistujia ei ole.');
  if (String(a.AIKATAULU_MALLI || '').toUpperCase() === 'GROUPS') {
    const ryhmia = Math.max(0, ...mukana.map((o) => o.ryhma || 0));
    if (!ryhmia) throw new Error('Ampujilla ei ole ryhmiä: tee arvonta ja ryhmät ensin.');
    const layoutit = kisa.layoutit.map((l) => ({ ...l, lahtoasemat: kisa.asemat.filter((s) => s.layoutNro === l.nro).map((_, i) => String(i + 1)) }));
    const paivia = new Set(layoutit.map((l) => l.paiva || 1)).size;
    const aikataulu = ryhmaAikataulu({
      ryhmia, layoutit,
      alkuaika: a.ALOITUS_AIKA || '09:00',
      ryhmaVali: parseInt(a.RYHMAVALI, 10) || 15,
      tauko: parseInt(a.ISTUNTOTAUKO, 10) >= 0 ? parseInt(a.ISTUNTOTAUKO, 10) : 60,
      aloitustapa: a.ALOITUSTAPA === 'ASEMILTA' ? 'ASEMILTA' : 'PERAKKAIN',
      rinnakkain: parseInt(a.RATOJA_RINNAKKAIN, 10) || 0,
      paivienNimet: paivienNimet(a.ALKUPAIVA || kisa.kilpailu.alku, paivia)
    });
    return { malli: 'GROUPS', aikataulu, paikat: aikataulunPaikat(aikataulu, layoutit) };
  }
  // Kaksipäiväisessä jokainen päivä kiertää omat layouttinsa.
  const paivat = [...new Set(kisa.layoutit.map((l) => l.paiva || 1))].sort((x, y) => x - y);
  const paikat = paivat.flatMap((paiva) => compakLinja({
    ampujat: mukana, layoutit: kisa.layoutit.filter((l) => (l.paiva || 1) === paiva), paiva,
    alkuaika: a.ALOITUS_AIKA || '09:00', ampujanAika: a.AMPUJAN_AIKA || '3:20', tauko: parseInt(a.ISTUNTOTAUKO, 10) || 15
  }));
  return { malli: 'INLINE', paikat };
}

function RyhmaTaulu({ aikataulu, kisa }) {
  return aikataulu.paivat.map((p) => (
    <Paneeli key={p.nimi} otsikko={p.nimi}>
      {p.istunnot.map((ist, i) => (
        <div key={i} className="mb-4 overflow-x-auto">
          <p className="mb-1 text-sm font-medium">Istunto {i + 1}, alkaa {ist.alku}</p>
          <table className="text-sm">
            <thead><tr><th className={thLuokka}>Aika</th>{p.layoutit.map((n) => <th key={n} className={thLuokka}>{n}</th>)}</tr></thead>
            <tbody>{ist.rivit.map((r, j) => (
              <tr key={j} className="border-t border-[hsl(var(--border))]">
                <td className={`${tdLuokka} tabular-nums`}>{r.aika}</td>
                {r.ryhmat.map((g, k) => <td key={k} className={tdLuokka}>{g ? `Ryhmä ${g}${r.asemat?.[k] ? ` · asema ${r.asemat[k]}` : ''}` : ''}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
      ))}
      <p className="text-xs text-[hsl(var(--muted-foreground))]">{kisa.osallistujat.filter((o) => !o.peruttu).length} ampujaa.</p>
    </Paneeli>
  ));
}

function LinjaTaulu({ paikat, kisa }) {
  const nimet = new Map(kisa.osallistujat.map((o) => [o.id, o]));
  const layoutNimi = new Map(kisa.layoutit.map((l) => [l.nro, l.nimi]));
  const kierrokset = [...new Set(paikat.map((p) => `${p.paiva || 1}:${p.kierros}`))];
  const paivia = new Set(paikat.map((p) => p.paiva || 1)).size;
  return kierrokset.map((avain) => {
    const omat = paikat.filter((p) => `${p.paiva || 1}:${p.kierros}` === avain);
    return (
    <Paneeli key={avain} otsikko={`${paivia > 1 ? `Päivä ${omat[0].paiva || 1}, k` : 'K'}ierros ${omat[0].kierros}`}>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[...new Set(omat.map((p) => p.layoutNro))].map((l) => (
          <div key={l}>
            <p className="mb-1 text-sm font-medium">{layoutNimi.get(l)}</p>
            <table className="w-full text-sm"><tbody>
              {omat.filter((p) => p.layoutNro === l).map((p) => (
                <tr key={p.osallistujaId} className="border-t border-[hsl(var(--border))]">
                  <td className={`${tdLuokka} tabular-nums`}>{p.aika}</td>
                  <td className={tdLuokka}>{nimet.get(p.osallistujaId)?.numero}</td>
                  <td className={tdLuokka}>{nimet.get(p.osallistujaId)?.nimi}</td>
                </tr>
              ))}
            </tbody></table>
          </div>
        ))}
      </div>
    </Paneeli>
    );
  });
}

/** Tallennettu ryhmäaikataulu riveistä: päivittäin aika × layout. */
function TallennettuRyhmaTaulu({ paikat, kisa }) {
  const paivat = [...new Set(paikat.map((p) => p.paiva || 1))].sort((x, y) => x - y);
  const aikaMin = (a) => { const [h, m] = String(a).split('.'); return Number(h) * 60 + Number(m || 0); };
  return paivat.map((paiva) => {
    const omat = paikat.filter((p) => (p.paiva || 1) === paiva);
    const layoutit = kisa.layoutit.filter((l) => omat.some((p) => p.layoutNro === l.nro));
    const ajat = [...new Set(omat.map((p) => p.aika))].sort((x, y) => aikaMin(x) - aikaMin(y));
    return (
      <Paneeli key={paiva} otsikko={`Päivä ${paiva}`}>
        <div className="overflow-x-auto">
          <table className="text-sm">
            <thead><tr><th className={thLuokka}>Aika</th>{layoutit.map((l) => <th key={l.nro} className={thLuokka}>{l.nimi}</th>)}</tr></thead>
            <tbody>{ajat.map((aika) => (
              <tr key={aika} className="border-t border-[hsl(var(--border))]">
                <td className={`${tdLuokka} tabular-nums`}>{aika}</td>
                {layoutit.map((l) => (
                  <td key={l.nro} className={tdLuokka}>{omat.filter((p) => p.aika === aika && p.layoutNro === l.nro)
                    .map((p) => `Ryhmä ${p.ryhma}${p.asema ? ` · asema ${p.asema}` : ''}`).join(', ')}</td>
                ))}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Paneeli>
    );
  });
}

export default function Aikataulu({ varasto, kisa, setKisa }) {
  const [esikatselu, setEsikatselu] = useState(null);
  const [laskuVirhe, setLaskuVirhe] = useState('');
  const [ok, setOk] = useState('');
  const { kiireinen, virhe, aja } = useToiminto();
  // Tallennettu näytetään tallennetuista riveistä, ei uudelleen laskettuna (asetukset ovat voineet muuttua).
  const tallennettu = kisa.aikataulu.length
    ? { malli: kisa.aikataulu.some((p) => p.osallistujaId != null) ? 'INLINE' : 'GROUPS', paikat: kisa.aikataulu }
    : null;

  const luo = () => {
    setOk('');
    try {
      setLaskuVirhe('');
      setEsikatselu(laske(kisa));
    } catch (e) {
      setLaskuVirhe(e.message);
    }
  };
  const tallenna = () => aja(async () => {
    const paikat = await varasto.tallennaAikataulu(kisa.kilpailu.id, esikatselu.paikat);
    setKisa((x) => ({ ...x, aikataulu: paikat }));
    setEsikatselu(null);
    setOk('Aikataulu tallennettu.');
  });
  const naytettava = esikatselu || tallennettu;
  const a = kisa.kilpailu.asetukset;

  return (
    <Sivu otsikko="Aikataulu"
      kuvaus={`Aloitus ${a.ALOITUS_AIKA || '09:00'}${a.AIKATAULU_MALLI === 'GROUPS' ? `, lähtöväli ${a.RYHMAVALI || 15} min, tauko ${a.ISTUNTOTAUKO || 60} min` : `, ampujan aika ${a.AMPUJAN_AIKA || '3:20'}`}. Muuta asetuksista.`}
      toiminnot={<>
        <Button variant="outline" asChild><a href={reitti('k', kisa.kilpailu.id, 'asetukset')}>Asetukset</a></Button>
        <Button variant="outline" onClick={luo}>{kisa.aikataulu.length ? 'Laske uudelleen' : 'Laske aikataulu'}</Button>
        {esikatselu ? <Button onClick={tallenna} disabled={kiireinen}>Tallenna aikataulu</Button> : null}
      </>}>
      <Viesti tyyppi="virhe">{laskuVirhe || virhe}</Viesti>
      <Viesti tyyppi="ok">{ok}</Viesti>
      {esikatselu ? <Viesti tyyppi="varoitus">Esikatselu: tallenna, jotta aikataulu näkyy yleisölle ja laitteille.</Viesti> : null}
      {!naytettava ? <Viesti>Aikataulua ei ole vielä tehty.</Viesti>
        : naytettava.aikataulu ? <RyhmaTaulu aikataulu={naytettava.aikataulu} kisa={kisa} />
          : naytettava.malli === 'GROUPS' ? <TallennettuRyhmaTaulu paikat={naytettava.paikat} kisa={kisa} />
            : <LinjaTaulu paikat={naytettava.paikat} kisa={kisa} />}
    </Sivu>
  );
}
