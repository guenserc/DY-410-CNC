/**
 * Tests des variables et macros (manuel p. 10-4 à 10-10, G65 p. 11-11, M200-M225 p. 12-14)
 * et des codes M d'axes M26, M91, M92, M93 (p. 12-4 à 12-6).
 */
import { describe, expect, it } from 'vitest';
import { Machine } from './machine';
import { DEFAULT_SETTINGS } from './settings';
import { presetLibrary } from './tools';
import { dryRun } from '../gcode/dryrun';
import { defaultModal, Interpreter } from '../gcode/interpreter';
import { evaluate, formatString, readMacroLine, type VarEnv } from '../gcode/macro';

const ctx = {
  settings: DEFAULT_SETTINGS,
  library: presetLibrary(8),
  wcs: Array.from({ length: 6 }, () => ({ x: 0, z: 90 })),
  home: { x: DEFAULT_SETTINGS.xMaxDia, z: DEFAULT_SETTINGS.zMax },
};
const start = () => ({ pos: { x: 200, z: 300 }, modal: defaultModal('mm'), tool: 1, offset: 0, shift: { x: 0, z: 0 } });

function dry(text: string, extra: object = {}, loadSub?: (n: number | string) => string[] | null) {
  return dryRun(text.trim().split('\n'), { ...ctx, ...extra }, start(), { skips: false, range: 'M', rapidRate: 5000, loadSub });
}
/** Points d'arrivée (X diamètre, Z depuis la face) des mouvements, toutes lignes confondues. */
function ends(r: ReturnType<typeof dry>) {
  return r.segs.map((s) => ({ x: +s.to.x.toFixed(4), z: +(s.to.z - 90).toFixed(4) }));
}

/** Variables simples en mémoire, pour tester le lecteur seul. */
function memEnv(init: Record<number, number | string> = {}): VarEnv & { v: Record<number, number | string> } {
  const v = { ...init };
  return { v, get: (n) => v[n] ?? 0, set: (n, x) => void (v[n] = x), rounding: 9 };
}

function run(m: Machine, seconds: number, step = 0.05) {
  for (let t = 0; t < seconds; t += step) m.tick(step);
}
function homed(storage?: Storage): Machine {
  const m = new Machine(DEFAULT_SETTINGS, storage);
  m.cycleStart();
  run(m, 30, 0.02);
  return m;
}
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
/** Charge et lance un programme ; s'arrête à la fin ou sur un dialogue. */
function launch(m: Machine, text: string) {
  m.loadJob('t.cnc', text);
  m.cycleStart();
  expect(m.state.job.error).toBeNull();
  m.cycleStart();
  for (let t = 0; t < 300 && m.state.job.status === 'running' && !m.state.dialog; t += 0.05) m.tick(0.05);
}

// ---------- expressions (p. 10-4) ----------

describe('expressions entre crochets (p. 10-4)', () => {
  const env = memEnv({ 101: 30, 102: 60 });
  it('opérateurs, priorité habituelle, fonctions en degrés', () => {
    expect(evaluate('1+3/8', env)).toBeCloseTo(1.375);
    expect(evaluate('2^3^2', env)).toBe(512);
    expect(evaluate('-2^2', env)).toBe(-4);
    expect(evaluate('7 MOD 4', env)).toBe(3);
    expect(evaluate('SIN[30]', env)).toBeCloseTo(0.5);
    expect(evaluate('SQRT[ABS[SIN[#101]-COS[#102]]]', env)).toBeCloseTo(0);
    expect(evaluate('ATAN[1]', env)).toBeCloseTo(45);
  });
  it('comparaisons arrondies (paramètre 144) et logique', () => {
    expect(evaluate('[0.1+0.2] EQ 0.3', env)).toBe(1);
    expect(evaluate('#101 GT 10 && #102 LT 10', env)).toBe(0);
    expect(evaluate('NOT 0', env)).toBe(1);
    expect(evaluate('5 != 4', env)).toBe(1);
    expect(evaluate('6 AND 3', env)).toBe(2);
  });
  it('division par zéro refusée', () => {
    expect(() => evaluate('1/0', env)).toThrow();
  });
});

