// src/hallinta/nakymat/Materiaalit.jsx
// Logot ja ohjeet (korvaa KISANSPEKSIT-välilehden LOGO: / OHJE: -rivit ja Driveen ladatut tiedostot). Tiedosto ladataan
// Vercel Blobiin (api/hallinta.js lataaMateriaali); julkinen sivu, numerolaput ja tulosteet näyttävät ne listan järjestyksessä.
// Kuvat pienennetään ja tallennetaan uudelleen selaimessa: suuri puhelinkuva mahtuu rajaan ja kuvan sijaintitiedot
// (EXIF) jäävät pois julkiselta sivulta.
import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, FileText, Link2, Trash2, Upload } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Kentta, Merkki, Paneeli, Sivu, Viesti } from '../komponentit/Yhteiset.jsx';
import { kenttaLuokka, pieniKentta, useToiminto } from '../komponentit/apu.js';
import {
  MATERIAALILAJIT, esikatseluOsoite, hyvaksytyt, lajinRivit, linkinVirhe, lisaaLinkki, maksKoko, nimea, nimiTiedostosta, onLadattu, poista, siirra
} from '../logiikka/materiaalit.js';

const KUVAN_MAKS_SIVU = 2000;
const MEGA = 1024 * 1024;

function luePohja64(blob) {
  return new Promise((ratkaise, hylkaa) => {
    const lukija = new FileReader();
    lukija.onload = () => ratkaise(String(lukija.result).replace(/^data:[^,]*,/, ''));
    lukija.onerror = () => hylkaa(new Error('Tiedostoa ei voitu lukea.'));
    lukija.readAsDataURL(blob);
  });
}

