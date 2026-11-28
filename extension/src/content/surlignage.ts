/**
 * Soulignements des zones éditables (éditeurs riches) avec la CSS Custom
 * Highlight API : on déclare des plages de texte à styler, SANS modifier le DOM
 * de l'éditeur. C'est ce qui évite de casser les éditeurs React/Lexical des sites.
 * Les styles ::highlight(correcty-…) sont dans content.css.
 */
import type { Categorie, ErreurTexte } from "../../../web/src/types";
import type { Rendu } from "./rendu";
import { extraire, plagePour } from "./texteEditable";

const CATEGORIES: Categorie[] = ["orthographe", "grammaire", "ponctuation", "typographie", "style", "autre"];

/** Plages de toutes les zones éditables de la page (le registre des surlignages est global). */
const registre = new Map<SurlignageEditable, { parCategorie: Map<Categorie, Range[]>; actif: Range | null }>();

export const highlightDisponible = (): boolean => typeof CSS !== "undefined" && "highlights" in CSS;

function recalculer(): void {
  if (!highlightDisponible()) return;
  const valeurs = [...registre.values()];
  for (const categorie of CATEGORIES) {
    const plages = valeurs.flatMap((v) => v.parCategorie.get(categorie) ?? []);
    if (plages.length > 0) CSS.highlights.set(`correcty-${categorie}`, new Highlight(...plages));
    else CSS.highlights.delete(`correcty-${categorie}`);
  }
  const actives = valeurs.map((v) => v.actif).filter((r): r is Range => r !== null);
  if (actives.length > 0) CSS.highlights.set("correcty-actif", new Highlight(...actives));
  else CSS.highlights.delete("correcty-actif");
}

export class SurlignageEditable implements Rendu {
  private plages = new Map<string, Range>();

  constructor(private readonly zone: HTMLElement) {}

  afficher(_texte: string, erreurs: ErreurTexte[], activeId: string | null): void {
    // Les positions sont recalculées sur le DOM actuel de l'éditeur.
    const extraction = extraire(this.zone);
    const parCategorie = new Map<Categorie, Range[]>();
    this.plages.clear();
    let actif: Range | null = null;
    for (const erreur of erreurs) {
      const plage = plagePour(extraction, erreur.offset, erreur.offset + erreur.length, this.zone.ownerDocument);
      if (!plage) continue;
      this.plages.set(erreur.id, plage);
      parCategorie.set(erreur.category, [...(parCategorie.get(erreur.category) ?? []), plage]);
      if (erreur.id === activeId) actif = plage;
    }
    registre.set(this, { parCategorie, actif });
    recalculer();
  }

  rectangle(erreur: ErreurTexte): DOMRect | null {
    const plage = this.plages.get(erreur.id);
    if (!plage) return null;
    // Premier fragment visible (l'erreur peut être coupée par un retour à la ligne).
    return plage.getClientRects()[0] ?? plage.getBoundingClientRect();
  }

  repositionner(): void {
    // Rien à faire : les surlignages suivent le texte nativement.
  }

  detruire(): void {
    registre.delete(this);
    recalculer();
  }
}
