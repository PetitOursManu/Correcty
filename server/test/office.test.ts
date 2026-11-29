/**
 * Complément Office : manifeste généré par le serveur et en-têtes du panneau.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { ID_COMPLEMENT_OUTLOOK, ID_COMPLEMENT_WORD, manifesteOutlook, manifesteWord } from "../src/office.js";
import type { LanguageToolClient } from "../src/services/languagetool.js";
import { createServiceLlm } from "../src/services/llm/index.js";
import { servirFrontend } from "../src/static.js";

const config = (surcharge: Record<string, string> = {}) =>
  loadConfig({ APP_ACCESS_TOKEN: "token-de-test-suffisamment-long", ...surcharge });

const lt: LanguageToolClient = { check: vi.fn(), ping: vi.fn(async () => true) };

async function ecouter(app: express.Express): Promise<{ serveur: Server; url: string; port: number }> {
  const serveur: Server = await new Promise((ok) => {
    const s = app.listen(0, () => ok(s));
  });
  const port = (serveur.address() as AddressInfo).port;
  return { serveur, url: `http://127.0.0.1:${port}`, port };
}

/** Requête avec un en-tête Host choisi (fetch ne permet pas de le modifier). */
const avecHote = (port: number, chemin: string, hote: string) =>
  new Promise<{ status: number; corps: string }>((ok, ko) => {
    const req = request({ port, path: chemin, headers: { Host: hote } }, (res) => {
      let corps = "";
      res.on("data", (d: Buffer) => (corps += d.toString()));
      res.on("end", () => ok({ status: res.statusCode ?? 0, corps }));
    });
    req.on("error", ko);
    req.end();
  });

describe("manifeste Word", () => {
  it("pointe toutes les adresses vers le serveur donné", () => {
    const xml = manifesteWord("https://correcty.example.org/");
    expect(xml).toContain(`<Id>${ID_COMPLEMENT_WORD}</Id>`);
    expect(xml).toContain('<SourceLocation DefaultValue="https://correcty.example.org/office/"/>');
    expect(xml).toContain("<AppDomain>https://correcty.example.org</AppDomain>");
    expect(xml).toContain("https://correcty.example.org/office/icone-80.png");
    expect(xml).not.toContain("org//office");
    // Toutes les adresses sont en https et chaque resid utilisé est défini.
    const resids = [...xml.matchAll(/resid="([^"]+)"/g)].map((m) => m[1]);
    for (const id of new Set(resids)) expect(xml).toContain(`id="${id}"`);
  });

  it("définit tous les textes de carte utilisés par le panneau Word", () => {
    const xml = manifesteWord("https://correcty.example.org");
    const source = readFileSync(new URL("../../web/src/office/correction.ts", import.meta.url), "utf8");
    const ids = [...source.matchAll(/"(Critique\.[A-Za-z.]+)"/g)].map((m) => m[1]!);
    expect(ids.length).toBeGreaterThan(10);
    for (const id of ids) expect(xml).toContain(`<bt:String id="${id}"`);
  });

  it("échappe les caractères spéciaux", () => {
    expect(manifesteWord('https://a.example.org/"><x>')).not.toContain('"><x>');
  });

  it("respecte les longueurs imposées par Office", () => {
    const xml = manifesteWord("https://correcty.example.org");
    const description = /<Description DefaultValue="([^"]+)"/.exec(xml)?.[1] ?? "";
    expect(description.length).toBeLessThanOrEqual(250);
    for (const m of xml.matchAll(/<bt:ShortStrings>([\s\S]*?)<\/bt:ShortStrings>/g)) {
      for (const v of m[1]!.matchAll(/DefaultValue="([^"]*)"/g)) expect(v[1]!.length).toBeLessThanOrEqual(125);
    }
  });
});

