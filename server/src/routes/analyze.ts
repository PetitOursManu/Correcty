/**
 * POST /api/analyze : vérification LanguageTool + suggestions de style du LLM,
 * fusionnées au même format. LanguageTool est indispensable ; le LLM est un plus :
 * s'il échoue, on renvoie quand même les résultats de LanguageTool.
 */
import { Router } from "express";
import type { Config } from "../config.js";
import { fusionnerErreurs } from "../lib/dedupe.js";
import type { ErreurTexte } from "../lib/types.js";
import type { LanguageToolClient } from "../services/languagetool.js";
import { LlmError, type ServiceLlm } from "../services/llm/index.js";
import { suggestionsStyle } from "../services/llm/tasks.js";
import { schemaCheck } from "./schemas.js";

export function analyzeRouter(config: Config, lt: LanguageToolClient, llm: ServiceLlm): Router {
  const router = Router();
  const schema = schemaCheck(config.MAX_TEXT_LENGTH);

  router.post("/analyze", async (req, res) => {
    const { text, language } = schema.parse(req.body);
    res.locals.textLength = text.length;

    const etat = llm.etat();
    const llmActif = etat.status === "ok" || etat.status === "unavailable";

    // Les deux appels partent en parallèle.
    const [resLt, resLlm] = await Promise.allSettled([
      lt.check(text, language),
      llmActif ? suggestionsStyle(llm, text, config.LLM_MAX_TOKENS, config.LLM_CONTEXTE) : Promise.resolve<ErreurTexte[]>([]),
    ]);

    if (resLt.status === "rejected") throw resLt.reason;

    let suggestions: ErreurTexte[] = [];
    let infoLlm: { status: string; message?: string };
    if (etat.status === "misconfigured") {
      infoLlm = {
        status: "disabled",
        message: "Suggestions de style indisponibles : configuration LLM incomplète sur le serveur. Correction seule.",
      };
    } else if (!llmActif) {
      infoLlm = { status: "disabled", message: "Suggestions de style désactivées : correction seule." };
    } else if (resLlm.status === "fulfilled") {
      suggestions = resLlm.value;
      infoLlm = { status: "ok" };
    } else {
      const err = resLlm.reason instanceof LlmError ? resLlm.reason : new LlmError("unavailable");
      infoLlm = { status: "unavailable", message: `${err.message} Seule la correction orthographique est affichée.` };
    }

    res.json({
      language: resLt.value.language,
      errors: fusionnerErreurs(resLt.value.errors, suggestions),
      llm: infoLlm,
    });
  });

  return router;
}
