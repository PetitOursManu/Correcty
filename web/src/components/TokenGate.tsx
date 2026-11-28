/**
 * Écran de saisie du token d'accès. Le token est vérifié auprès du serveur
 * avant d'être conservé (sessionStorage).
 */
import { useState, type FormEvent } from "react";
import { api, ApiError, token } from "../api";
import type { ConfigApp } from "../types";
import { Logo } from "./Logo";

const AIDE_DEFAUT = "Il vous a été communiqué par l'administrateur. Il reste mémorisé jusqu'à la fermeture de l'onglet.";

export function TokenGate({
  onValide,
  message,
  aide = AIDE_DEFAUT,
  compact = false,
}: {
  onValide: (c: ConfigApp) => void;
  message?: string;
  /** Texte d'aide sous le champ (où le token est mémorisé). */
  aide?: string;
  /** Mise en page étroite (panneau latéral d'Office). */
  compact?: boolean;
}) {
  const [valeur, setValeur] = useState("");
  const [erreur, setErreur] = useState<string | null>(message ?? null);
  const [enCours, setEnCours] = useState(false);

  async function valider(e: FormEvent) {
    e.preventDefault();
    const jeton = valeur.trim();
    if (!jeton) {
      setErreur("Saisissez votre token d'accès.");
      return;
    }
    setEnCours(true);
    setErreur(null);
    try {
      const config = await api.config(jeton);
      token.ecrire(jeton);
      onValide(config);
    } catch (err) {
      setErreur(
        err instanceof ApiError && err.status === 401
          ? "Token invalide. Vérifiez-le et réessayez."
          : err instanceof ApiError
            ? err.message
            : "Une erreur inattendue est survenue.",
      );
    } finally {
      setEnCours(false);
    }
  }

  return (
    <main className={compact ? "p-4" : "flex min-h-screen items-center justify-center p-4"}>
      <div className={compact ? "w-full" : "w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 shadow-sm"}>
        {!compact && (
          <div className="mb-6 flex items-center gap-3">
            <Logo />
            <h1 className="text-2xl font-semibold">Correcty</h1>
          </div>
        )}
        <form onSubmit={valider} noValidate>
          <label htmlFor="token" className="mb-1 block font-medium">
            Token d'accès
          </label>
          <p id="token-aide" className="mb-3 text-sm text-slate-600">
            {aide}
          </p>
          <input
            id="token"
            type="password"
            autoComplete="off"
            autoFocus
            value={valeur}
            onChange={(e) => setValeur(e.target.value)}
            aria-describedby={erreur ? "token-aide token-erreur" : "token-aide"}
            aria-invalid={erreur ? true : undefined}
            className="w-full rounded-md border border-slate-400 px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
          />
          {erreur && (
            <p id="token-erreur" role="alert" className="mt-2 text-sm font-medium text-red-800">
              {erreur}
            </p>
          )}
          <button
            type="submit"
            disabled={enCours}
            className="mt-5 w-full rounded-md bg-blue-800 px-4 py-2 font-medium text-white hover:bg-blue-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {enCours ? "Vérification…" : "Accéder"}
          </button>
        </form>
      </div>
    </main>
  );
}
