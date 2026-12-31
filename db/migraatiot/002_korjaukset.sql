-- Korjaukset versioon 1 (katselmointi, PR #106) ja tuonnin tarve.

-- Aseman päivä (Sporting / ESP: vanhoista taulukoista asemien layout ei selviä, päivä selviää LA/SU-sarakkeista).
-- Tulosten päiväsummat käyttävät tätä ennen layoutin päivää.
alter table asema add column paiva integer check (paiva is null or paiva between 1 and 14);

-- Ampujanumerot voi vaihtaa ja siirtää yhdessä erässä: yksilöllisyys tarkistetaan vasta transaktion lopussa.
alter table osallistuja drop constraint osallistuja_kilpailu_id_numero_key;
alter table osallistuja add constraint osallistuja_numero_yksilollinen unique (kilpailu_id, numero) deferrable initially deferred;

-- Poistettu tulos jää riville (osumat null), jotta versio ei ala alusta: vanhentunut laite ei voi kirjoittaa
-- uudemman arvon yli sillä versiolla, jonka se näki ennen poistoa.
alter table tulos alter column osumat drop not null;
