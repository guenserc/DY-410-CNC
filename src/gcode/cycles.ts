/**
 * Géométrie des cycles d'usinage du tour (manuel chap. 11, p. 11-12 à 11-26).
 *
 * Ce fichier ne connaît ni la machine ni le G-code : il reçoit des points déjà convertis et rend la liste
 * des déplacements élémentaires (« pas ») que l'interpréteur transforme ensuite en mouvements.
 *
 * Repère de travail : P = { z, r } en mm, coordonnées du chariot, r = RAYON (X / 2).
 * On travaille en rayon parce que les profondeurs de passe des cycles sont des rayons (manuel p. 8-3,
 * « Value is always a radius amount ») et que la géométrie (angles, chanfreins) se calcule en vraie grandeur.
 *
 * Les dessins du manuel montrent la tourelle derrière (X+ vers le haut). Les cycles ne dépendent pas
 * de ce choix : seuls les signes de X et Z comptent.
 */

export interface P {
  z: number;
  r: number;
}

/** Un déplacement élémentaire produit par un cycle. */
export type Step =
  | { k: 'rapid'; p: P }
  /**
   * Avance travail. `feed` absent = avance programmée en cours (F modal).
   * `sync` = mouvement synchronisé sur la broche (filetage, taraudage) : correction d'avance et
   * FEED HOLD sans effet (manuel p. 2-2 et 2-3, « CAUTION »).
   */
  | { k: 'feed'; p: P; feed?: { perRev: boolean; value: number }; sync?: boolean }
  | { k: 'dwell'; s: number }
  | { k: 'spindle'; dir: 'cw' | 'ccw' }
  | { k: 'speed'; s: number };

/** Un segment de profil (G70-G73) : point d'arrivée et nature du mouvement lu dans le programme. */
export interface ProfileSeg {
  p: P;
  rapid: boolean;
  /** Avance lue dans le profil (utilisée seulement par G70, manuel p. 11-12). */
  feed?: { perRev: boolean; value: number };
  /** Vitesse S rencontrée juste avant ce segment (G70 seulement). */
  speed?: number;
}

const EPS = 1e-6;
const sign = (v: number) => (v > EPS ? 1 : v < -EPS ? -1 : 0);

/** Décale tout le profil (translation), comme les surépaisseurs U/W des cycles. */
export function shiftProfile(prof: ProfileSeg[], dz: number, dr: number): ProfileSeg[] {
  return prof.map((s) => ({ ...s, p: { z: s.p.z + dz, r: s.p.r + dr } }));
}

/**
 * Sens du profil par rapport au point de départ S : de quel côté se trouve la matière à enlever.
 * sr = −1 : profil plus près de l'axe que S (usinage extérieur, « OD ») ; +1 : intérieur (« ID »).
 * sz = −1 : profil vers le mandrin (cas courant).
 * Le manuel dit que ces signes sont « computed automatically by the control software » (p. 11-12 à 11-16) ;
 * la méthode (centre du profil comparé à S) est un choix du simulateur.
 */
export function profileSides(start: P, prof: ProfileSeg[]): { sr: number; sz: number } {
  const n = prof.length || 1;
  const mz = prof.reduce((a, s) => a + s.p.z, 0) / n;
  const mr = prof.reduce((a, s) => a + s.p.r, 0) / n;
  return { sr: sign(mr - start.r) || -1, sz: sign(mz - start.z) || -1 };
}

/** Retour au point de départ : d'abord en X (on sort de la matière), puis en Z (choix du simulateur). */
function backToStart(start: P, from: P): Step[] {
  const out: Step[] = [];
  if (Math.abs(from.r - start.r) > EPS) out.push({ k: 'rapid', p: { z: from.z, r: start.r } });
  if (Math.abs(from.z - start.z) > EPS) out.push({ k: 'rapid', p: { ...start } });
  return out;
}

