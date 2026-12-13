# Simulateur de tour CNC DY 410

Simulateur **pédagogique** de la commande du tour DY 410 CNC d'un fablab : pupitre opérateur reproduit touche par touche,
écran de commande, prise d'origine, jog, manivelle, broche et arrosage, réglage des outils et de l'origine pièce, MDI. Il sert à découvrir les menus et les boutons
avant de passer sur la vraie machine.

> Simulateur pédagogique indépendant, non affilié au fabricant de la commande ni à celui de la machine.
> Il ne remplace ni le manuel ni la formation sur la machine réelle.

- **Appli web statique** : aucune IA, aucun serveur, aucun compte. Tout tourne dans le navigateur.
- **Hors ligne** (PWA) : après une première ouverture, l'appli fonctionne sans connexion et peut s'installer sur tablette.
- **Tactile d'abord** : grandes touches, appui maintenu pour le jog continu, bouton d'avance et manivelle qui se tournent au doigt.
- **Mode Découverte** : touchez « Découverte » puis n'importe quelle touche du pupitre pour savoir à quoi elle sert (avec la page du manuel).

Adresse prévue : <https://guenserc.github.io/DY-410-CNC/>

## Ce que fait la phase 1

| Fonction | Source |
|---|---|
| Prise d'origine au démarrage (CYCLE START, X puis Z vers leur limite +) | manuel p. 1-4, « Machine Home » |
| Jog continu / incrémental, x1 x10 x100, lent / rapide | manuel p. 2-1 et 2-2 |
| Manivelle MPG (100 crans par tour, un incrément par cran) | manuel p. 2-2, « MPG » ; 100 crans = hypothèse |
| Broche AUTO/MAN, +, 100 %, −, CW/CCW, marche I / arrêt O | manuel p. 2-3 et 2-4 |
| Arrosage AUTO/MAN, flood, mist | manuel p. 2-4 |
| CYCLE START, FEED HOLD, CYCLE CANCEL, SINGLE BLOCK, TOOL CHECK | manuel p. 2-2 et 2-3 |
| Arrêt d'urgence, correction d'avance 0-200 % | manuel p. 2-2 et 2-3 |
| Écran : DRO (X en diamètre), fenêtre d'état, messages, touches F1-F10 | manuel p. 1-1, 1-2, chap. 3 |
| Raccourcis clavier (Alt+S, Espace, Alt+J, Ctrl+A…) | manuel p. 2-5 à 2-8 |
| Gammes de broche L 25-380, M 75-1100, H 200-3000 tr/min | plaque de la machine (photo) |
| Vue de dessus du tour, contact outil/pièce et collision mandrin signalés | choix du simulateur |

## Ce qu'ajoute la phase 2 : réglages et vue 2D

| Fonction | Source |
|---|---|
| Table d'outils (F1 Setup ► F2 Tool Offset) : Tool Loc, Tool Orient, Tool Type, Approach, X/Z Offset, Nose Radius, Nose Vector, Spin Dir, Max Spin, Coolant, Description ; 20 correcteurs ; schéma d'aide des Nose Vectors ; X Diam / Z Ref / Entry mode ; F1 et F5-F8 selon la colonne ; F10 Save | manuel p. 4-1 à 4-3, 4-6, 4-7 (relu en détail en phase 3) |
| Foret, foret à centrer, taraud : X Diam = 0 et comparateur simulé pour centrer l'outil | manuel p. 4-12 |
| Réglage par affleurement : F1 X Diam + F2 ► F5 (X), F1 Z Ref + F2 ► F6 (Z), F3 ATC | manuel p. 4-8, 4-9, 4-13, 4-14 |
| Usure des outils (F9 Tool Wear, Clear All) | manuel p. 4-4 et 4-5 |
| Origine pièce (F1 Setup ► F1 Part) : Position, Tool Number, F8 Set X, Set All WCS, F6/F7 G54-G59, F9 tableau des repères | manuel p. 5-1 à 5-8 |
| MDI (F3, Alt+M) : une ligne puis CYCLE START | manuel p. 3-2 |
| G-code de niveau 1 : G00-G03, G04, G20/G21, G28, G40, G50, G53, G54-G59, G96-G99, M00-M09, M30, T, S, F, U/W, R, I/K | manuel chap. 10 à 12 |
| Messages d'erreur numérotés (501-506, 511, 903, 905-907) | manuel chap. 15 |
| Brut usiné en profil, pied à coulisse au toucher, tracé rapide/travail, zoom pièce, brut neuf | plan du simulateur |
| Chocs signalés : outil broche arrêtée, rapide dans la matière, porte-outil, changement d'outil près de la pièce | sécurités pédagogiques du simulateur |
| Table d'outils pré-réglée ou vierge (Réglages) | choix du simulateur |

