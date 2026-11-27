/**
 * Page unique de Correcty.
 *
 * Fonctionnement :
 *  - à chaque pause de frappe (700 ms), relecture orthographique et grammaticale
 *    rapide (/api/check, sans LLM : gratuit et instantané) ;
 *  - « Relecture IA » ajoute les fautes d'accord difficiles et les suggestions de style du LLM (/api/analyze), à la demande
 *    car c'est plus lent et payant ;
 *  - toute modification du texte recale immédiatement les offsets des erreurs
 *    (lib/offsets), puis la relecture automatique les recalcule.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, token } from "./api";
import { AboutDialog } from "./components/AboutDialog";
import { Editor } from "./components/Editor";
import { Logo } from "./components/Logo";
import { RewritePanel } from "./components/RewritePanel";
import { SuggestionsPanel } from "./components/SuggestionsPanel";
import { TokenGate } from "./components/TokenGate";
import { CATEGORIES, formatNombre } from "./lib/categories";
import { ajusterErreurs, cleIgnore, fusionner, remplacer, zoneRemplacement, type ZoneModifiee } from "./lib/offsets";
import type { ConfigApp, ErreurTexte } from "./types";

const DELAI_RELECTURE_MS = 700;

const boutonSecondaire =
  "rounded-md border border-slate-400 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60";

export default function App() {
  const [config, setConfig] = useState<ConfigApp | null>(null);
  const [messageConnexion, setMessageConnexion] = useState<string | undefined>();
  const [verificationInitiale, setVerificationInitiale] = useState(() => token.lire() !== null);

  // Reprise de session : le token en sessionStorage est revérifié au chargement.
  useEffect(() => {
    if (!verificationInitiale) return;
    api
      .config()
      .then(setConfig)
      .catch(() => token.effacer())
      .finally(() => setVerificationInitiale(false));
  }, [verificationInitiale]);

  const deconnecter = useCallback((message?: string) => {
    token.effacer();
    setMessageConnexion(message);
    setConfig(null);
  }, []);

  if (verificationInitiale) {
    return <p className="p-8 text-slate-700">Chargement…</p>;
  }
  if (!config) {
    return <TokenGate onValide={setConfig} message={messageConnexion} />;
  }
  return <Correcteur config={config} setConfig={setConfig} deconnecter={deconnecter} />;
}

function Correcteur({
  config,
  setConfig,
  deconnecter,
}: {
  config: ConfigApp;
  setConfig: (c: ConfigApp) => void;
  deconnecter: (message?: string) => void;
}) {
  const [texte, setTexte] = useState("");
  const [erreurs, setErreurs] = useState<ErreurTexte[]>([]);
  const [ignorees, setIgnorees] = useState<Set<string>>(() => new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [demandeFocus, setDemandeFocus] = useState<{ id: string | null; n: number } | null>(null);
  const [langue, setLangue] = useState("fr");
  const [verification, setVerification] = useState(false);
  const [analyseFaite, setAnalyseFaite] = useState(false);
  const [analyseStyle, setAnalyseStyle] = useState(false);
  const [infoLlm, setInfoLlm] = useState<string | null>(null);
  const [erreurGlobale, setErreurGlobale] = useState<string | null>(null);
  const [copie, setCopie] = useState(false);

  const texteRef = useRef(texte);
  const zone = useRef<HTMLTextAreaElement>(null);
  const apropos = useRef<HTMLDialogElement>(null);
  const controleurVerif = useRef<AbortController | null>(null);

  const sessionExpiree = useCallback(
    () => deconnecter("Session expirée ou token modifié : saisissez à nouveau votre token."),
    [deconnecter],
  );

  const rafraichirConfig = useCallback(() => {
    api.config().then(setConfig).catch(() => undefined);
  }, [setConfig]);

  /**
   * Toute modification du texte passe par ici : les offsets sont recalés aussitôt.
   * `zone` : zone exacte quand elle est connue (correction acceptée), sinon déduite.
   */
  const changerTexte = useCallback((nouveau: string, zone?: ZoneModifiee) => {
    const ancien = texteRef.current;
    texteRef.current = nouveau;
    setErreurs((prev) => ajusterErreurs(prev, ancien, nouveau, zone));
    setTexte(nouveau);
    setInfoLlm(null); // le compte rendu de la dernière analyse n'est plus à jour
  }, []);

  // Relecture automatique après une pause de frappe.
  useEffect(() => {
    if (texte.trim() === "") {
      setErreurs([]);
      setAnalyseFaite(false);
      return;
    }
    const minuteur = setTimeout(async () => {
      controleurVerif.current?.abort();
      const c = new AbortController();
      controleurVerif.current = c;
      const texteEnvoye = texte;
      setVerification(true);
      try {
        const r = await api.check(texteEnvoye, langue, c.signal);
        // Le texte a pu changer pendant la requête : on recale sur le texte actuel.
        const lt = ajusterErreurs(r.errors, texteEnvoye, texteRef.current);
        setErreurs((prev) => fusionner(lt, prev.filter((e) => e.source === "llm")));
        setAnalyseFaite(true);
        setErreurGlobale(null);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        if (err instanceof ApiError && err.status === 401) return sessionExpiree();
        setErreurGlobale(err instanceof ApiError ? err.message : "La vérification a échoué.");
      } finally {
        if (controleurVerif.current === c) setVerification(false);
      }
    }, DELAI_RELECTURE_MS);
    return () => clearTimeout(minuteur);
  }, [texte, langue, sessionExpiree]);

  const visibles = erreurs.filter((e) => !ignorees.has(cleIgnore(e, texte)));

  async function analyserStyle() {
    controleurVerif.current?.abort();
    const texteEnvoye = texte;
    setAnalyseStyle(true);
    setInfoLlm(null);
    try {
      const r = await api.analyze(texteEnvoye, langue);
      setErreurs(ajusterErreurs(r.errors, texteEnvoye, texteRef.current));
      setAnalyseFaite(true);
      setErreurGlobale(null);
      if (r.llm.status !== "ok") {
        setInfoLlm(r.llm.message ?? "Suggestions de style indisponibles.");
        rafraichirConfig();
      } else {
        const ia = r.errors.filter((e) => e.source === "llm");
        const accords = ia.filter((e) => e.category === "grammaire").length;
        const style = ia.length - accords;
        const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
        const parties = [
          accords > 0 ? `${pluriel(accords, "faute")} d'accord` : "",
          style > 0 ? `${pluriel(style, "suggestion")} de style` : "",
        ].filter(Boolean);
        setInfoLlm(
          parties.length === 0
            ? "Relecture IA terminée : rien de plus à signaler."
            : `Relecture IA : ${parties.join(" et ")} en plus.`,
        );
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return sessionExpiree();
      setErreurGlobale(err instanceof ApiError ? err.message : "L'analyse a échoué.");
    } finally {
      setAnalyseStyle(false);
    }
  }

  /** Carte qui recevra le focus après traitement de la suggestion courante. */
  function suivante(e: ErreurTexte): string | null {
    const i = visibles.findIndex((x) => x.id === e.id);
    return visibles[i + 1]?.id ?? visibles[i - 1]?.id ?? null;
  }

  function accepter(e: ErreurTexte, remplacement: string) {
    const cible = suivante(e);
    // L'erreur acceptée est retirée explicitement (utile pour une erreur de longueur nulle).
    setErreurs((prev) => prev.filter((x) => x.id !== e.id));
    changerTexte(remplacer(texteRef.current, e, remplacement), zoneRemplacement(e, remplacement));
    setActiveId(null);
    setDemandeFocus((d) => ({ id: cible, n: (d?.n ?? 0) + 1 }));
  }

  function ignorer(e: ErreurTexte) {
    const cible = suivante(e);
    setIgnorees((prev) => new Set(prev).add(cleIgnore(e, texte)));
    setActiveId(null);
    setDemandeFocus((d) => ({ id: cible, n: (d?.n ?? 0) + 1 }));
  }

  function curseur(position: number) {
    const e = visibles.find((x) => position >= x.offset && position <= x.offset + x.length);
    setActiveId(e?.id ?? null);
  }

  async function copier() {
    try {
      await navigator.clipboard.writeText(texte);
      setCopie(true);
      setTimeout(() => setCopie(false), 2000);
    } catch {
      setErreurGlobale("Copie impossible : votre navigateur l'a refusée.");
    }
  }

  function effacer() {
    if (texte && !window.confirm("Effacer tout le texte ?")) return;
    changerTexte("");
    setIgnorees(new Set());
    setInfoLlm(null);
    zone.current?.focus();
  }

  const llm = config.llm;
  const llmDisponible = llm.status === "ok" || llm.status === "unavailable";
  const max = config.maxTextLength;
  /** Nombre de soulignements ajoutés par l'IA, par catégorie (pour la légende). */
  const nbIa = (c: string) => visibles.filter((e) => e.source === "llm" && e.category === c).length;

  return (
    <>
      <a
        href="#zone-texte"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:ring-2 focus:ring-blue-700"
      >
        Aller à la zone de texte
      </a>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <Logo taille={32} />
            <h1 className="text-xl font-semibold">Correcty</h1>
          </div>
          <nav aria-label="Menu" className="flex items-center gap-2">
            <button type="button" className={boutonSecondaire} onClick={() => apropos.current?.showModal()}>
              À propos / Licences
            </button>
            <button type="button" className={boutonSecondaire} onClick={() => deconnecter()}>
              Se déconnecter
            </button>
          </nav>
        </div>
      </header>

      {(!llmDisponible || llm.status === "unavailable") && (
        <div role="status" className="border-b border-amber-300 bg-amber-50">
          <p className="mx-auto max-w-7xl px-4 py-2 text-amber-950">
            <strong>Mode correction seule.</strong>{" "}
            {llmDisponible
              ? "Le service de reformulation ne répond pas en ce moment ; la correction orthographique et grammaticale fonctionne normalement."
              : "La reformulation et les suggestions de style ne sont pas activées sur ce serveur ; la correction orthographique et grammaticale fonctionne normalement."}
          </p>
        </div>
      )}

      <main className="mx-auto grid max-w-7xl items-start gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-1">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <label htmlFor="zone-texte" className="text-lg font-semibold">
              Votre texte
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="langue" className="sr-only">
                Langue du texte
              </label>
              <select
                id="langue"
                value={langue}
                onChange={(e) => setLangue(e.target.value)}
                className="rounded-md border border-slate-400 bg-white px-2 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
              >
                <option value="fr">Français</option>
                <option value="auto">Détection automatique</option>
              </select>
              <button
                type="button"
                className={boutonSecondaire}
                onClick={analyserStyle}
                disabled={!llmDisponible || analyseStyle || texte.trim() === ""}
                aria-describedby="aide-style"
              >
                {analyseStyle ? "Relecture IA en cours…" : "Relecture IA"}
              </button>
              <button type="button" className={boutonSecondaire} onClick={copier} disabled={texte === ""}>
                {copie ? "Copié ✓" : "Copier"}
              </button>
              <button type="button" className={boutonSecondaire} onClick={effacer} disabled={texte === ""}>
                Effacer
              </button>
            </div>
          </div>

          <Editor
            ref={zone}
            texte={texte}
            erreurs={visibles}
            activeId={activeId}
            maxLength={max}
            onChange={changerTexte}
            onCurseur={curseur}
            describedBy="compteur aide-texte"
          />

          <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
            <div className="text-slate-700">
              <p id="aide-texte">Cliquez sur un mot souligné pour afficher l'explication.</p>
              <p id="aide-style">
                {llmDisponible
                  ? "« Relecture IA » ajoute les fautes d'accord difficiles (sujet éloigné, relatives…) et des suggestions de style : répétitions, phrases longues, ton. Comptez 10 à 20 secondes."
                  : "Les suggestions de style par l'IA sont indisponibles sur ce serveur."}
              </p>
            </div>
            <p id="compteur" className={texte.length >= max ? "font-semibold text-red-800" : "text-slate-700"}>
              {formatNombre(texte.length)} / {formatNombre(max)} caractères
              {texte.length >= max && " (limite atteinte)"}
            </p>
          </div>

          <div aria-live="polite" className="space-y-2 text-sm">
            {verification && <p className="text-slate-700">Vérification…</p>}
            {infoLlm && <p className="text-slate-800">{infoLlm}</p>}
            {erreurGlobale && (
              <p role="alert" className="rounded-md bg-red-50 p-3 font-medium text-red-900">
                {erreurGlobale}
              </p>
            )}
          </div>

          <ul aria-label="Légende des soulignements" className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700">
            {(["orthographe", "grammaire", "ponctuation", "style"] as const).map((c) => (
              <li key={c} className="flex items-center gap-1.5">
                <span className={`marque marque-${c} text-slate-700`} style={{ color: "inherit" }}>
                  {CATEGORIES[c].libelle}
                </span>
                {c === "ponctuation" && <span>/ typographie</span>}
                {nbIa(c) > 0 && <span>({nbIa(c)} par l'IA)</span>}
              </li>
            ))}
          </ul>

        </div>

        {/* Ordre du DOM : texte, suggestions, reformulation (ordre logique sur mobile et au clavier). */}
        <aside className="lg:sticky lg:top-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
          <SuggestionsPanel
            texte={texte}
            erreurs={visibles}
            activeId={activeId}
            demandeFocus={demandeFocus}
            analyseFaite={analyseFaite}
            onActiver={setActiveId}
            onAccepter={accepter}
            onIgnorer={ignorer}
          />
        </aside>

        <div className="min-w-0 lg:col-start-1 lg:row-start-2">
          <RewritePanel
            texte={texte}
            modes={config.modes}
            disponible={llmDisponible}
            onRemplacer={(nouveau) => {
              changerTexte(nouveau);
              zone.current?.focus();
            }}
            onErreurAuth={sessionExpiree}
            onEchecLlm={rafraichirConfig}
          />
        </div>
      </main>

      <AboutDialog ref={apropos} llm={llm} />
    </>
  );
}
