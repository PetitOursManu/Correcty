/**
 * Appels à l'API depuis le script de page et le panneau : tout passe par le
 * service worker, qui détient le token et le réglage de langue.
 */
import type { MessageBackground, ReponseApi, RouteApi } from "./messages";

export async function api<T>(route: RouteApi, corps?: Record<string, unknown>): Promise<ReponseApi<T>> {
  const message: MessageBackground = { type: "api", route, corps };
  try {
    return (await chrome.runtime.sendMessage(message)) as ReponseApi<T>;
  } catch {
    // Extension rechargée ou mise à jour : le script de l'ancienne version est orphelin.
    return { ok: false, status: 0, code: "extension", message: "L'extension a été mise à jour : rechargez la page." };
  }
}
