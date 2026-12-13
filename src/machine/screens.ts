/**
 * Logique des écrans de réglage de la commande (sans affichage) :
 *  - table d'outils « Tool Geometry Offset Library » et écran d'usure « Tool Wear » (manuel chap. 4) ;
 *  - origine pièce « Part Zero » et repères G54–G59 (manuel chap. 5) ;
 *  - saisie MDI (manuel p. 3-2).
 * Chaque fonction agit sur la machine via `m.update()`. Les valeurs saisies sont dans l'unité
 * d'affichage (réglage mm/pouces) et stockées en mm.
 */
import type { LibCol, Machine, Screen } from './machine';
import { MM_PER_IN } from './settings';
import { ORIENTS, round4, TOOL_TYPES, ToolRow } from './tools';

// ===================== Table d'outils et usure =====================

/** Colonnes de la table, dans l'ordre de la capture du manuel p. 4-1. */
export const GEOMETRY_COLS: LibCol[] = ['loc', 'orient', 'type', 'appr', 'x', 'z', 'r', 'vec', 'spin', 'max', 'cool', 'desc'];
export const WEAR_COLS: LibCol[] = ['x', 'z'];

/** Facteur unité d'affichage → mm. */
function unit(m: Machine): number {
  return m.settings.units === 'in' ? MM_PER_IN : 1;
}

/** Ouvre la table d'outils (F1 Setup ► F2 Tool, p. 4-1) ou l'écran d'usure (F9 Tool Wear, p. 4-4). */
export function openToolLibrary(m: Machine, mode: 'geometry' | 'wear', returnTo: Screen) {
  const s = m.state;
  const row = Math.max(0, Math.min(s.library.rows.length - 1, s.offsetNum - 1));
  m.update({
    screen: 'tools',
    popup: null,
    lib: {
      mode,
      draft: structuredClone(s.library),
      row,
      col: mode === 'wear' ? 'x' : 'x',
      incremental: false,
      sub: null,
      input: '',
      dirty: false,
      escArmed: false,
      returnTo,
    },
  });
}

/** Bascule géométrie ↔ usure en gardant le brouillon (F9 dans la table, F2 dans l'usure). */
export function switchLibMode(m: Machine) {
  const lib = m.state.lib;
  if (!lib) return;
  const mode = lib.mode === 'geometry' ? 'wear' : 'geometry';
  m.update({ lib: { ...lib, mode, col: 'x', sub: null, input: '' } });
}

export function libSelect(m: Machine, row: number, col: LibCol) {
  const lib = m.state.lib;
  if (!lib) return;
  const keep = lib.sub === 'xdiam' || lib.sub === 'zref';
  m.update({ lib: { ...lib, row, col, input: keep ? lib.input : '', escArmed: false } });
}

/** Flèches du clavier : déplacer le curseur. */
export function libMove(m: Machine, dRow: number, dCol: number) {
  const lib = m.state.lib;
  if (!lib) return;
  const cols = lib.mode === 'wear' ? WEAR_COLS : GEOMETRY_COLS;
  const row = Math.max(0, Math.min(lib.draft.rows.length - 1, lib.row + dRow));
  const ci = Math.max(0, Math.min(cols.length - 1, cols.indexOf(lib.col) + dCol));
  libSelect(m, row, cols[ci]);
}

export function libSetInput(m: Machine, input: string) {
  const lib = m.state.lib;
  if (lib) m.update({ lib: { ...lib, input } });
}

/** Remplace une ligne du brouillon. */
function patchRow(m: Machine, rowIdx: number, patch: Partial<ToolRow>, extra: object = {}) {
  const lib = m.state.lib!;
  const rows = lib.draft.rows.map((r, i) => (i === rowIdx ? { ...r, ...patch } : r));
  m.update({ lib: { ...lib, draft: { ...lib.draft, rows }, dirty: true, escArmed: false, input: '', ...extra } });
}

/** Champ numérique de la colonne courante. */
function numField(mode: 'geometry' | 'wear', col: LibCol): keyof ToolRow | null {
  if (mode === 'wear') return col === 'x' ? 'xWear' : col === 'z' ? 'zWear' : null;
  return ({ x: 'xOffset', z: 'zOffset', r: 'noseRadius' } as Record<string, keyof ToolRow>)[col] ?? null;
}

