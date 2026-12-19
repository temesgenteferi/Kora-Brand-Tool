import { defineConfig } from "vite";

// Relative base, so the built site works at any path (GitHub Pages project sites included).
export default defineConfig({
  base: "./",
  worker: { format: "es" },
  build: { target: "es2022" },
});
