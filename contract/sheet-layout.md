# Sheet layout contract

ScoringUI does not call ScoringLib. Vercel functions in `api/` read the competition spreadsheets
directly with the service account (Sheets API `values:batchGet`), and the frontend parses the tabs as CSV. This file lists every tab, column and setting
the UI depends on, so a change in the sheet template or in ScoringLib can be checked against it.

Layout version: 1 (first pass, written from the UI code on 2026-10-07).

## Rules

- Additive changes are safe: a new tab, a new column, a new `KISANSPEKSIT` key.
- Breaking changes need a matching ScoringUI change, released after the sheets have it:
  renaming or removing a tab, renaming a header the UI matches on, moving a column the UI reads by position,
  changing the allowed values of a setting.
- Record every change in `contract/CHANGELOG.md` and bump the layout version for breaking ones.

## Who writes what

| Tab | Written by | Read by (UI) |
|---|---|---|
| `KISANSPEKSIT` | Organiser, ScoringLib (`KilpailuPohja.js` on a new competition: settings, layout names, station table, `KILPAILUNSTATUS`, `AIKATAULU_NAKYVYYS`, `AIKATAULU_MALLI`, `AIKATAULURYHMAKOKO`, `OPEN_SARJA`, `HIGH_GUN`, `HIGH_GUN_POIS_SARJOISTA`, and the library-only `KILPAILUTYYPPI`, `ALKUPAIVA`, plus `RYHMAVALI`, `ISTUNTOTAUKO` on group-timetable types; `TimetableTauko.js`; `Utils.js`) | `App.jsx`, `utils/henkiloTulokset.js`, `utils/kisaAsetukset.js`, `utils/openSarja.js`, `utils/highGun.js` |
| `Tulokset Y` | Sheet formulas from the main entry tab | `HenkiloTaulukko.jsx`, `HenkiloTulokset.jsx`, `utils/henkiloTulokset.js` |
| `NEW_Joukkue` | Sheet formulas | `JoukkueTulokset.jsx` |
| `FINAALI` (optional, knockout final) | ScoringLib (`Finaali.js`, menu 🥇 Finaali: creates the bracket from `Tulokset Y` and fills the next rounds), organiser (scores, `VOITTAJA` for a tie) | `FinaaliKaavio.jsx`, `utils/finaali.js` |
| `Ryhmäjako` | Sheet / ScoringLib (`Distributor.js`) | `RyhmaJako.jsx` |
| `Ilmoittautuneet` | Sheet formula from the main tab (master: `SORT(CHOOSECOLS(FILTER(OSALLISTUJAT; …)))`) | `Ilmoittautuneet.jsx` |
| `Suomisport Import`, `ILMOITTAUTUMISET`, `Lomakevastaukset N` / `Form Responses N` (sign-up sources) | ScoringLib (`SuomiSport.js` import; `Ilmoittautumiset.js` marks `SIIRRETTY`), sign-up form (`api/ilmoittaudu.js`, writer account, `ILMOITTAUTUMISET` only), a Google Form linked to the sheet | `Ilmoittautuneet.jsx`, `utils/ilmoittautumiset.js` through `api/kisa.js`, only the public columns (see "Sign-ups") |
| `Aikataulu`, `Aikataulu La`, `Aikataulu Su` | ScoringLib (`TimetableTauko.js` for Compak; `KilpailuPohja.js` menu "Luo aikataulu" for the group timetable, after registration; a new competition has only an instruction text in A1) or template (`templates/sheets/Aikataulu_*_template.csv`) | `AikatauluNakyma.jsx`, `AikatauluRyhmaNakyma.jsx`, `TulosteAikataulu.jsx` (Compak printout), `utils/aikatauluRadat.js` |
| `OSALLISTUJAT+TULOKSET` (named range `OSALLISTUJAT`) | Organiser, ScoringLib (`Distributor.js` shuffle, `MobiiliTulokset.js` import of mobile results), squad editor (`RyhmaJako.jsx`, organiser's own account), mobile entry (`api/kirjaus.js`, writer account: result cells only with `MOBIILI_TULOKSET` = `SUORAAN`) | `RyhmaJako.jsx`; `api/kirjaus.js` with the writer account (squad phone, direct results), not through `api/kisa.js` |
| `MOBIILI Rata N`, `MOBIILI_LAITTEET` | Mobile entry (`api/kirjaus.js`, writer account), see "Mobile score entry" | `LiveRadat.jsx`, `utils/mobiiliLive.js` through `api/kisa.js`, only the public columns (see "Public live view") |
| `MOBIILI Layout N`, `MOBIILI_RYHMAT` | Squad phone (`api/kirjaus.js`, writer account) | `HenkiloTulokset.jsx`, `utils/mobiiliKiekot.js` through `api/kisa.js`, only the public columns (see "Targets in the results") |
| `RANKING_vvvv` (season ranking sheet, e.g. `RANKING_2026`) | Sheet formulas from the ranking sheet's `TULOKSET` / `KISAT` tabs | `RankingTulokset.jsx`, `utils/rankingTulokset.js` |
| `KISAT` (season ranking sheet) | Tero | `RankingTulokset.jsx`, `utils/rankingTulokset.js` (competition names) |
| Competition registry sheet (fixed id in `api/_lib/sheetAllowlist.js`) | Tero | `App.jsx` through `api/rekisteri.js`, `api/_lib/sheetAllowlist.js` (column E: the API only serves sheets listed here; columns C/D set how long `api/kisa.js` caches a competition; column I is the place for the weather forecast, `api/saa.js`; columns I, J and K are shown on the Info page) |

Tab names are matched case-insensitively, ignoring leading and trailing spaces (`api/_lib/sheetsData.js`). `Timetable` is not requested or served (the API only serves `Aikataulu*`).

The API serves only the tabs in the table above (`SALLITUT_VALILEHDET` in `api/_lib/sheetsData.js`, plus any tab named
`RANKING_` and a four-digit year, and `KISAT`, on sheets marked `RANKING` in the registry, and the column-filtered
`MOBIILI Rata N` / `MOBIILI_LAITTEET` / `MOBIILI Layout N` / `MOBIILI_RYHMAT` of the public views and the sign-up sources
`Suomisport Import` / `ILMOITTAUTUMISET` / `Lomakevastaukset N` / `Form Responses N`); any other tab (`MOBIILI_LOKI`,
`KITI_DATA`, score cards ...) is refused with 400. A new tab the UI reads must be added there.

Access: the sheets and the registry are read only with the service account (`spreadsheets.readonly` scope),
so each of them must be shared with it (Viewer is enough). They don't need "anyone with the link" sharing.

## Columns

Most tabs are read by **header name** from the first row (uppercased, non-alphanumerics removed),
so column order can change but header names must not.

- `Tulokset Y`: `NIMI`, `SARJA`, `SEURA`, day columns `LA` / `AP` / `LAUANTAI…` / `AAMUP…` and
  `SU` / `IP` / `SUNNUNTAI…` / `ILTAP…`, `TULOS`, round columns (headers `1`, `2`, `3` …; without the `KISANSPEKSIT` station table the largest
  of these numbers is the station count), `RATKO` (tie-break) and status values.
- `Ilmoittautuneet`: `NIMI`, `SARJA`, `SEURA`, `KILPAILUNUMERO` / `KISA_NUMERO` / `NUMERO`.
- `FINAALI`: one row per match under a header row with `KIERROS` / `ROUND`, `AMPUJA A` / `NIMI A` / `SHOOTER A` and
  `AMPUJA B` / `NIMI B` / `SHOOTER B`; optional `SARJA` / `CLASS` (one bracket per class), `SIJA A` / `SEED A`,
  `TULOS A` / `SCORE A`, `SIJA B` / `SEED B`, `TULOS B` / `SCORE B`, `VOITTAJA` / `WINNER` (`A`, `B` or the winner's
  name; without it the higher score wins and a tie is undecided) and `RATKO` / `SHOOTOFF` (shown as text). Rounds are
  shown in the order they first appear; an empty `SARJA` or `KIERROS` repeats the row above (merged cells), and the header
  row may repeat (one block per class). The round named `FINAALI` / `FINAL` (else the last one) gives gold and silver. A round starting with `PRONSSI` / `BRONZE` is the bronze match, shown under the
  final. Without the tab, or without match rows, the Finaali page is hidden. Example:
  `SARJA | KIERROS | SIJA A | AMPUJA A | TULOS A | SIJA B | AMPUJA B | TULOS B | VOITTAJA`,
  `A | Välierä | 3 | Roger Sundström | 14 | 8 | Juho Saastamoinen | 12 |`.
- `NEW_Joukkue`: `SIJA` / `RANK`, `JOUKKUE` / `TEAM`, `NIMI` / `AMPUJA` / `SHOOTER`, `SARJA` / `CLASS`,
  `TULOS` / `YHT…` / `TOTAL…`, and lane columns whose header is exactly `1`, `2`, ….
- `KISANSPEKSIT` station table: header containing `ASEMA` / `RATA` / `LANE` / `STATION`, a max column
  (`MAKS` / `MAX` / `MAARA` / `COUNT`) and an optional second-best column (`TOISEKSI` / `SECOND`).
  Fallback when no header is found: columns J, K, L (index 9, 10, 11).
- `Aikataulu*`: first row is the title row (label and date); header row matched by name; lane columns
  detected from header labels.
  Lane-grid (Compak) tabs have three columns per lane: time, shooter number, name. A name that is only a
  number is an empty slot; `TAUKO` with no number is a break; a name ending in U+200B (zero-width space)
  starts as referee. The screen and the printout read these the same way.
  When the layouts are shot twice (e.g. 100 targets on two stands), the later round continues in the same
  lane columns below a row with `RATOJEN VAIHTO` (no number) in the name column, and the lane header names
  both layouts (`RATA1 / RATA3`). `TAUKO` and `RATOJEN VAIHTO` rows keep their time in the time column.

**Read by position** (fragile, keep stable):
- The UI's `KISANSPEKSIT` station-table fallback (columns J, K, L) when no header is found. Sheets made
  before 2026-10-13 have the header `Layout` / `Max`, which the UI does not match, so for them the UI reads
  J, K, L: keep their station table there. The master template now has `Asema` / `Maks` / `Toiseksi paras`
  in F2:H2 (data F3:I28), which both the UI and ScoringLib match, so new sheets don't depend on the fallback.
- ScoringLib's `KISANSPEKSIT` fallback cells (see "Keys ScoringLib reads"), used when a key's text is missing.
- Competition registry: A id, B name, C start date, D end date, E sheet id (a bare id: the UI passes it to the API unchanged and the API allowlist only accepts ids), F team competition flag,
  G hidden flag (flags: `1`/`true`/`yes`/`on`/`x` = yes, `0`/`false`/`no`/`off` = no), H type (`RANKING` = season ranking,
  `TESTI` = permanent test competition, any other value is ignored),
  J discipline (optional: `COMPAK`, `SPORTING`, `FITASC`, `ESP`, `TRAP`, `SKEET`, or `MUU` = not shown; ScoringLib writes the new
  competition form's type, so a Trap competition has `TRAP` here while its `KILPAILUTYYPPI` is `COMPAK`; shown
  as Laji on the Info page; any other text is shown as it is), K organiser (optional, shown as Järjestäjä on the Info page when
  the sheet has no `Järjestävät seurat:`). ScoringLib fills J and K for a new competition. The API reads A:K.
  I place (optional): a place name in Finland (`Oulainen`, looked up by the Finnish Meteorological Institute) or
  coordinates with decimals (`64.27, 24.81` or `64,27 24,81`). With a place, upcoming and running competitions show a
  weather forecast from the Finnish Meteorological Institute for one day (the start day of an upcoming competition, the next competition day of a
  running one) when it is within the next 10 days; empty means no forecast. Row 1 is a header if B contains "nimi" or A contains "id".

## Permanent test competitions

A registry row with `TESTI` in column H is a test competition that never ends. The UI and the API treat it as being
on its competition day whatever its C and D dates are: the timetable (all of its days), results and status follow its
`KISANSPEKSIT` (`KILPAILUNSTATUS`, timetable visibility), and `api/kisa.js` caches it like a running competition
(never stored as finished). Without `KILPAILUNSTATUS` it shows as "Tulossa" with its registrations; with `RUNNING`
the results show. The front page lists it first in the current year, before the real competitions, with its own dates. Combine with G to keep
it off the public list (visible with `?preview=1`).

## Season ranking

A registry row with `RANKING` in column H is a season ranking, not a competition. C is the season's start date and
D its end date. The front page orders it by D (competitions by C). The UI reads the tabs `RANKING_<year of C>`, `KISAT`
and, if it exists, `KISANSPEKSIT`. The ranking is "Käynnissä" from C to D without any `KILPAILUNSTATUS` and "Päättynyt"
after D, or earlier when a `KISANSPEKSIT` tab in the ranking sheet has `KILPAILUNSTATUS` = `FINISHED`. Without D it
runs until `FINISHED`. The API caches it by C and D like a competition (without D: running from C on), and serves
`RANKING_vvvv` and `KISAT` only from sheets marked `RANKING` (400 otherwise).

`KISAT` is read by header name: the first row with `Koodi`; `Koodi` is the competition code used as a
`RANKING_vvvv` column header and `Kisa` its name, shown instead of the code.

`RANKING_vvvv` is read by header name, not position:
- Header row: the first row with both `Nimi` and `Sarja`. Columns `Sija`, `Nimi`, `Sarja`, `Seura`, `Yhteensä`,
  `Tuloksia`; the competition columns follow the last of these and end at the first empty header.
- The row above the header: the competition level above each competition column (`SM ★`, `Ranking` ...), and the
  helper headers `tila (auto)` (1 = required results and at least 4 results, 2 = required results, under 4,
  3 = under 2 championship results) and `mukana (auto)`, where one column per competition, in the same order,
  holds `1` when that result counts in the total.
- Category filters combine the `Sarja` values: Seniorit = `Y56`, `Y66`, `Y73`; Juniorit = `Y17`, `Y20`;
  Naiset = `N`; Open = everyone. Places inside a filter follow the sheet's order.

## Competition info (Info page)

The competition view's Info tab (`src/KisaInfo.jsx`, `src/utils/kisaInfo.js`) is the page an upcoming competition opens on
(it is the last tab, where Materiaalit was); running and finished competitions open on results. It shows only
what is filled. All Kisainfo keys are optional, read like the other keys (Avain column, the cell right of the key):

| Shown as | Key | Value | Fallback |
|---|---|---|---|
| Kuvaus | `KUVAUS` | free text, line breaks kept (up to 2000 characters) | none |
| Laji | `LAJI` | `TRAP`, `SKEET`, `MUU` (no discipline shown) or any text; for a discipline shot on the Compak structure, whose `KILPAILUTYYPPI` is `COMPAK` | registry J, then `KILPAILUTYYPPI` (`COMPAK`, `SPORTING`, `FITASC`, `ESP`, shown as Compak Sporting, Sporting, FITASC Sporting, English Sporting) |
| Paikka (with a Google Maps search link) | `KISAPAIKKA` | address or place name | registry I unless it is coordinates |
| Järjestäjä | `Järjestävät seurat:` (Tuomarointi ja korostukset) | club names | registry K |
| Yhteystiedot | `YHTEYSTIETO` | free text; email addresses and phone numbers (`+358…` or `0…`, 7+ digits) become links | none |
| Ilmoittaudu (button, for `SUOMISPORT`) | `ILMOITTAUTUMISLINKKI` | `https` link to the sign-up (Suomisport event) | the first `OHJE:` row linking to suomisport.fi |
| Osallistumismaksu | `OSALLISTUMISMAKSU` | a number (shown as euros) or text | none |
| Ensimmäinen lähtö | `ALOITUS_AIKA` | `09:00:00` or `9:00` | none |
| Sarjat | `ILMOITTAUTUMISEN_SARJAT` | as for the sign-up form | none |
| Kilpailukutsu (button) | `OHJE:` rows | the first row whose title contains "kutsu" | none |

The Info page also lists every `OHJE:` row (it replaces the old Materiaalit tab) and, for an upcoming competition, the
sign-up state from the sign-up keys and the `Ilmoittautuneet` tab and sources (`ILMOITTAUTUMISTAPA`, the deadline, the
limit and waiting places).

## Squad editing (organisers)

`RyhmaJako.jsx` ("Järjestäjälle: muokkaa ryhmiä") lets an organiser move a shooter to a free place, reorder a
squad, or swap two shooters between squads. It does not
go through `api/`: the browser reads and writes the sheet with the organiser's own Google sign-in
(`spreadsheets` scope, `utils/googleKayttaja.js`), so only accounts that can edit the competition sheet can save.
It depends on:

- The named range `OSALLISTUJAT` on the main tab (`OSALLISTUJAT+TULOKSET`), with the header row directly above it.
- Squads and shooter numbers come from the row position in that range: Sporting/ESP `Ryhmä` is
  `ROUNDUP(SEQUENCE()/size)`, `NRO` is `SEQUENCE(COUNTA(C2:C))`, and the Compak timetable refers to main-tab rows.
  The editor takes each shooter's squad from the `Ryhmä` column when the tab has one (Sporting/ESP), otherwise
  squads of `AIKATAULU_RYHMAKOKO` (6 when `6`, otherwise 5).
- Header names: name column containing `NIMI` / `NAME` / `OSALLISTUJA` (as `Distributor.js`), `SARJA`, `SEURA`,
  `NRO`, and station result columns whose header is a number `1`..`N`. The shooter's columns end at the first
  empty header (the `Ohjeita` column after it is not moved).
- A swap moves every entered value (not formulas, not cells filled by array formulas) between the two rows in those
  columns, so check-in, name, class, club and tie-break move with the shooter. Shooters with any station result
  are not moved, and neither are names filled by a formula. A swap is refused when one row has a formula where the
  other has a typed value. Rows are re-read just before writing; if either name has changed, nothing is written.
- Free places use the shuffle's convention: the name cell holds the place's own number (`Distributor.js` skips
  numeric names), so `COUNTA` numbering stays contiguous. Moving a shooter to a free place writes the shooter's
  values there and leaves the old row as a free place (its number as the name, other entered columns cleared).
  Moving to an empty row past the last shooter also writes free-place numbers into the empty rows before it.
  Reordering inside a squad shifts the rows between by one. Formula cells are never written.
- Start times shown per squad are read from the `Aikataulu*` tabs the API already serves: the group timetable
  by squad number (Sporting/ESP), the Compak lane grid by shooter number (earliest time of the squad's places per day).

## `KISANSPEKSIT` settings

Keys are found in the Avain column below the `Selite | Avain` header row (`kisaAsetukset.avainOsumat`); a tab without
that header (older sheets) is searched cell by cell. The value is the cell right of the key only, as in ScoringLib:
an empty value is empty, never the help text further right.
Keys and values are matched case-insensitively with Ä/Ö/Å read as A/O/A and spaces and underscores
ignored, so `Aikataulu näkyvyys` matches `AIKATAULU_NAKYVYYS`. Each setting has one key and a fixed set
of values, the forms the competition sheets use (see `src/utils/kisaAsetukset.js` and `src/utils/kisaStatus.js`).
Any other key or value is ignored and the default applies.

### Sections

The master template groups the keys into four levels (band rows `N · name` in the Selite column, ScoringLib's
`KilpailuPohja.SPEKSIT_OSIOT` `taso`), most with sub-sections. Levels 3 and 4 are collapsed row groups; the Sheets API
still serves collapsed rows, so nothing changes for the UI. Levels, sections and colours are never read, only the keys (plus
the old fallback cells noted below, such as B20 and J:L), so the order is for people. Old sheets keep the older section names.
"UI" = ScoringUI reads it, "Lib" = only ScoringLib does; details in the tables below and in the feature sections.

| Level · section | Keys | Read by |
|---|---|---|
| 1 · Kisainfo | `Järjestävät seurat:`, `ALOITUS_AIKA`, `KUVAUS`, `LAJI`, `KISAPAIKKA`, `YHTEYSTIETO` | Info page keys UI; `Järjestävät seurat:` UI (Info page organiser) and Lib or sheet formulas; `ALOITUS_AIKA` UI (Info page, sign-up deadline) and Lib; ScoringLib fills `LAJI` at creation for Trap / Skeet / Muu |
| 1 · Ilmoittautuminen ja saapuminen | `ILMOITTAUTUMISTAPA`, `ILMOITTAUTUMISLINKKI` (Info page), `ILMOITTAUTUMINEN_PAATTYY`, `ILMOITTAUTUMISEN_SARJAT`, `ILMOITTAUTUMISEN_MAKSIMI`, `ILMOITTAUTUMISEN_VARASIJAT`; `MAKSU_KISAPAIKALLA`, `OSALLISTUMISMAKSU` | sign-up keys and `OSALLISTUMISMAKSU` (Info page) UI and Lib, `MAKSU_KISAPAIKALLA` Lib |
| 2 · Kisan aikana | `KILPAILUNSTATUS`, `AIKATAULU_NAKYVYYS`, `LOGOT_NAKYVYYS`, `MOBIILI_TULOKSET` | UI (`MOBIILI_TULOKSET` UI and Lib) |
| 3 · Aikataulu ja ryhmät | `AMPUJAN_AIKA`, `LAYOUT/PÄIVÄ`, `AIKATAULURYHMAKOKO`, `RYHMAVALI`, `ISTUNTOTAUKO`, `ALOITUSTAPA`, `RATOJA_RINNAKKAIN` | `LAYOUT/PÄIVÄ`, `AIKATAULURYHMAKOKO`, `RATOJA_RINNAKKAIN` UI, all Lib |
| 3 · Radat ja ohjelmat (Radat ja asemat, Radat) | `RATAn_NIMI`, `RATAn_OHJELMA`, the station table beside them (columns F:I, rows 3–28, always visible) | UI and Lib |
| 3 · Tuomarointi ja korostukset | `Ei tuomaroivat:`, `Bib tuomaroivat`, `Korostukset päällä`, `Syötössä korostukset`, `Isäntäseura` | `Ei tuomaroivat:` UI (squad editor), all Lib or sheet formulas |
| 3 · Mobiilikirjaus ja tuloskortit | `TOIMINTAHAIRIOT`, `Tyhjän ruudun symboli` | `TOIMINTAHAIRIOT` UI, the symbol Lib |
| 3 · Tulokset ja palkintojako | `RATKO_PALKINTO_SIJA`, `OPEN_SARJA`, `HIGH_GUN`, `HIGH_GUN_POIS_SARJOISTA` | UI and Lib (`RATKO_PALKINTO_SIJA` UI only) |
| 3 · Tuonnit | `Vain päivätulokset` | Lib |
| 4 · Järjestelmä (Kilpailun rakenne) | `KILPAILUTYYPPI`, `OSALLISTUJAT`, `LAYOUT/KISA`, `Asemien määrä`, `Päivätuloksia kpl`, `AIKATAULU_MALLI`, `ALKUPAIVA`, `MOBIILI_NOLLATTU`, `POISTETUT_KIEKOT` | `LAYOUT/KISA`, `AIKATAULU_MALLI` UI and Lib, `KILPAILUTYYPPI` UI (Info page), Lib and the squad phone (default `TOIMINTAHAIRIOT`), `MOBIILI_NOLLATTU` written by Lib and read by UI, `POISTETUT_KIEKOT` UI and Lib, others Lib |
| Logot ja ohjeet | `LOGO:` / `OHJE:` rows, always last | UI (`OHJE:` on the Info page) |

Because keys are read only from the Avain column, a Selite or help text equal to a key (the master had "Ilmoittautumistapa"
left of `ILMOITTAUTUMISTAPA`) is never taken for the key, in the UI (`avainOsumat`: `speksiArvo`, `haeAsetusSpekseista`,
`Ei tuomaroivat:`, the tie-break places) or in ScoringLib's `Speksit.etsi`. Keep each Selite different from its key all the same.

### UI settings

| Setting | Key | Values | Default |
|---|---|---|---|
| Competition status | `KILPAILUNSTATUS` | `FINISHED`, `RUNNING`, `PAUSED`, `UPCOMING` | from the dates in the registry |
| Timetable visibility | `AIKATAULU_NAKYVYYS` | `TRUE` (shown until the competition ends), `AFTER_START` (shown once results are), `FALSE` (hidden) | as `TRUE` |
| Timetable model | `AIKATAULU_MALLI` | `GROUPS`, `INLINE` | `INLINE` (but a group size forces `GROUPS`) |
| Timetable grouping | `AIKATAULU_RYHMAKOKO` | `5`, `6`, `INLINE` | `INLINE` |
| Sponsor logos | `LOGOT_NAKYVYYS` | `TRUE`, `FALSE` | shown |
| Tie-break prize places | `RATKO_PALKINTO_SIJA` | number | 3 |
| Classes that don't referee (highlighted in the squad editor) | `Ei tuomaroivat:` | comma-separated classes in the cell right of the key (B20 when the key is missing), matched exactly to `SARJA`, as ScoringLib's shuffle | none |
| All-shooters category | `OPEN_SARJA` | `Y` (shown as Y, everyone; Finnish rules), `OPEN` or `Y (OPEN)` (shown as Y (OPEN), open to foreign shooters), `EI` or `FALSE` (no all-shooters category, only the classes; a `Y` class is then shown like any other) | none if every `Tulokset Y` category is a class: a letter A–F alone or followed by a non-letter (`A`, `A (Y)`, `B Y56`, `D-metsästäjä`), ignoring manual High Gun categories (`HG`, `1HG`); otherwise `Y` |
| High Gun prize places | `HIGH_GUN` | whole number; the best overall scores up to this place (ties included) get a High Gun list on screen and in the printout | 0 (no High Gun) |
| Sign-up form | `ILMOITTAUTUMISTAPA` (not `ILMOITTAUTUMINEN`, which is the section heading) | `LOMAKE` (ScoringUI shows the sign-up form, see "Sign-ups"); `PAIKAN PÄÄLLÄ` (case, Ä/Ö, spaces and `_` ignored: sign-up at the range before the competition; the Info page says so and shows no sign-up button or link); `SUOMISPORT` or anything else: no form | no form |
| Sign-up deadline | `ILMOITTAUTUMINEN_PAATTYY` | `p.k.vvvv` (open to the end of that day) or `p.k.vvvv hh:mm`, Helsinki time; `00:00` also means the end of that day (the master's cell is a date picker formatted `d.m.yyyy hh:mm`); never later than the competition start: the first day at `ALOITUS_AIKA`, or 10:00 without it (a later value is taken as a mistake) | the start of the first competition day (registry column C) |
| Sign-up classes | `ILMOITTAUTUMISEN_SARJAT` | classes separated by commas or semicolons, shown as a dropdown | free text |
| Sign-up limit | `ILMOITTAUTUMISEN_MAKSIMI` | whole number of shooters; when reached, the form takes waiting-list sign-ups | no limit (empty, 0 or not a number) |
| Waiting places | `ILMOITTAUTUMISEN_VARASIJAT` | whole number of waiting-list places after the limit; then the form closes as full | 0 |
| High Gun winners leave their category | `HIGH_GUN_POIS_SARJOISTA` | `TRUE`; `FALSE`, `EPÄTOSI`, `0` or `EI` turn it off (category lists are ranked without the High Gun winners, so the next shooter moves up; the all-shooters list is unchanged) | `TRUE` |

Sponsor logos are `LOGO:<name>` rows: the image link right of the key, then optionally the sponsor's web page.
The image is loaded through `api/logoProxy.js`, which by default fetches only Drive links (`drive.google.com/thumbnail?id=…`,
`drive.google.com/uc?id=…` and the `lh3`–`lh6.googleusercontent.com`, `drive.usercontent.google.com` and `*.fife.usercontent.google.com` hosts they redirect to).
A logo on any other host is not shown unless Vercel has `LOGO_PROXY_HOST_POLICY=public`.

### Keys ScoringLib reads

ScoringLib (`Speksit.js`) finds these keys the same way (Avain column, or anywhere on a tab without the header). Matching differs from the UI's in three ways:
only Ä/Å/Ö are folded (to A/A/O) and every other non-letter, non-digit is dropped; the first copy of a key wins;
and the value is only the cell right of the key, never a cell further right. When a key is missing, the library
uses the fallback cell. Renaming a key therefore makes the library read the fallback cell, except:
- a missing `RATAn_NIMI` continues the column of the nearest `RATAn_NIMI` key found (H3:H10 only if there are none);
- the timetable writes the resolved addresses of `Korostukset päällä`, `Ei tuomaroivat:`, `Isäntäseura` and
  `Järjestävät seurat:` into `INDIRECT` formulas when it is built, so moving those keys needs the timetable rebuilt.

| Key | Used for | Fallback |
|---|---|---|
| `OSALLISTUJAT` | participant count estimate | B2 |
| `LAYOUT/KISA` | result columns (stations / layouts) | F3 |
| `ALOITUS_AIKA` | timetable start time | F4 |
| `AMPUJAN_AIKA` | timetable interval | F5 |
| `LAYOUT/PÄIVÄ` | layouts per day | F6 |
| `Päivätuloksia kpl` | daily result columns | F7 |
| `Vain päivätulokset` | Kiti daily-only | F13 |
| `Bib tuomaroivat` | bib red bar | B18 |
| `Korostukset päällä` | highlights toggle | B19 |
| `Ei tuomaroivat:` | referee categories | B20 |
| `Isäntäseura` | host club toggle | B23 |
| `Järjestävät seurat:` | host clubs | B24 |
| `RATA1_NIMI`..`RATA8_NIMI` | layout names | H3:H10 |
| Station table headers: an id header exactly `LAYOUT` / `ASEMA` / `RATA` / `LANE` / `STATION` with a max header exactly `MAX` / `MAKS` / `MAARA` / `COUNT` right next to it (the UI matches differently, see above) | station table below: id, max, second best, interval | J3:M28 |

Keys ScoringLib reads with no fallback cell (the feature that needs them is skipped or stops with an error
when they are missing): `AIKATAULU_MALLI`, `AIKATAULURYHMAKOKO`, `Asemien määrä`, `Tyhjän ruudun symboli`.
The group timetable (menu "Luo aikataulu", Sporting / FITASC / ESP only; on a
Compak sheet it stops and points to the Compak menus) also read, with no fallback cell:
- `KILPAILUTYYPPI`: `SPORTING`, `FITASC` or `ESP` (`COMPAK` stops the menu as above). Missing or unknown, the type is
  guessed from `AIKATAULU_MALLI` and stations per layout (1 = FITASC, 6 = ESP, otherwise Sporting) and the finished message says so.
- `ALKUPAIVA`: first competition day, a date cell, `YYYY-MM-DD` or `D.M.YYYY`, for the day names; otherwise Lauantai / Sunnuntai.
- `RYHMAVALI`: minutes between group starts; missing, empty or 0 gives the type's 15.
- `ISTUNTOTAUKO`: minutes between sessions; 0 is allowed, missing or empty gives 60.
`ALOITUS_AIKA` and `LAYOUT/PÄIVÄ` are read as in the table above (fallback F4 / F6). ScoringLib writes `KILPAILUTYYPPI` and
`ALKUPAIVA` on every new competition and `RYHMAVALI` / `ISTUNTOTAUKO` only on group-timetable types. The UI reads none of these four.
Check-in (`Saapuminen.js`, menu 🧾 Saapuminen kisapaikalle) reads, with no fallback cell: `MAKSU_KISAPAIKALLA`
(`ENNAKKO` default, also when missing: entries on `Suomisport Import` without "Tarkista maksu" are prepaid; `KAIKKI`:
everyone pays at the range) and `OSALLISTUMISMAKSU` (number, the amount suggested). ScoringLib copies get `ENNAKKO` and
an empty fee. The UI reads neither. Check-in writes the tab `SAAPUMISET` (name, arrival time, payment type and amount,
who checked in): payment data, so it must never be added to the API's served tabs. It also writes the main tab's
status column (`Ilmoittautunut`, or `MAKSU` in older local sheets), which the UI doesn't read.
`OPEN_SARJA` (prize list, `PrizeModule.js`) has no fallback cell either: without it the library makes the same
guess as the UI from the categories of `Tulokset Y`. Keep its value in the cell right next to the key, since
the library reads only that cell.

## Mobile score entry (`api/kirjaus.js`)

One of ScoringUI's two write paths (the other is squad editing with the organiser's own Google sign-in). It uses a second service account (`KIRJURI_CLIENT_EMAIL`,
`KIRJURI_PRIVATE_KEY`, scope `spreadsheets`) that is Editor only on the competitions that use mobile entry; a sheet
not shared with it answers "Mobiilikirjaus ei ole käytössä". Optional extra writer accounts (`KIRJURI_CLIENT_EMAIL_2` /
`KIRJURI_PRIVATE_KEY_2` up to `_4`) share Google's per-account quota: each lane and squad always uses one of them
(`api/_lib/kirjuriTilit.js`), a sheet not yet shared with that account is written with the first one, and a full quota (429)
is tried once on another account (Google also caps each Cloud project at 300 a minute, so extra writers belong in their own
projects). ScoringLib's `KIRJURI_PALVELUTILI` lists the same accounts and shares the sheet with all. Access is a layout code (Compak) or a squad code
(Sporting / FITASC / ESP, below) signed with `KIRJAUS_SALAISUUS` (ScoringLib makes the same codes). Design: `design/mobile-score-entry.md` in the project files.

Reads (with the writer account):
- `Aikataulu`, `Aikataulu La`, `Aikataulu Su` lane grids, as above. The lane header may sit above the time or the
  name column. With more than one timetable tab, `LAYOUT/PÄIVÄ` picks the tab for result column N (columns 1..n on
  the first tab in the order above, n+1.. on the next). On that tab the lane is the one whose header names `RATA N`
  (in `RATA1 / RATA3` the part after the `RATOJEN VAIHTO` row), otherwise the tab's ((N - 1) mod n) + 1th lane.
  The layout's queue is its own starters, then the previous lane's starters, and so on.
  A `TAUKO` row in the lane (empty number) marks a break before the next shooter: the device empties the line first.
- `OSALLISTUJAT+TULOKSET` (display values, header on row 1, columns A:J): `NRO` and `NIMI` by header (fallback columns A
  and C). Late entries: a shooter whose number is above the highest number in the timetables, with a real name (not empty,
  not its own number), joins the end of every Compak layout's queue in number order, so a late entry needs only a main-tab
  row. Lower numbers missing from the timetable (cancelled shooters) don't come back. A row whose status column
  (`Ilmoittautunut`, else `MAKSU`, as ScoringLib's check-in writes it) is `PERUTTU` is left out of the queue, a timetable
  shooter as well as a late entry, so a cancellation needs no `Aikataulu` edit. The device re-reads the layout every 2 minutes while shown and when it
  comes back to the screen after a minute. Columns past the tab's width are not requested. Radat live, which doesn't read the
  main tab, adds such a shooter from the layout's card once it has marks.
- `KISANSPEKSIT` keys `RATAn_NIMI` (layout name shown on the device), `LAYOUT/PÄIVÄ` and the optional
  `RATAn_OHJELMA`: the layout's program, the same on every stand: `SSSD`, `SDD` or `SSSSS` (`S` single, `D` double,
  singles first, 5 targets per stand). Without it the program is set on the device.

The device runs the Compak inline line: shooters enter stand 1 in queue order, the shooters on the line shoot one
single or double each in stand order 1 → 5 until each has shot the 5 targets of their stand, then everyone moves one
stand on. The card format does not depend on this; marks are still written per target.

Writes (created on the first save or change of device if missing):
- `MOBIILI Rata N` (N = result column `1`..`N` of `OSALLISTUJAT+TULOKSET`): header row
  `NRO, NIMI, TULOS, PÄIVITETTY, LAITE, VERSIO, 1..25, TAPAHTUMAT`; the shooter with number n is on row n + 1. Marks `X` hit,
  `O` miss, empty not shot; `TULOS` counts the `X`s; `NIMI` is the name the device showed. `TAPAHTUMAT` is
  described under "Malfunctions and warnings"; a tab made before it is widened on the next save. A save with a version not
  newer than `VERSIO` writes nothing. The card row and its log row are written in one request.
- `MOBIILI_LOKI`: one appended row per accepted save: `AIKA, RATA, NRO, LAITE, VERSIO, ENNEN, JÄLKEEN, HUOM`.
  `HUOM` on a save is empty or holds the direct result notes (`MOBIILI_TULOKSET` below). A change of device adds a row with `RATA OTETTU: …` or `RATA LUOVUTETTU …` (no shooter).
  A replaced device (e.g. its battery died and the layout was taken with a PIN) never writes card rows: its marks on
  targets still empty on the tab are handed to the holder in `MOBIILI_LAITTEET` `TÄYDENNYKSET` (log `KORVATTU LAITE:
  VÄLITETTY RADAN LAITTEELLE`), and the holder fills its own empty targets with them and saves as usual. Targets where it
  differs from the tab are logged as `N ERI MERKINTÄÄ, TAULUKON MERKINTÄ JÄI` for the office; `JÄLKEEN` is the replaced
  device's card. A log made before `HUOM` existed (7 columns) is widened on the next
  change of device or save.
- `MOBIILI_LAITTEET`: the device holding each layout, so one device writes a layout at a time. Header
  `RATA, SUKUPOLVI, LAITE, LAITTEEN NIMI, OTETTU, TAPA, PIN-VIRHEET, LINJA, LINJA PÄIVITETTY, TÄYDENNYKSET, PAPERILLA`;
  layout N is on row N + 1 (a tab made before `TÄYDENNYKSET` or `PAPERILLA` is widened on the next change of device or
  save, and read only as wide as it is). Columns are written by position (`PAPERILLA` is column K).
  `SUKUPOLVI` grows on every change of device; a device's key is valid only for its own generation, so a replaced device
  can no longer write. `LAITE` empty = free: the next device takes the layout without a PIN. A taken layout changes
  device with the old device's key (its menu: release, or a QR transfer) or the takeover PIN, an HMAC of
  `pin|sheetId|N|SUKUPOLVI` (ScoringLib shows it in 📱 Mobiilikirjaus › Laitteen vaihto: PIN-koodit). Ten wrong PINs lock
  the takeover until ScoringLib shows the PINs again (it writes `PIN-VIRHEET` = 0). `LINJA` is the device's line state as
  JSON (shooters added or skipped on the device, breaks, retired shooters, the device's program), so the next device
  carries on the same line. `LINJA` `paperiValmiit` lists shooters who finished the layout on a paper card (their result
  is on the main tab while the mobile card is incomplete): the line skips them like retired shooters. `TÄYDENNYKSET` is
  JSON `{ "<NRO>": "<25 marks X/O/->" }` from replaced devices, written only by them.
- `PAPERILLA` (both `MOBIILI_LAITTEET` and `MOBIILI_RYHMAT`): the time the layout or squad switched to paper cards
  (`9.11.2026 klo 10.05.07`), empty = mobile entry. Written by the holder (device menu ☰ › Siirry paperikortteihin,
  `POST ?toiminto=paperi` with `paalle`, log `RATA JATKUU PAPERILLA (…)` / `RATA JATKUU MOBIILINA (…)`) or by the office
  (ScoringLib 📱 Mobiilikirjaus › Rata tai ryhmä jatkuu paperilla, log device `KILPAILUTOIMISTO`). A change of device keeps it. While it is set
  the device stops entry and lists its unfinished cards to copy onto paper; it still sends unsent marks. The holder's
  "Jatka mobiilikirjausta" or the office menu empties it (ScoringLib re-reads the cell before writing). `avaa` and `tallenna` return it as `paperilla`.
- Paper results on opening a layout: when the layout has `PAPERILLA` or `LINJA` `paperiValmiit`, or the device asks with
  header `X-Kirjaus-Paperi: 1` (it returned from paper in the last 2 hours, then re-opens every 3 min, or took the layout
  with a PIN), `avaa` also reads the main tab as cells (`spreadsheets.get`, as for `SUORAAN` below) and returns
  `paperiTulokset` `{ "<NRO>": "<value>" }`: a typed value (not a formula, not an array-formula column) in result column N
  for a shooter whose `MOBIILI Rata N` card is not complete and whose card `NIMI` (if any) shares a word with the main
  tab's `NIMI`. The device puts these in `LINJA` `paperiValmiit`. `null` = not read (or the read failed): the device
  keeps the list it has.

### Squad phone (Sporting / FITASC / ESP)

A squad code (payload `r` = squad number instead of `c`; ScoringLib lists them as QR codes and links in
📱 Mobiilikirjaus › Näytä ryhmäkoodit) opens the squad's card on one phone. Reads (writer account):
- `OSALLISTUJAT+TULOKSET` (display values, header on row 1): `NRO`, `NIMI` and `RYHMÄ` by header (fallback columns A
  and C). A row's squad is the first whole number in its `RYHMÄ` cell ("Ryhmä 3", "3,00" and 3 all give 3), otherwise NRO / `AIKATAULURYHMAKOKO` rounded up (6 without the key).
  A row whose status column (`Ilmoittautunut`, else `MAKSU`) is `PERUTTU` is left out of its squad on the phone; a card
  already saved for that shooter is still accepted. The phone re-reads its squads every 2 minutes while shown.
  A name equal to its own number is an empty seat. Same rule as ScoringLib's card printing (`ScoreCardFill.readSquads`).
- `KISANSPEKSIT`: `RATAn_NIMI` (layouts in order, the n of the nth named layout; old place H3:H10), `LAYOUT/KISA`, the
  station table (id header `LAYOUT` / `ASEMA` / `RATA` / `LANE` / `STATION` with `MAX` / `MAKS` / `MAARA` / `COUNT` right next
  to it, 26 rows below; fallback J3:K28) and `AIKATAULURYHMAKOKO`. The `LAYOUT/KISA` stations are split evenly over the
  layouts in order, as ScoringLib's `readLayouts`; station k overall is result column k on the main tab.
  `RATAn_OHJELMA` on a one-station layout (FITASC): the pegs, comma separated, each `aS+bD` (`4S+2D, 4S+1D, 5S+1D`; a
  double is 2 targets). Used only when the targets add up to the layout's; the phone then shows the pegs as stands
  (singles first, then doubles with the order moved one place). Cards are still stored per sheet station.
- Compak by squads (`KILPAILUTYYPPI` = `COMPAK` with `AIKATAULU_MALLI` = `GROUPS`, ScoringLib's Luo aikataulu makes the
  group timetable): each 25-target layout is shot as 5 stands of 5 targets in squad rotation. `RATAn_OHJELMA` is the
  Compak program (`SSSD`, `SDD`, `SSSSS`; missing or unknown = `SSSD`, and the phone says so). In round r the p-th
  shooter (squad order, the first moving one place per layout round) is on place (p + r) mod max(5, shooters); places
  0–4 are stands 1–5, a 6th shooter waits behind stand 1. By default (the rule book) there are always at least 6 places,
  so in a smaller squad the shooter leaving stand 5 waits a round before stand 1 (needed with acoustic release); a squad
  under 6 can choose on the phone, before its first target on the layout, to go straight from stand 5 to stand 1
  (m = max(5, shooters)). The choice is kept on the phone per squad, not in the sheet. Each round the line shoots one series at a time, stands 1 → 5,
  and the phone confirms each stand by itself when the round is complete, with no approval step (`KUITATUT` holds stand ids 1–5). The card is `MOBIILI Layout N` with
  the layout's one result column; a direct result (`SUORAAN`) needs the whole card confirmed (`HYVÄKSYTTY`).
  The phone belongs to the layout, not the squad: ScoringLib's layout code for such a sheet carries `g: 1`, and the
  phone scores the layout's squads one after another in timetable order (each squad's own round on the layout gives its
  starting order), then moves on to the next free layout on the same range (one range shot as several layouts in a row
  needs one phone). The range follows ScoringLib's Luo aikataulu: `LAYOUT/PÄIVÄ` k (1 ≤ k < layouts) splits the layouts
  over two days, and `RATOJA_RINNAKKAIN` m runs a day's layouts in batches of m, so the day's p-th layout (from 0) is on
  range p mod m (empty or 0: every layout of the day on its own range). ScoringLib shows one layout code per range.
  The holder is the layout's row in `MOBIILI_LAITTEET` (same PIN and paper column as a Compak line device, `TÄYDENNYKSET`
  keyed `"<layout>:<NRO>"`, no `MOBIILI Rata N` tab); its saves accept any main-tab shooter with a squad on its own
  layout only (`EI RYHMÄÄ PÄÄSIVULLA` otherwise), with the shooter's squad in `RYHMÄ`. No `MOBIILI_RYHMAT` rows. The
  public "Radat live" tab shows such a sheet by layout (see "Public live view"); station targets come from `MOBIILI Layout N`.
- `Aikataulu*` (every tab whose name starts with `Aikataulu`, in tab order): the group timetable's header row with
  `Start` and layout names, then time rows with `Ryhmä N` cells, gives each layout's round and start time for the squad.
  The squad is the first number in the cell. With ScoringLib's `ALOITUSTAPA` = `ASEMILTA` (squads start on every stand)
  the cell is `Ryhmä N · asema S`: S is the starting stand's id (station table id, FITASC peg number). The phone opens on
  it, the stand order wraps from it and the first shooter moves one place per stand counted from it.

Writes (created on the first save if missing):
- `MOBIILI Layout N` (N = layout 1..): header `NRO, NIMI, TULOS, PÄIVITETTY, LAITE, VERSIO, RYHMÄ, HYVÄKSYTTY`, then
  `ASEMA <k>` per station (hits on station k, k = result column), the targets `<k>/<1..max>` station by station,
  `KUITATUT`, and last `TAPAHTUMAT` (see "Malfunctions and warnings"). `KUITATUT` is the stands the shooter has confirmed on the phone, comma separated (phone stand ids: station table
  ids, FITASC pegs 1..n). Shooter n on row n + 1; `NIMI` from the main tab; `HYVÄKSYTTY` is the time the shooter
  confirmed the last stand, i.e. the whole card (empty again after any change; a change on a stand also removes that
  stand from `KUITATUT`). Rows written before `KUITATUT` existed read as no stand confirmations. Only the squad's own shooters are written; other cards are refused and logged
  (`EI RYHMÄSSÄ …`). A tab narrower than the layout's targets is widened.
- `MOBIILI_LOKI`: as above, `RATA` = `Layout N`, `HUOM` = `RYHMÄ <n>` (and `HYVÄKSYTTY`).
- `MOBIILI_RYHMAT`: the phone holding each squad, header `RYHMÄ` then the same columns as `MOBIILI_LAITTEET` (squad n on
  row n + 1). Another phone takes a held squad only after the holder releases it or with the squad's office PIN
  (ScoringLib's Laitteen vaihto: PIN-koodit lists held squads; the PIN is `vaihtoPin` with `r<squad>` in place of the
  layout, and `PIN-VIRHEET` counts wrong PINs as for layouts). `TÄYDENNYKSET` keys are `"<layout>:<NRO>"`, marks as long as the layout.

### Malfunctions and warnings

The Compak device and the squad phone record gun or cartridge malfunctions (toimintahäiriö) and referee warnings on
the card. Each belongs to a target of the card (the device shows it as a shaded corner of that target).

- `TAPAHTUMAT`: `; `-separated entries `<type><target>[ <reason>]`, targets 1-based in card order (Compak 1..25,
  squad card the layout's targets in station order): `H` malfunction (the target is shot again, no mark), `N` malfunction
  over the limit (the target is marked `O`), `V` warning. Example `H5; N12; V12 Ase auki; V20 Myöhästyi`. The reason has
  no `;`; at most 40 entries.
- Events never change `TULOS`, `ASEMA <k>` or the result written to or imported into the main tab: those are the hits.
  A malfunction over the limit, or a warning the referee scores as lost, is an `O` mark on the target.
- `KISANSPEKSIT` key `TOIMINTAHAIRIOT` (section "Mobiilikirjaus ja tuloskortit", one digit 0..9): malfunctions
  allowed per card, i.e. per 25-target Compak round or per squad layout card, except for `KILPAILUTYYPPI` `ESP`
  (English Sporting), where the limit is per stand. Without the key: 1 for `COMPAK` and `FITASC` (FITASC rules: one per
  25-target layout; the Compak device reads it as `COMPAK`) and 2 otherwise (ESP: 2 per stand). The device asks before
  the next one is scored lost (`N`).
- `KISANSPEKSIT` key `POISTETUT_KIEKOT` (section "4 · Järjestelmä", text): targets removed from every card,
  e.g. when a trap breaks or a target's trajectory changes too much. Comma separated `<result column>/<target>`
  (`3/12, 3/13, 7/4`): on a Compak sheet the result column is the layout (`MOBIILI Rata N`, targets 1..25; by squads
  `MOBIILI Layout N`), on a squad card station k (`MOBIILI Layout N` header `k/<target>`). Unknown parts are ignored, and
  so is a cell Sheets turned into a date (ScoringLib writes it as text). A removed target is `O` on every started card
  (one with any `X` or `O`): ScoringLib's 📱 Mobiilikirjaus › Poista kiekko kaikilta writes the key, rewrites the cards
  already marked (new `VERSIO`, `TULOS` and `ASEMA <k>`, `MOBIILI_LOKI` row with `HUOM` `KIEKKO POISTETTU …`) and offers to
  correct the main-tab results that came from them; Palauta poistettu kiekko undoes it from the log. The device and the
  squad phone get the list on opening (`poistetut`: card indexes; squad phone: each layout's `poistetut`) and in every
  save response, skip removed targets, and mark them `O` when they change a card. Every save also writes them as `O`
  (log `HUOM` `POISTETUT KIEKOT NOLLATTU`) and returns such a card in `uudemmat` with the same version, so an older app
  follows the sheet. When a target is restored, the device reopens the layout to get the restored cards.
- Warnings: the first is only recorded. From the second warning on the same card the device asks whether to mark the
  target `O` (the usual ruling); undo removes the warning and the mark together. A changed mark on a squad card clears
  that station's confirmation as any correction does; a warning or malfunction alone does not.
- `MOBIILI_LOKI` `HUOM` gets `TAPAHTUMAT: <list>` (or `TAPAHTUMAT POISTETTU`) when they change.
- A save without the `tapahtumat` field (an app from before this change) keeps the tab's events. A replaced device's
  events are not handed to the holder; when they differ from the tab, `MOBIILI_LOKI` gets
  `TAPAHTUMAT EI TALLENNETTU, TARKISTA: <list>` for the office.
- Not public: the live view and the targets in the results don't serve the column.

### Public live view (`api/kisa.js`)

A running competition's page has a "Radat live" tab when `MOBIILI_LAITTEET` has a layout row: a read-only mirror of the
Compak entry screen per layout without its stand row (the next shooter, the score lines of the cards on the line and
the finished shooters). It reads with the reader account through `api/kisa.js`, so the CDN cache (15 s while running)
keeps Google reads at a few per minute per layout whatever the number of viewers; it is about 15–30 s behind the device.
The signed entry link is never the public link.

Compak by squads (`AIKATAULU_MALLI` = `GROUPS`, `src/LiveLayoutit.jsx`, `src/utils/layoutLive.js`): the tab polls, in one
request, `MOBIILI_LAITTEET` and the `MOBIILI Layout N` of every layout that has a `MOBIILI_LAITTEET` row, plus the layout the
viewer picked (at most 15). By default it follows a layout with a squad shooting, else the one with the latest `PÄIVITETTY`.
Squads come from the cards' `RYHMÄ`. The squad with the latest save is shooting until all its cards are complete or
`HYVÄKSYTTY`, or its incomplete cards were last saved over 3 minutes before its latest complete card (a retired shooter:
the phone keeps retirements to itself). Other squads with marks have finished. Squads without marks are upcoming, in the
layout's timetable order (as on the layout phone); the next one is shown with its time only when the timetable is public.
Finished squads are listed newest first. `PAPERILLA` on the layout's row shows the paper notice.

- The competition page's live request adds `MOBIILI_LAITTEET`; the tab polls `MOBIILI Rata N` + `MOBIILI_LAITTEET`
  every 15 s while visible. Both are served **only with these columns** (by header, others dropped in
  `api/_lib/sheetsData.js` `julkisetSarakkeet`, also in every cache and snapshot): `MOBIILI Rata N`: `NRO`, `NIMI`,
  `TULOS`, `PÄIVITETTY`, `1`..`25`; `MOBIILI_LAITTEET`: `RATA`, `LINJA`, `LINJA PÄIVITETTY`, `PAPERILLA`. Device ids, the holder's
  name, PIN errors and `TÄYDENNYKSET` never leave the API.
- The line is computed as on the device (`src/kirjaus/linja.js`): the queue from the `Aikataulu*` lane grid (as above,
  with `LAYOUT/PÄIVÄ`), the device's `LINJA` (added / skipped shooters, breaks, retired, program), the program from
  `LINJA`, else `RATAn_OHJELMA`, else `SSSD`, and the marks on the cards. The layout name is `RATAn_NIMI`. Shooters in
  `LINJA` `paperiValmiit` are skipped like retired ones and marked "Paperilla".
- A layout with `PAPERILLA` shows "Rata jatkuu paperikorteilla (klo …)" instead of the line and the queue, then the cards
  left unfinished on mobile and the finished cards.
- The device creates the `MOBIILI` tabs during the competition. A requested `MOBIILI` tab missing from an API server's
  cached tab list makes it fetch the list again when the list is over 1 min old (other tabs: 10 min), and the page
  keeps the last value of a tab the response reports missing, so the live tab doesn't come and go.
- Squad cards are not in the live view (their results reach the result columns after every stand); see below.

### Targets in the results (`api/kisa.js`)

On the results page, a station score of a competition with mobile score entry can be tapped to show that station's
targets (hidden by default): from the squad phone's card (Sporting / FITASC / ESP) or from the Compak device's card
(result column N is `MOBIILI Rata N`, shown as five stands of five targets).

- The running competition request adds `MOBIILI_RYHMAT`, served with the `RYHMÄ` column only: a squad row means the
  competition has squad cards. A `MOBIILI_LAITTEET` layout row (already read for the live view) means it has Compak
  cards. A finished competition's request is unchanged (its stored snapshots stay valid); there both kinds of cards are
  read when a shooter's card is opened, and only stations with targets on a card can be tapped.
- When a shooter's card or a station is opened, the page reads `MOBIILI Layout 1`..`MOBIILI Layout 8` and/or
  `MOBIILI Rata 1`..`MOBIILI Rata N` (N = the competition's result columns, at most 24; 12 tabs per request, missing
  tabs are skipped), again at most once a minute. Served columns: `NRO`, `NIMI`, `PÄIVITETTY`, `RYHMÄ`, `HYVÄKSYTTY`,
  `ASEMA <k>` and the targets `<k>/<i>` (`LAITE`, `VERSIO`, `KUITATUT`, `TAPAHTUMAT` are dropped), and for `MOBIILI Rata N` as in the live view.
- `Tulokset Y` has no shooter number, so the card is matched by name (trimmed, spaces collapsed, case and U+200B ignored);
  a name on two card numbers, or twice in `Tulokset Y`, is not shown. Station k is result column k. When the result differs from the card's hits, both
  are shown. An incomplete card with a result says the mobile card is unfinished and shows the result (e.g. from a paper card).

### Reset (`MOBIILI_NOLLATTU`)

`KISANSPEKSIT` key `MOBIILI_NOLLATTU` (section "4 · Järjestelmä"): the time of the office's last reset as
text, written by ScoringLib's 📱 Mobiilikirjaus › Tyhjennä mobiilikirjauksen tiedot, which also empties the data rows of
`MOBIILI Rata N`, `MOBIILI Layout N`, `MOBIILI_LOKI`, `MOBIILI_LAITTEET` and `MOBIILI_RYHMAT` (headers stay).
Every open (`avaa`, layout, squad and layout phone) returns it as `nollattu`. A device that sees a value it hasn't seen
before drops its local cards, line state and holder key for that layout or squad (its tap log stays), and sends the
value it has seen with each save. A save whose value differs from the sheet's (also a device that sends none) gets
409 with `nollattu` and writes nothing, so cards from before the reset never come back, not even as hand-over marks.
Empty or missing key: no check. The value is compared as text, so any change counts as a new reset.

### Results into the result columns (`MOBIILI_TULOKSET`)

`KISANSPEKSIT` key `MOBIILI_TULOKSET`: `TOIMISTO` (default, also when missing) or `SUORAAN`.

- A result is complete when every target of a Compak card (`MOBIILI Rata N`, 25 targets) or of a squad card's station
  (`MOBIILI Layout N`, targets `<k>/<1..>`) is marked. Its place is the main tab row whose `NRO` (by header, fallback
  column A) is the shooter and the first header cell whose text is the result column: N for the Compak layout, k for the
  station.
- `TOIMISTO`: `api/kirjaus.js` writes nothing to the main tab. ScoringLib's 📱 Mobiilikirjaus › Tuo mobiilitulokset
  tuloksiin copies complete results into empty result cells (`MobiiliTulokset.js`, reads the card tabs by header) and
  lists differences, incomplete cards and squad cards without `HYVÄKSYTTY`. An incomplete card whose result cell is filled
  (finished on paper) is listed apart from the incomplete ones, and flagged when the paper value cannot match the mobile
  marks (fewer than its hits, or more than its hits plus its unmarked targets).
- `SUORAAN`: on a save that changes a complete result (it became complete, changed, or stopped being complete),
  `api/kirjaus.js` reads the main tab as cells (`spreadsheets.get`, `userEnteredValue` and `effectiveValue`) and writes
  the result in the same `batchUpdate` as the card. A save that leaves the result as it was reads nothing more; results
  completed before the key was set are imported with ScoringLib. A squad station needs the shooter's confirmation too: its stand id in
  `KUITATUT`, or `HYVÄKSYTTY` (always for FITASC pegs). Rules: an empty cell gets the result; a cell holding the card's
  previous complete result (written by mobile) follows a corrected card, and is emptied when a correction makes the
  station incomplete or unconfirmed; any other value or a formula is never changed, nor is any cell of a result column
  filled by an array formula (a spilled cell, `ARRAYFORMULA` anywhere in the column including the header row, or a formula starting with `{`, `SEQUENCE(`, `FILTER(` …) and the save's `MOBIILI_LOKI` row
  says so in `HUOM` (`TULOS 23 EI KIRJOITETTU: SARAKKEESSA 2 ON 21`). Written results are logged as
  `TULOS 23 SARAKKEESEEN 2`. If the write is refused (protected main tab: Sheets answers 400 or 403), the card
  is saved without the result and the note ends `EPÄONNISTUI (PÄÄSIVU SUOJATTU)`. NRO is matched by the normalised
  header (`Nro.` = `NRO`), and a Compak card's `NIMI` must share a word with the main tab's `NIMI` (numbers can change
  after a reshuffle; ScoringLib's import uses the same rule); a squad station's id is compared as a number when it is one (`1,0` = `1`). A paper result typed between the read and the write can be overwritten;
  the window is under a second.

## Sign-ups (`Ilmoittautuneet`)

The registrations list shows the `Ilmoittautuneet` tab (names on the main tab) and, until it is hidden on the first
competition day at 10:00, every sign-up that is not on the main tab yet. The UI requests the sources with the
competition (`Suomisport Import`, `ILMOITTAUTUMISET`, `Lomakevastaukset 1`, `Form Responses 1`; a missing tab is fine).
`api/kisa.js` serves a source only with the columns whose whole header (a part in parentheses ignored, case ignored) is
one of (`src/utils/ilmoittautumiset.js` `lahdeSarake`): `NIMI` / `NAME` / `KOKONIMI` / `FULL NAME` / `AMPUJA` / `AMPUJAN NIMI` /
`KILPAILIJA` / `KILPAILIJAN NIMI` / `OSALLISTUJA` / `OSALLISTUJAN NIMI`, `SUKUNIMI` / `SURNAME` / `LAST NAME`, `ETUNIMI` /
`ETUNIMET` / `FIRST NAME` (joined as "Sukunimi Etunimi"), `SARJA` / `LUOKKA` / `CLASS` / `KILPAILUSARJA`, `SEURA` / `CLUB` /
`EDUSTAMASI SEURA` / `EDUSTETTAVA SEURA`, `SIIRRETTY` and `VARASIJA`. So `Nimi (sukunimi etunimi)` is served but
`Nimi ja puhelinnumero` is not. Sportti-ID, payment notes, referee cards, e-mail, phone and other answers never leave the
API. The list reads only `Lomakevastaukset 1` / `Form Responses 1`; the form's duplicate check and ScoringLib read every N.
A new `Suomisport Import` or form tab shows within 10 minutes (the API's tab list is not refetched for them).

- A row with a non-empty `SIIRRETTY` cell is not shown from the source: ScoringLib's 🏆 Competition ›
  📝 Ilmoittautuminen › Siirrä ilmoittautuneet pääsivulle copies new sign-ups into free main-tab rows and writes the
  time there, after which the main tab (and so `Ilmoittautuneet`) is the truth.
- A row with a non-empty `VARASIJA` cell is a waiting-list sign-up: the list shows it under "Varasijat" in sheet order, and
  it doesn't count as a participant. ScoringLib doesn't copy it to the main tab; the office empties the cell when the
  shooter gets a place and then runs the copy.
- A name (or last/first name) typed all in capitals or all in lower case is shown with capital initials (`VIRTANEN matti` →
  `Virtanen Matti`); ScoringLib copies it the same way.
- The same shooter in several places is shown once (name compared without case, extra spaces or word order; the main
  tab wins, then the sources in the order above). Rows whose name is only a number are skipped.

### Sign-up form (`api/ilmoittaudu.js`)

With `ILMOITTAUTUMISTAPA` = `LOMAKE` and before the deadline, the registrations tab shows a form (last name, first name,
class, club, e-mail, optional phone and notes, consent to show name/class/club in the list). `POST /api/ilmoittaudu`
appends one row to `ILMOITTAUTUMISET` with the writer account (`KIRJURI_*`, the mobile entry account), creating the tab
with the header `AIKALEIMA, SUKUNIMI, ETUNIMI, NIMI, SARJA, SEURA, SÄHKÖPOSTI, PUHELIN, LISÄTIETOJA, SIIRRETTY, VARASIJA` when
it is missing (tab and header in one request). Columns are written by header, so the office may reorder or add columns. Values are written `RAW`, and
a leading `=`, `+`, `-` or `@` is dropped. The sheet must be shared with the writer account as Editor (ScoringLib
📝 Ilmoittautuminen › Avaa ilmoittautumislomake, owner); otherwise the API answers 403 `eiJaettu` and the form tells the shooter to contact the organiser (never "registration has closed"). The main tab is never written.

Limit (`ILMOITTAUTUMISEN_MAKSIMI`): participants are the main tab's names plus the sources' untransferred sign-ups that
are not on the waiting list. When they reach the limit, or anyone is already waiting, a new sign-up gets
`VARASIJA` = the next waiting number (the largest waiting number + 1, so numbers don't repeat after someone gets a
place; the column is added to an older tab, and any header that reads as `VARASIJA` counts) and the answer gives its
place in the queue. The list orders the waiting list by that number. When the
waiting places (`ILMOITTAUTUMISEN_VARASIJAT`) are taken, the form shows "full" and the API answers 409 `taynna`.
Two sign-ups at the same moment can pass the limit by one.

Abuse protection: a hidden honeypot field (a filled one gets a fake success and nothing is written), at least 4 s
between opening and sending, at most 10 attempts per IP (Cloudflare's `cf-connecting-ip` when present) and 40 saved sign-ups
per competition in 10 minutes per server instance, and a
second sign-up with a name already on the main tab or in any source (also transferred rows) is refused (409).
IP addresses are not stored.

## To do

- Add CSV fixtures exported from the dev sheet under `contract/fixtures/` and use them in tests.
- Confirm the exact header row of `Tulokset Y` against the dev sheet.
