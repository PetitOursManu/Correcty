/**
 * Fusion des erreurs LanguageTool et des suggestions LLM.
 *
 * Règle : si une suggestion LLM chevauche une erreur LanguageTool, on garde
 * celle de LanguageTool (plus fiable et précise pour l'orthographe et la grammaire).
 * Entre deux suggestions LLM qui se chevauchent, on garde la première (le LLM
 * classe ses suggestions de la plus utile à la moins utile).
 */
import type { ErreurTexte } from "./types.js";

export function chevauchent(a: Pick<ErreurTexte, "offset" | "length">, b: Pick<ErreurTexte, "offset" | "length">): boolean {
  // Plages semi-ouvertes [offset, offset + length) ; une plage vide se traite comme un point.
  const finA = a.offset + Math.max(a.length, 1);
  const finB = b.offset + Math.max(b.length, 1);
  return a.offset < finB && b.offset < finA;
}

export function fusionnerErreurs(erreursLt: ErreurTexte[], suggestionsLlm: ErreurTexte[]): ErreurTexte[] {
  const retenues: ErreurTexte[] = [];
  for (const suggestion of suggestionsLlm) {
    const conflitLt = erreursLt.some((e) => chevauchent(e, suggestion));
    const conflitLlm = retenues.some((e) => chevauchent(e, suggestion));
    if (!conflitLt && !conflitLlm) retenues.push(suggestion);
  }
  return [...erreursLt, ...retenues].sort((a, b) => a.offset - b.offset || a.length - b.length);
}
