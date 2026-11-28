/**
 * Détection des champs à corriger et refus explicites.
 */
import { describe, expect, it } from "vitest";
import { champPour } from "../src/content/champs";

const monter = (html: string) => {
  document.body.innerHTML = html;
  return document.getElementById("cible")!;
};

describe("champPour", () => {
  it("prend en charge un textarea", () => {
    const el = monter('<textarea id="cible"></textarea>');
    expect(champPour(el)).toEqual({ element: el, type: "textarea" });
  });

  it("remonte à la racine d'une zone éditable depuis un nœud intérieur", () => {
    monter('<div id="racine" contenteditable="true"><p><b id="cible">texte</b></p></div>');
    const champ = champPour(document.getElementById("cible")!.firstChild);
    expect(champ?.type).toBe("editable");
    expect(champ?.element.id).toBe("racine");
  });

  it.each([
    ["un champ en lecture seule", '<textarea id="cible" readonly></textarea>'],
    ["un champ désactivé", '<textarea id="cible" disabled></textarea>'],
    ["un champ qui refuse les correcteurs (data-gramm)", '<textarea id="cible" data-gramm="false"></textarea>'],
    ["un champ exclu explicitement de Correcty", '<div data-correcty="off"><textarea id="cible"></textarea></div>'],
    ["un éditeur de code", '<div class="cm-editor"><div id="cible" contenteditable="true">code</div></div>'],
    ["un champ sur une ligne (input)", '<input id="cible" type="text">'],
    ["un mot de passe", '<input id="cible" type="password">'],
    ["un élément non éditable", '<p id="cible">texte</p>'],
  ])("ignore %s", (_cas, html) => {
    expect(champPour(monter(html))).toBeNull();
  });

  it("ignore une cible absente", () => {
    expect(champPour(null)).toBeNull();
  });
});
