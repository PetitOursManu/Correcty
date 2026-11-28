/** Liste repliable du dictionnaire personnel du complément, avec « Retirer ». */
export function MonDictionnaire({ mots, onRetirer }: { mots: string[]; onRetirer: (mot: string) => void }) {
  return (
    <details className="text-slate-700">
      <summary className="cursor-pointer font-medium">Mon dictionnaire ({mots.length})</summary>
      <p className="mt-1 text-xs text-slate-600">
        Mots qui ne sont plus signalés comme fautes d'orthographe. Ils sont conservés sur ce poste uniquement.
      </p>
      {mots.length === 0 ? (
        <p className="mt-1">Aucun mot. Utilisez « Ajouter au dictionnaire » sur une suggestion.</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {mots.map((mot) => (
            <li key={mot} className="flex items-center justify-between gap-2">
              <span>{mot}</span>
              <button
                type="button"
                className="text-blue-800 underline"
                onClick={() => onRetirer(mot)}
                aria-label={`Retirer « ${mot} » du dictionnaire`}
              >
                Retirer
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
