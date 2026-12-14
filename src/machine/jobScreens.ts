/**
 * Logique des écrans de programme (sans affichage), phase 3 :
 *  - F2 Load Job : liste des fichiers, F10 Accept (manuel p. 3-2) ;
 *  - F6 Edit : éditeur de texte du programme (manuel p. 3-3) ;
 *  - F8 Graph : tracé de la trajectoire, zoom, estimation de durée (manuel p. 3-4 et 3-5) ;
 *  - F4 Run : reprise, recherche et options d'exécution (manuel chap. 6, « Run menu »).
 * Chaque fonction agit sur la machine via `m.update()`.
 */
import type { Machine, Screen } from './machine';
import { splitLines } from './machine';
import { deleteProgram, EXAMPLES, findProgram, freeName, listPrograms, normalizeName, NEW_PROGRAM_TEXT, Program, saveProgram } from './programs';
import { dryRun, formatDuration, searchLine } from '../gcode/dryrun';
import { defaultModal } from '../gcode/interpreter';
import { lineErrorText } from './machine';

/** Les programmes à afficher, dans l'ordre choisi (F5 Date/Alpha). */
export function programs(m: Machine): Program[] {
  return listPrograms(m.storage, m.state.load.sort);
}

/** Refuse les écrans de programme pendant l'exécution (le manuel déconseille d'éditer en marche, p. 3-3). */
function guardRunning(m: Machine): boolean {
  if (m.jobRunning) {
    m.msg('Programme en cours : CYCLE CANCEL avant de changer de programme. [manuel p. 3-3, « WARNING »]', 'warn');
    return true;
  }
  return false;
}

// ===================== F2 Load Job =====================

export function openLoad(m: Machine) {
  if (guardRunning(m)) return;
  const list = programs(m);
  const cur = m.state.load.selected;
  const selected = list.some((p) => p.name === cur) ? cur : (m.state.job.name ?? list[0]?.name ?? null);
  m.update({ screen: 'load', popup: null, load: { ...m.state.load, selected, confirmDelete: null } });
}

export function loadSelect(m: Machine, name: string) {
  m.update({ load: { ...m.state.load, selected: name, confirmDelete: null } });
}

/** Flèches haut/bas, Page, Début/Fin (manuel p. 3-2). */
export function loadMove(m: Machine, delta: number) {
  const list = programs(m);
  if (!list.length) return;
  const i = list.findIndex((p) => p.name === m.state.load.selected);
  const j = Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i) + delta));
  loadSelect(m, list[j].name);
}

/** F10 Accept : le fichier sélectionné devient le job courant. */
export function loadAccept(m: Machine) {
  const name = m.state.load.selected;
  const p = name ? findProgram(name, m.storage) : undefined;
  if (!p) {
    m.msg('Choisissez un fichier dans la liste (toucher ou flèches), puis F10 Accept. [manuel p. 3-2]', 'help');
    return;
  }
  m.loadJob(p.name, p.text);
  m.update({ screen: 'main' });
}

/** F5 Date/Alpha : tri par nom ou par date de modification. */
export function loadToggleSort(m: Machine) {
  m.update({ load: { ...m.state.load, sort: m.state.load.sort === 'alpha' ? 'date' : 'alpha' } });
}

/** F1 New (ajout du simulateur) : nouveau programme à partir d'un squelette commenté. */
export function loadNew(m: Machine) {
  openEditor(m, freeName(m.storage), NEW_PROGRAM_TEXT, 'load', true);
}

/**
 * F4 Delete (ajout du simulateur), avec confirmation par un second appui.
 * Un exemple d'origine ne peut pas être supprimé ; un exemple modifié revient à l'original.
 */
export function loadDelete(m: Machine) {
  const name = m.state.load.selected;
  if (!name) return;
  const p = findProgram(name, m.storage);
  if (!p || p.example) {
    m.msg('Les exemples fournis ne se suppriment pas. Modifiez-les (F6 Edit) : votre version les remplace.', 'help');
    return;
  }
  if (m.state.load.confirmDelete !== name) {
    m.update({ load: { ...m.state.load, confirmDelete: name } });
    const isExample = EXAMPLES.some((e) => e.name === name);
    m.msg(isExample ? `F4 encore pour revenir à l'exemple d'origine ${name}.` : `F4 encore pour supprimer ${name}.`, 'warn');
    return;
  }
  deleteProgram(name, m.storage);
  m.update({ load: { ...m.state.load, confirmDelete: null } });
  m.msg(`${name} supprimé.`);
}

