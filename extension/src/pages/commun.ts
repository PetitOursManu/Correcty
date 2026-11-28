/**
 * Outils communs aux pages de l'extension (panneau latéral, options).
 */
import { ApiError } from "../../../web/src/api";
import type { ModeReformulation, ResultatReformulation } from "../../../web/src/types";
import { api } from "../commun/api";
import type { InfoChamp, MessageContenu, ReponseModification } from "../commun/messages";

/** Onglet ciblé : celui passé en paramètre (?tab=, pour les tests), sinon l'onglet actif. */
export async function ongletCible(): Promise<number | undefined> {
  const force = new URLSearchParams(location.search).get("tab");
  if (force) return Number(force);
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
