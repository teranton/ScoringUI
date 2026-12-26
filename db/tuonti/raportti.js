// Tuonnin raportti Markdownina (Actionin yhteenveto ja PR-kommentti). Vain tunnukset, välilehtien nimet, luvut ja
// rivinumerot: ei ampujien nimiä.
const MAKS_RIVEJA = 15;

const solu = (arvo) => String(arvo ?? '').replace(/\|/g, '\\|');

export function muodostaRaportti(tulokset, { luku = null } = {}) {
  const rivit = ['## Vanhojen kilpailujen tuonti', ''];
  const ok = tulokset.filter((t) => t.tarkistus.ok && !t.lataus?.virhe && (!t.kanta || t.kanta.ok)).length;
  rivit.push(`${tulokset.length} kilpailua, ${ok} ilman virheitä.`);
  if (luku?.epaonnistuneet?.length) {
    rivit.push('', '**Lukematta jääneet:**');
    for (const e of luku.epaonnistuneet) rivit.push(`- ${solu(e.id)}: ${solu(e.virhe)}`);
  }
  rivit.push('', '| Kisa | Laji | Päävälilehti | Tulosvälilehti | Osallistujia | Tuloksia | Täsmää | Virheitä | Tietokanta |',
    '|---|---|---|---|---|---|---|---|---|');
  for (const { malli, tarkistus, lataus, kanta } of tulokset) {
    const l = tarkistus.laskurit;
    let kantaTila = '–';
    if (lataus?.virhe) kantaTila = `virhe: ${lataus.virhe}`;
    else if (lataus?.ohitettu) kantaTila = `ohitettu: ${lataus.ohitettu}`;
    else if (kanta) {
      const lisat = kanta.aikataulu ? `, aikataulu ${kanta.aikataulu.rivit}, mobiili ${kanta.aikataulu.mobiili}` : '';
      kantaTila = kanta.ok && kanta.ranking ? `ok (ranking ${kanta.tasmaa})` : kanta.ok ? `ok (${kanta.tasmaa}, ${kanta.sijaKentta === 'sarjaSija' ? 'sarjasijat' : 'sijat'} ${kanta.sijatTasmaa}${lisat})` : `${kanta.virheet.length} eroa`;
    }
    rivit.push(`| ${solu(malli.kilpailu.rekisteriId)} ${solu(malli.kilpailu.nimi)} | ${solu(malli.kilpailu.laji || '?')} | ${solu(malli.lahde.paavalilehti || '–')} | ${solu(malli.lahde.tulosvalilehti || '–')} | ${l.osallistujia} | ${l.tuloksellisia} | ${l.tasmaa}/${l.viitteessa} | ${tarkistus.virheet.length} | ${solu(kantaTila)} |`);
  }
  for (const { malli, tarkistus, kanta } of tulokset) {
    const virheet = [...tarkistus.virheet, ...(kanta?.virheet || [])];
    if (!virheet.length && !tarkistus.huomiot.length) continue;
    rivit.push('', `### ${solu(malli.kilpailu.rekisteriId)} ${solu(malli.kilpailu.nimi)}`);
    for (const h of tarkistus.huomiot) rivit.push(`- huom: ${solu(h)}`);
    for (const v of virheet.slice(0, MAKS_RIVEJA)) rivit.push(`- ${v.tyyppi}${v.rivi ? ` (rivi ${v.rivi})` : ''}: ${solu(v.kuvaus)}`);
    if (virheet.length > MAKS_RIVEJA) rivit.push(`- … ja ${virheet.length - MAKS_RIVEJA} muuta`);
  }
  return `${rivit.join('\n')}\n`;
}
