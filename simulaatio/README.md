# Kisasimulaattori (mobiilikirjaus)

Ajaa kokonaisen Compak-kisan mobiilikirjauksella ilman Googlea ja ilman puhelimia, ja tarkistaa lopuksi, että taulukon
kortit ja pääsivun tulokset vastaavat todellisia kiekkoja.

- `taulukko.js`: Google Sheets muistissa (ne kutsut, joita `api/kirjaus.js` tekee), Googlen 60/min-kiintiö tileittäin,
  satunnaiset 429- ja 500-virheet ja kutsujen lomittuminen.
- `kisa.js`: kisa kuten ScoringLibin Compak aikataulu (ryhmät kiertävät radat, RATOJEN VAIHTO, TAUKO, vapaat paikat),
  `KISANSPEKSIT`, pääsivu ja jokaisen ampujan todelliset kiekot.
- `laite.js`: radan laite. Tila ja tilasiirtymät ovat samat kuin oikealla laitteella (`src/kirjaus/laiteTila.js`,
  `kortit.js`, `linja.js`, `haltija.js`); `fetch` korvataan suoralla kutsulla API:n käsittelijään.
- `ajo.js`: kirjaajat (kiekko linjan järjestyksessä, virheitä ja korjauksia), lähetyksen ajoitus kuten laitteella,
  useita palvelinilmentymiä kuten Vercelissä, ja käsikirjoituksen häiriöt: verkko pois, laite rikki ja PIN-vaihto (vanha
  palaa tai ei, sovellus käynnistetään uudelleen tai ei), luovutus, QR-siirto, paperi ja takaisin, keskeytys. Kilpailutoimisto:
  myöhäinen pääsivulle (myös PERUTTU), saapumatta jäänyt ohitetaan laitteella, perutaan pääsivulla (PERUTTU, kuten
  saapumisen Peru) tai poistetaan aikataulusta (laite lukee jonon 2 min välein; pelkkä aikataulusta poisto ei riitä
  aikataulun suurimmalle numerolle, joka palaisi pääsivulta myöhäisenä), ja testiajon jälkeinen nollaus (`MOBIILI_NOLLATTU`, MOBIILI-välilehdet tyhjiksi kuten ScoringLibin
  Tyhjennä mobiilikirjauksen tiedot), jonka jälkeen vanhat laitteet eivät saa tuoda testikortteja takaisin.
- `tarkistus.js`: kortit, pääsivun tulokset (`SUORAAN`), lähettämättömät, linjan tila, `MOBIILI_LOKI` ja kiintiö.
  Ihmisen virheet ja suunnitellusti lokiin menevät ristiriidat erotetaan järjestelmän virheistä.

Compak ryhmittäin (layoutin puhelin), NoSA:n joulukisa 22.12.2026:

- `joulukisa.js`: kisan `KISANSPEKSIT`, `Aikataulu` ja pääsivu kuten taulukossa 17.12.2026 (nimet keksittyjä, tulokset
  tyhjinä): 7 ryhmää, vapaat paikat 33 ja 36, RATA 1 klo 18.00 ja RATA 2 klo 20.05 samalla radalla.
- `layoutPuhelin.js`: layoutin puhelin (`RyhmaKirjaus.jsx` layoutNro:lla). Komponentin johdetut arvot ja efektit on
  kirjoitettu `ryhma.js`:n funktioilla (`nakyma`, `vakiinnuta`); pidä ne samoina kuin komponentissa. Jokaisen layoutin
  tila on erikseen kuten puhelimen varastossa, ja vain auki oleva layout on näkyvissä.
- `ryhmittain.js`: kirjaaja (ryhmä aloittaa aikataulun ajassa, virheet ja korjaukset, keskeyttänyt merkitään uudelleen
  uudessa puhelimessa, ryhmä valmis → seuraava ryhmä → seuraava layout), häiriöt (verkko, PIN-vaihto, luovutus,
  keskeytys, saapumatta jäänyt merkitään keskeyttäneeksi, perutaan (PERUTTU) tai poistetaan pääsivulta, myöhäinen vapaalle paikalle, testiajo
  ja nollaus; puhelin lukee ryhmät 2 min välein) ja lopputarkistus (kortit, hyväksyntä, kortin ryhmä, pääsivun tulokset, vapaat paikat, lähettämättömät
  kortit kaikilla layouteilla, loki).

Ajo:

- `npm test` ajaa skenaariot (`simulaatio.test.js`, `joulukisa.test.js`).
- `npm run simuloi -- --siemenet 1-200 [--radat 4] [--ampujia 40] [--kierroksia 2] [--kirjureita 2] [--raportti]` ajaa
  satunnaisia kisoja; virheellinen kertoo siemenen, jolla sen voi toistaa. `--joulukisa` ajaa joulukisaa satunnaisin
  häiriöin.
- `npm run simuloi:tietokanta -- [--radat 4] [--ampujia 48] [--siemen 1] [--ilman-hairioita] [--json tiedosto]` ajaa Compak-kisan
  tietokantakisana (`tietokanta.js`, vaatii `TEST_DATABASE_URL`:n): kisa ladataan Postgresiin, laitteet kirjaavat
  `api/kirjaus.js`:n kautta tietokantapolulla, Radat live ja tulokset haetaan kuten julkinen sivu (`tietokannanValilehdet`
  5 s / 15 s välein), ja häiriöinä ovat verkkokatko, PIN-vaihto, luovutus ja QR-siirto. Lopuksi tarkistetaan kortit ja
  tulokset ja tulostetaan mittarit: tallennuspyyntöjen ajat, SQL-kyselyt, WAL, mobiilitaulujen ja kannan koko, GC ja keko.
  WAL on koko klusterin: aja mittaus yksin.

Ei vielä mukana: ryhmäkoodin puhelin (Sporting / FITASC / ESP), layoutin puhelimen paperitila ja ryhmän kierron valinta
(SUORAAN), ScoringLibin Tuo mobiilitulokset, julkinen Radat live -näkymä, selaimen palvelutyöntekijä ja taustalähetys.
Simulaattori ei tiedä, missä ampuja oikeasti seisoo: se tarkistaa, että jokainen kiekko kirjataan oikealle ampujalle ja
kiekolle, ei sitä, että puhelimen kierto vastaa radan kiertoa.
