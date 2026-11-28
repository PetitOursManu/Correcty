/**
 * Conteneur des éléments affichés par Correcty dans la page (calques, carte).
 * Shadow DOM fermé : les styles du site ne nous atteignent pas, et les nôtres
 * ne débordent pas sur le site.
 */

/** Remplacé à la compilation : "closed" en production, "open" pour les tests de bout en bout. */
declare const __MODE_OMBRE__: ShadowRootMode | undefined;
const MODE_OMBRE: ShadowRootMode = typeof __MODE_OMBRE__ === "string" ? __MODE_OMBRE__ : "closed";

let racine: ShadowRoot | null = null;
let hote: HTMLElement | null = null;

export function racineCorrecty(): ShadowRoot {
  if (racine && hote?.isConnected) return racine;
  hote = document.createElement("correcty-racine");
  hote.setAttribute("aria-hidden", "false");
  hote.style.cssText =
    "all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647; pointer-events: none;";
  racine = hote.attachShadow({ mode: MODE_OMBRE });
  document.documentElement.appendChild(hote);
  return racine;
}

/** L'évènement provient-il de l'interface de Correcty (et non de la page) ? */
export function vientDeCorrecty(evenement: Event): boolean {
  return hote !== null && evenement.composedPath().includes(hote);
}
