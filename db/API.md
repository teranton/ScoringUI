# Kilpailutietokanta: skeema ja API (integraatiohaara `neon`)

Versio 1 (2026-12-24). Tämä on sopimus hallinnan näyttöjen, tulostuksen ja vanhojen kisojen tuonnin välillä.
Skeema: `db/migraatiot/001_perusrakenne.sql` (kommentit taulujen kohdalla). Muutos = uusi migraatiotiedosto
`db/migraatiot/NNN_kuvaus.sql`; ajettua tiedostoa ei muuteta. Migraatiot ajetaan Neoniin pushista `neon`-haaraan
(`.github/workflows/neon-migraatiot.yml`), paikallisesti `DATABASE_URL=… node scripts/db/migroi.mjs`.

## Ympäristö

| Muuttuja | Missä | Mihin |
|---|---|---|
| `DATABASE_URL` | Vercel (Preview, haara `neon`) | Neonin pooled-osoite; ilman sitä `/api/hallinta` vastaa 503 eikä julkinen puoli käytä tietokantaa |
| `NEON_LUKU=1` | Vercel (Preview, haara `neon`) | `/api/rekisteri` ja `/api/kisa` lukevat tietokannan kisat (muut edelleen Sheetsistä) |
| `GOOGLE_CLIENT_ID` | Vercel | Sama kuin `VITE_GOOGLE_CLIENT_ID`; ID-tokenin tarkistus |
| `HALLINTA_SALAISUUS` | Vercel | Istuntoevästeen allekirjoitus, 32+ merkkiä |
| `HALLINTA_PAAKAYTTAJAT` | Vercel | Pääkäyttäjien Google-sähköpostit pilkuilla |
| `NEON_DATABASE_URL` | GitHub-salaisuus | Suora osoite: migraatiot, tuonti, varmuuskopio |
| `TEST_DATABASE_URL` | CI / paikallinen | Tietokantatestit (ilman sitä ne ohitetaan) |

## Malli

`GET /api/hallinta?toiminto=kisa&id=<id tai sheet_id>` palauttaa koko kisan:

```js
{
  rooli: 'omistaja' | 'toimisto' | 'kirjuri',
  kilpailu: { id, nimi, tyyppi, alku, loppu, paikka, jarjestaja, piilotettu, testi, joukkuekisa, sheet_id,
              asetukset: { KILPAILUNSTATUS: 'RUNNING', AIKATAULU_MALLI: 'GROUPS', 'Ei tuomaroivat:': 'N, Y20', … },
              versio, muokattu },
  layoutit: [{ nro, nimi, paiva, ohjelma }],                      // RATAn_NIMI, RATAn_OHJELMA, LAYOUT/PÄIVÄ
  asemat:   [{ nro, layout_nro, paiva, nimi, maks, toiseksi_paras, valiaika }],  // tulossarakkeet 1..N; paiva ennen layoutin päivää
  osallistujat: [{ id, henkilo_id, numero, nimi, sarja, seura, ryhma, aloitusasema, tila: 'MUKANA'|'PERUTTU',
                   tulostila, tuomari, ratko1, ratko2, versio,
                   tulokset: { <asema_nro>: osumat }, tulosVersiot: { <asema_nro>: versio },  // poistettu tulos: vain versio
                   huom, sportti_id }],                           // huom ja sportti_id vain toimisto/omistaja
  joukkueet: [{ id, nimi, sarja, jarjestys, jasenet: [osallistuja_id, …] }],
  aikataulu: [{ id, paiva, layout_nro, jarjestys, aika: 'HH:MM', osallistuja_id, numero, nimi, ryhma,
                aloitusasema, tauko, tuomari, teksti }],
  finaali:   [{ id, sarja, kierros, ottelu_nro, siemen_a, siemen_b, osallistuja_a, osallistuja_b, nimi_a, nimi_b,
                tulos_a, tulos_b, voittaja, ratko }],   // ratko: tasapelin uusinta tekstinä (008)
  materiaalit: [{ id, tyyppi: 'LOGO'|'OHJE', nimi, url, jarjestys }],  // url: https tai /api/logoProxy?materiaali=<kisa>/<tiiviste>.<pääte>
  // vain toimisto/omistaja:
  ilmoittautumiset: [{ id, lahde, nimi, sarja, seura, sportti_id, sahkoposti, puhelin, lisatiedot, tuomarikortti,
                       maksu_tarkistettava, varasija, siirretty, osallistuja_id, luotu }],
  saapumiset: [{ osallistuja_id, saapunut, maksutapa, summa, maksutapa2, summa2, ennen, muokattu }],
  jasenet: [{ sahkoposti, nimi, rooli, kirjautunut }]                // kirjautunut: true, kun tili on kirjautunut kerran (006)
}
```

