/**
 * Programmes G-code (« jobs ») du simulateur : exemples fournis et programmes de l'élève.
 *
 * Sur la vraie commande, les programmes sont des fichiers .cnc du dossier c:\cnct\ncfiles
 * (manuel p. 3-2, « F2 – Load Job »). Ici ils sont gardés dans le stockage local du navigateur
 * (localStorage) : rien n'est envoyé sur Internet. On peut aussi importer ou exporter un fichier.
 *
 * Un programme de l'élève qui porte le nom d'un exemple le remplace ; le supprimer rend l'exemple d'origine.
 */

export interface Program {
  /** Nom du fichier, toujours terminé par .cnc. */
  name: string;
  text: string;
  /** true = exemple fourni avec le simulateur (non modifié). */
  example?: boolean;
  /** Date de dernière modification (ms depuis 1970), pour le tri « Date ». */
  modified: number;
}

const KEY = 'dy410.programs.v1';

/**
 * Exemple 1 : dressage puis chariotage en trois passes, avec les seuls codes du niveau 1.
 * Brut par défaut Ø50, origine pièce sur la face du brut, outil 1 = ébauche (table pré-réglée).
 */
const EX_CHARIOTAGE = `: Exemple 1 - dressage et chariotage (brut D50, origine sur la face)
; Les lignes ou fins de ligne apres ";" sont des commentaires (manuel p. 10-3).
; Une ligne qui commence par ":" s'affiche dans les messages.
G21 G99 G40          ; mm, avance en mm/tour, pas de compensation
G28                  ; position de changement d'outil (manuel p. 11-5)
T0101                ; outil 1 ebauche, correcteur 1
G97 S800 M3          ; broche 800 tr/min, sens horaire
M8                   ; arrosage
G0 X54 Z-0.5         ; approche, 0.5 mm devant la face
G1 X-1 F0.12         ; dressage jusqu'au centre
G0 Z2                ; degagement
: Chariotage D46 puis D42 puis D40
G0 X46
G1 Z-30 F0.2
X51
G0 Z2
X42
G1 Z-30
X47
G0 Z2
X40
G1 Z-30
X51
G0 Z2
G28                  ; retour en position de changement d'outil
M5                   ; arret broche
M9                   ; arret arrosage
M30                  ; fin de programme
`;

/**
 * Exemple 2 : ébauche à l'outil 1 puis finition d'un profil (chanfrein, congé G02) à l'outil 2,
 * en vitesse de coupe constante G96 bornée par G50 S (manuel p. 11-10 et 11-27).
 */
const EX_PROFIL = `: Exemple 2 - ebauche puis finition d'un profil (brut D50)
G21 G99 G40
G28
: Ebauche, outil 1
T0101
G50 S2500            ; vitesse maxi en G96 (manuel p. 11-10)
G96 S180 M3          ; vitesse de coupe constante 180 m/min
M8
G0 X52 Z2
G0 X48.6
G1 Z-44.8 F0.25
X51
G0 Z2
X45
G1 Z-29.8
X49
G0 Z2
X41.6
G1 Z-29.8
X49
G0 Z2
G28
: Finition, outil 2
T0202
G96 S220 M3
G0 X36 Z2
G1 Z0 F0.1
X38
X40 Z-1              ; chanfrein 1 x 45
Z-27
G2 X46 Z-30 R3       ; conge R3 (arc horaire, manuel p. 11-3)
G1 X48
Z-45
X52
G0 Z2
G28
M5
M9
M30
`;

/**
 * Exemple du chapitre 13 du manuel (p. 13-1 et 13-2), recopié ligne à ligne, en pouces (G20).
 * Deux adaptations, signalées en commentaire dans le programme :
 *  - les numéros d'outils : dans le manuel, T03 est l'outil de chariotage et T04 l'outil à gorge ;
 *    sur la tourelle simulée, ce sont les postes 1 (ébauche) et 3 (gorge 3 mm) ;
 *  - un dégagement « G00 X2.1 » avant le dernier G28 : G28 sans point intermédiaire va en diagonale
 *    vers la position de référence (manuel p. 11-5) et l'outil à gorge, encore dans la gorge, heurterait
 *    la pièce dans le simulateur.
 */
