// src/RankingTulokset.jsx
// Kauden ranking: kokonaispisteet ja kisakohtaiset pisteet, suodatus yhdistetyillä sarjoilla.
// Kaksi näkymää: kortit (ampuja kerrallaan auki) ja taulukko (kaikkien kisatulokset rinnakkain vertailua varten).
import { useMemo, useState } from 'react';
import { LayoutList, Table2 } from 'lucide-react';
import { parseCsvRows } from './utils/csv';
import {
  RANKING_KAIKKI,
  jarjestaRankingKisanMukaan,
  parsiRanking,
  parsiRankingKisaNimet,
  rankingSarjatAmpujille,
  rankingTaulukonKisat,
  suodataRanking
} from './utils/rankingTulokset';
import { Button } from './components/ui/button';
import { Card, CardContent } from './components/ui/card';
import { Badge } from './components/ui/badge';
import { cn } from './lib/utils';
import { haeTekstit } from './i18n';

// Taulukon tila (1-3) värinä, kuten RANKING-välilehden rivien värit.
const TILA_VARIT = {
  1: 'bg-emerald-500',
  2: 'bg-sky-500',
  3: 'bg-amber-500'
};

// Valittu näkymä muistetaan selaimessa kaikille rankingeille.
const NAKYMA_AVAIN = 'rankingNakyma';
const NAKYMAT = ['kortit', 'taulukko'];

function luoNakyma() {
  try {
    const arvo = window.localStorage.getItem(NAKYMA_AVAIN);
    return NAKYMAT.includes(arvo) ? arvo : 'kortit';
  } catch {
    return 'kortit';
  }
}

function TilaPallo({ tila, teksti }) {
  if (!TILA_VARIT[tila]) return null;
  return (
    <span
      className={cn('inline-block h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10', TILA_VARIT[tila])}
      title={teksti}
      aria-label={teksti}
    />
  );
}

