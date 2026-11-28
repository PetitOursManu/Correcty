/**
 * Dictionnaire personnel dans les options : liste des mots, avec « Retirer ».
 * Les changements sont enregistrés tout de suite (sans le bouton « Enregistrer »)
 * et la liste suit les ajouts faits depuis les pages ouvertes.
 */
import { useEffect, useState } from "react";
import { lireMots } from "../../../web/src/lib/dictionnaire";

export function Dictionnaire() {
  const [mots, setMots] = useState<string[]>([]);

  useEffect(() => {
    const lire = () => void chrome.storage.local.get("dictionnaire").then(({ dictionnaire }) => setMots(lireMots(dictionnaire)));
    lire();
    const surChangement = (changements: Record<string, chrome.storage.StorageChange>) => {
      if (changements.dictionnaire) lire();
    };
    chrome.storage.onChanged.addListener(surChangement);
    return () => chrome.storage.onChanged.removeListener(surChangement);
  }, []);

  const retirer = (mot: string) => void chrome.storage.local.set({ dictionnaire: mots.filter((m) => m !== mot) });

  return (
    <section aria-labelledby="titre-dictionnaire" className="mt-8">
      <h2 id="titre-dictionnaire" className="mb-1 text-lg font-semibold">
        Dictionnaire personnel ({mots.length})
      </h2>
      <p className="mb-2 text-sm text-slate-700">
        Mots qui ne sont plus signalés comme fautes d'orthographe (noms propres, sigles, termes métier). Ils sont conservés
        dans ce navigateur uniquement. Pour en ajouter : « Ajouter au dictionnaire » sur un mot souligné.
      </p>
      {mots.length === 0 ? (
        <p className="text-sm text-slate-700">Aucun mot pour l'instant.</p>
      ) : (
        <ul className="space-y-1">
          {mots.map((mot) => (
            <li key={mot} className="flex items-center justify-between gap-2 text-sm">
              <span>{mot}</span>
              <button
                type="button"
                className="text-blue-800 underline"
                onClick={() => retirer(mot)}
                aria-label={`Retirer « ${mot} » du dictionnaire`}
              >
                Retirer
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