const EX_CHAP13 = `: Exemple du manuel, chapitre 13 (pouces). Outils adaptes : T03 -> T01, T04 -> T03
; Brut D50 (1.97 po), origine sur la face. Les gammes de broche limitent S (plaque de la machine).
N010 G20
N015 G50 S3000
N020 G00 T0101
N025 G97 S1777 M03
N030 G00 X1.72 Z0.
N035 G96 S800
N040 X1.72
N045 G99 G01 Z-1.955 F.01
N050 X1.7901
N055 X2.02 Z-2.0699
N060 Z-2.215
N065 X2.04
N070 G00 Z0.
N075 X1.42
N080 G01 Z-1.955
N085 X1.74
N090 G00 Z0.
N095 X1.12
N100 G01 Z-1.955
N105 X1.44
N110 G00 Z0.
N115 X.82
N120 G01 Z-1.955
N125 X1.14
N130 G00 Z0.
N135 X.52
N140 G01 Z-1.955
N145 X.84
N150 G00 Z0.
N155 X.52
N160 G01 Z-1.955
N165 X.54
N170 G00 X2.1
N175 G97 S3000
N180 Z0.
N185 X.5
N190 G96 S1000
N195 G01 Z-1.965 F.003
N200 X1.7818
N205 X2. Z-2.0741
N210 Z-2.215
N215 G28 T0100
N220 M05
N225 M00
N230 G50 S3000
N235 G00 T0303
N240 G97 S1135 M03
N245 G00 X2.02 Z-2.228
N250 G96 S600
N255 X2.02
N260 G99 G01 X1.1932
N265 G00 X2.02
N270 Z-2.2392
N275 G01 X1.2005
N280 G00 X2.02
N285 Z-2.2503
N290 G01 X1.2078
N295 G00 X2.02
N300 Z-2.2615
N305 G01 X1.2151
N310 G00 X2.02
N315 Z-2.2727
N320 G01 X1.2224
N325 G00 X2.02
N330 Z-2.2838
N335 G01 X1.2297
N340 G00 X2.02
N345 Z-2.295
N350 G01 X1.237
N355 G00 X2.02
N360 Z-2.3062
N365 G01 X1.2444
N370 G00 X2.02
N375 Z-2.3173
N380 G01 X1.2517
N385 G00 X2.02
N390 Z-2.3285
N395 G01 X1.259
N400 G00 X2.02
N405 Z-2.3396
N410 G01 X1.2663
N415 G00 X2.02
N420 Z-2.3508
N425 G01 X1.2736
N430 G00 X2.02
N435 Z-2.362
N440 G01 X1.2809
N445 G00 X2.02
N450 Z-2.3731
N455 G01 X1.2882
N460 G00 X2.02
N465 Z-2.3843
N470 G01 X1.2956
N475 G00 X2.02
N480 Z-2.3955
N485 G01 X1.3029
N490 G00 X2.02
N495 Z-2.4066
N500 G01 X1.3102
N505 G00 X2.02
N510 Z-2.4178
N515 G01 X1.3175
N520 G00 X2.02
N525 Z-2.429
N530 G01 X1.3248
N535 G00 X2.02
N540 Z-2.4401
N545 G01 X1.3321
N550 G00 X2.02
N555 Z-2.4513
N560 G01 X1.3394
N565 G00 X2.02
N570 Z-2.4625
N575 G01 X1.3468
N580 G00 X2.02
N585 Z-2.4736
N590 G01 X1.3541
N595 G00 X2.02
N600 Z-2.4848
N605 G01 X1.3614
N610 G00 X2.02
N615 Z-2.496
N620 G01 X1.3687
N625 G00 X2.02
N630 G97 S1910
N635 Z-2.218
N640 X2
N645 G96 S1000
N650 G01 X1.1656
N655 X1.3497 Z-2.4991
G00 X2.1             ; ajout du simulateur : sortir de la gorge avant G28 (sinon choc)
N660 G28 T0300
N665 M05
N670 M30
`;

/** Programmes fournis avec le simulateur. */
export const EXAMPLES: Program[] = [
  { name: 'exemple1-chariotage.cnc', text: EX_CHARIOTAGE, example: true, modified: 0 },
  { name: 'exemple2-profil.cnc', text: EX_PROFIL, example: true, modified: 0 },
  { name: 'manuel-chap13.cnc', text: EX_CHAP13, example: true, modified: 0 },
];

