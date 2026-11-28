/**
 * Paramètres partagés par les tests de bout en bout et la version de test de
 * l'extension (scripts/build.mjs --test les intègre comme réglages par défaut,
 * car Firefox piloté ne permet pas d'ouvrir les pages internes de l'extension).
 */
export const PORT_API_TEST = 3106;
export const PORT_PAGES_TEST = 3107;
export const TOKEN_TEST = "token-e2e-correcty-0123456789";
export const REGLAGES_TEST = { serveur: `http://localhost:${PORT_API_TEST}`, token: TOKEN_TEST };
