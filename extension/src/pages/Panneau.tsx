/**
 * Panneau latéral : relecture IA et reformulation du champ actif de la page.
 * La correction en direct (sans IA) se fait dans la page ; ici, tout appel à
 * l'IA résulte d'un clic explicite.
 */
import { useCallback, useEffect, useState } from "react";
import { Logo } from "../../../web/src/components/Logo";
import { RewritePanel } from "../../../web/src/components/RewritePanel";
import { SuggestionsPanel } from "../../../web/src/components/SuggestionsPanel";
import { ajouterMot, filtrerDictionnaire } from "../../../web/src/lib/dictionnaire";
import { ajusterErreurs, remplacer, zoneRemplacement } from "../../../web/src/lib/offsets";
import type { ConfigApp, ErreurTexte, ModeReformulation, ResultatAnalyse } from "../../../web/src/types";
import { api } from "../commun/api";
import type { InfoChamp } from "../commun/messages";
import { actifSur, lireReglages, type Reglages } from "../commun/reglages";
import { appelReformulation, appliquerDansChamp, lireChamp, ongletCible } from "./commun";
import { AccesSites } from "./AccesSites";

const MODES: ModeReformulation[] = ["corriger", "clair", "falc", "formel", "amical", "concis"];
const boutonSecondaire =
  "rounded-md border border-slate-400 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:opacity-60";

