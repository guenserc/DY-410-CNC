/**
 * Tests de la phase 4 : cycles (manuel chap. 11, p. 11-12 à 11-26), sous-programmes M98/M99 (p. 12-7),
 * virgule implicite (p. 14-31), filetage (p. 2-2, 2-3) et exercices guidés exécutés de bout en bout.
 */
import { describe, expect, it } from 'vitest';
import { Machine } from './machine';
import { DEFAULT_SETTINGS } from './settings';
import { presetLibrary } from './tools';
import { caliper } from './stock';
import { dryRun, PathSeg } from '../gcode/dryrun';
import { defaultModal } from '../gcode/interpreter';
import { threadDepths } from '../gcode/cycles';
import { checkPart, EXERCISES } from './exercises';
import { saveProgram } from './programs';

// ---------- outils de test ----------

/** Contexte : G54 en Z = 90 (face du brut), X0 sur l'axe, outil 1 sans correcteur. */
const ctx = {
  settings: DEFAULT_SETTINGS,
  library: presetLibrary(8),
  wcs: Array.from({ length: 6 }, () => ({ x: 0, z: 90 })),
  home: { x: DEFAULT_SETTINGS.xMaxDia, z: DEFAULT_SETTINGS.zMax },
};
const start = (units: 'mm' | 'in' = 'mm') => ({ pos: { x: 200, z: 300 }, modal: defaultModal(units), tool: 1, offset: 0, shift: { x: 0, z: 0 } });

/** Marche à blanc d'un programme écrit ligne par ligne. */
function dry(text: string, loadSub?: (n: number | string) => string[] | null) {
  return dryRun(text.trim().split('\n'), ctx, start(), { skips: false, range: 'M', rapidRate: 5000, loadSub });
}

/** Points d'arrivée des segments produits par une ligne, en coordonnées programme (Z depuis la face). */
function pts(segs: PathSeg[], line: number) {
  return segs.filter((s) => s.line === line).map((s) => ({ x: +s.to.x.toFixed(3), z: +(s.to.z - 90).toFixed(3), rapid: s.rapid }));
}

function run(m: Machine, seconds: number, step = 0.02) {
  for (let t = 0; t < seconds; t += step) m.tick(step);
}

/** Machine neuve, origine faite, sans stockage (aucun programme enregistré). */
function homed(storage?: Storage): Machine {
  const m = new Machine(DEFAULT_SETTINGS, storage);
  m.cycleStart();
  run(m, 30);
  return m;
}

/** Stockage en mémoire, pour les sous-programmes externes. */
function memoryStorage(): Storage {
  const d = new Map<string, string>();
  return {
    get length() {
      return d.size;
    },
    clear: () => d.clear(),
    getItem: (k) => d.get(k) ?? null,
    key: (i) => [...d.keys()][i] ?? null,
    removeItem: (k) => void d.delete(k),
    setItem: (k, v) => void d.set(k, v),
  };
}

/** Charge, arme et lance un programme, puis le laisse tourner jusqu'à la fin. */
function runProgram(m: Machine, text: string, max = 900) {
  m.loadJob('t.cnc', text);
  m.cycleStart();
  expect(m.state.job.error).toBeNull();
  m.cycleStart();
  for (let t = 0; t < max && m.state.job.status === 'running'; t += 0.05) m.tick(0.05);
}

// ---------- cycles simples ----------

