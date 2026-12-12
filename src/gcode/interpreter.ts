/**
 * Interpréteur de blocs G-code CNC11 « lathe », indépendant de l'affichage.
 *
 * Il transforme une ligne de texte en une liste d'actions simples que la machine exécute dans l'ordre
 * (déplacements en coordonnées du chariot, broche, arrosage, outil…). Il tient lui-même l'état du
 * programme (position de fin du dernier mouvement, codes modaux, outil, repère pièce), ce qui permettra
 * en phase 3 d'enchaîner les lignes d'un programme comme en MDI.
 *
 * Codes traités en phase 2 (niveau 1 du plan) : G00 G01 G02 G03 G04 G20 G21 G28 G40 G50 G53 G54–G59
 * G96 G97 G98 G99, M00 M01 M02 M03 M04 M05 M07 M08 M09 M30, mots N F S T X Z U W I K R P.
 * Ajout phase 3 : M41 M42 M43 (gamme de broche, manuel p. 12-5), selon le réglage « Choix de la gamme ».
 * Sources : manuel chap. 10 (mots), chap. 11 (codes G, p. 11-1 à 11-27), chap. 12 (codes M).
 *
 * Ordre d'exécution dans une ligne (choix du simulateur, le manuel ne le détaille pas) :
 * modes (unités, repère, avance…) → outil T → vitesse S → M3/M4/M7/M8 → mouvement →
 * M5/M9/M0/M1/M2/M30 → temporisation G4 (le manuel p. 11-4 dit que G4 vient après mouvements et M).
 */
import { GcodeError, parseLine, Word } from './parser';
import type { Pos } from '../machine/machine';
import type { Range, Settings, Units } from '../machine/settings';
import { MM_PER_IN } from '../machine/settings';
import { totalOffset, ToolLibrary } from '../machine/tools';

/** Codes modaux en cours (manuel p. 11-1 : groupes et valeurs par défaut marquées « * »). */
export interface Modal {
  /** Groupe A : 0 rapide, 1 linéaire, 2 arc horaire, 3 arc anti-horaire. Défaut G00. */
  motion: 0 | 1 | 2 | 3;
  /** Groupe K : unités de programmation (G20 pouces / G21 mm). */
  units: Units;
  /** Groupe L : repère pièce 0..5 = G54..G59. */
  wcs: number;
  /** Groupe H : G96 vitesse de coupe constante, sinon G97 (défaut). */
  css: boolean;
  /** Groupe I : G99 avance par tour (défaut), sinon G98 avance par minute. */
  perRev: boolean;
  /** Dernière avance F, convertie en mm (par tour ou par minute). */
  f: number;
  /** Vitesse maxi en G96 (G50 S), tr/min ; 0 = pas de limite programmée. */
  maxRpm: number;
}

export function defaultModal(units: Units): Modal {
  // Le manuel marque G20 comme défaut ; ici l'unité de départ suit le réglage du simulateur (choix du plan).
  return { motion: 0, units, wcs: 0, css: false, perRev: true, f: 0, maxRpm: 0 };
}

/** Actions élémentaires produites par l'interpréteur. Les positions sont celles du chariot (mm, X en diamètre). */
export type Action =
  | { type: 'move'; rapid: boolean; x: number; z: number; feed?: { perRev: boolean; value: number } }
  | { type: 'dwell'; seconds: number }
  | { type: 'spindle'; dir: 'cw' | 'ccw' | 'stop' }
  | { type: 'speed'; s: number; css: boolean }
  | { type: 'coolant'; what: 'mist' | 'flood' | 'off' }
  | { type: 'range'; range: Range }
  | { type: 'tool'; tool: number; offset: number }
  | { type: 'wcs'; index: number }
  | { type: 'shift'; shift: Pos }
  | { type: 'modal'; modal: Modal }
  | { type: 'stop'; optional: boolean }
  | { type: 'end' }
  | { type: 'comment'; text: string };

