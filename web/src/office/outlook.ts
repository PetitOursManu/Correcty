/**
 * Accès au mail en cours de rédaction dans Outlook (corps HTML et sélection).
 * Seul ce module appelle l'API d'Outlook ; la logique est dans mailHtml.ts.
 */
import { extraireTexte, lireHtml } from "./mailHtml";

/** Transforme un appel Office à rappel en promesse. */
function promesse<T>(appel: (rappel: (resultat: Office.AsyncResult<T>) => void) => void): Promise<T> {
  return new Promise((ok, ko) =>
    appel((r) => (r.status === Office.AsyncResultStatus.Succeeded ? ok(r.value) : ko(new Error(r.error?.message ?? "Outlook a refusé l'opération.")))),
  );
}

const message = () => Office.context.mailbox.item as Office.MessageCompose;

/** HTML du corps du mail. */
export const lireCorps = () => promesse<string>((r) => message().body.getAsync(Office.CoercionType.Html, r));

/** Remplace le corps du mail par ce HTML. */
export const ecrireCorps = (html: string) =>
  promesse<void>((r) => message().body.setAsync(html, { coercionType: Office.CoercionType.Html }, r));

/** HTML du corps et texte rédigé (sans l'historique d'une réponse). */
export async function lireMail(): Promise<{ html: string; texte: string }> {
  const html = await lireCorps();
  return { html, texte: extraireTexte(lireHtml(html)).texte };
}

/** Texte sélectionné dans le mail (vide s'il n'y a pas de sélection). */
export async function lireSelectionMail(): Promise<string> {
  const donnees = await promesse<{ data?: string } | string>((r) =>
    message().getSelectedDataAsync(Office.CoercionType.Text, r as (resultat: Office.AsyncResult<unknown>) => void),
  );
  const texte = typeof donnees === "string" ? donnees : (donnees?.data ?? "");
  return texte.replace(/\r\n?/g, "\n");
}

/** Remplace la sélection du mail par ce texte. */
export const remplacerSelectionMail = (texte: string) =>
  promesse<void>((r) => message().setSelectedDataAsync(texte, { coercionType: Office.CoercionType.Text }, r));
