/**
 * Messages échangés entre le script injecté dans les pages (content), le
 * service worker (background) et le panneau latéral.
 */

export type RouteApi = "/config" | "/check" | "/analyze" | "/rewrite";

/** Messages adressés au service worker. */
export type MessageBackground =
  | { type: "api"; route: RouteApi; corps?: Record<string, unknown> }
  | { type: "ouvrirPanneau" };

/** Messages adressés au script injecté dans la page (depuis le panneau latéral). */
export type MessageContenu =
  | { type: "lireChamp" }
  | { type: "appliquer"; offset: number; length: number; remplacement: string; texteAttendu: string }
  | { type: "remplacerTout"; texte: string; texteAttendu: string };

export type ReponseApi<T = unknown> =
  | { ok: true; donnees: T }
  | { ok: false; status: number; code: string; message: string };

/** Champ de saisie actif dans la page, tel que le voit le panneau. */
export interface InfoChamp {
  texte: string;
  site: string;
  type: "textarea" | "editable";
}

export type ReponseModification = { ok: true; texte: string } | { ok: false; raison: string };
