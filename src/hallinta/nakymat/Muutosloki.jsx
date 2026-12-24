// src/hallinta/nakymat/Muutosloki.jsx
// Muutosloki (korvaa AUDIT_LOG-välilehden ja taulukon versiohistorian): kuka muutti mitä ja milloin.
import { useEffect, useState } from 'react';
import { aikaleima } from '../logiikka/muotoilu.js';
import { Latautuu, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { thLuokka, tdLuokka } from '../komponentit/apu.js';

const TAULUT = { kilpailu: 'Kilpailu', rakenne: 'Radat', osallistuja: 'Osallistuja', jarjestys: 'Arvonta / ryhmät', tulos: 'Tulos', ratko: 'Ratko', joukkue: 'Joukkue', aikataulu: 'Aikataulu', ilmoittautuminen: 'Ilmoittautuminen', saapuminen: 'Saapuminen', jasen: 'Käyttöoikeus' };

function kuvaus(rivi, nimet) {
  const { taulu, kohde, vanha, uusi } = rivi;
  if (taulu === 'tulos') {
    const [oid, asema] = String(kohde).split(':');
    return `${nimet.get(String(oid)) || oid}, asema ${asema}: ${vanha ?? 'tyhjä'} → ${uusi ?? 'tyhjä'}`;
  }
  if (taulu === 'osallistuja') {
    if (!vanha) return `Lisätty ${uusi?.nimi}`;
    if (!uusi) return `Poistettu ${vanha?.nimi}`;
    const muuttuneet = Object.keys(uusi).filter((k) => k !== 'versio' && JSON.stringify(uusi[k]) !== JSON.stringify(vanha[k]));
    return `${uusi.nimi}: ${muuttuneet.map((k) => `${k} ${vanha[k] ?? ''} → ${uusi[k] ?? ''}`).join(', ')}`;
  }
  if (taulu === 'jasen') return uusi ? `${kohde}: ${uusi.rooli}` : `${kohde} poistettu`;
  if (taulu === 'saapuminen') return `${nimet.get(String(kohde)) || kohde}: ${uusi ? (uusi.peruttu ? 'peruttu' : `saapui ${uusi.maksutapa || '(maksaa myöhemmin)'}`) : 'kirjaus kumottu'}`;
  if (taulu === 'ratko') return `${nimet.get(String(kohde)) || kohde}: ${[uusi?.ratko1, uusi?.ratko2].filter((v) => v !== null && v !== undefined).join(' / ')}`;
  if (taulu === 'joukkue') return uusi ? uusi.nimi : `Poistettu ${vanha?.nimi}`;
  return '';
}

export default function Muutosloki({ varasto, kisa }) {
  const [loki, setLoki] = useState(null);
  const [virhe, setVirhe] = useState('');
  useEffect(() => {
    varasto.muutosloki(kisa.kilpailu.id).then(setLoki).catch((e) => setVirhe(e.message));
  }, [varasto, kisa.kilpailu.id]);
  const nimet = new Map(kisa.osallistujat.map((o) => [String(o.id), o.nimi]));
  return (
    <Sivu otsikko="Muutosloki" kuvaus="Viimeisimmät 200 muutosta.">
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      {!loki && !virhe ? <Latautuu /> : null}
      {loki ? (
        <Paneeli>
          {!loki.length ? <p className="text-sm text-[hsl(var(--muted-foreground))]">Ei muutoksia.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr>{['Aika', 'Kuka', 'Mitä', 'Muutos'].map((h) => <th key={h} className={thLuokka}>{h}</th>)}</tr></thead>
                <tbody>{loki.map((r, i) => (
                  <tr key={i} className="border-t border-[hsl(var(--border))]">
                    <td className={`${tdLuokka} whitespace-nowrap`}>{aikaleima(r.aika)}</td>
                    <td className={tdLuokka}>{r.kuka}</td>
                    <td className={tdLuokka}>{TAULUT[r.taulu] || r.taulu}</td>
                    <td className={tdLuokka}>{kuvaus(r, nimet)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </Paneeli>
      ) : null}
    </Sivu>
  );
}
