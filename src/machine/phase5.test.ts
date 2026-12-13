/**
 * Tests de la phase 5a : compensation de rayon de bec G41/G42 (manuel p. 11-7 à 11-9, messages 601-608 du
 * chap. 15), bec rond dans l'enlèvement de matière, G10 (p. 11-5), G22/G23 (p. 11-5), G28/G29/G30 (p. 11-5,
 * 11-6), G52 (p. 11-10), M29, M102, M108/M109 et M1000-M1015 (chap. 12).
 */
import { describe, expect, it } from 'vitest';
import { Machine } from './machine';
import { DEFAULT_SETTINGS } from './settings';
import { presetLibrary } from './tools';
import { caliper } from './stock';
import { dryRun } from '../gcode/dryrun';
import { defaultModal, Interpreter } from '../gcode/interpreter';
import { parseLine } from '../gcode/parser';

// ---------- outils de test (mêmes conventions que phase4.test.ts) ----------

/** Contexte : G54 en Z = 90 (face du brut), X0 sur l'axe ; outil 2 = finition R0,4, nose vector 3. */
const ctx = {
  settings: DEFAULT_SETTINGS,
  library: presetLibrary(8),
  wcs: Array.from({ length: 6 }, () => ({ x: 0, z: 90 })),
  home: { x: DEFAULT_SETTINGS.xMaxDia, z: DEFAULT_SETTINGS.zMax },
};
const start = () => ({ pos: { x: 200, z: 300 }, modal: defaultModal('mm'), tool: 1, offset: 0, shift: { x: 0, z: 0 } });

function dry(text: string) {
  return dryRun(text.trim().split('\n'), ctx, start(), { skips: false, range: 'M', rapidRate: 5000 });
}

/** Points d'arrivée (X diamètre, Z depuis la face) des segments d'une ligne, sans la géométrie d'outil. */
function ends(r: ReturnType<typeof dry>, line: number) {
  return r.segs.filter((s) => s.line === line).map((s) => s.to);
}

function run(m: Machine, seconds: number, step = 0.02) {
  for (let t = 0; t < seconds; t += step) m.tick(step);
}

function homed(): Machine {
  const m = new Machine(DEFAULT_SETTINGS);
  m.cycleStart();
  run(m, 30);
  return m;
}

function runProgram(m: Machine, text: string, max = 900) {
  m.loadJob('t.cnc', text);
  m.cycleStart();
  expect(m.state.job.error).toBeNull();
  m.cycleStart();
  for (let t = 0; t < max && m.state.job.status === 'running'; t += 0.05) m.tick(0.05);
}

/** Interpréteur en MDI (pas de programme dans le contexte). */
function mdi() {
  return new Interpreter(ctx, start());
}

// ---------- parseur ----------

describe('arguments « / » des codes M (p. 12-9, 12-10)', () => {
  it('M109/1/2 garde les deux arguments', () => {
    const m = parseLine('M109/1/2').words.find((w) => w.letter === 'M');
    expect(m?.slash).toEqual(['1', '2']);
  });
  it('« / » après une autre lettre est refusé', () => {
    expect(() => parseLine('G1 X10/2')).toThrow();
  });
});

// ---------- compensation de rayon de bec ----------

