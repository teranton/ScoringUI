// Julkinen ratanäkymä: Compak-radan tilanne mobiilikirjauksen korteista kuten kirjauslaitteen näytöllä (seuraava, linjan
// kortit, ampuneet), ilman nappeja ja ilman asemarivin numeroita ja nimiä: tulosrivit riittävät. Lukee MOBIILI Rata N- ja MOBIILI_LAITTEET-
// välilehdet api/kisa.js:n kautta lukijatilillä, joten CDN:n välimuisti (käynnissä olevan kisan mobiilivälilehdet 10 s) pitää Google-haut vähäisinä
// katsojien määrästä riippumatta. Näkymä on noin 15–30 s laitetta jäljessä. Kirjauksen allekirjoitettu linkki ei
// ole koskaan tämä julkinen näkymä.
import { useMemo, useState } from 'react';
import useLiveData from './hooks/useLiveData';
import AmpujaRivi from './kirjaus/AmpujaRivi.jsx';
import { merkitOf } from './kirjaus/kortit.js';
import { parseCsvRows } from './utils/csv';
import { LAITTEET_VALILEHTI, lueAika, lueRadanKortit, lueRadanLaitteet, mobiiliValilehti, radanLiveTila } from './utils/mobiiliLive';
import { haeTekstit } from './i18n';

const VALMIITA_ALUKSI = 5;
// Seuraavan jälkeen tulevat koko nimellä: hiiri päällä (tietokone) tai napautus (puhelin) avaa listan.
const JONOSSA_AUKI = 5;

const kello = (aika) => aika.toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

