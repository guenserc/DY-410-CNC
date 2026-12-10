/**
 * Pupitre opérateur à membrane, reproduit touche par touche d'après la photo de la machine.
 * Les triangles rouges dans le coin des touches sont les voyants (LED) décrits au chapitre 2 du manuel.
 */
import { ReactNode, useRef } from 'react';
import type { Axis, Dir, Machine } from '../machine/machine';
import { useMachine } from './useMachine';
import { capture, useExplain } from './explain';
import { Knob } from './Knob';
import * as I from './icons';

/** Explications des touches pour les débutants (mode Découverte et info-bulles). */
export const EXPLAIN = {
  plus: "Broche + : augmente la vitesse de rotation. En MAN : +5 % de la vitesse maxi de la gamme ; en AUTO : +10 % de la vitesse programmée (200 % maxi). Voyant allumé = au-dessus de 100 %. [manuel p. 2-3, « Spindle Speed + »]",
  automan: "AUTO SPINDLE MAN : choisit qui commande la broche. Voyant allumé = AUTO (le programme, par M3/M4/M5) ; éteint = MAN (vous, avec les touches I et O). AUTO par défaut. [manuel p. 2-4, « Spindle (Auto/Man) »]",
  hundred: "Broche 100 % : remet la vitesse au point 100 %, c'est-à-dire la vitesse programmée en AUTO, ou la moitié de la vitesse maxi de la gamme en MAN. [manuel p. 2-3, « Spindle Speed 100% »]",
  cw: "Sens horaire (CW) : sens de rotation de la broche pour un démarrage à la main, vu depuis la broche vers la contre-pointe. Ignoré en AUTO. Sens par défaut. [manuel p. 2-3, « Spindle CW/CCW » ; p. 1-3]",
  minus: "Broche − : diminue la vitesse. En MAN : −5 % du maxi (5 % mini) ; en AUTO : −10 % de la vitesse programmée (10 % mini). Voyant allumé = sous 100 %. [manuel p. 2-3, « Spindle Speed − »]",
  ccw: "Sens anti-horaire (CCW) : rotation inverse pour un démarrage à la main. Ignoré en AUTO. [manuel p. 2-3, « Spindle CW/CCW »]",
  spinstop: "O = SPIN STOP : arrête la broche en MAN ; en AUTO, la met en pause (relance par I). À n'utiliser qu'en FEED HOLD ou hors programme. [manuel p. 2-4, « Spin Stop »]",
  spinstart: "I = SPIN START : démarre la broche en MAN dans le sens choisi ; en AUTO, relance une broche mise en pause par O. [manuel p. 2-4, « Spin Start »]",
  coolauto: "Arrosage AUTO / MAN : en AUTO (voyant allumé), le programme commande l'arrosage (M7 brouillard, M8 arrosage, M9 arrêt) ; en MAN, les deux touches suivantes. Passer en MAN coupe tout. [manuel p. 2-4, « Coolant Auto/Manual »]",
  flood: "Robinet = arrosage (flood) : en MAN, marche/arrêt du liquide de coupe. Voyant allumé = arrosage en marche. [manuel p. 2-4, « Coolant Flood »]",
  mist: "MIST = brouillard : en MAN, marche/arrêt de la micro-pulvérisation. [manuel p. 2-4, « Coolant Mist »]",
  incr: "INCR / CONT : choisit le mode de déplacement manuel. Voyant allumé = incrémental (chaque appui avance d'un pas x1/x10/x100) ; éteint = continu (l'axe bouge tant que vous appuyez). [manuel p. 2-1, « Inc/Cont »]",
  x1: "x1 : pas de 0,001 mm (0,0001″ en pouces) par appui en incrémental, ou par cran de manivelle MPG. [manuel p. 2-2, « x1, x10, x100 »]",
  x10: "x10 : pas de 0,01 mm (0,001″) par appui ou par cran de manivelle. [manuel p. 2-2]",
  x100: "x100 : pas de 0,1 mm (0,01″) par appui ou par cran de manivelle. [manuel p. 2-2]",
  mpg: "MPG : active la manivelle électronique (à côté de la vue du tour). Voyant allumé = la manivelle commande l'axe choisi ; tournez doucement. [manuel p. 2-2, « MPG »]",
  xminus: "X− : déplace l'outil vers l'axe de la pièce (diamètre plus petit). Un seul axe à la fois ; inactif pendant un programme. [manuel p. 2-1, « Axis Jog Buttons » ; p. 1-3 pour le sens de X]",
  zminus: "Z− : déplace l'outil vers le mandrin. Attention à la collision ! [manuel p. 2-1 ; p. 1-3 pour le sens de Z]",
  fast: "Tortue / lièvre : vitesse du jog continu. Voyant allumé = lent (tortue), éteint = rapide (lièvre). [manuel p. 2-1, « Slow/Fast »]",
  zplus: "Z+ : éloigne l'outil du mandrin, vers la contre-pointe. [manuel p. 2-1 ; p. 1-3]",
  xplus: "X+ : éloigne l'outil de l'axe de la pièce (diamètre plus grand). Tourelle devant : vers vous. [manuel p. 2-1 ; p. 1-3]",
  cancel: "CYCLE CANCEL (O rouge) : abandonne le programme ou le mouvement en cours, coupe les fonctions M. Conseil : FEED HOLD d'abord. [manuel p. 2-3, « Cycle Cancel »]",
  block: "SINGLE BLOCK : voyant allumé = le programme s'arrête après chaque ligne, CYCLE START pour la suivante. Très utile pour un premier essai. [manuel p. 2-2, « Single Block »]",
  toolcheck: "TOOL CHECK : hors programme, ramène l'outil au point de changement d'outil (G28). Pendant un programme, l'arrête pour vérifier l'outil. [manuel p. 2-3, « Tool Check »]",
  feedhold: "FEED HOLD : pause ; les axes ralentissent et s'arrêtent. CYCLE START pour reprendre. [manuel p. 2-2, « Feed Hold »]",
  start: "CYCLE START (I vert) : lance la prise d'origine au démarrage, puis le programme chargé, ou reprend après une pause. Les axes bougent aussitôt ! [manuel p. 2-2, « Cycle Start » ; p. 1-4]",
  estop: "ARRÊT D'URGENCE : coupe aussitôt les axes et la broche et annule le programme. Pour le déverrouiller, on le tourne (ici : toucher à nouveau). [manuel p. 2-3, « Emergency Stop »]",
  override: "FEEDRATE OVERRIDE : règle de 0 à 200 % l'avance programmée (100 % en haut). Sans effet en filetage et taraudage. Ici, agit aussi sur le jog. [manuel p. 2-2, « Feedrate Override » ; effet sur le jog : choix du simulateur]",
} as const;