/** Ce que l'interpréteur lit de la machine (sans la modifier). */
export interface Context {
  settings: Settings;
  library: ToolLibrary;
  /** Origines des repères G54..G59, en coordonnées du chariot. */
  wcs: Pos[];
  /** Point de référence G28 = origine machine, en coordonnées du chariot. */
  home: Pos;
}

/** État du programme, mis à jour ligne après ligne. */
export interface ProgState {
  /** Position du chariot à la fin du dernier mouvement. */
  pos: Pos;
  modal: Modal;
  /** Outil (poste) et numéro de correcteur actifs (mot T = Tttoo, manuel p. 10-2). */
  tool: number;
  offset: number;
  /** Décalage posé par G50 X/Z. */
  shift: Pos;
}

const G_DONE = new Set([0, 1, 2, 3, 4, 20, 21, 28, 40, 50, 53, 54, 55, 56, 57, 58, 59, 96, 97, 98, 99]);
/** Codes G prévus plus tard, avec la phase où ils arrivent. */
const G_LATER: Record<number, string> = {
  10: 'phase 5', 22: 'phase 5', 23: 'phase 5', 29: 'phase 5', 30: 'phase 5', 41: 'phase 5', 42: 'phase 5',
  52: 'phase 5', 65: 'phase 5', 73: 'phase 5', 32: 'phase 4', 70: 'phase 4', 71: 'phase 4', 72: 'phase 4',
  74: 'phase 4', 75: 'phase 4', 76: 'phase 4', 80: 'phase 4', 83: 'phase 4', 84: 'phase 4', 85: 'phase 4',
  90: 'phase 4', 92: 'phase 4', 94: 'phase 4',
};
const M_DONE = new Set([0, 1, 2, 3, 4, 5, 7, 8, 9, 30, 41, 42, 43]);
/** M41, M42, M43 : choix de la gamme de broche (manuel p. 12-5). */
const M_RANGE: Record<number, Range> = { 41: 'L', 42: 'M', 43: 'H' };
/** Codes M du manuel (p. 12-1) non simulés ou prévus plus tard. */
const M_KNOWN = new Set([10, 11, 13, 16, 18, 19, 22, 23, 26, 29, 32, 33, 34, 35, 46, 47, 50, 51, 91, 92, 93, 94, 95, 98, 99]);
const ALLOWED = new Set(['G', 'M', 'N', 'F', 'S', 'T', 'X', 'Z', 'U', 'W', 'I', 'K', 'R', 'P']);

export class Interpreter {
  /** Avertissements de la dernière ligne (le programme continue). */
  warnings: string[] = [];

  constructor(
    private ctx: Context,
    public st: ProgState,
  ) {}