describe('G90 / G92 / G94 (manuel p. 11-22 à 11-26)', () => {
  it('G90 droit : 4 segments, rapide-avance-avance-rapide, retour au départ', () => {
    const r = dry('G0 X54 Z2\nG90 X46 Z-30 F0.2');
    expect(r.error).toBeNull();
    expect(pts(r.segs, 1)).toEqual([
      { x: 46, z: 2, rapid: true },
      { x: 46, z: -30, rapid: false },
      { x: 54, z: -30, rapid: false },
      { x: 54, z: 2, rapid: true },
    ]);
  });

  it('G90 est modal (groupe A, p. 11-1) : « X42 » refait le cycle depuis le même départ', () => {
    const r = dry('G0 X54 Z2\nG90 X46 Z-30 F0.2\nX42');
    expect(pts(r.segs, 2)[1]).toEqual({ x: 42, z: -30, rapid: false });
    expect(pts(r.segs, 2)[3]).toEqual({ x: 54, z: 2, rapid: true });
  });

  it('G90 conique : diamètre de départ = X + 2R (p. 11-23) ; avec P, segment 5 en avance', () => {
    const r = dry('G0 X54 Z2\nG90 X40 Z-20 R-3 P2 F0.2');
    const p = pts(r.segs, 1);
    expect(p[0]).toEqual({ x: 34, z: 2, rapid: false }); // segment 1 en avance quand P existe
    expect(p[3]).toEqual({ x: 54, z: 0, rapid: true }); // segment 4 s'arrête à P du départ
    expect(p[4]).toEqual({ x: 54, z: 2, rapid: false }); // segment 5
  });

  it('G94 exemple du manuel (p. 11-26), R négatif : dépasse Z puis descend en biais', () => {
    const r = dry('G20\nG0 X2 Z-1\nG94 X1 Z-1.25 R-0.25 F0.1');
    const p = pts(r.segs, 2).map((q) => ({ x: +(q.x / 25.4).toFixed(4), z: +(q.z / 25.4 + 90 / 25.4 - 90 / 25.4).toFixed(4) }));
    expect(p[0]).toEqual({ x: 2, z: -1.5 });
    expect(p[1]).toEqual({ x: 1, z: -1.25 });
    expect(p[2]).toEqual({ x: 1, z: -1 });
    expect(p[3]).toEqual({ x: 2, z: -1 });
  });

  it('G92 : passe de filetage synchronisée, chanfrein = paramètre 49 × pas', () => {
    const settings = { ...DEFAULT_SETTINGS, cycles: { ...DEFAULT_SETTINGS.cycles, threadChamfer: 1 } };
    const r = dryRun(['G0 X30 Z5', 'G92 X22 Z-20 F2'], { ...ctx, settings }, start(), { skips: false, range: 'M', rapidRate: 5000 });
    const segs = r.segs.filter((s) => s.line === 1);
    expect(segs.filter((s) => s.sync)).toHaveLength(2); // filetage + sortie en chanfrein
    expect(pts(r.segs, 1)[1]).toEqual({ x: 22, z: -18, rapid: false });
    expect(pts(r.segs, 1)[2]).toEqual({ x: 26, z: -20, rapid: false }); // sortie de 2 mm en rayon
  });

  it('E à la place de F seulement en filetage (p. 10-1)', () => {
    expect(dry('G0 X30 Z5\nG92 X22 Z-20 E1.5').error).toBeNull();
    expect(dry('G1 X20 E0.2').error?.error.code).toBe(504);
  });
});

// ---------- cycles de profil ----------

