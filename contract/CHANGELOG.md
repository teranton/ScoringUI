# Sheet layout changelog

## Unreleased

- `KISANSPEKSIT` in four levels (ScoringLib PR 49): 1 Perusasetukset, 2 Kisan aikana, 3 Lisäasetukset, 4 Järjestelmä, each
  with a band row and its own colours; levels 3 and 4 are collapsed row groups. Some keys moved section (`MOBIILI_TULOKSET`
  to Kisan aikana, `ALOITUS_AIKA` to Kisainfo (level 1, with the Info page keys; `ILMOITTAUTUMISLINKKI` in Ilmoittautuminen ja saapuminen; `Järjestävät seurat:` stays in Tuomarointi ja korostukset; `LAJI` in Järjestelmä next to `KILPAILUTYYPPI`), `RATAn_NIMI` and `RATAn_OHJELMA` to the level-3 section Radat ja ohjelmat, `POISTETUT_KIEKOT`, `MOBIILI_NOLLATTU`, `AIKATAULU_MALLI`, `ALKUPAIVA`
  to Järjestelmä). No key, value or tab changes: keys are read by name and collapsed rows are served, so no UI change.

- `ILMOITTAUTUMISTAPA` takes a third value `PAIKAN PÄÄLLÄ`: sign-up at the range before the competition. The Info page
  says so (with `ALOITUS_AIKA` when set) and shows no sign-up button or `ILMOITTAUTUMISLINKKI`. Additive.

- `ILMOITTAUTUMINEN_PAATTYY` is now capped at the competition start (first day at `ALOITUS_AIKA`, 10:00 without it)
  instead of always 10:00 on the first day, so an evening competition's form stays open until its start. The UI now reads
  `ALOITUS_AIKA` for this too.

- Competition info: new optional `KISANSPEKSIT` section Kisainfo with the keys `KUVAUS`, `LAJI`, `KISAPAIKKA`,
  `YHTEYSTIETO`, `ILMOITTAUTUMISLINKKI`, shown on ScoringUI's new Info tab (the default page of an upcoming
  competition; it replaces the Materiaalit tab and lists the `OHJE:` rows). The UI now also shows
  `KILPAILUTYYPPI`, `OSALLISTUMISMAKSU`, `ALOITUS_AIKA` and `Järjestävät seurat:` there. New optional registry columns
  J (discipline) and K (organiser); the API reads A:K. Discipline values add `TRAP`, `SKEET` (shot on the Compak structure,
  `KILPAILUTYYPPI` stays `COMPAK`) and `MUU` (no discipline shown). Additive: sheets and registry rows without them show what they have.

- New `KISANSPEKSIT` key `POISTETUT_KIEKOT` (section "Mobiilikirjaus ja tuloskortit"): targets removed from every card
  (`<result column>/<target>`, comma separated), written by ScoringLib's 📱 Mobiilikirjaus › Poista kiekko kaikilta.
  The Compak device and the squad phone skip them and mark them `O`, and every mobile save writes them as `O`.
  Additive: without the key nothing changes.

- Mobile entry: `PERUTTU` in the main tab's status column (`Ilmoittautunut`, else `MAKSU`) now also takes a timetable
  shooter off the Compak lane queue and a shooter off the squad phone's squad, so a cancellation is made only in one place
  (ScoringLib check-in). Before, it only stopped a late entry. No new column.