Kauden ranking (`tyyppi` = `RANKING`, `005_ranking.sql`: taulut `ranking_kisa` (taulukon KISAT, avain `(kilpailu_id, koodi)`) ja `ranking_tulos` (TULOKSET, viittaa kisaan ja `kilpailu`un, `muokkaaja` kuten `tulos`)) lisää malliin:

```js
  ranking: {
    kisat:    [{ koodi, nimi, laji, taso, sm_ryhma, kiekot, paikka, jarjestaja, paiva, viitetulos,
                 naiset_kasin, nuoret_kasin, ikamiehet_kasin, lahde_kilpailu_id, jarjestys }],
    tulokset: [{ id, koodi, nimi, sarja, seura, tulos, rivi }]   // rivi: järjestys; ensimmäinen rivi antaa sarjan ja seuran
  }
```

Säännöt `kilpailu.asetuksissa`: `RANKING_SM_PAKOLLISET` (oletus 2), `RANKING_MUUT` (oletus 2), `RANKING_RATKAISEVA`
(koodi). `laskeRanking` (`src/tietokanta/ranking.js`) laskee pisteet, mukaan lasketut tulokset, sijat ja tilan.

Kauden lähde `RANKING_LAHDE` (`rankingLahde`; ilman asetusta `TAULUKKO`, jos kaudella on `sheet_id`, muuten `TIETOKANTA`):
- `TAULUKKO`: rankingtaulukko on muokkauspaikka. Julkinen `/api/kisa` lukee taulukkoa suoraan (`tietokantaKisat.js` ohittaa
  kauden), ja tietokannan kopio päivittyy tuonnista (käsin: `tuonti.yml`:n `rankingit`-valinta, `aja.js --rankingit`; ei ajastusta, koska kausien tuloksia kerätään myös muualta) tai
  hallinnan napista (`paivitaRankingTaulukosta`). `tallennaRanking` hylkää (409). Tuonti asettaa tämän arvon.
- `TIETOKANTA`: kisat ja tulokset muokataan hallinnassa (`tallennaRanking`), tuonti ohittaa kauden (ilman `korvaa`-valintaa),
  ja julkinen sivu lukee tietokantaa. Vaihto `tallennaKisa`-toiminnon asetuksilla; `TAULUKKO` vaatii `sheet_id`:n.

Aikataulu: Compak-rataruudukossa rivi = ampujan vuoro (`layout_nro`, `aika`, `numero`, `nimi`, `tuomari`), vapaa numero
(`numero` ilman `osallistuja_id`:tä ja nimeä; taulukosta tuotu rivi voi olla pelkkä `numero` + `nimi`, `aika` tyhjä) tai
`tauko` + `teksti`. Hallinta tallentaa Compak-lomakkeen valinnat asetukseen `COMPAK_AIKATAULU_VALINNAT` (JSON-teksti). `tuomari` = aloitustuomari tällä rivillä (taulukon
nimen perässä oleva U+200B), ei tuomarikorttia. Jokainen layout on oma sarakkeensa (ei RATOJEN VAIHTO -rivejä). Ryhmäaikataulussa rivi = ryhmän vuoro (`ryhma`, `aloitusasema`, `layout_nro`, `aika`, `numero` tyhjä).

Asetukset ovat `KISANSPEKSIT`-avaimet sellaisinaan (myös vanhat nimet kuten `Ei tuomaroivat:`). Arvo on teksti,
luku, totuusarvo tai tekstilista.

## Tulokset

`laskeTulokset(malli)` (`src/tietokanta/tuloslaskenta.js`) toistaa master-pohjan kaavat ja palauttaa
`{ sarakkeet, henkilot, sarjoittain, joukkueet }`. Henkilörivillä `sija`, `sarjaSija`, `tulos`, `paivat {1, 2}`,
`asemat[]`, `ratko1`, `ratko2`; joukkueella `sija` (juokseva sarjan sisällä), `tulos`, `asemat[]`, `jasenet[]`.
Säännöt ovat tiedoston alussa. Sama funktio muodostaa julkisen `Tulokset Y`:n ja `NEW_Joukkue`:n.

