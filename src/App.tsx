/**
 * Assemblage de l'appli : écran de commande à gauche, pupitre à droite (comme sur la photo),
 * et sous l'écran la vue du tour, la manivelle MPG et la plaque des gammes de broche.
 */
import { useEffect, useMemo, useState } from 'react';
import { Machine } from './machine/machine';
import { loadSettings, saveSettings, Settings } from './machine/settings';
import { Panel } from './ui/Panel';
import { Screen, pressFunctionKey } from './ui/Screen';
import { View2D } from './ui/View2D';
import { Mpg } from './ui/Mpg';
import { MachineSide } from './ui/MachineSide';
import { SettingsDialog } from './ui/SettingsDialog';
import { HelpDialog } from './ui/HelpDialog';
import { ExerciseList, ExercisePanel } from './ui/Exercises';
import { useKeyboard } from './ui/useKeyboard';
import { ExplainContext } from './ui/explain';

const SEEN_HELP = 'dy410.seenHelp';

export default function App() {
  const m = useMemo(() => new Machine(loadSettings()), []);
  // Première visite : on ouvre l'aide « Premiers pas ».
  const [dialog, setDialog] = useState<'settings' | 'help' | 'exercises' | null>(() =>
    localStorage.getItem(SEEN_HELP) ? null : 'help',
  );
  /** Exercice guidé ouvert dans le panneau flottant (phase 4). */
  const [exercise, setExercise] = useState<string | null>(null);
  const [explainOn, setExplainOn] = useState(false);
  const [explainText, setExplainText] = useState<string | null>(null);
  const explain = useMemo(() => ({ on: explainOn, show: setExplainText }), [explainOn]);

  // Boucle de simulation : une mise à jour par image affichée.
  useEffect(() => {
    let last = performance.now();
    let raf = 0;
    const loop = (t: number) => {
      m.tick(Math.min(0.1, (t - last) / 1000));
      last = t;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [m]);

  useKeyboard(m, dialog === null, (n) => pressFunctionKey(m, n));

  const saveAndClose = (s: Settings) => {
    saveSettings(s);
    m.setSettings(s);
    setDialog(null);
  };

  const fullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  const closeHelp = () => {
    localStorage.setItem(SEEN_HELP, '1');
    setDialog(null);
  };

  return (
    <ExplainContext.Provider value={explain}>
    <div className={`app${explainOn ? ' explaining' : ''}`}>
      <header className="topbar">
        <span className="brand">DY 410 CNC · simulateur</span>
        <span className="disclaimer-short">Simulateur pédagogique indépendant, non affilié</span>
        <span className="spacer" />
        <button
          type="button"
          className={explainOn ? 'on' : ''}
          aria-pressed={explainOn}
          onClick={() => {
            setExplainOn(!explainOn);
            setExplainText(explainOn ? null : 'Mode Découverte : touchez une touche du pupitre pour savoir à quoi elle sert. Elle ne sera pas actionnée. Retouchez « Découverte » pour reprendre la main.');
          }}
        >
          Découverte
        </button>
        <button type="button" onClick={() => setDialog('exercises')}>Exercices</button>
        <button type="button" onClick={() => setDialog('help')}>Aide</button>
        <button type="button" onClick={() => setDialog('settings')}>Réglages</button>
        <button type="button" onClick={fullscreen} title="Plein écran">⛶</button>
      </header>
      <main className="layout">
        <section className="left">
          <div className="monitor">
            <Screen m={m} />
          </div>
          <div className="lathe-row">
            <View2D m={m} />
            <div className="side-tools">
              <Mpg m={m} />
              <MachineSide m={m} />
            </div>
          </div>
        </section>
        <aside className="right">
          <Panel m={m} />
        </aside>
      </main>
      {dialog === 'settings' && (
        <SettingsDialog
          value={m.settings}
          onSave={saveAndClose}
          onClose={() => setDialog(null)}
          onToolTable={(kind) => {
            m.resetToolTable(kind);
            setDialog(null);
          }}
        />
      )}
      {dialog === 'help' && <HelpDialog onClose={closeHelp} />}
      {dialog === 'exercises' && (
        <ExerciseList
          onClose={() => setDialog(null)}
          onPick={(id) => {
            setExercise(id);
            setDialog(null);
          }}
        />
      )}
      {exercise && <ExercisePanel key={exercise} m={m} id={exercise} onClose={() => setExercise(null)} onList={() => setDialog('exercises')} />}
      {explainOn && explainText && (
        <div className="explain-bubble" role="status" onClick={() => setExplainText(null)}>
          {explainText}
        </div>
      )}
    </div>
    </ExplainContext.Provider>
  );
}