/** Contenu d'un nouveau programme : un squelette commenté à compléter. */
export const NEW_PROGRAM_TEXT = `: Nouveau programme
G21 G99 G40          ; mm, avance par tour
G28                  ; position de changement d'outil
T0101                ; outil 1, correcteur 1
G97 S800 M3          ; broche
G0 X52 Z2            ; approche
; ... vos lignes ici ...
G28
M5
M30
`;

/** Lit les programmes de l'élève enregistrés dans le navigateur. */
function loadUser(storage: Pick<Storage, 'getItem'> | undefined): Program[] {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as Program[];
    return Array.isArray(list) ? list.filter((p) => typeof p.name === 'string' && typeof p.text === 'string') : [];
  } catch {
    return [];
  }
}

function saveUser(list: Program[], storage: Pick<Storage, 'setItem'> | undefined) {
  try {
    storage?.setItem(KEY, JSON.stringify(list));
  } catch {
    /* stockage plein ou indisponible : on ignore, le programme reste en mémoire pour la séance */
  }
}

/** Tous les programmes : exemples (sauf ceux remplacés par l'élève) puis programmes de l'élève. */
export function listPrograms(storage: Storage | undefined = globalThis.localStorage, sort: 'alpha' | 'date' = 'alpha'): Program[] {
  const user = loadUser(storage);
  const names = new Set(user.map((p) => p.name));
  const all = [...EXAMPLES.filter((e) => !names.has(e.name)), ...user];
  return all.sort((a, b) => (sort === 'alpha' ? a.name.localeCompare(b.name) : b.modified - a.modified));
}

/** Un programme par son nom (undefined s'il n'existe pas). */
export function findProgram(name: string, storage: Storage | undefined = globalThis.localStorage): Program | undefined {
  return listPrograms(storage).find((p) => p.name === name);
}

/** Enregistre (ou remplace) un programme de l'élève. */
export function saveProgram(name: string, text: string, storage: Storage | undefined = globalThis.localStorage): Program {
  const p: Program = { name: normalizeName(name), text, modified: Date.now() };
  const list = loadUser(storage).filter((x) => x.name !== p.name);
  saveUser([...list, p], storage);
  return p;
}

/** Supprime un programme de l'élève. Un exemple remplacé revient à sa version d'origine. */
export function deleteProgram(name: string, storage: Storage | undefined = globalThis.localStorage) {
  saveUser(loadUser(storage).filter((x) => x.name !== name), storage);
}

/**
 * Nom de fichier propre : minuscules, sans accents ni espaces, terminé par .cnc.
 * Ex. « Mon Axe épaulé » -> « mon-axe-epaule.cnc ».
 */
export function normalizeName(name: string): string {
  let n = name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\.(cnc|nc|txt|tap|gcode)$/, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!n) n = 'programme';
  return `${n}.cnc`;
}

/** Premier nom libre de la forme « programme1.cnc », « programme2.cnc »… */
export function freeName(storage: Storage | undefined = globalThis.localStorage, base = 'programme'): string {
  const names = new Set(listPrograms(storage).map((p) => p.name));
  for (let i = 1; ; i++) {
    const n = `${base}${i}.cnc`;
    if (!names.has(n)) return n;
  }
}

/**
 * Sous-programme externe appelé par M98 Pxxxx : fichier Oxxxx.cnc, numéro sur 4 chiffres avec les zéros
 * (manuel p. 12-7). Les noms étant enregistrés en minuscules, on cherche « o0012.cnc » (puis « o12.cnc »).
 * Renvoie le texte, ou null s'il n'existe pas.
 */
export function subprogramText(n: number | string, storage: Storage | undefined = globalThis.localStorage): string | null {
  // G65 "fichier.cnc" (p. 11-11) : le nom donné ; M98 P / G65 P : le fichier Oxxxx.cnc (p. 12-7).
  if (typeof n === 'string') return findProgram(normalizeName(n), storage)?.text ?? null;
  const p = findProgram(`o${String(n).padStart(4, '0')}.cnc`, storage) ?? findProgram(`o${n}.cnc`, storage);
  return p ? p.text : null;
}