Tasoitus (asetus `TASOITUKSET`, `src/tietokanta/tasoitus.js`; taulukoissa ei vielä ole): sarjan ilmaiset osumat per
layout, esim. SML `M50=1, M60=2, M70=4, N=2, S20=1, S17=2, S15=4, N50=4`. Lisä tulee jokaiseen layoutiin, jolla ampujalla
on tulos, enintään layoutin maksimiin (Compak 25; usean aseman layoutissa viimeisestä tuloksellisesta asemasta taaksepäin).
Tallennetut tulokset ovat aina osumia; asemasarakkeet, päivät, `tulos`, sijat, countback, joukkueet, finaali, palkintolista,
Kiti ja Excel-vienti käyttävät tasoitettuja arvoja. Henkilörivillä lisäksi `osumat` (ilman tasoitusta) ja `tasoitus`
(lisätyt osumat); palautuksessa `tasoitukset: true`, kun asetus on käytössä. Asema ilman `layout_nro`:a saa tasoituksen vain, kun asemia
ei ole enempää kuin layouteja; puuttuva aseman maksimi = layoutin katto 25. Ampujat-sivun haku (`ampujahaku`) näyttää
osumat ilman tasoitusta, jotta kisoja voi verrata.

## Kirjautuminen

1. Selain hakee Googlen ID-tokenin (Google Identity Services, `VITE_GOOGLE_CLIENT_ID`).
2. `POST /api/hallinta?toiminto=kirjaudu` `{ idToken }` → `{ kayttaja: { sahkoposti, nimi, paakayttaja, saaLuoda } }` ja eväste
   `tt_hallinta` (HttpOnly, 12 h, polku `/api/hallinta`). Vain pääkäyttäjä, hyväksytty järjestäjä (`kayttaja.luontioikeus`)
   tai jonkin kisan jäsen pääsee sisään (403). Kirjautuminen kirjaa ajan `kayttaja.kirjautunut`.
3. `GET ?toiminto=istunto` → `{ kayttaja | null }`; `POST ?toiminto=kirjauduUlos`.

Kaikki POST-pyynnöt: `Content-Type: application/json` ja otsake `X-Hallinta: 1` (muuten 403).

## Ampujarekisteri

`henkilo` on jokainen ampuja kisojen yli (migraatio 009), myös ilman Sportti-ID:tä. Osallistuja ilman Sportti-ID:tä
linkitetään (`osallistuja.henkilo_paatelty`): `NIMI_SEURA` = sama nimi (sanajärjestys ohitetaan) ja seura (lyhenne = nimi)
kuin yhdellä ID:llisellä henkilöllä, `NIMI` = ainoa ID:llinen henkilö tällä nimellä (seura eri), `REKISTERI` = ID:tön
henkilö nimen ja seuran mukaan (`henkilo.avain`; rivi ilman seuraa liittyy nimen ainoaan seuralliseen ID:ttömään). Samannimiset ID:lliset: ei linkkiä. `tallennaOsallistujat` ja tuonti
päivittävät oman kisansa, `paivitaAmpujarekisteri` kaikki. Päätelty Sportti-ID ei tule kisan malliin (`sportti_id`) eikä
Kitiin, eikä tyhjä `sportti_id` tallennuksessa irrota päätettyä linkkiä.

## Roolit

| Rooli | Saa |
|---|---|
| kirjuri | lukea kisan (ilman yksityisiä tietoja), `tallennaTulokset`, `tallennaRatkot` |
| toimisto | kaiken kisan tiedoissa |
| omistaja | lisäksi `tallennaJasenet`, `kirjausNollaa` ja `poistaKisa` (vain testikisa) |
| hyväksytty järjestäjä | `luoKisa` (luoja = omistaja). Ei mitään oikeutta muihin kisoihin; perutun luvan jälkeen omat kisat jäävät |
| pääkäyttäjä | kaikki kisat, `luoKisa`, `tallennaSeurat`, `jarjestajat`, `tallennaJarjestaja`, `ampujarekisteri`, `paivitaAmpujarekisteri`, `ampujahaku` kaikista kisoista |

Kutsu: Käyttöoikeudet-sivun linkki `hallinta.html#/kutsu/<kisa>/<sähköposti>` vain ohjaa kirjautumaan (Googlen
`login_hint`) ja kertoo väärästä tilistä. Se ei anna oikeuksia: jäsenyys on `tallennaJasenet`-sähköpostilla, joten
edelleen lähetetty linkki ei avaa kisaa muille. Erillistä kutsutaulua tai -tokenia ei ole.

## Toiminnot

Vastaus on aina JSON. Virhe: `{ error }` ja status 400 (arvo), 401 (ei kirjautunut), 403 (ei oikeutta),
404 (ei löydy), 409 (arvo jo käytössä, esim. sama ampujanumero), 503 (ei tietokantaa).

