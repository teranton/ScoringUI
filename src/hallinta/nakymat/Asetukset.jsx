// src/hallinta/nakymat/Asetukset.jsx
// Kilpailun perustiedot ja asetukset (korvaa KISANSPEKSIT-välilehden ja kilpailurekisterin rivin).
// Avaimet ovat samat kuin taulukossa, joten julkisen puolen jäsentimet lukevat ne sellaisinaan.
// Asetukset tasoittain (logiikka/asetukset.js TASOT): taso näkyy värinä ja nimenä, tasot 3 ja 4 ovat suljettuina.
import { useMemo, useState } from 'react';
import { Button } from '../../components/ui/button';
import { asetustenVirheet, tasotTyypille } from '../logiikka/asetukset.js';
import { RistiriitaVirhe } from '../data/virheet.js';
import { saa } from '../logiikka/oikeudet.js';
import { reitti } from '../reititys.js';
import { Kentta, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { kenttaLuokka, useToiminto } from '../komponentit/apu.js';

// Tason väri (vihreä, sininen, harmaa, tumma harmaa) otsikkokaistassa; nimi ja numero kertovat tason myös ilman väriä.
const TASON_KAISTA = {
  1: 'bg-[#b6d7a8] text-[#274e13]',
  2: 'bg-[#9fc5e8] text-[#0b3a63]',
  3: 'bg-[#d8d8d8] text-[#333333]',
  4: 'bg-[#999999] text-white'
};

function TasonOtsikko({ taso }) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <span className="font-semibold">{taso.taso} · {taso.nimi}</span>
      <span className="text-sm opacity-80">{taso.ohje}</span>
    </span>
  );
}

function Taso({ taso, children, virheita }) {
  const [auki, setAuki] = useState(!!virheita);
  // Virhe avaa tason (tilan säätö renderöinnissä, kuten Reactin ohje neuvoo; ei efektiä).
  if (virheita && !auki) setAuki(true);
  const kaista = `rounded-t-xl px-4 py-2 ${TASON_KAISTA[taso.taso]}`;
  const runko = <div className="space-y-5 p-4">{children}</div>;
  if (taso.auki) {
    return (
      <section className="rounded-xl border border-[hsl(var(--border))] bg-white shadow-sm" aria-label={taso.nimi}>
        <div className={kaista}><TasonOtsikko taso={taso} /></div>
        {runko}
      </section>
    );
  }
  // Suljettu taso avautuu napista; virheellinen arvo avaa sen, jotta virhe näkyy. Tila pidetään Reactissa, jotta
  // taso ei sulkeudu kesken muokkauksen, kun virhe korjataan.
  return (
    <details className="group rounded-xl border border-[hsl(var(--border))] bg-white shadow-sm" open={auki}
      onToggle={(e) => setAuki(e.currentTarget.open)}>
      <summary className={`${kaista} cursor-pointer list-none rounded-b-xl group-open:rounded-b-none`}>
        <span className="flex items-center gap-2"><span aria-hidden className="inline-block w-3 group-open:hidden">+</span><span aria-hidden className="hidden w-3 group-open:inline-block">−</span><TasonOtsikko taso={taso} /></span>
      </summary>
      {runko}
    </details>
  );
}

