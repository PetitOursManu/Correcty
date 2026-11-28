/**
 * Adaptateur pour toute API au format « chat completions » d'OpenAI :
 * OpenRouter, Mistral, OpenAI, Ollama, vLLM, LocalAI…
 */
import OpenAI from "openai";
import { LlmError, type FournisseurLlm, type NomFournisseur } from "./types.js";

export interface OptionsOpenAiCompatible {
  nom: Extract<NomFournisseur, "openrouter" | "openai-compatible">;
  modele: string;
  apiKey?: string;
  baseUrl: string;
  timeoutMs: number;
  effort?: string;
  /** OpenRouter uniquement : politique de conservation des données chez les fournisseurs. */
  dataCollection?: "allow" | "deny";
  /** Injection d'un client pour les tests. */
  client?: Pick<OpenAI, "chat">;
}

export const URL_OPENROUTER = "https://openrouter.ai/api/v1";

/** Traduit les erreurs du SDK en LlmError (sans jamais propager le message brut). */
export function convertirErreurOpenAi(err: unknown): LlmError {
  if (err instanceof LlmError) return err;
  if (err instanceof OpenAI.APIConnectionTimeoutError) return new LlmError("timeout");
  if (err instanceof OpenAI.APIConnectionError) return new LlmError("unavailable");
  if (err instanceof OpenAI.AuthenticationError || err instanceof OpenAI.PermissionDeniedError) {
    return new LlmError("auth", err.status);
  }
  if (err instanceof OpenAI.RateLimitError) return new LlmError("rate_limit", 429);
  if (err instanceof OpenAI.NotFoundError || err instanceof OpenAI.BadRequestError) {
    return new LlmError("config", err.status);
  }
  if (err instanceof OpenAI.APIError) {
    // 402 = crédit insuffisant chez OpenRouter.
    return new LlmError(err.status === 402 ? "quota" : "unavailable", err.status);
  }
  const nom = (err as Error)?.name;
  if (nom === "TimeoutError" || nom === "AbortError") return new LlmError("timeout");
  return new LlmError("unavailable");
}

export function createOpenAiCompatible(options: OptionsOpenAiCompatible): FournisseurLlm {
  const estOpenRouter = options.nom === "openrouter";
  const client =
    options.client ??
    new OpenAI({
      // Certains serveurs locaux (Ollama) n'exigent pas de clé, mais le SDK en veut une.
      apiKey: options.apiKey ?? "sans-cle",
      baseURL: options.baseUrl,
      timeout: options.timeoutMs,
      maxRetries: 1,
      // Attribution facultative chez OpenRouter : nom de l'app seulement, pas d'URL.
      defaultHeaders: estOpenRouter ? { "X-Title": "Correcty" } : undefined,
    });

  return {
    nom: options.nom,
    modele: options.modele,

    async complete({ system, user, maxTokens }) {
      const corps: Record<string, unknown> = {
        model: options.modele,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        max_tokens: maxTokens,
      };
      if (estOpenRouter) {
        // Paramètres propres à OpenRouter (routage et raisonnement unifiés).
        corps.provider = { data_collection: options.dataCollection ?? "deny" };
        if (options.effort === "none") corps.reasoning = { enabled: false };
        else if (options.effort) corps.reasoning = { effort: options.effort };
      } else if (options.effort) {
        corps.reasoning_effort = options.effort;
      }

      let reponse: OpenAI.ChatCompletion;
      try {
        reponse = await client.chat.completions.create(
          corps as unknown as OpenAI.ChatCompletionCreateParamsNonStreaming,
        );
      } catch (err) {
        throw convertirErreurOpenAi(err);
      }

      const choix = reponse.choices?.[0];
      if (!choix) throw new LlmError("invalid_response");
      if (choix.finish_reason === "content_filter" || choix.message?.refusal) {
        throw new LlmError("refusal");
      }
      if (choix.finish_reason === "length") throw new LlmError("truncated");

      const texte = choix.message?.content ?? "";
      if (texte.trim() === "") throw new LlmError("invalid_response");
      return texte;
    },
  };
}
