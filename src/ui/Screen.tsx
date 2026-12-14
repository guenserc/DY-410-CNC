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
import * as J from '../machine/jobScreens';
import { MdiView, PartZeroView, ToolLibraryView } from './SetupScreens';
import { EditorView, GraphView, JobLinesView, LoadJobView, RunView } from './JobScreens';
import { exportLog, LogsView, OperatorDialogView, PowerFeedView, RtgView, UtilityView } from './Phase5Screens';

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
      // « F1-Setup ► F2-Tool Offset » (manuel p. 4-1 et 4-6 ; la p. 3-1 l'appelle « F2 – Tool »).
      { label: 'Tool Offset', action: () => S.openToolLibrary(m, 'geometry', 'setup') },
      { label: 'Config', action: () => m.msg('F3 Config : les réglages du simulateur sont dans le bouton « Réglages » en haut. [manuel chap. 14]', 'help') },
      { label: 'Feed', action: () => m.setScreen('powerFeed') },
      null, null, null, null, null, null,
    ];
  }
  if (s.screen === 'tools' && s.lib) return toolKeys(m);
  if (s.screen === 'powerFeed') {
    // Power Feed, manuel p. 6-5.
    return [
      { label: 'Abs', action: () => m.powerFeed(false) },
      { label: 'Inc', action: () => m.powerFeed(true) },
      { label: 'Free XZ', action: () => m.setMotorsFree(true) },
      { label: 'Power XZ', action: () => m.setMotorsFree(false) },
      null, null, null, null, null, null,
    ];
  }
  if (s.screen === 'utility') {
    // Menu Utility, manuel p. 3-3 et chap. 7. Seul F9 Logs est simulé.
    const notSim = (name: string, page: string) => () => m.msg(`${name} : agit sur l'ordinateur de la machine, non simulé. [manuel ${page}]`, 'help');
    return [
      null,
      { label: 'Restore Report', action: notSim('F2 Restore Report', 'p. 7-1') },
      { label: 'Backup Files', action: notSim('F3 Backup Files', 'p. 7-1') },
      { label: 'Restore Files', action: notSim('F4 Restore Files', 'p. 7-1') },
      { label: 'File Ops', action: () => m.msg('F5 File Ops : dans le simulateur, F2 Load Job sert à importer, exporter et supprimer les programmes. [manuel p. 7-2]', 'help') },
      { label: 'User Maint', action: notSim('F6 User Maint', 'p. 7-3') },
      { label: 'Create Report', action: notSim('F7 Create Report', 'p. 7-3') },
      { label: 'Options', action: notSim('F8 Options', 'p. 7-3') },
      { label: 'Logs', action: () => m.update({ screen: 'logs', logView: 'errors' }) },
      null,
    ];
  }
  if (s.screen === 'logs') {
    // Logs, manuel p. 7-3.
    return [
      { label: 'Errors', action: () => m.update({ logView: 'errors' }) },
      { label: 'Stats', action: () => m.update({ logView: 'stats' }) },
      { label: 'Export', action: () => exportLog(m) },
      null, null, null, null, null, null, null,
    ];
  }
  if (s.screen === 'partZero') {
    // Menu Part Zero, manuel p. 5-2.
    if (s.pz.table) {
      // Menu WCS Configuration (manuel p. 5-6 à 5-9).
      const editable = s.pz.table !== 'origins';
      return [
        { label: 'Return Pts', action: () => S.pzShowTable(m, 'returns') },
        { label: 'WCS Origins', action: () => S.pzShowTable(m, 'origins') },
        { label: 'Work Envel', action: () => S.pzShowTable(m, 'envelope') },
        null, null, null, null, null, null,
        editable ? { label: 'Save', action: () => S.pzSaveTable(m) } : null,
      ];
    }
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
  const job = jobKeys(m);
  if (job) return job;
  if (s.screen === 'shutdown') {
    return [
      { label: 'Park', action: () => { m.setScreen('main'); m.toolCheck(); } },
      { label: 'Power off', action: () => m.powerOff() },
      null, null, null, null, null, null,
      { label: 'Exit', action: () => m.powerOff() },
      null,
    ];
  }
  // Écran principal pendant un job : touches de l'écran d'exécution (manuel chap. 6, p. 6-1).
  if (m.jobRunning) {
    const j = s.job;
    // Run-Time Graphics affiché (manuel p. 6-2).
    if (j.rtg && j.rtgShown) {
      return [
        null, null, null, null, null, null,
        { label: 'Clear', action: () => m.rtg('clear') },
        { label: 'G-Code', action: () => m.rtg('show') },
        { label: j.rtgTrail ? 'Trail Off' : 'Trail On', action: () => m.rtg('trail') },
        null,
      ];
    }
    return [
      null, null, null,
      { label: j.skips ? 'Skips Off' : 'Skips On', action: () => J.runToggle(m, 'skips') },
      s.singleBlock ? { label: 'Auto', action: () => m.toggleSingleBlock() } : null,
      j.optionalStops ? { label: 'Stops off', action: () => J.runToggle(m, 'optionalStops') } : null,
      null,
      // F8 Graph : seulement si Run-Time Graphics est allumé (manuel p. 6-1).
      j.rtg ? { label: 'Graph', action: () => m.rtg('show') } : null,
      { label: j.rapidOverride ? 'Rapid Off' : 'Rapid On', action: () => J.runToggle(m, 'rapidOverride') },
      null,
    ];
  }
  // Écran principal, manuel p. 3-1 à 3-4.
  return [
    { label: 'Setup', action: () => m.setScreen('setup') },
    { label: 'Load Job', action: () => J.openLoad(m) },
    { label: 'MDI', action: () => S.openMdi(m) },
    { label: 'Run', action: () => J.openRun(m) },
    { label: 'CAM', action: later(m, 'F5 CAM (Intercon)', 'phase 5', 'p. 3-3 et chap. 8') },
    { label: 'Edit', action: () => J.openEditor(m, undefined, undefined, 'main') },
    { label: 'Utility', action: () => m.setScreen('utility') },
    { label: 'Graph', action: () => J.openGraph(m) },
    { label: 'Tool Wear', action: () => S.openToolLibrary(m, 'wear', 'main') },
    { label: 'Shutdown', action: () => m.setScreen('shutdown') },
  ];
}

