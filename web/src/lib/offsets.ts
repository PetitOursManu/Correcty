/**
 * Maintien des positions (offsets) des erreurs quand le texte change.
 *
 * Toute modification (frappe, collage, correction acceptée) est ramenée à une
 * seule zone modifiée, déduite du plus long préfixe et suffixe communs. Les
 * erreurs avant la zone restent en place, celles après sont décalées, celles
 * qui touchent la zone sont supprimées (elles seront recalculées par l'analyse).
 */
import type { ErreurTexte } from "../types";

export interface ZoneModifiee {
  /** Début de la zone modifiée (identique dans les deux textes). */
  debut: number;
  /** Fin de la zone dans l'ancien texte (exclue). */
  finAncien: number;
  /** Décalage à appliquer à ce qui suit la zone. */
  delta: number;
}

export function zoneModifiee(ancien: string, nouveau: string): ZoneModifiee | null {
  if (ancien === nouveau) return null;
  const max = Math.min(ancien.length, nouveau.length);
  let debut = 0;
  while (debut < max && ancien.charCodeAt(debut) === nouveau.charCodeAt(debut)) debut++;
  let fin = 0;
  // Le suffixe commun ne doit pas empiéter sur le préfixe commun.
  while (
    fin < max - debut &&
    ancien.charCodeAt(ancien.length - 1 - fin) === nouveau.charCodeAt(nouveau.length - 1 - fin)
  ) {
    fin++;
  }
  return { debut, finAncien: ancien.length - fin, delta: nouveau.length - ancien.length };
}

/**
 * Zone exacte d'un remplacement accepté. À utiliser plutôt que la déduction par
 * préfixe/suffixe : pour « enfant » → « enfants », celle-ci ne verrait qu'un « s »
 * inséré APRÈS l'erreur, qui resterait affichée à tort.
 */
export function zoneRemplacement(erreur: Pick<ErreurTexte, "offset" | "length">, par: string): ZoneModifiee {
  return { debut: erreur.offset, finAncien: erreur.offset + erreur.length, delta: par.length - erreur.length };
}

const LETTRE = /[\p{L}\p{N}]/u;

/**
 * Recalcule les offsets des erreurs calculées sur `ancien` pour qu'elles s'appliquent à `nouveau`.
 * `zoneConnue` : zone exacte quand on la connaît (remplacement accepté).
 */
export function ajusterErreurs(
  erreurs: ErreurTexte[],
  ancien: string,
  nouveau: string,
  zoneConnue?: ZoneModifiee,
): ErreurTexte[] {
  const zone = zoneConnue ?? zoneModifiee(ancien, nouveau);
  if (!zone) return erreurs;

  // Frappe pure (insertion) : un caractère collé à une erreur qui prolonge un mot
  // (« pomme » + « s ») modifie ce mot, l'erreur n'est donc plus valable.
  const insere = nouveau.slice(zone.debut, zone.debut + zone.delta);
  const insertion = !zoneConnue && zone.debut === zone.finAncien && insere.length > 0;
  const prolongeFin = (e: ErreurTexte) =>
    insertion && LETTRE.test(ancien.charAt(e.offset + e.length - 1)) && LETTRE.test(insere.charAt(0));
  const prolongeDebut = (e: ErreurTexte) =>
    insertion && LETTRE.test(ancien.charAt(e.offset)) && LETTRE.test(insere.charAt(insere.length - 1));

  const resultat: ErreurTexte[] = [];
  for (const e of erreurs) {
    const fin = e.offset + e.length;
    if (fin < zone.debut || (fin === zone.debut && !prolongeFin(e))) {
      resultat.push(e); // entièrement avant la zone : inchangée
    } else if (e.offset > zone.finAncien || (e.offset === zone.finAncien && !prolongeDebut(e))) {
      resultat.push({ ...e, offset: e.offset + zone.delta }); // entièrement après : décalée
    }
    // sinon : l'erreur recouvre (ou prolonge) la zone modifiée, elle est abandonnée
  }
  return resultat;
}

/** Applique un remplacement sur le texte. */
export function remplacer(texte: string, erreur: Pick<ErreurTexte, "offset" | "length">, par: string): string {
  return texte.slice(0, erreur.offset) + par + texte.slice(erreur.offset + erreur.length);
}

function chevauchent(a: ErreurTexte, b: ErreurTexte): boolean {
  return a.offset < b.offset + Math.max(b.length, 1) && b.offset < a.offset + Math.max(a.length, 1);
}

/**
 * Fusionne de nouvelles erreurs LanguageTool avec les suggestions de style déjà
 * connues (même règle que le serveur : LanguageTool prioritaire en cas de chevauchement).
 */
export function fusionner(erreursLt: ErreurTexte[], suggestionsLlm: ErreurTexte[]): ErreurTexte[] {
  const gardees = suggestionsLlm.filter((s) => !erreursLt.some((e) => chevauchent(e, s)));
  return [...erreursLt, ...gardees].sort((a, b) => a.offset - b.offset || a.length - b.length);
}

/** Clé permettant de reconnaître une erreur ignorée après une nouvelle analyse. */
export function cleIgnore(erreur: ErreurTexte, texte: string): string {
  return `${erreur.ruleId}|${texte.slice(erreur.offset, erreur.offset + erreur.length)}`;
}

export interface Segment {
  texte: string;
  erreur?: ErreurTexte;
}

/** Découpe le texte en segments pour le calque de surlignage (chevauchements ignorés). */
export function segmenter(texte: string, erreurs: ErreurTexte[]): Segment[] {
  const segments: Segment[] = [];
  let curseur = 0;
  for (const e of [...erreurs].sort((a, b) => a.offset - b.offset)) {
    if (e.offset < curseur || e.length === 0 || e.offset + e.length > texte.length) continue;
    if (e.offset > curseur) segments.push({ texte: texte.slice(curseur, e.offset) });
    segments.push({ texte: texte.slice(e.offset, e.offset + e.length), erreur: e });
    curseur = e.offset + e.length;
  }
  if (curseur < texte.length) segments.push({ texte: texte.slice(curseur) });
  return segments;
}
