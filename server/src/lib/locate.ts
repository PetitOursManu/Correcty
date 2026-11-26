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

/** Toutes les positions d'une aiguille dans une botte de foin. */
function positions(botte: string, aiguille: string): number[] {
  const trouvees: number[] = [];
  let i = botte.indexOf(aiguille);
  while (i !== -1) {
    trouvees.push(i);
    i = botte.indexOf(aiguille, i + 1);
  }
  return trouvees;
}

/**
 * Cherche l'extrait dans le texte et renvoie sa plage, en évitant les plages
 * déjà attribuées à d'autres suggestions (cas d'un même mot répété).
 * Renvoie null si l'extrait est introuvable.
 */
export function localiserExtrait(texte: string, extrait: string, dejaPrises: Plage[] = []): Plage | null {
  const aiguille = extrait.trim();
  if (aiguille.length === 0) return null;

  const texteNorm = normaliser(texte);
  const aiguilleNorm = normaliser(aiguille);

  // 1. Correspondance exacte, puis normalisée, puis insensible à la casse
  //    (seulement si la mise en minuscules ne change pas les longueurs).
  const tentatives: [string, string][] = [
    [texte, aiguille],
    [texteNorm, aiguilleNorm],
  ];
  const texteMin = texteNorm.toLowerCase();
  const aiguilleMin = aiguilleNorm.toLowerCase();
  if (texteMin.length === texteNorm.length && aiguilleMin.length === aiguilleNorm.length) {
    tentatives.push([texteMin, aiguilleMin]);
  }

  for (const [botte, cherche] of tentatives) {
    for (const offset of positions(botte, cherche)) {
      const plage = { offset, length: cherche.length };
      if (!dejaPrises.some((p) => chevauche(p, plage))) return plage;
    }
  }
  return null;
}
