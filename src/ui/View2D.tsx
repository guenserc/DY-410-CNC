/**
 * Vue de dessus du tour, en 2D (plan XZ) : mandrin, brut usiné, outil en place, origine pièce,
 * trajectoire et arrosage.
 * Z horizontal (mandrin à gauche, Z+ vers la droite), X vertical.
 * Avec la tourelle devant, l'outil est du côté de l'opérateur, donc en bas
 * de la vue : X+ pointe vers le bas (manuel p. 1-3, figure des deux tourelles).
 *
 * Toucher la pièce = mesure au pied à coulisse du diamètre à cet endroit (choix du simulateur :
 * remplace la mesure à la main demandée au manuel p. 4-8, étape 2, et p. 5-4, étape 2).
 */
import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import type { Machine } from '../machine/machine';
import { MM_PER_IN } from '../machine/settings';
import { caliper, CELL, Stock } from '../machine/stock';
import type { PhysicalTool } from '../machine/tools';
import { useMachine } from './useMachine';

/** Passage monde (mm) → écran (px), recalculé à chaque dessin. */
interface View {
  ox: number;
  oy: number;
  scale: number;
  sign: number;
}

export function View2D({ m }: { m: Machine }) {
  const s = useMachine(m);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ ox: 0, oy: 0, scale: 1, sign: 1 });
  const [measure, setMeasure] = useState<{ z: number; dia: number } | null>(null);
  // Zoom sur la pièce : utile pour voir le détail des passes.
  const [zoom, setZoom] = useState(false);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    view.current = draw(g, w, h, m, measure?.z ?? null, zoom);
  });

  /** Pied à coulisse : diamètre de la pièce à l'endroit touché. */
  const onPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const v = view.current;
    const z = (e.clientX - r.left - v.ox) / v.scale;
    const dia = caliper(s.stock, z);
    setMeasure(dia > 0 ? { z, dia } : null);
  };

  const units = m.settings.units;
  const show = (mm: number) => (units === 'in' ? `${(mm / MM_PER_IN).toFixed(4)}"` : `${mm.toFixed(2)} mm`);
  // Z de la mesure dans le repère pièce de l'outil en place.
  const zeroTipZ = m.zeroSlide().z + (m.activeTool()?.g.z ?? 0);

  return (
    <div className="view2d">
      <canvas ref={canvas} aria-label="Vue de dessus du tour" onPointerDown={onPointer} />
      <div className="view-legend">
        Vue de dessus · tourelle {m.settings.turret === 'front' ? 'devant' : 'derrière'} · X+ vers{' '}
        {m.settings.xPlusDown ? 'le bas (vous)' : 'le haut'}
        {s.crash && <span className="alert"> · CONTACT</span>}
        <br />
        {measure ? (
          <span className="caliper">
            Pied à coulisse : Ø {show(measure.dia)} à Z {show(measure.z - zeroTipZ)}
          </span>
        ) : (
          <span>Touchez la pièce pour mesurer son diamètre.</span>
        )}
      </div>
      <div className="view-tools">
        <button type="button" className={zoom ? 'on' : ''} aria-pressed={zoom} onClick={() => setZoom(!zoom)} title="Zoom sur la pièce">
          Zoom pièce
        </button>
        <button type="button" onClick={() => m.clearTrace()} title="Effacer la trajectoire">Effacer tracé</button>
        <button
          type="button"
          onClick={() => {
            m.newStock();
            setMeasure(null);
          }}
          title="Remettre un brut neuf"
        >
          Brut neuf
        </button>
      </div>
    </div>
  );
}

