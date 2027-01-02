// src/hallinta/logiikka/compakAikataulu.js
// Compak linja-aikataulu ScoringLibin Compak aikataulu -lomakkeen säännöillä (TimetableTauko.js: _divide, _split,
// _genOrders, rakennaSarakkeet, rinnakkain). Pidä samoina, kunnes taulukkoversio poistuu.
//
// Ampujat jaetaan ratojen (rinnakkaisten ratapaikkojen) määrän verran ryhmiin, ryhmä puolitetaan, ja jokaisen radan
// jono on ryhmät kiertojärjestyksessä: jokainen ampuja ampuu jokaisen radan kerran. Kun radat ammutaan useaan
// kertaan (100 kiekkoa kahdella ratapaikalla), kierros k radalla c on layout k × ratoja + c + 1. Taulukossa kierrokset
// tulevat samaan sarakkeeseen RATOJEN VAIHTO -rivin alle; tietokannassa jokainen layout on oma sarakkeensa, joten
// vaihtoriviä ei tarvita (julkinen aikataulu ja laitteet lukevat layoutin omasta sarakkeesta).

import { aikaMinuuteiksi } from './aikataulu.js';

export const COMPAK_OLETUKSET = {
  linjamalli: 'jaettu', // 'jaettu' = ampujat jaetaan radoille; 'yksi' = yksi linja ampuu layoutit peräkkäin
  kierrokset: 1, // kierroksia per rata (1–4); ratoja = päivän layoutit / kierrokset
  suunta: 'next', // 'next' = 1234, 'previous' = 1432
  puolitaVaihda: false, // puolita ryhmä ja vaihda puoliskojen järjestys
  siirto: 0, // siirrä aloitusrataa X taaksepäin
  tapa: 'full', // 'full' = täysi kierto, 'split' = lohkojako (8 rataa: 1–4 ja 5–8 erikseen)
  tyhjatNumerot: true, // vapaat numerot (aukot numeroinnissa) näkyvät jonossa paikkoina myöhäisille
  lounasJalkeen: 0, // viimeinen ampuja ennen taukoa (radan alusta laskien); 0 = ei taukoa
  lounasKesto: 0, // tauon pituus minuutteina
  vaihtoTauko: 15, // ratojen vaihdon kesto minuutteina (kierrosten välissä)
  limitys: 6, // yksi linja: seuraava layout alkaa, kun näin monta on aloittanut edellisen
  kierto: 0 // yksi linja: seuraavalla layoutilla näin monta jonon ensimmäistä siirtyy loppuun
};

export function sekunneiksi(ampujanAika) {
  const m = String(ampujanAika || '').trim().match(/^(\d{1,2})(?:[:.](\d{1,2}))?$/);
  if (!m) throw new Error(`Virheellinen ampujan aika "${ampujanAika}" (muoto 3:20).`);
  return parseInt(m[1], 10) * 60 + parseInt(m[2] || '0', 10);
}

// Kellonaika näytön muodossa (9.05); sekunnit pudotetaan kuten taulukon HH:mm.
function kello(sek) {
  const min = Math.floor(sek / 60);
  return `${Math.floor(min / 60)}.${String(min % 60).padStart(2, '0')}`;
}

/** Ampujat ryhmiin, isommat ryhmät ensin (TimetableTauko._divide). */
export function jaa(lista, n) {
  const perus = Math.floor(lista.length / n);
  const yli = lista.length % n;
  const tulos = [];
  let s = 0;
  for (let i = 0; i < n; i++) {
    const koko = perus + (i < yli ? 1 : 0);
    tulos.push(lista.slice(s, s + koko));
    s += koko;
  }
  return tulos;
}

/** Jokainen ryhmä puolikkaisiin; vaihdettuna jälkimmäinen puolisko ensin (_split). */
export function puolita(ryhmat, vaihda) {
  const tulos = [];
  for (const r of ryhmat) {
    const m = Math.ceil(r.length / 2);
    const a = r.slice(0, m);
    const b = r.slice(m);
    if (vaihda) tulos.push(b, a);
    else tulos.push(a, b);
  }
  return tulos;
}

/** Kiertojärjestys: rivi r, sarake (rata) c → ryhmän numero 1..n (_genOrders). */
export function kiertojarjestys(n, suunta, siirto, tapa, toinenPaiva) {
  const lohkot = tapa === 'split' && n === 8;
  const h = n / 2;
  const rivit = lohkot ? h : n;
  const tulos = [];
  for (let r = 0; r < rivit; r++) {
    const rivi = [];
    for (let c = 0; c < n; c++) {
      let g;
      if (lohkot) {
        const ylempi = toinenPaiva ? !(c >= h) : c >= h;
        const lc = c % h;
        const lr = r % h;
        g = (suunta === 'next' ? (((lc - lr + siirto) % h) + h) % h : (((lc + lr + siirto) % h) + h) % h) + 1 + (ylempi ? h : 0);
      } else {
        g = (suunta === 'next' ? (((c - r + siirto) % n) + n) % n : (((c + r + siirto) % n) + n) % n) + 1;
      }
      rivi.push(g);
    }
    tulos.push(rivi);
  }
  return tulos;
}

