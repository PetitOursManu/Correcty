/**
 * L'extension Correcty dans le vrai Firefox (headless, piloté par WebDriver BiDi
 * via puppeteer-core) : version dist-firefox, réglages de test intégrés.
 * Sautée si Firefox n'est pas installé.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID_FIREFOX } from "../../scripts/manifestes.mjs";
import { PORT_API_TEST, PORT_PAGES_TEST, TOKEN_TEST } from "./parametres.mjs";

const FIREFOX = process.env.CORRECTY_FIREFOX ?? "C:/Program Files/Mozilla Firefox/firefox.exe";
const FIREFOX_PRESENT = existsSync(FIREFOX);
const RACINE = fileURLToPath(new URL("../../../", import.meta.url));
const DIST = fileURLToPath(new URL("../../dist-firefox", import.meta.url));
const PAGES = fileURLToPath(new URL("./pages", import.meta.url));
const UUID = "c0ec7e11-0000-4000-8000-00000000c0de";
const PAGE = `http://localhost:${PORT_PAGES_TEST}/champs.html`;

let serveurApi: ChildProcess;
let serveurPages: Server;
let navigateur: Browser;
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

const motsSoulignes = () =>
  page.evaluate(() => [...(document.querySelector("correcty-racine")?.shadowRoot?.querySelectorAll(".c-mot") ?? [])].map((e) => e.textContent));
const passagesSurlignes = () =>
  page.evaluate(() =>
    [...CSS.highlights.entries()].filter(([n]) => n !== "correcty-actif").flatMap(([, h]) => [...h].map((r) => (r as Range).toString())),
  );
const carteVisible = () => page.evaluate(() => !!document.querySelector("correcty-racine")?.shadowRoot?.querySelector(".carte"));
const cliquerBoutonCarte = (motif: string) =>
  page.evaluate((m) => {
    const bouton = [...(document.querySelector("correcty-racine")?.shadowRoot?.querySelectorAll(".carte button") ?? [])].find((b) =>
      (b.getAttribute("aria-label") ?? b.textContent ?? "").includes(m),
    ) as HTMLButtonElement | undefined;
    if (!bouton) throw new Error(`bouton introuvable : ${m}`);
    bouton.click();
  }, motif);

/** Clique au milieu d'un passage (dans le calque du textarea ou dans une zone éditable). */
async function cliquerSur(selecteur: string, passage: string) {
  const { x, y } = await page.evaluate(
    ({ selecteur, passage }) => {
      const champ = document.querySelector(selecteur)!;
      let rect: DOMRect;
      if (champ instanceof HTMLTextAreaElement) {
        const mot = [...document.querySelector("correcty-racine")!.shadowRoot!.querySelectorAll(".c-mot")].find((e) => e.textContent === passage)!;
        rect = mot.getBoundingClientRect();
      } else {
        const walker = document.createTreeWalker(champ, NodeFilter.SHOW_TEXT);
        let n = walker.nextNode();
        while (n && !(n as Text).data.includes(passage)) n = walker.nextNode();
        const i = (n as Text).data.indexOf(passage);
        const plage = document.createRange();
        plage.setStart(n!, i + 1);
        plage.setEnd(n!, i + passage.length - 1);
        rect = plage.getBoundingClientRect();
      }
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    },
    { selecteur, passage },
  );
  await page.mouse.click(x, y);
}

beforeAll(async () => {
  if (!FIREFOX_PRESENT) return;
  if (!readFileSync(join(DIST, "content.js"), "utf8").includes(TOKEN_TEST)) {
    throw new Error("Version de test requise : lancez « npm run e2e -w extension »");
  }
  serveurApi = spawn(process.execPath, [join(RACINE, "node_modules/tsx/dist/cli.mjs"), "--env-file-if-exists=../.env", "src/index.ts"], {
    cwd: join(RACINE, "server"),
    env: { ...process.env, PORT: String(PORT_API_TEST), APP_ACCESS_TOKEN: TOKEN_TEST, LANGUAGETOOL_URL: "http://localhost:8010", CHECK_RATE_LIMIT_PER_MINUTE: "1000" },
    stdio: "ignore",
  });
  await attendre(async () => (await fetch(`http://localhost:${PORT_API_TEST}/api/live`).catch(() => null))?.ok === true, 30_000, "serveur de test indisponible");
  iaActive = (await (await fetch(`http://localhost:${PORT_API_TEST}/api/health`)).json()).llm.status === "ok";
  serveurPages = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(readFileSync(join(PAGES, "champs.html")));
  }).listen(PORT_PAGES_TEST);

  navigateur = await puppeteer.launch({
    browser: "firefox",
    executablePath: FIREFOX,
    headless: true,
    // Nécessaire pour piloter les pages de l'extension (panneau) via WebDriver BiDi.
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
    extraPrefsFirefox: { "extensions.webextensions.uuids": JSON.stringify({ [ID_FIREFOX]: UUID }) },
  });
  await navigateur.installExtension(DIST);
  page = await navigateur.newPage();
  await page.setViewport({ width: 1100, height: 900 });
  await page.goto(PAGE);
}, 120_000);

