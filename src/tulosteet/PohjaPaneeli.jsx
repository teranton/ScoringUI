// Numerolappupohjien hallinta tulosteet-sivulla: tuonti Google Slidesista, kuvapohja (Canva tai muu palvelu:
// taustakuva + tekstikentät), kenttien paikat, kisan oletuspohja ja poisto. Pohjat tallentuvat tietokantaan.
import { useState } from 'react';
import { PAIKKAMERKIT, kuvaPohja, pohjanKentat, pohjanPaikkamerkit } from './pohja.js';
import { kuvaDataOsoitteeksi, lahetaPohjatoiminto } from './pohjat.js';

const KOOT = {
  'A4-vaaka': [297, 210], 'A4-pysty': [210, 297], 'A5-vaaka': [210, 148], 'A5-pysty': [148, 210]
};

const syote = 'rounded border border-slate-300 px-2 py-1 text-sm';
const nappi = 'rounded border border-slate-400 bg-white px-3 py-1 text-sm hover:bg-slate-50 disabled:opacity-40';

function Luku({ otsikko, arvo, aseta, askel = 1 }) {
  return (
    <label className="flex flex-col text-xs">
      <span className="text-slate-600">{otsikko}</span>
      <input type="number" step={askel} className={`${syote} w-20`} value={arvo} onChange={(e) => aseta(Number(e.target.value))} />
    </label>
  );
}

function KenttaMuokkain({ pohja, setPohja }) {
  const kentat = pohjanKentat(pohja);
  const muuta = (indeksi, fn) => {
    const elementit = pohja.elementit.map((e, i) => (i === indeksi ? fn(structuredClone(e)) : e));
    setPohja({ ...pohja, elementit });
  };
  const lisaa = () => {
    const uusi = kuvaPohja({ leveysMm: pohja.leveysMm, korkeusMm: pohja.korkeusMm }).elementit.at(-1);
    uusi.y = pohja.korkeusMm / 2;
    setPohja({ ...pohja, elementit: [...pohja.elementit, uusi] });
  };
  return (
    <div className="flex flex-col gap-2">
      {kentat.map(({ indeksi, merkki, osa, kappale, e }) => (
        <div key={indeksi} className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col text-xs">
            <span className="text-slate-600">Kenttä</span>
            <input className={`${syote} w-44`} value={merkki} onChange={(ev) => muuta(indeksi, (x) => { x.teksti.kappaleet[0].osat[0].teksti = ev.target.value; return x; })} />
          </label>
          <Luku otsikko="Vasen mm" arvo={e.x} aseta={(v) => muuta(indeksi, (x) => ({ ...x, x: v }))} />
          <Luku otsikko="Ylä mm" arvo={e.y} aseta={(v) => muuta(indeksi, (x) => ({ ...x, y: v }))} />
          <Luku otsikko="Leveys mm" arvo={e.w} aseta={(v) => muuta(indeksi, (x) => ({ ...x, w: v }))} />
          <Luku otsikko="Koko pt" arvo={osa.kokoPt} aseta={(v) => muuta(indeksi, (x) => {
            x.teksti.kappaleet[0].osat[0].kokoPt = v;
            x.h = Math.round(v * 25.4 / 72 * 1.3 * 10) / 10;
            return x;
          })} />
          <label className="flex flex-col text-xs">
            <span className="text-slate-600">Tasaus</span>
            <select className={syote} value={kappale.tasaus} onChange={(ev) => muuta(indeksi, (x) => { x.teksti.kappaleet[0].tasaus = ev.target.value; return x; })}>
              <option value="vasen">vasen</option><option value="keski">keski</option><option value="oikea">oikea</option>
            </select>
          </label>
          <label className="flex flex-col text-xs">
            <span className="text-slate-600">Väri</span>
            <input type="color" className="h-8 w-10" value={osa.vari} onChange={(ev) => muuta(indeksi, (x) => { x.teksti.kappaleet[0].osat[0].vari = ev.target.value; return x; })} />
          </label>
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={osa.lihava} onChange={(ev) => muuta(indeksi, (x) => {
              Object.assign(x.teksti.kappaleet[0].osat[0], { lihava: ev.target.checked, paksuus: ev.target.checked ? 700 : 400 });
              return x;
            })} /> lihava
          </label>
          <input className={`${syote} w-32`} value={osa.fontti} title="Fontti (Google Fonts -nimi tai koneen fontti)"
            onChange={(ev) => muuta(indeksi, (x) => { x.teksti.kappaleet[0].osat[0].fontti = ev.target.value; return x; })} />
          <button type="button" className={nappi} onClick={() => setPohja({ ...pohja, elementit: pohja.elementit.filter((_, i) => i !== indeksi) })}>Poista</button>
        </div>
      ))}
      <div className="text-xs text-slate-500">
        Paikkamerkit: {PAIKKAMERKIT.map((m) => `{{${m}}}`).join(', ')}. Mitat sivun vasemmasta yläkulmasta.
        <button type="button" className={`${nappi} ml-2`} onClick={lisaa}>Lisää kenttä</button>
      </div>
    </div>
  );
}