describe('G41 / G42 (manuel p. 11-7 à 11-9)', () => {
  const PROG = (comp: string) => `
G21 G99 T0202
G0 X40 Z2
${comp} G0 X24 Z2
G1 Z-20 F0.1
X30 Z-30
G40 G0 X50 Z5
M30`;

  it('une passe parallèle à l\'axe reste au même diamètre (la pointe théorique est sur le profil)', () => {
    const a = dry(PROG('G42'));
    const b = dry(PROG(''));
    expect(a.error).toBeNull();
    // Ligne 3 = « G1 Z-20 » : même X que sans compensation.
    const xa = ends(a, 3).map((p) => p.x);
    const xb = ends(b, 3).map((p) => p.x);
    expect(xa[0]).toBeCloseTo(xb[0], 6);
  });

  it('sur un cône, la trajectoire est décalée pour que l\'arrondi touche le profil', () => {
    const a = dry(PROG('G42'));
    const b = dry(PROG(''));
    const pa = ends(a, 4).at(-1)!;
    const pb = ends(b, 4).at(-1)!;
    expect(Math.hypot(pa.x - pb.x, pa.z - pb.z)).toBeGreaterThan(0.05);
  });

  it('G40 revient au point programmé', () => {
    const a = dry(PROG('G42'));
    const b = dry(PROG(''));
    const pa = ends(a, 5).at(-1)!;
    const pb = ends(b, 5).at(-1)!;
    expect(pa.x).toBeCloseTo(pb.x, 6);
    expect(pa.z).toBeCloseTo(pb.z, 6);
  });

  it('cône usiné avec G42 : à la cote ; sans compensation : trop gros', () => {
    const cone = (comp: string) => `
G21 G99 G40
G28
T0202
G97 S1000 M3
G0 X52 Z2
${comp} G0 X30
G1 Z0 F0.1
X40 Z-20
X52
G40 G0 X60 Z5
G28
M30`;
    const withComp = homed();
    withComp.newStock();
    runProgram(withComp, cone('G42'), 1800);
    expect(withComp.state.job.error).toBeNull();
    const without = homed();
    without.newStock();
    runProgram(without, cone(''), 1800);
    const z = (m: Machine) => m.state.wcs[m.state.activeWcs].z - 10; // 10 mm de la face : Ø35 attendu
    expect(caliper(withComp.state.stock, z(withComp))).toBeCloseTo(35, 1);
    expect(caliper(without.state.stock, z(without)) - 35).toBeGreaterThan(0.1);
  });

  it('605 : pas de cycle pendant la compensation', () => {
    const r = dry('G21 T0202\nG0 X40 Z2\nG42 G0 X30\nG90 X28 Z-10 F0.2');
    expect(r.error?.error.code).toBe(605);
  });

  it('608 : pas de G28 pendant la compensation ; 606 : pas de G53', () => {
    expect(dry('G21 T0202\nG0 X40 Z2\nG42 G0 X30\nG28').error?.error.code).toBe(608);
    expect(dry('G21 T0202\nG0 X40 Z2\nG42 G0 X30\nG53 G0 X0').error?.error.code).toBe(606);
  });

  it('603 : pas d\'arc juste après G40', () => {
    const r = dry('G21 T0202\nG0 X40 Z2\nG42 G0 X30\nG1 Z-5 F0.1\nG40\nG2 X40 Z-10 R5');
    expect(r.error?.error.code).toBe(603);
  });

  it('328 : changer de côté sans G40', () => {
    expect(dry('G21 T0202\nG0 X40 Z2\nG42 G0 X30\nG41 G1 Z-5 F0.1').error?.error.code).toBe(328);
  });

  it('601 : en MDI, G41/G42 ne font rien (avertissement)', () => {
    const i = mdi();
    i.block('G42 G0 X30');
    expect(i.warnings.join(' ')).toContain('601');
    expect(i.st.comp).toBeFalsy();
  });
});

// ---------- G28 / G29 / G30 ----------

describe('points de retour (p. 11-5, 11-6)', () => {
  it('G28 U0 W0 : directement au point 1 ; G28 X50 passe par X50 puis va au point 1 en X', () => {
    const r = dry('G21\nG0 X40 Z2\nG28 X50');
    const p = ends(r, 2);
    expect(p).toHaveLength(2);
    expect(p[0].x).toBeCloseTo(50, 6);
    expect(p[1].x).toBeCloseTo(ctx.home.x, 6);
  });

  it('G29 revient par le point intermédiaire du dernier G28', () => {
    const r = dry('G21\nG0 X40 Z2\nG28 X50\nG29 X30');
    const p = ends(r, 3);
    expect(p[0].x).toBeCloseTo(50, 6);
    expect(p[1].x).toBeCloseTo(30, 6);
  });

  it('902 : G29 sans G28/G30 avant ; 901 : G30 P5', () => {
    expect(dry('G21\nG29 X30').error?.error.code).toBe(902);
    expect(dry('G21\nG30 P5').error?.error.code).toBe(901);
  });
});

