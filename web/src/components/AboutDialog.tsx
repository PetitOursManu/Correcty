/**
 * Fenêtre « À propos / Licences ». Utilise <dialog> natif : focus piégé,
 * fermeture avec Échap et retour du focus gérés par le navigateur.
 */
import { forwardRef } from "react";
import type { EtatLlm } from "../types";

const LIBELLES_FOURNISSEUR: Record<string, string> = {
  openrouter: "OpenRouter",
  "openai-compatible": "un service compatible OpenAI",
  anthropic: "Anthropic",
};

const BIBLIOTHEQUES: [string, string, string][] = [
  ["React", "MIT", "https://react.dev"],
  ["Vite", "MIT", "https://vite.dev"],
  ["Tailwind CSS", "MIT", "https://tailwindcss.com"],
  ["Express", "MIT", "https://expressjs.com"],
  ["Helmet", "MIT", "https://helmetjs.github.io"],
  ["express-rate-limit", "MIT", "https://github.com/express-rate-limit/express-rate-limit"],
  ["Zod", "MIT", "https://zod.dev"],
  ["jsdiff", "BSD-3-Clause", "https://github.com/kpdecker/jsdiff"],
  ["SDK OpenAI (Node)", "Apache-2.0", "https://github.com/openai/openai-node"],
  ["SDK Anthropic (TypeScript)", "Apache-2.0", "https://github.com/anthropics/anthropic-sdk-typescript"],
];

const lien = "font-medium text-blue-800 underline hover:text-blue-950";

export const AboutDialog = forwardRef<HTMLDialogElement, { llm: EtatLlm }>(function AboutDialog({ llm }, ref) {
  const fermer = () => (ref && "current" in ref ? ref.current?.close() : undefined);
  const llmActif = llm.status === "ok" || llm.status === "unavailable";

  return (
    <dialog
      ref={ref}
      aria-labelledby="titre-apropos"
      className="m-auto w-[min(42rem,calc(100%-2rem))] rounded-xl p-0 shadow-xl backdrop:bg-slate-900/50"
    >
      <div className="max-h-[85vh] overflow-y-auto p-6 text-slate-900">
        <h2 id="titre-apropos" className="mb-4 text-xl font-semibold">
          À propos de Correcty
        </h2>
        <p className="mb-4">
          Correcty est un correcteur et assistant de rédaction en français, auto-hébergé. Il ne conserve aucun texte : rien
          n'est enregistré sur le serveur, ni dans une base de données, ni dans les journaux.
        </p>

        <h3 className="mb-2 font-semibold">Orthographe, grammaire et ponctuation</h3>
        <p className="mb-4">
          La vérification repose sur{" "}
          <a className={lien} href="https://languagetool.org" target="_blank" rel="noreferrer">
            LanguageTool
          </a>
          , logiciel libre distribué sous licence{" "}
          <a className={lien} href="https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html" target="_blank" rel="noreferrer">
            LGPL 2.1
          </a>{" "}
          (
          <a className={lien} href="https://github.com/languagetool-org/languagetool" target="_blank" rel="noreferrer">
            code source
          </a>
          ). Il fonctionne sur le même serveur que Correcty : pour cette étape, vos textes ne sont transmis à aucun service
          extérieur.
        </p>

        <h3 className="mb-2 font-semibold">Reformulation et suggestions de style</h3>
        {llmActif ? (
          <p className="mb-4">
            Ces fonctions utilisent le modèle <strong>{llm.model}</strong> via{" "}
            <strong>{LIBELLES_FOURNISSEUR[llm.provider ?? ""] ?? llm.provider}</strong>. Quand vous cliquez sur « Reformuler »
            ou « Relecture IA », le texte est envoyé à ce fournisseur pour être traité. N'y soumettez pas de données
            personnelles sensibles (santé, situation des personnes accompagnées…).
          </p>
        ) : (
          <p className="mb-4">Elles sont désactivées sur ce serveur : aucun texte n'est envoyé à un service extérieur.</p>
        )}

        <p className="mb-4">
          <a className={lien} href="/confidentialite" target="_blank" rel="noreferrer">
            Politique de confidentialité complète
          </a>
        </p>

        <h3 className="mb-2 font-semibold">Bibliothèques libres utilisées</h3>
        <ul className="mb-6 grid gap-1 text-sm sm:grid-cols-2">
          {BIBLIOTHEQUES.map(([nom, licence, url]) => (
            <li key={nom}>
              <a className={lien} href={url} target="_blank" rel="noreferrer">
                {nom}
              </a>{" "}
              <span className="text-slate-700">— {licence}</span>
            </li>
          ))}
        </ul>

        <button
          type="button"
          onClick={fermer}
          className="rounded-md bg-blue-800 px-4 py-2 font-medium text-white hover:bg-blue-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
        >
          Fermer
        </button>
      </div>
    </dialog>
  );
});
