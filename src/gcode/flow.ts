/**
 * Déroulement d'un programme : ordre des lignes, sous-programmes M98/M99 et sauts des cycles G71-G73.
 *
 * Règles du manuel :
 *  - M98 Pxxxx Lrrrr appelle le sous-programme xxxx, répété rrrr fois ; jusqu'à 20 niveaux d'appels
 *    (manuel p. 12-7, « M98 - Call Subprogram ») ;
 *  - un sous-programme se termine par M99 ; sans M99, la fin du fichier en tient lieu ; M99 dans le
 *    programme principal = fin du programme (p. 12-7, « M99 ») ;
 *  - un sous-programme O9100 à O9999 peut être écrit DANS le programme principal, de la ligne Oxxxx au
 *    M99 suivant : ces lignes ne sont pas exécutées au passage, seulement lors d'un M98 ; la définition
 *    doit être placée AVANT l'appel (p. 10-2 « O - Program Number » et p. 12-7) ;
 *  - un autre numéro appelle le fichier Oxxxx.cnc (p. 12-7) : ici, un programme enregistré de ce nom.
 *
 * Après G71, G72 ou G73, le programme reprend après le dernier bloc du profil (bloc Q) : voir
 * docs/relecture-phase4.md (interprétation, le manuel ne le dit pas en toutes lettres).
 */
import { GcodeError, parseLine } from './parser';

/** Ce que l'interpréteur peut voir du programme pour les cycles G70-G73 (blocs N cités par P et Q). */
export interface ProgramView {
  lines: string[];
  /** Index de la ligne en cours dans `lines`. */
  line: number;
  /** Index de la ligne qui porte le numéro de bloc N, ou null. */
  findN(n: number): number | null;
  /**
   * Variables #1 à #33 du niveau en cours (p. 10-5) : arguments d'un G65, ou variables locales du programme.
   * Un sous-programme M98 partage celles de l'appelant ; une macro G65 a les siennes. [choix du simulateur]
   */
  locals?: Record<number, number>;
}

/** Demande de changement de déroulement, rendue par l'interpréteur après une ligne. */
export type Flow =
  | { kind: 'goto'; line: number }
  /** M98 (sans args) ou G65 (avec args : nouvelles variables #1-#33, p. 11-11). `program` = numéro ou nom de fichier. */
  | { kind: 'call'; program: number | string; repeat: number; args?: Record<number, number> }
  | { kind: 'return' };

/** Un sous-programme connu : ses lignes et l'index de sa première ligne utile. */
interface SubDef {
  lines: string[];
  start: number;
  /** Pour un sous-programme intégré : index de la ligne Oxxxx dans le programme principal. */
  definedAt?: number;
  /** Nom affiché dans les messages. */
  name: string;
}

interface Frame {
  def: SubDef | null; // null = programme principal
  lines: string[];
  index: number;
  /** Répétitions restantes (M98 L). */
  repeat: number;
  /** Variables #1-#33 de ce niveau. */
  locals: Record<number, number>;
}

/** Ligne prête à être interprétée. */
export interface NextLine {
  text: string;
  /** Index de la ligne dans son fichier. */
  index: number;
  /** Ligne à surligner dans le programme principal (la ligne elle-même, ou l'appel M98 pour un fichier externe). */
  display: number;
  /** Ligne du programme principal en cours (l'appel M98 tant qu'on est dans un sous-programme) : pour F1 Resume. */
  mainLine: number;
  /** Vrai si la ligne appartient à un sous-programme. */
  inSub: boolean;
  view: ProgramView;
}

/** Profondeur maximale d'appels (p. 12-7). */
export const MAX_NESTING = 20;

/** Numéro de bloc N en tête de ligne (après un éventuel « / »), ou null. */
export function blockNumber(line: string): number | null {
  const m = /^\s*\/?\s*N\s*(\d+)/i.exec(line);
  return m ? Number(m[1]) : null;
}

