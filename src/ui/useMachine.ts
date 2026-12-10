import { useSyncExternalStore } from 'react';
import type { Machine } from '../machine/machine';

/** Re-rend le composant à chaque changement d'état de la machine. */
export function useMachine(m: Machine) {
  useSyncExternalStore(m.subscribe, m.getVersion);
  return m.state;
}