| Toiminto | Metodi | Runko / kysely | Vastaus |
|---|---|---|---|
| `istunto` | GET | | `{ kayttaja }` |
| `kisat` | GET | | `{ kisat: [{ id, nimi, tyyppi, alku, loppu, paikka, piilotettu, testi, sheet_id, rooli, kilpailunstatus, osallistujia }] }` (osallistujia ilman vapaita paikkoja ja peruttuja) |
| `kisa` | GET | `id` | malli yllä |
| `seurat` | GET | | `{ seurat: [{ id, nimi, lyhenne }] }` |
| `loki` | GET | `id`, `ennen` (sivutus) | `{ loki: [{ id, taulu, avain, vanha, uusi, kayttaja, luotu }] }` (200 uusinta) |
| `ampujahaku` | GET | `haku` (nimi tai Sportti-ID, vähintään 3 merkkiä) | `{ ampujat: [{ avain, henkilo_id, nimi, sportti_id, yhdistetty, seurat, tulokset: [{ osallistuja_id, kilpailu_id, kilpailu, alku, loppu, tyyppi, paikka, nimi, sarja, seura, tulos, maks, sija, sarjassa, tila, tulostila, paatelty }] }], rajattu }`: ampujan tulokset kisojen yli (ampujarekisterin henkilö; `yhdistetty` false = samannimiset, ryhmitelty nimen ja seuran mukaan). Pääkäyttäjä: kaikki kisat; muut: kisat, joissa toimisto tai omistaja (kirjuri 403). Testikisat ja rankingkaudet ohitetaan. `sija` = sija sarjassa tuloksen mukaan (tasatulos jaettu, ratkoja ei huomioida; sarjassa Y kaikista kisan ampujista kuten Tulokset Y), `paatelty` = `osallistuja.henkilo_paatelty` |
| `ampujarekisteri` | GET | (pääkäyttäjä) | `{ rekisteri: { osallistujia, varmat, NIMI_SEURA, NIMI, REKISTERI, epaselvat, uusiaHenkiloita, muuttuvia } }`: mitä `paivitaAmpujarekisteri` tekisi |
| `paivitaAmpujarekisteri` | POST | `{}` (pääkäyttäjä) | `{ rekisteri }`: kaikkien kisojen osallistujat ilman Sportti-ID:tä henkilöihin (`api/_lib/ampujarekisteri.js`); muutoslokiin rivi taululle `henkilo` |
| `jarjestajat` | GET | (pääkäyttäjä) | `{ jarjestajat: [{ sahkoposti, nimi, paakayttaja, luontioikeus, kirjautunut, omistaja }] }`: hyväksytyt järjestäjät ja pääkäyttäjät, `omistaja` = omistettujen kisojen määrä |
| `tallennaJarjestaja` | POST | `{ sahkoposti, luontioikeus }` (pääkäyttäjä) | `{ jarjestaja }`: antaa tai perii luvan luoda kisoja; luo käyttäjärivin tarvittaessa |
| `luoKisa` | POST | `{ nimi, tyyppi, alku, loppu, paikka, jarjestaja, piilotettu (oletus true), joukkuekisa, testi, asetukset, layoutit?, asemat? }` | `{ id }` (pääkäyttäjä tai hyväksytty järjestäjä; luoja = omistaja); rakenne samassa tapahtumassa kuin `tallennaRakenne` |
| `kopioiKisa` | POST | `{ lahde, nimi, alku, loppu?, paikka?, piilotettu (oletus true), testi, materiaalit, pohjat, jasenet, ampujat, tulokset }` (luontioikeus; lähteessä toimisto) | `{ id, varoitukset }`: uusi kisa vanhan pohjalta (`src/hallinta/logiikka/kisaKopio.js`), myös taulukosta tuodusta (kopio on tietokantakisa). Mukaan laji, joukkuekisa, järjestäjä, radat ja asemat sekä asetukset paitsi kisakohtaiset (`KILPAILUNSTATUS`, näkyvyydet oletuksiin, `ALKUPAIVA` = `alku`, ei `ILMOITTAUTUMINEN_PAATTYY`, `MOBIILI_NOLLATTU`, `POISTETUT_KIEKOT`, `KITI_KILPAILU`, `SIJAKAAVA`, `RANKING_*`, `LOGO:`/`OHJE:`). `materiaalit`: logot ja ohjeet, ladatut tiedostot kopioidaan uuden kisan kansioon (vanhan kisan poisto ei vie niitä; kopioimaton tiedosto → `varoitukset`). `pohjat`: kisan omat numerolappupohjat, `NUMEROLAPPU_POHJA` osoittaa kopioon (yhteinen pohja säilyy). `jasenet`: muut järjestäjät rooleineen, vain lähteen omistaja (403). `ampujat`: vain kun `testi` (muuten 400): osallistujat nimellä, sarjalla, seuralla, numerolla, ryhmällä, aloitusasemalla, tilalla ja ampujarekisterin linkillä, ilman tuloksia, ratkoja, tulostilaa ja huomautuksia. `tulokset` (vain `testi`, sisältää `ampujat`): myös asematulokset, ratkot, tulostila, joukkueet ja finaali uusille ampujille, ja `KILPAILUNSTATUS` ja `SIJAKAAVA` säilyvät, jotta sijat ja tasatilanteet voi verrata alkuperäiseen. Ampujineen kopioidulla kisalla `kilpailu.testikopio` = lähteen id (migraatio 010), ja se pysyy testikisana (`tallennaKisa` `testi: false` → 409). Muuten ei osallistujia, tuloksia, joukkueita, aikataulua, finaalia, ilmoittautumisia, saapumisia eikä mobiilikirjausta. Rankingkausi 409 (Ranking-sivun Seuraava kausi) |
| `tallennaKisa` | POST | `{ id, muutokset: { nimi?, tyyppi?, alku?, loppu?, paikka?, jarjestaja?, piilotettu?, joukkuekisa?, testi?, asetukset? } }` | `{ kilpailu }`; asetukset yhdistetään, `null` poistaa avaimen |
| `poistaKisa` | POST | `{ id, vahvistus }` (omistaja) | `{ poistettu, nimi, osallistujia, ampujia, tiedostoja }`: poistaa testikisan (`testi` = true; taulukosta tuotu, `sheet_id`, ei käy, 409) kaikkine tietoineen kaskadina, myös kisan muutoslokin; `vahvistus` = kisan nimi (muuten 400). Lisäksi poistuvat ampujat (`henkilo`), jotka luotiin kisan jälkeen eikä heillä ole muita osallistumisia, ja kisan ladatut tiedostot Blobista; `ranking_kisa.lahde_kilpailu_id` tyhjenee. Poisto kirjataan muutoslokiin ilman kisaa (`kilpailu_id` null, `avain` `{ id, poisto: true }`) |
| `tallennaRakenne` | POST | `{ id, layoutit: [...], asemat: [...] }` | korvaa kaikki; tulokset säilyvät sarakkeen numerolla |
| `tallennaOsallistujat` | POST | `{ id, rivit: [{ id?, versio?, numero, nimi, sarja, seura, ryhma, aloitusasema, tila, tulostila, tuomari, ratko1, ratko2, huom, sportti_id }], poista: [id] }` | `{ osallistujat, ristiriidat: [{ id, nykyinen }], poistetut }`. Ilman id:tä = uusi. Annetut kentät muuttuvat, muut eivät. Väärä `versio` → ristiriita, rivi jää tallentamatta. Numero on yksilöllinen vasta tapahtuman lopussa, joten numeroiden vaihto tai arvonta yhdessä erässä toimii; `poista` ajetaan ennen muutoksia. Ampujaa, jolla on tuloksia, ei poisteta (409, `tuloksellisia`) ilman `pakota: true`. Palautetuissa riveissä on `sportti_id` |
| `tallennaRatkot` | POST | `{ id, rivit: [{ id, versio?, ratko1?, ratko2? }] }` (kirjuri) | `{ osallistujat: [{ id, versio, ratko1, ratko2 }], ristiriidat }`: uusinnat ilman toimiston oikeutta |
| `tallennaTulokset` | POST | `{ id, muutokset: [{ osallistuja_id, asema_nro, osumat (null = poista), versio?, avain? }] }` | `{ tallennetut: [{ …, versio }], ristiriidat: [{ osallistuja_id, asema_nro, avain, nykyinen }], ohitetut: [{ avain, osallistuja_id, asema_nro, osumat, versio }], virheet: [{ avain, osallistuja_id, asema_nro, status, error }] }`. `versio` = laitteen näkemä versio (0 = ei tulosta). `avain` = laitteen yksilöivä avain: sama avain uudelleen ohitetaan (offline-jono) ja vastaus kertoo solun nykyisen version. Virheellinen rivi (yli `maks`, tuntematon sarake tai ampuja) menee `virheet`-listaan ja muut tallentuvat. Poisto jättää rivin (`osumat` null) ja kasvattaa versiota |
| `tallennaJoukkueet` | POST | `{ id, joukkueet: [{ nimi, sarja, jasenet: [osallistuja_id] }] }` | korvaa kaikki |
| `tallennaAikataulu` | POST | `{ id, paivat?: [1], rivit: [...] }` | korvaa annetut päivät (ilman `paivat`: koko aikataulun) |
| `tallennaIlmoittautumiset` | POST | `{ id, rivit: [{ id?, lahde, nimi, … }], poista: [id] }` | `{ ilmoittautumiset, poistetut }`. Muutoksessa vain annetut kentät muuttuvat; uusi ilman `lahde`a = `MUU` |
| `tallennaSaapuminen` | POST | `{ id, osallistuja_id, saapunut, maksutapa, summa, maksutapa2, summa2, ennen }` tai `{ id, osallistuja_id, poista: true }` | `{ saapuminen }` |
| `tallennaRanking` | POST | `{ id, kisat: [{ koodi, nimi, laji, taso, sm_ryhma, kiekot, paikka, jarjestaja, paiva, viitetulos, naiset_kasin, nuoret_kasin, ikamiehet_kasin }], tulokset: [{ koodi, nimi, sarja, seura, tulos }] }` | toimisto; vain `RANKING_LAHDE` = `TIETOKANTA`; korvaa kauden kisat ja tulokset (järjestys = lähetysjärjestys, rivi ilman nimeä tai tulosta ohitetaan), `muokkaaja` = käyttäjä |
| `paivitaRankingTaulukosta` | POST | `{ id }` | toimisto; vain `TAULUKKO`-kausi, jolla on taulukko: lukee taulukon heti ja korvaa kopion → `{ kisat, tulokset, tasmaa, ok, huomiot }` |
| `tallennaFinaali` | POST | `{ id, sarjat?: ['Y'], ottelut: [{ sarja, kierros, ottelu_nro, siemen_a, siemen_b, osallistuja_a, osallistuja_b, nimi_a, nimi_b, tulos_a, tulos_b, voittaja, ratko }] }` | korvaa annetut sarjat (tai kaikki) |
| `tallennaMateriaalit` | POST | `{ id, materiaalit: [{ tyyppi, nimi, url }], tunnetut?: [id] }` (toimisto) | `{ materiaalit }`: korvaa kaikki (järjestys = listan järjestys). `tunnetut` = rivit, jotka selain näki: muut (toisen järjestäjän sillä välin lataamat) säilyvät listan lopussa. `url` = https-osoite tai kisan oma ladattu tiedosto (`/api/logoProxy?materiaali=…`). Listalta poistettu ladattu tiedosto poistetaan Blobista (alle 2 min sitten ladattu vasta myöhemmin) |
| `lataaMateriaali` | POST | `{ id, tyyppi: 'LOGO'\|'OHJE', nimi, tiedosto (base64) }` (toimisto) | `{ materiaalit }`: tallentaa tiedoston Vercel Blobiin ja lisää rivin listan loppuun. Tiedosto tunnistetaan sisällöstä: logo PNG, JPEG tai WebP enintään 2 Mt, ohje myös PDF enintään 3 Mt; SVG ja muut 415, liian suuri 413, ilman `BLOB_READ_WRITE_TOKEN`ia 503 |
| `tallennaJasenet` | POST | `{ id, jasenet: [{ sahkoposti, rooli }] }` | korvaa kaikki; omistaja vaaditaan |
| `tallennaSeurat` | POST | `{ seurat: [{ nimi, lyhenne }] }` | lisää tai päivittää nimen mukaan |
| `tulostepohjat` | GET | `id` (kisa, kirjuri; ilman: vain yhteiset) | `{ oletus, pohjat: [{ id, kilpailu_id, tyyppi, nimi, lahde: 'SLIDES'\|'KUVA', lahde_id, luoja, luotu, muokattu }] }`: numerolappujen pohjat (kisan omat ja yhteiset, `kilpailu_id` null) ilman sisältöä; `oletus` = kisan asetus `NUMEROLAPPU_POHJA` |
| `tulostepohja` | GET | `pohja` (id) | `{ pohja: { …, pohja } }`: koko pohja (`src/tulosteet/pohja.js`: mitat mm, elementit, kuvat data-osoitteina). Kisan pohja: kisan kirjuri; yhteinen: jokainen järjestäjä |
| `tuoSlidesPohja` | POST | `{ id, osoite (Slides-linkki), sivu? (dian indeksi, oletus ensimmäinen {{X}}-dia), nimi?, yhteinen?, pohjaId? }` (toimisto) | `{ pohja, dia, dioja, varoitukset }`: lukee esityksen lukutilillä (`GOOGLE_CLIENT_EMAIL`, scope `presentations.readonly`; esitys jaettava sille katseluoikeudella), muuntaa pohjaksi ja hakee kuvat. `pohjaId` = tuo uudelleen saman pohjan päälle |
| `tallennaTulostepohja` | POST | `{ id, nimi, pohja, yhteinen?, pohjaId? }` (toimisto) | `{ pohja }`: kuvapohja (Canva ym.: taustakuva + tekstikentät) tai muokattu pohja; enintään 3,5 Mt |
| `poistaTulostepohja` | POST | `{ pohjaId }` | kisan pohja: toimisto; yhteinen: tekijä tai pääkäyttäjä |
| `kitiTuomarit` | POST | `{ id, sporttiIdt: ['123'] }` (toimisto, enintään 500) | `{ tilat: { [id]: { tila: VOIMASSA \| VANHENTUNUT \| EI_KORTTIA \| EI_PROFIILIA \| VIRHE, teksti, taso, voimassa } }, osoite }` |
| `kitiLahetys` | POST | `{ id, kitiKilpailu, rivit: [KITI_DATA-rivi] }` (toimisto) | `{ tulokset: [{ rivi, ok, status, virhe }], osoite }`; Kitissä hyväksymättä ja piilossa |
| `kirjausKoodit` | GET | `id` (toimisto) | `{ tapa: 'rata'\|'layout'\|'ryhma', koodit: [{ tyyppi, numero, nimi, koodi, linkki, pin, layoutit? }] }`: ScoringLibin rata-, layout- ja ryhmäkoodit (voimassa 14 vrk) ja vaihto-PINit. Compak ryhmittäin: koodi per rata (`layoutienRadat`), PINit layouteittain `layoutit`-listassa. Tarvitsee `KIRJAUS_SALAISUUS`; linkin osoite `SCORINGUI_URL` tai pyynnön host |
| `kirjausTila` | GET | `id` (toimisto) | `{ nollattu, poistetut, laitteet: [{ tyyppi: 'rata'\|'ryhma', numero, laitteenNimi, haltija, otettu, tapa, paperilla, linjaPaivitetty }] }` |
| `kirjausKortit` | GET | `id` (toimisto) | `{ kortit: [{ valilehti, sarake, nro, nimi, tulos, valmis, paivitetty }] }`: aloitetut mobiilikortit tulossarakkeittain (vertailu ja tuonti `tallennaTulokset`-toiminnolla) |
| `kirjausPaperi` | POST | `{ id, numero, paalle }` (toimisto) | rata (Compak) tai ryhmä paperille / takaisin mobiiliin; laite näkee sen seuraavassa avauksessa ja tallennuksessa |
| `kirjausPinVirheet` | POST | `{ id, numero }` (toimisto) | nollaa radan tai ryhmän väärät PIN-yritykset |
| `kirjausPoistettuKiekko` | POST | `{ id, kiekot: '3/12, 3/13', palauta? }` (toimisto) | `{ poistetut, kortteja, paivitetyt, tarkistettavat, nollaksiJaaneet }`: ScoringLibin Poista kiekko kaikilta / Palauta (`api/_lib/poistetutKiekot.js`): aloitetut kortit heti, `POISTETUT_KIEKOT` laitteille, tulos seuraa korttia, kun siinä on kortin vanha tulos |
| `kirjausNollaa` | POST | `{ id }` (omistaja) | tyhjentää laitteiden välilehdet (otsikot jäävät), `MOBIILI_NOLLATTU` = aika, `POISTETUT_KIEKOT` tyhjä; tulokset jäävät |

