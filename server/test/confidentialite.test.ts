/**
 * La politique de confidentialité existe en deux exemplaires : servie par Correcty
 * (/confidentialite) et publiée sur GitHub Pages (docs/, adresse donnée aux boutiques).
 * Leur contenu doit rester identique.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), "utf8");
/** Contenu sans les liens d'icône (chemins différents selon l'hébergement). */
const contenu = (html: string) => html.replace(/^\s*<link rel="(icon|apple-touch-icon)"[^>]*>\n/gm, "");

describe("politique de confidentialité", () => {
  it("est identique sur le serveur et sur GitHub Pages", () => {
    expect(contenu(lire("../../docs/confidentialite.html"))).toBe(contenu(lire("../../web/public/confidentialite.html")));
  });

  it("ne mentionne ni l'organisation ni un domaine personnel", () => {
    const texte = lire("../../web/public/confidentialite.html");
    expect(texte).not.toMatch(/établissement|example/i);
  });
});
