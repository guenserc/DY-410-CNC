/**
 * Tests de la phase 3 : chargement et exécution d'un programme (manuel p. 2-2 « Cycle Start »,
 * chap. 6 « Running a Job »), bloc à bloc, arrêts M00/M01, reprise et recherche, graphique à blanc.
 */
import { describe, expect, it } from 'vitest';
import { Machine } from './machine';
import { DEFAULT_SETTINGS, Settings } from './settings';
import { EXAMPLES } from './programs';
import { caliper } from './stock';
import { dryRun, searchLine } from '../gcode/dryrun';
import * as J from './jobScreens';

function run(m: Machine, seconds: number, step = 0.02) {
  for (let t = 0; t < seconds; t += step) m.tick(step);
}

function homed(settings: Settings = DEFAULT_SETTINGS): Machine {
  const m = new Machine(settings, undefined);
  m.cycleStart();
  run(m, 30);
  return m;
}

/** Charge un texte et appuie deux fois sur CYCLE START (vérification puis départ). */
function start(m: Machine, text: string, name = 'test.cnc') {
  m.loadJob(name, text);
  m.cycleStart();
  expect(m.state.job.status).toBe('armed');
  m.cycleStart();
  expect(m.state.job.status).toBe('running');
}

/** Laisse tourner jusqu'à la fin du job (ou un arrêt), au plus `max` secondes. */
function runJob(m: Machine, max = 600) {
  for (let t = 0; t < max && m.state.job.status === 'running' && !m.state.programStop && !m.state.job.blockWait; t += 0.05) m.tick(0.05);
}

const example = (name: string) => EXAMPLES.find((e) => e.name === name)!.text;

describe('exécution d\'un programme', () => {
  it('CYCLE START sans programme : « No job loaded »', () => {
    const m = homed();
    m.cycleStart();
    expect(m.state.messages.some((x) => x.text === 'No job loaded')).toBe(true);
  });

  it('exemple 1 : dressage et chariotage jusqu\'à M30, sans choc', () => {
    const m = homed();
    start(m, example('exemple1-chariotage.cnc'));
    runJob(m);
    const errors = m.state.messages.filter((x) => x.kind === 'error').map((x) => x.text);
    expect(errors).toEqual([]);
    expect(m.state.crash).toBe(false);
    expect(m.state.job.status).toBe('armed'); // M30 : repart au début au prochain CYCLE START
    expect(caliper(m.state.stock, 89.5 - 10)).toBeCloseTo(40, 0);
    expect(caliper(m.state.stock, 89.5 - 40)).toBeCloseTo(50, 0);
  });

  it('exemple 2 : ébauche et finition de profil, sans choc', () => {
    const m = homed();
    start(m, example('exemple2-profil.cnc'));
    runJob(m);
    const errors = m.state.messages.filter((x) => x.kind === 'error').map((x) => x.text);
    expect(errors).toEqual([]);
    expect(m.state.job.status).toBe('armed');
    expect(caliper(m.state.stock, 90 - 15)).toBeCloseTo(40, 0);
    expect(caliper(m.state.stock, 90 - 40)).toBeCloseTo(48, 0);
  });

  it('exemple du chapitre 13 du manuel : jusqu\'à M00 puis M30, sans choc', () => {
    const m = homed();
    start(m, example('manuel-chap13.cnc'));
    runJob(m, 900);
    expect(m.state.programStop).toBe(true); // N225 M00
    m.cycleStart();
    runJob(m, 900);
    const errors = m.state.messages.filter((x) => x.kind === 'error').map((x) => x.text);
    expect(errors).toEqual([]);
    expect(m.state.job.status).toBe('armed');
  });

  it('une erreur de programme est signalée avec son numéro de ligne avant le départ', () => {
    const m = homed();
    m.loadJob('faux.cnc', 'G21\nG0 X50 Z5\nT0909\nM30');
    m.cycleStart();
    expect(m.state.job.status).toBe('idle');
    expect(m.state.job.error?.line).toBe(2);
    expect(m.state.messages.some((x) => x.text.startsWith('Line 3: 505'))).toBe(true);
  });

  it('bloc à bloc : une ligne par CYCLE START', () => {
    const m = homed();
    m.toggleSingleBlock();
    start(m, 'G21\nG0 X100 Z200\nG0 X90\nM30');
    runJob(m);
    expect(m.state.job.blockWait).toBe(true);
    expect(m.state.job.current).toBe(0);
    m.cycleStart();
    runJob(m);
    expect(m.state.job.current).toBe(1);
    expect(m.droPos().x).toBeCloseTo(100, 3);
    m.cycleStart();
    runJob(m);
    expect(m.droPos().x).toBeCloseTo(90, 3);
  });

  it('M01 ignoré par défaut, arrêt si Optional Stops est actif', () => {
    const m = homed();
    start(m, 'G21\nM01\nG0 X100\nM30');
    runJob(m);
    expect(m.state.job.status).toBe('armed');
    m.update({ job: { ...m.state.job, optionalStops: true } });
    m.cycleStart();
    runJob(m);
    expect(m.state.programStop).toBe(true);
  });

  it('saut de bloc « / » : ligne ignorée si /Skips est actif', () => {
    const m = homed();
    start(m, 'G21\n/G0 X100 Z200\nM30');
    runJob(m);
    expect(m.droPos().x).not.toBeCloseTo(100, 1);
    m.update({ job: { ...m.state.job, skips: false } });
    m.cycleStart();
    runJob(m);
    expect(m.droPos().x).toBeCloseTo(100, 3);
  });

  it('CYCLE CANCEL garde la ligne interrompue, F1 Resume repart de là', () => {
    const m = homed();
    start(m, 'G21 G98\nG0 X100 Z200\nG1 X100 Z150 F100\nG0 X120\nM30');
    run(m, 6);
    expect(m.state.job.current).toBe(2);
    m.cycleCancel();
    expect(m.state.job.status).toBe('idle');
    expect(m.state.job.resumeLine).toBe(2);
    m.update({ screen: 'run', job: { ...m.state.job, sub: 'resume' } });
    m.cycleStart();
    expect(m.state.job.status).toBe('running');
    runJob(m);
    expect(m.droPos().x).toBeCloseTo(120, 3);
    expect(m.droPos().z).toBeCloseTo(150, 3);
  });

  it('TOOL CHECK pendant un job : arrêt, broche coupée, menu Run, reprise possible', () => {
    const m = homed();
    start(m, 'G21 G98\nS500 M3\nG0 X100 Z200\nG1 Z150 F100\nM30');
    run(m, 5);
    m.toolCheck();
    expect(m.state.job.status).toBe('idle');
    expect(m.state.screen).toBe('run');
    expect(m.state.spindle.running).toBe(false);
    expect(m.state.job.resumeLine).not.toBeNull();
  });

  it('Search : retrouve la vitesse et la broche avant la ligne choisie', () => {
    const m = homed();
    m.loadJob('s.cnc', 'G21\nS700 M3\nG0 X100 Z200\nN40 G0 X110\nM30');
    m.update({ screen: 'run', job: { ...m.state.job, sub: 'search', searchInput: 'N40' } });
    m.cycleStart();
    expect(m.state.job.status).toBe('running');
    runJob(m);
    expect(m.state.spindle.commandedS).toBe(700);
    expect(m.state.spindle.running).toBe(true);
    expect(m.droPos().x).toBeCloseTo(110, 3);
  });

  it('gamme par M41-M43 quand le réglage le demande', () => {
    const m = homed({ ...DEFAULT_SETTINGS, rangeSelect: 'mcode' });
    start(m, 'M43\nM30');
    runJob(m);
    expect(m.state.spindle.range).toBe('H');
    const lever = homed();
    start(lever, 'M43\nM30');
    runJob(lever);
    expect(lever.state.spindle.range).toBe('M');
  });
});

