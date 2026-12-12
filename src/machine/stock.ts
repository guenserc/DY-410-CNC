/**
 * Brut usinable, en profil (choix du plan : « enlèvement de matière simplifié en profil »).
 *
 * La pièce tourne : on ne garde donc, pour chaque tranche de 0,1 mm le long de Z, que son rayon
 * extérieur et son rayon intérieur (alésage). Z = 0 sur la face du mandrin, Z+ vers la contre-pointe.
 * Les règles d'enlèvement sont volontairement simples (choix du simulateur) :
 *  - outil extérieur (ébauche, finition, filetage) : il enlève tout ce qui dépasse le rayon de sa pointe,
 *    du côté Z+ de la pointe (son corps est de ce côté) ;
 *  - outil à gorge : il enlève seulement sur la largeur de sa plaquette, côté Z− de la pointe ;
 *  - foret : il creuse un trou de son diamètre (plus le décentrage), du côté Z+ de la pointe ;
 *  - barre à aléser : elle agrandit l'alésage jusqu'au rayon de sa pointe, côté Z+.
 * Les tranches sous la pointe sont aussi traitées, si bien que les arêtes sont nettes au 0,1 mm près.
 */
import type { Pos } from './machine';
import type { PhysicalTool } from './tools';

/** Pas du profil le long de Z, mm. */
export const CELL = 0.1;

export interface Stock {
  /** Longueur sortie du mandrin, mm. */
  length: number;
  /** Diamètre de départ, mm. */
  dia: number;
  /** Rayon extérieur de chaque tranche (0 = tranche vide). */
  outer: Float32Array;
  /** Rayon intérieur (alésage) de chaque tranche. */
  inner: Float32Array;
  /** Compteur de modifications (pour savoir s'il faut redessiner). */
  rev: number;
  /** Filetage : rayon du fond du filet par tranche (0 = pas de filetage) et pas, mm. */
  threadRoot: Float32Array;
  threadLead: Float32Array;
}

export function newStock(dia: number, length: number): Stock {
  const n = Math.max(1, Math.round(length / CELL));
  const outer = new Float32Array(n).fill(dia / 2);
  return { length, dia, outer, inner: new Float32Array(n), rev: 0, threadRoot: new Float32Array(n), threadLead: new Float32Array(n) };
}

/** Indice de tranche pour une position Z (peut sortir des bornes). */
function cellIndex(z: number): number {
  return Math.floor(z / CELL + 1e-6);
}

/** Rayon extérieur du brut à la position z (0 en dehors du brut). */
export function outerRadiusAt(s: Stock, z: number): number {
  const i = cellIndex(z);
  if (i < 0 || i >= s.outer.length) return 0;
  return s.outer[i] > s.inner[i] ? s.outer[i] : 0;
}

/** Rayon intérieur du brut à la position z. */
export function innerRadiusAt(s: Stock, z: number): number {
  const i = cellIndex(z);
  if (i < 0 || i >= s.inner.length) return 0;
  return s.inner[i];
}

/** Paramètres d'enlèvement selon la forme de l'outil. */
interface CutZone {
  /** Tranches concernées : de z0 à z1 (mm). */
  z0: number;
  z1: number;
  /** Mode : 'outside' = on enlève au-dessus du rayon r ; 'inside' = on enlève en dessous. */
  mode: 'outside' | 'inside';
  r: number;
}

/** Longueur de l'arête de coupe utile d'un outil extérieur, au-delà le porte-outil frotterait. */
const INSERT_LENGTH: Record<string, number> = { turning: 10, finishing: 8, threading: 6 };

function zoneFor(tool: PhysicalTool, tip: Pos, length: number): CutZone {
  const r = Math.abs(tip.x) / 2;
  switch (tool.shape) {
    case 'grooving':
      return { z0: tip.z - tool.size, z1: tip.z, mode: 'outside', r };
    case 'drill':
      return { z0: tip.z, z1: length, mode: 'inside', r: tool.size / 2 + r };
    case 'boring':
      return { z0: tip.z, z1: length, mode: 'inside', r };
    default:
      return { z0: tip.z, z1: length, mode: 'outside', r };
  }
}

