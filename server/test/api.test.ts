/**
 * Tests d'intégration de l'API : vraie application Express sur un port
 * éphémère, LanguageTool et fournisseur LLM simulés.
 */
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig, type Config } from "../src/config.js";
import { LanguageToolError } from "../src/lib/errors.js";
import type { ResultatVerification } from "../src/lib/types.js";
import type { LanguageToolClient } from "../src/services/languagetool.js";
import { createServiceLlm } from "../src/services/llm/index.js";
import { LlmError, type FournisseurLlm } from "../src/services/llm/types.js";

const TOKEN = "token-de-test-suffisamment-long";
const PHRASE = "Je suis aller au marché hier. Bref c'était trop cool.";

/** Résultat LanguageTool simulé : « aller » → « allé ». */
const RESULTAT_LT: ResultatVerification = {
  language: { code: "fr", name: "French" },
  errors: [
    {
      id: "lt1",
      offset: 8,
      length: 5,
      message: "Un participe passé semble plus approprié.",
      shortMessage: "être + participe passé",
      category: "grammaire",
      categoryLabel: "Grammaire",
      ruleId: "ETRE_VPPA_OU_ADJ",
      replacements: ["allé"],
      source: "languagetool",
    },
  ],
};

function config(surcharge: Record<string, string> = {}): Config {
  return loadConfig({
    APP_ACCESS_TOKEN: TOKEN,
    RATE_LIMIT_PER_MINUTE: "1000",
    CHECK_RATE_LIMIT_PER_MINUTE: "1000",
    ENABLE_LLM: "true",
    LLM_PROVIDER: "openrouter",
    LLM_API_KEY: "cle-factice",
    LLM_MODEL: "modele/test",
    ...surcharge,
  });
}

/** Fournisseur LLM simulé : réponse différente selon la tâche demandée. */
function fournisseurSimule(comportement: "ok" | "panne" = "ok"): FournisseurLlm & { complete: ReturnType<typeof vi.fn> } {
  return {
    nom: "openrouter",
    modele: "modele/test",
    complete: vi.fn(async ({ system }: { system: string }) => {
      if (comportement === "panne") throw new LlmError("timeout");
      if (system.includes('"suggestions"')) {
        return JSON.stringify({
          suggestions: [
            // Chevauche l'erreur LanguageTool sur « aller » : doit être écartée.
            { extrait: "Je suis aller au marché", type: "clarte", message: "x", remplacement: "y" },
            { extrait: "trop cool", type: "ton", message: "Trop familier.", remplacement: "très agréable" },
          ],
        });
      }
      return "Je suis allé au marché hier. Bref, c'était très agréable.";
    }),
  };
}

const ltSimule = (): LanguageToolClient & { check: ReturnType<typeof vi.fn> } => ({
  check: vi.fn(async () => structuredClone(RESULTAT_LT)),
  ping: vi.fn(async () => true),
});

