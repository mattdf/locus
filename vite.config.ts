import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  base: mode === "android" ? "/_android/" : "/",
  build: { outDir: mode === "android" ? "dist-android" : "dist" },
  plugins: [react(), mode === "android" && {
    name: "locus-android-shell",
    transformIndexHtml: {
      order: "pre",
      handler: (html) => html.replace('/src/main.tsx', '/src/android/main.tsx')
        .replace(/^.*(?:rel="manifest"|name="(?:apple-)?mobile-web-app-[^"]+").*\n/gm, ""),
    },
  }],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8787",
    },
  },
}));
