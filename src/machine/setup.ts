/**
 * Données de réglage gardées entre deux séances, comme sur la vraie commande :
 * table d'outils, origines pièce (WCS) et outil en place.
 * Manuel p. 5-8 : « the control will remember this position as the Part Zero for that WCS until you
 * change it, even if the control is shut off ». Ici : stockage local du navigateur (localStorage).
 */
import type { Pos } from './machine';
import type { Settings } from './settings';
import { presetLibrary, ToolLibrary } from './tools';

export interface SetupData {
  library: ToolLibrary;
  /** Origines G54..G59 (6 repères standard, manuel p. 5-2), en coordonnées du chariot. */
  wcs: Pos[];
  activeWcs: number;
  toolNum: number;
  offsetNum: number;
  /**
   * Points de retour 1 à 4 (G28, G30, G30 P3, G30 P4), écran F1 Setup ► F1 Part ► F9 ► F1 (manuel p. 5-6).
   * En coordonnées MACHINE (0 = origine machine), X en RAYON comme sur cet écran.
   */
  returns: Pos[];
  /** Enveloppe de travail G22 (F9 ► F3 Work Envelope, p. 5-9), coordonnées machine, X en rayon. */
  envelope: { plus: Pos; minus: Pos };
}

const KEY = 'dy410.setup.v1';
export const WCS_COUNT = 6;
/** Nombre de points de retour (p. 5-6 et 11-6). */
export const RETURN_COUNT = 4;

/** Points de retour par défaut : tous à l'origine machine (le G28 actuel du simulateur). */
export function defaultReturns(): Pos[] {
  return Array.from({ length: RETURN_COUNT }, () => ({ x: 0, z: 0 }));
}

/** Enveloppe par défaut : toute la course des axes (coordonnées machine, X en rayon). */
export function defaultEnvelope(settings: Settings): { plus: Pos; minus: Pos } {
  return { plus: { x: 0, z: 0 }, minus: { x: (settings.xMinDia - settings.xMaxDia) / 2, z: settings.zMin - settings.zMax } };
}

/** Origine pièce par défaut : axe de broche, face du brut. */
export function defaultWcs(settings: Settings): Pos[] {
  return Array.from({ length: WCS_COUNT }, () => ({ x: 0, z: settings.stockStickout }));
}

export function defaultSetup(settings: Settings): SetupData {
  return {
    library: presetLibrary(settings.toolStations), wcs: defaultWcs(settings), activeWcs: 0, toolNum: 1, offsetNum: 1,
    returns: defaultReturns(), envelope: defaultEnvelope(settings),
  };
}

export function loadSetup(settings: Settings, storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): SetupData {
  const def = defaultSetup(settings);
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return def;
    const p = JSON.parse(raw) as Partial<SetupData>;
    const lib = p.library ?? def.library;
    // Le nombre de postes a pu changer dans les réglages : on ajuste la table.
    const rows = def.library.rows.map((d, i) => ({ ...d, ...(lib.rows?.[i] ?? {}) }));
    return {
      library: { rows, xDiam: lib.xDiam ?? null, zRef: lib.zRef ?? null },
      wcs: def.wcs.map((d, i) => p.wcs?.[i] ?? d),
      activeWcs: clampInt(p.activeWcs ?? 0, 0, WCS_COUNT - 1),
      toolNum: clampInt(p.toolNum ?? 1, 1, settings.toolStations),
      offsetNum: clampInt(p.offsetNum ?? 1, 0, rows.length),
      returns: def.returns.map((d, i) => p.returns?.[i] ?? d),
      envelope: p.envelope ?? def.envelope,
    };
  } catch {
    return def;
  }
}

export function saveSetup(d: SetupData, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(KEY, JSON.stringify(d));
  } catch {
    /* stockage indisponible : on ignore */
  }
}

function clampInt(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, Math.round(v)));
}
