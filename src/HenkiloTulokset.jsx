// src/HenkiloTulokset.jsx
import { useEffect, useMemo, useRef, useState } from 'react';
import { onkoCsvVirheellinen, parseCsvRows } from './utils/csv';
import {
  KAIKKI_SARJAT,
  laskeNaytettavatRatkoIdt,
  laskeRatojenMaara,
  onkoMyohempiaPaivaTuloksia,
  tunnistaPaivaSarakkeet,
  muodostaRatkoNakyma,
  normalisoiOtsikko,
  parseAsemaSpeksitCsv,
  ratkoPalkintoSijaOletus
} from './utils/henkiloTulokset';
import { aktiivinenSarja, haeOpenSarjaSpekseista, sarjaNakyma, sarjanNimi, valittavatSarjat } from './utils/openSarja';
import { haeHighGunSpekseista, laskeSarjanSijoitukset, laskentaSarja, sarjanRatkoSija } from './utils/highGun';
import { listaaSarjat } from './utils/henkiloTaulukko';
import { getStatusLabelSizeClass, getStatusLabelToneClass } from './utils/statusLabels';
import { Button } from './components/ui/button';
import { Card, CardContent } from './components/ui/card';
import { Badge } from './components/ui/badge';
import { cn } from './lib/utils';
import { haeTekstit } from './i18n';
import { RYHMAKORTTI_VALILEHDET, asemanKesken, asemanKiekot, compakKorttiValilehdet, nimiAvaimeksi } from './utils/mobiiliKiekot';
import { useMobiiliKiekot } from './hooks/useMobiiliKiekot';

// Aseman tulosta napauttamalla näkyvät sen kiekot mobiilikirjauksen kortilta. kiekkoLahteet: { ryhma, compak },
// kumpikin true = kisassa on ryhmäpuhelimen kortteja (MOBIILI_RYHMAT) / Compak-kirjauslaitteen ratoja (MOBIILI_LAITTEET),
// false = ei, null = ei tiedossa (päättynyt kisa): kortit haetaan, kun ampujan kortti avataan, ja vain asemat,
// joilla on kiekkoja, ovat napautettavia.
const EI_KIEKKOJA = { ryhma: false, compak: false };
// Käynnissä olevassa kisassa kortit haetaan itse tällä välillä, jotta kesken olevat asemat näkyvät.
const KESKEN_HAKUVALI_MS = 30 * 1000;

