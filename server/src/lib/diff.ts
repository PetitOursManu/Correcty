/**
 * Diff au niveau des mots entre le texte original et le texte reformulé.
 */
import { diffWordsWithSpace } from "diff";

export type TypeSegment = "equal" | "added" | "removed";

export interface SegmentDiff {
  type: TypeSegment;
  value: string;
}

/**
 * Calcule le diff mot à mot. Les espaces sont des jetons à part entière, ce qui
 * garantit que :
 *  - concaténer les segments "equal" + "removed" redonne exactement l'original ;
 *  - concaténer les segments "equal" + "added" redonne exactement le texte reformulé.
 * Les segments consécutifs de même type sont fusionnés.
 */
export function diffMots(original: string, modifie: string): SegmentDiff[] {
  const segments: SegmentDiff[] = [];
  for (const partie of diffWordsWithSpace(original, modifie)) {
    const type: TypeSegment = partie.added ? "added" : partie.removed ? "removed" : "equal";
    if (partie.value === "") continue;
    const dernier = segments[segments.length - 1];
    if (dernier && dernier.type === type) dernier.value += partie.value;
    else segments.push({ type, value: partie.value });
  }
  return segments;
}

/** Reconstitue l'un des deux textes à partir du diff (utile pour les tests et l'interface). */
export function reconstruire(segments: SegmentDiff[], cote: "original" | "modifie"): string {
  const exclu: TypeSegment = cote === "original" ? "added" : "removed";
  return segments
    .filter((s) => s.type !== exclu)
    .map((s) => s.value)
    .join("");
}
