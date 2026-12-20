// Ryhmäpuhelimen korttilogiikka (Sporting / FITASC / ESP): kortti per (layout, ampuja), kiekot asemittain.
// Kortti: { layout, nro, merkit (X/O/-, layoutin kiekkojen verran), versio, lahetetty, kuitatut (puhelimen asemien
// tunnukset, jotka ampuja on hyväksynyt), hyvaksytty (ms, true tai null: kaikki asemat hyväksytty), tapahtumat
// (toimintahäiriöt ja varoitukset tekstinä, tapahtumat.js; puuttuu = ei tapahtumia) }.
// Kortit ovat oliossa avaimella "<layout>:<nro>". Puhtaat funktiot (ryhma.test.js).
import { uusiVersio } from './kortit.js';
import { hairiot, jasennaTapahtumat, lisaa, tapahtumaTeksti } from './tapahtumat.js';
import { ensimmainenAuki, palautaTaulukosta, taytaPoistetut, tyhjennaAloittamaton } from './poistetut.js';

export const korttiAvain = (layout, nro) => `${layout}:${nro}`;
export const tyhjat = (kohteita) => '-'.repeat(kohteita);
export const osumat = (merkit) => [...merkit].filter((m) => m === 'X').length;
export const taytetyt = (merkit) => [...merkit].filter((m) => m !== '-').length;

export const merkitOf = (kortit, layout, nro) => kortit[korttiAvain(layout.nro, nro)]?.merkit || tyhjat(layout.kohteita);

// Ampujan kiekkoja auki välillä (ampumatta, eikä kiekkoa ole poistettu kaikilta: layout.poistetut, src/kirjaus/poistetut.js).
const valillaAuki = (kortit, layout, nro, { alku, loppu }) => ensimmainenAuki(merkitOf(kortit, layout, nro), alku, loppu, layout.poistetut) !== -1;

// Aseman kiekot kortilla: { alku, loppu } (loppu ei mukana).
export function asemanVali(layout, asema) {
  const alku = layout.asemat.slice(0, asema).reduce((s, a) => s + a.kohteita, 0);
  return { alku, loppu: alku + (layout.asemat[asema]?.kohteita || 0) };
}

// Layoutin asemajako ("10,8,7", sama kuin api/_lib/kirjausRyhma.js asemaJako): lähtee kortin mukana.
export const asemaJako = (layout) => layout.asemat.map((a) => a.kohteita).join(',');

// Ampumajärjestys siirrettynä k paikkaa: aloittaja siirtyy yhdellä per layoutin kierros (kuten paperikortissa,
// ScoringLib ScoreCardFill.rotateShooters) ja per asema (asemanSiirto). k = 0 tai puuttuva: numerojärjestys.
export function kierrata(ampujat, kierros) {
  const k = ampujat.length && Number.isInteger(kierros) && kierros > 0 ? kierros % ampujat.length : 0;
  return [...ampujat.slice(k), ...ampujat.slice(0, k)];
}

// Ryhmän layoutit ammuntajärjestyksessä: aikataulun kierroksen mukaan, aikataulusta puuttuvat lopussa numerojärjestyksessä.
export function layoutJarjestys(layoutit) {
  return [...(layoutit || [])].sort((a, b) => (a.kierros ?? 999) - (b.kierros ?? 999) || a.nro - b.nro);
}

// Layoutin tilanne: { valmiit (kaikki kiekot merkitty), hyvaksytyt, ampujia }. Keskeyttäneitä ei odoteta (heillä ei ole
// hyväksyntää), paitsi jos heidän korttinsa on jo hyväksytty.
export function layoutinTila(layout, ampujat, kortit, keskeyttaneet = []) {
  let valmiit = 0;
  let hyvaksytyt = 0;
  const mukana = ampujat.filter((a) => !keskeyttaneet.includes(a.nro) || kortit[korttiAvain(layout.nro, a.nro)]?.hyvaksytty);
  for (const a of mukana) {
    const kortti = kortit[korttiAvain(layout.nro, a.nro)];
    if (kortti && taytetyt(kortti.merkit) === layout.kohteita) valmiit++;
    if (kortti?.hyvaksytty) hyvaksytyt++;
  }
  return { valmiit, hyvaksytyt, ampujia: mukana.length };
}

export const layoutHyvaksytty = (layout, ampujat, kortit, keskeyttaneet = []) => {
  const t = layoutinTila(layout, ampujat, kortit, keskeyttaneet);
  return t.ampujia > 0 && t.hyvaksytyt === t.ampujia;
};

// Ensimmäinen layout, jota ei ole vielä hyväksytty kokonaan (muuten viimeinen).
export function aloitusLayout(jarjestys, ampujat, kortit, keskeyttaneet = []) {
  return jarjestys.find((l) => !layoutHyvaksytty(l, ampujat, kortit, keskeyttaneet)) || jarjestys[jarjestys.length - 1] || null;
}

// Puhelimen asemat (näkymä): [{ id, alku, loppu, kohteita, osat: [{ alku, loppu, siirto, nimi }] }]. Oletuksena taulukon
// asemat, kukin yhtenä osana. FITASC-layoutissa (yksi taulukon asema, ohjelma RATAn_OHJELMA-avaimesta) asemat ovat
// ohjelman pisteet 1..n: ensin sinkut, sitten tuplat, joissa ampumajärjestys siirtyy yhdellä (siirto 1).
// Kortin kiekot ja tallennus pysyvät taulukon asemittain. Muistissa layout-oliota kohden.
const pisteMuisti = new WeakMap();
export function pisteet(layout) {
  if (!pisteMuisti.has(layout)) pisteMuisti.set(layout, laskePisteet(layout));
  return pisteMuisti.get(layout);
}

