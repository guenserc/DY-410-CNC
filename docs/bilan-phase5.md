# Bilan avant la phase 5 et relecture du manuel

Source principale : *CNC11 v3.16 T-Series (lathe) Operator's Manual*, fourni par l'utilisatrice. Les pages sont citées
comme imprimées en bas de page (ex. « p. 11-7 »). Bilan fait le 13/12/2026, **avant** de coder la phase 5 : rien
n'est définitif, tout ce qui suit est une proposition à valider.

## 1. En bref

- Le MVP prévu au plan (phases 1 à 4) est **codé**. Les phases 1 à 3 sont en ligne ; la phase 4 attend son merge
  (PR 5, ouverte le 12/12, sans conflit, 94 tests verts, build OK).
- La phase 5 du plan regroupe trois chantiers de tailles très différentes : **G-code niveau 3** (dont la
  compensation de rayon G41/G42), **Intercon** (programmation conversationnelle, chap. 8 et 9) et la **vue 3D**.
  Je propose de la découper en trois sous-phases livrées chacune par sa PR, en commençant par le G-code niveau 3.
- **Décision de Habi (13/12/2026)** : pas de vue 3D ni d'options payantes pour l'instant. La phase 5 commence donc par
  le G-code niveau 3 (5a) ; la 3D (5c) et les options payantes (§ 7.2) sont reportées.
- Le plan lui-même a quelques lignes périmées (G53 et G73 déjà faits, 3D annoncée « phase 4 » à deux endroits).
- Questions machine toujours sans réponse : version du logiciel, postes et outils, choix de gamme, porte, photos
  d'écran. S'y ajoutent trois questions propres à la phase 5 (§ 7).

## 2. État du dépôt (13/12/2026)

