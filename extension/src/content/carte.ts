/**
 * Carte de suggestion affichée au clic sur un mot souligné : explication,
 * remplacements proposés, « Ignorer » et accès au panneau IA.
 *
 * Les clics sur la carte n'enlèvent pas le focus du champ (mousedown annulé) :
 * l'utilisateur peut continuer à taper après avoir accepté une correction.
 */
import { CATEGORIES } from "../../../web/src/lib/categories";
import type { ErreurTexte } from "../../../web/src/types";
import { racineCorrecty } from "./racine";

export interface ActionsCarte {
  accepter(remplacement: string): void;
  ignorer(): void;
  ouvrirIA(): void;
  /** Absent si le passage ne peut pas entrer dans le dictionnaire. */
  ajouterDictionnaire?(): void;
}

const STYLE = `
.carte { position: fixed; pointer-events: auto; width: 320px; max-width: calc(100vw - 16px); box-sizing: border-box;
  background: #fff; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px;
  box-shadow: 0 10px 25px rgb(15 23 42 / 0.18); font: 14px/1.45 ui-sans-serif, system-ui, "Segoe UI", Roboto, Arial, sans-serif; }
.entete { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 6px; }
.badge { font-size: 12px; font-weight: 600; border-radius: 4px; padding: 1px 6px; white-space: nowrap; flex-shrink: 0; }
.b-orthographe { background: #fee2e2; color: #7f1d1d; } .b-grammaire { background: #dbeafe; color: #1e3a8a; }
.b-ponctuation, .b-typographie { background: #dcfce7; color: #14532d; } .b-style { background: #ede9fe; color: #4c1d95; }
.b-autre { background: #e2e8f0; color: #0f172a; }
.court { color: #334155; font-size: 13px; }
.message { margin: 0 0 10px; }
.boutons { display: flex; flex-wrap: wrap; gap: 6px; }
button { font: inherit; font-size: 13px; font-weight: 600; border-radius: 6px; padding: 5px 10px; cursor: pointer; border: 1px solid transparent; }
button:focus-visible { outline: 2px solid #1d4ed8; outline-offset: 2px; }
.accepter { background: #166534; color: #fff; } .accepter:hover { background: #14532d; }
.secondaire { background: #fff; color: #14532d; border-color: #166534; }
.ignorer { background: #fff; color: #1e293b; border-color: #94a3b8; }
.pied { margin-top: 10px; padding-top: 8px; border-top: 1px solid #e2e8f0; }
.ia { background: none; border: none; padding: 0; color: #1e40af; text-decoration: underline; font-weight: 500; }
`;

export class Carte {
  private element: HTMLDivElement | null = null;
  /** Champ corrigé : il retrouve le focus si la carte se ferme alors que le focus était dedans. */
  private champ: HTMLElement | null = null;

  /** Racine créée à la première carte seulement : rien n'est ajouté aux pages où l'on ne corrige pas. */
  private racine(): ShadowRoot {
    const racine = racineCorrecty();
    if (!racine.querySelector("style[data-carte]")) {
      const style = document.createElement("style");
      style.dataset.carte = "";
      style.textContent = STYLE;
      racine.appendChild(style);
    }
    return racine;
  }

  get ouverte(): boolean {
    return this.element !== null;
  }

