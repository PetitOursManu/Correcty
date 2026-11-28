/**
 * Sélection du fournisseur LLM selon la configuration, et suivi de son état.
 */
import { problemeConfigLlm, type Config } from "../../config.js";
import { logger } from "../../lib/logger.js";
import { createAnthropic } from "./anthropic.js";
import { createOpenAiCompatible, URL_OPENROUTER } from "./openaiCompatible.js";
import { LlmError, type FournisseurLlm, type RequeteLlm } from "./types.js";

export type EtatLlm = "disabled" | "misconfigured" | "ok" | "unavailable";

export interface ServiceLlm {
  /** Fournisseur actif, ou null si le LLM est désactivé ou mal configuré. */
  readonly fournisseur: FournisseurLlm | null;
  etat(): { status: EtatLlm; provider?: string; model?: string; reason?: string };
  /** Appel au modèle avec suivi de l'état (durée et erreurs journalisées, jamais le texte). */
  complete(requete: RequeteLlm, operation: string): Promise<string>;
}

/** Après un échec, l'état reste « unavailable » pendant ce délai (sauf succès entre-temps). */
const DUREE_INDISPONIBLE_MS = 2 * 60_000;

export function creerFournisseur(config: Config): FournisseurLlm | null {
  if (!config.ENABLE_LLM || problemeConfigLlm(config)) return null;
  const modele = config.LLM_MODEL as string;

  switch (config.LLM_PROVIDER) {
    case "anthropic":
      return createAnthropic({
        modele,
        apiKey: config.LLM_API_KEY,
        baseUrl: config.LLM_BASE_URL,
        timeoutMs: config.LLM_TIMEOUT_MS,
        // Certains modèles Claude refusent de désactiver leur raisonnement (erreur 400) :
        // « none » est donc ramené au niveau le plus bas accepté partout.
        effort: config.LLM_EFFORT === "none" ? "low" : config.LLM_EFFORT,
      });
    case "openrouter":
    case "openai-compatible":
      return createOpenAiCompatible({
        nom: config.LLM_PROVIDER,
        modele,
        apiKey: config.LLM_API_KEY,
        baseUrl: config.LLM_BASE_URL ?? URL_OPENROUTER,
        timeoutMs: config.LLM_TIMEOUT_MS,
        effort: config.LLM_EFFORT,
        dataCollection: config.OPENROUTER_DATA_COLLECTION,
      });
  }
}

export function createServiceLlm(config: Config, fournisseur = creerFournisseur(config)): ServiceLlm {
  const probleme = problemeConfigLlm(config);
  if (probleme) logger.warn("llm_mal_configure", { reason: probleme });
  let dernierEchec = 0;

  return {
    fournisseur,

    etat() {
      if (!config.ENABLE_LLM) return { status: "disabled" };
      if (!fournisseur) return { status: "misconfigured", reason: probleme ?? undefined };
      const indispo = Date.now() - dernierEchec < DUREE_INDISPONIBLE_MS;
      return { status: indispo ? "unavailable" : "ok", provider: fournisseur.nom, model: fournisseur.modele };
    },

    async complete(requete, operation) {
      if (!fournisseur) throw new LlmError("unavailable");
      const debut = Date.now();
      try {
        const texte = await fournisseur.complete(requete);
        dernierEchec = 0;
        logger.info("llm", { operation, provider: fournisseur.nom, durationMs: Date.now() - debut, ok: true });
        return texte;
      } catch (err) {
        const erreur = err instanceof LlmError ? err : new LlmError("unavailable");
        // Un refus ou une réponse tronquée concerne ce texte-là, pas la disponibilité du service.
        if (!["refusal", "truncated", "invalid_response"].includes(erreur.kind)) dernierEchec = Date.now();
        logger.warn("llm", {
          operation,
          provider: fournisseur.nom,
          durationMs: Date.now() - debut,
          ok: false,
          kind: erreur.kind,
          upstreamStatus: erreur.upstreamStatus,
        });
        throw erreur;
      }
    },
  };
}

export { LlmError } from "./types.js";
