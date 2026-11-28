/**
 * Archives à téléverser sur les boutiques d'extensions (« npm run paquets -w extension »,
 * qui reconstruit d'abord la version publiée) :
 *
 *  - paquet/correcty-chromium-<version>.zip : Chrome Web Store et Edge Add-ons
 *    (installable aussi dans Opera et Brave depuis le Chrome Web Store) ;
 *  - paquet/correcty-firefox-<version>.zip  : addons.mozilla.org (AMO) ;
 *  - paquet/correcty-sources-<version>.zip  : code source demandé par AMO (le code
 *    publié est compilé/minifié) ; produit par « git archive » à partir du dernier commit.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { TOKEN_TEST } from "../test/e2e/parametres.mjs";
import { creerZip, lireDossier } from "./zip.mjs";

const ext = fileURLToPath(new URL("..", import.meta.url));
const racine = join(ext, "..");
const paquet = join(ext, "paquet");
mkdirSync(paquet, { recursive: true });

const version = JSON.parse(readFileSync(join(ext, "dist/manifest.json"), "utf8")).version;
const sorties = [];

for (const [nom, dossier] of [["chromium", "dist"], ["firefox", "dist-firefox"]]) {
  const fichiers = lireDossier(join(ext, dossier));
  // Garde-fou : jamais de version de test (réglages et token de test intégrés) dans une boutique.
  if (Object.values(fichiers).some((contenu) => contenu.includes(TOKEN_TEST))) {
    throw new Error(`${dossier} contient la VERSION DE TEST : relancez « npm run paquets -w extension ».`);
  }
  const manifeste = JSON.parse(fichiers["manifest.json"].toString("utf8"));
  if (manifeste.description.length > 132) throw new Error("Description du manifeste > 132 caractères (limite du Chrome Web Store).");
  const chemin = join(paquet, `correcty-${nom}-${version}.zip`);
  writeFileSync(chemin, creerZip(fichiers));
  sorties.push(chemin);
}

// Sources pour AMO : uniquement les fichiers suivis par git (ni secrets, ni node_modules).
const modifies = execFileSync("git", ["status", "--porcelain"], { cwd: racine, encoding: "utf8" }).trim();
if (modifies) console.warn("⚠️  Des modifications ne sont pas commitées : l'archive des sources reflète le dernier commit.");
const sources = join(paquet, `correcty-sources-${version}.zip`);
execFileSync("git", ["archive", "--format=zip", "--prefix=correcty/", "-o", sources, "HEAD"], { cwd: racine });
sorties.push(sources);

console.log(`Correcty ${version} — archives prêtes :\n${sorties.map((s) => `  ${s}`).join("\n")}`);
