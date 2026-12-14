/**
 * « Marche à blanc » d'un programme : on l'interprète en entier sans bouger la machine.
 *
 * Sert à trois choses, comme sur la vraie commande :
 *  1. F8 Graph : tracer la trajectoire de l'outil avant d'usiner (manuel p. 3-4 et 3-5) ;
 *  2. F4 Time Estimation : estimer la durée d'usinage, sans les changements d'outil (manuel p. 3-4) ;
 *  3. vérifier le programme avant CYCLE START (la commande « traite » le programme puis demande un
 *     second CYCLE START, manuel p. 2-2), et retrouver l'état du programme (outil, vitesse, modes)
 *     à une ligne donnée pour F1 Resume Job et F2 Search (manuel chap. 6, « Run menu »).
 */
import { Action, Context, Interpreter, ProgState } from './interpreter';
import { GcodeError } from './parser';
import { ProgramRunner } from './flow';
import type { Pos } from '../machine/machine';
import type { Range } from '../machine/settings';
import { MM_PER_IN } from '../machine/settings';
import { physicalTool, totalOffset } from '../machine/tools';

/** Un trait de la trajectoire, en position réelle de la pointe d'outil (mm, X en diamètre). */
export interface PathSeg {
  from: Pos;
  to: Pos;
  rapid: boolean;
  /** Index de la ligne du programme (0 = première ligne). */
  line: number;
  /** Filetage ou taraudage (mouvement lié à la broche). */
  sync?: boolean;
  /**
   * Couleur choisie par M1000-M1015 pour les mouvements d'avance (0 = M1000 … 15 = M1015).
   * Absente = couleur par défaut du simulateur. Les rapides G0 gardent toujours leur couleur (p. 12-16).
   */
  color?: number;
}

/** Couleurs du tableau p. 12-16 (M1000 = index 0 … M1015 = index 15), en valeurs CSS. */
export const GRAPH_COLORS = [
  'black', 'navy', 'green', 'teal', 'orange', 'blue', 'lime', 'aqua',
  'maroon', 'purple', 'olive', 'gray', 'red', 'fuchsia', 'yellow', 'white',
];

/** Ce que le programme a demandé jusqu'à une ligne donnée (pour reprendre au milieu). */
export interface Snapshot {
  /** Vitesse programmée S (tr/min en G97, m/min en G96). */
  s: number;
  spindle: 'cw' | 'ccw' | 'stop';
  coolant: { flood: boolean; mist: boolean };
  range: Range;
}

export interface LineError {
  line: number;
  error: GcodeError;
}

export interface DryRunResult {
  segs: PathSeg[];
  /** Première erreur rencontrée (le programme s'arrête là), ou null. */
  error: LineError | null;
  warnings: { line: number; text: string }[];
  /** Index de la ligne où la marche s'est arrêtée (M2/M30, fin du fichier ou `until`). */
  endLine: number;
  /** Durée estimée, en secondes (rapides, avances et temporisations ; sans changements d'outil). */
  seconds: number;
  /** État de l'interpréteur à l'arrêt (modes, outil, repère, position). */
  state: ProgState;
  snapshot: Snapshot;
}

export interface DryRunOptions {
  /** Saut de bloc actif : les lignes commençant par « / » sont ignorées (manuel chap. 6, F4 /Skips). */
  skips: boolean;
  /** S'arrêter avant d'exécuter cette ligne (index 0..n). Par défaut : jusqu'à la fin. */
  until?: number;
  /** Gamme de broche au départ (pour estimer les vitesses). */
  range: Range;
  rapidRate: number;
  /** Charge un sous-programme externe Oxxxx.cnc (M98, manuel p. 12-7). */
  loadSub?: (n: number | string) => string[] | null;
}

/**
 * Prépare une ligne avant l'interpréteur : gère le saut de bloc « / » en début de ligne.
 * Renvoie null si la ligne doit être sautée.
 */
