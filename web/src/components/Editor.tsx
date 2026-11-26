/**
 * Zone de saisie avec soulignement des erreurs.
 *
 * Technique : un calque (aria-hidden) dans le flux normal reproduit le texte en
 * transparent avec des <mark> soulignés ; la vraie <textarea>, transparente et
 * positionnée par-dessus, garde toute l'accessibilité et l'édition natives.
 * Le calque fixe la hauteur : la zone grandit avec le texte, sans défilement
 * interne à synchroniser.
 */
import { forwardRef, useMemo } from "react";
import { segmenter } from "../lib/offsets";
import type { ErreurTexte } from "../types";

interface Props {
  texte: string;
  erreurs: ErreurTexte[];
  activeId: string | null;
  maxLength: number;
  onChange: (texte: string) => void;
  /** Position du curseur, pour afficher l'explication de l'erreur cliquée. */
  onCurseur: (position: number) => void;
  describedBy?: string;
}

export const Editor = forwardRef<HTMLTextAreaElement, Props>(function Editor(
  { texte, erreurs, activeId, maxLength, onChange, onCurseur, describedBy },
  ref,
) {
  const segments = useMemo(() => segmenter(texte, erreurs), [texte, erreurs]);
  const signalerCurseur = (el: HTMLTextAreaElement) => onCurseur(el.selectionStart);

  return (
    <div className="relative rounded-lg border border-slate-400 bg-white focus-within:border-blue-700 focus-within:ring-2 focus-within:ring-blue-700">
      <div aria-hidden="true" className="editeur-typo pointer-events-none min-h-80 text-transparent select-none">
        {segments.map((s, i) =>
          s.erreur ? (
            <mark
              key={`${s.erreur.id}-${i}`}
              className={`marque marque-${s.erreur.category}${s.erreur.id === activeId ? " marque-active" : ""}`}
            >
              {s.texte}
            </mark>
          ) : (
            <span key={i}>{s.texte}</span>
          ),
        )}
        {/* Caractère invisible : garde la hauteur quand le texte finit par un retour à la ligne. */}
        {"​"}
      </div>
      <textarea
        ref={ref}
        id="zone-texte"
        lang="fr"
        value={texte}
        maxLength={maxLength}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="sentences"
        placeholder="Collez ou saisissez votre texte ici…"
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => signalerCurseur(e.currentTarget)}
        onKeyUp={(e) => signalerCurseur(e.currentTarget)}
        className="editeur-typo absolute inset-0 h-full w-full resize-none overflow-hidden bg-transparent text-slate-900 caret-slate-900 placeholder:text-slate-500 focus:outline-none"
      />
    </div>
  );
});