describe("manifeste Outlook", () => {
  const xml = manifesteOutlook("https://correcty.example.org");

  it("déclare un complément de messagerie, en rédaction seulement", () => {
    expect(xml).toContain('xsi:type="MailApp"');
    expect(xml).toContain(`<Id>${ID_COMPLEMENT_OUTLOOK}</Id>`);
    expect(ID_COMPLEMENT_OUTLOOK).not.toBe(ID_COMPLEMENT_WORD);
    expect(xml).toContain('<Set Name="Mailbox" MinVersion="1.3"/>');
    expect(xml).toContain('<Rule xsi:type="ItemIs" ItemType="Message" FormType="Edit"/>');
    expect(xml).toContain('ExtensionPoint xsi:type="MessageComposeCommandSurface"');
    expect(xml).toContain("<Permissions>ReadWriteItem</Permissions>");
  });

  it("ouvre le même panneau, sur le serveur donné", () => {
    expect(xml).toContain('<SourceLocation DefaultValue="https://correcty.example.org/office/"/>');
    expect(xml).toContain("https://correcty.example.org/office/icone-128.png");
    const resids = [...xml.matchAll(/resid="([^"]+)"/g)].map((m) => m[1]);
    for (const id of new Set(resids)) expect(xml).toContain(`id="${id}"`);
    const description = /<Description DefaultValue="([^"]+)"/.exec(xml)?.[1] ?? "";
    expect(description.length).toBeLessThanOrEqual(250);
  });
});

