import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// Keep in sync with APP_NAME / APP_SHORT_NAME in src/lib/constants.ts (build config
// can't import app source across the TS project-reference boundary).
const APP_NAME = "Nap Chat";
const APP_SHORT_NAME = "Nap Chat";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      // registered by src/app/UpdateBanner.tsx
      injectRegister: false,
      includeAssets: ["icons/apple-touch-icon.png"],
      manifest: {
        name: APP_NAME,
        short_name: APP_SHORT_NAME,
        lang: "el",
        start_url: "/?source=pwa",
        scope: "/",
        display: "standalone",
        orientation: "portrait",
        background_color: "#fffaf0",
        theme_color: "#2747b8",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/icons/icon-512-maskable.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
        shortcuts: [
          { name: "Πρωινό", url: "/?log=meal:breakfast&source=shortcut" },
          { name: "Σνακ", url: "/?log=snack&source=shortcut" },
          { name: "Ύπνος", url: "/?log=sleep&source=shortcut" },
        ],
      },
      workbox: {
        // Data goes through Dexie, never the service worker cache (docs/spec/06, 11).
        navigateFallbackDenylist: [/^\/api\//],
        // Reminders (M13): the push and notificationclick handlers.
        importScripts: ["/push-sw.js"],
      },
      devOptions: {
        enabled: true,
      },
    }),
  ],
  build: { outDir: "dist/public" },
  server: {
    // `npm run dev:server` listens here; the browser only ever talks to its own origin.
    proxy: { "/api": "http://127.0.0.1:8080" },
  },
});
