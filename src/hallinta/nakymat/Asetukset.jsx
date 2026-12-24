// src/hallinta/nakymat/Asetukset.jsx
// Kilpailun perustiedot ja asetukset (korvaa KISANSPEKSIT-välilehden ja kilpailurekisterin rivin).
// Avaimet ovat samat kuin taulukossa, joten julkisen puolen jäsentimet lukevat ne sellaisinaan.
import { useMemo, useState } from 'react';
import { Button } from '../../components/ui/button';
import { asetustenVirheet, osiotTyypille } from '../logiikka/asetukset.js';
import { RistiriitaVirhe } from '../data/virheet.js';
import { Kentta, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { kenttaLuokka, useToiminto } from '../komponentit/apu.js';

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

export default function Asetukset({ varasto, kisa, setKisa }) {
  const { kilpailu } = kisa;
  const [perus, setPerus] = useState(() => ({ nimi: kilpailu.nimi, alku: kilpailu.alku, loppu: kilpailu.loppu, paikka: kilpailu.paikka || '', piilotettu: !!kilpailu.piilotettu, joukkuekisa: !!kilpailu.joukkuekisa }));
  const [asetukset, setAsetukset] = useState(() => ({ ...kilpailu.asetukset }));
  const [ok, setOk] = useState('');
  const { kiireinen, virhe, setVirhe, aja } = useToiminto();
  const osiot = useMemo(() => osiotTyypille(kilpailu.tyyppi), [kilpailu.tyyppi]);
  const virheet = asetustenVirheet(asetukset);
  const muuttuneet = Object.keys(asetukset).filter((k) => (asetukset[k] ?? '') !== (kilpailu.asetukset[k] ?? ''));
  const perusMuuttui = Object.keys(perus).some((k) => perus[k] !== (k === 'paikka' ? kilpailu.paikka || '' : kilpailu[k] ?? (typeof perus[k] === 'boolean' ? false : '')));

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
      <Paneeli otsikko="Kilpailu">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Kentta otsikko="Nimi" className="lg:col-span-2"><input className={kenttaLuokka} value={perus.nimi} onChange={asetaPerus('nimi')} /></Kentta>
          <Kentta otsikko="Paikka"><input className={kenttaLuokka} value={perus.paikka} onChange={asetaPerus('paikka')} /></Kentta>
          <Kentta otsikko="Alkaa"><input className={kenttaLuokka} type="date" value={perus.alku} onChange={asetaPerus('alku')} /></Kentta>
          <Kentta otsikko="Päättyy"><input className={kenttaLuokka} type="date" value={perus.loppu} onChange={asetaPerus('loppu')} /></Kentta>
          <div className="flex flex-col justify-end gap-2 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={perus.piilotettu} onChange={asetaPerus('piilotettu')} /> Piilotettu yleisöltä</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={perus.joukkuekisa} onChange={asetaPerus('joukkuekisa')} /> Joukkuekilpailu</label>
          </div>
        </div>
      </Paneeli>
      {osiot.map((o) => (
        <Paneeli key={o.nimi} otsikko={o.nimi}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {o.asetukset.map((a) => (
              <Kentta key={a.avain} otsikko={a.selite} ohje={a.ohje} virhe={virheet[a.avain]}>
                {syote(a, asetukset[a.avain] ?? '', (v) => setAsetukset((x) => ({ ...x, [a.avain]: v })))}
              </Kentta>
            ))}
          </div>
        </Paneeli>
      ))}
    </Sivu>
  );
}
