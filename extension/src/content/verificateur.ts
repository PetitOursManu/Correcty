/**
 * Correction en direct d'un champ : une instance par champ de saisie.
 *
 * Cycle : frappe → recalage immédiat des soulignements existants → vérification
 * 700 ms après la dernière touche (/api/check, LanguageTool seul, jamais l'IA)
 * → affichage. Les réponses arrivées après une nouvelle frappe sont recalées
 * sur le texte actuel ; celles d'une requête dépassée sont ignorées.
 */
import { filtrerDictionnaire } from "../../../web/src/lib/dictionnaire";
import { ajusterErreurs, cleIgnore, remplacer, zoneRemplacement } from "../../../web/src/lib/offsets";
import type { ErreurTexte, ResultatCheck } from "../../../web/src/types";
import type { ReponseApi } from "../commun/messages";
import { remplacerPlage } from "./appliquer";
import { CalqueTextarea } from "./calqueTextarea";
import type { Champ } from "./champs";
import type { Rendu } from "./rendu";
import { SurlignageEditable } from "./surlignage";
import { extraire } from "./texteEditable";

export const DELAI_VERIFICATION_MS = 700;
/** Délai laissé aux éditeurs riches pour mettre leur DOM à jour après une insertion. */
const DELAI_EDITEUR_MS = 60;

export interface ContexteVerification {
  verifier(texte: string): Promise<ReponseApi<ResultatCheck>>;
  /** Suggestions ignorées (partagées par tous les champs de la page). */
  ignorees: Set<string>;
  longueurMax(): number;
  /** Dictionnaire personnel (mots à ne pas signaler en orthographe). */
  dictionnaire?(): ReadonlySet<string>;
  /** Fabrique du rendu (remplaçable dans les tests). */
  creerRendu?: (champ: Champ) => Rendu;
}

function renduParDefaut(champ: Champ): Rendu {
  return champ.type === "textarea"
    ? new CalqueTextarea(champ.element as HTMLTextAreaElement)
    : new SurlignageEditable(champ.element);
}

export class Verificateur {
  erreurs: ErreurTexte[] = [];
  activeId: string | null = null;
  private texte = "";
  private minuteur: ReturnType<typeof setTimeout> | undefined;
  private numeroRequete = 0;
  private enApplication = false;
  private readonly rendu: Rendu;

  constructor(
    readonly champ: Champ,
    private readonly contexte: ContexteVerification,
  ) {
    this.rendu = (contexte.creerRendu ?? renduParDefaut)(champ);
    this.texte = this.lireTexte();
  }

  lireTexte(): string {
    return this.champ.type === "textarea"
      ? (this.champ.element as HTMLTextAreaElement).value
      : extraire(this.champ.element).texte;
  }

  get texteActuel(): string {
    return this.texte;
  }

  /** Appelé à chaque évènement « input » du champ. */
  surSaisie(): void {
    if (this.enApplication) return;
    const nouveau = this.lireTexte();
    // Recalage immédiat : les soulignements restent sur les bons mots pendant la frappe.
    this.erreurs = ajusterErreurs(this.erreurs, this.texte, nouveau);
    this.texte = nouveau;
    this.activeId = null;
    this.rendre();
    this.planifier();
  }

  planifier(delai = DELAI_VERIFICATION_MS): void {
    clearTimeout(this.minuteur);
    this.minuteur = setTimeout(() => void this.verifier(), delai);
  }

  async verifier(): Promise<void> {
    const texte = this.lireTexte();
    this.texte = texte;
    if (texte.trim().length < 2 || texte.length > this.contexte.longueurMax()) {
      this.erreurs = [];
      this.rendre();
      return;
    }
    const numero = ++this.numeroRequete;
    const reponse = await this.contexte.verifier(texte);
    // Une requête plus récente est partie entre-temps, ou le champ a disparu : on ignore.
    if (numero !== this.numeroRequete || !this.champ.element.isConnected) return;
    if (!reponse.ok) {
      // Échec silencieux dans la page (le panneau et les options expliquent l'erreur).
      this.erreurs = [];
      this.rendre();
      return;
    }
    const actuel = this.lireTexte();
    this.erreurs = filtrerDictionnaire(
      ajusterErreurs(reponse.donnees.errors, texte, actuel).filter((e) => !this.contexte.ignorees.has(cleIgnore(e, actuel))),
      actuel,
      this.contexte.dictionnaire?.() ?? new Set(),
    );
    this.texte = actuel;
    this.rendre();
  }

  rendre(): void {
    this.rendu.afficher(this.texte, this.erreurs, this.activeId);
  }

  repositionner(): void {
    this.rendu.repositionner();
  }

  /**
   * Recale les positions si le champ a changé sans que nous l'ayons encore vu
   * (ex. clic juste après « Accepter », pendant le délai laissé aux éditeurs riches) :
   * sans cela, une erreur serait cherchée ou ignorée avec des positions décalées.
   */
  private synchroniser(): void {
    if (this.enApplication) return;
    const actuel = this.lireTexte();
    if (actuel === this.texte) return;
    this.erreurs = ajusterErreurs(this.erreurs, this.texte, actuel);
    this.texte = actuel;
  }

  /** Erreur située à une position du texte (clic ou curseur), ou null. */
  erreurA(position: number): ErreurTexte | null {
    this.synchroniser();
    return this.erreurs.find((e) => position >= e.offset && position <= e.offset + e.length) ?? null;
  }

  rectangle(erreur: ErreurTexte): DOMRect | null {
    return this.rendu.rectangle(erreur);
  }

  activer(id: string | null): void {
    if (this.activeId === id) return;
    this.activeId = id;
    this.rendre();
  }

  /** Accepte une suggestion : remplace le passage dans le champ comme une frappe. */
  appliquer(erreur: ErreurTexte, remplacement: string): void {
    this.synchroniser();
    const avant = this.texte;
    const attendu = remplacer(avant, erreur, remplacement);
    this.enApplication = true;
    try {
      remplacerPlage(this.champ, erreur.offset, erreur.offset + erreur.length, remplacement);
    } finally {
      this.enApplication = false;
    }
    const restantes = this.erreurs.filter((e) => e.id !== erreur.id);
    // Les éditeurs riches mettent souvent leur DOM à jour juste après l'évènement.
    setTimeout(() => {
      const apres = this.lireTexte();
      this.erreurs =
        apres === attendu
          ? ajusterErreurs(restantes, avant, apres, zoneRemplacement(erreur, remplacement))
          : ajusterErreurs(restantes, avant, apres);
      this.texte = apres;
      this.activeId = null;
      this.rendre();
      this.planifier(300);
    }, DELAI_EDITEUR_MS);
  }

  /** Dictionnaire enrichi : les fautes sur les nouveaux mots disparaissent tout de suite. */
  appliquerDictionnaire(): void {
    this.synchroniser();
    this.erreurs = filtrerDictionnaire(this.erreurs, this.texte, this.contexte.dictionnaire?.() ?? new Set());
    this.rendre();
  }

  ignorer(erreur: ErreurTexte): void {
    this.contexte.ignorees.add(cleIgnore(erreur, this.texte));
    this.erreurs = this.erreurs.filter((e) => e.id !== erreur.id);
    this.activeId = null;
    this.rendre();
  }

  detruire(): void {
    clearTimeout(this.minuteur);
    this.numeroRequete++;
    this.rendu.detruire();
  }
}
