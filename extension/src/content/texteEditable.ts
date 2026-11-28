/**
 * Correspondance entre le texte d'une zone éditable et ses nœuds DOM.
 *
 * Le serveur raisonne en positions dans un texte brut ; l'éditeur, lui, est un
 * arbre de nœuds (paragraphes, gras, retours à la ligne…). On construit le texte
 * en mémorisant, pour chaque nœud texte, la plage qu'il occupe : on peut ainsi
 * passer d'une position à une plage DOM (pour souligner ou remplacer) et
 * inversement (pour savoir sur quelle erreur l'utilisateur a cliqué).
 */

export interface Segment {
  noeud: Text;
  debut: number;
  fin: number;
}

export interface Extraction {
  texte: string;
  segments: Segment[];
}

/** Éléments qui provoquent un retour à la ligne dans le texte rendu. */
const BLOCS = new Set([
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DD", "DIV", "DL", "DT", "FIELDSET", "FIGCAPTION",
  "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HR", "LI", "MAIN",
  "NAV", "OL", "P", "PRE", "SECTION", "TABLE", "TR", "UL",
]);

/** Contenus jamais lus. */
const IGNORES = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT"]);

export function extraire(racine: Node): Extraction {
  let texte = "";
  const segments: Segment[] = [];
  const sautSiBesoin = () => {
    if (texte.length > 0 && !texte.endsWith("\n")) texte += "\n";
  };

  const parcourir = (noeud: Node) => {
    for (const enfant of Array.from(noeud.childNodes)) {
      if (enfant.nodeType === Node.TEXT_NODE) {
        const donnees = (enfant as Text).data;
        if (donnees.length === 0) continue;
        segments.push({ noeud: enfant as Text, debut: texte.length, fin: texte.length + donnees.length });
        texte += donnees;
      } else if (enfant.nodeType === Node.ELEMENT_NODE) {
        const element = enfant as Element;
        const nom = element.tagName;
        if (nom === "BR") {
          texte += "\n";
          continue;
        }
        if (IGNORES.has(nom)) continue;
        // Éléments insécables de l'éditeur (mentions, puces de contact…) : remplacés par une espace.
        if (element.getAttribute("contenteditable") === "false") {
          if (texte.length > 0 && !/\s$/.test(texte)) texte += " ";
          continue;
        }
        const bloc = BLOCS.has(nom);
        if (bloc) sautSiBesoin();
        parcourir(element);
        if (bloc) sautSiBesoin();
      }
    }
  };

  parcourir(racine);
  return { texte, segments };
}

/** Plage DOM couvrant [debut, fin) du texte extrait, ou null si impossible. */
export function plagePour(extraction: Extraction, debut: number, fin: number, doc: Document = document): Range | null {
  const { segments } = extraction;
  if (segments.length === 0 || fin < debut) return null;
  // Début : segment qui contient la position, sinon le premier qui suit (position sur un saut de ligne).
  const sDebut = segments.find((s) => debut >= s.debut && debut < s.fin) ?? segments.find((s) => s.debut >= debut);
  // Fin : segment qui contient la position de fin, sinon le dernier qui précède.
  const sFin =
    [...segments].reverse().find((s) => fin > s.debut && fin <= s.fin) ??
    [...segments].reverse().find((s) => s.fin <= fin);
  if (!sDebut || !sFin) return null;
  const range = doc.createRange();
  range.setStart(sDebut.noeud, Math.max(0, debut - sDebut.debut));
  range.setEnd(sFin.noeud, Math.max(0, Math.min(sFin.fin - sFin.debut, fin - sFin.debut)));
  if (range.collapsed && fin > debut) return null;
  return range;
}

/** Position dans le texte extrait correspondant à un point DOM (ex. curseur), ou null. */
export function positionDepuisDom(extraction: Extraction, noeud: Node, offset: number): number | null {
  const { segments, texte } = extraction;
  if (noeud.nodeType === Node.TEXT_NODE) {
    const s = segments.find((x) => x.noeud === noeud);
    if (s) return s.debut + Math.min(offset, s.fin - s.debut);
  }
  // Point entre deux nœuds : premier segment situé après ce point.
  const enfant = noeud.childNodes[offset];
  if (enfant) {
    for (const s of segments) {
      if (s.noeud === enfant || enfant.contains(s.noeud)) return s.debut;
      if (enfant.compareDocumentPosition(s.noeud) & Node.DOCUMENT_POSITION_FOLLOWING) return s.debut;
    }
    return texte.length;
  }
  // Après le dernier enfant : fin du dernier segment contenu dans ce nœud.
  const dedans = segments.filter((s) => noeud.contains(s.noeud));
  return dedans.length > 0 ? dedans[dedans.length - 1]!.fin : null;
}
