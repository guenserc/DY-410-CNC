/**
 * Écrans ajoutés en phase 5a (partie 2) :
 *  - dialogue de l'opérateur pour INPUT (manuel p. 10-10) et M200, M201, M224, M225 (p. 12-14) ;
 *  - Power Feed, Setup ► F4 Feed (p. 6-5), avec les manivelles quand les moteurs sont libres (F3 Free XZ) ;
 *  - F7 Utility (chap. 7, p. 7-1 à 7-3) et son F9 Logs ;
 *  - Run-Time Graphics, le graphique pendant l'exécution (p. 6-2, F10 RTG du menu Run p. 6-5).
 * Les textes de la commande restent en anglais ; les aides du simulateur sont en français.
 */
import { useEffect, useRef } from 'react';
import type { Machine } from '../machine/machine';
import { useMachine } from './useMachine';

// ===================== dialogue INPUT / M200 / M224 / M225 =====================

export function OperatorDialogView({ m }: { m: Machine }) {
  const s = useMachine(m);
  const d = s.dialog;
  if (!d) return null;
  const asks = d.varNo !== undefined;
  const title = d.kind === 'input' ? 'INPUT' : d.kind.toUpperCase();
  return (
    <div className="op-dialog" role="dialog" aria-label="Message du programme">
      <div className="hb-title">{title}</div>
      <div className="op-text">{d.text}</div>
      {asks && (
        <input
          className="op-input"
          autoFocus
          inputMode="decimal"
          value={d.value}
          placeholder={d.varNo! >= 300 && d.varNo! <= 399 ? 'texte' : 'nombre ou calcul, ex. 2.5 ou [#100/2]'}
          onChange={(e) => m.setDialogValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') m.cycleStart();
          }}
        />
      )}
      {d.error && <div className="msg error">{d.error}</div>}
      <div className="dim small">
        {d.remaining !== null ? `Disparaît dans ${Math.ceil(d.remaining)} s, ou ` : ''}
        CYCLE START (Alt+S{asks ? ' ou Entrée' : ''}) pour continuer
        {asks ? `, la réponse va dans #${d.varNo}` : ''}. ESC annule le job.{' '}
        <span className="src">[manuel p. {d.kind === 'input' ? '10-10' : '12-14'}]</span>
      </div>
    </div>
  );
}

// ===================== Power Feed (Setup ► F4 Feed) =====================

/** Pas d'un cran de manivelle, mm. */
const CRANK_STEPS = [-1, -0.1, -0.01, 0.01, 0.1, 1];

