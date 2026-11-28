/**
 * Interface commune aux deux façons d'afficher les soulignements :
 * calque superposé (textarea) et CSS Custom Highlight API (zones éditables).
 */
import type { ErreurTexte } from "../../../web/src/types";

export interface Rendu {
  /** Affiche les erreurs ; `texte` est le contenu actuel du champ. */
  afficher(texte: string, erreurs: ErreurTexte[], activeId: string | null): void;
  /** Rectangle de l'erreur à l'écran (pour placer la carte de suggestion). */
  rectangle(erreur: ErreurTexte): DOMRect | null;
  /** Recalcule la position (défilement, redimensionnement). */
  repositionner(): void;
  detruire(): void;
}