async function demarrer(cfg: Config, lt: LanguageToolClient, fournisseur: FournisseurLlm | null) {
  const app = createApp(cfg, { languageTool: lt, llm: createServiceLlm(cfg, fournisseur), servirFrontend: false });
  const serveur: Server = await new Promise((ok) => {
    const s = app.listen(0, () => ok(s));
  });
  const url = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`;
  const appeler = (chemin: string, corps?: unknown, jeton: string | null = TOKEN, entetes: Record<string, string> = {}) =>
    fetch(`${url}/api${chemin}`, {
      method: corps === undefined ? "GET" : "POST",
      headers: {
        ...entetes,
        ...(jeton ? { Authorization: `Bearer ${jeton}` } : {}),
        ...(corps === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: corps === undefined ? undefined : typeof corps === "string" ? corps : JSON.stringify(corps),
    });
  return { serveur, appeler };
}

// Les journaux sont capturés pour vérifier qu'aucun texte n'y apparaît.
const journal: string[] = [];
beforeAll(() => {
  vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void journal.push(a.join(" ")));
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void journal.push(a.join(" ")));
});
afterAll(() => vi.restoreAllMocks());

describe("API avec LLM opérationnel", () => {
  let ctx: Awaited<ReturnType<typeof demarrer>>;
  let lt: ReturnType<typeof ltSimule>;
  let fournisseur: ReturnType<typeof fournisseurSimule>;

  beforeAll(async () => {
    lt = ltSimule();
    fournisseur = fournisseurSimule();
    ctx = await demarrer(config(), lt, fournisseur);
  });
  afterAll(() => ctx.serveur.close());
  afterEach(() => vi.clearAllMocks());

  it("GET /api/health est public et ne contient aucun secret", async () => {
    const r = await ctx.appeler("/health", undefined, null);
    expect(r.status).toBe(200);
    const corps = await r.json();
    expect(corps).toMatchObject({ status: "ok", languagetool: { status: "ok" }, llm: { status: "ok" } });
    expect(JSON.stringify(corps)).not.toContain("cle-factice");
  });

  it.each([
    ["sans token", null],
    ["avec un mauvais token", "mauvais-token"],
  ])("refuse /api/check %s (401)", async (_cas, jeton) => {
    const r = await ctx.appeler("/check", { text: PHRASE }, jeton);
    expect(r.status).toBe(401);
    expect(lt.check).not.toHaveBeenCalled();
  });

  it("POST /api/check renvoie les erreurs LanguageTool, en français par défaut", async () => {
    const r = await ctx.appeler("/check", { text: PHRASE });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual(RESULTAT_LT);
    expect(lt.check).toHaveBeenCalledWith(PHRASE, "fr");
  });

  it.each([
    ["texte vide", { text: "" }],
    ["texte d'espaces", { text: "   " }],
    ["texte absent", {}],
    ["texte trop long", { text: "a".repeat(10_001) }],
    ["langue invalide", { text: "abc", language: "../../etc" }],
    ["type invalide", { text: 42 }],
  ])("rejette une entrée invalide : %s (400)", async (_cas, corps) => {
    const r = await ctx.appeler("/check", corps);
    expect(r.status).toBe(400);
    expect(lt.check).not.toHaveBeenCalled();
  });

  it("rejette un JSON mal formé (400)", async () => {
    expect((await ctx.appeler("/check", "{pas du json")).status).toBe(400);
  });

  it("POST /api/rewrite renvoie original, reformulation et diff", async () => {
    const r = await ctx.appeler("/rewrite", { text: PHRASE, mode: "corriger" });
    expect(r.status).toBe(200);
    const corps = await r.json();
    expect(corps.original).toBe(PHRASE);
    expect(corps.rewritten).toBe("Je suis allé au marché hier. Bref, c'était très agréable.");
    expect(corps.diff).toContainEqual({ type: "removed", value: "aller" });
    expect(corps.diff).toContainEqual({ type: "added", value: "allé" });
    expect(corps.warnings).toEqual([]);
    // Le texte est transmis balisé, avec le prompt du mode demandé.
    const requete = fournisseur.complete.mock.calls[0]![0];
    expect(requete.user).toBe(`<texte>\n${PHRASE}\n</texte>`);
    expect(requete.system).toContain("Mode « corriger »");
  });

  it("transmet un contexte générique par défaut au modèle", async () => {
    await ctx.appeler("/rewrite", { text: PHRASE, mode: "clair" });
    expect(fournisseur.complete.mock.calls[0]![0].system).toContain("une organisation (association, établissement ou entreprise)");
  });

  it("refuse un mode de reformulation inconnu (400)", async () => {
    expect((await ctx.appeler("/rewrite", { text: PHRASE, mode: "pirate" })).status).toBe(400);
    expect(fournisseur.complete).not.toHaveBeenCalled();
  });

  it("POST /api/analyze fusionne LanguageTool et LLM, LanguageTool prioritaire", async () => {
    const r = await ctx.appeler("/analyze", { text: PHRASE });
    expect(r.status).toBe(200);
    const corps = await r.json();
    expect(corps.llm).toEqual({ status: "ok" });
    expect(corps.errors.map((e: { source: string; offset: number }) => [e.source, e.offset])).toEqual([
      ["languagetool", 8],
      ["llm", PHRASE.indexOf("trop cool")],
    ]);
  });
});

describe("contexte de rédaction (LLM_CONTEXTE)", () => {
  it("est transmis au modèle pour la reformulation et la relecture IA", async () => {
    const fournisseur = fournisseurSimule();
    const { serveur, appeler } = await demarrer(config({ LLM_CONTEXTE: "un club de randonnée" }), ltSimule(), fournisseur);
    try {
      await appeler("/rewrite", { text: PHRASE, mode: "formel" });
      await appeler("/analyze", { text: PHRASE });
      const systemes = fournisseur.complete.mock.calls.map((c) => c[0].system as string);
      expect(systemes).toHaveLength(2);
      for (const s of systemes) expect(s).toContain("un club de randonnée");
    } finally {
      serveur.close();
    }
  });
});

describe("API en mode dégradé", () => {
  it("LLM désactivé : /api/rewrite → 503, /api/analyze → LanguageTool seul", async () => {
    const cfg = config({ ENABLE_LLM: "false" });
    const fournisseur = fournisseurSimule();
    const { serveur, appeler } = await demarrer(cfg, ltSimule(), null);
    try {
      expect((await (await appeler("/health", undefined, null)).json()).llm).toEqual({ status: "disabled" });
      const rw = await appeler("/rewrite", { text: PHRASE, mode: "falc" });
      expect(rw.status).toBe(503);
      expect((await rw.json()).error).toBe("llm_disabled");
      const an = await (await appeler("/analyze", { text: PHRASE })).json();
      expect(an.errors).toHaveLength(1);
      expect(an.llm.status).toBe("disabled");
      expect(fournisseur.complete).not.toHaveBeenCalled();
    } finally {
      serveur.close();
    }
  });

  it("LLM en panne : /api/analyze renvoie LanguageTool seul et le signale", async () => {
    const { serveur, appeler } = await demarrer(config(), ltSimule(), fournisseurSimule("panne"));
    try {
      const an = await appeler("/analyze", { text: PHRASE });
      expect(an.status).toBe(200);
      const corps = await an.json();
      expect(corps.errors.map((e: { source: string }) => e.source)).toEqual(["languagetool"]);
      expect(corps.llm.status).toBe("unavailable");
      expect(corps.llm.message).toContain("Seule la correction orthographique");

      const rw = await appeler("/rewrite", { text: PHRASE, mode: "clair" });
      expect(rw.status).toBe(503);
      expect(await rw.json()).toMatchObject({ error: "llm_unavailable", kind: "timeout" });

      // Après l'échec, /api/health signale le LLM indisponible.
      expect((await (await appeler("/health", undefined, null)).json()).llm.status).toBe("unavailable");
    } finally {
      serveur.close();
    }
  });

  it("configuration LLM incomplète : l'app démarre quand même, en correction seule", async () => {
    const cfg = config({ LLM_MODEL: "" });
    const { serveur, appeler } = await demarrer(cfg, ltSimule(), undefined as unknown as null);
    try {
      const sante = await (await appeler("/health", undefined, null)).json();
      expect(sante.llm).toMatchObject({ status: "misconfigured", reason: "LLM_MODEL n'est pas renseigné" });
      expect((await appeler("/check", { text: PHRASE })).status).toBe(200);
    } finally {
      serveur.close();
    }
  });

  it("LanguageTool en panne : /api/check → 502, /api/health → 503", async () => {
    const lt: LanguageToolClient = {
      check: vi.fn(async () => {
        throw new LanguageToolError("Le service de correction est injoignable.");
      }),
      ping: vi.fn(async () => false),
    };
    const { serveur, appeler } = await demarrer(config(), lt, fournisseurSimule());
    try {
      const r = await appeler("/check", { text: PHRASE });
      expect(r.status).toBe(502);
      expect((await r.json()).error).toBe("languagetool_unavailable");
      expect((await appeler("/analyze", { text: PHRASE })).status).toBe(502);
      expect((await appeler("/health", undefined, null)).status).toBe(503);
      expect((await appeler("/live", undefined, null)).status).toBe(200);
    } finally {
      serveur.close();
    }
  });

  it("applique le quota de corrections par minute (429), sans toucher au quota IA", async () => {
    const { serveur, appeler } = await demarrer(config({ CHECK_RATE_LIMIT_PER_MINUTE: "3" }), ltSimule(), fournisseurSimule());
    try {
      const statuts = [];
      for (let i = 0; i < 4; i++) statuts.push((await appeler("/check", { text: "abc" })).status);
      expect(statuts).toEqual([200, 200, 200, 429]);
      // Les routes IA ont leur propre compteur.
      expect((await appeler("/rewrite", { text: "abc", mode: "corriger" })).status).toBe(200);
      // Le healthcheck n'est jamais limité.
      expect((await appeler("/health", undefined, null)).status).toBe(200);
    } finally {
      serveur.close();
    }
  });

  it("applique le quota IA par minute (429), sans bloquer la correction", async () => {
    const { serveur, appeler } = await demarrer(config({ RATE_LIMIT_PER_MINUTE: "2" }), ltSimule(), fournisseurSimule());
    try {
      const statuts = [];
      for (let i = 0; i < 3; i++) statuts.push((await appeler("/rewrite", { text: "abc", mode: "corriger" })).status);
      expect(statuts).toEqual([200, 200, 429]);
      expect((await appeler("/check", { text: "abc" })).status).toBe(200);
    } finally {
      serveur.close();
    }
  });

  it("donne un quota propre à chaque poste derrière la même IP (en-tête X-Correcty-Client)", async () => {
    const { serveur, appeler } = await demarrer(config({ CHECK_RATE_LIMIT_PER_MINUTE: "2" }), ltSimule(), null);
    const posteA = { "X-Correcty-Client": "poste-a-0001" };
    const posteB = { "X-Correcty-Client": "poste-b-0002" };
    try {
      const a = [];
      for (let i = 0; i < 3; i++) a.push((await appeler("/check", { text: "abc" }, TOKEN, posteA)).status);
      expect(a).toEqual([200, 200, 429]);
      expect((await appeler("/check", { text: "abc" }, TOKEN, posteB)).status).toBe(200);
      // Un identifiant invalide retombe sur le compteur commun de l'IP.
      expect((await appeler("/check", { text: "abc" }, TOKEN, { "X-Correcty-Client": "<script>" })).status).toBe(200);
    } finally {
      serveur.close();
    }
  });

  it("accepte chacun des tokens configurés, et plus un token retiré", async () => {
    const RELECTEURS = "token-relecteurs-0123456789";
    const avec = await demarrer(config({ APP_ACCESS_TOKEN: `${TOKEN},${RELECTEURS}` }), ltSimule(), null);
    try {
      expect((await avec.appeler("/check", { text: "abc" }, TOKEN)).status).toBe(200);
      expect((await avec.appeler("/check", { text: "abc" }, RELECTEURS)).status).toBe(200);
    } finally {
      avec.serveur.close();
    }
    const sans = await demarrer(config({ APP_ACCESS_TOKEN: TOKEN }), ltSimule(), null);
    try {
      expect((await sans.appeler("/check", { text: "abc" }, RELECTEURS)).status).toBe(401);
    } finally {
      sans.serveur.close();
    }
  });

  it("freine le brute force du token : seuls les échecs d'authentification comptent", async () => {
    const { serveur, appeler } = await demarrer(config({ AUTH_FAILURES_PER_15_MIN: "3" }), ltSimule(), null);
    try {
      // Les requêtes authentifiées ne consomment pas le compteur d'échecs.
      for (let i = 0; i < 5; i++) expect((await appeler("/check", { text: "abc" })).status).toBe(200);
      const echecs = [];
      for (let i = 0; i < 4; i++) echecs.push((await appeler("/check", { text: "abc" }, "mauvais-token-x")).status);
      expect(echecs).toEqual([401, 401, 401, 429]);
    } finally {
      serveur.close();
    }
  });
});

describe("confidentialité", () => {
  it("ne journalise jamais le contenu des textes, seulement des métadonnées", () => {
    expect(journal.length).toBeGreaterThan(10);
    const tout = journal.join("\n");
    for (const fragment of ["marché", "aller", "trop cool", "très agréable", "Bref"]) {
      expect(tout).not.toContain(fragment);
    }
    // En revanche, la longueur du texte est bien journalisée.
    expect(tout).toContain(`"textLength":${PHRASE.length}`);
  });
});

describe("configuration", () => {
  it("refuse de démarrer sans token ou avec un token trop court", () => {
    expect(() => loadConfig({})).toThrow(/APP_ACCESS_TOKEN/);
    expect(() => loadConfig({ APP_ACCESS_TOKEN: "court" })).toThrow(/16 caractères/);
  });

  it("n'affiche jamais la valeur des variables dans les erreurs de configuration", () => {
    expect(() => loadConfig({ APP_ACCESS_TOKEN: "secret-123" })).toThrow(expect.not.stringContaining("secret-123"));
  });

  it("accepte plusieurs tokens séparés par des virgules (ex. token temporaire pour les relecteurs)", () => {
    const c = loadConfig({ APP_ACCESS_TOKEN: ` ${TOKEN} , token-relecteurs-0123456789 ,` });
    expect(c.APP_ACCESS_TOKEN).toEqual([TOKEN, "token-relecteurs-0123456789"]);
    expect(() => loadConfig({ APP_ACCESS_TOKEN: `${TOKEN},court` })).toThrow(/16 caractères/);
    expect(() => loadConfig({ APP_ACCESS_TOKEN: " , " })).toThrow(/APP_ACCESS_TOKEN/);
  });

  it("accepte LLM_EFFORT=none et refuse une valeur inconnue", () => {
    expect(loadConfig({ APP_ACCESS_TOKEN: TOKEN, LLM_EFFORT: "none" }).LLM_EFFORT).toBe("none");
    expect(loadConfig({ APP_ACCESS_TOKEN: TOKEN, LLM_EFFORT: "" }).LLM_EFFORT).toBeUndefined();
    expect(() => loadConfig({ APP_ACCESS_TOKEN: TOKEN, LLM_EFFORT: "turbo" })).toThrow(/LLM_EFFORT/);
  });

  it("applique les valeurs par défaut du cahier des charges", () => {
    const c = loadConfig({ APP_ACCESS_TOKEN: TOKEN });
    expect(c).toMatchObject({
      LANGUAGETOOL_URL: "http://languagetool:8010",
      MAX_TEXT_LENGTH: 10000,
      ENABLE_LLM: false,
      PORT: 3000,
    });
  });
});
