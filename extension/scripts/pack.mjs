/**
 * Empaquetage de l'extension pour un déploiement par stratégie de groupe (GPO).
 *
 * Produit, à partir de extension/dist (construit juste avant par « npm run pack ») :
 *  - web/public/extension/correcty.crx  : paquet signé, servi par le serveur Correcty ;
 *  - web/public/extension/updates.xml   : manifeste de mise à jour (installation et mises à jour auto) ;
 *  - extension/paquet/correcty-<version>.zip : archive pour une publication sur les boutiques ;
 *  - extension/paquet/strategie-correcty.reg : modèle de registre (installation forcée + réglages).
 *
 * La clé de signature (extension/cle-extension.pem) fixe l'identifiant de l'extension :
 * elle est créée au premier empaquetage, ne doit JAMAIS être publiée (ignorée par git)
 * et doit être sauvegardée : la perdre change l'identifiant, donc la GPO.
 *
 * Variables : CORRECTY_URL_PUBLIQUE (défaut https://correcty.example.org),
 *             CORRECTY_CLE_EXTENSION (chemin de la clé).
 */
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { creerCrx3, creerZip, identifiantExtension, lireDossier, verifierCrx3 } from "./crx.mjs";

const ext = fileURLToPath(new URL("..", import.meta.url));
const dist = join(ext, "dist");
const paquet = join(ext, "paquet");
const publication = fileURLToPath(new URL("../../web/public/extension", import.meta.url));
const urlPublique = (process.env.CORRECTY_URL_PUBLIQUE ?? "https://correcty.example.org").replace(/\/+$/, "");
const cheminCle = process.env.CORRECTY_CLE_EXTENSION ?? join(ext, "cle-extension.pem");

const fichiers = lireDossier(dist);
const manifeste = JSON.parse(fichiers["manifest.json"].toString("utf8"));
if (readFileSync(join(dist, "content.js"), "utf8").includes('"open"')) {
  throw new Error("dist contient la version de TEST (CORRECTY_E2E=1) : reconstruisez avec « npm run pack ».");
}

// 1. Clé de signature (identifiant stable de l'extension).
if (!existsSync(cheminCle)) {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  writeFileSync(cheminCle, privateKey, { mode: 0o600 });
  console.log(`\n⚠️  Nouvelle clé de signature créée : ${cheminCle}\n    SAUVEGARDEZ-LA (coffre de mots de passe…) : elle fixe l'identifiant de l'extension.\n`);
}
const cle = readFileSync(cheminCle, "utf8");
const id = identifiantExtension(cle);

// 2. Manifeste avec l'adresse de mise à jour automatique.
const urlMiseAJour = `${urlPublique}/extension/updates.xml`;
manifeste.update_url = urlMiseAJour;
fichiers["manifest.json"] = Buffer.from(JSON.stringify(manifeste, null, 2));

// 3. Archives.
const zip = creerZip(fichiers);
const crx = creerCrx3(zip, cle);
if (!verifierCrx3(crx)) throw new Error("Le paquet CRX produit ne passe pas la vérification de signature.");

mkdirSync(paquet, { recursive: true });
mkdirSync(publication, { recursive: true });
writeFileSync(join(publication, "correcty.crx"), crx);
writeFileSync(
  join(publication, "updates.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>
<gupdate xmlns="http://www.google.com/update2/response" protocol="2.0">
  <app appid="${id}">
    <updatecheck codebase="${urlPublique}/extension/correcty.crx" version="${manifeste.version}" />
  </app>
</gupdate>
`,
);
// Archive pour les boutiques (Edge Add-ons, Chrome Web Store) : sans update_url, qu'elles refusent.
const pourBoutique = { ...fichiers };
delete manifeste.update_url;
pourBoutique["manifest.json"] = Buffer.from(JSON.stringify(manifeste, null, 2));
writeFileSync(join(paquet, `correcty-${manifeste.version}.zip`), creerZip(pourBoutique));

// 4. Modèle de stratégie (registre). Le token est à compléter : ce fichier ne doit pas être publié.
const valeurPolitique = `${id};${urlMiseAJour}`;
const reg = (navigateur, cleNav) => `; --- ${navigateur} ---
[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\${cleNav}\\ExtensionInstallForcelist]
"100"="${valeurPolitique}"

[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\${cleNav}\\3rdparty\\extensions\\${id}\\policy]
"serveur"="${urlPublique}"
"token"="REMPLACER_PAR_APP_ACCESS_TOKEN"
"langue"="fr"
`;
writeFileSync(
  join(paquet, "strategie-correcty.reg"),
  `Windows Registry Editor Version 5.00

; Installation forcée de l'extension Correcty et préconfiguration (serveur, token).
; « 100 » : numéro de ligne libre dans la liste ExtensionInstallForcelist (à adapter si déjà utilisé).
; NE PAS PUBLIER ce fichier une fois le token renseigné.

${reg("Microsoft Edge", "Microsoft\\Edge")}
${reg("Google Chrome", "Google\\Chrome")}`,
);

console.log(`Extension Correcty ${manifeste.version}
  Identifiant       : ${id}
  Paquet signé      : web/public/extension/correcty.crx (${crx.length} octets, signature vérifiée)
  Mise à jour       : ${urlMiseAJour}
  Valeur GPO        : ${valeurPolitique}
  Archive boutiques : extension/paquet/correcty-${manifeste.version}.zip
  Modèle registre   : extension/paquet/strategie-correcty.reg (token à compléter)`);
