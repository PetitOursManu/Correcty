/**
 * Remplacement de texte dans un champ de la page.
 *
 * Les éditeurs riches (Facebook, LinkedIn, Gmail…) maintiennent leur propre état
 * (React, Lexical, ProseMirror…) : modifier directement le DOM serait ignoré ou
 * écrasé. On sélectionne donc la plage puis on insère le texte comme le ferait une
 * frappe au clavier (execCommand « insertText »), ce qui déclenche les évènements
 * beforeinput/input attendus par ces éditeurs et conserve l'historique d'annulation.
 */
import type { Champ } from "./champs";
import { extraire, plagePour } from "./texteEditable";

/**
 * Propose le remplacement à l'éditeur comme le fait le correcteur orthographique
 * du navigateur : évènement « beforeinput » de type insertReplacementText.
 *
 * Indispensable pour les éditeurs à état interne (Lexical chez Facebook…) : ils
 * ne lisent que beforeinput, que Chrome n'émet PAS lors d'un execCommand. Si
 * l'éditeur traite l'évènement (il l'annule), il a appliqué la correction lui-même.
 */
function proposerRemplacement(cible: HTMLElement, plage: Range, texte: string): boolean {
  const transfert = new DataTransfer();
  transfert.setData("text/plain", texte);
  const evenement = new InputEvent("beforeinput", {
    inputType: "insertReplacementText",
    data: texte,
    dataTransfer: transfert,
    targetRanges: [
      new StaticRange({
        startContainer: plage.startContainer,
        startOffset: plage.startOffset,
        endContainer: plage.endContainer,
        endOffset: plage.endOffset,
      }),
    ],
    bubbles: true,
    cancelable: true,
    composed: true,
  });
  cible.dispatchEvent(evenement);
  return evenement.defaultPrevented;
}

/** Insère `texte` à la place de la sélection courante. Renvoie false si le navigateur a refusé. */
function insererSelection(doc: Document, texte: string): boolean {
  try {
    if (texte === "") return doc.execCommand("delete", false);
    return doc.execCommand("insertText", false, texte);
  } catch {
    return false;
  }
}

/** Remplace la plage [debut, fin) du champ par `texte`. */
export function remplacerPlage(champ: Champ, debut: number, fin: number, texte: string): boolean {
  const doc = champ.element.ownerDocument;
  if (champ.type === "textarea") {
    const zone = champ.element as HTMLTextAreaElement;
    zone.focus();
    zone.setSelectionRange(debut, fin);
    if (insererSelection(doc, texte)) return true;
    // Repli : modification directe + évènement input (frameworks qui écoutent « input »).
    zone.setRangeText(texte, debut, fin, "end");
    zone.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText", data: texte }));
    return true;
  }

  const plage = plagePour(extraire(champ.element), debut, fin, doc);
  if (!plage) return false;
  champ.element.focus();
  const selection = doc.getSelection();
  if (!selection) return false;
  selection.removeAllRanges();
  selection.addRange(plage);
  // 1. Éditeur à état interne : il applique lui-même le remplacement proposé.
  if (proposerRemplacement(champ.element, plage, texte)) return true;
  // 2. Éditeur qui observe le DOM ou zone éditable simple : insertion « comme une frappe ».
  if (insererSelection(doc, texte)) return true;
  // 3. Dernier recours pour un contenteditable simple, sans framework.
  plage.deleteContents();
  plage.insertNode(doc.createTextNode(texte));
  champ.element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText", data: texte }));
  return true;
}

/** Remplace tout le contenu du champ (reformulation acceptée dans le panneau). */
export function remplacerTout(champ: Champ, texte: string): boolean {
  const doc = champ.element.ownerDocument;
  if (champ.type === "textarea") {
    const zone = champ.element as HTMLTextAreaElement;
    return remplacerPlage(champ, 0, zone.value.length, texte);
  }
  champ.element.focus();
  const selection = doc.getSelection();
  if (!selection) return false;
  const plage = doc.createRange();
  plage.selectNodeContents(champ.element);
  selection.removeAllRanges();
  selection.addRange(plage);
  if (proposerRemplacement(champ.element, plage, texte)) return true;
  // Dans un éditeur riche, un « \n » inséré tel quel n'est pas toujours compris :
  // chaque ligne est insérée séparément, avec un vrai saut de paragraphe entre elles.
  const lignes = texte.split("\n");
  let ok = insererSelection(doc, lignes[0] ?? "");
  for (const ligne of lignes.slice(1)) {
    ok = doc.execCommand("insertParagraph", false) && ok;
    if (ligne) ok = insererSelection(doc, ligne) && ok;
  }
  return ok;
}
