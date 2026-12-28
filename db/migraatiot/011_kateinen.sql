-- Saapumisen maksutapa käteisellä on 'KÄTEINEN' kuten ScoringLibin SAAPUMISET-välilehdellä ja hallinnan
-- MAKSUTAVAT-listassa. 001 salli vain 'KATEINEN', joten käteinen (myös jaetun maksun osana) kaatui
-- tarkistukseen ("Virheellinen arvo").
alter table saapuminen drop constraint saapuminen_maksutapa_check;
alter table saapuminen drop constraint saapuminen_maksutapa2_check;
update saapuminen set maksutapa = 'KÄTEINEN' where maksutapa = 'KATEINEN';
update saapuminen set maksutapa2 = 'KÄTEINEN' where maksutapa2 = 'KATEINEN';
alter table saapuminen add constraint saapuminen_maksutapa_check
  check (maksutapa is null or maksutapa in ('ENNAKKO', 'KORTTI', 'KÄTEINEN', 'MOBILEPAY', 'LIIKUNTAETU', 'KUITTI'));
alter table saapuminen add constraint saapuminen_maksutapa2_check
  check (maksutapa2 is null or maksutapa2 in ('ENNAKKO', 'KORTTI', 'KÄTEINEN', 'MOBILEPAY', 'LIIKUNTAETU', 'KUITTI'));
