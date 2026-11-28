// @vitest-environment happy-dom
/**
 * Complément Outlook : texte rédigé d'un mail à partir de son HTML et
 * remplacement précis d'un passage (mise en forme conservée).
 */
import { describe, expect, it } from "vitest";
import { extraireTexte, lireHtml, remplacerDansHtml } from "../src/office/mailHtml";

const texteDe = (html: string) => extraireTexte(lireHtml(html)).texte;

describe("extraireTexte", () => {
  it("lit les paragraphes, les sauts de ligne et la mise en forme", () => {
    const html = `<html><head><style>p{margin:0}</style></head><body>
      <div>Bonjour <b>Madame</b>,</div>
      <div><br></div>
      <p>Je vous   écris
        au sujet de la réunion.</p>
      <ul><li>point un</li><li>point deux</li></ul>
    </body></html>`;
    expect(texteDe(html)).toBe("Bonjour Madame,\n\nJe vous écris au sujet de la réunion.\npoint un\npoint deux");
  });

  it("garde les espaces insécables (utiles à la typographie)", () => {
    expect(texteDe("<body><p>Merci !</p></body>")).toBe("Merci !");
  });

  it.each([
    ["nouvel Outlook", `<div>Ma réponse.</div><div id="appendonsend"></div><div>De : X</div><div>Ancien message avec une fote.</div>`],
    ["Outlook sur le web", `<div>Ma réponse.</div><hr><div id="divRplyFwdMsg">De : X</div><div>Ancien message.</div>`],
    ["Outlook classique", `<div>Ma réponse.</div><div style="border:none;border-top:solid #E1E1E1 1.0pt;padding:3.0pt 0cm 0cm 0cm"><p>De : X</p></div><p>Ancien message.</p>`],
    ["citation", `<div>Ma réponse.</div><blockquote type="cite">Ancien message.</blockquote>`],
  ])("laisse de côté l'historique d'une réponse (%s)", (_cas, corps) => {
    expect(texteDe(`<html><body>${corps}</body></html>`)).toBe("Ma réponse.");
  });
});

describe("remplacerDansHtml", () => {
  const html = `<html><head><style>.x{color:red}</style></head><body><div>Je suis <b>aller</b> au marché.</div><div>Les enfant <a href="https://example.org">mange</a>.</div><img src="cid:logo"></body></html>`;
  const { texte } = extraireTexte(lireHtml(html));

  it("remplace le passage dans son nœud, sans toucher au reste", () => {
    const offset = texte.indexOf("aller");
    const r = remplacerDansHtml(html, texte, offset, 5, "allé");
    expect("html" in r).toBe(true);
    const nouveau = (r as { html: string }).html;
    expect(nouveau).toContain("<b>allé</b>");
    expect(nouveau).toContain('<a href="https://example.org">mange</a>');
    expect(nouveau).toContain('<img src="cid:logo">');
    expect(nouveau).toContain(".x{color:red}");
    expect(texteDe(nouveau)).toBe(texte.replace("aller", "allé"));
  });

  it("remplace la bonne occurrence quand le mot apparaît plusieurs fois", () => {
    const h = "<body><p>le chat et le chien</p></body>";
    const t = texteDe(h);
    const r = remplacerDansHtml(h, t, t.lastIndexOf("le"), 2, "LE") as { html: string };
    expect(texteDe(r.html)).toBe("le chat et LE chien");
  });

  it("refuse si le mail a changé depuis la vérification", () => {
    expect(remplacerDansHtml(html, texte + " Merci.", 0, 2, "x")).toEqual({ erreur: "texte_change" });
  });

  it("refuse un passage coupé par la mise en forme", () => {
    const h = "<body><p>Je suis <b>al</b>ler.</p></body>";
    const t = texteDe(h);
    expect(remplacerDansHtml(h, t, t.indexOf("aller"), 5, "allé")).toEqual({ erreur: "introuvable" });
  });

  it("refuse un passage à cheval sur deux paragraphes", () => {
    const h = "<body><p>fin</p><p>début</p></body>";
    const t = texteDe(h);
    expect(remplacerDansHtml(h, t, 2, 3, "x")).toEqual({ erreur: "introuvable" });
  });

  it("conserve le doctype d'origine", () => {
    const h = "<!DOCTYPE html><html><body><p>une fote</p></body></html>";
    const r = remplacerDansHtml(h, "une fote", 4, 4, "faute") as { html: string };
    expect(r.html.startsWith("<!DOCTYPE html>")).toBe(true);
  });
});
