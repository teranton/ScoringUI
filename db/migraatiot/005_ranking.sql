-- Kauden ranking (kilpailu.tyyppi = RANKING). Korvaa ranking-taulukon syötevälilehdet: KISAT (rankingin kisat) ja
-- TULOKSET (ampujan tulos kisassa). Pisteet, mukaan lasketut tulokset ja sijat lasketaan koodissa
-- (src/tietokanta/ranking.js, taulukon LASKENTA-välilehden säännöt), samoin julkiset RANKING_vvvv- ja KISAT-välilehdet.
-- Säännöt kilpailu.asetuksissa: RANKING_SM_PAKOLLISET (SM-ryhmästä pakollisina parhaat, oletus 2), RANKING_MUUT
-- (muista tuloksista parhaat, oletus 2) ja RANKING_RATKAISEVA (tasatilanteen ratkaiseva kisa, koodi).

-- Rankingin kisa. kilpailu_id = kausi (RANKING-kilpailu). viitetulos: voittajatulos käsin (EM/MM, voittaja ei suomalainen);
-- laskettu voittajatulos on suurempi viitetuloksesta ja kisan parhaasta tuloksesta. *_kasin: osallistujamäärät käsin
-- (taulukon YHTEENVETO). muokkaaja: tuonti tai muokkaajan sähköposti (tuonti ei korvaa muokattua). lahde_kilpailu_id: tietokannan kisa, josta tulokset voidaan myöhemmin ottaa (tuonnissa tyhjä).
create table ranking_kisa (
  kilpailu_id        text not null references kilpailu(id) on delete cascade,
  koodi              text not null check (koodi ~ '^[A-Za-z0-9_-]{1,50}$'),
  nimi               text not null,
  laji               text,
  taso               text,
  sm_ryhma           boolean not null default false,
  kiekot             integer check (kiekot is null or kiekot > 0),
  paikka             text,
  jarjestaja         text,
  paiva              date,
  viitetulos         numeric check (viitetulos is null or viitetulos > 0),
  naiset_kasin       integer,
  nuoret_kasin       integer,
  ikamiehet_kasin    integer,
  lahde_kilpailu_id  text references kilpailu(id) on delete set null,
  jarjestys          integer not null,
  muokkaaja          text not null default 'tuonti',
  muokattu           timestamptz not null default now(),
  primary key (kilpailu_id, koodi)
);

-- Ampujan tulos rankingin kisassa. rivi: järjestys kauden tuloksissa (taulukon TULOKSET-rivi); ampujan sarja ja seura
-- ovat hänen ensimmäisen rivinsä arvot, ja tasapisteissä järjestys ratkeaa ensimmäisen rivin mukaan.
create table ranking_tulos (
  id            bigint generated always as identity primary key,
  kilpailu_id   text not null references kilpailu(id) on delete cascade,
  koodi         text not null,
  nimi          text not null,
  sarja         text,
  seura         text,
  tulos         numeric not null check (tulos > 0),
  rivi          integer not null,
  muokkaaja     text not null default 'tuonti',
  muokattu      timestamptz not null default now(),
  foreign key (kilpailu_id, koodi) references ranking_kisa(kilpailu_id, koodi) on delete cascade on update cascade,
  unique (kilpailu_id, koodi, nimi)
);
create index ranking_tulos_kilpailu on ranking_tulos (kilpailu_id, rivi);

create trigger ranking_kisa_versio after insert or update or delete on ranking_kisa
  for each row execute function kasvata_kilpailun_versio();
create trigger ranking_tulos_versio after insert or update or delete on ranking_tulos
  for each row execute function kasvata_kilpailun_versio();
