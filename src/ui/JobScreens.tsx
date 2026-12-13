/**
 * Fenêtres des écrans de programme (phase 3), affichées dans la zone utilisateur de l'écran :
 * F2 Load Job (manuel p. 3-2), F6 Edit (p. 3-3), F8 Graph (p. 3-4 et 3-5), F4 Run (chap. 6)
 * et l'affichage du G-code pendant l'exécution (chap. 6, « Active Job Run Screen with G-code Display »).
 * Les textes de la commande restent en anglais ; les aides du simulateur sont en français.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Machine } from '../machine/machine';
import { lineErrorText } from '../machine/machine';
import * as J from '../machine/jobScreens';
import { GRAPH_COLORS, type PathSeg } from '../gcode/dryrun';
import { useMachine } from './useMachine';

// ===================== F2 Load Job =====================

export function LoadJobView({ m }: { m: Machine }) {
  const s = useMachine(m);
  const list = J.programs(m);
  const fileInput = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // F2 USB/LAN ouvre le sélecteur de fichiers de l'appareil.
  useEffect(() => {
    m.onImportRequest = () => fileInput.current?.click();
    return () => {
      m.onImportRequest = undefined;
    };
  }, [m]);
  useEffect(() => {
    listRef.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
  }, [s.load.selected]);

  // Flèches, Page, Début, Fin et Entrée, comme dans la liste du manuel (p. 3-2).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const moves: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, PageUp: -10, PageDown: 10, Home: -1e6, End: 1e6 };
      if (moves[e.key] !== undefined) {
        J.loadMove(m, moves[e.key]);
        e.preventDefault();
      } else if (e.key === 'Enter') {
        J.loadAccept(m);
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [m]);

  const sel = list.find((p) => p.name === s.load.selected);
  return (
    <div className="setup-win load">
      <div className="hb-title">F2 – Load Job</div>
      <div className="small">Job Name: c:\cnct\ncfiles\{sel?.name ?? ''}</div>
      <div className="dim small">Use arrow keys to select file to load and press F10 to Accept.</div>
      <div className="file-list" ref={listRef} role="listbox" aria-label="Programmes">
        {list.map((p) => (
          <div
            key={p.name}
            role="option"
            aria-selected={p.name === s.load.selected}
            className={`file${p.name === s.load.selected ? ' sel' : ''}${p.name === s.job.name ? ' loaded' : ''}`}
            onClick={() => J.loadSelect(m, p.name)}
            onDoubleClick={() => J.loadAccept(m)}
          >
            <span>{p.name}</span>
            <span className="dim">{p.example ? 'exemple' : new Date(p.modified).toLocaleDateString('fr-FR')}</span>
          </div>
        ))}
      </div>
      <div className="dim small">
        i Toucher un fichier puis F10 Accept (ou double-toucher). F1 New, F3 Export et F4 Delete sont des ajouts du simulateur ;
        F2 importe un fichier .cnc de l'appareil. Tri : {s.load.sort === 'alpha' ? 'alphabétique' : 'par date'} (F5). [manuel p. 3-2]
      </div>
      <input
        ref={fileInput}
        type="file"
        accept=".cnc,.nc,.txt,.tap,.gcode,text/plain"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) J.importProgram(m, f.name, await f.text());
          e.target.value = '';
        }}
      />
    </div>
  );
}

// ===================== F6 Edit =====================

export function EditorView({ m }: { m: Machine }) {
  const s = useMachine(m);
  const ed = s.edit;
  const area = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const lineCount = ed ? ed.text.split('\n').length : 0;

  // Erreur trouvée par F1 Check : on place le curseur sur la ligne fautive.
  useEffect(() => {
    if (!ed?.error || !area.current) return;
    const lines = ed.text.split('\n');
    const start = lines.slice(0, ed.error.line).reduce((n, l) => n + l.length + 1, 0);
    area.current.focus();
    area.current.setSelectionRange(start, start + (lines[ed.error.line]?.length ?? 0));
  }, [ed?.error]);

  if (!ed) return null;
  return (
    <div className="setup-win editor">
      <div className="ed-head">
        <span className="hb-title">F6 – Edit</span>
        <label className="small">
          File{' '}
          <input value={ed.name} onChange={(e) => J.editSetName(m, e.target.value)} spellCheck={false} aria-label="Nom du fichier" />
        </label>
        <span className={ed.dirty ? 'alert small' : 'dim small'}>{ed.dirty ? 'modifié (F10 Save)' : 'enregistré'}</span>
      </div>
      <div className="ed-body">
        <div className="ed-gutter" ref={gutter} aria-hidden="true">
          {Array.from({ length: lineCount }, (_, i) => (
            <div key={i} className={ed.error?.line === i ? 'err' : ''}>
              {i + 1}
            </div>
          ))}
        </div>
        <textarea
          ref={area}
          value={ed.text}
          spellCheck={false}
          autoCapitalize="characters"
          autoCorrect="off"
          wrap="off"
          aria-label="Programme G-code"
          onChange={(e) => J.editSetText(m, e.target.value)}
          onScroll={(e) => {
            if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop;
          }}
        />
      </div>
      <div className="dim small">
        {ed.error ? <span className="alert">{ed.error.text} · </span> : null}
        i F1 Check vérifie le programme · F8 Graph le trace · F10 Save l'enregistre · ESC revient. N'éditez pas un programme en
        cours d'exécution. [manuel p. 3-3]
      </div>
    </div>
  );
}

// ===================== F8 Graph =====================

/** Vue du graphique : Z horizontal (Z+ à droite), rayon vertical, sens de X+ selon le réglage. */
export function GraphView({ m }: { m: Machine }) {
  const s = useMachine(m);
  const g = s.graph;
  // La marche à blanc ne dépend que du programme et des réglages : on la garde tant qu'ils ne changent pas.
  const result = useMemo(() => J.graphRun(m), [m, g?.lines, s.library, s.wcs, s.activeWcs]); // eslint-disable-line react-hooks/exhaustive-deps
  const segs = result?.segs ?? [];
  const [shown, setShown] = useState(0);
  const drag = useRef<{ x: number; y: number; c: { z: number; r: number } } | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  // Tracé progressif : sa vitesse suit le bouton FEEDRATE OVERRIDE ; à 0 % il s'arrête (manuel p. 3-5, « Note »).
  useEffect(() => {
    setShown(0);
    let raf = 0;
    let last = performance.now();
    let done = 0;
    const step = (t: number) => {
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      done = Math.min(segs.length, done + (dt * Math.max(40, segs.length / 3) * m.state.feedOverride) / 100);
      setShown(done);
      if (done < segs.length) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [segs, g?.redraw, m]);

  if (!g || !result) return null;
  const st = m.settings;
  const flip = st.xPlusDown ? 1 : -1; // vertical écran = flip × rayon
  const stockR = st.stockDia / 2;

  // Cadre « tout voir » : brut + trajets de travail, avec une marge. Les rapides vers la position
  // de référence G28, très loin de la pièce, sortent du cadre (on les voit en dézoomant).
  let zMin = -10;
  let zMax = st.stockStickout + 10;
  let rMin = -5;
  let rMax = stockR + 10;
  for (const sg of segs.filter((x) => !x.rapid)) {
    for (const p of [sg.from, sg.to]) {
      zMin = Math.min(zMin, p.z);
      zMax = Math.max(zMax, p.z);
      rMin = Math.min(rMin, p.x / 2);
      rMax = Math.max(rMax, p.x / 2);
    }
  }
  const W = 1000;
  const H = 460;
  const baseScale = Math.min(W / (zMax - zMin), H / (rMax - rMin)) * 0.92;
  const scale = baseScale * g.zoom;
  const c = g.center ?? { z: (zMin + zMax) / 2, r: (rMin + rMax) / 2 };
  const X = (z: number) => W / 2 + (z - c.z) * scale;
  const Y = (r: number) => H / 2 + flip * (r - c.r) * scale;

  const path = (list: PathSeg[]) => list.map((sg) => `M${X(sg.from.z).toFixed(1)} ${Y(sg.from.x / 2).toFixed(1)}L${X(sg.to.z).toFixed(1)} ${Y(sg.to.x / 2).toFixed(1)}`).join('');
  const visible = segs.slice(0, Math.floor(shown));
  const skipped = visible.filter((sg) => sg.line < g.startLine);
  const kept = visible.filter((sg) => sg.line >= g.startLine);
  const lastSeg = visible[visible.length - 1];
  const wcs = s.wcs[s.activeWcs];

  // Glisser pour déplacer la vue (équivalent tactile de F6 Pan).
  const onDown = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, c };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const box = svg.current?.getBoundingClientRect();
    if (!d || !box) return;
    const k = W / box.width / scale;
    J.graphPan(m, { z: d.c.z - (e.clientX - d.x) * k, r: d.c.r - (flip * (e.clientY - d.y) * k) });
  };

  return (
    <div className="setup-win graph">
      <div className="ed-head">
        <span className="hb-title">F8 – Graph</span>
        <span className="small">{g.name}</span>
        <span className="dim small">
          {segs.length} traits · <span className="g-rapid">- - rapide G0</span> · <span className="g-feed">— travail G1/G2/G3</span>
          {g.startLine > 0 ? ` · pointillés gris : lignes sautées avant la ligne ${g.startLine + 1}` : ''}
        </span>
      </div>
      <svg
        ref={svg}
        className="graph-svg"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={() => (drag.current = null)}
        onWheel={(e) => J.graphZoom(m, e.deltaY < 0 ? 1.25 : 0.8)}
        role="img"
        aria-label="Trajectoire de l'outil"
      >
        {/* Mandrin et brut, pour situer la trajectoire. */}
        <rect x={X(-st.chuckLength)} y={Math.min(Y(st.chuckDia / 2), Y(-st.chuckDia / 2))} width={st.chuckLength * scale} height={st.chuckDia * scale} className="g-chuck" />
        <rect x={X(0)} y={Math.min(Y(stockR), Y(-stockR))} width={st.stockStickout * scale} height={st.stockDia * scale} className="g-stock" />
        <line x1={0} x2={W} y1={Y(0)} y2={Y(0)} className="g-axis" />
        {/* Origine pièce active (repère G54…). */}
        <g className="g-zero">
          <line x1={X(wcs.z) - 8} x2={X(wcs.z) + 8} y1={Y(wcs.x / 2)} y2={Y(wcs.x / 2)} />
          <line x1={X(wcs.z)} x2={X(wcs.z)} y1={Y(wcs.x / 2) - 8} y2={Y(wcs.x / 2) + 8} />
        </g>
        <path d={path(skipped)} className="g-skipped" />
        <path d={path(kept.filter((x) => x.rapid))} className="g-rapid" />
        <path d={path(kept.filter((x) => !x.rapid && x.color === undefined))} className="g-feed" />
        {/* Avances recolorées par M1000-M1015 (p. 12-16) : un tracé par couleur utilisée. */}
        {[...new Set(kept.filter((x) => !x.rapid && x.color !== undefined).map((x) => x.color!))].map((c) => (
          <path key={c} d={path(kept.filter((x) => !x.rapid && x.color === c))} className="g-feed" style={{ stroke: GRAPH_COLORS[c] }} />
        ))}
        {lastSeg && <circle cx={X(lastSeg.to.z)} cy={Y(lastSeg.to.x / 2)} r={5} className="g-tool" />}
        <text x={8} y={H - 10} className="g-label">Z+ →</text>
        <text x={8} y={st.xPlusDown ? H - 30 : 20} className="g-label">X+ {st.xPlusDown ? '↓' : '↑'}</text>
      </svg>
      <div className="dim small">
        {result.error ? <span className="alert">{lineErrorText(result.error)} · </span> : null}
        i Le tracé suit la pointe réelle de chaque outil : un correcteur faux se voit ici. Vitesse du tracé = bouton FEEDRATE
        OVERRIDE (0 % = pause). Glisser pour déplacer, molette ou F7/F8 pour zoomer. [manuel p. 3-4 et 3-5]
      </div>
    </div>
  );
}

