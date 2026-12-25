-- Testikopio: kisa, johon on kopioitu toisen kisan ampujat (ja ehkä tulokset) hallinnan "Kopioi uudeksi kilpailuksi"
-- -toiminnolla (api/hallinta.js kopioiKisa). Arvo = lähdekisan id. Tällainen kisa pysyy testikisana: muuten samat
-- ampujat ja tulokset näkyisivät kahdesti julkisesti, ampujarekisterissä ja Ampujat-sivulla. Vain lisäys.
alter table kilpailu add column if not exists testikopio text;
alter table kilpailu add constraint kilpailu_testikopio_on_testi check (testikopio is null or testi);
