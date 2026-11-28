/**
 * Tâches LLM indépendantes du fournisseur : nettoyage des reformulations,
 * garde-fou sur les chiffres, conversion des suggestions de style.
 */
import { describe, expect, it } from "vitest";
import {
  convertirSuggestions,
  extraireJson,
  extraireNombres,
  extraireTitres,
  MAX_SUGGESTIONS,
  nettoyerReformulation,
  verifierNombres,
  verifierTitres,
} from "../src/services/llm/tasks.js";
import { LlmError } from "../src/services/llm/types.js";

describe("nettoyerReformulation", () => {
  const original = "Je suis aller au marché hier";

  it.each([
    ["texte propre", "Je suis allé au marché hier.", "Je suis allé au marché hier."],
    ["bloc de code", "```\nJe suis allé au marché hier.\n```", "Je suis allé au marché hier."],
    ["bloc de code typé", "```text\nJe suis allé.\n```", "Je suis allé."],
    ["balises recopiées", "<texte>\nJe suis allé.\n</texte>", "Je suis allé."],
    ["guillemets droits", '"Je suis allé."', "Je suis allé."],
    ["guillemets français", "« Je suis allé. »", "Je suis allé."],
    ["espaces autour", "\n\n  Je suis allé.  \n", "Je suis allé."],
  ])("nettoie : %s", (_cas, brut, attendu) => {
    expect(nettoyerReformulation(brut, original)).toBe(attendu);
  });

  it("garde les guillemets si l'original en avait", () => {
    expect(nettoyerReformulation("« Bienvenue à tous ! »", "« bienvenue a tous »")).toBe("« Bienvenue à tous ! »");
  });

  it("préserve les sauts de ligne internes", () => {
    expect(nettoyerReformulation("Phrase 1.\n\nPhrase 2.", original)).toBe("Phrase 1.\n\nPhrase 2.");
  });
});

describe("garde-fou sur les chiffres", () => {
  it("extrait les nombres en ignorant les espaces de groupement", () => {
    expect(extraireNombres("Le 12 mars 2026 à 14h30, 1 200,50 € et 04 76 12 34 56")).toEqual([
      "12",
      "2026",
      "14",
      "30",
      "1200,50",
      "0476123456",
    ]);
  });

  it("ne signale rien si tous les chiffres sont conservés", () => {
    expect(verifierNombres("Rendez-vous le 12 mars à 14h30.", "Rendez-vous le jeudi 12 mars à 14 h 30.")).toEqual([]);
  });

  it("signale un chiffre disparu ou modifié", () => {
    const avertissements = verifierNombres("85 travailleurs, le 12 mars 2026.", "Les travailleurs, le 13 mars 2026.");
    expect(avertissements).toHaveLength(1);
    expect(avertissements[0]).toContain("85");
    expect(avertissements[0]).toContain("12");
  });
});

describe("garde-fou sur les titres", () => {
  const ARTICLE =
    "Retour sur notre journée portes ouvertes\n\nJeudi dernier, l'établissement a accueilli 120 visiteurs.\n\n" +
    "Un atelier très apprécié\n\nLa blanchisserie a eu du succès.\n\n#établissement #Inclusion";

  it("repère le titre et les intertitres, mais pas les hashtags ni les phrases", () => {
    expect(extraireTitres(ARTICLE)).toEqual(["Retour sur notre journée portes ouvertes", "Un atelier très apprécié"]);
  });

  it("ne prend pas pour un titre une dernière ligne sans point, ni un texte d'une seule ligne", () => {
    expect(extraireTitres("Bonjour à tous\n\nMerci de votre venue\n\nÀ bientôt")).toEqual(["Bonjour à tous", "Merci de votre venue"]);
    expect(extraireTitres("Un texte sans point final")).toEqual([]);
  });

  it("signale un titre supprimé par la reformulation (cas réel observé en FALC)", () => {
    const falc = "Jeudi dernier, l'établissement a reçu 120 visiteurs.\n\nUn atelier très apprécié\n\nLa blanchisserie a plu.";
    const avertissements = verifierTitres(ARTICLE, falc);
    expect(avertissements).toHaveLength(1);
    expect(avertissements[0]).toContain("Retour sur notre journée portes ouvertes");
  });

  it("accepte un titre conservé ou simplifié", () => {
    const simplifie = "Notre journée portes ouvertes\n\nJeudi, 120 visiteurs.\n\nUn atelier apprécié\n\nSuccès.";
    expect(verifierTitres(ARTICLE, simplifie)).toEqual([]);
  });
});

