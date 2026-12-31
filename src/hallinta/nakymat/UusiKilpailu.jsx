// src/hallinta/nakymat/UusiKilpailu.jsx
// Uusi kilpailu (korvaa ScoringLibin "Uusi kilpailu master-pohjasta…" -ikkunan ja master-pohjan kopioinnin).
// Kysytään vain se, mitä ilmoittautuminen tarvitsee; aikataulu ja ryhmät tehdään, kun osallistujat ovat tiedossa.
import { useEffect, useMemo, useState } from 'react';
import { Button } from '../../components/ui/button';
import { KILPAILUTYYPIT, oletusAsetukset, suunnitteleRakenne } from '../logiikka/kilpailuTyypit.js';
import { siirry, reitti } from '../reititys.js';
import { Kentta, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { kenttaLuokka, thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';
import { kopionNimi, vuottaMyohemmin } from '../logiikka/kisaKopio.js';
import { pvm as naytaPvm } from '../logiikka/muotoilu.js';

const OLETUSKIEKOT = { COMPAK: 100, SPORTING: 100, FITASC: 100, ESP: 100 };

export default function UusiKilpailu({ varasto, istunto, lahde = '' }) {
  return (
    <>
      <PohjanValinta varasto={varasto} lahde={lahde} />
      {lahde ? <KopioLomake varasto={varasto} istunto={istunto} lahdeId={lahde} /> : <TyhjaKilpailu varasto={varasto} />}
    </>
  );
}

// Uusi kisa tyhjästä tai aiemman kisan pohjalta (myös taulukosta tuodut). Valinta vaihtaa osoitteen #/uusi/<kisa>.
function PohjanValinta({ varasto, lahde }) {
  const [kisat, setKisat] = useState(null);
  useEffect(() => {
    let voimassa = true;
    varasto.kilpailut()
      .then((l) => { if (voimassa) setKisat(l.filter((k) => k.tyyppi !== 'RANKING' && ['toimisto', 'omistaja'].includes(k.rooli))); })
      .catch(() => { if (voimassa) setKisat([]); });
    return () => { voimassa = false; };
  }, [varasto]);
  if (!kisat?.length && !lahde) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
      <label htmlFor="uusi-pohja" className="font-medium">Pohja:</label>
      <select id="uusi-pohja" className={`${kenttaLuokka} max-w-md`} value={lahde} onChange={(e) => siirry(...(e.target.value ? ['uusi', e.target.value] : ['uusi']))}>
        <option value="">Tyhjä kilpailu</option>
        {(kisat || []).map((k) => <option key={k.id} value={k.id}>{k.nimi}{k.alku ? ` (${naytaPvm(k.alku)})` : ''}</option>)}
      </select>
      <span className="text-[hsl(var(--muted-foreground))]">Aiempi kilpailu antaa radat, asetukset ja materiaalit, ampujat ja tulokset vain testikilpailuun.</span>
    </div>
  );
}

// Päivät siirtyvät vuodella eteenpäin (vuottaMyohemmin; järjestäjä tarkistaa viikonpäivän).

function KopioLomake({ varasto, istunto, lahdeId }) {
  const [lahde, setLahde] = useState(null);
  const [latausVirhe, setLatausVirhe] = useState('');
  const [t, setT] = useState(null);
  const { kiireinen, virhe, aja } = useToiminto();
  useEffect(() => {
    let voimassa = true;
    varasto.kilpailu(lahdeId).then((k) => {
      if (!voimassa) return;
      const alku = vuottaMyohemmin(k.kilpailu.alku);
      const loppu = vuottaMyohemmin(k.kilpailu.loppu);
      setLahde(k);
      setT({
        nimi: kopionNimi(k.kilpailu.nimi, k.kilpailu.alku, alku), alku, loppu: loppu && loppu !== alku ? loppu : '', paikka: k.kilpailu.paikka || '',
        piilotettu: true, testi: false, materiaalit: true, pohjat: true, jasenet: false, ampujat: false, tulokset: false
      });
    }).catch((e) => { if (voimassa) setLatausVirhe(e.message); });
    return () => { voimassa = false; };
  }, [varasto, lahdeId]);

  if (latausVirhe) return <Viesti tyyppi="virhe">{latausVirhe}</Viesti>;
  if (!lahde || !t) return <Viesti>Ladataan pohjaa…</Viesti>;
  const k = lahde.kilpailu;
  const omistaja = lahde.rooli === 'omistaja' || !!istunto?.paakayttaja;
  const aseta = (avain) => (e) => {
    const arvo = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    // Alkupäivä päivittää nimiehdotuksen vain, jos nimeä ei ole muutettu ehdotuksesta.
    setT((x) => ({ ...x, [avain]: arvo,
      ...(avain === 'alku' && x.nimi === kopionNimi(k.nimi, k.alku, x.alku) ? { nimi: kopionNimi(k.nimi, k.alku, arvo) } : {}) }));
  };
  const muitaJarjestajia = (lahde.jasenet || []).filter((j) => j.sahkoposti !== istunto?.sahkoposti).length;
  const puuttuu = [!t.nimi.trim() && 'nimi', !t.alku && 'alkupäivä', t.loppu && t.loppu < t.alku && 'päättymispäivä alun jälkeen'].filter(Boolean);
  const materiaaleja = (lahde.materiaalit || []).length;
  const ampujia = (lahde.osallistujat || []).filter((o) => !o.peruttu).length;

  const luo = () => aja(async () => {
    const { id, varoitukset } = await varasto.kopioiKilpailu(lahdeId, {
      nimi: t.nimi.trim(), alku: t.alku, loppu: t.loppu || t.alku, paikka: t.paikka.trim(), piilotettu: t.piilotettu, testi: t.testi,
      materiaalit: t.materiaalit && materiaaleja > 0, pohjat: t.pohjat, jasenet: omistaja && t.jasenet, ampujat: t.testi && t.ampujat, tulokset: t.testi && t.ampujat && t.tulokset
    });
    if (varoitukset?.length) window.alert(`Kilpailu luotiin.\n${varoitukset.join('\n')}`);
    siirry('k', id, 'yleiskatsaus');
  });

  return (
    <Sivu otsikko="Uusi kilpailu aiemman pohjalta" kuvaus={`Pohja: ${k.nimi}. Aikataulu, ilmoittautumiset ja mobiilikirjaus eivät siirry; ampujat ja tulokset vain testikilpailuun.`}
      toiminnot={<a className="text-sm hover:underline" href={reitti()}>Peruuta</a>}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Paneeli otsikko="Uusi kilpailu">
          <div className="grid gap-3 sm:grid-cols-2">
            <Kentta otsikko="Kilpailun nimi" className="sm:col-span-2">
              <input className={kenttaLuokka} value={t.nimi} onChange={aseta('nimi')} />
            </Kentta>
            <Kentta otsikko="Alkaa"><input className={kenttaLuokka} type="date" value={t.alku} onChange={aseta('alku')} /></Kentta>
            <Kentta otsikko="Päättyy" ohje="Tyhjä = yksipäiväinen."><input className={kenttaLuokka} type="date" value={t.loppu} min={t.alku} onChange={aseta('loppu')} /></Kentta>
            <Kentta otsikko="Paikka" className="sm:col-span-2"><input className={kenttaLuokka} value={t.paikka} onChange={aseta('paikka')} /></Kentta>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={t.piilotettu} onChange={aseta('piilotettu')} /> Piilotettu yleisöltä</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={t.testi} onChange={aseta('testi')} /> Testikilpailu</label>
            <label className="flex items-start gap-2 text-sm sm:col-span-2">
              <input type="checkbox" className="mt-0.5" checked={t.testi && t.ampujat} onChange={aseta('ampujat')} disabled={!t.testi || !ampujia} />
              <span>Kopioi myös ampujat ({ampujia}): nimet, sarjat, seurat, numerot ja ryhmät ilman tuloksia.
                <span className="block text-[hsl(var(--muted-foreground))]">Vain testikilpailuun, esim. arvonnan, aikataulun tai mobiilikirjauksen kokeiluun.</span></span>
            </label>
            <label className="flex items-start gap-2 pl-6 text-sm sm:col-span-2">
              <input type="checkbox" className="mt-0.5" checked={t.testi && t.ampujat && t.tulokset} onChange={aseta('tulokset')} disabled={!t.testi || !t.ampujat} />
              <span>Myös alkuperäiset tulokset: asematulokset, ratkot, tulostilat, joukkueet ja finaali.
                <span className="block text-[hsl(var(--muted-foreground))]">Kilpailun tila ja sijoitussääntö säilyvät, joten sijat ja tasatilanteet voi verrata alkuperäiseen.</span></span>
            </label>
          </div>
        </Paneeli>
        <Paneeli otsikko="Pohjasta mukaan">
          <ul className="mb-3 list-disc space-y-1 pl-5 text-sm">
            <li>{KILPAILUTYYPIT[k.tyyppi]?.nimi || k.tyyppi}{k.joukkuekisa ? ', joukkuekilpailu' : ''}</li>
            <li>Radat: {lahde.layoutit.length ? lahde.layoutit.map((l) => l.nimi).join(', ') : 'ei ratoja'} ({lahde.asemat.length} tulossaraketta)</li>
            <li>Asetukset (kilpailun tila, ilmoittautumisen päättyminen ja poistetut kiekot alusta)</li>
            {t.testi && t.ampujat ? <li>{t.tulokset ? 'Ampujat tuloksineen' : 'Ampujat ilman tuloksia'} (testikilpailu)</li> : null}
          </ul>
          <div className="space-y-2 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={t.materiaalit && materiaaleja > 0} onChange={aseta('materiaalit')} disabled={!materiaaleja} /> Logot ja ohjeet ({materiaaleja})</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={t.pohjat} onChange={aseta('pohjat')} /> Kilpailun omat numerolappupohjat</label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={omistaja && t.jasenet} onChange={aseta('jasenet')} disabled={!omistaja || muitaJarjestajia < 1} />
              Järjestäjät ja käyttöoikeudet ({muitaJarjestajia} muuta){omistaja ? '' : ' · vain kilpailun omistaja'}
            </label>
          </div>
        </Paneeli>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={luo} disabled={kiireinen || puuttuu.length > 0}>Luo kilpailu</Button>
        {puuttuu.length ? <span className="text-sm text-[hsl(var(--muted-foreground))]">Puuttuu: {puuttuu.join(', ')}</span> : null}
      </div>
      <Viesti tyyppi="virhe">{virhe}</Viesti>
    </Sivu>
  );
}

function TyhjaKilpailu({ varasto }) {
  const [t, setT] = useState({
    tyyppi: 'COMPAK', nimi: '', alku: '', loppu: '', paikka: '', kiekot: 100, layoutMaara: '', asemiaPerLayout: '',
    joukkuekisa: false, piilotettu: true, testi: false, ilmoittautumistapa: 'SUOMISPORT', ryhmittain: false
  });
  const { kiireinen, virhe, aja } = useToiminto();
  const aseta = (k) => (e) => setT((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const tyyppi = KILPAILUTYYPIT[t.tyyppi];
  const paivat = t.alku && t.loppu && t.loppu > t.alku ? 2 : 1;

  const rakenne = useMemo(() => {
    try {
      return { r: suunnitteleRakenne({ tyyppi: t.tyyppi, kiekot: t.kiekot, paivat, layoutMaara: t.layoutMaara, asemiaPerLayout: t.asemiaPerLayout }) };
    } catch (e) {
      return { virhe: e.message };
    }
  }, [t.tyyppi, t.kiekot, paivat, t.layoutMaara, t.asemiaPerLayout]);

  const puuttuu = [!t.nimi.trim() && 'nimi', !t.alku && 'alkupäivä', rakenne.virhe && 'kelvollinen rakenne'].filter(Boolean);

  const luo = () => aja(async () => {
    const r = rakenne.r;
    const asetukset = {
      ...oletusAsetukset(t.tyyppi, { paivat: r.paivat, layoutejaEkanaPaivana: r.layoutit.filter((l) => l.paiva === 1).length, alkupaiva: t.alku }),
      ILMOITTAUTUMISTAPA: t.ilmoittautumistapa
    };
    if (t.tyyppi === 'COMPAK' && t.ryhmittain) {
      Object.assign(asetukset, { AIKATAULU_MALLI: 'GROUPS', AIKATAULURYHMAKOKO: '6', RYHMAVALI: '25', ISTUNTOTAUKO: '15' });
    }
    const { id, rakenneVirhe } = await varasto.luoKilpailu({
      kilpailu: { nimi: t.nimi.trim(), tyyppi: t.tyyppi, alku: t.alku, loppu: t.loppu || t.alku, paikka: t.paikka.trim(), joukkuekisa: t.joukkuekisa, piilotettu: t.piilotettu, testi: t.testi, asetukset },
      layoutit: r.layoutit.map((l) => ({ ...l, ohjelma: t.tyyppi === 'COMPAK' ? 'SSSD' : '' })),
      asemat: r.asemat.map((a) => ({ ...a, toinenParas: r.toinenParas }))
    });
    // Jos radat eivät tallentuneet, kilpailu on silti luotu: Radat-sivulla ne voi lisätä (ei toista kilpailua).
    if (rakenneVirhe) window.alert(`Kilpailu luotiin, mutta ratoja ei saatu tallennettua: ${rakenneVirhe}\nLisää radat Radat ja asemat -sivulla.`);
    siirry('k', id, rakenneVirhe ? 'radat' : 'yleiskatsaus');
  });

  return (
    <Sivu otsikko="Uusi kilpailu" kuvaus="Tiedot, joita ilmoittautuminen tarvitsee. Radat, asetukset, ryhmät ja aikataulu voi muuttaa myöhemmin."
      toiminnot={<a className="text-sm hover:underline" href={reitti()}>Peruuta</a>}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Paneeli otsikko="Perustiedot">
          <div className="grid gap-3 sm:grid-cols-2">
            <Kentta otsikko="Laji" className="sm:col-span-2">
              <select className={kenttaLuokka} value={t.tyyppi} onChange={(e) => setT((x) => ({ ...x, tyyppi: e.target.value, kiekot: OLETUSKIEKOT[e.target.value], layoutMaara: '', asemiaPerLayout: '' }))}>
                {Object.entries(KILPAILUTYYPIT).map(([k, v]) => <option key={k} value={k}>{v.nimi}</option>)}
              </select>
            </Kentta>
            <Kentta otsikko="Kilpailun nimi" className="sm:col-span-2">
              <input className={kenttaLuokka} value={t.nimi} onChange={aseta('nimi')} placeholder="esim. NoSA Compak 2027" />
            </Kentta>
            <Kentta otsikko="Alkaa"><input className={kenttaLuokka} type="date" value={t.alku} onChange={aseta('alku')} /></Kentta>
            <Kentta otsikko="Päättyy" ohje="Tyhjä = yksipäiväinen."><input className={kenttaLuokka} type="date" value={t.loppu} min={t.alku} onChange={aseta('loppu')} /></Kentta>
            <Kentta otsikko="Paikka" ohje="Paikkakunta säätiedotetta varten." className="sm:col-span-2">
              <input className={kenttaLuokka} value={t.paikka} onChange={aseta('paikka')} />
            </Kentta>
            <Kentta otsikko="Ilmoittautuminen" className="sm:col-span-2">
              <select className={kenttaLuokka} value={t.ilmoittautumistapa} onChange={aseta('ilmoittautumistapa')}>
                <option value="SUOMISPORT">Suomisport (lista tuodaan)</option>
                <option value="LOMAKE">Lomake tulospalvelussa</option>
              </select>
            </Kentta>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={t.joukkuekisa} onChange={aseta('joukkuekisa')} /> Joukkuekilpailu</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={t.piilotettu} onChange={aseta('piilotettu')} /> Piilotettu yleisöltä</label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={t.testi} onChange={aseta('testi')} /> Testikilpailu (voidaan poistaa myöhemmin Asetuksissa)
            </label>
          </div>
        </Paneeli>
        <Paneeli otsikko="Radat">
          <div className="grid gap-3 sm:grid-cols-2">
            <Kentta otsikko="Kiekkoja yhteensä" ohje={tyyppi.tasanJaettava ? 'Parillinen; jaetaan layouteille tasan.' : `${tyyppi.kiekotPerLayout} kiekkoa rataa kohden.`}>
              <input className={kenttaLuokka} type="number" min="25" step={tyyppi.tasanJaettava ? 2 : tyyppi.kiekotPerLayout} value={t.kiekot} onChange={aseta('kiekot')} />
            </Kentta>
            {tyyppi.tasanJaettava ? (
              <>
                <Kentta otsikko="Layoutteja" ohje="Tyhjä = enintään 50 kiekkoa layoutissa.">
                  <input className={kenttaLuokka} type="number" min="1" max="8" value={t.layoutMaara} onChange={aseta('layoutMaara')} />
                </Kentta>
                <Kentta otsikko="Asemia layoutissa">
                  <input className={kenttaLuokka} type="number" min="1" placeholder={String(tyyppi.asemiaPerLayout)} value={t.asemiaPerLayout} onChange={aseta('asemiaPerLayout')} />
                </Kentta>
              </>
            ) : null}
            {t.tyyppi === 'COMPAK' ? (
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" checked={t.ryhmittain} onChange={aseta('ryhmittain')} /> Ammutaan ryhmittäin (radan puhelin kirjaa ryhmät vuorotellen)
              </label>
            ) : null}
          </div>
          {rakenne.virhe ? <Viesti tyyppi="virhe" className="mt-3">{rakenne.virhe}</Viesti> : (
            <table className="mt-3 w-full text-sm">
              <thead><tr><th className={thLuokka}>Layout</th><th className={thLuokka}>Päivä</th><th className={thLuokka}>Asemat (kiekot)</th></tr></thead>
              <tbody>
                {rakenne.r.layoutit.map((l) => (
                  <tr key={l.nro} className="border-t border-[hsl(var(--border))]">
                    <td className={tdLuokka}>{l.nimi}</td>
                    <td className={tdLuokka}>{l.paiva}</td>
                    <td className={tdLuokka}>{rakenne.r.asemat.filter((a) => a.layoutNro === l.nro).map((a) => a.maks).join(' + ')} = {l.kiekot}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Paneeli>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={luo} disabled={kiireinen || puuttuu.length > 0}>Luo kilpailu</Button>
        {puuttuu.length ? <span className="text-sm text-[hsl(var(--muted-foreground))]">Puuttuu: {puuttuu.join(', ')}</span> : null}
      </div>
      <Viesti tyyppi="virhe">{virhe}</Viesti>
    </Sivu>
  );
}
