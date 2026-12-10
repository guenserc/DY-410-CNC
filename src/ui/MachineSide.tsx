/**
 * Éléments de la machine hors pupitre : plaque et sélecteur de gamme de broche,
 * porte du carter. Valeurs de gamme lues sur la plaque de la photo (L 25-380, M 75-1100, H 200-3000).
 * Le mécanisme réel de choix de gamme est inconnu : ici, un sélecteur manuel.
 */
import type { Machine } from '../machine/machine';
import type { Range } from '../machine/settings';
import { useMachine } from './useMachine';

export function MachineSide({ m }: { m: Machine }) {
  const s = useMachine(m);
  const ranges = m.settings.spindleRanges;
  return (
    <div className="machine-side">
      <table className="range-plate" aria-label="Plaque des gammes de broche">
        <thead>
          <tr>
            <th />
            <th>RPM</th>
            <th>max</th>
          </tr>
        </thead>
        <tbody>
          {(['L', 'M', 'H'] as Range[]).map((r) => (
            <tr key={r} className={s.spindle.range === r ? 'sel' : ''} onClick={() => m.setRange(r)}>
              <th>{r}</th>
              <td>{ranges[r].min}</td>
              <td className="red">{ranges[r].max}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="range-lever" role="radiogroup" aria-label="Gamme de broche">
        {(['L', 'M', 'H'] as Range[]).map((r) => (
          <button key={r} type="button" className={s.spindle.range === r ? 'sel' : ''} onClick={() => m.setRange(r)}>
            {r}
          </button>
        ))}
      </div>
      <button
        type="button"
        className={`door${s.doorOpen ? ' open' : ''}`}
        onClick={() => m.setDoor(!s.doorOpen)}
        title={m.settings.doorInterlock ? 'Verrouillage porte actif' : 'Verrouillage porte désactivé (réglage)'}
      >
        Porte {s.doorOpen ? 'ouverte' : 'fermée'}
        {!m.settings.doorInterlock && <span className="dim"> (sans verrou)</span>}
      </button>
    </div>
  );
}
