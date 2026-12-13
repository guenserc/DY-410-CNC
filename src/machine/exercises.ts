/**
 * Exercices guidés de la phase 4 (plan du simulateur : « 5 exercices guidés »).
 *
 * Chaque exercice donne : un objectif, un programme à charger, des étapes numérotées avec la page du manuel
 * qui les justifie, et des contrôles de la pièce finie (diamètres au pied à coulisse, trou, filetage) que
 * le simulateur vérifie tout seul avec le bouton « Vérifier ma pièce ».
 *
 * Hypothèses communes (réglages par défaut du simulateur) : brut Ø50 mm sorti de 90 mm, origine pièce G54
 * sur la face du brut, table d'outils pré-réglée (T1 ébauche, T2 finition, T3 gorge 3 mm, T4 filetage 60°,
 * T5 foret Ø10, T6 barre à aléser), unités mm.
 */
import { CELL, caliper, innerRadiusAt, Stock } from './stock';
import type { Pos } from './machine';
import { totalOffset, ToolLibrary } from './tools';

/** Une étape à faire par l'élève, avec sa source. */
export interface ExerciseStep {
  text: string;
  /** Référence au manuel (ou « choix du simulateur »). */
  src: string;
}

/** Contrôle automatique de la pièce, à une cote Z du programme (origine pièce = face). */
export type ExerciseCheck =
  | { kind: 'outer'; z: number; dia: number; tol: number; label: string }
  | { kind: 'inner'; z: number; dia: number; tol: number; label: string }
  | { kind: 'thread'; z: number; label: string };

export interface Exercise {
  id: string;
  title: string;
  /** Codes travaillés, pour la liste. */
  codes: string;
  goal: string;
  /** Nom du fichier enregistré dans F2 Load Job. */
  file: string;
  program: string;
  steps: ExerciseStep[];
  checks: ExerciseCheck[];
  /** Pour aller plus loin : une variante à essayer seul. */
  more: string;
}

/** Étapes communes du début de chaque exercice. */
const START: ExerciseStep[] = [
  { text: 'Touchez « Brut neuf » sous la vue du tour (pièce Ø50 neuve, tracé effacé).', src: 'choix du simulateur' },
  { text: 'Si la machine n\'a pas fait sa prise d\'origine : CYCLE START sur l\'écran de démarrage.', src: 'manuel p. 1-4, « Machine Home »' },
  { text: 'F2 Load Job : le programme de l\'exercice est sélectionné ; F8 Graph pour voir la trajectoire avant d\'usiner, ESC pour revenir.', src: 'manuel p. 3-2, 3-4' },
  { text: 'F10 Accept pour charger le programme.', src: 'manuel p. 3-2' },
];

/** Étapes communes de la fin. */
const RUN: ExerciseStep[] = [
  { text: 'Allumez SINGLE BLOCK pour avancer ligne par ligne au début : chaque CYCLE START exécute un bloc. Un cycle entier (toutes ses passes) est un seul bloc.', src: 'manuel p. 2-3, « Single Block »' },
  { text: 'CYCLE START une fois (vérification du programme), puis une seconde fois pour lancer.', src: 'manuel p. 2-2, « Cycle Start »' },
  { text: 'Pendant l\'usinage : FEED HOLD met en pause, CYCLE START reprend. Le bouton d\'avance change la vitesse de travail.', src: 'manuel p. 2-2' },
  { text: 'À la fin, mesurez au pied à coulisse en touchant la pièce dans la vue, puis « Vérifier ma pièce ».', src: 'choix du simulateur' },
];

const EX1 = `: Exercice 1 - cycles simples G94 et G90 (brut D50, origine sur la face)
G21 G99 G40          ; mm, avance en mm/tour, pas de compensation
G28                  ; position de changement d'outil
T0101                ; outil 1 ebauche
G97 S800 M3          ; 800 tr/min, sens horaire
M8                   ; arrosage
G0 X54 Z2            ; point de depart, hors matiere
: Dressage au cycle G94 (face a Z-0.5)
G94 X-1 Z-0.5 F0.15
: Chariotage au cycle G90 : D46, puis D42, puis D40 sur 30 mm
G0 X52 Z2            ; point de depart des passes
G90 X46 Z-30 F0.2    ; 1re passe : l'outil revient au depart
X42                  ; G90 est modal : seule la cote X change
X40                  ; derniere passe
G0 X60 Z5
G28
M5
M9
M30
`;

