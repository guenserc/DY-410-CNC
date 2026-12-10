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
