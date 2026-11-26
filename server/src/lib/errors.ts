/**
 * Erreurs applicatives avec code HTTP et message destiné à l'utilisateur (en français).
 */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** Le service de correction (LanguageTool) est injoignable ou a répondu en erreur. */
export class LanguageToolError extends HttpError {
  constructor(
    message = "Le service de correction est momentanément indisponible.",
    public readonly upstreamStatus?: number,
  ) {
    super(502, "languagetool_unavailable", message);
    this.name = "LanguageToolError";
  }
}