Kaikki muutokset kirjataan tauluun `muutosloki` (kuka, milloin, vanha ja uusi arvo).

## Julkinen puoli

Kun `NEON_LUKU=1`, `/api/rekisteri` lisää tietokannan kisat rekisteriin (sarake E = `sheet_id` tai `id`; tietokannan
rivi korvaa saman taulukon rivin) ja `/api/kisa?sheetId=<sama>` muodostaa välilehdet tietokannasta
(`api/_lib/tietokantaValilehdet.js`: `KISANSPEKSIT`, `Tulokset Y`, `NEW_Joukkue`, `Ilmoittautuneet`, `Aikataulu*`,
`FINAALI`; kauden rankingista `RANKING_<alkuvuosi>` ja `KISAT`) samassa muodossa kuin taulukko, joten näkymät toimivat sellaisinaan. Vastaus kertoo
`X-ScoringUI-Lahde: tietokanta`. Yksityisiä tietoja (Sportti-ID, huom, maksut, yhteystiedot) ei muodosteta.
Mobiilikirjauksen välilehdet (`MOBIILI Rata N`, `MOBIILI_LAITTEET`, `MOBIILI Layout N`, `MOBIILI_RYHMAT`) tulevat
`kirjaus_valilehti`-riveistä vain julkisin sarakkein (`sheetsData.julkisetSarakkeet`), joten Radat live ja kiekot
tuloksissa toimivat. Käynnissä olevan kisan pelkkien mobiilivälilehtien vastaus on CDN:ssä 2 s (`tietokantaLive`,
taulukkokisalla 10 s + 5 s), ja `api/kirjaus.js` kertoo avauksessa laitteelle otsakkeella `X-Kirjaus-Kesken-Viive: 2000`, että
kesken olevat merkinnät lähetetään 2 s:ssa (taulukkokisalla 8 s, `src/kirjaus/lahetys.js`). Siirtämättömät ilmoittautumiset näkyvät `ILMOITTAUTUMISET`-välilehtenä (nimi, sarja, seura, varasija).

