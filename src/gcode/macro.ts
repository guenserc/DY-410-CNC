/**
 * Variables, expressions et instructions de macro de CNC11.
 *
 * Sources :
 *  - expressions entre crochets, opérateurs et fonctions : manuel p. 10-4 ;
 *  - substitution « $ » (code ASCII à la place d'une lettre) : p. 10-4 ;
 *  - variables « # » (utilisateur, système, arguments de macro) et affectation « = » : p. 10-5 à 10-8 ;
 *  - GOTO, IF … THEN … ELSE, INPUT : p. 10-9 et 10-10 ;
 *  - arrondi des comparaisons : paramètre 144, p. 14-26 ;
 *  - G65 (appel de macro avec arguments) : p. 11-11 ;
 *  - M200 / M201 / M224 / M225 (messages et saisies à l'opérateur) : p. 12-14.
 *
 * Ce module ne connaît pas la machine : il lit et écrit les variables par une interface `VarEnv`
 * fournie par l'interpréteur (interpreter.ts), qui sait ce que vaut #5041, #10001, etc.
 *
 * Il transforme une ligne de programme en une liste de mots ordinaires (G01, X25…) dont les valeurs sont
 * déjà calculées, plus les demandes de macro de la ligne (saut GOTO, saisie INPUT, message M200…).
 * Les affectations (« #100 = … ») sont faites pendant la lecture, dans l'ordre de la ligne.
 */
import { GcodeError, Word } from './parser';

/** Valeur d'une variable : nombre, ou texte pour les variables #300 à #399 (p. 10-5). */
export type VarValue = number | string;

/** Accès aux variables, fourni par l'interpréteur. */
export interface VarEnv {
  /** Valeur de la variable n. Lève une GcodeError si elle n'existe pas dans le simulateur. */
  get(n: number): VarValue;
  /** Écrit la variable n. Lève une GcodeError si elle est en lecture seule. */
  set(n: number, v: VarValue): void;
  /** Paramètre 144 : nombre de décimales comparées par EQ, NE, LT… ; 0 = pas d'arrondi (p. 14-26). */
  rounding: number;
}

/**
 * Lettre d'argument de macro → numéro de variable (tableau p. 10-5 et texte de G65 p. 11-11) :
 * A-C = #1-3, I-K = #4-6, D-F = #7-9, H = #11, M = #13, Q-R = #17-18, S-U = #19-21, V-X = #22-24, Y-Z = #25-26.
 * G, L, N, O, P ne sont pas des arguments (p. 11-11).
 */
export const ARG_VARS: Record<string, number> = {
  A: 1, B: 2, C: 3, I: 4, J: 5, K: 6, D: 7, E: 8, F: 9, H: 11, M: 13,
  Q: 17, R: 18, S: 19, T: 20, U: 21, V: 22, W: 23, X: 24, Y: 25, Z: 26,
};

/** Demande de message ou de saisie faite par M200, M201, M224 ou M225 (p. 12-14), ou par INPUT (p. 10-10). */
export interface OperatorPrompt {
  kind: 'input' | 'm200' | 'm201' | 'm224' | 'm225';
  /** Texte à afficher, déjà mis en forme (%f, %s… remplacés). */
  text: string;
  /** Variable qui reçoit la réponse (INPUT, M224). */
  varNo?: number;
  /** M225 : durée d'affichage en secondes, 0 = jusqu'à CYCLE START. */
  seconds?: number;
}

/** Appel G65 lu sur la ligne (p. 11-11). */
export interface MacroCall {
  /** Numéro de macro (fichier Oxxxx.cnc) ou nom de fichier entre guillemets. */
  program: number | string;
  /** Nombre de passages (L, 1 par défaut). */
  repeat: number;
  /** Valeurs des arguments, par numéro de variable locale (#1 à #33). */
  args: Record<number, number>;
}

/** Résultat de la lecture d'une ligne. */
export interface MacroLine {
  words: Word[];
  visibleComment?: string;
  /** GOTO : numéro de bloc N où sauter (p. 10-9). */
  goto?: number;
  /** INPUT, M200, M201, M224, M225. */
  prompt?: OperatorPrompt;
  /** G65 : appel de macro. */
  call?: MacroCall;
  /** Vrai si la ligne contient au moins une instruction de macro (#, [ ], IF, GOTO…). */
  macro: boolean;
}

