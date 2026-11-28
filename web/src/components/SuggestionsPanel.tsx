/**
 * Panneau des suggestions : une carte par erreur, avec « Accepter » et « Ignorer ».
 * Cliquer sur une carte (ou sur l'erreur dans le texte) affiche son explication.
 */
import { useEffect, useRef } from "react";
import { CATEGORIES } from "../lib/categories";
import { peutAjouterAuDictionnaire } from "../lib/dictionnaire";
import type { ErreurTexte } from "../types";

interface Props {
  texte: string;
  erreurs: ErreurTexte[];
  activeId: string | null;
  /**
   * Demande de focus après « Accepter » ou « Ignorer » (accessibilité clavier) :
   * carte à focaliser, ou null pour le titre. `n` change à chaque demande.
   */
  demandeFocus: { id: string | null; n: number } | null;
  analyseFaite: boolean;
  onActiver: (id: string | null) => void;
  onAccepter: (erreur: ErreurTexte, remplacement: string) => void;
  onIgnorer: (erreur: ErreurTexte) => void;
  /** Si fourni : bouton « Ajouter au dictionnaire » sur les fautes d'orthographe. */
  onAjouterDictionnaire?: (erreur: ErreurTexte, mot: string) => void;
}

const bouton =
  "rounded-md px-3 py-1.5 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-1";

export function SuggestionsPanel({
  texte,
  erreurs,
  activeId,
  demandeFocus,
  analyseFaite,
  onActiver,
  onAccepter,
  onIgnorer,
  onAjouterDictionnaire,
}: Props) {
  const liste = useRef<HTMLUListElement>(null);
  const titre = useRef<HTMLHeadingElement>(null);

  // Fait défiler la carte active dans la vue (clic dans le texte).
  useEffect(() => {
    if (!activeId) return;
    liste.current?.querySelector<HTMLElement>(`[data-id="${activeId}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  // Après « Accepter » ou « Ignorer », le focus passe à la carte suivante (ou au titre).
  // (Dépend uniquement de la demande : une nouvelle analyse ne doit jamais voler le focus.)
  useEffect(() => {
    if (!demandeFocus) return;
    const cible = demandeFocus.id
      ? liste.current?.querySelector<HTMLElement>(`[data-id="${demandeFocus.id}"] button`)
      : null;
    (cible ?? titre.current)?.focus();
  }, [demandeFocus]);

  return (
    <section aria-labelledby="titre-suggestions" className="flex min-h-0 flex-col">
      <h2 id="titre-suggestions" ref={titre} tabIndex={-1} className="mb-3 text-lg font-semibold focus:outline-none">
        Suggestions{erreurs.length > 0 && <span className="text-slate-600"> ({erreurs.length})</span>}
      </h2>

      {erreurs.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-slate-700">
          {texte.trim() === ""
            ? "Saisissez un texte : les fautes apparaîtront ici au fil de la frappe."
            : analyseFaite
              ? "Aucune faute détectée. 👍"
              : "Vérification en attente…"}
        </p>
      ) : (
        <ul ref={liste} className="space-y-3 overflow-y-auto pr-1 lg:max-h-[calc(100vh-14rem)]">
          {erreurs.map((e) => {
            const cat = CATEGORIES[e.category];
            const extrait = texte.slice(e.offset, e.offset + e.length);
            const active = e.id === activeId;
            const [principal, ...autres] = e.replacements;
            return (
              <li
                key={e.id}
                data-id={e.id}
                className={`rounded-lg border bg-white p-3 shadow-sm ${active ? "border-blue-700 ring-2 ring-blue-700" : "border-slate-200"}`}
              >
                <button
                  type="button"
                  onClick={() => onActiver(active ? null : e.id)}
                  aria-expanded={active}
                  aria-controls={`detail-${e.id}`}
                  className="w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold ring-1 ${cat.badge}`}>
                      <span aria-hidden="true">{cat.symbole}</span>
                      {cat.libelle}
                      {e.source === "llm" && <span className="font-normal"> · IA</span>}
                    </span>
                    <span className="text-sm text-slate-700">{e.shortMessage || e.categoryLabel}</span>
                  </span>
                  <span className="mt-2 block break-words">
                    <span className="sr-only">Passage : </span>
                    <span className="rounded bg-slate-100 px-1 font-medium text-slate-900">« {extrait.trim() || extrait} »</span>
                    {principal !== undefined && (
                      <>
                        <span aria-hidden="true" className="mx-1 text-slate-600">→</span>
                        <span className="sr-only">, proposition : </span>
                        <span className="font-medium text-green-900">« {principal.trim() || principal} »</span>
                      </>
                    )}
                  </span>
                </button>

                <div id={`detail-${e.id}`} hidden={!active} className="mt-2 text-sm text-slate-800">
                  <p>{e.message}</p>
                  {e.categoryLabel && e.source === "languagetool" && (
                    <p className="mt-1 text-xs text-slate-600">Règle : {e.categoryLabel}</p>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {principal !== undefined && (
                    <button
                      type="button"
                      onClick={() => onAccepter(e, principal)}
                      aria-label={`Accepter : remplacer « ${extrait} » par « ${principal} »`}
                      className={`${bouton} bg-green-800 text-white hover:bg-green-900`}
                    >
                      Accepter
                    </button>
                  )}
                  {autres.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => onAccepter(e, r)}
                      aria-label={`Remplacer « ${extrait} » par « ${r} »`}
                      className={`${bouton} border border-green-800 text-green-900 hover:bg-green-50`}
                    >
                      {r.trim() === "" ? "(supprimer)" : r}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => onIgnorer(e)}
                    aria-label={`Ignorer la suggestion sur « ${extrait} »`}
                    className={`${bouton} border border-slate-400 text-slate-800 hover:bg-slate-100`}
                  >
                    Ignorer
                  </button>
                  {onAjouterDictionnaire && peutAjouterAuDictionnaire(e, extrait) && (
                    <button
                      type="button"
                      onClick={() => onAjouterDictionnaire(e, extrait.trim())}
                      aria-label={`Ajouter « ${extrait.trim()} » au dictionnaire : il ne sera plus signalé`}
                      className={`${bouton} border border-slate-400 text-slate-800 hover:bg-slate-100`}
                    >
                      Ajouter au dictionnaire
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
