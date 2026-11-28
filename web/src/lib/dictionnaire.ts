/**
 * Dictionnaire personnel : mots (noms propres, sigles, termes métier) que
 * l'utilisateur ne veut plus voir signalés comme fautes d'orthographe.
 *
 * Il est conservé sur le poste (navigateur ou complément Office), jamais sur
 * le serveur : Correcty reste sans état. Seules les fautes d'orthographe sont
 * concernées ; une faute de grammaire sur le même mot reste signalée.
 */
import type { ErreurTexte } from "../types";

/** Longueur maximale d'un mot (au-delà, ce n'est plus un mot). */
export const LONGUEUR_MOT_MAX = 60;
/** Nombre maximal de mots conservés. */
export const TAILLE_DICTIONNAIRE_MAX = 2000;

/** Forme conservée d'un mot, ou null s'il ne peut pas entrer dans le dictionnaire. */
export function normaliserMot(mot: string): string | null {
  const propre = mot.normalize("NFC").trim();
  if (propre === "" || propre.length > LONGUEUR_MOT_MAX || /\s/.test(propre)) return null;
  return propre;
}

/** Le passage d'une erreur peut-il être ajouté au dictionnaire ? */
export function peutAjouterAuDictionnaire(erreur: ErreurTexte, extrait: string): boolean {
  return erreur.category === "orthographe" && normaliserMot(extrait) !== null;
}

/** Ajoute un mot (liste triée, sans doublon, limitée en taille). */
export function ajouterMot(mots: readonly string[], mot: string): string[] {
  const propre = normaliserMot(mot);
  if (propre === null || mots.includes(propre)) return [...mots];
  return [...mots, propre].sort((a, b) => a.localeCompare(b, "fr")).slice(0, TAILLE_DICTIONNAIRE_MAX);
}

/** Relit une liste stockée (valeurs inattendues écartées). */
export function lireMots(valeur: unknown): string[] {
  if (!Array.isArray(valeur)) return [];
  const mots = valeur.filter((m): m is string => typeof m === "string").map(normaliserMot);
  return [...new Set(mots.filter((m): m is string => m !== null))].slice(0, TAILLE_DICTIONNAIRE_MAX);
}

/** Retire les fautes d'orthographe portant sur un mot du dictionnaire. */
export function filtrerDictionnaire<T extends ErreurTexte>(erreurs: T[], texte: string, mots: ReadonlySet<string>): T[] {
  if (mots.size === 0) return erreurs;
  return erreurs.filter((e) => {
    if (e.category !== "orthographe") return true;
    const mot = normaliserMot(texte.slice(e.offset, e.offset + e.length));
    return mot === null || !mots.has(mot);
  });
}