export function PowerFeedView({ m }: { m: Machine }) {
  const s = useMachine(m);
  const pf = s.pf;
  const units = m.settings.units === 'in' ? 'in' : 'mm';
  const free = s.freeAxes.x || s.freeAxes.z;
  return (
    <div className="setup-win">
      <div className="hb-title">Power Feed</div>
      <div className="pf-row">
        <span>Axis</span>
        {(['X', 'Z'] as const).map((a) => (
          <button key={a} type="button" className={`pf-axis${pf.axis === a ? ' on' : ''}`} onClick={() => m.updatePowerFeed({ axis: a })}>
            {a}
            {a === 'X' ? ' ⌀' : ''}
          </button>
        ))}
      </div>
      <label className="pf-row">
        <span>Position / distance ({units})</span>
        <input className="cell-input" inputMode="decimal" value={pf.value} onChange={(e) => m.updatePowerFeed({ value: e.target.value })} />
      </label>
      <label className="pf-row">
        <span>Feedrate ({units}/min)</span>
        <input className="cell-input" inputMode="decimal" value={pf.feed} onChange={(e) => m.updatePowerFeed({ feed: e.target.value })} />
      </label>
      <div className="dim small">
        F1 Abs : aller à la cote (repère pièce actif, X en diamètre). F2 Inc : avancer de la distance. F3 Free XZ : moteurs
        sans puissance. F4 Power XZ : moteurs sous puissance. <span className="src">[manuel p. 6-5]</span>
      </div>
      <div className={`pf-motors${free ? ' alert' : ''}`}>
        Motors : X {s.freeAxes.x ? 'FREE' : 'powered'} · Z {s.freeAxes.z ? 'FREE' : 'powered'}
      </div>
      {free && (
        <div className="cranks">
          <div className="dim small">
            i Moteurs libres : on usine à la main avec les manivelles du chariot (un appui = un cran). La DY 410 a-t-elle ces
            manivelles ? À vérifier sur la machine. <span className="src">[manuel p. 6-5 ; manivelles = choix du simulateur]</span>
          </div>
          {(['X', 'Z'] as const).map((a) =>
            s.freeAxes[a === 'X' ? 'x' : 'z'] ? (
              <div className="pf-row" key={a}>
                <span>Manivelle {a}</span>
                {CRANK_STEPS.map((v) => (
                  <button key={v} type="button" className="crank-btn" onClick={() => m.crank(a, v)}>
                    {v > 0 ? '+' : '−'}
                    {Math.abs(v)}
                  </button>
                ))}
              </div>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}

// ===================== F7 Utility et F9 Logs =====================

export function UtilityView() {
  return (
    <div className="menu-title">
      Utility
      <div className="dim">
        F9 Logs : messages et erreurs enregistrés par la commande. Les autres menus (sauvegardes, fichiers, maintenance, options)
        agissent sur l'ordinateur de la machine et ne sont pas simulés. <span className="src">[manuel chap. 7, p. 7-1 à 7-3]</span>
      </div>
    </div>
  );
}

export function LogsView({ m }: { m: Machine }) {
  const s = useMachine(m);
  const ref = useRef<HTMLDivElement>(null);
  const time = (t: number) => new Date(t).toLocaleTimeString();
  // Le plus récent en bas, visible à l'ouverture (comme « End », p. 7-3).
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [s.log.length, s.logView]);
  if (s.logView === 'stats') {
    // F2 Stats : nombre de fois où chaque erreur ou avertissement a été enregistré (p. 7-3).
    const counts = new Map<string, number>();
    for (const l of s.log) if (l.kind === 'error' || l.kind === 'warn') counts.set(l.text, (counts.get(l.text) ?? 0) + 1);
    const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    return (
      <div className="setup-win">
        <div className="hb-title">Logs – Stats</div>
        <div className="log-list">
          {rows.length === 0 && <div className="dim">Aucune erreur enregistrée.</div>}
          {rows.map(([text, n]) => (
            <div key={text}>
              <span className="v">{n}×</span> {text}
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="setup-win">
      <div className="hb-title">Logs – Errors ({s.log.length})</div>
      <div className="log-list" ref={ref}>
        {s.log.map((l, i) => (
          <div key={i} className={`msg ${l.kind}`}>
            <span className="dim">{time(l.t)}</span> {l.text}
          </div>
        ))}
      </div>
      <div className="dim small">
        F1 Errors : journal · F2 Stats : nombre de chaque erreur · F3 Export : fichier texte. <span className="src">[manuel p. 7-3]</span>
      </div>
    </div>
  );
}

/** F3 Export : télécharge le journal (p. 7-3 : « Exports the log to a destination of your choosing »). */
export function exportLog(m: Machine) {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(new Blob([m.logText()], { type: 'text/plain' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'cnc-log.txt';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  m.msg('Journal téléchargé (cnc-log.txt).');
}

// ===================== Run-Time Graphics =====================

/**
 * Graphique pendant l'exécution (p. 6-2) : brut, mandrin, trace de l'outil depuis le départ (ou depuis F7 Clear),
 * et position de l'outil. F9 cache la trace, F8 revient aux lignes de G-code.
 */
export function RtgView({ m }: { m: Machine }) {
  const s = useMachine(m);
  const st = m.settings;
  const j = s.job;
  const trace = s.trace.slice(j.rtgFrom);
  const tip = m.tipPos();
  const stockR = st.stockDia / 2;
  let zMin = -st.chuckLength * 0.3;
  let zMax = st.stockStickout + 10;
  let rMax = stockR + 10;
  for (const p of trace) {
    if (p.k === 'r') continue;
    zMin = Math.min(zMin, p.z);
    zMax = Math.max(zMax, p.z);
    rMax = Math.max(rMax, Math.abs(p.x) / 2);
  }
  const W = 1000;
  const H = 360;
  const scale = Math.min(W / (zMax - zMin), H / (rMax + 5)) * 0.9;
  const flip = st.xPlusDown ? 1 : -1;
  const X = (z: number) => W / 2 + (z - (zMin + zMax) / 2) * scale;
  // L'axe de la pièce est en haut (X+ vers le bas, tourelle devant) ou en bas (X+ vers le haut).
  const Y = (r: number) => (flip > 0 ? 20 : H - 20) + flip * r * scale;
  // Trace en morceaux : un nouveau morceau à chaque « s » (nouveau départ).
  let d = '';
  for (const p of trace) d += `${p.k === 's' || !d ? 'M' : 'L'}${X(p.z).toFixed(1)} ${Y(p.x / 2).toFixed(1)}`;
  const cur = j.current >= 0 ? j.lines[j.current] : '';
  return (
    <div className="rtg">
      <div className="small">
        <b>{j.name}</b> · Run-Time Graphics · <span className="v">{cur || ' '}</span>
      </div>
      <svg className="graph-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Graphique pendant l'exécution">
        <rect x={X(-st.chuckLength)} y={Math.min(Y(0), Y(st.chuckDia / 2))} width={st.chuckLength * scale} height={(st.chuckDia / 2) * scale} className="g-chuck" />
        <rect x={X(0)} y={Math.min(Y(0), Y(stockR))} width={st.stockStickout * scale} height={stockR * scale} className="g-stock" />
        <line x1={0} x2={W} y1={Y(0)} y2={Y(0)} className="g-axis" />
        {j.rtgTrail && <path d={d} className="g-feed" />}
        <circle cx={X(tip.z)} cy={Y(tip.x / 2)} r={6} className="g-tool" />
      </svg>
      <div className="dim small">
        F7 Clear : efface la trace · F8 G-Code : lignes du programme · F9 Trail : trace oui/non. <span className="src">[manuel p. 6-2]</span>
      </div>
    </div>
  );
}
