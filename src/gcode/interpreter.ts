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
 * Ajout phase 5 (niveau 3 du plan) : G10 (p. 11-5), G22/G23 (p. 11-5, 5-9), G28 par point intermédiaire,
 * G29, G30 et points de retour 1 à 4 (p. 11-5, 11-6, 5-6), G40/G41/G42 (p. 11-7 à 11-9, compensation.ts),
 * G52 (p. 11-10), M29 (p. 12-4), M102 (p. 12-8), M108/M109 (p. 12-9), M1000-M1015 (p. 12-16).
 * La géométrie des cycles est dans cycles.ts, le déroulement (sous-programmes, sauts) dans flow.ts.
 * Sources : manuel chap. 10 (mots), chap. 11 (codes G, p. 11-1 à 11-27), chap. 12 (codes M).
 *
 * Ordre d'exécution dans une ligne (choix du simulateur, le manuel ne le détaille pas) :
 * modes (unités, repère, avance…) → outil T → vitesse S → M3/M4/M7/M8 → mouvement →
 * M5/M9/M0/M1/M2/M30 → temporisation G4 (le manuel p. 11-4 dit que G4 vient après mouvements et M).
 */
import { GcodeError, parseLine, Word } from './parser';
import { evaluate, readMacroLine, type OperatorPrompt, type VarEnv, type VarValue } from './macro';
import { blockNumber } from './flow';
import type { Pos } from '../machine/machine';
import type { CycleParams, Range, Settings, Units } from '../machine/settings';
import * as C from './cycles';
import type { Flow, ProgramView } from './flow';
import { MM_PER_IN } from '../machine/settings';
import { totalOffset, ToolLibrary, ToolRow } from '../machine/tools';
import { CompState, centerFromTip, dir, noseVector, offsetPath, tipFromCenter } from './compensation';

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
  /** M02/M30 ; `restart` = M102 : on repart du début sans attendre CYCLE START (p. 12-8). */
  | { type: 'end'; restart?: boolean }
  | { type: 'comment'; text: string }
  /** G10 P1-P99 : change une ligne de la table d'outils (p. 11-5). */
  | { type: 'offsetRow'; row: number; patch: Partial<ToolRow> }
  /** G10 P1000+n : change un paramètre machine des cycles (p. 11-5, chap. 14). */
  | { type: 'param'; key: keyof CycleParams; value: number | boolean }
  /** G22 avec des limites : elles sont gardées dans l'écran F3 Work Envelope (p. 5-9). Coordonnées du chariot. */
  | { type: 'envelope'; plus: Pos; minus: Pos }
  /** G52 : décalage local de tous les repères (p. 11-10), mm, X en diamètre. */
  | { type: 'local'; local: Pos }
  /** M108 (true) / M109 (false) : correction d'avance (feed) et de broche (spindle) (p. 12-9). */
  | { type: 'overrides'; feed?: boolean; spindle?: boolean }
  /** M1000-M1015 : couleur des avances dans F8 Graph (p. 12-16), 0 à 15. */
  | { type: 'graphColor'; color: number }
  /** Variable gardée hors du job (#150-#159, #300-#399, #29000-#31999, p. 10-5 et 10-8) : la machine la retient. */
  | { type: 'setVar'; n: number; value: VarValue }
  /** Écriture d'un repère par #2501-#2506 / #2601-#2606 (p. 10-5) : origine en coordonnées du chariot. */
  | { type: 'wcsSet'; index: number; pos: Pos }
  /** INPUT, M200, M201, M224, M225 : message ou saisie, le job attend l'opérateur (p. 10-10, 12-14). */
  | { type: 'prompt'; prompt: OperatorPrompt }
  /** M26/axe : l'origine machine de l'axe devient la position actuelle (p. 12-4). */
  | { type: 'setHome'; axes: ('x' | 'z')[] }
  /** M93 : coupe (on = false) ou rend (on = true) la puissance des moteurs des axes donnés (p. 12-6). */
  | { type: 'motor'; axes: ('x' | 'z')[]; on: boolean };

/** Ce que l'interpréteur lit de la machine (sans la modifier). */
export interface Context {
  settings: Settings;
  library: ToolLibrary;
  /** Origines des repères G54..G59, en coordonnées du chariot. */
  wcs: Pos[];
  /** Origine machine, en coordonnées du chariot (0 des positions G53). */
  home: Pos;
  /**
   * Points de retour 1 à 4 (G28 = 1, G30 = 2, G30 P3, G30 P4), en coordonnées du chariot (p. 5-6).
   * Absent : tous à l'origine machine.
   */
  returns?: Pos[];
  /** Limites de l'enveloppe de travail G22 (écran F3 Work Envelope, p. 5-9), en coordonnées du chariot. */
  envelope?: { plus: Pos; minus: Pos };
  /** Programme en cours, pour les cycles G70-G73 qui citent des blocs N (absent en MDI). */
  program?: ProgramView;
  /** #4201 : 0 = exécution normale, 1 = tracé F8 Graph (p. 10-5). */
  jobState?: 0 | 1;
  /** #4202 : 0 = pas de recherche, 4 = reprise (Resume), 1 à 3 = recherche (Search) (p. 10-6). */
  searchMode?: number;
  /** Potentiomètres d'avance et de broche, en % (#25015, #25016, p. 10-7). */
  overrides?: { feed: number; spindle: number };
  /** Axes dont le moteur est sans puissance (Free XZ ou M93, p. 6-5 et 12-6). */
  freeAxes?: { x: boolean; z: boolean };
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
  /** Compensation de rayon G41/G42 en cours (absente ou null = G40, défaut p. 11-1). */
  comp?: CompState | null;
  /** Vrai juste après un G40 sans mouvement : le mouvement suivant ne doit pas être un arc (message 603). */
  afterG40?: boolean;
  /** Décalage local G52 (mm, X en diamètre), commun à tous les repères (p. 11-10). */
  local?: Pos;
  /** Point intermédiaire du dernier G28/G30 (coordonnées du chariot), pour G29 (p. 11-6). */
  mid?: Pos | null;
  /** G22 actif : les mouvements programmés restent dans l'enveloppe (p. 11-5). */
  envelope?: boolean;
  /** M29 P1 : taraudage à gauche pour G84 (p. 12-4). */
  tapLeft?: boolean;
  /**
   * Variables du job (p. 10-5) : nombres #100-#159 et #29000-#31999, textes #300-#399. #1-#33 sont dans le
   * lecteur de programme (ProgramView.locals), ou ici dans `local` en MDI.
   */
  vars?: { num: Record<number, number>; str: Record<number, string>; local?: Record<number, number> };
  /** Dernière vitesse S programmée (#4118, #4119, p. 10-6). */
  lastS?: number;
  /** Axes libérés par M93 dans ce programme (p. 12-6) : un mouvement sur eux est refusé. */
  free?: { x: boolean; z: boolean };
}