describe('lecture d\'une ligne', () => {
  it('« G01 X#B Z-#A » (exemple p. 11-11) et $ (p. 10-4)', () => {
    const env = memEnv({ 1: 5, 2: 3 });
    const r = readMacroLine('G01 X#B Z-#A', env);
    expect(r.words.map((w) => w.raw)).toEqual(['G1', 'X3', 'Z-5']);
    const d = readMacroLine('$71 0 $[88+2] 3.0', env);
    expect(d.words.map((w) => w.raw)).toEqual(['G0', 'Z3']);
  });
  it('affectations, #[Q] = #17 (p. 10-8), IF composé (p. 10-10)', () => {
    const env = memEnv({ 9: 2 });
    readMacroLine('#[Q] = #F * .10', env);
    expect(env.v[17]).toBeCloseTo(0.2);
    const pick = (a: number) => readMacroLine('IF [#A LE 0.0] GOTO 100 ELSE IF [#A LE 2.5] GOTO 200 ELSE GOTO 300', memEnv({ 1: a })).goto;
    expect([pick(-1), pick(1), pick(5)]).toEqual([100, 200, 300]);
    const both = memEnv({ 1: 4, 7: 16 });
    readMacroLine('IF [#A GE 0.0] IF [#D/#A GE 0.0] #[C] = SQRT[#D/#A]', both);
    expect(both.v[3]).toBe(2);
  });
  it('rien après GOTO (p. 10-9) ; IF sans THEN demande des crochets', () => {
    expect(() => readMacroLine('GOTO 10 G0 X1', memEnv())).toThrow();
    expect(() => readMacroLine('IF #1 GT 2 GOTO 10', memEnv())).toThrow();
    expect(readMacroLine('N100 IF #5041 LE 5.0 THEN GOTO 200 ELSE GOTO 300', memEnv({ 5041: 3 })).goto).toBe(200);
  });
  it('messages formatés (p. 12-14)', () => {
    expect(formatString('Diamètre = %.2f\\nOutil %d, axe %c', [12.3456, 3, 88])).toBe('Diamètre = 12.35\nOutil 3, axe X');
    const r = readMacroLine('M225 #100 "Attention, %s" #300', memEnv({ 100: 4, 300: 'G54' }));
    expect(r.prompt).toEqual({ kind: 'm225', text: 'Attention, G54', varNo: undefined, seconds: 4 });
  });
});

// ---------- programmes ----------

describe('variables et sauts dans un programme', () => {
  it('calculs dans les mots', () => {
    const r = dry('G21\n#100 = 12\nG0 X[#100*2] Z#100');
    expect(r.error).toBeNull();
    expect(ends(r).at(-1)).toEqual({ x: 24, z: 12 });
  });

  it('boucle IF / GOTO : trois passes', () => {
    const r = dry('G21\n#100 = 0\nN10 #100 = #100 + 1\nG0 X[20 + #100] Z2\nIF [#100 LT 3] GOTO 10\nM30');
    expect(r.error).toBeNull();
    expect(ends(r).map((p) => p.x)).toEqual([21, 22, 23]);
  });

  it('GOTO vers un bloc absent : erreur', () => {
    expect(dry('G21\nGOTO 55').error).not.toBeNull();
  });

  it('#5041 / #5042 = position programme ; #4006 = unités', () => {
    const r = dry('G21\nG0 X30 Z5\n#101 = #5041\n#102 = #5042\nG0 X[#101+10] Z[#102-1]\nIF [#4006 EQ 21] THEN G0 X50');
    expect(ends(r).slice(1)).toEqual([{ x: 40, z: 4 }, { x: 50, z: 4 }]);
  });

  it('G65 : arguments #A, #B et jeux I, J, K (exemples p. 11-11)', () => {
    const prog = 'O9100\nG01 X#B Z-#A F0.2\nM99\nG21 G0 X20 Z2\nG65 P9100 A5 B3\nM30';
    const r = dry(prog);
    expect(r.error).toBeNull();
    expect(ends(r).at(-1)).toEqual({ x: 3, z: -5 });
    const sub = ['G01 X#4 Z#5 F#6', 'G01 X#7 Z#8', 'G01 X#10 Z#11'];
    const r2 = dry('G21 G0 X20 Z2\nG65 "TEST2.cnc" I3 J-5 K0.1 I2 J-2 I0 J0\nM30', {}, (n) => (n === 'TEST2.cnc' ? sub : null));
    expect(r2.error).toBeNull();
    expect(ends(r2).slice(-3)).toEqual([{ x: 3, z: -5 }, { x: 2, z: -2 }, { x: 0, z: 0 }]);
  });

  it('G65 garde ses #1-#33 ; au retour, ceux de l\'appelant sont intacts', () => {
    const r = dry('O9101\n#1 = 99\nM99\nG21\n#1 = 7\nG65 P9101 A1\nG0 X[#1] Z2\nM30');
    expect(ends(r).at(-1)?.x).toBe(7);
  });

  it('INPUT ne se trace pas, sauf protégé par IF NOT #4201 (p. 10-10)', () => {
    expect(dry('G21\nINPUT "Profondeur" #101', { jobState: 1 }).error).not.toBeNull();
    expect(dry('G21\n#101 = 0.5\nIF NOT #4201 THEN INPUT "Profondeur" #101\nG0 X[20+#101] Z2', { jobState: 1 }).error).toBeNull();
  });
});