function draw(g: CanvasRenderingContext2D, w: number, h: number, m: Machine, measureZ: number | null, zoom: boolean): View {
  const st = m.settings;
  const s = m.state;
  // Fenêtre monde (mm) : Z horizontal, rayon vertical.
  // Vue normale : toute la course côté outil (X+) et le mandrin côté opposé. Zoom : la pièce seule.
  const zLo = zoom ? -25 : -st.chuckLength - 70;
  const zHi = zoom ? st.stockStickout + 35 : st.zMax + 30;
  const rTool = zoom ? st.stockDia / 2 + 30 : st.xMaxDia / 2 + 25;
  const rFar = zoom ? st.stockDia / 2 + 12 : st.chuckDia / 2 + 35;
  const scale = Math.min(w / (zHi - zLo), h / (rTool + rFar));
  const ox = (w - (zHi - zLo) * scale) / 2 - zLo * scale;
  const sign = st.xPlusDown ? 1 : -1; // côté de X+ à l'écran
  const oy = sign > 0 ? rFar * scale : h - rFar * scale;
  const X = (z: number) => ox + z * scale;
  const Y = (r: number) => oy + sign * r * scale;

  g.clearRect(0, 0, w, h);
  g.fillStyle = '#2b333c';
  g.fillRect(0, 0, w, h);

  // Axe de broche
  g.setLineDash([10, 4, 2, 4]);
  g.strokeStyle = '#6f7d8a';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(X(zLo), oy);
  g.lineTo(X(zHi), oy);
  g.stroke();
  g.setLineDash([]);

  // Poupée fixe
  g.fillStyle = '#4d5967';
  rect(g, X(-st.chuckLength - 70), oy - (st.chuckDia / 2 + 30) * scale, 70 * scale, (st.chuckDia + 60) * scale);

  // Mandrin + mors (animés selon la rotation)
  g.fillStyle = '#8c96a0';
  rect(g, X(-st.chuckLength), oy - (st.chuckDia / 2) * scale, st.chuckLength * scale, st.chuckDia * scale);
  const jawPhase = ((s.spindle.angle % 120) + 120) % 120;
  g.fillStyle = '#626c76';
  for (let k = 0; k < 3; k++) {
    const a = ((jawPhase + k * 120) * Math.PI) / 180;
    const rr = Math.sin(a) * (st.chuckDia / 2 - 12);
    if (Math.cos(a) < 0) continue; // mors caché derrière
    rect(g, X(-22), oy + rr * scale - 8 * scale, 22 * scale, 16 * scale);
  }

  drawStock(g, s.stock, X, oy, scale, s.spindle.actualRpm > 1 ? s.spindle.angle : null);

  // Trajectoire : rapides en pointillé, travail en trait plein (comme prévu au plan).
  drawTrace(g, m, X, Y);

  // Origine pièce vue par l'outil en place (si le correcteur est faux, elle « saute » : c'est voulu).
  if (s.homed) {
    const gTool = m.activeTool()?.g ?? { x: 0, z: 0 };
    const zero = m.zeroSlide();
    const zx = X(zero.z + gTool.z);
    const zy = Y((zero.x + gTool.x) / 2);
    g.strokeStyle = '#5fd3ff';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(zx, zy, 6, 0, Math.PI * 2);
    g.moveTo(zx - 10, zy);
    g.lineTo(zx + 10, zy);
    g.moveTo(zx, zy - 10);
    g.lineTo(zx, zy + 10);
    g.stroke();
    g.fillStyle = '#5fd3ff';
    g.font = '11px system-ui, sans-serif';
    g.fillText(`X0 Z0 G${54 + s.activeWcs}`, zx + 8, zy - sign * 8);
  }

  // Outil en place, pointe en (z, x/2).
  const tool = m.activeTool();
  const tip = m.tipPos();
  const tz = X(tip.z);
  const tr = Y(tip.x / 2);
  if (tool) drawTool(g, tool, tz, tr, scale, sign);
  else {
    // Poste vide : on montre seulement la face de la tourelle.
    g.fillStyle = '#3c4650';
    rect(g, tz - 10 * scale, tr + sign * 40 * scale, 60 * scale, sign * 60 * scale);
  }
  // Point de la pointe d'outil
  g.fillStyle = s.crash ? '#ff4040' : '#ffd84a';
  g.beginPath();
  g.arc(tz, tr, 3, 0, Math.PI * 2);
  g.fill();

  // Arrosage
  if (s.coolant.flood || s.coolant.mist) {
    g.strokeStyle = s.coolant.flood ? 'rgba(90,170,255,0.8)' : 'rgba(200,230,255,0.6)';
    g.lineWidth = s.coolant.flood ? 3 : 1;
    g.setLineDash(s.coolant.mist && !s.coolant.flood ? [2, 3] : []);
    for (let k = -1; k <= 1; k++) {
      g.beginPath();
      g.moveTo(tz + 30 * scale, tr + sign * 60 * scale);
      g.lineTo(tz + k * 4, tr + sign * 2);
      g.stroke();
    }
    g.setLineDash([]);
  }

  // Repère de la mesure au pied à coulisse
  if (measureZ !== null) {
    const r = caliper(s.stock, measureZ) / 2;
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1;
    g.setLineDash([3, 3]);
    g.beginPath();
    g.moveTo(X(measureZ), Y(r) + sign * 12);
    g.lineTo(X(measureZ), Y(-r) - sign * 12);
    g.stroke();
    g.setLineDash([]);
  }

  // Repère des axes
  g.strokeStyle = '#ffd84a';
  g.fillStyle = '#ffd84a';
  g.lineWidth = 2;
  g.font = '12px system-ui, sans-serif';
  const ax = w - 70;
  const ay = sign > 0 ? oy + 30 : oy - 30;
  arrow(g, ax, ay, ax + 40, ay);
  g.fillText('Z+', ax + 44, ay + 4);
  arrow(g, ax, ay, ax, ay + sign * 40);
  g.fillText('X+', ax - 6, ay + sign * 54 + 4);

  return { ox, oy, scale, sign };
}

