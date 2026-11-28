/**
 * Service du frontend compilé (web/dist) par le même serveur que l'API :
 * une seule image, une seule origine, pas de CORS à ouvrir.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Express } from "express";
import { logger } from "./lib/logger.js";

/** Dossier par défaut : <racine>/web/dist (server/dist/static.js → ../../web/dist). */
const DOSSIER_DEFAUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/dist");

export function servirFrontend(app: Express, dossier = process.env.STATIC_DIR ?? DOSSIER_DEFAUT): void {
  const index = path.join(dossier, "index.html");
  if (!existsSync(index)) {
    logger.warn("frontend_absent", { dossier });
    return;
  }

  app.use(
    express.static(dossier, {
      index: false,
      setHeaders(res, fichier) {
        // Les fichiers de /assets ont une empreinte dans leur nom : cache long et immuable.
        if (fichier.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        } else {
          res.setHeader("Cache-Control", "no-cache");
        }
      },
    }),
  );

  // Politique de confidentialité (adresse demandée par les boutiques d'extensions).
  app.get("/confidentialite", (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(dossier, "confidentialite.html"));
  });

  // Panneau du complément Office (page distincte de l'application).
  const indexOffice = path.join(dossier, "office", "index.html");
  app.get(["/office", "/office/"], (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(indexOffice);
  });

  // Application monopage : toute route GET hors /api renvoie index.html.
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api")) return next();
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(index);
  });
}
