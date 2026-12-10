/**
 * L'extension Correcty, réellement chargée dans Edge, sur une page de démonstration :
 * textarea, zone éditable simple, éditeur « contrôlé » (comme Facebook/Lexical),
 * champ qui refuse les correcteurs, pause par site, puis panneau latéral IA.
 *
 * Un serveur Correcty de test est lancé avec un token de test (le .env sert
 * seulement pour la configuration du LLM, qui n'est utilisée que par les tests IA).
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type Page, type Worker } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RACINE = fileURLToPath(new URL("../../../", import.meta.url));
const DIST = fileURLToPath(new URL("../../dist", import.meta.url));
const PAGES = fileURLToPath(new URL("./pages", import.meta.url));
const CAPTURES = fileURLToPath(new URL("./captures", import.meta.url));
const PORT_API = 3106;
const PORT_PAGES = 3107;
const TOKEN = "token-e2e-correcty-0123456789";

let serveurApi: ChildProcess;
let serveurPages: Server;
let contexte: BrowserContext;
let worker: Worker;
let idExtension: string;
let page: Page;
let iaActive = false;

async function attendre(condition: () => Promise<boolean>, delai = 15_000, message = "condition non remplie") {
  const fin = Date.now() + delai;
  while (Date.now() < fin) {
    if (await condition()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(message);
}

/** Réglages de l'extension, écrits dans son stockage via son service worker. */
const regler = (valeurs: Record<string, unknown>) =>
  worker.evaluate((v) => chrome.storage.local.set(v), valeurs);

/** Mots soulignés dans le calque du textarea (shadow DOM ouvert en version de test). */
const motsSoulignesTextarea = () =>
  page.locator("correcty-racine").evaluate((hote) =>
    [...(hote.shadowRoot?.querySelectorAll(".c-mot") ?? [])].map((e) => e.textContent),
  );

/** Passages surlignés via la CSS Custom Highlight API (zones éditables). */
const passagesSurlignes = () =>
  page.evaluate(() =>
    [...CSS.highlights.entries()]
      .filter(([nom]) => nom !== "correcty-actif")
      .flatMap(([, h]) => [...h].map((r) => (r as Range).toString())),
  );

const carte = () => page.locator("correcty-racine").locator(".carte");

/** Calques de textarea : présents dans la page, et affichés à l'écran. */
const calques = () =>
  page.locator("correcty-racine").evaluate((hote) => {
    const cadres = [...(hote.shadowRoot?.querySelectorAll<HTMLElement>(".c-cadre") ?? [])];
    return { presents: cadres.length, affiches: cadres.filter((c) => c.style.display !== "none").length };
  });

