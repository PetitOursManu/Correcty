/**
 * Authentification par token partagé : header « Authorization: Bearer <token> ».
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";

/**
 * Comparaison en temps constant. On compare les empreintes SHA-256 pour que les
 * deux tampons aient toujours la même longueur (timingSafeEqual l'exige) et
 * qu'aucune information sur la longueur du token ne fuite.
 */
function egaliteSure(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function requireToken(tokenAttendu: string): RequestHandler {
  return (req, res, next) => {
    const entete = req.get("authorization") ?? "";
    const [schema, token] = entete.split(" ", 2);
    if (schema?.toLowerCase() !== "bearer" || !token || !egaliteSure(token, tokenAttendu)) {
      res
        .status(401)
        .set("WWW-Authenticate", 'Bearer realm="correcty"')
        .json({ error: "unauthorized", message: "Token d'accès manquant ou invalide." });
      return;
    }
    next();
  };
}
