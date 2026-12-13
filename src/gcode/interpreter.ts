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
 * Ajout phase 4 : G32 (filetage, p. 11-6), cycles G70-G76 (p. 11-12 à 11-21), G80, G83-G85 (p. 11-21, 11-22),
 * G90 G92 G94 (p. 11-22 à 11-26), M98/M99 (p. 12-7), mots O, Q, L, D, A, E (p. 10-1 à 10-3).
 * La géométrie des cycles est dans cycles.ts, le déroulement (sous-programmes, sauts) dans flow.ts.
 * Sources : manuel chap. 10 (mots), chap. 11 (codes G, p. 11-1 à 11-27), chap. 12 (codes M).
 *
 * Ordre d'exécution dans une ligne (choix du simulateur, le manuel ne le détaille pas) :
 * modes (unités, repère, avance…) → outil T → vitesse S → M3/M4/M7/M8 → mouvement →
 * M5/M9/M0/M1/M2/M30 → temporisation G4 (le manuel p. 11-4 dit que G4 vient après mouvements et M).
 */
import { GcodeError, parseLine, Word } from './parser';
import type { Pos } from '../machine/machine';
import type { CycleParams, Range, Settings, Units } from '../machine/settings';
import * as C from './cycles';
import type { Flow, ProgramView } from './flow';
import { MM_PER_IN } from '../machine/settings';
import { totalOffset, ToolLibrary } from '../machine/tools';

/** Codes modaux en cours (manuel p. 11-1 : groupes et valeurs par défaut marquées « * »). */
export interface Modal {
  /**
   * Groupe A : 0 rapide, 1 linéaire, 2 arc horaire, 3 arc anti-horaire, 32 filetage, 90 / 92 / 94 cycles
   * simples (modaux eux aussi, manuel p. 11-1). Défaut G00.
   */
  motion: 0 | 1 | 2 | 3 | 32 | 90 | 92 | 94;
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
  /** `sync` : mouvement lié à la broche (filetage, taraudage) : correction d'avance et FEED HOLD sans effet (p. 2-2, 2-3). */
  | { type: 'move'; rapid: boolean; x: number; z: number; feed?: { perRev: boolean; value: number }; sync?: boolean }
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
  /** Programme en cours, pour les cycles G70-G73 qui citent des blocs N (absent en MDI). */
  program?: ProgramView;
}

/**
 * Valeurs « modales » des cycles : posées par la 1re ligne des formes à deux lignes (G71 U R, G74 R, G76 P Q R…)
 * et gardées jusqu'à la fin du programme. Au départ : paramètres machine du chap. 14 (p. 11-13, 11-21).
 * Longueurs en mm, rayons pour X.
 */
export interface CycleModal {
  depth: number;
  escape: number;
  angle: number;
  peckRetract: number;
  /** G73 : décalages de départ (rayon, Z) et nombre de passes (p. 11-16). */
  g73: { i: number; k: number; passes: number };
  /** G76 : passes de finition, chanfrein (× pas), angle, profondeur mini, surépaisseur (p. 11-20). */
  thread: { finish: number; chamfer: number; angle: number; minDepth: number; allowance: number };
  /** Surépaisseurs laissées par la dernière ébauche G71/G72/G73 (rayon, Z), pour les passes de G70 (p. 11-12). */
  lastFinish: { u: number; w: number };
  /**
   * G90/G92/G94 : dernière cible (coordonnées du chariot) et conicité R. Une ligne suivante qui ne donne que X
   * (ou que Z) garde l'autre cote : c'est ce qui permet d'écrire « X42 » seul (manuel p. 11-1, codes modaux ;
   * cotes gardées = comportement usuel de ces cycles, le manuel ne le détaille pas).
   */
  simple: { x: number; z: number; r: number } | null;
}

export function defaultCycle(p: CycleParams): CycleModal {
  return {
    depth: p.depth,
    escape: p.escape,
    angle: p.escapeAngle,
    peckRetract: p.peckRetract,
    g73: { i: 0, k: 0, passes: 1 },
    thread: { finish: p.threadFinishCount, chamfer: p.threadChamfer, angle: p.threadAngle, minDepth: p.threadMinDepth, allowance: p.threadAllowance },
    lastFinish: { u: 0, w: 0 },
    simple: null,
  };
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
  /** Valeurs modales des cycles (créées au premier cycle si absentes). */
  cycle?: CycleModal;
}

