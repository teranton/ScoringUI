-- Kilpailujen tietokanta, versio 1. Korvaa kilpailutaulukot (Google Sheets) ja kilpailurekisterin.
-- Taulut ja sarakkeet on selitetty tiedostossa db/SKEEMA.md. Muutokset tehdään aina uutena
-- migraatiotiedostona (002_…sql), tätä tiedostoa ei muuteta sen jälkeen, kun se on ajettu Neoniin.

-- Järjestäjät. Sähköposti on Google-tilin osoite pienillä kirjaimilla; kirjautuminen tunnistaa sen.
create table kayttaja (
  id            bigint generated always as identity primary key,
  sahkoposti    text not null unique check (sahkoposti = lower(sahkoposti)),
  nimi          text,
  paakayttaja   boolean not null default false,
  luotu         timestamptz not null default now()
);

-- Seurat ja niiden lyhenteet (taulukoissa SEURALYHENTEET).
create table seura (
  id            bigint generated always as identity primary key,
  nimi          text not null unique,
  lyhenne       text,
  luotu         timestamptz not null default now()
);

-- Ampuja kilpailujen yli. Sportti-ID on yksityinen tieto: sitä ei koskaan näytetä julkisesti.
create table henkilo (
  id            bigint generated always as identity primary key,
  sportti_id    text unique,
  etunimi       text,
  sukunimi      text,
  nimi          text not null,           -- näyttönimi kuten taulukoissa ("Sukunimi Etunimi")
  seura_id      bigint references seura(id) on delete set null,
  luotu         timestamptz not null default now()
);
create index henkilo_nimi on henkilo (lower(nimi));