  /** Interprète une ligne. Lève une GcodeError si la ligne est refusée (rien n'est alors exécuté). */
  block(text: string): Action[] {
    this.warnings = [];
    const parsed = parseLine(text);
    if (parsed.visibleComment !== undefined) return [{ type: 'comment', text: parsed.visibleComment }];
    const w = parsed.words;
    if (w.length === 0) return [];

    for (const word of w) {
      if (!ALLOWED.has(word.letter)) {
        throw new GcodeError(null, `Word ${word.raw} not supported`, `Le mot ${word.letter} n'est pas encore simulé (E, Q, L… arrivent avec les cycles, phase 4). [manuel p. 10-1]`);
      }
    }

    const gs = w.filter((x) => x.letter === 'G').map((x) => x.value);
    const ms = w.filter((x) => x.letter === 'M').map((x) => x.value);
    for (const g of gs) checkG(g);
    if (ms.length > 1) throw new GcodeError(506, 'Only 1 M code per line', 'Un seul code M par ligne. [manuel p. 12-1 ; chap. 15, message 506]');
    for (const mm of ms) checkM(mm);
    const tWord = one(w, 'T');
    if (tWord && ms.length) {
      throw new GcodeError(null, 'M function not allowed with T', 'Un code M ne peut pas être sur la même ligne qu\'un changement d\'outil T. [manuel p. 12-1]');
    }

    const st = this.st;
    const modal: Modal = { ...st.modal };
    const out: Action[] = [];

    // --- 1. Codes modaux. Si plusieurs codes d'un même groupe, le dernier gagne (manuel p. 11-2). ---
    for (const g of gs) {
      if (g === 20) modal.units = 'in';
      else if (g === 21) modal.units = 'mm';
      else if (g === 96) modal.css = true;
      else if (g === 97) modal.css = false;
      else if (g === 98) modal.perRev = false;
      else if (g === 99) modal.perRev = true;
      else if (g >= 0 && g <= 3) modal.motion = g as Modal['motion'];
    }
    const scale = modal.units === 'in' ? MM_PER_IN : 1;
    const wcsG = gs.filter((g) => g >= 54 && g <= 59).pop();
    if (wcsG !== undefined) {
      modal.wcs = wcsG - 54;
      out.push({ type: 'wcs', index: modal.wcs });
    }
    const f = one(w, 'F');
    if (f) {
      if (f.value < 0) throw new GcodeError(504, 'Invalid parameter on line', 'L\'avance F doit être positive. [manuel p. 10-1]');
      modal.f = f.value * scale;
    }
    st.modal = modal;
    out.push({ type: 'modal', modal: { ...modal } });

    // --- 2. Outil : T = Tttoo (manuel p. 10-2). ---
    if (tWord) {
      const v = Math.round(tWord.value);
      const tool = Math.floor(v / 100);
      const offset = v % 100;
      if (tool < 1 || tool > this.ctx.settings.toolStations) {
        throw new GcodeError(505, 'Invalid value on line', `Pas de poste ${tool} sur la tourelle (${this.ctx.settings.toolStations} postes, réglage). T s'écrit Tttoo : T0101 = outil 1, correcteur 1. [manuel p. 10-2]`);
      }
      if (offset > this.ctx.library.rows.length) {
        throw new GcodeError(505, 'Invalid value on line', `Le correcteur ${offset} n'existe pas dans la table d'outils. [manuel p. 4-1, « Offset # »]`);
      }
      st.tool = tool;
      st.offset = offset;
      out.push({ type: 'tool', tool, offset });
    }

    // --- 3. Vitesse de broche S (manuel p. 10-2) et vitesse maxi G50 S (p. 11-9). ---
    const s = one(w, 'S');
    const g50 = gs.includes(50);
    if (s && g50) {
      modal.maxRpm = s.value;
      out.push({ type: 'modal', modal: { ...modal } });
    } else if (s) {
      out.push({ type: 'speed', s: s.value, css: modal.css });
    }

    // --- 4. M avant le mouvement. La gamme (M41-M43) passe avant la mise en route de la broche. ---
    const mRange = ms.find((x) => M_RANGE[x] !== undefined);
    if (mRange !== undefined) {
      if (this.ctx.settings.rangeSelect === 'mcode') out.push({ type: 'range', range: M_RANGE[mRange] });
      else this.warnings.push(`M${mRange} ignoré : la gamme se choisit au levier sur cette machine (réglage « Choix de la gamme de broche »). [manuel p. 12-5]`);
    }
    const mBefore = ms.find((x) => x === 3 || x === 4 || x === 7 || x === 8);
    if (mBefore === 3) out.push({ type: 'spindle', dir: 'cw' });
    if (mBefore === 4) out.push({ type: 'spindle', dir: 'ccw' });
    if (mBefore === 7) out.push({ type: 'coolant', what: 'mist' });
    if (mBefore === 8) out.push({ type: 'coolant', what: 'flood' });

    // --- 5. Mouvements et codes « une fois » (groupe B). ---
    const hasAxis = has(w, 'X') || has(w, 'Z') || has(w, 'U') || has(w, 'W');
    const dwell = gs.includes(4);
    if (has(w, 'X') && has(w, 'U')) throw new GcodeError(504, 'Invalid parameter on line', 'X et U ensemble : choisissez absolu (X) ou incrémental (U). [manuel p. 10-3]');
    if (has(w, 'Z') && has(w, 'W')) throw new GcodeError(504, 'Invalid parameter on line', 'Z et W ensemble : choisissez absolu (Z) ou incrémental (W). [manuel p. 10-3]');

    if (gs.includes(28)) {
      out.push(...this.g28(w, scale));
    } else if (g50 && (has(w, 'X') || has(w, 'Z'))) {
      out.push(this.g50(w, scale));
    } else if (g50 && !s) {
      this.warnings.push('903 Warning: No coordinates for G50 on line');
    } else if (gs.includes(53)) {
      out.push(...this.g53(w, scale));
    } else if (hasAxis && !(dwell && !has(w, 'P'))) {
      out.push(...this.motion(w, scale));
    }

    // --- 6. M après le mouvement. ---
    const mAfter = ms.find((x) => !(x === 3 || x === 4 || x === 7 || x === 8));
    if (mAfter === 5) out.push({ type: 'spindle', dir: 'stop' });
    if (mAfter === 9) out.push({ type: 'coolant', what: 'off' });
    if (mAfter === 0) out.push({ type: 'stop', optional: false });
    if (mAfter === 1) out.push({ type: 'stop', optional: true });
    if (mAfter === 2 || mAfter === 30) out.push({ type: 'end' });

    // --- 7. Temporisation G4 : P en secondes, sinon X (manuel p. 11-4). ---
    if (dwell) {
      const p = one(w, 'P') ?? one(w, 'X');
      const sec = p ? p.value : 0.01;
      if (sec < 0.01 || sec > 327.67) throw new GcodeError(null, 'Invalid dwell', 'Temporisation G4 : de 0,01 à 327,67 s. [manuel p. 11-4]');
      out.push({ type: 'dwell', seconds: sec });
    }

    st.modal = modal;
    return out;
  }

