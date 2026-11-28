/**
 * Archives ZIP sans dépendance (format attendu par les boutiques d'extensions).
 * Sortie reproductible : date fixe, fichiers triés.
 */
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

export const lireDossier = (dossier) =>
  Object.fromEntries(listerFichiers(dossier).map((f) => [f, readFileSync(join(dossier, f))]));
