/**
 * Onglet IA du panneau Word : relecture IA (paragraphes sélectionnés ou
 * document entier) et reformulation de la sélection.
 */
import { useState } from "react";
import { RewritePanel } from "../components/RewritePanel";
import { SuggestionsPanel } from "../components/SuggestionsPanel";
import type { ConfigApp } from "../types";
import { useIaWord } from "./useIaWord";

const boutonPrincipal =
  "rounded-md bg-blue-800 px-4 py-2 font-medium text-white hover:bg-blue-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 disabled:opacity-60";

export function IaWord({ config, tokenRefuse }: { config: ConfigApp; tokenRefuse: () => void }) {
  const { relecture, reformulation } = useIaWord(config.maxTextLength, tokenRefuse);
  const [demandeFocus, setDemandeFocus] = useState<{ id: string | null; n: number } | null>(null);
  const disponible = config.llm.status === "ok" || config.llm.status === "unavailable";

  const focusSuivant = (id: string) => {
    const erreurs = relecture.vue?.erreurs ?? [];
    const i = erreurs.findIndex((e) => e.id === id);
    const suivante = erreurs[i + 1] ?? erreurs[i - 1];
    setDemandeFocus((d) => ({ id: suivante?.id ?? null, n: (d?.n ?? 0) + 1 }));
  };

  if (!disponible) {
    return <p className="rounded-md bg-slate-100 p-3 text-slate-800">L'IA n'est pas activée sur ce serveur Correcty.</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="titre-relecture-ia">
        <h2 id="titre-relecture-ia" className="mb-1 font-semibold">
          Relecture IA
        </h2>
        <p className="mb-2 text-slate-700">
          Fautes d'accord difficiles et suggestions de style sur les paragraphes sélectionnés, ou sur tout le document si
          rien n'est sélectionné.
        </p>
        <button type="button" className={boutonPrincipal} onClick={() => void relecture.relire()} disabled={relecture.enCours}>
          {relecture.enCours ? "Relecture en cours…" : reformulation.selection.trim() ? "Relire la sélection" : "Relire le document"}
        </button>
        <p aria-live="polite" className="mt-2 text-slate-800">
          {relecture.info}
        </p>
        {relecture.vue && (
          <div className="mt-2">
            <SuggestionsPanel
              texte={relecture.vue.texte}
              erreurs={relecture.vue.erreurs}
              activeId={relecture.activeId}
              demandeFocus={demandeFocus}
              analyseFaite
              onActiver={(id) => void relecture.activer(id)}
              onAccepter={(e, r) => {
                focusSuivant(e.id);
                void relecture.accepter(e, r);
              }}
              onIgnorer={(e) => {
                focusSuivant(e.id);
                relecture.ignorer(e);
              }}
            />
          </div>
        )}
      </section>

      <div>
        <RewritePanel
          texte={reformulation.selection}
          modes={config.modes}
          disponible
          onRemplacer={(nouveau) => void reformulation.remplacer(nouveau)}
          onErreurAuth={tokenRefuse}
          onEchecLlm={() => undefined}
          appelReformulation={reformulation.appelReformulation}
          libelleRemplacer="Remplacer la sélection"
        />
        <p aria-live="polite" className="mt-2 text-slate-700">
          {reformulation.selection.trim() === ""
            ? "Sélectionnez dans le document le texte à reformuler."
            : `Sélection : ${reformulation.selection.length.toLocaleString("fr-FR")} caractères. La mise en forme à l'intérieur du passage (gras, liens) n'est pas conservée.`}
        </p>
        {reformulation.info && (
          <p role="status" className="mt-2 rounded-md bg-slate-100 p-2 text-slate-800">
            {reformulation.info}
          </p>
        )}
      </div>
    </div>
  );
}