/** Cycles « une fois » (groupe B, manuel p. 11-1). */
const G_CYCLES = new Set([70, 71, 72, 73, 74, 75, 76, 83, 84, 85]);
/** Codes interdits dans un profil G70-G73 (choix du simulateur : le profil ne décrit qu'un contour). */
const G_NOT_IN_PROFILE = new Set([28, 50, 53, 32, 70, 71, 72, 73, 74, 75, 76, 83, 84, 85, 90, 92, 94]);

const G_DONE = new Set([
  0, 1, 2, 3, 4, 20, 21, 28, 32, 40, 50, 53, 54, 55, 56, 57, 58, 59, 70, 71, 72, 73, 74, 75, 76, 80, 83, 84, 85, 90, 92, 94, 96, 97, 98, 99,
]);
/** Codes G prévus plus tard, avec la phase où ils arrivent. */
const G_LATER: Record<number, string> = {
  10: 'phase 5', 22: 'phase 5', 23: 'phase 5', 29: 'phase 5', 30: 'phase 5', 41: 'phase 5', 42: 'phase 5',
  52: 'phase 5', 65: 'phase 5',
};
const M_DONE = new Set([0, 1, 2, 3, 4, 5, 7, 8, 9, 30, 41, 42, 43, 98, 99]);
/** M41, M42, M43 : choix de la gamme de broche (manuel p. 12-5). */
const M_RANGE: Record<number, Range> = { 41: 'L', 42: 'M', 43: 'H' };
/** Codes M du manuel (p. 12-1) non simulés ou prévus plus tard. */
const M_KNOWN = new Set([10, 11, 13, 16, 18, 19, 22, 23, 26, 29, 32, 33, 34, 35, 46, 47, 50, 51, 91, 92, 93, 94, 95]);
/** Lettres lues (manuel p. 10-1). E = pas de filetage ; O = numéro de programme ; Q, L, D, A = paramètres des cycles. */
const ALLOWED = new Set(['G', 'M', 'N', 'O', 'F', 'E', 'S', 'T', 'X', 'Z', 'U', 'W', 'I', 'K', 'R', 'P', 'Q', 'L', 'D', 'A']);

export class Interpreter {
  /** Avertissements de la dernière ligne (le programme continue). */
  warnings: string[] = [];
  /** Changement de déroulement demandé par la dernière ligne (M98, M99, saut après G71-G73), ou null. */
  flow: Flow | null = null;

  constructor(
    private ctx: Context,
    public st: ProgState,
  ) {}

  /** Indique la ligne en cours du programme (pour les cycles G70-G73 qui citent des blocs N). */
  setProgram(view: ProgramView | undefined) {
    this.ctx = { ...this.ctx, program: view };
  }

