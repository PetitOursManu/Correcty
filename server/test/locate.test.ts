/**
 * Localisation des extraits cités par le LLM.
 */
import { describe, expect, it } from "vitest";
import { localiserExtrait, normaliser } from "../src/lib/locate.js";

describe("localiserExtrait", () => {
  const texte = "Au marché, j’ai acheté des pommes au marché couvert.";

  it("trouve une correspondance exacte", () => {
    expect(localiserExtrait(texte, "des pommes")).toEqual({ offset: 23, length: 10 });
  });

  it("tolère une apostrophe droite à la place de l'apostrophe typographique", () => {
    const plage = localiserExtrait(texte, "j'ai acheté");
    expect(plage).not.toBeNull();
    expect(texte.slice(plage!.offset, plage!.offset + plage!.length)).toBe("j’ai acheté");
  });

  it("tolère une espace normale à la place d'une espace insécable", () => {
    const t = "Rendez-vous à 14 h 30 : soyez à l’heure !";
    const plage = localiserExtrait(t, "14 h 30");
    expect(t.slice(plage!.offset, plage!.offset + plage!.length)).toBe("14 h 30");
  });

  it("tolère une différence de casse", () => {
    expect(localiserExtrait(texte, "AU MARCHÉ COUVERT")).toEqual({ offset: 34, length: 17 });
  });

  it("ignore les espaces autour de l'extrait", () => {
    expect(localiserExtrait(texte, "  des pommes ")).toEqual({ offset: 23, length: 10 });
  });

  it("attribue les occurrences suivantes d'un mot répété", () => {
    const premiere = localiserExtrait(texte, "marché")!;
    const seconde = localiserExtrait(texte, "marché", [premiere])!;
    expect(premiere.offset).toBe(3);
    expect(seconde.offset).toBe(37);
    expect(localiserExtrait(texte, "marché", [premiere, seconde])).toBeNull();
  });

  it("renvoie null pour un extrait introuvable ou vide (suggestion inventée)", () => {
    expect(localiserExtrait(texte, "des poires")).toBeNull();
    expect(localiserExtrait(texte, "   ")).toBeNull();
  });
});

describe("normaliser", () => {
  it("préserve la longueur du texte (donc les offsets)", () => {
    const t = "« L’été » — c’est  ça…";
    expect(normaliser(t)).toHaveLength(t.length);
  });
});