export default function RankingTulokset({ rawCsv, kisatCsv, locale = 'fi' }) {
  const tx = haeTekstit('rankingTulokset', locale);
  const [sarjaSuodatin, setSarjaSuodatin] = useState(RANKING_KAIKKI);
  const [valittuId, setValittuId] = useState(null);
  const [nakyma, setNakyma] = useState(luoNakyma);

  const ranking = useMemo(() => parsiRanking(parseCsvRows(rawCsv || '')), [rawCsv]);
  const kisaNimet = useMemo(() => parsiRankingKisaNimet(parseCsvRows(kisatCsv || '')), [kisatCsv]);
  const sarjat = useMemo(() => rankingSarjatAmpujille(ranking.ampujat), [ranking.ampujat]);
  // Jos valitun sarjan viimeinen ampuja poistuu päivityksessä, näytetään Open.
  const valittuSarja = sarjat.some((s) => s.avain === sarjaSuodatin) ? sarjaSuodatin : RANKING_KAIKKI;
  const naytettavat = useMemo(() => suodataRanking(ranking.ampujat, valittuSarja), [ranking.ampujat, valittuSarja]);

  if (ranking.ampujat.length === 0) {
    return <div className="py-6 text-center text-sm text-slate-500">{tx.noResults}</div>;
  }

  const tilaTeksti = (tila) => tx[`tila${tila}`] || '';
  const onTaulukko = nakyma === 'taulukko';

  const vaihdaNakyma = (uusi) => {
    setNakyma(uusi);
    try {
      window.localStorage.setItem(NAKYMA_AVAIN, uusi);
    } catch {
      // Yksityinen selaustila tai täysi muisti: valinta pysyy vain tällä sivulla.
    }
  };

  return (
    <div className={cn('mx-auto w-full', !onTaulukko && 'max-w-3xl')}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div role="group" aria-label={tx.view} className="flex gap-1">
          <Button type="button" size="sm" className="gap-1.5" variant={onTaulukko ? 'outline' : 'default'} aria-pressed={!onTaulukko} onClick={() => vaihdaNakyma('kortit')}>
            <LayoutList className="h-4 w-4" aria-hidden="true" />
            {tx.viewCards}
          </Button>
          <Button type="button" size="sm" className="gap-1.5" variant={onTaulukko ? 'default' : 'outline'} aria-pressed={onTaulukko} onClick={() => vaihdaNakyma('taulukko')}>
            <Table2 className="h-4 w-4" aria-hidden="true" />
            {tx.viewTable}
          </Button>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        {sarjat.map((sarja) => (
          <Button
            key={sarja.avain}
            type="button"
            size="sm"
            className="shrink-0"
            variant={valittuSarja === sarja.avain ? 'default' : 'outline'}
            title={sarja.sarjat ? sarja.sarjat.join(', ') : undefined}
            onClick={() => { setSarjaSuodatin(sarja.avain); setValittuId(null); }}
          >
            {tx[`sarja${sarja.avain}`]}
            {sarja.sarjat && <span className="ml-1 font-normal opacity-70">({sarja.sarjat.join(', ')})</span>}
          </Button>
        ))}
      </div>

      <p className="mb-1.5 text-xs text-slate-500">{onTaulukko ? tx.explanationTable : tx.explanation}</p>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
        {[1, 2, 3].map((tila) => (
          <span key={`tila-${tila}`} className="inline-flex items-center gap-1.5">
            <span className={cn('inline-block h-2.5 w-2.5 rounded-full ring-1 ring-black/10', TILA_VARIT[tila])} />
            {tilaTeksti(tila)}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-sm border border-amber-300 bg-amber-50" />
          {tx.counted}
        </span>
      </div>

      {onTaulukko ? (
        <RankingTaulukko ampujat={naytettavat} kisat={ranking.kisat} kisaNimet={kisaNimet} tx={tx} tilaTeksti={tilaTeksti} />
      ) : (
      <div className="flex flex-col gap-2">
        {naytettavat.map((ampuja) => {
          const onAuki = valittuId === ampuja.id;
          const sijoitus = parseInt(ampuja.laskettuSija || '0', 10);
          const sijoitusKorostusLuokka = sijoitus === 1
            ? 'border-l-4 border-l-[hsl(var(--rank-1))]'
            : sijoitus === 2
              ? 'border-l-4 border-l-[hsl(var(--rank-2))]'
              : sijoitus === 3
                ? 'border-l-4 border-l-[hsl(var(--rank-3))]'
                : 'border-l-4 border-l-transparent';

          return (
            <Card key={ampuja.id} className={cn('overflow-hidden border-[hsl(var(--border))]', sijoitusKorostusLuokka)}>
              <button
                type="button"
                aria-expanded={onAuki}
                className={cn(
                  'flex min-h-[52px] w-full items-center px-3 py-3 text-left transition-colors',
                  onAuki ? 'bg-slate-50' : 'bg-white'
                )}
                onClick={() => setValittuId(onAuki ? null : ampuja.id)}
              >
                <div className="mr-3 flex h-9 w-9 min-w-9 items-center justify-center rounded-full bg-slate-100 text-base font-extrabold text-slate-700">
                  {ampuja.laskettuSija}
                </div>

                <div className="flex min-w-0 flex-1 flex-col gap-0.5 pr-2">
                  <div className="flex items-center gap-1.5 break-words text-base font-bold text-slate-900">
                    <span translate="no">{ampuja.nimi}</span>
                    <TilaPallo tila={ampuja.tila} teksti={tilaTeksti(ampuja.tila)} />
                  </div>
                  <div className="flex items-center gap-2 text-sm">
                    {ampuja.sarja && <Badge variant="default" className="px-2 py-0.5 text-[11px]">{ampuja.sarja}</Badge>}
                    {ampuja.seura && <span translate="no" className="font-medium text-slate-500">{ampuja.seura}</span>}
                  </div>
                </div>

                <div className="flex min-w-20 shrink-0 flex-col items-center justify-center text-center">
                  <div className="text-xl font-black leading-none text-slate-900">{ampuja.yhteensa || '—'}</div>
                  {ampuja.tuloksia && (
                    <div className="mt-1 text-[10px] font-semibold text-slate-500">{ampuja.tuloksia} {tx.resultsCount}</div>
                  )}
                </div>
              </button>

              {onAuki && ampuja.tulokset.length > 0 && (
                <CardContent className="border-t border-[hsl(var(--border))] bg-[hsl(var(--muted))] p-3">
                  <div className="grid w-full grid-cols-1 gap-1 sm:grid-cols-2">
                    {ampuja.tulokset.map((tulos) => (
                      <div
                        key={`${ampuja.id}-${tulos.koodi}`}
                        className={cn(
                          'flex min-w-0 items-center justify-between gap-2 rounded border px-2 py-1',
                          tulos.mukana
                            ? 'border-amber-300 bg-amber-50'
                            : 'border-[hsl(var(--border))] bg-[hsl(var(--card))]'
                        )}
                        title={tulos.mukana ? tx.counted : undefined}
                      >
                        <div className="min-w-0">
                          <div translate="no" className="break-words text-xs font-semibold text-slate-700">
                            {kisaNimet.get(tulos.koodi) || tulos.koodi}
                          </div>
                          {tulos.taso && <div className="text-[10px] text-slate-500">{tulos.taso}</div>}
                        </div>
                        <div className={cn('text-sm text-slate-900', tulos.mukana ? 'font-black' : 'font-semibold')}>
                          {tulos.tulos}
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              )}
            </Card>
          );
        })}
      </div>
      )}
    </div>
  );
}

// Kisojen tulokset rinnakkain: sija ja nimi pysyvät vasemmalla vaakavierityksessä, kisan otsikko järjestää sen mukaan.
function RankingTaulukko({ ampujat, kisat, kisaNimet, tx, tilaTeksti }) {
  const [jarjestysKoodi, setJarjestysKoodi] = useState(null);
  const sarakkeet = useMemo(() => rankingTaulukonKisat(kisat, ampujat), [kisat, ampujat]);
  // Sarjan vaihto voi viedä järjestyskisan pois sarakkeista: silloin rankingjärjestys.
  const koodi = sarakkeet.some((k) => k.koodi === jarjestysKoodi) ? jarjestysKoodi : null;
  const rivit = useMemo(() => jarjestaRankingKisanMukaan(ampujat, koodi), [ampujat, koodi]);
  const kisanNimi = (k) => kisaNimet.get(k) || k;

  const otsikko = 'sticky top-0 z-10 border-b border-r border-slate-200 bg-slate-100 px-1.5 py-1.5 text-center font-bold text-slate-700';
  const solu = 'border-b border-r border-slate-200/70 px-1.5 py-1 text-center font-mono';

  return (
    <div className="w-full">
      <div className="max-h-[75vh] w-full overflow-auto rounded-md border border-[hsl(var(--border))] bg-white">
        <table className="w-max min-w-full border-separate border-spacing-0 text-xs sm:text-sm">
          <thead>
            <tr>
              <th scope="col" className={cn(otsikko, 'sticky left-0 z-20 w-9 min-w-9')}>{tx.rank}</th>
              <th scope="col" className={cn(otsikko, 'sticky left-9 z-20 text-left')}>{tx.name}</th>
              <th scope="col" className={otsikko}>{tx.class}</th>
              <th scope="col" aria-sort={koodi ? 'none' : 'descending'} className={cn(otsikko, 'bg-slate-200 p-0')}>
                <button type="button" className="w-full px-1.5 py-1.5 font-bold" title={tx.sortByTotal} onClick={() => setJarjestysKoodi(null)}>
                  {tx.total}{!koodi && ' ▼'}
                </button>
              </th>
              <th scope="col" className={otsikko} title={tx.resultsCount}>{tx.resultsShort}</th>
              {sarakkeet.map((kisa) => {
                const valittu = koodi === kisa.koodi;
                return (
                  <th key={kisa.koodi} scope="col" aria-sort={valittu ? 'descending' : 'none'} className={cn(otsikko, 'p-0 font-semibold', valittu && 'bg-slate-200')}>
                    <button
                      type="button"
                      className="flex w-full flex-col items-center px-1.5 py-1"
                      title={`${kisanNimi(kisa.koodi)}${kisa.taso ? ` (${kisa.taso})` : ''}. ${valittu ? tx.sortByTotal : tx.sortByCompetition}`}
                      onClick={() => setJarjestysKoodi(valittu ? null : kisa.koodi)}
                    >
                      <span translate="no" className="whitespace-nowrap">{kisa.koodi}{valittu && ' ▼'}</span>
                      {kisa.taso && <span className="text-[10px] font-normal text-slate-500">{kisa.taso}</span>}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rivit.map((ampuja) => {
              const tulokset = new Map(ampuja.tulokset.map((t) => [t.koodi, t]));
              return (
                <tr key={ampuja.id} className="group">
                  <td className={cn(solu, 'sticky left-0 z-[5] bg-white font-sans font-bold text-slate-600 group-hover:bg-slate-50')}>{ampuja.laskettuSija}</td>
                  <th scope="row" className={cn(solu, 'sticky left-9 z-[5] max-w-[9.5rem] bg-white text-left font-sans group-hover:bg-slate-50 sm:max-w-[16rem]')}>
                    <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                      <span translate="no" className="truncate">{ampuja.nimi}</span>
                      <TilaPallo tila={ampuja.tila} teksti={tilaTeksti(ampuja.tila)} />
                    </div>
                    {ampuja.seura && <div translate="no" className="truncate text-[10px] font-normal text-slate-500 sm:text-xs">{ampuja.seura}</div>}
                  </th>
                  <td className={cn(solu, 'font-sans text-slate-600 group-hover:bg-slate-50')}>{ampuja.sarja}</td>
                  <td className={cn(solu, 'bg-slate-100/70 font-bold text-slate-900')}>{ampuja.yhteensa || '—'}</td>
                  <td className={cn(solu, 'text-slate-600 group-hover:bg-slate-50')}>{ampuja.tuloksia}</td>
                  {sarakkeet.map((kisa) => {
                    const tulos = tulokset.get(kisa.koodi);
                    return (
                      <td
                        key={kisa.koodi}
                        className={cn(
                          solu,
                          'whitespace-nowrap',
                          tulos?.mukana ? 'bg-amber-50 font-bold text-slate-900' : 'text-slate-700 group-hover:bg-slate-50',
                          koodi === kisa.koodi && !tulos?.mukana && 'bg-slate-50'
                        )}
                        title={tulos?.mukana ? tx.counted : undefined}
                      >
                        {tulos?.tulos || ''}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {sarakkeet.length > 0 && (
        <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-0.5 text-[11px] text-slate-500 sm:grid-cols-2 lg:grid-cols-3">
          {sarakkeet.map((kisa) => (
            <div key={kisa.koodi} className="flex min-w-0 gap-1.5">
              <dt translate="no" className="shrink-0 font-semibold text-slate-600">{kisa.koodi}</dt>
              <dd translate="no" className="min-w-0 truncate">{kisanNimi(kisa.koodi)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
