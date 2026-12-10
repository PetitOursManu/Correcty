/**
 * Script injecté dans chaque page : correction en direct des champs de saisie.
 *
 * - Les champs sont pris en charge au premier focus (rien n'est lu avant).
 * - Seul /api/check est appelé (LanguageTool, sur votre serveur) : l'IA n'est
 *   jamais sollicitée sans un clic explicite dans le panneau.
 * - Respecte l'interrupteur général et la pause par site (réglages).
 */
import type { ResultatCheck } from "../../../web/src/types";
import { api } from "../commun/api";
import type { InfoChamp, MessageContenu, ReponseModification } from "../commun/messages";
import { ajouterMot, lireMots, peutAjouterAuDictionnaire } from "../../../web/src/lib/dictionnaire";
import { actifSur, lireReglages } from "../commun/reglages";
import { remplacerTout } from "./appliquer";
import { Carte } from "./carte";
import { champPour } from "./champs";
import { gestionClavier } from "./clavier";
import { vientDeCorrecty } from "./racine";
import { extraire, positionDepuisDom } from "./texteEditable";
import { Verificateur } from "./verificateur";

const HOTE = location.hostname;
/** Évite une double installation si le script est injecté deux fois. */
const MARQUEUR = "__correctyActif";

if (!(window as unknown as Record<string, unknown>)[MARQUEUR]) {
  (window as unknown as Record<string, unknown>)[MARQUEUR] = true;
  void demarrer();
}

