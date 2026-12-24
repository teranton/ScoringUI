// Numerolapun pohjan tuonti Google Slidesista: esitys luetaan lukutilillä (presentations.get), muunnetaan pohjaksi
// (src/tulosteet/pohja.js slidesPohjaksi) ja kuvat haetaan data-osoitteiksi, jotta pohja toimii ilman esitystä.
import { haeSlidesAsiakas } from './googleAuth.js';
import { turvallinenHaku } from './safeFetch.js';
import { slidesId, slidesPohjaksi, tarkistaPohja } from '../../src/tulosteet/pohja.js';

const MAKS_KUVA_TAVUA = 2 * 1024 * 1024;

export class TuontiVirhe extends Error {
  constructor(status, viesti) {
    super(viesti);
    this.status = status;
  }
}

// Slidesin contentUrl-kuvat ovat googleusercontent.com-osoitteissa.
const kuvaHostSallittu = (host) => host === 'googleusercontent.com' || host.endsWith('.googleusercontent.com');

export async function haeKuva(url, { haku = turvallinenHaku } = {}) {
  const v = await haku(url, { hostSallittu: kuvaHostSallittu, maxBytes: MAKS_KUVA_TAVUA });
  if (v.liianSuuri) throw new TuontiVirhe(400, `Esityksen kuva on yli ${MAKS_KUVA_TAVUA / 1024 / 1024} Mt: pienennä kuva ennen tuontia`);
  if (!v.body) throw new TuontiVirhe(502, `Esityksen kuvaa ei saatu (HTTP ${v.status})`);
  return { tyyppi: v.headers?.['content-type'], tavut: v.body };
}

// Kuvat (lahde = contentUrl, voimassa noin puoli tuntia) data-osoitteiksi.
export async function upotaKuvat(pohja, hae = haeKuva) {
  const valmiit = new Map();
  for (const e of pohja.elementit) {
    if (e.tyyppi !== 'kuva' || !e.lahde) continue;
    if (!valmiit.has(e.lahde)) {
      const { tyyppi, tavut } = await hae(e.lahde);
      const mime = String(tyyppi || '').split(';')[0].trim().toLowerCase();
      if (!/^image\/(png|jpeg|gif|webp|svg\+xml)$/.test(mime)) throw new TuontiVirhe(400, `Esityksen kuva ei ole png, jpeg, gif, webp tai svg (${mime || 'tuntematon'})`);
      valmiit.set(e.lahde, `data:${mime};base64,${Buffer.from(tavut).toString('base64')}`);
    }
    e.src = valmiit.get(e.lahde);
    delete e.lahde;
  }
  return pohja;
}

export async function lueEsitys(id, { asiakas } = {}) {
  const google = asiakas || await haeSlidesAsiakas();
  try {
    const { data } = await google.request({ url: `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(id)}` });
    return data;
  } catch (virhe) {
    const status = virhe?.response?.status || virhe?.status;
    const tiedot = virhe?.response?.data?.error || {};
    const syyt = [tiedot.status, ...(tiedot.details || []).map((d) => d.reason), ...(tiedot.errors || []).map((e) => e.reason)];
    // Slides API pois päältä palvelutilin Cloud-projektissa: 403 SERVICE_DISABLED / accessNotConfigured.
    if (status === 403 && syyt.some((s) => s === 'SERVICE_DISABLED' || s === 'accessNotConfigured')) {
      throw new TuontiVirhe(503, 'Google Slides API ei ole käytössä lukutilin Cloud-projektissa. Ota se käyttöön (APIs & Services → Library → Google Slides API) ja yritä muutaman minuutin kuluttua uudelleen.');
    }
    if (status === 403 || status === 404) {
      throw new TuontiVirhe(400, `Esitystä ei voi lukea. Jaa se katseluoikeudella tilille ${process.env.GOOGLE_CLIENT_EMAIL || '(GOOGLE_CLIENT_EMAIL)'} ja yritä uudelleen.`);
    }
    throw new TuontiVirhe(502, `Slides-esityksen luku epäonnistui: ${virhe?.message || virhe}`);
  }
}

export async function tuoSlidesPohja({ osoite, sivu }, { asiakas, hae } = {}) {
  const id = slidesId(osoite);
  if (!id) throw new TuontiVirhe(400, 'Anna Google Slides -esityksen osoite (docs.google.com/presentation/d/…)');
  const esitys = await lueEsitys(id, { asiakas });
  let tulos;
  try {
    tulos = slidesPohjaksi(esitys, { sivu });
  } catch (virhe) {
    throw new TuontiVirhe(400, virhe.message);
  }
  await upotaKuvat(tulos.pohja, hae);
  try {
    tulos.pohja = tarkistaPohja(tulos.pohja);
  } catch (virhe) {
    throw new TuontiVirhe(400, virhe.message);
  }
  return { ...tulos, id, nimi: esitys.title || 'Slides-pohja' };
}
