// Testien Vercel Blob muistissa (put, get, list, del), api/_lib/materiaalit.js:n asetaBlob-funktiolle.
export function muistiBlob() {
  const tiedostot = new Map();
  return {
    tiedostot,
    async put(polku, tavut, valinnat) {
      tiedostot.set(polku, { tavut: Buffer.from(tavut), contentType: valinnat.contentType, access: valinnat.access, uploadedAt: new Date() });
      return { pathname: polku, url: `https://blob.test/${polku}` };
    },
    async get(polku) {
      const t = tiedostot.get(polku);
      if (!t) return null;
      return { statusCode: 200, stream: new Blob([t.tavut]).stream(), blob: { size: t.tavut.length, contentType: t.contentType } };
    },
    async list({ prefix }) {
      return { blobs: [...tiedostot].filter(([p]) => p.startsWith(prefix)).map(([pathname, t]) => ({ pathname, uploadedAt: t.uploadedAt })), hasMore: false };
    },
    async del(polut) {
      for (const p of [].concat(polut)) tiedostot.delete(p);
    }
  };
}

export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
export const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(40, 2)]);
export const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
