/**
 * Correspondance texte ↔ DOM des zones éditables (éditeurs riches).
 * Propriété essentielle : la plage DOM calculée pour [debut, fin) contient
 * exactement le texte attendu, même à cheval sur plusieurs nœuds.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { extraire, plagePour, positionDepuisDom } from "../src/content/texteEditable";

let zone: HTMLElement;
const monter = (html: string) => {
  document.body.innerHTML = `<div id="zone" contenteditable="true">${html}</div>`;
  zone = document.getElementById("zone")!;
};

describe("extraire", () => {
  beforeEach(() => monter(""));

  it("assemble le texte de plusieurs nœuds en ligne", () => {
    monter("Je suis <b>aller</b> au <i>marché</i> hier");
    expect(extraire(zone).texte).toBe("Je suis aller au marché hier");
  });

  it("sépare les paragraphes et traite <br> comme un retour à la ligne", () => {
    monter("<p>Bonjour à tous.</p><p>Deuxième<br>ligne</p>");
    expect(extraire(zone).texte).toBe("Bonjour à tous.\nDeuxième\nligne\n");
  });

  it("garde une ligne vide pour un paragraphe vide (structure des éditeurs type Lexical)", () => {
    monter("<p>Titre</p><p><br></p><p>Texte</p>");
    expect(extraire(zone).texte).toBe("Titre\n\nTexte\n");
  });

  it("remplace un élément insécable (mention, contenteditable=false) par une espace", () => {
    monter('Merci <span contenteditable="false">Marie Dupont</span>pour son aide');
    expect(extraire(zone).texte).toBe("Merci pour son aide");
  });

  it("ignore scripts et styles", () => {
    monter("Texte<style>.a{color:red}</style> visible");
    expect(extraire(zone).texte).toBe("Texte visible");
  });
});

describe("plagePour", () => {
  it.each([
    ["dans un seul nœud", "Je suis aller au marché hier", "aller"],
    ["dans un nœud de mise en forme", "Je suis <b>aller</b> au marché", "aller"],
    ["à cheval sur plusieurs nœuds", "Les <b>enf</b>ant <i>mange</i>.", "enfant mange"],
    ["avec accents et émojis", "🎉 Une <b>fête</b> réussie", "fête réussie"],
  ])("couvre exactement le passage (%s)", (_cas, html, passage) => {
    monter(html);
    const extraction = extraire(zone);
    const debut = extraction.texte.indexOf(passage);
    const plage = plagePour(extraction, debut, debut + passage.length);
    expect(plage?.toString()).toBe(passage);
  });

  it("place correctement une erreur dans le second paragraphe", () => {
    monter("<p>Bonjour.</p><p>Les enfant mange.</p>");
    const extraction = extraire(zone);
    const debut = extraction.texte.indexOf("enfant");
    expect(plagePour(extraction, debut, debut + 6)?.toString()).toBe("enfant");
  });

  it("renvoie null pour une zone vide", () => {
    monter("");
    expect(plagePour(extraire(zone), 0, 3)).toBeNull();
  });
});

describe("positionDepuisDom", () => {
  it("convertit une position dans un nœud texte", () => {
    monter("Je suis <b>aller</b> au marché");
    const extraction = extraire(zone);
    const gras = zone.querySelector("b")!.firstChild!;
    expect(positionDepuisDom(extraction, gras, 2)).toBe("Je suis al".length);
  });

  it("convertit une position entre deux éléments (curseur en début de paragraphe)", () => {
    monter("<p>Bonjour.</p><p>Suite</p>");
    const extraction = extraire(zone);
    expect(positionDepuisDom(extraction, zone, 1)).toBe(extraction.texte.indexOf("Suite"));
  });

  it("aller-retour : position → plage → position", () => {
    monter("<p>Les <b>enfant</b> mange</p><p>des pomme.</p>");
    const extraction = extraire(zone);
    for (const mot of ["enfant", "mange", "pomme"]) {
      const debut = extraction.texte.indexOf(mot);
      const plage = plagePour(extraction, debut, debut + mot.length)!;
      expect(positionDepuisDom(extraction, plage.startContainer, plage.startOffset)).toBe(debut);
    }
  });
});