/** Suit un profil (passe de contour) depuis le point de départ, puis revient au départ. */
function contourPass(start: P, prof: ProfileSeg[], keepFeeds: boolean): Step[] {
  const out: Step[] = [];
  for (const s of prof) {
    if (keepFeeds && s.speed !== undefined) out.push({ k: 'speed', s: s.speed });
    if (s.rapid) out.push({ k: 'rapid', p: { ...s.p } });
    else out.push(keepFeeds && s.feed ? { k: 'feed', p: { ...s.p }, feed: s.feed } : { k: 'feed', p: { ...s.p } });
  }
  const last = prof.length ? prof[prof.length - 1].p : start;
  out.push(...backToStart(start, last));
  return out;
}

// ---------------------------------------------------------------------------------------------
// G71 / G72 : ébauche par passes parallèles (manuel p. 11-13 à 11-15)
// ---------------------------------------------------------------------------------------------

export interface RoughOptions {
  /** Profondeur de passe, mm (rayon pour G71, en Z pour G72). */
  depth: number;
  /** Dégagement en fin de passe, mm, et son angle en degrés (paramètres 44 et 58). */
  escape: number;
  angle: number;
  /** Surépaisseurs de finition, mm (rayon en X), déjà en valeur absolue : les signes sont calculés ici. */
  u: number;
  w: number;
  /** Surépaisseurs d'ébauche I/K des passes parallèles seulement. */
  i: number;
  k: number;
}

/**
 * G71 (passes parallèles à Z) ou G72 (passes parallèles à X).
 * Déroulé (figure p. 11-13) : passes de plus en plus profondes, chacune s'arrête sur le profil décalé de
 * U+I / W+K et se termine par un dégagement en biais ; puis une passe d'ébauche le long du profil décalé
 * de U/W ; retour au point de départ.
 * Pour éviter d'écrire deux fois le même algorithme, on travaille dans un repère (a, b) :
 * a = axe le long duquel on coupe, b = axe de la profondeur. G71 : a = z, b = r. G72 : a = r, b = z.
 */
export function roughCycle(kind: 71 | 72, start: P, prof: ProfileSeg[], o: RoughOptions): { steps: Step[]; warnings: string[] } {
  const warnings: string[] = [];
  const { sr, sz } = profileSides(start, prof);
  // Surépaisseurs : vers l'extérieur de la matière, c.-à-d. vers le point de départ.
  const finish = shiftProfile(prof, -sz * o.w, -sr * o.u);
  const rough = shiftProfile(prof, -sz * (o.w + o.k), -sr * (o.u + o.i));

  const toAB = (p: P) => (kind === 71 ? { a: p.z, b: p.r } : { a: p.r, b: p.z });
  const fromAB = (a: number, b: number): P => (kind === 71 ? { z: a, r: b } : { z: b, r: a });
  const S = toAB(start);
  const pts = [S, ...rough.map((s) => toAB(s.p))];
  // Sens de la profondeur (b) et de la coupe (a), vers le profil.
  const bdir = kind === 71 ? sr : sz;
  const adir = kind === 71 ? sz : sr;
  // Profondeur maxi à atteindre : le point du profil le plus éloigné de S dans le sens bdir.
  const extreme = pts.slice(1).reduce((m, p) => (bdir < 0 ? Math.min(m, p.b) : Math.max(m, p.b)), S.b);

  if (!isMonotonic(pts.slice(1).map((p) => p.b), -bdir)) {
    warnings.push('Profil avec un creux : les passes parallèles ne descendent pas dans le creux, la passe de contour le fait (simplification du simulateur).');
  }

  const steps: Step[] = [];
  const depth = Math.max(o.depth, 0.001);
  const tan = Math.tan((Math.max(1, Math.min(90, o.angle)) * Math.PI) / 180);
  let level = S.b;
  let guard = 0;
  for (;;) {
    level += bdir * depth;
    if ((level - extreme) * bdir > -EPS || guard++ > 2000) break;
    const hit = firstCrossing(pts.slice(1), level, S.a, adir);
    if (hit === null || (hit - S.a) * adir < EPS) continue;
    steps.push({ k: 'rapid', p: fromAB(S.a, level) });
    steps.push({ k: 'feed', p: fromAB(hit, level) });
    // Dégagement en biais : on recule de « escape » en profondeur, et d'autant / tan(angle) le long de a.
    const bOut = level - bdir * o.escape;
    const aOut = hit - adir * (o.escape / tan);
    if (o.escape > EPS) steps.push({ k: 'feed', p: fromAB(aOut, bOut) });
    steps.push({ k: 'rapid', p: fromAB(S.a, bOut) });
  }
  if (steps.length) steps.push({ k: 'rapid', p: { ...start } });
  // Passe d'ébauche le long du profil (décalé de U/W seulement), puis retour au départ.
  steps.push(...contourPass(start, finish, false));
  return { steps, warnings };
}

