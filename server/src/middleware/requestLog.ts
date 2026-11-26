/**
 * Journal d'accès : uniquement des métadonnées (méthode, route, statut, durée, longueur du texte).
 * Le corps des requêtes n'est JAMAIS journalisé.
 */
import type { RequestHandler } from "express";
import { logger } from "../lib/logger.js";

export const requestLog: RequestHandler = (req, res, next) => {
  // Le healthcheck Docker appelle /api/live toutes les 30 s : inutile de noyer le journal.
  if (req.originalUrl === "/api/live") return next();
  const debut = process.hrtime.bigint();
  res.on("finish", () => {
    const dureeMs = Number(process.hrtime.bigint() - debut) / 1e6;
    logger.info("requete", {
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Math.round(dureeMs),
      // Renseigné par les routes après validation (longueur seulement).
      textLength: typeof res.locals.textLength === "number" ? res.locals.textLength : undefined,
    });
  });
  next();
};
