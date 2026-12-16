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
  palaa tai ei, sovellus käynnistetään uudelleen tai ei), luovutus, QR-siirto, paperi ja takaisin, keskeytys.
- `tarkistus.js`: kortit, pääsivun tulokset (`SUORAAN`), lähettämättömät, linjan tila, `MOBIILI_LOKI` ja kiintiö.
  Ihmisen virheet ja suunnitellusti lokiin menevät ristiriidat erotetaan järjestelmän virheistä.

Ajo:

- `npm test` ajaa skenaariot (`simulaatio.test.js`).
- `npm run simuloi -- --siemenet 1-200 [--radat 4] [--ampujia 40] [--kierroksia 2] [--kirjureita 2] [--raportti]` ajaa
  satunnaisia kisoja; virheellinen kertoo siemenen, jolla sen voi toistaa.

Ei vielä mukana: ryhmäpuhelin (Sporting / FITASC / ESP), ScoringLibin Tuo mobiilitulokset, julkinen Radat live -näkymä,
selaimen palvelutyöntekijä ja taustalähetys, ja kahden radan peräkkäinen käyttö samalla puhelimella.