const EX2 = `: Exercice 2 - ebauche G71 puis finition G70 d'un profil
G21 G99 G40
G28
: Ebauche, outil 1
T0101
G50 S2500            ; vitesse maxi en G96
G96 S180 M3          ; vitesse de coupe constante 180 m/min
M8
G0 X52 Z2            ; point de depart du cycle
G71 U1.5 R0.5        ; passes de 1,5 mm (rayon), degagement 0,5 mm
G71 P100 Q200 U0.3 W0.1 F0.25   ; profil N100 a N200, surepaisseurs
N100 G0 X20          ; debut du profil
G1 Z0
X24 Z-2              ; chanfrein
Z-15                 ; diametre 24
X30                  ; epaulement
X36 Z-25             ; cone
Z-35                 ; diametre 36
X44 Z-38
N200 X52             ; fin du profil
G0 X60 Z5
G28
: Finition, outil 2
T0202
G96 S220 M3
G0 X52 Z2            ; meme point de depart
G70 P100 Q200 F0.1   ; une passe sur le profil
G0 X60 Z5
G28
M5
M9
M30
`;

const EX6 = `: Exercice 6 - finition avec compensation de rayon de bec G42
G21 G99 G40
G28
: Ebauche, outil 1 (comme l'exercice 2)
T0101
G50 S2500
G96 S180 M3
M8
G0 X52 Z2
G71 U1.5 R0.5
G71 P100 Q200 U0.3 W0.1 F0.25
N100 G0 X20
G1 Z0
X24 Z-2
Z-15
X30
X36 Z-25
Z-35
X44 Z-38
N200 X52
G0 X60 Z5
G28
: Finition avec G42, outil 2 (Nose Radius 0.4, Nose Vector 3 dans la table)
T0202
G96 S220 M3
G0 X52 Z2
G42 G0 X20           ; mise en route de la compensation, outil a droite du profil
G1 Z0 F0.1
X24 Z-2
Z-15
X30
X36 Z-25
Z-35
X44 Z-38
X52
G40 G0 X60 Z5        ; annulation : retour au point programme
G28
M5
M9
M30
`;

const EX7 = `: Exercice 7 - passes en boucle avec des variables, IF et GOTO
G21 G99 G40
G28
T0101
G97 S800 M3
M8
#100 = 40            ; diametre final
#101 = 50            ; diametre actuel (brut)
#102 = 2             ; profondeur de passe, au diametre
#103 = 30            ; longueur a charioter
G0 X52 Z2
N10 #101 = #101 - #102
IF [#101 LT #100] THEN #101 = #100
G0 X#101
G1 Z-#103 F0.2
G0 U2
Z2
IF [#101 GT #100] GOTO 10
G0 X60 Z5
G28
M5
M9
M30
`;

const EX3 = `: Exercice 3 - gorge large G75 et percage G83
G21 G99 G40
G28
: Gorge de 8 mm de large au D40, outil 3 (plaquette de 3 mm)
T0303
G97 S600 M3
M8
G0 X54 Z-20          ; depart : flanc droit de la gorge
G75 R0.5             ; retrait de debourrage 0,5 mm
G75 X40 Z-25 P1.5 Q2.5 R0.2 F0.08   ; fond D40, plongees de 1,5, pas de 2,5 en Z
G0 X60
G28
: Percage D10 sur 25 mm, outil 5
T0505
G97 S700 M3
G0 X0 Z5             ; sur l'axe, devant la face
G83 X0 R2 Z-25 Q5 F0.1   ; debourrage tous les 5 mm, degagement a Z2
G0 Z5
G28
M5
M9
M30
`;

