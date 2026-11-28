/**
 * Build des pages de l'extension (panneau latéral et options) : React + Tailwind,
 * en réutilisant les composants du site Correcty (../web/src).
 * Le script de page et le service worker sont compilés à part (scripts/build.mjs).
 */
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const ici = (chemin: string) => fileURLToPath(new URL(chemin, import.meta.url));

export default defineConfig({
  root: ici("./src/pages"),
  base: "./", // chemins relatifs : les pages sont servies depuis chrome-extension://<id>/
  publicDir: ici("./public"),
  plugins: [react(), tailwindcss()],
  // Réglages intégrés à la version de test uniquement (voir scripts/build.mjs) ; « null » sinon.
  define: { __REGLAGES_TEST__: process.env.CORRECTY_REGLAGES_TEST ?? "null" },
  build: {
    outDir: ici("./dist"),
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: {
        sidepanel: ici("./src/pages/sidepanel.html"),
        options: ici("./src/pages/options.html"),
      },
    },
  },
  test: {
    root: ici("."),
    include: ["test/**/*.test.ts"],
    exclude: ["test/e2e/**"],
    environment: "happy-dom",
  },
});
