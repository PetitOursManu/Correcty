/**
 * Détection des champs de saisie à corriger.
 *
 * Pris en charge : <textarea> et zones éditables (contenteditable : éditeurs de
 * Facebook, LinkedIn, webmails, WordPress…). Les <input> sur une ligne (recherche,
 * identifiants…) sont volontairement ignorés : beaucoup de bruit, peu d'intérêt.
 */

export type TypeChamp = "textarea" | "editable";

export interface Champ {
  element: HTMLElement;
  type: TypeChamp;
}

/** Éditeurs de code : jamais corrigés. */
const EDITEURS_DE_CODE = ".CodeMirror, .cm-editor, .monaco-editor, .ace_editor, .ql-code-block";

/**
 * Refus explicites d'un correcteur. data-gramm* et data-enable-grammarly sont des
 * conventions répandues, déjà posées par de nombreux sites sur les champs sensibles.
 */
const REFUS = [
  '[data-correcty="off"]',
  '[data-correcty="false"]',
  '[data-gramm="false"]',
  '[data-gramm_editor="false"]',
  '[data-enable-grammarly="false"]',
].join(", ");

/** Élément racine d'une zone éditable (le plus haut ancêtre encore éditable). */
export function racineEditable(element: HTMLElement): HTMLElement {
  let racine = element;
  while (racine.parentElement && estEditable(racine.parentElement)) racine = racine.parentElement;
  return racine;
}

/** isContentEditable, avec repli sur l'attribut (environnements sans rendu, tests). */
export function estEditable(element: HTMLElement): boolean {
  if (typeof element.isContentEditable === "boolean" && element.isContentEditable) return true;
  const valeur = element.closest("[contenteditable]")?.getAttribute("contenteditable");
  return valeur === "" || valeur === "true" || valeur === "plaintext-only";
}

export function estAutorise(element: HTMLElement): boolean {
  if (element instanceof HTMLTextAreaElement && (element.readOnly || element.disabled)) return false;
  if (element.closest(REFUS)) return false;
  if (element.closest(EDITEURS_DE_CODE)) return false;
  return true;
}

/** Champ correspondant à la cible d'un évènement, ou null s'il ne faut pas le corriger. */
export function champPour(cible: EventTarget | null): Champ | null {
  if (!cible || !(cible as Node).nodeType) return null;
  const noeud = cible as Node;
  const element = noeud.nodeType === Node.ELEMENT_NODE ? (noeud as HTMLElement) : noeud.parentElement;
  if (!element) return null;

  if (element.tagName === "TEXTAREA") {
    return estAutorise(element) ? { element, type: "textarea" } : null;
  }
  if (estEditable(element)) {
    const racine = racineEditable(element);
    return estAutorise(racine) ? { element: racine, type: "editable" } : null;
  }
  return null;
}