const EX4 = `: Exercice 4 - filetage M24 x 2 au cycle G76
G21 G99 G40
G28
: Diametre 24 sur 25 mm, avec chanfrein, au cycle G71
T0101
G97 S900 M3
M8
G0 X52 Z2
G71 U2 R0.5
G71 P10 Q20 F0.25
N10 G0 X18
G1 Z0
X24 Z-3              ; chanfrein d'entree du filet
Z-25
N20 X52
G0 X60 Z5
G28
: Filetage, outil 4 (plaquette 60 degres)
T0404
G97 S500 M3          ; vitesse moderee : l'avance = pas x vitesse
G0 X28 Z5            ; depart : 5 mm avant la face pour lancer le chariot
G76 P011060 Q0.05 R0.02          ; 1 passe de finition, chanfrein 1 pas, angle 60
G76 X21.55 Z-20 P1.23 Q0.35 F2   ; fond D21.55, hauteur 1,23, 1re passe 0,35, pas 2
G0 X60
G28
M5
M9
M30
`;

const EX5 = `: Exercice 5 - sous-programme : trois gorges identiques
: Le sous-programme est ecrit AVANT son appel (manuel p. 12-7)
O9100                ; debut du sous-programme 9100
G0 W-10              ; 10 mm vers le mandrin (W = deplacement incremental en Z)
G1 X44 F0.08         ; plongee au D44
G4 P0.5              ; temporisation 0,5 s au fond
G0 X54               ; sortie de la gorge
M99                  ; retour au programme
: Programme principal
G21 G99 G40
G28
T0303                ; outil a gorge 3 mm
G97 S600 M3
M8
G0 X54 Z-5           ; 10 mm avant la 1re gorge
M98 P9100 L3         ; 3 passages : gorges a Z-15, Z-25 et Z-35
G0 X60 Z5
G28
M5
M9
M30
`;

