/**
 * Écran de la commande, d'après la description des fenêtres au chapitre 1 (p. 1-1 et 1-2)
 * et du menu principal au chapitre 3 (p. 3-1 à 3-4) du manuel opérateur.
 * Les textes affichés restent en anglais, comme sur la vraie machine ;
 * les aides du simulateur sont en français et repérées par « i ».
 */
import type { Machine } from '../machine/machine';
import { MM_PER_IN } from '../machine/settings';
import { useMachine } from './useMachine';
import * as S from '../machine/screens';
import { MdiView, PartZeroView, ToolLibraryView } from './SetupScreens';

interface FKey {
  label: string;
  action: () => void;
}

/** Message pour un menu qui arrive dans une phase ultérieure du plan. */
function later(m: Machine, name: string, phase: string, page: string) {
  return () => m.msg(`${name} : arrive en ${phase} du simulateur. [manuel ${page}]`, 'help');
}

/** Touches de fonction F1 à F10 selon l'écran affiché. */
export function functionKeys(m: Machine): (FKey | null)[] {
  const s = m.state;
  if (s.screen === 'setup') {
    // Menu Setup, manuel p. 3-1.
    return [
      { label: 'Part', action: () => S.openPartZero(m) },
      { label: 'Tool', action: () => S.openToolLibrary(m, 'geometry', 'setup') },
      { label: 'Config', action: () => m.msg('F3 Config : les réglages du simulateur sont dans le bouton « Réglages » en haut. [manuel chap. 14]', 'help') },
      { label: 'Feed', action: later(m, 'F4 Feed', 'phase 3', 'chap. 6') },
      null, null, null, null, null, null,
    ];
  }
  if (s.screen === 'tools' && s.lib) return toolKeys(m);
  if (s.screen === 'partZero') {
    // Menu Part Zero, manuel p. 5-2.
    if (s.pz.table) return [null, null, null, null, null, null, null, null, null, null];
    return [
      null, null, null, null, null,
      { label: 'Prev WCS', action: () => m.selectWcs(s.activeWcs - 1) },
      { label: 'Next WCS', action: () => m.selectWcs(s.activeWcs + 1) },
      { label: s.pz.axis === 'Z' ? 'Set X' : 'Set Z', action: () => S.pzToggleAxis(m) },
      { label: 'WCS', action: () => S.pzToggleTable(m) },
      { label: 'Set', action: () => S.pzSet(m) },
    ];
  }
  if (s.screen === 'mdi') return [null, null, null, null, null, null, null, null, null, null];
  if (s.screen === 'shutdown') {
    return [
      { label: 'Park', action: () => { m.setScreen('main'); m.toolCheck(); } },
      { label: 'Power off', action: () => m.powerOff() },
      null, null, null, null, null, null,
      { label: 'Exit', action: () => m.powerOff() },
      null,
    ];
  }
  // Écran principal, manuel p. 3-1 à 3-4.
  return [
    { label: 'Setup', action: () => m.setScreen('setup') },
    { label: 'Load Job', action: later(m, 'F2 Load Job', 'phase 3', 'p. 3-2') },
    { label: 'MDI', action: () => S.openMdi(m) },
    { label: 'Run', action: later(m, 'F4 Run', 'phase 3', 'p. 3-3 et chap. 6') },
    { label: 'CAM', action: later(m, 'F5 CAM (Intercon)', 'phase 5', 'p. 3-3 et chap. 8') },
    { label: 'Edit', action: later(m, 'F6 Edit', 'phase 3', 'p. 3-3') },
    { label: 'Utility', action: later(m, 'F7 Utility', 'une phase après le MVP', 'chap. 7') },
    { label: 'Graph', action: later(m, 'F8 Graph', 'phase 3', 'p. 3-4') },
    { label: 'Tool Wear', action: () => S.openToolLibrary(m, 'wear', 'main') },
    { label: 'Shutdown', action: () => m.setScreen('shutdown') },
  ];
}