describe('G71 / G72 / G73 / G70 (manuel p. 11-12 à 11-17)', () => {
  const g71 = `G0 X52 Z2
G71 U1.5 R0.5
G71 P100 Q200 U0.3 W0.1 F0.25
N100 G0 X20
G1 Z0
X24 Z-2
Z-15
X36 Z-25
N200 X52
G0 X60`;

  it('G71 : passes parallèles à Z, au plus 1,5 mm de rayon, arrêtées sur le profil décalé', () => {
    const r = dry(g71);
    expect(r.error).toBeNull();
    const cuts = r.segs.filter((s) => s.line === 2 && !s.rapid && Math.abs(s.from.x - s.to.x) < 1e-6);
    // Diamètres des passes : 49, 46, 43… jusqu'au profil
    expect(+cuts[0].to.x.toFixed(3)).toBe(49);
    expect(+cuts[1].to.x.toFixed(3)).toBe(46);
    // Aucune passe ne descend sous le profil décalé de U = 0,3 mm en rayon (son plus petit diamètre : 20,6).
    expect(cuts.every((c) => c.to.x >= 20.6 - 1e-6)).toBe(true);
  });

  it('G71 : le programme reprend après le bloc Q (le profil n\'est pas usiné deux fois)', () => {
    const r = dry(g71);
    expect(r.segs.some((s) => s.line >= 3 && s.line <= 8)).toBe(false);
    expect(pts(r.segs, 9)).toEqual([{ x: 60, z: 2, rapid: true }]);
  });

  it('G71 : la passe de contour laisse U (rayon) et W', () => {
    const r = dry(g71);
    const contour = r.segs.filter((s) => s.line === 2 && !s.rapid);
    // Le point du profil (X24 Z-15) devient (X24,6, Z-14,9).
    expect(contour.some((s) => Math.abs(s.to.x - 24.6) < 1e-6 && Math.abs(s.to.z - 90 + 14.9) < 1e-6)).toBe(true);
  });

  it('G70 : finition sur le profil ; profil après G70 = erreur', () => {
    const r = dry(`${g71}\nG0 X52 Z2\nG70 P100 Q200 F0.1`);
    expect(r.error).toBeNull();
    const fin = r.segs.filter((s) => s.line === 11 && !s.rapid);
    expect(fin.some((s) => Math.abs(s.to.x - 24) < 1e-6 && Math.abs(s.to.z - 90 + 15) < 1e-6)).toBe(true);
    expect(dry('G0 X52 Z2\nG70 P100 Q200 F0.1\nN100 G1 X20\nN200 X52').error).not.toBeNull();
  });

  it('G70 multi-passes (paramètre 247 = 0) : passes réparties sur la surépaisseur de l\'ébauche', () => {
    const r = dry(`${g71}\nG0 X52 Z2\nG70 P100 Q200 U0.2 F0.1`);
    // U0.2 en diamètre = 0,1 en rayon ; surépaisseur 0,3 → 3 passes : 0,2, 0,1 puis 0.
    const at15 = r.segs.filter((s) => s.line === 11 && !s.rapid && Math.abs(s.to.z - 90 + 15 - 0) < 0.2 && s.to.x < 26);
    const dias = [...new Set(at15.map((s) => +s.to.x.toFixed(2)))].sort();
    expect(dias).toEqual([24, 24.2, 24.4]);
  });

  it('G72 : passes parallèles à X, profondeur W', () => {
    const r = dry(`G0 X52 Z2
G72 W1 R0.5
G72 P10 Q20 F0.2
N10 G0 Z-4
G1 X30
X20 Z0
N20 Z2`);
    expect(r.error).toBeNull();
    const faces = r.segs.filter((s) => s.line === 2 && !s.rapid && Math.abs(s.from.z - s.to.z) < 1e-6);
    expect(faces.length).toBeGreaterThanOrEqual(4);
    expect(faces.every((f) => f.to.x >= 20 - 1e-6)).toBe(true);
  });

  it('G73 : le profil est répété R fois en se rapprochant (exemple p. 11-17, en pouces)', () => {
    const r = dryRun(
      ['G20', 'G0 X2.2 Z1.6', 'G73 U.14 W.14 R3', 'G73 P88 Q99 U.05 W.04 F.03 S500', 'N88 G0 X.8 W-.40', 'G1 W-.2', 'X1.2 W-.1', 'W-.2', 'G2 X1.6 W-.2 R.2', 'N99 G1 X1.8 W-.1', 'G70 P88 Q99'],
      ctx, start(), { skips: false, range: 'M', rapidRate: 5000 },
    );
    expect(r.error).toBeNull();
    // 3 approches rapides vers le 1er point, de plus en plus près
    const firsts = r.segs.filter((s) => s.line === 3 && s.rapid && Math.abs(s.from.x - 2.2 * 25.4) < 1e-6 && s.to.x < 2.2 * 25.4 - 1e-6);
    expect(firsts).toHaveLength(3);
    expect(firsts[0].to.x).toBeGreaterThan(firsts[2].to.x);
    expect(r.segs.some((s) => s.line === 10)).toBe(true); // G70 exécuté
  });

  it('erreurs claires : P/Q manquants, bloc introuvable, cycle en MDI', () => {
    expect(dry('G0 X52 Z2\nG71 P10 F0.2').error?.error.code).toBe(511);
    expect(dry('G0 X52 Z2\nG71 P10 Q20 F0.2\nN10 G1 X20').error?.error.message).toMatch(/N20/);
    const m = homed();
    m.setScreen('mdi');
    expect(m.runBlock('G70 P1 Q2')).toBe(false);
  });
});

// ---------- plongées et trous ----------

