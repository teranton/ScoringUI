-- Ampujarekisteri: henkilo on jokainen ampuja kisojen yli, myös ilman Sportti-ID:tä (api/_lib/ampujarekisteri.js).
-- avain: Sportti-ID:ttömän henkilön tunniste "nimiavain|seura-avain", jolla sama ampuja löytyy seuraavalla ajolla.
-- osallistuja.henkilo_paatelty: miten linkki pääteltiin (tyhjä = Sportti-ID:llä tai käsin):
--   NIMI_SEURA = sama nimi ja seura kuin ID:llisellä henkilöllä, NIMI = ainoa ID:llinen henkilö tällä nimellä,
--   REKISTERI = ID:tön henkilö (nimi ja seura). Päätelty Sportti-ID ei mene kisan tietoihin eikä Kitiin.
-- Vain lisäyksiä.
alter table henkilo add column if not exists seura text;
alter table henkilo add column if not exists avain text unique;
alter table osallistuja add column if not exists henkilo_paatelty text
  check (henkilo_paatelty is null or henkilo_paatelty in ('NIMI_SEURA', 'NIMI', 'REKISTERI'));
create index if not exists osallistuja_henkilo on osallistuja (henkilo_id);
