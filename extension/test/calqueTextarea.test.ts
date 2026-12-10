/**
 * Calque des soulignements d'un textarea : il disparaît quand son champ n'est plus
 * affiché (fenêtre fermée et retirée de la page, ou masquée par un parent).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ErreurTexte } from "../../web/src/types";
import { CalqueTextarea } from "../src/content/calqueTextarea";
import { racineCorrecty } from "../src/content/racine";

const TEXTE = "Je suis aller au marché.";
const ERREUR: ErreurTexte = {
  id: "e-aller",
  offset: TEXTE.indexOf("aller"),
  length: "aller".length,
  message: "",
  shortMessage: "",
  category: "grammaire",
  categoryLabel: "",
  ruleId: "R_aller",
  replacements: ["allé"],
  source: "languagetool",
};

let fenetre: HTMLDivElement;
let zone: HTMLTextAreaElement;
let calque: CalqueTextarea;

/** Le cadre du calque, dans le shadow DOM de Correcty. */
const cadre = () => racineCorrecty().querySelector<HTMLElement>(".c-cadre")!;

beforeEach(() => {
  document.body.innerHTML = '<div id="fenetre"><textarea id="z"></textarea></div>';
  fenetre = document.getElementById("fenetre") as HTMLDivElement;
  zone = document.getElementById("z") as HTMLTextAreaElement;
  // happy-dom ne calcule pas la mise en page : on donne au champ une taille réelle.
  zone.getBoundingClientRect = () => new DOMRect(10, 20, 300, 80);
  zone.value = TEXTE;
  calque = new CalqueTextarea(zone);
  calque.afficher(TEXTE, [ERREUR], null);
});
afterEach(() => calque.detruire());

describe("CalqueTextarea", () => {
  it("affiche les soulignements d'un champ visible", () => {
    expect(cadre().style.display).toBe("block");
    expect(cadre().querySelector(".c-mot")?.textContent).toBe("aller");
  });

  it("masque le calque dès que le champ est retiré de la page (fenêtre fermée)", () => {
    fenetre.remove();
    calque.repositionner();
    expect(cadre().style.display).toBe("none");
  });

  it("masque le calque quand un parent du champ passe en display: none", () => {
    fenetre.style.display = "none";
    calque.repositionner();
    expect(cadre().style.display).toBe("none");
  });

  it("masque le calque quand un parent du champ devient invisible ou transparent", () => {
    fenetre.style.visibility = "hidden";
    calque.repositionner();
    expect(cadre().style.display).toBe("none");

    fenetre.style.visibility = "";
    fenetre.style.opacity = "0";
    calque.repositionner();
    expect(cadre().style.display).toBe("none");
  });

  it("réaffiche le calque quand la fenêtre est rouverte", () => {
    fenetre.style.display = "none";
    calque.repositionner();
    fenetre.style.display = "";
    calque.repositionner();
    expect(cadre().style.display).toBe("block");
  });

  it("masque le calque d'un champ sans hauteur", () => {
    zone.getBoundingClientRect = () => new DOMRect(10, 20, 300, 0);
    calque.repositionner();
    expect(cadre().style.display).toBe("none");
  });
});
