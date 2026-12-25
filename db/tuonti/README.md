# Importing old competitions from Google Sheets

Reads every finished competition in the registry sheet, turns each into one normalized model, loads it into the
Neon database and checks the loaded results against the sheet's own results tab. The sheets are only read, with
the same read-only service account as `api/`. The import is repeatable: running it again replaces the competition's
rows (matched by the sheet id), so a sheet fixed later can be imported again.

## Steps

| Step | Command | Needs |
|---|---|---|
| Read | `node db/tuonti/aja.js lue [--kisa 2025_3,2025_4] [--kaikki]` | `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY` |
| Check | `node db/tuonti/aja.js tarkista [--raportti raportti.md]` | snapshots from Read |
| Load | `node db/tuonti/aja.js lataa` | `DATABASE_URL` |
| All three | `node db/tuonti/aja.js kaikki …` | all of the above |

- `lue` writes one snapshot per competition to `db/tuonti/data/<registry id>.json` (git-ignored). Only the tabs the import
  uses are fetched (`TUOTAVAT_VALILEHDET` in `lue.js`). Of `Suomisport Import` only the name and Sportti-ID columns are kept
  (cut right after the fetch, `rajaaSarakkeet`); the Sportti-ID is attached to the participant by name. `Maksut`,
  form responses, `KITI_*` and `MOBIILI_LOKI` are never read; of `MOBIILI_LAITTEET` / `MOBIILI_RYHMAT` only the public
  columns are kept (no device ids or hand-over marks). Without `--kisa` it takes every registry
  row that is not `TESTI` and whose last day is before today; `--kaikki` adds upcoming ones. A season ranking
  (`RANKING`) snapshot holds only `KISAT`, `TULOKSET`, `RANKING_vvvv` and `KISANSPEKSIT`.
- `tarkista` parses each snapshot (`jasenna.js`) into `<id>.malli.json` and compares it with the results tab
  (`tarkista.js`): each shooter's station sum against the total, scores against the station maximum, and every shooter of
  `Tulokset Y` against the main tab (name, class, total, each station). Only the competitions of the last `lue` (or `--kisa`)
  are checked, even if the folder holds older snapshots.
