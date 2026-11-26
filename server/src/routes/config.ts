/**
 * GET /api/config : informations utiles à l'interface (protégé par le token).
 * Sert aussi à valider le token saisi sur l'écran d'accès.
 */
import { Router } from "express";
import type { Config } from "../config.js";
import type { ServiceLlm } from "../services/llm/index.js";
import { MODES } from "../services/llm/prompts.js";

export function configRouter(config: Config, llm: ServiceLlm): Router {
  const router = Router();

  router.get("/config", (_req, res) => {
    res.json({
      maxTextLength: config.MAX_TEXT_LENGTH,
      modes: MODES,
      llm: llm.etat(),
    });
  });

  return router;
}