/** Nombre de lignes lues à l'avance pour la compensation (« Cutter Comp Look-ahead », p. 8-5 ; 10 = choix du simulateur). */
const LOOKAHEAD = 10;
/** Codes qui arrêtent la lecture à l'avance : après eux, plus de direction connue pour la compensation. */
const G_STOP_LOOKAHEAD = new Set([10, 22, 23, 28, 29, 30, 32, 40, 50, 52, 53, 70, 71, 72, 73, 74, 75, 76, 83, 84, 85, 90, 92, 94]);
/** Paramètres machine que G10 P1000+n peut changer (ceux des cycles, chap. 14) : n → champ, nature. */
const G10_PARAMS: Record<number, { key: keyof CycleParams; kind: 'length' | 'number' | 'bool' }> = {
  43: { key: 'depth', kind: 'length' },
  44: { key: 'escape', kind: 'length' },
  49: { key: 'threadChamfer', kind: 'number' },
  50: { key: 'threadFinishCount', kind: 'number' },
  51: { key: 'threadAngle', kind: 'number' },
  52: { key: 'threadMinDepth', kind: 'length' },
  53: { key: 'threadAllowance', kind: 'length' },
  58: { key: 'escapeAngle', kind: 'number' },
  73: { key: 'peckRetract', kind: 'length' },
  83: { key: 'drillClearance', kind: 'length' },
  245: { key: 'impliedThresholdIn', kind: 'number' },
  246: { key: 'impliedThresholdMm', kind: 'number' },
  247: { key: 'g70SinglePass', kind: 'bool' },
};

/** Cycles « une fois » (groupe B, manuel p. 11-1). */
const G_CYCLES = new Set([70, 71, 72, 73, 74, 75, 76, 83, 84, 85]);
/** Codes interdits dans un profil G70-G73 (choix du simulateur : le profil ne décrit qu'un contour). */
const G_NOT_IN_PROFILE = new Set([28, 50, 53, 32, 70, 71, 72, 73, 74, 75, 76, 83, 84, 85, 90, 92, 94]);

const G_DONE = new Set([
  0, 1, 2, 3, 4, 10, 20, 21, 22, 23, 28, 29, 30, 32, 40, 41, 42, 50, 52, 53, 54, 55, 56, 57, 58, 59, 65, 70, 71, 72, 73, 74, 75, 76, 80, 83,
  84, 85, 90, 92, 94, 96, 97, 98, 99,
]);
/** Codes G prévus plus tard, avec la phase où ils arrivent. */
const G_LATER: Record<number, string> = {};
const M_DONE = new Set([0, 1, 2, 3, 4, 5, 7, 8, 9, 26, 29, 30, 41, 42, 43, 91, 92, 93, 98, 99, 102, 108, 109, 200, 201, 224, 225]);
/** M41, M42, M43 : choix de la gamme de broche (manuel p. 12-5). */
const M_RANGE: Record<number, Range> = { 41: 'L', 42: 'M', 43: 'H' };
/** Codes M du manuel (p. 12-1) non simulés ou prévus plus tard. */
const M_KNOWN = new Set([10, 11, 13, 16, 18, 19, 22, 23, 32, 33, 34, 35, 46, 47, 50, 51, 94, 95]);
/**
 * Lettres lues (manuel p. 10-1). E = pas de filetage ; O = numéro de programme ; Q, L, D, A = paramètres des cycles ;
 * J = limite − de G22 (p. 11-5, seul usage sur ce tour).
 */
