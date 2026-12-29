// Numerolaput ja palkintojakolista.
import { kisanPaivat, linjanSivut, numerolapunLogot, numerolapunOtsikko, sijaArvo, suomiPaiva } from './malli.js';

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

const EPAVIRALLISET = ['KAYNNISSA', 'KÄYNNISSÄ', 'RUNNING', 'PAUSED', 'TAUOLLA'];

function Otsikko({ otsikko, kisa, tulostusaika, epavirallinen }) {
  return (
    <div className="palkinto-otsikko">
      <div>
        <h1>{otsikko}</h1>
        <div>{kisa?.nimi}{kisa?.paikka ? `, ${kisa.paikka}` : ''} · {kisanPaivat(kisa)}</div>
      </div>
      <div className="palkinto-meta">
        {epavirallinen && <div className="epavirallinen">Epäviralliset tulokset</div>}
        <div>Tulostettu {tulostusaika.toLocaleString('fi-FI', { dateStyle: 'short', timeStyle: 'short' })}</div>
      </div>
    </div>
  );
}

const sarjaJaSeura = (r) => [r.sarja, r.seura].filter(Boolean).join(' · ');

// Aikataulu ilmoitustaululle (malli.aikataulunTuloste): Compak-linja radoittain rinnakkain, ryhmäaikataulu
// aika × layout ja ryhmien ampujat.
function LinjanRata({ rata }) {
  return (
    <div className="palkinto-osio aikataulu-linja">
      <h2>{rata.nimi}</h2>
      <table>
        <thead><tr><th className="aika">Aika</th><th className="nro">Nro</th><th>Nimi</th><th className="sarja">Sarja</th></tr></thead>
        <tbody>
          {rata.rivit.map((r, i) => {
            // Aika näkyy vain lähdön ensimmäisellä rivillä (ja sivun ensimmäisellä), ja uusi lähtö alkaa paksummalla viivalla.
            const uusi = i === 0 || r.tauko || rata.rivit[i - 1].tauko || rata.rivit[i - 1].aika !== r.aika;
            return r.tauko ? (
              <tr key={i} className="tauko uusi-lahto"><td className="aika">{r.aika}</td><td colSpan={3}>{r.teksti}</td></tr>
            ) : (
              <tr key={i} className={uusi ? 'uusi-lahto' : undefined}>
                <td className="aika">{uusi ? r.aika : ''}</td>
                <td className="nro">{r.nro}</td>
                <td className="rivi-nimi" title={r.seura || undefined}>{r.nimi}</td>
                <td className="sarja">{r.sarja}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function AikatauluTuloste({ kisa, aikataulu, tulostusaika, vaaka = false }) {
  const paivia = aikataulu?.paivat?.length || 0;
  const paivanOtsikko = (paiva, jatkuu) => (paivia > 1 && paiva ? <h2>{suomiPaiva(paiva)}{jatkuu ? ' (jatkuu)' : ''}</h2> : null);
  const luokka = `tuloste-virta palkintolista aikataulu-tuloste${vaaka ? ' vaaka-virta' : ''}`;
  if (aikataulu?.tyyppi === 'linja') {
    return linjanSivut(aikataulu.paivat, vaaka).map((sivu, i) => (
      <section key={i} className={luokka}>
        <Otsikko otsikko="Aikataulu" kisa={kisa} tulostusaika={tulostusaika} />
        <div className="aikataulu-paiva">
          {paivanOtsikko(sivu.paiva, sivu.jatkuu)}
          <div className="aikataulu-linjat">
            {sivu.radat.map((rata) => <LinjanRata key={rata.nro} rata={rata} />)}
          </div>
        </div>
      </section>
    ));
  }
  return (
    <section className={luokka}>
      <Otsikko otsikko="Aikataulu" kisa={kisa} tulostusaika={tulostusaika} />
      {!aikataulu && <p>Aikataulua ei ole vielä tallennettu.</p>}
      {aikataulu?.tyyppi === 'ryhmat' && (
        <>
          {aikataulu.paivat.map((p) => (
            <div key={p.paiva} className="palkinto-osio">
              {paivanOtsikko(p.paiva)}
              <table>
                <thead><tr><th className="aika">Aika</th>{p.radat.map((r) => <th key={r.nro}>{r.nimi}</th>)}</tr></thead>
                <tbody>
                  {p.ajat.map((a) => (
                    <tr key={a.aika}><td className="aika vahva">{a.aika}</td>{p.radat.map((r) => <td key={r.nro}>{a.solut[r.nro] || ''}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          {aikataulu.ryhmat.length > 0 && (
            <div className="aikataulu-ryhmat">
              {aikataulu.ryhmat.map((g) => (
                <div key={g.ryhma} className="palkinto-osio">
                  <h2>Ryhmä {g.ryhma}</h2>
                  <table>
                    <tbody>
                      {g.ampujat.map((a, i) => (
                        <tr key={i}><td className="nro">{a.nro}</td><td>{a.nimi}</td><td className="jasenet">{sarjaJaSeura(a)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

// Tulosluettelo (malli.tulosLuettelo): sarjoittain sija, numero, nimi, seura, layoutien summat, tulos ja ratkot.
export function TulosLuettelo({ kisa, osiot, radat = [], tulostusaika, vaaka = false }) {
  const epavirallinen = EPAVIRALLISET.includes(String(kisa?.tila || '').toUpperCase());
  const naytettavat = radat.filter((r) => osiot.some((o) => o.tyyppi !== 'joukkue' && o.rivit.some((x) => x.radat?.[r.nro] != null)));
  const lyhyt = (nimi) => String(nimi || '').replace(/^(Rata|Layout)\s+/i, 'R');
  return (
    <section className={`tuloste-virta palkintolista${vaaka ? ' vaaka-virta' : ''}`}>
      <Otsikko otsikko="Tulokset" kisa={kisa} tulostusaika={tulostusaika} epavirallinen={epavirallinen} />
      {osiot.length === 0 && <p>Ei vielä tuloksia.</p>}
      {osiot.map((osio) => (
        <div key={osio.otsikko} className="palkinto-osio tulos-osio">
          <h2>{osio.otsikko}</h2>
          <table>
            <thead>
              {osio.tyyppi === 'joukkue'
                ? <tr><th className="sija">Sija</th><th>Joukkue / jäsenet</th><th className="luku">Tulos</th></tr>
                : (
                  <tr>
                    <th className="sija">Sija</th><th className="nro">Nro</th><th>Nimi</th>{osio.yhteinen && <th className="sarja">Sarja</th>}<th>Seura</th>
                    {naytettavat.map((r) => <th key={r.nro} className="luku rata" title={r.nimi}>{lyhyt(r.nimi)}</th>)}
                    <th className="luku">Tulos</th><th className="luku">R1</th><th className="luku">R2</th>
                  </tr>
                )}
            </thead>
            <tbody>
              {osio.rivit.map((r, i) => (osio.tyyppi === 'joukkue' ? (
                <tr key={i}>
                  <td className="sija">{sijaArvo(r)}.</td>
                  <td><div className="vahva">{r.nimi}</div>{r.jasenet?.length > 0 && <div className="jasenet">{r.jasenet.join(', ')}</div>}</td>
                  <td className="luku vahva">{r.tulos}</td>
                </tr>
              ) : (
                <tr key={i}>
                  <td className="sija">{osio.tyyppi === 'tila' ? '' : `${sijaArvo(r)}.`}</td>
                  <td className="nro">{r.nro ?? ''}</td>
                  <td className="vahva">{r.nimi}</td>
                  {osio.yhteinen && <td className="sarja">{r.sarja}</td>}
                  <td>{r.seura}</td>
                  {naytettavat.map((rata) => <td key={rata.nro} className="luku rata">{r.radat?.[rata.nro] ?? ''}</td>)}
                  <td className="luku vahva">{osio.tyyppi === 'tila' ? r.tulostila : r.tulos}</td>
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
