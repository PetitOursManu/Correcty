/**
 * Panneau Office publié (GitHub Pages) : adresse du serveur saisie par l'utilisateur.
 */
import { describe, expect, it } from "vitest";
import { normaliserAdresse } from "../src/office/autonome";

describe("normaliserAdresse", () => {
  it("garde l'origine, sans « / » final", () => {
    expect(normaliserAdresse(" https://correcty.example.org/ ")).toBe("https://correcty.example.org");
    expect(normaliserAdresse("http://localhost:3100")).toBe("http://localhost:3100");
  });
  it("accepte un serveur installé dans un sous-dossier", () => {
    expect(normaliserAdresse("https://exemple.org/correcty/")).toBe("https://exemple.org/correcty");
  });
  it("refuse ce qui n'est pas une adresse web", () => {
    expect(normaliserAdresse("correcty.example.org")).toBeNull();
    expect(normaliserAdresse("ftp://exemple.org")).toBeNull();
    expect(normaliserAdresse("")).toBeNull();
  });
});