/** Import d'un fichier depuis l'appareil (bouton F2 USB/LAN, manuel p. 3-2). */
export function importProgram(m: Machine, fileName: string, text: string) {
  if (text.length > 2_000_000) {
    m.msg('Fichier trop gros pour le simulateur (2 Mo maximum).', 'warn');
    return;
  }
  const p = saveProgram(normalizeName(fileName), text, m.storage);
  loadSelect(m, p.name);
  m.msg(`Fichier importé : ${p.name} (${splitLines(text).length} lignes).`);
}

/** Export du fichier sélectionné (téléchargement), pour le garder ou le copier sur une clé USB. */
export function exportProgram(m: Machine) {
  const name = m.state.load.selected;
  const p = name ? findProgram(name, m.storage) : undefined;
  if (!p || typeof document === 'undefined') return;
  const url = URL.createObjectURL(new Blob([p.text.replace(/\r?\n/g, '\r\n')], { type: 'text/plain' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = p.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  m.msg(`Fichier ${p.name} téléchargé.`);
}

// ===================== F6 Edit =====================

/**
 * Ouvre l'éditeur. Sans nom : le job courant (F6 de l'écran principal, manuel p. 3-3),
 * ou le fichier sélectionné (F6 de Load Job, p. 3-2).
 */
export function openEditor(m: Machine, name?: string, text?: string, returnTo: Screen = m.state.screen, isNew = false) {
  if (guardRunning(m)) return;
  const n = name ?? (m.state.screen === 'load' ? m.state.load.selected : m.state.job.name);
  if (!n) {
    m.msg('Pas de programme à éditer : F2 Load Job pour en choisir un, ou F1 New dans Load Job. [manuel p. 3-3]', 'help');
    return;
  }
  const t = text ?? findProgram(n, m.storage)?.text ?? (n === m.state.job.name ? m.state.job.lines.join('\n') : '');
  m.update({ screen: 'edit', popup: null, edit: { name: n, text: t, dirty: isNew, escArmed: false, error: null, returnTo } });
}

export function editSetText(m: Machine, text: string) {
  const ed = m.state.edit;
  if (ed) m.update({ edit: { ...ed, text, dirty: true, escArmed: false } });
}

export function editSetName(m: Machine, name: string) {
  const ed = m.state.edit;
  if (ed) m.update({ edit: { ...ed, name, dirty: true, escArmed: false } });
}

/** F1 Check (ajout du simulateur) : vérifie tout le programme et montre la première erreur. */
export function editCheck(m: Machine): boolean {
  const ed = m.state.edit;
  if (!ed) return false;
  const lines = splitLines(ed.text);
  const start = { pos: { x: m.settings.xMaxDia, z: m.settings.zMax }, modal: { ...defaultModal(m.settings.units), wcs: m.state.activeWcs }, tool: m.state.toolNum, offset: m.state.offsetNum, shift: { ...m.state.shift } };
  const r = dryRun(lines, m.gcodeContext(), start, { skips: m.state.job.skips, range: m.state.spindle.range, rapidRate: m.settings.rapidRate });
  if (r.error) {
    m.update({ edit: { ...ed, error: { line: r.error.line, text: lineErrorText(r.error) } } });
    m.msg(lineErrorText(r.error), 'error');
    if (r.error.error.help) m.msg(r.error.error.help, 'help');
    return false;
  }
  m.update({ edit: { ...ed, error: null } });
  m.msg(`Programme correct : ${lines.length} lignes, durée estimée ${formatDuration(r.seconds)}.`);
  r.warnings.slice(0, 3).forEach((w) => m.msg(`Line ${w.line + 1}: ${w.text}`, 'warn'));
  return true;
}

/** F10 Save : enregistre le programme ; si c'est le job chargé, il est rechargé (sans reprise possible). */
export function editSave(m: Machine) {
  const ed = m.state.edit;
  if (!ed) return;
  if (guardRunning(m)) return;
  const p = saveProgram(ed.name, ed.text, m.storage);
  m.update({ edit: { ...ed, name: p.name, dirty: false, escArmed: false }, load: { ...m.state.load, selected: p.name } });
  if (p.name === m.state.job.name) m.reloadJobText(ed.text);
  m.msg(`Saved ${p.name}`);
}

// ===================== F8 Graph =====================

/**
 * Ouvre le graphique d'un programme : celui de l'éditeur, du fichier sélectionné dans Load Job,
 * ou le job courant. `startLine` > 0 depuis Search/Resume (manuel chap. 6, F8 Graph).
 */
export function openGraph(m: Machine) {
  const s = m.state;
  let name: string | null = null;
  let lines: string[] = [];
  let startLine = 0;
  if (s.screen === 'edit' && s.edit) {
    name = s.edit.name;
    lines = splitLines(s.edit.text);
  } else if (s.screen === 'load') {
    const p = s.load.selected ? findProgram(s.load.selected, m.storage) : undefined;
    if (p) {
      name = p.name;
      lines = splitLines(p.text);
    }
  } else if (s.job.name) {
    name = s.job.name;
    lines = s.job.lines;
    if (s.screen === 'run' && s.job.sub === 'resume' && s.job.resumeLine !== null) startLine = s.job.resumeLine;
    if (s.screen === 'run' && s.job.sub === 'search') startLine = searchLine(lines, s.job.searchInput) ?? 0;
  }
  if (!name) {
    m.msg('Pas de programme à tracer : F2 Load Job pour en charger un. [manuel p. 3-4]', 'help');
    return;
  }
  m.update({ screen: 'graph', popup: null, graph: { name, lines, startLine, zoom: 1, center: null, redraw: 0, returnTo: s.screen } });
}

/** Résultat de la marche à blanc pour le graphique (depuis la position de référence G28). */
export function graphRun(m: Machine) {
  const g = m.state.graph;
  if (!g) return null;
  const start = { pos: { x: m.settings.xMaxDia, z: m.settings.zMax }, modal: { ...defaultModal(m.settings.units), wcs: m.state.activeWcs }, tool: m.state.toolNum, offset: m.state.offsetNum, shift: { ...m.state.shift } };
  return dryRun(g.lines, { ...m.gcodeContext(), jobState: 1 }, start, { skips: m.state.job.skips, range: m.state.spindle.range, rapidRate: m.settings.rapidRate });
}

export function graphZoom(m: Machine, factor: number | 'all') {
  const g = m.state.graph;
  if (!g) return;
  if (factor === 'all') m.update({ graph: { ...g, zoom: 1, center: null } });
  else m.update({ graph: { ...g, zoom: Math.max(0.25, Math.min(40, g.zoom * factor)) } });
}

export function graphPan(m: Machine, center: { z: number; r: number }) {
  const g = m.state.graph;
  if (g) m.update({ graph: { ...g, center } });
}

export function graphRedraw(m: Machine) {
  const g = m.state.graph;
  if (g) m.update({ graph: { ...g, redraw: g.redraw + 1 } });
}

/** F4 Time Estimation (manuel p. 3-4) : sans les temps de changement d'outil. */
export function graphTime(m: Machine) {
  const r = graphRun(m);
  if (!r) return;
  m.showPopup(
    `Estimated time : ${formatDuration(r.seconds)}\n` +
      `(rapides à ${m.settings.rapidRate} mm/min, avances programmées à 100 %, sans changements d'outil ; manuel p. 3-4)` +
      (r.error ? `\nArrêt sur erreur : ${lineErrorText(r.error)}` : ''),
  );
}

// ===================== F4 Run =====================

export function openRun(m: Machine) {
  m.update({ screen: 'run', popup: null, job: { ...m.state.job, sub: null } });
}

/** F1 Resume Job : seulement après un job interrompu (manuel chap. 6, « F1 - Resume Job »). */
export function runResume(m: Machine) {
  const j = m.state.job;
  if (j.resumeLine === null) {
    m.msg('Resume Job indisponible : il faut un job interrompu (CYCLE CANCEL, TOOL CHECK ou arrêt d\'urgence), sans nouveau chargement ni modification du fichier. [manuel chap. 6]', 'help');
    return;
  }
  m.update({ job: { ...j, sub: 'resume' } });
}

/** F2 Search : départ à une ligne, un bloc N ou un outil T (manuel chap. 6, « F2 - Search »). */
export function runSearch(m: Machine) {
  if (!m.state.job.name) {
    m.msg('No job loaded', 'warn');
    return;
  }
  m.update({ job: { ...m.state.job, sub: 'search' } });
}

export function runSetSearch(m: Machine, searchInput: string) {
  m.update({ job: { ...m.state.job, searchInput } });
}

/** Bascule une option du menu Run (F4 /Skips, F6 Optional Stops, F9 Rapid, F1 Tool Change). */
export function runToggle(m: Machine, key: 'skips' | 'optionalStops' | 'rapidOverride' | 'doLastToolChange') {
  const j = m.state.job;
  m.update({ job: { ...j, [key]: !j[key] } });
}
