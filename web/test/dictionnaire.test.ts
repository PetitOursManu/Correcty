/**
 * Dictionnaire personnel : mots acceptés, liste stockée et filtrage des fautes.
 */
import { describe, expect, it } from "vitest";
import {
  ajouterMot,
  filtrerDictionnaire,
  lireMots,
  normaliserMot,
  peutAjouterAuDictionnaire,
  TAILLE_DICTIONNAIRE_MAX,
} from "../src/lib/dictionnaire";
import type { Categorie, ErreurTexte } from "../src/types";

const erreur = (texte: string, extrait: string, category: Categorie = "orthographe"): ErreurTexte => ({
  id: extrait,
  offset: texte.indexOf(extrait),
  length: extrait.length,
  message: "",
  shortMessage: "",
  category,
  categoryLabel: "",
  ruleId: "R",
  replacements: [],
  source: "languagetool",
});

describe("normaliserMot", () => {
  it("garde un mot, sans espaces autour", () => {
    expect(normaliserMot("  Elisa30 ")).toBe("Elisa30");
  });
  it("refuse le vide, les expressions et les textes trop longs", () => {
    expect(normaliserMot("  ")).toBeNull();
    expect(normaliserMot("deux mots")).toBeNull();
    expect(normaliserMot("x".repeat(61))).toBeNull();
  });
  it("unifie les formes Unicode des accents", () => {
    expect(normaliserMot("Nîmes".normalize("NFD"))).toBe("Nîmes");
  });
});

describe("peutAjouterAuDictionnaire", () => {
  it("seulement pour une faute d'orthographe sur un mot", () => {
    const texte = "Je suis aller chez Papin.";
    expect(peutAjouterAuDictionnaire(erreur(texte, "Papin"), "Papin")).toBe(true);
    expect(peutAjouterAuDictionnaire(erreur(texte, "aller", "grammaire"), "aller")).toBe(false);
    expect(peutAjouterAuDictionnaire(erreur(texte, "suis aller"), "suis aller")).toBe(false);
  });
});

describe("ajouterMot", () => {
  it("trie, sans doublon", () => {
    expect(ajouterMot(ajouterMot(["Papin"], "Élisa"), "Papin")).toEqual(["Élisa", "Papin"]);
  });
  it("ignore un mot refusé", () => {
    expect(ajouterMot(["a"], "deux mots")).toEqual(["a"]);
  });
});

describe("lireMots", () => {
  it("écarte les valeurs inattendues", () => {
    expect(lireMots(["Papin", 3, "Papin", "", null, "deux mots"])).toEqual(["Papin"]);
    expect(lireMots("Papin")).toEqual([]);
  });
  it("limite la taille", () => {
    expect(lireMots(Array.from({ length: TAILLE_DICTIONNAIRE_MAX + 10 }, (_, i) => `m${i}`))).toHaveLength(TAILLE_DICTIONNAIRE_MAX);
  });
});

describe("filtrerDictionnaire", () => {
  const texte = "Papin est allé chez Papin ; il son parti.";
  const erreurs = [erreur(texte, "Papin"), erreur(texte, "son", "grammaire"), erreur(texte, "parti")];

  it("retire les fautes d'orthographe sur les mots du dictionnaire", () => {
    expect(filtrerDictionnaire(erreurs, texte, new Set(["Papin"])).map((e) => e.id)).toEqual(["son", "parti"]);
  });
  it("garde les autres catégories, même sur un mot du dictionnaire", () => {
    expect(filtrerDictionnaire(erreurs, texte, new Set(["son"])).map((e) => e.id)).toEqual(["Papin", "son", "parti"]);
  });
  it("respecte la casse (un nom propre n'excuse pas le mot commun)", () => {
    expect(filtrerDictionnaire(erreurs, texte, new Set(["papin"]))).toHaveLength(3);
  });
});
