// src/hallinta/logiikka/joukkueet.js
// Joukkueet (taulukon Joukkueet-välilehden 4 rivin lohkot): nimi, sarja ja kolme ampujaa järjestyksessä.

export const JOUKKUEEN_KOKO = 3;

/** Tarkistaa joukkueet. Palauttaa { joukkueId: [virheet] }. */
export function joukkueidenVirheet(joukkueet, osallistujat) {
  const kaytetyt = new Map();
  const ids = new Set(osallistujat.map((o) => o.id));
  const virheet = {};
  for (const j of joukkueet) {
    const omat = [];
    if (!String(j.nimi || '').trim()) omat.push('Nimi puuttuu.');
    const jasenet = (j.jasenet || []).filter(Boolean);
    if (jasenet.length !== JOUKKUEEN_KOKO) omat.push(`Joukkueessa on ${jasenet.length} ampujaa, pitää olla ${JOUKKUEEN_KOKO}.`);
    for (const id of jasenet) {
      if (!ids.has(id)) omat.push('Ampuja ei ole enää osallistujissa.');
      else if (kaytetyt.has(id) && kaytetyt.get(id) !== j.id) omat.push('Sama ampuja on kahdessa joukkueessa.');
      kaytetyt.set(id, j.id);
    }
    if (omat.length) virheet[j.id] = omat;
  }
  return virheet;
}

/** Joukkueen tulos: jäsenten yhteistulosten summa (tasatuloksissa järjestää yhteinen tulosmoduuli). */
export function joukkueenTulos(joukkue, yhteensaIdlla) {
  return (joukkue.jasenet || []).reduce((s, id) => s + (yhteensaIdlla.get(id) || 0), 0);
}