// ---------------------------------------------------------------------------------------------
// Lecture caractère par caractère
// ---------------------------------------------------------------------------------------------

/** Guillemets acceptés : droits " et typographiques “ ” (le manuel imprime les seconds, p. 10-10). */
const QUOTES = new Set(['"', '“', '”']);

/**
 * Curseur sur la ligne. `up` est la ligne en majuscules (même longueur que `src`), `src` garde la casse
 * d'origine pour le texte des messages entre guillemets.
 */
class Scanner {
  i = 0;
  readonly up: string;
  constructor(readonly src: string) {
    this.up = src.replace(/[a-z]/g, (c) => c.toUpperCase());
  }
  get end(): boolean {
    this.skipSpaces();
    return this.i >= this.up.length;
  }
  peek(): string {
    this.skipSpaces();
    return this.up[this.i] ?? '';
  }
  skipSpaces() {
    while (this.up[this.i] === ' ' || this.up[this.i] === '\t') this.i++;
  }
  /** Mot de lettres qui commence ici (ex. « THEN », « SQRT »), sans avancer. */
  ident(): string {
    this.skipSpaces();
    const m = /^[A-Z]+/.exec(this.up.slice(this.i));
    return m ? m[0] : '';
  }
  /** Avance si le texte commence par `s` ; pour un mot-clé, vérifie qu'il n'est pas suivi d'une autre lettre. */
  accept(s: string): boolean {
    this.skipSpaces();
    if (!this.up.startsWith(s, this.i)) return false;
    if (/^[A-Z]+$/.test(s) && /[A-Z]/.test(this.up[this.i + s.length] ?? '')) return false;
    this.i += s.length;
    return true;
  }
  expect(s: string, help: string) {
    if (!this.accept(s)) throw syntax(`« ${s} » attendu. ${help}`);
  }
  /** Nombre : signe non compris, chiffres et point décimal (« .5 », « 5. », « 12.25 »). */
  number(): number | null {
    this.skipSpaces();
    const m = /^(\d+\.?\d*|\.\d+)/.exec(this.up.slice(this.i));
    if (!m) return null;
    this.i += m[0].length;
    return Number(m[0]);
  }
  /** Texte entre guillemets, casse d'origine. */
  string(): string | null {
    this.skipSpaces();
    if (!QUOTES.has(this.src[this.i])) return null;
    const start = ++this.i;
    while (this.i < this.src.length && !QUOTES.has(this.src[this.i])) this.i++;
    if (this.i >= this.src.length) throw syntax('Guillemet fermant manquant.');
    return this.src.slice(start, this.i++);
  }
}

function syntax(help: string): GcodeError {
  return new GcodeError(501, 'Invalid character on line', `${help} [manuel p. 10-4 à 10-10 ; chap. 15, message 501]`);
}

// ---------------------------------------------------------------------------------------------
// Expressions (p. 10-4)
// ---------------------------------------------------------------------------------------------

/** Fonctions à un argument ; les angles sont en degrés (p. 10-4). */
const FUNCS: Record<string, (v: number) => number> = {
  ABS: Math.abs,
  SQRT: (v) => {
    if (v < 0) throw new GcodeError(null, 'Math error', `SQRT d'un nombre négatif (${v}). [manuel p. 10-4]`);
    return Math.sqrt(v);
  },
  SIN: (v) => Math.sin((v * Math.PI) / 180),
  COS: (v) => Math.cos((v * Math.PI) / 180),
  TAN: (v) => Math.tan((v * Math.PI) / 180),
  ASIN: (v) => (Math.asin(v) * 180) / Math.PI,
  ACOS: (v) => (Math.acos(v) * 180) / Math.PI,
  ATAN: (v) => (Math.atan(v) * 180) / Math.PI,
};

/** Comparaisons : nom du manuel (EQ, NE…) et symbole équivalent. */
const COMPARE: [string, string, (a: number, b: number) => boolean][] = [
  ['EQ', '==', (a, b) => a === b],
  ['NE', '!=', (a, b) => a !== b],
  ['GE', '>=', (a, b) => a >= b],
  ['LE', '<=', (a, b) => a <= b],
  ['GT', '>', (a, b) => a > b],
  ['LT', '<', (a, b) => a < b],
];

