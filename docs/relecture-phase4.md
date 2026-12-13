# Relecture du manuel pour la phase 4 (cycles, sous-programmes)

Source : *CNC11 v3.16 T-Series (lathe) Operator's Manual*, fourni par l'utilisatrice. Pages citées comme imprimées
en bas de page (ex. « p. 11-22 »). Relecture faite le 12/12/2026 avant de coder la phase 4.

## Ce qui a été relu

| Partie | Pages | Utile pour |
|---|---|---|
| Chap. 10 « CNC Program Codes » : E, F, N, O, P, Q, R | p. 10-1 à 10-3 | mots des cycles, numéros de programme O, sous-programmes intégrés |
| Chap. 11, tableau des codes G et groupes | p. 11-1, 11-2 | codes modaux (groupe A) ou « une fois » (groupe B) |
| G32 filetage à pas constant | p. 11-6 | filetage simple, base de G92 et G76 |
| G70 à G76 | p. 11-12 à 11-21 | cycles de profil, de gorge et de filetage |
| G80, G83, G84, G85 | p. 11-21, 11-22 | perçage, taraudage, alésage sur l'axe |
| G90, G92, G94 | p. 11-22 à 11-26 | cycles simples de chariotage, filetage et dressage |
| Chap. 12 M98, M99 | p. 12-7 | sous-programmes |
| Chap. 2, correction d'avance et FEED HOLD | p. 2-2, 2-3 | comportement pendant un filetage ou un taraudage |
| Chap. 14, paramètres 43, 44, 49 à 53, 58, 73, 83, 245 à 247 | p. 14-19 à 14-23, 14-31 | valeurs par défaut des cycles |
| Chap. 8, F9 Setup d'Intercon | p. 8-3 | confirme que la profondeur G71/G72 est un rayon |
| Chap. 5, origine pièce | p. 5-1 à 5-7 | déjà en place depuis la phase 2 ; sert aux exercices |

## Ce que le simulateur faisait avant la phase 4

- L'interpréteur refusait les mots E, Q, L, D, A et O : ils sont indispensables aux cycles (p. 10-1).
- G73 était annoncé « phase 5 » alors que sur ce tour **G73 est un cycle de profil** (répétition de contour, p. 11-16),
  de la même famille que G71 et G72 : il passe en phase 4.
- G32, G70 à G76, G80, G83 à G85, G90, G92, G94, M98 et M99 répondaient « arrive en phase 4 ».
- L'interpréteur travaillait ligne par ligne, sans voir le reste du programme : impossible de retrouver les blocs
  N cités par P et Q (G70 à G73), ni de sauter vers un sous-programme.
- La correction d'avance agissait sur tous les mouvements travail, y compris un futur filetage.
- La matière était enlevée en profil : un filetage aurait été dessiné comme un simple chariotage au diamètre de fond.

## Ce que la phase 4 change, et pourquoi

