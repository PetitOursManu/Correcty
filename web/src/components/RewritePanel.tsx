/**
 * Reformulation : choix du mode, appel au LLM, vue comparative et remplacement du texte.
 */
import { useRef, useState } from "react";
import { api, ApiError } from "../api";
import { MODES_INFO } from "../lib/categories";
import type { ModeReformulation, ResultatReformulation } from "../types";
import { DiffView } from "./DiffView";

interface Props {
  texte: string;
  modes: ModeReformulation[];
  disponible: boolean;
  onRemplacer: (nouveau: string) => void;
  onErreurAuth: () => void;
  onEchecLlm: () => void;
  /** Appel de reformulation (par défaut : API du site ; l'extension passe par son service worker). */
  appelReformulation?: (texte: string, mode: ModeReformulation, signal: AbortSignal) => Promise<ResultatReformulation>;
  /** Libellé du bouton de remplacement (ex. « Remplacer dans le champ » pour l'extension). */
  libelleRemplacer?: string;
}

const bouton =
  "rounded-md px-4 py-2 font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";

export function RewritePanel({
  texte,
  modes,
  disponible,
  onRemplacer,
  onErreurAuth,
  onEchecLlm,
  appelReformulation = api.rewrite,
  libelleRemplacer = "Remplacer le texte",
}: Props) {
  const [mode, setMode] = useState<ModeReformulation>("corriger");
  const [resultat, setResultat] = useState<ResultatReformulation | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [copie, setCopie] = useState(false);
  const controleur = useRef<AbortController | null>(null);
  const titreResultat = useRef<HTMLHeadingElement>(null);

  async function reformuler() {
    controleur.current?.abort();
    const c = new AbortController();
    controleur.current = c;
    setEnCours(true);
    setErreur(null);
    setResultat(null);
    try {
      const r = await appelReformulation(texte, mode, c.signal);
      setResultat(r);
      // Le focus va au résultat pour les utilisateurs de lecteur d'écran et de clavier.
      requestAnimationFrame(() => titreResultat.current?.focus());
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      if (err instanceof ApiError && err.status === 401) return onErreurAuth();
      if (err instanceof ApiError && err.status === 503) onEchecLlm();
      setErreur(err instanceof ApiError ? err.message : "La reformulation a échoué.");
    } finally {
      if (controleur.current === c) setEnCours(false);
    }
  }

  function annuler() {
    controleur.current?.abort();
    setEnCours(false);
  }

  async function copier() {
    if (!resultat) return;
    await navigator.clipboard.writeText(resultat.rewritten);
    setCopie(true);
    setTimeout(() => setCopie(false), 2000);
  }

  const texteModifie = resultat !== null && resultat.original !== texte;

  return (
    <section aria-labelledby="titre-reformulation" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 id="titre-reformulation" className="mb-3 text-lg font-semibold">
        Reformuler
      </h2>

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="mode" className="mb-1 block text-sm font-medium">
            Mode de reformulation
          </label>
          <select
            id="mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as ModeReformulation)}
            aria-describedby="mode-description"
            disabled={!disponible}
            className="rounded-md border border-slate-400 bg-white px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:opacity-60"
          >
            {modes.map((m) => (
              <option key={m} value={m}>
                {MODES_INFO[m]?.libelle ?? m}
              </option>
            ))}
          </select>
        </div>
        {enCours ? (
          <button type="button" onClick={annuler} className={`${bouton} border border-slate-400 text-slate-800 hover:bg-slate-100`}>
            Annuler
          </button>
        ) : (
          <button
            type="button"
            onClick={reformuler}
            disabled={!disponible || texte.trim() === ""}
            className={`${bouton} bg-blue-800 text-white hover:bg-blue-900`}
          >
            Reformuler
          </button>
        )}
      </div>
      <p id="mode-description" className="mt-2 text-sm text-slate-700">
        {disponible ? MODES_INFO[mode]?.description : "La reformulation est indisponible sur ce serveur."}
      </p>

      <div aria-live="polite" className="mt-3">
        {enCours && <p className="text-slate-700">Reformulation en cours… (quelques secondes)</p>}
        {erreur && (
          <p role="alert" className="rounded-md bg-red-50 p-3 font-medium text-red-900">
            {erreur}
          </p>
        )}
      </div>

      {resultat && (
        <div className="mt-4">
          <h3 ref={titreResultat} tabIndex={-1} className="sr-only focus:outline-none">
            Résultat de la reformulation ({MODES_INFO[resultat.mode]?.libelle})
          </h3>
          {resultat.warnings.map((w) => (
            <p key={w} role="note" className="mb-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-950">
              <span aria-hidden="true">⚠️ </span>
              {w}
            </p>
          ))}
          {texteModifie && (
            <p className="mb-3 rounded-md bg-slate-100 p-3 text-slate-800">
              Le texte a été modifié depuis cette reformulation : « {libelleRemplacer} » écrasera vos dernières modifications.
            </p>
          )}
          <DiffView diff={resultat.diff} />
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                onRemplacer(resultat.rewritten);
                setResultat(null);
              }}
              className={`${bouton} bg-green-800 text-white hover:bg-green-900`}
            >
              {libelleRemplacer}
            </button>
            <button type="button" onClick={copier} className={`${bouton} border border-slate-400 text-slate-800 hover:bg-slate-100`}>
              {copie ? "Copié ✓" : "Copier la reformulation"}
            </button>
            <button
              type="button"
              onClick={() => setResultat(null)}
              className={`${bouton} border border-slate-400 text-slate-800 hover:bg-slate-100`}
            >
              Fermer
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