  /** Interprète une ligne. Lève une GcodeError si la ligne est refusée (rien n'est alors exécuté). */
  block(text: string): Action[] {
    this.warnings = [];
    this.flow = null;
    const parsed = parseLine(text);
    if (parsed.visibleComment !== undefined) return [{ type: 'comment', text: parsed.visibleComment }];
    const w = parsed.words;
    if (w.length === 0) return [];

    for (const word of w) {
      if (!ALLOWED.has(word.letter)) {
        throw new GcodeError(null, `Word ${word.raw} not supported`, `Le mot ${word.letter} n'est pas simulé (lettres lues : ${[...ALLOWED].join(' ')}). [manuel p. 10-1]`);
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
      else if ((g >= 0 && g <= 3) || g === 32 || g === 90 || g === 92 || g === 94) modal.motion = g as Modal['motion'];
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
    // E = pas du filetage, à la place de F, seulement en G32, G76 et G92 (manuel p. 10-1, « E, F »).
    const e = one(w, 'E');
    if (e) {
      const threading = modal.motion === 32 || modal.motion === 92 || gs.includes(76);
      if (!threading) throw new GcodeError(504, 'Invalid parameter on line', 'E (pas de filetage) ne s\'utilise qu\'en G32, G76 ou G92 ; ailleurs l\'avance se donne par F. [manuel p. 10-1]');
      modal.f = e.value * scale;
    }
    // Quitter G90/G92/G94 oublie les cotes gardées par ces cycles.
    if (st.cycle && modal.motion !== st.modal.motion) st.cycle.simple = null;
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
    } else if (gs.some((g) => G_CYCLES.has(g))) {
      // Un seul cycle par ligne : le dernier écrit gagne (même groupe B, p. 11-2).
      const g = [...gs].reverse().find((x) => G_CYCLES.has(x))!;
      out.push(...this.cycle(g, w, scale));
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
    // M98 / M99 : le changement de ligne est fait par le lecteur de programme (flow.ts), après les mouvements.
    if (mAfter === 98) {
      const pw = one(w, 'P');
      if (!pw) throw new GcodeError(511, 'Missing parameter', 'M98 attend le numéro du sous-programme : M98 P9100 (L = nombre de répétitions). [manuel p. 12-7]');
      this.flow = { kind: 'call', program: Math.round(pw.value), repeat: one(w, 'L')?.value ?? 1 };
    }
    if (mAfter === 99) this.flow = { kind: 'return' };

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

  /** Transforme les pas d'un cycle (rayon) en actions (diamètre), en vérifiant la course à chaque point. */
  private stepsToActions(steps: C.Step[]): Action[] {
    const m = this.st.modal;
    const out: Action[] = [];
    for (const s of steps) {
      if (s.k === 'dwell') out.push({ type: 'dwell', seconds: s.s });
      else if (s.k === 'spindle') out.push({ type: 'spindle', dir: s.dir });
      else if (s.k === 'speed') out.push({ type: 'speed', s: s.s, css: m.css });
      else {
        const p = { x: s.p.r * 2, z: s.p.z };
        this.checkTravel(p);
        this.st.pos = p;
        if (s.k === 'rapid') out.push({ type: 'move', rapid: true, x: p.x, z: p.z });
        else {
          const a: Action = { type: 'move', rapid: false, x: p.x, z: p.z, feed: s.feed ?? { perRev: m.perRev, value: m.f } };
          if (s.sync) a.sync = true;
          out.push(a);
        }
      }
    }
    return out;
  }

  /** Point de départ d'un cycle (position actuelle), en rayon. */
  private here(): C.P {
    return { z: this.st.pos.z, r: this.st.pos.x / 2 };
  }

  private needFeed(what: string) {
    if (this.st.modal.f <= 0) {
      throw new GcodeError(511, 'Missing parameter', `${what} : pas d'avance F programmée (ex. F0.2 en mm/tour). [manuel p. 10-1 ; refus = choix du simulateur]`);
    }
  }

  // ---------- mouvements ----------

  private motion(w: Word[], scale: number): Action[] {
    const m = this.st.modal;
    const end = this.target(w, scale);
    if (m.motion !== 0 && m.f <= 0) {
      const what = m.motion === 32 || m.motion === 92 ? 'Pas de filetage F (ou E) manquant : ex. F1.5 pour un pas de 1,5 mm' : 'Pas d\'avance F programmée : ajoutez par exemple F0.15 (mm/tour en G99) ou F100 (mm/min en G98)';
      throw new GcodeError(511, 'Missing parameter', `${what}. [manuel p. 10-1 ; refus = choix du simulateur]`);
    }
    if (m.motion === 0 || m.motion === 1) return [this.moveTo(end, m.motion === 0)];
    if (m.motion === 32) {
      // G32 : X et Z liés à la broche, F = pas (manuel p. 11-6).
      this.checkTravel(end);
      this.st.pos = { ...end };
      return [{ type: 'move', rapid: false, x: end.x, z: end.z, feed: { perRev: true, value: m.f }, sync: true }];
    }
    if (m.motion === 90 || m.motion === 92 || m.motion === 94) return this.simpleCycle(m.motion, w, scale, end);
    return this.arc(w, scale, end, m.motion === 2);
  }

  /**
   * G90 / G92 / G94 (manuel p. 11-22 à 11-26). Modaux : chaque ligne suivante avec X (ou Z) refait le cycle
   * depuis le même point de départ, où l'outil revient à la fin de chaque cycle.
   */
  private simpleCycle(g: 90 | 92 | 94, w: Word[], scale: number, endPos: Pos): Action[] {
    const start = this.here();
    const c = this.cyc();
    // Cote absente de la ligne = cote du cycle précédent (même mode G90/G92/G94).
    const prev = c.simple;
    const hasX = has(w, 'X') || has(w, 'U');
    const hasZ = has(w, 'Z') || has(w, 'W');
    const x = hasX || !prev ? endPos.x : prev.x;
    const z = hasZ || !prev ? endPos.z : prev.z;
    const rw = one(w, 'R');
    const r = rw ? rw.value * scale : prev && !(hasX && hasZ) ? prev.r : 0;
    c.simple = { x, z, r };
    const end = { z, r: x / 2 };
    const lw = one(w, 'L');
    let steps: C.Step[];
    if (g === 90) {
      // R : conicité en rayon (« unaffected by the radius/diameter mode », p. 11-23). P : segment 5 (p. 11-22).
      steps = C.g90(start, end, { taper: r, p: (one(w, 'P')?.value ?? 0) * scale, dwell: lw?.value });
    } else if (g === 92) {
      // Chanfrein de sortie = paramètre 49 × pas (p. 11-24).
      const lead = this.st.modal.f;
      steps = C.g92(start, end, { taper: r, lead, chamfer: this.ctx.settings.cycles.threadChamfer * lead });
    } else {
      steps = C.g94(start, end, { taper: r, dwell: lw?.value });
    }
    return this.stepsToActions(steps);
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

  // ---------- cycles G70-G76, G83-G85 ----------

  /** Valeurs modales des cycles (créées depuis les paramètres machine au premier besoin). */
  private cyc(): CycleModal {
    if (!this.st.cycle) this.st.cycle = defaultCycle(this.ctx.settings.cycles);
    return this.st.cycle;
  }

  /**
   * Longueur D, P ou Q d'un cycle G71, G72, G74, G75, G76 avec la règle de la « virgule implicite »
   * (manuel p. 14-31, paramètres 245 et 246) : avec un point = tel quel ; entier commençant par 0 = virgule
   * placée 4 chiffres (pouces) ou 3 chiffres (mm) depuis la droite ; autre entier = idem s'il dépasse le seuil.
   * Renvoie la valeur en mm.
   */
  private implied(word: Word | undefined, scale: number): number | undefined {
    if (!word) return undefined;
    const digits = word.raw.slice(1).replace(/^[+-]/, '');
    if (digits.includes('.')) return word.value * scale;
    const inch = this.st.modal.units === 'in';
    const threshold = inch ? this.ctx.settings.cycles.impliedThresholdIn : this.ctx.settings.cycles.impliedThresholdMm;
    const div = inch ? 10000 : 1000;
    if (digits.startsWith('0') || Math.abs(word.value) > threshold) return (word.value / div) * scale;
    return word.value * scale;
  }

  /** Exécute un cycle « une fois » de la ligne. */
  private cycle(g: number, w: Word[], scale: number): Action[] {
    switch (g) {
      case 70:
        return this.g70(w, scale);
      case 71:
      case 72:
        return this.g71g72(g, w, scale);
      case 73:
        return this.g73(w, scale);
      case 74:
      case 75:
        return this.g74g75(g, w, scale);
      case 76:
        return this.g76(w, scale);
      default:
        return this.hole(g as 83 | 84 | 85, w, scale);
    }
  }

  /**
   * Lit le profil d'un cycle G70-G73 : lignes du bloc N=P au bloc N=Q, interprétées depuis la position actuelle.
   * `finish` = G70 (F et S du profil gardés) ; sinon F, S, T et G4 ignorés (p. 11-13). Les codes M aussi
   * (choix du simulateur : le profil ne décrit qu'un contour).
   */
  private profile(code: number, w: Word[], finish: boolean): { segs: C.ProfileSeg[]; qLine: number } {
    const prog = this.ctx.program;
    const name = `G${code}`;
    if (!prog) throw new GcodeError(null, `${name} needs a program`, `${name} cite des blocs N d'un programme : il ne peut pas s'utiliser en MDI. [manuel p. 11-12 à 11-16]`);
    const pw = one(w, 'P');
    const qw = one(w, 'Q');
    if (!pw || !qw) throw new GcodeError(511, 'Missing parameter', `${name} : P et Q (numéros de bloc N du début et de la fin du profil) sont obligatoires. [manuel p. 11-12 à 11-16]`);
    const pLine = prog.findN(Math.round(pw.value));
    const qLine = prog.findN(Math.round(qw.value));
    if (pLine === null || qLine === null) {
      throw new GcodeError(null, `Block N${pLine === null ? pw.value : qw.value} not found`, `${name} : le bloc N${pLine === null ? Math.round(pw.value) : Math.round(qw.value)} n'existe pas dans le programme. Numérotez la première et la dernière ligne du profil. [manuel p. 11-13]`);
    }
    if (qLine < pLine) throw new GcodeError(null, 'Q before P', `${name} : le bloc Q doit venir après le bloc P. [manuel p. 11-12]`);
    if (finish && qLine >= prog.line) throw new GcodeError(null, 'G70 profile after G70', 'G70 : le profil (P à Q) doit être écrit AVANT la ligne G70. [manuel p. 11-12]');
    if (!finish && pLine <= prog.line) throw new GcodeError(null, `${name} profile before cycle`, `${name} : le profil (P à Q) doit être écrit APRÈS la ligne ${name}. [manuel p. 11-13]`);

    // Interpréteur « brouillon » : même état, mais sans programme (pas de cycle imbriqué).
    const sub = new Interpreter({ ...this.ctx, program: undefined }, structuredClone(this.st));
    const segs: C.ProfileSeg[] = [];
    let speed: number | undefined;
    for (let i = pLine; i <= qLine; i++) {
      let parsed;
      try {
        parsed = parseLine(prog.lines[i].replace(/^\s*\//, ''));
      } catch (e) {
        throw e instanceof GcodeError ? new GcodeError(e.code, `${e.message} (profile line ${i + 1})`, e.help) : e;
      }
      if (parsed.visibleComment !== undefined || parsed.words.length === 0) continue;
      const words = parsed.words.filter((x) => {
        if (x.letter === 'N' || x.letter === 'M' || x.letter === 'T') return false;
        if (!finish && (x.letter === 'F' || x.letter === 'S')) return false;
        return true;
      });
      const gs = words.filter((x) => x.letter === 'G').map((x) => x.value);
      if (gs.includes(4)) continue; // temporisation ignorée dans un profil
      const bad = gs.find((g) => G_NOT_IN_PROFILE.has(g));
      if (bad !== undefined) throw new GcodeError(null, `G${bad} not allowed in profile`, `G${pad(bad)} n'a pas sa place dans le profil d'un cycle ${name} (ligne ${i + 1}) : le profil ne contient que des G00/G01/G02/G03. [choix du simulateur]`);
      if (gs.includes(41) || gs.includes(42)) throw new GcodeError(null, 'Cutter compensation not simulated', 'G41/G42 dans un profil : la compensation de rayon arrive en phase 5. [manuel p. 11-7]');
      const text = words.map((x) => x.raw).join(' ');
      if (!text) continue;
      const actions = sub.block(text);
      for (const a of actions) {
        if (a.type === 'speed') speed = a.s;
        if (a.type !== 'move') continue;
        segs.push({ p: { z: a.z, r: a.x / 2 }, rapid: a.rapid, feed: a.feed, speed });
        speed = undefined;
      }
    }
    if (segs.length === 0) throw new GcodeError(null, 'Empty profile', `${name} : le profil entre P et Q ne contient aucun mouvement. [manuel p. 11-13]`);
    return { segs, qLine };
  }

  /** G71 (ébauche en chariotage) et G72 (ébauche en dressage), formes à 1 ou 2 lignes (p. 11-13 à 11-15). */
  private g71g72(g: 71 | 72, w: Word[], scale: number): Action[] {
    const c = this.cyc();
    const hasPQ = has(w, 'P') && has(w, 'Q');
    if (!hasPQ) {
      // Ligne 1 : G71 U(profondeur, rayon) R(dégagement) ; G72 W(profondeur) R(dégagement).
      const d = one(w, g === 71 ? 'U' : 'W');
      if (d) c.depth = Math.abs(d.value) * scale;
      const r = one(w, 'R');
      if (r) c.escape = Math.abs(r.value) * scale;
      if (!d && !r) throw new GcodeError(511, 'Missing parameter', `G${g} : écrivez G${g} ${g === 71 ? 'U' : 'W'}… R… (profondeur, dégagement) puis G${g} P… Q… (profil). [manuel p. 11-13, 11-15]`);
      return [];
    }
    this.needFeed(`G${g}`);
    const d = this.implied(one(w, 'D'), scale);
    if (d !== undefined) c.depth = Math.abs(d);
    const a = one(w, 'A');
    if (a) c.angle = a.value;
    // U : rayon pour G71 (p. 11-13), suit le mode diamètre pour G72 (p. 11-15). Signes calculés par le cycle.
    const u = Math.abs(one(w, 'U')?.value ?? 0) * scale * (g === 71 ? 1 : 0.5);
    const ww = Math.abs(one(w, 'W')?.value ?? 0) * scale;
    const i = Math.abs(one(w, 'I')?.value ?? 0) * scale;
    const k = Math.abs(one(w, 'K')?.value ?? 0) * scale;
    const { segs, qLine } = this.profile(g, w, false);
    const start = this.here();
    const r = C.roughCycle(g, start, segs, { depth: c.depth, escape: c.escape, angle: c.angle, u, w: ww, i, k });
    r.warnings.forEach((x) => this.warnings.push(`G${g} : ${x}`));
    c.lastFinish = { u, w: ww };
    this.flow = { kind: 'goto', line: qLine + 1 };
    return this.stepsToActions(r.steps);
  }

  /** G73 répétition de profil (p. 11-16, 11-17). U de la ligne 1 et de la ligne 2 : rayon. */
  private g73(w: Word[], scale: number): Action[] {
    const c = this.cyc();
    const hasPQ = has(w, 'P') && has(w, 'Q');
    if (!hasPQ) {
      const u = one(w, 'U');
      const ww = one(w, 'W');
      const r = one(w, 'R');
      if (u) c.g73.i = Math.abs(u.value) * scale;
      if (ww) c.g73.k = Math.abs(ww.value) * scale;
      if (r) c.g73.passes = Math.max(1, Math.round(r.value));
      return [];
    }
    this.needFeed('G73');
    // Forme 1 ligne : I, K = décalages de départ ; D = nombre de passes.
    const iw = one(w, 'I');
    const kw = one(w, 'K');
    const dw = one(w, 'D');
    if (iw) c.g73.i = Math.abs(iw.value) * scale;
    if (kw) c.g73.k = Math.abs(kw.value) * scale;
    if (dw) c.g73.passes = Math.max(1, Math.round(dw.value));
    const u = Math.abs(one(w, 'U')?.value ?? 0) * scale;
    const ww = Math.abs(one(w, 'W')?.value ?? 0) * scale;
    const { segs, qLine } = this.profile(73, w, false);
    const steps = C.repeatCycle(this.here(), segs, { i: c.g73.i, k: c.g73.k, passes: c.g73.passes, u, w: ww });
    c.lastFinish = { u, w: ww };
    this.flow = { kind: 'goto', line: qLine + 1 };
    return this.stepsToActions(steps);
  }

  /**
   * G70 finition (p. 11-12). U suit le mode diamètre. Paramètre 247 = 0 : autant de passes qu'il faut pour
   * enlever, par tranches de U/W, la surépaisseur de la dernière ébauche ; la dernière passe est sur le profil.
   * Paramètre 247 = 1 : une seule passe, décalée de U/W.
   */
  private g70(w: Word[], scale: number): Action[] {
    const c = this.cyc();
    const u = Math.abs(one(w, 'U')?.value ?? 0) * scale * 0.5;
    const ww = Math.abs(one(w, 'W')?.value ?? 0) * scale;
    const { segs } = this.profile(70, w, true);
    let offsets: { u: number; w: number }[];
    if (this.ctx.settings.cycles.g70SinglePass) offsets = [{ u, w: ww }];
    else if (u < 1e-9 && ww < 1e-9) offsets = [{ u: 0, w: 0 }];
    else {
      const lf = c.lastFinish;
      const n = Math.max(1, u > 1e-9 ? Math.ceil(lf.u / u - 1e-9) : 1, ww > 1e-9 ? Math.ceil(lf.w / ww - 1e-9) : 1);
      offsets = Array.from({ length: n }, (_, j) => ({ u: (lf.u * (n - 1 - j)) / n, w: (lf.w * (n - 1 - j)) / n }));
    }
    if (segs.some((s) => !s.rapid && !s.feed?.value) && this.st.modal.f <= 0) this.needFeed('G70');
    // Les segments sans avance prennent l'avance modale ; ceux du profil gardent la leur.
    const fixed = segs.map((s) => (s.feed && s.feed.value > 0 ? s : { ...s, feed: undefined }));
    return this.stepsToActions(C.finishCycle(this.here(), fixed, offsets));
  }

  /**
   * G74 (rainure de face / perçage avec débourrage) et G75 (gorge avec débourrage), p. 11-17 à 11-19.
   * Ligne 1 : G74 R… / G75 R… (retrait de débourrage). Ligne 2 : X/U, Z/W, P, Q, R, L. Forme 1 ligne : I, K, D, L.
   */
  private g74g75(g: 74 | 75, w: Word[], scale: number): Action[] {
    const c = this.cyc();
    const depthAxis = g === 74 ? has(w, 'Z') || has(w, 'W') : has(w, 'X') || has(w, 'U');
    if (!depthAxis) {
      const r = one(w, 'R');
      if (!r) throw new GcodeError(511, 'Missing parameter', `G${g} : il faut au moins ${g === 74 ? 'Z (fond) et Q (incrément)' : 'X (fond) et P (incrément)'}. [manuel p. 11-18, 11-19]`);
      c.peckRetract = Math.abs(r.value) * scale;
      return [];
    }
    this.needFeed(`G${g}`);
    const oneLine = has(w, 'I') || has(w, 'K') || has(w, 'D');
    const start = this.here();
    const end = this.target(w, scale);
    // Incréments en rayon pour X (hypothèse, voir docs/relecture-phase4.md), longueurs Z telles quelles.
    const pq = (letter: string) => this.implied(one(w, letter), scale);
    const plain = (letter: string) => (one(w, letter)?.value ?? 0) * scale;
    let peck: number | undefined;
    let stepover: number;
    let escape: number;
    if (g === 74) {
      stepover = Math.abs(oneLine ? plain('I') : pq('P') ?? 0);
      peck = oneLine ? Math.abs(plain('K')) : Math.abs(pq('Q') ?? 0);
      escape = Math.abs(oneLine ? pq('D') ?? 0 : plain('R'));
    } else {
      peck = oneLine ? Math.abs(plain('I')) : Math.abs(pq('P') ?? 0);
      stepover = Math.abs(oneLine ? plain('K') : pq('Q') ?? 0);
      escape = Math.abs(oneLine ? pq('D') ?? 0 : plain('R'));
    }
    if (!peck) throw new GcodeError(511, 'Missing parameter', `G${g} : l'incrément de plongée est obligatoire (${g === 74 ? 'Q ou K' : 'P ou I'}). [manuel p. 11-18, 11-19]`);
    const finalB = g === 74 ? end.z : end.x / 2;
    const finalA = g === 74 ? end.x / 2 : end.z;
    const lw = one(w, 'L');
    const steps = C.peckCycle(g, start, { finalB, finalA, stepover, peck, escape, retract: c.peckRetract, dwell: lw?.value });
    return this.stepsToActions(steps);
  }

  /**
   * G76 filetage multi-passes (p. 11-20, 11-21).
   * Ligne 1 : G76 Pmmrraa Q(prof. mini) R(surépaisseur). Ligne 2 : X/U Z/W R(conicité) P(hauteur) Q(1re passe) F.
   * Forme 1 ligne : X Z K(hauteur) D(1re passe) A(angle) I(conicité) F.
   */
  private g76(w: Word[], scale: number): Action[] {
    const c = this.cyc();
    const t = c.thread;
    const hasXZ = (has(w, 'X') || has(w, 'U')) && (has(w, 'Z') || has(w, 'W'));
    if (!hasXZ) {
      if (has(w, 'X') || has(w, 'U') || has(w, 'Z') || has(w, 'W')) {
        throw new GcodeError(511, 'Missing parameter', 'G76 : la position finale demande X (fond du filet) ET Z (fin du filet). [manuel p. 11-21]');
      }
      const pw = one(w, 'P');
      if (pw) {
        // P mmrraa : passes de finition, chanfrein en dixièmes de pas, angle (p. 11-20).
        const v = Math.round(pw.value);
        t.finish = Math.max(1, Math.floor(v / 10000));
        t.chamfer = (Math.floor(v / 100) % 100) / 10;
        t.angle = v % 100;
      }
      const q = this.implied(one(w, 'Q'), scale);
      if (q !== undefined) t.minDepth = Math.abs(q);
      const r = one(w, 'R');
      if (r) t.allowance = Math.abs(r.value) * scale;
      return [];
    }
    this.needFeed('G76 (pas F ou E)');
    const oneLine = has(w, 'K') || has(w, 'D');
    const height = oneLine ? Math.abs((one(w, 'K')?.value ?? 0) * scale) : Math.abs(this.implied(one(w, 'P'), scale) ?? 0);
    const first = oneLine ? Math.abs(this.implied(one(w, 'D'), scale) ?? 0) : Math.abs(this.implied(one(w, 'Q'), scale) ?? 0);
    if (!height || !first) throw new GcodeError(511, 'Missing parameter', `G76 : il faut la hauteur du filet (${oneLine ? 'K' : 'P'}) et la profondeur de la 1re passe (${oneLine ? 'D' : 'Q'}). [manuel p. 11-21]`);
    const aw = one(w, 'A');
    if (aw) t.angle = aw.value;
    const taper = (one(w, oneLine ? 'I' : 'R')?.value ?? 0) * scale;
    const end = this.target(w, scale);
    const lead = this.st.modal.f;
    const steps = C.g76(this.here(), { z: end.z, r: end.x / 2 }, {
      height, firstDepth: first, minDepth: t.minDepth, allowance: Math.min(t.allowance, height), finishCount: t.finish,
      angle: t.angle, taper, chamfer: t.chamfer * lead, lead,
    });
    return this.stepsToActions(steps);
  }

  /**
   * G83 perçage avec débourrage, G84 taraudage, G85 alésage (p. 11-21, 11-22), sur l'axe le long de Z.
   * X = diamètre du trou (0 = centre) ; R = cote Z du plan de dégagement (absolue, hypothèse) ; Z = fond ;
   * Q = débourrage (G83). G84 : F = pas du taraud, en mm/tour.
   */
  private hole(g: 83 | 84 | 85, w: Word[], scale: number): Action[] {
    if (!has(w, 'Z') && !has(w, 'W')) throw new GcodeError(511, 'Missing parameter', `G${g} : Z (fond du trou) est obligatoire. [manuel p. 11-21]`);
    this.needFeed(`G${g}`);
    const start = this.here();
    const end = this.target(w, scale);
    const rw = one(w, 'R');
    const rPlane = rw ? rw.value * scale + this.origin().z : start.z;
    if (g === 84 && !this.st.modal.perRev) {
      this.warnings.push('G84 en G98 : le simulateur prend F comme pas du taraud (mm/tour). [choix du simulateur]');
    }
    const steps = C.holeCycle(g, start, {
      r: end.x / 2, rPlane, zEnd: end.z, peck: Math.abs((one(w, 'Q')?.value ?? 0) * scale),
      clearance: this.ctx.settings.cycles.drillClearance, tapLead: this.st.modal.f,
    });
    return this.stepsToActions(steps);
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