| PR | Contenu | État |
|---|---|---|
| [1](https://github.com/guenserc/DY-410-CNC/pull/1) | Phase 1 : console, écran, prise d'origine, jog, MPG, broche, arrosage | mergée le 10/12 |
| [2](https://github.com/guenserc/DY-410-CNC/pull/2) | Phase 2 : table d'outils, affleurement, origine pièce G54-G59, MDI, vue 2D usinée | mergée le 12/12 |
| [3](https://github.com/guenserc/DY-410-CNC/pull/3) | Phase 3 : Load Job, Edit, Graph, Run, exécution, Resume/Search, 3 exemples | mergée le 12/12 |
| [4](https://github.com/guenserc/DY-410-CNC/pull/4) | Table d'outils relue au chapitre 4 | mergée le 12/12 |
| [5](https://github.com/guenserc/DY-410-CNC/pull/5) | Phase 4 : cycles G70-G76, G90/G92/G94, G83-G85, M98/M99, 5 exercices | **ouverte**, mergeable |

Vérifications faites sur la branche de la PR 5 : `npm test` (94 tests, 5 fichiers, tous verts), `tsc --noEmit` sans
erreur, `npm run build` OK (PWA générée). Le site en ligne est donc encore en version 0.3 (phase 3) tant que la PR 5
n'est pas mergée.

## 3. Fait / prévu au plan

| Phase du plan | Prévu | État |
|---|---|---|
| P0 Relevés et cadrage | réponses aux questions, photos de l'écran réel, maquette console | partiel : console faite d'après la photo du pupitre ; photos d'écran et plusieurs réponses manquent (§ 7) |
| P1 Console et écran | pupitre, DRO, menus F, origine, jog, MPG | fait |
| P2 Réglages et vue 2D | table d'outils, affleurement, G54, MDI, vue 2D | fait (G54-G59) |
| P3 G-code niveau 1 | charger, éditer, graphique, cycle start, bloc à bloc | fait |
| P4 Cycles niveau 2 = MVP | G70-G76, G90/92/94, G83-85, exemples, 5 exercices | fait, PR 5 à merger ; jalon « exemple chap. 13 OK » couvert par un test (phase3.test.ts) |
| P5 Après le MVP | niveau 3 et G41/G42, vue 3D, Intercon | à faire : objet de ce bilan |

## 4. Dettes et écarts relevés

### 4.1 Dans le code

| Écart | Où | Conséquence | Proposition |
|---|---|---|---|
| L'outil enlève la matière comme un **point** (la pointe théorique), sans tenir compte du rayon de bec | `src/machine/stock.ts` | Sans G41/G42, un vrai outil laisse de la matière sur les cônes et les arcs (p. 11-7, « Imaginary Tool Nose ») ; le simulateur ne le montre pas, donc la compensation n'aurait aucun effet visible | Phase 5a : enlever la matière avec un bec rond de rayon R, placé selon le Nose Vector |
| Le point G28 est l'origine machine, non réglable | `machine.ts` (toolCheck), `interpreter.ts` (g28) | Le manuel prévoit 4 points de retour réglables, dont G28 = position de TOOL CHECK et de changement d'outil (p. 5-6, p. 11-5) | Phase 5a : écran F9 WCS Table ► F1 Reference Return Points, G30 P1-P4, G29 |
| M29 (taraudage à gauche) non simulé | PR 5, hypothèse notée | refus d'un code du manuel (p. 12-4) | Phase 5a : petit ajout |
| Écran Run-Time Graphics absent (F10 RTG On/Off, F7 Clear, F8 G-Code, F9 Trail) | écran d'exécution | la vue 2D est toujours visible, ce qui ne gêne pas, mais la touche F10 du manuel manque | Phase 5a : ajouter la touche et ses 3 fonctions (p. 6-2, 6-5) |
| F1 Setup ► F4 Feed (Power Feed) et F7 Utility répondent « après le MVP » | `src/ui/Screen.tsx` | menus du manuel inaccessibles | Power Feed en 5a (p. 6-5 : F1 Abs, F2 Inc, F3 Free XZ, F4 Power XZ, utile avec les volants du tablier visibles sur la photo) ; Utility en 5a seulement F9 Logs (journal des messages), le reste n'a pas de sens dans un navigateur |
| F5 CAM répond « phase 5 » | `src/ui/Screen.tsx` | — | Intercon = phase 5b |
| Tablier du chariot : volants X/Z et arrêt d'urgence local de la photo non simulés | plan, § machine | prévu au plan comme « simulable comme le MPG » | Avec F3 Free XZ (5a) : volants actifs seulement moteurs libérés |
| GoatCounter (mesure d'audience) non intégré | plan, phase 1 | pas de statistiques de visite | En attente d'un compte GoatCounter créé par Habi (un code de site suffit) |

### 4.2 Dans le plan (document du 10/12)

- Tableau « Codes G et M à couvrir », niveau 3 : **G53** est fait depuis la phase 2, et **G73** est un cycle de
  profil (p. 11-16), fait en phase 4. À retirer du niveau 3.
- La 3D est annoncée « Three.js (phase 4) » dans le tableau des choix techniques et « la 3D vient en phase 4 » dans
  les risques, alors que la feuille de route la met en phase 5. La feuille de route fait foi.
- « 8 outils de base » au MVP : la table pré-réglée en contient 6 (ébauche, finition, gorge, filetage, foret,
  barre à aléser), sur une tourelle réglée à 8 postes. Écart assumé (hypothèse de la phase 2).
- Éditeur : CodeMirror prévu, zone de texte simple livrée (choix de la phase 3, plus léger sur tablette).

## 5. Relecture du manuel pour la phase 5

### 5.1 Codes G du niveau 3 (chap. 11)

| Code | Ce que dit le manuel | Page | Simulateur aujourd'hui | À faire en phase 5 |
|---|---|---|---|---|
| G41, G42, G40 | Compensation de rayon de bec à gauche / à droite du sens de déplacement, du rayon de l'outil actif. Toujours programmer « comme un tour à tourelle arrière, broche à gauche ». Règles : en extérieur, vers Z− = G42, vers Z+ = G41 ; en intérieur, l'inverse. Doit être active **avant** d'atteindre le point de départ de coupe (p. 11-9). La direction de la pointe théorique vient du Nose Vector 0-9 (figures p. 11-8 et 11-9). Exemple « G41 T03 » | p. 11-7 à 11-9 | G40 accepté ; G41/G42 refusés | Calcul du trajet décalé (droites et arcs, raccords), avec Nose Radius et Nose Vector de la table (p. 4-7, 4-16). Vue : trajet programmé et trajet compensé |
| G10 | Écrit dans la table d'outils (P = n° de correcteur ; X, Z, R rayon, Q nose vector) ou un paramètre machine (P1073 = paramètre 73) | p. 11-5 | refusé | Faisable : mêmes champs que l'écran Tool Offset ; paramètres limités à ceux déjà dans Réglages |
| G22, G23 | Enveloppe de travail en coordonnées machine : Z et X = limites +, « I et J » = limites −. Modal jusqu'à G23 ou fin de job. Message « axis work envelope exceeded » | p. 11-5 | refusé | Faisable. Voir incohérence 6.1 (J n'existe pas sur un tour) |
| G28 | Retour au point de référence n° 1 **par un point intermédiaire** ; seuls les axes cités bougent ; sans axe, X et Z. Le point intermédiaire est gardé pour G29 | p. 11-5 | fait, vers l'origine machine | Point n° 1 réglable (5.3) et mémorisation pour G29 |
| G29 | Retour du point de référence vers le point intermédiaire, puis vers la cote donnée ; seulement après G28 ou G30 | p. 11-6 | refusé | Faisable |
| G30 | Points de retour 1 à 4 (P1 = G28, sans P = point 2) | p. 11-6 | refusé | Faisable avec 5.3 |
| G52 | Décale l'origine locale ; non cumulatif ; G52 Z0 annule ; agit sur tous les repères | p. 11-10 | refusé | Faisable, très utile avec M98 (exemple du manuel) |
| G54 P1-P12 | Repères étendus 7 à 18 : option payante | p. 11-10, 5-8 | non | Laisser de côté (option payante, peu probable sur la machine) |
| G65 | Appel de macro avec arguments (A-Z sauf G, L, N, O, P) ; I, J, K répétables jusqu'à 10 fois ; macros O9100-O9999 intégrées | p. 11-11 | refusé | Dépend des variables (5.2) |

### 5.2 Variables, expressions et macros (chap. 10)

| Point | Page | Commentaire |
|---|---|---|
| Expressions `[ ]` : + − * / ^ mod, abs, sin, cos, tan (degrés), sqrt, asin, acos, atan, comparaisons (eq, ne…) arrondies selon le paramètre 144, opérateurs logiques et bit à bit | p. 10-4, 14-26 | Écrire un petit évaluateur d'expressions (pas de bibliothèque externe nécessaire) |
| `$` + code ASCII = une lettre (`$88` = X) | p. 10-4 | simple, peu pédagogique : à faire seulement si le coût est faible |
| Variables utilisateur #100-#149 (remises à 0 à chaque job), #150-#159 (gardées), #29000-#31999 ; chaînes #300-#399 | p. 10-5, 10-8 | Faisable ; #150-#159 gardées dans le navigateur |
| Variables système utiles à la formation : position (#5021-#5042), WCS (#2500-#2718), correcteurs (#10000-#19099), états modaux (#4001-#4121), #4201 (en graphique ou non) | p. 10-5, 10-6 | Ne lire/écrire que ce que le simulateur connaît ; refuser le reste avec un message clair (variables PLC, PID, codeurs…) |
| GOTO, IF … THEN … ELSE (non imbriqués), paramètre 145 (branchement rapide) | p. 10-9, 10-10, 14-26 | Faisable sur la base de `flow.ts` (déjà utilisé par M98/M99) ; garde-fou contre les boucles infinies |
| INPUT "message" #var : demande une valeur, CYCLE START pour valider, Échap annule ; ne se dessine pas en graphique | p. 10-10 | Faisable, pédagogique |

### 5.3 Points de retour et repères (chap. 5)

- F1 Setup ► F1 Part ► F9 WCS Table ► **F1 Reference Return Points 1-4** (G28, G30, G30 P3, G30 P4) en
  coordonnées machine, X en **rayon** même en mode diamètre ; F10 Save (p. 5-6, capture d'écran).
- Le point n° 1 est la position de TOOL CHECK et de changement d'outil (p. 5-6, p. 11-5). Le simulateur devra
  donc utiliser ce point, et plus l'origine machine, pour TOOL CHECK (p. 2-3, 6-2).
- F2 Origins of WCS : déjà couvert par le tableau F9 actuel (p. 5-7).
- **F3 Work Envelope** : limites + et − de G22, en coordonnées machine ; les valeurs d'un G22 y sont gardées, si bien
  qu'un G22 suivant n'a pas besoin de les répéter. L'enveloppe ne vaut que pour les mouvements programmés, pas pour
  le jog (p. 5-9).

### 5.4 Codes M (chap. 12)

| Code | Page | Proposition |
|---|---|---|
| M29 (P1 = taraudage à gauche) | p. 12-4 | à faire (5a) |
| M26 (fixe l'origine machine de l'axe), M91/M92 (aller au contact d'origine −/+) | p. 12-4 à 12-6 | à faire (5a) : illustre la prise d'origine du chap. 1 |
| M93 (libère / rend la puissance moteur), Power Feed F3/F4 | p. 12-6, 6-5 | à faire (5a), avec les volants du tablier |
| M102 (recommence sans attendre CYCLE START) | p. 12-8 | à faire (5a), trivial |
| M108/M109 (active / bloque les corrections d'avance et de broche) | p. 12-9 | à faire (5a) : l'élève voit le bouton d'avance sans effet |
| M200/M201 (arrêt avec message), M225 (message temporisé), M224 (saisie) | p. 12-13, 12-14 | à faire avec les variables (5a), car les messages formatés lisent des variables |
| M1000-M1015 (couleur du tracé en F8 Graph) | p. 12-16 | à faire (5a), trivial |
| M00-M11, M41-M43, M98/M99 | p. 12-3 à 12-7 | déjà faits. Note : M41-M43 sont des macros **sans action par défaut** (p. 12-5) ; le réglage « gamme par M41-M43 » reste une hypothèse |
| M10/M11 (mandrin), M13-M47 marqués « (macro) », M50/M51 (axe C), M94/M95, M100/M101, M103-M107, M115-M130, M150/M151, M290, M300 | p. 12-1 à 12-15 | **non simulés** : PLC, fichiers, palpage, axe C, ou sans action standard. Message « non simulé » comme aujourd'hui |
| Macros M (fichiers mfuncXX.mac, M0-M90 personnalisables) | p. 12-2 | non : configuration de l'installateur, sans intérêt pour l'élève |

### 5.5 Intercon (chap. 8 et 9) — pour la phase 5b

- Accès par F5 CAM (p. 8-1) ; le tutoriel passe par « F5 CAM ► F1 ICN » (p. 9-1) : écart à vérifier sur l'écran réel.
- Menu principal : liste d'opérations, F1 File, F2 Modify, F3 Insert, F4 Cut, F5 Paste, F6 Copy, F7 Copy Menus,
  F8 Graph, F9 Setup, F10 Post (génère le G-code et le charge) (p. 8-1 à 8-5).
- Opérations (p. 8-8 à 8-33) : Linear, Arc (4 façons), Drill, Tap, Thread (base de filetages), Profile (G71/G72 + Finish
  Pass G70), Turning, Groove, Cutoff, Other (commentaire, M&G code, axe C, chanfrein, rayon). Chaque opération a
  10 à 20 champs. Aide de calcul « Math Help » (p. 8-35 à 8-40).
- Setup (p. 8-3, 8-4) : reprend les paramètres des cycles déjà dans Réglages (profondeur, dégagement, angle G71,
  G70 multi/simple, débourrage, filetage…).
- Deux tutoriels pas à pas (chap. 9, p. 9-1 et 9-9) : bonne base d'exercices guidés.
- Taille : c'est un **logiciel entier** (éditeur d'opérations + post-processeur). Intercon est aussi le seul chemin
  qui utilise Spin Dir, Max Spin et Coolant de la table d'outils (p. 4-2, 8-42).
- Question : la machine du fablab a-t-elle Intercon ? **Le manuel ne dit pas qu'Intercon est une option payante** :
  il marque « extra-cost » seulement la mesure automatique d'outil (p. 4-17) et les repères 7 à 18 (p. 5-6, 5-8) ;
  l'axe C est une « option verrouillée » (p. 12-5). Le menu F7 Utility ► F8 Options liste les options achetées de la
  machine (p. 1-6, 7-3) : c'est là qu'on le verrait. Correction : une première version de ce bilan disait à tort
  qu'Intercon était une option payante.

### 5.6 Vue 3D — pour la phase 5c

Le manuel n'en parle pas (l'écran CNC11 est en 2D). C'est un objectif pédagogique du plan : voir la pièce et la
machine en relief. Bibliothèque prévue : Three.js (licence MIT, compatible GPL-3.0, gratuite, fonctionne hors
ligne). Point d'attention : poids de la PWA et fluidité sur tablette. La pièce étant de révolution, le profil 2D
actuel (`stock.ts`) suffit pour générer le volume (tour d'un profil autour de l'axe).

### 5.7 Autres points relus

- Mesure automatique d'outil (F2 Measure Tool, F5-F7, p. 4-17, 4-18) : **option payante** avec palpeur. À laisser
  de côté sauf si la machine l'a.
- Chap. 7 Utility (p. 7-1 à 7-3) : sauvegarde, restauration, fichiers, maintenance, rapport, options, journaux. Seul
  **F9 Logs** (journal des messages) a un intérêt pour l'élève.
- Paramètre 10 (affichage et bloc à bloc dans les macros M, p. 14-16) : sans objet si les macros M ne sont pas
  simulées.

## 6. Incohérences relevées dans le manuel

1. **p. 11-5, G22** : les limites − sont données par « I et J », or un tour n'a pas de J (I = X, K = Z, p. 11-4).
   Proposition : accepter I (X−) et K (Z−), et J comme synonyme de K, avec un message d'aide. À vérifier sur la
   machine.
2. **p. 5-6 et 5-9** : la présentation du menu WCS annonce « 2 sections » (points de retour et repères, p. 5-6), mais
   une 3e touche, F3 Work Envelope, est décrite plus loin, isolée en p. 5-9. (Une première version de ce bilan
   disait à tort que le chapitre 5 ne la décrivait pas.)
3. **p. 10-5** : la variable #4003 renvoie « 90 (abs) ou 91 (inc) », alors que sur ce tour G90 est un cycle de
   chariotage et G91 n'existe pas (l'incrémental passe par U/W, p. 10-3). Copie probable du manuel fraiseuse.
4. **p. 10-8** : l'exemple « G90 X[#5041+1+7/32] ; move the Z axis … incrementally » vient lui aussi du manuel
   fraiseuse : sur ce tour, G90 lancerait un cycle de chariotage.
5. **p. 10-10** : l'idiome « IF #6001 » est cité pour retarder INPUT, mais #6001 n'est pas dans le tableau des
   variables (p. 10-5 à 10-8).
6. **p. 6-2 et 11-5** : TOOL CHECK va « à la position d'origine » (p. 6-2) ou « à la position G28 » (p. 11-5, 5-6).
   C'est la même chose tant que le point n° 1 vaut l'origine machine ; le simulateur suivra p. 5-6 (point n° 1).
7. **p. 8-1 et 9-1** : accès à Intercon par F5 CAM directement, ou par F5 CAM ► F1 ICN.
8. **p. 6-5** : numéro de page imprimé « 5 » au lieu de « 6-5 » ; chap. 7 numéroté « 1, 2, 3 » au lieu de « 7-1… ».
9. **Chap. 15, message 901 / p. 11-6** : le message dit que le P de G30 « doit valoir 1 ou 2 », alors que G30 accepte
   P1 à P4 (p. 11-6). Le simulateur accepte P1 à P4.
10. **Chap. 15, message 701 / p. 11-5** : le message exige R pour G10, alors que les exemples de la p. 11-5 changent un
    correcteur sans R (X, Z seuls). Le simulateur exige R seulement pour un paramètre (P1000 + n).
11. **p. 11-7 et chap. 15, message 605** : la p. 11-7 dit qu'il faut compenser dès qu'on coupe un angle ou un rayon, mais
    le message 605 interdit les cycles (dont G70) pendant la compensation. Une finition compensée s'écrit donc en G1/G2/G3
    (exercice 6).
12. **p. 10-5 et 10-8** : le tableau dit « axis 1 = 5041 », mais les exemples écrivent « #5041 ; Z axis » et
    « #2501 = #5021 ; WCS#1 Z ». Sur un tour, l'axe 1 est en général X : le simulateur prend axe 1 = X, axe 2 = Z.
13. **p. 10-2** : l'exemple « G98 P9100 L1 ; Call subprogram » devrait être M98 (G98 = avance par minute, p. 11-1).
14. **p. 10-2 et 11-5** : « G10 P73 R.1 ; Set parameter #73 » (p. 10-2) contredit la p. 11-5, où un paramètre se
    change par P1000 + n (P73 = correcteur d'outil 73). Le simulateur suit la p. 11-5.
15. **p. 12-4** : M30 « Restart Program » a « la même fonction que M2 » ; le nom prête à confusion avec M102 (p. 12-8).

## 7. Proposition de périmètre

### 7.1 Découpage

| Sous-phase | Contenu | Pourquoi dans cet ordre |
|---|---|---|
| **5a — G-code niveau 3 et compléments opérateur** | Bec rond dans l'enlèvement de matière ; G41/G42 ; G10 ; G22/G23 ; points de retour 1-4 (écran F9 ► F1), G28 par point intermédiaire, G29, G30 ; G52 ; variables #, expressions [ ], IF/GOTO, INPUT ; G65 ; M29, M26, M91-M93, M102, M108/M109, M200/M201, M224/M225, M1000-M1015 ; Power Feed (F1 Setup ► F4) avec Free XZ et volants du tablier ; touche RTG (F10) ; F7 Utility ► F9 Logs ; 2 ou 3 exercices (dont un sur G41/G42) | Reste dans le G-code et l'écran CNC11, que les usagers verront sur la machine ; réutilise l'interpréteur existant ; la compensation de rayon est la notion la plus utile pour des pièces justes |
| **5b — Intercon (F5 CAM)** | Menu, opérations, Setup, Graph, Post vers G-code ; les 2 tutoriels du chap. 9 en exercices | Gros morceau ; après 5a. Intercon n'est pas marqué payant dans le manuel ; à confirmer sur la machine (F7 ► F8 Options) |
| **5c — Vue 3D** | Pièce de révolution, mandrin, tourelle, outil ; bascule 2D/3D | **Reportée** (décision de Habi du 13/12/2026) |

Si 5a est trop gros pour une seule PR, je le livrerai en deux PR : (1) bec rond + G41/G42 + points de retour + G10,
G22, G29, G30, G52 + codes M simples ; (2) variables, expressions, IF/GOTO, INPUT, G65, messages M200-M225.

### 7.2 Hors périmètre (proposé)

Options payantes ou verrouillées, reportées à la demande de Habi (13/12/2026) : repères étendus G54 P1-P12,
mesure automatique d'outil, axe C (M50/M51, M151), palpage (M115-M126, M290). Autres points hors périmètre : PLC (M94/M95, M100/M101…),
fichiers de données (M120-M129, M223, M290), commande système M130, macros M personnalisées, utilitaires de
maintenance du chap. 7.

### 7.3 Hypothèses que je prendrais par défaut (toutes réglables)

- G41/G42 : démarrage et arrêt de la compensation sur un mouvement linéaire, comme le recommande la p. 11-9
  (« en effet avant d'atteindre le point de départ de coupe ») ; un arc qui démarre la compensation est refusé avec
  un message. Le manuel ne détaille pas l'entrée et la sortie de compensation.
- Points de retour : n° 1 = origine machine (comportement actuel), n° 2 à 4 = 0 au départ.
- Variables #150-#159 gardées dans le navigateur, comme les programmes.

## 8. Avancement de la phase 5a

Fait : G41/G42/G40 et bec rond dans l'usinage, G10, G22/G23, G28/G29/G30 (P1-P4), G52, M29, M102, M108/M109,
M1000-M1015, écrans F9 ► F1 Return Points et F3 Work Envelope, exercice 6, 24 tests. Voir le README (tableau phase 5a).

Partie 2 (PR suivante) : variables et expressions, IF/GOTO, INPUT, G65, M200/M201/M224/M225, M26/M91-M93,
Power Feed (Free XZ, manivelles), RTG (F10), Utility F9 Logs, exercice 7. Voir le README (tableau phase 5a, partie 2).
Non simulés (automate, fichiers, palpage) : M94/M95, M100/M101, M120-M123, M223, M290, M300, et la saisie
« décalée » de INPUT (la commande lit le programme à l'avance, p. 10-10 : le simulateur demande la valeur au moment
où la ligne s'exécute).

## 9. Questions ouvertes

Pour la machine (inchangées depuis le plan) :

1. Version du logiciel (Alt+V, p. 2-8).
2. Nombre de postes de la tourelle et outils montés.
3. Choix de la gamme de broche : levier ou M41-M43.
4. Le cycle se bloque-t-il porte ouverte ?
5. Photos de l'écran allumé (principal, F1 Setup, F2 Tool, F4 Run, F8 Graph).

Nouvelles, pour la phase 5 :

6. La machine a-t-elle **Intercon** ? (F7 Utility ► F8 Options, p. 7-3). Sinon, je propose de ne pas faire la phase 5b.
7. Les points de retour G28/G30 de la machine sont-ils réglés ailleurs qu'à l'origine ? (F1 Setup ► F1 Part ► F9 WCS
   Table ► F1, p. 5-6).
8. Les usagers du fablab écriront-ils des macros (variables, IF, G65) ? Si non, cette partie peut passer après Intercon.

Et pour la phase 4, à vérifier quand ce sera possible : reprise du programme après le bloc Q de G71-G73, R de G83 en
cote absolue, incrément de G75 en rayon (voir [relecture-phase4.md](relecture-phase4.md) dans la PR 5).
9. La machine a-t-elle des **manivelles** sur le chariot (pour usiner à la main après F3 Free XZ, p. 6-5) ?
10. Valeur du **paramètre 144** (arrondi des comparaisons, p. 14-26) sur la machine ? Le simulateur prend 9, l'exemple du manuel.
