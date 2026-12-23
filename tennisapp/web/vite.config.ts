import { defineConfig } from "vitest/config";
import { VitePWA } from "vite-plugin-pwa";
// Public by design: the browser needs them to sign in. The publishable key only identifies the project.
const auth = { url: (process.env.SUPABASE_URL ?? "").replace(/\/$/, ""), key: process.env.SUPABASE_PUBLISHABLE_KEY ?? "", providers: process.env.SIGN_IN_WITH ?? "" };
if (/^sb_secret_/.test(auth.key) || (auth.key.startsWith("ey") && !atob(auth.key.split(".")[1] ?? "").includes('"anon"'))) throw new Error("SUPABASE_PUBLISHABLE_KEY holds a secret key. Use the one marked publishable.");

export default defineConfig({
  define: { __AUTH__: JSON.stringify(auth) },
  css: { postcss: { plugins: [] } },
  plugins: [
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "Rally", short_name: "Rally", display: "standalone",
        background_color: "#0B0B0F", theme_color: "#0B0B0F", start_url: "/",
        icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }],
      },
      workbox: { importScripts: ["/push.js"], navigateFallback: "/index.html", navigateFallbackDenylist: [/^\/api\//, /^\/ears\//],
        // The listening model is 50 MB: fetched on the first tap, then kept, never pre-cached.
        globIgnores: ["ears/**"],
        runtimeCaching: [{ urlPattern: /\/ears\//, handler: "CacheFirst", options: {
          cacheName: "ears", expiration: { maxEntries: 8 },
          // A missing file can come back as the app's own page; keeping that would break listening for good.
          plugins: [{ cacheWillUpdate: async ({ response }) => (response.status === 200 && !response.headers.get("content-type")?.includes("html") ? response : null) }],
        } }],
      },
    }),
  ],
  server: { proxy: { "/api": "http://127.0.0.1:8787" } },
  test: { include: ["test/**/*.test.ts"] },
});
