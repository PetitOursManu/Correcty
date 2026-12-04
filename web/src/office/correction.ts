/**
 * Correction d'un document Word : logique pure (sans Office.js), testée.
 *
 * Le document est vu comme une liste de paragraphes. Les paragraphes sont
 * envoyés au serveur par lots (une requête pour plusieurs paragraphes), puis
 * chaque erreur est ramenée à son paragraphe, en position locale : c'est ce
 * qu'attend Word pour souligner (début et longueur dans le paragraphe).
 */
import { cleIgnore } from "../lib/offsets";
import type { Categorie, ErreurTexte } from "../types";

export interface Paragraphe {
  /** Identifiant Word du paragraphe (uniqueLocalId, stable pendant la session). */
  id: string;
  texte: string;
}

/** Erreur rattachée à un paragraphe ; `offset` est local au paragraphe. */
export interface ErreurParagraphe extends ErreurTexte {
  paragrapheId: string;
}

/** Séparateur entre paragraphes d'un même lot : LanguageTool y voit une fin de paragraphe. */
const SEPARATEUR = "\n\n";

export interface Lot {
  texte: string;
  /** Position de chaque paragraphe dans le texte du lot. */
  morceaux: { id: string; debut: number; longueur: number }[];
}

/**
 * Regroupe les paragraphes non vides en lots d'au plus `max` caractères.
 * Un paragraphe plus long que `max` ne peut pas être vérifié : il est écarté.
 */
export function decouperEnLots(paragraphes: Paragraphe[], max: number): { lots: Lot[]; tropLongs: string[] } {
  const lots: Lot[] = [];
  const tropLongs: string[] = [];
  let courant: Lot = { texte: "", morceaux: [] };
  for (const p of paragraphes) {
    if (p.texte.trim() === "") continue;
    if (p.texte.length > max) {
      tropLongs.push(p.id);
      continue;
    }
    const ajout = (courant.texte === "" ? 0 : SEPARATEUR.length) + p.texte.length;
    if (courant.texte !== "" && courant.texte.length + ajout > max) {
      lots.push(courant);
      courant = { texte: "", morceaux: [] };
    }
    if (courant.texte !== "") courant.texte += SEPARATEUR;
    courant.morceaux.push({ id: p.id, debut: courant.texte.length, longueur: p.texte.length });
    courant.texte += p.texte;
  }
  if (courant.texte !== "") lots.push(courant);
  return { lots, tropLongs };
}

/**
 * Ramène les erreurs d'un lot à leur paragraphe (positions locales).
 * Une erreur qui déborde de son paragraphe (sur le séparateur) est écartée.
 */
export function repartirErreurs(lot: Lot, erreurs: ErreurTexte[]): Map<string, ErreurParagraphe[]> {
  const resultat = new Map<string, ErreurParagraphe[]>(lot.morceaux.map((m) => [m.id, []]));
  for (const e of erreurs) {
    const morceau = lot.morceaux.find((m) => e.offset >= m.debut && e.offset + e.length <= m.debut + m.longueur);
    if (!morceau) continue;
    const offset = e.offset - morceau.debut;
    resultat.get(morceau.id)!.push({
      ...e,
      offset,
      paragrapheId: morceau.id,
      id: `${morceau.id}|${offset}|${e.length}|${e.ruleId}`,
    });
  }
  return resultat;
}

/** Paragraphes à (re)vérifier : nouveaux ou modifiés depuis la dernière vérification. */
export function paragraphesModifies(paragraphes: Paragraphe[], verifies: ReadonlyMap<string, string>): Paragraphe[] {
  return paragraphes.filter((p) => verifies.get(p.id) !== p.texte);
}

/** Clé d'une erreur ignorée : même règle sur le même passage, où qu'il soit. */
export function cleIgnoreParagraphe(erreur: ErreurParagraphe, texteParagraphe: string): string {
  return cleIgnore(erreur, texteParagraphe);
}

/**
 * Vue d'ensemble pour le panneau : texte du document (paragraphes séparés par
 * un saut de ligne) et erreurs en positions globales, dans l'ordre du document.
 */
export function vueGlobale(
  paragraphes: Paragraphe[],
  erreurs: ReadonlyMap<string, ErreurParagraphe[]>,
): { texte: string; erreurs: ErreurParagraphe[] } {
  let texte = "";
  const globales: ErreurParagraphe[] = [];
  paragraphes.forEach((p, i) => {
    if (i > 0) texte += "\n";
    const base = texte.length;
    texte += p.texte;
    for (const e of erreurs.get(p.id) ?? []) globales.push({ ...e, offset: base + e.offset });
  });
  return { texte, erreurs: globales };
}

/**
 * Rang de l'occurrence de `extrait` qui commence à `offset` dans `texte`
 * (0 = première). Sert à retrouver le passage avec la recherche de Word, qui
 * reprend après chaque résultat : les occurrences ne se chevauchent pas.
 * null si le passage n'est pas à cette position (ou pas atteignable ainsi).
 */
export function rangOccurrence(texte: string, extrait: string, offset: number): number | null {
  if (extrait === "" || texte.slice(offset, offset + extrait.length) !== extrait) return null;
  let rang = 0;
  let i = texte.indexOf(extrait);
  while (i !== -1 && i < offset) {
    rang++;
    i = texte.indexOf(extrait, i + extrait.length);
  }
  return i === offset ? rang : null;
}

/** Échappe le caractère spécial de la recherche de Word (« ^ », ex. ^p = fin de paragraphe). */
export const echapperRecherche = (texte: string) => texte.replace(/\^/g, "^^");

/** La recherche de Word est limitée à 255 caractères. */
export const LONGUEUR_RECHERCHE_MAX = 255;

/** Couleur du soulignement dans Word, par catégorie. */
export const COULEUR_CRITIQUE: Record<Categorie, "Red" | "Green" | "Blue" | "Lavender" | "Berry"> = {
  orthographe: "Red",
  grammaire: "Blue",
  ponctuation: "Green",
  typographie: "Green",
  style: "Lavender",
  autre: "Berry",
};

/** Ressources du manifeste (titres de la carte de Word), par catégorie. */
export const RESSOURCE_CRITIQUE: Record<Categorie, { titre: string; sousTitre: string }> = {
  orthographe: { titre: "Critique.Orthographe", sousTitre: "Critique.Orthographe.Detail" },
  grammaire: { titre: "Critique.Grammaire", sousTitre: "Critique.Grammaire.Detail" },
  ponctuation: { titre: "Critique.Ponctuation", sousTitre: "Critique.Ponctuation.Detail" },
  typographie: { titre: "Critique.Typographie", sousTitre: "Critique.Typographie.Detail" },
  style: { titre: "Critique.Style", sousTitre: "Critique.Style.Detail" },
  autre: { titre: "Critique.Autre", sousTitre: "Critique.Autre.Detail" },
};
export const RESSOURCE_MARQUE = "Critique.Marque";
