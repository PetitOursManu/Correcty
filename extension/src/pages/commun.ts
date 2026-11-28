/**
 * Outils communs aux pages de l'extension (panneau latéral, options).
 */
import { ApiError } from "../../../web/src/api";
import type { ModeReformulation, ResultatReformulation } from "../../../web/src/types";
import { api } from "../commun/api";
import type { InfoChamp, MessageContenu, ReponseModification } from "../commun/messages";

/**
 * Onglet ciblé : l'onglet actif. Pour les tests, il peut être imposé par
 * ?tab=<id> ou ?url=<motif d'adresse> (panneau ouvert dans un onglet).
 */
export async function ongletCible(): Promise<number | undefined> {
  const parametres = new URLSearchParams(location.search);
  const force = parametres.get("tab");
  if (force) return Number(force);
  const motif = parametres.get("url");
  if (motif) {
    // Filtrage manuel : dans Firefox, tabs.query({ url }) exige la permission « tabs ».
    const prefixe = motif.replace(/\*$/, "");
    return (await chrome.tabs.query({})).find((t) => t.url?.startsWith(prefixe))?.id;
  }
  const [onglet] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return onglet?.id;
}

async function envoyer<T>(tabId: number, message: MessageContenu): Promise<T | null> {
  try {
    return ((await chrome.tabs.sendMessage(tabId, message)) as T | undefined) ?? null;
  } catch {
    // Page sans script Correcty (page du navigateur, onglet chargé avant l'installation…).
    return null;
  }
}

export const lireChamp = (tabId: number) => envoyer<InfoChamp>(tabId, { type: "lireChamp" });

export const appliquerDansChamp = (tabId: number, message: Extract<MessageContenu, { type: "appliquer" | "remplacerTout" }>) =>
  envoyer<ReponseModification>(tabId, message);

/** Reformulation via le service worker, au format attendu par le composant du site. */
export async function appelReformulation(texte: string, mode: ModeReformulation): Promise<ResultatReformulation> {
  const r = await api<ResultatReformulation>("/rewrite", { text: texte, mode });
  if (!r.ok) throw new ApiError(r.status, r.code, r.message);
  return r.donnees;
}
