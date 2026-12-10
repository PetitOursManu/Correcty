/**
 * Soulignements d'un <textarea> : un calque transparent, superposé exactement
 * au champ, reproduit son texte avec la même typographie et souligne les erreurs.
 * Le champ lui-même n'est jamais modifié.
 */
import type { ErreurTexte } from "../../../web/src/types";
import { segmenter } from "../../../web/src/lib/offsets";
import { racineCorrecty } from "./racine";
import type { Rendu } from "./rendu";

/** Propriétés copiées du champ vers le calque pour que le texte tombe au pixel près. */
const PROPRIETES = [
  "boxSizing", "width", "height",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "borderStyle",
  "fontFamily", "fontSize", "fontWeight", "fontStyle", "fontVariant", "fontStretch", "fontFeatureSettings",
  "lineHeight", "letterSpacing", "wordSpacing", "textIndent", "textTransform", "textAlign",
  "tabSize", "direction",
] as const;

export const STYLE_SOULIGNEMENTS = `
.c-mot { color: transparent; text-decoration-line: underline; text-decoration-thickness: 2px;
  text-underline-offset: 3px; text-decoration-skip-ink: none; border-radius: 2px; }
.c-orthographe { text-decoration-color: #dc2626; text-decoration-style: wavy; background: rgb(220 38 38 / 0.12); }
.c-grammaire { text-decoration-color: #2563eb; text-decoration-style: wavy; background: rgb(37 99 235 / 0.12); }
.c-ponctuation, .c-typographie { text-decoration-color: #15803d; text-decoration-style: dotted; text-decoration-thickness: 3px; background: rgb(21 128 61 / 0.12); }
.c-style { text-decoration-color: #7c3aed; text-decoration-style: dashed; background: rgb(124 58 237 / 0.12); }
.c-autre { text-decoration-color: #475569; text-decoration-style: solid; background: rgb(71 85 105 / 0.1); }
.c-mot.c-actif { background: rgb(254 240 138 / 0.6); }
`;

export class CalqueTextarea implements Rendu {
  private readonly cadre: HTMLDivElement;
  private readonly contenu: HTMLDivElement;
  private readonly observateur: ResizeObserver;
  private readonly surDefilement = () => this.synchroniserDefilement();

  constructor(private readonly zone: HTMLTextAreaElement) {
    const racine = racineCorrecty();
    if (!racine.querySelector("style[data-calque]")) {
      const style = document.createElement("style");
      style.dataset.calque = "";
      style.textContent = `.c-cadre { position: fixed; overflow: hidden; pointer-events: none; border-color: transparent !important; background: transparent; }
.c-contenu { white-space: pre-wrap; overflow-wrap: break-word; word-break: normal; color: transparent; }
${STYLE_SOULIGNEMENTS}`;
      racine.appendChild(style);
    }
    this.cadre = document.createElement("div");
    this.cadre.className = "c-cadre";
    this.contenu = document.createElement("div");
    this.contenu.className = "c-contenu";
    this.cadre.appendChild(this.contenu);
    racine.appendChild(this.cadre);

    this.zone.addEventListener("scroll", this.surDefilement, { passive: true });
    this.observateur = new ResizeObserver(() => this.repositionner());
    this.observateur.observe(this.zone);
    this.repositionner();
  }

  repositionner(): void {
    // Champ retiré de la page (fenêtre fermée) : le calque disparaît tout de suite.
    if (!this.zone.isConnected) {
      this.cadre.style.display = "none";
      return;
    }
    const styles = getComputedStyle(this.zone);
    for (const p of PROPRIETES) (this.cadre.style as unknown as Record<string, string>)[p] = styles[p];
    const rect = this.zone.getBoundingClientRect();
    this.cadre.style.top = `${rect.top}px`;
    this.cadre.style.left = `${rect.left}px`;
    // Si le champ affiche une barre de défilement, le texte est plus étroit d'autant.
    const bordures = parseFloat(styles.borderLeftWidth) + parseFloat(styles.borderRightWidth);
    const barre = Math.max(0, this.zone.offsetWidth - this.zone.clientWidth - bordures);
    this.cadre.style.paddingRight = `${parseFloat(styles.paddingRight) + barre}px`;
    // Champ masqué, lui ou un de ses parents (display: none, visibility: hidden, opacity: 0) :
    // checkVisibility existe depuis Chrome 105 et Firefox 106, sous nos versions minimales.
    const masque =
      rect.width === 0 ||
      rect.height === 0 ||
      !this.zone.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    this.cadre.style.display = masque ? "none" : "block";
    this.synchroniserDefilement();
  }

  private synchroniserDefilement(): void {
    this.contenu.style.transform = `translate(${-this.zone.scrollLeft}px, ${-this.zone.scrollTop}px)`;
  }

  afficher(texte: string, erreurs: ErreurTexte[], activeId: string | null): void {
    this.contenu.replaceChildren();
    for (const segment of segmenter(texte, erreurs)) {
      if (!segment.erreur) {
        this.contenu.appendChild(document.createTextNode(segment.texte));
        continue;
      }
      const mot = document.createElement("span");
      mot.className = `c-mot c-${segment.erreur.category}${segment.erreur.id === activeId ? " c-actif" : ""}`;
      mot.dataset.id = segment.erreur.id;
      mot.textContent = segment.texte;
      this.contenu.appendChild(mot);
    }
    // Garde la hauteur quand le texte finit par un retour à la ligne.
    this.contenu.appendChild(document.createTextNode("​"));
    this.repositionner();
  }

  rectangle(erreur: ErreurTexte): DOMRect | null {
    return this.contenu.querySelector<HTMLElement>(`[data-id="${CSS.escape(erreur.id)}"]`)?.getBoundingClientRect() ?? null;
  }

  detruire(): void {
    this.zone.removeEventListener("scroll", this.surDefilement);
    this.observateur.disconnect();
    this.cadre.remove();
  }
}