  // ---------- conversions de coordonnées ----------

  /** Origine du repère programme courant, en coordonnées du chariot : repère + G50 + correcteur d'outil. */
  private origin(): Pos {
    const o = this.ctx.wcs[this.st.modal.wcs] ?? { x: 0, z: 0 };
    const off = totalOffset(this.ctx.library, this.st.offset);
    return { x: o.x + this.st.shift.x + off.x, z: o.z + this.st.shift.z + off.z };
  }

  /** Cible du chariot pour les mots X/Z (absolus) ou U/W (incrémentaux) de la ligne. */
  private target(w: Word[], scale: number): Pos {
    const o = this.origin();
    const p = { ...this.st.pos };
    const x = one(w, 'X');
    const z = one(w, 'Z');
    const u = one(w, 'U');
    const ww = one(w, 'W');
    if (x) p.x = x.value * scale + o.x;
    if (u) p.x = this.st.pos.x + u.value * scale;
    if (z) p.z = z.value * scale + o.z;
    if (ww) p.z = this.st.pos.z + ww.value * scale;
    return p;
  }

  /** Vérifie la course avant de bouger (message 907, manuel chap. 15). */
  private checkTravel(p: Pos) {
    const s = this.ctx.settings;
    const eps = 1e-6;
    if (p.x > s.xMaxDia + eps || p.x < s.xMinDia - eps) {
      throw new GcodeError(907, 'X axis travel exceeded on line', 'Le mouvement sortirait de la course X. Vérifiez le programme, l\'origine pièce ou le correcteur d\'outil. [manuel chap. 15, message 907]');
    }
    if (p.z > s.zMax + eps || p.z < s.zMin - eps) {
      throw new GcodeError(907, 'Z axis travel exceeded on line', 'Le mouvement sortirait de la course Z. Vérifiez le programme, l\'origine pièce ou le correcteur d\'outil. [manuel chap. 15, message 907]');
    }
  }

