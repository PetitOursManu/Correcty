/**
 * Manifeste propre à chaque famille de navigateurs, dérivé de public/manifest.json
 * (écrit pour Chromium). Fonctions pures, testées dans test/manifestes.test.ts.
 */

/** Identifiant de l'extension chez Mozilla (obligatoire pour la signature sur AMO). */
export const ID_FIREFOX = "{3c6b8210-c62e-4c5b-9318-1fc65f380fb8}";

/** Edge, Chrome, Opera, Brave… : le manifeste de base tel quel. */
export function manifesteChromium(base) {
  return structuredClone(base);
}

/**
 * Firefox :
 *  - pas de service worker : script d'arrière-plan classique (« background.scripts ») ;
 *  - barre latérale native (« sidebar_action ») au lieu de chrome.sidePanel ;
 *  - identifiant Gecko et déclaration des données transmises (exigée par AMO) ;
 *  - clés propres à Chromium retirées (sinon avertissements à la validation).
 */
export function manifesteFirefox(base) {
  const m = structuredClone(base);
  delete m.minimum_chrome_version;
  delete m.side_panel;
  delete m.storage; // managed_schema : propre à Chromium (Firefox utilise policies.json)
  m.permissions = m.permissions.filter((p) => p !== "sidePanel");
  m.background = { scripts: ["background.js"] };
  m.sidebar_action = {
    default_panel: "sidepanel.html",
    default_title: "Correcty",
    default_icon: { 16: "icons/16.png", 32: "icons/32.png" },
    open_at_install: false,
  };
  m.content_scripts = m.content_scripts.map(({ match_origin_as_fallback: _, ...script }) => ({
    ...script,
    match_about_blank: true,
  }));
  m.browser_specific_settings = {
    gecko: {
      id: ID_FIREFOX,
      // 149 : première version avec la prise en charge complète de ::highlight() (soulignements stylés).
      strict_min_version: "149.0",
      // Données transmises au serveur Correcty : le texte des champs (contenu de page),
      // qui peut être un message, un mail ou une publication (communications personnelles).
      data_collection_permissions: { required: ["websiteContent", "personalCommunications"] },
    },
  };
  return m;
}
