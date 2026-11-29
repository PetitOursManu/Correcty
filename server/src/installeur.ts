/**
 * Installation du complément Word sans droits administrateur.
 *
 * Word pour Windows charge les manifestes déclarés dans la clé de registre de
 * l'utilisateur HKCU\Software\Microsoft\Office\16.0\WEF\Developer : aucun droit
 * administrateur n'est nécessaire, et seule la session Windows courante est concernée.
 * Les scripts ci-dessous téléchargent le manifeste dans %LOCALAPPDATA%\Correcty et
 * le déclarent (ou le retirent). Usage, dans PowerShell :
 *
 *   irm https://<serveur>/office/installer.ps1 | iex
 *
 * Les scripts sont générés avec l'adresse du serveur qui les sert (comme les manifestes).
 */
import { Router } from "express";
import type { Config } from "./config.js";
import { ID_COMPLEMENT_WORD, servirGenere } from "./office.js";

/** Clé de registre lue par Word (Office 2016 et suivants, Microsoft 365). */
export const CLE_REGISTRE = "HKCU:\\Software\\Microsoft\\Office\\16.0\\WEF\\Developer";
/** Nom de la valeur (le même que dans l'installation manuelle du README : elle est remplacée). */
export const NOM_VALEUR = "Correcty";

/**
 * Windows PowerShell 5.1 lit un script téléchargé (irm) en Latin-1 quand le serveur
 * n'annonce pas l'encodage (cas de GitHub Pages) : les accents seraient abîmés. Le
 * script servi est donc en ASCII pur ; chaque caractère accentué devient
 * $([char]0x00E9). Ne convient qu'à l'intérieur de chaînes entre guillemets doubles :
 * les commentaires du script restent sans accents.
 */
export function versAscii(script: string): string {
  return script.replace(/[^\x00-\x7e]/gu, (c) => `$([char]0x${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")})`);
}

/** Échappe une valeur insérée dans une chaîne PowerShell entre guillemets simples. */
const litteral = (valeur: string) => `'${valeur.replace(/'/g, "''")}'`;

const ENTETE = `# Correcty - complement Word, pour l'utilisateur courant (sans droits administrateur).
# Source : https://github.com/PetitOursManu/Correcty`;

/** Variables communes aux deux scripts. */
const variables = () => `  $cle = ${litteral(CLE_REGISTRE)}
  $nom = ${litteral(NOM_VALEUR)}
  $dossier = Join-Path $env:LOCALAPPDATA "Correcty"
  $fichier = Join-Path $dossier "correcty-word.xml"`;

/** Script d'installation : télécharge le manifeste, le vérifie, puis le déclare à Word. */
export function scriptInstallation(adresse: string): string {
  const base = adresse.replace(/\/+$/, "");
  return versAscii(`${ENTETE}
# Usage : irm ${base}/office/installer.ps1 | iex
& {
  $ErrorActionPreference = "Stop"
  $manifeste = ${litteral(`${base}/office/manifeste-word.xml`)}
  $id = ${litteral(ID_COMPLEMENT_WORD)}
${variables()}
  $temporaire = "$fichier.tmp"
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    Write-Host "Correcty : téléchargement du manifeste depuis $manifeste"
    New-Item -ItemType Directory -Force -Path $dossier | Out-Null
    Invoke-WebRequest -Uri $manifeste -OutFile $temporaire -UseBasicParsing
    # Le fichier doit etre le manifeste de Correcty, et rien d'autre.
    $xml = New-Object System.Xml.XmlDocument
    $xml.Load($temporaire)
    if ($xml.OfficeApp.Id -ne $id) { throw "le fichier téléchargé n'est pas le manifeste de Correcty." }
    Move-Item -Force -LiteralPath $temporaire -Destination $fichier
    # Ne pas recreer la cle si elle existe : New-Item -Force effacerait les autres complements declares.
    if (-not (Test-Path -LiteralPath $cle)) { New-Item -Path $cle -Force | Out-Null }
    New-ItemProperty -LiteralPath $cle -Name $nom -Value $fichier -PropertyType String -Force | Out-Null
    Write-Host "Correcty est installé pour Word (session Windows actuelle uniquement)." -ForegroundColor Green
    if (Get-Process -Name WINWORD -ErrorAction SilentlyContinue) {
      Write-Host "Fermez Word puis rouvrez-le : le bouton Correcty apparaîtra dans l'onglet Accueil."
    } else {
      Write-Host "Ouvrez Word : le bouton Correcty est dans l'onglet Accueil."
    }
  } catch {
    Remove-Item -LiteralPath $temporaire -Force -ErrorAction SilentlyContinue
    Write-Host "Installation impossible : $($_.Exception.Message)" -ForegroundColor Red
  }
}
`);
}

/** Script de désinstallation : retire la déclaration et le manifeste téléchargé. */
export function scriptDesinstallation(adresse: string): string {
  const base = adresse.replace(/\/+$/, "");
  return versAscii(`${ENTETE}
# Usage : irm ${base}/office/desinstaller.ps1 | iex
& {
  $ErrorActionPreference = "Stop"
${variables()}
  try {
    $declare = Get-ItemProperty -LiteralPath $cle -Name $nom -ErrorAction SilentlyContinue
    if ($declare) { Remove-ItemProperty -LiteralPath $cle -Name $nom }
    if (Test-Path -LiteralPath $fichier) { Remove-Item -LiteralPath $fichier -Force }
    if ((Test-Path -LiteralPath $dossier) -and -not (Get-ChildItem -LiteralPath $dossier -Force)) { Remove-Item -LiteralPath $dossier -Force }
    if ($declare) {
      Write-Host "Correcty est désinstallé de Word. Fermez Word puis rouvrez-le." -ForegroundColor Green
    } else {
      Write-Host "Correcty n'était pas installé pour Word sur cette session." -ForegroundColor Yellow
    }
  } catch {
    Write-Host "Désinstallation impossible : $($_.Exception.Message)" -ForegroundColor Red
  }
}
`);
}

/**
 * Fichier à double-cliquer (pour qui n'ouvre jamais PowerShell) : lance la même
 * installation. Fins de ligne Windows, ASCII.
 */
export function commandeInstallation(adresse: string): string {
  const base = adresse.replace(/\/+$/, "");
  return [
    "@echo off",
    "rem Correcty - installation du complement Word pour l'utilisateur courant (sans droits administrateur).",
    `powershell.exe -NoProfile -Command "irm '${base}/office/installer.ps1' | iex"`,
    "echo.",
    "pause",
    "",
  ].join("\r\n");
}

/** Routes des scripts d'installation (montées sous /office). */
export function installeurRouter(config: Config): Router {
  const routeur = Router();
  // Scripts affichés dans le navigateur (on peut les lire avant de les lancer).
  routeur.get("/installer.ps1", servirGenere(config, "text/plain; charset=utf-8", scriptInstallation));
  routeur.get("/desinstaller.ps1", servirGenere(config, "text/plain; charset=utf-8", scriptDesinstallation));
  routeur.get("/installer-word.cmd", servirGenere(config, "application/octet-stream", commandeInstallation, "installer-correcty-word.cmd"));
  return routeur;
}
