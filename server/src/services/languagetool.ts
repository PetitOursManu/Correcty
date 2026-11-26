/**
 * Client HTTP pour le serveur LanguageTool (API /v2).
 * Tous les appels ont un timeout : un LanguageTool bloqué ne doit pas bloquer l'app.
 */
import { LanguageToolError } from "../lib/errors.js";
import { normaliserReponse, type LtResponse } from "../lib/normalize.js";
import type { ResultatVerification } from "../lib/types.js";

export interface LanguageToolClient {
  check(text: string, language: string): Promise<ResultatVerification>;
  ping(): Promise<boolean>;
}

export interface OptionsLanguageTool {
  baseUrl: string;
  timeoutMs: number;
  /** Injection de fetch pour les tests. */
  fetchImpl?: typeof fetch;
}

/** Variante préférée quand la langue est détectée automatiquement. */
const VARIANTES_PREFEREES = "fr-FR,en-US,de-DE,pt-PT,ca-ES";

export function createLanguageToolClient(options: OptionsLanguageTool): LanguageToolClient {
  const base = options.baseUrl.replace(/\/+$/, "");
  const doFetch = options.fetchImpl ?? fetch;

  return {
    async check(text, language) {
      const corps = new URLSearchParams({ text, language });
      if (language === "auto") corps.set("preferredVariants", VARIANTES_PREFEREES);

      let reponse: Response;
      try {
        reponse = await doFetch(`${base}/v2/check`, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body: corps,
          signal: AbortSignal.timeout(options.timeoutMs),
        });
      } catch (err) {
        const timeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
        throw new LanguageToolError(
          timeout
            ? "Le service de correction a mis trop de temps à répondre."
            : "Le service de correction est injoignable.",
        );
      }

      if (!reponse.ok) {
        // LanguageTool renvoie 400 pour une langue inconnue : on le signale clairement.
        if (reponse.status === 400) {
          throw new LanguageToolError("Requête refusée par le service de correction (langue non prise en charge ?).", 400);
        }
        throw new LanguageToolError(undefined, reponse.status);
      }

      const json = (await reponse.json()) as LtResponse;
      return normaliserReponse(json, text.length);
    },

    async ping() {
      try {
        const reponse = await doFetch(`${base}/v2/languages`, {
          signal: AbortSignal.timeout(Math.min(options.timeoutMs, 3000)),
        });
        return reponse.ok;
      } catch {
        return false;
      }
    },
  };
}
