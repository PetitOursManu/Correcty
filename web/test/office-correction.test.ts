/**
 * Complément Word : découpage en lots, positions dans les paragraphes et
 * localisation des passages (logique pure).
 */
import { describe, expect, it } from "vitest";
import {
  decouperEnLots,
  echapperRecherche,
  paragraphesModifies,
  rangOccurrence,
  repartirErreurs,
  vueGlobale,
  type ErreurParagraphe,
  type Paragraphe,
} from "../src/office/correction";
import type { ErreurTexte } from "../src/types";

const erreur = (offset: number, length: number, ruleId = "R"): ErreurTexte => ({
  id: `lt${offset}`,
  offset,
  length,
  message: "",
  shortMessage: "",
  category: "orthographe",
  categoryLabel: "",
  ruleId,
  replacements: ["x"],
  source: "languagetool",
});

const P = (id: string, texte: string): Paragraphe => ({ id, texte });

describe("decouperEnLots", () => {
  it("regroupe les paragraphes et ignore les paragraphes vides", () => {
    const { lots, tropLongs } = decouperEnLots([P("a", "Bonjour."), P("b", "  "), P("c", "Au revoir.")], 1000);
    expect(tropLongs).toEqual([]);
    expect(lots).toHaveLength(1);
    expect(lots[0]!.texte).toBe("Bonjour.\n\nAu revoir.");
    expect(lots[0]!.morceaux).toEqual([
      { id: "a", debut: 0, longueur: 8 },
      { id: "c", debut: 10, longueur: 10 },
    ]);
  });

  it("ne dépasse jamais la taille maximale d'un lot", () => {
    const paragraphes = Array.from({ length: 10 }, (_, i) => P(`p${i}`, "x".repeat(30)));
    const { lots } = decouperEnLots(paragraphes, 100);
    expect(lots.every((l) => l.texte.length <= 100)).toBe(true);
    expect(lots.flatMap((l) => l.morceaux.map((m) => m.id))).toEqual(paragraphes.map((p) => p.id));
  });

  it("écarte un paragraphe trop long pour le serveur", () => {
    const { lots, tropLongs } = decouperEnLots([P("a", "court"), P("b", "y".repeat(50))], 20);
    expect(tropLongs).toEqual(["b"]);
    expect(lots.map((l) => l.texte)).toEqual(["court"]);
  });
});

describe("repartirErreurs", () => {
  const { lots } = decouperEnLots([P("a", "Je suis aller."), P("b", "Il son partis.")], 1000);
  const lot = lots[0]!;

  it("ramène chaque erreur à son paragraphe, en position locale", () => {
    const debutB = lot.texte.indexOf("son");
    const parParagraphe = repartirErreurs(lot, [erreur(8, 5), erreur(debutB, 3)]);
    const a = parParagraphe.get("a")!;
    const b = parParagraphe.get("b")!;
    expect(a.map((e) => [e.offset, e.length, e.paragrapheId])).toEqual([[8, 5, "a"]]);
    expect(b.map((e) => [e.offset, e.length, e.paragrapheId])).toEqual([[3, 3, "b"]]);
    expect("Il son partis.".slice(b[0]!.offset, b[0]!.offset + 3)).toBe("son");
  });

  it("donne une liste vide aux paragraphes sans faute", () => {
    expect(repartirErreurs(lot, []).get("b")).toEqual([]);
  });

  it("écarte une erreur à cheval sur deux paragraphes", () => {
    const parParagraphe = repartirErreurs(lot, [erreur(12, 6)]);
    expect([...parParagraphe.values()].flat()).toEqual([]);
  });

  it("donne des identifiants uniques et stables", () => {
    const ids = [...repartirErreurs(lot, [erreur(8, 5, "R1"), erreur(8, 5, "R2")]).get("a")!].map((e) => e.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids[0]).toBe("a|8|5|R1");
  });
});

describe("paragraphesModifies", () => {
  it("ne garde que les paragraphes nouveaux ou changés", () => {
    const verifies = new Map([
      ["a", "inchangé"],
      ["b", "ancien"],
    ]);
    const modifies = paragraphesModifies([P("a", "inchangé"), P("b", "nouveau"), P("c", "ajouté")], verifies);
    expect(modifies.map((p) => p.id)).toEqual(["b", "c"]);
  });
});

describe("vueGlobale", () => {
  it("place les erreurs dans le texte complet du document", () => {
    const paragraphes = [P("a", "Bonjour."), P("b", "Il son partis.")];
    const e: ErreurParagraphe = { ...erreur(3, 3), paragrapheId: "b", id: "b|3|3|R" };
    const vue = vueGlobale(paragraphes, new Map([["b", [e]]]));
    expect(vue.texte).toBe("Bonjour.\nIl son partis.");
    expect(vue.texte.slice(vue.erreurs[0]!.offset, vue.erreurs[0]!.offset + 3)).toBe("son");
  });
});

describe("rangOccurrence", () => {
  it("compte les occurrences précédentes du passage", () => {
    const texte = "le chat et le chien et le loup";
    expect(rangOccurrence(texte, "le", 0)).toBe(0);
    expect(rangOccurrence(texte, "le", 11)).toBe(1);
    expect(rangOccurrence(texte, "le", 23)).toBe(2);
  });

  it("refuse une position qui ne correspond pas au passage", () => {
    expect(rangOccurrence("le chat", "chat", 0)).toBeNull();
    expect(rangOccurrence("le chat", "", 0)).toBeNull();
  });

  it("suit la recherche de Word, qui ne fait pas chevaucher les résultats", () => {
    expect(rangOccurrence("aaaa", "aa", 2)).toBe(1);
    expect(rangOccurrence("aaaa", "aa", 1)).toBeNull();
  });
});

describe("echapperRecherche", () => {
  it("neutralise les codes spéciaux de Word", () => {
    expect(echapperRecherche("2^3 ^p")).toBe("2^^3 ^^p");
  });
});
