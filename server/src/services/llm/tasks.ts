/**
 * Tâches LLM de Correcty (reformulation, suggestions de style), indépendantes du fournisseur.
 */
import { z } from "zod";
import { localiserExtrait, type Plage } from "../../lib/locate.js";
import { idErreur } from "../../lib/normalize.js";
import type { ErreurTexte } from "../../lib/types.js";
import type { ServiceLlm } from "./index.js";
import {
  messageTexte,
  promptStyle,
  promptReformulation,
  TYPES_SUGGESTION,
  type ModeReformulation,
  type TypeSuggestion,
} from "./prompts.js";
import { LlmError } from "./types.js";

// ---------------------------------------------------------------------------
// Reformulation
// ---------------------------------------------------------------------------

/**
 * Nettoie la réponse du modèle : certains modèles ajoutent malgré la consigne
 * un bloc de code, les balises <texte> ou des guillemets englobants.
 */
export function nettoyerReformulation(brut: string, original: string): string {
  let texte = brut.trim();
  const bloc = texte.match(/^```[a-zA-Z]*\n([\s\S]*?)\n```$/);
  if (bloc?.[1] !== undefined) texte = bloc[1].trim();
  texte = texte.replace(/^<texte>\s*/i, "").replace(/\s*<\/texte>$/i, "").trim();

  // Guillemets englobants ajoutés par le modèle (seulement si l'original n'en avait pas).
  const paires: [string, string][] = [
    ['"', '"'],
    ["«", "»"],
    ["“", "”"],
  ];
  for (const [ouvrant, fermant] of paires) {
    const debutOriginal = original.trim();
    if (
      texte.startsWith(ouvrant) &&
      texte.endsWith(fermant) &&
      texte.length > 2 &&
      !(debutOriginal.startsWith(ouvrant) && debutOriginal.endsWith(fermant))
    ) {
      texte = texte.slice(ouvrant.length, -fermant.length).trim();
    }
  }
  return texte;
}

/** Nombres présents dans un texte, normalisés (« 1 200,50 » → « 1200,50 »). */
export function extraireNombres(texte: string): string[] {
  const trouves = texte.match(/\d+(?:[   .,]\d+)*/g) ?? [];
  return trouves.map((n) => n.replace(/[   ]/g, ""));
}

/**
 * Garde-fou : vérifie que les chiffres de l'original figurent toujours dans la
 * reformulation (dates, montants, horaires…). Renvoie des avertissements lisibles.
 */
export function verifierNombres(original: string, reformule: string): string[] {
  const restants = new Set(extraireNombres(reformule));
  const manquants = [...new Set(extraireNombres(original))].filter((n) => !restants.has(n));
  if (manquants.length === 0) return [];
  const liste = manquants.slice(0, 5).join(", ");
  return [
    `Vérifiez les chiffres : ${manquants.length > 1 ? "ces valeurs n'apparaissent" : "cette valeur n'apparaît"} plus à l'identique dans la reformulation (${liste}${manquants.length > 5 ? "…" : ""}).`,
  ];
}

/**
 * Lignes qui ressemblent à un titre ou un intertitre : courtes, isolées par des
 * lignes vides, sans ponctuation finale, et suivies d'au moins une ligne de texte.
 * (Les hashtags, mentions et puces ne sont pas des titres.)
 */
