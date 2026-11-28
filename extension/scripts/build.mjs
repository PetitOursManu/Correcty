/**
 * Construit l'extension dans extension/dist :
 *  1. pages (panneau latéral, options) avec Vite, + fichiers de public/ (manifest, icônes, CSS) ;
 *  2. service worker (module ES) et script de page (IIFE, sans import) avec esbuild.
 * Chargeable telle quelle : edge://extensions → « Charger l'extension décompressée » → dossier dist.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import { build as viteBuild } from "vite";

const racine = fileURLToPath(new URL("..", import.meta.url));
const dist = fileURLToPath(new URL("../dist", import.meta.url));
const version = JSON.parse(readFileSync(new URL("../public/manifest.json", import.meta.url), "utf8")).version;

await viteBuild({ configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)), logLevel: "warn" });

// --test (ou CORRECTY_E2E=1) : shadow DOM ouvert, pour que les tests de bout en bout puissent inspecter les soulignements.
const modeOmbre = process.env.CORRECTY_E2E === "1" || process.argv.includes("--test") ? "open" : "closed";
const commun = {
  bundle: true,
  target: "chrome116",
  outdir: dist,
  absWorkingDir: racine,
  logLevel: "warning",
  legalComments: "none",
  define: { __MODE_OMBRE__: JSON.stringify(modeOmbre) },
};
await esbuild({ ...commun, entryPoints: { background: "src/background.ts" }, format: "esm" });
// Les scripts de page ne peuvent pas être des modules : tout est regroupé dans une IIFE.
await esbuild({ ...commun, entryPoints: { content: "src/content/index.ts" }, format: "iife" });

console.log(`Extension Correcty ${version} construite dans ${dist}${modeOmbre === "open" ? " (version de test)" : ""}`);