export default function PohjaPaneeli({ kisaId, pohjat, oletus, valittu, pohja, setPohja, muutettu, onTallennettu, onPoistettu, onOletus }) {
  const [osoite, setOsoite] = useState('');
  const [dia, setDia] = useState('');
  const [nimi, setNimi] = useState('');
  const [yhteinen, setYhteinen] = useState(false);
  const [koko, setKoko] = useState('');
  const [tila, setTila] = useState('');
  const [virhe, setVirhe] = useState('');
  const [kaynnissa, setKaynnissa] = useState(false);
  // Nimi ja yhteisyys koskevat valittua pohjaa: toisen pohjan valinta tyhjentää ne, jotta tallennus ei nimeä
  // pohjaa uudelleen edellisen kuvan tai tuonnin nimellä. Uusi kuvapohja ('uusi') pitää tiedostosta otetun nimen.
  const [nimenPohja, setNimenPohja] = useState(valittu);
  if (valittu !== nimenPohja) {
    setNimenPohja(valittu);
    if (valittu !== 'uusi') { setNimi(''); setYhteinen(false); }
  }
  const rivi = pohjat.find((p) => String(p.id) === String(valittu));
  const demo = !kisaId;

  const aja = async (fn) => {
    setVirhe(''); setTila(''); setKaynnissa(true);
    try { await fn(); } catch (e) { setVirhe(e.message); } finally { setKaynnissa(false); }
  };

  const tuoSlides = () => aja(async () => {
    const v = await lahetaPohjatoiminto('tuoSlidesPohja', { id: kisaId, osoite, sivu: dia ? Number(dia) - 1 : undefined, nimi: nimi || undefined, yhteinen });
    const merkit = pohjanPaikkamerkit(v.pohja.pohja);
    setTila(`Tuotu dia ${v.dia + 1}/${v.dioja}. Paikkamerkit: ${merkit.length ? merkit.join(', ') : 'ei yhtään (lappu tulostuu samanlaisena)'}.`
      + (v.varoitukset.length ? ` Huom: ${v.varoitukset.join('; ')}.` : ''));
    onTallennettu(v.pohja);
  });

  const valitseKuva = (tiedosto) => aja(async () => {
    if (!tiedosto) return;
    const { src, leveys, korkeus } = await kuvaDataOsoitteeksi(tiedosto);
    const avain = koko || (leveys >= korkeus ? 'A4-vaaka' : 'A4-pysty');
    const [leveysMm, korkeusMm] = KOOT[avain];
    setKoko(avain);
    setPohja(kuvaPohja({ src, leveysMm, korkeusMm }), { uusi: true });
    if (!nimi) setNimi(tiedosto.name.replace(/\.[a-z0-9]+$/i, ''));
    setTila('Kuva ladattu. Siirrä kentät paikoilleen ja tallenna.');
  });

  const tallenna = (uutena) => aja(async () => {
    const v = await lahetaPohjatoiminto('tallennaTulostepohja', {
      id: kisaId, pohjaId: uutena ? undefined : rivi?.id, nimi: nimi || (uutena ? `${rivi?.nimi || 'Kuvapohja'}${rivi ? ' (kopio)' : ''}` : undefined), yhteinen, pohja
    });
    setTila('Pohja tallennettu.');
    onTallennettu(v.pohja);
  });

  const poista = () => aja(async () => {
    if (!window.confirm(`Poistetaanko pohja ${rivi.nimi}?`)) return;
    await lahetaPohjatoiminto('poistaTulostepohja', { pohjaId: rivi.id });
    onPoistettu(rivi.id);
  });

  const asetaOletus = (id) => aja(async () => {
    await lahetaPohjatoiminto('tallennaKisa', { id: kisaId, muutokset: { asetukset: { NUMEROLAPPU_POHJA: id ? String(id) : null } } });
    onOletus(id);
  });

  return (
    <div className="pohja-muokkain flex flex-col gap-3 text-sm">
      {demo && <div className="text-xs text-amber-700">Demo: pohjia ei tallenneta. Kisan sivulla pohjat tallentuvat tietokantaan.</div>}
      <div className="flex flex-wrap items-end gap-2">
        <span className="w-48 font-medium">Tuo Google Slidesista</span>
        <input className={`${syote} w-96`} placeholder="https://docs.google.com/presentation/d/…" value={osoite} onChange={(e) => setOsoite(e.target.value)} />
        <input className={`${syote} w-16`} placeholder="dia" value={dia} onChange={(e) => setDia(e.target.value)} title="Dian numero (tyhjä = ensimmäinen, jossa on {{X}})" />
        <button type="button" className={nappi} disabled={demo || kaynnissa || !osoite} onClick={tuoSlides}>Tuo</button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <span className="w-48 font-medium">Kuvapohja (Canva tms.)</span>
        <select className={syote} value={koko} onChange={(e) => setKoko(e.target.value)} title="Lapun koko">
          <option value="">Koko kuvan mukaan</option>
          {Object.keys(KOOT).map((k) => <option key={k} value={k}>{k.replace('-', ' ')}</option>)}
        </select>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => valitseKuva(e.target.files?.[0])} />
      </div>
      <div className="text-xs text-slate-500">
        Slides: ScoringLibin numerolappupohja ({'{{X}}'}, {'{{Etunimi}} {{Sukunimi}}'}, {'{{Seura}}'}, {'{{Sarja}}'}, RED_BAR-muoto) toimii sellaisenaan.
        Canva ja muut: vie lappu PNG- tai JPG-kuvana ilman nimiä ja numeroa, ja aseta kentät tässä.
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-xs">
          <span className="text-slate-600">Pohjan nimi</span>
          <input className={`${syote} w-56`} value={nimi} placeholder={rivi?.nimi || 'esim. NoSA 2027'} onChange={(e) => setNimi(e.target.value)} />
        </label>
        <label className="flex items-center gap-1 text-xs">
          <input type="checkbox" checked={yhteinen} onChange={(e) => setYhteinen(e.target.checked)} /> Kaikkien kisojen käyttöön
        </label>
        {pohja && (
          <>
            <button type="button" className={nappi} disabled={demo || kaynnissa || (!muutettu && rivi)} onClick={() => tallenna(!rivi)}>
              {rivi ? 'Tallenna muutokset' : 'Tallenna pohja'}
            </button>
            {rivi && <button type="button" className={nappi} disabled={demo || kaynnissa} onClick={() => tallenna(true)}>Tallenna uutena</button>}
          </>
        )}
        {rivi && (
          <>
            <button type="button" className={nappi} disabled={demo || kaynnissa || String(oletus) === String(rivi.id)} onClick={() => asetaOletus(rivi.id)}>
              {String(oletus) === String(rivi.id) ? 'Kisan oletuspohja' : 'Käytä kisan oletuksena'}
            </button>
            <button type="button" className={nappi} disabled={demo || kaynnissa} onClick={poista}>Poista pohja</button>
          </>
        )}
        {!rivi && oletus && <button type="button" className={nappi} disabled={demo || kaynnissa} onClick={() => asetaOletus(null)}>Oletuslappu kisan oletukseksi</button>}
      </div>
      {pohja && <KenttaMuokkain pohja={pohja} setPohja={setPohja} />}
      {tila && <div className="text-xs text-emerald-700">{tila}</div>}
      {virhe && <div className="text-xs text-red-700">{virhe}</div>}
    </div>
  );
}
