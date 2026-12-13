/**
 * Outils de la tourelle et table des correcteurs (« Tool Geometry Offset Library »).
 *
 * Deux notions bien séparées :
 *  1. La GÉOMÉTRIE RÉELLE des outils montés (cachée à l'élève) : où se trouve la pointe de chaque
 *     outil par rapport au point de référence du chariot. C'est ce que l'on « découvre » en faisant
 *     les réglages par affleurement, comme sur la vraie machine.
 *  2. La TABLE DES CORRECTEURS, que l'élève remplit (ou trouve pré-réglée) dans F1 Setup > F2 Tool.
 *     Champs repris du manuel p. 4-1 à 4-3 (Offset #, Tool Loc, Tool Orient, Tool Type, X/Z Offset,
 *     Nose Radius, Nose Vector, Description) et usure p. 4-4 (Tool Wear).
 *
 * Convention interne du simulateur (choix du simulateur) : la position « machine » `pos` est celle du
 * chariot ; la pointe de l'outil n°1 coïncide avec elle. Pointe de l'outil k = pos + géométrie(k).
 * Toutes les longueurs sont en mm, X en diamètre.
 */
import type { Pos } from './machine';

/** Orientation de l'outil, manuel p. 4-2 « Tool Orient ». */
export type ToolOrient = 'OD' | 'ID' | 'FFace' | 'RFace';
/** Types proposés selon l'orientation, manuel p. 4-6, étape 3. */
export const TOOL_TYPES: Record<ToolOrient, string[]> = {
  OD: ['Turning', 'Grooving', 'Threading', 'Cutoff', 'Custom'],
  ID: ['Turning', 'Grooving', 'Threading', 'Drill', 'Tap', 'Bore', 'Ream', 'Custom'],
  FFace: ['Turning', 'Grooving', 'Drill', 'Tap', 'Bore', 'Ream', 'Custom'],
  RFace: ['Turning', 'Grooving', 'Custom'],
};
export const ORIENTS: ToolOrient[] = ['OD', 'ID', 'FFace', 'RFace'];

/** Une ligne de la table des correcteurs. */
export interface ToolRow {
  /** Tool Loc : numéro d'outil (poste de tourelle) associé à ce correcteur. */
  loc: number;
  orient: ToolOrient;
  type: string;
  /** Correcteurs de géométrie, mm (X en diamètre). */
  xOffset: number;
  zOffset: number;
  /** Rayon de bec, mm (utilisé par G41/G42, phase 5). */
  noseRadius: number;
  /** Nose Vector 1 à 8 ; 0 = pas encore renseigné. */
  noseVector: number;
  /**
   * Spin Dir, Max Spin (G50) et Coolant (manuel p. 4-2) : sens de broche, vitesse maxi et arrosage de
   * l'outil. Ils servent quand un programme est généré par Intercon (« A G50 is posted with the tool
   * change ») ; ils n'agissent pas sur un programme G-code écrit à la main.
   */
  spinDir: 'Off' | 'CW' | 'CCW';
  maxSpin: number;
  coolant: 'Off' | 'Flood' | 'Mist';
  description: string;
  /** Usure (écran F9 Tool Wear), ajoutée aux correcteurs de géométrie (manuel p. 4-4). */
  xWear: number;
  zWear: number;
}

/** Table complète, avec les deux références de mesure (manuel p. 4-2, « X Diam/Radius » et « Z Ref »). */
export interface ToolLibrary {
  rows: ToolRow[];
  /** Diamètre de mesure X (diamètre de la passe d'affleurement mesuré au pied à coulisse), mm. */
  xDiam: number | null;
  /** Position machine Z de référence (face affleurée), mm, en coordonnées internes du chariot. */
  zRef: number | null;
}

/** Forme d'outil utilisée par la vue 2D et par l'enlèvement de matière. */
export type ToolShape = 'turning' | 'finishing' | 'grooving' | 'threading' | 'drill' | 'boring';

/** Outil physiquement monté sur un poste de la tourelle. */
export interface PhysicalTool {
  shape: ToolShape;
  /** Position de la pointe par rapport au chariot (mm, X en diamètre). */
  g: Pos;
  /** Largeur de plaquette (gorge) ou diamètre (foret), mm. */
  size: number;
  /** Rayon de bec, mm. */
  noseRadius: number;
  orient: ToolOrient;
  type: string;
  description: string;
}

/**
 * Jeu d'outils de départ (hypothèse du plan : « jeu courant sur un tour de cette taille »,
 * nombre de postes = réglage). Les décalages g sont inventés mais réalistes : c'est ce que
 * l'élève retrouvera en mesurant les correcteurs.
 */
