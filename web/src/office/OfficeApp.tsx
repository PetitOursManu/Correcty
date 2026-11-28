/**
 * Panneau du complément Office (Word, Outlook).
 *
 * Étape 1 : connexion au serveur (token), état du serveur, accès au document.
 * La correction et l'IA s'y ajoutent ensuite, en réutilisant l'interface web.
 */
import { useEffect, useState } from "react";
import { api, ApiError, token } from "../api";
import { Logo } from "../components/Logo";
import { TokenGate } from "../components/TokenGate";
import type { ConfigApp } from "../types";
import { apercuDocumentWord, capacitesWord, demarrerOffice, type ApercuDocument, type InfoOffice } from "./office";

const AIDE_TOKEN =
  "Il vous a été communiqué par l'administrateur. Il reste mémorisé sur ce poste ; « Se déconnecter » l'efface.";

const bouton =
  "rounded-md border border-slate-400 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:opacity-60";

export function OfficeApp() {
  const [office, setOffice] = useState<InfoOffice | null>(null);
  const [config, setConfig] = useState<ConfigApp | null>(null);
  const [verification, setVerification] = useState(() => token.lire() !== null);
  const [message, setMessage] = useState<string | undefined>();

  useEffect(() => {
    demarrerOffice().then(setOffice, () => setOffice({ hote: "aucun", plateforme: null }));
  }, []);

  // Token déjà mémorisé : revérifié à chaque ouverture du panneau.
  useEffect(() => {
    if (!verification) return;
    api
      .config()
      .then(setConfig)
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) {
          token.effacer();
          setMessage("Token refusé par le serveur : saisissez-le à nouveau.");
        } else {
          setMessage(err instanceof ApiError ? err.message : "Serveur Correcty injoignable.");
        }
      })
      .finally(() => setVerification(false));
  }, [verification]);

  const deconnecter = () => {
    token.effacer();
    setConfig(null);
    setMessage(undefined);
  };

  return (
    <div className="flex min-h-screen flex-col text-sm">
      <header className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
        <Logo taille={28} />
        <h1 className="text-lg font-semibold">Correcty</h1>
      </header>

      {office === null || verification ? (
        <p className="p-4 text-slate-600" role="status">
          Chargement…
        </p>
      ) : !config ? (
        <TokenGate compact aide={AIDE_TOKEN} message={message} onValide={setConfig} />
      ) : (
        <main className="flex flex-1 flex-col gap-4 p-4">
          <EtatServeur config={config} />
          {office.hote === "word" && <EtatWord />}
          {office.hote === "outlook" && (
            <p className="text-slate-700">Outlook est détecté. La correction des mails arrive dans une prochaine étape.</p>
          )}
          {office.hote === "aucun" && (
            <p className="rounded-md bg-amber-50 p-3 text-amber-900">
              Ce panneau s'utilise dans Word ou Outlook, après installation du complément Correcty.
            </p>
          )}
          <div className="mt-auto">
            <button type="button" className={bouton} onClick={deconnecter}>
              Se déconnecter
            </button>
          </div>
        </main>
      )}
    </div>
  );
}

function EtatServeur({ config }: { config: ConfigApp }) {
  // État de LanguageTool : route publique /api/health (null = vérification en cours).
  const [correction, setCorrection] = useState<boolean | null>(null);
  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json() as Promise<{ languagetool?: { status?: string } }>)
      .then((etat) => setCorrection(etat.languagetool?.status === "ok"))
      .catch(() => setCorrection(false));
  }, []);
  const ia =
    config.llm.status === "ok"
      ? `disponible (${config.llm.model ?? "modèle configuré"})`
      : config.llm.status === "disabled"
        ? "désactivée sur ce serveur"
        : "indisponible pour le moment";
  return (
    <section aria-labelledby="titre-serveur">
      <h2 id="titre-serveur" className="mb-1 font-semibold">
        Serveur
      </h2>
      <ul className="space-y-0.5 text-slate-700">
        <li>✓ Connecté à Correcty</li>
        <li>
          Correction :{" "}
          {correction === null ? "vérification…" : correction ? "disponible" : "indisponible pour le moment (LanguageTool ne répond pas)"}
        </li>
        <li>IA : {ia}</li>
      </ul>
    </section>
  );
}

function EtatWord() {
  const [apercu, setApercu] = useState<ApercuDocument | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const { soulignement } = capacitesWord();

  const lire = async () => {
    setEnCours(true);
    setErreur(null);
    try {
      setApercu(await apercuDocumentWord());
    } catch {
      setErreur("Impossible de lire le document.");
    } finally {
      setEnCours(false);
    }
  };

  return (
    <section aria-labelledby="titre-word">
      <h2 id="titre-word" className="mb-1 font-semibold">
        Document Word
      </h2>
      <p className="mb-2 text-slate-700">
        Soulignement dans le texte :{" "}
        {soulignement ? "disponible" : "non disponible sur cette version de Word (abonnement Microsoft 365 requis)"}
      </p>
      <button type="button" className={bouton} onClick={lire} disabled={enCours}>
        {enCours ? "Lecture…" : "Lire le document"}
      </button>
      <p className="mt-2 text-slate-700" role="status">
        {apercu && `${apercu.paragraphes} paragraphe(s), ${apercu.caracteres.toLocaleString("fr-FR")} caractères.`}
        {erreur}
      </p>
    </section>
  );
}