function laskePisteet(layout) {
  if (layout.compak) return compakPisteet(layout);
  if (layout.ohjelma?.length && layout.asemat.length === 1
    && layout.ohjelma.reduce((s, p) => s + p.sinkut + 2 * p.tuplat, 0) === layout.kohteita) {
    let alku = 0;
    return layout.ohjelma.map((p, k) => {
      const osat = [];
      if (p.sinkut) osat.push({ alku, loppu: alku + p.sinkut, siirto: 0, nimi: 'sinkut' });
      const tuplaAlku = alku + p.sinkut;
      if (p.tuplat) osat.push({ alku: tuplaAlku, loppu: tuplaAlku + 2 * p.tuplat, siirto: p.sinkut ? 1 : 0, nimi: 'tuplat' });
      const piste = { id: String(k + 1), alku, loppu: tuplaAlku + 2 * p.tuplat, kohteita: p.sinkut + 2 * p.tuplat, osat };
      alku = piste.loppu;
      return piste;
    });
  }
  return layout.asemat.map((a, k) => {
    const { alku, loppu } = asemanVali(layout, k);
    return { id: a.id, alku, loppu, kohteita: a.kohteita, osat: [{ alku, loppu, siirto: 0, nimi: null }] };
  });
}

// --- Compak ryhmittäin ---
// layout.compak = { sarjat: [1, 1, 1, 2], jarjestys: [nro, ...] } (API antaa sarjat RATAn_OHJELMA-avaimesta, puhelin lisää
// ryhmän järjestyksen, compakLayout). Kortti on radan 5 asemaa × 5 kiekkoa (pisteet), mutta puhelin etenee kierroksittain
// (FITASC Compak Sporting): kierroksella r ampuja p (järjestyksessä) on paikalla (p + r) mod m, m = max(5, ampujia);
// paikat 0–4 ovat asemat 1–5 ja 5.. odottaa (6. ampuja aseman 1 takana). Sääntökirjan mukaan (oletus) paikkoja on aina
// vähintään 6, joten alle 6 ampujan ryhmässäkin asemalta 5 lähtevä odottaa kierroksen ennen asemaa 1; ryhmä voi valita
// puhelimessa suoran siirron (compak.odotus false, RyhmaKirjaus.jsx): m = max(5, ampujia), asemalta 5 suoraan asemalle 1. Kierroksella linjan ampujat ampuvat
// vuorotellen yhden sarjan (yksittäinen tai tupla) asemajärjestyksessä 1 → 5, kuten ratalaitteen linja (linja.js).
// Kun kaikki ovat ampuneet asemansa 5 kiekkoa, ampujat hyväksyvät asemansa ja siirtyvät asemaa eteenpäin.
export const COMPAK_ASEMIA = 5;
export const onCompak = (layout) => Boolean(layout?.compak);

function compakPisteet(layout) {
  const per = Math.floor(layout.kohteita / COMPAK_ASEMIA) || 1;
  const annetut = Array.isArray(layout.compak.sarjat) ? layout.compak.sarjat : [];
  const sarjat = annetut.reduce((a, b) => a + b, 0) === per ? annetut : Array(per).fill(1);
  return Array.from({ length: COMPAK_ASEMIA }, (_, k) => {
    const alku = k * per;
    let i = alku;
    const osat = sarjat.map((n) => {
      const osa = { alku: i, loppu: i + n, siirto: 0, nimi: n === 2 ? 'tupla' : 'yksittäinen' };
      i += n;
      return osa;
    });
    return { id: String(k + 1), alku, loppu: alku + per, kohteita: per, osat };
  });
}

// Ryhmän järjestys Compak-layoutiin: aloittaja siirtyy yhdellä per layoutin kierros (kuten muissa ryhmälajeissa).
// Järjestykseen kuuluvat myös ne, joilla on jo merkintöjä tällä layoutilla (kortit), vaikka heidät on siirretty
// ryhmästä kesken layoutin: muiden asemat eivät silloin vaihdu kesken kierron.
// Keskeyttänyt (keskeyttaneet) jää pois layouteilta, joilla hänellä ei ole merkintöjä: myöhemmällä layoutilla ryhmä
// kiertää ilman häntä, eikä hänen asemansa jää tyhjäksi. Kesken layoutin keskeyttänyt pitää paikkansa sillä layoutilla.
export function compakLayout(layout, ampujat, kortit = {}, keskeyttaneet = []) {
  if (!layout?.compak) return layout;
  const nrot = new Set(ampujat.map((a) => a.nro).filter((nro) => !keskeyttaneet.includes(nro)));
  for (const k of Object.values(kortit || {})) {
    if (k?.layout === layout.nro && Number.isInteger(k.nro) && /[XO]/.test(k.merkit || '')) nrot.add(k.nro);
  }
  const kaikki = [...nrot].sort((a, b) => a - b).map((nro) => ({ nro }));
  return { ...layout, compak: { ...layout.compak, jarjestys: kierrata(kaikki, layout.kierros).map((a) => a.nro) } };
}

const compakPaikkoja = (layout) => Math.max(layout.compak.odotus === false ? COMPAK_ASEMIA : COMPAK_ASEMIA + 1, layout.compak.jarjestys?.length || 0);

// Ampujan asema (0–4) Compak-kierroksella, tai null (odottaa tai ei ryhmässä).
export function compakAsema(layout, kierros, nro) {
  const p = (layout.compak.jarjestys || []).indexOf(nro);
  if (p === -1) return null;
  const paikka = (p + kierros) % compakPaikkoja(layout);
  return paikka < COMPAK_ASEMIA ? paikka : null;
}

// Puhelimen vaiheet: Compakissa kierrokset [{ id, kohteita, kierros: true }], muuten asemat (pisteet).
export function vaiheet(layout) {
  if (!onCompak(layout)) return pisteet(layout);
  const per = pisteet(layout)[0]?.kohteita || 0;
  return Array.from({ length: compakPaikkoja(layout) }, (_, r) => ({ id: String(r + 1), kohteita: per, kierros: true }));
}

// Ampujan kiekot vaiheessa: { alku, loppu, asema (kortin aseman indeksi), id } tai null (Compakissa odottaa).
export function ampujanVali(layout, vaihe, nro) {
  const asema = onCompak(layout) ? compakAsema(layout, vaihe, nro) : vaihe;
  const p = asema === null ? null : pisteet(layout)[asema];
  return p ? { alku: p.alku, loppu: p.loppu, asema, id: p.id } : null;
}

// Vaihe, jossa ampuja ampuu kiekon i (perumisen jälkeen näkymä siirtyy sinne).
export function vaiheKiekolle(layout, nro, i) {
  const asema = pisteKiekolle(layout, i);
  if (!onCompak(layout)) return asema;
  const p = (layout.compak.jarjestys || []).indexOf(nro);
  const m = compakPaikkoja(layout);
  return p === -1 ? 0 : (((asema - p) % m) + m) % m;
}

