/**
 * Panneau Outlook (mail en cours de rédaction) : correction du mail, relecture
 * IA et reformulation de la sélection. Outlook ne permet pas de souligner dans
 * le texte : tout passe par le panneau.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { RewritePanel } from "../components/RewritePanel";
import { SuggestionsPanel } from "../components/SuggestionsPanel";
import type { ConfigApp, ErreurTexte, ModeReformulation, ResultatAnalyse } from "../types";
import { MonDictionnaire } from "./MonDictionnaire";
import { Onglets } from "./Onglets";
import { lireSelectionMail, remplacerSelectionMail } from "./outlook";
import { useMailOutlook, type AppelVerification } from "./useMailOutlook";

const bouton =
  "rounded-md border border-slate-400 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:opacity-60";
const boutonPrincipal =
  "rounded-md bg-blue-800 px-4 py-2 font-medium text-white hover:bg-blue-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 disabled:opacity-60";

/** Intervalle de relecture de la sélection (Outlook ne signale pas ses changements). */
const SUIVI_SELECTION_MS = 1500;

export function PanneauOutlook({ config, tokenRefuse }: { config: ConfigApp; tokenRefuse: () => void }) {
  return (
    <Onglets
      onglets={[
        { id: "correction", libelle: "Correction", contenu: <CorrectionMail config={config} tokenRefuse={tokenRefuse} /> },
        { id: "ia", libelle: "IA", contenu: <IaMail config={config} tokenRefuse={tokenRefuse} /> },
      ]}
    />
  );
}

/** Liste de suggestions avec le passage du focus à la suivante après une action. */
function Suggestions({ mail, avecDictionnaire }: { mail: ReturnType<typeof useMailOutlook>; avecDictionnaire: boolean }) {
  const [demandeFocus, setDemandeFocus] = useState<{ id: string | null; n: number } | null>(null);
  const erreurs = mail.erreurs ?? [];
  const focusSuivant = (id: string) => {
    const i = erreurs.findIndex((e) => e.id === id);
    const suivante = erreurs[i + 1] ?? erreurs[i - 1];
    setDemandeFocus((d) => ({ id: suivante?.id ?? null, n: (d?.n ?? 0) + 1 }));
  };
  const apres = (action: (e: ErreurTexte) => void) => (e: ErreurTexte) => {
    focusSuivant(e.id);
    action(e);
  };
  return (
    <SuggestionsPanel
      texte={mail.texte}
      erreurs={erreurs}
      activeId={mail.activeId}
      demandeFocus={demandeFocus}
      analyseFaite={mail.erreurs !== null && !mail.enCours}
      onActiver={mail.setActiveId}
      onAccepter={(e, r) => apres(() => void mail.accepter(e, r))(e)}
      onIgnorer={apres(mail.ignorer)}
      onAjouterDictionnaire={avecDictionnaire ? (e, mot) => apres(() => mail.ajouterAuDictionnaire(e, mot))(e) : undefined}
    />
  );
}

function CorrectionMail({ config, tokenRefuse }: { config: ConfigApp; tokenRefuse: () => void }) {
  const appel = useCallback<AppelVerification>((texte) => api.check(texte, "fr"), []);
  const mail = useMailOutlook(appel, config.maxTextLength, tokenRefuse);
  const { verifier } = mail;

  // Vérification à l'ouverture du panneau.
  useEffect(() => {
    void verifier();
  }, [verifier]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-slate-700" role="status">
          {mail.enCours ? "Vérification du mail…" : mail.erreurs ? "Mail vérifié" : ""}
        </p>
        <button type="button" className={bouton} onClick={() => void verifier()} disabled={mail.enCours}>
          Revérifier
        </button>
      </div>
      <p className="text-xs text-slate-600">
        Outlook ne signale pas les modifications du mail : cliquez sur « Revérifier » après l'avoir modifié. L'historique
        d'une réponse n'est pas vérifié.
      </p>
      {mail.info && (
        <p role="alert" className="rounded-md bg-amber-50 p-3 text-amber-900">
          {mail.info}
        </p>
      )}
      <Suggestions mail={mail} avecDictionnaire />
      <MonDictionnaire mots={mail.dictionnaire} onRetirer={mail.retirerDuDictionnaire} />
    </div>
  );
}

