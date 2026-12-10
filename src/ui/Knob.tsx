/**
 * Potentiomètre FEEDRATE OVERRIDE : 0 à 200 %, 100 % en haut (manuel p. 2-2).
 * Se tourne en glissant le doigt autour du bouton ; double-tap = retour à 100 %.
 */
import { capture } from './explain';
import { useRef } from 'react';

const SWEEP = 135; // degrés de part et d'autre de la position 100 %

export function Knob({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const lastTap = useRef(0);

  const fromPointer = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    // angle mesuré depuis le haut, sens horaire positif
    let a = (Math.atan2(dx, -dy) * 180) / Math.PI;
    a = Math.max(-SWEEP, Math.min(SWEEP, a));
    onChange(Math.round(((a + SWEEP) / (2 * SWEEP)) * 200));
  };

  const angle = (value / 200) * 2 * SWEEP - SWEEP;
  return (
    <div
      ref={ref}
      className="knob"
      role="slider"
      aria-label="Correction d'avance"
      aria-valuemin={0}
      aria-valuemax={200}
      aria-valuenow={value}
      tabIndex={0}
      onPointerDown={(e) => {
        e.preventDefault();
        capture(e);
        const now = Date.now();
        if (now - lastTap.current < 300) onChange(100);
        else fromPointer(e);
        lastTap.current = now;
      }}
      onPointerMove={(e) => {
        if (e.buttons || e.pointerType === 'touch') {
          if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) fromPointer(e);
        }
      }}
      onWheel={(e) => onChange(Math.max(0, Math.min(200, value + (e.deltaY < 0 ? 5 : -5))))}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(Math.min(200, value + 5));
        if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(Math.max(0, value - 5));
      }}
    >
      <svg viewBox="0 0 100 100">
        <path d="M18 78 A42 42 0 1 1 82 78" fill="none" stroke="#fff" strokeWidth="3" opacity="0.9" />
        <line x1="50" y1="4" x2="50" y2="12" stroke="#222" strokeWidth="2.5" />
        <g transform={`rotate(${angle} 50 50)`}>
          <circle cx="50" cy="50" r="32" fill="#151515" stroke="#000" strokeWidth="2" />
          <circle cx="50" cy="50" r="26" fill="#222" />
          <rect x="48" y="22" width="4" height="22" rx="1" fill="#eee" />
        </g>
      </svg>
    </div>
  );
}
