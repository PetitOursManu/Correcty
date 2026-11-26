/**
 * Gestionnaire d'erreurs central : transforme toute erreur en réponse JSON propre,
 * sans exposer de détails internes ni de contenu de texte.
 */
import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { HttpError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { LlmError } from "../services/llm/types.js";

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: "invalid_request",
      message: "Requête invalide.",
      // Chemin et message de chaque problème, jamais la valeur reçue.
      details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
    return;
  }

  if (err instanceof LlmError) {
    // Le détail (kind, statut amont) est déjà journalisé par le service LLM.
    res.status(503).json({ error: "llm_unavailable", kind: err.kind, message: err.message });
    return;
  }

  if (err instanceof HttpError) {
    if (err.status >= 500) logger.warn("erreur_amont", { path: req.path, code: err.code });
    res.status(err.status).json({ error: err.code, message: err.message });
    return;
  }

  // Erreurs levées par body-parser (JSON invalide, corps trop gros).
  const type = (err as { type?: string }).type;
  if (type === "entity.too.large") {
    res.status(413).json({ error: "payload_too_large", message: "Le texte envoyé est trop volumineux." });
    return;
  }
  if (type === "entity.parse.failed") {
    res.status(400).json({ error: "invalid_json", message: "Le corps de la requête n'est pas un JSON valide." });
    return;
  }

  logger.error("erreur_interne", { path: req.path, name: (err as Error)?.name });
  res.status(500).json({ error: "internal_error", message: "Erreur interne du serveur." });
};