/** Numéro de programme O en tête de ligne, ou null. */
export function programNumber(line: string): number | null {
  const m = /^\s*O\s*(\d+)/i.exec(line.split(';')[0]);
  return m ? Number(m[1]) : null;
}

/** La ligne contient-elle le mot M99 ? (commentaires exclus ; une ligne illisible compte comme « non ») */
function hasM99(line: string): boolean {
  try {
    return parseLine(line).words.some((w) => w.letter === 'M' && w.value === 99);
  } catch {
    // Ligne avec variables ou IF : on cherche le mot M99 dans le texte.
    return /(^|[^A-Z0-9.])M\s*0*99(?![0-9.])/i.test(line.split(';')[0]);
  }
}

/**
 * Repère les sous-programmes intégrés O9100-O9999 : ligne Oxxxx jusqu'au M99 suivant (p. 10-2).
 * Renvoie les définitions et, pour le programme principal, les plages de lignes à ne pas exécuter au passage.
 */
export function scanEmbedded(lines: string[]): { subs: Map<number, SubDef>; skip: Map<number, number> } {
  const subs = new Map<number, SubDef>();
  const skip = new Map<number, number>();
  for (let i = 0; i < lines.length; i++) {
    const o = programNumber(lines[i]);
    if (o === null || o < 9100 || o > 9999) continue;
    let end = i + 1;
    while (end < lines.length && !hasM99(lines[end])) end++;
    subs.set(o, { lines, start: i + 1, definedAt: i, name: `O${o}` });
    skip.set(i, Math.min(end, lines.length - 1));
    i = end;
  }
  return { subs, skip };
}

/** Lecteur de programme : rend les lignes dans l'ordre d'exécution. */
export class ProgramRunner {
  private stack: Frame[];
  private embedded: Map<number, SubDef>;
  private skip: Map<number, number>;
  private nIndex = new Map<string[], Map<number, number>>();

  /**
   * @param main    lignes du programme principal
   * @param start   première ligne à exécuter (0 = début ; Search/Resume)
   * @param skips   saut de bloc « / » actif (lignes commençant par « / » ignorées)
   * @param loadSub charge un sous-programme externe (fichier Oxxxx.cnc), ou null s'il n'existe pas
   */
  constructor(
    public readonly main: string[],
    start: number,
    private skips: boolean,
    private loadSub: (n: number | string) => string[] | null = () => null,
  ) {
    const { subs, skip } = scanEmbedded(main);
    this.embedded = subs;
    this.skip = skip;
    this.stack = [{ def: null, lines: main, index: start, repeat: 0, locals: {} }];
  }

  /** Profondeur actuelle (0 = programme principal). */
  get depth(): number {
    return this.stack.length - 1;
  }

  /** Ligne suivante à interpréter, ou null à la fin du programme principal. */
  next(): NextLine | null {
    for (let guard = 0; guard < 1_000_000; guard++) {
      const f = this.stack[this.stack.length - 1];
      if (f.index >= f.lines.length) {
        // Fin de fichier : fin du programme, ou M99 implicite d'un sous-programme (p. 12-7).
        if (!this.endOfSub()) return null;
        continue;
      }
      const i = f.index++;
      // Programme principal : on saute les définitions de sous-programmes intégrés (p. 10-2).
      if (f.def === null && this.skip.has(i)) {
        f.index = this.skip.get(i)! + 1;
        continue;
      }
      const raw = f.lines[i];
      const t = raw.trimStart();
      let text = raw;
      if (t.startsWith('/')) {
        if (this.skips) continue;
        text = t.slice(1);
      }
      return { text, index: i, display: this.displayLine(), mainLine: this.stack[0].index - 1, inSub: f.def !== null, view: this.view(f, i) };
    }
    return null;
  }

  /** Ligne à surligner : la plus profonde qui appartient au fichier principal. */
  private displayLine(): number {
    for (let k = this.stack.length - 1; k >= 0; k--) {
      const f = this.stack[k];
      if (f.lines === this.main) return f.index - 1;
    }
    return this.stack[0].index - 1;
  }

