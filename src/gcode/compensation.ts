/**
 * Compensation du rayon de bec G41 / G42 (manuel p. 11-7 à 11-9).
 *
 * Ce que dit le manuel :
 *  - sans compensation, c'est la POINTE THÉORIQUE (imaginary tool nose) qui suit le programme ; sur un cône
 *    ou un arc, le vrai bec, arrondi, laisse alors de la matière (p. 11-7, « Imaginary Tool Nose ») ;
 *  - G41 décale l'outil du rayon de bec à GAUCHE de la pièce par rapport au sens de déplacement, G42 à
 *    DROITE ; G40 annule (p. 11-7) ; on raisonne toujours comme sur un tour à tourelle arrière, broche à
 *    gauche (X+ vers le haut, Z+ vers la droite), quelle que soit la machine (p. 11-7) ;
 *  - la position de la pointe théorique autour du bec est donnée par le Nose Vector de la table d'outils
 *    (figures p. 11-8 et 11-9 : 1 = Z+X+, 2 = Z−X+, 3 = Z−X−, 4 = Z+X−, 5 = Z+, 6 = X+, 7 = Z−, 8 = X−,
 *    0 ou 9 = le centre du bec) ;
 *  - la compensation doit être active AVANT que l'outil arrive au point de départ de la coupe (p. 11-9).
 *
 * Messages du chap. 15 (p. 15-11) : 601 pas de compensation en MDI ; 603 le premier mouvement après G40 doit
 * être une droite ; 605 pas de cycle pendant la compensation ; 606 pas de G53 ; 608 pas de G28, G29, G30.
 *
 * Ce que le manuel ne détaille pas, donc choix du simulateur (méthode courante des commandes de tour) :
 *  - on calcule le chemin du CENTRE du bec, parallèle au profil programmé à la distance R ;
 *  - à un angle « rentrant » (intérieur), le centre s'arrête à l'intersection des deux parallèles ;
 *    à un angle « sortant » (extérieur), il tourne autour du coin sur un arc de rayon R ;
 *  - démarrage : le premier mouvement après G41/G42 amène le centre perpendiculairement au DÉBUT du
 *    mouvement suivant (il faut donc lire la ligne suivante : « look-ahead », cf. p. 8-5) ;
 *  - arrêt : le mouvement de la ligne G40 ramène la pointe théorique sur le point programmé.
 *
 * Calculs dans le plan (z, r) : Z, et X en RAYON. Les arcs arrivent déjà découpés en petites cordes
 * (0,2 mm) par l'interpréteur : on décale donc une ligne brisée, ce qui donne à 0,01 mm près la parallèle
 * d'un arc.
 */
import type { P } from './cycles';

/** État de la compensation, gardé d'une ligne à l'autre. */
export interface CompState {
  /** +1 = G41 (à gauche du sens de déplacement), −1 = G42 (à droite). */
  side: 1 | -1;
  /** Rayon de bec, mm. */
  rn: number;
  /** Position de la pointe théorique par rapport au centre du bec, en multiples de R (Nose Vector). */
  vec: P;
  /** Nose Vector lu dans la table (pour les messages). */
  vector: number;
  /**
   * 'start' : G41/G42 demandé, le prochain mouvement est celui de démarrage ;
   * 'on' : le centre du bec suit la parallèle au profil.
   */
  phase: 'start' | 'on';
  /** Position actuelle du centre du bec (coordonnées du chariot, rayon). */
  center: P;
}

/** Direction de la pointe théorique par rapport au centre du bec, pour chaque Nose Vector (figures p. 11-8 et 11-9). */
const VECTORS: Record<number, P> = {
  1: { z: 1, r: 1 },
  2: { z: -1, r: 1 },
  3: { z: -1, r: -1 },
  4: { z: 1, r: -1 },
  5: { z: 1, r: 0 },
  6: { z: 0, r: 1 },
  7: { z: -1, r: 0 },
  8: { z: 0, r: -1 },
};

export function noseVector(v: number): P {
  return VECTORS[v] ?? { z: 0, r: 0 }; // 0 ou 9 : on programme le centre du bec
}

/** Pointe théorique (ce que suit le chariot, d'après les correcteurs) pour un centre de bec donné. */
export function tipFromCenter(c: P, comp: Pick<CompState, 'rn' | 'vec'>): P {
  return { z: c.z + comp.vec.z * comp.rn, r: c.r + comp.vec.r * comp.rn };
}

/** Centre du bec pour une pointe théorique donnée. */
export function centerFromTip(t: P, comp: Pick<CompState, 'rn' | 'vec'>): P {
  return { z: t.z - comp.vec.z * comp.rn, r: t.r - comp.vec.r * comp.rn };
}


function sub(a: P, b: P): P {
  return { z: a.z - b.z, r: a.r - b.r };
}
function add(a: P, b: P): P {
  return { z: a.z + b.z, r: a.r + b.r };
}
function mul(a: P, k: number): P {
  return { z: a.z * k, r: a.r * k };
}
function len(a: P): number {
  return Math.hypot(a.z, a.r);
}
/** Vecteur unitaire de a vers b (null si les points sont confondus). */
export function dir(a: P, b: P): P | null {
  const d = sub(b, a);
  const l = len(d);
  return l < 1e-7 ? null : mul(d, 1 / l);
}
/** Normale à GAUCHE d'une direction (rotation de +90° dans le plan Z vers X+). */
function leftNormal(t: P): P {
  return { z: -t.r, r: t.z };
}
/** Produit vectoriel : > 0 = on tourne à gauche, < 0 = à droite. */
function cross(a: P, b: P): number {
  return a.z * b.r - a.r * b.z;
}
function dot(a: P, b: P): number {
  return a.z * b.z + a.r * b.r;
}

