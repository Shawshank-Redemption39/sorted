import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// BASE_PATH lets the app live under a sub-folder, like /sorted/ on GitHub Pages.
const base = process.env.BASE_PATH ?? "/";

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg"],
      manifest: {
        name: "Sorted",
        short_name: "Sorted",
        description: "Pick the food, your cook checks it on WhatsApp, you buy what is missing. No morning phone call.",
        theme_color: "#A4420F",
        background_color: "#FBF6EE",
        display: "standalone",
        start_url: base,
        scope: base,
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: { navigateFallback: `${base}index.html`, globPatterns: ["**/*.{js,css,html,svg,png,woff2}"] },
    }),
  ],
  server: { host: true, port: 5173 },
});
