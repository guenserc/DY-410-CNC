/**
 * Cœur de la machine simulée (indépendant de l'affichage).
 * Comportements tirés du chapitre 2 du manuel opérateur (pupitre), du chapitre 1 (prise d'origine),
 * des chapitres 4 et 5 (outils et origine pièce) et des chapitres 10 à 12 (G-code, via l'interpréteur).
 *
 * Conventions internes (choix du simulateur) :
 *  - `pos` est la position du chariot, en mm, X en diamètre. La pointe de l'outil n°1 y coïncide ;
 *    la pointe de l'outil k est en pos + géométrie(k) (voir tools.ts).
 *  - Z = 0 sur la face du mandrin, Z+ vers la droite (vers la contre-pointe).
 */
import { DEFAULT_SETTINGS, jogIncrementMm, MM_PER_IN, Range, saveSettings, Settings } from './settings';
import { blankLibrary, physicalTool, PhysicalTool, presetLibrary, ToolLibrary, totalOffset } from './tools';
import { cut, holderHits, markThread, newStock, Stock } from './stock';
import { defaultSetup, defaultWcs, loadSetup, saveSetup, SetupData } from './setup';
import { Action, Context, CycleModal, defaultCycle, defaultModal, Interpreter, Modal, ProgState } from '../gcode/interpreter';
import { ProgramRunner } from '../gcode/flow';
import type { OperatorPrompt, VarValue } from '../gcode/macro';
import type { ProgramView } from '../gcode/flow';
import { GcodeError } from '../gcode/parser';
import { findProgram, subprogramText } from './programs';
import { dryRun, formatDuration, LineError, searchLine as searchLineOf } from '../gcode/dryrun';

export type Axis = 'X' | 'Z';
export type Dir = 1 | -1;
/**
 * Écrans de la commande. 'tools' = table d'outils (géométrie ou usure), 'partZero' = origine pièce,
 * 'load' = F2 Load Job, 'edit' = F6 Edit, 'graph' = F8 Graph, 'run' = F4 Run (phase 3).
 */
export type Screen =
  | 'home' | 'main' | 'setup' | 'shutdown' | 'off' | 'tools' | 'partZero' | 'mdi' | 'load' | 'edit' | 'graph' | 'run'
  /** Setup ► F4 Feed (Power Feed, manuel p. 6-5), F7 Utility (chap. 7) et son F9 Logs (p. 7-3). */
  | 'powerFeed' | 'utility' | 'logs';
export type MsgKind = 'info' | 'warn' | 'error' | 'help';

/** Message ou saisie en attente de l'opérateur (INPUT p. 10-10 ; M200, M201, M224, M225 p. 12-14). */
export interface OperatorDialog {
  kind: OperatorPrompt['kind'];
  text: string;
  /** Variable qui reçoit la réponse (INPUT, M224). */
  varNo?: number;
  /** Réponse tapée par l'opérateur (une expression, p. 10-10). */
  value: string;
  /** M225 : secondes restantes, null = jusqu'à CYCLE START. */
  remaining: number | null;
  /** Dernière erreur de saisie. */
  error?: string;
}

/** Ligne du journal (Utility ► F9 Logs, p. 7-3). */
export interface LogEntry {
  /** Heure, en millisecondes (Date.now()). */
  t: number;
  kind: MsgKind;
  text: string;
}

export interface Message {
  id: number;
  text: string;
  kind: MsgKind;
}

export interface Pos {
  /** Diamètre (mm), compté depuis l'axe de broche. */
  x: number;
  /** Position Z (mm), comptée depuis la face du mandrin. */
  z: number;
}

/** Un élément de la file d'exécution : mouvement, temporisation ou action (broche, outil…). */
export interface Move {
  kind: 'jog' | 'home' | 'rapid' | 'feed' | 'dwell' | 'action';
  /** Cible du chariot ; un axe absent ne bouge pas. */
  x?: number;
  z?: number;
  /** Vitesse fixe, mm/min (jog, prise d'origine, rapide). */
  rate?: number;
  /** Avance programmée (G1/G2/G3) : par tour (G99) ou par minute (G98), en mm. */
  feed?: { perRev: boolean; value: number };
  /** Temps restant d'une temporisation G4, s. */
  seconds?: number;
  /** Action à exécuter quand elle arrive en tête de file. */
  run?: () => void;
  /** Incrément de manivelle (autorisé à couper même si la manivelle « tourne vite »). */
  mpg?: boolean;
  /**
   * Filetage (G32, G76, G92) ou taraudage (G84) : l'axe suit la broche. La correction d'avance et FEED HOLD
   * n'agissent pas (manuel p. 2-2 et 2-3, « CAUTION »).
   */
  sync?: boolean;
}

/** Point de la trajectoire tracée dans la vue (position réelle de la pointe d'outil). */
export interface TracePoint {
  x: number;
  z: number;
  /** 'r' rapide, 'f' travail, 's' début d'un nouveau tracé. */
  k: 'r' | 'f' | 's';
}

export type JogMult = 1 | 10 | 100;

/** Colonnes de la table d'outils (manuel p. 4-1 à 4-3). */
export type LibCol = 'loc' | 'orient' | 'type' | 'appr' | 'x' | 'z' | 'r' | 'vec' | 'spin' | 'max' | 'cool' | 'desc';

/** Session d'édition de la table d'outils ou de l'écran d'usure (brouillon jusqu'à F10 Save). */
export interface LibEdit {
  mode: 'geometry' | 'wear';
  draft: ToolLibrary;
  row: number;
  col: LibCol;
  /** Entry Mode : absolu ou incrémental (touche F4, manuel p. 4-2). */
  incremental: boolean;
  /** Sous-menu : F2 Measure Tool, saisie du diamètre de mesure (F1 X Diam) ou de la référence Z (F1 Z Ref). */
  sub: null | 'measure' | 'xdiam' | 'zref';
  input: string;
  dirty: boolean;
  /** Premier ESC avec des modifications non enregistrées : on prévient, le second abandonne. */
  escArmed: boolean;
  returnTo: Screen;
}

/** Écran « Part Zero » (manuel p. 5-1 à 5-5). */
export interface PartZeroEdit {
  axis: 'Z' | 'X';
  position: string;
  tool: string;
  setAll: boolean;
  field: 'position' | 'tool';
  /**
   * F9 WCS Table (menu WCS Configuration, p. 5-6 à 5-9) : false = écran Part Zero ; sinon la page affichée :
   * F1 points de retour, F2 origines des repères, F3 enveloppe de travail.
   */
  table: false | 'returns' | 'origins' | 'envelope';
  /** Valeurs tapées dans les pages F1 et F3, pas encore enregistrées (F10 Save). Clé = cellule. */
  draft?: Record<string, string>;
}

/**
 * Programme chargé (« job ») et son exécution (manuel p. 2-2 « Cycle Start », chap. 6 « Running a Job »).
 *
 * Déroulement : CYCLE START une première fois = la commande vérifie tout le programme (status 'armed') ;
 * CYCLE START une seconde fois = exécution (status 'running'). Les lignes sont interprétées une par une,
 * au fur et à mesure, quand la file de mouvements est vide.
 */
export interface JobState {
  /** Nom du fichier chargé (F2 Load Job), null = aucun programme. */
  name: string | null;
  lines: string[];
  /** idle = à l'arrêt ; armed = vérifié, attend CYCLE START ; running = en cours. */
  status: 'idle' | 'armed' | 'running';
  /** Prochaine ligne à interpréter (index 0 = première ligne). */
  next: number;
  /** Ligne en cours d'exécution, pour l'affichage (-1 = aucune). */
  current: number;
  /** Bloc à bloc : une ligne a été exécutée depuis le dernier CYCLE START. */
  stepped: boolean;
  /** Bloc à bloc : attend CYCLE START pour la ligne suivante. */
  blockWait: boolean;
  /** Ligne où le job a été interrompu (CYCLE CANCEL, TOOL CHECK, arrêt d'urgence), pour F1 Resume Job. */
  resumeLine: number | null;
  /** F4 /Skips : lignes commençant par « / » ignorées (manuel chap. 6, Run menu). */
  skips: boolean;
  /** F6 Optional Stops : M01 arrête le programme comme M00 (défaut : non, manuel p. 12-3). */
  optionalStops: boolean;
  /** F9 Rapid Override : le bouton d'avance agit aussi sur les rapides G0 (manuel chap. 6, F9). */
  rapidOverride: boolean;
  /** Search : refaire le dernier changement d'outil avant de repartir (F1 Tool Change, manuel chap. 6). */
  doLastToolChange: boolean;
  /** Sous-écran du menu Run : reprise (F1) ou recherche (F2). */
  sub: null | 'resume' | 'search';
  /** Texte tapé dans « Search line ». */
  searchInput: string;
  /** Dernière erreur de programme trouvée (affichée dans l'éditeur et le graphique). */
  error: { line: number; text: string } | null;
  /**
   * F10 RTG On/Off du menu Run (manuel p. 6-5) : graphique pendant l'exécution (« Run-Time Graphics », p. 6-2).
   * Défaut : éteint (paramètre 150, bit 0, p. 14-27).
   */
  rtg: boolean;
  /** Pendant le job : graphique (true) ou lignes de G-code (F8 G-Code / F8 Graph, p. 6-1 et 6-2). */
  rtgShown: boolean;
  /** F9 Trail On/Off : trace de l'outil (p. 6-2). */
  rtgTrail: boolean;
  /** F7 Clear : la trace repart de ce point (index dans `trace`). */
  rtgFrom: number;
}

/** Écran Power Feed (manuel p. 6-5) : axe, valeur et avance tapées. */
export interface PowerFeedState {
  axis: Axis;
  value: string;
  feed: string;
}

/** Écran F2 Load Job (manuel p. 3-2) : fichier sélectionné, tri, confirmation de suppression. */
export interface LoadState {
  selected: string | null;
  sort: 'alpha' | 'date';
  /** Nom du fichier dont la suppression attend une confirmation (second appui sur F4). */
  confirmDelete: string | null;
}

/** Éditeur F6 Edit (manuel p. 3-3). Brouillon jusqu'à F10 Save. */
export interface EditState {
  name: string;
  text: string;
  dirty: boolean;
  /** Premier ESC avec des modifications non enregistrées : on prévient, le second abandonne. */
  escArmed: boolean;
  /** Erreur trouvée par F1 Check (ligne 0 = première). */
  error: { line: number; text: string } | null;
  returnTo: Screen;
}

/** Écran F8 Graph (manuel p. 3-4 et 3-5). */
export interface GraphState {
  name: string;
  lines: string[];
  /** Première ligne exécutée (Search/Resume) : ce qui précède est tracé en pointillé (manuel chap. 6, F8). */
  startLine: number;
  /** Agrandissement (1 = tout voir) et centre de la vue, mm (Z, rayon). */
  zoom: number;
  center: { z: number; r: number } | null;
  /** Compteur incrémenté par F5 Redraw : relance le tracé progressif. */
  redraw: number;
  returnTo: Screen;
}

export interface MdiState {
  input: string;
  history: { text: string; ok: boolean }[];
}

