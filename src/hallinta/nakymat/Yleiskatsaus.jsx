// src/hallinta/nakymat/Yleiskatsaus.jsx
// Kilpailun tila ja valmistelun vaiheet yhdellä silmäyksellä; tilan vaihto (KILPAILUNSTATUS) suoraan tästä.
import { CheckCircle2, Circle } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { KILPAILUTYYPIT } from '../logiikka/kilpailuTyypit.js';
import { TILAT, pvm } from '../logiikka/muotoilu.js';
import { reitti } from '../reititys.js';
import { saa } from '../logiikka/oikeudet.js';
import { Merkki, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { useToiminto } from '../komponentit/apu.js';
import VientiNappi from '../komponentit/VientiNappi.jsx';

const TULOSTEET = (k) => {
  const osoite = (tuloste, kortti) => `/tulosteet.html?${new URLSearchParams({ kisa: k.id, tuloste, ...(kortti ? { kortti } : {}) })}`;
  return [
    ['Tuloskortit', osoite('kortit', k.tyyppi === 'COMPAK' && k.asetukset?.AIKATAULU_MALLI !== 'GROUPS' ? 'compak' : 'ryhma')],
    ['Numerolaput', osoite('numerolaput')],
    ['Palkintoluettelo', osoite('palkinnot')],
    ['Aikataulu', osoite('aikataulu')],
    ['Tulokset', osoite('tulokset')]
  ];
};

export default function Yleiskatsaus({ varasto, kisa, setKisa, istunto }) {
  const { kilpailu, osallistujat, asemat, tulokset, aikataulu, ilmoittautumiset, saapumiset, joukkueet } = kisa;
  const { kiireinen, virhe, aja } = useToiminto();
  const mukana = osallistujat.filter((o) => !o.peruttu);
  const tila = kilpailu.asetukset.KILPAILUNSTATUS || 'UPCOMING';
  const tulossoluja = mukana.length * asemat.length;
  const kirjattu = Object.keys(tulokset).length;
  const odottavat = ilmoittautumiset.filter((i) => !i.siirretty && !i.varasija).length;
  const voiMuokata = saa(kisa.rooli, 'asetukset', { paakayttaja: istunto.paakayttaja });
  // Uusi kisa tämän pohjalta (radat, asetukset, materiaalit; ei ampujia): luontioikeus ja tämän kisan toimisto.
  const voiKopioida = istunto.saaLuoda && kilpailu.tyyppi !== 'RANKING' && (istunto.paakayttaja || ['toimisto', 'omistaja'].includes(kisa.rooli));

  const vaiheet = [
    { nimi: 'Osallistujat', valmis: mukana.length > 0, tieto: `${mukana.length} osallistujaa${odottavat ? `, ${odottavat} ilmoittautumista siirtämättä` : ''}`, osio: 'osallistujat' },
    { nimi: 'Arvonta ja ryhmät', valmis: mukana.length > 0 && mukana.every((o) => o.ryhma), tieto: `${new Set(mukana.map((o) => o.ryhma).filter(Boolean)).size} ryhmää`, osio: 'ryhmat' },
    { nimi: 'Aikataulu', valmis: aikataulu.length > 0, tieto: aikataulu.length ? `${aikataulu.length} lähtöä` : 'ei tehty', osio: 'aikataulu' },
    { nimi: 'Saapuminen', valmis: mukana.length > 0 && Object.values(saapumiset).filter((s) => s.saapunut).length >= mukana.length, tieto: `${Object.values(saapumiset).filter((s) => s.saapunut).length} / ${mukana.length} saapunut`, osio: 'saapuminen' },
    { nimi: 'Tulokset', valmis: tulossoluja > 0 && kirjattu >= tulossoluja, tieto: `${kirjattu} / ${tulossoluja} asematulosta`, osio: 'tulokset' },
    ...(kilpailu.joukkuekisa ? [{ nimi: 'Joukkueet', valmis: joukkueet.length > 0, tieto: `${joukkueet.length} joukkuetta`, osio: 'joukkueet' }] : [])
  ];

  const vaihdaTila = (uusi) => aja(async () => {
    const k = await varasto.paivitaKilpailu(kilpailu.id, { asetukset: { KILPAILUNSTATUS: uusi } }, kilpailu.versio);
    setKisa((x) => ({ ...x, kilpailu: k }));
  });

  return (
    <Sivu otsikko={kilpailu.nimi} kuvaus={`${KILPAILUTYYPIT[kilpailu.tyyppi]?.nimi} · ${pvm(kilpailu.alku)}${kilpailu.loppu !== kilpailu.alku ? `–${pvm(kilpailu.loppu)}` : ''} · ${kilpailu.paikka || ''}`}
      toiminnot={voiKopioida ? <Button asChild size="sm" variant="outline"><a href={reitti('uusi', kilpailu.id)}>Kopioi uudeksi kilpailuksi…</a></Button> : null}>
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <Paneeli otsikko="Valmistelu">
          <ul className="divide-y divide-[hsl(var(--border))]">
            {vaiheet.map((v) => (
              <li key={v.nimi} className="flex items-center justify-between gap-3 py-2">
                <span className="flex items-center gap-2">
                  {v.valmis ? <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-label="valmis" /> : <Circle className="h-5 w-5 text-slate-300" aria-label="kesken" />}
                  <a className="font-medium hover:underline" href={reitti('k', kilpailu.id, v.osio)}>{v.nimi}</a>
                </span>
                <span className="text-sm text-[hsl(var(--muted-foreground))]">{v.tieto}</span>
              </li>
            ))}
          </ul>
        </Paneeli>
        <Paneeli otsikko="Kilpailun tila">
          <p className="mb-3"><Merkki vari={TILAT[tila]?.vari}>{TILAT[tila]?.nimi || tila}</Merkki>{kilpailu.piilotettu ? <> <Merkki vari="keltainen">Piilotettu</Merkki></> : null}</p>
          {voiMuokata ? (
            <div className="flex flex-wrap gap-2">
              {Object.entries(TILAT).filter(([k]) => k !== tila).map(([k, v]) => (
                <Button key={k} size="sm" variant="outline" disabled={kiireinen} onClick={() => vaihdaTila(k)}>{v.nimi}</Button>
              ))}
            </div>
          ) : null}
          <Viesti tyyppi="virhe" className="mt-3">{virhe}</Viesti>
        </Paneeli>
        <Paneeli otsikko="Tulosteet" className="lg:col-start-2">
          {/* Tulostesivu (src/tulosteet, tulostushaara) lataa kisan itse järjestäjän istunnolla. */}
          <ul className="space-y-1 text-sm">
            {TULOSTEET(kilpailu).map(([nimi, osoite]) => (
              <li key={nimi}><a className="text-[hsl(var(--primary))] hover:underline" href={osoite} target="_blank" rel="noopener">{nimi}</a></li>
            ))}
          </ul>
        </Paneeli>
        <Paneeli otsikko="Vienti" className="lg:col-start-2">
          <VientiNappi varasto={varasto} kisa={kisa} setKisa={setKisa} istunto={istunto} />
        </Paneeli>
      </div>
    </Sivu>
  );
}
