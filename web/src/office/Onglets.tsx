/**
 * Onglets du panneau (« Correction », « IA »). Tous les onglets restent montés :
 * une vérification en cours n'est pas perdue quand on change d'onglet.
 */
import { useState, type ReactNode } from "react";

export function Onglets({ onglets }: { onglets: { id: string; libelle: string; contenu: ReactNode }[] }) {
  const [actif, setActif] = useState(onglets[0]?.id);
  return (
    <div>
      <div role="tablist" aria-label="Fonctions de Correcty" className="mb-3 flex border-b border-slate-200">
        {onglets.map((o) => (
          <button
            key={o.id}
            type="button"
            role="tab"
            id={`onglet-${o.id}`}
            aria-selected={actif === o.id}
            aria-controls={`panneau-${o.id}`}
            onClick={() => setActif(o.id)}
            className={`-mb-px border-b-2 px-4 py-2 font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 ${
              actif === o.id ? "border-blue-800 text-blue-900" : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            {o.libelle}
          </button>
        ))}
      </div>
      {onglets.map((o) => (
        <div key={o.id} role="tabpanel" id={`panneau-${o.id}`} aria-labelledby={`onglet-${o.id}`} hidden={actif !== o.id}>
          {o.contenu}
        </div>
      ))}
    </div>
  );
}