function IaMail({ config, tokenRefuse }: { config: ConfigApp; tokenRefuse: () => void }) {
  const appel = useCallback<AppelVerification>((texte) => api.analyze(texte, "fr"), []);
  const mail = useMailOutlook(appel, config.maxTextLength, tokenRefuse);
  const [resume, setResume] = useState<string | null>(null);
  const disponible = config.llm.status === "ok" || config.llm.status === "unavailable";

  // Reformulation : la sélection est relue régulièrement et quand le panneau reprend le focus.
  const [selection, setSelection] = useState("");
  const texteReformule = useRef<string | null>(null);
  const [infoReformulation, setInfoReformulation] = useState<string | null>(null);
  useEffect(() => {
    const lire = () => void lireSelectionMail().then(setSelection, () => undefined);
    lire();
    const minuterie = setInterval(lire, SUIVI_SELECTION_MS);
    window.addEventListener("focus", lire);
    return () => {
      clearInterval(minuterie);
      window.removeEventListener("focus", lire);
    };
  }, []);

  if (!disponible) {
    return <p className="rounded-md bg-slate-100 p-3 text-slate-800">L'IA n'est pas activée sur ce serveur Correcty.</p>;
  }

  async function relire() {
    setResume(null);
    const resultat = (await mail.verifier()) as ResultatAnalyse | null;
    if (!resultat?.llm) return;
    const n = resultat.errors.length;
    const ia = resultat.errors.filter((e) => e.source === "llm").length;
    setResume(
      resultat.llm.status !== "ok"
        ? (resultat.llm.message ?? "IA indisponible : seule la correction orthographique est affichée.")
        : `Mail relu : ${n} suggestion${n > 1 ? "s" : ""}, dont ${ia} de l'IA.`,
    );
  }

  async function reformuler(texte: string, mode: ModeReformulation, signal: AbortSignal) {
    setInfoReformulation(null);
    const actuel = await lireSelectionMail().catch(() => texte);
    texteReformule.current = actuel;
    return api.rewrite(actuel, mode, signal);
  }

  async function remplacerSelection(nouveau: string) {
    const actuel = await lireSelectionMail().catch(() => "");
    if (texteReformule.current === null || actuel.trim() !== texteReformule.current.trim()) {
      setInfoReformulation("La sélection a changé : sélectionnez de nouveau le passage reformulé.");
      return;
    }
    await remplacerSelectionMail(nouveau).then(
      () => setInfoReformulation("Texte remplacé dans le mail."),
      () => setInfoReformulation("Outlook n'a pas permis de remplacer la sélection."),
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="titre-relecture-mail">
        <h2 id="titre-relecture-mail" className="mb-1 font-semibold">
          Relecture IA
        </h2>
        <p className="mb-2 text-slate-700">Fautes d'accord difficiles et suggestions de style sur le mail (sans l'historique).</p>
        <button type="button" className={boutonPrincipal} onClick={() => void relire()} disabled={mail.enCours}>
          {mail.enCours ? "Relecture en cours…" : "Relire le mail"}
        </button>
        <p aria-live="polite" className="mt-2 text-slate-800">
          {mail.info ?? resume}
        </p>
        {mail.erreurs && (
          <div className="mt-2">
            <Suggestions mail={mail} avecDictionnaire={false} />
          </div>
        )}
      </section>

      <div>
        <RewritePanel
          texte={selection}
          modes={config.modes}
          disponible
          onRemplacer={(nouveau) => void remplacerSelection(nouveau)}
          onErreurAuth={tokenRefuse}
          onEchecLlm={() => undefined}
          appelReformulation={reformuler}
          libelleRemplacer="Remplacer la sélection"
        />
        <p aria-live="polite" className="mt-2 text-slate-700">
          {selection.trim() === ""
            ? "Sélectionnez dans le mail le texte à reformuler."
            : `Sélection : ${selection.length.toLocaleString("fr-FR")} caractères. La mise en forme à l'intérieur du passage n'est pas conservée.`}
        </p>
        {infoReformulation && (
          <p role="status" className="mt-2 rounded-md bg-slate-100 p-2 text-slate-800">
            {infoReformulation}
          </p>
        )}
      </div>
    </div>
  );
}
