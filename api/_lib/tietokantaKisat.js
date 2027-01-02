// Julkisen /api/kisa:n tietokantahaku välimuisteineen.
// - Tunnus (id tai sheet_id) → kisan id haetaan kerrallaan yhdelle tunnukselle ja pidetään muistissa minuutin (myös
//   "ei tietokannassa", jotta taulukkokisat eivät kysy tietokannalta joka pyynnöllä). Lista ei kasva kisojen mukana.
// - Kisasta haetaan ensin vain kilpailurivi versioineen. Kisan tietojen välilehdet (tulokset, aikataulu, KISANSPEKSIT …)
//   muodostetaan uudelleen vain, kun versio on muuttunut, ja mobiilikirjauksen välilehdet (Radat live, kiekot tuloksissa)
//   vain, kun kirjaus_versio on muuttunut (012_kirjaus_loki.sql): kortin tallennus ei muodosta tuloksia uudelleen.
// - Välilehdet ovat muistissa kisoittain välilehti kerrallaan, joten saman kisan eri näkymät (Tulokset, Radat live, Info)
//   jakavat ne. Muistissa enintään MAKS_KISOJA kisaa ja MAKS_TAVUJA tekstiä; vanhin käytetty lähtee ensin.
import { kysy } from './tietokanta.js';
import { lueKisa } from './kisaMalli.js';
import { kisanValilehdet } from './tietokantaValilehdet.js';
import { julkisetSarakkeet, kanoninenValilehti, onMobiiliValilehti, rivitCsvksi } from './sheetsData.js';

const TUNNUS_TTL_MS = 60 * 1000;
// Tuntematon tunnus tarkistetaan mobiilikirjauksessa uudelleen 5 s jälkeen (juuri luotu kisa).
const TUNTEMATON_KIRJAUS_TTL_MS = 5000;
const MAKS_TUNNUKSIA = 2000;
const MAKS_KISOJA = 50;
const MAKS_TAVUJA = 32 * 1024 * 1024;

// Kilpailurivin sarakkeet, jotka api/kisa.js tarvitsee (ei asetuksia: ne ovat KISANSPEKSIT-välilehdellä).
const RIVIN_SARAKKEET = 'id, nimi, tyyppi, alku, loppu, paikka, piilotettu, testi, sheet_id, versio, kirjaus_versio';

const tunnukset = new Map(); // tunnus → { id | null, taulukosta, haettu }
const valimuisti = new Map(); // id → { versio, kirjausVersio, valilehdet: Map, mobiili: Map, tavut }
let tavutYhteensa = 0;

async function haeTunnus(tunnus, nyt) {
  const [r] = await kysy(`select id, tyyppi = 'RANKING' and sheet_id is not null
      and coalesce(upper(asetukset->>'RANKING_LAHDE'), 'TAULUKKO') <> 'TIETOKANTA' as taulukosta
    from kilpailu where id = $1 or sheet_id = $1 order by (id = $1) desc limit 1`, [tunnus]);
  const tieto = { id: r?.id || null, taulukosta: Boolean(r?.taulukosta), haettu: nyt };
  tunnukset.delete(tunnus);
  tunnukset.set(tunnus, tieto);
  if (tunnukset.size > MAKS_TUNNUKSIA) tunnukset.delete(tunnukset.keys().next().value);
  return tieto;
}

async function tunnuksenTieto(tunnus, nyt, tuntemattomanTtl = TUNNUS_TTL_MS) {
  const avain = String(tunnus || '');
  const tallessa = tunnukset.get(avain);
  const ttl = tallessa?.id ? TUNNUS_TTL_MS : tuntemattomanTtl;
  if (tallessa && nyt - tallessa.haettu < ttl) return tallessa;
  return haeTunnus(avain, nyt);
}

// Tietokannan kisan id koodin tai osoitteen tunnuksesta (id tai sheet_id), tai null. Tuntematon tunnus tarkistetaan
// tietokannasta uudelleen, kun edellisestä hausta on yli 5 s (juuri luotu kisa).
export async function tietokannanKisaId(tunnus, { nyt = Date.now() } = {}) {
  return (await tunnuksenTieto(tunnus, nyt, TUNTEMATON_KIRJAUS_TTL_MS)).id;
}

const tekstinTavut = (t) => (typeof t === 'string' ? t.length * 2 : 0);

function muistiin(id, merkinta) {
  valimuisti.delete(id);
  valimuisti.set(id, merkinta);
  while (valimuisti.size > 1 && (valimuisti.size > MAKS_KISOJA || tavutYhteensa > MAKS_TAVUJA)) {
    const [vanhinId, vanhin] = valimuisti.entries().next().value;
    valimuisti.delete(vanhinId);
    tavutYhteensa -= vanhin.tavut;
  }
}

