// src/hallinta/data/tulosjono.js
// Tulossyötön jono: jokainen syötetty tulos menee ensin jonoon (localStorage), ja jono lähetetään erissä.
// Jos yhteys katkeaa, tulokset odottavat jonossa ja lähtevät, kun yhteys palaa. Jokaisella muutoksella on oma
// avain, joten uudelleenlähetys ei kirjoita kahdesti. Ristiriidat (joku muu muutti saman solun) palautetaan
// näkymälle päätettäväksi eikä niitä kirjoiteta yli.

import { VerkkoVirhe } from './virheet.js';

const ETULIITE = 'tt-hallinta-jono-';

export function luoTulosjono(kilpailuId, { varasto, tallennus = globalThis.localStorage, eraKoko = 50 } = {}) {
  const avain = ETULIITE + kilpailuId;
  const lue = () => {
    try {
      return JSON.parse(tallennus?.getItem(avain) || '[]');
    } catch {
      return [];
    }
  };
  let vainMuistissa = false;
  const kirjoita = (lista) => {
    try {
      tallennus?.setItem(avain, JSON.stringify(lista));
      vainMuistissa = false;
    } catch {
      // ei tilaa: jono pysyy muistissa (jonossa-muuttuja)
      vainMuistissa = true;
    }
  };
  let jonossa = lue();
  // Sama kisa voi olla auki kahdessa välilehdessä: jono luetaan tallennuksesta ennen jokaista muutosta, jotta
  // välilehti ei kirjoita toisen lisäämiä tuloksia yli. Uudelleenlähetys on turvallinen avainten ansiosta.
  const synkkaa = () => {
    if (tallennus && !vainMuistissa) jonossa = lue();
  };
  let lahettaa = false;
  let laskuri = 0;

  return {
    odottavat: () => {
      synkkaa();
      return jonossa.slice();
    },

    /** Lisää muutoksen. Saman solun aiempi lähettämätön muutos korvataan (viimeisin arvo voittaa). */
    lisaa({ osallistujaId, asemaNro, osumat, versio }) {
      synkkaa();
      const solu = `${osallistujaId}:${asemaNro}`;
      const aiempi = jonossa.find((m) => `${m.osallistujaId}:${m.asemaNro}` === solu);
      jonossa = jonossa.filter((m) => m !== aiempi);
      jonossa.push({
        osallistujaId, asemaNro, osumat,
        // Korvattu muutos ei ole vielä tallessa, joten versio on sama kuin sen pohja.
        versio: aiempi ? aiempi.versio : versio,
        avain: `${Date.now().toString(36)}-${(laskuri++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      });
      kirjoita(jonossa);
    },

    /** Poistaa solun muutoksen jonosta (ristiriidan ratkaisu: hyväksytään toisen arvo). */
    poista(osallistujaId, asemaNro) {
      synkkaa();
      jonossa = jonossa.filter((m) => !(m.osallistujaId === osallistujaId && m.asemaNro === asemaNro));
      kirjoita(jonossa);
    },

    /** Kirjoittaa ristiriitaisen solun uudelleen tietokannan nykyisen version päälle (oma arvo voittaa). */
    paivitaVersio(osallistujaId, asemaNro, versio) {
      synkkaa();
      jonossa = jonossa.map((m) => (m.osallistujaId === osallistujaId && m.asemaNro === asemaNro ? { ...m, versio } : m));
      kirjoita(jonossa);
    },

    /**
     * Lähettää jonon erissä. Palauttaa { tallennetut, ristiriidat, virheet, verkkovirhe }.
     * Ristiriitaiset ja virheelliset jäävät jonoon, kunnes näkymä ratkaisee ne.
     */
    async laheta() {
      if (!lahettaa) synkkaa();
      if (lahettaa || !jonossa.length) return { tallennetut: [], ristiriidat: [], virheet: [], verkkovirhe: false };
      lahettaa = true;
      const tulos = { tallennetut: [], ristiriidat: [], virheet: [], verkkovirhe: false };
      try {
        const lahetettavat = jonossa.slice();
        for (let i = 0; i < lahetettavat.length; i += eraKoko) {
          const era = lahetettavat.slice(i, i + eraKoko);
          let vastaus;
          try {
            vastaus = await varasto.tallennaTulokset(kilpailuId, era);
          } catch (virhe) {
            if (virhe instanceof VerkkoVirhe) tulos.verkkovirhe = true;
            // Muu virhe (esim. istunto vanheni): tulokset jäävät jonoon ja näkymä näyttää syyn.
            else tulos.virheet.push({ viesti: virhe.message });
            break;
          }
          // Hylätty muutos (esim. yli aseman maksimin) ei tallennu uudelleenkään: se poistetaan jonosta ja näytetään.
          const hylatyt = new Set((vastaus.virheet || []).map((v) => v.avain).filter(Boolean));
          const valmiit = new Set([...vastaus.tallennetut.map((t) => t.avain), ...hylatyt]);
          const muutokset = new Map(era.map((m) => [m.avain, m]));
          tulos.tallennetut.push(...vastaus.tallennetut.map((t) => ({ ...muutokset.get(t.avain), versio: t.versio })));
          tulos.ristiriidat.push(...vastaus.ristiriidat);
          tulos.virheet.push(...(vastaus.virheet || []).map((v) => ({ ...v, muutos: muutokset.get(v.avain) })));
          // Jonoon on voitu lisätä samaan soluun uusi arvo lähetyksen aikana: poistetaan vain lähetetty avain.
          // Saman solun jonoon jäänyt uudempi arvo saa tallennetun version pohjakseen.
          const uudetVersiot = new Map(vastaus.tallennetut.filter((t) => muutokset.has(t.avain)).map((t) => {
            const m = muutokset.get(t.avain);
            return [`${m.osallistujaId}:${m.asemaNro}`, t.versio];
          }));
          synkkaa();
          jonossa = jonossa.filter((m) => !valmiit.has(m.avain)).map((m) => {
            const v = uudetVersiot.get(`${m.osallistujaId}:${m.asemaNro}`);
            return v === undefined ? m : { ...m, versio: v };
          });
          kirjoita(jonossa);
        }
      } finally {
        lahettaa = false;
      }
      return tulos;
    }
  };
}
