import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig, type UserConfig } from "vite";

const page = (chemin: string) => fileURLToPath(new URL(chemin, import.meta.url));

// En développement, les appels /api sont relayés vers le serveur Node local.
// (port 3100 par défaut ; modifiable avec CORRECTY_API_URL)
//
// Mode « pages » (vite build --mode pages) : panneau Office seul, publié sur
// GitHub Pages sous /<dépôt>/ (variable PAGES_BASE, par défaut /Correcty/). Il
// appelle le serveur Correcty choisi par l'utilisateur.
export default defineConfig(({ mode }): UserConfig => {
  const pages = mode === "pages";
  return {
    plugins: [react(), tailwindcss()],
    base: pages ? (process.env.PAGES_BASE ?? "/Correcty/") : "/",
    define: { __PANNEAU_AUTONOME__: JSON.stringify(pages) },
    server: {
      port: 5173,
      proxy: {
        "/api": process.env.CORRECTY_API_URL ?? "http://localhost:3100",
      },
    },
    build: {
      outDir: pages ? "dist-pages" : "dist",
      emptyOutDir: true,
      // Pas de source maps en production : le code n'a rien de secret, mais l'image reste légère.
      sourcemap: false,
      // Deux pages : l'application (/) et le panneau du complément Office (/office/).
      rollupOptions: {
        input: pages ? { office: page("office/index.html") } : { application: page("index.html"), office: page("office/index.html") },
      },
    },
  };
});