// ===================== F4 Run =====================

export function RunView({ m }: { m: Machine }) {
  const s = useMachine(m);
  const j = s.job;
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (j.sub === 'search' && window.matchMedia('(pointer: fine)').matches) input.current?.focus();
  }, [j.sub]);
  const onOff = (v: boolean) => (v ? 'On' : 'Off');
  return (
    <div className="setup-win run">
      <div className="hb-title">
        {j.sub === 'resume' ? 'Resume Job' : j.sub === 'search' ? 'Search and Run' : 'Run Menu'} · {j.name ?? '(no job)'}
      </div>
      <div className="run-state small">
        <span>Block mode : {s.singleBlock ? 'Single' : 'Auto'}</span>
        <span>/Skips : {onOff(j.skips)}</span>
        <span>Optional stops : {onOff(j.optionalStops)}</span>
        <span>Rapid override : {onOff(j.rapidOverride)}</span>
        {j.sub === 'search' && <span>Do last tool change : {j.doLastToolChange ? 'YES' : 'NO'}</span>}
      </div>
      {j.sub === 'resume' && (
        <div>
          Resume at line {(j.resumeLine ?? 0) + 1} : <code>{j.lines[j.resumeLine ?? 0]}</code>
          <div className="dim small">
            i Placez l'outil hors de la matière si besoin, puis CYCLE START. Le simulateur remet l'outil, la vitesse, la broche et
            l'arrosage demandés avant cette ligne. [manuel chap. 6, « Resuming a Canceled Job »]
          </div>
        </div>
      )}
      {j.sub === 'search' && (
        <div>
          <label className="entry">
            Search line?{' '}
            <input
              ref={input}
              value={j.searchInput}
              onChange={(e) => J.runSetSearch(m, e.target.value)}
              placeholder="25, N150 ou T3"
              autoCapitalize="characters"
              spellCheck={false}
              aria-label="Ligne, bloc ou outil"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  m.msg('Press CYCLE START pour lancer le programme à cette ligne. [manuel chap. 6, « F2 - Search »]', 'help');
                }
              }}
            />
          </label>
          <div className="dim small">
            i Un numéro = ligne du fichier (la première est 1) ; N150 = bloc N150 ; T3 = premier appel de l'outil 3. F1 : refaire ou
            non le dernier changement d'outil. Puis CYCLE START. [manuel chap. 6, « F2 - Search »]
          </div>
        </div>
      )}
      {!j.sub && (
        <div className="dim small">
          i F1 reprend un job interrompu, F2 démarre à une ligne choisie. Les étiquettes F4, F6 et F9 indiquent l'état obtenu en
          appuyant. Bloc à bloc : F5 ou la touche SINGLE BLOCK du pupitre. [manuel chap. 6, « Run menu »]
        </div>
      )}
    </div>
  );
}