/**
 * Lecteur d'expressions. La priorité des opérateurs n'est pas donnée par le manuel : on prend l'ordre
 * habituel (du plus fort au plus faible) : fonctions et crochets, NOT ! ~ et signes, ^, * / MOD %, + -,
 * comparaisons, AND, XOR, OR (bit à bit), &&, ||. [choix du simulateur ; les crochets lèvent le doute, p. 10-4]
 */
class Expr {
  constructor(
    private s: Scanner,
    private env: VarEnv,
  ) {}

  /** Expression complète. */
  parse(): number {
    return this.logicOr();
  }

  private logicOr(): number {
    let v = this.logicAnd();
    while (this.s.accept('||')) {
      const r = this.logicAnd();
      v = v !== 0 || r !== 0 ? 1 : 0;
    }
    return v;
  }
  private logicAnd(): number {
    let v = this.bitOr();
    while (this.s.accept('&&')) {
      const r = this.bitOr();
      v = v !== 0 && r !== 0 ? 1 : 0;
    }
    return v;
  }
  private bitOr(): number {
    let v = this.bitXor();
    while (this.s.accept('OR')) v = Math.trunc(v) | Math.trunc(this.bitXor());
    return v;
  }
  private bitXor(): number {
    let v = this.bitAnd();
    while (this.s.accept('XOR')) v = Math.trunc(v) ^ Math.trunc(this.bitAnd());
    return v;
  }
  private bitAnd(): number {
    let v = this.compare();
    while (this.s.accept('AND')) v = Math.trunc(v) & Math.trunc(this.compare());
    return v;
  }
  private compare(): number {
    let v = this.sum();
    for (;;) {
      const op = COMPARE.find(([word, sym]) => this.s.accept(word) || this.s.accept(sym));
      if (!op) return v;
      const r = this.sum();
      // Paramètre 144 : on arrondit les deux nombres avant de comparer (p. 10-4, p. 14-26).
      const k = this.env.rounding > 0 ? 10 ** this.env.rounding : 0;
      const a = k ? Math.round(v * k) / k : v;
      const b = k ? Math.round(r * k) / k : r;
      v = op[2](a, b) ? 1 : 0;
    }
  }
  private sum(): number {
    let v = this.product();
    for (;;) {
      if (this.s.accept('+')) v += this.product();
      else if (this.s.peek() === '-') {
        this.s.i++;
        v -= this.product();
      } else return v;
    }
  }
  private product(): number {
    let v = this.unary();
    for (;;) {
      if (this.s.accept('*')) v *= this.unary();
      else if (this.s.accept('/')) {
        const r = this.unary();
        if (r === 0) throw new GcodeError(null, 'Divide by zero', 'Division par zéro dans une expression. [manuel p. 10-4]');
        v /= r;
      } else if (this.s.accept('MOD') || this.s.accept('%')) {
        const r = this.unary();
        if (r === 0) throw new GcodeError(null, 'Divide by zero', 'MOD par zéro dans une expression. [manuel p. 10-4]');
        v %= r;
      } else return v;
    }
  }
  private unary(): number {
    if (this.s.peek() === '-') {
      this.s.i++;
      return -this.unary();
    }
    if (this.s.peek() === '+') {
      this.s.i++;
      return this.unary();
    }
    // « != » est une comparaison, pas un NOT : on ne lit « ! » que s'il n'est pas suivi de « = ».
    if (this.s.peek() === '!' && this.s.up[this.s.i + 1] !== '=') {
      this.s.i++;
      return this.unary() === 0 ? 1 : 0;
    }
    if (this.s.accept('NOT')) return this.unary() === 0 ? 1 : 0;
    if (this.s.accept('~')) return ~Math.trunc(this.unary());
    return this.power();
  }
  private power(): number {
    const v = this.primary();
    // ^ associatif à droite : 2^3^2 = 2^9.
    if (this.s.accept('^')) return v ** this.unary();
    return v;
  }
  private primary(): number {
    const c = this.s.peek();
    if (c === '[' || c === '(') return this.group();
    if (c === '#') {
      this.s.i++;
      const v = this.env.get(readVarNumber(this.s, this.env));
      if (typeof v === 'string') throw new GcodeError(null, 'String variable in expression', 'Une variable texte (#300 à #399) ne peut pas entrer dans un calcul. [manuel p. 10-5]');
      return v;
    }
    const n = this.s.number();
    if (n !== null) return n;
    const id = this.s.ident();
    if (FUNCS[id]) {
      this.s.i += id.length;
      const c2 = this.s.peek();
      if (c2 !== '[' && c2 !== '(') throw syntax(`${id} s'écrit avec son argument entre crochets : ${id}[…].`);
      return FUNCS[id](this.group());
    }
    if (id) throw syntax(`« ${id} » n'est ni un nombre, ni une variable, ni une fonction connue (ABS, SQRT, SIN, COS, TAN, ASIN, ACOS, ATAN).`);
    throw syntax('Expression incomplète : un nombre, une variable # ou un crochet était attendu.');
  }
  /** [ … ] ou ( … ). */
  private group(): number {
    const open = this.s.peek();
    this.s.i++;
    const v = this.parse();
    const close = open === '[' ? ']' : ')';
    this.s.expect(close, 'Crochets ou parenthèses non refermés.');
    return v;
  }
}

