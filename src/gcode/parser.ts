/**
 * Analyse d'une ligne de G-code au format CNC11 (manuel chap. 10, p. 10-1 à 10-3).
 *
 * Une ligne est une suite de « mots » : une lettre suivie d'un nombre (G01, X25.4, F0.2…).
 *  - « ; » commence un commentaire interne : la fin de la ligne est ignorée (p. 10-3) ;
 *  - « : » en tout début de ligne en fait un commentaire visible (p. 10-3) ;
 *  - les espaces sont permis entre les mots ; minuscules acceptées.
 * Ce qui n'est pas encore simulé (expressions entre crochets, variables #, chaînes) est refusé
 * avec un message clair.
 */

export interface Word {
  /** Lettre en majuscule (G, M, X…). */
  letter: string;
  value: number;
  /** Texte d'origine, pour les messages (ex. « G01 »). */
  raw: string;
  /**
   * Arguments « /… » qui suivent un code M : M109/1/2 (p. 12-9), M94/5/6 (p. 12-6), M91/Z (p. 12-5).
   * Chaque argument est un nombre ou une lettre d'axe, en majuscules.
   */
  slash?: string[];
}

export interface ParsedLine {
  words: Word[];
  /** Commentaire visible (ligne commençant par « : »), sans les deux-points. */
  visibleComment?: string;
}

/**
 * Erreur de programme. `code` reprend la numérotation des messages du manuel (chap. 15,
 * « CNC syntax errors » et « Miscellaneous errors ») quand il en existe un.
 */
export class GcodeError extends Error {
  constructor(
    public code: number | null,
    message: string,
    /** Explication en français pour l'élève, avec la source. */
    public help?: string,
  ) {
    super(message);
  }
}

const LETTERS = /[A-Z]/;

export function parseLine(text: string): ParsedLine {
  const trimmed = text.trim();
  if (trimmed.startsWith(':')) return { words: [], visibleComment: trimmed.slice(1).trim() };

  // On coupe au premier « ; » : le reste est un commentaire interne.
  const code = trimmed.split(';')[0].toUpperCase();
  const words: Word[] = [];
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    if (c === ' ' || c === '\t') {
      i++;
      continue;
    }
    if (c === '[' || c === '#') {
      throw new GcodeError(509, 'Option not available', 'Expressions [ ] et variables # : prévues après le MVP (phase 5). [manuel chap. 10, p. 10-4 à 10-8]');
    }
    if (c === '(') {
      throw new GcodeError(501, 'Invalid character on line', 'Sur cette commande, un commentaire commence par « ; » (pas de parenthèses). [manuel p. 10-3, « Internal Comment »]');
    }
    if (!LETTERS.test(c)) {
      throw new GcodeError(501, 'Invalid character on line', `Caractère « ${c} » inattendu. [manuel chap. 15, message 501]`);
    }
    // Un nombre : signe facultatif, chiffres, point décimal.
    const m = /^[+-]?(\d+\.?\d*|\.\d+)/.exec(code.slice(i + 1).replace(/^\s+/, ''));
    if (!m) {
      throw new GcodeError(504, 'Invalid parameter on line', `La lettre ${c} doit être suivie d'un nombre. [manuel chap. 15, message 504]`);
    }
    // Avancer après les espaces éventuels et le nombre.
    let j = i + 1;
    while (code[j] === ' ' || code[j] === '\t') j++;
    j += m[0].length;
    const word: Word = { letter: c, value: Number(m[0]), raw: c + m[0] };
    words.push(word);
    i = j;
    // Arguments « /… » d'un code M (M109/1/2, M91/Z : manuel chap. 12). Ailleurs, « / » n'est pas permis.
    while (code[i] === ' ' && code.slice(i).trimStart().startsWith('/')) i++;
    while (code[i] === '/') {
      if (c !== 'M') {
        throw new GcodeError(501, 'Invalid character on line', `« / » après ${c} : seuls les codes M prennent des arguments « / » (ex. M109/1/2). [manuel chap. 12]`);
      }
      const a = /^\/\s*([A-Z]|[+-]?(\d+\.?\d*|\.\d+))/.exec(code.slice(i));
      if (!a) throw new GcodeError(504, 'Invalid parameter on line', `Argument « / » sans valeur après ${word.raw}. [manuel chap. 12]`);
      (word.slash ??= []).push(a[1]);
      word.raw += '/' + a[1];
      i += a[0].length;
      while (code[i] === ' ' && code.slice(i).trimStart().startsWith('/')) i++;
    }
  }
  return { words };
}
