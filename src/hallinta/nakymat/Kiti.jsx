// src/hallinta/nakymat/Kiti.jsx
// Kiti (korvaa ScoringLibin Kiti-tuonnin, KITI_DATA-välilehden ja Suomisport-tuonnin TUOMARIKORTTI-sarakkeen):
// tuomarikorttien tarkistus Sportti-ID:llä ja tulosten lähetys Kitin kilpailuun. Tunnukset ovat palvelimella.
import { useMemo, useState } from 'react';
import { BadgeCheck, Download, Send, ShieldAlert } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { saa } from '../logiikka/oikeudet.js';
import { KITI_OTSIKOT, eiKorttia, kitiRivit, kitiValilehti, tuomariOk } from '../logiikka/kiti.js';
import { Kentta, Merkki, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { pieniKentta, thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';

const KORTIN_VARI = { VOIMASSA: 'vihrea', VANHENTUNUT: 'keltainen', EI_KORTTIA: 'punainen', EI_PROFIILIA: 'harmaa', VIRHE: 'harmaa' };

// Kitin tiedostotuonti lukee vain .xlsx:ää. Kirjoitin ladataan vasta painettaessa, joten sivun paketti ei kasva.
async function lataaKitiXlsx(nimi, rivit) {
  const { luoXlsx, XLSX_TYYPPI } = await import('../logiikka/xlsx.js');
  const tavut = await luoXlsx([kitiValilehti(rivit)]);
  const url = URL.createObjectURL(new Blob([tavut], { type: XLSX_TYYPPI }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nimi;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Tuomarikortit({ varasto, kisa, setKisa }) {
  const [tilat, setTilat] = useState(null);
  const [vainOngelmat, setVainOngelmat] = useState(true);
  const [ilmoitus, setIlmoitus] = useState('');
  const { kiireinen, virhe, aja } = useToiminto();
  const mukana = kisa.osallistujat.filter((o) => !o.peruttu && o.nimi);
  const idlla = mukana.filter((o) => o.sporttiId);

  const tarkista = () => aja(async () => {
    const { tilat: t } = await varasto.kitiTuomarit(kisa.kilpailu.id, [...new Set(idlla.map((o) => String(o.sporttiId)))]);
    setTilat(t);
    setIlmoitus('');
  });
  // Bib-tuomaroinnissa (Numerolaput ja tuomarointi) tuomaroiva ilman voimassa olevaa korttia merkitään ei-tuomaroivaksi.
  // Vain tarkistetut: haun virhe tai puuttuva Sportti-ID ei tarkoita, ettei korttia ole.
  const ilmanKorttia = tilat ? mukana.filter((o) => o.tuomari && o.sporttiId && eiKorttia(tilat[String(o.sporttiId)])) : [];
  const merkitse = () => aja(async () => {
    if (!window.confirm(`Merkitäänkö ${ilmanKorttia.length} ampujaa ei-tuomaroiviksi (ei voimassa olevaa haulikon tuomarikorttia)?`)) return;
    let n = 0;
    for (const o of ilmanKorttia) {
      const uusi = await varasto.paivitaOsallistuja(kisa.kilpailu.id, { id: o.id, versio: o.versio, tuomari: false });
      // Jokainen tallennus heti näkymään: jos seuraava epäonnistuu, jo tallennetut eivät jää vanhalle versiolle.
      setKisa((x) => ({ ...x, osallistujat: x.osallistujat.map((y) => (y.id === uusi.id ? uusi : y)) }));
      n++;
      setIlmoitus(`${n} ampujaa merkitty ei-tuomaroiviksi.`);
    }
  });

  const naytettavat = mukana.filter((o) => {
    if (!tilat || !vainOngelmat) return true;
    return !tuomariOk(tilat[String(o.sporttiId)]);
  });

  return (
    <Paneeli
      otsikko="Tuomarikortit"
      toiminnot={<Button size="sm" disabled={kiireinen || !idlla.length} onClick={tarkista}><BadgeCheck className="h-4 w-4" aria-hidden /> {kiireinen ? 'Tarkistetaan…' : 'Tarkista Kitistä'}</Button>}
    >
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      <Viesti tyyppi="ok">{ilmoitus}</Viesti>
      <p className="mb-2 text-xs text-[hsl(var(--muted-foreground))]">
        Haulikon tuomarikortti (YT, I tai II luokka) ja sen voimassaolo luetaan liiton Kitistä Sportti-ID:llä. {mukana.length - idlla.length ? `${mukana.length - idlla.length} ampujalta puuttuu Sportti-ID.` : ''}
      </p>
      {tilat ? (
        <>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={vainOngelmat} onChange={(e) => setVainOngelmat(e.target.checked)} /> Vain ilman voimassa olevaa korttia</label>
            {ilmanKorttia.length ? (
              <Button size="sm" variant="outline" disabled={kiireinen} onClick={merkitse}><ShieldAlert className="h-4 w-4" aria-hidden /> Merkitse {ilmanKorttia.length} tuomaroivaa ei-tuomaroiviksi</Button>
            ) : null}
          </div>
          <div className="max-h-[50vh] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white"><tr>{['Nro', 'Nimi', 'Sarja', 'Sportti-ID', 'Tuomaroi', 'Tuomarikortti'].map((h) => <th key={h} className={thLuokka}>{h}</th>)}</tr></thead>
              <tbody>{naytettavat.map((o) => {
                const t = o.sporttiId ? tilat[String(o.sporttiId)] : null;
                return (
                  <tr key={o.id} className="border-t border-[hsl(var(--border))]">
                    <td className={tdLuokka}>{o.numero}</td>
                    <td className={tdLuokka}>{o.nimi}</td>
                    <td className={tdLuokka}>{o.sarja}</td>
                    <td className={tdLuokka}>{o.sporttiId || '–'}</td>
                    <td className={tdLuokka}>{o.tuomari ? 'Kyllä' : 'Ei'}</td>
                    <td className={tdLuokka}>
                      {t ? <Merkki vari={KORTIN_VARI[t.tila] || 'harmaa'}>{t.teksti}{t.voimassa && t.tila === 'VOIMASSA' ? `, voimassa ${t.voimassa}` : ''}</Merkki> : <span className="text-xs">Ei Sportti-ID:tä</span>}
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        </>
      ) : null}
    </Paneeli>
  );
}

function TuloksetKitiin({ varasto, kisa, setKisa, istunto }) {
  const { rivit, virheet, tasoitukset } = useMemo(() => kitiRivit(kisa), [kisa]);
  const sidottu = String(kisa.kilpailu.asetukset?.KITI_KILPAILU || '');
  const [kitiKilpailu, setKitiKilpailu] = useState(sidottu);
  const saaLahettaa = saa(kisa.rooli, 'kitiLahetys', { paakayttaja: istunto.paakayttaja });
  const [tulos, setTulos] = useState(null);
  const { kiireinen, virhe, aja } = useToiminto();
  const henkiloita = rivit.filter((r) => !r.team_name).length;

  // Uusi yritys lähettää vain rivit, joita ei vielä lähetetty tai jotka Kiti hylkäsi; onnistuneita ei lähetetä toiste.
  const uusinta = tulos && tulos.kilpailu === Number(kitiKilpailu) ? tulos.tulokset.filter((t) => !t.ok && !t.tuntematon).map((t) => t.rivi) : null;
  const laheta = () => aja(async () => {
    const n = Number(kitiKilpailu);
    if (!Number.isInteger(n) || n <= 0) throw new Error('Anna Kitin kilpailun numero (positiivinen kokonaisluku).');
    if (uusinta) {
      if (!uusinta.length) throw new Error('Kaikki rivit on jo lähetetty tähän kilpailuun.');
      if (!window.confirm(`Lähetetäänkö uudelleen ${uusinta.length} lähettämätöntä tai hylättyä riviä Kitin kilpailuun ${n}? Onnistuneita rivejä ei lähetetä toiste.`)) return;
      const v = await varasto.kitiLahetys(kisa.kilpailu.id, n, uusinta.map((r) => rivit[r - 1]));
      const uudet = new Map(v.tulokset.map((t) => [uusinta[t.rivi - 1], { ...t, rivi: uusinta[t.rivi - 1] }]));
      setTulos({ ...tulos, osoite: v.osoite || tulos.osoite, keskeytyi: v.keskeytyi, tulokset: tulos.tulokset.map((t) => uudet.get(t.rivi) || t) });
      return;
    }
    if (!window.confirm(`Lähetetäänkö ${rivit.length} tulosriviä Kitin kilpailuun ${n}? Palvelin lähettää oletuksena Kitin testipalveluun, ellei tuotantoa ole otettu käyttöön. Tulokset jäävät Kitissä hyväksymättä ja piiloon, kunnes ne hyväksytään siellä.`)) return;
    setTulos({ ...(await varasto.kitiLahetys(kisa.kilpailu.id, n, rivit)), kilpailu: n });
    // Palvelin sitoo kisan tähän Kitin kilpailuun (KITI_KILPAILU).
    setKisa((x) => ({ ...x, kilpailu: { ...x.kilpailu, asetukset: { ...x.kilpailu.asetukset, KITI_KILPAILU: String(n) } } }));
  });
  const epaonnistuneet = tulos?.tulokset.filter((t) => !t.ok) || [];
  const rivinNimi = (nro) => {
    const r = rivit[nro - 1];
    return r ? (r.team_name || `${r.last_name} ${r.first_name}`.trim()) + ` (${r.category})` : `Rivi ${nro}`;
  };

  return (
    <Paneeli
      otsikko="Tulokset Kitiin"
      toiminnot={<Button size="sm" variant="outline" disabled={!rivit.length} onClick={() => aja(() => lataaKitiXlsx(`kiti-${kisa.kilpailu.id}.xlsx`, rivit))}><Download className="h-4 w-4" aria-hidden /> Lataa Excel (.xlsx)</Button>}
    >
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      <p className="mb-3 text-sm">
        {rivit.length} riviä: {henkiloita} henkilötulosta (yhteistulokset sarjassa Y ja sarjojen tulokset) ja {rivit.length - henkiloita} joukkuetulosta.
        Osatulokset {String(kisa.kilpailu.asetukset?.['Vain päivätulokset'] || '').toUpperCase() === 'TRUE' ? 'päivittäin' : 'asemittain (enintään 8)'}.
      </p>
      {tasoitukset ? (
        <Viesti tyyppi="tieto" className="mb-3">
          Tulokset ja sijat sisältävät tasoituskiekot (asetus Tasoituskiekot sarjoittain). Poista asetus, jos Kitiin pitää lähettää pelkät osumat.
        </Viesti>
      ) : null}
      {virheet.length ? (
        <Viesti tyyppi="varoitus" className="mb-3">
          <div>Kiti ei hyväksy näitä rivejä ennen kuin Sportti-ID lisätään (Osallistujat):</div>
          <ul className="mt-1 list-disc pl-5 text-xs">{virheet.slice(0, 12).map((v) => <li key={v}>{v}</li>)}</ul>
          {virheet.length > 12 ? <div className="text-xs">…ja {virheet.length - 12} muuta</div> : null}
        </Viesti>
      ) : null}
      {!saaLahettaa ? <Viesti className="mb-2">Tulokset Kitiin lähettää kilpailun omistaja. Voit ladata rivit Excel-tiedostona Kitin tiedostotuontiin.</Viesti> : null}
      {saaLahettaa ? <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); laheta(); }}>
        <Kentta otsikko="Kitin kilpailun numero" ohje={sidottu ? `Kisa on sidottu Kitin kilpailuun ${sidottu}; vain pääkäyttäjä voi vaihtaa sen.` : 'Kilpailu luodaan ensin Kitissä. Ensimmäinen lähetys sitoo kisan tähän numeroon.'}>
          <input className={`${pieniKentta} w-32`} inputMode="numeric" value={kitiKilpailu} onChange={(e) => setKitiKilpailu(e.target.value.replace(/\D/g, ''))} required />
        </Kentta>
        <Button type="submit" disabled={kiireinen || !rivit.length}><Send className="h-4 w-4" aria-hidden /> {kiireinen ? 'Lähetetään…' : uusinta ? `Lähetä ${uusinta.length} puuttuvaa` : 'Lähetä Kitiin'}</Button>
      </form> : null}
      {tulos ? (
        <div className="mt-3 space-y-2">
          <Viesti tyyppi={epaonnistuneet.length ? 'varoitus' : 'ok'}>
            {tulos.tulokset.length - epaonnistuneet.length} riviä lähetetty, {epaonnistuneet.length} epäonnistui{tulos.osoite ? ` (${tulos.osoite})` : ''}.
            {tulos.keskeytyi ? ` Lähetys keskeytyi: ${tulos.keskeytyi}.` : ''}
            {tulos.tulokset.some((t) => t.tuntematon) ? ' Osa riveistä voi olla jo Kitissä (vastaus katosi): tarkista ne Kitistä ennen kuin lähetät niitä käsin.' : ''}
          </Viesti>
          {epaonnistuneet.length ? (
            <ul className="max-h-60 overflow-auto text-xs">{epaonnistuneet.map((t) => <li key={t.rivi} className="border-t border-[hsl(var(--border))] py-1"><strong>{rivinNimi(t.rivi)}:</strong> {t.virhe}</li>)}</ul>
          ) : null}
        </div>
      ) : null}
      <details className="mt-3 text-xs">
        <summary className="cursor-pointer text-[hsl(var(--muted-foreground))]">Näytä rivit</summary>
        <div className="mt-2 max-h-80 overflow-auto">
          <table className="text-xs">
            <thead className="sticky top-0 bg-white"><tr>{KITI_OTSIKOT.map((h) => <th key={h} className="px-1 py-1 text-left font-semibold">{h}</th>)}</tr></thead>
            <tbody>{rivit.map((r, i) => <tr key={i} className="border-t border-[hsl(var(--border))]">{KITI_OTSIKOT.map((h) => <td key={h} className="px-1 py-0.5">{r[h]}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </details>
    </Paneeli>
  );
}

export default function Kiti(props) {
  return (
    <Sivu otsikko="Kiti" kuvaus="Ampumaurheiluliiton Kiti: tuomarikorttien tarkistus ennen kisaa ja tulosten lähetys kisan jälkeen.">
      <Tuomarikortit {...props} />
      <TuloksetKitiin {...props} />
    </Sivu>
  );
}