## Mobiilikirjaus ja ilmoittautumislomake

- `api/kirjaus.js` tunnistaa tietokantakisan koodin tunnuksesta (`id` tai `sheet_id`) ja käyttää Sheets-kutsujen sijaan
  `api/_lib/kirjausTietokanta.js`:ää: laitteiden välilehdet ovat taulussa `kirjaus_valilehti` (003) taulukon muodossa,
  paitsi `MOBIILI_LOKI`, jonka rivit ovat taulussa `kirjaus_loki` (012, rivi per merkintä; välilehdelle jää otsikko), joten
  tallennus lisää rivejä eikä kirjoita koko lokia uudelleen. Pääsivu, `KISANSPEKSIT` ja aikataulut muodostetaan mallista,
  joka pidetään muistissa kilpailun `versio`n mukaan; tallennus lukee vain koskemansa välilehdet. Laitteiden muutokset
  kasvattavat `kilpailu.kirjaus_versio`ta eivätkä `versio`ta (012), joten julkinen välimuisti muodostaa tulokset ja
  aikataulut uudelleen vain kisan tietojen muuttuessa ja mobiilivälilehdet vain kirjausten muuttuessa. Laitteet, protokolla, simulaattori ja säännöt ovat samat
  kuin taulukossa; kirjuritilejä ei tarvita.
