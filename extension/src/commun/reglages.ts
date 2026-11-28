import { lireMots } from "../../../web/src/lib/dictionnaire";

/**
 * Réglages de l'extension.
 *
 * Deux sources, par ordre de priorité :
 *  1. chrome.storage.managed : valeurs imposées par l'administrateur (GPO Edge/Chrome) ;
 *  2. chrome.storage.local : valeurs saisies dans la page d'options.
 */

export interface Reglages {
  serveur: string;
  token: string;
  langue: "fr" | "auto";
  /** Correction en direct activée (interrupteur général). */
  actif: boolean;
  /** Sites (nom d'hôte) où la correction en direct est en pause. */
  sitesEnPause: string[];
  /** Dictionnaire personnel : mots qui ne sont plus signalés comme fautes d'orthographe. */
  dictionnaire: string[];
}

/** Remplacé à la compilation : réglages de la version de test, « null » dans la version publiée. */
declare const __REGLAGES_TEST__: Partial<Reglages> | null | undefined;
const REGLAGES_TEST = typeof __REGLAGES_TEST__ === "object" && __REGLAGES_TEST__ !== null ? __REGLAGES_TEST__ : {};

export const DEFAUTS: Reglages = {
  serveur: "", // à saisir dans les options (ou imposé par l'administrateur)
  token: "",
  langue: "fr",
  actif: true,
  sitesEnPause: [],
  dictionnaire: [],
  ...REGLAGES_TEST,
};

/** Politique de confidentialité publique de Correcty (GitHub Pages du projet). */
export const URL_CONFIDENTIALITE = "https://petitoursmanu.github.io/Correcty/confidentialite.html";

/** Réglages que l'administrateur peut imposer par stratégie. */
export const CLES_GEREABLES = ["serveur", "token", "langue"] as const;
export type CleGereable = (typeof CLES_GEREABLES)[number];

/** Retire les « / » finaux et refuse ce qui n'est pas une URL http(s). */
export function normaliserServeur(url: string): string | null {
  const propre = url.trim().replace(/\/+$/, "");
  try {
    const u = new URL(propre);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return propre;
  } catch {
    return null;
  }
}

/** Fusionne les deux sources de réglages (fonction pure, testée). */
export function fusionnerReglages(
  local: Partial<Reglages>,
  gere: Record<string, unknown>,
): { reglages: Reglages; geres: CleGereable[] } {
  const reglages: Reglages = { ...DEFAUTS, ...local };
  const geres: CleGereable[] = [];
  for (const cle of CLES_GEREABLES) {
    const valeur = gere[cle];
    if (typeof valeur === "string" && valeur.trim() !== "") {
      (reglages as unknown as Record<string, unknown>)[cle] = valeur.trim();
      geres.push(cle);
    }
  }
  reglages.serveur = normaliserServeur(reglages.serveur) ?? "";
  if (reglages.langue !== "fr" && reglages.langue !== "auto") reglages.langue = "fr";
  if (!Array.isArray(reglages.sitesEnPause)) reglages.sitesEnPause = [];
  reglages.dictionnaire = lireMots(reglages.dictionnaire);
  return { reglages, geres };
}

/**
 * Copie locale des valeurs imposées par stratégie. Lire chrome.storage.managed
 * prend plusieurs secondes dans Edge (lecture du registre) : le service worker en
 * garde une copie dans le stockage local, lue instantanément par les pages.
 */
export const CLE_COPIE_GEREE = "copieGeree";

/** Lit les valeurs imposées par stratégie (lent : réservé au service worker et aux options). */
export async function lireStrategie(delaiMs = 5000): Promise<Record<string, unknown>> {
  try {
    return await Promise.race([
      chrome.storage.managed.get(null),
      new Promise<Record<string, unknown>>((_, refuser) => setTimeout(() => refuser(new Error("délai")), delaiMs)),
    ]);
  } catch {
    // Aucune stratégie définie : cas normal hors entreprise.
    return {};
  }
}

/**
 * Réglages effectifs. Par défaut, les valeurs imposées sont lues dans la copie
 * locale (instantané) ; `strategieDirecte` les relit à la source (page d'options).
 */
export async function lireReglages(strategieDirecte = false): Promise<{ reglages: Reglages; geres: CleGereable[] }> {
  const stocke = (await chrome.storage.local.get(null)) as Record<string, unknown>;
  const local = Object.fromEntries(Object.keys(DEFAUTS).filter((k) => k in stocke).map((k) => [k, stocke[k]])) as Partial<Reglages>;
  const copie = (stocke[CLE_COPIE_GEREE] as Record<string, unknown> | undefined) ?? {};
  const gere = strategieDirecte ? await lireStrategie() : copie;
  return fusionnerReglages(local, gere);
}

/** La correction en direct est-elle active sur ce site ? */
export function actifSur(reglages: Pick<Reglages, "actif" | "sitesEnPause">, hote: string): boolean {
  return reglages.actif && !reglages.sitesEnPause.includes(hote);
}
