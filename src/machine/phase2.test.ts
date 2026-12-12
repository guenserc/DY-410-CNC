/**
 * Tests de la phase 2 : enlèvement de matière, réglage des outils par affleurement (chap. 4),
 * origine pièce (chap. 5) et MDI (p. 3-2).
 */
import { describe, expect, it } from 'vitest';
import { Machine } from './machine';
import { DEFAULT_SETTINGS } from './settings';
import { blankLibrary, PHYSICAL_TOOLS } from './tools';
import { caliper } from './stock';
import * as S from './screens';

function run(m: Machine, seconds: number) {
  for (let t = 0; t < seconds; t += 0.01) m.tick(0.01);
}

/** Machine référencée, sans stockage (les tests n'écrivent rien). */
function homed(): Machine {
  const m = new Machine(DEFAULT_SETTINGS, undefined);
  m.cycleStart();
  run(m, 30);
  return m;
}

/** Lance une ligne MDI et attend la fin. */
function mdi(m: Machine, line: string, seconds = 20) {
  m.setScreen('mdi');
  S.mdiSetInput(m, line);
  m.cycleStart();
  run(m, seconds);
}

/** Broche en manuel à 550 tr/min (gamme M). */
function spindleOnManual(m: Machine) {
  m.spindleAutoMan();
  m.spindleStart();
  run(m, 1);
}

describe('enlèvement de matière', () => {
  it('passe d\'affleurement au jog lent : le diamètre baisse', () => {
    const m = homed();
    spindleOnManual(m);
    // Outil 1 juste à droite du brut (Z 95), au Ø 48 : 1 mm de passe au rayon.
    m.state = { ...m.state, pos: { x: 48, z: 95 } };
    m.jogPress('Z', -1);
    run(m, 6); // 5 mm/s pendant 6 s = 30 mm
    m.jogRelease('Z', -1);
    expect(caliper(m.state.stock, 80)).toBeCloseTo(48, 1);
    expect(caliper(m.state.stock, 40)).toBe(50);
    expect(m.state.crash).toBe(false);
  });

  it('un rapide (G0) dans la matière est un choc', () => {
    const m = homed();
    m.update({ spindle: { ...m.state.spindle, running: true, commandedS: 500 } });
    run(m, 1);
    mdi(m, 'G0 X40 Z-10');
    expect(m.state.crash).toBe(true);
    expect(caliper(m.state.stock, 50)).toBe(50);
  });

  it('G99 sans broche : l\'avance ne peut pas se faire', () => {
    const m = homed();
    mdi(m, 'G0 X60 Z5');
    mdi(m, 'G1 Z-5 F0.2');
    expect(m.state.moves.length).toBe(0);
    expect(m.state.messages.some((x) => x.text.includes('G99'))).toBe(true);
  });
});

describe('MDI (manuel p. 3-2)', () => {
  it('S M3 puis G0 / G1 : la pointe arrive où le programme le dit', () => {
    const m = homed();
    mdi(m, 'S600 M3');
    expect(m.state.spindle.running).toBe(true);
    mdi(m, 'G0 X60 Z2');
    expect(m.droPos().x).toBeCloseTo(60, 3);
    expect(m.droPos().z).toBeCloseTo(2, 3);
    mdi(m, 'G1 X46 F0.1', 20);
    mdi(m, 'G1 Z-20 F0.2', 30);
    expect(m.droPos().z).toBeCloseTo(-20, 3);
    // Le brut a été chariote à Ø46 sur 20 mm (la face est en Z0 du repère).
    expect(caliper(m.state.stock, DEFAULT_SETTINGS.stockStickout - 10)).toBeCloseTo(46, 1);
    expect(m.state.trace.length).toBeGreaterThan(2);
  });

  it('une ligne refusée reste dans le champ et n\'est pas exécutée', () => {
    const m = homed();
    m.setScreen('mdi');
    S.mdiSetInput(m, 'G0 Z900');
    m.cycleStart();
    expect(m.state.moves.length).toBe(0);
    expect(m.state.mdi.input).toBe('G0 Z900');
    expect(m.state.messages.some((x) => x.text.startsWith('907'))).toBe(true);
  });

  it('T0202 change d\'outil ; le DRO montre la pointe du nouvel outil (table pré-réglée)', () => {
    const m = homed();
    mdi(m, 'G0 X60 Z10');
    const tip1 = m.tipPos();
    mdi(m, 'T0202');
    expect(m.toolLabel()).toBe('T0202');
    const tip2 = m.tipPos();
    // Le DRO suit la pointe réelle : la différence affichée = la différence physique.
    expect(m.droPos().x).toBeCloseTo(60 + (tip2.x - tip1.x), 3);
  });
});