/** Touches de la table d'outils (p. 4-2 et 4-3) et de l'écran d'usure (p. 4-4 et 4-5). */
function toolKeys(m: Machine): (FKey | null)[] {
  const lib = m.state.lib!;
  const steps = S.nudgeSteps(m);
  const nudge = steps.map((v) => ({ label: (v > 0 ? '+' : '−') + String(Math.abs(v)).replace(/^0/, ''), action: () => S.libNudge(m, v) }));
  if (lib.mode === 'wear') {
    return [
      { label: 'Clear All', action: () => S.wearClearAll(m) },
      { label: 'Tool Offset', action: () => S.switchLibMode(m) },
      { label: 'ATC', action: () => S.libAtc(m) },
      { label: 'Abs/Inc', action: () => S.libToggleAbsInc(m) },
      ...nudge,
      null,
      { label: 'Save', action: () => S.libSave(m) },
    ];
  }
  if (lib.sub === 'measure') {
    return [
      null, null, null, null,
      { label: 'Measure X', action: () => S.libMeasure(m, 'X') },
      { label: 'Measure Z', action: () => S.libMeasure(m, 'Z') },
      null, null, null, null,
    ];
  }
  if (lib.sub === 'xdiam') {
    return [null, null, null, null, null, null, null, null, null, { label: 'Accept', action: () => S.setXDiam(m) }];
  }
  return [
    { label: lib.col === 'z' ? 'Z Ref' : 'X Diam', action: () => S.libF1(m) },
    { label: 'Measure', action: () => m.update({ lib: { ...lib, sub: 'measure' } }) },
    { label: 'ATC', action: () => S.libAtc(m) },
    { label: 'Abs/Inc', action: () => S.libToggleAbsInc(m) },
    ...nudge,
    { label: 'Tool Wear', action: () => S.switchLibMode(m) },
    { label: 'Save', action: () => S.libSave(m) },
  ];
}

export function pressFunctionKey(m: Machine, n: number) {
  if (m.state.screen === 'off') return;
  functionKeys(m)[n - 1]?.action();
}

function fmt(mm: number, units: 'mm' | 'in') {
  const v = units === 'mm' ? mm : mm / MM_PER_IN;
  const s = Math.abs(v).toFixed(units === 'mm' ? 3 : 4);
  return (v < -1e-9 && Number(s) !== 0 ? '-' : '+') + s;
}