  private moveTo(p: Pos, rapid: boolean): Action {
    this.checkTravel(p);
    this.st.pos = { ...p };
    const m = this.st.modal;
    return rapid ? { type: 'move', rapid: true, x: p.x, z: p.z } : { type: 'move', rapid: false, x: p.x, z: p.z, feed: { perRev: m.perRev, value: m.f } };
  }

  // ---------- mouvements ----------

  private motion(w: Word[], scale: number): Action[] {
    const m = this.st.modal;
    const end = this.target(w, scale);
    if (m.motion !== 0 && m.f <= 0) {
      throw new GcodeError(511, 'Missing parameter', 'Pas d\'avance F programmée : ajoutez par exemple F0.15 (mm/tour en G99) ou F100 (mm/min en G98). [manuel p. 10-1 ; refus = choix du simulateur]');
    }
    if (m.motion === 0 || m.motion === 1) return [this.moveTo(end, m.motion === 0)];
    return this.arc(w, scale, end, m.motion === 2);
  }

  /**
   * Arc G02/G03 (manuel p. 11-3 et 11-4). Calcul dans le plan (Z, rayon) : X est en diamètre, I et R en rayon.
   * Le sens horaire se lit comme sur un tour à tourelle arrière vu de dessus, X+ vers le haut (manuel p. 11-3) ;
   * la commande fait la même chose quelle que soit la tourelle.
   */
  private arc(w: Word[], scale: number, end: Pos, cw: boolean): Action[] {
    const start = this.st.pos;
    const a = { z: start.z, r: start.x / 2 };
    const b = { z: end.z, r: end.x / 2 };
    const iW = one(w, 'I');
    const kW = one(w, 'K');
    const rW = one(w, 'R');
    let c: { z: number; r: number } | null = null;

    if (iW || kW) {
      c = { z: a.z + (kW ? kW.value * scale : 0), r: a.r + (iW ? iW.value * scale : 0) };
      const r0 = Math.hypot(a.z - c.z, a.r - c.r);
      const r1 = Math.hypot(b.z - c.z, b.r - c.r);
      if (Math.abs(r0 - r1) > 0.05) c = null; // fin d'arc incohérente
    } else if (rW) {
      const R = rW.value * scale;
      if (Math.abs(R) < 1e-9) {
        this.warnings.push('905 Warning: 0 radius arc on line');
        return [this.moveTo(end, false)];
      }
      const dz = b.z - a.z;
      const dr = b.r - a.r;
      const d = Math.hypot(dz, dr);
      if (d > 2 * Math.abs(R) + 1e-6 || d < 1e-9) {
        c = null;
      } else {
        const h = Math.sqrt(Math.max(0, R * R - (d / 2) * (d / 2)));
        // Perpendiculaire à droite de la corde (dz, dr) : (dr, −dz). Pour un petit arc (R > 0),
        // le centre est à droite en sens horaire, à gauche en anti-horaire ; R < 0 = grand arc.
        const side = (cw ? 1 : -1) * (R > 0 ? 1 : -1);
        c = { z: (a.z + b.z) / 2 + (side * h * dr) / d, r: (a.r + b.r) / 2 - (side * h * dz) / d };
      }
    }

    if (!c) {
      this.warnings.push('906 Warning: unknown arc on line');
      return [this.moveTo(end, false)];
    }

    const radius = Math.hypot(a.z - c.z, a.r - c.r);
    const a0 = Math.atan2(a.r - c.r, a.z - c.z);
    let a1 = Math.atan2(b.r - c.r, b.z - c.z);
    if (cw) {
      if (a1 >= a0 - 1e-9) a1 -= 2 * Math.PI;
    } else if (a1 <= a0 + 1e-9) a1 += 2 * Math.PI;
    const sweep = a1 - a0;
    // Découpage en segments d'environ 0,2 mm (assez fin pour la vue et l'enlèvement de matière).
    const n = Math.max(4, Math.ceil((Math.abs(sweep) * radius) / 0.2));
    const out: Action[] = [];
    for (let k = 1; k <= n; k++) {
      const ang = a0 + (sweep * k) / n;
      const p = k === n ? end : { z: c.z + radius * Math.cos(ang), x: 2 * (c.r + radius * Math.sin(ang)) };
      out.push(this.moveTo({ x: p.x, z: p.z }, false));
    }
    return out;
  }

