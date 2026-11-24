import { fileURLToPath, URL } from "node:url";
import { execSync } from "node:child_process";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { VitePWA } from "vite-plugin-pwa";
import basicSsl from "@vitejs/plugin-basic-ssl";
import Components from "unplugin-vue-components/vite";
import { BootstrapVueNextResolver } from "bootstrap-vue-next";
import { assetCacheWillUpdate } from "./src/js/assetCacheGuard.ts";
import { NAVIGATE_FALLBACK_DENYLIST } from "./src/js/swNavigation.ts";

// https://vitejs.dev/config/
let commitHash = process.env.COMMIT_HASH || "dev";
try {
  commitHash = execSync("git rev-parse --short HEAD").toString().trim();
} catch {
  // git not available (e.g. Docker build) — use COMMIT_HASH env or fallback
}

// Windows mit kleinem Laufwerksbuchstaben (`c:`, VS Code, Claude Code): Der
// `@`-Alias ergäbe `c:/…`, relative Importe `C:/…`; Rollup bündelt dieselben
// Module dann doppelt (Pinia doppelt, App startet nicht). Linux: wirkungslos.
const upperDrive = (path) => path.replace(/^[a-z]:/, (d) => d.toUpperCase());

export default defineConfig({
  define: {
    __COMMIT_HASH__: JSON.stringify(commitHash),
  },
  plugins: [
    basicSsl(),
    vue(),
    Components({
      resolvers: [BootstrapVueNextResolver()],
    }),
    VitePWA({
      registerType: "prompt",
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
        // config.js ist Laufzeitkonfiguration (Container-Env): nicht einfrieren.
        // PDF-Export (10.1): pdfmake-Chunk erst beim ersten Gebrauch laden
        // (Schriften *.ttf erfasst globPatterns ohnehin nicht)
        globIgnores: ["config.js", "**/pdfRenderer-*.js"],
        // SPA-Rückfall (index.html) nicht für /api/ (W.70): sonst zeigt ein
        // Bild-Link im neuen Tab eine leere Seite
        navigateFallbackDenylist: NAVIGATE_FALLBACK_DENYLIST,
        runtimeCaching: [
          {
            // PDF-Export: pdfmake und Schriften, Dateinamen mit Hash →
            // CacheFirst, danach offline nutzbar
            urlPattern: ({ url }) =>
              /^\/assets\/(pdfRenderer-[^/]+\.js|Inter-[^/]+\.ttf)$/.test(
                url.pathname,
              ),
            handler: "CacheFirst",
            options: {
              cacheName: "pdf-export",
              // alte Hash-Stände nach Updates verdrängen
              expiration: { maxEntries: 6 },
              cacheableResponse: { statuses: [200] },
              // nie index.html (SPA-Fallback) unter einer Chunk-URL cachen
              plugins: [{ cacheWillUpdate: assetCacheWillUpdate }],
            },
          },
          {
            // config.js: NetworkFirst mit kurzem Timeout, offline aus dem Cache
            urlPattern: ({ url }) => url.pathname === "/config.js",
            handler: "NetworkFirst",
            options: {
              cacheName: "runtime-config",
              networkTimeoutSeconds: 3,
              // am HTTP-Cache vorbei: nginx sendet nur Last-Modified, der
              // Browser würde die Datei sonst heuristisch aus dem Cache liefern
              fetchOptions: { cache: "no-cache" },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Thumbnails: CacheFirst — Bilder ändern sich nicht (UUID-basiert)
            urlPattern: /\/api\/v1\/images\/[^/]+\/thumbnail$/,
            handler: "CacheFirst",
            options: {
              cacheName: "recipe-thumbnails",
              expiration: {
                maxEntries: 500,
                maxAgeSeconds: 60 * 60 * 24 * 90, // 90 Tage
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            // Optimierte Bilder: CacheFirst
            urlPattern: /\/api\/v1\/images\/[^/]+$/,
            handler: "CacheFirst",
            options: {
              cacheName: "recipe-images",
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 60 * 60 * 24 * 90, // 90 Tage
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
      manifest: {
        name: "Kochbuch",
        short_name: "Kochbuch",
        start_url: ".",
        lang: "de",
        display: "standalone",
        // Chrome-Farbe der Kopfzeile (--color-chrome hell in App.vue, X-10)
        theme_color: "#3b3531",
        background_color: "#3b3531",
        icons: [
          {
            src: "/img/favicon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any maskable",
          },
          {
            src: "/img/icon-48x48.png",
            sizes: "48x48",
            type: "image/png",
          },
          {
            src: "/img/icon-64x64.png",
            sizes: "64x64",
            type: "image/png",
          },
          {
            src: "/img/icon-96x96.png",
            sizes: "96x96",
            type: "image/png",
          },
          {
            src: "/img/icon-128x128.png",
            sizes: "128x128",
            type: "image/png",
          },
          {
            src: "/img/icon-180x180.png",
            sizes: "180x180",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/img/icon-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any maskable",
          },
          {
            src: "/img/icon-256x256.png",
            sizes: "256x256",
            type: "image/png",
          },
          {
            src: "/img/icon-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any maskable",
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": upperDrive(fileURLToPath(new URL("./src", import.meta.url))),
    },
  },
  server: {
    port: 8080,
    host: true,
  },
  css: {
    transformer: "lightningcss",
  },
  build: {
    outDir: "dist",
    assetsDir: "assets",
    sourcemap: false,
  },
});
