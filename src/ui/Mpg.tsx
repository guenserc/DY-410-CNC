/**
 * Manivelle électronique (MPG), boîtier à main séparé (manuel p. 2-2, « MPG »).
 * Elle n'agit que si la touche MPG du pupitre est allumée.
 * Un tour = 100 crans ; chaque cran déplace l'axe choisi d'un incrément (x1, x10, x100).
 */
import { capture } from './explain';
import { useRef } from 'react';
import type { Machine } from '../machine/machine';
import { useMachine } from './useMachine';

const DETENTS = 100;

export function Mpg({ m }: { m: Machine }) {
  const s = useMachine(m);
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<number | null>(null);
  const acc = useRef(0);
  const rot = useRef(0);

  const angleOf = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
  };

  const onMove = (e: React.PointerEvent) => {
    if (last.current === null) return;
    const a = angleOf(e);
    let d = a - last.current;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    last.current = a;
    rot.current += d;
    acc.current += d;
    const step = 360 / DETENTS;
    while (Math.abs(acc.current) >= step) {
      const dir = acc.current > 0 ? 1 : -1;
      acc.current -= dir * step;
      m.mpgClick(dir);
    }
    if (ref.current) ref.current.style.setProperty('--rot', `${rot.current}deg`);
  };

  return (
    <div className={`mpg${s.jog.mpg ? ' active' : ''}`}>
      <div className="mpg-title">MPG {s.jog.mpg ? '' : '(touche MPG éteinte)'}</div>
      <div className="mpg-axes" role="radiogroup" aria-label="Axe de la manivelle">
        {(['X', 'Z', null] as const).map((ax) => (
          <button
            key={ax ?? 'off'}
            type="button"
            className={s.jog.mpgAxis === ax ? 'sel' : ''}
            onClick={() => m.setMpgAxis(ax)}
          >
            {ax ?? 'OFF'}
          </button>
        ))}
      </div>
      <div
        ref={ref}
        className="mpg-wheel"
        onPointerDown={(e) => {
          e.preventDefault();
          capture(e);
          last.current = angleOf(e);
        }}
        onPointerMove={onMove}
        onPointerUp={() => (last.current = null)}
        onPointerCancel={() => (last.current = null)}
        onWheel={(e) => m.mpgClick(e.deltaY < 0 ? 1 : -1)}
      >
        <div className="mpg-dial">
          <span className="mpg-knob" />
        </div>
      </div>
      <div className="mpg-mult">x{s.jog.mult}</div>
    </div>
  );
}
