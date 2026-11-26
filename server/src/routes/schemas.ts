/**
 * Schémas de validation des entrées (zod).
 */
import { z } from "zod";
import { MODES } from "../services/llm/prompts.js";

/** Code langue accepté : « auto » ou un code type fr, fr-FR, de-CH… */
const langue = z
  .string()
  .regex(/^(auto|[a-z]{2,3}(-[A-Za-z]{2,4})?)$/, "Code de langue invalide (ex. fr, fr-FR, auto).");

function champTexte(maxLength: number) {
  return z
    .string({ error: "Le champ « text » est obligatoire." })
    .min(1, "Le texte est vide.")
    .max(maxLength, `Le texte dépasse la limite de ${maxLength} caractères.`)
    .refine((t) => t.trim().length > 0, "Le texte est vide.");
}

export function schemaCheck(maxLength: number) {
  return z.object({
    text: champTexte(maxLength),
    language: langue.optional().default("fr"),
  });
}

export function schemaRewrite(maxLength: number) {
  return z.object({
    text: champTexte(maxLength),
    mode: z.enum(MODES, { error: `Mode invalide (valeurs possibles : ${MODES.join(", ")}).` }),
  });
}
