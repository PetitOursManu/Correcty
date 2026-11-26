/**
 * Maintien des offsets côté interface : après chaque correction acceptée ou
 * frappe, chaque erreur restante doit toujours désigner le même passage.
 */
import { describe, expect, it } from "vitest";
import {
  ajusterErreurs,
  cleIgnore,
  fusionner,
  remplacer,
  segmenter,
  zoneModifiee,
  zoneRemplacement,
} from "../src/lib/offsets";
import type { ErreurTexte } from "../src/types";

/** Crée une erreur sur la première occurrence de `extrait` dans `texte`. */
function erreurSur(texte: string, extrait: string, source: ErreurTexte["source"] = "languagetool", depuis = 0): ErreurTexte {
  const offset = texte.indexOf(extrait, depuis);
  if (offset < 0) throw new Error(`extrait introuvable : ${extrait}`);
  return {
    id: `${source}:${extrait}:${offset}`,
    offset,
    length: extrait.length,
    message: "",
    shortMessage: "",
    category: source === "llm" ? "style" : "grammaire",
    categoryLabel: "",
    ruleId: `R_${extrait}`,
    replacements: [],
    source,
  };
}

/** Passages désignés par les erreurs : c'est ce qui doit rester stable. */
const passages = (texte: string, erreurs: ErreurTexte[]) => erreurs.map((e) => texte.slice(e.offset, e.offset + e.length));

const TEXTE = "Je suis aller au marché hier. Les enfant mange des pomme ,et ils sont content.";

/** Reproduit le bouton « Accepter » de l'interface (App.accepter). */
function accepter(texte: string, erreurs: ErreurTexte[], e: ErreurTexte, par: string) {
  const nouveau = remplacer(texte, e, par);
  return {
    texte: nouveau,
    erreurs: ajusterErreurs(
      erreurs.filter((x) => x.id !== e.id),
      texte,
      nouveau,
      zoneRemplacement(e, par),
    ),
  };
}

describe("zoneModifiee", () => {
  it("détecte une insertion, une suppression et un remplacement", () => {
    expect(zoneModifiee("abcdef", "abcXdef")).toEqual({ debut: 3, finAncien: 3, delta: 1 });
    expect(zoneModifiee("abcdef", "abef")).toEqual({ debut: 2, finAncien: 4, delta: -2 });
    expect(zoneModifiee("aller au", "allé au")).toEqual({ debut: 3, finAncien: 5, delta: -1 });
  });

  it("ne fait pas se chevaucher préfixe et suffixe sur des caractères répétés", () => {
    // « aaa » → « aaaa » : un « a » inséré, la zone reste cohérente.
    const z = zoneModifiee("aaa", "aaaa")!;
    expect(z.delta).toBe(1);
    expect(z.debut).toBeLessThanOrEqual(z.finAncien);
    expect(z.finAncien).toBeLessThanOrEqual(3);
  });

  it("renvoie null si rien n'a changé", () => {
    expect(zoneModifiee("même", "même")).toBeNull();
  });
});