-- Kilpailu. Korvaa rekisterin rivin ja KISANSPEKSIT-välilehden.
-- id: tuoduilla kisoilla rekisterin A-sarakkeen id (linkit #kisa-<id> toimivat ennallaan), uusilla luotu tunnus.
-- sheet_id: tuodun kisan Google-taulukko (ScoringUI:n vanhat osoitteet ja vertailu); uusilla tyhjä.
-- asetukset: KISANSPEKSIT-avaimet sellaisinaan, esim. {"KILPAILUNSTATUS": "RUNNING", "AIKATAULU_MALLI": "GROUPS"}.
create table kilpailu (
  id            text primary key check (id ~ '^[A-Za-z0-9_-]{1,100}$'),
  nimi          text not null,
  tyyppi        text not null check (tyyppi in ('COMPAK', 'SPORTING', 'FITASC', 'ESP', 'RANKING', 'MUU')),
  alku          date,
  loppu         date,
  paikka        text,
  jarjestaja    text,
  piilotettu    boolean not null default true,
  testi         boolean not null default false,
  joukkuekisa   boolean not null default false,
  sheet_id      text unique,
  asetukset     jsonb not null default '{}'::jsonb check (jsonb_typeof(asetukset) = 'object'),
  versio        integer not null default 1,
  luotu         timestamptz not null default now(),
  muokattu      timestamptz not null default now(),
  check (loppu is null or alku is null or loppu >= alku)
);

-- Kuka saa muokata kisaa. omistaja: kaikki, myös jäsenet; toimisto: kaikki kisan tiedot; kirjuri: vain tulokset.
-- Pääkäyttäjät (kayttaja.paakayttaja tai HALLINTA_PAAKAYTTAJAT) saavat kaiken ilman jäsenyyttä.
create table kilpailu_jasen (
  kilpailu_id   text not null references kilpailu(id) on delete cascade,
  kayttaja_id   bigint not null references kayttaja(id) on delete cascade,
  rooli         text not null check (rooli in ('omistaja', 'toimisto', 'kirjuri')),
  luotu         timestamptz not null default now(),
  primary key (kilpailu_id, kayttaja_id)
);

-- Radat / layoutit (RATAn_NIMI, RATAn_OHJELMA, LAYOUT/PÄIVÄ).
create table layout (
  id            bigint generated always as identity primary key,
  kilpailu_id   text not null references kilpailu(id) on delete cascade,
  nro           integer not null check (nro between 1 and 50),
  nimi          text not null,
  paiva         integer not null default 1 check (paiva between 1 and 14),
  ohjelma       text,                    -- Compak SSSD / SDD / SSSSS, FITASC 4S+2D, …
  unique (kilpailu_id, nro)
);

-- Tulossarakkeet (pääsivun 1..N, KISANSPEKSIT-asemataulukko). Compakissa ja FITASCissa sarake on layout,
-- Sportingissa ja ESP:ssä asema layoutin sisällä.
create table asema (
  id            bigint generated always as identity primary key,
  kilpailu_id   text not null references kilpailu(id) on delete cascade,
  nro           integer not null check (nro between 1 and 60),
  layout_nro    integer,
  nimi          text,
  maks          integer check (maks is null or maks >= 0),
  toiseksi_paras integer,
  valiaika      integer,                 -- minuutteja
  unique (kilpailu_id, nro),
  foreign key (kilpailu_id, layout_nro) references layout(kilpailu_id, nro) on delete set null (layout_nro)
);

-- Kilpailun osallistuja (pääsivun rivi). nimi/sarja/seura kopioidaan kisaan, jotta korjaukset eivät muuta
-- muita kisoja. tila: MUKANA, PERUTTU. tulostila: DNS, DNF, DSQ tms. (tyhjä = normaali).
create table osallistuja (
  id            bigint generated always as identity primary key,
  kilpailu_id   text not null references kilpailu(id) on delete cascade,
  henkilo_id    bigint references henkilo(id) on delete set null,
  numero        integer check (numero is null or numero > 0),
  nimi          text not null,
  sarja         text,
  seura         text,
  ryhma         integer,
  aloitusasema  integer,
  tila          text not null default 'MUKANA' check (tila in ('MUKANA', 'PERUTTU')),
  tulostila     text,
  tuomari       boolean not null default false,
  ratko1        integer,
  ratko2        integer,
  huom          text,                    -- yksityinen
  versio        integer not null default 1,
  luotu         timestamptz not null default now(),
  muokattu      timestamptz not null default now(),
  unique (kilpailu_id, numero)
);
create index osallistuja_kilpailu on osallistuja (kilpailu_id);

-- Tulos per ampuja per tulossarake. versio kasvaa jokaisessa muutoksessa (ristiriitojen tunnistus).
create table tulos (
  osallistuja_id bigint not null references osallistuja(id) on delete cascade,
  asema_nro     integer not null,
  osumat        integer not null check (osumat >= 0),
  versio        integer not null default 1,
  muokattu      timestamptz not null default now(),
  muokkaaja     text,
  primary key (osallistuja_id, asema_nro)
);

-- Joukkueet (Joukkueet-välilehden 4 rivin lohkot).
create table joukkue (
  id            bigint generated always as identity primary key,
  kilpailu_id   text not null references kilpailu(id) on delete cascade,
  nimi          text not null,
  sarja         text,
  jarjestys     integer not null default 0
);
create index joukkue_kilpailu on joukkue (kilpailu_id);

create table joukkue_jasen (
  joukkue_id    bigint not null references joukkue(id) on delete cascade,
  osallistuja_id bigint not null references osallistuja(id) on delete cascade,
  jarjestys     integer not null default 0,
  primary key (joukkue_id, osallistuja_id)
);

-- Aikataulu. Compak: rivi per ampujan vuoro radalla (layout_nro, aika, numero, nimi, tauko, tuomari).
-- Ryhmäaikataulu (Sporting/FITASC/ESP, Compak ryhmittäin): rivi per ryhmän vuoro (ryhma, aloitusasema, layout_nro, aika).
create table aikataulu_rivi (
  id            bigint generated always as identity primary key,
  kilpailu_id   text not null references kilpailu(id) on delete cascade,
  paiva         integer not null default 1,
  layout_nro    integer,
  jarjestys     integer not null,
  aika          time,
  osallistuja_id bigint references osallistuja(id) on delete set null,
  numero        integer,
  nimi          text,
  ryhma         integer,
  aloitusasema  integer,
  tauko         boolean not null default false,
  tuomari       boolean not null default false,
  teksti        text,                    -- vapaa merkintä (esim. "LOUNAS")
  unique (kilpailu_id, paiva, layout_nro, jarjestys)
);

-- Ilmoittautumiset ennen pääsivua (Suomisport-tuonti, ScoringUI:n lomake, Google-lomake).
create table ilmoittautuminen (
  id            bigint generated always as identity primary key,
  kilpailu_id   text not null references kilpailu(id) on delete cascade,
  lahde         text not null check (lahde in ('SUOMISPORT', 'LOMAKE', 'GOOGLE_LOMAKE', 'MUU')),
  nimi          text not null,
  sarja         text,
  seura         text,
  sportti_id    text,                    -- yksityinen
  sahkoposti    text,                    -- yksityinen
  puhelin       text,                    -- yksityinen
  lisatiedot    text,                    -- yksityinen
  tuomarikortti text,                    -- yksityinen
  maksu_tarkistettava boolean not null default false,
  varasija      boolean not null default false,
  siirretty     timestamptz,
  osallistuja_id bigint references osallistuja(id) on delete set null,
  luotu         timestamptz not null default now()
);
create index ilmoittautuminen_kilpailu on ilmoittautuminen (kilpailu_id);

-- Saapuminen kisapaikalle ja maksu (SAAPUMISET). Yksityinen.
create table saapuminen (
  osallistuja_id bigint primary key references osallistuja(id) on delete cascade,
  saapunut      timestamptz,
  maksutapa     text check (maksutapa is null or maksutapa in ('ENNAKKO', 'KORTTI', 'KATEINEN', 'MOBILEPAY', 'LIIKUNTAETU', 'KUITTI')),
  summa         numeric(8, 2),
  maksutapa2    text check (maksutapa2 is null or maksutapa2 in ('ENNAKKO', 'KORTTI', 'KATEINEN', 'MOBILEPAY', 'LIIKUNTAETU', 'KUITTI')),
  summa2        numeric(8, 2),
  ennen         text,
  muokattu      timestamptz not null default now(),
  muokkaaja     text
);

-- Pudotuspelin ottelut (FINAALI).
create table finaali_ottelu (
  id            bigint generated always as identity primary key,
  kilpailu_id   text not null references kilpailu(id) on delete cascade,
  sarja         text not null,
  kierros       text not null,           -- esim. "1/8", "1/4", "Välierä", "Pronssi", "Finaali"
  ottelu_nro    integer not null,
  siemen_a      integer,
  siemen_b      integer,
  osallistuja_a bigint references osallistuja(id) on delete set null,
  osallistuja_b bigint references osallistuja(id) on delete set null,
  nimi_a        text,
  nimi_b        text,
  tulos_a       integer,
  tulos_b       integer,
  voittaja      text,                    -- 'A', 'B' tai tyhjä
  unique (kilpailu_id, sarja, kierros, ottelu_nro)
);

-- Logot ja ohjeet (LOGO: / OHJE: -rivit). url osoittaa Vercel Blobiin tai ulkoiseen osoitteeseen.
create table materiaali (
  id            bigint generated always as identity primary key,
  kilpailu_id   text not null references kilpailu(id) on delete cascade,
  tyyppi        text not null check (tyyppi in ('LOGO', 'OHJE')),
  nimi          text not null,
  url           text not null,
  jarjestys     integer not null default 0
);

-- Mobiilikirjauksen kortit (nyt MOBIILI Rata N / MOBIILI Layout N). Mobiilikirjauksen siirto tietokantaan
-- käyttää tätä; siihen asti taulu on tyhjä.
create table kirjauskortti (
  id            bigint generated always as identity primary key,
  kilpailu_id   text not null references kilpailu(id) on delete cascade,
  tyyppi        text not null check (tyyppi in ('RATA', 'RYHMA')),
  layout_nro    integer not null,
  ryhma         integer,
  osallistuja_id bigint references osallistuja(id) on delete set null,
  numero        integer,
  nimi          text,
  merkit        text not null default '',
  tulos         integer,
  tapahtumat    text,
  kuitatut      text,
  laite         text,
  versio        integer not null default 1,
  muokattu      timestamptz not null default now()
);
create unique index kirjauskortti_avain on kirjauskortti (kilpailu_id, tyyppi, layout_nro, coalesce(ryhma, 0), coalesce(numero, 0), coalesce(nimi, ''));

-- Muutosloki: jokainen hallinnan kautta tehty muutos. idempotenssi = laitteen muutokselle antama avain, jolla
-- uudelleen lähetetty muutos (offline-jono) tunnistetaan ja ohitetaan.
create table muutosloki (
  id            bigint generated always as identity primary key,
  kilpailu_id   text references kilpailu(id) on delete cascade,
  taulu         text not null,
  avain         jsonb not null,
  vanha         jsonb,
  uusi          jsonb,
  kayttaja      text,
  idempotenssi  text unique,
  luotu         timestamptz not null default now()
);
create index muutosloki_kilpailu on muutosloki (kilpailu_id, luotu);

-- Kilpailun muutosleima julkisen API:n välimuistille: mikä tahansa muutos kisan tietoihin kasvattaa versiota.
create function kasvata_kilpailun_versio() returns trigger language plpgsql as $$
declare
  kisa text;
begin
  if tg_table_name = 'kilpailu' then
    if tg_op = 'UPDATE' and new.versio = old.versio then
      new.versio := old.versio + 1;
      new.muokattu := now();
    end if;
    return new;
  end if;
  if tg_table_name in ('tulos', 'saapuminen') then
    select o.kilpailu_id into kisa from osallistuja o
      where o.id = coalesce(case when tg_op = 'DELETE' then old.osallistuja_id else new.osallistuja_id end);
  elsif tg_table_name = 'joukkue_jasen' then
    select j.kilpailu_id into kisa from joukkue j
      where j.id = case when tg_op = 'DELETE' then old.joukkue_id else new.joukkue_id end;
  else
    kisa := case when tg_op = 'DELETE' then old.kilpailu_id else new.kilpailu_id end;
  end if;
  if kisa is not null then
    update kilpailu set versio = versio + 1, muokattu = now() where id = kisa;
  end if;
  return null;
end $$;

create trigger kilpailu_versio before update on kilpailu
  for each row execute function kasvata_kilpailun_versio();
create trigger layout_versio after insert or update or delete on layout
  for each row execute function kasvata_kilpailun_versio();
create trigger asema_versio after insert or update or delete on asema
  for each row execute function kasvata_kilpailun_versio();
create trigger osallistuja_versio after insert or update or delete on osallistuja
  for each row execute function kasvata_kilpailun_versio();
create trigger tulos_versio after insert or update or delete on tulos
  for each row execute function kasvata_kilpailun_versio();
create trigger joukkue_versio after insert or update or delete on joukkue
  for each row execute function kasvata_kilpailun_versio();
create trigger joukkue_jasen_versio after insert or update or delete on joukkue_jasen
  for each row execute function kasvata_kilpailun_versio();
create trigger aikataulu_versio after insert or update or delete on aikataulu_rivi
  for each row execute function kasvata_kilpailun_versio();
create trigger ilmoittautuminen_versio after insert or update or delete on ilmoittautuminen
  for each row execute function kasvata_kilpailun_versio();
create trigger finaali_versio after insert or update or delete on finaali_ottelu
  for each row execute function kasvata_kilpailun_versio();
create trigger materiaali_versio after insert or update or delete on materiaali
  for each row execute function kasvata_kilpailun_versio();
