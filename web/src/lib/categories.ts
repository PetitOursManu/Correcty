/**
 * Présentation des catégories : libellé, couleurs (contraste AA) et symbole.
 * Le symbole et le style de soulignement doublent la couleur, pour ne pas
 * transmettre l'information par la couleur seule.
 */
import type { Categorie } from "../types";

export const CATEGORIES: Record<Categorie, { libelle: string; badge: string; symbole: string }> = {
  orthographe: { libelle: "Orthographe", badge: "bg-red-100 text-red-900 ring-red-300", symbole: "◆" },
  grammaire: { libelle: "Grammaire", badge: "bg-blue-100 text-blue-900 ring-blue-300", symbole: "▲" },
  ponctuation: { libelle: "Ponctuation", badge: "bg-green-100 text-green-900 ring-green-300", symbole: "●" },
  typographie: { libelle: "Typographie", badge: "bg-green-100 text-green-900 ring-green-300", symbole: "●" },
  style: { libelle: "Style", badge: "bg-violet-100 text-violet-900 ring-violet-300", symbole: "■" },
  autre: { libelle: "Autre", badge: "bg-slate-200 text-slate-900 ring-slate-300", symbole: "○" },
};

export const MODES_INFO: Record<string, { libelle: string; description: string }> = {
  corriger: { libelle: "Corriger", description: "Corrige les fautes sans changer les tournures ni le ton." },
  clair: { libelle: "Plus clair", description: "Rend le texte plus fluide et plus facile à suivre." },
  falc: {
    libelle: "FALC",
    description: "Facile à Lire et à Comprendre : phrases courtes, une idée par phrase, mots simples.",
  },
  formel: { libelle: "Formel", description: "Registre professionnel, adapté aux documents institutionnels." },
  amical: { libelle: "Amical", description: "Ton chaleureux et accessible, idéal pour les réseaux sociaux." },
  concis: { libelle: "Concis", description: "Raccourcit au maximum en gardant toutes les informations." },
};

export const formatNombre = (n: number) => n.toLocaleString("fr-FR");
