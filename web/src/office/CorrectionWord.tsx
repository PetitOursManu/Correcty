/**
 * Correction du document Word dans le panneau : état de la vérification et
 * liste des fautes (mêmes cartes que l'application web).
 */
import { useState } from "react";
import { SuggestionsPanel } from "../components/SuggestionsPanel";
import { useCorrectionWord } from "./useCorrectionWord";

const bouton =
  "rounded-md border border-slate-400 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:opacity-60";

export function CorrectionWord({ maxTextLength, tokenRefuse }: { maxTextLength: number; tokenRefuse: () => void }) {
  const {
    capacites,
    etat,
    vue,
    activeId,
    message,
    dictionnaire,
    verifier,
    accepter,
    ignorer,
    activer,
    ajouterAuDictionnaire,
    retirerDuDictionnaire,
  } = useCorrectionWord(maxTextLength, tokenRefuse);
  const [demandeFocus, setDemandeFocus] = useState<{ id: string | null; n: number } | null>(null);

  /** Après une action, le focus passe à la suggestion suivante (accessibilité clavier). */
  const focusSuivant = (id: string) => {
    const i = vue.erreurs.findIndex((e) => e.id === id);
    const suivante = vue.erreurs[i + 1] ?? vue.erreurs[i - 1];
    setDemandeFocus((d) => ({ id: suivante?.id ?? null, n: (d?.n ?? 0) + 1 }));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-slate-700" role="status">
          {etat.type === "verification"
            ? "Vérification du document…"
            : etat.type === "erreur"
              ? ""
              : capacites.direct
                ? "Vérifié · mis à jour pendant la frappe"
                : "Vérifié"}
        </p>
        <button type="button" className={bouton} onClick={() => void verifier()} disabled={etat.type === "verification"}>
          Revérifier
        </button>
      </div>

      {etat.type === "erreur" && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-red-900">
          {etat.message}
        </p>
      )}
      {etat.type === "pret" && etat.tropLongs > 0 && (
        <p className="rounded-md bg-amber-50 p-3 text-amber-900">
          {etat.tropLongs} paragraphe(s) trop long(s) pour le serveur n'ont pas été vérifiés.
        </p>
      )}
      {message && (
        <p role="alert" className="rounded-md bg-amber-50 p-3 text-amber-900">
          {message}
        </p>
      )}
      {!capacites.soulignement && (
        <p className="text-xs text-slate-600">
          Cette version de Word ne permet pas de souligner dans le texte : cliquez sur une suggestion pour la retrouver dans le
          document.
        </p>
      )}

      <SuggestionsPanel
        texte={vue.texte}
        erreurs={vue.erreurs}
        activeId={activeId}
        demandeFocus={demandeFocus}
        analyseFaite={etat.type === "pret"}
        onActiver={(id) => void activer(id)}
        onAccepter={(e, r) => {
          focusSuivant(e.id);
          void accepter(e, r);
        }}
        onIgnorer={(e) => {
          focusSuivant(e.id);
          ignorer(e);
        }}
        onAjouterDictionnaire={(e, mot) => {
          focusSuivant(e.id);
          void ajouterAuDictionnaire(e, mot);
        }}
      />

      <details className="text-slate-700">
        <summary className="cursor-pointer font-medium">Mon dictionnaire ({dictionnaire.length})</summary>
        <p className="mt-1 text-xs text-slate-600">
          Mots qui ne sont plus signalés comme fautes d'orthographe. Ils sont conservés sur ce poste uniquement.
        </p>
        {dictionnaire.length === 0 ? (
          <p className="mt-1">Aucun mot. Utilisez « Ajouter au dictionnaire » sur une suggestion.</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {dictionnaire.map((mot) => (
              <li key={mot} className="flex items-center justify-between gap-2">
                <span>{mot}</span>
                <button
                  type="button"
                  className="text-blue-800 underline"
                  onClick={() => retirerDuDictionnaire(mot)}
                  aria-label={`Retirer « ${mot} » du dictionnaire`}
                >
                  Retirer
                </button>
              </li>
            ))}
          </ul>
        )}
      </details>
    </div>
  );
}
