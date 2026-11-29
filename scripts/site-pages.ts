/**
 * Site GitHub Pages du projet, assemblé dans _site/ :
 *  - le contenu de docs/ (politique de confidentialité, logo…) ;
 *  - le panneau Office « autonome » (web/dist-pages), sous /office/ ;
 *  - les manifestes publics du complément Office, qui pointent vers ce panneau ;
 *  - les scripts d'installation sans droits administrateur (installer.ps1…).
 *
 *   npx tsx scripts/site-pages.ts [adresse du site]
 *
 * Adresse par défaut : https://<propriétaire>.github.io/<dépôt> d'après
 * GITHUB_REPOSITORY (dans GitHub Actions), sinon celle du projet.
 */
import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { commandeInstallation, scriptDesinstallation, scriptInstallation } from "../server/src/installeur.js";
import { manifesteOutlook, manifesteWord } from "../server/src/office.js";

const racine = fileURLToPath(new URL("../", import.meta.url));
const depot = process.env.GITHUB_REPOSITORY ?? "PetitOursManu/Correcty";
const [proprietaire, nom] = depot.split("/") as [string, string];
const adresse = (process.argv[2] ?? `https://${proprietaire.toLowerCase()}.github.io/${nom}`).replace(/\/+$/, "");
const base = `${new URL(adresse).pathname.replace(/\/+$/, "")}/`;

// 1. Panneau autonome, construit pour être servi sous <base>.
execSync("npx vite build --mode pages", {
  cwd: join(racine, "web"),
  stdio: "inherit",
  env: { ...process.env, PAGES_BASE: base },
});

// 2. Assemblage : panneau, puis docs/ (prioritaire : c'est la version publiée de la politique).
const site = join(racine, "_site");
rmSync(site, { recursive: true, force: true });
mkdirSync(site);
cpSync(join(racine, "web", "dist-pages"), site, { recursive: true });
cpSync(join(racine, "docs"), site, { recursive: true });

// 3. Manifestes publics.
writeFileSync(join(site, "office", "manifeste-word.xml"), manifesteWord(adresse));
writeFileSync(join(site, "office", "manifeste-outlook.xml"), manifesteOutlook(adresse));
// Installation sans droits administrateur (Word pour Windows).
writeFileSync(join(site, "office", "installer.ps1"), scriptInstallation(adresse));
writeFileSync(join(site, "office", "desinstaller.ps1"), scriptDesinstallation(adresse));
writeFileSync(join(site, "office", "installer-word.cmd"), commandeInstallation(adresse));

if (!existsSync(join(site, "office", "index.html")) || !existsSync(join(site, "confidentialite.html"))) {
  throw new Error("Site incomplet : panneau ou politique de confidentialité absents.");
}
console.log(`Site GitHub Pages prêt dans _site/ pour ${adresse}`);