// Vaiheen ampujat näytön järjestyksessä: Compakissa asemat 1–5, sitten odottava; muuten annettu järjestys.
export function vaiheenJarjestys(layout, vaihe, ampujat) {
  if (!onCompak(layout)) return ampujat;
  const paikka = (a) => compakAsema(layout, vaihe, a.nro) ?? COMPAK_ASEMIA + (layout.compak.jarjestys || []).indexOf(a.nro) + 1;
  return [...ampujat].sort((a, b) => paikka(a) - paikka(b));
}

// Puhelimen aseman indeksi kiekolle i.
export function pisteKiekolle(layout, i) {
  const p = pisteet(layout);
  const k = p.findIndex((x) => i < x.loppu);
  return k === -1 ? Math.max(0, p.length - 1) : k;
}

// Asemien ammuntajärjestys (indeksit): lähtöasemalta (aikataulun "asema S", layout.alkuasema) loppuun ja alusta sen eteen.
export function asemaJarjestys(layout) {
  if (onCompak(layout)) return vaiheet(layout).map((_, k) => k);
  const p = pisteet(layout);
  const alku = Math.max(0, p.findIndex((x) => String(x.id) === String(layout.alkuasema ?? '')));
  return p.map((_, k) => (alku + k) % p.length);
}

// Aseman ampumajärjestyksen siirto: layoutin kierros + aseman paikka ammuntajärjestyksessä (kuten paperikortissa).
export function asemanSiirto(layout, asema) {
  if (onCompak(layout)) return 0;
  return (layout.kierros || 0) + Math.max(0, asemaJarjestys(layout).indexOf(asema));
}

// Asema on kesken, kun jollakulla (keskeyttämättömällä) on siinä tyhjä kiekko tai hyväksymätön tulos.
export const asemaKesken = (layout, asema, ampujat, kortit, keskeyttaneet = []) => ampujat.some((amp) => {
  const vali = ampujanVali(layout, asema, amp.nro);
  return vali && !keskeyttaneet.includes(amp.nro)
    && (valillaAuki(kortit, layout, amp.nro, vali) || !asemaKuitattu(kortit, layout, amp.nro, asema));
});

// Vaihe ammuttu: jokaisella mukana olevalla on vaiheen kiekot merkitty.
export const vaiheAmmuttu = (layout, vaihe, ampujat, kortit) => ampujat.every((amp) => {
  const vali = ampujanVali(layout, vaihe, amp.nro);
  return !vali || !valillaAuki(kortit, layout, amp.nro, vali);
});

// Compak: muut kuin nykyinen kierros, jotka on ammuttu mutta joilta puuttuu hyväksyntä (myöhäinen korjaus poisti sen),
// hyväksytään uudelleen itsestään; puhelin pysyy nykyisellä kierroksella. Palauttaa kortit (sama olio, jos mitään ei hyväksytty).
export function kuittaaKorjatutKierrokset(layout, nykyinen, ampujat, kortit, keskeyttaneet = [], nyt = Date.now()) {
  if (!onCompak(layout)) return kortit;
  const mukana = ampujat.filter((a) => !keskeyttaneet.includes(a.nro));
  let tulos = kortit;
  vaiheet(layout).forEach((_, r) => {
    if (r === nykyinen || !vaiheAmmuttu(layout, r, mukana, tulos)) return;
    for (const a of mukana) if (!asemaKuitattu(tulos, layout, a.nro, r)) tulos = kuittaaAsema(tulos, layout, a.nro, r, nyt);
  });
  return tulos;
}

// Ensimmäinen kesken oleva asema ammuntajärjestyksessä (muuten viimeinen). Tyhjä layout avautuu lähtöasemalta.
export function aloitusAsema(layout, ampujat, kortit, keskeyttaneet = []) {
  const jarjestys = asemaJarjestys(layout);
  return jarjestys.find((a) => asemaKesken(layout, a, ampujat, kortit, keskeyttaneet)) ?? jarjestys[jarjestys.length - 1] ?? 0;
}

// Seuraava kesken oleva asema ammuntajärjestyksessä nykyisen jälkeen (kiertäen), tai null.
export function seuraavaAsema(layout, asema, ampujat, kortit) {
  const jarjestys = asemaJarjestys(layout);
  const i = jarjestys.indexOf(asema);
  for (let k = 1; k < jarjestys.length; k++) {
    const a = jarjestys[(i + k) % jarjestys.length];
    if (asemaKesken(layout, a, ampujat, kortit)) return a;
  }
  return null;
}

// Ampujan ensimmäinen merkitsemätön kiekko välillä (kaikilta poistetut ohitetaan), tai -1.
const kesken = (layout, nro, kortit, { alku, loppu }) => ensimmainenAuki(merkitOf(kortit, layout, nro), alku, loppu, layout.poistetut);

// Aseman osa, jota ammutaan: ensimmäinen, jossa jollakulla on tyhjä kiekko (FITASC: sinkut ennen tuplia). Ampujat
// aseman järjestyksessä; osan järjestys siirtyy osan siirron verran. Palauttaa { osa, mukana } tai null (asema valmis).
function nykyinenOsa(layout, asema, ampujat, kortit, keskeyttaneet) {
  for (const osa of pisteet(layout)[asema]?.osat || []) {
    // Siirto ammuvien kesken: keskeyttänyt ei vie aloittajan paikkaa.
    const mukana = kierrata(ampujat.filter((a) => !keskeyttaneet.includes(a.nro)), osa.siirto);
    if (mukana.some((a) => kesken(layout, a.nro, kortit, osa) !== -1)) return { osa, mukana };
  }
  return null;
}

// Kiekon i osa asemalla: { alku, loppu, siirto, nimi }.
export function kohdanOsa(layout, asema, i) {
  const osat = pisteet(layout)[onCompak(layout) ? pisteKiekolle(layout, i) : asema]?.osat || [];
  return osat.find((o) => i >= o.alku && i < o.loppu) || osat[0] || null;
}

