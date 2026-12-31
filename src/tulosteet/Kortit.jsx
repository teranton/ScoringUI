// Tuloskortit: Compak-radan kortti, ryhmäkortti (FITASC, Sporting) ja ampujakortit (ESP). Yksi .tuloste-sivu on
// yksi A4-sivu; mitat millimetreinä tulosteet.css:ssä.
import { Fragment } from 'react';
import { kisanPaivat, radanAsemat, radanKiekot, ruutujaAsemalla, suomiPaiva, COMPAK_KIEKKOJA, RYHMAKORTIN_KIEKOT, TYHJAN_SYMBOLI } from './malli.js';

const numerot = (n) => Array.from({ length: n }, (_, i) => i + 1);

function Otsikko({ kisa, vasen, oikea }) {
  return (
    <div className="kortti-otsikko">
      <div className="kortti-otsikko-vasen">{vasen}</div>
      <div className="kortti-otsikko-kisa">{kisa?.nimi}{kisa?.paivat?.length ? ` · ${kisanPaivat(kisa)}` : ''}</div>
      <div className="kortti-otsikko-oikea">{oikea}</div>
    </div>
  );
}

// Compak: 25 ampujaa radan aikataulun järjestyksessä, 25 kiekkoa (5 asemaa, paksu viiva asemien välissä) ja YHT.
export function CompakKortti({ kisa, kortti }) {
  const { rata, rivit, merkit } = kortti;
  const asemanReuna = (k) => (k % 5 === 0 && k < COMPAK_KIEKKOJA ? ' asema-loppu' : '');
  return (
    <section className="tuloste-sivu vaaka compak-kortti">
      <Otsikko kisa={kisa} vasen={`${(rata.nimi || `Rata ${rata.nro}`).toUpperCase()} ${kortti.kortti}/${kortti.kortteja}`}
        oikea={rata.ohjelma ? `Ohjelma ${rata.ohjelma}` : ''} />
      <table className="kortti-taulu">
        <colgroup>
          <col className="sarake-aika" />
          <col className="sarake-nro" />
          <col className="sarake-nimi" />
          {numerot(COMPAK_KIEKKOJA).map((k) => <col key={k} />)}
          <col className="sarake-yht" />
        </colgroup>
        <thead>
          <tr>
            <th>Aika</th>
            <th>Nro</th>
            <th className="vasen">Nimi</th>
            {numerot(COMPAK_KIEKKOJA).map((k) => (
              <th key={k} className={asemanReuna(k)}>
                {k}
                {merkit.length > 0 && <span className="kiekko-merkki">{merkit[k - 1]}</span>}
              </th>
            ))}
            <th>YHT</th>
          </tr>
        </thead>
        <tbody>
          {rivit.map((rivi, i) => (
            <tr key={i} className={rivi?.tauko ? 'tauko-rivi' : ''}>
              {rivi?.tauko ? (
                <td colSpan={COMPAK_KIEKKOJA + 4} className="tauko-solu">{rivi.aika ? `${rivi.aika} ` : ''}{rivi.teksti || 'TAUKO'}</td>
              ) : (
                <>
                  <td className="pieni">{rivi?.aika || ''}</td>
                  <td className="nro">{rivi?.nro ?? ''}</td>
                  <td className="nimi">{rivi?.nimi || ''}</td>
                  {numerot(COMPAK_KIEKKOJA).map((k) => <td key={k} className={`ruutu${asemanReuna(k)}`} />)}
                  <td className="yht" />
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function vuoroTeksti(tyo) {
  const osat = [];
  if (tyo.rata?.paiva) osat.push(suomiPaiva(tyo.rata.paiva));
  if (tyo.vuoro?.aika) osat.push(`klo ${tyo.vuoro.aika}`);
  if (tyo.vuoro?.asema && Number(tyo.vuoro.asema) !== 1) osat.push(`aloitus asemalta ${tyo.vuoro.asema}`);
  return osat.join(' · ');
}

// Ryhmäkortti (ScoringLibin squad-tyyli): asemarivi, kiekkonumerot ja jokaiselle ampujalle oma rivi koko
// kierroksen kiekoille. Paksumpi viiva asemien välissä ja joka 5. kiekon jälkeen asemaa vaihtamatta.
export function RyhmaKortti({ kisa, tyo }) {
  const asemat = radanAsemat(tyo.rata);
  const kiekot = Math.max(1, radanKiekot(tyo.rata));
  const asemanAlut = new Set(asemat.map((a) => a.alku).filter((a) => a > 0));
  const merkit = asemat.flatMap((a) => (a.merkit.length ? a.merkit : Array(a.kiekot).fill('')));
  const reuna = (i) => (asemanAlut.has(i) ? ' asema-reuna' : i > 0 && i % 5 === 0 ? ' viides-reuna' : '');
  const tiivis = kiekot > RYHMAKORTIN_KIEKOT ? ' tiivis' : '';
  return (
    <section className={`tuloste-sivu vaaka ryhma-kortti${tiivis}`}>
      <Otsikko kisa={kisa} vasen={`RYHMÄ ${tyo.ryhma} · ${tyo.rata.nimi || `Layout ${tyo.rata.nro}`}`} oikea={vuoroTeksti(tyo)} />
      <table className="kortti-taulu">
        <colgroup>
          <col className="sarake-nro" />
          <col className="sarake-nimi" />
          {numerot(kiekot).map((k) => <col key={k} />)}
          <col className="sarake-yht" />
        </colgroup>
        <thead>
          <tr className="asemarivi">
            <th colSpan={2} className="vasen">Asema</th>
            {asemat.map((a) => (
              <th key={a.nro} colSpan={a.kiekot} className={a.alku > 0 ? 'asema-reuna' : ''}>{a.nro}</th>
            ))}
            <th />
          </tr>
          <tr>
            <th>Nro</th>
            <th className="vasen">Nimi</th>
            {numerot(kiekot).map((k) => (
              <th key={k} className={reuna(k - 1)}>
                {k}
                {merkit[k - 1] && <span className="kiekko-merkki">{merkit[k - 1]}</span>}
              </th>
            ))}
            <th>YHT</th>
          </tr>
        </thead>
        <tbody>
          {tyo.ampujat.map((a) => (
            <Fragment key={a.id ?? a.nro}>
              <tr className="rako"><td colSpan={kiekot + 3} /></tr>
              <tr className="ampujarivi">
                <td className="nro">{a.nro}</td>
                <td className="nimi">{a.nimi}</td>
                {numerot(kiekot).map((k) => <td key={k} className={`ruutu${reuna(k - 1)}`} />)}
                <td className="yht" />
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
      <div className="kortti-allekirjoitus">
        <span>Kirjuri</span>
        <span>Tuomari</span>
      </div>
    </section>
  );
}

// ESP / English Sporting: kuusi ampujakorttia sivulla (2 × 3), rivi per asema, ruutuja aseman suurimman
// kiekkomäärän verran; aseman kiekkomäärän yli menevät ruudut harmaana tyhjän ruudun symbolilla.
export function AmpujaKorttiSivu({ kisa, sivu, symboli = TYHJAN_SYMBOLI }) {
  const asemat = radanAsemat(sivu.rata);
  const ruutuja = ruutujaAsemalla(sivu.rata);
  const tyhjat = Array.from({ length: 6 - sivu.ampujat.length }, (_, i) => ({ tyhja: true, nro: `tyhja-${i}` }));
  return (
    <section className="tuloste-sivu vaaka ampuja-sivu">
      <Otsikko kisa={kisa}
        vasen={`RYHMÄ ${sivu.ryhma} · ${sivu.rata.nimi || `Layout ${sivu.rata.nro}`}${sivu.sivuja > 1 ? ` (${sivu.sivu}/${sivu.sivuja})` : ''}`}
        oikea={vuoroTeksti(sivu)} />
      <div className="ampujakortit" style={{ '--asemia': Math.max(asemat.length, 1) }}>
        {[...sivu.ampujat, ...tyhjat].map((a) => (
          <div key={a.id ?? a.nro} className={`ampujakortti${a.tyhja ? ' tyhja-kortti' : ''}`}>
            {!a.tyhja && (
              <table className="kortti-taulu">
                <thead>
                  <tr>
                    <th className="sarake-as">AS</th>
                    <th colSpan={ruutuja} className="vasen ampujan-nimi">
                      <span className="ampujan-nro">{a.nro}</span> {a.nimi}
                    </th>
                    <th className="sarake-yht">YHT</th>
                  </tr>
                </thead>
                <tbody>
                  {asemat.map((as) => (
                    <tr key={as.nro}>
                      <td className="nro">{as.nro}</td>
                      {numerot(ruutuja).map((k) => (k <= as.kiekot
                        ? <td key={k} className="ruutu">{as.merkit[k - 1] ? <span className="ruutu-merkki">{as.merkit[k - 1]}</span> : null}</td>
                        : <td key={k} className="ruutu pois">{symboli}</td>))}
                      <td className="yht" />
                    </tr>
                  ))}
                  <tr className="summarivi">
                    <td colSpan={ruutuja + 1} className="oikea">Yhteensä</td>
                    <td className="yht" />
                  </tr>
                </tbody>
              </table>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
