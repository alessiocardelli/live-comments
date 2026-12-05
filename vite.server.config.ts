import { defineConfig } from "vite"

// build del server autonomo (server/standalone.ts più api/), le dipendenze restano in node_modules
export default defineConfig({
  publicDir: false,
  build: { ssr: "server/standalone.ts", outDir: "server-dist", rollupOptions: { output: { entryFileNames: "server.js" } } },
})