describe('G74 / G75 / G83 / G84 / G85 (manuel p. 11-17 à 11-22)', () => {
  it('virgule implicite (p. 14-31) : Q5000 = 5 mm, Q05 = 0,05 mm, Q50 = 50, Q5. = 5', () => {
    const pecks = (q: string) => dry(`G0 X0 Z2\nG74 R1\nG74 Z-20 ${q} F0.1`).segs.filter((s) => s.line === 2 && !s.rapid).length;
    expect(pecks('Q5000')).toBe(5); // 2 → -20 = 22 mm, par 5 mm
    expect(pecks('Q5.')).toBe(5);
    expect(pecks('Q50')).toBe(1); // ≤ 99 : laissé tel quel = 50 mm, une seule plongée
  });

  it('G74 perçage : débourrage par recul de R (ligne 1), retour au départ', () => {
    const r = dry('G0 X0 Z2\nG74 R1\nG74 Z-10 Q4. F0.1');
    const p = pts(r.segs, 2);
    expect(p.slice(0, 3)).toEqual([
      { x: 0, z: -2, rapid: false },
      { x: 0, z: -1, rapid: true },
      { x: 0, z: -6, rapid: false },
    ]);
    expect(p[p.length - 1]).toEqual({ x: 0, z: 2, rapid: true });
  });

  it('G75 gorge large : plongées décalées en Z, dégagement R sauf à la 1re (p. 11-19)', () => {
    const r = dry('G0 X54 Z-20\nG75 R0.5\nG75 X40 Z-25 P1.5 Q2.5 R0.2 F0.08');
    const bottoms = r.segs.filter((s) => s.line === 2 && !s.rapid && s.from.x > 40 + 1e-6 && Math.abs(s.to.x - 40) < 1e-6);
    expect(bottoms.map((s) => +(s.to.z - 90).toFixed(3))).toEqual([-20, -22.5, -25]);
    // Dégagement de 0,2 mm vers la paroi déjà usinée à la 2e et à la 3e plongée
    expect(pts(r.segs, 2).filter((q) => q.x === 40 && Math.abs(q.z + 22.3) < 1e-6)).toHaveLength(1);
  });

  it('G83 : retour au plan R (absolu) et redescente rapide jusqu\'au paramètre 83 du fond', () => {
    const r = dry('G0 X0 Z5\nG83 X0 R2 Z-10 Q4 F0.1');
    const p = pts(r.segs, 1);
    expect(p).toContainEqual({ x: 0, z: 2, rapid: true });
    expect(p).toContainEqual({ x: 0, z: -2 + 1.27, rapid: true });
    expect(p[p.length - 1]).toEqual({ x: 0, z: 5, rapid: true });
  });

  it('G84 : taraudage synchronisé, broche inversée au fond ; G85 : retour en avance', () => {
    const t = dry('G0 X0 Z5\nS300 M3\nG84 X0 R3 Z-12 F1.5');
    expect(t.error).toBeNull();
    expect(t.segs.filter((s) => s.line === 2 && s.sync)).toHaveLength(2);
    const b = dry('G0 X0 Z5\nG85 X0 R2 Z-10 F0.1');
    expect(pts(b.segs, 1).filter((q) => !q.rapid)).toHaveLength(2);
  });
});

// ---------- G76 ----------

describe('G76 filetage multi-passes (manuel p. 11-20, 11-21)', () => {
  it('profondeurs D × √N, mini Q, surépaisseur R, puis passes de finition', () => {
    const d = threadDepths({ height: 1.23, firstDepth: 0.35, minDepth: 0.05, allowance: 0.02, finishCount: 2, angle: 60, taper: 0, chamfer: 0, lead: 2 });
    expect(d[0]).toBeCloseTo(0.35);
    expect(d[1]).toBeCloseTo(0.35 * Math.SQRT2);
    expect(d[d.length - 3]).toBeCloseTo(1.21); // dernière passe d'ébauche = hauteur − surépaisseur
    expect(d.slice(-2)).toEqual([1.23, 1.23]); // 2 passes de finition
  });

  it('forme à 2 lignes : P mmrraa règle finitions / chanfrein / angle ; passes synchronisées vers le fond X', () => {
    const r = dry('G0 X28 Z5\nG76 P021060 Q0.05 R0.02\nG76 X21.55 Z-20 P1.23 Q0.35 F2');
    expect(r.error).toBeNull();
    const sync = r.segs.filter((s) => s.line === 2 && s.sync);
    const deepest = Math.min(...sync.map((s) => s.to.x));
    expect(deepest).toBeCloseTo(21.55, 2);
    // Pénétration oblique (angle 60) : le départ des passes recule en Z au fil de la profondeur.
    const starts = r.segs.filter((s) => s.line === 2 && s.rapid && s.to.x < 28 - 1e-6 && s.from.x > 27);
    expect(starts[starts.length - 1].to.z).toBeLessThan(starts[0].to.z);
  });

  it('forme à 1 ligne : K hauteur, D 1re passe', () => {
    expect(dry('G0 X28 Z5\nG76 X21.55 Z-20 K1.23 D0.35 A60 F2').error).toBeNull();
  });
});

