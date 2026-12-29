// src/hallinta/nakymat/Aikataulu.jsx
// Aikataulu (korvaa "Luo aikataulu" ja "Compak aikataulu" -valikot). Ryhmäaikataulu lasketaan asetuksista
// kuten ScoringLibissä; Compak linja ScoringLibin Compak aikataulu -lomakkeen valinnoilla (logiikka/compakAikataulu.js).
// Esikatselu ensin, sitten tallennus. Aloitustuomari merkitään napauttamalla nimeä (taulukon korostus, U+200B).
import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { aikataulunPaikat, paivienNimet, ryhmaAikataulu, linjanNumerot, vaihdaLinjanPaikat } from '../logiikka/aikataulu.js';
import { COMPAK_OLETUKSET, compakAikataulu } from '../logiikka/compakAikataulu.js';
import { reitti } from '../reititys.js';
import { Kentta, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { kenttaLuokka, thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';
import { KOROSTUSVARIT, korostusVarit, tallennetutKorostukset, vaihdaKorostus } from '../../utils/ryhmaNakyma.js';

// Lomakkeen valinnat tallennetaan aikataulun kanssa kisan asetukseen COMPAK_AIKATAULU_VALINNAT (JSON), jotta
// uudelleenlasku toisella koneella käyttää samoja. Tallentamattomat muutokset muistetaan selaimessa.
export const VALINTA_ASETUS = 'COMPAK_AIKATAULU_VALINNAT';
const valintaAvain = (id) => `tt-hallinta-compak-aikataulu:${id}`;
// Linjan sarjakorostukset muistetaan selaimessa kisoittain (kuten julkisen sivun ryhmien muokkauksessa).
const korostusAvain = (id) => `tt-hallinta-linja-korostus:${id}`;
// Selaimen tulostus (Ctrl+P): vain radat rinnakkain vaakasivulla, korostusvärit mukana (hallinta.css .aikataulu-tuloste).
// Tulostuksessa flex eikä grid: Firefox ei pilko ruudukkoa sivuille, vaan siirtää sen kokonaan seuraavalle sivulle.
const TULOSTESARAKKEET = { 1: 'print:basis-full', 2: 'print:basis-[calc(50%-0.5rem)]', 3: 'print:basis-[calc(33.333%-0.5rem)]', 4: 'print:basis-[calc(25%-0.5rem)]' };
const TULOSTESIVU = '@media print { @page { size: A4 landscape; margin: 8mm; } }';

function lueKorostukset(id) {
  try { return tallennetutKorostukset(JSON.parse(localStorage.getItem(korostusAvain(id)) || '[]')); } catch { return []; }
}
const eiTuomaroivatSarjat = (a) => new Set(String(a?.['Ei tuomaroivat:'] || '').split(',').map((x) => x.trim()).filter(Boolean));

/** Sarjojen korostusnapit: linjan ampujien sarjat ja määrät, ei tuomaroivat violetilla. */
function Korostukset({ paikat, kisa, korostetut, setKorostetut }) {
  const henkilo = new Map(kisa.osallistujat.map((o) => [String(o.id), o]));
  const ampujat = new Set(paikat.filter((p) => p.osallistujaId != null).map((p) => String(p.osallistujaId)));
  const maarat = new Map();
  for (const id of ampujat) {
    const sarja = henkilo.get(id)?.sarja;
    if (sarja) maarat.set(sarja, (maarat.get(sarja) || 0) + 1);
  }
  const sarjat = [...maarat].sort((x, y) => x[0].localeCompare(y[0], 'fi', { numeric: true }));
  if (!sarjat.length) return null;
  const voimassa = korostetut.filter((k) => maarat.has(k.sarja));
  const varit = korostusVarit(voimassa);
  const eiTuomaroivat = [...eiTuomaroivatSarjat(kisa.kilpailu.asetukset)].filter((x) => maarat.has(x));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-sm font-medium">Korosta sarjat</span>
      {sarjat.map(([sarja, maara]) => {
        const vari = varit.get(sarja);
        return (
          <button key={sarja} type="button" aria-pressed={Boolean(vari)} disabled={!vari && voimassa.length >= KOROSTUSVARIT.length}
            onClick={() => setKorostetut(vaihdaKorostus(voimassa, sarja))}
            className={`min-h-8 rounded-full border px-3 text-sm ${vari ? `${vari.merkki} border-transparent` : 'border-[hsl(var(--border))] bg-[hsl(var(--card))] disabled:opacity-50'}`}>
            {sarja} <span className="opacity-75">{maara}</span>
          </button>
        );
      })}
      {voimassa.length ? <Button size="sm" variant="ghost" onClick={() => setKorostetut([])}>Poista korostukset</Button> : null}
      {eiTuomaroivat.length ? (
        <span className="ml-2 flex items-center gap-1 text-xs text-[hsl(var(--muted-foreground))]">
          <span className="h-2.5 w-2.5 rounded-sm bg-violet-500" aria-hidden="true" /> ei tuomaroiva sarja ({eiTuomaroivat.join(', ')})
        </span>
      ) : null}
    </div>
  );
}
const jasenna = (teksti) => { try { return JSON.parse(teksti || '{}') || {}; } catch { return {}; } };
function lueValinnat(kilpailu) {
  let selain = {};
  try { selain = jasenna(localStorage.getItem(valintaAvain(kilpailu.id))); } catch { /* ei localStoragea */ }
  return { ...COMPAK_OLETUKSET, ...jasenna(kilpailu.asetukset?.[VALINTA_ASETUS]), ...selain };
}

function laske(kisa, valinnat) {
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
      // Compak ryhmittäin ampuu aina peräkkäin (ScoringLib: PERAKKAIN only), joten ALOITUSTAPA ei koske sitä.
      aloitustapa: a.ALOITUSTAPA === 'ASEMILTA' && kisa.kilpailu.tyyppi !== 'COMPAK' ? 'ASEMILTA' : 'PERAKKAIN',
      rinnakkain: parseInt(a.RATOJA_RINNAKKAIN, 10) || 0,
      paivienNimet: paivienNimet(a.ALKUPAIVA || kisa.kilpailu.alku, paivia)
    });
    return { malli: 'GROUPS', aikataulu, paikat: aikataulunPaikat(aikataulu, layoutit) };
  }
  // Kaksipäiväisessä jokainen päivä kiertää omat layouttinsa; lohkojako vaihtaa puolet toisena päivänä.
  const paivat = [...new Set(kisa.layoutit.map((l) => l.paiva || 1))].sort((x, y) => x - y);
  const paikat = paivat.flatMap((paiva, d) => {
    try {
      return compakAikataulu({
        ...valinnat, ampujat: mukana, layoutit: kisa.layoutit.filter((l) => (l.paiva || 1) === paiva), paiva, toinenPaiva: d > 0,
        alkuaika: a.ALOITUS_AIKA || '09:00', ampujanAika: a.AMPUJAN_AIKA || '3:20'
      });
    } catch (e) {
      throw new Error(paivat.length > 1 ? `Päivä ${paiva}: ${e.message}` : e.message, { cause: e });
    }
  });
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