// Seuraavaksi merkittävä kiekko asemalla: valitun ampujan ensimmäinen tyhjä kiekko asemalla (kirjaaja valitsi hänet,
// myös FITASCin tuplat ennen muiden sinkkuja), muuten ammuttavan osan ensimmäinen ampuja (järjestyksessä valitusta
// eteenpäin), jolla on siinä tyhjä kiekko. Palauttaa { nro, i } tai null (asema valmis).
export function seuraavaKohta(layout, asema, ampujat, kortit, valittu = null, keskeyttaneet = []) {
  if (onCompak(layout)) return compakKohta(layout, asema, ampujat, kortit, valittu, keskeyttaneet);
  const nyt = nykyinenOsa(layout, asema, ampujat, kortit, keskeyttaneet);
  if (!nyt) return null;
  if (valittu !== null && !keskeyttaneet.includes(valittu) && ampujat.some((a) => a.nro === valittu)) {
    const i = kesken(layout, valittu, kortit, pisteet(layout)[asema]);
    if (i !== -1) return { nro: valittu, i };
  }
  const { osa, mukana } = nyt;
  const alkuI = Math.max(0, mukana.findIndex((a) => a.nro === valittu));
  for (let k = 0; k < mukana.length; k++) {
    const { nro } = mukana[(alkuI + k) % mukana.length];
    const i = kesken(layout, nro, kortit, osa);
    if (i !== -1) return { nro, i };
  }
  return null;
}

// Compak-kierroksen seuraava kiekko: valitun ampujan ensimmäinen tyhjä asemallaan, muuten sarja kerrallaan asemat 1 → 5.
function compakKohta(layout, kierros, ampujat, kortit, valittu, keskeyttaneet) {
  const mukana = ampujat.filter((a) => !keskeyttaneet.includes(a.nro)).map((a) => a.nro);
  if (valittu !== null && mukana.includes(valittu)) {
    const vali = ampujanVali(layout, kierros, valittu);
    const i = vali ? kesken(layout, valittu, kortit, vali) : -1;
    if (i !== -1) return { nro: valittu, i };
  }
  const p = pisteet(layout);
  const linjalla = p.map((_, asema) => mukana.find((nro) => compakAsema(layout, kierros, nro) === asema) ?? null);
  const sarjoja = Math.max(0, ...p.map((x) => x.osat.length));
  for (let s = 0; s < sarjoja; s++) {
    for (let asema = 0; asema < p.length; asema++) {
      const nro = linjalla[asema];
      const osa = p[asema].osat[s];
      if (nro === null || !osa) continue;
      const i = kesken(layout, nro, kortit, osa);
      if (i !== -1) return { nro, i };
    }
  }
  return null;
}

// Seuraava ampuja valitun jälkeen, jolla on ammuttavassa osassa tyhjiä kiekkoja (FITASC: ampuja vaihtuu kesken aseman).
export function seuraavaAmpuja(layout, asema, ampujat, kortit, valittu, keskeyttaneet = []) {
  const nyt = nykyinenOsa(layout, asema, ampujat, kortit, keskeyttaneet);
  if (!nyt) return null;
  const { osa, mukana } = nyt;
  const i = mukana.findIndex((a) => a.nro === valittu);
  if (i === -1) return null;
  for (let k = 1; k <= mukana.length; k++) {
    const { nro } = mukana[(i + k) % mukana.length];
    if (kesken(layout, nro, kortit, osa) !== -1) return nro;
  }
  return null;
}

export const tapahtumatOf = (kortit, layout, nro) => kortit[korttiAvain(layout.nro, nro)]?.tapahtumat || '';

// Muuttaa kiekon i merkin ja/tai kortin tapahtumat (tapahtumat.js). Merkin muutos poistaa aseman hyväksynnän ja koko
// kortin hyväksynnän (ampuja hyväksyy muuttuneen tuloksen); pelkkä häiriö tai varoitus ei muuta tulosta.
function muutaKorttia({ kortit, historia }, layout, { nro, i }, { merkki, tapahtumat }, nyt) {
  const avain = korttiAvain(layout.nro, nro);
  const vanha = kortit[avain];
  const merkit = merkitOf(kortit, layout, nro);
  const vanhatTap = vanha?.tapahtumat || '';
  const uusiMerkki = merkki ?? merkit[i];
  const uudetTap = tapahtumat ?? vanhatTap;
  // Kaikilta poistettu kiekko on aina nolla: siihen ei merkitä (korjaus, peru), eikä hyväksyntä poistu.
  if (i < 0 || i >= layout.kohteita || (uusiMerkki === merkit[i] && uudetTap === vanhatTap) || layout.poistetut?.includes(i)) return { kortit, historia };
  // Kaikilta poistetut kiekot (layout.poistetut) merkitään samalla nollaksi.
  const uudet = taytaPoistetut(merkit.slice(0, i) + uusiMerkki + merkit.slice(i + 1), layout.poistetut);
  const piste = pisteet(layout)[pisteKiekolle(layout, i)];
  const tulosMuuttui = uusiMerkki !== merkit[i];
  const kuitatut = tulosMuuttui ? kuitatutOf(vanha, layout).filter((id) => id !== piste?.id) : kuitatutOf(vanha, layout);
  return {
    kortit: {
      ...kortit,
      [avain]: {
        layout: layout.nro, nro, merkit: uudet, versio: uusiVersio(vanha?.versio, nyt), lahetetty: false, kuitatut,
        hyvaksytty: tulosMuuttui ? null : (vanha?.hyvaksytty ?? null), ...(uudetTap ? { tapahtumat: uudetTap } : {})
      }
    },
    historia: [...historia, {
      layout: layout.nro, nro, i, ...(uusiMerkki !== merkit[i] ? { ennen: merkit[i] } : {}), ...(uudetTap !== vanhatTap ? { tapEnnen: vanhatTap } : {})
    }].slice(-200)
  };
}

// Asettaa merkin; merkin muutos poistaa aseman ja kortin hyväksynnän. Palauttaa { kortit, historia }.
export const merkitse = (tila, layout, kohta, merkki, nyt = Date.now()) => muutaKorttia(tila, layout, kohta, { merkki }, nyt);

// Korvaa kortin tapahtumat (varoitus, poisto); kiekko i on historiaa ja perumista varten.
export const muutaTapahtumia = (tila, layout, kohta, tapahtumat, nyt = Date.now()) => muutaKorttia(tila, layout, kohta, { tapahtumat }, nyt);

