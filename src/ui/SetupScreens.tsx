/**
 * Fenêtres de réglage affichées dans la zone utilisateur de l'écran :
 *  - table d'outils et usure (manuel chap. 4, p. 4-1 à 4-4) ;
 *  - origine pièce et menu WCS Configuration : points de retour, repères, enveloppe (manuel chap. 5, p. 5-1 à 5-9) ;
 *  - MDI (manuel p. 3-2).
 * Les libellés restent en anglais comme sur la commande ; les aides sont en français.
 * Saisie : clavier PC ou clavier virtuel de la tablette (champ texte natif).
 */
import { useEffect, useRef } from 'react';
import type React from 'react';
import type { LibCol, Machine } from '../machine/machine';
import { MM_PER_IN } from '../machine/settings';
import { suggestedVectors } from '../machine/tools';
import * as S from '../machine/screens';
import { useMachine } from './useMachine';

/** Formate une longueur stockée en mm dans l'unité d'affichage. */
function fmtLen(m: Machine, mm: number | null, digits?: number): string {
  if (mm === null) return '—';
  const inch = m.settings.units === 'in';
  return (inch ? mm / MM_PER_IN : mm).toFixed(digits ?? (inch ? 4 : 3));
}

/** En-têtes des colonnes, comme sur la capture du manuel p. 4-1. */
const COL_TITLES: Record<LibCol, string> = {
  loc: 'Tool Loc',
  orient: 'Tool Orient',
  type: 'Tool Type',
  appr: 'Approach',
  x: 'X Offset',
  z: 'Z Offset',
  r: 'Nose Radius',
  vec: 'Nose Vector',
  spin: 'Spin Dir',
  max: 'Max Spin',
  cool: 'Coolant',
  desc: 'Description',
};

/**
 * Schéma d'aide des Nose Vectors, en haut à droite de l'écran réel (manuel p. 4-2, 4-6 et 4-7) :
 * les 8 directions des p. 11-8 et 11-9 autour d'un point, les vecteurs suggérés en vert, le vecteur choisi
 * entouré s'il est suggéré, barré sinon.
 */
function NoseVectorHelp({ orient, type, value }: { orient: Parameters<typeof suggestedVectors>[0]; type: string; value: number }) {
  const sug = suggestedVectors(orient, type);
  // Direction de chaque vecteur dans le repère Z vers la droite, X+ vers le haut (manuel p. 11-8 et 11-9).
  const dir: Record<number, [number, number]> = { 1: [1, 1], 2: [-1, 1], 3: [-1, -1], 4: [1, -1], 5: [1, 0], 6: [0, 1], 7: [-1, 0], 8: [0, -1] };
  const c = { x: 70, y: 52 };
  return (
    <svg className="nv-help" viewBox="0 0 150 104" role="img" aria-label={`Nose vectors suggérés : ${sug.join(', ')}`}>
      <line x1={10} y1={96} x2={140} y2={96} className="nv-axis" />
      <line x1={10} y1={96} x2={10} y2={6} className="nv-axis" />
      <text x={128} y={90} className="nv-lbl">Z+</text>
      <text x={14} y={14} className="nv-lbl">X+</text>
      <circle cx={c.x} cy={c.y} r={2} className="nv-dot" />
      {Object.entries(dir).map(([k, [dz, dx]]) => {
        const n = Number(k);
        const on = sug.includes(n);
        const len = dz && dx ? 26 : 32;
        const ex = c.x + (dz * len) / Math.hypot(dz, dx);
        const ey = c.y - (dx * len) / Math.hypot(dz, dx);
        const tx = c.x + (dz * (len + 11)) / Math.hypot(dz, dx);
        const ty = c.y - (dx * (len + 11)) / Math.hypot(dz, dx) + 4;
        return (
          <g key={n} className={on ? 'nv-on' : 'nv-off'}>
            {on && <line x1={c.x} y1={c.y} x2={ex} y2={ey} />}
            <text x={tx} y={ty} textAnchor="middle">{n}</text>
            {value === n && (on ? <circle cx={tx} cy={ty - 4} r={7} className="nv-pick" /> : <line x1={tx - 7} y1={ty + 2} x2={tx + 7} y2={ty - 10} className="nv-cross" />)}
          </g>
        );
      })}
    </svg>
  );
}

/** Colonnes qui se changent par la barre d'espace ou un second toucher (choix dans une liste). */
const CYCLE_COLS: LibCol[] = ['orient', 'type', 'appr', 'spin', 'cool'];

