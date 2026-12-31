// Kauden rankingin tuonti (rekisterin H = RANKING): ranking-taulukon syötevälilehdet KISAT ja TULOKSET tietokannan
// tauluihin ranking_kisa ja ranking_tulos (db/migraatiot/005_ranking.sql). Taulukon oma RANKING_vvvv-välilehti on
// vertailukohta: tietokannasta muodostettu välilehti luetaan ScoringUI:n omalla jäsennyksellä (parsiRanking) ja sen
// pitää olla sama kuin taulukon (sija, nimi, sarja, seura, yhteensä, tuloksia, tila, kisojen pisteet ja mukana-merkit).
import { normalisoiOtsikko, siisti } from './taulukko.js';
import { isoPaiva } from './lue.js';
import { asetukset as speksiAsetukset } from './jasenna.js';
import { parsiRanking } from '../../src/utils/rankingTulokset.js';
import { parseCsvRows } from '../../src/utils/csv.js';
import { kisanValilehdet, rankingVuosi } from '../../api/_lib/tietokantaValilehdet.js';
import { lueKisa } from '../../api/_lib/kisaMalli.js';
import { rankingLahde } from '../../src/tietokanta/ranking.js';

const MALLIN_VERSIO = 1;

function etsi(valilehdet, malli) {
  const nimi = Object.keys(valilehdet || {}).find((n) => malli.test(n.trim()));
  return nimi ? { nimi, rivit: valilehdet[nimi] || [] } : null;
}

function luku(arvo) {
  const teksti = siisti(arvo).replace(/\s/g, '').replace(',', '.');
  if (!teksti) return null;
  const n = Number(teksti);
  return Number.isFinite(n) ? n : null;
}

const kokonais = (arvo) => {
  const n = luku(arvo);
  return Number.isInteger(n) ? n : null;
};

// KISAT: otsikkorivi = ensimmäinen rivi, jolla on Koodi. Asetukset (P/Q) tunnistetaan selitteen alusta missä tahansa
// solussa: arvo on selitteen oikealla puolella.
export function parsiRankingKisat(rivit) {
  const huomiot = [];
  const otsikkoIdx = (rivit || []).findIndex((r) => (r || []).map(normalisoiOtsikko).includes('KOODI'));
  if (otsikkoIdx === -1) return { kisat: [], asetukset: {}, huomiot: ['KISAT: otsikkoriviä (Koodi) ei löytynyt'] };
  const otsikot = rivit[otsikkoIdx].map(normalisoiOtsikko);
  const sarake = (...alut) => otsikot.findIndex((o) => alut.some((a) => o.startsWith(a)));
  const s = {
    koodi: otsikot.indexOf('KOODI'), nimi: otsikot.indexOf('KISA'), laji: sarake('LAJI'), taso: sarake('TASO'),
    sm: sarake('SMRYHMA'), kiekot: sarake('KIEKKO'), paikka: sarake('PAIKKA'), jarjestaja: sarake('JARJESTAJA'),
    paiva: sarake('PAIVAMAARA'), viite: sarake('VIITETULOS'), naiset: sarake('NAISET'), nuoret: sarake('NUORET'),
    ikamiehet: sarake('IKAMIEHET')
  };
  const arvo = (rivi, i) => (i === -1 ? '' : siisti(rivi?.[i]));
  const kisat = [];
  const koodit = new Set();
  for (const [n, rivi] of rivit.slice(otsikkoIdx + 1).entries()) {
    const koodi = arvo(rivi, s.koodi);
    if (!koodi) continue;
    if (!/^[A-Za-z0-9_-]{1,50}$/.test(koodi)) { huomiot.push(`KISAT rivi ${otsikkoIdx + n + 2}: koodi ei kelpaa, ohitetaan`); continue; }
    if (koodit.has(koodi)) { huomiot.push(`KISAT rivi ${otsikkoIdx + n + 2}: koodi ${koodi} toistuu, ohitetaan`); continue; }
    koodit.add(koodi);
    const viite = luku(arvo(rivi, s.viite));
    kisat.push({
      koodi,
      nimi: arvo(rivi, s.nimi) || koodi,
      laji: arvo(rivi, s.laji) || null,
      taso: arvo(rivi, s.taso) || null,
      sm_ryhma: arvo(rivi, s.sm).toUpperCase() === 'K',
      kiekot: kokonais(arvo(rivi, s.kiekot)) > 0 ? kokonais(arvo(rivi, s.kiekot)) : null,
      paikka: arvo(rivi, s.paikka) || null,
      jarjestaja: arvo(rivi, s.jarjestaja) || null,
      paiva: isoPaiva(arvo(rivi, s.paiva)),
      viitetulos: viite !== null && viite > 0 ? viite : null,
      naiset_kasin: kokonais(arvo(rivi, s.naiset)),
      nuoret_kasin: kokonais(arvo(rivi, s.nuoret)),
      ikamiehet_kasin: kokonais(arvo(rivi, s.ikamiehet)),
      jarjestys: kisat.length + 1
    });
  }

  const asetukset = {};
  const SELITTEET = [
    [/^sm-ryhmästä/i, 'RANKING_SM_PAKOLLISET'],
    [/^muista tuloksista/i, 'RANKING_MUUT'],
    [/^tasatilanteen ratkaiseva/i, 'RANKING_RATKAISEVA']
  ];
  for (const rivi of rivit) {
    (rivi || []).forEach((solu, i) => {
      const loydetty = SELITTEET.find(([m]) => m.test(siisti(solu)));
      if (loydetty && !(loydetty[1] in asetukset) && siisti(rivi[i + 1])) asetukset[loydetty[1]] = siisti(rivi[i + 1]);
    });
  }
  for (const [, avain] of SELITTEET) if (!(avain in asetukset)) huomiot.push(`KISAT: asetusta ${avain} ei löytynyt, käytetään oletusta`);
  return { kisat, asetukset, huomiot };
}

