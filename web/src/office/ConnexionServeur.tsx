/**
 * Connexion du panneau autonome (GitHub Pages) : adresse du serveur Correcty
 * et token, vérifiés auprès du serveur avant d'être mémorisés sur le poste.
 */
import { useState, type FormEvent } from "react";
import { api, ApiError, configurerClient, token } from "../api";
import type { ConfigApp } from "../types";
import { normaliserAdresse, serveurMemorise } from "./autonome";

const champ =
  "w-full rounded-md border border-slate-400 px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700";

export function ConnexionServeur({ onValide, message }: { onValide: (c: ConfigApp) => void; message?: string }) {
  const [adresse, setAdresse] = useState(serveurMemorise.lire);
  const [jeton, setJeton] = useState("");
  const [erreur, setErreur] = useState<string | null>(message ?? null);
  const [enCours, setEnCours] = useState(false);

  async function valider(e: FormEvent) {
    e.preventDefault();
    const serveur = normaliserAdresse(adresse);
    if (!serveur) return setErreur("Saisissez l'adresse de votre serveur Correcty (ex. https://correcty.example.org).");
    if (!jeton.trim()) return setErreur("Saisissez votre token d'accès.");
    setEnCours(true);
    setErreur(null);
    configurerClient({ serveur });
    try {
      const config = await api.config(jeton.trim());
      serveurMemorise.ecrire(serveur);
      token.ecrire(jeton.trim());
      onValide(config);
    } catch (err) {
      setErreur(
        err instanceof ApiError && err.status === 401
          ? "Token refusé par ce serveur. Vérifiez-le et réessayez."
          : err instanceof ApiError && err.status === 0
            ? "Serveur injoignable depuis ce panneau : vérifiez l'adresse. Si elle est juste, le serveur n'autorise peut-être pas le panneau Office (réglage CORS_PANNEAU_OFFICE de Correcty)."
            : err instanceof ApiError
              ? err.message
              : "Une erreur inattendue est survenue.",
      );
    } finally {
      setEnCours(false);
    }
  }

  return (
    <form onSubmit={(e) => void valider(e)} noValidate className="space-y-4 p-4">
      <p className="text-slate-700">
        Correcty fonctionne avec votre propre serveur. Les informations ci-dessous vous ont été communiquées par son
        administrateur ; elles restent mémorisées sur ce poste.
      </p>
      <div>
        <label htmlFor="serveur" className="mb-1 block font-medium">
          Adresse du serveur Correcty
        </label>
        <input
          id="serveur"
          type="url"
          inputMode="url"
          autoComplete="url"
          placeholder="https://correcty.example.org"
          value={adresse}
          onChange={(e) => setAdresse(e.target.value)}
          className={champ}
        />
      </div>
      <div>
        <label htmlFor="token" className="mb-1 block font-medium">
          Token d'accès
        </label>
        <input
          id="token"
          type="password"
          autoComplete="off"
          value={jeton}
          onChange={(e) => setJeton(e.target.value)}
          aria-describedby={erreur ? "connexion-erreur" : undefined}
          aria-invalid={erreur ? true : undefined}
          className={champ}
        />
      </div>
      {erreur && (
        <p id="connexion-erreur" role="alert" className="text-sm font-medium text-red-800">
          {erreur}
        </p>
      )}
      <button
        type="submit"
        disabled={enCours}
        className="w-full rounded-md bg-blue-800 px-4 py-2 font-medium text-white hover:bg-blue-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 disabled:opacity-60"
      >
        {enCours ? "Vérification…" : "Se connecter"}
      </button>
    </form>
  );
}
