/**
 * Échap avec une carte Correcty ouverte : seule la carte se ferme, le site ne voit
 * pas la touche (ni ses écouteurs, ni son comportement natif). Les autres touches,
 * et Échap sans carte, arrivent au site comme d'habitude.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ErreurTexte } from "../../web/src/types";
import { Carte } from "../src/content/carte";
import { gestionClavier, type GestionClavier } from "../src/content/clavier";
import { vientDeCorrecty } from "../src/content/racine";

const ERREUR: ErreurTexte = {
  id: "e1",
  offset: 8,
  length: 5,
  message: "Le participe passé s'accorde.",
  shortMessage: "Accord",
  category: "grammaire",
  categoryLabel: "Grammaire",
  ruleId: "TEST",
  replacements: ["allé"],
  source: "languagetool",
};

let carte: Carte;
let clavier: GestionClavier;
let champ: HTMLTextAreaElement;
/** Touches reçues par le site (écouteurs en capture sur document, comme Kanby, et sur le champ). */
let recues: string[];
const ecouteurSite = (e: Event) => recues.push(`${e.type}:${(e as KeyboardEvent).key}`);

const ouvrirCarte = () => carte.afficher(ERREUR, "aller", new DOMRect(10, 10, 40, 16), champ, {
  accepter: () => undefined,
  ignorer: () => undefined,
  ouvrirIA: () => undefined,
});

/** Envoie une touche à l'élément qui a le focus ; renvoie l'évènement (pour defaultPrevented). */
function touche(type: "keydown" | "keyup", key: string, options: KeyboardEventInit = {}, cible?: EventTarget): KeyboardEvent {
  const e = new KeyboardEvent(type, { key, bubbles: true, cancelable: true, composed: true, ...options });
  (cible ?? document.activeElement ?? document.body).dispatchEvent(e);
  return e;
}

/** Bouton de la carte (racine en shadow DOM fermé : accès par l'objet Carte). */
const boutonCarte = () => (carte as unknown as { element: HTMLElement }).element.querySelector("button")!;

beforeEach(() => {
  document.body.innerHTML = '<textarea id="champ">Je suis aller au marché.</textarea>';
  champ = document.getElementById("champ") as HTMLTextAreaElement;
  champ.focus();
  recues = [];
  carte = new Carte();
  clavier = gestionClavier(carte, vientDeCorrecty);
  window.addEventListener("keydown", clavier.keydown, true);
  window.addEventListener("keyup", clavier.keyup, true);
  document.addEventListener("keydown", ecouteurSite, true);
  document.addEventListener("keyup", ecouteurSite, true);
});

afterEach(() => {
  carte.fermer();
  window.removeEventListener("keydown", clavier.keydown, true);
  window.removeEventListener("keyup", clavier.keyup, true);
  document.removeEventListener("keydown", ecouteurSite, true);
  document.removeEventListener("keyup", ecouteurSite, true);
});

describe("Échap avec une carte ouverte", () => {
  it("ferme la carte sans que le site reçoive la touche (keydown et keyup)", () => {
    ouvrirCarte();
    const bas = touche("keydown", "Escape");
    expect(carte.ouverte).toBe(false);
    expect(bas.defaultPrevented).toBe(true); // pas de fermeture native d'un <dialog>
    const haut = touche("keyup", "Escape");
    expect(haut.defaultPrevented).toBe(true);
    expect(recues).toEqual([]);
  });

  it("un second Échap, sans carte, arrive au site normalement", () => {
    ouvrirCarte();
    touche("keydown", "Escape");
    touche("keyup", "Escape");
    const bas = touche("keydown", "Escape");
    touche("keyup", "Escape");
    expect(bas.defaultPrevented).toBe(false);
    expect(recues).toEqual(["keydown:Escape", "keyup:Escape"]);
  });

  it("avale les répétitions de la touche maintenue enfoncée, puis son keyup", () => {
    ouvrirCarte();
    touche("keydown", "Escape");
    touche("keydown", "Escape", { repeat: true });
    touche("keydown", "Escape", { repeat: true });
    touche("keyup", "Escape");
    expect(recues).toEqual([]);
  });

  it("n'avale que le keyup d'Échap qui correspond, pas celui d'une autre touche", () => {
    ouvrirCarte();
    touche("keydown", "Escape");
    touche("keyup", "Shift");
    touche("keyup", "Escape");
    touche("keyup", "Escape"); // plus rien à avaler
    expect(recues).toEqual(["keyup:Shift", "keyup:Escape"]);
  });

  it("un keyup perdu (fenêtre quittée) n'avale pas l'Échap suivant", () => {
    ouvrirCarte();
    touche("keydown", "Escape");
    // Pas de keyup : la touche a été relâchée ailleurs.
    touche("keydown", "Escape");
    touche("keyup", "Escape");
    expect(recues).toEqual(["keydown:Escape", "keyup:Escape"]);
  });

  it("pendant une composition (IME), Échap n'est pas avalé", () => {
    ouvrirCarte();
    const bas = touche("keydown", "Escape", { isComposing: true });
    touche("keyup", "Escape");
    expect(bas.defaultPrevented).toBe(false);
    expect(recues).toEqual(["keydown:Escape", "keyup:Escape"]);
  });

  it("arrête aussi les écouteurs posés en capture sur window après Correcty", () => {
    const surWindow: string[] = [];
    const ecouteur = (e: Event) => surWindow.push(e.type);
    window.addEventListener("keydown", ecouteur, true);
    try {
      ouvrirCarte();
      touche("keydown", "Escape");
      expect(surWindow).toEqual([]);
    } finally {
      window.removeEventListener("keydown", ecouteur, true);
    }
  });

  it("focus dans la carte : la carte se ferme, la touche est avalée et le focus revient au champ", () => {
    ouvrirCarte();
    const bouton = boutonCarte();
    bouton.focus();
    expect(champ.ownerDocument.activeElement).not.toBe(champ);
    const bas = touche("keydown", "Escape", {}, bouton);
    touche("keyup", "Escape", {}, champ);
    expect(carte.ouverte).toBe(false);
    expect(bas.defaultPrevented).toBe(true);
    expect(recues).toEqual([]);
    expect(document.activeElement).toBe(champ);
  });
});

describe("autres touches", () => {
  it("ferment la carte et arrivent au site comme avant", () => {
    ouvrirCarte();
    const bas = touche("keydown", "a");
    touche("keyup", "a");
    expect(carte.ouverte).toBe(false);
    expect(bas.defaultPrevented).toBe(false);
    expect(recues).toEqual(["keydown:a", "keyup:a"]);
  });

  it("venant de la carte (Tab entre ses boutons), ne la ferment pas", () => {
    ouvrirCarte();
    const bouton = boutonCarte();
    bouton.focus();
    touche("keydown", "Tab", {}, bouton);
    expect(carte.ouverte).toBe(true);
  });

  it("sans carte, Échap arrive au site", () => {
    const bas = touche("keydown", "Escape");
    expect(bas.defaultPrevented).toBe(false);
    expect(recues).toEqual(["keydown:Escape"]);
  });
});