export function prepareLine(raw: string, skips: boolean): string | null {
  const t = raw.trimStart();
  if (t.startsWith('/')) return skips ? null : t.slice(1);
  return raw;
}

/** Interprète tout le programme sans rien bouger. */
export function dryRun(lines: string[], ctx: Context, start: ProgState, opts: DryRunOptions): DryRunResult {
  const st: ProgState = structuredClone(start);
  const interp = new Interpreter(ctx, st);
  const segs: PathSeg[] = [];
  const warnings: { line: number; text: string }[] = [];
  const snap: Snapshot = { s: 0, spindle: 'stop', coolant: { flood: false, mist: false }, range: opts.range };
  const stations = ctx.settings.toolStations;
  let seconds = 0;
  let tool = st.tool;
  /** Couleur du tracé d'avance en cours (M1000-M1015), undefined = défaut. */
  let color: number | undefined;
  const until = Math.min(opts.until ?? lines.length, lines.length);

  /** Pointe réelle de l'outil `tool` pour une position du chariot. */
  const tip = (p: Pos): Pos => {
    const g = physicalTool(tool, stations)?.g ?? { x: 0, z: 0 };
    return { x: p.x + g.x, z: p.z + g.z };
  };

  /** Vitesse de broche estimée (tr/min) pour une position du chariot. */
  const rpm = (p: Pos): number => {
    const r = ctx.settings.spindleRanges[snap.range];
    if (snap.spindle === 'stop' || snap.s <= 0) return 0;
    let v = snap.s;
    if (st.modal.css) {
      const o = ctx.wcs[st.modal.wcs] ?? { x: 0, z: 0 };
      const off = totalOffset(ctx.library, st.offset);
      const d = Math.abs(p.x - o.x - st.shift.x - off.x); // diamètre programmé, mm
      const dUnit = st.modal.units === 'in' ? d / MM_PER_IN : d;
      const k = st.modal.units === 'in' ? 12 : 1000;
      v = dUnit > 1e-3 ? (snap.s * k) / (Math.PI * dUnit) : Infinity;
      if (st.modal.maxRpm > 0) v = Math.min(v, st.modal.maxRpm);
    }
    return Math.min(r.max, Math.max(r.min, v));
  };

  // Le lecteur suit l'ordre réel d'exécution : sous-programmes M98/M99, sauts après G71-G73 (flow.ts).
  const runner = new ProgramRunner(lines, 0, opts.skips, opts.loadSub);
  let i = 0;
  let blocks = 0;
  for (;;) {
    const nl = runner.next();
    if (!nl) {
      i = lines.length;
      break;
    }
    i = nl.display;
    if (!nl.inSub && nl.index >= until) {
      i = nl.index;
      break;
    }
    // Garde-fou : un sous-programme qui s'appelle lui-même sans fin, par exemple.
    if (++blocks > 200000) {
      return { segs, error: { line: i, error: new GcodeError(null, 'Program too long', 'Plus de 200 000 blocs exécutés : le programme tourne-t-il en boucle (M98 qui se rappelle) ? [choix du simulateur]') }, warnings, endLine: i, seconds, state: st, snapshot: snap };
    }
    let actions: Action[];
    const before = { ...st.pos };
    try {
      interp.setProgram(nl.view);
      actions = interp.block(nl.text);
      if (interp.flow && !runner.apply(interp.flow, nl)) actions.push({ type: 'end' });
    } catch (e) {
      if (!(e instanceof GcodeError)) throw e;
      return { segs, error: { line: i, error: e }, warnings, endLine: i, seconds, state: st, snapshot: snap };
    }
    interp.warnings.forEach((w) => warnings.push({ line: i, text: w }));

    let from = before;
    let ended = false;
    for (const a of actions) {
      switch (a.type) {
        case 'move': {
          const to = { x: a.x, z: a.z };
          const seg: PathSeg = { from: tip(from), to: tip(to), rapid: a.rapid, line: i };
          if (a.sync) seg.sync = true;
          if (!a.rapid && color !== undefined) seg.color = color;
          segs.push(seg);
          const dist = Math.hypot(to.x - from.x, to.z - from.z);
          if (a.rapid) seconds += (dist / opts.rapidRate) * 60;
          else if (a.feed) {
            const perMin = a.feed.perRev ? a.feed.value * rpm(to) : a.feed.value;
            if (perMin > 0) seconds += (dist / perMin) * 60;
          }
          from = to;
          break;
        }
        case 'dwell':
          seconds += a.seconds;
          break;
        case 'tool':
          tool = a.tool;
          break;
        case 'speed':
          snap.s = a.s;
          break;
        case 'spindle':
          snap.spindle = a.dir;
          break;
        case 'coolant':
          snap.coolant = a.what === 'off' ? { flood: false, mist: false } : { ...snap.coolant, [a.what]: true };
          break;
        case 'range':
          snap.range = a.range;
          break;
        case 'graphColor':
          color = a.color;
          break;
        case 'prompt':
          // Vérification ou estimation : une saisie (INPUT, M224) attend l'opérateur ; la suite dépend de sa
          // réponse, on s'arrête là (choix du simulateur ; en F8 Graph, l'interpréteur refuse déjà, p. 10-10).
          if (a.prompt.kind === 'input' || a.prompt.kind === 'm224') {
            warnings.push({ line: i, text: `Saisie de l'opérateur (#${a.prompt.varNo}) : les lignes suivantes seront vérifiées pendant l'exécution. [manuel p. 10-10]` });
            ended = true;
          }
          break;
        case 'end':
          ended = true;
          break;
        default:
          break;
      }
    }
    if (ended) {
      i = nl.mainLine + 1;
      break;
    }
  }
  return { segs, error: null, warnings, endLine: i, seconds, state: st, snapshot: snap };
}

