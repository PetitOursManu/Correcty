/**
 * Construction de l'application Express. Les dépendances sont injectées
 * pour pouvoir tester l'app avec des clients simulés.
 */
import cors from "cors";
import express from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import helmet from "helmet";
import type { Config } from "./config.js";
import { requireToken } from "./middleware/auth.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { requestLog } from "./middleware/requestLog.js";
import { analyzeRouter } from "./routes/analyze.js";
import { configRouter } from "./routes/config.js";
import { installeurRouter } from "./installeur.js";
import { entetesOffice, officeRouter } from "./office.js";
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

  // CORS : l'application et l'extension n'en ont pas besoin (même origine / service worker).
  // Origines autorisées : celles listées, plus le panneau Office officiel (GitHub Pages),
  // qui appelle le serveur choisi par l'utilisateur. Le token reste exigé.
  const origines = [...config.CORS_ORIGINS, ...(config.CORS_PANNEAU_OFFICE ? [config.CORS_PANNEAU_OFFICE] : [])];
  if (origines.length > 0) {
    app.use(
      "/api",
      cors({
        origin: origines,
        methods: ["GET", "POST"],
        allowedHeaders: ["Authorization", "Content-Type", "X-Correcty-Client"],
        maxAge: 600,
      }),
    );
  }

  // Taille maximale du corps : un caractère UTF-8 fait au plus 4 octets (+ marge pour le JSON).
  const limiteCorps = config.MAX_TEXT_LENGTH * 4 + 16 * 1024;
  app.use("/api", express.json({ limit: limiteCorps }));

  // Route publique (healthcheck Docker / Coolify), hors rate limiting.
  app.use("/api", healthRouter(config, deps.languageTool, deps.llm));

  const tropDeRequetes = { error: "rate_limited", message: "Trop de requêtes, réessayez dans une minute." };

  // 1. Anti brute-force, AVANT l'authentification : seuls les échecs (401) sont
  //    comptés, par IP. Un utilisateur légitime n'est jamais freiné par ce compteur.
  app.use(
    "/api",
    rateLimit({
      windowMs: 15 * 60_000,
      limit: config.AUTH_FAILURES_PER_15_MIN,
      requestWasSuccessful: (_req, res) => res.statusCode !== 401,
      skipSuccessfulRequests: true,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: "rate_limited", message: "Trop d'échecs d'authentification, réessayez plus tard." },
    }),
  );

  app.use("/api", requireToken(config.APP_ACCESS_TOKEN));

  // 2. Après authentification : quota par poste. Toute une équipe sort souvent par
  //    la même IP publique ; l'identifiant d'installation (en-tête X-Correcty-Client)
  //    donne à chaque navigateur son propre compteur.
  const cleClient = (req: express.Request) => {
    const client = req.get("x-correcty-client") ?? "";
    return `${ipKeyGenerator(req.ip ?? "")}|${/^[A-Za-z0-9-]{8,64}$/.test(client) ? client : "-"}`;
  };
  const limiteur = (limite: number) =>
    rateLimit({
      windowMs: 60_000,
      limit: limite,
      keyGenerator: cleClient,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: tropDeRequetes,
    });
  // Correction sans IA (appelée en direct pendant la frappe) : quota large.
  const limiteCorrection = limiteur(config.CHECK_RATE_LIMIT_PER_MINUTE);
  // Routes qui appellent le LLM (payantes, plus lentes) : quota strict.
  const limiteIa = limiteur(config.RATE_LIMIT_PER_MINUTE);

  app.use("/api/config", limiteCorrection);
  app.use("/api/check", limiteCorrection);
  app.use("/api/rewrite", limiteIa);
  app.use("/api/analyze", limiteIa);

  app.use("/api", configRouter(config, deps.llm));
  app.use("/api", checkRouter(config, deps.languageTool));
  app.use("/api", rewriteRouter(config, deps.llm));
  app.use("/api", analyzeRouter(config, deps.languageTool, deps.llm));

  // Toute autre route /api : 404 JSON.
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "not_found", message: "Route inconnue." });
  });

  // Complément Office : en-têtes propres au panneau, puis manifeste d'installation.
  app.use("/office", entetesOffice);
  app.use("/office", officeRouter(config));
  app.use("/office", installeurRouter(config));

  // Frontend compilé (désactivable pour les tests).
  if (deps.servirFrontend !== false) servirFrontend(app);

  app.use(errorHandler);
  return app;
}