/**
 * Numéro de variable après « # » : #100, #[expr], ou #A (lettre d'argument, p. 10-8).
 * Dans #[…], une lettre seule désigne aussi la variable de cet argument : #[Q] = #17 (exemple p. 10-8).
 */
function readVarNumber(s: Scanner, env: VarEnv): number {
  const n = s.number();
  if (n !== null) return n;
  if (s.peek() === '[') {
    s.i++;
    const id = s.ident();
    let v: number;
    if (id.length === 1 && ARG_VARS[id] !== undefined && /^\s*\]/.test(s.up.slice(s.i + 1))) {
      s.i += 1;
      v = ARG_VARS[id];
    } else {
      v = new Expr(s, env).parse();
    }
    s.expect(']', 'Crochet fermant manquant après #[….');
    return Math.round(v);
  }
  const id = s.up[s.i] ?? '';
  if (ARG_VARS[id] !== undefined && !/[A-Z]/.test(s.up[s.i + 1] ?? '')) {
    s.i++;
    return ARG_VARS[id];
  }
  throw syntax('« # » doit être suivi d\'un numéro (#100), d\'une lettre d\'argument (#A) ou d\'un crochet (#[…]).');
}

/** Évalue une expression seule (réponse de l'opérateur à INPUT ou M224, p. 10-10). */
export function evaluate(text: string, env: VarEnv): number {
  const s = new Scanner(text);
  const v = new Expr(s, env).parse();
  if (!s.end) throw syntax(`Texte en trop après l'expression : « ${text.slice(s.i)} ».`);
  return v;
}

// ---------------------------------------------------------------------------------------------
// Messages formatés (M200, M224, M225 : p. 12-14)
// ---------------------------------------------------------------------------------------------

/**
 * Mise en forme façon printf, comme les exemples p. 12-14 : %d, %i, %f, %.4f, %e, %g, %s, %c, %%,
 * et « \n » pour aller à la ligne. %c affiche le caractère de code ASCII donné (#100 = 88 → « X »).
 */
export function formatString(fmt: string, args: VarValue[]): string {
  let k = 0;
  const next = () => args[k++] ?? 0;
  const out = fmt.replace(/%(-?\d*)(?:\.(\d+))?([difegsc%])/gi, (_m, _w: string, prec: string | undefined, conv: string) => {
    if (conv === '%') return '%';
    const v = next();
    switch (conv.toLowerCase()) {
      case 'd':
      case 'i':
        return String(Math.trunc(Number(v)));
      case 'f':
        return Number(v).toFixed(prec !== undefined ? Number(prec) : 6);
      case 'e':
        return Number(v).toExponential(prec !== undefined ? Number(prec) : 6);
      case 'g':
        return String(Number(Number(v).toPrecision(prec !== undefined ? Math.max(1, Number(prec)) : 6)));
      case 'c':
        return typeof v === 'string' ? v.charAt(0) : String.fromCharCode(Math.round(v));
      default:
        return String(v);
    }
  });
  return out.replace(/\\n/g, '\n');
}

// ---------------------------------------------------------------------------------------------
// Lecture d'une ligne
// ---------------------------------------------------------------------------------------------

