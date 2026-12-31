-- Järjestäjien itsepalvelu. Pääkäyttäjä hyväksyy järjestäjän (luontioikeus), joka saa luoda omia kisoja ja on
-- niiden omistaja; muiden kisoihin hän ei saa mitään oikeutta. kirjautunut = viimeisin kirjautuminen: omistaja näkee
-- Käyttöoikeudet-sivulla, onko kutsuttu jo kirjautunut. Kutsulinkki ei anna oikeuksia (jäsenyys on sähköpostilla),
-- joten kutsuille ei tarvita omaa taulua.
alter table kayttaja add column luontioikeus boolean not null default false;
alter table kayttaja add column kirjautunut timestamptz;