- Mobile entry reset: new optional `KISANSPEKSIT` key `MOBIILI_NOLLATTU` (written by ScoringLib's reset menu item).
  Devices drop their local data when it changes, and saves from a device that hasn't seen it are refused (409).
  Additive: sheets without the key behave as before.

- Compak mobile entry reads `NRO` and `NIMI` from `OSALLISTUJAT+TULOKSET` when a layout is opened: shooters numbered above
  the timetable's highest number join the end of the layout's queue (late entries without editing `Aikataulu`).
  Additive: no sheet change.

- Radat live for Compak by squads: the public live tab now also shows a `GROUPS` Compak sheet by layout from
  `MOBIILI Layout N` (squad shooting, next squad, finished squads). The API now also serves that tab's `PÄIVITETTY`,
  `RYHMÄ` and `HYVÄKSYTTY` columns. No sheet change.

- Compak by squads: in a Compak sheet `AIKATAULU_MALLI` = `GROUPS` (existing key) now means squads shoot each layout in
  squad rotation with a squad phone. The squad phone reads `RATAn_OHJELMA` as the Compak program in that case. Cards go to
  `MOBIILI Layout N` as for other squad types. No new key: the stand-5 wait (by the rule book the
  shooter leaving stand 5 waits a round also in squads under 6) is each squad's choice on the phone. Additive: inline Compak sheets (`INLINE`) are unchanged.
  Entry is by layout: a layout code with `g: 1` opens a phone that scores the layout's squads in timetable order and then
  the next free layout. It holds the layout's `MOBIILI_LAITTEET` row (layout PINs and paper fallback as for Compak lines)
  and writes `MOBIILI Layout N`; no `MOBIILI_RYHMAT` or `MOBIILI Rata N`. Such a sheet has no Radat live tab.
  The phone continues only on its own range: the UI now also reads `RATOJA_RINNAKKAIN` (with `LAYOUT/PÄIVÄ`) for this,
  and ScoringLib shows one layout code per range. A range's code opens only that range's layouts (403 otherwise).

- Mobile entry records malfunctions and warnings: a new column `TAPAHTUMAT` at the end of `MOBIILI Rata N` and
  `MOBIILI Layout N` (existing tabs are widened on the next save) and a new optional `KISANSPEKSIT` key
  `TOIMINTAHAIRIOT` (allowed malfunctions per card, per stand in English Sporting; default 1 for Compak and FITASC,
  2 otherwise). Events don't change results: a malfunction over the limit or a repeated warning marks the target `O`.
  Additive: cards without events read as before.
- Paper fallback for mobile entry: new last column `PAPERILLA` (K) in `MOBIILI_LAITTEET` and `MOBIILI_RYHMAT` (the time a
  layout or squad switched to paper cards, written by the holder device or by ScoringLib's office menu), served to the live
  view. `LINJA` gains `paperiValmiit` (shooters who finished the layout on paper). Additive: old tabs are widened on the next
  save, older devices ignore the column, and the reader tolerates its absence. ScoringLib's Tuo mobiilitulokset lists
  incomplete cards with a paper result separately and checks the paper value against the mobile marks.

- Mobile entry can use up to four writer service accounts (`KIRJURI_CLIENT_EMAIL_2..4`); ScoringLib's `KIRJURI_PALVELUTILI`
  lists them and shares the sheet with every one. No tab or header change.

- New optional tab `FINAALI` (knockout final, one row per match; columns in `sheet-layout.md`). ScoringUI shows it as a
  bracket on a new Finaali page. Additive: sheets without the tab are unchanged. ScoringLib's 🥇 Finaali menu creates the tab
  from `Tulokset Y` and fills the next rounds; the organiser enters scores.

- `Tulokset Y` round headers: when the `KISANSPEKSIT` station table is missing, the station count is the largest
  numeric round header instead of 8, so `TULOS` and `RATKO` are no longer shown as stations. No sheet change needed.

- `KISANSPEKSIT` values: every UI setting (`KILPAILUNSTATUS`, `AIKATAULU_NAKYVYYS`, `LOGOT_NAKYVYYS`, `AIKATAULU_MALLI`,
  `AIKATAULURYHMAKOKO`, `OPEN_SARJA`, `HIGH_GUN`, `HIGH_GUN_POIS_SARJOISTA`, `RATKO_PALKINTO_SIJA`) now reads only the cell
  right of its key, like ScoringLib, instead of the next non-empty cell. An empty value no longer picks up the Ohje text.
  Checked against the registry's competition sheets: their values sit right of their keys.

- `KISANSPEKSIT` sections: the master template groups its keys into ten sections by function (see "Sections" in
  `sheet-layout.md`). No key changes; the UI reads keys, not positions. On a tab with the `Selite | Avain` header row
  every settings reader looks for keys only in the Avain column (older tabs: any cell), so a Selite equal to the key (the
  master's "Ilmoittautumistapa") no longer hides `ILMOITTAUTUMISTAPA` = `LOMAKE`.

- Sign-up limit and waiting list: new `KISANSPEKSIT` keys `ILMOITTAUTUMISEN_MAKSIMI` and `ILMOITTAUTUMISEN_VARASIJAT`,
  and a `VARASIJA` column in the sign-up sources (served by `api/kisa.js`, written by `api/ilmoittaudu.js` in
  `ILMOITTAUTUMISET`). ScoringLib leaves waiting-list rows off the main tab until the office empties the cell.
  Additive: without the keys nothing changes.

- Check-in (ScoringLib `Saapuminen.js`): new library-only `KISANSPEKSIT` keys `MAKSU_KISAPAIKALLA` (`ENNAKKO` / `KAIKKI`)
  and `OSALLISTUMISMAKSU`, and a new tab `SAAPUMISET` with payment data that the API must not serve. Additive; no UI change.

- `ILMOITTAUTUMINEN_PAATTYY` at `00:00` now means the end of that day, as a date without a time does. The master's cell
  is a date picker formatted `d.m.yyyy hh:mm`, so a picked date shows `00:00`. Additive: other times are read as before.

- Sign-ups: the registrations list also shows sign-ups not yet on the main tab, from `Suomisport Import`,
  `ILMOITTAUTUMISET` (new, written by the ScoringUI sign-up form) and a linked Google Form (`Lomakevastaukset N` /
  `Form Responses N`). `api/kisa.js` serves these tabs filtered to the name, class, club and `SIIRRETTY` columns; the
  upcoming/running request adds them until the list is hidden on the first day. New `KISANSPEKSIT` keys
  `ILMOITTAUTUMISTAPA` (`LOMAKE` shows the form), `ILMOITTAUTUMINEN_PAATTYY`, `ILMOITTAUTUMISEN_SARJAT`. New column
  `SIIRRETTY` in the sources, written by ScoringLib when it copies sign-ups to the main tab. Additive: sheets without
  the keys or tabs behave as before. `MAKS_VALILEHDET` in `api/kisa.js` is now 16.

- Sponsor logos (`LOGO:` rows): `api/logoProxy.js` now fetches only Drive links by default (`LOGO_PROXY_HOST_POLICY=public`
  allows any public host). Every current sheet already uses `drive.google.com/thumbnail` links. Documented in sheet-layout.md.
- The registry is read as columns A–I (was A:Z); the UI uses only those. No sheet change.
- Public live view (phase 7): `api/kisa.js` now also serves `MOBIILI Rata N` and `MOBIILI_LAITTEET`, filtered to public
  columns by header (`NRO`, `NIMI`, `TULOS`, `PÄIVITETTY`, `1`..`25`; `RATA`, `LINJA`, `LINJA PÄIVITETTY`). The running
  competition request adds `MOBIILI_LAITTEET`; the new "Radat live" tab reads `MOBIILI Rata N` and the timetable,
  `RATAn_NIMI`, `RATAn_OHJELMA` and `LAYOUT/PÄIVÄ` as the device does. No sheet change; ScoringLib must keep these
  headers (they are written only by `api/kirjaus.js`).
- Targets in the results: `api/kisa.js` also serves `MOBIILI Layout N` (`NRO`, `NIMI`, `ASEMA <k>`, `<k>/<i>`) and
  `MOBIILI_RYHMAT` (`RYHMÄ` only). The running competition request adds `MOBIILI_RYHMAT`; opening a shooter or a
  station reads the squad cards. No sheet change.
- Compak targets in the results: tapping a Compak result opens that column's targets from `MOBIILI Rata N` (same
  public columns as the live view). A finished competition reads both card kinds when a shooter is opened. No sheet change.

- Mobile results into the result columns (phase 6): new `KISANSPEKSIT` key `MOBIILI_TULOKSET` (`TOIMISTO` default,
  `SUORAAN`). With `SUORAAN`, `api/kirjaus.js` reads the main tab (`NRO` and the result column headers `1`..`N`) and
  writes a complete result into an empty result cell of `OSALLISTUJAT+TULOKSET` (Compak card → column N, squad station k
  → column k once the shooter confirmed it), in the same request as the card. A filled or formula cell is never
  changed; differences go to `MOBIILI_LOKI` `HUOM`. With `TOIMISTO` nothing changes in ScoringUI: ScoringLib's
  📱 Mobiilikirjaus › Tuo mobiilitulokset tuloksiin reads `MOBIILI Rata N` / `MOBIILI Layout N` and copies complete
  results into empty cells. Additive: sheets without the key behave as before. ScoringLib copies get `TOIMISTO`.

- Squad phone, stand starts and layout programs (phase 5b): group timetable cells may be `Ryhmä N · asema S`
  (ScoringLib's new library-only key `ALOITUSTAPA` = `ASEMILTA`); the squad is the cell's first number, S the starting
  stand. New optional key `RATAn_OHJELMA` for FITASC layouts (pegs `4S+2D, 4S+1D, …`), read by the squad phone; the
  Compak form (`SSSD` …) is unchanged. ScoringLib writes `RATAn_OHJELMA` (empty) for Compak and FITASC copies.
  Additive: cells without `· asema` and layouts without a program work as before.
- Squad phone takeover needs the squad's office PIN (or a release from the holder) instead of a confirmation, so an
  accidentally opened squad code can't take the squad. ScoringLib lists the PINs of held squads and resets their
  `PIN-VIRHEET` in `MOBIILI_RYHMAT`. No new columns.
- Squad phone, confirmation after every stand: `MOBIILI Layout N` gets a last column `KUITATUT` (stands the shooter
  has confirmed). `HYVÄKSYTTY` is set when every stand is confirmed. Additive: the column is after the targets, so
  earlier rows read as before.

- Mobile score entry, squad phone (phase 5, Sporting / FITASC / ESP): `api/kirjaus.js` now also reads the main tab
  (`NRO`, `NIMI`, `RYHMÄ`), the `KISANSPEKSIT` layout names, `LAYOUT/KISA`, station table and `AIKATAULURYHMAKOKO`, and the
  group timetable on every `Aikataulu*` tab, with the writer account. New tabs written only by it: `MOBIILI Layout N`
  (card per shooter and layout: station hits and targets, `HYVÄKSYTTY`) and `MOBIILI_RYHMAT` (phone per squad).
  ScoringLib makes the squad codes and lists them in 📱 Mobiilikirjaus › Näytä ryhmäkoodit (not on the printed cards). Additive: Compak entry is unchanged.

- Mobile score entry, change of device (phase 4): new tab `MOBIILI_LAITTEET` (one row per layout: generation, holding
  device, line state) and a new last column `HUOM` in `MOBIILI_LOKI` (changes of device, cards of a replaced device). Both
  are written only by `api/kirjaus.js`; ScoringLib reads `MOBIILI_LAITTEET` (`RATA`, `SUKUPOLVI`, `LAITE`, `LAITTEEN NIMI`,
  `OTETTU`, `PIN-VIRHEET`) for the takeover PINs and resets `PIN-VIRHEET`. Saves now need the device's holder key. A replaced device's
  marks go to the holder (`MOBIILI_LAITTEET` column `TÄYDENNYKSET`), which fills its empty targets; differences are logged.

- Squad editing for organisers (`RyhmaJako.jsx`): reads the main tab through the named range `OSALLISTUJAT` and swaps
  two shooters' entered values, with the organiser's own Google account (not the service account). Squads and
  numbers stay position based, as ScoringLib builds them. No layout change; ScoringLib must keep the named range,
  the header row above it and position-based squads (see "Squad editing" in `sheet-layout.md`).
  The editor also moves shooters to free places (writes the place number as the name, the shuffle's convention)
  and reorders squads, and shows each squad's start times from the `Aikataulu*` tabs. No layout change.
- The squad editor reads the `KISANSPEKSIT` key `Ei tuomaroivat:` (already used by ScoringLib's shuffle and
  timetable) to highlight shooters in classes that don't referee. No layout change.
- New competitions are created before registration: ScoringLib no longer builds the group timetable at
  creation. `Aikataulu` (Sporting, FITASC, ESP) holds only an instruction text in A1 until the organiser runs 🏆 Competition → Luo aikataulu, which builds it in the usual group format from the registered
  shooters (rerunnable). `AIKATAULU_NAKYVYYS` is `FALSE` on a new competition and the menu doesn't change it: the
  organiser sets it to `TRUE` / `AFTER_START` to publish the timetable (the menu's finished message says so). Until then
  the UI doesn't show the tab, except on a preview with `VITE_TIMETABLE_PREVIEW_OVERRIDE` / `VITE_FORCE_TIMETABLE_VISIBLE`,
  where the instruction-only tab shows an empty timetable. New library-only `KISANSPEKSIT` keys `KILPAILUTYYPPI`, `ALKUPAIVA`, `RYHMAVALI` and `ISTUNTOTAUKO`
  (in the "Aikataulu" section); the UI doesn't read them. No tab, header or UI key changes.
- New `KISANSPEKSIT` keys `HIGH_GUN` (number of High Gun places) and `HIGH_GUN_POIS_SARJOISTA` (`TRUE` default,
  `FALSE`): the best overall scores get a "High Gun" button and printout section, and by default leave their category
  lists, so the next shooter moves up (and any tie at the new prize places shows its tie-break). ScoringLib writes both
  keys on new competitions and uses them in the prize list. Additive: without `HIGH_GUN` nothing changes.
- New `KISANSPEKSIT` key `OPEN_SARJA` (`Y`, `OPEN`, `EI`) names the all-shooters category: `Y` (Finnish rules,
  everyone, e.g. SM), `Y (OPEN)` (open to foreign shooters) or none (class competition A, B, C ...). Without the
  key a competition whose categories are all classes (a letter A–F alone or followed by a non-letter, e.g. `A (Y)`,
  `B Y56`; manual High Gun categories such as `HG` or `1HG` are ignored) gets none, any other gets `Y`. The UI's all-shooters
  button and printout heading change from `OPEN (Y)` to `Y` on sheets without the key. ScoringLib writes the key on
  new competitions (form field "Yhteinen sarja"; left empty, the guess applies) and uses it in the prize list. Behaviour change for sheets
  without the key: class-only competitions lose the all-shooters view (set `OPEN_SARJA` = `Y` to keep it).
- Registry column I (optional): competition place, a town name or `lat, lon`. Upcoming and running
  competitions with a place show a weather forecast (Finnish Meteorological Institute open data, `api/saa.js`) in the competition box.
  Additive: an empty or missing column I shows no forecast.
- Mobile score entry (Compak layout device): `api/kirjaus.js` reads `Aikataulu*` and the `KISANSPEKSIT` keys
  `RATAn_NIMI` and `LAYOUT/PÄIVÄ`, and writes the new tabs `MOBIILI Rata N` and `MOBIILI_LOKI` with a separate writer
  service account. Additive: no existing tab, header or key changes, and the public API does not serve the new tabs.
  The device follows the Compak inline line and reads the optional key `RATAn_OHJELMA` (the layout's program
  `SSSD`, `SDD` or `SSSSS`) and `TAUKO` rows in the lane as breaks. Additive.
- Permanent test competitions: registry column H `TESTI` makes the UI and the API treat the competition as being on
  its competition day whatever its dates, so its timetable and results stay visible after its end date. Additive: no tab, header or key changes.
- Season ranking: registry column H `RANKING` marks a season ranking, ordered by its end date. The UI reads
  `RANKING_<year>` and `KISAT` (allowed only on ranking sheets) and the optional `KISANSPEKSIT`. The ranking ends
  after its end date or with `KILPAILUNSTATUS` = `FINISHED`. Additive: no existing tab, header or key changes.
- Compak timetable with layouts shot twice (ScoringLib "Kierroksia per rata"): later rounds sit below a
  `RATOJEN VAIHTO` row in the same lane columns, headers read `RATA1 / RATA3`. The UI shows the header as
  "1 / 3", prints the change row like a break, and the screen, search and group view do not treat break rows as
  shooters. No new tabs or keys.
- Compak timetable printout (`TulosteAikataulu.jsx`) reads the same `Aikataulu*` tabs as the screen. No layout
  change; the lane-grid conventions it relies on (empty slot, `TAUKO`, U+200B referee marker) are now written down.
- Private sheets: the API serves only the tabs the UI reads (`KISANSPEKSIT`, `Tulokset Y`, `NEW_Joukkue`,
  `Ryhmäjako`, `Ilmoittautuneet`, `Aikataulu`, `Aikataulu La`, `Aikataulu Su`). Other tabs are left out of the response (400 if nothing else
  was asked for). `Timetable` was never requested and is not served.
  The registry is read through the Sheets API instead of the docs.google.com CSV export, the service account
  token only has the `spreadsheets.readonly` scope, and the unused `api/laukaukset.js` (gviz on `Kierrokset`) is removed.
  No layout change. Every competition sheet in the registry and the registry itself must be shared with the
  service account before "anyone with the link" is turned off.
- Master template: `KISANSPEKSIT` is rebuilt in sections (columns Selite / Avain / Arvo / Ohje; value right of
  the key) with the station table under `Asema` / `Maks` in F2. Same keys and values as before; the old tab
  is kept hidden as `KISANSPEKSIT vanha`. Existing competition sheets are unchanged. No UI change: keys are
  read by name and the new station headers match the UI's header detection.
- ScoringLib reads `KISANSPEKSIT` by key instead of fixed cells (ScoringLib PR #11). No sheet change;
  the keys it reads are listed under "Keys ScoringLib reads", with the old cells as fallback.
- Reading: `api/kisa.js` replaces `kisaData` and `gidLista`. Tabs are read with the service account through the
  Sheets API (`values:batchGet`, formatted values), not the anonymous CSV export, and the browser gets the
  registry from `api/rekisteri.js` instead of docs.google.com. Competition sheets and the registry no longer
  need "anyone with the link" sharing; they must stay shared with the service account. No layout change.
- Caching follows the registry dates (C/D): finished competitions 1 h at the CDN (served stale while refreshing
  for up to 1 day during the 14 days after the end date, 30 days after that), running ones 15 s, upcoming ones 60 s.
- `KISANSPEKSIT` settings: each setting now accepts one key and only the values the competition sheets
  use: `KILPAILUNSTATUS` (`FINISHED`, `RUNNING`, `PAUSED`, `UPCOMING`), `AIKATAULU_NAKYVYYS` (`TRUE`,
  `AFTER_START`, `FALSE`), `LOGOT_NAKYVYYS` (`TRUE`, `FALSE`), `AIKATAULU_RYHMAKOKO` (`5`, `6`, `INLINE`),
  `AIKATAULU_MALLI` (`GROUPS`, `INLINE`) and `RATKO_PALKINTO_SIJA`. Synonyms such as `STATUS`,
  `KISA_PAATTYNYT`, `TIMETABLE_VISIBILITY`, `AINA`, `ON`, `EI`, `RYHMA6` or `ERAT` are ignored. Case,
  Ä/Ö/Å, spaces and underscores still don't matter. The value is the next non-empty cell right of the key.
  All 19 readable 2026 sheets already use these forms.
- Competition registry: `x` in the team (F) or hidden (G) column now counts as yes.
- The API (`kisaData`, `gidLista`, `laukaukset`) now only serves spreadsheets whose id is in column E
  of the competition registry. No layout change; a competition sheet missing from the registry is no longer readable
  through the API. `EXTRA_ALLOWED_SHEET_IDS` (comma-separated) can add ids, e.g. the dev sheet on a preview.

## Layout version 1 (2026-10-07)

- First written description of the layout the UI already reads. No changes to sheets or code.
