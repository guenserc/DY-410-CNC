import { describe, expect, it } from 'vitest';
import { parseLine, GcodeError } from './parser';
import { Action, defaultModal, Interpreter } from './interpreter';
import { DEFAULT_SETTINGS } from '../machine/settings';
import { presetLibrary } from '../machine/tools';

/** Interpréteur avec repère G54 en Z = 90 (face du brut), outil 1 sans correcteur, chariot en (200, 300). */
function interp() {
  const ctx = {
    settings: DEFAULT_SETTINGS,
    library: presetLibrary(8),
    wcs: Array.from({ length: 6 }, () => ({ x: 0, z: 90 })),
    home: { x: DEFAULT_SETTINGS.xMaxDia, z: DEFAULT_SETTINGS.zMax },
  };
  return new Interpreter(ctx, { pos: { x: 200, z: 300 }, modal: defaultModal('mm'), tool: 1, offset: 1, shift: { x: 0, z: 0 } });
}
const moves = (a: Action[]) => a.filter((x) => x.type === 'move') as Extract<Action, { type: 'move' }>[];

/** Attend une erreur de programme avec ce numéro (chap. 15). */
function expectCode(fn: () => unknown, code: number | null) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(GcodeError);
    expect((e as GcodeError).code).toBe(code);
    return;
  }
  throw new Error('aucune erreur levée');
}

describe('analyse de ligne (manuel chap. 10)', () => {
  it('mots, minuscules, espaces et commentaire « ; »', () => {
    const p = parseLine('n10 g01 x 25.4 z-3 f.2 ; commentaire');
    expect(p.words.map((w) => w.raw)).toEqual(['N10', 'G01', 'X25.4', 'Z-3', 'F.2']);
  });
  it('« : » en début de ligne = commentaire visible', () => {
    expect(parseLine(': Rapid to part zero').visibleComment).toBe('Rapid to part zero');
  });
  it('501 caractère invalide, 504 lettre sans nombre', () => {
    expectCode(() => parseLine('G0 X10 *'), 501);
    expectCode(() => parseLine('G0 X'), 504);
  });
});

describe('interpréteur (manuel chap. 11)', () => {
  it('G0 absolu dans G54 : X en diamètre, Z depuis la face', () => {
    const m = moves(interp().block('G0 X30 Z2'));
    expect(m).toEqual([{ type: 'move', rapid: true, x: 30, z: 92 }]);
  });

  it('U/W incrémentaux (pas de G91 sur ce tour, manuel p. 10-3)', () => {
    const m = moves(interp().block('G0 U-10 W-5'));
    expect(m[0]).toMatchObject({ x: 190, z: 295 });
  });

  it('G20 : valeurs en pouces converties en mm', () => {
    const m = moves(interp().block('G20 G0 X1 Z0'));
    expect(m[0].x).toBeCloseTo(25.4);
    expect(m[0].z).toBeCloseTo(90);
  });

  it('le correcteur d\'outil décale la cible du chariot (T0202)', () => {
    const it2 = interp();
    const a = it2.block('T0202');
    expect(a).toContainEqual({ type: 'tool', tool: 2, offset: 2 });
    const m = moves(it2.block('G0 X30 Z2'));
    const off = presetLibrary(8).rows[1];
    expect(m[0].x).toBeCloseTo(30 + off.xOffset);
    expect(m[0].z).toBeCloseTo(92 + off.zOffset);
  });

  it('G1 sans F est refusé, avec F il donne une avance par tour (G99 par défaut)', () => {
    expectCode(() => interp().block('G1 X20'), 511);
    const m = moves(interp().block('G1 X20 F0.15'));
    expect(m[0].feed).toEqual({ perRev: true, value: 0.15 });
  });

  it('G2 avec R : arc horaire qui finit au bon point (exemple p. 11-3)', () => {
    const i = interp();
    i.block('G0 X20 Z1'); // départ (Z91, rayon 10)
    const m = moves(i.block('G2 X40 Z11 R10 F0.1'));
    const last = m[m.length - 1];
    expect(last.x).toBeCloseTo(40);
    expect(last.z).toBeCloseTo(101);
    // Arc convexe vers Z+ en sens horaire (règle 3 p. 11-3) : il passe au-dessus de la corde.
    const mid = m[Math.floor(m.length / 2)];
    expect(mid.x / 2 - 10).toBeGreaterThan((mid.z - 91) * 1.0 - 1e-6);
  });

  it('G2 avec I/K donne le même arc que R', () => {
    const a = interp();
    a.block('G0 X20 Z1');
    const ra = moves(a.block('G2 X40 Z11 R10 F0.1'));
    const b = interp();
    b.block('G0 X20 Z1');
    const kb = moves(b.block('G2 X40 Z11 K10 F0.1'));
    const mid = (l: typeof ra) => l[Math.floor(l.length / 2)];
    expect(mid(kb).x).toBeCloseTo(mid(ra).x, 1);
  });

  it('907 : mouvement hors course refusé avant de bouger', () => {
    expectCode(() => interp().block('G0 Z500'), 907);
  });

  it('G28 W0 : seul Z va au point de référence (manuel p. 11-5)', () => {
    const m = moves(interp().block('G28 W0'));
    expect(m[m.length - 1]).toMatchObject({ x: 200, z: DEFAULT_SETTINGS.zMax });
  });

  it('G50 X0 Z0 : la position actuelle devient l\'origine (exemple MDI p. 3-2)', () => {
    const i = interp();
    i.block('G50 X0 Z0');
    const m = moves(i.block('G0 X10 Z0'));
    expect(m[0]).toMatchObject({ x: 210, z: 300 });
  });

  it('502 G inconnu, 503 M inconnu, 506 deux M, codes de phases suivantes annoncés', () => {
    expectCode(() => interp().block('G7'), 502);
    expectCode(() => interp().block('M77'), 503);
    expectCode(() => interp().block('M3 M8'), 506);
    expectCode(() => interp().block('M94/1'), null); // code M de l'automate : non simulé
  });

  it('M3 avant le mouvement, M5 après (ordre du simulateur)', () => {
    const a = interp().block('S800 M3 G0 X30');
    expect(a.map((x) => x.type)).toEqual(['modal', 'speed', 'spindle', 'move']);
    const b = interp().block('G0 X30 M5');
    expect(b.map((x) => x.type)).toEqual(['modal', 'move', 'spindle']);
  });

  it('M interdit sur la ligne d\'un changement d\'outil (manuel p. 12-1)', () => {
    expectCode(() => interp().block('T0202 M8'), null);
  });
});
