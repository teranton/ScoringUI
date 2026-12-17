// Julkinen ratanäkymä Compak ryhmittäin (AIKATAULU_MALLI = GROUPS): layoutin puhelimen tilanne ryhmäkorteista
// (MOBIILI Layout N): vuorossa olevan ryhmän kortit, seuraava ryhmä ja ampuneet ryhmät. Lukee puhelimen ottamien layoutien
// (MOBIILI_LAITTEET-rivi) ja valitun layoutin välilehdet sekä MOBIILI_LAITTEET (paperitila) yhdellä api/kisa.js-haulla
// lukijatilillä; oletuksena näkyy layout, jolla on ryhmä vuorossa tai viimeisin merkintä (yhden radan kisa jatkuu layoutilta
// toiselle). Laitteen tunnuksia ei näytetä (api julkisetSarakkeet).
import { useMemo, useState } from 'react';
import useLiveData from './hooks/useLiveData';
import AmpujaRivi from './kirjaus/AmpujaRivi.jsx';
import { parseCsvRows } from './utils/csv';
import { LAITTEET_VALILEHTI, lueAika, lueRadanLaitteet } from './utils/mobiiliLive';
import {
  aktiivinenLayout, compakLayoutit, haettavatLayoutit, korttiValmis, layoutLiveTila, layoutValilehti, lueLayoutKortit
} from './utils/layoutLive';
import { haeTekstit } from './i18n';

const kello = (aika) => aika.toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const TYHJA = '-'.repeat(25);

