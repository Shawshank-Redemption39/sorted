import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// BASE_PATH lets the app live under a sub-folder, like /sorted/ on GitHub Pages.
const base = process.env.BASE_PATH ?? "/";

export default defineConfig({
  base,
  // Each build's own id: the phone's saved copy of the screens (src/lib/keep.ts) is only used by the same build.
  define: { __BUILD_ID__: JSON.stringify(process.env.GITHUB_SHA ?? String(Date.now())) },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg"],
      manifest: {
        name: "Sorted",
        short_name: "Sorted",
        description: "Pick the food, your cook checks it on WhatsApp, you buy what is missing. No morning phone call.",
        theme_color: "#B5532F",
        background_color: "#F6F3EC",
        display: "standalone",
        start_url: base,
        scope: base,
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        navigateFallback: `${base}index.html`,
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        // Google's fonts are kept on the phone too, so opening the app never waits on them.
        runtimeCaching: [
          { urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/, handler: "StaleWhileRevalidate", options: { cacheName: "fonts-css" } },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/,
            handler: "CacheFirst",
            options: { cacheName: "fonts-files", expiration: { maxEntries: 40, maxAgeSeconds: 365 * 24 * 3600 }, cacheableResponse: { statuses: [0, 200] } },
          },
        ],
      },
    }),
  ],
  build: {
    // The engines only calculate (CLAUDE.md), so a file of theirs that a screen doesn't use can wait for the screen that does.
    rollupOptions: { treeshake: { moduleSideEffects: (id) => !id.includes("/packages/engines/src/") } },
  },
  server: { host: true, port: 5173 },
});
