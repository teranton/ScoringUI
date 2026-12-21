// Mobiilikirjauksen koodi: allekirjoitettu avain, joka antaa kirjoittaa yhden kisan yhden tulossarakkeen
// (Compak-rata, ratakoodi) tai yhden ryhmän (Sporting / FITASC / ESP, ryhmäkoodi) kortteja.
// Muoto "v1.<payload>.<allekirjoitus>", payload on base64url-JSON { s: sheetId, c: tulossarake (1..),
// e: voimassa asti (Unix-sekunnit) } tai ryhmäkoodissa { s, r: ryhmä (1..), e }. Compak ryhmittäin -layoutkoodissa
// { s, c: aloituslayout, g: 1, e }: puhelin kirjaa layoutin ryhmät vuorotellen ja voi jatkaa kisan muille layouteille. Allekirjoitus HMAC-SHA256
// Ratkokoodissa { s, o: ratkolinja (1 = 25 kiekkoa, 2 = sudden death), e }: ratkolinja kirjataan Compak-ratana
// numerolla ratkoSarake(linja) (src/utils/ratkoJono.js). Allekirjoitus HMAC-SHA256
// merkkijonosta "v1.<payload>" salaisuudella KIRJAUS_SALAISUUS. ScoringLib tekee samat avaimet
// (sama salaisuus skriptin ominaisuuksissa), joten avaimia ei tarvitse tallentaa mihinkään.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { MAKS_RATKO, ratkoSarake } from '../../src/utils/ratkoJono.js';

const VERSIO = 'v1';
export const MAKS_SARAKE = 50;
export const MAKS_RYHMA = 200;

function allekirjoitus(salaisuus, viesti) {
  return createHmac('sha256', salaisuus).update(viesti).digest('base64url');
}

export function luoAvain({ sheetId, sarake, ryhma, ratko, ryhmittain, voimassaAsti }, salaisuus) {
  const sisalto = ratko !== undefined ? { s: sheetId, o: ratko, e: voimassaAsti }
    : ryhma !== undefined ? { s: sheetId, r: ryhma, e: voimassaAsti }
    : ryhmittain ? { s: sheetId, c: sarake, g: 1, e: voimassaAsti } : { s: sheetId, c: sarake, e: voimassaAsti };
  const payload = Buffer.from(JSON.stringify(sisalto)).toString('base64url');
  const viesti = `${VERSIO}.${payload}`;
  return `${viesti}.${allekirjoitus(salaisuus, viesti)}`;
}

// Palauttaa { sheetId, sarake, voimassaAsti } (ratakoodi), { sheetId, sarake, ryhmittain: true, voimassaAsti }
// (Compak ryhmittäin -layoutkoodi), { sheetId, ryhma, voimassaAsti } (ryhmäkoodi), { sheetId, ratko, sarake: ratkoSarake(ratko),
// voimassaAsti } (ratkokoodi) tai { virhe }.
export function tarkistaAvain(avain, salaisuus, nytSek = Math.floor(Date.now() / 1000)) {
  if (!salaisuus || String(salaisuus).length < 16) return { virhe: 'Mobiilikirjausta ei ole otettu käyttöön palvelimella' };
  const osat = String(avain || '').trim().split('.');
  if (osat.length !== 3 || osat[0] !== VERSIO) return { virhe: 'Ratakoodi on virheellinen' };

  const odotettu = Buffer.from(allekirjoitus(salaisuus, `${osat[0]}.${osat[1]}`));
  const saatu = Buffer.from(osat[2]);
  if (odotettu.length !== saatu.length || !timingSafeEqual(odotettu, saatu)) return { virhe: 'Ratakoodi on virheellinen' };

  let data;
  try {
    data = JSON.parse(Buffer.from(osat[1], 'base64url').toString('utf8'));
  } catch {
    return { virhe: 'Ratakoodi on virheellinen' };
  }
  const sheetId = typeof data?.s === 'string' ? data.s : '';
  const voimassaAsti = data?.e;
  const valilla = (n, maks) => Number.isInteger(n) && n >= 1 && n <= maks;
  if (data?.o !== undefined) {
    if (!/^[A-Za-z0-9_-]{20,}$/.test(sheetId) || !valilla(data.o, MAKS_RATKO) || data.c !== undefined || data.r !== undefined
      || data.g !== undefined || !Number.isInteger(voimassaAsti)) {
      return { virhe: 'Ratakoodi on virheellinen' };
    }
    if (voimassaAsti < nytSek) return { virhe: 'Ratakoodi on vanhentunut' };
    return { sheetId, ratko: data.o, sarake: ratkoSarake(data.o), voimassaAsti };
  }
  const ryhmalle = data?.r !== undefined;
  const kohde = ryhmalle ? data.r : data?.c;
  if (!/^[A-Za-z0-9_-]{20,}$/.test(sheetId) || !valilla(kohde, ryhmalle ? MAKS_RYHMA : MAKS_SARAKE)
    || (ryhmalle && data?.c !== undefined) || (data?.g !== undefined && (ryhmalle || data.g !== 1))
    || !Number.isInteger(voimassaAsti)) {
    return { virhe: 'Ratakoodi on virheellinen' };
  }
  if (voimassaAsti < nytSek) return { virhe: 'Ratakoodi on vanhentunut' };
  if (ryhmalle) return { sheetId, ryhma: kohde, voimassaAsti };
  return data.g === 1 ? { sheetId, sarake: kohde, ryhmittain: true, voimassaAsti } : { sheetId, sarake: kohde, voimassaAsti };
}
