/**
 * Visuels des fiches boutiques (« npm run visuels -w extension ») :
 * captures 1280×800 de l'extension réelle dans Edge, vignette promotionnelle
 * 440×280 et logo 300×300, dans docs/publication/visuels/.
 *
 * Prérequis : Microsoft Edge, LanguageTool sur http://localhost:8010 et, pour
 * les captures IA, un LLM configuré dans le fichier .env.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { PORT_API_TEST, PORT_PAGES_TEST, TOKEN_TEST } from "../test/e2e/parametres.mjs";

const ext = fileURLToPath(new URL("..", import.meta.url));
const racine = join(ext, "..");
const sortie = join(racine, "docs/publication/visuels");
mkdirSync(sortie, { recursive: true });
const logo = `data:image/png;base64,${readFileSync(join(racine, "web/src/assets/logo.png")).toString("base64")}`;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const TEXTE =
  "Retour sur notre journée portes ouvertes\n\nJeudi dernier, les personnes accompagnées par l'établissement a présenté leur savoir-faire aux familles. " +
  "Les enfant de l'école voisine sont venu découvrir la blanchisserie et ils ont posés beaucoup de questions. Merci à tous ceux qui sont venu !";

// Serveur Correcty de test et page de démonstration.
const api = spawn(process.execPath, [join(racine, "node_modules/tsx/dist/cli.mjs"), "--env-file-if-exists=../.env", "src/index.ts"], {
  cwd: join(racine, "server"),
  env: { ...process.env, PORT: String(PORT_API_TEST), APP_ACCESS_TOKEN: TOKEN_TEST, LANGUAGETOOL_URL: "http://localhost:8010", CHECK_RATE_LIMIT_PER_MINUTE: "1000" },
  stdio: "ignore",
});
const pages = createServer((req, res) =>
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(readFileSync(join(ext, "test/e2e/pages/demo.html"))),
).listen(PORT_PAGES_TEST);

try {
  for (let i = 0; i < 60; i++) {
    if ((await fetch(`http://localhost:${PORT_API_TEST}/api/live`).catch(() => null))?.ok) break;
    await pause(500);
  }
  const contexte = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "correcty-visuels-")), {
    channel: "msedge",
    headless: true,
    // Adresse de démonstration (nom réservé par la RFC 2606) plutôt que « localhost » dans les captures.
    args: [`--disable-extensions-except=${join(ext, "dist")}`, `--load-extension=${join(ext, "dist")}`, "--host-resolver-rules=MAP atelier.example 127.0.0.1"],
  });
  const worker = contexte.serviceWorkers()[0] ?? (await contexte.waitForEvent("serviceworker"));
  const idExtension = new URL(worker.url()).host;

  // 1. Correction en direct avec la carte de suggestion.
  const page = await contexte.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`http://atelier.example:${PORT_PAGES_TEST}/`);
  await page.click("#redaction");
  await page.keyboard.type(TEXTE);
  await page.waitForFunction(() => [...CSS.highlights.values()].some((h) => h.size > 2), null, { timeout: 20_000 });
  const cible = await page.evaluate(() => {
    const walker = document.createTreeWalker(document.getElementById("redaction"), NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = n.data.indexOf("Les enfant");
      if (i >= 0) {
        const r = document.createRange();
        r.setStart(n, i + 2);
        r.setEnd(n, i + 6);
        const b = r.getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      }
    }
  });
  await page.mouse.click(cible.x, cible.y);
  await page.locator("correcty-racine").locator(".carte").waitFor();
  await page.screenshot({ path: join(sortie, "1-correction-en-direct.png") });
  await page.keyboard.press("Escape");

  // Panneau latéral à côté de la page (composition 860 + 420 = 1280 px).
  const tabId = await worker.evaluate(async (url) => (await chrome.tabs.query({ url }))[0]?.id, `http://atelier.example:${PORT_PAGES_TEST}/*`);
  const panneau = await contexte.newPage();
  await panneau.setViewportSize({ width: 420, height: 800 });
  await panneau.goto(`chrome-extension://${idExtension}/sidepanel.html?tab=${tabId}`);
  await panneau.getByRole("button", { name: "Actualiser" }).click();
  await page.setViewportSize({ width: 860, height: 800 });

  const composer = async (fichier) => {
    const gauche = (await page.screenshot()).toString("base64");
    const droite = (await panneau.screenshot()).toString("base64");
    const scene = await contexte.newPage();
    await scene.setViewportSize({ width: 1280, height: 800 });
    await scene.setContent(
      `<body style="margin:0;display:flex;background:#cbd5e1"><img src="data:image/png;base64,${gauche}" width="860" height="800">` +
        `<img src="data:image/png;base64,${droite}" width="419" height="800" style="border-left:1px solid #94a3b8"></body>`,
    );
    await scene.screenshot({ path: join(sortie, fichier) });
    await scene.close();
  };

  // 2. Relecture IA dans le panneau.
  const ia = (await (await fetch(`http://localhost:${PORT_API_TEST}/api/health`)).json()).llm.status === "ok";
  if (ia) {
    await panneau.getByRole("button", { name: "Lancer la relecture IA" }).click();
    await panneau.getByText(/dont \d+ de l'IA/).waitFor({ timeout: 60_000 });
    await panneau.locator("#titre-relecture").scrollIntoViewIfNeeded();
    await composer("2-relecture-ia.png");

    // 3. Reformulation FALC.
    await panneau.getByLabel("Mode de reformulation").selectOption("falc");
    await panneau.getByRole("button", { name: "Reformuler", exact: true }).click();
    await panneau.getByRole("button", { name: "Remplacer dans le champ" }).waitFor({ timeout: 60_000 });
    await panneau.getByRole("heading", { name: "Après" }).scrollIntoViewIfNeeded();
    await composer("3-reformulation-falc.png");
  } else {
    console.warn("⚠️  LLM non configuré dans .env : captures IA non générées.");
  }

  // 4. Options (adresse de production affichée, token masqué).
  await worker.evaluate(() => chrome.storage.local.set({ serveur: "https://correcty.example.org" }));
  const options = await contexte.newPage();
  await options.setViewportSize({ width: 1280, height: 800 });
  await options.goto(`chrome-extension://${idExtension}/options.html`);
  await options.getByRole("heading", { name: "Options de Correcty" }).waitFor();
  await options.screenshot({ path: join(sortie, "4-options.png") });

  // Vignette promotionnelle 440×280 (le logo 300×300 est produit par scripts/icones.mjs).
  const visuel = await contexte.newPage();
  await visuel.setViewportSize({ width: 440, height: 280 });
  await visuel.setContent(`<body style="margin:0;width:440px;height:280px;display:flex;align-items:center;gap:24px;padding:0 34px;box-sizing:border-box;
    background:linear-gradient(135deg,#ffffff,#e8eefc);font-family:'Segoe UI',system-ui,sans-serif">
    <img src="${logo}" width="104" height="104" style="flex:none;filter:drop-shadow(0 6px 14px rgb(19 48 127 / .25))">
    <div><div style="font-size:40px;font-weight:700;letter-spacing:-.5px;color:#13307f">Correcty</div>
    <div style="width:48px;height:4px;border-radius:2px;background:#86efac;margin:6px 0 10px"></div>
    <div style="font-size:17px;line-height:1.35;color:#334155">Le correcteur français<br>qui vous suit sur tout le web</div></div></body>`);
  await visuel.screenshot({ path: join(sortie, "promo-440x280.png") });

  await contexte.close();
  console.log(`Visuels générés dans ${sortie}`);
} finally {
  pages.close();
  api.kill();
}