export function Screen({ m }: { m: Machine }) {
  const s = useMachine(m);
  const units = m.settings.units;

  if (s.screen === 'off') {
    return (
      <div className="screen off">
        <p>Commande éteinte.</p>
        <button type="button" className="power-btn" onClick={() => m.powerOn()}>
          Remettre sous tension
        </button>
      </div>
    );
  }

  const dro = m.droPos();
  const dtg = m.distanceToGo();
  const fkeys = functionKeys(m);
  const posTitle = !s.homed ? 'Position (not homed)' : s.droMachine ? 'Machine Position' : 'Current Position';
  const rpm = Math.round(s.spindle.actualRpm);
  const lastMsgs = s.messages.slice(-6);

  return (
    <div
      className={`screen${s.screen === 'tools' || s.screen === 'partZero' || s.screen === 'mdi' ? ' compact' : ''}`}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="scr-top">
        <div className="dro">
          <div className="dro-title">
            {posTitle} ( {units === 'mm' ? 'MM' : 'Inches'} ){s.droMachine && s.homed ? '' : s.homed ? `  WCS #${s.activeWcs + 1} G${54 + s.activeWcs}` : ''}
          </div>
          {(['X', 'Z'] as const).map((ax) => (
            <div className="dro-row" key={ax}>
              <span className="dro-axis">
                {ax}
                {ax === 'X' && <span className="dia" title="X en diamètre (manuel p. 1-1)">⌀</span>}
              </span>
              <span className="dro-val">{fmt(ax === 'X' ? dro.x : dro.z, units)}</span>
            </div>
          ))}
          {s.showDtg && (
            <div className="dtg">
              <div className="dro-title small">Distance to go</div>
              <div>X {fmt(dtg.x, units)}</div>
              <div>Z {fmt(dtg.z, units)}</div>
            </div>
          )}
        </div>
        <div className="status">
          <div>Job Name : <span className="v">{s.screen === 'mdi' ? 'MDI' : '(none)'}</span></div>
          <div>
            Tool : <span className="v">{m.toolLabel()}</span>{' '}
            <span className="dim">{m.activeTool()?.description ?? '(empty)'}</span>
          </div>
          <div>Feedrate : <span className="v">{s.feedOverride}%</span></div>
          <div>
            Spindle : <span className="v">{rpm}</span> <span className="v">{s.spindle.auto ? 'A' : 'M'}</span>{' '}
            <span className="dim">{s.spindle.dir.toUpperCase()} · Range {s.spindle.range}</span>
          </div>
          <div>Feed Hold : <span className={s.feedHold ? 'v alert' : 'v'}>{s.feedHold ? 'On' : 'Off'}</span></div>
          <div className="dim" title="Codes modaux actifs (manuel p. 11-1)">
            G{s.modal.motion} {s.modal.units === 'in' ? 'G20' : 'G21'} G{54 + s.activeWcs} {s.modal.css ? 'G96' : 'G97'}{' '}
            {s.modal.perRev ? 'G99' : 'G98'} S{s.spindle.commandedS} F{s.modal.f}
          </div>
          <div className="dim">
            Jog : {s.jog.incremental ? 'Incr' : 'Cont'} x{s.jog.mult} {s.jog.fast ? 'Fast' : 'Slow'}
            {s.jog.mpg ? ' MPG' : ''}
            {s.jog.keyboardPanel ? ' KB' : ''}
            {s.singleBlock ? ' | Block' : ''}
          </div>
          {s.estop && <div className="v alert blink">EMERGENCY STOP</div>}
        </div>
      </div>

      <div className="messages" aria-live="polite">
        {lastMsgs.map((msg) => (
          <div key={msg.id} className={`msg ${msg.kind}`}>
            {msg.kind === 'help' ? <span className="i">i</span> : null}
            {msg.text}
          </div>
        ))}
        <div className="prompt">{s.prompt}</div>
      </div>

      <div className="user-window">
        {s.popup && (
          <div className="popup" onClick={() => m.clearPopup()}>
            {s.popup}
            <div className="dim">(ESC ou toucher pour fermer)</div>
          </div>
        )}
        {!s.popup && s.screen === 'home' && (
          <div className="home-box">
            <div className="hb-title">Machine Home</div>
            <div>Press CYCLE START to home machine.</div>
            <div className="dim">
              i X puis Z partent vers leur limite + (fichier cnct.hom). ESC pour passer. [manuel p. 1-4]
            </div>
          </div>
        )}
        {!s.popup && s.screen === 'setup' && <div className="menu-title">Setup</div>}
        {!s.popup && s.screen === 'shutdown' && (
          <div className="menu-title">
            Shutdown
            <div className="dim">F1 Park : retour en position de parcage. F2 Power off : éteint la commande. [manuel p. 3-4]</div>
          </div>
        )}
        {!s.popup && s.screen === 'tools' && <ToolLibraryView m={m} />}
        {!s.popup && s.screen === 'partZero' && <PartZeroView m={m} />}
        {!s.popup && s.screen === 'mdi' && <MdiView m={m} />}
        {!s.popup && (s.screen === 'main' || s.screen === 'mdi') && s.jog.keyboardPanel && (
          <div className="kb-panel">
            <div className="hb-title">Keyboard jog panel (Alt+J)</div>
            <div>↑ X+ &nbsp; ↓ X− &nbsp; ← Z− &nbsp; → Z+ &nbsp; Ins/Suppr : incrément</div>
            <div className="dim">[manuel p. 2-5 à 2-7]</div>
          </div>
        )}
      </div>

      <div className="fbar">
        {fkeys.map((k, i) => (
          <button
            key={i}
            type="button"
            className={`fkey${k ? '' : ' empty'}`}
            disabled={!k}
            onClick={() => k?.action()}
          >
            <span className="fl">{k?.label ?? ''}</span>
            <span className="fn">F{i + 1}</span>
          </button>
        ))}
        <button type="button" className="fkey esc" onClick={() => m.escape()}>
          <span className="fl">Back</span>
          <span className="fn">ESC</span>
        </button>
      </div>
    </div>
  );
}