/** Entrée : écrit la valeur saisie dans la case (absolu ou incrémental selon F4, p. 4-2 « Entry Mode »). */
export function libEnter(m: Machine) {
  const lib = m.state.lib;
  if (!lib) return;
  const text = lib.input.trim().replace(',', '.');
  if (lib.sub === 'xdiam') return setXDiam(m);
  if (lib.sub === 'zref') return setZRef(m);
  if (!text) return;
  const row = lib.draft.rows[lib.row];

  if (lib.col === 'desc') return patchRow(m, lib.row, { description: lib.input.slice(0, 30) });
  const v = Number(text);
  if (!Number.isFinite(v)) {
    m.msg('Invalid number', 'error');
    return;
  }
  if (lib.col === 'loc') {
    if (!Number.isInteger(v) || v < 1 || v > 99) return void m.msg('Tool Loc : numéro d\'outil de 01 à 99. [manuel p. 4-1]', 'help');
    return patchRow(m, lib.row, { loc: v });
  }
  if (lib.col === 'max') {
    if (!Number.isInteger(v) || v < 0 || v > 99999) return void m.msg('Max Spin : vitesse maxi en tr/min (0 = celle de l\'écran de réglage). [manuel p. 4-2]', 'help');
    return patchRow(m, lib.row, { maxSpin: v });
  }
  if (lib.col === 'vec') {
    if (!Number.isInteger(v) || v < 0 || v > 8) return void m.msg('Nose Vector : de 1 à 8 (0 = non renseigné). [manuel p. 4-7]', 'help');
    return patchRow(m, lib.row, { noseVector: v });
  }
  const field = numField(lib.mode, lib.col);
  if (lib.col === 'appr') return void approachHelp(m);
  if (!field) return void m.msg('Ce champ se change avec la barre d\'espace (ou en le touchant).', 'help');
  const mm = v * unit(m);
  const old = row[field] as number;
  patchRow(m, lib.row, { [field]: round4(lib.incremental ? old + mm : mm) });
}

/** Barre d'espace (ou toucher) sur Orient / Type : choix suivant (p. 4-6, étapes 2 et 3). */
export function libCycle(m: Machine) {
  const lib = m.state.lib;
  if (!lib || lib.mode !== 'geometry') return;
  const row = lib.draft.rows[lib.row];
  if (lib.col === 'orient') {
    const orient = ORIENTS[(ORIENTS.indexOf(row.orient) + 1) % ORIENTS.length];
    patchRow(m, lib.row, { orient, type: TOOL_TYPES[orient][0] });
  } else if (lib.col === 'type') {
    const list = TOOL_TYPES[row.orient];
    patchRow(m, lib.row, { type: list[(list.indexOf(row.type) + 1) % list.length] });
  } else if (lib.col === 'spin') {
    // Spin Dir : off, horaire, anti-horaire (manuel p. 4-2).
    const list: ToolRow['spinDir'][] = ['Off', 'CW', 'CCW'];
    patchRow(m, lib.row, { spinDir: list[(list.indexOf(row.spinDir) + 1) % 3] });
  } else if (lib.col === 'cool') {
    // Coolant : off, flood, mist (manuel p. 4-2).
    const list: ToolRow['coolant'][] = ['Off', 'Flood', 'Mist'];
    patchRow(m, lib.row, { coolant: list[(list.indexOf(row.coolant) + 1) % 3] });
  } else if (lib.col === 'appr') {
    approachHelp(m);
  }
}

/** Approach n'est modifiable que sur un tour à outils en peigne (manuel p. 4-2 et 4-6, étape 4). */
function approachHelp(m: Machine) {
  m.msg('Approach : verrouillé sur ce tour (pas un tour à outils en peigne). Il suit la position de la tourelle (Réglages). [manuel p. 4-2, « Approach (from) »]', 'help');
}

/** Libellé de la colonne Approach : même valeur pour tous les outils, selon la tourelle (manuel p. 4-2). */
export function approachLabel(m: Machine): string {
  return m.settings.turret === 'front' ? 'Front' : 'Rear';
}