/** Clique au milieu d'un passage d'un champ (comme l'utilisateur). */
async function cliquerSur(selecteurChamp: string, passage: string) {
  const rect = await page.evaluate(
    ({ selecteurChamp, passage }) => {
      const champ = document.querySelector(selecteurChamp) as HTMLElement;
      if (champ instanceof HTMLTextAreaElement) {
        const hote = document.querySelector("correcty-racine")!;
        const mot = [...hote.shadowRoot!.querySelectorAll(".c-mot")].find((e) => e.textContent === passage)!;
        const r = mot.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
      const walker = document.createTreeWalker(champ, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const i = (n as Text).data.indexOf(passage);
        if (i >= 0) {
          const plage = document.createRange();
          plage.setStart(n, i + 1);
          plage.setEnd(n, i + passage.length - 1);
          const r = plage.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
      }
      throw new Error(`passage introuvable : ${passage}`);
    },
    { selecteurChamp, passage },
  );
  await page.mouse.click(rect.x, rect.y);
}

beforeAll(async () => {
  if (!existsSync(join(DIST, "manifest.json"))) throw new Error("Lancez les tests avec « npm run e2e -w extension »");
  const manifeste = readFileSync(join(DIST, "content.js"), "utf8");
  if (!manifeste.includes('"open"')) throw new Error("Version de test requise : lancez « npm run e2e -w extension »");

  // Serveur Correcty de test (LanguageTool local, token de test).
  serveurApi = spawn(process.execPath, [join(RACINE, "node_modules/tsx/dist/cli.mjs"), "--env-file-if-exists=../.env", "src/index.ts"], {
    cwd: join(RACINE, "server"),
    env: {
      ...process.env,
      PORT: String(PORT_API),
      APP_ACCESS_TOKEN: TOKEN,
      LANGUAGETOOL_URL: "http://localhost:8010",
      CHECK_RATE_LIMIT_PER_MINUTE: "1000",
      RATE_LIMIT_PER_MINUTE: "100",
    },
    stdio: "ignore",
  });
  await attendre(async () => (await fetch(`http://localhost:${PORT_API}/api/live`).catch(() => null))?.ok === true, 30_000, "serveur Correcty de test indisponible");
  const sante = await (await fetch(`http://localhost:${PORT_API}/api/health`)).json();
  if (sante.languagetool.status !== "ok") throw new Error("LanguageTool indisponible sur http://localhost:8010 (docker compose up -d languagetool)");
  iaActive = sante.llm.status === "ok";

  // Pages de démonstration.
  serveurPages = createServer((req, res) => {
    const fichier = join(PAGES, (req.url ?? "/").split("?")[0]!.replace(/^\/+/, "") || "champs.html");
    if (!fichier.startsWith(PAGES) || !existsSync(fichier)) return void res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(readFileSync(fichier));
  }).listen(PORT_PAGES);

  // Edge avec l'extension.
  contexte = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "correcty-e2e-")), {
    channel: "msedge",
    headless: true,
    viewport: { width: 1100, height: 900 },
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  worker = contexte.serviceWorkers()[0] ?? (await contexte.waitForEvent("serviceworker"));
  idExtension = new URL(worker.url()).host;
  await regler({ serveur: `http://localhost:${PORT_API}`, token: TOKEN, actif: true, sitesEnPause: [] });

  page = await contexte.newPage();
  await page.goto(`http://localhost:${PORT_PAGES}/champs.html`);
}, 120_000);

afterAll(async () => {
  await contexte?.close();
  serveurPages?.close();
  serveurApi?.kill();
});

describe("correction en direct", () => {
  it("souligne les fautes d'un textarea pendant la frappe", async () => {
    await page.click("#zone");
    await page.keyboard.type("Je suis aller au marché hier. Les enfant mange des pommes.");
    await attendre(async () => (await motsSoulignesTextarea()).length >= 2, 15_000, "aucun soulignement dans le textarea");
    expect(await motsSoulignesTextarea()).toEqual(expect.arrayContaining(["aller", "Les enfant"]));
  });

  it("affiche la carte au clic sur un mot et applique la correction", async () => {
    await cliquerSur("#zone", "aller");
    await expect.poll(() => carte().isVisible()).toBe(true);
    expect(await carte().textContent()).toContain("allé");
    await carte().getByRole("button", { name: /par « allé »/ }).click();
    await expect.poll(() => page.inputValue("#zone")).toBe("Je suis allé au marché hier. Les enfant mange des pommes.");
    // Le focus reste dans le champ : l'utilisateur peut continuer à taper.
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("zone");
    await attendre(async () => !(await motsSoulignesTextarea()).includes("aller"), 10_000, "« aller » toujours souligné");
  });

  it("« Ignorer » retire la suggestion et elle ne revient pas", async () => {
    await cliquerSur("#zone", "Les enfant");
    await expect.poll(() => carte().isVisible()).toBe(true);
    await carte().getByRole("button", { name: "Ignorer" }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" Merci.");
    await new Promise((r) => setTimeout(r, 2000));
    expect(await motsSoulignesTextarea()).not.toContain("Les enfant");
  });

  it("« Ajouter au dictionnaire » : le mot n'est plus signalé, ici ni ailleurs", async () => {
    await page.click("#zone");
    await page.keyboard.press("End");
    await page.keyboard.type(" Signé Zorbinet.");
    await attendre(async () => (await motsSoulignesTextarea()).includes("Zorbinet"), 15_000, "« Zorbinet » non souligné");
    await cliquerSur("#zone", "Zorbinet");
    await expect.poll(() => carte().isVisible()).toBe(true);
    await carte().getByRole("button", { name: /Ajouter « Zorbinet » au dictionnaire/ }).click();
    await attendre(async () => !(await motsSoulignesTextarea()).includes("Zorbinet"), 5_000, "« Zorbinet » toujours souligné");
    expect(await worker.evaluate(() => chrome.storage.local.get("dictionnaire"))).toEqual({ dictionnaire: ["Zorbinet"] });
    // Il ne revient pas aux vérifications suivantes.
    await page.keyboard.press("End");
    await page.keyboard.type(" Zorbinet");
    await new Promise((r) => setTimeout(r, 2000));
    expect(await motsSoulignesTextarea()).not.toContain("Zorbinet");
    await regler({ dictionnaire: [] });
  });

  it("ne lit pas un champ qui refuse les correcteurs (data-gramm=false)", async () => {
    await page.click("#refus");
    await page.keyboard.type("Je suis aller au marché.");
    await new Promise((r) => setTimeout(r, 2500));
    const mots = await motsSoulignesTextarea();
    expect(mots.filter((m) => m === "aller")).toHaveLength(0);
  });

  it("souligne dans une zone éditable sans modifier son DOM (Highlight API)", async () => {
    await page.click("#editable");
    await page.keyboard.type("Les personnes est venu au forum.");
    await attendre(async () => (await passagesSurlignes()).length > 0, 15_000, "aucun surlignage dans la zone éditable");
    expect(await passagesSurlignes()).toEqual(expect.arrayContaining(["est"]));
    // Aucun élément ajouté par Correcty dans l'éditeur.
    expect(await page.locator("#editable *").count()).toBe(0);
  });

  it("corrige dans un éditeur contrôlé (comme Facebook) : son état interne est mis à jour", async () => {
    await page.click("#controle");
    await page.keyboard.type("Les élève mange au self.");
    await attendre(async () => (await passagesSurlignes()).includes("Les élève"), 15_000, "« Les élève » non surligné dans l'éditeur contrôlé");
    await cliquerSur("#controle", "Les élève");
    await expect.poll(() => carte().isVisible()).toBe(true);
    await carte().getByRole("button", { name: /par « Les élèves »/ }).click();
    // L'éditeur a reçu la modification par ses propres évènements (beforeinput), pas par le DOM.
    await expect.poll(() => page.evaluate(() => (window as unknown as { modele: string }).modele)).toBe("Les élèves mange au self.");
  });

  it("affiche réellement les soulignements à l'écran (capture pour contrôle visuel)", async () => {
    await page.click("#zone");
    await page.keyboard.press("End");
    await page.keyboard.type(" Nos salarié travaille.");
    await attendre(async () => (await motsSoulignesTextarea()).includes("Nos salarié"), 15_000, "nouvelle faute non soulignée");
    await cliquerSur("#zone", "Nos salarié");
    await expect.poll(() => carte().isVisible()).toBe(true);
    mkdirSync(CAPTURES, { recursive: true });
    await page.screenshot({ path: join(CAPTURES, "champs.png") });
    await page.keyboard.press("Escape");
  });

  it("Échap ferme la carte, pas la fenêtre du site ; le second Échap ferme la fenêtre", async () => {
    await page.evaluate(() => (document.getElementById("dialogue") as HTMLDialogElement).showModal());
    await page.click("#dialogue-zone");
    await page.keyboard.type("Je suis aller au marché.");
    await attendre(async () => (await motsSoulignesTextarea()).includes("aller"), 15_000, "« aller » non souligné dans la fenêtre");
    await cliquerSur("#dialogue-zone", "aller");
    await expect.poll(() => carte().isVisible()).toBe(true);
    const etat = () =>
      page.evaluate(() => ({
        ouverte: (document.getElementById("dialogue") as HTMLDialogElement).open,
        echaps: (window as unknown as { echaps: number }).echaps,
      }));
    const avant = (await etat()).echaps;
    const affichesAvant = (await calques()).affiches;

    await page.keyboard.press("Escape");
    await expect.poll(() => carte().count()).toBe(0);
    expect(await etat()).toEqual({ ouverte: true, echaps: avant });
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("dialogue-zone");

    await page.keyboard.press("Escape");
    expect(await etat()).toEqual({ ouverte: false, echaps: avant + 1 });
    // Fenêtre fermée : ses soulignements disparaissent sans attendre un défilement.
    await expect.poll(() => calques().then((c) => c.affiches)).toBe(affichesAvant - 1);
  });

  it("efface les soulignements d'une fenêtre masquée par un parent, puis retirée de la page", async () => {
    await page.evaluate(() => {
      const fenetre = document.createElement("div");
      fenetre.id = "fenetre-carte";
      fenetre.style.cssText = "position: fixed; top: 40px; left: 40px; padding: 20px; background: white;";
      fenetre.innerHTML = '<textarea id="fenetre-zone" style="width: 400px; height: 120px"></textarea>';
      document.body.appendChild(fenetre);
    });
    await page.click("#fenetre-zone");
    await page.keyboard.type("Je suis aller au marché.");
    await attendre(async () => (await motsSoulignesTextarea()).includes("aller"), 15_000, "« aller » non souligné dans la fenêtre");
    const avant = await calques();

    // Fermeture façon Kanby : un parent passe en display: none.
    await page.evaluate(() => (document.getElementById("fenetre-carte")!.style.display = "none"));
    await expect.poll(calques).toEqual({ presents: avant.presents, affiches: avant.affiches - 1 });

    // Puis la fenêtre est retirée de la page : son calque est détruit.
    await page.evaluate(() => document.getElementById("fenetre-carte")!.remove());
    await expect.poll(calques).toEqual({ presents: avant.presents - 1, affiches: avant.affiches - 1 });
  });

  it("met la correction en pause sur ce site, puis la réactive", async () => {
    await regler({ sitesEnPause: ["localhost"] });
    await page.reload();
    await page.click("#zone");
    await page.keyboard.type("Je suis aller au marché.");
    await new Promise((r) => setTimeout(r, 2500));
    expect(await page.locator("correcty-racine").count()).toBe(0);

    await regler({ sitesEnPause: [] });
    await page.keyboard.type(" Les enfant mange.");
    await attendre(async () => (await motsSoulignesTextarea()).includes("Les enfant"), 15_000, "correction non réactivée");
  });
});

describe("panneau latéral (IA)", () => {
  let panneau: Page;

  beforeAll(async () => {
    await page.reload();
    await page.click("#zone");
    await page.keyboard.type(
      "Retour sur la fête\n\nLes personnes accompagnées par l'association a participé au forum. Merci à tous ceux qui sont venu !",
    );
    const tabId = await worker.evaluate(async (url) => (await chrome.tabs.query({ url }))[0]?.id, `http://localhost:${PORT_PAGES}/*`);
    panneau = await contexte.newPage();
    await panneau.goto(`chrome-extension://${idExtension}/sidepanel.html?tab=${tabId}`);
  });

  it("lit le champ actif de la page", async () => {
    await panneau.getByRole("button", { name: "Actualiser" }).click();
    await expect.poll(() => panneau.getByText("localhost ·").isVisible()).toBe(true);
    expect(await panneau.locator("p.line-clamp-4").textContent()).toContain("Retour sur la fête");
  });

  it("relecture IA : trouve les accords difficiles et applique la correction dans le champ", async (ctx) => {
    if (!iaActive) ctx.skip();
    await panneau.getByRole("button", { name: "Lancer la relecture IA" }).click();
    await expect.poll(() => panneau.getByRole("button", { name: /par « ont »/ }).count(), { timeout: 60_000 }).toBeGreaterThan(0);
    await panneau.getByRole("button", { name: /par « ont »/ }).first().click();
    await expect.poll(() => page.inputValue("#zone")).toContain("l'association ont participé");
  });

  it("reformulation FALC : remplace le contenu du champ", async (ctx) => {
    if (!iaActive) ctx.skip();
    await panneau.getByLabel("Mode de reformulation").selectOption("falc");
    await panneau.getByRole("button", { name: "Reformuler" }).click();
    await expect.poll(() => panneau.getByRole("button", { name: "Remplacer dans le champ" }).isVisible(), { timeout: 60_000 }).toBe(true);
    const avant = await page.inputValue("#zone");
    await panneau.getByRole("button", { name: "Remplacer dans le champ" }).click();
    await expect.poll(() => page.inputValue("#zone")).not.toBe(avant);
    const apres = await page.inputValue("#zone");
    expect(apres.split("\n")[0]).toContain("Retour sur la fête"); // titre conservé
  });
});
