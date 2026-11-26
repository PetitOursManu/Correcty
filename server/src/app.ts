/**
 * Construction de l'application Express. Les dépendances sont injectées
 * pour pouvoir tester l'app avec des clients simulés.
 */
import cors from "cors";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import type { Config } from "./config.js";
import { requireToken } from "./middleware/auth.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { requestLog } from "./middleware/requestLog.js";
import { analyzeRouter } from "./routes/analyze.js";
import { configRouter } from "./routes/config.js";
import { servirFrontend } from "./static.js";
import { checkRouter } from "./routes/check.js";
import { healthRouter } from "./routes/health.js";
import { rewriteRouter } from "./routes/rewrite.js";
import type { LanguageToolClient } from "./services/languagetool.js";
import type { ServiceLlm } from "./services/llm/index.js";

export interface Dependances {
  languageTool: LanguageToolClient;
  llm: ServiceLlm;
  /** false pour ne pas servir le frontend (tests). */
  servirFrontend?: boolean;
}

export function createApp(config: Config, deps: Dependances): express.Express {
  const app = express();

  app.disable("x-powered-by");
  // Derrière Traefik : nécessaire pour connaître l'IP réelle du client.
  app.set("trust proxy", config.TRUST_PROXY);

  app.use(helmet());
  app.use(requestLog);

  // CORS : désactivé par défaut (même origine). Activé seulement pour les origines listées.
  if (config.CORS_ORIGINS.length > 0) {
    app.use(
      "/api",
      cors({
        origin: config.CORS_ORIGINS,
        methods: ["GET", "POST"],
        allowedHeaders: ["Authorization", "Content-Type"],
        maxAge: 600,
      }),
    );
  }

  // Taille maximale du corps : un caractère UTF-8 fait au plus 4 octets (+ marge pour le JSON).
  const limiteCorps = config.MAX_TEXT_LENGTH * 4 + 16 * 1024;
  app.use("/api", express.json({ limit: limiteCorps }));

  // Route publique (healthcheck Docker / Coolify), hors rate limiting.
  app.use("/api", healthRouter(config, deps.languageTool, deps.llm));

  // Rate limiting par IP, appliqué avant l'authentification pour freiner le brute force.
  app.use(
    "/api",
    rateLimit({
      windowMs: 60_000,
      limit: config.RATE_LIMIT_PER_MINUTE,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: "rate_limited", message: "Trop de requêtes, réessayez dans une minute." },
    }),
  );

  app.use("/api", requireToken(config.APP_ACCESS_TOKEN));
  app.use("/api", configRouter(config, deps.llm));
  app.use("/api", checkRouter(config, deps.languageTool));
  app.use("/api", rewriteRouter(config, deps.llm));
  app.use("/api", analyzeRouter(config, deps.languageTool, deps.llm));

  // Toute autre route /api : 404 JSON.
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "not_found", message: "Route inconnue." });
  });

  // Frontend compilé (désactivable pour les tests).
  if (deps.servirFrontend !== false) servirFrontend(app);

  app.use(errorHandler);
  return app;
}