function aseta(merkinta, kartta, nimi, arvo) {
  merkinta.tavut += tekstinTavut(arvo) - tekstinTavut(kartta.get(nimi));
  tavutYhteensa += tekstinTavut(arvo) - tekstinTavut(kartta.get(nimi));
  kartta.set(nimi, arvo);
}

function tyhjenna(merkinta, kartta) {
  for (const arvo of kartta.values()) {
    merkinta.tavut -= tekstinTavut(arvo);
    tavutYhteensa -= tekstinTavut(arvo);
  }
  kartta.clear();
}

// Mobiilikirjauksen välilehdet (Radat live, kiekot tuloksissa) kirjaus_valilehti-riveistä vain julkisin sarakkein,
// kuten taulukon luku (sheetsData.julkisetSarakkeet). Solut muotoiltuina kuten Sheetsin FORMATTED_VALUE.
async function mobiiliValilehdet(id, nimet) {
  if (!nimet.length) return {};
  const rivit = await kysy('select nimi, rivit from kirjaus_valilehti where kilpailu_id = $1 and nimi = any($2::text[])', [id, nimet]);
  const muotoile = (v) => (v === true ? 'TRUE' : v === false ? 'FALSE' : v ?? '');
  return Object.fromEntries(rivit.map((r) => [r.nimi, rivitCsvksi(julkisetSarakkeet(r.nimi, r.rivit.map((rivi) => (rivi || []).map(muotoile))))]));
}

// Palauttaa { kilpailu, csvByName, notFound, lahde } tai null, jos kisa ei ole tietokannassa.
export async function tietokannanValilehdet(tunnus, nimet, { nyt = Date.now() } = {}) {
  const { id, taulukosta } = await tunnuksenTieto(tunnus, nyt);
  if (!id || taulukosta) return null;
  const [kilpailu] = await kysy(`select ${RIVIN_SARAKKEET} from kilpailu where id = $1`, [id]);
  if (!kilpailu) return null;

  const merkinta = valimuisti.get(id) || { versio: null, kirjausVersio: null, valilehdet: new Map(), mobiili: new Map(), tavut: 0 };
  if (merkinta.versio !== kilpailu.versio) {
    tyhjenna(merkinta, merkinta.valilehdet);
    merkinta.versio = kilpailu.versio;
  }
  if (merkinta.kirjausVersio !== kilpailu.kirjaus_versio) {
    tyhjenna(merkinta, merkinta.mobiili);
    merkinta.kirjausVersio = kilpailu.kirjaus_versio;
  }

  // Laitteiden välilehdet (MOBIILI …) kanonisella nimellä kirjaus_valilehti-riveistä; muut kisan mallista (myös
  // ILMOITTAUTUMISET, joka on julkisten sarakkeiden listalla). Puuttuvat muodostetaan, muut tulevat muistista.
  const mobiiliNimi = (n) => {
    if (!onMobiiliValilehti(n)) return null;
    const nimi = kanoninenValilehti(n) || n;
    return /^MOBIILI/.test(nimi) ? nimi : null;
  };
  const puuttuvatMallista = [...new Set(nimet.filter((n) => !mobiiliNimi(n) && !merkinta.valilehdet.has(n)))];
  const puuttuvatMobiili = [...new Set(nimet.map(mobiiliNimi).filter((n) => n && !merkinta.mobiili.has(n)))];
  let muodostettu = false;
  if (puuttuvatMallista.length) {
    const kisa = await lueKisa(kysy, id);
    if (!kisa) return null;
    // Malli voi olla luettua riviä uudempi (muutos välissä): välilehdet kuuluvat silloin sen versioon.
    if (kisa.kilpailu.versio !== merkinta.versio) {
      tyhjenna(merkinta, merkinta.valilehdet);
      merkinta.versio = kisa.kilpailu.versio;
    }
    const { csvByName } = kisanValilehdet(kisa, puuttuvatMallista);
    for (const n of puuttuvatMallista) aseta(merkinta, merkinta.valilehdet, n, csvByName[n] ?? null);
    muodostettu = true;
  }
  if (puuttuvatMobiili.length) {
    const mobiili = await mobiiliValilehdet(id, puuttuvatMobiili);
    for (const n of puuttuvatMobiili) aseta(merkinta, merkinta.mobiili, n, mobiili[n] ?? null);
    muodostettu = true;
  }
  muistiin(id, merkinta);

  const csvByName = {};
  const notFound = [];
  for (const n of nimet) {
    const arvo = mobiiliNimi(n) ? merkinta.mobiili.get(mobiiliNimi(n)) : merkinta.valilehdet.get(n);
    if (arvo == null) notFound.push(n);
    else csvByName[n] = arvo;
  }
  return { kilpailu, csvByName, notFound, lahde: muodostettu ? 'tietokanta' : 'tietokanta-valimuisti' };
}


// Testit.
export function tyhjennaTietokantaValimuisti() {
  tunnukset.clear();
  valimuisti.clear();
  tavutYhteensa = 0;
}
