import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { serviceWorker } from "./pwa-plugin.ts";

export default defineConfig({
  // Where the app is served from, e.g. /isodiagrammer/app/ on GitHub Pages.
  base: process.env.EDITOR_BASE ?? "/",
  plugins: [svelte(), serviceWorker()],
  worker: { format: "es" },
  build: { target: "es2022", sourcemap: true },
});
