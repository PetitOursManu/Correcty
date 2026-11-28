/**
 * Accès au document Word : lecture des paragraphes, soulignement des fautes
 * (annotations « critique »), localisation et remplacement d'un passage.
 *
 * Seul ce module appelle l'API Word ; la logique (lots, positions) est dans
 * correction.ts, testée sans Word.
 */
import {
  COULEUR_CRITIQUE,
  echapperRecherche,
  LONGUEUR_RECHERCHE_MAX,
  rangOccurrence,
  RESSOURCE_CRITIQUE,
  RESSOURCE_MARQUE,
  type ErreurParagraphe,
  type Paragraphe,
} from "./correction";

export interface CapacitesWord {
  /** Identifiants de paragraphe et évènements de modification (WordApi 1.6) : correction en direct. */
  direct: boolean;
  /** Soulignement dans le texte avec carte de suggestions (WordApi 1.8, abonnement Microsoft 365). */
  soulignement: boolean;
}

export function capacitesWord(): CapacitesWord {
  const ok = (version: string) => Office.context.requirements.isSetSupported("WordApi", version);
  return { direct: ok("1.6"), soulignement: ok("1.8") };
}

/**
 * Paragraphe désigné par son identifiant : uniqueLocalId (WordApi 1.6) ou,
 * sur les versions plus anciennes de Word, « #rang » dans le document.
 */
async function paragraphe(contexte: Word.RequestContext, id: string): Promise<Word.Paragraph> {
  if (!id.startsWith("#")) return contexte.document.getParagraphByUniqueLocalId(id);
  const tous = contexte.document.body.paragraphs;
  tous.load("items");
  await contexte.sync();
  const p = tous.items[Number(id.slice(1))];
  if (!p) throw new Error("Paragraphe introuvable.");
  return p;
}

/** Paragraphes du document, dans l'ordre. */
export async function lireParagraphes(): Promise<Paragraphe[]> {
  const avecIds = capacitesWord().direct;
  return Word.run(async (contexte) => {
    const tous = contexte.document.body.paragraphs;
    tous.load(avecIds ? "items/text,items/uniqueLocalId" : "items/text");
    await contexte.sync();
    return tous.items.map((p, i) => ({ id: avecIds ? p.uniqueLocalId : `#${i}`, texte: p.text }));
  });
}

/**
 * Souligne les fautes des paragraphes donnés, en remplaçant les soulignements
 * précédents de Correcty. Renvoie la correspondance annotation → erreur.
 */
export async function souligner(
  paragraphes: { id: string; erreurs: ErreurParagraphe[] }[],
): Promise<Map<string, string>> {
  const correspondance = new Map<string, string>();
  if (paragraphes.length === 0) return correspondance;
  await Word.run(async (contexte) => {
    const cibles = await Promise.all(paragraphes.map((p) => paragraphe(contexte, p.id)));
    const existantes = cibles.map((p) => {
      const annotations = p.getAnnotations();
      annotations.load("items/id");
      return annotations;
    });
    await contexte.sync();
    for (const annotations of existantes) for (const a of annotations.items) a.delete();

    const insertions = paragraphes.map((p, i) => {
      if (p.erreurs.length === 0) return null;
      const critiques: Word.Critique[] = p.erreurs.map((e) => ({
        start: e.offset,
        length: e.length,
        colorScheme: COULEUR_CRITIQUE[e.category],
        popupOptions: {
          brandingTextResourceId: RESSOURCE_MARQUE,
          titleResourceId: RESSOURCE_CRITIQUE[e.category].titre,
          subtitleResourceId: RESSOURCE_CRITIQUE[e.category].sousTitre,
          // Word affiche au plus trois suggestions.
          suggestions: e.replacements.slice(0, 3),
        },
      }));
      return cibles[i]!.insertAnnotations({ critiques });
    });
    await contexte.sync();
    insertions.forEach((ids, i) => {
      ids?.value.forEach((idAnnotation, j) => correspondance.set(idAnnotation, paragraphes[i]!.erreurs[j]!.id));
    });
  });
  return correspondance;
}

