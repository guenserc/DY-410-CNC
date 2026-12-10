/**
 * Cœur de la machine simulée (indépendant de l'affichage).
 * Comportements tirés du chapitre 2 du manuel opérateur (pupitre) et du chapitre 1 (prise d'origine).
 */
import { DEFAULT_SETTINGS, jogIncrementMm, Range, Settings } from './settings';

export type Axis = 'X' | 'Z';
export type Dir = 1 | -1;
export type Screen = 'home' | 'main' | 'setup' | 'shutdown' | 'off';
export type MsgKind = 'info' | 'warn' | 'error' | 'help';

export interface Message {
  id: number;
  text: string;
  kind: MsgKind;
}

export interface Pos {
  /** Diamètre (mm) de la pointe d'outil, compté depuis l'axe de broche. */
  x: number;
  /** Position Z (mm) de la pointe d'outil, comptée depuis la face du mandrin. */
  z: number;
}

interface Move {
  kind: 'jog' | 'home' | 'rapid';
  axis: Axis;
  target: number;
  rate: number; // mm/min
}

export type JogMult = 1 | 10 | 100;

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
    /** Vitesse programmée (mot S). */
    commandedS: number;
    range: Range;
    /** Vitesse réelle (rampe d'accélération), tr/min. */
    actualRpm: number;
    /** Angle de rotation pour l'animation, degrés. */
    angle: number;
  };
  coolant: { auto: boolean; flood: boolean; mist: boolean };
  doorOpen: boolean;
  /** Origine pièce G54 : position machine (pointe d'outil) du zéro pièce. */
  workZero: Pos;
  tool: string;
  messages: Message[];
  prompt: string;
  /** Fenêtre d'information temporaire (Alt+V, etc.). */
  popup: string | null;
  /** Dernier choc détecté (pour l'affichage). */
  crash: boolean;
}

const LIMIT_EPS = 1e-6;

let msgId = 1;

export function initialState(settings: Settings = DEFAULT_SETTINGS): MachineState {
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
    workZero: { x: 0, z: settings.stockStickout },
    tool: 'T0101',
    messages: [],
    prompt: 'Press CYCLE START to home machine',
    popup: null,
    crash: false,
  };
}

export type Listener = () => void;

export class Machine {
  state: MachineState;
  settings: Settings;
  private listeners = new Set<Listener>();
  private version = 0;

