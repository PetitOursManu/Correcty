/**
 * POST /api/rewrite : reformulation par le LLM selon un mode, avec diff mot à mot.
 */
import { Router } from "express";
import type { Config } from "../config.js";
import { diffMots } from "../lib/diff.js";
import { HttpError } from "../lib/errors.js";
import type { ServiceLlm } from "../services/llm/index.js";
import { reformuler } from "../services/llm/tasks.js";
import { schemaRewrite } from "./schemas.js";

export function rewriteRouter(config: Config, llm: ServiceLlm): Router {
  const router = Router();
  const schema = schemaRewrite(config.MAX_TEXT_LENGTH);

  router.post("/rewrite", async (req, res) => {
    const { text, mode } = schema.parse(req.body);
    res.locals.textLength = text.length;

    const etat = llm.etat();
    if (etat.status === "disabled" || etat.status === "misconfigured") {
      throw new HttpError(
        503,
        "llm_disabled",
        "La reformulation n'est pas activée sur ce serveur. La correction orthographique reste disponible.",
      );
    }

    const { rewritten, warnings } = await reformuler(llm, text, mode, config.LLM_MAX_TOKENS, config.LLM_CONTEXTE);
    res.json({ original: text, rewritten, mode, diff: diffMots(text, rewritten), warnings });
  });

  return router;
}