/** Retire tous les soulignements de Correcty des paragraphes donnés. */
export async function effacerSoulignements(ids: string[]): Promise<void> {
  await souligner(ids.map((id) => ({ id, erreurs: [] })));
}

export type ResultatAction = { ok: true } | { ok: false; raison: string };

const TEXTE_CHANGE: ResultatAction = { ok: false, raison: "Le texte a changé depuis la vérification : elle va être relancée." };

/**
 * Plage Word du passage d'une erreur, retrouvée avec la recherche de Word
 * dans son paragraphe (le paragraphe doit être resté identique).
 */
async function plageErreur(
  contexte: Word.RequestContext,
  erreur: ErreurParagraphe,
  texteAttendu: string,
): Promise<Word.Range | ResultatAction> {
  const p = await paragraphe(contexte, erreur.paragrapheId);
  p.load("text");
  await contexte.sync();
  if (p.text !== texteAttendu) return TEXTE_CHANGE;
  const extrait = texteAttendu.slice(erreur.offset, erreur.offset + erreur.length);
  const rang = rangOccurrence(texteAttendu, extrait, erreur.offset);
  if (rang === null || extrait.length > LONGUEUR_RECHERCHE_MAX) {
    return { ok: false, raison: "Ce passage ne peut pas être retrouvé automatiquement : corrigez-le directement dans le document." };
  }
  const resultats = p.search(echapperRecherche(extrait), { matchCase: true });
  resultats.load("items");
  await contexte.sync();
  return resultats.items[rang] ?? TEXTE_CHANGE;
}

const estPlage = (x: Word.Range | ResultatAction): x is Word.Range => !("ok" in x);

/** Remplace le passage d'une erreur (la mise en forme du reste est conservée). */
export async function remplacerErreur(erreur: ErreurParagraphe, texteParagraphe: string, remplacement: string): Promise<ResultatAction> {
  return Word.run(async (contexte) => {
    const plage = await plageErreur(contexte, erreur, texteParagraphe);
    if (!estPlage(plage)) return plage;
    plage.insertText(remplacement, Word.InsertLocation.replace);
    await contexte.sync();
    return { ok: true } as const;
  });
}

/** Sélectionne le passage d'une erreur dans le document (clic sur une suggestion). */
export async function selectionnerErreur(erreur: ErreurParagraphe, texteParagraphe: string): Promise<ResultatAction> {
  return Word.run(async (contexte) => {
    const plage = await plageErreur(contexte, erreur, texteParagraphe);
    if (!estPlage(plage)) return plage;
    plage.select();
    await contexte.sync();
    return { ok: true } as const;
  });
}

/**
 * Suggestion choisie dans la carte de Word : remplace le passage souligné
 * (si Word ne l'a pas déjà fait) et retire le soulignement.
 */
export async function appliquerDepuisCarte(idAnnotation: string, suggestion: string): Promise<void> {
  await Word.run(async (contexte) => {
    const annotation = contexte.document.getAnnotationById(idAnnotation);
    const plage = annotation.critiqueAnnotation.range;
    plage.load("text");
    await contexte.sync();
    if (plage.text !== suggestion) plage.insertText(suggestion, Word.InsertLocation.replace);
    annotation.delete();
    await contexte.sync();
  });
}

/** Retire un soulignement (suggestion ignorée). */
export async function supprimerAnnotation(idAnnotation: string): Promise<void> {
  await Word.run(async (contexte) => {
    contexte.document.getAnnotationById(idAnnotation).delete();
    await contexte.sync();
  });
}

// --- Sélection (IA) -------------------------------------------------------------

/** Word sépare les paragraphes par « \r » ; le serveur et l'IA travaillent avec « \n ». */
export const versTexte = (texteWord: string) => texteWord.replace(/\r\n?/g, "\n");

