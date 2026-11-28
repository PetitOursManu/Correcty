/**
 * Accès à Office (Word, Outlook) pour le complément Correcty.
 * Tout passe par ce module : le reste du panneau ne dépend pas d'Office.js.
 */

export type Hote = "word" | "outlook" | "autre" | "aucun";

export interface InfoOffice {
  hote: Hote;
  /** Plateforme Office (PC, Mac, OfficeOnline…), null hors d'Office. */
  plateforme: string | null;
}

/** Attend qu'Office soit prêt. Hors d'Office (simple navigateur), renvoie « aucun ». */
export async function demarrerOffice(): Promise<InfoOffice> {
  if (typeof Office === "undefined") return { hote: "aucun", plateforme: null };
  const info = await Office.onReady();
  const hote: Hote =
    info.host === Office.HostType.Word ? "word" : info.host === Office.HostType.Outlook ? "outlook" : info.host ? "autre" : "aucun";
  return { hote, plateforme: info.platform ? String(info.platform) : null };
}

export interface CapacitesWord {
  /** Soulignement dans le texte avec suggestions (WordApi 1.8, abonnement Microsoft 365). */
  soulignement: boolean;
}

export function capacitesWord(): CapacitesWord {
  return { soulignement: Office.context.requirements.isSetSupported("WordApi", "1.8") };
}

export interface ApercuDocument {
  paragraphes: number;
  caracteres: number;
}

/** Lecture du document Word (paragraphes non vides et nombre de caractères). */
export async function apercuDocumentWord(): Promise<ApercuDocument> {
  return Word.run(async (contexte) => {
    const paragraphes = contexte.document.body.paragraphs;
    paragraphes.load("items/text");
    await contexte.sync();
    const textes = paragraphes.items.map((p) => p.text).filter((t) => t.trim() !== "");
    return { paragraphes: textes.length, caracteres: textes.reduce((n, t) => n + t.length, 0) };
  });
}
