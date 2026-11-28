/**
 * Panneau du complément Office (Word, Outlook).
 *
 * Connexion au serveur (token), puis, dans Word, deux onglets : correction du
 * document (soulignement et liste des fautes) et IA (relecture, reformulation).
 * Outlook s'y ajoute ensuite, en réutilisant les mêmes composants.
 */
import { useEffect, useState } from "react";
import { api, ApiError, token } from "../api";
import { Logo } from "../components/Logo";
import { TokenGate } from "../components/TokenGate";
import type { ConfigApp } from "../types";
import { CorrectionWord } from "./CorrectionWord";
import { IaWord } from "./IaWord";
import { demarrerOffice, type InfoOffice } from "./office";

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

  const deconnecter = (raison?: string) => {
    token.effacer();
    setConfig(null);
    setMessage(raison);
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
          {office.hote === "word" && (
            <OngletsWord config={config} tokenRefuse={() => deconnecter("Token refusé par le serveur : saisissez-le à nouveau.")} />
          )}
          {office.hote === "outlook" && (
            <p className="text-slate-700">Outlook est détecté. La correction des mails arrive dans une prochaine étape.</p>
          )}
          {office.hote === "aucun" && (
            <p className="rounded-md bg-amber-50 p-3 text-amber-900">
              Ce panneau s'utilise dans Word ou Outlook, après installation du complément Correcty.
            </p>
          )}
          <div className="mt-auto space-y-3 border-t border-slate-200 pt-3">
            <EtatServeur config={config} />
            <button type="button" className={bouton} onClick={() => deconnecter()}>
              Se déconnecter
            </button>
          </div>
        </main>
      )}
    </div>
  );
}

/**
 * Onglets « Correction » et « IA ». Les deux restent montés : la correction
 * continue de suivre la frappe pendant qu'on utilise l'IA.
 */
function OngletsWord({ config, tokenRefuse }: { config: ConfigApp; tokenRefuse: () => void }) {
  const [onglet, setOnglet] = useState<"correction" | "ia">("correction");
  const onglets = [
    { id: "correction", libelle: "Correction" },
    { id: "ia", libelle: "IA" },
  ] as const;
  return (
    <div>
      <div role="tablist" aria-label="Fonctions de Correcty" className="mb-3 flex border-b border-slate-200">
        {onglets.map((o) => (
          <button
            key={o.id}
            type="button"
            role="tab"
            id={`onglet-${o.id}`}
            aria-selected={onglet === o.id}
            aria-controls={`panneau-${o.id}`}
            onClick={() => setOnglet(o.id)}
            className={`-mb-px border-b-2 px-4 py-2 font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 ${
              onglet === o.id ? "border-blue-800 text-blue-900" : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            {o.libelle}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="panneau-correction" aria-labelledby="onglet-correction" hidden={onglet !== "correction"}>
        <CorrectionWord maxTextLength={config.maxTextLength} tokenRefuse={tokenRefuse} />
      </div>
      <div role="tabpanel" id="panneau-ia" aria-labelledby="onglet-ia" hidden={onglet !== "ia"}>
        <IaWord config={config} tokenRefuse={tokenRefuse} />
      </div>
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
  // Replié quand tout va bien ; ouvert d'office si LanguageTool ne répond pas.
  return (
    <details open={correction === false} className="text-slate-700">
      <summary className="cursor-pointer font-medium">
        Serveur : {correction === false ? "correction indisponible" : "✓ connecté"}
      </summary>
      <ul className="mt-1 space-y-0.5">
        <li>✓ Connecté à Correcty</li>
        <li>
          Correction :{" "}
          {correction === null ? "vérification…" : correction ? "disponible" : "indisponible pour le moment (LanguageTool ne répond pas)"}
        </li>
        <li>IA : {ia}</li>
      </ul>
    </details>
  );
}