/** Colonnes où F5 à F8 (petites corrections) et F1 (X Diam / Z Ref) sont proposés (manuel p. 4-2 et 4-3). */
export function isNudgeCol(col: LibCol): boolean {
  return col === 'x' || col === 'z' || col === 'r';
}

/** F4 Abs/Inc (p. 4-3). */
export function libToggleAbsInc(m: Machine) {
  const lib = m.state.lib;
  if (lib) m.update({ lib: { ...lib, incremental: !lib.incremental } });
}

/** F5 à F8 : petite correction ± (p. 4-3). Valeurs des touches = choix du simulateur. */
export function libNudge(m: Machine, amount: number) {
  const lib = m.state.lib;
  if (!lib) return;
  const field = numField(lib.mode, lib.col);
  if (!field) return void m.msg('F5 à F8 corrigent les colonnes X, Z (et rayon de bec). Placez le curseur dessus. [manuel p. 4-3]', 'help');
  const row = lib.draft.rows[lib.row];
  patchRow(m, lib.row, { [field]: round4((row[field] as number) + amount * unit(m)) });
}

/** Montant des touches F5 à F8 dans l'unité d'affichage. */
export function nudgeSteps(m: Machine): number[] {
  return m.settings.units === 'in' ? [-0.001, 0.001, -0.0001, 0.0001] : [-0.01, 0.01, -0.001, 0.001];
}

function requireHomed(m: Machine): boolean {
  if (m.state.homed) return true;
  m.msg('Machine not homed', 'error');
  m.msg('Les mesures d\'outil se font après la prise d\'origine. [manuel p. 1-4]', 'help');
  return false;
}

/** Prévient si le curseur n'est pas sur la ligne de l'outil en place (note du manuel p. 4-9 et 4-14). */
function warnRow(m: Machine) {
  const lib = m.state.lib!;
  const row = lib.draft.rows[lib.row];
  if (row.loc !== m.state.toolNum) {
    m.msg(`Attention : le curseur est sur le correcteur ${pad(lib.row + 1)} (outil ${pad(row.loc)}) mais l'outil en place est T${pad(m.state.toolNum)}. « Always make sure the cursor is on the correct Offset # ». [manuel p. 4-9]`, 'warn');
  }
}

/**
 * F1 : X Diam (colonne X) ou Z Ref (colonne Z), manuel p. 4-2.
 * X : on saisit ensuite le diamètre mesuré de la passe d'affleurement (p. 4-8, étape 4).
 * Z : la position Z actuelle devient la référence ; F10 Save pour la garder (p. 4-13, étape 3).
 */
export function libF1(m: Machine) {
  const lib = m.state.lib;
  if (!lib || lib.mode !== 'geometry') return;
  if (lib.col === 'x') {
    m.update({ lib: { ...lib, sub: 'xdiam', input: '' } });
    m.msg('Establish the X Diameter : tapez le diamètre mesuré, puis F10 Save (ou Entrée). Pour un foret ou un taraud, tapez 0. [manuel p. 4-8, étape 4 ; p. 4-12]', 'help');
    return;
  }
  if (lib.col === 'z') {
    if (!requireHomed(m)) return;
    // La fenêtre propose la position Z actuelle (en coordonnées machine) ; F10 Save l'accepte (p. 4-13, étape 3).
    const here = (m.state.pos.z - m.settings.zMax) / unit(m);
    m.update({ lib: { ...lib, sub: 'zref', input: lib.incremental ? '' : String(round4(here)) } });
    m.msg('Establish the Z Reference : la position Z actuelle est proposée. F10 Save pour l\'accepter. [manuel p. 4-13, étape 3]', 'help');
    return;
  }
  m.msg('F1 : placez le curseur dans la colonne X Offset (X Diam) ou Z Offset (Z Ref). [manuel p. 4-2]', 'help');
}

/**
 * Valide le diamètre de mesure saisi (fenêtre de F1 X Diam). 0 est permis : c'est l'axe de broche,
 * utilisé pour les forets, forets à centrer et tarauds (manuel p. 4-12). En mode Incremental, la valeur
 * tapée s'ajoute au diamètre actuel (manuel p. 4-2, « Entry Mode »).
 */