/**
 * Sarakkeet (rata kerrallaan) kuten TimetableTauko.rakennaSarakkeet: rivit { tyyppi: 'ampuja'|'tauko'|'vaihto'|'tyhja',
 * aika (s aloituksesta), p }. Kierros alkaa kaikilla radoilla yhtä aikaa, kun edellinen on loppunut ja vaihto tehty;
 * limittäin (yksi linja) limitysS edellisen kierroksen alun jälkeen.
 */
export function rakennaSarakkeet(o) {
  const ratoja = o.ratoja;
  const kierrokset = o.kierrokset || 1;
  const lounas = o.lounasS > 0 && o.lounasJalkeen > 0;
  const ammuttu = Array(ratoja).fill(0);
  const lounasPidetty = Array(ratoja).fill(false);
  const sarakkeet = Array.from({ length: ratoja }, () => []);
  let alku = 0;
  for (let k = 0; k < kierrokset; k++) {
    let loppu = alku;
    const kierros = [];
    for (let col = 0; col < ratoja; col++) {
      const rivit = [];
      let aika = alku;
      const jarjestys = o.jarjestys.map((rivi) => rivi[col] - 1);
      let jono = [];
      for (const g of jarjestys) {
        if (g < 0 || g >= o.puolikkaat.length / 2) continue;
        // push eikä concat: concat kopioisi koko jonon jokaisella ryhmällä.
        jono.push(...(o.puolikkaat[g * 2] || []), ...(o.puolikkaat[g * 2 + 1] || []));
      }
      const siirto = jono.length ? ((o.kierto || 0) * k) % jono.length : 0;
      if (siirto > 0) jono = jono.slice(siirto).concat(jono.slice(0, siirto));
      for (const p of jono) {
        rivit.push({ tyyppi: 'ampuja', aika, p });
        aika += o.valiS;
        ammuttu[col]++;
        if (lounas && !lounasPidetty[col] && ammuttu[col] === o.lounasJalkeen) {
          rivit.push({ tyyppi: 'tauko', aika });
          aika += o.lounasS;
          lounasPidetty[col] = true;
        }
      }
      kierros.push(rivit);
      loppu = Math.max(loppu, aika);
    }
    const pisin = Math.max(...kierros.map((r) => r.length));
    const viimeinen = k === kierrokset - 1 || pisin === 0;
    const seuraavaAlku = () => {
      const jono = (kierros[0] || []).filter((r) => r.tyyppi === 'ampuja');
      const siirto = jono.length ? (o.kierto || 0) % jono.length : 0;
      return (jono[siirto] ? jono[siirto].aika : alku) + o.limitysS;
    };
    const seuraava = o.limitysS > 0 ? seuraavaAlku() : loppu + (o.vaihtoS || 0);
    kierros.forEach((rivit, col) => {
      if (!viimeinen) while (rivit.length < pisin) rivit.push({ tyyppi: 'tyhja' });
      if (!viimeinen) rivit.push({ tyyppi: 'vaihto', aika: o.limitysS > 0 ? seuraava : loppu });
      sarakkeet[col] = sarakkeet[col].concat(rivit);
    });
    if (pisin === 0) break;
    alku = seuraava;
  }
  return sarakkeet;
}

// Sarakkeen kierrokset vaihtorivien välistä (tyhjät täyterivit pois).
function kierroksiksi(sarake) {
  const kierrokset = [[]];
  for (const rivi of sarake) {
    if (rivi.tyyppi === 'vaihto') kierrokset.push([]);
    else if (rivi.tyyppi !== 'tyhja') kierrokset[kierrokset.length - 1].push(rivi);
  }
  return kierrokset;
}

