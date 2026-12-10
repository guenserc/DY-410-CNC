/**
 * Réglages de la machine simulée.
 * Tout ce qui n'est pas encore connu sur le vrai tour DY 410 est ici,
 * modifiable depuis l'écran « Réglages » sans toucher au code.
 * Toutes les longueurs internes sont en millimètres, X en diamètre.
 */

export type Range = 'L' | 'M' | 'H';
export type Units = 'mm' | 'in';

export interface SpindleRange {
  min: number;
  max: number;
}

export interface Settings {
  /** Version du logiciel de commande reproduite (affichée par Alt+V). */
  softwareVersion: string;
  /** Unité d'affichage et de jog : G21 (mm) ou G20 (pouces). */
  units: Units;
  /** Tourelle devant (entre broche et opérateur) ou derrière. */
  turret: 'front' | 'rear';
  /** Sens de X+ dans la vue 2D : vers le bas (vers l'opérateur) ou vers le haut. */
  xPlusDown: boolean;
  /** Nombre de postes de la tourelle. */
  toolStations: number;
  /** Gammes de broche (plaque de la machine), tr/min. */
  spindleRanges: Record<Range, SpindleRange>;
  /** Verrouillage cycle/broche quand la porte du carter est ouverte. */
  doorInterlock: boolean;
  /** Vitesses de jog, mm/min. */
  jogSlow: number;
  jogFast: number;
  /** Vitesse de prise d'origine, mm/min. */
  homingRate: number;
  /** Vitesse rapide (G0, TOOL CHECK), mm/min. */
  rapidRate: number;
  /** Courses : position de la pointe d'outil. X en diamètre depuis l'axe, Z depuis la face du mandrin. */
  xMaxDia: number;
  xMinDia: number;
  zMax: number;
  zMin: number;
  /** Mandrin et brut. */
  chuckDia: number;
  chuckLength: number;
  stockDia: number;
  stockStickout: number;
}

export const DEFAULT_SETTINGS: Settings = {
  softwareVersion: 'CNC11 v3.16 (manuel fourni)',
  units: 'mm',
  turret: 'front',
  xPlusDown: true,
  toolStations: 8,
  spindleRanges: {
    L: { min: 25, max: 380 },
    M: { min: 75, max: 1100 },
    H: { min: 200, max: 3000 },
  },
  doorInterlock: false,
  jogSlow: 300,
  jogFast: 2500,
  homingRate: 1500,
  rapidRate: 5000,
  xMaxDia: 260,
  xMinDia: -10,
  zMax: 420,
  zMin: -60,
  chuckDia: 160,
  chuckLength: 70,
  stockDia: 50,
  stockStickout: 90,
};

const KEY = 'dy410.settings.v1';

export function loadSettings(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Settings {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      ...structuredClone(DEFAULT_SETTINGS),
      ...parsed,
      spindleRanges: { ...DEFAULT_SETTINGS.spindleRanges, ...(parsed.spindleRanges ?? {}) },
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(s: Settings, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(KEY, JSON.stringify(s));
  } catch {
    /* stockage indisponible : on ignore */
  }
}

/** Incréments de jog (x1, x10, x100), dans l'unité d'affichage, convertis en mm. */
export function jogIncrementMm(units: Units, mult: 1 | 10 | 100): number {
  return units === 'mm' ? 0.001 * mult : 0.0001 * mult * 25.4;
}

export const MM_PER_IN = 25.4;
