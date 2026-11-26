/**
 * Contrat commun à tous les fournisseurs LLM. Les routes et la logique métier
 * ne dépendent que de cette interface, jamais d'un SDK particulier.
 */

export type NomFournisseur = "openrouter" | "openai-compatible" | "anthropic";

export interface RequeteLlm {
  /** Consignes système (règles strictes de reformulation). */
  system: string;
  /** Message utilisateur (contient le texte à traiter, balisé). */
  user: string;
  maxTokens: number;
}

export interface FournisseurLlm {
  readonly nom: NomFournisseur;
  readonly modele: string;
  /** Renvoie le texte brut produit par le modèle. Lève une LlmError en cas d'échec. */
  complete(requete: RequeteLlm): Promise<string>;
}

/** Nature de l'échec, pour afficher un message utile sans exposer de détails internes. */
export type TypeErreurLlm =
  | "timeout"
  | "auth"
  | "quota"
  | "rate_limit"
  | "config"
  | "refusal"
  | "truncated"
  | "invalid_response"
  | "unavailable";

const MESSAGES: Record<TypeErreurLlm, string> = {
  timeout: "Le service de reformulation a mis trop de temps à répondre.",
  auth: "La clé API du fournisseur LLM a été refusée (vérifiez LLM_API_KEY).",
  quota: "Crédit ou quota du fournisseur LLM épuisé.",
  rate_limit: "Trop de requêtes vers le fournisseur LLM, réessayez dans un instant.",
  config: "Requête refusée par le fournisseur LLM (modèle ou paramètres invalides, vérifiez LLM_MODEL).",
  refusal: "Le modèle a refusé de traiter ce texte.",
  truncated: "La réponse du modèle a été tronquée (texte trop long ou LLM_MAX_TOKENS trop bas).",
  invalid_response: "La réponse du modèle est inexploitable.",
  unavailable: "Le service de reformulation est momentanément indisponible.",
};

export class LlmError extends Error {
  constructor(
    public readonly kind: TypeErreurLlm,
    /** Code HTTP renvoyé par le fournisseur, pour le journal uniquement. */
    public readonly upstreamStatus?: number,
  ) {
    super(MESSAGES[kind]);
    this.name = "LlmError";
  }
}
