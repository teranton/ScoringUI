// Tulosteet ilman Sheetsiä ja Slidesia (tulosteet.html): tuloskortit, numerolaput, palkintojakolista, aikataulu ja
// tulosluettelo kilpailun tiedoista. Sivu avataan järjestäjän näkymästä osoitteella
// /tulosteet.html?kisa=<id>&tuloste=kortit|numerolaput|palkinnot|aikataulu|tulokset;
// ?demo=compak|sporting|fitasc|esp näyttää keksityn kilpailun. Esikatselu näytöllä, Tulosta avaa selaimen
// tulostusikkunan (PDF: "Tallenna PDF-tiedostona"); sivun koko ja suunta tulevat @page-säännöstä.
import { useEffect, useMemo, useState } from 'react';
import { AmpujaKorttiSivu, CompakKortti, RyhmaKortti } from './Kortit.jsx';
import { AikatauluTuloste, Numerolaput, Palkintolista, TulosLuettelo } from './Muut.jsx';
import { lataaTulosteData } from './lataus.js';
import { DEMO_NIMET, DEMO_POHJAT, demoPohja } from './demo.js';
import { PohjaNumerolaput } from './Pohja.jsx';
import { pohjanSivu } from './pohja.js';
import PohjaPaneeli from './PohjaPaneeli.jsx';
import { haePohja, haePohjat } from './pohjat.js';
import {
  aikataulunTuloste, ampujaKorttiSivut, compakKortit, numerolaput, oletusKortti, onRyhmittain, palkintolista, parsiNumerot, ryhmaKorttiTyot, tulosLuettelo
} from './malli.js';
import './tulosteet.css';

const TULOSTEET = [
  { avain: 'kortit', nimi: 'Tuloskortit' },
  { avain: 'numerolaput', nimi: 'Numerolaput' },
  { avain: 'palkinnot', nimi: 'Palkintojako' },
  { avain: 'aikataulu', nimi: 'Aikataulu' },
  { avain: 'tulokset', nimi: 'Tulokset' }
];
const KORTIT = [
  { avain: 'compak', nimi: 'Compak-radan kortti (25 ampujaa)' },
  { avain: 'ryhma', nimi: 'Ryhmäkortti (rivi per ampuja)' },
  { avain: 'ampuja', nimi: 'Ampujakortit (rivi per asema, 6 sivulla)' }
];
const JARJESTYKSET = [
  { avain: 'paiva', nimi: 'Päivä, ryhmä, layout' },
  { avain: 'ryhma', nimi: 'Ryhmä, layout' },
  { avain: 'layout', nimi: 'Layout, ryhmä' }
];

function lueOsoite() {
  const p = new URLSearchParams(window.location.search);
  return { kisa: p.get('kisa') || '', demo: p.get('demo') || '', tuloste: p.get('tuloste') || 'kortit', kortti: p.get('kortti') || '', pohja: p.get('pohja') || '' };
}

// Sivun koko ja suunta tulosteen mukaan; selain lukee @page-säännön vain tyylisivulta, joten se vaihdetaan tässä.
// Aikataulu ja tulokset: vaaka, kun rinnakkaisia ratoja tai layoutien sarakkeita on paljon.
function sivuSaanto(tuloste, lappuKoko, pohja, vaakaLista = false) {
  if (tuloste === 'numerolaput' && pohja) return `@page { size: A4 ${pohjanSivu(pohja, lappuKoko).suunta}; margin: 0; }`;
  const lista = ['palkinnot', 'aikataulu', 'tulokset'].includes(tuloste);
  const pysty = (lista && !vaakaLista) || (tuloste === 'numerolaput' && lappuKoko === 'A5');
  return `@page { size: A4 ${pysty ? 'portrait' : 'landscape'}; margin: ${lista ? '12mm' : '0'}; }`;
}

function Valinta({ otsikko, arvo, setArvo, vaihtoehdot }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-slate-700">{otsikko}</span>
      <select className="rounded border border-slate-300 bg-white px-2 py-1" value={arvo} onChange={(e) => setArvo(e.target.value)}>
        {vaihtoehdot.map((v) => <option key={v.avain} value={v.avain}>{v.nimi}</option>)}
      </select>
    </label>
  );
}

