// Numerolaput ja palkintojakolista.
import { kisanPaivat, numerolapunLogot, numerolapunOtsikko, sijaArvo } from './malli.js';

// Numerolappu kuten NoSA:n ESP 200k -mallilappu (Slides, A4 vaaka): logo vasemmassa yläkulmassa, otsikko (Impact 24 pt),
// lähtönumero 170 pt, nimi, seura ja sarja 30 pt lihavoituna, sponsorien logot alarivissä. Punainen palkki ylhäällä,
// kun sarja ei tuomaroi (Bib tuomaroivat, kuten Slides-pohjan RED_BAR). koko 'A4' = yksi lappu A4-vaakasivulla,
// 'A5' = kaksi A4-pystysivulla (sama lappu pienennettynä, joten ulkoasu on sama).
function Numerolappu({ otsikko, logot, lappu }) {
  return (
    <div className="numerolappu">
      {lappu.punainenPalkki && <div className="punainen-palkki" />}
      {logot.vasen && <img className="lappu-logo lappu-logo-vasen" src={logot.vasen} alt="" />}
      {logot.oikea && <img className="lappu-logo lappu-logo-oikea" src={logot.oikea} alt="" />}
      <div className="numerolappu-otsikko">{otsikko}</div>
      <div className="numerolappu-keski">
        <div className="numerolappu-nro">{lappu.nro}</div>
        <div className="numerolappu-rivi">{lappu.nimi}</div>
        {lappu.seura && <div className="numerolappu-rivi">{lappu.seura}</div>}
        {lappu.sarja && <div className="numerolappu-rivi">{lappu.sarja}</div>}
      </div>
      {logot.ala.length > 0 && (
        <div className="numerolappu-alalogot">
          {logot.ala.map((url, i) => <img key={i} src={url} alt="" />)}
        </div>
      )}
    </div>
  );
}

export function Numerolaput({ kisa, laput, koko = 'A4' }) {
  const otsikko = numerolapunOtsikko(kisa);
  const logot = numerolapunLogot(kisa?.logot);
  const sivut = [];
  const perSivu = koko === 'A5' ? 2 : 1;
  for (let i = 0; i < laput.length; i += perSivu) sivut.push(laput.slice(i, i + perSivu));
  return sivut.map((sivu, i) => (
    <section key={i} className={`tuloste-sivu ${koko === 'A5' ? 'pysty numerolappu-a5' : 'vaaka numerolappu-a4'}`}>
      {sivu.map((lappu) => (
        <div key={lappu.avain} className="numerolappu-paikka">
          <Numerolappu otsikko={otsikko} logot={logot} lappu={lappu} />
        </div>
      ))}
    </section>
  ));
}

const ratko = (v) => (Number(v) > 0 ? v : '');

export function Palkintolista({ kisa, osiot, tulostusaika }) {
  const epavirallinen = ['KAYNNISSA', 'KÄYNNISSÄ', 'RUNNING', 'PAUSED', 'TAUOLLA'].includes(String(kisa?.tila || '').toUpperCase());
  return (
    <section className="tuloste-virta palkintolista">
      <div className="palkinto-otsikko">
        <div>
          <h1>Palkintojen jako</h1>
          <div>{kisa?.nimi}{kisa?.paikka ? `, ${kisa.paikka}` : ''} · {kisanPaivat(kisa)}</div>
        </div>
        <div className="palkinto-meta">
          {epavirallinen && <div className="epavirallinen">Epäviralliset tulokset</div>}
          <div>Tulostettu {tulostusaika.toLocaleString('fi-FI', { dateStyle: 'short', timeStyle: 'short' })}</div>
        </div>
      </div>
      {osiot.length === 0 && <p>Ei vielä tuloksia palkintosijoilla.</p>}
      {osiot.map((osio) => (
        <div key={osio.otsikko} className="palkinto-osio">
          <h2>{osio.otsikko}</h2>
          <table>
            <thead>
              {osio.tyyppi === 'joukkue'
                ? <tr><th className="sija">Sija</th><th>Joukkue / jäsenet</th><th className="luku">Tulos</th></tr>
                : <tr><th className="sija">Sija</th><th>Nimi</th><th>Seura</th><th className="luku">Tulos</th><th className="luku">R1</th><th className="luku">R2</th></tr>}
            </thead>
            <tbody>
              {osio.rivit.map((r, i) => (osio.tyyppi === 'joukkue' ? (
                <tr key={i}>
                  <td className="sija">{sijaArvo(r)}.</td>
                  <td>
                    <div className="vahva">{r.nimi}</div>
                    {r.jasenet?.length > 0 && <div className="jasenet">{r.jasenet.join(', ')}</div>}
                  </td>
                  <td className="luku vahva">{r.tulos}</td>
                </tr>
              ) : (
                <tr key={i}>
                  <td className="sija">{sijaArvo(r)}.</td>
                  <td className="vahva">{r.nimi}</td>
                  <td>{r.seura}</td>
                  <td className="luku vahva">{r.tulos}</td>
                  <td className="luku">{ratko(r.ratko1)}</td>
                  <td className="luku">{ratko(r.ratko2)}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      ))}
    </section>
  );
}