/** Touches des écrans Load Job, Edit, Graph et Run (phase 3). null si l'écran n'en fait pas partie. */
function jobKeys(m: Machine): (FKey | null)[] | null {
  const s = m.state;
  const j = s.job;
  switch (s.screen) {
    case 'load':
      // Manuel p. 3-2. F1 New, F3 Export et F4 Delete : ajouts du simulateur (pas de gestionnaire de fichiers).
      return [
        { label: 'New', action: () => J.loadNew(m) },
        { label: 'USB/LAN', action: () => m.onImportRequest?.() },
        { label: 'Export', action: () => J.exportProgram(m) },
        { label: s.load.confirmDelete ? 'Confirm' : 'Delete', action: () => J.loadDelete(m) },
        { label: s.load.sort === 'alpha' ? 'Date' : 'Alpha', action: () => J.loadToggleSort(m) },
        { label: 'Edit', action: () => J.openEditor(m, undefined, undefined, 'load') },
        null,
        { label: 'Graph', action: () => J.openGraph(m) },
        null,
        { label: 'Accept', action: () => J.loadAccept(m) },
      ];
    case 'edit':
      return [
        { label: 'Check', action: () => J.editCheck(m) },
        null, null, null, null, null, null,
        { label: 'Graph', action: () => J.openGraph(m) },
        null,
        { label: 'Save', action: () => J.editSave(m) },
      ];
    case 'graph':
      // Manuel p. 3-4 et 3-5 (F3 Set Range non simulé ; F6 Pan = glisser au doigt ou à la souris).
      return [
        null, null, null,
        { label: 'Time Est.', action: () => J.graphTime(m) },
        { label: 'Redraw', action: () => J.graphRedraw(m) },
        null,
        { label: 'Zoom In', action: () => J.graphZoom(m, 1.5) },
        { label: 'Zoom Out', action: () => J.graphZoom(m, 1 / 1.5) },
        { label: 'Zoom All', action: () => J.graphZoom(m, 'all') },
        null,
      ];
    case 'run':
      // Manuel chap. 6, « Run menu » : les étiquettes indiquent l'état obtenu en appuyant.
      if (j.sub === 'search') {
        return [
          { label: j.doLastToolChange ? 'Tool Chg NO' : 'Tool Chg YES', action: () => J.runToggle(m, 'doLastToolChange') },
          null, null, null, null, null, null,
          { label: 'Graph', action: () => J.openGraph(m) },
          null, null,
        ];
      }
      if (j.sub === 'resume') return [null, null, null, null, null, null, null, { label: 'Graph', action: () => J.openGraph(m) }, null, null];
      return [
        { label: 'Resume Job', action: () => J.runResume(m) },
        { label: 'Search', action: () => J.runSearch(m) },
        null,
        { label: j.skips ? '/Skips Off' : '/Skips On', action: () => J.runToggle(m, 'skips') },
        { label: 'Block Mode', action: () => m.toggleSingleBlock() },
        { label: j.optionalStops ? 'Opt Stops Off' : 'Opt Stops On', action: () => J.runToggle(m, 'optionalStops') },
        null,
        { label: 'Graph', action: () => J.openGraph(m) },
        { label: j.rapidOverride ? 'Rapid Off' : 'Rapid On', action: () => J.runToggle(m, 'rapidOverride') },
        // F10 RTG On/Off (manuel p. 6-5) : l'étiquette donne l'état obtenu en appuyant.
        { label: j.rtg ? 'RTG Off' : 'RTG On', action: () => m.rtg('toggle') },
      ];
    default:
      return null;
  }
}

