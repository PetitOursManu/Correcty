/**
 * Cycle de la correction en direct d'un champ, avec une API simulée.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ErreurTexte, ResultatCheck } from "../../web/src/types";
import type { ReponseApi } from "../src/commun/messages";
import type { Rendu } from "../src/content/rendu";
import { DELAI_VERIFICATION_MS, Verificateur, type ContexteVerification } from "../src/content/verificateur";

function erreurSur(texte: string, mot: string, remplacements: string[] = []): ErreurTexte {
  const offset = texte.indexOf(mot);
  return {
    id: `e-${mot}-${offset}`,
    offset,
    length: mot.length,
    message: "",
    shortMessage: "",
    category: mot === "Papin" ? "orthographe" : "grammaire",
    categoryLabel: "",
    ruleId: `R_${mot}`,
    replacements: remplacements,
    source: "languagetool",
  };
}

/** Faux serveur : renvoie une erreur sur chaque mot fautif connu présent dans le texte. */
const FAUTES: Record<string, string> = { aller: "allé", enfant: "enfants", mange: "mangent", Papin: "Pain" };
function serveurSimule(texte: string): ReponseApi<ResultatCheck> {
  const errors = Object.entries(FAUTES)
    .filter(([mot]) => new RegExp(`\\b${mot}\\b`).test(texte))
    .map(([mot, rep]) => erreurSur(texte, mot, [rep]));
  return { ok: true, donnees: { language: { code: "fr", name: "French" }, errors } };
}

let zone: HTMLTextAreaElement;
let rendus: { texte: string; erreurs: ErreurTexte[] }[];
let contexte: ContexteVerification & { verifier: ReturnType<typeof vi.fn> };

const renduEspion = (): Rendu => ({
  afficher: (texte, erreurs) => void rendus.push({ texte, erreurs }),
  rectangle: () => null,
  repositionner: () => undefined,
  detruire: () => undefined,
});

const passages = (v: Verificateur) => v.erreurs.map((e) => v.texteActuel.slice(e.offset, e.offset + e.length));

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<textarea id="z"></textarea>';
  zone = document.getElementById("z") as HTMLTextAreaElement;
  rendus = [];
  contexte = {
    verifier: vi.fn(async (texte: string) => serveurSimule(texte)),
    ignorees: new Set(),
    longueurMax: () => 10_000,
    creerRendu: renduEspion,
  };
});
afterEach(() => vi.useRealTimers());

const nouveau = () => new Verificateur({ element: zone, type: "textarea" }, contexte);
const taper = (v: Verificateur, texte: string) => {
  zone.value = texte;
  v.surSaisie();
};

