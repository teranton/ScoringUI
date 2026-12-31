// src/hallinta/HallintaApp.jsx
// Järjestäjien hallinta tietokantaversiolle: korvaa taulukon ja ScoringLibin valikot (kilpailun luonti,
// asetukset, osallistujat ja tuonnit, ryhmät, aikataulu, tulossyöttö ja ratkot, joukkueet, saapuminen,
// käyttöoikeudet). Tiedot tulevat tietovarastosta (data/varasto.js): tietokannan API tai malli selaimessa.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays, ClipboardList, Swords, Smartphone, Send, Cog, Contact, History, ImageIcon, LayoutGrid, ListChecks, LogOut, Medal, Shuffle, Target, Trophy, UserCheck, Users
} from 'lucide-react';
import { haeVarasto } from './data/varasto.js';
import { automaattisellaAikataululla } from './data/automaattinenAikataulu.js';
import { OikeusVirhe } from './data/virheet.js';
import { useReitti, reitti } from './reititys.js';
import { saa } from './logiikka/oikeudet.js';
import { Latautuu, Viesti } from './komponentit/Yhteiset.jsx';
import { Button } from '../components/ui/button';
import { cn } from '../lib/utils';
import Kirjautuminen from './nakymat/Kirjautuminen.jsx';
import KilpailuLista from './nakymat/KilpailuLista.jsx';
import UusiKilpailu from './nakymat/UusiKilpailu.jsx';
import Yleiskatsaus from './nakymat/Yleiskatsaus.jsx';
import Asetukset from './nakymat/Asetukset.jsx';
import Radat from './nakymat/Radat.jsx';
import Osallistujat from './nakymat/Osallistujat.jsx';
import Ryhmat from './nakymat/Ryhmat.jsx';
import Aikataulu from './nakymat/Aikataulu.jsx';
import Tulossyotto from './nakymat/Tulossyotto.jsx';
import Ratkot from './nakymat/Ratkot.jsx';
import Joukkueet from './nakymat/Joukkueet.jsx';
import Saapuminen from './nakymat/Saapuminen.jsx';
import Kayttajat from './nakymat/Kayttajat.jsx';
import Muutosloki from './nakymat/Muutosloki.jsx';
import Seurat from './nakymat/Seurat.jsx';
import Jarjestajat from './nakymat/Jarjestajat.jsx';
import Ampujat from './nakymat/Ampujat.jsx';
import KutsunVastaanotto from './nakymat/KutsunVastaanotto.jsx';
import Mobiilikirjaus from './nakymat/Mobiilikirjaus.jsx';
import Kiti from './nakymat/Kiti.jsx';
import Ranking from './nakymat/Ranking.jsx';
import Finaali from './nakymat/Finaali.jsx';
import Materiaalit from './nakymat/Materiaalit.jsx';

// Rankingkaudella (tyyppi RANKING) ei ole ratoja, osallistujia eikä aikataulua: vain osiot, joilla on ranking: true.
const OSIOT = [
  { avain: 'ranking', nimi: 'Ranking', Ikoni: Trophy, toiminto: 'asetukset', Nakyma: Ranking, ranking: true, vainRanking: true },
  { avain: 'yleiskatsaus', nimi: 'Yleiskatsaus', Ikoni: LayoutGrid, toiminto: 'nayta', Nakyma: Yleiskatsaus },
  { avain: 'asetukset', nimi: 'Asetukset', Ikoni: Cog, toiminto: 'asetukset', Nakyma: Asetukset },
  { avain: 'radat', nimi: 'Radat ja asemat', Ikoni: Target, toiminto: 'asetukset', Nakyma: Radat },
  { avain: 'materiaalit', nimi: 'Logot ja ohjeet', Ikoni: ImageIcon, toiminto: 'asetukset', Nakyma: Materiaalit },
  { avain: 'osallistujat', nimi: 'Osallistujat', Ikoni: Contact, toiminto: 'osallistujat', Nakyma: Osallistujat },
  { avain: 'ryhmat', nimi: 'Arvonta ja ryhmät', Ikoni: Shuffle, toiminto: 'ryhmat', Nakyma: Ryhmat },
  { avain: 'aikataulu', nimi: 'Aikataulu', Ikoni: CalendarDays, toiminto: 'aikataulu', Nakyma: Aikataulu },
  { avain: 'tulokset', nimi: 'Tulossyöttö', Ikoni: ClipboardList, toiminto: 'tulokset', Nakyma: Tulossyotto },
  { avain: 'mobiili', nimi: 'Mobiilikirjaus', Ikoni: Smartphone, toiminto: 'mobiili', Nakyma: Mobiilikirjaus },
  { avain: 'ratkot', nimi: 'Ratkot ja sijat', Ikoni: Medal, toiminto: 'ratkot', Nakyma: Ratkot },
  { avain: 'finaali', nimi: 'Finaali', Ikoni: Swords, toiminto: 'finaali', Nakyma: Finaali },
  { avain: 'joukkueet', nimi: 'Joukkueet', Ikoni: Users, toiminto: 'joukkueet', Nakyma: Joukkueet },
  { avain: 'saapuminen', nimi: 'Saapuminen', Ikoni: UserCheck, toiminto: 'saapuminen', Nakyma: Saapuminen },
  { avain: 'kiti', nimi: 'Kiti', Ikoni: Send, toiminto: 'kiti', Nakyma: Kiti },
  { avain: 'kayttajat', nimi: 'Käyttöoikeudet', Ikoni: ListChecks, toiminto: 'kayttajat', Nakyma: Kayttajat, ranking: true },
  { avain: 'loki', nimi: 'Muutosloki', Ikoni: History, toiminto: 'nayta', Nakyma: Muutosloki, ranking: true }
];