/** Garde le focus sur le champ de saisie (clavier PC) sans ouvrir le clavier virtuel au chargement. */
function useAutoFocus(ref: React.RefObject<HTMLInputElement | null>, deps: unknown[]) {
  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) ref.current?.focus();
  }, deps);
}

// ===================== Table d'outils / usure =====================

export function ToolLibraryView({ m }: { m: Machine }) {
  const s = useMachine(m);
  const lib = s.lib;
  const input = useRef<HTMLInputElement>(null);
  const table = useRef<HTMLDivElement>(null);
  useAutoFocus(input, [lib?.row, lib?.col, lib?.sub]);
  // La ligne du curseur reste visible quand la table défile.
  useEffect(() => {
    table.current?.querySelector('tr.cur')?.scrollIntoView({ block: 'nearest' });
  }, [lib?.row]);
  if (!lib) return null;
  const wear = lib.mode === 'wear';
  const cols = wear ? S.WEAR_COLS : S.GEOMETRY_COLS;
  const curRow = lib.draft.rows[lib.row];
  // Comparateur simulé pour centrer un foret (X Diam = 0, manuel p. 4-12) : écart de la pointe à l'axe.
  const indicator = !wear && lib.draft.xDiam === 0 ? m.tipPos().x / 2 : null;

  const cell = (rowIdx: number, col: LibCol) => {
    const r = lib.draft.rows[rowIdx];
    switch (col) {
      case 'loc': return 'T' + String(r.loc).padStart(2, '0');
      case 'orient': return r.orient;
      case 'type': return r.type;
      case 'appr': return S.approachLabel(m);
      case 'spin': return r.spinDir;
      case 'max': return String(r.maxSpin);
      case 'cool': return r.coolant;
      case 'x': return fmtLen(m, wear ? r.xWear : r.xOffset);
      case 'z': return fmtLen(m, wear ? r.zWear : r.zOffset);
      case 'r': return fmtLen(m, r.noseRadius);
      case 'vec': return r.noseVector ? String(r.noseVector) : '-';
      case 'desc': return r.description;
    }
  };

  const tap = (rowIdx: number, col: LibCol) => {
    // Toucher une case Orient/Type déjà sélectionnée passe au choix suivant.
    if (rowIdx === lib.row && col === lib.col && CYCLE_COLS.includes(col)) S.libCycle(m);
    else S.libSelect(m, rowIdx, col);
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') S.libEnter(m);
    else if (e.key === 'ArrowUp') S.libMove(m, -1, 0);
    else if (e.key === 'ArrowDown') S.libMove(m, 1, 0);
    else if (e.key === 'ArrowLeft' && !lib.input) S.libMove(m, 0, -1);
    else if (e.key === 'ArrowRight' && !lib.input) S.libMove(m, 0, 1);
    else if (e.key === ' ' && CYCLE_COLS.includes(lib.col)) S.libCycle(m);
    else return;
    e.preventDefault();
  };

  const prompt =
    lib.sub === 'xdiam'
      ? 'Establish the X Diameter :'
      : lib.sub === 'zref'
        ? 'Establish the Z Reference (machine) :'
      : lib.sub === 'measure'
        ? 'F5 Measure X / F6 Measure Z (position actuelle de l\'outil)'
        : `${COL_TITLES[lib.col]} T${String(lib.row + 1).padStart(2, '0')} :`;

  return (
    <div className="setup-win">
      <div className="lib-head">
        <div>
          <div className="hb-title">
            {wear ? 'Tool Wear Adjustment' : 'Tool Library'}
            {lib.dirty && <span className="alert"> · non enregistré</span>}
          </div>
          <div className="lib-foot small">
            {!wear && (
              <span>
                X Diam: {fmtLen(m, lib.draft.xDiam)} · Z Ref: {lib.draft.zRef === null ? '—' : fmtLen(m, lib.draft.zRef - m.settings.zMax)}
              </span>
            )}
            <span>Entry mode: {lib.incremental ? 'incremental' : 'absolute'}</span>
            {indicator !== null && (
              <span className={Math.abs(indicator) < 0.0005 ? 'v' : 'alert'}>
                Comparateur : écart à l'axe {fmtLen(m, indicator)} (0 = outil centré, puis F2 ► F5)
              </span>
            )}
            {!wear && (lib.col === 'spin' || lib.col === 'max' || lib.col === 'cool') && (
              <span className="dim">Spin Dir, Max Spin et Coolant servent aux programmes Intercon (phase 5) ; sans effet sur un programme G-code. [manuel p. 4-2]</span>
            )}
          </div>
        </div>
        {!wear && <NoseVectorHelp orient={curRow.orient} type={curRow.type} value={curRow.noseVector} />}
      </div>
      <div className="tbl-wrap" ref={table}>
        <table className={`tool-table${wear ? '' : ' geometry'}`}>
          <thead>
            <tr>
              <th>{wear ? 'Tool' : 'Off. #'}</th>
              {cols.map((c) => <th key={c}>{wear ? (c === 'x' ? 'X' : 'Z') : COL_TITLES[c]}</th>)}
              {wear && <th>Description</th>}
            </tr>
          </thead>
          <tbody>
            {lib.draft.rows.map((r, i) => (
              <tr key={i} className={`${i === lib.row ? 'cur' : ''}${r.loc === s.toolNum ? ' inplace' : ''}`}>
                <th>{(wear ? 'T' : '') + String(i + 1).padStart(2, '0')}</th>
                {cols.map((c) => (
                  <td key={c} className={i === lib.row && c === lib.col ? 'sel' : ''} onClick={() => tap(i, c)}>
                    {cell(i, c)}
                  </td>
                ))}
                {wear && <td className="dim">{r.description}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="entry">
        <label>
          {prompt}{' '}
          {lib.sub !== 'measure' && (
            <input
              ref={input}
              value={lib.input}
              inputMode={lib.col === 'desc' && !lib.sub ? 'text' : 'decimal'}
              onChange={(e) => S.libSetInput(m, e.target.value)}
              onKeyDown={onKey}
              aria-label="Saisie"
            />
          )}
        </label>
        {lib.sub !== 'measure' && (
          <button type="button" className="enter-btn" onClick={() => S.libEnter(m)}>Entrée</button>
        )}
        <span className="dim small">
          Ligne surlignée en vert = outil en place (T{String(s.toolNum).padStart(2, '0')}). [manuel p. 4-1 à 4-4]
        </span>
      </div>
    </div>
  );
}

// ===================== Menu WCS Configuration : points de retour et enveloppe =====================

/**
 * Pages F1 Reference Return Points (p. 5-6) et F3 Work Envelope (p. 5-9) : valeurs en coordonnées machine,
 * X en rayon. Disposition reprise de la capture p. 5-6 : une ligne par axe (Z puis X), une colonne par point.
 */
function WcsConfigEdit({ m }: { m: Machine }) {
  const s = useMachine(m);
  const pz = s.pz;
  const draft = pz.draft ?? {};
  const cell = (key: string, mm: number) => (
    <input
      className="cell-input"
      inputMode="decimal"
      value={draft[key] ?? fmtLen(m, mm)}
      onChange={(e) => S.pzDraft(m, key, e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') S.pzSaveTable(m);
      }}
    />
  );
  if (pz.table === 'returns') {
    return (
      <div className="setup-win">
        <div className="hb-title">WCS Configuration · Reference Return Points</div>
        <table className="tool-table">
          <thead>
            <tr><th>Axis</th><th>Return #1 (G28)</th><th>Return #2 (G30)</th><th>Return #3 (G30 P3)</th><th>Return #4 (G30 P4)</th></tr>
          </thead>
          <tbody>
            {(['z', 'x'] as const).map((axis) => (
              <tr key={axis}>
                <th>{axis.toUpperCase()}</th>
                {s.returns.map((p, i) => <td key={i}>{cell(S.returnKey(i, axis), p[axis])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="dim small">
          Coordonnées machine (0 = origine machine), X en rayon. Le point n° 1 est la position de TOOL CHECK et de changement
          d'outil (G28). F10 Save. [manuel p. 5-6, 11-5, 11-6]
        </div>
      </div>
    );
  }
  return (
    <div className="setup-win">
      <div className="hb-title">WCS Configuration · Work Envelope (G22)</div>
      <table className="tool-table">
        <thead>
          <tr><th>Axis</th><th>+ limit</th><th>− limit</th></tr>
        </thead>
        <tbody>
          {(['z', 'x'] as const).map((axis) => (
            <tr key={axis}>
              <th>{axis.toUpperCase()}</th>
              <td>{cell(S.envelopeKey('plus', axis), s.envelope.plus[axis])}</td>
              <td>{cell(S.envelopeKey('minus', axis), s.envelope.minus[axis])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="dim small">
        Limites de G22 en coordonnées machine, X en rayon. Un G22 avec des valeurs les remplace ; G22 seul les reprend. Elles
        ne s'appliquent qu'aux mouvements programmés, pas au jog. F10 Save. [manuel p. 5-9, 11-5]
      </div>
    </div>
  );
}

// ===================== Origine pièce =====================

export function PartZeroView({ m }: { m: Machine }) {
  const s = useMachine(m);
  const pz = s.pz;
  const pos = useRef<HTMLInputElement>(null);
  useAutoFocus(pos, [pz.axis]);

  if (pz.table === 'returns' || pz.table === 'envelope') return <WcsConfigEdit m={m} />;
  if (pz.table) {
    // Tableau des repères en coordonnées machine, X en rayon (manuel p. 5-6 et 5-7).
    return (
      <div className="setup-win">
        <div className="hb-title">WCS Configuration · Origins of Work Coordinate Systems</div>
        <table className="tool-table">
          <thead>
            <tr><th>WCS</th><th>X (radius)</th><th>Z</th></tr>
          </thead>
          <tbody>
            {s.wcs.map((w, i) => (
              <tr key={i} className={i === s.activeWcs ? 'cur' : ''}>
                <th>#{i + 1} G{54 + i}</th>
                <td>{fmtLen(m, (w.x - m.settings.xMaxDia) / 2)}</td>
                <td>{fmtLen(m, w.z - m.settings.zMax)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="dim small">
          Valeurs en coordonnées machine, X en rayon (manuel p. 5-6). Ici en lecture seule : la méthode conseillée est l'écran
          Part Zero (manuel p. 5-7). ESC pour revenir.
        </div>
      </div>
    );
  }

  const onKey = (field: 'position' | 'tool') => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (field === 'position') S.pzSetField(m, 'tool', pz.tool);
      e.preventDefault();
    } else if (e.key === ' ' && pz.axis === 'X') {
      S.pzToggleSetAll(m);
      e.preventDefault();
    }
  };

  return (
    <div className="setup-win">
      <div className="hb-title">
        Part Zero Setup · WCS #{s.activeWcs + 1} (G{54 + s.activeWcs})
      </div>
      <div className="pz-grid">
        <span>Axis :</span>
        <b>{pz.axis}</b>
        <span>Position :</span>
        <input
          ref={pos}
          value={pz.position}
          inputMode="decimal"
          onChange={(e) => S.pzSetField(m, 'position', e.target.value)}
          onKeyDown={onKey('position')}
          aria-label="Position"
        />
        <span>Tool Number :</span>
        <input
          value={pz.tool}
          inputMode="numeric"
          onChange={(e) => S.pzSetField(m, 'tool', e.target.value)}
          onKeyDown={onKey('tool')}
          aria-label="Tool Number"
        />
        {pz.axis === 'X' && (
          <>
            <span>Set All WCS :</span>
            <button type="button" className="toggle" onClick={() => S.pzToggleSetAll(m)}>
              {pz.setAll ? 'Yes' : 'No'}
            </button>
          </>
        )}
      </div>
      <div className="dim small">
        {pz.axis === 'Z'
          ? 'Z : outil contre la face (ou après une passe de dressage), Position = 0, puis F10 Set. [manuel p. 5-3 et 5-4]'
          : 'X : outil sur le diamètre usiné, Position = diamètre mesuré, puis F10 Set. Espace = Set All WCS. [manuel p. 5-4 et 5-5]'}
      </div>
    </div>
  );
}

// ===================== MDI =====================

export function MdiView({ m }: { m: Machine }) {
  const s = useMachine(m);
  const input = useRef<HTMLInputElement>(null);
  useAutoFocus(input, [s.mdi.history.length]);
  return (
    <div className="setup-win mdi">
      <div className="hb-title">MDI</div>
      <div className="mdi-hist">
        {s.mdi.history.slice(-4).map((h, i) => (
          <div key={i} className={h.ok ? '' : 'err'}>
            Block? {h.text} {h.ok ? '' : ' ✗'}
          </div>
        ))}
      </div>
      <label className="entry">
        Block?{' '}
        <input
          ref={input}
          value={s.mdi.input}
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => S.mdiSetInput(m, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              m.msg('Press CYCLE START (ou Alt+S) pour exécuter la ligne. [manuel p. 3-2]', 'help');
            }
          }}
          aria-label="Bloc MDI"
        />
      </label>
      <div className="dim small">
        Exemples : <code>S500 M3</code> · <code>T0202</code> · <code>G0 X30 Z2</code> · <code>G1 Z-20 F0.15</code> · <code>G28</code> ·{' '}
        <code>G50 X0 Z0</code>. [manuel p. 3-2 et chap. 11]
      </div>
    </div>
  );
}
