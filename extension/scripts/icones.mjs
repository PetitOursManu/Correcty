/**
 * Génère les icônes PNG de l'extension à partir du logo SVG du site (web/public/favicon.svg),
 * avec le moteur de rendu d'Edge installé sur le poste (aucun outil supplémentaire).
 * À relancer seulement si le logo change : node extension/scripts/icones.mjs
 */
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const svg = readFileSync(new URL("../../web/public/favicon.svg", import.meta.url), "utf8");
const dossier = fileURLToPath(new URL("../public/icons/", import.meta.url));
mkdirSync(dossier, { recursive: true });

const navigateur = await chromium.launch({ channel: "msedge", headless: true });
const page = await navigateur.newPage();
for (const taille of [16, 32, 48, 128]) {
  await page.setViewportSize({ width: taille, height: taille });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${svg.replace("<svg ", `<svg width="${taille}" height="${taille}" `)}</body></html>`,
  );
  await page.locator("svg").screenshot({ path: `${dossier}${taille}.png`, omitBackground: true });
  console.log(`icône ${taille}×${taille}`);
}
await navigateur.close();
