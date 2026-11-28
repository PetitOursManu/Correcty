/**
 * Alerte si l'extension n'a pas (ou plus) l'accès aux sites.
 * Dans Firefox, l'utilisateur peut retirer cet accès à tout moment depuis le
 * gestionnaire de modules : sans lui, ni la correction en direct ni les appels
 * au serveur ne fonctionnent. Le bouton redemande l'autorisation.
 */
import { useEffect, useState } from "react";

const TOUS_LES_SITES = { origins: ["<all_urls>"] };

export function AccesSites() {
  const [autorise, setAutorise] = useState<boolean | null>(null);

  useEffect(() => {
    void chrome.permissions.contains(TOUS_LES_SITES).then(setAutorise);
  }, []);

  if (autorise !== false) return null;
  return (
    <section role="alert" className="mb-3 rounded-lg border border-red-300 bg-red-50 p-3 text-red-950">
      <p className="mb-2 font-medium">Correcty n'a pas l'autorisation d'accéder aux sites.</p>
      <p className="mb-3 text-sm">
        Sans elle, il ne peut ni corriger vos champs de texte, ni joindre votre serveur Correcty.
      </p>
      <button
        type="button"
        onClick={() => void chrome.permissions.request(TOUS_LES_SITES).then(setAutorise)}
        className="rounded-md bg-red-800 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2"
      >
        Autoriser l'accès aux sites
      </button>
    </section>
  );
}