/** Codes M qui prennent un texte entre guillemets (p. 12-14). M223 (écriture de fichier) n'est pas simulé. */
const PROMPT_M = new Set([200, 201, 224, 225]);

/**
 * Lit une ligne de programme : mots, variables, expressions, IF, GOTO, INPUT, G65 et messages M2xx.
 * Les affectations sont exécutées au fil de la lecture (« All program codes executed are executed as
 * part of the same block », p. 10-10).
 */
export function readMacroLine(text: string, env: VarEnv): MacroLine {
  const trimmed = text.trim();
  if (trimmed.startsWith(':')) return { words: [], visibleComment: trimmed.slice(1).trim(), macro: false };
  const line = new LineReader(new Scanner(cutComment(text)), env);
  line.statements(false);
  return line.result;
}

/** Coupe le commentaire interne « ; » (p. 10-3), sauf s'il est entre guillemets. */
function cutComment(text: string): string {
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    if (QUOTES.has(text[i])) inStr = !inStr;
    else if (text[i] === ';' && !inStr) return text.slice(0, i);
  }
  return text;
}

class LineReader {
  result: MacroLine = { words: [], macro: false };
  constructor(
    private s: Scanner,
    private env: VarEnv,
  ) {}

  /**
   * Lit des instructions jusqu'à la fin de la ligne. Dans la branche THEN d'un IF (`inThen`), un ELSE
   * termine la branche : le reste de la ligne est alors sauté (p. 10-10).
   */
  statements(inThen: boolean) {
    const s = this.s;
    while (!s.end) {
      const id = s.ident();
      if (id === 'ELSE') {
        if (!inThen) throw syntax('ELSE sans IF.');
        s.i = s.up.length; // la condition était vraie : la partie ELSE est sautée
        return;
      }
      if (id === 'IF') {
        this.result.macro = true;
        s.i += 2;
        this.ifStatement();
        return; // IF prend tout le reste de la ligne
      }
      if (id === 'THEN') throw syntax('THEN sans IF.');
      if (id === 'GOTO') {
        this.result.macro = true;
        s.i += 4;
        this.result.goto = Math.round(new Expr(s, this.env).parse());
        // Après GOTO, seul un ELSE peut suivre (p. 10-9 : « Any program codes following GOTO … will cause an error »).
        if (!s.end && s.ident() !== 'ELSE') {
          throw new GcodeError(null, 'Codes after GOTO', 'Rien ne doit suivre GOTO sur la ligne (sauf ELSE). [manuel p. 10-9]');
        }
        continue;
      }
      if (id === 'INPUT') {
        this.result.macro = true;
        s.i += 5;
        const prompt = s.string();
        if (prompt === null) throw syntax('INPUT "message" #variable : le message entre guillemets manque.');
        if (!s.accept('#')) throw syntax('INPUT "message" #variable : la variable manque.');
        const varNo = readVarNumber(s, this.env);
        this.result.prompt = { kind: 'input', text: prompt, varNo };
        continue;
      }
      const c = s.peek();
      if (c === '#') {
        this.assignment();
        continue;
      }
      if (c === '$' || /[A-Z]/.test(c)) {
        this.word();
        continue;
      }
      if (c === '(') throw new GcodeError(501, 'Invalid character on line', 'Sur cette commande, un commentaire commence par « ; » (pas de parenthèses). [manuel p. 10-3, « Internal Comment »]');
      throw new GcodeError(501, 'Invalid character on line', `Caractère « ${s.src[s.i]} » inattendu. [manuel chap. 15, message 501]`);
    }
  }

  /** IF <expression> [THEN] <si vrai> [ELSE <si faux>] (p. 10-9, 10-10). */
  private ifStatement() {
    const s = this.s;
    const startsWithBracket = s.peek() === '[';
    const cond = new Expr(s, this.env).parse();
    const then = s.accept('THEN');
    if (!then && !startsWithBracket) throw syntax('Sans THEN, la condition du IF doit être entre crochets : IF [#100 GT 2] GOTO 10.');
    if (cond !== 0) {
      this.statements(true);
      return;
    }
    // Condition fausse : on saute jusqu'au premier ELSE (hors crochets et guillemets), s'il y en a un.
    const at = findElse(s);
    if (at < 0) {
      s.i = s.up.length;
      return;
    }
    s.i = at + 4;
    this.statements(false);
  }