/**
 * Trouve la ligne demandée par F2 Search (manuel chap. 6, « F2 - Search ») :
 *  - « 25 »   = 25e ligne du fichier (la première ligne porte le numéro 1) ;
 *  - « N150 » = ligne qui porte le numéro de bloc N150 ;
 *  - « T3 » ou « T0303 » = première ligne qui appelle l'outil 3.
 * Renvoie l'index de ligne (0 = première) ou null si rien ne correspond.
 */
export function searchLine(lines: string[], query: string): number | null {
  const q = query.trim().toUpperCase();
  let m = /^(\d+)$/.exec(q);
  if (m) {
    const n = Number(m[1]);
    return n >= 1 && n <= lines.length ? n - 1 : null;
  }
  m = /^N\s*(\d+)$/.exec(q);
  if (m) {
    const n = Number(m[1]);
    const i = lines.findIndex((l) => {
      const b = /^\s*\/?\s*N\s*(\d+)/i.exec(l);
      return b !== null && Number(b[1]) === n;
    });
    return i >= 0 ? i : null;
  }
  m = /^T\s*(\d+)$/.exec(q);
  if (m) {
    // T3 = outil 3 ; T0303 = outil 3 (les deux derniers chiffres sont le correcteur, manuel p. 10-2).
    const v = Number(m[1]);
    const want = m[1].length > 2 ? Math.floor(v / 100) : v;
    const i = lines.findIndex((l) => {
      const code = l.split(';')[0];
      if (code.trimStart().startsWith(':')) return false;
      const t = /T\s*(\d+)/i.exec(code);
      return t !== null && Math.floor(Number(t[1]) / 100) === want;
    });
    return i >= 0 ? i : null;
  }
  return null;
}

/** Durée lisible, ex. « 3 min 25 s ». */
export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const min = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h} h ${String(min).padStart(2, '0')} min`;
  if (min > 0) return `${min} min ${String(sec).padStart(2, '0')} s`;
  return `${sec} s`;
}
