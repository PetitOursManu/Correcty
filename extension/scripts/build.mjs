/**
 * Construit l'extension pour chaque famille de navigateurs, à partir du même code :
 *  - extension/dist          : Chromium (Edge, Chrome, Opera, Brave…) ;
 *  - extension/dist-firefox  : Firefox.
 *
 * Étapes : pages (panneau latéral, options) avec Vite + fichiers de public/,
 * puis service worker / script d'arrière-plan et script de page avec esbuild,
 * enfin le manifeste propre à chaque navigateur (voir scripts/manifestes.mjs).
 *
 * Chargeable telle quelle :
 *  - Edge/Chrome/Opera : page des extensions → mode développeur → « Charger l'extension décompressée » → dist ;
 *  - Firefox : about:debugging → « Ce Firefox » → « Charger un module temporaire » → dist-firefox/manifest.json.
 */
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import { build as viteBuild } from "vite";
import { manifesteChromium, manifesteFirefox } from "./manifestes.mjs";

const racine = fileURLToPath(new URL("..", import.meta.url));
const dist = join(racine, "dist");
const distFirefox = join(racine, "dist-firefox");
const base = JSON.parse(readFileSync(join(racine, "public/manifest.json"), "utf8"));

// --test (ou CORRECTY_E2E=1) : version de test, jamais publiée :
//  - shadow DOM ouvert, pour que les tests puissent inspecter les soulignements ;
//  - réglages de test intégrés (serveur local et token de test), car Firefox piloté
//    ne permet pas d'ouvrir les pages internes de l'extension pour les saisir.
const versionTest = process.env.CORRECTY_E2E === "1" || process.argv.includes("--test");
const modeOmbre = versionTest ? "open" : "closed";
const reglagesTest = versionTest ? JSON.stringify((await import("../test/e2e/parametres.mjs")).REGLAGES_TEST) : "null";

// 1. Pages et fichiers statiques (communs aux deux familles).
process.env.CORRECTY_REGLAGES_TEST = reglagesTest; // lu par vite.config.ts
await viteBuild({ configFile: join(racine, "vite.config.ts"), logLevel: "warn" });
rmSync(distFirefox, { recursive: true, force: true });
cpSync(dist, distFirefox, { recursive: true });
rmSync(join(distFirefox, "managed_schema.json"), { force: true }); // propre à Chromium

// 2. Scripts.
const commun = {
  bundle: true,
  absWorkingDir: racine,
  logLevel: "warning",
  legalComments: "none",
  define: { __MODE_OMBRE__: JSON.stringify(modeOmbre), __REGLAGES_TEST__: reglagesTest },
};
// Chromium : service worker en module ES. Firefox : script d'arrière-plan classique (pas de service worker).
await esbuild({ ...commun, entryPoints: { background: "src/background.ts" }, outdir: dist, format: "esm", target: "chrome116" });
await esbuild({ ...commun, entryPoints: { background: "src/background.ts" }, outdir: distFirefox, format: "iife", target: "firefox140" });
// Les scripts de page ne peuvent pas être des modules : tout est regroupé dans une IIFE.
await esbuild({ ...commun, entryPoints: { content: "src/content/index.ts" }, outdir: dist, format: "iife", target: "chrome116" });
await esbuild({ ...commun, entryPoints: { content: "src/content/index.ts" }, outdir: distFirefox, format: "iife", target: "firefox140" });

// 3. Manifestes.
writeFileSync(join(dist, "manifest.json"), JSON.stringify(manifesteChromium(base), null, 2));
const firefox = manifesteFirefox(base);
if (versionTest) {
  // Version de test uniquement : le panneau peut être ouvert par une page (Firefox piloté
  // interdit d'ouvrir directement les pages internes d'une extension).
  firefox.web_accessible_resources = [{ resources: ["sidepanel.html"], matches: ["<all_urls>"] }];
}
writeFileSync(join(distFirefox, "manifest.json"), JSON.stringify(firefox, null, 2));

console.log(
  `Extension Correcty ${base.version} construite dans dist (Chromium) et dist-firefox (Firefox)${modeOmbre === "open" ? " — version de test" : ""}`,
);