function Teksti({ otsikko, arvo, setArvo, vihje }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-slate-700">{otsikko}</span>
      <input className="w-40 rounded border border-slate-300 px-2 py-1" value={arvo} placeholder={vihje} onChange={(e) => setArvo(e.target.value)} />
    </label>
  );
}

export default function TulosteetApp() {
  const [osoite] = useState(lueOsoite);
  const [data, setData] = useState(null);
  const [virhe, setVirhe] = useState('');
  const [tuloste, setTuloste] = useState(TULOSTEET.some((t) => t.avain === osoite.tuloste) ? osoite.tuloste : 'kortit');
  const [kortti, setKortti] = useState(osoite.kortti);
  const [radat, setRadat] = useState(null);
  const [jarjestys, setJarjestys] = useState('paiva');
  const [ryhmaValinta, setRyhmaValinta] = useState('');
  const [nroValinta, setNroValinta] = useState('');
  const [lappuKoko, setLappuKoko] = useState('A4');
  const [tulostusaika, setTulostusaika] = useState(() => new Date());
  // Numerolappujen pohja: '' = oletuslappu, pohjan id, tai 'uusi' (tallentamaton kuvapohja).
  const demo = Boolean(osoite.demo || !osoite.kisa);
  const [pohjat, setPohjat] = useState(() => (demo ? DEMO_POHJAT : []));
  const [oletusPohja, setOletusPohja] = useState(null);
  const [pohjaValinta, setPohjaValinta] = useState(osoite.pohja);
  const [pohja, setPohjaTila] = useState(null);
  const [muutettu, setMuutettu] = useState(false);
  const [paneeliAuki, setPaneeliAuki] = useState(false);
  const [pohjaVirhe, setPohjaVirhe] = useState('');

  useEffect(() => {
    let voimassa = true;
    lataaTulosteData(osoite)
      .then((d) => { if (voimassa) setData(d); })
      .catch((e) => { if (voimassa) setVirhe(e.message); });
    return () => { voimassa = false; };
  }, [osoite]);

  // Kisan pohjat (vain nimet) heti, kun numerolaput avataan; oletuspohja valitaan, ellei osoite nimeä pohjaa.
  const pohjatHaettava = tuloste === 'numerolaput' && !demo;
  useEffect(() => {
    if (!pohjatHaettava) return undefined;
    let voimassa = true;
    haePohjat(osoite.kisa)
      .then((v) => {
        if (!voimassa) return;
        setPohjat(v.pohjat);
        setOletusPohja(v.oletus);
        if (v.oletus && osoite.pohja === '') setPohjaValinta((nyt) => nyt || String(v.oletus));
      })
      .catch((e) => { if (voimassa) setPohjaVirhe(e.message); });
    return () => { voimassa = false; };
  }, [pohjatHaettava, osoite]);

  useEffect(() => {
    if (!pohjaValinta || pohjaValinta === 'uusi') return undefined;
    let voimassa = true;
    (demo ? demoPohja(pohjaValinta) : haePohja(pohjaValinta).then((r) => r.pohja))
      .then((p) => { if (voimassa) { setPohjaTila(p); setMuutettu(false); setPohjaVirhe(''); } })
      .catch((e) => { if (voimassa) { setPohjaVirhe(e.message); setPohjaTila(null); } });
    return () => { voimassa = false; };
  }, [pohjaValinta, demo]);

  const valitsePohja = (arvo) => {
    setPohjaValinta(arvo);
    if (!arvo) { setPohjaTila(null); setMuutettu(false); }
  };
  const setPohja = (p, { uusi = false } = {}) => {
    setPohjaTila(p);
    setMuutettu(true);
    if (uusi) setPohjaValinta('uusi');
  };
  const pohjaTallennettu = (rivi) => {
    const { pohja: sisalto, ...tiedot } = rivi;
    setPohjat((nyt) => [...nyt.filter((p) => p.id !== tiedot.id), tiedot]);
    setPohjaTila(sisalto);
    setMuutettu(false);
    setPohjaValinta(String(tiedot.id));
  };

  useEffect(() => {
    if (data?.kisa?.nimi) document.title = `Tulosteet · ${data.kisa.nimi}`;
  }, [data]);

  useEffect(() => {
    const paivita = () => setTulostusaika(new Date());
    window.addEventListener('beforeprint', paivita);
    return () => window.removeEventListener('beforeprint', paivita);
  }, []);

  const korttiTyyppi = kortti || (data ? oletusKortti(data.kisa?.tyyppi, data.radat, { ryhmittain: onRyhmittain(data) }) : 'compak');
  const valinnat = useMemo(() => ({ radat, jarjestys, ryhmat: parsiNumerot(ryhmaValinta) }), [radat, jarjestys, ryhmaValinta]);

  // Aikataulu vaakaan, kun päivällä on yli kaksi rinnakkaista rataa tai yli viisi layoutia; tulokset yli neljällä layoutilla.
  const vaakaLista = useMemo(() => {
    if (!data) return false;
    const radat = Math.max(0, ...(aikataulunTuloste(data)?.paivat || []).map((p) => p.radat.length));
    if (tuloste === 'aikataulu') return onRyhmittain(data) || !Object.keys(data.aikataulu || {}).length ? radat > 5 : radat > 2;
    return tuloste === 'tulokset' && (data.radat || []).length > 4;
  }, [data, tuloste]);

  const sivut = useMemo(() => {
    if (!data) return null;
    const kisa = data.kisa;
    if (tuloste === 'numerolaput' && pohja) {
      return <PohjaNumerolaput kisa={kisa} laput={numerolaput(data, { nrot: parsiNumerot(nroValinta) })} pohja={pohja} koko={lappuKoko} />;
    }
    if (tuloste === 'numerolaput') {
      return <Numerolaput kisa={kisa} laput={numerolaput(data, { nrot: parsiNumerot(nroValinta) })} koko={lappuKoko} />;
    }
    if (tuloste === 'palkinnot') {
      return <Palkintolista kisa={kisa} osiot={palkintolista(data.tulokset, { highGunPoisSarjoista: data.asetukset?.highGunPoisSarjoista !== false })} tulostusaika={tulostusaika} />;
    }
    if (tuloste === 'aikataulu') return <AikatauluTuloste kisa={kisa} aikataulu={aikataulunTuloste(data)} tulostusaika={tulostusaika} vaaka={vaakaLista} />;
    if (tuloste === 'tulokset') {
      return <TulosLuettelo kisa={kisa} osiot={tulosLuettelo(data.tulokset)} radat={data.radat} tulostusaika={tulostusaika} vaaka={vaakaLista} />;
    }
    if (korttiTyyppi === 'compak') {
      return compakKortit(data, { radat }).map((k) => <CompakKortti key={k.avain} kisa={kisa} kortti={k} />);
    }
    if (korttiTyyppi === 'ampuja') {
      return ampujaKorttiSivut(data, valinnat).map((s) => (
        <AmpujaKorttiSivu key={s.avain} kisa={kisa} sivu={s} symboli={data.asetukset?.tyhjanSymboli || undefined} />
      ));
    }
    return ryhmaKorttiTyot(data, valinnat).map((t) => <RyhmaKortti key={t.avain} kisa={kisa} tyo={t} />);
  }, [data, tuloste, korttiTyyppi, radat, valinnat, nroValinta, lappuKoko, tulostusaika, pohja, vaakaLista]);

  const sivuja = Array.isArray(sivut) ? sivut.length : null;

  return (
    <div className="tulosteet-sovellus">
      <style>{sivuSaanto(tuloste, lappuKoko, pohja, vaakaLista)}</style>
      <header className="tulosteet-tyokalut">
        <div className="flex flex-wrap items-end gap-4">
          <div className="mr-4">
            <div className="text-xs uppercase tracking-wide text-slate-500">Tulosteet{osoite.demo || !osoite.kisa ? ' · demo-data' : ''}</div>
            <div className="text-lg font-semibold">{data?.kisa?.nimi || (virhe ? 'Virhe' : 'Ladataan…')}</div>
          </div>
          <Valinta otsikko="Tuloste" arvo={tuloste} setArvo={setTuloste} vaihtoehdot={TULOSTEET} />
          {tuloste === 'kortit' && (
            <Valinta otsikko="Kortti" arvo={korttiTyyppi} setArvo={setKortti} vaihtoehdot={KORTIT} />
          )}
          {tuloste === 'kortit' && korttiTyyppi !== 'compak' && (
            <>
              <Valinta otsikko="Järjestys" arvo={jarjestys} setArvo={setJarjestys} vaihtoehdot={JARJESTYKSET} />
              <Teksti otsikko="Ryhmät" arvo={ryhmaValinta} setArvo={setRyhmaValinta} vihje="kaikki, tai 1-4, 7" />
            </>
          )}
          {tuloste === 'numerolaput' && (
            <>
              <Valinta otsikko="Koko" arvo={lappuKoko} setArvo={setLappuKoko}
                vaihtoehdot={[{ avain: 'A4', nimi: 'A4 (1 sivulla)' }, { avain: 'A5', nimi: 'A5 (2 A4-sivulla)' }]} />
              <Teksti otsikko="Lähtönumerot" arvo={nroValinta} setArvo={setNroValinta} vihje="kaikki, tai 1-20, 25" />
              <Valinta otsikko="Pohja" arvo={pohjaValinta} setArvo={valitsePohja} vaihtoehdot={[
                { avain: '', nimi: 'Oletuslappu' },
                ...pohjat.map((p) => ({
                  avain: String(p.id),
                  nimi: `${p.nimi}${p.lahde === 'SLIDES' ? ' (Slides)' : ''}${p.kilpailu_id ? '' : ' · yhteinen'}${String(p.id) === String(oletusPohja) ? ' · oletus' : ''}`
                })),
                ...(pohjaValinta === 'uusi' ? [{ avain: 'uusi', nimi: 'Uusi kuvapohja (tallentamatta)' }] : [])
              ]} />
              <button type="button" className="rounded border border-slate-400 px-3 py-1 text-sm" onClick={() => setPaneeliAuki((a) => !a)}>
                {paneeliAuki ? 'Sulje pohjat' : 'Pohjat…'}
              </button>
            </>
          )}
          <button type="button" className="rounded bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            disabled={!data || sivuja === 0} onClick={() => window.print()}>
            Tulosta / PDF
          </button>
        </div>
        {tuloste === 'kortit' && data?.radat?.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-3 text-sm">
            {data.radat.map((r) => {
              const valittu = !radat || radat.includes(r.nro);
              return (
                <label key={r.nro} className="flex items-center gap-1">
                  <input type="checkbox" checked={valittu} onChange={() => {
                    const kaikki = data.radat.map((x) => x.nro);
                    const nyt = radat || kaikki;
                    const uusi = valittu ? nyt.filter((n) => n !== r.nro) : [...nyt, r.nro].sort((a, b) => a - b);
                    setRadat(uusi.length === kaikki.length ? null : uusi);
                  }} />
                  {r.nimi || `Rata ${r.nro}`}
                </label>
              );
            })}
          </div>
        )}
        <div className="mt-2 text-xs text-slate-500">
          {sivuja !== null && `${sivuja} sivua. `}
          Tulosta 100 %:n koossa (ei sovitusta sivulle), ylä- ja alatunnisteet pois.
          {!osoite.kisa && ` Demot: ${DEMO_NIMET.map((n) => `?demo=${n}`).join(', ')}.`}
        </div>
        {tuloste === 'numerolaput' && paneeliAuki && (
          <PohjaPaneeli kisaId={demo ? null : osoite.kisa} pohjat={pohjat} oletus={oletusPohja} valittu={pohjaValinta}
            pohja={pohja} setPohja={setPohja} muutettu={muutettu} onTallennettu={pohjaTallennettu}
            onPoistettu={(id) => { setPohjat((nyt) => nyt.filter((p) => p.id !== id)); valitsePohja(''); }}
            onOletus={setOletusPohja} />
        )}
        {tuloste === 'numerolaput' && muutettu && !paneeliAuki && <div className="mt-2 text-xs text-amber-700">Pohjassa on tallentamattomia muutoksia.</div>}
        {pohjaVirhe && <div className="mt-2 text-sm text-red-700">{pohjaVirhe}</div>}
        {virhe && <div className="mt-2 text-sm text-red-700">{virhe}</div>}
      </header>
      <main className="tulosteet-sivut">{sivut}</main>
    </div>
  );
}
