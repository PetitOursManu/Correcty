/**
 * Texte d'un mail Outlook à partir de son HTML, et remplacement précis d'un
 * passage dans ce HTML (logique pure, testée sans Outlook).
 *
 * Outlook ne permet pas de modifier une plage précise du corps d'un mail : on
 * lit le HTML, on remplace le passage dans le bon nœud de texte, puis on réécrit
 * le HTML. La mise en forme (gras, liens, signature, images) est conservée.
 *
 * Seul le texte rédigé est pris en compte : l'historique d'une réponse ou d'un
 * transfert (message cité) est laissé de côté.
 */

/** Position d'un caractère du texte dans le HTML (null : saut de ligne ajouté pour un bloc). */
type Position = { noeud: Text; index: number } | null;

export interface TexteMail {
  texte: string;
  positions: Position[];
}

const BLOCS = new Set(["P", "DIV", "LI", "UL", "OL", "TR", "TABLE", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE", "SECTION", "ARTICLE"]);
const IGNORES = new Set(["STYLE", "SCRIPT", "HEAD", "TITLE", "TEMPLATE", "NOSCRIPT"]);
const ESPACE = /[ \t\n\r\f]/;

/** Début de l'historique (réponse, transfert) : rien n'est lu à partir de là. */
function debutHistorique(el: Element): boolean {
  const id = el.id;
  if (id === "appendonsend" || id === "divRplyFwdMsg" || id.startsWith("divRplyFwdMsg")) return true;
  if (el.classList.contains("gmail_quote")) return true;
  if (el.tagName === "BLOCKQUOTE" && el.getAttribute("type") === "cite") return true;
  // En-tête « De : … Envoyé : … » d'Outlook classique : bloc à bordure supérieure grise.
  const style = el.getAttribute("style") ?? "";
  return el.tagName === "DIV" && /border-top:\s*solid\s*#(E1E1E1|B5C4DF)/i.test(style);
}

/** Texte rédigé du mail, avec la position de chaque caractère dans le HTML. */
export function extraireTexte(doc: Document): TexteMail {
  let texte = "";
  const positions: Position[] = [];
  const sauterLigne = () => {
    if (texte !== "" && !texte.endsWith("\n")) {
      texte += "\n";
      positions.push(null);
    }
  };

  const parcourir = (noeud: Node): boolean => {
    if (noeud.nodeType === Node.TEXT_NODE) {
      const t = noeud as Text;
      const pre = t.parentElement?.closest("pre") != null;
      for (let i = 0; i < t.data.length; i++) {
        const c = t.data[i]!;
        if (!pre && ESPACE.test(c)) {
          // Comme à l'affichage : une suite d'espaces (et les retours du code HTML) = une espace.
          if (texte === "" || texte.endsWith(" ") || texte.endsWith("\n")) continue;
          texte += " ";
        } else {
          texte += c;
        }
        positions.push({ noeud: t, index: i });
      }
      return true;
    }
    if (noeud.nodeType !== Node.ELEMENT_NODE) return true;
    const el = noeud as Element;
    if (IGNORES.has(el.tagName)) return true;
    if (debutHistorique(el)) return false;
    if (el.tagName === "BR") {
      texte += "\n";
      positions.push(null);
      return true;
    }
    const bloc = BLOCS.has(el.tagName);
    if (bloc) sauterLigne();
    for (const enfant of [...el.childNodes]) if (!parcourir(enfant)) return false;
    if (bloc) sauterLigne();
    return true;
  };

  if (doc.body) parcourir(doc.body);
  // Espaces et sauts de ligne en fin de texte : sans intérêt pour la correction.
  while (texte.length > 0 && /\s$/.test(texte)) {
    texte = texte.slice(0, -1);
    positions.pop();
  }
  return { texte, positions };
}

export const lireHtml = (html: string): Document => new DOMParser().parseFromString(html, "text/html");

/** HTML complet du document (avec son doctype d'origine, s'il en avait un). */
function serialiser(doc: Document, htmlOrigine: string): string {
  const doctype = /^\s*<!DOCTYPE[^>]*>/i.exec(htmlOrigine)?.[0].trim();
  return (doctype ? `${doctype}\n` : "") + doc.documentElement.outerHTML;
}

export type ResultatRemplacement = { html: string } | { erreur: "texte_change" | "introuvable" };

/**
 * Remplace le passage [offset, offset + longueur[ du texte rédigé par `par`.
 * Refusé si le mail a changé depuis la vérification (texte différent de
 * `attendu`), ou si le passage est découpé par la mise en forme (ex. un mot à
 * moitié en gras).
 */
export function remplacerDansHtml(
  html: string,
  attendu: string,
  offset: number,
  longueur: number,
  par: string,
): ResultatRemplacement {
  const doc = lireHtml(html);
  const { texte, positions } = extraireTexte(doc);
  if (texte !== attendu) return { erreur: "texte_change" };
  if (longueur === 0 || offset < 0 || offset + longueur > positions.length) return { erreur: "introuvable" };
  const debut = positions[offset];
  const fin = positions[offset + longueur - 1];
  if (!debut || !fin || debut.noeud !== fin.noeud) return { erreur: "introuvable" };
  for (let i = offset; i < offset + longueur; i++) if (positions[i]?.noeud !== debut.noeud) return { erreur: "introuvable" };
  const noeud = debut.noeud;
  noeud.data = noeud.data.slice(0, debut.index) + par + noeud.data.slice(fin.index + 1);
  return { html: serialiser(doc, html) };
}