export function Panneau() {
  const [tabId, setTabId] = useState<number | undefined>();
  const [champ, setChamp] = useState<InfoChamp | null>(null);
  const [reglages, setReglages] = useState<Reglages | null>(null);
  const [config, setConfig] = useState<ConfigApp | null>(null);
  const [erreurServeur, setErreurServeur] = useState<string | null>(null);

  // Relecture IA
  const [texteAnalyse, setTexteAnalyse] = useState("");
  const [suggestions, setSuggestions] = useState<ErreurTexte[] | null>(null);
  const [analyseEnCours, setAnalyseEnCours] = useState(false);
  const [infoAnalyse, setInfoAnalyse] = useState<string | null>(null);
  const [demandeFocus, setDemandeFocus] = useState<{ id: string | null; n: number } | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  const actualiser = useCallback(async () => {
    const id = await ongletCible();
    setTabId(id);
    setChamp(id === undefined ? null : await lireChamp(id));
    setReglages((await lireReglages()).reglages);
  }, []);

  useEffect(() => {
    void actualiser();
    void api<ConfigApp>("/config").then((r) => {
      if (r.ok) setConfig(r.donnees);
      else setErreurServeur(r.message);
    });
    // Changement d'onglet : on suit la page affichée.
    const surActivation = () => {
      setSuggestions(null);
      void actualiser();
    };
    // Réglages modifiés : on repart de zéro, sauf pour un simple ajout au dictionnaire
    // (fait depuis ce panneau : la relecture en cours reste affichée).
    const surStockage = (changements: Record<string, unknown>) => {
      if (Object.keys(changements).every((cle) => cle === "dictionnaire")) return;
      surActivation();
    };
    chrome.tabs?.onActivated.addListener(surActivation);
    chrome.storage.onChanged.addListener(surStockage);
    return () => {
      chrome.tabs?.onActivated.removeListener(surActivation);
      chrome.storage.onChanged.removeListener(surStockage);
    };
  }, [actualiser]);

  const site = champ?.site;
  const enDirect = reglages && site ? actifSur(reglages, site) : false;

  async function basculerSite() {
    if (!reglages || !site) return;
    const enPause = reglages.sitesEnPause.includes(site);
    const sitesEnPause = enPause ? reglages.sitesEnPause.filter((s) => s !== site) : [...reglages.sitesEnPause, site];
    await chrome.storage.local.set({ sitesEnPause });
  }

  async function relectureIA() {
    if (tabId === undefined) return;
    const actuel = await lireChamp(tabId);
    setChamp(actuel);
    if (!actuel?.texte.trim()) return;
    setAnalyseEnCours(true);
    setInfoAnalyse(null);
    const r = await api<ResultatAnalyse>("/analyze", { text: actuel.texte });
    setAnalyseEnCours(false);
    if (!r.ok) {
      setInfoAnalyse(r.message);
      return;
    }
    setTexteAnalyse(actuel.texte);
    const { reglages: actuels } = await lireReglages();
    setSuggestions(filtrerDictionnaire(r.donnees.errors, actuel.texte, new Set(actuels.dictionnaire)));
    const ia = r.donnees.errors.filter((e) => e.source === "llm").length;
    setInfoAnalyse(
      r.donnees.llm.status !== "ok"
        ? (r.donnees.llm.message ?? "IA indisponible : seule la correction orthographique est affichée.")
        : `${r.donnees.errors.length} suggestion${r.donnees.errors.length > 1 ? "s" : ""}, dont ${ia} de l'IA.`,
    );
  }

  async function accepter(e: ErreurTexte, remplacement: string) {
    if (tabId === undefined || !suggestions) return;
    const index = suggestions.findIndex((x) => x.id === e.id);
    const suivante = suggestions[index + 1]?.id ?? suggestions[index - 1]?.id ?? null;
    const r = await appliquerDansChamp(tabId, {
      type: "appliquer",
      offset: e.offset,
      length: e.length,
      remplacement,
      texteAttendu: texteAnalyse,
    });
    if (!r?.ok) {
      setInfoAnalyse(r?.raison ?? "Impossible de modifier le champ : cliquez dans le champ puis relancez la relecture.");
      return;
    }
    const restantes = suggestions.filter((x) => x.id !== e.id);
    const zone = r.texte === remplacer(texteAnalyse, e, remplacement) ? zoneRemplacement(e, remplacement) : undefined;
    setSuggestions(ajusterErreurs(restantes, texteAnalyse, r.texte, zone));
    setTexteAnalyse(r.texte);
    setChamp((c) => (c ? { ...c, texte: r.texte } : c));
    setActiveId(null);
    setDemandeFocus((d) => ({ id: suivante, n: (d?.n ?? 0) + 1 }));
  }

  function ignorer(e: ErreurTexte) {
    setSuggestions((s) => s?.filter((x) => x.id !== e.id) ?? null);
  }

  async function ajouterAuDictionnaire(mot: string) {
    const { reglages: actuels } = await lireReglages();
    const dictionnaire = ajouterMot(actuels.dictionnaire, mot);
    await chrome.storage.local.set({ dictionnaire });
    setSuggestions((s) => (s ? filtrerDictionnaire(s, texteAnalyse, new Set(dictionnaire)) : s));
  }

  async function remplacerTout(nouveau: string) {
    if (tabId === undefined) return;
    const actuel = await lireChamp(tabId);
    if (!actuel) return;
    const r = await appliquerDansChamp(tabId, { type: "remplacerTout", texte: nouveau, texteAttendu: actuel.texte });
    if (r?.ok) {
      setChamp({ ...actuel, texte: r.texte });
      setSuggestions(null);
    }
  }

  const nonConfigure = reglages !== null && (reglages.token === "" || reglages.serveur === "");
  const iaDisponible = config ? config.llm.status === "ok" || config.llm.status === "unavailable" : false;

  return (
    <div className="min-h-screen bg-slate-50 p-3 text-slate-900">
      <header className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Logo taille={28} />
          <h1 className="text-lg font-semibold">Correcty</h1>
        </div>
        <button type="button" className={boutonSecondaire} onClick={() => chrome.runtime.openOptionsPage()}>
          Options
        </button>
      </header>

      <AccesSites />

      {nonConfigure ? (
        <section className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950" role="status">
          <p className="mb-2 font-medium">Correcty n'est pas encore configuré.</p>
          <p className="mb-3 text-sm">Saisissez l'adresse du serveur et le token d'accès dans les options.</p>
          <button type="button" className={boutonSecondaire} onClick={() => chrome.runtime.openOptionsPage()}>
            Ouvrir les options
          </button>
        </section>
      ) : (
        <>
          {erreurServeur && (
            <p role="alert" className="mb-3 rounded-md bg-red-50 p-2 text-sm font-medium text-red-900">
              {erreurServeur}
            </p>
          )}

          <section aria-labelledby="titre-champ" className="mb-3 rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex items-center justify-between gap-2">
              <h2 id="titre-champ" className="font-semibold">
                Champ sélectionné
              </h2>
              <button type="button" className={boutonSecondaire} onClick={() => void actualiser()}>
                Actualiser
              </button>
            </div>
            {champ ? (
              <>
                <p className="mt-1 text-sm text-slate-700">
                  {champ.site} · {champ.texte.length.toLocaleString("fr-FR")} caractères
                </p>
                <p className="mt-2 line-clamp-4 rounded bg-slate-100 p-2 text-sm whitespace-pre-wrap text-slate-800">
                  {champ.texte || "(champ vide)"}
                </p>
              </>
            ) : (
              <p className="mt-1 text-sm text-slate-700">
                Cliquez dans un champ de texte de la page (publication, message, commentaire…), puis sur « Actualiser ».
              </p>
            )}
            {site && reglages && (
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={!reglages.sitesEnPause.includes(site)}
                  onChange={() => void basculerSite()}
                  disabled={!reglages.actif}
                  className="h-4 w-4 accent-blue-800"
                />
                Correction en direct sur {site}
                {!reglages.actif && <span className="text-slate-600"> (désactivée partout dans les options)</span>}
              </label>
            )}
            {site && !enDirect && reglages?.actif && (
              <p className="mt-1 text-xs text-slate-600">En pause sur ce site : rien n'est envoyé pendant la frappe.</p>
            )}
          </section>

          <section aria-labelledby="titre-relecture" className="mb-3 rounded-lg border border-slate-200 bg-white p-3">
            <h2 id="titre-relecture" className="mb-1 font-semibold">
              Relecture IA
            </h2>
            <p className="mb-2 text-sm text-slate-700">
              Fautes d'accord difficiles et suggestions de style, en plus de la correction en direct.
            </p>
            <button
              type="button"
              onClick={() => void relectureIA()}
              disabled={!champ?.texte.trim() || analyseEnCours || !iaDisponible}
              className="rounded-md bg-blue-800 px-4 py-2 font-medium text-white hover:bg-blue-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 disabled:opacity-60"
            >
              {analyseEnCours ? "Relecture en cours…" : "Lancer la relecture IA"}
            </button>
            {!iaDisponible && config && (
              <p className="mt-2 text-sm text-slate-700">L'IA n'est pas activée sur le serveur Correcty.</p>
            )}
            <div aria-live="polite" className="mt-2 text-sm text-slate-800">
              {infoAnalyse}
            </div>
            {suggestions && (
              <div className="mt-3">
                <SuggestionsPanel
                  texte={texteAnalyse}
                  erreurs={suggestions}
                  activeId={activeId}
                  demandeFocus={demandeFocus}
                  analyseFaite
                  onActiver={setActiveId}
                  onAccepter={(e, r) => void accepter(e, r)}
                  onIgnorer={ignorer}
                  onAjouterDictionnaire={(_e, mot) => void ajouterAuDictionnaire(mot)}
                />
              </div>
            )}
          </section>

          <RewritePanel
            texte={champ?.texte ?? ""}
            modes={config?.modes ?? MODES}
            disponible={iaDisponible && !!champ}
            onRemplacer={(nouveau) => void remplacerTout(nouveau)}
            onErreurAuth={() => setErreurServeur("Token refusé : vérifiez-le dans les options.")}
            onEchecLlm={() => undefined}
            appelReformulation={(t, m) => appelReformulation(t, m)}
            libelleRemplacer="Remplacer dans le champ"
          />
        </>
      )}
    </div>
  );
}
