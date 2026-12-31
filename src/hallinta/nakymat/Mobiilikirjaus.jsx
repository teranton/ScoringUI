// src/hallinta/nakymat/Mobiilikirjaus.jsx
// Kilpailupäivän mobiilikirjaus (korvaa ScoringLibin valikon 📱 Mobiilikirjaus): rata-, layout- ja ryhmäkoodit
// QR-koodeina, laitteiden tila, vaihto-PIN-koodit, paperikortteihin siirto, kaikilta poistetut kiekot ja
// testien jälkeinen nollaus. Koodit ja PIN-koodit allekirjoittaa palvelin.
import { useCallback, useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Copy, Download, Eye, FileText, KeyRound, Printer, QrCode, RefreshCw, RotateCcw, Smartphone, Trash2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { saa } from '../logiikka/oikeudet.js';
import {
  kirjausKohteet, kirjaustapa, koodiKohteet, laitteenTila, mobiiliTuonti, poistetutListana, poistonVirhe
} from '../logiikka/mobiili.js';
import { Kentta, Latautuu, Merkki, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { pieniKentta, thLuokka, tdLuokka, useToiminto } from '../komponentit/apu.js';

const TILAN_VARI = {
  vapaa: 'harmaa', kaytossa: 'sininen', luovutettu: 'keltainen', valmis: 'vihrea', paperilla: 'oranssi', lukittu: 'punainen'
};
const TILAN_NIMI = {
  vapaa: 'Vapaa', kaytossa: 'Käytössä', luovutettu: 'Luovutettu', valmis: 'Valmis', paperilla: 'Paperilla', lukittu: 'Lukittu'
};

function QrKuva({ linkki, otsikko }) {
  const kuva = useMemo(() => {
    try {
      const qr = qrcode(0, 'M');
      qr.addData(linkki);
      qr.make();
      return qr.createDataURL(5, 2);
    } catch {
      return null;
    }
  }, [linkki]);
  return kuva ? <img src={kuva} alt={`QR-koodi: ${otsikko}`} className="h-44 w-44 [image-rendering:pixelated]" /> : <p className="text-xs">QR-koodi ei mahdu: kopioi linkki.</p>;
}

function KoodiKortti({ k, koodi, laite, kiireinen }) {
  const tila = laitteenTila(laite, k);
  // Käytössä olevan kohteen koodi piilotetaan, ettei samaa koodia anneta kahdelle (Näytä ryhmäkoodit).
  const [nayta, setNayta] = useState(tila.luokka === 'vapaa' || tila.luokka === 'luovutettu');
  const [kopioitu, setKopioitu] = useState(false);
  const kopioi = async () => {
    try {
      await navigator.clipboard.writeText(koodi.linkki);
      setKopioitu(true);
    } catch {
      window.prompt('Kopioi linkki', koodi.linkki);
    }
  };
  return (
    <li className="flex break-inside-avoid flex-col items-center gap-2 rounded-lg border border-[hsl(var(--border))] p-3 text-center">
      <div className="text-lg font-bold">{k.otsikko}</div>
      {k.nimet?.length > 1 || (k.nimet?.[0] && k.nimet[0] !== k.otsikko) ? <div className="text-xs text-[hsl(var(--muted-foreground))]">{k.nimet.join(' · ')}</div> : null}
      {nayta ? <QrKuva linkki={koodi.linkki} otsikko={k.otsikko} /> : (
        <Button variant="outline" size="sm" onClick={() => setNayta(true)} className="my-12 print:hidden"><Eye className="h-4 w-4" aria-hidden /> Näytä koodi</Button>
      )}
      <Merkki vari={TILAN_VARI[tila.luokka]}>{TILAN_NIMI[tila.luokka]}</Merkki>
      <p className="text-xs text-[hsl(var(--muted-foreground))]">{tila.teksti}</p>
      <Button variant="ghost" size="sm" disabled={kiireinen} onClick={kopioi} className="print:hidden"><Copy className="h-4 w-4" aria-hidden /> {kopioitu ? 'Kopioitu' : 'Kopioi linkki'}</Button>
    </li>
  );
}

// Mobiilitulokset tuloksiin (ScoringLibin Tuo mobiilitulokset tuloksiin): valmiit kortit tyhjiin tuloksiin, erot ja
// keskeneräiset listana. SUORAAN-asetuksella laitteet kirjoittavat itse; tuonti on silloin varmistus.
function MobiiliTulokset({ varasto, kisa, setKisa, suoraan }) {
  const [tuonti, setTuonti] = useState(null);
  const [ilmoitus, setIlmoitus] = useState('');
  const { kiireinen, virhe, aja } = useToiminto();
  const hae = () => aja(async () => {
    setIlmoitus('');
    setTuonti(mobiiliTuonti(kisa, await varasto.mobiiliKortit(kisa.kilpailu.id)));
  });
  const tuo = () => aja(async () => {
    const muutokset = tuonti.tuotavat.map((t, i) => ({ osallistujaId: t.osallistujaId, asemaNro: t.asemaNro, osumat: t.osumat, versio: 0, avain: `mobiili-${Date.now().toString(36)}-${i}` }));
    const v = await varasto.tallennaTulokset(kisa.kilpailu.id, muutokset);
    const avaimella = new Map(muutokset.map((m) => [m.avain, m]));
    const uudet = {};
    for (const t of v.tallennetut || []) {
      const m = avaimella.get(t.avain);
      if (m) uudet[`${m.osallistujaId}:${m.asemaNro}`] = { osumat: m.osumat, versio: t.versio ?? 1 };
    }
    const kisaUusi = { ...kisa, tulokset: { ...kisa.tulokset, ...uudet } };
    setKisa((x) => ({ ...x, tulokset: { ...x.tulokset, ...uudet } }));
    setTuonti(mobiiliTuonti(kisaUusi, (await varasto.mobiiliKortit(kisa.kilpailu.id))));
    const ohi = (v.ristiriidat?.length || 0) + (v.virheet?.length || 0);
    setIlmoitus(`${Object.keys(uudet).length} tulosta tuotu.${ohi ? ` ${ohi} jäi tuomatta (joku muutti solun tai arvo hylättiin).` : ''}`);
  });
  const rivi = (r) => `Nro ${r.nro} ${r.nimi}, asema ${r.asemaNro ?? r.sarake}`;
  return (
    <Paneeli otsikko="Mobiilitulokset tuloksiin" toiminnot={<Button size="sm" variant="outline" disabled={kiireinen} onClick={hae}><Download className="h-4 w-4" aria-hidden /> Hae kortit</Button>}>
      <p className="mb-2 text-xs text-[hsl(var(--muted-foreground))]">
        {suoraan ? 'Laitteet kirjoittavat valmiit tulokset suoraan (SUORAAN). Tämä tuo puuttuvat varmistukseksi.' : 'Valmiiden korttien tulokset viedään tyhjiin tulossoluihin. Täytettyä tulosta ei muuteta: erot listataan tarkistettaviksi.'}
      </p>
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      <Viesti tyyppi="ok">{ilmoitus}</Viesti>
      {tuonti ? (
        <div className="space-y-2 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{tuonti.tuotavat.length} valmista tulosta tuotavissa · {tuonti.erot.length} eroa · {tuonti.keskeneraiset.length} keskeneräistä · {tuonti.nimiEri.length} nimi ei täsmää</span>
            <Button size="sm" disabled={kiireinen || !tuonti.tuotavat.length} onClick={tuo}>Tuo {tuonti.tuotavat.length} tulosta</Button>
          </div>
          {tuonti.erot.length ? (
            <details open><summary className="cursor-pointer font-medium">Erot (mobiili ≠ tulokset)</summary>
              <ul className="text-xs">{tuonti.erot.map((r) => <li key={`${r.nro}:${r.asemaNro}`}>{rivi(r)}: mobiili {r.mobiili}, tuloksissa {r.tuloksissa}</li>)}</ul>
            </details>
          ) : null}
          {tuonti.nimiEri.length ? (
            <details><summary className="cursor-pointer font-medium">Kortin nimi ei vastaa numeroa</summary>
              <ul className="text-xs">{tuonti.nimiEri.map((r) => <li key={`${r.nro}:${r.sarake}`}>Nro {r.nro}, asema {r.sarake}: kortilla {r.nimi}, nyt {r.nykyinen}</li>)}</ul>
            </details>
          ) : null}
          {tuonti.keskeneraiset.length ? (
            <details><summary className="cursor-pointer font-medium">Keskeneräiset kortit</summary>
              <ul className="text-xs">{tuonti.keskeneraiset.map((r) => <li key={`${r.nro}:${r.sarake}`}>{rivi(r)}: {r.tulos} osumaa tähän asti</li>)}</ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </Paneeli>
  );
}

export default function Mobiilikirjaus({ varasto, kisa, setKisa, istunto }) {
  const id = kisa.kilpailu.id;
  const tapa = kirjaustapa(kisa);
  const kohteet = useMemo(() => kirjausKohteet(kisa), [kisa]);
  const koodiKohteetLista = useMemo(() => koodiKohteet(kisa), [kisa]);
  const [tila, setTila] = useState(null);
  const [koodit, setKoodit] = useState(null);
  const [pinit, setPinit] = useState(null);
  const [poisto, setPoisto] = useState({ sarake: '', kiekko: '' });
  const [ilmoitus, setIlmoitus] = useState('');
  const { kiireinen, virhe, setVirhe, aja } = useToiminto();
  const omistaja = saa(kisa.rooli, 'mobiiliNollaus', { paakayttaja: istunto.paakayttaja });

  const paivita = useCallback(() => aja(async () => setTila(await varasto.mobiiliTila(id))), [aja, varasto, id]);
  useEffect(() => {
    varasto.mobiiliTila(id).then(setTila).catch((e) => setVirhe(e.message));
  }, [varasto, id, setVirhe]);

  const poistetut = poistetutListana(kisa.kilpailu.asetukset?.POISTETUT_KIEKOT);
  const paivitaKilpailu = (kilpailu) => setKisa((x) => ({ ...x, kilpailu }));

  // Koodilista tulee palvelimelta (se allekirjoittaa koodit); otsikot omasta kohdelistasta, kun kohde löytyy.
  const naytaKoodit = () => aja(async () => {
    const lista = await varasto.mobiiliKoodit(id);
    setKoodit(lista.map((k) => {
      const oma = koodiKohteetLista.find((x) => x.kohde === k.kohde);
      return { koodi: k, kohde: { ...(oma || { kohde: k.kohde, otsikko: k.otsikko || k.kohde }), ...(k.nimet && !oma ? { nimet: k.nimet } : {}) } };
    }));
  });
  const naytaPinit = () => aja(async () => {
    setPinit(await varasto.vaihtoPinit(id));
    setTila(await varasto.mobiiliTila(id));
  });
  const vaihdaPaperi = (k, paperille) => aja(async () => {
    const kysymys = paperille
      ? `Siirretäänkö ${k.otsikko} paperikortteihin? Laite lopettaa kirjauksen ja näyttää keskeneräiset kortit paperille kopioitaviksi.`
      : `Jatketaanko ${k.otsikko} mobiilikirjauksella? Paperilta syötetyt tulokset ohitetaan linjalla.`;
    if (!window.confirm(kysymys)) return;
    const laitteet = await varasto.tallennaPaperitila(id, k.kohde, paperille);
    setTila((t) => ({ ...(t || {}), laitteet }));
  });
  const poistaKiekko = () => aja(async () => {
    const p = { sarake: Number(poisto.sarake), kiekko: Number(poisto.kiekko) };
    const v = poistonVirhe(kisa, p);
    if (v) throw new Error(v);
    const kohde = kisa.kilpailu.tyyppi === 'COMPAK' ? `radan ${p.sarake}` : `aseman ${p.sarake}`;
    if (!window.confirm(`Poistetaanko ${kohde} kiekko ${p.kiekko} kaikilta? Kiekko merkitään nollaksi jokaisella mobiilikortilla. Paperikortit korjataan käsin.`)) return;
    const { kilpailu, tulokset, kortteja, paivitetyt, tarkistettavat } = await varasto.poistaKiekot(id, `${p.sarake}/${p.kiekko}`);
    // Palvelin voi muuttaa pääsivun tuloksia (tulos seuraa korttia): näkymät saavat uudet tulokset ja versiot.
    setKisa((x) => ({ ...x, kilpailu, ...(tulokset ? { tulokset } : {}) }));
    setPoisto({ sarake: '', kiekko: '' });
    setIlmoitus(`Kiekko ${p.sarake}/${p.kiekko} poistettu kaikilta${kortteja ? `: ${kortteja} aloitettua korttia muutettu` : ''}${paivitetyt ? `, ${paivitetyt} tulosta päivitetty` : ''}. Laitteet ohittavat sen.${tarkistettavat?.length ? ` Tarkista käsin ${tarkistettavat.length} tulosta, jotka eivät vastanneet korttia.` : ''}`);
  });
  const palautaKiekko = (p) => aja(async () => {
    if (!window.confirm(`Palautetaanko kiekko ${p.sarake}/${p.kiekko}? Korttien aiemmat merkinnät palautetaan muutoslokista.`)) return;
    const { kilpailu, tulokset } = await varasto.poistaKiekot(id, `${p.sarake}/${p.kiekko}`, { palauta: true });
    setKisa((x) => ({ ...x, kilpailu, ...(tulokset ? { tulokset } : {}) }));
    setIlmoitus(`Kiekko ${p.sarake}/${p.kiekko} palautettu.`);
  });
  const nollaa = () => aja(async () => {
    const vastaus = window.prompt('Tyhjennetäänkö mobiilikirjauksen tiedot (kortit, laitteet, loki ja poistetut kiekot)? Pääsivun tulokset jäävät. Kirjoita NOLLAA vahvistaaksesi.');
    if (String(vastaus || '').trim().toUpperCase() !== 'NOLLAA') return;
    const { kilpailu, mobiili } = await varasto.nollaaMobiili(id);
    paivitaKilpailu(kilpailu);
    setTila(mobiili);
    setKoodit(null);
    setPinit(null);
    setIlmoitus('Mobiilikirjauksen tiedot tyhjennetty. Laitteet pudottavat vanhat korttinsa, kun ne avaavat koodin seuraavan kerran.');
  });

  if (!tapa) {
    return <Sivu otsikko="Mobiilikirjaus"><Viesti>Mobiilikirjaus on käytössä Compak-, Sporting-, FITASC- ja ESP-kilpailuissa.</Viesti></Sivu>;
  }
  const kohdeNimi = tapa === 'ryhma' ? 'ryhmä' : tapa === 'layout' ? 'layout' : 'rata';
  const kohteen = { ryhma: 'ryhmän', layout: 'layoutin', rata: 'radan' }[tapa];
  const laitteet = tila?.laitteet || {};
  const pinNimi = (kohde) => kohteet.find((k) => k.kohde === kohde)?.otsikko || kohde;
  const suoraan = String(kisa.kilpailu.asetukset?.MOBIILI_TULOKSET || '').toUpperCase() === 'SUORAAN';

  return (
    <Sivu
      otsikko="Mobiilikirjaus"
      kuvaus={tapa === 'ryhma'
        ? 'Ryhmän kirjaaja skannaa ryhmäkoodin puhelimellaan. Koodeja ei tulosteta korteille: anna ne toimistosta.'
        : tapa === 'layout'
          ? 'Compak ryhmittäin: yksi puhelin per rata kirjaa layoutin ryhmät vuorotellen ja jatkaa saman radan seuraavalle layoutille.'
          : 'Yksi laite per rata. Laite kirjaa radan linjan aikataulun mukaan.'}
      toiminnot={<Button variant="outline" disabled={kiireinen} onClick={paivita}><RefreshCw className="h-4 w-4" aria-hidden /> Päivitä tila</Button>}
    >
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      <Viesti tyyppi="ok">{ilmoitus}</Viesti>
      {tapa === 'ryhma' && !kohteet.length ? <Viesti tyyppi="varoitus">Ryhmiä ei ole vielä jaettu. Jaa ryhmät ensin (Arvonta ja ryhmät).</Viesti> : null}

      <Paneeli otsikko="Laitteet" toiminnot={<span className="text-xs text-[hsl(var(--muted-foreground))]">{suoraan ? 'Valmiit tulokset menevät suoraan tuloksiin (asetus SUORAAN).' : 'Toimisto vie valmiit tulokset tuloksiin (asetus TOIMISTO).'}</span>}>
        {!tila && !virhe ? <Latautuu /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr>{[kohdeNimi[0].toUpperCase() + kohdeNimi.slice(1), 'Tila', 'Tiedot', ''].map((h) => <th key={h} className={thLuokka}>{h}</th>)}</tr></thead>
              <tbody>{kohteet.map((k) => {
                const l = laitteet[k.kohde];
                const t = laitteenTila(l, k);
                return (
                  <tr key={k.kohde} className="border-t border-[hsl(var(--border))]">
                    <td className={`${tdLuokka} font-medium`}>{k.otsikko}{k.ampujia ? <span className="ml-1 text-xs text-[hsl(var(--muted-foreground))]">({k.ampujia} amp.)</span> : null}</td>
                    <td className={tdLuokka}><Merkki vari={TILAN_VARI[t.luokka]}>{TILAN_NIMI[t.luokka]}</Merkki></td>
                    <td className={`${tdLuokka} text-xs`}>{t.teksti}</td>
                    <td className={`${tdLuokka} text-right`}>
                      {l?.paperilla
                        ? <Button size="sm" variant="outline" disabled={kiireinen} onClick={() => vaihdaPaperi(k, false)}><Smartphone className="h-4 w-4" aria-hidden /> Jatka mobiililla</Button>
                        : <Button size="sm" variant="outline" disabled={kiireinen} onClick={() => vaihdaPaperi(k, true)}><FileText className="h-4 w-4" aria-hidden /> Paperille</Button>}
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
      </Paneeli>

      <Paneeli
        otsikko={tapa === 'ryhma' ? 'Ryhmäkoodit' : 'Ratakoodit'}
        toiminnot={(
          <>
            <Button size="sm" disabled={kiireinen || !koodiKohteetLista.length} onClick={naytaKoodit}><QrCode className="h-4 w-4" aria-hidden /> {koodit ? 'Luo uudelleen' : 'Näytä koodit'}</Button>
            {koodit ? <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4" aria-hidden /> Tulosta</Button> : null}
          </>
        )}
      >
        {!koodit ? (
          <p className="text-sm text-[hsl(var(--muted-foreground))]">
            Koodit ovat voimassa 14 päivää, joten ne voi tulostaa viikkoa ennen kisaa. Käytössä olevan {kohteen} koodi on piilotettu, ettei sitä anneta kahdelle laitteelle.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {koodit.map(({ kohde: k, koodi }) => <KoodiKortti key={k.kohde} k={k} koodi={koodi} laite={laitteet[k.kohde]} kiireinen={kiireinen} />)}
          </ul>
        )}
      </Paneeli>

      <div className="grid gap-4 lg:grid-cols-2">
        <Paneeli otsikko="Laitteen vaihto: PIN-koodit" toiminnot={<Button size="sm" variant="outline" disabled={kiireinen} onClick={naytaPinit}><KeyRound className="h-4 w-4" aria-hidden /> Näytä PIN-koodit</Button>}>
          <p className="mb-2 text-xs text-[hsl(var(--muted-foreground))]">
            Kun laite hajoaa tai unohtuu, uusi laite skannaa saman koodin ja ottaa {kohteen} tällä kertakäyttöisellä PIN-koodilla. Listan avaaminen avaa myös väärien PIN-koodien lukituksen.
          </p>
          {pinit ? (pinit.length ? (
            <ul className="space-y-1 text-sm">{pinit.map((p) => (
              <li key={p.kohde} className="flex items-center justify-between gap-2 border-t border-[hsl(var(--border))] py-1">
                <span>{pinNimi(p.kohde)}{p.avattu ? <span className="ml-2 text-xs text-amber-700">lukitus avattu</span> : null}</span>
                <span className="font-mono text-lg font-bold tracking-widest">{p.pin}</span>
              </li>
            ))}</ul>
          ) : <p className="text-sm">Ei käytössä olevia laitteita: uusi laite ottaa {kohteen} ilman PIN-koodia.</p>) : null}
        </Paneeli>

        <Paneeli otsikko="Poista kiekko kaikilta">
          <p className="mb-2 text-xs text-[hsl(var(--muted-foreground))]">
            Kun heittolaite hajoaa tai kiekon lentorata muuttuu liikaa. Kiekko on kaikilla mobiilikorteilla nolla, ja laitteet ohittavat sen.
          </p>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); poistaKiekko(); }}>
            <Kentta otsikko={kisa.kilpailu.tyyppi === 'COMPAK' ? 'Rata' : 'Asema'}>
              <select className={pieniKentta} value={poisto.sarake} onChange={(e) => setPoisto({ ...poisto, sarake: e.target.value })} required>
                <option value="">Valitse</option>
                {kisa.asemat.map((a) => <option key={a.nro} value={a.nro}>{a.nro}</option>)}
              </select>
            </Kentta>
            <Kentta otsikko="Kiekko"><input className={`${pieniKentta} w-20`} type="number" min="1" value={poisto.kiekko} onChange={(e) => setPoisto({ ...poisto, kiekko: e.target.value })} required /></Kentta>
            <Button type="submit" variant="outline" className="border-rose-300 text-rose-700" disabled={kiireinen}><Trash2 className="h-4 w-4" aria-hidden /> Poista kaikilta</Button>
          </form>
          {poistetut.length ? (
            <ul className="mt-3 space-y-1 text-sm">{poistetut.map((p) => (
              <li key={`${p.sarake}/${p.kiekko}`} className="flex items-center justify-between border-t border-[hsl(var(--border))] py-1">
                <span>{kisa.kilpailu.tyyppi === 'COMPAK' ? 'Rata' : 'Asema'} {p.sarake}, kiekko {p.kiekko}</span>
                <Button size="sm" variant="ghost" disabled={kiireinen} onClick={() => palautaKiekko(p)}><RotateCcw className="h-4 w-4" aria-hidden /> Palauta</Button>
              </li>
            ))}</ul>
          ) : null}
        </Paneeli>
      </div>

      <MobiiliTulokset varasto={varasto} kisa={kisa} setKisa={setKisa} suoraan={suoraan} />

      {omistaja ? (
        <Paneeli otsikko="Testien jälkeen">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p className="max-w-2xl text-[hsl(var(--muted-foreground))]">
              Tyhjentää mobiilikortit, laitteet, lokin ja poistetut kiekot. Laite, joka ei ole nähnyt nollausta, pudottaa vanhat korttinsa, joten testikortit eivät palaa. Pääsivun tulokset jäävät.
              {tila?.nollattu ? ` Viimeksi nollattu ${tila.nollattu}.` : ''}
            </p>
            <Button variant="outline" className="border-rose-300 text-rose-700" disabled={kiireinen} onClick={nollaa}><Trash2 className="h-4 w-4" aria-hidden /> Tyhjennä mobiilikirjauksen tiedot</Button>
          </div>
        </Paneeli>
      ) : null}
    </Sivu>
  );
}