// Varoitus kiekkoon i (syy vapaaehtoinen); nolla: kiekko merkitään samalla nollaksi (toistuva varoitus). Yksi PERU
// peruu molemmat.
export const varoitus = (tila, layout, kohta, syy, nolla = false, nyt = Date.now()) => muutaKorttia(tila, layout, kohta, {
  tapahtumat: lisaa(tapahtumatOf(tila.kortit, layout, kohta.nro), { t: 'V', i: kohta.i, syy }), ...(nolla ? { merkki: 'O' } : {})
}, nyt);

// Toimintahäiriöiden laskentaväli kiekolle i: aseman kiekot (asemittain, English Sporting) tai koko kortti.
export function hairioVali(layout, i, asemittain = false) {
  if (!asemittain) return { alku: 0, loppu: Infinity };
  const p = pisteet(layout)[pisteKiekolle(layout, i)];
  return p ? { alku: p.alku, loppu: p.loppu } : { alku: 0, loppu: Infinity };
}

// Toimintahäiriö kiekossa i: rajan sisällä kiekko jää uusittavaksi (H), rajan yli se merkitään nollaksi (N).
// asemittain: raja koskee kiekon asemaa (English Sporting), muuten koko korttia.
export function hairio(tila, layout, kohta, raja, nyt = Date.now(), asemittain = false) {
  const tap = tapahtumatOf(tila.kortit, layout, kohta.nro);
  const { alku, loppu } = hairioVali(layout, kohta.i, asemittain);
  const yli = hairiot(tap, alku, loppu) >= raja;
  return muutaKorttia(tila, layout, kohta, yli ? { merkki: 'O', tapahtumat: lisaa(tap, { t: 'N', i: kohta.i }) } : { tapahtumat: lisaa(tap, { t: 'H', i: kohta.i }) }, nyt);
}

// Peruu viimeisimmän merkinnän tai tapahtuman. Palauttaa { kortit, historia, kohta: { layout, nro, i, ennen } } tai null.
export function peru({ kortit, historia }, layoutit, nyt = Date.now()) {
  const viimeinen = historia[historia.length - 1];
  const layout = viimeinen && layoutit.find((l) => l.nro === viimeinen.layout);
  if (!layout) return null;
  let { kortit: uudet } = muutaKorttia({ kortit, historia: [] }, layout, viimeinen, { merkki: viimeinen.ennen, tapahtumat: viimeinen.tapEnnen }, nyt);
  // Ensimmäisen merkinnän peruminen: kortti ilman omia merkintöjä ja hyväksyntöjä ei näytä aloitetulta (poistettujen nollat pois).
  const avain = korttiAvain(layout.nro, viimeinen.nro);
  const kortti = uudet[avain];
  const tyhjennetty = kortti && !kortti.kuitatut?.length ? tyhjennaAloittamaton(kortti.merkit, layout.poistetut) : kortti?.merkit;
  if (kortti && tyhjennetty !== kortti.merkit) uudet = { ...uudet, [avain]: { ...kortti, merkit: tyhjennetty } };
  return { kortit: uudet, historia: historia.slice(0, -1), kohta: viimeinen };
}

// Kortin hyväksytyt asemat (tunnukset). Ennen asemakohtaista hyväksyntää hyväksytty kortti kattaa kaikki asemat.
export function kuitatutOf(kortti, layout) {
  if (!kortti) return [];
  if (kortti.hyvaksytty && !kortti.kuitatut?.length) return pisteet(layout).map((p) => p.id);
  return Array.isArray(kortti.kuitatut) ? kortti.kuitatut : [];
}

// Compakissa asema on kierros: ampujan sen kierroksen asema (odottava = kuitattu).
export const asemaKuitattu = (kortit, layout, nro, asema) => {
  const vali = ampujanVali(layout, asema, nro);
  if (!vali) return onCompak(layout);
  return kuitatutOf(kortit[korttiAvain(layout.nro, nro)], layout).includes(vali.id);
};

// Ampuja hyväksyy aseman tuloksensa (vain täysi asema). Kun kaikki asemat on hyväksytty, koko kortti on hyväksytty.
// Uusi versio, jotta hyväksyntä lähtee taulukkoon.
// Kaikilta poistetut kiekot (layout.poistetut) asemalla merkitään samalla nollaksi: kokonaan poistettu asema (heittolaite
// rikki) hyväksytään ilman merkintöjä, ja kortti syntyy, jos sitä ei vielä ole.
export function kuittaaAsema(kortit, layout, nro, asema, nyt = Date.now()) {
  const avain = korttiAvain(layout.nro, nro);
  const vali = ampujanVali(layout, asema, nro);
  const piste = vali && pisteet(layout)[vali.asema];
  if (!piste) return kortit;
  const poisAsemalla = (layout.poistetut || []).filter((i) => i >= piste.alku && i < piste.loppu);
  const alku = kortit[avain] || (poisAsemalla.length ? {
    layout: layout.nro, nro, merkit: tyhjat(layout.kohteita), versio: 0, lahetetty: true, kuitatut: [], hyvaksytty: null
  } : null);
  if (!alku) return kortit;
  const merkit = [...alku.merkit].map((m, i) => (poisAsemalla.includes(i) ? 'O' : m)).join('');
  const kortti = merkit === alku.merkit ? alku : { ...alku, merkit };
  if (kortti.merkit.slice(piste.alku, piste.loppu).includes('-')) return kortit;
  const vanhat = kuitatutOf(kortti, layout);
  if (vanhat.includes(piste.id)) return kortit;
  const kuitatut = [...vanhat, piste.id];
  const kaikki = pisteet(layout).every((p) => kuitatut.includes(p.id)) && taytetyt(kortti.merkit) === layout.kohteita;
  return { ...kortit, [avain]: { ...kortti, kuitatut, versio: uusiVersio(kortti.versio, nyt), lahetetty: false, hyvaksytty: kaikki ? nyt : null } };
}

