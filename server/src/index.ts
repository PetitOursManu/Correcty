/**
 * Point d'entrée : chargement de la configuration, démarrage du serveur HTTP,
 * arrêt propre sur SIGTERM/SIGINT (envoyés par Docker lors d'un redéploiement).
 */
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { logger } from "./lib/logger.js";
import { createLanguageToolClient } from "./services/languagetool.js";
import { createServiceLlm } from "./services/llm/index.js";

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}

const languageTool = createLanguageToolClient({
  baseUrl: config.LANGUAGETOOL_URL,
  timeoutMs: config.LANGUAGETOOL_TIMEOUT_MS,
});

const llm = createServiceLlm(config);

const app = createApp(config, { languageTool, llm });

// En Express 5, le callback reçoit l'erreur d'écoute (ex. port déjà utilisé).
const serveur = app.listen(config.PORT, (err?: Error) => {
  if (err) {
    logger.error("echec_demarrage", { port: config.PORT, code: (err as NodeJS.ErrnoException).code });
    process.exit(1);
  }
  const etat = llm.etat();
  logger.info("demarrage", {
    port: config.PORT,
    llm: etat.status,
    llmProvider: etat.provider,
    llmModel: etat.model,
    maxTextLength: config.MAX_TEXT_LENGTH,
  });
});

// Timeouts côté serveur pour ne pas garder des connexions pendantes. Le délai de
// requête dépasse celui du LLM (+ une nouvelle tentative du SDK) pour laisser l'appel aboutir.
serveur.requestTimeout = Math.max(60_000, config.LLM_TIMEOUT_MS * 2 + 15_000);
serveur.headersTimeout = 15_000;

function arreter(signal: string): void {
  logger.info("arret", { signal });
  serveur.close(() => process.exit(0));
  // Sécurité : on force l'arrêt si des connexions traînent.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => arreter("SIGTERM"));
process.on("SIGINT", () => arreter("SIGINT"));
