// src/hallinta/nakymat/Ranking.jsx
// Kauden ranking (korvaa rankingtaulukon KISAT- ja TULOKSET-välilehdet ja RANKING_vvvv-laskennan). Kausi on joko
// taulukkokausi (RANKING_LAHDE = TAULUKKO: muokataan taulukossa, tietokanta on kopio, jonka tuonti päivittää) tai
// tietokantakausi (kisat ja tulokset muokataan tässä). Laskenta: src/tietokanta/ranking.js, sama kuin julkisella sivulla.
import { useMemo, useState } from 'react';
import { Button } from '../../components/ui/button';
import { laskeRanking, rankingAsetukset, rankingLahde, rankingProsentti } from '../../tietokanta/ranking.js';
import { siirry } from '../reititys.js';
import { jasennaLiitetyt, luonnosApiksi, luonnosMallista, tyhjaKisa } from '../logiikka/ranking.js';
import { Kentta, Merkki, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { kenttaLuokka, pieniKentta, thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';

const TILAT = { 1: ['vihrea', 'Täysi'], 2: ['keltainen', 'Kesken'], 3: ['harmaa', 'SM puuttuu'] };
const KISAN_SARAKKEET = [
  ['koodi', 'Koodi', 'w-24'], ['nimi', 'Nimi', 'w-44'], ['laji', 'Laji', 'w-24'], ['taso', 'Taso', 'w-24'],
  ['kiekot', 'Kiekot', 'w-16'], ['paiva', 'Päivä', 'w-36'], ['viitetulos', 'Viitetulos', 'w-20'], ['paikka', 'Paikka', 'w-32'], ['jarjestaja', 'Järjestäjä', 'w-32']
];

function Saannot({ varasto, kisa, setKisa, muokattava, smKoodit }) {
  const k = kisa.kilpailu;
  const a = rankingAsetukset(k.asetukset);
  const alussa = { nimi: k.nimi || '', alku: k.alku || '', loppu: k.loppu || '', piilotettu: !!k.piilotettu, pakolliset: String(a.smPakolliset), muut: String(a.muut), ratkaiseva: a.ratkaiseva };
  const [s, setS] = useState(alussa);
  const kentta = (avain) => (e) => setS((x) => ({ ...x, [avain]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const { kiireinen, virhe, aja } = useToiminto();
  const lahde = rankingLahde(k);
  const tallenna = (muutos) => aja(async () => {
    const kilpailu = await varasto.paivitaKilpailu(k.id, muutos, k.versio);
    setKisa((x) => ({ ...x, kilpailu }));
  });
  const vaihdaLahde = (uusi) => {
    const ohje = uusi === 'TAULUKKO'
      ? 'Seuraava päivitys korvaa kauden kisat ja tulokset taulukosta. Tässä tehdyt muutokset katoavat. Jatketaanko?'
      : 'Kauden kisat ja tulokset muokataan jatkossa täällä, eikä taulukkoa enää tuoda. Jatketaanko?';
    if (window.confirm(ohje)) tallenna({ asetukset: { RANKING_LAHDE: uusi } });
  };
  const muuttui = Object.keys(alussa).some((avain) => s[avain] !== alussa[avain]);
  return (
    <Paneeli otsikko="Kausi, lähde ja säännöt">
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      {!muokattava ? <p className="mb-3 text-sm text-[hsl(var(--muted-foreground))]">Nimi, päivät ja näkyvyys tulevat kilpailurekisteristä ja säännöt taulukon KISAT-välilehdeltä.</p> : null}
      <div className="mb-3 grid gap-3 sm:grid-cols-4">
        <Kentta otsikko="Nimi" className="sm:col-span-2"><input className={kenttaLuokka} disabled={!muokattava} value={s.nimi} onChange={kentta('nimi')} /></Kentta>
        <Kentta otsikko="Alkaa"><input type="date" className={kenttaLuokka} disabled={!muokattava} value={s.alku} onChange={kentta('alku')} /></Kentta>
        <Kentta otsikko="Päättyy"><input type="date" className={kenttaLuokka} disabled={!muokattava} value={s.loppu} onChange={kentta('loppu')} /></Kentta>
        <label className="flex items-center gap-2 text-sm sm:col-span-4">
          <input type="checkbox" disabled={!muokattava} checked={s.piilotettu} onChange={kentta('piilotettu')} /> Piilotettu yleisöltä
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Kentta otsikko="Kauden lähde" ohje={lahde === 'TAULUKKO' ? 'Muokataan taulukossa, tietokanta päivittyy tuonnilla.' : 'Muokataan täällä.'}>
          <select className={kenttaLuokka} value={lahde} disabled={kiireinen} onChange={(e) => vaihdaLahde(e.target.value)}>
            <option value="TAULUKKO" disabled={!k.sheet_id}>Taulukko</option>
            <option value="TIETOKANTA">Tietokanta</option>
          </select>
        </Kentta>
        <Kentta otsikko="SM-tuloksia pakollisina">
          <input className={kenttaLuokka} inputMode="numeric" disabled={!muokattava} value={s.pakolliset} onChange={(e) => setS((x) => ({ ...x, pakolliset: e.target.value.replace(/\D/g, '') }))} />
        </Kentta>
        <Kentta otsikko="Muita tuloksia mukaan">
          <input className={kenttaLuokka} inputMode="numeric" disabled={!muokattava} value={s.muut} onChange={(e) => setS((x) => ({ ...x, muut: e.target.value.replace(/\D/g, '') }))} />
        </Kentta>
        <Kentta otsikko="Tasatilanteen ratkaiseva kisa">
          <select className={kenttaLuokka} disabled={!muokattava} value={s.ratkaiseva} onChange={(e) => setS((x) => ({ ...x, ratkaiseva: e.target.value }))}>
            <option value="">Ei ratkaisevaa</option>
            {[...new Set([...smKoodit, s.ratkaiseva].filter(Boolean))].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Kentta>
      </div>
      {muokattava && muuttui ? (
        <Button className="mt-3" size="sm" disabled={kiireinen || s.pakolliset === '' || s.muut === '' || !s.nimi.trim()}
          onClick={() => tallenna({
            nimi: s.nimi.trim(), alku: s.alku || null, loppu: s.loppu || null, piilotettu: s.piilotettu,
            asetukset: { RANKING_SM_PAKOLLISET: s.pakolliset, RANKING_MUUT: s.muut, RANKING_RATKAISEVA: s.ratkaiseva || null }
          })}>Tallenna</Button>
      ) : null}
    </Paneeli>
  );
}

export default function Ranking({ varasto, kisa, setKisa, istunto }) {
  const k = kisa.kilpailu;
  const lahde = rankingLahde(k);
  const muokattava = lahde === 'TIETOKANTA';
  const [luonnos, setLuonnos] = useState(() => luonnosMallista(kisa.ranking));
  const [muuttunut, setMuuttunut] = useState(false);
  const apiLuonnos = useMemo(() => luonnosApiksi(luonnos), [luonnos]);
  const koodit = apiLuonnos.kisat.map((x) => x.koodi.trim().toLowerCase());
  const tuplakoodit = new Set(koodit.filter((c, i) => c && koodit.indexOf(c) !== i));
  const [valittu, setValittu] = useState(() => luonnos.kisat[0]?._avain || '');
  const [liitos, setLiitos] = useState('');
  const [paivitys, setPaivitys] = useState(null);
  const { kiireinen, virhe, aja } = useToiminto();

  const muuta = (fn) => { setLuonnos((x) => fn(x)); setMuuttunut(true); };
  // Tulokset viittaavat kisan pysyvään avaimeen, joten koodin muokkaus ei siirrä niitä.
  const asetaKisa = (i, kentta, v) => muuta((x) => ({ ...x, kisat: x.kisat.map((r, j) => (j === i ? { ...r, [kentta]: v } : r)) }));
  const poistaKisa = (i) => {
    const { _avain: avain, koodi } = luonnos.kisat[i];
    const n = luonnos.tulokset.filter((t) => t.kisa === avain).length;
    if (n && !window.confirm(`Kisalla ${koodi} on ${n} tulosta. Poistetaanko kisa tuloksineen?`)) return;
    muuta((x) => ({ kisat: x.kisat.filter((_, j) => j !== i), tulokset: x.tulokset.filter((t) => t.kisa !== avain) }));
  };
  const asetaTulos = (indeksi, kentta, v) => muuta((x) => ({ ...x, tulokset: x.tulokset.map((t, j) => (j === indeksi ? { ...t, [kentta]: v } : t)) }));

  const lasketaan = useMemo(() => {
    try {
      return laskeRanking({ ...apiLuonnos, asetukset: k.asetukset });
    } catch {
      return { kisat: [], ampujat: [] };
    }
  }, [apiLuonnos, k.asetukset]);
  const nimet = useMemo(() => [...new Set(luonnos.tulokset.map((t) => t.nimi).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fi')), [luonnos.tulokset]);
  const valitunTulokset = luonnos.tulokset.map((t, i) => ({ ...t, i })).filter((t) => t.kisa === valittu);
  const uusiLuonnos = (ranking) => {
    const l = luonnosMallista(ranking);
    setLuonnos(l);
    setMuuttunut(false);
    setValittu((v) => l.kisat.find((x) => x.koodi === luonnos.kisat.find((y) => y._avain === v)?.koodi)?._avain || l.kisat[0]?._avain || '');
  };

  const tallenna = () => aja(async () => {
    const uusi = await varasto.tallennaRanking(k.id, apiLuonnos);
    setKisa(uusi);
    uusiLuonnos(uusi.ranking);
  });
  const paivitaTaulukosta = () => aja(async () => {
    const { tulos, kisa: uusi } = await varasto.paivitaRankingTaulukosta(k.id);
    setPaivitys(tulos);
    setKisa(uusi);
    uusiLuonnos(uusi.ranking);
  });
  const seuraavaKausi = () => aja(async () => {
    const vuosi = Number(String(k.alku || '').slice(0, 4)) || new Date().getFullYear();
    const siirra = (p) => (p ? `${Number(p.slice(0, 4)) + 1}${p.slice(4)}` : null);
    const nimi = /\d{4}/.test(k.nimi) ? k.nimi.replace(String(vuosi), String(vuosi + 1)) : `${k.nimi} ${vuosi + 1}`;
    if (!window.confirm(`Luodaanko kausi "${nimi}" näillä säännöillä ja kisoilla (ilman päiviä ja tuloksia)?`)) return;
    const a = k.asetukset || {};
    const { id } = await varasto.luoRankingKausi({
      kilpailu: { nimi, tyyppi: 'RANKING', alku: siirra(k.alku), loppu: siirra(k.loppu), paikka: k.paikka || '', piilotettu: true,
        asetukset: { RANKING_LAHDE: 'TIETOKANTA', RANKING_SM_PAKOLLISET: a.RANKING_SM_PAKOLLISET ?? '2', RANKING_MUUT: a.RANKING_MUUT ?? '2', ...(a.RANKING_RATKAISEVA ? { RANKING_RATKAISEVA: a.RANKING_RATKAISEVA } : {}) } },
      kisat: apiLuonnos.kisat.map((x) => ({ ...x, paiva: '', viitetulos: '', naiset_kasin: '', nuoret_kasin: '', ikamiehet_kasin: '' }))
    });
    siirry('k', id, 'ranking');
  });

  return (
    <Sivu otsikko="Ranking" kuvaus="Kauden kisat, tulokset ja säännöt. Pisteet = tulos / kisan voittajatulos; mukaan pakolliset SM-tulokset ja parhaat muut."
      toiminnot={istunto.paakayttaja ? <Button size="sm" variant="outline" disabled={kiireinen || muuttunut} onClick={seuraavaKausi}>Seuraava kausi…</Button> : null}>
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      <Saannot key={`${k.versio}-${lahde}`} varasto={varasto} kisa={kisa} setKisa={setKisa} muokattava={muokattava}
        smKoodit={luonnos.kisat.filter((x) => x.sm_ryhma && x.koodi).map((x) => x.koodi)} />

      {!muokattava ? (
        <Viesti tyyppi="tieto">
          Kisat ja tulokset muokataan <a className="underline" href={`https://docs.google.com/spreadsheets/d/${k.sheet_id}/edit`} target="_blank" rel="noreferrer">rankingtaulukossa</a>.
          Julkinen sivu lukee taulukkoa suoraan, ja tietokannan kopio päivittyy vain tästä (tai tuonti.yml:n rankingit-ajosta).
          <Button className="ml-3" size="sm" disabled={kiireinen} onClick={paivitaTaulukosta}>Päivitä taulukosta nyt</Button>
          {paivitys ? (
            <span className="mt-2 block">
              Päivitetty: {paivitys.kisat} kisaa, {paivitys.tulokset} tulosta.{' '}
              {paivitys.ok ? `Laskenta täsmää taulukkoon (${paivitys.tasmaa} ampujaa).` : `Eroja taulukon laskentaan: ${paivitys.huomiot.join('; ')}`}
            </span>
          ) : null}
        </Viesti>
      ) : null}

      <Paneeli otsikko={`Kisat (${luonnos.kisat.length})`} toiminnot={muokattava ? <Button size="sm" variant="outline" onClick={() => muuta((x) => ({ ...x, kisat: [...x.kisat, tyhjaKisa()] }))}>Lisää kisa</Button> : null}>
        <div className="overflow-x-auto">
          <table className="text-sm">
            <thead><tr>{[...KISAN_SARAKKEET.slice(0, 4).map((c) => c[1]), 'SM', ...KISAN_SARAKKEET.slice(4).map((c) => c[1]), 'Tuloksia', ''].map((h) => <th key={h} className={thLuokka}>{h}</th>)}</tr></thead>
            <tbody>
              {luonnos.kisat.map((r, i) => (
                <tr key={r._avain} className={`border-t border-[hsl(var(--border))] ${tuplakoodit.has(r.koodi.trim().toLowerCase()) ? 'bg-red-50' : ''}`}>
                  {KISAN_SARAKKEET.map(([kentta, otsikko, leveys], j) => (
                    <FragmentSolu key={kentta} ennen={j === 4 ? (
                      <td className={tdLuokka}><input type="checkbox" aria-label={`${r.koodi} SM-ryhmä`} disabled={!muokattava} checked={!!r.sm_ryhma} onChange={(e) => asetaKisa(i, 'sm_ryhma', e.target.checked)} /></td>
                    ) : null}>
                      <td className={tdLuokka}>
                        <input aria-label={`${r.koodi || 'kisa'} ${otsikko}`} className={`${pieniKentta} ${leveys}`} disabled={!muokattava} type={kentta === 'paiva' ? 'date' : 'text'}
                          inputMode={['kiekot', 'viitetulos'].includes(kentta) ? 'decimal' : undefined} value={r[kentta]} onChange={(e) => asetaKisa(i, kentta, e.target.value)} />
                      </td>
                    </FragmentSolu>
                  ))}
                  <td className={`${tdLuokka} text-right tabular-nums`}>{luonnos.tulokset.filter((t) => t.kisa === r._avain).length}</td>
                  <td className={tdLuokka}>{muokattava ? <Button size="sm" variant="ghost" onClick={() => poistaKisa(i)}>Poista</Button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Paneeli>

      <Paneeli otsikko="Tulokset" toiminnot={
        <select aria-label="Kisa" className={pieniKentta} value={valittu} onChange={(e) => setValittu(e.target.value)}>
          {luonnos.kisat.map((x) => <option key={x._avain} value={x._avain}>{x.koodi || '(ei koodia)'} {x.nimi}</option>)}
        </select>}>
        <datalist id="ranking-nimet">{nimet.map((n) => <option key={n} value={n} />)}</datalist>
        <div className="overflow-x-auto">
          <table className="text-sm">
            <thead><tr>{['Nimi', 'Sarja', 'Seura', 'Tulos', ''].map((h) => <th key={h} className={thLuokka}>{h}</th>)}</tr></thead>
            <tbody>
              {valitunTulokset.map((t) => (
                <tr key={t.i} className="border-t border-[hsl(var(--border))]">
                  <td className={tdLuokka}><input aria-label="Nimi" list="ranking-nimet" className={`${pieniKentta} w-56`} disabled={!muokattava} value={t.nimi} onChange={(e) => asetaTulos(t.i, 'nimi', e.target.value)} /></td>
                  <td className={tdLuokka}><input aria-label={`${t.nimi} sarja`} className={`${pieniKentta} w-16`} disabled={!muokattava} value={t.sarja} onChange={(e) => asetaTulos(t.i, 'sarja', e.target.value)} /></td>
                  <td className={tdLuokka}><input aria-label={`${t.nimi} seura`} className={`${pieniKentta} w-32`} disabled={!muokattava} value={t.seura} onChange={(e) => asetaTulos(t.i, 'seura', e.target.value)} /></td>
                  <td className={tdLuokka}><input aria-label={`${t.nimi} tulos`} className={`${pieniKentta} w-20`} inputMode="decimal" disabled={!muokattava} value={t.tulos} onChange={(e) => asetaTulos(t.i, 'tulos', e.target.value.replace(',', '.'))} /></td>
                  <td className={tdLuokka}>{muokattava ? <Button size="sm" variant="ghost" onClick={() => muuta((x) => ({ ...x, tulokset: x.tulokset.filter((_, j) => j !== t.i) }))}>Poista</Button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {muokattava && valittu ? (
          <div className="mt-3 space-y-2">
            <Button size="sm" variant="outline" onClick={() => muuta((x) => ({ ...x, tulokset: [...x.tulokset, { kisa: valittu, nimi: '', sarja: '', seura: '', tulos: '' }] }))}>Lisää tulos</Button>
            <Kentta otsikko="Liitä tulokset" ohje="Rivi per ampuja: Nimi, Sarja, Seura, Tulos (sarkaimin, esim. taulukosta kopioituna, tai puolipistein). Sama nimi korvaa ampujan tuloksen.">
              <textarea className={`${kenttaLuokka} h-24 font-mono`} value={liitos} onChange={(e) => setLiitos(e.target.value)} />
            </Kentta>
            <Button size="sm" variant="outline" disabled={!jasennaLiitetyt(liitos, valittu).length} onClick={() => {
              const uudet = jasennaLiitetyt(liitos, valittu);
              const korvattavat = new Set(uudet.map((u) => u.nimi.toLowerCase()));
              muuta((x) => ({ ...x, tulokset: [...x.tulokset.filter((t) => t.kisa !== valittu || !korvattavat.has(t.nimi.toLowerCase())), ...uudet] }));
              setLiitos('');
            }}>Lisää {jasennaLiitetyt(liitos, valittu).length || ''} riviä</Button>
          </div>
        ) : null}
      </Paneeli>

      {muokattava ? (
        <div className="sticky bottom-0 z-10 flex items-center gap-3 rounded-lg border border-[hsl(var(--border))] bg-white/95 p-3 shadow-sm">
          <Button disabled={!muuttunut || kiireinen || tuplakoodit.size > 0} onClick={tallenna}>Tallenna kisat ja tulokset</Button>
          {tuplakoodit.size ? <span className="text-sm text-red-700">Kahdella kisalla on sama koodi.</span> : null}
          {muuttunut ? <Button variant="ghost" disabled={kiireinen} onClick={() => uusiLuonnos(kisa.ranking)}>Peru muutokset</Button> : null}
        </div>
      ) : null}

      <Paneeli otsikko={`Ranking (${lasketaan.ampujat.length} ampujaa)${muuttunut ? ': tallentamattomin muutoksin' : ''}`}>
        <div className="overflow-x-auto">
          <table className="text-sm">
            <thead><tr>{['Sija', 'Nimi', 'Sarja', 'Seura', 'Yhteensä', 'Tuloksia', ...lasketaan.kisat.map((x) => x.koodi), 'Tila'].map((h) => <th key={h} className={thLuokka}>{h}</th>)}</tr></thead>
            <tbody>
              {lasketaan.ampujat.map((a) => (
                <tr key={a.nimi} className="border-t border-[hsl(var(--border))]">
                  <td className={`${tdLuokka} tabular-nums`}>{a.sija}</td>
                  <td className={tdLuokka}>{a.nimi}</td>
                  <td className={tdLuokka}>{a.sarja}</td>
                  <td className={tdLuokka}>{a.seura}</td>
                  <td className={`${tdLuokka} text-right font-semibold tabular-nums`}>{rankingProsentti(a.yhteensa)}</td>
                  <td className={`${tdLuokka} text-right tabular-nums`}>{a.tuloksia}</td>
                  {a.tulokset.map((t) => (
                    <td key={t.koodi} className={`${tdLuokka} text-right tabular-nums ${t.mukana ? 'font-semibold' : 'text-[hsl(var(--muted-foreground))]'}`}>{rankingProsentti(t.pisteet)}</td>
                  ))}
                  <td className={tdLuokka}><Merkki vari={TILAT[a.tila][0]}>{TILAT[a.tila][1]}</Merkki></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Paneeli>
    </Sivu>
  );
}

function FragmentSolu({ ennen, children }) {
  return <>{ennen}{children}</>;
}
