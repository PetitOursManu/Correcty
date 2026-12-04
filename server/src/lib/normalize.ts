/**
 * Normalisation des réponses LanguageTool (/v2/check) vers le format Correcty.
 */
import { createHash } from "node:crypto";
import type { Categorie, ErreurTexte, LangueDetectee, ResultatVerification } from "./types.js";

/** Sous-ensemble de la réponse LanguageTool qui nous intéresse. */
export interface LtMatch {
  message: string;
  shortMessage?: string;
  offset: number;
  length: number;
  replacements?: { value?: string }[];
  rule?: {
    id?: string;
    subId?: string;
    description?: string;
    issueType?: string;
    category?: { id?: string; name?: string };
  };
}

export interface LtResponse {
  language?: {
    name?: string;
    code?: string;
    detectedLanguage?: { name?: string; code?: string; confidence?: number };
  };
  matches?: LtMatch[];
}

/** Nombre maximal de remplacements proposés par erreur (LanguageTool peut en renvoyer des dizaines). */
export const MAX_REMPLACEMENTS = 5;

/**
 * Correspondance catégorie LanguageTool → catégorie Correcty.
 * Comprend les catégories génériques (règles Java) et celles du module français
 * (fichiers rules/fr/grammar.xml et style.xml de LanguageTool 6.8).
 */
const PAR_CATEGORIE: Record<string, Categorie> = {
  // Orthographe
  TYPOS: "orthographe",
  MISSPELLING: "orthographe",
  SPELLING: "orthographe",
  MULTITOKEN_SPELLING: "orthographe",
  CASING: "orthographe",
  CAT_MAJUSCULES: "orthographe",
  // Grammaire
  GRAMMAR: "grammaire",
  CAT_GRAMMAIRE: "grammaire",
  AGREEMENT: "grammaire",
  CONFUSED_WORDS: "grammaire",
  CAT_HOMONYMES_PARONYMES: "grammaire",
  CAT_ELISION: "grammaire",
  CAT_REGLES_DE_BASE: "grammaire",
  // Ponctuation
  PUNCTUATION: "ponctuation",
  PONCTUATION_POINT: "ponctuation",
  PONCTUATION_VIRGULE: "ponctuation",
  PONCTUATION_STYLE_OS: "ponctuation",
  // Typographie
  TYPOGRAPHY: "typographie",
  CAT_TYPOGRAPHIE: "typographie",
  // Style
  STYLE: "style",
  REDUNDANCY: "style",
  REPETITIONS: "style",
  REPETITIONS_STYLE: "style",
  COLLOQUIALISMS: "style",
  CAT_PLEONASMES: "style",
  CAT_ANGLICISMES_FOREIGN_TERMS: "style",
  CAT_ARCHAISMES: "style",
  CAT_CALQUES: "style",
  CAT_REGIONALISMES: "style",
  CAT_TOURS_CRITIQUES: "style",
  CAT_MARQUES_DE_COMMERCE: "style",
};

/** Repli par motif pour les catégories inconnues (nouvelles versions de LanguageTool). */
const PAR_MOTIF: [RegExp, Categorie][] = [
  [/TYPOS|SPELL|ORTHO|MAJUSC|CASING/, "orthographe"],
  [/PONCT|PUNCT/, "ponctuation"],
  [/TYPOGRAPH/, "typographie"],
  [/GRAMM|AGREEMENT|ACCORD|CONJUG|HOMONYM|PARONYM|CONFUS/, "grammaire"],
  [/STYLE|REDUND|REPET|PLEONAS|ANGLICIS|REGISTR/, "style"],
];

/** Correspondance issueType (norme LQA) → catégorie Correcty, utilisée en repli. */
const PAR_TYPE: Record<string, Categorie> = {
  misspelling: "orthographe",
  grammar: "grammaire",
  typographical: "typographie",
  whitespace: "typographie",
  style: "style",
  register: "style",
  duplication: "style",
  inconsistency: "style",
  locale_violation: "orthographe",
};

export function categoriser(match: LtMatch): Categorie {
  const idCategorie = match.rule?.category?.id?.toUpperCase();
  if (idCategorie) {
    const connue = PAR_CATEGORIE[idCategorie];
    if (connue) return connue;
    const motif = PAR_MOTIF.find(([re]) => re.test(idCategorie));
    if (motif) return motif[1];
  }
  const type = match.rule?.issueType?.toLowerCase();
  if (type && PAR_TYPE[type]) return PAR_TYPE[type];
  // Règles d'espacement rangées dans MISC (ex. FRENCH_WHITESPACE : « ici! »).
  if (/WHITESPACE|ESPACE/.test(match.rule?.id?.toUpperCase() ?? "")) return "typographie";
  return "autre";
}

/** Identifiant stable et court : même erreur au même endroit = même id. */
export function idErreur(source: string, ruleId: string, offset: number, length: number): string {
  return createHash("sha1").update(`${source}:${ruleId}:${offset}:${length}`).digest("hex").slice(0, 12);
}

export function normaliserMatch(match: LtMatch, longueurTexte: number): ErreurTexte | null {
  const { offset, length } = match;
  // On écarte les correspondances aux offsets incohérents plutôt que de casser l'interface.
  if (!Number.isInteger(offset) || !Number.isInteger(length)) return null;
  if (offset < 0 || length < 0 || offset + length > longueurTexte) return null;

  const ruleId = match.rule?.subId ? `${match.rule.id}[${match.rule.subId}]` : (match.rule?.id ?? "INCONNU");

  // Remplacements uniques, non vides, limités en nombre.
  const remplacements = [
    ...new Set((match.replacements ?? []).map((r) => r.value ?? "").filter((v) => v.length > 0)),
  ].slice(0, MAX_REMPLACEMENTS);

  return {
    id: idErreur("languagetool", ruleId, offset, length),
    offset,
    length,
    message: match.message ?? "",
    shortMessage: match.shortMessage || match.rule?.description || "",
    category: categoriser(match),
    categoryLabel: match.rule?.category?.name ?? "",
    ruleId,
    replacements: remplacements,
    source: "languagetool",
  };
}

export function normaliserReponse(reponse: LtResponse, longueurTexte: number): ResultatVerification {
  const lang = reponse.language;
  const language: LangueDetectee = {
    code: lang?.code ?? "",
    name: lang?.name ?? "",
  };
  if (lang?.detectedLanguage?.code) {
    language.detected = {
      code: lang.detectedLanguage.code,
      name: lang.detectedLanguage.name ?? "",
      confidence: lang.detectedLanguage.confidence,
    };
  }

  const errors = (reponse.matches ?? [])
    .map((m) => normaliserMatch(m, longueurTexte))
    .filter((e): e is ErreurTexte => e !== null)
    .sort((a, b) => a.offset - b.offset || a.length - b.length);

  return { language, errors };
}