/** Touches de la table d'outils (p. 4-2 et 4-3) et de l'écran d'usure (p. 4-4 et 4-5). */
function toolKeys(m: Machine): (FKey | null)[] {
  const lib = m.state.lib!;
  const steps = S.nudgeSteps(m);
  // F5 à F8 n'apparaissent que sur les colonnes X Offset, Z Offset et Nose Radius (manuel p. 4-3).
  const nudgeOn = lib.mode === 'wear' || S.isNudgeCol(lib.col);
  const nudge = steps.map((v) => (nudgeOn ? { label: (v > 0 ? '+' : '−') + String(Math.abs(v)).replace(/^0/, ''), action: () => S.libNudge(m, v) } : null));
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
      { label: 'Measure Offset X', action: () => S.libMeasure(m, 'X') },
      { label: 'Measure Offset Z', action: () => S.libMeasure(m, 'Z') },
      null, null, null, null,
    ];
  }
  if (lib.sub === 'xdiam' || lib.sub === 'zref') {
    // « press F10 - Save to accept » (manuel p. 4-8, étape 4 ; p. 4-13, étape 3).
    return [null, null, null, null, null, null, null, null, null, { label: 'Save', action: () => S.libSave(m) }];
  }
  return [
    // F1 n'apparaît que dans les colonnes X Offset (X Diam) et Z Offset (Z Ref), manuel p. 4-2.
    lib.col === 'x' || lib.col === 'z' ? { label: lib.col === 'z' ? 'Z Ref' : 'X Diam', action: () => S.libF1(m) } : null,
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
      className={`screen${['tools', 'partZero', 'mdi', 'load', 'edit', 'graph', 'run', 'powerFeed', 'logs'].includes(s.screen) || s.dialog || (s.job.status === 'running' && s.job.rtg && s.job.rtgShown) ? ' compact' : ''}${s.screen === 'edit' || s.screen === 'graph' ? ' wide' : ''}`}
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
          <div>Job Name : <span className="v">{s.screen === 'mdi' ? 'MDI' : (s.job.name ?? '(none)')}</span></div>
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
        {s.dialog ? <OperatorDialogView m={m} /> : <UserWindow m={m} />}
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

/** Contenu de la fenêtre utilisateur selon l'écran (manuel p. 1-2, « User window »). */
function UserWindow({ m }: { m: Machine }) {
  const s = useMachine(m);
  // Run-Time Graphics : le graphique remplace les lignes pendant le job (manuel p. 6-2).
  const rtg = s.screen === 'main' && s.job.status === 'running' && s.job.rtg && s.job.rtgShown;
  return (
    <>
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
      {!s.popup && s.screen === 'load' && <LoadJobView m={m} />}
      {!s.popup && s.screen === 'edit' && <EditorView m={m} />}
      {!s.popup && s.screen === 'graph' && <GraphView m={m} />}
      {!s.popup && s.screen === 'run' && <RunView m={m} />}
      {!s.popup && (s.screen === 'main' || s.screen === 'run') && !s.jog.keyboardPanel && (rtg ? <RtgView m={m} /> : <JobLinesView m={m} />)}
      {!s.popup && s.screen === 'powerFeed' && <PowerFeedView m={m} />}
      {!s.popup && s.screen === 'utility' && <UtilityView />}
      {!s.popup && s.screen === 'logs' && <LogsView m={m} />}
      {!s.popup && (s.screen === 'main' || s.screen === 'mdi') && s.jog.keyboardPanel && (
        <div className="kb-panel">
          <div className="hb-title">Keyboard jog panel (Alt+J)</div>
          <div>↑ X+ &nbsp; ↓ X− &nbsp; ← Z− &nbsp; → Z+ &nbsp; Ins/Suppr : incrément</div>
          <div className="dim">[manuel p. 2-5 à 2-7]</div>
        </div>
      )}
    </>
  );
}