// Kaikilta poistetut kiekot (layoutit[].poistetut) aloitetuille korteille: muuttuneet saavat uuden version ja lähtevät
// taulukkoon. Hyväksyntä pysyy: kiekon poisti kilpailutoimisto, ei ampujan tulos muuttunut kirjaajan merkinnästä.
export function sovellaPoistetut(kortit, layoutit, nyt = Date.now()) {
  let tulos = kortit;
  for (const [avain, k] of Object.entries(kortit || {})) {
    const layout = (layoutit || []).find((l) => l.nro === k.layout);
    if (!layout?.poistetut?.length || k.merkit?.length !== layout.kohteita) continue;
    const merkit = taytaPoistetut(k.merkit, layout.poistetut);
    if (merkit !== k.merkit) tulos = { ...tulos, [avain]: { ...k, merkit, versio: uusiVersio(k.versio, nyt), lahetetty: false } };
  }
  return tulos;
}

// Kilpailutoimisto palautti kiekkoja (palautetut: { [layout]: [indeksi] }, laitteen soveltamat, joita taulukossa ei enää ole):
// avauksessa kortin O niissä saa taulukon merkin. Muuttunut kortti lähtee uudella versiolla.
export function palautaPalvelimelta(kortit, palvelimen, palautetut, nyt = Date.now()) {
  let tulos = kortit;
  for (const p of palvelimen || []) {
    const indeksit = palautetut?.[p.layout];
    const avain = korttiAvain(p.layout, p.nro);
    const oma = tulos[avain];
    if (!indeksit?.length || !oma) continue;
    const merkit = palautaTaulukosta(oma.merkit, p.merkit, indeksit);
    if (merkit !== oma.merkit) tulos = { ...tulos, [avain]: { ...oma, merkit, versio: uusiVersio(oma.versio, nyt), lahetetty: false } };
  }
  return tulos;
}

// Laitteen soveltamat poistot layouteittain (tallennuksen runko): layoutien poistetut ja palautetut, kunnes avataan uudelleen.
export function laitteenPoistetut(layoutit, palautetut = {}) {
  const tulos = {};
  for (const l of layoutit || []) {
    const p = [...new Set([...(l.poistetut || []), ...(palautetut[l.nro] || [])])].sort((a, b) => a - b);
    if (p.length) tulos[l.nro] = p;
  }
  return tulos;
}

// Layoutien palautetut kiekot: vanhojen layoutien poistetut, joita uusissa ei ole ({ [layout]: [indeksi] }), lisättynä aiempiin.
export function palautetutKiekot(vanhat, uudet, aiemmat = {}) {
  const tulos = { ...aiemmat };
  for (const v of vanhat || []) {
    const u = (uudet || []).find((l) => l.nro === v.nro);
    const pois = (v.poistetut || []).filter((i) => !(u?.poistetut || []).includes(i));
    if (pois.length) tulos[v.nro] = [...new Set([...(tulos[v.nro] || []), ...pois])].sort((a, b) => a - b);
  }
  return tulos;
}

// Tallennuksen vastauksen poistetut ({ [layout]: [indeksi, ...] }) layouteille. Palauttaa { layoutit, peruttu } (peruttu:
// kiekko palautettiin, jolloin kortit haetaan uudelleen) tai null, jos mikään ei muutu.
export function paivitaPoistetut(layoutit, poistetut) {
  if (!poistetut || typeof poistetut !== 'object' || !Array.isArray(layoutit)) return null;
  let muuttui = false;
  let peruttu = false;
  const uudet = layoutit.map((l) => {
    const p = poistetut[l.nro];
    if (!Array.isArray(p)) return l;
    const vanhat = l.poistetut || [];
    const sama = vanhat.length === p.length && vanhat.every((v, i) => v === p[i]);
    if (sama) return l;
    muuttui = true;
    if (vanhat.some((i) => !p.includes(i))) peruttu = true;
    const uusi = { ...l, poistetut: p };
    if (p.length === 0) delete uusi.poistetut;
    return uusi;
  });
  return muuttui ? { layoutit: uudet, peruttu } : null;
}

// Palvelimen kortit paikallisiin (kuten kortit.js yhdistaPalvelimelta): uudempi versio voittaa, sama versio merkitään
// lähetetyksi. kaikki = avauksen koko korttilista: lähetetyksi merkitty kortti, jota taulukossa ei ole, lähetetään uudelleen.
export function yhdistaPalvelimelta(kortit, palvelimen, { kaikki = false } = {}) {
  let tulos = kortit;
  const nahdyt = new Set();
  for (const p of palvelimen || []) {
    const avain = korttiAvain(p.layout, p.nro);
    nahdyt.add(avain);
    const oma = tulos[avain];
    const palvelimelta = {
      layout: p.layout, nro: p.nro, merkit: p.merkit, versio: p.versio, lahetetty: true,
      kuitatut: Array.isArray(p.kuitatut) ? p.kuitatut : [], hyvaksytty: p.hyvaksytty ? (oma?.hyvaksytty || true) : null,
      ...(p.tapahtumat ? { tapahtumat: p.tapahtumat } : {})
    };
    const eri = p.merkit !== oma?.merkit || (p.tapahtumat || '') !== (oma?.tapahtumat || '');
    if (!oma || p.versio > oma.versio || (p.versio === oma.versio && eri)) tulos = { ...tulos, [avain]: palvelimelta };
    else if (p.versio === oma.versio && !oma.lahetetty) tulos = { ...tulos, [avain]: { ...oma, lahetetty: true } };
    else if (kaikki && p.versio < oma.versio && oma.lahetetty) tulos = { ...tulos, [avain]: { ...oma, lahetetty: false } };
  }
  if (kaikki) {
    for (const [avain, oma] of Object.entries(tulos)) {
      if (oma.lahetetty && !nahdyt.has(avain)) tulos = { ...tulos, [avain]: { ...oma, lahetetty: false } };
    }
  }
  return tulos;
}

// Lähettämättömät kortit API:n muodossa (enintään maks), asemajaon kanssa, kun layout tunnetaan. Hylätyt (ei ryhmässä
// tai layout poistettu) eivät lähde uudelleen. Sama sääntö public/kirjaus-sw.js lahetettavat.
export function lahettamattomat(kortit, maks = 60, layoutit = []) {
  return Object.values(kortit)
    .filter((k) => !k.lahetetty && !k.hylatty)
    .slice(0, maks)
    .map((k) => {
      const layout = layoutit.find((l) => l.nro === k.layout);
      return {
        layout: k.layout, nro: k.nro, merkit: k.merkit, versio: k.versio,
        ...(k.kuitatut?.length ? { kuitatut: k.kuitatut } : {}), ...(k.hyvaksytty ? { hyvaksytty: k.hyvaksytty } : {}),
        tapahtumat: k.tapahtumat || '', ...(layout ? { jako: asemaJako(layout) } : {})
      };
    });
}