/** Vrai si la suite ne recule jamais dans le sens `dir` (tolérance 1 µm). */
function isMonotonic(v: number[], dir: number): boolean {
  for (let i = 1; i < v.length; i++) if ((v[i] - v[i - 1]) * dir < -1e-3) return false;
  return true;
}

/**
 * Première intersection de la ligne b = level avec la polyligne, en partant de a0 dans le sens adir.
 * Renvoie la coordonnée a du point trouvé, ou null.
 */
function firstCrossing(pts: { a: number; b: number }[], level: number, a0: number, adir: number): number | null {
  let best: number | null = null;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1];
    const q = pts[i];
    const lo = Math.min(p.b, q.b);
    const hi = Math.max(p.b, q.b);
    if (level < lo - EPS || level > hi + EPS) continue;
    let a: number;
    if (Math.abs(q.b - p.b) < EPS) a = (q.a - a0) * adir < (p.a - a0) * adir ? q.a : p.a; // segment le long de a
    else a = p.a + ((level - p.b) * (q.a - p.a)) / (q.b - p.b);
    const d = (a - a0) * adir;
    if (d < -EPS) continue;
    if (best === null || d < (best - a0) * adir) best = a;
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// G73 : répétition du profil (p. 11-16, 11-17) et G70 : finition (p. 11-12)
// ---------------------------------------------------------------------------------------------

/**
 * G73 : le profil est répété `passes` fois, de plus en plus près de la pièce. Décalage de la passe n
 * (1 = première) = surépaisseur de finition + décalage de départ × (passes − n) / (passes − 1).
 */
export function repeatCycle(start: P, prof: ProfileSeg[], o: { i: number; k: number; passes: number; u: number; w: number }): Step[] {
  const { sr, sz } = profileSides(start, prof);
  const n = Math.max(1, Math.round(o.passes));
  const steps: Step[] = [];
  for (let j = 1; j <= n; j++) {
    const f = n === 1 ? 0 : (n - j) / (n - 1);
    const p = shiftProfile(prof, -sz * (o.w + o.k * f), -sr * (o.u + o.i * f));
    steps.push(...contourPass(start, p, false));
  }
  return steps;
}

/**
 * G70 : passes de finition sur le profil, avec les F et S du profil (p. 11-12).
 * `offsets` = décalages successifs (rayon, Z) déjà calculés par l'interpréteur selon le paramètre 247.
 */
export function finishCycle(start: P, prof: ProfileSeg[], offsets: { u: number; w: number }[]): Step[] {
  const { sr, sz } = profileSides(start, prof);
  const steps: Step[] = [];
  for (const o of offsets) steps.push(...contourPass(start, shiftProfile(prof, -sz * o.w, -sr * o.u), true));
  return steps;
}

// ---------------------------------------------------------------------------------------------
// G74 / G75 : plongées avec débourrage (p. 11-17 à 11-19)
// ---------------------------------------------------------------------------------------------

export interface PeckOptions {
  /** Cote finale de plongée (b) et dernière position de décalage (a). */
  finalB: number;
  finalA: number;
  /** Pas de décalage entre deux plongées, incrément de plongée, dégagement de retour, retrait de débourrage. */
  stepover: number;
  peck: number;
  escape: number;
  retract: number;
  /** Temporisation au fond, s (undefined = aucune). */
  dwell?: number;
}

