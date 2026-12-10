/**
 * Vue de dessus du tour, en 2D (plan XZ) : mandrin, brut, outil et arrosage.
 * Z horizontal (mandrin à gauche, Z+ vers la droite), X vertical.
 * Avec la tourelle devant, l'outil est du côté de l'opérateur, donc en bas
 * de la vue : X+ pointe vers le bas (manuel p. 1-3, figure des deux tourelles).
 */
import { useEffect, useRef } from 'react';
import type { Machine } from '../machine/machine';
import { useMachine } from './useMachine';

export function View2D({ m }: { m: Machine }) {
  const s = useMachine(m);
  const canvas = useRef<HTMLCanvasElement>(null);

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
    draw(g, w, h, m);
  });

  return (
    <div className="view2d">
      <canvas ref={canvas} aria-label="Vue de dessus du tour" />
      <div className="view-legend">
        Vue de dessus · tourelle {m.settings.turret === 'front' ? 'devant' : 'derrière'} · X+ vers{' '}
        {m.settings.xPlusDown ? 'le bas (vous)' : 'le haut'}
        {s.crash && <span className="alert"> · CONTACT</span>}
      </div>
    </div>
  );
}

function draw(g: CanvasRenderingContext2D, w: number, h: number, m: Machine) {
  const st = m.settings;
  const s = m.state;
  // Fenêtre monde (mm) : Z horizontal, rayon vertical.
  const zLo = -st.chuckLength - 70;
  const zHi = st.zMax + 30;
  // Côté outil (X+) : toute la course ; côté opposé : juste le mandrin.
  const rTool = st.xMaxDia / 2 + 25;
  const rFar = st.chuckDia / 2 + 35;
  const scale = Math.min(w / (zHi - zLo), h / (rTool + rFar));
  const ox = (w - (zHi - zLo) * scale) / 2 - zLo * scale;
  const sign0 = st.xPlusDown ? 1 : -1;
  const oy = sign0 > 0 ? rFar * scale : h - rFar * scale;
  const sign = st.xPlusDown ? 1 : -1; // côté de X+ à l'écran
  const X = (z: number) => ox + z * scale;
  const Y = (r: number) => oy + sign * r * scale;

  g.clearRect(0, 0, w, h);
  g.fillStyle = '#20262d';
  g.fillRect(0, 0, w, h);

  // Banc / glissières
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

  // Brut cylindrique (bandes pour montrer la rotation)
  const r = st.stockDia / 2;
  const grad = g.createLinearGradient(0, oy - r * scale, 0, oy + r * scale);
  grad.addColorStop(0, '#7d8790');
  grad.addColorStop(0.45, '#e5e9ec');
  grad.addColorStop(1, '#6e7881');
  g.fillStyle = grad;
  rect(g, X(0), oy - r * scale, st.stockStickout * scale, 2 * r * scale);
  if (s.spindle.actualRpm > 1) {
    g.strokeStyle = 'rgba(40,50,60,0.35)';
    g.lineWidth = 1;
    const off = (s.spindle.angle / 360) * 2 * r;
    for (let y = -r + (off % 8); y < r; y += 8) {
      g.beginPath();
      g.moveTo(X(0), oy + y * scale);
      g.lineTo(X(st.stockStickout), oy + y * scale);
      g.stroke();
    }
  }

  // Outil : pointe en (z, x/2), plaquette et porte-outil du côté X+
  const tz = X(s.pos.z);
  const tr = Y(s.pos.x / 2);
  const out = sign; // direction écran vers « plus loin de l'axe »
  g.fillStyle = '#c3a24a';
  g.beginPath();
  g.moveTo(tz, tr);
  g.lineTo(tz + 14 * scale, tr + out * 9 * scale);
  g.lineTo(tz + 8 * scale, tr + out * 18 * scale);
  g.closePath();
  g.fill();
  g.fillStyle = '#5b6672';
  rect(g, tz + 4 * scale, tr + out * 14 * scale, 22 * scale, out * 70 * scale);
  g.fillStyle = '#3c4650';
  rect(g, tz - 10 * scale, tr + out * 84 * scale, 60 * scale, out * 60 * scale);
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
      g.moveTo(tz + 30 * scale, tr + out * 60 * scale);
      g.lineTo(tz + k * 4, tr + out * 2);
      g.stroke();
    }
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