type KeyColor = 'white' | 'blue' | 'yellow' | 'red' | 'green' | 'grey' | 'navy' | 'blank';
type KeyShape = 'up' | 'down' | 'left' | 'right';

interface KeyProps {
  children?: ReactNode;
  color: KeyColor;
  /** undefined = touche sans voyant ; true/false = voyant allumé/éteint. */
  led?: boolean;
  shape?: KeyShape;
  title?: string;
  onPress?: () => void;
  onRelease?: () => void;
}

/** Une touche du pupitre, utilisable au doigt, à la souris ou au stylet. */
export function Key({ children, color, led, shape, title, onPress, onRelease }: KeyProps) {
  const down = useRef(false);
  const explain = useExplain();
  const start = (e: React.PointerEvent) => {
    e.preventDefault();
    if (explain.on) {
      // Mode découverte : on explique la touche sans l'actionner.
      explain.show(title ?? 'Touche sans fonction sur cette machine.');
      return;
    }
    capture(e);
    down.current = true;
    navigator.vibrate?.(8);
    onPress?.();
  };
  const end = () => {
    if (!down.current) return;
    down.current = false;
    onRelease?.();
  };
  return (
    <button
      type="button"
      className={`key key-${color}${shape ? ` shape-${shape}` : ''}`}
      title={title}
      aria-label={title}
      onPointerDown={start}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onContextMenu={(e) => e.preventDefault()}
    >
      {led !== undefined && <span className={`led${led ? ' on' : ''}`} />}
      <span className="key-face">{children}</span>
    </button>
  );
}