afterAll(async () => {
  await navigateur?.close();
  serveurPages?.close();
  serveurApi?.kill();
});

describe.skipIf(!FIREFOX_PRESENT)("Firefox : correction en direct", () => {
  it("souligne les fautes d'un textarea pendant la frappe", async () => {
    await page.click("#zone");
    await page.keyboard.type("Je suis aller au marché hier. Les enfant mange.");
    await attendre(async () => (await motsSoulignes()).includes("aller"), 15_000, "aucun soulignement");
    expect(await motsSoulignes()).toEqual(expect.arrayContaining(["aller", "Les enfant"]));
  });

  it("affiche la carte au clic et applique la correction", async () => {
    await cliquerSur("#zone", "aller");
    await attendre(carteVisible, 5000, "carte non affichée");
    await cliquerBoutonCarte("par « allé »");
    await attendre(async () => (await page.$eval("#zone", (z) => (z as HTMLTextAreaElement).value)).startsWith("Je suis allé"), 5000, "correction non appliquée");
  });

  it("« Ignorer » retire la suggestion", async () => {
    await cliquerSur("#zone", "Les enfant");
    await attendre(carteVisible, 5000, "carte non affichée");
    await cliquerBoutonCarte("Ignorer");
    await new Promise((r) => setTimeout(r, 1500));
    expect(await motsSoulignes()).not.toContain("Les enfant");
  });

  it("souligne dans une zone éditable sans modifier son DOM", async () => {
    await page.click("#editable");
    await page.keyboard.type("Les personnes est venu au forum.");
    await attendre(async () => (await passagesSurlignes()).includes("est"), 15_000, "aucun surlignage");
    expect(await page.$$eval("#editable *", (e) => e.length)).toBe(0);
  });

  it("corrige dans un éditeur contrôlé (comme Facebook) via beforeinput", async () => {
    await page.click("#controle");
    await page.keyboard.type("Les élève mange au self.");
    await attendre(async () => (await passagesSurlignes()).includes("Les élève"), 15_000, "« Les élève » non surligné");
    await cliquerSur("#controle", "Les élève");
    await attendre(carteVisible, 5000, "carte non affichée");
    await cliquerBoutonCarte("par « Les élèves »");
    await attendre(async () => (await page.evaluate(() => (window as unknown as { modele: string }).modele)) === "Les élèves mange au self.", 5000, "état de l'éditeur non mis à jour");
  });
});

describe.skipIf(!FIREFOX_PRESENT)("Firefox : panneau latéral (IA)", () => {
  let panneau: Page;

  beforeAll(async () => {
    await page.reload();
    await page.click("#zone");
    await page.keyboard.type("Retour sur la fête\n\nLes personnes accompagnées par l'association a participé au forum.");
    // Le pilote ne peut pas ouvrir une page interne d'extension : un second onglet
    // (page web) y navigue lui-même ; la version de test rend le panneau accessible.
    panneau = await navigateur.newPage();
    await panneau.setViewport({ width: 420, height: 900 });
    await panneau.goto(`http://localhost:${PORT_PAGES_TEST}/vide.html`);
    const url = `moz-extension://${UUID}/sidepanel.html?url=${encodeURIComponent(`http://localhost:${PORT_PAGES_TEST}/champs.html`)}`;
    await panneau.evaluate((u) => void (location.href = u), url);
    await attendre(async () => (await panneau.evaluate(() => document.body?.innerText ?? "").catch(() => "")).includes("Champ sélectionné"), 15_000, "panneau non chargé");
  });

  it("lit le champ actif de la page", async () => {
    await attendre(async () => (await panneau.$("p.line-clamp-4")) !== null, 10_000, "champ non lu");
    expect(await panneau.$eval("p.line-clamp-4", (p) => p.textContent)).toContain("Retour sur la fête");
  });

  it("relecture IA : applique la correction d'accord dans le champ", async (ctx) => {
    if (!iaActive) ctx.skip();
    /** Clique sur le premier bouton du panneau dont le libellé (ou le texte) contient `motif`. */
    const cliquer = (motif: string) =>
      panneau.evaluate((m) => {
        const b = [...document.querySelectorAll("button")].find((x) => !x.disabled && (x.getAttribute("aria-label") ?? x.textContent ?? "").includes(m));
        b?.click();
        return !!b;
      }, motif);
    await attendre(() => cliquer("Lancer la relecture IA"), 10_000, "bouton de relecture indisponible");
    await attendre(() => cliquer("par « ont »"), 60_000, "suggestion « ont » absente");
    await attendre(async () => (await page.$eval("#zone", (z) => (z as HTMLTextAreaElement).value)).includes("l'association ont participé"), 10_000, "correction IA non appliquée");
  });
});