describe("ajusterErreurs", () => {
  const erreurs = ["aller", "Les enfant", "des pomme", " ,", "sont content"].map((x) => erreurSur(TEXTE, x));

  it("après « Accepter » (aller → allé), les erreurs suivantes désignent toujours les bons mots", () => {
    const r = accepter(TEXTE, erreurs, erreurs[0]!, "allé");
    expect(r.texte.startsWith("Je suis allé au marché")).toBe(true);
    expect(passages(r.texte, r.erreurs)).toEqual(["Les enfant", "des pomme", " ,", "sont content"]);
  });

  it("retire l'erreur acceptée même quand la correction prolonge le mot (enfant → enfants)", () => {
    // Régression : la déduction par préfixe/suffixe voyait un « s » inséré APRÈS
    // l'erreur, qui restait affichée alors qu'elle venait d'être corrigée.
    const r = accepter(TEXTE, erreurs, erreurs[1]!, "Les enfants");
    expect(passages(r.texte, r.erreurs)).toEqual(["aller", "des pomme", " ,", "sont content"]);
  });

  it("après un remplacement plus long, le décalage est positif et l'erreur voisine est conservée", () => {
    const r = accepter(TEXTE, erreurs, erreurs[2]!, "des pommes bien mûres");
    expect(passages(r.texte, r.erreurs)).toEqual(["aller", "Les enfant", " ,", "sont content"]);
  });

  it("enchaîne plusieurs acceptations successives sans dérive", () => {
    let texte = TEXTE;
    let restantes = erreurs;
    for (const [extrait, par] of [
      ["sont content", "sont contents"],
      ["aller", "allé"],
      [" ,", ","],
      ["Les enfant", "Les enfants"],
    ] as const) {
      const cible = restantes.find((e) => texte.slice(e.offset, e.offset + e.length) === extrait)!;
      ({ texte, erreurs: restantes } = accepter(texte, restantes, cible, par));
    }
    expect(texte).toBe("Je suis allé au marché hier. Les enfants mange des pomme,et ils sont contents.");
    expect(passages(texte, restantes)).toEqual(["des pomme"]);
  });

  it("une frappe au début décale tout ; une frappe à la fin ne touche à rien", () => {
    const debut = "Hier, " + TEXTE;
    expect(passages(debut, ajusterErreurs(erreurs, TEXTE, debut))).toEqual(passages(TEXTE, erreurs));
    const fin = TEXTE + " Merci !";
    expect(ajusterErreurs(erreurs, TEXTE, fin)).toEqual(erreurs);
  });

  it("frappe collée à la fin d'une erreur : le mot est prolongé, l'erreur est retirée", () => {
    // L'utilisateur corrige lui-même « pomme » en tapant un « s ».
    const i = TEXTE.indexOf("pomme") + "pomme".length;
    const nouveau = TEXTE.slice(0, i) + "s" + TEXTE.slice(i);
    // « des pomme » est retirée ; « , » (qui commence par une espace) est conservée et décalée.
    expect(passages(nouveau, ajusterErreurs(erreurs, TEXTE, nouveau))).toEqual([
      "aller",
      "Les enfant",
      " ,",
      "sont content",
    ]);
  });

  it("frappe collée au début d'une erreur : le mot est modifié, l'erreur est retirée", () => {
    const i = TEXTE.indexOf("aller");
    const nouveau = TEXTE.slice(0, i) + "r" + TEXTE.slice(i); // « raller »
    expect(passages(nouveau, ajusterErreurs(erreurs, TEXTE, nouveau))).toEqual([
      "Les enfant",
      "des pomme",
      " ,",
      "sont content",
    ]);
  });

  it("une espace tapée à côté d'une erreur ne la retire pas", () => {
    const i = TEXTE.indexOf("aller") + "aller".length;
    const nouveau = TEXTE.slice(0, i) + " " + TEXTE.slice(i);
    expect(passages(nouveau, ajusterErreurs(erreurs, TEXTE, nouveau))).toEqual(passages(TEXTE, erreurs));
  });

  it("gère un collage qui remplace tout le texte", () => {
    expect(ajusterErreurs(erreurs, TEXTE, "Tout autre chose.")).toEqual([]);
  });

  it("recale une réponse arrivée après des modifications (requête en vol)", () => {
    // La vérification a été demandée sur TEXTE, mais l'utilisateur a tapé entre-temps.
    const actuel = "Bonjour. " + TEXTE;
    expect(passages(actuel, ajusterErreurs(erreurs, TEXTE, actuel))).toEqual(passages(TEXTE, erreurs));
  });

  it("gère les émojis (paires de substitution UTF-16)", () => {
    const t = "🎉 Je suis aller 🎉 au marché";
    const e = [erreurSur(t, "aller"), erreurSur(t, "marché")];
    const r = accepter(t, e, e[0]!, "allé");
    expect(passages(r.texte, r.erreurs)).toEqual(["marché"]);
  });
});

describe("fusionner", () => {
  it("garde LanguageTool et écarte les suggestions de style qui le chevauchent", () => {
    const lt = [erreurSur(TEXTE, "aller")];
    const llm = [erreurSur(TEXTE, "Je suis aller au", "llm"), erreurSur(TEXTE, "sont content", "llm")];
    expect(fusionner(lt, llm).map((e) => `${e.source}:${TEXTE.slice(e.offset, e.offset + e.length)}`)).toEqual([
      "languagetool:aller",
      "llm:sont content",
    ]);
  });
});

describe("segmenter", () => {
  it("reconstitue le texte exact et isole les erreurs", () => {
    const segments = segmenter(TEXTE, [erreurSur(TEXTE, "des pomme"), erreurSur(TEXTE, "aller")]);
    expect(segments.map((s) => s.texte).join("")).toBe(TEXTE);
    expect(segments.filter((s) => s.erreur).map((s) => s.texte)).toEqual(["aller", "des pomme"]);
  });

  it("ignore les erreurs qui se chevauchent ou dépassent le texte", () => {
    const e = [erreurSur(TEXTE, "Je suis aller"), erreurSur(TEXTE, "aller"), { ...erreurSur(TEXTE, "content"), offset: 500 }];
    const segments = segmenter(TEXTE, e);
    expect(segments.map((s) => s.texte).join("")).toBe(TEXTE);
    expect(segments.filter((s) => s.erreur)).toHaveLength(1);
  });
});

describe("cleIgnore", () => {
  it("reconnaît la même erreur après un décalage, mais pas une autre occurrence différente", () => {
    const e = erreurSur(TEXTE, "aller");
    const decale = "Hier. " + TEXTE;
    const apres = ajusterErreurs([e], TEXTE, decale)[0]!;
    expect(cleIgnore(apres, decale)).toBe(cleIgnore(e, TEXTE));
    expect(cleIgnore({ ...e, ruleId: "AUTRE" }, TEXTE)).not.toBe(cleIgnore(e, TEXTE));
  });
});
