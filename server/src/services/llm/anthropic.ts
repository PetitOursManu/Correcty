/**
 * Adaptateur pour l'API Claude d'Anthropic (SDK officiel @anthropic-ai/sdk).
 */
import Anthropic from "@anthropic-ai/sdk";
import { LlmError, type FournisseurLlm } from "./types.js";

export interface OptionsAnthropic {
  modele: string;
  apiKey?: string;
  baseUrl?: string;
  timeoutMs: number;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  /** Injection d'un client pour les tests. */
  client?: Pick<Anthropic, "beta">;
}

/**
 * Modèles qui acceptent le repli automatique côté serveur : si le filtre de
 * sécurité refuse un texte (faux positif possible), Anthropic relance la même
 * requête sur un modèle de repli au lieu de renvoyer un refus.
 */
const MODELES_AVEC_REPLI = new Set([
  "claude-fable-5-2",
  "claude-fable-5-1",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-sonnet-5-5",
]);

export function convertirErreurAnthropic(err: unknown): LlmError {
  if (err instanceof LlmError) return err;
  if (err instanceof Anthropic.APIConnectionTimeoutError) return new LlmError("timeout");
  if (err instanceof Anthropic.APIConnectionError) return new LlmError("unavailable");
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return new LlmError("auth", err.status);
  }
  if (err instanceof Anthropic.RateLimitError) return new LlmError("rate_limit", 429);
  if (err instanceof Anthropic.NotFoundError || err instanceof Anthropic.BadRequestError) {
    return new LlmError("config", err.status);
  }
  if (err instanceof Anthropic.APIError) return new LlmError("unavailable", err.status);
  return new LlmError("unavailable");
}

export function createAnthropic(options: OptionsAnthropic): FournisseurLlm {
  const client =
    options.client ??
    new Anthropic({
      apiKey: options.apiKey,
      baseURL: options.baseUrl,
      timeout: options.timeoutMs,
      maxRetries: 1,
    });
  const avecRepli = MODELES_AVEC_REPLI.has(options.modele);

  return {
    nom: "anthropic",
    modele: options.modele,

    async complete({ system, user, maxTokens }) {
      let reponse: Anthropic.Beta.BetaMessage;
      try {
        reponse = await client.beta.messages.create({
          model: options.modele,
          max_tokens: maxTokens,
          system,
          messages: [{ role: "user", content: user }],
          ...(options.effort ? { output_config: { effort: options.effort } } : {}),
          ...(avecRepli ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
        });
      } catch (err) {
        throw convertirErreurAnthropic(err);
      }

      // Toujours vérifier la raison d'arrêt avant de lire le contenu.
      if (reponse.stop_reason === "refusal") throw new LlmError("refusal");
      if (reponse.stop_reason === "max_tokens") throw new LlmError("truncated");

      const texte = reponse.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
        .map((b) => b.text)
        .join("");
      if (texte.trim() === "") throw new LlmError("invalid_response");
      return texte;
    },
  };
}