describe("Verificateur", () => {
  it("vérifie 700 ms après la dernière frappe, une seule fois", async () => {
    const v = nouveau();
    taper(v, "Je suis a");
    taper(v, "Je suis all");
    taper(v, "Je suis aller au marché");
    await vi.advanceTimersByTimeAsync(DELAI_VERIFICATION_MS - 50);
    expect(contexte.verifier).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(contexte.verifier).toHaveBeenCalledTimes(1);
    expect(passages(v)).toEqual(["aller"]);
  });

  it("recale les soulignements pendant la frappe, avant la nouvelle vérification", async () => {
    const v = nouveau();
    taper(v, "Je suis aller au marché");
    await vi.advanceTimersByTimeAsync(DELAI_VERIFICATION_MS);
    taper(v, "Hier, je suis aller au marché".replace("je", "Je"));
    // Aucune nouvelle vérification encore, mais l'erreur pointe toujours sur « aller ».
    expect(passages(v)).toEqual(["aller"]);
  });

  it("recale une réponse arrivée après une nouvelle frappe", async () => {
    let resoudre!: (r: ReponseApi<ResultatCheck>) => void;
    contexte.verifier.mockImplementationOnce(() => new Promise((r) => (resoudre = r)));
    const v = nouveau();
    taper(v, "Les enfant mange.");
    await vi.advanceTimersByTimeAsync(DELAI_VERIFICATION_MS);
    // L'utilisateur ajoute du texte au début pendant que la requête est en cours…
    zone.value = "Hier, les enfant mange.";
    resoudre(serveurSimule("Les enfant mange."));
    await vi.advanceTimersByTimeAsync(0);
    expect(passages(v)).toEqual(["enfant", "mange"]);
  });

  it("ignore la réponse d'une requête dépassée par une plus récente", async () => {
    const lentes: ((r: ReponseApi<ResultatCheck>) => void)[] = [];
    contexte.verifier.mockImplementation(() => new Promise((r) => lentes.push(r)));
    const v = nouveau();
    taper(v, "Les enfant mange.");
    await vi.advanceTimersByTimeAsync(DELAI_VERIFICATION_MS);
    taper(v, "Les enfants mangent.");
    await vi.advanceTimersByTimeAsync(DELAI_VERIFICATION_MS);
    lentes[1]!(serveurSimule("Les enfants mangent.")); // réponse récente : aucune faute
    lentes[0]!(serveurSimule("Les enfant mange.")); // ancienne réponse, arrivée en dernier
    await vi.advanceTimersByTimeAsync(0);
    expect(v.erreurs).toEqual([]);
  });

  it("accepte une suggestion : le champ est modifié et l'erreur disparaît", async () => {
    const v = nouveau();
    taper(v, "Les enfant mange des pommes.");
    await vi.advanceTimersByTimeAsync(DELAI_VERIFICATION_MS);
    v.appliquer(v.erreurs.find((e) => e.ruleId === "R_enfant")!, "enfants");
    await vi.advanceTimersByTimeAsync(100);
    expect(zone.value).toBe("Les enfants mange des pommes.");
    expect(passages(v)).toEqual(["mange"]);
  });

  it("une suggestion ignorée ne revient pas à la vérification suivante", async () => {
    const v = nouveau();
    taper(v, "Je suis aller au marché.");
    await vi.advanceTimersByTimeAsync(DELAI_VERIFICATION_MS);
    v.ignorer(v.erreurs[0]!);
    expect(v.erreurs).toEqual([]);
    taper(v, "Je suis aller au marché hier.");
    await vi.advanceTimersByTimeAsync(DELAI_VERIFICATION_MS);
    expect(contexte.verifier).toHaveBeenCalledTimes(2);
    expect(v.erreurs).toEqual([]);
  });

  it("recale ses positions si le champ a changé sans évènement (clic juste après « Accepter »)", async () => {
    const v = nouveau();
    taper(v, "Je suis aller au marché. Les enfant mange.");
    await vi.advanceTimersByTimeAsync(DELAI_VERIFICATION_MS);
    // Le champ change (correction appliquée) avant que le vérificateur n'ait recalé ses positions.
    zone.value = "Je suis allé au marché. Les enfant mange.";
    const position = zone.value.indexOf("enfant") + 2;
    const erreur = v.erreurA(position)!;
    expect(zone.value.slice(erreur.offset, erreur.offset + erreur.length)).toBe("enfant");
    // « Ignorer » mémorise donc le bon passage : il ne revient pas à la vérification suivante.
    v.ignorer(erreur);
    taper(v, zone.value + " Merci.");
    await vi.advanceTimersByTimeAsync(DELAI_VERIFICATION_MS);
    expect(passages(v)).not.toContain("enfant");
  });

  it("ne signale pas un mot du dictionnaire, et le retire dès qu'il y est ajouté", async () => {
    let mots = new Set<string>();
    contexte.dictionnaire = () => mots;
    const v = nouveau();
    taper(v, "Je suis aller chez Papin.");
    await vi.advanceTimersByTimeAsync(DELAI_VERIFICATION_MS);
    expect(passages(v)).toEqual(["aller", "Papin"]);
    // Ajout au dictionnaire : la faute disparaît sans nouvelle requête.
    mots = new Set(["Papin"]);
    v.appliquerDictionnaire();
    expect(passages(v)).toEqual(["aller"]);
    expect(contexte.verifier).toHaveBeenCalledTimes(1);
    // Et elle ne revient pas aux vérifications suivantes.
    taper(v, "Je suis aller chez Papin hier.");
    await vi.advanceTimersByTimeAsync(DELAI_VERIFICATION_MS);
    expect(passages(v)).toEqual(["aller"]);
  });

  it("n'envoie rien pour un texte vide ou trop long", async () => {
    contexte.longueurMax = () => 20;
    const v = nouveau();
    taper(v, " ");
    await vi.advanceTimersByTimeAsync(DELAI_VERIFICATION_MS);
    taper(v, "Un texte beaucoup trop long pour la limite fixée.");
    await vi.advanceTimersByTimeAsync(DELAI_VERIFICATION_MS);
    expect(contexte.verifier).not.toHaveBeenCalled();
  });

  it("reste silencieux si le serveur échoue (aucun soulignement, aucune exception)", async () => {
    contexte.verifier.mockResolvedValue({ ok: false, status: 0, code: "network", message: "injoignable" });
    const v = nouveau();
    taper(v, "Je suis aller au marché.");
    await vi.advanceTimersByTimeAsync(DELAI_VERIFICATION_MS);
    expect(v.erreurs).toEqual([]);
  });
});