/** Kilpailun kaikki tiedot kerralla; näkymät päivittävät paikallista kopiota tallennuksen jälkeen. */
function useKilpailu(varasto, id) {
  const [kisa, setKisa] = useState(null);
  const [virhe, setVirhe] = useState('');
  const lataa = useCallback(async () => {
    try {
      setVirhe('');
      setKisa(await varasto.kilpailu(id));
    } catch (e) {
      setVirhe(e.message);
    }
  }, [varasto, id]);
  // Työtila avataan kilpailun avaimella (key), joten toinen kilpailu alkaa tyhjästä tilasta.
  useEffect(() => {
    varasto.kilpailu(id).then(setKisa).catch((e) => setVirhe(e.message));
  }, [varasto, id]);
  return { kisa, setKisa, lataa, virhe };
}

function KilpailuTyotila({ varasto, istunto, kilpailuId, osio }) {
  const { kisa, setKisa, lataa, virhe } = useKilpailu(varasto, kilpailuId);
  // Automaattinen aikataulu (AIKATAULU_AUTOMAATTINEN): näkymät saavat varaston, joka päivittää aikataulun
  // osallistujien, ryhmien ja aikataulun asetusten muutosten jälkeen. Kisa ennen muutosta luetaan tilasta
  // päivitysfunktiolla (palauttaa saman arvon, joten mikään ei muutu), koska varasto luodaan kerran.
  const [aikatauluViesti, setAikatauluViesti] = useState(null);
  const nakymanVarasto = useMemo(() => automaattisellaAikataululla(varasto, {
    // Varalla aikaraja: jos tila ei vastaa (näkymä suljettu), muutos tehdään ilman automaattista päivitystä.
    nykyinen: () => new Promise((valmis) => { setKisa((x) => { valmis(x); return x; }); setTimeout(() => valmis(null), 1000); }),
    asetaKisa: setKisa, ilmoita: setAikatauluViesti
  }), [varasto, setKisa]);
  const sallitut = useMemo(() => {
    if (!kisa) return [];
    const ranking = kisa.kilpailu.tyyppi === 'RANKING';
    return OSIOT.filter((o) => (ranking ? o.ranking : !o.vainRanking) && saa(kisa.rooli, o.toiminto, { paakayttaja: istunto.paakayttaja }));
  }, [kisa, istunto]);
  if (virhe) return <Viesti tyyppi="virhe">{virhe}</Viesti>;
  if (!kisa) return <Latautuu />;
  const valittu = sallitut.find((o) => o.avain === osio) || sallitut[0];
  const { Nakyma } = valittu;
  return (
    <div className="grid gap-6 lg:grid-cols-[14rem_1fr] print:block">
      <nav aria-label="Kilpailun osiot" className="print:hidden -mx-4 overflow-x-auto px-4 lg:mx-0 lg:overflow-visible lg:px-0">
        <div className="mb-3 hidden lg:block">
          <a href={reitti()} className="text-xs text-[hsl(var(--muted-foreground))] hover:underline">← Kaikki kilpailut</a>
          <p className="mt-1 font-semibold leading-tight">{kisa.kilpailu.nimi}</p>
        </div>
        <ul className="flex gap-1 lg:flex-col">
          {sallitut.map(({ avain, nimi, Ikoni }) => (
            <li key={avain}>
              <a
                href={reitti('k', kilpailuId, avain)}
                aria-current={avain === valittu.avain ? 'page' : undefined}
                className={cn('flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm',
                  avain === valittu.avain ? 'bg-[hsl(var(--primary))] text-white' : 'hover:bg-[hsl(var(--muted))]')}
              >
                <Ikoni className="h-4 w-4" aria-hidden /> {nimi}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <main className="min-w-0">
        {aikatauluViesti ? (
          <div className="mb-4 print:hidden">
            <Viesti tyyppi={aikatauluViesti.tyyppi}>
              {aikatauluViesti.teksti}{' '}
              {valittu.avain !== 'aikataulu' ? <a className="underline" href={reitti('k', kilpailuId, 'aikataulu')}>Avaa aikataulu</a> : null}{' '}
              <button type="button" className="underline" onClick={() => setAikatauluViesti(null)}>Sulje</button>
            </Viesti>
          </div>
        ) : null}
        <Nakyma varasto={nakymanVarasto} kisa={kisa} setKisa={setKisa} lataa={lataa} istunto={istunto} />
      </main>
    </div>
  );
}

export default function HallintaApp() {
  const varasto = useMemo(() => haeVarasto(), []);
  const r = useReitti();
  const [istunto, setIstunto] = useState(undefined);
  const [virhe, setVirhe] = useState('');
  // Istunto vanheni kesken työn: kirjautuminen näytetään näkymän päällä, joten sivu ja keskeneräinen syöttö säilyvät.
  const [vanhentunut, setVanhentunut] = useState(false);
  // Lataus epäonnistui vanhentuneen istunnon takia: näkymät avataan uudelleen kirjautumisen jälkeen. Pelkkä
  // epäonnistunut tallennus ei avaa, jotta syöttö säilyy ja sen voi tallentaa uudelleen.
  const latausKesken = useRef(false);
  const [uusinta, setUusinta] = useState(0);

  useEffect(() => {
    varasto.istunto().then(setIstunto).catch((e) => { setVirhe(e.message); setIstunto(null); });
  }, [varasto]);

  useEffect(() => varasto.kunIstuntoVanhenee(({ luku } = {}) => {
    if (luku) latausKesken.current = true;
    setVanhentunut(true);
  }), [varasto]);

  const ulos = async () => {
    try {
      await varasto.kirjauduUlos();
    } catch (e) {
      // Katkos tai palvelinvirhe: eväste voi olla yhä voimassa, joten selain ei näytä uloskirjautunutta.
      if (!(e instanceof OikeusVirhe)) {
        setVirhe(`Uloskirjautuminen epäonnistui: ${e.message}`);
        return;
      }
    }
    setVirhe('');
    setVanhentunut(false);
    setIstunto(null);
  };

  const kirjautunut = (uusi) => {
    if (latausKesken.current) {
      latausKesken.current = false;
      setUusinta((n) => n + 1);
    }
    setVanhentunut(false);
    setIstunto(uusi);
  };

  return (
    <div className="min-h-screen bg-[hsl(var(--background))] text-[hsl(var(--foreground))]">
      <header className="border-b border-[hsl(var(--border))] bg-[#1a4a75] text-white print:hidden">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <a href={reitti()} className="flex items-center gap-2 font-semibold">
            <Trophy className="h-5 w-5" aria-hidden /> TT Tulospalvelu · Hallinta
          </a>
          {istunto ? (
            <div className="flex items-center gap-3 text-sm">
              <span className="hidden sm:inline">{istunto.sahkoposti}</span>
              <Button size="sm" variant="secondary" onClick={ulos}><LogOut className="h-4 w-4" aria-hidden /> Kirjaudu ulos</Button>
            </div>
          ) : null}
        </div>
      </header>
      {varasto.tyyppi === 'malli' ? (
        <div className="bg-amber-100 px-4 py-1.5 text-center text-xs text-amber-900 print:hidden">
          Esikatselu: tiedot tallentuvat vain tähän selaimeen. Tietokanta otetaan käyttöön myöhemmin.
        </div>
      ) : null}
      <div key={`${istunto?.sahkoposti || ''}:${uusinta}`} className="mx-auto max-w-7xl px-4 py-6 print:max-w-none print:p-0">
        {virhe ? <Viesti tyyppi="virhe" className="mb-4">{virhe}</Viesti> : null}
        {istunto === undefined ? <Latautuu />
          : !istunto ? <Kirjautuminen varasto={varasto} onKirjautunut={kirjautunut} kutsu={r.sivu === 'kutsu' ? r : null} />
            : r.sivu === 'kutsu' ? <KutsunVastaanotto istunto={istunto} kutsu={r} onUlos={ulos} />
            : r.sivu === 'uusi' ? (istunto.saaLuoda ? <UusiKilpailu key={r.lahde} varasto={varasto} istunto={istunto} lahde={r.lahde} /> : <Viesti tyyppi="virhe">Kilpailun luonti vaatii pääkäyttäjän hyväksynnän.</Viesti>)
              : r.sivu === 'seurat' ? <Seurat varasto={varasto} istunto={istunto} />
              : r.sivu === 'jarjestajat' ? <Jarjestajat varasto={varasto} istunto={istunto} />
              : r.sivu === 'ampujat' ? <Ampujat key={r.haku} varasto={varasto} istunto={istunto} haku={r.haku} />
              : r.sivu === 'kilpailu' ? <KilpailuTyotila key={r.kilpailuId} varasto={varasto} istunto={istunto} kilpailuId={r.kilpailuId} osio={r.osio} />
                : <KilpailuLista varasto={varasto} istunto={istunto} />}
      </div>
      {istunto && vanhentunut ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 px-4 py-16" role="dialog" aria-modal="true" aria-label="Kirjaudu uudelleen">
          <div className="w-full max-w-md">
            <Kirjautuminen varasto={varasto} onKirjautunut={kirjautunut} vanhentunut={istunto.sahkoposti} />
            <div className="mt-3 text-center">
              <Button size="sm" variant="secondary" onClick={ulos}><LogOut className="h-4 w-4" aria-hidden /> Kirjaudu ulos</Button>
            </div>
            {virhe ? <Viesti tyyppi="virhe" className="mt-3">{virhe}</Viesti> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
