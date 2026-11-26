/**
 * Dédoublonnage LanguageTool / LLM par chevauchement d'offsets.
 */
import { describe, expect, it } from "vitest";
import { chevauchent, fusionnerErreurs } from "../src/lib/dedupe.js";
import type { ErreurTexte } from "../src/lib/types.js";

function erreur(source: ErreurTexte["source"], offset: number, length: number, id = `${source}-${offset}`): ErreurTexte {
  return {
    id,
    offset,
    length,
    message: "",
    shortMessage: "",
    category: source === "llm" ? "style" : "grammaire",
    categoryLabel: "",
    ruleId: "R",
    replacements: [],
    source,
  };
}

describe("chevauchent", () => {
  it("détecte un recouvrement partiel ou total", () => {
    expect(chevauchent({ offset: 0, length: 5 }, { offset: 3, length: 5 })).toBe(true);
    expect(chevauchent({ offset: 0, length: 20 }, { offset: 5, length: 2 })).toBe(true);
    expect(chevauchent({ offset: 5, length: 2 }, { offset: 0, length: 20 })).toBe(true);
  });

  it("ne considère pas deux plages adjacentes comme chevauchantes", () => {
    expect(chevauchent({ offset: 0, length: 5 }, { offset: 5, length: 3 })).toBe(false);
    expect(chevauchent({ offset: 5, length: 3 }, { offset: 0, length: 5 })).toBe(false);
  });

  it("traite une plage vide comme un point", () => {
    expect(chevauchent({ offset: 3, length: 0 }, { offset: 0, length: 5 })).toBe(true);
    expect(chevauchent({ offset: 5, length: 0 }, { offset: 0, length: 5 })).toBe(false);
  });
});

describe("fusionnerErreurs", () => {
  it("garde l'erreur LanguageTool quand une suggestion LLM la chevauche", () => {
    const lt = [erreur("languagetool", 8, 5)];
    const llm = [erreur("llm", 0, 28), erreur("llm", 30, 10)];
    const r = fusionnerErreurs(lt, llm);
    expect(r.map((e) => e.id)).toEqual(["languagetool-8", "llm-30"]);
  });

  it("entre deux suggestions LLM qui se chevauchent, garde la première (la plus utile)", () => {
    const llm = [erreur("llm", 10, 10, "prioritaire"), erreur("llm", 5, 10, "secondaire"), erreur("llm", 40, 3, "autre")];
    expect(fusionnerErreurs([], llm).map((e) => e.id)).toEqual(["prioritaire", "autre"]);
  });

  it("conserve toutes les erreurs LanguageTool, même chevauchantes entre elles", () => {
    const lt = [erreur("languagetool", 0, 10, "a"), erreur("languagetool", 5, 10, "b")];
    expect(fusionnerErreurs(lt, [])).toHaveLength(2);
  });

  it("renvoie la liste triée par position", () => {
    const r = fusionnerErreurs([erreur("languagetool", 50, 2)], [erreur("llm", 10, 2), erreur("llm", 30, 2)]);
    expect(r.map((e) => e.offset)).toEqual([10, 30, 50]);
  });
});