export interface MachineState {
  screen: Screen;
  estop: boolean;
  homed: boolean;
  pos: Pos;
  /** Position au moment de la mise sous tension (référence du DRO avant prise d'origine). */
  powerOnPos: Pos;
  droMachine: boolean;
  showDtg: boolean;
  jog: {
    incremental: boolean;
    mult: JogMult;
    fast: boolean;
    mpg: boolean;
    mpgAxis: Axis | null;
    keyboardPanel: boolean;
  };
  /** Jog continu en cours (touche maintenue). */
  held: { axis: Axis; dir: Dir } | null;
  moves: Move[];
  feedHold: boolean;
  /** Arrêt programmé (M00) : attend CYCLE START. */
  programStop: boolean;
  singleBlock: boolean;
  feedOverride: number;
  spindle: {
    auto: boolean;
    dir: 'cw' | 'ccw';
    running: boolean;
    /** Broche en pause (mode auto, touche O). */
    paused: boolean;
    /** Mode manuel : consigne en % de la vitesse maxi de la gamme (100 % = moitié du maxi). */
    manualPct: number;
    /** Mode auto : correction en % de la vitesse programmée. */
    autoOverride: number;
    /** Vitesse programmée (mot S) : tr/min en G97, vitesse de coupe en G96. */
    commandedS: number;
    range: Range;
    /** Vitesse réelle (rampe d'accélération), tr/min. */
    actualRpm: number;
    /** Angle de rotation pour l'animation, degrés. */
    angle: number;
  };
  coolant: { auto: boolean; flood: boolean; mist: boolean };
  doorOpen: boolean;
  /** Table d'outils enregistrée (F10 Save). */
  library: ToolLibrary;
  /** Origines pièce G54..G59, en coordonnées du chariot (pointe de l'outil de référence). */
  wcs: Pos[];
  activeWcs: number;
  /** Décalage posé par G50 X/Z. */
  shift: Pos;
  /** Décalage local G52 (mm, X en diamètre), commun à tous les repères (manuel p. 11-10). */
  local: Pos;
  /** Points de retour 1 à 4, coordonnées machine, X en rayon (manuel p. 5-6). */
  returns: Pos[];
  /** Enveloppe de travail G22, coordonnées machine, X en rayon (manuel p. 5-9). */
  envelope: { plus: Pos; minus: Pos };
  /** M108 / M109 : corrections d'avance et de broche actives (manuel p. 12-9). */
  overrides: { feed: boolean; spindle: boolean };
  /** M26 : décalage de l'origine machine depuis la prise d'origine (manuel p. 12-4). Remis à zéro à la prise d'origine. */
  homeShift: Pos;
  /** Moteurs sans puissance : Power Feed ► F3 Free XZ ou M93 (manuel p. 6-5, 12-6). */
  freeAxes: { x: boolean; z: boolean };
  /** Message ou saisie en attente (INPUT, M200, M201, M224, M225). */
  dialog: OperatorDialog | null;
  /** Journal de tous les messages, pour Utility ► F9 Logs (manuel p. 7-3). */
  log: LogEntry[];
  /** Écran Power Feed (p. 6-5). */
  pf: PowerFeedState;
  /** Écran Logs : F1 Errors (liste) ou F2 Stats (comptes) (p. 7-3). */
  logView: 'errors' | 'stats';
  /** Outil en place (poste de tourelle) et correcteur actif. */
  toolNum: number;
  offsetNum: number;
  /** Codes modaux en cours (MDI, puis programmes en phase 3). */
  modal: Modal;
  stock: Stock;
  trace: TracePoint[];
  lib: LibEdit | null;
  pz: PartZeroEdit;
  mdi: MdiState;
  job: JobState;
  load: LoadState;
  edit: EditState | null;
  graph: GraphState | null;
  messages: Message[];
  prompt: string;
  /** Fenêtre d'information temporaire (Alt+V, etc.). */
  popup: string | null;
  /** Dernier choc détecté (pour l'affichage). */
  crash: boolean;
}

const LIMIT_EPS = 1e-6;
/** Au-delà de cette vitesse (mm/min), couper au jog est refusé : il faut passer en lent (choix du simulateur). */
const MAX_CUT_RATE = 1000;
/** Nombre maximal de points de trajectoire gardés pour la vue. */
const MAX_TRACE = 20000;

let msgId = 1;
/** Taille du journal Utility ► F9 Logs. */
const LOG_SIZE = 1000;
/** Clé d'enregistrement des variables #150-#159 (le manuel les garde dans cnct.job.xml, p. 10-5). */
const VARS_KEY = 'dy410.vars150.v1';
/** Clé du dernier programme chargé, rechargé à l'ouverture suivante. */
export const LAST_JOB_KEY = 'dy410.lastJob';