/**
 * Paragraphes concernés par la relecture IA : ceux touchés par la sélection,
 * ou tout le document s'il n'y a pas de sélection (simple curseur).
 */
export async function lireParagraphesSelection(): Promise<{ paragraphes: Paragraphe[]; toutLeDocument: boolean }> {
  const avecIds = capacitesWord().direct;
  return Word.run(async (contexte) => {
    const selection = contexte.document.getSelection();
    selection.load("text");
    await contexte.sync();
    const toutLeDocument = selection.text.trim() === "";
    const source = toutLeDocument ? contexte.document.body.paragraphs : selection.paragraphs;
    source.load(avecIds ? "items/text,items/uniqueLocalId" : "items/text");
    await contexte.sync();
    if (avecIds || toutLeDocument) {
      return {
        toutLeDocument,
        paragraphes: source.items.map((p, i) => ({ id: avecIds ? p.uniqueLocalId : `#${i}`, texte: p.text })),
      };
    }
    // Word ancien : les paragraphes sont désignés par leur rang dans le document.
    const tous = contexte.document.body.paragraphs;
    tous.load("items/text");
    await contexte.sync();
    const rangs = source.items.map((p) => tous.items.findIndex((q) => q.text === p.text));
    return { toutLeDocument, paragraphes: source.items.map((p, i) => ({ id: `#${rangs[i]}`, texte: p.text })) };
  });
}

/** Texte sélectionné (paragraphes séparés par « \n »). */
export async function lireTexteSelection(): Promise<string> {
  return Word.run(async (contexte) => {
    const selection = contexte.document.getSelection();
    selection.load("text");
    await contexte.sync();
    return versTexte(selection.text);
  });
}

/**
 * Remplace la sélection par `nouveau`, à condition qu'elle contienne encore
 * `attendu` (le texte reformulé) : sinon, rien n'est modifié.
 */
export async function remplacerSelection(attendu: string, nouveau: string): Promise<ResultatAction> {
  return Word.run(async (contexte) => {
    const selection = contexte.document.getSelection();
    selection.load("text");
    await contexte.sync();
    if (versTexte(selection.text).trim() !== attendu.trim()) {
      return { ok: false, raison: "La sélection a changé : sélectionnez de nouveau le passage reformulé." } as const;
    }
    selection.insertText(nouveau, Word.InsertLocation.replace);
    await contexte.sync();
    return { ok: true } as const;
  });
}

/** Prévient à chaque changement de sélection dans le document. */
export function ecouterSelection(rappel: () => void): void {
  Office.context.document.addHandlerAsync(Office.EventType.DocumentSelectionChanged, rappel);
}

export interface EcouteursDocument {
  /** Un paragraphe a été modifié, ajouté ou supprimé. */
  changement: () => void;
  /** Clic sur un passage souligné par Correcty. */
  clic: (idAnnotation: string) => void;
  /** Action dans la carte de Word : suggestion acceptée ou refusée. */
  action: (idAnnotation: string, action: string, suggestion: string) => void;
}

/** Abonne le panneau aux évènements du document (selon ce que permet Word). */
export async function ecouterDocument(ecouteurs: EcouteursDocument): Promise<void> {
  const { direct, soulignement } = capacitesWord();
  if (!direct) return;
  await Word.run(async (contexte) => {
    const doc = contexte.document;
    const changement = async () => ecouteurs.changement();
    doc.onParagraphChanged.add(changement);
    doc.onParagraphAdded.add(changement);
    doc.onParagraphDeleted.add(changement);
    if (soulignement) {
      doc.onAnnotationClicked.add(async (args) => ecouteurs.clic(args.id));
      doc.onAnnotationPopupAction.add(async (args) => ecouteurs.action(args.id, args.action, args.critiqueSuggestion));
    }
    await contexte.sync();
  });
}