export function Panel({ m }: { m: Machine }) {
  const s = useMachine(m);
  const explain = useExplain();
  const leds = m.spindleLeds();
  const jog = (axis: Axis, dir: Dir) => ({
    onPress: () => m.jogPress(axis, dir),
    onRelease: () => m.jogRelease(axis, dir),
  });

  return (
    <div className="panel" aria-label="Pupitre opérateur">
      {/* ---- Bloc broche (bleu) + touches auxiliaires ---- */}
      <div className="panel-block top-block">
        <div className="spindle-group">
          <div className="vlabel">SPINDLE CONTROL</div>
          <div className="grid2">
            <Key color="white" led={leds.plus} title={EXPLAIN.plus} onPress={() => m.spindlePlus()}>
              <b className="big">+</b>
            </Key>
            <Key color="white" led={s.spindle.auto} title={EXPLAIN.automan} onPress={() => m.spindleAutoMan()}>
              <span className="tiny">AUTO<br />SPINDLE<br />MAN</span>
            </Key>
            <Key color="white" led={leds.hundred} title={EXPLAIN.hundred} onPress={() => m.spindle100()}>
              <span className="mid">100%</span>
            </Key>
            <Key color="white" led={s.spindle.dir === 'cw'} title={EXPLAIN.cw} onPress={() => m.spindleDir('cw')}>
              <I.Cw />
            </Key>
            <Key color="white" led={leds.minus} title={EXPLAIN.minus} onPress={() => m.spindleMinus()}>
              <b className="big">−</b>
            </Key>
            <Key color="white" led={s.spindle.dir === 'ccw'} title={EXPLAIN.ccw} onPress={() => m.spindleDir('ccw')}>
              <I.Ccw />
            </Key>
            <Key color="red" title={EXPLAIN.spinstop} onPress={() => m.spindleStop()}>
              <b className="glyph">O</b>
            </Key>
            <Key color="green" title={EXPLAIN.spinstart} onPress={() => m.spindleStart()}>
              <b className="glyph">I</b>
            </Key>
          </div>
        </div>
        <div className="aux-group">
          <div className="grid3">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
              <Key key={n} color="navy" led={false} title={`AUX ${n} : touche auxiliaire, sans fonction sur cette machine par défaut (réservée à l'installateur). [manuel p. 2-4, « Auxiliary Function Keys »]`} onPress={() => m.aux(n)}>
                <span className="aux">AUX<br />{n}</span>
              </Key>
            ))}
            <Key color="grey" />
            <Key color="grey" />
            <Key color="grey" />
          </div>
          <div className="vlabel right">AUXILIARY CONTROLS</div>
        </div>
      </div>

      {/* ---- Arrosage ---- */}
      <div className="panel-block coolant-block">
        <span className="coolant-icon" aria-hidden><I.Faucet /></span>
        <div className="grid5">
          <Key color="blue" led={s.coolant.auto} title={EXPLAIN.coolauto} onPress={() => m.coolantAutoMan()}>
            <span className="tiny">AUTO<br /><span className="bar" /><br />MAN</span>
          </Key>
          <Key color="blue" led={s.coolant.flood} title={EXPLAIN.flood} onPress={() => m.coolantFlood()}>
            <I.Faucet />
          </Key>
          <Key color="blue" led={s.coolant.mist} title={EXPLAIN.mist} onPress={() => m.coolantMist()}>
            <span className="tiny">MIST</span>
            <I.Mist />
          </Key>
          <Key color="blue" />
          <Key color="blue" />
        </div>
      </div>

      {/* ---- Axes (jaune) et ligne de cycle ---- */}
      <div className="panel-block axis-block">
        <div className="vlabel">AXIS MOTION CONTROLS</div>
        <div className="grid5">
          <Key color="yellow" led={s.jog.incremental} title={EXPLAIN.incr} onPress={() => m.toggleIncr()}>
            <span className="tiny">INCR<br /><br />CONT</span>
          </Key>
          <Key color="white" led={s.jog.mult === 1} title={EXPLAIN.x1} onPress={() => m.setMult(1)}>
            <span className="mid">x1</span>
          </Key>
          <Key color="white" led={s.jog.mult === 10} title={EXPLAIN.x10} onPress={() => m.setMult(10)}>
            <span className="mid">x10</span>
          </Key>
          <Key color="white" led={s.jog.mult === 100} title={EXPLAIN.x100} onPress={() => m.setMult(100)}>
            <span className="mid">x100</span>
          </Key>
          <Key color="yellow" led={s.jog.mpg} title={EXPLAIN.mpg} onPress={() => m.toggleMpg()}>
            <span className="tiny">MPG</span>
            <I.Mpg />
          </Key>

          <Key color="grey" shape="up" />
          <Key color="grey" />
          <Key color="yellow" shape="up" title={EXPLAIN.xminus} {...jog('X', -1)}>
            <b>X−</b>
          </Key>
          <Key color="grey" />
          <Key color="grey" shape="up" />

          <Key color="grey" />
          <Key color="yellow" shape="left" title={EXPLAIN.zminus} {...jog('Z', -1)}>
            <b>Z−</b>
          </Key>
          <Key color="yellow" led={!s.jog.fast} title={EXPLAIN.fast} onPress={() => m.toggleFast()}>
            <I.TurtleRabbit />
          </Key>
          <Key color="yellow" shape="right" title={EXPLAIN.zplus} {...jog('Z', 1)}>
            <b>Z+</b>
          </Key>
          <Key color="grey" />

          <Key color="grey" shape="down" />
          <Key color="grey" />
          <Key color="yellow" shape="down" title={EXPLAIN.xplus} {...jog('X', 1)}>
            <b>X+</b>
          </Key>
          <Key color="grey" />
          <Key color="grey" shape="down" />

          <Key color="red" title={EXPLAIN.cancel} onPress={() => m.cycleCancel()}>
            <b className="glyph framed">O</b>
          </Key>
          <Key color="blue" led={s.singleBlock} title={EXPLAIN.block} onPress={() => m.toggleSingleBlock()}>
            <span className="tiny">SINGLE<br />BLOCK</span>
          </Key>
          <Key color="yellow" title={EXPLAIN.toolcheck} onPress={() => m.toolCheck()}>
            <span className="tiny">TOOL<br />CHECK</span>
          </Key>
          <Key color="yellow" led={s.feedHold} title={EXPLAIN.feedhold} onPress={() => m.feedHoldPress()}>
            <span className="tiny">FEED<br />HOLD</span>
          </Key>
          <Key color="green" title={EXPLAIN.start} onPress={() => m.cycleStart()}>
            <b className="glyph framed">I</b>
          </Key>
        </div>
      </div>

      {/* ---- Arrêt d'urgence et correction d'avance ---- */}
      <div className="panel-bottom">
        <div className="estop-zone">
          <div className="estop-title">EMERGENCY</div>
          <button
            type="button"
            className={`estop${s.estop ? ' pressed' : ''}`}
            title={s.estop ? 'Arrêt d\'urgence enclenché : touchez pour le déverrouiller (tourner)' : 'Arrêt d\'urgence (manuel p. 2-3)'}
            aria-pressed={s.estop}
            onPointerDown={(e) => {
              e.preventDefault();
              if (explain.on) {
                explain.show(EXPLAIN.estop);
                return;
              }
              navigator.vibrate?.(30);
              m.emergencyStop();
            }}
          >
            <I.EstopArrows />
          </button>
          <div className="estop-title">STOP</div>
        </div>
        <div
          className="knob-zone"
          title={EXPLAIN.override}
          onPointerDownCapture={(e) => {
            if (explain.on) {
              e.stopPropagation();
              e.preventDefault();
              explain.show(EXPLAIN.override);
            }
          }}
        >
          <div className="knob-label">100%</div>
          <Knob value={s.feedOverride} onChange={(v) => m.setFeedOverride(v)} />
          <div className="knob-label">FEEDRATE<br />OVERRIDE <span className="knob-val">{s.feedOverride}%</span></div>
        </div>
      </div>
    </div>
  );
}