Hypothèses de la phase 2, à vérifier sur la vraie machine : tourelle motorisée à 8 postes, jeu d'outils
(ébauche, finition, gorge 3 mm, filetage, foret Ø10, barre à aléser), ordre des actions dans une ligne
(T, S, M3/M8, mouvement, M5/M9, G4).

## Ce qu'ajoute la phase 3 : programmes

| Fonction | Source |
|---|---|
| F2 Load Job : liste des programmes, flèches, F5 Date/Alpha, F6 Edit, F8 Graph, F10 Accept | manuel p. 3-2 |
| F2 USB/LAN = import d'un fichier .cnc de l'appareil ; F1 New, F3 Export, F4 Delete | ajouts du simulateur (programmes gardés dans le navigateur) |
| F6 Edit : éditeur avec numéros de ligne, F1 Check (vérification), F10 Save | manuel p. 3-3 ; F1 Check = ajout du simulateur |
| F8 Graph : trajectoire de la pointe réelle de chaque outil, F4 durée estimée, F5 Redraw, F7-F9 zoom, vitesse du tracé au bouton d'avance | manuel p. 3-4 et 3-5 |
| CYCLE START en deux temps (vérification puis départ), ligne en cours surlignée | manuel p. 2-2, « Cycle Start » ; chap. 6 |
| SINGLE BLOCK, FEED HOLD, CYCLE CANCEL (et Échap), TOOL CHECK pendant un job | manuel p. 2-2, 2-3 ; chap. 6 « Canceling a Job » |
| M00, M01 (Optional Stops), M02/M30 (retour au début), saut de bloc « / » | manuel p. 12-3, 12-4 ; chap. 6 « F4 /Skips » |
| F4 Run : F1 Resume Job, F2 Search (ligne, N, T ; F1 Tool Change YES/NO), F4 /Skips, F5 Block Mode, F6 Optional Stops, F9 Rapid On/Off | manuel chap. 6, « Run menu » |
| Écran d'exécution : F4 Skips, F5 Auto, F6 Stops off, F9 Rapid | manuel chap. 6, p. 6-1 |
| M41, M42, M43 : gamme de broche par le programme (si réglé ainsi) | manuel p. 12-5 |
| Exemples : dressage et chariotage, ébauche et finition de profil (G02, G96), exemple du chapitre 13 | manuel chap. 13 (outils adaptés, voir l'en-tête du fichier) |

Choix du simulateur, à confirmer sur la vraie machine : en reprise (Resume, Search), la broche, la vitesse et
l'arrosage demandés avant la ligne sont remis en route ; le jog est bloqué pendant un programme ; l'éditeur
est une zone de texte simple (au lieu de CodeMirror prévu au plan), plus légère sur tablette.

## Ce qu'ajoute la phase 4 : cycles, sous-programmes, exercices

Relecture du manuel faite avant de coder, avec les écarts relevés : [docs/relecture-phase4.md](docs/relecture-phase4.md).

| Fonction | Source |
|---|---|
| G90, G92, G94 : cycles simples, modaux (une ligne « X42 » refait le cycle), conicité R, P et L de G90 | manuel p. 11-1, 11-22 à 11-26 |
| G71, G72 : ébauche par passes, formes à 1 et 2 lignes, surépaisseurs U W I K, dégagement R et angle A | manuel p. 11-13 à 11-15 |
| G73 : répétition de profil ; G70 : finition une ou plusieurs passes (paramètre 247) | manuel p. 11-12, 11-16, 11-17 |
| G74, G75 : plongées avec débourrage, rainure de face, gorge large, perçage | manuel p. 11-17 à 11-19 |
| G32, G92, G76 : filetage ; passes D×√N, passe mini, surépaisseur, finitions, chanfrein, angle de pénétration | manuel p. 11-6, 11-20, 11-21, 11-24 |
| G83, G84, G85 : perçage avec débourrage, taraudage, alésage ; G80 | manuel p. 11-21, 11-22 |
| Correction d'avance et FEED HOLD sans effet pendant un filetage ou un taraudage | manuel p. 2-2, 2-3 |
| « Virgule implicite » des D, P, Q (paramètres 245, 246) | manuel p. 14-31 |
| M98 P… L…, M99, sous-programmes O9100-O9999 intégrés, fichiers Oxxxx.cnc, 20 niveaux | manuel p. 10-2, 12-7 |
| Paramètres des cycles (43, 44, 49 à 53, 58, 73, 83, 245 à 247) dans Réglages | manuel chap. 14 |
| 5 exercices guidés avec étapes sourcées et « Vérifier ma pièce » | plan du simulateur |
| Filet dessiné en dents dans la vue (le profil ne peut pas montrer l'hélice) | choix du simulateur |

Choix du simulateur, à confirmer sur la vraie machine : après G71/G72/G73 le programme reprend après le bloc Q ;
R de G83 = cote Z absolue du plan de dégagement ; incrément de plongée de G75 en rayon ; taraudage à gauche avec M29
(ajouté en phase 5a) ; un T dans un profil est refusé.

## Ce qu'ajoute la phase 5a : G-code niveau 3

Bilan et relecture du manuel faits avant de coder : [docs/bilan-phase5.md](docs/bilan-phase5.md).
Pas de vue 3D ni d'options payantes pour l'instant (décision du 13/12/2026).

| Fonction | Source |
|---|---|
| G41 / G42 / G40 : compensation du rayon de bec (Nose Radius et Nose Vector de la table d'outils), mise en route avant le point de départ de la coupe, angles extérieurs arrondis | manuel p. 11-7 à 11-9, p. 4-7 et 4-16 |
| Messages 601 (pas de compensation en MDI), 603, 605 (pas de cycle pendant la compensation), 606, 608, 328 | manuel chap. 15 |
| Bec rond simulé dans l'enlèvement de matière : sans G41/G42, un cône ou un arc garde un peu de matière | manuel p. 11-7 |
| G10 : changer une ligne de la table d'outils (P1-P99) ou un paramètre des cycles (P1000 + n) depuis le programme | manuel p. 11-5 |
| G22 / G23 : enveloppe de travail ; F9 ► F3 Work Envelope pour la régler | manuel p. 11-5, 5-9 |
| G28, G30 P1-P4, G29 : points de retour par un point intermédiaire ; F9 ► F1 Return Points pour les régler | manuel p. 11-5, 11-6, 5-8 |
| G52 : décalage local de tous les repères | manuel p. 11-10 |
| M29 P1 : taraudage à gauche avec G84 | manuel p. 12-4 |
| M102 : fin et redémarrage du programme ; M108 / M109 : réactiver / bloquer les potentiomètres | manuel p. 12-8, 12-9 |
| M1000 à M1015 : couleur des avances dans F8 Graph (seuls sur leur ligne) | manuel p. 12-16 |
| Exercice 6 : la pièce de l'exercice 2 finie avec G42, cône à la cote | plan du simulateur |

Choix du simulateur, à confirmer sur la vraie machine : un arc compensé est suivi par petites cordes ; les
potentiomètres bloqués par M109 sont réactivés en fin ou arrêt de programme ; G22 lit X et I en diamètre.

## Ce qu'ajoute la phase 5a, partie 2 : variables, macros et menus

| Fonction | Source |
|---|---|
| Expressions entre crochets, opérateurs et fonctions, substitution « $ » | manuel p. 10-4 |
| Variables # : #1-#33 (arguments), #100-#159, #300-#399 (texte), #29000-#31999 ; système : repères, modes, positions, table d'outils, paramètres | manuel p. 10-5 à 10-8 |
| GOTO, IF … THEN … ELSE, INPUT ; arrondi des comparaisons (paramètre 144) | manuel p. 10-9, 10-10, 14-26 |
| G65 : appel de macro avec arguments (P ou "fichier.cnc", L, jeux I J K) | manuel p. 11-11 |
| M200, M201, M224, M225 : messages et saisies formatés | manuel p. 12-14 |
| M26 (origine d'un axe), M91 / M92 (vers les contacts d'origine), M93 (puissance des moteurs) | manuel p. 12-4 à 12-6 |
| Setup ► F4 Feed (Power Feed) : Abs, Inc, Free XZ, Power XZ ; manivelles quand les moteurs sont libres | manuel p. 6-5 |
| F10 RTG du menu Run : graphique pendant l'exécution, F7 Clear, F8 G-Code, F9 Trail | manuel p. 6-1, 6-2, 6-5 |
| F7 Utility ► F9 Logs : journal, statistiques, export | manuel p. 7-3 |
| Exercice 7 : passes en boucle avec des variables | plan du simulateur |

Choix du simulateur, à confirmer sur la vraie machine : axe 1 = X et axe 2 = Z pour #5021, #5041, #2501… (les
exemples du manuel parlent de Z, p. 10-8) ; valeurs de position X en diamètre ; un sous-programme M98 partage les
#1-#33 de l'appelant, une macro G65 a les siens ; le programme est vérifié jusqu'à la première saisie INPUT
seulement ; les contacts d'origine de M91/M92 sont aux bouts de course ; la machine a-t-elle des manivelles ?

## Réglages

Ce qu'on ne connaît pas encore de la vraie machine est réglable dans **Réglages** et reste enregistré dans le navigateur :
unités (mm par défaut, ou pouces), tourelle devant (X+ vers l'opérateur) ou derrière, nombre de postes (8),
gammes de broche, choix de la gamme (levier sur la machine, ou M41/M42/M43 dans le programme), arrêt à chaque
changement d'outil (tourelle manuelle), verrouillage de porte (désactivé), vitesses de jog, courses, mandrin et brut.

Questions encore ouvertes sur la vraie machine (chacune correspond à un réglage) : version du logiciel (Alt+V,
manuel p. 2-8), nombre de postes et outils montés, façon de choisir la gamme de broche, blocage du cycle porte
ouverte, et photos de l'écran allumé pour ajuster les menus.

## Développement

Prérequis : Node.js 22 ou plus.

```bash
npm install
npm run dev      # serveur local, ouvert aussi sur le réseau (tablette)
npm test         # tests du modèle de machine (Vitest)
npm run build    # version statique dans dist/
```

Organisation du code :

- `src/machine/` : le cœur, sans affichage. `settings.ts` (réglages), `machine.ts` (états, mouvements, coupe),
  `tools.ts` (outils réels et table des correcteurs), `stock.ts` (brut et enlèvement de matière), `setup.ts`
  (sauvegarde des réglages), `screens.ts` (logique des écrans Tool, Tool Wear, Part Zero, MDI), tests `*.test.ts`.
- `src/gcode/` : `parser.ts` (lecture d'une ligne), `interpreter.ts` (codes G/M → actions de la machine),
  `cycles.ts` (géométrie des cycles), `flow.ts` (ordre des lignes, sous-programmes M98/M99) et
  `dryrun.ts` (marche à blanc : graphique, durée, vérification, état pour Resume/Search), avec tests.
- `src/machine/exercises.ts` (exercices guidés et contrôle de la pièce), `src/machine/programs.ts` (exemples et programmes enregistrés) et `jobScreens.ts` (logique des écrans Load Job,
  Edit, Graph et Run) ; l'exécution du programme est dans `machine.ts` (section « programmes (jobs) »).
- `src/ui/` : `Panel.tsx` (pupitre), `Screen.tsx` (écran de commande), `SetupScreens.tsx` (fenêtres de réglage),
  `JobScreens.tsx` (fenêtres de programme), `Exercises.tsx` (liste et panneau des exercices),
  `View2D.tsx` (vue du tour), `Mpg.tsx`, `Knob.tsx`, `MachineSide.tsx` (gammes et porte), `useKeyboard.ts` (raccourcis),
  dialogues d'aide et de réglages.

Les commentaires et messages citent la page du manuel d'où vient chaque comportement ; ce qui n'en vient pas est marqué
« choix du simulateur ».

## Publication

Le workflow `.github/workflows/pages.yml` teste chaque pull request et publie `main` sur GitHub Pages.
À faire une fois : **Settings > Pages > Build and deployment > Source = GitHub Actions**.

## Licence

GPL-3.0, voir [LICENSE](LICENSE). Bibliothèques utilisées : React, Vite, vite-plugin-pwa / Workbox (licences MIT, compatibles).
Le manuel du constructeur n'est pas redistribué ici.