/**
 * Enlève (ou simule l'enlèvement si `apply` est faux) la matière touchée par l'outil dont la
 * pointe est en `tip` (position réelle de la pointe, X en diamètre).
 * Renvoie la surface de profil enlevée, en mm² (0 = l'outil ne touche pas la pièce).
 */
export function cut(s: Stock, tool: PhysicalTool, tip: Pos, apply: boolean): number {
  const zone = zoneFor(tool, tip, s.length);
  const i0 = Math.max(0, cellIndex(zone.z0));
  const i1 = Math.min(s.outer.length - 1, cellIndex(zone.z1));
  let removed = 0;
  for (let i = i0; i <= i1; i++) {
    const out = s.outer[i];
    const inn = s.inner[i];
    if (out <= inn) continue; // tranche déjà vide
    if (zone.mode === 'outside') {
      if (out <= zone.r) continue;
      const newOut = Math.max(zone.r, inn);
      removed += (out - newOut) * CELL;
      if (apply) {
        s.outer[i] = newOut;
        if (newOut <= inn) s.outer[i] = s.inner[i] = 0;
      }
    } else {
      if (inn >= zone.r) continue;
      const newIn = Math.min(zone.r, out);
      removed += (newIn - inn) * CELL;
      if (apply) {
        s.inner[i] = newIn;
        if (newIn >= out) s.outer[i] = s.inner[i] = 0;
      }
    }
  }
  if (apply && removed > 0) s.rev++;
  return removed;
}

/**
 * Le porte-outil (et non l'arête de coupe) touche-t-il la pièce ?
 * Cas simplifiés (choix du simulateur) :
 *  - outil extérieur plongé en X dans de la matière plus longue que sa plaquette ;
 *  - barre à aléser ou foret enfoncé dans une face pleine plus large que l'outil.
 */
export function holderHits(s: Stock, tool: PhysicalTool, tip: Pos): boolean {
  const r = Math.abs(tip.x) / 2;
  if (tool.shape === 'turning' || tool.shape === 'finishing' || tool.shape === 'threading') {
    const from = cellIndex(tip.z + (INSERT_LENGTH[tool.shape] ?? 8));
    for (let i = Math.max(0, from); i < s.outer.length; i++) {
      if (s.outer[i] > s.inner[i] && s.outer[i] > r + 2) return true; // plus de 2 mm de matière sous le porte-outil
    }
    return false;
  }
  if (tool.shape === 'boring') {
    // Le corps de la barre (diamètre `size`) occupe les rayons [r − size, r] du côté Z+.
    // Plus de 3 mm de matière sous la pointe = la barre s'enfonce dans du plein (pas d'alésage assez grand).
    const bodyIn = Math.max(0, r - tool.size);
    const from = cellIndex(tip.z + 1);
    for (let i = Math.max(0, from); i < s.outer.length; i++) {
      if (s.outer[i] > s.inner[i] && s.inner[i] < r - 3 && s.outer[i] > bodyIn) return true;
    }
    return false;
  }
  return false;
}

/** Diamètre mesuré au pied à coulisse à la position z (arrondi à 0,01 mm comme un pied numérique). */
export function caliper(s: Stock, z: number): number {
  return Math.round(outerRadiusAt(s, z) * 2 * 100) / 100;
}

/** Longueur restante du brut (position Z de la face la plus à droite encore pleine). */
export function stockEnd(s: Stock): number {
  for (let i = s.outer.length - 1; i >= 0; i--) if (s.outer[i] > s.inner[i]) return (i + 1) * CELL;
  return 0;
}

/**
 * Passe de filetage : on retient, pour la tranche sous la pointe, le rayon du fond atteint et le pas.
 * Le diamètre extérieur ne change pas : au pied à coulisse, une vis filetée mesure son diamètre nominal.
 */
export function markThread(s: Stock, tip: Pos, lead: number) {
  const i = cellIndex(tip.z);
  if (i < 0 || i >= s.outer.length) return;
  const r = Math.abs(tip.x) / 2;
  if (s.outer[i] <= s.inner[i] || r >= s.outer[i]) return;
  if (s.threadRoot[i] === 0 || r < s.threadRoot[i]) {
    s.threadRoot[i] = r;
    s.threadLead[i] = lead;
    s.rev++;
  }
}
