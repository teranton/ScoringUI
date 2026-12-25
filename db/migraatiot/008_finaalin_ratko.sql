-- Pudotuspelin ratko (taulukon FINAALI-välilehden RATKO-sarake: tasapelin uusinnan tulos, esim. "3–2").
-- ScoringUI:n Finaali-sivu näyttää sen ottelun alla. Vain lisäys.
alter table finaali_ottelu add column if not exists ratko text;
