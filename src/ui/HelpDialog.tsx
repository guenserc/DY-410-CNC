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
            <b>Correcteur X</b> : F1 Setup ► F2 Tool Offset, curseur sur <b>X Offset</b> de l'outil, <b>F1 X Diam</b>, tapez le diamètre,
            <b>F10 Save</b> ; puis <b>F2 Measure ► F5</b>. <span className="src">[manuel p. 4-8 et 4-9, étapes 3 à 5]</span>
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
            <b>Foret et taraud</b> : F1 X Diam = <b>0</b>, puis centrez l'outil jusqu'à ce que le comparateur affiché en haut de la table
            indique 0, et F2 ► F5. <span className="src">[manuel p. 4-12]</span>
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

        <h2>Exécuter un programme (phase 3)</h2>
        <ol>
          <li>
            <b>Charger</b> : F2 Load Job, touchez un fichier (trois exemples fournis), <b>F10 Accept</b>. F1 New crée un programme,
            F2 USB/LAN importe un fichier .cnc de l'appareil, F3 l'exporte. <span className="src">[manuel p. 3-2]</span>
          </li>
          <li>
            <b>Lire et corriger</b> : <b>F6 Edit</b> ouvre le programme ; F1 Check le vérifie et place le curseur sur la ligne fautive,
            F10 Save l'enregistre (dans le navigateur). <span className="src">[manuel p. 3-3 ; F1 Check = ajout du simulateur]</span>
          </li>
          <li>
            <b>Essayer en graphique</b> : <b>F8 Graph</b> trace la trajectoire (rapides en pointillé jaune, travail en bleu). F4 donne
            la durée estimée, F7/F8/F9 zooment, le bouton d'avance règle la vitesse du tracé. <span className="src">[manuel p. 3-4 et 3-5]</span>
          </li>
          <li>
            <b>Lancer</b> : sur l'écran principal, <b>CYCLE START</b> une première fois vérifie le programme, une seconde fois le lance.
            La ligne en cours est surlignée. <span className="src">[manuel p. 2-2, « Cycle Start »]</span>
          </li>
          <li>
            <b>Bloc à bloc</b> : touche SINGLE BLOCK (voyant allumé), puis CYCLE START pour chaque ligne. Pendant le programme, F5 Auto
            repasse en continu. <span className="src">[manuel p. 2-2 et chap. 6]</span>
          </li>
          <li>
            <b>Pause et arrêt</b> : FEED HOLD (ou Espace) suspend, CYCLE START repart. CYCLE CANCEL (ou Échap) arrête le programme.
            M00 attend CYCLE START ; M01 aussi si « Optional Stops » est activé (F4 Run ► F6). <span className="src">[manuel p. 2-2, 2-3 et 12-3]</span>
          </li>
          <li>
            <b>Reprendre</b> : après CYCLE CANCEL, TOOL CHECK ou arrêt d'urgence, F4 Run ► <b>F1 Resume Job</b> puis CYCLE START
            repart de la ligne interrompue. <b>F2 Search</b> repart d'une ligne (25), d'un bloc (N150) ou d'un outil (T3).
            <span className="src">[manuel chap. 6, « Run menu »]</span>
          </li>
          <li>
            <b>Correction d'avance</b> : le bouton FEEDRATE OVERRIDE agit sur les avances (0 à 200 %) ; sur les rapides seulement si
            « Rapid On » (F9 du menu Run). <span className="src">[manuel p. 2-2 ; chap. 6, F9]</span>
          </li>
        </ol>

        <h2>Cycles et sous-programmes (phase 4)</h2>
        <ol>
          <li>
            <b>Exercices guidés</b> : bouton <b>Exercices</b> en haut. Sept exercices pas à pas (G90/G94, G71/G70, G75/G83, G76, M98, G42, variables)
            avec « Vérifier ma pièce ». <span className="src">[plan du simulateur]</span>
          </li>
          <li>
            <b>Cycles simples, modaux</b> : <code>G90 X46 Z-30 F0.2</code> fait approche, coupe, remontée et retour ; la ligne suivante
            <code> X42</code> refait le cycle. G92 = filetage en une passe, G94 = dressage. R = conicité. <span className="src">[manuel p. 11-1, 11-22 à 11-26]</span>
          </li>
          <li>
            <b>Cycles de profil</b> : le profil est écrit une fois entre deux numéros de bloc (N100 … N200). <code>G71 U1.5 R0.5</code>{' '}
            puis <code>G71 P100 Q200 U0.3 W0.1 F0.25</code> ébauche ; <code>G70 P100 Q200</code> finit. G72 ébauche en dressage, G73
            répète le profil. Pour G71 et G73, U est un rayon ; pour G70 et G72, un diamètre. <span className="src">[manuel p. 11-12 à 11-17]</span>
          </li>
          <li>
            <b>Plongées</b> : G74 (face, perçage) et G75 (gorges), avec débourrage. G83 perce avec dégagement, G84 taraude, G85 alèse.
            <span className="src">[manuel p. 11-17 à 11-22]</span>
          </li>
          <li>
            <b>Filetage</b> : G32 (une ligne), G92 (une passe), G76 (toutes les passes). Le bouton d'avance et FEED HOLD n'agissent pas
            pendant le filetage. Dans la vue, le filet est dessiné en dents ; le pied à coulisse mesure le diamètre extérieur.
            <span className="src">[manuel p. 2-2, 2-3, 11-6, 11-20, 11-24 ; dessin = choix du simulateur]</span>
          </li>
          <li>
            <b>Virgule implicite</b> : dans G71, G72, G74, G75, G76, un D, P ou Q sans point et supérieur à 99 est lu en millièmes de mm
            (Q5000 = 5 mm), ou commençant par 0 (Q05 = 0,05 mm). Écrivez le point pour éviter le doute : <code>Q5.</code>
            <span className="src">[manuel p. 14-31]</span>
          </li>
          <li>
            <b>Sous-programmes</b> : <code>O9100</code> … <code>M99</code> écrit AVANT l'appel, puis <code>M98 P9100 L3</code> (3 passages).
            Un programme enregistré nommé O1234.cnc s'appelle par <code>M98 P1234</code>. <span className="src">[manuel p. 10-2 et 12-7]</span>
          </li>
          <li>
            <b>Paramètres des cycles</b> (profondeur par défaut, retraits, filetage) : dans Réglages, à recopier depuis la machine.
            <span className="src">[manuel chap. 14, p. 14-9 à 14-31]</span>
          </li>
        </ol>

        <h2>Compensation de rayon et codes de la phase 5</h2>
        <ol>
          <li>
            <b>Pourquoi compenser</b> : la plaquette a un bec arrondi, le programme décrit une pointe vive. Sur une droite parallèle à
            un axe, pas de différence ; sur un cône ou un arc, il reste de la matière. <span className="src">[manuel p. 11-7]</span>
          </li>
          <li>
            <b>G42</b> = outil à droite du profil dans le sens du mouvement (extérieur vers le mandrin), <b>G41</b> = à gauche
            (alésage vers le mandrin). G40 annule. Le rayon et le Nose Vector viennent de la table d'outils (F1 Tool Library).
            <span className="src">[manuel p. 11-7, « Rules of Thumb » ; p. 4-7, 4-16]</span>
          </li>
          <li>
            Activez G41/G42 sur un G0 ou G1 AVANT d'arriver au début de la coupe. Pas de cycle (G70…G94), pas de G28/G30, pas de G53
            tant que la compensation est active. Sans effet en MDI. <span className="src">[manuel p. 11-9 ; chap. 15, messages 601 à 608]</span>
          </li>
          <li>
            <b>G28 / G30 / G29</b> : <code>G28 U0 W0</code> va au point de retour 1 ; <code>G30 P3</code> au point 3 ; G29 revient par
            le point intermédiaire. Points réglables dans F1 Setup ► F1 Part ► F9 ► F1 Return Points.
            <span className="src">[manuel p. 11-5, 11-6, 5-8]</span>
          </li>
          <li>
            <b>G10 P2 R0.4 Q3</b> : met rayon 0,4 et vecteur 3 sur la ligne 2 de la table. <b>G52 Z-5</b> : décale tous les repères
            de −5 mm en Z (G52 Z0 annule). <b>G22</b> / <b>G23</b> : enveloppe de travail (F9 ► F3 Work Envelope).
            <span className="src">[manuel p. 11-5, 11-10, 5-9]</span>
          </li>
          <li>
            <b>M29 P1</b> : taraudage à gauche. <b>M109/1/2</b> bloque les potentiomètres d'avance et de broche, <b>M108/1/2</b> les
            libère. <b>M102</b> : fin et redémarrage. <b>M1000</b> à <b>M1015</b> : couleur du tracé F8.
            <span className="src">[manuel p. 12-4, 12-8, 12-9, 12-16]</span>
          </li>
        </ol>

        <h2>Variables, macros et menus de la phase 5</h2>
        <ol>
          <li>
            <b>Variables</b> : <code>#100 = 40</code> range une valeur ; <code>G0 X#100</code> ou <code>G1 X[#100+2]</code> l'utilisent.
            #100-#149 repartent à zéro à chaque programme, #150-#159 restent gardées, #300-#399 contiennent du texte.
            <span className="src">[manuel p. 10-4 à 10-8]</span>
          </li>
          <li>
            <b>Calculs</b> entre crochets : + − * / ^ MOD, ABS, SQRT, SIN, COS, TAN (degrés), comparaisons EQ NE LT LE GT GE.
            <b>Variables système</b> : #5041 / #5042 = position X / Z, #4120 = outil, #10001 = correcteur X de la ligne 1…
            <span className="src">[manuel p. 10-4 à 10-8 ; axe 1 = X, axe 2 = Z : choix du simulateur]</span>
          </li>
          <li>
            <b>Sauts</b> : <code>IF [#101 GT #100] GOTO 10</code> repart au bloc N10 ; <code>IF … THEN … ELSE …</code> sur une seule ligne.
            <span className="src">[manuel p. 10-9, 10-10]</span>
          </li>
          <li>
            <b>Questions à l'opérateur</b> : <code>INPUT "Diametre ?" #101</code> ou <code>M224 #101 "…"</code> ouvrent une saisie ;
            CYCLE START valide, ESC annule le job. <code>M200 "texte"</code> arrête avec un message, <code>M225 5 "texte"</code> l'affiche
            5 s. INPUT ne se trace pas en F8 : <code>IF NOT #4201 THEN INPUT …</code>. <span className="src">[manuel p. 10-10, 12-14]</span>
          </li>
          <li>
            <b>G65 P9100 A5 B3</b> appelle une macro avec des arguments, lus dans la macro par #A (ou #1), #B (#2)…
            <span className="src">[manuel p. 11-11]</span>
          </li>
          <li>
            <b>Power Feed</b> (Setup ► F4 Feed) : F1 Abs va à une cote, F2 Inc avance d'une distance, à l'avance tapée. F3 Free XZ coupe
            les moteurs : on tourne alors les manivelles du chariot ; F4 Power XZ les remet. M93/X fait de même dans un programme.
            <span className="src">[manuel p. 6-5, 12-6 ; manivelles = choix du simulateur, à vérifier sur la machine]</span>
          </li>
          <li>
            <b>RTG</b> : F4 Run ► F10 RTG On, puis CYCLE START : le graphique suit l'outil pendant le job. F7 Clear, F8 G-Code,
            F9 Trail. <span className="src">[manuel p. 6-1, 6-2, 6-5]</span>
          </li>
          <li>
            <b>Journal</b> : F7 Utility ► F9 Logs. F1 Errors liste tous les messages avec l'heure, F2 Stats les compte, F3 Export
            les enregistre en fichier texte. <span className="src">[manuel p. 7-3]</span>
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
            <tr><td>Flèches, Page, Début, Fin, Entrée</td><td>Load Job : choisir un fichier, Entrée = Accept</td></tr>
            <tr><td>Dans l'éditeur</td><td>Ctrl+C, Ctrl+V, Ctrl+A… servent au texte ; F1-F10 et Échap restent actifs</td></tr>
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
