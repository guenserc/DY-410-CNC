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

/**
 * Paramètres machine utilisés par les cycles (manuel chap. 14, « Machine Parameters »).
 * Sur la commande, ils sont en pouces ; ici ils sont stockés en mm (convertis depuis les valeurs par défaut
 * du texte du chap. 14). Les « Mod. » des cycles (lignes 1 des formes à 2 lignes) partent de ces valeurs
 * au début de chaque programme (p. 11-13 et 11-21).
 */
export interface CycleParams {
  /** P43 – profondeur de passe G71/G72, rayon, mm (p. 14-19 : 0,01" ; le tableau p. 14-10 dit 0,001). */
  depth: number;
  /** P44 – dégagement en fin de passe G71/G72, mm (p. 14-19 : 0). */
  escape: number;
  /** P58 – angle de dégagement G71/G72, degrés (p. 14-21 ; 45 au tableau p. 14-10). */
  escapeAngle: number;
  /** P73 – retrait de débourrage G74/G75, mm (p. 14-22 : 0,05"). */
  peckRetract: number;
  /** P83 – garde au-dessus du fond de trou en G83, mm (p. 14-23 ; 0,05" au tableau p. 14-10). */
  drillClearance: number;
  /** P49 – chanfrein de sortie G92/G76, en multiple du pas (p. 14-20 : 0). */
  threadChamfer: number;
  /** P50 – nombre de passes de finition G76 (p. 14-20 : 1). */
  threadFinishCount: number;
  /** P51 – angle de pénétration G76, degrés (p. 14-20 : 0). */
  threadAngle: number;
  /** P52 – profondeur de passe mini G76, rayon, mm (p. 14-20 : 0,001"). */
  threadMinDepth: number;
  /** P53 – surépaisseur de finition G76, rayon, mm (p. 14-20 : 0,01" ; le tableau dit 0.0). */
  threadAllowance: number;
  /** P245/P246 – seuil de la « virgule implicite » de D, P, Q (p. 14-31 : 99). */
  impliedThresholdIn: number;
  impliedThresholdMm: number;
  /** P247 – G70 en une seule passe (1) au lieu de plusieurs (0, défaut) (p. 11-12, tableau p. 14-12). */
  g70SinglePass: boolean;
  /** P144 – décimales comparées par EQ, NE, LT… dans les expressions ; 0 = pas d'arrondi (p. 14-26, exemple : 9). */
  compareRounding: number;
}

export const DEFAULT_CYCLE_PARAMS: CycleParams = {
  depth: 0.254,
  escape: 0,
  escapeAngle: 45,
  peckRetract: 1.27,
  drillClearance: 1.27,
  threadChamfer: 0,
  threadFinishCount: 1,
  threadAngle: 0,
  threadMinDepth: 0.0254,
  threadAllowance: 0.254,
  impliedThresholdIn: 99,
  impliedThresholdMm: 99,
  g70SinglePass: false,
  compareRounding: 9,
};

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
  /**
   * Façon de choisir la gamme de broche (question ouverte du plan) :
   *  - 'lever' : levier manuel sur la machine (sélecteur L/M/H à côté de la vue) ;
   *  - 'mcode' : par le programme, M41 = L, M42 = M, M43 = H (manuel p. 12-5, macros à définir
   *    par le constructeur : « M41, M42, M43 – Select Spindle Gear Range »).
   */
  rangeSelect: 'lever' | 'mcode';
  /**
   * Arrêt à chaque changement d'outil en cours de programme, avec « Press CYCLE START to continue »
   * (manuel p. 2-2, « Cycle Start » : « After an M0, M1, M2, or tool change… »). Utile si la tourelle
   * est manuelle ; désactivé par défaut car la tourelle est supposée motorisée (hypothèse).
   */
  stopOnToolChange: boolean;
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
  /** Paramètres des cycles G70-G76, G83 (manuel chap. 14). */
  cycles: CycleParams;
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
  rangeSelect: 'lever',
  stopOnToolChange: false,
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
  cycles: { ...DEFAULT_CYCLE_PARAMS },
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
      // Réglages enregistrés avant la phase 4 : pas encore de paramètres de cycles.
      cycles: { ...DEFAULT_CYCLE_PARAMS, ...(parsed.cycles ?? {}) },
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