| Point du manuel | Page | Dans le simulateur |
|---|---|---|
| G90, G92, G94 sont modaux (groupe A) : une ligne suivante avec seulement X (ou Z) refait le cycle depuis le même point de départ | p. 11-1 | oui, comme G00-G03 |
| G70 à G76 et G83 à G85 sont « une fois » (groupe B) | p. 11-1 | oui ; G80 est accepté (sans effet) |
| G71/G72/G73 : le profil se trouve **après** la ligne du cycle, entre les blocs N cités par P et Q | p. 11-13, 11-15, 11-16 | le profil n'est pas exécuté une seconde fois : le programme reprend après le bloc Q (comme l'exemple G73 + G70 p. 11-17) — interprétation, le manuel ne le dit pas en toutes lettres |
| G70 : P et Q doivent être **avant** la ligne G70 | p. 11-12 | vérifié, sinon erreur |
| F, S, T et G4 du profil ignorés par G71/G72/G73, exécutés par G70 | p. 11-12, 11-14 | F et S oui ; un T dans le profil est refusé (choix du simulateur, prudence) |
| U de G71 et G73 toujours en rayon ; U de G70 et G72 suit le mode rayon/diamètre (paramètre 55, ici diamètre) | p. 11-12, 11-13, 11-15, 11-16 | respecté à la lettre, avec un rappel dans l'aide |
| G70 multi-passes (paramètre 247 = 0) ou une seule passe (247 = 1) | p. 11-12 | réglage « Paramètre 247 » |
| G71/G72 : sortie de passe en biais, quantité R (param. 44) et angle A (param. 58) | p. 11-13, 14-21 | oui |
| Valeurs entières de D, P, Q « à virgule implicite » (paramètres 245, 246) | p. 14-31 | oui : P0010 = 0,010 mm en G21 ; P500 = 0,5 mm si 500 > 99 |
| G74 / G75 : retrait de débourrage R (param. 73), décalage et retour dégagé sauf à la 1re passe | p. 11-17 à 11-19 | oui |
| G76 : passes de profondeur D × √N, minimum Q, surépaisseur R, passes de finition mm, chanfrein rr/10 du pas, angle aa | p. 11-20, 11-21 | oui ; pénétration oblique selon l'angle |
| G90 avec P : segment 5 « retour en avance » | p. 11-22 (figure) | oui |
| G92 : R négatif = diamètre de départ plus petit que X ; chanfrein de sortie = paramètre 49 × pas | p. 11-24, 11-25 | oui |
| G94 : R négatif = dépasse Z avant de descendre en biais | p. 11-26 | oui |
| Correction d'avance et FEED HOLD sans effet pendant un filetage (G32) ou un taraudage (G84) | p. 2-2, 2-3 | oui, aussi pour G76 et G92 qui sont des filetages |
| G83 : dégagement rapide, retour rapide jusqu'à la distance du paramètre 83 au-dessus du fond | p. 11-21 | oui |
| G84 : sens donné par M29, broche inversée au fond | p. 11-22 | taraudage à droite seulement (M29 non simulé) |
| M98 P… L… : appel avec répétitions, 20 niveaux au plus ; M99 = retour ; M99 dans le programme principal = fin | p. 12-7 | oui |
| Sous-programmes O9100 à O9999 intégrés au programme, placés **avant** l'appel, non exécutés au passage | p. 10-2, 12-7 | oui |
| M98 vers un autre fichier Oxxxx.cnc | p. 12-7 | oui si un programme enregistré porte ce nom (ex. O1234.cnc) |

## Incohérences relevées dans le manuel

- **p. 10-2** : l'exemple « G98 P9100 L1 ; Call subprogram » est une coquille. G98 est l'avance par minute (p. 11-27) ;
  l'appel de sous-programme est **M98** (p. 12-7). Le simulateur suit p. 12-7.
- **p. 10-3** : l'exemple « G90 X1.0 Z-2.0 R.25 ; tapered cut, from 0.5" diameter to 1.0" » contredit le chapitre 11
  (R négatif = départ plus petit, p. 11-25 ; R décale le point entre les segments 1 et 2, p. 11-23).
  Le simulateur suit le chapitre 11 : diamètre de départ = X + 2 × R.
- **p. 11-12** : le texte parle du « Parameter 274 » puis du « Parameter 247 » pour G70 ; la liste des paramètres
  (tableau p. 14-12) donne 247. Le simulateur utilise 247.
- **Tableau des paramètres / texte du chap. 14** : paramètre 43 (profondeur G71/G72) 0,001 dans le tableau (p. 14-10) mais
  « default is 0.01" » dans le texte (p. 14-19) ; paramètre 53 (surépaisseur G76) 0.0 dans le tableau mais
  « default is 0.0100" » dans le texte (p. 14-20). Le simulateur prend le texte, converti en mm.
- **G83** (p. 11-21) : le manuel ne dit pas si R est une cote absolue ou incrémentale. Le simulateur le lit comme
  la cote Z absolue du plan de dégagement (cohérent avec l'exemple « G83 X0 R.1 Z-2 Q.5 »). À vérifier sur la machine.
- **G75** : le manuel ne dit pas si l'incrément de plongée en X est un rayon ou un diamètre. Le simulateur le prend
  en rayon (profondeur réelle de chaque plongée), comme la profondeur de G71. À vérifier.

## Ce qui reste pour plus tard (phase 5)

G41/G42 (compensation de rayon dans les profils), G65 et les macros, variables # et expressions [ ],
M98 "fichier.cnc" (forme avec nom entre guillemets), M29 (taraudage à gauche), points de retour G30 (p. 5-6).
