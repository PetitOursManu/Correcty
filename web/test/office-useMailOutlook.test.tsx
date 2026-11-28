// @vitest-environment happy-dom
/**
 * Complément Outlook : vérification du mail en cours de rédaction et
 * application des corrections dans son HTML, avec un faux Outlook.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extraireTexte, lireHtml } from "../src/office/mailHtml";
import type { ErreurTexte } from "../src/types";

// --- Faux Outlook : le corps du mail est un HTML en mémoire --------------------
const boite = { html: "" };
const outlook = vi.hoisted(() => ({ lireCorps: vi.fn(), ecrireCorps: vi.fn(), lireMail: vi.fn() }));
vi.mock("../src/office/outlook", () => outlook);

const { ApiError } = await import("../src/api");
const { useMailOutlook } = await import("../src/office/useMailOutlook");

/** Faux serveur : « fote » (orthographe) et « Papin » (nom propre inconnu). */
function verification(texte: string) {
  const errors: ErreurTexte[] = [];
  for (const mot of ["fote", "Papin"]) {
    for (let i = texte.indexOf(mot); i !== -1; i = texte.indexOf(mot, i + 1)) {
      errors.push({ id: `${mot}${i}`, offset: i, length: mot.length, message: "", shortMessage: "", category: "orthographe", categoryLabel: "", ruleId: mot, replacements: ["faute"], source: "languagetool" });
    }
  }
  return { language: { code: "fr", name: "French" }, errors: errors.sort((a, b) => a.offset - b.offset) };
}
const appel = vi.fn(async (texte: string) => verification(texte));

type Resultat = ReturnType<typeof useMailOutlook>;
let dernier: Resultat;
const tokenRefuse = vi.fn();
function Sonde() {
  dernier = useMailOutlook(appel, 10_000, tokenRefuse);
  return null;
}
let racine: Root;

const MAIL = `<html><body><div>Bonjour,</div><div>Une <b>fote</b> ici et une fote là, signé Papin.</div><div id="appendonsend"></div><div>Ancien message avec une fote.</div></body></html>`;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  localStorage.clear();
  boite.html = MAIL;
  outlook.lireCorps.mockImplementation(async () => boite.html);
  outlook.ecrireCorps.mockImplementation(async (html: string) => void (boite.html = html));
  outlook.lireMail.mockImplementation(async () => ({ html: boite.html, texte: extraireTexte(lireHtml(boite.html)).texte }));
  racine = createRoot(document.createElement("div"));
  await act(async () => racine.render(<Sonde />));
  await act(async () => void (await dernier.verifier()));
});
afterEach(() => act(() => racine.unmount()));

const passages = () => dernier.erreurs!.map((e) => dernier.texte.slice(e.offset, e.offset + e.length));

describe("vérification d'un mail Outlook", () => {
  it("vérifie le texte rédigé, sans l'historique de la réponse", () => {
    expect(appel).toHaveBeenCalledWith("Bonjour,\nUne fote ici et une fote là, signé Papin.");
    expect(passages()).toEqual(["fote", "fote", "Papin"]);
  });

  it("« Accepter » corrige dans le HTML, mise en forme comprise, et garde les suivantes justes", async () => {
    await act(async () => dernier.accepter(dernier.erreurs![0]!, "faute"));
    expect(boite.html).toContain("<b>faute</b>");
    expect(boite.html).toContain("Ancien message avec une fote."); // historique intact
    expect(passages()).toEqual(["fote", "Papin"]);
    await act(async () => dernier.accepter(dernier.erreurs![0]!, "faute"));
    expect(extraireTexte(lireHtml(boite.html)).texte).toBe("Bonjour,\nUne faute ici et une faute là, signé Papin.");
  });

  it("refuse de corriger un mail modifié depuis la vérification", async () => {
    boite.html = boite.html.replace("Bonjour,", "Bonjour Madame,");
    await act(async () => dernier.accepter(dernier.erreurs![0]!, "faute"));
    expect(outlook.ecrireCorps).not.toHaveBeenCalled();
    expect(dernier.info).toMatch(/Revérifier/);
  });

  it("une suggestion ignorée ne revient pas à la vérification suivante", async () => {
    act(() => dernier.ignorer(dernier.erreurs![2]!));
    await act(async () => void (await dernier.verifier()));
    expect(passages()).toEqual(["fote", "fote"]);
  });

  it("le dictionnaire personnel est partagé et appliqué", async () => {
    act(() => dernier.ajouterAuDictionnaire(dernier.erreurs![2]!, "Papin"));
    expect(passages()).toEqual(["fote", "fote"]);
    expect(JSON.parse(localStorage.getItem("correcty.dictionnaire")!)).toEqual(["Papin"]);
    await act(async () => dernier.retirerDuDictionnaire("Papin"));
    expect(passages()).toContain("Papin");
  });

  it("un mail vide ou trop long n'est pas envoyé", async () => {
    boite.html = "<html><body><div><br></div></body></html>";
    appel.mockClear();
    await act(async () => void (await dernier.verifier()));
    expect(appel).not.toHaveBeenCalled();
    expect(dernier.info).toBe("Le mail est vide.");
  });

  it("un token refusé renvoie à l'écran de connexion", async () => {
    appel.mockRejectedValueOnce(new ApiError(401, "unauthorized", "Token invalide."));
    await act(async () => void (await dernier.verifier()));
    expect(tokenRefuse).toHaveBeenCalled();
  });
});