  /** #n = expression (p. 10-5, 10-8). */
  private assignment() {
    const s = this.s;
    this.result.macro = true;
    s.i++; // « # »
    const n = readVarNumber(s, this.env);
    s.expect('=', `Affectation : #${n} = valeur.`);
    // Une variable texte (#300-#399) reçoit un texte entre guillemets ou une autre variable texte.
    const str = s.string();
    if (str !== null) {
      this.env.set(n, str);
      return;
    }
    if (n >= 300 && n <= 399 && s.peek() === '#') {
      const save = s.i;
      s.i++;
      const src = readVarNumber(s, this.env);
      const v = this.env.get(src);
      if (typeof v === 'string') {
        this.env.set(n, v);
        return;
      }
      s.i = save;
    }
    this.env.set(n, new Expr(s, this.env).parse());
  }

  /** Lettre (ou $code) suivie de sa valeur. */
  private word() {
    const s = this.s;
    let letter: string;
    if (s.accept('$')) {
      // $88 = X, $[88+2] = Z (p. 10-4) : seuls les codes 65 à 90 (A à Z) sont valables.
      this.result.macro = true;
      const code = s.peek() === '[' ? Math.round(this.value()) : s.number();
      if (code === null || code < 65 || code > 90) throw syntax('$ doit être suivi d\'un code ASCII de 65 (A) à 90 (Z).');
      letter = String.fromCharCode(code);
    } else {
      letter = s.up[s.i];
      s.i++;
    }
    const value = this.value(letter);
    const raw = letter + fmt(value);
    const word: Word = { letter, value, raw };
    this.result.words.push(word);
    if (letter === 'G' && value === 65) {
      this.result.macro = true;
      this.g65();
      return;
    }
    if (letter === 'M' && PROMPT_M.has(value)) {
      this.result.macro = true;
      this.promptM(value);
      return;
    }
    if (letter === 'M') this.slashArgs(word);
    else if (s.peek() === '/') {
      throw new GcodeError(501, 'Invalid character on line', `« / » après ${letter} : seuls les codes M prennent des arguments « / » (ex. M109/1/2). [manuel chap. 12]`);
    }
  }

  /** Valeur d'un mot : nombre signé, #variable, [expression] (p. 10-4, exemple « G01 X#B Z-#A » p. 11-11). */
  private value(letter?: string): number {
    const s = this.s;
    let sign = 1;
    if (s.peek() === '-' || s.peek() === '+') {
      if (s.peek() === '-') sign = -1;
      s.i++;
    }
    const c = s.peek();
    if (c === '#') {
      this.result.macro = true;
      s.i++;
      const v = this.env.get(readVarNumber(s, this.env));
      if (typeof v === 'string') throw new GcodeError(null, 'String variable in expression', 'Une variable texte (#300 à #399) ne peut pas servir de valeur. [manuel p. 10-5]');
      return sign * v;
    }
    if (c === '[') {
      this.result.macro = true;
      s.i++;
      const v = new Expr(s, this.env).parse();
      s.expect(']', 'Crochet fermant manquant.');
      return sign * v;
    }
    const n = s.number();
    if (n === null) {
      throw new GcodeError(504, 'Invalid parameter on line', `La lettre ${letter ?? ''} doit être suivie d'un nombre, d'une variable (#100) ou d'un calcul entre crochets. [manuel p. 10-4 ; chap. 15, message 504]`);
    }
    return sign * n;
  }

  /** Arguments « /… » d'un code M : M109/1/2, M91/Z, M26/$90 (chap. 12, p. 10-4). */
  private slashArgs(word: Word) {
    const s = this.s;
    while (s.accept('/')) {
      let arg: string;
      if (s.accept('$')) {
        const code = s.peek() === '[' ? Math.round(this.value()) : s.number();
        if (code === null || code < 65 || code > 90) throw syntax('$ doit être suivi d\'un code ASCII de 65 (A) à 90 (Z).');
        arg = String.fromCharCode(code);
      } else if (/[A-Z]/.test(s.peek()) && !/[A-Z]/.test(s.up[s.i + 1] ?? '')) {
        arg = s.up[s.i++];
      } else {
        const n = s.number();
        if (n === null) throw new GcodeError(504, 'Invalid parameter on line', `Argument « / » sans valeur après ${word.raw}. [manuel chap. 12]`);
        arg = fmt(n);
      }
      (word.slash ??= []).push(arg);
      word.raw += '/' + arg;
    }
  }

