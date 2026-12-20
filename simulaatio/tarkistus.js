// Kisasimulaattorin lopputarkistus: taulukon kortit ja pääsivun tulokset kisan totuutta vasten, laitteiden
// lähettämättömät kortit, linjan tila, MOBIILI_LOKI:n huomautukset ja Googlen kiintiö. Palauttaa raportin
// { virheet: [teksti], huomiot: [teksti], tilastot }; tyhjä virhelista = kisa meni oikein.
import { lueKorttiRivi } from '../api/_lib/kirjausData.js';

const KIINTIO_MINUUTISSA = 60;

export function tarkistaKisa(sim) {
  const { kisa, taulukko } = sim;
  const virheet = [];
  const huomiot = [];
  const loki = taulukko.rivit('MOBIILI_LOKI').slice(1);
  // Kortit, joiden ero todellisesta on selitetty (ihmisen virhe tai lokissa toimistolle); niiden pääsivun tulos verrataan korttiin.
  const selitetyt = new Set();
  const korttiTulokset = {};

  // 1. Kortit: jokainen ampuja jokaisella radalla, merkit = totuus.
  for (let s = 1; s <= kisa.radat; s++) {
    const kortit = new Map();
    taulukko.rivit(`MOBIILI Rata ${s}`).slice(1).forEach((r) => {
      const k = lueKorttiRivi(r);
      if (k && k.versio > 0) kortit.set(k.nro, k);
    });
    korttiTulokset[s] = kortit;
    const paperilla = new Set(sim.kirjaajat[s - 1]?.paperilla || []);
    for (const [nro, oikea] of Object.entries(kisa.totuus[s])) {
      const k = kortit.get(Number(nro));
      // Paperilla ammuttu: mobiilikortti saa olla kesken, mutta sen merkinnät ovat oikein.
      if (paperilla.has(Number(nro))) {
        const vaarat = [...(k?.merkit || '')].map((m, i) => (m !== '-' && m !== oikea[i] ? i : -1)).filter((i) => i >= 0);
        const selitys = vaarat.map((i) => selitaEro(sim, loki, s, Number(nro), i, k.merkit[i], oikea[i]));
        if (vaarat.length > 0 && selitys.every(Boolean)) huomiot.push(`Rata ${s}, ampuja ${nro} (paperilla): mobiilikortilla ${vaarat.length} väärää merkintää: ${[...new Set(selitys)].join('; ')}`);
        else if (vaarat.length > 0) virheet.push(`Rata ${s}, ampuja ${nro} (paperilla): mobiilikortilla ${vaarat.length} väärää merkintää`);
        continue;
      }
      if (!k) {
        // Keskeyttänyt ennen ensimmäistä kiekkoa: korttia ei synny.
        if (oikea !== '-'.repeat(25)) virheet.push(`Rata ${s}, ampuja ${nro}: korttia ei ole taulukossa`);
      } else if (k.merkit !== oikea) {
        const erot = [...oikea].map((m, i) => (k.merkit[i] !== m ? i : -1)).filter((i) => i >= 0);
        const teksti = erot.map((i) => `${i + 1}:${k.merkit[i]}≠${oikea[i]}`).join(', ');
        const selitys = erot.map((i) => selitaEro(sim, loki, s, Number(nro), i, k.merkit[i], oikea[i]));
        if (selitys.every(Boolean)) {
          huomiot.push(`Rata ${s}, ampuja ${nro}: kortti eroaa todellisesta (${teksti}): ${[...new Set(selitys)].join('; ')}`);
          selitetyt.add(`${s}:${nro}`);
        } else virheet.push(`Rata ${s}, ampuja ${nro}: taulukon kortti eroaa todellisesta (${teksti})`);
      }
    }
    for (const nro of kortit.keys()) {
      if (!kisa.totuus[s][nro]) virheet.push(`Rata ${s}: kortti ampujalle ${nro}, joka ei ammu tällä radalla`);
    }
  }

  // 2. Pääsivun tulokset (SUORAAN): tulossarake s = osumat.
  const paa = taulukko.rivit('OSALLISTUJAT+TULOKSET');
  const otsikko = paa[0].map(String);
  if (sim.asetukset.suoraan !== false) {
    for (let s = 1; s <= kisa.radat; s++) {
      const c = otsikko.indexOf(String(s));
      for (const [nro, oikea] of Object.entries(kisa.totuus[s])) {
        const rivi = paa.find((r, i) => i > 0 && Number(r[0]) === Number(nro));
        // Kesken jäänyt kortti (keskeyttänyt) ei tuota tulosta.
        const odotettu = oikea.includes('-') ? '' : [...oikea].filter((m) => m === 'X').length;
        const kortti = korttiTulokset[s].get(Number(nro))?.merkit;
        const korttiTulos = kortti && !kortti.includes('-') ? [...kortti].filter((m) => m === 'X').length : '';
        const arvo = sim.paperiTulokset?.[s]?.[nro] ?? (selitetyt.has(`${s}:${nro}`) ? korttiTulos : odotettu);
        if ((rivi?.[c] ?? '') !== arvo) virheet.push(`Pääsivu, ampuja ${nro}, sarake ${s}: tulos ${JSON.stringify(rivi?.[c] ?? '')}, pitäisi olla ${arvo}`);
      }
    }
  }

  // 3. Laitteet: haltijalla ei lähettämättömiä, linja valmis.
  for (const k of sim.kirjaajat) {
    const laite = k.laite;
    if (laite.lahettamatta() > 0) virheet.push(`Rata ${k.sarake}: laitteella ${laite.tunnus} jäi ${laite.lahettamatta()} korttia lähettämättä`);
    if (!laite.tila.haltija && !laite.tila.paperilla) virheet.push(`Rata ${k.sarake}: viimeinen laite ${laite.tunnus} ei ole radan haltija`);
    if (laite.kohta() && !laite.tila.paperilla) virheet.push(`Rata ${k.sarake}: linja ei ole valmis (seuraava ${JSON.stringify(laite.kohta())})`);
  }

  // 4. Loki: huomautukset ryhmiteltyinä (ristiriidat ja estetyt tulokset kilpailutoimistolle).
  const huom = new Map();
  for (const r of loki) {
    const teksti = String(r[7] || '').replace(/\d+/g, 'N');
    if (teksti) huom.set(teksti, (huom.get(teksti) || 0) + 1);
  }
  for (const [teksti, n] of huom) {
    if (/EI KIRJOITETTU|EPÄONNISTUI/.test(teksti)) virheet.push(`Loki: ${n} × ${teksti}`);
    else huomiot.push(`Loki: ${n} × ${teksti}`);
  }

  // 5. Kiintiö: Google torjui pyyntöjä (429), koska tili teki yli 60 lukua tai kirjoitusta minuutissa. Kirjaus kestää
  // sen (laite yrittää myöhemmin), mutta kortit viivästyvät; ilman rajaa ajetussa simulaatiossa huiput näkyvät suoraan.
  const kiintio = taulukko.kiintionHuiput();
  if (taulukko.virheita.kiintioYlitys > 0) huomiot.push(`Kiintiö: Google torjui ${taulukko.virheita.kiintioYlitys} pyyntöä (yli 60 minuutissa yhdellä tilillä)`);
  for (const t of kiintio) {
    if (t.luvut > KIINTIO_MINUUTISSA || t.kirjoitukset > KIINTIO_MINUUTISSA) {
      huomiot.push(`Kiintiö: kirjuritili ${t.tili + 1} teki ${t.luvut} lukua ja ${t.kirjoitukset} kirjoitusta minuutissa (raja ${KIINTIO_MINUUTISSA})`);
    }
  }

  const tilastot = {
    kesto: `${Math.round(sim.kesto / 60000)} min`,
    laitteita: sim.laitteita,
    lokirivejä: loki.length,
    kiintio,
    googleVirheita: taulukko.virheita
  };
  return { virheet, huomiot, tilastot, tapahtumat: [...sim.tapahtumat, ...sim.kirjaajat.flatMap((k) => [k.laite, ...(k.vanhat || [])]).flatMap((l) => l.tapahtumat)] };
}

