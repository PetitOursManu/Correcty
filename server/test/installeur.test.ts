/**
 * Scripts d'installation du complément Word sans droits administrateur.
 * (Leur exécution réelle sous Windows PowerShell est vérifiée à la main sur une clé d'essai.)
 */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import {
  CLE_REGISTRE,
  NOM_VALEUR,
  commandeInstallation,
  scriptDesinstallation,
  scriptInstallation,
  versAscii,
} from "../src/installeur.js";
import { ID_COMPLEMENT_WORD } from "../src/office.js";
import type { LanguageToolClient } from "../src/services/languagetool.js";
import { createServiceLlm } from "../src/services/llm/index.js";

const ADRESSE = "https://correcty.example.org";
const asciiSeulement = (texte: string) => /^[\x00-\x7e]*$/.test(texte);

describe("scripts générés", () => {
  it("restent en ASCII : PowerShell 5.1 lit un script téléchargé en Latin-1", () => {
    for (const script of [scriptInstallation(ADRESSE), scriptDesinstallation(ADRESSE), commandeInstallation(ADRESSE)]) {
      expect(asciiSeulement(script)).toBe(true);
    }
    expect(versAscii("Installé à l'œil")).toBe("Install$([char]0x00E9) $([char]0x00E0) l'$([char]0x0153)il");
  });

  it("l'installation télécharge le manifeste de ce serveur et le déclare dans le registre de l'utilisateur", () => {
    const script = scriptInstallation(`${ADRESSE}/`);
    expect(script).toContain(`$manifeste = '${ADRESSE}/office/manifeste-word.xml'`);
    expect(script).toContain(`$id = '${ID_COMPLEMENT_WORD}'`);
    expect(script).toContain(`$cle = '${CLE_REGISTRE}'`);
    expect(CLE_REGISTRE.startsWith("HKCU:")).toBe(true); // jamais HKLM : aucun droit administrateur
    expect(script).toContain(`$nom = '${NOM_VALEUR}'`);
    expect(script).toContain("$env:LOCALAPPDATA");
    // La clé n'est créée que si elle manque (New-Item -Force effacerait les autres compléments).
    expect(script).toContain("if (-not (Test-Path -LiteralPath $cle)) { New-Item -Path $cle -Force | Out-Null }");
    // Le fichier téléchargé est vérifié avant d'être déclaré.
    expect(script.indexOf("$xml.OfficeApp.Id -ne $id")).toBeLessThan(script.indexOf("New-ItemProperty"));
  });

  it("la désinstallation retire la même valeur", () => {
    const script = scriptDesinstallation(ADRESSE);
    expect(script).toContain(`$cle = '${CLE_REGISTRE}'`);
    expect(script).toContain("Remove-ItemProperty -LiteralPath $cle -Name $nom");
  });

  it("le fichier à double-cliquer lance l'installation de ce serveur, avec des fins de ligne Windows", () => {
    const cmd = commandeInstallation(ADRESSE);
    expect(cmd).toContain(`irm '${ADRESSE}/office/installer.ps1' | iex`);
    expect(cmd.split("\r\n").length).toBeGreaterThan(3);
    expect(cmd.replace(/\r\n/g, "")).not.toContain("\n");
  });

  it("échappe une apostrophe dans l'adresse", () => {
    expect(scriptInstallation("https://exemple.org/l'a")).toContain("'https://exemple.org/l''a/office/manifeste-word.xml'");
  });
});

describe("routes des scripts", () => {
  let serveur: Server;
  let url: string;

  beforeAll(async () => {
    const lt: LanguageToolClient = { check: vi.fn(), ping: vi.fn(async () => true) };
    const cfg = loadConfig({ APP_ACCESS_TOKEN: "token-de-test-suffisamment-long" });
    const app = createApp(cfg, { languageTool: lt, llm: createServiceLlm(cfg, null), servirFrontend: false });
    serveur = await new Promise((ok) => {
      const s = app.listen(0, () => ok(s));
    });
    url = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`;
  });
  afterAll(() => serveur.close());

  it("sert l'installeur et le désinstalleur, lisibles dans le navigateur", async () => {
    for (const chemin of ["installer.ps1", "desinstaller.ps1"]) {
      const r = await fetch(`${url}/office/${chemin}`);
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      expect(r.headers.get("content-disposition")).toBeNull();
      expect(await r.text()).toContain(`${url}/office/${chemin}`);
    }
  });

  it("propose le fichier .cmd au téléchargement", async () => {
    const r = await fetch(`${url}/office/installer-word.cmd`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toContain("installer-correcty-word.cmd");
    expect(await r.text()).toContain(`irm '${url}/office/installer.ps1' | iex`);
  });
});
