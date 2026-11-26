/**
 * GET /api/health : état de l'application et de ses dépendances.
 * Public (utilisé par le healthcheck Docker) : ne renvoie que des statuts, aucun secret.
 * Le LLM n'est pas appelé ici (ce serait payant) : son état reflète les derniers appels.
 */
import { Router } from "express";
import type { Config } from "../config.js";
import type { LanguageToolClient } from "../services/languagetool.js";
import type { ServiceLlm } from "../services/llm/index.js";

export function healthRouter(config: Config, lt: LanguageToolClient, llm: ServiceLlm): Router {
  const router = Router();

  /**
   * GET /api/live : vivacité du processus Node uniquement (healthcheck Docker).
   * Volontairement indépendant de LanguageTool : si celui-ci tombe, l'app doit
   * rester joignable (Traefik retire les conteneurs « unhealthy » du routage)
   * pour afficher un message clair plutôt qu'une erreur 404 / 502 de Traefik.
   */
  router.get("/live", (_req, res) => {
    res.json({ status: "ok" });
  });

  router.get("/health", async (_req, res) => {
    const ltOk = await lt.ping();
    const etatLlm = llm.etat();
    res.status(ltOk ? 200 : 503).json({
      status: ltOk ? "ok" : "degraded",
      languagetool: { status: ltOk ? "ok" : "unavailable" },
      llm: etatLlm,
      limits: { maxTextLength: config.MAX_TEXT_LENGTH },
    });
  });

  return router;
}
