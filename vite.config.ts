import { defineConfig } from "vite"
import preact from "@preact/preset-vite"

// il build produce un solo file da incollare su qualsiasi sito
export default defineConfig({
  plugins: [preact()],
  // in modalità libreria Vite non sostituisce process.env: nel browser non esiste
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    lib: { entry: "src/embed.tsx", name: "LiveComments", formats: ["iife"], fileName: () => "live-comments.js" },
  },
})