- `lataa` writes each model into the database in one transaction per competition (`lataa.js`: the `kilpailu` row is
  upserted, so organiser roles and the change log stay and `versio` grows; the imported child rows are replaced; a sheet
  already loaded under another registry id is refused; a competition changed in the database since the import (a result
  whose `muokkaaja` isn't `tuonti`, a mobile entry tab, change log rows) is refused unless `--korvaa` / `"korvaa": true`) and reads it back with `lueKisa` + `laskeTulokset`, the code that builds the
  public `Tulokset Y` from the database. Every shooter's stations and total, and the rank (`sija`) against the sheet's
  own `Tulokset Y`, must match (`vertaaTietokantaan`). Old templates (OMAS, JSF SuperSporting, Jahtiaitta) rank within
  each class there, so the check compares with the class rank when that matches more rows (the report says `sarjasijat`).
- Rank formula: the current template ranks `TULOS + Ratko1/1000 + Ratko2/10⁶` (`RANK`, an empty ratko is 0). Older
  sheets use `COUNTIFS`, where an empty ratko is never compared, so a shooter without one shares the tie's rank. The
  importer infers it from a tie in `Tulokset Y` (`sijakaava`) and stores `SIJAKAAVA = COUNTIFS` in `kilpailu.asetukset`,
  which `laskeTulokset` follows.

Mapping (`riveiksi` in `lataa.js`, schema in `db/migraatiot/001_perusrakenne.sql`): registry A → `kilpailu.id`, E →
`sheet_id`, KISANSPEKSIT keys → `asetukset`; `RATAn_NIMI` → `layout` (Compak / FITASC also get a layout per result
column, its day from the sheet's day columns); stations → `asema`; main-tab rows → `osallistuja` (`TUOMARIKORTTI` →
`tuomari`, a `DNS` / `DNF` cell → `tulostila`, a repeated shooter number is left empty); scores → `tulos`; Sportti-ID →
`henkilo` (shared across competitions); `NEW_Joukkue` → `joukkue` + `joukkue_jasen` (members by name); `FINAALI` →
`finaali_ottelu`; `LOGO:` / `OHJE:` → `materiaali`.

Timetables (`aikataulu.js`) → `aikataulu_rivi`, from the tabs ScoringUI shows (`Aikataulu`, `Aikataulu La`, `Aikataulu Su`):
the Compak lane grid (`RATA N nimi`, time | number | name per lane, `TAUKO`, `RATOJEN VAIHTO` kept as a text row under the
lane's first layout, U+200B = starting referee; day from the tab name) and the squad timetable (`Start | Layout 1 | …` blocks,
side by side or stacked, day from the weekday above the block, `Ryhmä N · asema S`). A shooter's row is linked to the
participant by number. The check rebuilds the tabs from the database (`kisanValilehdet`, as the public API) and parses them
again: every row must match. Mobile tabs (`MOBIILI Rata N`, `MOBIILI Layout N`, `MOBIILI_LAITTEET`, `MOBIILI_RYHMAT`) go to
`kirjaus_valilehti` (tab ids from 1001, clear of the ids 1–5 `kirjausTietokanta.js` gives the tabs it builds) with their public columns only, which is what Radat live and the target view read.
Each station's day comes from the sheet's day columns (LA/SU …)
and goes to `asema.paiva` (migration 002), so day results also work for Sporting / ESP, whose stations have no layout.

Season ranking (`ranking.js`, migration `005_ranking.sql`): the ranking sheet's input tabs become `ranking_kisa` (`KISAT`: code,
name, discipline, level, SM group `K`, targets, place, organiser, date, manual winner score, manual class counts) and
`ranking_tulos` (`TULOKSET`: code, name, class, club, score, sheet row); the three settings beside `KISAT` (mandatory SM
results, other results, tie-break competition) go to `kilpailu.asetukset` as `RANKING_SM_PAKOLLISET`, `RANKING_MUUT` and
`RANKING_RATKAISEVA`. Points, counted results and ranks are computed by `src/tietokanta/ranking.js` (the sheet's
`LASKENTA` formulas), which builds the public `RANKING_vvvv` and `KISAT` tabs. The check builds `RANKING_vvvv` from the
model, and after the load from the database, parses it with ScoringUI's own `parsiRanking` and compares every row with the
sheet's `RANKING_vvvv` in order: rank, class, club, total, number of results, status, each competition's points and
whether it counts. Rows with an unknown code, no score or a repeated score are skipped and listed (the sheet ignores them too). The
ranking's `KISANSPEKSIT` keys (e.g. `KILPAILUNSTATUS`) are kept in `asetukset`, and the import sets `RANKING_LAHDE` =
`TAULUKKO`: the sheet stays the editor and each import replaces the database copy. A season switched to `TIETOKANTA` in the
admin page is edited there and skipped by the import ("ohitettu" in the report) unless `korvaa` is set. A ranking imported
before the source setting existed and then edited in the database (`muokkaaja` isn't `tuonti`, or change log rows) is
refused without `korvaa`. A non-ranking competition with the same id is never turned into a ranking.

Scheduled refresh: `tuonti.yml` runs hourly 7-23 Finnish time (`aja.js kaikki --rankingit`): every registry ranking whose
last day is at most 30 days ago (running and upcoming seasons too) is read and loaded. GitHub runs schedules only from the
default branch, so this starts once the workflow is on `main`; until then the admin page's "Päivitä taulukosta nyt" button
(`paivitaRankingTaulukosta`) does the same import for one season.

The report (`raportti.js`) has registry ids, tab names, counts and sheet row numbers only, never names, because it goes
to the Actions log and to a PR comment. The process exits with 1 when any competition has a difference.

## Running it for real

This repository's cloud sessions cannot reach Neon or the service account key, so the real run is the
**Tuonti** workflow (`.github/workflows/tuonti.yml`). `workflow_dispatch` only appears once the file is on `main`, so on
the `neon` branch (and `claude/**` branches) a push that changes `db/tuonti/ajo.json` starts it:

```json
{ "kisat": ["2025_3"], "lataa": true, "ajo": 2 }
```

`kisat` empty = every finished competition; `lataa: false` = read and check only; `korvaa: true` = also replace
competitions changed in the database. Bump `ajo` to rerun with the same choices. Migrations run only from `neon` (as in
`neon-migraatiot.yml`); from another branch the run checks that the database is up to date and stops otherwise. Repository secrets: `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY` (the reader account) and `NEON_DATABASE_URL`
(direct, non-pooled connection string). The report is the run summary and a comment on the branch's open PR.

## Sheet variants (inventory 2026-12-24, 34 registry rows)

| Variant | Sheets | Main tab | Results tab |
|---|---|---|---|
| Current master (2026 copies) | SM and AM 2026, NoSA, kinkkukisat | `OSALLISTUJAT+TULOKSET`, header on row 1 | `Tulokset Y` |
| 2025 template | Compak SM 2025, ESP SM 2025, Nokia, Laukaa, Jaakko Kolehmainen | `Osallistujat+Tulokset` / `OSALLISTUJAT+TULOKSET`, header on row 1–3, extra columns (shuffle key, `Maksu`) | `Tulokset Y` (copy of `Tulokset Y(OPEN)`) |
| OMAS club sheets 2025–2026 | OMAS ESP, Sportrap, Compak 50k | `OSALLISTUJAT+TULOKSET` empty; data on `OSALLISTUJAT` (header row 1, squad column E) | `Tulokset Y` / `LOPPUTULOKSET` / `TULOKSET`, header on row 2, from column B |
| Knockout final | Jahtiaitta 2025 | `OSALLISTUJAT+TULOKSET`, header on row 3, `Finaali` column | `Tulokset Y` + `FINAALI` tab |

Parsing rules for all of them (`jasenna.js`):
- Header row: the first of the first 8 rows with a name column (`NIMI`) and a station column `1`. Stations are the
  consecutive headers `1`, `2`, … from there, plus named layouts right after them when the total column follows
  (`1 2 3 4 Ou Li Lu Ra TULOS YHT.`). A header-less column between `NIMI` and `SEURA` is the class. A name that is only a number is a free place; a row without a name is skipped
  (the averages row of `Tulokset Y`). A name ending in U+200B is a starting referee (the mark is removed).
- Total: `TULOS YHT.` after the stations, else `TULOS` before them. `Ratko1` / `Ratko2` (or `Ratko`) after the stations.
  A non-numeric cell (`DNS`, `DNF`, `HYL` …) is kept as a status, not a score.
- Main tab: of `OSALLISTUJAT+TULOKSET` and `OSALLISTUJAT` with results, the one with most names on the results tab
  (an old copy left on `OSALLISTUJAT+TULOKSET` loses); if neither has results, the results tab is the source (shooter numbers and squads are then missing).
- `KISANSPEKSIT`: keys from the Avain column (current master) or anywhere on the tab (old sheets), stored with the sheet's
  own spelling; the station table with ScoringUI's own parser (`parseAsemaSpeksitRows`), layout names `RATAn_NIMI`, and
  logos and guides with `src/utils/materials.js` (a logo's link target has no column in the schema and is dropped).
- Squad: the first whole number of the Ryhmä cell (`Ryhmä 3 · asema 2` also gives the starting stand). `PERUTTU` in the
  status column (`Ilmoittautunut`, else `MAKSU`) → `tila = PERUTTU`; nothing else of that column is kept.
- Discipline: `KILPAILUTYYPPI`, else registry column J, else the name (`compak`/`comppi`, `ESP`/`English Sporting`,
  `FITASC`, `sport…` incl. Sportrap). Ruutikarkelot 2025 has none of these and is reported.
- Teams from `NEW_Joukkue`, the knockout final from `FINAALI` (ScoringUI's `parsiFinaalit`), mobile targets from
  `MOBIILI Rata N` / `MOBIILI Layout N` (ScoringUI's `lueMobiiliKortit`), timetables as `aikataulu_rivi` rows.

Not imported: the permanent test competition
(`TESTI`), payment and check-in data, and every other `Suomisport Import` column.