/** Lomakkeen tarkistus päivän layouteille: palauttaa { ratoja, kierrokset, yksi } tai heittää virheen. */
export function compakRakenne(layoutMaara, valinnat) {
  const v = { ...COMPAK_OLETUKSET, ...valinnat };
  const yksi = v.linjamalli === 'yksi';
  if (!layoutMaara) throw new Error('Päivällä ei ole layouteja.');
  if (yksi) {
    if (layoutMaara < 2) throw new Error('Yksi linja tarvitsee vähintään 2 layoutia.');
    if (layoutMaara > 4) throw new Error(`Yksi linja kiertää enintään 4 layoutia; päivässä on ${layoutMaara}.`);
    if (v.limitys > 0 && v.lounasKesto > 0 && v.lounasJalkeen > 0) throw new Error('Lounastauko ja limittäiset layoutit eivät toimi yhdessä: tyhjennä toinen.');
    return { ratoja: 1, kierrokset: layoutMaara, yksi };
  }
  const kierrokset = Math.min(4, Math.max(1, parseInt(v.kierrokset, 10) || 1));
  if (layoutMaara % kierrokset) throw new Error(`${layoutMaara} layoutia ei jakaudu ${kierrokset} kierrokselle: valitse kierroksia niin, että layoutit jakautuvat tasan radoille.`);
  return { ratoja: layoutMaara / kierrokset, kierrokset, yksi };
}

/**
 * Päivän Compak linja-aikataulu paikkoina tietokantaan, sarake (layout) kerrallaan jonon järjestyksessä:
 * ampujan paikka { paiva, layoutNro, aika, osallistujaId, numero, kierros }, vapaa numero { …, osallistujaId: null, numero },
 * tauko { paiva, layoutNro, aika, tauko: true, teksti: 'TAUKO' }.
 * @param {{ ampujat: Array<{id, numero}>, layoutit: Array<{nro}>, paiva?: number, alkuaika?: string, ampujanAika?: string,
 *           toinenPaiva?: boolean } & Partial<typeof COMPAK_OLETUKSET>} s
 */
export function compakAikataulu(s) {
  const v = { ...COMPAK_OLETUKSET, ...s };
  const paiva = s.paiva || 1;
  const { ratoja, kierrokset, yksi } = compakRakenne(s.layoutit.length, v);
  const jarjestetyt = [...s.ampujat].sort((a, b) => (a.numero || 0) - (b.numero || 0));
  // Vapaat numerot (aukot pienimmän ja suurimman käytetyn numeron välillä, esim. peruneiden numerot) paikoiksi
  // kuten taulukon "Näytä (tyhjät) numerot". Numerointi voi alkaa muualta kuin 1:stä (101, 102 …).
  let jono = jarjestetyt.map((a) => ({ id: a.id, numero: a.numero }));
  if (v.tyhjatNumerot) {
    const kaytossa = new Map(jarjestetyt.filter((a) => a.numero).map((a) => [a.numero, a]));
    const suurin = Math.max(0, ...kaytossa.keys());
    const pienin = kaytossa.size ? Math.min(...kaytossa.keys()) : 1;
    const ilmanNumeroa = jarjestetyt.filter((a) => !a.numero).map((a) => ({ id: a.id, numero: null }));
    jono = [];
    for (let n = pienin; n <= suurin; n++) jono.push(kaytossa.has(n) ? { id: kaytossa.get(n).id, numero: n } : { id: null, numero: n });
    jono = jono.concat(ilmanNumeroa);
  }
  const ryhmat = jaa(jono, ratoja);
  const sarakkeet = rakennaSarakkeet({
    ratoja, kierrokset,
    puolikkaat: puolita(ryhmat, v.puolitaVaihda),
    jarjestys: kiertojarjestys(ratoja, v.suunta, parseInt(v.siirto, 10) || 0, v.tapa, !!s.toinenPaiva),
    valiS: sekunneiksi(s.ampujanAika || '3:20'),
    lounasS: (parseInt(v.lounasKesto, 10) || 0) * 60, lounasJalkeen: parseInt(v.lounasJalkeen, 10) || 0,
    vaihtoS: Math.max(0, parseInt(v.vaihtoTauko, 10) || 0) * 60,
    limitysS: yksi && kierrokset > 1 ? Math.max(0, parseInt(v.limitys, 10) || 0) * sekunneiksi(s.ampujanAika || '3:20') : 0,
    kierto: yksi ? Math.max(0, parseInt(v.kierto, 10) || 0) : 0
  });
  const alku = aikaMinuuteiksi(s.alkuaika || '09:00') * 60;
  const paikat = [];
  sarakkeet.forEach((sarake, c) => {
    kierroksiksi(sarake).forEach((rivit, k) => {
      const layout = s.layoutit[k * ratoja + c];
      if (!layout) return;
      for (const r of rivit) {
        const aika = kello(alku + r.aika);
        if (r.tyyppi === 'tauko') paikat.push({ paiva, layoutNro: layout.nro, aika, tauko: true, teksti: 'TAUKO' });
        else paikat.push({ paiva, layoutNro: layout.nro, aika, osallistujaId: r.p.id, numero: r.p.numero, kierros: k + 1 });
      }
    });
  });
  // Sarakkeittain layoutin numeron mukaan, jotta järjestys juoksee layoutin sisällä (aikataulunRivit).
  return s.layoutit.flatMap((l) => paikat.filter((p) => p.layoutNro === l.nro));
}