async function demarrer(): Promise<void> {
  const verificateurs = new Map<HTMLElement, Verificateur>();
  const ignorees = new Set<string>();
  const carte = new Carte();
  let actif = false;
  let longueurMax = 10_000;
  let dernier: Verificateur | null = null;
  let mots: ReadonlySet<string> = new Set();

  const contexte = {
    verifier: (texte: string) => api<ResultatCheck>("/check", { text: texte }),
    ignorees,
    longueurMax: () => longueurMax,
    dictionnaire: () => mots,
  };

  /** Vérificateur du champ visé par un évènement (créé au besoin). */
  const verificateurPour = (evenement: Event): Verificateur | null => {
    if (!actif || vientDeCorrecty(evenement)) return null;
    return verificateurPourCible(evenement.composedPath()[0] ?? evenement.target);
  };

  const verificateurPourCible = (cible: EventTarget | null): Verificateur | null => {
    if (!actif) return null;
    const champ = champPour(cible);
    if (!champ) return null;
    let v = verificateurs.get(champ.element);
    if (!v) {
      v = new Verificateur(champ, contexte);
      verificateurs.set(champ.element, v);
      v.planifier(0); // texte déjà présent (brouillon) : vérifié tout de suite
    }
    dernier = v;
    return v;
  };

  const toutArreter = () => {
    carte.fermer();
    for (const v of verificateurs.values()) v.detruire();
    verificateurs.clear();
    dernier = null;
  };

  const appliquerReglages = async () => {
    const { reglages } = await lireReglages();
    // Dictionnaire modifié (ici ou dans un autre onglet) : mots ajoutés retirés tout de suite,
    // mots retirés signalés de nouveau à la vérification suivante.
    const nouveaux = new Set(reglages.dictionnaire);
    const retires = [...mots].some((m) => !nouveaux.has(m));
    const ajoutes = [...nouveaux].some((m) => !mots.has(m));
    mots = nouveaux;
    for (const v of verificateurs.values()) {
      if (retires) v.planifier(0);
      else if (ajoutes) v.appliquerDictionnaire();
    }
    const etaitActif = actif;
    actif = actifSur(reglages, HOTE) && reglages.token !== "" && reglages.serveur !== "";
    if (etaitActif && !actif) toutArreter();
    // Activation (chargement de la page ou fin de pause) : le champ où se trouve
    // déjà le curseur est pris en charge et son contenu vérifié immédiatement.
    if (!etaitActif && actif) verificateurPourCible(document.activeElement);
  };
  // Les écouteurs sont posés tout de suite (plus bas) ; les réglages arrivent ensuite.
  void appliquerReglages();
  chrome.storage.onChanged.addListener(() => void appliquerReglages());

  // Limite de taille du serveur (récupérée une fois, si le serveur répond).
  void api<{ maxTextLength: number }>("/config").then((r) => {
    if (r.ok) longueurMax = r.donnees.maxTextLength;
  });

  // --- Évènements de la page --------------------------------------------------
  document.addEventListener("focusin", (e) => void verificateurPour(e), true);
  document.addEventListener("input", (e) => verificateurPour(e)?.surSaisie(), true);

  // Clic dans un champ : si le curseur est sur un mot souligné, on affiche la carte.
  document.addEventListener(
    "click",
    (e) => {
      if (vientDeCorrecty(e)) return;
      const v = verificateurPour(e);
      if (!v) return carte.fermer();
      // Laisse le navigateur placer le curseur avant de le lire.
      setTimeout(() => montrerCarte(v), 0);
    },
    true,
  );
  // Sur window, en capture : nous passons avant les écouteurs du site posés sur document
  // (même en capture), et Échap peut ainsi fermer la carte sans fermer aussi la fenêtre du site.
  const clavier = gestionClavier(carte, vientDeCorrecty);
  window.addEventListener("keydown", clavier.keydown, true);
  window.addEventListener("keyup", clavier.keyup, true);

  // Défilement et redimensionnement : les calques suivent leur champ.
  let image = 0;
  const repositionner = () => {
    cancelAnimationFrame(image);
    image = requestAnimationFrame(() => {
      carte.fermer();
      for (const [element, v] of verificateurs) {
        if (element.isConnected) v.repositionner();
        else {
          v.detruire();
          verificateurs.delete(element);
        }
      }
    });
  };
  window.addEventListener("scroll", repositionner, { capture: true, passive: true });
  window.addEventListener("resize", repositionner, { passive: true });

  // Changement dans la page (fenêtre fermée, retirée ou masquée, fin d'animation) : les calques
  // des champs disparus sont détruits, ceux des champs masqués cachés, sans attendre un défilement.
  // La carte n'est fermée que si son champ a disparu.
  let imageVerification = 0;
  const verifierLesChamps = () => {
    if (verificateurs.size === 0) return;
    cancelAnimationFrame(imageVerification);
    imageVerification = requestAnimationFrame(() => {
      for (const [element, v] of verificateurs) {
        if (element.isConnected) v.repositionner();
        else {
          v.detruire();
          verificateurs.delete(element);
          if (v === dernier) {
            carte.fermer();
            dernier = null;
          }
        }
      }
    });
  };
  new MutationObserver(verifierLesChamps).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "style", "hidden", "open"],
  });
  document.addEventListener("transitionend", verifierLesChamps, true);
  document.addEventListener("animationend", verifierLesChamps, true);

  function positionCurseur(v: Verificateur): number | null {
    if (v.champ.type === "textarea") return (v.champ.element as HTMLTextAreaElement).selectionStart;
    const selection = v.champ.element.ownerDocument.getSelection();
    if (!selection?.anchorNode || !v.champ.element.contains(selection.anchorNode)) return null;
    return positionDepuisDom(extraire(v.champ.element), selection.anchorNode, selection.anchorOffset);
  }

  function montrerCarte(v: Verificateur): void {
    const position = positionCurseur(v);
    const erreur = position === null ? null : v.erreurA(position);
    if (!erreur) {
      carte.fermer();
      v.activer(null);
      return;
    }
    v.activer(erreur.id);
    const rect = v.rectangle(erreur);
    if (!rect) return;
    const extrait = v.texteActuel.slice(erreur.offset, erreur.offset + erreur.length);
    carte.afficher(erreur, extrait, rect, v.champ.element, {
      accepter: (remplacement) => v.appliquer(erreur, remplacement),
      ignorer: () => v.ignorer(erreur),
      ajouterDictionnaire: peutAjouterAuDictionnaire(erreur, extrait)
        ? () => {
            void chrome.storage.local.get("dictionnaire").then(({ dictionnaire }) =>
              chrome.storage.local.set({ dictionnaire: ajouterMot(lireMots(dictionnaire), extrait) }),
            );
          }
        : undefined,
      ouvrirIA: () => {
        v.activer(null);
        chrome.runtime.sendMessage({ type: "ouvrirPanneau" }).then(
          (reponse: { ok?: boolean } | undefined) => {
            // Firefox n'autorise l'ouverture de la barre latérale que depuis l'interface du navigateur.
            if (!reponse?.ok) carte.info("Cliquez sur l'icône Correcty de la barre d'outils pour ouvrir le panneau IA.", rect);
          },
          () => undefined,
        );
      },
    });
  }

  // --- Messages du panneau latéral --------------------------------------------
  chrome.runtime.onMessage.addListener((message: MessageContenu, _exp, repondre) => {
    // Seul le cadre (frame) qui contient le dernier champ utilisé répond.
    if (!dernier || !dernier.champ.element.isConnected) return false;
    const v = dernier;
    if (message.type === "lireChamp") {
      const info: InfoChamp = { texte: v.lireTexte(), site: HOTE, type: v.champ.type };
      repondre(info);
      return false;
    }
    if (message.type === "appliquer" || message.type === "remplacerTout") {
      if (v.lireTexte() !== message.texteAttendu) {
        repondre({ ok: false, raison: "Le texte du champ a changé depuis l'analyse. Relancez-la." } satisfies ReponseModification);
        return false;
      }
      if (message.type === "appliquer") {
        const erreur = v.erreurs.find((e) => e.offset === message.offset && e.length === message.length) ?? {
          id: "panneau",
          offset: message.offset,
          length: message.length,
          message: "",
          shortMessage: "",
          category: "autre" as const,
          categoryLabel: "",
          ruleId: "PANNEAU",
          replacements: [],
          source: "llm" as const,
        };
        v.appliquer(erreur, message.remplacement);
      } else {
        remplacerTout(v.champ, message.texte);
        v.planifier(300);
      }
      // Laisse l'éditeur se mettre à jour avant de renvoyer le nouveau texte.
      setTimeout(() => repondre({ ok: true, texte: v.lireTexte() } satisfies ReponseModification), 150);
      return true;
    }
    return false;
  });
}