export default function LiveLayoutit({ sheetId, speksitRivit, aikataulut, laitteetCsv, naytaJono, locale }) {
  const tx = haeTekstit('liveRadat', locale);
  const aikatauluRivit = useMemo(
    () => aikataulut.map(({ nimi, raw }) => ({ nimi, rivit: parseCsvRows(raw || '') })),
    [aikataulut]
  );
  const layoutit = useMemo(() => compakLayoutit(speksitRivit), [speksitRivit]);
  const [valittu, setValittu] = useState(null);
  const [auto, setAuto] = useState(null);
  const [kaikkiAmpuneet, setKaikkiAmpuneet] = useState(false);
  // Haettavat layoutit kisasivun MOBIILI_LAITTEET-tiedosta (päivittyy kisasivun mukana), ei tämän haun omasta: muuten
  // nimilista vaihtuisi haun tuloksesta ja haku alkaisi alusta.
  const laiteRadat = useMemo(() => lueRadanLaitteet(laitteetCsv).map((r) => r.sarake), [laitteetCsv]);
  const haettavat = useMemo(() => haettavatLayoutit(layoutit, laiteRadat, valittu), [layoutit, laiteRadat, valittu]);
  const nimet = useMemo(() => (haettavat.length > 0 ? [...haettavat.map((l) => layoutValilehti(l.nro)), LAITTEET_VALILEHTI] : []), [haettavat]);
  const { data, virhe, haettu } = useLiveData(sheetId, nimet);
  const korttiTiedot = useMemo(() => Object.fromEntries(haettavat.map((l) => [l.nro, lueLayoutKortit(data?.[layoutValilehti(l.nro)] || '', l)])),
    [haettavat, data]);
  const tilat = useMemo(() => Object.fromEntries(haettavat.map((l) => [l.nro,
    layoutLiveTila({ speksitRivit, aikataulut: aikatauluRivit, layout: l, kortit: korttiTiedot[l.nro].kortit })])),
  [haettavat, speksitRivit, aikatauluRivit, korttiTiedot]);
  // Ilman valintaa näkymä seuraa layoutia, jolla on ryhmä vuorossa, eikä hypi rinnakkaisten layoutien välillä.
  const autoNro = aktiivinenLayout(haettavat.length > 0 ? haettavat : layoutit, korttiTiedot, auto, (n) => Boolean(tilat[n]?.vuorossa));
  if (valittu === null && data && autoNro !== auto) {
    setAuto(autoNro);
    setKaikkiAmpuneet(false);
  }
  const nro = layoutit.some((l) => l.nro === valittu) ? valittu : autoNro;
  const layout = layoutit.find((l) => l.nro === nro) || null;
  const tiedot = korttiTiedot[nro] || { kortit: {}, nimet: {}, viimeisin: null };
  const tila = tilat[nro] || (layout ? layoutLiveTila({ speksitRivit, aikataulut: aikatauluRivit, layout, kortit: {} }) : null);
  const laitteetLive = data?.[LAITTEET_VALILEHTI] ?? laitteetCsv;
  const paperilla = useMemo(() => lueRadanLaitteet(laitteetLive).find((r) => r.sarake === nro)?.paperilla || '', [laitteetLive, nro]);

  if (!layout || !tila) return null;
  const ryhmaOtsikko = (r) => `${tx.squad} ${r.ryhma}${naytaJono && r.aika ? ` · ${r.aika}` : ''}`;
  const kortti = (n) => {
    const k = tiedot.kortit[n];
    return (
      <AmpujaRivi key={n} ampuja={{ nro: n, nimi: tiedot.nimet[n] || '' }} merkit={k?.merkit || TYHJA} lahetetty kohta={null}
        valmis={korttiValmis(k)} locale={locale} />
    );
  };
  const ladattu = Boolean(data);
  const eiKortteja = ladattu && tila.ryhmat.every((r) => r.ampujat.length === 0);
  const naytettavat = kaikkiAmpuneet ? tila.ampuneet : tila.ampuneet.slice(0, 1);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 text-slate-900">
      {layoutit.length > 1 && (
        <div className="flex w-full gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {layoutit.map((l) => (
            <button
              key={l.nro}
              type="button"
              onClick={() => { setValittu(l.nro); setKaikkiAmpuneet(false); }}
              className={`shrink-0 rounded-md border px-3 py-1 text-sm ${l.nro === nro ? 'border-[#1e3a5f] bg-[#1e3a5f] text-white' : 'border-slate-300 bg-white'}`}
            >
              {tx.layout} {l.nro}
            </button>
          ))}
        </div>
      )}
      <section className="overflow-hidden rounded-lg bg-slate-100">
        <header className="flex items-baseline gap-2 bg-[#1e3a5f] px-3 py-2 text-white">
          <h2 className="min-w-0 flex-1 truncate font-bold sm:text-lg">{tx.layout} {layout.nro}{layout.nimi ? ` · ${layout.nimi}` : ''}</h2>
        </header>

        {!ladattu && !virhe && <p className="p-4">{tx.loading}</p>}
        {virhe && <p className="bg-rose-50 px-3 py-2 text-sm text-rose-700">{tx.error}</p>}

        {ladattu && (
          <div className="flex flex-col gap-1 px-2 py-2 sm:gap-2">
            {paperilla && (
              <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-950">
                {tx.onPaper.replace('{aika}', lueAika(paperilla) ? ` (${lueAika(paperilla).kello})` : '')}
              </p>
            )}
            {tila.ryhmat.length === 0 && <p className="rounded bg-white p-3 text-sm">{tx.noSquads}</p>}
            {eiKortteja && tila.ryhmat.length > 0 && <p className="rounded bg-white p-3 text-sm">{tx.noScores}</p>}
            {tila.kaikkiAmmuttu && <p className="rounded bg-white p-3 font-semibold text-green-800">{tx.allSquadsDone}</p>}

            {tila.vuorossa && (
              <>
                <div className="text-sm font-semibold">{ryhmaOtsikko(tila.vuorossa)}</div>
                {tila.vuorossa.ampujat.map(kortti)}
              </>
            )}
            {naytaJono && tila.seuraava && !paperilla && (
              <div className="rounded-lg bg-white px-2 py-1 text-sm">
                <span className="mr-2 text-xs font-semibold text-slate-500">{tx.next}</span>
                {ryhmaOtsikko(tila.seuraava)}
              </div>
            )}

            {tila.ampuneet.length > 0 && (
              <div className="mt-1 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 text-sm font-semibold">
                  {tx.finishedSquads} ({tila.ampuneet.length})
                  {tila.ampuneet.length > 1 && (
                    <button type="button" className="rounded border border-slate-400 bg-white px-3 py-1 font-normal" onClick={() => setKaikkiAmpuneet((v) => !v)}>
                      {kaikkiAmpuneet ? tx.showLatest : `${tx.showAll} (${tila.ampuneet.length})`}
                    </button>
                  )}
                </div>
                {naytettavat.map((r) => (
                  <div key={r.ryhma} className="flex flex-col gap-1 sm:gap-2">
                    <div className="text-xs font-semibold text-slate-600">{ryhmaOtsikko(r)}</div>
                    {r.ampujat.map(kortti)}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
      <p className="text-center text-xs text-[hsl(var(--muted-foreground))]">
        {[
          tx.delay,
          haettu ? `${tx.fetched} ${kello(haettu)}` : '',
          tiedot.viimeisin ? `${tx.lastScore} ${tiedot.viimeisin.kello}` : ''
        ].filter(Boolean).join(' · ')}
      </p>
    </div>
  );
}