export function setXDiam(m: Machine) {
  const lib = m.state.lib;
  if (!lib) return;
  const v = Number(lib.input.trim().replace(',', '.'));
  const old = lib.draft.xDiam ?? 0;
  const xDiam = round4(lib.incremental ? old + v * unit(m) : v * unit(m));
  if (!lib.input.trim() || !Number.isFinite(v) || xDiam < 0) {
    m.msg('Tapez le diamètre mesuré au pied à coulisse (touchez la pièce dans la vue du tour pour le mesurer), ou 0 pour un foret.', 'help');
    return;
  }
  m.update({ lib: { ...lib, draft: { ...lib.draft, xDiam }, sub: null, input: '', dirty: true } });
  m.msg(
    xDiam === 0
      ? 'X measurement diameter = 0 (axe de broche). Centrez l\'outil au comparateur (lecture affichée sous la table), puis F2 ► F5. [manuel p. 4-12, étapes 1 à 3]'
      : 'X measurement diameter set. Mesurez maintenant l\'outil : F2 Measure ► F5 X, sans bouger X. [manuel p. 4-9, étape 5]',
    'help',
  );
}

/** Valide la référence Z (fenêtre de F1 Z Ref), saisie en coordonnées machine (manuel p. 4-2 et 4-13). */
export function setZRef(m: Machine) {
  const lib = m.state.lib;
  if (!lib) return;
  const v = Number(lib.input.trim().replace(',', '.'));
  if (!lib.input.trim() || !Number.isFinite(v)) {
    m.msg('Tapez la position Z de référence, ou gardez la valeur proposée, puis F10 Save.', 'help');
    return;
  }
  const old = lib.draft.zRef ?? m.settings.zMax;
  const zRef = round4(lib.incremental ? old + v * unit(m) : m.settings.zMax + v * unit(m));
  m.update({ lib: { ...lib, draft: { ...lib.draft, zRef }, sub: null, input: '', dirty: true } });
  m.msg('Z reference set. F2 ► F6 pour mesurer le Z de cet outil (il doit donner 0), puis F10 Save. [manuel p. 4-14, étape 4]', 'help');
}

/** F2 ► F5 (X) ou F6 (Z) : mesure du correcteur de l'outil à la position actuelle (p. 4-9, 4-14). */
export function libMeasure(m: Machine, axis: 'X' | 'Z') {
  const lib = m.state.lib;
  if (!lib) return;
  if (!requireHomed(m)) return;
  const d = lib.draft;
  const row = d.rows[lib.row];
  if (row.xWear !== 0 || row.zWear !== 0) {
    m.msg('L\'usure de cet outil n\'est pas à zéro : remettez-la à 0 (F9 Tool Wear) avant de mesurer. [manuel p. 4-5 et 4-8, notes]', 'warn');
  }
  warnRow(m);
  if (axis === 'X') {
    if (d.xDiam === null) return void m.msg('Pas de diamètre de mesure : faites d\'abord F1 X Diam avec le diamètre mesuré de la passe. [manuel p. 4-8, étape 4]', 'help');
    const xOffset = round4(m.state.pos.x - d.xDiam);
    patchRow(m, lib.row, { xOffset }, { sub: null });
    m.msg(`X offset measured : ${xOffset.toFixed(4)}`);
  } else {
    if (d.zRef === null) return void m.msg('Pas de référence Z : faites d\'abord F1 Z Ref, l\'outil de référence contre la face. [manuel p. 4-13, étape 3]', 'help');
    const zOffset = round4(m.state.pos.z - d.zRef);
    patchRow(m, lib.row, { zOffset }, { sub: null });
    m.msg(`Z offset measured : ${zOffset.toFixed(4)}`);
  }
  m.msg('F10 Save pour enregistrer la table. [manuel p. 4-3]', 'help');
}

/** F3 ATC : la tourelle amène l'outil de la ligne sous le curseur (p. 4-3, 4-9). */
export function libAtc(m: Machine) {
  const lib = m.state.lib;
  if (!lib) return;
  if (m.busy || m.state.estop) return;
  const row = lib.draft.rows[lib.row];
  if (row.loc > m.settings.toolStations) {
    m.msg(`Pas de poste ${row.loc} sur la tourelle (${m.settings.toolStations} postes).`, 'warn');
    return;
  }
  m.selectTool(row.loc, lib.row + 1);
}

