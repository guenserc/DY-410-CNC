/** Pictogrammes des touches, redessinés d'après la photo du pupitre. */
const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' as const };

export const Cw = () => (
  <svg viewBox="0 0 32 32" className="ico">
    <path d="M22 7 A11 11 0 1 0 26 16" {...S} />
    <path d="M18 4 L23 7 L19 11" {...S} />
  </svg>
);

export const Ccw = () => (
  <svg viewBox="0 0 32 32" className="ico">
    <path d="M10 25 A11 11 0 1 0 6 16" {...S} />
    <path d="M14 28 L9 25 L13 21" {...S} />
  </svg>
);

export const Faucet = () => (
  <svg viewBox="0 0 32 32" className="ico">
    <path d="M4 12 H18 Q24 12 24 18 V20 H20 V18 Q20 16 18 16 H4 Z" fill="currentColor" />
    <rect x="10" y="7" width="4" height="5" fill="currentColor" />
    <rect x="7" y="5" width="10" height="3" rx="1" fill="currentColor" />
    <path d="M22 24 v3 M20 26 v3 M24 26 v3" {...S} strokeWidth={1.6} />
  </svg>
);

export const Mist = () => (
  <svg viewBox="0 0 32 32" className="ico small">
    <path d="M6 10 H22 V24" {...S} />
    <path d="M18 27 h8 M17 30 h10" {...S} strokeWidth={1.4} strokeDasharray="1.5 2" />
  </svg>
);

export const Mpg = () => (
  <svg viewBox="0 0 32 32" className="ico small">
    <circle cx="16" cy="16" r="11" {...S} />
    <path d="M9 18 L16 10 L23 18 Z M9 21 H23" {...S} strokeWidth={2} />
  </svg>
);

export const TurtleRabbit = () => (
  <svg viewBox="0 0 40 40" className="ico tr">
    {/* tortue (lent) */}
    <path d="M7 15 Q12 5 22 8 Q30 10 31 15 Z" fill="currentColor" />
    <path d="M30 12 q5 -1 5 2" fill="none" stroke="currentColor" strokeWidth="2" />
    <rect x="5" y="17.5" width="30" height="2.2" fill="currentColor" />
    {/* lièvre (rapide) */}
    <path d="M6 33 Q10 25 20 26 Q26 24 30 22 L36 21 L33 26 Q29 30 22 31 L14 34 Z" fill="currentColor" />
    <path d="M30 22 l3 -5 M31 23 l5 -3" stroke="currentColor" strokeWidth="2" />
  </svg>
);

export const EstopArrows = () => (
  <svg viewBox="0 0 100 100" className="estop-arrows">
    {[0, 90, 180, 270].map((a) => (
      <g key={a} transform={`rotate(${a} 50 50)`}>
        <path d="M50 18 A32 32 0 0 1 78 34" fill="none" stroke="#f3e6d0" strokeWidth="7" />
        <path d="M84 30 L78 44 L70 31 Z" fill="#f3e6d0" />
      </g>
    ))}
  </svg>
);