/** Point décalé de R du côté de la compensation, pour une direction de déplacement t. */
function offsetPoint(q: P, t: P, side: 1 | -1, rn: number): P {
  return add(q, mul(leftNormal(t), side * rn));
}

/** Points d'un arc de centre c, de a vers b (même rayon), tous les 10° au plus. Sens : cw = horaire. */
function cornerArc(c: P, a: P, b: P, cw: boolean): P[] {
  const R = len(sub(a, c));
  const a0 = Math.atan2(a.r - c.r, a.z - c.z);
  let a1 = Math.atan2(b.r - c.r, b.z - c.z);
  if (cw) {
    if (a1 > a0) a1 -= 2 * Math.PI;
  } else if (a1 < a0) a1 += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 18)));
  const out: P[] = [];
  for (let k = 1; k < n; k++) {
    const ang = a0 + ((a1 - a0) * k) / n;
    out.push({ z: c.z + R * Math.cos(ang), r: c.r + R * Math.sin(ang) });
  }
  out.push(b);
  return out;
}

/** Intersection des droites (p1, t1) et (p2, t2), ou null si elles sont parallèles. */
function intersect(p1: P, t1: P, p2: P, t2: P): P | null {
  const den = cross(t1, t2);
  if (Math.abs(den) < 1e-9) return null;
  const s = cross(sub(p2, p1), t2) / den;
  return add(p1, mul(t1, s));
}

/**
 * Coin entre un segment de direction t1 qui arrive en q et un segment de direction t2 qui en repart.
 * Renvoie les points du centre du bec pour passer ce coin (le dernier point est sur la parallèle au 2e segment).
 */
function corner(q: P, t1: P, t2: P, side: 1 | -1, rn: number): P[] {
  const c = cross(t1, t2);
  const o1 = offsetPoint(q, t1, side, rn);
  const o2 = offsetPoint(q, t2, side, rn);
  if (Math.abs(c) < 1e-6 && dot(t1, t2) > 0) return [o1]; // tout droit
  const outside = side * c < 0 || (Math.abs(c) < 1e-6 && dot(t1, t2) < 0);
  if (outside) {
    // Angle sortant : on tourne autour du coin. Sens horaire si l'on tourne à droite (ou demi-tour côté gauche).
    const cw = Math.abs(c) < 1e-6 ? side > 0 : c < 0;
    return [o1, ...cornerArc(q, o1, o2, cw)];
  }
  // Angle rentrant : intersection des deux parallèles.
  const x = intersect(o1, t1, o2, t2);
  return [x ?? o1];
}

/** Un point du chemin du centre, avec le numéro du segment programmé auquel il appartient (1 = premier). */
export interface CenterPoint {
  p: P;
  seg: number;
}

/**
 * Chemin du centre du bec pour une suite de points programmés q[0] → q[1] → … → q[n].
 *  - `startup` : vrai si ce mouvement est le démarrage de la compensation (premier mouvement après G41/G42) :
 *    son extrémité est décalée selon la direction du segment SUIVANT, sans contourner de coin ;
 *  - `next` : direction du début du mouvement suivant (lu à l'avance), ou null s'il n'y en a pas
 *    (fin de la compensation, ou ligne suivante qui n'est pas un mouvement) : l'extrémité est alors décalée
 *    perpendiculairement au dernier segment.
 * Renvoie les points du centre, et `started` = faux si le démarrage n'a pas encore pu se faire (aucune
 * direction connue après ce mouvement : on reste sur le point programmé).
 */
export function offsetPath(q: P[], side: 1 | -1, rn: number, startup: boolean, next: P | null): { pts: CenterPoint[]; started: boolean } {
  // Points programmés distincts, et directions des segments.
  const pts: P[] = [q[0]];
  const segOf: number[] = [0];
  for (let i = 1; i < q.length; i++) {
    if (dir(pts[pts.length - 1], q[i])) {
      pts.push(q[i]);
      segOf.push(i);
    }
  }
  const out: CenterPoint[] = [];
  if (pts.length < 2) return { pts: out, started: !startup };
  const t: P[] = [];
  for (let i = 1; i < pts.length; i++) t.push(dir(pts[i - 1], pts[i])!);
  const n = pts.length - 1;
  let from = 1;
  if (startup) {
    // Démarrage : le 1er segment amène le centre perpendiculairement au segment qui suit.
    const after = n >= 2 ? t[1] : next;
    if (!after) {
      // Rien de connu après : la pointe reste sur le point programmé, le démarrage attend le mouvement suivant.
      return { pts: [{ p: { ...pts[1] }, seg: segOf[1] }], started: false };
    }
    out.push({ p: offsetPoint(pts[1], after, side, rn), seg: segOf[1] });
    from = 2;
  }
  for (let i = from; i <= n; i++) {
    const tIn = t[i - 1];
    const tOut = i < n ? t[i] : next;
    const seg = segOf[i];
    if (!tOut) out.push({ p: offsetPoint(pts[i], tIn, side, rn), seg });
    else corner(pts[i], tIn, tOut, side, rn).forEach((p) => out.push({ p, seg }));
  }
  return { pts: out, started: true };
}
