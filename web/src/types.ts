/** Types de l'API Correcty (miroir de server/src/lib/types.ts). */

export type Categorie = "orthographe" | "grammaire" | "ponctuation" | "typographie" | "style" | "autre";

export interface ErreurTexte {
  id: string;
  offset: number;
  length: number;
  message: string;
  shortMessage: string;
  category: Categorie;
  categoryLabel: string;
  ruleId: string;
  replacements: string[];
  source: "languagetool" | "llm";
}

export interface EtatLlm {
  status: "disabled" | "misconfigured" | "ok" | "unavailable";
  provider?: string;
  model?: string;
  reason?: string;
}

export interface ConfigApp {
  maxTextLength: number;
  modes: ModeReformulation[];
  llm: EtatLlm;
}

export interface ResultatCheck {
  language: { code: string; name: string };
  errors: ErreurTexte[];
}

export interface ResultatAnalyse extends ResultatCheck {
  llm: { status: string; message?: string };
}

export type ModeReformulation = "corriger" | "clair" | "falc" | "formel" | "amical" | "concis";

export interface SegmentDiff {
  type: "equal" | "added" | "removed";
  value: string;
}

export interface ResultatReformulation {
  original: string;
  rewritten: string;
  mode: ModeReformulation;
  diff: SegmentDiff[];
  warnings: string[];
}
