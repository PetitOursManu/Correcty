// @vitest-environment happy-dom
/**
 * Complément Word : enchaînement complet de la correction (vérification par
 * lots, revérification des seuls paragraphes modifiés, soulignement, actions
 * du panneau et de la carte de Word), avec un faux Word et un faux serveur.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EcouteursDocument } from "../src/office/word";
import type { ErreurTexte } from "../src/types";

// --- Faux document Word -------------------------------------------------------
const doc = { paragraphes: [] as { id: string; texte: string }[] };
let ecouteurs: EcouteursDocument | null = null;
const word = vi.hoisted(() => ({
  capacitesWord: vi.fn(() => ({ direct: true, soulignement: true })),
  lireParagraphes: vi.fn(),
  souligner: vi.fn(),
  ecouterDocument: vi.fn(),
  remplacerErreur: vi.fn(),
  selectionnerErreur: vi.fn(),
  appliquerDepuisCarte: vi.fn(),
  supprimerAnnotation: vi.fn(),
}));
vi.mock("../src/office/word", () => word);

// --- Faux serveur : chaque « fote » est une faute d'orthographe ----------------
const check = vi.hoisted(() => vi.fn());
vi.mock("../src/api", async (original) => ({ ...(await original<typeof import("../src/api")>()), api: { check } }));
const { ApiError } = await import("../src/api");
const { useCorrectionWord } = await import("../src/office/useCorrectionWord");

function fautes(texte: string): ErreurTexte[] {
  const erreurs: ErreurTexte[] = [];
  for (let i = texte.indexOf("fote"); i !== -1; i = texte.indexOf("fote", i + 1)) {
    erreurs.push({
      id: `lt${i}`,
      offset: i,
      length: 4,
      message: "Faute d'orthographe.",
      shortMessage: "",
      category: "orthographe",
      categoryLabel: "",
      ruleId: "ORTHO",
      replacements: ["faute"],
      source: "languagetool",
    });
  }
  return erreurs;
}

type Resultat = ReturnType<typeof useCorrectionWord>;
let dernier: Resultat;
const tokenRefuse = vi.fn();
function Sonde() {
  dernier = useCorrectionWord(10_000, tokenRefuse);
  return null;
}

let racine: Root;
const attendre = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.clearAllMocks();
  doc.paragraphes = [
    { id: "a", texte: "Une fote ici." },
    { id: "b", texte: "Rien à signaler." },
    { id: "c", texte: "" },
  ];
  word.lireParagraphes.mockImplementation(async () => doc.paragraphes.map((p) => ({ ...p })));
  word.souligner.mockImplementation(async (ps: { erreurs: { id: string }[] }[]) => {
    const m = new Map<string, string>();
    for (const p of ps) for (const e of p.erreurs) m.set(`ann:${e.id}`, e.id);
    return m;
  });
  word.ecouterDocument.mockImplementation(async (e: EcouteursDocument) => void (ecouteurs = e));
  word.remplacerErreur.mockResolvedValue({ ok: true });
  word.selectionnerErreur.mockResolvedValue({ ok: true });
  word.appliquerDepuisCarte.mockResolvedValue(undefined);
  word.supprimerAnnotation.mockResolvedValue(undefined);
  check.mockImplementation(async (texte: string) => ({ language: { code: "fr", name: "French" }, errors: fautes(texte) }));

  localStorage.clear();
  racine = createRoot(document.createElement("div"));
  await act(async () => racine.render(<Sonde />));
  await attendre();
});

afterEach(() => {
  act(() => racine.unmount());
  vi.useRealTimers();
});

describe("correction d'un document Word", () => {
  it("vérifie tout le document en une requête et souligne les fautes", () => {
    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith("Une fote ici.\n\nRien à signaler.", "fr");
    expect(dernier.etat).toEqual({ type: "pret", tropLongs: 0 });
    const [e] = dernier.vue.erreurs;
    expect(dernier.vue.texte.slice(e!.offset, e!.offset + e!.length)).toBe("fote");
    // Soulignement : position locale dans le paragraphe « a » ; « b » et « c » sans faute.
    const appel = word.souligner.mock.calls[0]![0] as { id: string; erreurs: { offset: number }[] }[];
    expect(appel.map((p) => [p.id, p.erreurs.map((x) => x.offset)])).toEqual([
      ["a", [4]],
      ["b", []],
      ["c", []],
    ]);
  });

  it("ne revérifie que le paragraphe modifié, après une pause", async () => {
    doc.paragraphes[1]!.texte = "Encore une fote.";
    ecouteurs!.changement();
    await attendre(500);
    expect(check).toHaveBeenCalledTimes(1); // pas avant la fin de la pause
    await attendre(600);
    expect(check).toHaveBeenCalledTimes(2);
    expect(check).toHaveBeenLastCalledWith("Encore une fote.", "fr");
    expect(dernier.vue.erreurs).toHaveLength(2);
    const appel = word.souligner.mock.calls[1]![0] as { id: string }[];
    expect(appel.map((p) => p.id)).toEqual(["b"]);
  });

  it("une suggestion ignorée disparaît et ne revient pas", async () => {
    const [e] = dernier.vue.erreurs;
    await act(async () => dernier.ignorer(e!));
    expect(dernier.vue.erreurs).toHaveLength(0);
    expect(word.supprimerAnnotation).toHaveBeenCalledWith(`ann:${e!.id}`);
    // Le paragraphe est modifié ailleurs : la faute ignorée reste ignorée.
    doc.paragraphes[0]!.texte = "Une fote ici, encore.";
    ecouteurs!.changement();
    await attendre(1100);
    expect(dernier.vue.erreurs).toHaveLength(0);
  });

  it("« Accepter » dans le panneau remplace le passage dans Word", async () => {
    const [e] = dernier.vue.erreurs;
    await act(async () => dernier.accepter(e!, "faute"));
    const [erreurLocale, texte, remplacement] = word.remplacerErreur.mock.calls[0]!;
    expect([erreurLocale.offset, erreurLocale.paragrapheId, texte, remplacement]).toEqual([4, "a", "Une fote ici.", "faute"]);
    expect(dernier.vue.erreurs).toHaveLength(0);
  });

  it("signale un texte modifié entre-temps et relance la vérification", async () => {
    word.remplacerErreur.mockResolvedValue({ ok: false, raison: "Le texte a changé." });
    await act(async () => dernier.accepter(dernier.vue.erreurs[0]!, "faute"));
    expect(dernier.message).toBe("Le texte a changé.");
    expect(dernier.vue.erreurs).toHaveLength(1);
  });

  it("une suggestion choisie dans la carte de Word est appliquée", async () => {
    const id = dernier.vue.erreurs[0]!.id;
    await act(async () => ecouteurs!.action(`ann:${id}`, "Accept", "faute"));
    expect(word.appliquerDepuisCarte).toHaveBeenCalledWith(`ann:${id}`, "faute");
    expect(dernier.vue.erreurs).toHaveLength(0);
  });

  it("un refus dans la carte de Word vaut « Ignorer »", async () => {
    const id = dernier.vue.erreurs[0]!.id;
    await act(async () => ecouteurs!.action(`ann:${id}`, "Reject", ""));
    expect(word.supprimerAnnotation).toHaveBeenCalledWith(`ann:${id}`);
    expect(dernier.vue.erreurs).toHaveLength(0);
  });

  it("un clic sur un passage souligné active sa suggestion", async () => {
    const id = dernier.vue.erreurs[0]!.id;
    await act(async () => ecouteurs!.clic(`ann:${id}`));
    expect(dernier.activeId).toBe(id);
  });

  it("un token refusé renvoie à l'écran de connexion", async () => {
    check.mockRejectedValue(new ApiError(401, "unauthorized", "Token invalide."));
    await act(async () => dernier.verifier());
    expect(tokenRefuse).toHaveBeenCalled();
  });

  it("un mot ajouté au dictionnaire n'est plus signalé, même après modification", async () => {
    const [e] = dernier.vue.erreurs;
    await act(async () => dernier.ajouterAuDictionnaire(e!, "fote"));
    expect(dernier.vue.erreurs).toHaveLength(0);
    expect(dernier.dictionnaire).toEqual(["fote"]);
    expect(JSON.parse(localStorage.getItem("correcty.dictionnaire")!)).toEqual(["fote"]);
    // Les soulignements du paragraphe sont refaits, sans le mot.
    const appel = word.souligner.mock.calls.at(-1)![0] as { id: string; erreurs: unknown[] }[];
    expect(appel).toEqual([{ id: "a", erreurs: [] }]);
    // Une nouvelle occurrence ailleurs n'est pas signalée non plus.
    doc.paragraphes[1]!.texte = "Encore une fote.";
    ecouteurs!.changement();
    await attendre(1100);
    expect(dernier.vue.erreurs).toHaveLength(0);
  });

  it("retirer un mot du dictionnaire le fait signaler de nouveau", async () => {
    await act(async () => dernier.ajouterAuDictionnaire(dernier.vue.erreurs[0]!, "fote"));
    await act(async () => dernier.retirerDuDictionnaire("fote"));
    await attendre();
    expect(dernier.dictionnaire).toEqual([]);
    expect(dernier.vue.erreurs).toHaveLength(1);
  });

  it("explique un quota dépassé", async () => {
    check.mockRejectedValue(new ApiError(429, "rate_limited", "Trop de requêtes."));
    await act(async () => dernier.verifier());
    expect(dernier.etat).toEqual({ type: "erreur", message: "Trop de vérifications d'affilée : réessayez dans une minute." });
  });
});