/** Brut : tranches regroupées en rectangles (extérieur et alésage), des deux côtés de l'axe. */
function drawStock(g: CanvasRenderingContext2D, stock: Stock, X: (z: number) => number, oy: number, scale: number, angle: number | null) {
  const maxR = stock.dia / 2;
  const grad = g.createLinearGradient(0, oy - maxR * scale, 0, oy + maxR * scale);
  grad.addColorStop(0, '#7d8790');
  grad.addColorStop(0.45, '#e5e9ec');
  grad.addColorStop(1, '#6e7881');
  g.save();
  g.beginPath();
  const n = stock.outer.length;
  let i = 0;
  while (i < n) {
    const out = stock.outer[i];
    const inn = stock.inner[i];
    let j = i + 1;
    while (j < n && stock.outer[j] === out && stock.inner[j] === inn) j++;
    if (out > inn) {
      const x0 = X(i * CELL);
      const wpx = (j - i) * CELL * scale;
      // Moitié côté X+ et moitié opposée (la pièce est un cylindre vu de dessus).
      g.rect(x0, oy + inn * scale, wpx, (out - inn) * scale);
      g.rect(x0, oy - out * scale, wpx, (out - inn) * scale);
    }
    i = j;
  }
  g.fillStyle = grad;
  g.fill();
  if (angle !== null) {
    // Bandes qui défilent pour montrer la rotation.
    g.clip();
    g.strokeStyle = 'rgba(40,50,60,0.35)';
    g.lineWidth = 1;
    const off = (angle / 360) * 2 * maxR;
    for (let y = -maxR + (off % 8); y < maxR; y += 8) {
      g.beginPath();
      g.moveTo(X(0), oy + y * scale);
      g.lineTo(X(stock.length), oy + y * scale);
      g.stroke();
    }
  }
  g.restore();
  drawThreads(g, stock, X, oy, scale);
}

/**
 * Zones filetées : dents en V entre le fond du filet et le diamètre extérieur, au pas du filetage.
 * Dessin symbolique (le profil ne peut pas montrer l'hélice) : choix du simulateur.
 */
function drawThreads(g: CanvasRenderingContext2D, stock: Stock, X: (z: number) => number, oy: number, scale: number) {
  const n = stock.outer.length;
  g.save();
  g.fillStyle = '#2b333c'; // couleur du fond : les creux du filet
  for (let i = 0; i < n; i++) {
    const root = stock.threadRoot[i];
    const out = stock.outer[i];
    if (root <= 0 || root >= out || out <= stock.inner[i]) continue;
    const lead = stock.threadLead[i] || 1;
    // Profondeur du creux à cette tranche : triangle au pas « lead » (0 au sommet, maxi au fond).
    const z = (i + 0.5) * CELL;
    const phase = (z / lead) % 1;
    const depth = (out - root) * (1 - Math.abs(2 * phase - 1));
    if (depth <= 0) continue;
    const x0 = X(i * CELL);
    const wpx = CELL * scale + 0.5;
    g.fillRect(x0, oy + (out - depth) * scale, wpx, depth * scale);
    g.fillRect(x0, oy - out * scale, wpx, depth * scale);
  }
  g.restore();
}