  afficher(erreur: ErreurTexte, extrait: string, rect: DOMRect, champ: HTMLElement, actions: ActionsCarte): void {
    this.fermer();
    this.champ = champ;
    const cat = CATEGORIES[erreur.category];
    const carte = document.createElement("div");
    carte.className = "carte";
    carte.setAttribute("role", "dialog");
    carte.setAttribute("aria-label", `Correcty : ${cat.libelle}`);
    // Ne pas retirer le focus du champ en cliquant dans la carte.
    carte.addEventListener("mousedown", (e) => e.preventDefault());

    const entete = document.createElement("div");
    entete.className = "entete";
    const badge = document.createElement("span");
    badge.className = `badge b-${erreur.category}`;
    badge.textContent = `${cat.symbole} ${cat.libelle}`;
    const court = document.createElement("span");
    court.className = "court";
    court.textContent = erreur.shortMessage || erreur.categoryLabel;
    entete.append(badge, court);

    const message = document.createElement("p");
    message.className = "message";
    message.textContent = erreur.message;

    const boutons = document.createElement("div");
    boutons.className = "boutons";
    erreur.replacements.slice(0, 4).forEach((remplacement, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = i === 0 ? "accepter" : "secondaire";
      b.textContent = remplacement.trim() === "" ? "(supprimer)" : remplacement;
      b.setAttribute("aria-label", `Remplacer « ${extrait} » par « ${remplacement} »`);
      b.addEventListener("click", () => {
        this.fermer();
        actions.accepter(remplacement);
      });
      boutons.appendChild(b);
    });
    const ignorer = document.createElement("button");
    ignorer.type = "button";
    ignorer.className = "ignorer";
    ignorer.textContent = "Ignorer";
    ignorer.addEventListener("click", () => {
      this.fermer();
      actions.ignorer();
    });
    boutons.appendChild(ignorer);
    if (actions.ajouterDictionnaire) {
      const ajouter = actions.ajouterDictionnaire;
      const dico = document.createElement("button");
      dico.type = "button";
      dico.className = "ignorer";
      dico.textContent = "Ajouter au dictionnaire";
      dico.setAttribute("aria-label", `Ajouter « ${extrait.trim()} » au dictionnaire : il ne sera plus signalé`);
      dico.addEventListener("click", () => {
        this.fermer();
        ajouter();
      });
      boutons.appendChild(dico);
    }

    const pied = document.createElement("div");
    pied.className = "pied";
    const ia = document.createElement("button");
    ia.type = "button";
    ia.className = "ia";
    ia.textContent = "✨ Relecture IA et reformulation…";
    ia.addEventListener("click", () => {
      this.fermer();
      actions.ouvrirIA();
    });
    pied.appendChild(ia);

    carte.append(entete, message, boutons, pied);
    this.racine().appendChild(carte);
    this.element = carte;
    this.placer(rect);
  }

  /** Courte bulle d'information près d'un mot (fermée au bout de quelques secondes). */
  info(texte: string, rect: DOMRect): void {
    this.fermer();
    const bulle = document.createElement("div");
    bulle.className = "carte";
    bulle.setAttribute("role", "status");
    bulle.textContent = texte;
    this.racine().appendChild(bulle);
    this.element = bulle;
    this.placer(rect);
    setTimeout(() => {
      if (this.element === bulle) this.fermer();
    }, 6000);
  }

  /** Sous le mot, ou au-dessus s'il n'y a pas la place ; jamais hors de l'écran. */
  private placer(rect: DOMRect): void {
    if (!this.element) return;
    const hauteur = this.element.offsetHeight;
    const largeur = this.element.offsetWidth;
    const marge = 8;
    let top = rect.bottom + 6;
    if (top + hauteur > window.innerHeight - marge && rect.top - hauteur - 6 > marge) top = rect.top - hauteur - 6;
    const left = Math.min(Math.max(marge, rect.left), window.innerWidth - largeur - marge);
    this.element.style.top = `${Math.max(marge, top)}px`;
    this.element.style.left = `${left}px`;
  }

  fermer(): void {
    const element = this.element;
    const champ = this.champ;
    this.element = null;
    this.champ = null;
    if (!element) return;
    // Focus dans la carte (navigation au clavier) : il ne doit pas se perdre avec elle.
    const focusDedans = element.contains((element.getRootNode() as ShadowRoot).activeElement ?? null);
    element.remove();
    if (focusDedans && champ?.isConnected) champ.focus({ preventScroll: true });
  }
}