  constructor(settings: Settings = DEFAULT_SETTINGS) {
    this.settings = settings;
    this.state = initialState(settings);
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
  private set(patch: Partial<MachineState>) {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  setSettings(s: Settings) {
    this.settings = s;
    this.state = { ...this.state, workZero: { x: 0, z: s.stockStickout } };
    this.clampSpindle();
    this.emit();
  }

  // ---------- messages ----------
  msg(text: string, kind: MsgKind = 'info') {
    const messages = [...this.state.messages, { id: msgId++, text, kind }].slice(-30);
    this.set({ messages });
  }
  clearPopup() {
    this.set({ popup: null });
  }

  // ---------- états dérivés ----------
  get busy(): boolean {
    return this.state.moves.some((m) => m.kind !== 'jog');
  }
  get isMoving(): boolean {
    return this.state.moves.length > 0 || this.state.held !== null;
  }
  get jogIncrement(): number {
    return jogIncrementMm(this.settings.units, this.state.jog.mult);
  }

  /** Vitesse broche affichée (consigne), tr/min. */
  spindleTarget(): number {
    const sp = this.state.spindle;
    const r = this.settings.spindleRanges[sp.range];
    if (sp.auto) {
      if (sp.commandedS <= 0) return 0;
      return clamp((sp.commandedS * sp.autoOverride) / 100, r.min, r.max);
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
    const { pos, homed, droMachine, workZero, powerOnPos } = this.state;
    if (!homed) return { x: pos.x - powerOnPos.x, z: pos.z - powerOnPos.z };
    if (droMachine) return { x: pos.x - this.settings.xMaxDia, z: pos.z - this.settings.zMax };
    return { x: pos.x - workZero.x, z: pos.z - workZero.z };
  }
  /** Distance restante du mouvement en cours, mm. */
  distanceToGo(): Pos {
    const m = this.state.moves[0];
    const d = { x: 0, z: 0 };
    if (!m) return d;
    if (m.axis === 'X') d.x = m.target - this.state.pos.x;
    else d.z = m.target - this.state.pos.z;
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
    return true;
  }

  private jogRate(): number {
    const base = this.state.jog.fast ? this.settings.jogFast : this.settings.jogSlow;
    return (base * this.state.feedOverride) / 100;
  }

  /** Appui sur une touche de jog (X+, X−, Z+, Z−). */
  jogPress(axis: Axis, dir: Dir) {
    if (!this.canJog()) return;
    if (this.state.feedOverride === 0) this.msg('Correction d\'avance à 0 % : l\'axe ne bouge pas. [manuel p. 2-2, « Feedrate Override » ; jog proportionnel = choix du simulateur]', 'help');
    if (this.state.jog.incremental) {
      const from = this.pendingTarget(axis);
      this.queueMove({ kind: 'jog', axis, target: from + dir * this.jogIncrement, rate: this.jogRate() });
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
    const from = this.pendingTarget(mpgAxis);
    this.queueMove({ kind: 'jog', axis: mpgAxis, target: from + dir * this.jogIncrement, rate: this.settings.jogFast });
  }

  private pendingTarget(axis: Axis): number {
    const last = [...this.state.moves].reverse().find((m) => m.axis === axis);
    return last ? last.target : axis === 'X' ? this.state.pos.x : this.state.pos.z;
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
    if (s.feedHold) {
      this.set({ feedHold: false });
      this.msg('Feed hold off');
      return;
    }
    if (this.busy) return;
    if (s.screen === 'home' || (s.screen === 'main' && !s.homed)) {
      this.startHoming();
      return;
    }
    if (s.screen === 'main') {
      this.msg('No job loaded', 'warn');
      this.msg('Chargement et exécution de programmes : phase 3 du simulateur. [manuel p. 2-2, « Cycle Start »]', 'help');
    }
  }

  private startHoming() {
    const st = this.settings;
    this.set({
      screen: 'main',
      held: null,
      moves: [
        { kind: 'home', axis: 'X', target: st.xMaxDia, rate: st.homingRate },
        { kind: 'home', axis: 'Z', target: st.zMax, rate: st.homingRate },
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
    const wasBusy = this.busy || s.moves.length > 0;
    this.set({
      moves: [],
      held: null,
      feedHold: false,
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
    if (!s.homed) {
      this.msg('TOOL CHECK : faites d\'abord la prise d\'origine (le point G28 est défini par rapport à l\'origine machine). [manuel p. 2-3, « Tool Check »]', 'help');
      return;
    }
    if (this.busy) return;
    const st = this.settings;
    // Retour au point G28 (origine machine) : X d'abord pour dégager l'outil, puis Z.
    this.set({
      held: null,
      moves: [
        { kind: 'rapid', axis: 'X', target: st.xMaxDia, rate: st.rapidRate },
        { kind: 'rapid', axis: 'Z', target: st.zMax, rate: st.rapidRate },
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
    this.set({
      estop: true,
      moves: [],
      held: null,
      feedHold: false,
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
    this.clampSpindle();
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
  private clampSpindle() {
    /* les bornes de gamme sont appliquées dans spindleTarget() */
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
    if (open && this.settings.doorInterlock && this.spindleTurning()) {
      this.set({ spindle: { ...this.state.spindle, running: false, paused: false }, moves: [], held: null });
      this.msg('Porte ouverte : broche et mouvements arrêtés. [réglage du simulateur : comportement réel inconnu]', 'warn');
    }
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
    if (this.busy) return this.cycleCancel();
    if (s.screen === 'home') {
      this.set({ screen: 'main', prompt: 'Press CYCLE START to home machine' });
      this.msg('Machine not homed', 'warn');
      return;
    }
    if (s.screen === 'setup' || s.screen === 'shutdown') this.setScreen('main');
  }
  powerOff() {
    this.set({ screen: 'off', moves: [], held: null, spindle: { ...this.state.spindle, running: false } });
  }
  powerOn() {
    const st = initialState(this.settings);
    this.state = { ...st, pos: this.state.pos, powerOnPos: { ...this.state.pos } };
    this.msg('Simulateur pédagogique : appuyez sur CYCLE START pour la prise d\'origine. [manuel p. 1-4, « Machine Home »]', 'help');
  }

  // ---------- simulation ----------
  /** Avance la simulation de dt secondes. */
  tick(dt: number) {
    if (dt <= 0) return;
    const s = this.state;
    let changed = false;
    const pos = { ...s.pos };
    let moves = s.moves;
    let held = s.held;
    let homed = s.homed;
    const st = this.settings;

    // Broche : rampe vers la consigne.
    const target = this.spindleTurning() ? this.spindleTarget() : 0;
    let sp = s.spindle;
    if (sp.actualRpm !== target || sp.actualRpm > 0) {
      const accel = 3000 * dt; // tr/min par seconde
      const rpm = sp.actualRpm < target ? Math.min(target, sp.actualRpm + accel) : Math.max(target, sp.actualRpm - accel);
      const sign = sp.dir === 'cw' ? 1 : -1;
      sp = { ...sp, actualRpm: rpm, angle: (sp.angle + sign * rpm * 6 * dt) % 360 };
      changed = true;
    }

    if (!s.estop && s.screen !== 'off') {
      const lim = { xMin: st.xMinDia, xMax: st.xMaxDia, zMin: st.zMin, zMax: st.zMax };
      // Jog continu.
      if (held) {
        const v = (this.jogRate() / 60) * dt * held.dir;
        const key = held.axis === 'X' ? 'x' : 'z';
        const next = pos[key] + v;
        const lo = held.axis === 'X' ? lim.xMin : lim.zMin;
        const hi = held.axis === 'X' ? lim.xMax : lim.zMax;
        pos[key] = clamp(next, lo, hi);
        if (next > hi + LIMIT_EPS || next < lo - LIMIT_EPS) {
          held = null;
          this.limitMsg(key === 'x' ? 'X' : 'Z', next > hi ? 1 : -1, homed);
        }
        changed = true;
      }
      // Mouvements en file (jog incrémental, prise d'origine, rapides).
      let budget = dt;
      while (moves.length && budget > 0) {
        const m = moves[0];
        if (s.feedHold && m.kind !== 'jog') break;
        const key = m.axis === 'X' ? 'x' : 'z';
        const lo = m.axis === 'X' ? lim.xMin : lim.zMin;
        const hi = m.axis === 'X' ? lim.xMax : lim.zMax;
        const tgt = clamp(m.target, lo, hi);
        const dist = tgt - pos[key];
        const speed = m.rate / 60; // mm/s
        if (speed <= 0) break;
        const step = speed * budget;
        if (Math.abs(dist) <= step) {
          pos[key] = tgt;
          budget -= Math.abs(dist) / speed;
          moves = moves.slice(1);
          if (tgt !== m.target) this.limitMsg(m.axis, m.target > hi ? 1 : -1, homed);
          if (m.kind === 'home') {
            if (m.axis === 'X') this.msg('Homing Z to plus limit...');
            else {
              homed = true;
              this.msg('Machine home set');
              this.msg('Prise d\'origine terminée : le DRO affiche maintenant la position pièce (G54) ; Alt+D bascule en position machine. [manuel p. 1-1, « DRO display » ; p. 2-7, Hot Keys]', 'help');
            }
          }
        } else {
          pos[key] += Math.sign(dist) * step;
          budget = 0;
        }
        changed = true;
      }
    }

    if (!changed) return;
    this.state = { ...this.state, pos, moves, held, homed, spindle: sp };
    this.checkCollision();
    this.emit();
  }

  private limitMsg(axis: Axis, dir: Dir, homed: boolean) {
    if (homed) this.msg(`${axis} axis travel limit ${dir > 0 ? '+' : '-'}`, 'warn');
    else this.msg(`407 limit (${axis}${dir > 0 ? '+' : '-'}) tripped`, 'error');
  }

  /** Contact de la pointe d'outil avec le mandrin ou le brut. */
  private checkCollision() {
    const st = this.settings;
    const { pos } = this.state;
    const r = Math.abs(pos.x) / 2;
    const inChuck = pos.z <= 0 && pos.z >= -st.chuckLength && r <= st.chuckDia / 2;
    const inStock = pos.z <= st.stockStickout && pos.z >= 0 && r <= st.stockDia / 2;
    if (!inChuck && !inStock) {
      if (this.state.crash) this.state = { ...this.state, crash: false };
      return;
    }
    if (this.state.crash) return;
    const stop = { moves: [], held: null, crash: true };
    if (inChuck) {
      this.state = { ...this.state, ...stop, estop: true, spindle: { ...this.state.spindle, running: false } };
      this.msg('COLLISION outil / mandrin ! Arrêt d\'urgence simulé. Relâchez l\'arrêt d\'urgence puis dégagez l\'outil. [sécurité pédagogique du simulateur]', 'error');
    } else if (this.spindleTurning()) {
      this.state = { ...this.state, ...stop };
      this.msg('Outil au contact de la pièce. L\'enlèvement de matière arrive en phase 2 : dégagez l\'outil. [simulateur]', 'warn');
    } else {
      this.state = { ...this.state, ...stop };
      this.msg('Outil contre la pièce, broche arrêtée ! Sur la machine, l\'outil casserait. [sécurité pédagogique du simulateur]', 'error');
    }
  }
}

export function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}
