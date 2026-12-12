/**
 * Fenêtres de réglage affichées dans la zone utilisateur de l'écran :
 *  - table d'outils et usure (manuel chap. 4, p. 4-1 à 4-4) ;
 *  - origine pièce et tableau des repères (manuel chap. 5, p. 5-1 à 5-7) ;
 *  - MDI (manuel p. 3-2).
 * Les libellés restent en anglais comme sur la commande ; les aides sont en français.
 * Saisie : clavier PC ou clavier virtuel de la tablette (champ texte natif).
 */
import { useEffect, useRef } from 'react';
import type React from 'react';
import type { LibCol, Machine } from '../machine/machine';
import { MM_PER_IN } from '../machine/settings';
import * as S from '../machine/screens';
import { useMachine } from './useMachine';

/** Formate une longueur stockée en mm dans l'unité d'affichage. */
function fmtLen(m: Machine, mm: number | null, digits?: number): string {
  if (mm === null) return '—';
  const inch = m.settings.units === 'in';
  return (inch ? mm / MM_PER_IN : mm).toFixed(digits ?? (inch ? 4 : 3));
}

const COL_TITLES: Record<LibCol, string> = {
  loc: 'Tool Loc',
  orient: 'Orient',
  type: 'Type',
  x: 'X Offset',
  z: 'Z Offset',
  r: 'Nose R',
  vec: 'Vec',
  desc: 'Description',
};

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

  const cell = (rowIdx: number, col: LibCol) => {
    const r = lib.draft.rows[rowIdx];
    switch (col) {
      case 'loc': return String(r.loc).padStart(2, '0');
      case 'orient': return r.orient;
      case 'type': return r.type;
      case 'x': return fmtLen(m, wear ? r.xWear : r.xOffset);
      case 'z': return fmtLen(m, wear ? r.zWear : r.zOffset);
      case 'r': return fmtLen(m, r.noseRadius);
      case 'vec': return r.noseVector ? String(r.noseVector) : '-';
      case 'desc': return r.description;
    }
  };

  const tap = (rowIdx: number, col: LibCol) => {
    // Toucher une case Orient/Type déjà sélectionnée passe au choix suivant.
    if (rowIdx === lib.row && col === lib.col && (col === 'orient' || col === 'type')) S.libCycle(m);
    else S.libSelect(m, rowIdx, col);
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') S.libEnter(m);
    else if (e.key === 'ArrowUp') S.libMove(m, -1, 0);
    else if (e.key === 'ArrowDown') S.libMove(m, 1, 0);
    else if (e.key === 'ArrowLeft' && !lib.input) S.libMove(m, 0, -1);
    else if (e.key === 'ArrowRight' && !lib.input) S.libMove(m, 0, 1);
    else if (e.key === ' ' && (lib.col === 'orient' || lib.col === 'type')) S.libCycle(m);
    else return;
    e.preventDefault();
  };

  const prompt =
    lib.sub === 'xdiam'
      ? 'Establish the X Diameter :'
      : lib.sub === 'measure'
        ? 'F5 Measure X / F6 Measure Z (position actuelle de l\'outil)'
        : `${COL_TITLES[lib.col]} T${String(lib.row + 1).padStart(2, '0')} :`;

  return (
    <div className="setup-win">
      <div className="hb-title">
        {wear ? 'Tool Wear Adjustment' : 'Tool Geometry Offset Library'}
        <span className="dim"> · Entry Mode : {lib.incremental ? 'Incremental' : 'Absolute'}</span>
        {!wear && (
          <span className="dim">
            {' '}· X Diam : {fmtLen(m, lib.draft.xDiam)} · Z Ref : {lib.draft.zRef === null ? '—' : fmtLen(m, lib.draft.zRef - m.settings.zMax)}
          </span>
        )}
        {lib.dirty && <span className="alert"> · non enregistré</span>}
      </div>
      <div className="tbl-wrap" ref={table}>
        <table className="tool-table">
          <thead>
            <tr>
              <th>{wear ? 'Tool' : 'Offset #'}</th>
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

// ===================== Origine pièce =====================

export function PartZeroView({ m }: { m: Machine }) {
  const s = useMachine(m);
  const pz = s.pz;
  const pos = useRef<HTMLInputElement>(null);
  useAutoFocus(pos, [pz.axis]);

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
