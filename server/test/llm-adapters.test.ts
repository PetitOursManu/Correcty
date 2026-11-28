/**
 * Adaptateurs LLM (OpenRouter / compatible OpenAI, Anthropic) avec des clients simulés.
 * Aucun appel réseau, aucune clé nécessaire.
 */
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { describe, expect, it, vi } from "vitest";
import { createAnthropic } from "../src/services/llm/anthropic.js";
import { createOpenAiCompatible, URL_OPENROUTER } from "../src/services/llm/openaiCompatible.js";
import { LlmError } from "../src/services/llm/types.js";

const REQUETE = { system: "consignes", user: "<texte>\nabc\n</texte>", maxTokens: 1000 };

// ---------------------------------------------------------------------------
// OpenRouter / compatible OpenAI
// ---------------------------------------------------------------------------

function clientOpenAi(impl: (corps: Record<string, unknown>) => unknown) {
  const create = vi.fn(async (corps: Record<string, unknown>) => impl(corps));
  return { create, client: { chat: { completions: { create } } } as unknown as Pick<OpenAI, "chat"> };
}

const completion = (content: string | null, finish_reason = "stop", refusal: string | null = null) => ({
  choices: [{ index: 0, finish_reason, message: { role: "assistant", content, refusal } }],
});

describe("adaptateur OpenRouter / compatible OpenAI", () => {
  it("envoie le modèle, les messages et la politique de données OpenRouter", async () => {
    const { create, client } = clientOpenAi(() => completion("Texte corrigé."));
    const llm = createOpenAiCompatible({
      nom: "openrouter",
      modele: "openai/gpt-6-luna",
      baseUrl: URL_OPENROUTER,
      timeoutMs: 1000,
      dataCollection: "deny",
      effort: "low",
      client,
    });

    expect(await llm.complete(REQUETE)).toBe("Texte corrigé.");
    expect(create.mock.calls[0]![0]).toEqual({
      model: "openai/gpt-6-luna",
      messages: [
        { role: "system", content: "consignes" },
        { role: "user", content: "<texte>\nabc\n</texte>" },
      ],
      max_tokens: 1000,
      provider: { data_collection: "deny" },
      reasoning: { effort: "low" },
    });
  });

  it("coupe le raisonnement avec l'effort « none » (OpenRouter)", async () => {
    const { create, client } = clientOpenAi(() => completion("ok"));
    const llm = createOpenAiCompatible({
      nom: "openrouter",
      modele: "deepseek/deepseek-v4.1-flash",
      baseUrl: URL_OPENROUTER,
      timeoutMs: 1000,
      effort: "none",
      client,
    });
    await llm.complete(REQUETE);
    expect(create.mock.calls[0]![0].reasoning).toEqual({ enabled: false });
  });

  it("transmet « none » tel quel à un service compatible OpenAI", async () => {
    const { create, client } = clientOpenAi(() => completion("ok"));
    const llm = createOpenAiCompatible({
      nom: "openai-compatible",
      modele: "m",
      baseUrl: "http://ollama:11434/v1",
      timeoutMs: 1000,
      effort: "none",
      client,
    });
    await llm.complete(REQUETE);
    expect(create.mock.calls[0]![0].reasoning_effort).toBe("none");
  });

  it("n'envoie pas les paramètres propres à OpenRouter à un autre service", async () => {
    const { create, client } = clientOpenAi(() => completion("ok"));
    const llm = createOpenAiCompatible({
      nom: "openai-compatible",
      modele: "mistral-small",
      baseUrl: "http://ollama:11434/v1",
      timeoutMs: 1000,
      effort: "medium",
      client,
    });
    await llm.complete(REQUETE);
    const corps = create.mock.calls[0]![0];
    expect(corps).not.toHaveProperty("provider");
    expect(corps).not.toHaveProperty("reasoning");
    expect(corps.reasoning_effort).toBe("medium");
  });

  it.each([
    ["réponse tronquée", completion("Texte coupé", "length"), "truncated"],
    ["filtre de contenu", completion(null, "content_filter"), "refusal"],
    ["refus explicite", completion(null, "stop", "Je ne peux pas."), "refusal"],
    ["réponse vide", completion("   "), "invalid_response"],
    ["aucun choix", { choices: [] }, "invalid_response"],
  ])("signale « %s »", async (_cas, reponse, kind) => {
    const { client } = clientOpenAi(() => reponse);
    const llm = createOpenAiCompatible({ nom: "openrouter", modele: "m", baseUrl: URL_OPENROUTER, timeoutMs: 1000, client });
    await expect(llm.complete(REQUETE)).rejects.toMatchObject({ kind });
  });

  it.each([
    ["clé refusée", new OpenAI.AuthenticationError(401, {}, "bad key", new Headers()), "auth"],
    ["crédit épuisé", new OpenAI.APIError(402, {}, "no credit", new Headers()), "quota"],
    ["modèle inconnu", new OpenAI.NotFoundError(404, {}, "no model", new Headers()), "config"],
    ["trop de requêtes", new OpenAI.RateLimitError(429, {}, "slow down", new Headers()), "rate_limit"],
    ["délai dépassé", new OpenAI.APIConnectionTimeoutError(), "timeout"],
    ["réseau", new OpenAI.APIConnectionError({ message: "down" }), "unavailable"],
  ])("traduit l'erreur SDK « %s » sans divulguer le message brut", async (_cas, erreurSdk, kind) => {
    const { client } = clientOpenAi(() => {
      throw erreurSdk;
    });
    const llm = createOpenAiCompatible({ nom: "openrouter", modele: "m", baseUrl: URL_OPENROUTER, timeoutMs: 1000, client });
    const erreur = await llm.complete(REQUETE).catch((e: unknown) => e);
    expect(erreur).toBeInstanceOf(LlmError);
    expect(erreur).toMatchObject({ kind });
    expect((erreur as Error).message).not.toMatch(/bad key|no credit|no model|slow down/);
  });
});