export function extraireTitres(texte: string): string[] {
  const lignes = texte.split(/\r?\n/).map((l) => l.trim());
  const derniereNonVide = lignes.findLastIndex((l) => l !== "");
  return lignes.filter((l, i) => {
    if (l.length < 3 || l.length > 100) return false;
    if (/[.!?…:;,]$/.test(l) || /^[-*•#@]/.test(l)) return false;
    const isoleeAvant = i === 0 || lignes[i - 1] === "";
    const isoleeApres = lignes[i + 1] === "";
    return isoleeAvant && isoleeApres && i < derniereNonVide;
  });
}

/** Mots significatifs (4 lettres ou plus), en minuscules. */
const motsSignificatifs = (texte: string) =>
  (texte.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).map((m) => m.normalize("NFC"));

/**
 * Garde-fou : un titre de l'original dont la majorité des mots a disparu de la
 * reformulation a probablement été supprimé. (Un titre simplifié garde ses mots clés.)
 */
export function verifierTitres(original: string, reformule: string): string[] {
  const presents = new Set(motsSignificatifs(reformule));
  const perdus = extraireTitres(original).filter((titre) => {
    const mots = motsSignificatifs(titre);
    if (mots.length === 0) return false;
    return mots.filter((m) => presents.has(m)).length < mots.length / 2;
  });
  return perdus.map((t) => `Vérifiez le titre : « ${t} » semble avoir disparu de la reformulation.`);
}

export async function reformuler(
  llm: ServiceLlm,
  texte: string,
  mode: ModeReformulation,
  maxTokens: number,
  contexte?: string,
): Promise<{ rewritten: string; warnings: string[] }> {
  const brut = await llm.complete(
    { system: promptReformulation(mode, contexte), user: messageTexte(texte), maxTokens },
    `rewrite:${mode}`,
  );
  const rewritten = nettoyerReformulation(brut, texte);
  if (rewritten === "") throw new LlmError("invalid_response");
  return { rewritten, warnings: [...verifierNombres(texte, rewritten), ...verifierTitres(texte, rewritten)] };
}

// ---------------------------------------------------------------------------
// Suggestions de style
// ---------------------------------------------------------------------------

const schemaSuggestion = z.object({
  extrait: z.string(),
  contexte: z.string().nullish().catch(null),
  type: z.enum(TYPES_SUGGESTION).catch("autre"),
  message: z.string().catch(""),
  remplacement: z.string().nullish().catch(null),
});

const schemaReponseStyle = z.object({
  suggestions: z.array(z.unknown()).catch([]),
});

const LIBELLES: Record<TypeSuggestion, string> = {
  accord: "Accord",
  repetition: "Répétition",
  phrase_longue: "Phrase longue",
  ton: "Ton",
  clarte: "Clarté",
  autre: "Style",
};

/** Nombre maximal de suggestions retenues (le modèle peut en renvoyer plus que demandé). */
export const MAX_SUGGESTIONS = 15;

/** Extrait l'objet JSON de la réponse, même entouré de texte ou d'un bloc de code. */
export function extraireJson(brut: string): unknown {
  const debut = brut.indexOf("{");
  const fin = brut.lastIndexOf("}");
  if (debut === -1 || fin <= debut) throw new LlmError("invalid_response");
  try {
    return JSON.parse(brut.slice(debut, fin + 1));
  } catch {
    throw new LlmError("invalid_response");
  }
}

/**
 * Transforme la réponse JSON du modèle en erreurs normalisées (source "llm").
 * Les suggestions dont l'extrait est introuvable dans le texte sont écartées :
 * mieux vaut une suggestion de moins qu'un soulignement au mauvais endroit.
 */
export function convertirSuggestions(texte: string, json: unknown): ErreurTexte[] {
  const { suggestions } = schemaReponseStyle.parse(json);
  const prises: Plage[] = [];
  const erreurs: ErreurTexte[] = [];

  for (const brute of suggestions) {
    if (erreurs.length >= MAX_SUGGESTIONS) break;
    const analyse = schemaSuggestion.safeParse(brute);
    if (!analyse.success) continue;
    const { extrait, contexte, type, message, remplacement } = analyse.data;

    const plage = localiserExtrait(texte, extrait, prises, contexte ?? undefined);
    if (!plage) continue;
    prises.push(plage);

    const original = texte.slice(plage.offset, plage.offset + plage.length);
    const proposition = remplacement?.trim() ?? "";
    const ruleId = `LLM_${type.toUpperCase()}`;
    erreurs.push({
      id: idErreur("llm", ruleId, plage.offset, plage.length),
      offset: plage.offset,
      length: plage.length,
      message: message.trim() || (type === "accord" ? "Faute d'accord probable." : "Suggestion de style."),
      shortMessage: LIBELLES[type],
      // Les fautes d'accord sont de la grammaire (soulignement orange), le reste du style.
      category: type === "accord" ? "grammaire" : "style",
      categoryLabel: LIBELLES[type],
      ruleId,
      replacements: proposition && proposition !== original ? [proposition] : [],
      source: "llm",
    });
  }
  return erreurs;
}

export async function suggestionsStyle(
  llm: ServiceLlm,
  texte: string,
  maxTokens: number,
  contexte?: string,
): Promise<ErreurTexte[]> {
  const brut = await llm.complete({ system: promptStyle(contexte), user: messageTexte(texte), maxTokens }, "analyze");
  return convertirSuggestions(texte, extraireJson(brut));
}