// TULOKSET: otsikkorivi Kisa (koodi) | Nimi | Sarja | Seura | Tulos. Rivi = järjestys (ampujan ensimmäinen rivi antaa
// sarjan ja seuran). Taulukko laskee vain kisan ensimmäisen tuloksen, ja vain tuloksen > 0 tunnetusta kisasta.
export function parsiRankingTulokset(rivit, koodit) {
  const huomiot = [];
  const otsikkoIdx = (rivit || []).findIndex((r) => {
    const o = (r || []).map(normalisoiOtsikko);
    return o.includes('NIMI') && o.includes('TULOS');
  });
  if (otsikkoIdx === -1) return { tulokset: [], huomiot: ['TULOKSET: otsikkoriviä (Nimi, Tulos) ei löytynyt'] };
  const otsikot = rivit[otsikkoIdx].map(normalisoiOtsikko);
  const iKoodi = otsikot.findIndex((o) => o.startsWith('KISA'));
  const [iNimi, iSarja, iSeura, iTulos] = ['NIMI', 'SARJA', 'SEURA', 'TULOS'].map((h) => otsikot.indexOf(h));
  const tulokset = [];
  const nahdyt = new Set();
  const ensimmainen = new Set();
  for (const [n, rivi] of rivit.slice(otsikkoIdx + 1).entries()) {
    const rivinro = otsikkoIdx + n + 2;
    const nimi = siisti(rivi?.[iNimi]);
    const koodi = siisti(rivi?.[iKoodi]);
    if (!nimi && !koodi) continue;
    if (!nimi) { huomiot.push(`TULOKSET rivi ${rivinro}: nimi puuttuu, ohitetaan`); continue; }
    const tulos = luku(rivi?.[iTulos]);
    const ohita = (syy) => {
      // Ohitettu rivi, joka olisi ampujan ensimmäinen, muuttaisi taulukossa sarjan ja seuran: raportoidaan.
      huomiot.push(`TULOKSET rivi ${rivinro}: ${syy}, ohitetaan${ensimmainen.has(nimi) ? '' : ' (ampujan ensimmäinen rivi)'}`);
    };
    if (!koodit.has(koodi)) { ohita('tuntematon kisakoodi'); continue; }
    if (tulos === null || tulos <= 0) { ohita('ei tulosta'); continue; }
    ensimmainen.add(nimi);
    const avain = `${koodi}|${nimi}`;
    if (nahdyt.has(avain)) { huomiot.push(`TULOKSET rivi ${rivinro}: ampujalla on jo tulos kisassa ${koodi}, ohitetaan`); continue; }
    nahdyt.add(avain);
    tulokset.push({
      koodi, nimi, sarja: siisti(rivi?.[iSarja]) || null, seura: siisti(rivi?.[iSeura]) || null, tulos, rivi: rivinro
    });
  }
  return { tulokset, huomiot };
}

