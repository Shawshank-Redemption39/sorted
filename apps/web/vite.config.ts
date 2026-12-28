import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// BASE_PATH lets the app live under a sub-folder, like /sorted/ on GitHub Pages.
const base = process.env.BASE_PATH ?? "/";

// The phone starts reaching the server while the app itself is still loading, so the first
// answer isn't kept waiting for the connection to be set up. (The address is public: it is in the app anyway.)
function reachServerEarly(server: string | undefined): Plugin {
  return {
    name: "reach-server-early",
    transformIndexHtml() {
      if (!server) return;
      let origin: string;
      try {
        origin = new URL(server).origin;
      } catch {
        return;
      }
      return [{ tag: "link", attrs: { rel: "preconnect", href: origin, crossorigin: "" }, injectTo: "head-prepend" }];
    },
  };
}

/** The libraries change rarely and the app's own screens often: kept in files of their own, a new
 *  version of Sorted fetches only the screens again, not the libraries with them. */
function library(id: string): string | undefined {
  if (!id.includes("/node_modules/")) return;
  if (/\/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom|@remix-run\/router)\//.test(id)) return "react";
  if (/\/node_modules\/(@supabase|iceberg-js)\//.test(id)) return "supabase";
  if (/\/node_modules\/@tanstack\//.test(id)) return "query";
}

export default defineConfig(({ mode }) => ({
  base,
  // Each build's own id: the phone's saved copy of the screens (src/lib/keep.ts) is only used by the same build.
  define: { __BUILD_ID__: JSON.stringify(process.env.GITHUB_SHA ?? String(Date.now())) },
  plugins: [
    react(),
    reachServerEarly(loadEnv(mode, process.cwd(), "VITE_").VITE_SUPABASE_URL),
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
    rollupOptions: { treeshake: { moduleSideEffects: (id) => !id.includes("/packages/engines/src/") }, output: { manualChunks: library } },
  },
  server: { host: true, port: 5173 },
}));
