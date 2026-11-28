/**
 * Outils d'empaquetage sans dépendance : archive ZIP et paquet CRX3 signé
 * (format des extensions Chromium : Edge, Chrome).
 *
 * CRX3 = « Cr24 » + version 3 + taille de l'en-tête + en-tête protobuf
 *        (clé publique, signature RSA-SHA256, identifiant) + archive ZIP.
 */
import { createHash, createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

// --- ZIP --------------------------------------------------------------------

/** Liste récursive des fichiers d'un dossier (chemins relatifs, séparateur « / »). */
export function listerFichiers(dossier) {
  const resultat = [];
  const parcourir = (d) => {
    for (const nom of readdirSync(d).sort()) {
      const chemin = join(d, nom);
      if (statSync(chemin).isDirectory()) parcourir(chemin);
      else resultat.push(relative(dossier, chemin).split(sep).join("/"));
    }
  };
  parcourir(dossier);
  return resultat;
}

/** Archive ZIP (méthode deflate) de `fichiers` : { chemin: contenu Buffer }. Date fixe : sortie reproductible. */
export function creerZip(fichiers) {
  const locaux = [];
  const central = [];
  let decalage = 0;
  const DATE_DOS = (((2024 - 1980) << 9) | (1 << 5) | 1) & 0xffff; // 1er janvier 2024
  for (const [chemin, contenu] of Object.entries(fichiers)) {
    const nom = Buffer.from(chemin, "utf8");
    const compresse = deflateRawSync(contenu, { level: 9 });
    const crc = crc32(contenu) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version requise
    local.writeUInt16LE(0x0800, 6); // noms en UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10); // heure
    local.writeUInt16LE(DATE_DOS, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compresse.length, 18);
    local.writeUInt32LE(contenu.length, 22);
    local.writeUInt16LE(nom.length, 26);
    local.writeUInt16LE(0, 28);
    locaux.push(local, nom, compresse);

    const entree = Buffer.alloc(46);
    entree.writeUInt32LE(0x02014b50, 0);
    entree.writeUInt16LE(20, 4);
    entree.writeUInt16LE(20, 6);
    entree.writeUInt16LE(0x0800, 8);
    entree.writeUInt16LE(8, 10);
    entree.writeUInt16LE(0, 12);
    entree.writeUInt16LE(DATE_DOS, 14);
    entree.writeUInt32LE(crc, 16);
    entree.writeUInt32LE(compresse.length, 20);
    entree.writeUInt32LE(contenu.length, 24);
    entree.writeUInt16LE(nom.length, 28);
    entree.writeUInt32LE(decalage, 42);
    central.push(entree, nom);
    decalage += 30 + nom.length + compresse.length;
  }
  const repertoire = Buffer.concat(central);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(Object.keys(fichiers).length, 8);
  fin.writeUInt16LE(Object.keys(fichiers).length, 10);
  fin.writeUInt32LE(repertoire.length, 12);
  fin.writeUInt32LE(decalage, 16);
  return Buffer.concat([...locaux, repertoire, fin]);
}

// --- Identifiant d'extension -----------------------------------------------

/** Identifiant Chromium d'une extension : 16 premiers octets du SHA-256 de la clé publique, en lettres a à p. */
export function identifiantExtension(clePem) {
  const spki = createPublicKey(clePem).export({ type: "spki", format: "der" });
  return [...createHash("sha256").update(spki).digest("hex").slice(0, 32)]
    .map((c) => String.fromCharCode(97 + parseInt(c, 16)))
    .join("");
}

// --- CRX3 ------------------------------------------------------------------

const varint = (n) => {
  const octets = [];
  while (n > 0x7f) {
    octets.push((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  octets.push(n);
  return Buffer.from(octets);
};
/** Champ protobuf de type « bytes » (wire type 2). */
const champ = (numero, valeur) => Buffer.concat([varint(numero * 8 + 2), varint(valeur.length), valeur]);

export function creerCrx3(zip, clePem) {
  const cle = createPrivateKey(clePem);
  const spki = createPublicKey(cle).export({ type: "spki", format: "der" });
  const idCrx = createHash("sha256").update(spki).digest().subarray(0, 16);
  const donneesSignees = champ(1, idCrx); // SignedData { crx_id }

  const longueur = Buffer.alloc(4);
  longueur.writeUInt32LE(donneesSignees.length);
  const aSigner = Buffer.concat([Buffer.from("CRX3 SignedData\x00", "latin1"), longueur, donneesSignees, zip]);
  const signature = sign("sha256", aSigner, cle); // RSA PKCS#1 v1.5

  // CrxFileHeader { sha256_with_rsa (2) : { public_key (1), signature (2) }, signed_header_data (10000) }
  const entete = Buffer.concat([champ(2, Buffer.concat([champ(1, spki), champ(2, signature)])), champ(10000, donneesSignees)]);
  const prefixe = Buffer.alloc(12);
  prefixe.write("Cr24", 0, "latin1");
  prefixe.writeUInt32LE(3, 4);
  prefixe.writeUInt32LE(entete.length, 8);
  return Buffer.concat([prefixe, entete, zip]);
}

/** Relit un CRX3 et vérifie sa signature (contrôle d'intégrité après empaquetage). */
export function verifierCrx3(crx) {
  if (crx.toString("latin1", 0, 4) !== "Cr24" || crx.readUInt32LE(4) !== 3) return false;
  const tailleEntete = crx.readUInt32LE(8);
  const entete = crx.subarray(12, 12 + tailleEntete);
  const zip = crx.subarray(12 + tailleEntete);
  // Lecture minimale du protobuf de l'en-tête.
  const lire = (tampon) => {
    const champs = [];
    let i = 0;
    const lireVarint = () => {
      let v = 0;
      let mult = 1;
      for (;;) {
        const o = tampon[i++];
        v += (o & 0x7f) * mult;
        if (o < 0x80) return v;
        mult *= 128;
      }
    };
    while (i < tampon.length) {
      const cle = lireVarint();
      const taille = lireVarint();
      champs.push({ numero: Math.floor(cle / 8), valeur: tampon.subarray(i, i + taille) });
      i += taille;
    }
    return champs;
  };
  const champs = lire(entete);
  const preuve = lire(champs.find((c) => c.numero === 2).valeur);
  const donnees = champs.find((c) => c.numero === 10000).valeur;
  const spki = preuve.find((c) => c.numero === 1).valeur;
  const signature = preuve.find((c) => c.numero === 2).valeur;
  const longueur = Buffer.alloc(4);
  longueur.writeUInt32LE(donnees.length);
  const signe = Buffer.concat([Buffer.from("CRX3 SignedData\x00", "latin1"), longueur, donnees, zip]);
  const cle = createPublicKey({ key: spki, format: "der", type: "spki" });
  return verify("sha256", signe, cle, signature) && lire(donnees)[0].valeur.equals(createHash("sha256").update(spki).digest().subarray(0, 16));
}

export const lireDossier = (dossier) =>
  Object.fromEntries(listerFichiers(dossier).map((f) => [f, readFileSync(join(dossier, f))]));
