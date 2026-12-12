/**
 * Exercices guidés (phase 4) : une liste à choisir, puis un panneau flottant qui reste ouvert pendant que
 * l'élève manipule le pupitre (il ne bloque ni l'écran ni les touches). Contenu dans machine/exercises.ts.
 */
import { useState } from 'react';
import type { Machine } from '../machine/machine';
import { checkPart, CheckResult, Exercise, EXERCISES } from '../machine/exercises';
import { saveProgram } from '../machine/programs';
import * as J from '../machine/jobScreens';

/** Liste des exercices (dialogue). */
export function ExerciseList({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog help" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Exercices guidés">
        <h2>Exercices guidés</h2>
        <p className="dim">
          Chaque exercice charge un programme et vous guide pas à pas. Le panneau reste affiché pendant que vous utilisez le
          pupitre. Réglages conseillés : valeurs par défaut (brut Ø50, origine pièce sur la face, table d'outils pré-réglée).
        </p>
        <ol className="ex-list">
          {EXERCISES.map((ex) => (
            <li key={ex.id}>
              <button type="button" onClick={() => onPick(ex.id)}>
                <b>{ex.title}</b>
                <span className="dim"> · {ex.codes}</span>
                <br />
                <span>{ex.goal}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="dialog-actions">
          <span className="spacer" />
          <button type="button" onClick={onClose}>Fermer</button>
        </div>
      </div>
    </div>
  );
}

/** Panneau d'un exercice en cours. */
export function ExercisePanel({ m, id, onClose, onList }: { m: Machine; id: string; onClose: () => void; onList: () => void }) {
  const ex = EXERCISES.find((e) => e.id === id) as Exercise;
  const [done, setDone] = useState<boolean[]>(() => ex.steps.map(() => false));
  const [results, setResults] = useState<CheckResult[] | null>(null);
  const [folded, setFolded] = useState(false);

  /** Enregistre le programme de l'exercice et le sélectionne dans F2 Load Job (manuel p. 3-2). */
  const prepare = () => {
    if (m.jobRunning) {
      m.msg('Programme en cours : CYCLE CANCEL avant de préparer un exercice.', 'warn');
      return;
    }
    saveProgram(ex.file, ex.program, m.storage);
    m.update({ load: { ...m.state.load, selected: ex.file } });
    J.openLoad(m);
    m.msg(`Exercice : ${ex.file} est prêt dans F2 Load Job. F10 Accept pour le charger. [manuel p. 3-2]`, 'help');
  };

  const verify = () => {
    const s = m.state;
    setResults(checkPart(ex, s.stock, s.wcs[s.activeWcs], s.library));
  };

  return (
    <aside className={`ex-panel${folded ? ' folded' : ''}`} aria-label={`Exercice : ${ex.title}`}>
      <header>
        <b>{ex.title}</b>
        <span className="spacer" />
        <button type="button" onClick={() => setFolded(!folded)} title={folded ? 'Déplier' : 'Replier'}>{folded ? '▴' : '▾'}</button>
        <button type="button" onClick={onClose} title="Fermer l'exercice">✕</button>
      </header>
      {!folded && (
        <div className="ex-body">
          <p>{ex.goal}</p>
          <div className="row">
            <button type="button" className="primary" onClick={prepare}>Préparer le programme</button>
            <button type="button" onClick={verify}>Vérifier ma pièce</button>
            <button type="button" onClick={onList}>Autres exercices</button>
          </div>
          {results && (
            <ul className="ex-results">
              {results.map((r) => (
                <li key={r.label} className={r.ok ? 'ok' : 'ko'}>
                  {r.ok ? '✔' : '✘'} {r.label} : {r.measured}
                </li>
              ))}
              {results.every((r) => r.ok) && <li className="ok">Bravo, la pièce est conforme.</li>}
            </ul>
          )}
          <ol>
            {ex.steps.map((st, i) => (
              <li key={i} className={done[i] ? 'done' : ''}>
                <label>
                  <input type="checkbox" checked={done[i]} onChange={() => setDone(done.map((d, k) => (k === i ? !d : d)))} />
                  <span>
                    {st.text} <span className="src">[{st.src}]</span>
                  </span>
                </label>
              </li>
            ))}
          </ol>
          <p className="dim">
            <b>Pour aller plus loin :</b> {ex.more}
          </p>
        </div>
      )}
    </aside>
  );
}