export function jasennaRanking(kuva) {
  const v = kuva.valilehdet || {};
  const rekisteri = kuva.rekisteri || {};
  const kisatV = etsi(v, /^kisat$/i);
  const tuloksetV = etsi(v, /^tulokset$/i);
  const vuosi = String(rekisteri.alku || '').slice(0, 4);
  const speksitV = etsi(v, /^kisanspeksit$/i);
  const rankingV = etsi(v, new RegExp(`^ranking_${vuosi}$`, 'i')) || etsi(v, /^ranking_\d{4}$/i);
  const { kisat, asetukset, huomiot: kisaHuomiot } = parsiRankingKisat(kisatV?.rivit || []);
  const { tulokset, huomiot: tulosHuomiot } = parsiRankingTulokset(tuloksetV?.rivit || [], new Set(kisat.map((k) => k.koodi)));
  const varoitukset = [...kisaHuomiot, ...tulosHuomiot];
  if (!kisatV) varoitukset.push('KISAT-välilehteä ei löytynyt');
  if (!tuloksetV) varoitukset.push('TULOKSET-välilehteä ei löytynyt');
  if (!rankingV) varoitukset.push(`RANKING_${vuosi}-välilehteä ei löytynyt`);
  return {
    versio: MALLIN_VERSIO,
    ranking: { kisat, tulokset },
    viite: rankingV ? parsiRanking(rankingV.rivit).ampujat : [],
    varoitukset,
    lahde: {
      sheetId: rekisteri.sheetId || kuva.sheetId || null,
      taulukonNimi: kuva.taulukko?.nimi || null,
      haettu: kuva.haettu || null,
      paavalilehti: tuloksetV?.nimi || null,
      tulosvalilehti: rankingV?.nimi || null
    },
    kilpailu: {
      rekisteriId: rekisteri.id || null,
      nimi: rekisteri.nimi || kuva.taulukko?.nimi || '',
      laji: 'RANKING',
      alku: rekisteri.alku || null,
      loppu: rekisteri.loppu || null,
      piilotettu: Boolean(rekisteri.piilotettu),
      joukkuekisa: false,
      tyyppi: 'RANKING',
      paikka: rekisteri.paikka || null,
      // KISANSPEKSIT (esim. KILPAILUNSTATUS) ja KISAT-välilehden säännöt; säännöt menevät edelle.
      asetukset: { ...(speksitV ? speksiAsetukset(speksitV.rivit) : {}), ...asetukset }
    }
  };
}

// Mallista tai tietokannasta muodostettu RANKING_vvvv jäsennettynä kuten ScoringUI (parsiRanking).
function rankingSivu(kilpailu, ranking) {
  const nimi = `RANKING_${rankingVuosi(kilpailu.alku)}`;
  const { csvByName } = kisanValilehdet({ kilpailu: { ...kilpailu, tyyppi: 'RANKING' }, ranking }, [nimi]);
  return csvByName[nimi] ? parsiRanking(parseCsvRows(csvByName[nimi])).ampujat : [];
}

const KENTAT = ['sija', 'sarja', 'seura', 'yhteensa', 'tuloksia', 'tila'];

// Vertaa kahta parsiRanking-listaa rivi riviltä (järjestys ratkaisee, kuten sivulla). Palauttaa { tasmaa, virheet }.
export function vertaaRankingeja(viite, laskettu, lahde) {
  const virheet = [];
  let tasmaa = 0;
  const n = Math.max(viite.length, laskettu.length);
  for (let i = 0; i < n; i++) {
    const v = viite[i];
    const l = laskettu[i];
    if (!v || !l) {
      virheet.push({ tyyppi: `${lahde}: rivimäärä`, rivi: i + 1, kuvaus: `taulukossa ${viite.length}, laskettuna ${laskettu.length}` });
      break;
    }
    const erot = [];
    if (v.nimi !== l.nimi) erot.push('nimi');
    for (const k of KENTAT) if (String(v[k] ?? '') !== String(l[k] ?? '')) erot.push(`${k} ${v[k]} / ${l[k]}`);
    const kisat = (a) => a.tulokset.map((t) => `${t.koodi}=${t.tulos}${t.mukana ? '*' : ''}`).join(' ');
    if (kisat(v) !== kisat(l)) erot.push(`kisat ${kisat(v)} / ${kisat(l)}`);
    if (erot.length) virheet.push({ tyyppi: `${lahde}: ero`, rivi: i + 1, kuvaus: erot.join('; ') });
    else tasmaa++;
  }
  return { tasmaa, virheet };
}