/** Découpe un texte en lignes (fins de ligne Windows ou Unix). */
export function splitLines(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  // Pas de ligne vide « fantôme » après le dernier retour à la ligne.
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

export function initialState(settings: Settings = DEFAULT_SETTINGS, setup: SetupData = defaultSetup(settings)): MachineState {
  const start: Pos = { x: Math.min(140, settings.xMaxDia - 40), z: Math.min(250, settings.zMax - 60) };
  return {
    screen: 'home',
    estop: false,
    homed: false,
    pos: { ...start },
    powerOnPos: { ...start },
    droMachine: false,
    showDtg: false,
    jog: { incremental: false, mult: 10, fast: false, mpg: false, mpgAxis: 'X', keyboardPanel: false },
    held: null,
    moves: [],
    feedHold: false,
    programStop: false,
    singleBlock: false,
    feedOverride: 100,
    spindle: {
      auto: true,
      dir: 'cw',
      running: false,
      paused: false,
      manualPct: 50,
      autoOverride: 100,
      commandedS: 0,
      range: 'M',
      actualRpm: 0,
      angle: 0,
    },
    coolant: { auto: true, flood: false, mist: false },
    doorOpen: false,
    library: setup.library,
    wcs: setup.wcs,
    activeWcs: setup.activeWcs,
    shift: { x: 0, z: 0 },
    local: { x: 0, z: 0 },
    returns: setup.returns,
    envelope: setup.envelope,
    overrides: { feed: true, spindle: true },
    homeShift: { x: 0, z: 0 },
    freeAxes: { x: false, z: false },
    dialog: null,
    log: [],
    pf: { axis: 'Z', value: '0', feed: settings.units === 'in' ? '10' : '200' },
    logView: 'errors',
    toolNum: setup.toolNum,
    offsetNum: setup.offsetNum,
    modal: defaultModal(settings.units),
    stock: newStock(settings.stockDia, settings.stockStickout),
    trace: [],
    lib: null,
    pz: { axis: 'Z', position: '0', tool: String(setup.offsetNum), setAll: false, field: 'position', table: false },
    mdi: { input: '', history: [] },
    job: emptyJob(),
    load: { selected: null, sort: 'alpha', confirmDelete: null },
    edit: null,
    graph: null,
    messages: [],
    prompt: 'Press CYCLE START to home machine',
    popup: null,
    crash: false,
  };
}

/** Aucun programme chargé, options du menu Run à leur valeur par défaut. */
export function emptyJob(): JobState {
  return {
    name: null,
    lines: [],
    status: 'idle',
    next: 0,
    current: -1,
    stepped: false,
    blockWait: false,
    resumeLine: null,
    skips: true,
    optionalStops: false,
    rapidOverride: false,
    doLastToolChange: true,
    sub: null,
    searchInput: '',
    error: null,
    rtg: false,
    rtgShown: true,
    rtgTrail: true,
    rtgFrom: 0,
  };
}

/** Texte d'erreur « Line 12: 505 Invalid value on line ». */
export function lineErrorText(e: LineError): string {
  return `Line ${e.line + 1}: ${`${e.error.code ?? ''} ${e.error.message}`.trim()}`;
}

export type Listener = () => void;

export class Machine {
  state: MachineState;
  settings: Settings;
  private listeners = new Set<Listener>();
  private version = 0;
  /** Stockage des réglages, outils, origines et programmes. undefined en test = rien n'est écrit. */
  readonly storage: Storage | undefined;
  /** Demande d'import de fichier (bouton F2 USB/LAN) : branchée par l'écran Load Job, qui ouvre le sélecteur. */
  onImportRequest?: () => void;
  /** État de l'interpréteur pendant un job (modes, outil, position de fin de la dernière ligne). */
  private jobProg: ProgState | null = null;
  /** Lecteur du programme en cours : ordre des lignes, sous-programmes M98/M99 (flow.ts). */
  private runner: ProgramRunner | null = null;
  /** Ligne du programme principal en cours (l'appel M98 pendant un sous-programme), pour F1 Resume. */
  private mainLine = -1;
  /** Valeurs modales des cycles en MDI (G71 U R, G74 R…), gardées d'une ligne à l'autre. */
  private mdiCycle: CycleModal | undefined;
  /** En MDI, gardés d'une ligne à l'autre : point intermédiaire G28/G30 (pour G29), G22 actif, M29. */
  private mdiExtra: Pick<ProgState, 'mid' | 'envelope' | 'tapLeft' | 'vars'> = {};
  /**
   * Variables gardées entre les jobs (p. 10-5, 10-8) : #150-#159 (enregistrées, comme le fichier cnct.job.xml),
   * #29000-#31999 et les textes #300-#399 (jusqu'à la fermeture de l'appli).
   */
  private globalVars: { num: Record<number, number>; str: Record<number, string> } = { num: {}, str: {} };
  /** Vue du programme de la dernière ligne lue : pour écrire la réponse d'un INPUT dans #1-#33 d'une macro. */
  private lastView: ProgramView | undefined;

  constructor(settings: Settings = DEFAULT_SETTINGS, storage: Storage | undefined = globalThis.localStorage) {
    this.settings = settings;
    this.storage = storage;
    this.state = initialState(settings, loadSetup(settings, storage));
    // Variables #150-#159 gardées d'une séance à l'autre (p. 10-5).
    try {
      const saved = JSON.parse(storage?.getItem(VARS_KEY) ?? '{}') as Record<string, unknown>;
      for (const [k, v] of Object.entries(saved)) if (typeof v === 'number') this.globalVars.num[Number(k)] = v;
    } catch {
      // valeurs illisibles : on repart de zéro
    }
    // Dernier programme chargé, comme la commande qui garde son job courant d'une séance à l'autre.
    try {
      const last = storage?.getItem(LAST_JOB_KEY);
      const prog = last ? findProgram(last, storage) : undefined;
      if (prog) this.state = { ...this.state, job: { ...this.state.job, name: prog.name, lines: splitLines(prog.text) } };
    } catch {
      /* stockage indisponible */
    }
    this.msg('Simulateur pédagogique : appuyez sur CYCLE START pour la prise d\'origine. [manuel p. 1-4, « Machine Home »]', 'help');
  }

  // ---------- abonnement (React useSyncExternalStore) ----------
  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    this.listeners.forEach((l) => l());
  }
  /** Modifie l'état et prévient l'affichage. Public pour les écrans (screens/*.ts). */
  update(patch: Partial<MachineState>) {
    this.state = { ...this.state, ...patch };
    this.emit();
  }
  private set(patch: Partial<MachineState>) {
    this.update(patch);
  }

  setSettings(s: Settings) {
    const old = this.settings;
    this.settings = s;
    const patch: Partial<MachineState> = { stock: newStock(s.stockDia, s.stockStickout), trace: [] };
    // Le brut a changé de longueur : l'ancienne origine pièce n'a plus de sens.
    if (old.stockStickout !== s.stockStickout) patch.wcs = defaultWcs(s);
    if (old.toolStations !== s.toolStations) {
      const setup = loadSetup(s, this.storage);
      patch.library = setup.library;
      patch.toolNum = Math.min(this.state.toolNum, s.toolStations);
    }
    this.state = { ...this.state, ...patch };
    this.saveSetup();
    this.emit();
  }

  /** Enregistre la table d'outils, les origines et l'outil en place (manuel p. 5-8). */
  saveSetup() {
    const s = this.state;
    saveSetup({ library: s.library, wcs: s.wcs, activeWcs: s.activeWcs, toolNum: s.toolNum, offsetNum: s.offsetNum, returns: s.returns, envelope: s.envelope }, this.storage);
  }

  // ---------- messages ----------
  msg(text: string, kind: MsgKind = 'info') {
    const messages = [...this.state.messages, { id: msgId++, text, kind }].slice(-30);
    // Le journal garde les 1000 derniers messages, avec l'heure (Utility ► F9 Logs, p. 7-3).
    const log = [...this.state.log, { t: Date.now(), kind, text }].slice(-LOG_SIZE);
    this.set({ messages, log });
  }
  clearPopup() {
    this.set({ popup: null });
  }

  // ---------- états dérivés ----------
  get busy(): boolean {
    return this.state.moves.some((m) => m.kind !== 'jog');
  }
  /** Un programme est en cours (même arrêté sur M00, feed hold ou bloc à bloc). */
  get jobRunning(): boolean {
    return this.state.job.status === 'running';
  }
  get isMoving(): boolean {
    return this.state.moves.length > 0 || this.state.held !== null;
  }
  get jogIncrement(): number {
    return jogIncrementMm(this.settings.units, this.state.jog.mult);
  }

  /** Outil physiquement en place sur la tourelle (null = poste vide). */
  activeTool(): PhysicalTool | null {
    return physicalTool(this.state.toolNum, this.settings.toolStations);
  }
  /** Position réelle de la pointe de l'outil en place, pour une position du chariot. */
  tipPos(pos: Pos = this.state.pos): Pos {
    const g = this.activeTool()?.g ?? { x: 0, z: 0 };
    return { x: pos.x + g.x, z: pos.z + g.z };
  }
  /** Correcteur actif (géométrie + usure) du mot T (Tttoo, oo = correcteur, manuel p. 10-2). */
  activeOffset(): Pos {
    return totalOffset(this.state.library, this.state.offsetNum);
  }
  /** Position du chariot pour laquelle le DRO affiche X0 Z0 avec l'outil et le repère actifs. */
  zeroSlide(): Pos {
    const s = this.state;
    const w = s.wcs[s.activeWcs];
    const o = this.activeOffset();
    return { x: w.x + s.shift.x + s.local.x + o.x, z: w.z + s.shift.z + s.local.z + o.z };
  }
  /** Origine machine en coordonnées du chariot (0 des positions G53, des points de retour et de G22). */
  machineHome(): Pos {
    // M26 peut déplacer l'origine machine d'un axe (p. 12-4) ; la prise d'origine la remet en place.
    const d = this.state?.homeShift ?? { x: 0, z: 0 };
    return { x: this.settings.xMaxDia + d.x, z: this.settings.zMax + d.z };
  }
  /** Coordonnées machine (X en rayon, comme l'écran WCS p. 5-6) → coordonnées du chariot (X en diamètre). */
  fromMachine(p: Pos): Pos {
    const h = this.machineHome();
    return { x: h.x + 2 * p.x, z: h.z + p.z };
  }
  /** Libellé du mot T actif, ex. T0101. */
  toolLabel(): string {
    const p = (n: number) => String(n).padStart(2, '0');
    return `T${p(this.state.toolNum)}${p(this.state.offsetNum)}`;
  }

  /** Vitesse broche affichée (consigne), tr/min. */
  spindleTarget(): number {
    const sp = this.state.spindle;
    const r = this.settings.spindleRanges[sp.range];
    if (sp.auto) {
      if (sp.commandedS <= 0) return 0;
      let rpm = sp.commandedS;
      if (this.state.modal.css) {
        // G96 : vitesse de coupe constante, S en m/min (ou pieds/min en G20) ; manuel p. 11-27.
        const d = Math.abs(this.droPos().x); // diamètre de la pointe dans le repère pièce, mm
        const dUnit = this.state.modal.units === 'in' ? d / MM_PER_IN : d;
        const k = this.state.modal.units === 'in' ? 12 : 1000;
        rpm = dUnit > 1e-3 ? (sp.commandedS * k) / (Math.PI * dUnit) : Infinity;
        if (this.state.modal.maxRpm > 0) rpm = Math.min(rpm, this.state.modal.maxRpm);
      }
      // M109/2 : correction de broche bloquée à 100 % (manuel p. 12-9).
      const ov = this.state.overrides.spindle ? sp.autoOverride : 100;
      return clamp((rpm * ov) / 100, r.min, r.max);
    }
    return clamp((sp.manualPct / 100) * r.max, r.min, r.max);
  }
  spindleTurning(): boolean {
    const sp = this.state.spindle;
    return sp.running && !sp.paused && !this.state.estop && this.spindleTarget() > 0;
  }
  /** Voyants +, 100 %, − de la broche. */
  spindleLeds(): { plus: boolean; hundred: boolean; minus: boolean } {
    const sp = this.state.spindle;
    const v = sp.auto ? sp.autoOverride : sp.manualPct * 2;
    return { plus: v > 100, hundred: v === 100, minus: v < 100 };
  }

  /** Position affichée par le DRO, en mm (X en diamètre). */
  droPos(): Pos {
    const { pos, homed, droMachine, powerOnPos } = this.state;
    if (!homed) return { x: pos.x - powerOnPos.x, z: pos.z - powerOnPos.z };
    if (droMachine) {
      const h = this.machineHome();
      return { x: pos.x - h.x, z: pos.z - h.z };
    }
    const zero = this.zeroSlide();
    return { x: pos.x - zero.x, z: pos.z - zero.z };
  }
  /** Distance restante du mouvement en cours, mm. */
  distanceToGo(): Pos {
    const m = this.state.moves.find((mv) => mv.x !== undefined || mv.z !== undefined);
    const d = { x: 0, z: 0 };
    if (!m) return d;
    if (m.x !== undefined) d.x = m.x - this.state.pos.x;
    if (m.z !== undefined) d.z = m.z - this.state.pos.z;
    return d;
  }

  // ---------- pupitre : axes ----------
  toggleIncr() {
    this.set({ jog: { ...this.state.jog, incremental: !this.state.jog.incremental } });
  }
  setMult(mult: JogMult) {
    this.set({ jog: { ...this.state.jog, mult } });
  }
  stepMult(delta: 1 | -1) {
    const order: JogMult[] = [1, 10, 100];
    const i = clamp(order.indexOf(this.state.jog.mult) + delta, 0, 2);
    this.setMult(order[i]);
  }
  toggleFast() {
    this.set({ jog: { ...this.state.jog, fast: !this.state.jog.fast } });
  }
  toggleMpg() {
    const mpg = !this.state.jog.mpg;
    this.set({ jog: { ...this.state.jog, mpg } });
    this.msg(mpg ? 'MPG on' : 'MPG off');
  }
  setMpgAxis(axis: Axis | null) {
    this.set({ jog: { ...this.state.jog, mpgAxis: axis } });
  }
  toggleKeyboardPanel() {
    this.set({ jog: { ...this.state.jog, keyboardPanel: !this.state.jog.keyboardPanel } });
  }

  private canJog(): boolean {
    if (this.state.screen === 'off') return false;
    if (this.state.estop) {
      this.msg('406 Emergency Stop', 'error');
      return false;
    }
    if (this.busy) {
      this.msg('Jog impossible pendant un mouvement automatique. [manuel p. 2-1, note des touches de jog]', 'help');
      return false;
    }
    if (this.jobRunning) {
      this.msg('Programme en cours : CYCLE CANCEL (ou TOOL CHECK) avant de jogger. [manuel chap. 6, « Canceling a Job in Progress » ; blocage = choix du simulateur]', 'help');
      return false;
    }
    return true;
  }

  private jogRate(): number {
    const base = this.state.jog.fast ? this.settings.jogFast : this.settings.jogSlow;
    return (base * this.state.feedOverride) / 100;
  }

  /** Appui sur une touche de jog (X+, X−, Z+, Z−). */
  jogPress(axis: Axis, dir: Dir) {
    if (!this.canJog()) return;
    if (this.axisFree(axis)) return;
    if (this.state.crash) this.set({ crash: false });
    if (this.state.feedOverride === 0) this.msg('Correction d\'avance à 0 % : l\'axe ne bouge pas. [manuel p. 2-2, « Feedrate Override » ; jog proportionnel = choix du simulateur]', 'help');
    if (this.state.jog.incremental) {
      const from = this.pendingTarget(axis);
      this.queueMove({ kind: 'jog', [axis === 'X' ? 'x' : 'z']: from + dir * this.jogIncrement, rate: this.jogRate() });
    } else {
      this.set({ held: { axis, dir } });
      this.msg('339 Jogging...');
    }
  }
  /** Relâchement d'une touche de jog. */
  jogRelease(axis: Axis, dir: Dir) {
    const h = this.state.held;
    if (h && h.axis === axis && h.dir === dir) this.set({ held: null });
  }

  /** Un cran de manivelle MPG (sens +1 ou −1). */
  mpgClick(dir: Dir) {
    const { mpg, mpgAxis } = this.state.jog;
    if (!mpg || !mpgAxis) return;
    if (!this.canJog()) return;
    if (this.axisFree(mpgAxis)) return;
    if (this.state.crash) this.set({ crash: false });
    const from = this.pendingTarget(mpgAxis);
    this.queueMove({ kind: 'jog', [mpgAxis === 'X' ? 'x' : 'z']: from + dir * this.jogIncrement, rate: this.settings.jogFast, mpg: true });
  }

  /** Cible du dernier mouvement en file sur cet axe (ou position actuelle). */
  private pendingTarget(axis: Axis): number {
    const key = axis === 'X' ? 'x' : 'z';
    const last = [...this.state.moves].reverse().find((m) => m[key] !== undefined);
    return last ? (last[key] as number) : this.state.pos[key];
  }
  /** Position du chariot à la fin de tout ce qui est en file. */
  private pendingPos(): Pos {
    return { x: this.pendingTarget('X'), z: this.pendingTarget('Z') };
  }
  private queueMove(m: Move) {
    this.set({ moves: [...this.state.moves, m] });
  }

  // ---------- pupitre : cycle ----------
  cycleStart() {
    const s = this.state;
    if (s.screen === 'off') return;
    if (s.estop) {
      this.msg('406 Emergency Stop', 'error');
      return;
    }
    if (this.settings.doorInterlock && s.doorOpen) {
      this.msg('Porte du carter ouverte : fermez-la avant CYCLE START. [réglage du simulateur : comportement réel inconnu]', 'warn');
      return;
    }
    if (s.programStop && s.dialog) {
      this.submitDialog();
      return;
    }
    if (s.programStop) {
      this.set({ programStop: false, prompt: '' });
      return;
    }
    if (s.feedHold) {
      this.set({ feedHold: false });
      this.msg('Feed hold off');
      return;
    }
    if (this.busy) return;
    if (s.job.status === 'running') {
      // Bloc à bloc : CYCLE START exécute la ligne suivante (manuel p. 2-2, « Single Block »).
      if (s.job.blockWait) this.set({ job: { ...s.job, blockWait: false, stepped: false }, prompt: '' });
      return;
    }
    if (s.screen === 'home' || (s.screen === 'main' && !s.homed)) {
      this.startHoming();
      return;
    }
    if (s.screen === 'mdi') {
      this.mdiRun();
      return;
    }
    if (s.screen === 'run' && s.job.sub) {
      this.runSubStart();
      return;
    }
    if (s.screen === 'main' || s.screen === 'run') {
      if (!s.homed) {
        this.msg('Machine not homed', 'error');
        return;
      }
      if (!s.job.name) {
        this.msg('No job loaded', 'warn');
        this.msg('Chargez d\'abord un programme : F2 Load Job, choisissez un fichier, F10 Accept. En attendant, F3 MDI exécute une ligne à la fois. [manuel p. 3-2]', 'help');
        return;
      }
      if (s.job.status === 'armed') this.startJob(0);
      else this.armJob();
      return;
    }
    this.msg('CYCLE START lance le programme depuis l\'écran principal : revenez-y avec ESC. [manuel chap. 6, « Running a Job »]', 'help');
  }

  private startHoming() {
    const st = this.settings;
    if (this.state.freeAxes.x || this.state.freeAxes.z) {
      this.msg('Moteurs sans puissance : Setup ► F4 Feed ► F4 Power XZ avant la prise d\'origine. [manuel p. 6-5]', 'warn');
      return;
    }
    this.set({
      homeShift: { x: 0, z: 0 },
      screen: 'main',
      held: null,
      moves: [
        { kind: 'home', x: st.xMaxDia, rate: st.homingRate },
        { kind: 'home', z: st.zMax, rate: st.homingRate },
      ],
      prompt: '',
    });
    this.msg('Homing X to plus limit (cnct.hom)...');
  }

  feedHoldPress() {
    if (this.state.screen === 'off') return;
    if (this.state.feedHold) {
      this.msg('Appuyez sur CYCLE START pour lever le feed hold. [manuel p. 1-2, « Status window » ; p. 2-2, « Feed Hold »]', 'help');
      return;
    }
    this.set({ feedHold: true });
    this.msg('Feed hold on');
  }

  cycleCancel() {
    const s = this.state;
    const wasBusy = this.busy || s.moves.length > 0 || s.job.status === 'running';
    if (s.job.status !== 'idle') this.abortJob(s.job.status === 'running');
    this.set({
      moves: [],
      held: null,
      feedHold: false,
      programStop: false,
      spindle: s.spindle.auto ? { ...s.spindle, running: false, paused: false } : s.spindle,
      coolant: s.coolant.auto ? { ...s.coolant, flood: false, mist: false } : s.coolant,
      prompt: s.homed ? '' : 'Press CYCLE START to home machine',
    });
    if (wasBusy) this.msg('338 Job Cancelled', 'warn');
  }

  toggleSingleBlock() {
    this.set({ singleBlock: !this.state.singleBlock });
  }

  toolCheck() {
    const s = this.state;
    if (s.estop || s.screen === 'off') return;
    if (s.job.status === 'running') {
      // Pendant un job : arrêt du mouvement, broche coupée, M annulés, menu Run (manuel chap. 6, « TOOL CHECK »).
      this.abortJob(true);
      this.set({
        moves: [],
        held: null,
        feedHold: false,
        programStop: false,
        spindle: { ...this.state.spindle, running: false, paused: false },
        coolant: { ...this.state.coolant, flood: false, mist: false },
        screen: 'run',
        prompt: '',
      });
      this.msg('Tool check: job stopped', 'warn');
      this.msg('Dégagez l\'outil si besoin (jog), puis TOOL CHECK à nouveau pour aller en position G28. Ensuite F1 Resume Job pour reprendre. [manuel p. 2-3 et chap. 6]', 'help');
      return;
    }
    if (!s.homed) {
      this.msg('TOOL CHECK : faites d\'abord la prise d\'origine (le point G28 est défini par rapport à l\'origine machine). [manuel p. 2-3, « Tool Check »]', 'help');
      return;
    }
    if (this.busy) return;
    const st = this.settings;
    // Retour au point G28 = point de retour n° 1 (manuel p. 5-6 et 11-5) : X d'abord pour dégager l'outil, puis Z.
    const g28 = this.fromMachine(s.returns[0]);
    this.set({
      held: null,
      crash: false,
      moves: [
        { kind: 'rapid', x: g28.x, rate: st.rapidRate },
        { kind: 'rapid', z: g28.z, rate: st.rapidRate },
      ],
    });
    this.msg('Tool check: moving to G28 position');
  }

  setFeedOverride(v: number) {
    const feedOverride = Math.round(clamp(v, 0, 200));
    if (feedOverride !== this.state.feedOverride) this.set({ feedOverride });
  }

  emergencyStop() {
    const s = this.state;
    if (s.estop) {
      this.set({ estop: false, crash: false });
      this.msg('335 Emergency Stop Released');
      return;
    }
    if (s.job.status !== 'idle') this.abortJob(s.job.status === 'running');
    this.set({
      estop: true,
      moves: [],
      held: null,
      feedHold: false,
      programStop: false,
      spindle: { ...s.spindle, running: false, paused: false },
      coolant: { ...s.coolant, flood: false, mist: false },
    });
    this.msg('406 Emergency Stop', 'error');
  }

  // ---------- pupitre : broche ----------
  spindleAutoMan() {
    const sp = this.state.spindle;
    if (sp.running && !sp.paused) {
      this.msg('Arrêtez la broche avant de changer de mode AUTO/MAN. [précaution du simulateur, non décrite au manuel p. 2-4]', 'help');
      return;
    }
    this.set({ spindle: { ...sp, auto: !sp.auto, running: false, paused: false } });
    this.msg(sp.auto ? 'Spindle manual mode' : 'Spindle auto mode');
  }
  spindlePlus() {
    const sp = this.state.spindle;
    if (sp.auto) this.set({ spindle: { ...sp, autoOverride: Math.min(200, sp.autoOverride + 10) } });
    else this.set({ spindle: { ...sp, manualPct: Math.min(100, sp.manualPct + 5) } });
  }
  spindleMinus() {
    const sp = this.state.spindle;
    if (sp.auto) this.set({ spindle: { ...sp, autoOverride: Math.max(10, sp.autoOverride - 10) } });
    else this.set({ spindle: { ...sp, manualPct: Math.max(5, sp.manualPct - 5) } });
  }
  spindle100() {
    const sp = this.state.spindle;
    this.set({ spindle: { ...sp, autoOverride: 100, manualPct: 50 } });
  }
  spindleDir(dir: 'cw' | 'ccw') {
    const sp = this.state.spindle;
    if (sp.auto) {
      this.msg('Broche en AUTO : le sens vient du programme (M3/M4). [manuel p. 2-3, « Spindle CW/CCW »]', 'help');
      return;
    }
    if (sp.running && sp.dir !== dir) {
      this.msg('Arrêtez la broche avant d\'inverser le sens. [précaution du simulateur, non décrite au manuel]', 'help');
      return;
    }
    this.set({ spindle: { ...sp, dir } });
  }
  spindleStart() {
    const s = this.state;
    const sp = s.spindle;
    if (s.estop) {
      this.msg('406 Emergency Stop', 'error');
      return;
    }
    if (this.settings.doorInterlock && s.doorOpen) {
      this.msg('Porte du carter ouverte : la broche ne démarre pas. [réglage du simulateur : comportement réel inconnu]', 'warn');
      return;
    }
    if (sp.auto) {
      if (sp.paused) {
        this.set({ spindle: { ...sp, paused: false } });
        return;
      }
      this.msg('Broche en AUTO : elle démarre par le programme (M3/M4). Passez en MAN pour la lancer à la main. [manuel p. 2-4, « Spin Start » et « Spindle (Auto/Man) »]', 'help');
      return;
    }
    this.set({ spindle: { ...sp, running: true, paused: false } });
    this.msg(`Spindle ${sp.dir.toUpperCase()} ${Math.round(this.spindleTarget())} RPM`);
  }
  spindleStop() {
    const sp = this.state.spindle;
    if (sp.auto && sp.running) {
      this.set({ spindle: { ...sp, paused: true } });
      return;
    }
    this.set({ spindle: { ...sp, running: false, paused: false } });
  }
  setRange(range: Range) {
    const sp = this.state.spindle;
    if (this.settings.rangeSelect === 'mcode') {
      this.msg('Gamme choisie par le programme : M41 = L, M42 = M, M43 = H (réglage « Choix de la gamme de broche »). [manuel p. 12-5]', 'help');
      return;
    }
    if (sp.actualRpm > 0.5 || this.spindleTurning()) {
      this.msg('Changement de gamme broche arrêtée uniquement. [gammes : plaque de la machine (photo) ; règle : précaution du simulateur]', 'warn');
      return;
    }
    this.set({ spindle: { ...sp, range } });
  }

  // ---------- pupitre : arrosage ----------
  coolantAutoMan() {
    const c = this.state.coolant;
    // Passage auto -> manuel : arrosage et brouillard coupés (manuel, chap. 2).
    this.set({ coolant: { auto: !c.auto, flood: false, mist: false } });
  }
  coolantFlood() {
    const c = this.state.coolant;
    if (c.auto) {
      this.msg('Arrosage en AUTO : commandé par M8/M9. Passez en MAN pour l\'actionner. [manuel p. 2-4, « Coolant Flood »]', 'help');
      return;
    }
    this.set({ coolant: { ...c, flood: !c.flood } });
  }
  coolantMist() {
    const c = this.state.coolant;
    if (c.auto) {
      this.msg('Brouillard en AUTO : commandé par M7/M9. Passez en MAN pour l\'actionner. [manuel p. 2-4, « Coolant Mist »]', 'help');
      return;
    }
    this.set({ coolant: { ...c, mist: !c.mist } });
  }

  aux(n: number) {
    this.msg(`AUX${n} : touche non configurée sur cette machine. [manuel p. 2-4, « Auxiliary Function Keys »]`, 'help');
  }

  setDoor(open: boolean) {
    this.set({ doorOpen: open });
    if (open && this.settings.doorInterlock && (this.spindleTurning() || this.jobRunning)) {
      if (this.jobRunning) this.abortJob(true);
      this.set({ spindle: { ...this.state.spindle, running: false, paused: false }, moves: [], held: null });
      this.msg('Porte ouverte : broche et mouvements arrêtés. [réglage du simulateur : comportement réel inconnu]', 'warn');
    }
  }

  // ---------- outils et repères ----------

  /**
   * Change d'outil et/ou de correcteur (mot T, manuel p. 10-2). Un tt différent fait tourner la tourelle.
   * La tourelle est supposée motorisée, à indexation instantanée (hypothèse : machine réelle inconnue).
   */
  selectTool(tool: number, offset: number) {
    const s = this.state;
    if (tool !== s.toolNum) {
      this.set({ toolNum: tool, offsetNum: offset });
      const t = this.activeTool();
      this.msg(`Tool change: T${pad(tool)}${pad(offset)}${t ? ' ' + t.description : ' (empty station)'}`);
      // La nouvelle pointe arrive-t-elle dans la pièce ou le mandrin ?
      const tip = this.tipPos();
      if (this.inChuck(tip) || (t && (cut(s.stock, t, tip, false) > 0 || holderHits(s.stock, t, tip)))) {
        this.set({ crash: true, moves: [], held: null });
        this.msg('La tourelle a tourné trop près de la pièce : l\'outil a percuté ! Changez d\'outil loin de la pièce (TOOL CHECK ou G28 avant). [manuel p. 11-5 : la position G28 est la position habituelle de changement d\'outil ; choc = sécurité pédagogique du simulateur]', 'error');
      }
    } else {
      this.set({ offsetNum: offset });
      this.msg(`Tool offset ${pad(offset)} active`);
    }
    this.saveSetup();
  }

  /** Choix du repère pièce actif (Alt+1 à Alt+6, Alt+ +/−, F6/F7 de l'écran Part ; manuel p. 2-8 et 5-8). */
  selectWcs(index: number) {
    const n = this.state.wcs.length;
    const i = ((index % n) + n) % n;
    this.set({ activeWcs: i });
    this.saveSetup();
  }

  /** Table d'outils pré-réglée (correcteurs justes) ou vierge (à mesurer), origines par défaut. */
  resetToolTable(kind: 'preset' | 'blank') {
    const st = this.settings;
    const library = kind === 'preset' ? presetLibrary(st.toolStations) : blankLibrary(st.toolStations);
    this.set({ library, wcs: defaultWcs(st), shift: { x: 0, z: 0 }, lib: null, screen: this.state.screen === 'tools' ? 'main' : this.state.screen });
    this.saveSetup();
    this.msg(
      kind === 'preset'
        ? 'Table d\'outils pré-réglée et origine pièce sur la face du brut. [simulateur]'
        : 'Table d\'outils vierge : mesurez les correcteurs (F1 Setup ► F2 Tool) puis l\'origine pièce (F1 Setup ► F1 Part). [manuel chap. 4 et 5]',
      'help',
    );
  }

  /** Brut neuf (et effacement du tracé). */
  newStock() {
    this.set({ stock: newStock(this.settings.stockDia, this.settings.stockStickout), trace: [], crash: false });
    this.msg(`Brut neuf : Ø${this.settings.stockDia} mm, sortie ${this.settings.stockStickout} mm. [simulateur]`, 'help');
  }
  clearTrace() {
    this.set({ trace: [] });
  }

  // ---------- exécution de G-code (MDI, puis programmes en phase 3) ----------

  /** Ce que l'interpréteur doit savoir de la machine. */
  gcodeContext(): Context {
    const s = this.state;
    return {
      settings: this.settings, library: s.library, wcs: s.wcs, home: this.machineHome(),
      returns: s.returns.map((p) => this.fromMachine(p)),
      envelope: { plus: this.fromMachine(s.envelope.plus), minus: this.fromMachine(s.envelope.minus) },
      overrides: { feed: s.overrides.feed ? s.feedOverride : 100, spindle: s.overrides.spindle ? s.spindle.autoOverride : 100 },
      freeAxes: { ...s.freeAxes },
    };
  }
  /** État de départ de l'interpréteur : position de fin de file, modaux, outil, repère. */
  progState(): ProgState {
    const s = this.state;
    return {
      pos: this.pendingPos(), modal: { ...s.modal, wcs: s.activeWcs }, tool: s.toolNum, offset: s.offsetNum, shift: { ...s.shift }, cycle: this.mdiCycle,
      local: { ...s.local }, ...this.mdiExtra,
      vars: this.mdiExtra.vars ?? this.jobVars(),
    };
  }

  /**
   * Interprète et met en file une ligne de G-code. Renvoie false si la ligne est refusée.
   * Les erreurs affichent le message de la commande (numéro du chap. 15) puis une aide en français.
   */
  runBlock(text: string): boolean {
    const interp = new Interpreter(this.gcodeContext(), this.progState());
    let actions: Action[];
    try {
      actions = interp.block(text);
    } catch (e) {
      if (!(e instanceof GcodeError)) throw e;
      this.msg(`${e.code ?? ''} ${e.message}`.trim(), 'error');
      if (e.help) this.msg(e.help, 'help');
      return false;
    }
    interp.warnings.forEach((w) => this.msg(w, 'warn'));
    this.mdiCycle = interp.st.cycle;
    this.mdiExtra = { mid: interp.st.mid, envelope: interp.st.envelope, tapLeft: interp.st.tapLeft, vars: interp.st.vars };
    // M98/M99 n'ont de sens que dans un programme (manuel p. 12-7).
    if (interp.flow?.kind === 'call' || interp.flow?.kind === 'return') {
      this.msg('M98 / M99 : appel et retour de sous-programme, seulement dans un programme (F2 Load Job). [manuel p. 12-7]', 'warn');
    }
    const moves = actions.map((a) => this.actionToMove(a));
    this.set({ moves: [...this.state.moves, ...moves], crash: false, trace: [...this.state.trace, { ...this.tipPos(), k: 's' }] });
    return true;
  }

  /** Convertit une action de l'interpréteur en élément de file. */
  private actionToMove(a: Action): Move {
    switch (a.type) {
      case 'move':
        if (a.rapid) return { kind: 'rapid', x: a.x, z: a.z, rate: this.settings.rapidRate };
        return a.sync ? { kind: 'feed', x: a.x, z: a.z, feed: a.feed, sync: true } : { kind: 'feed', x: a.x, z: a.z, feed: a.feed };
      case 'dwell':
        return { kind: 'dwell', seconds: a.seconds };
      default:
        return { kind: 'action', run: () => this.applyAction(a) };
    }
  }

  /** Effet d'une action non motrice, au moment où elle arrive en tête de file. */
  private applyAction(a: Action) {
    const s = this.state;
    switch (a.type) {
      case 'modal':
        this.set({ modal: a.modal });
        break;
      case 'wcs':
        this.selectWcs(a.index);
        break;
      case 'shift':
        this.set({ shift: a.shift });
        break;
      case 'tool': {
        const changed = a.tool !== s.toolNum;
        this.selectTool(a.tool, a.offset);
        // Tourelle manuelle (réglage) : arrêt pour changer l'outil à la main (manuel p. 2-2).
        if (changed && this.jobRunning && this.settings.stopOnToolChange && !this.state.crash) {
          this.set({ programStop: true, prompt: 'Press CYCLE START to continue' });
        }
        break;
      }
      case 'speed': {
        this.set({ spindle: { ...s.spindle, commandedS: a.s } });
        const r = this.settings.spindleRanges[s.spindle.range];
        if (!a.css && (a.s > r.max || a.s < r.min)) {
          this.msg(`S${a.s} hors de la gamme ${s.spindle.range} (${r.min}-${r.max} tr/min) : la vitesse est bornée. Changez de gamme broche arrêtée. [plaque des gammes (photo) ; bornage = choix du simulateur]`, 'warn');
        }
        break;
      }
      case 'spindle':
        this.programSpindle(a.dir);
        break;
      case 'range':
        // M41-M43 (manuel p. 12-5). Le changement réel (arrêt, passage de vitesse) est confié à la
        // macro du constructeur ; ici la nouvelle gamme s'applique tout de suite (choix du simulateur).
        if (a.range !== s.spindle.range) {
          this.set({ spindle: { ...s.spindle, range: a.range } });
          this.msg(`Spindle range ${a.range}`);
        }
        break;
      case 'coolant':
        if (!s.coolant.auto) {
          this.msg('Arrosage en MAN : M7/M8/M9 sont ignorés. Repassez en AUTO. [manuel p. 2-4, « Coolant (Auto/Man) »]', 'help');
          break;
        }
        this.set({ coolant: { ...s.coolant, mist: a.what === 'mist' ? true : a.what === 'off' ? false : s.coolant.mist, flood: a.what === 'flood' ? true : a.what === 'off' ? false : s.coolant.flood } });
        break;
      case 'stop':
        if (a.optional && !(this.jobRunning && s.job.optionalStops)) {
          this.msg('M01 : arrêts optionnels désactivés, ignoré (F4 Run ► F6 Optional Stops). [manuel p. 12-3]');
        } else if (a.optional) {
          this.set({ programStop: true, prompt: 'Press CYCLE START to continue' });
          this.msg('M01 Optional stop');
        } else {
          this.set({ programStop: true, prompt: 'Press CYCLE START to continue' });
          this.msg('M00 Stop for operator');
        }
        break;
      case 'end':
        if (a.restart) {
          // M102 : le programme repart du début sans attendre CYCLE START (manuel p. 12-8).
          this.msg('Program restart (M102)');
          if (this.jobRunning) {
            this.finishJob();
            this.startJob(0);
          }
          break;
        }
        this.msg('Program end (M02/M30)');
        if (this.jobRunning) this.finishJob();
        break;
      case 'comment':
        this.msg(a.text);
        break;
      case 'offsetRow': {
        // G10 P1-P99 : la table d'outils est modifiée et enregistrée (manuel p. 11-5).
        const rows = s.library.rows.map((r, i) => (i === a.row - 1 ? { ...r, ...a.patch } : r));
        this.set({ library: { ...s.library, rows } });
        this.saveSetup();
        this.msg(`G10 : correcteur ${a.row} modifié dans la table d'outils. [manuel p. 11-5]`);
        break;
      }
      case 'param':
        // G10 P1000+n : paramètre machine des cycles, enregistré avec les réglages (manuel p. 11-5, chap. 14).
        this.settings = { ...this.settings, cycles: { ...this.settings.cycles, [a.key]: a.value } };
        saveSettings(this.settings, this.storage);
        this.msg(`G10 : paramètre machine modifié (${a.key} = ${a.value}). [manuel p. 11-5]`);
        break;
      case 'envelope': {
        // G22 avec limites : gardées dans l'écran F3 Work Envelope (manuel p. 5-9).
        const h = this.machineHome();
        const toM = (p: Pos): Pos => ({ x: (p.x - h.x) / 2, z: p.z - h.z });
        this.set({ envelope: { plus: toM(a.plus), minus: toM(a.minus) } });
        this.saveSetup();
        break;
      }
      case 'local':
        this.set({ local: a.local });
        break;
      case 'overrides': {
        const ov = { ...s.overrides };
        if (a.feed !== undefined) ov.feed = a.feed;
        if (a.spindle !== undefined) ov.spindle = a.spindle;
        this.set({ overrides: ov });
        if (!ov.feed || !ov.spindle) this.msg(`M109 : ${!ov.feed ? 'correction d\'avance' : ''}${!ov.feed && !ov.spindle ? ' et ' : ''}${!ov.spindle ? 'correction de broche' : ''} sans effet (100 %) jusqu'à M108. [manuel p. 12-9]`, 'help');
        break;
      }
      case 'graphColor':
        break; // M1000-M1015 : seulement pour F8 Graph (manuel p. 12-16)
      case 'setVar':
        this.keepVar(a.n, a.value);
        break;
      case 'wcsSet': {
        // #2501 = … : origine du repère changée par le programme, et enregistrée (manuel p. 10-5, 10-8).
        const wcs = s.wcs.map((p, i) => (i === a.index ? { ...a.pos } : p));
        this.set({ wcs });
        this.saveSetup();
        this.msg(`G${54 + a.index} modifié par une variable (#25${String(a.index + 1).padStart(2, '0')}/#26${String(a.index + 1).padStart(2, '0')}). [manuel p. 10-5]`);
        break;
      }
      case 'prompt':
        this.openDialog(a.prompt);
        break;
      case 'setHome': {
        // M26 : l'origine machine de l'axe devient la position actuelle (manuel p. 12-4).
        const homeShift = { ...s.homeShift };
        const base = { x: this.settings.xMaxDia, z: this.settings.zMax };
        for (const ax of a.axes) homeShift[ax] = s.pos[ax] - base[ax];
        this.set({ homeShift });
        this.msg(`M26 : origine machine ${a.axes.map((x) => x.toUpperCase()).join(', ')} placée ici. [manuel p. 12-4]`);
        break;
      }
      case 'motor': {
        const freeAxes = { ...s.freeAxes };
        for (const ax of a.axes) freeAxes[ax] = !a.on;
        this.set({ freeAxes });
        this.msg(`M93 : moteur${a.axes.length > 1 ? 's' : ''} ${a.axes.map((x) => x.toUpperCase()).join(' et ')} ${a.on ? 'sous puissance' : 'sans puissance'}. [manuel p. 12-6]`, a.on ? 'info' : 'warn');
        break;
      }
    }
  }

  /** M3/M4/M5 : seulement si la broche est en AUTO (manuel p. 2-4, « Spindle (Auto/Man) »). */
  private programSpindle(dir: 'cw' | 'ccw' | 'stop') {
    const s = this.state;
    const sp = s.spindle;
    if (!sp.auto) {
      this.msg('Broche en MAN : M3/M4/M5 du programme sont ignorés. Passez AUTO SPINDLE en AUTO (voyant allumé). [manuel p. 2-4, « Spindle (Auto/Man) »]', 'help');
      return;
    }
    if (dir === 'stop') {
      this.set({ spindle: { ...sp, running: false, paused: false } });
      return;
    }
    if (this.settings.doorInterlock && s.doorOpen) {
      this.msg('Porte du carter ouverte : la broche ne démarre pas. [réglage du simulateur : comportement réel inconnu]', 'warn');
      this.cycleCancel();
      return;
    }
    this.set({ spindle: { ...sp, running: true, paused: false, dir } });
    if (sp.commandedS <= 0) this.msg('Broche commandée sans vitesse : programmez S (ex. S800 M3). [manuel p. 10-2, « S »]', 'help');
  }

  /** CYCLE START sur l'écran MDI : exécute la ligne saisie (manuel p. 3-2, « F3 – MDI »). */
  mdiRun() {
    const s = this.state;
    const text = s.mdi.input.trim();
    if (!text) {
      this.msg('Block? Tapez une ligne de G-code puis CYCLE START. [manuel p. 3-2]', 'help');
      return;
    }
    if (!s.homed) {
      this.msg('Machine not homed', 'error');
      this.msg('Faites la prise d\'origine avant le MDI (ESC, puis CYCLE START sur l\'écran principal). [manuel p. 1-4]', 'help');
      return;
    }
    const ok = this.runBlock(text);
    const history = [...this.state.mdi.history, { text, ok }].slice(-12);
    this.set({ mdi: { input: ok ? '' : text, history } });
  }

  // ---------- programmes (jobs), phase 3 ----------

  /**
   * Charge un programme (F2 Load Job ► F10 Accept, manuel p. 3-2). Charger un nouveau programme
   * rend la reprise (F1 Resume Job) impossible (manuel chap. 6, « F1 - Resume Job »).
   */
  loadJob(name: string, text: string) {
    if (this.jobRunning) {
      this.msg('Programme en cours : CYCLE CANCEL avant d\'en charger un autre.', 'warn');
      return;
    }
    const old = this.state.job;
    this.set({
      job: { ...emptyJob(), skips: old.skips, optionalStops: old.optionalStops, rapidOverride: old.rapidOverride, rtg: old.rtg, rtgTrail: old.rtgTrail, name, lines: splitLines(text) },
      prompt: this.state.homed ? 'Press CYCLE START to start job' : this.state.prompt,
    });
    try {
      this.storage?.setItem(LAST_JOB_KEY, name);
    } catch {
      /* stockage indisponible */
    }
    this.msg(`Job loaded: ${name}`);
  }

  /** Le texte du programme chargé a été modifié (F6 Edit ► Save) : on recharge, sans reprise possible. */
  reloadJobText(text: string) {
    const j = this.state.job;
    if (!j.name || this.jobRunning) return;
    this.set({ job: { ...j, lines: splitLines(text), status: 'idle', resumeLine: null, error: null } });
  }

  /** État de l'interpréteur au début d'un job : modes par défaut (manuel p. 11-1), repère et outil actuels. */
  private jobStartState(): ProgState {
    const s = this.state;
    return {
      pos: this.pendingPos(),
      modal: { ...defaultModal(this.settings.units), wcs: s.activeWcs },
      tool: s.toolNum,
      offset: s.offsetNum,
      shift: { ...s.shift },
      // Les valeurs modales des cycles repartent des paramètres machine à chaque programme (p. 11-21).
      cycle: defaultCycle(this.settings.cycles),
      // G52, G22, M29 : remis à zéro au début de chaque programme (choix du simulateur, comme une remise à zéro).
      local: { x: 0, z: 0 },
      comp: null,
      vars: this.jobVars(),
    };
  }

  /** Variables au début d'un job : #100-#149 à zéro, les autres reprises de la mémoire (p. 10-5). */
  private jobVars(): NonNullable<ProgState['vars']> {
    return { num: { ...this.globalVars.num }, str: { ...this.globalVars.str } };
  }

  /** Sous-programmes externes Oxxxx.cnc pour M98 (manuel p. 12-7) : programmes enregistrés de ce nom. */
  private loadSub = (n: number | string): string[] | null => {
    const t = subprogramText(n, this.storage);
    return t === null ? null : splitLines(t);
  };

  /**
   * Vérifie tout le programme sans bouger (marche à blanc). Renvoie l'erreur éventuelle et
   * l'affiche dans les messages, avec le numéro de ligne.
   */
  checkJob(): LineError | null {
    const j = this.state.job;
    const r = dryRun(j.lines, this.gcodeContext(), this.jobStartState(), { skips: j.skips, range: this.state.spindle.range, rapidRate: this.settings.rapidRate, loadSub: this.loadSub });
    if (r.error) {
      this.set({ job: { ...this.state.job, error: { line: r.error.line, text: lineErrorText(r.error) } } });
      this.msg(lineErrorText(r.error), 'error');
      if (r.error.error.help) this.msg(r.error.error.help, 'help');
      this.msg('Corrigez la ligne avec F6 Edit, ou essayez-la en F3 MDI. [manuel chap. 15]', 'help');
      return r.error;
    }
    this.set({ job: { ...this.state.job, error: null } });
    return null;
  }

  /** Premier CYCLE START : la commande traite le programme et demande un second appui (manuel p. 2-2). */
  private armJob() {
    if (this.checkJob()) return;
    const j = this.state.job;
    const r = dryRun(j.lines, this.gcodeContext(), this.jobStartState(), { skips: j.skips, range: this.state.spindle.range, rapidRate: this.settings.rapidRate, loadSub: this.loadSub });
    this.set({ job: { ...this.state.job, status: 'armed', sub: null }, prompt: 'Press CYCLE START to start job' });
    this.msg(`Job ${j.name} : ${j.lines.length} lignes vérifiées, durée estimée ${formatDuration(r.seconds)}.`);
    r.warnings.slice(0, 3).forEach((w) => this.msg(`Line ${w.line + 1}: ${w.text}`, 'warn'));
  }

  /**
   * Lance le programme à partir d'une ligne (0 = début). Pour une reprise ou une recherche, on rejoue
   * à blanc les lignes précédentes pour retrouver les modes, l'outil, la vitesse et l'arrosage
   * (manuel chap. 6, « Run menu » ; restauration de la broche et de l'arrosage = choix du simulateur).
   */
  startJob(line: number) {
    const s = this.state;
    const j = s.job;
    let prog = this.jobStartState();
    const restore: Action[] = [];
    if (line > 0) {
      const r = dryRun(j.lines, { ...this.gcodeContext(), searchMode: j.sub === 'resume' ? 4 : 1 }, prog, { skips: j.skips, until: line, range: s.spindle.range, rapidRate: this.settings.rapidRate, loadSub: this.loadSub });
      if (r.error) {
        this.msg(lineErrorText(r.error), 'error');
        return;
      }
      const useLast = j.doLastToolChange;
      prog = { ...r.state, pos: this.pendingPos(), tool: useLast ? r.state.tool : s.toolNum, offset: useLast ? r.state.offset : s.offsetNum };
      restore.push({ type: 'modal', modal: { ...prog.modal } }, { type: 'shift', shift: { ...prog.shift } }, { type: 'local', local: { ...(prog.local ?? { x: 0, z: 0 }) } });
      // Reprise au milieu d'un passage compensé : la compensation repart au mouvement suivant (choix du simulateur).
      if (prog.comp) prog.comp = { ...prog.comp, phase: 'start' };
      if (useLast && (prog.tool !== s.toolNum || prog.offset !== s.offsetNum)) restore.push({ type: 'tool', tool: prog.tool, offset: prog.offset });
      if (r.snapshot.range !== s.spindle.range && this.settings.rangeSelect === 'mcode') restore.push({ type: 'range', range: r.snapshot.range });
      if (r.snapshot.s > 0) restore.push({ type: 'speed', s: r.snapshot.s, css: prog.modal.css });
      if (r.snapshot.spindle !== 'stop') restore.push({ type: 'spindle', dir: r.snapshot.spindle });
      if (r.snapshot.coolant.flood) restore.push({ type: 'coolant', what: 'flood' });
      if (r.snapshot.coolant.mist) restore.push({ type: 'coolant', what: 'mist' });
    } else {
      restore.push({ type: 'modal', modal: { ...prog.modal } }, { type: 'local', local: { x: 0, z: 0 } });
    }
    this.jobProg = prog;
    this.runner = new ProgramRunner(j.lines, line, j.skips, this.loadSub);
    this.mainLine = -1;
    this.set({
      job: { ...j, status: 'running', next: line, current: -1, stepped: false, blockWait: false, resumeLine: null, sub: null, error: null, rtgShown: true, rtgFrom: s.trace.length },
      moves: [...s.moves, ...restore.map((a) => this.actionToMove(a))],
      crash: false,
      prompt: '',
      screen: s.screen === 'run' ? 'main' : s.screen,
      trace: [...s.trace, { ...this.tipPos(), k: 's' }],
    });
    this.msg(line > 0 ? `Job started at line ${line + 1}` : 'Job started');
  }

  /** CYCLE START dans F1 Resume Job ou F2 Search (manuel chap. 6, « Run menu »). */
  private runSubStart() {
    const j = this.state.job;
    if (!j.name) {
      this.msg('No job loaded', 'warn');
      return;
    }
    if (this.checkJob()) return;
    if (j.sub === 'resume') {
      if (j.resumeLine === null) {
        this.msg('Resume impossible : aucun job interrompu. [manuel chap. 6, « F1 - Resume Job »]', 'warn');
        return;
      }
      this.startJob(j.resumeLine);
      return;
    }
    const line = searchLineOf(j.lines, j.searchInput);
    if (line === null) {
      this.msg(`Search : « ${j.searchInput} » introuvable. Tapez un numéro de ligne (ex. 25), un bloc (N150) ou un outil (T3). [manuel chap. 6, « F2 - Search »]`, 'warn');
      return;
    }
    this.startJob(line);
  }

  /**
   * Interprète la ligne suivante du programme et met ses mouvements en file.
   * Appelé par la simulation quand la file est vide. Renvoie true si quelque chose a été mis en file.
   */
  private feedJob(): boolean {
    const s = this.state;
    const j = s.job;
    if (j.status !== 'running' || !this.jobProg) return false;
    if (s.estop || s.crash) {
      this.abortJob(true);
      this.msg('338 Job Cancelled', 'warn');
      return false;
    }
    if (s.feedHold || s.programStop || j.blockWait) return false;
    if (s.singleBlock && j.stepped) {
      this.set({ job: { ...j, blockWait: true }, prompt: 'Single block: press CYCLE START for next block' });
      return false;
    }
    const runner = this.runner;
    if (!runner) return false;
    for (let guard = 0; guard < 100000; guard++) {
      const nl = runner.next();
      if (!nl) break;
      const line = nl.display;
      this.mainLine = nl.mainLine;
      this.lastView = nl.view;
      const interp = new Interpreter({ ...this.gcodeContext(), program: nl.view }, this.jobProg);
      let actions: Action[];
      try {
        actions = interp.block(nl.text);
        // M98, M99, saut après G71-G73 : le lecteur change de ligne. M99 dans le programme principal = fin (p. 12-7).
        if (interp.flow && !runner.apply(interp.flow, nl)) actions.push({ type: 'end' });
      } catch (e) {
        if (!(e instanceof GcodeError)) throw e;
        const err = { line, error: e };
        this.abortJob(false);
        this.set({ job: { ...this.state.job, error: { line, text: lineErrorText(err) } } });
        this.msg(lineErrorText(err), 'error');
        if (e.help) this.msg(e.help, 'help');
        return false;
      }
      interp.warnings.forEach((w) => this.msg(`Line ${line + 1}: ${w}`, 'warn'));
      if (actions.length === 0) {
        // Ligne sans action (vide, commentaire, calcul #…, GOTO) : on lit la suivante, sans boucler sans fin.
        if (guard === 99999) {
          this.abortJob(false);
          const text = `Line ${line + 1}: 100 000 lignes lues sans mouvement : boucle sans fin (GOTO qui revient toujours au même endroit) ? [manuel p. 10-9, « NOTICE »]`;
          this.set({ job: { ...this.state.job, error: { line, text } } });
          this.msg(text, 'error');
          return false;
        }
        continue;
      }
      this.set({ job: { ...this.state.job, next: nl.mainLine + 1, current: line, stepped: true }, moves: actions.map((a) => this.actionToMove(a)) });
      return true;
    }
    // Fin du fichier sans M02/M30 : on s'arrête simplement.
    this.finishJob();
    return false;
  }

  /** M02/M30 ou fin du fichier : le programme repart au début au prochain CYCLE START (manuel p. 12-3 et 12-4). */
  private finishJob() {
    this.jobProg = null;
    this.runner = null;
    this.set({
      job: { ...this.state.job, status: 'armed', next: 0, current: -1, stepped: false, blockWait: false, resumeLine: null },
      prompt: 'Press CYCLE START to start job',
      // Le manuel ne dit pas si M109 survit à la fin du programme (p. 12-9) : le simulateur rend les
      // potentiomètres actifs pour ne pas laisser un débutant bloqué. [choix du simulateur]
      overrides: { feed: true, spindle: true },
      dialog: null,
    });
    this.msg('Job finished');
  }

  /**
   * Arrêt du job (CYCLE CANCEL, TOOL CHECK, arrêt d'urgence, choc, erreur). La ligne interrompue est
   * gardée pour F1 Resume Job, sauf après une erreur de programme (manuel chap. 6, « F1 - Resume Job »).
   */
  private abortJob(resumable: boolean) {
    const j = this.state.job;
    this.jobProg = null;
    this.runner = null;
    // Reprise sur la ligne du programme principal (l'appel M98 si l'arrêt a eu lieu dans un sous-programme).
    const resumeLine = resumable && j.status === 'running' && j.current >= 0 ? Math.max(0, this.mainLine) : null;
    // Comme en fin de job : potentiomètres réactivés après un arrêt (M109, p. 12-9). [choix du simulateur]
    this.set({ job: { ...j, status: 'idle', next: 0, current: -1, stepped: false, blockWait: false, resumeLine }, overrides: { feed: true, spindle: true }, dialog: null });
  }

  // ---------- Power Feed (Setup ► F4 Feed, manuel p. 6-5) ----------

  /** Moteur de l'axe sans puissance : le jog et les mouvements sont refusés (p. 6-5, 12-6). */
  private axisFree(axis: Axis): boolean {
    if (!this.state.freeAxes[axis === 'X' ? 'x' : 'z']) return false;
    this.msg(`Moteur ${axis} sans puissance (Free XZ ou M93) : tournez la manivelle de l'axe, ou rendez la puissance (Setup ► F4 Feed ► F4 Power XZ). [manuel p. 6-5]`, 'warn');
    return true;
  }

  updatePowerFeed(patch: Partial<PowerFeedState>) {
    this.set({ pf: { ...this.state.pf, ...patch } });
  }

  /**
   * F1 Abs / F2 Inc : déplace l'axe choisi à une cote (repère pièce actif, X en diamètre) ou d'une distance,
   * à l'avance tapée en unités par minute (p. 6-5). Équivalent MDI : G98 G1 X… F….
   */
  powerFeed(incremental: boolean) {
    const s = this.state;
    if (!s.homed) {
      this.msg('Machine not homed', 'error');
      return;
    }
    if (this.busy || this.jobRunning) {
      this.msg('Attendez la fin du mouvement ou du programme. [choix du simulateur]', 'warn');
      return;
    }
    if (this.axisFree(s.pf.axis)) return;
    const sc = this.settings.units === 'in' ? MM_PER_IN : 1;
    const v = Number(s.pf.value.replace(',', '.'));
    const f = Number(s.pf.feed.replace(',', '.'));
    if (!Number.isFinite(v) || !Number.isFinite(f) || f <= 0) {
      this.msg('Power Feed : tapez une valeur et une avance positive (unités par minute). [manuel p. 6-5]', 'warn');
      return;
    }
    const key = s.pf.axis === 'X' ? 'x' : 'z';
    const target = { ...s.pos };
    target[key] = incremental ? s.pos[key] + v * sc : s.pos[key] + (v * sc - this.droPos()[key]);
    const st = this.settings;
    if (target.x > st.xMaxDia + LIMIT_EPS || target.x < st.xMinDia - LIMIT_EPS || target.z > st.zMax + LIMIT_EPS || target.z < st.zMin - LIMIT_EPS) {
      this.msg(`907 ${s.pf.axis} axis travel exceeded`, 'error');
      this.msg('La cote demandée sort de la course de l\'axe. [manuel chap. 15, message 907]', 'help');
      return;
    }
    this.set({ moves: [...s.moves, { kind: 'feed', x: target.x, z: target.z, feed: { perRev: false, value: f * sc } }], crash: false });
    this.msg(`Power Feed ${incremental ? 'Inc' : 'Abs'} : ${s.pf.axis} ${incremental ? 'de' : 'à'} ${v} à F${f}/min. [manuel p. 6-5]`);
  }

  /** F3 Free XZ / F4 Power XZ : coupe ou rend la puissance des moteurs X et Z (p. 6-5). */
  setMotorsFree(free: boolean) {
    if (this.busy || this.jobRunning) {
      this.msg('Attendez la fin du mouvement ou du programme. [choix du simulateur]', 'warn');
      return;
    }
    this.set({ freeAxes: { x: free, z: free }, held: null });
    this.msg(free ? 'Free XZ : moteurs X et Z sans puissance, les manivelles déplacent le chariot. [manuel p. 6-5]' : 'Power XZ : moteurs X et Z sous puissance. [manuel p. 6-5]', free ? 'warn' : 'info');
  }

  /**
   * Manivelle manuelle d'un axe libre (moteur sans puissance) : le chariot bouge, les codeurs suivent la position
   * (p. 6-5 : « allowing you to use your machine manually »). La machine a-t-elle ces manivelles ? À vérifier.
   */
  crank(axis: Axis, mm: number) {
    const s = this.state;
    const key = axis === 'X' ? 'x' : 'z';
    if (!s.freeAxes[key]) return;
    if (s.crash) this.set({ crash: false });
    const st = this.settings;
    const to = { ...s.pos };
    const lim = key === 'x' ? [st.xMinDia, st.xMaxDia] : [st.zMin, st.zMax];
    to[key] = clamp(to[key] + mm, lim[0], lim[1]);
    // Comme un jog lent : l'outil coupe si la broche tourne, sinon c'est un choc (même règle que le jog).
    const r = this.sweep(s.pos, to, 'jog', st.jogSlow);
    this.state = { ...this.state, pos: r.pos };
    this.addTrace('f');
    this.set({});
  }

  // ---------- F7 Utility ► F9 Logs (manuel p. 7-3) ----------

  /** F3 Export : le journal en fichier texte (heure, type, message). */
  logText(): string {
    return this.state.log.map((l) => `${new Date(l.t).toLocaleString()}\t${l.kind}\t${l.text}`).join('\r\n');
  }

  // ---------- Run-Time Graphics (manuel p. 6-2, 6-5) ----------

  /** F10 RTG On/Off (menu Run) ; F8 Graph / G-Code ; F9 Trail ; F7 Clear (p. 6-2). */
  rtg(action: 'toggle' | 'show' | 'trail' | 'clear') {
    const j = this.state.job;
    switch (action) {
      case 'toggle':
        if (this.jobRunning) return;
        this.set({ job: { ...j, rtg: !j.rtg } });
        this.msg(j.rtg ? 'Run-Time Graphics Off' : 'Run-Time Graphics On : le graphique s\'affichera au prochain CYCLE START. [manuel p. 6-5]');
        return;
      case 'show':
        this.set({ job: { ...j, rtgShown: !j.rtgShown } });
        return;
      case 'trail':
        this.set({ job: { ...j, rtgTrail: !j.rtgTrail } });
        return;
      case 'clear':
        this.set({ job: { ...j, rtgFrom: this.state.trace.length } });
        return;
    }
  }

  // ---------- variables et dialogues de macro (manuel p. 10-5 à 10-10, 12-14) ----------

  /** Garde une variable qui survit au job ; #150-#159 sont enregistrées dans le navigateur (p. 10-5). */
  private keepVar(n: number, value: VarValue) {
    if (typeof value === 'string') this.globalVars.str[n] = value;
    else this.globalVars.num[n] = value;
    if (typeof value === 'number' && n >= 150 && n <= 159) {
      const saved: Record<number, number> = {};
      for (let k = 150; k <= 159; k++) if (this.globalVars.num[k] !== undefined) saved[k] = this.globalVars.num[k];
      this.storage?.setItem(VARS_KEY, JSON.stringify(saved));
    }
  }

  /** Valeur d'une variable gardée (pour l'affichage et les tests). */
  keptVar(n: number): VarValue | undefined {
    return n >= 300 && n <= 399 ? this.globalVars.str[n] : this.globalVars.num[n];
  }

  /** INPUT, M200, M201, M224, M225 : le job s'arrête et attend l'opérateur (p. 10-10, 12-14). */
  private openDialog(p: OperatorPrompt) {
    const asks = p.kind === 'input' || p.kind === 'm224';
    const remaining = p.kind === 'm225' && (p.seconds ?? 0) > 0 ? p.seconds! : null;
    this.set({
      dialog: { kind: p.kind, text: p.text, varNo: p.varNo, value: '', remaining },
      programStop: true,
      prompt: asks ? 'Tapez la réponse puis CYCLE START (ESC annule le job)' : 'Press CYCLE START to continue',
    });
    this.msg(p.text.replace(/\n/g, ' '), 'help');
  }

  /** Réponse tapée dans le dialogue. */
  setDialogValue(value: string) {
    const d = this.state.dialog;
    if (d) this.set({ dialog: { ...d, value, error: undefined } });
  }

  /**
   * CYCLE START sur un dialogue : la réponse est calculée comme une expression (p. 10-10) et rangée dans la
   * variable ; une variable texte (#300-#399) la reçoit telle quelle (M224, p. 12-14).
   */
  private submitDialog() {
    const d = this.state.dialog;
    if (!d) return;
    if (d.varNo !== undefined && this.jobProg) {
      if (!d.value.trim()) {
        this.set({ dialog: { ...d, error: 'Tapez une valeur (un nombre ou un calcul, ex. 2.5 ou [#100/2]).' } });
        return;
      }
      const interp = new Interpreter({ ...this.gcodeContext(), program: this.lastView }, this.jobProg);
      try {
        interp.answer(d.varNo, d.value).forEach((a) => this.applyAction(a));
      } catch (e) {
        if (!(e instanceof GcodeError)) throw e;
        this.set({ dialog: { ...d, error: e.help ?? e.message } });
        return;
      }
      this.msg(`#${d.varNo} = ${d.value.trim()}`);
    }
    this.set({ dialog: null, programStop: false, prompt: '' });
  }

  // ---------- écran ----------
  setScreen(screen: Screen) {
    this.set({ screen, popup: null });
  }
  toggleDroMachine() {
    this.set({ droMachine: !this.state.droMachine });
  }
  toggleDtg() {
    this.set({ showDtg: !this.state.showDtg });
  }
  showPopup(text: string) {
    this.set({ popup: text });
  }
  /** ESC sur l'écran : remonte d'un menu ; pendant un mouvement = CYCLE CANCEL. */
  escape() {
    const s = this.state;
    if (s.popup) return this.clearPopup();
    // Pendant un job, ESC = CYCLE CANCEL (manuel chap. 6, « Canceling a Job in Progress »).
    if (this.busy || s.job.status === 'running') return this.cycleCancel();
    if (s.job.status === 'armed' && (s.screen === 'main' || s.screen === 'run')) {
      this.set({ job: { ...s.job, status: 'idle' }, prompt: '' });
      return;
    }
    if (s.jog.keyboardPanel && s.screen === 'mdi') return this.toggleKeyboardPanel(); // manuel p. 2-7
    switch (s.screen) {
      case 'home':
        this.set({ screen: 'main', prompt: 'Press CYCLE START to home machine' });
        this.msg('Machine not homed', 'warn');
        return;
      case 'setup':
      case 'shutdown':
      case 'mdi':
      case 'load':
        return this.setScreen('main');
      case 'run':
        if (s.job.sub) return this.set({ job: { ...s.job, sub: null } });
        return this.setScreen('main');
      case 'graph':
        return this.set({ screen: s.graph?.returnTo ?? 'main', graph: null });
      case 'powerFeed':
        return this.setScreen('setup');
      case 'utility':
        return this.setScreen('main');
      case 'logs':
        return this.setScreen('utility');
      case 'edit': {
        const ed = s.edit;
        if (ed && ed.dirty && !ed.escArmed) {
          this.set({ edit: { ...ed, escArmed: true } });
          this.msg('Programme non enregistré : F10 Save pour le garder, ESC encore pour abandonner les modifications. [précaution du simulateur]', 'warn');
          return;
        }
        return this.set({ screen: ed?.returnTo ?? 'main', edit: null });
      }
      case 'partZero':
        if (s.pz.table) return this.set({ pz: { ...s.pz, table: false } });
        return this.setScreen('setup');
      case 'tools': {
        const lib = s.lib;
        if (!lib) return this.setScreen('main');
        if (lib.sub) return this.set({ lib: { ...lib, sub: null, input: '' } });
        if (lib.dirty && !lib.escArmed) {
          this.set({ lib: { ...lib, escArmed: true } });
          this.msg('Modifications non enregistrées : F10 Save pour les garder, ESC encore pour les abandonner. [précaution du simulateur]', 'warn');
          return;
        }
        this.set({ lib: null, screen: lib.returnTo });
        return;
      }
    }
  }
  powerOff() {
    this.set({ screen: 'off', moves: [], held: null, spindle: { ...this.state.spindle, running: false } });
  }
  powerOn() {
    const st = initialState(this.settings, loadSetup(this.settings, this.storage));
    // La pièce et la tourelle restent telles quelles : seule la commande redémarre.
    const s = this.state;
    this.state = { ...st, pos: s.pos, powerOnPos: { ...s.pos }, stock: s.stock, library: s.library, wcs: s.wcs, activeWcs: s.activeWcs, toolNum: s.toolNum, offsetNum: s.offsetNum };
    this.msg('Simulateur pédagogique : appuyez sur CYCLE START pour la prise d\'origine. [manuel p. 1-4, « Machine Home »]', 'help');
  }

  // ---------- simulation ----------

  /** Vitesse d'un mouvement en file, mm/min (0 = attend). */
  private moveRate(m: Move): number {
    if (m.kind === 'feed' && m.feed) {
      // Avance par tour (G99) = F × vitesse réelle de broche ; par minute (G98) = F (manuel p. 11-27).
      const base = m.feed.perRev ? m.feed.value * this.state.spindle.actualRpm : m.feed.value;
      if (m.sync) return base; // filetage / taraudage : correction d'avance sans effet (p. 2-2)
      if (!this.state.overrides.feed) return base; // M109/1 (p. 12-9)
      return (base * this.state.feedOverride) / 100;
    }
    // G0 : la correction d'avance n'agit pas sur les rapides (manuel p. 11-2, « CAUTION »),
    // sauf si Rapid Override est activé dans le menu Run (manuel chap. 6, « F9 – Rapid On/Off »).
    if (m.kind === 'rapid' && this.jobRunning && this.state.job.rapidOverride) return ((m.rate ?? 0) * this.state.feedOverride) / 100;
    return m.rate ?? 0;
  }

  /** Avance la simulation de dt secondes. */
  tick(dt: number) {
    if (dt <= 0) return;
    let changed = false;
    const st = this.settings;

    // M225 : le message disparaît seul après sa durée (manuel p. 12-14).
    const dlg = this.state.dialog;
    if (dlg && dlg.remaining !== null) {
      const remaining = dlg.remaining - dt;
      if (remaining <= 0) this.set({ dialog: null, programStop: false, prompt: '' });
      else this.state = { ...this.state, dialog: { ...dlg, remaining } };
      changed = true;
    }

    // Broche : rampe vers la consigne.
    const target = this.spindleTurning() ? this.spindleTarget() : 0;
    const sp0 = this.state.spindle;
    if (sp0.actualRpm !== target || sp0.actualRpm > 0) {
      const accel = 3000 * dt; // tr/min par seconde
      const rpm = sp0.actualRpm < target ? Math.min(target, sp0.actualRpm + accel) : Math.max(target, sp0.actualRpm - accel);
      const sign = sp0.dir === 'cw' ? 1 : -1;
      this.state = { ...this.state, spindle: { ...sp0, actualRpm: rpm, angle: (sp0.angle + sign * rpm * 6 * dt) % 360 } };
      changed = true;
    }

    if (!this.state.estop && this.state.screen !== 'off') {
      const lim = { xMin: st.xMinDia, xMax: st.xMaxDia, zMin: st.zMin, zMax: st.zMax };

      // Jog continu.
      const held = this.state.held;
      if (held) {
        const pos = { ...this.state.pos };
        const v = (this.jogRate() / 60) * dt * held.dir;
        const key = held.axis === 'X' ? 'x' : 'z';
        const next = pos[key] + v;
        const lo = held.axis === 'X' ? lim.xMin : lim.zMin;
        const hi = held.axis === 'X' ? lim.xMax : lim.zMax;
        pos[key] = clamp(next, lo, hi);
        const res = this.sweep(this.state.pos, pos, 'jog', this.jogRate());
        this.state = { ...this.state, pos: res.pos };
        if (res.stop) this.state = { ...this.state, held: null, moves: [] };
        else if (next > hi + LIMIT_EPS || next < lo - LIMIT_EPS) {
          this.state = { ...this.state, held: null };
          this.limitMsg(held.axis, next > hi ? 1 : -1, this.state.homed);
        }
        changed = true;
      }

      // File d'exécution (jog incrémental, prise d'origine, rapides, avances, actions).
      let budget = dt;
      let guard = 0;
      while (budget > 0 && guard++ < 2000) {
        // File vide pendant un job : on interprète la ligne suivante du programme.
        if (!this.state.moves.length) {
          if (!this.feedJob()) break;
          changed = true;
          continue;
        }
        const m = this.state.moves[0];
        const s = this.state;
        // FEED HOLD attend la fin du filetage ou du taraudage en cours (manuel p. 2-3, « CAUTION »).
        if ((s.feedHold || s.programStop) && m.kind !== 'jog' && !(s.feedHold && !s.programStop && m.sync)) break;
        changed = true;

        if (m.kind === 'action') {
          this.state = { ...s, moves: s.moves.slice(1) };
          m.run?.();
          continue;
        }
        if (m.kind === 'dwell') {
          const left = (m.seconds ?? 0) - budget;
          if (left <= 0) {
            budget = -left;
            this.state = { ...s, moves: s.moves.slice(1) };
          } else {
            this.state = { ...s, moves: [{ ...m, seconds: left }, ...s.moves.slice(1)] };
            budget = 0;
          }
          continue;
        }

        // Mouvement linéaire vers la cible (les axes absents ne bougent pas).
        let tgt = { x: m.x ?? s.pos.x, z: m.z ?? s.pos.z };
        if (m.kind === 'jog' || m.kind === 'home') tgt = { x: clamp(tgt.x, lim.xMin, lim.xMax), z: clamp(tgt.z, lim.zMin, lim.zMax) };
        const rate = this.moveRate(m);
        if (rate <= 0) {
          if (m.kind === 'feed' && m.feed?.perRev && !this.spindleTurning()) {
            this.msg('Avance par tour (G99) broche arrêtée : l\'axe ne peut pas avancer. Lancez la broche (S… M3) ou passez en G98 (mm/min). [manuel p. 11-27 ; arrêt = choix du simulateur]', 'error');
            this.cycleCancel();
          }
          break;
        }
        const dz = tgt.z - s.pos.z;
        const dx = tgt.x - s.pos.x;
        const dist = Math.hypot(dx, dz);
        const speed = rate / 60; // mm/s
        const step = speed * budget;
        const reached = dist <= step;
        const next = reached ? tgt : { x: s.pos.x + (dx / dist) * step, z: s.pos.z + (dz / dist) * step };
        const res = this.sweep(s.pos, next, m.kind, m.mpg ? 0 : rate, m.sync && m.feed?.perRev ? m.feed.value : 0);
        this.state = { ...this.state, pos: res.pos };
        if (m.kind === 'rapid' || m.kind === 'feed') this.addTrace(m.kind === 'rapid' ? 'r' : 'f');
        if (res.stop) {
          this.state = { ...this.state, moves: [], held: null };
          break;
        }
        if (!reached) {
          budget = 0;
          break;
        }
        budget -= dist / speed;
        this.state = { ...this.state, moves: this.state.moves.slice(1) };
        // Cible hors course (jog, prise d'origine) : on s'est arrêté sur la limite.
        if (m.x !== undefined && tgt.x !== m.x) this.limitMsg('X', m.x > tgt.x ? 1 : -1, this.state.homed);
        else if (m.z !== undefined && tgt.z !== m.z) this.limitMsg('Z', m.z > tgt.z ? 1 : -1, this.state.homed);
        if (m.kind === 'home') this.homeStepDone(m);
      }
    }

    if (changed) this.emit();
  }

  private homeStepDone(m: Move) {
    if (m.x !== undefined) {
      this.msg('Homing Z to plus limit...');
      return;
    }
    this.state = { ...this.state, homed: true };
    this.msg('Machine home set');
    this.msg('Prise d\'origine terminée : le DRO affiche maintenant la position pièce (G54) ; Alt+D bascule en position machine. [manuel p. 1-1, « DRO display » ; p. 2-7, Hot Keys]', 'help');
  }

  /** Ajoute la position actuelle de la pointe au tracé. */
  private addTrace(k: 'r' | 'f') {
    const tip = this.tipPos();
    const trace = this.state.trace;
    const last = trace[trace.length - 1];
    if (last && last.k === k && Math.abs(last.x - tip.x) < 0.02 && Math.abs(last.z - tip.z) < 0.02) return;
    const next = trace.length >= MAX_TRACE ? trace.slice(-MAX_TRACE / 2) : trace.slice();
    next.push({ ...tip, k });
    this.state = { ...this.state, trace: next };
  }

  /**
   * Déplace le chariot de `from` à `to` par petits pas en vérifiant le contact de l'outil avec
   * le mandrin et la pièce, et enlève la matière si la coupe est possible.
   * Renvoie la position atteinte et s'il faut tout arrêter.
   */
  private sweep(from: Pos, to: Pos, kind: Move['kind'], rate: number, threadLead = 0): { pos: Pos; stop: boolean } {
    const tool = this.activeTool();
    const g = tool?.g ?? { x: 0, z: 0 };
    const stock = this.state.stock;
    const d = Math.hypot(to.x - from.x, to.z - from.z);
    const n = Math.max(1, Math.ceil(d / 0.1));
    let last = from;
    for (let k = 1; k <= n; k++) {
      const p = k === n ? to : { x: from.x + ((to.x - from.x) * k) / n, z: from.z + ((to.z - from.z) * k) / n };
      const tip = { x: p.x + g.x, z: p.z + g.z };
      if (this.inChuck(tip)) {
        this.state = { ...this.state, crash: true, estop: true, spindle: { ...this.state.spindle, running: false } };
        this.msg('COLLISION outil / mandrin ! Arrêt d\'urgence simulé. Relâchez l\'arrêt d\'urgence puis dégagez l\'outil. [sécurité pédagogique du simulateur]', 'error');
        return { pos: last, stop: true };
      }
      if (tool) {
        if (holderHits(stock, tool, tip)) {
          this.state = { ...this.state, crash: true };
          this.msg('Le porte-outil heurte la pièce : la plaquette ne peut couper que sur sa longueur. Dégagez et attaquez par la face (Z) ou prenez moins de profondeur. [sécurité pédagogique du simulateur]', 'error');
          return { pos: last, stop: true };
        }
        const area = cut(stock, tool, tip, false);
        if (area > 1e-6) {
          if (!this.spindleTurning()) {
            this.state = { ...this.state, crash: true };
            this.msg('Outil contre la pièce, broche arrêtée ! Sur la machine, l\'outil casserait. [sécurité pédagogique du simulateur]', 'error');
            return { pos: last, stop: true };
          }
          if (kind === 'rapid' || kind === 'home') {
            this.state = { ...this.state, crash: true };
            this.msg('Mouvement rapide dans la matière : choc ! Les rapides (G00) servent à approcher, la coupe se fait en G01 avec une avance F. [manuel p. 11-2 ; choc = sécurité pédagogique du simulateur]', 'error');
            return { pos: last, stop: true };
          }
          if (kind === 'jog' && rate > MAX_CUT_RATE) {
            this.msg(`Avance trop rapide pour couper (${Math.round(rate)} mm/min). Passez en jog lent (tortue) ou baissez la correction d'avance. [choix du simulateur]`, 'warn');
            return { pos: last, stop: true };
          }
          if (tool.shape === 'drill' && Math.abs(tip.x) > 1) {
            this.msg('Foret décentré : il doit percer sur l\'axe (X0). Le trou sera plus grand et le foret risque de casser. [sécurité pédagogique du simulateur]', 'warn');
          }
          // Passe de filetage : le profil ne peut pas montrer une hélice ; on note la zone filetée (dessinée en dents)
          // au lieu d'enlever toute la matière jusqu'au fond du filet (choix du simulateur).
          if (threadLead > 0 && tool.shape === 'threading') markThread(stock, tip, threadLead);
          else cut(stock, tool, tip, true);
        }
      }
      last = p;
    }
    return { pos: to, stop: false };
  }

  /** La pointe est-elle dans le mandrin ? */
  private inChuck(tip: Pos): boolean {
    const st = this.settings;
    const r = Math.abs(tip.x) / 2;
    return tip.z <= 0 && tip.z >= -st.chuckLength && r <= st.chuckDia / 2;
  }

  private limitMsg(axis: Axis, dir: Dir, homed: boolean) {
    if (homed) this.msg(`${axis} axis travel limit ${dir > 0 ? '+' : '-'}`, 'warn');
    else this.msg(`407 limit (${axis}${dir > 0 ? '+' : '-'}) tripped`, 'error');
  }
}

export function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}
