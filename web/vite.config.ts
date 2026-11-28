import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// En développement, les appels /api sont relayés vers le serveur Node local.
// (port 3100 par défaut ; modifiable avec CORRECTY_API_URL)
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/api": process.env.CORRECTY_API_URL ?? "http://localhost:3100",
    },
  },
  build: {
    outDir: "dist",
    // Pas de source maps en production : le code n'a rien de secret, mais l'image reste légère.
    sourcemap: false,
    // Deux pages : l'application (/) et le panneau du complément Office (/office/).
    rollupOptions: {
      input: {
        application: fileURLToPath(new URL("index.html", import.meta.url)),
        office: fileURLToPath(new URL("office/index.html", import.meta.url)),
      },
    },
  },
});
