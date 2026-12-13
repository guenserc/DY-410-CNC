/**
 * Tests des écrans de la phase 5a (partie 2) : Power Feed (manuel p. 6-5), Run-Time Graphics (p. 6-2, 6-5)
 * et journal Utility ► F9 Logs (p. 7-3).
 */
import { describe, expect, it } from 'vitest';
import { Machine } from './machine';
import { DEFAULT_SETTINGS } from './settings';

function run(m: Machine, seconds: number, step = 0.05) {
  for (let t = 0; t < seconds; t += step) m.tick(step);
}
function homed(): Machine {
  const m = new Machine(DEFAULT_SETTINGS);
  m.cycleStart();
  run(m, 30, 0.02);
  return m;
}

describe('Power Feed (p. 6-5)', () => {
  it('F1 Abs : l\'axe va à la cote du repère pièce ; F2 Inc : avance de la distance', () => {
    const m = homed();
    m.updatePowerFeed({ axis: 'Z', value: '150', feed: '2000' });
    m.powerFeed(false);
    run(m, 20);
    expect(m.droPos().z).toBeCloseTo(150, 3);
    m.updatePowerFeed({ value: '-20' });
    m.powerFeed(true);
    run(m, 20);
    expect(m.droPos().z).toBeCloseTo(130, 3);
  });

  it('cote hors course : 907, rien ne bouge', () => {
    const m = homed();
    const z0 = m.state.pos.z;
    m.updatePowerFeed({ axis: 'Z', value: '5000', feed: '500' });
    m.powerFeed(false);
    run(m, 2);
    expect(m.state.pos.z).toBe(z0);
    expect(m.state.messages.some((x) => x.text.startsWith('907'))).toBe(true);
  });

  it('F3 Free XZ : jog et programmes refusés, manivelles actives ; F4 Power XZ rétablit', () => {
    const m = homed();
    m.setMotorsFree(true);
    const p0 = { ...m.state.pos };
    m.jogPress('Z', -1);
    run(m, 1);
    m.jogRelease('Z', -1);
    expect(m.state.pos).toEqual(p0);
    m.crank('Z', -1);
    m.crank('Z', -0.1);
    expect(m.state.pos.z).toBeCloseTo(p0.z - 1.1, 6);
    expect(m.runBlock('G0 W-5')).toBe(false);
    m.setMotorsFree(false);
    m.crank('Z', -1);
    expect(m.state.pos.z).toBeCloseTo(p0.z - 1.1, 6);
    expect(m.runBlock('G0 W-5')).toBe(true);
  });
});

describe('Run-Time Graphics (p. 6-2, 6-5)', () => {
  it('F10 RTG : seulement hors job ; F7 Clear repart de la position ; F8 bascule', () => {
    const m = homed();
    m.rtg('toggle');
    expect(m.state.job.rtg).toBe(true);
    m.loadJob('t.cnc', 'G21 G0 X60 Z200\nG0 X80 Z250\nM30');
    m.cycleStart();
    m.cycleStart();
    run(m, 0.5);
    m.rtg('toggle'); // refusé pendant le job
    expect(m.state.job.rtg).toBe(true);
    m.rtg('clear');
    expect(m.state.job.rtgFrom).toBe(m.state.trace.length);
    m.rtg('show');
    expect(m.state.job.rtgShown).toBe(false);
  });
});

describe('Utility ► F9 Logs (p. 7-3)', () => {
  it('chaque message est daté dans le journal, exportable en texte', () => {
    const m = homed();
    m.runBlock('G7');
    const errors = m.state.log.filter((l) => l.kind === 'error');
    expect(errors.length).toBeGreaterThan(0);
    expect(m.logText()).toContain('502');
  });
});
