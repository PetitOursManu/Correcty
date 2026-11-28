// @vitest-environment node
/**
 * Manifestes par navigateur : Firefox reçoit un manifeste adapté, Chromium le manifeste de base.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ID_FIREFOX, manifesteChromium, manifesteFirefox } from "../scripts/manifestes.mjs";

const base = JSON.parse(readFileSync(new URL("../public/manifest.json", import.meta.url), "utf8"));

describe("manifeste Chromium (Edge, Chrome, Opera)", () => {
  it("utilise un service worker et le panneau latéral", () => {
    const m = manifesteChromium(base);
    expect(m.background).toEqual({ service_worker: "background.js", type: "module" });
    expect(m.side_panel.default_path).toBe("sidepanel.html");
    expect(m.permissions).toContain("sidePanel");
  });
});

describe("manifeste Firefox", () => {
  const m = manifesteFirefox(base);

  it("remplace le service worker par un script d'arrière-plan", () => {
    expect(m.background).toEqual({ scripts: ["background.js"] });
  });

  it("utilise la barre latérale native au lieu de chrome.sidePanel", () => {
    expect(m.sidebar_action.default_panel).toBe("sidepanel.html");
    expect(m.side_panel).toBeUndefined();
    expect(m.permissions).not.toContain("sidePanel");
  });

  it("déclare l'identifiant Gecko, la version minimale et les données transmises (exigences AMO)", () => {
    expect(m.browser_specific_settings.gecko).toEqual({
      id: ID_FIREFOX,
      strict_min_version: "149.0",
      data_collection_permissions: { required: ["websiteContent", "personalCommunications"] },
    });
  });

  it("retire les clés propres à Chromium", () => {
    expect(m.minimum_chrome_version).toBeUndefined();
    expect(m.storage).toBeUndefined();
    expect(m.content_scripts[0].match_origin_as_fallback).toBeUndefined();
    expect(m.content_scripts[0].match_about_blank).toBe(true);
  });

  it("ne modifie pas le manifeste de base", () => {
    expect(base.background.service_worker).toBe("background.js");
    expect(base.side_panel).toBeDefined();
  });
});