/** F10 Save : enregistre le brouillon (p. 4-3). */
export function libSave(m: Machine) {
  const lib = m.state.lib;
  if (!lib) return;
  if (lib.sub === 'xdiam') return setXDiam(m);
  if (lib.sub === 'zref') return setZRef(m);
  m.update({ library: structuredClone(lib.draft), lib: { ...lib, dirty: false, escArmed: false } });
  m.saveSetup();
  m.msg('Tool library saved');
}

/** F1 Clear All de l'écran d'usure (p. 4-4). */
export function wearClearAll(m: Machine) {
  const lib = m.state.lib;
  if (!lib) return;
  const rows = lib.draft.rows.map((r) => ({ ...r, xWear: 0, zWear: 0 }));
  m.update({ lib: { ...lib, draft: { ...lib.draft, rows }, dirty: true } });
}

// ===================== Origine pièce (Part Zero) =====================

/** F1 Setup ► F1 Part : axe Z d'abord (p. 5-1). */
export function openPartZero(m: Machine) {
  m.update({
    screen: 'partZero',
    popup: null,
    pz: { axis: 'Z', position: '0', tool: String(m.state.offsetNum || 1), setAll: false, field: 'position', table: false },
  });
}

export function pzSetField(m: Machine, field: 'position' | 'tool', value: string) {
  m.update({ pz: { ...m.state.pz, field, [field]: value } });
}

/** F8 Set X / Set Z (p. 5-2). */
export function pzToggleAxis(m: Machine) {
  const pz = m.state.pz;
  m.update({ pz: { ...pz, axis: pz.axis === 'Z' ? 'X' : 'Z', position: pz.axis === 'Z' ? '' : '0', field: 'position' } });
  if (pz.axis === 'Z') m.msg('Axe X : tapez le DIAMÈTRE mesuré de la pièce à l\'endroit où l\'outil la touche. [manuel p. 5-4 et 5-5]', 'help');
}

/** Espace sur « Set All WCS » (p. 5-2). */
export function pzToggleSetAll(m: Machine) {
  m.update({ pz: { ...m.state.pz, setAll: !m.state.pz.setAll } });
}

/** F9 WCS : ouvre le menu WCS Configuration sur F1 Reference Return Points (p. 5-6), ou le referme. */
export function pzToggleTable(m: Machine) {
  m.update({ pz: { ...m.state.pz, table: m.state.pz.table ? false : 'returns', draft: {} } });
  if (!m.state.pz.table) return;
  m.msg('WCS Configuration : valeurs en coordonnées machine, X en RAYON. F1 points de retour, F2 origines, F3 enveloppe G22, F10 Save. [manuel p. 5-6 à 5-9]', 'help');
}

/** F1 / F2 / F3 du menu WCS Configuration (p. 5-6, 5-7, 5-9). */
export function pzShowTable(m: Machine, which: 'returns' | 'origins' | 'envelope') {
  m.update({ pz: { ...m.state.pz, table: which } });
}

/** Saisie d'une cellule des pages F1 ou F3 (enregistrée par F10 Save). */
export function pzDraft(m: Machine, key: string, value: string) {
  m.update({ pz: { ...m.state.pz, draft: { ...(m.state.pz.draft ?? {}), [key]: value } } });
}

/** Clé d'une cellule : point de retour i (0-3) et axe, ou limite + / − de l'enveloppe et axe. */
export function returnKey(i: number, axis: 'x' | 'z') {
  return `r${i}${axis}`;
}
export function envelopeKey(side: 'plus' | 'minus', axis: 'x' | 'z') {
  return `e${side}${axis}`;
}