function drawTrace(g: CanvasRenderingContext2D, m: Machine, X: (z: number) => number, Y: (r: number) => number) {
  const t = m.state.trace;
  if (t.length < 2) return;
  g.lineWidth = 1.5;
  for (let i = 1; i < t.length; i++) {
    const p = t[i];
    if (p.k === 's') continue;
    const a = t[i - 1];
    g.strokeStyle = p.k === 'r' ? 'rgba(255,120,120,0.9)' : 'rgba(120,255,140,0.95)';
    g.setLineDash(p.k === 'r' ? [4, 4] : []);
    g.beginPath();
    g.moveTo(X(a.z), Y(a.x / 2));
    g.lineTo(X(p.z), Y(p.x / 2));
    g.stroke();
  }
  g.setLineDash([]);
}

/**
 * Dessin de l'outil selon sa forme. `out` = sens écran « en s'éloignant de l'axe » côté X+.
 * Formes stylisées, cotes indicatives (choix du simulateur).
 */
function drawTool(g: CanvasRenderingContext2D, t: PhysicalTool, tz: number, tr: number, k: number, out: number) {
  const poly = (pts: [number, number][], color: string) => {
    g.fillStyle = color;
    g.beginPath();
    pts.forEach(([dz, dr], i) => (i ? g.lineTo(tz + dz * k, tr + out * dr * k) : g.moveTo(tz + dz * k, tr + out * dr * k)));
    g.closePath();
    g.fill();
  };
  const insert = '#c3a24a';
  const holder = '#5b6672';
  const turret = '#3c4650';
  switch (t.shape) {
    case 'turning':
      poly([[0, 0], [14, 9], [8, 18]], insert);
      poly([[4, 14], [26, 14], [26, 84], [4, 84]], holder);
      poly([[-10, 84], [50, 84], [50, 144], [-10, 144]], turret);
      break;
    case 'finishing':
      poly([[0, 0], [12, 3], [16, 9], [4, 6]], insert);
      poly([[6, 8], [24, 8], [24, 84], [6, 84]], holder);
      poly([[-10, 84], [50, 84], [50, 144], [-10, 144]], turret);
      break;
    case 'threading':
      poly([[0, 0], [4, 7], [-4, 7]], insert);
      poly([[-6, 7], [14, 7], [14, 84], [-6, 84]], holder);
      poly([[-16, 84], [44, 84], [44, 144], [-16, 144]], turret);
      break;
    case 'grooving':
      poly([[0, 0], [0, 22], [-t.size, 22], [-t.size, 0]], insert);
      poly([[-t.size - 2, 22], [10, 22], [10, 84], [-t.size - 2, 84]], holder);
      poly([[-20, 84], [40, 84], [40, 144], [-20, 144]], turret);
      break;
    case 'drill': {
      // Foret centré sur sa pointe : corps vers Z+, pointe conique (rr = rayon du foret).
      const rr = t.size / 2;
      poly([[0, 0], [rr * 0.6, -rr], [90, -rr], [90, rr], [rr * 0.6, rr]], '#b8bec4');
      poly([[90, -14], [130, -14], [130, 60], [90, 60]], holder);
      break;
    }
    case 'boring':
      // Barre parallèle à Z, plaquette qui pointe vers l'extérieur (outil intérieur).
      poly([[0, 0], [4, -3], [-1, -3]], insert);
      poly([[1, -1], [100, -1], [100, -t.size], [1, -t.size]], holder);
      poly([[100, -t.size - 10], [140, -t.size - 10], [140, 50], [100, 50]], turret);
      break;
  }
}

function rect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  if (h < 0) {
    y += h;
    h = -h;
  }
  g.fillRect(x, y, w, h);
}

function arrow(g: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
  const a = Math.atan2(y2 - y1, x2 - x1);
  g.beginPath();
  g.moveTo(x2, y2);
  g.lineTo(x2 - 8 * Math.cos(a - 0.4), y2 - 8 * Math.sin(a - 0.4));
  g.lineTo(x2 - 8 * Math.cos(a + 0.4), y2 - 8 * Math.sin(a + 0.4));
  g.closePath();
  g.fill();
}