// ===================== Programme chargé (écran principal) =====================

/** Lignes du programme autour de la ligne en cours, la ligne active en surbrillance (chap. 6). */
export function JobLinesView({ m }: { m: Machine }) {
  const s = useMachine(m);
  const j = s.job;
  if (!j.name) return null;
  const cur = j.current >= 0 ? j.current : j.status === 'idle' && j.resumeLine !== null ? j.resumeLine : 0;
  const from = Math.max(0, Math.min(cur - 2, j.lines.length - 7));
  const shown = j.lines.slice(from, from + 7);
  const state =
    j.status === 'running'
      ? j.blockWait
        ? 'Single block — waiting'
        : s.programStop
          ? 'Stopped (M00/M01)'
          : s.feedHold
            ? 'Feed hold'
            : 'Running'
      : j.status === 'armed'
        ? 'Ready — press CYCLE START'
        : 'Stopped';
  return (
    <div className="job-lines">
      <div className="small">
        <b>{j.name}</b> · {j.lines.length} lines · <span className={j.status === 'running' ? 'v' : 'dim'}>{state}</span>
        {j.resumeLine !== null && j.status === 'idle' ? <span className="dim"> · interrompu ligne {j.resumeLine + 1} (F4 Run ► F1 Resume)</span> : null}
      </div>
      <div className="gcode">
        {shown.map((l, i) => (
          <div key={from + i} className={from + i === j.current ? 'cur' : j.error?.line === from + i ? 'err' : ''}>
            <span className="ln">{from + i + 1}</span>
            {l || ' '}
          </div>
        ))}
      </div>
    </div>
  );
}