function Valinta({ otsikko, ohje, arvo, aseta, vaihtoehdot }) {
  return (
    <Kentta otsikko={otsikko} ohje={ohje}>
      <select className={kenttaLuokka} value={String(arvo)} onChange={(e) => aseta(e.target.value)}>
        {vaihtoehdot.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
      </select>
    </Kentta>
  );
}

function Luku({ otsikko, ohje, arvo, aseta, min = 0 }) {
  return (
    <Kentta otsikko={otsikko} ohje={ohje}>
      <input type="number" min={min} className={kenttaLuokka} value={arvo} onChange={(e) => aseta(e.target.value === '' ? 0 : Number(e.target.value))} />
    </Kentta>
  );
}

/** ScoringLibin Compak aikataulu -lomakkeen valinnat. */
function CompakValinnat({ valinnat, aseta, kisa }) {
  const v = valinnat;
  const yksi = v.linjamalli === 'yksi';
  const layoutejaPaivassa = Math.max(...[...new Set(kisa.layoutit.map((l) => l.paiva || 1))].map((p) => kisa.layoutit.filter((l) => (l.paiva || 1) === p).length));
  const ratoja = yksi ? 1 : Math.max(1, Math.floor(layoutejaPaivassa / (v.kierrokset || 1)));
  const kyllaEi = [['false', 'Ei'], ['true', 'Kyllä']];
  return (
    <Paneeli otsikko="Linjan asetukset">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Valinta otsikko="Linjat" arvo={v.linjamalli} aseta={(x) => aseta({ linjamalli: x })} vaihtoehdot={[
          ['jaettu', 'Ampujat jaetaan radoille (jokaisella radalla oma linja)'],
          ['yksi', 'Yksi linja ampuu layoutit peräkkäin (pieni kisa)']]} />
        {!yksi ? <Valinta otsikko="Kierroksia per rata" ohje={`${ratoja} ratapaikkaa × ${v.kierrokset || 1} kierrosta = päivän layoutit. Esim. 100 kiekkoa kahdella radalla: 2.`}
          arvo={v.kierrokset || 1} aseta={(x) => aseta({ kierrokset: Number(x) })} vaihtoehdot={[['1', '1 (jokainen rata kerran)'], ['2', '2'], ['3', '3'], ['4', '4']]} /> : null}
        <Valinta otsikko="Kiertosuunta" arvo={v.suunta} aseta={(x) => aseta({ suunta: x })} vaihtoehdot={[['next', '1234 (seuraava)'], ['previous', '1432 (edellinen)']]} />
        <Valinta otsikko="Puolita ryhmä ja vaihda järjestys" arvo={v.puolitaVaihda} aseta={(x) => aseta({ puolitaVaihda: x === 'true' })} vaihtoehdot={kyllaEi} />
        <Luku otsikko="Siirrä aloitusrataa taaksepäin" arvo={v.siirto} aseta={(x) => aseta({ siirto: x })} min={undefined} />
        {ratoja === 8 ? <Valinta otsikko="Kierto" ohje="Lohkojaossa toinen päivä vaihtaa lohkot." arvo={v.tapa} aseta={(x) => aseta({ tapa: x })}
          vaihtoehdot={[['full', 'Täysi kierto (kaikki ryhmät kaikilla radoilla)'], ['split', 'Lohkojako (1–4 ja 5–8 erikseen)']]} /> : null}
        <Valinta otsikko="Vapaat numerot jonossa" ohje="Numeroinnin aukot jäävät paikoiksi myöhäisille ilmoittautujille." arvo={v.tyhjatNumerot}
          aseta={(x) => aseta({ tyhjatNumerot: x === 'true' })} vaihtoehdot={[['true', 'Kyllä'], ['false', 'Ei']]} />
        <Luku otsikko="Viimeinen ampuja ennen taukoa" ohje="Radan alusta laskien; 0 = ei taukoa." arvo={v.lounasJalkeen} aseta={(x) => aseta({ lounasJalkeen: x })} />
        <Luku otsikko="Tauon pituus (min)" arvo={v.lounasKesto} aseta={(x) => aseta({ lounasKesto: x })} />
        {(yksi ? !(parseInt(v.limitys, 10) > 0) : (v.kierrokset || 1) > 1) ? <Luku otsikko="Ratojen vaihdon kesto (min)"
          ohje={yksi ? 'Viimeisen ampujan vuoron jälkeen; seuraava layout alkaa tämän jälkeen.' : 'Viimeisen ampujan vuoron jälkeen; seuraava kierros alkaa kaikilla radoilla yhtä aikaa.'}
          arvo={v.vaihtoTauko} aseta={(x) => aseta({ vaihtoTauko: x })} /> : null}
        {yksi ? <Luku otsikko="Seuraava layout alkaa, kun näin monta on aloittanut edellisen" ohje="0 = layoutit peräkkäin." arvo={v.limitys} aseta={(x) => aseta({ limitys: x })} /> : null}
        {yksi ? <Luku otsikko="Seuraavalla layoutilla näin monta jonon ensimmäistä siirtyy loppuun" arvo={v.kierto} aseta={(x) => aseta({ kierto: x })} /> : null}
      </div>
    </Paneeli>
  );
}

function LinjaTaulu({ paikat, kisa, napauta, valittu, tila, setTila, kaikilla, setKaikilla, korostetut, setKorostetut }) {
  const nimet = new Map(kisa.osallistujat.map((o) => [String(o.id), o]));
  const varit = korostusVarit(korostetut);
  const eiTuomaroivat = eiTuomaroivatSarjat(kisa.kilpailu.asetukset);
  const layoutNimi = new Map(kisa.layoutit.map((l) => [l.nro, l.nimi]));
  const paivat = [...new Set(paikat.map((p) => p.paiva || 1))].sort((x, y) => x - y);
  return paivat.map((paiva) => {
    const omat = paikat.map((p, i) => ({ p, i })).filter(({ p }) => (p.paiva || 1) === paiva);
    const layoutit = [...new Set(omat.map(({ p }) => p.layoutNro))];
    return (
      <Paneeli key={paiva} otsikko={paivat.length > 1 ? `Päivä ${paiva}` : 'Linja'} className="aikataulu-tuloste print:break-before-auto">
        {paiva === paivat[0] ? <div className="print:hidden">
        <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
          <span className="text-xs text-[hsl(var(--muted-foreground))]">Napautus:</span>
          <label className="flex items-center gap-1"><input type="radio" checked={tila === 'siirto'} onChange={() => setTila('siirto')} /> Vaihda paikkaa</label>
          <label className="flex items-center gap-1"><input type="radio" checked={tila === 'tuomari'} onChange={() => setTila('tuomari')} /> Aloitustuomari</label>
          {tila === 'siirto' ? <label className="flex items-center gap-1"><input type="checkbox" checked={kaikilla} onChange={(e) => setKaikilla(e.target.checked)} /> Kaikilla radoilla</label> : null}
        </div>
        <div className="mb-2"><Korostukset paikat={paikat} kisa={kisa} korostetut={korostetut} setKorostetut={setKorostetut} /></div>
        <p className="mb-2 text-xs text-[hsl(var(--muted-foreground))]">{tila === 'siirto'
          ? `Napauta kahta ampujaa (tai ampujaa ja vapaata paikkaa): ${kaikilla
            ? 'numerot pysyvät paikoillaan ja ampujat vaihtavat numeroa, joten vaihto näkyy kaikilla radoilla ja säilyy uudelleenlaskussa'
            : 'he vaihtavat paikkaa vain tällä radalla ja vievät numeronsa mukanaan (poikkeus)'}. Aloitustuomari kulkee ampujan mukana.`
          : 'Napauta nimeä merkitäksesi aloitustuomarin (näkyy aikataulussa korostettuna).'}</p>
        </div> : null}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4 print:flex print:flex-wrap print:items-start print:gap-2">
          {layoutit.map((l) => (
            <div key={l} className={`min-w-0 print:grow-0 print:shrink-0 ${TULOSTESARAKKEET[Math.min(layoutit.length, 4)] || ''}`}>
              <p className="mb-1 text-sm font-medium">{layoutNimi.get(l) || `Rata ${l}`}</p>
              <table className="w-full text-sm print:text-[8pt] print:leading-tight"><tbody>
                {omat.filter(({ p }) => p.layoutNro === l).map(({ p, i }) => {
                  if (p.tauko) {
                    return (
                      <tr key={i} className="border-t border-[hsl(var(--border))] bg-sky-50 font-semibold text-sky-800">
                        <td className={`${tdLuokka} tabular-nums`}>{p.aika}</td><td className={tdLuokka} colSpan={2}>{p.teksti || 'TAUKO'}</td>
                      </tr>
                    );
                  }
                  // Taulukosta tuodulla rivillä voi olla pelkkä nimi ilman osallistujaa.
                  const o = p.osallistujaId != null ? nimet.get(String(p.osallistujaId)) : (p.nimi ? { nimi: p.nimi } : null);
                  const korostus = o?.sarja ? varit.get(o.sarja) : null;
                  const eiTuomaroiva = Boolean(o?.sarja) && eiTuomaroivat.has(o.sarja);
                  const rivi = valittu === i ? 'bg-[hsl(var(--primary))] text-white'
                    : `${korostus ? korostus.rivi.replace(/border-\S+ /, '') : eiTuomaroiva ? 'bg-violet-50' : ''}${p.tuomari ? ' font-semibold text-red-700' : ''}`;
                  const lisatiedot = o?.sarja || o?.seura ? (
                    <span className={`block text-xs ${valittu === i ? '' : 'text-[hsl(var(--muted-foreground))]'}`}>
                      {o.sarja ? <span className={korostus || eiTuomaroiva ? `rounded px-1 font-semibold ${korostus ? `${korostus.merkki}${eiTuomaroiva ? ' ring-2 ring-violet-500' : ''}` : 'bg-violet-600 text-white'}` : ''}
                        title={eiTuomaroiva ? 'Ei tuomaroiva sarja' : undefined}>{o.sarja}</span> : null}
                      {o.sarja && o.seura ? ' · ' : ''}{o.seura || ''}
                    </span>
                  ) : null;
                  return (
                    <tr key={i} className={`border-t border-[hsl(var(--border))] ${rivi}${eiTuomaroiva && korostus && valittu !== i ? ' shadow-[inset_4px_0_0_rgb(139_92_246)]' : ''}`}>
                      <td className={`${tdLuokka} tabular-nums`}>{p.aika}</td>
                      <td className={tdLuokka}>{p.numero ?? o?.numero ?? ''}</td>
                      <td className={tdLuokka}>
                        {o ? (
                          <button type="button" className="text-left hover:underline" title={tila === 'siirto' ? 'Vaihda paikkaa' : 'Aloitustuomari'} onClick={() => napauta(i)}>
                            {o.nimi}{p.tuomari ? ' (tuomari)' : ''}
                            {lisatiedot}
                          </button>
                        ) : tila === 'siirto' && valittu != null
                          ? <button type="button" className="text-left text-[hsl(var(--muted-foreground))] hover:underline" onClick={() => napauta(i)}>vapaa: siirrä tähän</button>
                          : <span className={valittu === i ? '' : 'text-[hsl(var(--muted-foreground))]'}>vapaa</span>}
                      </td>
                    </tr>
                  );
                })}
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
  const [muokattu, setMuokattu] = useState(null); // tallennettu linja, jonka paikkoja tai aloitustuomareita on muutettu
  const [tila, setTila] = useState('siirto'); // linjan napautus: siirto (vaihda paikkaa) tai tuomari
  const [kaikilla, setKaikilla] = useState(true);
  const [valittu, setValittu] = useState(null); // ensimmäinen napautettu rivi vaihdossa
  const [korostetut, setKorostetutTila] = useState(() => lueKorostukset(kisa.kilpailu.id));
  const setKorostetut = (lista) => {
    setKorostetutTila(lista);
    try { localStorage.setItem(korostusAvain(kisa.kilpailu.id), JSON.stringify(lista)); } catch { /* yksityinen tila */ }
  };
  const [valinnat, setValinnat] = useState(() => lueValinnat(kisa.kilpailu));
  const [laskuVirhe, setLaskuVirhe] = useState('');
  const [ok, setOk] = useState('');
  const { kiireinen, virhe, aja } = useToiminto();
  const a = kisa.kilpailu.asetukset;
  const ryhmittain = String(a.AIKATAULU_MALLI || '').toUpperCase() === 'GROUPS';
  // Tallennettu näytetään tallennetuista riveistä, ei uudelleen laskettuna (asetukset ovat voineet muuttua).
  const tallennettu = kisa.aikataulu.length
    ? { malli: kisa.aikataulu.some((p) => p.osallistujaId != null || p.tauko || p.numero != null) ? 'INLINE' : 'GROUPS', paikat: muokattu || kisa.aikataulu }
    : null;

  const asetaValinnat = (muutos) => {
    setValinnat((v) => {
      const uusi = { ...v, ...muutos };
      try { localStorage.setItem(valintaAvain(kisa.kilpailu.id), JSON.stringify(uusi)); } catch { /* yksityinen tila */ }
      return uusi;
    });
  };
  const luo = () => {
    setOk('');
    setValittu(null);
    try {
      setLaskuVirhe('');
      const uusi = laske(kisa, valinnat);
      // Aloitustuomarit säilyvät uudelleenlaskussa, kun sama ampuja on saman päivän samalla layoutilla
      // (esikatselun merkinnät ensin, sitten muokatut tai tallennetut).
      const vanhat = new Set((esikatselu?.paikat || muokattu || kisa.aikataulu).filter((p) => p.tuomari && p.osallistujaId != null).map((p) => `${p.paiva || 1}:${p.layoutNro}:${p.osallistujaId}`));
      if (uusi.paikat) uusi.paikat = uusi.paikat.map((p) => (vanhat.has(`${p.paiva || 1}:${p.layoutNro}:${p.osallistujaId}`) ? { ...p, tuomari: true } : p));
      setEsikatselu(uusi);
    } catch (e) {
      setLaskuVirhe(e.message);
    }
  };
  const muuta = (f) => {
    setOk('');
    if (esikatselu) setEsikatselu((e) => ({ ...e, paikat: f(e.paikat) }));
    else setMuokattu((m) => f(m || kisa.aikataulu));
  };
  const napauta = (i) => {
    if (tila === 'tuomari') return muuta((lista) => lista.map((p, j) => (j === i ? { ...p, tuomari: !p.tuomari } : p)));
    if (valittu == null) return setValittu(i);
    if (valittu !== i) muuta((lista) => vaihdaLinjanPaikat(lista, valittu, i, { kaikilla }));
    return setValittu(null);
  };
  const tallenna = (paikatTallennettavaksi, uusiLaskenta = false) => aja(async () => {
    // Kaikilla radoilla tehdyt vaihdot antavat ampujille paikan numeron (kuten taulukon pääsivu): numerot ensin,
    // koska tallennettu rivi lukee numeron osallistujalta.
    const numerot = linjanNumerot(paikatTallennettavaksi, kisa.osallistujat);
    if (numerot.length) {
      const osallistujat = await varasto.tallennaJarjestys(kisa.kilpailu.id, numerot);
      setKisa((x) => ({ ...x, osallistujat }));
    }
    let paikat;
    try {
      paikat = await varasto.tallennaAikataulu(kisa.kilpailu.id, paikatTallennettavaksi);
    } catch (e) {
      // Aikataulu ei tallentunut: vanhat numerot takaisin, ettei tallennettu linja näytä vaihdettuja numeroita.
      if (numerot.length) {
        const vanhat = new Map(kisa.osallistujat.map((o) => [String(o.id), o]));
        const palautetut = await varasto.tallennaJarjestys(kisa.kilpailu.id, numerot.map(({ id }) => ({ id, numero: vanhat.get(String(id))?.numero ?? null, ryhma: vanhat.get(String(id))?.ryhma ?? null }))).catch(() => null);
        if (palautetut) setKisa((x) => ({ ...x, osallistujat: palautetut }));
      }
      throw e;
    }
    setKisa((x) => ({ ...x, aikataulu: paikat }));
    if (uusiLaskenta && !ryhmittain) {
      const teksti = JSON.stringify(valinnat);
      if (kisa.kilpailu.asetukset?.[VALINTA_ASETUS] !== teksti) {
        const kilpailu = await varasto.paivitaKilpailu(kisa.kilpailu.id, { asetukset: { [VALINTA_ASETUS]: teksti } }, kisa.kilpailu.versio);
        setKisa((x) => ({ ...x, kilpailu: { ...x.kilpailu, ...kilpailu } }));
      }
      try { localStorage.removeItem(valintaAvain(kisa.kilpailu.id)); } catch { /* ei localStoragea */ }
    }
    setEsikatselu(null);
    setMuokattu(null);
    setValittu(null);
    setOk('Aikataulu tallennettu.');
  });
  const naytettava = esikatselu || tallennettu;

  return (
    <Sivu otsikko="Aikataulu"
      kuvaus={`Aloitus ${a.ALOITUS_AIKA || '09:00'}${ryhmittain ? `, lähtöväli ${a.RYHMAVALI || 15} min, tauko ${a.ISTUNTOTAUKO || 60} min` : `, ampujan aika ${a.AMPUJAN_AIKA || '3:20'}`}. Muuta asetuksista.`}
      toiminnot={<>
        <Button variant="outline" asChild><a href={reitti('k', kisa.kilpailu.id, 'asetukset')}>Asetukset</a></Button>
        <Button variant="outline" onClick={luo}>{kisa.aikataulu.length ? 'Laske uudelleen' : 'Laske aikataulu'}</Button>
        {esikatselu ? <Button onClick={() => tallenna(esikatselu.paikat, true)} disabled={kiireinen}>Tallenna aikataulu</Button> : null}
        {!esikatselu && muokattu ? <Button onClick={() => tallenna(muokattu)} disabled={kiireinen}>Tallenna muutokset</Button> : null}
      </>}>
      <div className="print:hidden">
        <Viesti tyyppi="virhe">{laskuVirhe || virhe}</Viesti>
        <Viesti tyyppi="ok">{ok}</Viesti>
      </div>
      {!ryhmittain ? <div className="print:hidden"><CompakValinnat valinnat={valinnat} aseta={asetaValinnat} kisa={kisa} /></div> : null}
      <p className="hidden print:block text-sm">{kisa.kilpailu.nimi}{kisa.kilpailu.paikka ? `, ${kisa.kilpailu.paikka}` : ''}</p>
      {naytettava && !naytettava.aikataulu && naytettava.malli !== 'GROUPS' ? <style>{TULOSTESIVU}</style> : null}
      {esikatselu ? <Viesti tyyppi="varoitus" className="print:hidden">Esikatselu: tallenna, jotta aikataulu näkyy yleisölle ja laitteille.</Viesti> : null}
      {!esikatselu && muokattu ? <Viesti tyyppi="varoitus" className="print:hidden">Paikkoja tai aloitustuomareita on muutettu: tallenna muutokset. Kaikilla radoilla tehdyt vaihdot vaihtavat ampujien numerot ja säilyvät, kun linja lasketaan uudelleen; yhden radan poikkeukset katoavat.</Viesti> : null}
      {!naytettava ? <Viesti>Aikataulua ei ole vielä tehty.</Viesti>
        : naytettava.aikataulu ? <RyhmaTaulu aikataulu={naytettava.aikataulu} kisa={kisa} />
          : naytettava.malli === 'GROUPS' ? <TallennettuRyhmaTaulu paikat={naytettava.paikat} kisa={kisa} />
            : <LinjaTaulu paikat={naytettava.paikat} kisa={kisa} napauta={napauta} valittu={valittu} tila={tila} setTila={(t) => { setTila(t); setValittu(null); }} kaikilla={kaikilla} setKaikilla={setKaikilla} korostetut={korostetut} setKorostetut={setKorostetut} />}
    </Sivu>
  );
}
