/**
 * Correction d'un document Word : vérification par lots, soulignement dans le
 * texte, mise à jour quand le document change, actions du panneau et de la
 * carte de Word.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../api";
import { ajouterMot, filtrerDictionnaire } from "../lib/dictionnaire";
import type { ErreurTexte } from "../types";
import {
  cleIgnoreParagraphe,
  decouperEnLots,
  paragraphesModifies,
  repartirErreurs,
  vueGlobale,
  type ErreurParagraphe,
  type Paragraphe,
} from "./correction";
import { ecrireDictionnaire, lireDictionnaire } from "./dictionnaireOffice";
import {
  appliquerDepuisCarte,
  capacitesWord,
  ecouterDocument,
  lireParagraphes,
  remplacerErreur,
  selectionnerErreur,
  souligner,
  supprimerAnnotation,
} from "./word";

/** Pause après une modification avant de revérifier (comme la frappe dans l'application). */
const DELAI_MODIFICATION_MS = 1000;

export type EtatCorrection =
  | { type: "verification" }
  | { type: "pret"; tropLongs: number }
  | { type: "erreur"; message: string };

export function useCorrectionWord(maxTextLength: number, tokenRefuse: () => void) {
  const capacites = useMemo(() => capacitesWord(), []);
  const [paragraphes, setParagraphes] = useState<Paragraphe[]>([]);
  const [erreurs, setErreurs] = useState<Map<string, ErreurParagraphe[]>>(new Map());
  const [etat, setEtat] = useState<EtatCorrection>({ type: "verification" });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [dictionnaire, setDictionnaire] = useState<string[]>(lireDictionnaire);

  // État partagé avec les évènements de Word (hors du cycle de rendu de React).
  const verifies = useRef(new Map<string, string>()); // paragraphe → texte vérifié
  const erreursRef = useRef(erreurs);
  const ignorees = useRef(new Set<string>());
  const mots = useRef(new Set(dictionnaire));
  const annotations = useRef(new Map<string, string>()); // annotation → erreur
  const enCours = useRef(false);
  const aRelancer = useRef(false);
  const minuterie = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Rappel stable : les évènements de Word ne sont enregistrés qu'une fois.
  const surTokenRefuse = useRef(tokenRefuse);
  surTokenRefuse.current = tokenRefuse;

  const majErreurs = (suivantes: Map<string, ErreurParagraphe[]>) => {
    erreursRef.current = suivantes;
    setErreurs(suivantes);
  };

  const erreurParId = (id: string): ErreurParagraphe | undefined => {
    for (const liste of erreursRef.current.values()) {
      const e = liste.find((x) => x.id === id);
      if (e) return e;
    }
    return undefined;
  };

  const retirerErreur = (erreur: ErreurParagraphe) => {
    const suivantes = new Map(erreursRef.current);
    suivantes.set(erreur.paragrapheId, (suivantes.get(erreur.paragrapheId) ?? []).filter((e) => e.id !== erreur.id));
    majErreurs(suivantes);
    for (const [idAnnotation, idErreur] of annotations.current) if (idErreur === erreur.id) annotations.current.delete(idAnnotation);
  };

  /** Remplace les soulignements des paragraphes donnés par leurs fautes actuelles. */
  const resouligner = async (ids: string[], parParagraphe: Map<string, ErreurParagraphe[]>) => {
    if (!capacites.soulignement || ids.length === 0) return;
    const nouvelles = await souligner(ids.map((id) => ({ id, erreurs: parParagraphe.get(id) ?? [] })));
    const concernes = new Set(ids);
    for (const [idAnnotation, idErreur] of annotations.current) {
      if (concernes.has(idErreur.split("|")[0]!)) annotations.current.delete(idAnnotation);
    }
    for (const [a, e] of nouvelles) annotations.current.set(a, e);
  };

  /** Vérifie les paragraphes nouveaux ou modifiés (tous si `tout`). */
  const verifier = useCallback(
    async (tout = false) => {
      if (enCours.current) {
        aRelancer.current = true;
        return;
      }
      enCours.current = true;
      try {
        const lus = await lireParagraphes();
        if (tout) verifies.current.clear();
        const ids = new Set(lus.map((p) => p.id));
        const suivantes = new Map([...erreursRef.current].filter(([id]) => ids.has(id)));
        for (const id of verifies.current.keys()) if (!ids.has(id)) verifies.current.delete(id);

        const modifies = paragraphesModifies(lus, verifies.current);
        if (modifies.length > 0) setEtat({ type: "verification" });
        const { lots, tropLongs } = decouperEnLots(modifies, maxTextLength);
        for (const p of modifies) suivantes.set(p.id, []); // vides et trop longs : aucune faute affichée
        for (const lot of lots) {
          const resultat = await api.check(lot.texte, "fr");
          for (const [id, liste] of repartirErreurs(lot, resultat.errors as ErreurTexte[])) {
            const texte = modifies.find((p) => p.id === id)!.texte;
            const gardees = liste.filter((e) => !ignorees.current.has(cleIgnoreParagraphe(e, texte)));
            suivantes.set(id, filtrerDictionnaire(gardees, texte, mots.current));
          }
        }
        for (const p of modifies) verifies.current.set(p.id, p.texte);

        setParagraphes(lus);
        majErreurs(suivantes);
        setEtat({ type: "pret", tropLongs: tropLongs.length });

        await resouligner(
          modifies.map((p) => p.id),
          suivantes,
        );
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return surTokenRefuse.current();
        // Le document a pu changer pendant la vérification : on oublie l'état pour tout reprendre.
        verifies.current.clear();
        setEtat({
          type: "erreur",
          message:
            err instanceof ApiError && err.status === 429
              ? "Trop de vérifications d'affilée : réessayez dans une minute."
              : err instanceof ApiError
                ? err.message
                : "La vérification du document a échoué.",
        });
      } finally {
        enCours.current = false;
        if (aRelancer.current) {
          aRelancer.current = false;
          void verifier();
        }
      }
    },
    [capacites.soulignement, maxTextLength],
  );

  const planifier = useCallback(() => {
    clearTimeout(minuterie.current);
    minuterie.current = setTimeout(() => void verifier(), DELAI_MODIFICATION_MS);
  }, [verifier]);

  /** Les erreurs du panneau sont en positions globales : on retrouve l'erreur locale par son id. */
  const ignorer = useCallback((e: ErreurTexte) => {
    const erreur = erreurParId(e.id);
    if (!erreur) return;
    const texte = verifies.current.get(erreur.paragrapheId) ?? "";
    ignorees.current.add(cleIgnoreParagraphe(erreur, texte));
    const annotation = [...annotations.current].find(([, idErreur]) => idErreur === erreur.id)?.[0];
    retirerErreur(erreur);
    if (annotation) void supprimerAnnotation(annotation).catch(() => undefined);
  }, []);

  // Première vérification et abonnement aux évènements du document.
  useEffect(() => {
    void verifier(true);
    void ecouterDocument({
      changement: planifier,
      clic: (idAnnotation) => setActiveId(annotations.current.get(idAnnotation) ?? null),
      action: (idAnnotation, action, suggestion) => {
        const erreur = erreurParId(annotations.current.get(idAnnotation) ?? "");
        if (!erreur) return;
        if (/accept/i.test(action) && suggestion !== "") {
          retirerErreur(erreur);
          void appliquerDepuisCarte(idAnnotation, suggestion).catch(() => planifier());
        } else {
          ignorer(erreur);
        }
      },
    }).catch(() => undefined);
    return () => clearTimeout(minuterie.current);
  }, [verifier, planifier, ignorer]);

  const accepter = useCallback(
    async (e: ErreurTexte, remplacement: string) => {
      const erreur = erreurParId(e.id);
      if (!erreur) return;
      setMessage(null);
      const texte = verifies.current.get(erreur.paragrapheId) ?? "";
      const resultat = await remplacerErreur(erreur, texte, remplacement).catch(() => ({ ok: false as const, raison: "Le remplacement a échoué." }));
      if (resultat.ok) {
        retirerErreur(erreur);
      } else {
        setMessage(resultat.raison);
      }
      // Sans évènements de Word, la revérification est lancée ici.
      if (!capacites.direct || !resultat.ok) planifier();
    },
    [capacites.direct, planifier],
  );

  const activer = useCallback(async (id: string | null) => {
    setActiveId(id);
    setMessage(null);
    const erreur = id ? erreurParId(id) : undefined;
    if (!erreur) return;
    const resultat = await selectionnerErreur(erreur, verifies.current.get(erreur.paragrapheId) ?? "").catch(() => null);
    if (resultat && !resultat.ok) setMessage(resultat.raison);
  }, []);

  const enregistrerDictionnaire = (liste: string[]) => {
    ecrireDictionnaire(liste);
    mots.current = new Set(liste);
    setDictionnaire(liste);
  };

  /** Ajoute un mot : ses fautes d'orthographe disparaissent partout dans le document. */
  const ajouterAuDictionnaire = useCallback(
    async (_e: ErreurTexte, mot: string) => {
      enregistrerDictionnaire(ajouterMot([...mots.current], mot));
      const suivantes = new Map<string, ErreurParagraphe[]>();
      const touches: string[] = [];
      for (const [id, liste] of erreursRef.current) {
        const gardees = filtrerDictionnaire(liste, verifies.current.get(id) ?? "", mots.current);
        suivantes.set(id, gardees);
        if (gardees.length !== liste.length) touches.push(id);
      }
      majErreurs(suivantes);
      await resouligner(touches, suivantes).catch(() => planifier());
    },
    [planifier],
  );

  /** Retire un mot : le document est revérifié pour le signaler de nouveau. */
  const retirerDuDictionnaire = useCallback(
    (mot: string) => {
      enregistrerDictionnaire([...mots.current].filter((m) => m !== mot));
      void verifier(true);
    },
    [verifier],
  );

  // Vue du panneau : texte vérifié de chaque paragraphe et fautes dans l'ordre du document.
  const vue = useMemo(
    () => vueGlobale(paragraphes.map((p) => ({ id: p.id, texte: verifies.current.get(p.id) ?? p.texte })), erreurs),
    [paragraphes, erreurs],
  );

  return {
    capacites,
    etat,
    vue,
    activeId,
    message,
    dictionnaire,
    verifier: () => verifier(true),
    accepter,
    ignorer,
    activer,
    ajouterAuDictionnaire,
    retirerDuDictionnaire,
  };
}
