// src/hallinta/nakymat/Kirjautuminen.jsx
// Kirjautuminen Google-tilillä (Google Identity Services, ID-tunniste). Palvelin tarkistaa tunnisteen ja
// antaa istuntoevästeen; oikeudet tulevat kilpailun jäsenyyksistä, ei Driven jaosta. Mallissa riittää sähköposti.
import { useEffect, useRef, useState } from 'react';
import { LogIn } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { googleClientId, lataaGoogleKirjautuminen } from '../../utils/googleKayttaja';
import { Kentta, Paneeli, Viesti } from '../komponentit/Yhteiset.jsx';
import { kenttaLuokka, useToiminto } from '../komponentit/apu.js';

function GoogleNappi({ onTunniste, onVirhe, vihje }) {
  const paikka = useRef(null);
  useEffect(() => {
    let peruttu = false;
    lataaGoogleKirjautuminen().then(() => {
      if (peruttu || !paikka.current) return;
      window.google.accounts.id.initialize({
        client_id: googleClientId(),
        callback: (v) => (v?.credential ? onTunniste(v.credential) : onVirhe('Kirjautuminen epäonnistui.')),
        auto_select: false,
        ux_mode: 'popup',
        // Kutsulinkistä: Google ehdottaa kutsuttua tiliä. Vain ehdotus; palvelin tarkistaa jäsenyyden.
        ...(vihje ? { login_hint: vihje } : {})
      });
      window.google.accounts.id.renderButton(paikka.current, { theme: 'outline', size: 'large', text: 'signin_with', locale: 'fi' });
    }).catch((e) => onVirhe(e.message));
    return () => { peruttu = true; };
  }, [onTunniste, onVirhe, vihje]);
  return <div ref={paikka} />;
}

// `vanhentunut`: edellisen istunnon sähköposti, kun istunto vanheni kesken työn (näytetään sivun päällä).
export default function Kirjautuminen({ varasto, onKirjautunut, kutsu = null, vanhentunut = '' }) {
  const { kiireinen, virhe, setVirhe, aja } = useToiminto();
  const [sahkoposti, setSahkoposti] = useState(kutsu?.sahkoposti || vanhentunut || '');
  const malli = varasto.tyyppi === 'malli';
  const clientId = googleClientId();

  const kirjaudu = (tiedot) => aja(async () => {
    try {
      onKirjautunut(await varasto.kirjaudu(tiedot));
    } catch (e) {
      // Väärä tili kutsulinkistä: kerrotaan, millä tilillä kutsu aukeaa.
      if (kutsu?.sahkoposti) throw new Error(`${e.message}. Kutsu on tilille ${kutsu.sahkoposti}: kirjaudu sillä.`, { cause: e });
      throw e;
    }
  });

  return (
    <div className="mx-auto max-w-md">
      <Paneeli otsikko={kutsu ? 'Kutsu kilpailun järjestäjäksi' : vanhentunut ? 'Kirjaudu uudelleen' : 'Kirjaudu järjestäjänä'}>
        <div className="space-y-4">
          {vanhentunut ? (
            <p className="text-sm">
              Kirjautuminen on vanhentunut. Kirjaudu uudelleen, niin jatkat tältä sivulta. Tallentamattomat muutokset
              säilyvät sivulla; tallenna ne uudelleen kirjautumisen jälkeen.
            </p>
          ) : kutsu?.sahkoposti ? (
            <p className="text-sm">
              Sinut on kutsuttu kilpailun järjestäjäksi. Kirjaudu Google-tilillä <strong>{kutsu.sahkoposti}</strong>:
              kilpailu aukeaa vain sillä tilillä.
            </p>
          ) : (
            <p className="text-sm text-[hsl(var(--muted-foreground))]">
              Näet kilpailut, joihin sinut on lisätty järjestäjäksi. Uuden järjestäjän lisää kilpailun omistaja
              Käyttöoikeudet-sivulta.
            </p>
          )}
          {malli ? (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); kirjaudu({ sahkoposti }); }}>
              <Kentta otsikko="Sähköposti" ohje="Esikatselussa Googlea ei kysytä: mikä tahansa osoite käy.">
                <input className={kenttaLuokka} type="email" autoComplete="email" value={sahkoposti} onChange={(e) => setSahkoposti(e.target.value)} required />
              </Kentta>
              <Button type="submit" disabled={kiireinen}><LogIn className="h-4 w-4" aria-hidden /> Kirjaudu</Button>
            </form>
          ) : clientId ? (
            <GoogleNappi onTunniste={(idToken) => kirjaudu({ idToken })} onVirhe={setVirhe} vihje={kutsu?.sahkoposti || vanhentunut || ''} />
          ) : (
            <Viesti tyyppi="varoitus">Google-kirjautumista ei ole määritetty (VITE_GOOGLE_CLIENT_ID).</Viesti>
          )}
          <Viesti tyyppi="virhe">{virhe}</Viesti>
        </div>
      </Paneeli>
    </div>
  );
}
