/**
 * Journalisation minimale au format JSON (une ligne par évènement).
 *
 * RÈGLE DE CONFIDENTIALITÉ : ne jamais passer de contenu de texte utilisateur
 * à ce logger. Seules des métadonnées (durée, longueur, statut, route) sont admises.
 */
type Niveau = "debug" | "info" | "warn" | "error";
type Meta = Record<string, string | number | boolean | null | undefined>;

function ecrire(niveau: Niveau, msg: string, meta: Meta = {}): void {
  const ligne = JSON.stringify({ time: new Date().toISOString(), level: niveau, msg, ...meta });
  if (niveau === "error" || niveau === "warn") console.error(ligne);
  else console.log(ligne);
}

export const logger = {
  debug: (msg: string, meta?: Meta) => ecrire("debug", msg, meta),
  info: (msg: string, meta?: Meta) => ecrire("info", msg, meta),
  warn: (msg: string, meta?: Meta) => ecrire("warn", msg, meta),
  error: (msg: string, meta?: Meta) => ecrire("error", msg, meta),
};
