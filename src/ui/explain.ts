import type React from 'react';
/**
 * Mode « Découverte » pour les débutants : quand il est actif, toucher une commande
 * affiche ce qu'elle fait (avec la page du manuel) au lieu de l'actionner.
 */
import { createContext, useContext } from 'react';

export interface Explain {
  on: boolean;
  show: (text: string) => void;
}

export const ExplainContext = createContext<Explain>({ on: false, show: () => undefined });
export const useExplain = () => useContext(ExplainContext);

/** Capture le pointeur (le doigt peut glisser hors de la touche) sans planter si c'est impossible. */
export function capture(e: React.PointerEvent) {
  try {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  } catch {
    /* pointeur synthétique ou déjà relâché */
  }
}