describe('réglage des outils et de la pièce (chap. 4 et 5)', () => {
  it('mesure X et Z par affleurement : on retrouve la géométrie réelle de l\'outil 2', () => {
    const m = homed();
    m.update({ library: blankLibrary(8) });
    spindleOnManual(m);

    // Outil 1 : passe d'affleurement en Z au Ø 48 (manuel p. 4-8, étape 1).
    m.state = { ...m.state, pos: { x: 48, z: 95 } };
    m.jogPress('Z', -1);
    run(m, 4);
    m.jogRelease('Z', -1);
    const dia = caliper(m.state.stock, 85); // étape 2 : mesure
    S.openToolLibrary(m, 'geometry', 'setup');
    S.libSelect(m, 0, 'x');
    S.libF1(m);
    S.libSetInput(m, String(dia));
    S.libEnter(m); // étape 4 : X Diam
    S.libMeasure(m, 'X'); // étape 5
    expect(m.state.lib!.draft.rows[0].xOffset).toBeCloseTo(0, 3);

    // Z : outil 1 contre la face (Z = 90), F1 Z Ref puis mesure (p. 4-13 et 4-14).
    m.state = { ...m.state, pos: { x: 60, z: 90 } };
    S.libSelect(m, 0, 'z');
    S.libF1(m); // fenêtre « Establish the Z Reference » avec la position actuelle
    S.libSave(m); // F10 Save pour l'accepter (p. 4-13, étape 3)
    S.libMeasure(m, 'Z');
    expect(m.state.lib!.draft.rows[0].zOffset).toBeCloseTo(0, 3);

    // Outil 2 amené au même diamètre puis contre la même face.
    S.libSelect(m, 1, 'x');
    S.libAtc(m);
    const g2 = PHYSICAL_TOOLS[1]!.g;
    m.state = { ...m.state, pos: { x: dia - g2.x, z: 120 } };
    S.libMeasure(m, 'X');
    m.state = { ...m.state, pos: { x: 70, z: 90 - g2.z } };
    S.libSelect(m, 1, 'z');
    S.libMeasure(m, 'Z');
    const row = m.state.lib!.draft.rows[1];
    expect(row.xOffset).toBeCloseTo(-g2.x, 3);
    expect(row.zOffset).toBeCloseTo(-g2.z, 3);
    S.libSave(m);
    expect(m.state.library.rows[1].zOffset).toBeCloseTo(-g2.z, 3);
  });

  it('Part Zero Z avec l\'outil 1 : l\'outil 2 lit la même origine (p. 5-4, étape 4)', () => {
    const m = homed();
    // Outil 1 contre une face à Z machine 80, Position 0, F10 Set.
    m.state = { ...m.state, pos: { x: 100, z: 80 } };
    S.openPartZero(m);
    S.pzSetField(m, 'position', '0');
    S.pzSetField(m, 'tool', '1');
    S.pzSet(m);
    expect(m.droPos().z).toBeCloseTo(0, 6);
    // Outil 2 dont la pointe est au même endroit : le DRO doit aussi lire 0.
    m.selectTool(2, 2);
    const g2 = PHYSICAL_TOOLS[1]!.g;
    m.state = { ...m.state, pos: { x: 100, z: 80 - g2.z } };
    expect(m.droPos().z).toBeCloseTo(0, 3);
  });

  it('Part Zero X : Position = diamètre mesuré, Set All WCS copie dans G54 à G59', () => {
    const m = homed();
    m.state = { ...m.state, pos: { x: 48, z: 120 } };
    S.openPartZero(m);
    S.pzToggleAxis(m);
    S.pzSetField(m, 'position', '48');
    S.pzToggleSetAll(m);
    S.pzSet(m);
    expect(m.droPos().x).toBeCloseTo(48, 6);
    m.selectWcs(3);
    expect(m.droPos().x).toBeCloseTo(48, 6);
  });

  it('changer d\'outil contre la pièce = choc signalé', () => {
    const m = homed();
    // Outil 1 juste au-dessus du brut ; l'outil 3 (gorge) a sa pointe 3 mm plus loin en X mais 12,5 mm vers le mandrin.
    m.state = { ...m.state, pos: { x: 44, z: 92 } };
    m.selectTool(5, 5); // foret : pointe 128 mm plus près de l'axe → dans la pièce
    expect(m.state.crash).toBe(true);
  });
});

describe('relecture du chapitre 4', () => {
  it('X Diam = 0 accepté pour un foret (p. 4-12), incrémental ajouté (p. 4-2)', () => {
    const m = homed();
    S.openToolLibrary(m, 'geometry', 'setup');
    S.libSelect(m, 4, 'x');
    S.libF1(m);
    S.libSetInput(m, '0');
    S.libEnter(m);
    expect(m.state.lib!.draft.xDiam).toBe(0);
    S.libToggleAbsInc(m);
    S.libF1(m);
    S.libSetInput(m, '20');
    S.libEnter(m);
    expect(m.state.lib!.draft.xDiam).toBe(20);
  });

  it('colonnes Spin Dir et Coolant se changent par la liste, Max Spin par un nombre (p. 4-2)', () => {
    const m = homed();
    S.openToolLibrary(m, 'geometry', 'setup');
    S.libSelect(m, 0, 'spin');
    S.libCycle(m);
    expect(m.state.lib!.draft.rows[0].spinDir).toBe('CCW');
    S.libSelect(m, 0, 'cool');
    S.libCycle(m);
    expect(m.state.lib!.draft.rows[0].coolant).toBe('Mist');
    S.libSelect(m, 0, 'max');
    S.libSetInput(m, '2500');
    S.libEnter(m);
    expect(m.state.lib!.draft.rows[0].maxSpin).toBe(2500);
  });

  it('20 correcteurs : un même outil peut en avoir plusieurs (p. 4-1, « Tool Loc »)', () => {
    const m = homed();
    expect(m.state.library.rows.length).toBe(20);
    S.mdiSetInput(m, 'T0112');
    m.setScreen('mdi');
    m.cycleStart();
    run(m, 1);
    expect(m.state.offsetNum).toBe(12);
  });
});
