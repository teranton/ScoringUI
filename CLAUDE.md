# ScoringUI

Public React app (Vite, React 19, Tailwind) showing live shooting results, registrations and
timetables for competitions run on Google Sheets. Deployed on Vercel.

## How data flows

- Serverless functions in `api/` read the competition spreadsheets directly with a Google service
  account (`GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY`). There is no API to ScoringLib.
- Squad editing (`src/RyhmaJako.jsx`) is one of two write paths: the organiser signs in with Google in the browser
  (Google Identity Services, `VITE_GOOGLE_CLIENT_ID`, `spreadsheets` and `email` scopes, account chooser on every sign-in) and the browser reads and writes the
  sheet's `OSALLISTUJAT` rows with that token, so Google enforces editor access. Without `VITE_GOOGLE_CLIENT_ID`
  the feature is hidden. The service account stays read-only. Moves to a free place write the place number as the
  name (the shuffle's free-place convention), so `NRO`/`Ryhmä` formulas keep contiguous numbering.
- The frontend parses tabs as CSV. The tabs, headers and settings it depends on are listed in
  `contract/sheet-layout.md`. That file is the contract with ScoringLib (`teranton/ScoringLib`) and the
  sheet template.
- Result tabs are filled by sheet formulas, not by ScoringLib code.
- The other write path is mobile score entry (`kirjaus.html`, `src/kirjaus/`, `api/kirjaus.js`): a layout code signed with
  `KIRJAUS_SALAISUUS` lets a device write `MOBIILI Rata N` / `MOBIILI_LOKI` with a separate writer service account
  (`KIRJURI_CLIENT_EMAIL`, `KIRJURI_PRIVATE_KEY`), Editor only on sheets that use it. The reader account stays read-only.
  Google's quota (60 reads and 60 writes a minute) is per account, so optional extra writers (`KIRJURI_CLIENT_EMAIL_2`..`_4`)
  take lanes and squads by sheet hash + lane/squad number (`api/_lib/kirjuriTilit.js`); an unshared sheet falls back to the first.
  Google also caps each Cloud project at 300 reads and 300 writes a minute, so put extra writers in their own projects.
  It works offline: every tap goes to an IndexedDB journal, the layout state is kept in localStorage and IndexedDB,
  and `public/kirjaus-sw.js` (scope `/kirjaus` only, so the public pages are never served from it) caches the app shell
  and sends unsent cards with Background Sync. Installable as a PWA (`public/kirjaus.webmanifest`).
  On Android and desktop Chrome the installed app shares storage and device id with the browser, and Chrome's "Switch to app"
  leaves the tab open, so a lane or squad scores in one window only (`useIkkunaVahti` in `src/kirjaus/sovellus.js`): the owner
  window is in localStorage, a window that sees another owner (storage event, or on becoming visible) stops and says where scoring
  continues. The app always takes over; a reloading tab first asks a running app (BroadcastChannel) and stops if it answers.
  One device holds a layout at a time (`api/_lib/kirjausHaltija.js`, tab `MOBIILI_LAITTEET`): it hands over from its menu
  (release, or a QR transfer link when offline, `src/kirjaus/haltija.js`), or a new device takes over with the office's
  one-time PIN from ScoringLib. A replaced device's marks are handed to the holder, which fills its empty targets (only the holder writes cards); differences are logged.
  A layout or squad can continue on paper cards (`PAPERILLA` in `MOBIILI_LAITTEET` / `MOBIILI_RYHMAT`, set from the device
  menu, `toiminto=paperi`, or ScoringLib's office menu): the device stops entry and lists its unfinished cards to copy onto
  paper (`src/kirjaus/Paperi.jsx`), Radat live shows the layout as on paper, and when entry resumes the Compak line skips
  shooters whose result was typed from paper (`avaa` `paperiTulokset` → `LINJA` `paperiValmiit`).
  Compak by squads (`AIKATAULU_MALLI` = `GROUPS`, rotation in `ryhma.js` `compak*`) is scored by layout: ScoringLib's layout code
  with `g: 1` opens `RyhmaKirjaus.jsx` as a layout phone (`layoutNro`, `KirjausApp.jsx` `LayoutPuhelin`, `api/kirjaus.js` `avaaLayout`):
  the layout's squads in timetable order, then the next free layout on the same range (`layoutienRadat`: `RATOJA_RINNAKKAIN`, `LAYOUT/PÄIVÄ`; ScoringLib shows one code per range); holder, PIN and paper on the layout's `MOBIILI_LAITTEET` row,
  cards in `MOBIILI Layout N`, retired shooters and each squad's stand-5 choice (rule-book wait by default, or straight to stand 1, set on the phone before the squad's first target on a layout) shared across the phone's layouts. The open layout also sends cards left unsent on the phone's earlier layouts (it moved on offline; `lahetaMuutLayoutit`). Squad and layout phones re-read their squads every 2 minutes while visible (a late entry on a free place, a no-show removed from the main tab or marked `PERUTTU` in its status column, which also takes a timetable shooter off a lane queue, so a cancellation is made in one place), like the lane device's queue; a lane's QR transfer link carries the reset the old device has seen (`n`, `MOBIILI_NOLLATTU`). Radat live shows such a sheet by layout (`src/LiveLayoutit.jsx`, `src/utils/layoutLive.js`: the squad shooting, the next squad, finished squads).
  A squad code (Sporting / FITASC / ESP, from ScoringLib's Näytä ryhmäkoodit list, not printed on the cards) opens the squad phone (`src/kirjaus/RyhmaKirjaus.jsx`,
  `ryhma.js`, `api/_lib/kirjausRyhma.js`): targets station by station (from the timetable's starting stand `Ryhmä N · asema S`,
  wrapping; FITASC pegs from `RATAn_OHJELMA`, singles then doubles); each shooter confirms every stand (`KUITATUT`) and the
  phone then moves to the next stand; cards go to
  `MOBIILI Layout N`, the holding phone to `MOBIILI_RYHMAT`, and another phone takes a held squad after a release or with the squad's
  office PIN (ScoringLib's PIN list, computed with `r<squad>` in place of the layout).
  With `KISANSPEKSIT` `MOBIILI_TULOKSET` = `SUORAAN`, a save that completes a result (Compak card, or a squad station the
  shooter confirmed) also writes it into an empty result cell of `OSALLISTUJAT+TULOKSET` (`api/_lib/kirjausTulokset.js`);
  paper or formula cells are never changed. Default `TOIMISTO`: the office imports with ScoringLib's Tuo mobiilitulokset.
  Malfunctions (Häiriö, limit `KISANSPEKSIT` `TOIMINTAHAIRIOT`, default 1 per card for Compak / FITASC, 2 per stand for ESP, 2 per card otherwise) and warnings (big buttons shown by swiping the status line above NOLLA/OSUMA up, `src/kirjaus/TapahtumaVeto.jsx`, texts in `src/i18n.js` `kirjausTapahtumat` like the public views; from the second warning on a card the phone asks to mark the target 0) are card
  events (`src/kirjaus/tapahtumat.js`, column `TAPAHTUMAT`), shown as a shaded target corner; they never change a result by themselves (a zeroed target is an `O`).
  Targets removed from every card (`KISANSPEKSIT` `POISTETUT_KIEKOT`, `<result column>/<target>`, written by ScoringLib's
  Poista kiekko kaikilta when a trap breaks): `src/kirjaus/poistetut.js`; the device and the squad phone skip them and mark them `O`, and
  `api/kirjaus.js` writes them as `O` on every save and hands the card back in `uudemmat` with the same version.
- Sign-ups: the registrations list (`src/Ilmoittautuneet.jsx`) merges the `Ilmoittautuneet` tab with sign-ups not yet on
  the main tab from `Suomisport Import`, `ILMOITTAUTUMISET` and a Google Form's `Lomakevastaukset 1` / `Form Responses 1`
  (`src/utils/ilmoittautumiset.js`; the API serves only their name, class, club and `SIIRRETTY` columns). With
  `KISANSPEKSIT` `ILMOITTAUTUMISTAPA` = `LOMAKE` the tab also shows a sign-up form (`src/IlmoittautumisLomake.jsx`) that
  posts to `api/ilmoittaudu.js`, which appends to `ILMOITTAUTUMISET` with the writer account (never the main tab;
  honeypot, minimum fill time, per-IP and per-competition limits, duplicate names refused; `ILMOITTAUTUMISEN_MAKSIMI` /
  `ILMOITTAUTUMISEN_VARASIJAT`: past the limit a sign-up gets a waiting place, marked in the `VARASIJA` column, then the form is full). ScoringLib copies sign-ups
  to the main tab and marks `SIIRRETTY`.
- Public live view ("Radat live" tab, `src/LiveRadat.jsx`, `src/utils/mobiiliLive.js`): a read-only mirror of the Compak
  entry screen per layout, shown for a running competition whose `MOBIILI_LAITTEET` has layouts. It reads `MOBIILI Rata N`
  and `MOBIILI_LAITTEET` through `api/kisa.js` with the reader account; the API serves only their public columns
  (`julkisetSarakkeet` in `api/_lib/sheetsData.js`: no device ids, PINs or hand-over marks). The line is computed with the
  device's own `src/kirjaus/linja.js` and the timetable parser `src/utils/radanJono.js` (shared with `api/kirjaus.js`).
  Targets in the results: with squad cards (`MOBIILI_RYHMAT`) or Compak devices (`MOBIILI_LAITTEET`), tapping a station
  score in `HenkiloTulokset.jsx` shows its targets from `MOBIILI Layout N` or `MOBIILI Rata N`
  (`src/utils/mobiiliKiekot.js`, `src/hooks/useMobiiliKiekot.js`), matched by name.
- Knockout final (Finaali page, `src/FinaaliKaavio.jsx`, `src/utils/finaali.js`): an optional `FINAALI` tab, filled by the
  organiser, one row per match (round, seeds, shooters, scores, winner); drawn as a bracket per class with the bronze match under the final.
- `api/kisa.js` reads tabs with one Sheets API `values:batchGet` and returns them as CSV in JSON. CDN cache
  time follows the registry dates (finished 1 h, served stale up to 1 day in the 14-day correction window and 30 days after it; running 15 s,
  or 10 s + 5 s stale for a request of only mobile-entry tabs (Radat live, `kaynnissaLive`, polled every 5 s); upcoming 60 s).
  Mobile devices send a finished station after 1.5 s and other marks at most 8 s after the first unsent one (`src/kirjaus/lahetys.js`,
  about 8 saves a minute per scoring device: one writer account covers about 7 devices at once). Database competitions have no
  Google quota: `api/kirjaus.js` sends `X-Kirjaus-Kesken-Viive: 2000` on open, so devices send other marks within 2 s, and their
  Radat live response is cached 2 s (`tietokantaLive`, Vercel 2 s), so a mark shows in about 5 s instead of about 25 s.
  With `BLOB_READ_WRITE_TOKEN` set, finished competitions are also stored in Vercel Blob and served from there.
  After the 14-day correction window a Blob copy older than 1 day is still served at once (up to 30 days) and
  refreshed from Google in the background (`waitUntil`; awaited when there is no Vercel request context, e.g. `vercel dev`).
  The correction window is judged from the current registry dates; during it only a copy under 1 h old is used.
  Blob writes never delay the response. A response missing the main tab (`Tulokset Y`, or `RANKING_vvvv`) is fresh only
  1 min (server and CDN) and never stored in Blob, and a cached tab list missing it is refetched after 1 min, so a sheet
  fixed after it was first read (an old competition added to the registry, a renamed tab) shows within a minute.
  With `?preview=1` in the page address (the organiser's preview, which also shows hidden competitions) the app asks
  `/api/kisa?…&preview=1`; for a hidden competition (registry column G) the API then skips the Blob copy (kept only as a
  fallback), uses a server copy only under 30 s and sends `private, no-store`. For a public competition the flag does
  nothing, so nobody can bypass the caches. The app adds a time parameter `t` to every preview request, so Cloudflare
  never answers it with a copy stored before (when the competition was public or before preview skipped the caches). Fix an old sheet while it is hidden, then make it public.
  Vercel strips `s-maxage` from the response it forwards, so cached API responses also carry
  `Cloudflare-CDN-Cache-Control` with the same times (`api/_lib/cdnOtsikot.js`) for a Cloudflare cache in front of Vercel.
  Running competitions are kept only 5 s in Vercel's CDN (`Vercel-CDN-Cache-Control: max-age=5`), so the two CDN copies
  don't stack; Vercel still merges requests, and the server cache gives Cloudflare only the remaining time.
  The API also keeps responses, the registry and tab lists in memory and in files under the OS temp dir
  (`api/_lib/valimuisti.js`), so `vercel dev`, where every request runs in a new process, doesn't hit Google
  on every request. Google 429s are retried once, then old data is served if there is any.
  The browser keeps the registry and the last 20 opened competitions in `localStorage`.
- Printouts without Sheets or Slides (`tulosteet.html`, `src/tulosteet/`, part of the Neon move): Compak layout cards
  (25 timetable rows per card, like ScoringLib's `Tuloskortit.js`), squad cards (FITASC / Sporting, a row per shooter, shooters
  turned one place per layout like `ScoreCardFill.planJobs`), ESP shooter cards (6 per A4, greyed boxes past a stand's targets),
  bibs (layout of NoSA's ESP 200k Slides bib: logo top left, title `name dates - organiser` in Impact, number 170 pt, name / club / class 30 pt, logos from `materiaalit` along the bottom, Drive images through `/api/logoProxy`; red bar for `Ei tuomaroivat` classes when `Bib tuomaroivat` is on; A5 is the same bib with CSS `zoom`) the prize list (`PrizeModule.js` order), and for the bulletin board the timetable (Compak lines side by side, or squad times by layout with each squad's shooters) and full results by class with layout totals, printed
  with the browser at A4 (`@page`). Pages are built by the pure functions in `malli.js`; data comes only through `lataus.js` (`rajapinta.js` maps the `db/API.md` model, results from `laskeTulokset`)
  (Neon API `/api/hallinta?toiminto=kisa`, page `?kisa=<id>`), or made-up competitions with `?demo=compak|sporting|fitasc|esp`. Sheet-based printing is unchanged.
  Bibs can also use a saved template (table `tulostepohja`, `src/tulosteet/pohja.js` format, `Pohja.jsx`, `PohjaPaneeli.jsx`): imported from Google Slides
  (`api/_lib/slidesTuonti.js`: read with the reader account and `presentations.readonly`, so the file must be shared with it; BibModule's
  `{{X}}`, `{{Etunimi}} {{Sukunimi}}`, `{{Seura}}`, `{{Sarja}}` and the `RED_BAR` shape; images stored as data URLs) or an image exported from Canva or
  any tool with text fields placed on it. Templates are per competition or shared; the competition default is setting `NUMEROLAPPU_POHJA`.
- `api/saa.js` serves the weather forecast for a competition's place (registry column I) from the
  Finnish Meteorological Institute open data (WFS, edited 10-day forecast, free, no key, CC BY 4.0; place names resolved by FMI). Forecasts are kept in `api/_lib/valimuisti.js` (1 h, CDN 30 min).

## Kilpailutietokanta (integraatiohaara `neon`)

- Kisat siirtyvät Google Sheetsistä Neon Postgresiin. Työ tehdään haarassa `neon` (PR:t sinne); `main` ja taulukot
  pysyvät pääversiona, kunnes haara on valmis. Sopimus: `db/API.md`; skeema: `db/migraatiot/` (uusi muutos = uusi tiedosto,
  ajettua ei muuteta; ajo Neoniin pushista, `.github/workflows/neon-migraatiot.yml`).
- `api/hallinta.js` (järjestäjien API, `?toiminto=`), kirjautuminen Googlen ID-tokenilla → allekirjoitettu eväste
  (`api/_lib/hallintaIstunto.js`), roolit omistaja / toimisto / kirjuri + pääkäyttäjät.
  Pääkäyttäjä hyväksyy järjestäjiä (`kayttaja.luontioikeus`, Järjestäjät-sivu), jotka luovat omia kisoja ja ovat niiden
  omistajia ilman oikeuksia muihin kisoihin. Omistajan kutsulinkki (`src/hallinta/logiikka/kutsu.js`) ei anna oikeuksia:
  jäsenyys on sähköpostilla, joten edelleen lähetetty linkki ei avaa kisaa muille.
- Ampujarekisteri (`api/_lib/ampujarekisteri.js`, migraatio 009, `db/API.md`): `henkilo` on jokainen ampuja, myös ilman
  Sportti-ID:tä; ID:ttömät osallistujat linkitetään nimen ja seuran mukaan (`osallistuja.henkilo_paatelty`) tallennuksessa,
  tuonnissa ja pääkäyttäjän Päivitä rekisteri -napista. Päätelty ID ei mene kisan tietoihin eikä Kitiin. Hallinnan
  Ampujat-sivu (`#/ampujat`, `nakymat/Ampujat.jsx`, toiminto `ampujahaku`) näyttää ampujan tulokset vuosittain: pääkäyttäjälle
  kaikista kisoista, muille kisoista, joissa he ovat toimistossa tai omistajia.
- Uusi kisa vanhan pohjalta (Yleiskatsaus › Kopioi uudeksi kilpailuksi tai Uusi kilpailu › Pohja, `#/uusi/<kisa>`, toiminto
  `kopioiKisa`, `src/hallinta/logiikka/kisaKopio.js`): radat, asetukset ilman kisakohtaisia, valinnoilla materiaalit (ladatut
  tiedostot kopioina), kisan numerolappupohjat ja järjestäjät; ampujat, ja halutessa alkuperäiset tulokset, ratkot, joukkueet ja finaali (tasatilanteiden kokeiluun), vain testikilpailuun. Toimii myös taulukosta tuoduille.
- Tulokset lasketaan koodissa (`src/tietokanta/tuloslaskenta.js`, master-pohjan kaavojen säännöt); tasoituskiekot sarjan mukaan
  asetuksella `TASOITUKSET` (`src/tietokanta/tasoitus.js`, vain tietokantakisat: layoutin tulos tasoituksineen enintään maksimi).
- Julkinen puoli: `NEON_LUKU=1` → `api/rekisteri.js` ja `api/kisa.js` lukevat tietokannan kisat ja muodostavat välilehdet
  taulukon muodossa (`api/_lib/tietokantaValilehdet.js`), joten näkymät eivät muutu.
- Järjestäjien hallinta: oma sivu `hallinta.html` (`src/hallinta/`), käännetään omana ajonaan (`vite.hallinta.config.js`,
  `npm run build` ajaa molemmat), joten julkisen sivun ja mobiilikirjauksen paketit eivät muutu; Tailwind ohittaa
  `src/hallinta`:n julkisessa CSS:ssä (`src/index.css` `@source not`, yhteinen teema `src/teemaTyylit.css`). Näkymät
  (`nakymat/`) korvaavat taulukon ja ScoringLibin valikot: luonti, asetukset, radat, osallistujat ja Suomisport-tuonti,
  arvonta ja ryhmät, aikataulu, tulossyöttö (offline-jono `data/tulosjono.js`), ratkot, finaali (pudotuspelikaavio, `logiikka/finaali.js` = Finaali.js), joukkueet, saapuminen,
  logot ja ohjeet (tiedostot Vercel Blobiin `api/_lib/materiaalit.js`, tarjoilu `/api/logoProxy?materiaali=`,
  tunnistus `src/utils/omatMateriaalit.js`), mobiilikirjaus (koodit, vaihto-PIN:t, laitteiden tila, paperille, poistetut kiekot, nollaus; `logiikka/mobiili.js`,
  koodit ja PIN:t allekirjoittaa palvelin), Kiti, käyttöoikeudet, muutosloki, sekä seurojen lyhenteet (`#/seurat`,
  ScoringLibin lista `data/seuraluettelo.js`). Tiedot `data/varasto.js`: `VITE_HALLINTA_DATA=api` → `data/apiVarasto.js` (`api/hallinta.js`),
  muuten `data/mallivarasto.js` (esimerkkikisat selaimen localStoragessa). ScoringLibistä siirretty logiikka on
  `logiikka/` (kilpailuTyypit = KilpailuPohja.suunnittele, arvonta = Distributor, aikataulu = ryhmaAikataulu, compakAikataulu = TimetableTauko.js (Compak aikataulu -lomake), tuonti =
  SuomiSport, mobiili = Mobiilikirjaus, kiti = Kiti.js): pidä samat säännöt, kunnes taulukkoversio poistuu.
- Automaattinen aikataulu (asetus `AIKATAULU_AUTOMAATTINEN`, vain tietokantakisat): `data/automaattinenAikataulu.js` käärii
  varaston (HallintaApp), ja osallistujien lisäys, siirto, peruminen, poisto, arvonta ja aikataulun asetusten tallennus laskevat
  ja tallentavat aikataulun uudelleen (`logiikka/automaattinenAikataulu.js`, sama laskenta kuin Aikataulu-sivulla, Compak-valinnat
  `COMPAK_AIKATAULU_VALINNAT`). Ryhmäaikataulussa ryhmätön ampuja saa ryhmän ROUNDUP(numero / ryhmäkoko). Ei päivitystä, kun kisa
  on alkanut (tila, tuloksia tai ensimmäinen päivä) tai tallennettu aikataulu poikkeaa laskennasta (käsin muokattu); Aikataulu-sivu
  tallentaa omat muutoksensa `varasto.raaka`:lla.
- Excel-vienti (Yleiskatsaus › Vienti, `komponentit/VientiNappi.jsx`): koko kisa .xlsx-tiedostona varaventtiiliksi
  (`logiikka/vienti.js`: Kilpailu ja KISANSPEKSIT, Osallistujat pääsivun muodossa asemat 1..N ja TULOS-kaava, tulokset ja
  joukkueet `laskeTulokset`-moduulista, aikataulu, radat; toimistolle ilmoittautumiset, saapuminen ja kassa, omistajalle
  käyttöoikeudet). Tulossyöttö ei saa Sportti-ID:tä, huomioita eikä maksuja. Kirjoitin `logiikka/xlsx.js` ilman riippuvuuksia
  (zip + deflate `CompressionStream`illa), ladataan vasta painettaessa.
- Kiti (`api/_lib/kiti.js`, `api/hallinta.js` `kitiTuomarit` / `kitiLahetys`): tunnukset `KITI_USERNAME`, `KITI_PASSWORD`
  palvelimella. Tuomarikortit luetaan tuotannosta (`KITI_TUOMARIT_URL`), tulokset lähtevät oletuksena testipalveluun
  (`KITI_TULOKSET_URL`, oletus kiti-testi); tuotantoon lähettäminen on Teron päätös. Muita osoitteita ei hyväksytä.
- Mobiilikirjaus ja ilmoittautumislomake tietokantakisoissa: `api/kirjaus.js` käyttää Sheets-kutsujen sijaan
  `api/_lib/kirjausTietokanta.js`:ää (laitteiden välilehdet taulussa `kirjaus_valilehti`, muistitaulukko
  `api/_lib/muistiTaulukko.js` sama kuin simulaattorissa), ja `api/ilmoittaudu.js` kirjoittaa `ilmoittautuminen`-tauluun.
  Toimiston koodit, PINit, paperitila, kiekon poisto (`api/_lib/poistetutKiekot.js`, ScoringLibin PoistetutKiekot.js:n
  apufunktiot: pidä samoina) ja nollaus ovat `api/hallinta.js`:n `kirjaus*`-toimintoja.
- Tietokantatestit tarvitsevat `TEST_DATABASE_URL`:n (CI:ssä Postgres-palvelu; paikallisesti ilman sitä ne ohitetaan).

## Commands

- `npm ci`, `npm run dev` (needs `vercel dev` on port 3000 for `/api`), `npm test`, `npm run build` (separate Vite builds: the app and `kirjaus.html`, then `hallinta.html` and `tulosteet.html` with their own configs, so those pages never change the public chunks), `npm run lint`.
- `npm run tarkista -- <url>` checks that the API reads every registry sheet from Google (sharing with the service account);
  `npm run mittaa -- <url>` measures load times per cache level (`scripts/mittaa-kisat.mjs`).
- `npm test` runs with `--experimental-test-module-mocks` (`api/kisa.test.js` mocks Google and Blob with `mock.module`).
- Competition simulator (`simulaatio/`, README there): runs whole Compak competitions through `api/kirjaus.js` with an
  in-memory sheet and simulated devices that share the real device's state transitions (`src/kirjaus/laiteTila.js`), and
  checks cards and results against the true targets. Scenarios run in `npm test`; `npm run simuloi -- --siemenet 1-200`
  runs random disruption mixes and prints the seed of any failure. `--joulukisa` runs NoSA's Christmas competition (Compak by
  squads, `simulaatio/joulukisa.js`) with the layout phone (`simulaatio/layoutPuhelin.js` mirrors `RyhmaKirjaus.jsx`'s derived
  values and effects: keep them in step).
- `npm run lint` is clean and CI fails on any lint error.
- `npm run perf` (after `npm run build`, with `VITE_ENABLE_TAULUKKO=1` for the Taulukko scenario) opens the built app in headless
  Chromium against a local mock API with synthetic competitions (`scripts/perf/`: `aineisto.mjs` data and fixed clock,
  `palvelin.mjs` serves `dist/` and `/api`, `mittaa.mjs` scenarios, `vertaa.mjs` report and limits). Per scenario it reports
  JS+CSS and API bytes on opening (gzip), API requests and bytes per minute while the page stays open 10 min (the browser clock is
  fast-forwarded, so these are exact), and time to content and main-thread work with the CPU slowed 4x.
  `node scripts/perf/mittaa.mjs base=<dist> head=<dist>` compares two builds.

## Working rules

- Any change to which tabs, headers or `KISANSPEKSIT` keys the UI reads must update
  `contract/sheet-layout.md` and `contract/CHANGELOG.md` in the same PR.
- For a breaking layout change, keep reading the old layout until all sheets have the new one.
- Pushing to `main` deploys production on Vercel. Work on branches and open PRs; only Tero merges.
- Test a PR on its Vercel preview, pointed at the dev sheet.
- Every PR runs the "Suorituskyky" workflow (`.github/workflows/perf.yml`): the PR and its base are built and measured
  on the same runner, and a single PR comment (updated on each push) shows the differences. Growth in bytes or API requests
  past the limits in `scripts/perf/vertaa.mjs` fails the check; times only warn. If the growth is intended, say why in the PR
  and add the label `perf-ok`. A new page or polling path gets a scenario in `mittaa.mjs` (and data in `aineisto.mjs`).
- Code and UI text are in Finnish; keep that style.