// aikataulut: [{ nimi, raw }] järjestyksessä Aikataulu, Aikataulu La, Aikataulu Su (olemassa olevat välilehdet).
// naytaJono: aikataulu on julkinen (AIKATAULU_NAKYVYYS); muuten seuraavia ampujia ja aikoja ei näytetä.
export default function LiveRadat({ sheetId, speksitRivit, aikataulut, laitteetCsv, naytaJono, locale }) {
  const tx = haeTekstit('liveRadat', locale);
  const aikatauluRivit = useMemo(
    () => aikataulut.map(({ nimi, raw }) => ({ nimi, rivit: parseCsvRows(raw || '') })),
    [aikataulut]
  );
  const radat = useMemo(() => lueRadanLaitteet(laitteetCsv).map((r) => r.sarake), [laitteetCsv]);
  const [valittu, setValittu] = useState(null);
  const sarake = radat.includes(valittu) ? valittu : radat[0] ?? null;
  const [kaikkiValmiit, setKaikkiValmiit] = useState(false);
  const [jonoAuki, setJonoAuki] = useState(false);

  const nimet = useMemo(() => (sarake ? [mobiiliValilehti(sarake), LAITTEET_VALILEHTI] : []), [sarake]);
  const { data, virhe, haettu } = useLiveData(sheetId, nimet);
  const kortitCsv = data?.[mobiiliValilehti(sarake)] || '';
  const laitteetLive = data?.[LAITTEET_VALILEHTI] ?? laitteetCsv;
  const radanKortit = useMemo(() => lueRadanKortit(kortitCsv), [kortitCsv]);
  const laiteRivi = useMemo(() => lueRadanLaitteet(laitteetLive).find((r) => r.sarake === sarake) || null, [laitteetLive, sarake]);
  const linja = laiteRivi?.linja || null;
  const paperilla = laiteRivi?.paperilla || '';
  const tila = useMemo(() => (sarake ? radanLiveTila({
    speksitRivit, aikataulut: aikatauluRivit, sarake, kortit: radanKortit.kortit, korttiNimet: radanKortit.nimet, linja, paperilla
  }) : null), [speksitRivit, aikatauluRivit, sarake, radanKortit, linja, paperilla]);
  const rataNimi = (n) => {
    const nimi = n === sarake ? tila?.rataNimi : '';
    return `${tx.lane} ${n}${nimi ? ` · ${nimi}` : ''}`;
  };

  const valitsin = radat.length > 1 && (
    <div className="flex w-full gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {radat.map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => { setValittu(n); setKaikkiValmiit(false); }}
          className={`shrink-0 rounded-md border px-3 py-1 text-sm ${n === sarake ? 'border-[#1e3a5f] bg-[#1e3a5f] text-white' : 'border-slate-300 bg-white'}`}
        >
          {tx.lane} {n}
        </button>
      ))}
    </div>
  );

  if (!sarake || !tila) return null;
  const nimi = (nro) => tila.nimet[nro] || '';
  const kohta = tila.tilanne?.kohta || null;
  const seuraava = tila.tulevat[0];
  const naytettavatValmiit = kaikkiValmiit ? tila.valmiit : tila.valmiit.slice(0, VALMIITA_ALUKSI);
  const ladattu = Boolean(data);
  const eiKortteja = ladattu && Object.keys(radanKortit.kortit).length === 0;
  const kortti = (nro, valmis = false) => (
    <AmpujaRivi
      key={nro}
      ampuja={{ nro, nimi: nimi(nro) }}
      merkit={merkitOf(radanKortit.kortit, nro)}
      lahetetty
      kohta={kohta?.nro === nro ? kohta.i : null}
      sarja={kohta?.nro === nro ? tila.tilanne.vuoro : null}
      valmis={valmis}
      keskeyttanyt={tila.keskeyttaneet.includes(nro)}
      paperilla={tila.paperiValmiit.includes(nro)}
      paperillaTeksti={tx.finishedOnPaper}
    />
  );

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 text-slate-900">
      {valitsin}
      <section className="overflow-hidden rounded-lg bg-slate-100">
        <header className="flex items-baseline gap-2 bg-[#1e3a5f] px-3 py-2 text-white">
          <h2 className="min-w-0 flex-1 truncate font-bold sm:text-lg">{rataNimi(sarake)}</h2>
          {tila.ohjelma && <span className="shrink-0 text-xs opacity-80">{tx.program} {tila.ohjelma}</span>}
        </header>

        {!ladattu && !virhe && <p className="p-4">{tx.loading}</p>}
        {virhe && <p className="bg-rose-50 px-3 py-2 text-sm text-rose-700">{tx.error}</p>}

        {ladattu && (
          <>
            {naytaJono && seuraava && !tila.paperilla && (
              <div className="mx-2 mt-2 rounded-lg bg-white px-2 py-1 text-sm">
                <div className="flex items-center gap-2">
                  <span className="shrink-0 text-xs font-semibold text-slate-500">{tx.next}</span>
                  <span className="min-w-8 rounded bg-slate-200 px-1 text-center">{seuraava.nro}</span>
                  <span className="min-w-0 flex-1 truncate">{seuraava.nimi || nimi(seuraava.nro)}{seuraava.aika ? ` · ${seuraava.aika}` : ''}</span>
                </div>
                {tila.tulevat.length > 1 && (
                  <button
                    type="button"
                    aria-expanded={jonoAuki}
                    onClick={() => setJonoAuki((v) => !v)}
                    className="group block w-full text-left text-xs text-slate-500"
                  >
                    <span className={`${jonoAuki ? 'hidden' : 'flex group-hover:hidden'} items-center gap-1`}>
                      <span className="min-w-0 flex-1 truncate">
                        {tx.then} {tila.tulevat.slice(1, 4).map((a) => `${a.nro} ${(a.nimi || '').split(' ')[0]}`.trim()).join(', ')}{tila.tulevat.length > 4 ? ' …' : ''}
                      </span>
                      <span aria-hidden="true" className="shrink-0">▾</span>
                    </span>
                    <span className={`${jonoAuki ? 'flex' : 'hidden group-hover:flex'} flex-col gap-0.5 py-0.5`}>
                      <span className="flex items-center gap-1 font-semibold">
                        <span className="min-w-0 flex-1">{tx.then}</span>
                        <span aria-hidden="true" className="shrink-0 font-normal">▴</span>
                      </span>
                      {tila.tulevat.slice(1, 1 + JONOSSA_AUKI).map((a) => (
                        <span key={a.nro} className="flex items-center gap-2 text-slate-700">
                          <span className="min-w-8 rounded bg-slate-100 px-1 text-center">{a.nro}</span>
                          <span className="min-w-0 flex-1 truncate">{a.nimi || nimi(a.nro)}{a.aika ? ` · ${a.aika}` : ''}</span>
                        </span>
                      ))}
                    </span>
                  </button>
                )}
              </div>
            )}

            {tila.paperilla && (
              <p className="mx-2 mt-2 rounded-lg bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-950">
                {tx.onPaper.replace('{aika}', lueAika(tila.paperilla) ? ` (${lueAika(tila.paperilla).kello})` : '')}
              </p>
            )}
            <div className="flex flex-col gap-1 px-2 py-2 sm:gap-2">
              {eiKortteja && <p className="rounded bg-white p-3 text-sm">{tx.noScores}</p>}
              {tila.kesken && !eiKortteja && !tila.paperilla && <p className="rounded bg-white p-3 text-sm">{tx.noProgram}</p>}
              {tila.paperilla && tila.kesken?.length > 0 && <div className="text-sm font-semibold">{tx.unfinishedOnMobile}</div>}
              {!tila.kesken && !tila.tilanne && tila.jono.length === 0 && !eiKortteja && <p className="rounded bg-white p-3 text-sm">{tx.noQueue}</p>}
              {!tila.kesken && !tila.tilanne && tila.jono.length > 0 && <p className="rounded bg-white p-3 font-semibold text-green-800">{tx.allDone}</p>}
              {tila.linja.map((l) => kortti(l.nro))}
              {(tila.kesken || []).map((nro) => kortti(nro))}

              {tila.valmiit.length > 0 && (
                <div className="mt-1 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 text-sm font-semibold">
                    {tx.finished} ({tila.valmiit.length})
                    {tila.valmiit.length > VALMIITA_ALUKSI && (
                      <button type="button" className="rounded border border-slate-400 bg-white px-3 py-1 font-normal" onClick={() => setKaikkiValmiit((v) => !v)}>
                        {kaikkiValmiit ? tx.showLatest : `${tx.showAll} (${tila.valmiit.length})`}
                      </button>
                    )}
                  </div>
                  {naytettavatValmiit.map((nro) => kortti(nro, true))}
                </div>
              )}
            </div>
          </>
        )}
      </section>
      <p className="text-center text-xs text-[hsl(var(--muted-foreground))]">
        {[
          tx.delay,
          haettu ? `${tx.fetched} ${kello(haettu)}` : '',
          radanKortit.viimeisin ? `${tx.lastScore} ${radanKortit.viimeisin.kello}` : ''
        ].filter(Boolean).join(' · ')}
      </p>
    </div>
  );
}
