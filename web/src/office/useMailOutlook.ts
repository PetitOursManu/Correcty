/**
 * Vérification du mail en cours de rédaction (correction ou relecture IA) :
 * lecture du texte rédigé, appel au serveur, suggestions, et application d'une
 * correction dans le HTML du mail (mise en forme conservée).
 *
 * Outlook ne signale pas les modifications du corps : la vérification se lance
 * à l'ouverture du panneau (correction) ou par un bouton.
 */
import { useCallback, useRef, useState } from "react";
import { ApiError } from "../api";
import { ajouterMot, filtrerDictionnaire } from "../lib/dictionnaire";
import { ajusterErreurs, cleIgnore, remplacer, zoneRemplacement } from "../lib/offsets";
import type { ErreurTexte, ResultatAnalyse, ResultatCheck } from "../types";
import { ecrireDictionnaire, lireDictionnaire } from "./dictionnaireOffice";
import { remplacerDansHtml } from "./mailHtml";
import { ecrireCorps, lireCorps, lireMail } from "./outlook";

export type AppelVerification = (texte: string) => Promise<ResultatCheck | ResultatAnalyse>;

export function useMailOutlook(appel: AppelVerification, maxTextLength: number, tokenRefuse: () => void) {
  const [texte, setTexte] = useState("");
  const [erreurs, setErreurs] = useState<ErreurTexte[] | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dictionnaire, setDictionnaire] = useState<string[]>(lireDictionnaire);
  const ignorees = useRef(new Set<string>());
  // État courant pour les actions enchaînées (plusieurs « Accepter » de suite).
  const etat = useRef({ texte: "", erreurs: [] as ErreurTexte[] });

  const publier = (t: string, liste: ErreurTexte[]) => {
    etat.current = { texte: t, erreurs: liste };
    setTexte(t);
    setErreurs(liste);
  };

  const verifier = useCallback(async () => {
    setInfo(null);
    setActiveId(null);
    setEnCours(true);
    try {
      const { texte: lu } = await lireMail();
      if (lu.trim() === "") {
        publier(lu, []);
        setInfo("Le mail est vide.");
        return null;
      }
      if (lu.length > maxTextLength) {
        setErreurs(null);
        setInfo(`Ce mail est trop long pour être vérifié (${maxTextLength.toLocaleString("fr-FR")} caractères au plus).`);
        return null;
      }
      const resultat = await appel(lu);
      const mots = new Set(lireDictionnaire());
      setDictionnaire([...mots]);
      const gardees = resultat.errors.filter((e) => !ignorees.current.has(cleIgnore(e, lu)));
      publier(lu, filtrerDictionnaire(gardees, lu, mots));
      return resultat;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        tokenRefuse();
        return null;
      }
      setInfo(
        err instanceof ApiError && err.status === 429
          ? "Trop de vérifications d'affilée : réessayez dans une minute."
          : err instanceof ApiError
            ? err.message
            : "Impossible de lire ou de vérifier le mail.",
      );
      return null;
    } finally {
      setEnCours(false);
    }
  }, [appel, maxTextLength, tokenRefuse]);

  const accepter = useCallback(async (e: ErreurTexte, remplacement: string) => {
    setInfo(null);
    const { texte: avant, erreurs: liste } = etat.current;
    try {
      const html = await lireCorps();
      const resultat = remplacerDansHtml(html, avant, e.offset, e.length, remplacement);
      if ("erreur" in resultat) {
        setInfo(
          resultat.erreur === "texte_change"
            ? "Le mail a changé depuis la vérification : cliquez sur « Revérifier »."
            : "Ce passage ne peut pas être modifié automatiquement (mise en forme) : corrigez-le directement dans le mail.",
        );
        return;
      }
      await ecrireCorps(resultat.html);
      // Positions recalées sur le texte prévu, puis sur le texte réellement relu
      // (Outlook peut retoucher légèrement le HTML réécrit).
      const prevu = remplacer(avant, e, remplacement);
      const restantes = ajusterErreurs(
        liste.filter((x) => x.id !== e.id),
        avant,
        prevu,
        zoneRemplacement(e, remplacement),
      );
      const { texte: relu } = await lireMail();
      publier(relu, relu === prevu ? restantes : ajusterErreurs(restantes, prevu, relu));
    } catch {
      setInfo("Outlook n'a pas permis de modifier le mail.");
    }
  }, []);

  const ignorer = useCallback((e: ErreurTexte) => {
    const { texte: t, erreurs: liste } = etat.current;
    ignorees.current.add(cleIgnore(e, t));
    publier(
      t,
      liste.filter((x) => x.id !== e.id),
    );
  }, []);

  const ajouterAuDictionnaire = useCallback((_e: ErreurTexte, mot: string) => {
    const mots = ajouterMot(lireDictionnaire(), mot);
    ecrireDictionnaire(mots);
    setDictionnaire(mots);
    const { texte: t, erreurs: liste } = etat.current;
    publier(t, filtrerDictionnaire(liste, t, new Set(mots)));
  }, []);

  const retirerDuDictionnaire = useCallback(
    (mot: string) => {
      const mots = lireDictionnaire().filter((m) => m !== mot);
      ecrireDictionnaire(mots);
      setDictionnaire(mots);
      void verifier();
    },
    [verifier],
  );

  return {
    texte,
    erreurs,
    enCours,
    info,
    setInfo,
    activeId,
    setActiveId,
    dictionnaire,
    verifier,
    accepter,
    ignorer,
    ajouterAuDictionnaire,
    retirerDuDictionnaire,
  };
}
