/**
 * Localisation dans le texte des extraits cités par le LLM.
 *
 * Les LLM donnent des positions (offsets) peu fiables : on leur demande donc de
 * citer l'extrait exact, puis on le recherche nous-mêmes. Une normalisation
 * caractère par caractère (qui préserve les longueurs, donc les offsets)
 * tolère les écarts courants : apostrophes ’/', guillemets, espaces insécables.
 */

/** Remplace les variantes typographiques par une forme canonique, sans changer la longueur. */
function normaliserCaractere(c: string): string {
  switch (c) {
    case "’": // ’
    case "‘": // ‘
    case "ʼ": // ʼ
      return "'";
    case "“": // “
    case "”": // ”
    case "«": // «
    case "»": // »
      return '"';
    case " ": // espace insécable
    case " ": // espace fine insécable
    case " ": // espace fine
    case "\t":
    case "\n":
    case "\r":
      return " ";
    case "–": // –
    case "—": // —
      return "-";
    case "…": // … (un seul caractère : on ne peut pas le remplacer par « ... » sans décaler)
      return "…";
    default:
      return c;
  }
}

export function normaliser(texte: string): string {
  let resultat = "";
  for (let i = 0; i < texte.length; i++) resultat += normaliserCaractere(texte[i] as string);
  return resultat;
}

export interface Plage {
  offset: number;
  length: number;
}

function chevauche(a: Plage, b: Plage): boolean {
  return a.offset < b.offset + b.length && b.offset < a.offset + a.length;
}

const LETTRE = /[\p{L}\p{N}]/u;

/**
 * Positions d'une aiguille dans une botte de foin, entre `debut` et `fin`,
 * en respectant les limites de mots : un extrait qui commence (ou finit) par
 * une lettre ne peut pas commencer (ou finir) au milieu d'un mot.
 * Sans cela, l'extrait « a » serait trouvé au début de « accompagnées ».
 */
function positions(botte: string, aiguille: string, debut = 0, fin = botte.length): number[] {
  const trouvees: number[] = [];
  const bordGauche = LETTRE.test(aiguille.charAt(0));
  const bordDroit = LETTRE.test(aiguille.charAt(aiguille.length - 1));
  let i = botte.indexOf(aiguille, debut);
  while (i !== -1 && i + aiguille.length <= fin) {
    const avant = botte.charAt(i - 1);
    const apres = botte.charAt(i + aiguille.length);
    if (!(bordGauche && LETTRE.test(avant)) && !(bordDroit && LETTRE.test(apres))) trouvees.push(i);
    i = botte.indexOf(aiguille, i + 1);
  }
  return trouvees;
}

/** Variantes de recherche : exacte, normalisée, puis insensible à la casse (si les longueurs sont conservées). */
function variantes(texte: string, aiguille: string): [string, string][] {
  const texteNorm = normaliser(texte);
  const aiguilleNorm = normaliser(aiguille);
  const resultat: [string, string][] = [
    [texte, aiguille],
    [texteNorm, aiguilleNorm],
  ];
  const texteMin = texteNorm.toLowerCase();
  const aiguilleMin = aiguilleNorm.toLowerCase();
  if (texteMin.length === texteNorm.length && aiguilleMin.length === aiguilleNorm.length) {
    resultat.push([texteMin, aiguilleMin]);
  }
  return resultat;
}

/** Première occurrence libre (non déjà attribuée) de l'aiguille dans [debut, fin). */
function chercher(texte: string, aiguille: string, dejaPrises: Plage[], debut = 0, fin = texte.length): Plage | null {
  for (const [botte, cherche] of variantes(texte, aiguille)) {
    for (const offset of positions(botte, cherche, debut, fin)) {
      const plage = { offset, length: cherche.length };
      if (!dejaPrises.some((p) => chevauche(p, plage))) return plage;
    }
  }
  return null;
}

/**
 * Cherche l'extrait dans le texte et renvoie sa plage, en évitant les plages
 * déjà attribuées à d'autres suggestions (cas d'un même mot répété).
 *
 * `contexte` (facultatif) : quelques mots autour de l'extrait, fournis par le
 * LLM pour lever l'ambiguïté d'un mot court présent plusieurs fois (« a », « est »).
 * L'extrait est alors cherché à l'intérieur du contexte.
 * Renvoie null si l'extrait est introuvable.
 */
export function localiserExtrait(
  texte: string,
  extrait: string,
  dejaPrises: Plage[] = [],
  contexte?: string,
): Plage | null {
  const aiguille = extrait.trim();
  if (aiguille.length === 0) return null;

  const ctx = contexte?.trim();
  if (ctx && ctx.length > aiguille.length) {
    // Toutes les occurrences du contexte sont essayées (sans exclusion : le contexte peut déborder).
    for (const [botte, cherche] of variantes(texte, ctx)) {
      for (const debut of positions(botte, cherche)) {
        const plage = chercher(texte, aiguille, dejaPrises, debut, debut + cherche.length);
        if (plage) return plage;
      }
    }
  }
  return chercher(texte, aiguille, dejaPrises);
}
