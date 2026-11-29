/**
 * Panneau « autonome » : version publiée sur GitHub Pages (Microsoft Marketplace),
 * hors de tout serveur Correcty. L'utilisateur y saisit l'adresse de son serveur
 * et son token ; les appels à l'API partent vers ce serveur (CORS).
 * Dans la version servie par le serveur Correcty, l'API est sur la même origine.
 */
declare const __PANNEAU_AUTONOME__: boolean | undefined;

export const PANNEAU_AUTONOME = typeof __PANNEAU_AUTONOME__ === "boolean" && __PANNEAU_AUTONOME__;

const CLE_SERVEUR = "correcty.serveur";

export const serveurMemorise = {
  lire: () => localStorage.getItem(CLE_SERVEUR) ?? "",
  ecrire: (adresse: string) => localStorage.setItem(CLE_SERVEUR, adresse),
};

/** Adresse de serveur saisie : sans « / » final, en http(s) uniquement ; null sinon. */
export function normaliserAdresse(saisie: string): string | null {
  const propre = saisie.trim().replace(/\/+$/, "");
  try {
    const url = new URL(propre);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.pathname !== "/" && url.pathname !== "") return url.origin + url.pathname.replace(/\/+$/, "");
    return url.origin;
  } catch {
    return null;
  }
}