export const PHYSICAL_TOOLS: (PhysicalTool | null)[] = [
  { shape: 'turning', g: { x: 0, z: 0 }, size: 0, noseRadius: 0.8, orient: 'OD', type: 'Turning', description: 'Ebauche OD 80deg R0.8' },
  { shape: 'finishing', g: { x: -2.46, z: 4.13 }, size: 0, noseRadius: 0.4, orient: 'OD', type: 'Turning', description: 'Finition OD 35deg R0.4' },
  { shape: 'grooving', g: { x: 6.18, z: -12.52 }, size: 3, noseRadius: 0.2, orient: 'OD', type: 'Grooving', description: 'Gorge / tronconnage 3 mm' },
  { shape: 'threading', g: { x: -3.24, z: 8.71 }, size: 0, noseRadius: 0.1, orient: 'OD', type: 'Threading', description: 'Filetage ext. 60deg' },
  { shape: 'drill', g: { x: -128.4, z: -21.6 }, size: 10, noseRadius: 0, orient: 'ID', type: 'Drill', description: 'Foret D10' },
  { shape: 'boring', g: { x: -96.3, z: -16.85 }, size: 8, noseRadius: 0.4, orient: 'ID', type: 'Bore', description: 'Barre a aleser D8' },
  null,
  null,
];

/** Outil monté au poste `station` (1 = premier poste), ou null si le poste est vide. */
export function physicalTool(station: number, stations: number): PhysicalTool | null {
  if (station < 1 || station > stations) return null;
  return PHYSICAL_TOOLS[station - 1] ?? null;
}

/**
 * Nombre de lignes (correcteurs) de la table. Il peut y en avoir plus que de postes : un même outil peut
 * avoir plusieurs correcteurs en mettant le même Tool Loc sur plusieurs lignes (manuel p. 4-1, « Tool Loc »).
 * La capture du manuel montre au moins 10 lignes ; 20 est un choix du simulateur.
 */
export const OFFSET_ROWS = 20;

/** Ligne vide (poste sans outil). Valeurs par défaut reprises de la capture du manuel p. 4-1. */
function emptyRow(n: number): ToolRow {
  return {
    loc: n, orient: 'OD', type: 'Turning', xOffset: 0, zOffset: 0, noseRadius: 0, noseVector: 0,
    spinDir: 'CW', maxSpin: 0, coolant: 'Flood', description: '', xWear: 0, zWear: 0,
  };
}

/** Nose Vector des outils fournis (figures « Imaginary Tool Nose », manuel p. 11-9). */
const PRESET_VECTORS: Record<ToolShape, number> = { turning: 3, finishing: 3, grooving: 8, threading: 8, drill: 7, boring: 2 };

/**
 * Nose Vectors suggérés par le schéma d'aide selon Tool Orient et Tool Type (manuel p. 4-6 et 4-7).
 * Le manuel ne donne qu'un exemple : OD + Turn = 3, 8, 4 (p. 4-6). Les autres cas sont déduits des
 * directions des p. 11-8 et 11-9 (1 = Z+X+, 2 = Z−X+, 3 = Z−X−, 4 = Z+X−, 5 = Z+, 6 = X+, 7 = Z−, 8 = X−) :
 * hypothèse du simulateur, à comparer avec l'écran réel.
 */
export function suggestedVectors(orient: ToolOrient, type: string): number[] {
  const narrow = ['Grooving', 'Cutoff', 'Threading'].includes(type);
  const axial = ['Drill', 'Tap', 'Ream'].includes(type);
  switch (orient) {
    case 'OD':
      return narrow ? [8] : [3, 8, 4];
    case 'ID':
      return axial ? [7] : narrow ? [6] : [2, 6, 1];
    case 'FFace':
      return axial ? [7] : narrow ? [7] : [2, 7, 3];
    case 'RFace':
      return narrow ? [5] : [1, 5, 4];
  }
}

/**
 * Table « pré-réglée » : correcteurs exacts, comme si un collègue avait déjà fait les mesures.
 * Avec l'outil n°1 comme référence, le correcteur de l'outil k vaut −g(k) (voir measureX/measureZ).
 */
export function presetLibrary(stations: number): ToolLibrary {
  const rows: ToolRow[] = [];
  for (let n = 1; n <= Math.max(stations, OFFSET_ROWS); n++) {
    const t = physicalTool(n, stations);
    if (!t) {
      rows.push(emptyRow(n));
      continue;
    }
    rows.push({
      ...emptyRow(n),
      orient: t.orient,
      type: t.type,
      xOffset: round4(-t.g.x),
      zOffset: round4(-t.g.z),
      noseRadius: t.noseRadius,
      noseVector: PRESET_VECTORS[t.shape],
      description: t.description,
    });
  }
  return { rows, xDiam: null, zRef: null };
}

/** Table « vierge » : descriptions remplies, correcteurs à zéro, pour s'entraîner à mesurer. */
export function blankLibrary(stations: number): ToolLibrary {
  const lib = presetLibrary(stations);
  lib.rows = lib.rows.map((r) => ({ ...r, xOffset: 0, zOffset: 0 }));
  return lib;
}

/** Correcteur total (géométrie + usure) d'un numéro de correcteur (oo du mot T). 0 = annulé. */
export function totalOffset(lib: ToolLibrary, offsetNum: number): Pos {
  const r = lib.rows[offsetNum - 1];
  if (!r || offsetNum === 0) return { x: 0, z: 0 };
  return { x: r.xOffset + r.xWear, z: r.zOffset + r.zWear };
}

export function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}