describe("extraireJson", () => {
  it("lit un JSON entouré de texte ou d'un bloc de code", () => {
    expect(extraireJson('Voici :\n```json\n{"suggestions":[]}\n```')).toEqual({ suggestions: [] });
  });

  it("lève une LlmError si la réponse n'est pas du JSON", () => {
    expect(() => extraireJson("Désolé, je ne peux pas.")).toThrow(LlmError);
    expect(() => extraireJson("{ pas du json }")).toThrow(LlmError);
  });
});

describe("convertirSuggestions", () => {
  const texte = "Au marché, j'ai acheté des pommes au marché couvert. Bref c'était trop cool.";

  it("convertit au format normalisé avec source « llm » et offsets calculés par le serveur", () => {
    const [e] = convertirSuggestions(texte, {
      suggestions: [
        { extrait: "trop cool", type: "ton", message: "Trop familier.", remplacement: "très agréable" },
      ],
    });
    expect(e).toMatchObject({
      offset: texte.indexOf("trop cool"),
      length: 9,
      category: "style",
      shortMessage: "Ton",
      ruleId: "LLM_TON",
      replacements: ["très agréable"],
      source: "llm",
      message: "Trop familier.",
    });
  });

  it("classe une faute d'accord signalée par le LLM en grammaire", () => {
    const t = "Les personnes accompagnées par l'établissement a participé au forum.";
    const [e] = convertirSuggestions(t, {
      suggestions: [{ extrait: "a", type: "accord", message: "Le sujet est « Les personnes ».", remplacement: "ont" }],
    });
    expect(e).toMatchObject({ category: "grammaire", shortMessage: "Accord", ruleId: "LLM_ACCORD", replacements: ["ont"] });
    // Le mot isolé « a », pas le « a » au début d'« accompagnées ».
    expect(e!.offset).toBe(t.indexOf(" a ") + 1);
  });

  it("utilise le contexte pour choisir la bonne occurrence d'un mot répété", () => {
    const t = "Le stand est prêt. Les bénévoles de la fête est arrivés tôt.";
    const [e] = convertirSuggestions(t, {
      suggestions: [{ extrait: "est", contexte: "la fête est arrivés", type: "accord", message: "m", remplacement: "sont" }],
    });
    expect(e!.offset).toBe(t.lastIndexOf("est"));
  });

  it("écarte les extraits introuvables (suggestion inventée par le modèle)", () => {
    const r = convertirSuggestions(texte, {
      suggestions: [
        { extrait: "des poires", type: "repetition", message: "x" },
        { extrait: "des pommes", type: "repetition", message: "y" },
      ],
    });
    expect(r.map((e) => texte.slice(e.offset, e.offset + e.length))).toEqual(["des pommes"]);
  });

  it("place deux suggestions sur le même mot répété à deux endroits différents", () => {
    const r = convertirSuggestions(texte, {
      suggestions: [
        { extrait: "marché", type: "repetition", message: "a" },
        { extrait: "marché", type: "repetition", message: "b" },
      ],
    });
    expect(r.map((e) => e.offset)).toEqual([3, texte.lastIndexOf("marché")]);
  });

  it("tolère les champs invalides ou manquants", () => {
    const r = convertirSuggestions(texte, {
      suggestions: [
        { extrait: "Bref", type: "inconnu", message: 42 }, // type inconnu → autre, message vide → défaut
        { extrait: "trop cool", type: "ton", message: "m", remplacement: "trop cool" }, // remplacement identique → aucun
        { pas_un_extrait: true },
        "n'importe quoi",
      ],
    });
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ ruleId: "LLM_AUTRE", shortMessage: "Style", message: "Suggestion de style." });
    expect(r[1]!.replacements).toEqual([]);
  });

  it("accepte une réponse sans tableau de suggestions", () => {
    expect(convertirSuggestions(texte, {})).toEqual([]);
    expect(convertirSuggestions(texte, { suggestions: "rien" })).toEqual([]);
  });

  it(`limite le nombre de suggestions à ${MAX_SUGGESTIONS}`, () => {
    const long = Array.from({ length: 30 }, (_, i) => `mot${i}`).join(" ");
    const suggestions = Array.from({ length: 30 }, (_, i) => ({ extrait: `mot${i}`, type: "autre", message: "m" }));
    expect(convertirSuggestions(long, { suggestions })).toHaveLength(MAX_SUGGESTIONS);
  });
});
