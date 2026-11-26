/**
 * Client LanguageTool, avec un fetch simulé (aucun appel réseau).
 */
import { describe, expect, it, vi } from "vitest";
import { LanguageToolError } from "../src/lib/errors.js";
import { createLanguageToolClient } from "../src/services/languagetool.js";

const REPONSE_LT = {
  language: { name: "French", code: "fr" },
  matches: [
    {
      message: "Un participe passé semble plus approprié.",
      offset: 8,
      length: 5,
      replacements: [{ value: "allé" }],
      rule: { id: "ETRE_VPPA_OU_ADJ", category: { id: "CAT_GRAMMAIRE", name: "Grammaire" } },
    },
  ],
};

function fetchSimule(reponse: () => Response | Promise<Response>) {
  return vi.fn<typeof fetch>(async () => reponse());
}

describe("createLanguageToolClient", () => {
  it("envoie le texte en formulaire et normalise la réponse", async () => {
    const f = fetchSimule(() => Response.json(REPONSE_LT));
    const lt = createLanguageToolClient({ baseUrl: "http://lt:8010/", timeoutMs: 1000, fetchImpl: f });

    const r = await lt.check("Je suis aller au marché hier", "fr");

    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("http://lt:8010/v2/check");
    expect(init?.method).toBe("POST");
    const corps = init?.body as URLSearchParams;
    expect(corps.get("text")).toBe("Je suis aller au marché hier");
    expect(corps.get("language")).toBe("fr");
    expect(corps.has("preferredVariants")).toBe(false);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(r.errors[0]).toMatchObject({ offset: 8, length: 5, category: "grammaire", replacements: ["allé"] });
  });

  it("précise les variantes préférées en détection automatique", async () => {
    const f = fetchSimule(() => Response.json(REPONSE_LT));
    await createLanguageToolClient({ baseUrl: "http://lt", timeoutMs: 1000, fetchImpl: f }).check("texte", "auto");
    expect((f.mock.calls[0]![1]?.body as URLSearchParams).get("preferredVariants")).toContain("fr-FR");
  });

  it.each([
    ["serveur injoignable", () => Promise.reject(new TypeError("fetch failed")), "injoignable"],
    ["délai dépassé", () => Promise.reject(new DOMException("timeout", "TimeoutError")), "trop de temps"],
    ["erreur 500", () => new Response("boom", { status: 500 }), "indisponible"],
    ["langue refusée (400)", () => new Response("bad", { status: 400 }), "langue non prise en charge"],
  ])("transforme « %s » en LanguageToolError (502)", async (_cas, reponse, message) => {
    const lt = createLanguageToolClient({ baseUrl: "http://lt", timeoutMs: 1000, fetchImpl: fetchSimule(reponse) });
    const erreur = await lt.check("texte", "fr").catch((e: unknown) => e);
    expect(erreur).toBeInstanceOf(LanguageToolError);
    expect((erreur as LanguageToolError).status).toBe(502);
    expect((erreur as Error).message).toContain(message);
  });

  it("ping renvoie true si LanguageTool répond, false sinon", async () => {
    const ok = createLanguageToolClient({ baseUrl: "http://lt", timeoutMs: 1000, fetchImpl: fetchSimule(() => Response.json([])) });
    const ko = createLanguageToolClient({
      baseUrl: "http://lt",
      timeoutMs: 1000,
      fetchImpl: fetchSimule(() => Promise.reject(new TypeError("fetch failed"))),
    });
    expect(await ok.ping()).toBe(true);
    expect(await ko.ping()).toBe(false);
  });
});
