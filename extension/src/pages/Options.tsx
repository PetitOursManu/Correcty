/**
 * Page d'options : serveur, token, langue, correction en direct et sites en pause.
 * Les valeurs imposées par l'administrateur (GPO) sont affichées en lecture seule.
 */
import { useEffect, useState, type FormEvent } from "react";
import { Logo } from "../../../web/src/components/Logo";
import type { ConfigApp } from "../../../web/src/types";
import { api } from "../commun/api";
import { lireReglages, normaliserServeur, URL_CONFIDENTIALITE, type CleGereable, type Reglages } from "../commun/reglages";
import { AccesSites } from "./AccesSites";
import { Dictionnaire } from "./Dictionnaire";

const champ =
  "w-full rounded-md border border-slate-400 bg-white px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:bg-slate-100 disabled:text-slate-600";
const bouton =
  "rounded-md px-4 py-2 font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 disabled:opacity-60";

export function Options() {
  const [reglages, setReglages] = useState<Reglages | null>(null);
  const [geres, setGeres] = useState<CleGereable[]>([]);
  const [message, setMessage] = useState<{ type: "ok" | "erreur"; texte: string } | null>(null);
  const [test, setTest] = useState<string | null>(null);

  useEffect(() => {
    void lireReglages(true).then(({ reglages, geres }) => {
      setReglages(reglages);
      setGeres(geres);
    });
  }, []);

  if (!reglages) return <p className="p-6">Chargement…</p>;
  const gere = (cle: CleGereable) => geres.includes(cle);
  const modifier = <K extends keyof Reglages>(cle: K, valeur: Reglages[K]) => setReglages({ ...reglages, [cle]: valeur });

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    if (!reglages) return;
    const serveur = normaliserServeur(reglages.serveur);
    if (!serveur) {
      setMessage({ type: "erreur", texte: "Saisissez l'adresse de votre serveur Correcty (ex. https://correcty.example.org)." });
      return;
    }
    const aEnregistrer: Partial<Reglages> = { actif: reglages.actif, sitesEnPause: reglages.sitesEnPause };
    if (!gere("serveur")) aEnregistrer.serveur = serveur;
    if (!gere("token")) aEnregistrer.token = reglages.token.trim();
    if (!gere("langue")) aEnregistrer.langue = reglages.langue;
    await chrome.storage.local.set(aEnregistrer);
    setMessage({ type: "ok", texte: "Réglages enregistrés." });
  }

  async function tester() {
    setTest("Test en cours…");
    const r = await api<ConfigApp>("/config");
    setTest(
      r.ok
        ? `Connexion réussie. IA : ${r.donnees.llm.status === "ok" ? `activée (${r.donnees.llm.model})` : "désactivée"}.`
        : `Échec : ${r.message}`,
    );
  }

  return (
    <main className="mx-auto max-w-xl p-6 text-slate-900">
      <div className="mb-6 flex items-center gap-3">
        <Logo />
        <h1 className="text-2xl font-semibold">Options de Correcty</h1>
      </div>

      <AccesSites />

      <form onSubmit={(e) => void enregistrer(e)} className="space-y-5">
        <div>
          <label htmlFor="serveur" className="mb-1 block font-medium">
            Adresse du serveur
          </label>
          <input
            id="serveur"
            type="url"
            placeholder="https://correcty.example.org"
            className={champ}
            value={reglages.serveur}
            disabled={gere("serveur")}
            onChange={(e) => modifier("serveur", e.target.value)}
          />
          {gere("serveur") && <p className="mt-1 text-sm text-slate-600">Défini par votre administrateur.</p>}
        </div>

        <div>
          <label htmlFor="token" className="mb-1 block font-medium">
            Token d'accès
          </label>
          <input
            id="token"
            type="password"
            autoComplete="off"
            className={champ}
            value={gere("token") ? "••••••••••••" : reglages.token}
            disabled={gere("token")}
            onChange={(e) => modifier("token", e.target.value)}
            aria-describedby="token-aide"
          />
          <p id="token-aide" className="mt-1 text-sm text-slate-600">
            {gere("token")
              ? "Défini par votre administrateur."
              : "Le même que celui du site Correcty. Il reste enregistré sur cet ordinateur."}
          </p>
        </div>

        <div>
          <label htmlFor="langue" className="mb-1 block font-medium">
            Langue des textes
          </label>
          <select
            id="langue"
            className={champ}
            value={reglages.langue}
            disabled={gere("langue")}
            onChange={(e) => modifier("langue", e.target.value as Reglages["langue"])}
          >
            <option value="fr">Français</option>
            <option value="auto">Détection automatique</option>
          </select>
        </div>

        <fieldset className="rounded-lg border border-slate-300 p-4">
          <legend className="px-1 font-medium">Correction en direct</legend>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="h-4 w-4 accent-blue-800"
              checked={reglages.actif}
              onChange={(e) => modifier("actif", e.target.checked)}
            />
            Corriger pendant la frappe sur tous les sites
          </label>
          <p className="mt-2 text-sm text-slate-700">
            Le texte des champs est envoyé à votre serveur Correcty (correction orthographique, sans IA). Les champs de
            mot de passe et les éditeurs de code ne sont jamais lus.
          </p>
          <h3 className="mt-4 mb-1 text-sm font-semibold">Sites en pause</h3>
          {reglages.sitesEnPause.length === 0 ? (
            <p className="text-sm text-slate-700">Aucun. Mettez un site en pause depuis le panneau Correcty.</p>
          ) : (
            <ul className="space-y-1">
              {reglages.sitesEnPause.map((s) => (
                <li key={s} className="flex items-center justify-between gap-2 text-sm">
                  <span>{s}</span>
                  <button
                    type="button"
                    className="text-blue-800 underline"
                    onClick={() => modifier("sitesEnPause", reglages.sitesEnPause.filter((x) => x !== s))}
                    aria-label={`Réactiver la correction sur ${s}`}
                  >
                    Réactiver
                  </button>
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        <div className="flex flex-wrap gap-2">
          <button type="submit" className={`${bouton} bg-blue-800 text-white hover:bg-blue-900`}>
            Enregistrer
          </button>
          <button
            type="button"
            className={`${bouton} border border-slate-400 bg-white hover:bg-slate-100`}
            onClick={() => void tester()}
          >
            Tester la connexion
          </button>
        </div>
        <div aria-live="polite" className="space-y-2 text-sm">
          {message && (
            <p
              className={message.type === "ok" ? "font-medium text-green-900" : "font-medium text-red-900"}
              role={message.type === "erreur" ? "alert" : undefined}
            >
              {message.texte}
            </p>
          )}
          {test && <p>{test}</p>}
        </div>
      </form>
      <Dictionnaire />
      <p className="mt-8 text-sm text-slate-700">
        <a className="text-blue-800 underline" href={URL_CONFIDENTIALITE} target="_blank" rel="noreferrer">
          Politique de confidentialité
        </a>
      </p>
    </main>
  );
}
