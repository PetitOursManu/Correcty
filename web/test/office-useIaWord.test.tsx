// @vitest-environment happy-dom
/**
 * Complément Word, onglet IA : relecture IA de la sélection (ou du document)
 * et reformulation, avec un faux Word et un faux serveur.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ErreurTexte } from "../src/types";

const selection = { paragraphes: [] as { id: string; texte: string }[], toutLeDocument: false, texte: "" };
const word = vi.hoisted(() => ({
  lireParagraphesSelection: vi.fn(),
  lireTexteSelection: vi.fn(),
  remplacerErreur: vi.fn(),
  remplacerSelection: vi.fn(),
  selectionnerErreur: vi.fn(),
  ecouterSelection: vi.fn(),
  versTexte: (t: string) => t.replace(/\r/g, "\n"),
}));
vi.mock("../src/office/word", () => word);

const serveur = vi.hoisted(() => ({ analyze: vi.fn(), rewrite: vi.fn() }));
vi.mock("../src/api", async (original) => ({ ...(await original<typeof import("../src/api")>()), api: serveur }));
const { ApiError } = await import("../src/api");
const { useIaWord } = await import("../src/office/useIaWord");

/** Faux serveur : « fote » (orthographe) et « tres » (style, proposé par l'IA). */
function analyse(texte: string): ErreurTexte[] {
  const erreurs: ErreurTexte[] = [];
  for (const [mot, rep, source, category] of [
    ["fote", "faute", "languagetool", "orthographe"],
    ["tres", "très", "llm", "style"],
  ] as const) {
    for (let i = texte.indexOf(mot); i !== -1; i = texte.indexOf(mot, i + 1)) {
      erreurs.push({ id: `${mot}${i}`, offset: i, length: mot.length, message: "", shortMessage: "", category, categoryLabel: "", ruleId: mot, replacements: [rep], source });
    }
  }
  return erreurs.sort((a, b) => a.offset - b.offset);
}

type Resultat = ReturnType<typeof useIaWord>;
let dernier: Resultat;
const tokenRefuse = vi.fn();
function Sonde({ max = 10_000 }: { max?: number }) {
  dernier = useIaWord(max, tokenRefuse);
  return null;
}
let racine: Root;
const monter = async (max?: number) => {
  racine = createRoot(document.createElement("div"));
  await act(async () => racine.render(<Sonde max={max} />));
};

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  localStorage.clear();
  selection.paragraphes = [
    { id: "a", texte: "Une fote tres visible et une fote." },
    { id: "b", texte: "" },
    { id: "c", texte: "Rien ici." },
  ];
  selection.toutLeDocument = false;
  selection.texte = "Une fote tres visible et une fote.\nRien ici.";
  word.lireParagraphesSelection.mockImplementation(async () => ({ ...selection }));
  word.lireTexteSelection.mockImplementation(async () => selection.texte);
  word.remplacerErreur.mockResolvedValue({ ok: true });
  word.remplacerSelection.mockResolvedValue({ ok: true });
  word.selectionnerErreur.mockResolvedValue({ ok: true });
  serveur.analyze.mockImplementation(async (texte: string) => ({
    language: { code: "fr", name: "French" },
    errors: analyse(texte),
    llm: { status: "ok" },
  }));
  serveur.rewrite.mockImplementation(async (texte: string, mode: string) => ({
    original: texte,
    rewritten: texte.replace(/fote/g, "faute"),
    mode,
    diff: [],
    warnings: [],
  }));
  await monter();
});
afterEach(() => act(() => racine.unmount()));

const passages = () => dernier.relecture.vue!.erreurs.map((e) => dernier.relecture.vue!.texte.slice(e.offset, e.offset + e.length));