const ALLOWED = new Set(['G', 'M', 'N', 'O', 'F', 'E', 'S', 'T', 'X', 'Z', 'U', 'W', 'I', 'J', 'K', 'R', 'P', 'Q', 'L', 'D', 'A']);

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
    this.out = [];
    // Variables, expressions, IF, GOTO, INPUT, G65 (macro.ts, manuel p. 10-4 à 10-10) : les mots sortent calculés.
    const parsed = readMacroLine(text, this.varEnv());
    if (parsed.visibleComment !== undefined) return [{ type: 'comment', text: parsed.visibleComment }];
    const w = parsed.words;
    const extra = this.macroRequests(parsed.goto, parsed.call, parsed.prompt);
    if (w.length === 0) return extra;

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
    // G40 / G41 / G42 : le dernier écrit gagne (même groupe D, p. 11-1, 11-2).
    const compG = [...gs].reverse().find((g) => g === 40 || g === 41 || g === 42);
    // « G41 T03 » (exemple p. 11-7) : un T de 1 ou 2 chiffres sur la ligne G41/G42 désigne le correcteur dont on
    // prend le rayon de bec, sans changer d'outil (interprétation du simulateur).
    const compT = (compG === 41 || compG === 42) && tWord && Math.round(tWord.value) < 100 ? Math.round(tWord.value) : null;
    if (gs.includes(10) && gs.some((g) => g !== 10)) {
      throw new GcodeError(null, 'G10 alone on line', 'G10 s\'écrit seul sur sa ligne : ses X, Z, R, Q sont des valeurs de table, pas un mouvement. [manuel p. 11-5 ; choix du simulateur]');
    }
    if (has(w, 'J') && !gs.includes(22)) {
      throw new GcodeError(504, 'Invalid parameter on line', 'J ne sert sur ce tour qu\'à G22 (limite − de l\'enveloppe). [manuel p. 11-5]');
    }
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
    if (tWord && compT === null) {
      if (st.comp && compG !== 40) {
        throw new GcodeError(328, 'Cutter comp error: job cancelled', 'Changement d\'outil pendant la compensation de rayon : écrivez G40 (avec un mouvement de dégagement) avant le T. [manuel p. 11-7 ; chap. 15, message 328]');
      }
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

    // --- 3. Vitesse de broche S (manuel p. 10-2) et vitesse maxi G50 S (p. 11-10). ---
    const s = one(w, 'S');
    const g50 = gs.includes(50);
    if (s && g50) {
      modal.maxRpm = s.value;
      out.push({ type: 'modal', modal: { ...modal } });
    } else if (s) {
      st.lastS = s.value;
      out.push({ type: 'speed', s: s.value, css: modal.css });
    }

    // M1000-M1015 (couleur du tracé F8) : jamais avec un autre code M sur la même ligne (p. 12-16).
    if (ms.length > 1 && ms.some((x) => x >= 1000 && x <= 1015)) {
      throw new GcodeError(null, 'M1000-M1015 must be alone', 'M1000 à M1015 ne peuvent pas être sur la même ligne qu\'un autre code M. [manuel p. 12-16]');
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

    // Compensation de rayon : G40 annule (sur le mouvement de la ligne s'il y en a un), G41/G42 l'arment.
    const cancelling = compG === 40 && !!st.comp;
    if (compG === 40 && !hasAxis) {
      if (st.comp) st.afterG40 = true;
      st.comp = null;
    }
    if (compG === 41 || compG === 42) this.startComp(compG, compT);
    if (st.comp && !cancelling) this.checkCompAllowed(gs, ms, hasAxis);

    if (gs.includes(10)) {
      out.push(...this.g10(w, scale));
    } else if (gs.includes(22) || gs.includes(23)) {
      out.push(...this.g22(gs.includes(22), w, scale));
    } else if (gs.includes(28) || gs.includes(30)) {
      out.push(...this.g28(w, scale, gs.includes(30)));
    } else if (gs.includes(29)) {
      out.push(...this.g29(w, scale));
    } else if (gs.includes(52)) {
      out.push(this.g52(w, scale));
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
      const from = { ...st.pos };
      const arc = modal.motion === 2 || modal.motion === 3;
      if ((cancelling || st.afterG40) && arc) {
        throw new GcodeError(603, 'Arc as first uncomp. move', 'Le premier mouvement après G40 doit être une droite (G00 ou G01), pas un arc. [manuel chap. 15, message 603]');
      }
      st.afterG40 = false;
      const raw = this.motion(w, scale);
      if (cancelling) {
        // Mouvement d'annulation : la pointe théorique revient sur le point programmé (choix du simulateur).
        st.comp = null;
        out.push(...raw);
      } else if (st.comp) {
        out.push(...this.compensate(from, raw));
      } else {
        out.push(...raw);
      }
    }

    // --- 6. M après le mouvement. ---
    const mAfter = ms.find((x) => !(x === 3 || x === 4 || x === 7 || x === 8));
    if (mAfter === 5) out.push({ type: 'spindle', dir: 'stop' });
    if (mAfter === 9) out.push({ type: 'coolant', what: 'off' });
    if (mAfter === 0) out.push({ type: 'stop', optional: false });
    if (mAfter === 1) out.push({ type: 'stop', optional: true });
    if (mAfter === 2 || mAfter === 30) out.push({ type: 'end' });
    if (mAfter === 102) out.push({ type: 'end', restart: true });
    if (mAfter === 29) {
      // M29 : sens du taraudage de G84 ; P1 = à gauche (p. 12-4).
      st.tapLeft = Math.round(one(w, 'P')?.value ?? 0) === 1;
    }
    if (mAfter === 108 || mAfter === 109) out.push(this.overrides(mAfter, w));
    if (mAfter !== undefined && mAfter >= 1000 && mAfter <= 1015) out.push({ type: 'graphColor', color: mAfter - 1000 });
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

    // --- 8. M26, M91, M92, M93 : origine et puissance des axes (p. 12-4 à 12-6). ---
    if (mAfter === 26 || mAfter === 91 || mAfter === 92 || mAfter === 93) out.push(...this.axisM(mAfter, w));

    st.modal = modal;
    // Le lecteur de macro a pu demander un message (M200…), un saut GOTO ou un appel G65 : après le reste.
    if (parsed.call && mAfter === 98) throw new GcodeError(null, 'G65 and M98 on same line', 'G65 et M98 ne vont pas sur la même ligne. [manuel p. 11-11, 12-7]');
    out.push(...extra);
    return out;
  }

  // ---------- variables et macros (macro.ts ; manuel p. 10-4 à 10-10, 11-11, 12-14) ----------

  /**
   * Réponse de l'opérateur à INPUT ou M224 (p. 10-10, 12-14) : un texte pour #300-#399, sinon une expression
   * calculée. Rend les actions à appliquer (variable gardée, repère, table d'outils).
   */
  answer(varNo: number, text: string): Action[] {
    this.out = [];
    if (varNo >= 300 && varNo <= 399) this.setVar(varNo, text.trim());
    else this.setVar(varNo, evaluate(text, this.varEnv()));
    const out = this.out;
    this.out = [];
    return out;
  }

  /** Variables de la ligne : #1-#33 (arguments), #100-…, et variables système en lecture (p. 10-5 à 10-8). */
  private varEnv(): VarEnv {
    return {
      get: (n) => this.getVar(n),
      set: (n, v) => this.setVar(n, v),
      rounding: this.ctx.settings.cycles.compareRounding ?? 9,
    };
  }

  private vars() {
    return (this.st.vars ??= { num: {}, str: {} });
  }

  /** Variables #1 à #33 : celles du sous-programme en cours, ou celles du MDI. */
  private locals(): Record<number, number> {
    return this.ctx.program?.locals ?? (this.vars().local ??= {});
  }

  /** Facteur des valeurs du programme vers les mm (G20 = pouces). */
  private get unitScale(): number {
    return this.st.modal.units === 'in' ? MM_PER_IN : 1;
  }

  /** Ligne de la table d'outils visée par #10000-#19099 : k = 0 → correcteur actif (p. 10-6). */
  private toolRowFor(n: number): { row: ToolRow; index: number; field: number } | null {
    if (n < 10000 || n > 19099) return null;
    const field = Math.floor(n / 1000); // 10 = X, 11 = Z, 12 = rayon, 13 = vecteur…
    const k = n % 1000;
    if (k > 99) return null;
    const index = k === 0 ? this.st.offset : k;
    const row = this.ctx.library.rows[index - 1];
    if (!row) throw new GcodeError(null, 'Invalid variable', `#${n} : pas de correcteur ${index} dans la table${k === 0 ? ' (aucun correcteur actif)' : ''}. [manuel p. 10-6]`);
    return { row, index, field };
  }

  /** Lecture d'une variable (tableau p. 10-5 à 10-8). Les longueurs sont dans l'unité du programme, X en diamètre. */
  private getVar(n: number): VarValue {
    const sc = this.unitScale;
    const st = this.st;
    const m = st.modal;
    if (n >= 1 && n <= 33) return this.locals()[n] ?? 0;
    if ((n >= 100 && n <= 159) || (n >= 29000 && n <= 31999)) return this.vars().num[n] ?? 0;
    if (n >= 300 && n <= 399) return this.vars().str[n] ?? '';
    // Repères : #2500/#2600 = repère actif, #2501-#2506 / #2601-#2606 = G54 à G59. Axe 1 = X, axe 2 = Z
    // [choix du simulateur]. Valeur = origine en coordonnées machine, X en diamètre.
    const wcsVar = this.wcsVar(n);
    if (wcsVar) {
      const o = this.ctx.wcs[wcsVar.index] ?? { x: 0, z: 0 };
      return (o[wcsVar.axis] - this.ctx.home[wcsVar.axis]) / sc;
    }
    const tool = this.toolRowFor(n);
    if (tool) {
      const r = tool.row;
      switch (tool.field) {
        case 10: return r.xOffset / sc;
        case 11: return r.zOffset / sc;
        case 12: return r.noseRadius / sc;
        case 13: return r.noseVector;
        case 14: return r.coolant === 'Mist' ? 7 : r.coolant === 'Flood' ? 8 : 9;
        case 15: return r.spinDir === 'CW' ? 3 : r.spinDir === 'CCW' ? 4 : 5;
        case 16: return r.loc;
        case 17: return r.xWear / sc;
        case 18: return r.zWear / sc;
        case 19: return 0; // usure du rayon de bec : pas dans la table du simulateur
      }
    }
    const origin = this.origin();
    switch (n) {
      case 3901: case 3902: return 0; // compteur de pièces : non simulé
      case 4001: return m.motion === 0 ? 0 : 1;
      case 4002: return m.css ? 96 : 97;
      case 4003: return 90; // le manuel prévoit 90/91 ; sur ce tour on reste en absolu, U/W sont les incréments (p. 10-5, voir le bilan)
      case 4005: return m.perRev ? 99 : 98;
      case 4006: return m.units === 'in' ? 20 : 21;
      case 4014: return 54 + m.wcs;
      case 4109: return m.f / sc;
      case 4117: return m.maxRpm;
      case 4118: return m.css ? st.lastS ?? 0 : 0;
      case 4119: return st.lastS ?? 0;
      case 4120: return st.tool;
      case 4121: return st.offset;
      case 4201: return this.ctx.jobState ?? 0;
      case 4202: return this.ctx.searchMode ?? 0;
      case 5021: return (st.pos.x - this.ctx.home.x) / sc;
      case 5022: return (st.pos.z - this.ctx.home.z) / sc;
      case 5041: return (st.pos.x - origin.x) / sc;
      case 5042: return (st.pos.z - origin.z) / sc;
      case 25015: return this.ctx.overrides?.feed ?? 100;
      case 25016: return this.ctx.overrides?.spindle ?? 100;
      case 25018: return 11;
    }
    // Paramètres machine #9000 + n : ceux que le simulateur connaît (cycles, 144) ; p. 10-6.
    if (n >= 9000 && n <= 9399) {
      const p = n - 9000;
      if (p === 144) return this.ctx.settings.cycles.compareRounding ?? 9;
      const def = G10_PARAMS[p];
      if (def) {
        const v = this.ctx.settings.cycles[def.key];
        return typeof v === 'boolean' ? (v ? 1 : 0) : def.kind === 'length' ? v / sc : v;
      }
    }
    throw new GcodeError(null, 'Invalid variable', `#${n} : variable non simulée. Utilisables : #1-#33, #100-#159, #300-#399, #29000-#31999, repères #2500-#2606, #4001-#4202, positions #5021/#5022 et #5041/#5042, table d'outils #10000-#18099, paramètres #9043… [manuel p. 10-5 à 10-8]`);
  }

  /** #2500-#2506 (axe 1 = X) et #2600-#2606 (axe 2 = Z) → repère et axe. */
  private wcsVar(n: number): { index: number; axis: 'x' | 'z' } | null {
    for (const [base, axis] of [[2500, 'x'], [2600, 'z']] as const) {
      const k = n - base;
      if (k === 0) return { index: this.st.modal.wcs, axis };
      if (k >= 1 && k <= 6) return { index: k - 1, axis };
    }
    return null;
  }

  /** Écriture d'une variable (colonne R/W du tableau p. 10-5 à 10-7). */
  private setVar(n: number, v: VarValue): void {
    const isText = typeof v === 'string';
    if (n >= 300 && n <= 399) {
      const text = String(v);
      this.vars().str[n] = text;
      this.out.push({ type: 'setVar', n, value: text });
      return;
    }
    if (isText) throw new GcodeError(null, 'Invalid assignment', `#${n} reçoit un nombre ; un texte va dans #300 à #399. [manuel p. 10-5]`);
    const sc = this.unitScale;
    if (n >= 1 && n <= 33) {
      this.locals()[n] = v;
      return;
    }
    if ((n >= 100 && n <= 159) || (n >= 29000 && n <= 31999)) {
      this.vars().num[n] = v;
      // #150-#159 (gardées dans un fichier) et #29000-#31999 (jusqu'à la sortie du logiciel) survivent au job (p. 10-5, 10-8).
      if (n >= 150) this.out.push({ type: 'setVar', n, value: v });
      return;
    }
    const wcsVar = this.wcsVar(n);
    if (wcsVar) {
      const wcs = this.ctx.wcs.map((p) => ({ ...p }));
      wcs[wcsVar.index][wcsVar.axis] = this.ctx.home[wcsVar.axis] + v * sc;
      this.ctx = { ...this.ctx, wcs };
      this.out.push({ type: 'wcsSet', index: wcsVar.index, pos: { ...wcs[wcsVar.index] } });
      return;
    }
    const tool = this.toolRowFor(n);
    if (tool && tool.field !== 16 && tool.field !== 19) {
      const patch: Partial<ToolRow> = {};
      switch (tool.field) {
        case 10: patch.xOffset = v * sc; break;
        case 11: patch.zOffset = v * sc; break;
        case 12:
          if (v < 0) throw new GcodeError(504, 'Invalid parameter on line', 'Rayon de bec négatif. [manuel p. 10-6]');
          patch.noseRadius = v * sc;
          break;
        case 13:
          if (!Number.isInteger(v) || v < 0 || v > 9) throw new GcodeError(504, 'Invalid parameter on line', 'Nose vector : 0 à 9. [manuel p. 10-6]');
          patch.noseVector = v;
          break;
        case 14: patch.coolant = v === 7 ? 'Mist' : v === 8 ? 'Flood' : 'Off'; break;
        case 15: patch.spinDir = v === 3 ? 'CW' : v === 4 ? 'CCW' : 'Off'; break;
        case 17: patch.xWear = v * sc; break;
        case 18: patch.zWear = v * sc; break;
      }
      const rows = this.ctx.library.rows.map((r, i) => (i === tool.index - 1 ? { ...r, ...patch } : r));
      this.ctx = { ...this.ctx, library: { ...this.ctx.library, rows } };
      this.out.push({ type: 'offsetRow', row: tool.index, patch });
      return;
    }
    throw new GcodeError(null, 'Read-only variable', `#${n} se lit mais ne s'écrit pas (ou n'est pas simulée). [manuel p. 10-5 à 10-8, colonne R/W]`);
  }

  /** Actions produites pendant la lecture de la ligne (affectations de variables gardées, repères, table). */
  private out: Action[] = [];

  /**
   * Demandes du lecteur de macro : GOTO (p. 10-9), G65 (p. 11-11), INPUT / M200 / M201 / M224 / M225
   * (p. 10-10, 12-14). Rend les actions à placer en fin de ligne.
   */
  private macroRequests(goto: number | undefined, call: { program: number | string; repeat: number; args: Record<number, number> } | undefined, prompt: OperatorPrompt | undefined): Action[] {
    const out = this.out;
    this.out = [];
    const prog = this.ctx.program;
    if (goto !== undefined) {
      if (!prog) throw new GcodeError(null, 'GOTO in MDI', 'GOTO saute à un bloc N du programme : seulement dans un programme (F2 Load Job). [manuel p. 10-9]');
      this.flow = { kind: 'goto', line: findBlock(prog, goto) };
    }
    if (call) {
      if (!prog) {
        this.warnings.push('G65 : appel de macro, seulement dans un programme (F2 Load Job). [manuel p. 11-11]');
      } else {
        this.flow = { kind: 'call', program: call.program, repeat: call.repeat, args: call.args };
      }
    }
    if (prompt) {
      const asks = prompt.kind === 'input' || prompt.kind === 'm224';
      if (!prog) throw new GcodeError(null, 'Not allowed in MDI', `${prompt.kind === 'input' ? 'INPUT' : prompt.kind.toUpperCase()} : seulement dans un programme. [manuel p. 10-10, 12-14 ; choix du simulateur]`);
      if (this.ctx.jobState === 1) {
        if (asks) {
          throw new GcodeError(null, 'INPUT will not graph', 'Une saisie (INPUT, M224) ne se trace pas. Donnez une valeur par défaut puis : IF NOT #4201 THEN INPUT "…" #101. [manuel p. 10-10]');
        }
      } else if ((this.ctx.searchMode ?? 0) > 0) {
        // Recherche / reprise : pas de dialogue, la variable garde sa valeur (p. 10-10, « Use search mode cautiously »).
        if (asks) this.warnings.push(`Recherche : la saisie « ${prompt.text} » est sautée, #${prompt.varNo} garde sa valeur. [manuel p. 10-10]`);
      } else {
        out.push({ type: 'prompt', prompt });
      }
    }
    return out;
  }

  /** M26 / M91 / M92 / M93 suivis d'axes « /X », « /Z » (p. 12-4 à 12-6). */
  private axisM(mm: number, w: Word[]): Action[] {
    const word = w.find((x) => x.letter === 'M' && x.value === mm);
    const args = word?.slash ?? [];
    const axes: ('x' | 'z')[] = [];
    for (const a of args) {
      if (a === 'X') axes.push('x');
      else if (a === 'Z') axes.push('z');
      else throw new GcodeError(504, 'Invalid parameter on line', `M${mm}/${a} : sur ce tour, les axes sont X et Z (M${mm}/X, M${mm}/Z). [manuel p. 12-4 à 12-6]`);
    }
    if (mm === 93) {
      // Sans axe : tous les axes ; P1 = rendre la puissance (p. 12-6).
      const all: ('x' | 'z')[] = axes.length ? axes : ['x', 'z'];
      const on = Math.round(one(w, 'P')?.value ?? 0) === 1;
      const free = { ...(this.st.free ?? { x: false, z: false }) };
      for (const a of all) free[a] = !on;
      this.st.free = free;
      return [{ type: 'motor', axes: all, on }];
    }
    if (axes.length !== 1 && mm !== 26) throw new GcodeError(504, 'Invalid parameter on line', `M${mm} attend un axe : M${mm}/X ou M${mm}/Z. [manuel p. 12-5]`);
    if (!axes.length) throw new GcodeError(504, 'Invalid parameter on line', 'M26 attend un axe : M26/X ou M26/Z. [manuel p. 12-4]');
    if (mm === 26) {
      // La nouvelle origine machine est connue de l'interpréteur pour la suite du programme (G53, #5021…).
      const home = { ...this.ctx.home };
      for (const a of axes) home[a] = this.st.pos[a];
      this.ctx = { ...this.ctx, home };
      return [{ type: 'setHome', axes }];
    }
    // M91 / M92 : vers le contact d'origine − ou +, à la vitesse de jog lente (p. 12-5, 12-6). Sur le simulateur,
    // les contacts sont aux bouts de course. [choix du simulateur]
    const s = this.ctx.settings;
    const a = axes[0];
    const target = { ...this.st.pos };
    if (a === 'x') target.x = mm === 92 ? s.xMaxDia : s.xMinDia;
    else target.z = mm === 92 ? s.zMax : s.zMin;
    this.checkTravel(target);
    this.st.pos = target;
    return [{ type: 'move', rapid: false, x: target.x, z: target.z, feed: { perRev: false, value: s.jogSlow } }];
  }

  // ---------- conversions de coordonnées ----------

  /** Origine du repère programme courant, en coordonnées du chariot : repère + G50 + correcteur d'outil. */
  private origin(): Pos {
    const o = this.ctx.wcs[this.st.modal.wcs] ?? { x: 0, z: 0 };
    const off = totalOffset(this.ctx.library, this.st.offset);
    const loc = this.st.local ?? { x: 0, z: 0 };
    return { x: o.x + this.st.shift.x + loc.x + off.x, z: o.z + this.st.shift.z + loc.z + off.z };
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
    // Moteur sans puissance (M93, F3 Free XZ) : l'axe ne peut pas suivre (p. 12-6, « NOTE »). [refus = choix du simulateur]
    const free = { x: !!(this.st.free?.x || this.ctx.freeAxes?.x), z: !!(this.st.free?.z || this.ctx.freeAxes?.z) };
    for (const a of ['x', 'z'] as const) {
      if (free[a] && Math.abs(p[a] - this.st.pos[a]) > eps) {
        throw new GcodeError(null, `${a.toUpperCase()} axis motor released`, `Le moteur ${a.toUpperCase()} est sans puissance (M93 ou Power Feed ► F3 Free XZ) : il ne peut pas bouger. Rendez la puissance (M93/${a.toUpperCase()} P1 ou F4 Power XZ). [manuel p. 12-6, 6-5]`);
      }
    }
    if (p.x > s.xMaxDia + eps || p.x < s.xMinDia - eps) {
      throw new GcodeError(907, 'X axis travel exceeded on line', 'Le mouvement sortirait de la course X. Vérifiez le programme, l\'origine pièce ou le correcteur d\'outil. [manuel chap. 15, message 907]');
    }
    if (p.z > s.zMax + eps || p.z < s.zMin - eps) {
      throw new GcodeError(907, 'Z axis travel exceeded on line', 'Le mouvement sortirait de la course Z. Vérifiez le programme, l\'origine pièce ou le correcteur d\'outil. [manuel chap. 15, message 907]');
    }
    // G22 : enveloppe de travail, seulement pour les mouvements programmés (p. 11-5 et 5-9).
    const env = this.ctx.envelope;
    if (this.st.envelope && env) {
      const axis = p.x > env.plus.x + eps || p.x < env.minus.x - eps ? 'X' : p.z > env.plus.z + eps || p.z < env.minus.z - eps ? 'Z' : null;
      if (axis) {
        throw new GcodeError(null, `${axis} axis work envelope exceeded`, `Le mouvement sortirait de l'enveloppe de travail G22 en ${axis} (limites de F1 Setup ► F1 Part ► F9 ► F3 Work Envelope). G23 la désactive. [manuel p. 11-5 et 5-9]`);
      }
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
      if (gs.includes(41) || gs.includes(42)) throw new GcodeError(605, 'Canned cycle not allowed on line', `G41/G42 dans le profil d'un cycle ${name} : la compensation de rayon ne s'utilise pas avec les cycles. Pour finir un profil compensé, écrivez-le en G01/G02/G03 après un G42. [manuel chap. 15, message 605]`);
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
      clearance: this.ctx.settings.cycles.drillClearance, tapLead: this.st.modal.f, leftHand: !!this.st.tapLeft,
    });
    return this.stepsToActions(steps);
  }

  /** Point de retour n (1 à 4), en coordonnées du chariot (p. 5-6) ; origine machine par défaut. */
  private returnPoint(n: number): Pos {
    return this.ctx.returns?.[n - 1] ?? this.ctx.home;
  }

  /**
   * G28 (point de retour 1) et G30 (point 2, ou P1 à P4), par un point intermédiaire (manuel p. 11-5, 11-6).
   * Seuls les axes cités vont au point de retour ; sans axe, X et Z y vont directement. Le point
   * intermédiaire (ou la position de départ s'il n'y en a pas) est gardé pour G29.
   */
  private g28(w: Word[], scale: number, g30: boolean): Action[] {
    let n = 1;
    if (g30) {
      const pw = one(w, 'P');
      n = pw ? Math.round(pw.value) : 2;
      if (n < 1 || n > 4) {
        throw new GcodeError(901, 'Ref. point invalid on line', 'G30 P… : P1 à P4 (points de retour du menu F1 Setup ► F1 Part ► F9 ► F1). Sans P, G30 = point 2. [manuel p. 11-6 ; chap. 15, message 901]');
      }
    }
    const axes = { x: has(w, 'X') || has(w, 'U'), z: has(w, 'Z') || has(w, 'W') };
    const out: Action[] = [];
    const ref = this.returnPoint(n);
    if (!axes.x && !axes.z) {
      this.st.mid = { ...this.st.pos };
      return [this.moveTo({ ...ref }, true)];
    }
    const mid = this.target(w, scale);
    out.push(this.moveTo(mid, true));
    this.st.mid = { ...mid };
    out.push(this.moveTo({ x: axes.x ? ref.x : mid.x, z: axes.z ? ref.z : mid.z }, true));
    return out;
  }

  /** G29 : retour au point intermédiaire du dernier G28/G30, puis à la cote donnée s'il y en a une (p. 11-6). */
  private g29(w: Word[], scale: number): Action[] {
    const mid = this.st.mid;
    if (!mid) {
      throw new GcodeError(902, 'No prior G28 or G30 on line', 'G29 revient au point intermédiaire du dernier G28 ou G30 : il faut un G28 ou un G30 avant. [manuel p. 11-6 ; chap. 15, message 902]');
    }
    const out = [this.moveTo({ ...mid }, true)];
    if (has(w, 'X') || has(w, 'Z') || has(w, 'U') || has(w, 'W')) out.push(this.moveTo(this.target(w, scale), true));
    return out;
  }

  /** G52 : décalage local, non cumulatif ; un axe non cité garde son décalage ; G52 X0 Z0 annule (p. 11-10). */
  private g52(w: Word[], scale: number): Action {
    if (has(w, 'U') || has(w, 'W')) throw new GcodeError(504, 'Invalid parameter on line', 'G52 attend X et/ou Z (le décalage), pas U/W. [manuel p. 11-10]');
    const local = { ...(this.st.local ?? { x: 0, z: 0 }) };
    const x = one(w, 'X');
    const z = one(w, 'Z');
    if (!x && !z) this.warnings.push('G52 sans X ni Z : rien ne change (G52 X0 Z0 annule le décalage). [manuel p. 11-10]');
    if (x) local.x = x.value * scale;
    if (z) local.z = z.value * scale;
    this.st.local = local;
    return { type: 'local', local };
  }

  /**
   * G10 (p. 11-5) : P1 à P99 = ligne de la table d'outils (X, Z correcteurs, R rayon de bec, Q nose vector) ;
   * P1000 + n = paramètre machine n, valeur R (seuls les paramètres des cycles sont simulés).
   * Les valeurs suivent l'unité du programme (G20/G21) ; X en diamètre.
   */
  private g10(w: Word[], scale: number): Action[] {
    const pw = one(w, 'P');
    if (!pw) throw new GcodeError(705, 'G10 error: No D, H, or P', 'G10 P… : P1 à P99 = numéro de correcteur, P1000 + n = paramètre machine n. [manuel p. 11-5 ; chap. 15, message 705]');
    if (has(w, 'U') || has(w, 'W')) throw new GcodeError(504, 'Invalid parameter on line', 'G10 attend des valeurs absolues X, Z, R, Q (pas U/W). [manuel p. 11-5]');
    const p = Math.round(pw.value);
    if (p >= 1000) {
      const n = p - 1000;
      const def = G10_PARAMS[n];
      if (!def) throw new GcodeError(704, 'G10 error: invalid P', `Paramètre ${n} : non simulé. G10 peut changer les paramètres des cycles : ${Object.keys(G10_PARAMS).join(', ')}. [manuel p. 11-5, chap. 14]`);
      const rw = one(w, 'R');
      if (!rw) throw new GcodeError(701, 'G10 error: no R-value', `G10 P${p} : la valeur du paramètre se donne par R (ex. G10 P1073 R0.05). [manuel p. 11-5 ; chap. 15, message 701]`);
      const value = def.kind === 'bool' ? rw.value !== 0 : def.kind === 'length' ? Math.abs(rw.value) * scale : rw.value;
      const cycles = { ...this.ctx.settings.cycles, [def.key]: value };
      this.ctx = { ...this.ctx, settings: { ...this.ctx.settings, cycles } };
      return [{ type: 'param', key: def.key, value }];
    }
    const rows = this.ctx.library.rows;
    if (p < 1 || p > rows.length) throw new GcodeError(704, 'G10 error: invalid P', `G10 P${p} : la table a les correcteurs 1 à ${rows.length}. [manuel p. 11-5 ; chap. 15, message 704]`);
    const patch: Partial<ToolRow> = {};
    const x = one(w, 'X');
    const z = one(w, 'Z');
    const rw = one(w, 'R');
    const q = one(w, 'Q');
    if (x) patch.xOffset = x.value * scale;
    if (z) patch.zOffset = z.value * scale;
    if (rw) {
      if (rw.value < 0) throw new GcodeError(504, 'Invalid parameter on line', 'Rayon de bec négatif. [manuel p. 11-5]');
      patch.noseRadius = rw.value * scale;
    }
    if (q) {
      const v = Math.round(q.value);
      if (v < 0 || v > 9) throw new GcodeError(504, 'Invalid parameter on line', 'Nose Vector : 0 à 9 (figures p. 11-8 et 11-9). [manuel p. 11-5]');
      patch.noseVector = v;
    }
    if (!x && !z && !rw && !q) throw new GcodeError(701, 'G10 error: no R-value', `G10 P${p} : donnez au moins X, Z, R (rayon de bec) ou Q (nose vector). [manuel p. 11-5 ; chap. 15, message 701]`);
    const lib = { ...this.ctx.library, rows: rows.map((row, i) => (i === p - 1 ? { ...row, ...patch } : row)) };
    this.ctx = { ...this.ctx, library: lib };
    return [{ type: 'offsetRow', row: p, patch }];
  }

  /**
   * G22 / G23 : enveloppe de travail (p. 11-5, 5-9). Limites en coordonnées machine (0 = origine machine,
   * comme G53) : X et Z = limites +, I et J = limites − (le manuel écrit « I, J » ; sur un tour on accepte aussi K
   * pour Z−). X et I en diamètre, comme le reste du programme (choix du simulateur). Sans valeur, G22 reprend les
   * limites gardées.
   */
  private g22(on: boolean, w: Word[], scale: number): Action[] {
    if (!on) {
      this.st.envelope = false;
      return [];
    }
    const home = this.ctx.home;
    const s = this.ctx.settings;
    const env = this.ctx.envelope ?? { plus: { x: s.xMaxDia, z: s.zMax }, minus: { x: s.xMinDia, z: s.zMin } };
    const plus = { ...env.plus };
    const minus = { ...env.minus };
    const x = one(w, 'X');
    const z = one(w, 'Z');
    const i = one(w, 'I');
    const jk = one(w, 'J') ?? one(w, 'K');
    if (x) plus.x = home.x + x.value * scale;
    if (z) plus.z = home.z + z.value * scale;
    if (i) minus.x = home.x + i.value * scale;
    if (jk) minus.z = home.z + jk.value * scale;
    if (plus.x < minus.x || plus.z < minus.z) throw new GcodeError(504, 'Invalid parameter on line', 'G22 : chaque limite + doit être plus grande que la limite − (X > I, Z > J). [manuel p. 11-5]');
    this.st.envelope = true;
    // L'enveloppe doit contenir la position actuelle, sinon tout mouvement serait refusé.
    const here = this.st.pos;
    if (here.x > plus.x + 1e-6 || here.x < minus.x - 1e-6 || here.z > plus.z + 1e-6 || here.z < minus.z - 1e-6) {
      this.warnings.push('G22 : la position actuelle est hors de l\'enveloppe ; le prochain mouvement doit y rentrer. [manuel p. 11-5]');
    }
    if (!x && !z && !i && !jk) return [];
    this.ctx = { ...this.ctx, envelope: { plus, minus } };
    return [{ type: 'envelope', plus, minus }];
  }

  /** M108 / M109 /1 (avance) /2 (broche) ; sans argument : les deux (choix du simulateur). M109 refusé en MDI (p. 12-9). */
  private overrides(mm: 108 | 109, w: Word[]): Action {
    if (mm === 109 && !this.ctx.program) {
      throw new GcodeError(null, 'M109 not allowed in MDI', 'M109 ne peut pas s\'utiliser en MDI. [manuel p. 12-9]');
    }
    const args = (w.find((x) => x.letter === 'M' && x.value === mm)?.slash ?? []).map(Number);
    if (args.some((a) => a !== 1 && a !== 2)) throw new GcodeError(504, 'Invalid parameter on line', `M${mm}/1 = correction d'avance, /2 = correction de broche. [manuel p. 12-9]`);
    const both = args.length === 0;
    const on = mm === 108;
    const a: Action = { type: 'overrides' };
    if (both || args.includes(1)) a.feed = on;
    if (both || args.includes(2)) a.spindle = on;
    return a;
  }

  // ---------- compensation de rayon G41 / G42 (compensation.ts) ----------

  /** G41 / G42 : arme la compensation avec le rayon et le nose vector du correcteur (p. 11-7, 4-7, 4-16). */
  private startComp(g: 41 | 42, compT: number | null) {
    if (!this.ctx.program) {
      this.warnings.push('601 Error: no compensation in MDI. G41/G42 sont sans effet en MDI ; le reste de la ligne est exécuté. [manuel chap. 15, message 601]');
      return;
    }
    const side = g === 41 ? 1 : -1;
    const cur = this.st.comp;
    if (cur) {
      if (cur.side !== side) {
        throw new GcodeError(328, 'Cutter comp error: job cancelled', `G${g} alors que G${cur.side > 0 ? 41 : 42} est actif : écrivez G40 (avec un dégagement) avant de changer de côté. [manuel p. 11-7 ; chap. 15, message 328]`);
      }
      return;
    }
    const idx = compT ?? this.st.offset;
    const row = this.ctx.library.rows[idx - 1];
    if (!row || idx === 0) {
      throw new GcodeError(328, 'Cutter comp error: job cancelled', `G${g} : aucun correcteur actif. Appelez l'outil avant (ex. T0202) : la compensation prend le rayon de bec de son correcteur. [manuel p. 11-7, 4-16]`);
    }
    const rn = row.noseRadius;
    if (rn <= 0) this.warnings.push(`G${g} : le correcteur ${idx} a un rayon de bec nul (Nose Radius) : la compensation n'a aucun effet. [manuel p. 4-16]`);
    if (row.noseVector === 0 || row.noseVector === 9) this.warnings.push(`G${g} : Nose Vector ${row.noseVector} du correcteur ${idx} = le programme décrit le centre du bec. Vérifiez la table (OD extérieur = 3 en général). [manuel p. 4-7, 11-8 et 11-9]`);
    const vec = noseVector(row.noseVector);
    const tip = { z: this.st.pos.z, r: this.st.pos.x / 2 };
    this.st.comp = { side, rn, vec, vector: row.noseVector, phase: 'start', center: centerFromTip(tip, { rn, vec }) };
  }

  /** Codes interdits pendant la compensation (chap. 15, messages 605, 606, 608). */
  private checkCompAllowed(gs: number[], ms: number[], hasAxis: boolean) {
    if (gs.some((g) => g === 28 || g === 29 || g === 30)) {
      throw new GcodeError(608, 'Ref. point move not allowed on line', 'G28, G29, G30 interdits pendant la compensation de rayon : écrivez d\'abord G40 avec un dégagement. [manuel chap. 15, message 608]');
    }
    if (gs.includes(53)) throw new GcodeError(606, 'G53 not allowed on line', 'G53 interdit pendant la compensation de rayon (G40 d\'abord). [manuel chap. 15, message 606]');
    const m = this.st.modal.motion;
    if (gs.some((g) => G_CYCLES.has(g)) || (hasAxis && (m === 32 || m === 90 || m === 92 || m === 94))) {
      throw new GcodeError(605, 'Canned cycle not allowed on line', 'Pas de cycle (G32, G70 à G76, G83 à G85, G90, G92, G94) pendant la compensation de rayon : G40 d\'abord. Pour finir un profil compensé, écrivez-le en G01/G02/G03. [manuel chap. 15, message 605]');
    }
    void ms;
  }

  /**
   * Remplace les mouvements programmés d'une ligne (pointe théorique sur le profil) par ceux du chariot quand le
   * centre du bec suit la parallèle au profil. `from` = point programmé de départ de la ligne.
   */
  private compensate(from: Pos, raw: Action[]): Action[] {
    const c = this.st.comp!;
    const moves = raw.filter((a): a is Extract<Action, { type: 'move' }> => a.type === 'move');
    if (moves.length === 0) return raw;
    if (c.phase === 'start' && moves.length > 1) {
      throw new GcodeError(328, 'Cutter comp error: job cancelled', 'Le mouvement qui démarre la compensation (le premier après G41/G42) doit être une droite G00 ou G01, pas un arc. [manuel p. 11-9 ; choix du simulateur]');
    }
    const q = [{ z: from.z, r: from.x / 2 }, ...moves.map((a) => ({ z: a.z, r: a.x / 2 }))];
    const res = offsetPath(q, c.side, c.rn, c.phase === 'start', this.peekNext());
    if (!res.started) {
      // Direction suivante inconnue : la pointe reste sur le point programmé, le démarrage se fera au mouvement suivant.
      c.center = centerFromTip(q[q.length - 1], c);
      return raw;
    }
    c.phase = 'on';
    const proto = moves[0];
    const out: Action[] = res.pts.map(({ p }) => {
      const tip = tipFromCenter(p, c);
      const pos = { x: tip.r * 2, z: tip.z };
      this.checkTravel(pos);
      return proto.rapid ? { type: 'move', rapid: true, x: pos.x, z: pos.z } : { type: 'move', rapid: false, x: pos.x, z: pos.z, feed: proto.feed };
    });
    if (res.pts.length) c.center = res.pts[res.pts.length - 1].p;
    return out;
  }

  /**
   * Lecture à l'avance : direction du début du prochain mouvement du programme, ou null s'il n'y en a pas avant
   * un G40, un cycle, un retour au point de référence, un changement d'outil, un arrêt ou un saut.
   * Les lignes sont interprétées par une copie de l'interpréteur, sans compensation.
   */
  private peekNext(): { z: number; r: number } | null {
    const prog = this.ctx.program;
    if (!prog) return null;
    const sub = new Interpreter({ ...this.ctx, program: undefined }, structuredClone({ ...this.st, comp: null }));
    let prev = { z: this.st.pos.z, r: this.st.pos.x / 2 };
    for (let j = prog.line + 1; j < prog.lines.length && j <= prog.line + LOOKAHEAD; j++) {
      const text = prog.lines[j].replace(/^\s*\//, '');
      let words: Word[];
      try {
        const parsed = parseLine(text);
        if (parsed.visibleComment !== undefined || parsed.words.length === 0) continue;
        words = parsed.words;
      } catch {
        return null;
      }
      const g2 = words.filter((x) => x.letter === 'G').map((x) => x.value);
      const m2 = words.filter((x) => x.letter === 'M').map((x) => x.value);
      if (g2.some((g) => G_STOP_LOOKAHEAD.has(g)) || m2.some((m) => [0, 1, 2, 30, 98, 99, 102].includes(m)) || has(words, 'T')) return null;
      let acts: Action[];
      try {
        acts = sub.block(text);
      } catch {
        return null;
      }
      for (const a of acts) {
        if (a.type !== 'move') continue;
        const p = { z: a.z, r: a.x / 2 };
        const d = dir(prev, p);
        if (d) return d;
        prev = p;
      }
    }
    return null;
  }

  /** G50 X/Z : la position actuelle prend les valeurs données (manuel p. 11-10 et exemple MDI p. 3-2). */
  private g50(w: Word[], scale: number): Action {
    const o = this.ctx.wcs[this.st.modal.wcs] ?? { x: 0, z: 0 };
    const off = totalOffset(this.ctx.library, this.st.offset);
    const shift = { ...this.st.shift };
    const x = one(w, 'X');
    const z = one(w, 'Z');
    const loc = this.st.local ?? { x: 0, z: 0 };
    if (x) shift.x = this.st.pos.x - o.x - loc.x - off.x - x.value * scale;
    if (z) shift.z = this.st.pos.z - o.z - loc.z - off.z - z.value * scale;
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

/**
 * GOTO n : cherche le bloc Nn vers l'avant depuis la ligne en cours, puis depuis le début (p. 10-9, paramètre 145 = 0).
 * Rend l'index de la ligne.
 */
function findBlock(prog: ProgramView, n: number): number {
  const { lines, line } = prog;
  for (let k = 1; k <= lines.length; k++) {
    const i = (line + k) % lines.length;
    if (blockNumber(lines[i]) === n) return i;
  }
  throw new GcodeError(null, `Block N${n} not found`, `GOTO ${n} : aucune ligne ne commence par N${n} dans ce programme (ou ce sous-programme). [manuel p. 10-9]`);
}

function checkG(g: number) {
  if (!Number.isInteger(g)) throw new GcodeError(502, 'Invalid G code on line', `G${g} n'existe pas. [manuel chap. 15, message 502]`);
  if (G_DONE.has(g)) return;
  if (G_LATER[g]) throw new GcodeError(null, `G${g} not simulated yet`, `G${pad(g)} existe sur la machine (manuel p. 11-1) ; il arrive en ${G_LATER[g]} du simulateur.`);
  throw new GcodeError(502, 'Invalid G code on line', `G${g} ne fait pas partie de la liste des codes G du tour. [manuel p. 11-1 ; chap. 15, message 502]`);
}

function checkM(mm: number) {
  if (M_DONE.has(mm) || (mm >= 1000 && mm <= 1015)) return;
  if (M_KNOWN.has(mm) || (mm >= 100 && mm <= 300)) {
    throw new GcodeError(null, `M${mm} not simulated`, `M${pad(mm)} existe (manuel p. 12-1) mais n'est pas simulé : il commande l'automate, des fichiers, le palpage ou une option de la machine.`);
  }
  throw new GcodeError(503, 'Invalid M function on line', `M${mm} ne fait pas partie de la liste des codes M. [manuel p. 12-1 ; chap. 15, message 503]`);
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}