// Tallennuksen vastaus: lähetetyt versiot lähetetyiksi, palvelimen uudemmat käyttöön, ryhmään kuulumattomat ja poistettujen
// layoutien kortit hylätyiksi (ne jäävät laitteelle ja lokiin, mutta eivät lähde uudelleen).
export function kuittaa(kortit, lahetetyt, { tallennetut = [], uudemmat = [], hylatyt = [] }) {
  let tulos = kortit;
  const versiot = new Map(lahetetyt.map((k) => [korttiAvain(k.layout, k.nro), k.versio]));
  for (const t of tallennetut) {
    const avain = korttiAvain(t.layout, t.nro);
    const oma = tulos[avain];
    if (oma && oma.versio === versiot.get(avain)) tulos = { ...tulos, [avain]: { ...oma, lahetetty: true } };
  }
  for (const h of hylatyt) {
    const avain = korttiAvain(h.layout, h.nro);
    const oma = tulos[avain];
    if ((h.syy === 'ryhma' || h.syy === 'layout') && oma && oma.versio === versiot.get(avain)) tulos = { ...tulos, [avain]: { ...oma, hylatty: true } };
  }
  return yhdistaPalvelimelta(tulos, uudemmat);
}

// Layoutin asemajako muuttui (asemataulukkoa korjattu): kortit sovitetaan asema kerrallaan (aseman tulossarake yhdistää
// vanhan ja uuden; lisätyt kiekot tyhjinä, poistetut pois) ja lähetetään uudelleen. vanhat = edelliset layoutit
// (merkinnät tehtiin niiden jaolla); ilman niitä pituus sovitetaan lopusta.
export function sovitaPituudet(kortit, layoutit, vanhat = [], nyt = Date.now()) {
  let tulos = kortit;
  for (const [avain, k] of Object.entries(kortit)) {
    const layout = layoutit.find((l) => l.nro === k.layout);
    if (!layout) continue;
    const vanha = vanhat.find((l) => l.nro === k.layout);
    const vanhallaJaolla = vanha && vanha.kohteita === k.merkit.length && asemaJako(vanha) !== asemaJako(layout);
    if (!vanhallaJaolla && k.merkit.length === layout.kohteita) continue;
    let merkit;
    if (vanhallaJaolla) {
      merkit = layout.asemat.map((asema) => {
        const a = vanha.asemat.findIndex((x) => x.sarake === asema.sarake);
        const osa = a === -1 ? '' : k.merkit.slice(asemanVali(vanha, a).alku, asemanVali(vanha, a).loppu);
        return osa.slice(0, asema.kohteita).padEnd(asema.kohteita, '-');
      }).join('');
    } else {
      merkit = k.merkit.length > layout.kohteita ? k.merkit.slice(0, layout.kohteita) : k.merkit.padEnd(layout.kohteita, '-');
    }
    // Tapahtumat jäävät, kun niiden kiekko on yhä kortilla (asemajaon muutoksessa kiekon paikka voi siirtyä: toimisto näkee lokista).
    const tapahtumat = tapahtumaTeksti(jasennaTapahtumat(k.tapahtumat || '').filter((x) => x.i < layout.kohteita));
    const ilman = { ...k };
    delete ilman.tapahtumat;
    tulos = { ...tulos, [avain]: { ...ilman, merkit, versio: uusiVersio(k.versio, nyt), lahetetty: false, kuitatut: [], hyvaksytty: null, ...(tapahtumat ? { tapahtumat } : {}) } };
  }
  return tulos;
}

// Korvatun puhelimen merkinnät ({ "<layout>:<nro>": merkit }) vain tyhjiin kiekkoihin, ja vain kerran per merkintä
// (sovelletut), jotta tämän puhelimen perumat eivät palaa. Palauttaa { kortit, sovelletut, taytetyt }.
export function otaTaydennykset(kortit, taydennykset, layoutit, sovelletut = {}, nyt = Date.now()) {
  let uudet = kortit;
  const uudetSovelletut = { ...sovelletut };
  let taytetyt = 0;
  for (const [avain, merkit] of Object.entries(taydennykset || {})) {
    if (typeof merkit !== 'string' || merkit === sovelletut[avain]) continue;
    const [l, n] = avain.split(':').map(Number);
    const layout = layoutit.find((x) => x.nro === l);
    if (!layout || merkit.length !== layout.kohteita) continue;
    const aiemmat = sovelletut[avain] || '';
    const oma = uudet[avain];
    let muuttui = false;
    const tulos = [...(oma?.merkit || tyhjat(layout.kohteita))].map((m, i) => {
      const t = merkit[i];
      if (m !== '-' || !t || t === '-' || (aiemmat[i] && aiemmat[i] !== '-')) return m;
      muuttui = true;
      return t;
    }).join('');
    uudetSovelletut[avain] = merkit;
    if (muuttui) {
      uudet = {
        ...uudet,
        [avain]: {
          layout: l, nro: n, merkit: tulos, versio: uusiVersio(oma?.versio, nyt), lahetetty: false, kuitatut: kuitatutOf(oma, layout), hyvaksytty: null,
          ...(oma?.tapahtumat ? { tapahtumat: oma.tapahtumat } : {})
        }
      };
      taytetyt++;
    }
  }
  return { kortit: uudet, sovelletut: uudetSovelletut, taytetyt };
}