describe('dialogues de l\'opérateur sur la machine', () => {
  it('INPUT : le job attend, la réponse (un calcul) va dans la variable', () => {
    const m = homed();
    launch(m, 'G21\nINPUT "Diametre ?" #101\nG0 X[#101] Z5\nM30');
    expect(m.state.dialog?.kind).toBe('input');
    m.setDialogValue('[20+12]');
    m.cycleStart();
    expect(m.state.dialog).toBeNull();
    run(m, 60);
    expect(m.state.job.status).not.toBe('running');
    const z = m.state.wcs[m.state.activeWcs];
    expect(m.state.pos.x - z.x).toBeCloseTo(32, 3);
  });

  it('M225 : le message disparaît seul ; M200 attend CYCLE START', () => {
    const m = homed();
    launch(m, 'G21\nM225 1 "Pause courte"\nM200 "Controlez la piece"\nM30');
    expect(m.state.dialog?.kind).toBe('m225');
    run(m, 1.5);
    expect(m.state.dialog?.kind).toBe('m200');
    m.cycleStart();
    run(m, 2);
    expect(m.state.job.status).not.toBe('running');
  });

  it('#150 est gardée d\'un job et d\'une séance à l\'autre ; #100 repart de zéro', () => {
    const storage = memoryStorage();
    const m = homed(storage);
    launch(m, '#150 = 42\n#100 = 7\nM30');
    run(m, 2);
    expect(m.keptVar(150)).toBe(42);
    const m2 = homed(storage);
    launch(m2, 'G21 G0 X[#150] Z[#100+5]\nM30');
    run(m2, 60);
    const z = m2.state.wcs[m2.state.activeWcs];
    expect(m2.state.pos.x - z.x).toBeCloseTo(42, 3);
    expect(m2.state.pos.z - z.z).toBeCloseTo(5, 3);
  });

  it('#12002 = 0.8 change le rayon de bec du correcteur 2 (p. 10-6)', () => {
    const m = homed();
    launch(m, '#12002 = 0.8\n#13002 = 3\nM30');
    run(m, 2);
    expect(m.state.library.rows[1].noseRadius).toBeCloseTo(0.8);
    expect(m.state.library.rows[1].noseVector).toBe(3);
  });
});

describe('M26, M91, M92, M93 (p. 12-4 à 12-6)', () => {
  it('M93/X : moteur libre, un mouvement X est refusé ; M93/X P1 le rend', () => {
    expect(dry('G21\nM93/X\nG0 X30').error?.error.message).toMatch(/motor released/);
    expect(dry('G21\nM93/X\nG0 Z30\nM93/X P1\nG0 X30').error).toBeNull();
  });
  it('M91/Z va au bout de course −, à la vitesse de jog lente', () => {
    const r = dry('G21\nM91/Z');
    expect(r.segs.at(-1)?.to.z).toBeCloseTo(DEFAULT_SETTINGS.zMin);
  });
  it('M26/Z : l\'origine machine Z passe à la position actuelle', () => {
    const m = homed();
    launch(m, 'G21\nG53 G0 Z-100\nM26/Z\n#110 = #5022\nM30');
    run(m, 30);
    expect(m.machineHome().z).toBeCloseTo(DEFAULT_SETTINGS.zMax - 100, 3);
  });
  it('MDI : GOTO refusé', () => {
    expect(() => new Interpreter(ctx, start()).block('GOTO 10')).toThrow();
  });
});
