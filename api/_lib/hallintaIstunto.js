// Järjestäjän kirjautuminen hallintaan: Googlen ID-token (Google Identity Services, sama asiakas kuin ryhmien
// muokkauksessa) tarkistetaan palvelimella, ja sen jälkeen istunto on allekirjoitettu eväste.
// Ympäristö: GOOGLE_CLIENT_ID (tai VITE_GOOGLE_CLIENT_ID), HALLINTA_SALAISUUS (evästeen allekirjoitus, 32+ merkkiä),
// HALLINTA_PAAKAYTTAJAT (pilkuilla erotetut sähköpostit, jotka ovat pääkäyttäjiä ilman tietokantamerkintää).
import { createHmac, timingSafeEqual } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';

export const EVASTE = 'tt_hallinta';
export const ISTUNNON_KESTO_S = 12 * 60 * 60;

const base64url = (puskuri) => Buffer.from(puskuri).toString('base64url');

export function salaisuus() {
  const arvo = String(process.env.HALLINTA_SALAISUUS || '');
  if (arvo.length < 32) throw new Error('HALLINTA_SALAISUUS puuttuu tai on alle 32 merkkiä');
  return arvo;
}

export function googleClientId() {
  return String(process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();
}

export function paakayttajatYmparistosta() {
  return new Set(String(process.env.HALLINTA_PAAKAYTTAJAT || '')
    .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
}

function allekirjoitus(data, avain) {
  return createHmac('sha256', avain).update(data).digest();
}

export function luoIstunto(sahkoposti, { avain = salaisuus(), nyt = Date.now() } = {}) {
  const data = base64url(JSON.stringify({ s: sahkoposti, v: Math.floor(nyt / 1000) + ISTUNNON_KESTO_S }));
  return `${data}.${base64url(allekirjoitus(data, avain))}`;
}

// Palauttaa sähköpostin tai null (väärä allekirjoitus, vanhentunut, rikki).
export function tarkistaIstunto(arvo, { avain = salaisuus(), nyt = Date.now() } = {}) {
  const [data, merkki] = String(arvo || '').split('.');
  if (!data || !merkki) return null;
  const odotettu = allekirjoitus(data, avain);
  const annettu = Buffer.from(merkki, 'base64url');
  if (annettu.length !== odotettu.length || !timingSafeEqual(annettu, odotettu)) return null;
  try {
    const { s, v } = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (typeof s !== 'string' || !Number.isFinite(v) || v * 1000 < nyt) return null;
    return s;
  } catch {
    return null;
  }
}

export function lueEvaste(req, nimi = EVASTE) {
  const otsake = String(req.headers?.cookie || '');
  for (const osa of otsake.split(';')) {
    const [avain, ...arvo] = osa.trim().split('=');
    if (avain === nimi) return decodeURIComponent(arvo.join('='));
  }
  return '';
}

function turvallinen(req) {
  const isanta = String(req.headers?.host || '');
  return !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(isanta);
}

export function asetaIstuntoEvaste(req, res, arvo) {
  const osat = [`${EVASTE}=${encodeURIComponent(arvo)}`, 'Path=/api/hallinta', 'HttpOnly', 'SameSite=Lax',
    `Max-Age=${arvo ? ISTUNNON_KESTO_S : 0}`];
  if (turvallinen(req)) osat.push('Secure');
  res.setHeader('Set-Cookie', osat.join('; '));
}

let googleAsiakas = null;

// Tarkistaa Googlen ID-tokenin ja palauttaa { sahkoposti, nimi }. Heittää virheen, jos token ei kelpaa.
export async function tarkistaGoogleToken(idToken, { clientId = googleClientId() } = {}) {
  if (!clientId) throw new Error('GOOGLE_CLIENT_ID puuttuu');
  googleAsiakas ||= new OAuth2Client();
  const lippu = await googleAsiakas.verifyIdToken({ idToken: String(idToken || ''), audience: clientId });
  const tiedot = lippu.getPayload() || {};
  if (!tiedot.email || tiedot.email_verified !== true) throw new Error('Google-tilin sähköpostia ei ole vahvistettu');
  return { sahkoposti: String(tiedot.email).toLowerCase(), nimi: tiedot.name || null };
}
