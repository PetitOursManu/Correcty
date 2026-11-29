/**
 * Lecture et validation de la configuration depuis les variables d'environnement.
 * L'application refuse de démarrer si une valeur est invalide : mieux vaut
 * échouer tôt que tourner avec une configuration dangereuse (ex. sans token).
 */
import { z } from "zod";

/** Convertit "true"/"false"/"1"/"0" en booléen (les variables d'env sont des chaînes). */
const booleen = (defaut: boolean) =>
  z
    .enum(["true", "false", "1", "0", ""])
    .optional()
    .transform((v) => (v === undefined || v === "" ? defaut : v === "true" || v === "1"));

/** Entier positif avec valeur par défaut. */
const entier = (defaut: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === "" ? defaut : Number(v)))
    .pipe(z.number().int().positive());

/** Chaîne facultative : vide ou absente = undefined. */
const texteOptionnel = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === "" ? undefined : v.trim()));

/** Panneau Office publié par le projet (GitHub Pages). */
export const ORIGINE_PANNEAU_OFFICE = "https://petitoursmanu.github.io";

const schema = z.object({
  NODE_ENV: z.string().optional().default("production"),
  PORT: entier(3000),

  LANGUAGETOOL_URL: z.url().default("http://languagetool:8010"),
  LANGUAGETOOL_TIMEOUT_MS: entier(15000),

  // Token d'accès obligatoire : 16 caractères minimum pour éviter les tokens triviaux.
  // Plusieurs tokens possibles, séparés par des virgules (ex. un token pour l'équipe et
  // un token temporaire pour les relecteurs des boutiques d'extensions, révocable seul).
  APP_ACCESS_TOKEN: z
    .string({ error: "APP_ACCESS_TOKEN est obligatoire" })
    .transform((v) => v.split(",").map((t) => t.trim()).filter(Boolean))
    .pipe(
      z
        .array(z.string().min(16, "APP_ACCESS_TOKEN : chaque token doit contenir au moins 16 caractères"))
        .min(1, "APP_ACCESS_TOKEN est obligatoire"),
    ),

  MAX_TEXT_LENGTH: entier(10000),
  // Requêtes IA (/rewrite, /analyze) par minute et par poste.
  RATE_LIMIT_PER_MINUTE: entier(30),
  // Corrections sans IA (/check, appelé en direct par l'extension) par minute et par poste.
  CHECK_RATE_LIMIT_PER_MINUTE: entier(120),
  // Échecs d'authentification tolérés par IP sur 15 minutes (anti brute-force).
  // Attention : une fois la limite atteinte, toute l'IP est bloquée 15 minutes (y compris les
  // bons tokens) ; l'extension s'arrête d'elle-même après un 401 pour ne pas épuiser ce compteur.
  AUTH_FAILURES_PER_15_MIN: entier(100),

  // Origines CORS autorisées, séparées par des virgules. Vide = même origine uniquement.
  CORS_ORIGINS: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? "")
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean),
    ),

  // Adresse publique du serveur (ex. https://correcty.example.org), utilisée dans le manifeste
  // du complément Office. Facultative : par défaut, l'adresse de la requête.
  PUBLIC_URL: texteOptionnel.pipe(z.url({ protocol: /^https?$/, error: "PUBLIC_URL doit être une URL http(s)" }).optional()),

  // Origine du panneau Office officiel (GitHub Pages du projet, publié sur Microsoft Marketplace),
  // autorisée à appeler l'API (CORS) ; le token reste exigé. Vide = panneau officiel refusé.
  CORS_PANNEAU_OFFICE: z
    .string()
    .optional()
    .transform((v) => (v === undefined ? ORIGINE_PANNEAU_OFFICE : v.trim().replace(/\/+$/, "")))
    .pipe(
      z.union([
        z.literal(""),
        z.url({ protocol: /^https?$/, error: "CORS_PANNEAU_OFFICE doit être une origine http(s) (ex. https://exemple.github.io)" }),
      ]),
    ),

  // Nombre de proxys de confiance devant l'app (Traefik = 1) : nécessaire pour
  // que le rate limiting voie la vraie IP du client et non celle de Traefik.
  TRUST_PROXY: entier(1),

  ENABLE_LLM: booleen(false),
  LLM_PROVIDER: z
    .enum(["openrouter", "openai-compatible", "anthropic"], {
      error: "LLM_PROVIDER doit valoir openrouter, openai-compatible ou anthropic",
    })
    .default("openrouter"),
  LLM_API_KEY: texteOptionnel,
  LLM_MODEL: texteOptionnel,
  LLM_BASE_URL: texteOptionnel.pipe(z.url("LLM_BASE_URL doit être une URL").optional()),
  LLM_TIMEOUT_MS: entier(60000),
  // Plafond de tokens générés (réflexion comprise chez certains modèles).
  LLM_MAX_TOKENS: entier(16000),
  // Profondeur de raisonnement, transmise seulement si renseignée (tous les modèles ne l'acceptent pas).
  // « none » coupe le raisonnement : beaucoup plus rapide sur les modèles qui le permettent (ex. DeepSeek).
  LLM_EFFORT: texteOptionnel.pipe(z.enum(["none", "low", "medium", "high", "xhigh", "max"]).optional()),
  // Contexte de rédaction donné au LLM (ex. « un établissement médico-social ») : il oriente le ton. Facultatif ; reste dans la configuration,
  // pas dans le code.
  LLM_CONTEXTE: texteOptionnel.pipe(z.string().max(300, "LLM_CONTEXTE : 300 caractères au maximum").optional()),
  // OpenRouter : « deny » n'envoie les textes qu'aux fournisseurs qui ne les conservent pas.
  OPENROUTER_DATA_COLLECTION: z.enum(["allow", "deny"]).default("deny"),
});

export type Config = z.infer<typeof schema>;

/**
 * Configuration LLM utilisable, ou raison pour laquelle elle ne l'est pas.
 * Une config LLM incomplète ne bloque pas le démarrage : l'app fonctionne
 * alors en correction seule et le signale dans l'interface.
 */
export function problemeConfigLlm(config: Config): string | null {
  if (!config.ENABLE_LLM) return null;
  if (!config.LLM_MODEL) return "LLM_MODEL n'est pas renseigné";
  if (config.LLM_PROVIDER !== "openai-compatible" && !config.LLM_API_KEY) {
    return "LLM_API_KEY n'est pas renseignée";
  }
  if (config.LLM_PROVIDER === "openai-compatible" && !config.LLM_BASE_URL) {
    return "LLM_BASE_URL est obligatoire avec le fournisseur openai-compatible";
  }
  return null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const resultat = schema.safeParse(env);
  if (!resultat.success) {
    // On n'affiche que les noms de variables et les messages, jamais les valeurs.
    const details = resultat.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Configuration invalide :\n${details}`);
  }
  return resultat.data;
}
