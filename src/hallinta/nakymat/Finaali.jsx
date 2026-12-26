// src/hallinta/nakymat/Finaali.jsx
// Pudotuspelifinaali (korvaa ScoringLibin 🥇 Finaali -valikon ja FINAALI-välilehden käsin täytön): kaavio sarjan
// N parhaasta, otteluiden tulokset, ja tallennus täyttää seuraavat kierrokset (logiikka/finaali.js). Julkinen
// Finaali-sivu piirtää saman kaavion.
import { useMemo, useState } from 'react';
import { Button } from '../../components/ui/button';
import { KAIKKI, KOOT, kaavionOttelut, paivitaSarja, sarjanAmpujat, tasatulokset, voittaja } from '../logiikka/finaali.js';
import { Kentta, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { kenttaLuokka, pieniKentta, thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';

const lukuTaiTyhja = (v) => (String(v ?? '').trim() === '' ? null : Number(v));

function Kaavio({ sarja, ottelut, tallenna, poista, kiireinen }) {
  const [muokattu, setMuokattu] = useState(null);
  const lista = muokattu || ottelut;
  const aseta = (i, muutos) => setMuokattu(lista.map((o, j) => (j === i ? { ...o, ...muutos } : o)));
  const kierrokset = [...new Set(lista.map((o) => o.kierros))];
  return (
    <Paneeli otsikko={`Sarja ${sarja}`} toiminnot={<>
      {muokattu ? <Button size="sm" variant="outline" onClick={() => setMuokattu(null)}>Peru muutokset</Button> : null}
      <Button size="sm" disabled={kiireinen || !muokattu} onClick={async () => { if (await tallenna(lista)) setMuokattu(null); }}>Tallenna ja päivitä kierrokset</Button>
      <Button size="sm" variant="outline" disabled={kiireinen} onClick={poista}>Poista kaavio</Button>
    </>}>
      {kierrokset.map((k) => (
        <div key={k} className="mb-4 overflow-x-auto">
          <p className="mb-1 text-sm font-medium">{k}</p>
          <table className="text-sm">
            <thead><tr>
              <th className={thLuokka}>Sija</th><th className={thLuokka}>Ampuja A</th><th className={thLuokka}>Tulos</th>
              <th className={thLuokka}>Tulos</th><th className={thLuokka}>Ampuja B</th><th className={thLuokka}>Sija</th>
              <th className={thLuokka}>Voittaja</th><th className={thLuokka}>Ratko</th>
            </tr></thead>
            <tbody>{lista.map((o, i) => ({ o, i })).filter(({ o }) => o.kierros === k).map(({ o, i }) => {
              const v = voittaja(o);
              const valmis = o.nimiA && o.nimiB;
              return (
                <tr key={i} className="border-t border-[hsl(var(--border))]">
                  <td className={`${tdLuokka} tabular-nums`}>{o.siemenA ?? ''}</td>
                  <td className={`${tdLuokka} ${v === 'A' ? 'font-semibold' : ''}`}>{o.nimiA || <span className="text-[hsl(var(--muted-foreground))]">odottaa</span>}</td>
                  <td className={tdLuokka}><input aria-label={`${k} ${o.nimiA} tulos`} className={`${pieniKentta} w-16`} inputMode="numeric" disabled={!valmis}
                    value={o.tulosA ?? ''} onChange={(e) => aseta(i, { tulosA: lukuTaiTyhja(e.target.value.replace(/\D/g, '')) })} /></td>
                  <td className={tdLuokka}><input aria-label={`${k} ${o.nimiB} tulos`} className={`${pieniKentta} w-16`} inputMode="numeric" disabled={!valmis}
                    value={o.tulosB ?? ''} onChange={(e) => aseta(i, { tulosB: lukuTaiTyhja(e.target.value.replace(/\D/g, '')) })} /></td>
                  <td className={`${tdLuokka} ${v === 'B' ? 'font-semibold' : ''}`}>{o.nimiB || <span className="text-[hsl(var(--muted-foreground))]">odottaa</span>}</td>
                  <td className={`${tdLuokka} tabular-nums`}>{o.siemenB ?? ''}</td>
                  <td className={tdLuokka}>
                    <select aria-label={`${k} voittaja`} className={pieniKentta} disabled={!valmis} value={String(o.voittaja || '').toUpperCase() === 'A' || String(o.voittaja || '').toUpperCase() === 'B' ? o.voittaja.toUpperCase() : ''}
                      onChange={(e) => aseta(i, { voittaja: e.target.value })}>
                      <option value="">Tuloksesta</option><option value="A">A</option><option value="B">B</option>
                    </select>
                  </td>
                  <td className={tdLuokka}><input aria-label={`${k} ratko`} className={`${pieniKentta} w-20`} disabled={!valmis} placeholder="esim. 3–2"
                    value={o.ratko || ''} onChange={(e) => aseta(i, { ratko: e.target.value })} /></td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      ))}
      <p className="text-xs text-[hsl(var(--muted-foreground))]">Voittaja on suurempi tulos; tasapelissä valitse ratkon voittaja. Tallennus siirtää voittajat seuraavalle kierrokselle (paras siemen vastaan heikoin) ja välierien häviäjät pronssiotteluun.</p>
    </Paneeli>
  );
}

export default function Finaali({ varasto, kisa, setKisa }) {
  const { kiireinen, virhe, aja } = useToiminto();
  const sarjat = useMemo(() => [...new Set(kisa.osallistujat.filter((o) => !o.peruttu).map((o) => o.sarja).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fi')), [kisa.osallistujat]);
  const [sarja, setSarja] = useState(sarjat[0] || KAIKKI);
  const [koko, setKoko] = useState(8);
  const [tasanVaroitus, setTasanVaroitus] = useState(null);
  const [viestit, setViestit] = useState([]);
  const [versiot, setVersiot] = useState({});
  const finaali = kisa.finaali || [];
  const kaaviot = [...new Set(finaali.map((o) => o.sarja))];
  const sarjanNimi = sarja === KAIKKI ? 'Kaikki' : sarja.toUpperCase();

  const tallennaSarja = (nimi, ottelut, uudetViestit = []) => aja(async () => {
    const kaikki = await varasto.tallennaFinaali(kisa.kilpailu.id, nimi, ottelut);
    setKisa((x) => ({ ...x, finaali: kaikki }));
    // Uusi versio avaa sarjan kaavion alusta, joten keskeneräiset muokkaukset eivät jää uuden kaavion päälle.
    setVersiot((v) => ({ ...v, [nimi]: (v[nimi] || 0) + 1 }));
    setViestit(uudetViestit);
    return true;
  });

  const luo = (ohitaTasan = false) => {
    setViestit([]);
    const ampujat = sarjanAmpujat(kisa, sarja);
    let ottelut;
    try {
      ottelut = kaavionOttelut(sarjanNimi, ampujat, koko);
    } catch (e) {
      setTasanVaroitus(null);
      setViestit([e.message]);
      return;
    }
    const tasan = tasatulokset(ampujat, koko);
    if (tasan.length && !ohitaTasan) {
      setTasanVaroitus(tasan.map(([p, q]) => `${p}. ${ampujat[p - 1].nimi} ja ${q}. ${ampujat[q - 1].nimi}`));
      return;
    }
    setTasanVaroitus(null);
    const vanhat = finaali.filter((o) => o.sarja === sarjanNimi);
    if (vanhat.length && !window.confirm(`Sarjalla ${sarjanNimi} on jo kaavio. Korvataanko se (myös sen tulokset)?`)) return;
    tallennaSarja(sarjanNimi, ottelut, [`Sarjan ${sarjanNimi} ${koko} parasta on kaaviossa. Kirjaa tulokset ja tallenna: voittajat siirtyvät seuraavalle kierrokselle.`]);
  };

  return (
    <Sivu otsikko="Finaali" kuvaus="Pudotuspelikaavio sarjan parhaista. Näkyy yleisölle Finaali-sivulla heti tallennuksen jälkeen.">
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      {viestit.map((v) => <Viesti key={v}>{v}</Viesti>)}
      <Paneeli otsikko="Luo kaavio">
        <div className="grid gap-3 md:grid-cols-3">
          <Kentta otsikko="Sarja">
            <select className={kenttaLuokka} value={sarja} onChange={(e) => { setSarja(e.target.value); setTasanVaroitus(null); }}>
              {sarjat.map((s) => <option key={s} value={s}>{s}</option>)}
              <option value={KAIKKI}>Kaikki sarjat yhdessä</option>
            </select>
          </Kentta>
          <Kentta otsikko="Finaaliin pääsee">
            <select className={kenttaLuokka} value={koko} onChange={(e) => { setKoko(Number(e.target.value)); setTasanVaroitus(null); }}>
              {KOOT.map((k) => <option key={k} value={k}>{k} ampujaa</option>)}
            </select>
          </Kentta>
          <div className="flex items-end"><Button disabled={kiireinen} onClick={() => luo(false)}>Luo kaavio</Button></div>
        </div>
        <p className="mt-2 text-xs text-[hsl(var(--muted-foreground))]">Järjestys on tulosjärjestys ratkot mukaan lukien: ratko tasatulokset ensin Ratkot ja sijat -sivulla. Ensimmäinen kierros on paras vastaan heikoin.</p>
        {tasanVaroitus ? (
          <Viesti tyyppi="varoitus" className="mt-3">
            Näillä on sama tulos eikä ratkoa: {tasanVaroitus.join('; ')}. Ratko ensin, tai luo kaavio silti tässä järjestyksessä.
            <div className="mt-2"><Button size="sm" variant="outline" disabled={kiireinen} onClick={() => luo(true)}>Luo silti</Button></div>
          </Viesti>
        ) : null}
      </Paneeli>
      {!kaaviot.length ? <Viesti>Kaaviota ei ole vielä tehty.</Viesti> : kaaviot.map((nimi) => (
        <Kaavio key={`${nimi}:${versiot[nimi] || 0}`} sarja={nimi} kiireinen={kiireinen}
          ottelut={finaali.filter((o) => o.sarja === nimi)}
          tallenna={(lista) => {
            const { ottelut, viestit: v } = paivitaSarja(lista);
            return tallennaSarja(nimi, ottelut, v);
          }}
          poista={() => {
            if (window.confirm(`Poistetaanko sarjan ${nimi} kaavio tuloksineen?`)) tallennaSarja(nimi, []);
          }} />
      ))}
    </Sivu>
  );
}
