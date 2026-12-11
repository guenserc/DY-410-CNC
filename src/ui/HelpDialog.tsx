/**
 * Aide : premiers pas et raccourcis clavier. Chaque consigne cite sa source dans le manuel opérateur
 * (CNC11 v3.16, lathe, fourni par l'utilisatrice) ou indique qu'il s'agit d'un choix du simulateur.
 */
export function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog help" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Aide">
        <h2>Premiers pas</h2>
        <ol>
          <li>
            <b>Prise d'origine</b> : au démarrage, appuyez sur <b>CYCLE START</b> (touche verte « I » en bas du pupitre).
            X puis Z partent vers leur limite +. <span className="src">[manuel p. 1-4, « Machine Home »]</span>
          </li>
          <li>
            <b>Jog continu</b> : la touche <b>INCR/CONT</b> éteinte, maintenez <b>X−, X+, Z−, Z+</b> ; l'axe bouge tant que la touche
            est enfoncée. Un seul axe à la fois. <span className="src">[manuel p. 2-1, « Axis Jog Buttons » et « Inc/Cont »]</span>
          </li>
          <li>
            <b>Jog incrémental</b> : allumez <b>INCR/CONT</b>, choisissez <b>x1, x10, x100</b> ; chaque appui déplace d'un incrément.
            En mm : 0,001 / 0,01 / 0,1 mm (le manuel donne 0,0001" / 0,001" / 0,01"). <span className="src">[manuel p. 2-2, « x1, x10, x100 » ; conversion mm = choix du plan]</span>
          </li>
          <li>
            <b>Lent / rapide</b> : la touche tortue/lièvre ; voyant allumé = lent. <span className="src">[manuel p. 2-1, « Slow/Fast »]</span>
          </li>
          <li>
            <b>MPG</b> : allumez la touche <b>MPG</b>, choisissez l'axe sur la manivelle, puis tournez-la doucement du doigt.
            <span className="src">[manuel p. 2-2, « MPG »]</span>
          </li>
          <li>
            <b>Broche à la main</b> : choisissez la gamme L/M/H broche arrêtée, passez <b>AUTO SPINDLE MAN</b> en MAN (voyant éteint),
            choisissez le sens puis <b>I</b> pour démarrer, <b>O</b> pour arrêter. En MAN, 100 % = moitié de la vitesse maxi de la
            gamme, et +/− changent de 5 % du maxi. <span className="src">[manuel p. 2-3 et 2-4 ; gammes : plaque de la machine sur la photo]</span>
          </li>
          <li>
            <b>Arrosage</b> : en MAN, <b>robinet</b> = arrosage, <b>MIST</b> = brouillard. Repasser en AUTO coupe les deux.
            <span className="src">[manuel p. 2-4, « Coolant »]</span>
          </li>
          <li>
            <b>TOOL CHECK</b> hors programme : retour au point G28 (origine machine). <b>FEED HOLD</b> met en pause, <b>CYCLE START</b>
            reprend, <b>CYCLE CANCEL</b> annule. <span className="src">[manuel p. 2-2 et 2-3]</span>
          </li>
          <li>
            <b>Arrêt d'urgence</b> : touchez le champignon rouge ; touchez-le à nouveau pour le déverrouiller (sur la machine on le tourne).
            <span className="src">[manuel p. 2-3, « Emergency Stop »]</span>
          </li>
          <li>
            <b>Correction d'avance</b> : tournez le bouton noir (0 à 200 %, 100 % en haut) ; double-tap = 100 %. Ici, elle agit aussi
            sur la vitesse de jog. <span className="src">[manuel p. 2-2, « Feedrate Override » ; effet sur le jog = choix du simulateur]</span>
          </li>
        </ol>

        <h2>Régler les outils et la pièce (phase 2)</h2>
        <ol>
          <li>
            <b>MDI</b> : <b>F3</b> (ou Alt+M) sur l'écran principal, tapez une ligne puis <b>CYCLE START</b>. Exemples :
            <code> S600 M3</code> (broche en AUTO), <code>T0202</code>, <code>G0 X30 Z2</code>, <code>G1 Z-20 F0.15</code>,{' '}
            <code>G28</code>. ESC pour sortir. <span className="src">[manuel p. 3-2 ; codes : chap. 10 à 12]</span>
          </li>
          <li>
            <b>Changer d'outil</b> : <code>T0202</code> en MDI, ou <b>F3 ATC</b> dans la table d'outils. Faites-le loin de la pièce
            (TOOL CHECK avant). <span className="src">[manuel p. 10-2, p. 4-3 ; p. 11-5 pour la position de changement d'outil]</span>
          </li>
          <li>
            <b>Pour s'exercer</b> : Réglages ► <b>Table vierge</b> (correcteurs à zéro). « Table pré-réglée » remet des correcteurs
            justes. <span className="src">[choix du simulateur]</span>
          </li>
          <li>
            <b>Passe d'affleurement</b> : broche en MAN et lancée, jog <b>lent</b> en Z− sur une dizaine de mm, puis dégagez en Z+
            seulement (ne touchez pas X). <span className="src">[manuel p. 4-8, étape 1 et note]</span>
          </li>
          <li>
            <b>Mesurer</b> : touchez la pièce dans la vue du tour, le pied à coulisse affiche le diamètre.
            <span className="src">[manuel p. 4-8, étape 2 ; mesure au toucher = choix du simulateur]</span>
          </li>
          <li>
            <b>Correcteur X</b> : F1 Setup ► F2 Tool, curseur sur <b>X Offset</b> de l'outil, <b>F1 X Diam</b>, tapez le diamètre,
            Entrée ; puis <b>F2 Measure ► F5</b>. <span className="src">[manuel p. 4-8 et 4-9, étapes 3 à 5]</span>
          </li>
          <li>
            <b>Correcteur Z</b> : l'outil contre la face, curseur sur <b>Z Offset</b>, <b>F1 Z Ref</b>, <b>F10 Save</b>, puis
            <b> F2 ► F6</b> (doit donner 0 pour cet outil). <span className="src">[manuel p. 4-13 et 4-14, étapes 1 à 4]</span>
          </li>
          <li>
            <b>Outils suivants</b> : F3 ATC, amenez la pointe au même diamètre (jog incrémental x10 puis x1, comme avec la feuille de
            papier) et F2 ► F5 ; contre la même face et F2 ► F6. <b>F10 Save</b> à la fin.
            <span className="src">[manuel p. 4-9, étape 6 ; p. 4-14, étape 5]</span>
          </li>
          <li>
            <b>Origine pièce Z</b> : outil contre la face, F1 Setup ► <b>F1 Part</b>, Position <b>0</b>, Tool Number = correcteur de
            l'outil, <b>F10 Set</b>. Tous les outils suivent. <span className="src">[manuel p. 5-3 et 5-4]</span>
          </li>
          <li>
            <b>Origine pièce X</b> : dans le même écran, <b>F8 Set X</b>, Position = diamètre mesuré, F10 Set. <b>F6/F7</b> changent de
            repère (G54 à G59), aussi Alt+1 à Alt+6. <span className="src">[manuel p. 5-4, 5-5 et 5-8 ; p. 2-8]</span>
          </li>
          <li>
            <b>Vérifier</b> : en MDI, <code>G0 X52 Z2</code> doit amener chaque outil juste devant la pièce. Dans la vue, le repère
            bleu « X0 Z0 » est l'origine vue par l'outil en place : s'il saute quand on change d'outil, un correcteur est faux.
            <span className="src">[choix du simulateur]</span>
          </li>
          <li>
            <b>Usure</b> : F9 Tool Wear sur l'écran principal ajoute une petite correction X/Z à un outil (F5 à F8 : ±0,01 et
            ±0,001 mm). <span className="src">[manuel p. 4-4 ; valeurs des touches = choix du simulateur]</span>
          </li>
          <li>
            <b>Vue du tour</b> : trajectoire rapide en pointillé rouge, travail en vert ; « Zoom pièce » agrandit le brut,
            « Brut neuf » le remplace. <span className="src">[plan du simulateur]</span>
          </li>
        </ol>

        <h2>Clavier (PC)</h2>
        <p className="dim">
          Raccourcis du manuel <span className="src">[p. 2-5 à 2-8]</span>. Certains (Ctrl+N, Ctrl+W, Ctrl+T, Ctrl+Q) sont réservés par
          le navigateur et ne peuvent pas être repris : utilisez les touches à l'écran.
        </p>
        <table className="keys">
          <tbody>
            <tr><td>F1 à F10, Échap</td><td>Menus de l'écran ; Échap = retour (ou CYCLE CANCEL pendant un mouvement)</td></tr>
            <tr><td>Alt+S</td><td>CYCLE START</td></tr>
            <tr><td>Espace</td><td>FEED HOLD</td></tr>
            <tr><td>Alt+J</td><td>Panneau de jog au clavier, puis ↑ X+, ↓ X−, ← Z−, → Z+, Inser/Suppr = incrément</td></tr>
            <tr><td>Ctrl+I / Ctrl+F / Ctrl+B</td><td>INCR/CONT / lent-rapide / bloc à bloc</td></tr>
            <tr><td>Ctrl+A / Ctrl+S / Ctrl+C</td><td>Broche AUTO/MAN / marche / sens horaire</td></tr>
            <tr><td>Ctrl+M / Ctrl+K</td><td>Arrosage AUTO/MAN / brouillard</td></tr>
            <tr><td>Ctrl+ + / Ctrl+ −</td><td>Correction d'avance ±1 %</td></tr>
            <tr><td>Ctrl+&gt; / Ctrl+&lt;</td><td>Correction broche ±</td></tr>
            <tr><td>Alt+D / Ctrl+D</td><td>DRO position machine / distance restante</td></tr>
            <tr><td>Alt+W / Alt+V</td><td>MPG marche-arrêt / version du logiciel</td></tr>
            <tr><td>Ctrl+F1 à Ctrl+F9</td><td>AUX 1 à 9</td></tr>
            <tr><td>Alt+M</td><td>MDI</td></tr>
            <tr><td>Alt+1 à Alt+6, Alt+ + / Alt+ −</td><td>Repère pièce G54 à G59</td></tr>
            <tr><td>Flèches, Entrée, Espace</td><td>Table d'outils : déplacer le curseur, valider, changer Orient/Type</td></tr>
          </tbody>
        </table>

        <p className="disclaimer">
          Simulateur pédagogique indépendant, non affilié au fabricant de la commande ni à celui de la machine. Il ne remplace ni le
          manuel ni la formation sur la machine réelle.
        </p>
        <div className="dialog-actions">
          <span className="spacer" />
          <button type="button" className="primary" onClick={onClose}>Fermer</button>
        </div>
      </div>
    </div>
  );
}