// Ulkoisen napin painalluksen tulkinta ryhmäpuhelimessa (RyhmaKirjaus.jsx). toiminto: 'X', 'O', 'PERU' tai 'HYVAKSY'
// (pitkä OSUMA). Palauttaa 'merkitse', 'peru', 'peruuta' (NOLLA sulkee näytöllä avatun hyväksynnän vahvistuksen), 'vihje' (ei vuorossa olevaa kiekkoa, mutta pitkä OSUMA tekisi jotain:
// ääni kertoo, että pito hyväksyy tai siirtyy), 'hyvaksy', 'asema' (seuraavalle ampumattomalle asemalle), 'layout' (seuraavalle layoutille, kun
// tämä on kokonaan hyväksytty, layoutKuitattu), 'ohita' (pitkä OSUMA merkitsi jo kiekon) tai null (hylätään äänellä).
// Hyväksyntä ei onnistu lukittuna, koska ampujat tarkistavat tuloksensa näytöltä.
export function napinToimenpide({ toiminto, kohta, kuittaamatta, lukittu, vahvistusAuki, seuraavaAsema: asemalle, seuraavaLayout, layoutKuitattu }) {
  if (toiminto === 'PERU') return 'peru';
  if (toiminto === 'HYVAKSY') {
    if (kohta) return 'ohita';
    if (lukittu) return null;
    if (kuittaamatta) return 'hyvaksy';
    if (asemalle !== null && asemalle !== undefined) return 'asema';
    return seuraavaLayout && layoutKuitattu ? 'layout' : null;
  }
  if (kohta) return 'merkitse';
  if (toiminto === 'O') return vahvistusAuki ? 'peruuta' : null;
  const siirrettavissa = (asemalle !== null && asemalle !== undefined) || (seuraavaLayout && layoutKuitattu);
  return !lukittu && (kuittaamatta || siirrettavissa) ? 'vihje' : null;
}

// Layoutin puhelin (Compak ryhmittäin): ampuja kuuluu layoutilla sen ryhmän kiertoon, jossa hänen korttinsa sai ensimmäisen
// merkintänsä (korttiRyhmat: { "<layout>:<nro>": ryhmä }), vaikka toimisto siirtäisi hänet toiseen ryhmään kesken layoutin:
// muiden asemat eivät vaihdu ja hänen korttinsa pysyy ryhmän näkymässä. Muuttumattomat ryhmät palautetaan sellaisinaan.
export function ryhmatKorteista(ryhmat, kortit, korttiRyhmat, layoutNro) {
  const kartta = new Map();
  for (const [avain, k] of Object.entries(kortit || {})) {
    const r = korttiRyhmat?.[avain];
    if (k?.layout === layoutNro && Number.isInteger(r) && /[XO]/.test(k.merkit || '')) kartta.set(k.nro, r);
  }
  if (!kartta.size) return ryhmat;
  const ampujat = new Map(ryhmat.flatMap((r) => r.ampujat.map((a) => [a.nro, a])));
  let muuttui = false;
  const tulos = ryhmat.map((r) => {
    const pois = r.ampujat.filter((a) => kartta.has(a.nro) && kartta.get(a.nro) !== r.ryhma);
    const lisaa = [...kartta].filter(([nro, rr]) => rr === r.ryhma && !r.ampujat.some((a) => a.nro === nro))
      .map(([nro]) => ampujat.get(nro) || { nro, nimi: '' });
    if (!pois.length && !lisaa.length) return r;
    muuttui = true;
    return { ...r, ampujat: [...r.ampujat.filter((a) => !pois.includes(a)), ...lisaa].sort((a, b) => a.nro - b.nro) };
  });
  return muuttui ? tulos : ryhmat;
}

// Layoutin puhelin: toisen (aiemman) layoutin tallessa oleva tila, jonka kortit jäivät lähettämättä, kun puhelin siirtyi
// seuraavalle layoutille ilman yhteyttä. Auki oleva layout lähettää ne (RyhmaKirjaus.jsx lahetaMuutLayoutit), koska
// kirjaaja ei yleensä avaa valmista layoutia uudelleen. Palauttaa lähetettävät kortit tai [] (ei haltija, korvattu,
// luovutettu tai paperilla: niiden kortit lähtevät vasta, kun layout avataan).
export function muunLayoutinLahetettavat(t) {
  if (!t?.haltija || t.korvattu || t.luovutettu || t.paperilla || !t.avaus || !t.kortit) return [];
  return lahettamattomat(t.kortit, 60, t.avaus.layoutit || []);
}

// Toisen layoutin tallennus ei onnistu ilman, että layout avataan (vanhentunut koodi tai muu pysyvä 4xx, tai asemajako
// muuttui ja kortit pitää sovittaa): puhelin ei yritä sitä uudelleen tällä avauksella, ettei sama pyyntö toistu 15 s välein
// kirjuritilin kiintiöstä. Verkkovirhe, 429 ja 5xx yritetään uudelleen.
export function muunLayoutinOhitus(status, data = {}) {
  if (status === 409) return !data.korvattu;
  if (status >= 400 && status < 500 && status !== 429) return true;
  return (data.hylatyt || []).some((h) => h.syy === 'kohteet');
}

// Toisen layoutin tallennuksen vastaus sen tilaan: lähetetyt lähetetyiksi (kuittaa), korvattu (toinen puhelin otti
// layoutin PIN-koodilla) haltijatta. Kilpailutoimiston nollaus (409 nollattu, jota tila ei ole nähnyt): layoutin vanhat
// kortit ja haltija pois, jottei niitä lähetetä uudelleen; nähty nollaus jää ennalleen, joten layoutin avaus tyhjentää
// lopun tilan (nollaus.js avauksenPohja). Muu virhe ei muuta tilaa (yritetään myöhemmin). jarjestys kasvaa, jotta
// varasto.js:n uudempi kopio voittaa.
export function muunLayoutinVastaus(t, lahetetyt, status, data = {}) {
  if (status === 409 && typeof data.nollattu === 'string' && data.nollattu && data.nollattu !== (t.nollaus || '')) {
    return { ...t, kortit: {}, historia: [], haltija: null, jarjestys: (t.jarjestys || 0) + 1 };
  }
  if (status === 409 && data.korvattu) {
    const h = data.haltija || {};
    return {
      ...t, haltija: null, jarjestys: (t.jarjestys || 0) + 1,
      korvattu: { nimi: h.nimi || '', otettu: h.otettu || '', vapaa: Boolean(h.vapaa), kirjattu: data.kirjattu || 0, taydennetty: data.taydennetty || 0 }
    };
  }
  if (status !== 200) return t;
  return { ...t, kortit: kuittaa(t.kortit, lahetetyt, data), jarjestys: (t.jarjestys || 0) + 1 };
}