/**
 * G74 (plongée en Z, décalage en X : rainure de face ou perçage) et G75 (plongée en X, décalage en Z :
 * gorge). Repère (a, b) : b = axe de plongée, a = axe de décalage. G74 : b = z, a = r. G75 : b = r, a = z.
 * Chaque plongée avance de « peck », recule de « retract » (débourrage), et recommence jusqu'au fond.
 * Le retour se fait écarté de « escape » de la paroi, sauf pour la 1re plongée (p. 11-18).
 */
export function peckCycle(kind: 74 | 75, start: P, o: PeckOptions): Step[] {
  const toAB = (p: P) => (kind === 74 ? { a: p.r, b: p.z } : { a: p.z, b: p.r });
  const fromAB = (a: number, b: number): P => (kind === 74 ? { z: b, r: a } : { z: a, r: b });
  const S = toAB(start);
  const bdir = sign(o.finalB - S.b);
  const adir = sign(o.finalA - S.a);
  const steps: Step[] = [];
  if (bdir === 0) return steps;

  // Positions de décalage : de S.a jusqu'à finalA par pas de « stepover ».
  const as: number[] = [S.a];
  if (adir !== 0 && o.stepover > EPS) {
    let a = S.a;
    while ((o.finalA - a) * adir > EPS && as.length < 1000) {
      a = (o.finalA - (a + adir * o.stepover)) * adir > 0 ? a + adir * o.stepover : o.finalA;
      as.push(a);
    }
  } else if (adir !== 0) as.push(o.finalA);

  const peck = o.peck > EPS ? o.peck : Math.abs(o.finalB - S.b);
  as.forEach((a, idx) => {
    if (idx > 0) steps.push({ k: 'rapid', p: fromAB(a, S.b) });
    let b = S.b;
    let guard = 0;
    while ((o.finalB - b) * bdir > EPS && guard++ < 10000) {
      const next = (o.finalB - (b + bdir * peck)) * bdir > 0 ? b + bdir * peck : o.finalB;
      steps.push({ k: 'feed', p: fromAB(a, next) });
      b = next;
      // Débourrage : petit recul rapide, puis la plongée suivante repart de là (p. 11-17, « Peck Retract »).
      if ((o.finalB - b) * bdir > EPS && o.retract > EPS) steps.push({ k: 'rapid', p: fromAB(a, b - bdir * o.retract) });
    }
    if (o.dwell !== undefined) steps.push({ k: 'dwell', s: Math.max(0.01, o.dwell) });
    // Retour : écarté de la paroi déjà usinée, sauf à la 1re plongée.
    let aBack = a;
    if (idx > 0 && o.escape > EPS) {
      aBack = a - adir * o.escape;
      steps.push({ k: 'feed', p: fromAB(aBack, o.finalB) });
    }
    steps.push({ k: 'rapid', p: fromAB(aBack, S.b) });
  });
  steps.push({ k: 'rapid', p: { ...start } });
  return steps;
}

// ---------------------------------------------------------------------------------------------
// G90 / G92 / G94 : cycles simples à quatre segments (p. 11-22 à 11-26)
// ---------------------------------------------------------------------------------------------

/**
 * G90 chariotage (figure p. 11-22). R = conicité (rayon, ajoutée au point entre les segments 1 et 2,
 * p. 11-23). P = longueur du segment 5 de retour en avance ; L = temporisation entre les segments 2 et 3.
 */
export function g90(start: P, end: P, o: { taper: number; p: number; dwell?: number }): Step[] {
  const withP = o.p > EPS;
  const steps: Step[] = [];
  const s1 = { z: start.z, r: end.r + o.taper };
  steps.push(withP ? { k: 'feed', p: s1 } : { k: 'rapid', p: s1 });
  steps.push({ k: 'feed', p: { ...end } });
  if (o.dwell !== undefined) steps.push({ k: 'dwell', s: Math.max(0.01, o.dwell) });
  steps.push({ k: 'feed', p: { z: end.z, r: start.r } });
  if (withP) {
    const zdir = sign(end.z - start.z);
    steps.push({ k: 'rapid', p: { z: start.z + zdir * o.p, r: start.r } });
    steps.push({ k: 'feed', p: { ...start } });
  } else steps.push({ k: 'rapid', p: { ...start } });
  return steps;
}

