/**
 * Réglages : priorité des valeurs imposées par l'administrateur (GPO), validation, pause par site.
 */
import { describe, expect, it } from "vitest";
import { actifSur, DEFAUTS, fusionnerReglages, normaliserServeur } from "../src/commun/reglages";

describe("fusionnerReglages", () => {
  it("applique les valeurs par défaut", () => {
    expect(fusionnerReglages({}, {})).toEqual({ reglages: DEFAUTS, geres: [] });
  });

  it("donne la priorité aux valeurs imposées par stratégie (GPO)", () => {
    const { reglages, geres } = fusionnerReglages(
      { serveur: "https://local.exemple.fr", token: "token-local" },
      { serveur: "https://correcty.example.org/", token: "token-gpo", inconnu: "x" },
    );
    expect(reglages.serveur).toBe("https://correcty.example.org");
    expect(reglages.token).toBe("token-gpo");
    expect(geres).toEqual(["serveur", "token"]);
  });

  it("ignore une valeur de stratégie vide", () => {
    const { reglages, geres } = fusionnerReglages({ token: "token-local" }, { token: "  " });
    expect(reglages.token).toBe("token-local");
    expect(geres).toEqual([]);
  });

  it("corrige les valeurs invalides", () => {
    const { reglages } = fusionnerReglages(
      { serveur: "pas une url", langue: "klingon" as never, sitesEnPause: "x" as never },
      {},
    );
    expect(reglages.serveur).toBe(DEFAUTS.serveur);
    expect(reglages.langue).toBe("fr");
    expect(reglages.sitesEnPause).toEqual([]);
  });

  it("nettoie le dictionnaire stocké", () => {
    const { reglages } = fusionnerReglages({ dictionnaire: ["Papin", 4, "deux mots", "Papin"] as never }, {});
    expect(reglages.dictionnaire).toEqual(["Papin"]);
    expect(fusionnerReglages({}, {}).reglages.dictionnaire).toEqual([]);
  });
});

describe("normaliserServeur", () => {
  it.each([
    ["https://correcty.exemple.fr/", "https://correcty.exemple.fr"],
    ["  http://localhost:3100// ", "http://localhost:3100"],
    ["ftp://serveur", null],
    ["javascript:alert(1)", null],
    ["", null],
  ])("%s → %s", (entree, attendu) => {
    expect(normaliserServeur(entree)).toBe(attendu);
  });
});

describe("actifSur", () => {
  it("respecte l'interrupteur général et la pause par site", () => {
    expect(actifSur({ actif: true, sitesEnPause: [] }, "www.facebook.com")).toBe(true);
    expect(actifSur({ actif: true, sitesEnPause: ["www.facebook.com"] }, "www.facebook.com")).toBe(false);
    expect(actifSur({ actif: true, sitesEnPause: ["www.facebook.com"] }, "www.linkedin.com")).toBe(true);
    expect(actifSur({ actif: false, sitesEnPause: [] }, "www.linkedin.com")).toBe(false);
  });
});
