/**
 * Normalisation des réponses LanguageTool vers le format Correcty.
 */
import { describe, expect, it } from "vitest";
import {
  categoriser,
  idErreur,
  MAX_REMPLACEMENTS,
  normaliserMatch,
  normaliserReponse,
  type LtMatch,
} from "../src/lib/normalize.js";

/** Réponse réelle de LanguageTool 6.8 pour « Je suis aller au marché hier » (simplifiée). */
const MATCH_ALLER: LtMatch = {
  message: "Un participe passé semble plus approprié.",
  shortMessage: "être + participe passé",
  offset: 8,
  length: 5,
  replacements: [{ value: "allé" }, { value: "allés" }, { value: "allée" }, { value: "allées" }],
  rule: {
    id: "ETRE_VPPA_OU_ADJ",
    subId: "51",
    description: "être + participe passé",
    issueType: "uncategorized",
    category: { id: "CAT_GRAMMAIRE", name: "Grammaire" },
  },
};

describe("categoriser", () => {
  it.each([
    ["CAT_GRAMMAIRE", "grammaire"],
    ["AGREEMENT", "grammaire"],
    ["CAT_HOMONYMES_PARONYMES", "grammaire"],
    ["TYPOS", "orthographe"],
    ["CAT_MAJUSCULES", "orthographe"],
    ["PONCTUATION_VIRGULE", "ponctuation"],
    ["CAT_TYPOGRAPHIE", "typographie"],
    ["TYPOGRAPHY", "typographie"],
    ["CAT_PLEONASMES", "style"],
    ["REPETITIONS_STYLE", "style"],
  ] as const)("catégorie LanguageTool %s → %s", (id, attendu) => {
    expect(categoriser({ ...MATCH_ALLER, rule: { category: { id } } })).toBe(attendu);
  });

  it("reconnaît une catégorie inconnue par motif (nouvelle version de LanguageTool)", () => {
    expect(categoriser({ ...MATCH_ALLER, rule: { category: { id: "CAT_PONCTUATION_NOUVELLE" } } })).toBe("ponctuation");
    expect(categoriser({ ...MATCH_ALLER, rule: { category: { id: "CAT_ACCORDS_DIVERS" } } })).toBe("grammaire");
  });

  it("range les règles d'espacement de MISC en typographie", () => {
    expect(
      categoriser({ ...MATCH_ALLER, rule: { id: "FRENCH_WHITESPACE", category: { id: "MISC" }, issueType: "uncategorized" } }),
    ).toBe("typographie");
  });

  it("se replie sur issueType quand la catégorie est inconnue", () => {
    expect(categoriser({ ...MATCH_ALLER, rule: { category: { id: "XYZ" }, issueType: "misspelling" } })).toBe(
      "orthographe",
    );
  });

  it("renvoie « autre » sans aucune information exploitable", () => {
    expect(categoriser({ ...MATCH_ALLER, rule: { category: { id: "MISC" }, issueType: "uncategorized" } })).toBe("autre");
    expect(categoriser({ ...MATCH_ALLER, rule: undefined })).toBe("autre");
  });
});

describe("normaliserMatch", () => {
  const texte = "Je suis aller au marché hier";

  it("produit le format normalisé attendu", () => {
    expect(normaliserMatch(MATCH_ALLER, texte.length)).toEqual({
      id: idErreur("languagetool", "ETRE_VPPA_OU_ADJ[51]", 8, 5),
      offset: 8,
      length: 5,
      message: "Un participe passé semble plus approprié.",
      shortMessage: "être + participe passé",
      category: "grammaire",
      categoryLabel: "Grammaire",
      ruleId: "ETRE_VPPA_OU_ADJ[51]",
      replacements: ["allé", "allés", "allée", "allées"],
      source: "languagetool",
    });
  });

  it("dédoublonne, filtre les vides et limite le nombre de remplacements", () => {
    const valeurs = ["a", "a", "", "b", "c", "d", "e", "f", "g"].map((value) => ({ value }));
    const e = normaliserMatch({ ...MATCH_ALLER, replacements: valeurs }, texte.length);
    expect(e?.replacements).toEqual(["a", "b", "c", "d", "e"]);
    expect(e?.replacements).toHaveLength(MAX_REMPLACEMENTS);
  });

  it("utilise la description de la règle si shortMessage est vide", () => {
    expect(normaliserMatch({ ...MATCH_ALLER, shortMessage: "" }, texte.length)?.shortMessage).toBe(
      "être + participe passé",
    );
  });

  it.each([
    ["offset négatif", { offset: -1 }],
    ["dépasse la fin du texte", { offset: 25, length: 10 }],
    ["offset non entier", { offset: 1.5 }],
  ])("écarte une correspondance incohérente (%s)", (_cas, surcharge) => {
    expect(normaliserMatch({ ...MATCH_ALLER, ...surcharge }, texte.length)).toBeNull();
  });

  it("donne un identifiant stable pour la même erreur au même endroit", () => {
    const a = normaliserMatch(MATCH_ALLER, texte.length);
    const b = normaliserMatch({ ...MATCH_ALLER, message: "autre message" }, texte.length);
    expect(a?.id).toBe(b?.id);
    expect(a?.id).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe("normaliserReponse", () => {
  it("trie les erreurs par position et conserve la langue détectée", () => {
    const r = normaliserReponse(
      {
        language: { code: "fr", name: "French", detectedLanguage: { code: "fr", name: "French", confidence: 0.92 } },
        matches: [
          { ...MATCH_ALLER, offset: 17, length: 6 },
          MATCH_ALLER,
          { ...MATCH_ALLER, offset: 999 }, // incohérent : écarté
        ],
      },
      28,
    );
    expect(r.errors.map((e) => e.offset)).toEqual([8, 17]);
    expect(r.language).toEqual({
      code: "fr",
      name: "French",
      detected: { code: "fr", name: "French", confidence: 0.92 },
    });
  });

  it("supporte une réponse vide", () => {
    expect(normaliserReponse({}, 0)).toEqual({ language: { code: "", name: "" }, errors: [] });
  });
});
