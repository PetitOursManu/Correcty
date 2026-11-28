/**
 * Dictionnaire personnel du complément Office : conservé sur le poste, dans le
 * stockage propre au complément (partagé par la correction et l'IA).
 */
import { lireMots } from "../lib/dictionnaire";

const CLE_DICTIONNAIRE = "correcty.dictionnaire";

export function lireDictionnaire(): string[] {
  try {
    return lireMots(JSON.parse(localStorage.getItem(CLE_DICTIONNAIRE) ?? "[]"));
  } catch {
    return [];
  }
}

export function ecrireDictionnaire(mots: string[]): void {
  localStorage.setItem(CLE_DICTIONNAIRE, JSON.stringify(mots));
}
