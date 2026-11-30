import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { serviceWorker } from "./pwa-plugin.ts";

export default defineConfig({
  plugins: [svelte(), serviceWorker()],
  worker: { format: "es" },
  build: { target: "es2022", sourcemap: true },
});