// Mallin tarkistus ennen latausta: mallista laskettu ranking = taulukon RANKING_vvvv.
export function tarkistaRanking(malli) {
  const laskettu = rankingSivu(malli.kilpailu, malli.ranking);
  const { tasmaa, virheet } = vertaaRankingeja(malli.viite, laskettu, 'laskenta');
  // Nimiä ei raporttiin: kuvauksissa vain kentät, pisteet ja kisakoodit.
  return {
    ok: virheet.length === 0 && malli.viite.length > 0,
    virheet: malli.viite.length ? virheet : [{ tyyppi: 'viite', kuvaus: 'taulukon rankingissa ei ole ampujia' }],
    huomiot: [...malli.varoitukset],
    laskurit: {
      osallistujia: new Set(malli.ranking.tulokset.map((t) => t.nimi)).size,
      tuloksellisia: malli.ranking.tulokset.length,
      viitteessa: malli.viite.length,
      tasmaa
    }
  };
}

// Kirjoitus: kauden kilpailurivi päivitetään paikallaan, rankingin kisat ja tulokset korvataan, ja kaudesta tulee
// taulukkokausi (RANKING_LAHDE = TAULUKKO). Tietokantakausi (RANKING_LAHDE = TIETOKANTA) ohitetaan ilman korvaa-valintaa
// ({ ohitettu }); ennen lähdeasetusta tuotu ja tietokannassa muokattu kausi (muokkaaja ei tuonti, tai muutosloki) on virhe.
export async function lataaRanking(asiakas, malli, { korvaa = false } = {}) {
  const k = malli.kilpailu;
  if (!k.rekisteriId) throw new Error('Rekisterin id puuttuu');
  const kilpailu = {
    id: k.rekisteriId,
    nimi: k.nimi || malli.lahde.taulukonNimi || k.rekisteriId,
    tyyppi: 'RANKING',
    alku: isoPaiva(k.alku),
    loppu: isoPaiva(k.loppu),
    paikka: k.paikka || null,
    piilotettu: k.piilotettu,
    testi: false,
    joukkuekisa: false,
    sheet_id: malli.lahde.sheetId,
    // Tuotu kausi on taulukkokausi: taulukko on muokkauspaikka ja käsin ajettu tuonti päivittää kopion.
    asetukset: JSON.stringify({ ...(k.asetukset || {}), RANKING_LAHDE: 'TAULUKKO' })
  };
  await asiakas.query('begin');
  try {
    const toinen = await asiakas.query('select id from kilpailu where sheet_id = $1 and id <> $2', [kilpailu.sheet_id, kilpailu.id]);
    if (toinen.rows[0]) throw new Error(`taulukko on jo kisalla ${toinen.rows[0].id}`);
    // Rivi lukitaan: hallinnan tallennukset (tallennaKisa, tallennaRanking) lukitsevat saman rivin, joten lähteen vaihto
    // ei voi jäädä tämän tuonnin alle.
    const { rows: [nyky] } = await asiakas.query('select tyyppi, sheet_id, asetukset from kilpailu where id = $1 for update', [kilpailu.id]);
    // Sama id kisalla, joka ei ole ranking: ei muuteta rankingiksi (sen osallistujat ja tulokset jäisivät irralleen).
    if (nyky && nyky.tyyppi !== 'RANKING') {
      throw new Error(`id on tietokannassa kisalla, jonka tyyppi on ${nyky.tyyppi}: ei korvata rankingilla`);
    }
    // Kausi, jonka lähde on tietokanta, muokataan hallinnassa: tuonti ei koske siihen ilman korvaa-valintaa.
    if (nyky && rankingLahde(nyky) === 'TIETOKANTA' && !korvaa) {
      await asiakas.query('rollback');
      return { kilpailuId: kilpailu.id, osallistujia: 0, tuloksia: 0, varoitukset: [], ohitettu: 'kauden lähde on tietokanta (RANKING_LAHDE)' };
    }
    // Osittainen luku (välilehti nimetty uudelleen, otsikkorivi muutettu) ei saa tyhjentää kautta.
    if (!malli.ranking.kisat.length || !malli.lahde.paavalilehti) {
      throw new Error(`taulukosta ei saatu ${malli.ranking.kisat.length ? 'TULOKSET-välilehteä' : 'yhtään kisaa (KISAT)'}: tietokannan kopiota ei korvata`);
    }
    // Ennen lähdeasetusta tuodun kauden muokkauksia ei korvata. Kun RANKING_LAHDE = TAULUKKO, taulukko on muokkauspaikka.
    if (nyky && nyky.asetukset?.RANKING_LAHDE !== 'TAULUKKO' && !korvaa) {
      const { rows: [m] } = await asiakas.query(`select
          (select count(*)::int from ranking_tulos where kilpailu_id = $1 and muokkaaja <> 'tuonti') as tulokset,
          (select count(*)::int from ranking_kisa where kilpailu_id = $1 and muokkaaja <> 'tuonti') as kisat,
          (select count(*)::int from muutosloki where kilpailu_id = $1) as loki`, [kilpailu.id]);
      const osat = [m.tulokset ? `${m.tulokset} tulosta muokattu` : '', m.kisat ? `${m.kisat} kisaa muokattu` : '',
        m.loki ? `${m.loki} muutoslokin riviä` : ''].filter(Boolean);
      if (osat.length) throw new Error(`muokattu tietokannassa tuonnin jälkeen (${osat.join(', ')}): ei korvata ilman korvaa-valintaa`);
    }
    const sarakkeet = Object.keys(kilpailu);
    await asiakas.query(
      `insert into kilpailu (${sarakkeet.join(', ')}) values (${sarakkeet.map((_, i) => `$${i + 1}`).join(', ')})
       on conflict (id) do update set ${sarakkeet.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')}`,
      sarakkeet.map((c) => kilpailu[c])
    );
    await asiakas.query('delete from ranking_kisa where kilpailu_id = $1', [kilpailu.id]);
    for (const kisa of malli.ranking.kisat) {
      const s = Object.keys(kisa);
      await asiakas.query(`insert into ranking_kisa (kilpailu_id, ${s.join(', ')}) values ($1, ${s.map((_, i) => `$${i + 2}`).join(', ')})`,
        [kilpailu.id, ...s.map((c) => kisa[c])]);
    }
    const t = malli.ranking.tulokset;
    for (let alku = 0; alku < t.length; alku += 500) {
      const pala = t.slice(alku, alku + 500);
      const arvot = [];
      const paikat = pala.map((r) => `(${[kilpailu.id, r.koodi, r.nimi, r.sarja, r.seura, r.tulos, r.rivi].map((x) => { arvot.push(x); return `$${arvot.length}`; }).join(', ')})`);
      await asiakas.query(`insert into ranking_tulos (kilpailu_id, koodi, nimi, sarja, seura, tulos, rivi) values ${paikat.join(', ')}`, arvot);
    }
    await asiakas.query('commit');
  } catch (virhe) {
    await asiakas.query('rollback').catch(() => {});
    throw virhe;
  }
  return { kilpailuId: kilpailu.id, osallistujia: 0, tuloksia: malli.ranking.tulokset.length, varoitukset: [] };
}

// Tietokannan ranking samalla polulla kuin julkinen API (lueKisa → kisanValilehdet) verrattuna taulukon rankingiin.
export async function vertaaRankingTietokantaan(asiakas, malli, kilpailuId) {
  let jono = Promise.resolve();
  const kysy = (sql, parametrit) => {
    const tulos = jono.then(() => asiakas.query(sql, parametrit)).then((r) => r.rows);
    jono = tulos.catch(() => {});
    return tulos;
  };
  const kisa = await lueKisa(kysy, kilpailuId);
  const nimi = `RANKING_${rankingVuosi(kisa.kilpailu.alku)}`;
  const { csvByName } = kisanValilehdet(kisa, [nimi, 'KISAT']);
  const laskettu = csvByName[nimi] ? parsiRanking(parseCsvRows(csvByName[nimi])).ampujat : [];
  const { tasmaa, virheet } = vertaaRankingeja(malli.viite, laskettu, 'tietokanta');
  if (!csvByName.KISAT) virheet.push({ tyyppi: 'tietokanta: KISAT', kuvaus: 'välilehteä ei muodostunut' });
  return { ok: virheet.length === 0, tasmaa, sijatTasmaa: tasmaa, sijaKentta: 'sija', virheet, ranking: true };
}
