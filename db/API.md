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
                tulos_a, tulos_b, voittaja }],
  materiaalit: [{ id, tyyppi: 'LOGO'|'OHJE', nimi, url, jarjestys }],
  // vain toimisto/omistaja:
  ilmoittautumiset: [{ id, lahde, nimi, sarja, seura, sportti_id, sahkoposti, puhelin, lisatiedot, tuomarikortti,
                       maksu_tarkistettava, varasija, siirretty, osallistuja_id, luotu }],
  saapumiset: [{ osallistuja_id, saapunut, maksutapa, summa, maksutapa2, summa2, ennen, muokattu }],
  jasenet: [{ sahkoposti, nimi, rooli }]
}
```

Aikataulu: Compak-rataruudukossa rivi = ampujan vuoro (`layout_nro`, `aika`, `numero`, `nimi`, `tuomari`, tai
`tauko` + `teksti`). Ryhmäaikataulussa rivi = ryhmän vuoro (`ryhma`, `aloitusasema`, `layout_nro`, `aika`, `numero` tyhjä).

Asetukset ovat `KISANSPEKSIT`-avaimet sellaisinaan (myös vanhat nimet kuten `Ei tuomaroivat:`). Arvo on teksti,
luku, totuusarvo tai tekstilista.

## Tulokset

`laskeTulokset(malli)` (`src/tietokanta/tuloslaskenta.js`) toistaa master-pohjan kaavat ja palauttaa
`{ sarakkeet, henkilot, sarjoittain, joukkueet }`. Henkilörivillä `sija`, `sarjaSija`, `tulos`, `paivat {1, 2}`,
`asemat[]`, `ratko1`, `ratko2`; joukkueella `sija` (juokseva sarjan sisällä), `tulos`, `asemat[]`, `jasenet[]`.
Säännöt ovat tiedoston alussa. Sama funktio muodostaa julkisen `Tulokset Y`:n ja `NEW_Joukkue`:n.

## Kirjautuminen

1. Selain hakee Googlen ID-tokenin (Google Identity Services, `VITE_GOOGLE_CLIENT_ID`).
2. `POST /api/hallinta?toiminto=kirjaudu` `{ idToken }` → `{ kayttaja: { sahkoposti, nimi, paakayttaja } }` ja eväste
   `tt_hallinta` (HttpOnly, 12 h, polku `/api/hallinta`). Vain pääkäyttäjä tai jonkin kisan jäsen pääsee sisään (403).
3. `GET ?toiminto=istunto` → `{ kayttaja | null }`; `POST ?toiminto=kirjauduUlos`.

Kaikki POST-pyynnöt: `Content-Type: application/json` ja otsake `X-Hallinta: 1` (muuten 403).

## Roolit

| Rooli | Saa |
|---|---|
| kirjuri | lukea kisan (ilman yksityisiä tietoja), `tallennaTulokset` |
| toimisto | kaiken kisan tiedoissa |
| omistaja | lisäksi `tallennaJasenet` |
| pääkäyttäjä | kaikki kisat, `luoKisa`, `tallennaSeurat` |

## Toiminnot

Vastaus on aina JSON. Virhe: `{ error }` ja status 400 (arvo), 401 (ei kirjautunut), 403 (ei oikeutta),
404 (ei löydy), 409 (arvo jo käytössä, esim. sama ampujanumero), 503 (ei tietokantaa).

| Toiminto | Metodi | Runko / kysely | Vastaus |
|---|---|---|---|
| `istunto` | GET | | `{ kayttaja }` |
| `kisat` | GET | | `{ kisat: [{ id, nimi, tyyppi, alku, loppu, paikka, piilotettu, testi, sheet_id, rooli }] }` |
| `kisa` | GET | `id` | malli yllä |
| `seurat` | GET | | `{ seurat: [{ id, nimi, lyhenne }] }` |
| `loki` | GET | `id`, `ennen` (sivutus) | `{ loki: [{ id, taulu, avain, vanha, uusi, kayttaja, luotu }] }` (200 uusinta) |
| `luoKisa` | POST | `{ nimi, tyyppi, alku, loppu, paikka, jarjestaja, piilotettu (oletus true), joukkuekisa, testi, asetukset }` | `{ id }` (luoja = omistaja) |
| `tallennaKisa` | POST | `{ id, muutokset: { nimi?, tyyppi?, alku?, loppu?, paikka?, jarjestaja?, piilotettu?, joukkuekisa?, testi?, asetukset? } }` | `{ kilpailu }`; asetukset yhdistetään, `null` poistaa avaimen |
| `tallennaRakenne` | POST | `{ id, layoutit: [...], asemat: [...] }` | korvaa kaikki; tulokset säilyvät sarakkeen numerolla |
| `tallennaOsallistujat` | POST | `{ id, rivit: [{ id?, versio?, numero, nimi, sarja, seura, ryhma, aloitusasema, tila, tulostila, tuomari, ratko1, ratko2, huom, sportti_id }], poista: [id] }` | `{ osallistujat, ristiriidat: [{ id, nykyinen }], poistetut }`. Ilman id:tä = uusi. Annetut kentät muuttuvat, muut eivät. Väärä `versio` → ristiriita, rivi jää tallentamatta. Numero on yksilöllinen vasta tapahtuman lopussa, joten numeroiden vaihto tai arvonta yhdessä erässä toimii; `poista` ajetaan ennen muutoksia |
| `tallennaTulokset` | POST | `{ id, muutokset: [{ osallistuja_id, asema_nro, osumat (null = poista), versio?, avain? }] }` | `{ tallennetut: [{ …, versio }], ristiriidat: [{ osallistuja_id, asema_nro, avain, nykyinen }], ohitetut: [{ avain, osallistuja_id, asema_nro, osumat, versio }], virheet: [{ avain, osallistuja_id, asema_nro, status, error }] }`. `versio` = laitteen näkemä versio (0 = ei tulosta). `avain` = laitteen yksilöivä avain: sama avain uudelleen ohitetaan (offline-jono) ja vastaus kertoo solun nykyisen version. Virheellinen rivi (yli `maks`, tuntematon sarake tai ampuja) menee `virheet`-listaan ja muut tallentuvat. Poisto jättää rivin (`osumat` null) ja kasvattaa versiota |
| `tallennaJoukkueet` | POST | `{ id, joukkueet: [{ nimi, sarja, jasenet: [osallistuja_id] }] }` | korvaa kaikki |
| `tallennaAikataulu` | POST | `{ id, paivat?: [1], rivit: [...] }` | korvaa annetut päivät (ilman `paivat`: koko aikataulun) |
| `tallennaIlmoittautumiset` | POST | `{ id, rivit: [{ id?, lahde, nimi, … }], poista: [id] }` | `{ ilmoittautumiset, poistetut }`. Muutoksessa vain annetut kentät muuttuvat; uusi ilman `lahde`a = `MUU` |
| `tallennaSaapuminen` | POST | `{ id, osallistuja_id, saapunut, maksutapa, summa, maksutapa2, summa2, ennen }` tai `{ id, osallistuja_id, poista: true }` | `{ saapuminen }` |
| `tallennaFinaali` | POST | `{ id, sarjat?: ['Y'], ottelut: [...] }` | korvaa annetut sarjat (tai kaikki) |
| `tallennaMateriaalit` | POST | `{ id, materiaalit: [{ tyyppi, nimi, url (https) }] }` | korvaa kaikki |
| `tallennaJasenet` | POST | `{ id, jasenet: [{ sahkoposti, rooli }] }` | korvaa kaikki; omistaja vaaditaan |
| `tallennaSeurat` | POST | `{ seurat: [{ nimi, lyhenne }] }` | lisää tai päivittää nimen mukaan |

Kaikki muutokset kirjataan tauluun `muutosloki` (kuka, milloin, vanha ja uusi arvo).

## Julkinen puoli

Kun `NEON_LUKU=1`, `/api/rekisteri` lisää tietokannan kisat rekisteriin (sarake E = `sheet_id` tai `id`; tietokannan
rivi korvaa saman taulukon rivin) ja `/api/kisa?sheetId=<sama>` muodostaa välilehdet tietokannasta
(`api/_lib/tietokantaValilehdet.js`: `KISANSPEKSIT`, `Tulokset Y`, `NEW_Joukkue`, `Ilmoittautuneet`, `Aikataulu*`,
`FINAALI`) samassa muodossa kuin taulukko, joten näkymät toimivat sellaisinaan. Vastaus kertoo
`X-ScoringUI-Lahde: tietokanta`. Yksityisiä tietoja (Sportti-ID, huom, maksut, yhteystiedot) ei muodosteta.
Mobiilikirjauksen välilehdet (`MOBIILI_*`) puuttuvat vielä tietokannan kisoilta (`notFound`).

## Vanhat kisat

Tuonti kirjoittaa `kilpailu.id` = rekisterin A-sarake ja `sheet_id` = taulukon id, joten vanhat osoitteet
(`#kisa-<id>`) toimivat. Uuden kisan id on vähintään 20 merkkiä (`k…`), koska ScoringUI käsittelee sitä kuten
taulukon id:tä.