// Kuva piirretään uudelleen (enintään 2000 px pitkä sivu) samaan muotoon; PNG ja WebP säilyttävät läpinäkyvyyden.
async function valmisteleKuva(tiedosto) {
  let kuva;
  try {
    kuva = await createImageBitmap(tiedosto, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Kuvaa ei voitu lukea. Tallenna se PNG- tai JPEG-muodossa.');
  }
  const kerroin = Math.min(1, KUVAN_MAKS_SIVU / Math.max(kuva.width, kuva.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(kuva.width * kerroin));
  canvas.height = Math.max(1, Math.round(kuva.height * kerroin));
  canvas.getContext('2d').drawImage(kuva, 0, 0, canvas.width, canvas.height);
  kuva.close?.();
  const blob = await new Promise((r) => canvas.toBlob(r, tiedosto.type, 0.9));
  // Selain, joka ei osaa WebP-tallennusta, antaa PNG:n; palvelin tunnistaa muodon sisällöstä.
  if (!blob) throw new Error('Kuvaa ei voitu tallentaa.');
  return blob;
}

async function valmisteleTiedosto(tiedosto, tyyppi) {
  const mime = tiedosto.type;
  if (mime === 'image/svg+xml') throw new Error('SVG-kuvia ei hyväksytä. Tallenna logo PNG-kuvana (läpinäkyvä tausta säilyy).');
  if (!hyvaksytyt(tyyppi).split(',').includes(mime)) {
    throw new Error(tyyppi === 'LOGO' ? 'Logon pitää olla PNG-, JPEG- tai WebP-kuva.' : 'Hyväksytyt tiedostot: PDF, PNG, JPEG ja WebP.');
  }
  const blob = mime === 'application/pdf' ? tiedosto : await valmisteleKuva(tiedosto);
  const maks = maksKoko(blob.type || mime);
  if (blob.size > maks) throw new Error(`Tiedosto on liian suuri (${(blob.size / MEGA).toFixed(1)} Mt, enintään ${maks / MEGA} Mt).`);
  return { tiedosto: await luePohja64(blob), mime: blob.type || mime };
}

function Nimi({ arvo, onTallenna, disabled, nimi }) {
  const [teksti, setTeksti] = useState(arvo);
  const [vanha, setVanha] = useState(arvo);
  if (arvo !== vanha) {
    setVanha(arvo);
    setTeksti(arvo);
  }
  return (
    <input
      aria-label={nimi}
      className={`${pieniKentta} w-full min-w-0`}
      value={teksti}
      maxLength={200}
      disabled={disabled}
      onChange={(e) => setTeksti(e.target.value)}
      onBlur={() => { if (teksti.trim() && teksti.trim() !== arvo) onTallenna(teksti.trim()); else setTeksti(arvo); }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
}

function Esikatselu({ m }) {
  const osoite = esikatseluOsoite(m.url);
  const pdf = /\.pdf$|^data:application\/pdf/.test(m.url) || (m.tyyppi === 'OHJE' && !/\.(png|jpg|webp)$|^data:image/.test(m.url));
  if (pdf || !osoite) {
    return (
      <a href={osoite || undefined} target="_blank" rel="noreferrer" className="flex h-14 w-24 shrink-0 items-center justify-center rounded border border-[hsl(var(--border))] bg-slate-50" title="Avaa">
        <FileText className="h-6 w-6 text-slate-500" aria-hidden /><span className="sr-only">Avaa {m.nimi}</span>
      </a>
    );
  }
  return (
    <a href={osoite} target="_blank" rel="noreferrer" className="flex h-14 w-24 shrink-0 items-center justify-center rounded border border-[hsl(var(--border))] bg-[repeating-conic-gradient(#f1f5f9_0_25%,#fff_0_50%)] bg-[length:12px_12px]" title="Avaa">
      <img src={osoite} alt={m.nimi} className="max-h-12 max-w-[5.5rem] object-contain" loading="lazy" />
    </a>
  );
}

function Laji({ tyyppi, kisa, kiireinen, tallenna, lataa }) {
  const laji = MATERIAALILAJIT[tyyppi];
  const rivit = lajinRivit(kisa.materiaalit, tyyppi);
  const [nimi, setNimi] = useState('');
  const [linkki, setLinkki] = useState('');
  const [linkkiVirhe, setLinkkiVirhe] = useState('');
  const valitsin = useRef(null);
  const valittu = async (e) => {
    const tiedosto = e.target.files?.[0];
    e.target.value = '';
    if (!tiedosto) return;
    const ok = await lataa(tyyppi, nimi.trim() || nimiTiedostosta(tiedosto.name) || laji.yksi, tiedosto);
    if (ok) setNimi('');
  };
  const lisaa = async (e) => {
    e.preventDefault();
    const v = linkinVirhe(linkki);
    setLinkkiVirhe(v);
    if (v) return;
    const ok = await tallenna(lisaaLinkki(kisa.materiaalit, tyyppi, nimi.trim() || laji.yksi, linkki.trim()));
    if (ok) { setNimi(''); setLinkki(''); }
  };
  return (
    <Paneeli otsikko={laji.nimi}>
      {rivit.length ? (
        <ol className="divide-y divide-[hsl(var(--border))]">
          {rivit.map((m, i) => (
            <li key={m.id ?? `${m.url}-${i}`} className="flex flex-wrap items-center gap-3 py-2 sm:flex-nowrap">
              <Esikatselu m={m} />
              <div className="min-w-0 flex-1">
                <Nimi arvo={m.nimi} nimi={`Nimi: ${m.nimi}`} disabled={kiireinen} onTallenna={(n) => tallenna(nimea(kisa.materiaalit, tyyppi, i, n))} />
                <div className="mt-1">{onLadattu(m.url) ? <Merkki vari="vihrea">Ladattu</Merkki> : <Merkki>Linkki</Merkki>}</div>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button size="icon" variant="ghost" aria-label={`Siirrä ylös: ${m.nimi}`} disabled={kiireinen || i === 0} onClick={() => tallenna(siirra(kisa.materiaalit, tyyppi, i, -1))}><ArrowUp className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" aria-label={`Siirrä alas: ${m.nimi}`} disabled={kiireinen || i === rivit.length - 1} onClick={() => tallenna(siirra(kisa.materiaalit, tyyppi, i, 1))}><ArrowDown className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" aria-label={`Poista ${m.nimi}`} disabled={kiireinen} onClick={() => { if (window.confirm(`Poistetaanko ${m.nimi}?`)) tallenna(poista(kisa.materiaalit, tyyppi, i)); }}><Trash2 className="h-4 w-4" /></Button>
              </div>
            </li>
          ))}
        </ol>
      ) : <p className="text-sm text-[hsl(var(--muted-foreground))]">Ei vielä {tyyppi === 'LOGO' ? 'logoja' : 'ohjeita'}.</p>}

      <div className="mt-4 grid gap-3 border-t border-[hsl(var(--border))] pt-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <Kentta otsikko="Nimi" ohje={tyyppi === 'LOGO' ? 'Näkyy kuvan vaihtoehtoisena tekstinä, esim. sponsorin nimi.' : 'Näkyy linkin otsikkona, esim. Kilpailukutsu.'}>
          <input className={kenttaLuokka} value={nimi} maxLength={200} onChange={(e) => setNimi(e.target.value)} placeholder="Tiedoston nimestä, jos tyhjä" />
        </Kentta>
        <div>
          <input ref={valitsin} type="file" accept={hyvaksytyt(tyyppi)} className="hidden" onChange={valittu} />
          <Button type="button" disabled={kiireinen} onClick={() => valitsin.current?.click()}><Upload className="h-4 w-4" aria-hidden /> Lataa tiedosto…</Button>
        </div>
      </div>
      <p className="mt-1 text-xs text-[hsl(var(--muted-foreground))]">
        {tyyppi === 'LOGO' ? 'PNG, JPEG tai WebP, enintään 2 Mt. ' : 'PDF enintään 3 Mt, tai PNG-, JPEG- tai WebP-kuva. '}
        Tiedosto näkyy kaikille kilpailun sivulla, joten älä lataa yksityisiä tietoja.
      </p>
      <form className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end" onSubmit={lisaa}>
        <Kentta otsikko="…tai linkki" virhe={linkkiVirhe} ohje="Esim. Driveen jaettu tiedosto (https://…).">
          <input className={kenttaLuokka} type="url" inputMode="url" value={linkki} onChange={(e) => setLinkki(e.target.value)} placeholder="https://" />
        </Kentta>
        <Button type="submit" variant="secondary" disabled={kiireinen || !linkki.trim()}><Link2 className="h-4 w-4" aria-hidden /> Lisää linkki</Button>
      </form>
    </Paneeli>
  );
}

export default function Materiaalit({ varasto, kisa, setKisa }) {
  const { kiireinen, virhe, aja } = useToiminto();
  const id = kisa.kilpailu.id;
  const tallenna = (materiaalit) => aja(async () => {
    if (!materiaalit) return false;
    const uudet = await varasto.tallennaMateriaalit(id, materiaalit);
    setKisa((x) => ({ ...x, materiaalit: uudet }));
    return true;
  });
  const lataa = (tyyppi, nimi, tiedosto) => aja(async () => {
    const valmis = await valmisteleTiedosto(tiedosto, tyyppi);
    const uudet = await varasto.lataaMateriaali(id, { tyyppi, nimi, ...valmis });
    setKisa((x) => ({ ...x, materiaalit: uudet }));
    return true;
  });
  const piilossa = String(kisa.kilpailu.asetukset?.LOGOT_NAKYVYYS ?? 'TRUE').toUpperCase() === 'FALSE';
  return (
    <Sivu otsikko="Logot ja ohjeet" kuvaus="Sponsorien logot näkyvät kilpailun sivulla ja numerolapuissa tässä järjestyksessä. Ohjeet (kilpailukutsu, ratakartta, säännöt) näkyvät sivun Materiaalit-välilehdellä.">
      <Viesti tyyppi="virhe">{virhe}</Viesti>
      {piilossa ? <Viesti tyyppi="varoitus">Logot on piilotettu julkiselta sivulta (Asetukset › Sponsorilogot näkyvät = Ei).</Viesti> : null}
      <Laji tyyppi="LOGO" kisa={kisa} kiireinen={kiireinen} tallenna={tallenna} lataa={lataa} />
      <Laji tyyppi="OHJE" kisa={kisa} kiireinen={kiireinen} tallenna={tallenna} lataa={lataa} />
    </Sivu>
  );
}
