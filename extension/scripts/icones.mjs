/**
 * Logo de Correcty : logo maître et toutes ses déclinaisons.
 *
 *   node extension/scripts/icones.mjs --source <image>   (re)crée le logo maître depuis une image
 *   node extension/scripts/icones.mjs                     régénère les déclinaisons depuis le maître
 *
 * Logo maître : web/src/assets/logo.png (1024×1024) — carré arrondi recadré, coins transparents.
 * Déclinaisons : icônes de l'extension (16, 32, 48, 128), favicon et icône Apple du site,
 * logo de la fiche Edge Add-ons (300×300), logo du README (256×256), icônes du complément Office (16, 32, 64, 80, 128).
 *
 * Le traitement d'image utilise le moteur de rendu d'Edge (canvas) : aucun outil supplémentaire.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const racine = fileURLToPath(new URL("../../", import.meta.url));
const MAITRE = join(racine, "web/src/assets/logo.png");
const DECLINAISONS = [
  ["extension/public/icons/16.png", 16],
  ["extension/public/icons/32.png", 32],
  ["extension/public/icons/48.png", 48],
  ["extension/public/icons/128.png", 128],
  ["web/public/favicon.png", 64],
  ["web/public/apple-touch-icon.png", 180],
  ["docs/publication/visuels/logo-300.png", 300],
  ["docs/logo.png", 256],
  ["web/public/office/icone-16.png", 16],
  ["web/public/office/icone-32.png", 32],
  ["web/public/office/icone-64.png", 64],
  ["web/public/office/icone-80.png", 80],
  ["web/public/office/icone-128.png", 128],
];

const dataUrl = (chemin) => {
  const type = { ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" }[extname(chemin).toLowerCase()];
  return `data:${type ?? "image/png"};base64,${readFileSync(chemin).toString("base64")}`;
};
const ecrire = (chemin, base64) => {
  mkdirSync(dirname(chemin), { recursive: true });
  writeFileSync(chemin, Buffer.from(base64.replace(/^data:image\/png;base64,/, ""), "base64"));
};

const navigateur = await chromium.launch({ channel: "msedge", headless: true });
const page = await navigateur.newPage();

const indexSource = process.argv.indexOf("--source");
if (indexSource > 0) {
  const source = process.argv[indexSource + 1];
  const maitre = await page.evaluate(async (url) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const c = new OffscreenCanvas(image.width, image.height);
    const ctx = c.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const { data, width, height } = ctx.getImageData(0, 0, image.width, image.height);
    // Cadre du logo : pixels ni transparents ni (presque) blancs.
    let x0 = width, y0 = height, x1 = 0, y1 = 0;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const fond = data[i + 3] < 30 || (data[i] > 235 && data[i + 1] > 235 && data[i + 2] > 235);
        if (!fond) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      }
    const cote = Math.max(x1 - x0, y1 - y0) + 1;
    const sortie = new OffscreenCanvas(1024, 1024);
    const s = sortie.getContext("2d");
    s.imageSmoothingQuality = "high";
    // Coins transparents : on découpe le carré arrondi (rayon un peu plus grand que l'original
    // pour éliminer toute frange blanche dans les angles).
    s.beginPath();
    s.roundRect(0, 0, 1024, 1024, 1024 * 0.205);
    s.clip();
    s.drawImage(image, x0, y0, cote, cote, 0, 0, 1024, 1024);
    const blob = await sortie.convertToBlob({ type: "image/png" });
    return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
  }, dataUrl(source));
  ecrire(MAITRE, maitre);
  console.log(`Logo maître créé : ${MAITRE}`);
}

// Déclinaisons : réductions successives par moitié, pour des petites tailles nettes.
const urlMaitre = dataUrl(MAITRE);
for (const [chemin, taille] of DECLINAISONS) {
  const png = await page.evaluate(async ({ url, taille }) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    let source = image, cote = image.width;
    while (cote / 2 >= taille) {
      const etape = new OffscreenCanvas(cote / 2, cote / 2);
      const e = etape.getContext("2d");
      e.imageSmoothingQuality = "high";
      e.drawImage(source, 0, 0, cote / 2, cote / 2);
      source = etape;
      cote /= 2;
    }
    const final = new OffscreenCanvas(taille, taille);
    const f = final.getContext("2d");
    f.imageSmoothingQuality = "high";
    f.drawImage(source, 0, 0, taille, taille);
    const blob = await final.convertToBlob({ type: "image/png" });
    return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
  }, { url: urlMaitre, taille });
  ecrire(join(racine, chemin), png);
  console.log(`${chemin} (${taille}×${taille})`);
}
await navigateur.close();
