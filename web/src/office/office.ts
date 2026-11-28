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