// Kortin kiekon i ero todellisesta, jonka järjestelmä on hoitanut suunnitellusti tai joka on ihmisen virhe. Palauttaa
// selityksen tai '' (selittämätön = järjestelmän virhe).
function selitaEro(sim, loki, sarake, nro, i, taulukossa, oikea) {
  // Käsikirjoituksen tahallinen, korjaamaton virhe (korvattu laite välitti sen haltijalle täydennyksenä).
  if (sim.tunnetutVirheet.some((v) => v.sarake === sarake && v.nro === nro && v.i === i && v.merkki === taulukossa)) {
    return 'kirjaajan korjaamaton virhe';
  }
  // Korvattu laite toi oikean merkinnän, mutta taulukon merkintä jäi: ristiriita on lokissa kilpailutoimistolle.
  const lokissa = loki.some((r) => Number(r[1]) === sarake && Number(r[2]) === nro && /^KORVATTU/.test(String(r[7]))
    && String(r[6])[i] === oikea);
  if (lokissa) return 'ristiriita lokissa (KORVATTU LAITE), toimisto tarkistaa';
  // Oikea merkintä (esim. kirjaajan korjaus) jäi korvatulle laitteelle, joka ei palannut verkkoon.
  const k = sim.kirjaajat[sarake - 1];
  const jai = (k.vanhat || []).some((l) => !l.tila.kortit[nro]?.lahetetty && l.tila.kortit[nro]?.merkit[i] === oikea);
  if (jai) return 'korjaus jäi korvatulle laitteelle, joka ei palannut verkkoon';
  return '';
}