export const EXERCISES: Exercise[] = [
  {
    id: 'ex1',
    title: 'Dresser et charioter avec les cycles simples',
    codes: 'G94, G90 (modal)',
    goal: 'Dresser la face puis réduire le diamètre de 50 à 40 mm sur 30 mm, en trois passes, avec deux cycles d\'une ligne.',
    file: 'exercice1-g90-g94.cnc',
    program: EX1,
    steps: [
      ...START,
      { text: 'Lisez le programme (F6 Edit) : « G90 X46 Z-30 » fait 4 mouvements (approche rapide, coupe, remontée, retour). Les lignes « X42 » et « X40 » refont le même cycle, car G90 reste actif.', src: 'manuel p. 11-1 (groupe A modal) et p. 11-22' },
      { text: 'G94 fait la même chose pour une face : descente en Z, coupe en X, retour.', src: 'manuel p. 11-26' },
      ...RUN,
    ],
    checks: [
      { kind: 'outer', z: -15, dia: 40, tol: 0.05, label: 'Ø40 à 15 mm de la face' },
      { kind: 'outer', z: -40, dia: 50, tol: 0.05, label: 'Ø50 conservé au-delà de 30 mm' },
    ],
    more: 'Changez « G90 X46 Z-30 » en « G90 X46 Z-30 R-2 » : la passe devient conique (R = différence de rayon, manuel p. 11-23).',
  },
  {
    id: 'ex2',
    title: 'Ébaucher un profil en G71 et le finir en G70',
    codes: 'G71, G70, G96',
    goal: 'Usiner un profil (chanfrein, Ø24, épaulement, cône, Ø36) : le cycle G71 calcule seul les passes d\'ébauche, G70 fait la finition.',
    file: 'exercice2-g71-g70.cnc',
    program: EX2,
    steps: [
      ...START,
      { text: 'Le profil est décrit UNE fois, entre les blocs N100 et N200. G71 l\'utilise pour l\'ébauche (passes de 1,5 mm), G70 pour la finition.', src: 'manuel p. 11-12 à 11-14' },
      { text: 'U0.3 W0.1 laissent une surépaisseur pour la finition. Pour G71, U est toujours un rayon.', src: 'manuel p. 11-13, note « * »' },
      { text: 'Après l\'ébauche, le programme continue APRÈS le bloc N200 : le profil n\'est pas usiné une seconde fois.', src: 'interprétation du simulateur, exemple p. 11-17' },
      { text: 'Regardez F8 Graph : passes horizontales de l\'ébauche, puis passe de contour, puis la finition avec l\'outil 2.', src: 'manuel p. 3-4' },
      { text: 'Mesurez le cône : il est un peu trop gros (≈ Ø33,2). La pointe de la plaquette est arrondie (R0,4) et le programme décrit une pointe vive ; sur un cône ou un arc, l\'arrondi laisse de la matière. G70 ne peut pas corriger cela (pas de compensation pendant un cycle).', src: 'manuel p. 11-7 ; chap. 15, message 605' },
      ...RUN,
    ],
    checks: [
      { kind: 'outer', z: -8, dia: 24, tol: 0.05, label: 'Ø24' },
      // Sans compensation, le bec rond R0,4 laisse ~0,18 mm de trop sur le diamètre du cône (p. 11-7) :
      // tolérance élargie ici, l'exercice 6 montre comment l'éviter avec G42.
      { kind: 'outer', z: -20, dia: 33, tol: 0.25, label: 'cône : Ø33 au milieu (± 0,25 : sans compensation de bec, voir exercice 6)' },
      { kind: 'outer', z: -30, dia: 36, tol: 0.05, label: 'Ø36' },
    ],
    more: 'Supprimez « G70 » et relancez : la pièce garde la surépaisseur (Ø24,6 au lieu de 24). Mesurez-la.',
  },
  {
    id: 'ex3',
    title: 'Gorge large et perçage avec débourrage',
    codes: 'G75, G83',
    goal: 'Faire une gorge de 8 mm de large avec une plaquette de 3 mm (G75 décale les plongées), puis percer Ø10 sur 25 mm (G83 dégage les copeaux).',
    file: 'exercice3-g75-g83.cnc',
    program: EX3,
    steps: [
      ...START,
      { text: 'G75 R0.5 (1re ligne) règle le petit recul après chaque plongée ; la 2e ligne donne le fond X40, la dernière position Z-25, l\'incrément de plongée P et le pas en Z Q.', src: 'manuel p. 11-19' },
      { text: 'Largeur de la gorge = largeur de la plaquette + décalage total en Z : 3 + 5 = 8 mm.', src: 'manuel p. 11-19' },
      { text: 'Pour G83, le foret doit être sur l\'axe (X0). R2 = plan de dégagement à 2 mm de la face, Q5 = profondeur avant chaque dégagement.', src: 'manuel p. 11-21 ; R absolu = hypothèse du simulateur' },
      ...RUN,
    ],
    checks: [
      { kind: 'outer', z: -24, dia: 40, tol: 0.05, label: 'fond de gorge Ø40' },
      { kind: 'outer', z: -32, dia: 50, tol: 0.05, label: 'Ø50 après la gorge' },
      { kind: 'inner', z: -10, dia: 10, tol: 0.1, label: 'trou Ø10' },
    ],
    more: 'Remplacez G83 par « G74 R1 » puis « G74 Z-25 Q5000 F0.1 » : même perçage avec le cycle G74. Q5000 sans point = 5,000 mm (virgule implicite, manuel p. 14-31).',
  },
  {
    id: 'ex4',
    title: 'Fileter M24 × 2 avec G76',
    codes: 'G71, G76',
    goal: 'Tourner un téton Ø24 puis le fileter au pas de 2 mm en plusieurs passes calculées par le cycle.',
    file: 'exercice4-filetage-g76.cnc',
    program: EX4,
    steps: [
      ...START,
      { text: 'Ligne 1 de G76 : P011060 = 01 passe de finition, 10 = chanfrein de 1 pas (en dixièmes), 60 = angle de pénétration.', src: 'manuel p. 11-20' },
      { text: 'Ligne 2 : X21.55 = diamètre à fond de filet, P1.23 = hauteur du filet, Q0.35 = profondeur de la 1re passe. Les passes suivantes sont de plus en plus fines (Q × √N).', src: 'manuel p. 11-20, 11-21' },
      { text: 'Pendant le filetage, le bouton d\'avance et FEED HOLD n\'agissent pas : le chariot suit la broche. FEED HOLD s\'arrête à la fin de la passe.', src: 'manuel p. 2-2 et 2-3, « CAUTION »' },
      { text: 'Le départ est à Z5 : il faut une course d\'élan avant la pièce pour que le chariot soit à la bonne vitesse.', src: 'pratique d\'atelier (non tirée du manuel)' },
      ...RUN,
    ],
    checks: [
      { kind: 'outer', z: -10, dia: 24, tol: 0.05, label: 'Ø24 (diamètre nominal du filet)' },
      { kind: 'thread', z: -10, label: 'filetage présent' },
    ],
    more: 'Essayez le filetage en une seule passe par ligne avec G92 : « G92 X23.2 Z-20 F2 » puis « X22.6 », « X22 », « X21.55 » (manuel p. 11-24).',
  },
  {
    id: 'ex5',
    title: 'Répéter une gorge avec un sous-programme',
    codes: 'M98, M99, O9100',
    goal: 'Écrire une gorge une seule fois dans un sous-programme et l\'appeler trois fois.',
    file: 'exercice5-sous-programme.cnc',
    program: EX5,
    steps: [
      ...START,
      { text: 'Le sous-programme commence par O9100 et finit par M99. Écrit dans le programme, il n\'est pas exécuté au passage : seulement par M98.', src: 'manuel p. 10-2 et p. 12-7' },
      { text: 'M98 P9100 L3 appelle le sous-programme 9100 trois fois (L = répétitions).', src: 'manuel p. 12-7' },
      { text: 'Le sous-programme se déplace en W (incrémental) : chaque passage décale la gorge de 10 mm. Avec Z (absolu), les trois gorges seraient au même endroit.', src: 'manuel p. 10-1, « W » ' },
      { text: 'En SINGLE BLOCK, la ligne surlignée saute dans le sous-programme puis revient.', src: 'choix du simulateur' },
      ...RUN,
    ],
    checks: [
      { kind: 'outer', z: -16.5, dia: 44, tol: 0.05, label: '1re gorge Ø44' },
      { kind: 'outer', z: -26.5, dia: 44, tol: 0.05, label: '2e gorge Ø44' },
      { kind: 'outer', z: -36.5, dia: 44, tol: 0.05, label: '3e gorge Ø44' },
      { kind: 'outer', z: -21, dia: 50, tol: 0.05, label: 'Ø50 entre les gorges' },
    ],
    more: 'Mettez L5 au lieu de L3 : combien de gorges ? Déplacez le bloc O9100 … M99 après M98 et regardez le message d\'erreur.',
  },
  {
    id: 'ex6',
    title: 'Finir un cône juste avec la compensation G42',
    codes: 'G42, G40, G71',
    goal: 'Même pièce que l\'exercice 2, mais la finition est écrite en G1 avec G42 : le contrôle décale la trajectoire du rayon de bec et le cône sort à la cote.',
    file: 'exercice6-g42.cnc',
    program: EX6,
    steps: [
      ...START,
      { text: 'F1 Tool Library : vérifiez la ligne de l\'outil 2. Nose Radius = 0,4 et Nose Vector = 3 (outil extérieur, coupe vers le mandrin). Sans ces deux valeurs, G42 ne fait rien.', src: 'manuel p. 4-7 et 4-16 ; p. 11-8 et 11-9, figures des vecteurs' },
      { text: 'G42 = outil à DROITE du profil quand on regarde dans le sens du mouvement (tournage extérieur vers le mandrin). G41 = à gauche (alésage).', src: 'manuel p. 11-7, « Rules of Thumb »' },
      { text: 'La ligne qui suit G42 doit être un G0 ou un G1 (pas un arc) : c\'est le mouvement de mise en route.', src: 'manuel p. 11-9 ; chap. 15, message 603' },
      { text: 'Pas de cycle (G70, G71…) pendant la compensation : annulez-la avec G40 avant. Pas de G28 non plus.', src: 'manuel chap. 15, messages 605 et 608' },
      { text: 'Dans F8 Graph, la passe de finition est décalée du profil écrit : c\'est la pointe théorique de l\'outil qui est tracée, décalée pour que l\'arrondi touche le bon profil.', src: 'choix du simulateur' },
      ...RUN,
    ],
    checks: [
      { kind: 'outer', z: -8, dia: 24, tol: 0.05, label: 'Ø24' },
      { kind: 'outer', z: -20, dia: 33, tol: 0.05, label: 'cône : Ø33 au milieu (± 0,05 grâce à G42)' },
      { kind: 'outer', z: -30, dia: 36, tol: 0.05, label: 'Ø36' },
    ],
    more: 'Remplacez G42 par G41 et regardez F8 Graph : l\'outil passe du mauvais côté et creuse la pièce. Mettez ensuite Nose Radius = 0 dans la table : le message d\'avertissement apparaît.',
  },
  {
    id: 'ex7',
    title: 'Charioter en boucle avec des variables',
    codes: '#100, IF, GOTO',
    goal: 'Le programme calcule lui-même ses passes : il retire 2 mm au diamètre à chaque tour de boucle, jusqu\'au Ø40 demandé. Changer une seule ligne (#100) change la pièce.',
    file: 'exercice7-variables.cnc',
    program: EX7,
    steps: [
      ...START,
      { text: '#100 à #103 sont des variables : #100 = 40 range 40 dans la variable 100. #100 à #149 repartent à zéro au début de chaque programme.', src: 'manuel p. 10-5, tableau des variables' },
      { text: 'G0 X#101 : la valeur de la variable sert de cote. Un calcul s\'écrit entre crochets : X[#101+2].', src: 'manuel p. 10-4 et 10-8' },
      { text: 'IF [#101 GT #100] GOTO 10 : tant que le diamètre n\'est pas atteint, le programme repart au bloc N10. La condition s\'écrit entre crochets quand il n\'y a pas de THEN.', src: 'manuel p. 10-9 et 10-10' },
      { text: 'Avancez en SINGLE BLOCK : les lignes de calcul passent sans arrêter le chariot ; regardez le Ø diminuer de 2 mm à chaque passe.', src: 'manuel p. 2-3 ; p. 10-9, « NOTICE »' },
      ...RUN,
    ],
    checks: [
      { kind: 'outer', z: -15, dia: 40, tol: 0.05, label: 'Ø40 sur 30 mm' },
      { kind: 'outer', z: -40, dia: 50, tol: 0.05, label: 'Ø50 conservé au-delà' },
    ],
    more: 'Remplacez « #100 = 40 » par « #100 = 37 » : la dernière passe ne fait plus que 1 mm. Puis essayez INPUT "Diametre final ?" #100 : le programme vous demande la cote (CYCLE START pour valider).',
  },
];

