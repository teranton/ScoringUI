-- Tulostepohjat: numerolappujen pohjat, jotka tuodaan Google Slides -esityksestä (BibModulen {{X}}-paikkamerkit ja
-- RED_BAR-muoto) tai kuvana jostain muusta palvelusta (Canva ym.: taustakuva + tekstikentät). Pohja tallennetaan
-- sellaisenaan JSONina (src/tulosteet/pohja.js: sivun koko millimetreinä ja elementit, kuvat data-osoitteina), joten
-- tulostus ei tarvitse alkuperäistä tiedostoa. kilpailu_id null = yhteinen pohja kaikkien kisojen käyttöön.
-- Kisan oletuspohja on asetus NUMEROLAPPU_POHJA (pohjan id).
create table tulostepohja (
  id            bigint generated always as identity primary key,
  kilpailu_id   text references kilpailu(id) on delete cascade,
  tyyppi        text not null default 'NUMEROLAPPU' check (tyyppi in ('NUMEROLAPPU')),
  nimi          text not null,
  lahde         text not null check (lahde in ('SLIDES', 'KUVA')),
  lahde_id      text,
  pohja         jsonb not null check (jsonb_typeof(pohja) = 'object'),
  luoja         text,
  luotu         timestamptz not null default now(),
  muokattu      timestamptz not null default now()
);

create index tulostepohja_kilpailu on tulostepohja (kilpailu_id, tyyppi);