/**
 * G92 filetage en une passe (p. 11-24, 11-25). Segment 1 rapide vers le diamètre (X + 2R), filetage
 * synchronisé jusqu'à Z, sortie en chanfrein de longueur « chamfer » si demandée (paramètre 49 × pas),
 * puis retour rapide en X puis en Z.
 */
export function g92(start: P, end: P, o: { taper: number; lead: number; chamfer: number }): Step[] {
  return threadPass(start, end.r, end.r + o.taper, end.z, 0, o.lead, o.chamfer);
}

/** Une passe de filetage : approche, filetage synchronisé, chanfrein de sortie, retour au départ. */
function threadPass(start: P, rEnd: number, rStart: number, zEnd: number, zShift: number, lead: number, chamfer: number): Step[] {
  const rdir = sign(rEnd - start.r) || -1; // −1 = filetage extérieur
  const zdir = sign(zEnd - start.z) || -1;
  const feed = { perRev: true, value: lead };
  const steps: Step[] = [{ k: 'rapid', p: { z: start.z + zShift, r: rStart } }];
  if (chamfer > EPS && Math.abs(zEnd - start.z) > chamfer) {
    const zc = zEnd - zdir * chamfer;
    const rc = rStart + ((rEnd - rStart) * (zc - start.z - zShift)) / (zEnd - start.z - zShift || 1);
    steps.push({ k: 'feed', p: { z: zc, r: rc }, feed, sync: true });
    steps.push({ k: 'feed', p: { z: zEnd, r: rEnd - rdir * chamfer }, feed, sync: true });
  } else steps.push({ k: 'feed', p: { z: zEnd, r: rEnd }, feed, sync: true });
  steps.push({ k: 'rapid', p: { z: zEnd, r: start.r } });
  steps.push({ k: 'rapid', p: { ...start } });
  return steps;
}

/**
 * G94 dressage (p. 11-26). R ≠ 0 = face conique : le premier segment s'arrête avant Z (R > 0) ou va
 * au-delà (R < 0). Retour en Z à l'avance de travail, puis rapide au départ.
 */
export function g94(start: P, end: P, o: { taper: number; dwell?: number }): Step[] {
  const zdir = sign(end.z - start.z) || -1;
  const steps: Step[] = [];
  steps.push({ k: 'rapid', p: { z: end.z - zdir * o.taper, r: start.r } });
  steps.push({ k: 'feed', p: { ...end } });
  if (o.dwell !== undefined) steps.push({ k: 'dwell', s: Math.max(0.01, o.dwell) });
  steps.push({ k: 'feed', p: { z: start.z, r: end.r } });
  steps.push({ k: 'rapid', p: { ...start } });
  return steps;
}

// ---------------------------------------------------------------------------------------------
// G76 : filetage multi-passes (p. 11-20, 11-21)
// ---------------------------------------------------------------------------------------------

export interface ThreadOptions {
  /** Hauteur du filet et profondeur de la 1re passe (rayon, mm). */
  height: number;
  firstDepth: number;
  /** Profondeur mini d'une passe, surépaisseur de finition (rayon, mm). */
  minDepth: number;
  allowance: number;
  /** Nombre de passes de finition (la 1re enlève la surépaisseur, les autres « à vide »). */
  finishCount: number;
  /** Angle de pénétration, degrés (0 = pénétration droite, chips des deux côtés). */
  angle: number;
  /** Conicité (rayon, + ou −) et chanfrein de sortie (mm). */
  taper: number;
  chamfer: number;
  lead: number;
}

/**
 * Profondeurs successives des passes de G76 (depuis le sommet du filet) : D × √N (figure p. 11-20),
 * chaque incrément au moins égal à la profondeur mini, jusqu'à hauteur − surépaisseur ;
 * puis les passes de finition à la hauteur totale.
 */