describe("routes du complément", () => {
  let ctx: Awaited<ReturnType<typeof ecouter>>;
  let dossier: string;

  beforeAll(async () => {
    // Faux frontend compilé : application + panneau Office.
    dossier = mkdtempSync(path.join(tmpdir(), "correcty-office-"));
    writeFileSync(path.join(dossier, "index.html"), "<p>application</p>");
    mkdirSync(path.join(dossier, "office"));
    writeFileSync(path.join(dossier, "office", "index.html"), "<p>panneau office</p>");
    writeFileSync(path.join(dossier, "office", "icone-32.png"), "png");
    const cfg = config();
    const app = createApp(cfg, { languageTool: lt, llm: createServiceLlm(cfg, null), servirFrontend: false });
    servirFrontend(app, dossier);
    ctx = await ecouter(app);
  });
  afterAll(() => {
    ctx.serveur.close();
    rmSync(dossier, { recursive: true, force: true });
  });

  it("sert le manifeste à télécharger avec l'adresse de la requête", async () => {
    const r = await fetch(`${ctx.url}/office/manifeste-word.xml`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("application/xml");
    expect(r.headers.get("content-disposition")).toContain("correcty-word.xml");
    expect(await r.text()).toContain(`<SourceLocation DefaultValue="${ctx.url}/office/"/>`);
  });

  it("utilise le protocole transmis par le proxy (Traefik)", async () => {
    const r = await fetch(`${ctx.url}/office/manifeste-word.xml`, { headers: { "X-Forwarded-Proto": "https" } });
    expect(await r.text()).toContain(`DefaultValue="https://127.0.0.1:${ctx.port}/office/"`);
  });

  it("sert aussi le manifeste Outlook", async () => {
    const r = await fetch(`${ctx.url}/office/manifeste-outlook.xml`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toContain("correcty-outlook.xml");
    expect(await r.text()).toContain('xsi:type="MailApp"');
  });

  it("refuse un en-tête Host suspect", async () => {
    const r = await avecHote(ctx.port, "/office/manifeste-word.xml", "a.example.org/<x>");
    expect(r.status).toBe(400);
    expect(r.corps).not.toContain("<x>");
  });

  it("préfère PUBLIC_URL quand elle est renseignée", async () => {
    const cfg = config({ PUBLIC_URL: "https://correcty.example.org/" });
    const autre = await ecouter(createApp(cfg, { languageTool: lt, llm: createServiceLlm(cfg, null), servirFrontend: false }));
    try {
      const xml = await (await fetch(`${autre.url}/office/manifeste-word.xml`)).text();
      expect(xml).toContain('<SourceLocation DefaultValue="https://correcty.example.org/office/"/>');
    } finally {
      autre.serveur.close();
    }
  });

  it("sert le panneau, encadrable par Office uniquement", async () => {
    const r = await fetch(`${ctx.url}/office/`);
    expect(await r.text()).toContain("panneau office");
    expect(r.headers.get("x-frame-options")).toBeNull();
    const csp = r.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("frame-ancestors 'self' https://*.office.com");
    expect(csp).toContain("script-src 'self' https://appsforoffice.microsoft.com");
    expect(csp).not.toContain("unsafe-eval");
  });

  it("laisse Office afficher les icônes du complément", async () => {
    const r = await fetch(`${ctx.url}/office/icone-32.png`);
    expect(r.status).toBe(200);
    expect(r.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
  });

  it("garde les protections habituelles sur le reste du site", async () => {
    const r = await fetch(`${ctx.url}/`);
    expect(await r.text()).toContain("application");
    expect(r.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(r.headers.get("content-security-policy")).toContain("frame-ancestors 'self'");
    expect(r.headers.get("content-security-policy")).not.toContain("office.com");
    expect(r.headers.get("cross-origin-resource-policy")).toBe("same-origin");
  });
});

describe("panneau Office publié (GitHub Pages)", () => {
  const OFFICIEL = "https://petitoursmanu.github.io";
  const demarrerAvec = async (surcharge: Record<string, string> = {}) => {
    const cfg = config(surcharge);
    return ecouter(createApp(cfg, { languageTool: lt, llm: createServiceLlm(cfg, null), servirFrontend: false }));
  };
  const preflight = (url: string, origine: string) =>
    fetch(`${url}/api/check`, {
      method: "OPTIONS",
      headers: { Origin: origine, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type,x-correcty-client" },
    });

  it("peut appeler l'API depuis son adresse officielle", async () => {
    const s = await demarrerAvec();
    try {
      const r = await preflight(s.url, OFFICIEL);
      expect(r.headers.get("access-control-allow-origin")).toBe(OFFICIEL);
      expect(r.headers.get("access-control-allow-headers")?.toLowerCase()).toContain("authorization");
      // Le token reste exigé.
      const sansToken = await fetch(`${s.url}/api/config`, { headers: { Origin: OFFICIEL } });
      expect(sansToken.status).toBe(401);
    } finally {
      s.serveur.close();
    }
  });

  it("aucune autre origine n'est autorisée", async () => {
    const s = await demarrerAvec();
    try {
      const r = await preflight(s.url, "https://pirate.example.org");
      expect(r.headers.get("access-control-allow-origin")).toBeNull();
    } finally {
      s.serveur.close();
    }
  });

  it("peut être refusé (CORS_PANNEAU_OFFICE vide) ou remplacé", async () => {
    const refuse = await demarrerAvec({ CORS_PANNEAU_OFFICE: "" });
    const autre = await demarrerAvec({ CORS_PANNEAU_OFFICE: "https://exemple.github.io/" });
    try {
      expect((await preflight(refuse.url, OFFICIEL)).headers.get("access-control-allow-origin")).toBeNull();
      expect((await preflight(autre.url, "https://exemple.github.io")).headers.get("access-control-allow-origin")).toBe(
        "https://exemple.github.io",
      );
    } finally {
      refuse.serveur.close();
      autre.serveur.close();
    }
  });
});

describe("configuration", () => {
  it("refuse une adresse de panneau Office invalide", () => {
    expect(() => config({ CORS_PANNEAU_OFFICE: "pas une url" })).toThrow(/CORS_PANNEAU_OFFICE/);
  });

  it("refuse une PUBLIC_URL invalide", () => {
    expect(() => config({ PUBLIC_URL: "ftp://exemple" })).toThrow(/PUBLIC_URL/);
  });
});
