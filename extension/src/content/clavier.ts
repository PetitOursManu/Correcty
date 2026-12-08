/**
 * Clavier pendant qu'une carte Correcty est ouverte.
 *
 * - Échap ferme la carte, et seulement elle : la touche est « avalée » (ni les
 *   écouteurs du site ni son comportement natif — fermer un <dialog>, vider un
 *   champ de recherche — ne la reçoivent). Le keyup de cette même pression, et
 *   ses répétitions si la touche reste enfoncée, sont avalés aussi, pour les sites
 *   qui réagissent au relâchement. Un second Échap, sans carte, arrive au site.
 * - Échap pendant une composition (IME) appartient à la composition : il n'est pas avalé.
 * - Toute autre touche ferme la carte (sauf si elle vient de la carte elle-même,
 *   par exemple Tab entre ses boutons) et arrive au site comme d'habitude.
 */

export interface CarteOuvrable {
  readonly ouverte: boolean;
  fermer(): void;
}

export interface GestionClavier {
  keydown(e: KeyboardEvent): void;
  keyup(e: KeyboardEvent): void;
}

function avaler(e: KeyboardEvent): void {
  e.preventDefault();
  e.stopImmediatePropagation();
}

export function gestionClavier(carte: CarteOuvrable, vientDeCorrecty: (e: Event) => boolean): GestionClavier {
  /** Une pression d'Échap a été avalée et sa touche n'est pas encore relâchée. */
  let echapAvale = false;

  return {
    keydown(e) {
      if (e.key === "Escape" && !e.isComposing) {
        // Répétition automatique de la pression déjà avalée : avalée aussi.
        if (echapAvale && e.repeat) return avaler(e);
        echapAvale = false; // nouvelle pression (keyup précédent perdu, par exemple)
        if (carte.ouverte) {
          carte.fermer();
          echapAvale = true;
          avaler(e);
        }
        return;
      }
      if (carte.ouverte && !vientDeCorrecty(e)) carte.fermer();
    },
    keyup(e) {
      if (e.key === "Escape" && echapAvale) {
        echapAvale = false;
        avaler(e);
      }
    },
  };
}