function syote(kuvaus, arvo, muuta) {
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

function Osio({ nimi, children }) {
  return (
    <div>
      {nimi ? <h3 className="mb-2 text-sm font-semibold text-[hsl(var(--muted-foreground))]">{nimi}</h3> : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </div>
  );
}

export default function Asetukset({ varasto, kisa, setKisa, istunto }) {
  const { kilpailu } = kisa;
  const [perus, setPerus] = useState(() => ({ nimi: kilpailu.nimi, alku: kilpailu.alku, loppu: kilpailu.loppu, paikka: kilpailu.paikka || '', jarjestaja: kilpailu.jarjestaja || '', piilotettu: !!kilpailu.piilotettu, joukkuekisa: !!kilpailu.joukkuekisa, testi: !!kilpailu.testi }));
  const [asetukset, setAsetukset] = useState(() => ({ ...kilpailu.asetukset }));
  const [ok, setOk] = useState('');
  const { kiireinen, virhe, setVirhe, aja } = useToiminto();
  const tasot = useMemo(() => tasotTyypille(kilpailu.tyyppi), [kilpailu.tyyppi]);
  // Vain tälle lajille näkyvät asetukset tarkistetaan: piilotetun avaimen vanha arvo ei saa estää tallennusta näkymättä.
  const naytetyt = useMemo(() => new Set(tasot.flatMap((t) => t.osiot.flatMap((o) => o.asetukset.map((a) => a.avain)))), [tasot]);
  const virheet = Object.fromEntries(Object.entries(asetustenVirheet(asetukset)).filter(([k]) => naytetyt.has(k)));
  const muuttuneet = Object.keys(asetukset).filter((k) => (asetukset[k] ?? '') !== (kilpailu.asetukset[k] ?? ''));
  const perusMuuttui = Object.keys(perus).some((k) => perus[k] !== (k === 'paikka' || k === 'jarjestaja' ? kilpailu[k] || '' : kilpailu[k] ?? (typeof perus[k] === 'boolean' ? false : '')));

  const tallenna = () => aja(async () => {
    setOk('');
    const muutos = { ...perus, asetukset: Object.fromEntries(muuttuneet.map((k) => [k, asetukset[k]])) };
    try {
      const k = await varasto.paivitaKilpailu(kilpailu.id, muutos, kilpailu.versio);
      setKisa((x) => ({ ...x, kilpailu: k }));
      setOk('Tallennettu.');
    } catch (e) {
      if (e instanceof RistiriitaVirhe) {
        setVirhe(`${e.message} Omat muutoksesi ovat yhä lomakkeella: lataa sivu nähdäksesi toisen muutokset.`);
        return;
      }
      throw e;
    }
  });

  const asetaPerus = (k) => (e) => setPerus((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  return (
    <Sivu otsikko="Asetukset" kuvaus="Kilpailun tiedot ja asetukset. Tyhjä kenttä käyttää oletusta."
      toiminnot={<Button onClick={tallenna} disabled={kiireinen || Object.keys(virheet).length > 0 || (!muuttuneet.length && !perusMuuttui)}>Tallenna</Button>}>
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      <Viesti tyyppi="ok">{ok}</Viesti>
      {tasot.map((t) => (
        <Taso key={t.taso} taso={t} virheita={t.osiot.some((o) => o.asetukset.some((a) => virheet[a.avain]))}>
          {t.taso === 1 ? (
            <Osio nimi="Kilpailu">
              <Kentta otsikko="Nimi" className="lg:col-span-2"><input className={kenttaLuokka} value={perus.nimi} onChange={asetaPerus('nimi')} /></Kentta>
              <Kentta otsikko="Paikka"><input className={kenttaLuokka} value={perus.paikka} onChange={asetaPerus('paikka')} /></Kentta>
              <Kentta otsikko="Alkaa"><input className={kenttaLuokka} type="date" value={perus.alku} onChange={asetaPerus('alku')} /></Kentta>
              <Kentta otsikko="Päättyy"><input className={kenttaLuokka} type="date" value={perus.loppu} onChange={asetaPerus('loppu')} /></Kentta>
              <Kentta otsikko="Järjestäjä"><input className={kenttaLuokka} value={perus.jarjestaja} onChange={asetaPerus('jarjestaja')} /></Kentta>
              <div className="flex flex-col justify-end gap-2 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" checked={perus.piilotettu} onChange={asetaPerus('piilotettu')} /> Piilotettu yleisöltä</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={perus.joukkuekisa} onChange={asetaPerus('joukkuekisa')} /> Joukkuekilpailu</label>
                <label className="flex items-center gap-2" title={kilpailu.testikopio ? 'Kilpailuun on kopioitu toisen kilpailun ampujat, joten se pysyy testikilpailuna.' : undefined}>
                  <input type="checkbox" checked={perus.testi} onChange={asetaPerus('testi')} disabled={!!kilpailu.testikopio && perus.testi} /> Testikilpailu{kilpailu.testikopio ? ' (kopio ampujineen)' : ''}
                </label>
              </div>
            </Osio>
          ) : null}
          {t.taso === 4 ? <Viesti tyyppi="varoitus">Nämä kirjoittaa kisan luonti tai toiminto (aikataulu, mobiilikirjaus). Muuta vain, jos tiedät mitä teet.</Viesti> : null}
          {t.osiot.map((o) => (
            <Osio key={o.nimi} nimi={t.osiot.length > 1 || t.taso === 1 ? o.nimi : ''}>
              {o.asetukset.map((a) => (
                <Kentta key={a.avain} otsikko={a.selite} ohje={a.ohje} virhe={virheet[a.avain]}>
                  {syote(a, asetukset[a.avain] ?? '', (v) => setAsetukset((x) => ({ ...x, [a.avain]: v })))}
                </Kentta>
              ))}
            </Osio>
          ))}
        </Taso>
      ))}
      {saa(kisa.rooli, 'poista', { paakayttaja: istunto?.paakayttaja }) ? <Poisto varasto={varasto} kilpailu={kilpailu} /> : null}
    </Sivu>
  );
}

// Testikilpailun poisto (omistaja tai pääkäyttäjä). Palvelin tarkistaa samat ehdot: testiksi tallennettu, ei taulukosta
// tuotu, ja vahvistukseksi kilpailun nimi. Poisto vie kaiken kilpailun tiedon, myös muutoslokin, eikä sitä voi perua.
function Poisto({ varasto, kilpailu }) {
  const [vahvistus, setVahvistus] = useState('');
  const { kiireinen, virhe, aja } = useToiminto();
  const nimiOikein = vahvistus.trim() === String(kilpailu.nimi).trim();
  const poista = () => aja(async () => {
    await varasto.poistaKilpailu(kilpailu.id, vahvistus);
    window.location.hash = reitti();
  });
  return (
    <section className="space-y-3 rounded-xl border border-rose-200 bg-white p-4 shadow-sm" aria-label="Poista kilpailu">
      <h2 className="font-semibold text-rose-800">Poista kilpailu</h2>
      {kilpailu.sheet_id ? <p className="text-sm">Taulukosta tuotua kilpailua ei voi poistaa.</p>
        : !kilpailu.testi ? <p className="text-sm">Vain testikilpailun voi poistaa. Merkitse kilpailu testikilpailuksi yllä ja tallenna.</p>
          : (
            <>
              <p className="text-sm">Poistaa kilpailun ja kaikki sen tiedot: osallistujat, tulokset, ryhmät, aikataulun, mobiilikirjauksen,
                ladatut tiedostot ja muutoslokin. Poistoa ei voi perua.</p>
              <Kentta otsikko={`Kirjoita kilpailun nimi vahvistukseksi: ${kilpailu.nimi}`}>
                <input className={kenttaLuokka} value={vahvistus} onChange={(e) => setVahvistus(e.target.value)} autoComplete="off" />
              </Kentta>
              <Button className="bg-rose-700 text-white hover:bg-rose-800" onClick={poista} disabled={kiireinen || !nimiOikein}>Poista kilpailu pysyvästi</Button>
              <Viesti tyyppi="virhe">{virhe}</Viesti>
            </>
          )}
    </section>
  );
}
