/**
 * Client de l'API Correcty. Par défaut, le token d'accès est conservé en
 * sessionStorage : il disparaît à la fermeture de l'onglet, et l'API est sur la
 * même origine que la page. Le complément Office choisit le localStorage (le
 * panneau est rouvert souvent) et un identifiant de poste ; hébergé hors du
 * serveur (GitHub Pages), il indique aussi l'adresse du serveur.
 */
import type {
  ConfigApp,
  ModeReformulation,
  ResultatAnalyse,
  ResultatCheck,
  ResultatReformulation,
} from "./types";

const CLE_TOKEN = "correcty.token";

const reglagesClient: { stockage: () => Storage; idClient?: string; serveur: string } = {
  stockage: () => sessionStorage,
  serveur: "",
};

/**
 * Change l'emplacement du token, ajoute l'identifiant du poste (en-tête
 * X-Correcty-Client : chaque poste a alors son propre quota sur le serveur) et,
 * pour une page hébergée ailleurs, l'adresse du serveur Correcty.
 */
export function configurerClient(options: { stockage?: Storage; idClient?: string; serveur?: string }): void {
  if (options.stockage) {
    const stockage = options.stockage;
    reglagesClient.stockage = () => stockage;
  }
  if (options.idClient !== undefined) reglagesClient.idClient = options.idClient;
  if (options.serveur !== undefined) reglagesClient.serveur = options.serveur.replace(/\/+$/, "");
}

/** Adresse complète d'une route de l'API (relative si l'API est sur la même origine). */
export const urlApi = (chemin: string) => `${reglagesClient.serveur}/api${chemin}`;

export const token = {
  lire: () => reglagesClient.stockage().getItem(CLE_TOKEN),
  ecrire: (valeur: string) => reglagesClient.stockage().setItem(CLE_TOKEN, valeur),
  effacer: () => reglagesClient.stockage().removeItem(CLE_TOKEN),
};

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Délai maximal côté navigateur (le serveur a ses propres timeouts, plus courts). */
const TIMEOUT_MS = 150_000;

async function appeler<T>(chemin: string, options: { method?: string; body?: unknown; signal?: AbortSignal; jeton?: string } = {}): Promise<T> {
  const jeton = options.jeton ?? token.lire() ?? "";
  const signaux = [AbortSignal.timeout(TIMEOUT_MS), ...(options.signal ? [options.signal] : [])];

  let reponse: Response;
  try {
    reponse = await fetch(urlApi(chemin), {
      method: options.method ?? (options.body ? "POST" : "GET"),
      headers: {
        Authorization: `Bearer ${jeton}`,
        ...(reglagesClient.idClient ? { "X-Correcty-Client": reglagesClient.idClient } : {}),
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.any(signaux),
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError(
      0,
      "network",
      reglagesClient.serveur
        ? "Impossible de joindre le serveur Correcty : vérifiez son adresse et votre connexion."
        : "Impossible de joindre le serveur. Vérifiez votre connexion.",
    );
  }

  const json = (await reponse.json().catch(() => null)) as { error?: string; message?: string } | null;
  if (!reponse.ok) {
    throw new ApiError(reponse.status, json?.error ?? "error", json?.message ?? `Erreur ${reponse.status}.`);
  }
  return json as T;
}

export const api = {
  config: (jeton?: string) => appeler<ConfigApp>("/config", { jeton }),
  /** État public du serveur (sans token). */
  sante: async (): Promise<{ languagetool?: { status?: string } }> => (await fetch(urlApi("/health"))).json(),
  check: (text: string, language: string, signal?: AbortSignal) =>
    appeler<ResultatCheck>("/check", { body: { text, language }, signal }),
  analyze: (text: string, language: string, signal?: AbortSignal) =>
    appeler<ResultatAnalyse>("/analyze", { body: { text, language }, signal }),
  rewrite: (text: string, mode: ModeReformulation, signal?: AbortSignal) =>
    appeler<ResultatReformulation>("/rewrite", { body: { text, mode }, signal }),
};