  /** G65 P… L… arguments, ou G65 "fichier.cnc" L… arguments (p. 11-11). Prend le reste de la ligne. */
  private g65() {
    const s = this.s;
    let program: number | string | null = s.string();
    let repeat = 1;
    const args: Record<number, number> = {};
    // Jeux I, J, K répétés : 1er = #4-6, 2e = #7-9, 3e = #10-12… jusqu'à 10 jeux (#31-33), p. 10-5 et 11-11.
    let ijkSet = -1;
    let lastIjk = 3;
    while (!s.end) {
      const letter = s.up[s.i];
      if (!/[A-Z]/.test(letter)) throw syntax('G65 : arguments attendus sous la forme lettre + valeur (A5 B3).');
      s.i++;
      const v = this.value(letter);
      if (letter === 'P') {
        if (program !== null) throw syntax('G65 : P et "fichier" ensemble.');
        program = Math.round(v);
      } else if (letter === 'L') {
        repeat = Math.round(v);
      } else if (letter === 'G' || letter === 'N' || letter === 'O') {
        throw new GcodeError(504, 'Invalid parameter on line', `G65 : ${letter} n'est pas un argument (G, L, N, O, P sont réservés). [manuel p. 11-11]`);
      } else if ('IJK'.includes(letter)) {
        const k = 'IJK'.indexOf(letter);
        if (k <= lastIjk) ijkSet++;
        lastIjk = k;
        if (ijkSet > 9) throw new GcodeError(504, 'Invalid parameter on line', 'G65 : 10 jeux I, J, K au plus. [manuel p. 11-11]');
        args[4 + ijkSet * 3 + k] = v;
      } else {
        args[ARG_VARS[letter]] = v;
      }
    }
    if (program === null) throw new GcodeError(504, 'Invalid parameter on line', 'G65 : la macro à appeler manque (P9100 ou "fichier.cnc"). [manuel p. 11-11]');
    this.result.call = { program, repeat, args };
  }

  /**
   * M200 "texte" #v… ; M201 idem ; M224 #var "texte" #v… ; M225 durée "texte" #v… (p. 12-14).
   */
  private promptM(m: number) {
    const s = this.s;
    let varNo: number | undefined;
    let seconds: number | undefined;
    if (m === 224) {
      if (!s.accept('#')) throw syntax('M224 #variable "texte" : la variable qui reçoit la réponse manque.');
      varNo = readVarNumber(s, this.env);
    }
    if (m === 225) seconds = Math.max(0, this.value('M225'));
    const fmtText = s.string();
    if (fmtText === null) throw syntax(`M${m} : le texte entre guillemets manque.`);
    const args: VarValue[] = [];
    while (!s.end) {
      if (!s.accept('#')) throw syntax(`M${m} : après le texte, seulement des variables (#100 #101…).`);
      args.push(this.env.get(readVarNumber(s, this.env)));
    }
    const kind = m === 200 ? 'm200' : m === 201 ? 'm201' : m === 224 ? 'm224' : 'm225';
    this.result.prompt = { kind, text: formatString(fmtText, args), varNo, seconds };
  }
}

/** Position du premier ELSE hors crochets et hors guillemets, à partir du curseur ; -1 s'il n'y en a pas. */
function findElse(s: Scanner): number {
  let depth = 0;
  let inStr = false;
  for (let i = s.i; i < s.up.length; i++) {
    const c = s.src[i];
    if (QUOTES.has(c)) inStr = !inStr;
    if (inStr) continue;
    if (c === '[' || c === '(') depth++;
    else if (c === ']' || c === ')') depth--;
    else if (depth === 0 && s.up.startsWith('ELSE', i) && !/[A-Z]/.test(s.up[i - 1] ?? '') && !/[A-Z]/.test(s.up[i + 4] ?? '')) return i;
  }
  return -1;
}

/** Nombre court pour l'affichage d'un mot (12.5, pas 12.500000001). */
function fmt(v: number): string {
  return String(Math.round(v * 1e6) / 1e6);
}
