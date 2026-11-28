/**
 * IA dans Word : relecture IA des paragraphes sélectionnés (ou du document)
 * et reformulation de la sélection. Chaque appel à l'IA vient d'un clic.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "../api";
import { filtrerDictionnaire } from "../lib/dictionnaire";
import { ajusterErreurs, remplacer, zoneRemplacement } from "../lib/offsets";
import type { ErreurTexte, ModeReformulation, ResultatReformulation } from "../types";
import { decouperEnLots, repartirErreurs, vueGlobale, type ErreurParagraphe, type Paragraphe } from "./correction";
import { lireDictionnaire } from "./dictionnaireOffice";
import {
  ecouterSelection,
  lireParagraphesSelection,
  lireTexteSelection,
  remplacerErreur,
  remplacerSelection,
  selectionnerErreur,
  versTexte,
} from "./word";

interface Relecture {
  paragraphes: Paragraphe[];
  erreurs: Map<string, ErreurParagraphe[]>;
}

/** Pause après un changement de sélection avant de relire son texte. */
const DELAI_SELECTION_MS = 300;

export function useIaWord(maxTextLength: number, tokenRefuse: () => void) {
  // --- Relecture IA ---
  const [relecture, setRelecture] = useState<Relecture | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  const relire = useCallback(async () => {
    setInfo(null);
    setActiveId(null);
    try {
      const { paragraphes, toutLeDocument } = await lireParagraphesSelection();
      const nonVides = paragraphes.filter((p) => p.texte.trim() !== "");
      if (nonVides.length === 0) {
        setRelecture(null);
        setInfo(toutLeDocument ? "Le document est vide." : "La sélection ne contient pas de texte.");
        return;
      }
      const { lots, tropLongs } = decouperEnLots(nonVides, maxTextLength);
      if (lots.length !== 1 || tropLongs.length > 0) {
        setRelecture(null);
        setInfo(
          `${toutLeDocument ? "Le document est trop long" : "La sélection est trop longue"} pour une relecture IA ` +
            `(${maxTextLength.toLocaleString("fr-FR")} caractères au plus) : sélectionnez quelques paragraphes.`,
        );
        return;
      }
      const lot = lots[0]!;
      setEnCours(true);
      const resultat = await api.analyze(lot.texte, "fr");
      const mots = new Set(lireDictionnaire());
      const erreurs = new Map<string, ErreurParagraphe[]>();
      for (const [id, liste] of repartirErreurs(lot, resultat.errors as ErreurTexte[])) {
        const texte = nonVides.find((p) => p.id === id)!.texte;
        // Identifiants distincts de ceux de la correction (les deux listes coexistent).
        erreurs.set(id, filtrerDictionnaire(liste, texte, mots).map((e) => ({ ...e, id: `ia:${e.id}` })));
      }
      setRelecture({ paragraphes: nonVides, erreurs });
      const total = [...erreurs.values()].flat();
      const ia = total.filter((e) => e.source === "llm").length;
      setInfo(
        resultat.llm.status !== "ok"
          ? (resultat.llm.message ?? "IA indisponible : seule la correction orthographique est affichée.")
          : `${toutLeDocument ? "Document relu" : "Sélection relue"} : ${total.length} suggestion${total.length > 1 ? "s" : ""}, dont ${ia} de l'IA.`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return tokenRefuse();
      setInfo(err instanceof ApiError ? err.message : "La relecture IA a échoué.");
    } finally {
      setEnCours(false);
    }
  }, [maxTextLength, tokenRefuse]);

  const erreurLocale = (id: string): ErreurParagraphe | undefined =>
    relecture ? [...relecture.erreurs.values()].flat().find((e) => e.id === id) : undefined;

  const accepter = useCallback(
    async (e: ErreurTexte, remplacement: string) => {
      const erreur = erreurLocale(e.id);
      if (!erreur || !relecture) return;
      const avant = relecture.paragraphes.find((p) => p.id === erreur.paragrapheId)?.texte ?? "";
      const resultat = await remplacerErreur(erreur, avant, remplacement).catch(() => ({
        ok: false as const,
        raison: "Le remplacement a échoué.",
      }));
      if (!resultat.ok) {
        setInfo(`${resultat.raison} Relancez la relecture IA.`);
        return;
      }
      // Le paragraphe a changé : les suggestions suivantes du même paragraphe sont recalées.
      const apres = remplacer(avant, erreur, remplacement);
      const restantes = (relecture.erreurs.get(erreur.paragrapheId) ?? []).filter((x) => x.id !== erreur.id);
      const erreurs = new Map(relecture.erreurs);
      erreurs.set(erreur.paragrapheId, ajusterErreurs(restantes, avant, apres, zoneRemplacement(erreur, remplacement)));
      setRelecture({
        paragraphes: relecture.paragraphes.map((p) => (p.id === erreur.paragrapheId ? { ...p, texte: apres } : p)),
        erreurs,
      });
    },
    [relecture],
  );

  const ignorer = useCallback(
    (e: ErreurTexte) => {
      if (!relecture) return;
      const erreurs = new Map([...relecture.erreurs].map(([id, liste]) => [id, liste.filter((x) => x.id !== e.id)]));
      setRelecture({ ...relecture, erreurs });
    },
    [relecture],
  );

  const activer = useCallback(
    async (id: string | null) => {
      setActiveId(id);
      const erreur = id ? erreurLocale(id) : undefined;
      if (!erreur || !relecture) return;
      const texte = relecture.paragraphes.find((p) => p.id === erreur.paragrapheId)?.texte ?? "";
      const resultat = await selectionnerErreur(erreur, texte).catch(() => null);
      if (resultat && !resultat.ok) setInfo(resultat.raison);
    },
    [relecture],
  );

  const vue = relecture ? vueGlobale(relecture.paragraphes, relecture.erreurs) : null;

  // --- Reformulation de la sélection ---
  const [selection, setSelection] = useState("");
  const texteReformule = useRef<string | null>(null);
  const [infoReformulation, setInfoReformulation] = useState<string | null>(null);

  useEffect(() => {
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    const lire = () => void lireTexteSelection().then(setSelection, () => undefined);
    lire();
    try {
      ecouterSelection(() => {
        clearTimeout(minuterie);
        minuterie = setTimeout(lire, DELAI_SELECTION_MS);
      });
    } catch {
      // Évènement indisponible : la sélection est relue à chaque reformulation.
    }
    return () => clearTimeout(minuterie);
  }, []);

  /** Appel de reformulation : mémorise le texte envoyé, pour vérifier la sélection au remplacement. */
  const appelReformulation = useCallback(async (texte: string, mode: ModeReformulation, signal: AbortSignal) => {
    setInfoReformulation(null);
    const actuel = await lireTexteSelection().catch(() => texte);
    texteReformule.current = actuel;
    return api.rewrite(actuel, mode, signal) as Promise<ResultatReformulation>;
  }, []);

  const remplacerParReformulation = useCallback(async (nouveau: string) => {
    const attendu = texteReformule.current;
    if (attendu === null) return;
    const resultat = await remplacerSelection(attendu, versTexte(nouveau)).catch(() => ({
      ok: false as const,
      raison: "Le remplacement a échoué.",
    }));
    setInfoReformulation(resultat.ok ? "Texte remplacé dans le document." : resultat.raison);
  }, []);

  return {
    relecture: { vue, enCours, info, activeId, relire, accepter, ignorer, activer },
    reformulation: { selection, info: infoReformulation, appelReformulation, remplacer: remplacerParReformulation },
  };
}
