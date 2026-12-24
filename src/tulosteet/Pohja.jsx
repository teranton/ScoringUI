// Tallennetun pohjan numerolappu (src/tulosteet/pohja.js): elementit absoluuttisesti millimetreinä, paikkamerkit
// korvattuna lapun tiedoilla. RED_BAR-muoto näkyy vain lapulla, jolla on punainen palkki (kuten BibModulessa).
import { useEffect } from 'react';
import { numerolapunOtsikko } from './malli.js';
import { paikkamerkkienArvot, pohjanSivu, taytaPaikkamerkit } from './pohja.js';

const MM = (n) => `${n}mm`;
const JARJESTELMAFONTIT = new Set(['arial', 'impact', 'times new roman', 'georgia', 'verdana', 'courier new', 'trebuchet ms',
  'comic sans ms', 'calibri', 'helvetica', 'tahoma', 'sans-serif', 'serif']);
const TASAUS = { vasen: 'left', keski: 'center', oikea: 'right', tasattu: 'justify' };
const PYSTY = { ylos: 'flex-start', keski: 'center', alas: 'flex-end' };

function rgba(vari, peitto = 1) {
  if (!vari) return 'transparent';
  if (peitto >= 1) return vari;
  const n = parseInt(vari.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${peitto})`;
}

// Slidesin fontit ovat Google Fontteja: ladataan ne, joita koneella ei yleensä ole.
function usePohjanFontit(pohja) {
  useEffect(() => {
    if (!pohja) return undefined;
    const fontit = new Map();
    for (const e of pohja.elementit) {
      for (const k of e.teksti?.kappaleet || []) {
        for (const o of k.osat) {
          if (JARJESTELMAFONTIT.has(o.fontti.toLowerCase())) continue;
          if (!fontit.has(o.fontti)) fontit.set(o.fontti, new Set());
          fontit.get(o.fontti).add(o.paksuus || 400);
        }
      }
    }
    if (!fontit.size) return undefined;
    // Yksi linkki per fontti ja paksuus: Google hylkää koko pyynnön, jos yksikin perhe tai paksuus puuttuu.
    const linkit = [...fontit].flatMap(([nimi, paksuudet]) => [...paksuudet].map((paksuus) => {
      const linkki = document.createElement('link');
      linkki.rel = 'stylesheet';
      linkki.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(nimi).replace(/%20/g, '+')}:wght@${paksuus}&display=block`;
      document.head.appendChild(linkki);
      return linkki;
    }));
    return () => linkit.forEach((l) => l.remove());
  }, [pohja]);
}

function Teksti({ teksti, arvot }) {
  const s = teksti.sisennys;
  return (
    <div className="pohja-teksti" style={{
      justifyContent: PYSTY[teksti.pystyTasaus], padding: `${MM(s.y)} ${MM(s.o)} ${MM(s.a)} ${MM(s.v)}`
    }}>
      {teksti.kappaleet.map((k, i) => (
        <p key={i} style={{
          textAlign: TASAUS[k.tasaus], lineHeight: 1.2 * k.rivivali / 100, margin: `${k.ennenPt}pt 0 ${k.jalkeenPt}pt`
        }}>
          {k.osat.length ? k.osat.map((o, j) => (
            <span key={j} style={{
              fontFamily: `'${o.fontti}', Arial, sans-serif`, fontSize: `${o.kokoPt}pt`, fontWeight: o.paksuus,
              fontStyle: o.kursiivi ? 'italic' : 'normal', textDecoration: o.alleviivattu ? 'underline' : 'none', color: o.vari
            }}>{taytaPaikkamerkit(o.teksti, arvot)}</span>
          )) : <span style={{ fontSize: `${k.tyhjaPt || 18}pt` }}>{'\u00a0'}</span>}
        </p>
      ))}
    </div>
  );
}

function Elementti({ e, arvot, palkki }) {
  if (e.tyyppi === 'viiva') {
    return (
      <svg className="pohja-viiva" width="100%" height="100%">
        <line x1={MM(e.x1)} y1={MM(e.y1)} x2={MM(e.x2)} y2={MM(e.y2)} stroke={e.vari} strokeWidth={MM(e.leveysMm)} />
      </svg>
    );
  }
  const laatikko = {
    left: MM(e.x), top: MM(e.y), width: MM(e.w), height: MM(e.h), transform: e.kierto ? `rotate(${e.kierto}deg)` : undefined
  };
  if (e.tyyppi === 'kuva') return <img className="pohja-elementti" style={laatikko} src={e.src} alt="" />;
  if (e.rooli === 'punainenPalkki' && !palkki) return null;
  const pyoristys = e.muoto === 'ellipsi' ? '50%' : e.muoto === 'pyorea' ? MM(Math.min(e.w, e.h) * 0.16) : 0;
  return (
    <div className="pohja-elementti" style={{
      ...laatikko, background: e.muoto === 'ei' ? 'transparent' : rgba(e.tayte, e.peitto), borderRadius: pyoristys,
      border: e.reuna ? `${MM(e.reuna.leveysMm)} solid ${e.reuna.vari}` : 'none'
    }}>
      {e.teksti && <Teksti teksti={e.teksti} arvot={arvot} />}
    </div>
  );
}

export function PohjaLappu({ pohja, lappu, otsikko }) {
  const arvot = paikkamerkkienArvot(lappu, otsikko);
  return (
    <div className="pohjalappu" style={{ width: MM(pohja.leveysMm), height: MM(pohja.korkeusMm), background: pohja.taustaVari || '#ffffff' }}>
      {pohja.elementit.map((e, i) => <Elementti key={i} e={e} arvot={arvot} palkki={Boolean(lappu.punainenPalkki)} />)}
    </div>
  );
}

export function PohjaNumerolaput({ kisa, laput, pohja, koko = 'A4' }) {
  usePohjanFontit(pohja);
  const otsikko = numerolapunOtsikko(kisa);
  const { suunta, paikka: [pw, ph], rinnakkain } = pohjanSivu(pohja, koko);
  const zoom = Math.min(pw / pohja.leveysMm, ph / pohja.korkeusMm);
  const perSivu = koko === 'A5' ? 2 : 1;
  const sivut = [];
  for (let i = 0; i < laput.length; i += perSivu) sivut.push(laput.slice(i, i + perSivu));
  return sivut.map((sivu, i) => (
    <section key={i} className={`tuloste-sivu pohjasivu ${suunta === 'portrait' ? 'pysty' : 'vaaka'}${rinnakkain ? ' rinnakkain' : ''}`}>
      {sivu.map((lappu) => (
        <div key={lappu.avain} className="pohja-paikka" style={{ width: MM(pw), height: MM(ph) }}>
          <div style={{ zoom }}>
            <PohjaLappu pohja={pohja} lappu={lappu} otsikko={otsikko} />
          </div>
        </div>
      ))}
    </section>
  ));
}
