/**
 * Clavier PC utilisé comme sur la machine : touches de fonction et raccourcis
 * du manuel (p. 2-5 à 2-8, « Keyboard Jog Panel » et « Hot Keys »).
 */
import { useEffect } from 'react';
import type { Axis, Dir, Machine } from '../machine/machine';
import { openMdi } from '../machine/screens';

const ARROWS: Record<string, [Axis, Dir]> = {
  ArrowUp: ['X', 1],
  ArrowDown: ['X', -1],
  ArrowLeft: ['Z', -1],
  ArrowRight: ['Z', 1],
};

export function useKeyboard(m: Machine, enabled: boolean, onFunctionKey: (n: number) => void) {
  useEffect(() => {
    if (!enabled) return;
    const down = (e: KeyboardEvent) => {
      const k = e.key;
      const fn = /^F(\d{1,2})$/.exec(k);
      let handled = true;
      // Dans un champ de saisie (MDI, table d'outils…), les touches simples servent à taper :
      // seuls F1-F10, Échap et les raccourcis Alt/Ctrl restent actifs (sauf flèches en jog clavier, p. 2-7).
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (typing && !fn && k !== 'Escape' && !e.altKey && !e.ctrlKey && !(m.state.jog.keyboardPanel && ARROWS[k])) return;
      // Dans l'éditeur de programme (F6 Edit), Ctrl+A, Ctrl+C, Ctrl+V… servent au texte : seuls F1-F10 et Échap restent actifs.
      if (e.target instanceof HTMLTextAreaElement && !fn && k !== 'Escape') return;

      if (fn && e.ctrlKey) m.aux(Number(fn[1]));
      else if (fn && Number(fn[1]) <= 10) onFunctionKey(Number(fn[1]));
      else if (k === 'Escape') m.escape();
      else if (k === ' ' && !e.ctrlKey && !e.altKey) m.feedHoldPress();
      else if (e.altKey && !e.ctrlKey) {
        switch (k.toLowerCase()) {
          case 's': m.cycleStart(); break;
          case 'j': m.toggleKeyboardPanel(); break;
          case 'd': m.toggleDroMachine(); break;
          case 'w': m.toggleMpg(); break;
          case 'm': if (!m.busy) openMdi(m); break;
          case '+': case '=': if (!m.busy) m.selectWcs(m.state.activeWcs + 1); break;
          case '-': if (!m.busy) m.selectWcs(m.state.activeWcs - 1); break;
          case '1': case '2': case '3': case '4': case '5': case '6': if (!m.busy) m.selectWcs(Number(k) - 1); break;
          case 'v': m.showPopup(`Software version : ${m.settings.softwareVersion}\n(réglage du simulateur ; manuel p. 2-8)`); break;
          default: handled = false;
        }
      } else if (e.ctrlKey && !e.altKey) {
        switch (k.toLowerCase()) {
          case 'a': m.spindleAutoMan(); break;
          case 's': m.spindleStart(); break;
          case 'q': m.spindleStop(); break;
          case 'c': m.spindleDir('cw'); break;
          case 'w': m.spindleDir('ccw'); break;
          case 'm': m.coolantAutoMan(); break;
          case 'n': m.coolantFlood(); break;
          case 'k': m.coolantMist(); break;
          case 't': m.toolCheck(); break;
          case 'i': m.toggleIncr(); break;
          case 'f': m.toggleFast(); break;
          case 'b': m.toggleSingleBlock(); break;
          case 'd': m.toggleDtg(); break;
          case '+': case '=': m.setFeedOverride(m.state.feedOverride + 1); break;
          case '-': m.setFeedOverride(m.state.feedOverride - 1); break;
          case '>': case '.': m.spindlePlus(); break;
          case '<': case ',': m.spindleMinus(); break;
          default: handled = false;
        }
      } else if (m.state.jog.keyboardPanel && ARROWS[k]) {
        if (!e.repeat) m.jogPress(...ARROWS[k]);
      } else if (m.state.jog.keyboardPanel && k === 'Insert') m.stepMult(1);
      else if (m.state.jog.keyboardPanel && k === 'Delete') m.stepMult(-1);
      else handled = false;

      if (handled) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      const a = ARROWS[e.key];
      if (a) m.jogRelease(...a);
    };
    // Sécurité : si la fenêtre perd le focus, on arrête le jog continu.
    const blur = () => m.state.held && m.jogRelease(m.state.held.axis, m.state.held.dir);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [m, enabled, onFunctionKey]);
}