- `MOBIILI_TULOKSET` = `SUORAAN`: valmis kortti kirjoittaa tyhjään tulokseen tai kortin omaan edelliseen tulokseen
  (`muokkaaja` = `mobiili`), ei koskaan toimiston syöttämän päälle. `TOIMISTO` (oletus): toimisto tuo `kirjausKortit`-listalta.
- `api/ilmoittaudu.js` tallentaa tietokantakisan lomakkeen tauluun `ilmoittautuminen` (`lahde` = `LOMAKE`, `varasija`),
  samoin säännöin (`ILMOITTAUTUMISTAPA`, `ILMOITTAUTUMINEN_PAATTYY`, sarjat, maksimi ja varasijat, kaksoiskappaleet).

## Logot ja ohjeet

Hallinnassa ladattu tiedosto on Vercel Blobissa polussa `materiaalit/<kisan id>/<SHA-256, 32 merkkiä>.<png|jpg|webp|pdf>`
(`api/_lib/materiaalit.js`, säilön pääsy `BLOB_ACCESS` kuten kisojen kuvissa). Rivin `url` on suhteellinen
`/api/logoProxy?materiaali=<kisan id>/<tiiviste>.<pääte>`, joten sama rivi toimii jokaisessa osoitteessa; `api/logoProxy.js`
lukee tiedoston Blobista ja tarjoaa sen sovelluksen omasta osoitteesta (vuorokauden välimuisti). Julkinen sivu
(`src/utils/materials.js`), tulosteet ja hallinta tunnistavat osoitteen `src/utils/omatMateriaalit.js`:llä. Drive- ja
muut https-osoitteet (tuodut kisat) toimivat kuten ennen.

## Vanhat kisat

Tuonti kirjoittaa `kilpailu.id` = rekisterin A-sarake ja `sheet_id` = taulukon id, joten vanhat osoitteet
(`#kisa-<id>`) toimivat. Uuden kisan id on vähintään 20 merkkiä (`k…`), koska ScoringUI käsittelee sitä kuten
taulukon id:tä.