// ---------- G10, G22, G52 ----------

describe('G10 (p. 11-5)', () => {
  it('G10 P2 R0.8 Q3 change la ligne 2 de la table, et la machine l\'enregistre', () => {
    const m = homed();
    runProgram(m, 'G21\nG10 P2 R0.8 Q3\nM30');
    expect(m.state.library.rows[1].noseRadius).toBeCloseTo(0.8, 6);
    expect(m.state.library.rows[1].noseVector).toBe(3);
  });

  it('705 sans P, 704 paramètre non simulé, 701 paramètre sans R', () => {
    expect(dry('G10 X1').error?.error.code).toBe(705);
    expect(dry('G10 P1999 R1').error?.error.code).toBe(704);
    expect(dry('G10 P1073').error?.error.code).toBe(701);
  });
});

describe('G22 / G23 (p. 11-5, 5-9)', () => {
  it('un mouvement hors de l\'enveloppe est refusé ; G23 la désactive', () => {
    // Enveloppe : Z de −250 à 0 depuis l'origine machine ; G53 Z-300 sort par le bas.
    expect(dry('G21\nG22 Z0 J-250\nG53 G0 Z-300').error).not.toBeNull();
    expect(dry('G21\nG22 Z0 J-250\nG23\nG53 G0 Z-300').error).toBeNull();
  });
});

describe('G52 (p. 11-10)', () => {
  it('décale tous les repères ; G52 Z0 annule', () => {
    const r = dry('G21\nG0 X40 Z2\nG52 Z-10\nG0 Z2\nG52 Z0\nG0 Z2');
    expect(ends(r, 3)[0].z - ends(r, 1)[0].z).toBeCloseTo(-10, 6);
    expect(ends(r, 5)[0].z).toBeCloseTo(ends(r, 1)[0].z, 6);
  });
});

// ---------- codes M ----------

describe('codes M de la phase 5 (chap. 12)', () => {
  it('M109 coupe le bouton d\'avance ; la fin du programme le remet', () => {
    const m = homed();
    m.loadJob('t.cnc', 'G21\nM109/1\nG4 P2\nM30');
    m.cycleStart();
    m.cycleStart();
    run(m, 0.5, 0.05);
    expect(m.state.overrides.feed).toBe(false);
    expect(m.state.overrides.spindle).toBe(true);
    run(m, 5, 0.05);
    expect(m.state.overrides.feed).toBe(true);
  });

  it('M109 est refusé en MDI, M108 accepté', () => {
    expect(() => mdi().block('M109/1')).toThrow();
    expect(() => mdi().block('M108/1/2')).not.toThrow();
  });

  it('M29 P1 inverse le sens de broche de G84 (taraudage à gauche)', () => {
    const spins = (prog: string) => {
      const i = new Interpreter({ ...ctx, program: { lines: [], line: 0, findN: () => null } }, start());
      return prog.split('\n').flatMap((l) => i.block(l)).filter((a) => a.type === 'spindle').map((a) => (a as { dir: string }).dir);
    };
    const right = spins('G21 G99\nG0 X0 Z5\nG84 Z-10 R2 F1');
    const left = spins('G21 G99\nM29 P1\nG0 X0 Z5\nG84 Z-10 R2 F1');
    expect(right.length).toBeGreaterThan(0);
    expect(left).toEqual(right.map((d) => (d === 'cw' ? 'ccw' : d === 'ccw' ? 'cw' : d)));
  });

  it('M1000-M1015 colorent les avances dans F8 Graph, pas les rapides', () => {
    const r = dry('G21\nG0 X40 Z2\nM1012\nG1 Z-10 F0.2\nG0 X50');
    expect(r.segs.find((s) => s.line === 3)?.color).toBe(12);
    expect(r.segs.find((s) => s.line === 4)?.color).toBeUndefined();
  });

  it('M1000-M1015 seuls sur leur ligne', () => {
    expect(dry('M1012 M8').error).not.toBeNull();
  });

  it('M102 : le programme se termine et repart au début', () => {
    const r = dry('G21\nG0 X40 Z2\nM102\nG0 X50');
    expect(r.endLine).toBe(3);
  });
});
