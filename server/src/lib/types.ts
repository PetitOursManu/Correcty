/**
 * Types partagés de l'API Correcty.
 */

/** Catégories normalisées, indépendantes du moteur qui a détecté l'erreur. */
export type Categorie =
  | "orthographe"
  | "grammaire"
  | "ponctuation"
  | "typographie"
  | "style"
  | "autre";

export type SourceErreur = "languagetool" | "llm";

/** Erreur ou suggestion normalisée, renvoyée par /api/check et /api/analyze. */
export interface ErreurTexte {
  id: string;
  offset: number;
  length: number;
  message: string;
  shortMessage: string;
  category: Categorie;
  /** Libellé lisible de la catégorie d'origine (ex. « Fautes de frappe possibles »). */
  categoryLabel: string;
  ruleId: string;
  replacements: string[];
  source: SourceErreur;
}

export interface LangueDetectee {
  code: string;
  name: string;
  /** Présent si la langue a été détectée automatiquement. */
  detected?: { code: string; name: string; confidence?: number };
}

export interface ResultatVerification {
  language: LangueDetectee;
  errors: ErreurTexte[];
}