/** F10 Save des pages F1 (points de retour) et F3 (enveloppe) : valeurs machine, X en rayon (p. 5-6, 5-9). */
export function pzSaveTable(m: Machine) {
  const s = m.state;
  const d = s.pz.draft ?? {};
  const read = (key: string, old: number): number | null => {
    const raw = d[key];
    if (raw === undefined || raw.trim() === '') return old;
    const v = Number(raw.trim().replace(',', '.'));
    return Number.isFinite(v) ? round4(v * unit(m)) : null;
  };
  const returns = s.returns.map((p, i) => ({ x: read(returnKey(i, 'x'), p.x), z: read(returnKey(i, 'z'), p.z) }));
  const env = {
    plus: { x: read(envelopeKey('plus', 'x'), s.envelope.plus.x), z: read(envelopeKey('plus', 'z'), s.envelope.plus.z) },
    minus: { x: read(envelopeKey('minus', 'x'), s.envelope.minus.x), z: read(envelopeKey('minus', 'z'), s.envelope.minus.z) },
  };
  const all = [...returns.flatMap((p) => [p.x, p.z]), env.plus.x, env.plus.z, env.minus.x, env.minus.z];
  if (all.some((v) => v === null)) {
    m.msg('Valeur illisible : tapez un nombre (ex. -12.5). [manuel p. 5-6]', 'help');
    return;
  }
  const num = (p: { x: number | null; z: number | null }) => ({ x: p.x as number, z: p.z as number });
  const envelope = { plus: num(env.plus), minus: num(env.minus) };
  if (envelope.plus.x < envelope.minus.x || envelope.plus.z < envelope.minus.z) {
    m.msg('Enveloppe : la limite + doit être plus grande que la limite −. [manuel p. 5-9]', 'help');
    return;
  }
  m.update({ returns: returns.map(num), envelope, pz: { ...s.pz, draft: {} } });
  m.saveSetup();
  m.msg('WCS configuration saved');
}

/**
 * F10 Set : la position actuelle de l'outil devient « Position » dans le repère actif (p. 5-3 à 5-5).
 * Tous les autres outils suivent, grâce à leurs correcteurs (p. 5-4, étape 4).
 */
export function pzSet(m: Machine) {
  const s = m.state;
  const pz = s.pz;
  if (!requireHomed(m)) return;
  const p = Number(pz.position.trim().replace(',', '.'));
  if (pz.position.trim() === '' || !Number.isFinite(p)) {
    m.msg(pz.axis === 'Z' ? 'Tapez 0 (ou la position connue de la face touchée) dans Position. [manuel p. 5-3, étape 3]' : 'Tapez le diamètre mesuré dans Position. [manuel p. 5-5, étape 3]', 'help');
    return;
  }
  const t = Number(pz.tool);
  if (!Number.isInteger(t) || t < 1 || t > s.library.rows.length) {
    m.msg('Tool Number : numéro du correcteur de l\'outil qui touche la pièce. [manuel p. 5-1]', 'help');
    return;
  }
  if (s.library.rows[t - 1].loc !== s.toolNum) {
    m.msg(`Attention : correcteur ${pad(t)} = outil ${pad(s.library.rows[t - 1].loc)}, mais l'outil en place est T${pad(s.toolNum)}. [manuel p. 5-1, « Tool Number »]`, 'warn');
  }
  const row = s.library.rows[t - 1];
  const value = p * unit(m);
  const wcs = s.wcs.map((w) => ({ ...w }));
  const idx = s.activeWcs;
  if (pz.axis === 'Z') {
    wcs[idx].z = round4(s.pos.z - (row.zOffset + row.zWear) - value);
  } else {
    const x = round4(s.pos.x - (row.xOffset + row.xWear) - value);
    if (pz.setAll) wcs.forEach((w) => (w.x = x));
    else wcs[idx].x = x;
  }
  m.update({ wcs, shift: { x: 0, z: 0 } });
  m.saveSetup();
  m.msg(`Part zero set : ${pz.axis} axis, WCS #${idx + 1} (G${54 + idx})${pz.axis === 'X' && pz.setAll ? ', all WCS' : ''}`);
}

// ===================== MDI =====================

export function openMdi(m: Machine) {
  m.update({ screen: 'mdi', popup: null });
  m.msg('MDI : tapez une ligne (ex. G0 X30 Z2), puis CYCLE START. ESC pour sortir. [manuel p. 3-2]', 'help');
}

export function mdiSetInput(m: Machine, input: string) {
  m.update({ mdi: { ...m.state.mdi, input } });
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}