/** Résultat d'un contrôle. */
export interface CheckResult {
  label: string;
  ok: boolean;
  /** Valeur mesurée, lisible. */
  measured: string;
}

/**
 * Contrôle la pièce. Les cotes Z de l'exercice sont dans le repère programme (origine pièce active) ;
 * on les ramène au brut avec l'origine pièce et le correcteur de l'outil 1 (pointe = chariot pour l'outil 1).
 */
export function checkPart(ex: Exercise, stock: Stock, wcs: Pos, library: ToolLibrary): CheckResult[] {
  const off = totalOffset(library, 1);
  const toStock = (z: number) => wcs.z + off.z + z;
  return ex.checks.map((c) => {
    const z = toStock(c.z);
    if (c.kind === 'outer') {
      const d = caliper(stock, z);
      return { label: c.label, ok: Math.abs(d - c.dia) <= c.tol, measured: `Ø${d.toFixed(2)}` };
    }
    if (c.kind === 'inner') {
      const d = Math.round(innerRadiusAt(stock, z) * 2 * 100) / 100;
      return { label: c.label, ok: Math.abs(d - c.dia) <= c.tol, measured: d > 0 ? `trou Ø${d.toFixed(2)}` : 'pas de trou' };
    }
    const i = Math.floor(z / CELL + 1e-6);
    const root = i >= 0 && i < stock.threadRoot.length ? stock.threadRoot[i] : 0;
    return { label: c.label, ok: root > 0, measured: root > 0 ? `fond Ø${(root * 2).toFixed(2)}` : 'pas de filet' };
  });
}