// ---------- sous-programmes ----------

describe('M98 / M99 (manuel p. 10-2, 12-7)', () => {
  const sub = `O9100
G0 W-10
G1 X44 F0.1
G0 X54
M99
G0 X54 Z-5
M98 P9100 L3
G0 X60`;

  it('sous-programme intégré : pas exécuté au passage, appelé 3 fois, puis retour après M98', () => {
    const r = dry(sub);
    expect(r.error).toBeNull();
    const plunges = r.segs.filter((s) => s.line === 2).map((s) => +(s.to.z - 90).toFixed(3));
    expect(plunges).toEqual([-15, -25, -35]);
    expect(pts(r.segs, 7)).toEqual([{ x: 60, z: -35, rapid: true }]);
  });

  it('définition après l\'appel = erreur (NOTE p. 12-7) ; sous-programme absent = erreur', () => {
    expect(dry('G0 X54 Z-5\nM98 P9100\nO9100\nG0 W-10\nM99').error?.error.message).toMatch(/after call/);
    expect(dry('M98 P1234').error?.error.message).toMatch(/not found/);
  });

  it('M99 dans le programme principal = fin du programme', () => {
    const r = dry('G0 X54 Z2\nM99\nG0 X10');
    expect(r.segs.some((s) => s.line === 2)).toBe(false);
  });

  it('sous-programme externe O1234.cnc enregistré, appelé depuis un programme en cours', () => {
    const storage = memoryStorage();
    saveProgram('O1234', 'G0 W-5\nM99', storage);
    const m = homed(storage);
    runProgram(m, 'G0 X60 Z10\nM98 P1234 L2\nG0 X70');
    expect(m.state.job.error).toBeNull();
    expect(m.state.pos.x).toBeCloseTo(70 + (m.state.wcs[0].x ?? 0), 0);
  });
});

// ---------- machine : filetage ----------

describe('filetage sur la machine (manuel p. 2-2, 2-3)', () => {
  it('la correction d\'avance n\'agit pas et FEED HOLD attend la fin de la passe filetée', () => {
    const m = homed();
    m.loadJob('t.cnc', 'T0404\nG97 S300 M3\nG0 X60 Z5\nG32 X60 Z-60 F2\nG0 X80');
    m.cycleStart();
    m.cycleStart();
    // On attend que la passe filetée (ligne 4) soit commencée et dans la pièce.
    for (let t = 0; t < 30 && !(m.state.job.current === 3 && m.state.pos.z < 85); t += 0.02) m.tick(0.02);
    expect(m.state.job.current).toBe(3);
    m.setFeedOverride(10);
    const z0 = m.state.pos.z;
    run(m, 1, 0.05);
    // 300 tr/min × 2 mm = 600 mm/min = 10 mm/s, même à 10 % (le chariot suit la broche).
    expect(z0 - m.state.pos.z).toBeGreaterThan(7);
    m.feedHoldPress();
    run(m, 1, 0.05);
    expect(m.state.pos.z).toBeLessThan(z0 - 15); // FEED HOLD n'arrête pas le filetage
    run(m, 8, 0.05);
    const held = { ...m.state.pos };
    run(m, 2, 0.05);
    expect(m.state.pos).toEqual(held); // … mais arrête le rapide G0 X80 qui suit
    expect(m.state.job.status).toBe('running');
  });
});

// ---------- exercices ----------

describe('exercices guidés : chaque programme passe la vérification et donne la bonne pièce', () => {
  for (const ex of EXERCISES) {
    it(ex.title, () => {
      const m = homed();
      m.newStock();
      runProgram(m, ex.program, 1800);
      expect(m.state.job.error).toBeNull();
      expect(m.state.crash).toBe(false);
      const res = checkPart(ex, m.state.stock, m.state.wcs[m.state.activeWcs], m.state.library);
      expect(res.filter((r) => !r.ok)).toEqual([]);
    });
  }

  it('la vérification signale une pièce non usinée', () => {
    const m = homed();
    const res = checkPart(EXERCISES[0], m.state.stock, m.state.wcs[0], m.state.library);
    expect(res[0].ok).toBe(false);
    expect(caliper(m.state.stock, 75)).toBe(50);
  });
});
