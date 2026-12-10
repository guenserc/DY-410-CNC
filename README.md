# Simulateur de tour CNC DY 410

Simulateur **pédagogique** de la commande du tour DY 410 CNC d'un fablab : pupitre opérateur reproduit touche par touche,
écran de commande, prise d'origine, jog, manivelle, broche et arrosage. Il sert à découvrir les menus et les boutons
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

Les menus F2 à F9 affichent dans quelle phase ils arrivent (chargement de programmes, MDI, graphique…).

## Réglages

Ce qu'on ne connaît pas encore de la vraie machine est réglable dans **Réglages** et reste enregistré dans le navigateur :
unités (mm par défaut, ou pouces), tourelle devant (X+ vers l'opérateur) ou derrière, nombre de postes (8),
gammes de broche, verrouillage de porte (désactivé), vitesses de jog, courses, mandrin et brut.

## Développement

Prérequis : Node.js 22 ou plus.

```bash
npm install
npm run dev      # serveur local, ouvert aussi sur le réseau (tablette)
npm test         # tests du modèle de machine (Vitest)
npm run build    # version statique dans dist/
```

Organisation du code :

- `src/machine/` : le cœur, sans affichage. `settings.ts` (réglages), `machine.ts` (états et comportements), `machine.test.ts`.
- `src/ui/` : `Panel.tsx` (pupitre), `Screen.tsx` (écran de commande), `View2D.tsx` (vue du tour), `Mpg.tsx`, `Knob.tsx`,
  `MachineSide.tsx` (gammes et porte), `useKeyboard.ts` (raccourcis), dialogues d'aide et de réglages.

Les commentaires et messages citent la page du manuel d'où vient chaque comportement ; ce qui n'en vient pas est marqué
« choix du simulateur ».

## Publication

Le workflow `.github/workflows/pages.yml` teste chaque pull request et publie `main` sur GitHub Pages.
À faire une fois : **Settings > Pages > Build and deployment > Source = GitHub Actions**.

## Licence

GPL-3.0, voir [LICENSE](LICENSE). Bibliothèques utilisées : React, Vite, vite-plugin-pwa / Workbox (licences MIT, compatibles).
Le manuel du constructeur n'est pas redistribué ici.
