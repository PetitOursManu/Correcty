/**
 * POST /api/check : vérification orthographique et grammaticale via LanguageTool.
 */
import { Router } from "express";
import type { Config } from "../config.js";
import type { LanguageToolClient } from "../services/languagetool.js";
import { schemaCheck } from "./schemas.js";

export function checkRouter(config: Config, lt: LanguageToolClient): Router {
  const router = Router();
  const schema = schemaCheck(config.MAX_TEXT_LENGTH);

  router.post("/check", async (req, res) => {
    const { text, language } = schema.parse(req.body);
    res.locals.textLength = text.length;
    const resultat = await lt.check(text, language);
    res.json(resultat);
  });

  return router;
}
