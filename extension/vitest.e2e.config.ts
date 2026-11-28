/**
 * Tests de bout en bout : l'extension réelle chargée dans Microsoft Edge (headless).
 * Prérequis : Edge installé, LanguageTool joignable sur http://localhost:8010
 * (docker compose up -d languagetool), extension construite avec CORRECTY_E2E=1.
 */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/e2e/**/*.test.ts"],
    environment: "node",
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
