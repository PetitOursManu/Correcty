/**
 * Service worker de l'extension : seul point de contact avec le serveur Correcty.
 *
 * - Il détient le token (jamais exposé aux pages visitées).
 * - Ses requêtes ne sont pas soumises au CORS (permission d'hôte de l'extension).
 * - Après un refus du token (401), il n'appelle plus le serveur tant que les
 *   réglages ne changent pas : sinon la correction en direct épuiserait le
 *   compteur anti brute-force du serveur et bloquerait toute l'IP du site.
 */
import type { MessageBackground, ReponseApi, RouteApi } from "./commun/messages";
import { CLE_COPIE_GEREE, lireReglages, lireStrategie } from "./commun/reglages";

const MENU_IA = "correcty-ia";

/**
 * Copie locale des réglages imposés par l'administrateur (GPO), relue au démarrage
 * et à chaque changement de stratégie : les pages la lisent sans attendre.
 */
async function synchroniserStrategie(): Promise<void> {
  const strategie = await lireStrategie();
  const { [CLE_COPIE_GEREE]: actuelle } = await chrome.storage.local.get(CLE_COPIE_GEREE);
  if (JSON.stringify(actuelle ?? {}) !== JSON.stringify(strategie)) {
    await chrome.storage.local.set({ [CLE_COPIE_GEREE]: strategie });
  }
}
const strategiePrete = synchroniserStrategie();
chrome.storage.onChanged.addListener((_changements, zone) => {
  if (zone === "managed") void synchroniserStrategie();
});

/**
 * Panneau latéral : chrome.sidePanel (Edge, Chrome, Opera 136+) ou barre latérale
 * native de Firefox (sidebarAction). Doit être appelé pendant un geste de l'utilisateur.
 */
interface SidebarFirefox {
  open(): Promise<void>;
  toggle(): Promise<void>;
}
const sidebarFirefox = (globalThis as unknown as { browser?: { sidebarAction?: SidebarFirefox } }).browser?.sidebarAction;
const sidePanelChromium = (chrome as Partial<typeof chrome>).sidePanel;

function ouvrirPanneau(tabId?: number): Promise<void> {
  if (sidePanelChromium && tabId !== undefined) return sidePanelChromium.open({ tabId });
  if (sidebarFirefox) return sidebarFirefox.open();
  return Promise.reject(new Error("Panneau latéral indisponible dans ce navigateur."));
}

// Un clic sur l'icône ouvre le panneau latéral.
if (sidePanelChromium) {
  void sidePanelChromium.setPanelBehavior({ openPanelOnActionClick: true });
} else if (sidebarFirefox) {
  chrome.action.onClicked.addListener(() => void sidebarFirefox.toggle());
}

chrome.runtime.onInstalled.addListener(async () => {
  // Identifiant d'installation : donne à chaque poste son propre quota sur le serveur.
  const { idClient } = await chrome.storage.local.get("idClient");
  if (typeof idClient !== "string") await chrome.storage.local.set({ idClient: crypto.randomUUID() });
  chrome.contextMenus.create({
    id: MENU_IA,
    title: "Correcty : relecture IA et reformulation",
    contexts: ["editable", "selection"],
  });
});

chrome.contextMenus.onClicked.addListener((info, onglet) => {
  if (info.menuItemId === MENU_IA) void ouvrirPanneau(onglet?.id);
});

/** Token refusé par le serveur : plus aucun appel tant qu'il n'a pas changé. */
let tokenRefuse: string | null = null;
chrome.storage.onChanged.addListener((changements) => {
  if (changements.token || changements.serveur) tokenRefuse = null;
});

const erreur = (status: number, code: string, message: string): ReponseApi => ({ ok: false, status, code, message });

export async function appelerApi(route: RouteApi, corps?: Record<string, unknown>): Promise<ReponseApi> {
  await strategiePrete; // au premier démarrage, le token peut venir de la stratégie
  const { reglages } = await lireReglages();
  if (!reglages.token || !reglages.serveur) {
    return erreur(0, "non_configure", "Correcty n'est pas configuré : saisissez l'adresse du serveur et le token dans les options de l'extension.");
  }
  if (tokenRefuse === reglages.token) {
    return erreur(401, "unauthorized", "Token refusé par le serveur : vérifiez-le dans les options de l'extension.");
  }
  const { idClient } = await chrome.storage.local.get("idClient");
  // La langue est un réglage de l'extension : elle est ajoutée ici, pas par les pages.
  const corpsFinal = corps && (route === "/check" || route === "/analyze") ? { ...corps, language: reglages.langue } : corps;

  try {
    const reponse = await fetch(`${reglages.serveur}/api${route}`, {
      method: corpsFinal === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${reglages.token}`,
        ...(typeof idClient === "string" ? { "X-Correcty-Client": idClient } : {}),
        ...(corpsFinal === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: corpsFinal === undefined ? undefined : JSON.stringify(corpsFinal),
      // Correction : réponse rapide attendue ; IA : jusqu'à 90 s.
      signal: AbortSignal.timeout(route === "/check" || route === "/config" ? 15_000 : 90_000),
    });
    const json = (await reponse.json().catch(() => null)) as { error?: string; message?: string } | null;
    if (reponse.status === 401) tokenRefuse = reglages.token;
    if (!reponse.ok) {
      return erreur(reponse.status, json?.error ?? "error", json?.message ?? `Erreur ${reponse.status}.`);
    }
    return { ok: true, donnees: json };
  } catch (e) {
    const delai = (e as Error).name === "TimeoutError";
    return erreur(0, delai ? "timeout" : "network", delai ? "Le serveur Correcty a mis trop de temps à répondre." : "Serveur Correcty injoignable.");
  }
}

chrome.runtime.onMessage.addListener((message: MessageBackground, expediteur, repondre) => {
  if (message.type === "api") {
    void appelerApi(message.route, message.corps).then(repondre);
    return true; // réponse asynchrone
  }
  if (message.type === "ouvrirPanneau") {
    // Appel immédiat (sans await préalable) : le navigateur exige un geste de l'utilisateur.
    // Firefox ne transmet pas ce geste depuis la page : la carte propose alors l'icône.
    ouvrirPanneau(expediteur.tab?.id).then(
      () => repondre({ ok: true }),
      (e: unknown) => repondre({ ok: false, message: String(e) }),
    );
    return true;
  }
  return false;
});
