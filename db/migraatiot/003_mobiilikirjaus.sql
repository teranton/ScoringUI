-- Mobiilikirjaus tietokantakisoissa: laitteiden välilehdet (MOBIILI Rata N, MOBIILI Layout N, MOBIILI_LOKI,
-- MOBIILI_LAITTEET, MOBIILI_RYHMAT) säilytetään taulukon muodossa, jotta api/kirjaus.js ja laitteet toimivat samoin kuin
-- Google Sheetsissä (api/_lib/kirjausTietokanta.js). Rivi = taulukon rivi, solut JSON-taulukkona (luku, teksti, totuusarvo
-- tai null). Valmiit tulokset (MOBIILI_TULOKSET = SUORAAN) menevät tulos-tauluun.
create table kirjaus_valilehti (
  kilpailu_id   text not null references kilpailu(id) on delete cascade,
  nimi          text not null,
  tab_id        integer not null,
  sarakkeita    integer,
  rivit         jsonb not null default '[]'::jsonb,
  muokattu      timestamptz not null default now(),
  primary key (kilpailu_id, nimi),
  unique (kilpailu_id, tab_id)
);

create trigger kirjaus_valilehti_versio after insert or update or delete on kirjaus_valilehti
  for each row execute function kasvata_kilpailun_versio();

-- 001:n varaus kortitaululle jäi käyttämättä: kortit ovat kirjaus_valilehti-rivejä.
drop table kirjauskortti;