// ---------------------------------------------------------------------------
// Anthropic
// ---------------------------------------------------------------------------

function clientAnthropic(impl: (corps: Record<string, unknown>) => unknown) {
  const create = vi.fn(async (corps: Record<string, unknown>) => impl(corps));
  return { create, client: { beta: { messages: { create } } } as unknown as Pick<Anthropic, "beta"> };
}

const message = (stop_reason: string, textes: string[]) => ({
  stop_reason,
  content: [{ type: "thinking", thinking: "" }, ...textes.map((text) => ({ type: "text", text }))],
});

describe("adaptateur Anthropic", () => {
  it("assemble les blocs de texte et ignore les blocs de réflexion", async () => {
    const { client } = clientAnthropic(() => message("end_turn", ["Je suis allé ", "au marché hier."]));
    const llm = createAnthropic({ modele: "claude-opus-5-5", timeoutMs: 1000, client });
    expect(await llm.complete(REQUETE)).toBe("Je suis allé au marché hier.");
  });

  it("active le repli serveur sur les modèles qui le prennent en charge", async () => {
    const { create, client } = clientAnthropic(() => message("end_turn", ["ok"]));
    await createAnthropic({ modele: "claude-opus-5-5", timeoutMs: 1000, effort: "low", client }).complete(REQUETE);
    expect(create.mock.calls[0]![0]).toMatchObject({
      model: "claude-opus-5-5",
      system: "consignes",
      max_tokens: 1000,
      messages: [{ role: "user", content: REQUETE.user }],
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
  });

  it("n'envoie ni repli ni effort quand ils ne s'appliquent pas", async () => {
    const { create, client } = clientAnthropic(() => message("end_turn", ["ok"]));
    await createAnthropic({ modele: "claude-haiku-4-5", timeoutMs: 1000, client }).complete(REQUETE);
    const corps = create.mock.calls[0]![0];
    expect(corps).not.toHaveProperty("fallbacks");
    expect(corps).not.toHaveProperty("betas");
    expect(corps).not.toHaveProperty("output_config");
  });

  it.each([
    ["refusal", "refusal"],
    ["max_tokens", "truncated"],
  ])("vérifie la raison d'arrêt « %s » avant de lire le contenu", async (stop, kind) => {
    const { client } = clientAnthropic(() => message(stop, ["texte partiel"]));
    const llm = createAnthropic({ modele: "claude-opus-5-5", timeoutMs: 1000, client });
    await expect(llm.complete(REQUETE)).rejects.toMatchObject({ kind });
  });

  it.each([
    ["clé refusée", new Anthropic.AuthenticationError(401, {}, "bad key", new Headers()), "auth"],
    ["modèle inconnu", new Anthropic.NotFoundError(404, {}, "no model", new Headers()), "config"],
    ["surcharge", new Anthropic.InternalServerError(529, {}, "overloaded", new Headers()), "unavailable"],
    ["délai dépassé", new Anthropic.APIConnectionTimeoutError(), "timeout"],
  ])("traduit l'erreur SDK « %s »", async (_cas, erreurSdk, kind) => {
    const { client } = clientAnthropic(() => {
      throw erreurSdk;
    });
    await expect(createAnthropic({ modele: "m", timeoutMs: 1000, client }).complete(REQUETE)).rejects.toMatchObject({
      kind,
    });
  });
});