describe('marche à blanc (graphique, durée, recherche)', () => {
  it('trace la trajectoire et estime la durée', () => {
    const m = homed();
    m.loadJob('a.cnc', 'G21 G98\nG0 X50 Z100\nG1 Z50 F600\nM30');
    const r = dryRun(m.state.job.lines, m.gcodeContext(), m.progState(), { skips: true, range: 'M', rapidRate: 5000 });
    expect(r.error).toBeNull();
    expect(r.segs.filter((x) => !x.rapid)).toHaveLength(1);
    expect(r.seconds).toBeGreaterThan(5); // 50 mm à 600 mm/min = 5 s, plus le rapide
  });

  it('Search par ligne, bloc N et outil T', () => {
    const lines = ['G21', 'N10 T0101', 'G0 X10', 'N20 T0303', 'M30'];
    expect(searchLine(lines, '3')).toBe(2);
    expect(searchLine(lines, 'N20')).toBe(3);
    expect(searchLine(lines, 'T3')).toBe(3);
    expect(searchLine(lines, 'T0101')).toBe(1);
    expect(searchLine(lines, 'N99')).toBeNull();
  });
});

/** Stockage en mémoire, pour tester l'enregistrement des programmes sans navigateur. */
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k: string) => data.get(k) ?? null,
    key: (i: number) => [...data.keys()][i] ?? null,
    removeItem: (k: string) => void data.delete(k),
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe('écrans Load Job et Edit', () => {
  it('import, édition, vérification, enregistrement et suppression', () => {
    const m = new Machine(DEFAULT_SETTINGS, memoryStorage());
    J.openLoad(m);
    expect(m.state.screen).toBe('load');
    J.importProgram(m, 'Mon Axe.NC', 'G21\nG0 X50 Z5\nM30\n');
    expect(m.state.load.selected).toBe('mon-axe.cnc');
    J.openEditor(m, undefined, undefined, 'load');
    expect(m.state.edit?.text).toContain('G0 X50 Z5');
    J.editSetText(m, 'G21\nG0 X50 Z5\nG7\nM30');
    expect(J.editCheck(m)).toBe(false);
    expect(m.state.edit?.error?.line).toBe(2);
    J.editSetText(m, 'G21\nG0 X60 Z5\nM30');
    expect(J.editCheck(m)).toBe(true);
    J.editSave(m);
    m.escape();
    expect(m.state.screen).toBe('load');
    J.loadAccept(m);
    expect(m.state.job.name).toBe('mon-axe.cnc');
    expect(m.state.job.lines[1]).toBe('G0 X60 Z5');
    J.openLoad(m);
    J.loadDelete(m);
    J.loadDelete(m); // second appui = confirmation
    expect(J.programs(m).some((p) => p.name === 'mon-axe.cnc')).toBe(false);
  });

  it('ESC dans l\'éditeur prévient une fois si le programme n\'est pas enregistré', () => {
    const m = new Machine(DEFAULT_SETTINGS, memoryStorage());
    J.openLoad(m);
    J.loadNew(m);
    expect(m.state.screen).toBe('edit');
    m.escape();
    expect(m.state.screen).toBe('edit');
    m.escape();
    expect(m.state.screen).toBe('load');
  });
});