  private view(f: Frame, line: number): ProgramView {
    return { lines: f.lines, line, findN: (n) => this.findN(f.lines, n), locals: f.locals };
  }

  private findN(lines: string[], n: number): number | null {
    let idx = this.nIndex.get(lines);
    if (!idx) {
      idx = new Map();
      lines.forEach((l, i) => {
        const b = blockNumber(l);
        if (b !== null && !idx!.has(b)) idx!.set(b, i);
      });
      this.nIndex.set(lines, idx);
    }
    return idx.get(n) ?? null;
  }

  /** Fin d'un sous-programme : répétition suivante ou retour à l'appelant. Faux = fin du programme principal. */
  private endOfSub(): boolean {
    const f = this.stack[this.stack.length - 1];
    if (f.def === null) return false;
    if (f.repeat > 0) {
      f.repeat--;
      f.index = f.def.start;
      return true;
    }
    this.stack.pop();
    return true;
  }

  /**
   * Applique la demande de l'interpréteur pour la ligne qui vient d'être exécutée.
   * Renvoie false si le programme est terminé (M99 dans le programme principal, p. 12-7).
   * Lève une GcodeError si l'appel est impossible.
   */
  apply(flow: Flow, from: NextLine): boolean {
    const f = this.stack[this.stack.length - 1];
    switch (flow.kind) {
      case 'goto':
        f.index = flow.line;
        return true;
      case 'return':
        if (f.def === null) return false;
        // M99 = fin de cette exécution du sous-programme (les répétitions L continuent).
        f.index = f.lines.length;
        return true;
      case 'call': {
        if (this.stack.length > MAX_NESTING) {
          throw new GcodeError(null, 'Too many nested subprograms', `Plus de ${MAX_NESTING} niveaux d'appels de sous-programmes. [manuel p. 12-7]`);
        }
        const def = this.findSub(flow.program, from);
        if (flow.repeat < 1) return true; // L0 : aucun passage
        // G65 : nouvelles variables #1-#33 = arguments ; M98 : celles de l'appelant (p. 10-5, 11-11).
        const locals = flow.args ? { ...flow.args } : f.locals;
        this.stack.push({ def, lines: def.lines, index: def.start, repeat: Math.round(flow.repeat) - 1, locals });
        return true;
      }
    }
  }

  private findSub(n: number | string, from: NextLine): SubDef {
    // G65 "fichier.cnc" : un programme enregistré de ce nom (p. 11-11).
    if (typeof n === 'string') {
      const file = this.loadSub(n);
      if (file) return { lines: file, start: 0, name: n };
      throw new GcodeError(null, `Macro ${n} not found`, `Macro « ${n} » introuvable : enregistrez un programme de ce nom (F2 Load Job). [manuel p. 11-11]`);
    }
    const emb = this.embedded.get(n);
    if (emb) {
      // La définition doit précéder l'appel (p. 12-7, « NOTE »). On compare dans le programme principal.
      if (emb.definedAt !== undefined && emb.definedAt > from.mainLine && !from.inSub) {
        throw new GcodeError(null, `Subprogram O${n} defined after call`, `Le sous-programme O${n} est écrit après son appel : placez le bloc O${n} … M99 AVANT la ligne M98. [manuel p. 12-7, « NOTE »]`);
      }
      return emb;
    }
    const ext = this.loadSub(n);
    if (ext) return { lines: ext, start: 0, name: `O${String(n).padStart(4, '0')}.cnc` };
    throw new GcodeError(null, `Subprogram O${String(n).padStart(4, '0')} not found`, `Sous-programme introuvable : écrivez-le dans ce programme (O${n} … M99, avant l'appel, numéros 9100 à 9999) ou enregistrez un programme nommé O${String(n).padStart(4, '0')}.cnc. [manuel p. 10-2 et 12-7]`);
  }
}