describe("relecture IA dans Word", () => {
  it("relit les paragraphes sélectionnés en une requête", async () => {
    await act(async () => dernier.relecture.relire());
    expect(serveur.analyze).toHaveBeenCalledTimes(1);
    expect(serveur.analyze).toHaveBeenCalledWith("Une fote tres visible et une fote.\n\nRien ici.", "fr");
    expect(passages()).toEqual(["fote", "tres", "fote"]);
    expect(dernier.relecture.info).toBe("Sélection relue : 3 suggestions, dont 1 de l'IA.");
    expect(dernier.relecture.vue!.erreurs.every((e) => e.id.startsWith("ia:"))).toBe(true);
  });

  it("annonce une relecture du document entier quand rien n'est sélectionné", async () => {
    selection.toutLeDocument = true;
    await act(async () => dernier.relecture.relire());
    expect(dernier.relecture.info).toMatch(/^Document relu/);
  });

  it("respecte le dictionnaire personnel", async () => {
    localStorage.setItem("correcty.dictionnaire", JSON.stringify(["fote"]));
    await act(async () => dernier.relecture.relire());
    expect(passages()).toEqual(["tres"]);
  });

  it("refuse un texte trop long sans appeler l'IA", async () => {
    act(() => racine.unmount());
    await monter(20);
    await act(async () => dernier.relecture.relire());
    expect(serveur.analyze).not.toHaveBeenCalled();
    expect(dernier.relecture.info).toMatch(/trop longue.*sélectionnez quelques paragraphes/);
  });

  it("après « Accepter », les suggestions suivantes du paragraphe restent justes", async () => {
    await act(async () => dernier.relecture.relire());
    const [premiere] = dernier.relecture.vue!.erreurs;
    await act(async () => dernier.relecture.accepter(premiere!, "faute"));
    expect(passages()).toEqual(["tres", "fote"]);
    // La suivante est appliquée sur le texte déjà corrigé, à la bonne position.
    const derniere = dernier.relecture.vue!.erreurs.at(-1)!;
    await act(async () => dernier.relecture.accepter(derniere, "faute"));
    const [erreur, texte, remplacement] = word.remplacerErreur.mock.calls[1]!;
    expect(texte).toBe("Une faute tres visible et une fote.");
    expect(texte.slice(erreur.offset, erreur.offset + erreur.length)).toBe("fote");
    expect(remplacement).toBe("faute");
  });

  it("explique un échec du remplacement (texte modifié entre-temps)", async () => {
    await act(async () => dernier.relecture.relire());
    word.remplacerErreur.mockResolvedValue({ ok: false, raison: "Le texte a changé depuis la vérification." });
    await act(async () => dernier.relecture.accepter(dernier.relecture.vue!.erreurs[0]!, "faute"));
    expect(dernier.relecture.info).toMatch(/Relancez la relecture IA/);
    expect(passages()).toHaveLength(3);
  });

  it("un token refusé renvoie à l'écran de connexion", async () => {
    serveur.analyze.mockRejectedValue(new ApiError(401, "unauthorized", "Token invalide."));
    await act(async () => dernier.relecture.relire());
    expect(tokenRefuse).toHaveBeenCalled();
  });
});

describe("reformulation de la sélection", () => {
  it("suit la sélection du document", () => {
    expect(dernier.reformulation.selection).toBe(selection.texte);
    expect(word.ecouterSelection).toHaveBeenCalled();
  });

  it("reformule la sélection actuelle et la remplace si elle n'a pas changé", async () => {
    const r = await act(async () => dernier.reformulation.appelReformulation("ancien texte", "corriger", new AbortController().signal));
    expect(serveur.rewrite).toHaveBeenCalledWith(selection.texte, "corriger", expect.anything());
    await act(async () => dernier.reformulation.remplacer(r.rewritten));
    expect(word.remplacerSelection).toHaveBeenCalledWith(selection.texte, "Une faute tres visible et une faute.\nRien ici.");
    expect(dernier.reformulation.info).toBe("Texte remplacé dans le document.");
  });

  it("ne remplace rien si la sélection a changé", async () => {
    await act(async () => dernier.reformulation.appelReformulation("", "falc", new AbortController().signal));
    word.remplacerSelection.mockResolvedValue({ ok: false, raison: "La sélection a changé : sélectionnez de nouveau le passage reformulé." });
    await act(async () => dernier.reformulation.remplacer("nouveau"));
    expect(dernier.reformulation.info).toMatch(/La sélection a changé/);
  });
});
