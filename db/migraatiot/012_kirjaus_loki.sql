-- Mobiilikirjauksen loki riveinä ja laitteiden välilehdille oma versio.
--
-- MOBIILI_LOKI oli yksi jsonb-arvo kirjaus_valilehti-rivillä, ja jokainen tallennus (kortti, otto, luovutus) luki, kopioi
-- ja kirjoitti koko lokin uudelleen: kisan lopussa tuhansia rivejä jokaisessa tallennuksessa (simulaatio/mittaa.js).
-- Nyt lokin rivit ovat kirjaus_loki-taulussa (vain lisäys), ja kirjaus_valilehti-rivillä on vain otsikkorivi, välilehden
-- tunnus ja leveys (api/kirjaus.js löytää välilehden niistä kuten taulukosta).
create table kirjaus_loki (
  id            bigint generated always as identity primary key,
  kilpailu_id   text not null references kilpailu(id) on delete cascade,
  rivi          jsonb not null,
  luotu         timestamptz not null default now()
);
create index kirjaus_loki_kilpailu on kirjaus_loki (kilpailu_id, id);

insert into kirjaus_loki (kilpailu_id, rivi)
  select v.kilpailu_id, e.rivi
  from kirjaus_valilehti v cross join lateral jsonb_array_elements(v.rivit) with ordinality as e(rivi, n)
  where v.nimi = 'MOBIILI_LOKI' and e.n > 1
  order by v.kilpailu_id, e.n;
update kirjaus_valilehti set rivit = case when jsonb_array_length(rivit) > 0 then jsonb_build_array(rivit -> 0) else '[]'::jsonb end
  where nimi = 'MOBIILI_LOKI';

-- Laitteiden välilehtien muutos kasvattaa kirjaus_versio-saraketta, ei kisan versiota: julkinen välimuisti
-- (api/_lib/tietokantaKisat.js) ja mobiilikirjauksen malli (api/_lib/kirjausTietokanta.js) säilyvät, kun vain
-- kortit muuttuvat. Tulokset (tulos-taulu) kasvattavat edelleen versiota.
alter table kilpailu add column kirjaus_versio integer not null default 1;

create or replace function kasvata_kilpailun_versio() returns trigger language plpgsql as $$
declare
  kisa text;
begin
  if tg_table_name = 'kilpailu' then
    -- Pelkkä kirjaus_versio-muutos (laitteiden välilehdet) ei ole kisan tietojen muutos.
    if tg_op = 'UPDATE' and new.versio = old.versio and new.kirjaus_versio = old.kirjaus_versio then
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

create function kasvata_kirjauksen_versio() returns trigger language plpgsql as $$
begin
  update kilpailu set kirjaus_versio = kirjaus_versio + 1
    where id = case when tg_op = 'DELETE' then old.kilpailu_id else new.kilpailu_id end;
  return null;
end $$;

drop trigger kirjaus_valilehti_versio on kirjaus_valilehti;
create trigger kirjaus_valilehti_versio after insert or update or delete on kirjaus_valilehti
  for each row execute function kasvata_kirjauksen_versio();
