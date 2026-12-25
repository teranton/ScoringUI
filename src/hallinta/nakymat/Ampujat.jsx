// src/hallinta/nakymat/Ampujat.jsx
// Ampujan tulokset kisojen yli vuosittain (toiminto ampujahaku): haku nimellä tai Sportti-ID:llä. Ampuja on
// ampujarekisterin henkilö (api/_lib/ampujarekisteri.js): Sportti-ID:llä, muuten nimen ja seuran mukaan yhdistetty.
// Pääkäyttäjä näkee kaikki kisat ja päivittää rekisterin; muut näkevät kisat, joissa he ovat toimistossa tai omistajia.
import { useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { KILPAILUTYYPIT } from '../logiikka/kilpailuTyypit.js';
import { Latautuu, Merkki, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { kenttaLuokka, thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';
import { pvm } from '../logiikka/muotoilu.js';
import { reitti } from '../reititys.js';

const PAATELTY = {
  NIMI_SEURA: { teksti: 'nimi + seura', ohje: 'Sportti-ID päätelty: sama nimi ja seura kuin ampujalla, jolla on Sportti-ID.' },
  NIMI: { teksti: 'nimi', ohje: 'Sportti-ID päätelty nimestä: ainoa tämänniminen ampuja, jolla on Sportti-ID, eri seura.' },
  REKISTERI: { teksti: 'nimi + seura', ohje: 'Yhdistetty muihin kisoihin nimen ja seuran mukaan (ei Sportti-ID:tä).' }
};

/** Tulokset vuosittain, uusin vuosi ensin. */
function vuosittain(tulokset) {
  const vuodet = new Map();
  for (const t of tulokset) {
    const v = String(t.alku || '').slice(0, 4) || 'Ei päivää';
    if (!vuodet.has(v)) vuodet.set(v, []);
    vuodet.get(v).push(t);
  }
  return [...vuodet].sort(([a], [b]) => b.localeCompare(a));
}

function Tulos({ t }) {
  if (t.tila === 'PERUTTU') return <span className="text-[hsl(var(--muted-foreground))]">peruttu</span>;
  if (t.tulostila) return <span>{t.tulostila}</span>;
  if (t.tulos == null) return <span className="text-[hsl(var(--muted-foreground))]">–</span>;
  return <span className="font-semibold tabular-nums">{t.tulos}{t.maks ? <span className="font-normal text-[hsl(var(--muted-foreground))]">/{t.maks}</span> : null}</span>;
}

function Ampuja({ a }) {
  return (
    <Paneeli
      otsikko={a.nimi}
      toiminnot={(
        <div className="flex flex-wrap gap-2 text-xs">
          {a.sportti_id ? <Merkki>Sportti-ID {a.sportti_id}</Merkki> : <Merkki vari="keltainen">Ei Sportti-ID:tä</Merkki>}
          {!a.yhdistetty ? <Merkki vari="keltainen">Ei yhdistetty: samannimisiä ampujia</Merkki> : null}
          {a.seurat.length ? <Merkki>{a.seurat.join(', ')}</Merkki> : null}
        </div>
      )}
    >
      <div className="space-y-4">
        {vuosittain(a.tulokset).map(([vuosi, rivit]) => (
          <div key={vuosi}>
            <h3 className="mb-1 text-sm font-semibold">{vuosi} <span className="font-normal text-[hsl(var(--muted-foreground))]">· {rivit.length} {rivit.length === 1 ? 'kilpailu' : 'kilpailua'}</span></h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr>
                  <th className={thLuokka}>Päivä</th><th className={thLuokka}>Kilpailu</th><th className={thLuokka}>Laji</th>
                  <th className={thLuokka}>Sarja</th><th className={thLuokka}>Seura</th><th className={thLuokka}>Tulos</th>
                  <th className={thLuokka}>Sija sarjassa</th><th className={thLuokka}>Yhdistetty</th>
                </tr></thead>
                <tbody>{rivit.map((t) => (
                  <tr key={t.osallistuja_id} className="border-t border-[hsl(var(--border))]">
                    <td className={`${tdLuokka} whitespace-nowrap`}>{pvm(t.alku)}</td>
                    <td className={tdLuokka}>
                      <a className="hover:underline" href={reitti('k', t.kilpailu_id)}>{t.kilpailu}</a>
                      {t.nimi !== a.nimi ? <span className="text-[hsl(var(--muted-foreground))]"> · {t.nimi}</span> : null}
                    </td>
                    <td className={tdLuokka}>{KILPAILUTYYPIT[t.tyyppi]?.nimi || t.tyyppi}</td>
                    <td className={tdLuokka}>{t.sarja || '–'}</td>
                    <td className={tdLuokka}>{t.seura || '–'}</td>
                    <td className={tdLuokka}><Tulos t={t} /></td>
                    <td className={`${tdLuokka} tabular-nums`}>{t.sija ? `${t.sija}/${t.sarjassa}` : '–'}</td>
                    <td className={`${tdLuokka} text-xs`} title={PAATELTY[t.paatelty]?.ohje || 'Sportti-ID kisan tiedoissa.'}>
                      {t.paatelty ? <Merkki vari="keltainen">{PAATELTY[t.paatelty]?.teksti || t.paatelty}</Merkki> : a.yhdistetty ? 'Sportti-ID' : '–'}
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    </Paneeli>
  );
}

const TILASTON_RIVIT = [
  ['osallistujia', 'Osallistumisia (ilman testikisoja ja vapaita paikkoja)'],
  ['varmat', 'Sportti-ID kisan tiedoissa'],
  ['NIMI_SEURA', 'Sportti-ID päätelty nimestä ja seurasta'],
  ['NIMI', 'Sportti-ID päätelty nimestä (seura eri)'],
  ['REKISTERI', 'Ei Sportti-ID:tä, yhdistetty nimen ja seuran mukaan'],
  ['epaselvat', 'Ei yhdistetty: samannimisiä ampujia'],
  ['uusiaHenkiloita', 'Uusia ampujia rekisteriin'],
  ['muuttuvia', 'Muuttuvia linkkejä']
];

function Rekisteri({ varasto }) {
  const [tila, setTila] = useState(null);
  const [valmis, setValmis] = useState(false);
  const { kiireinen, virhe, setVirhe, aja } = useToiminto();
  useEffect(() => {
    varasto.ampujarekisteri().then(setTila).catch((e) => setVirhe(e.message));
  }, [varasto, setVirhe]);
  const paivita = () => aja(async () => {
    await varasto.paivitaAmpujarekisteri();
    setTila(await varasto.ampujarekisteri());
    setValmis(true);
  });
  return (
    <Paneeli
      otsikko="Ampujarekisteri"
      toiminnot={<Button size="sm" variant="outline" disabled={kiireinen || !tila || !tila.muuttuvia} onClick={paivita}><RefreshCw className="h-4 w-4" aria-hidden /> Päivitä rekisteri</Button>}
    >
      <p className="mb-2 text-sm text-[hsl(var(--muted-foreground))]">
        Osallistujien tallennus ja tuonti yhdistävät oman kisansa ampujat. Päivitä rekisteri yhdistää kaikkien kisojen
        ampujat kerralla. Päätelty Sportti-ID näkyy vain täällä: se ei mene kisan osallistujiin eikä Kitiin.
      </p>
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      {valmis ? <Viesti className="mb-2">Rekisteri päivitetty.</Viesti> : null}
      {!tila ? (virhe ? null : <Latautuu />) : (
        <table className="text-sm">
          <tbody>{TILASTON_RIVIT.map(([avain, selite]) => (
            <tr key={avain}><td className={tdLuokka}>{selite}</td><td className={`${tdLuokka} text-right tabular-nums`}>{tila[avain] ?? 0}</td></tr>
          ))}</tbody>
        </table>
      )}
    </Paneeli>
  );
}

export default function Ampujat({ varasto, istunto, haku: alkuhaku = '' }) {
  const [haku, setHaku] = useState(alkuhaku);
  const [tulos, setTulos] = useState(null);
  const { kiireinen, virhe, aja } = useToiminto();

  // Haku on osoitteessa (#/ampujat/<haku>), joten takaisin-nappi kisasta palaa samaan hakuun. Sivu avataan
  // haun avaimella (HallintaApp), joten uusi haku alkaa tyhjästä tilasta.
  useEffect(() => {
    if (alkuhaku) aja(async () => setTulos(await varasto.ampujahaku(alkuhaku)));
  }, [varasto, alkuhaku, aja]);

  const hae = (e) => {
    e.preventDefault();
    const h = haku.trim();
    if (h === alkuhaku) aja(async () => setTulos(await varasto.ampujahaku(h)));
    else window.location.hash = reitti('ampujat', h);
  };

  return (
    <Sivu
      otsikko="Ampujat"
      kuvaus={istunto.paakayttaja
        ? 'Ampujan tulokset kaikista kilpailuista vuosittain.'
        : 'Ampujan tulokset vuosittain kilpailuista, joissa olet kilpailutoimistossa tai omistaja.'}
      toiminnot={<Button asChild variant="outline"><a href={reitti()}>← Kilpailut</a></Button>}
    >
      <form className="flex gap-2" onSubmit={hae}>
        <input className={kenttaLuokka} value={haku} onChange={(e) => setHaku(e.target.value)} placeholder="Nimi tai Sportti-ID"
          aria-label="Nimi tai Sportti-ID" minLength={3} required />
        <Button type="submit" disabled={kiireinen}><Search className="h-4 w-4" aria-hidden /> Hae</Button>
      </form>
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      {kiireinen ? <Latautuu teksti="Haetaan…" /> : null}
      {tulos && !kiireinen ? (
        tulos.ampujat.length ? (
          <>
            {tulos.rajattu ? <Viesti>Osumia on enemmän kuin näytetään. Tarkenna hakua.</Viesti> : null}
            {tulos.ampujat.map((a) => <Ampuja key={a.avain} a={a} />)}
          </>
        ) : <Viesti>Ei osumia.</Viesti>
      ) : null}
      {istunto.paakayttaja ? <Rekisteri varasto={varasto} /> : null}
    </Sivu>
  );
}
