import { describe, expect, it } from 'vitest';
import { Machine } from './machine';
import { DEFAULT_SETTINGS, jogIncrementMm } from './settings';

/** Fait avancer la simulation par pas de 10 ms. */
function run(m: Machine, seconds: number) {
  for (let t = 0; t < seconds; t += 0.01) m.tick(0.01);
}

function homed(): Machine {
  const m = new Machine(DEFAULT_SETTINGS);
  m.cycleStart();
  run(m, 30);
  return m;
}

describe('prise d\'origine (manuel p. 1-4)', () => {
  it('démarre sur l\'écran de prise d\'origine, non référencée', () => {
    const m = new Machine();
    expect(m.state.screen).toBe('home');
    expect(m.state.homed).toBe(false);
  });

  it('CYCLE START référence X puis Z sur leur limite +', () => {
    const m = new Machine();
    m.cycleStart();
    run(m, 1);
    // X bouge d'abord, Z attend
    expect(m.state.pos.z).toBeCloseTo(m.state.powerOnPos.z);
    run(m, 30);
    expect(m.state.homed).toBe(true);
    expect(m.state.pos).toEqual({ x: DEFAULT_SETTINGS.xMaxDia, z: DEFAULT_SETTINGS.zMax });
    m.toggleDroMachine();
    expect(m.droPos()).toEqual({ x: 0, z: 0 });
  });

  it('CYCLE CANCEL interrompt la prise d\'origine', () => {
    const m = new Machine();
    m.cycleStart();
    run(m, 0.5);
    m.cycleCancel();
    run(m, 30);
    expect(m.state.homed).toBe(false);
  });
});

describe('jog (manuel p. 2-1 et 2-2)', () => {
  it('jog incrémental x100 en mm = 0,1 mm', () => {
    const m = homed();
    m.toggleIncr();
    m.setMult(100);
    const z0 = m.state.pos.z;
    m.jogPress('Z', -1);
    run(m, 1);
    expect(m.state.pos.z).toBeCloseTo(z0 - 0.1, 6);
  });

  it('incréments en pouces : x1 = 0,0001"', () => {
    expect(jogIncrementMm('in', 1)).toBeCloseTo(0.00254, 8);
  });

  it('jog continu tant que la touche est maintenue, en lent', () => {
    const m = homed();
    const z0 = m.state.pos.z;
    m.jogPress('Z', -1);
    run(m, 1);
    m.jogRelease('Z', -1);
    run(m, 1);
    // 300 mm/min = 5 mm/s pendant 1 s
    expect(z0 - m.state.pos.z).toBeCloseTo(5, 0);
  });

  it('le jog s\'arrête sur la limite de course', () => {
    const m = homed();
    m.jogPress('X', 1);
    run(m, 1);
    expect(m.state.pos.x).toBe(DEFAULT_SETTINGS.xMaxDia);
    expect(m.state.held).toBeNull();
  });

  it('MPG : un cran = un incrément sur l\'axe choisi', () => {
    const m = homed();
    m.toggleMpg();
    m.setMpgAxis('X');
    m.setMult(10);
    const x0 = m.state.pos.x;
    m.mpgClick(-1);
    m.mpgClick(-1);
    run(m, 1);
    expect(m.state.pos.x).toBeCloseTo(x0 - 0.02, 6);
  });

  it('aucun jog sous arrêt d\'urgence', () => {
    const m = homed();
    m.emergencyStop();
    const z0 = m.state.pos.z;
    m.jogPress('Z', -1);
    run(m, 1);
    expect(m.state.pos.z).toBe(z0);
  });
});

describe('broche (manuel p. 2-3 et 2-4)', () => {
  it('en manuel, 100 % = moitié du maxi de la gamme, ±5 % du maxi', () => {
    const m = homed();
    m.spindleAutoMan();
    m.setRange('M');
    expect(m.spindleTarget()).toBe(550);
    m.spindlePlus();
    expect(m.spindleTarget()).toBe(605);
    expect(m.spindleLeds().plus).toBe(true);
    m.spindle100();
    expect(m.spindleLeds().hundred).toBe(true);
  });

  it('la vitesse reste dans la gamme (L : 25-380)', () => {
    const m = homed();
    m.spindleAutoMan();
    m.setRange('L');
    for (let i = 0; i < 20; i++) m.spindleMinus();
    expect(m.spindleTarget()).toBe(25);
  });

  it('marche / arrêt manuel et rampe de vitesse', () => {
    const m = homed();
    m.spindleAutoMan();
    m.spindleStart();
    run(m, 2);
    expect(m.state.spindle.actualRpm).toBe(550);
    m.spindleStop();
    run(m, 2);
    expect(m.state.spindle.actualRpm).toBe(0);
  });

  it('en AUTO, la touche I ne lance pas la broche', () => {
    const m = homed();
    m.spindleStart();
    expect(m.state.spindle.running).toBe(false);
  });
});

describe('arrosage (manuel p. 2-4)', () => {
  it('flood inactif en auto, actif en manuel, coupé au retour', () => {
    const m = homed();
    m.coolantFlood();
    expect(m.state.coolant.flood).toBe(false);
    m.coolantAutoMan();
    m.coolantFlood();
    expect(m.state.coolant.flood).toBe(true);
    m.coolantAutoMan();
    m.coolantAutoMan();
    expect(m.state.coolant.flood).toBe(false);
  });
});

describe('TOOL CHECK et FEED HOLD (manuel p. 2-2 et 2-3)', () => {
  it('TOOL CHECK ramène au point G28, et FEED HOLD met en pause', () => {
    const m = homed();
    m.toggleIncr();
    m.setMult(100);
    for (let i = 0; i < 5; i++) m.jogPress('Z', -1);
    run(m, 1);
    m.toolCheck();
    m.feedHoldPress();
    const z = m.state.pos.z;
    run(m, 1);
    expect(m.state.pos.z).toBe(z);
    m.cycleStart(); // lève le feed hold
    run(m, 5);
    expect(m.state.pos.z).toBe(DEFAULT_SETTINGS.zMax);
  });
});

describe('sécurités pédagogiques', () => {
  it('outil contre la pièce broche arrêtée : arrêt et message', () => {
    const m = homed();
    m.toggleIncr();
    // amène l'outil au-dessus du brut puis descend en X
    m.setMult(100);
    m.state = { ...m.state, pos: { x: 60, z: 50 } };
    m.state.jog.incremental = false;
    m.jogPress('X', -1);
    run(m, 5);
    expect(m.state.crash).toBe(true);
    expect(m.state.pos.x).toBeGreaterThan(DEFAULT_SETTINGS.stockDia - 1);
  });
});
