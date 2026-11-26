/**
 * Diff au niveau des mots (calculé côté serveur pour /api/rewrite).
 */
import { describe, expect, it } from "vitest";
import { diffMots, reconstruire } from "../src/lib/diff.js";

const montrer = (original: string, modifie: string) =>
  diffMots(original, modifie)
    .map((s) => (s.type === "equal" ? s.value : s.type === "added" ? `[+${s.value}]` : `[-${s.value}]`))
    .join("");

describe("diffMots", () => {
  it("isole le mot corrigé", () => {
    expect(montrer("Je suis aller au marché hier", "Je suis allé au marché hier.")).toBe(
      "Je suis [-aller][+allé] au marché hier[+.]",
    );
  });

  it("traite les mots accentués comme des mots entiers", () => {
    expect(montrer("une fete réussie", "une fête réussie")).toBe("une [-fete][+fête] réussie");
  });

  it("renvoie un seul segment « equal » pour deux textes identiques", () => {
    expect(diffMots("Bonjour à tous.", "Bonjour à tous.")).toEqual([{ type: "equal", value: "Bonjour à tous." }]);
  });

  it("fusionne les segments consécutifs de même type", () => {
    const segments = diffMots("a b c", "x y z");
    for (let i = 1; i < segments.length; i++) {
      expect(segments[i]?.type).not.toBe(segments[i - 1]?.type);
    }
  });

  it("gère les textes vides", () => {
    expect(diffMots("", "Nouveau texte")).toEqual([{ type: "added", value: "Nouveau texte" }]);
    expect(diffMots("Ancien texte", "")).toEqual([{ type: "removed", value: "Ancien texte" }]);
  });

  // Propriété essentielle pour l'interface : le diff permet de reconstituer
  // exactement les deux textes, espaces, retours à la ligne et émojis compris.
  it.each([
    ["Je suis aller au marché hier", "Je suis allé au marché hier."],
    ["Ligne 1\n\nLigne  2\tfin", "Ligne un\nLigne 2 fin\n"],
    ["L'établissement ouvre ses portes 🎉 le 12 mars à 14h30 !", "L’établissement ouvre ses portes le jeudi 12 mars 2026 à 14 h 30 ! 🎉"],
    ["« Bonjour », dit-il ; « au revoir ».", "« Bonjour », a-t-il dit."],
    ["", ""],
  ])("reconstitue exactement l'original et la reformulation (%#)", (original, modifie) => {
    const segments = diffMots(original, modifie);
    expect(reconstruire(segments, "original")).toBe(original);
    expect(reconstruire(segments, "modifie")).toBe(modifie);
  });
});