  /** G28 : retour au point de référence par un point intermédiaire (manuel p. 11-5). */
  private g28(w: Word[], scale: number): Action[] {
    const axes = { x: has(w, 'X') || has(w, 'U'), z: has(w, 'Z') || has(w, 'W') };
    const out: Action[] = [];
    const home = this.ctx.home;
    if (!axes.x && !axes.z) return [this.moveTo({ ...home }, true)];
    const mid = this.target(w, scale);
    out.push(this.moveTo(mid, true));
    out.push(this.moveTo({ x: axes.x ? home.x : mid.x, z: axes.z ? home.z : mid.z }, true));
    return out;
  }

  /** G50 X/Z : la position actuelle prend les valeurs données (manuel p. 11-9 et exemple MDI p. 3-2). */
  private g50(w: Word[], scale: number): Action {
    const o = this.ctx.wcs[this.st.modal.wcs] ?? { x: 0, z: 0 };
    const off = totalOffset(this.ctx.library, this.st.offset);
    const shift = { ...this.st.shift };
    const x = one(w, 'X');
    const z = one(w, 'Z');
    if (x) shift.x = this.st.pos.x - o.x - off.x - x.value * scale;
    if (z) shift.z = this.st.pos.z - o.z - off.z - z.value * scale;
    this.st.shift = shift;
    return { type: 'shift', shift };
  }

  /** G53 : rapide en coordonnées machine, 0 = origine machine (manuel p. 11-10). */
  private g53(w: Word[], scale: number): Action[] {
    if (has(w, 'U') || has(w, 'W')) throw new GcodeError(504, 'Invalid parameter on line', 'G53 attend des positions machine X/Z, pas U/W. [manuel p. 11-10]');
    const p = { ...this.st.pos };
    const x = one(w, 'X');
    const z = one(w, 'Z');
    if (x) p.x = this.ctx.home.x + x.value * scale;
    if (z) p.z = this.ctx.home.z + z.value * scale;
    return [this.moveTo(p, true)];
  }
}

function has(w: Word[], letter: string): boolean {
  return w.some((x) => x.letter === letter);
}

/** Le mot de cette lettre (le dernier s'il y en a plusieurs). */
function one(w: Word[], letter: string): Word | undefined {
  const all = w.filter((x) => x.letter === letter);
  return all[all.length - 1];
}

function checkG(g: number) {
  if (!Number.isInteger(g)) throw new GcodeError(502, 'Invalid G code on line', `G${g} n'existe pas. [manuel chap. 15, message 502]`);
  if (G_DONE.has(g)) return;
  if (G_LATER[g]) throw new GcodeError(null, `G${g} not simulated yet`, `G${pad(g)} existe sur la machine (manuel p. 11-1) ; il arrive en ${G_LATER[g]} du simulateur.`);
  throw new GcodeError(502, 'Invalid G code on line', `G${g} ne fait pas partie de la liste des codes G du tour. [manuel p. 11-1 ; chap. 15, message 502]`);
}

function checkM(mm: number) {
  if (M_DONE.has(mm)) return;
  if (M_KNOWN.has(mm) || (mm >= 100 && mm <= 1015)) {
    throw new GcodeError(null, `M${mm} not simulated`, `M${pad(mm)} existe (manuel p. 12-1) mais n'est pas simulé : M98/M99 arrivent en phase 4, les autres touchent l'automate de la machine.`);
  }
  throw new GcodeError(503, 'Invalid M function on line', `M${mm} ne fait pas partie de la liste des codes M. [manuel p. 12-1 ; chap. 15, message 503]`);
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}