export default function HenkiloTulokset({ rawCsv, speksitCsv, rawRows, parsedSpeksit, kisaStatus, sheetId, kiekkoLahteet = EI_KIEKKOJA, locale = 'fi' }) {
  const tx = haeTekstit('henkiloTulokset', locale);
  const [valittuAmpujaId, setValittuAmpujaId] = useState(null);
  // Avattu aseman kiekkonäkymä: { ampujaId, asema } tai null.
  const [avattuAsema, setAvattuAsema] = useState(null);
  const [valittuSarja, setSarjaSuodatin] = useState(KAIKKI_SARJAT);
  const [jarjestysValinta, setJarjestysValinta] = useState('total');
  const sarjaScrollRef = useRef(null);
  const sarjaDragRef = useRef({
    isDown: false,
    startX: 0,
    scrollLeft: 0,
    moved: false
  });

  // 1. Parsitaan asemakohtaiset speksit KISANSPEKSIT-datasta (asema, maksimi, toiseksi paras käytössä)
  const { asemaMaksimit, asemaToiseksiParasKaytossa, ratkoPalkintoSija, openSarja, highGun } = useMemo(() => {
    if (parsedSpeksit?.asemaMaksimit && parsedSpeksit?.asemaToiseksiParasKaytossa) {
      return {
        ...parsedSpeksit,
        ratkoPalkintoSija: parsedSpeksit.ratkoPalkintoSija || ratkoPalkintoSijaOletus
      };
    }
    return {
      ...parseAsemaSpeksitCsv(speksitCsv),
      openSarja: haeOpenSarjaSpekseista(speksitCsv),
      highGun: haeHighGunSpekseista(speksitCsv)
    };
  }, [parsedSpeksit, speksitCsv]);

  const onkoRawVirheellinen = onkoCsvVirheellinen(rawCsv, 10);
  const rivit = useMemo(() => {
    if (Array.isArray(rawRows)) {
      return rawRows;
    }
    return parseCsvRows(rawCsv || '');
  }, [rawCsv, rawRows]);

  const otsikot = (Array.isArray(rivit[0]) ? rivit[0] : []).map((o) => String(o || '').toUpperCase());
  const otsikotNormalisoitu = useMemo(() => {
    const otsikkoRivi = Array.isArray(rivit[0]) ? rivit[0] : [];
    return otsikkoRivi.map(normalisoiOtsikko);
  }, [rivit]);

  const etsiSarakkeenIndeksi = (ehdot) => {
    for (const ehto of ehdot) {
      const idx = otsikotNormalisoitu.findIndex((h) => ehto(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const onkoAliTulosPuuttuu = (arvo) => {
    const teksti = String(arvo ?? '').trim().toUpperCase();
    return teksti === '' || teksti === '-' || teksti === '—' || teksti === 'N/A';
  };

  const idxNimi = etsiSarakkeenIndeksi([(h) => h === 'NIMI', (h) => h.includes('NIMI')]);
  const idxSarja = etsiSarakkeenIndeksi([(h) => h === 'SARJA', (h) => h.includes('SARJA')]);
  const idxSeura = etsiSarakkeenIndeksi([(h) => h === 'SEURA', (h) => h.includes('SEURA')]);
  const idxRata1 = otsikot.findIndex((o) => o.trim() === '1');

  // Fallback vanhaan malliin (indeksiin 4), jos jostain syystä otsikkoa "1" ei löydy lainkaan
  const aloitusIndeksi = idxRata1 !== -1 ? idxRata1 : 4;

  // 3. LASKETAAN RATKO-SARAKKEEN PAIKKA DYNAAMISESTI ALOITUSPISTEESTÄ
  const kisanRatojenMaara = laskeRatojenMaara(asemaMaksimit, rivit[0]);
  // true: kisassa on kortteja, false: ei, null: ei tiedossa (haetaan molemmat).
  const kiekotKaytossa = kiekkoLahteet.ryhma || kiekkoLahteet.compak ? true
    : (kiekkoLahteet.ryhma === false && kiekkoLahteet.compak === false ? false : null);
  const kiekkoValilehdet = useMemo(() => [
    ...(kiekkoLahteet.ryhma !== false ? RYHMAKORTTI_VALILEHDET : []),
    ...(kiekkoLahteet.compak !== false ? compakKorttiValilehdet(kisanRatojenMaara) : [])
  ], [kiekkoLahteet.ryhma, kiekkoLahteet.compak, kisanRatojenMaara]);
  // Kesken olevat asemat (kortilla kiekkoja, tulos vasta kortin valmistuttua) näytetään käynnissä olevassa kisassa.
  const seurataanKesken = kisaStatus === 'kaynnissa' && kiekotKaytossa === true;
  const kiekot = useMobiiliKiekot(kiekotKaytossa !== false ? sheetId : null, kiekkoValilehdet,
    seurataanKesken ? KESKEN_HAKUVALI_MS : undefined);
  const lataaKiekot = kiekot.lataa;
  useEffect(() => {
    if (!seurataanKesken) return undefined;
    lataaKiekot();
    const ajastin = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) lataaKiekot();
    }, KESKEN_HAKUVALI_MS);
    return () => clearInterval(ajastin);
  }, [seurataanKesken, lataaKiekot]);

  // Ensisijaisesti etsitään RATKO otsikosta, koska rata-/speksimäärä voi vaihdella eri kisoissa.
  const idxRatkoOtsikko = etsiSarakkeenIndeksi([(h) => h === 'RATKO', (h) => h.startsWith('RATKO')]);
  const idxRatko = idxRatkoOtsikko !== -1 ? idxRatkoOtsikko : aloitusIndeksi + kisanRatojenMaara + 1;
  const idxLa = etsiSarakkeenIndeksi([
    (h) => h === 'LA',
    (h) => h === 'AP',
    (h) => h.startsWith('LAUANTAI'),
    (h) => h.startsWith('AAMUP')
  ]);
  const idxSu = etsiSarakkeenIndeksi([
    (h) => h === 'SU',
    (h) => h === 'IP',
    (h) => h.startsWith('SUNNUNTAI'),
    (h) => h.startsWith('ILTAP')
  ]);

  const paivaSarakkeet = useMemo(
    () => tunnistaPaivaSarakkeet(otsikotNormalisoitu),
    [otsikotNormalisoitu]
  );

  let idxTulos = etsiSarakkeenIndeksi([(h) => h === 'TULOS', (h) => h.startsWith('TULOS')]);
  if (idxTulos === -1 && idxSeura !== -1) {
    idxTulos = idxSeura + 1;
  }

  const idxSija = idxNimi - 1 >= 0 ? idxNimi - 1 : 1;

  const ampujat = useMemo(() => {
    const parsedAmpujat = [];

    for (let i = 1; i < rivit.length; i++) {
      const row = rivit[i];
      if (!row[idxNimi]) continue;

      const osumaSarjat = [];
      for (let r = 1; r <= kisanRatojenMaara; r++) {
        const sarakkeenIndex = aloitusIndeksi + (r - 1);

        if (row[sarakkeenIndex] !== undefined) {
          osumaSarjat.push({
            numero: r.toString(),
            tulos: row[sarakkeenIndex] || '-'
          });
        }
      }

      const ampuja = {
        id: `${row[idxNimi] || 'ampuja'}|${idxSarja !== -1 ? row[idxSarja] || 'Y' : 'Y'}|${i}`,
        alkuperainenSija: row[idxSija] || i.toString(),
        nimi: row[idxNimi],
        sarja: idxSarja !== -1 ? row[idxSarja] : 'Y',
        seura: idxSeura !== -1 ? String(row[idxSeura] ?? '').trim() : '',
        tulos: row[idxTulos] || '0',
        la: idxLa !== -1 ? row[idxLa] : null,
        su: idxSu !== -1 ? row[idxSu] : null,
        dayScores: paivaSarakkeet.map(({ indeksi, numero }) => ({
          numero,
          tulos: row[indeksi] ?? ''
        })),
        ratko: idxRatko !== -1 ? row[idxRatko] : '',
        ratko2: idxRatko !== -1 ? row[idxRatko + 1] || '' : '',
        ratkoNaytto: muodostaRatkoNakyma(row[idxRatko] || '', idxRatko !== -1 ? row[idxRatko + 1] || '' : ''),
        sarjat: osumaSarjat
      };

      parsedAmpujat.push(ampuja);
    }

    return parsedAmpujat;
  }, [idxLa, idxNimi, idxRatko, idxSarja, idxSeura, idxSija, idxSu, idxTulos, kisanRatojenMaara, aloitusIndeksi, paivaSarakkeet, rivit]);

  // Kiekot haetaan nimellä (Tulokset Y:ssä ei ole numeroa): tuloksissa useammin kuin kerran oleva nimi ei saa kiekkoja.
  const nimiMonesti = useMemo(() => {
    const nahty = new Set();
    const monesti = new Set();
    ampujat.forEach((a) => {
      const avain = nimiAvaimeksi(a.nimi);
      if (nahty.has(avain)) monesti.add(avain);
      nahty.add(avain);
    });
    return monesti;
  }, [ampujat]);

  // Kaikkien ampujien sarja on Y tai Y (OPEN), luokkakilpailussa sitä ei ole (KISANSPEKSIT: OPEN_SARJA).
  // High Gun -nappi, kun KISANSPEKSIT: HIGH_GUN > 0.
  const sarjaValinta = useMemo(
    () => sarjaNakyma(listaaSarjat(ampujat), openSarja, highGun),
    [ampujat, openSarja, highGun]
  );
  const { yhteinenSarja, napit: sarjaNapit, naytaNapit: naytaSarjaNapit } = sarjaValinta;
  const sarjaSuodatin = aktiivinenSarja(valittuSarja, valittavatSarjat(sarjaValinta));

  const naytettavatAmpujat = useMemo(
    () => laskeSarjanSijoitukset(ampujat, sarjaSuodatin, ratkoPalkintoSija, highGun),
    [ampujat, ratkoPalkintoSija, sarjaSuodatin, highGun]
  );
  // Kaikista sarjoista, jotta näkymä ei vaihdu sarjasuodattimen mukaan.
  const naytaPaivaTulokset = useMemo(() => onkoMyohempiaPaivaTuloksia(ampujat), [ampujat]);
  const jarjestysVaihtoehdot = useMemo(() => {
    const paivat = new Map();
    const radat = new Set();

    for (const ampuja of naytettavatAmpujat) {
      for (const paiva of naytaPaivaTulokset ? ampuja.dayScores || [] : []) {
        paivat.set(paiva.numero, `${tx.day} ${paiva.numero}`);
      }
      for (const sarja of ampuja.sarjat || []) {
        if (sarja.numero) radat.add(sarja.numero);
      }
    }

    return {
      paivat: Array.from(paivat.entries()).sort((a, b) => a[0] - b[0]),
      radat: Array.from(radat).sort((a, b) => Number(a) - Number(b))
    };
  }, [tx, naytaPaivaTulokset, naytettavatAmpujat]);
  const jarjestetytAmpujat = useMemo(() => {
    const haeNumero = (value) => {
      const numero = Number.parseInt(value, 10);
      return Number.isNaN(numero) ? Number.MIN_SAFE_INTEGER : numero;
    };

    const haeJarjestysArvo = (ampuja) => {
      if (jarjestysValinta === 'total') return haeNumero(ampuja.tulos);
      if (jarjestysValinta.startsWith('day-')) {
        const paivaNumero = Number.parseInt(jarjestysValinta.slice(4), 10);
        return haeNumero(ampuja.dayScores?.find((paiva) => paiva.numero === paivaNumero)?.tulos);
      }
      if (jarjestysValinta.startsWith('stage-')) {
        const stageNumero = jarjestysValinta.slice(6);
        return haeNumero(ampuja.sarjat?.find((sarja) => sarja.numero === stageNumero)?.tulos);
      }
      return haeNumero(ampuja.tulos);
    };

    return [...naytettavatAmpujat].sort((a, b) => {
      const arvoVertailu = haeJarjestysArvo(b) - haeJarjestysArvo(a);
      if (arvoVertailu !== 0) return arvoVertailu;
      return Number(a.laskettuSija || 0) - Number(b.laskettuSija || 0);
    });
  }, [jarjestysValinta, naytettavatAmpujat]);
  const laajennaKaikkiKortit = jarjestysValinta.startsWith('stage-');
  const naytaRatkoIds = useMemo(
    () => laskeNaytettavatRatkoIdt(naytettavatAmpujat, laskentaSarja(sarjaSuodatin),
      sarjanRatkoSija(sarjaSuodatin, ratkoPalkintoSija, highGun)),
    [naytettavatAmpujat, ratkoPalkintoSija, sarjaSuodatin, highGun]
  );


  if (onkoRawVirheellinen) {
    return <div className="py-6 text-center text-sm text-slate-500">{tx.noResults}</div>;
  }
  if (rivit.length < 2) return <div className="py-6 text-center text-sm text-slate-500">{tx.noData}</div>;
  if (idxNimi === -1) {
    return <div className="py-6 text-center text-sm text-slate-500">{tx.missingNameColumn}</div>;
  }

  const onkoAmpujaValmis = (ampuja) => {
    if (!ampuja?.sarjat || ampuja.sarjat.length === 0) return false;
    return ampuja.sarjat.every((s) => !onkoAliTulosPuuttuu(s.tulos));
  };

  const naytaValmiusIndikaattori = kisaStatus === 'kaynnissa';

  const onSarjaPointerDown = (event) => {
    const container = sarjaScrollRef.current;
    if (!container) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    sarjaDragRef.current.isDown = true;
    sarjaDragRef.current.startX = event.clientX;
    sarjaDragRef.current.scrollLeft = container.scrollLeft;
    sarjaDragRef.current.moved = false;
  };

  const onSarjaPointerMove = (event) => {
    const container = sarjaScrollRef.current;
    const state = sarjaDragRef.current;
    if (!container || !state.isDown) return;

    const deltaX = event.clientX - state.startX;
    if (Math.abs(deltaX) > 4) {
      state.moved = true;
    }
    container.scrollLeft = state.scrollLeft - deltaX;
  };

  const onSarjaPointerUp = () => {
    sarjaDragRef.current.isDown = false;
  };

  const onSarjaClickCapture = (event) => {
    if (!sarjaDragRef.current.moved) return;
    event.preventDefault();
    event.stopPropagation();
    sarjaDragRef.current.moved = false;
  };

  return (
    <div className="w-full">
      {naytaSarjaNapit && (
        <div
          ref={sarjaScrollRef}
          className="mb-3 flex cursor-grab gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [touch-action:pan-y] active:cursor-grabbing [&::-webkit-scrollbar]:hidden"
          onPointerDown={onSarjaPointerDown}
          onPointerMove={onSarjaPointerMove}
          onPointerUp={onSarjaPointerUp}
          onPointerCancel={onSarjaPointerUp}
          onPointerLeave={onSarjaPointerUp}
          onClickCapture={onSarjaClickCapture}
        >
          {sarjaNapit.map(sarja => (
            <Button
              key={sarja}
              type="button"
              size="sm"
              className="shrink-0"
              variant={sarjaSuodatin === sarja ? 'default' : 'outline'}
              onClick={() => { setSarjaSuodatin(sarja); setValittuAmpujaId(null); }}
            >
              {sarjanNimi(sarja, yhteinenSarja)}
            </Button>
          ))}
        </div>
      )}

      <div className="flex items-center justify-end gap-2">
        <label htmlFor="henkilo-tulokset-sort" className="text-xs font-semibold text-slate-500">
          {tx.sort}
        </label>
        <select
          id="henkilo-tulokset-sort"
          value={jarjestysValinta}
          onChange={(event) => {
            setJarjestysValinta(event.target.value);
            // Asemajärjestys avaa kaikki kortit: kiekot haetaan samalla.
            if (event.target.value.startsWith('stage-')) kiekot.lataa();
          }}
          className="max-w-[11rem] rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 shadow-sm"
        >
          <option value="total">{tx.total}</option>
          {jarjestysVaihtoehdot.paivat.map(([numero, label]) => (
            <option key={`sort-day-${numero}`} value={`day-${numero}`}>{label}</option>
          ))}
          {jarjestysVaihtoehdot.radat.map((numero) => (
            <option key={`sort-stage-${numero}`} value={`stage-${numero}`}>{tx.stage} {numero}</option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-2">
        {jarjestetytAmpujat.map((ampuja) => {
          const onAuki = laajennaKaikkiKortit || valittuAmpujaId === ampuja.id;
          const ratkoNakyma = muodostaRatkoNakyma(ampuja.ratko, ampuja.ratko2);
          const naytaRatko = naytaRatkoIds.has(ampuja.id) && Boolean(ratkoNakyma.teksti);
          const naytaRatkoStatus = ratkoNakyma.statusEtiketit.length > 0;
          const ampujaValmis = onkoAmpujaValmis(ampuja);
          const nimiYksiselitteinen = !nimiMonesti.has(nimiAvaimeksi(ampuja.nimi));
          const keskenAsemat = seurataanKesken && nimiYksiselitteinen && kiekot.kortit
            ? Object.fromEntries((ampuja.sarjat || [])
              .map((s) => [s.numero, asemanKesken(kiekot.kortit, ampuja.nimi, s.numero, s.tulos)])
              .filter(([, kesken]) => kesken))
            : {};
          // Kirjaus käynnissä vain, jos jokin kortti on vielä vajaa (täysi kortti odottaa vain tuloksiin siirtoa).
          const ampujaKesken = !ampujaValmis && Object.values(keskenAsemat).some((k) => !k.valmis);
          const sijoitusNumero = parseInt(ampuja.laskettuSija || '0', 10);
          const sijoitusKorostusLuokka = sijoitusNumero === 1
            ? 'border-l-4 border-l-[hsl(var(--rank-1))]'
            : sijoitusNumero === 2
              ? 'border-l-4 border-l-[hsl(var(--rank-2))]'
              : sijoitusNumero === 3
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
                onClick={() => {
                  setValittuAmpujaId(onAuki ? null : ampuja.id);
                  if (!onAuki) kiekot.lataa();
                }}
              >
                <div className="mr-3 flex h-9 w-9 min-w-9 items-center justify-center rounded-full bg-slate-100 text-base font-extrabold text-slate-700">
                  {ampuja.laskettuSija}
                </div>

                <div className="flex min-w-0 flex-1 flex-col gap-0.5 pr-2">
                  <div className="flex items-center gap-1.5 break-words text-base font-bold text-slate-900">
                    <span translate="no">{ampuja.nimi}</span>
                    {naytaValmiusIndikaattori && (
                      <span
                        className={cn(
                          'inline-block h-2.5 w-2.5 rounded-full ring-1 ring-black/10',
                          ampujaValmis
                            ? 'bg-[hsl(var(--status-ready))]'
                            : ampujaKesken
                              ? 'bg-[hsl(var(--status-live))] animate-pulse motion-reduce:animate-none'
                              : 'bg-[hsl(var(--status-missing))]'
                        )}
                        title={ampujaValmis ? tx.allStagesReady : ampujaKesken ? tx.stageInProgress : tx.stagesMissing}
                      />
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-sm">
                    <Badge variant="default" className="px-2 py-0.5 text-[11px]">{ampuja.sarja}</Badge>
                    {ampuja.seura && <span translate="no" className="font-medium text-slate-500">{ampuja.seura}</span>}
                  </div>
                </div>

                <div className="flex min-w-20 shrink-0 flex-col items-center justify-center text-center">
                  <div className="text-xl font-black leading-none text-slate-900">{ampuja.tulos}</div>
                  {naytaPaivaTulokset && ampuja.dayScores?.length > 0 && (
                    <div className="mt-1 flex max-w-[8rem] flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-[10px] font-semibold text-slate-500">
                      {ampuja.dayScores.map((dayScore, dayIndex) => (
                        <span key={`${ampuja.id}-day-${dayScore.numero}`}>
                          {dayIndex > 0 && ' + '}{dayScore.tulos || '—'}
                        </span>
                      ))}
                    </div>
                  )}

                  {(naytaRatkoStatus || (naytaRatko && ratkoNakyma.teksti)) && (
                    <div className="mt-1 flex items-center gap-1">
                      {naytaRatkoStatus && ratkoNakyma.statusEtiketit.map((status) => (
                        <span
                          key={`${ampuja.id}-${status}`}
                          className={cn(
                            getStatusLabelSizeClass(),
                            getStatusLabelToneClass(status),
                            'text-[9px] px-1 py-0 rounded font-bold scale-95'
                          )}
                        >
                          {status}
                        </span>
                      ))}
                      {naytaRatko && ratkoNakyma.teksti && (
                        <span className="rounded bg-[hsl(var(--muted))] px-1 text-xs font-bold text-[hsl(var(--muted-foreground))]">{ratkoNakyma.teksti}</span>
                      )}
                    </div>
                  )}
                </div>
              </button>

              {onAuki && ampuja.sarjat.length > 0 && (
                <CardContent className="border-t border-[hsl(var(--border))] bg-[hsl(var(--muted))] p-3">
                  {(() => {
                    const sarjatParillisena = ampuja.sarjat.length % 2 === 0
                      ? ampuja.sarjat
                      : [...ampuja.sarjat, { numero: '', tulos: '', onTayte: true }];

                    // Pienet määrät yhdelle riville, suuremmat kahdelle riville (esim. 24 => 12 + 12).
                    const tavoiteRivit = sarjatParillisena.length > 12 ? 2 : 1;
                    const laskettuSarakkeet = Math.ceil(sarjatParillisena.length / tavoiteRivit);
                    const sarakkeet = Math.max(2, Math.min(12, laskettuSarakkeet));

                    const avattu = avattuAsema?.ampujaId === ampuja.id ? avattuAsema.asema : null;
                    const avatunTulos = avattu ? ampuja.sarjat.find((s) => s.numero === avattu)?.tulos : '';
                    const avatunKiekot = avattu ? asemanKiekot(kiekot.kortit, ampuja.nimi, avattu) : null;
                    const avatunKesken = avattu ? keskenAsemat[avattu] || null : null;

                    return (
                      <>
                      <div
                        className="grid w-full justify-items-stretch gap-1"
                        style={{ gridTemplateColumns: `repeat(${sarakkeet}, minmax(0, 1fr))` }}
                      >
                        {sarjatParillisena.map((s, sIdx) => {
                          if (s.onTayte) {
                            return (
                              <div
                                key={`${ampuja.id}-tayte-${sIdx}`}
                                aria-hidden="true"
                                className="min-w-0 rounded border border-transparent bg-transparent px-1 py-0.5"
                              />
                            );
                          }

                          const puhdistettuNumero = s.numero.replace(/\D/g, '');
                          const maksimiTulos = asemaMaksimit[puhdistettuNumero] || asemaMaksimit[s.numero];
                          const ampujaTulosNum = parseInt(s.tulos, 10);
                          const naytaToiseksiParas = Boolean(asemaToiseksiParasKaytossa[puhdistettuNumero] ?? asemaToiseksiParasKaytossa[s.numero]);
                          const onkoMaksimiOsuma = !isNaN(ampujaTulosNum) && maksimiTulos !== undefined && ampujaTulosNum === maksimiTulos;
                          const onkoToiseksiParasOsuma = !isNaN(ampujaTulosNum) && maksimiTulos !== undefined && naytaToiseksiParas && ampujaTulosNum === (maksimiTulos - 1);

                          // Ennen korttien latausta napautettavissa vain, jos kisassa tiedetään olevan mobiilikortteja;
                          // latauksen jälkeen vain asemat, joilla on kiekkoja (ei tyhjiä paneeleja).
                          const kesken = keskenAsemat[s.numero] || null;
                          const kiekotNapautettavissa = Boolean(kesken) || (kiekotKaytossa !== false && !isNaN(ampujaTulosNum) && nimiYksiselitteinen
                            && (kiekot.kortit ? Boolean(asemanKiekot(kiekot.kortit, ampuja.nimi, s.numero)) : kiekotKaytossa === true));
                          const Solu = kiekotNapautettavissa ? 'button' : 'div';
                          return (
                            <Solu
                              key={`${ampuja.id}-${s.numero}-${sIdx}`}
                              {...(kiekotNapautettavissa ? {
                                type: 'button',
                                'aria-expanded': avattu === s.numero,
                                'aria-label': `${tx.stage} ${s.numero}: ${tx.showShots}`,
                                onClick: () => {
                                  if (avattu === s.numero) {
                                    setAvattuAsema(null);
                                    return;
                                  }
                                  setAvattuAsema({ ampujaId: ampuja.id, asema: s.numero });
                                  kiekot.lataa();
                                }
                              } : {})}
                              className={cn(
                                'flex min-w-0 flex-col items-center justify-center rounded border border-[hsl(var(--border))] bg-[hsl(var(--card))] px-1 py-0.5 text-center',
                                kiekotNapautettavissa && 'cursor-pointer hover:border-slate-400',
                                avattu === s.numero && 'border-slate-700 ring-1 ring-slate-700'
                              )}
                            >
                              <div className="flex items-center gap-0.5 text-[10px] text-slate-500">
                                {kesken && !kesken.valmis && (
                                  <span
                                    aria-hidden="true"
                                    className="inline-block h-1.5 w-1.5 rounded-full bg-[hsl(var(--status-live))] animate-pulse motion-reduce:animate-none"
                                  />
                                )}
                                S{s.numero}
                              </div>
                              <div
                                title={kesken ? keskenTeksti(kesken, tx) : undefined}
                                className={cn(
                                  'text-sm font-bold',
                                  kesken
                                    ? 'italic text-slate-400'
                                    : onkoMaksimiOsuma
                                    ? 'text-[hsl(var(--score-best-fg))]'
                                    : onkoToiseksiParasOsuma
                                      ? 'text-[hsl(var(--score-second-fg))]'
                                      : 'text-slate-900'
                                )}
                              >
                                {kesken ? kesken.osumat : s.tulos}
                              </div>
                            </Solu>
                          );
                        })}
                      </div>
                      {avattu && (
                        <AsemanKiekot
                          asema={avattu}
                          tulos={avatunTulos}
                          kiekot={avatunKiekot}
                          kesken={avatunKesken}
                          tila={kiekot.tila}
                          tx={tx}
                        />
                      )}
                      </>
                    );
                  })()}
                </CardContent>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}

const keskenTeksti = (kesken, tx) => (kesken.valmis
  ? tx.stageCardDone
  : tx.stageInProgressShots.replace('{ammuttu}', kesken.ammuttu).replace('{kiekkoja}', kesken.kiekkoja));

const kiekkoRyhmat = ({ merkit, compak }) => (compak
  ? Array.from({ length: Math.ceil(merkit.length / 5) }, (_, i) => ({ alku: i * 5, merkit: merkit.slice(i * 5, i * 5 + 5) }))
  : [{ alku: 0, merkit }]);

// Aseman kiekot ryhmäpuhelimen tai Compak-kirjauslaitteen kortilta: X osuma, 0 ohi. Jos taulukon tulos on eri kuin kortin osumat
// (esim. tulos korjattu paperikortilta), molemmat näytetään. Keskeneräinen kortti, jolla on tulos, jatkui paperilla.
function AsemanKiekot({ asema, tulos, kiekot, kesken, tila, tx }) {
  const tulosNum = Number.parseInt(tulos, 10);
  return (
    <div className="mt-2 rounded border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-2 text-sm" aria-live="polite">
      <div className="mb-1 text-xs font-semibold text-slate-500">{kiekot?.compak ? tx.layout : tx.stage} {asema}</div>
      {!kiekot && (tila === 'ladataan' || tila === 'ei') && <div className="text-slate-500">{tx.shotsLoading}</div>}
      {!kiekot && tila === 'virhe' && <div className="text-rose-700">{tx.shotsError}</div>}
      {!kiekot && tila === 'ok' && <div className="text-slate-500">{tx.shotsNone}</div>}
      {kiekot && (
        <>
          {/* Compak-kortti asemittain (5 × 5 kohdetta), ryhmäkortin asema yhtenä ryhmänä. */}
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {kiekkoRyhmat(kiekot).map(({ alku, merkit }) => (
              <div key={alku} className="flex gap-1">
                {[...merkit].map((m, j) => (
                  <span
                    key={alku + j}
                    title={`${alku + j + 1}`}
                    className={cn(
                      'flex h-7 w-7 items-center justify-center rounded-sm text-xs font-bold',
                      m === 'X' ? 'bg-green-700 text-white' : m === 'O' ? 'bg-red-700 text-white' : 'bg-slate-100 text-slate-400'
                    )}
                  >
                    {m === 'X' ? 'X' : m === 'O' ? '0' : ''}
                  </span>
                ))}
              </div>
            ))}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {kiekot.osumat} / {kiekot.merkit.length}
            {kesken && ` · ${keskenTeksti(kesken, tx)}`}
            {!Number.isNaN(tulosNum) && (kiekot.merkit.includes('-')
              ? ` · ${tx.shotsPaper.replace('{tulos}', tulosNum)}`
              : tulosNum !== kiekot.osumat && ` · ${tx.shotsDiffer.replace('{tulos}', tulosNum)}`)}
          </div>
        </>
      )}
    </div>
  );
}