export function threadDepths(o: ThreadOptions): number[] {
  const out: number[] = [];
  const rough = Math.max(0, o.height - o.allowance);
  let prev = 0;
  for (let n = 1; n < 1000; n++) {
    let d = o.firstDepth * Math.sqrt(n);
    if (d - prev < o.minDepth) d = prev + o.minDepth;
    if (d >= rough - EPS) {
      if (rough - prev > EPS) out.push(rough);
      break;
    }
    out.push(d);
    prev = d;
  }
  for (let k = 0; k < Math.max(1, Math.round(o.finishCount)); k++) out.push(o.height);
  return out;
}

/** G76 : une passe de filetage par profondeur, chaque passe décalée en Z selon l'angle de pénétration. */
export function g76(start: P, end: P, o: ThreadOptions): Step[] {
  const rdir = sign(end.r - start.r) || -1;
  const zdir = sign(end.z - start.z) || -1;
  // X final = fond du filet ; sommet = fond + hauteur, du côté du départ.
  const crest = end.r - rdir * o.height;
  const half = Math.tan(((Math.max(0, Math.min(120, o.angle)) / 2) * Math.PI) / 180);
  const steps: Step[] = [];
  for (const d of threadDepths(o)) {
    const r = crest + rdir * d;
    const zShift = zdir * d * half;
    steps.push(...threadPass(start, r, r + o.taper, end.z, zShift, o.lead, o.chamfer));
  }
  return steps;
}

// ---------------------------------------------------------------------------------------------
// G83 / G84 / G85 : perçage, taraudage, alésage sur l'axe (p. 11-21, 11-22)
// ---------------------------------------------------------------------------------------------

/**
 * Cycles de trou le long de Z. Choix du simulateur (le manuel ne détaille pas) : on se place en X,
 * puis au plan de dégagement R (cote Z absolue), on travaille jusqu'à Z, et on revient au Z de départ.
 *  - G83 : débourrage complet jusqu'au plan R, retour rapide jusqu'à « clearance » du fond (paramètre 83) ;
 *  - G84 : taraudage synchronisé, broche inversée au fond puis remise dans son sens ;
 *  - G85 : alésage, aller et retour à l'avance de travail.
 */
export function holeCycle(kind: 83 | 84 | 85, start: P, o: { r: number; rPlane: number; zEnd: number; peck: number; clearance: number; tapLead: number; leftHand?: boolean }): Step[] {
  const zdir = sign(o.zEnd - o.rPlane) || -1;
  const steps: Step[] = [];
  if (Math.abs(o.r - start.r) > EPS) steps.push({ k: 'rapid', p: { z: start.z, r: o.r } });
  steps.push({ k: 'rapid', p: { z: o.rPlane, r: o.r } });
  if (kind === 83) {
    const peck = o.peck > EPS ? o.peck : Math.abs(o.zEnd - o.rPlane);
    let z = o.rPlane;
    let guard = 0;
    while ((o.zEnd - z) * zdir > EPS && guard++ < 10000) {
      if (z !== o.rPlane) steps.push({ k: 'rapid', p: { z: z - zdir * o.clearance, r: o.r } });
      const next = (o.zEnd - (z + zdir * peck)) * zdir > 0 ? z + zdir * peck : o.zEnd;
      steps.push({ k: 'feed', p: { z: next, r: o.r } });
      z = next;
      steps.push({ k: 'rapid', p: { z: o.rPlane, r: o.r } });
    }
  } else if (kind === 84) {
    const feed = { perRev: true, value: o.tapLead };
    // Taraud à droite : broche horaire à l'aller ; à gauche (M29 P1, p. 12-4) : anti-horaire. Inversion au fond.
    const out = o.leftHand ? 'ccw' : 'cw';
    const back = o.leftHand ? 'cw' : 'ccw';
    steps.push({ k: 'feed', p: { z: o.zEnd, r: o.r }, feed, sync: true });
    steps.push({ k: 'spindle', dir: back });
    steps.push({ k: 'feed', p: { z: o.rPlane, r: o.r }, feed, sync: true });
    steps.push({ k: 'spindle', dir: out });
  } else {
    steps.push({ k: 'feed', p: { z: o.zEnd, r: o.r } });
    steps.push({ k: 'feed', p: { z: o.rPlane, r: o.r } });
  }
  steps.push({ k: 'rapid', p: { z: start.z, r: o.r } });
  return steps;
}
